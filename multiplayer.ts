/**
 * Standalone browser WebRTC room client signaled via /api/rtc, matching the
 * hosted "@/lib/multiplayer" P2PRoom contract (including HTTP "state" relay
 * fallback while WebRTC data channels are negotiating or blocked).
 */
import { resolveRtcUrl } from "./pairing.ts";
import type { RtcSignalKind } from "./rtc-dev.ts";

export interface PeerRow {
  id: string;
  name: string;
}

export interface SignalRow {
  id: number;
  from: string;
  kind: RtcSignalKind;
  payload: unknown;
}

export interface RtcPollResponse {
  peers: PeerRow[];
  signals: SignalRow[];
}

export interface PeerInfo {
  id: string;
  name: string;
  connectionState: RTCPeerConnectionState;
  candidateType: string | null;
  via: "relay" | null;
  rttMs: number | null;
  terminal?: boolean;
}

export interface P2PRoomOptions {
  room: string;
  selfId: string;
  name?: string;
  /** Override signaling URL; defaults to VITE_RTC_URL or same-origin /api/rtc. */
  endpoint?: string;
  iceServers?: RTCIceServer[];
  onConnected?: () => void;
  onPeersChanged?: (peers: PeerInfo[]) => void;
  onMessage?: (from: string, data: unknown, channel: "state" | "reliable") => void;
}

interface PeerSlot {
  pc: RTCPeerConnection;
  state?: RTCDataChannel;
  reliable?: RTCDataChannel;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  lastProgressAt: number;
  recoveryAttempts: number;
  terminal?: boolean;
  recreatedForOffer?: boolean;
  relayedAt?: number;
  pingSentAt?: number;
  info: PeerInfo;
}

const FAST_POLL_MS = 180;
const EMPTY_POLL_MS = 450;
const IDLE_POLL_MS = 2000;
const PING_INTERVAL_MS = 2000;
const STALL_MS = 10_000;
const RELAY_EXPIRE_MS = 2500;
const MAX_RECOVERY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [250, 750];

function defaultIceServers(): RTCIceServer[] {
  return [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
}

export class P2PRoom {
  private readonly opts: P2PRoomOptions;
  private readonly endpoint: string;
  private readonly peers = new Map<string, PeerSlot>();
  private readonly signalQueues = new Map<string, Promise<void>>();
  private readonly relayLatest = new Map<string, unknown>();
  private readonly relayBusy = new Set<string>();
  private readonly lastAckAt = new Map<string, number>();
  private cursor = 0;
  private pollTimer: number | null = null;
  private pingTimer: number | null = null;
  private closed = false;
  private everPolled = false;
  private lastFingerprint = "";

  constructor(opts: P2PRoomOptions) {
    this.opts = opts;
    const envUrl = (import.meta as ImportMeta & { env?: { VITE_RTC_URL?: string } }).env?.VITE_RTC_URL;
    this.endpoint = resolveRtcUrl(opts.endpoint ?? envUrl);
  }

  async join(): Promise<void> {
    try {
      await this.pollOnce();
    } catch {
      /* scheduled poll keeps retrying */
    }
    if (this.closed) return;
    this.schedulePoll(this.nextDelay());
    this.pingTimer = window.setInterval(() => {
      this.pingAll();
      this.watchdog();
    }, PING_INTERVAL_MS);
  }

  close(): void {
    this.closed = true;
    if (this.pollTimer !== null) window.clearTimeout(this.pollTimer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    for (const slot of this.peers.values()) slot.pc.close();
    this.peers.clear();
    this.relayLatest.clear();
    void fetch(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "leave", room: this.opts.room, peer: this.opts.selfId }),
      keepalive: true,
    }).catch(() => undefined);
  }

  broadcast(data: unknown): void {
    const wire = JSON.stringify({ t: "d", d: data });
    for (const [id, slot] of this.peers) {
      if (slot.state?.readyState === "open") slot.state.send(wire);
      else this.enqueueRelay(id, data);
    }
  }

  send(data: unknown, peerId?: string): void {
    const wire = JSON.stringify({ t: "d", d: data });
    const targets = peerId ? [this.peers.get(peerId)] : [...this.peers.values()];
    for (const slot of targets) {
      if (slot?.reliable?.readyState === "open") slot.reliable.send(wire);
    }
  }

  peerList(): PeerInfo[] {
    return [...this.peers.values()].map((slot) => ({ ...slot.info }));
  }

  private anyChannelPending(): boolean {
    for (const slot of this.peers.values()) {
      if (slot.terminal && slot.info.via !== "relay") continue;
      if (slot.state?.readyState !== "open") return true;
    }
    return false;
  }

  private nextDelay(): number {
    if (this.peers.size === 0) return EMPTY_POLL_MS;
    return this.anyChannelPending() ? FAST_POLL_MS : IDLE_POLL_MS;
  }

  private schedulePoll(ms: number): void {
    if (this.closed) return;
    if (this.pollTimer !== null) window.clearTimeout(this.pollTimer);
    this.pollTimer = window.setTimeout(() => void this.poll(), ms);
  }

  private async poll(): Promise<void> {
    if (this.closed) return;
    try {
      await this.pollOnce();
    } catch {
      /* retry on next interval */
    }
    this.schedulePoll(this.nextDelay());
  }

  private async pollOnce(): Promise<void> {
    const params = new URLSearchParams({
      room: this.opts.room,
      peer: this.opts.selfId,
      name: this.opts.name ?? "",
      since: String(this.cursor),
    });
    const res = await fetch(`${this.endpoint}?${params}`, { cache: "no-store" });
    if (this.closed) return;
    if (!res.ok) throw new Error(`signaling poll failed: ${res.status}`);
    const body = (await res.json()) as RtcPollResponse;
    if (this.closed) return;
    if (!this.everPolled) {
      this.everPolled = true;
      this.opts.onConnected?.();
    }
    this.reconcileRoster(body.peers);
    const roster = new Set(body.peers.map((p) => p.id));
    for (const sig of body.signals) {
      this.cursor = Math.max(this.cursor, sig.id);
      if (sig.kind === "state") this.onRelay(sig.from, sig.payload);
      else await this.onSignal(sig.from, sig.kind, sig.payload, roster);
      if (this.closed) return;
    }
    this.expireRelay();
  }

  private reconcileRoster(peers: PeerRow[]): void {
    const alive = new Set(peers.map((p) => p.id));
    for (const peer of peers) {
      if (peer.id === this.opts.selfId) continue;
      const existing = this.peers.get(peer.id);
      if (existing) {
        existing.info.name = peer.name;
      } else {
        this.connectTo(peer.id, peer.name, this.opts.selfId > peer.id);
        this.schedulePoll(FAST_POLL_MS);
      }
    }
    for (const [id, slot] of this.peers) {
      if (!alive.has(id)) {
        slot.pc.close();
        this.peers.delete(id);
      }
    }
    this.emitPeers();
  }

  private connectTo(peerId: string, name: string, initiator: boolean): PeerSlot | null {
    if (this.closed || typeof RTCPeerConnection === "undefined") return null;
    const pc = new RTCPeerConnection({ iceServers: this.opts.iceServers ?? defaultIceServers() });
    const slot: PeerSlot = {
      pc,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      lastProgressAt: Date.now(),
      recoveryAttempts: 0,
      info: {
        id: peerId,
        name,
        connectionState: pc.connectionState,
        candidateType: null,
        via: null,
        rttMs: null,
      },
    };
    this.peers.set(peerId, slot);

    pc.onicecandidate = (event) => {
      if (event.candidate) void this.sendSignal(peerId, "ice", event.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      slot.info.connectionState = pc.connectionState;
      if (pc.connectionState === "connecting" || pc.connectionState === "connected") {
        slot.lastProgressAt = Date.now();
      }
      if (pc.connectionState === "connected") {
        slot.recoveryAttempts = 0;
        slot.terminal = false;
        slot.info.terminal = false;
      }
      this.emitPeers();
      if (pc.connectionState === "failed") pc.restartIce();
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.schedulePoll(FAST_POLL_MS);
      }
    };
    const makeOffer = async () => {
      if (this.closed || slot.makingOffer || pc.signalingState !== "stable" || pc.localDescription) return;
      try {
        slot.makingOffer = true;
        await pc.setLocalDescription();
        const localDesc = pc.localDescription as RTCSessionDescription | null;
        if (localDesc) await this.sendSignal(peerId, "offer", localDesc.toJSON());
      } catch {
        /* watchdog rebuilds stalled pairs */
      } finally {
        slot.makingOffer = false;
      }
    };
    pc.onnegotiationneeded = () => void makeOffer();
    pc.ondatachannel = (event) => this.attachChannel(slot, event.channel);

    const openChannels = () => {
      if (slot.state || slot.reliable) return;
      this.attachChannel(slot, pc.createDataChannel("state", { ordered: false, maxRetransmits: 0 }));
      this.attachChannel(slot, pc.createDataChannel("reliable", { ordered: true }));
    };
    if (initiator) {
      openChannels();
      void makeOffer();
    } else {
      window.setTimeout(() => {
        if (!this.closed && !pc.remoteDescription && !pc.localDescription) {
          openChannels();
          void makeOffer();
        }
      }, 1200);
    }
    return slot;
  }

  private attachChannel(slot: PeerSlot, channel: RTCDataChannel): void {
    if (channel.label === "state") slot.state = channel;
    else slot.reliable = channel;
    channel.onopen = () => {
      slot.lastProgressAt = Date.now();
    };
    channel.onmessage = (event) => {
      let msg: { t?: string; d?: unknown };
      try {
        msg = JSON.parse(String(event.data)) as { t?: string; d?: unknown };
      } catch {
        return;
      }
      if (msg.t === "ping") {
        if (slot.state?.readyState === "open") slot.state.send(JSON.stringify({ t: "pong" }));
      } else if (msg.t === "pong") {
        if (slot.pingSentAt !== undefined) {
          slot.info.rttMs = Math.round(performance.now() - slot.pingSentAt);
          slot.pingSentAt = undefined;
          this.emitPeers();
        }
      } else {
        this.opts.onMessage?.(slot.info.id, msg.d, channel.label === "state" ? "state" : "reliable");
      }
    };
  }

  private enqueueRelay(to: string, data: unknown): void {
    if (this.closed) return;
    this.relayLatest.set(to, data);
    if (this.relayBusy.has(to)) return;
    this.relayBusy.add(to);
    void this.drainRelay(to);
  }

  private async drainRelay(to: string): Promise<void> {
    try {
      while (!this.closed && this.relayLatest.has(to)) {
        const next = this.relayLatest.get(to);
        this.relayLatest.delete(to);
        const started = Date.now();
        await this.postJson({
          op: "signal",
          room: this.opts.room,
          from: this.opts.selfId,
          to,
          kind: "state",
          payload: { d: next },
        });
        const wait = 80 - (Date.now() - started);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      }
    } finally {
      this.relayBusy.delete(to);
      if (!this.closed && this.relayLatest.has(to)) {
        this.relayBusy.add(to);
        void this.drainRelay(to);
      }
    }
  }

  private onRelay(from: string, payload: unknown): void {
    const slot = this.peers.get(from);
    if (!slot) return;
    slot.relayedAt = Date.now();
    if (slot.state?.readyState !== "open" && slot.info.via !== "relay") {
      slot.info.via = "relay";
      this.emitPeers();
    }
    const unwrapped =
      payload && typeof payload === "object" && "d" in payload
        ? (payload as { d: unknown }).d
        : payload;
    this.opts.onMessage?.(from, unwrapped, "state");
    if (!this.relayLatest.has(from) && !this.relayBusy.has(from)) {
      const now = Date.now();
      if (now - (this.lastAckAt.get(from) ?? 0) >= 400) {
        this.lastAckAt.set(from, now);
        this.enqueueRelay(from, { kind: "ack" });
      }
    }
  }

  private expireRelay(): void {
    const now = Date.now();
    let changed = false;
    for (const slot of this.peers.values()) {
      if (slot.info.via !== "relay") continue;
      if (slot.state?.readyState === "open" || now - (slot.relayedAt ?? 0) > RELAY_EXPIRE_MS) {
        slot.info.via = null;
        changed = true;
      }
    }
    if (changed) this.emitPeers();
  }

  private async onSignal(
    from: string,
    kind: "offer" | "answer" | "ice",
    payload: unknown,
    roster: Set<string>,
  ): Promise<void> {
    if (this.closed) return;
    let slot = this.peers.get(from);
    if (!slot) {
      if (!roster.has(from)) return;
      const created = this.connectTo(from, "", false);
      if (!created) return;
      slot = created;
    }
    const polite = this.opts.selfId < from;
    try {
      if (kind === "offer" || kind === "answer") {
        const desc = payload as RTCSessionDescriptionInit;
        const collision = kind === "offer" && (slot.makingOffer || slot.pc.signalingState !== "stable");
        slot.ignoreOffer = !polite && collision;
        if (slot.ignoreOffer) return;
        try {
          await slot.pc.setRemoteDescription(desc);
        } catch (err) {
          if (kind !== "offer" || slot.recreatedForOffer) throw err;
          const { recoveryAttempts, info, relayedAt } = slot;
          slot.pc.close();
          this.peers.delete(from);
          const fresh = this.connectTo(from, info.name, false);
          if (!fresh) return;
          fresh.recoveryAttempts = recoveryAttempts;
          fresh.recreatedForOffer = true;
          fresh.info.via = info.via;
          fresh.relayedAt = relayedAt;
          slot = fresh;
          await slot.pc.setRemoteDescription(desc);
        }
        if (this.closed) return;
        while (slot.pendingCandidates.length > 0) {
          const candidate = slot.pendingCandidates.shift()!;
          try {
            await slot.pc.addIceCandidate(candidate);
          } catch {
            /* ignore stale candidate */
          }
        }
        if (kind === "offer") {
          await slot.pc.setLocalDescription();
          if (!this.closed && slot.pc.localDescription) {
            await this.sendSignal(from, "answer", slot.pc.localDescription.toJSON());
          }
        }
      } else {
        const candidate = payload as RTCIceCandidateInit;
        if (!slot.pc.remoteDescription) {
          slot.pendingCandidates.push(candidate);
          return;
        }
        await slot.pc.addIceCandidate(candidate);
      }
    } catch {
      /* recovery handled by watchdog */
    }
  }

  private sendSignal(to: string, kind: "offer" | "answer" | "ice", payload: unknown): Promise<void> {
    const prev = this.signalQueues.get(to) ?? Promise.resolve();
    const next = prev.then(() => this.postWithRetry({ op: "signal", room: this.opts.room, from: this.opts.selfId, to, kind, payload }));
    this.signalQueues.set(to, next.catch(() => undefined));
    return next;
  }

  private async postJson(body: unknown): Promise<boolean> {
    if (this.closed) return false;
    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async postWithRetry(body: unknown): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      if (this.closed) return;
      if (await this.postJson(body)) return;
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  private pingAll(): void {
    const wire = JSON.stringify({ t: "ping" });
    for (const slot of this.peers.values()) {
      if (slot.state?.readyState !== "open") continue;
      if (slot.pingSentAt === undefined || performance.now() - slot.pingSentAt > PING_INTERVAL_MS * 2) {
        slot.pingSentAt = performance.now();
        slot.state.send(wire);
      }
    }
  }

  private watchdog(): void {
    if (this.closed) return;
    const now = Date.now();
    for (const [peerId, slot] of this.peers) {
      const live = slot.pc.connectionState;
      if (live !== slot.info.connectionState) {
        slot.info.connectionState = live;
        if (live === "connecting" || live === "connected") slot.lastProgressAt = now;
        this.emitPeers();
      }
      if (slot.terminal || live === "connected" || now - slot.lastProgressAt <= STALL_MS) continue;
      if (slot.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
        slot.terminal = true;
        slot.info.terminal = true;
        this.emitPeers();
        continue;
      }
      slot.recoveryAttempts += 1;
      slot.lastProgressAt = now;
      if (this.opts.selfId > peerId) {
        const { recoveryAttempts, info, relayedAt } = slot;
        slot.pc.close();
        this.peers.delete(peerId);
        const fresh = this.connectTo(peerId, info.name, true);
        if (fresh) {
          fresh.recoveryAttempts = recoveryAttempts;
          fresh.info.via = info.via;
          fresh.relayedAt = relayedAt;
        }
        this.schedulePoll(FAST_POLL_MS);
      }
    }
  }

  private emitPeers(): void {
    const list = this.peerList();
    const fp = JSON.stringify(
      list.map((p) => [p.id, p.name, p.connectionState, p.via, p.rttMs, p.terminal]),
    );
    if (fp === this.lastFingerprint) return;
    this.lastFingerprint = fp;
    this.opts.onPeersChanged?.(list);
  }
}

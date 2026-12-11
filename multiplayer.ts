/**
 * Standalone browser room client compatible with the hosted "@/lib/multiplayer"
 * P2PRoom contract. Uses a low-latency WebSocket relay (/api/ws) by default so
 * pairing works immediately across Wi-Fi, guest networks, cellular CGNAT, VPNs,
 * and browsers without WebRTC, falls back transparently to HTTP polling
 * (/api/rtc) if WebSockets are unavailable or blocked, and opportunistically
 * upgrades live streaming to a ping-verified direct WebRTC RTCDataChannel.
 */
import { resolveRtcUrl, resolveWsUrl, type PeerTransport } from "./pairing.ts";
import type { RtcSignalKind } from "./rtc-dev.ts";

export interface PeerRow {
  id: string;
  name: string;
  ws?: boolean;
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
  via: PeerTransport;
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
  pc: RTCPeerConnection | null;
  peerWs: boolean;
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
  dcVerifiedAt?: number;
  dcStaleRestartAt?: number;
  pingSentAt?: number;
  info: PeerInfo;
}

const FAST_POLL_MS = 180;
const EMPTY_POLL_MS = 450;
const IDLE_POLL_MS = 2000;
const TICK_INTERVAL_MS = 1000;
const STALL_MS = 10_000;
const DC_ALIVE_MS = 2800;
const DC_RESTART_COOLDOWN_MS = 10_000;
const RELAY_EXPIRE_MS = 7500;
const WS_FALLBACK_MS = 1600;
const WS_PING_MS = 10_000;
const WS_PONG_TIMEOUT_MS = 5000;
const WS_RESUME_PONG_MS = 3000;
const WS_MAX_BUFFERED_BYTES = 65_536;
const WS_BACKOFF_MS = [300, 600, 1200, 2400, 3000];
const WS_MAX_INITIAL_ATTEMPTS = 3;
const MAX_RECOVERY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [250, 750];

function defaultIceServers(): RTCIceServer[] {
  return [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
}

function tryCreatePeerConnection(iceServers: RTCIceServer[]): RTCPeerConnection | null {
  if (typeof RTCPeerConnection === "undefined") return null;
  try {
    return new RTCPeerConnection({ iceServers });
  } catch {
    return null;
  }
}

async function setLocalOffer(pc: RTCPeerConnection): Promise<void> {
  try {
    await pc.setLocalDescription();
  } catch {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
  }
}

async function setLocalAnswer(pc: RTCPeerConnection): Promise<void> {
  try {
    await pc.setLocalDescription();
  } catch {
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
  }
}

export class P2PRoom {
  private readonly opts: P2PRoomOptions;
  private readonly endpoint: string;
  private readonly wsEndpoint: string;
  private readonly peers = new Map<string, PeerSlot>();
  private readonly signalQueues = new Map<string, Promise<void>>();
  private readonly relayLatest = new Map<string, unknown>();
  private readonly relayBusy = new Set<string>();
  private readonly lastAckAt = new Map<string, number>();
  private ws: WebSocket | null = null;
  private wsOpen = false;
  private everWsOpened = false;
  private wsFailCount = 0;
  private wsLastPingAt = 0;
  private wsPingDeadline: number | null = null;
  private wsRetryTimer: number | null = null;
  private wsFallbackTimer: number | null = null;
  private httpActive = false;
  private httpEverStarted = false;
  private cursor = 0;
  private pollTimer: number | null = null;
  private tickTimer: number | null = null;
  private closed = false;
  private everConnected = false;
  private lastFingerprint = "";

  constructor(opts: P2PRoomOptions) {
    this.opts = opts;
    const envUrl = (import.meta as ImportMeta & { env?: { VITE_RTC_URL?: string } }).env?.VITE_RTC_URL;
    this.endpoint = resolveRtcUrl(opts.endpoint ?? envUrl);
    this.wsEndpoint = resolveWsUrl(this.endpoint);
  }

  async join(): Promise<void> {
    if (this.closed) return;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onNetworkResume);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityResume);
    }
    this.tickTimer = window.setInterval(() => {
      this.tick();
    }, TICK_INTERVAL_MS);

    if (typeof WebSocket !== "undefined") {
      this.openWebSocket();
      this.wsFallbackTimer = window.setTimeout(() => {
        this.wsFallbackTimer = null;
        if (!this.closed && !this.wsOpen) {
          this.startHttpPolling();
        }
      }, WS_FALLBACK_MS);
    } else {
      this.startHttpPolling();
    }
  }

  close(): void {
    this.closed = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onNetworkResume);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityResume);
    }
    this.clearTimer("pollTimer");
    this.clearTimer("wsRetryTimer");
    this.clearTimer("wsFallbackTimer");
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.httpActive = false;
    this.wsOpen = false;
    this.wsPingDeadline = null;
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        sock.close(1000, "closed");
      } catch {
        /* ignore */
      }
    }
    for (const slot of this.peers.values()) slot.pc?.close();
    this.peers.clear();
    this.relayLatest.clear();
    if (this.httpEverStarted) {
      void fetch(this.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "leave", room: this.opts.room, peer: this.opts.selfId }),
        keepalive: true,
      }).catch(() => undefined);
    }
  }

  broadcast(data: unknown): void {
    if (this.closed || this.peers.size === 0) return;
    const now = Date.now();
    const relayTargets: string[] = [];
    let dcWire: string | null = null;
    for (const [id, slot] of this.peers) {
      if (this.isDirectReady(slot, now) && slot.state) {
        if (dcWire === null) dcWire = JSON.stringify({ t: "d", d: data });
        if (this.trySendChannel(slot, slot.state, dcWire)) continue;
      }
      relayTargets.push(id);
    }
    if (relayTargets.length === 0) return;
    if (this.wsOpen && this.ws) {
      if (this.ws.bufferedAmount > WS_MAX_BUFFERED_BYTES) return;
      if (relayTargets.length === this.peers.size) {
        this.trySendWs(JSON.stringify({ t: "d", d: data, ch: "state" }));
      } else {
        for (const id of relayTargets) {
          this.trySendWs(JSON.stringify({ t: "d", to: id, d: data, ch: "state" }));
        }
      }
      return;
    }
    for (const id of relayTargets) {
      this.enqueueRelay(id, data);
    }
  }

  send(data: unknown, peerId?: string): void {
    if (this.closed) return;
    const now = Date.now();
    const entries: Array<[string, PeerSlot]> = peerId
      ? (() => {
          const found = this.peers.get(peerId);
          return found ? [[peerId, found]] : [];
        })()
      : [...this.peers.entries()];
    let dcWire: string | null = null;
    for (const [id, slot] of entries) {
      if (this.isDirectReady(slot, now) && slot.reliable?.readyState === "open") {
        if (dcWire === null) dcWire = JSON.stringify({ t: "d", d: data });
        if (this.trySendChannel(slot, slot.reliable, dcWire)) continue;
      }
      if (this.wsOpen && this.trySendWs(JSON.stringify({ t: "d", to: id, d: data, ch: "reliable" }))) {
        continue;
      }
      void this.postWithRetry({
        op: "signal",
        room: this.opts.room,
        from: this.opts.selfId,
        to: id,
        kind: "state",
        payload: { d: data, ch: "reliable" },
      });
    }
  }

  peerList(): PeerInfo[] {
    return [...this.peers.values()].map((slot) => ({ ...slot.info }));
  }

  private clearTimer(key: "pollTimer" | "wsRetryTimer" | "wsFallbackTimer"): void {
    const id = this[key];
    if (id !== null) {
      window.clearTimeout(id);
      this[key] = null;
    }
  }

  private markConnected(): void {
    if (this.everConnected) return;
    this.everConnected = true;
    this.opts.onConnected?.();
  }

  private isDirectReady(slot: PeerSlot, now: number): boolean {
    return (
      slot.state?.readyState === "open" &&
      slot.dcVerifiedAt !== undefined &&
      now - slot.dcVerifiedAt <= DC_ALIVE_MS
    );
  }

  private computeVia(slot: PeerSlot, now: number): PeerTransport {
    if (this.isDirectReady(slot, now)) return "direct";
    if (this.wsOpen && slot.peerWs) return "ws";
    if (slot.relayedAt !== undefined && now - slot.relayedAt <= RELAY_EXPIRE_MS) return "relay";
    return null;
  }

  private refreshAllVia(now: number): void {
    let changed = false;
    for (const slot of this.peers.values()) {
      const nextVia = this.computeVia(slot, now);
      if (slot.info.via !== nextVia) {
        slot.info.via = nextVia;
        changed = true;
      }
    }
    if (changed) this.emitPeers();
  }

  private trySendChannel(slot: PeerSlot, channel: RTCDataChannel, wire: string): boolean {
    try {
      channel.send(wire);
      return true;
    } catch {
      slot.dcVerifiedAt = undefined;
      slot.info.via = this.computeVia(slot, Date.now());
      this.emitPeers();
      return false;
    }
  }

  private trySendWs(wire: string): boolean {
    const sock = this.ws;
    if (!sock || sock.readyState !== WebSocket.OPEN) return false;
    try {
      sock.send(wire);
      return true;
    } catch {
      this.forceRecycleWs();
      return false;
    }
  }

  private openWebSocket(): void {
    if (this.closed || this.ws) return;
    const params = new URLSearchParams({
      room: this.opts.room,
      peer: this.opts.selfId,
      name: this.opts.name ?? "",
    });
    let sock: WebSocket;
    try {
      sock = new WebSocket(`${this.wsEndpoint}?${params}`);
    } catch {
      this.startHttpPolling();
      return;
    }
    this.ws = sock;

    sock.onopen = () => {
      if (this.closed || this.ws !== sock) {
        try {
          sock.close(1000, "stale");
        } catch {
          /* ignore */
        }
        return;
      }
      this.clearTimer("wsFallbackTimer");
      this.clearTimer("wsRetryTimer");
      this.wsOpen = true;
      this.everWsOpened = true;
      this.wsFailCount = 0;
      this.wsLastPingAt = Date.now();
      this.wsPingDeadline = null;
      this.stopHttpPolling();
      this.markConnected();
      this.refreshAllVia(Date.now());
    };

    sock.onmessage = (event) => {
      if (this.closed || this.ws !== sock) return;
      this.wsPingDeadline = null;
      const text = typeof event.data === "string" ? event.data : "";
      if (!text || text === "pong") return;
      let msg: { t?: string; peers?: PeerRow[]; from?: string; d?: unknown; ch?: string; kind?: string; payload?: unknown };
      try {
        msg = JSON.parse(text) as typeof msg;
      } catch {
        return;
      }
      if (msg.t === "peers" && Array.isArray(msg.peers)) {
        this.reconcileRoster(msg.peers);
      } else if (msg.t === "d" && typeof msg.from === "string") {
        const ch = msg.ch === "reliable" ? "reliable" : "state";
        this.onRelay(msg.from, { d: msg.d }, ch, true);
      } else if (
        msg.t === "sig" &&
        typeof msg.from === "string" &&
        (msg.kind === "offer" || msg.kind === "answer" || msg.kind === "ice")
      ) {
        const roster = new Set(this.peers.keys());
        roster.add(msg.from);
        void this.onSignal(msg.from, msg.kind, msg.payload, roster);
      }
    };

    sock.onerror = () => {
      /* onclose runs immediately after and drives fallback + reconnect */
    };

    sock.onclose = () => {
      if (this.ws !== sock) return;
      this.ws = null;
      this.wsOpen = false;
      this.wsPingDeadline = null;
      if (this.closed) return;
      this.wsFailCount += 1;
      this.clearTimer("wsFallbackTimer");
      this.refreshAllVia(Date.now());
      this.startHttpPolling();
      if (this.everWsOpened || this.wsFailCount < WS_MAX_INITIAL_ATTEMPTS) {
        const idx = Math.min(this.wsFailCount - 1, WS_BACKOFF_MS.length - 1);
        const delay = WS_BACKOFF_MS[Math.max(0, idx)] ?? 3000;
        this.scheduleWsReconnect(delay);
      }
    };
  }

  private scheduleWsReconnect(delayMs: number): void {
    if (this.closed || this.ws || typeof WebSocket === "undefined") return;
    this.clearTimer("wsRetryTimer");
    this.wsRetryTimer = window.setTimeout(() => {
      this.wsRetryTimer = null;
      this.openWebSocket();
    }, delayMs);
  }

  private forceRecycleWs(): void {
    const sock = this.ws;
    if (!sock) return;
    this.ws = null;
    this.wsOpen = false;
    this.wsPingDeadline = null;
    sock.onopen = null;
    sock.onmessage = null;
    sock.onerror = null;
    sock.onclose = null;
    try {
      sock.close(1000, "reconnect");
    } catch {
      /* ignore */
    }
    if (this.closed) return;
    this.refreshAllVia(Date.now());
    this.startHttpPolling();
    this.scheduleWsReconnect(WS_BACKOFF_MS[0] ?? 300);
  }

  private readonly onNetworkResume = (): void => {
    if (this.closed) return;
    this.wsFailCount = 0;
    if (this.wsOpen && this.ws) {
      const now = Date.now();
      this.wsLastPingAt = now;
      this.wsPingDeadline = Math.min(this.wsPingDeadline ?? Number.POSITIVE_INFINITY, now + WS_RESUME_PONG_MS);
      this.trySendWs("ping");
    } else if (typeof WebSocket !== "undefined") {
      this.clearTimer("wsRetryTimer");
      this.openWebSocket();
    }
    if (this.httpActive) {
      this.schedulePoll(50);
    }
  };

  private readonly onVisibilityResume = (): void => {
    if (typeof document !== "undefined" && !document.hidden) {
      this.onNetworkResume();
    }
  };

  private startHttpPolling(): void {
    if (this.closed || this.httpActive) return;
    this.httpActive = true;
    this.httpEverStarted = true;
    this.schedulePoll(0);
  }

  private stopHttpPolling(): void {
    this.httpActive = false;
    this.clearTimer("pollTimer");
  }

  private anyChannelPending(now: number): boolean {
    for (const slot of this.peers.values()) {
      if (!this.isDirectReady(slot, now)) return true;
    }
    return false;
  }

  private nextDelay(): number {
    if (this.peers.size === 0) return EMPTY_POLL_MS;
    return this.anyChannelPending(Date.now()) ? FAST_POLL_MS : IDLE_POLL_MS;
  }

  private schedulePoll(ms: number): void {
    if (this.closed || !this.httpActive) return;
    this.clearTimer("pollTimer");
    this.pollTimer = window.setTimeout(() => void this.poll(), ms);
  }

  private async poll(): Promise<void> {
    if (this.closed || !this.httpActive) return;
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
    this.markConnected();
    this.reconcileRoster(body.peers);
    const roster = new Set(body.peers.map((p) => p.id));
    for (const sig of body.signals) {
      this.cursor = Math.max(this.cursor, sig.id);
      if (sig.kind === "state") {
        const ch =
          sig.payload && typeof sig.payload === "object" && (sig.payload as { ch?: unknown }).ch === "reliable"
            ? "reliable"
            : "state";
        this.onRelay(sig.from, sig.payload, ch, false);
      } else {
        await this.onSignal(sig.from, sig.kind, sig.payload, roster);
      }
      if (this.closed) return;
    }
    this.refreshAllVia(Date.now());
  }

  private reconcileRoster(peers: PeerRow[]): void {
    const now = Date.now();
    const alive = new Set(peers.map((p) => p.id));
    for (const peer of peers) {
      if (peer.id === this.opts.selfId) continue;
      const peerWs = peer.ws === true;
      const existing = this.peers.get(peer.id);
      if (existing) {
        existing.info.name = peer.name;
        existing.peerWs = peerWs;
        existing.info.via = this.computeVia(existing, now);
      } else {
        this.connectTo(peer.id, peer.name, this.opts.selfId > peer.id, peerWs);
        if (!this.wsOpen || !peerWs) {
          this.sendAck(peer.id, now);
        }
        if (this.httpActive) this.schedulePoll(FAST_POLL_MS);
      }
    }
    for (const [id, slot] of this.peers) {
      if (!alive.has(id)) {
        slot.pc?.close();
        this.peers.delete(id);
        this.relayLatest.delete(id);
      }
    }
    this.emitPeers();
  }

  private sendAck(peerId: string, now: number): void {
    if (now - (this.lastAckAt.get(peerId) ?? 0) < 400) return;
    this.lastAckAt.set(peerId, now);
    if (this.wsOpen && this.trySendWs(JSON.stringify({ t: "d", to: peerId, d: { kind: "ack" }, ch: "state" }))) {
      return;
    }
    this.enqueueRelay(peerId, { kind: "ack" });
  }

  private connectTo(peerId: string, name: string, initiator: boolean, peerWs: boolean): PeerSlot {
    const pc = tryCreatePeerConnection(this.opts.iceServers ?? defaultIceServers());
    const now = Date.now();
    const slot: PeerSlot = {
      pc,
      peerWs,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      lastProgressAt: now,
      recoveryAttempts: 0,
      info: {
        id: peerId,
        name,
        connectionState: pc ? pc.connectionState : "new",
        candidateType: null,
        via: this.wsOpen && peerWs ? "ws" : null,
        rttMs: null,
      },
    };
    this.peers.set(peerId, slot);
    if (!pc) return slot;

    pc.onicecandidate = (event) => {
      if (event.candidate) void this.sendSignal(peerId, "ice", event.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      slot.info.connectionState = pc.connectionState;
      const ts = Date.now();
      if (pc.connectionState === "connecting" || pc.connectionState === "connected") {
        slot.lastProgressAt = ts;
      }
      if (pc.connectionState === "connected") {
        slot.recoveryAttempts = 0;
        slot.terminal = false;
        slot.info.terminal = false;
      }
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected" || pc.connectionState === "closed") {
        slot.dcVerifiedAt = undefined;
      }
      slot.info.via = this.computeVia(slot, ts);
      this.emitPeers();
      if (pc.connectionState === "failed") {
        try {
          pc.restartIce();
        } catch {
          /* ignore */
        }
      }
      if (this.httpActive && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
        this.schedulePoll(FAST_POLL_MS);
      }
    };
    const makeOffer = async () => {
      if (this.closed || slot.makingOffer || pc.signalingState !== "stable" || pc.localDescription) return;
      try {
        slot.makingOffer = true;
        await setLocalOffer(pc);
        const localDesc = pc.localDescription as RTCSessionDescription | null;
        if (localDesc) await this.sendSignal(peerId, "offer", localDesc.toJSON());
      } catch {
        /* relay stays active; watchdog retries if appropriate */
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
        if (!this.closed && this.peers.get(peerId) === slot && !pc.remoteDescription && !pc.localDescription) {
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
      if (channel.label === "state") {
        slot.pingSentAt = performance.now();
        this.trySendChannel(slot, channel, JSON.stringify({ t: "ping" }));
      }
    };
    channel.onclose = () => {
      if (channel.label === "state") {
        slot.dcVerifiedAt = undefined;
        slot.info.via = this.computeVia(slot, Date.now());
        this.emitPeers();
      }
    };
    channel.onmessage = (event) => {
      let msg: { t?: string; d?: unknown };
      try {
        msg = JSON.parse(String(event.data)) as { t?: string; d?: unknown };
      } catch {
        return;
      }
      const now = Date.now();
      slot.dcVerifiedAt = now;
      const nextVia = this.computeVia(slot, now);
      const viaChanged = slot.info.via !== nextVia;
      slot.info.via = nextVia;

      if (msg.t === "ping") {
        if (slot.state?.readyState === "open") {
          this.trySendChannel(slot, slot.state, JSON.stringify({ t: "pong" }));
        }
        if (viaChanged) this.emitPeers();
      } else if (msg.t === "pong") {
        if (slot.pingSentAt !== undefined) {
          slot.info.rttMs = Math.round(performance.now() - slot.pingSentAt);
          slot.pingSentAt = undefined;
        }
        this.emitPeers();
      } else {
        if (viaChanged) this.emitPeers();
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
      while (!this.closed && !this.wsOpen && this.relayLatest.has(to)) {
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
      if (!this.closed && !this.wsOpen && this.relayLatest.has(to)) {
        this.relayBusy.add(to);
        void this.drainRelay(to);
      }
    }
  }

  private onRelay(from: string, payload: unknown, channel: "state" | "reliable", fromWs: boolean): void {
    const slot = this.peers.get(from);
    const now = Date.now();
    if (slot) {
      slot.relayedAt = now;
      const nextVia = this.computeVia(slot, now);
      if (slot.info.via !== nextVia) {
        slot.info.via = nextVia;
        this.emitPeers();
      }
    } else if (fromWs && this.wsOpen) {
      this.trySendWs(JSON.stringify({ t: "sync" }));
    }
    const unwrapped =
      payload && typeof payload === "object" && "d" in payload
        ? (payload as { d: unknown }).d
        : payload;
    this.opts.onMessage?.(from, unwrapped, channel);
    if (!fromWs && slot && !this.relayLatest.has(from) && !this.relayBusy.has(from)) {
      this.sendAck(from, now);
    }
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
      slot = this.connectTo(from, "", false, this.wsOpen);
    }
    const pc = slot.pc;
    if (!pc) return;
    const polite = this.opts.selfId < from;
    try {
      if (kind === "offer" || kind === "answer") {
        const desc = payload as RTCSessionDescriptionInit;
        const collision = kind === "offer" && (slot.makingOffer || pc.signalingState !== "stable");
        slot.ignoreOffer = !polite && collision;
        if (slot.ignoreOffer) return;
        try {
          await pc.setRemoteDescription(desc);
        } catch (err) {
          if (kind !== "offer" || slot.recreatedForOffer) throw err;
          const { recoveryAttempts, info, relayedAt, peerWs } = slot;
          pc.close();
          this.peers.delete(from);
          const fresh = this.connectTo(from, info.name, false, peerWs);
          if (!fresh.pc) return;
          fresh.recoveryAttempts = recoveryAttempts;
          fresh.recreatedForOffer = true;
          fresh.relayedAt = relayedAt;
          fresh.info.via = this.computeVia(fresh, Date.now());
          slot = fresh;
          await fresh.pc.setRemoteDescription(desc);
        }
        const activePc = slot.pc;
        if (this.closed || !activePc) return;
        while (slot.pendingCandidates.length > 0) {
          const candidate = slot.pendingCandidates.shift()!;
          try {
            await activePc.addIceCandidate(candidate);
          } catch {
            /* ignore stale candidate */
          }
        }
        if (kind === "offer") {
          await setLocalAnswer(activePc);
          if (!this.closed && activePc.localDescription) {
            await this.sendSignal(from, "answer", activePc.localDescription.toJSON());
          }
        }
      } else {
        const candidate = payload as RTCIceCandidateInit;
        if (!pc.remoteDescription) {
          slot.pendingCandidates.push(candidate);
          return;
        }
        await pc.addIceCandidate(candidate);
      }
    } catch {
      /* relay stays active; watchdog recovers stalled peer connections */
    }
  }

  private sendSignal(to: string, kind: "offer" | "answer" | "ice", payload: unknown): Promise<void> {
    if (this.wsOpen && this.trySendWs(JSON.stringify({ t: "sig", to, kind, payload }))) {
      return Promise.resolve();
    }
    const prev = this.signalQueues.get(to) ?? Promise.resolve();
    const next = prev.then(() =>
      this.postWithRetry({ op: "signal", room: this.opts.room, from: this.opts.selfId, to, kind, payload }),
    );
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

  private tick(): void {
    if (this.closed) return;
    const now = Date.now();
    if (this.wsOpen) {
      if (this.wsPingDeadline !== null && now > this.wsPingDeadline) {
        this.forceRecycleWs();
        return;
      }
      if (now - this.wsLastPingAt >= WS_PING_MS && this.wsPingDeadline === null) {
        this.wsLastPingAt = now;
        this.wsPingDeadline = now + WS_PONG_TIMEOUT_MS;
        this.trySendWs("ping");
      }
    }
    const pingWire = JSON.stringify({ t: "ping" });
    for (const [peerId, slot] of this.peers) {
      if (slot.state?.readyState === "open") {
        const perfNow = performance.now();
        if (slot.pingSentAt === undefined || perfNow - slot.pingSentAt > TICK_INTERVAL_MS * 2) {
          slot.pingSentAt = perfNow;
        }
        this.trySendChannel(slot, slot.state, pingWire);
        if (
          slot.pc &&
          slot.dcVerifiedAt !== undefined &&
          now - slot.dcVerifiedAt > DC_ALIVE_MS &&
          now - (slot.dcStaleRestartAt ?? 0) > DC_RESTART_COOLDOWN_MS
        ) {
          slot.dcStaleRestartAt = now;
          try {
            slot.pc.restartIce();
          } catch {
            /* ignore */
          }
        }
      }
      const pc = slot.pc;
      if (!pc) continue;
      const live = pc.connectionState;
      if (live !== slot.info.connectionState) {
        slot.info.connectionState = live;
        if (live === "connecting" || live === "connected") slot.lastProgressAt = now;
      }
      if (slot.terminal || live === "connected" || now - slot.lastProgressAt <= STALL_MS) continue;
      if (slot.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
        slot.terminal = true;
        slot.info.terminal = true;
        continue;
      }
      slot.recoveryAttempts += 1;
      slot.lastProgressAt = now;
      if (this.opts.selfId > peerId) {
        const { recoveryAttempts, info, relayedAt, peerWs } = slot;
        pc.close();
        this.peers.delete(peerId);
        const fresh = this.connectTo(peerId, info.name, true, peerWs);
        fresh.recoveryAttempts = recoveryAttempts;
        fresh.relayedAt = relayedAt;
        fresh.info.via = this.computeVia(fresh, now);
        if (this.httpActive) this.schedulePoll(FAST_POLL_MS);
      }
    }
    this.refreshAllVia(now);
    this.emitPeers();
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

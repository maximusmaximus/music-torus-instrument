import { DurableObject } from "cloudflare:workers";

export type SignalKind = "offer" | "answer" | "ice" | "state";
export type RtcSignalKind = "offer" | "answer" | "ice";

export interface PeerRow {
  id: string;
  name: string;
  ws?: boolean;
}

export interface SignalRow {
  id: number;
  from: string;
  kind: SignalKind;
  payload: unknown;
}

export interface RtcPollResult {
  status: number;
  body: { peers: PeerRow[]; signals: SignalRow[] } | { error: string };
}

export interface RtcWriteResult {
  status: number;
  body: { ok: true } | { error: string };
}

export interface Env {
  RTC_ROOM: DurableObjectNamespace<RtcRoom>;
  EXTRA_ORIGINS?: string;
}

interface WsAttachment {
  peerId: string;
  name: string;
}

interface HttpPeerEntry {
  name: string;
  lastSeen: number;
}

interface StoredSignal {
  id: number;
  from: string;
  to: string;
  kind: SignalKind;
  payload: unknown;
  createdAt: number;
}

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const KINDS = new Set<SignalKind>(["offer", "answer", "ice", "state"]);
const RTC_KINDS = new Set<RtcSignalKind>(["offer", "answer", "ice"]);
const PEER_TTL_MS = 30_000;
const SIGNAL_TTL_MS = 60_000;
const MAX_PEERS = 16;
const MAX_SIGNALS = 256;
const MAX_PAYLOAD_BYTES = 32_768;
const MAX_BODY_BYTES = 48_000;
const PRESET_STATS_ROOM = "__preset_stats__";

const VALID_PRESET_IDS = new Set([
  "crystal-drop",
  "woodblock-pendulum",
  "breath-of-fifths",
  "velvet-organ-drone",
  "subterranean-pulse",
  "glass-rain-wheel",
  "brass-reed-fanfare",
  "moonlit-choir-halo",
  "starlight-harp-cascade",
  "kinetic-marimba-run",
  "neon-synth-carousel",
  "cathedral-of-triads",
  "zero-g-kaleidoscope",
  "chamber-ensemble",
  "polyrhythm-clockwork",
  "aurora-vortex",
  "cybernetic-arpeggiator",
  "deep-space-monolith",
  "inside-the-glass-ring",
  "grand-torus-symphony",
]);

export interface PresetStatsResult {
  counts: Record<string, number>;
  totalPlays: number;
}

const ALLOWED_ORIGINS = new Set([
  "https://maximusmaximus.github.io",
  "https://torus.grok.me",
]);

const DEV_ORIGIN_PATTERNS = [
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i,
  /^https?:\/\/10(?:\.\d{1,3}){3}(:\d+)?$/,
  /^https?:\/\/192\.168(?:\.\d{1,3}){2}(:\d+)?$/,
  /^https?:\/\/172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}(:\d+)?$/,
  /^https?:\/\/100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2}(:\d+)?$/,
  /^https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net(:\d+)?$/i,
];

function isAllowedOrigin(origin: string, extra?: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (DEV_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))) return true;
  if (extra) {
    for (const entry of extra.split(",")) {
      if (entry.trim() && entry.trim() === origin) return true;
    }
  }
  return false;
}

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "cache-control": "no-store",
    vary: "Origin",
  };
  if (origin) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-methods"] = "GET, POST, OPTIONS";
    headers["access-control-allow-headers"] = "content-type";
    headers["access-control-max-age"] = "86400";
  }
  return headers;
}

function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...corsHeaders(origin),
    },
  });
}

function parseId(value: unknown): string | null {
  return typeof value === "string" && ID_RE.test(value) ? value : null;
}

function isCoalescableStatePayload(kind: SignalKind, payload: unknown): boolean {
  if (kind !== "state" || !payload || typeof payload !== "object") return false;
  const envelope = payload as { ch?: unknown; d?: unknown };
  if (envelope.ch === "reliable") return false;
  const inner = envelope.d !== undefined ? envelope.d : payload;
  return Boolean(inner && typeof inner === "object" && (inner as { v?: unknown }).v === 1);
}

function safeClose(ws: WebSocket, code = 1000, reason = ""): void {
  const validCode = code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000;
  try {
    ws.close(validCode, reason.slice(0, 120));
  } catch {
    /* already closed */
  }
}

/**
 * Per-room Durable Object providing low-latency WebSocket Hibernation relay
 * (/api/ws) bridged with in-memory HTTP polling fallback (/api/rtc). Keeps
 * ephemeral pairing rooms entirely out of SQLite to avoid per-frame write lag
 * and daily row-write quota exhaustion.
 */
export class RtcRoom extends DurableObject<Env> {
  private readonly httpPeers = new Map<string, HttpPeerEntry>();
  private httpSignals: StoredSignal[] = [];
  private nextSeq = 0;
  private presetTableReady = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private ensurePresetTable(): void {
    if (this.presetTableReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS preset_plays (
        id TEXT PRIMARY KEY,
        plays INTEGER NOT NULL DEFAULT 0
      )
    `);
    this.presetTableReady = true;
  }

  private readPresetStats(): PresetStatsResult {
    this.ensurePresetTable();
    const counts: Record<string, number> = {};
    let totalPlays = 0;
    const rows = this.ctx.storage.sql
      .exec<{ id: string; plays: number }>("SELECT id, plays FROM preset_plays")
      .toArray();
    for (const row of rows) {
      if (VALID_PRESET_IDS.has(row.id) && typeof row.plays === "number" && row.plays > 0) {
        counts[row.id] = row.plays;
        totalPlays += row.plays;
      }
    }
    return { counts, totalPlays };
  }

  async getPresetStats(): Promise<PresetStatsResult> {
    return this.readPresetStats();
  }

  async recordPresetPlay(id: string): Promise<PresetStatsResult> {
    if (!VALID_PRESET_IDS.has(id)) {
      return this.readPresetStats();
    }
    this.ensurePresetTable();
    this.ctx.storage.sql.exec(
      "INSERT INTO preset_plays (id, plays) VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET plays = plays + 1",
      id,
    );
    return this.readPresetStats();
  }

  private allocateSeq(now: number): number {
    this.nextSeq = Math.max(this.nextSeq + 1, now * 100);
    return this.nextSeq;
  }

  private wsEntries(exclude?: ReadonlySet<WebSocket>): Array<{ ws: WebSocket; peerId: string; name: string }> {
    const entries: Array<{ ws: WebSocket; peerId: string; name: string }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (exclude?.has(ws)) continue;
      let att: WsAttachment | null = null;
      try {
        att = ws.deserializeAttachment() as WsAttachment | null;
      } catch {
        att = null;
      }
      if (att && typeof att.peerId === "string" && att.peerId.length > 0) {
        entries.push({ ws, peerId: att.peerId, name: typeof att.name === "string" ? att.name : "" });
      }
    }
    return entries;
  }

  private prune(now: number): boolean {
    let peersChanged = false;
    for (const [id, entry] of this.httpPeers) {
      if (now - entry.lastSeen > PEER_TTL_MS) {
        this.httpPeers.delete(id);
        peersChanged = true;
      }
    }
    if (this.httpSignals.length > 0) {
      this.httpSignals = this.httpSignals.filter((row) => now - row.createdAt <= SIGNAL_TTL_MS);
    }
    return peersChanged;
  }

  private mergedPeers(now: number, exclude?: ReadonlySet<WebSocket>): PeerRow[] {
    const byId = new Map<string, PeerRow>();
    for (const [id, entry] of this.httpPeers) {
      if (now - entry.lastSeen <= PEER_TTL_MS) {
        byId.set(id, { id, name: entry.name, ws: false });
      }
    }
    for (const entry of this.wsEntries(exclude)) {
      byId.set(entry.peerId, { id: entry.peerId, name: entry.name, ws: true });
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)).slice(0, MAX_PEERS);
  }

  private sendWs(ws: WebSocket, text: string): boolean {
    try {
      ws.send(text);
      return true;
    } catch {
      return false;
    }
  }

  private broadcastPeers(now: number, exclude?: ReadonlySet<WebSocket>): void {
    const sockets = this.wsEntries(exclude);
    if (sockets.length === 0) return;
    const wire = JSON.stringify({ t: "peers", peers: this.mergedPeers(now, exclude) });
    for (const entry of sockets) {
      this.sendWs(entry.ws, wire);
    }
  }

  private enqueueHttpSignal(from: string, to: string, kind: SignalKind, payload: unknown, now: number): void {
    if (isCoalescableStatePayload(kind, payload)) {
      for (let i = this.httpSignals.length - 1; i >= 0; i--) {
        const row = this.httpSignals[i];
        if (row && row.from === from && row.to === to && isCoalescableStatePayload(row.kind, row.payload)) {
          this.httpSignals.splice(i, 1);
          break;
        }
      }
    }
    this.httpSignals.push({
      id: this.allocateSeq(now),
      from,
      to,
      kind,
      payload,
      createdAt: now,
    });
    while (this.httpSignals.length > MAX_SIGNALS) {
      const dropStateIdx = this.httpSignals.findIndex((row) => row.kind === "state");
      this.httpSignals.splice(dropStateIdx >= 0 ? dropStateIdx : 0, 1);
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response(JSON.stringify({ error: "expected websocket upgrade" }), {
        status: 426,
        headers: { "content-type": "application/json", upgrade: "websocket" },
      });
    }
    const url = new URL(request.url);
    const peer = parseId(url.searchParams.get("peer"));
    const name = (url.searchParams.get("name") ?? "").slice(0, 64);
    if (!peer) {
      return new Response(JSON.stringify({ error: "invalid query" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    const now = Date.now();
    this.prune(now);

    const existing = this.wsEntries();
    const replaced = new Set<WebSocket>();
    const distinctOthers = new Set<string>();
    for (const id of this.httpPeers.keys()) {
      if (id !== peer) distinctOthers.add(id);
    }
    for (const entry of existing) {
      if (entry.peerId === peer) replaced.add(entry.ws);
      else distinctOthers.add(entry.peerId);
    }
    if (distinctOthers.size >= MAX_PEERS) {
      return new Response(JSON.stringify({ error: "room full" }), {
        status: 429,
        headers: { "content-type": "application/json" },
      });
    }

    this.httpPeers.delete(peer);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ peerId: peer, name } satisfies WsAttachment);
    for (const old of replaced) {
      safeClose(old, 1000, "replaced");
    }
    this.broadcastPeers(now, replaced);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > MAX_BODY_BYTES) return;
    if (message === "ping") {
      this.sendWs(ws, "pong");
      return;
    }
    let att: WsAttachment | null = null;
    try {
      att = ws.deserializeAttachment() as WsAttachment | null;
    } catch {
      att = null;
    }
    if (!att?.peerId) {
      safeClose(ws, 1008, "missing peer identity");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const msg = parsed as Record<string, unknown>;
    const now = Date.now();
    const prunedPeer = this.prune(now);

    if (msg.t === "sync") {
      this.sendWs(ws, JSON.stringify({ t: "peers", peers: this.mergedPeers(now) }));
      return;
    }

    if (msg.t === "d" && msg.d !== undefined) {
      const ch = msg.ch === "reliable" ? "reliable" : "state";
      const encoded = JSON.stringify(msg.d);
      if (!encoded || encoded.length > MAX_PAYLOAD_BYTES) return;
      const hasTarget = msg.to !== undefined && msg.to !== null;
      const to = hasTarget ? parseId(msg.to) : null;
      if (hasTarget && (!to || to === att.peerId)) return;

      const wire = JSON.stringify({ t: "d", from: att.peerId, d: msg.d, ch });
      for (const entry of this.wsEntries()) {
        if (entry.peerId === att.peerId) continue;
        if (to && entry.peerId !== to) continue;
        this.sendWs(entry.ws, wire);
      }
      const httpPayload = ch === "reliable" ? { d: msg.d, ch } : { d: msg.d };
      if (to) {
        if (this.httpPeers.has(to)) {
          this.enqueueHttpSignal(att.peerId, to, "state", httpPayload, now);
        }
      } else {
        for (const httpId of this.httpPeers.keys()) {
          if (httpId !== att.peerId) {
            this.enqueueHttpSignal(att.peerId, httpId, "state", httpPayload, now);
          }
        }
      }
    } else if (msg.t === "sig" && msg.payload !== undefined) {
      const to = parseId(msg.to);
      const kind =
        typeof msg.kind === "string" && RTC_KINDS.has(msg.kind as RtcSignalKind)
          ? (msg.kind as RtcSignalKind)
          : null;
      if (!to || to === att.peerId || !kind) return;
      const encoded = JSON.stringify(msg.payload);
      if (!encoded || encoded.length > MAX_PAYLOAD_BYTES) return;
      const wire = JSON.stringify({ t: "sig", from: att.peerId, kind, payload: msg.payload });
      for (const entry of this.wsEntries()) {
        if (entry.peerId === to) this.sendWs(entry.ws, wire);
      }
      if (this.httpPeers.has(to)) {
        this.enqueueHttpSignal(att.peerId, to, kind, msg.payload, now);
      }
    }

    if (prunedPeer) {
      this.broadcastPeers(now);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    safeClose(ws, code, reason);
    const now = Date.now();
    this.prune(now);
    this.broadcastPeers(now, new Set([ws]));
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    safeClose(ws, 1011, "socket error");
    const now = Date.now();
    this.prune(now);
    this.broadcastPeers(now, new Set([ws]));
  }

  async poll(peer: string, name: string, since: number): Promise<RtcPollResult> {
    const now = Date.now();
    const prunedPeer = this.prune(now);
    const cleanName = name.slice(0, 64);
    const prev = this.httpPeers.get(peer);
    const current = this.mergedPeers(now);
    if (!current.some((row) => row.id === peer) && current.length >= MAX_PEERS) {
      return { status: 429, body: { error: "room full" } };
    }
    this.httpPeers.set(peer, { name: cleanName, lastSeen: now });
    const signals: SignalRow[] = this.httpSignals
      .filter((row) => row.to === peer && row.id > since)
      .slice(0, 200)
      .map((row) => ({ id: row.id, from: row.from, kind: row.kind, payload: row.payload }));
    const peers = this.mergedPeers(now);
    if (prunedPeer || !prev || prev.name !== cleanName) {
      this.broadcastPeers(now);
    }
    return { status: 200, body: { peers, signals } };
  }

  async signal(from: string, to: string, kind: SignalKind, payloadJson: string): Promise<RtcWriteResult> {
    const now = Date.now();
    const prunedPeer = this.prune(now);
    const payload = JSON.parse(payloadJson) as unknown;
    let deliveredWs = false;
    const targets = this.wsEntries().filter((entry) => entry.peerId === to);
    if (targets.length > 0) {
      let wire: string;
      if (kind === "state") {
        const envelope =
          payload && typeof payload === "object" && "d" in payload
            ? (payload as { d: unknown; ch?: unknown })
            : { d: payload, ch: "state" };
        const ch = envelope.ch === "reliable" ? "reliable" : "state";
        wire = JSON.stringify({ t: "d", from, d: envelope.d, ch });
      } else {
        wire = JSON.stringify({ t: "sig", from, kind, payload });
      }
      for (const entry of targets) {
        if (this.sendWs(entry.ws, wire)) deliveredWs = true;
      }
    }
    if (!deliveredWs || this.httpPeers.has(to)) {
      this.enqueueHttpSignal(from, to, kind, payload, now);
    }
    if (prunedPeer) {
      this.broadcastPeers(now);
    }
    return { status: 200, body: { ok: true } };
  }

  async leave(peer: string): Promise<RtcWriteResult> {
    const now = Date.now();
    const removed = this.httpPeers.delete(peer);
    this.httpSignals = this.httpSignals.filter((row) => row.from !== peer && row.to !== peer);
    const prunedPeer = this.prune(now);
    if (removed || prunedPeer) {
      this.broadcastPeers(now);
    }
    return { status: 200, body: { ok: true } };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    if (origin && !isAllowedOrigin(origin, env.EXTRA_ORIGINS)) {
      return json({ error: "origin not allowed" }, 403, null);
    }
    const allowedOrigin = origin && isAllowedOrigin(origin, env.EXTRA_ORIGINS) ? origin : null;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
    }

    if (url.pathname === "/health") {
      return json(
        { ok: true, service: "music-torus-rtc", transports: ["ws", "http"], features: ["presets-popular"] },
        200,
        allowedOrigin,
      );
    }

    if (url.pathname === "/api/presets/popular") {
      try {
        const stub = env.RTC_ROOM.getByName(PRESET_STATS_ROOM);
        if (request.method === "GET") {
          const stats = await stub.getPresetStats();
          return json(stats, 200, allowedOrigin);
        }
        if (request.method === "POST") {
          const raw = await request.text();
          if (raw.length > 512) {
            return json({ error: "payload too large" }, 413, allowedOrigin);
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            return json({ error: "invalid JSON" }, 400, allowedOrigin);
          }
          const id =
            parsed && typeof parsed === "object" && typeof (parsed as { id?: unknown }).id === "string"
              ? (parsed as { id: string }).id.trim()
              : "";
          if (!VALID_PRESET_IDS.has(id)) {
            return json({ error: "unknown preset" }, 400, allowedOrigin);
          }
          const stats = await stub.recordPresetPlay(id);
          return json({ ok: true, ...stats }, 200, allowedOrigin);
        }
        return json({ error: "method not allowed" }, 405, allowedOrigin);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "preset_stats_error",
            message: error instanceof Error ? error.message : String(error),
          }),
        );
        return json({ error: "preset stats unavailable" }, 500, allowedOrigin);
      }
    }

    if (url.pathname === "/api/ws") {
      if (request.method !== "GET") {
        return json({ error: "method not allowed" }, 405, allowedOrigin);
      }
      const room = parseId(url.searchParams.get("room"));
      const peer = parseId(url.searchParams.get("peer"));
      if (!room || !peer) {
        return json({ error: "invalid query" }, 400, allowedOrigin);
      }
      try {
        const stub = env.RTC_ROOM.getByName(room);
        return await stub.fetch(request);
      } catch (error) {
        console.error(
          JSON.stringify({ event: "ws_error", message: error instanceof Error ? error.message : String(error) }),
        );
        return json({ error: "signaling failed" }, 500, allowedOrigin);
      }
    }

    if (url.pathname !== "/api/rtc") {
      return json({ error: "not found" }, 404, allowedOrigin);
    }

    try {
      if (request.method === "GET") {
        const room = parseId(url.searchParams.get("room"));
        const peer = parseId(url.searchParams.get("peer"));
        const name = (url.searchParams.get("name") ?? "").slice(0, 64);
        const since = Number.parseInt(url.searchParams.get("since") ?? "0", 10);
        if (!room || !peer || !Number.isFinite(since) || since < 0) {
          return json({ error: "invalid query" }, 400, allowedOrigin);
        }
        const stub = env.RTC_ROOM.getByName(room);
        const result = await stub.poll(peer, name, since);
        return json(result.body, result.status, allowedOrigin);
      }

      if (request.method === "POST") {
        const raw = await request.text();
        if (raw.length > MAX_BODY_BYTES) {
          return json({ error: "payload too large" }, 413, allowedOrigin);
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return json({ error: "invalid JSON" }, 400, allowedOrigin);
        }
        if (!parsed || typeof parsed !== "object") {
          return json({ error: "invalid request" }, 400, allowedOrigin);
        }
        const msg = parsed as Record<string, unknown>;
        const room = parseId(msg.room);
        if (!room) return json({ error: "invalid request" }, 400, allowedOrigin);
        const stub = env.RTC_ROOM.getByName(room);

        if (msg.op === "signal") {
          const from = parseId(msg.from);
          const to = parseId(msg.to);
          const kind =
            typeof msg.kind === "string" && KINDS.has(msg.kind as SignalKind)
              ? (msg.kind as SignalKind)
              : null;
          if (!from || !to || !kind || msg.payload === undefined) {
            return json({ error: "invalid request" }, 400, allowedOrigin);
          }
          const payloadJson = JSON.stringify(msg.payload);
          if (payloadJson.length > MAX_PAYLOAD_BYTES) {
            return json({ error: "payload too large" }, 400, allowedOrigin);
          }
          const result = await stub.signal(from, to, kind, payloadJson);
          return json(result.body, result.status, allowedOrigin);
        }

        if (msg.op === "leave") {
          const peer = parseId(msg.peer);
          if (!peer) return json({ error: "invalid request" }, 400, allowedOrigin);
          const result = await stub.leave(peer);
          return json(result.body, result.status, allowedOrigin);
        }

        return json({ error: "invalid request" }, 400, allowedOrigin);
      }

      return json({ error: "method not allowed" }, 405, allowedOrigin);
    } catch (error) {
      console.error(
        JSON.stringify({ event: "rtc_error", message: error instanceof Error ? error.message : String(error) }),
      );
      return json({ error: "signaling failed" }, 500, allowedOrigin);
    }
  },
};

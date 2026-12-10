import { DurableObject } from "cloudflare:workers";

export type SignalKind = "offer" | "answer" | "ice" | "state";

export interface PeerRow {
  id: string;
  name: string;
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

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const KINDS = new Set<SignalKind>(["offer", "answer", "ice", "state"]);
const PEER_TTL_MS = 30_000;
const SIGNAL_TTL_MS = 60_000;
const MAX_PEERS = 16;
const MAX_SIGNALS = 256;
const MAX_PAYLOAD_BYTES = 32_768;
const MAX_BODY_BYTES = 48_000;

const ALLOWED_ORIGINS = new Set([
  "https://maximusmaximus.github.io",
  "https://torus.grok.me",
]);

function isAllowedOrigin(origin: string, extra?: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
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

/**
 * Per-room SQLite-backed Durable Object brokering WebRTC SDP/ICE signaling and
 * short-lived HTTP "state" relay frames for a single Torus pairing room.
 */
export class RtcRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS peers (
          peer_id TEXT PRIMARY KEY,
          name TEXT NOT NULL DEFAULT '',
          last_seen INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS signals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          to_peer TEXT NOT NULL,
          from_peer TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS signals_inbox ON signals (to_peer, id);
      `);
    });
  }

  private prune(now: number): void {
    this.ctx.storage.sql.exec("DELETE FROM peers WHERE last_seen < ?", now - PEER_TTL_MS);
    this.ctx.storage.sql.exec("DELETE FROM signals WHERE created_at < ?", now - SIGNAL_TTL_MS);
  }

  private async scheduleSweep(now: number): Promise<void> {
    const peerCount =
      this.ctx.storage.sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM peers").one()?.c ?? 0;
    const sigCount =
      this.ctx.storage.sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM signals").one()?.c ?? 0;
    if (peerCount > 0 || sigCount > 0) {
      await this.ctx.storage.setAlarm(now + SIGNAL_TTL_MS);
    }
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    this.prune(now);
    await this.scheduleSweep(now);
  }

  async poll(peer: string, name: string, since: number): Promise<RtcPollResult> {
    const now = Date.now();
    this.prune(now);
    const existing = this.ctx.storage.sql
      .exec<{ peer_id: string }>("SELECT peer_id FROM peers WHERE peer_id = ?", peer)
      .toArray();
    if (existing.length === 0) {
      const count =
        this.ctx.storage.sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM peers").one()?.c ?? 0;
      if (count >= MAX_PEERS) return { status: 429, body: { error: "room full" } };
    }
    this.ctx.storage.sql.exec(
      `INSERT INTO peers (peer_id, name, last_seen) VALUES (?, ?, ?)
       ON CONFLICT (peer_id) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen`,
      peer,
      name.slice(0, 64),
      now,
    );
    const rawSignals = this.ctx.storage.sql
      .exec<{ id: number; from_peer: string; kind: SignalKind; payload: string }>(
        "SELECT id, from_peer, kind, payload FROM signals WHERE to_peer = ? AND id > ? ORDER BY id LIMIT 200",
        peer,
        since,
      )
      .toArray();
    const peers = this.ctx.storage.sql
      .exec<{ peer_id: string; name: string }>(
        "SELECT peer_id, name FROM peers ORDER BY peer_id LIMIT ?",
        MAX_PEERS,
      )
      .toArray()
      .map((row) => ({ id: row.peer_id, name: row.name }));
    const signals: SignalRow[] = rawSignals.map((row) => ({
      id: Number(row.id),
      from: row.from_peer,
      kind: row.kind,
      payload: JSON.parse(row.payload) as unknown,
    }));
    await this.scheduleSweep(now);
    return { status: 200, body: { peers, signals } };
  }

  async signal(from: string, to: string, kind: SignalKind, payloadJson: string): Promise<RtcWriteResult> {
    const now = Date.now();
    this.prune(now);
    this.ctx.storage.sql.exec(
      "INSERT INTO signals (to_peer, from_peer, kind, payload, created_at) VALUES (?, ?, ?, ?, ?)",
      to,
      from,
      kind,
      payloadJson,
      now,
    );
    this.ctx.storage.sql.exec(
      `DELETE FROM signals WHERE id NOT IN (SELECT id FROM signals ORDER BY id DESC LIMIT ?)`,
      MAX_SIGNALS,
    );
    await this.scheduleSweep(now);
    return { status: 200, body: { ok: true } };
  }

  async leave(peer: string): Promise<RtcWriteResult> {
    const now = Date.now();
    this.ctx.storage.sql.exec("DELETE FROM peers WHERE peer_id = ?", peer);
    this.ctx.storage.sql.exec("DELETE FROM signals WHERE from_peer = ? OR to_peer = ?", peer, peer);
    this.prune(now);
    await this.scheduleSweep(now);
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
      return json({ ok: true, service: "music-torus-rtc" }, 200, allowedOrigin);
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
      console.error(JSON.stringify({ event: "rtc_error", message: error instanceof Error ? error.message : String(error) }));
      return json({ error: "signaling failed" }, 500, allowedOrigin);
    }
  },
};

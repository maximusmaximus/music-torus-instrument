/**
 * Drop-in reference signaling handler for the hosted TanStack Start / Postgres
 * app (copy to `src/lib/multiplayer/signaling.server.ts`).
 *
 * Fixes two issues affecting `torus.grok.me`:
 * 1. Allows `kind: "state"` in addition to `offer`, `answer`, and `ice`, matching
 *    the client's HTTP relay fallback when WebRTC data channels are negotiating.
 * 2. Normalizes both array rows and `{ rows }` driver outputs, keeps ephemeral
 *    pruning best-effort so GC glitches cannot break joins, and clears failed
 *    schema promises so subsequent requests recover immediately once Postgres
 *    is reachable again.
 */
import { z } from "zod";
import { getSql, type Sql } from "@/lib/db";

const ID = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);

const signalSchema = z.object({
  op: z.literal("signal"),
  room: ID,
  from: ID,
  to: ID,
  kind: z.enum(["offer", "answer", "ice", "state"]),
  payload: z.unknown().refine((value) => {
    if (value === undefined) return false;
    try {
      return JSON.stringify(value).length <= 32_768;
    } catch {
      return false;
    }
  }, { message: "payload too large" }),
});

const leaveSchema = z.object({
  op: z.literal("leave"),
  room: ID,
  peer: ID,
});

const postSchema = z.discriminatedUnion("op", [signalSchema, leaveSchema]);

const PEER_TTL_SECONDS = 30;
const SIGNAL_TTL_SECONDS = 60;

const globalRef = globalThis as typeof globalThis & {
  __rtcSchemaPromise__?: Promise<void>;
};

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

function ensureSchema(sql: Sql): Promise<void> {
  globalRef.__rtcSchemaPromise__ ??= (async () => {
    await sql.query(
      `CREATE TABLE IF NOT EXISTS webrtc_peers (
         room TEXT NOT NULL,
         peer_id TEXT NOT NULL,
         name TEXT NOT NULL DEFAULT '',
         last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
         PRIMARY KEY (room, peer_id)
       )`,
    );
    await sql.query(
      `CREATE TABLE IF NOT EXISTS webrtc_signals (
         id BIGSERIAL PRIMARY KEY,
         room TEXT NOT NULL,
         to_peer TEXT NOT NULL,
         from_peer TEXT NOT NULL,
         kind TEXT NOT NULL,
         payload JSONB NOT NULL,
         created_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );
    await sql.query(
      `CREATE INDEX IF NOT EXISTS webrtc_signals_inbox
         ON webrtc_signals (room, to_peer, id)`,
    );
  })().catch((err) => {
    globalRef.__rtcSchemaPromise__ = undefined;
    throw err;
  });
  return globalRef.__rtcSchemaPromise__;
}

async function roster(sql: Sql, room: string): Promise<Array<{ id: string; name: string }>> {
  const res = await sql.query(
    `SELECT peer_id, name FROM webrtc_peers
     WHERE room = $1 AND last_seen > now() - make_interval(secs => $2)
     ORDER BY peer_id LIMIT 32`,
    [room, PEER_TTL_SECONDS],
  );
  return rowsOf<{ peer_id: string; name: string }>(res).map((row) => ({
    id: row.peer_id,
    name: row.name,
  }));
}

async function touchPeer(sql: Sql, room: string, peer: string, name: string): Promise<void> {
  await sql.query(
    `INSERT INTO webrtc_peers (room, peer_id, name, last_seen)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (room, peer_id)
     DO UPDATE SET last_seen = now(), name = EXCLUDED.name`,
    [room, peer, name],
  );
}

async function pruneBestEffort(sql: Sql): Promise<void> {
  try {
    await Promise.all([
      sql.query(`DELETE FROM webrtc_signals WHERE created_at < now() - make_interval(secs => $1)`, [
        SIGNAL_TTL_SECONDS,
      ]),
      sql.query(`DELETE FROM webrtc_peers WHERE last_seen < now() - make_interval(secs => $1)`, [
        PEER_TTL_SECONDS,
      ]),
    ]);
  } catch (err) {
    console.warn("[rtc] prune warning:", err);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function classifyDbStatus(error: unknown): number {
  const msg = error instanceof Error ? error.message.toLowerCase() : "";
  if (
    msg.includes("database_url") ||
    msg.includes("econnrefused") ||
    msg.includes("enotfound") ||
    msg.includes("timeout") ||
    msg.includes("connection terminated") ||
    msg.includes("endpoint has been disabled")
  ) {
    return 503;
  }
  return 500;
}

async function handleGet(url: URL): Promise<Response> {
  const parsed = z
    .object({
      room: ID,
      peer: ID,
      name: z.string().max(64).default(""),
      since: z.coerce.number().int().min(0).default(0),
    })
    .safeParse({
      room: url.searchParams.get("room"),
      peer: url.searchParams.get("peer"),
      name: url.searchParams.get("name") ?? "",
      since: url.searchParams.get("since") ?? 0,
    });
  if (!parsed.success) return json({ error: "invalid query" }, 400);
  const { room, peer, name, since } = parsed.data;

  const sql = await getSql();
  await ensureSchema(sql);
  if (since === 0 || Math.random() < 0.02) await pruneBestEffort(sql);
  await touchPeer(sql, room, peer, name);
  const res = await sql.query(
    `SELECT id, from_peer, kind, payload FROM webrtc_signals
     WHERE room = $1 AND to_peer = $2 AND id > $3
     ORDER BY id LIMIT 200`,
    [room, peer, since],
  );
  const rows = rowsOf<{ id: number | string; from_peer: string; kind: string; payload: unknown }>(res);
  return json({
    peers: await roster(sql, room),
    signals: rows.map((row) => ({
      id: Number(row.id),
      from: row.from_peer,
      kind: row.kind,
      payload: typeof row.payload === "string" ? (JSON.parse(row.payload) as unknown) : row.payload,
    })),
  });
}

async function handlePost(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) return json({ error: "invalid request" }, 400);
  const msg = parsed.data;

  const sql = await getSql();
  await ensureSchema(sql);
  if (msg.op === "signal") {
    await sql.query(
      `INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [msg.room, msg.to, msg.from, msg.kind, JSON.stringify(msg.payload)],
    );
  } else {
    await sql.query(`DELETE FROM webrtc_peers WHERE room = $1 AND peer_id = $2`, [msg.room, msg.peer]);
  }
  return json({ ok: true });
}

export async function handleSignaling(request: Request): Promise<Response> {
  try {
    if (request.method === "GET") return await handleGet(new URL(request.url));
    if (request.method === "POST") return await handlePost(request);
    return json({ error: "method not allowed" }, 405);
  } catch (error) {
    const status = classifyDbStatus(error);
    console.error(`[rtc] signaling error (${status}):`, error);
    return json({ error: status === 503 ? "signaling database unavailable" : "signaling failed" }, status);
  }
}

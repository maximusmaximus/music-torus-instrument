export type RtcSignalKind = "offer" | "answer" | "ice" | "state";

export type RtcPeerRecord = {
  id: string;
  name: string;
  lastSeen: number;
};

export type RtcSignalRecord = {
  id: number;
  from: string;
  to: string;
  kind: RtcSignalKind;
  payload: unknown;
  createdAt: number;
};

export type RtcRoomBucket = {
  peers: Map<string, RtcPeerRecord>;
  signals: RtcSignalRecord[];
  nextId: number;
};

export type MemoryRtcStore = Map<string, RtcRoomBucket>;

export const PEER_TTL_MS = 30_000;
export const SIGNAL_TTL_MS = 60_000;
export const MAX_PEERS = 16;
export const MAX_SIGNALS = 256;
export const MAX_PAYLOAD_BYTES = 32_768;
export const MAX_RTC_BODY_BYTES = 48_000;

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const KINDS = new Set<RtcSignalKind>(["offer", "answer", "ice", "state"]);

export function createMemoryRtc(): MemoryRtcStore {
  return new Map();
}

export type MemoryPopularStore = Map<string, number>;

export function createMemoryPopular(): MemoryPopularStore {
  return new Map();
}

const PRESET_ID_RE = /^[a-z0-9-]{3,48}$/;

function readPopularSnapshot(store: MemoryPopularStore): { counts: Record<string, number>; totalPlays: number } {
  const counts: Record<string, number> = {};
  let totalPlays = 0;
  for (const [id, plays] of store) {
    if (plays > 0) {
      counts[id] = plays;
      totalPlays += plays;
    }
  }
  return { counts, totalPlays };
}

export function handleMemoryPopular(
  store: MemoryPopularStore,
  req: { method: string; bodyText?: string; allowedIds?: ReadonlySet<string> },
): { status: number; body: unknown } {
  if (req.method === "GET") {
    return { status: 200, body: readPopularSnapshot(store) };
  }
  if (req.method === "POST") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(req.bodyText ?? "");
    } catch {
      return { status: 400, body: { error: "invalid JSON" } };
    }
    const id =
      parsed && typeof parsed === "object" && typeof (parsed as { id?: unknown }).id === "string"
        ? (parsed as { id: string }).id.trim()
        : "";
    if (!PRESET_ID_RE.test(id) || (req.allowedIds && !req.allowedIds.has(id))) {
      return { status: 400, body: { error: "unknown preset" } };
    }
    store.set(id, (store.get(id) ?? 0) + 1);
    return { status: 200, body: { ok: true, ...readPopularSnapshot(store) } };
  }
  return { status: 405, body: { error: "method not allowed" } };
}

function parseId(value: unknown): string | null {
  return typeof value === "string" && ID_RE.test(value) ? value : null;
}

function getBucket(store: MemoryRtcStore, room: string): RtcRoomBucket {
  let bucket = store.get(room);
  if (!bucket) {
    bucket = { peers: new Map(), signals: [], nextId: 1 };
    store.set(room, bucket);
  }
  return bucket;
}

function pruneBucket(store: MemoryRtcStore, room: string, bucket: RtcRoomBucket, now: number): void {
  for (const [id, peer] of bucket.peers) {
    if (now - peer.lastSeen > PEER_TTL_MS) bucket.peers.delete(id);
  }
  bucket.signals = bucket.signals.filter((row) => now - row.createdAt <= SIGNAL_TTL_MS);
  if (bucket.signals.length > MAX_SIGNALS) {
    bucket.signals.splice(0, bucket.signals.length - MAX_SIGNALS);
  }
  if (bucket.peers.size === 0 && bucket.signals.length === 0) {
    store.delete(room);
  }
}

export function handleMemoryRtc(
  store: MemoryRtcStore,
  req: { method: string; url: URL; bodyText?: string; now?: number },
): { status: number; body: unknown } {
  const now = req.now ?? Date.now();
  if (req.method === "GET") {
    const room = parseId(req.url.searchParams.get("room"));
    const peer = parseId(req.url.searchParams.get("peer"));
    const name = (req.url.searchParams.get("name") ?? "").slice(0, 64);
    const since = Number.parseInt(req.url.searchParams.get("since") ?? "0", 10);
    if (!room || !peer || !Number.isFinite(since) || since < 0) {
      return { status: 400, body: { error: "invalid query" } };
    }
    const bucket = getBucket(store, room);
    pruneBucket(store, room, bucket, now);
    store.set(room, bucket);
    if (!bucket.peers.has(peer) && bucket.peers.size >= MAX_PEERS) {
      return { status: 429, body: { error: "room full" } };
    }
    bucket.peers.set(peer, { id: peer, name, lastSeen: now });
    const signals = bucket.signals
      .filter((row) => row.to === peer && row.id > since)
      .slice(0, 200)
      .map((row) => ({ id: row.id, from: row.from, kind: row.kind, payload: row.payload }));
    const peers = [...bucket.peers.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, MAX_PEERS)
      .map((row) => ({ id: row.id, name: row.name }));
    return { status: 200, body: { peers, signals } };
  }

  if (req.method === "POST") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(req.bodyText ?? "");
    } catch {
      return { status: 400, body: { error: "invalid JSON" } };
    }
    if (!parsed || typeof parsed !== "object") {
      return { status: 400, body: { error: "invalid request" } };
    }
    const msg = parsed as Record<string, unknown>;
    const room = parseId(msg.room);
    if (!room) return { status: 400, body: { error: "invalid request" } };
    const bucket = getBucket(store, room);
    pruneBucket(store, room, bucket, now);
    if (msg.op === "signal") {
      const from = parseId(msg.from);
      const to = parseId(msg.to);
      const kind =
        typeof msg.kind === "string" && KINDS.has(msg.kind as RtcSignalKind)
          ? (msg.kind as RtcSignalKind)
          : null;
      if (!from || !to || !kind || msg.payload === undefined) {
        pruneBucket(store, room, bucket, now);
        return { status: 400, body: { error: "invalid request" } };
      }
      const encoded = JSON.stringify(msg.payload);
      if (encoded.length > MAX_PAYLOAD_BYTES) {
        return { status: 400, body: { error: "payload too large" } };
      }
      store.set(room, bucket);
      bucket.signals.push({
        id: bucket.nextId++,
        from,
        to,
        kind,
        payload: msg.payload,
        createdAt: now,
      });
      if (bucket.signals.length > MAX_SIGNALS) {
        bucket.signals.splice(0, bucket.signals.length - MAX_SIGNALS);
      }
      return { status: 200, body: { ok: true } };
    }
    if (msg.op === "leave") {
      const peer = parseId(msg.peer);
      if (!peer) return { status: 400, body: { error: "invalid request" } };
      bucket.peers.delete(peer);
      bucket.signals = bucket.signals.filter((row) => row.from !== peer && row.to !== peer);
      pruneBucket(store, room, bucket, now);
      return { status: 200, body: { ok: true } };
    }
    return { status: 400, body: { error: "invalid request" } };
  }

  return { status: 405, body: { error: "method not allowed" } };
}

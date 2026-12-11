export type PairRole = "solo" | "stage" | "hand" | "ear";

export type PeerTransport = "direct" | "ws" | "relay" | null;

export type RoomPeer = {
  id: string;
  name: string;
  connectionState: string;
  via?: PeerTransport;
  terminal?: boolean;
};

/** Default same-origin signaling route when VITE_RTC_URL is unset. */
export const DEFAULT_RTC_URL = "/api/rtc";

/** Resolve the signaling endpoint URL, trimming whitespace and trailing slashes. */
export function resolveRtcUrl(configured?: string | null): string {
  const trimmed = typeof configured === "string" ? configured.trim() : "";
  if (!trimmed) return DEFAULT_RTC_URL;
  return trimmed.replace(/\/+$/, "") || DEFAULT_RTC_URL;
}

/** Derive the companion WebSocket relay endpoint (/api/ws) from a signaling HTTP URL. */
export function resolveWsUrl(configured?: string | null, baseHref?: string): string {
  const rtc = resolveRtcUrl(configured);
  const fallbackBase =
    baseHref ?? (typeof window !== "undefined" && window.location?.href ? window.location.href : "https://localhost/");
  const url = new URL(rtc, fallbackBase);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const cleanPath = url.pathname.replace(/\/+$/, "");
  url.pathname = cleanPath.endsWith("/api/rtc") ? `${cleanPath.slice(0, -"/api/rtc".length)}/api/ws` : `${cleanPath}/ws`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

/** Derive the global preset popularity endpoint (/api/presets/popular) from a signaling HTTP URL. */
export function resolvePopularUrl(configured?: string | null, baseHref?: string): string {
  const rtc = resolveRtcUrl(configured);
  if (rtc === DEFAULT_RTC_URL) return "/api/presets/popular";
  const fallbackBase =
    baseHref ?? (typeof window !== "undefined" && window.location?.href ? window.location.href : "https://localhost/");
  const url = new URL(rtc, fallbackBase);
  const cleanPath = url.pathname.replace(/\/+$/, "");
  url.pathname = cleanPath.endsWith("/api/rtc")
    ? `${cleanPath.slice(0, -"/api/rtc".length)}/api/presets/popular`
    : `${cleanPath}/presets/popular`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

/** How long recent wire traffic counts a peer as live across cellular jitter or lagging connectionState. */
export const PEER_ACTIVITY_TTL_MS = 8000;

/** How long a silent seated phone keeps control before a newly active controller takes over. */
export const SEAT_STALE_MS = 4500;

export function normalizePairCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
}

export function isAckMessage(data: unknown): boolean {
  return Boolean(data && typeof data === "object" && (data as { kind?: unknown }).kind === "ack");
}

export function classifySignalingStatus(status: number | null): { ok: boolean; message: string } {
  if (status !== null && status >= 200 && status < 300) {
    return { ok: true, message: "" };
  }
  if (status === 404 || status === 405 || status === 501) {
    return {
      ok: false,
      message: "Pairing isn’t enabled on this host. Keep playing solo right here.",
    };
  }
  if (status !== null && status >= 500) {
    return {
      ok: false,
      message: `Pairing server returned ${status}. Keep playing solo right here and retry later.`,
    };
  }
  if (status === 429) {
    return {
      ok: false,
      message: "That room is full. Generate a new code or play solo here.",
    };
  }
  if (status !== null) {
    return {
      ok: false,
      message: `Pairing request failed (${status}). Check the code or play solo here.`,
    };
  }
  return {
    ok: false,
    message: "Can’t reach the pairing server. Check your connection or play solo here.",
  };
}

export function isPeerUp(peer: RoomPeer, lastHeardAt: number | undefined, now: number): boolean {
  if (peer.via === "direct" || peer.via === "ws" || peer.via === "relay") return true;
  if (peer.connectionState === "connected") return true;
  if (peer.connectionState === "closed") return false;
  return lastHeardAt !== undefined && now - lastHeardAt <= PEER_ACTIVITY_TTL_MS;
}

function relevantPeers(role: PairRole, peers: RoomPeer[]): RoomPeer[] {
  return role === "stage"
    ? peers.filter((peer) => peer.name === "hand")
    : peers.filter((peer) => peer.name === "stage" || peer.name === "");
}

export function evaluateRoomPeers(
  role: PairRole,
  peers: RoomPeer[],
  lastHeardByPeer: ReadonlyMap<string, number>,
  now: number,
  options?: { relayAvailable?: boolean },
): { liveIds: string[]; pending: boolean; blocked: boolean; hasTargetRoster: boolean } {
  const relevant = relevantPeers(role, peers);
  const live = relevant.filter((peer) => isPeerUp(peer, lastHeardByPeer.get(peer.id), now));
  const pending = relevant.some(
    (peer) =>
      !isPeerUp(peer, lastHeardByPeer.get(peer.id), now) &&
      (options?.relayAvailable ||
        (!peer.terminal && peer.connectionState !== "failed" && peer.connectionState !== "closed")),
  );
  const blocked =
    !options?.relayAvailable &&
    live.length === 0 &&
    relevant.length > 0 &&
    relevant.every((peer) => peer.terminal || peer.connectionState === "failed");
  return {
    liveIds: live.map((peer) => peer.id),
    pending,
    blocked,
    hasTargetRoster: relevant.length > 0,
  };
}

/** Summarize whether active peer traffic is using a verified direct link or cloud relay. */
export function describeTransport(
  role: PairRole,
  peers: RoomPeer[],
  lastHeardByPeer: ReadonlyMap<string, number>,
  now: number,
): "direct" | "relay" | null {
  const live = relevantPeers(role, peers).filter((peer) => isPeerUp(peer, lastHeardByPeer.get(peer.id), now));
  if (live.length === 0) return null;
  const hasDirect = live.some(
    (peer) => peer.via === "direct" || (peer.via == null && peer.connectionState === "connected"),
  );
  return hasDirect ? "direct" : "relay";
}

/**
 * Keep the current seated hand while it stays connected and responsive.
 * If the seated peer went silent (e.g. a phone reload leaving a ghost slot)
 * and another connected hand is actively sending, transfer the seat cleanly.
 */
export function selectDriverSeat(
  currentSeat: string,
  liveHandIds: string[],
  lastStateByPeer: ReadonlyMap<string, number>,
  now: number,
  challengerId?: string,
): string {
  if (liveHandIds.length === 0) return "";
  if (!currentSeat || !liveHandIds.includes(currentSeat)) {
    if (challengerId && liveHandIds.includes(challengerId)) return challengerId;
    return liveHandIds[0] ?? "";
  }
  const currentSeen = lastStateByPeer.get(currentSeat);
  const currentSilent = currentSeen !== undefined && now - currentSeen > SEAT_STALE_MS;
  const currentNeverSent = currentSeen === undefined;
  if (challengerId && challengerId !== currentSeat && liveHandIds.includes(challengerId)) {
    if (currentSilent || currentNeverSent) return challengerId;
  }
  if (currentSilent) {
    const fresher = liveHandIds.find((id) => {
      const seen = lastStateByPeer.get(id);
      return id !== currentSeat && seen !== undefined && now - seen <= SEAT_STALE_MS;
    });
    if (fresher) return fresher;
  }
  return currentSeat;
}

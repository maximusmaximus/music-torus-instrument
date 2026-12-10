export type PairRole = "solo" | "stage" | "hand" | "ear";

export type RoomPeer = {
  id: string;
  name: string;
  connectionState: string;
  via?: "relay" | null;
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

/** How long recent wire traffic counts a peer as live when mobile Safari delays connectionState. */
export const PEER_ACTIVITY_TTL_MS = 2600;

/** How long a silent seated phone keeps control before a newly active controller takes over. */
export const SEAT_STALE_MS = 2500;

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
  if (peer.connectionState === "connected" || peer.via === "relay") return true;
  if (peer.connectionState === "closed") return false;
  return lastHeardAt !== undefined && now - lastHeardAt <= PEER_ACTIVITY_TTL_MS;
}

export function evaluateRoomPeers(
  role: PairRole,
  peers: RoomPeer[],
  lastHeardByPeer: ReadonlyMap<string, number>,
  now: number,
): { liveIds: string[]; pending: boolean; blocked: boolean; hasTargetRoster: boolean } {
  const relevant =
    role === "stage"
      ? peers.filter((peer) => peer.name === "hand")
      : peers.filter((peer) => peer.name === "stage" || peer.name === "");
  const live = relevant.filter((peer) => isPeerUp(peer, lastHeardByPeer.get(peer.id), now));
  const pending = relevant.some(
    (peer) =>
      !isPeerUp(peer, lastHeardByPeer.get(peer.id), now) &&
      !peer.terminal &&
      peer.connectionState !== "failed" &&
      peer.connectionState !== "closed",
  );
  const blocked =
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

/**
 * Keep the current seated hand while it stays connected and responsive.
 * If the seated peer went silent (e.g. a phone reload leaving a 30s ghost slot)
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

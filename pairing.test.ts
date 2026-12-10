import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifySignalingStatus,
  evaluateRoomPeers,
  isAckMessage,
  normalizePairCode,
  resolveRtcUrl,
  selectDriverSeat,
  SEAT_STALE_MS,
  type RoomPeer,
} from "./pairing.ts";

describe("pairing helpers", () => {
  it("normalizes pairing codes to four uppercase alphanumeric characters", () => {
    assert.equal(normalizePairCode(" ab-9z! "), "AB9Z");
    assert.equal(normalizePairCode("q7"), "Q7");
    assert.equal(normalizePairCode("abcdef"), "ABCD");
  });

  it("resolves the signaling URL with a safe same-origin fallback", () => {
    assert.equal(resolveRtcUrl(undefined), "/api/rtc");
    assert.equal(resolveRtcUrl("  "), "/api/rtc");
    assert.equal(
      resolveRtcUrl("https://music-torus-rtc.example.workers.dev/api/rtc/"),
      "https://music-torus-rtc.example.workers.dev/api/rtc",
    );
  });

  it("classifies signaling endpoint status codes with actionable messages", () => {
    assert.deepEqual(classifySignalingStatus(200), { ok: true, message: "" });
    const serverErr = classifySignalingStatus(500);
    assert.equal(serverErr.ok, false);
    assert.match(serverErr.message, /500/);
    assert.match(serverErr.message, /solo/i);

    const missing = classifySignalingStatus(404);
    assert.equal(missing.ok, false);
    assert.match(missing.message, /solo/i);

    const offline = classifySignalingStatus(null);
    assert.equal(offline.ok, false);
    assert.match(offline.message, /reach/i);
  });

  it("recognizes relay ack packets separately from WireState", () => {
    assert.equal(isAckMessage({ kind: "ack" }), true);
    assert.equal(isAckMessage({ kind: "seat", id: "p1" }), false);
    assert.equal(isAckMessage(null), false);
  });

  it("filters peers by role and honors recent wire traffic when connectionState lags", () => {
    const peers: RoomPeer[] = [
      { id: "h1", name: "hand", connectionState: "connecting", via: null },
      { id: "s1", name: "stage", connectionState: "connecting", via: null },
    ];
    const heard = new Map<string, number>([["s1", 9500]]);
    const handView = evaluateRoomPeers("hand", peers, heard, 10_000);
    assert.deepEqual(handView.liveIds, ["s1"]);
    assert.equal(handView.blocked, false);

    // Another phone in the room without a host stage does not count as linked.
    const handOnly = evaluateRoomPeers("hand", [peers[0]!], new Map(), 10_000);
    assert.deepEqual(handOnly.liveIds, []);
    assert.equal(handOnly.hasTargetRoster, false);

    // Failed/terminal peer surfaces as blocked.
    const blocked = evaluateRoomPeers(
      "hand",
      [{ id: "s1", name: "stage", connectionState: "failed", terminal: true }],
      new Map(),
      10_000,
    );
    assert.equal(blocked.blocked, true);

    // Stage only promotes "hand" peers as drivers.
    const stageView = evaluateRoomPeers(
      "stage",
      [
        { id: "e1", name: "ear", connectionState: "connected" },
        { id: "h2", name: "hand", connectionState: "connecting", via: "relay" },
      ],
      new Map(),
      10_000,
    );
    assert.deepEqual(stageView.liveIds, ["h2"]);
  });

  it("hands the driver seat over when the previous phone slot went silent after a reload", () => {
    const now = 20_000;
    const recent = new Map<string, number>([
      ["old", now - 200],
      ["fresh", now - 100],
    ]);
    assert.equal(selectDriverSeat("old", ["old", "fresh"], recent, now, "fresh"), "old");

    const stale = new Map<string, number>([
      ["old", now - SEAT_STALE_MS - 500],
      ["fresh", now - 50],
    ]);
    assert.equal(selectDriverSeat("old", ["old", "fresh"], stale, now, "fresh"), "fresh");
    assert.equal(selectDriverSeat("old", ["fresh"], stale, now), "fresh");
    assert.equal(selectDriverSeat("old", [], stale, now), "");
  });
});

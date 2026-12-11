import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifySignalingStatus,
  describeTransport,
  evaluateRoomPeers,
  isAckMessage,
  normalizePairCode,
  resolvePopularUrl,
  resolveRtcUrl,
  resolveWsUrl,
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

  it("resolves the signaling HTTP and WebSocket URLs with safe same-origin fallbacks", () => {
    assert.equal(resolveRtcUrl(undefined), "/api/rtc");
    assert.equal(resolveRtcUrl("  "), "/api/rtc");
    assert.equal(
      resolveRtcUrl("https://music-torus-rtc.example.workers.dev/api/rtc/"),
      "https://music-torus-rtc.example.workers.dev/api/rtc",
    );
    assert.equal(
      resolveWsUrl("https://music-torus-rtc.example.workers.dev/api/rtc/"),
      "wss://music-torus-rtc.example.workers.dev/api/ws",
    );
    assert.equal(
      resolveWsUrl("http://localhost:5173/api/rtc"),
      "ws://localhost:5173/api/ws",
    );
    assert.equal(
      resolveWsUrl("/api/rtc", "https://maximusmaximus.github.io/music-torus-instrument/"),
      "wss://maximusmaximus.github.io/api/ws",
    );
    assert.equal(resolvePopularUrl(undefined), "/api/presets/popular");
    assert.equal(
      resolvePopularUrl("https://music-torus-rtc.example.workers.dev/api/rtc/"),
      "https://music-torus-rtc.example.workers.dev/api/presets/popular",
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

  it("filters peers by role, supports direct/ws/relay transports, and avoids false firewall blocks", () => {
    const peers: RoomPeer[] = [
      { id: "h1", name: "hand", connectionState: "connecting", via: null },
      { id: "s1", name: "stage", connectionState: "connecting", via: null },
    ];
    const heard = new Map<string, number>([["s1", 6500]]);
    const handView = evaluateRoomPeers("hand", peers, heard, 10_000);
    assert.deepEqual(handView.liveIds, ["s1"]);
    assert.equal(handView.blocked, false);
    assert.equal(describeTransport("hand", peers, heard, 10_000), "relay");

    // Live WebSocket presence connects immediately even when WebRTC is unavailable or failed.
    const wsPeers: RoomPeer[] = [{ id: "s1", name: "stage", connectionState: "failed", via: "ws", terminal: true }];
    const wsView = evaluateRoomPeers("hand", wsPeers, new Map(), 10_000, { relayAvailable: true });
    assert.deepEqual(wsView.liveIds, ["s1"]);
    assert.equal(wsView.blocked, false);
    assert.equal(describeTransport("hand", wsPeers, new Map(), 10_000), "relay");

    // Verified direct DataChannel surfaces as direct.
    const directPeers: RoomPeer[] = [{ id: "s1", name: "stage", connectionState: "connected", via: "direct" }];
    assert.equal(describeTransport("hand", directPeers, new Map(), 10_000), "direct");

    // Another phone in the room without a host stage does not count as linked.
    const handOnly = evaluateRoomPeers("hand", [peers[0]!], new Map(), 10_000);
    assert.deepEqual(handOnly.liveIds, []);
    assert.equal(handOnly.hasTargetRoster, false);

    // Failed/terminal peer surfaces as blocked only when signaling relay is unavailable.
    const failedStage: RoomPeer[] = [{ id: "s1", name: "stage", connectionState: "failed", terminal: true }];
    assert.equal(evaluateRoomPeers("hand", failedStage, new Map(), 10_000).blocked, true);
    const relayPending = evaluateRoomPeers("hand", failedStage, new Map(), 10_000, { relayAvailable: true });
    assert.equal(relayPending.blocked, false);
    assert.equal(relayPending.pending, true);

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

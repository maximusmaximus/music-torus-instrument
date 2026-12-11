import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createMemoryPopular,
  createMemoryRtc,
  handleMemoryPopular,
  handleMemoryRtc,
  PEER_TTL_MS,
} from "./rtc-dev.ts";

function url(query = ""): URL {
  return new URL(`http://127.0.0.1/api/rtc${query ? `?${query}` : ""}`);
}

describe("local in-memory /api/rtc relay", () => {
  it("rejects missing query params with 400", () => {
    const store = createMemoryRtc();
    const res = handleMemoryRtc(store, { method: "GET", url: url() });
    assert.equal(res.status, 400);
  });

  it("registers peers, routes SDP and HTTP state relay signals, and cleans up on leave", () => {
    const store = createMemoryRtc();
    const t0 = 1000;
    const s1 = handleMemoryRtc(store, {
      method: "GET",
      url: url("room=mt-TEST&peer=stage1&name=stage&since=0"),
      now: t0,
    });
    assert.equal(s1.status, 200);
    assert.deepEqual(s1.body, { peers: [{ id: "stage1", name: "stage" }], signals: [] });

    const h1 = handleMemoryRtc(store, {
      method: "GET",
      url: url("room=mt-TEST&peer=hand1&name=hand&since=0"),
      now: t0 + 10,
    });
    assert.equal(h1.status, 200);
    assert.equal((h1.body as { peers: unknown[] }).peers.length, 2);

    const relay = handleMemoryRtc(store, {
      method: "POST",
      url: url(),
      bodyText: JSON.stringify({
        op: "signal",
        room: "mt-TEST",
        from: "hand1",
        to: "stage1",
        kind: "state",
        payload: { d: { kind: "ack" } },
      }),
      now: t0 + 20,
    });
    assert.equal(relay.status, 200);

    const s2 = handleMemoryRtc(store, {
      method: "GET",
      url: url("room=mt-TEST&peer=stage1&name=stage&since=0"),
      now: t0 + 30,
    });
    const sigs = (s2.body as { signals: Array<{ id: number; kind: string; from: string }> }).signals;
    assert.equal(sigs.length, 1);
    assert.equal(sigs[0]?.kind, "state");
    assert.equal(sigs[0]?.from, "hand1");

    const leave = handleMemoryRtc(store, {
      method: "POST",
      url: url(),
      bodyText: JSON.stringify({ op: "leave", room: "mt-TEST", peer: "hand1" }),
      now: t0 + 40,
    });
    assert.equal(leave.status, 200);

    const s3 = handleMemoryRtc(store, {
      method: "GET",
      url: url(`room=mt-TEST&peer=stage1&name=stage&since=${sigs[0]!.id}`),
      now: t0 + 50,
    });
    assert.deepEqual((s3.body as { peers: Array<{ id: string }> }).peers, [{ id: "stage1", name: "stage" }]);
  });

  it("prunes expired peers after PEER_TTL_MS", () => {
    const store = createMemoryRtc();
    handleMemoryRtc(store, {
      method: "GET",
      url: url("room=mt-TTL&peer=ghost&name=hand&since=0"),
      now: 1000,
    });
    const after = handleMemoryRtc(store, {
      method: "GET",
      url: url("room=mt-TTL&peer=stage1&name=stage&since=0"),
      now: 1000 + PEER_TTL_MS + 500,
    });
    assert.deepEqual((after.body as { peers: Array<{ id: string }> }).peers, [{ id: "stage1", name: "stage" }]);
  });

  it("tracks global preset plays in memory and rejects unknown preset IDs", () => {
    const pop = createMemoryPopular();
    const allow = new Set(["aurora-vortex", "glass-rain-wheel"]);
    assert.deepEqual(handleMemoryPopular(pop, { method: "GET" }), {
      status: 200,
      body: { counts: {}, totalPlays: 0 },
    });
    assert.equal(
      handleMemoryPopular(pop, {
        method: "POST",
        bodyText: JSON.stringify({ id: "not-real" }),
        allowedIds: allow,
      }).status,
      400,
    );
    const inc = handleMemoryPopular(pop, {
      method: "POST",
      bodyText: JSON.stringify({ id: "aurora-vortex" }),
      allowedIds: allow,
    });
    assert.equal(inc.status, 200);
    assert.deepEqual(inc.body, { ok: true, counts: { "aurora-vortex": 1 }, totalPlays: 1 });
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeState, encodeState, type WireState } from "./protocol.ts";

const sample: WireState = {
  v: 1,
  inserted: 1,
  merge: 1,
  probes: [
    { u: 1, v: 0.2, vu: 0, vv: 0, shape: "sphere", scale: 1 },
    { u: 2, v: 0.4, vu: 0.1, vv: 0, shape: "cone", scale: 0.8 },
    { u: 3, v: 1, vu: 0, vv: 0.2, shape: "icosa", scale: 1.2 },
    { u: 4, v: 2, vu: 0, vv: 0, shape: "torus", scale: 0.6 },
  ],
};

describe("wire state", () => {
  it("round-trips a controller snapshot", () => {
    const back = decodeState(encodeState(sample));
    assert.deepEqual(back, sample);
  });

  it("defaults a missing merge count to one triangle", () => {
    const raw = { v: 1, inserted: 1, probes: sample.probes };
    assert.equal(decodeState(raw)?.merge, 1);
  });

  it("rejects a short or corrupt payload", () => {
    assert.equal(decodeState("{"), null);
    assert.equal(decodeState({ v: 1, inserted: 1, probes: [] }), null);
    assert.equal(decodeState({ v: 2, inserted: 1, probes: sample.probes }), null);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeState, encodeState, type WireState } from "./protocol.ts";
import { LIFT_CAP } from "./gestures.ts";
import { SPIN_CAP } from "./motion.ts";
import { INSTRUMENT_COLOR, instrumentHex, INSTRUMENTS } from "./types.ts";

const sample: WireState = {
  v: 1,
  inserted: 1,
  merge: 1,
  detail: 6,
  yaw: 0.2,
  pitch: -0.1,
  vy: 0.4,
  vp: -0.2,
  lift: 0.3,
  roll: -0.4,
  muted: false,
  probes: [
    {
      u: 1,
      v: 0.2,
      vu: 0,
      vv: 0,
      shape: "sphere",
      scale: 1,
      on: true,
      vol: 0.8,
      hx: -1.2,
      hy: -0.95,
      instrument: "glass",
      x: 0.2,
      y: 1.1,
      z: 2.4,
    },
    {
      u: 2,
      v: 0.4,
      vu: 0.1,
      vv: 0,
      shape: "triangle",
      scale: 0.8,
      on: true,
      vol: 0.5,
      hx: 0,
      hy: -0.95,
      instrument: "mallet",
      x: null,
      y: null,
      z: null,
    },
    {
      u: 3,
      v: 1,
      vu: 0,
      vv: 0.2,
      shape: "box",
      scale: 1.2,
      on: false,
      vol: 0,
      hx: 1.2,
      hy: -0.95,
      instrument: "air",
      x: -0.4,
      y: -0.2,
      z: 1.5,
    },
  ],
};

describe("wire state", () => {
  it("round-trips a controller snapshot", () => {
    const back = decodeState(encodeState(sample));
    assert.deepEqual(back, sample);
  });

  it("defaults a missing merge count to one triangle", () => {
    const bare = { ...sample.probes[0], x: undefined, y: undefined, z: undefined };
    const raw = { v: 1, inserted: 1, probes: [bare] };
    const back = decodeState(raw);
    assert.equal(back?.merge, 1);
    assert.equal(back?.yaw, 0);
    assert.equal(back?.pitch, 0);
    assert.equal(back?.vy, 0);
    assert.equal(back?.vp, 0);
    assert.equal(back?.lift, 0);
    assert.equal(back?.roll, 0);
    assert.equal(back?.muted, false);
    assert.equal(back?.probes[0]?.instrument, "glass");
    assert.equal(back?.probes[0]?.x, null);
    assert.equal(back?.probes[0]?.on, true);
  });

  it("rejects a short or corrupt payload", () => {
    assert.equal(decodeState("{"), null);
    assert.equal(decodeState({ v: 1, inserted: 1, probes: [] })?.probes.length, 0);
    assert.equal(decodeState({ v: 2, inserted: 1, probes: sample.probes }), null);
  });

  it("keeps a flipped pose and a spin instead of clamping them", () => {
    const back = decodeState({ ...sample, yaw: 2.8, pitch: -2.4, vy: 99, vp: -0.5 });
    assert.equal(back?.yaw, 2.8);
    assert.equal(back?.pitch, -2.4);
    assert.equal(back?.vy, SPIN_CAP);
    assert.equal(back?.vp, -0.5);
    const lifted = decodeState({ ...sample, lift: 9 });
    assert.equal(lifted?.lift, LIFT_CAP);
    const dropped = decodeState({ ...sample, lift: -0.4 });
    assert.equal(dropped?.lift, -0.4);
    const wrapped = decodeState({ ...sample, yaw: 4, pitch: -4, roll: 4 });
    assert.ok(wrapped);
    assert.ok(Math.abs(wrapped.yaw) <= Math.PI);
    assert.ok(Math.abs(wrapped.yaw - 2.8) > 0.5);
    assert.ok(Math.abs(wrapped.roll) <= Math.PI);
    assert.ok(Math.abs(wrapped.roll - (4 - Math.PI * 2)) < 1e-9);
  });

  it("round-trips all 15 instrument voices with colors", () => {
    assert.equal(INSTRUMENTS.length, 15);
    for (const instrument of INSTRUMENTS) {
      assert.equal(typeof INSTRUMENT_COLOR[instrument], "number");
      assert.match(instrumentHex(instrument), /^#[0-9a-f]{6}$/);
      const encoded = encodeState({
        ...sample,
        probes: [{ ...sample.probes[0]!, instrument }],
      });
      const back = decodeState(encoded);
      assert.equal(back?.probes[0]?.instrument, instrument);
    }
  });

  it("round-trips and clamps concert pitch A4 and 3-band EQ over pairing", () => {
    const withAudio: WireState = {
      ...sample,
      a4Hz: 444,
      eq: {
        enabled: true,
        lowGain: 5.5,
        lowFreq: 85,
        midGain: -2.5,
        midFreq: 760,
        midQ: 1.25,
        highGain: 4.0,
        highFreq: 7200,
      },
    };
    const back = decodeState(encodeState(withAudio));
    assert.deepEqual(back, withAudio);

    const outOfBounds = decodeState({
      ...sample,
      a4Hz: 999,
      eq: { enabled: false, lowGain: 40, lowFreq: 5, midGain: -40, midFreq: 9999, midQ: 12, highGain: 25, highFreq: 500 },
    });
    assert.equal(outOfBounds?.a4Hz, 480);
    assert.equal(outOfBounds?.eq?.enabled, false);
    assert.equal(outOfBounds?.eq?.lowGain, 12);
    assert.equal(outOfBounds?.eq?.lowFreq, 40);
    assert.equal(outOfBounds?.eq?.midGain, -12);
    assert.equal(outOfBounds?.eq?.midQ, 4);
    assert.equal(outOfBounds?.eq?.highFreq, 2000);
  });
});

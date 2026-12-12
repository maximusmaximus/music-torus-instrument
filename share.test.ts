import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_EQ } from "./audio.ts";
import {
  buildShareUrl,
  decodeSetupState,
  encodeSetupState,
  hasShareableState,
  parseShareFromLocation,
  type ShareableSetup,
} from "./share.ts";
import { DEFAULT_A4_HZ } from "./theory.ts";

describe("share URL slug & full-setup serialization", () => {
  const sampleSetup: ShareableSetup = {
    presetId: "aurora-vortex",
    detail: 26,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "vortex",
    pose: { yaw: 0.5, pitch: 1.16, roll: 0.15, lift: -0.1, vy: 0.52, vp: 0.44 },
    zoomRatio: 0.76,
    spatial: "inside",
    a4Hz: 444,
    eq: {
      enabled: true,
      lowGain: 4.5,
      lowFreq: 95,
      midGain: -2.0,
      midFreq: 720,
      midQ: 1.15,
      highGain: 5.5,
      highFreq: 7400,
    },
    probes: [
      { shape: "sphere", instrument: "pad", scale: 1.38, volume: 0.58, on: true, pinned: true, u: 0.12, v: 0.45 },
      { shape: "triangle", instrument: "synth", scale: 0.66, volume: 0.74, on: true, pinned: false, u: 2.31, v: 1.5 },
      { shape: "box", instrument: "brass", scale: 1.24, volume: 0.72, on: false, pinned: false, u: 4.1, v: 1.6 },
    ],
  };

  it("round-trips a full setup including 432/444 Hz tuning, 3-band EQ, pins, standby voices, and pose compactly", () => {
    const token = encodeSetupState(sampleSetup);
    assert.ok(token.length > 40 && token.length < 400, `expected compact token, got length ${token.length}`);
    assert.match(token, /^[A-Za-z0-9_-]+$/, "token must be URL-safe base64url");

    const decoded = decodeSetupState(token);
    assert.ok(decoded);
    assert.equal(decoded.presetId, "aurora-vortex");
    assert.equal(decoded.detail, 26);
    assert.equal(decoded.merge, 2);
    assert.equal(decoded.spinLocked, true);
    assert.equal(decoded.gyro, false);
    assert.equal(decoded.pattern, "vortex");
    assert.equal(decoded.spatial, "inside");
    assert.equal(decoded.zoomRatio, 0.76);
    assert.equal(decoded.a4Hz, 444);
    assert.deepEqual(decoded.eq, sampleSetup.eq);
    assert.equal(decoded.probes.length, 3);
    assert.equal(decoded.probes[0]?.pinned, true);
    assert.equal(decoded.probes[2]?.on, false);
    assert.equal(decoded.probes[2]?.instrument, "brass");
  });

  it("rejects corrupt, oversized, or wrong-version tokens gracefully", () => {
    assert.equal(decodeSetupState(""), null);
    assert.equal(decodeSetupState("!!!not-base64!!!"), null);
    assert.equal(decodeSetupState("e30"), null); // {} without v:1
    assert.equal(decodeSetupState("a".repeat(5000)), null);
  });

  it("builds clean preset slug URLs for unmodified presets and full ?s= URLs for customized setups", () => {
    const base = "https://maximusmaximus.github.io/music-torus-instrument/?control=ABCD";

    // Unmodified preset -> clean slug only, strips pairing code by default
    const presetUrl = buildShareUrl(base, {
      presetId: "glass-rain-wheel",
      setup: sampleSetup,
      customModified: false,
    });
    assert.equal(presetUrl, "https://maximusmaximus.github.io/music-torus-instrument/?preset=glass-rain-wheel");

    // Modified preset -> keeps readable slug AND encodes full state
    const customFromPreset = buildShareUrl(base, {
      presetId: "aurora-vortex",
      setup: sampleSetup,
      customModified: true,
    });
    const parsedMod = new URL(customFromPreset);
    assert.equal(parsedMod.searchParams.get("preset"), "aurora-vortex");
    assert.equal(parsedMod.searchParams.get("control"), null);
    assert.ok(parsedMod.searchParams.get("s"));

    const round = parseShareFromLocation(parsedMod.search);
    assert.equal(round.presetId, "aurora-vortex");
    assert.equal(round.setup?.a4Hz, 444);
    assert.equal(round.setup?.eq.lowGain, 4.5);

    // Scratch custom setup (no preset) -> ?s=... only
    const scratch = buildShareUrl(base, {
      presetId: null,
      setup: { ...sampleSetup, presetId: null },
      customModified: true,
    });
    const parsedScratch = new URL(scratch);
    assert.equal(parsedScratch.searchParams.get("preset"), null);
    assert.ok(parsedScratch.searchParams.get("s"));
    assert.equal(parseShareFromLocation(parsedScratch.search).setup?.probes.length, 3);

    // Address-bar mode keeps pairing params intact
    const keepPair = buildShareUrl(base, {
      presetId: "crystal-drop",
      customModified: false,
      stripPairing: false,
    });
    assert.equal(new URL(keepPair).searchParams.get("control"), "ABCD");
    assert.equal(new URL(keepPair).searchParams.get("preset"), "crystal-drop");
  });

  it("detects default vs modified empty stages cleanly", () => {
    const emptyDefault: ShareableSetup = {
      detail: 6,
      merge: 1,
      spinLocked: false,
      gyro: false,
      pattern: "steady",
      pose: { yaw: 0, pitch: 1.57, roll: 0, lift: 0, vy: 0, vp: 0 },
      zoomRatio: 1,
      spatial: "wide",
      a4Hz: DEFAULT_A4_HZ,
      eq: { ...DEFAULT_EQ },
      probes: [],
    };
    assert.equal(hasShareableState(emptyDefault), false);
    assert.equal(hasShareableState({ ...emptyDefault, a4Hz: 415 }), true);
    assert.equal(hasShareableState({ ...emptyDefault, eq: { ...DEFAULT_EQ, lowGain: 4 } }), true);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { audioStagingFor } from "./audio.ts";

function inverseDistanceGain(dist: number, refDistance: number, rolloffFactor: number): number {
  return refDistance / (refDistance + rolloffFactor * Math.max(0, dist - refDistance));
}

describe("audio staging", () => {
  it("delivers strong, loudspeaker-friendly mobile gain without excessive distance rolloff", () => {
    const mobile = audioStagingFor(true);
    const desktop = audioStagingFor(false);
    const mobileDist = inverseDistanceGain(8.2, mobile.refDistance, mobile.rolloffFactor);
    const desktopDist = inverseDistanceGain(8.2, desktop.refDistance, desktop.rolloffFactor);

    // Single default glass note (profile.gain = 0.1, vol = 0.8) entering the master dynamics chain.
    const mobilePeak = 0.1 * mobile.layerDrive * (mobile.voiceScale * 0.8) * mobileDist * mobile.masterGain;
    const desktopPeak = 0.1 * desktop.layerDrive * (desktop.voiceScale * 0.8) * desktopDist * desktop.masterGain;

    assert.equal(mobile.panningModel, "equalpower");
    assert.equal(desktop.panningModel, "HRTF");
    assert.ok(mobileDist > 0.9, `expected gentle distance attenuation, got ${mobileDist}`);
    assert.ok(mobilePeak >= 0.2 && mobilePeak <= 0.45, `unexpected mobile pre-compressor peak: ${mobilePeak}`);
    assert.ok(desktopPeak >= 0.07 && desktopPeak <= 0.2, `unexpected desktop pre-compressor peak: ${desktopPeak}`);
    assert.ok(mobile.ceilingGain < 1, "post-limiter trim should leave DAC headroom against inter-sample peaks");
    assert.ok(mobilePeak > desktopPeak * 2, "mobile speaker gain should sit meaningfully above desktop baseline");
    assert.ok(mobile.highpassHz >= 80 && mobile.presenceDb > 0, "mobile chain should trim sub-rumble and add speaker presence");
  });
});

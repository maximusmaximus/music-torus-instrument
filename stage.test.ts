import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { enterLandscapeStage, isPhoneLayout, orientationMode, shouldLockOrientation } from "./stage.ts";

const now = async () => {};

describe("phone layout", () => {
  it("treats a coarse pointer as a phone", () => {
    assert.equal(isPhoneLayout({ coarse: true, maxTouchPoints: 0, width: 1280, height: 800 }), true);
  });

  it("treats a small touch screen as a phone even with a fine pointer", () => {
    assert.equal(isPhoneLayout({ coarse: false, maxTouchPoints: 2, width: 844, height: 390 }), true);
    assert.equal(isPhoneLayout({ coarse: false, maxTouchPoints: 0, width: 844, height: 390 }), false);
    assert.equal(isPhoneLayout({ coarse: false, maxTouchPoints: 2, width: 1280, height: 800 }), false);
  });

  it("locks orientation only in portrait", () => {
    assert.equal(shouldLockOrientation(390, 844), true);
    assert.equal(shouldLockOrientation(844, 390), false);
  });

  it("names the orientation the user is holding", () => {
    assert.equal(orientationMode(390, 844), "portrait");
    assert.equal(orientationMode(844, 390), "landscape");
  });
});

describe("landscape fullscreen", () => {
  it("enters and then locks", async () => {
    let on = false;
    let locked = 0;
    const result = await enterLandscapeStage(
      {
        active: () => on,
        requestFullscreen: () => {
          on = true;
        },
        lockLandscape: async () => {
          locked += 1;
        },
      },
      now,
    );
    assert.equal(result, "on");
    assert.equal(locked, 1);
  });

  it("uses the webkit call when the standard one rejects", async () => {
    let on = false;
    const result = await enterLandscapeStage(
      {
        active: () => on,
        requestFullscreen: () => Promise.reject(new Error("denied")),
        webkitRequestFullscreen: () => {
          on = true;
        },
      },
      now,
    );
    assert.equal(result, "on");
  });

  it("does not wait forever when fullscreen never answers", async () => {
    let locked = 0;
    const result = await enterLandscapeStage(
      {
        active: () => false,
        requestFullscreen: () => new Promise(() => {}),
        lockLandscape: async () => {
          locked += 1;
        },
      },
      now,
    );
    assert.equal(result, "blocked");
    assert.equal(locked, 1);
  });

  it("locks without requesting again when already fullscreen", async () => {
    let requested = 0;
    let locked = 0;
    const result = await enterLandscapeStage(
      {
        active: () => true,
        requestFullscreen: () => {
          requested += 1;
        },
        lockLandscape: async () => {
          locked += 1;
        },
      },
      now,
    );
    assert.equal(result, "on");
    assert.equal(requested, 0);
    assert.equal(locked, 1);
  });
});

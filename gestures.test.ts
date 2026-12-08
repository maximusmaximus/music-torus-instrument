import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HandRig, liftFromDrag, pinchZoom } from "./gestures.ts";

describe("two fingers", () => {
  it("raises the torus when the fingers move up and lowers it when they move down", () => {
    assert.ok(liftFromDrag(0, -80) > 0.3);
    assert.ok(liftFromDrag(0, 80) < -0.3);
    assert.ok(liftFromDrag(1.7, -80) <= 1.8);
    assert.ok(liftFromDrag(-1.7, 80) >= -1.8);
  });

  it("turns when both fingers travel together", () => {
    const hand = new HandRig();
    hand.down(1, 400, 300);
    hand.down(2, 520, 300);
    const first = hand.move(1, 400, 348);
    const second = hand.move(2, 520, 348);
    assert.equal(first.kind, "two");
    assert.equal(second.kind, "two");
    if (first.kind !== "two" || second.kind !== "two") return;
    assert.ok(Math.abs(first.dx) < 1);
    assert.ok(Math.abs(second.dx) < 1);
    assert.ok(first.dy + second.dy > 40);
    assert.ok(Math.abs(first.zoom) < 0.08);
    assert.ok(Math.abs(second.zoom) < 0.08);
  });

  it("zooms when the fingers spread and turns when they also slide", () => {
    const zoom = pinchZoom(100, 360);
    assert.ok(Math.abs(zoom - 1) < 1e-9);

    const hand = new HandRig();
    hand.down(1, 400, 300);
    hand.down(2, 500, 300);
    hand.move(1, 360, 330);
    const rest = hand.move(2, 560, 330);
    assert.equal(rest.kind, "two");
    if (rest.kind !== "two") return;
    assert.ok(rest.zoom > 0.05);
    assert.ok(rest.dy > 10);
  });

  it("ends the turn when one finger lifts and ignores the one still down", () => {
    const hand = new HandRig();
    hand.down(1, 10, 10);
    hand.down(2, 80, 10);
    assert.equal(hand.up(2), "end-two");
    assert.deepEqual(hand.move(1, 10, 80), { kind: "none" });
    assert.equal(hand.up(1), "idle");
  });

  it("ends a one-finger drag on release", () => {
    const hand = new HandRig();
    assert.equal(hand.down(1, 4, 4), "one");
    const step = hand.move(1, 20, 30);
    assert.equal(step.kind, "one");
    if (step.kind !== "one") return;
    assert.equal(step.dx, 16);
    assert.equal(step.dy, 26);
    assert.equal(hand.up(1), "end-one");
  });
});

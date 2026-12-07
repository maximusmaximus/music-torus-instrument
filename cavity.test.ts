import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CavityWorld } from "./cavity.ts";
import { cavityAnchor, posePoint, tubeDistance, unposePoint, type TorusPose } from "./motion.ts";
import { MINOR_R } from "./motion.ts";
import type { ProbeSpec } from "./types.ts";

const pose: TorusPose = { yaw: 0.62, pitch: 0.92, vy: 0, vp: 0 };

const specs: ProbeSpec[] = [
  { shape: "sphere", scale: 1, on: true, volume: 0.8, instrument: "glass" },
  { shape: "triangle", scale: 1, on: false, volume: 0.8, instrument: "mallet" },
  { shape: "box", scale: 0.95, on: true, volume: 0.8, instrument: "air" },
];

describe("cavity", () => {
  it("pose and unpose are inverses", () => {
    const p = { x: 0.4, y: -1.2, z: 2.1 };
    const back = unposePoint(pose, posePoint(pose, p));
    assert.ok(Math.abs(back.x - p.x) < 1e-9);
    assert.ok(Math.abs(back.y - p.y) < 1e-9);
    assert.ok(Math.abs(back.z - p.z) < 1e-9);
  });

  it("a woken shape falls and stays inside the glass", async () => {
    const world = await CavityWorld.create();
    const starts = specs.map((_, i) => cavityAnchor(Math.PI / 2 + (i - 1) * 0.62, Math.PI / 2, 0.2));
    world.setPose(pose);
    world.sync(specs, starts);
    const y0 = world.locals()[0]?.y ?? 0;
    let steps = 0;
    for (let i = 0; i < 180; i++) {
      world.setPose(pose);
      world.sync(specs, starts);
      world.step(1 / 60, specs, null);
      steps++;
    }
    const locals = world.locals();
    assert.equal(locals.length, 3);
    const fallen = locals[0];
    const waiting = locals[1];
    const cube = locals[2];
    assert.ok(fallen);
    assert.ok(waiting);
    assert.ok(cube);
    assert.ok(fallen.y < y0 - 0.15, `sphere should drop, y ${fallen.y} from ${y0}`);
    assert.ok(Math.abs(waiting.y - (starts[1]?.y ?? 0)) < 0.05, "a silenced shape stays put");
    for (const point of locals) {
      assert.ok(tubeDistance(point) < MINOR_R - 0.02, `escaped ${tubeDistance(point)}`);
    }
    assert.ok(steps === 180);
    world.dispose();
  });
});

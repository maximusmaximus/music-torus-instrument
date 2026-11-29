import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  driveToAngular,
  hoverPoint,
  stepBodies,
  torusNormal,
  torusPoint,
  type ProbeBody,
} from "./motion.ts";

const FRONT = Math.PI / 2;

describe("surface", () => {
  it("keeps points on the torus", () => {
    const R = 2.35;
    const rad = 0.78;
    for (let i = 0; i < 12; i++) {
      const u = i * 0.4;
      const v = i * 0.7;
      const p = torusPoint(u, v, R, rad);
      const tube = Math.hypot(Math.hypot(p.x, p.z) - R, p.y);
      assert.ok(Math.abs(tube - rad) < 1e-9);
    }
  });

  it("points the normal outward", () => {
    const p = torusPoint(FRONT, 0);
    const n = torusNormal(FRONT, 0);
    assert.ok(n.z > 0.9);
    assert.ok(p.z > 2);
  });
});

describe("drive", () => {
  it("maps screen-right to world +X on the near face", () => {
    const v = 0;
    const before = torusPoint(FRONT, v);
    const ang = driveToAngular({ screenX: 1, screenY: 0 });
    const after = torusPoint(FRONT + ang.du * 0.25, v);
    assert.ok(after.x > before.x + 0.05);
  });

  it("maps screen-up to world +Y on the outer equator", () => {
    const before = torusPoint(FRONT, 0);
    const ang = driveToAngular({ screenX: 0, screenY: 1 });
    const after = torusPoint(FRONT, ang.dv * 0.25);
    assert.ok(after.y > before.y + 0.05);
  });

  it("damps velocity when the drive is released", () => {
    const bodies: ProbeBody[] = [{ u: FRONT, v: 0, vu: 1.2, vv: 0 }];
    let next = bodies;
    for (let i = 0; i < 40; i++) next = stepBodies(next, { screenX: 0, screenY: 0 }, 1 / 60);
    const body = next[0];
    assert.ok(body);
    assert.ok(Math.abs(body.vu) < 0.2);
  });

  it("spreads the four waiting objects in front of the torus", () => {
    const xs = [0, 1, 2, 3].map((i) => hoverPoint(i).x);
    assert.ok(xs[0]! < xs[1]! && xs[1]! < xs[2]! && xs[2]! < xs[3]!);
    assert.ok(hoverPoint(0).z > 2);
  });
});

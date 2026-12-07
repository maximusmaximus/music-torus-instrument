import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  angDiff,
  defaultShelf,
  driveToAngular,
  followScreen,
  hoverPoint,
  posePoint,
  resolveShelf,
  resolveSurface,
  screenAngular,
  shelfToSurface,
  stepBodies,
  stepPose,
  PITCH_LIMIT,
  YAW_LIMIT,
  pointToTorus,
  torusNormal,
  torusPoint,
  wrap,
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

  it("reads a surface point back into the same angles", () => {
    const u = 1.2;
    const v = -0.7;
    const back = pointToTorus(torusPoint(u, v));
    assert.ok(Math.abs(angDiff(back.u, u)) < 1e-5);
    assert.ok(Math.abs(angDiff(back.v, v)) < 1e-5);
  });

  it("sets the waiting row on the inner wall", () => {
    const mid = shelfToSurface(defaultShelf(1));
    assert.ok(Math.abs(angDiff(mid.v, Math.PI)) < 1e-9);
    const p = torusPoint(mid.u, mid.v);
    const n = torusNormal(mid.u, mid.v);
    assert.ok(p.x * n.x + p.z * n.z < 0);
    assert.ok(Math.hypot(p.x, p.z) < 2.35);
  });

  it("pulls an inner-wall shape the way the pointer moves", () => {
    const u = Math.PI / 2;
    const v = Math.PI;
    const pose = { yaw: 0, pitch: 0 };
    const before = posePoint(pose, torusPoint(u, v));
    const right = followScreen(u, v, pose, 0.25, 0);
    const moved = posePoint(pose, torusPoint(wrap(u + right.du), wrap(v + right.dv)));
    assert.ok(moved.x > before.x + 0.12, `right ${moved.x} vs ${before.x}`);
    const up = followScreen(u, v, pose, 0, 0.25);
    const lifted = posePoint(pose, torusPoint(wrap(u + up.du), wrap(v + up.dv)));
    assert.ok(lifted.y > before.y + 0.12, `up ${lifted.y} vs ${before.y}`);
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
    assert.ok(Math.abs(body.vu) < 0.85);
    assert.ok(Math.abs(body.vu) > 0.15);
  });

  it("spreads the waiting objects in front of the torus", () => {
    const xs = [0, 1, 2].map((i) => hoverPoint(i).x);
    assert.ok(xs[0]! < xs[1]! && xs[1]! < xs[2]!);
    assert.ok(hoverPoint(0).z > 2);
    assert.ok(hoverPoint(1).y < -0.6);
  });

  it("keeps screen-right as world +X after the torus yaws", () => {
    const pose = { yaw: 0.45, pitch: 0.1, vy: 0, vp: 0 };
    const before = posePoint(pose, torusPoint(FRONT, 0));
    const ang = screenAngular(FRONT, 0, pose, { screenX: 1, screenY: 0 });
    const after = posePoint(pose, torusPoint(FRONT + ang.du * 0.2, ang.dv * 0.2));
    assert.ok(after.x > before.x + 0.04);
  });

  it("keeps two placed shapes from sharing the same point", () => {
    const bodies: ProbeBody[] = [
      { u: FRONT, v: 0, vu: 0, vv: 0 },
      { u: FRONT, v: 0.01, vu: 0, vv: 0 },
    ];
    resolveSurface(bodies, [0.25, 0.25], 0);
    const a = torusPoint(bodies[0]!.u, bodies[0]!.v);
    const b = torusPoint(bodies[1]!.u, bodies[1]!.v);
    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    assert.ok(dist >= 0.48);
    assert.ok(Math.abs(bodies[1]!.v - 0.01) < 0.05);
  });

  it("stops a held shape against its neighbor on the shelf", () => {
    const spots = [
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
    ];
    resolveShelf(spots, [0.3, 0.3], 0);
    const dist = Math.hypot(spots[0]!.x - spots[1]!.x, spots[0]!.y - spots[1]!.y);
    assert.ok(dist >= 0.59);
    assert.ok(Math.abs(spots[1]!.x - 0.1) < 1e-6);
  });
});

describe("torus pose", () => {
  it("bleeds a spin down instead of coasting", () => {
    let pose = { yaw: 0, pitch: 0, vy: 1.4, vp: 0 };
    for (let i = 0; i < 50; i++) pose = stepPose(pose, { yaw: 0, pitch: 0 }, 1 / 60);
    assert.ok(Math.abs(pose.vy) < 0.25);
    assert.ok(Math.abs(pose.yaw) > 0.05);
  });

  it("stops at the rails instead of whipping past them", () => {
    let pose = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
    for (let i = 0; i < 120; i++) pose = stepPose(pose, { yaw: 3, pitch: 3 }, 1 / 60);
    assert.ok(pose.yaw > 0.4);
    assert.ok(pose.yaw <= YAW_LIMIT + 1e-6);
    assert.ok(pose.pitch <= PITCH_LIMIT + 1e-6);
    assert.ok(pose.pitch > 0.7);
  });
});

import { TAU } from "./theory.ts";

export const MAJOR_R = 2.35;
export const MINOR_R = 0.78;

export type ProbeBody = {
  u: number;
  v: number;
  vu: number;
  vv: number;
};

export type Drive = {
  /** +1 means the player asked for screen-right. */
  screenX: number;
  /** +1 means the player asked for screen-up. */
  screenY: number;
};

export type Vec3 = { x: number; y: number; z: number };

export function wrap(a: number): number {
  const x = a % TAU;
  return x < 0 ? x + TAU : x;
}

export function angDiff(a: number, b: number): number {
  return wrap(a - b + Math.PI) - Math.PI;
}

export function torusPoint(u: number, v: number, R = MAJOR_R, rad = MINOR_R): Vec3 {
  const c = R + rad * Math.cos(v);
  return {
    x: c * Math.cos(u),
    y: rad * Math.sin(v),
    z: c * Math.sin(u),
  };
}

export function torusNormal(u: number, v: number): Vec3 {
  return {
    x: Math.cos(v) * Math.cos(u),
    y: Math.sin(v),
    z: Math.cos(v) * Math.sin(u),
  };
}

/**
 * Camera sits on +Z looking at the origin, so the near face is u = π/2.
 * There ∂x/∂u is negative, so screen-right (world +X) is a negative du.
 * On the outer equator ∂y/∂v is positive, so screen-up is a positive dv.
 */
export function driveToAngular(drive: Drive): { du: number; dv: number } {
  return { du: -drive.screenX, dv: drive.screenY };
}

const ACCEL = 2.6;
const MAX_SPEED = 1.85;
const DAMP = 2.7;
const SEPARATION = 0.32;

export function stepBodies(bodies: ProbeBody[], drive: Drive, dt: number): ProbeBody[] {
  const d = Math.min(Math.max(dt, 0), 0.05);
  const ang = driveToAngular(drive);
  const keep = Math.exp(-DAMP * d);
  const next = bodies.map((b) => {
    let vu = b.vu * keep + ang.du * ACCEL * (1 - keep);
    let vv = b.vv * keep + ang.dv * ACCEL * (1 - keep);
    const sp = Math.hypot(vu, vv);
    if (sp > MAX_SPEED) {
      vu *= MAX_SPEED / sp;
      vv *= MAX_SPEED / sp;
    }
    return { u: wrap(b.u + vu * d), v: wrap(b.v + vv * d), vu, vv };
  });

  for (let i = 0; i < next.length; i++) {
    for (let j = i + 1; j < next.length; j++) {
      const a = next[i];
      const b = next[j];
      if (!a || !b) continue;
      const du = angDiff(a.u, b.u);
      const dv = angDiff(a.v, b.v);
      const dist = Math.hypot(du, dv);
      if (dist < SEPARATION && dist > 1e-5) {
        const push = ((SEPARATION - dist) / dist) * 0.4;
        a.u = wrap(a.u + du * push);
        a.v = wrap(a.v + dv * push);
        b.u = wrap(b.u - du * push);
        b.v = wrap(b.v - dv * push);
      }
    }
  }
  return next;
}

export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

export function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/** Where a probe waits, in front of the torus, before it is set into the surface. */
export function hoverPoint(index: number): Vec3 {
  return { x: (index - 1.5) * 0.78, y: 0.2, z: 3.15 };
}

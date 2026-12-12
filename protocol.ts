import { clampEq, type EqSettings } from "./audio.ts";
import { clampA4Hz, clampDetail, clampMerge, type MergeCount } from "./theory.ts";
import { LIFT_CAP } from "./gestures.ts";
import { SHELF_Y, SPIN_CAP, wrapPi } from "./motion.ts";
import {
  clampScale,
  clampVolume,
  instrumentFor,
  isInstrument,
  isShape,
  MAX_SHAPES,
  type InstrumentId,
  type ProbeSpec,
  type ShapeId,
} from "./types.ts";

export type WireProbe = {
  u: number;
  v: number;
  vu: number;
  vv: number;
  shape: ShapeId;
  scale: number;
  on: boolean;
  vol: number;
  hx: number;
  hy: number;
  instrument: InstrumentId;
  /** Cavity position. Null on older snapshots, which then sit on the glass. */
  x: number | null;
  y: number | null;
  z: number | null;
};

export type WireState = {
  v: 1;
  inserted: number;
  merge: MergeCount;
  /** Triangle density slider, 4–18. */
  detail: number;
  yaw: number;
  pitch: number;
  /** Spin kept between packets so a paired screen does not step. */
  vy: number;
  vp: number;
  /** Vertical slide from a two-finger drag. Up is positive. */
  lift: number;
  /** Screen roll. A clockwise finger twist is negative, so the right side drops. */
  roll: number;
  /** The paired phone asked the sounding device to go quiet. */
  muted: boolean;
  /** Optional concert pitch A4 reference (Hz) streamed from controller to host speakers. */
  a4Hz?: number;
  /** Optional 3-band parametric EQ streamed from controller to host speakers. */
  eq?: EqSettings;
  probes: WireProbe[];
};

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function coord(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function encodeState(state: WireState): string {
  return JSON.stringify(state);
}

export function decodeState(raw: unknown): WireState | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const rec = data as {
    v?: unknown;
    inserted?: unknown;
    merge?: unknown;
    yaw?: unknown;
    pitch?: unknown;
    vy?: unknown;
    vp?: unknown;
    lift?: unknown;
    roll?: unknown;
    detail?: unknown;
    muted?: unknown;
    a4Hz?: unknown;
    eq?: unknown;
    probes?: unknown;
  };
  if (rec.v !== 1 || !Array.isArray(rec.probes)) return null;
  const probes: WireProbe[] = [];
  for (const item of rec.probes.slice(0, MAX_SHAPES)) {
    if (!item || typeof item !== "object") return null;
    const p = item as Record<string, unknown>;
    if (!isShape(p.shape)) return null;
    const index = probes.length;
    probes.push({
      u: num(p.u),
      v: num(p.v),
      vu: num(p.vu),
      vv: num(p.vv),
      shape: p.shape,
      scale: clampScale(num(p.scale, 1)),
      on: p.on === true,
      vol: clampVolume(num(p.vol, 0.8)),
      hx: num(p.hx, (index - 1) * 1.2),
      hy: num(p.hy, SHELF_Y),
      instrument: isInstrument(p.instrument) ? p.instrument : instrumentFor(p.shape),
      x: coord(p.x),
      y: coord(p.y),
      z: coord(p.z),
    });
  }
  const out: WireState = {
    v: 1,
    inserted: Math.min(1, Math.max(0, num(rec.inserted, 1))),
    merge: clampMerge(num(rec.merge, 1)),
    detail: clampDetail(num(rec.detail, 6)),
    yaw: wrapPi(num(rec.yaw, 0)),
    pitch: wrapPi(num(rec.pitch, 0)),
    vy: Math.min(SPIN_CAP, Math.max(-SPIN_CAP, num(rec.vy, 0))),
    vp: Math.min(SPIN_CAP, Math.max(-SPIN_CAP, num(rec.vp, 0))),
    lift: Math.min(LIFT_CAP, Math.max(-LIFT_CAP, num(rec.lift, 0))),
    roll: wrapPi(num(rec.roll, 0)),
    muted: rec.muted === true,
    probes,
  };
  if (typeof rec.a4Hz === "number" && Number.isFinite(rec.a4Hz)) {
    out.a4Hz = clampA4Hz(rec.a4Hz);
  }
  if (rec.eq && typeof rec.eq === "object") {
    out.eq = clampEq(rec.eq as Partial<EqSettings>);
  }
  return out;
}

export function specsFromWire(probes: WireProbe[]): ProbeSpec[] {
  return probes.map((p) => ({
    shape: p.shape,
    scale: p.scale,
    on: p.on,
    volume: p.vol,
    instrument: p.instrument,
  }));
}

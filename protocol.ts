import { clampMerge, type MergeCount } from "./theory.ts";
import { clampScale, isShape, type ProbeSpec, type ShapeId } from "./types.ts";

export type WireProbe = {
  u: number;
  v: number;
  vu: number;
  vv: number;
  shape: ShapeId;
  scale: number;
};

export type WireState = {
  v: 1;
  inserted: number;
  merge: MergeCount;
  probes: WireProbe[];
};

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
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
  const rec = data as { v?: unknown; inserted?: unknown; merge?: unknown; probes?: unknown };
  if (rec.v !== 1 || !Array.isArray(rec.probes)) return null;
  const probes: WireProbe[] = [];
  for (const item of rec.probes.slice(0, 4)) {
    if (!item || typeof item !== "object") return null;
    const p = item as Record<string, unknown>;
    if (!isShape(p.shape)) return null;
    probes.push({
      u: num(p.u),
      v: num(p.v),
      vu: num(p.vu),
      vv: num(p.vv),
      shape: p.shape,
      scale: clampScale(num(p.scale, 1)),
    });
  }
  if (probes.length !== 4) return null;
  return {
    v: 1,
    inserted: Math.min(1, Math.max(0, num(rec.inserted))),
    merge: clampMerge(num(rec.merge, 1)),
    probes,
  };
}

export function specsFromWire(probes: WireProbe[]): ProbeSpec[] {
  return probes.map((p) => ({ shape: p.shape, scale: p.scale }));
}

export const SHAPES = ["sphere", "triangle", "box"] as const;

export type ShapeId = (typeof SHAPES)[number];

/** Three voices that sit well in a glass torus: bowl, mallet, breath. */
export const INSTRUMENTS = ["glass", "mallet", "air"] as const;

export type InstrumentId = (typeof INSTRUMENTS)[number];

export const MAX_SHAPES = 9;

export type ProbeSpec = {
  shape: ShapeId;
  /** Visual size, about 0.45–1.7 */
  scale: number;
  /** Physics and sound. Off, the shape waits inside the glass. */
  on: boolean;
  /** 0–1, per shape */
  volume: number;
  instrument: InstrumentId;
};

export const DEFAULT_SPECS: ProbeSpec[] = [
  { shape: "sphere", scale: 1, on: false, volume: 0.8, instrument: "glass" },
  { shape: "triangle", scale: 1, on: false, volume: 0.8, instrument: "mallet" },
  { shape: "box", scale: 0.95, on: false, volume: 0.8, instrument: "air" },
];

export const SPEC_KEY = "torus-specs-v4";

export function clampScale(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(1.7, Math.max(0.45, n));
}

export function clampVolume(n: number): number {
  if (!Number.isFinite(n)) return 0.8;
  return Math.min(1, Math.max(0, n));
}

export function isShape(value: unknown): value is ShapeId {
  return typeof value === "string" && (SHAPES as readonly string[]).includes(value);
}

export function isInstrument(value: unknown): value is InstrumentId {
  return typeof value === "string" && (INSTRUMENTS as readonly string[]).includes(value);
}

export function instrumentFor(shape: ShapeId): InstrumentId {
  if (shape === "triangle") return "mallet";
  if (shape === "box") return "air";
  return "glass";
}

/** World radius of a shape sitting in the cavity. */
export function shapeRadius(shape: ShapeId, scale: number): number {
  const base = shape === "sphere" ? 0.17 : shape === "box" ? 0.2 : 0.22;
  return base * clampScale(scale);
}

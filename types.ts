export const SHAPES = ["sphere", "triangle", "box"] as const;

export type ShapeId = (typeof SHAPES)[number];

/** Five voices that sit in the glass: bowl, bar, breath, chime, bow. */
export const INSTRUMENTS = ["glass", "mallet", "air", "bell", "string"] as const;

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

export const DEFAULT_SPECS: ProbeSpec[] = [];

export const SPEC_KEY = "torus-specs-v5";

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

/** The color of a voice, shared by the glass shape and its button. */
export const INSTRUMENT_COLOR: Record<InstrumentId, number> = {
  glass: 0x3dfff2,
  mallet: 0xffe14a,
  air: 0xd6ff3a,
  bell: 0xc084fc,
  string: 0xff2bd6,
};

/** World radius of a shape sitting in the cavity. */
export function shapeRadius(shape: ShapeId, scale: number): number {
  const base = shape === "sphere" ? 0.17 : shape === "box" ? 0.2 : 0.22;
  return base * clampScale(scale);
}

/** Farthest point of the visible shape from its center. The whole shape must stay under the glass. */
export function shapeReach(shape: ShapeId, scale: number): number {
  const s = clampScale(scale);
  if (shape === "box") return 0.13 * Math.sqrt(3) * s;
  if (shape === "triangle") return 0.22 * s;
  return 0.16 * s;
}

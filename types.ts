export const SHAPES = [
  "sphere",
  "box",
  "cone",
  "torus",
  "icosa",
  "octa",
  "cylinder",
  "tetra",
] as const;

export type ShapeId = (typeof SHAPES)[number];

export type ProbeSpec = {
  shape: ShapeId;
  /** Visual size, about 0.45–1.7 */
  scale: number;
};

export const DEFAULT_SPECS: ProbeSpec[] = [
  { shape: "sphere", scale: 1 },
  { shape: "cone", scale: 0.9 },
  { shape: "icosa", scale: 0.95 },
  { shape: "torus", scale: 0.75 },
];

export const SPEC_KEY = "torus-specs-v1";

export function clampScale(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(1.7, Math.max(0.45, n));
}

export function isShape(value: unknown): value is ShapeId {
  return typeof value === "string" && (SHAPES as readonly string[]).includes(value);
}

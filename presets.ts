import type { SpatialMode } from "./audio.ts";
import { cavityAnchor, wrap, type MotionPattern, type Vec3 } from "./motion.ts";
import { clampDetail, clampMerge, gridFromDetail, TAU, type MergeCount } from "./theory.ts";
import {
  clampScale,
  clampVolume,
  MAX_SHAPES,
  shapeRadius,
  type InstrumentId,
  type ProbeSpec,
  type ShapeId,
} from "./types.ts";

export const PRESET_TIERS = ["foundations", "harmony", "kinetic", "masterpieces"] as const;

export type PresetTier = (typeof PRESET_TIERS)[number];

export const PRESET_TIER_LABELS: Record<PresetTier, string> = {
  foundations: "I · Foundations",
  harmony: "II · Harmony",
  kinetic: "III · Kinetic",
  masterpieces: "IV · Masterpieces",
};

export const PRESET_POPULARITY_KEY = "torus-preset-plays-v1";

export type MusicalCell = {
  /** Circle-of-fifths column 0..11 (0=D, 1=A, 2=E, 3=B, ..., 11=G). */
  col: number;
  /** Octave band 0 (low), 1 (mid), 2 (high). */
  band: 0 | 1 | 2;
  /** 0 = column root, 1 = minor third above root. */
  flip: 0 | 1;
  /** Optional band ring offset (adds 3*ring to iv when detail allows, spreading shapes visually). */
  ring?: number;
};

export type PresetProbe = {
  shape: ShapeId;
  instrument: InstrumentId;
  scale: number;
  volume: number;
  on?: boolean;
  pinned?: boolean;
  /** Exact musical triangle placement (recommended for pinned harmonic anchors). */
  cell?: MusicalCell;
  /** Direct torus angles (used for free-rolling spawn spacing). */
  u?: number;
  v?: number;
};

export type TorusPreset = {
  id: string;
  number: number;
  name: string;
  tagline: string;
  description: string;
  tier: PresetTier;
  /** Curated popularity baseline so 3 flagship presets lead "Most Popular" out of the box. */
  basePopularity: number;
  tags: string[];
  detail: number;
  merge: MergeCount;
  spinLocked: boolean;
  pattern: MotionPattern;
  pose: {
    yaw: number;
    pitch: number;
    roll: number;
    lift: number;
    vy: number;
    vp: number;
  };
  /** Multiplier applied to viewport fitDistance (e.g. 0.56 = intimate close-up, 1.15 = wide). */
  zoomRatio: number;
  /** Suggested spatial mode (applied on desktop/wide or mobile when user already opted into 3D). */
  spatial: SpatialMode;
  probes: PresetProbe[];
};

export type ResolvedPresetProbe = {
  spec: ProbeSpec;
  u: number;
  v: number;
  pinned: boolean;
  local: Vec3;
};

/**
 * Compute torus angles at the exact centroid of a triangle matching
 * Circle-of-Fifths column `col` (0..11), octave `band` (0..2), and `flip` (0|1).
 */
export function uvForMusicalCell(cell: MusicalCell, detail: number): { u: number; v: number } {
  const grid = gridFromDetail(detail);
  const col = ((Math.round(cell.col) % 12) + 12) % 12;
  const band = ((Math.round(cell.band) % 3) + 3) % 3;
  const flip: 0 | 1 = cell.flip === 1 ? 1 : 0;
  const iu = Math.min(grid.u - 1, Math.ceil((col * grid.u) / 12));
  const ringShift = Math.max(0, Math.floor(cell.ring ?? 0)) * 3;
  const iv = band + ringShift < grid.v ? band + ringShift : band;
  const lu = flip === 0 ? 1 / 3 : 2 / 3;
  const lv = flip === 0 ? 1 / 3 : 2 / 3;
  return {
    u: wrap(((iu + lu) / grid.u) * TAU),
    v: wrap(((iv + lv) / grid.v) * TAU),
  };
}

export function resolvePresetProbes(preset: TorusPreset): ResolvedPresetProbe[] {
  const detail = clampDetail(preset.detail);
  const list = preset.probes.slice(0, MAX_SHAPES);
  return list.map((probe, idx) => {
    const spec: ProbeSpec = {
      shape: probe.shape,
      instrument: probe.instrument,
      scale: clampScale(probe.scale),
      volume: clampVolume(probe.volume),
      on: probe.on !== false,
    };
    const uv = probe.cell
      ? uvForMusicalCell(probe.cell, detail)
      : {
          u: wrap(probe.u ?? (idx / Math.max(1, list.length)) * TAU + Math.PI / 2),
          v: wrap(probe.v ?? Math.PI / 2),
        };
    const local = cavityAnchor(uv.u, uv.v, shapeRadius(spec.shape, spec.scale));
    return {
      spec,
      u: uv.u,
      v: uv.v,
      pinned: probe.pinned === true,
      local,
    };
  });
}

/**
 * Twenty progressively richer starting scenes covering all 15 voices, all 3 shapes,
 * pinned drones, standby layers, detail 4..36, merge 1..3, all 6 rotation patterns,
 * zoom framing, and 3D spatial depth.
 */
export const PRESETS: readonly TorusPreset[] = [
  // ── CHAPTER I: FOUNDATIONS (01–05) ─────────────────────────────────────────
  {
    id: "crystal-drop",
    number: 1,
    name: "Crystal Drop",
    tagline: "Single glass orb · Bold △4 tiles",
    description:
      "One luminous glass sphere rolling across wide △4 triangles—pure single-note fifths to feel gravity, tilt, and clean thumb control.",
    tier: "foundations",
    basePopularity: 56,
    tags: ["1 Voice", "△4", "Single Note", "Free Tilt"],
    detail: 4,
    merge: 1,
    spinLocked: false,
    pattern: "steady",
    pose: { yaw: 0.25, pitch: Math.PI / 2, roll: 0, lift: 0, vy: 0, vp: 0 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [{ shape: "sphere", instrument: "glass", scale: 1.12, volume: 0.9, u: 1.4, v: 1.55 }],
  },
  {
    id: "woodblock-pendulum",
    number: 2,
    name: "Woodblock Pendulum",
    tagline: "Mallet prism + kalimba pearl · Cradle rock",
    description:
      "A faceted mallet prism and nimble kalimba pearl trade crisp rhythmic taps as the glass rocks back and forth like a pendulum cradle.",
    tier: "foundations",
    basePopularity: 62,
    tags: ["2 Voices", "Pendulum", "Percussive"],
    detail: 8,
    merge: 1,
    spinLocked: true,
    pattern: "pendulum",
    pose: { yaw: 0.3, pitch: 1.32, roll: 0.08, lift: 0, vy: 0.42, vp: 0.26 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      { shape: "triangle", instrument: "mallet", scale: 0.92, volume: 0.88, u: 1.2, v: 1.4 },
      { shape: "sphere", instrument: "kalimba", scale: 0.74, volume: 0.84, u: 2.15, v: 1.7 },
    ],
  },
  {
    id: "breath-of-fifths",
    number: 3,
    name: "Breath of Fifths",
    tagline: "Pinned air cube + gliding harp · Minor thirds",
    description:
      "Your first pinned drone: a glowing air cube locks onto D3 minor thirds while a plucked harp orb glides down a slow turntable spin.",
    tier: "foundations",
    basePopularity: 68,
    tags: ["1 Pinned", "Turntable", "3rds"],
    detail: 10,
    merge: 2,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.5, pitch: 1.02, roll: 0, lift: 0, vy: 0.28, vp: 0 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "air",
        scale: 1.34,
        volume: 0.74,
        pinned: true,
        cell: { col: 0, band: 1, flip: 0 },
      },
      { shape: "sphere", instrument: "harp", scale: 0.94, volume: 0.88, u: 2.6, v: 1.5 },
    ],
  },
  {
    id: "velvet-organ-drone",
    number: 4,
    name: "Velvet Organ Drone",
    tagline: "Twin pinned D–A fifth + floating bell",
    description:
      "Pinned organ and lush pad voices form a warm open D–A fifth while a bright bell sphere drifts slowly around a diagonal tilt.",
    tier: "foundations",
    basePopularity: 70,
    tags: ["2 Pinned", "Slow Drift", "Ambient"],
    detail: 8,
    merge: 1,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.42, pitch: 1.08, roll: -0.1, lift: 0, vy: 0.22, vp: 0.14 },
    zoomRatio: 0.98,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "organ",
        scale: 1.46,
        volume: 0.72,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.2,
        volume: 0.62,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0 },
      },
      { shape: "sphere", instrument: "bell", scale: 0.8, volume: 0.88, u: 3.6, v: 1.55 },
    ],
  },
  {
    id: "subterranean-pulse",
    number: 5,
    name: "Subterranean Pulse",
    tagline: "Giant bass anchor + Ferris wheel synth & pulse",
    description:
      "An oversized bass cube anchors deep D2 tones beneath a tilted Ferris-wheel roll where analog synth and square pulse tumble nonstop.",
    tier: "foundations",
    basePopularity: 79,
    tags: ["1 Pinned", "Ferris Wheel", "Sub-Bass"],
    detail: 12,
    merge: 1,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.35, pitch: 1.42, roll: 0.24, lift: 0, vy: 0.06, vp: 0.44 },
    zoomRatio: 0.96,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.62,
        volume: 0.92,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      { shape: "triangle", instrument: "pulse", scale: 0.84, volume: 0.74, u: 1.4, v: 1.45 },
      { shape: "sphere", instrument: "synth", scale: 0.96, volume: 0.82, u: 4.5, v: 1.65 },
    ],
  },

  // ── CHAPTER II: HARMONY (06–10) ────────────────────────────────────────────
  {
    id: "glass-rain-wheel",
    number: 6,
    name: "Glass Rain Wheel",
    tagline: "Cascading crystal pearls over a glowing pad",
    description:
      "Three tiny glass, harp, and kalimba orbs rain endlessly down a turning Ferris wheel over a pinned pad halo—effortlessly hypnotic.",
    tier: "harmony",
    basePopularity: 100,
    tags: ["1 Pinned", "Ferris Wheel", "△16", "3rds"],
    detail: 16,
    merge: 2,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.32, pitch: 1.48, roll: 0.14, lift: 0, vy: 0.12, vp: 0.54 },
    zoomRatio: 0.94,
    spatial: "wide",
    probes: [
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.26,
        volume: 0.58,
        pinned: true,
        cell: { col: 0, band: 1, flip: 0 },
      },
      { shape: "sphere", instrument: "glass", scale: 0.66, volume: 0.82, u: 0.9, v: 1.5 },
      { shape: "sphere", instrument: "harp", scale: 0.72, volume: 0.8, u: 2.9, v: 1.45 },
      { shape: "sphere", instrument: "kalimba", scale: 0.6, volume: 0.78, u: 5.0, v: 1.65 },
    ],
  },
  {
    id: "brass-reed-fanfare",
    number: 7,
    name: "Brass & Reed Fanfare",
    tagline: "Warm horns & clarinet reeds in 3/4 waltz sway",
    description:
      "Two pinned brass and organ blocks hold a stately fifth foundation while rolling reed and brass prisms swell in a lilting waltz orbit.",
    tier: "harmony",
    basePopularity: 64,
    tags: ["2 Pinned", "Waltz 3/4", "Winds"],
    detail: 10,
    merge: 2,
    spinLocked: true,
    pattern: "waltz",
    pose: { yaw: 0.56, pitch: 1.05, roll: 0, lift: 0, vy: 0.44, vp: 0.32 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "brass",
        scale: 1.42,
        volume: 0.76,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "organ",
        scale: 1.24,
        volume: 0.64,
        pinned: true,
        cell: { col: 1, band: 0, flip: 0 },
      },
      { shape: "triangle", instrument: "reed", scale: 1.04, volume: 0.84, u: 2.2, v: 1.4 },
      { shape: "triangle", instrument: "brass", scale: 0.88, volume: 0.78, u: 4.8, v: 1.6 },
    ],
  },
  {
    id: "moonlit-choir-halo",
    number: 8,
    name: "Moonlit Choir Halo",
    tagline: "3 pinned Dm9 voices + orbiting bell · 3D Inside",
    description:
      "Pinned choir, string, and air tones weave a serene Dm9 cloud while a lone bell orbits your ears inside the glowing glass ring.",
    tier: "harmony",
    basePopularity: 96,
    tags: ["3 Pinned", "Turntable", "3D Inside", "Zoom In"],
    detail: 14,
    merge: 1,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.48, pitch: 0.92, roll: 0, lift: 0, vy: -0.34, vp: 0 },
    zoomRatio: 0.78,
    spatial: "inside",
    probes: [
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.32,
        volume: 0.74,
        pinned: true,
        cell: { col: 0, band: 1, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.15,
        volume: 0.66,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0, ring: 1 },
      },
      {
        shape: "box",
        instrument: "air",
        scale: 0.96,
        volume: 0.56,
        pinned: true,
        cell: { col: 2, band: 2, flip: 0, ring: 2 },
      },
      { shape: "sphere", instrument: "bell", scale: 0.76, volume: 0.86, u: 3.4, v: 1.5 },
    ],
  },
  {
    id: "starlight-harp-cascade",
    number: 9,
    name: "Starlight Harp Cascade",
    tagline: "Fine △24 arpeggios in a figure-eight weave",
    description:
      "Four tiny crystal spheres race across fine △24 tiles in an endless figure-eight orbit above a deep pinned cello-like string drone.",
    tier: "harmony",
    basePopularity: 85,
    tags: ["1 Pinned", "Figure-8", "△24"],
    detail: 24,
    merge: 1,
    spinLocked: true,
    pattern: "figure8",
    pose: { yaw: 0.6, pitch: 1.12, roll: 0.12, lift: 0, vy: 0.58, vp: 0.48 },
    zoomRatio: 0.94,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "string",
        scale: 1.36,
        volume: 0.66,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      { shape: "sphere", instrument: "harp", scale: 0.58, volume: 0.8, u: 0.8, v: 1.45 },
      { shape: "sphere", instrument: "harp", scale: 0.64, volume: 0.76, u: 2.3, v: 1.6 },
      { shape: "sphere", instrument: "glass", scale: 0.54, volume: 0.78, u: 3.9, v: 1.5 },
      { shape: "sphere", instrument: "bell", scale: 0.62, volume: 0.74, u: 5.4, v: 1.4 },
    ],
  },
  {
    id: "kinetic-marimba-run",
    number: 10,
    name: "Kinetic Marimba Run",
    tagline: "5 unpinned bouncing percussive shapes · Brisk rock",
    description:
      "Five colliding mallets, kalimba, pulse, and free-rolling bass blocks bounce inside a tilted cradle—tilt your phone to throw the groove.",
    tier: "harmony",
    basePopularity: 73,
    tags: ["5 Free", "Pendulum", "Collisions"],
    detail: 18,
    merge: 1,
    spinLocked: true,
    pattern: "pendulum",
    pose: { yaw: 0.28, pitch: 1.38, roll: -0.34, lift: 0, vy: 0.68, vp: 0.44 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      { shape: "triangle", instrument: "mallet", scale: 1.12, volume: 0.82, u: 0.5, v: 1.5 },
      { shape: "sphere", instrument: "kalimba", scale: 0.72, volume: 0.8, u: 1.75, v: 1.45 },
      { shape: "triangle", instrument: "mallet", scale: 0.86, volume: 0.76, u: 3.0, v: 1.65 },
      { shape: "box", instrument: "bass", scale: 1.48, volume: 0.84, u: 4.25, v: 1.5 },
      { shape: "box", instrument: "pulse", scale: 0.68, volume: 0.72, u: 5.5, v: 1.4 },
    ],
  },

  // ── CHAPTER III: KINETIC & SPATIAL (11–15) ─────────────────────────────────
  {
    id: "neon-synth-carousel",
    number: 11,
    name: "Neon Synth Carousel",
    tagline: "Surging pulse-spin waves · Locked bass & 7th pad",
    description:
      "Breathing orbital surges sweep synth and pulse voices across minor thirds over pinned D2 bass and C3 seventh pad anchors.",
    tier: "kinetic",
    basePopularity: 82,
    tags: ["2 Pinned", "Pulse-Spin", "Synthwave"],
    detail: 16,
    merge: 2,
    spinLocked: true,
    pattern: "pulse-spin",
    pose: { yaw: 0.52, pitch: 1.18, roll: 0.18, lift: 0, vy: 0.72, vp: 0.46 },
    zoomRatio: 0.92,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.52,
        volume: 0.84,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.12,
        volume: 0.56,
        pinned: true,
        cell: { col: 1, band: 1, flip: 1, ring: 1 },
      },
      { shape: "triangle", instrument: "synth", scale: 0.94, volume: 0.82, u: 1.6, v: 1.5 },
      { shape: "box", instrument: "pulse", scale: 0.8, volume: 0.74, u: 3.5, v: 1.6 },
      { shape: "sphere", instrument: "synth", scale: 0.66, volume: 0.76, u: 5.2, v: 1.45 },
    ],
  },
  {
    id: "cathedral-of-triads",
    number: 12,
    name: "Cathedral of Triads",
    tagline: "Full 3-note minor triads + standby brass voice",
    description:
      "Wide △6 facets turn every touch into grand minor triads, with a fifth brass cube waiting muted on standby—tap slot #5 to wake it.",
    tier: "kinetic",
    basePopularity: 76,
    tags: ["2 Pinned", "Triads", "Standby #5", "3D Inside"],
    detail: 6,
    merge: 3,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.62, pitch: 0.96, roll: -0.14, lift: 0.12, vy: 0.24, vp: 0.16 },
    zoomRatio: 0.82,
    spatial: "inside",
    probes: [
      {
        shape: "box",
        instrument: "organ",
        scale: 1.56,
        volume: 0.68,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.28,
        volume: 0.64,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0 },
      },
      { shape: "triangle", instrument: "string", scale: 1.04, volume: 0.7, u: 2.3, v: 1.55 },
      { shape: "sphere", instrument: "bell", scale: 0.74, volume: 0.74, u: 4.9, v: 1.45 },
      { shape: "box", instrument: "brass", scale: 1.22, volume: 0.72, on: false, u: 3.6, v: 1.6 },
    ],
  },
  {
    id: "zero-g-kaleidoscope",
    number: 13,
    name: "Zero-G Kaleidoscope",
    tagline: "Twisted △28 facets · Opposite pinned poles · Close-up",
    description:
      "Six bright voices of contrasting sizes sparkle across fine △28 glass around two opposite pinned poles in a rolled figure-eight dive.",
    tier: "kinetic",
    basePopularity: 74,
    tags: ["2 Pinned", "Figure-8", "△28", "3D Inside"],
    detail: 28,
    merge: 1,
    spinLocked: true,
    pattern: "figure8",
    pose: { yaw: 0.44, pitch: 1.18, roll: 0.58, lift: 0, vy: 0.62, vp: 0.54 },
    zoomRatio: 0.72,
    spatial: "inside",
    probes: [
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.38,
        volume: 0.62,
        pinned: true,
        cell: { col: 0, band: 1, flip: 0 },
      },
      {
        shape: "box",
        instrument: "air",
        scale: 1.18,
        volume: 0.56,
        pinned: true,
        cell: { col: 1, band: 2, flip: 0, ring: 2 },
      },
      { shape: "sphere", instrument: "glass", scale: 0.54, volume: 0.76, u: 1.1, v: 1.45 },
      { shape: "triangle", instrument: "bell", scale: 0.66, volume: 0.74, u: 2.7, v: 1.6 },
      { shape: "sphere", instrument: "kalimba", scale: 0.6, volume: 0.74, u: 4.1, v: 1.5 },
      { shape: "triangle", instrument: "harp", scale: 0.78, volume: 0.76, u: 5.5, v: 1.4 },
    ],
  },
  {
    id: "chamber-ensemble",
    number: 14,
    name: "Chamber Ensemble",
    tagline: "6 acoustic voices · Balanced orchestral mix",
    description:
      "Bass, strings, reed, harp, brass, and flute balanced across sizes and volumes—gliding together in a warm 3/4 chamber waltz.",
    tier: "kinetic",
    basePopularity: 71,
    tags: ["2 Pinned", "Waltz 3/4", "6 Acoustic"],
    detail: 12,
    merge: 2,
    spinLocked: true,
    pattern: "waltz",
    pose: { yaw: 0.64, pitch: 0.98, roll: -0.08, lift: 0, vy: 0.36, vp: 0.28 },
    zoomRatio: 0.96,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.45,
        volume: 0.76,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.14,
        volume: 0.64,
        pinned: true,
        cell: { col: 0, band: 1, flip: 1, ring: 1 },
      },
      { shape: "triangle", instrument: "reed", scale: 0.92, volume: 0.78, u: 1.2, v: 1.5 },
      { shape: "sphere", instrument: "harp", scale: 0.72, volume: 0.78, u: 2.6, v: 1.45 },
      { shape: "box", instrument: "brass", scale: 1.08, volume: 0.68, u: 4.1, v: 1.6 },
      { shape: "sphere", instrument: "air", scale: 0.84, volume: 0.66, u: 5.4, v: 1.5 },
    ],
  },
  {
    id: "polyrhythm-clockwork",
    number: 15,
    name: "Polyrhythm Clockwork",
    tagline: "6 graduated scales (0.52→1.62) · Twin-axis tumble",
    description:
      "Six shapes stepped from tiny pearl to giant cube roll at different physical speeds and collide in a brisk twin-axis clockwork spin.",
    tier: "kinetic",
    basePopularity: 77,
    tags: ["1 Pinned", "6 Scales", "△20", "Fast Spin"],
    detail: 20,
    merge: 1,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.38, pitch: 1.35, roll: 0.22, lift: 0, vy: -0.46, vp: 0.76 },
    zoomRatio: 0.95,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.62,
        volume: 0.84,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      { shape: "sphere", instrument: "pulse", scale: 0.52, volume: 0.74, u: 0.9, v: 1.5 },
      { shape: "sphere", instrument: "kalimba", scale: 0.72, volume: 0.78, u: 2.0, v: 1.45 },
      { shape: "triangle", instrument: "mallet", scale: 0.94, volume: 0.76, u: 3.1, v: 1.6 },
      { shape: "sphere", instrument: "bell", scale: 1.18, volume: 0.74, u: 4.3, v: 1.5 },
      { shape: "box", instrument: "organ", scale: 1.42, volume: 0.68, u: 5.4, v: 1.4 },
    ],
  },

  // ── CHAPTER IV: MASTERPIECES (16–20) ───────────────────────────────────────
  {
    id: "aurora-vortex",
    number: 16,
    name: "Aurora Vortex",
    tagline: "3 pinned aurora pillars + 4 orbiters · 360° Vortex",
    description:
      "Four glittering synth, glass, harp, and bell orbiters swirl around three pinned Dm9 pillars in a continuous 3-axis spatial vortex.",
    tier: "masterpieces",
    basePopularity: 93,
    tags: ["3 Pinned", "Vortex 3D", "△26", "3D Inside"],
    detail: 26,
    merge: 2,
    spinLocked: true,
    pattern: "vortex",
    pose: { yaw: 0.5, pitch: 1.16, roll: 0.15, lift: 0, vy: 0.52, vp: 0.44 },
    zoomRatio: 0.76,
    spatial: "inside",
    probes: [
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.38,
        volume: 0.58,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.18,
        volume: 0.6,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0, ring: 2 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.02,
        volume: 0.54,
        pinned: true,
        cell: { col: 2, band: 2, flip: 0, ring: 4 },
      },
      { shape: "triangle", instrument: "synth", scale: 0.66, volume: 0.74, u: 0.7, v: 1.5 },
      { shape: "sphere", instrument: "glass", scale: 0.58, volume: 0.76, u: 2.3, v: 1.45 },
      { shape: "sphere", instrument: "harp", scale: 0.68, volume: 0.74, u: 3.9, v: 1.6 },
      { shape: "sphere", instrument: "bell", scale: 0.56, volume: 0.72, u: 5.3, v: 1.45 },
    ],
  },
  {
    id: "cybernetic-arpeggiator",
    number: 17,
    name: "Cybernetic Arpeggiator",
    tagline: "Max △36 micro-grid · Surging electronic cascade",
    description:
      "Maximum △36 triangle resolution turns surging orbital spin into rapid-fire synth & pulse arpeggios, with a standby brass drop on #7.",
    tier: "masterpieces",
    basePopularity: 80,
    tags: ["2 Pinned", "△36 Max", "Pulse-Spin", "Standby #7"],
    detail: 36,
    merge: 1,
    spinLocked: true,
    pattern: "pulse-spin",
    pose: { yaw: 0.42, pitch: 1.32, roll: -0.5, lift: 0, vy: 0.88, vp: 0.62 },
    zoomRatio: 0.88,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.54,
        volume: 0.84,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "pulse",
        scale: 1.18,
        volume: 0.62,
        pinned: true,
        cell: { col: 1, band: 0, flip: 0, ring: 3 },
      },
      { shape: "sphere", instrument: "synth", scale: 0.55, volume: 0.76, u: 0.8, v: 1.5 },
      { shape: "triangle", instrument: "pulse", scale: 0.58, volume: 0.7, u: 2.1, v: 1.45 },
      { shape: "sphere", instrument: "kalimba", scale: 0.54, volume: 0.74, u: 3.6, v: 1.6 },
      { shape: "triangle", instrument: "mallet", scale: 0.62, volume: 0.72, u: 5.0, v: 1.5 },
      { shape: "triangle", instrument: "brass", scale: 1.24, volume: 0.72, on: false, u: 2.8, v: 1.5 },
    ],
  },
  {
    id: "deep-space-monolith",
    number: 18,
    name: "Deep Space Monolith",
    tagline: "4 monumental pinned triads + 4 drifting voices",
    description:
      "Eight voices in wide cinematic framing: four monumental pinned chords hold an immense Dm7 monolith while four slow wanderers shimmer past.",
    tier: "masterpieces",
    basePopularity: 78,
    tags: ["4 Pinned", "Triads", "Wide Lens", "8 Voices"],
    detail: 10,
    merge: 3,
    spinLocked: true,
    pattern: "steady",
    pose: { yaw: 0.72, pitch: 0.86, roll: 0.4, lift: -0.08, vy: 0.18, vp: -0.22 },
    zoomRatio: 1.15,
    spatial: "inside",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.65,
        volume: 0.74,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "organ",
        scale: 1.48,
        volume: 0.58,
        pinned: true,
        cell: { col: 1, band: 0, flip: 0, ring: 1 },
      },
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.32,
        volume: 0.54,
        pinned: true,
        cell: { col: 0, band: 1, flip: 1, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.18,
        volume: 0.56,
        pinned: true,
        cell: { col: 1, band: 2, flip: 1, ring: 1 },
      },
      { shape: "box", instrument: "air", scale: 1.06, volume: 0.56, u: 1.3, v: 1.5 },
      { shape: "triangle", instrument: "string", scale: 0.96, volume: 0.6, u: 2.8, v: 1.45 },
      { shape: "sphere", instrument: "glass", scale: 0.76, volume: 0.62, u: 4.3, v: 1.6 },
      { shape: "sphere", instrument: "bell", scale: 0.66, volume: 0.64, u: 5.6, v: 1.5 },
    ],
  },
  {
    id: "inside-the-glass-ring",
    number: 19,
    name: "Inside the Glass Ring",
    tagline: "Ultra-close 3D Inside · 8 voices orbiting your head",
    description:
      "Zoomed straight into the glass heart with 3D Inside surround so three pinned beacons and five orbiting instruments fly 360° around you.",
    tier: "masterpieces",
    basePopularity: 86,
    tags: ["3 Pinned", "Close-Up", "Figure-8", "3D Inside"],
    detail: 22,
    merge: 2,
    spinLocked: true,
    pattern: "figure8",
    pose: { yaw: 0.36, pitch: 1.1, roll: 0.12, lift: 0, vy: 0.48, vp: 0.4 },
    zoomRatio: 0.56,
    spatial: "inside",
    probes: [
      {
        shape: "triangle",
        instrument: "reed",
        scale: 1.16,
        volume: 0.62,
        pinned: true,
        cell: { col: 0, band: 1, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 1.04,
        volume: 0.6,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.24,
        volume: 0.58,
        pinned: true,
        cell: { col: 2, band: 2, flip: 0, ring: 4 },
      },
      { shape: "sphere", instrument: "glass", scale: 0.62, volume: 0.68, u: 0.6, v: 1.5 },
      { shape: "sphere", instrument: "bell", scale: 0.58, volume: 0.68, u: 1.85, v: 1.45 },
      { shape: "triangle", instrument: "string", scale: 0.82, volume: 0.66, u: 3.1, v: 1.6 },
      { shape: "sphere", instrument: "kalimba", scale: 0.64, volume: 0.68, u: 4.35, v: 1.5 },
      { shape: "box", instrument: "brass", scale: 0.92, volume: 0.62, u: 5.55, v: 1.45 },
    ],
  },
  {
    id: "grand-torus-symphony",
    number: 20,
    name: "Grand Torus Symphony",
    tagline: "All 9 slots · Pillars, orchestra, standby & vortex",
    description:
      "Every feature unlocked: all nine slots filled with three pinned harmonic pillars, five colliding orchestral voices, a standby synth soloist (#9), △30 glass, and 360° vortex precession.",
    tier: "masterpieces",
    basePopularity: 89,
    tags: ["All 9 Slots", "3 Pinned", "Vortex 3D", "Standby #9"],
    detail: 30,
    merge: 2,
    spinLocked: true,
    pattern: "vortex",
    pose: { yaw: 0.58, pitch: 1.12, roll: 0.28, lift: 0, vy: 0.44, vp: 0.36 },
    zoomRatio: 0.86,
    spatial: "inside",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.55,
        volume: 0.74,
        pinned: true,
        cell: { col: 0, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "organ",
        scale: 1.32,
        volume: 0.58,
        pinned: true,
        cell: { col: 1, band: 0, flip: 0, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.15,
        volume: 0.56,
        pinned: true,
        cell: { col: 2, band: 2, flip: 0, ring: 4 },
      },
      { shape: "triangle", instrument: "string", scale: 1.08, volume: 0.66, u: 0.7, v: 1.5 },
      { shape: "sphere", instrument: "harp", scale: 0.66, volume: 0.7, u: 1.9, v: 1.45 },
      { shape: "box", instrument: "brass", scale: 1.02, volume: 0.6, u: 3.1, v: 1.6 },
      { shape: "triangle", instrument: "mallet", scale: 0.78, volume: 0.68, u: 4.3, v: 1.5 },
      { shape: "sphere", instrument: "glass", scale: 0.56, volume: 0.7, u: 5.4, v: 1.45 },
      { shape: "triangle", instrument: "synth", scale: 0.94, volume: 0.76, on: false, u: 2.5, v: 1.55 },
    ],
  },
];

export type PresetPlayCounts = Record<string, number>;

export function loadPresetCounts(storage?: Pick<Storage, "getItem"> | null): PresetPlayCounts {
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
    const raw = store?.getItem(PRESET_POPULARITY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: PresetPlayCounts = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        out[k] = Math.floor(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordPresetPlay(
  presetId: string,
  counts: PresetPlayCounts,
  storage?: Pick<Storage, "setItem"> | null,
): PresetPlayCounts {
  const next: PresetPlayCounts = { ...counts, [presetId]: (counts[presetId] ?? 0) + 1 };
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
    store?.setItem(PRESET_POPULARITY_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}

/**
 * Rank presets by popularity: curated flagship baseline plus local play history
 * (weighted so repeated favorites naturally rise into the top 3).
 */
export function rankedPopularPresets(counts: PresetPlayCounts = {}, limit?: number): TorusPreset[] {
  const score = (p: TorusPreset) => p.basePopularity + (counts[p.id] ?? 0) * 12;
  const sorted = [...PRESETS].sort((a, b) => {
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return a.number - b.number;
  });
  return typeof limit === "number" ? sorted.slice(0, Math.max(0, limit)) : sorted;
}

export function findPreset(id: string): TorusPreset | undefined {
  return PRESETS.find((p) => p.id === id);
}

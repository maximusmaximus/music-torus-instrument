import { isSpatialMode, type SpatialMode } from "./audio.ts";
import {
  cavityAnchor,
  isMotionPattern,
  SPIN_CAP,
  wrap,
  wrapPi,
  type MotionPattern,
  type Vec3,
} from "./motion.ts";
import { clampDetail, clampMerge, gridFromDetail, TAU, type MergeCount } from "./theory.ts";
import {
  clampScale,
  clampVolume,
  isInstrument,
  isShape,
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
export const CUSTOM_PRESETS_KEY = "torus-custom-presets-v1";
export const MAX_CUSTOM_PRESETS = 24;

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

export type ProbeLaunch = {
  /** Tangential velocity around the major Circle-of-Fifths ring (positive = +u, negative = -u). */
  ring: number;
  /** Optional corkscrew velocity around the minor octave tube (+v / -v). */
  tube?: number;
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
  /** Optional tangential physics launch velocity for immediate counter-orbits and cascades. */
  launch?: ProbeLaunch;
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
  /** Whether device gyroscope tilt is enabled for this preset (off for most choreographed demos). */
  gyro: boolean;
  pattern: MotionPattern;
  pose: {
    yaw: number;
    pitch: number;
    roll: number;
    lift: number;
    vy: number;
    vp: number;
  };
  /** Multiplier applied to viewport fitDistance (e.g. 0.54 = intimate close-up, 1.16 = wide). */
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
  /** Initial cavity-frame linear velocity vector (null for pinned or resting probes). */
  kick: Vec3 | null;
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

/** Convert ring/tube launch speeds at torus angle (u, v) into an exact cavity-frame tangent velocity. */
export function launchVelocityAt(u: number, v: number, launch: ProbeLaunch): Vec3 {
  const ring = Math.min(7, Math.max(-7, Number.isFinite(launch.ring) ? launch.ring : 0));
  const tube = Math.min(4, Math.max(-4, Number.isFinite(launch.tube ?? 0) ? (launch.tube ?? 0) : 0));
  const cu = Math.cos(u);
  const su = Math.sin(u);
  const cv = Math.cos(v);
  const sv = Math.sin(v);
  return {
    x: -su * ring - sv * cu * tube,
    y: cv * tube,
    z: cu * ring - sv * su * tube,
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
    const pinned = probe.pinned === true;
    const local = cavityAnchor(uv.u, uv.v, shapeRadius(spec.shape, spec.scale));
    const kick = !pinned && spec.on && probe.launch ? launchVelocityAt(uv.u, uv.v, probe.launch) : null;
    return {
      spec,
      u: uv.u,
      v: uv.v,
      pinned,
      local,
      kick,
    };
  });
}

/**
 * Twenty progressively richer, multi-key starting scenes spanning all 12 Circle-of-Fifths
 * roots, all 15 voices, all 3 shapes, pinned harmonic pillars, standby soloists, detail 4..36,
 * merge 1..3, all 6 rotation patterns, choreographed tangential velocity launches, zoom framing,
 * and 3D binaural depth. Gyroscope tilt is turned off on 17 choreographed scenes so hand angle
 * never fights the composition, with 3 dedicated Tilt On showcases (#01, #10, #15).
 */
export const PRESETS: readonly TorusPreset[] = [
  // ── CHAPTER I: FOUNDATIONS (01–05) ─────────────────────────────────────────
  {
    id: "crystal-drop",
    number: 1,
    name: "Crystal Drop",
    tagline: "Single glass orb · Bold △4 tiles · Live tilt",
    description:
      "One luminous glass sphere launching cleanly across wide △4 fifths—with live gyroscope tilt on so every twist of your hand steers gravity.",
    tier: "foundations",
    basePopularity: 56,
    tags: ["1 Voice", "△4", "Tilt On", "Free Spin"],
    detail: 4,
    merge: 1,
    spinLocked: false,
    gyro: true,
    pattern: "steady",
    pose: { yaw: 0.25, pitch: Math.PI / 2, roll: 0, lift: 0, vy: 0, vp: 0 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      {
        shape: "sphere",
        instrument: "glass",
        scale: 1.14,
        volume: 0.9,
        u: 1.4,
        v: 1.55,
        launch: { ring: 3.0, tube: 0.6 },
      },
    ],
  },
  {
    id: "woodblock-pendulum",
    number: 2,
    name: "Woodblock Pendulum",
    tagline: "Counter-orbiting mallet & kalimba · Cradle rock",
    description:
      "A faceted mallet prism and nimble kalimba pearl launch in opposite directions inside a pendulum cradle, trading crisp interlocking beats and bounces.",
    tier: "foundations",
    basePopularity: 62,
    tags: ["2 Voices", "Pendulum", "Counter-Orbit"],
    detail: 8,
    merge: 1,
    spinLocked: true,
    gyro: false,
    pattern: "pendulum",
    pose: { yaw: 0.3, pitch: 1.32, roll: 0.08, lift: 0, vy: 0.44, vp: 0.28 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      {
        shape: "triangle",
        instrument: "mallet",
        scale: 0.94,
        volume: 0.88,
        u: 1.1,
        v: 1.4,
        launch: { ring: 3.6, tube: 0.8 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.74,
        volume: 0.84,
        u: 4.2,
        v: 1.7,
        launch: { ring: -3.4, tube: -0.7 },
      },
    ],
  },
  {
    id: "breath-of-fifths",
    number: 3,
    name: "Breath of Fifths",
    tagline: "Pinned A-minor breath cube + gliding harp · 3rds",
    description:
      "Your first pinned drone in A minor: a glowing air cube locks onto velvety A–C minor thirds while a plucked harp orb glides down a slow turntable spin.",
    tier: "foundations",
    basePopularity: 68,
    tags: ["1 Pinned", "Key: Am", "Turntable", "3rds"],
    detail: 10,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.52, pitch: 1.04, roll: 0, lift: 0, vy: 0.3, vp: 0 },
    zoomRatio: 0.98,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "air",
        scale: 1.34,
        volume: 0.74,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.92,
        volume: 0.88,
        u: 2.8,
        v: 1.5,
        launch: { ring: 3.2, tube: 0.9 },
      },
    ],
  },
  {
    id: "velvet-organ-drone",
    number: 4,
    name: "Velvet Organ Drone",
    tagline: "Warm G–D cathedral drone + corkscrew bell · 3D Inside",
    description:
      "Pinned organ (G3) and lush pad (D4) hold a radiant G–D open fifth while a bright celesta bell corkscrews through upper octaves around your ears.",
    tier: "foundations",
    basePopularity: 70,
    tags: ["2 Pinned", "Key: Gm", "3D Inside", "Ambient"],
    detail: 8,
    merge: 1,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.44, pitch: 1.1, roll: -0.1, lift: 0, vy: 0.24, vp: 0.14 },
    zoomRatio: 0.94,
    spatial: "inside",
    probes: [
      {
        shape: "box",
        instrument: "organ",
        scale: 1.46,
        volume: 0.72,
        pinned: true,
        cell: { col: 11, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.2,
        volume: 0.62,
        pinned: true,
        cell: { col: 0, band: 1, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.78,
        volume: 0.88,
        u: 3.6,
        v: 1.55,
        launch: { ring: 2.9, tube: 1.4 },
      },
    ],
  },
  {
    id: "subterranean-pulse",
    number: 5,
    name: "Subterranean Pulse",
    tagline: "Seismic E2 bass anchor + Ferris-wheel synth & pulse",
    description:
      "An oversized bass cube anchors deep E2 sub-harmonics beneath a tilted Ferris wheel where analog synth and square pulse race in opposite streams.",
    tier: "foundations",
    basePopularity: 79,
    tags: ["1 Pinned", "Key: Em", "Ferris Wheel", "Sub-Bass"],
    detail: 12,
    merge: 1,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.35, pitch: 1.42, roll: 0.24, lift: 0, vy: 0.08, vp: 0.46 },
    zoomRatio: 0.96,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.64,
        volume: 0.9,
        pinned: true,
        cell: { col: 2, band: 0, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "pulse",
        scale: 0.84,
        volume: 0.74,
        u: 1.4,
        v: 1.45,
        launch: { ring: 4.1, tube: 0.6 },
      },
      {
        shape: "sphere",
        instrument: "synth",
        scale: 0.96,
        volume: 0.82,
        u: 4.5,
        v: 1.65,
        launch: { ring: -3.0, tube: 1.1 },
      },
    ],
  },

  // ── CHAPTER II: HARMONY (06–10) ────────────────────────────────────────────
  {
    id: "glass-rain-wheel",
    number: 6,
    name: "Glass Rain Wheel",
    tagline: "Waterfall of crystal pearls over a glowing C-minor pad",
    description:
      "Three tiny glass, harp, and kalimba orbs launch into a continuous crystal waterfall down a turning Ferris wheel above a warm C-minor pad halo.",
    tier: "harmony",
    basePopularity: 100,
    tags: ["1 Pinned", "Key: Cm", "Ferris Wheel", "3rds"],
    detail: 16,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.32, pitch: 1.48, roll: 0.14, lift: 0, vy: 0.12, vp: 0.56 },
    zoomRatio: 0.92,
    spatial: "wide",
    probes: [
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.26,
        volume: 0.58,
        pinned: true,
        cell: { col: 10, band: 1, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.64,
        volume: 0.82,
        u: 0.9,
        v: 1.5,
        launch: { ring: 3.7, tube: 1.0 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.7,
        volume: 0.8,
        u: 2.9,
        v: 1.45,
        launch: { ring: 4.3, tube: -0.9 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.58,
        volume: 0.78,
        u: 5.0,
        v: 1.65,
        launch: { ring: 3.1, tube: 1.1 },
      },
    ],
  },
  {
    id: "brass-reed-fanfare",
    number: 7,
    name: "Brass & Reed Fanfare",
    tagline: "Noble F–C horns & clarinet reeds · 3/4 waltz sway",
    description:
      "Pinned brass (F3) and organ (C3) pillars establish a regal F–C fifth while counter-gliding reed and brass prisms swell in a lilting 3/4 waltz.",
    tier: "harmony",
    basePopularity: 64,
    tags: ["2 Pinned", "Key: Fm", "Waltz 3/4", "Winds"],
    detail: 10,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "waltz",
    pose: { yaw: 0.56, pitch: 1.05, roll: 0, lift: 0, vy: 0.44, vp: 0.32 },
    zoomRatio: 0.98,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "brass",
        scale: 1.42,
        volume: 0.74,
        pinned: true,
        cell: { col: 9, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "organ",
        scale: 1.24,
        volume: 0.62,
        pinned: true,
        cell: { col: 10, band: 0, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "reed",
        scale: 1.02,
        volume: 0.84,
        u: 2.1,
        v: 1.4,
        launch: { ring: 3.1, tube: 0.6 },
      },
      {
        shape: "triangle",
        instrument: "brass",
        scale: 0.88,
        volume: 0.78,
        u: 4.9,
        v: 1.6,
        launch: { ring: -2.8, tube: -0.6 },
      },
    ],
  },
  {
    id: "moonlit-choir-halo",
    number: 8,
    name: "Moonlit Choir Halo",
    tagline: "3 pinned Em9 voices + orbiting bell · 3D Inside",
    description:
      "Pinned choir (E4), string (B4), and air (F#5) suspend a luminous Em9 cloud around your head while a singing bell orbits 360° inside the glass.",
    tier: "harmony",
    basePopularity: 96,
    tags: ["3 Pinned", "Key: Em9", "3D Inside", "Zoom In"],
    detail: 14,
    merge: 1,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.48, pitch: 0.94, roll: 0, lift: 0, vy: -0.34, vp: 0 },
    zoomRatio: 0.74,
    spatial: "inside",
    probes: [
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.32,
        volume: 0.72,
        pinned: true,
        cell: { col: 2, band: 1, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.15,
        volume: 0.64,
        pinned: true,
        cell: { col: 3, band: 1, flip: 0, ring: 1 },
      },
      {
        shape: "box",
        instrument: "air",
        scale: 0.96,
        volume: 0.56,
        pinned: true,
        cell: { col: 4, band: 2, flip: 0, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.76,
        volume: 0.86,
        u: 3.4,
        v: 1.5,
        launch: { ring: 3.5, tube: 1.1 },
      },
    ],
  },
  {
    id: "starlight-harp-cascade",
    number: 9,
    name: "Starlight Harp Cascade",
    tagline: "Fine △24 celestial arpeggios · Figure-8 ribbon weave",
    description:
      "Four tiny crystal spheres spiral in opposing streams across fine △24 starlight tiles in an endless figure-eight above a deep pinned B-minor string drone.",
    tier: "harmony",
    basePopularity: 85,
    tags: ["1 Pinned", "Key: Bm", "Figure-8", "△24"],
    detail: 24,
    merge: 1,
    spinLocked: true,
    gyro: false,
    pattern: "figure8",
    pose: { yaw: 0.6, pitch: 1.12, roll: 0.12, lift: 0, vy: 0.58, vp: 0.48 },
    zoomRatio: 0.92,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "string",
        scale: 1.36,
        volume: 0.66,
        pinned: true,
        cell: { col: 3, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.58,
        volume: 0.8,
        u: 0.8,
        v: 1.45,
        launch: { ring: 4.4, tube: 1.2 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.62,
        volume: 0.76,
        u: 2.3,
        v: 1.6,
        launch: { ring: -3.9, tube: -1.1 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.52,
        volume: 0.78,
        u: 3.9,
        v: 1.5,
        launch: { ring: 4.8, tube: -1.3 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.6,
        volume: 0.74,
        u: 5.4,
        v: 1.4,
        launch: { ring: -3.5, tube: 1.3 },
      },
    ],
  },
  {
    id: "kinetic-marimba-run",
    number: 10,
    name: "Kinetic Marimba Run",
    tagline: "5 colliding percussive shapes · Live tilt groove",
    description:
      "Five unpinned mallet, kalimba, pulse, and bass blocks launch into high-energy opposing billiard runs—with Tilt On so you can whip the groove with your hands.",
    tier: "harmony",
    basePopularity: 73,
    tags: ["5 Free", "Tilt On", "Pendulum", "Collisions"],
    detail: 18,
    merge: 1,
    spinLocked: true,
    gyro: true,
    pattern: "pendulum",
    pose: { yaw: 0.28, pitch: 1.38, roll: -0.34, lift: 0, vy: 0.68, vp: 0.44 },
    zoomRatio: 1.0,
    spatial: "wide",
    probes: [
      {
        shape: "triangle",
        instrument: "mallet",
        scale: 1.12,
        volume: 0.82,
        u: 0.5,
        v: 1.5,
        launch: { ring: 4.8, tube: 0.9 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.72,
        volume: 0.8,
        u: 1.75,
        v: 1.45,
        launch: { ring: -4.5, tube: 1.1 },
      },
      {
        shape: "triangle",
        instrument: "mallet",
        scale: 0.86,
        volume: 0.76,
        u: 3.0,
        v: 1.65,
        launch: { ring: 4.2, tube: -1.0 },
      },
      {
        shape: "box",
        instrument: "bass",
        scale: 1.48,
        volume: 0.84,
        u: 4.25,
        v: 1.5,
        launch: { ring: -2.6, tube: 0.4 },
      },
      {
        shape: "box",
        instrument: "pulse",
        scale: 0.68,
        volume: 0.72,
        u: 5.5,
        v: 1.4,
        launch: { ring: 5.0, tube: -0.8 },
      },
    ],
  },

  // ── CHAPTER III: KINETIC & SPATIAL (11–15) ─────────────────────────────────
  {
    id: "neon-synth-carousel",
    number: 11,
    name: "Neon Synth Carousel",
    tagline: "Surging F#m7 pulse-spin waves · Locked bass & 7th pad",
    description:
      "Breathing orbital speed surges sweep analog synth and pulse riders across minor thirds over pinned F#2 bass and E4 seventh pad anchors.",
    tier: "kinetic",
    basePopularity: 82,
    tags: ["2 Pinned", "Key: F#m7", "Pulse-Spin", "Synthwave"],
    detail: 16,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "pulse-spin",
    pose: { yaw: 0.52, pitch: 1.18, roll: 0.18, lift: 0, vy: 0.72, vp: 0.46 },
    zoomRatio: 0.9,
    spatial: "wide",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.52,
        volume: 0.84,
        pinned: true,
        cell: { col: 4, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.12,
        volume: 0.56,
        pinned: true,
        cell: { col: 5, band: 1, flip: 1, ring: 1 },
      },
      {
        shape: "triangle",
        instrument: "synth",
        scale: 0.94,
        volume: 0.82,
        u: 1.6,
        v: 1.5,
        launch: { ring: 4.5, tube: 0.9 },
      },
      {
        shape: "box",
        instrument: "pulse",
        scale: 0.8,
        volume: 0.74,
        u: 3.5,
        v: 1.6,
        launch: { ring: -3.8, tube: -0.8 },
      },
      {
        shape: "sphere",
        instrument: "synth",
        scale: 0.66,
        volume: 0.76,
        u: 5.2,
        v: 1.45,
        launch: { ring: 4.2, tube: 1.2 },
      },
    ],
  },
  {
    id: "cathedral-of-triads",
    number: 12,
    name: "Cathedral of Triads",
    tagline: "Colossal △6 C#m triads + standby brass soloist (#5)",
    description:
      "Broad △6 facets voice every touch as a full minor triad around pinned C#m organ and G#m choir pillars—tap slot #5 to unleash the standby brass soloist.",
    tier: "kinetic",
    basePopularity: 76,
    tags: ["2 Pinned", "Key: C#m", "Triads", "Standby #5"],
    detail: 6,
    merge: 3,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.62, pitch: 0.96, roll: -0.14, lift: 0.12, vy: 0.24, vp: 0.16 },
    zoomRatio: 0.8,
    spatial: "inside",
    probes: [
      {
        shape: "box",
        instrument: "organ",
        scale: 1.56,
        volume: 0.68,
        pinned: true,
        cell: { col: 5, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.28,
        volume: 0.64,
        pinned: true,
        cell: { col: 6, band: 1, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.04,
        volume: 0.7,
        u: 2.3,
        v: 1.55,
        launch: { ring: 2.7, tube: 0.7 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.74,
        volume: 0.74,
        u: 4.9,
        v: 1.45,
        launch: { ring: -2.5, tube: -0.8 },
      },
      { shape: "box", instrument: "brass", scale: 1.24, volume: 0.74, on: false, u: 3.6, v: 1.6 },
    ],
  },
  {
    id: "zero-g-kaleidoscope",
    number: 13,
    name: "Zero-G Kaleidoscope",
    tagline: "Twisted △28 prism dive · Opposite D#m poles · 3D Inside",
    description:
      "Six dazzling voices corkscrew through fine △28 crystal facets between opposite D#4 choir and A#5 air poles inside a rolled, close-up figure-eight dive.",
    tier: "kinetic",
    basePopularity: 74,
    tags: ["2 Pinned", "Key: D#m", "△28", "3D Inside"],
    detail: 28,
    merge: 1,
    spinLocked: true,
    gyro: false,
    pattern: "figure8",
    pose: { yaw: 0.44, pitch: 1.18, roll: 0.58, lift: 0, vy: 0.62, vp: 0.54 },
    zoomRatio: 0.68,
    spatial: "inside",
    probes: [
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.36,
        volume: 0.62,
        pinned: true,
        cell: { col: 7, band: 1, flip: 0 },
      },
      {
        shape: "box",
        instrument: "air",
        scale: 1.16,
        volume: 0.56,
        pinned: true,
        cell: { col: 8, band: 2, flip: 0, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.52,
        volume: 0.76,
        u: 1.1,
        v: 1.45,
        launch: { ring: 4.2, tube: 1.8 },
      },
      {
        shape: "triangle",
        instrument: "bell",
        scale: 0.64,
        volume: 0.74,
        u: 2.7,
        v: 1.6,
        launch: { ring: -3.8, tube: -1.7 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.58,
        volume: 0.74,
        u: 4.1,
        v: 1.5,
        launch: { ring: 3.9, tube: -1.6 },
      },
      {
        shape: "triangle",
        instrument: "harp",
        scale: 0.76,
        volume: 0.76,
        u: 5.5,
        v: 1.4,
        launch: { ring: -4.1, tube: 1.5 },
      },
    ],
  },
  {
    id: "chamber-ensemble",
    number: 14,
    name: "Chamber Ensemble",
    tagline: "6 acoustic voices · Sweeping G-minor 3/4 waltz",
    description:
      "Pinned G2 double-bass and Bb4 lyrical string frame counter-gliding reed, harp, brass, and flute voices dancing together in a warm 3/4 chamber waltz.",
    tier: "kinetic",
    basePopularity: 71,
    tags: ["2 Pinned", "Key: Gm", "Waltz 3/4", "6 Acoustic"],
    detail: 12,
    merge: 2,
    spinLocked: true,
    gyro: false,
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
        cell: { col: 11, band: 0, flip: 0 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.14,
        volume: 0.64,
        pinned: true,
        cell: { col: 11, band: 1, flip: 1, ring: 1 },
      },
      {
        shape: "triangle",
        instrument: "reed",
        scale: 0.92,
        volume: 0.78,
        u: 1.2,
        v: 1.5,
        launch: { ring: 2.9, tube: 0.7 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.72,
        volume: 0.78,
        u: 2.6,
        v: 1.45,
        launch: { ring: -3.2, tube: -0.8 },
      },
      {
        shape: "box",
        instrument: "brass",
        scale: 1.08,
        volume: 0.68,
        u: 4.1,
        v: 1.6,
        launch: { ring: 2.3, tube: -0.5 },
      },
      {
        shape: "sphere",
        instrument: "air",
        scale: 0.84,
        volume: 0.66,
        u: 5.4,
        v: 1.5,
        launch: { ring: -2.6, tube: 0.9 },
      },
    ],
  },
  {
    id: "polyrhythm-clockwork",
    number: 15,
    name: "Polyrhythm Clockwork",
    tagline: "6 graduated scales (0.50→1.62) · Live tilt clockwork",
    description:
      "Six shapes stepped from tiny 0.50 pearl to giant 1.62 A2 bass anchor orbit at staggered speeds and collide in shifting polyrhythms—with Tilt On to steer the gears.",
    tier: "kinetic",
    basePopularity: 77,
    tags: ["1 Pinned", "6 Scales", "Tilt On", "△20"],
    detail: 20,
    merge: 1,
    spinLocked: true,
    gyro: true,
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
        cell: { col: 1, band: 0, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "pulse",
        scale: 0.5,
        volume: 0.74,
        u: 0.9,
        v: 1.5,
        launch: { ring: 5.2, tube: 1.3 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.72,
        volume: 0.78,
        u: 2.0,
        v: 1.45,
        launch: { ring: -4.4, tube: -1.1 },
      },
      {
        shape: "triangle",
        instrument: "mallet",
        scale: 0.94,
        volume: 0.76,
        u: 3.1,
        v: 1.6,
        launch: { ring: 3.6, tube: 0.9 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 1.18,
        volume: 0.74,
        u: 4.3,
        v: 1.5,
        launch: { ring: -2.8, tube: -0.7 },
      },
      {
        shape: "box",
        instrument: "organ",
        scale: 1.42,
        volume: 0.68,
        u: 5.4,
        v: 1.4,
        launch: { ring: 2.2, tube: 0.5 },
      },
    ],
  },

  // ── CHAPTER IV: MASTERPIECES (16–20) ───────────────────────────────────────
  {
    id: "aurora-vortex",
    number: 16,
    name: "Aurora Vortex",
    tagline: "3 pinned Dm9 pillars + 4 comets · 360° Vortex 3D",
    description:
      "Four glittering synth, glass, harp, and bell comets spiral in opposing streams around three pinned Dm9 aurora pillars inside a continuous 3-axis 3D vortex.",
    tier: "masterpieces",
    basePopularity: 93,
    tags: ["3 Pinned", "Key: Dm9", "Vortex 3D", "3D Inside"],
    detail: 26,
    merge: 2,
    spinLocked: true,
    gyro: false,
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
      {
        shape: "triangle",
        instrument: "synth",
        scale: 0.66,
        volume: 0.74,
        u: 0.7,
        v: 1.5,
        launch: { ring: 4.3, tube: 1.6 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.56,
        volume: 0.76,
        u: 2.3,
        v: 1.45,
        launch: { ring: -4.1, tube: -1.5 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.68,
        volume: 0.74,
        u: 3.9,
        v: 1.6,
        launch: { ring: 3.9, tube: -1.4 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.54,
        volume: 0.72,
        u: 5.3,
        v: 1.45,
        launch: { ring: -4.5, tube: 1.5 },
      },
    ],
  },
  {
    id: "cybernetic-arpeggiator",
    number: 17,
    name: "Cybernetic Arpeggiator",
    tagline: "Max △36 micro-grid · Hyper-fast C-minor arps + standby #7",
    description:
      "Maximum △36 resolution turns high-velocity counter-orbits into razor-sharp synth, pulse, and kalimba arpeggios over C2–G3 anchors—wake slot #7 for the brass drop.",
    tier: "masterpieces",
    basePopularity: 80,
    tags: ["2 Pinned", "△36 Max", "Pulse-Spin", "Standby #7"],
    detail: 36,
    merge: 1,
    spinLocked: true,
    gyro: false,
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
        cell: { col: 10, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "pulse",
        scale: 1.18,
        volume: 0.62,
        pinned: true,
        cell: { col: 11, band: 0, flip: 0, ring: 3 },
      },
      {
        shape: "sphere",
        instrument: "synth",
        scale: 0.54,
        volume: 0.76,
        u: 0.8,
        v: 1.5,
        launch: { ring: 5.6, tube: 1.5 },
      },
      {
        shape: "triangle",
        instrument: "pulse",
        scale: 0.58,
        volume: 0.7,
        u: 2.1,
        v: 1.45,
        launch: { ring: -5.2, tube: -1.4 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.52,
        volume: 0.74,
        u: 3.6,
        v: 1.6,
        launch: { ring: 5.4, tube: -1.5 },
      },
      {
        shape: "triangle",
        instrument: "mallet",
        scale: 0.62,
        volume: 0.72,
        u: 5.0,
        v: 1.5,
        launch: { ring: -4.9, tube: 1.4 },
      },
      { shape: "triangle", instrument: "brass", scale: 1.24, volume: 0.74, on: false, u: 2.8, v: 1.5 },
    ],
  },
  {
    id: "deep-space-monolith",
    number: 18,
    name: "Deep Space Monolith",
    tagline: "4 monumental Fm7 triad pillars + 4 drifting comet voices",
    description:
      "Eight voices in wide cinematic lens: four massive pinned triad blocks build a vast Fm7 interstellar monolith while four luminous wanderers shimmer past.",
    tier: "masterpieces",
    basePopularity: 78,
    tags: ["4 Pinned", "Key: Fm7", "Triads", "Wide Lens"],
    detail: 10,
    merge: 3,
    spinLocked: true,
    gyro: false,
    pattern: "steady",
    pose: { yaw: 0.72, pitch: 0.86, roll: 0.4, lift: -0.08, vy: 0.18, vp: -0.22 },
    zoomRatio: 1.16,
    spatial: "inside",
    probes: [
      {
        shape: "box",
        instrument: "bass",
        scale: 1.65,
        volume: 0.74,
        pinned: true,
        cell: { col: 9, band: 0, flip: 0 },
      },
      {
        shape: "box",
        instrument: "organ",
        scale: 1.48,
        volume: 0.58,
        pinned: true,
        cell: { col: 10, band: 0, flip: 0, ring: 1 },
      },
      {
        shape: "sphere",
        instrument: "pad",
        scale: 1.32,
        volume: 0.54,
        pinned: true,
        cell: { col: 9, band: 1, flip: 1, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.18,
        volume: 0.56,
        pinned: true,
        cell: { col: 10, band: 2, flip: 1, ring: 1 },
      },
      {
        shape: "box",
        instrument: "air",
        scale: 1.06,
        volume: 0.56,
        u: 1.3,
        v: 1.5,
        launch: { ring: 2.1, tube: 0.6 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 0.96,
        volume: 0.6,
        u: 2.8,
        v: 1.45,
        launch: { ring: -2.0, tube: -0.7 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.76,
        volume: 0.62,
        u: 4.3,
        v: 1.6,
        launch: { ring: 2.4, tube: -0.6 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.66,
        volume: 0.64,
        u: 5.6,
        v: 1.5,
        launch: { ring: -2.3, tube: 0.8 },
      },
    ],
  },
  {
    id: "inside-the-glass-ring",
    number: 19,
    name: "Inside the Glass Ring",
    tagline: "Ultra-close 3D Inside · 8 voices flying 360° around you",
    description:
      "Zoomed straight into the glass heart in 3D Inside surround so three pinned Am9 beacons and five helical orbiting instruments sweep 360° around your head.",
    tier: "masterpieces",
    basePopularity: 86,
    tags: ["3 Pinned", "Key: Am9", "Close-Up", "3D Inside"],
    detail: 22,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "figure8",
    pose: { yaw: 0.36, pitch: 1.1, roll: 0.12, lift: 0, vy: 0.48, vp: 0.4 },
    zoomRatio: 0.54,
    spatial: "inside",
    probes: [
      {
        shape: "triangle",
        instrument: "reed",
        scale: 1.16,
        volume: 0.62,
        pinned: true,
        cell: { col: 1, band: 1, flip: 0 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 1.04,
        volume: 0.6,
        pinned: true,
        cell: { col: 2, band: 1, flip: 0, ring: 2 },
      },
      {
        shape: "sphere",
        instrument: "choir",
        scale: 1.24,
        volume: 0.58,
        pinned: true,
        cell: { col: 3, band: 2, flip: 0, ring: 4 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.62,
        volume: 0.68,
        u: 0.6,
        v: 1.5,
        launch: { ring: 4.1, tube: 1.4 },
      },
      {
        shape: "sphere",
        instrument: "bell",
        scale: 0.58,
        volume: 0.68,
        u: 1.85,
        v: 1.45,
        launch: { ring: -3.9, tube: -1.3 },
      },
      {
        shape: "triangle",
        instrument: "string",
        scale: 0.82,
        volume: 0.66,
        u: 3.1,
        v: 1.6,
        launch: { ring: 3.3, tube: -1.1 },
      },
      {
        shape: "sphere",
        instrument: "kalimba",
        scale: 0.64,
        volume: 0.68,
        u: 4.35,
        v: 1.5,
        launch: { ring: -4.2, tube: 1.3 },
      },
      {
        shape: "box",
        instrument: "brass",
        scale: 0.92,
        volume: 0.62,
        u: 5.55,
        v: 1.45,
        launch: { ring: 2.8, tube: 0.9 },
      },
    ],
  },
  {
    id: "grand-torus-symphony",
    number: 20,
    name: "Grand Torus Symphony",
    tagline: "All 9 slots · Pillars, orchestra, standby #9 & Vortex 3D",
    description:
      "Every feature unlocked: all nine slots filled with three pinned Dm9 pillars, five counter-orbiting orchestral voices, a standby synth soloist (#9), △30 glass, and 360° vortex precession.",
    tier: "masterpieces",
    basePopularity: 89,
    tags: ["All 9 Slots", "3 Pinned", "Vortex 3D", "Standby #9"],
    detail: 30,
    merge: 2,
    spinLocked: true,
    gyro: false,
    pattern: "vortex",
    pose: { yaw: 0.58, pitch: 1.12, roll: 0.28, lift: 0, vy: 0.46, vp: 0.38 },
    zoomRatio: 0.84,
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
      {
        shape: "triangle",
        instrument: "string",
        scale: 1.06,
        volume: 0.66,
        u: 0.7,
        v: 1.5,
        launch: { ring: 3.4, tube: 1.0 },
      },
      {
        shape: "sphere",
        instrument: "harp",
        scale: 0.64,
        volume: 0.7,
        u: 1.9,
        v: 1.45,
        launch: { ring: -4.2, tube: -1.3 },
      },
      {
        shape: "box",
        instrument: "brass",
        scale: 1.0,
        volume: 0.6,
        u: 3.1,
        v: 1.6,
        launch: { ring: 2.9, tube: -0.9 },
      },
      {
        shape: "triangle",
        instrument: "mallet",
        scale: 0.76,
        volume: 0.68,
        u: 4.3,
        v: 1.5,
        launch: { ring: -3.7, tube: 1.2 },
      },
      {
        shape: "sphere",
        instrument: "glass",
        scale: 0.54,
        volume: 0.7,
        u: 5.4,
        v: 1.45,
        launch: { ring: 4.5, tube: 1.4 },
      },
      { shape: "triangle", instrument: "synth", scale: 0.94, volume: 0.76, on: false, u: 2.5, v: 1.55 },
    ],
  },
];

export const PRESET_IDS: ReadonlySet<string> = new Set(PRESETS.map((p) => p.id));

export function isBuiltinPresetId(id: string): boolean {
  return PRESET_IDS.has(id);
}

export type PresetPlayCounts = Record<string, number>;

export type GlobalPopularStats = {
  counts: PresetPlayCounts;
  totalPlays: number;
};

export type CustomPreset = TorusPreset & {
  custom: true;
  createdAt: number;
};

export type LiveSetupSnapshot = {
  detail: number;
  merge: MergeCount;
  spinLocked: boolean;
  gyro?: boolean;
  pattern: MotionPattern;
  pose: {
    yaw: number;
    pitch: number;
    roll: number;
    lift: number;
    vy: number;
    vp: number;
  };
  zoomRatio: number;
  spatial: SpatialMode;
  probes: Array<{
    shape: ShapeId;
    instrument: InstrumentId;
    scale: number;
    volume: number;
    on: boolean;
    pinned: boolean;
    u: number;
    v: number;
  }>;
};

const PATTERN_TAG_LABEL: Record<MotionPattern, string> = {
  steady: "Locked Spin",
  pendulum: "Pendulum",
  waltz: "Waltz 3/4",
  figure8: "Figure-8",
  "pulse-spin": "Pulse-Spin",
  vortex: "Vortex 3D",
};

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampZoomRatio(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.8, Math.max(0.4, value));
}

function clampSpinRate(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(SPIN_CAP, Math.max(-SPIN_CAP, value));
}

/** Snapshot the player's current torus setup into a reusable personal preset. */
export function buildCustomPreset(input: {
  name: string;
  description?: string;
  snapshot: LiveSetupSnapshot;
  createdAt?: number;
  id?: string;
}): CustomPreset {
  const cleanName = input.name.trim().slice(0, 36) || "My Setup";
  const detail = clampDetail(input.snapshot.detail);
  const merge = clampMerge(input.snapshot.merge);
  const gyro = input.snapshot.gyro === true;
  const probes: PresetProbe[] = input.snapshot.probes.slice(0, MAX_SHAPES).map((p) => ({
    shape: isShape(p.shape) ? p.shape : "sphere",
    instrument: isInstrument(p.instrument) ? p.instrument : "glass",
    scale: clampScale(p.scale),
    volume: clampVolume(p.volume),
    on: p.on !== false,
    pinned: p.pinned === true,
    u: wrap(num(p.u, Math.PI / 2)),
    v: wrap(num(p.v, Math.PI / 2)),
  }));
  const pinnedCount = probes.filter((p) => p.pinned).length;
  const distinctVoices = [...new Set(probes.map((p) => p.instrument))];
  const voiceSummary = distinctVoices
    .slice(0, 3)
    .map((v) => v[0]!.toUpperCase() + v.slice(1))
    .join(", ");
  const extraVoices = distinctVoices.length > 3 ? ` +${distinctVoices.length - 3}` : "";
  const tagline = `${probes.length} ${probes.length === 1 ? "voice" : "voices"} (${voiceSummary}${extraVoices}) · △${detail}`;
  const cleanDesc =
    input.description?.trim().slice(0, 120) ||
    `Saved personal setup with ${probes.length} ${probes.length === 1 ? "shape" : "shapes"}${pinnedCount > 0 ? ` (${pinnedCount} pinned)` : ""} on △${detail} glass.`;
  const tags: string[] = [`${probes.length} ${probes.length === 1 ? "Voice" : "Voices"}`];
  if (pinnedCount > 0) tags.push(`${pinnedCount} Pinned`);
  tags.push(`△${detail}`);
  if (merge === 2) tags.push("3rds");
  else if (merge === 3) tags.push("Triads");
  if (input.snapshot.spinLocked) {
    const moving = Math.hypot(input.snapshot.pose.vy, input.snapshot.pose.vp) > 0.04;
    if (input.snapshot.pattern !== "steady") tags.push(PATTERN_TAG_LABEL[input.snapshot.pattern]);
    else if (moving) tags.push("Locked Spin");
  }
  if (gyro) tags.push("Tilt On");
  if (input.snapshot.spatial === "inside") tags.push("3D Inside");

  const createdAt = input.createdAt ?? Date.now();
  const id =
    input.id ??
    `custom-${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    number: 0,
    name: cleanName,
    tagline,
    description: cleanDesc,
    tier: "foundations",
    basePopularity: 0,
    tags,
    detail,
    merge,
    spinLocked: input.snapshot.spinLocked === true,
    gyro,
    pattern: isMotionPattern(input.snapshot.pattern) ? input.snapshot.pattern : "steady",
    pose: {
      yaw: wrapPi(num(input.snapshot.pose.yaw, 0.3)),
      pitch: wrapPi(num(input.snapshot.pose.pitch, Math.PI / 2)),
      roll: wrapPi(num(input.snapshot.pose.roll, 0)),
      lift: Math.min(2.2, Math.max(-2.2, num(input.snapshot.pose.lift, 0))),
      vy: clampSpinRate(num(input.snapshot.pose.vy, 0)),
      vp: clampSpinRate(num(input.snapshot.pose.vp, 0)),
    },
    zoomRatio: clampZoomRatio(input.snapshot.zoomRatio),
    spatial: isSpatialMode(input.snapshot.spatial) ? input.snapshot.spatial : "wide",
    probes,
    custom: true,
    createdAt,
  };
}

function sanitizeCustomPreset(raw: unknown): CustomPreset | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id.startsWith("custom-")) return null;
  if (typeof r.name !== "string" || !r.name.trim()) return null;
  if (!Array.isArray(r.probes) || r.probes.length === 0) return null;
  const probes: LiveSetupSnapshot["probes"] = [];
  for (const item of r.probes.slice(0, MAX_SHAPES)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    if (!isShape(p.shape) || !isInstrument(p.instrument)) continue;
    probes.push({
      shape: p.shape,
      instrument: p.instrument,
      scale: clampScale(num(p.scale, 1)),
      volume: clampVolume(num(p.volume, 0.8)),
      on: p.on !== false,
      pinned: p.pinned === true,
      u: wrap(num(p.u, Math.PI / 2)),
      v: wrap(num(p.v, Math.PI / 2)),
    });
  }
  if (probes.length === 0) return null;
  const poseRaw = (r.pose && typeof r.pose === "object" ? r.pose : {}) as Record<string, unknown>;
  return buildCustomPreset({
    id: r.id,
    name: r.name,
    description: typeof r.description === "string" ? r.description : undefined,
    createdAt: num(r.createdAt, Date.now()),
    snapshot: {
      detail: clampDetail(num(r.detail, 6)),
      merge: clampMerge(num(r.merge, 1)),
      spinLocked: r.spinLocked === true,
      gyro: r.gyro === true,
      pattern: isMotionPattern(r.pattern) ? r.pattern : "steady",
      pose: {
        yaw: num(poseRaw.yaw, 0.3),
        pitch: num(poseRaw.pitch, Math.PI / 2),
        roll: num(poseRaw.roll, 0),
        lift: num(poseRaw.lift, 0),
        vy: num(poseRaw.vy, 0),
        vp: num(poseRaw.vp, 0),
      },
      zoomRatio: num(r.zoomRatio, 1),
      spatial: isSpatialMode(r.spatial) ? r.spatial : "wide",
      probes,
    },
  });
}

export function loadCustomPresets(storage?: Pick<Storage, "getItem"> | null): CustomPreset[] {
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
    const raw = store?.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: CustomPreset[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const clean = sanitizeCustomPreset(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        out.push(clean);
        if (out.length >= MAX_CUSTOM_PRESETS) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomPreset(
  preset: CustomPreset,
  existing: CustomPreset[],
  storage?: Pick<Storage, "setItem"> | null,
): CustomPreset[] {
  const next = [preset, ...existing.filter((p) => p.id !== preset.id)].slice(0, MAX_CUSTOM_PRESETS);
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
    store?.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}

export function deleteCustomPreset(
  id: string,
  existing: CustomPreset[],
  storage?: Pick<Storage, "setItem"> | null,
): CustomPreset[] {
  const next = existing.filter((p) => p.id !== id);
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
    store?.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}

export function parsePopularResponse(raw: unknown): GlobalPopularStats | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { counts?: unknown; totalPlays?: unknown };
  if (!obj.counts || typeof obj.counts !== "object") return null;
  const counts: PresetPlayCounts = {};
  let totalPlays = 0;
  for (const [k, v] of Object.entries(obj.counts as Record<string, unknown>)) {
    if (PRESET_IDS.has(k) && typeof v === "number" && Number.isFinite(v) && v > 0) {
      const clean = Math.floor(v);
      counts[k] = clean;
      totalPlays += clean;
    }
  }
  return {
    counts,
    totalPlays: typeof obj.totalPlays === "number" && Number.isFinite(obj.totalPlays)
      ? Math.max(totalPlays, Math.floor(obj.totalPlays))
      : totalPlays,
  };
}

export function displayPlayCount(
  id: string,
  globalCounts: PresetPlayCounts = {},
  localCounts: PresetPlayCounts = {},
): number {
  return Math.max(globalCounts[id] ?? 0, localCounts[id] ?? 0);
}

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
 * Rank built-in presets by popularity: curated flagship baseline plus global
 * community plays (from the Cloudflare Worker when synced) and local play history.
 */
export function rankedPopularPresets(
  localCounts: PresetPlayCounts = {},
  limit?: number,
  globalCounts: PresetPlayCounts = {},
): TorusPreset[] {
  const hasGlobal = Object.keys(globalCounts).length > 0;
  const score = (p: TorusPreset) => {
    const g = globalCounts[p.id] ?? 0;
    const l = localCounts[p.id] ?? 0;
    return hasGlobal ? p.basePopularity + g * 6 + l * 4 : p.basePopularity + l * 12;
  };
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

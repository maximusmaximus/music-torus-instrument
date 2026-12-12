import { clampEq, DEFAULT_EQ, eqEquals, isSpatialMode, SPATIAL_MODES, type EqSettings, type SpatialMode } from "./audio.ts";
import { isMotionPattern, MOTION_PATTERNS, SPIN_CAP, wrap, wrapPi, type MotionPattern } from "./motion.ts";
import { clampA4Hz, clampDetail, clampMerge, DEFAULT_A4_HZ, type MergeCount } from "./theory.ts";
import {
  clampScale,
  clampVolume,
  INSTRUMENTS,
  isInstrument,
  isShape,
  MAX_SHAPES,
  SHAPES,
  type InstrumentId,
  type ShapeId,
} from "./types.ts";

export type ShareableProbe = {
  shape: ShapeId;
  instrument: InstrumentId;
  scale: number;
  volume: number;
  on: boolean;
  pinned: boolean;
  u: number;
  v: number;
};

export type ShareableSetup = {
  presetId?: string | null;
  detail: number;
  merge: MergeCount;
  spinLocked: boolean;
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
  zoomRatio: number;
  spatial: SpatialMode;
  a4Hz: number;
  eq: EqSettings;
  probes: ShareableProbe[];
};

const MAX_ENCODED_LEN = 4096;

function roundN(n: number, digits: number): number {
  const m = 10 ** digits;
  return Math.round(n * m) / m;
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function clampZoom(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return roundN(Math.min(1.8, Math.max(0.4, v)), 2);
}

function clampSpin(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return roundN(Math.min(SPIN_CAP, Math.max(-SPIN_CAP, v)), 3);
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(token: string): string | null {
  if (!token || token.length > MAX_ENCODED_LEN || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((token.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Encode a complete torus instrument setup (shapes, pins, grid, pose, zoom, spatial, A4 tuning, 3-band EQ) into a compact URL-safe token. */
export function encodeSetupState(setup: ShareableSetup): string {
  const eq = clampEq(setup.eq);
  const patIdx = Math.max(0, MOTION_PATTERNS.indexOf(setup.pattern));
  const spIdx = Math.max(0, SPATIAL_MODES.indexOf(setup.spatial));
  const payload: Record<string, unknown> = {
    v: 1,
    d: clampDetail(setup.detail),
    m: clampMerge(setup.merge),
    l: setup.spinLocked ? 1 : 0,
    g: setup.gyro ? 1 : 0,
    k: patIdx,
    sp: spIdx,
    z: clampZoom(setup.zoomRatio),
    a: clampA4Hz(setup.a4Hz),
    eq: [
      eq.enabled ? 1 : 0,
      roundN(eq.lowGain, 1),
      Math.round(eq.lowFreq),
      roundN(eq.midGain, 1),
      Math.round(eq.midFreq),
      roundN(eq.midQ, 2),
      roundN(eq.highGain, 1),
      Math.round(eq.highFreq),
    ],
    o: [
      roundN(wrapPi(num(setup.pose.yaw, 0.3)), 3),
      roundN(wrapPi(num(setup.pose.pitch, Math.PI / 2)), 3),
      roundN(wrapPi(num(setup.pose.roll, 0)), 3),
      roundN(Math.min(2.2, Math.max(-2.2, num(setup.pose.lift, 0))), 3),
      clampSpin(num(setup.pose.vy, 0)),
      clampSpin(num(setup.pose.vp, 0)),
    ],
    n: setup.probes.slice(0, MAX_SHAPES).map((p) => [
      Math.max(0, SHAPES.indexOf(p.shape)),
      Math.max(0, INSTRUMENTS.indexOf(p.instrument)),
      roundN(clampScale(p.scale), 2),
      roundN(clampVolume(p.volume), 2),
      p.on ? 1 : 0,
      p.pinned ? 1 : 0,
      roundN(wrap(num(p.u, Math.PI / 2)), 3),
      roundN(wrap(num(p.v, Math.PI / 2)), 3),
    ]),
  };
  if (setup.presetId && /^[a-z0-9-]{2,48}$/.test(setup.presetId)) {
    payload.p = setup.presetId;
  }
  return toBase64Url(JSON.stringify(payload));
}

/** Decode and strictly sanitize a compact URL-safe setup token. Returns null on corrupt or unknown payloads. */
export function decodeSetupState(token: string): ShareableSetup | null {
  const json = fromBase64Url(token.trim());
  if (!json) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;

  const patRaw = typeof r.k === "number" ? MOTION_PATTERNS[Math.trunc(r.k)] : r.k;
  const pattern: MotionPattern = isMotionPattern(patRaw) ? patRaw : "steady";
  const spRaw = typeof r.sp === "number" ? SPATIAL_MODES[Math.trunc(r.sp)] : r.sp;
  const spatial: SpatialMode = isSpatialMode(spRaw) ? spRaw : "wide";

  const eqArr = Array.isArray(r.eq) ? r.eq : null;
  const eq: EqSettings = eqArr
    ? clampEq({
        enabled: eqArr[0] !== 0 && eqArr[0] !== false,
        lowGain: num(eqArr[1], DEFAULT_EQ.lowGain),
        lowFreq: num(eqArr[2], DEFAULT_EQ.lowFreq),
        midGain: num(eqArr[3], DEFAULT_EQ.midGain),
        midFreq: num(eqArr[4], DEFAULT_EQ.midFreq),
        midQ: num(eqArr[5], DEFAULT_EQ.midQ),
        highGain: num(eqArr[6], DEFAULT_EQ.highGain),
        highFreq: num(eqArr[7], DEFAULT_EQ.highFreq),
      })
    : { ...DEFAULT_EQ };

  const poseArr = Array.isArray(r.o) ? r.o : [];
  const pose = {
    yaw: wrapPi(num(poseArr[0], 0.3)),
    pitch: wrapPi(num(poseArr[1], Math.PI / 2)),
    roll: wrapPi(num(poseArr[2], 0)),
    lift: Math.min(2.2, Math.max(-2.2, num(poseArr[3], 0))),
    vy: clampSpin(num(poseArr[4], 0)),
    vp: clampSpin(num(poseArr[5], 0)),
  };

  const probesRaw = Array.isArray(r.n) ? r.n : [];
  const probes: ShareableProbe[] = [];
  for (const entry of probesRaw.slice(0, MAX_SHAPES)) {
    if (!Array.isArray(entry) || entry.length < 8) continue;
    const sh = typeof entry[0] === "number" ? SHAPES[Math.trunc(entry[0])] : entry[0];
    const inst = typeof entry[1] === "number" ? INSTRUMENTS[Math.trunc(entry[1])] : entry[1];
    if (!isShape(sh) || !isInstrument(inst)) continue;
    probes.push({
      shape: sh,
      instrument: inst,
      scale: clampScale(num(entry[2], 1)),
      volume: clampVolume(num(entry[3], 0.8)),
      on: entry[4] !== 0 && entry[4] !== false,
      pinned: entry[5] === 1 || entry[5] === true,
      u: wrap(num(entry[6], Math.PI / 2)),
      v: wrap(num(entry[7], Math.PI / 2)),
    });
  }

  const presetId = typeof r.p === "string" && /^[a-z0-9-]{2,48}$/.test(r.p) ? r.p : null;

  return {
    presetId,
    detail: clampDetail(num(r.d, 6)),
    merge: clampMerge(num(r.m, 1)),
    spinLocked: r.l === 1 || r.l === true,
    gyro: r.g === 1 || r.g === true,
    pattern,
    pose,
    zoomRatio: clampZoom(num(r.z, 1)),
    spatial,
    a4Hz: clampA4Hz(num(r.a, DEFAULT_A4_HZ)),
    eq,
    probes,
  };
}

/** True when a setup differs from a clean empty default stage (so it warrants a live ?s= link). */
export function hasShareableState(setup: ShareableSetup): boolean {
  if (setup.probes.length > 0) return true;
  if (Math.abs(setup.a4Hz - DEFAULT_A4_HZ) >= 0.05) return true;
  if (!eqEquals(clampEq(setup.eq), DEFAULT_EQ)) return true;
  if (setup.detail !== 6 || setup.merge !== 1 || setup.spinLocked) return true;
  return false;
}

/**
 * Build a clean shareable URL for the current preset slug or full customized setup.
 * Always strips `control`/`listen` pairing params when `stripPairing` is true (default for copied links).
 */
export function buildShareUrl(
  baseHref: string,
  opts: {
    presetId?: string | null;
    setup?: ShareableSetup | null;
    customModified?: boolean;
    stripPairing?: boolean;
  },
): string {
  let url: URL;
  try {
    url = new URL(baseHref);
  } catch {
    url = new URL("https://maximusmaximus.github.io/music-torus-instrument/");
  }
  url.hash = "";
  url.searchParams.delete("preset");
  url.searchParams.delete("s");
  if (opts.stripPairing !== false) {
    url.searchParams.delete("control");
    url.searchParams.delete("listen");
  }
  const slug = opts.presetId && /^[a-z0-9-]{2,48}$/.test(opts.presetId) ? opts.presetId : null;
  if (slug && !opts.customModified) {
    url.searchParams.set("preset", slug);
    return url.toString();
  }
  if (opts.setup && (opts.customModified || !slug) && (slug || hasShareableState(opts.setup))) {
    if (slug) url.searchParams.set("preset", slug);
    url.searchParams.set("s", encodeSetupState({ ...opts.setup, presetId: slug }));
    return url.toString();
  }
  if (slug) url.searchParams.set("preset", slug);
  return url.toString();
}

/** Extract either a full shared setup (`?s=...`) or built-in preset slug (`?preset=...`) from URL search/hash. */
export function parseShareFromLocation(
  search: string,
  hash = "",
): { presetId: string | null; setup: ShareableSetup | null } {
  const params = new URLSearchParams(search);
  let presetRaw = params.get("preset")?.trim().toLowerCase() ?? "";
  let stateRaw = params.get("s")?.trim() ?? "";
  if (!presetRaw && !stateRaw && hash) {
    const cleanHash = hash.replace(/^#/, "");
    const hashParams = new URLSearchParams(cleanHash);
    presetRaw = hashParams.get("preset")?.trim().toLowerCase() ?? "";
    stateRaw = hashParams.get("s")?.trim() ?? "";
  }
  const slug = /^[a-z0-9-]{2,48}$/.test(presetRaw) ? presetRaw : null;
  const setup = stateRaw ? decodeSetupState(stateRaw) : null;
  if (setup) {
    return { presetId: setup.presetId ?? slug, setup };
  }
  return { presetId: slug, setup: null };
}

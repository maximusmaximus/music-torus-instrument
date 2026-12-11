import { midiToHz } from "./theory.ts";
import type { InstrumentId } from "./types.ts";

export const SPATIAL_MODES = ["wide", "inside", "off"] as const;

export type SpatialMode = (typeof SPATIAL_MODES)[number];

export function isSpatialMode(value: unknown): value is SpatialMode {
  return typeof value === "string" && (SPATIAL_MODES as readonly string[]).includes(value);
}

export type Vec3Point = { x: number; y: number; z: number };

type Layer = {
  bus: GainNode;
  groups: OscillatorNode[][];
  octave: number;
};

type Voice = {
  gain: GainNode;
  panner: PannerNode;
  wetSend: GainNode;
  filter: BiquadFilterNode;
  layer: Layer | null;
  chord: string;
  level: number;
  instrument: InstrumentId;
  holdKey: string;
  holdAt: number;
};

type VoiceProfile = {
  partials: number[];
  gain: number;
  octave?: number;
  detuneCents?: number;
  cutoffScale?: number;
  resonance?: number;
  attack?: number;
};

const VOICE_PROFILES: Record<InstrumentId, VoiceProfile> = {
  glass: {
    partials: [0, 1, 0.16, 0.06, 0.025, 0.01],
    gain: 0.1,
    cutoffScale: 1,
    resonance: 0.55,
    attack: 0.045,
  },
  mallet: {
    partials: [0, 1, 0.2, 0.58, 0.16, 0.07, 0.03],
    gain: 0.12,
    cutoffScale: 0.85,
    resonance: 0.65,
    attack: 0.022,
  },
  air: {
    partials: [0, 1, 0.48, 0.14, 0.05, 0.015],
    gain: 0.1,
    cutoffScale: 0.48,
    resonance: 0.5,
    attack: 0.085,
  },
  bell: {
    partials: [0, 1, 0.55, 0.18, 0.42, 0.1, 0.06, 0.28, 0.04],
    gain: 0.11,
    cutoffScale: 1,
    resonance: 0.75,
    attack: 0.026,
  },
  string: {
    partials: [0, 1, 0.5, 0.28, 0.16, 0.08, 0.04],
    gain: 0.1,
    detuneCents: 6,
    cutoffScale: 0.78,
    resonance: 0.7,
    attack: 0.065,
  },
  organ: {
    partials: [0, 1, 0.82, 0.62, 0.52, 0.08, 0.34, 0.04, 0.26],
    gain: 0.095,
    cutoffScale: 0.88,
    resonance: 0.5,
    attack: 0.032,
  },
  synth: {
    partials: [0, 1, 0.68, 0.46, 0.34, 0.25, 0.19, 0.14, 0.1, 0.07],
    gain: 0.09,
    detuneCents: 9,
    cutoffScale: 0.7,
    resonance: 1.35,
    attack: 0.04,
  },
  bass: {
    partials: [0, 1, 0.62, 0.28, 0.12, 0.05],
    gain: 0.135,
    octave: 0.5,
    cutoffScale: 0.28,
    resonance: 0.9,
    attack: 0.035,
  },
  harp: {
    partials: [0, 1, 0.42, 0.31, 0.22, 0.18, 0.11, 0.06],
    gain: 0.105,
    detuneCents: 3.5,
    cutoffScale: 0.92,
    resonance: 0.6,
    attack: 0.02,
  },
  brass: {
    partials: [0, 0.72, 1, 0.78, 0.56, 0.36, 0.22, 0.12, 0.06],
    gain: 0.095,
    detuneCents: 4.5,
    cutoffScale: 0.62,
    resonance: 1.65,
    attack: 0.055,
  },
  reed: {
    partials: [0, 1, 0.09, 0.72, 0.07, 0.46, 0.05, 0.24, 0.03, 0.12],
    gain: 0.105,
    cutoffScale: 0.56,
    resonance: 1.05,
    attack: 0.042,
  },
  choir: {
    partials: [0, 1, 0.58, 0.38, 0.14, 0.26, 0.09, 0.04],
    gain: 0.105,
    detuneCents: 11,
    cutoffScale: 0.52,
    resonance: 1.5,
    attack: 0.1,
  },
  kalimba: {
    partials: [0, 1, 0.08, 0.12, 0.05, 0.04, 0.38, 0.06, 0.02],
    gain: 0.115,
    cutoffScale: 0.96,
    resonance: 0.85,
    attack: 0.018,
  },
  pad: {
    partials: [0, 1, 0.64, 0.22, 0.44, 0.08, 0.18, 0.05],
    gain: 0.095,
    detuneCents: 13,
    cutoffScale: 0.46,
    resonance: 0.75,
    attack: 0.12,
  },
  pulse: {
    partials: [0, 1, 0.04, 0.36, 0.03, 0.22, 0.02, 0.16, 0.02, 0.11, 0.01, 0.08],
    gain: 0.09,
    cutoffScale: 0.76,
    resonance: 1.15,
    attack: 0.02,
  },
};

/** Wait this long before a new triangle replaces the note, so an edge does not click. */
const NOTE_HOLD = 0.09;

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

export type AudioStaging = {
  layerDrive: number;
  voiceScale: number;
  masterGain: number;
  ceilingGain: number;
  reverbReturn: number;
  highpassHz: number;
  presenceDb: number;
  panningModel: PanningModelType;
  refDistance: number;
  rolloffFactor: number;
};

/**
 * Identify compact handheld phone speakers while keeping touchscreen laptops,
 * external desktop monitors, and wide tablets on full-range desktop HRTF audio.
 */
export function isCompactSpeakerDevice(input: {
  coarse: boolean;
  maxTouchPoints: number;
  width: number;
  height: number;
}): boolean {
  const short = Math.min(input.width, input.height);
  const long = Math.max(input.width, input.height);
  if (input.coarse) return short <= 600;
  return input.maxTouchPoints > 0 && short <= 500 && long <= 960;
}

/**
 * Balanced gain and speaker EQ profile. Compact phones stay loud and dry with
 * phone-speaker EQ in "off" mode, and switch to full-range binaural HRTF earbud
 * tuning (28 Hz low-end, flat mids, full glass-hall return) in "wide" / "inside".
 */
export function audioStagingFor(
  mobile: boolean,
  spatialMode: SpatialMode = mobile ? "off" : "wide",
): AudioStaging {
  if (mobile && spatialMode === "off") {
    return {
      layerDrive: 3.4,
      voiceScale: 0.95,
      masterGain: 0.92,
      ceilingGain: 0.82,
      reverbReturn: 0,
      highpassHz: 95,
      presenceDb: 3.2,
      panningModel: "equalpower",
      refDistance: 3.2,
      rolloffFactor: 0,
    };
  }
  if (mobile) {
    return {
      layerDrive: 3.4,
      voiceScale: 0.56,
      masterGain: 0.78,
      ceilingGain: 0.82,
      reverbReturn: 0.42,
      highpassHz: 28,
      presenceDb: 0,
      panningModel: "HRTF",
      refDistance: 3.2,
      rolloffFactor: 0.52,
    };
  }
  return {
    layerDrive: 3.4,
    voiceScale: 0.46,
    masterGain: 0.72,
    ceilingGain: 0.82,
    reverbReturn: spatialMode === "off" ? 0 : 0.42,
    highpassHz: 28,
    presenceDb: 0,
    panningModel: spatialMode === "off" ? "equalpower" : "HRTF",
    refDistance: 3.2,
    rolloffFactor: 0.52,
  };
}

/** Map viewport camera distance (relative to fit framing) into listener coordinates for each spatial mode. */
export function listenerForZoom(
  cameraDist: number,
  fitDist: number,
  mode: SpatialMode,
): { pos: Vec3Point; forward: Vec3Point; refDistance: number; rolloffFactor: number } {
  const safeFit = Math.max(4, Number.isFinite(fitDist) ? fitDist : 12);
  const norm = clamp((Number.isFinite(cameraDist) ? cameraDist : safeFit) / safeFit, 0.15, 2.2);
  if (mode === "off") {
    return {
      pos: { x: 0, y: 0, z: 4 },
      forward: { x: 0, y: 0, z: -1 },
      refDistance: 3.2,
      rolloffFactor: 0,
    };
  }
  if (mode === "inside") {
    const z = clamp((norm - 1) * 0.45, -0.35, 0.55);
    return {
      pos: { x: 0, y: 0, z },
      forward: { x: 0, y: 0, z: -1 },
      refDistance: 2.8,
      rolloffFactor: 0.42,
    };
  }
  const z = clamp(0.65 + norm * 2.55, 0.85, 5.4);
  const y = z * 0.12;
  const len = Math.hypot(y, z) || 1;
  return {
    pos: { x: 0, y, z },
    forward: { x: 0, y: -y / len, z: -z / len },
    refDistance: 3.2,
    rolloffFactor: 0.52,
  };
}

/** Project a torus probe's 3D world position onto a widened soundfield with safe minimum ear distance. */
export function mapSpatialVoice(
  world: Vec3Point,
  listener: Vec3Point,
  mode: SpatialMode,
): { pos: Vec3Point; dist: number; wetSend: number; brightnessScale: number } {
  if (mode === "off") {
    return {
      pos: { x: 0, y: 0, z: 0.8 },
      dist: 3.2,
      wetSend: 0,
      brightnessScale: 1,
    };
  }
  const xScale = mode === "inside" ? 1.25 : 1.65;
  const yScale = 1.25;
  const zScale = mode === "inside" ? 1.35 : 1.15;
  const minDist = mode === "inside" ? 1.4 : 1.45;
  let dx = world.x * xScale - listener.x;
  let dy = world.y * yScale - listener.y;
  let dz = world.z * zScale - listener.z;
  let dist = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(dist) || dist < 1e-4) {
    dx = 0;
    dy = 0;
    dz = -minDist;
    dist = minDist;
  } else if (dist < minDist) {
    const push = minDist / dist;
    dx *= push;
    dy *= push;
    dz *= push;
    dist = minDist;
  }
  if (mode === "inside") {
    const depthT = clamp((dist - minDist) / 4.2, 0, 1);
    const behindT = clamp(dz / 3.2, 0, 1);
    return {
      pos: { x: listener.x + dx, y: listener.y + dy, z: listener.z + dz },
      dist,
      wetSend: 0.22 + depthT * 0.34,
      brightnessScale: clamp(1 - behindT * 0.32, 0.58, 1),
    };
  }
  const depthT = clamp((dist - minDist) / 5.5, 0, 1);
  return {
    pos: { x: listener.x + dx, y: listener.y + dy, z: listener.z + dz },
    dist,
    wetSend: 0.15 + depthT * 0.36,
    brightnessScale: clamp(3.6 / Math.max(minDist, dist), 0.38, 1),
  };
}

function detectCompactSpeaker(): boolean {
  if (typeof window === "undefined") return false;
  return isCompactSpeakerDevice({
    coarse: typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    width: window.innerWidth,
    height: window.innerHeight,
  });
}

/**
 * Ask browsers exposing the Audio Session API (Safari 16.4+ / iOS) to route Web Audio
 * as full-volume media playback through the main loudspeaker even if Silent mode is on.
 */
function configurePlaybackSession(): void {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (!nav.audioSession) return;
  try {
    nav.audioSession.type = "playback";
  } catch {
    /* unsupported or restricted audio session mode */
  }
}

/** Deterministic decorrelated stereo glass-hall impulse response (RMS-normalized across sample rates). */
function createGlassHallImpulse(ctx: BaseAudioContext, seconds = 1.85): AudioBuffer | null {
  try {
    const rate = Math.max(8000, ctx.sampleRate || 48000);
    const length = Math.max(1, Math.floor(rate * seconds));
    const buffer = ctx.createBuffer(2, length, rate);
    const fadeIn = Math.max(1, Math.floor(rate * 0.012));
    const earlyL = [0.011, 0.019, 0.029, 0.041, 0.057, 0.074, 0.098];
    const earlyR = [0.013, 0.023, 0.031, 0.047, 0.061, 0.083, 0.107];
    const dampCoeff = Math.exp((-2 * Math.PI * 3600) / rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let seed = ch === 0 ? 0x1a2b3c4d : 0x5e6f7789;
      let lp = 0;
      let sumSq = 0;
      for (let i = 0; i < length; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const white = ((seed >>> 0) / 0xffffffff) * 2 - 1;
        const t = i / length;
        const env = Math.pow(1 - t, 3.1) * (i < fadeIn ? i / fadeIn : 1);
        lp = lp * dampCoeff + white * (1 - dampCoeff);
        const sample = lp * env;
        data[i] = sample;
        sumSq += sample * sample;
      }
      const taps = ch === 0 ? earlyL : earlyR;
      for (let k = 0; k < taps.length; k++) {
        const idx = Math.floor((taps[k] ?? 0.02) * rate);
        if (idx >= 0 && idx < length) {
          const sign = (k + ch) % 2 === 0 ? 1 : -1;
          const amp = sign * (0.42 * Math.pow(0.76, k));
          data[idx] = (data[idx] ?? 0) + amp;
          sumSq += amp * amp;
        }
      }
      const norm = sumSq > 1e-8 ? 0.52 / Math.sqrt(sumSq) : 0;
      for (let i = 0; i < length; i++) {
        data[i] = (data[i] ?? 0) * norm;
      }
    }
    return buffer;
  } catch {
    return null;
  }
}

/**
 * Spatial voices at the highest rate the browser will grant.
 * 96 kHz is requested first on desktop viewports so the partials stay above
 * the musical band; 48 kHz is the fallback. Each voice feeds a 3D PannerNode
 * (binaural HRTF on desktop) plus a depth-coupled glass-hall stereo reverb send
 * ahead of a glue compressor, limiter, and DAC ceiling trim. A paired phone
 * controller is silenced so the desktop stage remains the sound.
 */
export class SpatialEngine {
  ctx: AudioContext | null = null;
  sampleRate = 0;
  private voices: Voice[] = [];
  private master: GainNode | null = null;
  private sceneGain: GainNode | null = null;
  private dcFilter: BiquadFilterNode | null = null;
  private presenceFilter: BiquadFilterNode | null = null;
  private reverbIn: GainNode | null = null;
  private reverbReturn: GainNode | null = null;
  private previewState: { layer: Layer; filter: BiquadFilterNode; wet: GainNode | null; timer: number } | null = null;
  private presetFadeSeq = 0;
  private presetFadeTimer: number | null = null;
  private pendingFadeInSec: number | null = null;
  private waves = new Map<InstrumentId, PeriodicWave>();
  private volumes: number[] = [0.8, 0.8, 0.8];
  private hd = true;
  private mobile = false;
  private spatialMode: SpatialMode = "wide";
  private cameraDist = 12;
  private fitDist = 12;
  private listenerPos: Vec3Point = { x: 0, y: 0.38, z: 3.2 };
  private silenced = false;
  private muted = false;

  isRunning(): boolean {
    return this.ctx?.state === "running";
  }

  getSpatialMode(): SpatialMode {
    return this.spatialMode;
  }

  setSpatialMode(mode: SpatialMode): void {
    if (!isSpatialMode(mode)) return;
    this.spatialMode = mode;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      const staging = audioStagingFor(this.mobile, mode);
      if (this.reverbReturn) {
        this.reverbReturn.gain.setTargetAtTime(staging.reverbReturn, now, 0.06);
      }
      if (this.dcFilter) {
        this.dcFilter.frequency.setTargetAtTime(staging.highpassHz, now, 0.06);
      }
      if (this.presenceFilter) {
        this.presenceFilter.gain.setTargetAtTime(staging.presenceDb, now, 0.06);
      }
      this.rampMaster(0.08);
    }
    this.applyPanningModels();
    this.updateListener(true);
  }

  setListenerDistance(cameraDist: number, fitDist = this.fitDist): void {
    if (Number.isFinite(cameraDist) && cameraDist > 0) this.cameraDist = cameraDist;
    if (Number.isFinite(fitDist) && fitDist > 0) this.fitDist = fitDist;
    this.updateListener(false);
  }

  private panningModelForActiveMode(): PanningModelType {
    return audioStagingFor(this.mobile, this.spatialMode).panningModel;
  }

  private applyPanningModels(): void {
    const model = this.panningModelForActiveMode();
    const { refDistance, rolloffFactor } = listenerForZoom(this.cameraDist, this.fitDist, this.spatialMode);
    for (const voice of this.voices) {
      if (voice.panner.panningModel !== model) {
        try {
          voice.panner.panningModel = model;
        } catch {
          /* keep existing model if browser rejects live switch */
        }
      }
      voice.panner.refDistance = refDistance;
      voice.panner.rolloffFactor = rolloffFactor;
      if (this.spatialMode === "off" && this.ctx) {
        voice.wetSend.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      }
    }
  }

  private updateListener(immediate: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const target = listenerForZoom(this.cameraDist, this.fitDist, this.spatialMode);
    const pull = immediate ? 1 : 0.25;
    this.listenerPos.x += (target.pos.x - this.listenerPos.x) * pull;
    this.listenerPos.y += (target.pos.y - this.listenerPos.y) * pull;
    this.listenerPos.z += (target.pos.z - this.listenerPos.z) * pull;
    const listener = ctx.listener;
    if (listener.positionX) {
      listener.positionX.value = this.listenerPos.x;
      listener.positionY.value = this.listenerPos.y;
      listener.positionZ.value = this.listenerPos.z;
      listener.forwardX.value = target.forward.x;
      listener.forwardY.value = target.forward.y;
      listener.forwardZ.value = target.forward.z;
      listener.upX.value = 0;
      listener.upY.value = 1;
      listener.upZ.value = 0;
    } else if (typeof listener.setPosition === "function") {
      listener.setPosition(this.listenerPos.x, this.listenerPos.y, this.listenerPos.z);
      listener.setOrientation(target.forward.x, target.forward.y, target.forward.z, 0, 1, 0);
    }
    for (const voice of this.voices) {
      voice.panner.refDistance = target.refDistance;
      voice.panner.rolloffFactor = target.rolloffFactor;
    }
  }

  async unlock(): Promise<void> {
    if (typeof window === "undefined") return;
    configurePlaybackSession();
    if (!this.ctx) {
      this.mobile = detectCompactSpeaker();
      const staging = audioStagingFor(this.mobile, this.spatialMode);
      const ctx = this.openContext(this.mobile);
      if (!ctx) return;
      this.ctx = ctx;
      this.sampleRate = ctx.sampleRate;

      const master = ctx.createGain();
      master.gain.value = this.masterLevel();

      const reverbIn = ctx.createGain();
      const reverbReturn = ctx.createGain();
      reverbReturn.gain.value = staging.reverbReturn;
      const impulse = typeof ctx.createConvolver === "function" ? createGlassHallImpulse(ctx) : null;
      if (impulse) {
        const convolver = ctx.createConvolver();
        convolver.normalize = false;
        convolver.buffer = impulse;
        const reverbTone = ctx.createBiquadFilter();
        reverbTone.type = "lowpass";
        reverbTone.frequency.value = 5800;
        reverbTone.Q.value = 0.5;
        reverbIn.connect(convolver);
        convolver.connect(reverbTone);
        reverbTone.connect(reverbReturn);
        reverbReturn.connect(master);
      }
      this.reverbIn = reverbIn;
      this.reverbReturn = reverbReturn;

      const dc = ctx.createBiquadFilter();
      dc.type = "highpass";
      dc.frequency.value = staging.highpassHz;
      dc.Q.value = 0.7;
      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 1750;
      presence.Q.value = 0.85;
      presence.gain.value = staging.presenceDb;
      this.dcFilter = dc;
      this.presenceFilter = presence;
      const glue = ctx.createDynamicsCompressor();
      glue.threshold.value = -14;
      glue.knee.value = 12;
      glue.ratio.value = 3;
      glue.attack.value = 0.015;
      glue.release.value = 0.22;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -5;
      limiter.knee.value = 4;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.14;
      const ceiling = ctx.createGain();
      ceiling.gain.value = staging.ceilingGain;
      const sceneGain = ctx.createGain();
      sceneGain.gain.value = this.pendingFadeInSec ? 0.0001 : 1;
      master.connect(sceneGain);
      sceneGain.connect(dc);
      dc.connect(presence);
      presence.connect(glue);
      glue.connect(limiter);
      limiter.connect(ceiling);
      ceiling.connect(ctx.destination);
      this.master = master;
      this.sceneGain = sceneGain;
      if (this.pendingFadeInSec) {
        const inSec = this.pendingFadeInSec;
        this.pendingFadeInSec = null;
        const now = ctx.currentTime;
        sceneGain.gain.setValueAtTime(0.0001, now);
        sceneGain.gain.setTargetAtTime(1, now + 0.035, Math.max(0.08, inSec / 3));
      }

      this.updateListener(true);
      this.voices = [0, 1, 2].map(() => this.makeVoice(ctx, master));
    }
    const state = this.ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      try {
        await this.ctx.resume();
      } catch {
        /* wait for the next direct user gesture */
      }
    }
  }

  private masterLevel(): number {
    return this.silenced || this.muted ? 0 : audioStagingFor(this.mobile, this.spatialMode).masterGain;
  }

  private rampMaster(seconds: number): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.setTargetAtTime(this.masterLevel(), now, seconds);
  }

  private openContext(mobile: boolean): AudioContext | null {
    const webkit = (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
    const Ctor = window.AudioContext ?? webkit;
    if (!Ctor) return null;
    const rates = mobile ? [48000] : [96000, 48000];
    for (const rate of rates) {
      try {
        return new Ctor({ sampleRate: rate, latencyHint: "interactive" });
      } catch {
        /* this rate was refused */
      }
    }
    try {
      return new Ctor({ latencyHint: "interactive" });
    } catch {
      return null;
    }
  }

  private makeVoice(ctx: AudioContext, master: GainNode): Voice {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = this.brightness();
    filter.Q.value = 0.55;
    const { refDistance, rolloffFactor } = listenerForZoom(this.cameraDist, this.fitDist, this.spatialMode);
    const panner = ctx.createPanner();
    panner.panningModel = this.panningModelForActiveMode();
    panner.distanceModel = "inverse";
    panner.refDistance = refDistance;
    panner.maxDistance = 48;
    panner.rolloffFactor = rolloffFactor;
    const initial = mapSpatialVoice({ x: 0, y: 0, z: 0 }, this.listenerPos, this.spatialMode);
    if (panner.positionX) {
      panner.positionX.value = initial.pos.x;
      panner.positionY.value = initial.pos.y;
      panner.positionZ.value = initial.pos.z;
    }
    const wetSend = ctx.createGain();
    wetSend.gain.value = initial.wetSend;
    gain.connect(filter);
    filter.connect(panner);
    panner.connect(master);
    if (this.reverbIn) {
      filter.connect(wetSend);
      wetSend.connect(this.reverbIn);
    }
    return { gain, panner, wetSend, filter, layer: null, chord: "", level: -1, instrument: "glass", holdKey: "", holdAt: 0 };
  }

  private ensureVoices(count: number): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    while (this.voices.length < count) this.voices.push(this.makeVoice(ctx, master));
    while (this.voices.length > count) {
      const voice = this.voices.pop();
      if (voice) this.stopOscs(voice, ctx.currentTime);
    }
  }

  private waveFor(id: InstrumentId): PeriodicWave | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const existing = this.waves.get(id);
    if (existing) return existing;
    const profile = VOICE_PROFILES[id] ?? VOICE_PROFILES.glass;
    const imag = new Float32Array(profile.partials);
    const real = new Float32Array(imag.length);
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.waves.set(id, wave);
    return wave;
  }

  private brightness(): number {
    const nyquist = (this.sampleRate || 48000) * 0.42;
    return Math.min(this.hd ? 12000 : 4200, nyquist);
  }

  setLevels(levels: number[]): void {
    this.volumes = levels.map((n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0));
  }

  setQuality(hd: boolean): void {
    if (hd === this.hd) return;
    this.hd = hd;
    for (const voice of this.voices) this.stopOscs(voice, this.ctx?.currentTime ?? 0);
  }

  setSilenced(silenced: boolean): void {
    if (silenced === this.silenced) return;
    this.silenced = silenced;
    this.rampMaster(0.07);
  }

  setMuted(muted: boolean, seconds = 0.22): void {
    if (muted === this.muted) return;
    this.muted = muted;
    this.rampMaster(seconds);
  }

  private stopLayer(layer: Layer | null, when: number): void {
    if (!layer) return;
    const ctx = this.ctx;
    if (ctx) {
      layer.bus.gain.cancelScheduledValues(when);
      layer.bus.gain.setValueAtTime(layer.bus.gain.value, when);
      layer.bus.gain.setTargetAtTime(0, when, 0.09);
    }
    for (const group of layer.groups) {
      for (const osc of group) {
        try {
          osc.stop(when + 0.45);
        } catch {
          /* already stopped */
        }
        osc.onended = () => {
          try {
            osc.disconnect();
          } catch {
            /* already gone */
          }
        };
      }
    }
    window.setTimeout(() => {
      try {
        layer.bus.disconnect();
      } catch {
        /* already gone */
      }
    }, 560);
  }

  private stopOscs(voice: Voice, when: number): void {
    this.stopLayer(voice.layer, when);
    voice.layer = null;
    voice.chord = "";
    voice.holdKey = "";
  }

  private buildLayer(midis: number[], instrument: InstrumentId): Layer | null {
    const ctx = this.ctx;
    const wave = this.waveFor(instrument);
    if (!ctx || !wave || midis.length === 0) return null;
    const profile = VOICE_PROFILES[instrument] ?? VOICE_PROFILES.glass;
    const octave = profile.octave ?? 1;
    const detunes = profile.detuneCents ? [-profile.detuneCents, profile.detuneCents] : [0];
    const bus = ctx.createGain();
    bus.gain.value = 0;
    const staging = audioStagingFor(this.mobile, this.spatialMode);
    const share = 1 / Math.sqrt(midis.length * detunes.length);
    const groups: OscillatorNode[][] = [];
    const now = ctx.currentTime;
    for (const midi of midis) {
      const hz = Math.max(20, midiToHz(midi) * octave);
      const group: OscillatorNode[] = [];
      for (const cents of detunes) {
        const osc = ctx.createOscillator();
        const partial = ctx.createGain();
        osc.setPeriodicWave(wave);
        osc.frequency.setValueAtTime(hz, now);
        if (cents !== 0) osc.detune.setValueAtTime(cents, now);
        partial.gain.setValueAtTime(profile.gain * staging.layerDrive * share, now);
        osc.connect(partial);
        partial.connect(bus);
        osc.start(now);
        group.push(osc);
      }
      groups.push(group);
    }
    return { bus, groups, octave };
  }

  /** Slide an existing tone to the new pitch. Rebuilding oscillators is what clicks. */
  private retune(voice: Voice, midis: number[], instrument: InstrumentId, now: number): boolean {
    const layer = voice.layer;
    if (!layer || voice.instrument !== instrument || layer.groups.length !== midis.length) return false;
    midis.forEach((midi, i) => {
      const group = layer.groups[i];
      if (!group) return;
      const hz = Math.max(20, midiToHz(midi) * layer.octave);
      for (const osc of group) {
        const freq = osc.frequency;
        const current = Math.max(20, freq.value || hz);
        freq.cancelScheduledValues(now);
        freq.setValueAtTime(current, now);
        if (Math.abs(current - hz) > 0.5) freq.exponentialRampToValueAtTime(hz, now + 0.045);
      }
    });
    voice.chord = midis.join(",");
    voice.holdKey = voice.chord;
    voice.holdAt = now;
    return true;
  }

  /** Bring the new chord in under the old one, then let the old one fade. No hard mute. */
  private swapChord(voice: Voice, midis: number[], instrument: InstrumentId, now: number): void {
    const profile = VOICE_PROFILES[instrument] ?? VOICE_PROFILES.glass;
    const next = this.buildLayer(midis, instrument);
    const prev = voice.layer;
    if (next && voice.gain) {
      next.bus.connect(voice.gain);
      next.bus.gain.setValueAtTime(0, now);
      next.bus.gain.setTargetAtTime(1, now, profile.attack ?? 0.045);
    }
    this.stopLayer(prev, now);
    voice.layer = next;
    voice.chord = midis.join(",");
    voice.instrument = instrument;
    voice.holdKey = voice.chord;
    voice.holdAt = now;
  }

  /**
   * One chord per object. An empty list fades that voice out.
   * Turning a shape on fades it in; turning it off fades it out.
   */
  sync(
    chords: number[][],
    positions: Vec3Point[],
    instruments: InstrumentId[] = [],
  ): void {
    if (!this.ctx || !this.master) return;
    this.ensureVoices(Math.max(chords.length, 1));
    const now = this.ctx.currentTime;
    const bright = this.brightness();
    for (let i = 0; i < this.voices.length; i++) {
      const voice = this.voices[i];
      if (!voice) continue;
      const notes = (chords[i] ?? []).filter((n) => n >= 0).slice(0, 3);
      const key = notes.join(",");
      const instrument = instruments[i] ?? voice.instrument;
      const profile = VOICE_PROFILES[instrument] ?? VOICE_PROFILES.glass;
      const pos = positions[i];
      if (pos) {
        const mapped = mapSpatialVoice(pos, this.listenerPos, this.spatialMode);
        const pull = 0.35;
        if (voice.panner.positionX) {
          const px = voice.panner.positionX;
          const py = voice.panner.positionY;
          const pz = voice.panner.positionZ;
          px.value += (mapped.pos.x - px.value) * pull;
          py.value += (mapped.pos.y - py.value) * pull;
          pz.value += (mapped.pos.z - pz.value) * pull;
        } else if (typeof voice.panner.setPosition === "function") {
          voice.panner.setPosition(mapped.pos.x, mapped.pos.y, mapped.pos.z);
        }
        voice.wetSend.gain.value += (mapped.wetSend - voice.wetSend.gain.value) * 0.25;
        const scaledBright = bright * (profile.cutoffScale ?? 1);
        const open = Math.max(420, scaledBright * mapped.brightnessScale);
        const freq = voice.filter.frequency;
        freq.value += (open - freq.value) * 0.25;
      }
      const targetQ = profile.resonance ?? 0.55;
      voice.filter.Q.value += (targetQ - voice.filter.Q.value) * 0.25;
      const gain = voice.gain.gain;
      if (notes.length === 0) {
        voice.holdKey = "";
        if (voice.level !== 0) {
          voice.level = 0;
          gain.cancelScheduledValues(now);
          gain.setValueAtTime(gain.value, now);
          gain.setTargetAtTime(0, now, 0.12);
        }
        if (voice.chord) this.stopOscs(voice, now);
        continue;
      }
      const level = this.volumes[i] ?? 0.8;
      const target = audioStagingFor(this.mobile, this.spatialMode).voiceScale * level;
      const changed = voice.chord !== key || voice.instrument !== instrument;
      if (changed) {
        if (voice.holdKey !== key || voice.instrument !== instrument) {
          voice.holdKey = key;
          voice.holdAt = now;
        }
        const voiceSwitched = voice.instrument !== instrument;
        const ready = voiceSwitched || voice.chord === "" || now - voice.holdAt >= NOTE_HOLD;
        if (ready && !this.retune(voice, notes, instrument, now)) this.swapChord(voice, notes, instrument, now);
      } else {
        voice.holdKey = key;
      }
      if (Math.abs(voice.level - target) > 0.004) {
        voice.level = target;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
        gain.setTargetAtTime(target, now, voice.chord === key ? 0.06 : 0.09);
      }
    }
  }

  private stopPreview(): void {
    const active = this.previewState;
    if (!active) return;
    this.previewState = null;
    window.clearTimeout(active.timer);
    this.stopLayer(active.layer, this.ctx?.currentTime ?? 0);
    window.setTimeout(() => {
      try {
        active.filter.disconnect();
        active.wet?.disconnect();
      } catch {
        /* already gone */
      }
    }, 600);
  }

  /** Play a short single-note chime so users can audition a voice before placing a shape. */
  preview(instrument: InstrumentId, midi = 62, durationMs = 260): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.silenced || this.muted) return;
    this.stopPreview();
    const layer = this.buildLayer([midi], instrument);
    if (!layer) return;
    const profile = VOICE_PROFILES[instrument] ?? VOICE_PROFILES.glass;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = Math.max(420, this.brightness() * (profile.cutoffScale ?? 1));
    filter.Q.value = profile.resonance ?? 0.55;
    layer.bus.connect(filter);
    filter.connect(master);
    let wet: GainNode | null = null;
    if (this.reverbIn && this.spatialMode !== "off") {
      wet = ctx.createGain();
      wet.gain.value = 0.24;
      filter.connect(wet);
      wet.connect(this.reverbIn);
    }
    const staging = audioStagingFor(this.mobile, this.spatialMode);
    const previewGain = staging.voiceScale * 0.8 * 0.95;
    const now = ctx.currentTime;
    layer.bus.gain.setValueAtTime(0, now);
    layer.bus.gain.setTargetAtTime(previewGain, now, Math.min(profile.attack ?? 0.045, 0.06));
    const timer = window.setTimeout(() => this.stopPreview(), durationMs);
    this.previewState = { layer, filter, wet, timer };
  }

  getSceneGain(): number {
    return this.sceneGain?.gain.value ?? 1;
  }

  /**
   * Smoothly fade out active voices, execute `onSwap` at the quiet trough so a new
   * preset loads click-free, then swell smoothly into the new scene.
   */
  fadeForPreset(
    onSwap: () => void,
    opts: { outSec?: number; inSec?: number } = {},
  ): void {
    const outSec = Math.max(0.04, opts.outSec ?? 0.18);
    const inSec = Math.max(0.15, opts.inSec ?? 0.84);
    const seq = ++this.presetFadeSeq;
    if (this.presetFadeTimer !== null) {
      window.clearTimeout(this.presetFadeTimer);
      this.presetFadeTimer = null;
    }
    this.stopPreview();
    const ctx = this.ctx;
    const scene = this.sceneGain;
    const hasSound = this.voices.some((v) => v.level > 0.004 && v.chord !== "");
    if (!ctx || !scene) {
      this.pendingFadeInSec = inSec;
      onSwap();
      return;
    }
    const fadeIn = () => {
      if (seq !== this.presetFadeSeq) return;
      const c = this.ctx;
      const g = this.sceneGain;
      if (!c || !g) return;
      const t = c.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.setTargetAtTime(1, t + 0.04, Math.max(0.08, inSec / 3));
    };
    const resetAndSwap = () => {
      if (seq !== this.presetFadeSeq) return;
      const c = this.ctx;
      const t = c?.currentTime ?? 0;
      for (const voice of this.voices) {
        this.stopOscs(voice, t);
        voice.level = 0;
        if (c) {
          voice.gain.gain.cancelScheduledValues(t);
          voice.gain.gain.setValueAtTime(0, t);
        }
      }
      onSwap();
      fadeIn();
    };
    const now = ctx.currentTime;
    if (!hasSound || this.muted || this.silenced) {
      scene.gain.cancelScheduledValues(now);
      scene.gain.setValueAtTime(0.0001, now);
      resetAndSwap();
      return;
    }
    scene.gain.cancelScheduledValues(now);
    scene.gain.setValueAtTime(Math.max(0.0001, scene.gain.value), now);
    scene.gain.setTargetAtTime(0.0001, now, outSec / 3);
    this.presetFadeTimer = window.setTimeout(() => {
      this.presetFadeTimer = null;
      resetAndSwap();
    }, Math.round(outSec * 1000));
  }

  dispose(): void {
    this.presetFadeSeq += 1;
    if (this.presetFadeTimer !== null) {
      window.clearTimeout(this.presetFadeTimer);
      this.presetFadeTimer = null;
    }
    this.pendingFadeInSec = null;
    this.stopPreview();
    const now = this.ctx?.currentTime ?? 0;
    for (const voice of this.voices) this.stopOscs(voice, now);
    void this.ctx?.close();
    this.ctx = null;
    this.voices = [];
    this.master = null;
    this.sceneGain = null;
    this.dcFilter = null;
    this.presenceFilter = null;
    this.reverbIn = null;
    this.reverbReturn = null;
    this.waves.clear();
    this.sampleRate = 0;
  }
}

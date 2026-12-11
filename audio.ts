import { midiToHz } from "./theory.ts";
import type { InstrumentId } from "./types.ts";

type Layer = {
  bus: GainNode;
  groups: OscillatorNode[][];
  octave: number;
};

type Voice = {
  gain: GainNode;
  panner: PannerNode;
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

export type AudioStaging = {
  layerDrive: number;
  voiceScale: number;
  masterGain: number;
  ceilingGain: number;
  highpassHz: number;
  presenceDb: number;
  panningModel: PanningModelType;
  refDistance: number;
  rolloffFactor: number;
};

/** Balanced gain and speaker EQ profile for phone loudspeakers vs. desktop monitors/headphones. */
export function audioStagingFor(mobile: boolean): AudioStaging {
  if (mobile) {
    return {
      layerDrive: 3.4,
      voiceScale: 0.95,
      masterGain: 0.92,
      ceilingGain: 0.82,
      highpassHz: 95,
      presenceDb: 3.2,
      panningModel: "equalpower",
      refDistance: 7.2,
      rolloffFactor: 0.35,
    };
  }
  return {
    layerDrive: 3.4,
    voiceScale: 0.46,
    masterGain: 0.72,
    ceilingGain: 0.82,
    highpassHz: 28,
    presenceDb: 0,
    panningModel: "HRTF",
    refDistance: 7.2,
    rolloffFactor: 0.35,
  };
}

function isMobileAudio(): boolean {
  if (typeof window === "undefined") return false;
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const touch = (navigator.maxTouchPoints ?? 0) > 0 && Math.min(window.innerWidth, window.innerHeight) <= 1024;
  return coarse || touch;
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

/**
 * Spatial voices at the highest rate the browser will grant.
 * 96 kHz is requested first so the partials stay above the musical band;
 * 48 kHz is the fallback. A glue compressor and a limiter sit on the master
 * so stacked voices cannot clip. A paired phone is silenced so the desktop
 * remains the sound.
 */
export class SpatialEngine {
  ctx: AudioContext | null = null;
  sampleRate = 0;
  private voices: Voice[] = [];
  private master: GainNode | null = null;
  private previewState: { layer: Layer; filter: BiquadFilterNode; timer: number } | null = null;
  private waves = new Map<InstrumentId, PeriodicWave>();
  private volumes: number[] = [0.8, 0.8, 0.8];
  private hd = true;
  private mobile = false;
  private silenced = false;
  private muted = false;

  isRunning(): boolean {
    return this.ctx?.state === "running";
  }

  async unlock(): Promise<void> {
    if (typeof window === "undefined") return;
    configurePlaybackSession();
    if (!this.ctx) {
      this.mobile = isMobileAudio();
      const staging = audioStagingFor(this.mobile);
      const ctx = this.openContext(this.mobile);
      if (!ctx) return;
      this.ctx = ctx;
      this.sampleRate = ctx.sampleRate;

      const master = ctx.createGain();
      master.gain.value = this.masterLevel();
      const dc = ctx.createBiquadFilter();
      dc.type = "highpass";
      dc.frequency.value = staging.highpassHz;
      dc.Q.value = 0.7;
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
      master.connect(dc);
      if (staging.presenceDb > 0) {
        const presence = ctx.createBiquadFilter();
        presence.type = "peaking";
        presence.frequency.value = 1750;
        presence.Q.value = 0.85;
        presence.gain.value = staging.presenceDb;
        dc.connect(presence);
        presence.connect(glue);
      } else {
        dc.connect(glue);
      }
      glue.connect(limiter);
      limiter.connect(ceiling);
      ceiling.connect(ctx.destination);
      this.master = master;

      const listener = ctx.listener;
      if (listener.positionX) {
        listener.positionX.value = 0;
        listener.positionY.value = 1.35;
        listener.positionZ.value = 8.2;
        const fy = -0.16;
        const fz = -1;
        const fl = Math.hypot(fy, fz);
        listener.forwardX.value = 0;
        listener.forwardY.value = fy / fl;
        listener.forwardZ.value = fz / fl;
        listener.upX.value = 0;
        listener.upY.value = 1;
        listener.upZ.value = 0;
      }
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
    return this.silenced || this.muted ? 0 : audioStagingFor(this.mobile).masterGain;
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
    const staging = audioStagingFor(this.mobile);
    const panner = ctx.createPanner();
    panner.panningModel = staging.panningModel;
    panner.distanceModel = "inverse";
    panner.refDistance = staging.refDistance;
    panner.maxDistance = 48;
    panner.rolloffFactor = staging.rolloffFactor;
    gain.connect(filter);
    filter.connect(panner);
    panner.connect(master);
    return { gain, panner, filter, layer: null, chord: "", level: -1, instrument: "glass", holdKey: "", holdAt: 0 };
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
    const staging = audioStagingFor(this.mobile);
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
    positions: { x: number; y: number; z: number }[],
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
      if (pos && voice.panner.positionX) {
        const pull = 0.35;
        const px = voice.panner.positionX;
        const py = voice.panner.positionY;
        const pz = voice.panner.positionZ;
        if (Number.isFinite(pos.x)) px.value += (pos.x - px.value) * pull;
        if (Number.isFinite(pos.y)) py.value += (pos.y - py.value) * pull;
        if (Number.isFinite(pos.z)) pz.value += (pos.z - pz.value) * pull;
        const dist = Math.hypot(pos.x, pos.y - 1.35, pos.z - 8.2);
        const scaledBright = bright * (profile.cutoffScale ?? 1);
        const open = Math.max(420, scaledBright * Math.min(1, 7.5 / Math.max(1.4, dist)));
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
      const target = audioStagingFor(this.mobile).voiceScale * level;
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
    const staging = audioStagingFor(this.mobile);
    const previewGain = staging.voiceScale * 0.8 * 0.95;
    const now = ctx.currentTime;
    layer.bus.gain.setValueAtTime(0, now);
    layer.bus.gain.setTargetAtTime(previewGain, now, Math.min(profile.attack ?? 0.045, 0.06));
    const timer = window.setTimeout(() => this.stopPreview(), durationMs);
    this.previewState = { layer, filter, timer };
  }

  dispose(): void {
    this.stopPreview();
    const now = this.ctx?.currentTime ?? 0;
    for (const voice of this.voices) this.stopOscs(voice, now);
    void this.ctx?.close();
    this.ctx = null;
    this.voices = [];
    this.master = null;
    this.waves.clear();
    this.sampleRate = 0;
  }
}

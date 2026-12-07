import { midiToHz } from "./theory.ts";
import type { InstrumentId } from "./types.ts";

type Voice = {
  gain: GainNode;
  panner: PannerNode;
  filter: BiquadFilterNode;
  oscs: OscillatorNode[];
  chord: string;
  level: number;
  instrument: InstrumentId;
};

const PARTIALS: Record<InstrumentId, number[]> = {
  glass: [0, 1, 0.16, 0.06, 0.025, 0.01],
  mallet: [0, 1, 0.2, 0.58, 0.16, 0.07, 0.03],
  air: [0, 1, 0.48, 0.14, 0.05, 0.015],
};

/**
 * Spatial voices at the highest rate the browser will grant.
 * 96 kHz is requested first so the partials and the 4× saturator
 * stay above the musical band; 48 kHz is the fallback.
 * A paired phone is silenced so the desktop remains the sound.
 */
export class SpatialEngine {
  ctx: AudioContext | null = null;
  sampleRate = 0;
  private voices: Voice[] = [];
  private master: GainNode | null = null;
  private waves = new Map<InstrumentId, PeriodicWave>();
  private volumes: number[] = [0.8, 0.8, 0.8];
  private hd = true;
  private silenced = false;
  private muted = false;

  async unlock(): Promise<void> {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const ctx = this.openContext();
      if (!ctx) return;
      this.ctx = ctx;
      this.sampleRate = ctx.sampleRate;

      const master = ctx.createGain();
      master.gain.value = this.masterLevel();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 2.6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.24;
      const shaper = ctx.createWaveShaper();
      shaper.curve = softCurve();
      shaper.oversample = "4x";
      master.connect(compressor);
      compressor.connect(shaper);
      shaper.connect(ctx.destination);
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
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  private masterLevel(): number {
    return this.silenced || this.muted ? 0 : 0.86;
  }

  private rampMaster(seconds: number): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.setTargetAtTime(this.masterLevel(), now, seconds);
  }

  private openContext(): AudioContext | null {
    const Ctor = window.AudioContext;
    for (const rate of [96000, 48000]) {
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
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 2.1;
    panner.maxDistance = 48;
    panner.rolloffFactor = 0.85;
    gain.connect(filter);
    filter.connect(panner);
    panner.connect(master);
    return { gain, panner, filter, oscs: [], chord: "", level: -1, instrument: "glass" };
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
    const imag = new Float32Array(PARTIALS[id]);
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

  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    this.rampMaster(0.2);
  }

  private stopOscs(voice: Voice, when: number): void {
    for (const osc of voice.oscs) {
      try {
        osc.stop(when);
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
    voice.oscs = [];
    voice.chord = "";
  }

  private startChord(voice: Voice, midis: number[], when: number, instrument: InstrumentId): void {
    const ctx = this.ctx;
    const wave = this.waveFor(instrument);
    if (!ctx || !wave) return;
    this.stopOscs(voice, when);
    const share = 1 / Math.sqrt(midis.length);
    const detunes = this.hd ? [0, instrument === "air" ? 4 : 6] : [0];
    const lead = instrument === "mallet" ? 0.28 : instrument === "air" ? 0.16 : 0.2;
    for (const midi of midis) {
      const hz = midiToHz(midi);
      for (const cents of detunes) {
        const osc = ctx.createOscillator();
        const partial = ctx.createGain();
        osc.setPeriodicWave(wave);
        osc.frequency.setValueAtTime(hz * 2 ** (cents / 1200), when);
        partial.gain.setValueAtTime((cents === 0 ? lead : lead * 0.35) * share, when);
        osc.connect(partial);
        partial.connect(voice.gain);
        osc.start(when);
        voice.oscs.push(osc);
      }
    }
    voice.chord = midis.join(",");
    voice.instrument = instrument;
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
      const pos = positions[i];
      if (pos && voice.panner.positionX) {
        voice.panner.positionX.value = pos.x;
        voice.panner.positionY.value = pos.y;
        voice.panner.positionZ.value = pos.z;
        const dist = Math.hypot(pos.x, pos.y - 1.35, pos.z - 8.2);
        const open = Math.max(1600, bright * Math.min(1, 7 / Math.max(1.4, dist)));
        const freq = voice.filter.frequency;
        freq.value += (open - freq.value) * 0.12;
      }
      const gain = voice.gain.gain;
      if (notes.length === 0) {
        if (voice.level !== 0) {
          voice.level = 0;
          gain.cancelScheduledValues(now);
          gain.setValueAtTime(gain.value, now);
          gain.setTargetAtTime(0, now, 0.18);
        }
        continue;
      }
      const level = this.volumes[i] ?? 0.8;
      const target = 0.7 * level;
      const changed = voice.chord !== key || voice.instrument !== instrument;
      if (changed) {
        const fromSilence = voice.level < 0.02;
        const when = now + 0.02;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(Math.max(gain.value, 0.0001), now);
        if (fromSilence) gain.setTargetAtTime(target, now, 0.16);
        else {
          gain.linearRampToValueAtTime(0.0001, when);
          gain.linearRampToValueAtTime(target, when + 0.05);
        }
        voice.level = target;
        this.startChord(voice, notes, when, instrument);
      } else if (Math.abs(voice.level - target) > 0.004) {
        voice.level = target;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
        gain.setTargetAtTime(target, now, 0.08);
      }
    }
  }

  dispose(): void {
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

/** Soft odd curve. 4× oversampling on the shaper keeps the warmth from aliasing. */
function softCurve(length = 1025): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(length);
  const drive = 1.28;
  const norm = Math.tanh(drive);
  for (let i = 0; i < length; i++) {
    const x = (i / (length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve as Float32Array<ArrayBuffer>;
}

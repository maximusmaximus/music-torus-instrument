import { midiToHz } from "./theory.ts";
import type { InstrumentId } from "./types.ts";

type Layer = {
  bus: GainNode;
  oscs: OscillatorNode[];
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

const PARTIALS: Record<InstrumentId, number[]> = {
  glass: [0, 1, 0.16, 0.06, 0.025, 0.01],
  mallet: [0, 1, 0.2, 0.58, 0.16, 0.07, 0.03],
  air: [0, 1, 0.48, 0.14, 0.05, 0.015],
  bell: [0, 1, 0.55, 0.18, 0.42, 0.1, 0.06],
  string: [0, 1, 0.5, 0.28, 0.16, 0.08, 0.04],
};

/** Wait this long before a new triangle replaces the note, so an edge does not click. */
const NOTE_HOLD = 0.09;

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
  private waves = new Map<InstrumentId, PeriodicWave>();
  private volumes: number[] = [0.8, 0.8, 0.8];
  private hd = true;
  private silenced = false;
  private muted = false;

  isRunning(): boolean {
    return this.ctx?.state === "running";
  }

  async unlock(): Promise<void> {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const ctx = this.openContext();
      if (!ctx) return;
      this.ctx = ctx;
      this.sampleRate = ctx.sampleRate;

      const master = ctx.createGain();
      master.gain.value = this.masterLevel();
      const dc = ctx.createBiquadFilter();
      dc.type = "highpass";
      dc.frequency.value = 28;
      dc.Q.value = 0.7;
      const glue = ctx.createDynamicsCompressor();
      glue.threshold.value = -24;
      glue.knee.value = 18;
      glue.ratio.value = 2;
      glue.attack.value = 0.02;
      glue.release.value = 0.28;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      master.connect(dc);
      dc.connect(glue);
      glue.connect(limiter);
      limiter.connect(ctx.destination);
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
    return this.silenced || this.muted ? 0 : 0.48;
  }

  private rampMaster(seconds: number): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.setTargetAtTime(this.masterLevel(), now, seconds);
  }

  private openContext(): AudioContext | null {
    const webkit = (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
    const Ctor = window.AudioContext ?? webkit;
    if (!Ctor) return null;
    const coarse =
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    const rates = coarse ? [48000] : [96000, 48000];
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
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 2.1;
    panner.maxDistance = 48;
    panner.rolloffFactor = 0.85;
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
    for (const osc of layer.oscs) {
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
    const bus = ctx.createGain();
    bus.gain.value = 0;
    const share = 1 / Math.sqrt(midis.length);
    const lead = instrument === "bell" ? 0.11 : instrument === "mallet" ? 0.12 : 0.1;
    const oscs: OscillatorNode[] = [];
    const now = ctx.currentTime;
    for (const midi of midis) {
      const hz = midiToHz(midi);
      const osc = ctx.createOscillator();
      const partial = ctx.createGain();
      osc.setPeriodicWave(wave);
      osc.frequency.setValueAtTime(hz, now);
      partial.gain.setValueAtTime(lead * share, now);
      osc.connect(partial);
      partial.connect(bus);
      osc.start(now);
      oscs.push(osc);
    }
    return { bus, oscs };
  }

  /** Slide an existing tone to the new pitch. Rebuilding oscillators is what clicks. */
  private retune(voice: Voice, midis: number[], instrument: InstrumentId, now: number): boolean {
    const layer = voice.layer;
    if (!layer || voice.instrument !== instrument || layer.oscs.length !== midis.length) return false;
    midis.forEach((midi, i) => {
      const osc = layer.oscs[i];
      if (!osc) return;
      const hz = Math.max(20, midiToHz(midi));
      const freq = osc.frequency;
      const current = Math.max(20, freq.value || hz);
      freq.cancelScheduledValues(now);
      freq.setValueAtTime(current, now);
      if (Math.abs(current - hz) > 0.5) freq.exponentialRampToValueAtTime(hz, now + 0.045);
    });
    voice.chord = midis.join(",");
    voice.holdKey = voice.chord;
    voice.holdAt = now;
    return true;
  }

  /** Bring the new chord in under the old one, then let the old one fade. No hard mute. */
  private swapChord(voice: Voice, midis: number[], instrument: InstrumentId, now: number): void {
    const next = this.buildLayer(midis, instrument);
    const prev = voice.layer;
    if (next && voice.gain) {
      next.bus.connect(voice.gain);
      next.bus.gain.setValueAtTime(0, now);
      next.bus.gain.setTargetAtTime(1, now, 0.045);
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
        const open = Math.max(1400, bright * Math.min(1, 6.5 / Math.max(1.4, dist)));
        const freq = voice.filter.frequency;
        freq.value += (open - freq.value) * 0.25;
      }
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
      const target = 0.12 * level;
      const changed = voice.chord !== key || voice.instrument !== instrument;
      if (changed) {
        if (voice.holdKey !== key) {
          voice.holdKey = key;
          voice.holdAt = now;
        }
        const ready = voice.chord === "" || now - voice.holdAt >= NOTE_HOLD;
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

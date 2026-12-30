import type {
  MoodCategory,
  YearReviewMonthlyMood,
  YearReviewSoundtrack,
  YearReviewSoundtrackThemeId,
} from "@shared/types";

export const SOUNDTRACK_THEMES: Array<{
  id: YearReviewSoundtrackThemeId;
  label: string;
  desc: string;
}> = [
  { id: "warm_piano", label: "暖夜电钢", desc: "大七和弦，温柔舒缓" },
  { id: "rainy_lofi", label: "雨夜轻弦", desc: "细腻小调，微雨白噪" },
  { id: "starlight_ambient", label: "星夜绵音", desc: "空灵垫音，安静辽阔" },
  { id: "bright_kalimba", label: "晴昼拨弦", desc: "清透音色，轻盈明亮" },
];

export type YearReviewAudioSource = "custom" | "ai_theme" | "procedural";

export interface YearReviewAudioState {
  playing: boolean;
  muted: boolean;
  themeId: YearReviewSoundtrackThemeId;
  usingCustomBgm: boolean;
  audioSource: YearReviewAudioSource;
  rainLayer: boolean;
}

// MIDI note to Hz
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Deterministic pseudo-random generator seeded by year + stats
function createRng(seed: number) {
  let s = (seed || 42) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

// Chord voicings tailored to monthly moods (12-bar progression derived from the actual year!)
const CHORD_BY_MOOD: Record<MoodCategory, number[][]> = {
  warm: [
    [53, 57, 60, 64], // Fmaj7
    [55, 59, 62, 65], // G7
    [52, 55, 59, 62], // Em7
    [48, 52, 55, 59], // Cmaj7
  ],
  calm: [
    [48, 55, 59, 64], // Cmaj7
    [50, 57, 60, 64], // Dm9
    [53, 60, 64, 67], // Fmaj9
    [55, 60, 62, 67], // Gsus4
  ],
  melancholy: [
    [57, 60, 64, 67], // Am7
    [53, 57, 60, 64], // Fmaj7
    [50, 53, 57, 60], // Dm7
    [52, 55, 59, 64], // Em7
  ],
  joy: [
    [48, 52, 55, 62], // Cadd9
    [55, 59, 62, 67], // G
    [57, 60, 64, 69], // Am7
    [53, 57, 60, 67], // Fadd9
  ],
  tired: [
    [50, 53, 57, 60], // Dm7
    [55, 59, 62, 65], // G7
    [48, 52, 55, 59], // Cmaj7
    [57, 60, 64, 67], // Am7
  ],
  anxious: [
    [52, 55, 59, 62], // Em7
    [57, 60, 64, 67], // Am7
    [53, 57, 60, 64], // Fmaj7
    [50, 55, 57, 62], // Dsus2
  ],
};

function createSoftReverbImpulse(ctx: AudioContext, seconds = 2.6, decay = 2.8): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay);
      data[i] = (Math.random() * 2 - 1) * env * 0.45;
    }
  }
  return buf;
}

function createRainNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = rate * seconds;
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish filtered rain texture
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 1.9;
    }
  }
  return buf;
}

export class YearReviewAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private customSource: AudioBufferSourceNode | null = null;
  private fileBufferCache = new Map<string, AudioBuffer>();
  private aiThemeAudioRelPath: string | null = null;
  private forceProcedural = false;
  private ducked = false;
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private barIndex = 0;
  private rng = createRng(42);
  private soundtrack: YearReviewSoundtrack;
  private monthlyMoods: YearReviewMonthlyMood[];
  private playing = false;
  private muted = false;
  private disposed = false;

  constructor(
    soundtrack: YearReviewSoundtrack,
    monthlyMoods: YearReviewMonthlyMood[],
    aiThemeAudioRelPath?: string | null
  ) {
    this.soundtrack = { ...soundtrack };
    this.monthlyMoods = monthlyMoods;
    this.aiThemeAudioRelPath = aiThemeAudioRelPath || null;
    this.rng = createRng(soundtrack.seed);
  }

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext;
    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.72;
    master.connect(ctx.destination);

    const dry = ctx.createGain();
    dry.gain.value = 0.72;
    dry.connect(master);

    const reverb = ctx.createConvolver();
    reverb.buffer = createSoftReverbImpulse(ctx, 2.8, 2.6);
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.36;
    reverb.connect(wetGain);
    wetGain.connect(master);

    this.ctx = ctx;
    this.masterGain = master;
    this.dryGain = dry;
    this.reverbNode = reverb;
    return ctx;
  }

  private getChordForBar(barIdx: number): number[] {
    const monthEntry = this.monthlyMoods[barIdx % 12];
    const mood: MoodCategory = monthEntry?.dominantCategory || (
      this.soundtrack.themeId === "rainy_lofi"
        ? "melancholy"
        : this.soundtrack.themeId === "bright_kalimba"
          ? "joy"
          : this.soundtrack.themeId === "starlight_ambient"
            ? "calm"
            : "warm"
    );
    const palette = CHORD_BY_MOOD[mood] || CHORD_BY_MOOD.warm;
    const chord = palette[barIdx % palette.length];

    // Shift transpose slightly by theme for distinct sonic identities
    const transpose =
      this.soundtrack.themeId === "rainy_lofi"
        ? -2
        : this.soundtrack.themeId === "starlight_ambient"
          ? 2
          : this.soundtrack.themeId === "bright_kalimba"
            ? 5
            : 0;
    return chord.map((n) => n + transpose);
  }

  private playNote(
    midi: number,
    startTime: number,
    duration: number,
    velocity: number,
    wave: OscillatorType,
    filterHz: number
  ) {
    if (!this.ctx || !this.dryGain || !this.reverbNode) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(midiToFreq(midi), startTime);

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(filterHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(220, filterHz * 0.42),
      startTime + duration
    );

    const attack =
      this.soundtrack.themeId === "starlight_ambient"
        ? Math.min(0.6, duration * 0.3)
        : this.soundtrack.themeId === "bright_kalimba"
          ? 0.015
          : 0.05;

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(velocity, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.dryGain);
    gain.connect(this.reverbNode);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.08);
  }

  private scheduleBar() {
    if (!this.ctx || !this.playing || this.disposed) return;
    const now = this.ctx.currentTime + 0.04;
    const beatSec = 60 / Math.max(48, Math.min(100, this.soundtrack.bpm || 68));
    const barSec = beatSec * 4;
    const chord = this.getChordForBar(this.barIndex);
    this.barIndex = (this.barIndex + 1) % 12;

    const theme = this.soundtrack.themeId;

    if (theme === "starlight_ambient") {
      // Soft glowing string pad chord + sparse crystalline high notes
      chord.forEach((n, idx) => {
        this.playNote(n, now + idx * 0.08, barSec * 1.15, 0.045, "sine", 950);
        this.playNote(n + 12, now + idx * 0.14, barSec * 1.05, 0.016, "triangle", 1100);
      });
      const sparkle = chord[Math.floor(this.rng() * chord.length)] + 24;
      this.playNote(sparkle, now + beatSec * 2.2, beatSec * 2.4, 0.022, "sine", 1800);
      return;
    }

    if (theme === "bright_kalimba") {
      // Gentle plucked pentatonic arpeggio
      chord.forEach((n, idx) => {
        this.playNote(n, now, barSec * 0.9, 0.036, "sine", 1400);
        this.playNote(
          n + 12,
          now + idx * beatSec * 0.75,
          beatSec * 1.35,
          0.048,
          "triangle",
          2400
        );
      });
      if (this.rng() > 0.35) {
        const top = chord[3] + 12 + (this.rng() > 0.5 ? 2 : 0);
        this.playNote(top, now + beatSec * 3.1, beatSec * 1.2, 0.034, "sine", 2600);
      }
      return;
    }

    if (theme === "rainy_lofi") {
      // Intimate minor electric piano with warm muffled top end
      chord.forEach((n, idx) => {
        this.playNote(n, now + idx * 0.045, barSec * 1.05, 0.05, "triangle", 760);
      });
      const melodyPick = chord[Math.floor(this.rng() * chord.length)] + 12;
      this.playNote(melodyPick, now + beatSec * 1.5, beatSec * 2.1, 0.042, "sine", 1250);
      if (this.rng() > 0.45) {
        const m2 = chord[(Math.floor(this.rng() * chord.length) + 1) % chord.length] + 12;
        this.playNote(m2, now + beatSec * 3.0, beatSec * 1.4, 0.032, "sine", 1100);
      }
      return;
    }

    // Default: warm_piano
    chord.forEach((n, idx) => {
      this.playNote(n, now + idx * 0.06, barSec * 1.08, 0.052, "triangle", 1150);
    });
    // Gentle left-hand root pulse
    this.playNote(chord[0] - 12, now, barSec * 0.96, 0.045, "sine", 540);
    // Right-hand sparse lyrical motif
    const m1 = chord[2] + 12;
    this.playNote(m1, now + beatSec * 1.2, beatSec * 1.8, 0.038, "sine", 1600);
    if (this.rng() > 0.3) {
      const m2 = chord[Math.floor(this.rng() * chord.length)] + 12;
      this.playNote(m2, now + beatSec * 2.6, beatSec * 1.6, 0.032, "sine", 1450);
    }
  }

  private startRainIfNeeded() {
    if (!this.ctx || !this.masterGain) return;
    if (!this.soundtrack.rainLayer || this.soundtrack.customAudioRelPath) return;
    if (this.rainSource) return;

    const src = this.ctx.createBufferSource();
    src.buffer = createRainNoiseBuffer(this.ctx, 4);
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1150;
    filter.Q.value = 0.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.linearRampToValueAtTime(0.055, this.ctx.currentTime + 1.2);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.rainSource = src;
    this.rainGain = gain;
  }

  private stopRain() {
    if (this.rainSource) {
      try {
        this.rainSource.stop();
        this.rainSource.disconnect();
      } catch {
        // ignore
      }
      this.rainSource = null;
      this.rainGain = null;
    }
  }

  private getActiveFileCandidate(): {
    relPath: string;
    source: "custom" | "ai_theme";
  } | null {
    if (this.forceProcedural) return null;
    if (this.soundtrack.customAudioRelPath) {
      return { relPath: this.soundtrack.customAudioRelPath, source: "custom" };
    }
    if (this.aiThemeAudioRelPath) {
      return { relPath: this.aiThemeAudioRelPath, source: "ai_theme" };
    }
    return null;
  }

  private async tryStartPreferredFileBgm(): Promise<boolean> {
    const candidate = this.getActiveFileCandidate();
    if (!candidate) return false;
    const ctx = this.ensureContext();
    try {
      let decoded = this.fileBufferCache.get(candidate.relPath);
      if (!decoded) {
        const url = `dearday-media://local/${candidate.relPath
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`;
        const res = await fetch(url);
        if (!res.ok) return false;
        const arr = await res.arrayBuffer();
        decoded = await ctx.decodeAudioData(arr);
        this.fileBufferCache.set(candidate.relPath, decoded);
      }
      this.stopCustomBgm();
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.loop = true;
      if (this.masterGain) {
        src.connect(this.masterGain);
      }
      src.start();
      this.customSource = src;
      return true;
    } catch {
      return false;
    }
  }

  private stopCustomBgm() {
    if (this.customSource) {
      try {
        this.customSource.stop();
        this.customSource.disconnect();
      } catch {
        // ignore
      }
      this.customSource = null;
    }
  }

  private clearScheduler() {
    if (this.stepTimer) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  async start(): Promise<void> {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    this.playing = true;
    this.clearScheduler();
    this.stopCustomBgm();
    this.stopRain();

    const startedFile = await this.tryStartPreferredFileBgm();
    if (startedFile) return;

    this.startRainIfNeeded();
    this.scheduleBar();
    const beatSec = 60 / Math.max(48, Math.min(100, this.soundtrack.bpm || 68));
    this.stepTimer = setInterval(() => this.scheduleBar(), Math.round(beatSec * 4 * 1000));
  }

  pause(): void {
    this.playing = false;
    this.clearScheduler();
    if (this.ctx && this.ctx.state === "running") {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume(): void {
    if (this.disposed) return;
    this.playing = true;
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.getActiveFileCandidate() && !this.stepTimer) {
      this.scheduleBar();
      const beatSec = 60 / Math.max(48, Math.min(100, this.soundtrack.bpm || 68));
      this.stepTimer = setInterval(() => this.scheduleBar(), Math.round(beatSec * 4 * 1000));
    }
  }

  private applyGainTarget(timeConstant = 0.08): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0.0001 : this.ducked ? 0.14 : 0.72;
    this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, timeConstant);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGainTarget(0.08);
  }

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    this.applyGainTarget(0.18);
  }

  setTheme(themeId: YearReviewSoundtrackThemeId): void {
    const bpmMap: Record<YearReviewSoundtrackThemeId, number> = {
      warm_piano: 68,
      rainy_lofi: 62,
      starlight_ambient: 58,
      bright_kalimba: 82,
    };
    this.forceProcedural = true;
    this.soundtrack = {
      ...this.soundtrack,
      themeId,
      bpm: bpmMap[themeId],
      rainLayer: themeId === "rainy_lofi",
    };
    if (this.playing) {
      void this.start();
    }
  }

  usePreferredFileTrack(): void {
    this.forceProcedural = false;
    if (this.playing) {
      void this.start();
    }
  }

  setCustomAudioRelPath(relPath: string | null): void {
    this.forceProcedural = false;
    this.soundtrack = {
      ...this.soundtrack,
      customAudioRelPath: relPath,
    };
    if (relPath) this.fileBufferCache.delete(relPath);
    if (this.playing) {
      void this.start();
    }
  }

  setAiThemeAudioRelPath(relPath: string | null): void {
    this.forceProcedural = false;
    this.aiThemeAudioRelPath = relPath;
    if (relPath) this.fileBufferCache.delete(relPath);
    if (this.playing) {
      void this.start();
    }
  }

  connectToMediaStreamDestination(dest: MediaStreamAudioDestinationNode): void {
    this.ensureContext();
    if (this.masterGain) {
      this.masterGain.connect(dest);
    }
  }

  createExportAudioStream(): MediaStreamAudioDestinationNode | null {
    const ctx = this.ensureContext();
    const dest = ctx.createMediaStreamDestination();
    if (this.masterGain) {
      this.masterGain.connect(dest);
    }
    return dest;
  }

  getState(): YearReviewAudioState {
    const cand = this.getActiveFileCandidate();
    return {
      playing: this.playing,
      muted: this.muted,
      themeId: this.soundtrack.themeId,
      usingCustomBgm: cand?.source === "custom",
      audioSource: cand?.source || "procedural",
      rainLayer: this.soundtrack.rainLayer,
    };
  }

  stopWithFade(fadeMs = 550): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.clearScheduler();

    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) {
      this.stopRain();
      this.stopCustomBgm();
      return;
    }

    try {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.exponentialRampToValueAtTime(0.0001, now + fadeMs / 1000);
    } catch {
      // ignore
    }

    setTimeout(() => {
      this.stopRain();
      this.stopCustomBgm();
      ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.dryGain = null;
      this.reverbNode = null;
    }, fadeMs + 80);
  }
}

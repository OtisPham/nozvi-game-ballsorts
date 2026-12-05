// Procedural Web Audio API Sound & Adaptive BGM Synthesizer.
// Pure TypeScript — zero external audio file dependencies.

export type BgmMood = 'home' | 'play' | 'winter';

export class SoundManager {
  private ctx: AudioContext | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public enabled: boolean = true;
  public musicEnabled: boolean = true;

  private bgmTimer: number | null = null;
  private bgmStep: number = 0;
  private bgmMood: BgmMood = 'play';
  private lastHoverAt: number = 0;

  constructor(enabled: boolean = true, musicEnabled: boolean = true) {
    this.enabled = enabled;
    this.musicEnabled = musicEnabled;
  }

  public unlock(): void {
    this.ensureGraph(true);
  }

  private ensureGraph(forceCreate = false): AudioContext | null {
    if (!forceCreate && !this.enabled && !this.musicEnabled) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.setValueAtTime(-16, this.ctx.currentTime);
      this.masterComp.knee.setValueAtTime(18, this.ctx.currentTime);
      this.masterComp.ratio.setValueAtTime(4, this.ctx.currentTime);
      this.masterComp.attack.setValueAtTime(0.004, this.ctx.currentTime);
      this.masterComp.release.setValueAtTime(0.18, this.ctx.currentTime);
      this.masterComp.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.setValueAtTime(0.92, this.ctx.currentTime);
      this.sfxGain.connect(this.masterComp);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.setValueAtTime(0.85, this.ctx.currentTime);
      this.bgmGain.connect(this.masterComp);

      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private initSfxCtx(): AudioContext | null {
    if (!this.enabled) return null;
    return this.ensureGraph(false);
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink-ish noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buf;
  }

  private playTone(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      type?: OscillatorType;
      freq: number;
      endFreq?: number;
      start: number;
      dur: number;
      attack?: number;
      peak: number;
      filterFreq?: number;
      filterType?: BiquadFilterType;
    }
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = opts.start;
    const attack = opts.attack ?? 0.008;

    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(24, opts.freq), t);
    if (opts.endFreq && opts.endFreq !== opts.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, opts.endFreq), t + opts.dur);
    }

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(opts.peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);

    if (opts.filterFreq) {
      const filt = ctx.createBiquadFilter();
      filt.type = opts.filterType ?? 'lowpass';
      filt.frequency.setValueAtTime(opts.filterFreq, t);
      osc.connect(filt);
      filt.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(dest);
    osc.start(t);
    osc.stop(t + opts.dur + 0.03);
  }

  private playNoise(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      start: number;
      dur: number;
      peak: number;
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd?: number;
      q?: number;
    }
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = opts.filterType;
    filt.Q.setValueAtTime(opts.q ?? 1.4, opts.start);
    filt.frequency.setValueAtTime(opts.freqStart, opts.start);
    if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), opts.start + opts.dur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, opts.start);
    gain.gain.linearRampToValueAtTime(opts.peak, opts.start + Math.min(0.02, opts.dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.dur);

    src.connect(filt);
    filt.connect(gain);
    gain.connect(dest);
    src.start(opts.start);
    src.stop(opts.start + opts.dur + 0.03);
  }

  private duckBGM(durationSec: number = 0.7): void {
    if (!this.ctx || !this.bgmGain) return;
    const t = this.ctx.currentTime;
    this.bgmGain.gain.cancelScheduledValues(t);
    this.bgmGain.gain.setValueAtTime(this.bgmGain.gain.value || 0.85, t);
    this.bgmGain.gain.linearRampToValueAtTime(0.28, t + 0.05);
    this.bgmGain.gain.linearRampToValueAtTime(0.85, t + durationSec);
  }

  // --- UI & Navigation SFX ---

  // Crisp tactile wooden-bubble button tap
  playUiTap(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 520,
      endFreq: 760,
      start: t,
      dur: 0.055,
      attack: 0.004,
      peak: 0.16,
      filterFreq: 2400
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 1040,
      start: t,
      dur: 0.045,
      attack: 0.003,
      peak: 0.07
    });
  }

  // Soft low wood tap for close / dismiss / back
  playUiBack(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 460,
      endFreq: 280,
      start: t,
      dur: 0.07,
      attack: 0.004,
      peak: 0.14,
      filterFreq: 1800
    });
  }

  playModalOpen(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.14,
      peak: 0.045,
      filterType: 'bandpass',
      freqStart: 600,
      freqEnd: 1800,
      q: 1.2
    });
    this.playTone(ctx, this.sfxGain, { type: 'sine', freq: 523.25, start: t, dur: 0.12, peak: 0.09 });
    this.playTone(ctx, this.sfxGain, { type: 'sine', freq: 783.99, start: t + 0.04, dur: 0.16, peak: 0.09 });
  }

  playModalClose(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, { type: 'sine', freq: 659.25, start: t, dur: 0.09, peak: 0.08 });
    this.playTone(ctx, this.sfxGain, { type: 'sine', freq: 440, start: t + 0.04, dur: 0.12, peak: 0.08 });
  }

  playToggle(isOn: boolean): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: isOn ? 480 : 620,
      endFreq: isOn ? 780 : 390,
      start: t,
      dur: 0.07,
      attack: 0.004,
      peak: 0.14
    });
  }

  // Crisp wooden peg tick for spin wheel crossings
  playWheelTick(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 1120,
      endFreq: 540,
      start: t,
      dur: 0.028,
      attack: 0.002,
      peak: 0.12,
      filterFreq: 2800
    });
  }

  // --- Gameplay Ball & Tube SFX ---

  // Cushion pop lift scaled subtly by lifted ball count
  playSelect(stackCount: number = 1): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const pitchScale = 1 + Math.min(4, Math.max(0, stackCount - 1)) * 0.07;

    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 360 * pitchScale,
      endFreq: 660 * pitchScale,
      start: t,
      dur: 0.075,
      attack: 0.005,
      peak: 0.18
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 720 * pitchScale,
      endFreq: 1020 * pitchScale,
      start: t + 0.01,
      dur: 0.055,
      attack: 0.004,
      peak: 0.07,
      filterFreq: 2600
    });
  }

  // Warm ceramic-glass marble clink + woody tube resonance
  playLand(stackCount: number = 1): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const pitch = 1 + Math.min(3, Math.max(0, stackCount - 1)) * 0.05;

    // Tactile tube body thud
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 210 * pitch,
      endFreq: 130 * pitch,
      start: t,
      dur: 0.075,
      attack: 0.003,
      peak: 0.18
    });
    // Glassy ceramic ping harmonics
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 920 * pitch,
      start: t,
      dur: 0.13,
      attack: 0.003,
      peak: 0.16
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 1840 * pitch,
      start: t,
      dur: 0.09,
      attack: 0.002,
      peak: 0.08,
      filterFreq: 3400
    });
  }

  // Gentle muffled wooden double-bonk on invalid move (friendly, never harsh)
  playInvalid(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 195,
      endFreq: 125,
      start: t,
      dur: 0.08,
      attack: 0.004,
      peak: 0.2,
      filterFreq: 750
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 155,
      endFreq: 98,
      start: t + 0.065,
      dur: 0.09,
      attack: 0.004,
      peak: 0.16,
      filterFreq: 650
    });
  }

  // Lush ascending celesta + harp arpeggio on completed target tube
  playCollect(comboIndex: number = 0): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const semitoneShift = Math.pow(2, Math.min(7, Math.max(0, comboIndex)) / 12);
    const freqs = [523.25, 659.25, 783.99, 987.77, 1318.51]; // Cmaj9 shimmer

    freqs.forEach((baseF, idx) => {
      const f = baseF * semitoneShift;
      const st = t + idx * 0.05;
      this.playTone(ctx, this.sfxGain!, {
        type: 'sine',
        freq: f,
        start: st,
        dur: 0.34,
        attack: 0.006,
        peak: 0.15
      });
      this.playTone(ctx, this.sfxGain!, {
        type: 'triangle',
        freq: f * 2,
        start: st,
        dur: 0.2,
        attack: 0.005,
        peak: 0.045,
        filterFreq: 4200
      });
    });
  }

  // Magical sparkle sweep on mystery (?) reveal
  playReveal(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.14,
      peak: 0.05,
      filterType: 'bandpass',
      freqStart: 1400,
      freqEnd: 3600,
      q: 3.0
    });
    [1046.5, 1318.5, 1567.98].forEach((f, i) => {
      this.playTone(ctx, this.sfxGain!, {
        type: 'sine',
        freq: f,
        start: t + i * 0.04,
        dur: 0.18,
        attack: 0.004,
        peak: 0.12
      });
    });
  }

  // Mechanical padlock latch + bright brass chime on tube unlock
  playUnlock(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.045,
      peak: 0.14,
      filterType: 'bandpass',
      freqStart: 2200,
      freqEnd: 1200,
      q: 2.2
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'triangle',
      freq: 880,
      start: t + 0.025,
      dur: 0.12,
      attack: 0.004,
      peak: 0.14,
      filterFreq: 3200
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 1318.5,
      start: t + 0.06,
      dur: 0.22,
      attack: 0.005,
      peak: 0.13
    });
  }

  // --- Booster Signatures ---

  playBoosterUndo(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.11,
      peak: 0.06,
      filterType: 'bandpass',
      freqStart: 1600,
      freqEnd: 520,
      q: 2.0
    });
    this.playTone(ctx, this.sfxGain, { type: 'sine', freq: 659.25, endFreq: 440, start: t, dur: 0.11, peak: 0.14 });
  }

  playBoosterHint(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    [880, 1174.66, 1760].forEach((f, i) => {
      this.playTone(ctx, this.sfxGain!, {
        type: 'sine',
        freq: f,
        start: t + i * 0.055,
        dur: 0.24,
        attack: 0.005,
        peak: 0.13
      });
    });
  }

  playBoosterTube(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 392,
      endFreq: 987.77,
      start: t,
      dur: 0.18,
      attack: 0.006,
      peak: 0.16
    });
    this.playTone(ctx, this.sfxGain, { type: 'triangle', freq: 1174.66, start: t + 0.1, dur: 0.22, peak: 0.12 });
  }

  playBoosterShuffle(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const st = t + i * 0.045;
      this.playNoise(ctx, this.sfxGain, {
        start: st,
        dur: 0.045,
        peak: 0.08,
        filterType: 'bandpass',
        freqStart: 900 + i * 320,
        freqEnd: 1400 + i * 320,
        q: 2.5
      });
      this.playTone(ctx, this.sfxGain, {
        type: 'triangle',
        freq: 420 + i * 95,
        start: st,
        dur: 0.055,
        peak: 0.09
      });
    }
  }

  // --- Celebrations, Rewards & Mascot ---

  playRewardClaim(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const notes = [783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((f, idx) => {
      this.playTone(ctx, this.sfxGain!, {
        type: 'sine',
        freq: f,
        start: t + idx * 0.05,
        dur: 0.25,
        attack: 0.004,
        peak: 0.14
      });
    });
  }

  playFireworkPop(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.16,
      peak: 0.09,
      filterType: 'bandpass',
      freqStart: 1200,
      freqEnd: 320,
      q: 1.3
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 140,
      endFreq: 55,
      start: t,
      dur: 0.11,
      peak: 0.14
    });
  }

  // Warm celebratory cozy fanfare on level win
  playWin(isPerfect: boolean = false): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    this.duckBGM(1.2);
    const t = ctx.currentTime;

    // Warm root support
    this.playTone(ctx, this.sfxGain, { type: 'triangle', freq: 130.81, start: t, dur: 0.85, attack: 0.02, peak: 0.15, filterFreq: 600 });
    this.playTone(ctx, this.sfxGain, { type: 'triangle', freq: 196.0, start: t + 0.36, dur: 0.65, attack: 0.02, peak: 0.13, filterFreq: 800 });

    const notes = [
      { f: 392.0, d: 0.14, off: 0.0 },
      { f: 523.25, d: 0.14, off: 0.10 },
      { f: 659.25, d: 0.16, off: 0.20 },
      { f: 783.99, d: 0.22, off: 0.30 },
      { f: 1046.5, d: 0.58, off: 0.42 }
    ];

    notes.forEach(n => {
      const st = t + n.off;
      this.playTone(ctx, this.sfxGain!, { type: 'triangle', freq: n.f, start: st, dur: n.d, attack: 0.008, peak: 0.18, filterFreq: 3200 });
      this.playTone(ctx, this.sfxGain!, { type: 'sine', freq: n.f * 2, start: st, dur: n.d * 0.85, attack: 0.008, peak: 0.06 });
    });

    if (isPerfect) {
      [1318.51, 1567.98].forEach((f, idx) => {
        this.playTone(ctx, this.sfxGain!, {
          type: 'sine',
          freq: f,
          start: t + 0.52 + idx * 0.07,
          dur: 0.42,
          attack: 0.008,
          peak: 0.11
        });
      });
    }
  }

  // Sympathetic warm descending marimba sigh on deadlock
  playDeadlock(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    this.duckBGM(0.8);
    const t = ctx.currentTime;
    const notes = [440, 392, 349.23, 261.63];
    notes.forEach((f, idx) => {
      const st = t + idx * 0.11;
      this.playTone(ctx, this.sfxGain!, {
        type: 'triangle',
        freq: f,
        start: st,
        dur: 0.22,
        attack: 0.008,
        peak: 0.14,
        filterFreq: 1400
      });
    });
  }

  // Debounced magnetic hover tick
  playHoverTick(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastHoverAt < 55) return;
    this.lastHoverAt = now;

    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 760,
      endFreq: 980,
      start: t,
      dur: 0.032,
      attack: 0.003,
      peak: 0.075
    });
  }

  // Filtered airy swoosh when beginning ball drag
  playWhoosh(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.11,
      peak: 0.065,
      filterType: 'bandpass',
      freqStart: 420,
      freqEnd: 1550,
      q: 1.5
    });
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 260,
      endFreq: 490,
      start: t,
      dur: 0.09,
      attack: 0.006,
      peak: 0.07
    });
  }

  // Soft cushion bounce follow-through
  playBounce(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playTone(ctx, this.sfxGain, {
      type: 'sine',
      freq: 350,
      endFreq: 560,
      start: t,
      dur: 0.065,
      attack: 0.004,
      peak: 0.11
    });
  }

  // Soft sleigh-bell jingle & happy chirp when tapping Capybara
  playJingle(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const notes = [
      { f: 1567.98, off: 0.0, d: 0.18 },
      { f: 1975.53, off: 0.065, d: 0.22 },
      { f: 2637.02, off: 0.13, d: 0.30 }
    ];
    notes.forEach(n => {
      const st = t + n.off;
      this.playTone(ctx, this.sfxGain!, { type: 'sine', freq: n.f, start: st, dur: n.d, attack: 0.004, peak: 0.09 });
      this.playTone(ctx, this.sfxGain!, { type: 'triangle', freq: n.f * 2.02, start: st, dur: n.d * 0.65, attack: 0.004, peak: 0.035 });
    });
  }

  // Warm campfire ignite / cozy crackle + ascending hearth chord
  playFlameIgnite(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;

    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.22,
      peak: 0.1,
      filterType: 'bandpass',
      freqStart: 320,
      freqEnd: 1100,
      q: 1.1
    });
    // Subtle ember pops
    this.playNoise(ctx, this.sfxGain, {
      start: t + 0.08,
      dur: 0.035,
      peak: 0.07,
      filterType: 'highpass',
      freqStart: 2400,
      q: 1.0
    });

    [659.25, 830.61, 987.77].forEach((f, idx) => {
      this.playTone(ctx, this.sfxGain!, {
        type: 'sine',
        freq: f,
        start: t + 0.04 + idx * 0.055,
        dur: 0.22,
        attack: 0.008,
        peak: 0.09
      });
    });
  }

  // Brighter ascending flare when streak campfire levels up on Victory
  playFlameLevelUp(): void {
    const ctx = this.initSfxCtx();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.playNoise(ctx, this.sfxGain, {
      start: t,
      dur: 0.26,
      peak: 0.11,
      filterType: 'bandpass',
      freqStart: 400,
      freqEnd: 2000,
      q: 1.2
    });
    const notes = [
      { f: 523.25, off: 0.0, d: 0.16 },
      { f: 659.25, off: 0.065, d: 0.18 },
      { f: 783.99, off: 0.13, d: 0.20 },
      { f: 1046.5, off: 0.20, d: 0.36 }
    ];
    notes.forEach(n => {
      const st = t + n.off;
      this.playTone(ctx, this.sfxGain!, { type: 'triangle', freq: n.f, start: st, dur: n.d, attack: 0.006, peak: 0.13 });
      this.playTone(ctx, this.sfxGain!, { type: 'sine', freq: n.f * 1.5, start: st, dur: n.d * 0.8, attack: 0.006, peak: 0.06 });
    });
  }

  // --- Adaptive Multi-Voice Cozy BGM ---

  public setBGMMode(mood: BgmMood): void {
    this.bgmMood = mood;
  }

  startBGM(mood: BgmMood = this.bgmMood): void {
    this.bgmMood = mood;
    if (this.bgmTimer !== null || !this.musicEnabled) return;
    if (typeof window === 'undefined') return;

    // 4-bar cozy chord progression: Cmaj7 -> Am7 -> Fmaj7 -> G6 (16 steps = 4 beats per bar, 2 bars per loop cycle of 32 steps)
    const chords: number[][] = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 329.63]  // G6
    ];
    const bassRoots = [130.81, 110.0, 87.31, 98.0];
    // 32-step melodic phrase (indices into C major pentatonic [C5, D5, E5, G5, A5, C6], -1 = rest)
    const penta = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const melodyPlay = [
      2, -1, 3, 4,  3, -1, 2, 0,
      4, -1, 2, 1,  0, -1, 1, -1,
      3, -1, 4, 5,  4, -1, 3, 2,
      1, -1, 2, 3,  2, -1, 0, -1
    ];
    const melodyHome = [
      0, -1, 2, -1, 3, 2, 1, -1,
      2, -1, 4, -1, 3, -1, 2, -1,
      0, -1, 3, -1, 4, 3, 2, -1,
      1, -1, 2, 1,  0, -1, -1, -1
    ];

    this.bgmTimer = window.setInterval(() => {
      if (!this.musicEnabled) return;
      const ctx = this.ensureGraph(false);
      if (!ctx || !this.bgmGain || ctx.state !== 'running') return;

      const step = this.bgmStep % 32;
      const barIdx = Math.floor(step / 8) % 4;
      const stepInBar = step % 8;
      const t = ctx.currentTime;
      const isWinter = this.bgmMood === 'winter';
      const isHome = this.bgmMood === 'home';

      // 1. Soft felt electric-piano pad chord on downbeat of each bar
      if (stepInBar === 0) {
        const chord = chords[barIdx];
        chord.forEach((f, idx) => {
          this.playTone(ctx, this.bgmGain!, {
            type: isWinter ? 'sine' : 'triangle',
            freq: f,
            start: t + idx * 0.025,
            dur: 2.1,
            attack: 0.14,
            peak: isHome ? 0.024 : 0.02,
            filterFreq: isWinter ? 2200 : 1200
          });
        });
        // Warm sub-bass pulse
        this.playTone(ctx, this.bgmGain, {
          type: 'sine',
          freq: bassRoots[barIdx],
          start: t,
          dur: 1.6,
          attack: 0.08,
          peak: 0.042
        });
      } else if (stepInBar === 4) {
        // Gentle mid-bar bass breath
        this.playTone(ctx, this.bgmGain, {
          type: 'sine',
          freq: bassRoots[barIdx] * 1.5,
          start: t,
          dur: 0.75,
          attack: 0.05,
          peak: 0.024
        });
      }

      // 2. Expressive kalimba / celesta melody note
      const melArray = isHome ? melodyHome : melodyPlay;
      const noteIdx = melArray[step];
      if (noteIdx >= 0) {
        const f = penta[noteIdx] * (isWinter ? 1.0 : 0.5);
        this.playTone(ctx, this.bgmGain, {
          type: 'sine',
          freq: f,
          start: t,
          dur: isWinter ? 0.65 : 0.52,
          attack: 0.015,
          peak: isWinter ? 0.045 : 0.055
        });
        if (isWinter) {
          // Subtle music-box bell overtone in Winter mode
          this.playTone(ctx, this.bgmGain, {
            type: 'triangle',
            freq: f * 2,
            start: t,
            dur: 0.35,
            attack: 0.01,
            peak: 0.018,
            filterFreq: 3600
          });
        }
      }

      this.bgmStep++;
    }, 340);
  }

  stopBGM(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

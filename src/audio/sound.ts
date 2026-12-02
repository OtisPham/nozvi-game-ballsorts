// GDD §6: Procedural Web Audio API Sound Synthesizer.
// Pure TypeScript — zero external asset dependencies.

export class SoundManager {
  private ctx: AudioContext | null = null;
  public enabled: boolean = true;
  public musicEnabled: boolean = true;
  private bgmTimer: number | null = null;
  private bgmStep: number = 0;

  constructor(enabled: boolean = true, musicEnabled: boolean = true) {
    this.enabled = enabled;
    this.musicEnabled = musicEnabled;
  }

  private initCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // Soft pop tick on ball select
  playSelect(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const t = ctx.currentTime;
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(580, t + 0.05);

    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  // Glassy landing clink
  playLand(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(880, t);
    osc2.frequency.setValueAtTime(1760, t);

    gain.gain.setValueAtTime(0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.13);
    osc2.stop(t + 0.13);
  }

  // Invalid move dull thud
  playInvalid(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.12);

    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  // Ascending chime chord on target collection
  playCollect(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + idx * 0.06;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, st);

      gain.gain.setValueAtTime(0.18, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + 0.36);
    });
  }

  // Sparkle ping on mystery reveal
  playReveal(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1200, t);
    osc.frequency.exponentialRampToValueAtTime(2400, t + 0.15);

    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.21);
  }

  // Metallic click on tube unlock
  playUnlock(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(400, t + 0.1);

    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  // Warm celebratory fanfare on level win
  playWin(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Chords: G4, C5, E5, G5
    const notes = [
      { f: 392.0, d: 0.12, off: 0.0 },
      { f: 523.25, d: 0.12, off: 0.12 },
      { f: 659.25, d: 0.14, off: 0.24 },
      { f: 783.99, d: 0.45, off: 0.38 }
    ];

    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + n.off;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.f, st);

      gain.gain.setValueAtTime(0.22, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + n.d);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + n.d + 0.02);
    });
  }

  // Descending dull tone on deadlock/fail
  playDeadlock(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [440, 392, 349.23, 293.66]; // A4, G4, F4, D4

    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + idx * 0.1;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, st);

      gain.gain.setValueAtTime(0.18, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + 0.2);
    });
  }

  // Tiny soft tick when dragging over a valid destination tube
  playHoverTick(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.03);
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  // Soft airy swoosh when starting drag
  playWhoosh(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(480, t + 0.08);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  // Warm squishy pop on ball landing
  playBounce(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.06);
    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  // Gentle chill pentatonic kalimba ambient BGM loop
  startBGM(): void {
    if (this.bgmTimer !== null || !this.enabled || !this.musicEnabled) return;
    // C major pentatonic warm notes (C4, D4, E4, G4, A4, C5, E5)
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 659.25];
    const pattern = [0, 2, 4, 5, 3, 4, 2, 1, 0, 3, 5, 6, 4, 3, 2, 1];

    this.bgmTimer = window.setInterval(() => {
      if (!this.enabled || !this.musicEnabled) return;
      const ctx = this.initCtx();
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const f = scale[pattern[this.bgmStep % pattern.length]];
      this.bgmStep++;

      const osc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const gain = ctx.createGain();
      const subGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(f * 0.5, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.56);

      subGain.gain.setValueAtTime(0.001, t);
      subGain.gain.linearRampToValueAtTime(0.055, t + 0.05);
      subGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.56);

      osc.connect(gain);
      subOsc.connect(subGain);
      gain.connect(ctx.destination);
      subGain.connect(ctx.destination);
      osc.start(t);
      subOsc.start(t);
      osc.stop(t + 0.58);
      subOsc.stop(t + 0.58);
    }, 620);
  }

  stopBGM(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // Soft festive bell jingle when tapping the Noel Capybara mascot
  playJingle(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [
      { f: 1567.98, off: 0.0, d: 0.16 }, // G6
      { f: 1975.53, off: 0.07, d: 0.20 }, // B6
      { f: 2637.02, off: 0.14, d: 0.28 }  // E7
    ];
    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + n.off;

      osc.type = 'sine';
      overtone.type = 'triangle';
      osc.frequency.setValueAtTime(n.f, st);
      overtone.frequency.setValueAtTime(n.f * 2, st);

      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.11, st + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + n.d);

      osc.connect(gain);
      overtone.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      overtone.start(st);
      osc.stop(st + n.d + 0.02);
      overtone.stop(st + n.d + 0.02);
    });
  }

  // Warm campfire ignite / cozy crackle + ascending chime
  playFlameIgnite(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Warm low whoosh sweep
    const sweepOsc = ctx.createOscillator();
    const sweepGain = ctx.createGain();
    sweepOsc.type = 'triangle';
    sweepOsc.frequency.setValueAtTime(160, t);
    sweepOsc.frequency.exponentialRampToValueAtTime(420, t + 0.14);
    sweepGain.gain.setValueAtTime(0.001, t);
    sweepGain.gain.linearRampToValueAtTime(0.14, t + 0.03);
    sweepGain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    sweepOsc.connect(sweepGain);
    sweepGain.connect(ctx.destination);
    sweepOsc.start(t);
    sweepOsc.stop(t + 0.2);

    // Gentle warm ember sparkle notes (E5 -> G#5 -> B5)
    const notes = [
      { f: 659.25, off: 0.04, d: 0.14 },
      { f: 830.61, off: 0.10, d: 0.18 },
      { f: 987.77, off: 0.16, d: 0.24 }
    ];
    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + n.off;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.09, st + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + n.d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + n.d + 0.02);
    });
  }

  // Brighter ascending flare when streak campfire levels up on Victory
  playFlameLevelUp(): void {
    const ctx = this.initCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [
      { f: 523.25, off: 0.0, d: 0.14 },  // C5
      { f: 659.25, off: 0.07, d: 0.16 }, // E5
      { f: 783.99, off: 0.14, d: 0.18 }, // G5
      { f: 1046.5, off: 0.22, d: 0.34 }  // C6
    ];
    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + n.off;
      osc.type = 'triangle';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(n.f, st);
      overtone.frequency.setValueAtTime(n.f * 1.5, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.13, st + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + n.d);
      osc.connect(gain);
      overtone.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      overtone.start(st);
      osc.stop(st + n.d + 0.02);
      overtone.stop(st + n.d + 0.02);
    });
  }
}

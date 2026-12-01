// All sound is generated in code with the Web Audio API: no audio files, nothing to license.

const PREF_KEY = "chaos-pendulum:audio";

interface Prefs {
  sfx: boolean;
  music: boolean;
}

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw) return { sfx: true, music: false, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return { sfx: true, music: false };
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicTimer: number | null = null;
  private plinkTimer: number | null = null;
  private chordIndex = 0;
  prefs: Prefs = loadPrefs();

  private save(): void {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(this.prefs));
    } catch {
      /* ignore */
    }
  }

  /** Must be called from a user gesture before anything can play. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (this.prefs.music && this.musicTimer === null) this.startMusic();
  }

  setSfx(on: boolean): void {
    this.prefs.sfx = on;
    this.save();
  }

  setMusic(on: boolean): void {
    this.prefs.music = on;
    this.save();
    if (on) {
      this.unlock();
      this.startMusic();
    } else this.stopMusic();
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, bus?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus ?? this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  click(): void {
    if (!this.prefs.sfx) return;
    this.tone(880, 0.07, "sine", 0.12);
  }

  tick(): void {
    if (!this.prefs.sfx) return;
    this.tone(1320, 0.05, "triangle", 0.06);
  }

  correct(): void {
    if (!this.prefs.sfx) return;
    this.tone(659.25, 0.35, "sine", 0.16);
    this.tone(987.77, 0.5, "sine", 0.14, 0.09);
    this.tone(1318.5, 0.6, "sine", 0.08, 0.18);
  }

  wrong(): void {
    if (!this.prefs.sfx) return;
    this.tone(196, 0.35, "triangle", 0.18);
    this.tone(146.83, 0.5, "triangle", 0.14, 0.12);
  }

  whoosh(): void {
    if (!this.prefs.sfx || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 1.2;
    const t = ctx.currentTime;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.55);
    const g = ctx.createGain();
    g.gain.value = 0.12;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  // ---- Generative ambient music: slow minor pads plus sparse pentatonic plinks. ----

  private startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.musicTimer !== null) return;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.0001;
    this.musicBus.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + 2);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400;
    // Simple feedback echo for space.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    delay.connect(fb).connect(delay);
    this.musicBus.connect(lp);
    lp.connect(this.master);
    lp.connect(delay);
    delay.connect(this.master);
    this.playChord();
    this.musicTimer = window.setInterval(() => this.playChord(), 7000);
    const plink = () => {
      this.playPlink();
      this.plinkTimer = window.setTimeout(plink, 900 + Math.random() * 2200);
    };
    this.plinkTimer = window.setTimeout(plink, 1500);
  }

  private stopMusic(): void {
    if (this.musicTimer !== null) clearInterval(this.musicTimer);
    if (this.plinkTimer !== null) clearTimeout(this.plinkTimer);
    this.musicTimer = null;
    this.plinkTimer = null;
    const bus = this.musicBus;
    if (bus && this.ctx) {
      bus.gain.cancelScheduledValues(this.ctx.currentTime);
      bus.gain.setValueAtTime(bus.gain.value, this.ctx.currentTime);
      bus.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 1.2);
      setTimeout(() => bus.disconnect(), 1500);
    }
    this.musicBus = null;
  }

  private playChord(): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;
    // A minor, F major, C major, E minor, voiced low.
    const chords = [
      [110, 164.81, 220, 261.63],
      [87.31, 130.81, 174.61, 220],
      [98, 146.83, 196, 246.94],
      [82.41, 123.47, 164.81, 196],
    ];
    const notes = chords[this.chordIndex++ % chords.length];
    const t = ctx.currentTime;
    for (const f of notes) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.value = f;
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.05, t + 2.5);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 8.5);
        o.connect(g).connect(bus);
        o.start(t);
        o.stop(t + 9);
      }
    }
  }

  private playPlink(): void {
    if (!this.musicBus) return;
    const scale = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const f = scale[Math.floor(Math.random() * scale.length)];
    this.tone(f, 1.6, "sine", 0.05, 0, this.musicBus);
  }
}

export const audio = new SoundEngine();

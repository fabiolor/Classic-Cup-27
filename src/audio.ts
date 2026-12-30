import type { GameEvent } from './sim/types';

/** All sound is synthesised: no asset files, no licences. */
export class Sound {
  private c: AudioContext | null = null;
  private crowd!: GainNode;
  private noise!: AudioBuffer;
  private out!: GainNode;
  muted = false;

  start() {
    if (this.c) { void this.c.resume(); return; }
    try { this.c = new AudioContext(); } catch { return; }
    const c = this.c;
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.7; this.out.connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.5;
    this.crowd = c.createGain(); this.crowd.gain.value = 0.05;
    s.connect(f).connect(this.crowd).connect(this.out); s.start();
  }
  toggle() { this.muted = !this.muted; if (this.c) this.out.gain.value = this.muted ? 0 : 0.7; return this.muted; }

  /** 0..1 excitement, driven by how close the ball is to a goal. */
  mood(v: number) { if (this.c) this.crowd.gain.setTargetAtTime(0.035 + v * 0.1, this.c.currentTime, 0.4); }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine') {
    const c = this.c!, o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur);
  }
  private burst(freq: number, dur: number, vol: number, attack = 0.005) {
    const c = this.c!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.7;
    g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * 2); s.stop(t + dur);
  }
  private whistle(dur: number, at = 0) {
    setTimeout(() => { this.tone(2350, 2300, dur, 0.09, 'square'); this.tone(2420, 2380, dur, 0.07, 'square'); }, at);
  }

  play(e: GameEvent) {
    if (!this.c) return;
    const p = e.power ?? 0;
    switch (e.kind) {
      case 'kick': this.tone(150 + p * 3, 45, 0.13, Math.min(0.9, 0.18 + p * 0.028)); this.burst(1700, 0.05, Math.min(0.5, p * 0.016)); break;
      case 'touch': this.tone(170, 80, 0.06, Math.min(0.2, 0.05 + p * 0.012)); break;
      case 'bounce': this.tone(120, 55, 0.09, Math.min(0.35, p * 0.03)); break;
      case 'splash': this.burst(900, 0.28, Math.min(0.45, 0.1 + p * 0.025), 0.01); this.burst(2600, 0.16, Math.min(0.25, p * 0.016)); break;
      case 'post': this.tone(880, 860, 0.7, 0.35, 'triangle'); this.tone(2210, 2190, 0.4, 0.12); this.burst(700, 1.3, 0.35, 0.12); break;
      case 'save': case 'catch': this.tone(220, 90, 0.1, 0.35); if (e.kind === 'save') this.burst(620, 1.4, 0.4, 0.1); break;
      case 'tackle': this.burst(420, 0.16, 0.3); this.tone(130, 60, 0.1, 0.3); break;
      case 'dash': this.burst(1100, 0.22, 0.16, 0.03); break;
      case 'spent': for (const d of [600, 1150, 1700]) setTimeout(() => this.burst(1500, 0.28, 0.07, 0.12), d); break;
      case 'flock': for (let i = 0; i < 16; i++) setTimeout(() => { const f = 2500 + Math.random() * 1500; this.tone(f, f * (Math.random() < 0.5 ? 1.35 : 0.75), 0.07, 0.035); }, i * 260 + Math.random() * 200); break;
      case 'bird': this.tone(140, 60, 0.12, 0.5); this.tone(1900, 480, 0.38, 0.14, 'sawtooth'); this.burst(2600, 0.25, 0.2); this.burst(640, 1.6, 0.35, 0.2); break;
      case 'ref':
        this.tone(130, 50, 0.14, e.text === 'bump' ? 0.25 : 0.55);
        if (e.text === 'belly') { this.tone(95, 190, 0.22, 0.4); break; } // boing
        if (e.text !== 'bump') { this.burst(700, 1.5, 0.45, 0.15); this.tone(2350, 900, 0.5, 0.06, 'square'); } // the whistle, half swallowed
        if (e.text === 'ko') for (let i = 0; i < 9; i++) setTimeout(() => this.tone(3000, 3900, 0.06, 0.03), 700 + i * 330);
        break;
      case 'fooled': this.burst(900, 0.8, 0.22, 0.15); break;
      case 'goal': this.burst(560, 4.2, 1.3, 0.15); this.burst(1150, 3.4, 0.6, 0.25); break;
      case 'whistle': if (p >= 2) { this.whistle(0.3); this.whistle(0.3, 420); this.whistle(0.8, 840); } else this.whistle(0.4 * Math.max(0.6, p)); break;
    }
  }
}

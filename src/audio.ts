import type { GameEvent } from './sim/types';
import type { Match } from './sim/match';
import { PITCH } from './sim/constants';
import { clamp } from './sim/math';
import { Commentary, Line } from './commentary';
import { RATE, Syllable, speak, vowels } from './voice';

/** Everything in src/sounds, by name. Several numbered takes of one sound take turns. See SUONI.md for where they come from. */
const FILES = import.meta.glob('./sounds/*.mp3', { query: '?inline', import: 'default', eager: true }) as Record<string, string>;
const PAD = 0.12; // loops are written this much longer at both ends (scripts/sounds.py)
/** Their true length in seconds: MP3 adds a little silence at the ends, and not every browser removes it. */
const LOOPS: Record<string, number> = { 'loop-calm': 13, 'loop-hot': 10, 'loop-rain': 9, 'loop-chant-1': 8, 'loop-chant-2': 7.04 };

/** Volumes, all in one place. */
export const MIX = {
  top: 0.8, // after the limiter: room for what slips through it
  master: 0.85, fx: 0.9, crowd: 0.62, voice: 0.95, rain: 0.3,
  duck: 0.72, // the crowd under the commentator
  chant: [18, 40], // seconds of quiet between one chant and the next
  hush: 420, // Hz: what is left of the stadium while somebody takes aim
};

export class Sound {
  private c: AudioContext | null = null;
  private out!: GainNode; private fx!: GainNode; private crowd!: GainNode; private veil!: BiquadFilterNode; private booth!: GainNode; private under!: GainNode;
  private takes: Record<string, AudioBuffer[]> = {}; private last: Record<string, number> = {};
  private beds: Record<string, GainNode> = {};
  private talk: { g: GainNode; last: AudioBufferSourceNode | null } | null = null;
  private slow = false; private beat = 0; private chantIn = 12; private chanting: { g: GainNode; src: AudioBufferSourceNode; left: number } | null = null;
  private storm = 9;
  readonly commentary = new Commentary(); private warm = new Commentary();
  plain = false; // vowels alone, for whoever likes the voice without consonants
  muted = false; mute = false; // everything; the commentator alone

  /** Must be called from a click or a key: browsers keep quiet until then. */
  start() {
    if (this.c) { void this.c.resume(); return; }
    try { this.c = new AudioContext(); } catch { return; }
    const c = this.c, gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 12; limit.attack.value = 0.001; limit.release.value = 0.18; limit.connect(gain(MIX.top, c.destination));
    this.out = gain(this.muted ? 0 : MIX.master, limit); this.fx = gain(MIX.fx, this.out);
    this.under = gain(1, this.out); this.veil = c.createBiquadFilter(); this.veil.type = 'lowpass'; this.veil.frequency.value = 18000; this.veil.Q.value = 0.4; this.veil.connect(this.under);
    this.crowd = gain(MIX.crowd, this.veil);
    // The booth: a microphone with no bass and a touch of bite, over the stadium's loudspeakers.
    const low = c.createBiquadFilter(); low.type = 'highpass'; low.frequency.value = 170; const bite = c.createBiquadFilter(); bite.type = 'peaking'; bite.frequency.value = 2600; bite.gain.value = 4;
    const echo = c.createDelay(0.5); echo.delayTime.value = 0.13; const back = gain(0.1, this.out);
    this.booth = gain(this.mute ? 0 : MIX.voice, low); low.connect(bite); bite.connect(this.out); bite.connect(echo); echo.connect(back);
    void this.load();
  }

  private async load() {
    const c = this.c!;
    await Promise.all(Object.keys(FILES).map(async (path) => {
      try {
        const bin = atob(FILES[path].split(',')[1]), a = new Uint8Array(bin.length); for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i);
        const name = path.split('/').pop()!.replace('.mp3', ''), b = await c.decodeAudioData(a.buffer);
        (this.takes[name.startsWith('loop') ? name : name.replace(/-\d+$/, '')] ??= []).push(b);
      } catch { /* one sound less */ }
    }));
    for (let i = 0; i < 4; i++) speak(this.warm.line('hello').say, Math.random); // the first lines are slow to make: not during play
    for (const n of ['loop-calm', 'loop-hot', 'loop-rain']) this.beds[n] = this.loop(n, n === 'loop-rain' ? this.under : this.crowd, 0)?.g as GainNode;
  }
  get ready() { return !!this.beds['loop-calm']; }

  private loop(name: string, to: AudioNode, vol: number) {
    const b = this.takes[name]?.[0], c = this.c!; if (!b) return null;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; s.loopStart = PAD / 2; s.loopEnd = PAD / 2 + LOOPS[name]; g.gain.value = vol;
    s.connect(g).connect(to); s.start(0, PAD / 2); return { g, src: s };
  }

  toggle() { this.muted = !this.muted; this.to(this.out?.gain, this.muted ? 0 : MIX.master, 0.03); return this.muted; }
  /** The commentator alone. */
  hush() { this.mute = !this.mute; this.to(this.booth?.gain, this.mute ? 0 : MIX.voice, 0.03); if (this.mute) this.shut(); return this.mute; }
  private to(p: AudioParam | undefined, v: number, t: number) { if (this.c && p) p.setTargetAtTime(v, this.c.currentTime, t); }

  /** One sound. `rate` is its pitch, `at` seconds from now. */
  private hit(name: string, vol: number, o: { rate?: number; at?: number; to?: AudioNode; loose?: number } = {}) {
    const all = this.takes[name], c = this.c; if (!all?.length || !c || vol < 0.01) return;
    let i = Math.floor(Math.random() * all.length); if (all.length > 1 && i === this.last[name]) i = (i + 1) % all.length; this.last[name] = i; // never the same take twice
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = all[i]; g.gain.value = vol;
    s.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * (o.loose ?? 0.1)) * (this.slow && !o.to ? 0.7 : 1);
    s.connect(g).connect(o.to ?? this.fx); s.start(c.currentTime + (o.at ?? 0));
  }
  private people(name: string, vol: number, at = 0) { this.hit(name, vol, { to: this.crowd, at, loose: 0.06 }); }

  /** What the commentator says, cutting himself short if he has to. */
  say(l: Line | null) {
    const c = this.c; if (!l || !c || this.mute || this.muted) return;
    this.shut();
    const g = c.createGain(), t: { g: GainNode; last: AudioBufferSourceNode | null } = { g, last: null }; g.connect(this.booth); this.talk = t; this.to(this.under.gain, MIX.duck, 0.05);
    // Long lines are made a breath at a time, so that the picture never waits for the voice.
    const parts: Syllable[][] = [[]]; for (const y of l.say) { parts[parts.length - 1].push(y); if ((y.rest ?? 0) >= 0.1) parts.push([]); }
    let at = c.currentTime; const next = () => {
      const part = parts.shift(); if (this.talk !== t || !part?.length) return;
      const x = speak(this.plain ? vowels(part) : part, Math.random), b = c.createBuffer(1, x.length, RATE), s = c.createBufferSource(); b.getChannelData(0).set(x); s.buffer = b; s.connect(g);
      at = Math.max(at, c.currentTime); s.start(at); at += x.length / RATE; t.last = s; if (parts[0]?.length) setTimeout(next, 60);
      s.onended = () => { if (this.talk === t && t.last === s) { this.talk = null; this.to(this.under.gain, 1, 0.25); } };
    };
    next();
  }
  shut() { const t = this.talk, c = this.c; if (!t || !c) return; t.g.gain.setTargetAtTime(0, c.currentTime, 0.012); setTimeout(() => t.g.disconnect(), 90); this.talk = null; this.to(this.under.gain, 1, 0.25); }

  private stopChant(fade = 0.5) { const h = this.chanting, c = this.c; if (!h || !c) return; h.g.gain.setTargetAtTime(0, c.currentTime, fade); h.src.stop(c.currentTime + fade * 5); this.chanting = null; this.chantIn = MIX.chant[0] + Math.random() * (MIX.chant[1] - MIX.chant[0]); }

  /** Called every frame. `m` is null when nobody is playing. */
  update(m: Match | null, dt: number, paused: boolean) {
    if (!this.c) return;
    if (!m || paused) {
      for (const n in this.beds) this.to(this.beds[n]?.gain, m && n === 'loop-calm' ? 0.25 : 0, 0.3);
      this.stopChant(0.2); return;
    }
    const near = clamp(Math.abs(m.ball.p.x) / PITCH.hx - 0.35, 0, 0.65) / 0.65, heat = m.phase === 'play' ? Math.max(this.commentary.heat(m), near * 0.5) : 0.2;
    this.slow = m.timescale < 1;
    this.to(this.beds['loop-calm']?.gain, 0.62 - heat * 0.2, 0.5); this.to(this.beds['loop-hot']?.gain, heat ** 1.5 * 0.85, heat > 0.5 ? 0.35 : 0.8);
    this.to(this.beds['loop-rain']?.gain, m.weather.rain * MIX.rain, 0.6);
    this.to(this.veil.frequency, this.slow ? MIX.hush : 18000, this.slow ? 0.06 : 0.12); // the world holds its breath
    if (this.slow) { this.beat -= dt; if (this.beat <= 0) { this.beat = 0.62; this.hit('heart', 0.8, { rate: 1.43, loose: 0 }); } } else this.beat = 0.1;
    // Chants start when nothing is happening, and die when something does.
    if (this.chanting) { this.chanting.left -= dt; if (this.chanting.left < 0 || heat > 0.75) this.stopChant(heat > 0.75 ? 0.25 : 0.7); }
    else if ((this.chantIn -= dt) < 0 && heat < 0.4 && m.phase === 'play') {
      const n = Math.random() < 0.5 ? 'loop-chant-1' : 'loop-chant-2', l = this.loop(n, this.crowd, 0);
      if (l) { this.chanting = { ...l, left: LOOPS[n] * (Math.random() < 0.5 ? 2 : 3) - 1 }; this.to(l.g.gain, 0.42, 0.8); }
    }
    if (m.weather.rain > 0.5 && (this.storm -= dt) < 0) { this.storm = 25 + Math.random() * 40; this.hit('thunder', 0.4, { loose: 0.3 }); }
    if (!this.mute) this.say(this.commentary.tick(m, dt));
  }

  /** New match. */
  begin() { this.commentary.reset(); this.stopChant(0.1); this.chantIn = 9 + Math.random() * 8; this.storm = 6 + Math.random() * 10; }

  play(e: GameEvent, m?: Match) {
    if (!this.c) return;
    const p = e.power ?? 0;
    if (m && !this.mute) this.say(this.commentary.hear(e, m));
    switch (e.kind) {
      case 'kick': if (p > 17) this.hit('boot', clamp(p / 28, 0.6, 1)); else this.hit('kick', clamp(0.25 + p / 26, 0.3, 0.85), { rate: 1.08 - p * 0.006 }); break;
      case 'touch': this.hit('touch', clamp(0.12 + p * 0.03, 0.12, 0.4)); break;
      case 'bounce': this.hit('bounce', clamp(p * 0.06, 0.08, 0.55), { rate: 1.12 - clamp(p, 0, 12) * 0.018 }); break;
      case 'splash': this.hit('splash', clamp(0.2 + p * 0.04, 0.2, 0.75)); break;
      case 'post': this.hit('post', clamp(0.35 + p * 0.03, 0.4, 0.9)); if (!m || m.phase === 'play') this.people('ooh', 1, 0.12); break;
      case 'save': this.hit('glove', 0.8); this.people('ooh', 0.8, 0.1); this.people('clap', 0.4, 0.9); break;
      case 'catch': this.hit('glove', 0.55); break;
      case 'head': this.hit('touch', 0.55, { rate: 0.85 }); break;
      case 'tackle': this.hit('tackle', p >= 8 ? 0.8 : 0.55); if (p >= 8) this.people('gasp', 0.35, 0.05); break;
      case 'slide': this.hit(e.text === 'ice' ? 'ice' : e.text === 'mud' ? 'squish' : 'slide', 0.6); if (e.text === 'mud') this.hit('slide', 0.35, { rate: 0.8 }); break;
      case 'foul': this.people('boo', 0.75, 0.25); break;
      case 'dash': this.hit('run', 0.45); break;
      case 'spent': this.hit('pant', 0.3, { at: 0.5 }); break;
      case 'fooled': this.people('gasp', 0.5, 0.05); break;
      case 'shot': this.people('gasp', p ? 0.75 : 0.45); break;
      case 'out': if (m && Math.abs(m.ball.p.x) > PITCH.hx - 1 && Math.abs(m.ball.p.z) < 9) this.people('ooh', 0.6); break;
      case 'flock': this.hit('flock', 0.4); this.hit('flock', 0.3, { at: 1.6 }); break;
      case 'bird': this.hit('squawk', 0.8); this.hit('touch', 0.5); this.people('laugh', 0.8, 0.45); break;
      case 'ref':
        if (e.text === 'bump') { this.hit('touch', 0.35, { rate: 0.8 }); break; }
        if (e.text === 'belly') { this.hit('boing', 0.75); break; }
        this.hit('fall', 0.85); this.people('laugh', 1, 0.35); break;
      case 'goal': this.stopChant(0.1); this.hit('net', 0.7); this.people('roar', 1.25); this.people('clap', 0.5, 4); break;
      case 'whistle': if (p >= 2) { this.hit('whistle', 0.4, { loose: 0.02 }); this.hit('whistle', 0.4, { at: 0.45, loose: 0.02 }); this.hit('longwhistle', 0.45, { at: 0.95, loose: 0.02 }); this.people('clap', 0.8, 1); } else this.hit(p < 1 ? 'whistle' : 'longwhistle', 0.4, { loose: 0.03 }); break;
    }
  }

  /** The bench in the menu: one button, one sound. */
  try(name: string) {
    const E: Record<string, () => void> = {
      calm: () => this.sample('loop-calm'), hot: () => this.sample('loop-hot'), 'chant-1': () => this.sample('loop-chant-1'), 'chant-2': () => this.sample('loop-chant-2'), rain: () => this.sample('loop-rain', this.under),
    };
    if (E[name]) E[name](); else if (this.takes[name]) (['roar', 'ooh', 'boo', 'laugh', 'gasp', 'clap'].includes(name) ? this.people(name, 1) : this.hit(name, 0.8));
  }
  private sample(n: string, to: AudioNode = this.crowd) { this.stopSample(); const l = this.loop(n, to, 0); if (!l) return; this.to(l.g.gain, 0.8, 0.1); this.bench = l; const c = this.c!; l.g.gain.setTargetAtTime(0, c.currentTime + 7, 0.3); l.src.stop(c.currentTime + 9); }
  private bench: { g: GainNode; src: AudioBufferSourceNode } | null = null;
  stopSample() { if (this.bench && this.c) { this.bench.g.gain.cancelScheduledValues(0); this.to(this.bench.g.gain, 0, 0.05); this.bench = null; } this.shut(); }
}

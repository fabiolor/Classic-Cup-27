import { PITCH } from './sim/constants';
import { clamp, hyp, lerp, rng } from './sim/math';
import { Match, dirOf } from './sim/match';
import type { GameEvent } from './sim/types';
import { Syllable, Vowel, seconds } from './voice';

/**
 * What the commentator says, and how. The language does not exist, but it is always the same one: a player, a team or a
 * goal has its own word, so with time you get to recognise them. Meaning is carried by pitch, pace and loudness.
 */
export const TALK = {
  low: 128, high: 270, // Hz, midfield chatter and ball in the box
  slow: 0.135, fast: 0.082, // seconds a syllable
  gap: [2.6, 6.5], close: [0.12, 0.4], // silence between two lines, far from goal and near it
  far: 34, near: 13, // metres from goal where he starts to warm up, and where he is beside himself
  miss: 3, // metres from the post, for a shot worth a groan
};

/** Moods, as [first pitch, last pitch, seconds a syllable, loudness, push]. */
export type Mood = 'chat' | 'rise' | 'shot' | 'goal' | 'ooh' | 'angry' | 'laugh' | 'gasp' | 'end' | 'hello';
/** `rank` decides who interrupts whom: only something more important cuts a line short. */
export interface Line { mood: Mood; rank: number; say: Syllable[] }

const RANK: Record<Mood, number> = { chat: 0, rise: 1, hello: 2, shot: 3, gasp: 3, angry: 4, ooh: 4, laugh: 5, end: 6, goal: 7 };
// Words are written the way they sound. A dash would only slow him down.
const WORDS = {
  goal: 'zuba', teams: ['taliro', 'panòja'], corner: 'kiribì', penalty: 'dezumbà', foul: 'makebù', rain: 'plubi', end: 'finokà',
  filler: ['zo', 'ke', 'lu', 'bo', 'ze', 'dolu', 'femi', 'gibo', 'lavu', 'nopi', 'resu', 'sidu', 'tuvo', 'vuma', 'zeki', 'mobe', 'poluda', 'rikeno', 'badulo', 'temiga'],
};
const START = ['b', 'd', 'g', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'z', 'f', 'j'], VOWELS: Vowel[] = ['a', 'a', 'e', 'i', 'o', 'o', 'u'];

/** "kasto" -> ka, s, to: only open syllables, anything else is dropped, like a man speaking too fast. */
export function split(word: string): [string, Vowel, boolean][] {
  const out: [string, Vowel, boolean][] = [], plain: Record<string, Vowel> = { à: 'a', è: 'e', ì: 'i', ò: 'o', ù: 'u' };
  let c = '';
  for (const ch of word) { const v = plain[ch] ?? ch; if ('aeiou'.includes(v)) { out.push([c, v as Vowel, ch !== v]); c = ''; } else c = ch; }
  if (!out.some((s) => s[2])) out[Math.max(0, out.length - 2)][2] = true; // stress on the last but one, as it should be
  return out;
}

export class Commentary {
  private rand = rng((Date.now() & 0xffff) + 1);
  private names: string[] = [];
  private until = 0; private rank = 0; private wait = 1.5; private now = 0;
  private who = -1; private shotAt = -99; private shooter = -1; private queue: { at: number; line: () => Line }[] = [];
  private talked = 0;
  constructor(seed?: number) {
    if (seed !== undefined) this.rand = rng(seed);
    const r = rng(2027); // everybody keeps his name from one match to the next
    while (this.names.length < 22) { const n = Array.from({ length: r() < 0.6 ? 2 : 3 }, () => START[Math.floor(r() * START.length)] + VOWELS[Math.floor(r() * VOWELS.length)]).join(''); if (!this.names.includes(n)) this.names.push(n); }
  }
  name(id: number) { return this.names[id % this.names.length]; }
  reset() { this.until = this.rank = 0; this.wait = 1.5; this.who = -1; this.shotAt = -99; this.queue = []; this.now = 0; }
  private pick<T>(a: readonly T[]) { return a[Math.floor(this.rand() * a.length)]; }
  private between(a: number, b: number) { return lerp(a, b, this.rand()); }

  /** Words spoken along a line of pitch. `curve` runs from 0 to 1 over the line and multiplies the pitch. */
  private phrase(words: string[], pitch: number, pace: number, loud: number, push: number, curve: (k: number) => number, spread = 0.16): Syllable[] {
    const all = words.map(split), total = all.reduce((n, w) => n + w.length, 0), out: Syllable[] = []; let i = 0;
    for (const w of all) {
      w.forEach(([c, v, stress], j) => {
        const k = i++ / Math.max(1, total - 1), f = pitch * curve(k) * (stress ? 1 + spread : 1 - spread * 0.4) * (1 + (this.rand() - 0.5) * 0.07);
        out.push({ c, v, d: pace * (stress ? 1.35 : 0.9) * (0.9 + this.rand() * 0.25), from: f * (stress ? 0.97 : 1.03), to: f * (stress ? 1.06 : 0.95), loud: loud * (stress ? 1 : 0.82), push, rest: j === w.length - 1 ? 0.012 : 0 });
      });
    }
    return out;
  }

  /** One line for every mood. Also what the sound board plays. */
  line(mood: Mood, heat = 0, id = Math.floor(this.rand() * 22), text = ''): Line {
    const T = TALK, who = this.name(id), fill = (n: number) => Array.from({ length: n }, () => this.pick(WORDS.filler)); let say: Syllable[] = [];
    const hold = (c: string, v: Vowel, d: number, from: number, to: number, o: Partial<Syllable> = {}): Syllable => ({ c, v, d, from, to, loud: 1, push: 0.9, ...o });
    switch (mood) {
      case 'chat': { // flat and unhurried, coming down at the end
        const p = T.low * this.between(0.95, 1.12);
        say = this.phrase(this.rand() < 0.3 ? [who] : this.rand() < 0.6 ? [who, ...fill(1 + Math.floor(this.rand() * 2))] : [...fill(2), who, ...fill(1)], p, T.slow * this.between(0.9, 1.1), 0.5, 0.15, (k) => 1.1 - 0.2 * k * k);
        break;
      }
      case 'rise': { // the nearer the goal, the higher, the faster, the louder. And it never comes down
        const p = lerp(T.low * 1.15, T.high, heat), up = 0.12 + 0.3 * heat;
        say = this.phrase(heat > 0.75 ? (this.rand() < 0.5 ? [who, who] : [who]) : [who, ...fill(Math.floor(this.rand() * 2.2))], p, lerp(T.slow, T.fast, heat), lerp(0.55, 0.95, heat), lerp(0.25, 0.85, heat), (k) => 1 - up * 0.35 + up * k);
        break;
      }
      case 'shot': say = [hold(this.pick(['t', 'k', 'p']), 'i', 0.07, 330, 390), hold('r', 'a', 0.34, 400, 455, { shake: 0.012 })]; break; // and there he hangs
      case 'goal': {
        const [a, b] = split(WORDS.goal), f = this.between(285, 315);
        say = [hold(a[0], a[1], 0.16, f * 0.8, f), hold(b[0], 'a', this.between(2.6, 3.3), f * 1.12, f * 1.3, { shake: 0.028, push: 1, rest: 0.22 }),
          hold(a[0], a[1], 0.12, f * 0.9, f), hold(b[0], 'a', 1.1, f * 1.2, f * 0.85, { shake: 0.02, push: 1, rest: 0.35 }), ...this.phrase([who, who, WORDS.teams[id < 11 ? 0 : 1]], 250, 0.13, 0.95, 0.8, (k) => 1.2 - 0.35 * k, 0.25)];
        break;
      }
      case 'ooh': { // up, and all the way down
        const f = this.between(300, 345); say = [hold(this.pick(['', 'n', 'm']), 'o', 0.26, f * 0.85, f * 1.12, { rest: 0 }), hold('', 'o', this.between(0.5, 0.75), f * 1.12, f * 0.52, { loud: 0.85, push: 0.55, rest: 0.12 }), ...(this.rand() < 0.6 ? this.phrase([who], 150, 0.15, 0.55, 0.2, (k) => 1.1 - 0.3 * k) : [])]; break;
      }
      case 'angry': say = this.phrase([this.pick(['ba', 'zo']), this.pick(['ba', 'ze']), text || WORDS.foul, ...fill(1)], 235, 0.105, 0.95, 0.85, (k) => 0.9 + 0.35 * Math.sin(Math.PI * k), 0.32).map((s) => ({ ...s, rest: (s.rest ?? 0) + 0.02 })); break; // chopped
      case 'laugh': { // breath first, voice after, every "ha" lower than the last
        const n = 6 + Math.floor(this.rand() * 4), f = this.between(270, 330), v = this.pick(['a', 'a', 'e'] as Vowel[]);
        say = Array.from({ length: n }, (_, i): Syllable => ({ c: 'h', v, d: 0.075 + i * 0.003, from: f * (1.1 - i * 0.05), to: f * (1.02 - i * 0.05), loud: 0.95 - i * 0.05, push: 0.3, breath: 0.7, rest: 0.045 })); break;
      }
      case 'gasp': say = [hold('w', 'o', 0.42, 190, 330, { push: 0.5, breath: 0.15, rest: 0.08 }), ...this.phrase([text || this.pick(WORDS.filler)], 220, 0.12, 0.8, 0.5, (k) => 1.1 - 0.15 * k, 0.25)]; break;
      case 'hello': say = this.phrase([...fill(2), WORDS.teams[0], 'ze', WORDS.teams[1]], 165, 0.128, 0.7, 0.35, (k) => 1 + 0.18 * Math.sin(k * 7) - 0.12 * k, 0.24); break;
      case 'end': say = [...this.phrase([WORDS.end, ...fill(2)], 200, 0.14, 0.85, 0.5, (k) => 1.15 - 0.4 * k, 0.2), hold('l', 'a', 0.5, 150, 112, { loud: 0.7, push: 0.3 })]; break;
    }
    return { mood, rank: RANK[mood], say };
  }

  private give(l: Line): Line | null {
    if (this.now < this.until && l.rank <= this.rank) return null;
    this.until = this.now + seconds(l.say); this.rank = l.rank; this.talked = this.until; return l;
  }
  private later(s: number, line: () => Line) { this.queue.push({ at: this.now + s, line }); }

  /** How close the team on the ball is to scoring, 0 to 1. */
  heat(m: Match) {
    const own = m.owner >= 0 ? m.players[m.owner] : m.receiver >= 0 ? m.players[m.receiver] : null, team = own ? own.team : m.lastTouch;
    if (own?.gk) return 0;
    return clamp((TALK.far - hyp(PITCH.hx * dirOf(team) - m.ball.p.x, m.ball.p.z)) / (TALK.far - TALK.near), 0, 1);
  }

  hear(e: GameEvent, m: Match): Line | null {
    const near = Math.abs(m.ball.p.x) > PITCH.hx - 14;
    switch (e.kind) {
      case 'shot': this.shotAt = this.now; this.shooter = e.id ?? -1; return this.give(this.line('shot', 1, e.id));
      case 'goal': this.shotAt = -99; this.queue = []; return this.give(this.line('goal', 1, e.id !== undefined && e.id >= 0 ? e.id : (e.team ?? 0) * 11 + 9));
      case 'post': if (m.phase !== 'play') return null; this.shotAt = -99; return this.give(this.line('ooh', 1, this.shooter >= 0 ? this.shooter : undefined));
      case 'save': this.shotAt = -99; return this.give(this.line('ooh', 1, e.id));
      case 'out': { const close = near && this.now - this.shotAt < 2.5 && Math.abs(m.ball.p.z) < 3.66 + TALK.miss; this.shotAt = -99; return close ? this.give(this.line('ooh', 1, this.shooter)) : null; }
      case 'foul': return this.give(this.line('angry', 1, e.id));
      case 'placed': if (e.text === 'kickoff' && m.time < 1 && m.score[0] + m.score[1] === 0) this.later(0.7, () => this.line('hello')); if (e.text === 'corner') this.later(0.5, () => this.line('gasp', 0, 0, WORDS.corner)); if (e.text === 'penalty') this.later(1.3, () => this.line('angry', 1, 0, WORDS.penalty)); return null;
      case 'bird': return this.give(this.line('laugh'));
      case 'ref': return e.text === 'bump' ? null : e.text === 'belly' && this.rand() < 0.5 ? null : this.give(this.line('laugh'));
      case 'weather': return this.give(this.line('gasp', 0, 0, WORDS.rain));
      case 'half': case 'end': this.queue = []; return this.give(this.line('end'));
      case 'fooled': return m.owner >= 0 && this.rand() < 0.4 ? this.give({ ...this.line('gasp', 0, m.owner, this.name(m.owner)), rank: 2 }) : null;
    }
    return null;
  }

  /** Called all the time, in real seconds. Mostly answers nothing: a commentator who never shuts up is unbearable. */
  tick(m: Match, dt: number): Line | null {
    this.now += dt;
    const i = this.queue.findIndex((q) => q.at <= this.now); if (i >= 0) { const [q] = this.queue.splice(i, 1); const l = this.give(q.line()); if (l) return l; }
    if (this.now < this.until || m.phase !== 'play' || m.aim || m.guard || this.now - this.shotAt < 1.1) return null; // everybody holds his breath
    const heat = this.heat(m), silent = this.now - this.talked, fresh = m.owner >= 0 && m.owner !== this.who;
    // A new man on the ball is worth his name, sooner if he is dangerous.
    if (silent < this.wait * (fresh ? 0.6 : 1) || (m.piece && m.piece.t > 0.8) || m.owner < 0 && heat < 0.6) return null;
    const id = m.owner >= 0 ? m.owner : m.receiver >= 0 ? m.receiver : m.lastKicker; if (id < 0) return null;
    this.who = m.owner; this.wait = lerp(this.between(TALK.gap[0], TALK.gap[1]), this.between(TALK.close[0], TALK.close[1]), Math.sqrt(heat));
    return this.give(this.line(heat > 0.12 ? 'rise' : 'chat', heat, id));
  }
}

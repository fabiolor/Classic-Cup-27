import { NAMES, nameOf } from './names';
import { PITCH, TEAM } from './sim/constants';
import { clamp, hyp, lerp, rng } from './sim/math';
import { Match, dirOf } from './sim/match';
import type { GameEvent } from './sim/types';
import { Syllable, Vowel, seconds } from './voice';

/**
 * What the commentator says, and how. The language does not exist, but it is always the same one: a player, a team or a
 * goal has its own word, so with time you get to recognise them. Surnames are the real ones, those on screen. Meaning is
 * carried by pitch, pace and loudness. Nothing is recorded: every line is put together and pronounced on the spot.
 */
export const TALK = {
  low: 128, high: 270, // Hz, midfield chatter and ball in the box
  slow: 0.135, fast: 0.082, // seconds a syllable
  gap: [5, 10], close: [0.5, 1.6], // silence between two lines, far from goal and near it
  pass: [0.4, 2], // the same after which a pass is worth a name, when it matters and when it does not
  far: 34, near: 13, // metres from goal where he starts to warm up, and where he is beside himself
  miss: 3, // metres from the post, for a shot worth a groan
};

export type Mood = 'chat' | 'pass' | 'long' | 'steal' | 'solo' | 'rise' | 'shot' | 'goal' | 'ooh' | 'angry' | 'laugh' | 'gasp' | 'score' | 'end' | 'hello';
/** `rank` decides who interrupts whom: only something more important cuts a line short. */
export interface Line { mood: Mood; rank: number; say: Syllable[] }

const RANK: Record<Mood, number> = { chat: 0, pass: 1, long: 1, rise: 1, steal: 2, solo: 2, hello: 2, score: 2, shot: 3, gasp: 3, angry: 4, ooh: 4, laugh: 5, end: 6, goal: 7 };
// Words are written the way they sound: see names.ts for the capitals. None of them may mean anything in Italian or Spanish.
const WORDS = {
  goal: 'zuba', teams: ['taliro', 'panòja'], corner: 'kiribì', penalty: 'dezumbà', foul: 'makebù', rain: 'plubi', end: 'finokà', own: 'babuzba',
  to: ['pe', 'vi', 'zu'], and: 'i',
  count: ['nix', 'vunk', 'dupo', 'trezi', 'kwabro', 'zinku', 'seska', 'setvi', 'oktu', 'novra'],
  // Every match draws its own handful from here: last time's words are not today's.
  filler: ['zo', 'ke', 'lu', 'bo', 'ze', 'dolu', 'femi', 'gibo', 'lavu', 'nopi', 'resu', 'sidu', 'tuvo', 'vuma', 'zeki', 'mobe', 'poluda', 'rikeno', 'badulo', 'temiga', 'ubri', 'zandu', 'plevi', 'skumo', 'gronti',
    'fliko', 'bemba', 'oltrì', 'zumpi', 'krelo', 'vintu', 'jadò', 'lembu', 'drazi', 'solvè', 'mirdu', 'palunki', 'zigolta', 'berdìno', 'glomi', 'ensu', 'tarluno', 'velpo', 'kuntri', 'jolva', 'niskò', 'ferunda', 'dabaldi', 'zviri', 'alkudo', 'tembra', 'golindo', 'purvi'],
};
const KNOWN = new Set(NAMES.flat().map((n) => n.say));
const DRAWN = 20, TICS = 3; // words in use during a match, and how many of them he cannot do without

/** One sound of a word: a consonant and its vowel, or a consonant on its own. */
export interface Piece { c: string; v: Vowel; stress: boolean; bare: boolean; long: boolean }
const PLAIN: Record<string, Vowel> = { à: 'a', è: 'e', ì: 'i', ò: 'o', ù: 'u' };
/** "stìnko" -> s, ti, n, ko. */
export function split(word: string): Piece[] {
  const out: Piece[] = []; let c = '', long = false;
  const bare = () => { if (c) out.push({ c, v: 'e', stress: false, bare: true, long }); c = ''; long = false; };
  for (const ch of word) {
    const v = PLAIN[ch] ?? ch;
    if ('aeiou'.includes(v)) { out.push({ c, v: v as Vowel, stress: ch !== v, bare: false, long }); c = ''; long = false; } else if (ch === c) long = true; else { bare(); c = ch; }
  }
  bare();
  out.forEach((p, i) => { if (p.bare) p.v = (out[i + 1] ?? out[i - 1]).v; }); // the mouth is already on its way to the next vowel
  const open = out.filter((p) => !p.bare); if (!open.some((p) => p.stress)) open[Math.max(0, open.length - 2)].stress = true; // the last but one, as it should be
  return out;
}
const BARE: Record<string, number> = { s: 0.012, S: 0.012, x: 0.012, f: 0.012, v: 0.03, r: 0.022, l: 0.012, m: 0.01, n: 0.01 }; // seconds after opening; the rest are bursts

/** The shapes a sentence can take: pitch along it, from 0 to 1. Without these every line sounds like the one before. */
type Tune = (k: number) => number;
const TUNES: Tune[] = [
  (k) => 1.1 - 0.2 * k * k, // said and done
  (k) => 0.95 + 0.04 * k + 0.3 * Math.max(0, k - 0.65) / 0.35, // is that so?
  (k) => 0.94 + 0.2 * Math.sin(Math.PI * k), // over the hill
  (k) => 1 + 0.11 * Math.sin(k * 9), // singing it
  (k) => 1.16 - 0.26 * k, // letting it drop
  (k) => 0.92 + 0.07 * Math.floor(k * 3.99), // going through a list
  () => 0.9, // half asleep
];

export class Commentary {
  private rand = rng((Date.now() & 0xffff) + 1);
  private until = 0; private rank = 0; private wait = 0.5; /* how patient he is between two lines, 0 to 1 */ private now = 0;
  private who = -1; private shotAt = -99; private shooter = -1; private queue: { at: number; line: () => Line }[] = [];
  private talked = 0; private words: string[] = []; private used: string[] = []; private last: Record<string, number> = {};
  private aimed = -1; private chain = 0; private side = -1; private passWait = 0;
  /** How much he is enjoying himself, around 0: drifts on its own and follows the match. */
  private spirit = 0; private tally: Record<number, number> = {};
  constructor(seed?: number) { if (seed !== undefined) this.rand = rng(seed); this.draw(); }
  name(id: number) { return nameOf(id).say; }
  reset() {
    this.until = this.rank = 0; this.wait = 0.5; this.who = this.aimed = this.side = -1; this.chain = this.passWait = this.spirit = 0; this.tally = {};
    this.shotAt = -99; this.queue = []; this.now = this.talked = 0; this.draw();
  }
  private draw() { const all = [...WORDS.filler]; this.words = Array.from({ length: DRAWN }, () => all.splice(Math.floor(this.rand() * all.length), 1)[0]); this.used = []; }
  private between(a: number, b: number) { return lerp(a, b, this.rand()); }
  private pick<T>(a: readonly T[]) { return a[Math.floor(this.rand() * a.length)]; }
  /** One of `n` ways to do a thing, never the same twice running. */
  private way(of: string, n: number) { let i = Math.floor(this.rand() * n); if (i === this.last[of]) i = (i + 1 + Math.floor(this.rand() * (n - 1))) % n; return (this.last[of] = i); }
  private tune() { return TUNES[this.way('tune', TUNES.length)]; }
  private fill(n: number) {
    return Array.from({ length: n }, () => {
      const fresh = this.words.filter((w) => !this.used.includes(w)), w = this.rand() < 0.2 ? this.words[Math.floor(this.rand() * TICS)] : this.pick(fresh);
      this.used.push(w); if (this.used.length > 9) this.used.shift(); return w;
    });
  }

  /** Words spoken along a line of pitch. A name is said a little slower and stronger than the rest: it is the one word to catch. */
  private phrase(words: string[], pitch: number, pace: number, loud: number, push: number, curve: Tune, spread = 0.16, stretch = 1): Syllable[] {
    const all = words.map(split), total = all.reduce((n, w) => n + w.filter((p) => !p.bare).length, 0), out: Syllable[] = []; let i = 0;
    pitch *= 1 + 0.1 * this.spirit; pace *= 1 - 0.13 * this.spirit;
    all.forEach((w, n) => {
      const name = KNOWN.has(words[n]), slow = name ? 1.22 : 1, l = Math.min(1, loud * (name ? 1.15 : 0.9));
      w.forEach((p, j) => {
        const k = i / Math.max(1, total - 1), f = pitch * curve(k) * (p.stress ? 1 + spread : 1 - spread * 0.4) * (1 + (this.rand() - 0.5) * 0.06); if (!p.bare) i++;
        const long = p.stress && name ? stretch : 1, d = p.bare ? BARE[p.c] ?? 0.02 : pace * slow * (p.stress ? 1.35 : 0.9) * (0.9 + this.rand() * 0.25) * long;
        out.push({ c: p.c, v: p.v, d, from: f * (p.stress ? 0.97 : 1.03), to: f * (p.stress ? 1.06 + 0.1 * Math.min(1, long - 1) : 0.95), loud: l * (p.stress ? 1 : 0.84), push, bare: p.bare, long: p.long, shake: long > 1.5 ? 0.015 : 0, rest: j === w.length - 1 ? (name ? 0.03 : 0.012) : 0 });
      });
    });
    return out;
  }

  /** One line for every mood. Also what the sound board plays. `from` is who had the ball before. */
  line(mood: Mood, heat = 0, id = Math.floor(this.rand() * 22), text = '', from = -1): Line {
    const T = TALK, who = this.name(id), fill = (n: number) => this.fill(n), some = (n: number) => fill(Math.floor(this.rand() * (n + 1))); let say: Syllable[] = [];
    const hold = (c: string, v: Vowel, d: number, f0: number, f1: number, o: Partial<Syllable> = {}): Syllable => ({ c, v, d, from: f0, to: f1, loud: 1, push: 0.9, ...o });
    const warm = lerp(T.low, T.high * 0.85, heat), quick = lerp(T.slow, T.fast, heat * 0.8);
    switch (mood) {
      case 'chat': { // nothing much going on
        const p = T.low * this.between(0.92, 1.15), pace = T.slow * this.between(0.82, 1.15), i = this.way('chat', 6);
        const words = [[who], [who, ...fill(2)], [...fill(1), who, ...fill(1)], [...fill(3)], [...fill(2), who], [who, ...fill(1), ...fill(2)]][i];
        say = this.phrase(words, p, pace, 0.5, 0.15, this.tune(), this.between(0.1, 0.24), this.rand() < 0.2 ? 2 : 1);
        if (i === 5) say[say.length - 1].d *= 2; // trailing off
        break;
      }
      case 'pass': { // the name is the whole point. A string of passes picks up as it goes
        const c = clamp(this.chain / 7, 0, 1), p = Math.max(warm, T.low * (1.05 + 0.35 * c)), i = from < 0 ? this.way('pass1', 3) : this.way('pass', 7), a = from < 0 ? who : this.name(from);
        const words = i === 3 ? [a, this.pick(WORDS.to), who] : i === 4 ? [a, who] : i === 5 ? [...fill(1), this.pick(WORDS.to), who] : i === 1 ? [who, ...fill(1)] : i === 6 ? [this.pick(WORDS.to), who] : [who];
        say = this.phrase(words, p, quick * (1 - 0.15 * c), lerp(0.55, 0.85, Math.max(heat, c)), lerp(0.2, 0.6, heat), i === 2 ? (k) => 0.96 + 0.2 * k : this.tune(), 0.18, i === 2 ? this.between(1.6, 2.6) : 1);
        break;
      }
      case 'long': say = [...this.phrase(from >= 0 && this.rand() < 0.6 ? [this.name(from)] : fill(1), warm * 1.05, quick, 0.65, 0.35, () => 1), hold(this.pick(['l', 'v', '']), 'o', this.between(0.35, 0.6), warm * 1.15, warm * 1.6, { loud: 0.7, push: 0.4, rest: 0.05 }), ...this.phrase([who], warm * 1.35, quick, 0.8, 0.5, (k) => 1.08 - 0.2 * k)]; break; // following it through the air
      case 'steal': { // wait, what?
        const i = this.way('steal', 4), p = Math.max(warm, 175);
        say = i === 0 ? [hold('', 'o', 0.16, p, p * 1.35, { rest: 0.05 }), ...this.phrase([who], p * 1.1, 0.105, 0.85, 0.6, (k) => 1.1 - 0.15 * k, 0.24)]
          : this.phrase([[who, ...fill(1)], [...fill(1), who], [who, who]][i - 1], p, 0.1, 0.8, 0.55, i === 2 ? (k) => 0.9 + 0.3 * k : (k) => 1.15 - 0.2 * k, 0.26);
        break;
      }
      case 'solo': say = this.way('solo', 2) ? [hold(this.pick(['h', 'w']), 'e', 0.2, 210, 320, { rest: 0.03 }), ...this.phrase([who], 235, 0.1, 0.9, 0.6, (k) => 1 + 0.15 * k, 0.24, 1.7)] : this.phrase([who, ...fill(1), who], 205, 0.095, 0.85, 0.55, (k) => 0.95 + 0.3 * k, 0.24); break;
      case 'rise': { // the nearer the goal, the higher, the faster, the louder. And it never comes down
        const p = lerp(T.low * 1.15, T.high, heat), up = 0.12 + 0.3 * heat, hot = heat > 0.75, i = this.way(hot ? 'hot' : 'rise', 4);
        say = this.phrase(hot ? [[who, who], [who], [who, ...fill(1)], ['ja', 'ja', who]][i] : [[who], [who, ...some(2)], [...fill(1), who], [who, this.pick(WORDS.to), ...fill(1)]][i], p, lerp(T.slow, T.fast, heat), lerp(0.55, 0.95, heat), lerp(0.25, 0.85, heat), (k) => 1 - up * 0.35 + up * k, 0.16, hot && i === 1 ? 2.2 : 1);
        break;
      }
      case 'shot': { const v = this.pick(['a', 'a', 'o'] as Vowel[]), f = this.between(0.94, 1.08); say = [hold(this.pick(['t', 'k', 'p']), 'i', 0.07, 330 * f, 390 * f), hold(this.pick(['r', 'l', 'd']), v, this.between(0.26, 0.42), 400 * f, 455 * f, { shake: 0.012 })]; break; } // and there he hangs
      case 'goal': {
        const [a, b] = split(WORDS.goal), f = this.between(280, 320), n = this.tally[id] ?? 1, i = this.way('goal', 4), cheer = (d: number, o: Partial<Syllable> = {}) => [hold(a.c, a.v, 0.14, f * 0.82, f), hold(b.c, 'a', d, f * 1.12, f * this.between(1.2, 1.34), { shake: 0.028, push: 1, rest: 0.22, ...o })];
        const shout = (stretch: number) => this.phrase([who], f * 0.95, 0.13, 1, 0.9, (k) => 1 + 0.15 * k, 0.22, stretch);
        const big = this.between(2.6, 3.3) + 0.9 * clamp(heat - 1, 0, 1); // more than 1: a goal that settles it
        say = i === 0 ? [...cheer(big), hold(a.c, a.v, 0.12, f * 0.9, f), hold(b.c, 'a', 0.7, f * 1.2, f * 0.85, { shake: 0.02, push: 1, rest: 0.3 })]
          : i === 1 ? [...cheer(0.16, { rest: 0.1 }), ...cheer(0.16, { rest: 0.1 }), ...cheer(0.16, { rest: 0.1 }), ...cheer(big)]
          : i === 2 ? [...shout(5), hold('', 'o', 0.05, f, f, { loud: 0.4, rest: 0.15 }), ...cheer(big)]
          : [...cheer(0.45), ...cheer(0.45, { from: f * 1.25, to: f * 1.35 }), ...cheer(big)];
        // A man who scores again is called as many times as he has scored.
        say.push(...this.phrase([...Array.from({ length: clamp(n, 1, 3) }, () => who), WORDS.teams[id < TEAM ? 0 : 1]], 250, 0.13, 0.95, 0.8, (k) => 1.2 - 0.35 * k, 0.25)); break;
      }
      case 'ooh': { // up, and all the way down
        const f = this.between(290, 350), i = this.way('ooh', 3), v = this.pick(['o', 'o', 'u', 'a'] as Vowel[]), after = this.rand();
        say = [hold(this.pick(['', 'n', 'm']), v, this.between(0.18, 0.32), f * 0.85, f * 1.12, { rest: 0 }), hold('', v, this.between(0.35, 0.65), f * 1.12, f * 0.52, { loud: 0.85, push: 0.55, rest: 0.12 })];
        if (i === 1) say = [...this.phrase(['nunu', 'nu'], f * 0.9, 0.11, 0.9, 0.7, (k) => 1.1 - 0.3 * k, 0.3), ...say.slice(1)];
        say.push(...(after < 0.35 ? this.phrase([who], 155, 0.14, 0.6, 0.25, (k) => 1.1 - 0.3 * k) : after < 0.5 ? this.phrase([who, ...fill(1)], 170, 0.13, 0.65, 0.3, this.tune()) : [])); break;
      }
      case 'angry': say = this.phrase([this.pick(['ba', 'zo', 'ma']), this.pick(['ba', 'ze']), ...(text ? [text] : this.rand() < 0.5 ? [WORDS.foul] : [who, WORDS.foul]), ...fill(1)], this.between(220, 250), 0.105, 0.95, 0.85, (k) => 0.9 + 0.35 * Math.sin(Math.PI * k), 0.32).map((s) => ({ ...s, rest: s.bare ? s.rest : (s.rest ?? 0) + 0.02 })); break; // chopped
      case 'laugh': { // breath first, voice after, every "ha" lower than the last
        const n = 6 + Math.floor(this.rand() * 4), f = this.between(270, 330), v = this.pick(['a', 'a', 'e'] as Vowel[]);
        say = Array.from({ length: n }, (_, i): Syllable => ({ c: 'h', v, d: 0.075 + i * 0.003, from: f * (1.1 - i * 0.05), to: f * (1.02 - i * 0.05), loud: 0.95 - i * 0.05, push: 0.3, breath: 0.7, rest: 0.045 })); break;
      }
      case 'gasp': say = [hold('w', 'o', this.between(0.3, 0.5), 190, 330, { push: 0.5, breath: 0.15, rest: 0.08 }), ...this.phrase([text || fill(1)[0]], 220, 0.12, 0.8, 0.5, (k) => 1.1 - 0.15 * k, 0.25)]; break;
      case 'score': { // "two, one": always the same words, so they can be learnt
        const [x, y] = (text || '2-1').split('-').map(Number), n = (v: number) => WORDS.count[Math.min(v, 9)];
        say = this.phrase(this.way('score', 2) ? [WORDS.teams[0], n(x), WORDS.teams[1], n(y)] : [...fill(1), n(x), WORDS.and, n(y)], 160, 0.135, 0.65, 0.3, (k) => 1.05 + 0.1 * Math.sin(k * 8) - 0.18 * k, 0.24); break;
      }
      case 'hello': say = this.phrase([...fill(this.rand() < 0.5 ? 1 : 2), WORDS.teams[0], 'ze', WORDS.teams[1], ...some(1)], this.between(155, 178), 0.128, 0.7, 0.35, (k) => 1 + 0.18 * Math.sin(k * 7) - 0.12 * k, 0.24); break;
      case 'end': say = [...this.phrase([WORDS.end, ...fill(2)], 200, 0.14, 0.85, 0.5, (k) => 1.15 - 0.4 * k, 0.2), hold('l', 'a', 0.5, 150, 112, { loud: 0.7, push: 0.3, rest: 0.25 }), ...(text ? this.line('score', 0, 0, text).say : [])]; break;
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
      case 'goal': {
        this.shotAt = -99; this.queue = []; this.aimed = this.side = -1; this.chain = 0;
        const score = `${m.score[0]}-${m.score[1]}`; this.later(7, () => this.line('score', 0, 0, score));
        if (e.id === undefined || e.id < 0) { const l = this.line('ooh', 1, m.lastKicker); return this.give({ ...l, rank: RANK.goal, say: [...l.say, ...this.line('gasp', 0, 0, WORDS.own).say] }); } // in his own net
        this.tally[e.id] = (this.tally[e.id] ?? 0) + 1;
        const late = m.half === 2 && m.halfSeconds - m.time < 40 && Math.abs(m.score[0] - m.score[1]) <= 1;
        return this.give(this.line('goal', late ? 2 : 1, e.id));
      }
      case 'post': if (m.phase !== 'play') return null; this.shotAt = -99; return this.give(this.line('ooh', 1, this.shooter >= 0 ? this.shooter : undefined));
      case 'save': this.shotAt = -99; return this.give(this.line('ooh', 1, e.id));
      case 'out': { const close = near && this.now - this.shotAt < 2.5 && Math.abs(m.ball.p.z) < 3.66 + TALK.miss; this.shotAt = -99; return close ? this.give(this.line('ooh', 1, this.shooter)) : null; }
      case 'foul': return this.give(this.line('angry', 1, e.id));
      case 'placed': if (e.text === 'kickoff' && m.time < 1 && m.score[0] + m.score[1] === 0) this.later(0.7, () => this.line('hello')); else if (e.text === 'kickoff' && m.half === 2 && m.time < 1) this.later(0.7, () => this.line('score', 0, 0, `${m.score[0]}-${m.score[1]}`)); if (e.text === 'corner') this.later(0.5, () => this.line('gasp', 0, 0, WORDS.corner)); if (e.text === 'penalty') this.later(1.3, () => this.line('angry', 1, 0, WORDS.penalty)); return null;
      case 'bird': return this.give(this.line('laugh'));
      case 'ref': return e.text === 'bump' ? null : e.text === 'belly' && this.rand() < 0.5 ? null : this.give(this.line('laugh'));
      case 'weather': return this.give(this.line('gasp', 0, 0, WORDS.rain));
      case 'half': case 'end': this.queue = []; return this.give(this.line('end', 0, 0, `${m.score[0]}-${m.score[1]}`));
      case 'skill': return e.id !== undefined && this.rand() < 0.3 ? this.give(this.line('solo', 0.5, e.id)) : null;
      case 'catch': return e.id !== undefined && this.rand() < 0.6 ? this.give(this.line('pass', 0, e.id)) : null;
      case 'fooled': return m.owner >= 0 && this.rand() < 0.15 ? this.give({ ...this.line('gasp', 0, m.owner, this.name(m.owner)), rank: 2 }) : null;
    }
    return null;
  }

  /** What the match does to his mood: a close finish wakes him up, a walkover sends him to sleep. */
  private temper(m: Match, dt: number) {
    const gap = Math.abs(m.score[0] - m.score[1]), left = m.half === 2 ? m.halfSeconds - m.time : 999;
    const to = (gap <= 1 && left < 45 ? 0.9 : gap >= 4 ? -0.7 : gap === 0 && m.score[0] > 0 ? 0.3 : 0);
    this.spirit = clamp(this.spirit + (to - this.spirit) * Math.min(1, dt * 0.15) + (this.rand() - 0.5) * 0.5 * Math.sqrt(dt), -1, 1);
  }

  /** Called all the time, in real seconds. Mostly answers nothing: a commentator who never shuts up is unbearable. */
  tick(m: Match, dt: number): Line | null {
    this.now += dt; this.temper(m, dt);
    const i = this.queue.findIndex((q) => q.at <= this.now); if (i >= 0) { const [q] = this.queue.splice(i, 1); const l = this.give(q.line()); if (l) return l; }
    if (m.phase !== 'play') { this.aimed = this.side = -1; this.chain = 0; return null; }
    const heat = this.heat(m), silent = this.now - Math.max(this.talked, 0), quiet = m.aim || m.guard || this.now - this.shotAt < 1.1; // everybody holds his breath
    // The ball changes hands.
    if (m.owner >= 0) {
      const team = m.players[m.owner].team, lost = this.side >= 0 && this.side !== team && !m.piece; if (lost) this.chain = 0; this.side = team;
      if (lost && !quiet && !m.players[m.owner].gk && silent > 0.15 && this.rand() < 0.3) { this.who = m.owner; return this.give(this.line('steal', heat, m.owner)); }
    }
    // A pass is called as it leaves the foot, with the name of whoever it is meant for.
    const to = m.owner < 0 ? m.receiver : -1;
    if (to >= 0 && to !== this.aimed && to !== m.lastKicker && m.lastKicker >= 0 && m.players[to].team === m.players[m.lastKicker].team) {
      this.aimed = to; this.chain++;
      const air = m.ball.v.y > 5.5;
      if (!quiet && silent > (air ? 0.2 : this.passWait)) {
        this.passWait = lerp(TALK.pass[1], TALK.pass[0], Math.max(heat, clamp(this.chain / 8, 0, 0.7))) * this.between(0.5, 1.4); this.who = to; this.wait = this.rand();
        const l = this.give(this.line(air ? 'long' : 'pass', heat, to, '', m.lastKicker)); if (l) return l;
      }
    } else if (to < 0) this.aimed = -1;
    if (this.now < this.until || quiet) return null;
    const fresh = m.owner >= 0 && m.owner !== this.who;
    // A new man on the ball is worth his name, sooner if he is dangerous.
    const wait = lerp(lerp(TALK.gap[0], TALK.gap[1], this.wait), lerp(TALK.close[0], TALK.close[1], this.wait), heat ** 0.5); // shorter and shorter as they come closer
    if (silent < wait * (fresh ? 0.8 : 1) || (m.piece && m.piece.t > 0.8) || m.owner < 0 && heat < 0.6) return null;
    const id = m.owner >= 0 ? m.owner : m.receiver >= 0 ? m.receiver : m.lastKicker; if (id < 0) return null;
    this.who = m.owner; this.wait = this.rand();
    return this.give(this.line(heat > 0.12 ? 'rise' : 'chat', heat, id));
  }
}

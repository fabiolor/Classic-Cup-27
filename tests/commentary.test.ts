import { describe, expect, it } from 'vitest';
import { Commentary, Line, Mood, split } from '../src/commentary';
import { DT } from '../src/sim/constants';
import { NAMES } from '../src/names';
import { rng } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { CONSONANTS, RATE, seconds, speak, vowels } from '../src/voice';

const pitch = (l: Line) => l.say.reduce((a, s) => a + (s.from + s.to) / 2, 0) / l.say.length;
const mean = (mood: Mood, heat: number, f: (l: Line) => number) => { const c = new Commentary(1); let s = 0; for (let i = 0; i < 60; i++) s += f(c.line(mood, heat)); return s / 60; };

describe('voice', () => {
  it('speaks every sound without breaking up', () => {
    const r = rng(1);
    for (const c of CONSONANTS) for (const v of 'aeiou') {
      const x = speak([{ c, v: v as 'a', d: 0.12, from: 180, to: 210, loud: 1, push: 0.6 }], r); let top = 0; for (const y of x) { expect(Number.isFinite(y)).toBe(true); top = Math.max(top, Math.abs(y)); }
      expect(top, c + v).toBeGreaterThan(0.2); expect(top).toBeLessThanOrEqual(1);
    }
  });
  it('keeps the noise of consonants well under the vowels', () => {
    const r = rng(1), peak = (x: Float32Array, a: number, b: number) => { let t = 0; for (let i = Math.round(a * RATE); i < b * RATE; i++) t = Math.max(t, Math.abs(x[i])); return t; };
    const say = (c: string) => speak([{ c, v: 'a', d: 0.2, from: 150, to: 150, loud: 1, push: 0.3 }], r);
    expect(peak(say('s'), 0, 0.06)).toBeLessThan(peak(say('s'), 0.12, 0.25) * 0.35);
    const first = Math.abs(say('t')[0]); expect(first).toBeLessThan(0.001);
    expect(vowels(new Commentary(1).line('chat').say).every((s) => s.c === '')).toBe(true);
  });
  it('is quick enough to be made while playing', () => {
    const c = new Commentary(1), r = rng(1), l = c.line('chat').say; speak(l, r);
    const t = performance.now(); for (let i = 0; i < 20; i++) speak(l, r);
    expect((performance.now() - t) / 20 / 1000).toBeLessThan(seconds(l) * 0.25);
    expect(speak(l, r).length / RATE).toBeCloseTo(seconds(l), 1);
  });
});

describe('commentary', () => {
  it('splits words into sounds', () => {
    const read = (w: string) => split(w).map((s) => s.c + (s.long ? ':' : '') + (s.bare ? '' : s.v));
    expect(read('travèrsa')).toEqual(['t', 'ra', 've', 'r', 'sa']); expect(read('puntàZZa')).toEqual(['pu', 'n', 'ta', 'Z:a']); expect(read('kompàs')).toEqual(['ko', 'm', 'pa', 's']);
    expect(split('kiribì').map((s) => s.stress)).toEqual([false, false, true]); expect(split('dolu').map((s) => s.stress)).toEqual([true, false]);
  });
  it('gives every player a name of his own, always the same', () => {
    const a = new Commentary(1), b = new Commentary(2), n = Array.from({ length: 22 }, (_, i) => a.name(i));
    expect(new Set(n).size).toBe(22); expect(n).toEqual(Array.from({ length: 22 }, (_, i) => b.name(i)));
  });
  it('knows how to read every surname', () => {
    for (const n of NAMES.flat()) { for (const s of split(n.say)) expect(CONSONANTS, n.say).toContain(s.c); expect(split(n.say).filter((s) => s.stress).length, n.say).toBe(1); }
  });
  it('hardly ever says the same thing twice', () => {
    const c = new Commentary(3), heard = new Set<string>(); let n = 0;
    for (let i = 0; i < 200; i++) { heard.add(c.line(i % 2 ? 'chat' : 'pass', 0, i % 22, '', (i + 3) % 11).say.map((s) => s.c + s.v).join('')); n++; }
    expect(heard.size / n).toBeGreaterThan(0.75); // a bare name is a line too
  });
  it('names the man a pass is meant for', () => {
    const c = new Commentary(1); for (let i = 0; i < 40; i++) expect(c.line('pass', 0.3, 10, '', 9).say.map((s) => s.c + (s.bare ? '' : s.v)).join('')).toContain('traversa');
  });
  it('gets higher, faster and louder as the goal gets nearer', () => {
    const pace = (l: Line) => l.say.reduce((a, s) => a + s.d, 0) / l.say.length, loud = (l: Line) => Math.max(...l.say.map((s) => s.loud));
    expect(mean('rise', 0.9, pitch)).toBeGreaterThan(mean('rise', 0.2, pitch) * 1.3); expect(mean('rise', 0.2, pitch)).toBeGreaterThan(mean('chat', 0, pitch));
    expect(mean('rise', 0.9, pace)).toBeLessThan(mean('rise', 0.2, pace)); expect(mean('rise', 0.9, loud)).toBeGreaterThan(mean('chat', 0, loud));
  });
  it('holds a goal for seconds, and lets nothing interrupt it', () => {
    const c = new Commentary(1), m = new Match({ human: [false, false], seed: 1 });
    const g = c.hear({ kind: 'goal', team: 0, id: 9 }, m)!; expect(g.mood).toBe('goal'); expect(Math.max(...g.say.map((s) => s.d))).toBeGreaterThan(2.5);
    expect(c.hear({ kind: 'foul', id: 3 }, m)).toBeNull(); expect(c.hear({ kind: 'bird' }, m)).toBeNull();
  });
  it('talks during a match but keeps quiet a good part of it', () => {
    let speech = 0, time = 0; const moods = new Set<string>();
    for (let seed = 1; seed <= 3; seed++) {
      const m = new Match({ human: [false, false], seed }), c = new Commentary(seed);
      while (m.phase !== 'end') {
        m.step(); let l: Line | null = null;
        for (const e of m.events) l = c.hear(e, m) ?? l; m.events.length = 0; l = c.tick(m, DT) ?? l; time += DT;
        if (l) { speech += seconds(l.say); moods.add(l.mood); }
      }
    }
    expect(speech / time).toBeGreaterThan(0.12); expect(speech / time).toBeLessThan(0.62);
    for (const k of ['chat', 'rise', 'shot', 'ooh', 'hello', 'end', 'pass', 'steal', 'long', 'solo', 'score']) expect(moods.has(k), k).toBe(true);
  }, 40000); // three whole matches
});

import { describe, expect, it } from 'vitest';
import { burstChance, rideChance, SQUAD } from '../src/sim/attrs';
import { rng } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { POINTS, STATS, TOP, draw, duel, even } from '../src/sim/sheet';

describe('drawing the teams', () => {
  it('always deals the same number of points, each stat within 0 and 5', () => {
    const r = rng(5), seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const s = draw(r);
      expect(STATS.reduce((n, k) => n + s[k], 0)).toBe(POINTS);
      for (const k of STATS) { expect(s[k]).toBeGreaterThanOrEqual(0); expect(s[k]).toBeLessThanOrEqual(TOP); seen.add(s[k]); }
    }
    expect(seen.size).toBe(TOP + 1); // zeros and fives do come up
  });
  it('turns differences into the agreed odds', () => {
    expect(duel(5, 5)).toBeCloseTo(0.5); expect(duel(4, 2)).toBeCloseTo(0.7); expect(duel(5, 2)).toBeCloseTo(0.8);
    expect(duel(5, 0)).toBe(0.8); expect(duel(0, 5)).toBe(0.2); expect(duel(1, 3)).toBeCloseTo(0.3);
  });
  it('makes a real tackle pay more than standing in the way', () => {
    for (const a of SQUAD) for (const b of SQUAD) expect(rideChance(a, b)).toBeLessThanOrEqual(burstChance(a, b));
  });
  it('leaves an average team exactly as its squad', () => {
    const m = new Match(); expect(m.players.map((p) => p.attr.shot)).toEqual([...SQUAD, ...SQUAD].map((a) => a.shot));
    const f = new Match({ sheets: [{ ...even(), pace: 5, attack: 5 }, { ...even(), pace: 0, attack: 0 }] });
    expect(f.players[9].attr.speed).toBeGreaterThan(f.players[20].attr.speed);
    expect(f.players[9].attr.shot).toBeGreaterThan(f.players[20].attr.shot);
  });
});

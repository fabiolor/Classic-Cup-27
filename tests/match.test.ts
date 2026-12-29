import { describe, expect, it } from 'vitest';
import { DT, PITCH } from '../src/sim/constants';
import { dist, v3 } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { Input, noInput } from '../src/sim/types';

/** Open play with player 3 on the ball and everybody else parked far away. */
function setup(x = 0, z = 0, seed = 7) {
  const m = new Match({ human: [true, false], seed });
  m.piece = null;
  const p = m.players[3];
  for (const q of m.players) if (q !== p) { q.x = -28; q.z = -18 + q.id * 3; }
  p.x = x; p.z = z; p.facing = p.run = 0;
  m.ball.p = v3(x + 0.5, 0.13, z); m.ball.v = v3(); m.owner = 3; m.active[0] = 3;
  return { m, p };
}
const steps = (m: Match, s: number, i: Partial<Input>, each?: () => void) => { for (let t = 0; t < s; t += DT) { m.step([{ ...noInput(), ...i }, null]); each?.(); } };

describe('dribbling', () => {
  for (const sprint of [false, true]) it(`keeps a free-rolling ball in touch (sprint ${sprint})`, () => {
    const { m, p } = setup(-10);
    let max = 0, min = 9;
    steps(m, 0.4, { mx: 1, sprint });
    steps(m, 2, { mx: 1, sprint }, () => { const d = dist(p, m.ball.p); max = Math.max(max, d); min = Math.min(min, d); });
    expect(m.owner).toBe(3);
    expect(max).toBeLessThan(sprint ? 1.7 : 1.1);
    expect(max - min).toBeGreaterThan(0.08); // not glued to the foot
  });
  it('survives sharp turns', () => {
    const { m } = setup();
    for (const [mx, mz] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [-1, 0]]) steps(m, 0.6, { mx, mz });
    expect(m.owner).toBe(3);
  });
});

describe('skills', () => {
  it('heel flick clears a defender and comes back to the runner', () => {
    let top = 0, kept = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { m, p } = setup(-12, 0, seed);
      const foe = m.players[5]; foe.x = 2; foe.z = 0.3;
      while (foe.x - p.x > 3) m.step([{ ...noInput(), mx: 1 }, null]);
      steps(m, 0.05, { mx: 1, skill: true });
      expect(p.act.kind).toBe('heelflick');
      steps(m, 1.7, { mx: 1, sprint: true }, () => { top = Math.max(top, m.ball.p.y); });
      if (m.owner === 3 && p.x > foe.x) kept++;
    }
    expect(top).toBeGreaterThan(2.2);
    expect(kept).toBeGreaterThan(8); // worth trying...
    expect(kept).toBeLessThan(20); // ...but never free
  });
  it('cut moves the ball sideways, drag-back reverses it', () => {
    let s = setup(-10);
    steps(s.m, 0.6, { mx: 1 }); let z = s.p.z;
    steps(s.m, 0.35, { mz: 1, skill: true }); expect(s.p.z - z).toBeGreaterThan(1.2); expect(s.m.owner).toBe(3);
    s = setup(-10);
    steps(s.m, 0.6, { mx: 1 });
    steps(s.m, 0.9, { mx: -1, skill: true }); expect(s.p.vx).toBeLessThan(-3); expect(s.m.owner).toBe(3);
  });
});

describe('aimed shot', () => {
  it('slows time and narrows the reticle; patience beats haste', () => {
    const goals = (hold: number) => {
      let n = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const { m } = setup(16, 2, seed);
        m.players[4].x = 30.5; m.players[4].z = 0;
        steps(m, 0.2, { shoot: true });
        expect(m.aim).not.toBeNull(); expect(m.timescale).toBeLessThan(0.5);
        const wide = m.aim!.blur;
        while (m.aim && m.aim.t < hold) m.step([{ ...noInput(), shoot: true, mx: m.aim.z < 3 ? 1 : 0, mz: m.aim.y < 1.9 ? -1 : 0 }, null]);
        expect(m.aim!.blur).toBeLessThan(wide);
        steps(m, 2, {});
        n += m.score[0];
      }
      return n;
    };
    const slow = goals(1.2), quick = goals(0.45);
    expect(slow).toBeGreaterThan(10); expect(quick).toBeLessThan(slow);
  });
  it('a tap shoots at once without the camera', () => {
    const { m } = setup(18);
    steps(m, 0.05, { shoot: true }); steps(m, 0.12, {});
    expect(m.aim).toBeNull(); expect(m.stats[0].shots).toBe(1);
  });
  it('is not offered from midfield', () => {
    const { m } = setup(-5);
    steps(m, 0.3, { shoot: true }); expect(m.aim).toBeNull();
  });
});

describe('match', () => {
  it('is reproducible from its seed and always finishes', () => {
    const play = () => { const m = new Match({ human: [false, false], seed: 5, halfSeconds: 25 }); let n = 0; while (m.phase !== 'end' && n++ < 20000) m.step(); return [m.phase, ...m.score, m.ball.p.x]; };
    const a = play(); expect(a[0]).toBe('end'); expect(play()).toEqual(a);
  });
  it('keeps going when the human does nothing', () => {
    const m = new Match({ human: [true, false], seed: 3, halfSeconds: 30 });
    let n = 0; while (m.phase !== 'end' && n++ < 20000) m.step([noInput(), null]);
    expect(m.phase).toBe('end');
    for (const p of m.players) expect(Math.abs(p.x)).toBeLessThanOrEqual(PITCH.hx + 2);
  });
});

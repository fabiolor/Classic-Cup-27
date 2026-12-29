import { describe, expect, it } from 'vitest';
import { BALL, DT, GOAL, PITCH } from '../src/sim/constants';
import { collideGoals, flightStep, newBall, rollingSpin, solveLob, solveShot, stepBall } from '../src/sim/ball';
import { hyp, v3 } from '../src/sim/math';

const run = (b: ReturnType<typeof newBall>, s: number) => { for (let t = 0; t < s; t += DT) stepBall(b, DT); };

describe('ball physics', () => {
  it('rolls to a stop on grass', () => {
    const b = newBall(); b.v = v3(8, 0, 0); b.w = rollingSpin(b.v);
    run(b, 12);
    expect(hyp(b.v.x, b.v.z)).toBeLessThan(0.05);
    expect(b.p.x).toBeGreaterThan(15); expect(b.p.x).toBeLessThan(40);
  });
  it('skids and loses pace when struck without spin, until it rolls', () => {
    const b = newBall(); b.v = v3(10, 0, 0);
    run(b, 1.2);
    expect(b.v.x).toBeLessThan(6.2);
    expect(-b.w.z * BALL.r).toBeCloseTo(b.v.x, 1);
  });
  it('bounces lower every time', () => {
    const b = newBall(); b.p.y = 3;
    const tops: number[] = []; let up = false;
    for (let t = 0; t < 4; t += DT) { const vy = b.v.y; stepBall(b, DT); if (b.v.y > 0) up = true; if (up && vy > 0 && b.v.y <= 0) { tops.push(b.p.y); up = false; } }
    expect(tops.length).toBeGreaterThan(2);
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeLessThan(tops[i - 1]);
  });
  it('checks with backspin and runs on with topspin', () => {
    const go = (spin: number) => { const b = newBall(); b.p.y = 2; b.v = v3(8, 0, 0); b.w = v3(0, 0, spin); run(b, 1); return b.v.x; };
    expect(go(40)).toBeLessThan(go(0)); expect(go(-60)).toBeGreaterThan(go(0));
  });
  it('curls, yet still passes through the aimed point', () => {
    const from = v3(14, BALL.r, 5), to = v3(PITCH.hx, 1.8, -3);
    for (const spin of [-58, 0, 58]) {
      const w = v3(0, spin, 0), b = newBall();
      b.p = { ...from }; b.w = w; b.v = solveShot(from, to, 27, w);
      let side = 0;
      while (b.p.x < to.x) { flightStep(b, DT); const f = (b.p.x - from.x) / (to.x - from.x); if (f > 0.45 && !side) side = b.p.z - (from.z + (to.z - from.z) * f); }
      expect(Math.abs(b.p.y - to.y)).toBeLessThan(0.12); expect(Math.abs(b.p.z - to.z)).toBeLessThan(0.12);
      if (spin) expect(Math.sign(side)).toBe(Math.sign(spin)); 
    }
  });
  it('lands lobs on target', () => {
    const b = newBall(), w = v3(0, 0, 28);
    b.w = w; b.v = solveLob(b.p, { x: 18, z: 6 }, 0.62, w);
    do flightStep(b, DT); while (b.p.y > BALL.r);
    expect(hyp(b.p.x - 18, b.p.z - 6)).toBeLessThan(0.6);
  });
  it('comes back off the post and stays in the net', () => {
    const shoot = (z: number) => { const b = newBall(); b.p = v3(20, 1, z); b.v = v3(28, 1.5, 0); for (let i = 0; i < 180; i++) { const p = { ...b.p }; stepBall(b, DT); collideGoals(b, p); } return b; };
    expect(shoot(GOAL.hz).p.x).toBeLessThan(PITCH.hx);
    const n = shoot(1); expect(n.p.x).toBeGreaterThan(PITCH.hx); expect(n.p.x).toBeLessThan(PITCH.hx + GOAL.depth);
  });
});

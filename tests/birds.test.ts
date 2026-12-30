import { describe, expect, it } from 'vitest';
import { newBall } from '../src/sim/ball';
import { Birds, FLOCK, POST } from '../src/sim/birds';
import { DT, PITCH } from '../src/sim/constants';
import { hyp, v3 } from '../src/sim/math';
import { Match } from '../src/sim/match';

const far = v3(0, 0.13, 0);
const fly = (b: Birds, s: number, ball = far, each?: () => void) => { for (let t = 0; t < s; t += DT) { b.step(DT, true, ball, null, false); each?.(); } };
/** A flock over the middle of the pitch, and a ball about to hit one of its birds. */
function meeting() {
  const b = new Birds(5); b.launch(0); fly(b, 6.5);
  const q = b.flock[3], ball = newBall();
  ball.p = v3(q.x - 0.6, q.y, q.z); ball.v = v3(20, 2, 3);
  return { b, q, ball };
}

describe('flock', () => {
  it('flies one way, all together, with the straggler always behind', () => {
    const b = new Birds(3); b.launch(4);
    expect(b.flock.length).toBe(10);
    const d = b.dir; let min = 99, max = 0;
    fly(b, 9, far, () => {
      for (const q of b.flock) if (!q.late) expect(q.vx * d.x + q.vz * d.z).toBeGreaterThan(FLOCK.speed * 0.8);
      const along = b.flock.map((q) => q.x * d.x + q.z * d.z), gap = Math.min(...along.slice(0, -1)) - along[9];
      min = Math.min(min, gap); max = Math.max(max, gap);
    });
    expect(min).toBeGreaterThan(1); expect(max - min).toBeGreaterThan(1.5); // gains, then loses ground again
  });
  it('passes only now and then, then leaves', () => {
    const b = new Birds(8); let seen = 0, on = false, busy = 0;
    fly(b, 240, far, () => { if (b.flock.length && !on) seen++; on = b.flock.length > 0; if (on) busy += DT; });
    expect(seen).toBeGreaterThanOrEqual(2); expect(seen).toBeLessThanOrEqual(6); expect(busy).toBeLessThan(90);
  });
  it('leaves low balls alone', () => {
    const { b, q, ball } = meeting(); ball.p.y = q.y = FLOCK.clear - 0.1;
    expect(b.strike(ball)).toBe(false);
  });
  it('knocks a high ball off its line and loses one bird at most', () => {
    const { b, ball } = meeting(), before = Math.atan2(ball.v.z, ball.v.x), s = hyp(ball.v.x, ball.v.z);
    expect(b.strike(ball)).toBe(true);
    expect(hyp(ball.v.x, ball.v.z)).toBeLessThan(s * 0.8);
    expect(Math.abs(Math.atan2(ball.v.z, ball.v.x) - before)).toBeGreaterThan(0.1);
    fly(b, 1.5, ball.p, () => { expect(b.strike(ball)).toBe(false); });
    expect(b.hurt.length).toBe(1);
  });
  it('has the medics fetch the bird from anywhere and go back to their post', () => {
    const { b, ball } = meeting(); b.strike(ball);
    const stages = new Set<string>();
    fly(b, 25, far, () => { stages.add(b.medics.stage); });
    expect([...stages]).toEqual(['wait', 'out', 'load', 'back']);
    expect(b.hurt[0].state).toBe('safe'); expect(b.medics).toMatchObject(POST);
    expect(Math.abs(b.hurt[0].to.x)).toBeLessThan(PITCH.hx);
  });
  it('tells the match, which plays on', () => {
    const m = new Match({ weather: 'sun', human: [false, false], seed: 2 });
    for (let i = 0; i < 400; i++) m.step();
    m.birds.launch(0); for (let i = 0; i < 780; i++) m.step();
    const q = m.birds.flock[3]; m.phase = 'play'; m.piece = null; m.owner = -1; m.aim = null; m.events.length = 0;
    m.ball.p = v3(q.x - 0.6, q.y, q.z); m.ball.v = v3(18, 1, 0); m.step();
    expect(m.events.map((e) => e.kind)).toContain('bird'); expect(m.phase).toBe('play');
  });
});

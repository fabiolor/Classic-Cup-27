import { describe, expect, it } from 'vitest';
import { DT, PITCH, PLAYER } from '../src/sim/constants';
import { FLOCK } from '../src/sim/birds';
import { dist, v3 } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { RefKind, REFS } from '../src/sim/referee';

/** Referee alone in midfield, facing +x, with everybody else out of the way. */
function alone(seed = 3, referee: RefKind = 'normal') {
  const m = new Match({ weather: 'sun', human: [false, false], seed, referee }), r = m.referee.p;
  m.piece = null; m.owner = -1;
  for (const q of m.players) { q.x = -40; q.z = -22 + q.id * 2; }
  Object.assign(r, { x: 0, z: 0, vx: 0, vz: 0, facing: 0 });
  m.ball.p = v3(30, 0.13, 20); m.ball.v = v3();
  return { m, r };
}
const kinds = (m: Match) => m.events.filter((e) => e.kind === 'ref').map((e) => e.text);
const run = (m: Match, s: number) => { for (let t = 0; t < s; t += DT) m.referee.step(m, DT); };

describe('referee', () => {
  it('never walks onto the ball, even when it is dribbled at him', () => {
    const { m, r } = alone(); let min = 9;
    for (let k = 0; k < 8; k++) {
      m.ball.p = v3(r.x > 0 ? -18 : 18, 0.13, 0); m.ball.v = v3();
      for (let t = 0; t < 7; t += DT) { m.referee.step(m, DT); min = Math.min(min, dist(r, m.ball.p)); }
      m.ball.v = v3(Math.sign(r.x - m.ball.p.x) * 4.5, 0, 0);
      for (let t = 0; t < 2; t += DT) { m.ball.p.x += m.ball.v.x * DT; m.referee.step(m, DT); min = Math.min(min, dist(r, m.ball.p)); }
    }
    expect(min).toBeGreaterThan(2.5);
  });
  it('keeps up with play without standing on the ball', () => {
    const m = new Match({ weather: 'sun', human: [false, false], seed: 11, referee: 'normal' }); let sum = 0, n = 0;
    for (let i = 0; i < 120 * 90; i++) {
      m.step(); const r = m.referee.p;
      expect(Math.abs(r.x)).toBeLessThan(PITCH.hx + 2);
      if (m.phase === 'play' && !m.referee.down) { sum += dist(r, m.ball.p); n++; }
    }
    expect(sum / n).toBeGreaterThan(4); expect(sum / n).toBeLessThan(13);
  }, 20000);
  it('is knocked cold by a hard ball in the back, then gets up', () => {
    const { m, r } = alone();
    m.ball.p = v3(-0.6, 1, 0); m.ball.v = v3(20, 0, 0);
    for (let i = 0; i < 12; i++) { m.ball.p.x += m.ball.v.x * DT; m.referee.step(m, DT); }
    expect(kinds(m)).toEqual(['ko']); expect(r.act.kind).toBe('ko');
    expect(m.ball.v.x).toBeLessThan(5); // it came off him
    run(m, 4); expect(m.referee.down).toBe(true);
    run(m, 2); expect(m.referee.down).toBe(false);
  });
  it('shrugs off a soft one', () => {
    const { m } = alone(); m.ball.p = v3(-0.6, 0.5, 0); m.ball.v = v3(7, 0, 0);
    for (let i = 0; i < 20; i++) { m.ball.p.x += m.ball.v.x * DT; m.referee.step(m, DT); }
    expect(kinds(m)).toEqual(['bump']); expect(m.referee.down).toBe(false);
  });
  it('rolls over in agony when a sliding tackle takes him out', () => {
    const { m, r } = alone(), q = m.players[4];
    q.x = -1; q.z = 0; m.setAct(q, 'slide', 0.95, 0, 1, 0, 0);
    m.referee.step(m, DT);
    expect(kinds(m)).toEqual(['roll']);
    const x = r.x; run(m, 1.6);
    expect(r.x - x).toBeGreaterThan(2); expect(r.act.kind).toBe('roll');
    run(m, 3); expect(m.referee.down).toBe(false);
  });
  it('leaves a fouled player rolling too, until the free kick', () => {
    const { m } = alone(), p = m.players[4], q = m.players[15];
    p.x = 9; p.z = 5; q.x = 10; q.z = 5; m.ball.p = v3(10.2, 0.13, 6.4); m.setAct(p, 'slide', 0.95, 0, 1, 0, 0);
    for (let i = 0; i < 30; i++) m.step();
    expect(q.act.kind).toBe('roll'); expect(m.phase).toBe('dead');
    for (let i = 0; i < 240; i++) m.step();
    expect(m.piece?.kind ?? 'freekick').toBe('freekick'); expect(q.act.kind).not.toBe('roll');
  });
});

describe('kinds of referee', () => {
  it('draws one for each match, all three about as often, without touching anything else', () => {
    const n: Record<string, number> = {};
    for (let s = 1; s <= 300; s++) { const k = new Match({ weather: 'sun', seed: s }).referee.kind; n[k] = (n[k] ?? 0) + 1; }
    for (const k of Object.keys(REFS)) expect(n[k]).toBeGreaterThan(70);
  });
  it('the fit one outruns any player, the fat one none', () => {
    const top = (k: RefKind) => { const { m, r } = alone(3, k); r.x = -20; let v = 0; for (let t = 0; t < 4; t += DT) { m.referee.step(m, DT); v = Math.max(v, Math.hypot(r.vx, r.vz)); } return v; };
    expect(top('fit')).toBeGreaterThan(PLAYER.sprint * 1.2); expect(top('fat')).toBeLessThan(PLAYER.sprint * 0.8);
  });
  it('the fat one has to stop and get his breath back', () => {
    const { m, r } = alone(3, 'fat'); let bent = 0;
    for (let t = 0; t < 21; t += DT) { m.ball.p = v3(Math.floor(t / 7) % 2 ? -25 : 25, 0.13, 0); m.referee.step(m, DT); if (r.spent > 0) bent += DT; }
    expect(bent).toBeGreaterThan(1.5);
  });
  it('stops a player at full tilt with his belly, and does not go down', () => {
    const { m, r } = alone(3, 'fat'), q = m.players[4];
    q.x = -0.9; q.z = 0; q.vx = 9; m.referee.step(m, DT);
    expect(kinds(m)).toEqual(['belly']); expect(q.vx).toBeLessThan(3); expect(m.referee.down).toBe(false); expect(Math.abs(r.x)).toBeLessThan(0.3);
  });
});

it('the flock clears the stands at both ends', () => {
  const m = new Match({ weather: 'sun', human: [false, false], seed: 4 }); m.birds.launch(0);
  let low = 99, high = 0;
  for (let t = 0; t < 18; t += DT) {
    m.birds.step(DT, false, m.ball.p, null, false);
    for (const b of m.birds.flock) { if (Math.abs(b.x) > 51) low = Math.min(low, b.y); if (Math.abs(b.x) < 30) high = Math.max(high, b.y); }
  }
  expect(low).toBeGreaterThan(13); expect(high).toBeLessThan(FLOCK.height + 2);
});

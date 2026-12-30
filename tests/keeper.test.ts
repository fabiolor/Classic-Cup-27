import { describe, expect, it } from 'vitest';
import { AIM, AREA, DT, PITCH, SLIDE, TEAM } from '../src/sim/constants';
import { v3 } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { Input, noInput } from '../src/sim/types';

const GK = 0, CPU = TEAM + 9;
/** Everybody parked far away, `id` on the ball at (x, z). */
function scene(id: number, x: number, z: number, seed = 5) {
  const m = new Match({ human: [true, false], seed, weather: 'sun', referee: 'normal' });
  m.piece = null; m.phase = 'play'; m.referee.p.x = 30;
  m.players.forEach((q, i) => { if (q.gk) { q.x = q.team ? 39.5 : -39.5; q.z = 0; } else { q.x = 34; q.z = -22 + i * 2; } });
  const p = m.players[id]; p.x = x; p.z = z; p.facing = p.run = Math.PI;
  m.ball.p = v3(x - 0.45, 0.13, z); m.ball.v = v3(); m.owner = id; m.active[0] = id < TEAM ? id : 3;
  return { m, p };
}
const run = (m: Match, s: number, i: Partial<Input> = {}, each?: () => boolean | void) => { for (let t = 0; t < s; t += DT) { m.step([{ ...noInput(), ...i }, null]); if (each?.()) return; } };

describe('the back-pass rule', () => {
  it('makes the keeper play a team-mate\'s pass with his feet', () => {
    const { m } = scene(3, -24, 2);
    let caught = false; const look = () => { caught ||= m.piece?.kind === 'keeper' || m.events.some((e) => e.kind === 'catch' || e.kind === 'save'); m.events.length = 0; };
    run(m, 0.05, { mx: -1, pass: true }, look); run(m, 3, {}, () => { look(); return m.owner === GK; });
    expect(caught).toBe(false); expect(m.owner).toBe(GK); expect(m.active[0]).toBe(GK);
    // And from there he is played like anybody else.
    const x = m.players[GK].x; run(m, 0.8, { mx: 1 }, look);
    expect(m.players[GK].x).toBeGreaterThan(x + 2); expect(caught).toBe(false);
    run(m, 0.05, { mx: 1, pass: true }, look); run(m, 0.4, {}, look); expect(m.owner).not.toBe(GK); expect(caught).toBe(false);
  });
  it('does not apply to an opponent\'s ball', () => {
    const { m } = scene(3, 20, 20); m.owner = -1; m.lastTouch = 1; m.ball.p = v3(-30, 0.13, 0.3); m.ball.v = v3(-9, 0, 0);
    let caught = false; run(m, 3, {}, () => (caught ||= m.piece?.kind === 'keeper'));
    expect(caught).toBe(true);
  });
});

describe('a sliding tackle that wins the ball', () => {
  it('leaves the other man on the floor and the ball with whoever slid', () => {
    let kept = 0, won = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { m, p: foe } = scene(CPU, 0, 0, seed), p = m.players[3];
      p.x = -2; p.z = 0.2; foe.think = 1; m.active[0] = 3; m.startTackle(p, 'slide', 0);
      run(m, 0.5, {}, () => m.owner !== CPU);
      if (!m.events.some((e) => e.kind === 'tackle' && e.power === 8)) continue; // did not get there
      won++; expect(foe.act.kind).toBe('stumble');
      run(m, SLIDE.trip * 0.9, { mx: 1 }); expect(m.owner).not.toBe(CPU);
      run(m, 0.8, { mx: 1 }); if (m.owner === 3) kept++;
    }
    expect(won).toBeGreaterThan(9); expect(kept / won).toBeGreaterThan(0.6);
  });
});

describe('taking aim', () => {
  it('works from the edge of range down to half way between the two boxes', () => {
    expect(AIM.near).toBe((AREA.depth + AREA.small) / 2);
    for (const [gap, ok] of [[24, true], [12, true], [AIM.near + 0.3, true], [AIM.near - 0.3, false], [4, false], [26, false]] as [number, boolean][]) {
      const { m, p } = scene(9, PITCH.hx - gap, 0); p.facing = p.run = 0; m.ball.p.x = p.x + 0.45;
      expect(m.canAim(p), `${gap} m`).toBe(ok);
      run(m, 0.2, { shoot: true }); expect(!!m.aim, `${gap} m`).toBe(ok);
    }
  });
  const duel = (seed: number) => { const s = scene(CPU, -24, 3, seed); let i = 0; while (!s.m.takeAim(s.p) && i++ < 200); return s; };
  it('hands the goalkeeper over for the computer\'s aimed shot, and takes him back afterwards', () => {
    const { m } = duel(5), gk = m.players[GK];
    expect(m.guard!.id).toBe(GK);
    m.step([noInput(), null]); expect(m.active[0]).toBe(GK);
    // The shooter runs towards -x: right on screen is -z.
    const z = gk.z; run(m, 0.15, { mx: 1 }); expect(gk.z).toBeLessThan(z - 0.2);
    run(m, 0.02, { mx: 1, shoot: true }); expect(gk.act.kind).toBe('dive'); expect(gk.act.x).toBe(-1);
    run(m, 4, {}, () => !m.guard); expect(m.guard).toBeNull();
    run(m, 0.5); expect(m.active[0]).not.toBe(GK);
  });
  it('gives a chance to whoever waits and dives the right way, none to whoever does nothing', () => {
    let idle = 0, good = 0;
    for (let seed = 1; seed <= 40; seed++) for (const play of [false, true]) {
      const { m } = duel(seed), gk = m.players[GK]; let goal = false;
      for (let t = 0; t < 3 && !goal; t += DT) {
        const T = (gk.x - m.ball.p.x) / (m.ball.v.x || -1), z = m.ball.p.z + m.ball.v.z * T, go = play && !m.aim && !!m.guard && m.guard.free > 0.35;
        m.step([{ ...noInput(), mx: go ? -Math.sign(z - gk.z) : 0, shoot: go }, null]);
        goal = m.events.some((e) => e.kind === 'goal'); m.events.length = 0;
      }
      if (goal) { if (play) good++; else idle++; }
    }
    expect(idle).toBeGreaterThan(25); expect(good).toBeLessThan(idle * 0.7);
  });
  it('is dropped when the ball is taken away', () => {
    const { m, p } = duel(5); m.owner = 3; m.players[3].x = p.x - 0.5; m.players[3].z = p.z;
    run(m, 0.5); expect(m.aim).toBeNull(); expect(m.guard).toBeNull(); expect(m.timescale).toBe(1);
  });
  it('never happens between two computers', () => {
    const m = new Match({ human: [false, false], seed: 5 }); for (let i = 0; i < 120 * 60; i++) { m.step(); expect(m.aim).toBeNull(); }
  });
});

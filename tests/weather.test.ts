import { describe, expect, it } from 'vitest';
import { newBall, rollingSpin, stepBall } from '../src/sim/ball';
import { DT, PITCH } from '../src/sim/constants';
import { v3 } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { noInput } from '../src/sim/types';
import { passSpeed } from '../src/sim/passing';
import { GROUNDS, PLANS, Plan, WEATHER, Weather, forecast } from '../src/sim/weather';

/** Rolls a ball from the origin at `v` m/s for `s` seconds: how far it got and how fast it still is. */
function roll(on: keyof typeof GROUNDS | undefined, v: number, s: number) {
  const b = newBall(); b.v = v3(v, 0, 0); b.w = rollingSpin(b.v);
  for (let t = 0; t < s; t += DT) stepBall(b, DT, on && GROUNDS[on]);
  return { x: b.p.x, v: b.v.x };
}
/** Share of the pitch of a given kind. */
function cover(w: Weather, kind: string) {
  let n = 0, k = 0;
  for (let x = -PITCH.hx; x <= PITCH.hx; x += 0.7) for (let z = -PITCH.hz; z <= PITCH.hz; z += 0.7) { n++; if (w.surface(x, z).kind === kind) k++; }
  return k / n;
}

describe('ground', () => {
  it('stops the ball in water and snow, slows it in mud, never on ice', () => {
    const water = roll('water', 10, 4), snow = roll('snow', 10, 4), mud = roll('mud', 10, 1), grass = roll(undefined, 10, 1), ice = roll('ice', 10, 10);
    expect(water.v).toBe(0); expect(water.x).toBeLessThan(2.5);
    expect(snow.v).toBe(0); expect(snow.x).toBeLessThan(15);
    expect(mud.v).toBeLessThan(grass.v - 2); expect(mud.v).toBeGreaterThan(4);
    expect(ice.v).toBeGreaterThan(3);
  });
  it('is known to whoever passes: the ball arrives with pace on snow too', () => {
    const v = passSpeed(18, 0, GROUNDS.snow.roll), b = newBall(); b.v = v3(v, 0, 0); b.w = rollingSpin(b.v);
    for (let i = 0; i < 1000 && b.p.x < 18; i++) stepBall(b, DT, GROUNDS.snow);
    expect(b.p.x).toBeGreaterThan(17.9); expect(b.v.x).toBeGreaterThan(7);
  });
});

describe('weather', () => {
  it('draws every plan about as often as it should', () => {
    const n: Record<string, number> = {}, N = 20000;
    for (let s = 1; s <= N; s++) { const p = forecast(s * 13); n[p] = (n[p] ?? 0) + 1; }
    for (const k of Object.keys(PLANS) as Plan[]) expect(Math.abs((n[k] ?? 0) / N - PLANS[k] / 100)).toBeLessThan(0.015);
    for (let s = 1; s <= 30; s++) expect(new Match({ seed: s * 13 }).weather.plan).toBe(forecast(s * 13));
  });
  it('changes at most once, says so, and leaves the ground it promised', () => {
    for (const [plan, kind, share] of [['sun-rain', 'water', WEATHER.puddles], ['rain-mud', 'mud', WEATHER.mud], ['rain-ice', 'ice', WEATHER.ice]] as [Plan, string, number][]) {
      const w = new Weather(5, plan); let told = 0;
      for (let t = 0; t <= 240; t += 0.1) if (w.step(t, 240)) told++;
      expect(told).toBe(1); expect(w.at).toBeGreaterThan(0.2); expect(w.at).toBeLessThan(0.65);
      expect(Math.abs(cover(w, kind) - share)).toBeLessThan(share * 0.4);
      expect(w.rain).toBe(plan === 'sun-rain' ? 1 : 0);
      if (plan !== 'sun-rain') expect(cover(w, 'water')).toBe(0);
    }
  });
  it('keeps the centre spot dry', () => { for (let s = 1; s < 40; s++) expect(new Weather(s, 'rain').surface(0, 0).kind).toBe('grass'); });
  it('sends no birds up in the rain, in the snow or over ice', () => {
    for (const weather of ['rain', 'snow', 'rain-ice'] as Plan[]) {
      const m = new Match({ human: [false, false], seed: 4, weather });
      if (weather === 'rain-ice') { m.half = 2; m.time = m.halfSeconds * 0.3; }
      for (let i = 0; i < 120 * 70; i++) { m.step(); expect(m.birds.flock.length).toBe(0); }
    }
  }, 20000);
  it('keeps a sliding tackle going to the end of the ice, and no further', () => {
    const length = (kind: 'ice' | 'mud' | 'wet', edge: number) => {
      const m = new Match({ human: [false, false], seed: 3, weather: 'sun' }), p = m.players[5];
      m.phase = 'play'; m.piece = null; m.players.forEach((q, i) => { if (q !== p) { q.x = -38; q.z = -25 + i * 2; } });
      m.weather.surface = (x: number) => (x < edge ? GROUNDS[kind] : GROUNDS.wet);
      m.referee.p.x = -30; p.x = 0; p.z = 12; m.ball.p = v3(-38, 0.13, 26); m.startTackle(p, 'slide', 0);
      let n = 0; while (p.act.kind === 'slide' && n++ < 120 * 20) { m.ball.p = v3(-38, 0.13, 20); m.ball.v = v3(); m.step(); } // the ball stays in play
      return p.x;
    };
    const grass = length('wet', 0), mud = length('mud', 99), short = length('ice', 8), long = length('ice', 20);
    expect(grass).toBeLessThan(3.5); expect(mud).toBeGreaterThan(grass * 1.25); expect(mud).toBeLessThan(grass * 1.8);
    expect(short).toBeGreaterThan(8); expect(short).toBeLessThan(8 + grass);
    expect(long).toBeGreaterThan(20); expect(long).toBeLessThan(20 + grass);
    expect(length('ice', 99)).toBeLessThan(PITCH.hx + 2.1); // the pitch ends before the ice does
  });
  it('lets the player switch away from someone sliding on ice', () => {
    const m = new Match({ human: [true, false], seed: 3, weather: 'sun' }), p = m.players[5];
    m.phase = 'play'; m.piece = null; m.weather.surface = () => GROUNDS.ice;
    p.x = 0; p.z = 12; m.active[0] = 5; m.owner = 15; m.lastTouch = 1; m.players[15].x = 20; m.ball.p = v3(20.4, 0.13, m.players[15].z); m.startTackle(p, 'slide', 0);
    for (let i = 0; i < 60; i++) m.step([noInput(), null]);
    expect(p.act.kind).toBe('slide'); m.active[0] = 5; (m as any).switchCd[0] = 9; // whatever the automatic switch has done meanwhile
    m.step([{ ...noInput(), skill: true }, null]);
    expect(m.active[0]).not.toBe(5); expect(p.act.kind).toBe('slide');
  });
  it('is part of what the seed decides', () => {
    const run = () => { const m = new Match({ human: [false, false], seed: 21, weather: 'rain-ice' }); for (let i = 0; i < 6000; i++) m.step(); return JSON.stringify([m.ball, m.score, m.weather.at]); };
    expect(run()).toBe(run());
  }, 20000);
});

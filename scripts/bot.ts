import { Match, dirOf } from '../src/sim/match';
import { clamp, rng } from '../src/sim/math';
import { Input, noInput } from '../src/sim/types';

/**
 * Stand-in for a person at the keyboard: eight directions, sees the game a moment late, picks
 * passes with some error. It plays through the same Input a human does. It is no real player: it never aims a
 * shot, hardly uses skills, and dashes at random.
 */
export function novice(seed: number) {
  const rand = rng(seed), queue: Input[] = [], OCT = Math.PI / 4;
  let held = 0, inp = noInput();
  return (m: Match): Input => {
    const id = m.active[0], p = m.players[id];
    if (m.guard) {
      // In goal: shuffles towards where the shot seems to go, and dives a quarter of a second after it is off.
      inp = noInput(); queue.length = 0; held = 0;
      const g = m.players[m.guard.id], b = m.ball, T = (g.x - b.p.x) / (b.v.x || 1), z = m.aim ? m.aim.z : b.p.z + b.v.z * clamp(T, 0, 1.5);
      if (Math.abs(z - g.z) > 0.3) inp.mx = Math.sign(z - g.z) * -dirOf(g.team);
      inp.shoot = !m.aim && m.guard.free > 0.25 + 0.1;
      return inp;
    }
    if (m.tick % 6 === 0) {
      inp = noInput();
      const point = (a: number) => { const o = Math.round(a / OCT) * OCT; inp.mx = Math.cos(o); inp.mz = Math.sin(o); };
      if (p && (m.owner === id || m.piece?.taker === id)) {
        held += 0.05;
        const D = m.goalDist(p, 0); let best: [number, number] | null = null, bs = -9;
        for (let i = 0; i < 8; i++) {
          const x = Math.cos(i * OCT), z = Math.sin(i * OCT), q = m.pickMate(p, x, z);
          if (!q) continue;
          const foe = Math.min(...m.foes(q).map((f) => Math.hypot(f.x - q.x, f.z - q.z)));
          const s = (D - m.goalDist(q, 0)) / 10 + Math.min(foe, 6) / 4 + rand() * 2.2;
          if (s > bs) { bs = s; best = [x, z]; }
        }
        point(Math.atan2(-p.z, m.goalDist({ x: 0, z: 0 }, 0) - p.x));
        inp.sprint = held < 0.5 && rand() < 0.15;
        if (D < 18 && held > 0.2) inp.shoot = m.tick % 12 === 0;
        else if (held > 1 && best) { [inp.mx, inp.mz] = best; inp.pass = m.tick % 12 === 0; }
      } else if (p) {
        held = 0;
        const i = m.path[4] ?? m.ball.p, d = Math.hypot(i.x - p.x, i.z - p.z);
        if (d > 0.6) point(Math.atan2(i.z - p.z, i.x - p.x));
        inp.sprint = d > 3 && rand() < 0.08;
        inp.pass = d < 1.6 && m.tick % 36 === 0 && m.owner >= 0;
      }
      if (p && p.tired > 0) inp.sprint = false;
    }
    queue.push(inp);
    return queue.length > 30 ? queue.shift()! : noInput(); // a quarter of a second to react
  };
}

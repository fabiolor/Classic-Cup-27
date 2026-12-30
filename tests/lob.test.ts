import { expect, it } from 'vitest';
import { PLAYER } from '../src/sim/constants';
import { dist } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { LOB, planLob } from '../src/sim/passing';
import { noInput } from '../src/sim/types';

const flight = (L: number) => 0.45 + Math.sqrt(L) * 0.27;
function scene(foe: { x: number; z: number }) {
  const m = new Match({ seed: 2, weather: 'sun' }), mate = m.players[7];
  m.players.forEach((p, i) => { p.x = -38; p.z = -24 + i; p.vx = p.vz = 0; });
  mate.x = 8; mate.z = 0; m.players[15].x = foe.x; m.players[15].z = foe.z;
  return { m, mate, foe: m.players[15], from: { x: -12, z: 0 } };
}
it('hangs a high ball on the side of the team-mate where the opponent is not', () => {
  for (const [x, z] of [[8, 1.5], [8, -1.5], [6.5, 0], [9.5, 0]]) {
    const { m, mate, foe, from } = scene({ x, z }), at = planLob(m.players, from, mate, flight);
    expect(dist(at, foe)).toBeGreaterThan(dist(at, mate));
    // Within his reach by the time it comes down.
    expect(dist(at, mate) / PLAYER.sprint).toBeLessThan(flight(dist(from, at) + LOB.drop));
  }
});
it('leaves it at his feet, or a little ahead, when nobody is around', () => {
  const { m, mate, from } = scene({ x: -30, z: 20 }), at = planLob(m.players, from, mate, flight);
  expect(dist(at, mate)).toBeLessThan(2.1); expect(at.x).toBeGreaterThanOrEqual(mate.x);
});
it('is brought down by the team-mate it was meant for', () => {
  const { m, mate } = scene({ x: 10, z: 0 }), p = m.players[2];
  m.phase = 'play'; m.piece = null; p.x = -12; p.z = 0; m.owner = p.id; m.ball.p = { x: -11.6, y: 0.13, z: 0 };
  m.startLob(p, 1, 0, mate.id);
  let i = 0; while (i++ < 400 && m.owner !== mate.id) m.step([noInput(), null]); // hands off the keys
  expect(m.owner).toBe(mate.id);
});

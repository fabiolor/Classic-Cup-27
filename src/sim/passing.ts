import { BALL, PITCH, PLAYER, TEAM } from './constants';
import { clamp, dist, hyp, segDist } from './math';
import type { Player } from './types';

type XZ = { x: number; z: number };
const sign = (team: 0 | 1) => (team === 0 ? 1 : -1);

/**
 * Launch speed for a rolling pass that covers L metres and still arrives with pace.
 * Closed form of dv/ds = -(roll + drag v^2) / v, i.e. the same grass the ball will meet.
 */
export function passSpeed(L: number, extra = 0, roll = BALL.roll) {
  const arrive = arrival(L) + extra, r = roll / BALL.drag;
  return Math.min(Math.sqrt((arrive * arrive + r) * Math.exp(2 * BALL.drag * L) - r), 25);
}
const arrival = (L: number) => 7.5 + Math.min(L, 30) * 0.08;
export const passTime = (L: number, extra = 0, roll = BALL.roll) => L / ((passSpeed(L, extra, roll) + arrival(L) + extra) / 2);

/** Smallest margin between a pass lane and any opponent able to step into it. */
export function laneClear(players: Player[], from: XZ, to: XZ, team: 0 | 1): number {
  let c = 9;
  const L = dist(from, to);
  for (const q of players) {
    if (q.team === team) continue;
    const s = segDist(q, from, to);
    if (s.t < 0.02) continue;
    // The further along the lane, the longer an opponent has to step across.
    c = Math.min(c, s.d - 0.6 - Math.max(0, (s.t * L) / 11.5 - 0.3) * 6);
  }
  return c;
}

// Where each role wants to end up when his team attacks: `x` metres from the goal line, `z` lane.
const ZONES: { x: number; z: number }[] = [
  { x: 60, z: 0 },
  { x: 14, z: -0.9 }, { x: 40, z: -0.3 }, { x: 40, z: 0.3 }, { x: 14, z: 0.9 },
  { x: 8, z: -0.62 }, { x: 17, z: -0.2 }, { x: 17, z: 0.2 }, { x: 8, z: 0.62 },
  { x: 7, z: -0.17 }, { x: 7, z: 0.17 },
];
/** Unit vector of a player's attacking run: towards his zone, never backwards. */
export function runDir(p: Player): XZ {
  const d = sign(p.team), zone = ZONES[p.id % TEAM];
  const dx = Math.max(PITCH.hx - zone.x - p.x * d, 5), dz = zone.z * d * PITCH.hz - p.z;
  const l = hyp(dx, dz * 0.8) || 1;
  return { x: (dx / l) * d, z: (dz * 0.8) / l };
}

/**
 * Seconds in hand over the quickest opponent, anywhere along the ball's way: negative means it
 * gets cut out. For a lofted ball only the landing counts.
 */
export function margin(players: Player[], a: XZ, b: XZ, T: number, team: 0 | 1, ground: boolean): number {
  let m = 2;
  const L = dist(a, b);
  for (const q of players) {
    if (q.team === team || q.fooled > 0) continue;
    for (let k = ground ? 1 : 5; k <= 5; k++) {
      const f = k / 5, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
      if (f * L < 1.5) continue;
      m = Math.min(m, READ + Math.max(0, hyp(q.x - x, q.z - z) - 0.7) / (PLAYER.sprint * 0.93 * q.attr.speed) - T * f);
    }
  }
  return m;
}
const READ = 0.34; // an opponent's reaction time

export interface PassPlan { x: number; z: number; time: number; safe: number; run: boolean; extra: number; roll: number }
/** Average grip of the ground between two points, and metres of standing water to cross. */
export type Lane = (ax: number, az: number, bx: number, bz: number) => { roll: number; water: number };
const DRY: Lane = () => ({ roll: BALL.roll, water: 0 });

/**
 * Where to send the ball. Backwards it goes to feet. Forwards it goes where the team-mate will be:
 * the ball and his run towards his attacking zone meet at the same moment. Longer runs are
 * preferred, as long as no opponent gets to the ball first.
 */
export function planPass(players: Player[], from: XZ, mate: Player, flight?: (L: number) => number, lane: Lane = DRY): PassPlan {
  const d = sign(mate.team), L0 = dist(from, mate) || 1, ground = !flight;
  const keep = (x: number, z: number) => ({ x: clamp(x, -PITCH.hx + 1.5, PITCH.hx - 2.5), z: clamp(z, -PITCH.hz + 1.5, PITCH.hz - 1.5) });
  const forward = ((mate.x - from.x) * d) / L0;
  const RUN = PLAYER.sprint * 0.85 * mate.attr.speed;
  const u = runDir(mate), along = mate.vx * u.x + mate.vz * u.z;
  const late = clamp((RUN - along) / PLAYER.accel, 0, 0.4) * 0.6; // time lost getting up to speed
  // A ball chasing a runner needs more pace than one played across him.
  const chase = Math.max(0, ((mate.x - from.x) * u.x + (mate.z - from.z) * u.z) / L0);
  const { roll } = lane(from.x, from.z, mate.x, mate.z);
  let best: PassPlan | null = null, bs = -1e9;
  const shares = forward < -0.2 || mate.gk ? [0] : [1, 0.75, 0.5, 0.3, 0];
  for (const firm of ground ? [0, 3.5] : [0]) for (const share of shares) {
    const extra = share * chase * 3.5 + firm, travel = flight ?? ((L: number) => passTime(L, extra, roll));
    let T = travel(L0), at = keep(mate.x, mate.z);
    for (let i = 0; i < 4; i++) {
      if (share) {
        const run = clamp((T - late) * RUN * share, 0, 9);
        at = keep(mate.x + u.x * run, mate.z + u.z * run);
      } else {
        const v = hyp(mate.vx, mate.vz) || 1, lead = Math.min(v * T, 2.5) / v;
        at = keep(mate.x + mate.vx * lead, mate.z + mate.vz * lead);
      }
      T = travel(dist(from, at));
    }
    // A puddle on the way swallows the ball: as good as an opponent standing there.
    const safe = margin(players, from, at, T, mate.team, ground) - (ground ? Math.min(lane(from.x, from.z, at.x, at.z).water, 2) * 0.6 : 0);
    // The long run is worth it only when it is on; a tight lane calls for the least bad ball, hit harder.
    const s = clamp(safe, -1.5, 0.35) * 3 + share * (safe > 0.15 ? 0.8 : 0.2) - firm * 0.05;
    if (s > bs) { bs = s; best = { ...at, time: T, safe, run: share > 0, extra, roll }; }
  }
  return best!;
}

/** High balls. They are won in the air, at chest height, a couple of metres short of where they would land. */
export const LOB = {
  drop: 2, // metres between the two
  early: 0.18, // and seconds
  reach: [2, 4, 6, 8], ways: 12, // spots tried around the team-mate
  ahead: 0.05, run: 0.06, // worth of a metre gained towards goal, cost of a metre he has to run
};
/**
 * Where to hang a high ball: in the space near the team-mate that he reaches in time and the
 * quickest opponent does not. `x`, `z` is where it is brought down, not where it would land.
 */
export function planLob(players: Player[], from: XZ, mate: Player, flight: (L: number) => number) {
  const d = sign(mate.team), RUN = PLAYER.sprint * 0.85 * mate.attr.speed;
  const T0 = flight(dist(from, mate)), v = hyp(mate.vx, mate.vz) || 1, lead = Math.min(v * T0 * 0.5, 2.5) / v;
  const cx = mate.x + mate.vx * lead, cz = mate.z + mate.vz * lead; // where his own run is taking him
  let best = { x: cx, z: cz, safe: -9 }, bs = -1e9;
  for (const r of [0, ...LOB.reach]) for (let i = 0; i < (r ? LOB.ways : 1); i++) {
    const a = (i / LOB.ways) * Math.PI * 2;
    const at = { x: clamp(cx + Math.cos(a) * r, -PITCH.hx + 1.5, PITCH.hx - 2.5), z: clamp(cz + Math.sin(a) * r, -PITCH.hz + 1.5, PITCH.hz - 1.5) };
    const T = flight(dist(from, at) + LOB.drop) - LOB.early, run = dist(mate, at);
    const late = Math.max(0, 0.15 + Math.max(0, run - 0.5) / RUN - T);
    const safe = margin(players, from, at, T, mate.team, false) - late;
    const s = clamp(safe, -1.5, 0.6) * 3 - late * 6 + (at.x - mate.x) * d * LOB.ahead - run * LOB.run;
    if (s > bs) { bs = s; best = { ...at, safe }; }
  }
  return best;
}

import { bounceOff } from './ball';
import { BALL, PITCH, SLIDE, PLAYER } from './constants';
import { clamp, dist, hyp, lerp, rng, segDist, turnTo, wrap } from './math';
import type { Match } from './match';
import type { ActKind, Player } from './types';

/** The referee: always near the play, sometimes in it. */
export const REF = {
  nosy: 0.68, every: [5, 9], // now and then he wants a better look: distance shrinks to this fraction, for a few seconds
  ko: 10, // a ball this fast in the back flattens him
  daze: 16, // from the front he sees it coming: it takes this much to put him on the floor
  down: 5.2, roll: 3.8, // seconds on the ground: knocked out, and in agony after a sliding tackle
};
export type RefKind = 'normal' | 'fit' | 'fat';
export interface RefStyle {
  behind: number; aside: number; // metres from the ball: closer than a real one, so that he gets in the way
  keep: number; retreat: number; // he never walks onto the ball: inside this radius he backs off, this fast
  jog: number; sprint: number;
  dodge: number; // chance of hopping out of the way of a ball he sees coming
  wide: number; // how much more room his body takes than a player's
  range: { x: number; z: number }; // how far from the centre spot he is willing to go
  wind: number; rest: number; // seconds of running he has in him, and seconds bent double afterwards
  belly: number; // a player running into him faster than this bounces off; Infinity: he gets flattened instead
}
/** One of these is drawn for every match. */
export const REFS: Record<RefKind, RefStyle> = {
  normal: { behind: 3.6, aside: 5.4, keep: 3.6, retreat: 5.6, jog: 5.6, sprint: 8.4, dodge: 0.5, wide: 1, range: { x: 36, z: 24 }, wind: Infinity, rest: 0, belly: Infinity },
  // Faster than anybody on the pitch without a dash. Always on top of the play, never underneath it.
  fit: { behind: 3.8, aside: 5.6, keep: 4.2, retreat: 9, jog: 7.5, sprint: 10.2, dodge: 0.95, wide: 1, range: { x: 36, z: 24 }, wind: Infinity, rest: 0, belly: Infinity },
  // Cannot keep up, so he does not try: he waits in the middle, ahead of the ball, where everything passes sooner or later.
  fat: { behind: -3, aside: 1.5, keep: 2.6, retreat: 1.6, jog: 4, sprint: 5.2, dodge: 0, wide: 1.8, range: { x: 28, z: 14 }, wind: 4.5, rest: 2.2, belly: 7 },
};

/** Rolling over in pain: metres covered and seconds taken before it turns into rocking and holding the shin. */
export const ROLL = { time: 1.5, length: 3.1 };
export const rollSpeed = (t: number) => (t < ROLL.time ? (2 * ROLL.length / ROLL.time) * (1 - t / ROLL.time) : 0);
/** Which way to face so that a body lying down rolls towards (x, z). */
export const rollFacing = (x: number, z: number) => Math.atan2(-x, z);

/** Drawn apart from everything else, so that choosing him by hand leaves the rest of the match as it was. */
const pick = (seed: number): RefKind => (['normal', 'fit', 'fat'] as const)[Math.floor(rng(seed ^ 0x1b873593)() * 3)];

export class Referee {
  p: Player;
  style: RefStyle;
  private run = 0; // seconds of running since he last got his breath back
  private rand: () => number;
  private way = 1; private side = 1; private turned = 0; // direction of play and flank, both slow to change
  private going = false; private deaf = 0; private dodge = 0; private bounced = 0;
  private close = false; private mood = 6;
  private seen = -1; // the kick he has already reacted to: one decision each

  constructor(seed: number, like: Player, readonly kind: RefKind = pick(seed)) {
    this.rand = rng(seed ^ 0x2f6e2b1); this.style = REFS[kind];
    this.p = { ...like, attr: { ...like.attr }, id: 50, num: { normal: 0, fit: 2, fat: 5 }[kind], // the number only picks a face
       team: 0, gk: false, x: -4, z: 9, act: { kind: 'none', t: 0, dur: 0, contact: 0, x: 0, y: 0, z: 0 } };
  }

  get down() { const k = this.p.act.kind; return k === 'ko' || k === 'roll' || k === 'stumble'; }
  private act(kind: ActKind, dur = 0, x = 0, z = 0) { this.p.act = { kind, t: 0, dur, contact: 0, x, y: 0, z }; }

  /** Behind the play and off to one side, on the diagonal that real referees run. */
  private post(m: Match, dt: number) {
    const b = m.next ?? m.piece ?? m.ball.p, team = m.next?.team ?? (m.owner >= 0 ? m.players[m.owner].team : m.lastTouch);
    const way = team === 0 ? 1 : -1, side = Math.sign(-(b.x / PITCH.hx) * 12 - b.z) || 1;
    this.turned = way === this.way && side === this.side ? 0 : this.turned + dt;
    if (this.turned > 0.9) { this.way = way; this.side = side; this.turned = 0; }
    if ((this.mood -= dt) <= 0) { this.close = !this.close; this.mood = REF.every[0] + this.rand() * (REF.every[1] - REF.every[0]); }
    const k = this.close && !m.piece && !m.next ? REF.nosy : 1;
    const { behind, aside, range } = this.style;
    return { x: clamp(b.x - this.way * behind * k, -range.x, range.x), z: clamp(b.z + this.side * aside * k, -range.z, range.z) };
  }

  /** Play was stopped and restarted elsewhere: be there, unless he is still on the floor. */
  relocate(m: Match) {
    if (this.down && m.piece && dist(this.p, m.piece) > 3) return;
    this.turned = 9; this.post(m, 0); // no hesitation about which side to be on
    const q = this.post(m, 0);
    if (m.piece?.kind === 'kickoff') { q.x = -this.way * 5; q.z = 8.5; }
    Object.assign(this.p, { x: q.x, z: q.z, vx: 0, vz: 0, facing: Math.atan2(m.ball.p.z - q.z, m.ball.p.x - q.x) });
    this.act('none'); this.going = false;
  }

  /** Blows the whistle and shows which way the restart goes. */
  signal(x: number, z: number) { if (!this.down) this.act('point', 1.3, x, z); }

  step(m: Match, dt: number) {
    const p = this.p, a = p.act, b = m.ball, { keep, retreat, jog, sprint, wind, rest } = this.style;
    if (wind < Infinity) {
      p.tired = 1; p.spent = Math.max(0, p.spent - dt); // never quite recovered
      if (hyp(p.vx, p.vz) > 1) this.run += dt; else this.run = Math.max(0, this.run - dt * 0.5);
      if (this.run > wind) { this.run = 0; p.spent = rest; }
    }
    a.t += dt; this.deaf -= dt; this.dodge -= dt; this.bounced -= dt;
    if (a.kind !== 'none' && a.t >= a.dur) this.act('none');
    let wx = 0, wz = 0, acc = 22;
    if (a.kind === 'roll') { const s = rollSpeed(a.t); wx = a.x * s; wz = a.z * s; acc = 200; }
    else if (a.kind === 'ko' || a.kind === 'stumble') acc = 9;
    else if (a.kind !== 'point' && m.phase !== 'half') {
      const t = this.post(m, dt), d = dist(p, t);
      if (d > (this.close ? 1.4 : 2.8)) this.going = true; else if (d < 0.7) this.going = false;
      if (this.going && p.spent <= 0) { const s = lerp(2.4, d > 5 ? sprint : jog, clamp(d / 3.5, 0, 1)); wx = ((t.x - p.x) / d) * s; wz = ((t.z - p.z) / d) * s; }
      // Never at the ball: what would take him inside the circle is turned into going round it, and he
      // gives ground to a dribble coming his way.
      const ox = p.x - b.p.x, oz = p.z - b.p.z, o = hyp(ox, oz) || 1;
      if (o < keep + 1.2 && !m.piece) {
        const nx = ox / o, nz = oz / o, inward = Math.min(0, wx * nx + wz * nz), k = clamp((keep + 1.2 - o) / 1.2, 0, 1);
        wx -= nx * inward * k; wz -= nz * inward * k;
        const out = clamp((keep - o) * 5, 0, retreat); // he moves back at a run, not at a dash: a quick ball still finds him
        wx += nx * out; wz += nz * out;
        const s = hyp(wx, wz); if (s > sprint) { wx *= sprint / s; wz *= sprint / s; }
      }
      // He does try to hop out of the way of what he sees coming.
      const s = hyp(b.v.x, b.v.z), rx = p.x - b.p.x, rz = p.z - b.p.z, along = s ? (rx * b.v.x + rz * b.v.z) / s : 0, off = s ? (rx * -b.v.z + rz * b.v.x) / s : 0;
      if (m.owner < 0 && s > 7 && along > 0 && along < s * 0.6 && Math.abs(off) < 1 && this.seen !== m.struck && Math.abs(wrap(m.bearing(p, b.p) - p.facing)) < 1.4) { this.seen = m.struck; this.dodge = this.rand() < this.style.dodge ? 0.45 : 0; }
      if (this.dodge > 0 && s > 0) { const e = Math.sign(off) || 1; wx = (-b.v.z / s) * e * 4.5; wz = (b.v.x / s) * e * 4.5; acc = 40; }
    }
    const dx = wx - p.vx, dz = wz - p.vz, dl = hyp(dx, dz), f = dl > acc * dt ? (acc * dt) / dl : 1;
    p.vx += dx * f; p.vz += dz * f; p.x += p.vx * dt; p.z += p.vz * dt;
    p.x = clamp(p.x, -PITCH.hx - 1, PITCH.hx + 1); p.z = clamp(p.z, -PITCH.hz - 1.5, PITCH.hz + 1.5);
    const want = a.kind === 'roll' ? rollFacing(a.x, a.z) : a.kind === 'ko' || a.kind === 'point' ? Math.atan2(a.z, a.x)
      : a.kind === 'stumble' ? p.facing : hyp(p.vx, p.vz) > 3.4 ? Math.atan2(p.vz, p.vx) : m.bearing(p, b.p);
    p.facing = turnTo(p.facing, want, (this.down ? 16 : 8) * dt);
    if (this.down) return;
    this.bodies(m);
    if (!this.down) this.ball(m);
  }

  private fall(m: Match, kind: 'ko' | 'roll' | 'stumble', dur: number, x: number, z: number, push: number) {
    const s = hyp(x, z) || 1;
    this.act(kind, dur, x / s, z / s); this.dodge = 0;
    if (kind !== 'roll') { this.p.vx = (x / s) * push; this.p.vz = (z / s) * push; }
    m.emit('ref', { text: kind, power: push });
  }
  private behind(x: number, z: number) { return x * Math.cos(this.p.facing) + z * Math.sin(this.p.facing) > 0.05 * hyp(x, z); }

  private bodies(m: Match) {
    const p = this.p, { wide, belly } = this.style;
    for (const q of m.players) {
      const dx = p.x - q.x, dz = p.z - q.z;
      if (dx > 1.6 || dx < -1.6 || dz > 1.6 || dz < -1.6) continue;
      const a = q.act;
      if (a.kind === 'slide' && a.t < SLIDE.reach && segDist(p, q, { x: q.x + a.x * 0.8, z: q.z + a.z * 0.8 }).d < 0.6) return this.fall(m, 'roll', REF.roll, a.x, a.z, 4);
      if (q.act.kind === 'roll' || q.act.kind === 'stumble') continue;
      const d = hyp(dx, dz), min = PLAYER.r * (1 + wide);
      if (d >= min || d < 1e-4) continue;
      const into = (q.vx * dx + q.vz * dz) / d;
      if (into > belly) {
        if (q.act.kind === 'dash') m.setAct(q, 'none', 0);
        q.vx *= 0.15; q.vz *= 0.15; if (this.bounced <= 0) m.emit('ref', { text: 'belly', power: into, id: q.id });
        this.bounced = 0.5;
      } else if (into > 8.2 && belly === Infinity) return this.fall(m, this.behind(q.vx, q.vz) ? 'ko' : 'stumble', this.behind(q.vx, q.vz) ? REF.down : 1.1, q.vx, q.vz, 4);
      const o = (min - d) / d;
      const give = belly < Infinity ? 0.2 : 0.7; // who has to make room
      p.x += dx * o * give; p.z += dz * o * give; q.x -= dx * o * (1 - give); q.z -= dz * o * (1 - give);
    }
  }

  private ball(m: Match) {
    const p = this.p, b = m.ball;
    if (this.deaf > 0 || m.phase !== 'play' || m.piece || m.owner >= 0 || b.p.y > PLAYER.height) return;
    const nx = b.p.x - p.x, nz = b.p.z - p.z, d = hyp(nx, nz);
    if (d > 0.32 * this.style.wide + BALL.r || d < 1e-4) return;
    const v = { x: b.v.x - p.vx, z: b.v.z - p.vz }, s = hyp(v.x, v.z), back = this.behind(v.x, v.z);
    if (v.x * nx + v.z * nz >= 0) return; // already on its way out
    bounceOff(b, nx / d, 0, nz / d, 0.35, 0.75);
    b.v.y += s * 0.06; this.deaf = 0.3;
    m.loosen();
    if (back && s > REF.ko) this.fall(m, 'ko', REF.down, v.x, v.z, 3.5);
    else if (s > REF.daze) this.fall(m, 'stumble', 1.1, v.x, v.z, 2.5);
    else m.emit('ref', { text: 'bump', power: s });
  }
}

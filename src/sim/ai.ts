import { AREA, DIVE_SPEED, DT, GOAL, PITCH, PLAYER } from './constants';
import { cloneBall, stepBall } from './ball';
import { clamp, dist, hyp, segDist, v3, wrap } from './math';
import type { Player } from './types';
import { Match, dirOf } from './match';

const goTo = (p: Player, x: number, z: number, max: number, stop = 0.7) => {
  const dx = x - p.x, dz = z - p.z, d = hyp(dx, dz);
  if (d < 0.12) return;
  const s = max * clamp(d / stop, 0, 1);
  p.wx = (dx / d) * s; p.wz = (dz / d) * s;
};

/** Smallest margin between a pass lane and any opponent able to step into it. */
function laneClear(m: Match, from: { x: number; z: number }, to: { x: number; z: number }, team: 0 | 1): number {
  let c = 9;
  for (const q of m.players) {
    if (q.team === team) continue;
    const s = segDist(q, from, to);
    if (s.t < 0.02) continue;
    c = Math.min(c, s.d - s.t * dist(from, to) * 0.12);
  }
  return c;
}
const nearestFoe = (m: Match, p: { x: number; z: number }, team: 0 | 1) =>
  Math.min(...m.players.filter((q) => q.team !== team).map((q) => dist(p, q)));

export function runAI(m: Match, dt: number) {
  for (const p of m.players) p.think -= dt;
  const own = m.owner >= 0 ? m.players[m.owner] : null;
  for (const t of [0, 1] as const) {
    const cpu = !m.human[t];
    const keeper = m.players[t * 4];
    const field = m.team(t).slice(1);
    keeperAI(m, keeper);
    const free = field.filter((p) => !m.isHuman(p));

    if (m.piece) {
      if (m.piece.team === t) {
        const taker = m.players[m.piece.taker];
        const wait = m.piece.kind === 'keeper' ? 1.1 : 0.9;
        if ((cpu && m.piece.t > wait) || m.piece.t > (m.piece.kind === 'keeper' ? 3.5 : 7)) if (!taker.kick) takePiece(m, taker);
        support(m, free.filter((p) => p !== taker), m.piece);
      } else defend(m, t, free, m.players[m.piece.taker], false);
      continue;
    }
    if (own?.team === t) {
      if (cpu) carrier(m, own);
      support(m, free.filter((p) => p !== own), own);
      continue;
    }
    if (own) { defend(m, t, free, own, true); continue; }

    // Loose ball: the quickest player goes, the rest keep their shape.
    let first: Player | null = null, bt = 1e9, foe = 1e9;
    for (const p of field) { const i = m.intercept(p).t + (m.receiver === p.id ? -0.6 : 0); if (i < bt) { bt = i; first = p; } }
    for (const p of m.players) if (p.team !== t) foe = Math.min(foe, m.intercept(p).t);
    if (first && free.includes(first)) {
      const i = m.intercept(first);
      goTo(first, i.x, i.z, PLAYER.sprint, 0.4);
    }
    const rest = free.filter((p) => p !== first);
    if (m.lastTouch === t || bt < foe) support(m, rest, m.ball.p);
    else defend(m, t, rest, null, false);
  }
}

// ------------------------------------------------------------------ on the ball

function carrier(m: Match, p: Player) {
  const d = dirOf(p.team), L = m.level;
  const gx = d * PITCH.hx, D = m.goalDist(p, p.team);
  if (p.kick || m.busy(p)) return;
  if (p.think <= 0) {
    p.think = L.think * (0.7 + m.rand() * 0.6);
    const near = nearestFoe(m, p, p.team);
    const press = clamp((3.2 - near) / 2.5, 0, 1);
    const ang = Math.abs(p.z) / Math.max(1, Math.abs(gx - p.x)); // tightness of the shooting angle

    // Shoot
    const blockers = m.foes(p).filter((q) => !q.gk && segDist(q, p, { x: gx, z: 0 }).d < 0.8).length;
    const shoot = (D < 9 ? 0.95 : D < 15 ? 0.5 : D < 21 ? 0.12 : 0) * (ang > 1.6 ? 0.15 : 1) * (blockers ? 0.35 : 1);
    if (m.rand() < shoot) {
      const gk = m.players[(1 - p.team) * 4];
      const side = m.rand() < 0.75 ? -Math.sign(gk.z || m.rand() - 0.5) : Math.sign(m.rand() - 0.5);
      const curl = m.rand() < 0.35 ? (m.rand() - 0.5) * 2 : 0;
      m.startShot(p, v3(gx, 0.3 + m.rand() * 1.7, side * (1.8 + m.rand() * 1.5)), L.blur * clamp(D / 14, 0.5, 1.6), 22 + m.rand() * 5, curl, 0.2);
      return;
    }

    // Pass, cross or switch of play
    let best: Player | null = null, bs = 1.02 - press * 0.5, lob = false;
    for (const q of m.mates(p)) {
      const len = dist(p, q);
      if (len < 4) continue;
      const lead = { x: q.x + q.vx * 0.6, z: q.z + q.vz * 0.6 };
      const gain = (D - m.goalDist(lead, p.team)) / 22;
      const open = clamp(nearestFoe(m, lead, p.team) / 6, 0, 1);
      const lane = laneClear(m, p, lead, p.team);
      let s = 0.42 * open + gain * 0.75 + (lane > 1 ? 0.22 : lane > 0.5 ? 0 : -0.8) + m.rand() * 0.16;
      let up = false;
      const cross = Math.abs(p.z) > 9 && Math.abs(gx - p.x) < 15 && m.goalDist(lead, p.team) < 11;
      if (cross || (lane < 0.5 && len > 13)) {
        const l = 0.3 * open + gain * 0.6 + (cross ? 0.6 : 0.02) + m.rand() * 0.15;
        if (l > s) { s = l; up = true; }
      }
      if (s > bs) { bs = s; best = q; lob = up; }
    }
    if (best) {
      if (lob) m.startLob(p, best.x - p.x, best.z - p.z, best.id); else m.startPass(p, best.x - p.x, best.z - p.z, best.id);
      return;
    }

    // Choose where to run: progress traded against crowding
    let ba = 0, bv = -1e9;
    const goalA = Math.atan2(-p.z * 0.8, gx - p.x);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const q = { x: p.x + Math.cos(a) * 3.4, z: p.z + Math.sin(a) * 3.4 };
      let v = Math.cos(wrap(a - goalA)) * 1.25 + Math.cos(wrap(a - p.run)) * 0.35;
      for (const f of m.foes(p)) if (!f.gk) v -= clamp(3.3 - segDist(f, p, q).d, 0, 3.3) * 0.62;
      if (Math.abs(q.z) > PITCH.hz - 1 || Math.abs(q.x) > PITCH.hx - 1) v -= 3;
      if (v > bv) { bv = v; ba = a; }
    }
    p.tx = Math.cos(ba); p.tz = Math.sin(ba);

    // Take the marker on
    const front = m.foes(p).filter((q) => !q.gk && dist(p, q) < 3.4 && Math.abs(wrap(m.bearing(p, q) - p.run)) < 0.8)[0];
    if (front && p.skillCd <= 0 && m.rand() < 0.5) {
      const r = m.rand(), fd = dist(p, front);
      if (fd > 2.6 && r < 0.4 && D > 9) m.startSkill(p, Math.cos(p.run), Math.sin(p.run), true);
      else if (fd < 2.6 && r < 0.75) {
        const side = Math.sign(wrap(m.bearing(p, front) - p.run)) * -1 || (m.rand() < 0.5 ? 1 : -1);
        m.startSkill(p, -Math.sin(p.run) * side, Math.cos(p.run) * side, true);
      } else if (r < 0.9) m.startSkill(p, 0, 0, false);
      else m.startSkill(p, -Math.cos(p.run), -Math.sin(p.run), true);
    }
  }
  const room = nearestFoe(m, { x: p.x + p.tx * 4, z: p.z + p.tz * 4 }, p.team);
  const sp = room > 4 ? PLAYER.sprint : PLAYER.jog;
  p.wx = p.tx * sp; p.wz = p.tz * sp;
}

function takePiece(m: Match, p: Player) {
  const kind = m.piece!.kind, D = m.goalDist(p, p.team), d = dirOf(p.team);
  if (kind === 'penalty' || (kind === 'freekick' && D < 22)) {
    const s = m.rand() < 0.5 ? 1 : -1;
    m.startShot(p, v3(d * PITCH.hx, 0.4 + m.rand() * 1.6, s * (2.2 + m.rand())), m.level.blur * 0.8, 25, kind === 'freekick' ? s : 0, 0.22);
    return;
  }
  const score = (q: Player) => laneClear(m, p, q, p.team) + nearestFoe(m, q, p.team) * 0.5 - m.goalDist(q, p.team) * 0.04 + m.rand();
  const q = m.mates(p).sort((a, b) => score(b) - score(a))[0];
  const lane = laneClear(m, p, q, p.team);
  if (kind === 'corner' || (kind !== 'kickoff' && (lane < 1 || dist(p, q) > 20))) m.startLob(p, q.x - p.x, q.z - p.z, q.id);
  else m.startPass(p, q.x - p.x, q.z - p.z, q.id);
}

// ------------------------------------------------------------------ off the ball

/** Attackers sample spots and run to the best: open, reachable by a pass, dangerous, spread out. */
function support(m: Match, ps: Player[], from: { x: number; z: number }) {
  if (!ps.length) return;
  const d = dirOf(ps[0].team);
  const back = [...ps].sort((a, b) => a.x * d - b.x * d)[0];
  for (const p of ps) {
    if (p.think <= 0) {
      p.think = 0.35 + m.rand() * 0.4;
      const holds = p === back && ps.length > 1; // one of them stays available behind the ball
      const val = (x: number, z: number) => {
        const q = { x, z };
        const len = dist(q, from);
        let v = clamp(nearestFoe(m, q, p.team), 0, 6) * 0.3 + clamp(laneClear(m, from, q, p.team), -1, 2) * 0.7;
        v -= Math.abs(len - 11) * 0.09;
        const ahead = (x - from.x) * d;
        v += holds ? -Math.abs(ahead + 4) * 0.12 : clamp(ahead, -5, 12) * 0.11 + clamp(16 - m.goalDist(q, p.team), 0, 10) * 0.12;
        for (const o of ps) if (o !== p) v -= clamp(9 - hyp(o.tx - x, o.tz - z), 0, 9) * 0.2;
        return v - dist(q, p) * 0.06;
      };
      let bv = val(p.tx, p.tz) + 0.25;
      for (let i = 0; i < 14; i++) {
        const x = clamp(from.x + d * (m.rand() * 24 - 8), -PITCH.hx + 3, PITCH.hx - 4);
        const z = (m.rand() * 2 - 1) * (PITCH.hz - 2);
        const v = val(x, z);
        if (v > bv) { bv = v; p.tx = x; p.tz = z; }
      }
    }
    const far = hyp(p.tx - p.x, p.tz - p.z) > 5;
    goTo(p, p.tx, p.tz, far ? PLAYER.sprint * 0.95 : PLAYER.jog, 1.5);
  }
}

function defend(m: Match, t: 0 | 1, ps: Player[], own: Player | null, canTackle: boolean) {
  const d = dirOf(t), g = { x: -d * PITCH.hx, z: 0 };
  const b = m.ball.p;
  const humanPress = m.human[t];
  const pool = [...ps];
  const pull = (score: (p: Player) => number) => {
    pool.sort((a, c) => score(a) - score(c));
    return pool.shift();
  };
  if (own && !humanPress && canTackle) {
    const p = pull((q) => dist(q, b) + ((q.x - b.x) * d > 0 ? 4 : 0) + (q.act.kind === 'stumble' ? 20 : 0));
    if (p) press(m, p, own, g);
  }
  const cover = pull((q) => dist(q, g) * 0.6 + dist(q, b) * 0.4);
  if (cover) {
    const L = dist(b, g), k = clamp(5.5 / Math.max(L, 1), 0.2, 0.55);
    // With a human pressing, the covering mate steps up when the carrier gets past.
    const danger = humanPress && own && L < 15 && !m.players.some((q) => q.team === t && !q.gk && q !== cover && dist(q, b) < 2.5);
    if (danger) press(m, cover, own!, g);
    else goTo(cover, b.x + (g.x - b.x) * k, b.z + (g.z - b.z) * k, dist(cover, b) < 14 ? PLAYER.sprint * 0.9 : PLAYER.jog, 1.2);
  }
  const threats = m.players.filter((q) => q.team !== t && !q.gk && q !== own).sort((a, c) => dist(a, g) - dist(c, g));
  pool.forEach((p, i) => {
    const q = threats[i % threats.length];
    const L = dist(q, g) || 1;
    goTo(p, q.x + ((g.x - q.x) / L) * 1.6 + (b.x - q.x) * 0.1, q.z + ((g.z - q.z) / L) * 1.6 + (b.z - q.z) * 0.1, PLAYER.sprint * 0.92, 1.2);
  });
}

/** Jockey goal-side, then go for the ball when the carrier lets it run. */
function press(m: Match, p: Player, own: Player, g: { x: number; z: number }) {
  if (m.busy(p) || p.fooled > 0) return;
  const b = m.ball.p, D = dist(p, b), L = dist(b, g) || 1;
  const goalSide = segDist(p, b, g).d < 1.6;
  if (p.think <= 0) {
    p.think = m.level.think;
    // Refresh the pursuit point only when "thinking": this delay is what feints exploit.
    const off = goalSide && D < 5 ? 0.75 : 0.2, lead = clamp(D / 9, 0, 0.7);
    p.tx = b.x + own.vx * lead + ((g.x - b.x) / L) * off;
    p.tz = b.z + own.vz * lead + ((g.z - b.z) / L) * off;
    const exposed = dist(own, b) > 0.75;
    if (D < 1.5 && m.rand() < m.level.tackle * (exposed ? 0.7 : 0.14)) { m.startTackle(p, 'poke', m.bearing(p, b)); return; }
    if (D > 1.3 && D < 2.6 && !goalSide && m.rand() < 0.1 * m.level.tackle) {
      m.startTackle(p, 'slide', Math.atan2(b.z + own.vz * 0.25 - p.z, b.x + own.vx * 0.25 - p.x));
      return;
    }
  }
  goTo(p, p.tx, p.tz, PLAYER.sprint, 0.5);
}

// ------------------------------------------------------------------ goalkeeper

function keeperAI(m: Match, p: Player) {
  const d = dirOf(p.team), gx = -d * PITCH.hx, b = m.ball;
  if (p.act.kind !== 'none' || m.piece?.taker === p.id) return;
  if (m.piece?.kind === 'penalty') { p.tx = 0; return; }
  const toward = b.v.x * -d;
  const own = m.owner >= 0 ? m.players[m.owner] : null;

  if (!own && toward > 8 && Math.sign(b.p.x - p.x) === d) {
    // p.tx is the reaction clock while a shot is in flight.
    p.tx = p.tx > 0 && p.tx < 5 ? p.tx + DT : DT;
    const weak = m.human[p.team] ? 1 : m.level.blur;
    if (p.tx > 0.15 + 0.05 * weak) {
      const c = cloneBall(b);
      let t = 0;
      for (; t < 1.6 && (c.p.x - p.x) * d > 0; t += DT) stepBall(c, DT);
      if (t < 1.6 && Math.abs(c.p.z) < GOAL.hz + 0.9 && c.p.y < GOAL.h + 0.7) {
        const dz = c.p.z - p.z, reach = Math.min(0.9, Math.abs(dz)), travel = Math.max(0, Math.abs(dz) - 0.9) / DIVE_SPEED;
        if (t < travel + 0.16) {
          const side = Math.sign(dz) || 1;
          m.setAct(p, 'dive', Math.max(0.75, travel + 0.6), clamp(travel, 0, 0.6), side, clamp(c.p.y + (m.rand() - 0.5) * 0.3 * weak, 0.2, 2.55), reach + (m.rand() - 0.5) * 0.3 * weak);
        }
        p.wz = clamp(dz * 4, -2.5, 2.5);
        return;
      }
    }
  } else p.tx = 0;

  const L = hyp(b.p.x - gx, b.p.z) || 1;
  const inBox = Math.abs(b.p.x - gx) < AREA.depth && Math.abs(b.p.z) < AREA.hz;
  if (!own && inBox) {
    const i = m.intercept(p, 7);
    let foe = 9;
    for (const q of m.players) if (q.team !== p.team) foe = Math.min(foe, m.intercept(q).t);
    if (i.t < foe + 0.05 && Math.abs(i.x - gx) < AREA.depth) { goTo(p, i.x, i.z, 7.4, 0.3); return; }
  }
  // Narrow the angle; rush the feet of a carrier who is through.
  let r = clamp(1.2 + (22 - L) * 0.16, 1, 3.2);
  if (own && own.team !== p.team && L < 12) {
    const alone = !m.players.some((q) => q.team === p.team && !q.gk && segDist(q, b.p, { x: gx, z: 0 }).d < 1.6);
    if (alone) r = clamp(L - 2.2, 1, 6);
    if (dist(p, b.p) < 2 && dist(own, b.p) > 0.6) { goTo(p, b.p.x, b.p.z, 7.5, 0.2); return; }
  }
  const x = gx + ((b.p.x - gx) / L) * r, z = clamp((b.p.z / L) * r, -3.2, 3.2);
  goTo(p, x, z, 5.2, 0.8);
}


import { AREA, DIVE_SPEED, DT, GOAL, PITCH, PLAYER, TEAM } from './constants';
import { cloneBall, stepBall } from './ball';
import { clamp, dist, hyp, lerp, segDist, v3, wrap } from './math';
import type { Player } from './types';
import { Match, dirOf } from './match';
import { WORTH, over } from './sheet';
import { laneClear, runDir } from './passing';

const goTo = (p: Player, x: number, z: number, max: number, stop = 0.7) => {
  const dx = x - p.x, dz = z - p.z, d = hyp(dx, dz);
  if (d < 0.12) return;
  const s = max * clamp(d / stop, 0, 1);
  p.wx = (dx / d) * s; p.wz = (dz / d) * s;
};

// 4-4-2. `v` is the lane from left (-1) to right (1) looking at the opponent's goal.
const SLOTS: { line: 'd' | 'm' | 'f'; v: number }[] = [
  { line: 'd', v: 0 },
  { line: 'd', v: -0.78 }, { line: 'd', v: -0.27 }, { line: 'd', v: 0.27 }, { line: 'd', v: 0.78 },
  { line: 'm', v: -0.8 }, { line: 'm', v: -0.25 }, { line: 'm', v: 0.25 }, { line: 'm', v: 0.8 },
  { line: 'f', v: -0.3 }, { line: 'f', v: 0.3 },
];

/** Where a player belongs given the ball: wide and deep with it, narrow and compact without it. */
export function home(team: 0 | 1, slot: number, bx: number, bz: number, attacking: boolean) {
  const d = dirOf(team), { hx, hz } = PITCH, { line, v } = SLOTS[slot];
  const b = bx * d; // ball position measured towards the opponent's goal
  let x: number;
  if (attacking) {
    const back = clamp(b - 20, -hx + 12, 6), front = clamp(b + 17, -4, hx - 7);
    x = line === 'd' ? back : line === 'f' ? front : (back + front) / 2;
    if (line === 'd' && Math.abs(v) > 0.5) x += v * bz * d > 0 ? 11 : 4; // full-backs join in
    if (line === 'm' && Math.abs(v) > 0.5) x += 4;
  } else {
    const back = clamp(b - 15, -hx + 8, -5), front = clamp(b + 5, back + 19, 8);
    x = line === 'd' ? back : line === 'f' ? front : back + 9.5;
  }
  const wide = attacking ? 0.88 : 0.62, follow = attacking ? 0.12 : 0.36;
  return { x: x * d, z: clamp(v * d * hz * wide + bz * follow, -hz + 1.5, hz - 1.5) };
}

function nearestFoe(m: Match, p: { x: number; z: number }, team: 0 | 1) {
  let d = 1e9;
  for (const q of m.players) if (q.team !== team) { const x = q.x - p.x, z = q.z - p.z; d = Math.min(d, x * x + z * z); }
  return Math.sqrt(d);
}

/** Well-drilled sides move and cover sooner. */
const quick = (m: Match, t: 0 | 1) => 1 - WORTH.react * over(m.sheets[t], 'teamwork');

export function runAI(m: Match, dt: number) {
  for (const p of m.players) p.think -= dt;
  const own = m.owner >= 0 ? m.players[m.owner] : null;
  for (const t of [0, 1] as const) {
    const cpu = !m.human[t];
    const keeper = m.players[t * TEAM];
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

    // A defence cannot set off the instant a pass leaves the boot.
    const reading = m.lastTouch !== t && (m.tick - m.struck) * DT < (0.24 + (cpu ? m.level.think : 0.12)) * quick(m, t);
    if (reading) { defend(m, t, free, null, false); continue; }

    // Loose ball: the quickest player goes, the rest keep their shape.
    let first: Player | null = null, bt = 1e9, foe = 1e9;
    for (const p of field) { const i = m.intercept(p).t + (m.receiver === p.id ? -0.6 : 0) - (m.jobs.chase[t] === p.id ? 0.12 : 0); if (i < bt) { bt = i; first = p; } }
    for (const p of m.players) if (p.team !== t) foe = Math.min(foe, m.intercept(p).t);
    m.jobs.chase[t] = first ? first.id : -1;
    const target = m.receiver >= 0 ? m.players[m.receiver] : null;
    if (target?.team === t && m.meeting) first = target; // the run was agreed with the passer
    if (first && first === target && free.includes(first)) m.receive(first);
    else if (first && free.includes(first)) {
      const i = m.intercept(first);
      goTo(first, i.x, i.z, PLAYER.sprint, 0.4);
    }
    const rest = free.filter((p) => p !== first);
    m.jobs.ours[t] = m.lastTouch === t || bt < foe + (m.jobs.ours[t] ? 0.15 : -0.05);
    if (m.jobs.ours[t]) support(m, rest, m.ball.p);
    else defend(m, t, rest, null, false);
  }
}

// ------------------------------------------------------------------ on the ball

function carrier(m: Match, p: Player) {
  const d = dirOf(p.team), L = m.level;
  const gx = d * PITCH.hx, D = m.goalDist(p, p.team);
  if (p.kick || m.busy(p) || m.aim) return;
  if (p.think <= 0) {
    p.think = L.think * (0.7 + m.rand() * 0.6);
    const near = nearestFoe(m, p, p.team);
    const press = clamp((3.2 - near) / 2.5, 0, 1);
    const ang = Math.abs(p.z) / Math.max(1, Math.abs(gx - p.x)); // tightness of the shooting angle

    // Shoot
    const blockers = m.foes(p).filter((q) => !q.gk && segDist(q, p, { x: gx, z: 0 }).d < 0.8).length;
    const shoot = (D < 12 ? 0.95 : D < 17 ? 0.6 : D < 24 ? 0.16 : 0) * (ang > 1.8 ? 0.15 : 1) * (blockers ? 0.4 : 1);
    if (m.rand() < shoot) {
      if (m.takeAim(p)) return;
      const gk = m.players[(1 - p.team) * TEAM];
      const side = m.rand() < 0.6 + 0.2 * p.attr.shot ? -Math.sign(gk.z || m.rand() - 0.5) : Math.sign(m.rand() - 0.5);
      const curl = m.rand() < 0.35 ? (m.rand() - 0.5) * 2 : 0;
      m.startShot(p, v3(gx, 0.3 + m.rand() * 1.7, side * (Math.min(1.75 + 0.75 * p.attr.shot, 2.8) + m.rand() * 0.5)), L.blur * clamp(D / 14, 0.5, 1.6), 22 + m.rand() * 5, curl, 0.15);
      return;
    }

    // Pass, cross or switch of play
    let best: Player | null = null, bs = p.gk ? -9 : (D < 34 ? 0.8 : 1) - press * 0.5, lob = false; // a keeper always gets rid of it
    for (const q of m.mates(p)) {
      const len = dist(p, q);
      if (len < 4.5) continue;
      const lead = m.plan(p, q); // judged where the runner will meet the ball, not where he is now
      const gain = (D - m.goalDist(lead, p.team)) / 22;
      const open = clamp(nearestFoe(m, lead, p.team) / 6, 0, 1);
      let s = 0.42 * open + gain * 0.75 + clamp((lead.safe - 0.25) * 2.4, -0.9, 0.24) - Math.max(0, len - 22) * 0.02 + m.rand() * 0.16;
      let up = false;
      const cross = Math.abs(p.z) > 12 && Math.abs(gx - p.x) < 17 && m.goalDist(lead, p.team) < 14;
      // In the air only for a cross, or a long switch to somebody with real time on the ball.
      if (cross || (lead.safe < 0 && len > 22 && len < 42 && open > 0.9)) {
        const l = 0.3 * open + gain * 0.5 + (cross ? 0.6 : -0.24) + m.rand() * 0.15;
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
    const goalA = Math.atan2(-p.z, (gx - p.x) * (D < 32 ? 0.7 : 1.3)); // cut inside near the box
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
  const sp = room > 4 ? PLAYER.sprint * 0.93 : PLAYER.jog;
  // Open grass ahead: knock it on and run.
  if (p.dashCd <= 0 && room > 5 && m.rand() < DT * (p.tired > 0 ? 0.12 : 1.2) && m.margin(p, p.tx, p.tz) > 0.25) m.startDash(p, p.tx, p.tz);
  p.wx = p.tx * sp; p.wz = p.tz * sp;
}

function takePiece(m: Match, p: Player) {
  const kind = m.piece!.kind, D = m.goalDist(p, p.team), d = dirOf(p.team);
  if (kind === 'penalty' || (kind === 'freekick' && D < 22)) {
    const s = m.rand() < 0.5 ? 1 : -1;
    m.startShot(p, v3(d * PITCH.hx, 0.4 + m.rand() * 1.6, s * (2.2 + m.rand())), m.level.blur * 0.8, 25, kind === 'freekick' ? s : 0, 0.22);
    return;
  }
  const score = (q: Player) => clamp(laneClear(m.players, p, q, p.team), -4, 1.5) * 1.4 + Math.min(nearestFoe(m, q, p.team), 7) * 0.45
    - (kind === 'corner' ? m.goalDist(q, p.team) * 0.15 : Math.abs(dist(p, q) - 14) * 0.06) + m.rand();
  const box = m.mates(p).filter((o) => kind !== 'corner' || m.goalDist(o, p.team) < 17);
  const q = (box.length ? box : m.mates(p)).sort((a, b) => score(b) - score(a))[0];
  const lane = laneClear(m.players, p, q, p.team);
  if (kind === 'corner' || (kind !== 'kickoff' && (lane < 0 || dist(p, q) > 30))) m.startLob(p, q.x - p.x, q.z - p.z, q.id);
  else m.startPass(p, q.x - p.x, q.z - p.z, q.id);
}

// ------------------------------------------------------------------ off the ball

/**
 * Everybody keeps the team's shape, but adjusts inside his zone to give the carrier an open lane.
 * Forwards hold the last defender's line and every now and then break behind it.
 */
function support(m: Match, ps: Player[], from: { x: number; z: number }) {
  if (!ps.length) return;
  const team = ps[0].team, d = dirOf(team);
  const line = Math.max(from.x * d, ...m.players.filter((q) => q.team !== team && !q.gk).map((q) => q.x * d));
  const near = [...ps].sort((a, b) => dist(a, from) - dist(b, from));
  for (const p of ps) {
    if (p.think <= 0) {
      p.think = (0.4 + m.rand() * 0.5) * quick(m, team);
      const slot = p.id % TEAM, h = home(team, slot, from.x, from.z, true);
      const rank = near.indexOf(p), forward = slot >= TEAM - 2;
      const breaking = slot > 4 && from.x * d > -8 && m.rand() < (forward ? 0.42 : 0.16) + WORTH.runs * m.over(p, 'attack');
      if (breaking) p.think = 1.3;
      // The nearest few come to help; the others stay close to their post and stretch the pitch.
      const roam = rank < 3 ? 11 : 6;
      const limit = Math.min(breaking ? line + 11 : line - 0.5, PITCH.hx - 4);
      if (breaking) h.x = d * limit;
      const val = (x: number, z: number) => {
        const q = { x, z }, len = dist(q, from);
        let v = clamp(nearestFoe(m, q, team), 0, 6) * 0.3 + clamp(laneClear(m.players, from, q, team), -2, 1.5) * 0.8;
        v -= hyp(x - h.x, z - h.z) * (rank < 3 ? 0.09 : 0.17) + Math.max(0, 7 - len) * 0.35;
        if (rank < 3) v -= Math.max(0, len - 13) * 0.1;
        if (slot > 4) v += clamp(18 - m.goalDist(q, team), 0, 10) * 0.1;
        for (const o of ps) if (o !== p) v -= clamp(7 - hyp(o.tx - x, o.tz - z), 0, 7) * 0.2;
        return v - dist(q, p) * 0.04;
      };
      let bv = val(p.tx, p.tz) + 0.2;
      for (let i = 0; i < 9; i++) {
        const a = m.rand() * Math.PI * 2, r = i ? Math.sqrt(m.rand()) * roam : 0;
        const x = d * clamp((h.x + Math.cos(a) * r) * d, -PITCH.hx + 6, limit), z = clamp(h.z + Math.sin(a) * r, -PITCH.hz + 1.5, PITCH.hz - 1.5);
        const v = val(x, z);
        if (v > bv) { bv = v; p.tx = x; p.tz = z; }
      }
    }
    const far = hyp(p.tx - p.x, p.tz - p.z);
    goTo(p, p.tx, p.tz, far > 9 ? PLAYER.sprint * 0.95 : far > 4 ? PLAYER.jog * 1.1 : PLAYER.jog * 0.75, 1.5);
    // Nobody ahead of the ball stands and watches: once in position, keep edging towards the zone.
    if (far < 2.6 && p.id % TEAM > 4 && (p.x - from.x) * d > -6 && p.x * d < Math.min(line - 0.5, PITCH.hx - 7)) {
      const u = runDir(p);
      // Fade between the two wishes, or he would dither where one takes over from the other.
      const k = clamp((2.6 - far) / 1.2, 0, 1);
      p.wx = lerp(p.wx, u.x * 3, k); p.wz = lerp(p.wz, u.z * 3, k);
    }
  }
}

function defend(m: Match, t: 0 | 1, ps: Player[], own: Player | null, canTackle: boolean) {
  const d = dirOf(t), g = { x: -d * PITCH.hx, z: 0 };
  const b = m.ball.p, L = dist(b, g) || 1;
  const pool = [...ps];
  const pull = (score: (p: Player) => number) => {
    pool.sort((a, c) => score(a) - score(c));
    return pool.shift();
  };
  const reach = (q: Player) => dist(q, b) + ((q.x - b.x) * d > 0 ? 4 : 0) + (q.act.kind === 'stumble' ? 20 : 0);
  // The human presses with the active player; a team-mate steps in only when he is out of it.
  const active = m.human[t] && !m.guard ? m.players[m.active[t]] : null;
  if (own && canTackle && !(active && reach(active) < Math.min(m.level.help, L < 18 ? 3 : 7))) {
    const p = pull(reach);
    if (p) press(m, p, own, g);
  }
  const cover = pull((q) => hyp(q.x - (b.x + (g.x - b.x) * 0.2), q.z - (b.z + (g.z - b.z) * 0.2)) - (m.jobs.cover[t] === q.id ? 2 : 0));
  m.jobs.cover[t] = cover ? cover.id : -1;
  if (cover) {
    const k = clamp(5 / L, 0.12, 0.5);
    goTo(cover, b.x + (g.x - b.x) * k, b.z + (g.z - b.z) * k, PLAYER.sprint * 0.88, 1.2);
  }
  const threats = m.players.filter((q) => q.team !== t && !q.gk && q !== own);
  const taken = new Set<number>();
  // Whoever is already on a man stays with him while it makes sense; only then are the others shared out.
  const post = (p: Player) => home(t, p.id % TEAM, b.x, b.z, false);
  for (const p of pool) {
    const q = p.mark >= 0 ? m.players[p.mark] : null, h = post(p);
    if (q && q !== own && !taken.has(q.id) && hyp(q.x - h.x, q.z - h.z) < 11) taken.add(q.id); else p.mark = -1;
  }
  for (const p of pool.sort((a, c) => dist(a, g) - dist(c, g))) {
    // Zonal, tightening onto whoever is in the zone, more so near goal.
    const h = post(p);
    let best: Player | null = p.mark >= 0 ? m.players[p.mark] : null, bd = 9;
    if (!best) for (const q of threats) {
      if (taken.has(q.id)) continue;
      const D = hyp(q.x - h.x, q.z - h.z);
      if (D < bd) { bd = D; best = q; }
    }
    p.mark = best ? best.id : -1;
    if (best) {
      taken.add(best.id);
      const l = dist(best, g) || 1, danger = clamp((30 - l) / 20, 0.3, 0.85);
      const mx = best.x + ((g.x - best.x) / l) * 1.9 + clamp(b.x - best.x, -8, 8) * 0.14;
      const mz = best.z + ((g.z - best.z) / l) * 1.9 + clamp(b.z - best.z, -8, 8) * 0.14;
      h.x += (mx - h.x) * danger; h.z += (mz - h.z) * danger;
    }
    const far = hyp(h.x - p.x, h.z - p.z);
    goTo(p, h.x, h.z, far > 6 ? PLAYER.sprint * 0.88 : PLAYER.jog, 1.2);
  }
}

/** Jockey goal-side, then go for the ball when the carrier lets it run. */
function press(m: Match, p: Player, own: Player, g: { x: number; z: number }) {
  if (m.busy(p) || p.fooled > 0) return;
  const b = m.ball.p, D = dist(p, b), L = dist(b, g) || 1;
  const goalSide = segDist(p, b, g).d < 1.6;
  if (p.think <= 0) {
    p.think = m.level.think;
    // Refresh the pursuit point only when "thinking": this delay is what feints exploit.
    const bold = m.dawdling; // nobody keeps his distance from a man standing on the ball
    const off = goalSide && D < 5 ? 0.75 - 0.35 * bold : 0.2, lead = clamp(D / 9, 0, 0.7);
    p.tx = b.x + own.vx * lead + ((g.x - b.x) / L) * off;
    p.tz = b.z + own.vz * lead + ((g.z - b.z) / L) * off;
    const exposed = dist(own, b) > 0.75;
    const settled = m.settled(own);
    const go = m.level.tackle * (exposed ? 0.6 : 0.09) * (m.human[own.team] ? m.level.press : 1);
    if (settled && D < 1.5 && m.rand() < Math.max(go, m.level.rob * bold)) { m.startTackle(p, 'poke', m.bearing(p, b)); return; }
    if (settled && D > 1.3 && D < 2.6 && !goalSide && m.rand() < 0.1 * m.level.tackle) {
      m.startTackle(p, 'slide', Math.atan2(b.z + own.vz * 0.25 - p.z, b.x + own.vx * 0.25 - p.x));
      return;
    }
  }
  // Beaten and trailing: burst to get back.
  if (!goalSide && D > 2 && D < 7 && p.dashCd <= 0 && m.rand() < DT * (p.tired > 0 ? 0.3 : 1.5)) m.startDash(p, p.tx - p.x, p.tz - p.z);
  goTo(p, p.tx, p.tz, PLAYER.sprint * (m.human[own.team] ? 0.9 + 0.1 * Math.min(m.level.press, 1) : 0.9), 0.5);
}

// ------------------------------------------------------------------ goalkeeper

function keeperAI(m: Match, p: Player) {
  const d = dirOf(p.team), gx = -d * PITCH.hx, b = m.ball;
  if (p.act.kind !== 'none' || m.piece?.taker === p.id || m.guard?.id === p.id) return;
  if (m.piece?.kind === 'penalty') { p.tx = 0; return; }
  const toward = b.v.x * -d;
  if (m.owner === p.id) return; // with the ball at his feet he is an outfield player: see carrier
  const own = m.owner >= 0 ? m.players[m.owner] : null;

  if (!own && m.feetOnly(p)) {
    // A back pass: he comes to meet it and plays it with his feet.
    const i = m.intercept(p);
    if (m.receiver === p.id || (Math.abs(i.x - gx) < AREA.depth && Math.abs(i.z) < AREA.hz)) { goTo(p, i.x, i.z, 7, 0.3); return; }
  } else if (!own && toward > 8 && Math.sign(b.p.x - p.x) === d) {
    // p.tx is the reaction clock while a shot is in flight.
    p.tx = p.tx > 0 && p.tx < 5 ? p.tx + DT : DT;
    const weak = m.human[p.team] ? 1 : m.level.keeper;
    if (p.tx > 0.15 + 0.05 * weak) {
      const c = cloneBall(b);
      let t = 0;
      for (; t < 1.6 && (c.p.x - p.x) * d > 0; t += DT) stepBall(c, DT, m.weather.surface(c.p.x, c.p.z));
      if (t < 1.6 && Math.abs(c.p.z) < GOAL.hz + 0.9 && c.p.y < GOAL.h + 0.7) {
        const dz = c.p.z - p.z, reach = Math.min(0.9, Math.abs(dz)), travel = Math.max(0, Math.abs(dz) - 0.9) / (DIVE_SPEED * (1 + WORTH.dive * m.over(p, 'defence')));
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
    const i = m.intercept(p);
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


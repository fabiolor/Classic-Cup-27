import { BALL, DT, GOAL, PITCH } from './constants';
import { V3, hyp, v3 } from './math';

export interface Ball { p: V3; v: V3; w: V3 }
export const newBall = (): Ball => ({ p: v3(0, BALL.r, 0), v: v3(), w: v3() });
export const cloneBall = (b: Ball): Ball => ({ p: { ...b.p }, v: { ...b.v }, w: { ...b.w } });

/** What the ball is rolling on. `roll`: m/s lost every second; `soak`: share of the pace lost every second, on top. */
export interface Surface { kind: 'grass' | 'water' | 'mud' | 'snow' | 'ice'; roll: number; mu: number; bounce: number; soak: number }
export const GRASS: Surface = { kind: 'grass', roll: BALL.roll, mu: BALL.mu, bounce: BALL.restitution, soak: 0 };

const { r: R } = BALL;

/** Gravity, drag, Magnus effect. */
export function flightStep(b: Ball, dt: number) {
  const { v, w, p } = b;
  const s = hyp(v.x, v.y, v.z);
  const kd = BALL.drag * s, km = BALL.magnus;
  const ax = -kd * v.x + km * (w.y * v.z - w.z * v.y);
  const ay = -kd * v.y + km * (w.z * v.x - w.x * v.z) - BALL.g;
  const az = -kd * v.z + km * (w.x * v.y - w.y * v.x);
  v.x += ax * dt; v.y += ay * dt; v.z += az * dt;
  p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
  const spinDecay = 1 - 0.25 * dt;
  w.x *= spinDecay; w.y *= spinDecay; w.z *= spinDecay;
}

/**
 * Friction at the contact point. Slip becomes roll: a ball struck without spin skids and
 * loses pace, one with backspin checks, one with topspin shoots forward.
 */
function contactFriction(b: Ball, maxImpulse: number) {
  const ux = b.v.x + b.w.z * R, uz = b.v.z - b.w.x * R;
  const u = hyp(ux, uz);
  if (u < 1e-6) return;
  const j = Math.min(maxImpulse, u * 0.4); // 0.4 = full stop of slip for a hollow sphere
  const dx = (-ux / u) * j, dz = (-uz / u) * j;
  b.v.x += dx; b.v.z += dz;
  b.w.x -= (1.5 * dz) / R; b.w.z += (1.5 * dx) / R;
}

/** One physics step on the ground `on`. Returns the impact speed when the ball bounces. */
export function stepBall(b: Ball, dt: number, on: Surface = GRASS): number {
  flightStep(b, dt);
  if (b.p.y > R) return 0;
  b.p.y = R;
  const vn = -b.v.y;
  if (vn > 0.7) {
    b.v.y = vn * on.bounce;
    contactFriction(b, on.mu * (1 + on.bounce) * vn);
    return vn;
  }
  b.v.y = 0;
  contactFriction(b, on.mu * BALL.g * dt);
  const s = hyp(b.v.x, b.v.z);
  const lost = (on.roll + on.soak * s) * dt, k = s > lost ? 1 - lost / (s || 1) : 0;
  b.v.x *= k; b.v.z *= k; b.w.x *= k; b.w.z *= k;
  b.w.y *= 1 - 1.5 * dt;
  return 0;
}

/** Bounce the ball off a surface with unit normal n. */
export function bounceOff(b: Ball, nx: number, ny: number, nz: number, e: number, tangentKeep = 0.9) {
  const vn = b.v.x * nx + b.v.y * ny + b.v.z * nz;
  if (vn >= 0) return 0;
  const tx = b.v.x - vn * nx, ty = b.v.y - vn * ny, tz = b.v.z - vn * nz;
  b.v.x = tx * tangentKeep - e * vn * nx;
  b.v.y = ty * tangentKeep - e * vn * ny;
  b.v.z = tz * tangentKeep - e * vn * nz;
  return -vn;
}

function hitSegment(b: Ball, a: V3, c: V3, rad: number): number {
  const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  let t = ((b.p.x - a.x) * dx + (b.p.y - a.y) * dy + (b.p.z - a.z) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  const nx = b.p.x - a.x - dx * t, ny = b.p.y - a.y - dy * t, nz = b.p.z - a.z - dz * t;
  const d = hyp(nx, ny, nz), min = R + rad;
  if (d >= min || d < 1e-6) return 0;
  b.p.x += (nx / d) * (min - d); b.p.y += (ny / d) * (min - d); b.p.z += (nz / d) * (min - d);
  return bounceOff(b, nx / d, ny / d, nz / d, 0.65, 0.95);
}

/** Woodwork and nets. `prev` is the position before the step. Returns impact on the post. */
export function collideGoals(b: Ball, prev: V3): number {
  let hit = 0;
  const { hz, h, depth, post } = GOAL;
  for (const s of [-1, 1]) {
    const gx = s * PITCH.hx;
    if (Math.abs(b.p.x - gx) > depth + 1) continue;
    // Substep against tunnelling: a hard shot moves 25 cm per step.
    for (const f of [0.5, 1]) {
      const q: Ball = { p: v3(prev.x + (b.p.x - prev.x) * f, prev.y + (b.p.y - prev.y) * f, prev.z + (b.p.z - prev.z) * f), v: b.v, w: b.w };
      const i = Math.max(
        hitSegment(q, v3(gx, 0, -hz), v3(gx, h, -hz), post),
        hitSegment(q, v3(gx, 0, hz), v3(gx, h, hz), post),
        hitSegment(q, v3(gx, h, -hz), v3(gx, h, hz), post),
      );
      if (i) { b.p = q.p; hit = Math.max(hit, i); break; }
    }
    // Nets are thin planes that swallow energy, from both sides.
    const inX = (b.p.x - gx) * s, pX = (prev.x - gx) * s;
    if (inX <= 0 || inX > depth + 0.6) continue;
    const wasIn = pX < depth && Math.abs(prev.z) < hz && prev.y < h;
    if (Math.abs(b.p.z) < hz && b.p.y < h) {
      const lim = depth - R;
      if (wasIn && inX > lim) { b.p.x = gx + s * lim; bounceOff(b, -s, 0, 0, 0.12, 0.5); }
      else if (!wasIn && pX >= depth && inX < depth + R) { b.p.x = gx + s * (depth + R); bounceOff(b, s, 0, 0, 0.15, 0.5); }
    }
    if (pX > 0 && inX < depth && b.p.y < h) {
      for (const zs of [-1, 1]) {
        const o = b.p.z * zs - hz, po = prev.z * zs - hz;
        if (po <= 0 && o > -R) { b.p.z = zs * (hz - R); bounceOff(b, 0, 0, -zs, 0.12, 0.5); }
        else if (po > 0 && o < R) { b.p.z = zs * (hz + R); bounceOff(b, 0, 0, zs, 0.15, 0.5); }
      }
    }
    if (pX > 0 && inX < depth && Math.abs(b.p.z) < hz) {
      if (prev.y <= h && b.p.y > h - R) { b.p.y = h - R; bounceOff(b, 0, -1, 0, 0.1, 0.5); }
      else if (prev.y > h && b.p.y < h + R) { b.p.y = h + R; bounceOff(b, 0, 1, 0, 0.2, 0.5); }
    }
  }
  return hit;
}

/**
 * Initial velocity that makes a ball with spin `w` struck at `speed` pass through `target`.
 * Shooting method on the real flight model, so curl bends the path without moving the aim point.
 */
export function solveShot(from: V3, target: V3, speed: number, w: V3): V3 {
  const aim = { ...target };
  let best = v3();
  const D = hyp(target.x - from.x, target.z - from.z) || 1;
  const nx = (target.x - from.x) / D, nz = (target.z - from.z) / D;
  for (let i = 0; i < 9; i++) {
    const dx = aim.x - from.x, dy = aim.y - from.y, dz = aim.z - from.z, l = hyp(dx, dy, dz);
    best = v3((dx / l) * speed, (dy / l) * speed, (dz / l) * speed);
    const b: Ball = { p: { ...from }, v: { ...best }, w: { ...w } };
    let last = { ...from };
    let along = 0;
    for (let t = 0; t < 3; t += DT) {
      last = { ...b.p };
      const prevAlong = along;
      flightStep(b, DT);
      along = (b.p.x - from.x) * nx + (b.p.z - from.z) * nz;
      if (along >= D) {
        const f = (D - prevAlong) / (along - prevAlong);
        last = v3(last.x + (b.p.x - last.x) * f, last.y + (b.p.y - last.y) * f, last.z + (b.p.z - last.z) * f);
        break;
      }
    }
    aim.x += target.x - last.x; aim.y += target.y - last.y; aim.z += target.z - last.z;
  }
  return best;
}

/** Velocity for a lofted ball that lands near `target` with the given elevation (radians). */
export function solveLob(from: V3, target: { x: number; z: number }, elevation: number, w: V3): V3 {
  const D = hyp(target.x - from.x, target.z - from.z) || 1;
  const nx = (target.x - from.x) / D, nz = (target.z - from.z) / D;
  const c = Math.cos(elevation), s = Math.sin(elevation);
  let speed = Math.sqrt((BALL.g * D) / Math.sin(2 * elevation));
  for (let i = 0; i < 6; i++) {
    const b: Ball = { p: { ...from }, v: v3(nx * c * speed, s * speed, nz * c * speed), w: { ...w } };
    for (let t = 0; t < 5; t += DT) { flightStep(b, DT); if (b.p.y <= R && b.v.y < 0) break; }
    const got = hyp(b.p.x - from.x, b.p.z - from.z);
    speed *= Math.sqrt(D / Math.max(got, 0.5));
  }
  return v3(nx * c * speed, s * speed, nz * c * speed);
}

/** Angular velocity of a ball rolling without slipping. */
export const rollingSpin = (v: V3): V3 => v3(v.z / R, 0, -v.x / R);

import { Ball, bounceOff } from './ball';
import { BALL, PITCH } from './constants';
import { clamp, hyp, lerp, rng, smooth } from './math';

/**
 * Now and then a flock crosses the pitch, all in one direction, with a straggler flapping to catch
 * up. Only then is a high ball a gamble. A bird that gets hit drops and the medics carry it off.
 */
export const FLOCK = {
  size: 10,
  speed: 8, // m/s, slow enough to be seen coming and played around
  height: 3.7, // just above the reach of the tallest header
  clear: 2.4, // below this the ball is always safe: only high ones are a gamble
  hold: 9, // seconds a flock that is due may wait for a goal kick or a corner to fly over
  first: [14, 26], every: [30, 46], // seconds of play before the first one, and between two
  reach: 0.85, // wings included
  scare: 4.5, swerve: 5.5, // a high ball this close makes a bird swerve, clumsily, the wrong way: into it
  roof: 18, climb: [37, 50], // over the ends they rise above the stands, between these distances from the middle
  from: 54, edge: 66, // where they appear and vanish, out of sight
};
/** The medics wait here with their stretcher, by the boards opposite the camera. */
export const POST = { x: 0, z: -PITCH.hz - 2.6 };
export const AID = { delay: 0.7, load: 1, out: 7.4, back: 5.2 };

export interface Bird { x: number; y: number; z: number; vx: number; vy: number; vz: number; along: number; side: number; up: number; sx: number; sy: number; sz: number; late: boolean; effort: number; gone: boolean }
/** A bird on its way down, on the grass, on the stretcher or bandaged on the touchline. */
export interface Hurt { x: number; y: number; z: number; from: { x: number; y: number; z: number }; to: { x: number; z: number }; t: number; fall: number; state: 'fall' | 'down' | 'carried' | 'safe' }
export interface Medics { x: number; z: number; vx: number; vz: number; stage: 'wait' | 'out' | 'load' | 'back'; t: number }

const RISE = 2.2; // a last hop upwards when struck

export class Birds {
  flock: Bird[] = [];
  dir = { x: 1, z: 0 };
  hurt: Hurt[] = [];
  medics: Medics = { ...POST, vx: 0, vz: 0, stage: 'wait', t: 0 };
  private at = { x: 0, z: 0 };
  private age = 0;
  private warned = 0; // seconds during which the others keep clear of the ball, having seen what it does
  private wait: number;
  private rand: () => number;

  constructor(seed: number) {
    this.rand = rng(seed ^ 0x51ed270b); // a stream of its own: birds never change how a match is played out
    this.wait = this.between(FLOCK.first);
  }
  private between([a, b]: number[]) { return a + (b - a) * this.rand(); }

  /** Send a flock over a given line across the pitch. */
  launch(z: number, from = 0) {
    const d = from ? -Math.sign(from) : this.rand() < 0.5 ? 1 : -1, a = (this.rand() - 0.5) * 0.3;
    this.dir = { x: Math.cos(a) * d, z: Math.sin(a) };
    this.at = { x: -d * FLOCK.from, z: z - this.dir.z * FLOCK.from }; this.age = this.warned = 0;
    this.flock = Array.from({ length: FLOCK.size }, (_, i) => {
      const late = i === FLOCK.size - 1, row = Math.ceil(i / 2), j = () => (this.rand() - 0.5) * 0.5;
      return { x: 0, y: 9, z: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, late, effort: 0, gone: false, up: late ? 0 : (i % 4 < 2 ? 0.55 : -0.4) + j() * 0.6,
        along: late ? -12.5 : -row * 1.5 + j(), side: late ? 1.2 : (i % 2 ? 1 : -1) * row * 1.9 + j() };
    });
    this.place(0);
  }

  private place(dt: number, ball?: { x: number; y: number; z: number }) {
    const { x: dx, z: dz } = this.dir;
    for (const b of this.flock) {
      const T = this.age + b.side;
      // The straggler gains a little in bursts of flapping, then runs out of puff and sinks back.
      const gain = b.late ? Math.sin(this.age * 1.5) * 1.5 : 0;
      b.effort = b.late ? 0.5 + 0.5 * Math.cos(this.age * 1.5) : 0;
      const along = b.along + gain, y = FLOCK.height + b.up + (FLOCK.roof - FLOCK.height) * smooth((Math.abs(this.at.x + dx * along - dz * b.side) - FLOCK.climb[0]) / (FLOCK.climb[1] - FLOCK.climb[0])) + (b.late ? -0.35 + 0.3 * Math.sin(this.age * 1.5 - 0.6) + 0.07 * Math.sin(this.age * 11) : 0.22 * Math.sin(T * 1.7));
      const x = this.at.x + dx * along - dz * b.side + b.sx, z = this.at.z + dz * along + dx * b.side + b.sz;
      if (ball && !b.gone) {
        const ex = ball.x - x, ey = ball.y - (y + b.sy), ez = ball.z - z, d = hyp(ex, ey, ez);
        if (this.warned <= 0 && ball.y > FLOCK.clear && d < FLOCK.scare) { const k = (FLOCK.swerve * dt) / Math.max(d, 0.3); b.sx += ex * k; b.sy += ey * k; b.sz += ez * k; }
        else { const k = Math.exp(-1.2 * dt); b.sx *= k; b.sy *= k; b.sz *= k; }
      }
      if (dt) { b.vx = (x - b.x) / dt; b.vy = (y + b.sy - b.y) / dt; b.vz = (z - b.z) / dt; }
      b.x = x; b.y = y + b.sy; b.z = z;
    }
  }

  /** `clock` is false while play is stopped. Nobody takes off unless the weather suits birds (`sunny`). `lofted`: a set piece that usually goes long and high is about to be taken. */
  step(dt: number, clock: boolean, ball: { x: number; y: number; z: number }, set: { x: number; z: number } | null, lofted: boolean, sunny = true) {
    if (this.flock.length) {
      this.age += dt; this.warned -= dt;
      this.at.x += this.dir.x * FLOCK.speed * dt; this.at.z += this.dir.z * FLOCK.speed * dt;
      this.place(dt, ball);
      if (this.flock.every((b) => b.gone || b.x * Math.sign(this.dir.x) > FLOCK.edge)) { this.flock = []; this.wait = this.between(FLOCK.every); }
    } else if (sunny) {
      if (clock) this.wait -= dt;
      if (this.wait < 0 && (lofted || this.wait < -FLOCK.hold)) this.launch(clamp((set ?? ball).z * 0.7, -14, 14), lofted ? (set ?? ball).x : 0);
    }

    for (const h of this.hurt) {
      if (h.state !== 'fall') continue;
      h.t += dt;
      const u = Math.min(1, h.t / h.fall);
      h.x = lerp(h.from.x, h.to.x, u); h.z = lerp(h.from.z, h.to.z, u);
      h.y = Math.max(0, h.from.y + RISE * h.t - (BALL.g / 2) * h.t * h.t);
      if (u >= 1) { h.state = 'down'; h.y = 0; h.t = 0; }
    }
    this.rescue(dt);
  }

  private rescue(dt: number) {
    const m = this.medics; m.t += dt;
    const go = (x: number, z: number, v: number) => {
      const dx = x - m.x, dz = z - m.z, d = hyp(dx, dz);
      if (d <= v * dt) { m.x = x; m.z = z; m.vx = m.vz = 0; return true; }
      m.vx = (dx / d) * v; m.vz = (dz / d) * v; m.x += m.vx * dt; m.z += m.vz * dt;
      return false;
    };
    const next = (stage: Medics['stage']) => { m.stage = stage; m.t = 0; };
    const load = this.hurt.find((h) => h.state === 'carried'), down = this.hurt.find((h) => h.state === 'down');
    if (m.stage === 'wait') { if (!down) m.t = 0; else if (m.t > AID.delay) next('out'); }
    else if (m.stage === 'out') { if (!down) next('back'); else if (go(down.x, down.z - 0.75, AID.out)) next('load'); }
    else if (m.stage === 'load') { if (m.t > AID.load) { if (down) { down.state = 'carried'; down.t = 0; } next('back'); } }
    else {
      const home = go(POST.x, POST.z, AID.back);
      if (load) { load.x = m.x; load.z = m.z; }
      if (home) { if (load) load.state = 'safe'; next('wait'); }
    }
  }

  /** The ball meets a bird: it loses most of its pace and comes off at an angle. */
  strike(b: Ball): boolean {
    if (b.p.y < FLOCK.clear) return false;
    if (this.warned > 0) return false; // one bird per kick is a gag, three are a massacre
    for (const q of this.flock) {
      if (q.gone) continue;
      const nx = b.p.x - q.x, ny = b.p.y - q.y, nz = b.p.z - q.z, d = hyp(nx, ny, nz);
      if (d > FLOCK.reach + BALL.r || d < 1e-6) continue;
      const v = { ...b.v };
      bounceOff(b, nx / d, ny / d, nz / d, 0.4, 0.62);
      // Feathers are not a wall: whatever the angle, the ball is visibly knocked off its line.
      const s = hyp(v.x, v.z), side = (this.rand() < 0.5 ? -1 : 1) * (0.25 + this.rand() * 0.2);
      b.v.x += -v.z * side + q.vx * 0.12; b.v.z += v.x * side + q.vz * 0.12;
      const now = hyp(b.v.x, b.v.z), k = Math.min(1, (s * 0.7 + 1) / (now || 1));
      b.v.x *= k; b.v.z *= k; b.w = { x: 0, y: 0, z: 0 };
      q.gone = true; this.warned = 2.5;
      const fall = (RISE + Math.sqrt(RISE * RISE + 2 * BALL.g * q.y)) / BALL.g;
      this.hurt.push({ x: q.x, y: q.y, z: q.z, from: { x: q.x, y: q.y, z: q.z }, t: 0, fall, state: 'fall',
        to: { x: clamp(q.x + (q.vx * 0.25 + v.x * 0.15) * fall, -PITCH.hx + 1, PITCH.hx - 1), z: clamp(q.z + (q.vz * 0.25 + v.z * 0.15) * fall, -PITCH.hz + 1, PITCH.hz - 1) } });
      return true;
    }
    return false;
  }
}

import { Surface, GRASS } from './ball';
import { PITCH } from './constants';
import { clamp, lerp, rng, smooth } from './math';

/**
 * Weather acts on the ball and never on the players: they wear studs. At most one change a match.
 * Puddles, mud and ice lie on a map made here and handed to the graphics as it is, so what is seen
 * is exactly what the ball meets.
 */
export type Plan = 'sun' | 'sun-rain' | 'rain' | 'rain-mud' | 'rain-ice' | 'snow';
/** How often each one comes up, out of 100. */
export const PLANS: Record<Plan, number> = { sun: 40, 'sun-rain': 15, rain: 5, 'rain-mud': 15, 'rain-ice': 10, snow: 15 };

export const WEATHER = {
  when: [0.25, 0.6], // the change comes between these fractions of the match
  sky: 5, soak: 20, // seconds for the rain to start or stop, and for the ground to follow
  puddles: 0.1, mud: 0.4, ice: 0.6, // share of the pitch covered at the height of it
};
/** `roll`: m/s lost every second. `soak`: share of the pace lost every second, on top. */
export const GROUNDS = {
  wet: { kind: 'grass', roll: 0.7, mu: 0.32, bounce: 0.55, soak: 0 }, // soaked grass is quick
  damp: { kind: 'grass', roll: 1.2, mu: 0.5, bounce: 0.55, soak: 0 }, // between the patches of mud
  frost: { kind: 'grass', roll: 0.45, mu: 0.3, bounce: 0.6, soak: 0 }, // between the sheets of ice
  water: { kind: 'water', roll: 5, mu: 0.4, bounce: 0.12, soak: 4.5 }, // it stops
  mud: { kind: 'mud', roll: 3.4, mu: 0.7, bounce: 0.35, soak: 0 }, // it slows down
  snow: { kind: 'snow', roll: 3.6, mu: 0.55, bounce: 0.28, soak: 0 }, // it stops
  ice: { kind: 'ice', roll: 0, mu: 0.015, bounce: 0.62, soak: 0 }, // nothing but the air slows it down
} satisfies Record<string, Surface>;

/** The map: metres covered from the centre, and nodes. */
const CELL = 0.5, HX = PITCH.hx + 6, HZ = PITCH.hz + 6;
export const MAP = { cell: CELL, hx: HX, hz: HZ, w: (HX * 2) / CELL + 1, h: (HZ * 2) / CELL + 1 };

const SALT = 0x7a3c19e5; // its own stream, so that a sunny match is the same match as ever
function draw(rand: () => number): Plan {
  let r = rand() * 100;
  for (const k of Object.keys(PLANS) as Plan[]) { if (r < PLANS[k]) return k; r -= PLANS[k]; }
  return 'sun';
}
/** The weather a seed brings, without making the ground. */
export const forecast = (seed: number) => draw(rng(seed ^ SALT));

export class Weather {
  readonly plan: Plan;
  /** 0 to 1: rain and snow falling; how far each kind of ground has come. */
  rain = 0; snow = 0; wet = 0; mud = 0; ice = 0;
  /** Moment of the change as a fraction of the match, or beyond the end. */
  readonly at: number;
  /** Two values a node: how low the ground lies, and how low and worn out. Both are ranks: a threshold is a share of the pitch. */
  readonly map: Float32Array | null;
  private base: Surface = { ...GRASS };

  constructor(seed: number, plan?: Plan) {
    const rand = rng(seed ^ SALT), drawn = draw(rand);
    this.plan = plan ?? drawn;
    this.at = this.plan.includes('-') ? lerp(WEATHER.when[0], WEATHER.when[1], rand()) : 9;
    this.map = this.plan === 'sun' || this.plan === 'snow' ? null : terrain(rand);
    this.step(0, 1);
  }

  get sunny() { return this.rain <= 0 && this.snow <= 0; }
  get changed() { return this.since > 0; }
  private since = -1;

  /** `t` seconds of play gone out of `total`. Returns true at the moment of the change. */
  step(t: number, total: number): boolean {
    const was = this.since > 0, s = (this.since = t - this.at * total), quick = Math.min(1, total / 240);
    const sky = smooth(s / (WEATHER.sky * quick)), soak = smooth(s / (WEATHER.soak * quick));
    if (this.plan === 'snow') this.snow = 1;
    else if (this.plan === 'rain') this.rain = this.wet = 1;
    else if (this.plan === 'sun-rain') { this.rain = sky; this.wet = soak; }
    else if (this.plan !== 'sun') { this.rain = 1 - sky; this.wet = 1 - soak; if (this.plan === 'rain-mud') this.mud = soak; else this.ice = soak; }
    const b = this.base, to = this.snow ? GROUNDS.snow : this.mud ? GROUNDS.damp : this.ice ? GROUNDS.frost : GRASS;
    b.kind = this.snow ? 'snow' : 'grass';
    for (const k of ['roll', 'mu', 'bounce', 'soak'] as const) b[k] = lerp(to[k], GROUNDS.wet[k], this.wet);
    return !was && s > 0 && this.at < 1;
  }

  /** What the ball rolls on at (x, z). */
  surface(x: number, z: number): Surface {
    if (!this.map) return this.base;
    const low = this.sample(x, z, 0);
    if (low > 1 - WEATHER.ice * this.ice) return GROUNDS.ice;
    if (low > 1 - WEATHER.puddles * this.wet) return GROUNDS.water;
    if (this.mud && this.sample(x, z, 1) > 1 - WEATHER.mud * this.mud) return GROUNDS.mud;
    return this.base;
  }
  /** For whoever is about to pass: average grip along the way, puddles aside, and metres of water to cross. */
  lane(ax: number, az: number, bx: number, bz: number) {
    if (!this.map) return { roll: this.base.roll, water: 0 };
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(L / 1.5));
    let roll = 0, dry = 0;
    for (let i = 0; i < n; i++) { const f = (i + 0.5) / n, s = this.surface(ax + (bx - ax) * f, az + (bz - az) * f); if (s.kind !== 'water') { roll += s.roll; dry++; } }
    return { roll: dry ? roll / dry : this.base.roll, water: ((n - dry) * L) / n };
  }

  private sample(x: number, z: number, ch: 0 | 1) {
    const m = this.map!, u = clamp((x + HX) / CELL, 0, MAP.w - 1.001), v = clamp((z + HZ) / CELL, 0, MAP.h - 1.001);
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, o = (j * MAP.w + i) * 2 + ch, w = MAP.w * 2;
    return (m[o] * (1 - f) + m[o + 2] * f) * (1 - g) + (m[o + w] * (1 - f) + m[o + w + 2] * f) * g;
  }
}

/** Hollows a few metres across, different in every match; feet wear out the middle and the goalmouths. */
function terrain(rand: () => number): Float32Array {
  const N = 64, grid = Float32Array.from({ length: N * N }, rand), n = MAP.w * MAP.h, low = new Float32Array(n), worn = new Float32Array(n);
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), f = smooth(x - i), g = smooth(y - j), at = (a: number, b: number) => grid[(b & (N - 1)) * N + (a & (N - 1))];
    return lerp(lerp(at(i, j), at(i + 1, j), f), lerp(at(i, j + 1), at(i + 1, j + 1), f), g);
  };
  for (let j = 0, k = 0; j < MAP.h; j++) for (let i = 0; i < MAP.w; i++, k++) {
    const x = i * CELL, z = j * CELL, px = x - HX, pz = z - HZ;
    low[k] = noise(x * 0.17, z * 0.2) + 0.5 * noise(x * 0.4 + 9, z * 0.45 + 5) + 0.22 * noise(x * 1.1 + 30, z * 1.1 + 17) - 0.8 * Math.exp(-(px * px + pz * pz) / 3); // the centre spot stays dry
    worn[k] = low[k] + 0.35 * Math.exp(-(px * px + pz * pz * 0.6) / 170) + 0.4 * Math.exp(-(((Math.abs(px) - PITCH.hx + 5) / 7) ** 2) - (pz / 9) ** 2);
  }
  const out = new Float32Array(n * 2);
  [low, worn].forEach((a, ch) => { const s = a.slice().sort(); for (let k = 0; k < n; k++) out[k * 2 + ch] = rank(s, a[k]) / n; });
  return out;
}
function rank(s: Float32Array, v: number) { let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m] < v) a = m + 1; else b = m; } return a; }

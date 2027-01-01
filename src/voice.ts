/**
 * The commentator's voice, made from nothing: a buzz (the vocal cords) through four resonances (the mouth).
 * Pure numbers in, samples out: no Web Audio here, so it can be tested and listened to outside the browser.
 */

export type Vowel = 'a' | 'e' | 'i' | 'o' | 'u';
/** One syllable: `bare` is a consonant with no vowel after it, `long` a double one; `c` is '' or a consonant, pitches in Hz, `d` in seconds, `loud` 0..1, `push` 0 relaxed to 1 shouted. */
export interface Syllable { c: string; v: Vowel; d: number; from: number; to: number; loud: number; push: number; rest?: number; shake?: number; breath?: number; into?: Vowel; bare?: boolean; long?: boolean }

export const RATE = 24000;
const TRACT = 1.1; // a smaller head than a real man's: cartoon, not chipmunk
const FORMANTS: Record<Vowel, [number, number, number]> = { a: [800, 1300, 2550], e: [500, 1850, 2500], i: [300, 2250, 2950], o: [480, 900, 2450], u: [330, 780, 2300] };
/** Where the mouth starts from, how long it stays shut, and the noise it makes on opening: [colour Hz, seconds, loudness]. */
interface Sound { from: [number, number, number]; shut: number; hum: number; noise?: [number, number, number]; glide?: number; air?: boolean }
const SOUNDS: Record<string, Sound> = {
  '': { from: [0, 0, 0], shut: 0, hum: 0 },
  p: { from: [250, 750, 2200], shut: 0.06, hum: 0, noise: [900, 0.018, 0.9] }, b: { from: [250, 800, 2200], shut: 0.035, hum: 0.3, noise: [700, 0.008, 0.35] },
  t: { from: [250, 1750, 2700], shut: 0.055, hum: 0, noise: [4200, 0.022, 0.9] }, d: { from: [250, 1700, 2650], shut: 0.03, hum: 0.3, noise: [3300, 0.009, 0.35] },
  k: { from: [250, 1900, 2300], shut: 0.05, hum: 0, noise: [2000, 0.026, 0.8] }, g: { from: [250, 1800, 2250], shut: 0.035, hum: 0.3, noise: [1700, 0.012, 0.4] },
  m: { from: [260, 950, 2200], shut: 0.065, hum: 0.6 }, n: { from: [260, 1550, 2500], shut: 0.055, hum: 0.6 },
  l: { from: [340, 1150, 2750], shut: 0.05, hum: 0.7, glide: 0.04 }, r: { from: [420, 1300, 1900], shut: 0.022, hum: 0.25 },
  // `air`: the breath comes first and the voice after, or an s turns into a z.
  s: { from: [280, 1650, 2600], shut: 0.075, hum: 0, noise: [6200, 0.085, 0.6], air: true }, z: { from: [280, 1650, 2600], shut: 0, hum: 0.3, noise: [5600, 0.06, 0.35] },
  f: { from: [280, 1100, 2300], shut: 0.06, hum: 0, noise: [3500, 0.07, 0.35], air: true }, v: { from: [270, 1000, 2250], shut: 0.03, hum: 0.45, noise: [2600, 0.03, 0.12] },
  h: { from: [0, 0, 0], shut: 0, hum: 0, noise: [1300, 0.06, 0.45] }, j: { from: [280, 2200, 2950], shut: 0.02, hum: 0.6, glide: 0.07 }, w: { from: [300, 650, 2250], shut: 0.02, hum: 0.6, glide: 0.07 },
  // Written in capitals: ciao, gelo, scia, pizza, gnomo, aglio. And x, the j of Jorge.
  C: { from: [270, 2050, 2800], shut: 0.045, hum: 0, noise: [3100, 0.055, 0.7] }, G: { from: [270, 2050, 2800], shut: 0.035, hum: 0.3, noise: [2900, 0.035, 0.4] },
  S: { from: [280, 1950, 2700], shut: 0.085, hum: 0, noise: [3000, 0.095, 0.6], air: true }, Z: { from: [280, 1650, 2600], shut: 0.045, hum: 0, noise: [5600, 0.055, 0.6] },
  N: { from: [260, 2050, 2800], shut: 0.06, hum: 0.55, glide: 0.07 }, L: { from: [300, 2050, 2850], shut: 0.05, hum: 0.65, glide: 0.07 }, x: { from: [0, 0, 0], shut: 0.06, hum: 0, noise: [1600, 0.07, 0.6], air: true },
};
export const CONSONANTS = Object.keys(SOUNDS);

/** The same line with its vowels alone: no consonant, no noise, only the tune. */
export const vowels = (line: Syllable[]): Syllable[] => line.filter((s) => !s.bare).map((s) => ({ ...s, c: '', long: false, d: s.d + (SOUNDS[s.c]?.shut ?? 0) * 0.5, rest: Math.max(s.rest ?? 0, 0.014) }));

/** A two-pole resonance whose centre can move while it rings. */
class Ring {
  private a = 0; private b = 0; private c = 0; private y1 = 0; private y2 = 0;
  set(f: number, bw: number) { const r = Math.exp((-Math.PI * bw) / RATE); this.c = -r * r; this.b = 2 * r * Math.cos((2 * Math.PI * Math.min(f, RATE * 0.45)) / RATE); this.a = 1 - this.b - this.c; }
  run(x: number) { const y = this.a * x + this.b * this.y1 + this.c * this.y2; this.y2 = this.y1; this.y1 = y; return y; }
}

/** Peak of a consonant's noise against a vowel's. Any louder and it is heard as a crackle, not as a letter. */
const HISS = { burst: 0.16, air: 0.2, soft: 0.004 }; // stops; s, sc, f; and seconds it takes to come and to go

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => { const q = Math.min(1, Math.max(0, k)); return q * q * (3 - 2 * q); };

const shutFor = (y: Syllable) => { const s = SOUNDS[y.c]?.shut ?? 0; return y.long ? s * 2 + (s ? 0 : 0.04) : s; }; // a double consonant is a mouth shut for longer
export const seconds = (s: Syllable[]) => s.reduce((t, y) => t + shutFor(y) + y.d + (y.rest ?? 0), 0) + 0.08;

export function speak(line: Syllable[], rand: () => number): Float32Array {
  const out = new Float32Array(Math.ceil(seconds(line) * RATE)), F = [new Ring(), new Ring(), new Ring(), new Ring()];
  const noise = new Float32Array(out.length), spans: { at: number; to: number; loud: number; hiss?: [number, number, number] }[] = [];
  const hiss = new Ring(), hiss2 = new Ring();
  let n = 0, phase = 0, last = 0, wob = 0, drift = 0, gain = 0, t = 0;
  let mouth: [number, number, number] = [500, 1400, 2500];
  for (const s of line) {
    const k = SOUNDS[s.c] ?? SOUNDS[''], v = FORMANTS[s.v], w = FORMANTS[s.into ?? s.v], open = Math.round(shutFor(s) * RATE), mute = s.bare && s.c !== 'r', body = Math.round(s.d * RATE), rest = Math.round((s.rest ?? 0) * RATE);
    const start: [number, number, number] = k.from[0] ? k.from : mouth, move = (k.glide ?? 0.045) * RATE, puff = k.noise ? Math.round(k.noise[1] * RATE) + (k.air && s.long ? open / 2 : 0) : 0;
    if (k.noise) { hiss.set(k.noise[0], k.noise[0] * 0.35); hiss2.set(k.noise[0] * 1.35, k.noise[0] * 0.5); }
    const was: [number, number, number] = [...mouth], turn = 0.014 * RATE, span = { at: n, to: n + open + body, loud: s.loud, hiss: undefined as [number, number, number] | undefined };
    if (puff) { const a = n + (k.air ? 0 : Math.max(0, open - 2)); span.hiss = [a, a + puff, (k.air ? HISS.air : HISS.burst) * k.noise![2] * s.loud]; }
    if (!mute) spans.push(span); else if (span.hiss) spans.push({ ...span, loud: 0 });
    for (let i = 0; i < open + body + rest && n < out.length; i++, n++) {
      const u = i - open, shut = u < 0, gone = u >= body, along = Math.min(1, Math.max(0, u / body));
      if (n % 48 === 0) { // the mouth moves in steps of 2 ms
        const q = shut ? 0 : ease(u / move), g = ease((along - 0.3) / 0.6);
        const wide = 1 + s.push * 0.12; // shouting opens the jaw
        for (let j = 0; j < 3; j++) mouth[j] = mix(mix(was[j], start[j], ease(i / turn)), mix(v[j], w[j], g) * (j === 0 ? wide : 1), q); // never a jump: a resonance that jumps, clicks
        F[0].set(mouth[0] * TRACT, 70 + 60 * s.push); F[1].set(mouth[1] * TRACT, 100 + 40 * s.push); F[2].set(mouth[2] * TRACT, 160); F[3].set(3500 * TRACT, 260);
        wob += (rand() - 0.5) * 0.012 - wob * 0.1; drift = 1 + wob * (1 + s.push);
      }
      const voiced = shut ? k.hum : gone || mute ? 0 : 1, soft = Math.min(1, (body - u) / (0.022 * RATE));
      gain += ((shut ? voiced : gone || mute ? 0 : soft * (0.88 + 0.12 * Math.sin(Math.PI * along))) * s.loud - gain) * 0.006;
      // Voice: a rounded opening, a sharp closing. Shouting closes sharper and holds less.
      const shake = s.shake ? 1 + s.shake * ease(along * 4) * Math.sin(2 * Math.PI * 5.6 * (t += 1 / RATE)) : 1;
      phase += (mix(s.from, s.to, along) * drift * shake) / RATE; if (phase >= 1) phase -= 1;
      const oq = 0.66 - 0.2 * s.push, x = phase < oq ? Math.sin((Math.PI * phase) / oq) ** 2 * (phase / oq) : 0;
      const buzz = (x - last) * (9 + 9 * s.push) + (x - 0.2) * 0.25; last = x;
      const white = rand() * 2 - 1, air = white * (0.02 + (s.breath ?? 0) * 0.35) * (phase < oq ? 1 : 0.4);
      let y = (buzz + air) * gain; for (const f of F) y = f.run(y);
      // Air: the burst or hiss of the consonant, over the closing of the mouth or the first moments after.
      const a = k.air ? i : i - Math.max(0, open - 2);
      if (k.noise && a >= 0 && a < puff) { const soft = HISS.soft * RATE; noise[n] = (hiss.run(white) + hiss2.run(white) * 0.6) * ease(a / soft) * ease((puff - a) / Math.max(soft, puff * 0.5)); }
      out[n] = y;
    }
  }
  // Every syllable brought to its own strength: left alone, an "a" is three times an "i". Then the noises, each in its place.
  let g = 0, at = 0; const gains = spans.map((p) => { let top = 1e-6; for (let i = p.at; i < p.to && i < out.length; i++) top = Math.max(top, Math.abs(out[i])); return p.loud ? p.loud / top : 0; });
  const first = gains.find((v) => v > 0) ?? 1; let goal = (g = first);
  for (let i = 0; i < out.length; i++) { while (at < spans.length && i >= spans[at].at) { if (gains[at]) goal = gains[at]; at++; } g += (goal - g) * 0.004; out[i] *= g; }
  for (const { hiss: h } of spans) if (h) { let top = 1e-6; for (let i = h[0]; i < h[1] && i < out.length; i++) top = Math.max(top, Math.abs(noise[i])); for (let i = h[0]; i < h[1] && i < out.length; i++) out[i] += (noise[i] / top) * h[2]; }
  // A gentle ceiling: a microphone held too close. And nothing starts or stops on a step.
  const edge = Math.min(out.length >> 1, 0.006 * RATE);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.5) * 0.85 * ease(i / edge) * ease((out.length - 1 - i) / edge);
  return out;
}

import type { Attrs } from './attrs';
import { clamp } from './math';

/** Team characteristics, 0 to 5, drawn by lot before the match. */
export const STATS = ['attack', 'defence', 'pace', 'teamwork', 'technique'] as const;
export type Stat = (typeof STATS)[number];
export type Sheet = Record<Stat, number>;

export const TOP = 5;
export const POINTS = 15; // the same total for both sides: an average of 3 leaves room for real strengths and weaknesses
export const REROLLS = 3;
export const RULES = 2; // raise it whenever WORTH, GAIN, LOSS or the duels change: logged matches of different rules do not mix
const MID = 3; // a team of straight 3s plays exactly as the squad's own attributes say

export const even = (): Sheet => ({ attack: MID, defence: MID, pace: MID, teamwork: MID, technique: MID });

/** Every way of sharing out the points is equally likely, lopsided ones included. */
export function draw(rand: () => number): Sheet {
  for (;;) {
    const s = even(); let sum = 0;
    for (const k of STATS) sum += s[k] = Math.floor(rand() * (TOP + 1));
    if (sum === POINTS) return s;
  }
}

/** Even sides toss a coin; each point of difference is worth 10%, and nobody is ever sure of it. */
export const duel = (mine: number, theirs: number, bonus = 0) => clamp(0.5 + 0.1 * (mine - theirs) + bonus, 0.2, 0.8);

/** What one point above or below 3 is worth. Tuned by simulation so that all five weigh about the same: see README. */
export const WORTH = {
  shot: 0.085, runs: 0.04, // attack: accuracy and power, forwards breaking behind the line
  dive: 0.045, // defence: how fast the goalkeeper gets across
  speed: 0.015, burst: 0.06, wind: 0.08, // pace
  stray: 0.035, react: 0.085, // teamwork: error in passes (below 3 only), how soon team-mates move and cover
  feint: 0.16, carry: 0.028, touch: 0.12, // technique: feints that work, running with the ball, first touch
};
/**
 * Strengths have to make up for weaknesses, but what is already good improves less than what is bad gets worse.
 * So points above 3 count for more and points below for less, by as much as the simulations asked for.
 */
const GAIN: Sheet = { attack: 1.7, defence: 1.6, pace: 1.4, teamwork: 2.2, technique: 1.1 };
const LOSS: Sheet = { attack: 0.85, defence: 0.7, pace: 0.95, teamwork: 0.6, technique: 1.1 };
export const over = (s: Sheet, k: Stat) => { const d = s[k] - MID; return d * (d > 0 ? GAIN : LOSS)[k]; };

export function shape(a: Attrs, s: Sheet): Attrs {
  const v = over(s, 'pace');
  return { ...a, shot: a.shot * (1 + WORTH.shot * over(s, 'attack')), speed: a.speed * (1 + WORTH.speed * v), burst: a.burst * (1 + WORTH.burst * v), wind: a.wind * (1 + WORTH.wind * v) };
}

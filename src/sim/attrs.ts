import { duel } from './sheet';

/** What a player is good at. 1 is the average outfield player; useful range about 0.7 to 1.4. */
export interface Attrs {
  speed: number; // running pace
  hold: number; // keeping the ball when challenged, weight in shoulder to shoulder
  shot: number; // accuracy and power
  defend: number; // winning tackles
  burst: number; // how long a dash lasts
  wind: number; // how fast the breath comes back
}

const keeper: Attrs = { speed: 1, hold: 1, shot: 0.7, defend: 1, burst: 1, wind: 1 };
const back: Attrs = { speed: 0.97, hold: 0.9, shot: 0.75, defend: 1.1, burst: 0.92, wind: 1 };
const wing: Attrs = { speed: 1.03, hold: 1, shot: 1.05, defend: 0.95, burst: 1.15, wind: 1.1 };
const middle: Attrs = { speed: 0.99, hold: 1.05, shot: 1, defend: 1.05, burst: 0.95, wind: 1.2 };
const striker: Attrs = { speed: 1.05, hold: 1.25, shot: 1.35, defend: 0.8, burst: 1.1, wind: 0.95 };

/** Default squad by formation slot: keeper, back four, midfield four, front two. */
export const SQUAD: Attrs[] = [keeper, back, back, back, back, wing, middle, middle, wing, striker, striker];

/** How the two men involved tilt a duel between their teams: strikers hold on to it, full-backs win it. */
const lean = (carrier: Attrs, opponent: Attrs) => 0.4 * (carrier.hold - opponent.defend);

/** Chance that the carrier comes away with it when a standing tackle gets to the ball. */
export const rideChance = (carrier: Attrs, tackler: Attrs, attack = 3, defence = 3) => duel(attack, defence, lean(carrier, tackler));

/** Same, against somebody who is merely in the way: not tackling costs him, and technique is what gets past. */
export const burstChance = (carrier: Attrs, opponent: Attrs, technique = 3, defence = 3) => duel(technique, defence, lean(carrier, opponent) + 0.15);

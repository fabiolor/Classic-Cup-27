/** What a player is good at. 1 is the average outfield player; useful range about 0.7 to 1.4. */
export interface Attrs {
  speed: number; // running pace
  hold: number; // keeping the ball when challenged, weight in shoulder to shoulder
  shot: number; // accuracy and power
  defend: number; // winning tackles
}

const keeper: Attrs = { speed: 1, hold: 1, shot: 0.7, defend: 1 };
const back: Attrs = { speed: 0.97, hold: 0.9, shot: 0.75, defend: 1.1 };
const wing: Attrs = { speed: 1.03, hold: 1, shot: 1.05, defend: 0.95 };
const middle: Attrs = { speed: 0.99, hold: 1.05, shot: 1, defend: 1.05 };
const striker: Attrs = { speed: 1.05, hold: 1.25, shot: 1.35, defend: 0.8 };

/** Default squad by formation slot: keeper, back four, midfield four, front two. */
export const SQUAD: Attrs[] = [keeper, back, back, back, back, wing, middle, middle, wing, striker, striker];

/** Chance that a dashing carrier bursts past an opponent who is in the way but does not tackle. */
export const burstChance = (carrier: Attrs, opponent: Attrs) => Math.min(0.8, Math.max(0.2, 0.5 + 0.8 * (carrier.hold - opponent.defend)));

/** Chance that the carrier rides a standing tackle which got to the ball. */
export const rideChance = (carrier: Attrs, tackler: Attrs) => Math.min(0.5, Math.max(0, 0.08 + 0.7 * (carrier.hold - tackler.defend)));

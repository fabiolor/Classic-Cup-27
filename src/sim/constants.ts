// World: metres, seconds. x = length (team 0 attacks +x), z = width, y = up.
export const DT = 1 / 120;
export const TEAM = 11; // players per side, goalkeeper included (index 0 of each side)
// Slightly compact for eleven a side: the ball is never far from a goal in a short match.
export const PITCH = { hx: 41, hz: 27 };
export const AREA = { depth: 14, hz: 17, spot: 10.5, small: 5 };
export const GOAL = { hz: 3.66, h: 2.44, depth: 2, post: 0.07 };
export const HALF_SECONDS = 120;

export const BALL = {
  r: 0.13, // slightly oversized for readability
  g: 9.81,
  drag: 0.0125,
  magnus: 0.0052,
  restitution: 0.6,
  mu: 0.5, // grass sliding friction: turns slip into roll (and roll into slip)
  roll: 0.95, // rolling deceleration, m/s^2
};

// Players are deliberately arcade: near-instant response, no momentum simulation.
export const PLAYER = {
  jog: 5.9,
  sprint: 7.3, // flat-out running; anything faster takes a dash
  accel: 34,
  turn: 14,
  r: 0.36,
  height: 1.8,
  foot: 0.8, // reach of a dribble touch
};

/** The burst: a few strides in a locked direction, then the body has to be brought back under control. */
/** Sliding tackle: its clock runs slower on slippery ground. On ice it all but stops, so the slide lasts until the ice does. */
export const SLIDE = {
  speed: 9.6,
  stop: 0.62, // seconds to come to rest on anything else
  time: 0.95, // back on his feet
  reach: 0.55, // it can win the ball or bring someone down until then
  trip: 1.05, // seconds the man robbed of the ball stays down
  poke: 4.2, // pace of the ball he wins: it must not run away from him
  rise: 0.5, // having won it he gets up from this point of the clock
  down: 0.12, // on the floor from here on
  clock: { ice: 0.04, mud: 0.5 } as Record<string, number>, // on ice just enough to end, sooner or later; in mud a little further than on grass
};
export const DASH = {
  time: 0.4, // direction locked, times the player's `burst`
  recover: 0.3, // afterwards the legs answer slowly for this long
  tired: 4.5, // short of breath after one dash, divided by the player's `wind`
  spent: 2.8, // bent double after a second dash while still short of breath
  slow: 0.55, // running pace while bent double
  speed: 10.4,
  ball: 12.1, // the ball is knocked on ahead at this pace
};

/** A carrier who stays within `room` metres is dawdling: from `from` to `full` seconds opponents get bolder and bolder. */
export const DAWDLE = { room: 2, from: 0.8, full: 2 };

export const CIRCLE = 7.5; // radius of the centre circle

export const LOB_HOLD = 0.17; // seconds: a shorter press on pass is a ground pass, a longer one a cross

export const AIM = {
  // The reticle stops just inside the frame: the stick is usually still held from the run-up.
  side: 3.3,
  top: 2.15,
  hold: 0.12, // seconds of button hold before the shot camera kicks in
  max: 1.5, // real seconds available to aim
  timescale: 0.26,
  range: 25,
  near: (AREA.depth + AREA.small) / 2, // metres from the goal line: closer than this there is no time to aim
  blurStart: 1.15,
  blurEnd: 0.12,
};
/** The computer aims too, now and then, and only against a person, who gets the goalkeeper for the occasion. */
export const DUEL = {
  chance: 0.6, rest: 12, // of the times it would shoot from there; seconds of play between one and the next
  room: 1.1, // metres it needs from the nearest opponent
  time: [0.85, 1.35], commit: 0.6, // real seconds spent aiming; share of them spent bluffing
  blur: 0.5, // share of the level's shooting error left once aimed
  walk: 5.2, wide: 3.5, // the goalkeeper's side-steps
  early: 0.45, // travel of a dive made before the shot is off
  grace: 0.2, // real seconds before the dive button listens
};
export const DIVE_SPEED = 4.7; // goalkeeper, m/s: the single biggest lever on how many goals are scored

// World: metres, seconds. x = length (team 0 attacks +x), z = width, y = up.
export const DT = 1 / 120;
export const PITCH = { hx: 32, hz: 21 };
export const AREA = { depth: 11, hz: 13, spot: 9 };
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
  sprint: 8,
  accel: 34,
  turn: 14,
  r: 0.36,
  height: 1.8,
  foot: 0.8, // reach of a dribble touch
};

export const AIM = {
  hold: 0.12, // seconds of button hold before the shot camera kicks in
  max: 1.5, // real seconds available to aim
  timescale: 0.26,
  range: 25,
  blurStart: 1.15,
  blurEnd: 0.12,
};
export const DIVE_SPEED = 4.7; // goalkeeper, m/s: the single biggest lever on how many goals are scored

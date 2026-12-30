import type { Ball } from './ball';
import type { V3 } from './math';
import type { Attrs } from './attrs';

export interface Input {
  mx: number; mz: number; // screen-relative stick: +x right, +z down
  sprint: boolean; pass: boolean; shoot: boolean; lob: boolean; skill: boolean;
}
export const noInput = (): Input => ({ mx: 0, mz: 0, sprint: false, pass: false, shoot: false, lob: false, skill: false });

export type ActKind =
  | 'none' | 'pass' | 'shot' | 'lob' | 'header' | 'volley'
  | 'heelflick' | 'cut' | 'dragback' | 'stepover'
  | 'dash' | 'slide' | 'poke' | 'stumble' | 'dive' | 'hold' | 'throw' | 'celebrate' | 'roll' | 'ko' | 'point';

export interface Act { kind: ActKind; t: number; dur: number; contact: number; x: number; y: number; z: number }

export interface Kick { kind: 'pass' | 'shot' | 'lob'; dx: number; dz: number; target?: V3; blur: number; speed: number; curl: number; mate?: number; aimed?: boolean }

export interface Player {
  id: number; team: 0 | 1; gk: boolean; num: number; attr: Attrs;
  x: number; z: number; y: number; vy: number; vx: number; vz: number;
  facing: number; // where the body points
  tired: number; // seconds of short breath left after one dash: a second one is allowed, at a price
  spent: number; // seconds left bent double after two dashes in a row: slow, no dashing
  mark: number; // opponent being marked, -1 if none
  pace: number; // seconds of steady running, so that a couple of steps do not turn the body
  trot: boolean; // off the ball: running somewhere (true) or watching play (false)
  run: number; // lagged running direction, reference for skill moves
  act: Act;
  kick: Kick | null; // struck when the act reaches its contact time
  noTouch: number; touchCd: number; skillCd: number; dashCd: number;
  loose: boolean; // carrier has knocked the ball ahead and not caught up with it yet
  fooled: number; // seconds spent committed to the wrong side after a feint
  touchT: number; // time since last dribble touch (animation)
  // AI memory
  tx: number; tz: number; think: number;
  wx: number; wz: number; // desired velocity for this tick
}

/** `plot` is what the computer has in mind; a person has none. */
export interface Aim { id: number; t: number; y: number; z: number; blur: number; curl: number; plot?: { z: number; y: number; curl: number; at: number; bluff: number } }

export type Phase = 'play' | 'dead' | 'goal' | 'half' | 'end';
export type PieceKind = 'kickoff' | 'kickin' | 'corner' | 'goalkick' | 'freekick' | 'penalty' | 'keeper';
export interface Piece { kind: PieceKind; team: 0 | 1; taker: number; x: number; z: number; t: number }

export type EventKind =
  | 'kick' | 'touch' | 'bounce' | 'post' | 'save' | 'catch' | 'goal' | 'whistle' | 'skill' | 'tackle' | 'foul' | 'out' | 'placed' | 'half' | 'end' | 'fooled' | 'shot' | 'head' | 'dash' | 'spent' | 'flock' | 'bird' | 'ref' | 'weather' | 'splash' | 'slide';
export interface GameEvent { kind: EventKind; team?: 0 | 1; id?: number; power?: number; text?: string }

export interface Stats { shots: number; onTarget: number; goals: number; passes: number; passesOk: number; skills: number; steals: number; possession: number; headers: number; fouls: number; crosses: number; volleys: number }

export interface Level {
  name: string;
  think: number; // seconds between CPU decisions
  speed: number; blur: number; // CPU running pace and shooting error
  tackle: number; press: number; // CPU tackling rate, and how much harder it goes at the human
  bite: number; // how readily the CPU falls for feints
  grace: number; // seconds the human gets on the ball before being tackled
  stray: number; // radians of error in CPU passes
  keeper: number; // CPU goalkeeper's reaction and handling error
  flight: number; // slow motion while its aimed shot is in the air: the lower, the longer the person has to dive
  rob: number; // chance, at each decision, of going for the ball when the carrier dawdles
  help: number; // metres within which the human's own defenders leave the ball to him
}
export const LEVELS: Level[] = [
  { name: 'Facile', think: 0.6, speed: 0.8, blur: 3.4, tackle: 0.22, press: 0.35, bite: 0.95, grace: 1.5, stray: 0.18, keeper: 1.6, flight: 0.45, rob: 0.3, help: 0 },
  { name: 'Normale', think: 0.48, speed: 0.85, blur: 2.8, tackle: 0.33, press: 0.5, bite: 0.85, grace: 1, stray: 0.12, keeper: 1.05, flight: 0.55, rob: 0.5, help: 0 },
  { name: 'Difficile', think: 0.12, speed: 1.02, blur: 0.8, tackle: 1.1, press: 1.4, bite: 0.5, grace: 0.15, stray: 0, keeper: 0.65, flight: 0.75, rob: 0.7, help: 7 },
];

export type { Ball };

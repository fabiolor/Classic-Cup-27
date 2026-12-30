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
  | 'slide' | 'poke' | 'stumble' | 'dive' | 'hold' | 'throw' | 'celebrate';

export interface Act { kind: ActKind; t: number; dur: number; contact: number; x: number; y: number; z: number }

export interface Kick { kind: 'pass' | 'shot' | 'lob'; dx: number; dz: number; target?: V3; blur: number; speed: number; curl: number; mate?: number; aimed?: boolean }

export interface Player {
  id: number; team: 0 | 1; gk: boolean; num: number; attr: Attrs;
  x: number; z: number; y: number; vy: number; vx: number; vz: number;
  facing: number; // where the body points
  run: number; // lagged running direction, reference for skill moves
  act: Act;
  kick: Kick | null; // struck when the act reaches its contact time
  noTouch: number; touchCd: number; skillCd: number;
  fooled: number; // seconds spent committed to the wrong side after a feint
  touchT: number; // time since last dribble touch (animation)
  // AI memory
  tx: number; tz: number; think: number;
  wx: number; wz: number; // desired velocity for this tick
}

export interface Aim { id: number; t: number; y: number; z: number; blur: number; curl: number }

export type Phase = 'play' | 'dead' | 'goal' | 'half' | 'end';
export type PieceKind = 'kickoff' | 'kickin' | 'corner' | 'goalkick' | 'freekick' | 'penalty' | 'keeper';
export interface Piece { kind: PieceKind; team: 0 | 1; taker: number; x: number; z: number; t: number }

export type EventKind =
  | 'kick' | 'touch' | 'bounce' | 'post' | 'save' | 'catch' | 'goal' | 'whistle' | 'skill' | 'tackle' | 'foul' | 'out' | 'placed' | 'half' | 'end' | 'fooled' | 'shot' | 'head';
export interface GameEvent { kind: EventKind; team?: 0 | 1; id?: number; power?: number; text?: string }

export interface Stats { shots: number; onTarget: number; goals: number; passes: number; passesOk: number; skills: number; steals: number; possession: number; headers: number; fouls: number; crosses: number; volleys: number }

export interface Level { name: string; think: number; speed: number; blur: number; tackle: number; bite: number }
export const LEVELS: Level[] = [
  { name: 'Facile', think: 0.38, speed: 0.91, blur: 1.6, tackle: 0.4, bite: 0.9 },
  { name: 'Normale', think: 0.18, speed: 0.99, blur: 1.05, tackle: 0.8, bite: 0.65 },
  { name: 'Difficile', think: 0.07, speed: 1.05, blur: 0.65, tackle: 1.4, bite: 0.45 },
];

export type { Ball };

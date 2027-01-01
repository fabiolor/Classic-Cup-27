import { AIM, DUEL, CIRCLE, DASH, DAWDLE, AREA, BALL, DIVE_SPEED, DT, GOAL, HALF_SECONDS, LOB_HOLD, PITCH, SLIDE, PLAYER, TEAM } from './constants';
import { bounceOff, cloneBall, collideGoals, newBall, rollingSpin, solveLob, solveShot, stepBall } from './ball';
import { Birds } from './birds';
import { Plan, Weather } from './weather';
import { RefKind, Referee, rollFacing, rollSpeed } from './referee';
import { V3, clamp, dist, hyp, lerp, rng, segDist, smooth, turnTo, v3, wrap } from './math';
import { ActKind, Aim, GameEvent, Input, LEVELS, Level, Phase, Piece, PieceKind, Player, Stats, noInput } from './types';
import { home, runAI } from './ai';
import { SQUAD, burstChance, rideChance } from './attrs';
import { Sheet, WORTH, even, over, shape } from './sheet';
import { Lane, PassPlan, margin, passSpeed, planPass, planLob, LOB, runDir } from './passing';

export const dirOf = (team: 0 | 1) => (team === 0 ? 1 : -1);
const newStats = (): Stats => ({ shots: 0, onTarget: 0, goals: 0, passes: 0, passesOk: 0, skills: 0, steals: 0, possession: 0, headers: 0, fouls: 0, crosses: 0, volleys: 0 });
const SHIRTS = [1, 3, 6, 5, 2, 11, 8, 4, 7, 10, 9];

/** Hang time of a lofted pass, up to where it can be brought down. */
const flightTime = (L: number) => 0.45 + Math.sqrt(L) * 0.27;
const KICKOFF_LINE = 0.5;
const LOCKED: ActKind[] = ['stumble', 'slide', 'dive', 'throw'];

export interface MatchOptions { human?: [boolean, boolean]; level?: Level; seed?: number; halfSeconds?: number; sheets?: [Sheet, Sheet]; referee?: RefKind; weather?: Plan }

export class Match {
  players: Player[] = [];
  ball = newBall();
  owner = -1;
  lastTouch: 0 | 1 = 0;
  lastKicker = -1;
  /** Who last kicked it on purpose, with the foot, while nobody has touched it since: his keeper may not use his hands. */
  private footed = -1;
  taken = 0; // tick the current carrier got the ball
  /** Where the carrier was when he last got anywhere, and how long ago. */
  private spot = { id: -1, x: 0, z: 0, t: 0 };
  /** 0 while the carrier is going somewhere, up to 1 when he just stands on the ball. */
  get dawdling() { return clamp((this.spot.t - DAWDLE.from) / (DAWDLE.full - DAWDLE.from), 0, 1); }
  /** Where and when the receiver of a forward pass meets the ball. */
  meeting: { x: number; z: number; at: number } | null = null;
  receiver = -1; // player a pass (or a self-flick) is meant for
  score: [number, number] = [0, 0];
  stats: [Stats, Stats] = [newStats(), newStats()];
  time = 0;
  half = 1;
  phase: Phase = 'play';
  phaseT = 0;
  piece: Piece | null = null;
  aim: Aim | null = null;
  /** The goalkeeper is in the hands of the person playing, from the moment the computer takes aim until the shot is over. */
  guard: { id: number; t: number; free: number } | null = null;
  private aimed = -99; // when the computer last took its time
  active: [number, number] = [-1, -1];
  events: GameEvent[] = [];
  shot: { team: 0 | 1; t: number; counted: boolean } | null = null;
  path: V3[] = []; // predicted ball positions every 0.1 s
  tick = 0;
  struck = 0; // tick of the last kick: opponents need a moment to read it
  human: [boolean, boolean];
  sheets: [Sheet, Sheet]; // what each team was dealt
  level: Level;
  rand: () => number;
  halfSeconds: number;
  birds: Birds;
  weather: Weather;
  referee: Referee;
  scorer = -1; private lastShot = { id: -1, tick: -1e9 };

  next: { kind: PieceKind; team: 0 | 1; x: number; z: number } | null = null;
  private soaked = false; // the ball was in a puddle a moment ago
  private again = [0, 0]; // a dash asked for a moment too early
  private prev: [Input, Input] = [noInput(), noInput()];
  private hold: [number, number] = [-1, -1];
  private passHold: [number, number] = [-1, -1];
  private buf: { kind: '' | 'shot' | 'pass' | 'lob'; t: number }[] = [{ kind: '', t: 0 }, { kind: '', t: 0 }];
  private switchCd: [number, number] = [0, 0];
  private poked: [number, number] = [-999, -999]; // tick of the last standing tackle asked for

  constructor(o: MatchOptions = {}) {
    this.human = o.human ?? [true, false];
    this.sheets = o.sheets ?? [even(), even()];
    this.level = o.level ?? LEVELS[1];
    this.rand = rng(o.seed ?? 1);
    this.birds = new Birds(o.seed ?? 1); this.weather = new Weather(o.seed ?? 1, o.weather);
    this.halfSeconds = o.halfSeconds ?? HALF_SECONDS;
    for (let i = 0; i < TEAM * 2; i++) {
      this.players.push({
        id: i, team: i < TEAM ? 0 : 1, gk: i % TEAM === 0, num: SHIRTS[i % TEAM], attr: shape(SQUAD[i % TEAM], this.sheets[i < TEAM ? 0 : 1]),
        x: 0, z: 0, y: 0, vy: 0, vx: 0, vz: 0, facing: 0, run: 0, trot: false, pace: 0, mark: -1, tired: 0, spent: 0,
        act: { kind: 'none', t: 0, dur: 0, contact: 0, x: 0, y: 0, z: 0 }, kick: null,
        noTouch: 0, touchCd: 0, skillCd: 0, dashCd: 0, loose: false, fooled: 0, touchT: 9,
        tx: 0, tz: 0, think: 0, wx: 0, wz: 0,
      });
    }
    this.referee = new Referee(o.seed ?? 1, this.players[6], o.referee);
    this.place('kickoff', 0, 0, 0);
  }

  emit(kind: GameEvent['kind'], e: Omit<GameEvent, 'kind'> = {}) { this.events.push({ kind, ...e }); }
  /** Slow motion while aiming; the main loop scales real time by this. */
  get timescale() { return this.aim ? AIM.timescale : this.guard ? this.level.flight : 1; }
  team(t: 0 | 1) { return this.players.slice(t * TEAM, (t + 1) * TEAM); }
  mates(p: Player) { return this.players.filter((q) => q.team === p.team && q !== p && !q.gk); }
  foes(p: Player) { return this.players.filter((q) => q.team !== p.team); }
  /** Who is on each job, so that near ties do not swap it back and forth every tick. */
  jobs = { chase: [-1, -1], cover: [-1, -1], ours: [false, false] };
  /** Close enough to goal to take aim, and not too close. */
  canAim(p: Player) { return this.goalDist(p, p.team) < AIM.range && PITCH.hx - p.x * dirOf(p.team) >= AIM.near; }
  isHuman(p: Player) { return this.human[p.team] && this.active[p.team] === p.id; }
  goalDist(p: { x: number; z: number }, team: 0 | 1) { return hyp(PITCH.hx * dirOf(team) - p.x, p.z); }
  busy(p: Player) { return p.act.kind !== 'none' && (LOCKED.includes(p.act.kind) || p.kick !== null || p.act.t < p.act.dur * 0.6); }

  /** The ground a pass would cross, for whoever plans it. */
  lane: Lane = (ax, az, bx, bz) => this.weather.lane(ax, az, bx, bz);

  /** New characteristics, even in the middle of play: they count from the next tick. */
  tune(sheets: [Sheet, Sheet]) {
    this.sheets = [{ ...sheets[0] }, { ...sheets[1] }];
    for (const p of this.players) p.attr = shape(SQUAD[p.id % TEAM], this.sheets[p.team]);
  }

  /** Points above or below the average team. */
  over(p: Player, k: keyof Sheet) { return over(this.sheets[p.team], k); }
  private rides(own: Player, p: Player) { return this.rand() < rideChance(own.attr, p.attr, this.sheets[own.team].attack, this.sheets[p.team].defence); }
  private bursts(own: Player, p: Player) { return this.rand() < burstChance(own.attr, p.attr, this.sheets[own.team].technique, this.sheets[p.team].defence); }

  /** Out of breath: two dashes in a row have to be paid for. */
  gasping(p: Player) { return p.spent > 0 && p.act.kind !== 'dash' && !p.loose; }

  setAct(p: Player, kind: ActKind, dur: number, contact = 0, x = 0, y = 0, z = 0) { p.act = { kind, t: 0, dur, contact, x, y, z }; }

  // ---------------------------------------------------------------- main step

  step(inputs: [Input | null, Input | null] = [null, null]) {
    const dt = DT;
    this.tick++;
    if (this.phase === 'end') return;
    this.runPhase(dt);
    if (this.weather.step((this.half - 1) * this.halfSeconds + Math.min(this.time, this.halfSeconds), this.halfSeconds * 2)) this.emit('weather', { text: this.weather.plan });
    if (this.tick % 10 === 0 || !this.path.length) this.predict();
    for (const p of this.players) { p.wx = 0; p.wz = 0; }
    this.pickActive(dt);
    const live = this.phase === 'play';
    const own = this.owner >= 0 && !this.piece ? this.players[this.owner] : null;
    if (!own || own.id !== this.spot.id || dist(own, this.spot) > DAWDLE.room) this.spot = { id: own ? own.id : -1, x: own?.x ?? 0, z: own?.z ?? 0, t: 0 };
    else this.spot.t += dt;
    if (live) runAI(this, dt);
    for (const t of [0, 1] as const) {
      const inp = inputs[t];
      if (this.human[t] && inp) {
        if (live) this.control(t, inp, dt);
        this.prev[t] = { ...inp };
      }
      this.buf[t].t -= dt;
      if (this.buf[t].t <= 0) this.buf[t].kind = '';
    }
    if (this.aim && this.owner !== this.aim.id && this.piece?.taker !== this.aim.id) this.aim = null; // robbed while taking aim
    if (this.aim?.plot) this.runPlot(this.players[this.aim.id], dt);
    if (this.guard) this.runGuardClock(dt);
    for (const p of this.players) if (this.gasping(p)) { p.wx *= DASH.slow; p.wz *= DASH.slow; }
    this.movePlayers(dt);
    this.runActs(dt);
    this.moveBall(dt);
    this.referee.step(this, dt);
    const empty = !this.birds.flock.length;
    const next = this.next?.kind ?? this.piece?.kind;
    this.birds.step(dt, live, this.ball.p, this.next, next === 'goalkick' || next === 'corner' || next === 'keeper', this.weather.sunny && this.weather.plan !== 'rain-ice');
    if (empty && this.birds.flock.length) this.emit('flock');
    if (live && !this.piece && this.owner < 0 && this.birds.strike(this.ball)) {
      this.emit('bird', { power: hyp(this.ball.v.x, this.ball.v.y, this.ball.v.z) });
      this.loosen();
    }
    if (live) { this.contacts(); this.rules(); }
  }

  /** The ball has come off something that is not a player: everybody has to read the new flight. */
  loosen() { this.footed = -1; this.shot = null; this.receiver = -1; this.meeting = null; this.struck = this.tick; this.predict(); }

  private runPhase(dt: number) {
    if (this.phase === 'play') {
      if (!this.aim || this.tick % 4 === 0) this.time += dt;
      if (this.owner >= 0) this.stats[this.players[this.owner].team].possession += dt;
      const hot = this.aim || this.shot || Math.abs(this.ball.p.x) > PITCH.hx - 18;
      if (this.time > this.halfSeconds + (hot ? 8 : 0)) {
        this.phase = 'half'; this.phaseT = 2.6;
        this.aim = null;
        this.emit('whistle', { power: 2 });
        this.emit(this.half === 1 ? 'half' : 'end');
      }
      return;
    }
    this.phaseT -= dt;
    if (this.phaseT > 0) return;
    if (this.phase === 'half') {
      if (this.half === 2) { this.phase = 'end'; return; }
      this.half = 2; this.time = 0;
      this.place('kickoff', 1, 0, 0);
    } else if (this.next) this.place(this.next.kind, this.next.team, this.next.x, this.next.z);
  }

  private predict() {
    this.path = []; this.meet = [];
    const b = cloneBall(this.ball);
    for (let i = 0; i <= 30; i++) {
      this.path.push({ ...b.p });
      for (let k = 0; k < 6; k++) stepBall(b, 1 / 60, this.weather.surface(b.p.x, b.p.z));
    }
  }

  private meet: ({ at: number; t: number; x: number; z: number } | undefined)[] = [];
  /** Earliest time at which p can meet the predicted ball, and where. Cached for a few ticks. */
  intercept(p: Player) {
    const c = this.meet[p.id];
    if (c && this.tick - c.at < 4) return c;
    return (this.meet[p.id] = { at: this.tick, ...this.computeIntercept(p, p.gk ? 7 : PLAYER.sprint * 0.93 * p.attr.speed) });
  }
  private computeIntercept(p: Player, speed: number): { t: number; x: number; z: number } {
    for (let i = 0; i < this.path.length; i++) {
      const q = this.path[i];
      if (q.y < 1.7 && dist(p, q) - 0.5 <= speed * i * 0.1) return { t: i * 0.1, x: q.x, z: q.z };
    }
    const l = this.path[this.path.length - 1];
    return { t: 3 + dist(p, l) / speed, x: l.x, z: l.z };
  }

  private pickActive(dt: number) {
    for (const t of [0, 1] as const) {
      if (!this.human[t]) { this.active[t] = -1; continue; }
      this.switchCd[t] -= dt;
      const set = (id: number) => { this.active[t] = id; };
      if (this.guard && this.players[this.guard.id].team === t) { set(this.guard.id); continue; }
      if (this.piece && this.piece.team === t) { set(this.piece.taker); continue; }
      if (this.owner >= 0 && this.players[this.owner].team === t) { set(this.owner); continue; }
      if (this.receiver >= 0 && this.players[this.receiver].team === t) { set(this.receiver); continue; }
      const cur = this.players[this.active[t]];
      let best = -1, bt = 1e9;
      for (const p of this.team(t)) {
        if (p.gk) continue;
        const c = p.act.kind === 'stumble' ? 9 : this.intercept(p).t;
        if (c < bt) { bt = c; best = p.id; }
      }
      if (!cur || cur.gk || cur.team !== t) set(best);
      else if (this.switchCd[t] <= 0 && best !== cur.id && this.intercept(cur).t > bt * 1.4 + 0.35) { set(best); this.switchCd[t] = 0.6; }
    }
  }

  // ---------------------------------------------------------------- human control

  private control(t: 0 | 1, inp: Input, dt: number) {
    const p = this.players[this.active[t]];
    if (!p) return;
    const was = this.prev[t];
    const press = (k: 'pass' | 'shoot' | 'lob' | 'skill' | 'sprint') => inp[k] && !was[k];
    let m = hyp(inp.mx, inp.mz);
    let mx = inp.mx, mz = inp.mz;
    if (m < 0.2) { m = mx = mz = 0; } else if (m > 1) { mx /= m; mz /= m; m = 1; }

    if (press('sprint')) this.again[t] = 0.3; else this.again[t] -= dt;
    const dash = this.again[t] > 0;

    // Tackle and pass share a key: mashing it to win the ball must not give it straight back.
    const mashing = this.owner === p.id && (this.tick - this.poked[t]) * DT < 0.3;
    if (press('pass') && !mashing) this.passHold[t] = 0;
    else if (this.passHold[t] >= 0 && inp.pass) this.passHold[t] += dt;

    if (this.guard?.id === p.id) { this.passHold[t] = this.hold[t] = -1; this.runGuard(p, press('shoot'), mx, mz); return; }
    if (this.aim) {
      this.passHold[t] = -1;
      if (this.aim.id === p.id) this.runAim(p, inp, mx, mz, dt);
      return;
    }
    const myPiece = this.piece?.team === t && this.piece.taker === p.id;

    if (this.owner === p.id || myPiece) {
      if (p.kick) return;
      if (myPiece) { if (m) p.facing = turnTo(p.facing, Math.atan2(mz, mx), 7 * dt); } else {
        const sp = PLAYER.sprint * 0.93; // the ball slows everybody down a little
        p.wx = mx * sp; p.wz = mz * sp;
        if (dash && this.startDash(p, m ? mx : Math.cos(p.facing), m ? mz : Math.sin(p.facing))) { this.again[t] = 0; return; }
        // A ball knocked ahead cannot be played until it is caught up with: remember the request.
        if (this.away(p)) {
          if (press('shoot')) this.buf[t] = { kind: 'shot', t: 0.9 };
          if (press('lob')) this.buf[t] = { kind: 'lob', t: 0.9 };
          if (this.passHold[t] >= 0 && (!inp.pass || this.passHold[t] >= LOB_HOLD)) {
            this.buf[t] = { kind: this.passHold[t] >= LOB_HOLD ? 'lob' : 'pass', t: 0.9 }; this.passHold[t] = -1;
          }
          return;
        }
        const next = this.buf[t].kind;
        if (next) {
          this.buf[t].kind = '';
          const ax = m ? mx : Math.cos(p.facing), az = m ? mz : Math.sin(p.facing);
          if (next === 'pass') this.startPass(p, ax, az);
          else if (next === 'lob') this.startLob(p, ax, az);
          else if (inp.shoot) { this.hold[t] = 0; return; } else this.quickShot(p, mx, mz);
          if (next !== 'shot' || p.kick) return;
        }
      }
      const dx = m ? mx : Math.cos(p.facing), dz = m ? mz : Math.sin(p.facing);
      const keeper = myPiece && this.piece!.kind === 'keeper';
      if (this.passHold[t] >= 0) {
        const long = this.passHold[t] >= LOB_HOLD;
        if (long || !inp.pass) {
          this.passHold[t] = -1;
          if (long) this.startLob(p, dx, dz); else this.startPass(p, dx, dz);
          return;
        }
      }
      if (press('lob')) { this.startLob(p, dx, dz); return; }
      if (keeper) return;
      if (press('shoot')) this.hold[t] = 0;
      if (this.hold[t] >= 0) {
        if (!inp.shoot) { this.hold[t] = -1; this.quickShot(p, mx, mz); return; }
        this.hold[t] += dt;
        if (this.hold[t] >= AIM.hold) {
          this.hold[t] = -1;
          if (this.canAim(p)) this.aim = { id: p.id, t: 0, y: 1, z: clamp(p.z * 0.25, -2, 2), blur: AIM.blurStart, curl: 0 };
          else this.quickShot(p, mx, mz);
          return;
        }
      }
      if (press('skill') && !myPiece) this.startSkill(p, mx, mz, m > 0);
      return;
    }

    this.hold[t] = -1;
    const mineComing = this.receiver === p.id || (this.owner < 0 && (this.lastTouch === t || this.ball.p.y > 1));
    const sp = PLAYER.sprint;
    if (this.receiver === p.id) {
      // Assisted run onto the ball: the stick bends the run rather than replacing it.
      this.receive(p);
      const a = m ? (this.meeting ? 0.1 : 0.25) : 0;
      p.wx = lerp(p.wx, mx * sp, a); p.wz = lerp(p.wz, mz * sp, a);
    } else {
      p.wx = mx * sp; p.wz = mz * sp;
      if (m) this.stepAcross(p, sp);
    }

    if (dash && !this.piece) {
      // Onto a pass meant for him he bursts towards the ball, otherwise wherever he is pointed.
      const w = hyp(p.wx, p.wz), own = this.receiver === p.id && w > 0.5;
      if (this.startDash(p, own ? p.wx / w : m ? mx : Math.cos(p.facing), own ? p.wz / w : m ? mz : Math.sin(p.facing))) this.again[t] = 0;
    }

    if (!inp.pass) this.passHold[t] = -1;
    if (mineComing) {
      if (press('shoot')) this.buf[t] = { kind: 'shot', t: 1 };
      if (press('pass')) this.buf[t] = { kind: 'pass', t: 0.7 };
      if (press('lob') || (this.buf[t].kind === 'pass' && this.passHold[t] >= LOB_HOLD)) this.buf[t] = { kind: 'lob', t: 0.7 };
    } else if ((!this.busy(p) || p.act.kind === 'slide') && !this.piece) {
      if (press('skill')) { // even from the floor: a slide on ice can take seconds
        const o = this.team(t).filter((q) => !q.gk && q !== p).sort((a, b) => dist(a, this.ball.p) - dist(b, this.ball.p))[0];
        this.active[t] = o.id; this.switchCd[t] = 1.2;
      } else if (this.busy(p)) return;
      else if (press('shoot')) this.startTackle(p, 'slide', m ? Math.atan2(mz, mx) : p.facing);
      else if (press('pass') || press('lob')) {
        this.passHold[t] = -1; this.poked[t] = this.tick;
        this.startTackle(p, 'poke', this.bearing(p, this.ball.p));
      }
    }
  }

  private runAim(p: Player, inp: Input, mx: number, mz: number, dt: number) {
    const a = this.aim!, d = dirOf(p.team);
    const real = dt / AIM.timescale;
    a.t += real;
    // The camera now looks at the goal: screen right is +z when attacking +x.
    a.z = clamp(a.z + mx * d * 6 * real, -AIM.side, AIM.side);
    a.y = clamp(a.y - mz * 3.4 * real, 0.15, AIM.top);
    a.blur = lerp(AIM.blurStart, AIM.blurEnd, smooth(a.t / 1.15)) * clamp(this.goalDist(p, p.team) / 15, 0.6, 1.5);
    a.curl = clamp(a.curl + ((inp.lob ? 1 : 0) - (inp.pass ? 1 : 0)) * 4 * real, -1, 1);
    p.wx = d * 2.2; p.wz = 0;
    if (!inp.shoot || a.t >= AIM.max) this.release(p);
  }

  private release(p: Player) {
    const a = this.aim!, d = dirOf(p.team);
    p.kick = { kind: 'shot', dx: d, dz: 0, target: v3(d * PITCH.hx, a.y, a.z), blur: a.blur, speed: 25 + 4 * smooth(a.t / 0.9), curl: a.curl, aimed: true };
    this.setAct(p, 'shot', 0.5, 0.1);
    this.aim = null;
  }

  /** The computer takes aim: it bluffs for a while, then goes for its corner. */
  takeAim(p: Player): boolean {
    const now = (this.half - 1) * this.halfSeconds + this.time, foe = (1 - p.team) as 0 | 1;
    if (!this.human[foe] || this.human[p.team] || !this.canAim(p) || now - this.aimed < DUEL.rest || this.foes(p).some((q) => dist(p, q) < DUEL.room) || this.rand() > DUEL.chance) return false;
    this.aimed = now;
    const gk = this.players[foe * TEAM], side = (Math.sign(gk.z) || 1) * (this.rand() < 0.65 ? -1 : 1);
    const plot = { z: side * (1.7 + this.rand() * 1.3), y: 0.3 + this.rand() * 1.7, curl: (this.rand() - 0.5) * 1.6, at: lerp(DUEL.time[0], DUEL.time[1], this.rand()), bluff: (this.rand() - 0.5) * 5 };
    this.aim = { id: p.id, t: 0, y: 1, z: 0, blur: AIM.blurStart, curl: 0, plot };
    this.guard = { id: gk.id, t: 0, free: 0 };
    return true;
  }

  private runPlot(p: Player, dt: number) {
    const a = this.aim!, q = a.plot!, gk = this.players[(1 - p.team) * TEAM], real = dt / AIM.timescale;
    a.t += real;
    // A keeper who goes too soon is sent the wrong way.
    if (gk.act.kind === 'dive' && Math.sign(q.z) === gk.act.x) q.z = -q.z;
    const set = a.t > q.at * DUEL.commit, z = set ? q.z : q.bluff, y = set ? q.y : 1;
    a.z += clamp(z - a.z, -6 * real, 6 * real); a.y += clamp(y - a.y, -3.4 * real, 3.4 * real);
    a.curl = q.curl * smooth(a.t / q.at);
    a.blur = Math.max(lerp(AIM.blurStart, AIM.blurEnd, smooth(a.t / 1.15)) * clamp(this.goalDist(p, p.team) / 15, 0.6, 1.5), this.level.blur * DUEL.blur);
    p.wx = dirOf(p.team) * 2.2; p.wz = 0;
    if (a.t >= q.at) this.release(p);
  }

  private runGuardClock(dt: number) {
    const g = this.guard!;
    if (this.aim) { g.t += dt / AIM.timescale; return; }
    g.free += dt;
    if (this.phase !== 'play' || this.piece || g.free > 2 || (g.free > 0.25 && (!this.shot || this.owner >= 0))) this.guard = null;
  }

  /** Side-steps with the stick, one button to dive. The camera is behind the shooter: right on screen is his right. */
  private runGuard(p: Player, dive: boolean, mx: number, mz: number) {
    if (this.busy(p)) return;
    const right = -dirOf(p.team), b = this.ball;
    const way = mx * right;
    p.wx = 0; p.wz = way * DUEL.walk;
    if (Math.abs(p.z + p.wz * 0.1) > DUEL.wide && p.z * way > 0) p.wz = 0;
    if (!dive || this.guard!.t < DUEL.grace) return;
    let side = Math.abs(way) > 0.3 ? Math.sign(way) : 0, travel = side ? DUEL.early : 0, reach = side ? 0.9 : 0.3, y = mz < -0.3 ? 1.9 : mz > 0.3 ? 0.4 : 1.1;
    if (this.shot && this.owner < 0) {
      // With the ball on its way he picks the side and the moment; how high and how far is up to the goalkeeper.
      const c = cloneBall(b);
      for (let t = 0; t < 1.6 && (c.p.x - p.x) * right < 0; t += DT) stepBall(c, DT, this.weather.surface(c.p.x, c.p.z));
      const dz = c.p.z - p.z;
      if (!side && Math.abs(dz) < 1) side = Math.sign(dz) || 1;
      if (side === Math.sign(dz)) { reach = Math.min(0.9, Math.abs(dz)); travel = clamp((Math.abs(dz) - 0.9) / (DIVE_SPEED * (1 + WORTH.dive * this.over(p, 'defence'))), 0, 0.6); }
      y = clamp(c.p.y, 0.2, 2.55);
    }
    this.setAct(p, 'dive', Math.max(0.75, travel + 0.6), travel, side || 1, y, reach);
  }

  /**
   * Interception assist: when the player is already running at a spot the ball is about to cross,
   * bend the run by the last metre so that he meets it.
   */
  private stepAcross(p: Player, sp: number) {
    if (this.owner >= 0 || this.lastTouch === p.team || this.shot) return;
    let best = 1.5, bx = 0, bz = 0;
    for (let i = 0; i <= 7 && i < this.path.length; i++) {
      const q = this.path[i], T = i * 0.1;
      if (q.y > 1.6) continue;
      const ex = q.x - p.x - p.wx * T, ez = q.z - p.z - p.wz * T, miss = hyp(ex, ez) + T * 0.4;
      if (miss < best) { best = miss; bx = ex / Math.max(T, 0.15); bz = ez / Math.max(T, 0.15); }
    }
    if (best >= 1.5) return;
    const wx = p.wx + bx, wz = p.wz + bz, c = Math.min(1, Math.max(sp, PLAYER.jog * 1.1) / (hyp(wx, wz) || 1));
    p.wx = wx * c; p.wz = wz * c;
  }

  /** Plan of a ground pass to `mate`, for the AI and for the on-pitch preview. */
  plan(p: Player, mate: Player): PassPlan { return planPass(this.players, this.piece ? this.piece : this.ball.p, mate, undefined, this.lane); }

  /** Desired velocity for whoever a pass is meant for. A forward pass is met in stride. */
  receive(p: Player) {
    const b = this.ball, meet = this.meeting;
    if (meet) {
      const left = (meet.at - this.tick) * DT, D = hyp(meet.x - p.x, meet.z - p.z);
      const u = runDir(p), near = dist(p, b.p);
      if (left > 0.12 && D > 0.5 && near > 1.6) {
        // Pace the run so as to arrive with the ball, not before it.
        // Early, he times it: a couple of easy strides, then he goes at full tilt.
        const need = D / Math.max(left, 0.1), s = need < 5.5 ? Math.min(2, need) : Math.min(need * 1.05, PLAYER.sprint);
        p.wx = ((meet.x - p.x) / D) * s; p.wz = ((meet.z - p.z) / D) * s;
        return;
      }
      if (left > -0.7) {
        // Last strides: run with the ball while closing on it, and never against the run.
        const ox = b.p.x - p.x, oz = b.p.z - p.z;
        let wx = b.v.x * 0.75 + ox * 6, wz = b.v.z * 0.75 + oz * 6;
        const back = Math.min(wx * u.x + wz * u.z - 5, 0);
        wx -= back * u.x; wz -= back * u.z;
        const c = Math.min(1, PLAYER.sprint / (hyp(wx, wz) || 1));
        p.wx = wx * c; p.wz = wz * c;
        return;
      }
      this.meeting = null;
    }
    const i = this.intercept(p), dx = i.x - p.x, dz = i.z - p.z, l = hyp(dx, dz) || 1, s = clamp(l / 0.8, 0, 1) * PLAYER.sprint;
    p.wx = (dx / l) * s; p.wz = (dz / l) * s;
  }

  bearing(p: Player, q: { x: number; z: number }) { return Math.atan2(q.z - p.z, q.x - p.x); }

  // ---------------------------------------------------------------- actions

  quickShot(p: Player, mx: number, mz: number, blur = 1) {
    const d = dirOf(p.team), D = this.goalDist(p, p.team);
    // Stick up/down picks the post as seen on the broadcast camera.
    const z = clamp(mz * 3.1 + (Math.abs(mz) < 0.2 ? -Math.sign(p.z || 1) * 1.2 : 0), -3.1, 3.1);
    this.startShot(p, v3(d * PITCH.hx, 0.5 + this.rand() * 1.2 + (mx * d < -0.5 ? 0.6 : 0), z), blur * clamp(D / 16, 0.5, 2), 24 + this.rand() * 3, 0, 0.09);
  }

  startShot(p: Player, target: V3, blur: number, speed: number, curl: number, windup: number) {
    p.kick = { kind: 'shot', dx: dirOf(p.team), dz: 0, target, blur, speed, curl };
    this.setAct(p, 'shot', windup + 0.4, windup);
  }

  pickMate(p: Player, dx: number, dz: number, long = false): Player | null {
    // Only team-mates genuinely in the chosen direction count; among those, prefer whoever is
    // well aligned, at a sensible distance and able to get to the ball first.
    let best: Player | null = null, bs = 1e9;
    const dir = Math.atan2(dz, dx), cone = long ? 0.7 : 0.62, near = long ? 11 : 2.5, far = long ? 48 : 34;
    for (const q of this.players) {
      if (q.team !== p.team || q === p) continue;
      const lead = { x: q.x + q.vx * 0.4, z: q.z + q.vz * 0.4 }, D = dist(p, lead);
      // Either where he is or where he is heading may match what the player is pointing at.
      const ang = Math.min(Math.abs(wrap(this.bearing(p, lead) - dir)), Math.abs(wrap(this.bearing(p, q) - dir)));
      if (ang > cone || D < near || D > far) continue;
      let s = ang * 1.5 + Math.abs(D - (long ? 24 : 12)) * 0.022 + (q.gk ? 0.8 : 0);
      // Somebody of ours standing on the way is the one being pointed at.
      if (!long) for (const o of this.players) {
        if (o.team !== p.team || o === p || o === q) continue;
        const g = segDist(o, p, lead);
        if (g.t > 0.15 && g.t < 0.85 && g.d < 1.1) { s += 0.35; break; }
      }
      // A pass that would be cut out loses to one that arrives, unless clearly pointed at.
      if (!long) s += clamp(0.35 - this.plan(p, q).safe, 0, 0.8) * 0.9;
      if (s < bs) { bs = s; best = q; }
    }
    return best;
  }

  /** Who a pass played right now would go to: shown on the pitch before the button is pressed. */
  passTarget(t: 0 | 1): Player | null {
    const p = this.players[this.active[t]];
    if (!p || this.aim || (this.owner !== p.id && this.piece?.taker !== p.id)) return null;
    const { mx, mz } = this.prev[t], m = hyp(mx, mz) > 0.2;
    return this.pickMate(p, m ? mx : Math.cos(p.facing), m ? mz : Math.sin(p.facing));
  }

  startPass(p: Player, dx: number, dz: number, mate = this.pickMate(p, dx, dz)?.id) {
    p.kick = { kind: 'pass', dx, dz, blur: 0, speed: 0, curl: 0, mate };
    const thrown = this.piece?.kind === 'keeper';
    this.setAct(p, thrown ? 'throw' : 'pass', 0.32, thrown ? 0.16 : 0.06);
  }

  startLob(p: Player, dx: number, dz: number, mate?: number) {
    if (mate === undefined) mate = this.pickMate(p, dx, dz, true)?.id;
    p.kick = { kind: 'lob', dx, dz, blur: 0, speed: 0, curl: 0, mate };
    const thrown = this.piece?.kind === 'keeper';
    this.setAct(p, thrown ? 'throw' : 'lob', 0.4, thrown ? 0.2 : 0.09);
  }

  startTackle(p: Player, kind: 'slide' | 'poke', ang: number) {
    p.facing = ang;
    this.setAct(p, kind, kind === 'slide' ? SLIDE.time : 0.42, 0, Math.cos(ang), 0, Math.sin(ang));
    if (kind === 'slide') this.emit('slide', { id: p.id, text: this.weather.surface(p.x, p.z).kind });
  }

  /** Dribbling moves. The stick is read relative to the run, not to the screen. */
  /** A burst of a few strides. With the ball it is a tiny pass to oneself, there for anyone to cut out. */
  startDash(p: Player, dx: number, dz: number): boolean {
    const own = this.owner === p.id, b = this.ball, l = hyp(dx, dz) || 1;
    const again = p.act.kind === 'dash' && p.act.t >= p.act.contact; // one dash straight into the next
    if (p.dashCd > 0 || p.spent > 0 || p.fooled > 0 || (this.busy(p) && !again) || (own && (dist(p, b.p) > 1.25 || b.p.y > 0.6))) return false;
    dx /= l; dz /= l;
    const time = DASH.time * p.attr.burst;
    this.setAct(p, 'dash', time + DASH.recover, time, dx, 0, dz);
    p.dashCd = time;
    if (p.tired > 0) { p.spent = time + DASH.spent / p.attr.wind; p.tired = 0; this.emit('spent', { id: p.id, team: p.team }); }
    else p.tired = time + DASH.tired / p.attr.wind;
    this.emit('dash', { id: p.id, team: p.team });
    p.facing = p.run = Math.atan2(dz, dx);
    if (own) {
      // Aim the touch so that the ball ends up on the line of the run, whichever side it was on.
      const ox = p.x - b.p.x, oz = p.z - b.p.z, side = clamp((ox * -dz + oz * dx) * 2.2, -2, 2), v = DASH.ball * p.attr.speed;
      b.v = v3(dx * v - dz * side, 0, dz * v + dx * side); b.w = v3();
      p.touchT = 0; p.touchCd = time; this.lastTouch = p.team; p.loose = true;
      this.emit('touch', { power: 7 });
    }
    return true;
  }
  /** Seconds in hand over the opponents if the carrier knocked the ball on in this direction. */
  margin(p: Player, dx: number, dz: number) {
    const b = this.ball.p;
    return margin(this.players, b, { x: b.x + dx * 6, z: b.z + dz * 6 }, 0.65, p.team, true);
  }
  /** False during the moment of peace the human gets after receiving the ball. */
  settled(own: Player) { return !this.human[own.team] || (this.tick - this.taken) * DT > this.level.grace; }
  /** The carrier has knocked the ball on and is still running after it. */
  away(p: Player) { return p.loose && this.owner === p.id; }

  startSkill(p: Player, mx: number, mz: number, moving: boolean): boolean {
    const b = this.ball;
    if (p.skillCd > 0 || this.busy(p) || dist(p, b.p) > 1.3 || b.p.y > 0.6) return false;
    const rx = Math.cos(p.run), rz = Math.sin(p.run);
    p.skillCd = 0.75;
    this.stats[p.team].skills++;
    this.emit('skill', { id: p.id, team: p.team });
    if (!moving) {
      this.setAct(p, 'stepover', 0.36);
      b.v = v3(rx * 2.8, 0, rz * 2.8); b.w = rollingSpin(b.v);
      this.foolFoes(p, rx, rz, 3.4, 0.85, 1.1, true);
      return true;
    }
    const rel = wrap(Math.atan2(mz, mx) - p.run);
    if (Math.abs(rel) < 0.7) {
      // Heel flick: see runActs for the two-footed pick up and the launch.
      p.facing = Math.atan2(mz, mx);
      this.setAct(p, 'heelflick', 0.62, 0.3, Math.cos(p.facing), 0, Math.sin(p.facing));
      p.act.y = 0; p.skillCd = 1.6;
      this.foolFoes(p, p.act.x, p.act.z, 6, 0.95, 0.95);
    } else if (Math.abs(rel) > 2.35) {
      this.setAct(p, 'dragback', 0.36, 0.1, -rx, 0, -rz);
      this.foolFoes(p, rx, rz, 3.2, 0.6, 0.9);
    } else {
      const s = Math.sign(rel);
      const lx = -rz * s, lz = rx * s; // perpendicular to the run
      const cx = lx * 0.88 + rx * 0.48, cz = lz * 0.88 + rz * 0.48;
      this.setAct(p, 'cut', 0.3, 0, cx, s, cz);
      b.v = v3(cx * 8.6, 0, cz * 8.6); b.w = v3();
      p.touchT = 0; p.touchCd = 0.16;
      this.foolFoes(p, rx, rz, 3.1, 0.65, 1);
      this.emit('touch', { power: 5 });
    }
    return true;
  }

  /** Defenders already closing in from the front commit the wrong way; distant ones are not fooled. */
  private foolFoes(p: Player, rx: number, rz: number, range: number, time: number, chance: number, plant = false) {
    for (const q of this.foes(p)) {
      if (q.gk && this.rand() > 0.35) continue;
      const D = dist(p, q);
      if (D > range || D < 0.5 || this.isHuman(q)) continue;
      const front = ((q.x - p.x) * rx + (q.z - p.z) * rz) / D;
      if (front < 0.1) continue;
      const bite = this.human[p.team] ? this.level.bite : 0.7;
      if (this.rand() < chance * bite * (1 + WORTH.feint * (this.over(p, 'technique') - this.over(q, 'defence')))) {
        q.fooled = time;
        if (plant) { const s = this.rand() < 0.5 ? 2 : -2; q.vx = -rz * s; q.vz = rx * s; } // shifts his weight to one side
        this.emit('fooled', { id: q.id });
      }
    }
  }

  private strike(p: Player) {
    const k = p.kick!, b = this.ball;
    p.kick = null;
    const inPiece = this.piece?.taker === p.id;
    if (!inPiece && (dist(p, b.p) > 1.35 || b.p.y > 2.7 || (this.owner >= 0 && this.owner !== p.id))) return;
    if (this.piece?.kind === 'keeper') b.p.y = k.kind === 'pass' ? 0.6 : 1.5;
    const st = this.stats[p.team];
    const wasPiece = this.piece?.kind;
    this.piece = null;
    this.owner = -1;
    this.receiver = -1; this.meeting = null;
    this.lastTouch = p.team;
    this.lastKicker = p.id;
    this.footed = p.act.kind === 'header' || wasPiece === 'keeper' ? -1 : p.id;
    this.shot = null;
    p.noTouch = 0.4; p.touchT = 0;
    this.struck = this.tick;
    const from = { ...b.p };
    const mate = k.mate !== undefined ? this.players[k.mate] : null;

    if (k.kind === 'shot') {
      const tgt = k.target!;
      const a = this.rand() * Math.PI * 2, r = (Math.sqrt(this.rand()) * k.blur) / p.attr.shot;
      const goal = v3(tgt.x, Math.max(0.16, tgt.y + Math.sin(a) * r * 0.8), tgt.z + Math.cos(a) * r);
      const head = p.act.kind === 'header';
      const d = dirOf(p.team);
      const w = v3(0, -k.curl * 58, d * (head ? 0 : 12));
      const sp = (head ? Math.min(k.speed, 17) : k.speed) * (0.8 + 0.2 * p.attr.shot);
      b.v = solveShot(from, goal, sp, w); b.w = w;
      this.shot = { team: p.team, t: 0, counted: false };
      st.shots++;
      if (head) st.headers++;
      if (p.act.kind === 'volley') st.volleys++;
      this.lastShot = { id: p.id, tick: this.tick };
      this.emit('shot', { id: p.id, team: p.team, power: k.aimed ? 1 : 0 });
      this.emit('kick', { power: sp });
      return;
    }
    if (k.kind === 'lob') {
      const chip = !mate || (this.goalDist(p, p.team) < 20 && k.dx * dirOf(p.team) > 0.75 && this.human[p.team] && !wasPiece && Math.abs(p.z) < 8);
      let tx: number, tz: number;
      const clear = chip && this.goalDist(p, p.team) > 28;
      if (clear) { tx = p.x + k.dx * 24; tz = p.z + k.dz * 24; }
      else if (chip) { tx = dirOf(p.team) * (PITCH.hx + 0.6); tz = clamp(p.z * 0.3 + k.dz * 2.5, -2.6, 2.6); }
      else {
        // In the box the ball is hung up for him; elsewhere it comes down in the space he can get to first.
        const box = this.goalDist(mate!, p.team) < 17;
        const plan = box ? planPass(this.players, from, mate!, () => 0.45, this.lane) : planLob(this.players, from, mate!, flightTime);
        tx = plan.x; tz = plan.z;
        if (!box) { const l = hyp(tx - from.x, tz - from.z) || 1; tx += ((tx - from.x) / l) * LOB.drop; tz += ((tz - from.z) / l) * LOB.drop; }
        this.receiver = mate!.id;
        if (Math.abs(p.z) > 12 && this.goalDist(mate!, p.team) < 16) st.crosses++;
      }
      tx = clamp(tx, -PITCH.hx - 1, PITCH.hx + 1); tz = clamp(tz, -PITCH.hz + 1, PITCH.hz - 1);
      if (p.act.kind === 'header') { // a headed clearance only carries so far
        const l = hyp(tx - from.x, tz - from.z) || 1, c = Math.min(1, 15 / l);
        tx = from.x + (tx - from.x) * c; tz = from.z + (tz - from.z) * c; this.receiver = -1;
      }
      const L = hyp(tx - from.x, tz - from.z) || 1, nx = (tx - from.x) / L, nz = (tz - from.z) / L;
      const w = v3(-nz * 28, 0, nx * 28);
      b.v = solveLob(from, { x: tx, z: tz }, chip ? 0.72 : 0.62, w); b.w = w;
      if (chip && !clear) { this.shot = { team: p.team, t: 0, counted: false }; st.shots++; } else if (!clear) st.passes++;
      this.emit('kick', { power: hyp(b.v.x, b.v.y, b.v.z) });
      return;
    }
    let nx = k.dx, nz = k.dz, L = 11, extra = 0, roll = this.lane(from.x, from.z, from.x + k.dx * 11, from.z + k.dz * 11).roll;
    const head = p.act.kind === 'header';
    if (mate) {
      const plan = planPass(this.players, from, mate, undefined, this.lane);
      extra = plan.extra; roll = plan.roll;
      const tx = plan.x, tz = plan.z;
      if (plan.run && !head) this.meeting = { x: tx, z: tz, at: this.tick + plan.time / DT };
      L = hyp(tx - from.x, tz - from.z) || 1;
      nx = (tx - from.x) / L; nz = (tz - from.z) / L;
      this.receiver = mate.id;
    } else {
      // Nobody that way: play it into space, for whoever is closest to where it goes.
      const l = hyp(nx, nz) || 1; nx /= l; nz /= l;
      const spot = { x: from.x + nx * L, z: from.z + nz * L };
      this.receiver = this.mates(p).sort((q, r) => dist(q, spot) - dist(r, spot))[0].id;
    }
    const stray = (this.human[(1 - p.team) as 0 | 1] && !this.human[p.team] ? this.level.stray : 0) + WORTH.stray * Math.max(0, -this.over(p, 'teamwork'));
    if (stray) {
      const e = (this.rand() + this.rand() - 1) * 1.6 * stray, c = Math.cos(e), s = Math.sin(e);
      [nx, nz] = [nx * c - nz * s, nx * s + nz * c];
    }
    if (head) {
      // Nod it down to a team-mate's feet.
      const T = 0.2 + Math.sqrt((2 * Math.max(from.y - 0.2, 0.3)) / BALL.g) * 1.1, sp = Math.min(L / T, 13);
      b.v = v3(nx * sp, 1.2, nz * sp); b.w = v3();
      this.emit('kick', { power: 6 });
    } else {
      const sp = passSpeed(L, extra, roll);
      b.v = v3(nx * sp, 0, nz * sp); b.w = rollingSpin(b.v);
      this.emit('kick', { power: sp * 0.7 });
    }
    st.passes++;
  }

  // ---------------------------------------------------------------- movement

  private movePlayers(dt: number) {
    const b = this.ball;
    const from = this.piece ? this.players.map((p) => ({ x: p.x, z: p.z })) : null;
    for (const p of this.players) {
      const a = p.act;
      const cpu = this.human[(1 - p.team) as 0 | 1] && !this.human[p.team];
      const k = (cpu ? this.level.speed : 1) * p.attr.speed;
      let wx = p.wx * k, wz = p.wz * k, acc = PLAYER.accel;
      const own = this.owner === p.id;
      if (own) {
        // The ball is a free body: the carrier runs after it, bending the run to stay in touch.
        const rx = b.p.x - p.x, rz = b.p.z - p.z, d = hyp(rx, rz);
        const carry = 0.96 + WORTH.carry * this.over(p, 'technique'), w = hyp(wx, wz) * carry, chase = p.loose;
        if (chase || d > PLAYER.foot * 0.85) {
          // Whatever the stick says, a ball out of reach is fetched first, faster than it is rolling.
          const s = Math.min(Math.max(w, chase ? 8.8 * p.attr.speed : hyp(b.v.x, b.v.z) + 1.8), 8.8 * p.attr.speed);
          const m = chase || rx * wx + rz * wz < 0 ? 1 : clamp((d - PLAYER.foot * 0.85) / 0.14, 0, 1) * 0.5 + 0.5;
          wx = lerp(wx, (rx / d) * s, m); wz = lerp(wz, (rz / d) * s, m);
        } else { wx *= carry; wz *= carry; }
      }
      if (this.phase !== 'play') { wx = wz = 0; acc = 7; }
      if (p.fooled > 0) { p.fooled -= dt; wx = p.vx * 0.85; wz = p.vz * 0.85; acc = 12; }
      switch (a.kind) {
        case 'dash':
          if (a.t < a.contact) { const s = DASH.speed * p.attr.speed * (1 - 0.22 * (a.t / a.contact)); wx = a.x * s; wz = a.z * s; acc = 110; }
          else acc = own ? 30 : 11; // pay for it: slow to stop, slow to turn
          break;
        case 'slide': { const s = SLIDE.speed * Math.max(0, 1 - a.t / SLIDE.stop); wx = a.x * s; wz = a.z * s; acc = 200; break; }
        case 'poke': { const s = a.t < 0.17 ? 8 : 1.5; wx = a.x * s; wz = a.z * s; acc = 90; break; }
        case 'stumble': wx = wz = 0; acc = 9; break;
        case 'roll': { const s = rollSpeed(a.t); wx = a.x * s; wz = a.z * s; acc = 200; break; }
        case 'dive': { const go = a.t < a.contact ? DIVE_SPEED * (1 + WORTH.dive * this.over(p, 'defence')) : 0; wx = 0; wz = a.x * go; acc = a.t < a.contact ? 200 : 30; break; }
        case 'cut': if (a.t < 0.2) { wx = a.x * 7.6; wz = a.z * 7.6; acc = 95; } break;
        case 'dragback': if (a.t < 0.12) { wx = wz = 0; acc = 70; } else if (a.t < 0.3) { wx = a.x * 5.5; wz = a.z * 5.5; acc = 60; } break;
        case 'stepover': wx = Math.cos(p.run) * 2.6; wz = Math.sin(p.run) * 2.6; break;
        case 'heelflick': { const s = Math.max(5.6, Math.min(7.4, hyp(p.vx, p.vz))); wx = a.x * s; wz = a.z * s; break; }
        case 'shot': case 'lob': case 'pass': wx = p.vx * 0.7; wz = p.vz * 0.7; acc = 16; break;
        case 'throw': case 'hold': wx = wz = 0; break;
      }
      const dx = wx - p.vx, dz = wz - p.vz, dl = hyp(dx, dz), lim = acc * dt;
      const f = dl > lim ? lim / dl : 1;
      p.vx += dx * f; p.vz += dz * f;
      p.x += p.vx * dt; p.z += p.vz * dt;
      p.x = clamp(p.x, -PITCH.hx - 2, PITCH.hx + 2); p.z = clamp(p.z, -PITCH.hz - 2.5, PITCH.hz + 2.5);
      if (p.y > 0 || p.vy > 0) { p.vy -= BALL.g * dt; p.y += p.vy * dt; if (p.y <= 0) { p.y = 0; p.vy = 0; } }

      const sp = hyp(p.vx, p.vz);
      const kicking = p.kick && p.kick.target ? Math.atan2(p.kick.target.z - p.z, p.kick.target.x - p.x)
        : p.kick ? Math.atan2(p.kick.dz, p.kick.dx) : null;
      const aiming = this.aim?.id === p.id;
      let want = p.facing, turn = PLAYER.turn;
      // Waiting players watch the ball and shuffle; they turn their back on it only for a real run.
      const idle = !own && this.receiver !== p.id && !this.isHuman(p) && !p.gk && a.kind === 'none';
      p.pace = clamp(p.pace + (sp > 3.6 ? dt : -dt), 0, 0.45);
      if (p.pace >= 0.45) p.trot = true; else if (p.pace <= 0) p.trot = false;
      if (kicking !== null) want = kicking;
      else if (aiming) want = dirOf(p.team) > 0 ? 0 : Math.PI;
      else if (p.gk && a.kind !== 'throw' && !(own && !this.piece)) want = own || this.piece?.taker === p.id ? p.facing : this.bearing(p, b.p);
      else if (idle) { want = p.trot ? Math.atan2(p.vz, p.vx) : this.bearing(p, b.p); turn = 6; }
      else if (sp > 0.8 && a.kind !== 'dragback') want = Math.atan2(p.vz, p.vx);
      else if (a.kind === 'dragback') want = Math.atan2(a.z, a.x);
      else if (this.piece?.taker !== p.id) want = this.bearing(p, b.p);
      if (a.kind === 'roll') p.facing = turnTo(p.facing, rollFacing(a.x, a.z), 16 * dt);
      else if (!['slide', 'poke', 'stumble', 'dive'].includes(a.kind)) p.facing = turnTo(p.facing, want, turn * dt);
      p.run = turnTo(p.run, p.facing, 5 * dt);
      p.noTouch -= dt; p.touchCd -= dt; p.skillCd -= dt; p.dashCd -= dt; p.tired -= dt; p.spent -= dt; p.touchT += dt;
    }
    // Bodies push each other apart.
    const n = this.players.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const p = this.players[i], q = this.players[j];
      const dx = q.x - p.x, dz = q.z - p.z, min = PLAYER.r * 2;
      if (dx > min || dx < -min || dz > min || dz < -min) continue;
      const d = hyp(dx, dz);
      if (d < min && d > 1e-4) {
        // A beaten defender gives way instead of acting as a wall.
        const o = (min - d) / d, a = p.fooled > 0 ? 0.9 : q.fooled > 0 ? 0.1 : clamp(0.5 + (q.attr.hold - p.attr.hold) * 0.6, 0.2, 0.8);
        p.x -= dx * o * a; p.z -= dz * o * a; q.x += dx * o * (1 - a); q.z += dz * o * (1 - a);
      }
    }
    // Until the kick-off is taken everybody stays in his own half, opponents out of the circle too.
    if (this.piece?.kind === 'kickoff') for (const q of this.players) {
      if (q.id === this.piece.taker) continue;
      const d = dirOf(q.team);
      if (q.x * d > -KICKOFF_LINE) { q.x = -KICKOFF_LINE * d; if (q.vx * d > 0) q.vx = 0; }
      const r = hyp(q.x, q.z);
      if (q.team !== this.piece.team && r < CIRCLE + 0.3 && r > 0.01) {
        const k = (CIRCLE + 0.3) / r; q.x *= k; q.z *= k;
      }
    }
    // Opponents respect the distance on restarts.
    if (this.piece) for (const q of this.players) {
      if (q.team === this.piece.team || q.gk) continue;
      const d = dist(q, this.piece), r = this.piece.kind === 'keeper' ? 6 : 4.5;
      if (d < r && d > 0.01) { q.x += ((q.x - this.piece.x) / d) * 7 * dt; q.z += ((q.z - this.piece.z) / d) * 7 * dt; }
    }
    // Whoever is held back by these limits is standing, not running on the spot.
    if (from) for (const p of this.players) {
      const o = from[p.id], rx = (p.x - o.x) / dt, rz = (p.z - o.z) / dt;
      if (hyp(rx, rz) < hyp(p.vx, p.vz) - 0.05) { p.vx = rx; p.vz = rz; }
    }
  }

  /** Pace of the clock for someone sliding on slippery ground. Past the edge of the pitch everything stops as usual. */
  private glide(p: Player) {
    const a = p.act, on = a.kind === 'slide' && a.t >= SLIDE.down && a.t < SLIDE.reach && Math.abs(p.x) < PITCH.hx + 1 && Math.abs(p.z) < PITCH.hz + 1 && SLIDE.clock[this.weather.surface(p.x, p.z).kind];
    return on || 1;
  }

  private runActs(dt: number) {
    const b = this.ball;
    for (const p of this.players) {
      const a = p.act;
      if (a.kind === 'none') continue;
      const t0 = a.t;
      a.t += dt * this.glide(p);
      if (p.kick && a.t >= a.contact) {
        // Never swing at thin air: wait the instant it takes for the ball to be in reach.
        if (this.owner === p.id && !this.piece && dist(p, b.p) > 1.25) { a.t = t0; continue; }
        this.strike(p);
      }
      if (a.kind === 'heelflick' && t0 < a.contact) {
        if (this.owner !== p.id) this.setAct(p, 'none', 0);
        else if (a.t >= a.contact) this.launchFlick(p);
      }
      if (a.kind === 'dragback' && t0 < a.contact && a.t >= a.contact && this.owner === p.id) {
        b.v = v3(a.x * 6.4, 0, a.z * 6.4); b.w = v3(); p.touchT = 0; p.touchCd = 0.2;
        this.emit('touch', { power: 4 });
      }
      if (a.t >= a.dur) this.setAct(p, 'none', 0);
    }
  }

  /** Where the ball sits during the pick-up phase of the heel flick: rolled up the back of the standing leg. */
  private flickBall(p: Player, t: number): V3 {
    const u = smooth(t / p.act.contact);
    const ahead = lerp(p.act.y || 0.4, -0.34, u);
    return v3(p.x + p.act.x * ahead, BALL.r + 0.42 * u * u, p.z + p.act.z * ahead);
  }

  private launchFlick(p: Player) {
    const b = this.ball;
    const vy = 6.9;
    const flight = (vy + Math.sqrt(vy * vy + 2 * BALL.g * 0.2)) / BALL.g;
    const run = Math.max(5.6, hyp(p.vx, p.vz));
    const speed = run + 1.9 / flight; // comes down just ahead of the runner
    b.v = v3(p.act.x * speed * 1.06, vy, p.act.z * speed * 1.06);
    b.w = v3(p.act.z * 14, 0, -p.act.x * 14);
    this.owner = -1; this.receiver = p.id; this.lastTouch = p.team; this.lastKicker = p.id;
    p.noTouch = 0.62;
    this.emit('kick', { power: 9 });
  }

  // ---------------------------------------------------------------- ball

  private moveBall(dt: number) {
    const b = this.ball;
    if (this.piece) {
      const p = this.players[this.piece.taker];
      if (this.piece.kind === 'keeper') {
        this.piece.x = p.x; this.piece.z = p.z;
        b.p = v3(p.x + Math.cos(p.facing) * 0.42, 1.15, p.z + Math.sin(p.facing) * 0.42);
      } else b.p = v3(this.piece.x, BALL.r, this.piece.z);
      b.v = v3(); b.w = v3();
      return;
    }
    const o = this.owner >= 0 ? this.players[this.owner] : null;
    if (o && o.act.kind === 'heelflick' && o.act.t < o.act.contact) {
      if (!o.act.y) o.act.y = clamp(dist(o, b.p), 0.3, 0.9);
      const q = this.flickBall(o, o.act.t);
      b.v = v3((q.x - b.p.x) / dt, 0, (q.z - b.p.z) / dt);
      b.p = q; b.w = v3(-o.act.z * 20, 0, o.act.x * 20);
      return;
    }
    if (o && this.phase === 'play') this.dribble(o);
    const prev = { ...b.p };
    const on = this.weather.surface(b.p.x, b.p.z), hit = stepBall(b, dt, on);
    // Into the water: once on the way in, and at every bounce.
    const wet = on.kind === 'water' && b.p.y < 0.2, fast = hyp(b.v.x, b.v.z);
    if (wet && (hit > 1.5 || (!this.soaked && fast > 2.5))) this.emit('splash', { power: Math.max(hit, fast) });
    this.soaked = wet;
    if (hit > 1.5) this.emit('bounce', { power: hit });
    const post = collideGoals(b, prev);
    if (post > 2) this.emit('post', { power: post });
    if (this.shot) {
      this.shot.t += dt;
      if (this.shot.t > 2.2 || hyp(b.v.x, b.v.z) < 5) this.shot = null;
    }
    if (this.receiver >= 0 && this.owner < 0 && hyp(b.v.x, b.v.z) < 1 && b.p.y < 0.2) this.receiver = -1;
  }

  /**
   * A dribble is a series of real touches. Each one strikes the ball without spin, so it skids,
   * loses pace to the grass and lets the runner catch up: short and tight at a jog, long and
   * stealable at a sprint.
   */
  private dribble(p: Player) {
    const b = this.ball;
    const rx = b.p.x - p.x, rz = b.p.z - p.z, d = hyp(rx, rz);
    if (p.loose && p.touchCd <= 0 && d < PLAYER.foot) {
      p.loose = false;
      if (p.act.kind === 'dash') this.setAct(p, 'none', 0);
      // First touch after the run: kill the pace of the ball and his own before going anywhere else.
      p.vx *= 0.7; p.vz *= 0.7;
      b.v = v3(p.vx, 0, p.vz); b.w = rollingSpin(b.v); p.touchCd = 0.07; p.touchT = 0;
      this.emit('touch', { power: 4 });
      return;
    }
    if (d > (p.loose ? 3.4 : 2.6)) { this.owner = -1; return; }
    if ((p.kick || this.aim?.id === p.id) && b.p.y < 0.6) {
      // About to strike: gather the ball to the kicking foot, wherever the last touch left it.
      const fx = p.x + Math.cos(p.facing) * 0.55 - b.p.x, fz = p.z + Math.sin(p.facing) * 0.55 - b.p.z;
      b.v.x = p.vx + clamp(fx * 9, -6, 6); b.v.z = p.vz + clamp(fz * 9, -6, 6);
      b.w = rollingSpin(b.v);
      return;
    }
    // Changing direction he stretches a leg to drag the ball round; running straight he waits for it.
    const against = b.v.x * p.wx + b.v.z * p.wz < 0.5 * hyp(b.v.x, b.v.z) * hyp(p.wx, p.wz);
    if (p.touchCd > 0 || b.p.y > 0.55 || d > (against ? 1.15 : PLAYER.foot) || this.busy(p) && p.act.kind !== 'shot' && p.act.kind !== 'dash') return;
    const w = hyp(p.wx, p.wz);
    if (w < 0.5) {
      // Trap under the sole.
      const fx = p.x + Math.cos(p.facing) * 0.5 - b.p.x, fz = p.z + Math.sin(p.facing) * 0.5 - b.p.z;
      b.v.x = p.vx + clamp(fx * 6, -2.5, 2.5); b.v.z = p.vz + clamp(fz * 6, -2.5, 2.5);
      b.w = rollingSpin(b.v);
      return;
    }
    const nx = p.wx / w, nz = p.wz / w;
    const ahead = rx * nx + rz * nz, side = rx * -nz + rz * nx;
    const bs = b.v.x * nx + b.v.z * nz, lateral = b.v.x * -nz + b.v.z * nx;
    const turning = Math.abs(lateral) > 1.6 || Math.abs(side) > 0.34;
    if (!turning && ahead > 0.42 && bs > w * 0.7) return;
    const push = (1.6 + (ahead < 0.15 ? 0.9 : 0)) * (1 - WORTH.touch * 0.5 * this.over(p, 'technique'));
    // Paced on how fast he is already going that way: his own speed, not the stick's, or the ball
    // runs off while he is still turning.
    const going = p.vx * nx + p.vz * nz;
    const sp = clamp(going + 2.5, 1.2, w * p.attr.speed) + (going < 0 ? 0.6 : push);
    const corr = clamp(-side * 3.2, -2.2, 2.2);
    b.v = v3(nx * sp - nz * corr, 0, nz * sp + nx * corr);
    b.w = v3();
    p.touchCd = turning ? 0.12 : 0.2; p.touchT = 0;
    this.lastTouch = p.team;
    this.emit('touch', { power: push });
  }

  private take(p: Player) {
    const b = this.ball;
    p.loose = false; this.taken = this.tick; if (!p.gk) this.footed = -1; this.buf[p.team].kind = '';
    if (this.owner >= 0 && this.players[this.owner].team !== p.team) this.stats[p.team].steals++;
    if (this.receiver >= 0 && this.players[this.receiver].team === p.team && this.lastKicker !== p.id) this.stats[p.team].passesOk++;
    this.owner = p.id; this.receiver = -1; this.shot = null; this.lastTouch = p.team;
    const rel = hyp(b.v.x - p.vx, b.v.z - p.vz);
    const soft = 1 - WORTH.touch * this.over(p, 'technique'), loose = clamp(rel * 0.04 * soft, 0, 1.2); // hard passes bobble a little
    b.v = v3(p.vx * 0.9 + Math.cos(p.facing) * loose, b.p.y > 0.5 ? Math.min(b.v.y * 0.1, -0.4) : 0, p.vz * 0.9 + Math.sin(p.facing) * loose);
    b.w = v3();
    p.touchT = 0; p.touchCd = 0.05;
    p.think = 0.2 + this.rand() * 0.35; // look up before deciding
    const fwd = hyp(p.vx, p.vz) > 1.5 ? Math.atan2(p.vz, p.vx) : p.facing;
    p.tx = Math.cos(fwd); p.tz = Math.sin(fwd); // for a carrier tx,tz is a heading, not a spot
    this.emit('touch', { power: rel * 0.5 });
  }

  /** First-time strike: header, volley or one-touch pass depending on ball height. */
  firstTime(p: Player, kind: 'shot' | 'pass' | 'lob', mx: number, mz: number) {
    const y = this.ball.p.y;
    const cpu = !this.human[p.team];
    if (y > 1.25 && p.y === 0) p.vy = clamp((y - 1.3) * 3.4, 0.8, 3.6);
    if (kind === 'shot') { this.quickShot(p, mx, mz, cpu ? this.level.blur * 1.1 : 1.05); p.act.contact = 0.03; }
    else if (kind === 'pass') { this.startPass(p, mx || Math.cos(p.facing), mz || Math.sin(p.facing)); p.act.contact = 0.03; }
    else { this.startLob(p, mx || Math.cos(p.facing), mz || Math.sin(p.facing)); p.act.contact = 0.03; }
    if (y > 1.25) { p.act.kind = 'header'; this.emit('head', { id: p.id, team: p.team }); } else if (kind === 'shot' && y > 0.4) p.act.kind = 'volley';
    this.owner = -1;
  }

  private contacts() {
    const b = this.ball;
    if (this.piece) return;
    const order = this.players.filter((p) => dist(p, b.p) < 2.6).sort((p, q) => dist(p, b.p) - dist(q, b.p));
    for (const p of order) {
      const d = dist(p, b.p);
      if (p.act.kind === 'slide' || p.act.kind === 'poke') { if (this.tackle(p)) return; continue; }
      if (p.act.kind === 'dive') { if (this.diveSave(p)) return; continue; }
      if (d > 1.3 || p.noTouch > 0 || p.act.kind === 'stumble' || p.kick || this.owner === p.id) continue;
      if (p.fooled > 0 && b.p.y > 0.7) continue; // caught flat-footed under the ball
      const own = this.owner >= 0 ? this.players[this.owner] : null;
      const s = hyp(b.v.x - p.vx, b.v.z - p.vz);

      // Played back to him by a team-mate's foot: he has to use his own, like anybody else.
      if (p.gk && !this.feetOnly(p)) {
        const inArea = (PITCH.hx - Math.abs(p.x)) < AREA.depth && Math.sign(p.x) === -dirOf(p.team) && Math.abs(p.z) < AREA.hz;
        if (inArea && !(own && own.team === p.team) && d < (own ? 0.75 : 0.95) && b.p.y < 2.4) {
          if (s < 15) { this.keeperHolds(p); return; }
          if (d < 0.5) { this.parry(p, Math.sign(b.p.z - p.z) || 1); return; }
        }
        continue;
      }
      if (own && own.team !== p.team && own.loose) {
        if (p.fooled > 0 || b.p.y > 0.7 || d > 0.72) continue;
        // Knocked on too far and somebody crosses its path: it is his. If the runner is right
        // there, shoulder to shoulder, he may burst through anyone who does not actually tackle.
        if (dist(own, b.p) < 1.25 && this.bursts(own, p)) { p.fooled = 0.45; this.emit('fooled', { id: p.id }); continue; }
        own.noTouch = 0.4; this.setAct(own, 'none', 0); this.take(p); this.emit('tackle', { id: p.id }); return;
      }
      if (own) {
        // Steal on proximity only if the carrier has let the ball run.
        if (own.team !== p.team && this.settled(own) && p.fooled <= 0 && b.p.y < 0.7 && d < 0.5 && dist(own, b.p) > d + 0.3) {
          // Merely being in the way is not a tackle: the carrier may well get through.
          if (this.bursts(own, p)) { p.fooled = 0.4; this.emit('fooled', { id: p.id }); continue; }
          own.noTouch = 0.4; this.take(p); this.emit('tackle', { id: p.id }); return; }
        continue;
      }
      const mine = this.receiver === p.id;
      const want = this.wantsFirstTime(p);
      if (want && d < 1.15 && b.p.y < 2.55) {
        const m = this.human[p.team] ? this.prev[p.team] : { mx: 0, mz: (this.rand() - 0.5) * 2 };
        this.buf[p.team].kind = ''; this.passHold[p.team] = -1;
        this.firstTime(p, want, m.mx, m.mz);
        return;
      }
      // The player under control gets a longer leg and softer feet than the rest: stepping into a
      // pass has to pay off. Shots still go through, or cannon off him.
      const reads = this.active[p.team] === p.id && !this.shot && this.lastTouch !== p.team;
      if (d < (mine ? 1.1 : reads ? 1 : 0.7) && b.p.y < 1.75 && s < (mine ? 24 : reads ? 19 : 13) && p.fooled <= 0) { this.take(p); return; }
      if (reads && d < 0.9 && b.p.y < 1.2 && p.fooled <= 0) {
        // Too hot to trap: get a foot to it and let it run on ahead of him.
        b.v = v3(p.vx * 0.9 + b.v.x * 0.12, 0, p.vz * 0.9 + b.v.z * 0.12); b.w = rollingSpin(b.v); this.footed = -1;
        this.lastTouch = p.team; this.lastKicker = p.id; this.receiver = -1; this.meeting = null; p.touchT = 0;
        this.emit('touch', { power: 7 });
        return;
      }
      // A pass meant for somebody further on: he steps over it rather than getting in the way.
      if (!mine && this.receiver >= 0 && this.lastTouch === p.team) continue;
      if (d < PLAYER.r + BALL.r * 0.6 && b.p.y < PLAYER.height + p.y && !mine) {
        const l = d || 1;
        if (bounceOff(b, (b.p.x - p.x) / l, 0.15, (b.p.z - p.z) / l, 0.35, 0.8)) {
          this.footed = -1; this.lastTouch = p.team; p.noTouch = 0.2; this.shot = null; this.receiver = -1;
          this.emit('touch', { power: 8 });
          return;
        }
      }
    }
  }

  private wantsFirstTime(p: Player): '' | 'shot' | 'pass' | 'lob' {
    if (this.human[p.team]) return this.active[p.team] === p.id ? this.buf[p.team].kind : '';
    const D = this.goalDist(p, p.team), y = this.ball.p.y;
    if (this.lastTouch === p.team && this.lastKicker !== p.id && D < 15 && y > 0.35) return 'shot';
    // Otherwise a high ball is left to drop and brought down. The exception is a contested ball
    // in front of one's own goal: head it clear.
    if (y < 1.5 || y > 2.4 || this.ball.v.y > 1 || this.goalDist(p, (1 - p.team) as 0 | 1) > 17) return '';
    return this.foes(p).some((q) => !q.gk && dist(q, this.ball.p) < 1.8) ? 'lob' : '';
  }

  private tackle(p: Player): boolean {
    const b = this.ball, a = p.act, slide = a.kind === 'slide';
    if (a.y || a.t > (slide ? SLIDE.reach : 0.2)) return false; // a.y marks a tackle already resolved
    const foot = { x: p.x + a.x * (slide ? 0.8 : 0.6), z: p.z + a.z * (slide ? 0.8 : 0.6) };
    const own = this.owner >= 0 ? this.players[this.owner] : null;
    const onBall = segDist(b.p, p, foot).d < (slide ? 0.42 : 0.36) && b.p.y < 0.7;
    if (onBall) {
      if (own && own.team === p.team) return false;
      a.y = 1;
      if (own && !slide && !own.gk && !this.away(own) && this.rides(own, p)) {
        // Shrugged off: the carrier keeps it and the tackler is left behind for a moment.
        p.fooled = 0.35; own.noTouch = 0;
        this.emit('tackle', { id: p.id, power: 3 });
        return true;
      }
      if (own) { this.stats[p.team].steals++; own.noTouch = 0.5; own.fooled = this.isHuman(own) ? 0.12 : 0.3; if (own.kick) own.kick = null; }
      this.lastTouch = p.team; this.shot = null; this.receiver = -1; this.lastKicker = p.id; this.footed = -1;
      if (slide) {
        this.owner = -1;
        b.v = v3(a.x * SLIDE.poke + (this.rand() - 0.5) * 2, 0.8, a.z * SLIDE.poke + (this.rand() - 0.5) * 2); b.w = v3();
        p.noTouch = 0.3;
        if (own) { this.setAct(own, 'stumble', SLIDE.trip); own.loose = false; }
        if (this.glide(p) === 1) a.t = Math.max(a.t, SLIDE.rise); // on ice there is no getting up
      } else { this.owner = p.id; this.taken = this.tick; p.loose = false; b.v = v3(p.vx * 0.5, 0, p.vz * 0.5); b.w = v3(); p.touchT = 0; p.think = 0.15; p.tx = a.x; p.tz = a.z; }
      this.emit('tackle', { id: p.id, power: slide ? 8 : 4 });
      return true;
    }
    if (slide) for (const q of this.foes(p)) {
      if (q.gk || q.act.kind === 'stumble' || q.y > 0.3) continue;
      if (segDist(q, p, foot).d < 0.36) {
        a.y = 1;
        this.setAct(q, 'stumble', 1);
        q.kick = null;
        if (own !== q && dist(q, b.p) > 2) return false;
        this.foul(p, q);
        return true;
      }
    }
    return false;
  }

  private foul(p: Player, q: Player) {
    this.stats[p.team].fouls++;
    this.emit('foul', { id: p.id, team: p.team }); this.emit('whistle', { power: 1 });
    this.setAct(q, 'roll', 3, 0, p.act.x, 0, p.act.z); // healed by the restart, as tradition demands
    const d = dirOf(q.team);
    this.referee.signal(d, 0);
    const pen = PITCH.hx - q.x * d < AREA.depth && Math.abs(q.z) < AREA.hz;
    if (pen) this.dead('penalty', q.team, d * (PITCH.hx - AREA.spot), 0, 2);
    else this.dead('freekick', q.team, clamp(q.x, -PITCH.hx + 2, PITCH.hx - 2), clamp(q.z, -PITCH.hz + 1, PITCH.hz - 1), 1.9);
  }

  /** The back-pass rule: hands off until somebody else has touched it. */
  feetOnly(p: Player) { return p.gk && this.footed >= 0 && this.players[this.footed].team === p.team; }

  private keeperHolds(p: Player) {
    if (this.shot && this.shot.team !== p.team) this.countOnTarget();
    this.emit('catch', { id: p.id, team: p.team });
    this.owner = -1; this.receiver = -1; this.shot = null; this.aim = null; this.lastTouch = p.team;
    this.piece = { kind: 'keeper', team: p.team, taker: p.id, x: p.x, z: p.z, t: 0 };
    p.facing = dirOf(p.team) > 0 ? 0 : Math.PI;
    p.kick = null;
    this.setAct(p, 'none', 0);
  }

  private countOnTarget() {
    if (this.shot && !this.shot.counted) { this.shot.counted = true; this.stats[this.shot.team].onTarget++; }
  }

  private parry(p: Player, side: number) {
    const b = this.ball;
    this.countOnTarget();
    b.v = v3(-b.v.x * (0.15 + this.rand() * 0.25), 1 + this.rand() * 3, side * (3 + this.rand() * 5));
    b.w = v3((this.rand() - 0.5) * 30, 0, (this.rand() - 0.5) * 30);
    p.noTouch = 0.35;
    this.owner = -1; this.lastTouch = p.team; this.footed = -1; this.shot = null; this.receiver = -1;
    this.emit('save', { id: p.id, team: p.team });
  }

  /** Hands of a diving keeper: act.x = side, act.y = target height, act.contact = travel time. */
  hands(p: Player): V3 {
    const u = clamp(p.act.t / Math.max(p.act.contact, 0.12), 0, 1);
    return v3(p.x + Math.cos(p.facing) * 0.15, lerp(1.1, p.act.y, u), p.z + p.act.x * lerp(0.15, p.act.z, u));
  }

  private diveSave(p: Player): boolean {
    if (p.noTouch > 0 || p.act.t > p.act.dur * 0.85) return false;
    const b = this.ball, h = this.hands(p);
    const c = v3(p.x, h.y * 0.5 + 0.35, p.z - p.act.x * 0.1);
    const dx = h.x - c.x, dy = h.y - c.y, dz = h.z - c.z, l2 = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((b.p.x - c.x) * dx + (b.p.y - c.y) * dy + (b.p.z - c.z) * dz) / l2, 0, 1);
    if (hyp(b.p.x - c.x - dx * t, b.p.y - c.y - dy * t, b.p.z - c.z - dz * t) > 0.36) return false;
    if (hyp(b.v.x, b.v.y, b.v.z) < 15 && this.rand() < 0.7) this.keeperHolds(p);
    else this.parry(p, p.act.x);
    return true;
  }

  // ---------------------------------------------------------------- rules

  private dead(kind: PieceKind, team: 0 | 1, x: number, z: number, t: number, phase: Phase = 'dead') {
    this.phase = phase; this.phaseT = t;
    this.next = { kind, team, x, z };
    this.owner = -1; this.receiver = -1; this.aim = null; this.shot = null; this.piece = null; this.guard = null;
    for (const p of this.players) p.kick = null;
  }

  private rules() {
    const b = this.ball, { hx, hz } = PITCH;
    if (this.piece) { this.piece.t += DT; return; }
    if (Math.abs(b.p.x) > hx + BALL.r) {
      const end = Math.sign(b.p.x), atk: 0 | 1 = end > 0 ? 0 : 1, def = (1 - atk) as 0 | 1;
      if (Math.abs(b.p.z) < GOAL.hz && b.p.y < GOAL.h) {
        this.countOnTarget();
        this.score[atk]++; this.stats[atk].goals++;
        const own = (i: number) => i >= 0 && this.players[i].team === atk, late = this.tick - this.lastShot.tick < 120 * 2.5;
        this.scorer = own(this.lastKicker) ? this.lastKicker : late && own(this.lastShot.id) ? this.lastShot.id : -1; // a shot deflected on its way is still his who took it
        this.emit('goal', { team: atk, id: this.scorer }); this.emit('whistle', { power: 1 });
        this.dead('kickoff', def, 0, 0, 4, 'goal');
        this.referee.signal(-end, 0);
        for (const p of this.team(atk)) if (!p.gk) this.setAct(p, 'celebrate', 3.8);
        return;
      }
      this.emit('out');
      if (this.lastTouch === atk) this.dead('goalkick', def, end * (hx - 5), Math.sign(b.p.z) * 4, 1);
      else this.dead('corner', atk, end * (hx - 0.3), Math.sign(b.p.z) * (hz - 0.3), 1);
      return;
    }
    if (Math.abs(b.p.z) > hz + BALL.r) {
      this.emit('out');
      this.dead('kickin', (1 - this.lastTouch) as 0 | 1, clamp(b.p.x, -hx + 1, hx - 1), Math.sign(b.p.z) * hz, 0.8);
    }
  }

  place(kind: PieceKind, team: 0 | 1, x: number, z: number) {
    const put = (p: Player, px: number, pz: number) => {
      p.x = clamp(px, -PITCH.hx, PITCH.hx); p.z = clamp(pz, -PITCH.hz, PITCH.hz);
      p.vx = p.vz = 0; p.tx = p.x; p.tz = p.z; p.facing = p.run = this.bearing(p, { x, z });
    };
    this.phase = 'play'; this.next = null; this.receiver = -1; this.owner = -1; this.aim = null; this.shot = null;
    this.lastKicker = this.footed = -1; this.lastTouch = team;
    for (const p of this.players) { this.setAct(p, 'none', 0); p.kick = null; p.fooled = 0; p.noTouch = 0; p.think = 0; p.y = p.vy = 0; }
    const d = dirOf(team);
    const mine = this.team(team), opp = this.team((1 - team) as 0 | 1);
    if (kind === 'kickoff') for (const p of this.players) p.tired = p.spent = 0;
    put(mine[0], -d * (PITCH.hx - 1.5), 0); put(opp[0], d * (PITCH.hx - (kind === 'penalty' ? 0.15 : 1.5)), 0);
    let taker = mine[3];
    const shape = (ps: Player[], attacking: boolean, own = false) => {
      for (const p of ps) if (!p.gk) {
        const h = home(p.team, p.id % TEAM, x, z, attacking), e = dirOf(p.team);
        put(p, own ? Math.min(h.x * e, -6.5) * e : h.x, h.z);
      }
    };
    taker = mine[TEAM - 1];
    if (kind === 'kickoff') {
      shape(mine, false, true); shape(opp, false, true);
      put(mine[TEAM - 2], -d * 3, -4);
    } else if (kind === 'goalkick') {
      taker = mine[0];
      shape(mine, true); shape(opp, false);
    } else if (kind === 'corner') {
      const s = -Math.sign(z), gx = d * PITCH.hx;
      shape(mine, true); shape(opp, false);
      taker = mine[z * d < 0 ? 5 : 8];
      const up = mine.filter((p) => !p.gk && p !== taker && ![1, 4].includes(p.id % TEAM));
      const at: [number, number][] = [[5.5, -2.5], [7, 1], [6, 4], [10, -1], [12, 5], [15, -3], [17, 3]];
      at.forEach(([ox, oz], i) => {
        if (up[i]) put(up[i], gx - d * ox, s * oz);
        if (opp[i + 1]) put(opp[i + 1], gx - d * (ox - 1.2), s * (oz + 0.6));
      });
    } else if (kind === 'penalty') {
      const ex = d * (PITCH.hx - AREA.depth - 1.5);
      for (let i = 1; i < TEAM - 1; i++) put(mine[i], ex - d * (i % 3) * 3, -16 + i * 3.4);
      for (let i = 1; i < TEAM; i++) put(opp[i], ex - d * (i % 2), -14.5 + i * 3);
    } else {
      // Quick restarts: only the taker is moved.
      taker = mine.slice(1).sort((a, b) => dist(a, { x, z }) - dist(b, { x, z }))[0];
      for (const p of [...mine, ...opp]) if (!p.gk && p !== taker) put(p, p.x, p.z);
      if (kind === 'freekick') {
        const g = v3(d * PITCH.hx, 0, 0), L = dist(g, { x, z });
        if (L < 28) [...opp].filter((p) => !p.gk).sort((a, b) => dist(a, { x, z }) - dist(b, { x, z })).slice(0, 3).forEach((p, i) => {
          const nx = (g.x - x) / L, nz = (g.z - z) / L;
          put(p, x + nx * 5 - nz * (i - 1) * 0.75, z + nz * 5 + nx * (i - 1) * 0.75);
        });
      }
    }
    const goalA = Math.atan2(-z, d * PITCH.hx - x);
    const ang = kind === 'kickoff' ? Math.atan2(mine[TEAM - 2].z, mine[TEAM - 2].x) : kind === 'goalkick' ? (d > 0 ? 0 : Math.PI) : goalA;
    put(taker, x - Math.cos(ang) * 0.55, z - Math.sin(ang) * 0.55);
    taker.facing = taker.run = ang;
    this.ball.p = v3(x, BALL.r, z); this.ball.v = v3(); this.ball.w = v3();
    this.piece = { kind, team, taker: taker.id, x, z, t: 0 };
    this.predict();
    this.referee.relocate(this);
    this.emit('placed', { text: kind });
    if (kind === 'kickoff') this.emit('whistle', { power: 0.6 });
  }
}

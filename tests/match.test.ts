import { SQUAD, burstChance, rideChance } from '../src/sim/attrs';
import { describe, expect, it } from 'vitest';
import { DT, PITCH, TEAM } from '../src/sim/constants';
import { dist, hyp, v3 } from '../src/sim/math';
import { Match } from '../src/sim/match';
import { Input, noInput, LEVELS } from '../src/sim/types';

/** Open play with player 3 on the ball and everybody else parked far away. */
function setup(x = 0, z = 0, seed = 7) {
  const m = new Match({ weather: 'sun', human: [true, false], seed });
  m.piece = null;
  const p = m.players[3];
  for (const q of m.players) if (q !== p) { q.x = -40; q.z = -20 + (q.id % TEAM) * 4; }
  p.x = x; p.z = z; p.facing = p.run = 0;
  m.ball.p = v3(x + 0.5, 0.13, z); m.ball.v = v3(); m.owner = 3; m.active[0] = 3;
  return { m, p };
}
const steps = (m: Match, s: number, i: Partial<Input>, each?: () => void) => { for (let t = 0; t < s; t += DT) { m.step([{ ...noInput(), ...i }, null]); each?.(); } };

describe('dribbling', () => {
  for (const sprint of [false, true]) it(`keeps a free-rolling ball in touch (sprint ${sprint})`, () => {
    const { m, p } = setup(-10);
    let max = 0, min = 9;
    steps(m, 0.4, { mx: 1, sprint });
    steps(m, 2, { mx: 1, sprint }, () => { const d = dist(p, m.ball.p); max = Math.max(max, d); min = Math.min(min, d); });
    expect(m.owner).toBe(3);
    expect(max).toBeLessThan(sprint ? 1.7 : 1.1);
    expect(max - min).toBeGreaterThan(0.08); // not glued to the foot
  });
  it('survives sharp turns', () => {
    const { m } = setup();
    for (const [mx, mz] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [-1, 0]]) steps(m, 0.6, { mx, mz });
    expect(m.owner).toBe(3);
  });
});

describe('skills', () => {
  it('heel flick clears a defender and comes back to the runner', () => {
    let top = 0, kept = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { m, p } = setup(-12, 0, seed);
      const foe = m.players[TEAM + 1]; foe.x = 2; foe.z = 0.3;
      while (foe.x - p.x > 3) m.step([{ ...noInput(), mx: 1 }, null]);
      steps(m, 0.05, { mx: 1, skill: true });
      expect(p.act.kind).toBe('heelflick');
      steps(m, 1.7, { mx: 1, sprint: true }, () => { top = Math.max(top, m.ball.p.y); });
      if (m.owner === 3 && p.x > foe.x) kept++;
    }
    expect(top).toBeGreaterThan(2.2);
    expect(kept).toBeGreaterThan(8); // worth trying...
    expect(kept).toBeLessThan(20); // ...but never free
  });
  it('cut moves the ball sideways, drag-back reverses it', () => {
    let s = setup(-10);
    steps(s.m, 0.6, { mx: 1 }); let z = s.p.z;
    steps(s.m, 0.35, { mz: 1, skill: true }); expect(s.p.z - z).toBeGreaterThan(1.2); expect(s.m.owner).toBe(3);
    s = setup(-10);
    steps(s.m, 0.6, { mx: 1 });
    steps(s.m, 0.9, { mx: -1, skill: true }); expect(s.p.vx).toBeLessThan(-3); expect(s.m.owner).toBe(3);
  });
});

describe('every button press strikes the ball', () => {
  for (const key of ['pass', 'lob', 'shoot'] as const) for (const sprint of [false, true]) it(`${key}, sprint ${sprint}, at any moment of the dribble`, () => {
    for (let wait = 0.5; wait < 1.4; wait += 0.05) {
      const { m } = setup(PITCH.hx - 32);
      m.events.length = 0;
      steps(m, wait, { mx: 1, sprint });
      steps(m, 0.05, { mx: 1, sprint, [key]: true });
      steps(m, 0.5, {});
      expect(m.events.filter((e) => e.kind === 'kick').length, `after ${wait.toFixed(2)} s`).toBe(1);
    }
  });
});

describe('the burst', () => {
  const burst = (slot = 3) => { const { m, p } = setup(-20); p.attr = { ...SQUAD[slot] }; steps(m, 0.5, { mx: 1 }); return { m, p }; };
  it('covers a few strides, ignores the stick meanwhile and cannot be held down', () => {
    const { m, p } = burst(); const x = p.x, z = p.z;
    steps(m, 0.02, { mx: 1, sprint: true }); steps(m, 0.38, { mz: 1, sprint: true });
    expect(p.x - x).toBeGreaterThan(3); expect(Math.abs(p.z - z)).toBeLessThan(0.3);
    steps(m, 1.6, { mx: 1, sprint: true });
    expect(p.act.kind).not.toBe('dash');
  });
  it('allows a second one straight away, then leaves him bent double and slow for a while', () => {
    const { m, p } = burst(); m.owner = -1; m.ball.p = { x: -20, y: 0.13, z: 20 }; m.ball.v = { x: 0, y: 0, z: 0 };
    const at = p.id; const go = (s: number, i: object) => steps(m, s, i, () => { m.active[0] = at; m.owner = -1; m.receiver = -1; m.ball.p = { x: -20, y: 0.13, z: 20 }; });
    const x0 = p.x;
    go(0.02, { mx: 1, sprint: true }); go(0.5, { mx: 1 });
    expect(p.tired).toBeGreaterThan(3); expect(p.spent).toBeLessThanOrEqual(0);
    go(0.02, { mx: 1, sprint: true }); expect(p.act.kind).toBe('dash');
    go(1, { mx: 1 });
    expect(p.x - x0).toBeGreaterThan(8); expect(m.gasping(p)).toBe(true);
    expect(Math.hypot(p.vx, p.vz)).toBeLessThan(4.6);
    go(0.02, { mx: 1, sprint: true }); expect(p.act.kind).not.toBe('dash');
    go(2.4, { mx: 1 });
    expect(m.gasping(p)).toBe(false); expect(Math.hypot(p.vx, p.vz)).toBeGreaterThan(6.5);
  });
  it('lasts longer for a player with more burst', () => {
    const len = (k: number) => { const { m, p } = burst(); p.attr.burst = k; steps(m, 0.02, { mx: 1, sprint: true }); return p.act.contact; };
    expect(len(1.2)).toBeGreaterThan(len(0.9));
  });
  it('knocks the ball ahead and catches up with it', () => {
    const { m, p } = burst(); let max = 0;
    steps(m, 1.1, { mx: 1, sprint: true }, () => { max = Math.max(max, dist(p, m.ball.p)); });
    expect(max).toBeGreaterThan(1.2); expect(max).toBeLessThan(2.2);
    expect(m.owner).toBe(3); expect(p.loose).toBe(false);
  });
  it('gives the ball to whoever crosses its path', () => {
    const { m, p } = burst(); const f = m.players[TEAM + 5];
    steps(m, 0.3, { mx: 1, sprint: true });
    f.x = p.x + 2.2; f.z = p.z; f.vx = f.vz = 0;
    const thief: number[] = [];
    m.ball.p.x = p.x + 1.6;
    steps(m, 0.2, { mx: 1 }, () => { if (m.owner >= TEAM) thief.push(m.owner); });
    expect(thief[0]).toBe(f.id);
  });
  it('strong runners get past a passive opponent more often', () => {
    expect(burstChance(SQUAD[9], SQUAD[2])).toBeGreaterThan(burstChance(SQUAD[2], SQUAD[6]));
  });
});

describe('turning with the ball', () => {
  for (const [a, tx, tz] of [[90, 0, 1], [135, -0.707, 0.707], [180, -1, 0]] as const) it(`${a} degrees never leaves him chasing it`, () => {
    for (let w = 0.5; w < 1.1; w += 0.05) {
      const { m, p } = setup(-10);
      steps(m, w, { mx: 1 }); steps(m, 0.65, { mx: tx, mz: tz });
      expect(m.owner, `after ${w.toFixed(2)}`).toBe(3);
      expect(p.vx * tx + p.vz * tz, `after ${w.toFixed(2)}`).toBeGreaterThan(4.5);
    }
  });
});

describe('passing', () => {
  for (const gap of [6, 13, 24]) it(`reaches a team-mate ${gap} m away in the chosen direction with sensible pace`, () => {
    const { m, p } = setup(-10);
    const mate = m.players[7];
    mate.x = p.x + gap * 0.94; mate.z = p.z + gap * 0.34; // 20 degrees off the stick
    steps(m, 0.1, { mx: 1 });
    expect(m.passTarget(0)).toBe(mate);
    steps(m, 0.05, { mx: 1, pass: true });
    let pace = 0, got = 0;
    steps(m, 3, {}, () => { if (!got && m.owner === mate.id) got = m.tick; if (!got) pace = hyp(m.ball.v.x, m.ball.v.z); });
    expect(got).toBeGreaterThan(0);
    expect(pace).toBeGreaterThan(5); expect(pace).toBeLessThan(13);
  });
  for (const [dx, dz] of [[10, 0], [16, 8], [6, -12]]) it(`forward pass meets the runner in stride (${dx}, ${dz})`, () => {
    const { m, p } = setup(-15);
    const mate = m.players[9]; mate.x = p.x + dx; mate.z = p.z + dz;
    const l = hyp(dx, dz), x0 = mate.x;
    steps(m, 0.1, { mx: dx / l, mz: dz / l });
    steps(m, 0.05, { mx: dx / l, mz: dz / l, pass: true });
    let gained = 0, pace = 0;
    steps(m, 4, {}, () => { if (!gained && m.owner === mate.id) { gained = mate.x - x0; pace = mate.vx; } });
    expect(gained).toBeGreaterThan(3); expect(pace).toBeGreaterThan(3.5);
  });
  it('backward pass goes to feet', () => {
    const { m, p } = setup(0);
    const spot = p.x - 12, mate = m.players[6]; mate.x = spot; mate.z = 0;
    steps(m, 0.1, { mx: -1 }); steps(m, 0.05, { mx: -1, pass: true });
    let at = 99;
    steps(m, 3, {}, () => { if (at === 99 && m.owner === mate.id) at = mate.x; });
    expect(Math.abs(at - spot)).toBeLessThan(6); expect(m.stats[0].passesOk).toBe(1);
  });
  it('ignores team-mates outside the chosen direction and plays into space', () => {
    const { m, p } = setup(-10);
    m.players[7].x = p.x; m.players[7].z = p.z + 10; // square, while the stick points forward
    steps(m, 0.1, { mx: 1 });
    expect(m.passTarget(0)).toBeNull();
    steps(m, 0.05, { mx: 1, pass: true }); steps(m, 0.1, { mx: 1 });
    expect(m.owner).toBe(-1);
    expect(Math.abs(Math.atan2(m.ball.v.z, m.ball.v.x))).toBeLessThan(0.1);
  });
});

describe('one button for pass and cross', () => {
  it('tap keeps it on the ground, hold lifts it', () => {
    const top = (press: number) => {
      const { m, p } = setup(-10);
      const mate = m.players[7]; mate.x = p.x + 20; mate.z = p.z;
      let y = 0;
      steps(m, 0.2, { mx: 1 }); steps(m, press, { mx: 1, pass: true }); steps(m, 0.8, {}, () => { y = Math.max(y, m.ball.p.y); });
      return y;
    };
    expect(top(0.08)).toBeLessThan(0.5); expect(top(0.3)).toBeGreaterThan(1.5);
  });
  const defending = () => {
    const { m } = setup(-10);
    m.owner = TEAM + 5; const f = m.players[TEAM + 5]; f.x = -8.5; f.z = 0; m.ball.p = v3(-9, 0.13, 0);
    return m;
  };
  it('the pass key tackles when defending, the dribble key switches player', () => {
    const a = defending();
    steps(a, 0.03, { pass: true });
    expect(a.players.slice(0, TEAM).some((q) => q.act.kind === 'poke')).toBe(true);
    const b = defending(), before = b.active[0];
    steps(b, 0.03, { skill: true });
    expect(b.active[0]).not.toBe(before);
    expect(b.players.slice(0, TEAM).some((q) => q.act.kind === 'poke')).toBe(false);
  });
  it('mashing the key to win the ball does not pass it away', () => {
    const m = defending();
    steps(m, 0.05, { pass: true });
    const p = m.players[m.active[0]];
    m.owner = p.id; m.ball.p = v3(p.x + 0.5, 0.13, p.z); m.ball.v = v3();
    steps(m, 0.05, {}); steps(m, 0.08, { pass: true }); steps(m, 0.2, {});
    expect(m.stats[0].passes).toBe(0);
  });
});

describe('interceptions', () => {
  for (const v of [8, 12, 16]) it(`running across a ${v} m/s pass wins the ball`, () => {
    const { m } = setup(0);
    const p = m.players[m.active[0]];
    m.owner = -1; m.lastTouch = 1; m.lastKicker = TEAM + 4;
    p.x = 0; p.z = -5.5; p.vz = 7.3; p.facing = p.run = Math.PI / 2;
    m.ball.p = v3(v * 0.8, 0.11, 0); m.ball.v = v3(-v, 0, 0); m.ball.w = v3(0, 0, v / 0.11);
    let won = false;
    steps(m, 1.4, { mz: 1 }, () => { won ||= m.owner === p.id || m.lastTouch === 0; });
    expect(won).toBe(true);
  });
});

describe('player attributes', () => {
  it('faster players cover more ground', () => {
    const run = (speed: number) => {
      const { m } = setup(-20);
      const p = m.players[m.active[0]]; p.attr.speed = speed; const x = p.x;
      steps(m, 1.5, { mx: 1, sprint: true });
      return p.x - x;
    };
    expect(run(1.15)).toBeGreaterThan(run(0.9) + 1.5);
  });
  it('strong carriers ride tackles that weak ones do not', () => {
    const [back, striker] = [SQUAD[2], SQUAD[9]];
    expect(rideChance(striker, back)).toBeGreaterThan(rideChance(back, back));
    expect(rideChance(back, back, 5, 2)).toBeGreaterThan(rideChance(back, back, 2, 5));
    expect(rideChance({ ...striker, hold: 3 }, back, 5, 0)).toBeLessThanOrEqual(0.8);
  });
});

describe('kick-off', () => {
  for (const team of [0, 1] as const) it(`keeps both teams in their own half until it is taken (team ${team})`, () => {
    const m = new Match({ weather: 'sun', human: [true, false], seed: 4 });
    m.place('kickoff', team, 0, 0);
    let taken = false;
    // The human pushes forward all the while and never takes it himself.
    steps(m, 8, { mx: 1, sprint: true }, () => {
      if (!m.piece) { taken = true; return; }
      if (taken) return;
      for (const q of m.players) {
        if (q.id === m.piece.taker) continue;
        expect(q.x * (q.team ? -1 : 1), `player ${q.id}`).toBeLessThanOrEqual(0);
        if (q.team !== team) expect(hyp(q.x, q.z)).toBeGreaterThan(7.4);
      }
    });
    expect(taken).toBe(true);
  });
});

describe('building from the back', () => {
  const kickoff = (dir: Partial<Input>, seed: number) => {
    const m = new Match({ weather: 'sun', human: [true, false], seed, level: LEVELS[0] });
    let first = -1, got = 0, kept = 0;
    steps(m, 0.5 + seed * 0.05, dir); steps(m, 0.07, { ...dir, pass: true }); steps(m, 0.06, dir);
    steps(m, 4, { mx: 1 }, () => {
      if (m.owner < 0 || (first >= TEAM)) return;
      if (first < 0) { first = m.owner; got = m.tick; }
      if (m.owner < TEAM) kept = (m.tick - got) * DT; else first = 99;
    });
    return { first, kept };
  };
  for (const [name, dir] of [['back', { mx: -1 }], ['back and down', { mx: -0.7, mz: 0.7 }], ['back and up', { mx: -0.7, mz: -0.7 }]] as const) it(`kick-off passed ${name} is received and kept for a while`, () => {
    let ok = 0;
    for (let seed = 1; seed <= 12; seed++) { const r = kickoff(dir, seed); if (r.kept > 1.3) ok++; }
    expect(ok).toBeGreaterThanOrEqual(11);
  });
});

describe('high balls', () => {
  it('are brought down, not headed back and forth', () => {
    let heads = 0, rallies = 0;
    for (let seed = 1; seed <= 2; seed++) {
      const m = new Match({ weather: 'sun', human: [false, false], seed, halfSeconds: 45 });
      let air = false;
      while (m.phase !== 'end') {
        m.step();
        for (const e of m.events) {
          if (e.kind === 'head') { heads++; if (air) rallies++; air = true; } else if (e.kind === 'touch' || e.kind === 'placed') air = false;
        }
        m.events.length = 0;
      }
    }
    expect(heads).toBeLessThan(13); expect(rallies).toBeLessThan(6);
  }, 20000);
});

describe('aimed shot', () => {
  it('slows time and narrows the reticle; patience beats haste', () => {
    const goals = (hold: number, slot = 9) => {
      let n = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const { m, p } = setup(PITCH.hx - 16, 2, seed);
        p.attr = { ...SQUAD[slot] };
        m.players[TEAM].x = PITCH.hx - 1.5; m.players[TEAM].z = 0;
        steps(m, 0.2, { shoot: true });
        expect(m.aim).not.toBeNull(); expect(m.timescale).toBeLessThan(0.5);
        const wide = m.aim!.blur;
        while (m.aim && m.aim.t < hold) m.step([{ ...noInput(), shoot: true, mx: m.aim.z < 3 ? 1 : 0, mz: m.aim.y < 1.9 ? -1 : 0 }, null]);
        expect(m.aim!.blur).toBeLessThan(wide);
        steps(m, 2, {});
        n += m.score[0];
      }
      return n;
    };
    const slow = goals(1.2), quick = goals(0.45);
    expect(slow).toBeGreaterThan(10); expect(quick).toBeLessThan(slow);
    expect(goals(1.2, 2)).toBeLessThan(slow); // a centre back is no striker
  });
  it('a tap shoots at once without the camera', () => {
    const { m } = setup(PITCH.hx - 14);
    steps(m, 0.05, { shoot: true }); steps(m, 0.12, {});
    expect(m.aim).toBeNull(); expect(m.stats[0].shots).toBe(1);
  });
  it('is not offered from midfield', () => {
    const { m } = setup(-5);
    steps(m, 0.3, { shoot: true }); expect(m.aim).toBeNull();
  });
});

describe('match', () => {
  it('is reproducible from its seed and always finishes', () => {
    const play = () => { const m = new Match({ weather: 'sun', human: [false, false], seed: 5, halfSeconds: 25 }); let n = 0; while (m.phase !== 'end' && n++ < 20000) m.step(); return [m.phase, ...m.score, m.ball.p.x]; };
    const a = play(); expect(a[0]).toBe('end'); expect(play()).toEqual(a);
  });
  it('keeps going when the human does nothing', () => {
    const m = new Match({ weather: 'sun', human: [true, false], seed: 3, halfSeconds: 30 });
    let n = 0; while (m.phase !== 'end' && n++ < 20000) m.step([noInput(), null]);
    expect(m.phase).toBe('end');
    for (const p of m.players) expect(Math.abs(p.x)).toBeLessThanOrEqual(PITCH.hx + 2);
  });
});

describe('waiting for the kick-off', () => {
  it('nobody runs on the spot', () => {
    for (const seed of [5, 6, 7]) {
      const m = new Match({ weather: 'sun', human: [true, false], seed });
      let was = m.players.map((p) => ({ x: p.x, z: p.z }));
      for (let i = 1; i <= 480; i++) {
        m.step([noInput(), null]);
        if (i % 60) continue;
        for (const p of m.players) if (i > 60 && dist(p, was[p.id]) < 0.1) expect(hyp(p.vx, p.vz), `player ${p.id}`).toBeLessThan(1);
        was = m.players.map((p) => ({ x: p.x, z: p.z }));
      }
    }
  });
});

describe('standing on the ball', () => {
  it('invites a tackle at every level', () => {
    for (const level of LEVELS) {
      let lost = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const m = new Match({ weather: 'sun', human: [true, false], seed, level }), p = m.players[3];
        for (let t = 0; t < 1.5; t += DT) m.step([noInput(), null]);
        m.piece = null; p.x = 0; p.z = 0; p.vx = p.vz = 0; p.kick = null;
        m.ball.p = v3(0.5, 0.13, 0); m.ball.v = v3(); m.owner = 3;
        for (let t = 0; t < 10 && m.owner < TEAM && m.lastTouch === 0 && m.phase === 'play'; t += DT) m.step([noInput(), null]);
        if (m.lastTouch === 1 || m.owner >= TEAM) lost++;
      }
      expect(lost).toBeGreaterThan(8);
    }
  }, 20000);
});

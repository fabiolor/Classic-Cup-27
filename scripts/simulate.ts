// Plays CPU vs CPU matches without graphics and reports whether football is happening.
// Usage: npm run simulate -- [matches] [level 0-2]. Work is split across CPU cores.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Match } from '../src/sim/match';
import { LEVELS } from '../src/sim/types';
const N = Number(process.argv[2] ?? 40), level = LEVELS[Number(process.argv[3] ?? 1)];
const shard = process.env.SHARD?.split('/').map(Number);
type Tally = Record<string, number>;
interface Result { tot: Tally; ev: Tally; pieces: Tally; scores: string[] }

function play(from: number, step: number): Result {
  const tot: Tally = {}, ev: Tally = {}, pieces: Tally = {}, scores: string[] = [];
  for (let s = from; s < N; s += step) {
    const m = new Match({ human: [false, false], level, seed: s + 1 });
    let guard = 0, air = false; // air: last contact was a header and nobody has controlled the ball since
    while (m.phase !== 'end' && guard++ < 120 * 600) {
      m.step();
      for (const e of m.events) {
        ev[e.kind] = (ev[e.kind] ?? 0) + 1;
        if (e.kind === 'head') { if (air) ev.rimpalloDiTesta = (ev.rimpalloDiTesta ?? 0) + 1; air = true; } else if (e.kind === 'touch' || e.kind === 'placed') air = false;
        if (e.kind === 'placed') pieces[e.text!] = (pieces[e.text!] ?? 0) + 1;
      }
      m.events.length = 0;
      if (!Number.isFinite(m.ball.p.x + m.ball.p.y + m.ball.p.z)) throw new Error(`NaN seed ${s + 1}`);
    }
    if (m.phase !== 'end') throw new Error(`stuck seed ${s + 1}`);
    for (const st of m.stats) for (const [k, v] of Object.entries(st)) tot[k] = (tot[k] ?? 0) + v;
    scores.push(m.score.join('-'));
  }
  return { tot, ev, pieces, scores };
}

if (shard) {
  process.stdout.write(JSON.stringify(play(shard[0], shard[1])));
} else {
  const t0 = Date.now(), k = Math.min(N, availableParallelism());
  const parts = await Promise.all(Array.from({ length: k }, (_, i) => new Promise<Result>((ok, ko) => {
    const c = spawn('npx', ['vite-node', 'scripts/simulate.ts', String(N), process.argv[3] ?? '1'], { env: { ...process.env, SHARD: `${i}/${k}` }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    c.on('close', (code) => (code ? ko(new Error(`shard ${i} failed`)) : ok(JSON.parse(out))));
  })));
  const avg = (f: (r: Result) => Tally) => {
    const o: Tally = {};
    for (const p of parts) for (const [key, v] of Object.entries(f(p))) o[key] = (o[key] ?? 0) + v;
    return JSON.stringify(Object.fromEntries(Object.entries(o).map(([key, v]) => [key, +(v / N).toFixed(1)])));
  };
  console.log(`${N} partite, ${level.name}, ${Date.now() - t0} ms. Medie per partita (due squadre insieme):`);
  console.log(avg((r) => r.tot));
  console.log('eventi ', avg((r) => r.ev));
  console.log('riprese', avg((r) => r.pieces));
  console.log(parts.flatMap((p) => p.scores).join(' '));
}

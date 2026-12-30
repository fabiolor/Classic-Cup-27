// How many goals a match each point of each characteristic is worth.
// Usage: npm run balance -- [matches] [cpu|human] [level 0-2]. "human" is the bot in bot.ts against the CPU.
// Teams get independent random characteristics, not 15 points, so that the effects can be told apart.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Match } from '../src/sim/match';
import { rng } from '../src/sim/math';
import { STATS, TOP, even } from '../src/sim/sheet';
import { LEVELS } from '../src/sim/types';
import { novice } from './bot';

const N = Number(process.argv[2] ?? 400), human = process.argv[3] === 'human', level = LEVELS[Number(process.argv[4] ?? 1)];
const FROM = Number(process.env.FROM ?? 1); // other seeds, for an independent sample
const shard = process.env.SHARD?.split('/').map(Number);
interface Row { a: number[]; b: number[]; goals: [number, number] }

function play(from: number, step: number): Row[] {
  const rows: Row[] = [];
  for (let s = FROM + from; s < FROM + N; s += step) {
    const r = rng(s * 7919 + 5), any = () => { const x = even(); for (const k of STATS) x[k] = Math.floor(r() * (TOP + 1)); return x; };
    const a = any(), b = any(), m = new Match({ human: [human, false], level, seed: s * 31, sheets: [a, b] }), bot = novice(s);
    while (m.phase !== 'end') { m.step([human ? bot(m) : null, null]); m.events.length = 0; }
    rows.push({ a: STATS.map((k) => a[k]), b: STATS.map((k) => b[k]), goals: m.score });
  }
  return rows;
}

/** Least squares by normal equations: coefficients and their standard errors. */
function fit(X: number[][], y: number[]) {
  const n = X[0].length, M = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)), ...Array.from({ length: n }, (_, j) => +(i === j))]);
  for (let i = 0; i < n; i++) {
    const p = M.slice(i).reduce((b, r, k) => (Math.abs(r[i]) > Math.abs(M[b][i]) ? i + k : b), i); [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i]; M[i] = M[i].map((v) => v / d);
    for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i]; M[k] = M[k].map((v, j) => v - f * M[i][j]); }
  }
  const inv = M.map((r) => r.slice(n)), Xy = Array.from({ length: n }, (_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0));
  const b = inv.map((r) => r.reduce((s, v, j) => s + v * Xy[j], 0));
  const v = X.reduce((s, r, k) => s + (y[k] - r.reduce((t, q, j) => t + q * b[j], 0)) ** 2, 0) / (X.length - n);
  return b.map((c, i) => ({ c, se: Math.sqrt(v * inv[i][i]) }));
}

if (shard) process.stdout.write(JSON.stringify(play(shard[0], shard[1])));
else {
  const k = Math.min(N, availableParallelism());
  const rows = (await Promise.all(Array.from({ length: k }, (_, i) => new Promise<Row[]>((ok, ko) => {
    const c = spawn('npx', ['vite-node', 'scripts/balance.ts', ...process.argv.slice(2)], { env: { ...process.env, SHARD: `${i}/${k}` }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    c.on('close', (code) => (code ? ko(new Error(`shard ${i} failed`)) : ok(JSON.parse(out))));
  })))).flat();
  const mean = (f: (r: Row) => number) => (rows.reduce((s, r) => s + f(r), 0) / rows.length).toFixed(2);
  console.log(`${N} partite, ${human ? `giocatore simulato contro computer, ${level.name}` : 'computer contro computer'}. Gol ${mean((r) => r.goals[0])} a ${mean((r) => r.goals[1])}, vinte ${mean((r) => +(r.goals[0] > r.goals[1]))}, pari ${mean((r) => +(r.goals[0] === r.goals[1]))}`);
  const y = rows.map((r) => r.goals[0] - r.goals[1]), show = (q: { c: number; se: number }, s = 1) => `${(q.c * s >= 0 ? '+' : '') + (q.c * s).toFixed(2)} ±${q.se.toFixed(2)}`;
  const n = STATS.length;
  console.log('Gol di differenza a partita per ogni punto (± errore standard)');
  if (human) {
    // The same point may be worth more in one pair of hands than in the other.
    const f = fit(rows.map((r) => [1, ...r.a, ...r.b]), y);
    console.table(Object.fromEntries(STATS.map((s, i) => [s, { giocatore: show(f[1 + i]), computer: show(f[1 + n + i], -1) }])));
  } else {
    const lo = (v: number) => Math.min(v - 3, 0), hi = (v: number) => Math.max(v - 3, 0);
    const f = fit(rows.map((r) => [1, ...r.a.map((v, i) => v - r.b[i])]), y), g = fit(rows.map((r) => [1, ...r.a.map((v, i) => lo(v) - lo(r.b[i])), ...r.a.map((v, i) => hi(v) - hi(r.b[i]))]), y);
    console.table(Object.fromEntries(STATS.map((s, i) => [s, { media: show(f[1 + i]), 'sotto 3': show(g[1 + i]), 'sopra 3': show(g[1 + n + i]) }])));
  }
}

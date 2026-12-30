import type { Match } from './sim/match';
import { RULES, STATS, Sheet } from './sim/sheet';

/** One finished match played by a person. Short keys never change meaning: old logs must stay readable. */
export interface Entry {
  at: string; rules: number; level: string; trial: boolean; rerolls: number; changed?: boolean; // changed: characteristics altered during play, so it proves nothing about them
  mine: number[]; theirs: number[]; // in the order of STATS
  score: [number, number]; shots: [number, number]; onTarget: [number, number]; steals: [number, number]; possession: number; passes: number; weather?: string; referee?: string;
}
const KEY = 'coppa-del-caso-partite', MAX = 1000;
let memory: Entry[] = []; // where storage is refused the log lasts as long as the page
export let kept = true;

export function all(): Entry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return memory; }
}
function save(v: Entry[]) {
  memory = v;
  try { localStorage.setItem(KEY, JSON.stringify(v)); kept = true; } catch { kept = false; }
}
export const clear = () => save([]);

export function add(m: Match, sheets: [Sheet, Sheet], trial: boolean, rerolls: number, changed = false) {
  const [a, b] = m.stats, two = (n: number) => String(n).padStart(2, '0'), d = new Date();
  const e: Entry = {
    at: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`,
    rules: RULES, level: m.level.name, trial, rerolls, changed,
    mine: STATS.map((k) => sheets[0][k]), theirs: STATS.map((k) => sheets[1][k]),
    score: [...m.score], shots: [a.shots, b.shots], onTarget: [a.onTarget, b.onTarget], steals: [a.steals, b.steals],
    possession: Math.round((100 * a.possession) / (a.possession + b.possession || 1)), passes: Math.round((100 * a.passesOk) / (a.passes || 1)), weather: m.weather.plan, referee: m.referee.kind,
  };
  save([...all(), e].slice(-MAX));
}

/** Average goal difference with a characteristic at a given range of values. */
export function average(v: Entry[], stat: number, lo: number, hi: number) {
  const w = v.filter((e) => !e.changed && e.mine[stat] >= lo && e.mine[stat] <= hi);
  return { n: w.length, diff: w.reduce((s, e) => s + e.score[0] - e.score[1], 0) / (w.length || 1) };
}

export function csv(v: Entry[]) {
  const s = (p: string) => STATS.map((k) => `${p}_${k}`);
  const head = ['at', 'rules', 'level', 'trial', 'rerolls', ...s('mine'), ...s('theirs'), 'goals', 'conceded', 'shots', 'shots_against', 'on_target', 'on_target_against', 'steals', 'steals_against', 'possession', 'passes_ok', 'changed', 'weather', 'referee'];
  return [head, ...v.map((e) => [e.at, e.rules, e.level, +e.trial, e.rerolls, ...e.mine, ...e.theirs, ...e.score, ...e.shots, ...e.onTarget, ...e.steals, e.possession, e.passes, +!!e.changed, e.weather ?? 'sun', e.referee ?? 'normal'])].map((r) => r.join(',')).join('\n');
}

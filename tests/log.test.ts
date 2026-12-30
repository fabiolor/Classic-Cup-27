import { beforeEach, expect, it, vi } from 'vitest';
import { add, all, average, clear, csv } from '../src/log';
import { Match } from '../src/sim/match';
import { even } from '../src/sim/sheet';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
});
const played = (a: number, b: number) => { const m = new Match(); m.score = [a, b]; return m; };

it('keeps finished matches with both teams and averages them by characteristic', () => {
  add(played(3, 1), [{ ...even(), attack: 5 }, even()], true, 0);
  add(played(0, 1), [{ ...even(), attack: 0 }, even()], false, 2);
  expect(all().map((e) => [e.score, e.trial, e.rerolls])).toEqual([[[3, 1], true, 0], [[0, 1], false, 2]]);
  expect(average(all(), 0, 4, 5)).toEqual({ n: 1, diff: 2 }); expect(average(all(), 0, 0, 2)).toEqual({ n: 1, diff: -1 });
  const rows = csv(all()).split('\n').map((r) => r.split(',').length);
  expect(rows).toHaveLength(3); expect(new Set(rows).size).toBe(1);
  clear(); expect(all()).toEqual([]);
});
it('survives a browser that refuses storage or holds rubbish', () => {
  store.set('coppa-del-caso-partite', '{oops'); expect(Array.isArray(all())).toBe(true);
  vi.stubGlobal('localStorage', { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
  clear(); add(played(1, 1), [even(), even()], false, 0); expect(all()).toHaveLength(1);
});

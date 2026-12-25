import { DAY, type Days } from '../../macro/candles.ts';
import type { Turn } from '../../macro/turns.ts';
import type { Anchor } from '../model.ts';
import type { KitEnv } from './hook.ts';
import { zigzag } from './stats.ts';
import { least, type Tool } from './tool.ts';

/**
 * A tool placed on the chart by itself, on the turns that stand out in what is on the screen: the start of a drawing, to be moved from there. Pure;
 * tests/kit-auto.test.mts.
 */
const when = (days: Days, day: number): number => days.from + (day + 0.5) * DAY;
export const anchorOf = (days: Days, q: Turn): Anchor => ({ t: when(days, q.day), p: q.p });
/** The days in view that have a price. */
export function inView(env: KitEnv, t0: number, t1: number): { a: number; b: number } | null {
  const d = env.days; if (!d || d.n < 10) return null; const a = Math.max(0, Math.ceil((t0 - d.from) / DAY - 0.5)), b = Math.min(d.n - 1, Math.floor((t1 - d.from) / DAY - 0.5)); return b - a >= 8 ? { a, b } : null;
}
const STEPS = [1.1, 0.8, 0.55, 0.4, 0.3, 0.22, 0.16, 0.12, 0.09, 0.07, 0.05];
/** The last `n` turns in view, one up and one down, as large as they can be and still be `n`; the first of them on `side` when it matters. */
export function lastTurns(env: KitEnv, t0: number, t1: number, n: number, side?: Turn['side']): Turn[] | null {
  const v = inView(env, t0, t1); if (!v) return null; for (const size of STEPS) { let z = zigzag(env.turns, size, v.a, v.b); if (side) while (z.length >= n && z[z.length - n]!.side !== side) z = z.slice(0, -1); if (z.length >= n) return z.slice(-n); } return null;
}
/** The last two highs and the last two lows in view, in the order the tools of two lines take them. */
export function twoAndTwo(env: KitEnv, t0: number, t1: number): Anchor[] | null {
  const v = inView(env, t0, t1), d = env.days; if (!v || !d) return null; for (const size of STEPS) { const z = zigzag(env.turns, size, v.a, v.b), h = z.filter(q => q.side === 'high').slice(-2), l = z.filter(q => q.side === 'low').slice(-2); if (h.length === 2 && l.length === 2) return [...h, ...l].map(q => anchorOf(d, q)); } return null;
}
/**
 * The latest of the great moves in view between two neighbouring turns: the last one at least a third as large as the largest. Turns that went back
 * a third as far count as its ends, or a rise that has only begun to give back would be passed over for the one before it.
 */
export function largestSwing(env: KitEnv, t0: number, t1: number): [Turn, Turn] | null {
  const v = inView(env, t0, t1), far = (z: readonly Turn[], i: number): number => Math.abs(Math.log(z[i + 1]!.p / z[i]!.p)); if (!v) return null;
  for (const size of STEPS) {
    const z = zigzag(env.turns, size, v.a, v.b); if (z.length < 2) continue; const most = Math.max(...z.slice(1).map((_, i) => far(z, i))), all = zigzag(env.turns, Math.min(size, most / 3), v.a, v.b);
    for (let i = all.length - 2; i >= 0; i--) if (far(all, i) >= most / 3) return [all[i]!, all[i + 1]!];
  }
  return null;
}
/** The latest of the great turns in view: the last one at least a third as large as the largest, and older than three days. */
export function greatTurn(env: KitEnv, t0: number, t1: number): Turn | null {
  const v = inView(env, t0, t1); if (!v) return null; let most = 0, best: Turn | null = null; const all = env.turns.filter(q => q.day >= v.a && q.day <= v.b && q.day < v.b - 3); for (const q of all) most = Math.max(most, q.size); for (const q of all) if (q.size >= most / 3 && (!best || q.day >= best.day)) best = q; return best;
}
/** From the latest great turn to the last day in view. */
export function lately(env: KitEnv, t0: number, t1: number): Anchor[] | null {
  const v = inView(env, t0, t1), q = greatTurn(env, t0, t1), d = env.days; if (!v || !q || !d || v.b - q.day < 14) return placeFor({ auto: 'range', points: 2 }, env, t0, t1); return [anchorOf(d, q), { t: when(d, v.b), p: d.c[v.b]! }];
}
/** The last `days` days in view. */
export const latest = (most: number) => (env: KitEnv, t0: number, t1: number): Anchor[] | null => { const v = inView(env, t0, t1), d = env.days; if (!v || !d) return null; const a = Math.max(v.a, v.b - most); return [{ t: when(d, a), p: d.c[a]! }, { t: when(d, v.b), p: d.c[v.b]! }]; };
/** The last close. */
export const now = (env: KitEnv): Anchor[] | null => { const d = env.days; return d && d.n ? [{ t: when(d, d.n - 1), p: d.c[d.n - 1]! }] : null; };
/** The stretch of the last years in view where the price stayed closest together for how long it did. */
export function tightest(env: KitEnv, t0: number, t1: number): Anchor[] | null {
  const v = inView(env, t0, t1), d = env.days; if (!v || !d) return null; const all = v.b - v.a + 1; let best: Anchor[] | null = null, least = Infinity;
  for (const share of [0.03, 0.05, 0.08, 0.13]) { const n = Math.max(12, Math.round(all * share)), step = Math.max(1, Math.floor(n / 14)); for (let i = Math.max(v.a, v.b - Math.round(all * 0.6)); i + n - 1 <= v.b; i += step) { let lo = Infinity, hi = 0; for (let k = i; k < i + n; k++) { lo = Math.min(lo, d.l[k]!); hi = Math.max(hi, d.h[k]!); } const wide = Math.log(hi / lo) / n ** 0.55; if (wide < least) { least = wide; best = [{ t: when(d, i), p: lo }, { t: when(d, i + n - 1), p: hi }]; } } }
  return best;
}
/**
 * The latest run of turns in view that has a shape, the larger before the smaller: what a pattern put on the chart by itself looks for, so it
 * lands on one that keeps its rules and not on whatever the last turns happen to be. Several shapes are tried in the order given.
 */
export const shaped = (...ways: readonly (readonly [number, (q: readonly Turn[]) => boolean])[]) => (env: KitEnv, t0: number, t1: number): Anchor[] | null => {
  const v = inView(env, t0, t1), d = env.days; if (!v || !d) return null; const all = Math.max(1, v.b - v.a);
  for (const [n, test] of ways) { let best: readonly Turn[] | null = null, most = -Infinity; for (const size of STEPS) { const z = zigzag(env.turns, size, v.a, v.b); for (let i = z.length - n; i >= 0; i--) { const q = z.slice(i, i + n), end = q[n - 1]!.day, score = (end - v.a) / all + 0.7 * Math.min(1, (end - q[0]!.day) / all * 4); if (score > most && test(q)) { most = score; best = q; } } } if (best) return best.map(q => anchorOf(d, q)); }
  return lastTurns(env, t0, t1, ways[0]![0])?.map(q => anchorOf(d, q)) ?? null;
};

export function placeFor(tool: Pick<Tool, 'auto' | 'points'>, env: KitEnv, t0: number, t1: number): Anchor[] | null {
  const how = tool.auto, d = env.days; if (!how || !d) return null; if (typeof how === 'function') return how(env, t0, t1); const v = inView(env, t0, t1); if (!v) return null;
  if (how === 'range') { const n = Math.max(20, Math.round((v.b - v.a) * 0.4)), a = Math.max(v.a, v.b - n); return [{ t: when(d, a), p: d.c[a]! }, { t: when(d, v.b), p: d.c[v.b]! }]; }
  if (how === 'swing') return largestSwing(env, t0, t1)?.map(q => anchorOf(d, q)) ?? null;
  if (how === 'point') { const q = greatTurn(env, t0, t1); return q ? [anchorOf(d, q)] : null; }
  return lastTurns(env, t0, t1, least(tool as Tool))?.map(q => anchorOf(d, q)) ?? null;
}

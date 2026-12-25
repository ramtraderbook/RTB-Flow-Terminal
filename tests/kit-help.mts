import { DAY, type Days } from '../src/app/macro/candles.ts';
import { turnsOf } from '../src/app/macro/turns.ts';
import type { Projection } from '../src/app/draw/geometry.ts';
import type { KitEnv } from '../src/app/draw/kit/hook.ts';

/** Shared by the toolbox's tests: a made-up history, and a plot of some of it. */
export const FROM = Date.UTC(2016, 0, 1), when = (day: number): number => FROM + (day + 0.5) * DAY;
export function dice(seed: number): () => number { let s = seed; return () => { s = s * 16807 % 2147483647; return s / 2147483647; }; }
/** Days from closes: each opens at the close before and reaches `reach` of a growth past both. */
export function daysOf(c: readonly number[], reach = 0.012, seed = 5): Days {
  const n = c.length, r = dice(seed), o = Float64Array.from(c, (_, i) => c[Math.max(0, i - 1)]!), h = o.map((x, i) => Math.max(x, c[i]!) * Math.exp(reach * r())), l = o.map((x, i) => Math.min(x, c[i]!) * Math.exp(-reach * r()));
  return { from: FROM, n, o, h, l, c: Float64Array.from(c), v: Float64Array.from(c, () => 1e6 * (0.5 + r())) };
}
export function walk(n: number, seed: number, step = 0.04, drift = 0.0006): number[] { const r = dice(seed), out = [500]; for (let i = 1; i < n; i++) out.push(out[i - 1]! * Math.exp(drift + step * (r() + r() + r() - 1.5))); return out; }
export const envOf = (days: Days, coin = 'BTC'): KitEnv => ({ coin, days, turns: turnsOf(days, 0.08), now: days.from + days.n * DAY, cost: null });
export function plotOf(days: Days, log: boolean, d0 = 0, d1 = days.n): Projection {
  const w = 1200, h = 700, t0 = days.from + d0 * DAY, t1 = days.from + d1 * DAY, f = log ? Math.log : (p: number): number => p, g = log ? Math.exp : (v: number): number => v; let lo = Infinity, hi = 0;
  for (let i = Math.max(0, d0); i < Math.min(days.n, d1); i++) { lo = Math.min(lo, days.l[i]!); hi = Math.max(hi, days.h[i]!); } const a = f(lo), b = f(hi);
  return { w, h, x: t => (t - t0) / (t1 - t0) * w, t: x => t0 + x / w * (t1 - t0), y: p => (b - f(p)) / (b - a) * h, p: y => g(b - y / h * (b - a)) };
}

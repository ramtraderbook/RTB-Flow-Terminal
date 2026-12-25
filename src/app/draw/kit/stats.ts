import { DAY, type Days } from '../../macro/candles.ts';
import type { Turn } from '../../macro/turns.ts';

/**
 * What the tools count in a coin's history. Every count here is of separate occasions, not of days, and nothing looks past the last day it is
 * given. Pure; tests/kit-stats.test.mts.
 */
const nears = new WeakMap<Days, number>();
const logs = new WeakMap<Days, Float64Array>();
/** The closes in growth (their logarithms), made once for a history. */
export function logOf(days: Days): Float64Array { let a = logs.get(days); if (!a) logs.set(days, a = Float64Array.from(days.c, Math.log)); return a; }

/** How near is near for this coin: half the usual spread between a day's high and low over its last two years, as a growth. */
export function nearOf(days: Days): number {
  const held = nears.get(days); if (held !== undefined) return held;
  const all: number[] = []; for (let i = Math.max(0, days.n - 730); i < days.n; i++) { const r = Math.log(days.h[i]! / days.l[i]!); if (r > 0) all.push(r); }
  all.sort((a, b) => a - b); const v = Math.max(0.004, Math.min(0.05, (all[all.length >> 1] ?? 0.03) / 2)); nears.set(days, v); return v;
}

/** The turns at a price that moves with time, within `near` of it, between two days: each is one touch. */
export function touchesOf(turns: readonly Turn[], days: Days, price: (t: number) => number, d0: number, d1: number, near: number, least = 0.08): Turn[] {
  const out: Turn[] = [];
  for (const q of turns) { if (q.day < d0 || q.day > d1 || q.size < least) continue; const p = price(days.from + (q.day + 0.5) * DAY); if (p > 0 && Math.abs(Math.log(q.p / p)) <= near) out.push(q); }
  return out;
}

/** The highs and lows one after another, each the farthest between its neighbours: the turns of at least `size`, thinned until they alternate. */
export function zigzag(turns: readonly Turn[], size: number, d0 = 0, d1 = Infinity): Turn[] {
  const out: Turn[] = [];
  for (const q of turns) {
    if (q.size < size || q.day < d0 || q.day > d1) continue; const last = out[out.length - 1];
    if (!last || last.side !== q.side) { out.push(q); continue; }
    if (q.side === 'high' ? q.p >= last.p : q.p <= last.p) out[out.length - 1] = q;
  }
  return out;
}

/** The share of closes between two prices from day `d0` to day `d1`, and how many days that was. */
export function shareWithin(days: Days, lo: (t: number) => number, hi: (t: number) => number, d0: number, d1: number): { share: number; of: number } {
  let n = 0, all = 0; for (let i = Math.max(0, d0); i <= Math.min(days.n - 1, d1); i++) { const at = days.from + (i + 0.5) * DAY, a = lo(at), b = hi(at), c = days.c[i]!; all++; if (c >= Math.min(a, b) && c <= Math.max(a, b)) n++; }
  return { share: all ? n / all : NaN, of: all };
}

/** The line through `f(close)` by least squares over days `a` to `b`: `f` at day `i` is `at + k × (i - a)`, how much is left unsaid (`spread`), and how much of it all the line says (`fit`). */
export function regression(days: Days, a: number, b: number, f: (p: number) => number): { at: number; k: number; spread: number; fit: number; rest: Float64Array } | null {
  const n = b - a + 1; if (n < 3 || a < 0 || b >= days.n) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0; for (let i = 0; i < n; i++) { const y = f(days.c[a + i]!); sx += i; sy += y; sxx += i * i; sxy += i * y; syy += y * y; }
  const k = (n * sxy - sx * sy) / (n * sxx - sx * sx), at = (sy - k * sx) / n, rest = new Float64Array(n); let left = 0;
  for (let i = 0; i < n; i++) { rest[i] = f(days.c[a + i]!) - at - k * i; left += rest[i]! ** 2; }
  const all = syy - sy * sy / n; return { at, k, spread: Math.sqrt(left / n), fit: all > 0 ? 1 - left / all : 0, rest };
}

/**
 * The narrowest pair of parallel lines that holds every high and low from day `a` to `b` on `f`: one of them lies along an edge of the hull of
 * the highs or of the lows. `k`, its slope a day; `lo` and `hi`, both lines' height at day `a`.
 */
export function narrowest(days: Days, a: number, b: number, f: (p: number) => number): { k: number; lo: number; hi: number } | null {
  const n = b - a + 1; if (n < 3 || a < 0 || b >= days.n) return null;
  const hull = (y: (i: number) => number): number[] => { const s: number[] = []; for (let i = 0; i < n; i++) { while (s.length > 1) { const p = s[s.length - 2]!, q = s[s.length - 1]!; if ((y(q) - y(p)) * (i - p) <= (y(i) - y(p)) * (q - p)) s.pop(); else break; } s.push(i); } return s; };
  const up = (i: number): number => f(days.h[a + i]!), dn = (i: number): number => -f(days.l[a + i]!), top = hull(up), foot = hull(dn), slopes: number[] = [];
  for (let i = 1; i < top.length; i++) slopes.push((up(top[i]!) - up(top[i - 1]!)) / (top[i]! - top[i - 1]!)); for (let i = 1; i < foot.length; i++) slopes.push(-(dn(foot[i]!) - dn(foot[i - 1]!)) / (foot[i]! - foot[i - 1]!));
  let best: { k: number; lo: number; hi: number } | null = null;
  for (const k of slopes) { let hi = -Infinity, lo = Infinity; for (const i of top) hi = Math.max(hi, up(i) - k * i); for (const i of foot) lo = Math.min(lo, -dn(i) - k * i); if (!best || hi - lo < best.hi - best.lo) best = { k, lo, hi }; }
  return best;
}

/** A small generator with a seed: a count against luck says the same each time it is looked at. */
export function random(seed: number): () => number { let s = seed >>> 0; return () => { s = s + 0x6d2b79f5 | 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }

/**
 * How often the price has moved by `move` (a growth, with its sign) or more within `within` days: on what share of all starting days, and on how
 * many separate occasions (a new one counts only once the last has ended). `until`: only what was over by that day.
 */
export function oftenOf(days: Days, move: number, within: number, until = days.n - 1): { share: number; times: number; starts: number } {
  let hit = 0, all = 0, times = 0, free = 0; const w = Math.max(1, Math.round(within)), up = move >= 0, need = Math.abs(move), queue: number[] = [];
  // The farthest price of the next `w` days, kept in a queue that only ever holds candidates in order.
  const far = (i: number): number => up ? Math.log(days.h[i]!) : -Math.log(days.l[i]!); let q0 = 0;
  for (let i = until; i >= 0; i--) {
    if (i + w <= until) { while (q0 < queue.length && queue[q0]! > i + w) q0++; const m = q0 < queue.length ? far(queue[q0]!) - (up ? 1 : -1) * Math.log(days.c[i]!) : -Infinity; all++; if (m >= need) { hit++; if (free === 0 || i + w < free) { times++; free = i; } } }
    while (queue.length > q0 && far(queue[queue.length - 1]!) <= far(i)) queue.pop(); queue.push(i);
  }
  return { share: all ? hit / all : NaN, times, starts: all };
}

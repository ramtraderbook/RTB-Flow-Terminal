/**
 * The running figures behind the Macro view's lines and gauges. Every one of them answers for a day from that day and the days before it alone,
 * never from what came later, so the view can be cut at any day of the past and show what was known then. A day without enough history is NaN.
 * Pure; tests/macro-math.test.mts.
 */

/** The average of the last `n` values. A hole (NaN) empties the average until it has left the window. */
export function sma(a: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(a.length).fill(NaN); let sum = 0, holes = 0;
  for (let i = 0; i < a.length; i++) {
    const v = a[i]!; if (Number.isFinite(v)) sum += v; else holes++;
    if (i >= n) { const u = a[i - n]!; if (Number.isFinite(u)) sum -= u; else holes--; }
    if (i >= n - 1 && holes === 0) out[i] = sum / n;
  }
  return out;
}

/** The exponential average over `n` values, begun on the plain average of the first `n`. */
export function ema(a: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(a.length).fill(NaN), k = 2 / (n + 1); let e = NaN, seen = 0, sum = 0;
  for (let i = 0; i < a.length; i++) {
    const v = a[i]!; if (!Number.isFinite(v)) { out[i] = e; continue; }
    if (seen < n) { sum += v; seen++; if (seen === n) e = sum / n; } else e += k * (v - e);
    out[i] = e;
  }
  return out;
}

/** Wilder's relative strength over `n` values, 0 to 100. */
export function rsi(a: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(a.length).fill(NaN); let up = 0, down = 0;
  for (let i = 1; i < a.length; i++) {
    const d = a[i]! - a[i - 1]!, u = Math.max(0, d), w = Math.max(0, -d);
    if (i <= n) { up += u / n; down += w / n; } else { up += (u - up) / n; down += (w - down) / n; }
    if (i >= n) out[i] = up + down > 0 ? 100 * up / (up + down) : 50;
  }
  return out;
}

/** `a` divided by `b`, day by day. */
export function ratio(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const out = new Float64Array(Math.min(a.length, b.length));
  for (let i = 0; i < out.length; i++) { const v = a[i]! / b[i]!; out[i] = Number.isFinite(v) ? v : NaN; }
  return out;
}
export function times(a: ArrayLike<number>, k: number): Float64Array { return Float64Array.from({ length: a.length }, (_, i) => a[i]! * k); }

/** How far below the highest high so far each close stands: 0 at the high, -0.5 at half of it. */
export function fallFromHigh(h: ArrayLike<number>, c: ArrayLike<number>): Float64Array {
  const out = new Float64Array(c.length); let top = -Infinity;
  for (let i = 0; i < c.length; i++) { top = Math.max(top, h[i]!); out[i] = c[i]! / top - 1; }
  return out;
}

/** A year's swing: the spread of the last `n` daily moves, as a share a year. */
export function swing(c: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(c.length).fill(NaN), m = new Float64Array(c.length); let s = 0, q = 0;
  for (let i = 1; i < c.length; i++) {
    const v = Math.log(c[i]! / c[i - 1]!); m[i] = v; s += v; q += v * v;
    if (i > n) { const u = m[i - n]!; s -= u; q -= u * u; }
    if (i >= n) out[i] = Math.sqrt(Math.max(0, (q - s * s / n) / (n - 1)) * 365);
  }
  return out;
}

/**
 * Where each value stood among all values up to its day: 0 the lowest so far, 1 the highest, from the `least`-th value on. The day itself counts
 * half, as do values equal to it, so a reading that has never moved is in the middle.
 */
export function standing(a: ArrayLike<number>, least = 365): Float64Array {
  const n = a.length, out = new Float64Array(n).fill(NaN), order: number[] = [];
  for (let i = 0; i < n; i++) if (Number.isFinite(a[i]!)) order.push(i);
  order.sort((x, y) => a[x]! - a[y]!);
  // Each distinct value's place, then a tree of counts (Fenwick) filled a day at a time.
  const place = new Int32Array(n); let places = 0;
  order.forEach((i, k) => { if (k === 0 || a[i]! !== a[order[k - 1]!]!) places++; place[i] = places; });
  const tree = new Int32Array(places + 1), upTo = (p: number): number => { let s = 0; for (; p > 0; p -= p & -p) s += tree[p]!; return s; };
  let seen = 0;
  for (let i = 0; i < n; i++) {
    const p = place[i]!; if (!p) continue;
    for (let q = p; q <= places; q += q & -q) tree[q]!++;
    seen++;
    if (seen >= least) { const under = upTo(p - 1), same = upTo(p) - under; out[i] = (under + same / 2) / seen; }
  }
  return out;
}

/**
 * The day whose figure stands for `day`: that one, or at the newest end of a series the last one known, a few days back at most. An on-chain
 * figure of the day under way comes after the day's price, and not at all without a connection.
 */
export function knownDay(a: ArrayLike<number>, day: number, back = 10): number {
  if (day < a.length - back) return day;
  for (let i = day; i >= 0 && i >= day - back; i--) if (Number.isFinite(a[i])) return i;
  return day;
}
/** The last value that is a number, and its place, or null. */
export function lastOf(a: ArrayLike<number>, from = a.length - 1): { i: number; v: number } | null {
  for (let i = Math.min(from, a.length - 1); i >= 0; i--) if (Number.isFinite(a[i]!)) return { i, v: a[i]! };
  return null;
}

/**
 * A coin's whole history as the Macro view holds it: one row a day in columns, and the weeks and months added up from the days in the page, so
 * nothing but the days is ever fetched and the three always agree. Pure; tests/macro-candles.test.mts.
 */
export const DAY = 86_400_000;

/** Days one after another, none missing: day `i` starts at `from + i * DAY` (UTC). */
export interface Days { readonly from: number; readonly n: number; readonly o: Float64Array; readonly h: Float64Array; readonly l: Float64Array; readonly c: Float64Array; readonly v: Float64Array }

export type Grain = 'day' | 'week' | 'month';
export const GRAINS: readonly Grain[] = ['day', 'week', 'month'];
/** How long a candle of each length is on average, for the room it takes on the screen. */
export const GRAIN_MS: Readonly<Record<Grain, number>> = { day: DAY, week: 7 * DAY, month: 30.4375 * DAY };

/** Candles of one length: when each starts and ends, its prices, the days it is made of, and on which of them its high and its low were made. */
export interface Bars {
  readonly grain: Grain; readonly n: number;
  readonly t: Float64Array; readonly end: Float64Array;
  readonly o: Float64Array; readonly h: Float64Array; readonly l: Float64Array; readonly c: Float64Array; readonly v: Float64Array;
  readonly first: Int32Array; readonly last: Int32Array; readonly highDay: Int32Array; readonly lowDay: Int32Array;
}

export const emptyDays = (): Days => ({ from: 0, n: 0, o: new Float64Array(0), h: new Float64Array(0), l: new Float64Array(0), c: new Float64Array(0), v: new Float64Array(0) });

/** Where the candle holding `t` starts: the day, the week from its Monday (as exchanges count weeks) or the calendar month, all in UTC. */
export function startOf(t: number, grain: Grain): number {
  const day = Math.floor(t / DAY) * DAY;
  if (grain === 'day') return day;
  // 1 January 1970 was a Thursday: three days after a Monday.
  if (grain === 'week') return day - (((day / DAY + 3) % 7) + 7) % 7 * DAY;
  const d = new Date(day);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
/** Where the candle that starts at `start` ends. */
export function endOf(start: number, grain: Grain): number {
  if (grain === 'day') return start + DAY;
  if (grain === 'week') return start + 7 * DAY;
  const d = new Date(start);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/** The day `t` falls on, as its place in the days (it may lie before the first or after the last). */
export const dayAt = (days: Pick<Days, 'from'>, t: number): number => Math.floor((t - days.from) / DAY);

/** The days up to and with the one holding `t`: what was known at that day's end. The columns are shared, not copied. */
export const daysUntil = (days: Days, t: number): Days => firstDays(days, dayAt(days, t) + 1);
/** The first so many of the days. */
export function firstDays(days: Days, count: number): Days {
  const n = Math.max(0, Math.min(days.n, count));
  if (n === days.n) return days;
  const cut = (a: Float64Array): Float64Array => a.subarray(0, n);
  return { from: days.from, n, o: cut(days.o), h: cut(days.h), l: cut(days.l), c: cut(days.c), v: cut(days.v) };
}

/** The days added up into candles. */
export function barsOf(days: Days, grain: Grain): Bars {
  const most = grain === 'day' ? days.n : grain === 'week' ? Math.ceil(days.n / 7) + 1 : Math.ceil(days.n / 28) + 1;
  const f = (): Float64Array => new Float64Array(most), k = (): Int32Array => new Int32Array(most);
  const t = f(), end = f(), o = f(), h = f(), l = f(), c = f(), v = f(), first = k(), last = k(), highDay = k(), lowDay = k();
  let n = -1, until = -Infinity;
  for (let i = 0; i < days.n; i++) {
    const at = days.from + i * DAY;
    if (at >= until) {
      n++; const start = startOf(at, grain); until = endOf(start, grain);
      t[n] = start; end[n] = until; o[n] = days.o[i]!; h[n] = days.h[i]!; l[n] = days.l[i]!; first[n] = highDay[n] = lowDay[n] = i;
    } else {
      if (days.h[i]! > h[n]!) { h[n] = days.h[i]!; highDay[n] = i; }
      if (days.l[i]! < l[n]!) { l[n] = days.l[i]!; lowDay[n] = i; }
    }
    c[n] = days.c[i]!; v[n]! += days.v[i]!; last[n] = i;
  }
  n++;
  const cut = (a: Float64Array): Float64Array => a.subarray(0, n), cutK = (a: Int32Array): Int32Array => a.subarray(0, n);
  return { grain, n, t: cut(t), end: cut(end), o: cut(o), h: cut(h), l: cut(l), c: cut(c), v: cut(v), first: cutK(first), last: cutK(last), highDay: cutK(highDay), lowDay: cutK(lowDay) };
}

/** The candle that holds `t`, or -1 before the first and after the last. */
export function barAt(bars: Bars, t: number): number {
  let lo = 0, hi = bars.n - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (t < bars.t[mid]!) hi = mid - 1; else if (t >= bars.end[mid]!) lo = mid + 1; else return mid; }
  return -1;
}

/**
 * The days with newer ones put on: `rows` are [start, open, high, low, close, dollars traded], oldest first. A day already held is replaced (the
 * one under way moves), the next ones are added; a hole between the last day held and the first new one stands still at the last close, so a
 * day's place stays its date. Rows from before the last day held are left alone: what is in the file has settled.
 */
export function withNewer(days: Days, rows: readonly (readonly number[])[]): Days {
  const fresh = rows.filter(r => r.length >= 5 && r.slice(0, 5).every(Number.isFinite) && r[1]! > 0 && r[3]! > 0 && r[4]! > 0 && r[2]! >= Math.max(r[1]!, r[4]!) && r[3]! <= Math.min(r[1]!, r[4]!) && r[0]! % DAY === 0 && dayAt(days, r[0]!) >= days.n - 1);
  if (!fresh.length || !days.n) return days;
  const n = Math.max(days.n, dayAt(days, fresh[fresh.length - 1]![0]!) + 1);
  if (n - days.n > 4000) return days;
  const grow = (a: Float64Array): Float64Array => { const b = new Float64Array(n); b.set(a); return b; };
  const o = grow(days.o), h = grow(days.h), l = grow(days.l), c = grow(days.c), v = grow(days.v), given = new Set<number>();
  for (const r of fresh) { const i = dayAt(days, r[0]!); o[i] = r[1]!; h[i] = r[2]!; l[i] = r[3]!; c[i] = r[4]!; v[i] = Number.isFinite(r[5]) ? r[5]! : 0; given.add(i); }
  for (let i = days.n; i < n; i++) if (!given.has(i)) { o[i] = h[i] = l[i] = c[i] = c[i - 1]!; v[i] = 0; }
  return { from: days.from, n, o, h, l, c, v };
}

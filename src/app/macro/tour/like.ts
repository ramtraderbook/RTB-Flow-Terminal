import type { Days } from '../candles.ts';

/**
 * Days like today: earlier days on which the price stood about as far under its high as it does now. Whether the low of that fall was still ahead
 * on such a day, or already behind it, is known only once the price has made a new high, so a fall still under way is not counted. The days of one
 * fall are one story told many times over: how many falls there are is always said beside how many days. Pure; tests/macro-like.test.mts.
 */
export interface Fall { /** The day of the high it fell from, of its lowest price, and of the first higher high after it. */ readonly high: number; readonly low: number; readonly over: number; /** How far it went under the high at its lowest, 0 to 1. */ readonly depth: number }
export interface LikeDay { readonly day: number; readonly fall: Fall; /** How far the close stood under the high, 0 to 1. */ readonly under: number; /** The low of its fall was still to come. */ readonly ahead: boolean }
export interface Like { /** How far under the high the days were looked for. */ readonly under: number; /** That is where the price stands now (else a depth of the tour's own). */ readonly today: boolean; readonly days: readonly LikeDay[]; readonly falls: number; readonly ahead: number }

/** Every fall that is over: from a high, down by at least `least`, to a new high. */
export function fallsOf(days: Days, least = 0.2): Fall[] {
  const out: Fall[] = []; let high = 0, low = 0;
  for (let i = 1; i < days.n; i++) {
    if (days.h[i]! > days.h[high]!) { const depth = 1 - days.l[low]! / days.h[high]!; if (low > high && depth >= least) out.push({ high, low, over: i, depth }); high = low = i; }
    else if (days.l[i]! < days.l[low]!) low = i;
  }
  return out;
}

/** How far the last close is under the highest price there was, and the day of that price. */
export function underNow(days: Days): { under: number; high: number } {
  let high = 0; for (let i = 1; i < days.n; i++) if (days.h[i]! > days.h[high]!) high = i;
  return { high, under: days.n ? Math.max(0, 1 - days.c[days.n - 1]! / days.h[high]!) : 0 };
}

/** A price this near its high has no fall to speak of: the days are then looked for at half the high. */
const SHALLOW = 0.2, INSTEAD = 0.5;
/** Fewer of them than this are no choice. */
const FEWEST = 30;
/** The days that closed within `within` of where today's close stands under its high, once there was half a year to have a high in. */
export function daysLike(days: Days, within = 0.05, first = 180): Like {
  const now = underNow(days).under, own = now >= SHALLOW ? daysAt(days, now, true, within, first) : null;
  return own && own.days.length >= FEWEST ? own : daysAt(days, INSTEAD, false, within, first);
}
function daysAt(days: Days, under: number, today: boolean, within: number, first: number): Like {
  const out: LikeDay[] = []; let falls = 0;
  for (const f of fallsOf(days)) {
    const top = days.h[f.high]!, was = out.length;
    for (let d = Math.max(first, f.high + 1); d < f.over; d++) { const u = 1 - days.c[d]! / top; if (Math.abs(u - under) <= within) out.push({ day: d, fall: f, under: u, ahead: d < f.low }); }
    if (out.length > was) falls++;
  }
  return { under, today, days: out, falls, ahead: out.reduce((n, q) => n + (q.ahead ? 1 : 0), 0) };
}

/**
 * One of them by chance: first a fall, each as likely as the next, so a long one is not shown time and again; then the side of its low, each as likely
 * as the other, because a price falls fast and recovers slowly: drawn from all days alike, "behind" would be right three times in four, and nobody
 * would have to look at the chart; then a day on that side. `not`: days shown already, whose falls wait until every other one has had its turn.
 */
export function pickDay(like: Like, random: () => number, not: readonly number[] = []): LikeDay | null {
  const one = <T>(of: readonly T[]): T | undefined => of[Math.min(of.length - 1, Math.floor(random() * of.length))], left = like.days.filter(q => !not.includes(q.day)), days = left.length ? left : like.days;
  const falls = [...new Set(days.map(q => q.fall))], times = (f: Fall): number => like.days.filter(q => q.fall === f && not.includes(q.day)).length, least = Math.min(...falls.map(times)), fall = one(falls.filter(f => times(f) === least));
  const its = days.filter(q => q.fall === fall), ahead = random() < 0.5, side = its.filter(q => q.ahead === ahead); return one(side.length ? side : its) ?? null;
}

/**
 * The lowest price after a day and before the next higher high, and how far under that day's close it was: null where it never went lower. It is not
 * the same as the low of the fall: with that one behind, the price has still gone a long way under many a day.
 */
export function lowestAfter(days: Days, { day, fall }: LikeDay): { day: number; share: number } | null {
  let low = -1; for (let i = day + 1; i < fall.over; i++) if (low < 0 || days.l[i]! < days.l[low]!) low = i;
  const share = low < 0 ? 0 : 1 - days.l[low]! / days.c[day]!; return share > 0 ? { day: low, share } : null;
}

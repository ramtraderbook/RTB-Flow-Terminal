import type { Days } from './candles.ts';

/**
 * What a reading's extremes were followed by, told as cases and not as a rate: each stretch of days the reading stood among the highest (or the
 * lowest) twentieth of all its days so far is one case, whatever its length, because the days within it are one event. Cases before the day the
 * rule was published are hindsight: it was made knowing them. Pure; tests/macro-record.test.mts.
 */
export interface Case {
  /** The first day of the stretch, how many of its days were extreme, and the price that first day. */
  readonly day: number; readonly days: number; readonly price: number;
  /** The price a year after the first day against the price then; NaN while that year is not over. */
  readonly after: number;
  readonly known: boolean;
}
/** Days apart at which two extreme spells are still one. */
export const APART = 60;

export function casesOf(place: ArrayLike<number>, days: Days, side: 'high' | 'low', since: number, until = days.n, after = 365): Case[] {
  const out: { day: number; days: number; last: number }[] = [];
  for (let i = 0; i < until; i++) {
    const p = place[i]!; if (!(side === 'high' ? p >= 0.95 : p <= 0.05)) continue;
    const last = out[out.length - 1];
    if (last && i - last.last <= APART) { last.last = i; last.days++; } else out.push({ day: i, days: 1, last: i });
  }
  return out.map(c => ({ day: c.day, days: c.days, price: days.c[c.day]!, after: c.day + after < until ? days.c[c.day + after]! / days.c[c.day]! - 1 : NaN, known: since >= 0 && c.day >= since }));
}

/** On how many of its days the price closed above a line, and of how many. */
export function daysAbove(line: ArrayLike<number>, c: ArrayLike<number>, by = 1): { above: number; of: number } {
  let above = 0, of = 0;
  for (let i = 0; i < Math.min(line.length, c.length); i++) { const v = line[i]! * by; if (!Number.isFinite(v)) continue; of++; if (c[i]! > v) above++; }
  return { above, of };
}

/** Multiples a pulled line comes to rest on where it is let go beside one. */
export const RESTS: readonly number[] = [0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.5, 1.6, 2, 2.4, 2.5, 3, 4, 5, 6, 7, 8, 10, 12, 15, 16, 20, 24, 25, 30, 32, 40, 48, 50, 60, 64, 80, 100, 128, 150, 200, 256, 300, 400, 500];
export function restOf(by: number, near = 0.018): number {
  let best = by, off = near; for (const r of RESTS) { const d = Math.abs(Math.log(by / r)); if (d < off) { off = d; best = r; } }
  return best === by ? Number(by.toPrecision(4)) : best;
}

/**
 * How long a price or a reading stayed on one side of a line, told day by day with nothing but what was known on each of them (streak-card.ts). A stretch
 * begins on the first day beyond the line and is over once it has been back for `BACK` days in a row: a short way back ends nothing, and its days are not
 * counted. A stretch of less than `LEAST` days is a flicker, left out of what others are compared with.
 */
export const BACK = 30, LEAST = 5;
export type Side = 'below' | 'above';
/** A reading by day, and what it is measured against: a line's own values, or one level for all days. NaN where there is none. */
export type ByDay = (day: number) => number;
/** The first and the last day beyond the line, and how many there were between them. */
export interface Stretch { readonly from: number; readonly to: number; readonly days: number }

export const isBeyond = (read: ByDay, line: ByDay, side: Side) => (day: number): boolean => side === 'below' ? read(day) < line(day) : read(day) > line(day);

export function stretchesOf(beyond: (day: number) => boolean, n: number): Stretch[] {
  const out: Stretch[] = []; let from = -1, to = -1, days = 0;
  for (let i = 0; i < n; i++) {
    if (!beyond(i)) continue; if (from >= 0 && i - to > BACK) { out.push({ from, to, days }); from = -1; days = 0; }
    if (from < 0) from = i; to = i; days++;
  }
  if (from >= 0) out.push({ from, to, days }); return out;
}

/** On how many of the first `n` days a reading stood under its line, and on how many over it. */
export function countsOf(read: ByDay, line: ByDay, n: number): { below: number; above: number } {
  let below = 0, above = 0; for (let i = 0; i < n; i++) { const a = read(i), b = line(i); if (a < b) below++; else if (a > b) above++; } return { below, above };
}
/** The side it was on less often. */
export const rarerSide = (c: { readonly below: number; readonly above: number }): Side => c.below <= c.above ? 'below' : 'above';
/** The same where it was there on a third of the days at most. Null for a line the price is often on either side of, as an average is: there the side of the day itself counts. */
export const rareSide = (c: { readonly below: number; readonly above: number }): Side | null => 3 * Math.min(c.below, c.above) <= c.below + c.above ? rarerSide(c) : null;

/** What there is to say of a line on a day. */
export interface Streak {
  readonly side: Side;
  /** The stretch the day is in: its days so far, and for how long it has been back (0: it is beyond the line). Set apart, what came later: all its days, and whether it is over. Null where none is under way. */
  readonly now: { readonly stretch: Stretch; readonly days: number; readonly back: number; readonly all: number; readonly over: boolean } | null;
  /** The stretches that were over by that day, flickers left out, the oldest first; and the last day it had been beyond the line, -1: never. */
  readonly before: readonly Stretch[]; readonly last: number;
}
export function streakOn(read: ByDay, line: ByDay, side: Side, day: number, n: number): Streak {
  const beyond = isBeyond(read, line, side), list = stretchesOf(beyond, n); let k = -1, last = -1; while (k + 1 < list.length && list[k + 1]!.from <= day) k++;
  if (k >= 0) { last = Math.min(day, list[k]!.to); while (!beyond(last)) last--; }
  const own = k >= 0 && day - last < BACK ? list[k]! : null; let days = 0; if (own) for (let i = own.from; i <= last; i++) if (beyond(i)) days++;
  return { side, now: own ? { stretch: own, days, back: day - last, all: own.days, over: n - 1 - own.to >= BACK } : null, before: list.slice(0, own ? k : k + 1).filter(s => s.days >= LEAST), last };
}

/** The middle one of some lengths: one very long stretch would pull an average away from what is usual. */
export function middleOf(days: readonly number[]): number { const a = [...days].sort((p, q) => p - q), k = a.length >> 1; return a.length % 2 ? a[k]! : Math.round((a[k - 1]! + a[k]!) / 2); }

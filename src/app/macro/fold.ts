import { DAY, dayAt, type Days } from './candles.ts';

/**
 * Fold: the history cut at its halvings, its tops, its lows or a member's Value signals and the pieces laid over each other from a common start, each as a multiple of
 * the price it started at. Where the pieces are cut at tops and lows the cuts were only known afterwards, and the view says so. Pure;
 * tests/macro-fold.test.mts.
 */
export type FoldBy = 'halving' | 'top' | 'low' | 'value';
export const FOLDS: readonly FoldBy[] = ['halving', 'top', 'low', 'value'];

/** The days on which Bitcoin's new coins a block halved. */
export const HALVINGS: readonly number[] = [Date.UTC(2012, 10, 28), Date.UTC(2016, 6, 9), Date.UTC(2020, 4, 11), Date.UTC(2024, 3, 20)];

/** One piece: the year it is called by, the day it starts and its length, and its price against its start's on each day. */
export interface Piece { readonly year: number; readonly from: number; readonly n: number; readonly k: Float64Array; readonly now: boolean }

/**
 * The pieces from each cut to the next. `turned` cuts end the piece before them; the last runs to the last day held. A cut before the first day
 * held is left out.
 */
export function piecesOf(days: Days, cuts: readonly number[], priceAt: (day: number, first: boolean) => number = d => days.c[d]!): Piece[] {
  const at = cuts.map(t => dayAt(days, t)).filter(d => d >= 0 && d < days.n).sort((a, b) => a - b), out: Piece[] = [];
  at.forEach((d, i) => {
    const end = at[i + 1] ?? days.n, n = end - d, base = priceAt(d, true), k = new Float64Array(n);
    if (n < 2 || !(base > 0)) return;
    for (let j = 0; j < n; j++) k[j] = j === 0 ? 1 : days.c[d + j]! / base;
    out.push({ year: new Date(days.from + d * DAY).getUTCFullYear(), from: d, n, k, now: i === at.length - 1 });
  });
  return out;
}

/**
 * The market's great tops or lows: from a top price fell by at least `fall` (0.7 is a fall of 70 %) before it made a new high. The last of them
 * may still be under way: a top counts once the fall has happened, a low once a new high has been made after it, or as the lowest so far.
 */
export function cyclesOf(days: Days, fall = 0.7): { tops: number[]; lows: number[] } {
  const tops: number[] = [], lows: number[] = []; let top = 0, low = 0, fell = false;
  for (let i = 1; i < days.n; i++) {
    if (days.h[i]! > days.h[top]!) { if (fell) { tops.push(top); lows.push(low); } top = low = i; fell = false; continue; }
    if (days.l[i]! < days.l[low]!) low = i;
    if (days.l[low]! <= days.h[top]! * (1 - fall)) fell = true;
  }
  if (fell) { tops.push(top); lows.push(low); }
  return { tops, lows };
}

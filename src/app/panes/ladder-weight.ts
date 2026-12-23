/**
 * The order book's bar lengths on a phone (Karl, 2026-12-22: zoomed out, "only the center has huge columns and then everything else is
 * completely flat ... maybe we need some weight ... that allows you to see useful walls"). Most books list only their prices near the market, so a
 * row far from it holds a small part of what one beside it does, and on one scale for all of them no wall out there shows. By distance, a row is
 * measured against what is usual as far from the price as it stands: a bar that stands out is more than its neighbours hold, wherever it is. The
 * lengths alone change; every figure says what rests there.
 */
export type LadderLength = 'distance' | 'size';
export const readLadderLength = (saved: unknown): LadderLength => saved === 'size' ? 'size' : 'distance';

/**
 * How much of the fall with distance is taken out: 1 would draw a usual row the same length everywhere; a little less leaves the middle
 * its lead, so the book still looks like one.
 */
export const DISTANCE_SHARE = 0.85;
/** The most a row is lengthened: past it a book has all but ended, and a few leftover orders are not a wall. */
export const WEIGHT_MAX = 60;

/** The rows' sizes and where they are: `value(bin)` is what the row's own side holds, `near` the price's row, [lo, hi] the rows judged. */
export interface WeightRows { value: (bin: number) => number; near: number; lo: number; hi: number }

/**
 * What each row of [lo, hi] is multiplied by to be compared (index `bin - lo`), 1 at the size usual nearest the price and never falling with
 * distance. What is usual `k` rows away is the geometric mean of the filled rows between about two thirds and one and a half times as far, on both
 * sides together: a wall hardly moves it, and a side that holds less than the other still looks it. It never rises again further out, so a
 * stretch of walls is not taken for what is usual there. A book as deep far away as near gets 1 everywhere: the true lengths.
 */
export function distanceWeights({ value, near, lo, hi }: WeightRows, share = DISTANCE_SHARE): Float64Array {
  const n = Math.max(0, hi - lo + 1), out = new Float64Array(n).fill(1), far = Math.max(Math.abs(hi - near), Math.abs(near - lo));
  if (!n) return out;
  // Sums of the logarithms and the counts of the filled rows at each distance, from the price outward.
  const logs = new Float64Array(far + 2), counts = new Float64Array(far + 2);
  for (let k = 0; k <= far; k++) {
    let sum = 0, count = 0;
    for (const bin of k ? [near - k, near + k] : [near]) {
      const v = bin >= lo && bin <= hi ? value(bin) : 0;
      if (v > 0) { sum += Math.log(v); count++; }
    }
    logs[k + 1] = logs[k]! + sum; counts[k + 1] = counts[k]! + count;
  }
  const most = Math.log(WEIGHT_MAX), byDistance = new Float64Array(far + 1);
  let first = Number.NaN, usual = Infinity;
  for (let k = 0; k <= far; k++) {
    const a = Math.max(0, Math.floor(k / 1.5) - 1), b = Math.min(far, Math.ceil(k * 1.5) + 1), count = counts[b + 1]! - counts[a]!;
    if (count > 0) usual = Math.min(usual, (logs[b + 1]! - logs[a]!) / count);
    if (first !== first && usual < Infinity) first = usual;
    byDistance[k] = first === first ? Math.exp(Math.min(most, share * (first - usual))) : 1;
  }
  for (let i = 0; i < n; i++) out[i] = byDistance[Math.abs(lo + i - near)]!;
  return out;
}

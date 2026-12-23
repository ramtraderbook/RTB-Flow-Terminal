// RTB: per-candle point of control and value area, read from the footprint rows on their step through shared/profile.ts.
import { valueArea } from '../../shared/profile.ts';
import { coverageOf } from '../panes/bar-stats.ts';
// The Bar stats' recorded threshold (95 %) and minute share are reused, not thresholded anew.
import { PARTIAL_SHARE } from '../size-history/model.ts';
import type { Bar } from './types.ts';

/** The value area convention shared with the volume profile: the rows around the POC that hold 70 % of the volume. */
export const VALUE_AREA_SHARE = 0.7;
/** The span `levelsOf` in shared/profile.ts refuses (one million rows); wider sparse rows keep their POC without a value area. */
const MAX_VALUE_ROWS = 1_000_000;

/** A candle's price levels on its rows at `step`: POC at the row middle, its low row price, and the value area's low and high edges. */
export interface CandleValue {
  /** Point of control price: the middle of the busiest row (`pocOf` in bar-stats.ts). */
  poc: number;
  /** The low price of that row, as `footprint/marks.ts` holds it. */
  pocLow: number;
  /** Bottom of the lowest value-area row, or null where the value area cannot be read (a sparse bar beyond the shared range). */
  val: number | null;
  /** Top of the highest value-area row, or null where the value area cannot be read. */
  vah: number | null;
}

/** A reading with whether it is approximate (candle still forming, partly recorded, or with no coverage metadata). */
export interface CandleValueReading extends CandleValue { approx: boolean; }

/**
 * The point of control and value area of one bar's rows, at the row step they are held at. The POC keeps the footprint's own rule (the
 * first row with the largest sold + bought, as `footprint/marks.ts` and `pocOf` in bar-stats.ts), and the value-area walk is `valueArea` in
 * shared/profile.ts. profile.ts's `valueArea` chooses its starting row by a tie-break nearest the middle of the traded range; to make that
 * shared walk start at the legacy POC row without duplicating it, the dense volume rows are reversed when the POC lies left of the middle
 * and a subnormal positive sentinel is appended just past the far end (weight-neutral in arithmetic, it only moves the tie-break's middle
 * to the POC row; its own volume never enters the expanded area). Null when no row has volume. A bar whose traded range exceeds the
 * shared profile guard keeps a POC with `val`/`vah` null, so the legacy POC is never suppressed.
 */
export function valueOf(bar: Pick<Bar, 'rows'>, step: number): CandleValue | null {
  if (!(step > 0) || !bar.rows.length) return null;
  const byKey = new Map<number, number>();
  let best = -1, pocLow: number | null = null, pocKey: number | null = null;
  for (const [low, buy, sell] of bar.rows) {
    const volume = buy + sell;
    if (volume > 0) { const key = Math.round(low / step); byKey.set(key, (byKey.get(key) ?? 0) + volume); }
    if (volume > best) { best = volume; pocLow = low; pocKey = Math.round(low / step); }
  }
  if (!byKey.size || !(best > 0) || pocLow === null || pocKey === null) return null;
  const poc = pocLow + step / 2;
  let loKey = Infinity, hiKey = -Infinity;
  for (const key of byKey.keys()) { if (key < loKey) loKey = key; if (key > hiKey) hiKey = key; }
  const n = hiKey - loKey + 1;
  if (n > MAX_VALUE_ROWS + 1) return { poc, pocLow, val: null, vah: null };
  const dense = new Float64Array(n);
  for (const [key, volume] of byKey) dense[key - loKey] = volume;
  const pIndex = pocKey - loKey, middle = (n - 1) / 2, pOr = pIndex < middle ? n - 1 - pIndex : pIndex;
  const reverse = pIndex < middle;
  const volumes: number[] = [];
  for (let i = 0; i < n; i++) volumes.push(reverse ? dense[n - 1 - i]! : dense[i]!);
  if (pOr > middle) {
    const target = 2 * pOr; // first positive index is 0; shifting last positive to 2*pOr puts the tie-break middle on pOr
    while (volumes.length < target) volumes.push(0);
    volumes.push(Number.MIN_VALUE);
  }
  const area = valueArea(volumes, VALUE_AREA_SHARE), sentinel = pOr > middle ? volumes.length - 1 : -1;
  if (!area || area.poc !== pOr || (sentinel >= 0 && (area.lo >= sentinel || area.hi >= sentinel))) return { poc, pocLow, val: null, vah: null };
  const paddedLo = Math.max(0, Math.min(n - 1, area.lo)), paddedHi = Math.max(0, Math.min(n - 1, area.hi));
  const origLo = reverse ? n - 1 - paddedHi : paddedLo, origHi = reverse ? n - 1 - paddedLo : paddedHi;
  return { poc, pocLow, val: (loKey + origLo) * step, vah: (loKey + origHi + 1) * step };
}

/**
 * Whether a candle's levels are approximate: it is still forming, its coverage is unknown (the bar has no `minutes` metadata at all,
 * including a closed bar from an older source), or the recording holds under 95 % of its minutes (the Bar stats' "Recorded" rule:
 * `coverageOf` and `PARTIAL_SHARE`).
 */
export function valueApprox(bar: Pick<Bar, 'minutes'>, start: number, tfMs: number, now: number): boolean {
  if (bar.minutes === undefined || now < start + tfMs) return true;
  const share = coverageOf(bar as Bar, start, tfMs, now);
  return share === null || share < PARTIAL_SHARE;
}

/** The full reading for one bar at one moment: geometry plus the approximate flag. */
export function candleValueOf(bar: Pick<Bar, 'rows' | 'minutes'>, step: number, start: number, tfMs: number, now: number): CandleValueReading | null {
  const value = valueOf(bar, step);
  return value ? { ...value, approx: valueApprox(bar, start, tfMs, now) } : null;
}

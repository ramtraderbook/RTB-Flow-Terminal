// RTB: per-candle point of control and value area, read from the footprint rows on their step through shared/profile.ts.
import { levelsOf, type ValueLevels } from '../../shared/profile.ts';
import { coverageOf } from '../panes/bar-stats.ts';
// The Bar stats' recorded threshold (95 %) and minute share are reused, not thresholded anew.
import { PARTIAL_SHARE } from '../size-history/model.ts';
import type { Bar } from './types.ts';

/** The value area convention shared with the volume profile: the rows around the POC that hold 70 % of the volume. */
export const VALUE_AREA_SHARE = 0.7;

/** A candle's price levels on its rows at `step`: POC at the row middle, its low row price, and the value area's low and high edges. */
export interface CandleValue {
  /** Point of control price (the busiest row's middle, `pocOf` in bar-stats.ts). */
  poc: number;
  /** The low price of that row, as `footprint/marks.ts` holds it. */
  pocLow: number;
  /** Bottom of the lowest value-area row. */
  val: number;
  /** Top of the highest value-area row. */
  vah: number;
}

/** A reading with whether it is approximate (candle still forming, or recorded only in part). */
export interface CandleValueReading extends CandleValue { approx: boolean; }

/**
 * The point of control and value area of one bar's rows, at the row step they are held at. The value-area walk is `levelsOf` in
 * shared/profile.ts over volumes keyed by row; the POC keeps the footprint's own rule (the first row with the largest sold + bought, as
 * `footprint/marks.ts` and `pocOf` in bar-stats.ts) so ties agree with both, instead of profile.ts's tie-to-middle convention. Null when
 * no row has volume.
 */
export function valueOf(bar: Pick<Bar, 'rows'>, step: number): CandleValue | null {
  if (!(step > 0) || !bar.rows.length) return null;
  const rows = new Map<number, number>();
  let best = -1, pocLow: number | null = null;
  for (const [low, buy, sell] of bar.rows) {
    const volume = buy + sell;
    if (volume > 0) { const key = Math.round(low / step); rows.set(key, (rows.get(key) ?? 0) + volume); }
    if (volume > best) { best = volume; pocLow = low; }
  }
  if (!rows.size || !(best > 0) || pocLow === null) return null;
  const area: ValueLevels | null = levelsOf(rows, step, VALUE_AREA_SHARE);
  if (!area) return null;
  return { poc: pocLow + step / 2, pocLow, val: area.val, vah: area.vah };
}

/**
 * Whether a candle's levels are approximate: it is still under way, or the recording holds under 95 % of its minutes (the Bar stats'
 * "Recorded" rule: `coverageOf` and `PARTIAL_SHARE`). A source that does not report minutes (`null`) is not marked for partial recording.
 */
export function valueApprox(bar: Pick<Bar, 'minutes'>, start: number, tfMs: number, now: number): boolean {
  if (now < start + tfMs) return true;
  const share = coverageOf(bar as Bar, start, tfMs, now);
  return share !== null && share < PARTIAL_SHARE;
}

/** The full reading for one bar at one moment: geometry plus the approximate flag. */
export function candleValueOf(bar: Pick<Bar, 'rows' | 'minutes'>, step: number, start: number, tfMs: number, now: number): CandleValueReading | null {
  const value = valueOf(bar, step);
  return value ? { ...value, approx: valueApprox(bar, start, tfMs, now) } : null;
}

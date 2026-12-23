// RTB: per-candle point of control and value area, read from the footprint rows on their step.
import { FOOTPRINT_SETTLE_MS } from '../panes/footprint.ts';
import type { Bar } from './types.ts';

/** The value area convention shared with the volume profile: the rows around the POC that hold 70 % of the volume. */
export const VALUE_AREA_SHARE = 0.7;
/** The span cap `levelsOf` in shared/profile.ts uses; wider sparse rows keep their POC without a value area. */
const MAX_VALUE_ROWS = 1_000_000;
const MINUTE = 60_000;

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

/** A reading with whether it is approximate (candle still forming, any minute slot not recorded, or with no coverage metadata). */
export interface CandleValueReading extends CandleValue { approx: boolean; }

/** Same volumes to a part in 10^9, the comparison `valueArea` in shared/profile.ts uses on its sums. */
const same = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

/**
 * The value area walk, seeded at the legacy POC row. Deliberate documented exception to "no duplicated calculation": shared/profile.ts
 * exposes only `valueArea(volumes, share)` / `levelsOf(rows, step, share)` and has no start-row parameter (and we do not edit it), so
 * this mirrors `valueArea`'s expansion exactly — next row above or below whichever holds more (both on a tie, `same` to 1e-9), until the
 * share of the total is reached (`sum < target && !same(sum, target)`, 70 % share) — but starts from the footprint's first-busiest row.
 * `tests/rtb-footprint-value.test.mts` pins it to profile.ts's own result wherever that POC row agrees and checks the witnesses.
 */
function seededValueArea(volumes: ArrayLike<number>, poc: number): { lo: number; hi: number } | null {
  if (poc < 0) return null;
  let total = 0;
  for (let i = 0; i < volumes.length; i++) total += volumes[i]!;
  const target = total * Math.min(1, Math.max(0, VALUE_AREA_SHARE));
  let lo = poc, hi = poc, sum = volumes[poc]!;
  while (sum < target && !same(sum, target)) {
    const below = lo > 0 ? volumes[lo - 1]! : -1, above = hi < volumes.length - 1 ? volumes[hi + 1]! : -1;
    if (below < 0 && above < 0) break;
    if (same(above, below)) { hi++; lo--; sum += above + below; }
    else if (above > below) { hi++; sum += above; }
    else { lo--; sum += below; }
  }
  return { lo, hi };
}

/**
 * The point of control and value area of one bar's rows, at the row step they are held at. The POC keeps the footprint's own rule (the
 * first row with the largest sold + bought, as `footprint/marks.ts` and `pocOf` in bar-stats.ts). The dense volume rows run from the
 * lowest to the highest traded row, with real empty rows inside counted as zero rows; the walk starts at the POC row and expands by
 * profile.ts's exact rule. Null when no row has volume. A bar whose traded range exceeds the shared profile guard keeps a POC with
 * `val`/`vah` null, so the legacy POC is never suppressed.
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
  const dense = new Array<number>(n).fill(0);
  for (const [key, volume] of byKey) dense[key - loKey] = volume;
  const area = seededValueArea(dense, pocKey - loKey);
  if (!area) return { poc, pocLow, val: null, vah: null };
  return { poc, pocLow, val: (loKey + area.lo) * step, vah: (loKey + area.hi + 1) * step };
}

/** Minute slots (starts) inside [start, start + tfMs): for standard timeframes this is tfMs / 60000. */
function minuteSlots(start: number, tfMs: number): number {
  return Math.max(0, Math.ceil((start + tfMs) / MINUTE) - Math.ceil(start / MINUTE));
}

/**
 * Whether a candle's levels are approximate: it is still forming on the page clock (`now`); the loader has not settled the bar yet
 * (`sourceNow` before its end plus `FOOTPRINT_SETTLE_MS`, the rule `FootprintData` uses with the source clock); its coverage is unknown
 * (no `minutes` metadata at all, including a closed bar from an older source); or fewer minute slots were recorded than the bar holds.
 * `minutes` counts the distinct minute starts recorded for any counted market (not their sum across markets), so a quiet minute with no
 * trades on any market marks the candle ≈ conservatively, and no ≈ does not prove every market was recorded for every minute.
 */
export function valueApprox(bar: Pick<Bar, 'minutes'>, start: number, tfMs: number, now: number, sourceNow = now): boolean {
  if (bar.minutes === undefined || now < start + tfMs) return true;
  if (sourceNow < start + tfMs + FOOTPRINT_SETTLE_MS) return true;
  return !(bar.minutes >= minuteSlots(start, tfMs));
}

/** The full reading for one bar at one moment: geometry plus the approximate flag. */
export function candleValueOf(bar: Pick<Bar, 'rows' | 'minutes'>, step: number, start: number, tfMs: number, now: number, sourceNow = now): CandleValueReading | null {
  const value = valueOf(bar, step);
  return value ? { ...value, approx: valueApprox(bar, start, tfMs, now, sourceNow) } : null;
}

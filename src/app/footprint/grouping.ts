// RTB: fixed price grouping for the footprint's rows, a pure decision: the recorded fine step times a chosen multiple, or Auto.
// Auto returns the automatic step untouched; a fixed multiple falls back to the automatic step (and says why) when its rows would be
// too fine to draw or too many for the view, with hysteresis so zooming near either limit does not flap.
import { fixedFormat, stepDecimals } from '../format.ts';
import { gridStepFor } from '../../shared/grid.ts';

/** The multiples offered, of the recorded fine step (the source serves any whole multiple of it: `queryMany` rounds `rowStep / fine`). */
export const GROUPING_MULTIPLES = [1, 2, 4, 8, 16, 32, 64] as const;
export type GroupingMultiple = (typeof GROUPING_MULTIPLES)[number];
/** Saved coin-free: `auto`, or the multiplier of the recorded fine step (never a price). */
export type PriceGrouping = 'auto' | GroupingMultiple;
export type GroupingMode = 'auto' | 'fixed' | 'fallback';
export type GroupingWhy = 'tooFine' | 'crowded';

/** Previous fallback state, kept by the caller so `footprintStep` stays pure and zooms near a limit do not flap. */
export interface GroupingState { readonly tooFine: boolean; readonly crowded: boolean }
export const GROUPING_IDLE: Readonly<GroupingState> = Object.freeze({ tooFine: false, crowded: false });

/** A chart candle as the rows estimate reads it: `[t, open, high, low, close, ...]` (CandleRow). */
export type GroupingCandle = readonly [t: number, open: number, high: number, low: number, close: number, ...rest: (number | undefined)[]];

/**
 * The smallest row height a fixed step draws: 3 CSS px. `paintFootprint` draws a row `rowPx - 1` tall with a 1 px gap; at 2 px that leaves
 * a 1 px bar and 1 px gap (a single device pixel each at DPR 1, smeared by fractional edges), and below 2 px the `Math.max(1, ...)` floor
 * makes rows overlap. At 3 px every DPR keeps a 2 px bar and 1 px gap at DPR 1, and our candle POC notch keeps `rowDev - 2 >= 1` without
 * the painter's 1-px clamp. Numbers do not print here: the LOD shows them only from 14 px (12 to stay), on the actual row height.
 */
export const GROUPING_MIN_ROW_PX = 3;
/** Once fallen back as too fine, fixed grouping returns only at 4 CSS px (one CSS px of hysteresis above the 3 px minimum). */
export const GROUPING_RECOVER_ROW_PX = 4;
/**
 * The most rows a view may hold, counted truthfully as the bins of the candles' own high–low ranges in view intersected at the candidate
 * step (not rows of the whole price span × bars). 5,000 rows with `FOOTPRINT_BUDGET`'s figure; a Node no-op-context `paintFootprint`
 * measured about 0.4–0.5 ms at 1,000 rows, 0.7–1.7 ms at 5,000 and about 2 ms at 20,000, and 5,000 rows of JSON (about 125 KB at
 * ~25 bytes a row) is a bounded slice of one answer. The cap is checked only when the fixed step is finer than the automatic one
 * (the only case that adds rows); when no candles are known the count is unknown and the cap does not fall back (row height rules).
 */
export const GROUPING_MAX_ROWS = 5_000;
/** Once crowded, the fixed step returns at 4,000 rows (a fifth of hysteresis below the cap). */
export const GROUPING_RECOVER_ROWS = 4_000;

export function readGrouping(value: unknown): PriceGrouping {
  return typeof value === 'number' && (GROUPING_MULTIPLES as readonly number[]).includes(value) ? value as GroupingMultiple : 'auto';
}
export const isFixedGrouping = (value: unknown): value is GroupingMultiple => readGrouping(value) !== 'auto';

/** The recorded fine step `FootprintRecorder` gives a market first seen at `price` (`gridStepFor(price) / 40`). */
export const footprintFineAt = (price: number): number => price > 0 && Number.isFinite(price) ? gridStepFor(price) / 40 : 0;

/** The price size of `multiple` rows for a coin whose recorded fine step is `fine`: "$5", "$0.50", "$0.000002" (×N while fine is unknown). */
export function groupingPriceLabel(fine: number, multiple: number): string {
  const value = fine * multiple;
  if (!(value > 0) || !Number.isFinite(value)) return `×${multiple}`;
  const decimals = Math.max(value < 1 ? 2 : 0, Math.min(12, stepDecimals(value)));
  return `$${fixedFormat(decimals).format(value)}`;
}

export interface GroupingStepInput {
  fine: number;
  autoStep: number;
  rowPxAtFine: number;
  setting?: unknown;
  /** The previous look's fallback flags (hysteresis); absent starts fresh. */
  state?: Readonly<GroupingState>;
  /** The map view and timeframe, for the rows-per-view cap. */
  view?: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number };
  tfMs?: number;
  /** Chart candles in reach (the truthful rows estimate); absent or empty means the cap is unknown and does not fall back. */
  candles?: readonly GroupingCandle[];
  /** Precomputed estimate from the caller's memo (avoids recomputing an unchanged view/candle set). */
  rows?: number | null;
}
export interface GroupingStep {
  step: number;
  mode: GroupingMode;
  why?: GroupingWhy;
  state: Readonly<GroupingState>;
  fallback: boolean;
  multiple?: GroupingMultiple;
}

/** Bins a candle's own high–low range intersects at `step` (floor(high/step) − floor(low/step) + 1, at least 1), 0 if not a price range. */
export function candleRows(candle: GroupingCandle, step: number): number {
  if (!(step > 0)) return 0;
  const hi = Math.max(candle[2], candle[3], candle[1], candle[4]), lo = Math.min(candle[2], candle[3], candle[1], candle[4]);
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || !(hi > 0) || !(lo >= 0)) return 0;
  return Math.max(1, Math.floor(hi / step) - Math.floor(lo / step) + 1);
}

/**
 * Rows the candles in view actually span at `step`: each candle's own high–low range covers only its share of the view, so this is the sum
 * of intersected bins over the candles whose time reaches the view, not the view's whole price span × bars. `null` when the candles are
 * unknown (the cap is then not applied).
 */
export function rowsInView(step: number, view: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number }, tfMs: number, candles?: readonly GroupingCandle[]): number | null {
  if (!(step > 0) || !(tfMs > 0) || !(view.t1 > view.t0) || !candles) return null;
  let rows = 0;
  for (const candle of candles) {
    const t = candle[0];
    if (!Number.isFinite(t) || t + tfMs <= view.t0 || t >= view.t1) continue;
    rows += candleRows(candle, step);
  }
  return rows;
}

export function footprintStep(input: GroupingStepInput): GroupingStep {
  const setting = readGrouping(input.setting);
  if (setting === 'auto' || !(input.fine > 0) || !(input.autoStep > 0)) {
    return { step: input.autoStep > 0 ? input.autoStep : 0, mode: 'auto', state: GROUPING_IDLE, fallback: false };
  }
  const step = input.fine * setting, rowPx = input.rowPxAtFine * setting, was = input.state ?? GROUPING_IDLE;
  const tooFine = was.tooFine ? rowPx < GROUPING_RECOVER_ROW_PX : rowPx < GROUPING_MIN_ROW_PX;
  // Only a fixed step finer than the automatic one can add rows over today's grouping: falling back to Auto then helps.
  const rows = step < input.autoStep ? (input.rows !== undefined ? input.rows : input.view && input.tfMs ? rowsInView(step, input.view, input.tfMs, input.candles) : null) : null;
  const crowded = rows !== null && rows > 0 && (was.crowded ? rows > GROUPING_RECOVER_ROWS : rows > GROUPING_MAX_ROWS);
  const state: Readonly<GroupingState> = { tooFine, crowded };
  if (tooFine || crowded) {
    return { step: input.autoStep, mode: 'fallback', why: tooFine ? 'tooFine' : 'crowded', state, fallback: true, multiple: setting };
  }
  return { step, mode: 'fixed', state, fallback: false, multiple: setting };
}

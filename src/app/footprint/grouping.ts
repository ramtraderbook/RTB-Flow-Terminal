// RTB: fixed price grouping for the footprint's rows, a pure decision: the recorded fine step times a chosen multiple, or Auto.
// Auto returns the automatic step untouched; a fixed multiple falls back to the automatic step (and says why) when its rows would be
// too short to read or too many for the view, with hysteresis so zooming near either limit does not flap.
import { fixedFormat, stepDecimals } from '../format.ts';
import { gridStepFor } from '../../shared/grid.ts';

/** The multiples offered, of the recorded fine step (the source serves any whole multiple of it: `queryMany` rounds `rowStep / fine`). */
export const GROUPING_MULTIPLES = [1, 2, 4, 8, 16, 32, 64] as const;
export type GroupingMultiple = (typeof GROUPING_MULTIPLES)[number];
/** Saved coin-free: `auto`, or the multiplier of the recorded fine step (never a price). */
export type PriceGrouping = 'auto' | GroupingMultiple;
export type GroupingMode = 'auto' | 'fixed' | 'fallback';
export type GroupingWhy = 'illegible' | 'crowded';

/** Previous fallback state, kept by the caller so `footprintStep` stays pure and zooms near a limit do not flap. */
export interface GroupingState { readonly illegible: boolean; readonly crowded: boolean }
export const GROUPING_IDLE: Readonly<GroupingState> = Object.freeze({ illegible: false, crowded: false });

/** The smallest row height drawn fixed: the automatic policy's own `coarsenHeight` (FOOTPRINT_POLICY, 12 CSS px). */
export const GROUPING_MIN_ROW_PX = 12;
/** A fallen-back fixed step returns only at `refineHeight` (16 CSS px): the hysteresis band automatic grouping already has. */
export const GROUPING_RECOVER_ROW_PX = 16;
/**
 * The most rows a view may hold (rows per bar × bars in view), the figure of `FOOTPRINT_BUDGET` (5,000). Measured at the footprint's
 * usual visibility (a slot of 14 px on a 900 px plot is about 64 bars; a 420 px plot with 12 px rows holds 35 rows a bar) it is about
 * 2,240 rows, so the cap leaves room for taller plots while keeping a fine fixed step zoomed out from multiplying them.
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
  /** The map view and timeframe, for the rows-per-view cap: rows per bar × bars in view. */
  view?: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number };
  tfMs?: number;
}
export interface GroupingStep {
  step: number;
  mode: GroupingMode;
  why?: GroupingWhy;
  state: Readonly<GroupingState>;
  fallback: boolean;
  multiple?: GroupingMultiple;
}

/** Rows per bar in view's price span times bars in the time span, for a row step (0 when anything is missing). */
export function rowsInView(step: number, view: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number }, tfMs: number): number {
  if (!(step > 0) || !(tfMs > 0) || !(view.t1 > view.t0) || !(view.p1 > view.p0)) return 0;
  return Math.max(1, Math.ceil((view.p1 - view.p0) / step)) * Math.max(1, Math.ceil((view.t1 - view.t0) / tfMs));
}

export function footprintStep(input: GroupingStepInput): GroupingStep {
  const setting = readGrouping(input.setting);
  if (setting === 'auto' || !(input.fine > 0) || !(input.autoStep > 0)) {
    return { step: input.autoStep > 0 ? input.autoStep : 0, mode: 'auto', state: GROUPING_IDLE, fallback: false };
  }
  const step = input.fine * setting, rowPx = input.rowPxAtFine * setting, was = input.state ?? GROUPING_IDLE;
  const illegible = was.illegible ? rowPx < GROUPING_RECOVER_ROW_PX : rowPx < GROUPING_MIN_ROW_PX;
  // Only a fixed step finer than the automatic one can add rows over today's grouping: falling back to Auto then helps.
  const rows = step < input.autoStep && input.view && input.tfMs ? rowsInView(step, input.view, input.tfMs) : 0;
  const crowded = rows > 0 && (was.crowded ? rows > GROUPING_RECOVER_ROWS : rows > GROUPING_MAX_ROWS);
  const state: Readonly<GroupingState> = { illegible, crowded };
  if (illegible || crowded) {
    return { step: input.autoStep, mode: 'fallback', why: illegible ? 'illegible' : 'crowded', state, fallback: true, multiple: setting };
  }
  return { step, mode: 'fixed', state, fallback: false, multiple: setting };
}

// RTB: fixed fine row step for the exhaustion detector (S18/T18 follow-up).
// The step scales with the coin's price like the page's own 1-2-5 price grid, and depends only on the timeframe and that
// price scale (rounded to a whole multiple of the coin's recorded fine step), never on the zoom or grouping.
import { gridStepFor } from '../../shared/grid.ts';

/** Extra candles before and after the view asked for the fine rows (kept with the view's own candles). */
export const SIGNAL_FINE_MARGIN_BARS = 2;

/** Fallback cap when no plot width is known: still asks 125 candles on a wide map, never a week. */
export const SIGNAL_FINE_MAX_CANDLES = 150;
/** Hard safety cap for very wide maps, so even an extreme window stays bounded. */
export const SIGNAL_FINE_SAFETY_CANDLES = 1000;
/** A candle slot needs about this much width for the footprint and its end-piece exhaustion marks to be readable. */
export const SIGNAL_FINE_MIN_CANDLE_PX = 20;
/** How many candles the fine exhaustion load may ask for: bounded by the visible map width and the high safety cap.
 * A zoomed-out week still asks nothing; 125 candles of 22 px on a 2,758 px map are allowed (the old 120 hid them). */
export function signalFineMaxCandles(plotW?: number): number {
  if (plotW && plotW > 0) return Math.max(SIGNAL_FINE_MAX_CANDLES, Math.min(SIGNAL_FINE_SAFETY_CANDLES, Math.floor(plotW / SIGNAL_FINE_MIN_CANDLE_PX)));
  return SIGNAL_FINE_MAX_CANDLES;
}

/**
 * Target price size as a share of the coin's page grid (`gridStepFor(markPrice)`): at BTC's $10 grid this gives
 * $1 at 1m, $2 at 5m and 15m, $5 at 1h, $10 at 4h and $20 at 1d. Rounded up to a whole multiple of the recorded fine step.
 */
export const SIGNAL_FINE_GRID_SHARES = Object.freeze({ m1: 0.1, m5to15: 0.2, m1h: 0.5, m4h: 1, m1d: 2 });

/**
 * The fixed row step for the fine exhaustion load in price units. `tfMs` is the candle length, `fine` the coin's recorded
 * fine step (`FootprintData.fine`), `price` the coin's current mark price (scales the target like the page grid; zero or
 * absent falls back to the recorded fine step's own coin scale, `fine * 40`). Zero when `fine` or `tfMs` is unknown.
 */
export function signalFineStep(tfMs: number, fine: number, price = 0): number {
  if (!(fine > 0) || !Number.isFinite(fine) || !(tfMs > 0) || !Number.isFinite(tfMs)) return 0;
  const share = tfMs <= 60_000 ? SIGNAL_FINE_GRID_SHARES.m1
    : tfMs <= 15 * 60_000 ? SIGNAL_FINE_GRID_SHARES.m5to15
      : tfMs <= 3_600_000 ? SIGNAL_FINE_GRID_SHARES.m1h
        : tfMs <= 4 * 3_600_000 ? SIGNAL_FINE_GRID_SHARES.m4h
          : SIGNAL_FINE_GRID_SHARES.m1d;
  const grid = price > 0 && Number.isFinite(price) ? gridStepFor(price) : fine * 40;
  const mult = Math.max(1, Math.round((grid * share) / fine));
  return Number((fine * mult).toPrecision(12));
}

/** The window asked for the fine load: the view's whole candles plus `margin` candles on each side (the view's own span, never a day). */
export function signalFineWant(view: { readonly t0: number; readonly t1: number }, tfMs: number, margin = SIGNAL_FINE_MARGIN_BARS): { from: number; to: number } {
  if (!(tfMs > 0) || !(view.t1 > view.t0)) return { from: view.t0, to: view.t1 };
  const pad = Math.max(0, Math.floor(margin)) * tfMs;
  return { from: Math.floor((view.t0 - pad) / tfMs) * tfMs, to: Math.ceil((view.t1 + pad) / tfMs) * tfMs };
}

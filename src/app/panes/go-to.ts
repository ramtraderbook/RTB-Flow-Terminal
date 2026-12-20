import type { Bounds } from '../view.ts';
import type { Life } from '../positions/format.ts';

/** Padding on each side of the candle range in `goTo` / `#fitOverview` (18 % each side -> 1.36× total height). */
export const GO_TO_PAD = 0.18;
/** Minimum centred price height as a share of the target price (0.2 %: prevents degenerate height on flat candles). */
export const CENTER_PRICE_SPAN_MIN = 0.002;
/** Maximum centred price height as a share of the target price (1.8×: keeps `p0 >= 0.1 * price > 0`). */
export const CENTER_PRICE_SPAN_MAX = 1.8;
/** Fallback centred price height as a share of the target price when neither candles nor the view give a height (4 %: ±2 %). */
export const CENTER_PRICE_SPAN_DEFAULT = 0.04;

export interface PriceRange {
  readonly lo: number;
  readonly hi: number;
}

/** Pending price fit after `goTo`, waiting for overview history to cover the new window. */
export interface PriceFit {
  readonly bounds: Bounds;
  /** When set ("Show on map"), refitting keeps this price at the vertical centre. */
  readonly price?: number;
}

export interface GoToOptions {
  readonly price?: number;
  readonly minSpanMs?: number;
  readonly fallbackSpanMs?: number;
}

/**
 * The moment and price where a followed position's circle is drawn on the map.
 * `PositionsDots.place` (`placeOf`) is `life.first` ("the entry price it was first seen at"), equal to `life.entry`
 * when no adds occurred; falls back to `life.entry` if `first` is not a positive finite price.
 */
export function positionSpot(life: Pick<Life, 't' | 'first' | 'entry'>): { t: number; price: number } {
  const price = Number.isFinite(life.first) && life.first > 0 ? life.first : life.entry;
  return { t: life.t, price };
}

/** Time window centred on `t`, keeping the current time span (or `fallbackSpanMs` when unset), at least `minSpanMs` wide. */
export function goToTimeWindow(
  current: Pick<Bounds, 't0' | 't1'>,
  t: number,
  minSpanMs = 30_000,
  fallbackSpanMs = 80 * 3_600_000,
): { t0: number; t1: number } {
  const rawSpan = current.t1 - current.t0;
  const span = Number.isFinite(rawSpan) && rawSpan > 0
    ? Math.max(rawSpan, minSpanMs)
    : Math.max(fallbackSpanMs, minSpanMs);
  return { t0: t - span / 2, t1: t + span / 2 };
}

/**
 * Price bounds `[p0, p1]` centred on `price` with a sensible height:
 * - Uses the candle-fit height `(hi - lo) * (1 + 2 * GO_TO_PAD)` when `candles` has a valid positive range.
 * - Otherwise scales the current view's proportional height `(p1 - p0) * (price / mid)` when valid, or uses `CENTER_PRICE_SPAN_DEFAULT`.
 * - Clamps height to `[price * CENTER_PRICE_SPAN_MIN, price * CENTER_PRICE_SPAN_MAX]` so height is never zero or absurd and `p0 > 0`.
 */
export function centeredPriceRange(
  price: number,
  candles: PriceRange | null,
  current: Pick<Bounds, 'p0' | 'p1'>,
): { p0: number; p1: number } {
  let rawHeight: number;
  if (candles !== null && Number.isFinite(candles.lo) && Number.isFinite(candles.hi) && candles.hi > candles.lo) {
    rawHeight = (candles.hi - candles.lo) * (1 + 2 * GO_TO_PAD);
  } else if (Number.isFinite(current.p0) && Number.isFinite(current.p1) && current.p1 > current.p0) {
    const currentSpan = current.p1 - current.p0;
    const currentMid = (current.p0 + current.p1) / 2;
    rawHeight = currentMid > 0 ? currentSpan * (price / currentMid) : currentSpan;
  } else {
    rawHeight = price * CENTER_PRICE_SPAN_DEFAULT;
  }
  const minHeight = price * CENTER_PRICE_SPAN_MIN;
  const maxHeight = price * CENTER_PRICE_SPAN_MAX;
  const base = rawHeight > 0 ? rawHeight : price * CENTER_PRICE_SPAN_DEFAULT;
  const height = Math.max(minHeight, Math.min(maxHeight, base));
  return { p0: price - height / 2, p1: price + height / 2 };
}

/** Target bounds for `HeatPane.goTo(t, price?)`: centres on `price` when given, else keeps the plain candle-fit behaviour. */
export function goToBounds(
  current: Bounds,
  t: number,
  candles: PriceRange | null,
  opts: GoToOptions = {},
): Bounds {
  const { t0, t1 } = goToTimeWindow(current, t, opts.minSpanMs, opts.fallbackSpanMs);
  const price = opts.price;
  if (price !== undefined && Number.isFinite(price) && price > 0) {
    const { p0, p1 } = centeredPriceRange(price, candles, current);
    return { t0, t1, p0, p1 };
  }
  const validCandles = candles !== null && Number.isFinite(candles.lo) && Number.isFinite(candles.hi) && candles.hi > candles.lo;
  const pad = validCandles ? (candles.hi - candles.lo) * GO_TO_PAD : 0;
  return {
    t0,
    t1,
    p0: validCandles ? candles.lo - pad : current.p0,
    p1: validCandles ? candles.hi + pad : current.p1,
  };
}

/** Whether two view bounds are identical (no pan, zoom, or jump happened since `pending` was recorded). */
export function sameBounds(a: Bounds, b: Bounds): boolean {
  return a.t0 === b.t0 && a.t1 === b.t1 && a.p0 === b.p0 && a.p1 === b.p1;
}

/**
 * Price bounds applied by `#fitOverview()` when overview history lands after `goTo`:
 * keeps `pending.price` vertically centred when set, else uses the plain 18 %-padded candle fit.
 */
export function overviewFitPrices(
  pending: PriceFit,
  overview: PriceRange,
): { p0: number; p1: number } {
  if (pending.price !== undefined && Number.isFinite(pending.price) && pending.price > 0) {
    return centeredPriceRange(pending.price, overview, pending.bounds);
  }
  const pad = (overview.hi - overview.lo) * GO_TO_PAD;
  return { p0: overview.lo - pad, p1: overview.hi + pad };
}

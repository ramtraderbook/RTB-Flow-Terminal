// RTB: large market orders per candle row (pure). Recorded orders from the $25K floor (coin-scaled, as the page's
// size floors are) are placed in the candle and row where they started, per side. Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { binOf } from '../../../shared/footprint.ts';
import { scaledUsd } from '../../coin.ts';
import { candleExact, type SignalContext } from './common.ts';

/** The BTC-sized floor of the recorded large-order prints (coin-scaled at use by `scaledUsd`). */
export const BIG_ORDER_FLOOR_USD = 25_000;

/** The print fields the detector reads (an order's time is its first fill's). */
export interface BigOrderLike {
  t: number;
  side: 'buy' | 'sell';
  price: number;
  usd: number;
  /** The prices the order reached: a buy starts at its lowest fill, a sell at its highest (otherwise `price`). */
  lo?: number;
  hi?: number;
}

export interface BigOrdersOptions {
  /** Minimum order size in dollars; defaults to `scaledUsd(BIG_ORDER_FLOOR_USD)`. */
  minUsd?: number;
  /**
   * Required: whether the answer was cut at its cap for the window. A caller knows how it asked (the page's print book tracks
   * its floor and cut), so the detector no longer guesses from the array length after filtering.
   */
  cut: boolean;
}

export interface BigOrderSide {
  count: number;
  sum: number;
  largest: number;
}

export interface BigOrderRow {
  low: number;
  buy: BigOrderSide;
  sell: BigOrderSide;
}

export interface BigOrdersResult {
  exact: boolean;
  /** The answer was cut at its cap for the window, so some orders may be missing. */
  cut: boolean;
  /** Every row with at least one large order in this candle, ascending by low price (kept for the hover). */
  rows: BigOrderRow[];
  /**
   * At most the strongest `BIG_ORDER_MARK_MAX_ROWS` rows of the candle by the sum of their large orders
   * (`buy.sum + sell.sum`; ties keep the lower price first), ascending by low price: what the end piece marks.
   */
  markedRows: BigOrderRow[];
}

/** The unusual-cells rule for large orders: at most the strongest 3 rows of a candle are marked, by the sum of its large orders. */
export const BIG_ORDER_MARK_MAX_ROWS = 3;

/** Keep at most the strongest `max` rows by `buy.sum + sell.sum`, returned ascending by low price. */
export function strongestBigOrderRows(rows: readonly BigOrderRow[], max = BIG_ORDER_MARK_MAX_ROWS): BigOrderRow[] {
  const cap = Math.max(1, Math.floor(Number.isFinite(max) ? max : BIG_ORDER_MARK_MAX_ROWS));
  if (rows.length <= cap) return [...rows].sort((a, b) => a.low - b.low);
  return [...rows]
    .sort((a, b) => (b.buy.sum + b.sell.sum) - (a.buy.sum + a.sell.sum) || a.low - b.low)
    .slice(0, cap)
    .sort((a, b) => a.low - b.low);
}

/** The detector over prints (it filters to the candle window `[start, start + tfMs)`, the floor, side and start price). */
export function bigOrdersFrom(prints: readonly BigOrderLike[], start: number, tfMs: number, step: number, minUsd: number, cut: boolean, exact: boolean, now = Infinity): BigOrdersResult {
  if (!(step > 0) || !Number.isFinite(step)) return { exact, cut, rows: [], markedRows: [] };
  const end = start + tfMs, byLow = new Map<number, BigOrderRow>();
  for (const p of prints) {
    if (!p || !(p.t >= start && p.t < end && p.t <= now)) continue;
    if (p.side !== 'buy' && p.side !== 'sell') continue;
    if (!(p.usd > 0 && p.usd >= minUsd) || !Number.isFinite(p.usd)) continue;
    const raw = p.side === 'buy' ? p.lo : p.hi;
    const price = raw !== undefined && raw > 0 && Number.isFinite(raw) ? raw : p.price;
    if (!(price > 0) || !Number.isFinite(price)) continue;
    const low = binOf(price, step) * step;
    let row = byLow.get(low);
    if (!row) { row = { low, buy: { count: 0, sum: 0, largest: 0 }, sell: { count: 0, sum: 0, largest: 0 } }; byLow.set(low, row); }
    const side = row[p.side];
    side.count++;
    side.sum += p.usd;
    if (p.usd > side.largest) side.largest = p.usd;
  }
  const rows = [...byLow.values()].sort((a, b) => a.low - b.low);
  return { exact, cut, rows, markedRows: strongestBigOrderRows(rows) };
}

/**
 * Large recorded market orders of one candle, by row and side: count, sum and largest. An order belongs to the candle where it started
 * (`t`, its first fill's time) and the row of the price it started at: the recorder counts a buy at its lowest fill and a sell at its
 * highest (where it met resting orders), otherwise its recorded price. Only in a replay (`ctx.replay: true`) are orders after `ctx.now` ignored; live pages keep every held print even if the PC clock is behind it. Several venues'
 * prints are added together; orders smaller than `minUsd` and prints outside [bar.t, bar.t + tfMs) are ignored. `cut` is required so
 * the caller states whether the window's answer hit its cap; it is independent of `exact`, which reports the candle's closure and
 * coverage.
 */
export function bigOrdersOf(prints: readonly BigOrderLike[], bar: Pick<Bar, 't' | 'minutes'>, ctx: SignalContext, options: BigOrdersOptions): BigOrdersResult {
  const minUsd = options.minUsd ?? scaledUsd(BIG_ORDER_FLOOR_USD);
  return bigOrdersFrom(prints, bar.t, ctx.tfMs, ctx.step, minUsd, options.cut, candleExact(bar, ctx), ctx.replay === true ? ctx.now : Infinity);
}

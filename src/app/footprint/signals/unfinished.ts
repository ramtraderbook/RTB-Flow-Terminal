// RTB: unfinished auction detector (pure). An auction is unfinished at an extreme when both sides traded at that
// extreme row with at least a minimum size relative to the candle's own volume. Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { binRows, candleExact, type BinRow, type SignalContext } from './common.ts';

export interface UnfinishedOptions {
  /** Each side at the extreme must hold at least this share of the candle's total volume (0..1). */
  minShare: number;
}

export const UNFINISHED_DEFAULTS: Readonly<UnfinishedOptions> = Object.freeze({ minShare: 0.003 });

export interface UnfinishedExtreme {
  /** The extreme row's low price on the loaded step. */
  low: number;
  buy: number;
  sell: number;
}

export interface UnfinishedResult {
  exact: boolean;
  high: UnfinishedExtreme | null;
  low: UnfinishedExtreme | null;
}

/** The detector over already-binned rows (the cache reuses them across frames). */
export function unfinishedFrom(cells: readonly BinRow[], exact: boolean, options: UnfinishedOptions): UnfinishedResult {
  const minShare = Math.max(0, options.minShare);
  let total = 0, lo: BinRow | null = null, hi: BinRow | null = null;
  for (const c of cells) {
    const volume = c.buy + c.sell;
    if (!(volume > 0)) continue;
    total += volume;
    if (!lo || c.bin < lo.bin) lo = c;
    if (!hi || c.bin > hi.bin) hi = c;
  }
  if (!(total > 0) || !lo || !hi) return { exact, high: null, low: null };
  const threshold = minShare * total;
  const unfinished = (c: BinRow): UnfinishedExtreme | null => {
    const smaller = Math.min(c.buy, c.sell);
    return c.buy > 0 && c.sell > 0 && smaller >= threshold ? { low: c.low, buy: c.buy, sell: c.sell } : null;
  };
  return { exact, high: unfinished(hi), low: unfinished(lo) };
}

/**
 * The unfinished auction of one candle.
 *
 * The extremes are the highest and lowest traded rows (volume > 0) of the rows loaded — the counted markets added together on one step — not
 * the chart market's candle high/low: several venues count and trade a few basis points apart, and a chart wick may belong to a market not
 * counted or leave no row of the counted markets. A row is unfinished when both its sides are positive and its smaller side is at least
 * `minShare` of the candle's own total volume (so dust against a huge candle does not count). A one-row candle reports the same row as both
 * extremes; empty rows inside the candle are never extremes.
 */
export function unfinishedOf(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, ctx: SignalContext, options: Partial<UnfinishedOptions> = {}): UnfinishedResult {
  const exact = candleExact(bar, ctx);
  const minShare = Math.max(0, options.minShare ?? UNFINISHED_DEFAULTS.minShare);
  return unfinishedFrom([...binRows(bar.rows, ctx.step).values()], exact, { minShare });
}

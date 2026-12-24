// RTB: exhaustion-at-the-extremes detector (pure). Aggressive volume thins row by row toward a candle's extreme.
// Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { binRows, candleExact, type BinRow, type SignalContext } from './common.ts';

export interface ExhaustionOptions {
  /** Minimum number of consecutive rows in the run, ending at the extreme row. */
  minRows: number;
  /** The run's starting (inside-most, largest) aggressor volume as a share of the candle's total volume. */
  minStartShare: number;
  /** Strict: each row toward the extreme must be strictly smaller than the one before it; false allows ties. */
  strict: boolean;
}

export const EXHAUSTION_DEFAULTS: Readonly<ExhaustionOptions> = Object.freeze({ minRows: 3, minStartShare: 0.05, strict: true });

export interface ExhaustionRow {
  low: number;
  buy: number;
  sell: number;
  /** The aggressive side's volume toward this extreme: buys at the high, sells at the low. */
  aggressor: number;
}

export interface ExhaustionRun {
  /** From the inside-most row toward the extreme row (highs ascending, lows descending). */
  rows: ExhaustionRow[];
}

export interface ExhaustionResult {
  exact: boolean;
  high: ExhaustionRun | null;
  low: ExhaustionRun | null;
}

/** The detector over already-binned rows (the cache reuses both the cells and the bin map). */
export function exhaustionFrom(map: ReadonlyMap<number, BinRow>, exact: boolean, options: ExhaustionOptions): ExhaustionResult {
  const minRows = Math.max(1, Math.floor(options.minRows));
  const minStartShare = Math.max(0, options.minStartShare);
  const strict = options.strict;
  let total = 0, loBin: number | null = null, hiBin: number | null = null;
  for (const c of map.values()) {
    const volume = c.buy + c.sell;
    if (!(volume > 0)) continue;
    total += volume;
    if (loBin === null || c.bin < loBin) loBin = c.bin;
    if (hiBin === null || c.bin > hiBin) hiBin = c.bin;
  }
  if (!(total > 0) || loBin === null || hiBin === null) return { exact, high: null, low: null };
  const run = (extremeBin: number, inside: -1 | 1, side: 'buy' | 'sell'): ExhaustionRun | null => {
    const found: ExhaustionRow[] = [];
    for (let bin = extremeBin; ; bin += inside) {
      const cell = map.get(bin);
      if (!cell) break;
      const aggressor = side === 'buy' ? cell.buy : cell.sell;
      if (!(aggressor > 0)) break;
      if (found.length) {
        const closer = found[found.length - 1]!.aggressor;
        if (strict ? !(aggressor > closer) : !(aggressor >= closer)) break;
      }
      found.push({ low: cell.low, buy: cell.buy, sell: cell.sell, aggressor });
    }
    if (found.length < minRows) return null;
    const start = found[found.length - 1]!;
    if (start.aggressor < minStartShare * total) return null;
    return { rows: found.reverse() };
  };
  return { exact, high: run(hiBin, -1, 'buy'), low: run(loBin, 1, 'sell') };
}

/**
 * Exhaustion at a candle's high or low: aggressive volume (buys into the high, sells into the low) falls over at least `minRows`
 * consecutive price rows ending at the extreme traded row. Each step toward the extreme must shrink (strictly by default; `strict: false`
 * allows equals), every row in the run must trade positive aggressor volume, and a missing or empty row breaks the run. The inside-most
 * row's aggressor volume must be at least `minStartShare` of the candle's total volume so a tiny tail does not count.
 */
export function exhaustionOf(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, ctx: SignalContext, options: Partial<ExhaustionOptions> = {}): ExhaustionResult {
  const exact = candleExact(bar, ctx);
  return exhaustionFrom(binRows(bar.rows, ctx.step), exact, {
    minRows: options.minRows ?? EXHAUSTION_DEFAULTS.minRows,
    minStartShare: options.minStartShare ?? EXHAUSTION_DEFAULTS.minStartShare,
    strict: options.strict ?? EXHAUSTION_DEFAULTS.strict,
  });
}

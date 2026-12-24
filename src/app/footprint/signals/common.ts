// RTB: shared pure helpers for the footprint signal detectors (no drawing, no settings UI, no texts).
import type { Bar, Row } from '../types.ts';
import { valueApprox } from '../value.ts';

/** The context every detector reads: row step, candle length and the clock that decides exactness. */
export interface SignalContext {
  /** The rows' price step (the footprint's current grouping). */
  step: number;
  /** The candle length in ms. */
  tfMs: number;
  /** The page clock (replay-aware where the caller needs it). */
  now: number;
  /** The source clock; defaults to `now`. */
  sourceNow?: number;
}

/** One price row after rows with the same bin are added together. `low` is the lowest row low seen in the bin. */
export interface BinRow {
  bin: number;
  low: number;
  buy: number;
  sell: number;
}

/** Group rows by price bin on `step`, summing duplicate bins without depending on row order. Empty (or invalid) steps yield no rows. */
export function binRows(rows: readonly Row[], step: number): Map<number, BinRow> {
  const out = new Map<number, BinRow>();
  if (!(step > 0) || !Number.isFinite(step)) return out;
  for (const [low, buy, sell] of rows) {
    if (!Number.isFinite(low) || !Number.isFinite(buy) || !Number.isFinite(sell)) continue;
    const bin = Math.round(low / step);
    const held = out.get(bin);
    if (held) {
      held.buy += buy; held.sell += sell;
      if (low < held.low) held.low = low;
    } else {
      out.set(bin, { bin, low, buy, sell });
    }
  }
  return out;
}

/** Whether a candle is closed and fully recorded, using the footprint's one coverage rule (`valueApprox`). */
export function candleExact(bar: Pick<Bar, 't' | 'minutes'>, ctx: Pick<SignalContext, 'tfMs' | 'now' | 'sourceNow'>): boolean {
  return !valueApprox(bar, bar.t, ctx.tfMs, ctx.now, ctx.sourceNow ?? ctx.now);
}

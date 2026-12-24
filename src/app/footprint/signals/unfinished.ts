// RTB: unfinished auction detector (pure). An auction is unfinished at an extreme when both sides traded in the outer band
// of the candle's range with at least a minimum size relative to the candle's own volume. Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { binRows, candleExact, hasParts, tradedCells, type BinRow, type SignalContext } from './common.ts';

export interface UnfinishedOptions {
  /** The extreme band's smaller side as a share of the candle's total volume (0..1). */
  minShare: number;
  /** The outer band as a share of the candle's traded price span (default 0.1 = outer 10 %); needs at least one row of resolution. */
  bandShare?: number;
}

export const UNFINISHED_DEFAULTS: Readonly<UnfinishedOptions> = Object.freeze({ minShare: 0.05, bandShare: 0.1 });

export interface UnfinishedExtreme {
  /** The extreme row's low price on the loaded step (the mark stays at the extreme row). */
  low: number;
  /** Both sides' volume added up over the extreme band. */
  buy: number;
  sell: number;
}

export interface UnfinishedResult {
  exact: boolean;
  /** False when the loaded row is too coarse to resolve the band: not judged, apart from judged-and-nothing-found. */
  judged: boolean;
  /** Whether the bar carried per-market parts, which were checked to require both sides in one market. */
  partsChecked: boolean;
  high: UnfinishedExtreme | null;
  low: UnfinishedExtreme | null;
}

/** The detector over already-binned rows (the cache reuses them across frames). */
export function unfinishedFrom(cells: readonly BinRow[], exact: boolean, options: UnfinishedOptions): UnfinishedResult {
  const minShare = Math.max(0, options.minShare);
  const bandShare = Math.max(0, options.bandShare ?? UNFINISHED_DEFAULTS.bandShare ?? 0.1);
  const partsChecked = hasParts(cells);
  let total = 0;
  for (const c of cells) {
    const volume = c.buy + c.sell;
    if (volume > 0) total += volume;
  }
  if (!(total > 0)) return { exact, judged: true, partsChecked, high: null, low: null };
  const traded = tradedCells(cells, total);
  if (!traded.length) return { exact, judged: true, partsChecked, high: null, low: null };
  let lo = traded[0]!, hi = traded[0]!;
  for (const c of traded) { if (c.bin < lo.bin) lo = c; if (c.bin > hi.bin) hi = c; }
  const spanBins = hi.bin - lo.bin;
  const judge = (bandCells: readonly BinRow[], extreme: BinRow): UnfinishedExtreme | null => {
    let buy = 0, sell = 0;
    const byVenue = partsChecked ? new Map<string, { buy: number; sell: number }>() : null;
    for (const c of bandCells) {
      buy += c.buy; sell += c.sell;
      if (byVenue && c.parts) for (const [id, v] of c.parts) {
        let held = byVenue.get(id);
        if (!held) { held = { buy: 0, sell: 0 }; byVenue.set(id, held); }
        held.buy += v.buy; held.sell += v.sell;
      }
    }
    if (!(buy > 0 && sell > 0) || Math.min(buy, sell) < minShare * total) return null;
    if (byVenue) {
      let same = false;
      for (const v of byVenue.values()) if (v.buy > 0 && v.sell > 0) { same = true; break; }
      if (!same) return null;
    }
    return { low: extreme.low, buy, sell };
  };
  if (spanBins <= 0) {
    return { exact, judged: true, partsChecked, high: judge(traded, hi), low: judge(traded, lo) };
  }
  const bandBins = spanBins * bandShare;
  if (!(bandBins >= 1)) return { exact, judged: false, partsChecked, high: null, low: null };
  const kb = Math.floor(bandBins);
  const hiCells = traded.filter(c => c.bin >= hi.bin - kb && c.bin <= hi.bin);
  const loCells = traded.filter(c => c.bin >= lo.bin && c.bin <= lo.bin + kb);
  return { exact, judged: true, partsChecked, high: judge(hiCells, hi), low: judge(loCells, lo) };
}

/**
 * The unfinished auction of one candle.
 *
 * Extremes are the highest and lowest traded rows of the counted markets (rows under 0.01 % of the candle's volume are dust and
 * ignored), not the chart candle's own high/low. The extreme is judged over the outer `bandShare` (10 %) of the candle's traded price
 * span: it is unfinished when both sides traded in that band and the smaller side is at least `minShare` (5 %) of the candle's total
 * volume. When the bar carries per-market parts, at least one market must show both sides in the band (else two markets' price offsets
 * meet); `partsChecked` reports whether that was checked. When one band is narrower than a price row, the candle is not judged
 * (`judged: false`, an answer apart from judged-and-nothing-found). A one-row candle is judged on its row.
 */
export function unfinishedOf(bar: Pick<Bar, 't' | 'rows' | 'minutes' | 'parts'>, ctx: SignalContext, options: Partial<UnfinishedOptions> = {}): UnfinishedResult {
  const exact = candleExact(bar, ctx);
  const minShare = Math.max(0, options.minShare ?? UNFINISHED_DEFAULTS.minShare);
  const bandShare = Math.max(0, options.bandShare ?? UNFINISHED_DEFAULTS.bandShare ?? 0.1);
  return unfinishedFrom([...binRows(bar.rows, ctx.step, bar.parts).values()], exact, { minShare, bandShare });
}

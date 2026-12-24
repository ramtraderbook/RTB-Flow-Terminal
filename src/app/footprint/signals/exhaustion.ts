// RTB: exhaustion-at-the-extremes detector (pure). Aggressive volume thins across price bands toward a candle's extreme.
// Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { binRows, candleExact, hasParts, tradedCells, type BinRow, type SignalContext } from './common.ts';

export interface ExhaustionOptions {
  /** Minimum number of price bands (each at least one row wide) the shrinking run spans; default 3. */
  minRows: number;
  /** The run's starting (inside-most) aggressor volume as a share of the candle's total volume. */
  minStartShare: number;
  /** Strict: each band toward the extreme must be strictly smaller than the one before it; false allows ties. */
  strict: boolean;
  /** Outer share of the candle's traded price span the run sits in (default 0.15 = outer 15 %). */
  zoneShare?: number;
  /** The inside-most band's aggressor volume must be at least this multiple of the extreme band's (default 3). */
  minShrink?: number;
}

export const EXHAUSTION_DEFAULTS: Readonly<ExhaustionOptions> = Object.freeze({
  minRows: 3, minStartShare: 0.05, strict: true, zoneShare: 0.15, minShrink: 3,
});

export interface ExhaustionRow {
  low: number;
  buy: number;
  sell: number;
  /** The aggressive side's volume toward this extreme: buys at the high, sells at the low. */
  aggressor: number;
}

export interface ExhaustionRun {
  /** From the inside-most row toward the extreme row (highs ascending, lows descending): the rows inside the outer zone. */
  rows: ExhaustionRow[];
}

export interface ExhaustionResult {
  exact: boolean;
  /** False when rows are too coarse to resolve the bands: not judged, apart from judged-and-nothing-found. */
  judged: boolean;
  /** Whether the bar carried per-market parts, checked so that at least half the aggressor volume thins in its own market. */
  partsChecked: boolean;
  high: ExhaustionRun | null;
  low: ExhaustionRun | null;
}

/** The detector over already-binned rows (the cache reuses them across frames). */
export function exhaustionFrom(map: ReadonlyMap<number, BinRow>, exact: boolean, options: ExhaustionOptions): ExhaustionResult {
  const bands = Math.max(1, Math.floor(options.minRows));
  const minStartShare = Math.max(0, options.minStartShare);
  const strict = options.strict;
  const zoneShare = Math.max(0, options.zoneShare ?? EXHAUSTION_DEFAULTS.zoneShare ?? 0.15);
  const minShrink = Math.max(1, options.minShrink ?? EXHAUSTION_DEFAULTS.minShrink ?? 3);
  const cells = [...map.values()];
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
  if (spanBins <= 0) return { exact, judged: false, partsChecked, high: null, low: null };
  const widthBins = spanBins * zoneShare / bands;
  if (!(widthBins >= 1)) return { exact, judged: false, partsChecked, high: null, low: null };
  const zoneBins = spanBins * zoneShare;
  const run = (fromHigh: boolean, side: 'buy' | 'sell'): ExhaustionRun | null => {
    const aggs = new Array<number>(bands).fill(0);
    const byVenue = partsChecked ? new Map<string, number[]>() : null;
    const zoneRows: BinRow[] = [];
    for (const c of traded) {
      const dist = fromHigh ? hi.bin - c.bin : c.bin - lo.bin;
      if (dist < 0 || dist > zoneBins + 1e-9) continue;
      let k = Math.floor(dist / widthBins);
      if (k >= bands) k = bands - 1;
      const bi = bands - 1 - k;
      const aggressor = side === 'buy' ? c.buy : c.sell;
      aggs[bi] += aggressor;
      zoneRows.push(c);
      if (byVenue && c.parts) for (const [id, v] of c.parts) {
        let arr = byVenue.get(id);
        if (!arr) { arr = new Array<number>(bands).fill(0); byVenue.set(id, arr); }
        arr[bi] += side === 'buy' ? v.buy : v.sell;
      }
    }
    if (!(aggs[0]! >= minStartShare * total)) return null;
    for (let i = 0; i < bands; i++) if (!(aggs[i]! > 0)) return null;
    for (let i = 1; i < bands; i++) {
      if (strict ? !(aggs[i - 1]! > aggs[i]!) : !(aggs[i - 1]! >= aggs[i]!)) return null;
    }
    if (bands > 1 && !(aggs[0]! >= minShrink * aggs[bands - 1]!)) return null;
    if (byVenue) {
      const totalAg = aggs.reduce((sum, v) => sum + v, 0);
      let qualifying = 0;
      for (const arr of byVenue.values()) {
        let good = true;
        for (let i = 0; i < bands; i++) if (!(arr[i]! > 0)) { good = false; break; }
        if (good) for (let i = 1; i < bands; i++) {
          if (strict ? !(arr[i - 1]! > arr[i]!) : !(arr[i - 1]! >= arr[i]!)) { good = false; break; }
        }
        if (good) qualifying += arr.reduce((sum, v) => sum + v, 0);
      }
      if (!(qualifying > 0) || qualifying < 0.5 * totalAg) return null;
    }
    zoneRows.sort((a, b) => fromHigh ? a.bin - b.bin : b.bin - a.bin);
    return { rows: zoneRows.map(c => ({ low: c.low, buy: c.buy, sell: c.sell, aggressor: side === 'buy' ? c.buy : c.sell })) };
  };
  return { exact, judged: true, partsChecked, high: run(true, 'buy'), low: run(false, 'sell') };
}

/**
 * Exhaustion at a candle's high or low: aggressive volume (buys into the high, sells into the low) shrinks across `minRows` equal
 * price bands (default 3) over the outer `zoneShare` (15 %) of the candle's traded price span. Each band toward the extreme must be
 * positive and shrink (strict by default; `strict: false` allows ties), the inside-most band must hold at least `minStartShare` (5 %)
 * of the candle's total volume, and the inside-most band must be at least `minShrink` (3×) the extreme band. Where the bar carries
 * per-market parts, markets whose own aggressor volume shrinks in every band must hold at least half the zone's aggressor volume
 * (so price offsets between markets alone do not make a run). When a band is narrower than a price row, the candle is not judged
 * (`judged: false`). Rows under 0.01 % of the candle's volume are dust and never set the extreme.
 */
export function exhaustionOf(bar: Pick<Bar, 't' | 'rows' | 'minutes' | 'parts'>, ctx: SignalContext, options: Partial<ExhaustionOptions> = {}): ExhaustionResult {
  const exact = candleExact(bar, ctx);
  return exhaustionFrom(binRows(bar.rows, ctx.step, bar.parts), exact, {
    minRows: options.minRows ?? EXHAUSTION_DEFAULTS.minRows,
    minStartShare: options.minStartShare ?? EXHAUSTION_DEFAULTS.minStartShare,
    strict: options.strict ?? EXHAUSTION_DEFAULTS.strict,
    zoneShare: options.zoneShare ?? EXHAUSTION_DEFAULTS.zoneShare,
    minShrink: options.minShrink ?? EXHAUSTION_DEFAULTS.minShrink,
  });
}

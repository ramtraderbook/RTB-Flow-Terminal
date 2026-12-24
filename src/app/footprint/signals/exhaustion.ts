// RTB: exhaustion-at-the-extremes detector (pure). Aggressive volume thins across EQUAL PRICE BANDS toward a candle's extreme;
// a row straddling a band edge is split by the share of its price range in each band, so the answer does not depend on how
// finely the same prices happen to be binned. Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { binRows, candleExact, hasParts, tradedCells, type BinRow, type PartVolume, type SignalContext } from './common.ts';

export interface ExhaustionOptions {
  /** Number of equal price bands the shrinking run spans; each must be at least one loaded row wide. Default 3. */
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
  /** Rows overlapping the outer zone, from the inside-most side toward the extreme. */
  rows: ExhaustionRow[];
  /** Aggressive volume per equal price band, from the inside-most band toward the extreme (all counted markets together, USD). */
  bands?: number[];
  /** The same per-band figures in the coin, each row over its own mid price. */
  coins?: number[];
  /** The candle's total traded volume in USD (the denominator of the inside-most band's share). */
  total?: number;
}

export interface ExhaustionResult {
  exact: boolean;
  /** False when the rows cannot resolve equal one-row-wide bands (one row or too narrow a price span): not judged. */
  judged: boolean;
  /** Whether the bar carried per-market parts, checked so that at least half the aggressor volume thins in its own market. */
  partsChecked: boolean;
  high: ExhaustionRun | null;
  low: ExhaustionRun | null;
}

/** RTB: per-band aggressive volume for an alert's figures, in USD and in the coin (each row over its own price). */
export interface ExhaustionBandFigures { bands: number[]; coins: number[] }
export interface ExhaustionDetail { high: ExhaustionBandFigures | null; low: ExhaustionBandFigures | null }

/** The detector over already-binned rows (the cache reuses them across frames). */
export function exhaustionFrom(map: ReadonlyMap<number, BinRow>, exact: boolean, options: ExhaustionOptions, stepHint = 0, detail?: ExhaustionDetail): ExhaustionResult {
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
  let tradedTotal = 0;
  for (const c of traded) tradedTotal += c.buy + c.sell;
  let lo = traded[0]!, hi = traded[0]!;
  for (const c of traded) { if (c.bin < lo.bin) lo = c; if (c.bin > hi.bin) hi = c; }
  const rowStep = stepHint > 0 && Number.isFinite(stepHint) ? stepHint : binStep(cells);
  const rows = hi.bin - lo.bin + 1;
  if (!(rows > 1) || !(rowStep > 0)) return { exact, judged: false, partsChecked, high: null, low: null };
  // The traded range runs from the bottom of the lowest traded row to the top of the highest; the outer zone is a share of
  // that price span and is split into equal price bands (not equal counts of whatever rows happen to exist).
  const spanPrice = rows * rowStep;
  const zonePrice = spanPrice * zoneShare;
  const bandPrice = zonePrice / bands;
  if (!(bandPrice > 0) || bandPrice + 1e-9 < rowStep) return { exact, judged: false, partsChecked, high: null, low: null };

  const run = (fromHigh: boolean, side: 'buy' | 'sell'): ExhaustionRun | null => {
    const aggs = new Array<number>(bands).fill(0);
    const coinAggs = new Array<number>(bands).fill(0); // RTB: coin figures for the hover and the alert
    const byVenue = partsChecked ? new Map<string, number[]>() : null;
    const zoneRows: BinRow[] = [];
    const topPrice = (hi.bin + 1) * rowStep, bottomPrice = lo.bin * rowStep;
    for (const c of traded) {
      const rowLow = c.bin * rowStep, rowHigh = rowLow + rowStep;
      // Distance from the extreme edge (0 at the extreme), clipped to the outer zone.
      const rawA = fromHigh ? topPrice - rowHigh : rowLow - bottomPrice;
      const rawB = fromHigh ? topPrice - rowLow : rowHigh - bottomPrice;
      const d0 = Math.max(0, Math.min(zonePrice, rawA));
      const d1 = Math.max(0, Math.min(zonePrice, rawB));
      if (!(d1 > d0)) continue;
      zoneRows.push(c);
      const aggressor = side === 'buy' ? c.buy : c.sell;
      if (!(aggressor > 0)) continue;
      const fracTotal = (d1 - d0) / rowStep;
      if (!(fracTotal > 0)) continue;
      // Equal bands from the extreme inward: k = 0 is the extreme band, k = bands - 1 the inside-most.
      for (let k = 0; k < bands; k++) {
        const b0 = k * bandPrice, b1 = (k + 1) * bandPrice;
        const overlap = Math.min(d1, b1) - Math.max(d0, b0);
        if (!(overlap > 0)) continue;
        const bi = bands - 1 - k;
        aggs[bi] += aggressor * (overlap / rowStep);
        { const mid = (c.bin + 0.5) * rowStep; if (mid > 0) coinAggs[bi] += (aggressor / mid) * (overlap / rowStep); }
        if (byVenue && c.parts) for (const [id, v] of c.parts) {
          let arr = byVenue.get(id);
          if (!arr) { arr = new Array<number>(bands).fill(0); byVenue.set(id, arr); }
          const venueAgg = side === 'buy' ? v.buy : v.sell;
          if (venueAgg > 0) arr[bi] += venueAgg * (overlap / rowStep);
        }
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
    if (detail) { const figures = { bands: aggs, coins: coinAggs }; if (fromHigh) detail.high = figures; else detail.low = figures; }
    return { rows: zoneRows.map(c => ({ low: c.low, buy: c.buy, sell: c.sell, aggressor: side === 'buy' ? c.buy : c.sell })), bands: aggs, coins: coinAggs, total: tradedTotal };
  };
  return { exact, judged: true, partsChecked, high: run(true, 'buy'), low: run(false, 'sell') };
}

/** The bin width implied by the cells actually present (adjacent bins differ by one step); zero if unknown. */
function binStep(cells: readonly BinRow[]): number {
  // Every BinRow.low is on the same step grid; adjacent bins are separated by `step`. Recover it from the low prices.
  if (cells.length < 2) return 0;
  let lo = Infinity, hi = -Infinity;
  for (const c of cells) { if (c.bin < lo) lo = c.bin; if (c.bin > hi) hi = c.bin; }
  const a = cells.find(c => c.bin === lo)!, b = cells.find(c => c.bin === hi)!;
  const diff = b.low - a.low, bins = hi - lo;
  if (bins > 0 && diff > 0 && Number.isFinite(diff / bins)) return diff / bins;
  return 0;
}


/**
 * Exhaustion at a candle's high or low: aggressive volume (buys into the high, sells into the low) shrinks across `minRows`
 * equal price bands (default 3) over the outer `zoneShare` (15 %) of the candle's traded price span. A row straddling a band
 * edge contributes by the share of its price range in each band (so a 21-row and a 26-row candle with the same profile judge
 * alike). Each band toward the extreme must be positive and shrink (strict by default; `strict: false` allows ties), the
 * inside-most band must hold at least `minStartShare` (5 %) of the candle's total volume and `minShrink` (3×) the extreme
 * band. Where the bar carries per-market parts, markets whose own aggressor volume shrinks in every band must hold at least
 * half the zone's aggressor volume. A one-row candle or one whose span cannot give every band a row is not judged
 * (`judged: false`). Dust rows (under 0.01 % of the candle) never set the extreme.
 */
export function exhaustionOf(bar: Pick<Bar, 't' | 'rows' | 'minutes' | 'parts'>, ctx: SignalContext, options: Partial<ExhaustionOptions> = {}): ExhaustionResult {
  return exhaustionOfDetailed(bar, ctx, options).result;
}

/** RTB: the detector's result plus its per-band aggressive volume figures for alerts. */
export function exhaustionOfDetailed(bar: Pick<Bar, 't' | 'rows' | 'minutes' | 'parts'>, ctx: SignalContext, options: Partial<ExhaustionOptions> = {}): { result: ExhaustionResult; detail: ExhaustionDetail } {
  const exact = candleExact(bar, ctx);
  const detail: ExhaustionDetail = { high: null, low: null };
  const resolved = {
    minRows: options.minRows ?? EXHAUSTION_DEFAULTS.minRows,
    minStartShare: options.minStartShare ?? EXHAUSTION_DEFAULTS.minStartShare,
    strict: options.strict ?? EXHAUSTION_DEFAULTS.strict,
    zoneShare: options.zoneShare ?? EXHAUSTION_DEFAULTS.zoneShare,
    minShrink: options.minShrink ?? EXHAUSTION_DEFAULTS.minShrink,
  };
  const result = exhaustionFrom(binRows(bar.rows, ctx.step, bar.parts), exact, resolved, ctx.step, detail);
  return { result, detail };
}

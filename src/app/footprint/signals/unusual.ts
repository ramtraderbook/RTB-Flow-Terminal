// RTB: unusual cells detector (pure). A cell stands out when its volume exceeds what the same price row of recent
// fully recorded closed candles would lead one to expect, through the page's one anomaly rule (anomaly.ts).
import type { Bar } from '../types.ts';
import { WARMUP } from '../../anomaly.ts';
import { binRows, candleExact, type BinRow, type SignalContext } from './common.ts';

export interface UnusualOptions {
  /** Number of previous fully recorded closed candles searched for the baseline rows. */
  length: number;
  /** Standard deviations above the rolling mean (the shared anomaly rule's sensitivity). */
  mult: number;
}

/** Chosen on a live BTC day (5m and 15m): 1.7 % and 1.4 % of cells marked, inside the 1-3 % signal-channel target. */
export const UNUSUAL_DEFAULTS: Readonly<UnusualOptions> = Object.freeze({ length: 30, mult: 2 });

export interface UnusualCell {
  low: number;
  volume: number;
  /** The threshold the cell exceeded (mean + mult * sd of the same price row's baseline values). */
  threshold: number;
  /** How many standard deviations above the baseline mean (0 when the baseline is flat). */
  sigma: number;
}

export interface UnusualResult {
  exact: boolean;
  cells: UnusualCell[];
}

/** The same arithmetic as `anomalies` at the last value of `[...baseline, volume]` with `length = baseline.length`
 * (mean and population sd in two passes, `mean + mult * sd`, strict `>`), without allocating three arrays for every cell. */
export function judgeWindow(values: readonly number[], start: number, volume: number, mult: number): { threshold: number; sigma: number } | null {
  const n = values.length - start;
  if (!(n > 0)) return null;
  let sum = 0;
  for (let i = start; i < values.length; i++) sum += values[i]!;
  const mean = sum / n;
  let square = 0;
  for (let i = start; i < values.length; i++) { const d = values[i]! - mean; square += d * d; }
  const sd = Math.sqrt(square / n);
  const threshold = mean + mult * sd;
  if (!(volume > threshold)) return null;
  return { threshold, sigma: sd > 0 ? (volume - mean) / sd : 0 };
}

function judgeCell(baseline: readonly number[], volume: number, mult: number): { threshold: number; sigma: number } | null {
  return judgeWindow(baseline, 0, volume, mult);
}

/**
 * The detector over already-binned current cells and a per-bin baseline map built from the previous `length` exact candles
 * chronologically. `rowsSeen` is the total positive row volumes in those baseline candles (the `WARMUP` guard).
 */
export function unusualFromCells(cells: readonly BinRow[], byBin: ReadonlyMap<number, readonly number[]>, rowsSeen: number, exact: boolean, mult: number): UnusualResult | undefined {
  if (rowsSeen < WARMUP) return undefined;
  const flagged: UnusualCell[] = [];
  for (const cell of cells) {
    const volume = cell.buy + cell.sell;
    if (!(volume > 0)) continue;
    const baseline = byBin.get(cell.bin);
    if (!baseline || baseline.length < WARMUP) continue;
    const found = judgeCell(baseline, volume, mult);
    if (!found) continue;
    flagged.push({ low: cell.low, volume, threshold: found.threshold, sigma: found.sigma });
  }
  if (flagged.length > 1) flagged.sort((a, b) => a.low - b.low);
  return { exact, cells: flagged };
}

/**
 * Cells of `bar` whose volume stands out against the same price row on the same step in recent closed, fully recorded candles.
 * `history` may include the current bar and later ones; only bars strictly before `bar.t` that are exact count, and the previous `length`
 * of them are searched. Each price row's baseline is the volumes that row actually traded in those candles (empty rows of a candle are
 * not zero observations; a new price level with no history is not flagged). Each cell is judged through the shared anomaly rule over
 * its row's baseline plus itself, so its own volume never raises its own bar, and a row with fewer than `WARMUP` baseline values is not
 * judged. Returns undefined while fewer than `length` exact baseline candles exist or when the baseline holds fewer than `WARMUP` row
 * values in total. A forming or incomplete current candle still yields cells with `exact: false`.
 */
export function unusualOf(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, history: Iterable<Pick<Bar, 't' | 'rows' | 'minutes'>>, ctx: SignalContext, options: Partial<UnusualOptions> = {}): UnusualResult | undefined {
  const length = Math.max(1, Math.floor(options.length ?? UNUSUAL_DEFAULTS.length));
  const mult = Number.isFinite(options.mult ?? UNUSUAL_DEFAULTS.mult) ? (options.mult ?? UNUSUAL_DEFAULTS.mult) : UNUSUAL_DEFAULTS.mult;
  const exactBaseline: Pick<Bar, 't' | 'rows' | 'minutes'>[] = [];
  for (const other of history) {
    if (other.t >= bar.t) continue;
    if (!candleExact(other, ctx)) continue;
    exactBaseline.push(other);
  }
  if (exactBaseline.length < length) return undefined;
  exactBaseline.sort((a, b) => a.t - b.t);
  const baselineBars = exactBaseline.slice(exactBaseline.length - length);
  const byBin = new Map<number, number[]>();
  let rowsSeen = 0;
  for (const b of baselineBars) {
    for (const cell of binRows(b.rows, ctx.step).values()) {
      const volume = cell.buy + cell.sell;
      if (!(volume > 0)) continue;
      let list = byBin.get(cell.bin);
      if (!list) { list = []; byBin.set(cell.bin, list); }
      list.push(volume);
      rowsSeen++;
    }
  }
  return unusualFromCells([...binRows(bar.rows, ctx.step).values()], byBin, rowsSeen, candleExact(bar, ctx), mult);
}

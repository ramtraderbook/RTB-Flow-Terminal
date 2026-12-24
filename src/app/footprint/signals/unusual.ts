// RTB: unusual cells detector (pure). A cell stands out when its volume exceeds what the rows of recent fully recorded
// closed candles would lead one to expect, through the page's one anomaly rule (anomaly.ts). Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { WARMUP } from '../../anomaly.ts';
import { binRows, candleExact, type BinRow, type SignalContext } from './common.ts';

export interface UnusualOptions {
  /** Number of recent fully recorded closed candles searched for the baseline rows; they must also fall inside that many slots. */
  length: number;
  /** Standard deviations above the recent rows' mean (the shared anomaly rule's sensitivity). */
  mult: number;
  /** Keep at most this many strongest cells per candle (default 3) so one spike never lights a third of a candle's rows. */
  maxCells: number;
}

/** Measured on 3 days of live BTC perps (2026-12-21..24): 1.3–1.9 % of positive cells at 1m, 1.2–1.6 % at 5m, 1.0–1.6 % at 15m, 0.1–0.5 % at 1h (about half the 1h cells had a full baseline); see docs/rtb/footprint-signals.md. */
export const UNUSUAL_DEFAULTS: Readonly<UnusualOptions> = Object.freeze({ length: 30, mult: 3.5, maxCells: 3 });

/** The baseline's time limit: the previous `length` exact candles must lie within this many times `length` candle slots before the bar. */
export const UNUSUAL_SPAN_FACTOR = 2;

/** Earliest time a baseline bar may have for the bar at `t`: older bars are outside the recent stretch and never used. */
export function unusualBaselineCutoff(t: number, length: number, tfMs: number): number {
  return t - length * UNUSUAL_SPAN_FACTOR * tfMs;
}

/** What the recording keeps (a week): a baseline that needs more can never be had, so it is neither asked for nor judged. */
export const UNUSUAL_KEPT_MS = 7 * 86_400_000;
/** Whether `length` candles before one can ever be held at this timeframe. */
export const unusualCanJudge = (tfMs: number): boolean => tfMs > 0 && UNUSUAL_DEFAULTS.length * tfMs < UNUSUAL_KEPT_MS;
/** Start of the bars to load so the candle at `from` can be judged: the whole allowed stretch, never more than is kept. */
export function unusualLoadFrom(from: number, tfMs: number): number {
  return unusualCanJudge(tfMs) ? from - Math.min(UNUSUAL_DEFAULTS.length * UNUSUAL_SPAN_FACTOR * tfMs, UNUSUAL_KEPT_MS) : from;
}

export interface UnusualCell {
  low: number;
  volume: number;
  /** The threshold the cell exceeded (mean + mult * sd of the recent candles' row volumes). */
  threshold: number;
  /** How many standard deviations above the baseline mean (0 when the baseline is flat). */
  sigma: number;
}

export interface UnusualResult {
  exact: boolean;
  cells: UnusualCell[];
}

/** The same arithmetic as `anomalies` at the last value of `[...baseline, volume]` with `length = baseline.length`
 * (mean and population sd in two passes, `mean + mult * sd`, strict `>`), without allocating three arrays per call. */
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

/**
 * The detector over already-binned current cells and the pooled positive row volumes of the recent `length` exact candles
 * (`values[start..]`, chronological). Mean and population sd are worked out once for the whole baseline; every current cell is
 * judged against it, so a price row never seen before is judged like any other. Returns undefined while the baseline holds fewer
 * than `WARMUP` row values.
 */
export function unusualFromVolumes(cells: readonly BinRow[], values: readonly number[], start: number, exact: boolean, mult: number, maxCells = UNUSUAL_DEFAULTS.maxCells): UnusualResult | undefined {
  const n = values.length - start;
  if (n < WARMUP) return undefined;
  let sum = 0;
  for (let i = start; i < values.length; i++) sum += values[i]!;
  const mean = sum / n;
  let square = 0;
  for (let i = start; i < values.length; i++) { const d = values[i]! - mean; square += d * d; }
  const sd = Math.sqrt(square / n);
  const threshold = mean + mult * sd;
  const flagged: UnusualCell[] = [];
  for (const cell of cells) {
    const volume = cell.buy + cell.sell;
    if (!(volume > 0) || !(volume > threshold)) continue;
    flagged.push({ low: cell.low, volume, threshold, sigma: sd > 0 ? (volume - mean) / sd : 0 });
  }
  return { exact, cells: strongestCells(flagged, maxCells) };
}

/** Keep at most  strongest flagged cells (largest sigma, then volume), returned ascending by low price. */
function strongestCells(flagged: UnusualCell[], maxCells: number): UnusualCell[] {
  const cap = Math.max(1, Math.floor(Number.isFinite(maxCells) ? maxCells : UNUSUAL_DEFAULTS.maxCells));
  let kept = flagged;
  if (kept.length > cap) {
    kept = [...kept].sort((a, b) => b.sigma - a.sigma || b.volume - a.volume || a.low - b.low).slice(0, cap);
  }
  if (kept.length > 1) kept.sort((a, b) => a.low - b.low);
  return kept;
}

/** Backwards-compatible helper: judge current cells against per-bin value arrays (old same-price baseline shape). */
export function unusualFromCells(cells: readonly BinRow[], byBin: ReadonlyMap<number, readonly number[]>, rowsSeen: number, exact: boolean, mult: number, maxCells = UNUSUAL_DEFAULTS.maxCells): UnusualResult | undefined {
  if (rowsSeen < WARMUP) return undefined;
  const flagged: UnusualCell[] = [];
  for (const cell of cells) {
    const volume = cell.buy + cell.sell;
    if (!(volume > 0)) continue;
    const baseline = byBin.get(cell.bin);
    if (!baseline || baseline.length < WARMUP) continue;
    const found = judgeWindow(baseline, 0, volume, mult);
    if (!found) continue;
    flagged.push({ low: cell.low, volume, threshold: found.threshold, sigma: found.sigma });
  }
  return { exact, cells: strongestCells(flagged, maxCells) };
}

/**
 * Cells of `bar` whose volume stands out against the positive row volumes of the previous `length` fully recorded closed candles
 * that fall inside the recent stretch (`[bar.t - 2 * length * tfMs, bar.t)`): fewer than `length` exact candles there means the candle
 * is not judged (`undefined`), so a long hole in the recording leaves no baseline rather than reaching back before it.
 * Every current cell is compared with the pooled row distribution (mean + mult × population sd, strict >), so a new price level is
 * judged too; the current candle never enters its own baseline. A forming or incomplete current candle still yields cells with
 * `exact: false`.
 */
export function unusualOf(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, history: Iterable<Pick<Bar, 't' | 'rows' | 'minutes'>>, ctx: SignalContext, options: Partial<UnusualOptions> = {}): UnusualResult | undefined {
  const length = Math.max(1, Math.floor(options.length ?? UNUSUAL_DEFAULTS.length));
  const mult = Number.isFinite(options.mult ?? UNUSUAL_DEFAULTS.mult) ? (options.mult ?? UNUSUAL_DEFAULTS.mult) : UNUSUAL_DEFAULTS.mult;
  const maxCells = Math.max(1, Math.floor(options.maxCells ?? UNUSUAL_DEFAULTS.maxCells));
  const cutoff = unusualBaselineCutoff(bar.t, length, ctx.tfMs);
  const exactBaseline: Pick<Bar, 't' | 'rows' | 'minutes'>[] = [];
  for (const other of history) {
    if (other.t >= bar.t || other.t < cutoff) continue;
    if (!candleExact(other, ctx)) continue;
    exactBaseline.push(other);
  }
  if (exactBaseline.length < length) return undefined;
  exactBaseline.sort((a, b) => a.t - b.t);
  const baselineBars = exactBaseline.slice(exactBaseline.length - length);
  const baselineVolumes: number[] = [];
  for (const b of baselineBars) {
    for (const cell of binRows(b.rows, ctx.step).values()) {
      const volume = cell.buy + cell.sell;
      if (volume > 0) baselineVolumes.push(volume);
    }
  }
  return unusualFromVolumes([...binRows(bar.rows, ctx.step).values()], baselineVolumes, 0, candleExact(bar, ctx), mult, maxCells);
}

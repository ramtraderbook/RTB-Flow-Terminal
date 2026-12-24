// RTB: shared pure helpers for the footprint signal detectors (no drawing, no settings UI, no texts).
import type { Bar, Row, VenuePart } from '../types.ts';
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
  /** True while replaying: only then does the page clock cut large orders (`ctx.now`); live pages keep every held print. */
  replay?: boolean;
}

/** One market's volume in a price bin. */
export interface PartVolume { buy: number; sell: number }

/** One price row after rows with the same bin are added together. `low` is the lowest row low seen in the bin. */
export interface BinRow {
  bin: number;
  low: number;
  buy: number;
  sell: number;
  /** Per-market parts added up in the bin (present when the bar carried `parts`). */
  parts?: Map<string, PartVolume>;
}

/**
 * A row under this share of the candle's total volume is dust and is ignored when finding the extreme rows of exhaustion: a $0.01 trade one row beyond the high must not move the extreme. 0.01 %.
 */
export const EXTREME_MIN_SHARE = 0.0001;

/**
 * Rows grouped by price bin on `step`, summing duplicate bins without depending on row order. Empty (or invalid) steps yield no rows.
 * When `parts` is supplied (aligned to `rows`), each bin also carries its per-market buy/sell sums.
 */
export function binRows(rows: readonly Row[], step: number, parts?: readonly VenuePart[][]): Map<number, BinRow> {
  const out = new Map<number, BinRow>();
  if (!(step > 0) || !Number.isFinite(step)) return out;
  for (let i = 0; i < rows.length; i++) {
    const [low, buy, sell] = rows[i]!;
    if (!Number.isFinite(low) || !Number.isFinite(buy) || !Number.isFinite(sell)) continue;
    const bin = Math.round(low / step);
    let held = out.get(bin);
    if (!held) { held = { bin, low, buy: 0, sell: 0 }; out.set(bin, held); }
    held.buy += buy; held.sell += sell;
    if (low < held.low) held.low = low;
    const rowParts = parts?.[i];
    if (rowParts && rowParts.length) {
      let byVenue = held.parts;
      if (!byVenue) { byVenue = new Map(); held.parts = byVenue; }
      for (const [id, pbuy, psell] of rowParts) {
        if (!Number.isFinite(pbuy) || !Number.isFinite(psell)) continue;
        let v = byVenue.get(id);
        if (!v) { v = { buy: 0, sell: 0 }; byVenue.set(id, v); }
        v.buy += pbuy; v.sell += psell;
      }
    }
  }
  return out;
}

/** Whether any bin carries per-market parts. */
export function hasParts(cells: readonly BinRow[]): boolean {
  for (const c of cells) if (c.parts && c.parts.size > 0) return true;
  return false;
}

/** The traded rows worth judging (not dust), ascending by bin when input order is arbitrary. */
export function tradedCells(cells: readonly BinRow[], total: number, minShare = EXTREME_MIN_SHARE): BinRow[] {
  if (!(total > 0)) return [];
  const min = Math.max(0, minShare) * total;
  const kept: BinRow[] = [];
  for (const c of cells) {
    const volume = c.buy + c.sell;
    if (volume > 0 && volume >= min) kept.push(c);
  }
  if (kept.length) return kept;
  // Only possible when the share is positive and there are more rows than 1/share of equal tiny volume: use every traded row.
  for (const c of cells) if (c.buy + c.sell > 0) kept.push(c);
  return kept;
}

/** Whether a candle is closed and fully recorded, using the footprint's one coverage rule (`valueApprox`). */
export function candleExact(bar: Pick<Bar, 't' | 'minutes'>, ctx: Pick<SignalContext, 'tfMs' | 'now' | 'sourceNow'>): boolean {
  return !valueApprox(bar, bar.t, ctx.tfMs, ctx.now, ctx.sourceNow ?? ctx.now);
}

// RTB: signal end-piece geometry: column reservation, priority and non-overlapping placement (T18, system B).
// Every mark's ink is surrounded by a solid panel-colour halo (SIGNAL_HALO_PX). Placement lays out the outer
// halo footprints, separated by SIGNAL_STACK_GAP_PX clear pixels, inside the row and the reserved end piece; ink
// boxes stay inside their halo. A single mark keeps its full size; stacked marks scale down together only where the row lacks room,
// and lower priorities drop when even the minimum stack scale (0.5) cannot fit.
import type { BigOrderSide } from './signals/big-orders.ts';
import { SIGNAL_END_PIECE_PX, signalReserve, type SignalSettingsShape } from './signal-settings.ts';

export interface BaseRowLayout { body: number; candleCenter: number; colLeft: number; colWidth: number }
export interface SignalLayout extends BaseRowLayout { /** Whether an end piece was carved out of the column. */ endPiece: number }

/**
 * The row column geometry with the end piece reserved while any end-piece mark switch is on. With every switch off (or no
 * settings) the very object upstream `footprintLayout` returned is passed through unchanged (S3).
 */
export function signalRowLayout<T extends BaseRowLayout>(base: T, settings: SignalSettingsShape): T & { endPiece?: number } {
  const reserve = signalReserve(settings);
  if (!(reserve > 0)) return base;
  return { ...base, colWidth: Math.max(1, base.colWidth - reserve), endPiece: Math.min(reserve, Math.max(0, base.colWidth - 1)) };
}

/** Width of the row's column including the signal end piece: the hit area of a footprint row while marks reserve room. */
export function signalRowHitWidth(layout: BaseRowLayout & { endPiece?: number }): number {
  return layout.colWidth + (layout.endPiece ?? 0);
}

export const SIGNAL_MARK_PRIORITY = ['orders', 'exhaustion', 'unusual'] as const;
export type SignalMarkKind = (typeof SIGNAL_MARK_PRIORITY)[number];

export interface SignalBox { x: number; y: number; w: number; h: number }

export interface SignalExhaustionInput {
  exact: boolean; width: number; aggressor: number; side: 'buy' | 'sell'; runIndex: number; runLength: number;
  run?: readonly { low: number; aggressor: number }[];
  /** Aggressive volume per equal price band, from the inside-most band toward the extreme (USD). */
  bands?: readonly number[];
  /** The same per-band figures in the coin. */
  coins?: readonly number[];
  /** The candle's total traded volume in USD (for each band's share). */
  total?: number;
}
export interface SignalUnusualInput { exact: boolean; cell: { low: number; volume: number; threshold: number; sigma: number } }
export interface SignalOrdersInput { exact: boolean; buy?: BigOrderSide; sell?: BigOrderSide }

export interface SignalRowInput {
  exhaustion?: SignalExhaustionInput;
  /** Every exhaustion side placed on this drawn row, high first then low (both stay here when one drawn row holds both extremes). */
  exhaustions?: SignalExhaustionInput[];
  unusual?: SignalUnusualInput;
  orders?: SignalOrdersInput;
}

export interface PlacedMarkBase { kind: SignalMarkKind; exact: boolean; box: SignalBox; /** Halo box around the ink: the ink box expanded by SIGNAL_HALO_PX on every side. */ halo: SignalBox; /** Scale applied to the single-mark shape (1 alone, smaller only when stacked). */ scale: number }
export interface PlacedExhaustionMark extends PlacedMarkBase { kind: 'exhaustion'; input: SignalExhaustionInput }
export interface PlacedUnusualMark extends PlacedMarkBase { kind: 'unusual'; input: SignalUnusualInput }
export interface PlacedOrdersMark extends PlacedMarkBase { kind: 'orders'; input: SignalOrdersInput; sides: readonly ('buy' | 'sell')[] }
export type PlacedSignalMark = PlacedExhaustionMark | PlacedUnusualMark | PlacedOrdersMark;

export interface RowPlacement { rowTop: number; rowH: number; colRight: number; endW?: number; pitch?: number }
export interface RowPlacementResult { marks: PlacedSignalMark[]; dropped: SignalMarkKind[] }

/** Solid halo thickness around every mark's ink, in CSS px (the same panel-colour approach as the POC marks and numbers). */
export const SIGNAL_HALO_PX = 1;
/** Clear gap kept between the halo footprints of stacked marks, in CSS px; ink shapes are 2 * SIGNAL_HALO_PX + this apart. */
export const SIGNAL_STACK_GAP_PX = 1;
/** Stacked marks keep their single-mark size where the row has room, shrink together where it does not, never under this share. */
export const SIGNAL_MIN_STACK_SCALE = 0.5;

/**
 * Natural sizes in CSS px, matching the system B artboard (14 px end piece; shapes at its left side) with the
 * readability follow-up: a single side pennant is about 8 x 7.6 px, both sides stack at 9 px, and the neutral
 * shapes use the end piece's height. `x` is the outer halo's left offset from the column's right edge (the old ink
 * offset), so the visible halo is never nearer to a number than the old mark ink was (the ink itself is 1 px farther).
 */
export const SIGNAL_SHAPE = Object.freeze({
  exhaustion: { maxW: 8.2, minW: 2.2, h: 8.9, x: 1.3, tabs: 3, tabH: 2.3, gap: 1 },
  unusual: { w: 7.6, h: 8.0, x: 1.5 },
  orders: { w: 8.0, h: 7.6, bothH: 9.0, bothAloneH: 13, x: 1.0 },
});

/** Shrinking-tab width of one exhaustion row: the inside-most row is widest, the extreme narrowest. */
export function exhaustionTabWidth(runIndex: number, runLength: number): number {
  const { maxW, minW } = SIGNAL_SHAPE.exhaustion;
  if (!(runLength > 1)) return maxW;
  const k = Math.max(0, Math.min(runLength - 1, Math.floor(runIndex)));
  return minW + (maxW - minW) * (runLength - 1 - k) / (runLength - 1);
}

/** The halo footprint of a placed ink box: expanded by SIGNAL_HALO_PX on every side. */
export function signalHaloBox(box: SignalBox): SignalBox {
  return { x: box.x - SIGNAL_HALO_PX, y: box.y - SIGNAL_HALO_PX, w: box.w + 2 * SIGNAL_HALO_PX, h: box.h + 2 * SIGNAL_HALO_PX };
}

interface Candidate { kind: SignalMarkKind; fullW: number; fullH: number; /** Height where the mark is alone on its row and the row has more room than `fullH`. */ aloneMaxH?: number; x: number; make: (box: SignalBox, scale: number) => PlacedSignalMark }
const isOrders = (v: PlacedSignalMark): v is PlacedOrdersMark => v.kind === 'orders';
export { isOrders };

/**
 * Place one row's signal facts in the end piece. A row with one mark uses its full shape (pennant ~8 x 7-8 px,
 * exhaustion tabs, neutral tab); when marks are stacked (including two order sides inside one orders mark) they
 * shrink together to fit, never below SIGNAL_MIN_STACK_SCALE, and the lowest priorities drop (orders > exhaustion
 * > unusual) rather than overlap. Every ink box lies inside its halo box, halos stay at least
 * SIGNAL_STACK_GAP_PX apart and wholly inside `[colRight, colRight + endW]` and the painted row.
 */
export function placeSignalMarks(facts: SignalRowInput, o: RowPlacement): RowPlacementResult {
  const endW = o.endW ?? SIGNAL_END_PIECE_PX, rowH = Math.max(0, o.rowH), colRight = o.colRight;
  const candidates: Candidate[] = [];
  if (facts.orders) {
    const sides: ('buy' | 'sell')[] = [];
    if (facts.orders.sell && facts.orders.sell.count > 0) sides.push('sell');
    if (facts.orders.buy && facts.orders.buy.count > 0) sides.push('buy');
    if (sides.length) {
      const h = sides.length > 1 ? SIGNAL_SHAPE.orders.bothH : SIGNAL_SHAPE.orders.h;
      candidates.push({
        kind: 'orders', fullW: SIGNAL_SHAPE.orders.w, fullH: h, ...(sides.length > 1 ? { aloneMaxH: SIGNAL_SHAPE.orders.bothAloneH } : {}), x: SIGNAL_SHAPE.orders.x,
        make: (box, scale) => ({ kind: 'orders', exact: facts.orders!.exact, box, halo: signalHaloBox(box), input: facts.orders!, sides, scale }),
      });
    }
  }
  const exhaustions = facts.exhaustions ?? (facts.exhaustion ? [facts.exhaustion] : []);
  for (const ex of exhaustions) {
    const w = Math.max(SIGNAL_SHAPE.exhaustion.minW, Math.min(SIGNAL_SHAPE.exhaustion.maxW, ex.width));
    candidates.push({
      kind: 'exhaustion', fullW: w, fullH: SIGNAL_SHAPE.exhaustion.h, x: SIGNAL_SHAPE.exhaustion.x,
      make: (box, scale) => ({ kind: 'exhaustion', exact: ex.exact, box, halo: signalHaloBox(box), input: ex, scale }),
    });
  }
  if (facts.unusual) {
    candidates.push({
      kind: 'unusual', fullW: SIGNAL_SHAPE.unusual.w, fullH: SIGNAL_SHAPE.unusual.h, x: SIGNAL_SHAPE.unusual.x,
      make: (box, scale) => ({ kind: 'unusual', exact: facts.unusual!.exact, box, halo: signalHaloBox(box), input: facts.unusual!, scale }),
    });
  }

  const order = new Map<SignalMarkKind, number>(SIGNAL_MARK_PRIORITY.map((k, i) => [k, i]));
  candidates.sort((a, b) => order.get(a.kind)! - order.get(b.kind)!);
  const dropped: SignalMarkKind[] = [];
  let accepted = candidates.slice();
  interface Fit { s: number; outerHeights: number[]; totalOuter: number }
  const fitOf = (list: Candidate[]): Fit | null => {
    if (!list.length) return null;
    for (const c of list) if (!(c.x + 2 * SIGNAL_HALO_PX < endW - 1e-9)) return null;
    const fullOuter = (c: Candidate): number => c.fullH + 2 * SIGNAL_HALO_PX;
    if (list.length === 1) {
      const outer = fullOuter(list[0]!);
      if (outer > rowH + 1e-9) return null; // a single mark is never shrunk to fit a row too short for it
      const grown = Math.max(outer, Math.min((list[0]!.aloneMaxH ?? 0) + 2 * SIGNAL_HALO_PX, rowH));
      return { s: 1, outerHeights: [grown], totalOuter: grown };
    }
    const gap = SIGNAL_STACK_GAP_PX;
    const roomy = list.map(c => (c.aloneMaxH ?? c.fullH) + 2 * SIGNAL_HALO_PX);
    const roomyTotal = roomy.reduce((sum, h) => sum + h, 0) + gap * (list.length - 1);
    if (roomyTotal <= rowH + 1e-9) return { s: 1, outerHeights: roomy, totalOuter: roomyTotal };
    const availInk = rowH - list.length * 2 * SIGNAL_HALO_PX - (list.length - 1) * gap;
    if (!(availInk > 0)) return null;
    let sumFull = 0;
    for (const c of list) sumFull += c.fullH;
    const s = Math.min(1, availInk / sumFull);
    if (s < SIGNAL_MIN_STACK_SCALE - 1e-9) return null;
    const outerHeights = list.map(c => c.fullH * s + 2 * SIGNAL_HALO_PX);
    const totalOuter = outerHeights.reduce((sum, h) => sum + h, 0) + gap * (list.length - 1);
    return { s, outerHeights, totalOuter };
  };
  let fit = fitOf(accepted);
  while (!fit && accepted.length) {
    const drop = accepted.pop()!; // lowest priority is last in the priority-sorted list
    dropped.push(drop.kind);
    fit = fitOf(accepted);
  }
  if (!fit || !accepted.length) return { marks: [], dropped };

  const gap = SIGNAL_STACK_GAP_PX, halo = SIGNAL_HALO_PX;
  let outerTop = o.rowTop + Math.max(0, (rowH - fit.totalOuter) / 2);
  const marks: PlacedSignalMark[] = [];
  for (let i = 0; i < accepted.length; i++) {
    const c = accepted[i]!;
    const inkAvail = endW - c.x - 2 * halo;
    const inkW = Math.min(c.fullW * fit.s, Math.max(0, inkAvail));
    if (!(inkW > 0.25)) { dropped.push(c.kind); outerTop += fit.outerHeights[i]! + gap; continue; }
    const inkH = fit.outerHeights[i]! - 2 * halo;
    const box: SignalBox = { x: colRight + c.x + halo, y: outerTop + halo, w: inkW, h: inkH };
    marks.push(c.make(box, fit.s));
    outerTop += fit.outerHeights[i]! + gap;
  }
  return { marks, dropped };
}

export interface BoxOverlap { x0: number; y0: number; x1: number; y1: number }
export const boxesOverlap = (a: SignalBox, b: SignalBox): boolean =>
  a.x < b.x + b.w - 1e-9 && a.x + a.w > b.x + 1e-9 && a.y < b.y + b.h - 1e-9 && a.y + a.h > b.y + 1e-9;

/** Whether a shape's ink box stays clear of the row column (bars/numbers) and inside its row's painted height. */
export const markClearOfColumn = (m: SignalBox, colRight: number, rowTop: number, rowH: number, endW = SIGNAL_END_PIECE_PX): boolean =>
  m.x >= colRight + 1 - 1e-9 && m.x + m.w <= colRight + endW + 1e-9 && m.y >= rowTop - 1e-9 && m.y + m.h <= rowTop + rowH + 1e-9;

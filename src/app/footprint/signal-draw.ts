// RTB: draws the footprint signal marks at the outer end of each marked row (system B, artboards 21/22), each over
// a solid panel-colour halo and clear of its neighbours (S1, S18 follow-up).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, LodFrame } from '../panes/footprint.ts';
import type { FootprintSettings } from './settings.ts';
import { footprintText, numberInk } from './ink.ts';
import { candleHalo } from './candle-draw.ts';
import { SIGNAL_END_PIECE_PX, signalMarksOn, signalReserve } from './signal-settings.ts';
import { placeSignalMarks, SIGNAL_HALO_PX, SIGNAL_SHAPE, type PlacedOrdersMark, type PlacedSignalMark, type SignalBox } from './signal-geometry.ts';
import { rowSignalFacts, type SignalsFrame } from './signal-view.ts';

/** Below this painted row height the marks have no readable form when no numbers print. */
export const SIGNAL_STANDALONE_MIN_ROW_PX = 9;
const BASE_ALPHA = 0.92;

function roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): boolean {
  const rr = (ctx as unknown as { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void }).roundRect;
  if (typeof rr !== 'function') return false;
  ctx.beginPath();
  rr.call(ctx, x, y, w, h, Math.min(r, w / 2, h / 2));
  return true;
}

function fillRound(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  if (roundedPath(ctx, x, y, w, h, r)) ctx.fill();
  else ctx.fillRect(x, y, w, h);
}

function strokeRound(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  if (roundedPath(ctx, x, y, w, h, r)) ctx.stroke();
  else ctx.strokeRect(x, y, w, h);
}

function drawExhaustion(ctx: CanvasRenderingContext2D, box: SignalBox, exact: boolean, neutral: string, halo: string, presenceAlpha: number): void {
  const { tabs, h } = SIGNAL_SHAPE.exhaustion, H = SIGNAL_HALO_PX, r = 1.1;
  const k = box.h / h, tabH = SIGNAL_SHAPE.exhaustion.tabH * k, gap = SIGNAL_SHAPE.exhaustion.gap * k;
  const rects = Array.from({ length: tabs }, (_, i) => ({ x: box.x, y: box.y + i * (tabH + gap), w: box.w * (tabs - i) / tabs, h: tabH }));
  ctx.save();
  ctx.lineJoin = 'round';
  // Pass 1: solid halo behind every tab (drawn first so one tab's halo never covers another's ink).
  ctx.globalAlpha = presenceAlpha;
  if (exact) {
    ctx.fillStyle = halo;
    for (const t of rects) fillRound(ctx, t.x - H, t.y - H, t.w + 2 * H, t.h + 2 * H, r + H);
  } else {
    ctx.strokeStyle = halo; ctx.lineWidth = 1.1 + 2 * H;
    for (const t of rects) strokeRound(ctx, t.x, t.y, t.w, t.h, r);
  }
  // Pass 2: the mark's ink.
  ctx.globalAlpha = presenceAlpha * BASE_ALPHA * (exact ? 0.88 : 0.8);
  ctx.fillStyle = neutral; ctx.strokeStyle = neutral; ctx.lineWidth = 1.1;
  for (const t of rects) {
    if (exact) fillRound(ctx, t.x, t.y, t.w, t.h, r);
    else strokeRound(ctx, t.x, t.y, t.w, t.h, r);
  }
  ctx.restore();
}

function drawUnusual(ctx: CanvasRenderingContext2D, box: SignalBox, exact: boolean, neutral: string, halo: string, presenceAlpha: number): void {
  const H = SIGNAL_HALO_PX, r = 2;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.globalAlpha = presenceAlpha;
  if (exact) {
    ctx.fillStyle = halo;
    fillRound(ctx, box.x - H, box.y - H, box.w + 2 * H, box.h + 2 * H, r + H);
  } else {
    ctx.strokeStyle = halo; ctx.lineWidth = 1.1 + 2 * H;
    strokeRound(ctx, box.x, box.y, box.w, box.h, r);
  }
  ctx.globalAlpha = presenceAlpha * BASE_ALPHA * (exact ? 0.9 : 0.82);
  ctx.fillStyle = neutral; ctx.strokeStyle = neutral; ctx.lineWidth = 1.1;
  if (exact) fillRound(ctx, box.x, box.y, box.w, box.h, r);
  else strokeRound(ctx, box.x, box.y, box.w, box.h, r);
  ctx.restore();
}

interface Pennant { side: 'buy' | 'sell'; cy: number; half: number }
/** Pennant geometry inside a mark's ink box; two sides stack with a clear 1 px gap between their ink bases. */
export function signalOrderPennants(box: SignalBox, sides: readonly ('buy' | 'sell')[]): Pennant[] {
  if (sides.length <= 1) return sides.length ? [{ side: sides[0]!, cy: box.y + box.h / 2, half: box.h / 2 }] : [];
  const gap = 1, each = Math.max(0, (box.h - gap) / 2), half = each / 2;
  return sides.map(side => ({ side, cy: side === 'sell' ? box.y + half : box.y + box.h - half, half }));
}

function pennantPath(ctx: CanvasRenderingContext2D, x: number, w: number, cy: number, half: number, side: 'buy' | 'sell'): void {
  ctx.beginPath();
  if (side === 'buy') { ctx.moveTo(x, cy - half); ctx.lineTo(x + w, cy); ctx.lineTo(x, cy + half); }
  else { ctx.moveTo(x + w, cy - half); ctx.lineTo(x, cy); ctx.lineTo(x + w, cy + half); }
  ctx.closePath();
}

function drawOrders(ctx: CanvasRenderingContext2D, mark: PlacedOrdersMark, p: Palette, halo: string, presenceAlpha: number): void {
  const { box, sides, exact } = mark, H = SIGNAL_HALO_PX;
  const pennants = signalOrderPennants(box, sides);
  ctx.save();
  ctx.lineJoin = 'round';
  // Pass 1: halo for every side pennant (stroke + fill for solid marks, a wider stroke for hollow/outlined marks).
  ctx.globalAlpha = presenceAlpha;
  ctx.fillStyle = halo; ctx.strokeStyle = halo;
  ctx.lineWidth = exact ? 2 * H : 1.1 + 2 * H;
  for (const pn of pennants) {
    pennantPath(ctx, box.x, box.w, pn.cy, pn.half, pn.side);
    ctx.stroke();
    if (exact) ctx.fill();
  }
  // Pass 2: side ink.
  ctx.globalAlpha = presenceAlpha * BASE_ALPHA * (exact ? 0.96 : 0.82);
  ctx.lineWidth = 1.1;
  for (const pn of pennants) {
    const ink = numberInk(pn.side, 'sides', p);
    ctx.fillStyle = ink; ctx.strokeStyle = ink;
    pennantPath(ctx, box.x, box.w, pn.cy, pn.half, pn.side);
    if (exact) ctx.fill(); else ctx.stroke();
  }
  ctx.restore();
}

function drawMark(ctx: CanvasRenderingContext2D, mark: PlacedSignalMark, p: Palette, neutral: string, halo: string, presenceAlpha: number): void {
  if (mark.kind === 'exhaustion') drawExhaustion(ctx, mark.box, mark.exact, neutral, halo, presenceAlpha);
  else if (mark.kind === 'unusual') drawUnusual(ctx, mark.box, mark.exact, neutral, halo, presenceAlpha);
  else drawOrders(ctx, mark, p, halo, presenceAlpha);
}

/**
 * Paint the signals of every row in view, after bars and numbers. With every mark switch off (or no frame) it
 * makes zero canvas calls. Shapes stay outside the reduced number column and fade with the footprint bars.
 * Each mark first gets its solid panel-colour halo (opaque at full presence), then its ink; only the strongest
 * rows' large orders are drawn (the hover still tells every row).
 */
export function paintSignalMarks(
  ctx: CanvasRenderingContext2D,
  data: FootprintData,
  lod: LodFrame,
  tf: string,
  view: View,
  pw: number,
  ph: number,
  p: Palette,
  layout: { colLeft: number; colWidth: number; endPiece?: number },
  settings: FootprintSettings,
  frame: SignalsFrame | null | undefined,
  until = Infinity,
): void {
  if (!frame?.active || !signalMarksOn(settings) || !(data.step > 0) || lod.barAlpha <= 0.005) return;
  const step = data.step, tfMs = (frame.ctx.tfMs > 0 ? frame.ctx.tfMs : 3_600_000);
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph));
  if (!(rowPx > 0)) return;
  const h = Math.max(1, rowPx - 1);
  const mode = settings.text ?? 'split';
  const prints = lod.sellBuyAlpha > 0.01 && mode !== 'none';
  // None where numbers do not print unless the row is still tall enough for the marks to read on their own.
  if (!prints && rowPx < SIGNAL_STANDALONE_MIN_ROW_PX) return;
  // RTB: marks set their own opacity (the numbers' level when numbers print, else the bars' level), the same in every
  // style, never the canvas opacity a row left behind (JD-B-101).
  const baseAlpha = prints ? lod.sellBuyAlpha : lod.barAlpha;
  const presence = Math.min(1, Math.max(0, lod.barAlpha / 0.25));
  if (!(presence > 0)) return;
  const neutral = footprintText(p), halo = candleHalo(p);
  const endW = layout.endPiece ?? signalReserve(settings) ?? SIGNAL_END_PIECE_PX;
  const colRight0 = layout.colLeft + layout.colWidth;
  for (const t of frame.visibleTimes) {
    const bar = data.bars.get(t);
    if (!bar || bar.t + tfMs > until || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const factsByBin = rowSignalFacts(frame, bar.t, step);
    if (!factsByBin.size) continue;
    const rows = new Map<number, number>();
    for (const r of bar.rows) rows.set(Math.round(r[0] / step), r[0]);
    const colRight = view.xOf(bar.t, pw) + colRight0;
    for (const [bin, facts] of factsByBin) {
      const low = rows.get(bin) ?? bin * step;
      const yTop = view.yOf(low + step, ph);
      if (yTop + h < 0 || yTop > ph) continue;
      const placed = placeSignalMarks(facts, { rowTop: yTop, rowH: h, colRight, endW });
      if (!placed.marks.length) continue;
      ctx.save();
      for (const mark of placed.marks) drawMark(ctx, mark, p, neutral, halo, baseAlpha * presence);
      ctx.restore();
    }
  }
}

// RTB: place the high/low price tags clear of footprint figures, marks and venue badges in Footprint mode (nothing changes outside the mode).
import { EXTREME_LEAD } from '../chart-extremes.ts';

export interface Box { x: number; y: number; w: number; h: number }
export interface ExtremeTagPlacement { left: number; top: number; w: number; h: number; leader: { x0: number; y0: number; x1: number; y1: number } }
export interface ModeExtremeTagInput { x: number; y: number; w: number; h: number; pw: number; ph: number; gap: number; high: boolean; avoid: readonly Box[] }

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w - 1e-6 && a.x + a.w > b.x + 1e-6 && a.y < b.y + b.h - 1e-6 && a.y + a.h > b.y + 1e-6;

/**
 * A price tag for the mode, never over a footprint figure, mark or venue badge (`avoid` boxes): above the wick for the high (below for the
 * low) where that fits, else on the candle's free side (right, then left), else on the other side of the wick; null where there is no room.
 */
export function modeExtremeTag(o: ModeExtremeTagInput): ExtremeTagPlacement | null {
  if (!Number.isFinite(o.x) || !Number.isFinite(o.y) || o.y < 0 || o.y > o.ph) return null;
  const fits = (box: Box): boolean => box.x >= 1 && box.y >= 1 && box.x + box.w <= o.pw - 2 && box.y + box.h <= o.ph - 1 && !o.avoid.some(a => overlaps(box, a));
  const topAt = (y: number): number => Math.max(1, Math.min(o.ph - o.h - 1, y - o.h / 2));
  const vertical = (above: boolean): ExtremeTagPlacement | null => {
    const top = above ? o.y - o.gap - o.h : o.y + o.gap;
    const left = Math.max(1, Math.min(o.pw - 2 - o.w, Math.round(o.x - o.w / 2)));
    const box = { x: left, y: top, w: o.w, h: o.h };
    if (!fits(box)) return null;
    const lx = Math.max(left, Math.min(left + o.w, o.x));
    return { left, top, w: o.w, h: o.h, leader: { x0: o.x, y0: o.y, x1: lx, y1: above ? top + o.h : top } };
  };
  const side = (right: boolean): ExtremeTagPlacement | null => {
    const from = right ? o.x + o.gap : o.x - o.gap, to = right ? from + EXTREME_LEAD : from - EXTREME_LEAD;
    const left = right ? to : to - o.w, top = topAt(o.y);
    const box = { x: left, y: top, w: o.w, h: o.h };
    if (!fits(box)) return null;
    return { left, top, w: o.w, h: o.h, leader: { x0: from, y0: o.y, x1: to, y1: o.y } };
  };
  const order = o.high ? [() => vertical(true), () => side(true), () => side(false), () => vertical(false)]
    : [() => vertical(false), () => side(true), () => side(false), () => vertical(true)];
  for (const candidate of order) { const placed = candidate(); if (placed) return placed; }
  return null;
}

/** The boxes of the footprint's row columns (figures, bars, venue badges and signal end-piece marks) drawn in a window. */
export function footprintColumnBoxes(
  bars: Iterable<{ t: number; rows: readonly (readonly [number, number, number])[] }>,
  o: { tfMs: number; pw: number; ph: number; step: number; xOf: (t: number, pw: number) => number; yOf: (p: number, ph: number) => number; colLeft: number; colWidth: number; from: number; to: number },
): Box[] {
  const out: Box[] = [];
  if (!(o.step > 0) || !(o.colWidth > 0)) return out;
  for (const bar of bars) {
    if (!bar.rows.length || bar.t + o.tfMs < o.from || bar.t > o.to) continue;
    let y0 = Infinity, y1 = -Infinity;
    for (const row of bar.rows) {
      const top = o.yOf(row[0] + o.step, o.ph), bottom = o.yOf(row[0], o.ph);
      if (Number.isFinite(top) && Number.isFinite(bottom)) { y0 = Math.min(y0, top); y1 = Math.max(y1, bottom); }
    }
    if (!(y1 > y0)) continue;
    out.push({ x: o.xOf(bar.t, o.pw) + o.colLeft, y: y0, w: o.colWidth, h: y1 - y0 });
  }
  return out;
}

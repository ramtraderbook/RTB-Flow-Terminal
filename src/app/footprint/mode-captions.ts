// RTB: overlay text and plates stay clear of Footprint mode data (figures, marks, venue badges, value brackets).
import type { Box } from './extreme-tag.ts';

export interface KeepRect { x0: number; y0: number; x1: number; y1: number }

const finiteBox = (b: Box): boolean => Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h) && b.w > 0 && b.h > 0;

/** Whether a rectangle `{ x, y, w, h }` overlaps any avoid box, with optional padding. */
export function modeBoxClear(box: Box, avoid: readonly Box[], pad = 0): boolean {
  if (!avoid.length) return true;
  return !avoid.some(a => finiteBox(a) && box.x < a.x + a.w + pad && box.x + box.w > a.x - pad && box.y < a.y + a.h + pad && box.y + box.h > a.y - pad);
}

/** Add avoided boxes (widened by `pad`) to a map overlay's keep-out rects. */
export function modeKeepOut(base: readonly KeepRect[], avoid: readonly Box[], pad = 2): KeepRect[] {
  if (!avoid.length) return [...base];
  return [...base, ...avoid.filter(finiteBox).map(b => ({ x0: b.x - pad, y0: b.y - pad, x1: b.x + b.w + pad, y1: b.y + b.h + pad }))];
}

/** Rect `{ x0, y0, x1, y1 }` of a box. */
export const modeRectOf = (b: Box): KeepRect => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });

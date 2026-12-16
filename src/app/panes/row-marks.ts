import type { Print } from '../prints.ts';
import type { LinkedMark } from './flow-link.ts';

/**
 * The marks of a flow column's row on the map (Karl, 2026-12-15: "I would see exactly where they happened"): up to a few thousand orders, far more
 * than circles can be told apart. The largest (`ROW_CIRCLES`) and every one of the largest size class are circles, as a bar's are; the others are
 * fine dots, drawn by size, so that no side is over the other. Circles that would hide each other and the candles are drawn smaller, all of
 * them alike (`CIRCLE_SHARE`): four days hold some 450 orders of $5M and more. They are placed once and drawn once into a picture of their own, kept while
 * the map stands where it stood to the pixel and copied at every drawing of the pointer's layer: a pointer moving along the row costs a copy.
 * Pure but for the canvas (tests/app-cvd-rows.test.mts).
 */
export const ROW_CIRCLES = 400;
/**
 * The most of their stretch of the plot the circles cover, added up, and the most where there are dots between them to be seen: over it they all
 * shrink by one factor, so an order twice the size still has twice the area, but none under `CIRCLE_MIN_R`. The exchange's mark then stays off
 * those under `MARK_R`, where it would hide the side's colour. The stretch counts as at least `CROWD_W` wide: a few orders of the last minutes on
 * a map of days stay as large as they are. A page with no server holds hours on a map that opens on days (2026-12-15).
 */
const CIRCLE_SHARE = 0.06, DOTTED_SHARE = 0.025, CIRCLE_MIN_R = 3, MARK_R = 9, CROWD_W = 160;
/** A dot's radius, and how far the outline the dots share goes round it. */
const DOT_R = 1.7, DOT_RING = 0.9;
/** How many dots are filled at once: each lot's buys together and its sells together, the one over the other by turns. */
const DOT_LOT = 96;

/** A row's order on the map; `dot`: drawn as one of the many; `bare`: a circle without its exchange's mark. */
export type RowMark = LinkedMark & { dot?: boolean; bare?: boolean };
/** `of`: how many of the row's fall in the stretch, in view or not. */
export interface RowFound { marks: readonly RowMark[]; of: number }

/** The map as the marks are placed on it: where a time and a price stand in its `w` by `h` plot, its stretch of time counted, and a circle's radius. */
export interface RowPlot {
  /** What all of it depends on (`plotKey`, and what the radius depends on). */
  key: string;
  w: number; h: number;
  x(t: number): number; y(price: number): number;
  /** The orders from `from` up to, not including, `until`; `end`: where the stretch ends now, which is not `until` where that is open. */
  from: number; until: number; end: number;
  r(usd: number, largest: number): number;
  /** Every order of this many dollars or more is a circle. */
  circleUsd: number;
}

/** Where the map stands, to the pixel of the screen: a map that follows the clock over days moves by one in a minute or two. */
export function plotKey(v: { t0: number; t1: number; p0: number; p1: number }, w: number, h: number, dpr: number, from: number): string {
  const ms = (v.t1 - v.t0) / (w * dpr), usd = (v.p1 - v.p0) / (h * dpr);
  return `${Math.round(v.t0 / ms)}|${ms.toPrecision(7)}|${Math.round(v.p0 / usd)}|${usd.toPrecision(7)}|${w}|${h}|${dpr}|${Math.max(-1, Math.round((from - v.t0) / ms))}`;
}

/** The row's orders (the largest first) on the map. */
export function placeRow(orders: readonly Print[], plot: RowPlot): RowFound {
  const marks: RowMark[] = [];
  let of = 0, area = 0, largest = 0;
  for (const print of orders) {
    if (print.t < plot.from || print.t >= plot.until) continue;
    const x = plot.x(print.t);
    if (x < 0 || x > plot.w) continue;
    if (!of++) largest = print.usd; // of the stretch: a reading of more than that can hold larger ones
    const y = plot.y(print.price);
    if (y < 0 || y > plot.h) continue;
    if (marks.length >= ROW_CIRCLES && print.usd < plot.circleUsd) { marks.push({ x, y, r: DOT_R, print, dot: true }); continue; }
    const r = plot.r(print.usd, largest);
    area += Math.PI * r * r; marks.push({ x, y, r, print });
  }
  const wide = Math.max(CROWD_W, Math.min(plot.w, plot.x(plot.end)) - Math.max(0, plot.x(plot.from)));
  const scale = Math.sqrt((marks.at(-1)?.dot ? DOTTED_SHARE : CIRCLE_SHARE) * wide * plot.h / area);
  if (scale < 1) for (const m of marks) if (!m.dot) { m.r = Math.max(Math.min(m.r, CIRCLE_MIN_R), m.r * scale); if (m.r < MARK_R) m.bare = true; }
  return { marks, of };
}

/** The last two rows placed (the one pointed at, and the one before it while the map's other marks come forward), worked out again only when their orders or the map changed. */
export class RowPlaces {
  #kept: { orders: readonly Print[]; key: string; found: RowFound }[] = [];
  place(orders: readonly Print[], plot: RowPlot): RowFound {
    const held = this.#kept.find(k => k.orders === orders && k.key === plot.key);
    if (held) return held.found;
    const found = placeRow(orders, plot);
    this.#kept = [{ orders, key: plot.key, found }, ...this.#kept.filter(k => k.orders !== orders)].slice(0, 2);
    return found;
  }
}

/** The picture of a row's marks: made once for the marks, the size and the colours, then copied. */
export class RowPicture {
  #canvas: HTMLCanvasElement | null = null;
  #of: { marks: readonly LinkedMark[]; w: number; h: number; dpr: number; palette: object; look: string } | null = null;
  /** How often it was drawn (what the frame checks read). */
  made = 0;
  /** `look`: what `circles` draws by besides the marks. */
  draw(ctx: CanvasRenderingContext2D, marks: readonly RowMark[], k: number, at: { w: number; h: number; dpr: number; look: string }, p: { text: string; panel: string; bid: string; ask: string }, circles: (ctx: CanvasRenderingContext2D, marks: readonly RowMark[]) => void): void {
    const { w, h, dpr, look } = at, of = this.#of;
    const canvas = this.#canvas ??= document.createElement('canvas');
    if (!of || of.marks !== marks || of.w !== w || of.h !== h || of.dpr !== dpr || of.palette !== p || of.look !== look) {
      this.#of = { marks, w, h, dpr, palette: p, look }; this.made++;
      const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      const on = canvas.getContext('2d')!;
      on.setTransform(1, 0, 0, 1, 0, 0); on.clearRect(0, 0, cw, ch); on.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintDots(on, marks.filter(m => m.dot), p);
      circles(on, marks.filter(m => !m.dot));
    }
    ctx.save(); ctx.globalAlpha = k; ctx.drawImage(canvas, 0, 0, w, h); ctx.restore();
  }
}

/** The dots: one outline under them all, then each in its side's colour, the smallest over the larger. */
function paintDots(ctx: CanvasRenderingContext2D, dots: readonly RowMark[], p: { text: string; bid: string; ask: string }): void {
  if (!dots.length) return;
  const fill = (some: readonly RowMark[], r: number, color: string): void => {
    ctx.fillStyle = color; ctx.beginPath();
    for (const m of some) { ctx.moveTo(m.x + r, m.y); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); }
    ctx.fill();
  };
  ctx.save();
  ctx.globalAlpha = 0.75; fill(dots, DOT_R + DOT_RING, p.text); ctx.globalAlpha = 1;
  // A fill for each dot, or a stamp copied for each, took 19 ms for 4,600 of them, over a frame; in lots it is 4.
  for (let i = 0; i < dots.length; i += DOT_LOT) {
    const lot = dots.slice(i, i + DOT_LOT), sides = i / DOT_LOT & 1 ? ['buy', 'sell'] as const : ['sell', 'buy'] as const;
    for (const side of sides) fill(lot.filter(m => m.print!.side === side), DOT_R, side === 'buy' ? p.bid : p.ask);
  }
  ctx.restore();
}

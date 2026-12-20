import type { Print } from '../prints.ts';
import type { LinkedMark } from './flow-link.ts';

/**
 * The marks of a flow column's row on the map (Karl, 2026-12-15: "I would see exactly where they happened"; 2026-12-17: every row as dots that stand
 * out). One scale for all the rows: an order's dot is as large as its dollars say (`rowRadius`), whatever else the row holds, so the rows compare as
 * they are pointed at one after another: the smaller the orders, the smaller the dots and the more of them. Each row shrunk to its own crowd had made
 * $5M look smaller than $100K (2026-12-17).
 *
 * Thousands of dots on one another are a smear, so an order is drawn only where it can be told from those drawn already, the largest first (`gapOf`),
 * in every row alike, or a row would have more of the larger than of the smaller; its box says of how many. Placed once and drawn once into a picture of their own, kept while
 * the map stands where it stood to the pixel and copied at every drawing of the pointer's layer: a pointer moving along the row costs a copy.
 * Pure but for the canvas (tests/app-cvd-rows.test.mts).
 */
/** `of`: how many of the row's fall in the stretch, in view or not; `within`: in view, drawn or not. */
export interface RowFound { marks: readonly LinkedMark[]; of: number; within: number }

/** The radius of an order of $25K in px, and the power of its dollars a radius grows by: $5M is five times as wide, and four thousand of the one and four hundred of the other can both be told apart. */
const BASE_R = 1.55, BASE_USD = 25_000, POWER = 0.3;
/** Zoomed in, where fewer share the map, the dots are larger: from this many ms a pixel down, up to this much. */
const GROW_MS_PX = 180_000, GROW_POWER = 0.25, GROW_MOST = 1.8;
export const rowGrow = (msPerPx: number): number => Math.max(1, Math.min(GROW_MOST, (GROW_MS_PX / msPerPx) ** GROW_POWER));
/** An order's radius before the zoom, `usd` in BTC's dollars. */
export const rowRadius = (usd: number): number => BASE_R * (usd / BASE_USD) ** POWER;
/** A sum's dot: smaller than any order's. */
export const SUM_R = 1.5;
/**
 * How far apart two dots stand at least, as a share of the two radii, for an order of radius `r` before the zoom: the small do not touch, or they run
 * together; the large, which are few, may lie on one another. The distance itself only grows with the order, so that a row of larger orders never
 * has more dots than one of smaller (tests/app-cvd-rows.test.mts).
 */
const gapOf = (r: number): number => r <= 5 ? 1 : 0.25 + 3.75 / r;
/** A light ring from this radius on, which the small have no room for: the dark one round them all sets them off from the candles. And the smallest circle an exchange's mark leaves the side's colour visible in. */
const RING_FROM = 2.6, MARK_R = 9;
const ringOf = (r: number): number => r < RING_FROM ? 0 : Math.min(1.6, (r - 2.2) * 0.6), haloOf = (r: number): number => Math.min(1.4, 0.8 * r);
/** The cells the dots drawn are looked up by, and the spots that remember what they were turned down for, in px. */
const CELL = 6, SPOT = 2;
/** How many dots are filled at once. */
const LOT = 96;

/** The map as the marks are placed on it: where a time and a price stand in its `w` by `h` plot, its stretch of time counted, and an order's radius. */
export interface RowPlot {
  /** What all of it depends on (`plotKey`, and what the radius depends on). */
  key: string;
  w: number; h: number;
  x(t: number): number; y(price: number): number;
  /** The orders from `from` up to, not including, `until`. */
  from: number; until: number;
  /** Before the zoom (`rowRadius`); `grow`: how many times as large it is drawn. */
  r(usd: number): number; grow: number;
}

/** Where the map stands, to the pixel of the screen: a map that follows the clock over days moves by one in a minute or two. */
export function plotKey(v: { t0: number; t1: number; p0: number; p1: number }, w: number, h: number, dpr: number, from: number): string {
  const ms = (v.t1 - v.t0) / (w * dpr), usd = (v.p1 - v.p0) / (h * dpr);
  return `${Math.round(v.t0 / ms)}|${ms.toPrecision(7)}|${Math.round(v.p0 / usd)}|${usd.toPrecision(7)}|${w}|${h}|${dpr}|${Math.max(-1, Math.round((from - v.t0) / ms))}`;
}

/** The row's orders (the largest first) on the map; `sums`: the dots its sums are drawn as, all of them alike and all drawn, each being so much money. */
export function placeRow(orders: readonly Print[], plot: RowPlot, sums = false): RowFound {
  const marks: LinkedMark[] = [], cols = Math.ceil(plot.w / CELL) + 1, rows = Math.ceil(plot.h / CELL) + 1;
  // The dots by the cell they stand in: the last one of each, and the one before each (an index and one, 0 for none). `by`: what an order in a spot of
  // the map was last turned down for, which is asked first: tens of thousands of orders fall on the few hundred places that are taken.
  const last = new Int32Array(cols * rows), before: number[] = [], wide = Math.ceil(plot.w / SPOT) + 1, by = new Int32Array(wide * (Math.ceil(plot.h / SPOT) + 1));
  let of = 0, within = 0, widest = 0;
  const free = (x: number, y: number, r: number, gap: number): boolean => {
    const spot = Math.floor(y / SPOT) * wide + Math.floor(x / SPOT), near = (n: number): boolean => { const m = marks[n - 1]!, dx = m.x - x, dy = m.y - y, d = gap * (m.r + r); return dx * dx + dy * dy < d * d; };
    if (by[spot] && near(by[spot])) return false;
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL), n = Math.ceil(gap * (r + widest) / CELL);
    for (let a = Math.max(0, j - n); a <= Math.min(rows - 1, j + n); a++) for (let b = Math.max(0, i - n); b <= Math.min(cols - 1, i + n); b++) for (let m = last[a * cols + b]!; m; m = before[m - 1]!) if (near(m)) { by[spot] = m; return false; }
    return true;
  };
  for (const print of orders) {
    if (print.t < plot.from || print.t >= plot.until) continue;
    const x = plot.x(print.t);
    if (x < 0 || x > plot.w) continue;
    of++;
    const y = plot.y(print.price);
    if (y < 0 || y > plot.h) continue;
    within++;
    const unit = sums ? SUM_R : plot.r(print.usd), r = unit * plot.grow;
    if (sums) { marks.push({ x, y, r, print }); continue; }
    if (!free(x, y, r, gapOf(unit))) continue;
    const key = Math.floor(y / CELL) * cols + Math.floor(x / CELL);
    before[marks.length] = last[key]!; widest = Math.max(widest, r); marks.push({ x, y, r, print }); last[key] = marks.length;
  }
  return { marks, of, within };
}

/** The last rows placed, as many as there are sizes, so a pointer going up and down them works none out again until its orders or the map changed. */
export class RowPlaces {
  #kept: { orders: readonly Print[]; key: string; found: RowFound }[] = [];
  place(orders: readonly Print[], plot: RowPlot, sums = false): RowFound {
    const held = this.#kept.find(k => k.orders === orders && k.key === plot.key);
    if (held) return held.found;
    const found = placeRow(orders, plot, sums);
    this.#kept = [{ orders, key: plot.key, found }, ...this.#kept.filter(k => k.orders !== orders)].slice(0, 8);
    return found;
  }
}

interface Colours { text: string; panel: string; bid: string; ask: string }
/** The picture of a row's marks: made once for the marks, the size and the colours, then copied. */
export class RowPicture {
  #canvas: HTMLCanvasElement | null = null;
  #of: { marks: readonly LinkedMark[]; w: number; h: number; dpr: number; palette: object; look: string } | null = null;
  /** How often it was drawn (what the frame checks read). */
  made = 0;
  /** `look`: what `mark` draws by besides the marks: what a circle large enough for it carries. */
  draw(ctx: CanvasRenderingContext2D, marks: readonly LinkedMark[], k: number, at: { w: number; h: number; dpr: number; look: string }, p: Colours, mark: (ctx: CanvasRenderingContext2D, m: LinkedMark) => void): void {
    const { w, h, dpr, look } = at, of = this.#of;
    const canvas = this.#canvas ??= document.createElement('canvas');
    if (!of || of.marks !== marks || of.w !== w || of.h !== h || of.dpr !== dpr || of.palette !== p || of.look !== look) {
      this.#of = { marks, w, h, dpr, palette: p, look }; this.made++;
      const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      const on = canvas.getContext('2d')!;
      on.setTransform(1, 0, 0, 1, 0, 0); on.clearRect(0, 0, cw, ch); on.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintDots(on, marks, p, mark);
    }
    ctx.save(); ctx.globalAlpha = k; ctx.drawImage(canvas, 0, 0, w, h); ctx.restore();
  }
}

/** One dark surround under them all, the larger ones' light rings over it, then each in its side's colour, the small over the large. */
function paintDots(ctx: CanvasRenderingContext2D, marks: readonly LinkedMark[], p: Colours, mark: (ctx: CanvasRenderingContext2D, m: LinkedMark) => void): void {
  const fill = (some: readonly LinkedMark[], r: (m: LinkedMark) => number, color: string): void => {
    ctx.fillStyle = color;
    // In lots: one path of thousands, or one for each, takes over a frame.
    for (let i = 0; i < some.length; i += LOT) {
      ctx.beginPath();
      for (const m of some.slice(i, i + LOT)) { const of = r(m); ctx.moveTo(m.x + of, m.y); ctx.arc(m.x, m.y, of, 0, Math.PI * 2); }
      ctx.fill();
    }
  };
  const colour = (m: LinkedMark): string => m.print!.side === 'buy' ? p.bid : p.ask, small = marks.filter(m => m.r < RING_FROM), large = marks.filter(m => m.r >= RING_FROM);
  ctx.save();
  fill(marks, m => m.r + ringOf(m.r) + haloOf(m.r), p.panel);
  fill(large, m => m.r + ringOf(m.r), p.text);
  ctx.strokeStyle = p.panel; ctx.lineWidth = 1;
  for (const m of large) {
    ctx.fillStyle = colour(m); ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.7; ctx.stroke(); ctx.globalAlpha = 1;
    if (m.r >= MARK_R) mark(ctx, m);
  }
  for (const side of ['sell', 'buy'] as const) fill(small.filter(m => m.print!.side === side), m => m.r, side === 'buy' ? p.bid : p.ask);
  ctx.restore();
}

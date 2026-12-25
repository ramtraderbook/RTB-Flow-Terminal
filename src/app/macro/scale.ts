import { DRAG_ZOOM_K } from '../panes/heat-zoom.ts';
import { View } from '../view.ts';

/**
 * The Macro chart's window. On its log scale a step up the screen is a growth, not a number of dollars: a doubling is as tall at $1 as at
 * $50,000, which is what makes Bitcoin's sixteen years one picture. Everything that asks a view where a price lies (the drawing tools too)
 * works on either scale. Pure; tests/macro-scale.test.mts.
 */
/** The coins' cost in two hues told apart by every eye (checked in both modes): in profit under the price, at a loss above it. */
export const PROFIT = '#0d9488', LOSS = '#9333ea';
export type Scale = 'log' | 'linear';
export const SCALES: readonly Scale[] = ['log', 'linear'];

export class MacroView extends View {
  scale: Scale = 'log';

  override yOf(p: number, height: number): number {
    if (this.scale === 'linear') return super.yOf(p, height);
    // A price at or below nothing has no place on a log scale: far below the plot.
    if (!(p > 0)) return height * 1e4;
    const a = Math.log(this.p0), b = Math.log(this.p1);
    return (1 - (Math.log(p) - a) / (b - a)) * height;
  }
  override pOf(y: number, height: number): number {
    if (this.scale === 'linear') return super.pOf(y, height);
    const a = Math.log(this.p0), b = Math.log(this.p1);
    return Math.exp(a + (1 - y / height) * (b - a));
  }
  override pan(dx: number, dy: number, width: number, height: number): void {
    if (this.scale === 'linear') { super.pan(dx, dy, width, height); return; }
    const dt = -dx / width * (this.t1 - this.t0), k = Math.exp(dy / height * Math.log(this.p1 / this.p0));
    this.t0 += dt; this.t1 += dt; this.p0 *= k; this.p1 *= k;
  }
  override zoomPrice(factor: number, y: number, height: number): void {
    if (this.scale === 'linear') { super.zoomPrice(factor, y, height); return; }
    const anchor = Math.log(this.pOf(y, height)), f = y / height, span = Math.log(this.p1 / this.p0) * factor;
    const top = anchor + f * span; this.p1 = Math.exp(top); this.p0 = Math.exp(top - span);
  }
}

/**
 * A zoom of the prices as far as there is something to see: no thinner than a five-hundredth of a price, no wider than sixteen tenfolds, or than
 * fifty times the highest price there has been (`top`) where equal steps are equal dollars.
 */
export function priceZoom(v: MacroView, factor: number, top: number): number {
  const log = v.scale === 'log', span = log ? Math.log(v.p1 / v.p0) : v.p1 - v.p0, least = log ? 0.002 : 0.002 * Math.abs(v.p1), most = log ? Math.log(1e16) : 50 * top; if (!(span > 0) || !Number.isFinite(factor)) return 1;
  return Math.min(Math.max(span, most), Math.max(Math.min(span, least), span * factor)) / span;
}

/**
 * The price a zoom holds still that was pressed at `y`: the one there, unless the day's candle is further off than `near` px; then the middle of
 * the candle. The live map has something at every price; under these candles there is much room with nothing in it, and a zoom about a place in it
 * would throw them off the chart.
 */
export function steadyPrice(v: MacroView, y: number, h: number, candle: { h: number; l: number } | null, near = 24): number {
  const at = Math.max(0, Math.min(h, y)); if (!candle) return v.pOf(at, h);
  const top = v.yOf(candle.h, h), foot = v.yOf(candle.l, h); return v.pOf(at > top - near && at < foot + near ? at : Math.max(0, Math.min(h, (top + foot) / 2)), h);
}

/** A press of the right button, which zooms as it is dragged: where it went down, the price it holds still, the window it began with, and the axes it has a say in. */
export interface ZoomPress {
  readonly x: number; readonly y: number; readonly still: number; readonly time: boolean; readonly price: boolean; readonly t0: number; readonly t1: number;
  /** Where on its way it took the prices in hand, and their window then; null while they follow the candles in view. */
  held: { readonly y: number; readonly p0: number; readonly p1: number } | null;
  /** Where the hand was before that: the way it goes on from there is the prices'. */
  last: number;
}
export const zoomPress = (v: MacroView, x: number, y: number, still: number, axes: { time: boolean; price: boolean }, follows: boolean): ZoomPress => ({ x, y, still, ...axes, t0: v.t0, t1: v.t1, last: y, held: axes.price && !(follows && axes.time) ? { y, p0: v.p0, p1: v.p1 } : null });
/** How far (px) a hand must go up or down, and what part of its way sideways that must be, before it takes prices that follow the candles in hand. */
const TAKES = 12, SLANT = 0.35;
/**
 * The window for the hand at `at`: to the right zooms time in and up zooms prices in, to the left and down out, about the day it was pressed on
 * and the price it holds still, as fast as on the live map (panes/heat-zoom.ts). While the prices follow the candles a drag along the days leaves them to it.
 */
export function dragZoom(v: MacroView, z: ZoomPress, at: { x: number; y: number }, w: number, h: number, days: (factor: number) => number, top: number): void {
  if (z.time) { v.t0 = z.t0; v.t1 = z.t1; v.zoomTime(days(Math.exp((z.x - at.x) * DRAG_ZOOM_K)), z.x, w); }
  const up = Math.abs(at.y - z.y); if (z.price && !z.held && up >= TAKES && up >= SLANT * Math.abs(at.x - z.x)) z.held = { y: z.last, p0: v.p0, p1: v.p1 }; z.last = at.y;
  if (z.held) { v.p0 = z.held.p0; v.p1 = z.held.p1; v.zoomPrice(priceZoom(v, Math.exp((at.y - z.held.y) * DRAG_ZOOM_K), top), Math.max(0, Math.min(h, v.yOf(z.still, h))), h); }
}

/** The prices of a window around `lo` to `hi` with room above and below (shares of the plot's height), on this scale. */
export function withRoom(lo: number, hi: number, scale: Scale, above = 0.08, below = 0.08): { p0: number; p1: number } {
  if (!(hi > 0) || !(lo > 0)) return { p0: 1, p1: 2 };
  if (hi <= lo * 1.0001) { hi = lo * 1.01; lo = lo * 0.99; }
  const inner = 1 - above - below;
  if (scale === 'linear') { const span = (hi - lo) / inner; return { p0: Math.max(lo * 0.02, lo - below * span), p1: hi + above * span }; }
  const span = Math.log(hi / lo) / inner;
  return { p0: lo * Math.exp(-below * span), p1: hi * Math.exp(above * span) };
}

/** A window's prices, its lowest and its highest. */
export interface Prices { readonly p0: number; readonly p1: number }
/** How near an edge of the plot a price asked for may stand (px), and what share of the height that may take at most; how long the window stays wide after the last price that needed it, and how fast it widens and comes back (ms). */
const CLEAR = 36, MOST = 0.34, STAYS = 320, WIDENS = 45, BACK = 130;
/** How much taller a window must be for a price to stand clear of its upper or its lower edge, in shares of its height, the other edge held; nothing where it does. `above`: how clear of the upper one, where more than its own ring and words stands there. */
export function roomFor(w: Prices, price: number, scale: Scale, height: number, above = CLEAR): { readonly up: number; readonly down: number } {
  const s = scale === 'log' ? Math.log : (p: number): number => p, foot = s(w.p0), tall = s(w.p1) - foot, at = (s(price) - foot) / tall, free = (px: number): number => 1 - Math.min(MOST, px / height);
  return tall > 0 && Number.isFinite(at) ? { up: Math.max(0, at / free(Math.max(CLEAR, above)) - 1), down: Math.max(0, (1 - at) / free(CLEAR) - 1) } : { up: 0, down: 0 };
}
/**
 * The prices widened for as long as somebody points at one beyond them from elsewhere (a height in the Compass's strip is a reading, and its price may
 * lie far over the candles): just as far as that price needs, there at once, and back to where they were a moment after it is no longer needed.
 */
export class Stretch {
  /** The window without it: as the candles or a hand have set it. Null while nothing is widened. */
  rest: Prices | null = null;
  #up = 0; #down = 0; #upAt = 0; #downAt = 0; #was = 0;
  /** The window to draw now, given the one without it, and whether it is still on its way. */
  to(rest: Prices, price: number | null, scale: Scale, height: number, now: number, still = false, above?: number): Prices & { readonly moving: boolean } {
    const want = price === null ? { up: 0, down: 0 } : roomFor(rest, price, scale, height, above), dt = this.rest ? Math.min(64, Math.max(1, now - this.#was)) : 16, near = 0.3 / height; this.#was = now;
    if (want.up > this.#up - near) this.#upAt = now; if (want.down > this.#down - near) this.#downAt = now;
    const go = (v: number, to: number, needed: number): number => still || Math.abs(to - v) < near ? to : to > v ? to - (to - v) * Math.exp(-dt / WIDENS) : now - needed < STAYS ? v : to + (v - to) * Math.exp(-dt / BACK);
    this.#up = go(this.#up, want.up, this.#upAt); this.#down = go(this.#down, want.down, this.#downAt);
    if (!this.#up && !this.#down) { this.rest = null; return { ...rest, moving: false }; }
    this.rest = rest; const moving = this.#up !== want.up || this.#down !== want.down;
    if (scale === 'linear') { const tall = rest.p1 - rest.p0; return { p0: Math.max(rest.p0 * 0.02, rest.p0 - this.#down * tall), p1: rest.p1 + this.#up * tall, moving }; }
    const tall = Math.log(rest.p1 / rest.p0); return { p0: rest.p0 * Math.exp(-this.#down * tall), p1: rest.p1 * Math.exp(this.#up * tall), moving };
  }
  /** A hand has the prices from now on, as they stand. */
  end(): void { this.rest = null; this.#up = this.#down = 0; }
}

/** Prices for the axis' lines: 1, 2 and 5 of each tenfold on a log scale while it spans enough of them, evenly spaced round numbers otherwise. */
export function priceTicks(p0: number, p1: number, height: number, scale: Scale, minPx = 34): number[] {
  if (!(p1 > p0) || !(height > 0)) return [];
  if (scale === 'log' && p0 > 0) {
    const tenfolds = Math.log10(p1 / p0), perTenfold = height / tenfolds;
    // Which steps of a tenfold have room: 1-2-5 where the closest two (2 to 5 is wider than 1 to 2 and 5 to 10) are `minPx` apart, else 1 alone.
    const steps = perTenfold * Math.log10(2) >= minPx ? (perTenfold * Math.log10(10 / 9) >= minPx ? null : perTenfold * Math.log10(1.25) >= minPx ? [1, 1.5, 2, 3, 4, 5, 6, 8] : perTenfold * Math.log10(4 / 3) >= minPx ? [1, 1.5, 2, 3, 4, 6, 8] : [1, 2, 5]) : [1];
    if (steps) {
      const out: number[] = [], every = steps.length === 1 ? Math.max(1, Math.ceil(minPx / perTenfold)) : 1;
      for (let e = Math.floor(Math.log10(p0)); e <= Math.ceil(Math.log10(p1)); e++) {
        if (((e % every) + every) % every) continue;
        for (const s of steps) { const p = Number((s * 10 ** e).toPrecision(3)); if (p >= p0 && p <= p1) out.push(p); }
      }
      if (out.length >= 3) return out;
    }
  }
  // Even steps in dollars; on a log scale the step is judged where the lines stand closest, at the top.
  const need = scale === 'log' && p0 > 0 ? p1 * (1 - Math.exp(-minPx / height * Math.log(p1 / p0))) : (p1 - p0) * minPx / height;
  const e = 10 ** Math.floor(Math.log10(need)), step = [1, 2, 5, 10].find(s => s * e >= need)! * e, out: number[] = [];
  for (let i = Math.ceil(p0 / step); i * step <= p1 && out.length < 200; i++) out.push(Number((i * step).toPrecision(12)));
  return out.filter(p => p > 0);
}

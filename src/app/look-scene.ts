/**
 * What the Design Studio's miniature shows: a scene for its map (`MiniScene`, painted by look-preview-map.ts) and the figures around it
 * (`MiniFigures`, written by look-preview.ts). Both are cut from what the page behind holds already (look-live.ts), so the miniature is the
 * person's own chart in the look being tried (Karl, 2026-12-22: "synchronize it"). Pure: no DOM, no clock, no palette, so it is tested alone.
 */
import type { Bounds } from './view.ts';
import type { LevelsFrame } from './wire.ts';
import type { CandleRow } from './types.ts';

export interface MiniCandle { readonly t: number; readonly o: number; readonly h: number; readonly l: number; readonly c: number }
/**
 * The heatmap under the candles on `cols` x `rows` cells, rows from the top. `size`: `at` is the place on the size ramp; `sides`: the place on
 * its side's ramp; `liq`: the opacity over the side's colour. 0 draws nothing. `up`: 1 where the cell takes the asks' colour (`sides`) or the
 * rising candle's (`liq`).
 */
export interface MiniHeat { readonly kind: 'size' | 'sides' | 'liq'; readonly cols: number; readonly rows: number; readonly at: Float32Array; readonly up: Uint8Array | null; readonly shifted: boolean }
export interface MiniBar { readonly price: number; readonly share: number; readonly above: boolean }
export interface MiniScene extends Bounds {
  /** Another number whenever anything drawn changed: the painted scenes are kept by it. */
  readonly version: number;
  readonly barMs: number;
  /** The price now (null: not known, or none to show). */
  readonly price: number | null;
  readonly rising: boolean;
  readonly candles: readonly MiniCandle[];
  readonly heat: MiniHeat | null;
  /** `size`: the area's share of the largest order's, 0 to 1. */
  readonly bubbles: readonly { readonly t: number; readonly price: number; readonly size: number; readonly buy: boolean }[];
  readonly lines: readonly { readonly price: number; readonly from: number; readonly to: number }[];
  readonly vwaps: readonly (readonly { readonly t: number; readonly vwap: number }[])[];
  /** Null: the liquidation levels are off, and their lane is not there. */
  readonly liq: readonly MiniBar[] | null;
  readonly book: readonly MiniBar[];
}

export interface MiniFlowRow { readonly label: string; /** Net against the largest net of its list, -1 to 1. */ readonly share: number; readonly value: string }
export interface MiniBookRow { readonly price: string; readonly size: string; readonly width: number }
export interface MiniFigures {
  readonly symbol: string; readonly coin: string; readonly timeframe: string;
  readonly connection: { readonly text: string; readonly live: boolean };
  readonly venues: string;
  readonly ramp: { readonly lo: string; readonly hi: string } | null;
  readonly price: string;
  /** Asks from the farthest down to the nearest, bids from the nearest down. */
  readonly book: { readonly asks: readonly MiniBookRow[]; readonly bids: readonly MiniBookRow[]; readonly spread: string } | null;
  /** The resting orders within the miniature's prices, and the venue with the largest part of them. */
  readonly depth: { readonly bids: string; readonly asks: string; readonly top: { readonly venue: string; readonly share: string } | null } | null;
  readonly flow: { readonly buyShare: number; readonly net: string; readonly rising: boolean; readonly volume: string; readonly venues: readonly MiniFlowRow[]; readonly sizes: readonly MiniFlowRow[] } | null;
}
export interface MiniLive { readonly scene: MiniScene; readonly figures: MiniFigures }

/** The most candles the miniature draws: with more, a candle in 330 px is thinner than the look being judged. */
export const MINI_BARS = 60;
const EDGE = 0.05;

/** The miniature's window: the map's prices, and the newest part of the map's time that `MINI_BARS` candles fill. */
export function miniWindow(view: Bounds, barMs: number, now: number, follow: boolean): Bounds {
  const span = Math.min(view.t1 - view.t0, MINI_BARS * barMs), live = now + span * EDGE;
  // The room the map keeps right of the live candle (its lanes) is not the miniature's. A map out of sight that follows (a phone's other tab) stands where it was last drawn.
  const t1 = follow || view.t1 > live ? live : view.t1;
  return { t0: t1 - span, t1, p0: view.p0, p1: view.p1 };
}

export function miniCandles(rows: readonly CandleRow[], w: Bounds, barMs: number): MiniCandle[] {
  const out: MiniCandle[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const c = rows[i]!;
    if (c[0] >= w.t1) continue;
    if (c[0] + barMs <= w.t0) break;
    out.push({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4] });
  }
  return out.reverse();
}

/** The book's raster as the map draws it (heatmap/gl.ts `place`): USD or coins per cell, bids then asks, the lowest price first. */
export interface BookGrid {
  readonly data: Float32Array; readonly score: Float32Array | null; readonly w: number; readonly h: number; readonly bounds: Bounds;
  readonly min: number; readonly max: number; readonly floor: number; readonly shift: number; readonly mode: 'size' | 'sides'; readonly shifted: boolean;
}
/** The levels' picture as the map keeps it: a column of `cells` after another, from the highest price down; `side` 1 is `longs`. */
export interface LiqGrid { readonly alpha: Float32Array; readonly side: Uint8Array; readonly cols: number; readonly cells: number; readonly bounds: Bounds; readonly lut: Uint8Array; readonly opacity: number; readonly longsUp: boolean }

/** The source cells [a, b) that one of `n` parts of [from, to) covers, on `count` cells over [b0, b1); at least one, none outside. */
function cellsOf(i: number, n: number, from: number, to: number, b0: number, b1: number, count: number): [number, number] {
  const k = count / (b1 - b0), a = (from + (to - from) * i / n - b0) * k, b = (from + (to - from) * (i + 1) / n - b0) * k;
  const lo = Math.floor(a), hi = Math.max(lo + 1, Math.floor(b));
  return hi <= 0 || lo >= count ? [0, 0] : [Math.max(0, lo), Math.min(count, hi)];
}

/**
 * The window's prices drawn closer round its candles where the map shows far more than they span, so the candles are as tall as on the map
 * they came from, which has two or three times the room; always within the map's own prices.
 */
export function miniPrices(w: Bounds, candles: readonly MiniCandle[]): Bounds {
  let lo = Infinity, hi = -Infinity;
  for (const c of candles) { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); }
  lo = Math.max(lo, w.p0); hi = Math.min(hi, w.p1);
  const all = w.p1 - w.p0, span = Math.min(all, Math.max((hi - lo) * 1.5, all * 0.3));
  if (!(hi > lo) || span >= all) return w;
  const p0 = Math.max(w.p0, Math.min(w.p1 - span, (lo + hi - span) / 2));
  return { ...w, p0, p1: p0 + span };
}

/** The book's heatmap on the miniature's cells: across prices the largest cell of the map's, so a thin wall stays a line; along time their mean. */
export function bookHeat(g: BookGrid, w: Bounds, cols: number, rows: number): MiniHeat {
  const at = new Float32Array(cols * rows), up = g.mode === 'sides' ? new Uint8Array(cols * rows) : null, scored = g.mode === 'size' ? g.score : null;
  const floor = g.floor, lo = Math.log(Math.max(g.min, floor)), hi = Math.log(Math.max(g.max, g.min * 1.0001 + floor)), sides = Math.max(g.max - g.min, 1e-6 * floor);
  for (let r = 0; r < rows; r++) {
    // The miniature's rows run down from the highest price, the raster's up from the lowest.
    const [y0, y1] = cellsOf(rows - 1 - r, rows, w.p0, w.p1, g.bounds.p0, g.bounds.p1, g.h);
    for (let c = 0; c < cols; c++) {
      const [x0, x1] = cellsOf(c, cols, w.t0, w.t1, g.bounds.t0, g.bounds.t1, g.w);
      let sum = 0, asks = 0;
      for (let x = x0; x < x1; x++) {
        let best = 0, ask = false, score = -Infinity;
        for (let y = y0; y < y1; y++) {
          const i = y * g.w + x;
          if (scored) { if (scored[i]! > score) score = scored[i]!; continue; }
          const b = g.data[i * 2]!, a = g.data[i * 2 + 1]!, v = g.mode === 'sides' ? Math.max(a, b) : a + b;
          if (v > best) { best = v; ask = a > b; }
        }
        if (scored) { if (score > -1e8) sum += Math.max(0, Math.min(1, score + g.shift)); } else if (best > 0) {
          sum += Math.max(0, Math.min(1, g.mode === 'sides' ? (best - g.min) / sides : (Math.log(best) - lo) / Math.max(hi - lo, 1e-6)));
          asks += ask ? 1 : -1;
        }
      }
      if (!(sum > 0)) continue;
      at[r * cols + c] = sum / (x1 - x0);
      if (up && asks > 0) up[r * cols + c] = 1;
    }
  }
  return { kind: g.mode, cols, rows, at, up, shifted: g.shifted };
}

export function liqHeatOf(g: LiqGrid, w: Bounds, cols: number, rows: number): MiniHeat {
  const at = new Float32Array(cols * rows), up = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const [y0, y1] = cellsOf(r, rows, -w.p1, -w.p0, -g.bounds.p1, -g.bounds.p0, g.cells);
    for (let c = 0; c < cols; c++) {
      const [x0, x1] = cellsOf(c, cols, w.t0, w.t1, g.bounds.t0, g.bounds.t1, g.cols);
      let best = 0, side = 0;
      for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) { const i = x * g.cells + y; if (g.alpha[i]! > best) { best = g.alpha[i]!; side = g.side[i]!; } }
      if (!(best > 0)) continue;
      at[r * cols + c] = g.lut[Math.round(Math.min(1, best) * 255)]! / 255 * g.opacity;
      if ((side === 1) === g.longsUp) up[r * cols + c] = 1;
    }
  }
  return { kind: 'liq', cols, rows, at, up, shifted: false };
}

/** Bars as shares of the largest, the empty ones left out. */
function bars(sums: Float64Array, p0: number, step: number, price: number): MiniBar[] {
  const top = Math.max(...sums), out: MiniBar[] = [];
  if (top > 0) sums.forEach((v, i) => { const at = p0 + (i + 0.5) * step; if (v > 0) out.push({ price: at, share: v / top, above: at > price }); });
  return out;
}

/** What stands on each side of a set of levels (liq-levels.ts `LiqStanding`: running sums over bins `k` of `step`), on `n` rows. */
export function liqBars(s: { k: Int32Array; step: number; long: Float64Array; short: Float64Array }, w: Bounds, n: number, price: number): MiniBar[] {
  const step = (w.p1 - w.p0) / n, sums = new Float64Array(n);
  for (let i = 0; i < s.k.length; i++) {
    const row = Math.floor(((s.k[i]! + 0.5) * s.step - w.p0) / step);
    if (row >= 0 && row < n) sums[row]! += s.long[i + 1]! - s.long[i]! + s.short[i + 1]! - s.short[i]!;
  }
  return bars(sums, w.p0, step, price);
}

export interface BookSums { readonly bid: Float64Array; readonly ask: Float64Array; readonly venues: Map<string, number> }
/** The live books of `ids` on `n` rows of `step` from `p0`, in dollars or (`coins`) each level's dollars over its own price; a band of prices is spread over the rows it covers. */
export function sumBooks(frame: LevelsFrame, ids: readonly string[], p0: number, step: number, n: number, coins: boolean): BookSums {
  const wanted = new Set(ids), bid = new Float64Array(n), ask = new Float64Array(n), venues = new Map<string, number>(), p1 = p0 + step * n;
  for (const book of frame.books) {
    if (!wanted.has(book.id)) continue;
    let sum = 0;
    for (const [side, out] of [[book.bids, bid], [book.asks, ask]] as const) for (let i = 0; i < side.usd.length; i++) {
      const lo = side.lo[i]!, hi = side.hi[i]!;
      if (hi < p0 || lo >= p1) continue;
      const mid = (lo + hi) / 2, amount = coins ? side.usd[i]! / mid : side.usd[i]!, a = Math.floor((lo - p0) / step), b = Math.max(a, Math.ceil((hi - p0) / step) - 1), part = amount / (b - a + 1);
      if (!(amount > 0) || !Number.isFinite(amount)) continue;
      for (let r = Math.max(0, a); r <= Math.min(n - 1, b); r++) { out[r]! += part; sum += part; }
    }
    venues.set(book.venue, (venues.get(book.venue) ?? 0) + sum);
  }
  return { bid, ask, venues };
}

export function bookBars(s: BookSums, w: Bounds, price: number): MiniBar[] {
  const n = s.bid.length, sums = new Float64Array(n);
  for (let i = 0; i < n; i++) sums[i] = s.bid[i]! + s.ask[i]!;
  return bars(sums, w.p0, (w.p1 - w.p0) / n, price);
}
/** Nets as bars against the largest of them. */
export function flowRows(rows: readonly { label: string; net: number }[], write: (net: number) => string): MiniFlowRow[] {
  const top = Math.max(0, ...rows.map(r => Math.abs(r.net)));
  return rows.map(r => ({ label: r.label, share: top > 0 ? r.net / top : 0, value: write(r.net) }));
}

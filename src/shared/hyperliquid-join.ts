import { hyperliquidBookStep, hyperliquidLevelBounds } from './hyperliquid-bounds.ts';

/**
 * Hyperliquid sends at most 20 groups a side, so one grouping is either fine or far: at $27,000 three significant figures reach 7 % in rows
 * of $100, four reach 0.7 % in rows of $10 (XYZ100, measured 2026-12-17). A market of one of its HIP-3 exchanges (`xyz:XYZ100`) is on no
 * other venue that could fill in the prices near the touch, so its book is read at both and joined: the fine rows as far as they reach,
 * the coarse ones beyond.
 *
 * Both come over one socket, a frame each, of the same moment: their `time` is the same, so nothing is compared across two states of the book.
 * A frame does not say which grouping it is of; its prices do (`isCoarseFrame`).
 */
export const HL_COARSE_FIGS = 3, HL_FINE_FIGS = 4;
/** Whether a market is read at both groupings: the ones of a HIP-3 exchange, named `dex:MARKET`. */
export const readsFine = (symbol: string): boolean => symbol.includes(':');

/** One `l2Book` frame: its venue time, and each side best first, named as the venue names a group (a bid by its lower edge, an ask by its upper). */
export interface GroupedFrame { time: number; bids: [number, number][]; asks: [number, number][] }
/** How far the fine rows reach: from `lo` up to the touch on the bid side, from the touch up to `hi` on the ask side; and each grouping's step. */
export interface Seam { lo: number; hi: number; fine: number; coarse: number }
export interface JoinedBook { bids: [number, number][]; asks: [number, number][]; seam: Seam }

const stepAt = (f: GroupedFrame, figs: number): number => hyperliquidBookStep(f.bids[0]![0], f.asks[0]![0], figs);

/** Whether every price of the frame lies on the coarse grid: the fine frame's 20 rows a side never do, short of a book with an order every tenth row only. */
export function isCoarseFrame(f: GroupedFrame): boolean {
  if (!f.bids.length || !f.asks.length) return true;
  const step = stepAt(f, HL_COARSE_FIGS), on = ([p]: [number, number]): boolean => Math.abs(p / step - Math.round(p / step)) < 1e-6;
  return f.bids.every(on) && f.asks.every(on);
}

/** A coarse row's size under this share of it is rounding left over from the fine rows taken off it, not orders. */
const DUST = 1e-9;

/**
 * The fine frame's rows, and the coarse frame's beyond them. The coarse row the fine ones end in keeps what they do not hold, over the prices
 * they do not cover, so every order is counted once. Null where a side is empty or the frames are of two moments.
 */
export function joinFrames(coarse: GroupedFrame, fine: GroupedFrame): JoinedBook | null {
  if (coarse.time !== fine.time || !coarse.bids.length || !coarse.asks.length || !fine.bids.length || !fine.asks.length) return null;
  const cs = stepAt(coarse, HL_COARSE_FIGS), fs = stepAt(fine, HL_FINE_FIGS);
  const lo = Math.min(...fine.bids.map(([p]) => p)), hi = Math.max(...fine.asks.map(([p]) => p));
  const beyond = (side: 'bid' | 'ask'): [number, number][] => {
    const bid = side === 'bid', near = bid ? fine.bids : fine.asks, out: [number, number][] = [];
    for (const [price, size] of bid ? coarse.bids : coarse.asks) {
      const b = hyperliquidLevelBounds(price, side, HL_COARSE_FIGS, undefined, cs);
      if (bid ? b.lower >= lo : b.upper <= hi) continue;
      let held = 0;
      if (bid ? b.upper > lo : b.lower < hi) for (const [p, q] of near) if (bid ? p >= b.lower && p < b.upper : p > b.lower && p <= b.upper) held += q;
      if (size - held > size * DUST) out.push([price, size - held]);
    }
    return out;
  };
  return { bids: [...fine.bids, ...beyond('bid')], asks: [...fine.asks, ...beyond('ask')], seam: { lo, hi, fine: fs, coarse: cs } };
}

/** The prices a row of a joined book holds: a fine row its own, a coarse one only those past the fine rows. */
export function joinedBand(price: number, side: 'bid' | 'ask', seam: Seam): { lo: number; hi: number } {
  const bid = side === 'bid', fine = bid ? price >= seam.lo : price <= seam.hi;
  const b = hyperliquidLevelBounds(price, side, fine ? HL_FINE_FIGS : HL_COARSE_FIGS, undefined, fine ? seam.fine : seam.coarse);
  return fine ? { lo: b.lower, hi: b.upper } : bid ? { lo: b.lower, hi: Math.min(b.upper, seam.lo) } : { lo: Math.max(b.lower, seam.hi), hi: b.upper };
}

/**
 * The frames of one connection, joined as they come. A coarse frame waits for the fine one of its moment, which follows within milliseconds;
 * where it did not come for the last one (a subscription refused or gone), the coarse book stands alone, as every other coin's does.
 */
export class BookJoin {
  #coarse: GroupedFrame | null = null;
  #fine: GroupedFrame | null = null;
  #joined = true;
  /** The book this frame completes, its seam null where it is the coarse one alone; null while it waits for the other frame. */
  take(f: GroupedFrame): { bids: [number, number][]; asks: [number, number][]; seam: Seam | null } | null {
    let alone = false;
    if (isCoarseFrame(f)) { alone = !this.#joined; this.#coarse = f; this.#joined = false; } else this.#fine = f;
    const both = this.#coarse && this.#fine && !this.#joined ? joinFrames(this.#coarse, this.#fine) : null;
    if (both) { this.#joined = true; return both; }
    return alone ? { bids: f.bids, asks: f.asks, seam: null } : null;
  }
  reset(): void { this.#coarse = this.#fine = null; this.#joined = true; }
}

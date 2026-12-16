import type { LiquidatedSide, Liquidation } from '../../shared/liquidations.ts';

/**
 * The light on the border of a phone's liquidation ladder (Karl, 2026-12-15): while Waves is on, the Liq tab's chart stands in a thin frame of
 * the page's glass, and a liquidation coming in lights it, so a person reading the levels sees that liquidations are happening. Only the
 * border is lit, never the chart: light over the levels would read as one of them.
 *
 * The light starts at both sides at the height of the price the liquidations happened at (which is where the market is, so nearly always by
 * the price's own line) and runs along the border both ways, round the corners, as the light in the rest of the glass does (ui-glass.ts draws
 * it). Longs liquidated are sold: the sell side's colour; shorts are bought back: the buy side's. The levels are Hyperliquid's, which publishes
 * no liquidations: these are Binance's, Bybit's, OKX's and Deribit's, so a light never says that a level on the ladder was hit.
 *
 * What lands together adds up, each side apart, and at most one light (both sides' in one) starts every `RIM_GAP_MS`, however many come: under
 * two a second, where a flash may come three times. Nothing is drawn or timed while nothing comes.
 */

/**
 * The smallest that lights, the coin's USD for BTC, after adding up. Over 72 hours of BTC recorded to 2026-12-15 (Binance, Bybit, OKX) it
 * comes to 57 lights in the median hour, 6 in the quietest and 287 in the busiest; from $5K the quietest hour had one.
 */
export const RIM_MIN_USD = 1_000;
export const RIM_GAP_MS = 600;
/** The size that lights in full, in RIM_MIN_USDs: the largest hundredth of those lights were $600K and up. */
const FULL = 600;
/** How far behind the newest trade a liquidation's own time may be: a venue can send one minutes late, and that is not happening now. */
export const RIM_LATE_MS = 15_000;
/** A page just shown again is handed what came while the phone slept, all at once: nothing lights for this long. */
export const RIM_WAKE_MS = 2_000;
/** How wide the border is (CSS px; mobile.css gives the chart's box that border while Waves is on). It never costs the ladder a column (liq-pane.ts `#fit`). */
export const RIM_PX = 3;

/** One light: where on the border it starts, as a share of the chart's height from its top (under 0 above the prices shown, over 1 below them), and what started it. */
export interface RimLight { v: number; /** Null: the answer to Waves switched on, no side's. */ side: LiquidatedSide | null; strength: number }
export interface Box { x: number; y: number; w: number; h: number }

/** How strongly `usd` lights: a share of the full light, by its logarithm, so a thousand shows and the largest do not all look the same. */
export const rimStrength = (usd: number, min: number): number => 0.3 + 0.7 * Math.min(1, Math.max(0, Math.log(usd / min) / Math.log(FULL)));

/** What the ladder is drawn by: the price in its middle, how far it reaches to each side, and the room above and below that (px). */
export interface LadderFrame { price: number; span: number; h: number; pad: number }
/** A price's height on the ladder, as `RimLight.v`. */
export const rimHeight = (price: number, f: LadderFrame): number => (f.h / 2 - (price - f.price) / f.span * (f.h / 2 - f.pad)) / f.h;

/**
 * The border's four pieces, and where a light of height `v` lies as each of them sees it: a piece round the corner from where the light starts
 * sees it as far off as the way along the border is, so a ripple that runs out from there turns the corner. The far side has a start of its
 * own, so no light crosses the chart. One past the prices shown starts in the middle of the edge it is past.
 *
 * The pieces end on whole pixels of the canvas they are drawn on (`dpr`), on the border's side of every edge: none of their light lies on the
 * chart, or on what stands outside it, by a part of a pixel.
 */
export function rimPieces(box: Box, px: number, dpr = 1): Box[] {
  const up = (v: number): number => Math.ceil(v * dpr) / dpr, down = (v: number): number => Math.floor(v * dpr) / dpr;
  const x0 = up(box.x), y0 = up(box.y), x1 = down(box.x + box.w), y1 = down(box.y + box.h);
  const l = down(box.x + px), t = down(box.y + px), r = up(box.x + box.w - px), b = up(box.y + box.h - px);
  return [{ x: x0, y: y0, w: x1 - x0, h: t - y0 }, { x: x0, y: b, w: x1 - x0, h: y1 - b }, { x: x0, y: t, w: l - x0, h: b - t }, { x: r, y: t, w: x1 - r, h: b - t }];
}
export function rimStarts(box: Box, px: number, v: number): { x: number; y: number }[][] {
  const l = box.x + px / 2, r = box.x + box.w - px / 2, t = box.y + px / 2, b = box.y + box.h - px / 2, mid = (l + r) / 2;
  if (v < 0) return [[{ x: mid, y: t }], [], [{ x: l, y: t - (mid - l) }], [{ x: r, y: t - (r - mid) }]];
  if (v > 1) return [[], [{ x: mid, y: b }], [{ x: l, y: b + (mid - l) }], [{ x: r, y: b + (r - mid) }]];
  const y = box.y + px + v * (box.h - 2 * px);
  return [[{ x: l - (y - t), y: t }, { x: r + (y - t), y: t }], [{ x: l - (b - y), y: b }, { x: r + (b - y), y: b }], [{ x: l, y }], [{ x: r, y }]];
}

/** What the light is told and where it goes. Times are `performance.now()`'s, but for the liquidations' own and the newest trade's. */
export interface RimHost {
  /** Whether a light would be seen now: the Liq tab open with levels drawn, the page shown and live, the glass on. */
  shown(): boolean;
  /** The newest trade's time by the exchanges' clocks (a phone's own may be wrong), or null while none has come. */
  newest(): number | null;
  /** The smallest that lights, in the coin's USD. */
  min(): number;
  height(price: number): number;
  light(lights: readonly RimLight[]): void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/** Takes the liquidations as they arrive and says when the border lights, and how. */
export class LiqRim {
  #held = new Map<LiquidatedSide, { usd: number; weighed: number }>();
  #timer: unknown = null; #last = -Infinity; #woke = -Infinity;
  #now: () => number; #set: (fn: () => void, ms: number) => unknown; #clear: (id: unknown) => void;

  constructor(private host: RimHost) {
    this.#now = host.now ?? (() => performance.now());
    this.#set = host.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.#clear = host.clearTimer ?? (id => clearTimeout(id as number));
  }

  /** Live liquidations as the source sends them (never those read from the recording). */
  take(fresh: readonly Liquidation[]): void {
    const now = this.#now();
    if (!this.host.shown() || now - this.#woke < RIM_WAKE_MS) { this.drop(); return; }
    const newest = this.host.newest();
    for (const l of fresh) {
      if (newest !== null && newest - l.t > RIM_LATE_MS) continue;
      const h = this.#held.get(l.side) ?? { usd: 0, weighed: 0 };
      h.usd += l.usd; h.weighed += l.usd * l.price; this.#held.set(l.side, h);
    }
    if (!this.#held.size || this.#timer !== null) return;
    const wait = this.#last + RIM_GAP_MS - now;
    if (wait > 0) this.#timer = this.#set(() => { this.#timer = null; this.#release(); }, wait); else this.#release();
  }

  /** What waits is let go: the tab left, the page hidden or in a replay, the glass off. A light that comes later would say something is happening that is over. */
  drop(): void { this.#held.clear(); if (this.#timer !== null) { this.#clear(this.#timer); this.#timer = null; } }

  /** The page is shown again after it was hidden. */
  woken(): void { this.drop(); this.#woke = this.#now(); }

  #release(): void {
    const min = this.host.min(), held = [...this.#held].filter(([, h]) => h.usd >= min);
    this.#held.clear();
    if (!held.length || !this.host.shown()) return;
    this.#last = this.#now();
    this.host.light(held.map(([side, h]) => ({ side, v: this.host.height(h.weighed / h.usd), strength: rimStrength(h.usd, min) })));
  }
}

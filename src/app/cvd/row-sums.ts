import { SIZE_EDGES } from '../../shared/footprint.ts';
import type { Print } from '../prints.ts';
import { BANDS } from '../size-history/model.ts';
import type { SizeBars } from './sizes.ts';
import type { FlowTrack } from './track.ts';

/**
 * What a row of the flow column bought and sold over the stretch pointed at, from the bars and the running deltas its lines are made of: how many orders
 * that comes to, which decides how they are read (cvd/row-slices.ts), and, where the recording keeps none of them one by one (under $25K), the money
 * itself as small dots on the map. Each such dot stands for the same amount (`per`), placed at a time and a price at which that money traded and in the
 * colour of its side, so twice the trading is twice the dots. It is smaller than any order's dot, and the row's box says what one stands for: a dot is an
 * order everywhere else on the map. A band along the price, live for a day, read as a dirty line and not as trades (Karl, 2026-12-17: "I asked for the
 * trades to stand out. Not for a smudgy line"). Pure (tests/app-cvd-row-sums.test.mts).
 */
export interface RowSums {
  /** What the row traded over the stretch, both sides. */
  gross: number;
  /** About how many orders of its size or larger there were in it, of every market: what an answer about everyone's orders would hold. Null: not known. */
  over: number | null;
  /** The dollars a dot stands for. */
  per: number;
  /** The dots, in time order; made when first asked for. */
  dots(): readonly Print[];
  /** The price at a time of the stretch; NaN where none is known. */
  priceAt(t: number): number;
}

/** What traded in each slot of time, `slotMs` long, from `t0` on. */
export interface Slots { t0: number; slotMs: number; buy: Float64Array; sell: Float64Array }
/** A market the row adds up, as its dots are placed: what it traded between two times, and its price. */
export interface DotMarket { id: string; traded(from: number, to: number): number; priceAt(t: number): number }

const empty = (slotMs: number, from: number, end: number): Slots => {
  const t0 = Math.floor(from / slotMs) * slotMs, n = Math.max(0, Math.ceil((end - t0) / slotMs));
  return { t0, slotMs, buy: new Float64Array(n), sell: new Float64Array(n) };
};
export const grossOf = ({ buy, sell }: Slots): number => buy.reduce((a, v, i) => a + v + sell[i]!, 0);

/**
 * A size band's slots over [`from`, `end`), from the bars its lines are made of (`barMs` long, those that start in it, as the lines count them), and
 * about how many orders of its size or larger they hold. `replay`: only the bars that ended by then, or one would show what came after.
 */
export function bandSlots(kinds: readonly SizeBars[], barMs: number, band: number, from: number, end: number, scaled: (usd: number) => number, replay = false): { slots: Slots; over: number } {
  const slots = empty(barMs, from, end), [lo, hi] = BANDS[band]!, boxes = new Float64Array(SIZE_EDGES.length);
  for (const { bars } of kinds) for (const [t, bar] of bars) {
    if (t < slots.t0 || t >= end || !bar.stats || (replay && t + barMs > end)) continue;
    const i = Math.floor((t - slots.t0) / barMs), { buy, sell } = bar.stats;
    for (let k = lo; k < boxes.length; k++) {
      boxes[k]! += buy[k]! + sell[k]!;
      if (k <= hi) { slots.buy[i]! += buy[k]!; slots.sell[i]! += sell[k]!; }
    }
  }
  return { slots, over: boxes.reduce((n, usd, k) => k < lo || !usd ? n : n + usd / scaled(meanOf(k)), 0) };
}
/** About what one order of a size box comes to: a little under the middle of it on a scale of ratios, as many more are small than large (76 hours of BTC). */
const meanOf = (box: number): number => box === 0 ? SIZE_EDGES[1]! / 20 : box === SIZE_EDGES.length - 1 ? 1.8 * SIZE_EDGES[box]! : 0.95 * Math.sqrt(SIZE_EDGES[box]! * SIZE_EDGES[box + 1]!);

/** The same of markets added up (an exchange's row, or the top one), from their running deltas and volumes. */
export function trackSlots(tracks: readonly FlowTrack[], slotMs: number, from: number, end: number): Slots {
  const slots = empty(slotMs, from, end), at = (ms: number): number => Math.floor(ms / 1000) - 1;
  for (const track of tracks) for (let i = 0; i < slots.buy.length; i++) {
    const a = track.settled(at(Math.max(from, slots.t0 + i * slotMs))), b = track.settled(at(Math.min(end, slots.t0 + (i + 1) * slotMs)));
    if (!(b > a)) continue;
    const gross = track.cumGross(b) - track.cumGross(a), net = track.cumDelta(b) - track.cumDelta(a);
    slots.buy[i]! += Math.max(0, gross + net) / 2; slots.sell[i]! += Math.max(0, gross - net) / 2;
  }
  return slots;
}

const ROUND = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
/**
 * About how many dots a stretch of the map has room for: so many a px of the price's way over it, `x` px from its left (a step of `WAY_STEP`). By the
 * stretch's width alone, quiet hours, where the price barely leaves its line, were one line of beads.
 */
const WAY_STEP = 6, DOTS_PX = 0.4;
export function dotsFor(from: number, to: number, y: (x: number) => number): number {
  let way = 0, was = NaN;
  for (let x = from; x <= to; x += WAY_STEP) { const at = y(x), up = at - was; way += Number.isFinite(up) ? Math.hypot(WAY_STEP, up) : WAY_STEP; was = at; }
  return Math.max(1, Math.round(way * DOTS_PX));
}

/** A round amount for a dot, so that `gross` makes about `dots` of them. */
export function perDot(gross: number, dots: number): number {
  const usd = gross / Math.max(1, dots);
  if (!(usd > 0)) return 0;
  const unit = 10 ** Math.floor(Math.log10(usd));
  return unit * ROUND.reduce((best, r) => Math.abs(Math.log(r * unit / usd)) < Math.abs(Math.log(best * unit / usd)) ? r : best);
}

/** The dots of a stretch: `per` dollars each, every slot's evenly over it, its buys among its sells, shared out among the markets as they traded then. */
export function moneyDots({ t0, slotMs, buy, sell }: Slots, per: number, markets: readonly DotMarket[], from: number, end: number): Print[] {
  const out: Print[] = [], owed = new Float64Array(markets.length);
  if (!(per > 0) || !markets.length) return out;
  let bought = 0, sold = 0;
  for (let i = 0; i < buy.length; i++) {
    // What is less than a dot goes on to the next slot.
    bought += buy[i]! / per; sold += sell[i]! / per;
    const b = Math.floor(bought), s = Math.floor(sold), n = b + s, a = Math.max(from, t0 + i * slotMs), z = Math.min(end, t0 + (i + 1) * slotMs);
    bought -= b; sold -= s;
    if (!n || !(z > a)) continue;
    const traded = markets.map(m => Math.max(0, m.traded(a, z))), all = traded.reduce((x, v) => x + v, 0);
    for (let j = 0, side = n / 2; j < n; j++) {
      const t = a + (j + 0.5) / n * (z - a);
      let best = 0;
      for (let k = 0; k < markets.length; k++) { owed[k]! += all > 0 ? traded[k]! / all : k ? 0 : 1; if (owed[k]! > owed[best]!) best = k; }
      owed[best]! -= 1; side += b;
      const buys = side >= n; if (buys) side -= n;
      const own = markets[best]!.priceAt(t), price = own > 0 ? own : markets.map(m => m.priceAt(t)).find(p => p > 0);
      if (price) out.push({ t, id: markets[best]!.id, side: buys ? 'buy' : 'sell', price, usd: per });
    }
  }
  return out;
}

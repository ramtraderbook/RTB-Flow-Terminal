import { SKIRON_HOLDS, skironEdge, type SkironMap } from './files.ts';

/**
 * Skiron's map worked out for drawing and for words (skiron.ts and the files beside it): how old it is, its steps joined into bars that can be seen,
 * its two sides against each other, and what landed in it. Shares run from 0 to 1. Pure, tests/inner-skiron.test.mts.
 */
export type SkironSide = 'buy' | 'sell';
/** A new map comes every minute: one older than this is said to be late. */
export const SKIRON_LATE = 3 * 60_000;
/** `gone`: its hour is over, so nothing of it is shown any more. */
export const skironAge = (m: SkironMap, now: number): 'fresh' | 'late' | 'gone' => now >= m.t + SKIRON_HOLDS ? 'gone' : now - m.t > SKIRON_LATE ? 'late' : 'fresh';

const sum = (list: readonly number[], from = 0, to = list.length): number => { let all = 0; for (let k = from; k < to; k++) all += list[k]!; return all; };
/** Each side's whole, what lies past the map's ends included, as parts of the map. */
export function skironSides(m: SkironMap): Record<SkironSide, number> {
  const sell = sum(m.sell) + m.past[0] + m.past[1], buy = sum(m.buy) + m.past[2] + m.past[3], all = sell + buy;
  return all > 0 ? { buy: buy / all, sell: sell / all } : { buy: 0, sell: 0 };
}
/** Two shares of one whole as whole per cents that make 100 together; a side that is there at all has at least 1. */
export function wholePercents({ buy, sell }: Record<SkironSide, number>): Record<SkironSide, number> {
  const b = buy <= 0 ? 0 : sell <= 0 ? 100 : Math.max(1, Math.min(99, Math.round(buy / (buy + sell) * 100)));
  return { buy: b, sell: buy + sell > 0 ? 100 - b : 0 };
}

/** One bar: steps `k0` up to `k1` of the map joined, from price `p0` to `p1`, and each side's part of the whole map in it. */
export interface SkironBar { readonly k0: number; readonly k1: number; readonly p0: number; readonly p1: number; readonly buy: number; readonly sell: number }
/**
 * How many steps make a bar where a dollar is `pxPerPrice` px high: 1, 2, 4 and so on, until the lowest step's bar, the thinnest there is, is `least` px.
 * Judged on the map and not on the view, so that a pan never joins them otherwise.
 */
export function skironJoin(m: SkironMap, pxPerPrice: number, least = 3): number {
  const px = m.first * Math.expm1(m.step) * pxPerPrice; let n = 1;
  while (px * n < least && n < m.sell.length) n *= 2;
  return n;
}
/** The step edge the map's own price is nearest to: joined bars meet there, so none holds steps on both sides of it. */
const middle = (m: SkironMap): number => Math.max(0, Math.min(m.sell.length, Math.round(Math.log(m.mark / m.first) / m.step)));
/** The map's bars of `n` steps, lowest first; the one at either end of the map may hold fewer. */
export function skironBars(m: SkironMap, n = 1): SkironBar[] {
  const all = m.sell.length, mid = middle(m), bars: SkironBar[] = [];
  for (let at = mid - Math.ceil(mid / n) * n; at < all; at += n) {
    const k0 = Math.max(0, at), k1 = Math.min(all, at + n);
    if (k1 > k0) bars.push({ k0, k1, p0: skironEdge(m, k0), p1: skironEdge(m, k1), buy: sum(m.buy, k0, k1) / m.unit, sell: sum(m.sell, k0, k1) / m.unit });
  }
  return bars;
}
/** The bar a price lies in, or null past the map's ends. */
export const skironBarAt = (bars: readonly SkironBar[], price: number): SkironBar | null => bars.find(b => price >= b.p0 && price < b.p1) ?? null;

const NICE = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100];
/**
 * The share from which on the full shade stands, over the maps given: one that the largest share of nine maps in ten stays under, rounded up to a figure
 * that can be said and that a new hour rarely moves. By the largest of all, one map with all of it in a step or two would pale every other.
 */
export function skironTop(maps: Iterable<readonly SkironBar[]>): number {
  const most: number[] = []; for (const bars of maps) most.push(bars.reduce((m, b) => Math.max(m, b.buy, b.sell), 0));
  most.sort((a, b) => a - b);
  const at = most[Math.max(0, Math.ceil(most.length * 0.9) - 1)] ?? 0;
  return (NICE.find(v => v >= at * 100 - 1e-9) ?? 100) / 100;
}

/** The full shade lets a candle of the same colour still stand out from it; the curve keeps the small shares visible. */
const FULL = 0.6, CURVE = 0.85;
/** How dark a share is where the full shade stands for `top` and more. */
export const tintOf = (share: number, top: number): number => share > 0 && top > 0 ? FULL * Math.min(1, share / top) ** CURVE : 0;

/** A forced order as the page has it: its side as positions closed (`long`: sold by force), the price it was made at and its coins. */
export interface SkironOrder { readonly t: number; readonly side: 'long' | 'short'; readonly price: number; readonly coins: number }
/** What landed in a stretch of prices and in all, coins, by side. */
export interface SkironLanded { readonly here: Record<SkironSide, number>; readonly all: Record<SkironSide, number> }
/** The orders of [from, to) added up by the rule the map keeps: longs closed by force are selling, shorts buying. `bar`: the prices looked at, open at a map's end. */
export function skironLanded(orders: Iterable<SkironOrder>, from: number, to: number, bar: { readonly p0: number; readonly p1: number }): SkironLanded {
  const here = { buy: 0, sell: 0 }, all = { buy: 0, sell: 0 };
  for (const o of orders) {
    if (!(o.t >= from && o.t < to && o.coins > 0)) continue;
    const side: SkironSide = o.side === 'long' ? 'sell' : 'buy'; all[side] += o.coins;
    if (o.price >= bar.p0 && o.price < bar.p1) here[side] += o.coins;
  }
  return { here, all };
}
/** What lies past the map's end on that side of it, as parts of the map. */
export const skironPast = (m: SkironMap, above: boolean): Record<SkironSide, number> => ({ sell: m.past[above ? 1 : 0] / m.unit, buy: m.past[above ? 3 : 2] / m.unit });

/** A share as it is written: "6.2 %", "40 %", "<0.1 %", "0 %". */
export function shareText(share: number): string {
  const v = share * 100;
  return v <= 0 ? '0 %' : v < 0.05 ? '<0.1 %' : `${v < 9.95 ? v.toFixed(1) : String(Math.round(v))} %`;
}
/** Coins as a comparison has them: three figures are enough ("12.4", "0.31", "1,240"). */
export const coinsText = (coins: number): string => coins <= 0 ? '0' : coins < 0.01 ? '<0.01' : coins >= 100 ? Math.round(coins).toLocaleString('en-US') : coins >= 10 ? coins.toFixed(1).replace(/\.0$/, '') : coins.toFixed(2).replace(/\.?0+$/, '');

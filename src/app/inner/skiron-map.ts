import { SKIRON_HOLDS, SKIRON_SINCE, skironEdge, type SkironMap } from './files.ts';

/**
 * Skiron's map worked out for drawing and for words (skiron.ts and the files beside it): how old it is, its steps joined into bars that can be seen,
 * its two sides against each other, and the days a replay reads. Shares run from 0 to 1. Pure, tests/inner-skiron.test.mts.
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
/** What lies past the map's end on that side of it, as parts of the map. */
export const skironPast = (m: SkironMap, above: boolean): Record<SkironSide, number> => ({ sell: m.past[above ? 1 : 0] / m.unit, buy: m.past[above ? 3 : 2] / m.unit });

/** A share as it is written: "6.2 %", "40 %", "<0.1 %", "0 %". */
export function shareText(share: number): string {
  const v = share * 100;
  return v <= 0 ? '0 %' : v < 0.05 ? '<0.1 %' : `${v < 9.95 ? v.toFixed(1) : String(Math.round(v))} %`;
}
const DAY = 24 * SKIRON_HOLDS;
/** No map can be asked for before this moment. */
export const SKIRON_FIRST = Date.parse(`${SKIRON_SINCE}T00:00:00Z`);
/** The UTC days of [from, to) that can hold maps, oldest first. */
export function mapDays(from: number, to: number, now: number): string[] {
  const days: string[] = [];
  for (let d = Math.max(SKIRON_FIRST, Math.floor(from / DAY) * DAY); d < Math.min(to, now); d += DAY) days.push(new Date(d).toISOString().slice(0, 10));
  return days;
}

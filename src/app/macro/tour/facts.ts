import type { Days } from '../candles.ts';
import { daysLike, fallsOf, underNow, type Fall, type Like } from './like.ts';

/** What the tour's words and movements are made of, for the coin on the chart. Pure; tests/macro-tour.test.mts. */
export interface Facts {
  readonly coin: string;
  /** The year its history begins, the last day held, that day's close, the day of its highest price and how far under it the price is now. */
  readonly year: number; readonly last: number; readonly price: number; readonly high: number; readonly under: number;
  /** The turns the hand goes to first: the highs and lows of the last two great falls that are over, the high since, and today. */
  readonly stops: readonly number[];
  readonly like: Like; readonly depths: Depths;
}
/** How far the great falls went that came as far down as the price stands now (all of them, where it is near its high), and how far this one has been. */
export interface Depths {
  readonly falls: readonly Fall[];
  /** The lowest price since the high: its day, and how far under the high it was. */
  readonly low: number; readonly depth: number;
  /** How many of those falls went deeper than this one has so far. */
  readonly deeper: number;
  /** Each of three or more was shallower than the one before it. */
  readonly milder: boolean;
}

/** A fall the tour goes to took half the price at the least, and most of a year before there was a new high: the turns people remember, not every crash. */
const GREAT = 0.5, LONG = 300;
const greatFalls = (days: Days): Fall[] => fallsOf(days, GREAT).filter(f => f.high > 60 && f.over - f.high >= LONG);
export function stopsOf(days: Days, high: number): number[] {
  const out = greatFalls(days).slice(-2).flatMap(f => [f.high, f.low]), last = days.n - 1;
  if (high < last - 20 && !out.includes(high)) out.push(high); return [...out, last];
}
/** A price this near its high is in no fall. */
export const FALLING = 0.2;
export function depthsOf(days: Days, high: number, under: number): Depths {
  let low = high; for (let i = high + 1; i < days.n; i++) if (days.l[i]! < days.l[low]!) low = i;
  const depth = 1 - days.l[low]! / days.h[high]!, falls = greatFalls(days).filter(f => under < FALLING || f.depth >= under), deeper = falls.filter(f => f.depth > depth).length;
  return { falls, low, depth, deeper, milder: falls.length > 2 && falls.every((f, i) => i === 0 || f.depth < falls[i - 1]!.depth) };
}
export function factsOf(coin: string, days: Days): Facts {
  const { high, under } = underNow(days), last = days.n - 1;
  return { coin, year: new Date(days.from).getUTCFullYear(), last, price: days.c[last]!, high, under, stops: stopsOf(days, high), like: daysLike(days), depths: depthsOf(days, high, under) };
}

/** From a day to the last one: how the price changed, and the lowest it closed on the way where that was lower. */
export function sinceDay(days: Days, day: number): { change: number; low: { day: number; share: number } | null } {
  const at = days.c[day]!; let low = day; for (let i = day + 1; i < days.n; i++) if (days.c[i]! < days.c[low]!) low = i;
  return { change: days.c[days.n - 1]! / at - 1, low: low === day ? null : { day: low, share: days.c[low]! / at - 1 } };
}
/** Whether the days like today make a question: both kinds are among them. */
export const asks = (like: Like): boolean => like.days.length >= 30 && like.ahead > 0 && like.ahead < like.days.length;

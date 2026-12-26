/**
 * The examples that Horizon's picture draws one after the other (horizon.ts): a price up to today, a fan from there over two years, and ten ways the price
 * could go on through it. After a fall the fan leans up, after a long rise it leans down: a range is seldom as wide on both sides. All of it is an
 * invention: the real range comes with a member's file alone, and nothing of how it is made can be read off these. Eight of the ten end inside the outer
 * range and five inside the inner one, since that is what the two ranges mean.
 */
/** How far the two ranges reach to either side of the middle, and where each way ends, in the same measure. */
export const OUTER = 1.28, INNER = 0.67, ENDS_AT: readonly number[] = [1.56, 1.1, 0.8, 0.52, 0.23, -0.05, -0.34, -0.61, -1.04, -1.6];
/** An example: the days up to today, evenly spaced, round today's price; how far the middle goes, how wide the fan is over and under it; and how high in the picture today's price stands. */
export interface Example { readonly past: readonly number[]; readonly lean: number; readonly over: number; readonly under: number; readonly y: number }
export const EXAMPLES: readonly Example[] = [
  { past: [0.5, 0.86, 0.66, 1.2, 1.55, 1.3, 1.8, 1.56, 1.74, 1.16, 1.38, 0.8, 0.98, 0.42, 0.6, 0.14, 0.28, -0.12, 0], lean: 0.85, over: 1.12, under: 0.8, y: 126 },
  { past: [-1.5, -1.72, -1.34, -1.5, -0.98, -1.2, -0.7, -0.88, -0.34, -0.58, -0.08, -0.3, 0.14, -0.2, 0.22, 0, 0.18, 0.04, 0], lean: -0.72, over: 0.8, under: 1.02, y: 70 },
];
/** How the middle gets there: it goes, rests, goes on, and comes back a little. */
const MIDDLE = [0, 0.2, 0.24, 0.5, 0.86, 1, 0.92];
export function drift(u: number): number {
  const last = MIDDLE.length - 1, s = Math.min(1, Math.max(0, u)) * last, i = Math.min(last - 1, Math.floor(s)), f = s - i, p = (k: number): number => MIDDLE[Math.min(last, Math.max(0, k))]!, a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2);
  return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3);
}
/** How far a range has opened at a share of the time: nothing today, all of it at the end, and not evenly on the way. */
export const opened = (u: number): number => Math.sqrt(u) * (1 + 0.1 * Math.sin(8 * u + 0.5)) / (1 + 0.1 * Math.sin(8.5));
/** The price at a share of the time, `z` from the middle in the measure of the ranges. */
export const placeOf = (ex: Example, u: number, z: number): number => ex.lean * drift(u) + opened(u) * z * (z > 0 ? ex.over : ex.under);
/** Where a way is at a share of the time, in the measure of the ranges: it wanders, and comes to its end. */
export function wayAt(way: number, u: number): number {
  const a = way * 2.4, wander = 0.62 * Math.sin(5.1 * u + a) + 0.34 * Math.sin(11.7 * u + 1.7 * a) + 0.2 * Math.sin(23.3 * u + 2.9 * a);
  return ENDS_AT[way]! * u + wander * Math.max(0, 1 - u) ** 0.8;
}
export const inside = (end: number, range: number): boolean => Math.abs(end) <= range;
/** The moments of an example's part of the round: it is there, the ways set out, they have come to the end, and it makes way for the next. */
export const THERE = 0.04, SETS_OUT = 0.1, ARRIVES = 0.62, GOES = 0.95;

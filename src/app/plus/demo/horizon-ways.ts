/**
 * The example that Horizon's picture draws (horizon.ts): a price up to today, a fan from there over two years, and ten ways the price could go on
 * through it. All of it is an invention: the real range comes with a member's file alone, and nothing of how it is made can be read off this one,
 * which is as wide on both sides and widens with the square root of the time. Eight of the ten end inside the outer range and five inside the inner
 * one, since that is what the two ranges mean.
 */
/** How far the two ranges reach to either side, and where each way ends, in the same measure. */
export const OUTER = 1.28, INNER = 0.67, ENDS_AT: readonly number[] = [1.56, 1.1, 0.8, 0.52, 0.23, -0.05, -0.34, -0.61, -1.04, -1.6];
/** The days up to today, evenly spaced, in the same measure round today's price. */
export const PAST: readonly number[] = [-1.05, -0.8, -0.95, -0.42, -0.6, 0.1, 0.42, 0.2, 0.86, 1.12, 0.6, 0.78, 0.1, -0.35, -0.12, -0.5, -0.18, 0.12, 0];
/** How far a range has opened at a share of the time. */
export const opened = (u: number): number => Math.sqrt(u);
/** Where a way is at a share of the time: it wanders, and comes to its end. */
export function wayAt(way: number, u: number): number {
  if (u <= 0) return 0;
  const a = way * 2.4, wander = 0.62 * Math.sin(5.1 * u + a) + 0.34 * Math.sin(11.7 * u + 1.7 * a) + 0.2 * Math.sin(23.3 * u + 2.9 * a);
  return opened(u) * (ENDS_AT[way]! * u + wander * (1 - u) ** 0.8);
}
export const inside = (end: number, range: number): boolean => Math.abs(end) <= range;
/** The moments of the picture's one movement: the ways have come to the end, it fades, and it starts anew. */
export const ARRIVES = 0.6, FADES = 0.94, ANEW = 0.965;

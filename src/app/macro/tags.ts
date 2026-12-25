import { t, tn } from '../i18n.ts';
import type { Turn } from './turns.ts';

/**
 * What an indicator read on the days of the great highs and lows of the price: the turns with a move to three times the price, or to a third of it, on
 * both sides. They are found with hindsight and say so; what they show is whether highs and lows read apart at all, and whether the highs read
 * lower from one to the next. Pure; tests/macro-tags.test.mts. The picture of them is past.ts.
 */
export const GREAT = Math.log(3);
export interface Tag extends Turn { /** What was read on that day. */ readonly v: number }

/** The great days it read something on; on a growth scale (`log`) a nought is nothing to show. */
export const tagsOf = (turns: readonly Turn[], read: ArrayLike<number>, n: number, log = false): Tag[] => turns.filter(q => q.day < n && Number.isFinite(read[q.day]!) && (!log || read[q.day]! > 0)).map(q => ({ ...q, v: read[q.day]! }));

type Said = Pick<Tag, 'v' | 'side'>;
export interface TagWords { readonly highs: readonly [number, number] | null; readonly lows: readonly [number, number] | null; /** Whether every high read above every low (1), every one under (-1), or they overlap (0). */ readonly apart: -1 | 0 | 1; /** How many of the last highs each read lower (or higher) than the one before, which the first of such a run did not: 0 where fewer than two did. */ readonly falling: number; readonly rising: number }
const spanOf = (v: readonly number[]): readonly [number, number] | null => v.length ? [Math.min(...v), Math.max(...v)] : null;
export function wordsOf(tags: readonly Said[]): TagWords {
  const h = tags.filter(q => q.side === 'high').map(q => q.v), l = tags.filter(q => q.side === 'low').map(q => q.v), highs = spanOf(h), lows = spanOf(l), apart = !highs || !lows ? 0 : highs[0] > lows[1] ? 1 : highs[1] < lows[0] ? -1 : 0;
  const run = (better: (a: number, b: number) => boolean): number => { let k = 0; while (k + 1 < h.length && better(h[h.length - 1 - k]!, h[h.length - 2 - k]!)) k++; return k >= 2 ? k : 0; }; return { highs, lows, apart, falling: run((a, b) => a < b), rising: run((a, b) => a > b) };
}

/** The numbers of the picture in words. Whose highs and lows they are is said, for the indicator has its own. */
export function tagsSaid(tags: readonly Said[], say: (v: number) => string): string {
  const w = wordsOf(tags), h = tags.filter(q => q.side === 'high').length, l = tags.length - h, out: string[] = [], range = (r: readonly [number, number]): string => { const from = say(r[0]), to = say(r[1]); return from === to ? from : t('{from} to {to}', { from, to }); };
  if (w.highs) out.push(tn(h, 'At the price’s one great high, it read {range}.', 'At the price’s {n} great highs, it read {range}.', { range: range(w.highs) })); if (w.lows) out.push(w.highs ? tn(l, 'At the one great low, {range}.', 'At the {n} great lows, {range}.', { range: range(w.lows) }) : tn(l, 'At the price’s one great low, it read {range}.', 'At the price’s {n} great lows, it read {range}.', { range: range(w.lows) }));
  if (h > 1 && l > 1 && w.apart) out.push(t('The two never overlapped.'));
  if (w.falling) out.push(tn(w.falling, '{n} high so far read lower than the one before.', 'Each of the last {n} highs read lower than the one before.')); else if (w.rising) out.push(tn(w.rising, '{n} high so far read higher than the one before.', 'Each of the last {n} highs read higher than the one before.'));
  return out.join(' ');
}

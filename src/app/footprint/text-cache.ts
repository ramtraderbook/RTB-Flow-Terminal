// RTB: bounded cache for the footprint's formatted row figures (rowText), pure and unit-tested.
// The same rows are printed on every frame; formatting them again per frame cost 1.4-2.8 % of the
// page's sampled time in the live profile. Results depend only on the formatter and value, so a hit is
// exactly the string the formatter would return.
import { coinText } from '../units.ts';

const caches = new WeakMap<(value: number) => string, Map<number, string>>();
const MAX_KEYS = 4096;

export function cachedText(format: (value: number) => string, value: number): string {
  let cache = caches.get(format);
  if (!cache) { cache = new Map(); caches.set(format, cache); }
  let text = cache.get(value);
  if (text === undefined) {
    if (cache.size >= MAX_KEYS) cache.clear();
    text = format(value);
    cache.set(value, text);
  }
  return text;
}

/** A coin row's figure as the footprint has always printed it: no figure for zero or a negative/NaN coin. */
export function cachedCoinText(value: number): string {
  return value > 0 ? cachedText(coinText, value) : '0.00';
}

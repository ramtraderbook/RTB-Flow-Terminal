/**
 * Live standing liquidation, stop-order, and take-profit levels as scripts read them (`standing.liq`, `standing.stops`, `standing.takes`).
 * Pure and DOM-free: shared by the page (`script/data.ts`) and the script worker (`script/lang/engine.ts`).
 *
 * Uses the exact same directional prefix-sum arithmetic as `liq-band/model.ts` (`between`) and `liq-levels.ts` (`standingBelow`,
 * `standingInCoins`): prices above the reference price read the short side (forced buys / longs' take profits); prices below read the long
 * side (forced sells / shorts' take profits). A band straddling the reference price splits into both walks and adds them.
 */

export type StandingGroup = 'all' | 'profitable' | 'losing';
export type StandingKind = 'liq' | 'stops' | 'takes';
export type StandingUnit = 'usd' | 'coins';

/** Remaining standing exposure binned by price (prefix sums with a leading 0, identical shape to `LiqStanding`). */
export interface StandingBins { k: Int32Array; step: number; long: Float64Array; short: Float64Array }

/** Live standing snapshot passed from the page to the script worker; absent in replay or when unavailable. */
export interface StandingSnapshot {
  /** Coin symbol on screen (e.g. 'BTC'). */
  coin: string;
  /** Current reference price used to split upward (short) and downward (long) walks. */
  price: number;
  /** Default liquidation snapshot timestamp in seconds since epoch, or NaN when unavailable. */
  asOf: number;
  /** Default orders (stops / take profits) snapshot timestamp in seconds since epoch, or NaN when unavailable. */
  ordersAsOf: number;
  /** Per-group liquidation and order snapshot timestamps in seconds, when available. */
  asOfByGroup?: Partial<Record<StandingGroup, number>>;
  ordersAsOfByGroup?: Partial<Record<StandingGroup, number>>;
  /** Key identifying the bin arrays alone (snapshots + price-crossed removals), so the worker can reuse unchanged bins across price ticks. */
  binsKey?: string;
  /** When true, the worker reuses its cached bin maps for `binsKey` instead of cloning typed arrays again. */
  reuseBins?: boolean;
  /** Identity key capturing snapshots, price-crossed removals and reference price. */
  key: string;
  liq: Partial<Record<StandingGroup, StandingBins>>;
  stops: Partial<Record<StandingGroup, StandingBins>>;
  takes: Partial<Record<StandingGroup, StandingBins>>;
}

function lowerBound(a: Int32Array, x: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (a[mid]! < x) lo = mid + 1; else hi = mid; }
  return lo;
}

/** Per-bin coin conversion, memoised per `StandingBins` object so repeated queries cost O(log N). */
const coinCache = new WeakMap<StandingBins, StandingBins>();
/** Whether per-bin coin prefix sums are already memoised for `s` (for step-budget charging on first conversion). */
export const hasStandingCoins = (s: StandingBins): boolean => coinCache.has(s);
export function standingBinsInCoins(s: StandingBins): StandingBins {
  let out = coinCache.get(s);
  if (out) return out;
  const n = s.k.length, long = new Float64Array(n + 1), short = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const mid = (s.k[i]! + 0.5) * s.step, per = mid > 0 ? 1 / mid : 0;
    long[i + 1] = long[i]! + (s.long[i + 1]! - s.long[i]!) * per;
    short[i + 1] = short[i]! + (s.short[i + 1]! - s.short[i]!) * per;
  }
  out = { k: s.k, step: s.step, long, short };
  coinCache.set(s, out);
  return out;
}

/** Exposure of one side standing below `price`, prorating any bin `price` cuts (matches `liq-levels.ts` `standingBelow`). */
export function standingSumBelow(s: StandingBins, side: 'long' | 'short', price: number): number {
  const sums = s[side], pos = price / s.step, kk = Math.floor(pos), i = lowerBound(s.k, kk);
  return sums[i]! + (i < s.k.length && s.k[i] === kk ? (sums[i + 1]! - sums[i]!) * (pos - kk) : 0);
}

/**
 * Directional exposure between `lo` and `hi` around `refPrice`:
 * - above `refPrice`: short array (forced buys on rise, or longs' take-profit sells since takes are pre-swapped)
 * - below `refPrice`: long array (forced sells on fall, or shorts' take-profit buys)
 * - straddling `refPrice`: sum of the upward walk [refPrice, hi] and downward walk [lo, refPrice]
 */
export function standingInBand(bins: StandingBins, refPrice: number, lo: number, hi: number, unit: StandingUnit = 'usd'): number {
  if (!Number.isFinite(refPrice) || !(refPrice > 0) || !Number.isFinite(lo) || !Number.isFinite(hi) || !(lo > 0) || !(hi > 0)) return NaN;
  const a = Math.min(lo, hi), b = Math.max(lo, hi);
  if (a === b) return 0;
  const s = unit === 'coins' ? standingBinsInCoins(bins) : bins;
  let total = 0;
  if (b > refPrice) {
    const u0 = Math.max(a, refPrice);
    total += Math.max(0, standingSumBelow(s, 'short', b) - standingSumBelow(s, 'short', u0));
  }
  if (a < refPrice) {
    const d1 = Math.min(b, refPrice);
    total += Math.max(0, standingSumBelow(s, 'long', d1) - standingSumBelow(s, 'long', a));
  }
  return total;
}

/** Parse a group name given by a script; null for an unknown group (never silently falls back to Everyone). */
export function standingGroupOf(raw: string): StandingGroup | null {
  const s = raw.trim().toLowerCase().replace(/\u2212/g, '-');
  if (s === 'all' || s === 'everyone') return 'all';
  if (s === 'profitable' || s === '+pnl' || s === 'winners') return 'profitable';
  if (s === 'losing' || s === '-pnl' || s === 'losers') return 'losing';
  return null;
}

/** Parse a unit name given by a script ('usd' or 'coins', or the active coin symbol); null if unknown. */
export function standingUnitOf(raw: string, coin = ''): StandingUnit | null {
  const s = raw.trim().toLowerCase();
  if (s === 'usd' || s === '$' || s === 'dollar' || s === 'dollars') return 'usd';
  if (s === 'coins' || s === 'coin' || (coin && s === coin.toLowerCase())) return 'coins';
  return null;
}

import { leansOf } from './catalog.ts';
import { REACH, RUNS_ON, allAhead, evenWay, type SignalsAhead } from './ahead.ts';

/**
 * The signals at every price of the days to come, ready to be read either way: what a price would say, and which price would say it. A price that goes
 * evenly keeps one growth a day from today to its end, so all the ways there are fan out from today by one number. A few of them are followed to their
 * ends (ahead.ts, which takes some hundredths of a second each); every other way lies between two of those, day by day, and is read off a smooth curve
 * through them and the next one on each side, which never swings out over what it goes through. A way that stands still first and moves at its end is
 * followed by itself, over those last days alone: until then it is the one that stands still.
 * What a signal says here is always how high the price stands by it, so the two that lean the other way are turned round. Pure; tests/macro-ahead.test.mts.
 */
/** As far as it reaches: two years less two days, as the Compass does. */
export const MOST_DAYS = 728;
/** The slowest way beside the one that stands still, as a growth a day; and by how much each is faster than the one before it. */
const SLOWEST = 1e-4, FASTER = 1.5;
const RISING = Array.from({ length: Math.ceil(Math.log(REACH / SLOWEST) / Math.log(FASTER)) + 1 }, (_, k) => SLOWEST * FASTER ** k);
/** Every way's growth a day, the steepest fall first. */
const GROWTHS: readonly number[] = [...RISING.map(g => -g).reverse(), 0, ...RISING], STILL = RISING.length;
/** How many days a way is followed: until the one next to it toward today's price is out of reach. */
const LENGTHS: readonly number[] = GROWTHS.map((g, k) => { const near = Math.abs(GROWTHS[k + (g > 0 ? -1 : g < 0 ? 1 : 0)]!); return near > 0 ? Math.min(MOST_DAYS, Math.ceil(REACH / near)) : MOST_DAYS; });
/** The growths of the way `k`, the next one and one beyond each; past the last ones there is none. */
const around = (k: number): number[] => [k - 1, k, k + 1, k + 2].map(q => GROWTHS[q] ?? NaN);
/** The order they are followed in where nobody waits for one: from the way that stands still outward, both sides in turn. */
const ORDER: readonly number[] = GROWTHS.map((_, k) => k).sort((a, b) => Math.abs(a - STILL) - Math.abs(b - STILL) || a - b);

/** The curve between the second and the third of four points, `w` of the way: smooth, and rising or falling only where they do (Fritsch and Butland). An outer point may be missing (NaN). */
function between(x: readonly number[], a: number, u: number, v: number, b: number, w: number): number {
  const h = x[2]! - x[1]!, m = (v - u) / h, lean = (q: number, near: number): number => Number.isFinite(q) && q * m > 0 ? 3 * (near + h) / ((2 * h + near) / q + (h + 2 * near) / m) : Number.isFinite(q) ? 0 : m, h0 = x[1]! - x[0]!, h2 = x[3]! - x[2]!, s = lean((u - a) / h0, h0), e = lean((b - v) / h2, h2), w2 = w * w, w3 = w2 * w;
  return u * (2 * w3 - 3 * w2 + 1) + s * h * (w3 - 2 * w2 + w) + v * (3 * w2 - 2 * w3) + e * h * (w3 - w2);
}

interface Ray { readonly read: Float32Array; readonly votes: readonly Float32Array[]; readonly places: ReadonlyMap<string, Float32Array> }
/** One way: what the signals say on each of its days, counted from today (1: tomorrow). NaN for a signal that cannot be told. `hold`: how many days the price stands still first (0: it goes evenly from today). */
export interface Way { readonly days: number; readonly price: number; readonly hold: number; closeOn(day: number): number; read(day: number): number; vote(family: number, day: number): number; place(id: string, day: number): number }

export class Fan {
  readonly #rays: (Ray | null)[] = GROWTHS.map(() => null); #left = 0; #late: { readonly over: number; readonly way: Way } | null = null;
  constructor(private readonly signals: SignalsAhead) {}
  get start(): number { return this.signals.start; }
  #ray(k: number): Ray {
    const held = this.#rays[k]; if (held) return held; const g = GROWTHS[k]!, { start } = this, q = allAhead(this.signals, Float64Array.from({ length: LENGTHS[k]! }, (_, j) => start * Math.exp(g * (j + 1))));
    return this.#rays[k] = { read: Float32Array.from(q.read), votes: q.votes.map(v => Float32Array.from(v)), places: new Map([...q.places].filter(([id]) => RUNS_ON.has(id)).map(([id, p]) => [id, leansOf(id) < 0 ? Float32Array.from(p, v => 1 - v) : Float32Array.from(p)])) };
  }
  /** Follow one more way that nobody has asked for yet; false once there is none left. */
  more(): boolean { while (this.#left < ORDER.length && this.#rays[ORDER[this.#left]!]) this.#left++; const k = ORDER[this.#left]; if (k === undefined) return false; this.#ray(k); return true; }

  /** The even way to a price `days` after today. */
  to(days: number, price: number): Way {
    const n = Math.max(1, Math.min(MOST_DAYS, Math.round(days))), g = Math.max(-REACH, Math.min(REACH, Math.log(price / this.start))) / n; let k = 0; while (k < GROWTHS.length - 2 && g > GROWTHS[k + 1]!) k++;
    const w = Math.max(0, Math.min(1, (g - GROWTHS[k]!) / (GROWTHS[k + 1]! - GROWTHS[k]!))), x = around(k), four = w === 0 || w === 1 ? [k + w] : [k - 1, k, k + 1, k + 2], rays = four.map(q => q < 0 || q >= GROWTHS.length ? null : this.#ray(q)), { start } = this;
    const of = (pick: (r: Ray) => Float32Array | undefined): ((day: number) => number) => { const [a, u, v, b] = rays.map(r => r ? pick(r) : undefined); return rays.length === 1 ? day => a?.[day - 1] ?? NaN : day => u && v ? between(x, a?.[day - 1] ?? NaN, u[day - 1]!, v[day - 1]!, b?.[day - 1] ?? NaN, w) : NaN; };
    const read = of(r => r.read), votes = [0, 1, 2, 3].map(f => of(r => r.votes[f])), places = new Map<string, (day: number) => number>(); return { days: n, price, hold: 0, closeOn: day => start * Math.exp(g * day), read, vote: (f, day) => votes[f]!(day), place: (id, day) => { let p = places.get(id); if (!p) places.set(id, p = of(r => r.places.get(id))); return p(day); } };
  }
  /** The way that stands still and goes to a price in its last `over` days; the even one where it has no more days than that. */
  late(days: number, price: number, over: number): Way {
    const n = Math.max(1, Math.min(MOST_DAYS, Math.round(days))), hold = n - over, held = this.#late; if (hold <= 0) return this.to(n, price); if (held && held.over === over && held.way.days === n && held.way.price === price) return held.way;
    const { start } = this, still = this.#ray(STILL), q = allAhead(this.signals, evenWay(start, price, n, over), hold), of = (a: ArrayLike<number> | undefined, b: ArrayLike<number> | undefined, turned = false) => (day: number): number => { const v = (day <= hold ? a : b)?.[day - 1] ?? NaN; return turned && day > hold ? 1 - v : v; };
    const read = of(still.read, q.read), votes = q.votes.map((v, f) => of(still.votes[f], v)), places = new Map([...still.places].map(([id, p]) => [id, of(p, q.places.get(id), leansOf(id) < 0)]));
    const way: Way = { days: n, price, hold, closeOn: day => day <= hold ? start : start * (price / start) ** ((day - hold) / over), read, vote: (f, day) => votes[f]!(day), place: (id, day) => places.get(id)?.(day) ?? NaN }; this.#late = { over, way }; return way;
  }
  /** What the way `k` says of all of them on a day. */
  #says(k: number, day: number): number { return k < 0 || k >= GROWTHS.length ? NaN : this.#ray(k).read[day - 1] ?? NaN; }
  /** The price at which all of them together would read `level` that many days on; null where no price within reach does it. */
  priceAt(days: number, level: number): number | null {
    const n = Math.max(1, Math.min(MOST_DAYS, Math.round(days))), within = (k: number): boolean => LENGTHS[k]! >= n; let lo = GROWTHS.findIndex((_, k) => within(k)), hi = GROWTHS.length - 1; while (!within(hi)) hi--;
    if (!(this.#says(lo, n) < level) || !(this.#says(hi, n) >= level)) return null;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.#says(m, n) >= level) hi = m; else lo = m; }
    const x = around(lo), [a, u, v, b] = [lo - 1, lo, hi, hi + 1].map(k => this.#says(k, n)) as [number, number, number, number]; let from = 0, to = 1; for (let i = 0; i < 24; i++) { const m = (from + to) / 2; if (between(x, a, u, v, b, m) >= level) to = m; else from = m; }
    const far = (GROWTHS[lo]! + (GROWTHS[hi]! - GROWTHS[lo]!) * to) * n; return Math.abs(far) <= REACH ? this.start * Math.exp(far) : null;
  }
}

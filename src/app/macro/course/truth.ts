import { DAY, type Days } from '../candles.ts';
import { indicator } from '../catalog.ts';
import { onDays, type ChainSeries, type CostMap, type LeftTable } from '../data.ts';
import { traceOf } from '../here.ts';
import { sma } from '../math.ts';

/**
 * What the course knows: every number its questions are judged by, worked out from the page's own files. The course stands on one day, 5 December 2026,
 * and a day of the past is described as it was then, so nothing here changes as new days come. A number written into a sentence of the course is
 * worked out here once more by tests/macro-course.test.mts, which fails when the two no longer agree. Pure.
 *
 * One rule for the count of coins at a loss: what a person sees is always the share in whole coins of a hundred (`seen`), and everything that is said
 * about it, a bell that rings at a number included, goes by that same rounded count.
 */
export const SERIES = ['supply_in_profit_share', 'circulating_supply', 'realized_price', 'sth_realized_price', 'lth_realized_price', 'realized_loss_sum_24h', 'realized_profit_sum_24h', 'burger_power_law_floor', 'thermo_cap', 'coindays_destroyed', 'liveliness', 'lth_supply', 'hashrate', 'hash_price', 'fees_usd', 'coinbase_usd', 'stock_to_flow_price'] as const;
export type Series = (typeof SERIES)[number];
/** What a chapter stands on besides the price: series, the coins by their sticker, and what is left of each day's coins. */
export interface Needs { readonly chain?: readonly Series[]; readonly cost?: true; readonly left?: true }
export interface Got { readonly chain?: ReadonlyMap<string, ChainSeries>; readonly cost?: CostMap; readonly left?: LeftTable }

/** The day the course stands on: the lowest close of the fall that began in October 2025, so far as was known then. */
export const TODAY = '2026-12-05';
/** How often one thing was followed by another is counted up to here alone. What came later is shown and named, and never counted as a hit or a miss of a rule. */
export const COUNTED = '2023-12-31';
/** The closes a line is laid under, from the first of these days to the second; and the day of Bitcoin's first block, from which such a line counts. */
export const UNDER = ['2011-07-01', '2015-12-31'] as const;
const BORN = Date.UTC(2009, 0, 3);
/** The lowest closes of the six great falls, by the names the course gives them. */
export const LOWS = { 2011: '2011-10-20', 2015: '2015-01-14', 2018: '2018-12-15', 2020: '2020-03-12', 2022: '2022-11-21', 2026: TODAY } as const;
/** The great highs up to 2018, which a signal of two averages can be fitted to; the two of 2021; and how near to one it has to ring, in days. */
export const TOPS = ['2013-04-09', '2013-12-04', '2017-12-16'] as const, LATER = ['2021-04-13', '2021-11-08'] as const, NEAR = 14;
/** The days between which the computing power reached its high after that of the price in December 2017. */
export const WINTER = ['2017-12-16', '2019-02-28'] as const;
/** A year, which an even climb from the last day on is drawn for. */
export const AHEAD = 365;
/** The days on which the new coins were cut in half, as the page's own chart marks them. */
export const HALVINGS = ['2012-11-28', '2016-07-09', '2020-05-11', '2024-04-20'] as const;
/** The lengths its two averages can have, in days. */
export const SHORT = { min: 10, max: 200, step: 1 } as const, LONG = { min: 200, max: 700, step: 5 } as const;
/** A pair of lengths that rang at each of the three highs and on no other day from 2012 to 2018: whether it rang at the next two as well, and whether it was silent from 2019 to 2023. */
export interface Fit { readonly a: number; readonly b: number; readonly next: boolean; readonly last: boolean; readonly silent: boolean }
export type Low = `${keyof typeof LOWS}`;
export const LOW_IDS = Object.keys(LOWS) as Low[];

/** A fall by half or more: from its highest close to its lowest, and the day it was over (a higher close, or two and a half times the lowest one). */
export interface Fall { readonly id: FallId; readonly top: number; readonly low: number; readonly over: number }
export type FallId = '2011' | 'spring2013' | '2014' | '2018' | '2020' | 'spring2021' | '2022' | '2026';
const FALL_IDS: readonly FallId[] = ['2011', 'spring2013', '2014', '2018', '2020', 'spring2021', '2022', '2026'];
/** A bell that rings when so many coins of a hundred are at a loss: the first day of a fall it did, and how much further the price then fell (a share of that day's price). */
export interface Bell { readonly day: number; readonly low: number; readonly further: number; /** It rang only after the lowest close. */ readonly late: boolean }
/** One coin of a hundred: the day it last moved and the price of that day (day -1: from before there was a price). */
export interface Coin { readonly day: number; readonly price: number; readonly loss: boolean }
/** A line under the lows: where it ends on the course's day, where it stands on every day, and the two closes it touches. */
export interface Floor { readonly end: number; readonly at: Float64Array; readonly on: readonly [number, number] }
export interface Wall { readonly day: number; readonly price: number; readonly came: boolean; readonly broke: boolean }

/** A chapter that asks for what it hasn't named among its needs is a mistake of ours, not something that can be waited for. */
function there<X>(v: X | null | undefined, name: string): X { if (v === null || v === undefined) throw new Error(`the course needs ${name}`); return v; }

export class Truth {
  /** 5 December 2026, as a place in the days. */
  readonly x: number;
  readonly #chain = new Map<Series, Float64Array>(); #cost: CostMap | null = null; #left: LeftTable | null = null;
  /** The place of day 0 in the table of what is left of each day's coins. */
  #shift = 0;
  constructor(readonly days: Days, got: Got = {}) { this.x = this.at(TODAY); this.give(got); }
  /** What a chapter stands on comes when that chapter is opened, or a little before. */
  give({ chain, cost, left }: Got): void {
    for (const id of SERIES) { const s = chain?.get(id); if (s && !this.#chain.has(id)) this.#chain.set(id, onDays(s, this.days)); } if (cost) this.#cost = cost; if (left) { this.#left = left; this.#shift = Math.round((this.days.from - left.from) / DAY); }
  }
  has(needs: Needs): boolean { return (needs.chain ?? []).every(id => this.#chain.has(id)) && !(needs.cost && !this.#cost) && !(needs.left && !this.#left); }
  of(id: Series): Float64Array { return there(this.#chain.get(id), id); }
  get cost(): CostMap { return there(this.#cost, 'cost'); }
  get left(): LeftTable { return there(this.#left, 'left'); }
  /** Coins of a hundred at a loss, by day. */
  get seen(): Int32Array { return this.#keep('seen', () => Int32Array.from(this.of('supply_in_profit_share'), v => Number.isFinite(v) ? Math.round(100 - v) : -1)); }
  /** What has been worked out once is kept: a question asks for the same number again with every pull of a bar. */
  #kept = new Map<string, unknown>();
  #keep<X>(key: string, make: () => X): X { let v = this.#kept.get(key) as X | undefined; if (v === undefined) this.#kept.set(key, v = make()); return v; }

  // ---- days and prices -------------------------------------------------------------------------------------------------------------

  at(iso: string): number { return this.#keep(iso, () => Math.round((Date.parse(`${iso}T00:00:00Z`) - this.days.from) / DAY)); }
  time(day: number): number { return this.days.from + day * DAY; }
  close(day: number): number { return this.days.c[day]!; }
  /** The price of the day the course stands on. */
  get now(): number { return this.days.c[this.x]!; }
  year(day: number): number { return new Date(this.time(day)).getUTCFullYear(); }
  /** The highest price of all days up to one, and how far that day closed under it. */
  highest(day: number): number { let top = 0; for (let i = 0; i <= day; i++) if (this.days.h[i]! > top) top = this.days.h[i]!; return top; }
  under(day: number): number { return 1 - this.close(day) / this.highest(day); }
  /** The highest price of a year. */
  topOf(year: number): number { return this.#keep(`top ${year}`, () => { let top = 0; for (let i = this.at(`${year}-01-01`), end = Math.min(this.at(`${year + 1}-01-01`), this.days.n); i < end; i++) if (this.days.h[i]! > top) top = this.days.h[i]!; return top; }); }
  /** Of a stretch of days, how many closed over a price. */
  over(from: number, to: number, price: number): number { let n = 0; for (let i = from; i <= to; i++) if (this.close(i) > price) n++; return n; }
  /** The first day from one on that closed over a price, and the last day before one that closed under it. */
  firstOver(price: number, from = 0): number { let i = from; while (i < this.days.n && !(this.close(i) > price)) i++; return i; }
  lastUnder(price: number, before = this.x): number { let i = before - 1; while (i > 0 && !(this.close(i) < price)) i--; return i; }
  /** The lowest and the highest close of a stretch of days, by their day. */
  lowest(from: number, to: number): number { let k = from; for (let i = from; i <= to; i++) if (this.close(i) < this.close(k)) k = i; return k; }
  most(from: number, to: number): number { let k = from; for (let i = from; i <= to; i++) if (this.close(i) > this.close(k)) k = i; return k; }

  /** The first day after one that closed at a price or under it, up to the course's day; null: none did. */
  reached(day: number, price: number): number | null { for (let i = day + 1; i <= this.x; i++) if (this.close(i) <= price) return i; return null; }

  // ---- a gauge ---------------------------------------------------------------------------------------------------------------------

  /** The page's own gauge of the last fourteen weeks, from 0 to 100. */
  get heat(): Float64Array { return this.#keep('heat', () => indicator('rsiw')!.make({ days: this.days, chain: id => { throw new Error(`the gauge asks for ${id}`); } }).read); }
  /** The days since 2012 on which it went over 70 after four months under it. */
  get hot(): readonly number[] { return this.#keep('hot', () => { const out: number[] = []; for (let i = this.at('2012-01-01'), last = -Infinity; i <= this.at(COUNTED); i++) if (this.heat[i]! >= 70) { if (i - last > 120) out.push(i); last = i; } return out; }); }
  /** Which came first after a day, a close so many per cent lower or one as many higher; null where neither had come by the end of what is counted. */
  came(day: number, by: number): 'fall' | 'rise' | null { const p = this.close(day); for (let i = day + 1; i <= this.at(COUNTED); i++) { if (this.close(i) <= p * (1 - by / 100)) return 'fall'; if (this.close(i) >= p * (1 + by / 100)) return 'rise'; } return null; }
  /** Of a hundred days since June 2011, on how many the fall came first; and after how many the price was so much lower at any later time. */
  fallFirst(by: number): number { return this.#keep(`first ${by}`, () => { let n = 0, all = 0; for (let i = this.at('2011-06-08'); i <= this.at(COUNTED); i++) { const came = this.came(i, by); if (came) { all++; if (came === 'fall') n++; } } return Math.round(100 * n / all); }); }
  lower(by: number): number { return this.#keep(`lower ${by}`, () => { const from = this.at('2011-06-08'), to = this.at(COUNTED); let n = 0, least = Infinity; for (let i = to; i >= from; i--) { if (least <= this.close(i) * (1 - by / 100)) n++; least = Math.min(least, this.close(i)); } return Math.round(100 * n / (to - from + 1)); }); }
  /** The first day after one that the gauge was back at a reading. */
  cooled(day: number, to = 50): number { let i = day; while (i <= this.x && !(this.heat[i]! <= to)) i++; return i; }

  // ---- two averages ---------------------------------------------------------------------------------------------------------------

  /** All closes up to a day added up, so that the average of any stretch takes two of them. */
  get #sums(): Float64Array { return this.#keep('sums', () => { const out = new Float64Array(this.days.n + 1); for (let i = 0; i < this.days.n; i++) out[i + 1] = out[i]! + this.close(i); return out; }); }
  /** The days from one to another on which the average of the last a closes climbed over twice that of the last b. */
  rings(a: number, b: number, from: number, to: number): number[] {
    const s = this.#sums, out: number[] = []; let was = true;
    for (let i = Math.max(from, b); i <= to; i++) { const over = (s[i + 1]! - s[i + 1 - a]!) / a > 2 * (s[i + 1]! - s[i + 1 - b]!) / b; if (over && !was) out.push(i); was = over; } return out;
  }
  /** Those of them that a signal can be fitted to. */
  known(a: number, b: number): number[] { return this.rings(a, b, this.at('2012-01-01'), this.at('2018-12-31')); }
  fits(a: number, b: number): boolean { const all = this.known(a, b); return all.length === TOPS.length && TOPS.every(d => all.some(i => Math.abs(i - this.at(d)) <= NEAR)); }
  /** Every pair of lengths that does. Whether one rings near each high at all is looked at first: few do, and only those are gone through day by day. */
  get field(): readonly Fit[] {
    return this.#keep('field', () => {
      const out: Fit[] = [], from = this.at('2019-01-01'), to = this.at(COUNTED), tops = TOPS.map(d => this.at(d)), later = LATER.map(d => this.at(d));
      for (let a: number = SHORT.min; a <= SHORT.max; a += SHORT.step) for (let b: number = LONG.min; b <= LONG.max; b += LONG.step) {
        if (!tops.every(d => this.rings(a, b, d - NEAR - 1, d + NEAR).length) || !this.fits(a, b)) continue; const after = this.rings(a, b, from, to), at = (d: number): boolean => after.some(i => Math.abs(i - d) <= NEAR); out.push({ a, b, next: at(later[0]!), last: at(later[1]!), silent: !after.length });
      } return out;
    });
  }
  /** Every close up to the last day and on from there an even climb to a price a year ahead; the average of the short length and twice that of the long one through both, and the days on which they ring on the way. */
  climb(goal: number, a: number, b: number): { readonly path: Float64Array; readonly short: Float64Array; readonly long: Float64Array; readonly rings: readonly number[] } {
    const path = Float64Array.from({ length: this.x + 1 + AHEAD }, (_, i) => i <= this.x ? this.close(i) : this.now * (goal / this.now) ** ((i - this.x) / AHEAD)), short = sma(path, a), long = sma(path, b).map(v => 2 * v), rings: number[] = [];
    for (let i = this.x + 1; i < path.length; i++) if (short[i]! > long[i]! && !(short[i - 1]! > long[i - 1]!)) rings.push(i); return { path, short, long, rings };
  }
  /** The lowest price such a climb has to come to within the year before the pair rings. */
  goal(a: number, b: number): number { return this.#keep(`goal ${a} ${b}`, () => { let lo = this.now, hi = 1e9; for (let k = 0; k < 40; k++) { const mid = Math.sqrt(lo * hi); if (this.climb(mid, a, b).rings.length) hi = mid; else lo = mid; } return hi; }); }
  /** How many pairs of lengths there are. */
  get pairs(): number { return ((SHORT.max - SHORT.min) / SHORT.step + 1) * ((LONG.max - LONG.min) / LONG.step + 1); }

  // ---- lines under the price -------------------------------------------------------------------------------------------------------

  /** The average close of so many days up to each. */
  average(days: number): Float64Array { return this.#keep(`average ${days}`, () => sma(this.days.c, days)); }
  /** The days of a stretch that closed under a line, and the one that closed nearest to it, or furthest under it. */
  below(line: ArrayLike<number>, from: number, to: number): number[] { const out: number[] = []; for (let i = from; i <= to; i++) if (this.close(i) < line[i]!) out.push(i); return out; }
  nearest(line: ArrayLike<number>, from: number, to: number): number { let k = from; for (let i = from; i <= to; i++) if (this.close(i) / line[i]! < this.close(k) / line[k]!) k = i; return k; }
  /** The days of a stretch after which no close was lower: where a line that rises can touch the price from below, it touches it on one of these. */
  #lows(from: number, to: number): readonly number[] { return this.#keep(`lows ${from} ${to}`, () => { const out: number[] = []; let least = Infinity; for (let i = to; i >= from; i--) if (this.close(i) < least) { least = this.close(i); out.push(i); } return out.reverse(); }); }
  /**
   * A line that lies under every close from July 2011 to the end of 2015 and touches two of them, the two furthest apart. How it bends on its way there and from there on
   * is up to whoever draws it: it is straight in the logarithm of the price over a power of Bitcoin's age, and every power gives another line that fits as well.
   */
  #laid(bend: number): { on: readonly [number, number]; price: (day: number) => number } {
    const x = (i: number): number => { const age = (this.time(i) - BORN) / DAY; return Math.abs(bend) < 1e-7 ? Math.log(age) : (age ** bend - 1) / bend; }, y = (i: number): number => Math.log(this.close(i)), edge: number[] = [];
    for (const i of this.#lows(this.at(UNDER[0]), this.at(UNDER[1]))) { while (edge.length > 1) { const [a, b] = edge.slice(-2) as [number, number]; if ((x(b) - x(a)) * (y(i) - y(a)) <= (y(b) - y(a)) * (x(i) - x(a))) edge.pop(); else break; } edge.push(i); }
    let k = 1; for (let i = 2; i < edge.length; i++) if (edge[i]! - edge[i - 1]! > edge[k]! - edge[k - 1]!) k = i; const a = edge[k - 1]!, b = edge[k]!, xa = x(a), ya = y(a), slope = (y(b) - ya) / (x(b) - xa); return { on: [a, b], price: i => Math.exp(ya + slope * (x(i) - xa)) };
  }
  /** The bend at which something still holds that no longer does with a higher one. */
  #bend(holds: (price: (day: number) => number) => boolean): number { let lo = -4, hi = 0.8; for (let i = 0; i < 44; i++) { const mid = (lo + hi) / 2; if (holds(this.#laid(mid).price)) lo = mid; else hi = mid; } return lo; }
  readonly #floors = new Map<number, Floor>();
  /** The one of these lines that ends at a price on the course's day. A hand that pulls it asks for a new one with every picture, so only the last few are kept. */
  floor(end: number): Floor {
    const key = Math.round(1e5 * Math.log(end)), held = this.#floors.get(key); if (held) return held; const { on, price } = this.#laid(this.#bend(f => f(this.x) <= end)), from = this.at(UNDER[0]);
    const made: Floor = { end, on, at: Float64Array.from({ length: this.x + 1 }, (_, i) => i < from ? NaN : price(i)) }; if (this.#floors.size > 30) this.#floors.clear(); this.#floors.set(key, made); return made;
  }
  /** The highest end such a line can have without one close under it up to the end of 2023. */
  get tight(): number { return this.#keep('tight', () => { const lows = this.#lows(this.at(UNDER[1]) + 1, this.at(COUNTED)); return this.#laid(this.#bend(f => lows.every(i => this.close(i) >= f(i)))).price(this.x); }); }

  // ---- what the coins cost ---------------------------------------------------------------------------------------------------------

  /** The coins there were, and those of them at a loss. */
  coins(day: number): number { return this.of('circulating_supply')[day]!; }
  lost(day: number): number { return this.coins(day) * (1 - this.of('supply_in_profit_share')[day]! / 100); }
  /** The average sticker of all coins, and how far the price stood under it. */
  sticker(day: number): number { return this.of('realized_price')[day]!; }
  underSticker(day: number): number { return 1 - this.close(day) / this.sticker(day); }
  #column(day: number): number { return this.cost.columnAt(this.time(day + 1)); }
  /** The share at a loss there would be on the course's day at another price, no coin having moved: the map's own count, set right by what is known of that day. */
  shareAt(price: number): number { return this.#mapShare(price) + (1 - this.of('supply_in_profit_share')[this.x]! / 100 - this.#mapShare(this.now)); }
  #mapShare(price: number): number { const k = this.#column(this.x), { cost } = this; let all = cost.freeAt(k), under = all; for (let r = 0; r < cost.rows; r++) { const q = cost.coins(k, r); all += q; under += q * cost.under(r, price); } return 1 - under / all; }
  seenAt(price: number): number { return Math.round(100 * this.shareAt(price)); }
  /** The price at which so many coins of a hundred would be at a loss. */
  priceFor(count: number): number { return this.#keep(`price for ${count}`, () => this.#priceFor(count)); }
  #priceFor(count: number): number { let lo = 0.01, hi = 500_000; for (let i = 0; i < 60; i++) { const mid = Math.sqrt(lo * hi); if (this.shareAt(mid) * 100 > count) lo = mid; else hi = mid; } return lo; }
  /** The average sticker of the coins at a loss, and of the rest. */
  stickers(): { loss: number; profit: number } { return this.#keep('stickers', () => this.#heaps()); }
  #heaps(): { loss: number; profit: number } {
    const k = this.#column(this.x), { cost } = this; let n = 0, sum = 0, m = cost.freeAt(k), rest = 0;
    for (let r = 0; r < cost.rows; r++) { const q = cost.coins(k, r), u = cost.under(r, this.now), p = cost.price(r); n += q * (1 - u); sum += q * (1 - u) * p; m += q * u; rest += q * u * p; }
    return { loss: sum / n, profit: rest / m };
  }
  /** All losses on paper of a day in dollars: the coins at a loss, each by as much as it stands under its sticker. */
  paper(day: number): number { const k = this.#column(day), p = this.close(day), { cost } = this; let sum = 0; for (let r = 0; r < cost.rows; r++) { const s = cost.price(r); if (s > p) sum += cost.coins(k, r) * (s - p); } return sum; }
  worth(day: number): number { return this.coins(day) * this.close(day); }
  /** All stickers of a day added up, and how many times that sum all coins were worth. */
  allStickers(day: number): number { return this.coins(day) * this.sticker(day); }
  get multiples(): Float64Array { return this.#keep('multiples', () => this.of('realized_price').map((s, i) => this.close(i) / s)); }
  multiple(day: number): number { return this.multiples[day]!; }
  /** The days from one to another on which that multiple was highest. */
  widest(from: number, to: number): number { let k = from; for (let i = from; i <= to; i++) if (this.multiple(i) > this.multiple(k)) k = i; return k; }
  /** Every coin at the price of the day it was made. */
  minted(day: number): number { return this.of('thermo_cap')[day]!; }
  /** The day by which half of a day's coins had been made. */
  halfMade(day: number): number { return this.#keep(`half made ${day}`, () => { let i = 0; while (this.coins(i) < this.coins(day) / 2) i++; return i; }); }
  /** Gains taken after one day up to another, in dollars. */
  gains(from: number, to: number): number { return this.#keep(`gains ${from} ${to}`, () => { let sum = 0; for (let i = from + 1; i <= to; i++) sum += this.of('realized_profit_sum_24h')[i]!; return sum; }); }
  /** The coins with a sticker between two prices, by the newest week known on a day. */
  between(day: number, lo: number, hi: number): number { const k = this.#column(day), { cost } = this; let sum = 0; for (let r = 0; r < cost.rows; r++) sum += cost.coins(k, r) * (cost.under(r, hi) - cost.under(r, lo)); return sum; }

  // ---- when they last moved --------------------------------------------------------------------------------------------------------

  /** The month's end whose table tells of a day, and what was left then of the coins that last moved on another. */
  month(day: number): number { return this.left.dateAt(this.time(day + 1)); }
  leftOf(day: number, month: number): number { return this.left.left(day + this.#shift, month); }
  /** The first month's end that knows the coins of a day. */
  born(day: number): number { return this.left.since(day + this.#shift); }
  /** Which days left the coins that had their sticker at a price at the end of a day, as the page dates them (here.ts), in the order of the days. */
  makers(day: number, price: number): readonly (readonly [day: number, coins: number])[] {
    return this.#keep(`made ${day} ${price}`, () => { const row = Math.round(this.cost.row(price)); return [...traceOf(this.days, this.left, this.cost, day + 1)?.days(row, row) ?? []].map(q => [q.day, q.coins] as const).sort((a, b) => a[0] - b[0]); });
  }
  /** Of all coins, the share that last moved from one day to another, by the table of a third. */
  moved(from: number, to: number, day = this.x): number { return this.#keep(`moved ${from} ${to} ${day}`, () => { const m = this.month(day); let sum = 0; for (let i = Math.max(from, -this.#shift); i <= to; i++) sum += this.leftOf(i, m); return sum / this.left.supply[m]!; }); }
  /** Of a hundred coins, how many moved on a day at a month's end, and how many had moved in the year up to the month's end before a day. */
  movedOn(day: number): number { return 100 * this.leftOf(day, this.month(day)) / this.coins(day); }
  movedInYear(day: number): number { return this.#keep(`year up to ${day}`, () => { const m = this.month(day), end = this.left.at[m]! - this.#shift; return 100 * this.moved(end - 364, end, day); }); }
  /** The days of silence that ended on a day, all coins together, and in a year, for every coin there is. */
  ended(day: number): number { return this.of('coindays_destroyed')[day]!; }
  endedIn(year: number): number { return this.#keep(`ended in ${year}`, () => { let sum = 0; for (let i = this.at(`${year}-01-01`); i <= this.at(`${year}-12-31`); i++) sum += this.ended(i) / this.coins(i); return sum; }); }
  /** The ten days from 2012 to 2023 on which the most silence ended for every coin there was; whether the price stood lower thirty days after a day, and on how many of a hundred days of those years. */
  get loudest(): readonly number[] { return this.#keep('loudest', () => this.#counted().sort((a, b) => this.ended(b) / this.coins(b) - this.ended(a) / this.coins(a)).slice(0, 10).sort((a, b) => a - b)); }
  lowerLater(day: number): boolean { return this.close(day + 30) < this.close(day); }
  get lowerAfter(): number { return this.#keep('lowerAfter', () => { const all = this.#counted(); return 100 * all.filter(i => this.lowerLater(i)).length / all.length; }); }
  #counted(): number[] { const from = this.at('2012-01-01'); return Array.from({ length: this.at(COUNTED) - 30 - from + 1 }, (_, i) => from + i); }
  /** The same date ten years before a day; and the average sticker of the coins that have moved since then, on every day from the start of 2023 on. */
  tenBefore(day: number): number { const d = new Date(this.time(day)); return Math.round((Date.UTC(d.getUTCFullYear() - 10, d.getUTCMonth(), d.getUTCDate()) - this.days.from) / DAY); }
  get awake(): Float64Array {
    return this.#keep('awake', () => { const out = new Float64Array(this.days.n).fill(NaN); for (let day = this.at('2023-01-01'); day <= this.x; day++) { const m = this.month(day); let n = 0, sum = 0; for (let i = this.tenBefore(day); i >= -this.#shift; i--) { const q = this.leftOf(i, m); n += q; if (i >= 0) sum += q * this.close(i); } out[day] = (this.allStickers(day) - sum) / (this.coins(day) - n); } return out; });
  }
  /** Of a hundred coins, how many had lain still for five months, on every day. */
  get aged(): Float64Array { return this.#keep('aged', () => this.of('lth_supply').map((n, i) => 100 * n / this.coins(i))); }
  /** What became of the coins of one day: how many had last moved on it at that month's end, and how many of them were still there on the course's. Null where the table knows no later month. */
  fate(day: number): { then: number; now: number; share: number } | null {
    const first = this.born(day), m = this.month(this.x); if (!(first < m)) return null;
    const then = this.leftOf(day, first), now = this.leftOf(day, m); return then > 0 ? { then, now, share: now / then } : null;
  }
  /** A hundred coins as they lay on a day, each for a hundredth of all, by the day it last moved: as many at a loss as the count says, those with the highest stickers. */
  hundred(day: number, price = this.close(day), count = price === this.close(day) ? this.seen[day]! : this.seenAt(price)): Coin[] {
    const m = this.month(day), all = this.left.supply[m]!, last = this.left.at[m]! - this.#shift, out: { day: number; price: number }[] = []; let sum = 0, d = -this.#shift - 1;
    for (let k = 0; k < 100; k++) { const want = (k + 0.5) / 100 * all; while (sum < want && d < last) { d++; sum += this.leftOf(d, m); } const at = sum >= want ? d : last; out.push(at < 0 ? { day: -1, price: 0 } : { day: at, price: this.close(at) }); }
    const dear = out.map((q, i) => [q.price, i] as const).sort((a, b) => b[0] - a[0]).slice(0, Math.max(0, count)), at = new Set(dear.map(q => q[1]));
    return out.map((q, i) => ({ ...q, loss: at.has(i) }));
  }
  /** Of a hundred coins that had moved within a month before a month's end, how many moved again within the next, since 2015; and of those that had lain for five years. */
  again(): { young: number; old: number } { return this.#keep('again', () => this.#moving()); }
  #moving(): { young: number; old: number } {
    const { left } = this, end = this.month(this.x), sum = { young: [0, 0], old: [0, 0] };
    for (let m = 1; m <= end; m++) {
      if (left.time(m - 1) < Date.UTC(2015, 0, 1) || left.at[m]! - left.at[m - 1]! < 25) continue;
      for (let d = 0; d <= left.at[m - 1]!; d++) { const age = left.at[m - 1]! - d, q = age < 31 ? sum.young : age >= 1827 ? sum.old : null; if (!q) continue; const a = left.left(d, m - 1); q[0]! += a; q[1]! += a - left.left(d, m); }
    }
    return { young: 100 * sum.young[1]! / sum.young[0]!, old: 100 * sum.old[1]! / sum.old[0]! };
  }

  // ---- what it takes to make a coin ------------------------------------------------------------------------------------------------

  /** The computing power, on average over the week up to each day; in per cent of what it was on one of them; and the day after December 2017 on which it was highest. */
  get power(): Float64Array { return this.#keep('power', () => sma(this.of('hashrate'), 7)); }
  powerSince(day: number): Float64Array { return this.#keep(`power/${day}`, () => this.power.map(v => 100 * v / this.power[day]!)); }
  get powerTop(): number { return this.#keep('power/top', () => { const [from, to] = WINTER.map(d => this.at(d)) as [number, number]; let k = from; for (let i = from; i <= to; i++) if (this.power[i]! > this.power[k]!) k = i; return k; }); }
  /** The new coins of every day: what miners were paid without the fees, at the price between two closes. The number of all coins is known in thousands only, which is too coarse for a month. */
  get newCoins(): Float64Array { return this.#keep('coins/new', () => { const pay = this.of('coinbase_usd'), fees = this.of('fees_usd'), { c } = this.days; return Float64Array.from({ length: this.days.n }, (_, i) => i ? (pay[i]! - fees[i]!) / ((c[i]! + c[i - 1]!) / 2) : NaN); }); }
  /** So many a day on average over the days up to one, to the nearest five; and on every day, over a month, in per cent of what they were on one. */
  madeDaily(day: number, days = 30): number { let n = 0; for (let i = day - days + 1; i <= day; i++) n += this.newCoins[i]!; return 5 * Math.round(n / days / 5); }
  madeSince(day: number): Float64Array { return this.#keep(`made/${day}`, () => { const month = sma(this.newCoins, 30); return month.map(v => 100 * v / month[day]!); }); }
  /** How much computing went into a coin, over the month up to each day. */
  get work(): Float64Array { return this.#keep('work', () => { const month = sma(this.newCoins, 30); return sma(this.of('hashrate'), 30).map((v, i) => v / month[i]!); }); }
  /** What the same computing power earned on a day, on average over the week up to it. */
  get paid(): Float64Array { return this.#keep('paid', () => sma(this.of('hash_price'), 7)); }
  /** Of every hundred dollars that miners were paid, how many were fees: over the month up to each day, and on one day alone. */
  get fees(): Float64Array { return this.#keep('fees', () => { const all = sma(this.of('coinbase_usd'), 30); return sma(this.of('fees_usd'), 30).map((v, i) => 100 * v / all[i]!); }); }
  feesOn(day: number): number { return 100 * this.of('fees_usd')[day]! / this.of('coinbase_usd')[day]!; }

  // ---- half as many new coins --------------------------------------------------------------------------------------------------------

  /** New coins for every 1,000 there were on a day, over the year after it. */
  perThousand(day: number): number { return 1000 * (this.coins(day + AHEAD) - this.coins(day)) / this.coins(day); }
  /** Of every hundred dollars traded, how many would have been new coins, had all of them gone there: over the month up to each day. */
  get newShares(): Float64Array { return this.#keep('new/traded', () => { const pay = sma(this.of('coinbase_usd'), 30), fees = sma(this.of('fees_usd'), 30), all = sma(this.days.v, 30); return pay.map((v, i) => 100 * (v - fees[i]!) / all[i]!); }); }
  /** Whether the price was higher a year after a day; and after how many of a hundred days from one to another it was, or was at least so many times as high. */
  higher(day: number): boolean { return this.close(day + AHEAD) > this.close(day); }
  risen(from: number, to: number, by = 0): number { return this.#keep(`risen/${from}/${to}/${by}`, () => { let n = 0; for (let i = from; i <= to; i++) if (by ? this.close(i + AHEAD) >= by * this.close(i) : this.higher(i)) n++; return 100 * n / (to - from + 1); }); }

  // ---- falls and bells -------------------------------------------------------------------------------------------------------------

  #falls: Fall[] | null = null;
  /** The falls by half or more since June 2011, as they stood on the course's day. */
  get falls(): readonly Fall[] { return this.#falls ??= this.fallsBy(this.x).filter(f => f.top >= this.at('2011-06-01')).map((f, i) => ({ id: FALL_IDS[i]!, ...f })); }
  fallsBy(until: number, least = 0.5, back = 2.5): Omit<Fall, 'id'>[] {
    const { c } = this.days, out: Omit<Fall, 'id'>[] = []; let top = 0, low = 0; const end = (over: number): void => { if (low > top && 1 - c[low]! / c[top]! >= least) out.push({ top, low, over }); };
    for (let i = 1; i <= until; i++) { if (c[i]! > c[top]! || (low > top && c[i]! >= c[low]! * back)) { end(i); top = low = i; } else if (c[i]! < c[low]!) low = i; } end(until + 1); return out;
  }
  depth(f: Omit<Fall, 'id'>): number { return 1 - this.close(f.low) / this.close(f.top); }
  bell(f: Omit<Fall, 'id'>, count: number, until = this.x): Bell | null {
    const end = Math.min(f.over, until + 1); for (let i = f.top; i < end; i++) if (this.seen[i]! >= count) { const low = this.lowest(i, end - 1); return { day: i, low, further: 1 - this.close(low) / this.close(i), late: i > f.low }; } return null;
  }
  /** The highest count of a fall, up to a day. */
  peak(f: Omit<Fall, 'id'>, until = this.x): number { let top = 0; for (let i = f.top; i < Math.min(f.over, until + 1); i++) if (this.seen[i]! > top) top = this.seen[i]!; return top; }
  /** The days since June 2011 with at least so many at a loss, and those of them whose fall had its lowest close still ahead. */
  daysWith(count: number): { days: number[]; ahead: number } { return this.#keep(`days with ${count}`, () => this.#daysWith(count)); }
  #daysWith(count: number): { days: number[]; ahead: number } { const out: number[] = []; for (let i = this.at('2011-06-01'); i <= this.x; i++) if (this.seen[i]! >= count) out.push(i); return { days: out, ahead: this.falls.reduce((n, f) => { for (let i = f.top; i < Math.min(f.low, this.x + 1); i++) if (this.seen[i]! >= count) n++; return n; }, 0) }; }
  /** How much further the price fell from a day to the lowest close of its fall: 0 on that day and after it, and outside of any. */
  toCome(day: number): number { const f = this.falls.find(q => day >= q.top && day < q.over); return f && f.low > day ? 1 - this.close(f.low) / this.close(day) : 0; }
  /** The stretches of days with half or more at a loss that are a year behind the course's day: each stretch its days, none more than ninety apart. */
  stretches(count = 50): number[][] { return this.#keep(`stretches ${count}`, () => this.#stretches(count)); }
  #stretches(count: number): number[][] { const out: number[][] = []; for (const i of this.daysWith(count).days) { if (i + 365 > this.x) break; const s = out[out.length - 1]; if (s && i - s[s.length - 1]! <= 90) s.push(i); else out.push([i]); } return out; }
  /** The year after a day: its lowest and highest close as multiples of the day's own, and where it ended. */
  yearAfter(day: number): { lo: number; hi: number; end: number } { return this.#keep(`year ${day}`, () => { const p = this.close(day), a = this.lowest(day, day + 365), b = this.most(day, day + 365); return { lo: this.close(a) / p, hi: this.close(b) / p, end: this.close(day + 365) / p }; }); }

  // ---- losses taken ----------------------------------------------------------------------------------------------------------------

  /** Losses taken on a day, in dollars. */
  taken(day: number): number { return this.of('realized_loss_sum_24h')[day]!; }
  /** Of every hundred dollars gained or lost by the coins that moved in the thirty days up to one, how many were losses. */
  lossPart(day: number): number { const a = this.of('realized_loss_sum_24h'), b = this.of('realized_profit_sum_24h'); let loss = 0, gain = 0; for (let i = day - 29; i <= day; i++) { loss += a[i]!; gain += b[i]!; } return 100 * loss / (loss + gain); }

  // ---- walls -----------------------------------------------------------------------------------------------------------------------

  /**
   * The largest wall five to forty per cent under the price at each quarter's end since 2012 (three steps of the map together), whether the price came back to it
   * within a year, and whether it then closed under it. `any`: of a hundred prices as far under, wall or not, how many gave way when the price came back to them.
   */
  walls(): { walls: Wall[]; any: number } { return this.#keep('walls', () => this.#test()); }
  #test(): { walls: Wall[]; any: number } {
    const { cost, days } = this, half = 1.5 / cost.per, found: (Wall & { far: number })[] = [];
    const year = (i: number, top: number, edge: number): { came: boolean; broke: boolean } => { let came = false, broke = false; for (let j = i + 1; j <= i + 365; j++) { if (days.l[j]! <= top) came = true; if (days.c[j]! < edge) broke = true; } return { came, broke }; };
    for (let y = 2012; y <= 2026; y++) for (const q of ['03-31', '06-30', '09-30', '12-31']) {
      const i = this.at(`${y}-${q}`); if (i + 365 > this.x) continue; const k = this.#column(i), p = this.close(i); let best = -1, most = 0;
      for (let r = 1; r < cost.rows - 1; r++) { const s = cost.price(r); if (s > p * 0.95 || s < p * 0.6) continue; const v = cost.coins(k, r - 1) + cost.coins(k, r) + cost.coins(k, r + 1); if (v > most) { most = v; best = r; } }
      if (best < 0) continue; const price = cost.price(best), edge = price * 10 ** -half; found.push({ day: i, price, far: 1 - edge / p, ...year(i, price * 10 ** half, edge) });
    }
    let came = 0, broke = 0; for (const w of found) for (const o of found) { if (o === w) continue; const edge = this.close(w.day) * (1 - o.far), r = year(w.day, edge * 10 ** (3 / cost.per), edge); if (r.came) { came++; if (r.broke) broke++; } }
    return { walls: found, any: 100 * broke / came };
  }
}

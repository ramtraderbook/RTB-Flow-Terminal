import { DAY, type Days } from './candles.ts';
import type { CostMap } from './data.ts';
import { HALVINGS } from './fold.ts';
import { indicator, leansOf } from './catalog.ts';
import { FAMILIES, VOTERS, votersOf } from './together.ts';

/**
 * What the signals would say if the price went evenly to a close on a day to come. This is arithmetic and no forecast: the price is the hand's, and the
 * signals follow from it.
 *  - Those made from the price alone follow from the way itself. Two of them live on the wobble of the days and not only on where they lead, so the
 *    even way is given the ups and downs of the last year for them.
 *  - Those of the chain are few figures under many names: what all coins cost, how much holding time was ended, what the miners were paid. Those are
 *    carried on as if coins went on changing hands as in the last 365 days, and every signal is worked out from them by its own definition.
 *  - What the people who move coins do with them (UNTOLD) no price tells: those signals end today.
 * How near it came on days gone by (2014 to 2023, `Research_Files/macro_ahead_20261223`): `OFF_BY`. Pure; tests/macro-ahead.test.mts.
 */
export const UNTOLD: ReadonlySet<string> = new Set(['sopr', 'sthsopr', 'lthsopr', 'taken']);
/** The signals that can be told ahead. */
export const TOLD: readonly string[] = VOTERS.map(i => i.id).filter(id => !UNTOLD.has(id));
/** Two of those were too far off on past days to be shown by themselves; in the reading of all they count with the others, which came nearer with them. */
export const TOO_ROUGH: ReadonlySet<string> = new Set(['lossshare', 'nvt']);
/** The signals whose own rows run on. */
export const RUNS_ON: ReadonlySet<string> = new Set(TOLD.filter(id => !TOO_ROUGH.has(id)));
/** How far off the reading of all signals was on past days, given the close that came: half of the time and nine times of ten, in points of 100. */
export const OFF_BY = { days: [90, 365], half: [3, 8], most: [6, 20] } as const;

/** What is known up to a day: the coin's days, the on-chain series laid on them, each signal's reading by day, and what the coins last cost. */
export interface Grounds { readonly days: Days; chain(id: string): ArrayLike<number>; read(id: string): ArrayLike<number> | null; readonly cost: CostMap | null }
/** How the days to come are thought of: whether coins go on changing hands, and whether the price wobbles on its way. Both are as the page does it; the check on past days tried them without. */
export interface Manner { readonly moves: boolean; readonly wobble: boolean }
const USUAL: Manner = { moves: true, wobble: true };

/** The farthest price that is asked for, up or down, as a growth: 64 times. */
export const REACH = Math.log(64);
const YEAR = 365, LONG = 150, BORN = Date.UTC(2009, 0, 3), ENDS = 1e-12;
/** Bitcoin's first halving after the last one known: 210,000 blocks of ten minutes later. */
const NEXT = HALVINGS[HALVINGS.length - 1]! + 1458 * DAY;
/** The new coins of a day. */
const minedOn = (t: number): number => { let coins = 7200; for (const h of [...HALVINGS, NEXT]) if (t >= h) coins /= 2; return coins; };

/** How fast a level followed the price over the last year: the share of the way to it that it went each day. */
export function pullOf(level: ArrayLike<number>, price: ArrayLike<number>, last: number, lag = 0): number {
  let up = 0, of = 0; for (let i = Math.max(1, last - YEAR + 1); i <= last; i++) { const gap = price[i - lag]! - level[i - 1]!, by = level[i]! - level[i - 1]!; if (Number.isFinite(gap + by)) { up += gap * by; of += gap * gap; } }
  return of > 0 ? Math.min(0.2, Math.max(0, up / of)) : 0;
}
/** The gain and the loss to expect of a move that is `mean` on average and spreads by `sd` around it. */
export function gainAndLoss(mean: number, sd: number): readonly [number, number] {
  if (!(sd > ENDS)) return [Math.max(0, mean), Math.max(0, -mean)];
  const z = mean / sd, up = mean * under(z) + sd * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI); return [up, up - mean];
}
/** The share of a normal spread that lies under `z` (Abramowitz and Stegun 26.2.17, off by less than 1e-7). */
function under(z: number): number {
  const k = 1 / (1 + 0.2316419 * Math.abs(z)), tail = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429)))); return z >= 0 ? 1 - tail : tail;
}
/** Closes that go from `from` to `to` in equal steps of growth: those of each day after today, the last of them `to`. With `over` they stand still at first and go there in that many days at the end. */
export const evenWay = (from: number, to: number, days: number, over = days): Float64Array => { const hold = Math.max(0, days - over); return Float64Array.from({ length: days }, (_, j) => j < hold ? from : from * (to / from) ** ((j + 1 - hold) / (days - hold))); };
/**
 * How many days the price takes to where one signal alone would be among its lowest or its highest: it stands still, and goes there at the end. Going there
 * evenly from today would be the wrong question of a day far off: the averages a price is measured by come along with it, so that only a fall without an end
 * would keep it low by them. A month gives the nearest such price for nearly all of them; the one made of two slow averages needs half a year.
 */
export const moveOf = (id: string): number => id === 'picycle' ? 180 : 30;
/** Readings this close, as a share of them, are the same: they come from the same prices, added up in another order. */
const ALIKE = 1e-9;

/** The average of the last `n` closes, day by day, from a day on. */
function rolling(c: ArrayLike<number>, last: number, n: number, lag = 0): (close: number) => number {
  // The closes that will be in the window are the ones known and then the ones supposed, `lag` days late.
  const next: number[] = []; let sum = 0, i = last; for (let d = last - lag - n + 1; d <= last - lag; d++) sum += c[d]!;
  const at = (d: number): number => d <= last ? c[d]! : next[d - last - 1]!;
  return close => { next.push(close); i++; sum += at(i - lag) - at(i - lag - n); return sum / n; };
}

/** A signal's reading on the next day, given its close. */
type Step = (close: number, day: number) => number;
/** The chain's few figures on a day, from which its signals are worked out. */
interface Chain { supply: number; cost: number; median: number; recent: number; long: number; ended: number; made: number; value: number; miners: number; mean: number; squares: number; days: number; bank: number }
/** How fast each went on in the year before: the four costs toward the price, the ended time's value and the holders' bank by the price, the ended time by the day. */
interface Paces { readonly cost: number; readonly median: number; readonly recent: number; readonly long: number; readonly value: number; readonly ended: number; readonly bank: number }
interface Base {
  /** The newest day all of them are known. */
  readonly at: number; readonly now: Chain; readonly paces: Paces;
  /** The coins moved a day; the miners' last week against what it should have brought; and the share of coins that cost more than a price, with what the page's own count was off it. */
  readonly moved: number; readonly pay: number; readonly lost: ((p: number) => number) | null; readonly lostBy: number;
}

/** The signals from a day on: prepared once from what is known, then asked for any way the price might go. */
export class SignalsAhead {
  /** The last day known. */
  readonly last: number;
  readonly #c: Float64Array; readonly #past = new Map<string, Float64Array>(); readonly #from: number;
  readonly #chain: Base | null;
  constructor(private g: Grounds, last = g.days.n - 1, private manner: Manner = USUAL) {
    this.last = last; this.#c = g.days.c.subarray(0, last + 1) as Float64Array; this.#from = g.days.from; this.#chain = this.#chainNow();
    for (const { id } of VOTERS) { const r = g.read(id); if (!r) continue; const seen: number[] = []; for (let d = 0; d <= last; d++) if (Number.isFinite(r[d]!)) seen.push(r[d]!); this.#past.set(id, Float64Array.from(seen).sort()); }
  }
  /** Whether all four families can be told: the chain's figures are here, and none of them is long out of date. */
  get whole(): boolean { return this.#chain !== null && TOLD.every(id => this.#past.has(id) || id === 'lossshare'); }
  /** The last close known: where every way begins. */
  get start(): number { return this.#c[this.last]!; }

  /** The chain's figures on the newest day all of them are known, and how fast each went on in the year before. */
  #chainNow(): Base | null {
    const { g } = this, c = this.#c, s = (id: string): ArrayLike<number> => g.chain(id), [balanced, terminal, active, cointime, cvdd, median, mvrv, recent, long, supply, thermo, reserve, nvt] = ['balanced_price', 'terminal_price', 'active_price', 'cointime_price', 'cvdd', 'median_realized_price', 'mvrv', 'sth_mvrv', 'lth_mvrv', 'circulating_supply', 'thermo_cap', 'reserve_risk', 'nvt_signal'].map(s) as ArrayLike<number>[];
    let at = this.last; const whole = (d: number): boolean => [balanced, terminal, active, cointime, cvdd, median, mvrv, recent, long, supply, thermo, reserve, nvt].every(a => a![d]! > 0); while (at > 0 && at > this.last - 12 && !whole(at)) at--; if (at < YEAR + LONG || !whole(at)) return null;
    // Every one of these is a definition of Bitview's own: the average cost is the balanced price and the price of the ended time together, and so on.
    const age = (d: number): number => (this.#from + d * DAY - BORN) / DAY, n = at + 1, first = Math.max(0, at - YEAR - 1), of = (f: (d: number) => number): Float64Array => { const a = new Float64Array(n).fill(NaN); for (let d = first; d < n; d++) a[d] = f(d); return a; };
    const cost = of(d => balanced![d]! + terminal![d]! / 21), price = of(d => mvrv![d]! * cost[d]!), value = of(d => cvdd![d]! * age(d) * 6e6), lively = of(d => cost[d]! / active![d]!), stored = of(d => value[d]! / cointime![d]!), made = of(d => stored[d]! / (1 - lively[d]!)), ended = of(d => made[d]! * lively[d]!), buyers = of(d => price[d]! / recent![d]!), holders = of(d => price[d]! / long![d]!), bank = of(d => price[d]! / reserve![d]!);
    let mean = 0, squares = 0, days = 0; for (let d = 0; d < n; d++) { const cap = c[d]! * supply![d]!; if (!Number.isFinite(cap)) continue; days++; const off = cap - mean; mean += off / days; squares += off * (cap - mean); }
    const was = Math.max(first, at - YEAR), span = at - was; let paid = 0; for (let d = was + 1; d <= at; d++) paid += c[d]!; const { moves } = this.manner, mean90 = this.#mean(at, 90), usual = this.#usualPay(at);
    const col = g.cost ? g.cost.columnAt(this.#from + (at + 1) * DAY) : -1, pay = g.read('puell')?.[at] ?? NaN; let lost: ((p: number) => number) | null = null, lostBy = 0;
    if (g.cost && col >= 0) {
      const { cost: map } = g, coins = map.column(col), above = new Float64Array(coins.length + 1); for (let r = coins.length - 1; r >= 0; r--) above[r] = above[r + 1]! + coins[r]!; const all = above[0]! + map.freeAt(col);
      lost = p => { const r = map.row(p); return r < 0 ? above[0]! / all : r >= coins.length ? 0 : (above[r + 1]! + coins[r]! * (1 - map.under(r, p))) / all; }; const told = g.read('lossshare')?.[at] ?? NaN; lostBy = Number.isFinite(told) ? told - lost(price[at]!) : 0;
    }
    return {
      at, now: { supply: supply![at]!, cost: cost[at]!, median: median![at]!, recent: buyers[at]!, long: holders[at]!, ended: ended[at]!, made: made[at]!, value: value[at]!, miners: thermo![at]!, mean, squares, days, bank: bank[at]! },
      paces: moves ? { cost: pullOf(cost, c, at), median: pullOf(median!, c, at), recent: pullOf(buyers, c, at), long: pullOf(holders, c, at, LONG), value: (value[at]! - value[was]!) / paid, ended: (ended[at]! - ended[was]!) / span, bank: (bank[at]! - bank[was]!) / paid } : { cost: 0, median: 0, recent: 0, long: 0, value: 0, ended: 0, bank: 0 },
      moved: price[at]! * supply![at]! / (nvt![at]! * mean90), pay: pay / usual, lost, lostBy,
    };
  }
  #mean(at: number, n: number): number { let s = 0; for (let d = at - n + 1; d <= at; d++) s += this.#c[d]!; return s / n; }
  /** What the miners' week paid against their year, had each day brought the coins it should. */
  #usualPay(at: number): number { let out = 0; for (let k = 0; k < 7; k++) { let year = 0; for (let d = at - k - YEAR + 1; d <= at - k; d++) year += this.#c[d]! * minedOn(this.#from + d * DAY); out += this.#c[at - k]! * minedOn(this.#from + (at - k) * DAY) / (year / YEAR) / 7; } return out; }

  /** The ten signals of the price alone, or one of them, each ready to be asked for day after day. */
  #ofPrice(only?: string): Map<string, Step> {
    const c = this.#c, { last } = this, out = new Map<string, Step>(), want = (id: string): boolean => !only || only === id, over = (id: string, n: number): void => { if (want(id) && last >= n) { const mean = rolling(c, last, n); out.set(id, close => close / mean(close)); } };
    over('sma200w', 1400); over('mayer', 200); over('bmsb', 140); over('golden', 350); over('ma2y', 730);
    if (want('picycle') && last >= 350) { const short = rolling(c, last, 111), long = rolling(c, last, 350); out.set('picycle', close => short(close) / (2 * long(close))); }
    let moves = 0, sq = 0; for (let d = last - YEAR + 1; d <= last; d++) { const m = Math.log(c[d]! / c[d - 1]!); moves += m; sq += m * m; } const daily = this.manner.wobble && last > YEAR ? Math.sqrt(Math.max(0, (sq - moves * moves / YEAR) / (YEAR - 1))) : 0;
    for (const [id, n] of [['rsiw', 7], ['rsim', 30]] as const) if (want(id) && last >= 15 * n) out.set(id, this.#strength(n, 14, daily));
    if (want('fall')) { let top = 0; for (let d = 0; d <= last; d++) top = Math.max(top, this.g.days.h[d]!); out.set('fall', close => { top = Math.max(top, close); return close / top - 1; }); }
    if (want('pace') && last >= 1461) { const next: number[] = []; out.set('pace', (close, day) => { next.push(close); const then = day - 1461; return (close / (then <= last ? c[then]! : next[then - last - 1]!)) ** 0.25 - 1; }); }
    return out;
  }
  /** Wilder's relative strength over every `n`-th close, each day of the week (or of the thirty) with its own row of closes, as the page works it out. */
  #strength(n: number, over: number, daily: number): Step {
    const c = this.#c, { last } = this, up = new Float64Array(n), down = new Float64Array(n), next: number[] = [];
    for (let k = 0; k < n; k++) for (let i = k + n, j = 1; i <= last; i += n, j++) { const d = c[i]! - c[i - n]!, u = Math.max(0, d), w = Math.max(0, -d); if (j <= over) { up[k]! += u / over; down[k]! += w / over; } else { up[k]! += (u - up[k]!) / over; down[k]! += (w - down[k]!) / over; } }
    return (close, day) => { next.push(close); const k = day % n, then = day - n, was = then <= last ? c[then]! : next[then - last - 1]!, [u, w] = gainAndLoss(close - was, was * daily * Math.sqrt(Math.min(n, day - last))); up[k]! += (u - up[k]!) / over; down[k]! += (w - down[k]!) / over; return up[k]! + down[k]! > 0 ? 100 * up[k]! / (up[k]! + down[k]!) : 50; };
  }

  /** The signals of the chain and of the miners. The closes since the chain was last known are gone through first. `shares`: whether the coins at a loss are wanted, which are the slow part. */
  #ofChain(shares = true): Map<string, Step> {
    const base = this.#chain, out = new Map<string, Step>(); if (!base) return out; const c = this.#c, { last } = this, { at, paces, lost } = base, q: Chain = { ...base.now }, from = this.#from; let day = at, live = q.ended / q.made, share = NaN, near = 0, week = 0, older = 0, kept = 1;
    const known: number[] = [], on = (d: number): number => d <= at ? c[d]! : known[d - at - 1]!, mean = rolling(c, at, 90), soon = rolling(c, at, 7), old = rolling(c, at, YEAR, YEAR), year = this.#payYear(at), pays: number[] = []; for (let k = 6; k >= 1; k--) pays.push(this.#payOn(at - k + 1)); const sold: [number, number][] = [];
    const rhodl = this.g.read('rhodl')?.[at] ?? NaN; let wave = NaN; { let a = 0, b = 0; for (let k = 0; k < 7; k++) a += c[at - k]! / 7; for (let k = YEAR; k < 2 * YEAR; k++) b += c[at - k]! / YEAR; wave = at >= 2 * YEAR ? rhodl / (a * ((from + at * DAY - BORN) / DAY) / b) : NaN; }
    const go = (close: number): void => {
      day++; known.push(close); const t = from + day * DAY, coins = minedOn(t); q.supply += coins; q.miners += coins * close; q.ended += paces.ended; q.made += q.supply; q.value += paces.value * close; live = q.ended / q.made;
      q.cost += paces.cost * (close - q.cost); q.median += paces.median * (close - q.median); q.recent += paces.recent * (close - q.recent); q.long += paces.long * (on(day - LONG) - q.long); q.bank += paces.bank * close;
      const cap = close * q.supply, off = cap - q.mean; q.days++; q.mean += off / q.days; q.squares += off * (cap - q.mean); near = mean(close); week = soon(close); older = old(close);
      if (lost && shares) { kept *= 1 - paces.cost; for (const s of sold) s[1] *= 1 - paces.cost; let moved = 0; for (const [p, w] of sold) if (p > close * (1 + ENDS)) moved += w; sold.push([close, paces.cost]); share = Math.min(1, Math.max(0, kept * (lost(close) + base.lostBy) + moved)); }
      pays.push(year(close, day)); if (pays.length > 7) pays.shift();
    };
    for (let d = at + 1; d <= last; d++) go(c[d]!);
    let done = last; const step = (f: (close: number, age: number) => number): Step => (close, d) => { if (d > done) { go(close); done = d; } return f(close, (from + d * DAY - BORN) / DAY); }, spent = (age: number): number => q.value / (age * q.supply);
    const say = (id: string, f: (close: number, age: number) => number): void => { out.set(id, step(f)); };
    say('median', p => p / q.median); say('active', p => p * live / q.cost); say('vaulted', p => p * (1 - live) / q.cost); say('cointime', p => p * (q.made - q.ended) / q.value); say('balanced', (p, age) => p / (q.cost - spent(age))); say('delta', p => p / (q.cost - q.mean / q.supply)); say('cvdd', (p, age) => p * age * 6e6 / q.value); say('terminal', (p, age) => p / (21 * spent(age)));
    say('mvrv', p => p / q.cost); say('mvrvz', p => (p - q.cost) * q.supply / Math.sqrt(q.squares / q.days)); if (lost) say('lossshare', () => share); say('sth', p => p / q.recent); say('lthmvrv', p => p / q.long); say('aviv', p => p * q.supply * live / (q.cost * q.supply - q.miners));
    say('reserve', p => p / q.bank); say('nvt', p => p / (base.moved / q.supply * near)); say('rhodl', (_, age) => week * age / older * wave); say('thermo', p => p * q.supply / q.miners); say('puell', () => pays.reduce((s, v) => s + v, 0) / pays.length * base.pay); return out;
  }
  #payOn(d: number): number { let s = 0; for (let k = d - YEAR + 1; k <= d; k++) s += this.#c[k]! * minedOn(this.#from + k * DAY); return this.#c[d]! * minedOn(this.#from + d * DAY) / (s / YEAR); }
  /** The miners' pay of a day against that of the last 365. */
  #payYear(at: number): (close: number, day: number) => number {
    const c = this.#c, next: number[] = [], pay = (d: number): number => (d <= at ? c[d]! : next[d - at - 1]!) * minedOn(this.#from + d * DAY); let sum = 0; for (let d = at - YEAR + 1; d <= at; d++) sum += pay(d);
    return (close, day) => { next.push(close); sum += pay(day) - pay(day - YEAR); return pay(day) / (sum / YEAR); };
  }

  /** Each signal's reading on the days of a way: `closes` are those of the days after the last one known. Without `only`, of all that can be told. */
  reads(closes: ArrayLike<number>, only?: string): Map<string, Float64Array> {
    const mere = only ? indicator(only)?.group === 'price' : null, steps = new Map([...(mere === false ? [] : this.#ofPrice(only)), ...(mere ? [] : this.#ofChain(!only || only === 'lossshare'))]), out = new Map<string, Float64Array>(), ids = only ? [only] : TOLD, n = closes.length;
    const mine = ids.flatMap(id => { const f = steps.get(id); if (!f || !this.#past.has(id)) return []; const a = new Float64Array(n); out.set(id, a); return [[f, a] as const]; });
    for (let j = 0; j < n; j++) for (const [f, a] of mine) { const v = f(closes[j]!, this.last + 1 + j); a[j] = Number.isFinite(v) ? v : NaN; } return out;
  }
  /** Where such readings stand among a signal's own days so far, the supposed ones before each included: what `standing` says of the whole. `from`: the first day this is wanted of. */
  places(id: string, read: ArrayLike<number>, from = 0): Float64Array {
    const past = this.#past.get(id)!, n = read.length, out = new Float64Array(n).fill(NaN), mine = new Float64Array(n); let k = 0; for (let j = 0; j < from; j++) if (Number.isFinite(read[j]!)) mine[k++] = read[j]!; mine.subarray(0, k).sort();
    for (let j = from; j < n; j++) {
      const v = read[j]!; if (!Number.isFinite(v)) continue; const near = ALIKE * Math.abs(v), lower = below(past, past.length, v - near) + below(mine, k, v - near), most = upTo(past, past.length, v + near) + upTo(mine, k, v + near) + 1, i = below(mine, k, v); mine.copyWithin(i + 1, i, k); mine[i] = v; k++;
      const seen = past.length + k; if (seen >= YEAR) out[j] = (lower + most) / 2 / seen;
    } return out;
  }
  /** The place on the last day of a way alone. */
  placeAtEnd(id: string, closes: ArrayLike<number>): number {
    const r = this.reads(closes, id).get(id); if (!r) return NaN; const v = r[r.length - 1]!, past = this.#past.get(id)!; if (!Number.isFinite(v)) return NaN; const near = ALIKE * Math.abs(v), lo = v - near, hi = v + near; let lower = below(past, past.length, lo), most = upTo(past, past.length, hi), seen = past.length; for (const x of r) if (Number.isFinite(x)) { seen++; if (x < lo) lower++; if (x <= hi) most++; } return seen >= YEAR ? (lower + most) / 2 / seen : NaN;
  }
  /** The price of a day to come at which a signal alone stands at `level`, counted so that a higher price stands higher; null where none within reach does. `over`: the days it takes to get there, at the end. */
  priceAt(id: string, days: number, level: number, over = days): number | null {
    const { start } = this, at = (x: number): number => { const v = this.placeAtEnd(id, evenWay(start, start * Math.exp(x), days, over)); return leansOf(id) < 0 ? 1 - v : v; }; let lo = -REACH, hi = REACH; if (!(at(lo) < level) || !(at(hi) >= level)) return null;
    while (hi - lo > 1e-3) { const m = (lo + hi) / 2; if (at(m) >= level) hi = m; else lo = m; } return start * Math.exp((lo + hi) / 2);
  }
}
/** How many of the first `n` of an ordered row are under `v`, and how many are not over it. */
function below(a: Float64Array, n: number, v: number): number { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]! < v) lo = m + 1; else hi = m; } return lo; }
function upTo(a: Float64Array, n: number, v: number): number { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]! <= v) lo = m + 1; else hi = m; } return lo; }

/** All the signals on the days of a way, or on those from `from` on: each one's places, the four votes, and the reading, as `together` makes them; the signals that cannot be told have no vote in it. */
export interface AllAhead { readonly n: number; readonly places: ReadonlyMap<string, Float64Array>; readonly votes: readonly Float64Array[]; readonly read: Float64Array }
export function allAhead(s: SignalsAhead, closes: ArrayLike<number>, from = 0): AllAhead {
  const n = closes.length, places = new Map([...s.reads(closes)].map(([id, r]) => [id, s.places(id, r, from)]));
  const votes = FAMILIES.map(f => { const mine = votersOf(f).flatMap(i => { const p = places.get(i.id); return p ? [[p, leansOf(i.id) < 0] as const] : []; }), out = new Float64Array(n).fill(NaN); for (let j = from; j < n; j++) { let sum = 0, of = 0; for (const [p, turned] of mine) { const v = p[j]!; if (v === v) { sum += turned ? 1 - v : v; of++; } } if (of) out[j] = sum / of; } return out; });
  return { n, places, votes, read: Float64Array.from({ length: n }, (_, j) => { const v = votes.map(q => q[j]!).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; }) };
}

import { t, tc } from '../i18n.ts';
import type { Days } from './candles.ts';
import { DAY } from './candles.ts';
import { ema, fallFromHigh, ratio, rsi, sma, swing, times } from './math.ts';
import { changeText, coinsText, macroPrice, multipleText, shareText } from './dates.ts';

/**
 * The indicators of the Macro view: what each asks, how it is made, who published it and when. Grouped by the question they answer, because most
 * of them answer the same few: fifteen readings of one price are not fifteen opinions. Every value is made from its own day and the days before
 * it. What a rule was tuned on is not its record: everything before the day it was published is hindsight, and the view draws it so.
 * Pure but for the words; tests/macro-catalog.test.mts holds every one of them to its own past.
 */
export type Group = 'price' | 'cost' | 'moves' | 'miners' | 'curves';
export const GROUPS: readonly Group[] = ['price', 'cost', 'moves', 'miners', 'curves'];
export const groupName = (g: Group): string => ({ price: t('Price'), cost: t('Cost'), moves: t('Holders'), miners: t('Miners'), curves: t('Curves') })[g];
export const groupAsks = (g: Group): string => ({
  price: t('How does the price compare with its past?'), cost: t('What did the coins cost the people who hold them?'), moves: t('Who is moving coins and who is sitting still?'),
  miners: t('What do miners earn, and how much have they been paid?'), curves: t('Where would a long-term curve put the price?'),
})[g];

/** When a rule was published: `sure` to the day, to the month, or only that it was in print by then; null where no date could be found. */
export interface Published { readonly at: number | null; readonly by: string; readonly sure: 'day' | 'month' | 'year' | 'by' | 'none' | 'old' }
/** What an indicator is made from: the coin's days, and the on-chain series it names laid on the same days. */
export interface Input { readonly days: Days; chain(id: string): Float64Array }
export interface LineOut { readonly key: string; readonly name: string; readonly data: Float64Array; readonly dashed?: boolean; /** Its name only says which of the indicator's lines it is: by itself it needs the first one's before it. */ readonly part?: boolean }
export interface Made {
  /** Lines over the price, in dollars. */
  readonly lines: readonly LineOut[];
  /** The reading by day: what the strip shows and the gauge stands on. For a line, the multiple of it the price closed at. */
  readonly read: Float64Array;
  /** Bands above the first line at these multiples of it, each filled. */
  readonly bands?: readonly number[];
}
export interface Indicator {
  readonly id: string; readonly group: Group;
  /** Drawn over the price, or in a strip under it. */
  readonly over: boolean;
  /** Only for Bitcoin: its on-chain series. */
  readonly chain: readonly string[];
  /** Only where a curve was fitted to Bitcoin alone. */
  readonly btc?: boolean;
  name(): string; short(): string; asks(): string; how(): string;
  readonly since: Published;
  /** Its colour on light and on dark pages, always the same one. */
  readonly color: readonly [string, string];
  readonly log?: boolean; readonly marks?: readonly number[];
  /** Drawn through today's price until a hand sets its multiple. */
  readonly through?: boolean;
  say(v: number): string;
  make(x: Input): Made;
}

const BLUE = ['#257de0', '#4b9df5'], ORANGE = ['#e2611c', '#ee7a3d'], AQUA = ['#00947a', '#16b898'], GOLD = ['#c98200', '#e0a21b'], PINK = ['#d9488b', '#ee6aa6'], GREEN = ['#0b8a20', '#27b53d'], VIOLET = ['#6a4ce2', '#9887ef'], RED = ['#d93a3b', '#eb6263'];
export type Pair = readonly [string, string];
/** The hues a line may take, in the order they are given out where its own is taken. */
const HUES = [GOLD, PINK, AQUA, VIOLET, ORANGE, GREEN, RED, BLUE] as unknown as readonly Pair[];
/**
 * The colours of the lines over the price: each its own, but for one whose colour a line drawn before it already has, which takes the first that is
 * free. A line keeps what it was given (`had`) for as long as it is drawn, whatever comes and goes around it.
 */
export function inksOf(on: readonly Pick<Indicator, 'id' | 'color'>[], had: ReadonlyMap<string, Pair> = new Map()): Map<string, Pair> {
  const out = new Map<string, Pair>(), taken = new Set<string>(), give = (id: string, c: Pair): void => { out.set(id, c); taken.add(c[0]); };
  for (const i of on) { const c = had.get(i.id); if (c && !taken.has(c[0])) give(i.id, c); }
  for (const i of on) if (!out.has(i.id)) give(i.id, taken.has(i.color[0]) ? HUES.find(h => !taken.has(h[0])) ?? i.color : i.color);
  return out;
}
const day = (y: number, m: number, d = 1): number => Date.UTC(y, m - 1, d);
const on = (at: number, by: string, sure: Published['sure'] = 'day'): Published => ({ at, by, sure });
const undated = (by: string): Published => ({ at: null, by, sure: 'none' });
const OLD: Published = { at: 0, by: '', sure: 'old' };
/** The Cointime paper's lines all have its date. */
const COINTIME = on(day(2023, 8, 24), 'David Puell, James Check');

const x2 = (v: number): string => multipleText(v), num = (d: number) => (v: number): string => v.toFixed(Math.abs(v) >= 100 ? 0 : d).replace('-', '−'), pct = (v: number): string => shareText(v);
/** Hashes a second in the unit of their time: millions in 2010, exahashes, as miners count them, from 2016 on. */
const hashes = (v: number): string => { const k = Math.max(0, Math.min(6, Math.floor(Math.log10(v) / 3 + 1e-9))); return `${Number((v / 1000 ** k).toPrecision(3))} ${['', 'k', 'M', 'G', 'T', 'P', 'E'][k]!}H/s`; };
/** Which of the rainbow's nine bands a multiple of its lowest line is in. */
const BAND = 1.35, bandText = (v: number): string => v < 1 ? t('below band 1') : v >= BAND ** 9 ? t('above band 9') : t('band {n}', { n: Math.floor(Math.log(v) / Math.log(BAND) + 1e-9) + 1 });
const monthly = (a: Float64Array): Float64Array => times(sma(a.map(v => Number.isFinite(v) ? v : 0), 30), 30);
const zip = (a: Float64Array, b: Float64Array, f: (a: number, b: number) => number): Float64Array => Float64Array.from({ length: a.length }, (_, i) => { const v = f(a[i]!, b[i]!); return Number.isFinite(v) ? v : NaN; });
const sum = (all: readonly Float64Array[]): Float64Array => Float64Array.from({ length: all[0]!.length }, (_, i) => all.reduce((s, a) => s + (Number.isFinite(a[i]!) ? a[i]! : 0), 0));
/** A line over the price, and how many times it the price closed at. */
const lineOf = (key: string, name: string, data: Float64Array, x: Input, more: readonly LineOut[] = []): Made => ({ lines: [{ key, name, data }, ...more], read: ratio(x.days.c, data) });
const stripOf = (read: Float64Array): Made => ({ lines: [], read });
/** The closes of the weeks gone by and of the one under way, by day: what a weekly rule could know on each day. */
function everyNth(c: Float64Array, n: number, f: (a: Float64Array) => Float64Array): Float64Array {
  const out = new Float64Array(c.length).fill(NaN);
  // The value on day i is the rule over the closes of days i, i − n, i − 2n …: a week ends on each day of the week in turn.
  for (let k = 0; k < Math.min(n, c.length); k++) { const at: number[] = []; for (let i = k; i < c.length; i += n) at.push(i); const r = f(Float64Array.from(at, i => c[i]!)); at.forEach((i, j) => { out[i] = r[j]!; }); }
  return out;
}
const AGES = ['age_5y_to_6y', 'age_6y_to_7y', 'age_7y_to_8y', 'age_8y_to_10y', 'age_10y_to_12y', 'age_12y_to_15y', 'age_over_15y'].map(a => `${a}_transfer_volume`);
/** Coins that had lain for five years or more and moved that day. */
export const wokeBy = (x: Input): Float64Array => sum(AGES.map(a => x.chain(a)));
export const WOKE_SERIES: readonly string[] = AGES;

type Words = [name: () => string, short: () => string, asks: () => string, how: () => string];
function made(id: string, group: Group, over: boolean, chain: readonly string[], [name, short, asks, how]: Words, since: Published, color: Pair | readonly string[], say: (v: number) => string, make: (x: Input) => Made, more: Partial<Indicator> = {}): Indicator {
  return { id, group, over, chain, name, short, asks, how, since, color: color as Pair, say, make, ...more };
}
/** A cost line held ready by the chain's own series. */
const costLine = (id: string, series: string, words: Words, since: Published, color: readonly string[], group: Group = 'cost'): Indicator =>
  made(id, group, true, [series], words, since, color, x2, x => lineOf(id, words[0](), x.chain(series), x));

export const INDICATORS: readonly Indicator[] = [
  // ---- the price against its own past ----------------------------------------------------------------------------------------------
  made('sma200w', 'price', true, [], [() => t('200-week average'), () => t('200W'), () => t('How far is the price from its almost four-year average?'), () => t('The average close of the last 1,400 days.')], OLD, GOLD, x2, x => lineOf('sma200w', t('200-week average'), sma(x.days.c, 1400), x)),
  made('sma200d', 'price', true, [], [() => t('200-day average'), () => t('200D'), () => t('Is the price above or below its average over the last 200 days?'), () => t('The average close of the last 200 days. Drag its tag on the price axis to ×2.4 to see the best-known Mayer Multiple line.')], OLD, BLUE, x2, x => lineOf('sma200d', t('200-day average'), sma(x.days.c, 200), x)),
  made('mayer', 'price', false, [], [() => t('Mayer Multiple'), () => t('Mayer'), () => t('How far is the price from its 200-day average?'), () => t('The price divided by its 200-day average. Its author placed a line at 2.4.')], on(day(2017, 11, 28), 'Trace Mayer', 'by'), BLUE, x2, x => stripOf(ratio(x.days.c, sma(x.days.c, 200))), { log: true, marks: [1, 2.4] }),
  made('bmsb', 'price', true, [], [() => t('Bull-market support band'), () => t('Bull band'), () => t('Is the price staying above its five-month averages?'), () => t('The simple 20-week average and the exponential 21-week average.')], undated('Benjamin Cowen'), GREEN, x2, x => { const c = x.days.c, s = sma(c, 140); return { lines: [{ key: 'bmsb', name: t('20-week average'), data: s }, { key: 'bmsb2', name: t('21-week exponential average'), data: ema(c, 147), dashed: true }], read: ratio(c, s) }; }),
  made('golden', 'price', true, [], [() => t('Golden Ratio Multiplier'), () => t('Golden'), () => t('Which multiple of its yearly average has the price reached?'), () => t('The 350-day average and its multiples: 1.6, 2, 3, 5, 8, 13 and 21. Each peak used to make it reached a lower multiple.')], on(day(2019, 6, 17), 'Philip Swift'), ORANGE, x2, x => { const c = x.days.c, s = sma(c, 350); return { lines: [1, 1.6, 2, 3, 5, 8, 13, 21].map((k, i) => ({ key: `golden${i || ''}`, name: k === 1 ? t('350-day average') : `×${k}`, data: times(s, k), dashed: i > 0, part: i > 0 })), read: ratio(c, s) }; }),
  made('ma2y', 'price', true, [], [() => t('Two-year multiplier'), () => t('2Y'), () => t('Is the price below its two-year average, or above five times that?'), () => t('The 730-day average, and five times that.')], undated('Philip Swift'), PINK, x2, x => { const c = x.days.c, s = sma(c, 730); return { lines: [{ key: 'ma2y', name: t('Two-year average'), data: s }, { key: 'ma2y5', name: '×5', data: times(s, 5), dashed: true, part: true }], read: ratio(c, s) }; }),
  made('picycle', 'price', true, [], [() => t('Pi Cycle Top'), () => t('Pi Cycle'), () => t('Has the price risen fast enough for a short average to cross twice a long one?'), () => t('The 111-day average divided by twice the 350-day average. They cross at 1. They crossed within five days of both 2013 highs, the 2017 high and the April 2021 high, but not the November 2021 or October 2025 highs. Only the April 2021 crossing came after it was published.')], on(day(2019, 4), 'Philip Swift', 'month'), RED, num(2), x => { const c = x.days.c, a = sma(c, 111), b = times(sma(c, 350), 2); return { lines: [{ key: 'picycle', name: t('111-day average'), data: a }, { key: 'picycle2', name: t('350-day average ×2'), data: b, dashed: true }], read: ratio(a, b) }; }),
  made('rsiw', 'price', false, [], [() => t('Weekly RSI'), () => t('RSI W'), () => t('Has the price mostly risen or fallen in recent weeks?'), () => t('The relative strength index over 14 weeks. Near 100, rises far outweigh falls. Near 0, it is the other way round.')], OLD, VIOLET, num(0), x => stripOf(everyNth(x.days.c, 7, a => rsi(a, 14))), { marks: [30, 70] }),
  made('rsim', 'price', false, [], [() => t('Monthly RSI'), () => t('RSI M'), () => t('Has the price mostly risen or fallen in recent months?'), () => t('The relative strength index over 14 months of 30 days each.')], OLD, VIOLET, num(0), x => stripOf(everyNth(x.days.c, 30, a => rsi(a, 14))), { marks: [30, 70] }),
  made('fall', 'price', false, [], [() => t('Fall from the high'), () => t('From high'), () => t('How far is the price below the highest it has been?'), () => t('The close compared to the highest price so far.')], OLD, RED, changeText, x => stripOf(fallFromHigh(x.days.h, x.days.c)), { marks: [-0.5] }),
  made('swing', 'price', false, [], [() => t('Yearly volatility'), () => t('Volatility'), () => t('How wildly has the price moved?'), () => t('How widely daily moves varied over the last 365 days, as a yearly rate.')], OLD, ORANGE, pct, x => stripOf(swing(x.days.c, 365))),
  made('pace', 'price', false, [], [() => t('Four-year growth'), () => t('4Y growth'), () => t('What has holding for four years returned per year?'), () => t('The price compared to the price 1,461 days earlier, as a yearly rate. Four years is one halving to the next, so it compares matching stages.')], OLD, AQUA, changeText, x => stripOf(Float64Array.from({ length: x.days.n }, (_, i) => i >= 1461 ? (x.days.c[i]! / x.days.c[i - 1461]!) ** 0.25 - 1 : NaN)), { marks: [0] }),

  // ---- what the coins cost their holders -------------------------------------------------------------------------------------------
  costLine('realized', 'realized_price', [() => t('Realized price'), () => t('Realized'), () => t('What did the average coin cost when it last moved?'), () => t('Every coin valued at the price on the day it last moved, added up and divided by all coins.')], on(day(2018, 9, 23), 'Antoine Le Calvez, Nic Carter'), PINK),
  costLine('median', 'median_realized_price', [() => t('Median cost'), () => t('Median'), () => t('What did the coin in the middle cost?'), () => t('Half of all coins last moved at a lower price, half at a higher one. A few very old or very high-priced coins cannot pull it the way they pull the average.')], undated('Bitview'), AQUA),
  costLine('sthcost', 'sth_realized_price', [() => t('Cost of recent buyers'), () => t('Recent cost'), () => t('What was the cost of coins that moved in the last five months?'), () => t('For coins moved under 150 days ago, the average price when they last moved.')], on(day(2020, 3), 'Glassnode', 'month'), ORANGE),
  costLine('lthcost', 'lth_realized_price', [() => t('Cost of long-term holders'), () => t('Holders’ cost'), () => t('What was the cost of coins not moved for five months or more?'), () => t('For coins unmoved for over 150 days, the average price when they last moved.')], on(day(2020, 3), 'Glassnode', 'month'), BLUE),
  costLine('tmm', 'true_market_mean', [() => t('True market mean'), () => t('True mean'), () => t('What was the cost of coins that really trade?'), () => t('The cost of all coins minus what miners have been paid, divided by the coins that are active and not lost or asleep.')], COINTIME, GREEN),
  costLine('active', 'active_price', [() => t('Active price'), () => t('Active'), () => t('What was the cost of the active supply?'), () => t('The realized price divided by liveliness (the share of all holding time that has been spent).')], COINTIME, VIOLET),
  costLine('vaulted', 'vaulted_price', [() => t('Vaulted price'), () => t('Vaulted'), () => t('What would the price be if only the sleeping coins counted?'), () => t('The realized price divided by the share of all holding time that has not been spent.')], COINTIME, RED),
  costLine('cointime', 'cointime_price', [() => t('Cointime price'), () => t('Cointime'), () => t('At what price was holding time actually spent?'), () => t('The dollar value of all holding time ever ended by coin moves, divided by the holding time still stored.')], COINTIME, AQUA),
  costLine('balanced', 'balanced_price', [() => t('Balanced price'), () => tc('Balanced', 'the balanced price'), () => t('What did the coins cost, minus the value already spent?'), () => t('The realized price minus the transferred price (the average price weighted by holding time ended at each move).')], on(day(2019, 1), 'David Puell', 'year'), GOLD),
  costLine('delta', 'delta_price', [() => t('Delta price'), () => t('Delta'), () => t('What is the coins\' cost minus the average value of all days so far?'), () => t('The realized value minus the average of all market values so far, per coin.')], undated(''), GREEN),
  costLine('cvdd', 'cvdd', [() => t('Value of days destroyed'), () => t('CVDD'), () => t('What floor do old coins leave when they move?'), () => t('The dollar value of holding time ended by every move so far, divided by Bitcoin’s age and by six million.')], on(day(2019, 1), 'Willy Woo', 'year'), BLUE),
  costLine('terminal', 'terminal_price', [() => t('Terminal price'), () => t('Terminal'), () => t('How high is the average price weighted by holding time, for all 21 million coins?'), () => t('21 times the transferred price, which is the average price weighted by the holding time that ended there.')], on(day(2021, 11, 5), 'Checkmate', 'by'), RED),
  made('mvrv', 'cost', false, ['mvrv'], [() => t('Market value to realized value'), () => t('MVRV'), () => t('How many times their cost are the coins worth?'), () => t('The price divided by the realized price. Below 1, the average coin is at a loss.')], on(day(2018, 10, 2), 'Murad Mahmudov, David Puell'), PINK, x2, x => stripOf(x.chain('mvrv')), { log: true, marks: [1] }),
  made('mvrvz', 'cost', false, ['mvrv_z'], [() => t('MVRV Z-score'), () => t('MVRV-Z'), () => t('How far is market value from coins’ cost, compared to how much market value has ever varied?'), () => t('The market value minus the realized value, divided by the variation in market value over all days so far.')], on(day(2018, 10, 9), 'Awe & Wonder'), PINK, num(2), x => stripOf(x.chain('mvrv_z').map(v => v > 60 ? NaN : v)), { marks: [0, 7] }),
  made('nupl', 'cost', false, ['nupl'], [() => t('Net unrealized profit and loss'), () => t('NUPL'), () => t('What part of the market value is profit nobody has taken?'), () => t('The profit on coins worth more than their cost minus the loss on those worth less, as a share of market value.')], on(day(2019, 2, 20), 'Adamant Capital'), GREEN, changeText, x => stripOf(x.chain('nupl')), { marks: [0, 0.75] }),
  made('lossshare', 'cost', false, ['supply_in_profit_share'], [() => t('Coins at a loss'), () => tc('At a loss', 'the share of coins'), () => t('What share of all coins last moved at a higher price than now?'), () => t('Counted in coins, not dollars: every coin that last moved above the day’s price.')], undated(''), VIOLET, pct, x => stripOf(x.chain('supply_in_profit_share').map(v => 1 - v / 100)), { marks: [0.5] }),
  made('sth', 'cost', false, ['sth_mvrv'], [() => t('Recent buyers’ profit'), () => t('Recent buyers'), () => t('Are the buyers of the last five months in profit or at a loss?'), () => t('The price divided by the average cost of coins moved under 150 days ago.')], on(day(2020, 3), 'Glassnode', 'month'), ORANGE, x2, x => stripOf(x.chain('sth_mvrv')), { log: true, marks: [1] }),
  made('lthmvrv', 'cost', false, ['lth_mvrv'], [() => t('Long-term holders’ profit'), () => t('Holders’ profit'), () => t('How far above their cost are coins not moved for a long time?'), () => t('The price divided by the average cost of coins not moved for over 150 days.')], on(day(2020, 3), 'Glassnode', 'month'), BLUE, x2, x => stripOf(x.chain('lth_mvrv')), { log: true, marks: [1] }),
  made('aviv', 'cost', false, ['aviv'], [() => t('Active value to investor value'), () => t('AVIV'), () => t('How far is the price from the cost of the coins that really trade?'), () => t('The price divided by the true market mean.')], COINTIME, GREEN, x2, x => stripOf(x.chain('aviv')), { log: true, marks: [1] }),

  // ---- who is moving coins ---------------------------------------------------------------------------------------------------------
  made('woke', 'moves', false, AGES, [() => t('Old coins moving'), () => t('Old coins'), () => t('How many coins untouched for five years or more moved in the last month?'), () => t('Coins that moved after five or more years untouched, added up over 30 days. A move is not a sale: people also change wallets.')], undated(''), GOLD, v => coinsText(v), x => stripOf(monthly(wokeBy(x))), { log: true }),
  made('lth', 'moves', false, ['lth_supply', 'circulating_supply'], [() => t('Coins held long-term'), () => t('Long-held'), () => t('What share of all coins has not moved for five months?'), () => t('Coins not moved for over 150 days, as a share of all coins.')], on(day(2020, 3), 'Glassnode', 'month'), BLUE, pct, x => stripOf(ratio(x.chain('lth_supply'), x.chain('circulating_supply')))),
  made('sopr', 'moves', false, ['sopr_1w'], [() => t('Profit on coins that move'), () => t('SOPR'), () => t('Do people move coins at a gain or at a loss?'), () => t('The value of coins moved in a week, divided by what they had cost.')], on(day(2019, 4, 25), 'Renato Shirakashi'), GREEN, num(3), x => stripOf(x.chain('sopr_1w')), { marks: [1] }),
  made('sthsopr', 'moves', false, ['sth_sopr_1w'], [() => t('Profit on coins recent buyers move'), () => t('Recent SOPR'), () => t('Do recent buyers move coins at a gain or at a loss?'), () => t('For coins moved in a week that had stayed unmoved for under 150 days: what they were worth, divided by what they had cost.')], on(day(2020, 3), 'Glassnode', 'month'), ORANGE, num(3), x => stripOf(x.chain('sth_sopr_1w')), { marks: [1] }),
  made('lthsopr', 'moves', false, ['lth_sopr_1w'], [() => t('Profit on coins long-term holders move'), () => t('Holders’ SOPR'), () => t('Do long-term holders move coins at a gain or at a loss?'), () => t('For coins moved in a week that had stayed unmoved for more than 150 days: what they were worth, divided by what they had cost.')], on(day(2020, 3), 'Glassnode', 'month'), RED, x2, x => stripOf(x.chain('lth_sopr_1w')), { log: true, marks: [1] }),
  made('taken', 'moves', false, ['realized_profit_sum_24h', 'realized_loss_sum_24h'], [() => t('Gains against losses taken'), () => t('Gains taken'), () => t('Of all the gains and losses taken in a month, how much was gain?'), () => t('Dollar gains from coins that moved above their cost, compared to dollar losses from those that moved below it, over 30 days.')], undated(''), AQUA, pct, x => { const p = monthly(x.chain('realized_profit_sum_24h')), l = monthly(x.chain('realized_loss_sum_24h')); return stripOf(zip(p, l, (a, b) => a / (a + b))); }, { marks: [0.5] }),
  made('liveliness', 'moves', false, ['liveliness'], [() => t('Liveliness'), () => t('Liveliness'), () => t('Are holders, as a whole, saving up or spending what they saved?'), () => t('The share of all holding time ever built up that has been ended by a move. It rises when old coins move and falls when coins rest.')], on(day(2018, 12, 29), 'Tamás Blummer'), VIOLET, num(3), x => stripOf(x.chain('liveliness'))),
  made('cdd', 'moves', false, ['coindays_destroyed', 'circulating_supply'], [() => t('Holding time ended'), () => t('Coin days'), () => t('How much holding time did moving coins end?'), () => t('For coins moved in the last 30 days, add up how many days each had stayed unmoved and divide by all existing coins. A reading of 10 means ten days for every coin.')], undated(''), PINK, num(2), x => stripOf(zip(monthly(x.chain('coindays_destroyed')), x.chain('circulating_supply'), (a, b) => a / b)), { log: true }),
  made('reserve', 'moves', false, ['reserve_risk'], [() => t('Reserve Risk'), () => t('Reserve Risk'), () => t('Is the price high for how firmly people hold?'), () => t('The price divided by the value of all the holding time people have chosen not to end.')], on(day(2019, 5, 30), 'Hans Hauge'), RED, v => v.toPrecision(2), x => stripOf(x.chain('reserve_risk')), { log: true }),
  made('rhodl', 'moves', false, ['rhodl_ratio'], [() => t('RHODL Ratio'), () => t('RHODL'), () => t('How much money in the market is days old, compared to a year or two old?'), () => t('The cost of coins last moved one to seven days ago divided by that of coins moved one to two years ago, weighted by Bitcoin’s age.')], undated('Philip Swift'), ORANGE, v => coinsText(v), x => stripOf(x.chain('rhodl_ratio')), { log: true }),
  made('exhaust', 'moves', false, ['seller_exhaustion'], [() => t('Seller exhaustion'), () => t('Exhaustion'), () => t('Are most coins at a loss while the price stands still?'), () => t('Share of coins in profit times the price swing of the last 30 days: low when losses are wide and the price barely moves.')], on(day(2021, 12, 30), 'Yassine Elmandjra, David Puell'), AQUA, num(3), x => stripOf(x.chain('seller_exhaustion').map(v => v > 0 ? v : NaN)), { log: true }),
  made('whales', 'moves', false, ['balance_1k_to_10k_btc_supply', 'balance_10k_to_100k_btc_supply', 'balance_over_100k_btc_supply', 'circulating_supply'], [() => t('Coins at the largest addresses'), () => t('Largest'), () => t('What share of all coins is at addresses with a thousand or more?'), () => t('Addresses, not people: exchanges and funds hold coins for many at a few addresses.')], undated(''), BLUE, pct, x => stripOf(ratio(sum(['balance_1k_to_10k_btc_supply', 'balance_10k_to_100k_btc_supply', 'balance_over_100k_btc_supply'].map(a => x.chain(a))), x.chain('circulating_supply')))),
  made('small', 'moves', false, ['balance_10k_to_100k_sats_supply', 'balance_100k_to_1m_sats_supply', 'balance_1m_to_10m_sats_supply', 'balance_10m_to_100m_sats_supply', 'circulating_supply'], [() => t('Coins at small addresses'), () => t('Small'), () => t('What share of all coins is at addresses with less than one?'), () => t('Addresses with 0.0001 to 1 bitcoin. Many small holders keep their coins on an exchange, so those are not counted here.')], undated(''), GREEN, pct, x => stripOf(ratio(sum(['balance_10k_to_100k_sats_supply', 'balance_100k_to_1m_sats_supply', 'balance_1m_to_10m_sats_supply', 'balance_10m_to_100m_sats_supply'].map(a => x.chain(a))), x.chain('circulating_supply')))),
  made('nvt', 'moves', false, ['nvt_signal'], [() => t('NVT Signal'), () => t('NVT'), () => t('Is the network’s value high for what it moves?'), () => t('The market value divided by the average value moved per day over 90 days.')], on(day(2018, 2), 'Dmitry Kalichkin', 'month'), GOLD, num(0), x => stripOf(x.chain('nvt_signal')), { log: true }),
  made('exposed', 'moves', false, ['exposed_address_supply', 'circulating_supply'], [() => t('Coins with a known key'), () => t('Known key'), () => t('What share of all coins could a quantum computer one day reach first?'), () => t('Coins at addresses whose public key can be read on the chain. No machine today can turn that into the private key.')], undated('Bitview'), RED, pct, x => stripOf(ratio(x.chain('exposed_address_supply'), x.chain('circulating_supply')))),

  // ---- the miners ------------------------------------------------------------------------------------------------------------------
  made('thermo', 'miners', true, ['thermo_cap', 'circulating_supply'], [() => t('Thermocap'), () => t('Thermocap'), () => t('How many times what miners have ever earned in new coins is Bitcoin worth?'), () => t('All new coins paid to miners for every block, each at the price of its day, added up and divided by all coins. The fees they earned are not included. The line runs through today’s price: wherever the price stood above it, Bitcoin was valued higher by this measure than now. Drag its tag to any multiple.')], undated('Nic Carter'), GOLD, x2, x => lineOf('thermo', t('Thermocap'), ratio(x.chain('thermo_cap'), x.chain('circulating_supply')), x), { through: true }),
  made('puell', 'miners', false, ['puell_multiple'], [() => t('Puell Multiple'), () => t('Puell'), () => t('Do miners earn more or less than their average over the last year?'), () => t('The daily dollar value of new coins paid to miners, divided by its average over the last 365 days.')], on(day(2019, 4), 'David Puell', 'month'), ORANGE, x2, x => stripOf(sma(x.chain('puell_multiple'), 7)), { log: true, marks: [0.5, 4] }),
  made('hash', 'miners', false, ['hashrate'], [() => t('Hash Ribbons'), () => t('Hash Ribbons'), () => t('Are miners switching machines off?'), () => t('The 30-day average computing power divided by the 60-day average. Below 1, more machines are being switched off than on.')], on(day(2019, 10, 30), 'Charles Edwards'), GREEN, num(3), x => { const h = x.chain('hashrate'); return stripOf(ratio(sma(h, 30), sma(h, 60))); }, { marks: [1] }),
  made('hashrate', 'miners', false, ['hashrate'], [() => t('Computing power'), () => t('Hash rate'), () => t('How much computing power guards the network?'), () => t('Hashes per second, averaged over 14 days. A hash is one try at finding the next block.')], OLD, VIOLET, hashes, x => stripOf(sma(x.chain('hashrate'), 14)), { log: true }),
  made('hashprice', 'miners', false, ['hash_price'], [() => t('Pay for computing power'), () => t('Hash price'), () => t('What does a unit of computing power earn per day?'), () => t('The dollars miners are paid per day for each petahash (a million billion tries) per second.')], undated('Luxor'), PINK, v => `$${coinsText(v)}`, x => stripOf(sma(x.chain('hash_price'), 7)), { log: true }),
  made('fees', 'miners', false, ['fees_usd', 'coinbase_usd'], [() => t('Fees in miners’ pay'), () => t('Fees'), () => t('What part of their pay do miners get from the people who send coins?'), () => t('Fees as a share of miners’ total pay over 30 days.')], OLD, BLUE, pct, x => stripOf(zip(monthly(x.chain('fees_usd')), monthly(x.chain('coinbase_usd')), (a, b) => a / b)), { log: true }),

  // ---- long-run curves -------------------------------------------------------------------------------------------------------------
  made('power', 'curves', true, ['burger_power_law', 'burger_power_law_floor'], [() => t('Power law'), () => t('Power law'), () => t('Where is the price compared with the one curve that runs through all of its past?'), () => t('A curve where the price grows with a power of Bitcoin’s age, and a floor below it. Fitted to the past: it shows how the price grew, not that it must continue.')], on(day(2019, 9), 'Harold Christopher Burger', 'month'), VIOLET, x2, x => lineOf('power', t('Power law'), x.chain('burger_power_law'), x, [{ key: 'power2', name: t('Its floor'), data: x.chain('burger_power_law_floor'), dashed: true, part: true }])),
  made('floors', 'curves', true, ['mooij_power_law_floor', 'sminston_power_law_floor'], [() => t('Power-law floors'), () => t('Floors'), () => t('Where do two other power laws put the floor?'), () => t('Two floors fitted later by other authors.')], undated('Alexander Mooij, Sminston With'), BLUE, x2, x => lineOf('floors', t('Floor by Mooij'), x.chain('mooij_power_law_floor'), x, [{ key: 'floors2', name: t('Floor by Sminston'), data: x.chain('sminston_power_law_floor'), dashed: true }])),
  made('rainbow', 'curves', true, ['rainbow_lowest_band'], [() => t('Rainbow'), () => t('Rainbow'), () => t('Which colour of a nine-band curve is the price in?'), () => t('A curve growing with the logarithm of Bitcoin’s age, with eight bands above it, each about a third higher than the last. Started as a joke and refitted several times since.')], on(day(2014, 10, 22), 'trolololo, azop'), AQUA, bandText, x => ({ ...lineOf('rainbow', t('Rainbow, lowest band'), x.chain('rainbow_lowest_band'), x), bands: Array.from({ length: 10 }, (_, k) => BAND ** k) })),
  costLine('s2f', 'stock_to_flow_price', [() => t('Stock-to-flow'), () => t('Stock-to-flow'), () => t('What price would scarcity alone give?'), () => t('A price based on all existing coins divided by the coins mined per year. Until 2021 the price stayed near it. Since then it has fallen further and further below. Kept here as a warning about curves.')], on(day(2019, 3, 22), 'PlanB'), RED, 'curves'),
  made('ahr999', 'curves', false, [], [() => t('AHR999 index'), () => t('AHR999'), () => t('Is the price low for someone buying a little every day?'), () => t('The price divided by the average cost of buying every day for 200 days, times the price divided by a growth curve fitted to Bitcoin’s age. Its author placed lines at 0.45 and 1.2.')], on(day(2019, 11, 21), 'ahr999'), GREEN, num(2), x => { const c = x.days.c, cost = sma(c.map(v => 1 / v), 200).map(v => 1 / v), born = Date.UTC(2009, 0, 3); return stripOf(c.map((v, i) => (v / cost[i]!) * (v / 10 ** (5.84 * Math.log10((x.days.from - born) / DAY + i) - 17.01)))); }, { log: true, marks: [0.45, 1.2], btc: true }),
];

const byId = new Map(INDICATORS.map(i => [i.id, i]));
export const indicator = (id: string): Indicator | null => byId.get(id) ?? null;
/** Whether a coin has what an indicator needs: only Bitcoin's chain is read. */
export const hasFor = (i: Indicator, coin: string): boolean => coin === 'BTC' || (!i.chain.length && !i.btc);

/** Readings that say nothing of the price by themselves, however rare: how much is moving, how long coins are held, how much power there is. */
export const NEUTRAL_IDS: readonly string[] = ['swing', 'woke', 'lth', 'liveliness', 'cdd', 'exhaust', 'whales', 'small', 'exposed', 'hash', 'hashrate', 'hashprice', 'fees'];
const NEUTRAL: ReadonlySet<string> = new Set(NEUTRAL_IDS);
/** Which way a high reading leans: 1 where it says the price stands high, -1 where it says low, 0 where it says neither. */
export const leansOf = (id: string): -1 | 0 | 1 => NEUTRAL.has(id) ? 0 : id === 'lossshare' ? -1 : 1;

/** The place among a coin's days of the day a rule was published: 0 for one older than the coin, -1 where no date is known. */
export function sinceDay(i: Indicator, days: Days): number { const { at, sure } = i.since; return sure === 'none' || at === null ? -1 : Math.max(0, Math.round((at - days.from) / DAY)); }
/** A line's reading said with the price: "$49.7K · price at ×0.97 of it". */
export const lineSays = (p: number, k: number): string => t('{price} (the price is at {k} of it)', { price: macroPrice(p), k: multipleText(k) });

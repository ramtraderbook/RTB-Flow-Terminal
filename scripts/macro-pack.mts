// What scripts/macro-files.mts does with the Macro view's files, apart from asking, reading and writing: which copy of a file to go on from, how newer
// days are laid on it, how a history is put together anew, and what is not believed. The form of the files is src/app/macro/data.ts's, for reading and
// for writing. A function that cannot do its work throws an Error whose words say why. tests/macro-files.test.mts.
import { deflateRawSync } from 'node:zlib';
import { DAY, startOf, type Days } from '../src/app/macro/candles.ts';
import {
  COST_ROWS, CostMap, chainNumber, datesOf, readChain, readCost, readLeft, readPrices, stepOf, weeksOf, writeChain, writeCost, writeLeft, writePrices,
  type ChainSeries, type CostWeek, type LeftDate, type Part, type PriceFile,
} from '../src/app/macro/data.ts';
import { isoDay } from '../src/app/macro/dates.ts';
import { readProfile } from '../src/app/macro/load.ts';

/** The first day Bitview counts from, and left.bin's; the first Sunday on which Bitcoin had a price, and the first month at whose end it had one. */
export const GENESIS = Date.UTC(2009, 0, 1), FIRST_SUNDAY = Date.UTC(2010, 7, 22), FIRST_MONTH_END = Date.UTC(2010, 6, 31);
/**
 * How many of a file's newest days may come back otherwise from their source, and how many are asked for again each time: the older of those show whether
 * the source still tells the same history. No day that was over had changed when the whole histories were read twice, a day apart (97 series, ten coins,
 * December 2026). Three leaves room for blocks that lose their place just after midnight, and for a file made while its last day was under way.
 */
export const SOFT = 3, OVERLAP = 10;

/** The on-chain series there is a file of, by Bitview's names. One added here is fetched whole by the next run. */
const SERIES = `
  realized_price sth_realized_price lth_realized_price median_realized_price capitalized_price true_market_mean vaulted_price active_price cointime_price
  transferred_price balanced_price terminal_price cvdd delta_price burger_power_law burger_power_law_floor mooij_power_law_floor rainbow_lowest_band
  sminston_power_law_floor stock_to_flow_price thermo_cap investor_cap realized_cap market_cap circulating_supply
  mvrv sth_mvrv lth_mvrv mvrv_z nupl sth_nupl lth_nupl sopr_1w adjusted_sopr_1w sth_sopr_1w lth_sopr_1w aviv reserve_risk rhodl_ratio puell_multiple
  nvt_signal seller_exhaustion supply_in_profit_share sth_supply_in_profit_share hash_price hashrate velocity_btc realized_profit_sum_24h
  realized_loss_sum_24h realized_peak_regret coindays_destroyed investorness liveliness fees_usd coinbase_usd lth_realized_profit_sum_24h
  sth_supply lth_supply patoshi_supply exposed_address_supply unmined_supply burned_cumulative
  balance_10k_to_100k_sats_supply balance_100k_to_1m_sats_supply balance_1m_to_10m_sats_supply balance_10m_to_100m_sats_supply balance_1_to_10_btc_supply
  balance_10_to_100_btc_supply balance_100_to_1k_btc_supply balance_1k_to_10k_btc_supply balance_10k_to_100k_btc_supply balance_over_100k_btc_supply
  age_5y_to_6y_transfer_volume age_6y_to_7y_transfer_volume age_7y_to_8y_transfer_volume age_8y_to_10y_transfer_volume age_10y_to_12y_transfer_volume
  age_12y_to_15y_transfer_volume age_over_15y_transfer_volume`.trim().split(/\s+/);
/** Those, and one a year of the coins mined in it: a year has its own once its first day is over. */
export function seriesOn(today: number): string[] {
  const last = new Date(today - DAY).getUTCFullYear();
  return [...SERIES, ...Array.from({ length: last - 2008 }, (_, i) => `vintage_${2009 + i}_supply`)];
}

const isMonthEnd = (day: number): boolean => new Date(day + DAY).getUTCDate() === 1;
/** The Sundays after `day` that are over when `today` begins, and the last days of months. */
export function sundaysAfter(day: number, today: number): number[] {
  const out: number[] = []; for (let d = day + DAY; d < today; d += DAY) if (new Date(d).getUTCDay() === 0) out.push(d); return out;
}
export function monthEndsAfter(day: number, today: number): number[] {
  const out: number[] = []; for (let d = day + DAY; d < today; d += DAY) if (isMonthEnd(d)) out.push(d); return out;
}
/** Which place `day` has in a file that begins at `from`. */
const place = (day: number, from: number): number => Math.round((day - from) / DAY);

/** One kind of file: the page's own way to read it (null for what is not of its form), its writer, and what is asked of a file that takes another's place. */
export interface Kind<T> {
  read(bytes: Uint8Array): Promise<T | null>;
  write(file: T): Uint8Array;
  /** The start of the first day it does not have. */
  end(file: T): number;
  /** What speaks against `next` in the place of `held`: another beginning, a day that is not what it was, a day without a number. Null where nothing does. */
  fault(next: T, held: T): string | null;
}
const parsed = (bytes: Uint8Array): unknown => { try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } };
const deflate = (raw: Uint8Array): Uint8Array => deflateRawSync(raw, { level: 9 });
const changed = (day: number): string => `${isoDay(day)} is not what it was`;

export const chainFile: Kind<ChainSeries> = {
  read: async bytes => readChain(parsed(bytes)), write: s => new TextEncoder().encode(writeChain(s)), end: s => s.from + s.data.length * DAY,
  fault(next, held) {
    if (next.id !== held.id || next.from !== held.from) return 'another series, or another beginning';
    const firm = held.data.length - SOFT;
    for (let i = 0; i < firm; i++) if (!Object.is(next.data[i], held.data[i])) return changed(held.from + i * DAY);
    for (let i = Math.max(0, firm); i < next.data.length; i++) if (!Number.isFinite(next.data[i])) return `no number for ${isoDay(next.from + i * DAY)}`;
    return null;
  },
};
export const priceFile: Kind<PriceFile> = {
  read: async bytes => readPrices(parsed(bytes)), write: p => new TextEncoder().encode(writePrices(p)), end: p => p.days.from + p.days.n * DAY,
  fault(next, held) {
    const a = next.days, b = held.days;
    if (next.coin !== held.coin || a.from !== b.from || JSON.stringify(next.parts) !== JSON.stringify(held.parts)) return 'another coin, another source or another beginning';
    for (let i = 0; i < b.n - SOFT; i++) if (a.o[i] !== b.o[i] || a.h[i] !== b.h[i] || a.l[i] !== b.l[i] || a.c[i] !== b.c[i] || a.v[i] !== b.v[i]) return changed(b.from + i * DAY);
    return null;
  },
};
/** cost.bin as it is added to: its Sundays one after another. None is ever taken before the week's last day is over, so none may change. */
export interface Cost { readonly from: number; readonly weeks: readonly CostWeek[] }
export const costFile: Kind<Cost> = {
  async read(bytes) {
    const m = await readCost(bytes.slice().buffer).catch(() => null);
    return m && m.every === 7 * DAY && m.rows === COST_ROWS.rows && m.low === COST_ROWS.low && m.per === COST_ROWS.per ? { from: m.from, weeks: weeksOf(m) } : null;
  },
  write: c => writeCost(c.from, c.weeks, deflate), end: c => c.from + (c.weeks.length - 1) * 7 * DAY + DAY,
  fault(next, held) {
    if (next.from !== held.from) return 'another beginning';
    for (const [i, w] of held.weeks.entries()) {
      const n = next.weeks[i]; if (!n || n.close !== w.close || n.free.all !== w.free.all || n.free.old !== w.free.old || !alike(n.all, w.all) || !alike(n.old, w.old)) return changed(held.from + i * 7 * DAY);
    }
    return null;
  },
};
/** left.bin as it is added to: its dates, months' ends all but perhaps the newest, which stands in for its month's end until that has come. */
export interface Left { readonly from: number; readonly dates: readonly LeftDate[] }
export const leftFile: Kind<Left> = {
  async read(bytes) { const t = await readLeft(bytes.slice().buffer).catch(() => null); return t && t.from === GENESIS ? { from: t.from, dates: datesOf(t) } : null; },
  write: l => writeLeft(l.from, l.dates, deflate), end: l => l.dates.at(-1)!.day + DAY,
  fault(next, held) {
    const by = new Map(next.dates.map(d => [d.day, d]));
    for (const d of held.dates) if (isMonthEnd(d.day)) { const n = by.get(d.day); if (!n || n.supply !== d.supply || !alike(n.left, d.left)) return changed(d.day); }
    return null;
  },
};
const alike = (a: Uint16Array, b: Uint16Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Which of two copies to go on from. The site's, where it reaches further than the repository's and tells the same history: it has the days of every run
 * since. Else the repository's: only a hand changes an older day (--full), and what it changed is what is to be published.
 */
export function better<T>(kind: Kind<T>, site: T | null, own: T | null, today: number): 'site' | 'own' | null {
  if (!site || kind.end(site) > today) return own ? 'own' : null;
  if (!own) return 'site';
  return kind.end(site) > kind.end(own) && kind.fault(site, own) === null ? 'site' : 'own';
}

/** The series in as few questions as Bitview takes: up to 32 in one, and 320,000 bytes of values, which it counts as 16 for each. Those that lack most go together. */
export function questions<T extends { readonly start: number }>(files: readonly T[], today: number): T[][] {
  const out: T[][] = [];
  for (const f of [...files].sort((a, b) => a.start - b.start)) {
    const g = out.at(-1), days = g ? place(today, g[0]!.start) + 1 : 0;
    if (g && g.length < 32 && (g.length + 1) * days <= 20_000) g.push(f); else out.push([f]);
  }
  return out;
}

/** The same number but for its last digit, which another order of adding up can turn. */
const near = (a: number, b: number): boolean => Object.is(a, b) || Math.abs(a - b) <= 1.01e-4 * Math.abs(b);
/** A series with the days of a newer answer that were over when `end` began. What it holds stays; its newest days are the answer's. */
export function laidChain(held: ChainSeries, answer: ChainSeries, end: number): ChainSeries {
  const at = place(answer.from, held.from), n = place(end, held.from), firm = Math.max(0, held.data.length - SOFT), said = (i: number): number => chainNumber(answer.data[i - at]);
  for (let i = Math.max(0, at); i < firm; i++) if (!near(said(i), held.data[i]!)) throw new Error(`its source says ${said(i)} for ${isoDay(held.from + i * DAY)}, the file ${held.data[i]}`);
  const data = new Float64Array(n); data.set(held.data.subarray(0, firm));
  for (let i = firm; i < n; i++) { data[i] = said(i); if (Number.isNaN(data[i])) throw new Error(`no number for ${isoDay(held.from + i * DAY)}`); }
  return { id: held.id, from: held.from, data };
}
/** A series from its whole answer: it begins on the first day that has a number and not 0. */
export function wholeChain(answer: ChainSeries, end: number): ChainSeries {
  const days = answer.data.subarray(0, place(end, answer.from)), first = days.findIndex(v => Number.isFinite(v) && v !== 0);
  if (answer.from !== GENESIS || first < 0 || !Number.isFinite(days.at(-1))) throw new Error('no whole history in the answer');
  return { id: answer.id, from: answer.from + first * DAY, data: Float64Array.from(days.subarray(first), v => chainNumber(v)) };
}

/** A day's candle: its start, open, high, low, close and the dollars traded, whole ones once it is in a file. */
export type Row = readonly [day: number, open: number, high: number, low: number, close: number, dollars: number];
const whole = ([day, open, high, low, close, dollars]: Row): Row => [day, open, high, low, close, Math.round(dollars)];
type Cut = PriceFile['cut'] extends ReadonlyMap<number, infer C> ? C : never;
/**
 * One thin print can stand many times away from everything around it (LINK at $0.0001 on 2020-03-12). A wick 2.4 times past its own day's body and 1.6
 * times past the days beside it (`a`, `b`) is cut back to the furthest of those, and the file names the day and the print.
 */
function tamed(r: Row, a: Row, b: Row): { row: Row; cut: Cut | null } {
  const top = Math.max(r[1], r[4]), low = Math.min(r[1], r[4]), high = Math.max(top, a[2], b[2]), deep = Math.min(low, a[3], b[3]);
  const over = r[2] > 2.4 * top && r[2] > 1.6 * high, under = r[3] * 2.4 < low && r[3] * 1.6 < deep;
  if (!over && !under) return { row: r, cut: null };
  return { row: [r[0], r[1], over ? high : r[2], under ? deep : r[3], r[4], r[5]], cut: under ? { side: 'low', p: r[3] } : { side: 'high', p: r[2] } };
}
const rowsOf = (d: Days): Row[] => Array.from({ length: d.n }, (_, i) => [d.from + i * DAY, d.o[i]!, d.h[i]!, d.l[i]!, d.c[i]!, d.v[i]!]);
/** Days one after another as a file: in the smallest step any of them needs, at least `decimals` places. */
function priced(coin: string, parts: readonly Part[], rows: readonly Row[], cut: PriceFile['cut'], decimals = 0): PriceFile {
  for (const r of rows) for (const p of [r[1], r[2], r[3], r[4]]) while (decimals < 8 && Math.abs(p * 10 ** decimals - Math.round(p * 10 ** decimals)) > 1e-4) decimals++;
  const column = (k: number): Float64Array => Float64Array.from(rows, r => r[k]!);
  return { coin, parts, decimals, cut, days: { from: rows[0]![0], n: rows.length, o: column(1), h: column(2), l: column(3), c: column(4), v: column(5) } };
}
/** A coin's file with the days of a newer answer that were over when `end` began, as laidChain lays them. */
export function laidPrices(held: PriceFile, answer: readonly Row[], end: number): PriceFile {
  const { from, n } = held.days, firm = Math.max(0, n - SOFT), rows = rowsOf(held.days).slice(0, firm), cut = new Map([...held.cut].filter(([i]) => i < firm));
  const lacks = (): Error => new Error(`no candle for ${isoDay(from + rows.length * DAY)}`);
  for (const [k, r] of answer.entries()) {
    const i = place(r[0], from); if (r[0] >= end) break; if (i < 0) continue; if (i > rows.length) throw lacks();
    const was = rows[i], before = rows[i - 1] ?? answer[k + 1] ?? r, t = tamed(whole(r), before, answer[k + 1] ?? before);
    if (!was) { rows.push(t.row); if (t.cut) cut.set(i, t.cut); }
    else if (t.row.some((v, j) => (j === 5 ? Number(v.toPrecision(3)) : v) !== was[j])) throw new Error(`its source says ${t.row.slice(1).join(' ')} for ${isoDay(r[0])}, the file ${was.slice(1).join(' ')}`);
  }
  if (from + rows.length * DAY < end) throw lacks();
  return priced(held.coin, held.parts, rows, cut, held.decimals);
}
/** A coin's file from its sources, the oldest first, each until the next begins. A day nobody traded is the close before it standing still, so that a day's place is its date. */
export function joinedPrices(coin: string, sources: readonly { readonly name: string; readonly rows: readonly Row[] }[], end: number): PriceFile {
  const rows: Row[] = [], parts: Part[] = [], cut = new Map<number, Cut>();
  sources.forEach(({ name, rows: all }, i) => {
    const until = Math.min(end, sources[i + 1]?.rows[0]?.[0] ?? end), own = all.filter(r => r[0] < until);
    if (own.length) parts.push({ name, from: own[0]![0] });
    for (const r of own) { for (let p = rows.at(-1); p && r[0] - p[0] > DAY; p = rows.at(-1)) rows.push([p[0] + DAY, p[4], p[4], p[4], p[4], 0]); rows.push(whole(r)); }
  });
  if (!rows.length) throw new Error('no candles in the answers');
  for (const [i, r] of rows.entries()) { const a = rows[i - 1] ?? rows[i + 1] ?? r, t = tamed(r, a, rows[i + 1] ?? a); rows[i] = t.row; if (t.cut) cut.set(i, t.cut); }
  return priced(coin, parts, rows, cut);
}
/** Candles against Bitcoin in dollars: the open and the close by Bitcoin's own of that day, the wicks by the middle of the two. Days `btc` has none of are left out. */
export function inDollars(pair: readonly Row[], btc: readonly Row[]): Row[] {
  const by = new Map(btc.map(r => [r[0], r])), five = (v: number): number => Number(v.toPrecision(5));
  return pair.flatMap(([day, o, h, l, c, v]): Row[] => {
    const b = by.get(day); if (!b) return [];
    const mid = (b[1] + b[4]) / 2, open = five(o * b[1]), close = five(c * b[4]);
    return [[day, open, Math.max(open, close, five(h * mid)), Math.min(open, close, five(l * mid)), close, v * mid]];
  });
}

/** The cost map's rows, to lay an answer on. */
const GRID = new CostMap(FIRST_SUNDAY, 7 * DAY, 0, COST_ROWS.rows, COST_ROWS.low, COST_ROWS.per, new Float64Array(0), { all: new Uint16Array(0), old: new Uint16Array(0) }, new Float64Array(0));
/** One Sunday of the cost map from Bitview's two profiles of that day: of all coins, and of those still for five months, which are among them. */
export function weekOn(day: number, all: unknown, old: unknown): CostWeek {
  const read = (raw: unknown, cohort: string): { rows: Float64Array; close: number; free: number } => {
    const got = readProfile(raw, GRID), j = raw as { date?: unknown; cohort?: unknown; supply?: unknown } | null;
    if (!got || j?.date !== isoDay(day) || j.cohort !== cohort) throw new Error(`no profile of ${isoDay(day)} in the answer`);
    if (!(Math.abs(got.rows.reduce((a, b) => a + b, got.free) - Number(j.supply)) < 1) || !(got.close > 0)) throw new Error(`the profile of ${isoDay(day)} does not add up`);
    return got;
  };
  const a = read(all, 'all'), o = read(old, 'lth');
  if (o.free > a.free + 0.01 || o.rows.some((v, r) => v > a.rows[r]! + 0.01)) throw new Error(`the profile of ${isoDay(day)} has more old coins than coins`);
  return { all: Uint16Array.from(a.rows, v => stepOf(v)), old: Uint16Array.from(o.rows, v => stepOf(v)), free: { all: Math.round(a.free), old: Math.round(o.free) }, close: a.close };
}

/** What was left of every day's coins at the end of `day`, from Bitview's answer by the block they last moved in. `first`: the first block of every day since GENESIS. */
export function dateOn(day: number, raw: unknown, first: readonly number[]): LeftDate {
  const j = raw as { date?: unknown; supply?: unknown; origins?: { supply?: unknown } } | null, coins = j?.origins?.supply, days = place(day, GENESIS) + 1;
  if (j?.date !== isoDay(day) || typeof j.supply !== 'number' || !Array.isArray(coins)) throw new Error(`no coins by block for ${isoDay(day)} in the answer`);
  if (coins.length !== first[days]) throw new Error(`${coins.length} blocks at the end of ${isoDay(day)}, and the next day begins at block ${first[days]}`);
  const left = new Float64Array(days);
  for (let h = 0, d = 0; h < coins.length; h++) { while (d + 1 < days && h >= first[d + 1]!) d++; left[d]! += Number(coins[h]); }
  if (!(Math.abs(left.reduce((a, b) => a + b, 0) - j.supply) < 1)) throw new Error(`the coins at the end of ${isoDay(day)} do not add up`);
  return { day, supply: Math.round(j.supply), left: Uint16Array.from(left, v => stepOf(Math.round(v * 100) / 100)) };
}
/** The table with a later date. A newest date that was no month's end gives way to it, and no day may have more left than before. */
export function laidLeft(held: Left, date: LeftDate): Left {
  const last = held.dates.at(-1)!; if (date.day <= last.day) throw new Error(`it has ${isoDay(date.day)} already`);
  const grew = last.left.findIndex((v, d) => date.left[d]! > v); if (grew >= 0) throw new Error(`more is left of ${isoDay(held.from + grew * DAY)} at the end of ${isoDay(date.day)} than before`);
  return { from: held.from, dates: [...held.dates.filter(d => isMonthEnd(d.day)), date] };
}

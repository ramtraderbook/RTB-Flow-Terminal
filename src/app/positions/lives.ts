/**
 * Positions followed until they close (Karl, 2026-12-13), as the levels service serves them (hlm-levels `lives.rs`), checked at the boundary. A
 * day's dots say where a position stood when its day ended; a life says where it was first seen, every time adding moved its average entry, and
 * when and where it closed. A page whose service has no such files draws the dots as before.
 *
 * - `positions-lives/<D>.json`: the positions opened on UTC day D, those still open at its end and the larger ones already closed by then.
 *   `positions-lives-today.json`: the day under way. Both `{v, coin, day, asOf, floor, group, row, rows}`.
 * - `positions-lives-since.json`: `{…, asOf, from, days: {D: rows}, held: {n, tenths}}`, what changed in the older days since their files were
 *   written: each row whole, put over the day's by its `id`, and only over a day file whose `asOf` is `from` or later. `held`: how long the
 *   positions opened one to two weeks ago stayed open, in tenths (minutes; null: still open).
 *
 * Nothing in a row names its wallet or tells its leverage or liquidation price. Since 2026-12-17 its last field, `accountSize`, is which of the eight groups by
 * account size its trader was in when it was first seen, as a dot's is (format.ts, with what that gives away).
 */
import { BANDS, DAY_MS, DOT_GROUP, NOT_TOLD, accountFrom, accountsTold, dayStartOf, type Life, type LifeStep, type PositionsDots } from './format.ts';

const FORMAT = 1;
const MIN = 60_000;
/** The rows a file is read for at most (a day measured 5,500 to 17,000). */
export const MAX_LIVES = 250_000;
/** The steps a position is read for at most (the service keeps twelve). */
const MAX_STEPS = 64;
/** A minute from 2024 to the end of 9999. */
const MINUTE_FLOOR = 1_704_067_200_000 / MIN, MINUTE_CEILING = 253_402_300_740_000 / MIN;

/** A day's rows as columns, in the file's order. `gone` 0: still open. `account`: as a dot's (`PositionsDots`), missing where the file tells it of none. */
export interface LifeRows {
  n: number; id: Float64Array; t: Float64Array; first: Float32Array; entry: Float32Array; side: Int8Array; group: Uint8Array; band: Int8Array; account?: Int8Array;
  coins0: Float32Array; coins: Float32Array; most: Float32Array; last: Float64Array; gone: Float64Array; endPrice: Float32Array;
  /** Row `i`'s steps are those from `at[i]` to `at[i + 1]`. */
  at: Uint32Array; stepT: Float64Array; stepEntry: Float32Array; stepCoins: Float32Array;
}
export interface LifeDay { day: string; dayStart: number; asOf: number; rows: LifeRows }
export interface LifeSince { asOf: number; from: number; days: ReadonlyMap<string, LifeRows>; held: readonly (number | null)[] | null }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const minute = (v: unknown): v is number => finite(v) && Number.isInteger(v) && v >= MINUTE_FLOOR && v <= MINUTE_CEILING;
const moment = (v: unknown): v is number => finite(v) && minute(Math.floor(v / MIN));

const FIELDS = ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'] as const;
/** What a row's group is called in the file, as the dots' codes (`DOT_GROUP`); an unknown name is none (its rows are left out). */
const codesOf = (names: unknown): number[] => Array.isArray(names) ? names.map(n => typeof n === 'string' && Object.hasOwn(DOT_GROUP, n) ? DOT_GROUP[n as keyof typeof DOT_GROUP] : 0) : [];

/** Whether a position of a day's file is still open there. */
export function anyOpen({ rows }: LifeDay): boolean { for (let i = 0; i < rows.n; i++) if (!(rows.gone[i]! > 0)) return true; return false; }
/** `rows` as columns, those of `dayStart`'s UTC day alone; a row that is not one is left out. */
function rowsOf(rows: readonly unknown[], { at, codes, sized }: Pick<Head, 'at' | 'codes' | 'sized'>, dayStart: number): LifeRows {
  const n = rows.length, account = new Int8Array(n).fill(NOT_TOLD), f64 = (): Float64Array => new Float64Array(n), f32 = (): Float32Array => new Float32Array(n);
  const out: LifeRows = {
    n: 0, id: f64(), t: f64(), first: f32(), entry: f32(), side: new Int8Array(n), group: new Uint8Array(n), band: new Int8Array(n), coins0: f32(), coins: f32(), most: f32(), last: f64(), gone: f64(), endPrice: f32(),
    at: new Uint32Array(n + 1), stepT: new Float64Array(0), stepEntry: new Float32Array(0), stepCoins: new Float32Array(0),
  };
  const steps: number[] = [], first = dayStart / MIN, end = (dayStart + DAY_MS) / MIN;
  let k = 0;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [id, open, price, long, group, band, coins0, coins, most, entry, stepped, last, gone, endPrice] = at.map(i => (row as unknown[])[i]);
    if (!finite(id) || !minute(open) || open < first || open >= end || !finite(price) || price <= 0 || (long !== 0 && long !== 1) || !finite(entry) || entry <= 0) continue;
    if (!finite(coins0) || coins0 <= 0 || !finite(coins) || coins < 0 || !finite(most) || most <= 0 || !Array.isArray(stepped) || stepped.length > MAX_STEPS) continue;
    const code = finite(group) ? codes[group] ?? 0 : 0;
    if (!code) continue;
    // Closed: between two checks, at a price. Anything else there and the row is none, never an open position.
    const closed = gone !== null && gone !== undefined;
    if (closed && (!minute(gone) || !minute(last) || last > gone || gone < open || !finite(endPrice) || endPrice <= 0)) continue;
    const from = steps.length;
    let whole = true, before = open;
    for (const s of stepped) {
      const [t, e, c] = Array.isArray(s) ? s as unknown[] : [];
      if (!minute(t) || t < before || !finite(e) || e <= 0 || !finite(c) || c <= 0) { whole = false; break; }
      steps.push(t * MIN, e, c); before = t;
    }
    if (!whole || closed && (gone as number) < before) { steps.length = from; continue; }
    out.id[k] = id; out.t[k] = open * MIN; out.first[k] = price; out.entry[k] = entry; out.side[k] = long === 1 ? 1 : -1; out.group[k] = code;
    out.band[k] = finite(band) && Number.isInteger(band) && band >= 0 && band < BANDS && code === (band < BANDS / 2 ? DOT_GROUP.profitable : DOT_GROUP.losing) ? band : -1;
    if (sized >= 0) account[k] = accountFrom((row as unknown[])[sized]);
    out.coins0[k] = coins0; out.coins[k] = coins; out.most[k] = Math.max(most, coins, coins0);
    if (closed) { out.last[k] = Math.max(last as number, before) * MIN; out.gone[k] = gone * MIN; out.endPrice[k] = endPrice as number; }
    out.at[++k] = steps.length / 3;
  }
  out.n = k;
  Object.assign(out, accountsTold(account));
  out.stepT = Float64Array.from({ length: steps.length / 3 }, (_, i) => steps[i * 3]!);
  out.stepEntry = Float32Array.from({ length: steps.length / 3 }, (_, i) => steps[i * 3 + 1]!);
  out.stepCoins = Float32Array.from({ length: steps.length / 3 }, (_, i) => steps[i * 3 + 2]!);
  return out;
}

/** `sized`: the place of the account size in a row, -1 in a file of before it. */
interface Head { at: number[]; sized: number; codes: number[]; asOf: number; body: Record<string, unknown> }
function head(body: unknown): Head | null {
  if (!isObject(body) || body.v !== FORMAT || typeof body.coin !== 'string' || !Array.isArray(body.row) || !moment(body.asOf)) return null;
  const names = body.row as unknown[], at = FIELDS.map(f => names.indexOf(f));
  return at.some(i => i < 0) ? null : { at, sized: names.indexOf('accountSize'), codes: codesOf(body.group), asOf: body.asOf, body };
}

/** A day's file (a past day's or today's), or null for anything that is not one. */
export function parseLives(body: unknown): LifeDay | null {
  const h = head(body), dayStart = h && dayStartOf(h.body.day);
  if (!h || dayStart === null || !Array.isArray(h.body.rows) || h.body.rows.length > MAX_LIVES) return null;
  return { day: h.body.day as string, dayStart, asOf: h.asOf, rows: rowsOf(h.body.rows, h, dayStart) };
}

/**
 * The rows of a trader card's answer (`positions-trader/…`, trader/answer.ts): `{v, row, group, days: {D: rows}}`, each day's rows read as a day's
 * file's are; null for anything that is not one. The answer names no moment of its own: its rows are as the days' files hold them.
 */
const MAX_DAYS = 550;
export function parseDays(body: unknown): Map<string, LifeRows> | null {
  if (!isObject(body) || body.v !== FORMAT || !Array.isArray(body.row) || !isObject(body.days)) return null;
  const names = body.row as unknown[], at = FIELDS.map(f => names.indexOf(f));
  if (at.some(i => i < 0)) return null;
  const h = { at, sized: names.indexOf('accountSize'), codes: codesOf(body.group) }, days = new Map<string, LifeRows>();
  let total = 0;
  const entries = Object.entries(body.days);
  // No more days than a year and a half: an answer that names more is not one (each would be a map entry, rows or none).
  if (entries.length > MAX_DAYS) return null;
  for (const [day, rows] of entries) {
    const dayStart = dayStartOf(day);
    if (dayStart === null || !Array.isArray(rows) || (total += rows.length) > MAX_LIVES) return null;
    days.set(day, rowsOf(rows, h, dayStart));
  }
  return days;
}

/** Where the position `id` is in `rows` (-1: not there), by an index made once a file (a file is never changed in place): the trader card looks up thousands. */
const rowIndex = new WeakMap<LifeRows, Map<number, number>>();
export function rowOf(rows: LifeRows, id: number): number {
  let ix = rowIndex.get(rows);
  if (!ix) { ix = new Map(); for (let i = 0; i < rows.n; i++) if (!ix.has(rows.id[i]!)) ix.set(rows.id[i]!, i); rowIndex.set(rows, ix); }
  return ix.get(id) ?? -1;
}

/** The changes since the days' files were written, or null for anything that is not them. */
export function parseSince(body: unknown): LifeSince | null {
  const h = head(body);
  if (!h || !moment(h.body.from) || !isObject(h.body.days)) return null;
  const days = new Map<string, LifeRows>();
  let total = 0;
  for (const [day, rows] of Object.entries(h.body.days)) {
    const dayStart = dayStartOf(day);
    if (dayStart === null || !Array.isArray(rows) || (total += rows.length) > MAX_LIVES) return null;
    days.set(day, rowsOf(rows, h, dayStart));
  }
  const held = isObject(h.body.held) && Array.isArray(h.body.held.tenths) ? h.body.held.tenths as unknown[] : null;
  const tenths = held?.length === 9 && held.every((m, i) => m === null ? held.slice(i).every(x => x === null) : finite(m) && m >= 0 && (i === 0 || m >= (held[i - 1] as number))) ? held as (number | null)[] : null;
  return { asOf: h.asOf, from: h.body.from, days, held: tenths };
}

/** How many in ten positions stayed open for less than `ms`, by `held` (the tenths in minutes); 0 where it is not told. */
export function longerThan(held: readonly (number | null)[] | null, ms: number): number {
  let n = 0;
  for (const m of held ?? []) { if (m === null || ms <= m * MIN) break; n++; }
  return n;
}

/** Row `i` of `rows` as a position, known to `asOf`. */
export function lifeOf(rows: LifeRows, i: number, asOf: number): Life {
  const steps: LifeStep[] = [];
  for (let s = rows.at[i]!; s < rows.at[i + 1]!; s++) steps.push({ t: rows.stepT[s]!, entry: rows.stepEntry[s]!, coins: rows.stepCoins[s]! });
  return {
    t: rows.t[i]!, first: rows.first[i]!, entry: rows.entry[i]!, side: rows.side[i]! > 0 ? 1 : -1, coins0: rows.coins0[i]!, coins: rows.coins[i]!, most: rows.most[i]!, steps,
    end: rows.gone[i]! > 0 ? { from: rows.last[i]!, to: rows.gone[i]!, price: rows.endPrice[i]! } : null, exact: false, asOf,
  };
}

/** What a position is worth as its circle and its box show it: at its average entry, what it holds, or once closed the most it held. */
export const lifeWorth = (life: Life): number => (life.end ? life.most : life.coins) * life.entry;
const worth = (r: LifeRows, i: number): number => (r.gone[i]! > 0 ? r.most[i]! : r.coins[i]!) * r.entry[i]!;

/** Which of row `i`'s steps it stood at by `at`, -1 when none yet; null when none came after: then it is as the row says it is now (a move too small for a step, or coins taken off, are in no step). */
function stepAt(r: LifeRows, i: number, at: number): number | null {
  const from = r.at[i]!;
  let s = r.at[i + 1]! - 1;
  if (s < from || r.stepT[s]! <= at) return null;
  while (s >= from && r.stepT[s]! > at) s--;
  return s < from ? -1 : s;
}

/** How far a dot and its life can stand apart: their average entries (a share of the price), and what they were worth at the count (a share of it, and dollars: the file rounds coins to four figures). */
const ENTRY_APART = 5e-4, SIZE_APART = 1e-3, SIZE_APART_USD = 2;
/** The dots the count's price is read from: smaller ones are rounded too coarsely. */
const PRICED_USD = 500;

/** A day as its circles are drawn and as it is counted; `circle`: the circle (its place in `drawn`) of each counted dot, -1 where it has none. */
export interface LivedDay { drawn: PositionsDots; counted: PositionsDots; circle: Int32Array }
/**
 * A day's dots (`dots`, as its own file counted them) with its file of lives (`file`) and what changed since put over it (`since`, where it goes for
 * that file).
 *
 * `drawn`: a circle per position, at the moment and price it was first seen, the closed ones marked `gone`; those closed before the day's count are
 * among them. A dot opened after the lives end (an older file, or a service that stopped) stands as it did, so none is lost for want of its life.
 * `counted`: the day's dots as they were, each with the place its circle stands at, for all that adds them up.
 *
 * Which life is which dot: a dot has no number, so those of one minute, side and group are told apart by what they were at the count: their average
 * entry, and their size (their coins at the price of the count): first those that agree in both, to the dollar and then nearly, then by their entries alone, again to the dollar and then nearly, then the
 * rest in the order of their prices. One check finds dozens of one minute a few dollars apart: by the entries alone a large one was taken for a
 * tiny one beside it. A past day's file is written again once a day: what a step has changed since is known, what was only taken off is not, and goes by its entry.
 */
export function livedDay(dots: PositionsDots, file: LifeDay, since: LifeSince | null): LivedDay {
  const over = since && file.asOf >= since.from ? since : null, changed = over?.days.get(file.day) ?? null, asOf = Math.max(file.asOf, over?.asOf ?? 0);
  const byId = new Map<number, number>();
  if (changed) for (let i = 0; i < changed.n; i++) byId.set(changed.id[i]!, i);
  // `own`: its place in the day's own file, the nearest to the count (what changed since tells of a later moment); -1: not in it.
  const from: { rows: LifeRows; i: number; own: number }[] = [];
  for (let i = 0; i < file.rows.n; i++) { const id = file.rows.id[i]!, k = byId.get(id); if (k === undefined) from.push({ rows: file.rows, i, own: i }); else { from.push({ rows: changed!, i: k, own: i }); byId.delete(id); } }
  for (const i of byId.values()) from.push({ rows: changed!, i, own: -1 });
  from.sort((a, b) => a.rows.t[a.i]! - b.rows.t[b.i]!);
  const late: number[] = [];
  for (let i = 0; i < dots.n; i++) if (dots.t[i]! > asOf) late.push(i);
  const m = from.length, n = m + late.length;
  const out: PositionsDots & Required<Pick<PositionsDots, 'gone' | 'account' | 'dayUsd' | 'lifeId'>> = {
    ...dots, n, t: new Float64Array(n), price: new Float64Array(n), usd: new Float64Array(n), side: new Int8Array(n), group: new Uint8Array(n), band: new Int8Array(n).fill(-1),
    gone: new Uint8Array(n), account: new Int8Array(n).fill(NOT_TOLD), dayUsd: new Float64Array(n).fill(NaN), lifeId: new Float64Array(n), checked: asOf, life: k => { const own = from[k]; return own ? lifeOf(own.rows, own.i, asOf) : null; },
  };
  const place = Float64Array.from(dots.price), circle = new Int32Array(dots.n).fill(-1), counted = dots.anchor.asOf, keyOf = (t: number, side: number, group: number): number => (t / MIN) * 16 + (side > 0 ? 8 : 0) + group;
  // The dots and the lives open at the day's count, by minute, side and group. One told gone at that very check was not among them (46 recorded days: as many of one as of the other).
  const open = new Map<number, { dots: number[]; lives: number[] }>();
  for (let i = 0; i < dots.n; i++) { const key = keyOf(dots.t[i]!, dots.side[i]!, dots.group[i]!), at = open.get(key); if (at) at.dots.push(i); else open.set(key, { dots: [i], lives: [] }); }
  // Of each life, at the count and by the day's own file where it is in it: its average entry and its coins.
  const entries = new Float64Array(m), helds = new Float64Array(m);
  from.forEach(({ rows: r, i, own }, k) => {
    out.lifeId[k] = r.id[i]!; out.t[k] = r.t[i]!; out.price[k] = r.first[i]!; out.usd[k] = worth(r, i); out.side[k] = r.side[i]!; out.group[k] = r.group[i]!; out.band[k] = r.band[i]!; out.gone[k] = r.gone[i]! > 0 ? 1 : 0;
    // A size told once is not lost to a change that does not tell it.
    const size = r.account?.[i] ?? NOT_TOLD; out.account[k] = size === NOT_TOLD && own >= 0 ? file.rows.account?.[own] ?? NOT_TOLD : size;
    const f = own < 0 ? r : file.rows, j = own < 0 ? i : own, step = stepAt(f, j, counted);
    entries[k] = step === null ? f.entry[j]! : step < 0 ? f.first[j]! : f.stepEntry[step]!; helds[k] = step === null ? f.coins[j]! : step < 0 ? f.coins0[j]! : f.stepCoins[step]!;
    if (!(r.gone[i]! > 0) || r.gone[i]! > counted) open.get(keyOf(r.t[i]!, r.side[i]!, r.group[i]!))?.lives.push(k);
  });
  const pair = (d: number, k: number): void => { if (out.account[k] === NOT_TOLD) out.account[k] = dots.account?.[d] ?? NOT_TOLD; out.dayUsd[k] = dots.usd[d]!; place[d] = out.price[k]!; circle[d] = k; };
  // The price all dots were valued at: the middle of what those say whose entry is one dot's and one life's alone. (The sums of whole minutes say it too
  // low or too high as soon as a few large ones were cut or added to since: by 1 % a day later.)
  const told: number[] = [];
  for (const { dots: ds, lives: ls } of open.values()) {
    const alone = new Map<number, { d: number; k: number }>(), SEVERAL = -2;
    for (const d of ds) { const entry = Math.fround(dots.price[d]!), at = alone.get(entry); if (at) at.d = SEVERAL; else alone.set(entry, { d, k: -1 }); }
    for (const k of ls) { const at = alone.get(entries[k]!); if (at) at.k = at.k === -1 ? k : SEVERAL; }
    for (const { d, k } of alone.values()) if (d >= 0 && k >= 0 && dots.usd[d]! >= PRICED_USD && helds[k]! > 0) told.push(dots.usd[d]! / helds[k]!);
  }
  const price = told.length ? told.sort((a, b) => a - b)[told.length >> 1]! : 0;
  /** Which of `free` is nearest to dot `d`, no further than `reach` (a share of the price), the closer in size of two as near; `sized`: of those alone that held what it was worth. -1: none. */
  const nearest = (d: number, free: readonly number[], sized: boolean, reach: number): number => {
    const at = Math.fround(dots.price[d]!), usd = dots.usd[d]!, most = reach * at, close = sized ? SIZE_APART * usd + SIZE_APART_USD : Infinity;
    let best = -1, off = most, by = Infinity;
    for (let f = 0; f < free.length; f++) {
      const k = free[f]!, apart = Math.abs(entries[k]! - at);
      if (apart > off) continue;
      const size = Math.abs(helds[k]! * price - usd);
      if (size <= close && (apart < off || size < by)) { best = f; off = apart; by = size; }
    }
    return best;
  };
  for (const { dots: ds, lives: ls } of open.values()) {
    const free = [...ls];
    let left = ds;
    // Those of the very same entry first: a dot whose own circle has changed since would take one beside it that is another's to the dollar.
    for (const sized of price > 0 ? [true, false] : [false]) for (const reach of [0, ENTRY_APART]) left = left.filter(d => { const f = nearest(d, free, sized, reach); if (f >= 0) { pair(d, free[f]!); free.splice(f, 1); } return f < 0; });
    if (!left.length || !free.length) continue;
    const rest = free.sort((a, b) => entries[a]! - entries[b]!);
    left.sort((a, b) => dots.price[a]! - dots.price[b]!);
    // As many as both have, the nearest stretch of the longer list: what is left over is one end or the other.
    const some = Math.min(left.length, rest.length), skip = (list: readonly number[], of: (i: number) => number, to: number): number => { let at = 0; while (list.length - at > some && Math.abs(of(list[at]!) - to) > Math.abs(of(list[at + some]!) - to)) at++; return at; };
    const l0 = skip(left, d => dots.price[d]!, entries[rest[0]!]!), r0 = skip(rest, k => entries[k]!, dots.price[left[0]!]!);
    for (let j = 0; j < some; j++) pair(left[l0 + j]!, rest[r0 + j]!);
  }
  late.forEach((i, j) => { const k = m + j; circle[i] = k; out.t[k] = dots.t[i]!; out.price[k] = dots.price[i]!; out.usd[k] = out.dayUsd[k] = dots.usd[i]!; out.side[k] = dots.side[i]!; out.group[k] = dots.group[i]!; out.band[k] = dots.band[i]!; out.account[k] = dots.account?.[i] ?? NOT_TOLD; });
  const { account, ...rest } = out, drawn: PositionsDots = { ...rest, ...accountsTold(account) };
  return { drawn, counted: { ...dots, place }, circle };
}

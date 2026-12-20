/**
 * Hyperliquid's large market orders told apart within seconds (Karl, 2026-12-13: a bubble "gets its label on the spot"), as the levels service
 * serves them (hlm-levels `live_orders.rs`), checked at the boundary: what each order did to its trader's position (opened, added to, reduced,
 * closed or turned it round), which of the eight groups by all-time profit the trader is in, and the positions those orders opened, followed from
 * fill to fill until they close.
 *
 * - `positions-live.json`: the last half hour, read every ten seconds while the view reaches the present. `positions-live/<D>.json`: a UTC day's, written
 *   every few minutes, for the view's older part. `{v, coin, at, since, floor, holes, order, orders, position, positions}`, the fields read by name.
 * - An order is a bubble of the map by the moment of its first fill and its side, as both put an order's fills together (`labelOf`); of several at one
 *   moment, the one worth the same at the same price, and none where two that differ are. One of several traders in one transaction says how many, and no more. A bubble without an order (smaller than `floor`, a hole in the trades) keeps its box as it was.
 * - A position stands on the chart at once as a circle of its own (`dots`), at its own moment and price. When HyperTracker's next check finds it too, its circle
 *   there gives way to this one (`seenTwice`: the service says which is which), so a position is one circle that never moves. Where the checks know of a later
 *   moment (it is no longer followed here, or these files stopped), how it went on since is theirs to tell (`carriedOn`).
 *
 * Since 2026-12-20 a file carries its positions' public wallet addresses (`wallets` table and per-position `wallet` index, lowercase `0x` + 40 hex) so every live circle can open a trader card; nothing here tells leverage or liquidation price. Since 2026-12-17 a position says which of the eight groups by account size its trader was in
 * when it was first seen (`accountSize`, null until a check tells it), as a dot does (format.ts, with what that gives away); an order does not say it.
 */
import { BANDS, DAY_MS, DOT_GROUP, NOT_TOLD, accountFrom, accountsTold, dayStartOf, dayText, lowerTime, type Life, type LifeStep, type PositionsDots } from './format.ts';
import { lifeWorth } from './lives.ts';
import { LIVES_DAYS, type LivesReads } from './lives-source.ts';
import { FAILED_WAIT_MS, MISSING_WAIT_MS } from './source.ts';

const FORMAT = 1;
/** What an order did to its trader's position, by the file's number. */
export const DID = ['opened', 'added', 'reduced', 'closed', 'turned', 'several'] as const;
export type Did = (typeof DID)[number];
/**
 * `long`: the side of the position it opened, changed or closed (the new one where it turned). `band`: the trader's group (0 to 7), -1 for none. `position`: the id of that position
 * where it is followed, else 0. `several`: one transaction of more than one trader (`traders`), so it concerns no one position and nothing else is said of it.
 */
export interface LiveOrder { t: number; side: 1 | -1; usd: number; price: number; did: Did; long: boolean; band: number; position: number; traders: number }
/**
 * A position an order opened, as a file of the moment `at` told it. `until`: when it was no longer followed (0: it still is); `end`: between which moments it closed, and where (null: it was found closed, by a look at its trader and not by a trade). `life`: its row's `id` in the checks'
 * files (lives.ts) once one of HyperTracker's checks has seen it, 0 before that; null where the service does not say. `address`: its trader's lowercase `0x` wallet address, or null where the file did not record it. `account`: which of the eight by account size its
 * trader is in, as a dot's (`PositionsDots`); missing where that is not known.
 */
export interface LivePosition { id: number; at: number; life: number | null; address: string | null; t: number; price: number; long: boolean; band: number; account?: number; coins0: number; coins: number; most: number; entry: number; steps: readonly LifeStep[]; until: number; end: { from: number; to: number; price: number | null } | null }
export interface LiveFile { at: number; since: number; floor: number; day: string | null; holes: readonly (readonly [number, number])[]; orders: LiveOrder[]; positions: LivePosition[] }

const MAX_ROWS = 100_000, MAX_STEPS = 64;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const above = (v: unknown): v is number => finite(v) && v > 0;
const time = (v: unknown): v is number => finite(v) && v >= 1_704_067_200_000 && v <= 253_402_300_799_999;
const bandFrom = (v: unknown): number => finite(v) && Number.isInteger(v) && v >= 0 && v < BANDS ? v : -1;

/** A file of live orders, or null for anything that is not one; a row that cannot be read is left out. */
export function parseLiveOrders(body: unknown): LiveFile | null {
  if (!isObject(body) || body.v !== FORMAT || typeof body.coin !== 'string' || !time(body.at) || !time(body.since) || !above(body.floor)) return null;
  if (!Array.isArray(body.order) || !Array.isArray(body.orders) || !Array.isArray(body.position) || !Array.isArray(body.positions) || body.orders.length > MAX_ROWS || body.positions.length > MAX_ROWS) return null;
  const on = (names: readonly unknown[], fields: readonly string[]): number[] | null => { const at = fields.map(f => names.indexOf(f)); return at.some(i => i < 0) ? null : at; };
  const o = on(body.order, ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position']), p = on(body.position, ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice']);
  if (!o || !p) return null;
  const many = body.order.indexOf('traders'), seen = body.position.indexOf('life'), sized = body.position.indexOf('accountSize'), who = body.position.indexOf('wallet');
  const wallets: (string | null)[] = Array.isArray(body.wallets) && body.wallets.length <= MAX_ROWS
    ? (body.wallets as unknown[]).map(w => typeof w === 'string' && ADDRESS.test(w) ? w : null)
    : [];
  const orders: LiveOrder[] = [], positions: LivePosition[] = [];
  for (const row of body.orders as unknown[]) {
    if (!Array.isArray(row)) continue;
    const [t, side, usd, price, did, long, band, position] = o.map(i => (row as unknown[])[i]);
    if (!time(t) || (side !== 1 && side !== -1) || !above(usd) || !above(price) || !finite(did) || !DID[did] || (long !== 0 && long !== 1)) continue;
    const count: unknown = many < 0 ? 1 : row[many], traders = finite(count) ? count : 1;
    if (DID[did] === 'several' && !(traders > 1)) continue;
    orders.push({ t, side, usd, price, did: DID[did]!, long: long === 1, band: bandFrom(band), position: finite(position) ? position : 0, traders: traders > 1 ? Math.floor(traders) : 1 });
  }
  for (const row of body.positions as unknown[]) {
    if (!Array.isArray(row)) continue;
    const [id, t, price, long, band, coins0, coins, most, entry, stepped, until, end, endPrice] = p.map(i => (row as unknown[])[i]);
    if (!above(id) || !time(t) || !above(price) || (long !== 0 && long !== 1) || !above(coins0) || !finite(coins) || coins < 0 || !above(most) || !above(entry) || !Array.isArray(stepped) || stepped.length > MAX_STEPS) continue;
    const steps: LifeStep[] = [];
    for (const s of stepped) { const [at, e, c] = Array.isArray(s) ? s as unknown[] : []; if (time(at) && at >= (steps[steps.length - 1]?.t ?? t) && above(e) && above(c)) steps.push({ t: at, entry: e, coins: c }); }
    const shut = Array.isArray(end) && time(end[0]) && time(end[1]) && end[1] >= end[0] && end[1] >= t && (endPrice === null || above(endPrice)) ? { from: end[0], to: end[1], price: endPrice } : null;
    // Said to have closed, and when cannot be read: no row, never an open position.
    if (end !== null && !shut) continue;
    // Nothing was added to it after it closed, and it was open at its last add. One moment alone, with no price, is when it was looked at, not when it closed.
    const told = steps.length;
    if (shut) while (steps.length && steps[steps.length - 1]!.t > shut.to) steps.pop();
    const last = steps[steps.length - 1], closed = shut && { ...shut, from: Math.max(last?.t ?? t, shut.price === null && shut.from === shut.to ? 0 : shut.from) };
    const life: unknown = seen < 0 ? null : row[seen], account = sized < 0 ? NOT_TOLD : accountFrom(row[sized]);
    const wi: unknown = who < 0 ? null : row[who];
    const address = finite(wi) && Number.isInteger(wi) && wi >= 0 && wi < wallets.length ? wallets[wi]! : null;
    positions.push({ id, at: body.at, life: seen < 0 ? null : finite(life) && life > 0 ? life : 0, address, t, price, long: long === 1, band: bandFrom(band), ...(account === NOT_TOLD ? {} : { account }), coins0, coins, most: Math.max(most, coins, coins0), entry: steps.length < told ? last?.entry ?? price : entry, steps, until: finite(until) ? until : 0, end: closed });
  }
  const holes = Array.isArray(body.holes) ? (body.holes as unknown[]).filter((h): h is [number, number] => Array.isArray(h) && (h[0] === 0 || time(h[0])) && time(h[1])) : []; // from 0: all of before it started
  return { at: body.at, since: body.since, floor: body.floor, day: dayStartOf(body.day) === null ? null : body.day as string, holes, orders, positions };
}

/** A trade as the map has it. */
interface Traded { t: number; side: 'buy' | 'sell'; usd: number; price: number }
/** How far apart what a trade is worth and its price may be told here and there: both add up the same fills. */
const SAME_USD = 1e-3, SAME_PRICE = 2e-4;
/** Two orders that would be told in the same words and lead to the same position. */
const alike = (a: LiveOrder, b: LiveOrder): boolean => a.did === b.did && a.long === b.long && a.band === b.band && a.position === b.position && a.traders === b.traders;
/**
 * Of `orders` at one moment and side, the one worth `usd` at `price`, or null: none is, or two are that did not do the same (a block gives all its
 * trades one time, so two traders' equal orders cannot be told apart: neither bubble then says the other's): `'unsure'`.
 */
export function nearestWorth(orders: readonly LiveOrder[] | undefined, usd: number, price: number): LiveOrder | 'unsure' | null {
  const off = (o: LiveOrder): number => Math.abs(o.usd - usd) / (SAME_USD * usd + 1) + Math.abs(o.price - price) / (SAME_PRICE * price);
  let best: LiveOrder | null = null, least = Infinity, unsure = false;
  for (const o of orders ?? []) {
    if (Math.abs(o.usd - usd) > SAME_USD * usd + 1 || Math.abs(o.price - price) > SAME_PRICE * price) continue;
    const apart = off(o);
    if (best && Math.abs(apart - least) < 0.02) { if (!alike(o, best)) unsure = true; if (apart < least) { best = o; least = apart; } }
    else if (apart < least) { best = o; least = apart; unsure = false; }
  }
  return unsure ? 'unsure' : best;
}

/** A live position as followed, known to the moment `at`; one no longer followed here, to the moment it was. */
export function liveLife(p: LivePosition, at: number): Life {
  return { t: p.t, first: p.price, entry: p.entry, side: p.long ? 1 : -1, coins0: p.coins0, coins: p.coins, most: p.most, steps: p.steps, end: p.end, exact: true, asOf: p.until || at, ...(p.until && !p.end ? { stopped: true as const } : {}) };
}
/**
 * A position read from the trades up to a moment (`known`), and from the checks (`life`) since: where and when it opened, and its steps until then, as the trades told
 * them, how it went on as the checks do. A check tells of an add at its own moment, so one the trades told of already, shortly before they stopped, comes again: it moves the entry no more.
 * Closed before a check saw it again, it was open until `known` all the same, at the average entry the trades told last; where a check had it gone by then already (the trades missed
 * its close), until their last add before that check. An add they missed, found by a check while they still told of it, is a step at that check or at their own last one after it.
 */
export function carriedOn(p: LivePosition, life: Life, known = p.until || p.at): Life {
  const gone = life.end?.to ?? Infinity, steps = p.steps.filter(s => s.t <= known && s.t < gone), told = steps[steps.length - 1];
  let entry = steps.length ? steps[steps.length - 1]!.entry : p.price;
  for (const s of [{ t: life.t, entry: life.first, coins: life.coins0 }, ...life.steps]) if (s.t > known && Math.abs(s.entry / entry - 1) > NEAR_ENTRY) { steps.push(s); entry = s.entry; }
  const from = known < gone ? known : told?.t ?? p.t, unseen = life.end !== null && life.end.from < from, check = life.steps[life.steps.length - 1] ?? { t: life.t, coins: life.coins0 };
  if (!unseen && Math.abs(life.entry / entry - 1) > NEAR_ENTRY) steps.push({ t: Math.max(check.t, told?.t ?? p.t), entry: life.entry, coins: check.coins });
  return { ...life, t: p.t, first: p.price, coins0: p.coins0, most: Math.max(p.most, life.most), steps, ...(unseen ? { entry: known < gone ? p.entry : told?.entry ?? p.price, end: { ...life.end!, from } } : {}) };
}
/**
 * The same where its day is not followed: what its dot says, still open at the day's last check at that average entry and size, which the dot tells in dollars of then
 * (`at`: the price then, null while it is not known). An entry moved since is a step somewhere between `known` and that check: drawn at the first of them.
 */
export function seenLast(p: LivePosition, d: PositionsDots, i: number, at: number | null, known = p.until || p.at): Life {
  const entry = d.price[i]!, coins = d.usd[i]! / (at ?? entry), was = p.steps[p.steps.length - 1]?.entry ?? p.price;
  const steps = Math.abs(entry / was - 1) > NEAR_ENTRY ? [...p.steps, { t: Math.min(d.anchor.asOf, Math.max(d.t[i]!, known, p.steps[p.steps.length - 1]?.t ?? p.t)), entry, coins }] : p.steps;
  return { ...liveLife(p, d.anchor.asOf), entry, coins, steps, most: Math.max(p.most, coins), exact: false, asOf: d.anchor.asOf, stopped: true };
}

/** A check finds a position up to this long after it opened, and its moment may be told a little before ours (it names one moment for all it read in some minutes). */
export const FOUND_WITHIN_MS = 75 * 60_000;
export const FOUND_BEFORE_MS = 5 * 60_000;
/**
 * Where the service does not say which dot a position is: two average entries are one position's within `SAME_ENTRY` of the price (both are Hyperliquid's own, rounded
 * apart); within `NEAR_ENTRY`, what adding can move one by before it is told as a step, only where the trader's group is the same too. Two sizes are one within `SAME_SIZE`.
 */
const SAME_ENTRY = 2.5e-5, NEAR_ENTRY = 2.5e-4, SAME_SIZE = 0.01;
/** The dots of a set by side and price, in buckets `NEAR_ENTRY` wide: read once a set. */
const byPrice = new WeakMap<PositionsDots, Map<number, number[]>>();
const bucketOf = (price: number): number => Math.floor(Math.log(price) / NEAR_ENTRY) * 2;
function pricesOf(d: PositionsDots): Map<number, number[]> {
  let at = byPrice.get(d);
  if (!at) {
    byPrice.set(d, at = new Map());
    for (let i = 0; i < d.n; i++) { const key = bucketOf(d.price[i]!) + (d.side[i]! > 0 ? 1 : 0), list = at.get(key); if (list) list.push(i); else at.set(key, [i]); }
  }
  return at;
}
/** How many groups apart the trader of `p` and of dot `i` are (0 to 7; 0 where either is not told): the two are read at different moments, so one apart can be one trader. */
function groupsApart(p: LivePosition, d: PositionsDots, i: number): number {
  const band = d.band[i]!;
  if (p.band < 0) return 0;
  if (band >= 0) return Math.abs(band - p.band);
  const half = d.group[i] === DOT_GROUP.profitable ? BANDS / 2 - 1 : d.group[i] === DOT_GROUP.losing ? BANDS / 2 : -1;
  return half < 0 || p.band < BANDS / 2 === half < BANDS / 2 ? 0 : Math.abs(p.band - half);
}
/** The dots of a set that are followed until they close, by their row's `id` in the checks' files: read once a set. */
const byLife = new WeakMap<PositionsDots, Map<number, number>>();
function lifeIndex(d: PositionsDots): Map<number, number> {
  let at = byLife.get(d);
  if (!at) { byLife.set(d, at = new Map()); if (d.lifeId) for (let i = 0; i < d.n; i++) if (d.lifeId[i]! > 0) at.set(d.lifeId[i]!, i); }
  return at;
}
/** A dot of a day's set. */
export interface CheckDot { dots: PositionsDots; i: number }
/**
 * The dots of `checks` (the sets the checks found) that are one of `positions`, by set. `gives`: the dots that give way to the position, whose one circle stays where the
 * trades saw it open; `later`: the dot of each position the checks know of a later moment of (no longer followed here, or the trades' own files stopped): how it went on is
 * theirs to tell. One that closed under the trades' eyes is never among them. A check is read half an hour after its moment and the trades' service asks for every position it follows again
 * within twenty minutes, so while it runs a check never knows better, whatever it says.
 *
 * The service says which is which (`LivePosition.life`, the dot's `lifeId`): the check that first saw a position names its wallet's. Where a service does not say it (null), or a dot has no
 * number (that day's file of followed positions is not here yet, or older than the dot), a position is paired with a dot of its side, average entry, group and size alone, the surest first, each at most once: a block's many small positions share an entry, so without the size a
 * pair is a guess, and a stranger's circle would go for it. A dot tells its size in dollars of its day's count: `priceAt`, the price then (null while it is not known: its entry stands in).
 */
export function seenTwice(positions: readonly LivePosition[], checks: readonly PositionsDots[], knownTo: (p: LivePosition) => number = p => p.at, priceAt: (at: number) => number | null = () => null): { gives: Map<PositionsDots, Map<number, number>>; later: Map<number, CheckDot> } {
  const gives = new Map<PositionsDots, Map<number, number>>(), later = new Map<number, CheckDot>(), pairs: { p: LivePosition; d: PositionsDots; i: number; off: number }[] = [];
  const prices = new Map<PositionsDots, number | null>(), then = (d: PositionsDots): number | null => { let at = prices.get(d); if (at === undefined) prices.set(d, at = priceAt(d.anchor.asOf)); return at; };
  const pair = (p: LivePosition, d: PositionsDots, i: number): void => {
    if (!p.end && (d.life?.(i)?.asOf ?? d.anchor.asOf) > (p.until || knownTo(p))) later.set(p.id, { dots: d, i });
    const give = gives.get(d) ?? new Map<number, number>();
    gives.set(d, give.set(i, p.id));
  };
  const numeric: { p: LivePosition; d: PositionsDots; i: number }[] = [], seenRow = new Map<PositionsDots, Map<number, number>>();
  for (const p of positions) {
    if (p.life === 0) continue;
    const from = p.t - FOUND_BEFORE_MS, to = Math.min(p.t + FOUND_WITHIN_MS, p.end ? p.end.to + 60_000 : Infinity);
    if (p.life !== null) {
      // A row id can restart after lost lives state: inspect every eligible day, require matching side and time, and decline ambiguous matches.
      const hits: { d: PositionsDots; i: number }[] = [];
      for (const d of checks) {
        if (d.dayStart + DAY_MS <= from || d.dayStart > to) continue;
        const i = lifeIndex(d).get(p.life);
        if (i !== undefined && (d.side[i]! > 0) === p.long && d.t[i]! >= from && d.t[i]! <= to) hits.push({ d, i });
      }
      if (hits.length === 1) {
        const { d, i } = hits[0]!;
        let counts = seenRow.get(d); if (!counts) seenRow.set(d, counts = new Map());
        counts.set(i, (counts.get(i) ?? 0) + 1);
        numeric.push({ p, d, i });
        continue;
      }
      if (hits.length > 1) continue;
    }
    const entries = new Set([p.price, ...p.steps.map(s => s.entry), p.entry]), sizes = [p.coins0, ...p.steps.map(s => s.coins), p.most, p.coins];
    for (const d of checks) {
      if (!d.n || d.t[d.n - 1]! < from || d.t[0]! > to) continue;
      const index = pricesOf(d), best = new Map<number, number>();
      for (const e of entries) for (let b = -2; b <= 2; b += 2) for (const i of index.get(bucketOf(e) + b + (p.long ? 1 : 0)) ?? []) {
        const at = d.t[i]!;
        if (at < from || at > to || (p.life !== null && d.lifeId && d.lifeId[i]! > 0)) continue;
        const apart = Math.abs(d.price[i]! - e) / e, groups = groupsApart(p, d, i), held = d.life?.(i)?.coins0 ?? d.usd[i]! / (then(d) ?? d.price[i]!);
        if (apart > NEAR_ENTRY || groups > (apart > SAME_ENTRY ? 0 : 1) || !sizes.some(s => Math.abs(s - held) <= SAME_SIZE * held)) continue;
        const off = groups * 2 + (apart > SAME_ENTRY || at < p.t - 60_000 ? 1 : 0) + Math.abs(at - p.t) / FOUND_WITHIN_MS;
        if (off < (best.get(i) ?? Infinity)) best.set(i, off);
      }
      for (const [i, off] of best) pairs.push({ p, d, i, off });
    }
  }
  for (const { p, d, i } of numeric) if (seenRow.get(d)?.get(i) === 1) pair(p, d, i);
  pairs.sort((a, b) => a.off - b.off || a.p.t - b.p.t);
  const had = new Set<number>(), claimed = new Map<PositionsDots, Set<number>>();
  // Reserve every exact numeric match so likeness guesses can never overwrite one.
  for (const [d, own] of gives) { const of = new Set<number>(); for (const [i, id] of own) { of.add(i); had.add(id); } claimed.set(d, of); }
  for (const { p, d, i } of pairs) {
    const of = claimed.get(d) ?? new Set<number>();
    if (had.has(p.id) || of.has(i)) continue;
    had.add(p.id); claimed.set(d, of.add(i));
    pair(p, d, i);
  }
  return { gives, later };
}

/** How often the last half hour is read again, and a day's file (written every few minutes); how long the last half hour reaches. */
export const LIVE_EVERY_MS = 10_000;
const DAY_EVERY_MS = 4 * 60_000, TAIL_MS = 30 * 60_000;
/** A file that comes in place of one this old finds what that one told of no longer taken as of now (life-words.ts `EXACT_STALE_MS`). */
const WOKE_MS = 9 * 60_000;
/** How far back the days' files are asked for: that many days back from now touch one more. */
const DAYS_HELD = 10;
/** An order this old without its label will not get one any more. */
export const LABEL_WITHIN_MS = 45_000;

interface HeldDay { file: LiveFile | null; busy: boolean; nextAt: number; used: number }
/** A file's orders by moment and side, its positions by id, and what it says of them in short: worked out once a file. */
interface Told { orders: Map<string, LiveOrder[]>; positions: Map<number, LivePosition>; said: string }
function toldBy(file: LiveFile): Told {
  const orders = new Map<string, LiveOrder[]>();
  for (const o of file.orders) { const key = `${o.t}|${o.side}`, at = orders.get(key); if (at) at.push(o); else orders.set(key, [o]); }
  return { orders, positions: new Map(file.positions.map(p => [p.id, p])), said: file.positions.map(p => `${p.id},${p.coins},${p.entry},${p.most},${p.steps.length},${p.band},${p.until},${p.end?.to ?? 0},${p.life},${p.address ?? ''}`).join(';') };
}
export class LiveOrders {
  #tail: LiveFile | null = null;
  #tailBusy = false;
  #tailNext = -Infinity;
  /** When (this page's clock) the last half hour's file last said something newer. */
  #movedAt = -Infinity;
  readonly #days = new Map<string, HeldDay>();
  readonly #told = new WeakMap<LiveFile, Told>();
  /** The files held, the newest first, and the positions they tell of, each as the newest that holds it does. */
  #files: LiveFile[] = [];
  #positions: LivePosition[] | null = null;
  #version = 0;
  #wide = false;
  readonly #listeners = new Set<(said: boolean) => void>();
  constructor(readonly reads: LivesReads) {}

  /** Changes when a position does, not with every reading, nor with an order that moved none. */
  get version(): number { return this.#version; }
  /** `said`: the file says something new (positions or orders); else only that the trades are known to a later moment. */
  listen(listener: (said: boolean) => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  /** Since when orders are told apart, or null before the first answer (or where the service does not). */
  get since(): number | null { return this.#tail?.since ?? null; }
  /** The moment the newest of the files tells of. */
  get at(): number { return this.#files[0]?.at ?? 0; }
  get floor(): number { return this.#tail?.floor ?? Infinity; }
  /** Whether orders are being told apart now: the file moved on within the last minute. */
  live(now = this.reads.now()): boolean { return this.#tail !== null && now - this.#movedAt < 60_000; }

  #of(file: LiveFile): Told { let told = this.#told.get(file); if (!told) this.#told.set(file, told = toldBy(file)); return told; }
  /** The order a trade of Hyperliquid's is, or null. The newest file that reaches its moment holds all of that moment's. */
  labelOf(print: Traded): LiveOrder | null { const order = this.#orderOf(print); return order === 'unsure' ? null : order; }
  #orderOf(print: Traded): LiveOrder | 'unsure' | null {
    if (this.#wide) return null;
    const key = `${print.t}|${print.side === 'buy' ? 1 : -1}`;
    for (const file of this.#files) { const at = this.#of(file).orders.get(key); if (at) return nearestWorth(at, print.usd, print.price); }
    return null;
  }
  /** Whether a trade's label is on its way: told apart now, large enough, only just made, since they are told apart at all, not in a hole in the trades, and not told already (as one of two that cannot be told apart, too). */
  waits(print: Traded, now = this.reads.now()): boolean {
    return !this.#wide && this.live(now) && print.usd >= this.floor && now - print.t < LABEL_WITHIN_MS && print.t >= this.#tail!.since && !this.#tail!.holes.some(([from, to]) => print.t >= from && print.t <= to) && this.#orderOf(print) === null;
  }
  get positions(): readonly LivePosition[] {
    if (this.#wide) return [];
    if (!this.#positions) {
      const all = new Map<number, LivePosition>();
      for (let i = this.#files.length - 1; i >= 0; i--) for (const p of this.#files[i]!.positions) all.set(p.id, p);
      this.#positions = [...all.values()].sort((a, b) => a.t - b.t);
    }
    return this.#positions;
  }
  positionOf(id: number): LivePosition | null {
    if (!this.#wide) for (const file of this.#files) { const p = this.#of(file).positions.get(id); if (p) return p; }
    return null;
  }
  /** To which moment a position is known: its file's, or the last half hour's where that begins before it, since it would hold any change. */
  knownTo(p: LivePosition): number { const now = this.positionOf(p.id) ?? p, tail = this.#tail?.at ?? 0; return now.at >= tail - TAIL_MS ? Math.max(now.at, tail) : now.at; }
  lifeOf(p: LivePosition): Life { return liveLife(this.positionOf(p.id) ?? p, this.knownTo(p)); }

  /** A file came in place of `was`: the positions are drawn again only where it says otherwise, or where so much later that what was known of them had gone stale, or where another day's made room for it (`dropped`). */
  #changed(file: LiveFile, was: LiveFile | null, dropped = false): void {
    this.#files = [...[...this.#days.values()].map(d => d.file).filter(f => f !== null), ...(this.#tail ? [this.#tail] : [])].sort((a, b) => b.at - a.at);
    const moved = dropped || !was || Math.max(file.at, this.reads.now()) - was.at > WOKE_MS || this.#of(file).said !== this.#of(was).said, orders = !was || file.orders.length !== was.orders.length || file.orders[0]?.t !== was.orders[0]?.t || file.orders[file.orders.length - 1]?.t !== was.orders[was.orders.length - 1]?.t;
    if (moved) { this.#positions = null; this.#version++; }
    // A file that says nothing new still moves the moment the trades are known to, which can let a position held back by today's count go (positions.ts `waiting`).
    const said = moved || orders;
    if (said || file.at > (was?.at ?? 0)) for (const listener of this.#listeners) listener(said);
  }

  /**
   * Ask for what the view [t0, t1) needs, with every drawing of the map: the last half hour while it reaches the present (and once to learn whether there is any), and its
   * days. A view wider than the positions are followed over (`LIVES_DAYS`) draws none of these either: all its circles are then of one kind.
   */
  want(t0: number, t1: number): void {
    const now = this.reads.now(), pass = this.reads.pass(), urls = this.reads.urls(), wide = t1 - t0 > LIVES_DAYS * DAY_MS;
    if (wide !== this.#wide) { this.#wide = wide; this.#version++; }
    if (pass === null || !urls || wide || !this.reads.offered) return;
    if (!this.#tailBusy && now >= this.#tailNext && (!this.#tail || t1 >= now - TAIL_MS)) void this.#readTail(urls.liveTail, pass);
    const since = this.#tail?.since;
    if (since === undefined) return;
    const from = Math.max(t0, since, now - DAYS_HELD * DAY_MS), to = Math.min(t1, now);
    const wanted: number[] = [];
    for (let d = Math.floor((to - 1) / DAY_MS) * DAY_MS; d > from - DAY_MS; d -= DAY_MS) wanted.push(d);
    // All in view first, so that none of them goes to make room for the one read next.
    for (const d of wanted) { const h = this.#days.get(dayText(d)); if (h) h.used = now; }
    for (const d of wanted) {
      const day = dayText(d), h = this.#days.get(day);
      if (h?.busy) return;
      if (h && now < h.nextAt) continue;
      void this.#readDay(urls.liveDay(day), pass, day, d);
      return; // one at a time, the newest first
    }
  }

  async #readTail(url: string, pass: string): Promise<void> {
    this.#tailBusy = true;
    const answer = await this.reads.read(url, pass), file = answer?.status === 200 ? parseLiveOrders(answer.body) : null, now = this.reads.now(), was = this.#tail;
    this.#tailBusy = false;
    if (!file) { this.#tailNext = now + (answer?.status === 404 ? MISSING_WAIT_MS : was ? LIVE_EVERY_MS : FAILED_WAIT_MS); return; }
    this.#tailNext = now + LIVE_EVERY_MS;
    if (was && file.at <= was.at) return; // the same again, or an older one from another edge
    // The first one read can be an old one, of a service that stopped.
    if (was || now - file.at < 60_000) this.#movedAt = now;
    this.#tail = file;
    this.#changed(file, was);
  }

  async #readDay(url: string, pass: string, day: string, start: number): Promise<void> {
    const h: HeldDay = this.#days.get(day) ?? { file: null, busy: true, nextAt: 0, used: this.reads.now() };
    h.busy = true; this.#days.set(day, h);
    const answer = await this.reads.read(url, pass), file = answer?.status === 200 ? parseLiveOrders(answer.body) : null, now = this.reads.now(), was = h.file;
    h.busy = false;
    // A past day's positions go on being followed: its file is written again as they change.
    h.nextAt = now + (file ? DAY_EVERY_MS : answer?.status === 404 ? (now < start + DAY_MS ? DAY_EVERY_MS : MISSING_WAIT_MS) : FAILED_WAIT_MS);
    if (!file || (was && file.at <= was.at)) return;
    h.file = file;
    const old = [...this.#days.entries()].filter(([, x]) => !x.busy).sort((a, b) => a[1].used - b[1].used);
    let dropped = false;
    for (const [name, x] of old) { if (this.#days.size <= DAYS_HELD + 1) break; if (name !== day && this.#days.delete(name) && x.file) dropped = true; }
    this.#changed(file, was, dropped);
  }
}

const groupOf = (band: number): number => band < 0 ? DOT_GROUP.unlabelled : band < BANDS / 2 ? DOT_GROUP.profitable : DOT_GROUP.losing;
/** What a check told of a position read from the trades: its own moment, and the group (which of the eight by profit, and by account size) its trader was in when it was first seen. */
export interface Found { t: number; group: number; band: number; account?: number }
/** Past `most` remembered, those of positions no longer held are let go; while none is held (a view too wide for them) all stay, since they come back with the view. */
export function forgetGone(found: Map<number, Found>, positions: readonly LivePosition[], most: number): void {
  if (found.size <= most || !positions.length) return;
  const here = new Set(positions.map(p => p.id));
  for (const id of found.keys()) if (!here.has(id)) found.delete(id);
}
/** Whose a position is: the check's word where one found it and tells (`liveDots`), else the trades'. A check that tells the half alone leaves which of its four to the trades where they agree on the half. The account's size too is the check's, where it tells it. */
export function whoseOf(p: LivePosition, told: Found | undefined): { group: number; band: number; account: number } {
  const size = told?.account ?? NOT_TOLD, own = { group: groupOf(p.band), band: p.band, account: size === NOT_TOLD ? p.account ?? NOT_TOLD : size };
  if (!told || (told.group !== DOT_GROUP.profitable && told.group !== DOT_GROUP.losing)) return own;
  return { ...own, group: told.group, band: told.band >= 0 ? told.band : own.group === told.group ? own.band : -1 };
}
/**
 * Live positions as dots: each at its own moment and price, as it went on since (`lifeOf`) and worth what that says (`lifeWorth`). One no longer followed here that no check has found (`counted`: the ones
 * found, and what they were worth then), though there was one since (`checkedTo`: the last of those that would have), is drawn as closed: how it went on is not known, and it is not known to be open (`confirmed`: those a check found, counted or not yet).
 * `counting`: the start of the day whose count is still moving; those opened that day, open still and in no count yet, are told (`newer`):
 * only while the trades are known past the day's last count (`countedTo`, else the last check that would have found it): where they stopped before it, that count
 * may have it, or it closed since.
 * `told`: what the check said that found it, of each one found. Its trader's group is that check's from then on: every count goes by it, and the trades' was read at another moment, so a
 * trader near the line between two groups would be counted in one and drawn in the other. Where the check does not tell it, the trades' stands.
 */
export function liveDots(positions: readonly LivePosition[], o: { at: number; counting?: number; countedTo?: number; countedCover?: number; checkedTo: (p: LivePosition) => number; counted: ReadonlyMap<number, number>; confirmed?: ReadonlySet<number>; told?: Pick<ReadonlyMap<number, Found>, 'get'>; lifeOf: (p: LivePosition) => Life; rowOf?: (p: LivePosition) => { id: number; dayStart: number } | null }): PositionsDots | null {
  const list = positions, n = list.length, at = o.at, lives = list.map(o.lifeOf), whose = list.map(p => whoseOf(p, o.told?.get(p.id)));
  if (!n) return null;
  const of = (f: (p: LivePosition) => number): Float64Array => Float64Array.from(list, f);
  return {
    day: dayText(list[0]!.t), dayStart: Math.floor(list[0]!.t / DAY_MS) * DAY_MS, anchor: { asOf: at, createdAt: at, fetchedAt: at }, n, skipped: 0, banded: true, live: true,
    t: of(p => p.t), price: of(p => p.price), usd: Float64Array.from(lives, lifeWorth), side: Int8Array.from(list, p => p.long ? 1 : -1),
    group: Uint8Array.from(whose, w => w.group), band: Int8Array.from(whose, w => w.band), ...accountsTold(Int8Array.from(whose, w => w.account)),
    gone: Uint8Array.from(list, (p, i) => lives[i]!.end || (p.until && !(p.life !== null && p.life > 0) && !(o.confirmed ?? o.counted).has(p.id) && o.checkedTo(p) > p.until + 60_000) ? 1 : 0), dayUsd: of(p => o.counted.get(p.id) ?? NaN), foundAt: of(p => o.counted.has(p.id) ? o.told?.get(p.id)?.t ?? p.t : p.t),
    newer: Uint8Array.from(list, (p, i) => p.t >= (o.counting ?? Infinity) && p.t < (o.counting ?? Infinity) + DAY_MS && !p.until && !lives[i]!.end && !o.counted.has(p.id) && !(p.life === 0 && o.countedCover !== undefined && p.t <= o.countedCover) && lives[i]!.asOf >= (o.countedTo ?? o.checkedTo(p)) ? 1 : 0), life: i => { const p = list[i]; return p ? o.lifeOf(p) : null; },
    // The row of the checks' file a position is, where a check found it by the number the service gives (`rowOf`): its circle is then that row's on the map, for the
    // trader card, its rings and the favourites' stars, as the check's own circle it is drawn in place of was (Karl, 2026-12-20: those circles opened nothing).
    ...(o.rowOf ? (() => { const rows = list.map(p => o.rowOf!(p)); return { lifeId: Float64Array.from(rows, r => r?.id ?? 0), lifeDay: Float64Array.from(rows, r => r?.dayStart ?? 0) }; })() : {}),
  };
}

/**
 * What the Range tool says of the PnL positions in a selection (Karl, 2026-12-07: "the plus feature data should stand out ... charts, insights,
 * even animations based on real data"), worked out with no page: `range-card.ts` lays it out, `tests/app-positions-range.test.mts` holds it.
 * Designed with Astra, Neon and the advisor over three rounds.
 *
 * It reads the dots the page holds and nothing else: the positions first seen open in the selection (a box: whose average entry price lies in it
 * too) and still open at their own day's closing snapshot (today's: at the latest). So it never says "now" of a past day, nor "opened here" of a
 * price: a dot's height is its position's average entry, which moves as a trader adds.
 *
 * One unit for a whole selection: the page's. In coins a position is its dollars over the price at its own day's snapshot (`closeOf`); where one
 * selected day's price is not known, all of it is in dollars, so no sum mixes the two and a ratio always agrees with the figures beside it.
 */
import { t, tn } from '../i18n.ts';
import { clock, fixedFormat, price as priceText, spanClock } from '../format.ts';
import { traderName } from './groups-panel.ts';
import { amount, coinText } from '../units.ts';
import type { WhoClosedResult } from '../group-flows.ts';
import type { CandleRow } from '../types.ts';
import { currentCoin } from '../coin.ts';
import { usd as usdText } from '../format.ts';
import { BALANCED_RATIO, ratioWords } from '../mirror.ts';
import { BLOCK_MS, DAY_MS, DOT_GROUP, momentOf, placeOf, type PositionsDots } from './format.ts';
import { FOUND_BEFORE_MS } from './live-orders.ts';
import { UNLABELLED_SAID, UNTOLD_HELD, dotShown, lowerBound, type BlockBar, type PositionsGroup } from './model.ts';

/** A selection's time and, for a box, its prices. */
export interface RangeSpan { t0: number; t1: number; p0: number | null; p1: number | null }
/** One position of the selection: the dots it is of and its place there, its side, its value in the selection's unit and its average entry. */
export interface Picked { dots: PositionsDots; i: number; side: 1 | -1; value: number; price: number }
export interface SideSum { n: number; value: number }
/** A side's average entry (by value), and the share of its value on the good side of its own day's close: longs below it, shorts above (null where a close is not known). */
export interface EntrySum { average: number; ahead: number | null }
export interface EntryRow { lo: number; hi: number; long: number; short: number }
export interface HeldSum { open: number; seen: number; known: boolean }
export interface PositionsSum {
  span: RangeSpan; group: PositionsGroup; unit: 'usd' | 'coin';
  n: number; long: SideSum; short: SideSum;
  /** The fewest positions, largest first, that hold half the value, and the share they hold; null under `LARGEST_FROM` positions. */
  largest: { positions: Picked[]; share: number; long: number; short: number } | null;
  /** Each group's value by side, whichever is shown. */
  profitable: { long: number; short: number }; losing: { long: number; short: number };
  entries: { rows: EntryRow[]; max: number; long: EntrySum | null; short: EntrySum | null; close: number | null } | null;
  /** Whole blocks at every price: of the positions first seen in them, those still open (`known` false: too many were first seen too late to tell). */
  held: { long: HeldSum; short: HeldSum } | null;
  /** The days the selection touches that are held, and whether one of them is today (its snapshot's time). */
  days: number; today: number | null;
  /**
   * Of the positions read from the trades that no count has yet (opened since today's, open still: `PositionsDots.newer`), how many are among the figures, the
   * moment their count stops at, and the smallest the trades follow (null: none of them could be; the figures stop at today's count). Karl, 2026-12-20: a box over
   * a breakout after the count showed entries of the hours before it alone.
   */
  newer: { n: number; floor: number } | null;
  /** Indices in `src.newer.dots` included in the summary (`n`, `long`, `short`, `entries`). */
  liveIn?: ReadonlySet<number>;
  /** Indices in `src.newer.dots` eligible for the selection (including `+PnL`/`−PnL` breakdown bars). */
  liveEligible?: ReadonlySet<number>;
}
/** From this many positions on, the largest are told apart. */
export const LARGEST_FROM = 4;
export const ENTRY_ROWS = 7;

export interface RangeSource {
  sets: readonly PositionsDots[];
  /** The blocks held, for the chosen traders (`Positions.days`). */
  bars: readonly BlockBar[];
  group: PositionsGroup;
  coins: boolean;
  /** The smallest position in `sets` where the visitor set one (`prefs.minUsd`): the blocks count every size, so what stayed open is not said beside them. */
  minUsd?: number;
  /** The price at a day's snapshot (`anchor.asOf`), or null. */
  closeOf: (asOf: number) => number | null;
  /**
   * The positions read from the trades as the map draws them (`Positions.drawnSets`, the set with `live`), whose `newer` ones are counted beside the days' (null: none
   * held). `floor`: the smallest position the trades follow, said with them.
   */
  newer?: { dots: PositionsDots; floor: number; minCurrent?: number } | null;
}

/**
 * Whether a dot of `d` lies in `span`: a box holds the circles drawn in it, so by where its circle stands; a stretch at every price counts as the pane's
 * blocks do, by the check that found it.
 */
export function inSpan(d: PositionsDots, i: number, s: RangeSpan): boolean {
  const box = s.p0 !== null && s.p1 !== null, at = box ? momentOf(d, i) : d.t[i]!;
  return at >= s.t0 && at < s.t1 && (!box || (placeOf(d, i) >= s.p0! && placeOf(d, i) < s.p1!));
}
const overlaps = (d: PositionsDots, s: RangeSpan): boolean => d.dayStart < s.t1 && d.dayStart + DAY_MS > s.t0;
/**
 * Whether a day's positions can be of `span`: its day touches it, or it lies beside that day and holds the circle of one of its positions: the trades saw it open before midnight and a check
 * found it after it, or (the check's clock a little behind) the other way round.
 */
export function touches(d: PositionsDots, s: RangeSpan): boolean {
  if (overlaps(d, s)) return true;
  if (!d.when || s.p0 === null || s.t1 <= d.dayStart - DAY_MS || s.t0 >= d.dayStart + DAY_MS + FOUND_BEFORE_MS) return false;
  for (let i = 0; i < d.n; i++) if (inSpan(d, i, s)) return true;
  return false;
}

export function positionsSum(src: RangeSource, span: RangeSpan): PositionsSum {
  const { sets, group } = src, box = span.p0 !== null && span.p1 !== null;
  const touched = sets.map((d, set) => ({ d, set })).filter(({ d }) => touches(d, span));
  const closes = new Map(touched.map(({ d, set }) => [set, src.closeOf(d.anchor.asOf)] as const)), known = touched.length > 0 && touched.every(({ set }) => (closes.get(set) ?? 0) > 0);
  const unit: 'usd' | 'coin' = src.coins && known ? 'coin' : 'usd';
  const long: SideSum = { n: 0, value: 0 }, short: SideSum = { n: 0, value: 0 }, profitable = { long: 0, short: 0 }, losing = { long: 0, short: 0 };
  let room = 0;
  const reach = touched.map(({ d }) => { if (box && d.when) { room += d.n; return [0, d.n] as const; } const from = lowerBound(d.t, d.n, span.t0), to = Math.max(from, lowerBound(d.t, d.n, span.t1)); room += to - from; return [from, to] as const; });
  // Those read from the trades since today's count: only while today is among the days held, so nothing stands for a day whose count is the day's end.
  const todayBar = todayBarOf(src.bars, span), today = todayBar?.anchor.asOf ?? null, fresh = src.newer?.dots.newer && today !== null ? src.newer : null;
  const todayDay = todayBar ? Math.floor(todayBar.start / DAY_MS) * DAY_MS : -1;
  const todayEntry = todayBar ? touched.find(({ d }) => d.dayStart === todayDay) ?? null : null;
  const todaySet = todayEntry?.d ?? null, lastDot = todaySet && todaySet.n ? todaySet.t[todaySet.n - 1]! : 0;
  // Snapshot coverage cutoff: nothing opened at or before today's count (or covered by a dot counted after nominal asOf through createdAt) is added from the trades.
  const cover = today === null ? Infinity : Math.max(today, lastDot ? Math.min(Math.max(today, todaySet!.anchor.createdAt, lastDot), lastDot + FOUND_BEFORE_MS) : 0);
  const freshFrom = fresh ? lowerBound(fresh.dots.t, fresh.dots.n, span.t0) : 0, freshTo = fresh ? Math.max(freshFrom, lowerBound(fresh.dots.t, fresh.dots.n, span.t1)) : 0;
  room += freshTo - freshFrom;
  const c: Columns = { n: 0, set: new Uint16Array(room), i: new Uint32Array(room), side: new Int8Array(room), value: new Float64Array(room), price: new Float64Array(room) };
  const sums = [1, -1].map(() => ({ weight: 0, entry: 0, ahead: 0 })) as [Sum, Sum];
  touched.forEach(({ d, set }, at) => {
    const close = closes.get(set) ?? null, per = unit === 'coin' ? close! : 1;
    for (let i = reach[at]![0], end = reach[at]![1]; i < end; i++) {
      if (box && !inSpan(d, i, span)) continue;
      const side: 1 | -1 = d.side[i]! > 0 ? 1 : -1, value = d.usd[i]! / per, code = d.group[i]!;
      const g = code === DOT_GROUP.profitable ? profitable : code === DOT_GROUP.losing ? losing : null;
      if (g) g[side > 0 ? 'long' : 'short'] += value;
      if (!dotShown(d, i, group)) continue;
      const whole = side > 0 ? long : short, sum = sums[side > 0 ? 0 : 1], entry = d.price[i]!;
      whole.n++; whole.value += value;
      sum.weight += value; sum.entry += value * entry;
      if (close !== null && (side > 0 ? entry < close : entry > close)) sum.ahead += value;
      c.set[c.n] = set; c.i[c.n] = i; c.side[c.n] = side; c.value[c.n] = value; c.price[c.n] = entry; c.n++;
    }
  });
  // Each at its average entry now and worth what the trades say it holds; compared against today's displayed snapshot price so the share and label agree.
  let freshN = 0;
  const liveIn = fresh ? new Set<number>() : undefined, liveEligible = fresh ? new Set<number>() : undefined;
  const todayClose = today !== null ? (todayEntry ? closes.get(todayEntry.set) ?? null : src.closeOf(today)) : null;
  const all = fresh ? [...sets, fresh.dots] : sets;
  if (fresh) {
    const d = fresh.dots, newer = d.newer!, close = todayClose;
    for (let i = freshFrom; i < freshTo; i++) {
      if (!newer[i] || d.t[i]! <= cover || !inSpan(d, i, span) || (fresh.minCurrent && d.usd[i]! < fresh.minCurrent)) continue;
      const life = d.life?.(i) ?? null, entry = life?.entry ?? d.price[i]!, side: 1 | -1 = d.side[i]! > 0 ? 1 : -1;
      const value = unit === 'coin' ? life ? life.coins : d.usd[i]! / entry : d.usd[i]!, code = d.group[i]!;
      if (!(value > 0)) continue;
      liveEligible!.add(i);
      const g = code === DOT_GROUP.profitable ? profitable : code === DOT_GROUP.losing ? losing : null;
      if (g) g[side > 0 ? 'long' : 'short'] += value;
      if (!dotShown(d, i, group)) continue;
      liveIn!.add(i);
      const whole = side > 0 ? long : short, sum = sums[side > 0 ? 0 : 1];
      whole.n++; whole.value += value; freshN++;
      sum.weight += value; sum.entry += value * entry;
      if (close !== null && (side > 0 ? entry < close : entry > close)) sum.ahead += value;
      c.set[c.n] = sets.length; c.i[c.n] = i; c.side[c.n] = side; c.value[c.n] = value; c.price[c.n] = entry; c.n++;
    }
  }
  const total = long.value + short.value;
  const aheadKnown = (touched.length === 0 || known) && (freshN === 0 || (todayClose ?? 0) > 0);
  const entryOf = (s: Sum): EntrySum | null => s.weight > 0 ? { average: s.entry / s.weight, ahead: aheadKnown ? s.ahead / s.weight : null } : null;
  return {
    span, group, unit, n: c.n, long, short,
    largest: largestOf(c, total, all), profitable, losing,
    entries: c.n ? { ...entryRows(c, total), long: entryOf(sums[0]), short: entryOf(sums[1]), close: touched.length === 1 ? closes.get(touched[0]!.set) ?? null : touched.length === 0 && freshN > 0 ? todayClose : null } : null,
    held: box || (src.minUsd ?? 0) > 0 ? null : heldOf(src.bars, span),
    days: touched.filter(({ d }) => overlaps(d, span)).length, today,
    newer: fresh ? { n: freshN, floor: fresh.floor } : null,
    ...(liveIn ? { liveIn } : {}),
    ...(liveEligible ? { liveEligible } : {}),
  };
}
interface Sum { weight: number; entry: number; ahead: number }

/** The counted positions as columns (half a year holds over a million: an object each, and sorting them all twice, took seconds), in the sets' order. */
interface Columns { n: number; set: Uint16Array; i: Uint32Array; side: Int8Array; value: Float64Array; price: Float64Array }

/**
 * The fewest positions, largest first, that hold at least half of `total`. Of equal ones, the earlier. The values are counted into steps of size
 * first, so only those of the steps that reach the half are put in order.
 */
const SIZE_STEPS = 512;
function largestOf(c: Columns, total: number, sets: readonly PositionsDots[]): PositionsSum['largest'] {
  if (c.n < LARGEST_FROM || !(total > 0)) return null;
  let most = 0;
  for (let k = 0; k < c.n; k++) if (c.value[k]! > most) most = c.value[k]!;
  // Sixteen steps to each halving of the size, from the largest down.
  const step = new Uint16Array(c.n), held = new Float64Array(SIZE_STEPS);
  for (let k = 0; k < c.n; k++) { const s = Math.min(SIZE_STEPS - 1, Math.floor(16 * Math.log2(most / c.value[k]!))); step[k] = s; held[s]! += c.value[k]!; }
  let last = 0;
  for (let run = held[0]!; run < total / 2 && last < SIZE_STEPS - 1;) run += held[++last]!;
  // One step more: the steps' sums were rounded on their own.
  const near: number[] = [];
  for (let k = 0; k < c.n; k++) if (step[k]! <= last + 1) near.push(k);
  near.sort((a, b) => c.value[b]! - c.value[a]! || a - b);
  const positions: Picked[] = [];
  let sum = 0, long = 0, short = 0;
  for (const k of near) {
    const side = c.side[k]! > 0 ? 1 : -1, value = c.value[k]!;
    positions.push({ dots: sets[c.set[k]!]!, i: c.i[k]!, side, value, price: c.price[k]! });
    sum += value; if (side > 0) long++; else short++;
    if (sum >= total / 2) break;
  }
  return { positions, share: sum / total, long, short };
}

/** The price under which `share` of the value lies: the prices counted into steps, then those of the one step it falls in put in order. */
const PRICE_STEPS = 2_048;
function priceAt(c: Columns, total: number, share: number, least: number, most: number): number {
  if (!(most > least)) return least;
  const of = (k: number): number => Math.min(PRICE_STEPS - 1, Math.floor((c.price[k]! - least) / (most - least) * PRICE_STEPS)), held = new Float64Array(PRICE_STEPS);
  for (let k = 0; k < c.n; k++) held[of(k)]! += c.value[k]!;
  let run = 0, at = 0;
  while (at < PRICE_STEPS - 1 && run + held[at]! < total * share) run += held[at++]!;
  const inside: number[] = [];
  for (let k = 0; k < c.n; k++) if (of(k) === at) inside.push(k);
  inside.sort((a, b) => c.price[a]! - c.price[b]!);
  for (const k of inside) { run += c.value[k]!; if (run >= total * share) return c.price[k]!; }
  return inside.length ? c.price[inside[inside.length - 1]!]! : most;
}

/** The average entries in `ENTRY_ROWS` rows of price, by value: from where 2 % of the value lies below to where 2 % lies above, so a stray entry far off does not squeeze the rest into one row. */
function entryRows(c: Columns, total: number): { rows: EntryRow[]; max: number } {
  let least = Infinity, most = -Infinity;
  for (let k = 0; k < c.n; k++) { const p = c.price[k]!; if (p < least) least = p; if (p > most) most = p; }
  let lo = total > 0 ? priceAt(c, total, 0.02, least, most) : least, hi = total > 0 ? priceAt(c, total, 0.98, least, most) : most;
  const pad = Math.max((hi - lo) * 0.04, (lo + hi) / 2 * 0.0003);
  lo -= pad; hi += pad;
  const step = (hi - lo) / ENTRY_ROWS, rows: EntryRow[] = Array.from({ length: ENTRY_ROWS }, (_, k) => ({ lo: lo + k * step, hi: lo + (k + 1) * step, long: 0, short: 0 }));
  for (let k = 0; k < c.n; k++) { const row = rows[Math.floor((c.price[k]! - lo) / step)]; if (row) row[c.side[k]! > 0 ? 'long' : 'short'] += c.value[k]!; }
  return { rows, max: Math.max(...rows.map(r => Math.max(r.long, r.short)), 0) };
}

/** Of the blocks wholly inside the span (today's up to now), what was seen open and what still was, as the pane counts them; null where the span cuts a block, holds none, or holds one whose file does not tell the group chosen apart (its noughts are not counts). */
function heldOf(bars: readonly BlockBar[], span: RangeSpan): PositionsSum['held'] {
  if (span.t0 % BLOCK_MS !== 0 || span.t1 % BLOCK_MS !== 0) return null;
  const inside = bars.filter(b => b.start >= span.t0 && b.end <= span.t1);
  if (!inside.length || inside.some(b => b.unread)) return null;
  const side = (key: 'long' | 'short'): HeldSum => {
    let open = 0, seen = 0, late = 0;
    for (const b of inside) { open += b[key].open; seen += b[key].seen; late += b[key].late ?? 0; }
    return { open, seen, known: seen > 0 && late < UNLABELLED_SAID * Math.max(1, open) && !inside.some(b => (b.untold?.share ?? 0) >= UNTOLD_HELD) };
  };
  return { long: side('long'), short: side('short') };
}
const todayBarOf = (bars: readonly BlockBar[], span: RangeSpan): BlockBar | null => bars.find(b => b.provisional && b.start < span.t1 && Math.floor(b.start / DAY_MS) * DAY_MS + DAY_MS > span.t0) ?? null;

/* ---------------------------------------------------------------- words -- */

export const countOf = (n: number): string => fixedFormat(0).format(Math.round(n));
export const pctOf = (x: number): string => `${x > 0 && x < 0.005 ? '<1' : Math.round(x * 100)}%`;
/** A value in the selection's unit: "92.1 BTC", "$4.2M". */
export const valueOf = (v: number, unit: 'usd' | 'coin'): string => unit === 'coin' ? `${coinText(v)} ${currentCoin().coin}` : `$${usdText(v)}`;

/** The selection's time, and which of the positions first seen in it are counted. */
export function spanWords(s: PositionsSum): string {
  const when = spanClock(s.span.t0, s.span.t1);
  const open = s.today !== null ? (s.days > 1 ? t('still open at each day\'s end, today\'s at {time}', { time: clock(s.today) }) : t('still open at {time}', { time: clock(s.today) })) : s.days > 1 ? t('still open at each day\'s end') : t('still open at the day\'s end');
  return `${t('First seen {when}', { when })} · ${open}`;
}

/** Who leads between two figures, under the page's one balance rule: 1 the longs, -1 the shorts, 0 about even (or neither has any). */
export const leans = (long: number, short: number): 1 | -1 | 0 => {
  const most = Math.max(long, short), least = Math.min(long, short);
  return !(most > 0) || (least > 0 && most / least < BALANCED_RATIO) ? 0 : long > short ? 1 : -1;
};
const ratio = (a: number, b: number): string => ratioWords(Math.max(a, b), Math.min(a, b));

/** The verdict: which side is ahead, and whether the count and the value agree. `side`: whose colour the words take (the side with more value; 0 neither). */
export function verdict(s: PositionsSum): { text: string; side: 1 | -1 | 0 } {
  const { long, short } = s;
  if (!s.n) return { text: '', side: 0 };
  if (!short.n) return { text: long.n === 1 ? t('One long.') : tn(long.n, 'Only longs: {n} position.', 'Only longs: {n} positions.', { n: countOf(long.n) }), side: 1 };
  if (!long.n) return { text: short.n === 1 ? t('One short.') : tn(short.n, 'Only shorts: {n} position.', 'Only shorts: {n} positions.', { n: countOf(short.n) }), side: -1 };
  const count = leans(long.n, short.n), value = leans(long.value, short.value), many = ratio(long.n, short.n), worth = ratio(long.value, short.value);
  if (!count && !value) return { text: t('Longs and shorts are about even.'), side: 0 };
  if (count && count === value) return { text: count > 0 ? t('Longs lead: {many} as many, {worth} the value.', { many, worth }) : t('Shorts lead: {many} as many, {worth} the value.', { many, worth }), side: count };
  if (!value) return { text: count > 0 ? t('More longs ({many}). By value, about even.', { many }) : t('More shorts ({many}). By value, about even.', { many }), side: 0 };
  if (!count) return { text: value > 0 ? t('About as many longs as shorts, but longs hold more value ({worth}).', { worth }) : t('About as many longs as shorts, but shorts hold more value ({worth}).', { worth }), side: value };
  return { text: count > 0 ? t('More longs ({many}), but shorts hold more value ({worth}).', { many, worth }) : t('More shorts ({many}), but longs hold more value ({worth}).', { many, worth }), side: value };
}

/** "The 12 largest of 11,466 positions hold 51% of the value." */
export function largestWords(s: PositionsSum): string {
  const l = s.largest!, n = countOf(s.n), share = pctOf(l.share);
  return l.positions.length === 1 ? t('The largest of {n} positions holds {share} of the value.', { n, share }) : t('The {k} largest of {n} positions hold {share} of the value.', { k: countOf(l.positions.length), n, share });
}
export const sidesWords = (long: number, short: number): string => [long ? tn(long, '{n} long', '{n} longs', { n: countOf(long) }) : '', short ? tn(short, '{n} short', '{n} shorts', { n: countOf(short) }) : ''].filter(Boolean).join(', ');
export const pickedWords = (p: Picked, unit: 'usd' | 'coin'): string => `${p.side > 0 ? t('Long') : t('Short')} · ${valueOf(p.value, unit)} · ${t('average entry {price}', { price: priceText(Math.round(p.price), 1) })}`;

/** A group's row: whose it is, then which side leads by value: "+PnL · shorts lead 1.90×". */
export function groupWords(name: string, g: { long: number; short: number }): string {
  if (!(g.long + g.short > 0)) return t('{group} · none here', { group: name });
  if (!g.short) return t('{group} · only longs', { group: name });
  if (!g.long) return t('{group} · only shorts', { group: name });
  const side = leans(g.long, g.short), many = ratio(g.long, g.short);
  return !side ? t('{group} · about even', { group: name }) : side > 0 ? t('{group} · longs lead {ratio}', { group: name, ratio: many }) : t('{group} · shorts lead {ratio}', { group: name, ratio: many });
}

/** A side's average entry, and how much of its value lies on the good side of its day's close (the two apart: a share beside a price read as a price's). */
export function entryWords(s: PositionsSum, side: 1 | -1): { average: string; share: string } | null {
  const e = side > 0 ? s.entries?.long : s.entries?.short;
  if (!e) return null;
  const price = priceText(Math.round(e.average), 1), average = side > 0 ? t('Longs\' average entry {price}', { price }) : t('Shorts\' average entry {price}', { price });
  if (e.ahead === null) return { average, share: '' };
  const share = pctOf(e.ahead), what = s.days > 1 ? 'each' : s.today !== null ? 'today' : 'day';
  return { average, share: side > 0
    ? what === 'each' ? t('{share} of the value below each day\'s close', { share }) : what === 'today' ? t('{share} of the value below the latest snapshot', { share }) : t('{share} of the value below the day\'s close', { share })
    : what === 'each' ? t('{share} of the value above each day\'s close', { share }) : what === 'today' ? t('{share} of the value above the latest snapshot', { share }) : t('{share} of the value above the day\'s close', { share }) };
}
export const heldWords = (s: HeldSum, side: 1 | -1): string => {
  const o = { open: countOf(s.open), seen: countOf(s.seen), share: pctOf(s.seen > 0 ? s.open / s.seen : 0) };
  if (!s.known) return side > 0 ? t('Longs: {open} of {seen}', o) : t('Shorts: {open} of {seen}', o);
  return side > 0 ? t('Longs: {open} of {seen} ({share})', o) : t('Shorts: {open} of {seen} ({share})', o);
};

/* ----------------------------------------------------------------- rail -- */

/**
 * The rail: the largest positions as pieces of one bar of all the value, largest first, each at its true width, while a piece is at least `minPx`
 * wide on a rail `width` px long and there are at most `max`; those left up to the half as one soft segment; then the rest of the value.
 */
export interface Rail { pieces: { at: Picked; share: number }[]; more: { n: number; share: number } | null; rest: number }
export function railOf(s: PositionsSum, width = 380, minPx = 5, max = 15): Rail | null {
  const l = s.largest, total = s.long.value + s.short.value;
  if (!l || !(total > 0)) return null;
  const pieces: Rail['pieces'] = [];
  for (const at of l.positions) { const share = at.value / total; if (pieces.length >= max || share * width < minPx) break; pieces.push({ at, share }); }
  const drawn = pieces.reduce((sum, p) => sum + p.share, 0), n = l.positions.length - pieces.length;
  return { pieces, more: n > 0 ? { n, share: Math.max(0, l.share - drawn) } : null, rest: Math.max(0, 1 - l.share) };
}
/** When each piece comes to full strength as the rail plays (ms from its start), the largest with the longest beat; the soft segment last. */
export function railBeats(shares: readonly number[], more: boolean, longest = 1_200): number[] {
  const root = shares.map(Math.sqrt), most = Math.max(...root, 1e-9), raw = root.map(r => 45 + 175 * r / most);
  if (more) raw.push(120);
  const sum = raw.reduce((a, b) => a + b, 0), k = sum > longest ? longest / sum : 1;
  let at = 0;
  return raw.map(ms => { const start = at; at += ms * k; return start; });
}

/* ----------------------------------------------------------- who closed -- */

export interface WhoClosedRowWords { name: string; share: number; size: string; usual: string; bold: boolean }
export interface WhoClosedWords {
  heading: string;
  /** Under a box, "All prices": the closes are every price's in those hours, not the box's. */
  tag: string;
  total: string;
  tone: 'buy' | 'sell';
  rows: readonly WhoClosedRowWords[];
  span: string;
}

/** What the Range panel's "Who closed?" section says for a qualifying move (pure, tested in tests/app-positions-range.test.mts). */
export function whoClosedWords(res: WhoClosedResult, coins: boolean, box = false): WhoClosedWords {
  const drop = res.side === 'long';
  const v = amount(coins ? res.totalCoin : res.total);
  const rows: WhoClosedRowWords[] = res.top.map(b => ({
    name: traderName(b.key),
    // Of everything that closed, the groups not named too: a bar half full is half of it.
    share: res.total > 0 ? Math.min(1, b.closed / res.total) : 0,
    size: amount(coins ? b.closedCoin : b.closed),
    usual: b.times !== null ? t('{n}× usual', { n: b.times.toFixed(1) }) : '',
    bold: b.times !== null && b.times >= 2,
  }));
  return {
    heading: drop ? t('Who closed during this drop') : t('Who closed during this rise'),
    tag: box ? t('All prices') : '',
    total: drop ? t('{v} of longs closed, by choice or by force', { v }) : t('{v} of shorts closed, by choice or by force', { v }),
    tone: drop ? 'sell' : 'buy',
    rows,
    span: spanClock(res.from, res.to),
  };
}

/**
 * Absolute open-to-close return across [t0, t1) read synchronously from the chart's held candles (`tfMs` each), or null when the held
 * candles do not cover both ends or are too coarse for it (under eight of them: their opens stand too far from its ends).
 */
export function candleMove(t0: number, t1: number, candles: readonly CandleRow[], tfMs: number, now = Date.now()): number | null {
  if (!(t1 > t0) || !(tfMs > 0) || t1 - t0 < 8 * tfMs || !candles.length) return null;
  const priceAt = (at: number, preferClose: boolean): { at: number; price: number } | null => {
    let lo = 0, hi = candles.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (candles[mid]![0] <= at) lo = mid + 1; else hi = mid; }
    let idx = lo - 1;
    if (preferClose && idx > 0 && candles[idx]![0] === at && candles[idx - 1]![0] + tfMs === at) idx--;
    if (idx < 0) return null;
    const c = candles[idx]!, start = c[0], end = start + tfMs;
    if (at < start || at > end) return null;
    const open = c[1], close = c[4];
    if (!(open > 0) || !(close > 0)) return null;
    const closeAt = end > now && now >= start ? now : end;
    if (at === start) return { at: start, price: open };
    if (at >= closeAt) return { at: closeAt, price: close };
    return at - start <= closeAt - at ? { at: start, price: open } : { at: closeAt, price: close };
  };
  const a = priceAt(t0, false), b = priceAt(t1, true);
  if (!a || !b || b.at <= a.at) return null;
  return Math.abs((b.price - a.price) / a.price);
}

/**
 * Absolute open-to-close return across [t0, t1), read synchronously from the Range panel's resolved price or the chart's held candles;
 * null when neither can read both ends of the selection.
 */
export function selectionPriceMove(
  sel: { t0: number; t1: number },
  price: { open: number; close: number } | null,
  candles: readonly CandleRow[],
  tfMs: number,
  now = Date.now(),
): number | null {
  if (price && price.open > 0 && price.close > 0) return Math.abs((price.close - price.open) / price.open);
  return candleMove(sel.t0, sel.t1, candles, tfMs, now);
}

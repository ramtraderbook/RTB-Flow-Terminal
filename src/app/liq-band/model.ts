/**
 * A stretch of prices selected on the level stripes or the columns beside the map (Karl, 2026-12-08: select the stripes or the column and get
 * "a beautiful pop-up tailored to this data type"): what would be set off as price walks through it, column by column. Pure; the pop-up and the
 * chart's highlight are `select.ts`.
 *
 * Everything is a walk from the price's side: a stretch above the price is entered at its foot, one below it at its top, and a stretch the price
 * is inside is two walks, up and down, never added together. The sums are the liquidation column's own (`standingBelow`), so the pop-up and the
 * column's reading at the pointer agree.
 */
import { standingBelow, type LiqLevels, type LiqStanding, type Taken } from '../liq-levels.ts';
import { groupName, kindName, type LiqCurve } from '../liq-view.ts';
import type { LiqGroup } from '../liq-url.ts';
import { levelsOrderSide, type OrderSide } from '../order-side.ts';
import { BALANCED_RATIO, ratioWords } from '../mirror.ts';
import { t, tn } from '../i18n.ts';

/** What a column holds: a kind of level, or the order book's resting orders. */
export type BandKind = LiqCurve | 'book';
/** One column as it is drawn: `group` is null for the order book. */
export interface BandColumn { key: string; kind: BandKind; group: LiqGroup | null }
/** What stands in a column: `usd` lays the picture out, `said` is in the page's units (units.ts). */
export interface BandRead { usd: LiqStanding; said: LiqStanding }

export type Way = 'up' | 'down';
/** One walk of price into the selection: entered at `near`, left at `far`. */
export interface Walk { way: Way; near: number; far: number }

/** The walks a selection is: one, or two where the price is inside it (the one up first). */
export function walksOf(lo: number, hi: number, price: number): Walk[] {
  if (!(hi > lo) || !(price > 0)) return [];
  if (price <= lo) return [{ way: 'up', near: lo, far: hi }];
  if (price >= hi) return [{ way: 'down', near: hi, far: lo }];
  return [{ way: 'up', near: price, far: hi }, { way: 'down', near: price, far: lo }];
}

/** The levels a walk meets: the array above the price going up, the one below it going down (liq-levels.ts). */
const arrayOf = (way: Way): 'long' | 'short' => way === 'up' ? 'short' : 'long';
/** What stands between two prices on a walk's side. */
export function between(s: LiqStanding, way: Way, a: number, b: number): number {
  const side = arrayOf(way);
  return Math.max(0, standingBelow(s, side, Math.max(a, b)) - standingBelow(s, side, Math.min(a, b)));
}
/** What a walk has met once it reached `at` (cut to the walk). */
export const metBy = (s: LiqStanding, w: Walk, at: number): number => between(s, w.way, w.near, within(w, at));
/** A price cut to a walk. */
export const within = (w: Walk, at: number): number => Math.min(Math.max(at, Math.min(w.near, w.far)), Math.max(w.near, w.far));
/** The price a share (0..1) of the walk along. */
export const along = (w: Walk, share: number): number => w.near + (w.far - w.near) * Math.min(1, Math.max(0, share));

/**
 * The steps a selection is read in (Karl, 2026-12-09: "per percentage step"): round distances from the price the selection was made at, one
 * size for every walk, the smallest of `STEP_PCTS` that gives at most `MAX_STEPS` steps over all the walks, never narrower than `MIN_BINS` of
 * the levels' bins. A step's inner edges lie on the bins' edges (the sums are given per bin: inside one they are only spread evenly), so a
 * step named "+1%" ends at the bin edge nearest it. The selection's own edges stay: a first or last step cut by them stays, unless it is under a
 * third of a step, when it joins its neighbour.
 */
export const STEP_PCTS: readonly number[] = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50];
export const MAX_STEPS = 8, MIN_BINS = 2;
/** Where a step ends: its price, and its distance from the price the steps are counted from in percent (the round one it is named by). */
export interface Edge { at: number; pct: number }
/** The edges of a walk's steps, from its near edge (first) to its far edge (last), `size` percent of `base` apart, inner ones on multiples of `bin`. */
export function stepEdges(w: Walk, base: number, size: number, bin = 0): Edge[] {
  const dir = w.way === 'up' ? 1 : -1, unit = base * size / 100, tiny = unit / 3, pct = (at: number): number => 100 * (at - base) / base;
  const out: Edge[] = [{ at: w.near, pct: pct(w.near) }];
  if (w.near === w.far) return out;
  if (!(unit > 0)) return [...out, { at: w.far, pct: pct(w.far) }];
  const snap = (at: number): number => bin > 0 ? Math.round(at / bin) * bin : at;
  // The first round distance past the near edge, then every step to the far one.
  let k = Math.floor((dir * (w.near - base)) / unit + 1e-9) + 1;
  for (;;) {
    const round = base + dir * k * unit, at = snap(round);
    if (dir * (at - w.far) >= 0 || dir * (round - w.far) >= 0) break;
    if (dir * (at - out[out.length - 1]!.at) >= tiny) out.push({ at, pct: dir * k * size });
    k++;
  }
  // A last piece too short to be a step joins the one before it.
  if (out.length > 1 && Math.abs(w.far - out[out.length - 1]!.at) < tiny) out.pop();
  out.push({ at: w.far, pct: pct(w.far) });
  return out;
}
/** The step size (percent of `base`) for these walks: see `STEP_PCTS`. `bin` is the levels' bin width in price. */
export function stepSize(walks: readonly Walk[], base: number, bin: number): number {
  if (!walks.length || !(base > 0)) return STEP_PCTS[STEP_PCTS.length - 1]!;
  const floor = bin > 0 ? 100 * MIN_BINS * bin / base : 0;
  for (const size of STEP_PCTS) {
    if (size < floor - 1e-12) continue;
    if (walks.reduce((n, w) => n + stepEdges(w, base, size, bin).length - 1, 0) <= MAX_STEPS) return size;
  }
  return STEP_PCTS[STEP_PCTS.length - 1]!;
}
/** What each step of a walk holds, and the running sum from the walk's near edge to each step's end. */
export function stepAmounts(s: LiqStanding, w: Walk, edges: readonly Edge[]): { at: number[]; upTo: number[] } {
  const at: number[] = [], upTo: number[] = [];
  for (let i = 1; i < edges.length; i++) { at.push(between(s, w.way, edges[i - 1]!.at, edges[i]!.at)); upTo.push(between(s, w.way, w.near, edges[i]!.at)); }
  return { at, upTo };
}
/** A distance from the price in percent as the steps name it: "+1%", "−0.25%", "0%" (two decimals at most). */
export function pctText(pct: number): string {
  const v = Math.round(pct * 100) / 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v))}%`;
}

/**
 * The table's columns of figures (Karl, 2026-12-09: take profits were never counted in the Liq + stops view): each group in the order its
 * columns came, its levels' columns (one a kind) and then its take profits once, from a column of its own where one was gathered, else from the
 * first of its columns that draws them beside its curve (`takes`). Everyone and a group are never added: each stays a column of its own.
 */
export interface TableCol { key: string; group: LiqGroup | null; kind: BandKind; source: string }
export function tableCols(cols: readonly { key: string; column: BandColumn; takes: boolean }[]): TableCol[] {
  const groups: (LiqGroup | null)[] = [];
  for (const c of cols) if (!groups.includes(c.column.group)) groups.push(c.column.group);
  return groups.flatMap(g => {
    const own = cols.filter(c => c.column.group === g), forced = own.filter(c => c.column.kind !== 'takes');
    const takes = own.find(c => c.column.kind === 'takes') ?? forced.find(c => c.takes && c.column.kind !== 'book');
    const out: TableCol[] = forced.map(c => ({ key: c.key, group: g, kind: c.column.kind, source: c.key }));
    if (takes) out.push({ key: `${takes.key}|tp`, group: g, kind: 'takes', source: takes.key });
    return out;
  });
}

/**
 * What one step says beyond its figures (Karl, 2026-12-09: every motion earns its place with a fact), for one group: `forced` its levels'
 * total, `takes` its take profits, `parts` its liquidations and stops apart where the column adds them up, `largest` the largest one known in
 * it. Amounts in dollars rank and share; `said` ones are written.
 */
export interface StepInput { kind: BandKind; forced: { usd: number; said: number } | null; takes: { usd: number; said: number } | null; parts: { liq: number; stops: number } | null; largest: BigOne | null }
/** A fact and how strong it is: 1 take profits outweigh, 2 one position holds half, 3 one part holds 70 %, 4 weaker forms of 2 and 3. */
export interface Fact { rank: 1 | 2 | 3 | 4; text: string; size: number }
export const ONE_HOLDS = 0.5, ONE_SHOWS = 0.25, PART_HOLDS = 0.7;
export function stepFact(s: StepInput, fmt: (said: number) => string, fmtPrice: (price: number) => string): Fact | null {
  const f = s.forced?.usd ?? 0, tp = s.takes?.usd ?? 0;
  if (s.kind === 'book' || !(f > 0) && !(tp > 0)) return null;
  // Take profits outweigh what is forced here, none forced included: the step trades the other way on balance.
  if (s.takes && s.forced && tp > f) {
    const v = { takes: fmt(s.takes.said), forced: fmt(s.forced.said) };
    const text = s.kind === 'liq' ? t('More take profits ({takes}) than liquidations ({forced})', v)
      : s.kind === 'stops' ? t('More take profits ({takes}) than stops ({forced})', v)
      : t('More take profits ({takes}) than liquidations and stops ({forced})', v);
    return { rank: 1, text, size: tp };
  }
  const one = s.largest && f > 0 ? s.largest.usd / f : 0, part = s.parts && f > 0 ? Math.max(s.parts.liq, s.parts.stops) / (s.parts.liq + s.parts.stops || 1) : 0;
  const oneText = (): string => {
    const v = { share: String(Math.min(100, Math.round(100 * one))), amount: fmt(s.largest!.said), price: fmtPrice(s.largest!.lo) };
    // The share's whole is named: of the step's liquidations (or stops), never of everything the step's row shows.
    return s.kind === 'liq' ? t("One position is {share}% of this step's liquidations: {amount} at {price}", v)
      : s.kind === 'both' ? t("One position or order is {share}% of this step's liquidations and stops: {amount} at {price}", v)
      : t("One order is {share}% of this step's stops: {amount} at {price}", v);
  };
  const partText = (): string => {
    const share = String(Math.round(100 * part));
    return s.parts!.stops >= s.parts!.liq ? t('Stops are {share}% of this step', { share }) : t('Liquidations are {share}% of this step', { share });
  };
  if (one >= ONE_HOLDS) return { rank: 2, text: oneText(), size: s.largest!.usd };
  if (part >= PART_HOLDS) return { rank: 3, text: partText(), size: f };
  if (s.parts && f > 0 && s.parts.liq + s.parts.stops > 0) return { rank: 4, text: partText(), size: f };
  if (one >= ONE_SHOWS) return { rank: 4, text: oneText(), size: s.largest!.usd };
  return null;
}
/** The fact said at rest over all the steps: the strongest of ranks 1 to 3 whose size reaches `floor`, the larger on a tie, with the step it is in;
 *  null where none is. */
export function restFact<T>(facts: readonly (readonly [T, Fact | null])[], floor = 0): readonly [T, Fact] | null {
  let best: readonly [T, Fact] | null = null;
  for (const [at, f] of facts) if (f && f.rank <= 3 && f.size >= floor && (!best || f.rank < best[1].rank || (f.rank === best[1].rank && f.size > best[1].size))) best = [at, f];
  return best;
}

/** What the orders a walk sets off do: the buy or the sell colour (order-side.ts; the book's asks sell and its bids buy). */
export const walkSide = (kind: BandKind, way: Way): OrderSide => kind === 'book' ? (way === 'up' ? 'sell' : 'buy') : levelsOrderSide(kind, arrayOf(way));

/** A column's running sum along a walk at `n` + 1 evenly spaced prices, from 0 where it is entered. */
export function curve(s: LiqStanding, w: Walk, n: number): Float64Array {
  const out = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) out[i] = metBy(s, w, along(w, i / n));
  return out;
}

/** One large position (or order) a walk meets: the $10 bin it sits in, its dollars and itself in the page's units. */
export interface BigOne { lo: number; hi: number; usd: number; said: number }
/** The largest of a walk: at most `BIG_ONES` of them, nearest the price first, out of `count` positions or orders, and the least share of the walk's dollars they hold (percent). */
export interface Big { ones: BigOne[]; count: number; share: number }
export const BIG_ONES = 3;

/**
 * The few positions that hold most of a walk's levels (Karl, 2026-12-08: the running sum alone says nothing the hover does not). A file gives
 * each bin's one largest, so these are the largest of the bins' largest: two large ones in one bin count once, hence "at least". Left out
 * are a bin the selection cuts or price has begun to take (its largest may be gone) and one whose largest is not known (`subtractLevels`). Null
 * where there is nothing to say: no more positions than would be named.
 */
export function bigOnes(levels: LiqLevels, taken: { long: Taken; short: Taken } | null, said: LiqLevels, s: LiqStanding, w: Walk): Big | null {
  const side = arrayOf(w.way), tops = side === 'long' ? levels.longTop : levels.shortTop, saidTops = side === 'long' ? said.longTop : said.shortTop, wallets = side === 'long' ? levels.longWallets : levels.shortWallets;
  const a = Math.min(w.near, w.far), b = Math.max(w.near, w.far), all: BigOne[] = [];
  let count = 0;
  for (let i = 0; i < levels.k.length; i++) {
    const lo = levels.k[i]! * levels.step, hi = lo + levels.step;
    if (hi <= a || lo >= b || (taken?.[side].frac[i] ?? 0) >= 1) continue;
    count += wallets[i]!;
    if (lo >= a && hi <= b && !((taken?.[side].frac[i] ?? 0) > 0) && tops[i]! > 0) all.push({ lo, hi, usd: tops[i]!, said: saidTops[i]! });
  }
  const total = between(s, w.way, w.near, w.far), ones = all.sort((x, y) => y.usd - x.usd).slice(0, BIG_ONES);
  if (!ones.length || count <= BIG_ONES || !(total > 0)) return null;
  const share = Math.min(100, Math.floor(100 * ones.reduce((n, x) => n + x.usd, 0) / total));
  return { ones: ones.sort((x, y) => w.way === 'up' ? x.lo - y.lo : y.lo - x.lo), count, share };
}
/**
 * The one largest position (or order) known inside a stretch of a walk, the largest of the bins' largest over whole bins price has not begun to
 * take (as `bigOnes`), with no lower limit on how many there are, and how many positions or orders the stretch holds (bins price has not wholly
 * taken, as `bigOnes` counts them).
 */
export function largestOne(levels: LiqLevels, taken: { long: Taken; short: Taken } | null, said: LiqLevels, w: Walk): { one: BigOne | null; count: number } {
  const side = arrayOf(w.way), tops = side === 'long' ? levels.longTop : levels.shortTop, saidTops = side === 'long' ? said.longTop : said.shortTop, wallets = side === 'long' ? levels.longWallets : levels.shortWallets;
  const a = Math.min(w.near, w.far), b = Math.max(w.near, w.far);
  let one: BigOne | null = null, count = 0;
  for (let i = 0; i < levels.k.length; i++) {
    const lo = levels.k[i]! * levels.step, hi = lo + levels.step, gone = taken?.[side].frac[i] ?? 0;
    if (hi <= a || lo >= b || gone >= 1) continue;
    count += wallets[i]!;
    if (lo < a || hi > b || gone > 0 || !(tops[i]! > 0)) continue;
    if (!one || tops[i]! > one.usd) one = { lo, hi, usd: tops[i]!, said: saidTops[i]! };
  }
  return { one, count };
}
/**
 * What a stretch with only a few positions says (Karl's brief: "a tiny two-position stretch must look designed"): how many, and the largest
 * known with its share. Null with none, or more than `BIG_ONES` (the concentration line says those).
 */
export function fewWords(kind: BandKind, count: number, one: BigOne | null, total: number, fmt: (said: number) => string, fmtPrice: (price: number) => string): string | null {
  if (kind === 'book' || count < 1 || count > BIG_ONES) return null;
  const n = String(count);
  if (!one || !(total > 0)) return kind === 'liq' ? tn(count, '{n} position here', '{n} positions here', { n }) : kind === 'both' ? tn(count, '{n} position or order here', '{n} positions and orders here', { n }) : tn(count, '{n} order here', '{n} orders here', { n });
  const v = { n, amount: fmt(one.said), price: fmtPrice(one.lo), share: String(Math.min(100, Math.round(100 * one.usd / total))) };
  if (count === 1) return kind === 'liq' ? t('One position here: {amount} at {price}', v) : kind === 'both' ? t('One position or order here: {amount} at {price}', v) : t('One order here: {amount} at {price}', v);
  return kind === 'liq' ? t('{n} positions here; the largest holds {share}%: {amount} at {price}', v)
    : kind === 'both' ? t('{n} positions and orders here; the largest holds {share}%: {amount} at {price}', v)
    : t('{n} orders here; the largest holds {share}%: {amount} at {price}', v);
}

/** What the large ones come to, in words. */
export function bigWords(kind: BandKind, big: Big): string {
  const v = { share: String(big.share), n: String(big.ones.length), total: big.count.toLocaleString('en-US') };
  return kind === 'liq' ? t('At least {share}% is in {n} of the {total} positions', v)
    : kind === 'both' ? t('At least {share}% is in {n} of the {total} positions and orders', v)
    : t('At least {share}% is in {n} of the {total} orders', v);
}

/** What a column is called beside the others: its group where they differ in it, its kind where they differ in that, both, or its kind alone. */
export function columnName(c: BandColumn, all: readonly BandColumn[]): string {
  if (c.kind === 'book') return t('Order book');
  const groups = new Set(all.map(x => x.group)), kinds = new Set(all.map(x => x.kind)), who = c.group ? groupName(c.group) : '';
  if (groups.size > 1 && kinds.size > 1) return `${who} · ${kindName(c.kind)}`;
  return groups.size > 1 ? who : kindName(c.kind);
}

/** What a walk sets off, in words, around the amount: what happens to it. */
export function metWords(kind: BandKind, way: Way): { before: string; after: string } {
  const up = way === 'up';
  const text = kind === 'book' ? (up ? t('{amount} of asks in the books') : t('{amount} of bids in the books'))
    : kind === 'takes' ? t('{amount} of take profits filled')
    : kind === 'stops' ? t('{amount} of stops triggered')
    : kind === 'both' ? (up ? t('{amount} of shorts liquidated or stopped out') : t('{amount} of longs liquidated or stopped out'))
    : up ? t('{amount} of shorts liquidated') : t('{amount} of longs liquidated');
  const at = text.indexOf('{amount}');
  return at < 0 ? { before: '', after: text } : { before: text.slice(0, at), after: text.slice(at + 8) };
}

/** One column's total on a walk. */
export interface Total { column: BandColumn; name: string; value: number }
/** A group's share of everyone's levels of the same kind, in percent, where both are there; else null. */
export function shareOfEveryone(x: Total, totals: readonly Total[]): number | null {
  const all = x.column.group === 'all' ? undefined : totals.find(o => o.column.group === 'all' && o.column.kind === x.column.kind);
  return all && all.value > 0 ? Math.min(100, Math.round(100 * x.value / all.value)) : null;
}
/**
 * What two columns say of each other, or '' where it would say nothing true: the +PnL and the −PnL traders, who are nobody in common, a ratio with the larger named first; kinds of one group the larger kind's lead.
 */
export function compareWords(totals: readonly Total[]): string {
  const held = totals.filter(x => x.value > 0);
  if (held.length < 2) return '';
  // A group beside everyone is inside it: its share is said on its own line (`shareOfEveryone`).
  if (held.length !== 2 || held.some(x => shareOfEveryone(x, held) !== null)) return '';
  const [a, b] = held[0]!.value >= held[1]!.value ? [held[0]!, held[1]!] : [held[1]!, held[0]!];
  const sameKind = a.column.kind === b.column.kind, sameGroup = a.column.group === b.column.group;
  if (!sameKind && !sameGroup) return '';
  // Liq + stops beside liquidations or stops alone holds the same levels twice.
  if (!sameKind && (a.column.kind === 'both' || b.column.kind === 'both') && a.column.kind !== 'takes' && b.column.kind !== 'takes') return '';
  if (a.value / b.value < BALANCED_RATIO) return t('About even');
  return t('{leader}: {ratio} as much as {other}', { leader: a.name, ratio: ratioWords(a.value, b.value), other: b.name });
}

/** The pop-up's preferred width from its table columns and groups, capped by available room beside the selection when a usable scroll table fits. */
export const POPUP_MIN_W = 372, POPUP_COL_W = 54, POPUP_BASE_W = 112, POPUP_GROUP_GAP = 6, POPUP_FIT_FLOOR = 320;
export function popupWidth(cols: number, groups: number, avail?: number): number {
  const desired = Math.max(POPUP_MIN_W, POPUP_BASE_W + POPUP_COL_W * Math.max(0, cols) + POPUP_GROUP_GAP * Math.max(0, groups - 1));
  return avail !== undefined && Number.isFinite(avail) && avail >= POPUP_FIT_FLOOR ? Math.min(desired, Math.floor(avail)) : desired;
}

/** The columns a drag across the chart crossed: every one whose width it touched, the one it began on always, each once. */
export function crossed<T extends { key: string; x0: number; x1: number }>(regions: readonly T[], a: number, b: number): T[] {
  const lo = Math.min(a, b), hi = Math.max(a, b), out: T[] = [];
  for (const r of regions) if (r.x1 > lo && r.x0 <= hi && !out.some(o => o.key === r.key)) out.push(r);
  return out;
}

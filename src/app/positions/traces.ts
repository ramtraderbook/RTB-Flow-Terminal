/**
 * The lines of an area (Karl, 2026-12-14: "select an area of +PnL circles and plot all the traces at once, with transparency"; designed with the
 * advisor, Astra and Neon on 2026-12-15). The Range tool's box on the map holds the circles drawn in it, of the traders shown (`membersIn`), as
 * they are drawn now: a position that closes stays drawn, so it stays one of them, and one found since joins. (Kept by keys, as first built, they
 * were lost where a file read again moved a circle: a day's lines put each one at its own first price and minute.) Each position followed until it
 * closed draws its line, as one circle's hover does (`traceOf`):
 * up to `FULL_UP_TO` each in full; more than that, each a thin line along its entry, as strong as its value (`alphaOf`), and the largest in full
 * over them (`fullOf`). `tracesSum` is what the Range panel says of them, `openWords` the words by the ring at the price now. Pure
 * (tests/app-positions-traces.test.mts).
 */
import { closedAt, placeOf, type Life, type PositionsDots } from './format.ts';
import { lifePath, type LifePath } from './life-path.ts';
import { isStale } from './life-words.ts';
import { dotShown, lowerBound, type PositionsGroup } from './model.ts';

/** The box dragged on the map: its whole minutes [t0, t1) and its prices [p0, p1). */
export interface TraceBox { t0: number; t1: number; p0: number; p1: number }
export interface Member { dots: PositionsDots; i: number }

/** A circle's key, for the run of its line under the pointer: when it was first seen, where it stands and its side (as a hovered circle's run is keyed). */
export const memberKey = (d: PositionsDots, i: number): string => `${d.t[i]}|${placeOf(d, i)}|${d.side[i]}`;

/** Whether a circle stands in `box`: first seen in its minutes and standing in its prices. */
export const inBox = (d: PositionsDots, i: number, box: TraceBox): boolean => { const at = placeOf(d, i); return d.t[i]! >= box.t0 && d.t[i]! < box.t1 && at >= box.p0 && at < box.p1; };
/** The circles drawn in `box`, of the traders `group` shows (the sets are already of the smallest size shown and up). */
export function membersIn(sets: readonly PositionsDots[], box: TraceBox, group: PositionsGroup): Member[] {
  const out: Member[] = [];
  for (const d of sets) for (let i = lowerBound(d.t, d.n, box.t0); i < d.n && d.t[i]! < box.t1; i++) if (dotShown(d, i, group) && inBox(d, i, box)) out.push({ dots: d, i });
  return out;
}

/** What a line is drawn to: the moment (the page's now), the price now (null: not known yet) and the price at a moment (null: not read yet). */
export interface TraceEnv { now: number; mark: number | null; priceThen: (t: number) => number | null }
/**
 * One member's line. `price`: where it ends, the price it closed at, or now, or when it was last seen (null: not known yet); `stale`: no longer
 * followed and not known to have closed, so it ends where it was last seen. `value`: what its circle is worth (its size on the map). `levels`: its
 * runs along its entry (`levelsOf`), what a thin line draws. `fixed`: it can no longer change (closed or no longer followed, its price known), so
 * it is built once for a set of circles; an open one is built again with the moment and the price. A position the trades follow that timed out
 * is never fixed unless it was let go: they may be known again with no file changed, and it is open again.
 */
export interface Trace { m: Member; life: Life; side: 1 | -1; value: number; path: LifePath; levels: Level[]; price: number | null; stale: boolean; fixed: boolean }

/** Its line, as a hovered circle draws it (`Positions.#follow`), or null for a position not followed (first seen before its day's lines were kept, or after them). */
export function traceOf(m: Member, env: TraceEnv, life: Life | null = m.dots.life?.(m.i) ?? null): Trace | null {
  if (!life) return null;
  const stale = isStale(life, env.now), shut = closedAt(life);
  const price = life.end ? life.end.price ?? (shut === null ? null : env.priceThen(shut)) : stale ? env.priceThen(life.asOf) : env.mark !== null && env.mark > 0 ? env.mark : null;
  const path = lifePath(life, { t: stale ? life.asOf : env.now, price, now: !stale }), fixed = life.end ? price !== null || shut === null : stale && price !== null && (life.stopped === true || !m.dots.live);
  return { m, life, side: life.side, value: m.dots.usd[m.i]!, path, levels: levelsOf(path), price, stale, fixed };
}
/** Why a circle of the box has no line: its day's lines are not read (or were never kept), or it was seen after the latest of them. */
export const noLineOf = (m: Member): 'late' | 'unread' => m.dots.life && m.dots.checked !== undefined && m.dots.t[m.i]! > m.dots.checked ? 'late' : 'unread';

/** Up to this many lines, each is drawn in full. */
export const FULL_UP_TO = 15;
/** Beyond that, those worth at least this share of the lines' value, the largest first, at most `LARGEST_MOST`, are. */
export const LARGEST_SHARE = 0.05;
export const LARGEST_MOST = 6;
/** The lines drawn in full: every one up to `FULL_UP_TO`, else the largest. */
export function fullOf(traces: readonly Trace[]): Set<Trace> {
  if (traces.length <= FULL_UP_TO) return new Set(traces);
  const total = traces.reduce((sum, tr) => sum + Math.max(0, tr.value), 0);
  return new Set([...traces].sort((a, b) => b.value - a.value).filter(tr => total > 0 && tr.value >= total * LARGEST_SHARE).slice(0, LARGEST_MOST));
}

/** A run along an entry, from `t0` to `t1` at `p`. */
export interface Level { t0: number; t1: number; p: number }
/** A thin line's runs along its entry: its line without the moves up and down (they would pile into columns). */
export function levelsOf(path: LifePath): Level[] {
  const out: Level[] = [], pts = path.points;
  for (let k = 1; k < pts.length; k++) { const a = pts[k - 1]!, b = pts[k]!; if (a.p === b.p && b.t > a.t) out.push({ t0: a.t, t1: b.t, p: a.p }); }
  return out;
}

/** Up to this many thin lines each keeps its strength; more fade by the square root of how many more, so where many sit together reads as a band, never a wall. */
export const THIN_CLEAR = 40;
export const thinFade = (n: number): number => n <= THIN_CLEAR ? 1 : Math.sqrt(THIN_CLEAR / n);
/** How many strengths thin lines are drawn in (each a path of its own), and the weakest and strongest. */
export const ALPHA_STEPS = 5;
const ALPHA_LO = 0.22, ALPHA_HI = 0.8;
/** A thin line's strength by its value, on a logarithm between the least (`lo`) and the most (`hi`) of the lines', in `ALPHA_STEPS` steps; a line worth nothing the weakest. */
export function alphaOf(value: number, lo: number, hi: number): number {
  const k = !(value > 0) ? 0 : !(hi > lo) || !(lo > 0) ? 1 : Math.min(1, Math.max(0, Math.log(value / lo) / Math.log(hi / lo)));
  return ALPHA_LO + (ALPHA_HI - ALPHA_LO) * Math.round(k * (ALPHA_STEPS - 1)) / (ALPHA_STEPS - 1);
}

export interface SideCount { long: number; short: number }
/**
 * What the panel says of a box's positions. `members`: the circles in it; `lines`: those followed; of the rest, `late` were seen after their day's
 * latest lines and `unread` have none (their day's lines not read, or never kept). Of the lines: `open` (and their `openCoins`, what they hold now)
 * and, at the price now (`mark`), those `under` water by their average entry (null with none open or no price); of the open, `checked` are known to
 * a check alone (not to their trades), the oldest to `checkedAt`: they may have closed since; `closed`, of them `heldMs` (the median time held, by
 * side, of those whose moment is known), `priced` (its moment and price known), `favour` (the price then past its average entry its way),
 * `unpriced` (the price at its moment still being read), `between` (closed between two checks hours apart: no moment, no price); `stale`, no
 * longer followed and not known to have closed.
 */
export interface TracesSum {
  members: number; lines: number; late: number; unread: number; open: SideCount; openCoins: SideCount; under: SideCount | null; mark: number | null;
  checked: number; checkedAt: number | null; closed: SideCount; priced: SideCount; favour: SideCount; heldMs: { long: number | null; short: number | null };
  unpriced: number; between: number; stale: number;
}
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
/** The box's figures: `members` its circles, `traces` the lines of those followed. */
export function tracesSum(members: readonly Member[], traces: readonly Trace[], mark: number | null): TracesSum {
  const side = (): SideCount => ({ long: 0, short: 0 }), open = side(), openCoins = side(), under = side(), closed = side(), priced = side(), favour = side();
  const held: { long: number[]; short: number[] } = { long: [], short: [] }, known = mark !== null && mark > 0, lined = new Set(traces.map(tr => tr.m));
  let late = 0, unread = 0, checked = 0, checkedAt: number | null = null, unpriced = 0, between = 0, stale = 0;
  for (const m of members) if (!lined.has(m)) { if (noLineOf(m) === 'late') late++; else unread++; }
  for (const tr of traces) {
    const s = tr.side > 0 ? 'long' : 'short', life = tr.life;
    if (!life.end) {
      if (tr.stale) { stale++; continue; }
      open[s]++; openCoins[s] += life.coins;
      if (!life.exact) { checked++; checkedAt = Math.min(checkedAt ?? Infinity, life.asOf); }
      if (known && (tr.side > 0 ? life.entry > mark! : life.entry < mark!)) under[s]++;
      continue;
    }
    closed[s]++;
    const shut = closedAt(life);
    if (shut === null) { between++; continue; }
    held[s].push(shut - life.t);
    if (tr.price === null) { unpriced++; continue; }
    priced[s]++;
    if (tr.side > 0 ? tr.price > life.entry : tr.price < life.entry) favour[s]++;
  }
  return {
    members: members.length, lines: traces.length, late, unread, open, openCoins, under: known && open.long + open.short > 0 ? under : null, mark: known ? mark : null, checked, checkedAt,
    closed, priced, favour, heldMs: { long: median(held.long), short: median(held.short) }, unpriced, between, stale,
  };
}

/**
 * An area as drawn: its lines, those in full, the rest thin each with its strength (`alphaOf` between the least and the most of the thin ones', all
 * `fade`d by their number), and its figures. Made once a second at most (`Positions.traces`): the overlay reads it at every frame.
 */
/** `at`: the moment the lines were made, where those still open end, at `sum.mark` (the ring at the price now goes there too). */
export interface AreaTraces { members: number; traces: Trace[]; full: Set<Trace>; thin: { tr: Trace; alpha: number }[]; fade: number; sum: TracesSum; at: number }
export function areaOf(members: readonly Member[], traces: Trace[], mark: number | null, at: number): AreaTraces {
  const full = fullOf(traces), rest = traces.filter(tr => !full.has(tr));
  let lo = Infinity, hi = 0;
  for (const tr of rest) if (tr.value > 0) { lo = Math.min(lo, tr.value); hi = Math.max(hi, tr.value); }
  return { members: members.length, traces, full, thin: rest.map(tr => ({ tr, alpha: alphaOf(tr.value, lo, hi) })), fade: thinFade(rest.length), sum: tracesSum(members, traces, mark), at };
}

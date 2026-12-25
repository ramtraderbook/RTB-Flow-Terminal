import { DAY, type Days } from './candles.ts';
import type { CostMap, LeftTable } from './data.ts';

/**
 * What a price means: how many coins would be in profit there, how often the coin closed under it, and for Bitcoin the coins that last moved there
 * with the days they did. Pure; tests/macro-here.test.mts.
 *
 * How many coins lie at a price is known by the week (CostMap), and how many of a day's coins have not moved since by the day (LeftTable), but not
 * at which price within its day each moved. The two are fitted to each other (traceOf): the count at a price stays the map's own, and which days
 * it came from is an estimate, said in round numbers. On Bitcoin's history the days' totals then differ from what is known of them by 3.4 %.
 */
export interface OnDay { readonly day: number; readonly coins: number }

/** The rows of the map whose price lies from `lo` to `hi`: at the least the one nearest its middle. */
export function rowsIn(cost: CostMap, lo: number, hi: number): [number, number] {
  const a = Math.max(0, Math.min(cost.rows - 1, Math.round(cost.row(lo)))), b = Math.max(a, Math.min(cost.rows - 1, Math.round(cost.row(hi)))); return [a, b];
}
/** The coins that had last moved in the rows `a` to `b` by `t`, all there were, and those that cost less than the price `p`, among them the ones that never had a price. */
export function weightAt(cost: CostMap, a: number, b: number, t: number, p: number, who: 'all' | 'old' = 'all'): { here: number; all: number; under: number } {
  const col = cost.columnAt(t); let here = 0, all = 0, under = 0; if (col < 0) return { here, all, under };
  all = under = cost.freeAt(col, who); for (let r = 0; r < cost.rows; r++) { const n = cost.coins(col, r, who); all += n; if (r >= a && r <= b) here += n; under += n * cost.under(r, p); } return { here, all, under };
}

/** The coins of each day that have not moved since, split over the rows of the map: cells by row, each a day and its coins there. */
export class Trace {
  constructor(readonly until: number, private readonly starts: Int32Array, private readonly day: Int32Array, private readonly coins: Float64Array, /** How far the days' own totals are from what was split (a share of all): how well the two sources agree. */ readonly off: number) {}
  /** The days with coins in the rows `a` to `b`, in no order. */
  days(a: number, b: number): OnDay[] {
    const sum = new Map<number, number>(); for (let k = this.starts[a] ?? 0, end = this.starts[b + 1] ?? this.day.length; k < end; k++) sum.set(this.day[k]!, (sum.get(this.day[k]!) ?? 0) + this.coins[k]!);
    return [...sum].filter(([, coins]) => coins > 0).map(([day, coins]) => ({ day, coins }));
  }
}
/**
 * The split. A day's coins can only lie in the rows it traded at; to start with they lie there as the coins of its week landed. Then rows and days
 * are scaled in turn until both add up to what is known of them, the rows last, so a row's days add up to what the column at the right shows.
 */
export function traceOf(days: Days, left: LeftTable, cost: CostMap, until = days.n): Trace | null {
  const m = left.dateAt(days.from + until * DAY), now = cost.columnAt(days.from + until * DAY); if (m < 0 || now < 0) return null;
  const shift = Math.round((days.from - left.from) / DAY), rows = cost.rows, first: number[] = [], row: number[] = [], n: number[] = [], of: number[] = [], own: number[] = [];
  for (let i = 0; i < until; i++) {
    const d = i + shift, total = d >= 0 && d < left.days ? left.left(d, m) : 0; if (!total) continue;
    const from = Math.max(0, cost.row(days.l[i]!)), to = Math.min(rows - 1, cost.row(days.h[i]!)), col = Math.min(cost.cols - 1, cost.columnAt(days.from + (i + 1) * DAY - 1) + 1); if (!(to >= from)) continue;
    let all = 0; const came: number[] = []; for (let r = from; r <= to; r++) { const v = Math.max(0, cost.coins(col, r) - (col > 0 ? cost.coins(col - 1, r) : 0)); came.push(v); all += v; }
    of.push(i); own.push(total); first.push(row.length); const least = all > 0 ? all * 0.02 / came.length : 1; for (let r = from; r <= to; r++) { row.push(r); n.push(total * (came[r - from]! + least) / (all + least * came.length)); }
  }
  first.push(row.length); const cells = Float64Array.from(n), at = Int32Array.from(row), want = new Float64Array(rows), have = new Float64Array(rows); if (!cells.length) return null; for (let r = 0; r < rows; r++) want[r] = cost.coins(now, r);
  let off = 0; for (let pass = 0; pass < 24; pass++) {
    if (pass) { off = 0; let all = 0; for (let k = 0; k < of.length; k++) { let sum = 0; for (let c = first[k]!; c < first[k + 1]!; c++) sum += cells[c]!; off += Math.abs(sum - own[k]!); all += own[k]!; if (sum > 0) { const by = own[k]! / sum; for (let c = first[k]!; c < first[k + 1]!; c++) cells[c]! *= by; } } off /= all || 1; }
    have.fill(0); for (let c = 0; c < cells.length; c++) have[at[c]!]! += cells[c]!; for (let c = 0; c < cells.length; c++) { const r = at[c]!; if (have[r]! > 0) cells[c]! *= want[r]! / have[r]!; }
  }
  // Turned about: by row, for a look-up under the pointer.
  const starts = new Int32Array(rows + 1), day = new Int32Array(cells.length), coins = new Float64Array(cells.length); for (let c = 0; c < cells.length; c++) starts[at[c]! + 1]!++; for (let r = 0; r < rows; r++) starts[r + 1]! += starts[r]!;
  const next = starts.slice(); for (let k = 0; k < of.length; k++) for (let c = first[k]!; c < first[k + 1]!; c++) { const to = next[at[c]!]!++; day[to] = of[k]!; coins[to] = cells[c]!; } return new Trace(until, starts, day, coins, off);
}

/** Where most of them moved: one day where it holds a third of them, else the stretch of days (none more than ten apart) that holds the most. */
export function mostOf(all: readonly OnDay[]): { from: number; to: number; share: number } | null {
  let sum = 0, best: OnDay | null = null; for (const q of all) { sum += q.coins; if (!best || q.coins > best.coins) best = q; } if (!best || !(sum > 0)) return null; if (best.coins >= sum / 3) return { from: best.day, to: best.day, share: best.coins / sum };
  let top = { from: 0, to: 0, coins: 0 }, run = { from: -1, to: -99, coins: 0 }; for (const q of [...all].sort((x, y) => x.day - y.day)) { if (q.day - run.to > 10) run = { from: q.day, to: q.day, coins: 0 }; run.to = q.day; run.coins += q.coins; if (run.coins > top.coins) top = { ...run }; }
  return { from: top.from, to: top.to, share: top.coins / sum };
}

/** How often it closed under a price, and the first day it closed at it or above (-1: never). */
export function closesAt(days: Days, p: number): { under: number; first: number } { let n = 0, first = -1; for (let i = 0; i < days.n; i++) { if (days.c[i]! < p) n++; else if (first < 0) first = i; } return { under: days.n ? n / days.n : 0, first }; }

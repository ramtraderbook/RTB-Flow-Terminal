import type { FlowPick } from '../size-history/chart-link.ts';

/**
 * The row of the flow column pointed at, as the map is told of it (Karl, 2026-12-15; pure, tests/app-cvd-rows.test.mts): all its orders over the part
 * of the column's window that the map shows. It is a pick of the same kind as a bar of Flow history (size-history/chart-link.ts), so the one lighter
 * there is lights it, and only one of the two is lit at a time.
 */

/** The column's window, whether it runs on with the clock, how many times as fast a replay that ends it plays (0: paused; null: none), and when the flow began where that is later than its start. */
export interface ColumnWindow { t0: number; t1: number; live: boolean; replay: number | null; since: number | null }
/** The stretch of it whose orders are lit: up to `end` now, and up to `to` as it is asked for (Infinity where the newest count). `whole`: it is the column's whole window. */
export interface RowStretch { from: number; end: number; to: number; whole: boolean }

/** By how much of its length a stretch may be short of the window and still be said to be all of it, and may move on before the row is another pick. */
const SLACK = 0.005;

/** The part of the column's window the map shows and the recording holds, or null: none of it. */
export function stretchOf(w: ColumnWindow, view: { t0: number; t1: number }): RowStretch | null {
  const from = Math.max(w.t0, view.t0, w.since ?? -Infinity), end = Math.min(w.t1, view.t1), slack = SLACK * (w.t1 - w.t0);
  if (!(end > from)) return null;
  // A replay's window ends a little later at every drawing: it is asked for a sixteenth of itself at a time or so, or two seconds' playing. The map draws
  // nothing past its moment, and no more than that is asked for: what has not happened yet would take the places of what has.
  const step = 2 ** Math.ceil(Math.log2(Math.max((end - from) / 16, (w.replay ?? 0) * 2_000)));
  return { from, end, to: view.t1 < w.t1 || (!w.live && view.t1 === w.t1) ? end : w.live ? Infinity : w.replay !== null ? Math.ceil(end / step) * step : end, whole: from <= w.t0 + slack && end >= w.t1 - slack };
}

/** What a row lights: the sizes and the markets it adds up. `orders` false: the recording does not keep those one by one. */
export interface RowSource { key: string; min: number; max: number; ids: readonly string[]; orders: boolean }

/**
 * The pick for a row: the one given last (`was`) while the row is the same and its window only moves on with the clock, or the map would list its
 * orders again at every drawing. Where the window stands now is in `row`, the one part of it that changes.
 */
export function rowPick(was: FlowPick | null, row: RowSource, at: RowStretch): FlowPick {
  const { from, end, whole } = at;
  if (was?.row && was.row.key === row.key && was.to === at.to && from >= was.from && from - was.from <= SLACK * (end - from)) { Object.assign(was.row, { start: from, end, whole }); return was; }
  return { kind: row.orders ? 'orders' : 'small', from: Math.floor(from), to: at.to, min: row.min, max: row.max, side: null, ids: row.ids, held: false, row: { key: row.key, start: from, end, whole } };
}

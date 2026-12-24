// RTB: point-of-control path between candles (pure). Consecutive exact POCs become segments; a missing POC, an
// incomplete candle or a missing candle breaks the path. Swift: no drawing, no texts.
import type { Bar } from '../types.ts';
import { valueOf } from '../value.ts';
import { candleExact, type SignalContext } from './common.ts';

export interface PocPoint {
  t: number;
  /** The candle's time span. */
  start: number;
  end: number;
  /** The POC row's low price. */
  low: number;
  /** The POC price: the middle of its row. */
  price: number;
  exact: boolean;
}

export interface PocSegment {
  from: PocPoint;
  to: PocPoint;
}

export interface PocPathResult {
  /** Every candle passed was closed and fully recorded. */
  exact: boolean;
  /** Every candle with rows, in time order (including approximate ones, marked `exact: false`). */
  points: PocPoint[];
  /** Segments joining consecutive exact POCs of consecutive candles; never through an incomplete or missing candle. */
  segments: PocSegment[];
}

/**
 * The POCs of a series of candles and the segments joining them. A candle with no rows has no point and breaks the path; a candle not
 * closed and fully recorded (forming, settling, any minute missing, or unknown coverage) keeps its point marked `exact: false` but never
 * joins a segment. Candles whose starts differ by more than `ctx.tfMs` (a missing candle) also break the path. Input order does not matter;
 * POC ties follow the footprint's first-busiest-row rule (`valueOf`).
 */
export function pocPathOf(bars: Iterable<Pick<Bar, 't' | 'rows' | 'minutes'>>, ctx: SignalContext): PocPathResult {
  const list = [...bars].sort((a, b) => a.t - b.t);
  const points: PocPoint[] = [];
  const segments: PocSegment[] = [];
  let allExact = true, last: PocPoint | null = null;
  for (const bar of list) {
    const exact = candleExact(bar, ctx);
    if (!exact) allExact = false;
    const value = valueOf(bar, ctx.step);
    if (!value) { last = null; continue; }
    const point: PocPoint = { t: bar.t, start: bar.t, end: bar.t + ctx.tfMs, low: value.pocLow, price: value.poc, exact };
    points.push(point);
    if (!exact) { last = null; continue; }
    if (last && last.t + ctx.tfMs === point.t) segments.push({ from: last, to: point });
    last = point;
  }
  return { exact: allExact, points, segments };
}

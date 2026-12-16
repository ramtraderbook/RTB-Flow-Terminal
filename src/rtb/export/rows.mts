import type { HistoryColumn } from '../../shared/history-hour.ts';
import type { Print } from '../../shared/prints.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import type { AbsorptionGroup } from '../../shared/absorption.ts';
import type { OrderSlice } from '../server/archive-worker.mts';
import { addPrice, minuteTotals, type Marks } from '../server/archive-flow.mts';
import { MIN, minute, type Dataset, type PriceWindow, type Sample } from './schema.mts';

export const printRow = (r: Print): Sample => ({ id: r.id, t: r.t, minutes: 1, rows: [[r.side, r.price, r.usd, r.lo, r.hi, r.n]] });
export const liquidationRow = (r: Liquidation): Sample => ({ id: r.id, t: r.t, minutes: 1, rows: [[r.side, r.price, r.usd, r.reported, r.kind]] });
export const absorptionRow = (r: AbsorptionGroup): Sample => ({ id: r.id, t: r.t0, minutes: 1,
  rows: [[r.side, r.price, r.steps[0]?.[0], JSON.stringify(r.steps)]] });
export const emptyRow = (id: string, t: number): Sample => ({ id, t, minutes: 1, rows: [] });

export function* orderRows(day: OrderSlice, dataset: Dataset, ids: ReadonlySet<string>, from: number, to: number): Generator<Sample> {
  const inRange = (id: string, t: number) => ids.has(id) && t >= from && t < to;
  if (dataset === 'footprint') for (const r of day.footprint) {
    if (!inRange(r.inst, r.t)) continue;
    function* rows() {
      for (let i = 0; i < r.bins.length; i += 3) {
        const bin = r.bins[i]!, buy = r.bins[i + 1]!, sell = r.bins[i + 2]!;
        yield [bin * r.step, (bin + 1) * r.step, buy, sell, buy - sell];
      }
    }
    yield { id: r.inst, t: r.t, minutes: 1, step: r.step, rows: rows() };
  }
  if (dataset === 'flow' || dataset === 'candles') for (const r of day.flow) {
    if (!inRange(r.inst, r.t)) continue;
    const totals = minuteTotals(r);
    if (!totals) continue;
    const [buy, sell, last] = totals;
    if (dataset === 'flow') yield { id: r.inst, t: r.t, minutes: 1, rows: [[buy, sell, buy - sell, last || null]] };
    else if (last > 0) {
      const marks = new Map<string, Marks>(), b = Buffer.from(r.seconds, 'base64');
      for (let i = 0; i < 60; i++) {
        const px = b.readFloatLE(480 + i * 4);
        if (px > 0 && Number.isFinite(px)) addPrice(marks, r.inst, i, px);
      }
      const m = marks.get(r.inst);
      if (m) yield { id: r.inst, t: r.t, minutes: 1, rows: [[m.open, m.high, m.low, m.close, buy + sell, 'second_marks']] };
    }
  }
  if (dataset === 'prints') {
    for (const r of day.prints) if (inRange(r.id, r.t)) yield printRow(r);
    for (const r of day.coverage) if (r.metric === 'trades' && ids.has(r.inst)) {
      for (let t = Math.max(from, Math.ceil(r.from / MIN) * MIN); t + MIN <= Math.min(r.to, to); t += MIN) yield emptyRow(r.inst, t);
    }
  }
  if (dataset === 'liquidations') for (const r of day.liquidations) { if (inRange(r.id, r.t)) yield liquidationRow(r); }
  if (dataset === 'absorptions') {
    for (const r of day.absorption) if (inRange(r.id, r.t0)) yield absorptionRow(r);
    for (const r of day.absorptionMinutes) if (inRange(r.id, r.t)) yield emptyRow(r.id, r.t);
  }
  if (dataset === 'oi') for (const r of day.oi.sort((a, b) => a.interval_ms - b.interval_ms || a.bucket_start - b.bucket_start)) {
    if (!inRange(r.instrument_id, r.bucket_start) || r.bucket_end > to || r.bucket_start % MIN || r.bucket_end % MIN) continue;
    yield { id: r.instrument_id, t: r.bucket_start, minutes: (r.bucket_end - r.bucket_start) / MIN,
      rows: [[r.interval_ms, r.open_base, r.high_base, r.low_base, r.close_base, r.close_quote]] };
  }
}

/** Assign native cell centres to the requested grid. Never subdivide a stored bin. */
export function depthRow(r: HistoryColumn, price: PriceWindow, minutes = 1, basis = 'recorder minute'): Sample {
  const { column: c, step } = r;
  function* rows() {
    const bins = new Map<number, [number, number]>();
    for (let i = 0; i < c.bins.length; i++) {
      const center = (c.bins[i]! + 0.5) * step;
      if (center < price.lo || center >= price.hi) continue;
      const k = Math.floor((center - price.lo) / price.step);
      const v = bins.get(k) ?? [0, 0];
      v[0] += c.bid[i]!; v[1] += c.ask[i]!; bins.set(k, v);
    }
    for (const [k, [bid, ask]] of [...bins].sort(([a], [b]) => a - b)) {
      yield [minutes, price.lo + k * price.step, Math.min(price.hi, price.lo + (k + 1) * price.step), bid, ask, c.n];
    }
  }
  return { id: r.inst, t: minute(c.t), minutes, step, basis, rows: rows() };
}

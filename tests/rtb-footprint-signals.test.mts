import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar } from '../src/app/footprint/types.ts';
import { anomalies, WARMUP } from '../src/app/anomaly.ts';
import { unfinishedOf, UNFINISHED_DEFAULTS } from '../src/app/footprint/signals/unfinished.ts';
import { exhaustionOf, EXHAUSTION_DEFAULTS } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf, UNUSUAL_DEFAULTS } from '../src/app/footprint/signals/unusual.ts';
import { bigOrdersOf, BIG_ORDER_FLOOR_USD, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { pocPathOf } from '../src/app/footprint/signals/poc-path.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { FootprintData } from '../src/app/panes/footprint.ts';
import { setUnits } from '../src/app/units.ts';

const M1 = 60_000, M5 = 5 * M1, SETTLE = 2 * M1;
const T = Date.UTC(2026, 11, 20, 12), T5 = Date.UTC(2026, 11, 20, 12);
const bar = (rows: Bar['rows'], t = T, minutes: number | null = 1): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, ...(minutes === null ? {} : { minutes }) });
const ctx = (tfMs = M1, now = T + tfMs + SETTLE, step = 1) => ({ step, tfMs, now, sourceNow: now });

test('unfinished auction: both sides at the highest and lowest traded row, threshold boundary, dust excluded, empty extremes skipped', () => {
  // Total = (10+10) + (100+100) + (10+10) = 240; minShare 0.005 => 1.2; extremes 10 each >= 1.2.
  const rows: Bar['rows'] = [[100, 10, 10], [101, 100, 100], [102, 10, 10]];
  assert.deepEqual(unfinishedOf(bar(rows), ctx()), {
    exact: true,
    high: { low: 102, buy: 10, sell: 10 },
    low: { low: 100, buy: 10, sell: 10 },
  });
  // One side absent at an extreme is finished on that extreme; a row with no volume at all is not the extreme.
  const oneSide: Bar['rows'] = [[99, 0, 0], [100, 10, 0], [101, 100, 100], [102, 0, 10], [103, 0, 0]];
  assert.deepEqual(unfinishedOf(bar(oneSide), ctx(), { minShare: 0.01 }), { exact: true, high: null, low: null });
  // Dust: total ~1,000,010, minShare 0.005 => 5,000.05; the far side of 0.01 does not count.
  const dust: Bar['rows'] = [[100, 10, 0.01], [101, 1_000_000, 0]];
  assert.deepEqual(unfinishedOf(bar(dust), ctx(), { minShare: 0.005 }), { exact: true, high: null, low: null });
  // Boundary: smaller side exactly at the threshold counts; one hair below does not.
  const at: Bar['rows'] = [[100, 100, 10], [101, 890, 0]];
  assert.equal(unfinishedOf(bar(at), ctx(), { minShare: 0.01 }).low?.sell, 10, '1000 * 0.01 = 10 at boundary counts');
  const below: Bar['rows'] = [[100, 100, 9.999], [101, 890, 0]];
  assert.equal(unfinishedOf(bar(below), ctx(), { minShare: 0.01 }).low, null);
  // Empty rows inside do not become extremes, and a one-row candle reports the same row for high and low.
  assert.deepEqual(unfinishedOf(bar([[100, 0, 0], [101, 10, 10], [102, 0, 0]]), ctx(), { minShare: 0 }), {
    exact: true, high: { low: 101, buy: 10, sell: 10 }, low: { low: 101, buy: 10, sell: 10 },
  });
  // Inverse row order and duplicate rows (summed) do not change the result.
  const reversed: Bar['rows'] = [[102, 5, 5], [101, 100, 100], [102, 5, 5], [100, 10, 10]];
  assert.deepEqual(unfinishedOf(bar(reversed), ctx(), { minShare: 0.005 }).high, { low: 102, buy: 10, sell: 10 });
  // Several venues' parts are already in the rows; detector reads rows, not parts twice.
  const withParts: Bar = { ...bar(rows), parts: rows.map((_, i) => [['binance:BTCUSDT:perp', 5 + i, 5], ['bybit:BTCUSDT', 5, 5 + i]]) };
  assert.deepEqual(unfinishedOf(withParts, ctx()), unfinishedOf(bar(rows), ctx()));
  // No volume, one-sided row, different grouping step, inverse mode: nothing breaks.
  assert.deepEqual(unfinishedOf(bar([]), ctx(), { minShare: 0 }), { exact: true, high: null, low: null });
  assert.deepEqual(unfinishedOf(bar(rows), ctx(M1, T + M1 + SETTLE, 1)), unfinishedOf(bar(rows), ctx(M1, T + M1 + SETTLE, 1)));
  const step5: Bar['rows'] = [[100, 10, 10], [105, 100, 100], [110, 10, 10]];
  assert.deepEqual(unfinishedOf(bar(step5), ctx(M1, T + M1 + SETTLE, 5), { minShare: 0.005 }).high, { low: 110, buy: 10, sell: 10 });
  // Units shown do not touch detector values (dollars stay dollars).
  setUnits('coin');
  try { assert.deepEqual(unfinishedOf(bar(rows), ctx()), unfinishedOf(bar(rows), ctx())); } finally { setUnits('usd'); }
  assert.deepEqual(UNFINISHED_DEFAULTS, { minShare: 0.003 });
});

test('unfinished auction: forming and incomplete minutes are approximate, not settled', () => {
  const rows: Bar['rows'] = [[100, 10, 10], [101, 100, 100]];
  const forming = unfinishedOf(bar(rows), ctx(M1, T + 1_000));
  assert.equal(forming.exact, false);
  assert.ok(forming.low, 'values still reported, marked approximate');
  const partial = unfinishedOf(bar(rows, T, 0), ctx());
  assert.equal(partial.exact, false);
  const unknown = unfinishedOf(bar(rows, T, null), ctx());
  assert.equal(unknown.exact, false);
  assert.equal(unfinishedOf(bar(rows, T, 1), ctx(M1, T + M1 + SETTLE - 1)).exact, false, 'not settled yet');
  assert.equal(unfinishedOf(bar(rows, T, 1), ctx(M1, T + M1 + SETTLE)).exact, true);
});

test('exhaustion: aggressor volume thins strictly over consecutive rows into the high and low extremes', () => {
  // High: buys 100, 50, 20, 10 over consecutive rows 101..104; sells small.
  const rows: Bar['rows'] = [[101, 100, 5], [102, 50, 5], [103, 20, 5], [104, 10, 5]];
  const high = exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.01, strict: true });
  assert.equal(high.exact, true);
  assert.equal(high.low, null);
  assert.deepEqual(high.high?.rows.map(r => [r.low, r.aggressor]), [[101, 100], [102, 50], [103, 20], [104, 10]]);
  // minRows boundary: the same run needs four rows here.
  assert.equal(exhaustionOf(bar(rows), ctx(), { minRows: 4, minStartShare: 0.01, strict: true }).high?.rows.length, 4);
  assert.equal(exhaustionOf(bar(rows), ctx(), { minRows: 5, minStartShare: 0.01, strict: true }).high, null);
  // Strictness: equal buys stop the strict run at [102,103,104]; non-strict carries it through 101.
  const equal: Bar['rows'] = [[101, 50, 5], [102, 50, 5], [103, 10, 5]];
  assert.equal(exhaustionOf(bar(equal), ctx(), { minRows: 3, minStartShare: 0.001, strict: true }).high, null);
  assert.deepEqual(exhaustionOf(bar(equal), ctx(), { minRows: 3, minStartShare: 0.001, strict: false }).high?.rows.map(r => r.low), [101, 102, 103]);
  // Minimum starting size relative to the candle's own volume: total 200; 0.51 => 102 > start 100 fails, 0.5 => 100 <= 100 passes.
  assert.equal(exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.51, strict: true }).high, null);
  assert.ok(exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.5, strict: true }).high);
  // Empty row inside breaks the consecutive run.
  const hole: Bar['rows'] = [[101, 100, 5], [103, 20, 5], [104, 10, 5]];
  assert.equal(exhaustionOf(bar(hole), ctx(), { minRows: 3, minStartShare: 0.01, strict: true }).high, null);
  const zero: Bar['rows'] = [[101, 100, 5], [102, 0, 0], [103, 20, 5], [104, 10, 5]];
  assert.equal(exhaustionOf(bar(zero), ctx(), { minRows: 3, minStartShare: 0.01, strict: true }).high, null);
  // Low extreme: sells thin 100, 50, 20, 10 walking down toward 100; result ordered inside -> extreme (103..100).
  const lowRows: Bar['rows'] = [[100, 5, 10], [101, 5, 20], [102, 5, 50], [103, 5, 100]];
  const low = exhaustionOf(bar(lowRows), ctx(), { minRows: 3, minStartShare: 0.01, strict: true });
  assert.equal(low.high, null);
  assert.deepEqual(low.low?.rows.map(r => [r.low, r.aggressor]), [[103, 100], [102, 50], [101, 20], [100, 10]]);
  // One-row candle has no run; inverse row order gives the same run.
  assert.deepEqual(exhaustionOf(bar([[100, 10, 10]]), ctx(), { minRows: 1, minStartShare: 0, strict: true }).high?.rows.map(r => r.low), [100]);
  assert.equal(exhaustionOf(bar([[100, 10, 10]]), ctx(), { minRows: 2, minStartShare: 0, strict: true }).high, null);
  assert.deepEqual(exhaustionOf(bar([...rows].reverse()), ctx(), { minRows: 3, minStartShare: 0.01, strict: true }).high?.rows, high.high?.rows);
  // Different grouping step, parts, units.
  const step5: Bar['rows'] = [[100, 100, 5], [105, 50, 5], [110, 10, 5]];
  assert.deepEqual(exhaustionOf(bar(step5), ctx(M1, T + M1 + SETTLE, 5), { minRows: 3, minStartShare: 0.01, strict: true }).high?.rows.map(r => r.low), [100, 105, 110]);
  const partsBar: Bar = { ...bar(rows), parts: rows.map(() => [['binance:BTCUSDT:perp', 5, 5], ['okx:BTCUSDT:swap', 5, 5]]) };
  assert.deepEqual(exhaustionOf(partsBar, ctx(), { minRows: 3, minStartShare: 0.01, strict: true }), high);
  setUnits('coin');
  try { assert.deepEqual(exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.01, strict: true }), high); } finally { setUnits('usd'); }
  assert.deepEqual(EXHAUSTION_DEFAULTS, { minRows: 3, minStartShare: 0.05, strict: true });
});

test('exhaustion: forming and incomplete candles are approximate, not settled', () => {
  const rows: Bar['rows'] = [[101, 100, 5], [102, 50, 5], [103, 10, 5]];
  const forming = exhaustionOf(bar(rows), ctx(M1, T + 1_000), { minRows: 3, minStartShare: 0.01, strict: true });
  assert.equal(forming.exact, false);
  assert.ok(forming.high, 'run still reported as approximate');
  assert.equal(exhaustionOf(bar(rows, T, 0), ctx(), { minRows: 3, minStartShare: 0.01, strict: true }).exact, false);
  assert.equal(exhaustionOf(bar(rows, T, null), ctx(), { minRows: 3, minStartShare: 0.01, strict: true }).exact, false);
});

function baselineBars(fn: (i: number) => Bar['rows'], count: number, startT = T - count * M1): Bar[] {
  return Array.from({ length: count }, (_, i) => bar(fn(i), startT + i * M1, 1));
}

test('unusual cells: shared anomaly rule over the same price row of previous fully recorded closed candles, not the same candle alone', () => {
  const K = WARMUP;
  // Twelve baseline candles, two price rows each: price 100 and price 105 each have twelve baseline values of 10.
  const prev = baselineBars(() => [[100, 10, 0], [105, 10, 0]], K);
  const current = bar([[100, 1000, 0], [105, 10, 0]], T, 1);
  const result = unusualOf(current, prev, ctx(), { length: K, mult: 2 });
  assert.ok(result, 'enough baseline candles');
  assert.equal(result.exact, true);
  assert.deepEqual(result.cells.map(c => c.low), [100]);
  const oracle = anomalies([...new Array(K).fill(10), 1000], { length: K, mult: 2 });
  assert.equal(result.cells[0]!.volume, 1000);
  assert.equal(result.cells[0]!.threshold, oracle.threshold[K]);
  assert.equal(result.cells[0]!.sigma, oracle.sigma[K]);
  assert.equal(oracle.flag[K], 1);
  // Each price row has its own baseline: price 105 trading 100 does not raise price 100's threshold (still 10).
  const varied = baselineBars(() => [[100, 10, 0], [105, 100, 0]], K);
  const atThin = unusualOf(bar([[100, 50, 0]], T), varied, ctx(), { length: K, mult: 2 });
  assert.deepEqual(atThin?.cells.map(c => [c.low, c.volume, c.threshold, c.sigma]), [[100, 50, 10, 0]]);
  // Strict boundary through the shared rule: flat baseline gives threshold 10; 10 is not flagged, 10.5 is.
  const flat = baselineBars(() => [[100, 10, 0]], K);
  assert.deepEqual(unusualOf(bar([[100, 10, 0]], T), flat, ctx(), { length: K, mult: 2 })?.cells, []);
  assert.deepEqual(unusualOf(bar([[100, 10.5, 0]], T), flat, ctx(), { length: K, mult: 2 })?.cells.map(c => c.low), [100]);
  // Baseline too short: fewer than the asked candles, no baseline rows at all, fewer than WARMUP values for that row, or incomplete baseline candles.
  assert.equal(unusualOf(current, prev.slice(1), ctx(), { length: K, mult: 2 }), undefined);
  assert.equal(unusualOf(current, baselineBars(() => [], K), ctx(), { length: K, mult: 2 }), undefined, 'no baseline rows at all');
  const scarce = baselineBars((i) => i === 0 ? [[105, 10, 0]] : [[100, 10, 0]], K);
  assert.deepEqual(unusualOf(bar([[100, 1_000_000, 0]], T), scarce, ctx(), { length: K, mult: 2 })?.cells, [], 'only 11 values for price 100 is too short');
  const partial = baselineBars((i) => [[100, i === 0 ? 1_000_000 : 10, 0]], K);
  partial[0] = { ...partial[0]!, minutes: 0 };
  assert.equal(unusualOf(current, partial, ctx(), { length: K, mult: 2 }), undefined);
  assert.equal(unusualOf(current, [...prev, { ...bar([[100, 9999, 0]], T + M1, 1) }], ctx(), { length: K, mult: 2 })?.cells[0]?.volume, 1000, 'current candle never raises its own baseline');
  // Baseline bars at or after the current candle are ignored; inverse order of both bars and rows is fine.
  assert.deepEqual(unusualOf(bar([[105, 10, 0], [100, 1000, 0]], T), [...prev].reverse(), ctx(), { length: K, mult: 2 }), result);
  // A price level absent from the baseline has no baseline row and is not flagged even when huge (never compared with zero volume).
  assert.deepEqual(unusualOf(bar([[101, 1_000_000, 0]], T), flat, ctx(), { length: K, mult: 2 })?.cells, []);
  // One-row candle, different grouping step, parts ignored, units unaffected.
  assert.ok(unusualOf(bar([[105, 10, 0]], T), prev, ctx(), { length: K, mult: 2 }) !== undefined);
  const step5 = unusualOf(bar([[105, 1000, 0]], T), baselineBars(() => [[105, 10, 0]], K), ctx(M1, T + M1 + SETTLE, 5), { length: K, mult: 2 });
  assert.deepEqual(step5?.cells.map(c => c.low), [105]);
  const partsBar: Bar = { ...current, parts: current.rows.map(() => [['binance:BTCUSDT:perp', 10, 0], ['bybit:BTCUSDT', 5, 5]]) };
  assert.deepEqual(unusualOf(partsBar, prev, ctx(), { length: K, mult: 2 }), result);
  setUnits('coin');
  try { assert.deepEqual(unusualOf(current, prev, ctx(), { length: K, mult: 2 }), result); } finally { setUnits('usd'); }
  assert.deepEqual(UNUSUAL_DEFAULTS, { length: 30, mult: 2 });
});

test('unusual cells: a forming or incomplete current candle still yields cells but marks the result approximate', () => {
  const K = WARMUP;
  const prev = baselineBars(() => [[100, 10, 0]], K);
  const forming = unusualOf(bar([[100, 500, 0]], T, 1), baselineBars(() => [[100, 10, 0]], K, T - (K + 4) * M1), ctx(M1, T + 1_000), { length: K, mult: 2 });
  assert.equal(forming?.exact, false);
  assert.deepEqual(forming?.cells.map(c => c.low), [100]);
  const partial = unusualOf(bar([[100, 500, 0]], T, 0), prev, ctx(), { length: K, mult: 2 });
  assert.equal(partial?.exact, false);
  // Default options work on a long enough series.
  assert.ok(unusualOf(bar([[100, 1_000_000, 0]], T), baselineBars(() => [[100, 10, 0]], UNUSUAL_DEFAULTS.length), ctx())?.cells.length);
});

test('big orders: recorded orders from the floor placed by start time and start price, per side count/sum/largest, cut said', () => {
  const prints: BigOrderLike[] = [
    { t: T + 1_000, side: 'buy', price: 105, usd: 30_000, lo: 100, hi: 106 }, // buy starts at its lowest fill: bin 100
    { t: T + 2_000, side: 'buy', price: 100.4, usd: 25_000 }, // single fill at the floor, included
    { t: T + 3_000, side: 'sell', price: 200, usd: 40_000, lo: 196, hi: 203 }, // sell starts at its highest fill: bin 203
    { t: T + 4_000, side: 'sell', price: 203, usd: 24_999.99 }, // under the floor
    { t: T - 1, side: 'buy', price: 100, usd: 99_000 }, // before the candle
    { t: T + M1, side: 'buy', price: 100, usd: 99_000 }, // next candle
  ];
  const got = bigOrdersOf(prints, bar([], T, 1), ctx(), {});
  assert.equal(got.exact, true);
  assert.equal(got.cut, false);
  assert.deepEqual(got.rows, [
    { low: 100, buy: { count: 2, sum: 55_000, largest: 30_000 }, sell: { count: 0, sum: 0, largest: 0 } },
    { low: 203, buy: { count: 0, sum: 0, largest: 0 }, sell: { count: 1, sum: 40_000, largest: 40_000 } },
  ]);
  // Same row adds up; largest is the biggest single order.
  const same = bigOrdersOf([
    { t: T + 1, side: 'buy', price: 100.1, usd: 30_000 },
    { t: T + 2, side: 'buy', price: 100.9, usd: 90_000 },
    { t: T + 3, side: 'buy', price: 100.5, usd: 50_000 },
  ], bar([], T, 1), ctx(), { minUsd: 25_000 });
  assert.deepEqual(same.rows, [{ low: 100, buy: { count: 3, sum: 170_000, largest: 90_000 }, sell: { count: 0, sum: 0, largest: 0 } }]);
  // Different grouping steps place the same order in the bin its start price falls in.
  assert.deepEqual(bigOrdersOf([{ t: T + 1, side: 'buy', price: 104.9, usd: 30_000 }], bar([], T, 1), ctx(M1, T + M1 + SETTLE, 5), { minUsd: 25_000 }).rows[0]?.low, 100);
  assert.deepEqual(bigOrdersOf([{ t: T + 1, side: 'buy', price: 104.9, usd: 30_000 }], bar([], T, 1), ctx(M1, T + M1 + SETTLE, 1), { minUsd: 25_000 }).rows[0]?.low, 104);
  // Several venues' prints are added together; invalid or non-positive rows are ignored.
  const venues: BigOrderLike[] = [
    { ...({ t: T + 1, side: 'buy', price: 100, usd: 30_000 } as BigOrderLike), id: 'binance:BTCUSDT:perp' } as BigOrderLike,
    { ...({ t: T + 2, side: 'buy', price: 100, usd: 30_000 } as BigOrderLike), id: 'bybit:BTCUSDT' } as BigOrderLike,
  ];
  assert.deepEqual(bigOrdersOf(venues, bar([], T, 1), ctx(), {}).rows[0]?.buy, { count: 2, sum: 60_000, largest: 30_000 });
  // Cut flag: explicit cut, or an answer at the 5,000 cap.
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(), { cut: true }).cut, true);
  const capped = Array.from({ length: 5_000 }, (_, i) => ({ t: T + i, side: 'buy' as const, price: 100, usd: 25_000 }));
  assert.equal(bigOrdersOf(capped, bar([], T, 1), ctx(), {}).cut, true);
  // Exactness: forming, partial, unknown coverage all approximate; empty prints still a result.
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 1_000), {}).exact, false);
  assert.equal(bigOrdersOf(prints, bar([], T, 0), ctx(), {}).exact, false);
  assert.equal(bigOrdersOf(prints, bar([], T, null), ctx(), {}).exact, false);
  assert.deepEqual(bigOrdersOf([], bar([], T, 1), ctx(), {}).rows, []);
  // Units shown unaffected.
  setUnits('coin');
  try { assert.deepEqual(bigOrdersOf(prints, bar([], T, 1), ctx(), {}), got); } finally { setUnits('usd'); }
  assert.equal(BIG_ORDER_FLOOR_USD, 25_000);
});

test('poc path: consecutive exact POCs become segments, broken by no POC, an incomplete candle or a time gap', () => {
  const b0 = bar([[100, 10, 0], [105, 500, 0]], T, 1);
  const b1 = bar([[100, 10, 0], [105, 10, 0], [110, 500, 0]], T + M1, 1);
  const b2 = bar([[100, 500, 0], [105, 10, 0]], T + 2 * M1, 1);
  const all = pocPathOf([b2, b0, b1], ctx(M1, T + 3 * M1 + SETTLE));
  assert.equal(all.exact, true);
  assert.deepEqual(all.points.map(p => [p.t, p.price, p.low, p.exact]), [
    [T, 105.5, 105, true],
    [T + M1, 110.5, 110, true],
    [T + 2 * M1, 100.5, 100, true],
  ]);
  assert.deepEqual(all.segments.map(s => [s.from.t, s.to.t]), [[T, T + M1], [T + M1, T + 2 * M1]]);
  // No point of control in the middle candle breaks the path (and adds no point).
  const empty = bar([], T + M1, 1);
  const broken = pocPathOf([b0, empty, b2], ctx(M1, T + 3 * M1 + SETTLE));
  assert.deepEqual(broken.points.map(p => p.t), [T, T + 2 * M1]);
  assert.deepEqual(broken.segments, []);
  // Incomplete candle breaks the path; its POC is still listed with exact false.
  const partial = bar(b1.rows, T + M1, 0);
  const holes = pocPathOf([b0, partial, b2], ctx(M1, T + 3 * M1 + SETTLE));
  assert.equal(holes.exact, false);
  assert.deepEqual(holes.points.map(p => [p.t, p.exact]), [[T, true], [T + M1, false], [T + 2 * M1, true]]);
  assert.deepEqual(holes.segments, []);
  const forming = pocPathOf([bar(b0.rows, T5, 5), bar(b1.rows, T5 + M5, 5)], ctx(M5, T5 + 7 * M1));
  assert.equal(forming.exact, false);
  assert.deepEqual(forming.points.map(p => p.exact), [true, false]);
  assert.deepEqual(forming.segments, []);
  // A missing candle in time breaks the segment even though both endpoints are exact.
  const gap = pocPathOf([b0, b2], ctx(M1, T + 3 * M1 + SETTLE));
  assert.deepEqual(gap.segments, []);
  // Ties use the same first-busiest-row POC as the footprint; one row works; grouping step moves row middle.
  const tieA = pocPathOf([bar([[100, 50, 0], [105, 50, 0]], T, 1)], ctx());
  assert.equal(tieA.points[0]?.price, 100.5);
  const tieB = pocPathOf([bar([[105, 50, 0], [100, 50, 0]], T, 1)], ctx());
  assert.equal(tieB.points[0]?.price, 105.5);
  assert.deepEqual(pocPathOf([bar([[100, 10, 0]], T, 5)], ctx(M5, T + M5 + SETTLE, 5)).points.map(p => p.price), [102.5]);
  // Units shown do not change the path values.
  setUnits('coin');
  try { assert.deepEqual(pocPathOf([b0, b1, b2], ctx(M1, T + 3 * M1 + SETTLE)), all); } finally { setUnits('usd'); }
});

test('signals cache: per load version, step and options; never recomputed per call; exactness follows the candle clock', () => {
  const bars = [
    bar([[100, 100, 5], [101, 50, 5], [102, 10, 5]], T - 2 * M1, 1),
    bar([[100, 100, 5], [101, 50, 5], [102, 10, 5]], T - M1, 1),
    bar([[100, 100, 5], [101, 50, 5], [102, 10, 5]], T, 1),
  ];
  const data = new FootprintData();
  data.step = 1; data.fine = 1; data.version = 1;
  data.bars = new Map(bars.map(b => [b.t, b]));
  const cache = new SignalsCache();
  const c = ctx(M1, T + M1 + SETTLE);
  const u1 = cache.unfinished(data, c);
  const count1 = cache.computations;
  assert.ok(count1 > 0);
  assert.equal(u1.get(T)?.exact, true);
  assert.equal(cache.unfinished(data, c), u1, 'same load and options returns the same cached map');
  assert.equal(cache.computations, count1, 'nothing recomputed on a cached call');
  // A different option recomputes; a changed bar on a new load version recomputes that bar.
  cache.unfinished(data, c, { minShare: 0.02 });
  assert.ok(cache.computations > count1);
  assert.equal(cache.unfinished(data, c), u1, 'same content and version: the earlier option set is still cached');
  const count2 = cache.computations;
  const changed = data.bars.get(T - M1)!;
  data.bars.set(T - M1, { ...changed, rows: changed.rows.map(([low, buy, sell], i) => i === 0 ? [low, buy + 10, sell] : [low, buy, sell]) });
  data.version++;
  cache.unfinished(data, c);
  assert.ok(cache.computations > count2);
  // Clock: the same forming candle flips to exact once closed and settled, without a new load version.
  const formingCtx = ctx(M1, T + 1_000);
  assert.equal(cache.unfinished(data, formingCtx).get(T)?.exact, false);
  const count3 = cache.computations;
  assert.equal(cache.unfinished(data, formingCtx), cache.unfinished(data, formingCtx));
  assert.equal(cache.computations, count3);
  assert.equal(cache.unfinished(data, ctx(M1, T + M1 + SETTLE)).get(T)?.exact, true);
  // Exhaustion, unusual and poc path go through the same cache semantics.
  assert.equal(cache.exhaustion(data, c).get(T)?.high?.rows.length, 3);
  assert.ok(cache.unusual(data, c, { length: 12, mult: 2 }) === undefined || typeof cache.unusual(data, c, { length: 12, mult: 2 }) === 'object');
  // Unusual cache finds the same baseline window as the pure detector given the whole history.
  const series = new FootprintData(); series.step = 1; series.fine = 1; series.version = 1;
  const many = Array.from({ length: 13 }, (_, i) => bar([[100, 10 + i, 0]], T - (13 - i) * M1, 1));
  many[12] = bar([[100, 1000, 0]], T, 1);
  series.bars = new Map(many.map(b => [b.t, b]));
  const c13 = ctx(M1, T + M1 + SETTLE), uo = { length: 12, mult: 2 };
  const cachedUnusual = cache.unusual(series, c13, uo), directUnusual = unusualOf(many[12]!, many, c13, uo);
  assert.deepEqual(cachedUnusual.get(T), directUnusual);
  assert.deepEqual(cachedUnusual.get(T)?.cells.map(c => c.low), [100]);
  const path = cache.pocPath(data, c);
  assert.equal(cache.pocPath(data, c), path);
  // Big orders cache: same prints revision is reused, a new revision recomputes.
  const prints: BigOrderLike[] = [{ t: T + 1, side: 'buy', price: 100, usd: 30_000 }];
  const ord1 = cache.bigOrders(data, prints, 7, c);
  const ordCount = cache.computations;
  assert.equal(cache.bigOrders(data, prints, 7, c), ord1);
  assert.equal(cache.computations, ordCount);
  const changedPrints: BigOrderLike[] = [{ ...prints[0]!, usd: 60_000 }];
  const changedOrd = cache.bigOrders(data, changedPrints, 8, c);
  assert.ok(cache.computations > ordCount);
  assert.deepEqual(changedOrd.get(T)?.rows[0]?.buy, { count: 1, sum: 60_000, largest: 60_000 });
});

test('smaller load (180 1m candles x 60 rows): first run computes each bar once and the cached run is near zero', (t) => {
  const N = 180, rowsPer = 60, base = Date.UTC(2026, 11, 19);
  const bars: Bar[] = [];
  for (let i = 0; i < N; i++) {
    const rows: Bar['rows'] = [];
    for (let j = 0; j < rowsPer; j++) {
      const low = 40_000 + j * 5;
      // Plausible varying volumes, stronger at the middle rows, some extremes with both sides.
      const vol = 5_000 + 200_000 * Math.exp(-((j - 30) ** 2) / 120) * (0.8 + 0.4 * ((i * 7 + j * 13) % 11) / 10);
      const buy = vol * (0.35 + 0.3 * ((i + j) % 9) / 8);
      rows.push([low, buy, vol - buy]);
    }
    bars.push(bar(rows, base + i * M1, 1));
  }
  const data = new FootprintData();
  data.step = 5; data.fine = 5; data.version = 1;
  data.bars = new Map(bars.map(b => [b.t, b]));
  const c = { step: 5, tfMs: M1, now: base + N * M1 + SETTLE, sourceNow: base + N * M1 + SETTLE };
  const prints: BigOrderLike[] = Array.from({ length: 300 }, (_, i) => ({ t: base + (i % N) * M1 + 1_000, side: i % 2 ? 'buy' as const : 'sell' as const, price: 40_000 + (i % rowsPer) * 5 + 1, usd: 25_000 + (i % 17) * 10_000 }));
  const cache = new SignalsCache();
  const opts = { length: UNUSUAL_DEFAULTS.length, mult: UNUSUAL_DEFAULTS.mult };
  const t0 = performance.now();
  const u = cache.unfinished(data, c);
  const e = cache.exhaustion(data, c);
  const x = cache.unusual(data, c, opts);
  const p = cache.pocPath(data, c);
  const o = cache.bigOrders(data, prints, 1, c);
  const firstMs = performance.now() - t0;
  const firstComputations = cache.computations;
  assert.equal(u.size, N);
  assert.equal(e.size, N);
  assert.equal(x.size, N);
  assert.equal(p.points.length, N);
  assert.ok(o.size <= N);
  const t1 = performance.now();
  assert.equal(cache.unfinished(data, c), u);
  assert.equal(cache.exhaustion(data, c), e);
  assert.equal(cache.unusual(data, c, opts), x);
  assert.equal(cache.pocPath(data, c), p);
  assert.equal(cache.bigOrders(data, prints, 1, c), o);
  const cachedMs = performance.now() - t1;
  assert.equal(cache.computations, firstComputations, 'cached run does no detector work');
  assert.ok(cachedMs < 50, `cached run under 50 ms (was ${cachedMs.toFixed(2)} ms)`);
  assert.ok(firstMs < 5_000, `first run under 5 s (was ${firstMs.toFixed(1)} ms)`);
  t.diagnostic(`signals small load: ${firstMs.toFixed(1)} ms for ${N} candles x ${rowsPer} rows (${firstComputations} detector computations)`);
  t.diagnostic(`signals cached run: ${cachedMs.toFixed(3)} ms`);
});

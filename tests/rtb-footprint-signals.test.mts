import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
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

test('unfinished auction: outer band both sides, threshold, dust, same-market rule, judged and resolution', () => {
  // Span bins 100..120 (band = outer 10% = 2 bins). High band bins 119,120: buy 40, sell 40; low band buy only.
  const rows: Bar['rows'] = [[100, 10, 0], [101, 10, 0], [110, 500, 0], [119, 20, 20], [120, 20, 20]];
  const got = unfinishedOf(bar(rows), ctx(), { minShare: 0.05 });
  assert.deepEqual(got, {
    exact: true, judged: true, partsChecked: false,
    high: { low: 120, buy: 40, sell: 40 }, low: null,
  });
  // Threshold boundary relative to the candle's total: total = 1 + 89 + 110 = 200, 5% = 10.00.
  const boundary: Bar['rows'] = [[100, 1, 0], [110, 89, 0], [120, 100, 10]];
  assert.deepEqual(unfinishedOf(bar(boundary), ctx(), { minShare: 0.05 }).high, { low: 120, buy: 100, sell: 10 });
  const below: Bar['rows'] = [[100, 1, 0], [110, 89, 0], [120, 100, 9.999]];
  assert.equal(unfinishedOf(bar(below), ctx(), { minShare: 0.05 }).high, null);
  // Dust: a $0.01 trade one row beyond the high is ignored by the extreme finder (same result with or without it).
  const dusted: Bar['rows'] = [...rows, [121, 0.01, 0]];
  assert.deepEqual(unfinishedOf(bar(dusted), ctx(), { minShare: 0.05 }), got);
  // Parts: both sides in the high band belong to one market at least once (else two venues' price offsets meet).
  const parts: Bar['parts'] = [
    [['a', 10, 0]], [['a', 10, 0]], [['a', 500, 0]],
    [['b', 0, 20]], [['a', 20, 0]],
  ];
  const split = unfinishedOf({ ...bar(rows), parts }, ctx(), { minShare: 0.05 });
  assert.equal(split.partsChecked, true);
  assert.equal(split.high, null, 'one venue buys, another sells: not an unfinished auction');
  const sameVenue: Bar['parts'] = [
    [['a', 10, 0]], [['a', 10, 0]], [['a', 500, 0]],
    [['b', 0, 20]], [['a', 20, 5]],
  ];
  assert.ok(unfinishedOf({ ...bar(rows), parts: sameVenue }, ctx(), { minShare: 0.05 }).high);
  // Coarse rows: band narrower than a row -> not judged, apart from judged-and-nothing-found.
  const coarse = unfinishedOf(bar([[100, 100, 100], [104, 100, 100], [108, 100, 100]]), ctx(), { minShare: 0.05 });
  assert.equal(coarse.judged, false);
  assert.equal(coarse.high, null);
  assert.equal(coarse.low, null);
  // One-row candle is judged on its row; empty rows are not extremes; a candle with no volume is judged and finds nothing.
  assert.deepEqual(unfinishedOf(bar([[101, 10, 10]]), ctx(), { minShare: 0 }), {
    exact: true, judged: true, partsChecked: false,
    high: { low: 101, buy: 10, sell: 10 }, low: { low: 101, buy: 10, sell: 10 },
  });
  assert.equal(unfinishedOf(bar([[100, 0, 0], [105, 0, 0]]), ctx()).high, null);
  // Duplicate bins add up; inverse row order is the same; grouping step and units do not change the detector's dollars.
  const dup: Bar['rows'] = [[110, 5, 5], [101, 100, 100], [110, 5, 5], [100, 10, 10]];
  assert.deepEqual(unfinishedOf(bar(dup), ctx(), { minShare: 0.005 }).high, unavailable(110, 10, 10));
  assert.deepEqual(unfinishedOf(bar([...rows].reverse()), ctx(), { minShare: 0.05 }), got);
  assert.deepEqual(unfinishedOf(bar(rows), ctx(M1, T + M1 + SETTLE, 5), { minShare: 0.05 }).judged, false);
  setUnits('coin');
  try { assert.deepEqual(unfinishedOf(bar(rows), ctx(), { minShare: 0.05 }), got); } finally { setUnits('usd'); }
  assert.deepEqual(UNFINISHED_DEFAULTS, { minShare: 0.05, bandShare: 0.1 });
});

function unavailable(low: number, buy: number, sell: number) {
  return { low, buy, sell };
}

test('unfinished auction: forming and incomplete minutes are approximate, not settled', () => {
  const rows: Bar['rows'] = [[100, 10, 10], [101, 100, 100]];
  assert.equal(unfinishedOf(bar(rows), ctx(M1, T + 1_000)).exact, false);
  assert.equal(unfinishedOf(bar(rows, T, 0), ctx()).exact, false);
  assert.equal(unfinishedOf(bar(rows, T, null), ctx()).exact, false);
  assert.equal(unfinishedOf(bar(rows, T, 1), ctx(M1, T + M1 + SETTLE - 1)).exact, false);
  assert.equal(unfinishedOf(bar(rows, T, 1), ctx(M1, T + M1 + SETTLE)).exact, true);
});

test('exhaustion: aggressive volume shrinks across equal outer bands, with resolution, dust, parts and options', () => {
  // Span bins 100..121 (21 bins): outer 15% = 3.15 bins, three bands of 1.05 bins.
  // High bands inside -> extreme: bin118 buy100, bin119 buy50, bins120+121 buy30 (factor 100/30 = 3.33).
  const rows: Bar['rows'] = [[100, 0, 1], [118, 100, 0], [119, 50, 0], [120, 20, 0], [121, 10, 0]];
  const got = exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.05, strict: true });
  assert.equal(got.exact, true);
  assert.equal(got.judged, true);
  assert.equal(got.partsChecked, false);
  assert.equal(got.low, null);
  assert.deepEqual(got.high?.rows.map(r => [r.low, r.aggressor]), [[118, 100], [119, 50], [120, 20], [121, 10]]);
  // Strictness: bin119 tied with bin118 stops strict but passes non-strict (factor still 5x).
  const tied: Bar['rows'] = [[100, 0, 1], [118, 100, 0], [119, 100, 0], [120, 10, 0], [121, 10, 0]];
  assert.equal(exhaustionOf(bar(tied), ctx(), { minRows: 3, minStartShare: 0.05, strict: true }).high, null);
  assert.ok(exhaustionOf(bar(tied), ctx(), { minRows: 3, minStartShare: 0.05, strict: false }).high);
  // Minimum shrink: bands 100 -> 50 -> 35 totals 100/35 < 3, null at default; minShrink 2 passes.
  const shallow: Bar['rows'] = [[100, 0, 1], [118, 100, 0], [119, 50, 0], [120, 25, 0], [121, 10, 0]];
  assert.equal(exhaustionOf(bar(shallow), ctx(), { minRows: 3, minStartShare: 0.05, strict: true }).high, null);
  assert.ok(exhaustionOf(bar(shallow), ctx(), { minRows: 3, minStartShare: 0.05, strict: true, minShrink: 2 }).high);
  // Starting share boundary: total 181; .55 -> 99.55 passes, .56 -> 101.36 fails.
  assert.ok(exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.55, strict: true }).high);
  assert.equal(exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.56, strict: true }).high, null);
  // Too coarse to resolve a band -> not judged.
  const coarse = exhaustionOf(bar([[100, 100, 0], [105, 50, 0], [110, 20, 0]]), ctx(), {});
  assert.equal(coarse.judged, false);
  assert.equal(coarse.high, null);
  assert.equal(exhaustionOf(bar([[100, 100, 100]]), ctx(), {}).judged, false);
  // Dust: a $0.01 trade one row beyond the high never sets the extreme or changes the run.
  assert.deepEqual(exhaustionOf(bar([...rows, [122, 0.01, 0]]), ctx(), { minRows: 3, minStartShare: 0.05, strict: true }), got);
  // Parts: flat venue volumes ending a row apart (150, 100, 50) make the aggregate run but no venue thins across all bands.
  const flatParts: Bar['parts'] = [
    [['low', 0, 1]],
    [['a', 100, 0], ['b', 50, 0]],
    [['b', 50, 0], ['c', 50, 0]],
    [],
    [['c', 50, 0]],
  ];
  const flatRows: Bar['rows'] = [[100, 0, 1], [118, 150, 0], [119, 100, 0], [120, 0, 0], [121, 50, 0]];
  const flat = exhaustionOf({ ...bar(flatRows), parts: flatParts }, ctx(), { minRows: 3, minStartShare: 0.05, strict: true });
  assert.equal(flat.partsChecked, true);
  assert.equal(flat.high, null, 'no venue holds the shrinking: only price offsets between venues');
  // Same aggregate run with venue A thinning through all three bands passes the majority test.
  const honestParts: Bar['parts'] = [
    [['low', 0, 1]],
    [['a', 150, 0]],
    [['a', 100, 0]],
    [],
    [['a', 50, 0]],
  ];
  const honest = exhaustionOf({ ...bar(flatRows), parts: honestParts }, ctx(), { minRows: 3, minStartShare: 0.05, strict: true });
  assert.equal(honest.partsChecked, true);
  assert.ok(honest.high);
  // Inverse row order gives the same run; step 5 bins consolidate rows; units unchanged.
  assert.deepEqual(exhaustionOf(bar([...rows].reverse()), ctx(), { minRows: 3, minStartShare: 0.05, strict: true }), got);
  assert.deepEqual(exhaustionOf(bar(rows), ctx(M1, T + M1 + SETTLE, 5), { minRows: 3, minStartShare: 0.05, strict: true }).judged, false);
  setUnits('coin');
  try { assert.deepEqual(exhaustionOf(bar(rows), ctx(), { minRows: 3, minStartShare: 0.05, strict: true }), got); } finally { setUnits('usd'); }
  assert.deepEqual(EXHAUSTION_DEFAULTS, { minRows: 3, minStartShare: 0.05, strict: true, zoneShare: 0.15, minShrink: 3 });
});

test('exhaustion: forming and incomplete candles are approximate, not settled', () => {
  const rows: Bar['rows'] = [[100, 0, 1], [118, 100, 0], [119, 50, 0], [121, 10, 0]];
  assert.equal(exhaustionOf(bar(rows), ctx(M1, T + 1_000), {}).exact, false);
  assert.equal(exhaustionOf(bar(rows, T, 0), ctx(), {}).exact, false);
  assert.equal(exhaustionOf(bar(rows, T, null), ctx(), {}).exact, false);
});

function baselineBars(fn: (i: number) => Bar['rows'], count: number, startT = T - count * M1): Bar[] {
  return Array.from({ length: count }, (_, i) => bar(fn(i), startT + i * M1, 1));
}

test('unusual cells: compared with recent rows, new prices judged, time-limited baseline, shared anomaly arithmetic', () => {
  const K = 12;
  const prev = baselineBars(() => [[100, 10, 0], [105, 20, 0]], K);
  const current = bar([[100, 10, 0], [200, 1000, 0]], T, 1);
  const result = unusualOf(current, prev, ctx(), { length: K, mult: 2 });
  assert.ok(result);
  const values = prev.flatMap(() => [10, 20]);
  const oracle = anomalies([...values, 1000], { length: values.length, mult: 2 });
  assert.equal(oracle.flag[values.length], 1);
  assert.deepEqual(result.cells.map(c => c.low), [200], 'a brand-new price row is judged against recent rows');
  assert.equal(result.cells[0]!.threshold, oracle.threshold[values.length]);
  assert.equal(result.cells[0]!.sigma, oracle.sigma[values.length]);
  // The threshold comes from all rows of the recent candles, not only the same price.
  const flat = baselineBars(() => [[100, 10, 0]], K);
  assert.deepEqual(unusualOf(bar([[100, 10, 0]], T), flat, ctx(), { length: K, mult: 2 })?.cells, []);
  assert.deepEqual(unusualOf(bar([[100, 10.5, 0]], T), flat, ctx(), { length: K, mult: 2 })?.cells.map(c => c.low), [100]);
  // Too few baseline candles or rows -> undefined (not judged).
  assert.equal(unusualOf(current, prev.slice(1), ctx(), { length: K, mult: 2 }), undefined);
  assert.equal(unusualOf(current, baselineBars(() => [], K), ctx(), { length: K, mult: 2 }), undefined);
  const incomplete = [...prev];
  incomplete[0] = { ...incomplete[0]!, minutes: 0 };
  assert.equal(unusualOf(current, incomplete, ctx(), { length: K, mult: 2 }), undefined, 'incomplete baseline candle is not used');
  // A 1,000-candle hole leaves no recent baseline: old bars are outside twice the baseline span.
  const old = baselineBars(() => [[100, 10, 0]], K, T - (K + 1000) * M1);
  assert.equal(unusualOf(bar([[100, 500, 0]], T), old, ctx(), { length: K, mult: 2 }), undefined);
  // A bar inside the doubled span still counts; once its age passes it, it drops out.
  const early = baselineBars(() => [[100, 10, 0]], K, T - (K + 11) * M1);
  assert.ok(unusualOf(bar([[100, 500, 0]], T), early, ctx(), { length: K, mult: 2 }));
  const tooLate = baselineBars(() => [[100, 10, 0]], K, T - (2 * K + 1) * M1);
  assert.equal(unusualOf(bar([[100, 500, 0]], T), tooLate, ctx(), { length: K, mult: 2 }), undefined);
  // Current candle never enters its own baseline; future bars ignored; inverse bar and row order still judged.
  assert.equal(unusualOf(bar([[100, 9999, 0]], T + M1), prev, ctx(), { length: K, mult: 2 })?.cells[0]?.low, 100);
  const rev = [...prev].reverse();
  assert.deepEqual(unusualOf(bar([[200, 1000, 0], [100, 10, 0]], T), rev, ctx(), { length: K, mult: 2 }), result);
  // Forming current candle still yields cells with exact false (previous candles are settled, the current one is not).
  const prev5 = Array.from({ length: K }, (_, i) => bar([[100, 10, 0], [105, 20, 0]], T - (K - i) * M5, 5));
  const forming = unusualOf(current, prev5, ctx(M5, T + 4 * M1 + 30_000), { length: K, mult: 2 });
  assert.equal(forming?.exact, false);
  assert.deepEqual(forming?.cells.map(c => c.low), [200]);
  const withParts: Bar = { ...current, parts: current.rows.map(() => [['a', 5, 0], ['b', 5, 0]]) };
  assert.deepEqual(unusualOf(withParts, prev, ctx(), { length: K, mult: 2 }), result);
  setUnits('coin');
  try { assert.deepEqual(unusualOf(current, prev, ctx(), { length: K, mult: 2 }), result); } finally { setUnits('usd'); }
  assert.deepEqual(UNUSUAL_DEFAULTS, { length: 30, mult: 3.5 });
});

test('unusual cells: defaults work after enough recent candles and forming candle is approximate', () => {
  const K = UNUSUAL_DEFAULTS.length;
  const prev = baselineBars(() => [[100, 10, 0]], K);
  const current = bar([[100, 1_000_000, 0]], T, 1);
  assert.ok(unusualOf(current, prev, ctx())?.cells.length);
  const prev5 = Array.from({ length: K }, (_, i) => bar([[100, 10, 0]], T - (K - i) * M5, 5));
  const forming = unusualOf(bar([[100, 1_000_000, 0]], T, 5), prev5, ctx(M5, T + 4 * M1 + 30_000));
  assert.equal(forming?.exact, false);
  assert.ok(forming?.cells.length);
});

test('big orders: floor, start price row, cut required, replay clock cutoff, exactness and units', () => {
  const prints: BigOrderLike[] = [
    { t: T + 1_000, side: 'buy', price: 105, usd: 30_000, lo: 100, hi: 106 },
    { t: T + 2_000, side: 'buy', price: 100.4, usd: 25_000 },
    { t: T + 3_000, side: 'sell', price: 200, usd: 40_000, lo: 196, hi: 203 },
    { t: T + 4_000, side: 'sell', price: 203, usd: 24_999.99 },
    { t: T - 1, side: 'buy', price: 100, usd: 99_000 },
    { t: T + M1, side: 'buy', price: 100, usd: 99_000 },
  ];
  const got = bigOrdersOf(prints, bar([], T, 1), ctx(), { cut: false });
  assert.equal(got.exact, true);
  assert.equal(got.cut, false);
  assert.deepEqual(got.rows, [
    { low: 100, buy: { count: 2, sum: 55_000, largest: 30_000 }, sell: { count: 0, sum: 0, largest: 0 } },
    { low: 203, buy: { count: 0, sum: 0, largest: 0 }, sell: { count: 1, sum: 40_000, largest: 40_000 } },
  ]);
  // Replay: orders after ctx.now are ignored (at ctx.now included).
  const before = bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 2_500), { cut: false });
  assert.deepEqual(before.rows.map(r => r.low), [100]);
  assert.equal(before.rows[0]?.buy.count, 2, 'both buys are before now, the 3.0 s sell is not');
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 3_000), { cut: false }).rows.length, 2);
  // Same row adds up; largest is the largest single order; step moves the start price's bin.
  const same = bigOrdersOf([
    { t: T + 1, side: 'buy', price: 100.1, usd: 30_000 },
    { t: T + 2, side: 'buy', price: 100.9, usd: 90_000 },
    { t: T + 3, side: 'buy', price: 100.5, usd: 50_000 },
  ], bar([], T, 1), ctx(), { cut: false, minUsd: 25_000 });
  assert.deepEqual(same.rows, [{ low: 100, buy: { count: 3, sum: 170_000, largest: 90_000 }, sell: { count: 0, sum: 0, largest: 0 } }]);
  assert.equal(bigOrdersOf([{ t: T + 1, side: 'buy', price: 104.9, usd: 30_000 }], bar([], T, 1), ctx(M1, T + M1 + SETTLE, 5), { cut: false, minUsd: 25_000 }).rows[0]?.low, 100);
  assert.equal(bigOrdersOf([{ t: T + 1, side: 'buy', price: 104.9, usd: 30_000 }], bar([], T, 1), ctx(M1, T + M1 + SETTLE, 1), { cut: false, minUsd: 25_000 }).rows[0]?.low, 104);
  // Cut is the caller's word, never guessed from prints.length after filtering: 5,000 prints outside the candle say cut false.
  const outside = Array.from({ length: 5_000 }, (_, i) => ({ t: T - M1 + i, side: 'sell' as const, price: 200, usd: 25_000 }));
  assert.equal(bigOrdersOf(outside, bar([], T, 1), ctx(), { cut: false }).cut, false);
  assert.equal(bigOrdersOf(outside, bar([], T, 1), ctx(), { cut: true }).cut, true);
  // Several venues' prints add together.
  const venues: BigOrderLike[] = [
    { t: T + 1, side: 'buy', price: 100, usd: 30_000 },
    { t: T + 2, side: 'buy', price: 100, usd: 30_000 },
  ];
  assert.deepEqual(bigOrdersOf(venues, bar([], T, 1), ctx(), { cut: false }).rows[0]?.buy, { count: 2, sum: 60_000, largest: 30_000 });
  // Exactness: forming, partial, unknown coverage all approximate; empty prints still a result.
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 1_000), { cut: false }).exact, false);
  assert.equal(bigOrdersOf(prints, bar([], T, 0), ctx(), { cut: false }).exact, false);
  assert.equal(bigOrdersOf(prints, bar([], T, null), ctx(), { cut: false }).exact, false);
  assert.deepEqual(bigOrdersOf([], bar([], T, 1), ctx(), { cut: false }).rows, []);
  setUnits('coin');
  try { assert.deepEqual(bigOrdersOf(prints, bar([], T, 1), ctx(), { cut: false }), got); } finally { setUnits('usd'); }
  assert.equal(BIG_ORDER_FLOOR_USD, 25_000);
  // @ts-expect-error cut is required
  void bigOrdersOf(prints, bar([], T, 1), ctx(), {});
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
  const empty = bar([], T + M1, 1);
  const broken = pocPathOf([b0, empty, b2], ctx(M1, T + 3 * M1 + SETTLE));
  assert.deepEqual(broken.points.map(p => p.t), [T, T + 2 * M1]);
  assert.deepEqual(broken.segments, []);
  const partial = bar(b1.rows, T + M1, 0);
  const holes = pocPathOf([b0, partial, b2], ctx(M1, T + 3 * M1 + SETTLE));
  assert.equal(holes.exact, false);
  assert.deepEqual(holes.points.map(p => [p.t, p.exact]), [[T, true], [T + M1, false], [T + 2 * M1, true]]);
  assert.deepEqual(holes.segments, []);
  const forming = pocPathOf([bar(b0.rows, T5, 5), bar(b1.rows, T5 + M5, 5)], ctx(M5, T5 + 7 * M1));
  assert.equal(forming.exact, false);
  assert.deepEqual(forming.points.map(p => p.exact), [true, false]);
  assert.deepEqual(forming.segments, []);
  const gap = pocPathOf([b0, b2], ctx(M1, T + 3 * M1 + SETTLE));
  assert.deepEqual(gap.segments, []);
  const tieA = pocPathOf([bar([[100, 50, 0], [105, 50, 0]], T, 1)], ctx());
  assert.equal(tieA.points[0]?.price, 100.5);
  const tieB = pocPathOf([bar([[105, 50, 0], [100, 50, 0]], T, 1)], ctx());
  assert.equal(tieB.points[0]?.price, 105.5);
  assert.deepEqual(pocPathOf([bar([[100, 10, 0]], T, 5)], ctx(M5, T + M5 + SETTLE, 5)).points.map(p => p.price), [102.5]);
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
  cache.unfinished(data, c, { minShare: 0.02 });
  assert.ok(cache.computations > count1);
  assert.equal(cache.unfinished(data, c), u1, 'same content and version: the earlier option set is still cached');
  const count2 = cache.computations;
  const changed = data.bars.get(T - M1)!;
  data.bars.set(T - M1, { ...changed, rows: changed.rows.map(([low, buy, sell], i) => i === 0 ? [low, buy + 10, sell] : [low, buy, sell]) });
  data.version++;
  cache.unfinished(data, c);
  assert.ok(cache.computations > count2);
  const formingCtx = ctx(M1, T + 1_000);
  assert.equal(cache.unfinished(data, formingCtx).get(T)?.exact, false);
  const count3 = cache.computations;
  assert.equal(cache.unfinished(data, formingCtx), cache.unfinished(data, formingCtx));
  assert.equal(cache.computations, count3);
  assert.equal(cache.unfinished(data, ctx(M1, T + M1 + SETTLE)).get(T)?.exact, true);
  assert.equal(cache.exhaustion(data, c).get(T)?.exact, true);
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
  const prints: BigOrderLike[] = [{ t: T + 1, side: 'buy', price: 100, usd: 30_000 }];
  const ord1 = cache.bigOrders(data, prints, 7, c, { cut: false });
  const ordCount = cache.computations;
  assert.equal(cache.bigOrders(data, prints, 7, c, { cut: false }), ord1);
  assert.equal(cache.computations, ordCount);
  const changedPrints: BigOrderLike[] = [{ ...prints[0]!, usd: 60_000 }];
  const changedOrd = cache.bigOrders(data, changedPrints, 8, c, { cut: false });
  assert.ok(cache.computations > ordCount);
  assert.deepEqual(changedOrd.get(T)?.rows[0]?.buy, { count: 1, sum: 60_000, largest: 60_000 });
});

test('signals cache: big orders ignore prints after the page clock and update when replay moves the clock', () => {
  const bars = [bar([[100, 100, 0]], T, 1)];
  const data = { version: 1, step: 1, fine: 1, bars: new Map(bars.map(b => [b.t, b])) };
  const cache = new SignalsCache();
  const prints: BigOrderLike[] = [
    { t: T + 1_000, side: 'buy', price: 100, usd: 30_000 },
    { t: T + 20_000, side: 'buy', price: 101, usd: 40_000 },
  ];
  const opts = { cut: false };
  const early = cache.bigOrdersAt(data, T, prints, 1, ctx(M1, T + 10_000), opts);
  assert.equal(early?.rows.length, 1);
  assert.equal(early?.rows[0]?.low, 100);
  const all = cache.bigOrdersAt(data, T, prints, 1, ctx(M1, T + 30_000), opts);
  assert.deepEqual(all?.rows.map(r => r.low), [100, 101]);
  const back = cache.bigOrdersAt(data, T, prints, 1, ctx(M1, T + 10_000), opts);
  assert.deepEqual(back?.rows.map(r => r.low), [100], 'replay back before the later print drops it again');
  const mapEarly = cache.bigOrders(data, prints, 1, ctx(M1, T + 10_000), opts);
  assert.deepEqual(mapEarly.get(T)?.rows.map(r => r.low), [100]);
  const mapAll = cache.bigOrders(data, prints, 1, ctx(M1, T + 30_000), opts);
  assert.deepEqual(mapAll.get(T)?.rows.map(r => r.low), [100, 101]);
});

test('smaller load (180 1m candles x 60 rows): first run computes each bar once and the cached run does no work', (t) => {
  const N = 180, rowsPer = 60, base = Date.UTC(2026, 11, 19);
  const bars: Bar[] = [];
  for (let i = 0; i < N; i++) {
    const rows: Bar['rows'] = [];
    for (let j = 0; j < rowsPer; j++) {
      const low = 40_000 + j * 5;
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
  const o = cache.bigOrders(data, prints, 1, c, { cut: false });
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
  assert.equal(cache.bigOrders(data, prints, 1, c, { cut: false }), o);
  const cachedMs = performance.now() - t1;
  assert.equal(cache.computations, firstComputations, 'cached run does no detector work');
  t.diagnostic(`signals small load: ${firstMs.toFixed(1)} ms for ${N} candles x ${rowsPer} rows (${firstComputations} detector computations)`);
  t.diagnostic(`signals cached run: ${cachedMs.toFixed(3)} ms`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { anomalies, WARMUP } from '../src/app/anomaly.ts';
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
const ctx = (tfMs = M1, now = T + tfMs + SETTLE, step = 1, replay = false) => ({ step, tfMs, now, sourceNow: now, replay });

test('exhaustion: equal price bands, boundary rows split by price, parts majority, one-row and coarse not judged, exactness', () => {
  // High-side buys: 100 (bin 118), 50 (119), 20 (120), 10 (121) over bins 100..121. Bands split rows on their edges.
  const rows: Bar['rows'] = [[100, 0, 1], [118, 100, 0], [119, 50, 0], [120, 20, 0], [121, 10, 0]];
  const got = exhaustionOf(bar(rows), ctx(), {});
  assert.equal(got.exact, true);
  assert.equal(got.judged, true);
  assert.equal(got.partsChecked, false);
  assert.equal(got.low, null);
  assert.deepEqual(got.high?.rows.map(r => [r.low, r.aggressor]), [[118, 100], [119, 50], [120, 20], [121, 10]]);
  // Same continuous profile in 21 and 26 rows judges alike (old bin-count bands disagreed).
  const profile = (u: number): number => u < 0.03 ? 1 : u < 0.08 ? 5 : u < 0.13 ? 20 : 1;
  const make = (n: number): Bar => bar(Array.from({ length: n }, (_, i): Row => [100 + i * (24 / (n - 1)), profile((n - 1 - i) / (n - 1)), 0]), T, 5);
  const a = exhaustionOf(make(21), ctx(M5, T + M5 + SETTLE, 24 / 20), {});
  const b = exhaustionOf(make(26), ctx(M5, T + M5 + SETTLE, 24 / 25), {});
  assert.equal(a.judged, true);
  assert.equal(b.judged, true);
  assert.equal(!!a.high, !!b.high);
  // A row straddling a band edge splits its aggressor volume by price: a volume on one boundary row cannot move as a whole.
  const split = exhaustionOf(bar([[100, 0, 1], [118, 0, 0], [119, 90, 0], [120, 0, 0], [121, 30, 0]], T, 1), ctx(), {});
  assert.equal(split.judged, true);
  // Strictness and minShrink: equal extreme volume fails strict, passes non-strict; inside must be >= 3x the extreme band.
  const tied = exhaustionOf(bar([[100, 0, 1], [118, 100, 0], [119, 100, 0], [120, 100, 0], [121, 100, 0]], T, 1), ctx(), { strict: true });
  assert.equal(tied.high, null);
  assert.ok(exhaustionOf(bar([[100, 0, 1], [118, 100, 0], [119, 100, 0], [120, 100, 0], [121, 100, 0]], T, 1), ctx(), { strict: false, minShrink: 1 }).high);
  const shallow = exhaustionOf(bar([[100, 0, 1], [118, 30, 0], [119, 30, 0], [120, 20, 0], [121, 20, 0]], T, 1), ctx(), { minShrink: 1.4, strict: false });
  assert.ok(shallow.high);
  // One-row candle and a span narrower than one row per band are not judged.
  const one = exhaustionOf(bar([[100, 100, 100]], T, 1), ctx(M1, T + M1 + SETTLE, 1), {});
  assert.equal(one.judged, false);
  assert.equal(one.high, null);
  const coarse = exhaustionOf(bar([[100, 100, 0], [105, 50, 0], [110, 20, 0]], T, 1), ctx(M1, T + M1 + SETTLE, 1), {});
  assert.equal(coarse.judged, false);
  // Dust under 0.01% never sets an extreme; no volume is judged and finds nothing.
  const dusted = exhaustionOf(bar([...rows, [122, 0.01, 0]], T, 1), ctx(), {});
  assert.deepEqual(dusted, got);
  assert.deepEqual(exhaustionOf(bar([[100, 0, 0], [105, 0, 0]], T, 1), ctx(), {}), { exact: true, judged: true, partsChecked: false, high: null, low: null });
  // Parts: no single venue shrinks through all bands -> rejected; venue A shrinking in all bands -> accepted.
  const flatRows: Bar['rows'] = [[100, 0, 1], [118, 100, 0], [119, 50, 0], [120, 20, 0], [121, 10, 0]];
  const splitParts: Bar['parts'] = [[['low', 0, 1]], [['a', 100, 0]], [['b', 50, 0]], [['a', 20, 0]], [['b', 10, 0]]];
  const across = exhaustionOf({ ...bar(flatRows), parts: splitParts }, ctx(), {});
  assert.equal(across.partsChecked, true);
  assert.equal(across.high, null);
  const honestParts: Bar['parts'] = [[['low', 0, 1]], [['a', 100, 0]], [['a', 50, 0]], [['a', 20, 0]], [['a', 10, 0]]];
  const honest = exhaustionOf({ ...bar(flatRows), parts: honestParts }, ctx(), {});
  assert.equal(honest.partsChecked, true);
  assert.ok(honest.high);
  // Row order and units do not change the detector; forming/incomplete candles are approximate.
  assert.deepEqual(exhaustionOf(bar([...rows].reverse()), ctx(), {}), got);
  assert.equal(exhaustionOf(bar(rows, T, 0), ctx(), {}).exact, false);
  assert.equal(exhaustionOf(bar(rows, T, null), ctx(), {}).exact, false);
  assert.equal(exhaustionOf(bar(rows), ctx(M1, T + 1_000), {}).exact, false);
  setUnits('coin');
  try { assert.deepEqual(exhaustionOf(bar(rows), ctx(), {}), got); } finally { setUnits('usd'); }
  assert.deepEqual(EXHAUSTION_DEFAULTS, { minRows: 3, minStartShare: 0.05, strict: true, zoneShare: 0.15, minShrink: 3 });
});

function baselineBars(fn: (i: number) => Bar['rows'], count: number, startT = T - count * M1): Bar[] {
  return Array.from({ length: count }, (_, i) => bar(fn(i), startT + i * M1, 1));
}

test('unusual cells: pooled recent baseline, new prices judged, time limit, strongest three per candle, shared anomaly arithmetic', () => {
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
  // All flagged cells but cap at the strongest 3 by sigma, returned ascending by price.
  const five = bar([[100, 9000, 0], [101, 8000, 0], [102, 7000, 0], [103, 6000, 0], [104, 5000, 0]], T, 1);
  const capped = unusualOf(five, prev, ctx(), { length: K, mult: 2 });
  assert.deepEqual(capped?.cells.map(c => c.low), [100, 101, 102]);
  assert.equal(UNUSUAL_DEFAULTS.maxCells, 3);
  assert.deepEqual(unusualOf(five, prev, ctx(), { length: K, mult: 2, maxCells: 1 })?.cells.map(c => c.low), [100]);
  // Too few baseline candles or too few baseline values -> undefined (not judged).
  assert.equal(unusualOf(current, prev.slice(1), ctx(), { length: K, mult: 2 }), undefined);
  assert.equal(unusualOf(current, baselineBars(() => [], K), ctx(), { length: K, mult: 2 }), undefined);
  const incomplete = [...prev];
  incomplete[0] = { ...incomplete[0]!, minutes: 0 };
  assert.equal(unusualOf(current, incomplete, ctx(), { length: K, mult: 2 }), undefined);
  // A long hole leaves no recent baseline; old bars inside twice the span still count, then age out.
  const old = baselineBars(() => [[100, 10, 0]], K, T - (K + 1000) * M1);
  assert.equal(unusualOf(bar([[100, 500, 0]], T), old, ctx(), { length: K, mult: 2 }), undefined);
  const tooLate = baselineBars(() => [[100, 10, 0]], K, T - (2 * K + 1) * M1);
  assert.equal(unusualOf(bar([[100, 500, 0]], T), tooLate, ctx(), { length: K, mult: 2 }), undefined);
  // Current candle never enters its own baseline; future bars ignored; forming candle still yields cells with exact false.
  assert.equal(unusualOf(bar([[100, 9999, 0]], T + M1), prev, ctx(), { length: K, mult: 2 })?.cells[0]?.low, 100);
  const prev5 = Array.from({ length: K }, (_, i) => bar([[100, 10, 0], [105, 20, 0]], T - (K - i) * M5, 5));
  const forming = unusualOf(current, prev5, ctx(M5, T + 4 * M1 + 30_000), { length: K, mult: 2 });
  assert.equal(forming?.exact, false);
  assert.deepEqual(forming?.cells.map(c => c.low), [200]);
  assert.deepEqual(UNUSUAL_DEFAULTS, { length: 30, mult: 3.5, maxCells: 3 });
  assert.equal(WARMUP, 12);
});

test('big orders: floor, start price row, cut required, clock cutoff only in replay, exactness and units', () => {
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
  // Live page clock behind the prints never hides them; replay cuts at its own moment.
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 500), { cut: false }).rows.length, 2);
  const replayCut = bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 2_500, 1, true), { cut: false });
  assert.deepEqual(replayCut.rows.map(r => r.low), [100]);
  assert.equal(replayCut.rows[0]?.buy.count, 2);
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 3_000, 1, true), { cut: false }).rows.length, 2);
  // Same row adds up; step moves the start price's bin; several venues add together.
  const same = bigOrdersOf([
    { t: T + 1, side: 'buy', price: 100.1, usd: 30_000 },
    { t: T + 2, side: 'buy', price: 100.9, usd: 90_000 },
    { t: T + 3, side: 'buy', price: 100.5, usd: 50_000 },
  ], bar([], T, 1), ctx(), { cut: false, minUsd: 25_000 });
  assert.deepEqual(same.rows, [{ low: 100, buy: { count: 3, sum: 170_000, largest: 90_000 }, sell: { count: 0, sum: 0, largest: 0 } }]);
  assert.equal(bigOrdersOf([{ t: T + 1, side: 'buy', price: 104.9, usd: 30_000 }], bar([], T, 1), ctx(M1, T + M1 + SETTLE, 5), { cut: false, minUsd: 25_000 }).rows[0]?.low, 100);
  // Cut is the caller's word, never guessed from filtered length.
  const outside = Array.from({ length: 5_000 }, (_, i) => ({ t: T - M1 + i, side: 'sell' as const, price: 200, usd: 25_000 }));
  assert.equal(bigOrdersOf(outside, bar([], T, 1), ctx(), { cut: false }).cut, false);
  assert.equal(bigOrdersOf(outside, bar([], T, 1), ctx(), { cut: true }).cut, true);
  // Exactness.
  assert.equal(bigOrdersOf(prints, bar([], T, 1), ctx(M1, T + 1_000), { cut: false }).exact, false);
  assert.equal(bigOrdersOf(prints, bar([], T, 0), ctx(), { cut: false }).exact, false);
  assert.equal(bigOrdersOf(prints, bar([], T, null), ctx(), { cut: false }).exact, false);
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
  assert.deepEqual(all.points.map(p => [p.t, p.price, p.low, p.exact]), [[T, 105.5, 105, true], [T + M1, 110.5, 110, true], [T + 2 * M1, 100.5, 100, true]]);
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
  assert.deepEqual(pocPathOf([b0, b2], ctx(M1, T + 3 * M1 + SETTLE)).segments, []);
  const tieA = pocPathOf([bar([[100, 50, 0], [105, 50, 0]], T, 1)], ctx());
  assert.equal(tieA.points[0]?.price, 100.5);
  const tieB = pocPathOf([bar([[105, 50, 0], [100, 50, 0]], T, 1)], ctx());
  assert.equal(tieB.points[0]?.price, 105.5);
  setUnits('coin');
  try { assert.deepEqual(pocPathOf([b0, b1, b2], ctx(M1, T + 3 * M1 + SETTLE)), all); } finally { setUnits('usd'); }
});

test('signals cache: per load version, step and options; never recomputed per call; exactness follows the candle clock', () => {
  const bars = [
    bar([[100, 100, 5], [105, 50, 5], [110, 10, 5], [115, 40, 0], [116, 30, 0], [117, 20, 0], [118, 10, 0]], T - 2 * M1, 1),
    bar([[100, 100, 5], [105, 50, 5], [110, 10, 5], [115, 40, 0], [116, 30, 0], [117, 20, 0], [118, 10, 0]], T - M1, 1),
    bar([[100, 100, 5], [105, 50, 5], [110, 10, 5], [115, 40, 0], [116, 30, 0], [117, 20, 0], [118, 10, 0]], T, 1),
  ];
  const data = new FootprintData();
  data.step = 1; data.fine = 1; data.version = 1;
  data.bars = new Map(bars.map(b => [b.t, b]));
  const cache = new SignalsCache();
  const c = ctx(M1, T + M1 + SETTLE);
  const e1 = cache.exhaustion(data, c);
  const count1 = cache.computations;
  assert.ok(count1 > 0);
  assert.equal(e1.get(T)?.exact, true);
  assert.equal(cache.exhaustion(data, c), e1, 'same load and options returns the same cached map');
  assert.equal(cache.computations, count1, 'nothing recomputed on a cached call');
  cache.exhaustion(data, c, { minRows: 2 });
  assert.ok(cache.computations > count1);
  assert.equal(cache.exhaustion(data, c), e1, 'same content and version: earlier option set still cached');
  const count2 = cache.computations;
  const changed = data.bars.get(T - M1)!;
  data.bars.set(T - M1, { ...changed, rows: changed.rows.map(([low, buy, sell], i) => i === 0 ? [low, buy + 10, sell] : [low, buy, sell]) });
  data.version++;
  cache.exhaustion(data, c);
  assert.ok(cache.computations > count2);
  const formingCtx = ctx(M1, T + 1_000);
  assert.equal(cache.exhaustion(data, formingCtx).get(T)?.exact, false);
  const count3 = cache.computations;
  assert.equal(cache.exhaustion(data, formingCtx), cache.exhaustion(data, formingCtx));
  assert.equal(cache.computations, count3);
  assert.equal(cache.exhaustion(data, c).get(T)?.exact, true);
  // Unusual cached equals the pure detector and updates when the baseline changes.
  const series = new FootprintData(); series.step = 1; series.fine = 1; series.version = 1;
  const many = Array.from({ length: 13 }, (_, i) => bar([[100, 10 + i, 0]], T - (13 - i) * M1, 1));
  many[12] = bar([[100, 1000, 0], [101, 900, 0], [102, 800, 0], [103, 700, 0]], T, 1);
  series.bars = new Map(many.map(b => [b.t, b]));
  const c13 = ctx(M1, T + M1 + SETTLE), uo = { length: 12, mult: 2 };
  const cachedUnusual = cache.unusual(series, c13, uo), directUnusual = unusualOf(many[12]!, many, c13, uo);
  assert.deepEqual(cachedUnusual.get(T), directUnusual);
  assert.deepEqual(cachedUnusual.get(T)?.cells.map(c => c.low), [100, 101, 102]);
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

test('signals cache: live clock behind prints does no work; replay clock cuts and updates when it moves', () => {
  const bars = [bar([[100, 100, 0]], T, 1)];
  const data = { version: 1, step: 1, fine: 1, bars: new Map(bars.map(b => [b.t, b])) };
  const cache = new SignalsCache();
  const prints: BigOrderLike[] = [
    { t: T + 1_000, side: 'buy', price: 100, usd: 30_000 },
    { t: T + 20_000, side: 'buy', price: 101, usd: 40_000 },
  ];
  const opts = { cut: false };
  // Live: a page clock behind the print keeps both and a clock tick works out nothing.
  const live = cache.bigOrders(data, prints, 1, ctx(M1, T + 10), opts);
  assert.deepEqual(live.get(T)?.rows.map(r => r.low), [100, 101]);
  const work = cache.computations;
  assert.equal(cache.bigOrders(data, prints, 1, ctx(M1, T + 9_000), opts), live);
  assert.equal(cache.computations, work, 'live clock tick behind prints recomputes nothing');
  // Replay: cutoff moves and only affected bars recompute.
  const early = cache.bigOrdersAt(data, T, prints, 1, ctx(M1, T + 10_000, 1, true), opts);
  assert.deepEqual(early?.rows.map(r => r.low), [100]);
  const all = cache.bigOrdersAt(data, T, prints, 1, ctx(M1, T + 30_000, 1, true), opts);
  assert.deepEqual(all?.rows.map(r => r.low), [100, 101]);
  const back = cache.bigOrdersAt(data, T, prints, 1, ctx(M1, T + 10_000, 1, true), opts);
  assert.deepEqual(back?.rows.map(r => r.low), [100], 'replay back before the later print drops it again');
  const mapEarly = cache.bigOrders(data, prints, 1, ctx(M1, T + 10_000, 1, true), opts);
  assert.deepEqual(mapEarly.get(T)?.rows.map(r => r.low), [100]);
  const mapAll = cache.bigOrders(data, prints, 1, ctx(M1, T + 30_000, 1, true), opts);
  assert.deepEqual(mapAll.get(T)?.rows.map(r => r.low), [100, 101]);
});

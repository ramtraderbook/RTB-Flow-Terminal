import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { anomalies, WARMUP } from '../src/app/anomaly.ts';
import { valueApprox, valueOf } from '../src/app/footprint/value.ts';
import { binOf } from '../src/shared/footprint.ts';
import { scaledUsd } from '../src/app/coin.ts';
import { unfinishedOf, UNFINISHED_DEFAULTS } from '../src/app/footprint/signals/unfinished.ts';
import { exhaustionOf, EXHAUSTION_DEFAULTS } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf, UNUSUAL_DEFAULTS, unusualBaselineCutoff } from '../src/app/footprint/signals/unusual.ts';
import { bigOrdersOf, BIG_ORDER_FLOOR_USD, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { pocPathOf, type PocPathResult } from '../src/app/footprint/signals/poc-path.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';

// ---- Oracle fixture: independent slow implementations of the detectors' rules -----------------------------------------------

interface BinRowOracle { bin: number; low: number; buy: number; sell: number }
function oracleBinRows(rows: readonly Row[], step: number): Map<number, BinRowOracle> {
  const out = new Map<number, BinRowOracle>();
  if (!(step > 0) || !Number.isFinite(step)) return out;
  for (const [low, buy, sell] of rows) {
    if (!Number.isFinite(low) || !Number.isFinite(buy) || !Number.isFinite(sell)) continue;
    const bin = Math.round(low / step), held = out.get(bin);
    if (held) { held.buy += buy; held.sell += sell; if (low < held.low) held.low = low; }
    else out.set(bin, { bin, low, buy, sell });
  }
  return out;
}
const oracleExact = (bar: Pick<Bar, 't' | 'minutes'>, ctx: { tfMs: number; now: number; sourceNow?: number }): boolean => !valueApprox(bar, bar.t, ctx.tfMs, ctx.now, ctx.sourceNow ?? ctx.now);
function oracleTraded(map: Map<number, BinRowOracle>): BinRowOracle[] {
  const all = [...map.values()].filter(c => c.buy + c.sell > 0);
  let total = 0; for (const c of all) total += c.buy + c.sell;
  if (!(total > 0)) return [];
  const min = 0.0001 * total;
  const kept = all.filter(c => c.buy + c.sell >= min);
  return kept.length ? kept : all;
}
function oracleUnfinished(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, ctx: { step: number; tfMs: number; now: number; sourceNow?: number }, options: Partial<{ minShare: number; bandShare: number }> = {}) {
  const exact = oracleExact(bar, ctx), minShare = Math.max(0, options.minShare ?? UNFINISHED_DEFAULTS.minShare), bandShare = Math.max(0, options.bandShare ?? UNFINISHED_DEFAULTS.bandShare ?? 0.1);
  const map = oracleBinRows(bar.rows, ctx.step), cells = [...map.values()];
  let total = 0; for (const c of cells) if (c.buy + c.sell > 0) total += c.buy + c.sell;
  if (!(total > 0)) return { exact, judged: true, partsChecked: false, high: null, low: null };
  const traded = oracleTraded(map);
  if (!traded.length) return { exact, judged: true, partsChecked: false, high: null, low: null };
  let lo = traded[0]!, hi = traded[0]!;
  for (const c of traded) { if (c.bin < lo.bin) lo = c; if (c.bin > hi.bin) hi = c; }
  const judge = (list: BinRowOracle[], extreme: BinRowOracle) => {
    let buy = 0, sell = 0; for (const c of list) { buy += c.buy; sell += c.sell; }
    return buy > 0 && sell > 0 && Math.min(buy, sell) >= minShare * total ? { low: extreme.low, buy, sell } : null;
  };
  const span = hi.bin - lo.bin;
  if (span <= 0) return { exact, judged: true, partsChecked: false, high: judge(traded, hi), low: judge(traded, lo) };
  if (!(span * bandShare >= 1)) return { exact, judged: false, partsChecked: false, high: null, low: null };
  const kb = Math.floor(span * bandShare);
  return {
    exact, judged: true, partsChecked: false,
    high: judge(traded.filter(c => c.bin >= hi.bin - kb && c.bin <= hi.bin), hi),
    low: judge(traded.filter(c => c.bin >= lo.bin && c.bin <= lo.bin + kb), lo),
  };
}
function oracleExhaustion(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, ctx: { step: number; tfMs: number; now: number; sourceNow?: number }, options: Partial<{ minRows: number; minStartShare: number; strict: boolean; zoneShare: number; minShrink: number }> = {}) {
  const exact = oracleExact(bar, ctx), bands = Math.max(1, Math.floor(options.minRows ?? EXHAUSTION_DEFAULTS.minRows));
  const minStartShare = Math.max(0, options.minStartShare ?? EXHAUSTION_DEFAULTS.minStartShare), strict = options.strict ?? EXHAUSTION_DEFAULTS.strict;
  const zoneShare = Math.max(0, options.zoneShare ?? EXHAUSTION_DEFAULTS.zoneShare ?? 0.15), minShrink = Math.max(1, options.minShrink ?? EXHAUSTION_DEFAULTS.minShrink ?? 3);
  const map = oracleBinRows(bar.rows, ctx.step), cells = [...map.values()];
  let total = 0; for (const c of cells) if (c.buy + c.sell > 0) total += c.buy + c.sell;
  if (!(total > 0)) return { exact, judged: true, partsChecked: false, high: null, low: null };
  const traded = oracleTraded(map);
  if (!traded.length) return { exact, judged: true, partsChecked: false, high: null, low: null };
  let lo = traded[0]!, hi = traded[0]!;
  for (const c of traded) { if (c.bin < lo.bin) lo = c; if (c.bin > hi.bin) hi = c; }
  const span = hi.bin - lo.bin;
  if (span <= 0) return { exact, judged: false, partsChecked: false, high: null, low: null };
  const width = span * zoneShare / bands;
  if (!(width >= 1)) return { exact, judged: false, partsChecked: false, high: null, low: null };
  const zone = span * zoneShare;
  const run = (fromHigh: boolean, side: 'buy' | 'sell') => {
    const aggs = new Array<number>(bands).fill(0), rows: BinRowOracle[] = [];
    for (const c of traded) {
      const dist = fromHigh ? hi.bin - c.bin : c.bin - lo.bin;
      if (dist < 0 || dist > zone + 1e-9) continue;
      const k = Math.min(bands - 1, Math.floor(dist / width)), bi = bands - 1 - k;
      aggs[bi] += side === 'buy' ? c.buy : c.sell;
      rows.push(c);
    }
    if (!(aggs[0]! >= minStartShare * total)) return null;
    for (const a of aggs) if (!(a > 0)) return null;
    for (let i = 1; i < bands; i++) if (strict ? !(aggs[i - 1]! > aggs[i]!) : !(aggs[i - 1]! >= aggs[i]!)) return null;
    if (bands > 1 && !(aggs[0]! >= minShrink * aggs[bands - 1]!)) return null;
    rows.sort((a, b) => fromHigh ? a.bin - b.bin : b.bin - a.bin);
    return { rows: rows.map(c => ({ low: c.low, buy: c.buy, sell: c.sell, aggressor: side === 'buy' ? c.buy : c.sell })) };
  };
  return { exact, judged: true, partsChecked: false, high: run(true, 'buy'), low: run(false, 'sell') };
}
function oracleUnusual(bar: Pick<Bar, 't' | 'rows' | 'minutes'>, history: Iterable<Pick<Bar, 't' | 'rows' | 'minutes'>>, ctx: { step: number; tfMs: number; now: number; sourceNow?: number }, options: Partial<{ length: number; mult: number }> = {}) {
  const length = Math.max(1, Math.floor(options.length ?? UNUSUAL_DEFAULTS.length));
  const mult = Number.isFinite(options.mult ?? UNUSUAL_DEFAULTS.mult) ? (options.mult ?? UNUSUAL_DEFAULTS.mult) : UNUSUAL_DEFAULTS.mult;
  const cutoff = unusualBaselineCutoff(bar.t, length, ctx.tfMs), exactBaseline: Pick<Bar, 't' | 'rows' | 'minutes'>[] = [];
  for (const other of history) { if (other.t >= bar.t || other.t < cutoff) continue; if (!oracleExact(other, ctx)) continue; exactBaseline.push(other); }
  if (exactBaseline.length < length) return undefined;
  exactBaseline.sort((a, b) => a.t - b.t);
  const picked = exactBaseline.slice(exactBaseline.length - length), values: number[] = [];
  for (const b of picked) for (const c of oracleBinRows(b.rows, ctx.step).values()) { const v = c.buy + c.sell; if (v > 0) values.push(v); }
  if (values.length < WARMUP) return undefined;
  const cells = [...oracleBinRows(bar.rows, ctx.step).values()].filter(c => c.buy + c.sell > 0).sort((a, b) => a.low - b.low);
  const out: { low: number; volume: number; threshold: number; sigma: number }[] = [];
  for (const c of cells) {
    const volume = c.buy + c.sell, series = [...values, volume], found = anomalies(series, { length: values.length, mult }), at = values.length;
    if (found.flag[at] === 1) out.push({ low: c.low, volume, threshold: found.threshold[at]!, sigma: found.sigma[at]! });
  }
  return { exact: oracleExact(bar, ctx), cells: out };
}
function oracleBigOrders(prints: readonly BigOrderLike[], bar: Pick<Bar, 't' | 'minutes'>, ctx: { step: number; tfMs: number; now: number; sourceNow?: number }, options: Partial<{ minUsd: number; cut: boolean }> = {}) {
  const exact = oracleExact(bar, ctx), minUsd = options.minUsd ?? scaledUsd(BIG_ORDER_FLOOR_USD), cut = options.cut ?? false;
  if (!(ctx.step > 0) || !Number.isFinite(ctx.step)) return { exact, cut, rows: [] };
  const start = bar.t, end = bar.t + ctx.tfMs, byLow = new Map<number, { low: number; buy: { count: number; sum: number; largest: number }; sell: { count: number; sum: number; largest: number } }>();
  for (const p of prints) {
    if (!p || !(p.t >= start && p.t < end && p.t <= ctx.now)) continue;
    if (p.side !== 'buy' && p.side !== 'sell') continue;
    if (!(p.usd > 0 && p.usd >= minUsd) || !Number.isFinite(p.usd)) continue;
    const raw = p.side === 'buy' ? p.lo : p.hi, price = raw !== undefined && raw > 0 && Number.isFinite(raw) ? raw : p.price;
    if (!(price > 0) || !Number.isFinite(price)) continue;
    const low = binOf(price, ctx.step) * ctx.step;
    let row = byLow.get(low); if (!row) { row = { low, buy: { count: 0, sum: 0, largest: 0 }, sell: { count: 0, sum: 0, largest: 0 } }; byLow.set(low, row); }
    const side = row[p.side]; side.count++; side.sum += p.usd; if (p.usd > side.largest) side.largest = p.usd;
  }
  return { exact, cut, rows: [...byLow.values()].sort((a, b) => a.low - b.low) };
}
function oraclePocPath(bars: Iterable<Pick<Bar, 't' | 'rows' | 'minutes'>>, ctx: { step: number; tfMs: number; now: number; sourceNow?: number }): PocPathResult {
  const list = [...bars].sort((a, b) => a.t - b.t), points: PocPathResult['points'] = [], segments: PocPathResult['segments'] = [];
  let allExact = true, last: PocPathResult['points'][number] | null = null;
  for (const bar of list) {
    const exact = oracleExact(bar, ctx); if (!exact) allExact = false;
    const value = valueOf(bar, ctx.step);
    if (!value) { last = null; continue; }
    const point = { t: bar.t, start: bar.t, end: bar.t + ctx.tfMs, low: value.pocLow, price: value.poc, exact }; points.push(point);
    if (!exact) { last = null; continue; }
    if (last && last.t + ctx.tfMs === point.t) segments.push({ from: last, to: point });
    last = point;
  }
  return { exact: allExact, points, segments };
}

// ---- helpers ---------------------------------------------------------------------------------------------------------------

const M1 = 60_000, M5 = 5 * M1, SETTLE = 2 * M1;
const bar = (rows: Row[], t = 0, minutes: number | null = 1): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, ...(minutes === null ? {} : { minutes }) });
function dataOf(bars: readonly Bar[], step = 1) {
  return { version: 1, step, fine: step, bars: new Map(bars.map(b => [b.t, b])) };
}
function rng(seed = 123456789): () => number { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function randomBars(seed: number, count: number, rows: number, tfMs: number, start: number): Bar[] {
  const rnd = rng(seed), out: Bar[] = [];
  for (let i = 0; i < count; i++) {
    const list: Row[] = [];
    const skip = rnd() < 0.1 ? Math.floor(rnd() * rows) : -1;
    for (let j = 0; j < rows; j++) {
      if (j === skip) continue;
      const vol = rnd() < 0.05 ? 0 : 10 + Math.floor(rnd() * 2000);
      const buy = Math.round(vol * rnd());
      list.push([100 + j * 5, buy, vol - buy]);
    }
    if (rnd() < 0.5) list.reverse();
    const minutes = rnd() < 0.1 ? 0 : Math.max(1, Math.ceil(tfMs / M1));
    out.push(bar(list, start + i * tfMs, minutes));
  }
  return out;
}

test('new pure detectors equal the stored oracle across options, steps, custom starts and row shapes', () => {
  const start = 1_000_003, tf = M5;
  const bars = randomBars(42, 70, 14, tf, start);
  const nows = [start + 10 * tf - 1, start + 20 * tf + SETTLE, start + 70 * tf + SETTLE];
  for (const now of nows) {
    const ctx = { step: 5, tfMs: tf, now, sourceNow: now };
    for (const opts of [undefined, { minShare: 0 }, { minShare: 0.05 }, { minShare: 0.02, bandShare: 0.15 }]) {
      for (const b of bars) assert.deepEqual(unfinishedOf(b, ctx, opts), oracleUnfinished(b, ctx, opts));
    }
    for (const opts of [undefined, { minRows: 2, minStartShare: 0, strict: false }, { minRows: 4, minStartShare: 0.05, strict: true }, { minRows: 3, zoneShare: 0.25, minShrink: 2 }]) {
      for (const b of bars) assert.deepEqual(exhaustionOf(b, ctx, opts), oracleExhaustion(b, ctx, opts));
    }
    for (const opts of [{ length: 12, mult: 2 }, { length: 16, mult: 2.5 }, { length: 25, mult: 1.75 }]) {
      for (const b of bars) assert.deepEqual(unusualOf(b, bars, ctx, opts), oracleUnusual(b, bars, ctx, opts));
    }
    assert.deepEqual(pocPathOf(bars, ctx), oraclePocPath(bars, ctx));
  }
  const dup = bar([[105, 10, 5], [100, 20, 20], [105, 5, 5], [110, 0, 0]], start, 5);
  for (const step of [1, 5, 10]) {
    const ctx = { step, tfMs: M5, now: start + M5 + SETTLE, sourceNow: start + M5 + SETTLE };
    assert.deepEqual(unfinishedOf(dup, ctx), oracleUnfinished(dup, ctx));
    assert.deepEqual(exhaustionOf(dup, ctx, { minRows: 1, minStartShare: 0 }), oracleExhaustion(dup, ctx, { minRows: 1, minStartShare: 0 }));
    assert.deepEqual(unusualOf(dup, bars, ctx, { length: 12, mult: 2 }), oracleUnusual(dup, bars, ctx, { length: 12, mult: 2 }));
  }
  const prints: BigOrderLike[] = [
    { t: start - 1, side: 'buy', price: 100, usd: 30_000 },
    { t: start, side: 'buy', price: 105, usd: 30_000, lo: 100, hi: 106 },
    { t: start + 1000, side: 'sell', price: 200, usd: 40_000, lo: 196, hi: 203 },
    { t: start + tf - 1, side: 'buy', price: 100, usd: 25_000 },
    { t: start + tf, side: 'buy', price: 100, usd: 99_000 },
  ];
  for (const step of [1, 5]) {
    const ctx = { step, tfMs: tf, now: start + tf + SETTLE, sourceNow: start + tf + SETTLE };
    for (const opts of [{ cut: false }, { minUsd: 30_000, cut: false }, { cut: true }]) {
      assert.deepEqual(bigOrdersOf(prints, bars[0]!, ctx, opts), oracleBigOrders(prints, bars[0]!, ctx, opts));
    }
  }
  // Replay clock before a print: both detector and oracle ignore it.
  const replayCtx = { step: 5, tfMs: tf, now: start + 500, sourceNow: start + 500 };
  assert.deepEqual(bigOrdersOf(prints, bars[0]!, replayCtx, { cut: false }), oracleBigOrders(prints, bars[0]!, replayCtx, { cut: false }));
});

test('incremental cache equals the oracle for maps and per-bar calls, and an unchanged frame does no work', (t) => {
  const start = 2_000_017, tf = M5, bars = randomBars(77, 60, 12, tf, start);
  const data = dataOf(bars, 5);
  const ctx = { step: 5, tfMs: tf, now: start + 60 * tf + SETTLE, sourceNow: start + 60 * tf + SETTLE };
  const cache = new SignalsCache();
  const options = { u: { minShare: 0.004 }, e: { minRows: 2, minStartShare: 0.02, strict: false }, x: { length: 12, mult: 2 } };
  const maps = {
    u: cache.unfinished(data, ctx, options.u),
    e: cache.exhaustion(data, ctx, options.e),
    x: cache.unusual(data, ctx, options.x),
    p: cache.pocPath(data, ctx),
  };
  assert.equal(maps.u.size, bars.length);
  for (const b of bars) {
    assert.deepEqual(cache.unfinishedAt(data, b.t, ctx, options.u), oracleUnfinished(b, ctx, options.u));
    assert.deepEqual(cache.exhaustionAt(data, b.t, ctx, options.e), oracleExhaustion(b, ctx, options.e));
    assert.deepEqual(cache.unusualAt(data, b.t, ctx, options.x), oracleUnusual(b, bars, ctx, options.x));
    assert.deepEqual(maps.u.get(b.t), oracleUnfinished(b, ctx, options.u));
    assert.deepEqual(maps.e.get(b.t), oracleExhaustion(b, ctx, options.e));
    assert.deepEqual(maps.x.get(b.t), oracleUnusual(b, bars, ctx, options.x));
  }
  assert.deepEqual(maps.p, oraclePocPath(bars, ctx));
  const prints: BigOrderLike[] = Array.from({ length: 40 }, (_, i) => ({ t: start + i * 1000, side: i % 2 ? 'buy' as const : 'sell' as const, price: 105 + (i % 5) * 5, usd: 25_000 + (i % 4) * 10_000 }));
  const big = cache.bigOrders(data, prints, 1, ctx, { minUsd: 25_000, cut: false });
  for (const b of bars) {
    assert.deepEqual(big.get(b.t), oracleBigOrders(prints, b, ctx, { minUsd: 25_000, cut: false }));
    assert.deepEqual(cache.bigOrdersAt(data, b.t, prints, 1, ctx, { minUsd: 25_000, cut: false }), oracleBigOrders(prints, b, ctx, { minUsd: 25_000, cut: false }));
  }
  const workSnapshot = { ...cache.work };
  const epoch = cache.computations;
  const startMs = performance.now();
  assert.equal(cache.unfinished(data, ctx, options.u), maps.u);
  assert.equal(cache.exhaustion(data, ctx, options.e), maps.e);
  assert.equal(cache.unusual(data, ctx, options.x), maps.x);
  assert.equal(cache.pocPath(data, ctx), maps.p);
  assert.equal(cache.bigOrders(data, prints, 1, ctx, { minUsd: 25_000, cut: false }), big);
  for (const b of bars) {
    cache.unfinishedAt(data, b.t, ctx, options.u);
    cache.exhaustionAt(data, b.t, ctx, options.e);
    cache.unusualAt(data, b.t, ctx, options.x);
    cache.pocPointAt(data, b.t, ctx);
    cache.bigOrdersAt(data, b.t, prints, 1, ctx, { minUsd: 25_000, cut: false });
  }
  t.diagnostic(`unchanged frame: ${(performance.now() - startMs).toFixed(3)} ms`);
  assert.equal(cache.computations, epoch, 'no detector recomputed on an unchanged frame');
  assert.deepEqual(cache.work, workSnapshot);
});

test('a late trade changing a settled bar refreshes that bar and exactly the bars whose baseline holds it', (t) => {
  const start = 3_000_011, tf = M1, bars = randomBars(99, 50, 8, tf, start);
  const data = dataOf(bars, 5), K = 12;
  const ctx = { step: 5, tfMs: tf, now: start + 50 * tf + SETTLE, sourceNow: start + 50 * tf + SETTLE };
  const cache = new SignalsCache(), xOpts = { length: K, mult: 2 };
  for (const b of bars) cache.unusualAt(data, b.t, ctx, xOpts);
  for (const b of bars) cache.unfinishedAt(data, b.t, ctx);
  const beforeX = cache.work.unusual, beforeU = cache.work.unfinished;
  const changed = bars[10]!;
  const revised: Bar = { ...changed, rows: changed.rows.map(([low, buy, sell], i) => i === 0 ? [low, buy + 500_000, sell] : [low, buy, sell]), minutes: 1 };
  data.bars.set(changed.t, revised);
  data.version++;
  const index = bars.findIndex(b => b.t === changed.t);
  assert.deepEqual(cache.unusualAt(data, revised.t, ctx, xOpts), oracleUnusual(revised, data.bars.values(), ctx, xOpts));
  const expected = new Set<number>([revised.t]);
  for (let j = index + 1; j < bars.length; j++) {
    const bj = data.bars.get(bars[j]!.t)!;
    const picked: number[] = [];
    for (let q = j - 1; q >= 0 && picked.length < K; q--) {
      const bq = data.bars.get(bars[q]!.t)!;
      if (bq.t < unusualBaselineCutoff(bj.t, K, tf)) break;
      if (!valueApprox(bq, bq.t, tf, ctx.now, ctx.sourceNow)) picked.push(bq.t);
    }
    if (picked.length === K && picked.includes(revised.t)) expected.add(bj.t);
  }
  for (const b of data.bars.values()) cache.unusualAt(data, b.t, ctx, xOpts);
  const recomputedX = cache.work.unusual - beforeX;
  assert.equal(recomputedX, expected.size, `unusual recomputes changed bar plus bars whose baseline holds it (${expected.size})`);
  for (const b of data.bars.values()) cache.unfinishedAt(data, b.t, ctx);
  assert.equal(cache.work.unfinished - beforeU, 1);
  for (const b of data.bars.values()) {
    assert.deepEqual(cache.unusualAt(data, b.t, ctx, xOpts), oracleUnusual(b, data.bars.values(), ctx, xOpts));
  }
  const far = data.bars.get(bars[bars.length - 1]!.t)!;
  const farBefore = cache.unusualAt(data, far.t, ctx, xOpts);
  data.bars.set(changed.t, { ...revised, rows: revised.rows.map(([low, buy, sell], i) => i === 0 ? [low, buy + 123, sell] : [low, buy, sell]) });
  data.version++;
  const farAfter = cache.unusualAt(data, far.t, ctx, xOpts);
  assert.equal(farAfter, farBefore, 'bar beyond K exact candles is not recomputed');
  t.diagnostic(`late-trade unusual recomputations: ${recomputedX}`);
});

test('custom candle starts: exactness follows the bar\'s own end, not timeframe boundaries', () => {
  const tf = M5, T0 = 1_000_003, K = 12;
  const bars: Bar[] = Array.from({ length: K + 1 }, (_, i) =>
    bar([[100, 10, 0], [105, i === K ? 1000 : 10, 0]], T0 + i * tf, 5));
  const data = dataOf(bars, 5), cache = new SignalsCache(), opts = { length: K, mult: 2 };
  assert.equal(cache.unfinishedAt(data, T0, { step: 5, tfMs: tf, now: T0 + tf - 1 })?.exact, false);
  assert.equal(cache.unfinishedAt(data, T0, { step: 5, tfMs: tf, now: T0 + tf + SETTLE - 1 })?.exact, false);
  assert.equal(cache.unfinishedAt(data, T0, { step: 5, tfMs: tf, now: T0 + tf + SETTLE })?.exact, true);
  const lastT = T0 + K * tf, settlesAt = T0 + (K - 1) * tf + tf + SETTLE;
  assert.equal(cache.unusualAt(data, lastT, { step: 5, tfMs: tf, now: settlesAt - 1 }, opts), undefined);
  const judged = cache.unusualAt(data, lastT, { step: 5, tfMs: tf, now: settlesAt }, opts);
  assert.deepEqual(judged, oracleUnusual(bars[K]!, bars, { step: 5, tfMs: tf, now: settlesAt }, opts));
  assert.deepEqual(judged?.cells.map(c => c.low), [105]);
  const prints: BigOrderLike[] = [
    { t: T0 - 1, side: 'buy', price: 100, usd: 30_000 },
    { t: T0, side: 'buy', price: 100, usd: 30_000 },
    { t: T0 + tf - 1, side: 'sell', price: 105, usd: 30_000 },
    { t: T0 + tf, side: 'buy', price: 100, usd: 30_000 },
  ];
  const ctx = { step: 5, tfMs: tf, now: T0 + 2 * tf + SETTLE, sourceNow: T0 + 2 * tf + SETTLE };
  const got = cache.bigOrdersAt(data, T0, prints, 1, ctx, { minUsd: 30_000, cut: false });
  assert.deepEqual(got, oracleBigOrders(prints, bars[0]!, ctx, { minUsd: 30_000, cut: false }));
  assert.deepEqual(got?.rows.map(r => r.low), [100, 105]);
});

test('incremental work counts: first view computes each requested bar once, live update only changes what changed', (t) => {
  const N = 1440, ROWS = 60, base = Date.UTC(2026, 11, 19), tf = M1, step = 5;
  const rowsFor = (i: number): Row[] => {
    const rows: Row[] = [];
    for (let j = 0; j < ROWS; j++) {
      const vol = 5_000 + 200_000 * Math.exp(-((j - 30) ** 2) / 120) * (0.8 + 0.4 * ((i * 7 + j * 13) % 11) / 10);
      const buy = vol * (0.35 + 0.3 * ((i + j) % 9) / 8);
      rows.push([40_000 + j * step, buy, vol - buy]);
    }
    return rows;
  };
  const bars: Bar[] = Array.from({ length: N }, (_, i) => bar(rowsFor(i), base + i * tf, 1));
  const data = dataOf(bars, step);
  const ctx = { step, tfMs: tf, now: base + N * tf + SETTLE, sourceNow: base + N * tf + SETTLE };
  const prints: BigOrderLike[] = Array.from({ length: 600 }, (_, i) => ({ t: base + (i % N) * tf + 1000, side: i % 2 ? 'buy' as const : 'sell' as const, price: 40_000 + (i % ROWS) * step + 1, usd: 25_000 + (i % 7) * 10_000 }));
  const view = bars.slice(-60).map(b => b.t);
  const options = { u: { minShare: UNFINISHED_DEFAULTS.minShare }, e: { minRows: EXHAUSTION_DEFAULTS.minRows, minStartShare: EXHAUSTION_DEFAULTS.minStartShare, strict: EXHAUSTION_DEFAULTS.strict }, x: { length: UNUSUAL_DEFAULTS.length, mult: UNUSUAL_DEFAULTS.mult } };
  const cache = new SignalsCache();
  const t0 = performance.now();
  const uView = cache.unfinished(data, ctx, options.u, view);
  const eView = cache.exhaustion(data, ctx, options.e, view);
  const xView = cache.unusual(data, ctx, options.x, view);
  const pView = cache.pocPath(data, ctx, view);
  const oView = cache.bigOrders(data, prints, 1, ctx, { minUsd: 25_000, cut: false }, view);
  const firstViewMs = performance.now() - t0;
  assert.equal(uView.size, 60); assert.equal(eView.size, 60); assert.equal(xView.size, 60); assert.equal(pView.points.length, 60); assert.equal(oView.size, 60);
  assert.equal(cache.work.unfinished, 60); assert.equal(cache.work.exhaustion, 60); assert.equal(cache.work.unusual, 60); assert.equal(cache.work.pocPoint, 60); assert.equal(cache.work.bigOrders, 60);
  t.diagnostic(`first view 60x60: ${firstViewMs.toFixed(2)} ms`);
  const workBefore = { ...cache.work };
  const t1 = performance.now();
  assert.equal(cache.unfinished(data, ctx, options.u, view), uView);
  assert.equal(cache.exhaustion(data, ctx, options.e, view), eView);
  assert.equal(cache.unusual(data, ctx, options.x, view), xView);
  assert.equal(cache.pocPath(data, ctx, view), pView);
  assert.equal(cache.bigOrders(data, prints, 1, ctx, { minUsd: 25_000, cut: false }, view), oView);
  const unchangedMs = performance.now() - t1;
  assert.deepEqual(cache.work, workBefore);
  t.diagnostic(`unchanged frame: ${unchangedMs.toFixed(3)} ms`);
  const last = bars[N - 1]!, prev = bars[N - 2]!;
  data.bars.set(prev.t, { ...prev, rows: rowsFor(N - 2).map(([low, buy, sell], j) => j === 3 ? [low, buy + 1000, sell] : [low, buy, sell]) });
  data.bars.set(last.t, { ...last, rows: rowsFor(N - 1).map(([low, buy, sell], j) => j === 4 ? [low, buy, sell + 1000] : [low, buy, sell]) });
  data.version++;
  const beforeLive = { ...cache.work };
  const t2 = performance.now();
  const livePrints = [...prints, { t: last.t + 2000, side: 'buy' as const, price: 40_100, usd: 50_000 }];
  cache.unfinished(data, ctx, options.u, view);
  cache.exhaustion(data, ctx, options.e, view);
  cache.unusual(data, ctx, options.x, view);
  cache.pocPath(data, ctx, view);
  cache.bigOrders(data, livePrints, 2, ctx, { minUsd: 25_000, cut: false }, view);
  const liveMs = performance.now() - t2;
  assert.equal(cache.work.unfinished - beforeLive.unfinished, 2);
  assert.equal(cache.work.exhaustion - beforeLive.exhaustion, 2);
  assert.equal(cache.work.unusual - beforeLive.unusual, 2);
  assert.equal(cache.work.pocPoint - beforeLive.pocPoint, 2);
  assert.equal(cache.work.bigOrders - beforeLive.bigOrders, 1, 'only the live candle has a new print');
  t.diagnostic(`live update: ${liveMs.toFixed(2)} ms`);
  const full = new SignalsCache();
  const t3 = performance.now();
  const uAll = full.unfinished(data, ctx, options.u);
  const eAll = full.exhaustion(data, ctx, options.e);
  const xAll = full.unusual(data, ctx, options.x);
  const pAll = full.pocPath(data, ctx);
  const oAll = full.bigOrders(data, livePrints, 2, ctx, { minUsd: 25_000, cut: false });
  const fullMs = performance.now() - t3;
  assert.equal(uAll.size, N); assert.equal(eAll.size, N); assert.equal(xAll.size, N); assert.equal(pAll.points.length, N); assert.equal(oAll.size, N);
  t.diagnostic(`full day (${N} x ${ROWS}): ${fullMs.toFixed(2)} ms`);
});

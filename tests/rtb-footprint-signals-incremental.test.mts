import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { exhaustionOf, EXHAUSTION_DEFAULTS } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf, UNUSUAL_DEFAULTS } from '../src/app/footprint/signals/unusual.ts';
import { bigOrdersOf, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { pocPathOf } from '../src/app/footprint/signals/poc-path.ts';
import type { SignalContext } from '../src/app/footprint/signals/common.ts';

const M1 = 60_000, M5 = 5 * M1, SETTLE = 2 * M1;
const T0 = Date.UTC(2026, 11, 20, 0);
const bar = (rows: Row[], t: number, minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });
const dataOf = (bars: readonly Bar[], step = 1) => ({ version: 1, step, fine: step, bars: new Map(bars.map(b => [b.t, b])) });
const ctx = (tfMs = M1, now = T0 + 60 * M1 + SETTLE, step = 1): SignalContext => ({ step, tfMs, now, sourceNow: now, replay: false });

function shrinkingRows(): Row[] {
  const rows: Row[] = [[100, 0, 1]];
  for (let j = 0; j < 20; j++) rows.push([100 + j, Math.max(1, 400 - 18 * j), 0]);
  return rows;
}

test('requested times: only loaded bars are answered; cache reuses maps and work counts per detector/options', () => {
  const bars = Array.from({ length: 30 }, (_, i) => bar(shrinkingRows(), T0 + i * M1, 1));
  const data = dataOf(bars, 1);
  const c = ctx(M1, T0 + 30 * M1 + SETTLE);
  const cache = new SignalsCache();
  const times = [T0 - M1, ...bars.slice(0, 10).map(b => b.t), T0 + 10 * M1 + 1234, bars[10]!.t, ...bars.slice(11).map(b => b.t), T0 + 35 * M1];
  const ex = cache.exhaustion(data, c, {}, times);
  assert.equal(ex.size, 30, 'only loaded requested bars');
  assert.equal(cache.work.exhaustion, 30);
  for (const b of bars) assert.deepEqual(ex.get(b.t), exhaustionOf(b, c, {}));
  assert.equal(cache.exhaustion(data, c, {}, times), ex, 'same view/options returns the same map');
  assert.equal(cache.work.exhaustion, 30, 'nothing recomputed');
  cache.exhaustion(data, c, { minRows: 2 }, times);
  assert.equal(cache.work.exhaustion, 60, 'a new option set computes once');
  assert.equal(cache.exhaustion(data, c, {}, times), ex);
  assert.equal(cache.work.exhaustion, 60, 'the earlier option set stays cached');
  const opts = { length: 12, mult: 2 };
  const un = cache.unusual(data, c, opts, bars.map(b => b.t));
  const work = cache.work.unusual;
  assert.equal(un.size, 30);
  assert.equal(cache.unusual(data, c, opts, bars.map(b => b.t)), un);
  assert.equal(cache.work.unusual, work);
  for (const b of bars) assert.deepEqual(un.get(b.t), unusualOf(b, bars, c, opts));
  const path = cache.pocPath(data, c, bars.map(b => b.t));
  assert.deepEqual(path, pocPathOf(bars, c));
  assert.equal(cache.pocPath(data, c, bars.map(b => b.t)), path);
});

test('late trade or forming candle updates only what changed; exactness follows the clock with no detector work', () => {
  const bars = Array.from({ length: 20 }, (_, i) => bar(shrinkingRows(), T0 + i * M1, 1));
  const data = dataOf(bars, 1);
  const c = ctx(M1, T0 + 20 * M1 + SETTLE);
  const cache = new SignalsCache();
  const allTimes = bars.map(b => b.t);
  const ex = cache.exhaustion(data, c, {}, allTimes);
  assert.equal(cache.work.exhaustion, 20);
  // A late trade on one old bar invalidates just that bar.
  const changed = bars[5]!;
  data.bars.set(changed.t, { ...changed, rows: changed.rows.map(([low, buy, sell], i) => i === 0 ? [low, buy, sell] : [low, buy + (i === 1 ? 50 : 0), sell]) });
  data.version++;
  const ex2 = cache.exhaustion(data, c, {}, allTimes);
  assert.notEqual(ex2, ex);
  assert.equal(cache.work.exhaustion, 21);
  assert.equal(ex2.get(changed.t), cache.exhaustionAt(data, changed.t, c, {}));
  for (const b of bars) if (b.t !== changed.t) assert.deepEqual(ex2.get(b.t), ex.get(b.t));
  // A minute-only change flips exactness without invoking any detector.
  const target = bars[19]!;
  data.bars.set(target.t, { ...target, minutes: 0 });
  data.version++;
  const work = cache.computations;
  const exForming = cache.exhaustion(data, c, {}, allTimes);
  assert.equal(exForming.get(target.t)?.exact, false);
  assert.equal(cache.computations, work, 'exactness-only change never recomputes a detector');
  data.bars.set(target.t, { ...target, minutes: 1 });
  data.version++;
  assert.equal(cache.exhaustion(data, c, {}, allTimes).get(target.t)?.exact, true);
  // A new live bar computes only that bar; the next tick of it updates one bar.
  const liveT = T0 + 20 * M1;
  data.bars.set(liveT, bar(shrinkingRows(), liveT, 5));
  data.version++;
  const before = cache.work.exhaustion;
  cache.exhaustion(data, c, {}, [...allTimes, liveT]);
  assert.equal(cache.work.exhaustion - before, 1);
  data.bars.set(liveT, { ...data.bars.get(liveT)!, rows: shrinkingRows().map(([low, buy, sell], i) => [low, buy + i, sell]) });
  data.version++;
  cache.exhaustion(data, c, {}, [...allTimes, liveT]);
  assert.equal(cache.work.exhaustion - before, 2);
  // Defaults unchanged and used by the cache.
  assert.equal(EXHAUSTION_DEFAULTS.minRows, 3);
  assert.equal(UNUSUAL_DEFAULTS.maxCells, 3);
});

test('large orders: live clock tick behind prints costs no work; replay clock changes cut and update', () => {
  const bars = Array.from({ length: 4 }, (_, i) => bar(shrinkingRows(), T0 + i * M5, 5));
  const data = dataOf(bars, 1);
  const prints: BigOrderLike[] = Array.from({ length: 20 }, (_, i) => ({ t: T0 + i * 30_000, side: i % 2 ? 'buy' as const : 'sell' as const, price: 100 + (i % 5), usd: 25_000 + i * 20_000 }));
  const cache = new SignalsCache();
  const liveCtx = { step: 1, tfMs: M5, now: T0 + 10, sourceNow: T0 + 10, replay: false };
  const live = cache.bigOrders(data, prints, 1, liveCtx, { cut: false });
  const work = cache.computations;
  for (let i = 0; i < 5; i++) {
    const next = { ...liveCtx, now: T0 + 100 + i * 500 };
    assert.equal(cache.bigOrders(data, prints, 1, next, { cut: false }), live, 'idle live tick returns the same map');
  }
  assert.equal(cache.computations, work, 'live idle clock ticks do no detector work');
  assert.deepEqual(live.get(T0)?.rows.map(r => r.low), [100, 101, 102, 103, 104]);
  const replayEarly = cache.bigOrders(data, prints, 1, { ...liveCtx, now: T0 + 90_000, replay: true }, { cut: false });
  assert.ok((replayEarly.get(T0)?.rows.length ?? 0) < 5, 'replay cuts at its clock');
  assert.deepEqual(replayEarly.get(T0), bigOrdersOf(prints, bars[0]!, { step: 1, tfMs: M5, now: T0 + 90_000, replay: true }, { cut: false }));
  const replayLater = cache.bigOrders(data, prints, 1, { ...liveCtx, now: T0 + 500_000, replay: true }, { cut: false });
  assert.ok((replayLater.get(T0)?.rows.length ?? 0) > (replayEarly.get(T0)?.rows.length ?? 0));
});

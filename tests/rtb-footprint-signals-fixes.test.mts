import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { unusualOf } from '../src/app/footprint/signals/unusual.ts';
import { unfinishedOf } from '../src/app/footprint/signals/unfinished.ts';
import { exhaustionOf } from '../src/app/footprint/signals/exhaustion.ts';

const M1 = 60_000, M15 = 15 * M1, SETTLE = 2 * M1;
const bar = (rows: Row[], t: number, minutes: number | null = 1): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, ...(minutes === null ? {} : { minutes }) });
const dataOf = (bars: readonly Bar[], step = 1) => ({ version: 1, step, fine: step, bars: new Map(bars.map(b => [b.t, b])) });
const ctxOf = (tfMs: number, now: number, step = 1) => ({ step, tfMs, now, sourceNow: now });

test('unusual batch ignores requested times that are not loaded (absent at either edge or a gap)', () => {
  const T = Date.UTC(2026, 11, 20, 12);
  const bars = Array.from({ length: 40 }, (_, i) =>
    bar([[100, i === 39 ? 1000 : 10, 0]], T - (40 - i) * M1, 1));
  const data = dataOf(bars);
  const ctx = ctxOf(M1, T + M1 + SETTLE);
  const cache = new SignalsCache();
  const times = [T - 41 * M1, ...bars.map(b => b.t), T + M1, T + 5 * M1];
  const got = cache.unusual(data, ctx, { length: 12, mult: 2 }, times);
  assert.equal(got.size, 40, 'only loaded requested times are answered');
  for (const b of bars) assert.ok(got.has(b.t));
  assert.deepEqual(got.get(bars[39]!.t)?.cells.map(c => c.low), [100]);
  // Absent in the middle is skipped too, and the loaded bars around it are computed.
  const withGap = [...bars.slice(0, 20).map(b => b.t), T - 1000, ...bars.slice(20).map(b => b.t)];
  const gotGap = cache.unusual(data, ctx, { length: 12, mult: 2 }, withGap);
  assert.equal(gotGap.size, 40);
  assert.deepEqual(gotGap.get(bars[39]!.t), got.get(bars[39]!.t));
});

test('unusual cache recomputes a bar after a late trade whose change-log entry is older than the bounded log', () => {
  const T0 = Date.UTC(2026, 11, 20, 0);
  const bars = Array.from({ length: 25 }, (_, i) => bar([[100, 10, 0], [105, 10, 0]], T0 + i * M15, 15));
  const target = bars[20]!;
  bars[20] = bar([[100, 1000, 0], [105, 10, 0]], target.t, 15);
  const data = dataOf(bars);
  const ctx = ctxOf(M15, T0 + 30 * M15 + SETTLE);
  const cache = new SignalsCache();
  const options = { length: 12, mult: 2 };
  const before = cache.unusualAt(data, target.t, ctx, options);
  assert.deepEqual(before?.cells.map(c => c.low), [100]);
  // Late trade in an old bar (index 10), then 70 live updates on a later bar; the old bar stays off view.
  const old = data.bars.get(bars[10]!.t)!;
  data.bars.set(old.t, { ...old, rows: [[100, 100_000, 0], [105, 10, 0]] });
  data.version++;
  const liveT = bars[24]!.t;
  for (let i = 0; i < 70; i++) {
    const b = data.bars.get(liveT)!;
    data.bars.set(liveT, { ...b, rows: [[100, 10 + i, 0], [105, 10, 0]] });
    data.version++;
    cache.unusual(data, ctx, options, [liveT]);
  }
  const cached = cache.unusualAt(data, target.t, ctx, options);
  const pure = unusualOf(data.bars.get(target.t)!, data.bars.values(), ctx, options);
  assert.deepEqual(cached, pure);
  assert.deepEqual(cached?.cells, [], 'the late trade in the old bar changed the baseline');
});

test('unusual exact follows a minutes-only change in unusualAt and in the cached map', () => {
  const T0 = Date.UTC(2026, 11, 20, 0);
  const bars = Array.from({ length: 14 }, (_, i) =>
    bar([[100, i === 13 ? 1000 : 10, 0]], T0 + i * M1, 1));
  const data = dataOf(bars);
  const ctx = ctxOf(M1, T0 + 20 * M1 + SETTLE);
  const cache = new SignalsCache();
  const options = { length: 12, mult: 2 };
  const target = bars[13]!;
  assert.equal(cache.unusualAt(data, target.t, ctx, options)?.exact, true);
  // Same rows, only minutes changes: new bar object at the same key and a new load version.
  data.bars.set(target.t, { ...target, minutes: 0 });
  data.version++;
  const map = cache.unusual(data, ctx, options);
  assert.equal(map.get(target.t)?.exact, false);
  assert.deepEqual(map.get(target.t), unusualOf(data.bars.get(target.t)!, data.bars.values(), ctx, options));
  const cached = cache.unusualAt(data, target.t, ctx, options);
  assert.equal(cached?.exact, false);
  // Back to fully recorded minutes-only change makes it exact again.
  data.bars.set(target.t, { ...target, minutes: 1 });
  data.version++;
  assert.equal(cache.unusual(data, ctx, options).get(target.t)?.exact, true);
  assert.equal(cache.unusualAt(data, target.t, ctx, options)?.exact, true);
});

test('firing rates stay small across row steps (synthetic smooth profiles with occasional two-sided extremes and shrinking runs)', () => {
  const N = 300, T0 = Date.UTC(2026, 11, 20), bars: Bar[] = [];
  for (let i = 0; i < N; i++) {
    const rows: Row[] = [];
    for (let j = 0; j < 100; j++) {
      let buy = 0, sell = 0;
      if (j < 10) sell = 5;
      else if (j >= 90) {
        if (i % 16 === 0) { buy = 50; sell = 50; }
        else { buy = 20; sell = 0; }
      } else { buy = 50; sell = 50; }
      rows.push([1000 + j, buy, sell]);
    }
    if (i % 22 === 0) {
      for (let j = 85; j < 90; j++) rows[j] = [1000 + j, 300, 0];
      for (let j = 90; j < 95; j++) rows[j] = [1000 + j, 150, 0];
      for (let j = 95; j < 100; j++) rows[j] = [1000 + j, 75, 0];
    }
    bars.push({ t: T0 + i * M1, rows, buyUsd: 0, sellUsd: 0, minutes: 1 });
  }
  const now = T0 + N * M1 + SETTLE;
  for (const step of [1, 2, 5, 10, 25]) {
    const ctx = { step, tfMs: M1, now, sourceNow: now };
    let u = 0, uj = 0, e = 0, ej = 0;
    for (const b of bars) {
      const fu = unfinishedOf(b, ctx);
      if (fu.judged) { uj++; if (fu.high || fu.low) u++; }
      const fe = exhaustionOf(b, ctx);
      if (fe.judged) { ej++; if (fe.high || fe.low) e++; }
    }
    assert.ok(u / N <= 0.12, `unfinished marks at $${step}: ${u}/${N}`);
    assert.ok(e / N <= 0.15, `exhaustion marks at $${step}: ${e}/${N}`);
    if (step <= 5) {
      assert.ok(u > 0, `unfinished still marks real extremes at $${step}`);
      assert.ok(e > 0, `exhaustion still marks real shrinking runs at $${step}`);
    }
    if (step === 25) {
      assert.equal(uj, 0, 'very coarse rows are not judged, not marked');
      assert.equal(ej, 0, 'very coarse rows are not judged, not marked');
    }
  }
});

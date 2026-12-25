// RTB: correction guards after d7424269: cancellable map fine loads, bounded outage recovery, slow-server alerts and wide-map exhaustion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { footprintAlertsTick } from '../src/app/footprint/signal-tick.ts';
import { SignalHost } from '../src/app/footprint/signal-host.ts';
import { withFootprintDeadline, FOOTPRINT_LOAD_DEADLINE_MS } from '../src/app/footprint/signal-load.ts';
import { FootprintData, type FootprintLoad } from '../src/app/panes/footprint.ts';
import { ensureOwnPrints, ownPrintsFor, rememberPrintsHub } from '../src/app/footprint/signals/print-windows.ts';
import type { Print } from '../src/app/prints.ts';
import { initialState } from '../src/app/store.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import type { Bar, Row } from '../src/app/footprint/types.ts';

const M = 60_000, T = 1_800_000_000_000, ID = 'binance:BTCUSDT';
const micro = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('outage: an uncancellable fine loader that never settles for an hour is abandoned and new answers resume', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => t.mock.timers.reset());
  let hang = true, calls = 0, out = 0, most = 0;
  const load: FootprintLoad = (_i, _tf, from, to, rowStep) => {
    calls++;
    if (hang) { out++; most = Math.max(most, out); return new Promise<FootprintResponse>(() => {}); }
    return new Promise<FootprintResponse>(ok => { setTimeout(() => ok({ from, step: rowStep, fine: 1, bars: [] }), 100); });
  };
  const wrapped = withFootprintDeadline(load);
  for (let s = 0; s < 3600; s++) {
    wrapped('x', '1m', 0, 1, 10, [], 5000, false, false).catch(() => {});
    t.mock.timers.tick(1000);
    await micro();
  }
  assert.ok(calls >= 2, 'the loader asked during the outage');
  // A source that cannot cancel leaves at most one abandoned probe per retry cycle (~90 s here).
  assert.ok(calls <= 42, `uncancellable probes stay bounded over an hour (${calls})`);
  assert.ok(FOOTPRINT_LOAD_DEADLINE_MS <= 60_000, 'the deadline is about a minute');
  hang = false;
  const before = calls;
  let recovered = false;
  for (let s = 0; s < 90 && !recovered; s++) {
    wrapped('x', '1m', 0, 1, 10, [], 5000, false, false).then(() => { recovered = true; }, () => {});
    t.mock.timers.tick(1000);
    await micro();
  }
  assert.ok(recovered, 'a new request is answered after the outage without reload');
  assert.ok(calls > before, 'a new request was issued');
  assert.ok(most <= 42, `the source never had more than its bounded probes out (${most})`);
});

test('outage: the map fine load recovers after an hour of a never-settling uncancellable source', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => t.mock.timers.reset());
  const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance')!, log = console.error;
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => Date.now() } }); console.error = () => {};
  try {
    const state = initialState(); state.timeframe = '1m'; state.mark.price = 48_000; state.marketId = ID;
    state.markets = [{ instrumentId: ID, venue: 'binance', marketType: 'perpetual' }];
    state.footprint = { ...state.footprint, signalExhaustion: true };
    const host = new SignalHost(), data = new FootprintData(); data.step = 1; data.fine = 0.25;
    let hang = true, calls = 0;
    const load: FootprintLoad = (_i, _tf, from, to, rowStep) => {
      calls++;
      if (hang) return new Promise<FootprintResponse>(() => {});
      return Promise.resolve({ from, step: rowStep, fine: 0.25, bars: [{ t: T, minutes: 1, buyUsd: 1, sellUsd: 0, rows: [[48_000, 1, 0]] }] });
    };
    const req = { data, state, view: { t0: T, t1: T + M, p0: 47_000, p1: 49_000 }, drawn: true, markets: [ID], tf: '1m', tfMs: M, load, onLoad: () => {}, sourceNow: () => Date.now(), lod: { barAlpha: 1, sellBuyAlpha: 1 }, rowPx: 20 };
    for (let s = 0; s < 3600; s++) {
      host.ensureFine({ ...req, sourceNow: Date.now() });
      t.mock.timers.tick(1000);
      await micro();
    }
    assert.ok(calls >= 2, 'the map fine loader asked during the outage');
    assert.ok(calls <= 45, `map fine probes stay bounded over an hour (${calls})`);
    hang = false;
    let loaded = false;
    for (let s = 0; s < 90 && !loaded; s++) {
      host.ensureFine({ ...req, sourceNow: Date.now() });
      t.mock.timers.tick(1000);
      await micro();
      loaded = host.fine.bars.size > 0;
    }
    assert.ok(loaded, 'the map fine loader answers within 90 s of the server return');
  } finally {
    Object.defineProperty(globalThis, 'performance', realPerf); console.error = log;
  }
});

test('outage: a cancellable fine load aborts and frees its slot at once, with at most two out', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => t.mock.timers.reset());
  let hang = true, out = 0, most = 0;
  const load: FootprintLoad = (_i, _tf, from, to, rowStep, _c, _b, _v, _s, _p, signal) => new Promise<FootprintResponse>((ok, bad) => {
    out++; most = Math.max(most, out);
    const end = (f: () => void): void => { out--; f(); };
    signal?.addEventListener('abort', () => end(() => bad(new Error('aborted'))), { once: true });
    if (!hang) setTimeout(() => end(() => ok({ from, step: rowStep, fine: 1, bars: [] })), 100);
  });
  const wrapped = withFootprintDeadline(load);
  for (let s = 0; s < 3600; s++) {
    wrapped('x', '1m', 0, 1, 10, [], 5000, false, false).catch(() => {});
    t.mock.timers.tick(1000);
    await micro();
  }
  assert.ok(most <= 2, `never more than two cancellable requests out (${most})`);
  assert.equal(out, 0, 'all timed-out requests were aborted and released');
  hang = false;
  let recovered = false;
  for (let s = 0; s < 90 && !recovered; s++) {
    wrapped('x', '1m', 0, 1, 10, [], 5000, false, false).then(() => { recovered = true; }, () => {});
    t.mock.timers.tick(1000);
    await micro();
  }
  assert.ok(recovered, 'the cancellable loader answers within 90 s of the server return');
});

test('slow server: 30 s answers at 1m and 5m alert every eligible candle once, late and with its own candle', async t => {
  for (const tf of ['1m', '5m'] as const) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
    try {
    const tfMs = TIMEFRAMES[tf]!;
    const state = initialState(); state.timeframe = tf; state.mark.price = 48_000; state.marketId = ID;
    state.markets = [{ instrumentId: ID, venue: 'binance', marketType: 'perpetual' }];
    state.sounds.panels.footprint = { ...state.sounds.panels.footprint, exhaustion: true, orders: false, unusual: false };
    state.footprint = { ...state.footprint, signalExhaustion: true };
    const fired: FootprintAlertOut[] = [];
    const load: FootprintLoad = (_inst, _tf, from, to, rowStep) => new Promise<FootprintResponse>(ok => {
      setTimeout(() => {
        const bars: Bar[] = [];
        for (let start = from; start < to; start += tfMs) {
          const rows: Row[] = [];
          let buyTotal = 0, sellTotal = 0;
          for (let i = 0; i < 20; i++) {
            const buy = i === 17 ? 300 : i === 18 ? 100 : i === 19 ? 20 : 1;
            const sell = i === 2 ? 300 : i === 1 ? 100 : i === 0 ? 20 : 1;
            rows.push([48_000 + i * rowStep, buy, sell]);
            buyTotal += buy; sellTotal += sell;
          }
          if (start < Date.now()) bars.push({ t: start, minutes: start + tfMs + 120_000 <= Date.now() ? tfMs / M : 0, rows, buyUsd: buyTotal, sellUsd: sellTotal });
        }
        ok({ from, step: rowStep, fine: 0.25, bars });
      }, 30_000);
    });
    const engine = new FootprintAlerts({
      state: () => state, startedAt: T, coin: () => 'BTC', markets: () => [ID], rowStep: () => 10,
      load, sourceNow: () => Date.now(), fire: a => fired.push(a),
    });
    const host = { footprint: engine };
    let clock = T;
    for (let s = 0; s < 3700; s++) {
      clock += 1000;
      t.mock.timers.tick(1000);
      footprintAlertsTick(host, clock);
      await micro();
    }
    const expected = new Set<number>();
    const endClock = T + 3700_000;
    for (let start = Math.ceil(T / tfMs) * tfMs; start < endClock; start += tfMs) {
      const settleAt = start + tfMs + 120_000;
      if (settleAt <= endClock && start + tfMs > T) expected.add(start);
    }
    const byCandle = new Map<number, number[]>();
    for (const a of fired) {
      const candle = Number(a.key.split('|').at(-1));
      byCandle.set(candle, [...(byCandle.get(candle) ?? []), a.at]);
      assert.match(a.text, new RegExp(`BTC ${tf}`), 'the alert names its own timeframe');
    }
    for (const start of expected) {
      const at = byCandle.get(start);
      assert.ok(at && at.length === 1, `${tf}: candle ${start} alerted once (got ${at?.length ?? 0})`);
      const settleAt = start + tfMs + 120_000;
      assert.ok(at[0]! >= settleAt + 29_000, `${tf}: late answer judged after the 30 s request (${at[0]! - settleAt} ms)`);
    }
    assert.equal(fired.length, expected.size, `${tf}: no unexpected alerts`);
    } finally { t.mock.timers.reset(); }
  }
});

test('wide map bounds: 125 candles at 22 px ask, a week on a wide map asks nothing', () => {
  const state = initialState(); state.mark.price = 48_000; state.footprint = { ...state.footprint, signalExhaustion: true };
  const run = (candles: number, plotW?: number, tf: '5m' | '1h' = '5m') => {
    const host = new SignalHost(), data = new FootprintData(); data.step = 32; data.fine = 0.25;
    let asked = 0; const load: FootprintLoad = () => { asked++; return new Promise(() => {}); };
    const tfMs = tf === '5m' ? 5 * M : 60 * M;
    host.ensureFine({ data, state, view: { t0: T, t1: T + candles * tfMs, p0: 47_000, p1: 49_000 }, drawn: true, markets: [ID], tf, tfMs, load, onLoad: () => {}, sourceNow: T + candles * tfMs,
      lod: { barAlpha: 0.14, sellBuyAlpha: 0 }, rowPx: 22, ...(plotW ? { plotW } : {}) } as never);
    host.clearFine();
    return asked;
  };
  assert.equal(run(125, 2758), 1, '125 candles of 22 px on a 2,758 px map ask');
  assert.equal(run(2016, 2758, '5m'), 0, 'a week of 5m candles asks nothing');
  assert.equal(run(168, 2758, '1h'), 1, 'a week of 1h candles at 16 px on a 2,758 px map asks (marks draw)');
});

test('outage: the alert print loader abandons a hanging uncancellable source and answers again after an hour', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  let hang = true, calls = 0;
  const source = {
    printsOf: (_from: number, _to: number, _min: number, _only: unknown, _signal?: AbortSignal) => {
      calls++;
      if (hang) return new Promise<{ prints: Print[]; floor: number; final: boolean }>(() => {});
      return Promise.resolve({ prints: [{ t: T + 1, id: ID, side: 'buy', price: 48_000, usd: 6_000_000 }], floor: 25_000, final: true });
    },
  };
  t.after(() => t.mock.timers.reset());
  const hub = { prints: { items: [] as Print[], version: 1 }, source, sourceNow: () => Date.now() };
  rememberPrintsHub(hub as never);
  const from = T, to = T + M;
  for (let s = 0; s < 3600; s++) {
    ensureOwnPrints(hub.prints, from, to, 25_000, [ID], 5_000_000);
    t.mock.timers.tick(1000);
    await micro();
  }
  assert.ok(calls >= 2, 'the loader asked during the outage');
  assert.ok(calls <= 42, `uncancellable print probes stay bounded over an hour (${calls})`);
  hang = false;
  let ready = false;
  for (let s = 0; s < 90 && !ready; s++) {
    ensureOwnPrints(hub.prints, from, to, 25_000, [ID], 5_000_000);
    t.mock.timers.tick(1000);
    await micro();
    ready = !!ownPrintsFor(hub.prints, from, to, 25_000, [ID]);
  }
  assert.ok(ready, 'a print answer is held within 90 s of the server return');
});

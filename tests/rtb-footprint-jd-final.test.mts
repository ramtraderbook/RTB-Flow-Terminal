import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import type { CandleRow, AppState } from '../src/app/store.ts';
import { initialState } from '../src/app/store.ts';
import type { FootprintLoad } from '../src/app/panes/footprint.ts';
import { FootprintData } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { footprintAlertsTick } from '../src/app/footprint/signal-tick.ts';
import { SignalHost } from '../src/app/footprint/signal-host.ts';
import { DEFAULT_PANEL_SOUNDS, readSounds } from '../src/app/sound/rules.ts';
import { Alerts } from '../src/app/sound/alerts.ts';
import { FlowBook } from '../src/app/flow-book.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import type { Print } from '../src/app/prints.ts';
import { setLanguage, tn, type Pack } from '../src/app/i18n.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { paintFootprint } from '../src/app/panes/footprint.ts';
import { paintSignalMarks } from '../src/app/footprint/signal-draw.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { signalRowLayout } from '../src/app/footprint/signal-geometry.ts';
import { FOOTPRINT_STYLES } from '../src/app/footprint/styles/index.ts';
import { candleHalo } from '../src/app/footprint/candle-draw.ts';
import { signalsNotJudgedNote, notJudgedReasonText } from '../src/app/footprint/signal-status.ts';

const M = 60_000, TF5 = 5 * M, TF15 = 15 * M, SETTLE = 2 * M;
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const MARKET = 'binance:BTCUSDT:perp';
const flush = async (n = 10): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const row = (low: number, buy: number, sell: number): Row => [low, buy, sell];
const bar = (t: number, rows: Row[], minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });

function makeState(tf = '5m', panel: Partial<{ exhaustion: boolean; unusual: boolean; orders: boolean; minOrderUsd: number }> = {}, grouping: FootprintSettings['grouping'] = 'auto'): AppState {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = tf; state.marketId = MARKET;
  state.markets = [{ instrumentId: MARKET, venue: 'binance', marketType: 'perpetual' }];
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000, ...(grouping !== 'auto' ? { grouping } : {}) };
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, ...panel } } });
  return state;
}

// ---- A101: a footprint load that never settles stops holding the loader after 20 s -----------------------------

test('A101 a hanging footprint load of the alerts is rejected after 60 s: the next tick asks again and alerts inside the pending bound', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance')!;
  const realNow = Date.now;
  let clock = T0 + TF5 + SETTLE + 1_000, perf = clock;
  (globalThis as { performance: Performance }).performance = { now: () => perf } as Performance;
  Date.now = () => clock;
  try {
    const state = makeState('5m', { unusual: true });
    const map = new Map<number, Bar>();
    for (let k = 1; k <= 30; k++) map.set(T0 - k * TF5, bar(T0 - k * TF5, [row(100, 10, 0), row(102, 10, 0)]));
    map.set(T0, bar(T0, [row(100, 1000, 0), row(102, 10, 0)]));
    let calls = 0;
    let late: ((body: FootprintResponse) => void) | null = null;
    const load: FootprintLoad = async (_inst, tf, from, to, rowStep) => {
      calls++;
      if (calls === 1) return new Promise<FootprintResponse>(ok => { late = ok; });
      const tfMs = TIMEFRAMES[tf] ?? TF5, out: FootprintResponse['bars'] = [];
      for (const [tt, b] of map) if (tt >= from && tt < to) out.push({ ...b, rows: b.rows.map(r => [...r] as Row) });
      return { step: rowStep, fine: 0.25, bars: out, from };
    };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({ state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => 10, sourceNow: () => clock, fire: a => fired.push(a) });
    engine.tick(clock); await flush();
    assert.equal(calls, 1, 'first request hangs');
    clock += 10_000; perf = clock; engine.tick(clock); await flush();
    assert.equal(calls, 1, 'still inside the limit: no second request');
    clock += 51_000; perf = clock;
    engine.tick(clock); await flush();
    t.mock.timers.tick(60_000); await flush();
    assert.equal(engine.rows.busy, false, 'the timed-out request no longer holds FootprintData');
    clock += 6_000; perf = clock;
    engine.tick(clock); await flush();
    engine.tick(clock); await flush();
    assert.equal(calls, 2, 'the next tick after the retry pause asks again');
    assert.equal(fired.length, 1, `the alert still comes inside freshness: ${JSON.stringify(fired.map(a => a.text))}`);
    assert.match(fired[0]!.text, /threshold/);
    (late as unknown as (body: FootprintResponse) => void)({ step: 10, fine: 0.25, bars: [], from: T0 - 30 * TF5 });
    await flush(); clock += 1_000; perf = clock; engine.tick(clock); await flush();
    assert.equal(fired.length, 1, 'a late answer from the timed-out request adds nothing');
  } finally {
    Date.now = realNow;
    Object.defineProperty(globalThis, 'performance', realPerf);
  }
});

test('A101 the map\'s fine exhaustion load is bounded too: after 60 s it is free and the next frame asks again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance')!;
  const realNow = Date.now;
  let perf = 1_000_000;
  (globalThis as { performance: Performance }).performance = { now: () => perf } as Performance;
  Date.now = () => perf;
  try {
    const state = makeState('1m', { exhaustion: true });
    state.footprint = { ...state.footprint, signalExhaustion: true };
    state.show.footprint = true;
    const data = new FootprintData(); data.step = 1; data.fine = 0.25;
    const host = new SignalHost();
    let calls = 0; let late: ((body: FootprintResponse) => void) | null = null;
    const load: FootprintLoad = async (_inst, _tf, from, to, rowStep) => {
      calls++;
      if (calls === 1) return new Promise<FootprintResponse>(ok => { late = ok; });
      return { step: rowStep, fine: 0.25, bars: [{ t: T0, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 10, 0)] }], from };
    };
    let loaded = 0;
    const req = { data, state, view: { t0: T0, t1: T0 + M, p0: 0, p1: 1 }, drawn: true, markets: [MARKET], tf: '1m', tfMs: M, load, onLoad: () => { loaded++; }, sourceNow: T0 + M };
    host.ensureFine(req);
    assert.equal(calls, 1); assert.equal(host.fine.busy, true);
    perf += 10_000; host.ensureFine(req); assert.equal(calls, 1, 'still inside 60 s');
    perf += 51_000;
    t.mock.timers.tick(60_000); await flush();
    assert.equal(host.fine.busy, false, 'timed out: the fine loader is free');
    perf += 6_000;
    host.ensureFine(req); await flush();
    assert.equal(calls, 2, 'the next frame asks again');
    assert.equal(host.fine.bars.size, 1); assert.equal(loaded, 1);
    (late as unknown as (body: FootprintResponse) => void)({ step: 1, fine: 0.25, bars: [], from: T0 });
    await flush(); await flush();
    assert.equal(loaded, 1, 'the late answer is dropped');
  } finally { Date.now = realNow; Object.defineProperty(globalThis, 'performance', realPerf); }
});

// ---- B104: throttled hidden tab vs real sleep -----------------------------------------------------------------------------------

function alertWorld(tf: string, panel: Partial<{ orders: boolean; unusual: boolean; exhaustion: boolean }> = { orders: true }) {
  const state = makeState(tf, panel);
  const fired: FootprintAlertOut[] = [];
  let clock = T0;
  const tfMs = TIMEFRAMES[tf] ?? TF5;
  const prints = (from: number, to: number, min?: number): Promise<Print[]> => {
    const out: Print[] = [];
    for (let start = Math.floor(from / tfMs) * tfMs; start < to; start += tfMs) {
      if (start + 1_000 >= from && start + 1_000 < to && 6_000_000 >= (min ?? 0)) out.push({ t: start + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 });
    }
    return Promise.resolve(out);
  };
  const book = { items: [] as Print[], version: 1 };
  const hub = { prints: book, source: { prints }, sourceNow: () => clock };
  const load: FootprintLoad = async (_inst, tframe, from, to, rowStep) => {
    const ms = TIMEFRAMES[tframe] ?? TF5, out: FootprintResponse['bars'] = [];
    for (let start = Math.floor(from / ms) * ms; start < to; start += ms) if (start >= from && start < to) out.push({ t: start, minutes: ms / M, buyUsd: 0, sellUsd: 0, rows: [row(48_000, 10, 0)] });
    return { step: rowStep > 0 ? rowStep : 10, fine: 0.25, bars: out, from };
  };
  const engine = new FootprintAlerts({
    state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => 10,
    prints: { book: () => book, revision: () => 1, printsFrom: () => 25_000, printsWithin: () => 25_000 },
    hub: hub as never, sourceNow: () => clock, fire: a => fired.push(a),
  });
  return { state, engine, fired, prints, book, setClock: (n: number) => { clock = n; } };
}

for (const tf of ['1m', '5m', '15m'] as const) {
  test(`B104 ticks every 60 s on ${tf} still alert the candle that settled since the last tick`, async () => {
    const realNow = Date.now;
    try {
      const w = alertWorld(tf);
      const host = { footprint: w.engine };
      const tfMs = TIMEFRAMES[tf]!;
      const settleAt = T0 + tfMs + SETTLE;
      for (let at = T0 + 45_000; at <= settleAt + 105_000; at += 60_000) {
        w.setClock(at); Date.now = () => at;
        footprintAlertsTick(host, at); await flush();
      }
      const target = w.fired.filter(a => a.key.includes(String(T0)));
      assert.equal(target.length, 1, `one alert for the settled ${tf} candle: ${JSON.stringify(w.fired.map(a => a.key))}`);
      assert.match(target[0]!.text, /bought 1 order/);
      assert.equal(w.fired.filter(a => a.key === target[0]!.key).length, 1, 'never two alerts for one candle');
    } finally { Date.now = realNow; }
  });
}

test('B104 a two-hour gap is a real sleep: old candles say nothing, the next settled candle alerts once', async () => {
  const realNow = Date.now;
  try {
    const w = alertWorld('5m');
    const host = { footprint: w.engine };
    let at = T0 + 45_000;
    w.setClock(at); Date.now = () => at; footprintAlertsTick(host, at); await flush();
    // Wake two hours later, long after T0's candle settled.
    at = T0 + 2 * 3_600_000 + 30_000;
    w.setClock(at); Date.now = () => at; footprintAlertsTick(host, at); await flush();
    assert.equal(w.fired.length, 0, 'nothing old after a real sleep');
    const nextStart = T0 + 2 * 3_600_000, nextSettle = nextStart + TF5 + SETTLE;
    for (at += 60_000; at <= nextSettle + 60_000; at += 60_000) {
      w.setClock(at); Date.now = () => at; footprintAlertsTick(host, at); await flush();
    }
    assert.ok(w.fired.length >= 1, 'the first candle settling after waking alerts');
    assert.ok(!w.fired.some(a => a.key.includes(String(T0))), 'no candle from before the sleep alerted');
    const first = w.fired[0]!;
    assert.equal(w.fired.filter(a => a.key === first.key).length, 1, 'never two alerts for one candle');
    assert.ok(first.key.includes(String(nextStart - TF5)), `the first candle settling after waking: ${first.key}`);
  } finally { Date.now = realNow; }
});

// ---- A102: the row step is read once per candle at settlement --------------------------------------------------------------

test('A102 the row step read at settlement is kept while a load is out: a later zoom or map draw does not change it', async () => {
  const realNow = Date.now;
  let clock = T0 + TF5 + SETTLE + 1_000;
  Date.now = () => clock;
  try {
    const state = makeState('5m', { orders: true });
    let step = 40; const held: (() => void)[] = []; let hold = true;
    const load: FootprintLoad = async (_inst, _tf, from, to, rowStep) => {
      const out: FootprintResponse['bars'] = [];
      for (let start = Math.floor(from / TF5) * TF5; start < to; start += TF5) if (start >= from && start < to) out.push({ t: start, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [row(48_000, 10, 0)] });
      if (hold) await new Promise<void>(ok => held.push(ok));
      return { step: rowStep, fine: 0.25, bars: out, from };
    };
    const print: Print = { t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_003, usd: 6_000_000 };
    const book = { items: [print], version: 1 };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({
      state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => step,
      prints: { book: () => book, revision: () => 1, printsFrom: () => 25_000, printsWithin: () => 25_000 },
      hub: { prints: book, source: { prints: async () => [print] }, sourceNow: () => clock } as never,
      sourceNow: () => clock, fire: a => fired.push(a),
    });
    engine.tick(clock); await flush();
    assert.equal(fired.length, 0, 'waiting for the rows');
    step = 80; // a zoom or first map draw mid-load
    hold = false;
    for (const f of held) f();
    await flush();
    engine.tick(clock); await flush();
    assert.equal(fired.length, 1);
    assert.match(fired[0]!.text, /48,020/);
  } finally { Date.now = realNow; }
});

// ---- A103: covered but not exact yet is retried, not marked handled ------------------------------------------------------------

test('A103 a covered candle whose last minute is missing waits, asks again and alerts once exact', async () => {
  const realNow = Date.now;
  const S = T0 + TF5 + SETTLE;
  let clock = S + 1_000; Date.now = () => clock;
  try {
    const state = makeState('5m', { unusual: true });
    const map = new Map<number, Bar>();
    for (let k = 1; k <= 30; k++) map.set(T0 - k * TF5, bar(T0 - k * TF5, [row(48_000, 10, 0), row(48_002, 10, 0)]));
    let calls = 0;
    const load: FootprintLoad = async (_inst, tf, from, to, rowStep) => {
      calls++;
      const tfMs = TIMEFRAMES[tf] ?? TF5, out: FootprintResponse['bars'] = [];
      for (let start = Math.floor(from / tfMs) * tfMs; start < to; start += tfMs) {
        if (start < from || start >= to) continue;
        if (start === T0) out.push({ t: T0, minutes: calls <= 1 ? 4 : 5, buyUsd: 0, sellUsd: 0, rows: [row(48_000, 1000, 0), row(48_002, 10, 0)] });
        else { const b = map.get(start); if (b) out.push({ ...b, rows: b.rows.map(r => [...r] as Row) }); }
      }
      return { step: rowStep, fine: 0.25, bars: out, from };
    };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({ state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => 10, sourceNow: () => clock, fire: a => fired.push(a) });
    engine.tick(clock); await flush();
    engine.tick(clock); await flush();
    assert.equal(calls, 1); assert.equal(fired.length, 0, 'covered but not exact: not handled, no alert yet');
    clock += 5_000; engine.tick(clock); await flush();
    engine.tick(clock); await flush();
    assert.ok(calls >= 2, 'asked again');
    assert.equal(fired.length, 1, `judged when exact: ${JSON.stringify(fired.map(a => a.text))}`);
    await flush(); clock += 1_000; engine.tick(clock); await flush();
    assert.equal(fired.length, 1, 'never twice for one candle');
  } finally { Date.now = realNow; }
});

// ---- A104: the alert asks for the chart\'s markets, or narrows by size and says when a cut may hide an order -------------------------

test('A104 the alert\'s print source is asked for the chart\'s markets only when it can (printsOf)', async () => {
  const realNow = Date.now;
  const S = T0 + TF5 + SETTLE;
  Date.now = () => S + 1_000;
  try {
    const state = makeState('5m', { orders: true });
    const load: FootprintLoad = async (_inst, _tf, from, to, rowStep) => ({ step: rowStep, fine: 0.25, bars: [{ t: T0, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [row(48_000, 10, 0)] }], from });
    const chartOrder: Print = { t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 };
    const others: Print[] = Array.from({ length: 5_000 }, (_, i) => ({ t: T0 + 1_000 + (i % 1000), id: 'other:BTCUSDT', side: 'buy', price: 48_000, usd: 10_000_000 }));
    const asked: { ids?: readonly string[]; from: number; to: number }[] = [];
    const source = {
      prints: async () => { throw new Error('prints must not be called when printsOf takes the markets'); },
      printsOf: async (from: number, to: number, _min: number, only: { ids: readonly string[] }) => { asked.push({ ids: only.ids, from, to }); return { prints: [chartOrder].filter(p => p.t >= from && p.t < to), floor: _min, final: true }; },
    };
    const book = { items: [], version: 1 };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({
      state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => 10,
      prints: { book: () => book, revision: () => 1, printsFrom: () => 25_000, printsWithin: () => 25_000 },
      hub: { prints: book, source, sourceNow: () => S + 1_000 } as never,
      sourceNow: () => S + 1_000, fire: a => fired.push(a),
    });
    engine.tick(S + 1_000); await flush();
    engine.tick(S + 1_000); await flush();
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0]!.ids, [MARKET]);
    assert.deepEqual([asked[0]!.from, asked[0]!.to], [T0, T0 + TF5]);
    assert.equal(fired.length, 1, `the chart order alerts from its own list: ${JSON.stringify(fired.map(a => a.text))}`);
    assert.match(fired[0]!.text, /bought 1 order/);
    void others;
  } finally { Date.now = realNow; }
});

test('A104 a source without printsOf narrows by size, and a cut that may hide an order is told (never silent)', async () => {
  const realNow = Date.now;
  const S = T0 + TF5 + SETTLE;
  Date.now = () => S + 1_000;
  try {
    const state = makeState('5m', { orders: true });
    const load: FootprintLoad = async (_inst, _tf, from, to, rowStep) => ({ step: rowStep, fine: 0.25, bars: [{ t: T0, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [row(48_000, 10, 0)] }], from });
    const mins: number[] = [];
    const source = {
      // A cut answer of other markets' large orders, even narrowed to the alert size: the chart market could be missing.
      prints: async (_from: number, _to: number, min?: number) => {
        mins.push(min ?? 0);
        return Array.from({ length: 5_000 }, (_, i) => ({ t: T0 + 1_000 + (i % 1000), id: 'other:BTCUSDT', side: 'buy' as const, price: 48_000, usd: Math.max(min ?? 0, 10_000_000) }));
      },
    };
    const book = { items: [], version: 1 };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({
      state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => 10,
      prints: { book: () => book, revision: () => 1, printsFrom: () => 25_000, printsWithin: () => 25_000 },
      hub: { prints: book, source, sourceNow: () => S + 1_000 } as never,
      sourceNow: () => S + 1_000, fire: a => fired.push(a),
    });
    engine.tick(S + 1_000); await flush();
    engine.tick(S + 1_000); await flush();
    assert.ok(mins[0] === 1_500_000, 'first ask at the marks\' size');
    assert.ok(mins.some(m => m >= 5_000_000), `narrowed by size: ${JSON.stringify(mins)}`);
    assert.equal(fired.length, 1, 'the cut that may hide an order is told');
    assert.match(fired[0]!.text, /cut at 5,000 orders/);
  } finally { Date.now = realNow; }
});

// ---- B101: marks set their own opacity, independent of the canvas state the last row left -----------------------------

function paintFor(style: FootprintSettings['style'], startAlpha: number, lod: { barAlpha: number; sellBuyAlpha: number }, mode: FootprintSettings['text'] = 'split') {
  const p = PALETTES.daylight!;
  const t = T0;
  const data = new FootprintData(); data.step = data.fine = 1; data.version = 1;
  const b: Bar = { t, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 500, 400)] };
  data.bars = new Map([[t, b]]);
  const frame = {
    active: true, settingsKey: 's', ctx: { step: 1, tfMs: M, now: t + M + SETTLE, sourceNow: t + M + SETTLE },
    fineStep: 1, visibleTimes: [t],
    exhaustion: new Map([[t, { exact: true, judged: true, partsChecked: false, low: null, high: { rows: [{ low: 100, buy: 100, sell: 0, aggressor: 100 }] } }]]),
    unusual: new Map([[t, { exact: true, cells: [{ low: 100, volume: 9000, threshold: 100, sigma: 5 }] }]]),
    orders: new Map([[t, { exact: true, cut: false, rows: [], markedRows: [] }]]),
    coverage: new Map(), unjudged: new Map(), path: null, notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [],
  };
  const ph = 300, rowH = 25, span = ph / rowH, view = new View({ t0: T0 - M / 2, t1: T0 + 1.5 * M, p0: 99, p1: 99 + span });
  const pw = 360, slot = pw * M / (view.t1 - view.t0);
  const st = settings({ ...modePatch(mode), signalExhaustion: true, signalUnusual: true });
  const layout = signalRowLayout({ body: 10, candleCenter: 15, colLeft: 20, colWidth: slot - 25 }, st);
  const ops: { style: string; alpha: number }[] = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', textBaseline: 'middle', globalAlpha: startAlpha, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, textAlign: 'left', lineJoin: 'miter', lineCap: 'butt' };
  const stack: Record<string, unknown>[] = [];
  let path: unknown = null; let cur: [number, number] = [0, 0];
  const methods: Record<string, (...a: never[]) => unknown> = {
    save: () => { stack.push({ ...state }); }, restore: () => { const old = stack.pop(); if (old) Object.assign(state, old); },
    beginPath: () => { path = {}; }, closePath: () => undefined, moveTo: (x: number, y: number) => { cur = [x, y]; path = { x, y }; },
    lineTo: () => undefined, roundRect: () => undefined, rect: () => undefined, arc: () => undefined, setLineDash: () => undefined,
    measureText: (s: string) => ({ width: String(s).length * 6 }),
    fill: () => ops.push({ style: String(state.fillStyle), alpha: Number(state.globalAlpha) }),
    stroke: () => ops.push({ style: String(state.strokeStyle), alpha: Number(state.globalAlpha) }),
    fillRect: () => ops.push({ style: String(state.fillStyle), alpha: Number(state.globalAlpha) }),
    strokeRect: () => ops.push({ style: String(state.strokeStyle), alpha: Number(state.globalAlpha) }),
    fillText: () => undefined, strokeText: () => undefined,
  };
  const ctx = new Proxy(state, { get: (target, k) => typeof k === 'string' && k in methods ? methods[k] : target[String(k)], set: (target, k, v) => { if (typeof k === 'string') target[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  const painter = style ? FOOTPRINT_STYLES.find(s => s.id === style)!.paint : paintFootprint;
  paintAt(1);
  try { painter(ctx, data, lod as never, '1m', view, pw, ph, p, undefined, { marks: null, settings: st, signals: frame as never }); } finally { paintAt(null); }
  void cur; void layout;
  return { ops, halo: candleHalo(p) };
}
function modePatch(mode: FootprintSettings['text']): Partial<FootprintSettings> { return mode === 'split' ? {} : { text: mode }; }

test('B101 marks set their own opacity (numbers\' or bars\' level), independent of the canvas opacity left behind', () => {
  const lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  for (const style of [undefined, 'delta', 'volume', 'cells'] as const) {
    for (const mode of ['split', 'none'] as const) {
      const a = paintFor(style, 1, mode === 'none' ? { ...lod, sellBuyAlpha: 0 } : lod, mode);
      const b = paintFor(style, 0.2, mode === 'none' ? { ...lod, sellBuyAlpha: 0 } : lod, mode);
      const marksA = a.ops.filter(o => o.style === a.halo), marksB = b.ops.filter(o => o.style === b.halo);
      assert.ok(marksA.length > 0, `${style ?? 'bars'} ${mode}: halo drawn`);
      assert.deepEqual(marksB.map(o => o.alpha), marksA.map(o => o.alpha), `${style ?? 'bars'} ${mode}: canvas opacity left behind does not change marks`);
    }
  }
  const direct = (start: number, lodValue: { barAlpha: number; sellBuyAlpha: number }, mode: FootprintSettings['text']) => {
    const p = PALETTES.daylight!;
    const data = new FootprintData(); data.step = data.fine = 1; data.version = 1;
    data.bars = new Map([[T0, { t: T0, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 500, 400)] }]]);
    const frame = { active: true, settingsKey: 's', fineStep: 1, visibleTimes: [T0], exhaustion: new Map(), unusual: new Map([[T0, { exact: true, cells: [{ low: 100, volume: 9000, threshold: 100, sigma: 5 }] }]]), orders: new Map(), coverage: new Map(), unjudged: new Map(), path: null, notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [], ctx: { step: 1, tfMs: M, now: T0 + M, sourceNow: T0 + M } } as never;
    const view = new View({ t0: T0 - M / 2, t1: T0 + 1.5 * M, p0: 99, p1: 111 });
    const st = settings({ ...modePatch(mode), signalUnusual: true });
    const ops: number[] = [];
    const state: Record<string, unknown> = { globalAlpha: start, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter', lineCap: 'butt' };
    const stack: Record<string, unknown>[] = [];
    const methods: Record<string, (...a: never[]) => unknown> = {
      save: () => { stack.push({ ...state }); }, restore: () => { const old = stack.pop(); if (old) Object.assign(state, old); },
      beginPath: () => undefined, closePath: () => undefined, moveTo: () => undefined, lineTo: () => undefined, roundRect: () => undefined, rect: () => undefined, arc: () => undefined,
      measureText: () => ({ width: 6 }),
      fill: () => ops.push(Number(state.globalAlpha)), stroke: () => ops.push(Number(state.globalAlpha)),
    };
    const ctx = new Proxy(state, { get: (target, k) => typeof k === 'string' && k in methods ? methods[k] : target[String(k)], set: (target, k, v) => { if (typeof k === 'string') target[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    paintSignalMarks(ctx, data, lodValue as never, '1m', view, 360, 300, p, { colLeft: 20, colWidth: 120, endPiece: 14 }, st, frame);
    return ops;
  };
  const printed = { barAlpha: 1, sellBuyAlpha: 0.5, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  assert.deepEqual(direct(0.2, printed, 'split'), direct(1, printed, 'split'), 'numbers printed: uses the numbers\' level, same regardless of prior alpha');
  assert.equal(direct(1, printed, 'split')[0], 0.5, 'base alpha is the numbers\' level');
  const hidden = { barAlpha: 0.7, sellBuyAlpha: 0, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  assert.deepEqual(direct(0.2, hidden, 'none'), direct(1, hidden, 'none'), 'no numbers: uses the bars\' level, same regardless of prior alpha');
  assert.ok(Math.abs(direct(1, hidden, 'none')[0]! - 0.7) < 1e-9, 'base alpha is the bars\' level');
});

// ---- B102: a point on the mark in the 14 px end piece is its row's -----------------------------

test('B102 the footprint row hit includes the reserved end piece so pointing at a mark shows its row', () => {
  const base = { body: 20, candleCenter: 30, colLeft: 40, colWidth: 120 };
  const withSignals = signalRowLayout(base, { signalOrders: true });
  assert.equal(withSignals.colWidth, 106);
  assert.equal(withSignals.endPiece, 14);
  const src = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  const start = src.indexOf('footprintCellUnder(x:');
  const body = src.slice(start, src.indexOf('\n  }', start));
  assert.match(body, /endPiece|hitWidth/, 'footprintCellUnder includes the signal end piece in the hit x range');
  assert.match(body, /this\.#signals\.hitWidth|signalRowHitWidth/, 'one call into our module for the hit width');
});

// ---- B103: the fine exhaustion load asks only while marks can draw and for bounded candles -----------------------------

test('B103 the fine exhaustion load is asked only where marks can draw and for a bounded number of candles', async () => {
  const state = makeState('1m', { exhaustion: true });
  state.footprint = { ...state.footprint, signalExhaustion: true };
  state.show.footprint = true;
  const data = new FootprintData(); data.step = 1; data.fine = 0.25;
  const run = (view: { t0: number; t1: number }, lod: { barAlpha: number; sellBuyAlpha: number }, rowPx: number) => {
    const host = new SignalHost();
    let calls = 0;
    const load: FootprintLoad = async (_inst, _tf, from, to, rowStep) => { calls++; return { step: rowStep, fine: 0.25, bars: [], from }; };
    host.ensureFine({ data, state, view: { ...view, p0: 0, p1: 1 }, drawn: true, markets: [MARKET], tf: '1m', tfMs: M, load, onLoad: () => {}, sourceNow: T0, lod, rowPx } as never);
    return calls;
  };
  // Zoomed out over a week of 1m candles: bounded (no request even with bars fully visible).
  assert.equal(run({ t0: T0 - 7 * 24 * 3_600_000, t1: T0 }, { barAlpha: 1, sellBuyAlpha: 1 }, 20), 0, 'a week of candles asks the fine load nothing');
  // Marks cannot draw (faded out): nothing asked.
  assert.equal(run({ t0: T0, t1: T0 + 6 * M }, { barAlpha: 0, sellBuyAlpha: 0 }, 20), 0, 'faded out: no fine load');
  // No numbers printed and rows shorter than the standalone mark minimum: nothing asked.
  assert.equal(run({ t0: T0, t1: T0 + 6 * M }, { barAlpha: 1, sellBuyAlpha: 0 }, 7), 0, 'rows too short for marks when no numbers print: no fine load');
  // A normal mode view with marks drawing asks once, bounded to the view plus its small margin.
  assert.equal(run({ t0: T0, t1: T0 + 12 * M }, { barAlpha: 1, sellBuyAlpha: 1 }, 20), 1, 'normal view asks once');
});

// ---- A105, B106, B107, B108, A106: texts, reason states, packs and sound/alerts hooks --------------------------------------

test('A105 guide and Sounds panel say the order alert has its own size ($5M) above the marks\' ($1.5M)', () => {
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  assert.match(guide, /Smallest order to alert \(USD\)/);
  assert.match(guide, /\$5M/);
  assert.match(guide, /\$1\.5M/);
  assert.match(guide, /size of its own|own size/i);
  const panel = fs.readFileSync('src/app/footprint/signal-alert-panel.ts', 'utf8');
  assert.match(panel, /\$5M/);
  assert.match(panel, /\$1\.5M/);
  assert.match(panel, /size of its own|own size/i);
});

test('B106 hover and note tell «still loading» from «not available»', () => {
  const loading = notJudgedReasonText('fine-loading');
  const missing = notJudgedReasonText('fine-missing');
  assert.notEqual(loading, missing);
  assert.match(loading, /loading/i);
  assert.match(missing, /no fine rows/i);
  const noteLoading = signalsNotJudgedNote({ key: 'k', ordersCut: false, ordersUncovered: false, notJudged: true, reasons: ['fine-loading'], at: 0 });
  const noteMissing = signalsNotJudgedNote({ key: 'k', ordersCut: false, ordersUncovered: false, notJudged: true, reasons: ['fine-missing'], at: 0 });
  assert.ok(noteLoading && /loading/i.test(noteLoading));
  assert.ok(noteMissing && /no fine rows/i.test(noteMissing));
  assert.notEqual(noteLoading, noteMissing);
});

test('B107 the exhaustion rule says exactly three bands, not «3 or more», in panel and guide and all packs', () => {
  for (const file of ['src/app/footprint/signal-panel.ts', 'src/app/footprint/signal-alert-panel.ts', 'src/rtb/guide/sections.ts']) {
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(!/3 or more equal|three or more equal|3 or more equal|three or more equal price bands/i.test(src), `${file} still says 3 or more`);
  }
  const panel = fs.readFileSync('src/app/footprint/signal-panel.ts', 'utf8');
  assert.match(panel, /3 equal price bands|three equal price bands/i);
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  assert.match(guide, /three equal price bands/i);
  for (const code of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, unknown>;
    assert.ok(!Object.keys(pack).some(k => /3 or more equal price bands/i.test(k)), `${code} still has old 3-or-more key`);
    const guidePack = JSON.parse(fs.readFileSync(`src/rtb/guide/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.ok(!Object.keys(guidePack).some(k => /three or more equal price bands/i.test(k)), `${code} still has old guide 3-or-more key`);
  }
});

test('B108 #rtbFootprintTick and its state left sound/alerts.ts; Karl\'s lines are back and one marked call hands every tick over', () => {
  const src = fs.readFileSync('src/app/sound/alerts.ts', 'utf8');
  assert.ok(!src.includes('#rtbFootprintTick'), 'no private tick handler in sound/alerts.ts');
  assert.ok(!src.includes('#lastTick'), 'no tick state in sound/alerts.ts');
  assert.ok(!src.includes('FOOTPRINT_SLEEP_GAP_MS'), 'no footprint sleep constant in sound/alerts.ts');
  assert.match(src, /lateHours\(\): void \{ this\.#depthKey = ''; this\.#depthGen\+\+; \}/, 'Karl\'s lateHours line restored');
  assert.match(src, /footprintAlertsTick\(this, now\); \/\/ RTB/, 'one marked call into our module');
});

test('B108 the unusual alert says «1 marcada» in Spanish (tn plural forms), not «1 marcadas»', async () => {
  const S = T0 + TF5 + SETTLE;
  const realNow = Date.now; Date.now = () => S + 1_000;
  try {
    const state = makeState('5m', { unusual: true });
    const map = new Map<number, Bar>();
    for (let k = 1; k <= 30; k++) map.set(T0 - k * TF5, bar(T0 - k * TF5, [row(48_000, 10, 0), row(48_002, 10, 0)]));
    map.set(T0, bar(T0, [row(48_000, 1000, 0), row(48_002, 10, 0)]));
    const load: FootprintLoad = async (_inst, tf, from, to, rowStep) => {
      const tfMs = TIMEFRAMES[tf] ?? TF5, out: FootprintResponse['bars'] = [];
      for (const [tt, b] of map) if (tt >= from && tt < to) out.push({ ...b, rows: b.rows.map(r => [...r] as Row) });
      return { step: rowStep, fine: 0.25, bars: out, from };
    };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({ state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => [MARKET], load, rowStep: () => 10, sourceNow: () => S + 1_000, fire: a => fired.push(a) });
    const es = JSON.parse(fs.readFileSync('src/rtb/i18n/es.json', 'utf8')) as Pack;
    setLanguage('es', es);
    try { engine.tick(S + 1_000); await flush(); engine.tick(S + 1_000); await flush(); } finally { setLanguage('en'); }
    assert.equal(fired.length, 1);
    assert.match(fired[0]!.text, /1 marcada\b/);
    assert.doesNotMatch(fired[0]!.text, /1 marcadas\b/);
  } finally { Date.now = realNow; }
});

test('B108 panel and guide say what is true of a throttled tab (still alerts) and a sleeping one (misses old candles)', () => {
  const panel = fs.readFileSync('src/app/footprint/signal-alert-panel.ts', 'utf8');
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  assert.ok(/once a minute|about once a minute/i.test(panel + guide), 'throttled tab named');
  assert.ok(/still alerts|still alert|does alert/i.test(panel + guide), 'says throttled tab still alerts');
  assert.ok(!/hidden or asleep may miss the candle it was for|hidden or sleeping tab may miss a candle as other candle-close alerts do/i.test(panel + guide), 'no blanket hidden-tab misses statement');
});

// ---- the sound/alerts hook still hands every tick over (replay included), with errors contained -------------------------

test('sound/alerts hook hands the footprint tick every tick (replay too) through our safe call, and errors do not silence other alerts', () => {
  class FakePlayer { played = 0; play(): boolean { this.played++; return true; } unlock(): Promise<void> { return Promise.resolve(); } }
  const state = makeState('5m', { orders: true });
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, flow: undefined } } });
  const alerts = new Alerts({ state }, new FlowBook(), new FakePlayer() as never, () => T0);
  let ticks = 0;
  alerts.footprint = { tick: (now: number) => { ticks++; if (now === T0 + 2_000) throw new Error('footprint failed'); } };
  const err = console.error; console.error = () => {};
  try { alerts.tick(T0); startReplay(T0); alerts.tick(T0 + 1_000); stopReplay(); } finally { console.error = err; }
  assert.equal(ticks, 2, 'called on every tick, replay included');
  const err2 = console.error; let logged = 0; console.error = () => { logged++; };
  try { alerts.tick(T0 + 2_000); } finally { console.error = err2; }
  assert.equal(logged, 1, 'error caught and logged in our module');
});

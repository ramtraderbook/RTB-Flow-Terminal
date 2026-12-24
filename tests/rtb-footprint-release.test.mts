// RTB: release verification (round after 765c1d9c): alert arming on return, print coverage evidence and windows,
// flat-baseline sigma, and coverage sampling only while large orders are on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, type FootprintLoad } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { SignalsView } from '../src/app/footprint/signal-view.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import { SignalHost } from '../src/app/footprint/signal-host.ts';
import { publishSignalRowStep, signalRowStep } from '../src/app/footprint/signal-row-step.ts';
import { FootprintAlerts, type FootprintAlertOut, type FootprintAlertPrints } from '../src/app/footprint/signals/alerts.ts';
import { unusualOf } from '../src/app/footprint/signals/unusual.ts';
import { DEFAULT_PANEL_SOUNDS, readSounds } from '../src/app/sound/rules.ts';
import { Alerts } from '../src/app/sound/alerts.ts';
import { FlowBook } from '../src/app/flow-book.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import { initialState, Store, type AppState } from '../src/app/store.ts';
import { TIMEFRAMES, Hub } from '../src/app/hub.ts';
import type { Print } from '../src/app/prints.ts';
import { PRINTS_PER_ANSWER } from '../src/shared/prints.ts';
import { scaledUsd } from '../src/app/coin.ts';

const M = 60_000, TF5 = 5 * M, SETTLE = 2 * M;
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const row = (low: number, buy: number, sell: number): Row => [low, buy, sell];
const bar = (t: number, rows: Row[], minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });
const flush = async (n = 8): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const dataOf = (step: number, bars: Bar[]): FootprintData => { const d = new FootprintData(); d.step = step; d.fine = 0.25; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b])); return d; };
const turn = (): Promise<void> => new Promise(r => setImmediate(r));

// ---- 1. Alerts arm on return: only a candle that settles while the alerts are active and watched alerts -----------------------

function exhaustionRows(): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < 21; i++) {
    const u = (20 - i) / 20;
    const buy = u < 0.03 ? 1 : u < 0.08 ? 5 : u < 0.13 ? 20 : 1;
    out.push(row(100 + i * 2, buy, i === 0 ? 10 : 0));
  }
  return out;
}
const baselines = (t: number): Array<[number, Bar]> => Array.from({ length: 30 }, (_, i) => t - (i + 1) * TF5).map(s => [s, bar(s, [row(100, 10, 0), row(102, 20, 0)])]);

function alertWorld() {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = '5m'; state.marketId = 'binance:BTCUSDT:perp';
  state.markets = [{ instrumentId: 'binance:BTCUSDT:perp', venue: 'binance', marketType: 'perpetual' }];
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000 };
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, exhaustion: true } } });
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const asked: number[] = [], fired: FootprintAlertOut[] = [];
  let coin = 'BTC', canRun = true;
  const load: FootprintLoad = async (_inst, tf, from, to, rowStep, _cuts, budget): Promise<FootprintResponse> => {
    if (budget === 0) return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: [] };
    asked.push(from);
    const tfMs = TIMEFRAMES[tf] ?? TF5;
    const bars: FootprintResponse['bars'] = [];
    for (let t = Math.floor(from / tfMs) * tfMs; t < to; t += tfMs) { const b = map.get(t); if (b) bars.push({ ...b, rows: b.rows.map(r => [...r] as Row) }); }
    return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars, from };
  };
  const engine = new FootprintAlerts({
    state: () => state, startedAt: T0 - 10 * M, coin: () => coin, markets: s => s.markets.map(m => m.instrumentId ?? ''), load,
    rowStep: () => 2, canRun: () => canRun, fire: a => fired.push(a),
  });
  const tick = async (now: number): Promise<void> => { engine.tick(now); await flush(); engine.tick(now); await flush(); };
  return { state, engine, map, asked, fired, tick, setCoin: (c: string) => { coin = c; }, setCanRun: (v: boolean) => { canRun = v; } };
}

const S = T0 + TF5 + SETTLE;
type Scenario = 'replay' | 'timeframe' | 'coin' | 'markets' | 'cannot run' | 'switch off' | 'sleep';
async function leaveAndReturn(scenario: Scenario, when: 'before' | 'at' | 'after') {
  const w = alertWorld();
  const D = T0 + TF5 + 10_000; // after the close, before the settlement (S - 110 s)
  await w.tick(T0 + TF5 - 10_000); // running before leaving
  const leave = async (): Promise<void> => {
    if (scenario === 'replay') startReplay(T0);
    else if (scenario === 'timeframe') w.state.timeframe = '15m';
    else if (scenario === 'coin') w.setCoin('ETH');
    else if (scenario === 'markets') w.state.markets = [{ instrumentId: 'bybit:BTCUSDT', venue: 'bybit', marketType: 'perpetual' }];
    else if (scenario === 'cannot run') w.setCanRun(false);
    else if (scenario === 'switch off') w.state.sounds.panels.footprint.exhaustion = false;
    else (w.engine as unknown as { sleep?: () => void }).sleep?.();
    if (scenario !== 'sleep') await w.tick(D);
  };
  const back = async (): Promise<void> => {
    if (scenario === 'replay') stopReplay();
    else if (scenario === 'timeframe') w.state.timeframe = '5m';
    else if (scenario === 'coin') w.setCoin('BTC');
    else if (scenario === 'markets') w.state.markets = [{ instrumentId: 'binance:BTCUSDT:perp', venue: 'binance', marketType: 'perpetual' }];
    else if (scenario === 'cannot run') w.setCanRun(true);
    else if (scenario === 'switch off') w.state.sounds.panels.footprint.exhaustion = true;
  };
  const R = when === 'before' ? S - 10_000 : when === 'at' ? S : S + 1_000;
  try {
    await leave();
    if (scenario !== 'sleep') await w.tick(D + 1_000); // away across the time (replay skips it, others see the context off; sleep takes no ticks)
    await back();
    await w.tick(R);
    if (when === 'before') { assert.equal(w.fired.length, 0, 'not settled yet'); await w.tick(S + 1_000); }
    if (when === 'after') await w.tick(S + 2_000);
  } finally { if (scenario === 'replay') stopReplay(); }
  return w.fired.length;
}

for (const scenario of ['replay', 'timeframe', 'coin', 'markets', 'cannot run', 'switch off', 'sleep'] as const) {
  test(`1 alert arming after ${scenario}: return before, at and after the settlement`, async () => {
    assert.equal(await leaveAndReturn(scenario, 'before'), 1, 'returning before settlement: it settles while watched');
    assert.equal(await leaveAndReturn(scenario, 'at'), 1, 'returning at settlement: it settles while watched');
    assert.equal(await leaveAndReturn(scenario, 'after'), 0, 'returning after settlement: it settled while not watched');
  });
}

test('1 a normal candle still alerts exactly once', async () => {
  const w = alertWorld();
  await w.tick(T0 + TF5 - 1_000);
  assert.equal(w.fired.length, 0);
  await w.tick(S - 1_000);
  assert.equal(w.fired.length, 0);
  await w.tick(S + 1_000);
  assert.equal(w.fired.length, 1);
  await w.tick(S + 2_000);
  assert.equal(w.fired.length, 1);
});

test('1 Alerts.tick still tells the footprint alerts during replay and after a gap, so they disarm', () => {
  class FakePlayer { play(): boolean { return true; } unlock(): Promise<void> { return Promise.resolve(); } }
  const state = initialState();
  const alerts = new Alerts({ state }, new FlowBook(), new FakePlayer() as never, () => T0);
  let ticks = 0, sleeps = 0;
  alerts.footprint = { tick: () => { ticks++; }, sleep: () => { sleeps++; } } as never;
  alerts.tick(T0);
  assert.equal(ticks, 1, 'running tick is handed over');
  startReplay(T0);
  try { alerts.tick(T0 + 1_000); } finally { stopReplay(); }
  assert.equal(ticks, 2, 'footprint tick still called during replay');
  alerts.tick(T0 + 60_000);
  assert.ok(sleeps >= 1, 'a long gap between ticks is a sleep');
});

// ---- 2. An empty prints answer that widens coverage refreshes the hover ----------------------------------------------------------

class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; postMessage(): void {} }
interface Asked { from: number; to: number; min: number | undefined; settle: (rows: Print[]) => void }
function fakeHub() {
  const asked: Asked[] = [];
  const source = { prints: (from: number, to: number, min?: number) => new Promise<Print[]>(resolve => { asked.push({ from, to, min, settle: resolve }); }) };
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const store = new Store(initialState());
  store.state.mark.price = 48_000;
  const hub = new Hub(store, source as never);
  return { hub, store, asked };
}
const oneMinute = (t: number): Bar => bar(t, [row(100, 10, 0)], 1);

test('2 an empty answer that widens coverage inside a partly covered view refreshes the hover', async () => {
  const realNow = Date.now; Date.now = () => T0;
  try {
    const { hub, store, asked } = fakeHub();
    const A = T0 - 12 * M, B = T0 - 10 * M, C = T0 - 8 * M;
    hub.ensurePrints({ t0: B, t1: B + M, p0: 0, p1: 1 } as never, 25_000);
    assert.equal(asked.length, 1);
    asked[0]!.settle([]); await turn();
    store.state.footprint = { ...store.state.footprint, signalOrders: true, signalExhaustion: false, signalUnusual: false, signalPocPath: false, signalMinOrderUsd: 25_000 };
    const host = new SignalHost();
    const data = dataOf(10, [oneMinute(A), oneMinute(B), oneMinute(C)]);
    const ask = { data, state: store.state, view: { t0: A, t1: C + M, p0: 0, p1: 1 }, tfMs: M, now: T0, sourceNow: T0, replaying: false, markets: ['binance:BTCUSDT:perp'], prints: hub as never };
    const before = host.frameFor(ask)!;
    assert.ok(before.coverage.get(A)?.uncovered || before.coverage.get(A)?.notLoaded, 'A is not covered yet');
    assert.ok(before.coverage.get(B) && !before.coverage.get(B)!.uncovered && !before.coverage.get(B)!.notLoaded, 'B is covered');
    // A wider (still empty) answer covers A; the view remains partly covered (C outside) and the book, revision and floors do not change.
    const revision = hub.printsRevision, version = hub.prints.version;
    hub.ensurePrints({ t0: A, t1: B + M, p0: 0, p1: 1 } as never, 25_000);
    assert.equal(asked.length, 2, 'wider window is asked');
    asked[1]!.settle([]); await turn();
    assert.equal(hub.printsRevision, revision); assert.equal(hub.prints.version, version);
    const after = host.frameFor(ask)!;
    assert.deepEqual(after.coverage.get(A), { cut: false, uncovered: false, notLoaded: false }, 'A is now covered');
    const lines = signalRowLines(after, A, 10, 100, store.state.footprint);
    assert.ok(!lines.some(l => l.label === 'Large orders in their cell' && /Not loaded|does not reach|cut at/i.test(l.text ?? '')), `no stale note on A: ${JSON.stringify(lines)}`);
  } finally { Date.now = realNow; }
});

// ---- 3. Coverage states carry their own evidence through the real Hub ------------------------------------------------------------

function frameFor(hub: Hub, footprint: Partial<FootprintSettings>, t: number, tfMs: number, now: number) {
  const state = initialState();
  state.mark.price = 48_000;
  state.footprint = { ...state.footprint, signalOrders: true, signalExhaustion: false, signalUnusual: false, signalPocPath: false, ...footprint };
  const d = dataOf(10, [bar(t, [row(100, 10, 0)], tfMs / M)]);
  return new SignalsView().frame({
    data: d, settings: state.footprint, view: { t0: t, t1: t + tfMs }, tfMs, now, sourceNow: now,
    markets: ['binance:BTCUSDT:perp'], prints: hub as never,
  });
}
const coverageNotes = (frame: ReturnType<typeof frameFor>, t: number, tfMs: number, fp: FootprintSettings) =>
  signalRowLines(frame, t, 10, 100, fp).filter(l => l.label === 'Large orders in their cell' && /^(Not |.*does not reach|.*cut at)/i.test(l.text ?? ''));

test('3 a higher requested floor is not a cap: coverage does not reach this candle or size', async () => {
  const realNow = Date.now; Date.now = () => T0;
  try {
    const { hub, asked } = fakeHub();
    const t = T0 - 10 * M, now = t + TF5 + SETTLE + 1_000;
    Date.now = () => now;
    const p5: Print[] = [{ t: t + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 101, usd: 6_000_000 }, { t: t + 2_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 102, usd: 8_000_000 }];
    hub.ensurePrints({ t0: t, t1: t + TF5, p0: 0, p1: 1 } as never, 5_000_000);
    asked[0]!.settle(p5); await turn();
    const fp = settings({ signalOrders: true, signalMinOrderUsd: 1_500_000 });
    const frame = frameFor(hub, fp, t, TF5, now);
    const notes = coverageNotes(frame, t, TF5, fp);
    assert.equal(notes.length, 1, `one note: ${JSON.stringify(notes)}`);
    assert.match(notes[0]!.text ?? '', /does not reach this candle or the chosen order size/i);
    assert.doesNotMatch(notes[0]!.text ?? '', /cut at 5,000/i);
    assert.equal(frame.ordersCut, false); assert.equal(frame.ordersUncovered, true);
  } finally { Date.now = realNow; }
});

test('3 a cut answer is a confirmed cap, and a covered answer carries no note', async () => {
  const realNow = Date.now; Date.now = () => T0;
  try {
    const { hub, asked } = fakeHub();
    const t = T0 - 10 * M, now = t + TF5 + SETTLE + 1_000;
    Date.now = () => now;
    const p25: Print[] = Array.from({ length: PRINTS_PER_ANSWER }, (_, i) => ({ t: t + 1_000 + i, id: 'binance:BTCUSDT:perp', side: 'buy' as const, price: 101, usd: 3_000_000 + i }));
    hub.ensurePrints({ t0: t, t1: t + TF5, p0: 0, p1: 1 } as never, 25_000);
    asked[0]!.settle(p25); await turn();
    const fp = settings({ signalOrders: true, signalMinOrderUsd: 1_500_000 });
    const cut = frameFor(hub, fp, t, TF5, now);
    const notes = coverageNotes(cut, t, TF5, fp);
    assert.equal(notes.length, 1, `one note: ${JSON.stringify(notes)}`);
    assert.match(notes[0]!.text ?? '', /cut at 5,000 orders/i);
    assert.equal(cut.ordersCut, true); assert.equal(cut.ordersUncovered, false);
    // Covered: a small answer from the requested size.
    const { hub: hub2, asked: asked2 } = fakeHub();
    Date.now = () => now;
    hub2.ensurePrints({ t0: t, t1: t + TF5, p0: 0, p1: 1 } as never, 25_000);
    asked2[0]!.settle([{ t: t + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 101, usd: 2_000_000 }]); await turn();
    const fp25 = settings({ signalOrders: true, signalMinOrderUsd: 25_000 });
    const ok = frameFor(hub2, fp25, t, TF5, now);
    assert.equal(coverageNotes(ok, t, TF5, fp25).length, 0);
    assert.deepEqual(ok.coverage.get(t), { cut: false, uncovered: false, notLoaded: false });
  } finally { Date.now = realNow; }
});

// ---- 4. Map window and alert window do not evict each other: bounded requests ---------------------------------------------------

test('4 map and alert print windows are asked once each, never evicting each other', async () => {
  const realNow = Date.now;
  try {
    const { hub, store, asked } = fakeHub();
    const state = store.state;
    const tickNow = T0 + 7 * M + 1_000; // T0 candle settled one second ago
    Date.now = () => tickNow;
    state.timeframe = '5m'; state.marketId = 'binance:BTCUSDT:perp';
    state.markets = [{ instrumentId: 'binance:BTCUSDT:perp', venue: 'binance', marketType: 'perpetual' }];
    state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000 };
    state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, orders: true } } });
    const mapView = { t0: T0 - 60 * M, t1: T0 - 10 * M, p0: 0, p1: 1 };
    hub.ensurePrints(mapView as never, 1_500_000);
    assert.equal(asked.length, 1);
    asked[0]!.settle([]); await turn();
    const bars = new Map<number, Bar>([[T0, bar(T0, [row(100, 10, 0)])]]);
    const load: FootprintLoad = async (_inst, _tf, from, to, rowStep, _cuts, budget) => {
      if (budget === 0) return { step: rowStep > 0 ? rowStep : 10, fine: 0.25, bars: [] };
      const out: FootprintResponse['bars'] = [];
      for (const b of bars.values()) if (b.t >= from && b.t < to) out.push({ ...b, rows: b.rows.map(r => [...r] as Row) });
      return { step: rowStep > 0 ? rowStep : 10, fine: 0.25, bars: out, from };
    };
    const prints: FootprintAlertPrints = {
      book: () => hub.prints, revision: () => hub.printsRevision,
      printsFrom: (a, b) => hub.printsFrom(a, b), printsWithin: (a, b) => hub.printsWithin(a, b),
    };
    const fired: FootprintAlertOut[] = [];
    const engine = new FootprintAlerts({
      state: () => state, startedAt: T0 - M, coin: () => 'BTC', markets: s => s.markets.map(m => m.instrumentId ?? ''), load,
      rowStep: () => 10, prints, ensurePrints: (v, m) => hub.ensurePrints(v, m), sourceNow: () => hub.sourceNow(), fire: a => fired.push(a),
    });
    engine.tick(tickNow); await flush();
    assert.equal(asked.length, 2, 'the alert asked its own candle window');
    asked[1]!.settle([]); await turn();
    for (let i = 0; i < 6; i++) {
      hub.ensurePrints(mapView as never, 1_500_000);
      engine.tick(tickNow + i * 1_000); await flush();
    }
    assert.equal(asked.length, 2, `one request per window over six looks: ${asked.length}`);
    assert.equal(hub.printsFrom(T0 - 60 * M, T0 - 10 * M), 1_500_000, 'the map window is still held');
    assert.equal(hub.printsFrom(T0, T0 + TF5), 1_500_000, 'the alert window is held too');
  } finally { Date.now = realNow; }
});

// ---- 5. A flat baseline has no sigma: never print «0σ» ---------------------------------------------------------------------------

test('5 a flat baseline omits sigma in the hover and in the alert', async () => {
  const usual = [row(100, 10, 0), row(102, 10, 0)];
  const bars = new Map<number, Bar>();
  for (let k = 1; k <= 30; k++) { const t = T0 - k * TF5; bars.set(t, bar(t, usual)); }
  bars.set(T0, bar(T0, [row(100, 1000, 0), row(102, 10, 0)]));
  const ctx = { step: 1, tfMs: TF5, now: S + 1_000, sourceNow: S + 1_000 };
  const res = unusualOf(bars.get(T0)!, [...bars.values()], ctx, {});
  assert.equal(res?.cells[0]?.sigma, 0, 'flat baseline has zero sigma');
  const fp = settings({ signalUnusual: true });
  const frame = new SignalsView().frame({ data: dataOf(1, [...bars.values()]), settings: fp, view: { t0: T0, t1: T0 + TF5 }, tfMs: TF5, now: S + 1_000, sourceNow: S + 1_000, markets: [], prints: null })!;
  const hover = signalRowLines(frame, T0, 1, 100, fp).find(l => l.label === 'Unusual cells')?.text ?? '';
  assert.ok(hover.length > 0, 'hover has the unusual line');
  assert.doesNotMatch(hover, /σ/, `no sigma on a flat baseline: ${hover}`);
  const asked: number[] = [], fired: FootprintAlertOut[] = [];
  const st = initialState();
  st.mark.price = 48_000; st.timeframe = '5m';
  st.footprint = { ...st.footprint, signalMinOrderUsd: 1_500_000 };
  st.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, unusual: true } } });
  const engine = new FootprintAlerts({
    state: () => st,
    startedAt: T0, coin: () => 'BTC', markets: () => ['binance:BTCUSDT:perp'], rowStep: () => 1,
    load: async (_i, _t, from, to, rowStep) => { asked.push(from); const out: FootprintResponse['bars'] = []; for (const [t, b] of bars) if (t >= from && t < to) out.push({ ...b, rows: b.rows.map(r => [...r] as Row) }); return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: out, from }; },
    fire: a => fired.push(a),
  });
  engine.tick(S + 1_000); await flush(); engine.tick(S + 1_000); await flush();
  assert.equal(fired.length, 1, `unusual alert fires: ${JSON.stringify(fired.map(a => a.text))}`);
  assert.doesNotMatch(fired[0]!.text, /σ/, `no sigma in the alert: ${fired[0]!.text}`);
  assert.match(fired[0]!.text, /threshold/);
});

// ---- 6. Coverage sampling only while large orders are on; the row step is one marked call into our module --------------------------

test('6 prints coverage is sampled only while large orders are on', () => {
  let fromReads = 0, withinReads = 0;
  const src = {
    prints: { items: [] as never[], version: 1 }, printsRevision: 1,
    printsFrom: () => { fromReads++; return 25_000; }, printsWithin: () => { withinReads++; return 25_000; },
  };
  const host = new SignalHost();
  const state = initialState();
  state.mark.price = 48_000;
  state.footprint = { ...state.footprint, signalExhaustion: true, signalOrders: false, signalUnusual: false, signalPocPath: false };
  const data = dataOf(10, [bar(T0, [row(100, 10, 0)])]);
  const ask = { data, state, view: { t0: T0, t1: T0 + TF5, p0: 0, p1: 1 }, tfMs: TF5, now: S, sourceNow: S, replaying: false, markets: ['binance:BTCUSDT:perp'], prints: src as never };
  for (let i = 0; i < 10; i++) host.frameFor({ ...ask, now: S + i * 16, sourceNow: S + i * 16 });
  assert.deepEqual([fromReads, withinReads], [0, 0], 'only exhaustion on: coverage is never sampled');
  state.footprint = { ...state.footprint, signalOrders: true, signalMinOrderUsd: 25_000 };
  host.frameFor(ask);
  assert.ok(fromReads + withinReads > 0, 'with large orders on coverage is sampled');
});

test('6 the map publishes the row step through one marked call; heat-pane keeps no row-step method of its own', () => {
  const source = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(source, /publishSignalRowStep\(this\)/, 'one marked call into our module');
  assert.doesNotMatch(source, /chartRowStep|#signalRowStep/, 'no row-step calculation in heat-pane');
  const data = new FootprintData(); data.fine = 0.25; data.step = 0;
  const yOf = (_p: number, ph: number) => ph / 2;
  const view = { t0: T0 - 3_600_000, t1: T0, p0: 47_000, p1: 49_000, yOf };
  const pane = { view, plotW: 800, plotH: 600, footprintData: data, footprintMarkets: () => ['binance:BTCUSDT:perp'], candlesDrawn: () => [] };
  publishSignalRowStep(pane as never);
  const state: AppState = { ...initialState(), mark: { price: 48_000, asOf: 0 }, timeframe: '5m' };
  state.show.footprint = false;
  assert.ok(signalRowStep(state) > 0, 'hidden footprint: the rows it would draw at this zoom');
  publishSignalRowStep({ ...pane, footprintData: { holds: () => true, step: 40, fine: 0.25 } } as never); // held drawn rows for these markets and timeframe
  state.show.footprint = true;
  assert.equal(signalRowStep(state), 40, 'shown rows win when drawn');
});

// RTB: T23 (S19, S20): alerts with a map that never drew, the alert's own print request limit, singular/plural orders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import type { CandleRow, AppState } from '../src/app/store.ts';
import { initialState, Store } from '../src/app/store.ts';
import type { FootprintLoad } from '../src/app/panes/footprint.ts';
import { FootprintData, FOOTPRINT_SETTLE_MS } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { fallbackSignalRowStep, SIGNAL_PHONE_MAIN_ROW_H, SIGNAL_PHONE_TIME_ROW_H } from '../src/app/footprint/signal-row-step.ts';
import { fitCandles } from '../src/app/phone-map.ts';
import { footprintFineAt, type PriceGrouping } from '../src/app/footprint/grouping.ts';
import { publishSignalRowStep, readSignalScreen, likelyPlotHeight, signalRowStep } from '../src/app/footprint/signal-row-step.ts';
import { startDevice } from '../src/app/device.ts';
import { SignalsView } from '../src/app/footprint/signal-view.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { ensureOwnPrints, ownPrintsFor, rememberPrintsHub } from '../src/app/footprint/signals/print-windows.ts';
import { DEFAULT_PANEL_SOUNDS, readSounds } from '../src/app/sound/rules.ts';
import { Hub, TIMEFRAMES } from '../src/app/hub.ts';
import type { Print } from '../src/app/prints.ts';
import { setLanguage, t, tn, type Pack } from '../src/app/i18n.ts';
import { price as fmtPrice } from '../src/app/format.ts';

const M = 60_000, TF5 = 5 * M, SETTLE = 2 * M;
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const S = T0 + TF5 + SETTLE;
const flush = async (n = 8): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const bar = (t: number, rows: Row[], minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });
const MARKETS = ['binance:BTCUSDT:perp'];
const MARKET = 'binance:BTCUSDT:perp';

class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; postMessage(): void {} }

function recentCandles(t = T0, count = 110): CandleRow[] {
  return Array.from({ length: count }, (_, i) => [t - (count - i) * TF5, 48_000, 48_010, 47_990, 48_000, 1] as CandleRow);
}
function baselines(t = T0, rows: Row[] = [[48_000, 10, 0]]): Array<[number, Bar]> {
  const out: Array<[number, Bar]> = [];
  for (let k = 1; k <= 30; k++) out.push([t - k * TF5, bar(t - k * TF5, rows, 5)]);
  return out;
}
function stateFor(panel: Partial<{ exhaustion: boolean; unusual: boolean; orders: boolean; minOrderUsd: number }> = {}, grouping: PriceGrouping = 'auto'): AppState {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = '5m'; state.marketId = MARKET;
  state.markets = [{ instrumentId: MARKET, venue: 'binance', marketType: 'perpetual' }];
  state.candles = recentCandles();
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000, ...(grouping !== 'auto' ? { grouping } : {}) };
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, ...panel } } });
  return state;
}
function makeWorld(o: {
  state?: AppState;
  prints?: Print[];
  map?: Map<number, Bar>;
  onPrintRequest?: (from: number, to: number, min: number | undefined) => Promise<Print[]>;
} = {}) {
  const state = o.state ?? stateFor({ unusual: true, orders: true });
  const map = o.map ?? new Map<number, Bar>(baselines().concat([[T0, bar(T0, [[48_000, 1000, 0]])]]));
  const prints = o.prints ?? [{ t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 }];
  const asked: Array<{ from: number; to: number; rowStep: number; budget: number }> = [];
  const printRequests: Array<{ from: number; to: number; min: number | undefined }> = [];
  const load: FootprintLoad = async (_inst, tf, from, to, rowStep, _cuts, budget): Promise<FootprintResponse> => {
    asked.push({ from, to, rowStep, budget });
    const tfMs = TIMEFRAMES[tf] ?? TF5;
    if (budget === 0) return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: [] };
    const bars: FootprintResponse['bars'] = [];
    for (let t = Math.floor(from / tfMs) * tfMs; t < to; t += tfMs) { const b = map.get(t); if (b) bars.push({ ...b, rows: b.rows.map(r => [...r] as Row) }); }
    return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars, from };
  };
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const store = new Store(state);
  const source = {
    kind: 'server',
    prints: (from: number, to: number, min?: number) => {
      printRequests.push({ from, to, min });
      if (o.onPrintRequest) return o.onPrintRequest(from, to, min);
      return Promise.resolve(prints.filter(p => p.t >= from && p.t < to && p.usd >= (min ?? 0)));
    },
  };
  const hub = new Hub(store, source as never);
  const fired: FootprintAlertOut[] = [];
  let clock = T0;
  const engine = new FootprintAlerts({
    state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => MARKETS, load,
    prints: { book: () => hub.prints, revision: () => hub.printsRevision, printsFrom: (a, b) => hub.printsFrom(a, b), printsWithin: (a, b) => hub.printsWithin(a, b) },
    sourceNow: () => clock, fire: a => fired.push(a),
    ...({ hub } as Record<string, unknown>), // RTB: main hands the hub when the alerts are made
  });
  const tick = async (now: number): Promise<void> => { clock = now; engine.tick(now); await flush(); engine.tick(now); await flush(); };
  return { state, engine, hub, asked, printRequests, fired, tick };
}

// ---- 1. A map that never drew: the engine's own sound row step ------------------------------------------------

test('1 map never drawn: order and unusual alerts fire once each with a sound step of their own', async () => {
  const w = makeWorld();
  assert.equal(signalRowStep(w.state), 0, 'no row step was ever published by the map');
  await w.tick(S + 1_000);
  assert.equal(w.fired.filter(a => a.kind === 'orders').length, 1, 'the order alert fires once');
  assert.equal(w.fired.filter(a => a.kind === 'unusual').length, 1, 'the unusual alert fires once');
  const rowLoads = w.asked.filter(a => a.budget > 0 && a.rowStep > 0);
  assert.ok(rowLoads.length > 0, 'rows were asked at a real step');
  const step = rowLoads[0]!.rowStep;
  assert.ok(step > 0, 'a positive row step');
  const low = Math.floor(48_000 / step) * step;
  const order = w.fired.find(a => a.kind === 'orders')!;
  assert.match(order.text, /bought 1 order,/, 'singular order in the alert');
  assert.ok(order.text.includes(fmtPrice(low + step / 2, step)), `the alert price is the judged row's middle: ${order.text}`);
  const unusual = w.fired.find(a => a.kind === 'unusual')!;
  assert.ok(unusual.text.includes(fmtPrice(low + step / 2, step)), `the unusual price is the judged row's middle: ${unusual.text}`);
  await w.tick(S + 2_000);
  assert.equal(w.fired.length, 2, 'never twice for the same candle');
});

test('1 fixed grouping is respected when the map never drew', async () => {
  const state = stateFor({ unusual: true, orders: true }, 8);
  const w = makeWorld({ state });
  await w.tick(S + 1_000);
  const expected = footprintFineAt(48_000) * 8;
  const rowSteps = [...new Set(w.asked.filter(a => a.budget > 0 && a.rowStep > 0).map(a => a.rowStep))];
  assert.deepEqual(rowSteps, [expected], `fixed grouping uses the chosen multiple: ${JSON.stringify(rowSteps)} vs ${expected}`);
  assert.equal(w.fired.filter(a => a.kind === 'orders').length, 1);
  assert.equal(w.fired.filter(a => a.kind === 'unusual').length, 1);
});

// ---- 2. The alert's own print request has a time limit -------------------------------------------------------

function ownPrintsWorld() {
  const queue: Array<{ from: number; to: number; min: number | undefined; resolve: (rows: Print[]) => void; reject: (error: Error) => void }> = [];
  const source = {
    kind: 'server',
    prints: (from: number, to: number, min?: number) => new Promise<Print[]>((resolve, reject) => { queue.push({ from, to, min, resolve, reject }); }),
  };
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const store = new Store(initialState()); store.state.mark.price = 48_000;
  const hub = new Hub(store, source as never);
  rememberPrintsHub(hub as never);
  return { hub, queue };
}

test('2 a print request that never settles does not stop later order alerts: after 60 s the next may ask, a late answer is dropped', async () => {
  const realNow = Date.now;
  let now = T0;
  Date.now = () => now;
  try {
    const { hub, queue } = ownPrintsWorld();
    const book = hub.prints;
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'waiting');
    assert.equal(queue.length, 1);
    now = T0 + 10_000;
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'waiting', 'still within the limit: only one request in flight');
    assert.equal(queue.length, 1);
    now = T0 + 60_001;
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'waiting', 'timed out: backs off before asking again');
    assert.equal(queue.length, 1);
    now = T0 + 67_000;
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'waiting', 'after the backoff the next request may go');
    assert.equal(queue.length, 2);
    const fresh: Print = { t: T0 + 2_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 };
    queue[0]!.resolve([{ ...fresh, t: T0 + 1_000 }]); // the timed-out answer comes late: dropped
    await flush();
    assert.equal(ownPrintsFor(book, T0, T0 + TF5, 25_000), undefined, 'the late answer is dropped');
    now += 1_000;
    queue[1]!.resolve([fresh]);
    await flush(12);
    assert.equal(ownPrintsFor(book, T0, T0 + TF5, 25_000)?.rows[0]?.t, fresh.t, 'the current answer is kept');
  } finally { Date.now = realNow; }
});

test('2 a refused request is asked again on the next tick', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const { hub, queue } = ownPrintsWorld();
    const book = hub.prints;
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'waiting');
    queue[0]!.reject(new Error('the source refused'));
    await flush();
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'waiting', 'a refusal frees the loader at once');
    assert.equal(queue.length, 2);
    queue[1]!.resolve([{ t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 }]);
    await flush(12);
    assert.equal(ensureOwnPrints(book, T0, T0 + TF5, 25_000), 'ready');
  } finally { Date.now = realNow; }
});

// ---- 4. Singular and plural of «orders» in the hover and the alerts, all eleven packs ------------------------

function overlay(code: string): Pack { return JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Pack; }
function ordersFrame(count: number, price = 48_000) {
  const prints = Array.from({ length: count }, (_, i) => ({ t: T0 + 1_000 + i * 100, id: MARKET, side: 'buy' as const, price, usd: 2_000_000 }));
  const data = new FootprintData(); data.step = 1; data.fine = 0.25; data.version = 1;
  data.bars = new Map([[T0, bar(T0, [[price, 10, 0]])]]);
  const source = { prints: { items: prints, version: 1 }, printsRevision: 1, printsFrom: () => 25_000, printsWithin: () => 25_000 };
  return new SignalsView().frame({ data, settings: settings({ signalOrders: true }), view: { t0: T0, t1: T0 + TF5 }, tfMs: TF5, now: T0 + TF5 + SETTLE, sourceNow: T0 + TF5 + SETTLE, markets: MARKETS, prints: source })!;
}
function hoverOrderText(count: number, price = 48_000): string {
  const frame = ordersFrame(count, price);
  const lines = signalRowLines(frame, T0, 1, price, settings({ signalOrders: true }));
  return lines.find(l => l.label === t('Large orders in their cell'))?.text ?? '';
}

test('4 hover and alert say one order, not one orders, and Russian/Ukrainian forms follow the count', async () => {
  try {
    setLanguage('en');
    assert.match(hoverOrderText(1, 48_000), /bought 1 order,/, 'English hover singular');
    assert.doesNotMatch(hoverOrderText(1, 48_000), /1 orders/);
    assert.match(hoverOrderText(2, 48_000), /bought 2 orders,/, 'English hover plural');
    // Alerts: singular in English.
    const w = makeWorld();
    await w.tick(S + 1_000);
    const order = w.fired.find(a => a.kind === 'orders')!;
    assert.match(order.text, /bought 1 order,/);
    assert.doesNotMatch(order.text, /1 orders/);
    // Spanish pack: singular and plural from the real overlay.
    setLanguage('es', overlay('es'));
    assert.match(hoverOrderText(1, 48_000), /compra 1 orden,/, 'Spanish singular');
    assert.match(hoverOrderText(2, 48_000), /compra 2 órdenes,/, 'Spanish plural');
    // Russian pack: one, few, many.
    setLanguage('ru', overlay('ru'));
    assert.match(hoverOrderText(1, 48_000), /куплено 1 ордер,/, 'Russian one');
    assert.match(hoverOrderText(2, 48_000), /куплено 2 ордера,/, 'Russian few');
    assert.match(hoverOrderText(5, 48_000), /куплено 5 ордеров,/, 'Russian many');
    // Ukrainian pack too.
    setLanguage('uk', overlay('uk'));
    assert.match(hoverOrderText(1, 48_000), /куплено 1 ордер,/, 'Ukrainian one');
    assert.match(hoverOrderText(2, 48_000), /куплено 2 ордери,/, 'Ukrainian few');
    assert.match(hoverOrderText(5, 48_000), /куплено 5 ордерів,/, 'Ukrainian many');
  } finally { setLanguage('en'); }
});

test('4 all eleven overlay packs carry the order count in the plural forms their language needs', () => {
  const codes = ['de', 'es', 'fr', 'it', 'pt', 'ru', 'uk', 'tr', 'zh', 'ja', 'ko'];
  for (const code of codes) {
    const pack = overlay(code);
    const needed = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    for (const key of ['bought {n} orders, {sum} total, largest {largest}', 'sold {n} orders, {sum} total, largest {largest}']) {
      const entry = pack[key];
      assert.ok(entry !== undefined, `${code}: ${key}`);
      if (needed.length > 1) {
        assert.equal(typeof entry, 'object', `${code}: ${key} uses plural forms`);
        for (const form of needed) assert.ok(typeof (entry as Record<string, unknown>)[form] === 'string', `${code}: ${key} lacks ${form}`);
      }
    }
  }
  try {
    setLanguage('es', overlay('es'));
    const bought = (overlay('es')['bought {n} orders, {sum} total, largest {largest}'] as Record<string, string>);
    assert.ok(bought.other && bought.many, 'Spanish has many too');
    assert.notEqual(tn(1, 'bought {n} order, {sum} total, largest {largest}', 'bought {n} orders, {sum} total, largest {largest}', { sum: '$1', largest: '$1' }), tn(2, 'bought {n} order, {sum} total, largest {largest}', 'bought {n} orders, {sum} total, largest {largest}', { sum: '$1', largest: '$1' }));
  } finally { setLanguage('en'); }
});

test('1 a covering tab counts the compact bar timeframe row in the map plot height', () => {
  const g = globalThis as Record<string, unknown>;
  const saved: Record<string, unknown> = { window: g.window, document: g.document, matchMedia: g.matchMedia, screen: g.screen, innerWidth: g.innerWidth, innerHeight: g.innerHeight };
  const stub = (width: number, height: number, coarse: boolean, tab: string, toolbarH: number, timeRowH: number): void => {
    g.innerWidth = width; g.innerHeight = height;
    g.window = { innerWidth: width, innerHeight: height, addEventListener: () => {}, removeEventListener: () => {} };
    g.screen = { orientation: { type: width > height ? 'landscape-primary' : 'portrait-primary', addEventListener: () => {} } };
    g.matchMedia = () => ({ matches: coarse, addEventListener: () => {}, removeEventListener: () => {} });
    const main = { dataset: { tab }, getAttribute: (name: string) => name === 'data-tab' ? tab : null };
    const el = (h: number) => ({ getBoundingClientRect: () => ({ height: h }) });
    g.document = {
      documentElement: { dataset: {} },
      querySelector: (sel: string) => sel === '.toolbar' ? el(toolbarH) : sel === '.tb-time' ? el(timeRowH) : sel === '.dock' ? el(52) : sel === 'main' ? main : null,
    };
    startDevice();
  };
  try {
    // Covering tab on a 390x844 phone: the compact bar measures 48 (its timeframe row is hidden by the covering tab).
    stub(390, 844, true, 'flow', 48, 0);
    const covering = readSignalScreen();
    assert.equal(covering.topBar, 92, 'compact bar 48 + its stylesheet timeframe row 44');
    assert.equal(likelyPlotHeight(covering), 678, 'the map plot at 390x844 is 678, not 722');
    // Map tab: the measured bar already holds the timeframe row.
    stub(390, 844, true, 'map', 92, 44);
    const map = readSignalScreen();
    assert.equal(map.topBar, 92);
    assert.equal(likelyPlotHeight(map), 678);
    // A narrower phone with its own height, and a phone landscape (one bar row, no extra row).
    stub(360, 640, true, 'book', 48, 0);
    assert.equal(likelyPlotHeight(readSignalScreen()), 474);
    stub(844, 390, true, 'flow', 48, 0);
    assert.equal(readSignalScreen().topBar, 48, 'landscape: hiding the timeframe controls does not remove a row');
  } finally {
    stub(1280, 720, false, 'map', 72, 0);
    for (const key of Object.keys(saved)) { if (saved[key] === undefined) delete g[key]; else g[key] = saved[key]; }
  }
});

test('1 the new phone bar rows and More tabs: measured bars, covering tabs and the fallback height', () => {
  const g = globalThis as Record<string, unknown>;
  const saved: Record<string, unknown> = { window: g.window, document: g.document, matchMedia: g.matchMedia, screen: g.screen, innerWidth: g.innerWidth, innerHeight: g.innerHeight };
  const stub = (width: number, height: number, coarse: boolean, tab: string, toolbarH: number, timeRowH: number): void => {
    g.innerWidth = width; g.innerHeight = height;
    g.window = { innerWidth: width, innerHeight: height, addEventListener: () => {}, removeEventListener: () => {} };
    g.screen = { orientation: { type: width > height ? 'landscape-primary' : 'portrait-primary', addEventListener: () => {} } };
    g.matchMedia = () => ({ matches: coarse, addEventListener: () => {}, removeEventListener: () => {} });
    const main = { dataset: { tab }, getAttribute: (name: string) => name === 'data-tab' ? tab : null };
    const el = (h: number) => ({ getBoundingClientRect: () => ({ height: h }) });
    g.document = {
      documentElement: { dataset: {} },
      querySelector: (sel: string) => sel === '.toolbar' ? el(toolbarH) : sel === '.tb-time' ? el(timeRowH) : sel === '.dock' ? el(52) : sel === 'main' ? main : null,
    };
    startDevice();
  };
  try {
    assert.equal(SIGNAL_PHONE_MAIN_ROW_H, 46);
    assert.equal(SIGNAL_PHONE_TIME_ROW_H, 44);
    // A covering tab (Book upright, Liq): measured bar is .tb-main alone (46), its hidden timeframe row counts 44.
    stub(390, 844, true, 'book', 46, 0);
    const book = readSignalScreen();
    assert.equal(book.topBar, 90, 'book hides the timeframe row; the map it stands for still has it');
    assert.equal(likelyPlotHeight(book), 680);
    stub(390, 844, true, 'liq', 46, 0);
    assert.equal(readSignalScreen().topBar, 90);
    // A More tab (open interest from the More tray) keeps the map and its measured bar has both rows already.
    stub(390, 844, true, 'oi', 90, 44);
    const more = readSignalScreen();
    assert.equal(more.topBar, 90, 'a More tab does not add a second timeframe row');
    assert.equal(likelyPlotHeight(more), 680);
    // No layout yet: the stylesheet minimums of the two new rows.
    stub(390, 844, true, 'map', 0, 0);
    assert.equal(readSignalScreen().topBar, 90, '46 + 44 when nothing is measured');
  } finally {
    stub(1280, 720, false, 'map', 72, 0);
    for (const key of Object.keys(saved)) { if (saved[key] === undefined) delete g[key]; else g[key] = saved[key]; }
  }
});

test('1 the phone fallback row step frames fewer, wider candles (fitCandles), not the desktop 110', () => {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = '5m';
  const tf = 300_000, t0 = T0 - 110 * tf;
  // Oldest candles make a huge price range; the newest 70 are tight around 48,000. A phone frames only the recent run (fitCandles),
  // so its price span is much smaller and its rows much finer than a desktop framed on all 110.
  state.candles = Array.from({ length: 110 }, (_, i) => {
    const old = i < 40;
    return [t0 + i * tf, old ? 1 : 47_995, old ? 2 : 48_005, old ? 1 : 47_995, old ? 2 : 48_000, 1] as CandleRow;
  });
  const phoneScreen = { width: 390, height: 844, layout: 'phone' as const, topBar: 90, bottomBar: 52 };
  const deskScreen = { width: 1400, height: 900, layout: 'desktop' as const, topBar: 72, bottomBar: 24 };
  const phonePlotW = 390 - 18 - 16;
  assert.equal(fitCandles(phonePlotW, true) < 110, true);
  const phone = fallbackSignalRowStep(state, 'BTC', phoneScreen);
  const desk = fallbackSignalRowStep(state, 'BTC', deskScreen);
  assert.ok(phone > 0 && desk > 0);
  assert.ok(phone < desk, `phone rows use the recent candles only and are finer than desktop's: ${phone} vs ${desk}`);
});

test('3 alerts keep judging while Macro shows: fallback row step, no candle doubled or lost across Macro enter/leave or opening straight in it', async () => {
  const g = globalThis as Record<string, unknown>;
  const saved = g.document;
  try {
    g.document = { documentElement: { dataset: { view: 'macro' } }, querySelector: () => null };
    const w = makeWorld();
    await w.tick(S + 1_000);
    assert.equal(w.fired.length, 2, 'candles alert while the page opens in Macro');
    assert.equal(w.fired.filter(a => a.kind === 'orders').length, 1);
    assert.equal(w.fired.filter(a => a.kind === 'unusual').length, 1);
    // Enter/leave Macro between ticks: the same candle is never judged twice and no handled candle is lost.
    (g.document as { documentElement: { dataset: { view: string } } }).documentElement.dataset.view = 'live';
    await w.tick(S + 2_000);
    assert.equal(w.fired.length, 2, 'leaving Macro neither doubles nor loses the candle');
    (g.document as { documentElement: { dataset: { view: string } } }).documentElement.dataset.view = 'macro';
    await w.tick(S + 2_500);
    assert.equal(w.fired.length, 2, 'entering Macro again does not double it');
    const steps = [...new Set(w.asked.filter(a => a.budget > 0 && a.rowStep > 0).map(a => a.rowStep))];
    assert.ok(steps.length >= 1 && steps[0]! > 0, 'the fallback row step is a real step while no map drew in Macro');
  } finally { if (saved === undefined) delete g.document; else g.document = saved; }
});

// The map drawn later test publishes the module step provider: keep it last in this file (fallback cases run with none).
test('1 the engine keeps one alert only when the map draws later and its step rules from then on', async () => {
  const w = makeWorld();
  await w.tick(S + 1_000);
  assert.equal(w.fired.length, 2);
  const data = new FootprintData(); data.fine = 0.25; data.step = 40;
  const view = { t0: T0 - 3_600_000, t1: T0, p0: 47_000, p1: 49_000, yOf: (p: number, ph: number) => ph * (49_000 - p) / 2_000 };
  w.state.show.footprint = true;
  publishSignalRowStep({ view, plotW: 800, plotH: 600, footprintData: { holds: () => true, step: 40, fine: 0.25 }, footprintMarkets: () => MARKETS, candlesDrawn: () => w.state.candles } as never);
  assert.equal(signalRowStep(w.state), 40, 'the drawn rows win once the map has drawn');
  const askedBefore = w.asked.length;
  await w.tick(S + 5_000);
  assert.equal(w.fired.length, 2, 'the map drawing later does not fire the candle again');
  assert.equal(w.asked.filter(a => a.budget > 0 && a.rowStep === 40).length, 0, 'the already handled candle is not re-judged at the new step');
  assert.ok(w.asked.length >= askedBefore);
});

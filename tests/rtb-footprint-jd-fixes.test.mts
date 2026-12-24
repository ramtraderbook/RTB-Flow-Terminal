import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, type FootprintLoad } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { SignalsView, rowSignalFacts, type SignalsFrame } from '../src/app/footprint/signal-view.ts';
import { placeSignalMarks } from '../src/app/footprint/signal-geometry.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import { exhaustionOfDetailed, type ExhaustionResult } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf, UNUSUAL_DEFAULTS, UNUSUAL_SPAN_FACTOR } from '../src/app/footprint/signals/unusual.ts';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { scaledUsd, unscaledUsd, chooseCoin, sizeScale } from '../src/app/coin.ts';
import { DEFAULT_PANEL_SOUNDS, readSounds } from '../src/app/sound/rules.ts';
import { initialState } from '../src/app/store.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import { price as fmtPrice } from '../src/app/format.ts';
import { volText } from '../src/app/panes/footprint.ts';
import * as alertPanel from '../src/app/footprint/signal-alert-panel.ts';
import * as hostMod from '../src/app/footprint/signal-host.ts';
import * as rules from '../src/app/sound/rules.ts';
import * as guide from '../src/rtb/guide/sections.ts';
import { binOf } from '../src/shared/footprint.ts';

const M = 60_000, TF5 = 5 * M, SETTLE = 2 * M;
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const row = (low: number, buy: number, sell: number): Row => [low, buy, sell];
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });
const flush = async (n = 6): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const bar = (t: number, rows: Row[], minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });
const dataOf = (step: number, bars: Bar[]): FootprintData => { const d = new FootprintData(); d.step = step; d.fine = 0.25; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b])); return d; };

// ---- JD-A-001: exhaustion hover reports measured equal-price bands with shares, never the row sequence ----------------

test('JD-A-001 exhaustion hover gives equal-price-band volumes and their share of the candle, with the fine price range', () => {
  const rows: Row[] = [];
  for (let i = 0; i < 21; i++) {
    const u = (20 - i) / 20;
    const buy = u < 0.03 ? 1 : u < 0.08 ? 5 : u < 0.13 ? 20 : 1;
    rows.push(row(100 + i, buy, 0));
  }
  const b = bar(T0, rows, 5);
  const ctx = { step: 1, tfMs: TF5, now: T0 + TF5 + SETTLE, sourceNow: T0 + TF5 + SETTLE };
  const { result, detail } = exhaustionOfDetailed(b, ctx, {});
  assert.ok(result.judged && result.high && detail.high, 'detector produces a high run with band figures');
  const fine = dataOf(1, [b]);
  const frame = new SignalsView().frame({ data: fine, settings: settings({ signalExhaustion: true }), view: { t0: T0 - M, t1: T0 + TF5 }, tfMs: TF5, now: ctx.now, sourceNow: ctx.sourceNow, markets: [], prints: null });
  assert.ok(frame?.active);
  const extreme = result.high.rows.reduce((a, r) => (r.low > a.low ? r : a), result.high.rows[0]!);
  const lines = signalRowLines(frame, T0, 1, extreme.low, settings({ signalExhaustion: true }));
  const line = lines.find(l => l.label === 'Exhaustion at the extremes');
  assert.ok(line, 'hover has the exhaustion line');
  const total = result.high.total!;
  const bands = detail.high.bands;
  const first = `$${volText(bands[0]!)} (${((bands[0]! / total) * 100).toFixed(1)}% of the candle)`;
  assert.ok(line.text?.includes(first), `hover gives the measured inside band and its share: ${line.text}`);
  assert.ok(line.text?.includes('% of the candle'), 'hover names each band share');
  const rowSeq = result.high.rows.map(r => `$${volText(r.aggressor)}`).join(' → ');
  const bandSeq = bands.map((v, i) => `$${volText(v)}`).join(' → ');
  assert.notEqual(rowSeq, bandSeq, 'this profile has straddling rows whose whole-row sequence differs from equal-band figures');
  assert.ok(!line.text?.includes(rowSeq), 'hover never shows the whole-row sequence');
  assert.ok(line.text?.includes(bandSeq.split(' → ')[1]!.split(' ')[0] ?? ''), 'hover shows band figures');
  const lows = result.high.rows.map(r => r.low);
  assert.ok(line.text?.includes(fmtPrice(Math.min(...lows), 1)) && line.text?.includes(fmtPrice(Math.max(...lows), 1)), 'fine price range kept');
  assert.ok(line.text?.includes('rows thinning') === false, 'never says rows thinning');
});

// ---- JD-A-002: both fine extremes in one drawn row keep both facts, draw both where room, keep high priority -------

test('JD-A-002 both exhaustion extremes in one drawn row stay in facts, hover and marks (high first if one fits)', () => {
  const highRun: ExhaustionResult['high'] = {
    rows: [{ low: 102, buy: 50, sell: 0, aggressor: 50 }, { low: 106, buy: 100, sell: 0, aggressor: 100 }],
    bands: [100, 50, 20], coins: [1, 0.5, 0.2], total: 1000,
  };
  const lowRun: ExhaustionResult['low'] = {
    rows: [{ low: 112, sell: 50, buy: 0, aggressor: 50 }, { low: 102, sell: 100, buy: 0, aggressor: 100 }],
    bands: [100, 50, 20], coins: [1, 0.5, 0.2], total: 1000,
  };
  const frame: SignalsFrame = {
    active: true, settingsKey: 's', ctx: { step: 10, tfMs: TF5, now: T0 + TF5 + SETTLE, sourceNow: T0 + TF5 + SETTLE },
    fineStep: 2, visibleTimes: [T0],
    exhaustion: new Map([[T0, { exact: true, judged: true, partsChecked: false, high: highRun, low: lowRun }]]),
    unusual: new Map(), orders: new Map(), coverage: new Map(), unjudged: new Map(), path: null,
    notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [],
  };
  const facts = rowSignalFacts(frame, T0, 10);
  const cell = facts.get(Math.round(100 / 10));
  assert.ok(cell, 'both extremes map into drawn row 100..110');
  assert.equal(cell.exhaustions?.length, 2);
  assert.deepEqual(cell.exhaustions?.map(e => e.side), ['buy', 'sell'], 'high then low');
  assert.deepEqual(cell.exhaustions?.map(e => e.bands), [[100, 50, 20], [100, 50, 20]]);
  const tall = placeSignalMarks(cell, { rowTop: 0, rowH: 40, colRight: 0 });
  assert.equal(tall.marks.filter(m => m.kind === 'exhaustion').length, 2, 'both marks drawn where room allows');
  const short = placeSignalMarks(cell, { rowTop: 0, rowH: 12, colRight: 0 });
  const kept = short.marks.filter(m => m.kind === 'exhaustion');
  assert.equal(kept.length, 1, 'only one fits on a short row');
  assert.equal((kept[0] as { input?: { side?: string } }).input?.side, 'buy', 'high has priority over low');
  const lines = signalRowLines(frame, T0, 10, 100, settings({ signalExhaustion: true }));
  const ex = lines.filter(l => l.label === 'Exhaustion at the extremes');
  assert.equal(ex.length, 2, 'both stay in the hover');
  assert.ok(ex.some(l => l.text?.includes('high')) && ex.some(l => l.text?.includes('low')), 'hover names both sides');
  assert.ok(ex.every(l => l.text?.includes('% of the candle')), 'both hover lines use measured band shares');
});

// ---- JD-A-003: marks and alerts judge unusual cells and large orders on the same drawn rows -----------------------------

const STEP = 10;
function regroup(rows: readonly Row[], step: number): Row[] {
  const out = new Map<number, Row>();
  for (const [low, buy, sell] of rows) { const at = Math.floor(low / step) * step, held = out.get(at); out.set(at, row(at, (held?.[1] ?? 0) + buy, (held?.[2] ?? 0) + sell)); }
  return [...out.values()].sort((a, b) => a[0] - b[0]);
}
function history(): Map<number, Bar> {
  const map = new Map<number, Bar>();
  for (let k = 1; k <= 30; k++) { const t = T0 - k * TF5; map.set(t, bar(t, [row(100, 10, 0), row(102, 10, 0), row(104, 10, 0)])); }
  return map;
}
const withCurrent = (rows: Row[]): Map<number, Bar> => history().set(T0, bar(T0, rows));

type Print = { t: number; id: string; side: 'buy' | 'sell'; price: number; usd: number };
interface RigOptions { unusual?: boolean; orders?: boolean; prints?: Print[]; sourceNow?: (now: number) => number; step?: number; timeframe?: string; startedAt?: number; covered?: number; whole?: number; floor?: number }
function alertRig(bars: Map<number, Bar>, o: RigOptions = {}) {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = o.timeframe ?? '5m';
  state.marketId = 'binance:BTCUSDT:perp';
  state.markets = [{ instrumentId: 'binance:BTCUSDT:perp', venue: 'binance', marketType: 'perpetual' }];
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000 };
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, unusual: o.unusual === true, orders: o.orders === true, minOrderUsd: 5_000_000 } } });
  const fired: FootprintAlertOut[] = [], asked: number[] = [], ownRequests: Array<{ from: number; to: number; min: number | undefined }> = [];
  const load: FootprintLoad = async (_inst, tf, from, to, rowStep, _cuts, budget): Promise<FootprintResponse> => {
    if (budget === 0) return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: [] };
    asked.push(from);
    const tfMs = TIMEFRAMES[tf] ?? TF5;
    const out: FootprintResponse['bars'] = [];
    for (let t = Math.floor(from / tfMs) * tfMs; t < to; t += tfMs) { const b = bars.get(t); if (b) out.push({ ...b, rows: regroup(b.rows, rowStep > 0 ? rowStep : 1) }); }
    return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: out, from };
  };
  const prints = o.prints ?? [];
  const book = { items: prints, version: 1, whole: o.whole ?? 0 };
  const hub = {
    prints: book,
    source: { prints: async (from: number, to: number, min?: number) => {
      ownRequests.push({ from, to, min });
      return prints.filter(p => p.t >= from && p.t < to && p.usd >= (min ?? 0));
    } },
    sourceNow: () => Date.now(),
  };
  let now = 0;
  const deps = {
    state: () => state, startedAt: o.startedAt ?? T0, coin: () => 'BTC', markets: () => ['binance:BTCUSDT:perp'], load,
    rowStep: () => o.step ?? STEP,
    prints: { book: () => book, revision: () => 1, printsFrom: () => o.covered ?? o.floor ?? 25_000, printsWithin: () => o.floor ?? 25_000 },
    hub: hub as never,
    ...(o.sourceNow ? { sourceNow: () => o.sourceNow!(now) } : {}),
    fire: (a: FootprintAlertOut) => fired.push(a),
  };
  const engine = new FootprintAlerts(deps);
  const tick = async (at: number): Promise<void> => { now = at; engine.tick(at); await flush(); engine.tick(at); await flush(); };
  return { state, engine, fired, asked, ownRequests, tick };
}

const SETTLED = T0 + TF5 + SETTLE + 1_000;
function markedRow(bars: Map<number, Bar>, patch: Partial<FootprintSettings>, prints: Print[] = []) {
  const source = { prints: { items: prints, version: 1 }, printsRevision: 1, printsFrom: () => 25_000, printsWithin: () => 25_000 };
  const frame = new SignalsView().frame({ data: dataOf(STEP, [...bars.values()].map(b => ({ ...b, rows: regroup(b.rows, STEP) }))), settings: settings(patch), view: { t0: T0, t1: T0 + TF5 - 1 }, tfMs: TF5, now: SETTLED, sourceNow: SETTLED, markets: ['binance:BTCUSDT:perp'], prints: source });
  return rowSignalFacts(frame!, T0, STEP).get(Math.round(100 / STEP));
}
const priceRe = (value: number): RegExp => new RegExp(fmtPrice(value, STEP).replace(/[.]/g, '\\.'));

test('JD-A-003 unusual cells: alert and mark agree on the drawn rows in both directions', async () => {
  // Unusual as a drawn $10 row, ordinary in every fine row.
  const drawnOnly = withCurrent([row(100, 10, 0), row(102, 10, 0), row(104, 10, 0), row(106, 10, 0)]);
  assert.ok(markedRow(drawnOnly, { signalUnusual: true })?.unusual, 'the drawn row is marked');
  const a = alertRig(drawnOnly, { unusual: true });
  await a.tick(SETTLED);
  assert.equal(a.fired.length, 1, 'and the alert fires for it');
  assert.match(a.fired[0]!.text, priceRe(105), 'naming the drawn row');
  // One fine row far above the usual fine row, inside an ordinary drawn row.
  const fineOnly = withCurrent([row(100, 25, 0)]);
  assert.equal(markedRow(fineOnly, { signalUnusual: true })?.unusual, undefined, 'not marked');
  const b = alertRig(fineOnly, { unusual: true });
  await b.tick(SETTLED);
  assert.equal(b.fired.length, 0, 'and no alert');
});

test('JD-A-003 large orders: alert and mark name the same drawn row; below the floor both stay silent', async () => {
  const bars = withCurrent([row(100, 10, 0), row(102, 10, 0)]);
  const print: Print = { t: T0 + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 103, usd: 6_000_000 };
  assert.equal(markedRow(bars, { signalOrders: true, signalMinOrderUsd: 1_500_000 }, [print])?.orders?.buy?.count, 1);
  const a = alertRig(bars, { orders: true, prints: [print] });
  await a.tick(SETTLED);
  assert.equal(a.fired.length, 1);
  assert.match(a.fired[0]!.text, priceRe(105));
  const small = { ...print, usd: 1_000_000 };
  assert.equal(markedRow(bars, { signalOrders: true, signalMinOrderUsd: 1_500_000 }, [small])?.orders, undefined);
  const b = alertRig(bars, { orders: true, prints: [small] });
  await b.tick(SETTLED);
  assert.equal(b.fired.length, 0);
});

test('JD-A-003 the alerts wait while no row step is known', async () => {
  const bars = withCurrent([row(100, 1000, 0)]);
  const rig = alertRig(bars, { unusual: true, step: 0 });
  await rig.tick(SETTLED);
  assert.equal(rig.asked.length, 0, 'nothing is loaded on rows nobody drew');
});

// ---- W3, W5, W6, W8 ----------------------------------------------------------------------------------------------------

test('W3 the order alert asks prints for the candle\'s own window only', async () => {
  const bars = withCurrent([row(100, 10, 0)]);
  const missing = alertRig(bars, { orders: true, unusual: true, covered: Infinity });
  await missing.tick(SETTLED);
  assert.deepEqual(missing.ownRequests.map(r => [r.from, r.to]), [[T0, T0 + TF5]]);
});

test('W5 an unusual baseline is never asked beyond what the recording keeps', async () => {
  const { signalUnusualFrom } = hostMod;
  const H = 3_600_000, on = { signalUnusual: true };
  assert.equal(T0 - signalUnusualFrom(T0, on, H), 60 * H);
  assert.equal(T0 - signalUnusualFrom(T0, on, 4 * H), 7 * 24 * H, 'a week at most');
  assert.equal(signalUnusualFrom(T0, on, 24 * H), T0, '30 daily candles are never held: nothing extra is asked');
  const day = 24 * H, start = Math.floor(T0 / day) * day;
  const rig = alertRig(new Map(), { unusual: true, timeframe: '1d', startedAt: start - day });
  await rig.tick(start + day + SETTLE + 1_000);
  assert.equal(rig.asked.length, 0, 'the alert asks nothing on 1d');
});

test('W6 the orders alert takes the side of the row it names, and no side plays neither the rise nor the fall', async () => {
  const bars = withCurrent([row(100, 10, 0)]);
  const at = (side: 'buy' | 'sell', usd: number): Print => ({ t: T0 + (side === 'buy' ? 1_000 : 2_000), id: 'binance:BTCUSDT:perp', side, price: 105, usd });
  const more = alertRig(bars, { orders: true, prints: [at('buy', 6_000_000), at('sell', 9_000_000)] });
  await more.tick(SETTLED);
  assert.equal(more.fired[0]?.side, 'sell');
  const even = alertRig(bars, { orders: true, prints: [at('buy', 6_000_000), at('sell', 6_000_000)] });
  await even.tick(SETTLED);
  assert.equal(even.fired[0]?.side, null);
  const { alertNotes } = rules;
  const freqs = (side: 'buy' | 'sell' | null) => alertNotes('footprint-orders', side, 1).map(n => n.freq);
  assert.notDeepEqual(freqs(null), freqs('buy'));
  assert.notDeepEqual(freqs(null), freqs('sell'));
  assert.equal(new Set(freqs(null)).size, 1, 'neither rising nor falling');
});

test('W8 a full own answer is called a 5,000 cap; an ordinary own answer is not', async () => {
  const bars = withCurrent([row(100, 10, 0)]);
  const print: Print = { t: T0 + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 105, usd: 6_000_000 };
  const normal = alertRig(bars, { orders: true, prints: [print] });
  await normal.tick(SETTLED);
  assert.doesNotMatch(normal.fired[0]!.text, /5,000/);
  assert.doesNotMatch(normal.fired[0]!.text, /let its smallest orders go/);
  const full = Array.from({ length: 5_000 }, (_, i) => ({ ...print, t: T0 + 1_000 + i, usd: 6_000_000 + i }));
  const capped = alertRig(bars, { orders: true, prints: full });
  await capped.tick(SETTLED);
  assert.match(capped.fired[0]!.text, /cut at 5,000 orders/);
});

// ---- JD-B-001: typed thresholds are clamped in real (unscaled) USD after unscaling --------------------------------

test('JD-B-001 cheap-coin typed thresholds store real USD after unscaling (never clamp display units)', async () => {
  const { alertMinOrderFromDisplay, markMinOrderFromDisplay } = alertPanel;
  const saved = {
    fetch: globalThis.fetch,
    location: (globalThis as Record<string, unknown>).location,
    history: (globalThis as Record<string, unknown>).history,
    localStorage: (globalThis as Record<string, unknown>).localStorage,
  };
  try {
    (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    (globalThis as Record<string, unknown>).location = { href: 'http://127.0.0.1:8787/' };
    (globalThis as Record<string, unknown>).history = { replaceState: () => {} };
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        version: 1, builtAt: 1, lists: {},
        coins: [{ coin: 'BTC', volumeUsd: 1, price: 1, markets: {} }, { coin: 'CLO', volumeUsd: 1, price: 0.01, tier: 2, markets: { binance: { symbol: 'CLOUSDT', unit: 1 } } }],
      }),
    })) as unknown as typeof fetch;
    await chooseCoin(new URLSearchParams('?coin=CLO'), 1_000_000);
    assert.equal(sizeScale(), 0.1, 'cheap coin scale is 0.1');
    // A real $200,000 alert threshold is shown as $20,000 in display units: stored back as $200,000, never clamped to $100,000 display.
    assert.equal(scaledUsd(200_000), 20_000);
    assert.equal(alertMinOrderFromDisplay(scaledUsd(200_000)), 200_000);
    // Below the real floor, clamping happens in real USD: a displayed $5,000 is stored as the $100,000 floor, not $1,000,000.
    assert.equal(alertMinOrderFromDisplay(scaledUsd(50_000)), 100_000);
    // Marks floor ($25,000 real) likewise.
    assert.equal(markMinOrderFromDisplay(scaledUsd(1_000_000)), 1_000_000);
    assert.equal(markMinOrderFromDisplay(scaledUsd(10_000)), 25_000);
  } finally {
    await chooseCoin(new URLSearchParams(''), 1_000_000).catch(() => {});
    if (saved.fetch) globalThis.fetch = saved.fetch; else delete (globalThis as Record<string, unknown>).fetch;
    for (const k of ['location', 'history', 'localStorage'] as const) {
      if (saved[k] !== undefined) (globalThis as Record<string, unknown>)[k] = saved[k];
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
});

// ---- JD-B-002: one clock (the source's) for the candle, its settlement, staleness and arming ----------------------------

for (const skew of [120_000, -120_000]) {
  const label = skew > 0 ? 'ahead of' : 'behind';
  test(`JD-B-002 a page clock 120 s ${label} the source clock still fires the settled candle alert`, async () => {
    const rig = alertRig(withCurrent([row(100, 1000, 0)]), { unusual: true, sourceNow: now => now - skew, startedAt: T0 + skew });
    await rig.tick(SETTLED + skew);
    assert.equal(rig.fired.length, 1);
  });
  test(`JD-B-002 a page clock 120 s ${label} the source clock arms on the source clock`, async () => {
    // Opened 30 s of source time after the candle closed: that candle never alerts, whatever the page clock says.
    const late = alertRig(withCurrent([row(100, 1000, 0)]), { unusual: true, sourceNow: now => now - skew, startedAt: T0 + TF5 + 30_000 + skew });
    await late.tick(SETTLED + skew);
    assert.equal(late.fired.length, 0);
    // Opened 30 s before it closed: it does.
    const early = alertRig(withCurrent([row(100, 1000, 0)]), { unusual: true, sourceNow: now => now - skew, startedAt: T0 + TF5 - 30_000 + skew });
    await early.tick(SETTLED + skew);
    assert.equal(early.fired.length, 1);
  });
}

// ---- W1, W2, W4, W7 ----------------------------------------------------------------------------------------------------

test('W1 a POC with one segment says which side it joins, not both neighbours', () => {
  const point = { t: T0, start: T0, end: T0 + TF5, low: 100, price: 105, exact: true };
  const next = { ...point, t: T0 + TF5 };
  const frame = (from: typeof point, to: typeof point, t: number) => signalRowLines({
    active: true, settingsKey: 's', ctx: { step: 10, tfMs: TF5, now: SETTLED, sourceNow: SETTLED }, fineStep: 2, visibleTimes: [T0],
    exhaustion: new Map(), unusual: new Map(), orders: new Map(), coverage: new Map(), unjudged: new Map(), path: { exact: true, points: [point, next], segments: [{ from, to }] },
    notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [],
  } as never, t, 10, 100, settings({ signalPocPath: true }))[0]?.text ?? '';
  assert.match(frame(point, next, T0), /joins the path to the candle after/);
  assert.match(frame(point, next, T0 + TF5), /joins the path to the candle before/);
});

test('W2 the guide calls missing minutes approximate, not «not judged»', async () => {
  const { RTB_SIGNALS_SECTION } = guide;
  const text = JSON.stringify(RTB_SIGNALS_SECTION);
  assert.doesNotMatch(text, /too few minutes recorded/);
  assert.match(text, /minutes missing is judged and marked approximate/);
});

test('W4 an answer that adds coverage without a new print is seen at once', async () => {
  const { SignalHost } = hostMod;
  let floor = Infinity;
  const prints = { prints: { items: [] as never[], version: 1 }, printsRevision: 1, printsFrom: () => floor, printsWithin: () => floor };
  const state = initialState();
  state.footprint = { ...state.footprint, signalOrders: true, signalExhaustion: false, signalUnusual: false, signalPocPath: false };
  const host = new SignalHost();
  const ask = { data: dataOf(STEP, [bar(T0, [row(100, 10, 0)])]), state, view: { t0: T0, t1: T0 + TF5, p0: 0, p1: 1 }, tfMs: TF5, now: SETTLED, sourceNow: SETTLED, replaying: false, markets: ['binance:BTCUSDT:perp'], prints };
  assert.equal(host.frameFor(ask)!.coverage.get(T0)?.notLoaded, true);
  floor = 25_000;
  assert.notEqual(host.frameFor(ask)!.coverage.get(T0)?.notLoaded, true);
});

test('W7 the Footprint help and the Notify panel say the signals and their alerts', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/app/help.ts'), /Sounds, under Footprint signals, can alert/);
  assert.match(read('src/app/notify/panel.ts'), /Footprint signals alerts \(exhaustion, unusual cells, large orders\) are sent/);
});

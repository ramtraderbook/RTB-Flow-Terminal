import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AppState } from '../src/app/store.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, type Bar } from '../src/app/panes/footprint.ts';
import type { Row } from '../src/app/footprint/types.ts';
import type { FootprintLoad } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { SignalsView } from '../src/app/footprint/signal-view.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import { SignalHost, signalUnusualFrom } from '../src/app/footprint/signal-host.ts';
import { UNUSUAL_DEFAULTS, UNUSUAL_SPAN_FACTOR } from '../src/app/footprint/signals/unusual.ts';
import { signalLegendItems } from '../src/app/footprint/signal-panel.ts';

const M1 = 60_000, SETTLE = 2 * M1;
const T = Date.UTC(2026, 11, 24, 12);
const CODES = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'] as const;
const row = (low: number, buy: number, sell: number): Row => [low, buy, sell];
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });

function dataOf(bars: readonly Bar[]): FootprintData {
  const d = new FootprintData(); d.step = d.fine = 1; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b]));
  return d;
}
const ORDER_BAR: Bar = { t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 500, 400), row(101, 900, 700)] };

function orderFrame(prints: {
  items: readonly { t: number; id?: string; side: 'buy' | 'sell'; price: number; usd: number }[]; version: number; whole?: number;
} | null, opts: { from?: number; within?: number; revision?: number | string; minUsd?: number } = {}) {
  const revision = opts.revision ?? 1;
  const source = prints === null ? null : {
    prints, printsRevision: revision,
    printsFrom: () => opts.from ?? 25_000,
    printsWithin: () => opts.within ?? 25_000,
  };
  const minUsd = opts.minUsd ?? 25_000;
  return new SignalsView(new SignalsCache()).frame({
    data: dataOf([ORDER_BAR]), settings: settings({ signalOrders: true, signalMinOrderUsd: minUsd }),
    view: { t0: T - M1, t1: T + 2 * M1 }, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE,
    markets: ['binance:BTCUSDT:perp'], prints: source,
  });
}
const coverageLines = (frame: ReturnType<typeof orderFrame>) =>
  signalRowLines(frame, T, 1, 100, settings({ signalOrders: true, signalMinOrderUsd: 25_000 }))
    .filter(l => l.label === 'Large orders in their cell' && /^(Not |.*does not reach|.*cut at)/i.test(l.text ?? ''));

test('coverage states stay apart: not loaded yet, coverage not reaching candle or size, confirmed cap each say one true sentence', () => {
  // Empty print book and no coverage yet: one not-loaded sentence, never a confirmed cut.
  const empty = orderFrame({ items: [], version: 0 }, { from: Infinity, within: Infinity });
  const a = coverageLines(empty);
  assert.equal(a.length, 1, `one sentence: ${JSON.stringify(a)}`);
  assert.match(a[0]!.text ?? '', /Not loaded/i);
  assert.doesNotMatch(a[0]!.text ?? '', /cut at 5,000|does not reach/i);
  assert.equal(empty.ordersCut, false);

  // Print book has orders elsewhere, but coverage does not reach this candle.
  const elsewhere = orderFrame({ items: [{ t: T - 3 * M1, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 2_000_000 }], version: 1 }, { from: Infinity, within: Infinity });
  const b = coverageLines(elsewhere);
  assert.equal(b.length, 1, `one sentence: ${JSON.stringify(b)}`);
  assert.match(b[0]!.text ?? '', /does not reach this candle or/i);
  assert.doesNotMatch(b[0]!.text ?? '', /cut at 5,000/i);
  assert.equal(elsewhere.ordersCut, false);
  assert.equal(elsewhere.ordersUncovered, true);

  // Coverage reaches the candle but the book only holds orders from a larger size (trimmed, not a confirmed 5,000 cap).
  const trimmed = orderFrame({ items: [{ t: T + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 2_000_000 }], version: 1, whole: 500_000 }, { from: 500_000, within: 500_000 });
  const c = coverageLines(trimmed);
  assert.equal(c.length, 1, `one sentence: ${JSON.stringify(c)}`);
  assert.match(c[0]!.text ?? '', /does not reach this candle or/i);
  assert.doesNotMatch(c[0]!.text ?? '', /cut at 5,000/i);
  assert.equal(trimmed.ordersCut, false);
  assert.equal(trimmed.ordersUncovered, true);

  // A confirmed cap says cut at 5,000 orders alone.
  const capped = orderFrame({ items: [{ t: T + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 2_000_000 }], version: 1 }, { from: 1_500_001, within: 1_500_001, minUsd: 25_000 });
  const d = coverageLines(capped);
  assert.equal(d.length, 1, `one sentence: ${JSON.stringify(d)}`);
  assert.match(d[0]!.text ?? '', /cut at 5,000 orders/i);
  assert.doesNotMatch(d[0]!.text ?? '', /Not loaded|does not reach/i);
  assert.equal(capped.ordersCut, true);
});

test('all signal switches off clears the last frame so the hover is empty (no stale not-judged text)', () => {
  const base = settings({ signalExhaustion: true });
  const stateOf = (footprint: FootprintSettings): AppState => ({ footprint } as unknown as AppState);
  const host = new SignalHost();
  const data = dataOf([ORDER_BAR]);
  const req = { data, state: stateOf(base), view: { t0: T - M1, t1: T + 2 * M1, p0: 0, p1: 1 }, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE, replaying: false, markets: ['binance:BTCUSDT:perp'], prints: null };
  const on = host.frameFor(req);
  assert.ok(on?.active, 'active frame exists with one switch on');
  assert.ok(signalRowLines(on, T, 1, 100, base).some(l => l.label === 'Not judged'), 'old frame had a not-judged line');
  const off = settings({});
  assert.equal(host.frameFor({ ...req, state: stateOf(off) }), null, 'no frame with every switch off');
  assert.equal(host.view.current(), null, 'last frame is cleared');
  assert.deepEqual(host.hoverLines(T, 1, 100, off), [], 'hover has no stale text');
  assert.deepEqual(signalRowLines(on, T, 1, 100, off), [], 'a stale frame object cannot produce lines once switches are off');
});

test('unusual baseline load covers the allowed recent stretch (60 slots), not 31 candles', () => {
  const from = 1_800_000_000_000, tf = 60_000;
  const span = UNUSUAL_DEFAULTS.length * UNUSUAL_SPAN_FACTOR * tf;
  assert.equal(span, 60 * tf);
  assert.equal(signalUnusualFrom(from, { signalUnusual: true }, tf), from - span);
  assert.equal(signalUnusualFrom(from, {}, tf), from, 'off leaves the window unchanged');
  assert.ok(signalUnusualFrom(from, { signalUnusual: true }, tf) <= from - span);
});

test('switching exhaustion off before the first fine answer cancels it: no bars kept and no onLoad', async () => {
  const host = new SignalHost();
  let resolveLoad!: (body: FootprintResponse) => void;
  let calls = 0;
  const load: FootprintLoad = () => { calls++; return new Promise<FootprintResponse>(resolve => { resolveLoad = resolve; }); };
  const state = { footprint: settings({ signalExhaustion: true }), mark: { price: 48_000 } } as unknown as AppState;
  const data = new FootprintData(); data.step = 1; data.fine = 0.25;
  let loaded = 0;
  const req = { data, state, view: { t0: T, t1: T + M1, p0: 0, p1: 1 }, drawn: true, markets: ['binance:BTCUSDT:perp'], tf: '1m', tfMs: M1, load, onLoad: () => { loaded++; }, sourceNow: T + M1 };
  host.ensureFine(req);
  assert.equal(calls, 1, 'fine load asked once');
  assert.equal(host.fine.busy, true, 'fine load in flight');
  host.ensureFine({ ...req, state: { footprint: settings({ signalExhaustion: false }), mark: { price: 48_000 } } as unknown as AppState });
  assert.equal(host.fine.busy, false, 'switching exhaustion off cancels the pending load');
  resolveLoad({ step: 1, fine: 0.25, bars: [{ t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 10, 0)] }] });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(host.fine.bars.size, 0, 'late answer is ignored');
  assert.equal(loaded, 0, 'late answer never calls onLoad');
});

test('coverage is read once per revision over 120 idle frames for one candle', () => {
  let fromReads = 0, withinReads = 0;
  const source = {
    prints: { items: [] as { t: number; side: 'buy'; price: number; usd: number }[], version: 1 }, printsRevision: 1,
    printsFrom: () => { fromReads++; return 25_000; }, printsWithin: () => { withinReads++; return 25_000; },
  };
  const view = new SignalsView();
  const req = {
    data: dataOf([ORDER_BAR]), settings: settings({ signalOrders: true, signalMinOrderUsd: 25_000 }),
    view: { t0: T - M1, t1: T + 2 * M1 }, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE,
    markets: ['binance:BTCUSDT:perp'], prints: source,
  };
  for (let i = 0; i < 120; i++) view.frame({ ...req, now: req.now + i * 16, sourceNow: req.sourceNow + i * 16 });
  assert.ok(fromReads <= 2 && withinReads <= 2, `coverage read ${fromReads}/${withinReads} over 120 idle frames`);
  assert.ok(fromReads >= 1 && withinReads >= 1, 'it was read at least once');
  // A new revision is read again.
  source.printsRevision = 2;
  view.frame(req);
  assert.ok(fromReads >= 2 || withinReads >= 2);
});

test('unusual words match the rule (all recent candles rows, 3.5 sigma) and isolated POC is not said joined', () => {
  const cellFrame = {
    active: true, settingsKey: 's', ctx: { step: 1, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE }, fineStep: 1, visibleTimes: [T],
    exhaustion: new Map(), unusual: new Map([[T, { exact: true, cells: [{ low: 100, volume: 500_000, threshold: 100, sigma: 4 }] }]]),
    orders: new Map(), coverage: new Map(), unjudged: new Map(), path: null, notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [],
  };
  const lines = signalRowLines(cellFrame as never, T, 1, 100, settings({ signalUnusual: true }));
  const text = lines.find(l => l.label === 'Unusual cells')?.text ?? '';
  assert.match(text, /much more volume than the rows of recent candles/i);
  assert.doesNotMatch(text, /at this price/i);

  const point = { t: T, start: T, end: T + M1, low: 100, price: 100.5, exact: true };
  const isolated = { ...cellFrame, path: { exact: true, points: [point], segments: [] } };
  const isoText = signalRowLines(isolated as never, T, 1, 100, settings({ signalPocPath: true })).find(l => l.label === 'Point-of-control path')?.text ?? '';
  assert.doesNotMatch(isoText, /joins the path/i);
  assert.match(isoText, /no segment/i);
  const next = { ...point, t: T + M1, start: T + M1, end: T + 2 * M1 };
  const joined = { ...isolated, path: { exact: true, points: [point, next], segments: [{ from: point, to: next }] } };
  const joinText = signalRowLines(joined as never, T, 1, 100, settings({ signalPocPath: true })).find(l => l.label === 'Point-of-control path')?.text ?? '';
  assert.match(joinText, /joins the path/i);

  const panel = fs.readFileSync('src/app/footprint/signal-panel.ts', 'utf8');
  const alertPanel = fs.readFileSync('src/app/footprint/signal-alert-panel.ts', 'utf8');
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  for (const src of [panel, alertPanel, guide]) {
    assert.match(src, /much more than the rows of recent candles/i);
    assert.match(src, /3\.5 standard deviations/i);
    assert.doesNotMatch(src, /same price row in the previous|more than 2 standard deviations|two standard deviations above/i);
  }
  assert.match(guide, /node where two exact candles join/i);
  const legend = signalLegendItems();
  assert.match(legend.find(i => i.key === 'unusual')!.desc, /rows of recent candles/i);
  assert.doesNotMatch(legend.find(i => i.key === 'unusual')!.desc, /at this price/i);
  assert.match(legend.find(i => i.key === 'path')!.desc, /consecutive exact candles/i);
  const oldUnusualTip = 'Marks at most the 3 strongest rows of a candle whose volume is more than 2 standard deviations above the same price row in the previous 30 fully recorded closed candles (at least 12 observations). Hollow when approximate.';
  const newUnusualTip = 'Marks at most the 3 strongest rows of a candle whose volume is much more than the rows of recent candles: over 3.5 standard deviations above the mean of the rows of the previous 30 fully recorded closed candles inside a recent stretch (at least 12 rows, all prices pooled). Hollow when approximate.';
  const oldHover = '{volume} is {ratio} the usual, {sigma}σ above the mean: more than usual at this price (threshold {threshold})';
  const newHover = '{volume} is {ratio} the usual row, {sigma}σ above the mean: much more volume than the rows of recent candles (threshold {threshold})';
  const oldLegend = 'Much more volume than at this price in recent candles.';
  const newLegend = 'Much more volume than the rows of recent candles.';
  const oldPathLegend = "A thin line with a node joining each candle's point of control to the next.";
  const newPathLegend = "A thin line joining consecutive exact candles' points of control, with a node where they join.";
  const oldPathTip = "Draws a thin line along each exact candle's point-of-control row base and across the gap to the next candle, with a node; broken where a candle has no point of control or is incomplete.";
  const newPathTip = "Draws a thin line along each exact candle's point-of-control row base and across the gap to the next exact candle, with a node where they join; broken where a candle has no point of control or is incomplete.";
  const oldNote = "Signals are read from the footprint rows on the grouping drawn now, in dollars; they are not tick-level facts and prove no pull or hidden order. Large orders mark at most the strongest 3 rows of a candle by the sum of its large orders, reuse the prints the page holds from $25,000 up, and their hover tells every row; a cut answer or a view the book does not cover is said above, never silently.";
  const newNote = "Unusual cells, large orders and the point-of-control path are read from the footprint rows on the grouping drawn now, in dollars; exhaustion reads its own fine load (above). They are not tick-level facts and prove no pull or hidden order. Large orders mark at most the strongest 3 rows of a candle by the sum of its large orders, reuse the prints the page holds from $25,000 up, and their hover tells every row; a cut answer, a print book not loaded yet or coverage that does not reach a candle or size is said above, never silently.";
  const oldCoverageUncovered = 'Not loaded: the recording did not answer this stretch';
  const newCoverageUncovered = 'Not complete: coverage does not reach this candle or the chosen order size';
  const newIsolated = 'POC at {price}: no segment to a neighbour';
  const oldGuide = '**Exhaustion at the extremes** marks three or more equal price bands in the outer 15% of a candle whose aggressive volume shrinks toward the extreme (buys at the high, sells at the low), with all counted markets together; a row that straddles a band edge is split by the price it covers, so a 21-row and a 26-row candle judge alike. **Unusual cells** keeps at most the three strongest rows of a candle whose volume is more than usual at this price, over two standard deviations above the same price row in the previous 30 fully recorded closed candles (at least 12 observations). **Large orders in their cell** marks rows where recorded market orders from the chosen size up started (a buy at its lowest fill, a sell at its highest), with a solid pennant in the side\'s colour. **Point-of-control path between candles** draws a thin line along each exact candle\'s point-of-control row base and across the gap to the next, with a node.';
  const newGuide = '**Exhaustion at the extremes** marks three or more equal price bands in the outer 15% of a candle whose aggressive volume shrinks toward the extreme (buys at the high, sells at the low), with all counted markets together; a row that straddles a band edge is split by the price it covers, so a 21-row and a 26-row candle judge alike. **Unusual cells** keeps at most the three strongest rows of a candle whose volume is much more than the rows of recent candles: over 3.5 standard deviations above the mean of the rows of the previous 30 fully recorded closed candles inside a recent stretch (at least 12 rows, all prices together). **Large orders in their cell** marks rows where recorded market orders from the chosen size up started (a buy at its lowest fill, a sell at its highest), with a solid pennant in the side\'s colour. **Point-of-control path between candles** draws a thin line along each exact candle\'s point-of-control row base and across the gap to the next, with a node where two exact candles join.';
  const oldBothNote = 'Large orders may be missing: the answer was cut at 5,000 orders and did not cover every candle in view.';
  const newBothNote = 'Large orders may be missing: the answer was cut at 5,000 orders and coverage does not reach every candle or size in view.';
  const oldMissingNote = 'Large orders may be missing: the recording did not answer every candle in view.';
  const newMissingNote = 'Large orders may be missing: coverage does not reach every candle or size in view.';
  const keysNew = [newUnusualTip, newHover, newLegend, newPathLegend, newPathTip, newNote, newCoverageUncovered, newIsolated, newBothNote, newMissingNote];
  const keysOld = [oldUnusualTip, oldHover, oldLegend, oldPathLegend, oldPathTip, oldNote, oldBothNote, oldMissingNote];
  for (const code of CODES) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    for (const key of keysNew) assert.ok(key in pack && pack[key] && pack[key] !== key, `${code} has ${key.slice(0, 50)}`);
    for (const key of keysOld) assert.ok(!(key in pack), `${code} dropped old key ${key.slice(0, 50)}`);
    const guidePack = JSON.parse(fs.readFileSync(`src/rtb/guide/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.ok(newGuide in guidePack && guidePack[newGuide] !== newGuide, `${code} has new guide sentence`);
    assert.ok(!(oldGuide in guidePack), `${code} dropped old guide sentence`);
    const news = JSON.parse(fs.readFileSync('src/app/news/entries/2026-12-24-footprint-signals.json', 'utf8')) as { text: Record<string, string> };
    assert.match(news.text[code] ?? '', /Footprint/i, `${code} news names Footprint`);
  }
});

test('S1: upstream hooks are marked and number fit lives in our module', () => {
  const footprint = fs.readFileSync('src/app/panes/footprint.ts', 'utf8').split('\n');
  const writeLine = footprint.findIndex(l => l.includes('const writeNumber ='));
  assert.ok(writeLine >= 0, 'writeNumber line exists');
  assert.match(footprint[writeLine]!, /\/\/ RTB:/, 'writeNumber hook marked');
  assert.doesNotMatch(footprint[writeLine]!, /signalFit && ctx\.measureText/, 'number fit logic not inline upstream');
  assert.match(footprint[writeLine]!, /writeFootprintNumber/, 'number fit called from our module');
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8').split('\n');
  for (const name of ['olderChanged():', 'lateHours(']) {
    const line = heat.find(l => l.includes(name) && l.includes('this.#signals.fine'));
    assert.ok(line, `${name} includes the fine load`);
    assert.match(line!, /\/\/ RTB:/, `${name} hook marked`);
  }
  const start = heat.findIndex(l => l.includes('if (!(drawn || this.statsReadRows(state))'));
  const end = heat.findIndex((l, i) => i > start && l.includes('return;'));
  assert.ok(start >= 0 && end > start, 'early return found');
  assert.match(heat.slice(start, end + 1).join('\n'), /clearFine\(\)/, 'hiding the footprint clears the fine load before returning');
});

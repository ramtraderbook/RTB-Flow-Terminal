import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GROUPING_MAX_ROWS, GROUPING_MIN_ROW_PX, GROUPING_MULTIPLES, GROUPING_RECOVER_ROWS, GROUPING_RECOVER_ROW_PX,
  footprintFineAt, footprintStep, groupingPriceLabel, readGrouping, rowsInView, type GroupingState,
} from '../src/app/footprint/grouping.ts';
import { FOOTPRINT_DEFAULTS, readFootprint } from '../src/app/footprint/settings.ts';
import { FootprintData, FootprintLod, footprintLayout, paintFootprint, type Bar } from '../src/app/panes/footprint.ts';
import { marksOf } from '../src/app/footprint/marks.ts';
import { valueOf } from '../src/app/footprint/value.ts';
import { diagonalImbalances, pocOf } from '../src/app/panes/bar-stats.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { FootprintRecorder } from '../src/shared/footprint.ts';
import { footprintRowStep, groupingStatus, reportGrouping, resetGroupingStatus } from '../src/app/footprint/grouping-status.ts';
import { gridStepFor } from '../src/shared/grid.ts';
import { LAYOUT_KEYS, readSettings, type AppState } from '../src/app/store.ts';
import { settingsOf, carriedSettings, settingsToApply } from '../src/app/layouts/layouts.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';

const HOUR = 3_600_000, MIN = 60_000, T0 = 1_800_000_000_000;
const IDLE: GroupingState = { tooFine: false, crowded: false };
const view = (priceSpan: number, bars: number) => ({ t0: T0, t1: T0 + bars * HOUR, p0: 1_000, p1: 1_000 + priceSpan });
const step = (input: Partial<Parameters<typeof footprintStep>[0]> = {}) => footprintStep({
  fine: 1, autoStep: 8, rowPxAtFine: 12, setting: 'auto', view: view(10, 1), tfMs: HOUR, ...input,
});

test('auto reads the original expression untouched through a wide grid of fine steps and zooms', () => {
  for (const fine of [0.000001, 0.005, 0.0125, 0.25, 0.5, 5, 100]) {
    const lod = new FootprintLod();
    for (let rowPx = 0.01; rowPx <= 1_000; rowPx *= 1.37) {
      const original = fine * 2 ** lod.level(rowPx);
      for (const setting of ['auto', undefined, 3, 0, -1, NaN, 1e9, 'x'] as const) {
        const result = step({ fine, autoStep: original, rowPxAtFine: rowPx, setting });
        assert.equal(result.step, original, `auto step at fine ${fine}, ${rowPx}px, setting ${String(setting)}`);
        assert.equal(result.mode, 'auto');
        assert.equal(result.fallback, false);
      }
    }
  }
  assert.deepEqual(step({ fine: 0, autoStep: 0, rowPxAtFine: 0 }), { step: 0, mode: 'auto', state: IDLE, fallback: false });
});

test('every fixed multiple computes fine × multiple and stays stable across a zoom while its rows are at least 3 px', () => {
  for (const multiple of GROUPING_MULTIPLES) {
    const fine = 0.5, autoStep = 4, rowPxAtFine = 12;
    const one = step({ fine, autoStep, rowPxAtFine, setting: multiple, view: view(fine * multiple * 4, 4) });
    assert.equal(one.step, fine * multiple, `×${multiple}`);
    assert.equal(one.mode, 'fixed');
    assert.equal(one.fallback, false);
    for (let px = GROUPING_MIN_ROW_PX / multiple; px <= 40; px += 1.7) {
      const s = step({ fine, autoStep, rowPxAtFine: px, setting: multiple, view: view(fine * multiple * 4, 4) });
      assert.equal(s.mode, 'fixed', `×${multiple} at ${px * multiple}px`);
      assert.equal(s.step, fine * multiple, `×${multiple} keeps its step across zoom`);
    }
  }
  // A fixed step finer than the automatic one now applies: the automatic step keeps rows 12-16 px, fixed bars only need 3 px.
  const finer = step({ fine: 1, autoStep: 16, rowPxAtFine: 3, setting: 1, view: view(10, 1) });
  assert.deepEqual([finer.step, finer.mode, finer.fallback], [1, 'fixed', false], 'fixed ×1 at 3 px is finer than Auto');
});

test('fixed grouping falls back below 3 px and needs 4 px to come back (hysteresis), both directions', () => {
  const autoStep = 8;
  const below = step({ fine: 1, autoStep, rowPxAtFine: 2.9, setting: 1 });
  assert.deepEqual([below.step, below.mode, below.why, below.fallback], [autoStep, 'fallback', 'tooFine', true]);
  assert.equal(below.state.tooFine, true);
  const at = step({ fine: 1, autoStep, rowPxAtFine: 3, setting: 1 });
  assert.deepEqual([at.step, at.mode], [1, 'fixed'], '3 px is the minimum usable rows');
  const held = step({ fine: 1, autoStep, rowPxAtFine: 3.9, setting: 1, state: below.state });
  assert.deepEqual([held.mode, held.why, held.step], ['fallback', 'tooFine', autoStep], '3-4 px stays fallen back once it fell');
  const back = step({ fine: 1, autoStep, rowPxAtFine: 4, setting: 1, state: below.state });
  assert.deepEqual([back.mode, back.step, back.fallback], ['fixed', 1, false], '4 px restores the fixed rows');
  assert.equal(back.state.tooFine, false);
  // Tall rows (a coarse fixed step zoomed in) are fine.
  for (const px of [40, 100, 200]) assert.deepEqual([step({ fine: 1, autoStep: 2, rowPxAtFine: px, setting: 1 }).step, step({ fine: 1, autoStep: 2, rowPxAtFine: px, setting: 1 }).mode], [1, 'fixed']);
});

test('fixed ×1 zoomed out falls back to Auto and recovers zooming back in, with one notice per fall', () => {
  const owner = {}, fine = 1, setting = 1, autoLod = new FootprintLod(), said: string[] = [];
  resetGroupingStatus();
  const frame = (rowPxAtFine: number): number => footprintRowStep(owner, fine * 2 ** autoLod.level(rowPxAtFine), {
    fine, rowPxAtFine, setting, view: view(10, 1), tfMs: HOUR, say: text => said.push(text),
  });
  assert.equal(frame(8), 1, '×1 at 8 px is fixed (Auto would group to 16 px)');
  assert.equal(said.length, 0);
  assert.equal(frame(2.9), 8, 'zoomed out below 3 px falls back to Auto');
  assert.equal(said.length, 1);
  assert.match(said[0]!, /too fine for this zoom/);
  assert.equal(frame(3.5), 8, '3.5 px stays fallen back (needs 4 px to recover)');
  assert.equal(said.length, 1, 'still the same fallback: no repeated notice');
  assert.equal(frame(4), 1, '4 px recovers fixed ×1');
  assert.equal(frame(2.9), 8, 'falling again says it again');
  assert.equal(said.length, 2);
  stopReplay();
});

test('rows in view cap falls back when a fine fixed step is crowded, with its own hysteresis', () => {
  assert.equal(rowsInView(1, view(100, 50), HOUR), 5_000, 'rows per bar × bars in view');
  const crowdedView = view(101, 50); // 5,050 rows
  const setting = { fine: 1, autoStep: 2, rowPxAtFine: 14, setting: 1, view: crowdedView, tfMs: HOUR };
  const crowd = step(setting);
  assert.deepEqual([crowd.mode, crowd.why, crowd.step, crowd.fallback], ['fallback', 'crowded', 2, true]);
  assert.equal(crowd.state.crowded, true);
  assert.equal(step({ ...setting, view: view(100, 50) }).mode, 'fixed', '5,000 rows fit');
  assert.equal(step({ ...setting, state: { tooFine: false, crowded: true }, view: view(80, 50) }).mode, 'fixed', '4,000 rows recover');
  assert.equal(step({ ...setting, state: { tooFine: false, crowded: true }, view: view(81, 50) }).mode, 'fallback', '4,050 rows stay crowded');
  // A fixed step no finer than the automatic one never adds rows over today's automatic grouping, so it is not called crowded.
  assert.equal(step({ ...setting, setting: 2 }).mode, 'fixed');
  assert.ok(GROUPING_MAX_ROWS === 5_000 && GROUPING_RECOVER_ROWS === 4_000);
  assert.ok(GROUPING_MIN_ROW_PX === 3 && GROUPING_RECOVER_ROW_PX === 4);
});

test('the saved field is a coin-free multiple; absent or unknown values read as auto', () => {
  assert.equal(readGrouping(undefined), 'auto');
  assert.equal(readGrouping('auto'), 'auto');
  for (const multiple of GROUPING_MULTIPLES) assert.equal(readGrouping(multiple), multiple);
  for (const bad of [3, 0, -1, NaN, Infinity, 1e9, 'x', '2', {}, [], null, true]) assert.equal(readGrouping(bad), 'auto', String(bad));
  assert.equal(readFootprint(undefined).grouping, 'auto');
  assert.equal(readFootprint({ ...FOOTPRINT_DEFAULTS }).grouping, 'auto');
  assert.equal(readFootprint({ grouping: 3 }).grouping, 'auto');
  for (const multiple of GROUPING_MULTIPLES) assert.equal(readFootprint({ grouping: multiple }).grouping, multiple);
});

test('a layout keeps the fixed multiple and reads an old layout as auto', () => {
  const defaults = readSettings({});
  const state = (patch: Partial<AppState> = {}): AppState => ({ ...defaults, ...patch } as AppState);
  assert.ok(LAYOUT_KEYS.includes('footprint'));
  const mine = state({ footprint: { ...defaults.footprint, grouping: 16 } });
  const kept = settingsOf(mine);
  assert.equal(kept.footprint!.grouping, 16);
  const applied = settingsToApply(kept, state({}));
  assert.equal(applied.footprint.grouping, 16);
  assert.equal(carriedSettings({ footprint: { grouping: 8 } } as never).footprint!.grouping, 8);
  const old = readSettings({ footprint: { numbers: 'neutral', bars: 'medium' } });
  assert.equal(old.footprint.grouping, 'auto');
  assert.equal(readSettings({ footprint: { grouping: 1e9 } }).footprint.grouping, 'auto');
});

test('price sizes read in the coin on screen, from dollars to sub-cent grids', () => {
  assert.equal(footprintFineAt(90_000), gridStepFor(90_000) / 40);
  assert.equal(groupingPriceLabel(0.5, 1), '$0.50');
  assert.equal(groupingPriceLabel(0.5, 8), '$4');
  assert.equal(groupingPriceLabel(5, 2), '$10');
  assert.equal(groupingPriceLabel(0.05, 2), '$0.10');
  assert.equal(groupingPriceLabel(0.000001, 2), '$0.000002');
  assert.equal(groupingPriceLabel(0, 2), '×2');
  const btc = footprintFineAt(90_000), eth = footprintFineAt(3_000);
  assert.notEqual(btc, eth);
  assert.notEqual(groupingPriceLabel(btc, 8), groupingPriceLabel(eth, 8), 'the same multiple shows the coin\'s own price size');
});

test('the fallback notice is said once when it starts or its reason changes, never on every zoom frame or in replay', () => {
  resetGroupingStatus();
  const fallback = step({ fine: 1, autoStep: 8, rowPxAtFine: 2, setting: 1 });
  const first = reportGrouping(fallback, 1);
  assert.match(first ?? '', /too fine for this zoom/);
  assert.equal(reportGrouping(fallback, 1), null, 'same state on the next zoomed frame: no new notice');
  const crowd = step({ fine: 1, autoStep: 2, rowPxAtFine: 14, setting: 1, view: view(101, 50) });
  assert.match(reportGrouping(crowd, 1) ?? '', /too many rows at this zoom/);
  const fixed = step({ fine: 1, autoStep: 8, rowPxAtFine: 12, setting: 2 });
  assert.equal(reportGrouping(fixed, 1), null, 'leaving fallback says nothing');
  assert.match(reportGrouping(fallback, 1) ?? '', /too fine/, 'falling again says it again');
  assert.equal(groupingStatus().result?.mode, 'fallback');
  resetGroupingStatus();
  const owner = {}, said: string[] = [];
  startReplay(T0, 1);
  try {
    footprintRowStep(owner, 8, { fine: 1, rowPxAtFine: 2, setting: 1, view: view(10, 1), tfMs: HOUR, say: text => said.push(text) });
    assert.deepEqual(said, [], 'no map notice while replaying');
  } finally { stopReplay(); resetGroupingStatus(); }
});

test('row height LOD keys numbers on the actual fixed step: no numbers at 3 px, numbers and bars at tall rows', () => {
  const palette = PALETTES.daylight!, tf = '5m', tfMs = 300_000, t = T0;
  const stepPx = 1, rowPxCases = [3, 4, 10, 40, 100, 200];
  for (const px of rowPxCases) {
    const rows: Bar['rows'] = Array.from({ length: 8 }, (_, i) => [1_000 + i * stepPx, 100 + i * 10, 80 + i * 5]);
    const data = new FootprintData(); data.step = data.fine = stepPx; data.version = 1; data.bars = new Map([[t, { t, rows, buyUsd: 1, sellUsd: 1, minutes: 5 }]]);
    const ph = 8 * px, view = new View({ t0: t - tfMs / 2, t1: t + tfMs / 2, p0: 1_000, p1: 1_000 + 8 * stepPx });
    const lod = new FootprintLod();
    lod.step(0, { enabled: true, hasData: true, widthCss: 220, rowHeightCss: px, factor: 1 });
    const frame = lod.step(1_000, { enabled: true, hasData: true, widthCss: 220, rowHeightCss: px, factor: 1 });
    assert.equal(frame.sellBuyAlpha > 0.01, px >= 14, `numbers LOD at ${px} px`);
    if (px < 14) assert.equal(frame.sellBuyAlpha, 0, `no number fade at ${px} px`);
    else assert.ok(frame.sellBuyAlpha > 0.99, `numbers shown at ${px} px`);
    const rects: number[][] = [], texts: string[] = [];
    const state: Record<string, unknown> = { measureText: (s: unknown) => ({ width: String(s).length * 6 }) };
    const ctx = new Proxy(state, {
      get(target, key) {
        if (key === 'fillRect') return (...a: number[]) => rects.push(a);
        if (key === 'fillText') return (s: unknown) => texts.push(String(s));
        if (typeof key === 'string' && key in target) return target[key];
        return () => undefined;
      },
      set(target, key, value) { if (typeof key === 'string') target[key] = value; return true; },
    }) as unknown as CanvasRenderingContext2D;
    paintFootprint(ctx, data, frame, tf, view, 900, ph, palette, undefined, { marks: new Map(), settings: { ...FOOTPRINT_DEFAULTS, text: 'split', diagonal: true } });
    assert.ok(rects.length > 0, `bars drawn at ${px} px`);
    if (px < 14) assert.equal(texts.length, 0, `no numbers printed over ${px} px rows`);
    else assert.ok(texts.length > 0, `numbers printed at ${px} px rows`);
    // Every row's fill ends before the next row's top (the painter's 1 px gap above 2 px rows); tall rows are drawn without a cap.
    const heights = rects.map(r => r[3]!), ys = rects.map(r => r[1]!), sorted = ys.map((y, i) => [y, heights[i]!] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i - 1]![0] + sorted[i - 1]![1] <= sorted[i]![0] + 1e-6, `row ${i} overlaps at ${px} px`);
    for (const h of heights) assert.ok(Math.abs(h - Math.max(1, px - 1)) < 0.75, `bar height ${h} for ${px} px rows`);
  }
});

test('marks, Bar stats and candle levels on bars at a fixed step agree with fine rows regrouped by hand', () => {
  const now = () => T0 + 30 * MIN;
  const recorder = new FootprintRecorder(null, now);
  const prices = [1_000, 1_002.5, 1_005, 1_007.5, 1_010, 1_004, 1_001, 1_009];
  const trades = Array.from({ length: 32 }, (_, i) => ({
    instrumentId: 'a:BTC', tradeId: `t${i}`, side: i % 3 ? 'buy' as const : 'sell' as const,
    price: prices[i % prices.length]!, notionalUsd: 30_000 + (i % 5) * 40_000, sourceTimestamp: T0 + MIN + i * 1_000,
  }));
  recorder.ingest(trades);
  recorder.countOrders(trades.map((t, i) => ({ instrumentId: t.instrumentId, side: t.side, t: t.sourceTimestamp, usd: t.notionalUsd })));
  const fine = recorder.step('a:BTC')!;
  assert.equal(fine, gridStepFor(1_000) / 40);
  const coarseStep = fine * 4;
  const fineBars = recorder.query('a:BTC', T0, T0 + 30 * MIN, 5 * MIN, fine).bars;
  const answer = recorder.query('a:BTC', T0, T0 + 30 * MIN, 5 * MIN, coarseStep);
  assert.equal(answer.step, coarseStep, 'the source serves the fixed multiple without a backend change');
  const merged = fineBars.map((bar): Bar => {
    const rows = new Map<number, [number, number, number]>();
    for (const [low, buy, sell] of bar.rows) {
      const key = Math.floor(Math.round(low / fine) / 4) * coarseStep, row = rows.get(key);
      if (row) { row[1] += buy; row[2] += sell; } else rows.set(key, [key, buy, sell]);
    }
    return { ...bar, rows: [...rows.values()].sort((a, b) => a[0] - b[0]) };
  });
  assert.ok(fineBars.length > 0 && answer.bars.length === fineBars.length);
  for (let i = 0; i < answer.bars.length; i++) {
    const a = answer.bars[i]!, b = merged[i]!;
    assert.equal(a.rows.length, b.rows.length);
    for (let r = 0; r < a.rows.length; r++) assert.deepEqual(a.rows[r], b.rows[r], `row ${r} of bar ${i}`);
    assert.deepEqual(marksOf(a, coarseStep, DEFAULT_STAT_OPTIONS), marksOf(b, coarseStep, DEFAULT_STAT_OPTIONS));
    assert.deepEqual(valueOf(a, coarseStep), valueOf(b, coarseStep));
    assert.deepEqual(diagonalImbalances(a.rows, coarseStep, DEFAULT_STAT_OPTIONS), diagonalImbalances(b.rows, coarseStep, DEFAULT_STAT_OPTIONS));
    assert.equal(pocOf(a.rows, coarseStep), pocOf(b.rows, coarseStep));
  }
  const data = new FootprintData(); data.step = coarseStep; data.fine = fine; data.version = 1;
  data.bars = new Map(answer.bars.map(bar => [bar.t, bar]));
  const mark = marksOf(data.bars.values().next().value!, data.step, DEFAULT_STAT_OPTIONS);
  const manual = marksOf(merged[0]!, coarseStep, DEFAULT_STAT_OPTIONS);
  assert.deepEqual(mark, manual);
  assert.ok(footprintLayout(120).colWidth > 0);
});

test('the heat-pane seam wraps the unchanged upstream step expression in one explicit call and never patches #lod.level', () => {
  const src = fs.readFileSync(path.resolve('src/app/panes/heat-pane.ts'), 'utf8');
  const call = /footprintRowStep\([^;\n]*fine > 0 \? fine \* 2 \*\* this\.#lod\.level\(fineRowPx\) : 0[^;\n]*\);/.exec(src);
  assert.ok(call, 'the upstream automatic step expression stays textually intact inside our call');
  assert.equal(/this\.#lod\.level\s*=/.test(src), false, 'no assignment replacing #lod.level');
  assert.ok(!/#groupingLevel/.test(src), 'no wrapper method in heat-pane');
  assert.equal((src.match(/footprintRowStep\(/g) ?? []).length, 1, 'one seam call');
});

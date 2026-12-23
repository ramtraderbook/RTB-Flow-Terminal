import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { candleValueOf, valueApprox, valueOf } from '../src/app/footprint/value.ts';
import { candleValueLines } from '../src/app/footprint/value-lines.ts';
import { FootprintMarks, marksOf } from '../src/app/footprint/marks.ts';
import { FOOTPRINT_DEFAULTS, readFootprint, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, paintFootprint, rowCellAt, rowCellLines, type Bar } from '../src/app/panes/footprint.ts';
import { pocOf } from '../src/app/panes/bar-stats.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { readSettings } from '../src/app/store.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { HELP } from '../src/app/help.ts';

const T = Date.UTC(2026, 9, 9, 12), M5 = 5 * 60_000;
const bar = (rows: Bar['rows'], minutes?: number, t = T): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, ...(minutes === undefined ? {} : { minutes }) });
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });

test('value of a candle: hand-computed POC, VAH and VAL from the rows on their step', () => {
  // Single row: POC at its middle, value area is that row.
  assert.deepEqual(valueOf(bar([[100, 10, 20]]), 5), { poc: 102.5, pocLow: 100, val: 100, vah: 105 });
  // Four equal rows: 70% needs three rows from the POC (4 x 10 = 40, target 28); rows 0..2 hold 30.
  assert.deepEqual(valueOf(bar([[100, 10, 0], [105, 10, 0], [110, 10, 0], [115, 10, 0]]), 5), { poc: 102.5, pocLow: 100, val: 100, vah: 115 });
  // POC in the middle at an edge of the value area: the busiest row alone holds 100 of 120 (> 84), so the value area is that row.
  assert.deepEqual(valueOf(bar([[100, 5, 5], [105, 100, 0], [110, 5, 0]]), 5), { poc: 107.5, pocLow: 105, val: 105, vah: 110 });
  // POC at the bottom edge: its own row already holds 100 of 120; value area is only that row.
  assert.deepEqual(valueOf(bar([[100, 100, 0], [105, 5, 5], [110, 5, 5]]), 5), { poc: 102.5, pocLow: 100, val: 100, vah: 105 });
  // A gap in the rows is laid out as empty rows, as profile.ts reads volumes on one step.
  assert.deepEqual(valueOf(bar([[100, 10, 0], [110, 10, 0], [120, 60, 0]]), 5), { poc: 122.5, pocLow: 120, val: 120, vah: 125 });
  // Empty and zero-volume bars give nothing.
  assert.equal(valueOf(bar([]), 5), null);
  assert.equal(valueOf(bar([[100, 0, 0], [105, 0, 0]]), 5), null);
});

test('the POC agrees with the existing footprint POC on ties (the existing first-busiest-row rule stays the single source)', () => {
  const rows: Bar['rows'] = [[100, 50, 0], [105, 50, 0], [110, 10, 0]];
  const v = valueOf(bar(rows), 5)!;
  const marks = marksOf(bar(rows), 5, DEFAULT_STAT_OPTIONS);
  const stats = pocOf(rows, 5)!;
  assert.equal(v.pocLow, marks.poc, 'marks.ts point of control low price');
  assert.equal(v.poc, stats, 'bar-stats.ts pocOf middle price');
  assert.equal(v.pocLow, 100);
  assert.equal(v.poc, 102.5);
  const equal = valueOf(bar([[100, 10, 0], [105, 10, 0], [110, 10, 0], [115, 10, 0]]), 5)!;
  assert.equal(equal.pocLow, marksOf(bar([[100, 10, 0], [105, 10, 0], [110, 10, 0], [115, 10, 0]]), 5, DEFAULT_STAT_OPTIONS).poc);
  assert.equal(equal.poc, pocOf([[100, 10, 0], [105, 10, 0], [110, 10, 0], [115, 10, 0]], 5));
});

test('approximate: a candle still under way or recorded only in part, by the Bar stats recorded rule', () => {
  const b = bar([[100, 10, 20]], 5);
  assert.equal(valueApprox(b, T, M5, T + 60_000), true, 'still forming');
  assert.equal(valueApprox(b, T, M5, T + M5), false, 'closed and fully recorded');
  assert.equal(valueApprox(bar([[100, 10, 20]], 3), T, M5, T + M5), true, '3 of 5 minutes recorded');
  assert.equal(valueApprox(bar([[100, 10, 20]], 4), T, M5, T + M5), true, '4 of 5 is under 95%');
  assert.equal(valueApprox(bar([[100, 10, 20]]), T, M5, T + M5), false, 'no recorded minutes reported by an older source: not marked');
  assert.equal(valueApprox(bar([[100, 10, 20]]), T, M5, T + 60_000), true, 'still forming even without minutes');
  const combined = candleValueOf(b, 5, T, M5, T + 60_000)!;
  assert.equal(combined.approx, true);
  assert.deepEqual([combined.poc, combined.val, combined.vah], [102.5, 100, 105]);
  assert.equal(candleValueOf(bar([]), 5, T, M5, T + M5), null);
});

test('new footprint options are off by default and old saves or layouts read them as off', () => {
  assert.equal(FOOTPRINT_DEFAULTS.candlePoc, false);
  assert.equal(FOOTPRINT_DEFAULTS.candleValue, false);
  assert.equal(readFootprint(undefined).candlePoc, false);
  assert.equal(readFootprint(undefined).candleValue, false);
  const old = readFootprint({ text: 'delta', diagonal: false, zones: true, nakedPoc: true, markets: 'all', widths: 'log', numbers: 'neutral', bars: 'strong' });
  assert.equal(old.candlePoc, false);
  assert.equal(old.candleValue, false);
  assert.equal(readFootprint({ candlePoc: true, candleValue: true }).candlePoc, true);
  assert.equal(readFootprint({ candleValue: 'yes' }).candleValue, false, 'a broken value is off');
  const saved = readSettings({ footprint: { text: 'split', numbers: 'neutral', bars: 'strong' } });
  assert.equal(saved.footprint.candlePoc, false);
  assert.equal(saved.footprint.candleValue, false);
  const chosen = readSettings({ footprint: { candlePoc: true, candleValue: true } });
  assert.deepEqual([chosen.footprint.candlePoc, chosen.footprint.candleValue], [true, true]);
});

test('hover lines add POC, VAH and VAL when either switch is on, with ≈ in front when approximate', () => {
  const v = valueOf(bar([[100, 10, 20]]), 5)!;
  assert.deepEqual(candleValueLines(settings(), v, false, 5), [], 'both off: nothing');
  const on = candleValueLines(settings({ candlePoc: true }), v, false, 5);
  assert.deepEqual(on.map(l => [l.label, l.text]), [['POC', '103'], ['VAH', '105'], ['VAL', '100']]);
  assert.ok(on.every(l => l.color === undefined || l.color === 'text' || l.color === 'muted'), 'neutral identity colours, never a side');
  const approx = candleValueLines(settings({ candleValue: true }), v, true, 5);
  assert.deepEqual(approx.map(l => l.text), ['≈ 103', '≈ 105', '≈ 100']);
  assert.equal(candleValueLines(settings({ candlePoc: true }), null, false, 5).length, 0, 'no rows: nothing');

  const b = bar([[100, 10, 20], [105, 5, 5]]);
  const cell = rowCellAt(b, 5, 101)!;
  const none = rowCellLines(cell, b, 5, '5m');
  assert.ok(!none.some(l => l.label === 'POC' || l.label === 'VAH' || l.label === 'VAL'));
  const withOff = rowCellLines(cell, b, 5, '5m', undefined, 1, 8, { settings: settings(), value: v, approx: false });
  assert.ok(!withOff.some(l => l.label === 'POC'));
  const withOn = rowCellLines(cell, b, 5, '5m', undefined, 1, 8, { settings: settings({ candlePoc: true }), value: v, approx: true });
  assert.deepEqual(withOn.filter(l => l.label === 'POC' || l.label === 'VAH' || l.label === 'VAL').map(l => [l.label, l.text]), [['POC', '≈ 103'], ['VAH', '≈ 105'], ['VAL', '≈ 100']]);
});

test('the marks cache holds the candle value and recomputes it only on a new load or options', () => {
  const b = bar([[100, 10, 20], [105, 5, 5]], 5);
  const data = new FootprintData();
  data.step = 5; data.version = 1; data.bars = new Map([[T, b]]);
  const cache = new FootprintMarks();
  const first = cache.get(data, DEFAULT_STAT_OPTIONS).get(T)!;
  assert.deepEqual(first.value, valueOf(b, 5));
  assert.equal(cache.get(data, { ...DEFAULT_STAT_OPTIONS }).get(T), first, 'same load and options: same object');
  assert.equal(cache.get(data, { ...DEFAULT_STAT_OPTIONS }).get(T)!.value, first.value, 'value held in the cached marks');
  data.version++;
  const again = cache.get(data, { ...DEFAULT_STAT_OPTIONS }).get(T)!;
  assert.notEqual(again, first, 'a new load recomputes');
  assert.deepEqual(again.value, first.value);
});

test('drawing the candle levels happens only with the switches on, in the palette POC colour and dashed when approximate', () => {
  const palette = PALETTES.daylight!, b = bar([[100, 5, 90], [105, 20, 10], [110, 90, 5], [115, 100, 4], [120, 120, 4]], 5);
  const data = new FootprintData();
  data.step = 5; data.version = 1; data.bars = new Map([[T, b]]);
  const marks = new Map([[T, marksOf(b, 5, DEFAULT_STAT_OPTIONS)]]);
  const view = new View({ t0: T - M5 / 2, t1: T + 1.5 * M5, p0: 95, p1: 130 });
  const run = (patch: Partial<FootprintSettings>, approx = false): unknown[] => {
    const log: unknown[] = [], state: Record<string, unknown> = { font: '10px sans', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter', textAlign: 'left', textBaseline: 'middle' };
    const methods: Record<string, (...a: unknown[]) => unknown> = {
      measureText: (s: unknown) => ({ width: String(s).length * 6 }), setLineDash: (d: unknown) => log.push(['dash', ...[...(d as number[])]]),
      save: () => log.push(['save']), restore: () => log.push(['restore']), beginPath: () => log.push(['beginPath']), closePath: () => log.push(['close']),
      moveTo: (...a: unknown[]) => log.push(['moveTo', ...a]), lineTo: (...a: unknown[]) => log.push(['lineTo', ...a]), rect: () => undefined,
      clip: () => undefined, fill: () => undefined, stroke: () => log.push(['stroke']), fillRect: (...a: unknown[]) => log.push(['fillRect', ...a]),
      strokeRect: (...a: unknown[]) => log.push(['strokeRect', ...a]), fillText: (...a: unknown[]) => log.push(['fillText', ...a]),
      strokeText: (...a: unknown[]) => log.push(['strokeText', ...a]),
    };
    const ctx = new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') { t[k] = v; log.push(['set', k, v]); } return true; } }) as unknown as CanvasRenderingContext2D;
    const fp: FootprintSettings = settings(patch);
    paintFootprint(ctx, data, { barAlpha: 0.9, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 0.9 }, '5m', view, 900, 420, palette, undefined, { marks, settings: fp, approx: () => approx });
    return log;
  };
  const off = run({});
  assert.equal(JSON.stringify(off).includes(palette.poc), false, 'defaults draw no POC colour');
  const poc = run({ candlePoc: true });
  assert.ok(JSON.stringify(poc).includes(palette.poc), 'POC colour used');
  assert.ok(poc.some(e => Array.isArray(e) && e[0] === 'strokeRect'), 'POC outlined around its row');
  const va = run({ candleValue: true }, true);
  assert.ok(JSON.stringify(va).includes(palette.poc), 'value area uses the same neutral identity colour');
  assert.ok(va.some(e => Array.isArray(e) && e[0] === 'dash' && String(e[1]) === '3' && String(e[2]) === '2'), 'approximate value area is dashed');
  const vaExact = run({ candleValue: true }, false);
  assert.ok(!vaExact.some(e => Array.isArray(e) && e[0] === 'dash' && String(e[1]) === '3'), 'exact value area is solid');
  assert.ok(vaExact.some(e => Array.isArray(e) && e[0] === 'stroke'), 'bracket drawn');
});

test('the footprint help and panel expose the per-candle levels with their honesty note', () => {
  assert.ok(HELP.footprint.body.some(s => s.includes('Point of control per candle') && s.includes('Value area per candle') && s.includes('≈')));
  const panel = fs.readFileSync('src/app/footprint/panel.ts', 'utf8');
  assert.match(panel, /fp\.candlePoc/);
  assert.match(panel, /fp\.candleValue/);
  assert.match(panel, /Read from the rows as they are grouped now/);
});

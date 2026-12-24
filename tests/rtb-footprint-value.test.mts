import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { candleValueOf, valueApprox, valueOf, VALUE_AREA_SHARE, type CandleValue } from '../src/app/footprint/value.ts';
import { levelsOf, pointOfControl } from '../src/shared/profile.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { appendCandleLevelLines, candleValueLines } from '../src/app/footprint/value-lines.ts';
import { paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { FootprintMarks, marksOf } from '../src/app/footprint/marks.ts';
import { FOOTPRINT_DEFAULTS, readFootprint, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FOOTPRINT_SETTLE_MS, FootprintData, footprintLayout, paintFootprint, rowCellAt, rowCellLines, type Bar } from '../src/app/panes/footprint.ts';
import { pocOf } from '../src/app/panes/bar-stats.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { readSettings } from '../src/app/store.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { HELP } from '../src/app/help.ts';
import { layoutInfo } from '../src/app/infobox.ts';
import { setUnits } from '../src/app/units.ts';

const T = Date.UTC(2026, 9, 9, 12), M1 = 60_000, M5 = 5 * 60_000;
const bar = (rows: Bar['rows'], minutes?: number, t = T): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, ...(minutes === undefined ? {} : { minutes }) });
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });
const dataOf = (bars: Bar[], step = 1): FootprintData => { const d = new FootprintData(); d.step = step; d.fine = step; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b])); return d; };

type Logged = (string | number | boolean | null | number[] | string[])[][];
function recordingContext(log: Logged): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { font: '10px sans-serif', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter', textAlign: 'left' };
  const width = (text: string): number => text.length * 6.2;
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (t: unknown) => { const w = width(String(t)); log.push(['measureText', String(t), w]); return { width: w }; },
    setLineDash: (d: unknown) => { log.push(['dash', ...[...(d as number[])]]); },
    save: () => log.push(['save']), restore: () => log.push(['restore']), beginPath: () => log.push(['beginPath']), closePath: () => log.push(['closePath']),
    moveTo: (...a: unknown[]) => log.push(['moveTo', ...(a as number[])]), lineTo: (...a: unknown[]) => log.push(['lineTo', ...(a as number[])]), rect: () => undefined, clip: () => undefined,
    fill: () => log.push(['fill']), stroke: () => log.push(['stroke']), fillRect: (...a: unknown[]) => log.push(['fillRect', ...(a as number[])]), strokeRect: (...a: unknown[]) => log.push(['strokeRect', ...(a as number[])]),
    fillText: (...a: unknown[]) => log.push(['fillText', ...(a as (string | number)[])]), strokeText: (...a: unknown[]) => log.push(['strokeText', ...(a as (string | number)[])]),
  };
  return new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') { t[k] = v; log.push(['set', k, v]); } return true; } }) as unknown as CanvasRenderingContext2D;
}
const lod = (sellBuyAlpha = 0.9) => ({ barAlpha: 0.9, sellBuyAlpha, needsFrame: false, heatmapOpacity: 0, narrowing: 0.9 });

test('value of a candle: hand-computed POC, VAH and VAL from the rows on their step', () => {
  assert.deepEqual(valueOf(bar([[100, 10, 20]]), 5), { poc: 102.5, pocLow: 100, val: 100, vah: 105 });
  assert.deepEqual(valueOf(bar([[100, 10, 0], [105, 10, 0], [110, 10, 0], [115, 10, 0]]), 5), { poc: 102.5, pocLow: 100, val: 100, vah: 115 });
  assert.deepEqual(valueOf(bar([[100, 5, 5], [105, 100, 0], [110, 5, 0]]), 5), { poc: 107.5, pocLow: 105, val: 105, vah: 110 });
  assert.deepEqual(valueOf(bar([[100, 100, 0], [105, 5, 5], [110, 5, 5]]), 5), { poc: 102.5, pocLow: 100, val: 100, vah: 105 });
  assert.deepEqual(valueOf(bar([[100, 10, 0], [110, 10, 0], [120, 60, 0]]), 5), { poc: 122.5, pocLow: 120, val: 120, vah: 125 });
  assert.equal(valueOf(bar([]), 5), null);
  assert.equal(valueOf(bar([[100, 0, 0], [105, 0, 0]]), 5), null);
});

test('the value area starts at the legacy POC and includes it on separated tied peaks (verifier witnesses)', () => {
  // Sentinel-beats-empty-row witness: step 1 rows 100:2, 102:3, 103:1 -> POC 102.5, VAL 100, VAH 104.
  assert.deepEqual(valueOf(bar([[100, 2, 0], [102, 3, 0], [103, 1, 0]]), 1), { poc: 102.5, pocLow: 102, val: 100, vah: 104 });
  // step 1, rows keyed 100:10, 102:10, 103:9, 104:10 -> legacy POC 100.5 (first busiest row); the old tie-to-middle walk picked 102.5.
  const rows: Bar['rows'] = [[100, 10, 0], [102, 10, 0], [103, 9, 0], [104, 10, 0]];
  const v = valueOf(bar(rows), 1)!;
  assert.equal(v.poc, 100.5);
  assert.equal(v.pocLow, 100);
  assert.ok(v.val !== null && v.vah !== null);
  assert.ok(v.val < v.poc && v.poc < v.vah, `VAL ${v.val} < POC ${v.poc} < VAH ${v.vah}`);
  assert.ok(v.val <= 100 && v.vah >= 101, 'the POC row is inside the value area');
});

test('exhaustive-small and random bars: parity with profile.ts when its POC row agrees, VAL < POC < VAH and the share is held', () => {
  const rowsOf = (volumes: number[]): Bar['rows'] => volumes.map((v, i) => [100 + i, v, 0]);
  let profileChecks = 0;
  const check = (volumes: number[], compareProfile: boolean): void => {
    const total = volumes.reduce((a, b) => a + b, 0);
    if (!(total > 0)) return;
    let best = -1, legacy = -1;
    for (let i = 0; i < volumes.length; i++) if (volumes[i]! > best) { best = volumes[i]!; legacy = i; }
    const v = valueOf(bar(rowsOf(volumes)), 1)!;
    assert.ok(v, 'value');
    assert.ok(v.val !== null && v.vah !== null, 'value area');
    assert.ok(v.val < v.poc && v.poc < v.vah, `VAL ${v.val} < POC ${v.poc} < VAH ${v.vah}`);
    assert.equal(v.pocLow, 100 + legacy);
    const lo = v.val! - 100, hi = v.vah! - 100 - 1;
    assert.ok(lo <= legacy && legacy <= hi, 'POC row inside area');
    let held = 0; for (let i = lo; i <= hi; i++) held += volumes[i] ?? 0;
    assert.ok(held >= total * VALUE_AREA_SHARE - 1e-9 * Math.max(total, 1), `held ${held} of ${total}`);
    if (compareProfile && pointOfControl(volumes) === legacy) {
      const map = new Map<number, number>(); volumes.forEach((volume, i) => { if (volume > 0) map.set(100 + i, volume); });
      const oracle = levelsOf(map, 1, VALUE_AREA_SHARE)!;
      assert.equal(v.poc, oracle.poc, 'profile POC');
      assert.equal(v.val, oracle.val, 'profile VAL');
      assert.equal(v.vah, oracle.vah, 'profile VAH');
      profileChecks++;
    }
  };
  // Exhaustive: all volumes in {0..3} for lengths 1..8 (4^1 + ... + 4^8 = 87,380 bars).
  for (let len = 1; len <= 8; len++) {
    const vols = new Array<number>(len).fill(0);
    const rec = (i: number): void => {
      if (i === len) { check([...vols], true); return; }
      for (let v = 0; v <= 3; v++) { vols[i] = v; rec(i + 1); }
    };
    rec(0);
  }
  assert.ok(profileChecks > 10000, `thousands compared to profile.ts (${profileChecks})`);
  // Random bars up to 8 rows, including ties and zeros.
  let seed = 987654321;
  const rnd = (n: number): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
  for (let run = 0; run < 4000; run++) {
    const len = 1 + rnd(8), vols = Array.from({ length: len }, () => rnd(15));
    if (!vols.some(v => v > 0)) vols[rnd(len)] = 1 + rnd(10);
    check(vols, true);
  }
});

test('tiny and huge volumes behave like profile.ts with no collapse', () => {
  const small = valueOf(bar([[100, Number.MIN_VALUE, 0], [101, Number.MIN_VALUE, 0]]), 1)!;
  assert.ok(small && small.val !== null && small.vah !== null);
  assert.ok(small.val < small.poc && small.poc < small.vah);
  assert.deepEqual([small.pocLow, small.poc], [100, 100.5]);
  assert.deepEqual([valueOf(bar([[100, 7, 0], [101, 3, 0]]), 1), valueOf(bar([[100, 7, 0], [101, 3.0000001, 0]]), 1)], [
    { poc: 100.5, pocLow: 100, val: 100, vah: 101 },
    { poc: 100.5, pocLow: 100, val: 100, vah: 102 },
  ]);
});

test('the POC agrees with the existing footprint POC on ties; sparse rows keep marks POC and an unavailable value area keeps the POC', () => {
  const rows: Bar['rows'] = [[100, 50, 0], [105, 50, 0], [110, 10, 0]];
  const v = valueOf(bar(rows), 5)!;
  assert.equal(v.pocLow, marksOf(bar(rows), 5, DEFAULT_STAT_OPTIONS).poc);
  assert.equal(v.poc, pocOf(rows, 5));
  assert.equal(v.pocLow, 100);
  assert.equal(v.poc, 102.5);
  // Verifier sparse witness: step 1, 100:10 and 1000101:1 -> legacy marks POC 100 (the old valueOf dropped it when the range refused the levels).
  const sparse = bar([[100, 10, 0], [1000101, 1, 0]]);
  const marks = marksOf(sparse, 1, DEFAULT_STAT_OPTIONS);
  assert.equal(marks.poc, 100);
  assert.equal('value' in marks, false, 'the legacy marks object carries no value');
  const sv = valueOf(sparse, 1)!;
  assert.deepEqual({ poc: sv.poc, pocLow: sv.pocLow, val: sv.val, vah: sv.vah }, { poc: 100.5, pocLow: 100, val: null, vah: null });
  const on = candleValueLines(settings({ candlePoc: true }), sv, false, 1);
  assert.deepEqual(on.map(l => [l.label, l.text]), [['POC', '100.5']], 'unavailable VA does not suppress the POC line');
  const onlyVa = candleValueLines(settings({ candleValue: true }), sv, false, 1);
  assert.ok(onlyVa.some(l => l.label === 'POC'), 'POC still shown when only value area is on');
});

test('approximate: forming, settling (FOOTPRINT_SETTLE_MS past close), any minute slot not recorded, or unknown coverage', () => {
  const min = 60_000, hour = 3_600_000, T0 = Date.UTC(2026, 9, 9, 12);
  const closed = (minutes: number | undefined, tfMs: number, start = T0): Bar => ({ t: start, rows: [[100, 10, 20]], buyUsd: 0, sellUsd: 0, ...(minutes === undefined ? {} : { minutes }) });
  // One-hour candle: 59 or 57 recorded minutes are partial; 60 is full.
  assert.equal(valueApprox(closed(59, hour), T0, hour, T0 + 2 * hour), true, '59 of 60 minutes');
  assert.equal(valueApprox(closed(57, hour), T0, hour, T0 + 2 * hour), true, '57 of 60 minutes');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + 2 * hour), false, '60 of 60 minutes');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + hour), true, 'at the close: not settled yet');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + hour + FOOTPRINT_SETTLE_MS - 1), true, '1 ms before settled');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + hour + FOOTPRINT_SETTLE_MS), false, 'settled after FOOTPRINT_SETTLE_MS past its end');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + hour, T0 + hour + FOOTPRINT_SETTLE_MS), false, 'source clock settles it while page clock shows the close');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + hour, T0 + hour + FOOTPRINT_SETTLE_MS - 1), true, 'source clock not settled yet');
  // A1 witness: a 5m bar closed 1s ago is still approximate until two minutes past its close.
  assert.equal(valueApprox(closed(5, 5 * min), T0, 5 * min, T0 + 5 * min + 1_000), true, '5m bar 1s past close');
  assert.equal(valueApprox(closed(5, 5 * min), T0, 5 * min, T0 + 5 * min + FOOTPRINT_SETTLE_MS - 1), true, '5m bar 1ms before settled');
  assert.equal(valueApprox(closed(5, 5 * min), T0, 5 * min, T0 + 5 * min + 1_000, T0 + 5 * min + FOOTPRINT_SETTLE_MS), false, 'settled by source clock even while page clock is 1s past close');
  assert.equal(valueApprox(closed(5, 5 * min), T0, 5 * min, T0 + 5 * min - 1_000, T0 + 5 * min + 10_000), true, 'still forming on the page clock');
  assert.equal(valueApprox(closed(undefined, hour), T0, hour, T0 + 2 * hour), true, 'missing minutes: unknown');
  assert.equal(valueApprox(closed(60, hour), T0, hour, T0 + 60_000), true, 'forming');
  assert.equal(valueApprox(closed(undefined, hour), T0, hour, T0 + 60_000), true, 'forming without metadata');
  // Every standard timeframe: 1m, 4h, 1d full counts.
  assert.equal(valueApprox(closed(1, min), T0, min, T0 + min), true, '1m at close is settling');
  assert.equal(valueApprox(closed(1, min), T0, min, T0 + min + FOOTPRINT_SETTLE_MS), false, '1m full');
  assert.equal(valueApprox(closed(0, min), T0, min, T0 + min), true, '1m empty');
  assert.equal(valueApprox(closed(240, 4 * hour), T0, 4 * hour, T0 + 5 * hour), false, '4h full');
  assert.equal(valueApprox(closed(239, 4 * hour), T0, 4 * hour, T0 + 5 * hour), true, '4h partial');
  assert.equal(valueApprox(closed(1440, 24 * hour), T0, 24 * hour, T0 + 25 * hour), false, '1d full');
  assert.equal(valueApprox(closed(1439, 24 * hour), T0, 24 * hour, T0 + 25 * hour), true, '1d partial');
  // A bar whose timeframe is not a whole number of minutes: minute slots inside [start, start + tfMs).
  assert.equal(valueApprox(closed(2, 90_000, 0), 0, 90_000, 180_000), true, '90s bar at 0 is settling at close');
  assert.equal(valueApprox(closed(2, 90_000, 0), 0, 90_000, 180_000 + FOOTPRINT_SETTLE_MS), false, '90s bar at 0 has minute slots 0 and 60');
  assert.equal(valueApprox(closed(1, 90_000, 0), 0, 90_000, 180_000), true, '90s bar partial');
  assert.equal(valueApprox(closed(1, 90_000, 90_000), 90_000, 90_000, 180_000 + FOOTPRINT_SETTLE_MS), false, '90s bar at 90s has only minute slot 120');
  assert.equal(valueApprox(closed(0, 90_000, 90_000), 90_000, 90_000, 180_000), true, '90s bar at 90s missing its minute');
  const combined = candleValueOf(closed(5, 5 * min), 5, T0, 5 * min, T0 + 60_000)!;
  assert.equal(combined.approx, true);
  assert.deepEqual([combined.poc, combined.val, combined.vah], [102.5, 100, 105]);
  assert.equal(candleValueOf(bar([]), 5, T0, 5 * min, T0 + 5 * min), null);
});

test('new footprint options are off by default and old saves or layouts read them as off', () => {
  assert.equal('candlePoc' in FOOTPRINT_DEFAULTS, false, 'FOOTPRINT_DEFAULTS literal stays additive');
  assert.equal('candleValue' in FOOTPRINT_DEFAULTS, false);
  assert.deepEqual([readFootprint(undefined).candlePoc, readFootprint(undefined).candleValue], [false, false]);
  assert.deepEqual([readFootprint(undefined).candlePoc, readFootprint(undefined).candleValue], [false, false]);
  const old = readFootprint({ text: 'delta', diagonal: false, zones: true, nakedPoc: true, markets: 'all', widths: 'log', numbers: 'neutral', bars: 'strong' });
  assert.deepEqual([old.candlePoc, old.candleValue], [false, false]);
  assert.equal(readFootprint({ candlePoc: true, candleValue: true }).candlePoc, true);
  assert.equal(readFootprint({ candleValue: 'yes' }).candleValue, false);
  const saved = readSettings({ footprint: { text: 'split', numbers: 'neutral', bars: 'strong' } });
  assert.deepEqual([saved.footprint.candlePoc, saved.footprint.candleValue], [false, false]);
  const chosen = readSettings({ footprint: { candlePoc: true, candleValue: true } });
  assert.deepEqual([chosen.footprint.candlePoc, chosen.footprint.candleValue], [true, true]);
});

test('hover precision: POC is the row middle (half step decimals), VAH/VAL are row edges, with ≈ when approximate', () => {
  const v = valueOf(bar([[100, 10, 20]]), 1)!;
  assert.deepEqual(v, { poc: 100.5, pocLow: 100, val: 100, vah: 101 });
  const on = candleValueLines(settings({ candlePoc: true }), v, false, 1);
  assert.deepEqual(on.map(l => [l.label, l.text]), [['POC', '100.5'], ['VAH', '101'], ['VAL', '100']]);
  assert.ok(on.every(l => l.color === undefined || l.color === 'text' || l.color === 'muted'));
  const approx = candleValueLines(settings({ candleValue: true }), v, true, 1);
  assert.deepEqual(approx.map(l => l.text), ['≈ 100.5', '≈ 101', '≈ 100']);
  const step5 = candleValueLines(settings({ candlePoc: true }), valueOf(bar([[100, 10, 20]]), 5)!, false, 5);
  assert.deepEqual(step5.map(l => [l.label, l.text]), [['POC', '102.5'], ['VAH', '105'], ['VAL', '100']]);
  assert.deepEqual(candleValueLines(settings(), v, false, 1), [], 'both off: nothing');
  assert.deepEqual(candleValueLines(settings({ candlePoc: true }), null, false, 1), [], 'no rows: nothing');
  // Advisory: at absurd steps the formatter cap can collapse POC and VAH; the POC line falls back to the row's low–high text.
  const tinyStep = valueOf(bar([[100, 10, 20]]), 1e-12)!;
  const tinyLines = candleValueLines(settings({ candlePoc: true }), tinyStep, false, 1e-12);
  const pocLine = tinyLines.find(l => l.label === 'POC')!, vahLine = tinyLines.find(l => l.label === 'VAH')!;
  assert.ok(pocLine.text.includes('–'), `fallback range: ${pocLine.text}`);
  assert.notEqual(pocLine.text, vahLine.text);
});

test('the value cache computes lazily; with both switches off nothing is computed by cache, paint or hover', () => {
  let calls = 0;
  const cache = new CandleValueCache((b, step) => { calls++; return valueOf(b, step); });
  const b = bar([[100, 10, 20], [105, 5, 5]], 5);
  const data = dataOf([b], 1);
  const off = cache.get(data, settings());
  assert.equal(off.size, 0);
  assert.equal(calls, 0);
  assert.equal(cache.computations, 0);
  // Paint and hover with both switches off do no value work either.
  const log: Logged = [];
  paintCandleLevels(recordingContext(log), data, lod(), M5, new View({ t0: T - M5, t1: T + M5, p0: 95, p1: 115 }), 600, 300, PALETTES.daylight!, settings(), cache);
  assert.equal(calls, 0);
  const lines = rowCellLines(rowCellAt(b, 1, 100)!, b, 1, '5m');
  const copy = [...lines];
  appendCandleLevelLines(lines, rowCellAt(b, 1, 100)!, b, 8, undefined, 1, 1, '5m', data, M5, settings(), 1000, cache);
  assert.equal(calls, 0);
  assert.deepEqual(lines, copy);
  // On: computed once per load, then cached; a new version recomputes.
  const on = cache.get(data, settings({ candlePoc: true }));
  assert.equal(calls, 1);
  assert.equal(on.get(T)?.poc, 100.5);
  assert.equal(cache.get(data, settings({ candleValue: true })).get(T), on.get(T));
  assert.equal(calls, 1, 'same load and step: cached');
  data.version++;
  cache.get(data, settings({ candlePoc: true }));
  assert.equal(calls, 2, 'new version recomputes');
});

test('the hover helper appends POC/VAH/VAL lines and refits by reducing venue lines', () => {
  const b = bar([[100, 10, 20], [105, 5, 5]], 5, Date.now() - 3_600_000);
  b.rows = [[100, 10, 20], [105, 5, 5], [110, 2, 2]];
  b.parts = b.rows.map((_, i) => [['binance:BTCUSDT:perp', 10 + i, 20], ['bybit:BTCUSDT', 5, 5], ['okx:BTCUSDT:swap', 1, 1]]);
  const data = dataOf([b], 1), cell = rowCellAt(b, 1, 100)!, cache = new CandleValueCache();
  const base = (n: number) => rowCellLines(cell, b, 1, '5m', undefined, 1, n);
  const v = valueOf(b, 1)!;
  const extra = candleValueLines(settings({ candlePoc: true }), v, false, 1);
  const height1 = layoutInfo(() => 0, [...base(1), ...extra]).height;
  assert.ok(layoutInfo(() => 0, [...base(3), ...extra]).height > height1, 'reducing venues makes room');
  const lines = base(3);
  appendCandleLevelLines(lines, cell, b, 3, undefined, 1, 1, '5m', data, M5, settings({ candlePoc: true }), height1, cache);
  assert.ok(lines.some(l => l.label === 'POC' && l.text === '100.5'));
  assert.ok(lines.some(l => l.label === 'VAH') && lines.some(l => l.label === 'VAL'));
  assert.deepEqual(lines.map(l => l.label ?? ''), [...base(1), ...extra].map(l => l.label ?? ''));
  assert.ok(cache.computations > 0);
});

function geometryContext(): { ctx: CanvasRenderingContext2D; clearStrokes: () => void; segments: number[][]; texts: { text: string; x0: number; x1: number; y0: number; y1: number }[]; strokeStyles: string[]; dashes: number[][] } {
  const segments: number[][] = [], texts: { text: string; x0: number; x1: number; y0: number; y1: number }[] = [], strokeStyles: string[] = [], dashes: number[][] = [];
  let subpaths: { x: number; y: number }[][] = [], current: { x: number; y: number }[] = [], dash: number[] = [];
  const state: Record<string, unknown> = { font: '10px sans', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter', textAlign: 'left' };
  const width = (text: string): number => text.length * 6.32;
  const addText = (text: string, x: number, y: number): void => {
    const w = width(text), align = String(state.textAlign), size = Number.parseFloat(/([0-9.]+)px/.exec(String(state.font))?.[1] ?? '10.5') || 10.5;
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    texts.push({ text, x0, x1: x0 + w, y0: y - size / 2, y1: y + size / 2 });
  };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (t: unknown) => ({ width: width(String(t)) }), setLineDash: (d: unknown) => { dash = [...(d as number[])]; dashes.push(dash); },
    save: () => undefined, restore: () => { dash = []; }, beginPath: () => { subpaths = []; current = []; }, closePath: () => undefined,
    moveTo: (x: unknown, y: unknown) => { current = [{ x: x as number, y: y as number }]; subpaths.push(current); }, lineTo: (x: unknown, y: unknown) => { current.push({ x: x as number, y: y as number }); },
    rect: () => undefined, clip: () => undefined, fill: () => undefined,
    stroke: () => {
      strokeStyles.push(String(state.strokeStyle));
      for (const path of subpaths) for (let i = 1; i < path.length; i++) { const a = path[i - 1]!, b = path[i]!; segments.push([a.x, a.y, b.x, b.y]); }
    },
    fillRect: () => undefined, strokeRect: () => undefined,
    fillText: (t: unknown, x: unknown, y: unknown) => addText(String(t), x as number, y as number),
    strokeText: (t: unknown, x: unknown, y: unknown) => addText(String(t), x as number, y as number),
  };
  const ctx = new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, clearStrokes: () => { segments.length = 0; strokeStyles.length = 0; dashes.length = 0; }, segments, texts, strokeStyles, dashes };
}

const overlaps = (a: { x0: number; x1: number; y0: number; y1: number }, s: number[]): boolean => {
  const sx0 = Math.min(s[0]!, s[2]!), sx1 = Math.max(s[0]!, s[2]!), sy0 = Math.min(s[1]!, s[3]!), sy1 = Math.max(s[1]!, s[3]!);
  return sx0 <= a.x1 && sx1 >= a.x0 && sy0 <= a.y1 && sy1 >= a.y0;
};

test('POC notch stays in the left gutter clear of printed numbers at slot 108 px, row 14 px, label 0.00017, and across slots', () => {
  const palette = PALETTES.daylight!, nowBase = Math.floor(Date.now() / M1) * M1 - 3 * M1;
  setUnits('coin');
  try {
    for (const slot of [28, 32, 40, 56, 72, 90, 108, 144, 180, 240]) {
      const tf = '1m', tfMs = M1, pw = 864, ph = 420, span = pw * tfMs / slot;
      const b: Bar = { t: nowBase, minutes: 1, buyUsd: 0.17, sellUsd: 0, rows: [[1000, 0.17, 0], [1001, 0.10, 0], [1002, 0.05, 0]] };
      const data = dataOf([b], 1), view = new View({ t0: b.t - span / 2, t1: b.t + span / 2, p0: 985, p1: 1015 });
      assert.ok(Math.abs(Math.abs(view.yOf(0, ph) - view.yOf(1, ph)) - 14) < 1e-6, 'row height 14 px');
      const marks = new Map([[b.t, marksOf(b, 1, DEFAULT_STAT_OPTIONS)]]), printed: Logged = [], drawn: Logged = [];
      paintFootprint(recordingContext(printed), data, lod(), tf, view, pw, ph, palette, undefined, { marks, settings: { ...FOOTPRINT_DEFAULTS, numbers: 'neutral' } });
      const drawnCtx = recordingContext(drawn);
      paintCandleUnderlay(drawnCtx, data, lod(), tfMs, view, pw, ph, palette, settings({ candlePoc: true }), new CandleValueCache());
      paintCandleLevels(drawnCtx, data, lod(), tfMs, view, pw, ph, palette, settings({ candlePoc: true }), new CandleValueCache());
      if (slot === 108) assert.ok(printed.some(e => e[0] === 'fillText' && e[1] === '0.00017'), 'label printed');
      let style = '', strokeStyle = ''; let strokes = 0; const fills: number[][] = [];
      for (const e of drawn) {
        if (e[0] === 'set' && e[1] === 'fillStyle') style = String(e[2]);
        if (e[0] === 'set' && e[1] === 'strokeStyle') strokeStyle = String(e[2]);
        if (e[0] === 'fillRect' && style === palette.poc) fills.push((e as unknown[]).slice(1) as number[]);
        if (e[0] === 'stroke' && strokeStyle === palette.poc) strokes++;
      }
      assert.ok(fills.length > 0, `notch drawn at slot ${slot}`);
      const colLeft = view.xOf(b.t, pw) + footprintLayout(slot).colLeft;
      for (const f of fills) assert.ok(f[0]! + f[2]! <= colLeft + 1e-6, `notch in gutter at slot ${slot}`);
      assert.equal(strokes, 1, `one thin POC row line stroke at slot ${slot}, never a row outline`);
      // The underlay line crosses only the column gap; the old row-column outline is gone.
      assert.equal(drawn.some(e => e[0] === 'strokeRect'), false, 'no POC outline strokeRect');
    }
  } finally { setUnits('usd'); }
});

test('drawing the candle levels only with switches on, neutral POC colour, dashed bracket when approximate', () => {
  const palette = PALETTES.daylight!, nowBase = Math.floor(Date.now() / M1) * M1 - 3 * M1;
  const exact: Bar = { t: nowBase, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [[100, 10, 0], [105, 5, 0], [110, 2, 0]] };
  const approxBar: Bar = { t: nowBase, buyUsd: 0, sellUsd: 0, rows: [[100, 10, 0], [105, 5, 0], [110, 2, 0]] };
  const data = dataOf([exact, approxBar], 1);
  const run = (patch: Partial<FootprintSettings>, which = exact, cache = new CandleValueCache()): { log: Logged; cache: CandleValueCache } => {
    const log: Logged = [], d = dataOf([which], 1);
    const view = new View({ t0: which.t - M1, t1: which.t + 2 * M1, p0: 95, p1: 115 });
    paintCandleLevels(recordingContext(log), d, lod(), M1, view, 600, 300, palette, settings(patch), cache);
    return { log, cache };
  };
  const off = run({});
  assert.equal(off.log.length, 0, 'both off: no canvas calls');
  const poc = run({ candlePoc: true });
  assert.ok(JSON.stringify(poc.log).includes(palette.poc), 'POC colour');
  assert.ok(poc.log.some(e => e[0] === 'fillRect'), 'POC notch filled');
  const vaExact = run({ candleValue: true }, exact);
  assert.ok(JSON.stringify(vaExact.log).includes(palette.poc));
  assert.equal(vaExact.log.some(e => e[0] === 'dash' && String(e[1]) === '3' && String(e[2]) === '2'), false, 'exact bracket solid');
  const vaApprox = run({ candleValue: true }, approxBar);
  assert.ok(vaApprox.log.some(e => e[0] === 'dash' && String(e[1]) === '3' && String(e[2]) === '2'), 'unknown coverage bracket dashed');
  // Unavailable value area keeps the POC outline but draws no bracket.
  const sparse = bar([[100, 10, 0], [1000101, 1, 0]], 1);
  const sparsePoc = run({ candlePoc: true }, sparse);
  assert.ok(JSON.stringify(sparsePoc.log).includes(palette.poc));
  const sparseVa = run({ candleValue: true }, sparse);
  assert.equal(sparseVa.log.some(e => e[0] === 'stroke'), false, 'no bracket without VAL/VAH');
});

test('the footprint help and panel expose the per-candle levels with their honesty note, and upstream hooks stay additive', () => {
  const help = HELP.footprint.body.find(s => s.includes('Point of control per candle'))!;
  assert.ok(help.includes('Value area per candle') && help.includes('middle price') && help.includes('no trade recorded on any of the markets counted') && help.includes('does not prove every market was recorded for every minute') && help.includes('≈'));
  const panel = fs.readFileSync('src/app/footprint/panel.ts', 'utf8');
  assert.match(panel, /import \{ candleLevelRows \} from '\.\/candle-levels\.ts'; \/\/ RTB:/);
  assert.match(panel, /\.\.\.candleLevelRows\(fp, set\), \/\/ RTB:/);
  const helper = fs.readFileSync('src/app/footprint/candle-levels.ts', 'utf8');
  assert.match(helper, /fp\.candlePoc/);
  assert.match(helper, /fp\.candleValue/);
  assert.match(helper, /Read from the rows as they are grouped now/);
  assert.match(helper, /no trade recorded on any of the markets counted/);
  assert.match(helper, /does not prove every market was recorded for every minute/);
  const hp = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(hp, /withFootprintNumberSize\(ctx, fp, \(\) => numberFrameGeometry\(this\.#footprint, state\.timeframe, v, pw, ph\), c => \(footprintPainter\(fp\) \?\? paintFootprint\)\(c, this\.#footprint, this\.#lodFrame, state\.timeframe, v, pw, ph, p, this\.#trapMarks\(\), \{ marks, settings: fp, signals: signalFrame, \.\.\.\(replaying\(\) \? \{ until: pageNow\(\) \} : \{\}\) \}\)\);/);
  assert.match(hp, /import \{ withFootprintNumberSize, numberFrameGeometry \} from '\.\.\/footprint\/number-size\.ts'; \/\/ RTB: printed number size seam/);
  assert.ok(hp.indexOf('paintCandleLevels(') > hp.indexOf('this.#paintCandles('), 'paintCandleLevels comes after the candles are painted');
  assert.match(hp, /let venueLines = VENUE_LINES, lines = rowCellLines\(hit\.cell, hit\.bar, this\.footprintData\.step, state\.timeframe, diagonal, markets, venueLines\);/);
  assert.match(hp, /while \(venueLines >= 0 && layoutInfo\(\(\) => 0, lines\)\.height > ph - 8\) lines = rowCellLines\(hit\.cell, hit\.bar, this\.footprintData\.step, state\.timeframe, diagonal, markets, --venueLines\);/);
  assert.match(hp, /paintCandleLevels\([^\n]*\/\/ RTB:/);
  assert.match(hp, /appendCandleLevelLines\(lines, hit\.cell, hit\.bar, venueLines, diagonal, markets, this\.footprintData\.step, state\.timeframe, this\.footprintData, TIMEFRAMES\[state\.timeframe\] \?\? 3_600_000, state\.footprint, ph - 8, undefined, this\.hub\.sourceNow\(\), this\.#signals\.hoverLines\(hit\.bar\.t, this\.footprintData\.step, hit\.cell\.low, state\.footprint\)\); \/\/ RTB:/);
  assert.ok(!/appendCandleLevelLines\([^\n]*=>/.test(hp), 'no closure built in the off state');
  const fp = fs.readFileSync('src/app/panes/footprint.ts', 'utf8');
  assert.ok(!fp.includes('paintCandleValues') && !fp.includes('candleValueLines') && !fp.includes('approx?: (bar'), 'panes/footprint.ts back to baseline');
});

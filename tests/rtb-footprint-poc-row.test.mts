import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { BAR_MOST_PX, candleLeft, candleShape, wickMost } from '../src/app/candle-shape.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), p = PALETTES.daylight!, CHAR = 6.3, ph = 280;
const bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5e3, 4e3], [105, 174_500, 590_700], [110, 9e4, 8e4]] };
const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[T, bar]]);

test('with sold and bought numbers printed, the point of control marks both ends of the row and nothing between the numbers (S4)', () => {
  for (const ratio of [1, 1.25, 2, 2.625, 3]) for (const slot of [108, 120, 150, 220]) for (let pan = 0; pan < 1; pan += 0.093) {
    const segments: [number, number][] = [], state: Record<string, unknown> = {}; let path: [number, number][] = [], x = 0;
    const methods: Record<string, (...a: never[]) => unknown> = {
      measureText: (s: string) => ({ width: s.length * CHAR }), beginPath: () => { path = []; }, moveTo: (a: number) => { x = a; },
      lineTo: (a: number) => { path.push([Math.min(x, a), Math.max(x, a)]); x = a; },
      stroke: () => { if (state.strokeStyle === p.poc) { const half = Number(state.lineWidth) / 2; for (const [a, b] of path) segments.push(a === b ? [a - half, b + half] : [a, b]); } },
    };
    const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    const pw = slot * 3, view = new View({ t0: T - (0.5 + pan) * M5, t1: T + (2.5 - pan) * M5, p0: 60, p1: 160 });
    paintAt(ratio);
    try { paintCandleLevels(ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, text: 'split', candlePoc: true }, new CandleValueCache()); } finally { paintAt(null); }
    const layout = footprintLayout(slot), left = view.xOf(T, pw) + layout.colLeft, split = left + Math.min(6 * CHAR + 5.5, layout.colWidth / 2), width = 6 * CHAR;
    const sold = [split - 2.5 - width, split - 2.5] as const, bought = [split + 2.5, split + 2.5 + width] as const;
    const shape = candleShape(slot, ratio, Math.max(1, layout.body)), body = (candleLeft((view.xOf(T, pw) + layout.candleCenter) * ratio, shape) + shape.body) / ratio;
    const where = `slot ${slot} ratio ${ratio} pan ${pan.toFixed(3)}`, hair = 1e-6;
    assert.ok(segments.some(([, b]) => b <= sold[0] + hair), `the sold end of the row is marked, ${where}`);
    assert.ok(segments.some(([a]) => a >= bought[1] - hair), `the bought end of the row is marked, ${where}`);
    for (const [a, b] of segments) {
      assert.ok(b <= sold[0] + hair || a >= bought[1] - hair, `nothing over or between the numbers, ${where}`);
      assert.ok(a >= body - hair, `clear of the candle body, ${where}`);
    }
  }
});

interface RecSeg { x1: number; y1: number; x2: number; y2: number }
function recordStrokes(settings: Partial<FootprintSettings>, ratio: number, slot: number, pan: number, sellBuyAlpha = 1, minutes: number | null = 5, chartType: 'candles' | 'bars' = 'candles'): { segs: RecSeg[]; dashes: number[][] } {
  const segs: RecSeg[] = [], dashes: number[][] = [], state: Record<string, unknown> = {}; let cur: [number, number] = [0, 0], sub: [number, number, number, number][] = [];
  const methods: Record<string, (...a: never[]) => unknown> = {
    measureText: (s: string) => ({ width: s.length * CHAR }), beginPath: () => { sub = []; }, moveTo: (x: number, y: number) => { cur = [x, y]; },
    lineTo: (x: number, y: number) => { sub.push([cur[0], cur[1], x, y]); cur = [x, y]; },
    setLineDash: (d: number[]) => { dashes.push([...d]); },
    stroke: () => { if (state.strokeStyle === p.poc) for (const [x1, y1, x2, y2] of sub) segs.push({ x1, y1, x2, y2 }); },
  };
  const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  const b: Bar = { ...bar, minutes: minutes === null ? undefined : minutes }, d = new FootprintData(); d.step = d.fine = 5; d.version = 1; d.bars = new Map([[T, b]]);
  const pw = slot * 3, view = new View({ t0: T - (0.5 + pan) * M5, t1: T + (2.5 - pan) * M5, p0: 60, p1: 160 });
  paintAt(ratio);
  try { paintCandleLevels(ctx, d, { barAlpha: 1, sellBuyAlpha, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, ...settings }, new CandleValueCache(), undefined, 0, chartType); } finally { paintAt(null); }
  return { segs, dashes };
}

test('number colours by-side on/off do not change the POC caps; numbers off keeps the full row outline', () => {
  for (const ratio of [1, 2, 3]) for (const slot of [108, 150]) for (const numbers of ['sides', 'neutral'] as const) {
    const a = recordStrokes({ text: 'split', candlePoc: true, numbers }, ratio, slot, 0.31);
    const b = recordStrokes({ text: 'split', candlePoc: true, numbers: numbers === 'sides' ? 'neutral' : 'sides' }, ratio, slot, 0.31);
    assert.deepEqual(a.segs, b.segs);
    assert.ok(a.segs.length > 0);
  }
  // With numbers not printed (sellBuyAlpha 0), split mode keeps the old full row outline around the column.
  const off = recordStrokes({ text: 'split', candlePoc: true }, 2, 150, 0.31, 0);
  assert.ok(off.segs.some(s => Math.abs(s.x1 - s.x2) < 1e-6) && off.segs.some(s => Math.abs(s.y1 - s.y2) < 1e-6), 'full rectangle outline');
});

test('an approximate candle has a distinct tidy POC cap form even with only candlePoc on (no bracket)', () => {
  for (const ratio of [1, 2, 3]) {
    const solid = recordStrokes({ text: 'split', candlePoc: true }, ratio, 120, 0.31);
    const approx = recordStrokes({ text: 'split', candlePoc: true }, ratio, 120, 0.31, 1, null);
    assert.notDeepEqual(approx.segs, solid.segs, `approximate POC differs at DPR ${ratio}`);
    const verticals = (r: { segs: RecSeg[] }) => r.segs.filter(s => Math.abs(s.x1 - s.x2) < 1e-6).sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);
    const sv = verticals(solid), av = verticals(approx);
    assert.ok(sv.length >= 2 && av.length >= sv.length + 2, `centred gap splits each cap vertical: solid ${sv.length}, approx ${av.length}`);
    // Each approximate cap has two colinear vertical pieces with a positive gap near the row middle; ticks stay solid (no dash list).
    const xs = [...new Set(av.map(s => Math.round(s.x1 * 1e6) / 1e6))];
    assert.ok(xs.length >= 2);
    for (const x of xs) {
      const pieces = av.filter(s => Math.abs(s.x1 - x) < 1e-6).sort((a, b) => a.y1 - b.y1);
      if (pieces.length < 2) continue;
      assert.ok(pieces[1]!.y1 - pieces[0]!.y2 > 0, 'positive centred vertical gap');
    }
    assert.equal(approx.dashes.some(d => d.length > 0), false, 'POC caps do not use ragged dashes');
  }
});

const fixturePath = path.resolve('tests/fixtures/rtb-footprint-poc-modes.json');
test('delta, total and none modes keep exactly their pre-change strokes', () => {
  const actual: Record<string, string> = {};
  for (const mode of ['delta', 'total', 'none'] as const) for (const ratio of [1, 2, 3]) for (const slot of [108, 150]) {
    const r = recordStrokes({ text: mode, candlePoc: true }, ratio, slot, 0.31);
    actual[`${mode}|${ratio}|${slot}`] = JSON.stringify(r.segs.map(s => [s.x1, s.y1, s.x2, s.y2].map(v => Math.round(v * 1e6) / 1e6)));
  }
  if (process.env.RTB_WRITE_POC_FIXTURE === '1') {
    fs.mkdirSync(path.dirname(fixturePath), { recursive: true });
    fs.writeFileSync(fixturePath, `${JSON.stringify(actual, null, 1)}\n`);
  }
  const expected = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as Record<string, string>;
  assert.deepEqual(actual, expected);
});

test('OHLC bars place the value-area bracket by the slimmer bars shape actually drawn', () => {
  const ratio = 2, slot = 220, pan = 0.31;
  const normal = recordStrokes({ candleValue: true }, ratio, slot, pan);
  const bars = recordStrokes({ candleValue: true }, ratio, slot, pan, 1, 5, 'bars');
  const spineX = (r: { segs: RecSeg[] }): number => Math.min(...r.segs.filter(s => Math.abs(s.x1 - s.x2) < 1e-6).map(s => s.x1));
  const nx = spineX(normal), bx = spineX(bars), mark = wickMost(ratio), layout = footprintLayout(slot);
  const pw = slot * 3, view = new View({ t0: T - (0.5 + pan) * M5, t1: T + (2.5 - pan) * M5, p0: 60, p1: 160 });
  const normalShape = candleShape(slot, ratio, Math.max(1, layout.body));
  const barsShape = candleShape(slot, ratio, Math.min(BAR_MOST_PX, Math.max(1, layout.body)));
  const centre = view.xOf(T, pw) + layout.candleCenter;
  const normalLeft = candleLeft(centre * ratio, normalShape), barsLeft = candleLeft(centre * ratio, barsShape);
  assert.ok(barsLeft > normalLeft + 2 * ratio, 'bars shape is slimmer and starts further right');
  assert.ok(bx > nx + 2, 'bracket moves with the bars shape');
  assert.ok(bx * ratio - mark / 2 + mark <= barsLeft - 1 + 1e-6, 'bars bracket keeps mark-width gap left of the bars body');
  assert.ok(nx * ratio - mark / 2 + mark <= normalLeft - 1 + 1e-6);
});

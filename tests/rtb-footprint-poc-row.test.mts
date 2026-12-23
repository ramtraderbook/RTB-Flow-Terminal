import test from 'node:test';
import assert from 'node:assert/strict';
import { paintCandleLevels, candleHalo } from '../src/app/footprint/candle-draw.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { FootprintData, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';

// Rewritten when the POC row line moved under the rows (owner's option B): paintCandleLevels fills only the gutter block and draws no
// stroke inside the number column; the thin horizontal row line is the underlay's, painted before the footprint rows.
const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), p = PALETTES.daylight!;
const data = new FootprintData(); data.step = data.fine = 5; data.version = 1;
data.bars = new Map([[T, { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 590_700, 174_500], [105, 174_500, 590_700]] } as Bar]]);

test('POC marks paint nothing filled inside the number column and no stroke there; the underlay draws the horizontal line in the POC row gap', () => {
  for (const text of ['split', 'delta', 'total', 'none'] as const) for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    const fills: { x: number; w: number }[] = [], strokes: { x1: number; y1: number; x2: number; y2: number; width: number }[] = [];
    const state: Record<string, unknown> = { lineWidth: 1 }; let cur: [number, number] = [0, 0];
    const methods: Record<string, (...a: never[]) => unknown> = {
      measureText: (s: string) => ({ width: s.length * 6.3 }), save: () => undefined, restore: () => undefined,
      setLineDash: () => undefined, beginPath: () => undefined, moveTo: (x: number, y: number) => { cur = [x, y]; },
      lineTo: (x: number, y: number) => { strokes.push({ x1: cur[0], y1: cur[1], x2: x, y2: y, width: Number(state.lineWidth) }); cur = [x, y]; },
      rect: () => undefined, clip: () => undefined, fill: () => undefined, strokeRect: () => undefined, fillText: () => undefined, strokeText: () => undefined,
      stroke: () => undefined,
      fillRect: (x: number, y: number, w: number, h: number) => { if (state.fillStyle === p.poc) fills.push({ x, w }); },
    };
    const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    const slot = 120, pw = slot * 3, ph = 280, view = new View({ t0: T - 0.5 * M5, t1: T + 2.5 * M5, p0: 60, p1: 160 });
    try {
      paintCandleLevels(ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, text, candlePoc: true }, new CandleValueCache());
      const layout = footprintLayout(slot), colLeft = view.xOf(T, pw) + layout.colLeft;
      assert.ok(fills.length > 0, 'block still drawn in the gutter');
      for (const f of fills) assert.ok(f.x + f.w <= colLeft + 1e-6, 'POC block stays left of the number column');
      assert.equal(strokes.length, 0, 'paintCandleLevels draws no stroke in the number column');
      assert.equal(candleHalo(p), p.panel);
    } finally { paintAt(null); }
  }
  // The underlay line is the horizontal stroke in the POC row's bottom gap, within this candle's column.
  paintAt(2);
  try {
    const under: { x1: number; y1: number; x2: number; y2: number; width: number }[] = [];
    const state: Record<string, unknown> = { lineWidth: 1 }; let cur: [number, number] = [0, 0];
    const methods: Record<string, (...a: never[]) => unknown> = {
      save: () => undefined, restore: () => undefined, setLineDash: () => undefined, beginPath: () => undefined,
      moveTo: (x: number, y: number) => { cur = [x, y]; }, lineTo: (x: number, y: number) => { under.push({ x1: cur[0], y1: cur[1], x2: x, y2: y, width: Number(state.lineWidth) }); cur = [x, y]; },
      stroke: () => undefined,
    };
    const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    const slot = 120, pw = slot * 3, ph = 280, view = new View({ t0: T - 0.5 * M5, t1: T + 2.5 * M5, p0: 60, p1: 160 });
    paintCandleUnderlay(ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache());
    assert.equal(under.length, 1, 'one horizontal underlay line');
    const layout = footprintLayout(slot), colLeft = view.xOf(T, pw) + layout.colLeft, colRight = colLeft + layout.colWidth;
    const ratio = 2;
    const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph)), yTop = view.yOf(100 + 5, ph), h = Math.max(1, rowPx - 1);
    const s = under[0]!;
    assert.ok(Math.abs(s.y1 - s.y2) < 1e-6, 'horizontal line');
    assert.ok(s.y1 >= yTop + h - 1 / ratio - 1e-6 && s.y1 <= yTop + rowPx + 1 / ratio + 1e-6, 'line in the bottom row gap, below the row');
    assert.ok(Math.min(s.x1, s.x2) >= colLeft - 1e-6 && Math.max(s.x1, s.x2) <= colRight + 1e-6, 'line within this candle column');
    assert.ok(s.x1 <= s.x2 && s.x2 - s.x1 > 1, 'line spans the column');
  } finally { paintAt(null); }
});

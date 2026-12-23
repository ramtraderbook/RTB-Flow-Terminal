import test from 'node:test';
import assert from 'node:assert/strict';
import { paintCandleLevels, candleHalo } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { FootprintData, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';

// Rewritten for the gutter-notch design: the old row-column POC outline/caps are gone. The notch is checked in
// tests/rtb-footprint-poc-notch.test.mts; this file keeps a single regression that nothing POC-coloured is painted inside the number column.
const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), p = PALETTES.daylight!;
const data = new FootprintData(); data.step = data.fine = 5; data.version = 1;
data.bars = new Map([[T, { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 590_700, 174_500], [105, 174_500, 590_700]] } as Bar]]);

test('the removed row-column POC forms paint nothing inside the row/number column', () => {
  for (const text of ['split', 'delta', 'total', 'none'] as const) for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    const fills: { x: number; w: number }[] = [];
    let strokeWithPoc = false;
    const state: Record<string, unknown> = {}; let cur: [number, number] = [0, 0];
    const methods: Record<string, (...a: never[]) => unknown> = {
      measureText: (s: string) => ({ width: s.length * 6.3 }), save: () => undefined, restore: () => undefined,
      setLineDash: () => undefined, beginPath: () => undefined, moveTo: (x: number, y: number) => { cur = [x, y]; }, lineTo: () => undefined,
      rect: () => undefined, clip: () => undefined, fill: () => undefined, strokeRect: () => undefined, fillText: () => undefined, strokeText: () => undefined,
      stroke: () => { if (state.strokeStyle === p.poc) strokeWithPoc = true; },
      fillRect: (x: number, y: number, w: number, h: number) => { if (state.fillStyle === p.poc) fills.push({ x, w }); },
    };
    const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    const slot = 120, pw = slot * 3, view = new View({ t0: T - 0.5 * M5, t1: T + 2.5 * M5, p0: 60, p1: 160 });
    try { paintCandleLevels(ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M5, view, pw, 280, p, { ...FOOTPRINT_DEFAULTS, text, candlePoc: true }, new CandleValueCache()); }
    finally { paintAt(null); }
    const layout = footprintLayout(slot), colLeft = view.xOf(T, pw) + layout.colLeft;
    assert.equal(strokeWithPoc, false, 'no POC stroke inside the row');
    assert.ok(fills.length > 0, 'notch still drawn in the gutter');
    for (const f of fills) assert.ok(f.x + f.w <= colLeft + 1e-6, 'POC fill stays left of the number column');
    assert.equal(candleHalo(p), p.panel);
  }
});

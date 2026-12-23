import test from 'node:test';
import assert from 'node:assert/strict';
import { FootprintData, FootprintLod, footprintLayout, visibilityFactor, type Bar } from '../src/app/panes/footprint.ts';
import { paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { candleBody, candleLeft, candleShape, wickMost } from '../src/app/candle-shape.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import type { CandleRow } from '../src/app/store.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), ph = 600, p = PALETTES.daylight!;
const bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[T, bar]]);

interface Line { x: number; width: number }
function strokes(settings: { candlePoc?: boolean; candleValue?: boolean }, pw: number, slot: number, ratio: number, pan: number): { verticals: Line[]; widths: number[]; blocks: { w: number; h: number }[]; bodyLeft: number } {
  const span = pw / slot * M5, t0 = T - (1 + pan) * M5, view = new View({ t0, t1: t0 + span, p0: 90, p1: 90 + ph / 14 * 5 });
  const candles: CandleRow[] = [];
  for (let t = T - 3 * M5; t < t0 + span + 3 * M5; t += M5) candles.push([t, 103, 118, 101, 112, 100]);
  const input = { enabled: true, hasData: true, widthCss: slot, rowHeightCss: 14, factor: visibilityFactor(candles, M5, view, pw, ph, 14, 5) }, lodOf = new FootprintLod();
  lodOf.step(0, input); lodOf.step(1_000, input);
  const lod = { ...lodOf.step(5_000, input), sellBuyAlpha: 0 }, verticals: Line[] = [], widths: number[] = [], blocks: { w: number; h: number }[] = [];
  const state: Record<string, unknown> = {}; let path: number[] = [], x = 0, y = 0;
  const methods: Record<string, (...a: number[]) => unknown> = {
    measureText: () => ({ width: 40 }), beginPath: () => { path = []; },
    moveTo: (a, b) => { x = a!; y = b!; }, lineTo: (a, b) => { if (a === x && b !== y) path.push(a!); x = a!; y = b!; },
    stroke: () => { if (state.strokeStyle !== p.poc || !path.length) return; const width = Number(state.lineWidth); widths.push(width); for (const at of path) verticals.push({ x: at, width }); },
    fillRect: (a: number, b: number, w: number, h: number) => { if (state.fillStyle === p.poc) blocks.push({ w, h }); },
  };
  const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  paintCandleLevels(ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, ...settings }, new CandleValueCache());
  const layout = footprintLayout(slot), normal = candleBody(slot), n = lod.narrowing, shape = candleShape(slot, ratio, normal + (Math.max(1, layout.body) - normal) * n);
  const mid = view.xOf(T + M5 / 2, pw), centre = mid + (view.xOf(T, pw) + layout.candleCenter - mid) * n;
  return { verticals, widths, blocks, bodyLeft: candleLeft(centre * ratio, shape) };
}
const each = (run: (pw: number, slot: number, ratio: number, pan: number) => void): void => {
  for (const [pw, ratio] of [[412, 3], [412, 2.625], [915, 3], [1900, 1], [1900, 2]] as const) {
    paintAt(ratio);
    try { for (const slot of [16, 20, 24, 30, 46, 60, 71, 84, 103, 120, 150]) for (let pan = 0; pan < 1; pan += 0.093) run(pw, slot, ratio, pan); } finally { paintAt(null); }
  }
};

test('at the narrowing the map settles on, the value area bracket is always drawn and always left of the body (S4)', () => {
  each((pw, slot, ratio, pan) => {
    const { verticals, bodyLeft } = strokes({ candleValue: true }, pw, slot, ratio, pan);
    assert.equal(verticals.length, 1, `one spine: ${pw}px slot ${slot} ratio ${ratio} pan ${pan}`);
    assert.ok(verticals[0]!.x * ratio < bodyLeft, `left of the body: ${pw}px slot ${slot} ratio ${ratio} pan ${pan}`);
  });
});

test('the marks are as thick as a candle\'s wick on every screen, never a third of a CSS pixel on a phone (S4, S10)', () => {
  each((pw, slot, ratio, pan) => {
    for (const settings of [{ candleValue: true }, { candlePoc: true }]) {
      const got = strokes(settings, pw, slot, ratio, pan);
      for (const width of got.widths) assert.ok(width * ratio >= wickMost(ratio) - 1e-6, `${JSON.stringify(settings)} ${(width * ratio).toFixed(2)} device px at ratio ${ratio}, slot ${slot}`);
      // The POC block now spans the row and is at least a wick wide in both dimensions (no 10-mark cap).
      for (const block of got.blocks) {
        assert.ok(block.w * ratio >= wickMost(ratio) - 1e-6, `POC block width ${(block.w * ratio).toFixed(2)} device px at ratio ${ratio}, slot ${slot}`);
        assert.ok(block.h * ratio >= wickMost(ratio) - 1e-6, `POC block height ${(block.h * ratio).toFixed(2)} device px at ratio ${ratio}, slot ${slot}`);
      }
    }
  });
});

test('the bracket keeps a wick\'s width of gap from the body where the footprint is whole, so its dashes read (S4, S10)', () => {
  each((pw, slot, ratio, pan) => {
    if (slot < 84) return;
    const { verticals: [spine], bodyLeft } = strokes({ candleValue: true }, pw, slot, ratio, pan);
    const gap = bodyLeft - (spine!.x + spine!.width / 2) * ratio;
    assert.ok(gap >= wickMost(ratio) - 1e-3, `gap ${gap.toFixed(2)} device px at ratio ${ratio}, slot ${slot}`);
  });
});

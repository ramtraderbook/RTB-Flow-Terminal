import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { paintCandleLevels, candleHalo, POC_ALPHA, LINE_ALPHA } from '../src/app/footprint/candle-draw.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, FootprintLod, footprintLayout, paintFootprint, visibilityFactor, FOOTPRINT_SETTLE_MS, type Bar } from '../src/app/panes/footprint.ts';
import { marksOf } from '../src/app/footprint/marks.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { wickMost } from '../src/app/candle-shape.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { setUnits } from '../src/app/units.ts';
import type { CandleRow } from '../src/app/store.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), p = PALETTES.daylight!;

type Seg = [number, number, number, number];
type Op =
  | { kind: 'stroke'; style: string; width: number; alpha: number; dash: number[]; cap: string; segs: Seg[] }
  | { kind: 'fill'; style: string; alpha: number; x: number; y: number; w: number; h: number };

interface Glyph { text: string; x0: number; x1: number; y0: number; y1: number; style: string }
interface Box { x0: number; y0: number; x1: number; y1: number; label: string }

/** A canvas context recording fills, strokes, glyph spans, venue badges and imbalance outlines. */
function recorder() {
  const ops: Op[] = [], glyphs: Glyph[] = [], badges: Box[] = [], outlines: Box[] = [];
  const state: Record<string, unknown> = {
    strokeStyle: '#000', fillStyle: '#000', lineWidth: 1, globalAlpha: 1, font: '10px sans-serif', textAlign: 'left', textBaseline: 'middle', lineJoin: 'miter', lineCap: 'butt',
  };
  let cur: [number, number] = [0, 0], pending: Seg[] = [], dash: number[] = [];
  const widthOf = (text: string): number => text.length * 6.32;
  const addText = (text: string, x: number, y: number): void => {
    const size = Number.parseFloat(/([0-9.]+)px/.exec(String(state.font))?.[1] ?? '10.5') || 10.5;
    const w = widthOf(text), align = String(state.textAlign), x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    glyphs.push({ text, x0, x1: x0 + w, y0: y - size / 2, y1: y + size / 2, style: String(state.fillStyle) });
  };
  const methods: Record<string, (...a: never[]) => unknown> = {
    measureText: (s: string) => ({ width: widthOf(s) }),
    beginPath: () => { pending = []; }, closePath: () => undefined,
    moveTo: (x: number, y: number) => { cur = [x, y]; }, lineTo: (x: number, y: number) => { pending.push([cur[0], cur[1], x, y]); cur = [x, y]; },
    setLineDash: (d: number[]) => { dash = [...d]; }, save: () => undefined, restore: () => undefined,
    rect: () => undefined, clip: () => undefined, fill: () => undefined, roundRect: () => undefined,
    stroke: () => { ops.push({ kind: 'stroke', style: String(state.strokeStyle), width: Number(state.lineWidth), alpha: Number(state.globalAlpha), dash: [...dash], cap: String(state.lineCap), segs: [...pending] }); },
    fillRect: (x: number, y: number, w: number, h: number) => { ops.push({ kind: 'fill', style: String(state.fillStyle), alpha: Number(state.globalAlpha), x, y, w, h }); },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      const lw = Number(state.lineWidth);
      outlines.push({ x0: x - lw / 2, y0: y - lw / 2, x1: x + w + lw / 2, y1: y + h + lw / 2, label: `outline ${state.strokeStyle}` });
    },
    fillText: (s: string, x: number, y: number) => addText(s, x, y), strokeText: (s: string, x: number, y: number) => addText(s, x, y),
    drawImage: (_img: unknown, x: number, y: number, w: number, h: number) => { badges.push({ x0: x, y0: y, x1: x + w, y1: y + h, label: 'badge' }); },
  };
  const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops, glyphs, badges, outlines };
}

const hline = (op: Op): boolean => op.kind === 'stroke' && op.segs.length > 0 && op.segs.every(s => Math.abs(s[1] - s[3]) < 1e-6);
const lineBox = (op: Extract<Op, { kind: 'stroke' }>): Box => {
  const xs = op.segs.flatMap(s => [s[0], s[2]]), ys = op.segs.flatMap(s => [s[1], s[3]]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys) - op.width / 2, y1: Math.max(...ys) + op.width / 2, label: 'line' };
};
const overlapArea = (a: Box, b: Box): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const overlapHeight = (a: Box, b: Box): number => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** A bar whose POC row (110) is flagged on its buy half, its neighbours balanced (no next-row outline), with venue pieces for badges. */
const rowBar = (t: number, minutes: number | null = 5): Bar => {
  const rows: Bar['rows'] = [[105, 10, 10], [110, 100, 10], [115, 10, 10]];
  return {
    t, minutes: minutes === null ? undefined : minutes, buyUsd: 110, sellUsd: 30, rows,
    parts: rows.map(([, buy, sell]) => [['binance:BTCUSDT:perp', buy * 0.6, sell * 0.6], ['bybit:BTCUSDT', buy * 0.4, sell * 0.4]] as [string, number, number][]),
  };
};

function dataOf(bars: Bar[]): FootprintData {
  const d = new FootprintData(); d.step = d.fine = 5; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b])); d.venueOrder = ['binance:BTCUSDT:perp', 'bybit:BTCUSDT'];
  return d;
}

function viewNow(slot: number, pw: number, ph = 420, pan = 0.31, p0 = 98): View {
  const span = pw * M5 / slot, t0 = T - (0.5 + pan) * M5;
  return new View({ t0, t1: t0 + span, p0, p1: p0 + ph / 14 * 5 });
}

function lodFor(view: View, pw: number, ph: number, slot: number, barAlpha = 1): ReturnType<FootprintLod['step']> {
  const candles: CandleRow[] = [];
  const span = view.t1 - view.t0;
  for (let t = Math.floor(view.t0 / M5) * M5 - 3 * M5; t <= view.t0 + span + 3 * M5; t += M5) candles.push([t, 103, 118, 101, 112, 100]);
  const input = { enabled: true, hasData: true, widthCss: slot, rowHeightCss: 14, factor: visibilityFactor(candles, M5, view, pw, ph, 14, 5) };
  const lodder = new FootprintLod(); lodder.step(0, input); lodder.step(1_000, input);
  return { ...lodder.step(5_000, input), barAlpha, sellBuyAlpha: 1 };
}

/** Minimal DOM for venue marks (their bitmap is cached after the first call). */
function withVenueDocument<T>(fn: () => T): T {
  const g = globalThis as { document?: unknown }, had = 'document' in g, old = g.document;
  const fakeCtx = new Proxy({} as Record<string, unknown>, { get: (t, k) => k in t ? t[String(k)] : () => undefined, set: (t, k, v) => { t[String(k)] = v; return true; } });
  g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx }) };
  try { return fn(); } finally { if (had) g.document = old; else delete g.document; }
}

function underlayRun(data: FootprintData, lod: ReturnType<FootprintLod['step']>, slot: number, view: View, pw: number, ph: number, settings: Partial<FootprintSettings> = {}, ratio = 1, sourceNow = T + M5 + FOOTPRINT_SETTLE_MS + 1): ReturnType<typeof recorder> {
  const r = recorder();
  paintAt(ratio);
  try {
    paintCandleUnderlay(r.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true, ...settings }, new CandleValueCache(), sourceNow);
  } finally { paintAt(null); }
  return r;
}

test('one POC block and one thin line per candle with volume, in every text mode, number colour and unit; the line is in the bottom gap, never on a glyph, badge or outline', () => {
  const modes = ['split', 'delta', 'total', 'none'] as const, numbers = ['sides', 'neutral'] as const, units = ['usd', 'coin'] as const;
  const ratios = [1, 1.25, 2, 2.625, 3], slots = [20, 46, 84, 120, 180], pans = [0, 0.31];
  const bar = rowBar(T);
  let glyphSeen = 0, badgeSeen = 0, outlineSeen = 0;
  withVenueDocument(() => {
    for (const ratio of ratios) for (const slot of slots) for (const pan of pans) {
      const pw = slot * 3, ph = 420, view = viewNow(slot, pw, ph, pan, 100), lod = lodFor(view, pw, ph, slot), data = dataOf([bar]);
      const marks = new Map([[T, marksOf(bar, 5, DEFAULT_STAT_OPTIONS)]]);
      const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph));
      const yTop = view.yOf(110 + 5, ph), h = Math.max(1, rowPx - 1), gapTop = yTop + h, slotBottom = yTop + rowPx;
      const layout = footprintLayout(slot), x = view.xOf(T, pw), colLeft = x + layout.colLeft, colRight = colLeft + layout.colWidth;
      for (const text of modes) for (const num of numbers) for (const unit of units) {
        setUnits(unit);
        try {
          paintAt(ratio);
          // Underlay first, then upstream rows, then our block/bracket: the real paint order.
          const both = recorder();
          paintCandleUnderlay(both.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, text, numbers: num, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
          paintFootprint(both.ctx, data, lod, '5m', view, pw, ph, p, undefined, { marks, settings: { ...FOOTPRINT_DEFAULTS, text, numbers: num } });
          paintCandleLevels(both.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, text, numbers: num, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
          const lines = both.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
          const blocks = both.ops.filter((o): o is Extract<Op, { kind: 'fill' }> => o.kind === 'fill' && o.style === p.poc);
          assert.equal(lines.length, 1, `one line at ${text}/${num}/${unit}/${slot}/${ratio}/${pan}`);
          const line = lines[0]!, box = lineBox(line);
          assert.ok(blocks.length >= 1, 'block drawn');
          assert.ok(Math.abs(line.width * ratio - wickMost(ratio)) < 1e-6, 'line thickness = wickMost(ratio) device px');
          assert.ok(Math.abs(line.alpha - LINE_ALPHA * Math.min(1, lod.barAlpha / 0.25)) < 1e-6, 'line alpha follows presence');
          assert.ok(box.x0 >= colLeft - 1e-6 && box.x1 <= colRight + 1e-6, `line within the column ${box.x0}..${box.x1} vs ${colLeft}..${colRight}`);
          assert.ok(Math.abs(box.y1 - slotBottom) < 1e-6, `line bottom on the row slot bottom ${box.y1} vs ${slotBottom}`);
          assert.ok(box.y0 >= gapTop - (wickMost(ratio) / ratio - 1) - 1e-6, 'line extends under the row by at most its stated thickness over the 1 CSS px gap');
          assert.ok(box.y1 <= slotBottom + 1e-6, 'never enters the row below');
          // The part of the line not covered by the POC row and row below rects stays at least one device pixel tall.
          const rowRect = { x0: colLeft, x1: colRight, y0: yTop, y1: yTop + h, label: 'row' };
          const belowRect = { x0: colLeft, x1: colRight, y0: slotBottom, y1: slotBottom + h, label: 'below' };
          const uncoveredCss = box.y1 - box.y0 - overlapHeight(box, rowRect) - overlapHeight(box, belowRect);
          assert.ok(uncoveredCss * ratio >= 1 - 1e-6, `>= 1 device px visible in gap: ${(uncoveredCss * ratio).toFixed(3)}`);
          for (const g of both.glyphs) { glyphSeen++; assert.equal(overlapArea(box, { ...g, label: g.text }), 0, `line crosses glyph "${g.text}"`); }
          for (const b of both.badges) { badgeSeen++; assert.equal(overlapArea(box, b), 0, 'line crosses a venue badge'); }
          // The line may tuck up to half a device pixel under the POC row's bar (and its bottom outline edge, painted after this underlay).
          const tuck = Math.max(0, wickMost(ratio) / ratio - 1);
          for (const o of both.outlines) { outlineSeen++; assert.ok(overlapHeight(box, o) <= tuck + 1e-6, `line overlaps an imbalance outline only in its under-bar tuck (${overlapHeight(box, o)} <= ${tuck})`); }
          for (const b of blocks) assert.ok((b.x + b.w) * ratio <= (colLeft + 1e-6) * ratio, 'block left of the number column');
        } finally { setUnits('usd'); }
      }
    }
  });
  assert.ok(glyphSeen > 0, 'number glyph spans were exercised');
  assert.ok(badgeSeen > 0, 'venue badges were exercised');
  assert.ok(outlineSeen > 0, 'diagonal imbalance outlines were exercised');
});

test('the line spans the candle column only; exact solid, approximate dashed with the bracket dash rule; chosen colour; no halo', () => {
  const slot = 120, pw = slot * 3, ph = 420, view = viewNow(slot, pw, ph, 0.31, 100), lod = lodFor(view, pw, ph, slot);
  const layout = footprintLayout(slot), x = view.xOf(T, pw), colLeft = x + layout.colLeft, colRight = colLeft + layout.colWidth;
  for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) {
    const exact = underlayRun(dataOf([rowBar(T, 5)]), lod, slot, view, pw, ph, {}, ratio);
    const approx = underlayRun(dataOf([rowBar(T, null)]), lod, slot, view, pw, ph, {}, ratio);
    const ex = exact.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
    const ap = approx.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
    assert.equal(ex.length, 1); assert.equal(ap.length, 1);
    assert.deepEqual(ex[0]!.dash, [], 'exact line solid');
    const mark = wickMost(ratio);
    assert.deepEqual(ap[0]!.dash.map(v => Math.round(v * ratio * 1e6) / 1e6), [3 * mark, 2 * mark], 'approx line uses the bracket dash rule (3 mark widths dash, 2 gap)');
    assert.equal(ap[0]!.cap, 'butt');
    for (const op of [ex[0]!, ap[0]!]) {
      const b = lineBox(op);
      assert.ok(Math.abs(b.x0 - colLeft) < 1e-6 && Math.abs(b.x1 - colRight) < 1e-6, 'spans its own column exactly');
      assert.ok(b.x1 <= colRight + 1e-6 && b.x0 >= colLeft - 1e-6, 'never spills out of the column');
    }
    assert.ok(!exact.ops.some(o => o.kind === 'fill' && o.style === candleHalo(p)), 'underlay draws no halo');
    assert.equal(exact.ops.filter(o => o.kind === 'fill').length, 0, 'underlay draws no block');
  }
  // Presence fade: alpha = LINE_ALPHA * clamp(barAlpha / 0.25, 0, 1), no line below the footprint gate.
  const faint = underlayRun(dataOf([rowBar(T)]), { ...lod, barAlpha: 0.125 }, slot, view, pw, ph, {}, 2);
  const faintLine = faint.ops.find((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && hline(o));
  assert.ok(faintLine && Math.abs(faintLine.alpha - LINE_ALPHA * 0.5) < 1e-6, 'line alpha follows footprint presence');
  const gated = underlayRun(dataOf([rowBar(T)]), { ...lod, barAlpha: 0.005 }, slot, view, pw, ph, {}, 2);
  assert.equal(gated.ops.length, 0, 'barAlpha at the footprint gate draws no underlay line (zero canvas calls)');
  // Chosen colour and no block or bracket here.
  const custom = underlayRun(dataOf([rowBar(T)]), lod, slot, view, pw, ph, { levelColor: '#12abef' }, 2);
  const line = custom.ops.find((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && hline(o));
  assert.ok(line && line.style === '#12abef', 'line uses the chosen candle-levels colour');
  // The next candle's column is strictly to the right; the line never reaches it.
  const nextX = view.xOf(T + M5, pw), nextColLeft = nextX + layout.colLeft;
  assert.ok(lineBox(line!).x1 < nextColLeft - 1e-6, 'never reaches the next candle column');
});

test('underline visibility sweep: rows 3-40 px, DPR 1-3 including fractional ratios, 10 vertical offsets; >= 1 device pixel visible in the gap, never into the row below, column width only', (t) => {
  const pw = 498, ph = 420, slot = 166, ratios = [1, 1.25, 1.5, 2, 2.625, 3];
  const offsets = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const layout = footprintLayout(slot), x = viewOfColX(), colLeft = x + layout.colLeft, colRight = colLeft + layout.colWidth;
  function viewOfColX(): number { const span = pw * M5 / slot, t0 = T - (0.5 + 0.31) * M5; return new View({ t0, t1: t0 + span, p0: 98, p1: 98 + 5 * ph / 3 }).xOf(T, pw); }
  const summary: string[] = [];
  for (const ratio of ratios) {
    let total = 0, minVisible = Infinity, failures = 0;
    for (let rowPx = 3; rowPx <= 40; rowPx++) for (const offset of offsets) {
      const priceSpan = 5 * ph / rowPx, shift = offset * priceSpan / ph, span = pw * M5 / slot, t0 = T - (0.5 + 0.31) * M5;
      const view = new View({ t0, t1: t0 + span, p0: 98 + shift, p1: 98 + priceSpan + shift });
      const bar = rowBar(T), data = dataOf([bar]);
      const lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
      const r = underlayRun(data, lod, slot, view, pw, ph, {}, ratio);
      const lines = r.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
      total++;
      assert.equal(lines.length, 1, `one line at ${rowPx}px DPR ${ratio} offset ${offset}`);
      const line = lines[0]!, box = lineBox(line);
      const pocLow = 110, yTop = view.yOf(pocLow + 5, ph), h = Math.max(1, rowPx - 1);
      const pocRect = { x0: colLeft, x1: colRight, y0: yTop, y1: yTop + h, label: 'poc' };
      const belowTop = view.yOf(pocLow, ph);
      const belowRect = { x0: colLeft, x1: colRight, y0: belowTop, y1: belowTop + h, label: 'below' };
      assert.ok(box.y0 >= pocRect.y0 - 1e-6 && box.y1 <= belowRect.y1 + 1e-6, 'line within the POC row slot');
      assert.ok(overlapHeight(box, belowRect) <= 1e-6 && box.y1 <= belowRect.y0 + 1e-6, `never enters the row below's painted rect at ${rowPx}px DPR ${ratio} offset ${offset}: ${box.y1} <= ${belowRect.y0}`);
      assert.ok(box.x0 >= colLeft - 1e-6 && box.x1 <= colRight + 1e-6, 'column width only');
      assert.ok(Math.abs(box.y1 - (yTop + rowPx)) < 1e-6, 'line bottom sits on the row slot bottom (gap bottom)');
      assert.ok(Math.abs(line.width * ratio - wickMost(ratio)) < 1e-6, 'thickness = wickMost(ratio) device px');
      const uncovered = (box.y1 - box.y0 - overlapHeight(box, pocRect) - overlapHeight(box, belowRect)) * ratio;
      if (uncovered < 1 - 1e-6) failures++;
      if (uncovered < minVisible) minVisible = uncovered;
      assert.ok(uncovered >= 1 - 1e-6, `visible ${uncovered.toFixed(4)} device px >= 1 at ${rowPx}px DPR ${ratio} offset ${offset}`);
    }
    summary.push(`DPR ${ratio}: ${total} cases, min visible ${minVisible.toFixed(3)} device px, failures ${failures}`);
  }
  t.diagnostic(summary.join('\n'));
});

test('rows under 2 CSS px have no line; the block remains; candlePoc off makes zero canvas calls and zero value work', () => {
  const slot = 120, pw = slot * 3, ph = 280, span = pw * M5 / slot, t0 = T - 0.5 * M5;
  const view = new View({ t0, t1: t0 + span, p0: 100, p1: 100 + 5 * ph / 1.5 });
  const data = dataOf([rowBar(T)]);
  const lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  for (const ratio of [1, 2, 3]) {
    const under = underlayRun(data, lod, slot, view, pw, ph, {}, ratio);
    assert.equal(under.ops.length, 0, `no line under 2 CSS px rows at DPR ${ratio}`);
    paintAt(ratio);
    try {
      const r = recorder();
      paintCandleLevels(r.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
      assert.equal(r.ops.filter(o => o.kind === 'stroke').length, 0, 'paintCandleLevels draws no line stroke');
      assert.ok(r.ops.some(o => o.kind === 'fill' && o.style === p.poc), 'block still drawn');
    } finally { paintAt(null); }
  }
  // Off: zero canvas calls and no value computation.
  let calls = 0;
  const cache = new CandleValueCache((b, step) => { calls++; return { poc: 100, pocLow: 100, val: 100, vah: 105 }; });
  const off = recorder();
  paintAt(2);
  try {
    paintCandleUnderlay(off.ctx, data, lod, M5, viewNow(slot, pw, ph), pw, ph, p, { ...FOOTPRINT_DEFAULTS }, cache);
  } finally { paintAt(null); }
  assert.equal(off.ops.length, 0, 'candlePoc off: zero canvas calls');
  assert.equal(calls, 0, 'candlePoc off: no value computation');
  // No candles with values: zero canvas calls.
  const empty = dataOf([]), r = underlayRun(empty, lod, slot, viewNow(slot, pw, ph), pw, ph);
  assert.equal(r.ops.length, 0, 'no values: zero canvas calls');
});

test('paintCandleLevels no longer draws any horizontal line; the underlay is called before the footprint rows and zones in heat-pane.ts', () => {
  const slot = 120, pw = slot * 3, ph = 420, view = viewNow(slot, pw, ph), lod = lodFor(view, pw, ph, slot);
  const data = dataOf([rowBar(T)]);
  paintAt(2);
  const r = recorder();
  try {
    paintCandleLevels(r.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
  } finally { paintAt(null); }
  assert.ok(r.ops.some(o => o.kind === 'fill' && o.style === p.poc), 'block still drawn');
  assert.equal(r.ops.filter(o => o.kind === 'stroke' && hline(o)).length, 0, 'paintCandleLevels draws no horizontal line');
  const hp = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(hp, /import \{ paintCandleUnderlay \} from '\.\.\/footprint\/candle-underlay\.ts'; \/\/ RTB:/);
  const under = hp.indexOf('paintCandleUnderlay('), seam = hp.indexOf('(footprintPainter(fp) ?? paintFootprint)('), runs = hp.indexOf('paintRuns(ctx,');
  assert.ok(under > 0, 'underlay call exists in heat-pane.ts');
  assert.ok(under < seam, 'underlay is called before the footprint rows are painted');
  assert.ok(runs < 0 || under < runs, 'underlay is called before zones/naked POC runs, so it never covers them');
  assert.equal((hp.match(/paintCandleUnderlay\(/g) ?? []).length, 1, 'one marked underlay call seam');
  assert.ok(hp.includes('paintCandleUnderlay(') && hp.includes('// RTB:'), 'marked RTB hook');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { paintCandleLevels, candleHalo, POC_ALPHA, LINE_ALPHA } from '../src/app/footprint/candle-draw.ts';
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
  | { kind: 'stroke'; style: string; width: number; alpha: number; dash: number[]; segs: Seg[] }
  | { kind: 'fill'; style: string; alpha: number; x: number; y: number; w: number; h: number };

interface Glyph { text: string; x0: number; x1: number; y0: number; y1: number; style: string }
interface Box { x0: number; y0: number; x1: number; y1: number; label: string }

/** A canvas context recording fills, strokes, glyph spans (the span model the earlier footprint tests use), venue badges and imbalance outlines. */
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
    stroke: () => { ops.push({ kind: 'stroke', style: String(state.strokeStyle), width: Number(state.lineWidth), alpha: Number(state.globalAlpha), dash: [...dash], segs: [...pending] }); },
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

/** A bar whose POC row (110) is flagged on its buy half, its neighbours balanced (no next-row outline), with venue pieces for badges. */
const rowBar = (t: number, minutes: number | null = 5): Bar => {
  const rows: Bar['rows'] = [[100, 10, 10], [105, 10, 10], [110, 100, 10], [115, 10, 10]];
  return {
    t, minutes: minutes === null ? undefined : minutes, buyUsd: 130, sellUsd: 40, rows,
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

let badgeSeen = 0, glyphSeen = 0, outlineSeen = 0;

test('one POC block and one thin line per candle with volume, in every text mode, number colour and unit; the line is in the bottom gap, never on a glyph, badge or outline', () => {
  const modes = ['split', 'delta', 'total', 'none'] as const, numbers = ['sides', 'neutral'] as const, units = ['usd', 'coin'] as const;
  const ratios = [1, 1.25, 2, 2.625, 3], slots = [20, 46, 84, 120, 180, 220], pans = [0, 0.31];
  const bar = rowBar(T);
  withVenueDocument(() => {
    for (const ratio of ratios) for (const slot of slots) for (const pan of pans) {
      const pw = slot * 3, ph = 420, view = viewNow(slot, pw, ph, pan, 100), lod = lodFor(view, pw, ph, slot), data = dataOf([bar]);
      const marks = new Map([[T, marksOf(bar, 5, DEFAULT_STAT_OPTIONS)]]);
      const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph));
      const yTop = view.yOf(110 + 5, ph), h = Math.max(1, rowPx - 1), gapTop = yTop + h, gapBottom = yTop + rowPx;
      const layout = footprintLayout(slot), x = view.xOf(T, pw), colLeft = x + layout.colLeft, colRight = colLeft + layout.colWidth;
      for (const text of modes) for (const num of numbers) for (const unit of units) {
        setUnits(unit);
        try {
          paintAt(ratio);
          const upstream = recorder(), drawn = recorder();
          paintFootprint(upstream.ctx, data, lod, '5m', view, pw, ph, p, undefined, { marks, settings: { ...FOOTPRINT_DEFAULTS, text, numbers: num } });
          paintCandleLevels(drawn.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, text, numbers: num, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
          const lines = drawn.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
          const blocks = drawn.ops.filter((o): o is Extract<Op, { kind: 'fill' }> => o.kind === 'fill' && o.style === p.poc);
          assert.equal(lines.length, 1, `one line at ${text}/${num}/${unit}/${slot}/${ratio}/${pan}`);
          const line = lines[0]!, box = lineBox(line);
          assert.ok(blocks.length >= 1, 'block drawn');
          assert.ok(Math.abs(line.width * ratio - Math.min(wickMost(ratio), Math.floor(ratio))) < 1e-6, 'line thickness = min(wickMost, floor(gap)) on whole device pixels');
          assert.ok(Math.abs(line.alpha - LINE_ALPHA * Math.min(1, lod.barAlpha / 0.25)) < 1e-6, 'line alpha follows presence');
          assert.ok(box.x0 >= colLeft - 1 / ratio - 1e-6 && box.x1 <= colRight + 1e-6, `line within the column ${box.x0}..${box.x1} vs ${colLeft}..${colRight}`);
          assert.ok(box.y0 >= gapTop - 1e-6, `line starts at the row bottom gap: ${box.y0} >= ${gapTop}`);
          assert.ok(box.y1 <= gapBottom + 1 / ratio + 1e-6, `line stays in the sheet's row gap within pixel rounding: ${box.y1} <= ${gapBottom} + 1/ratio`);
          assert.ok(box.y1 - box.y0 <= 1 + 1e-6, 'line no thicker than the 1 CSS px gap');
          // Device alignment: both ends and thickness whole device pixels.
          for (const v of [box.x0, box.x1, line.width, box.y0, box.y1]) assert.ok(Math.abs(v * ratio - Math.round(v * ratio)) < 1e-5, `whole device pixels: ${v}`);
          const glyphs = [...upstream.glyphs]; glyphSeen += glyphs.length;
          for (const g of glyphs) assert.equal(overlapArea(box, { ...g, label: g.text }), 0, `line crosses glyph "${g.text}" at ${text}/${num}/${unit}/${slot}/${ratio}/${pan}`);
          for (const b of upstream.badges) { badgeSeen++; assert.equal(overlapArea(box, b), 0, `line crosses a venue badge at ${text}/${unit}/${slot}/${ratio}/${pan}`); }
          for (const o of upstream.outlines) { outlineSeen++; assert.equal(overlapArea(box, o), 0, `line crosses imbalance outline at ${text}/${slot}/${ratio}/${pan}`); }
          // One block, left of the body and clear of the next column's gutter: never over the previous or next candle's bracket.
          for (const b of blocks) {
            const right = (b.x + b.w) * ratio;
            assert.ok(right <= (colLeft + 1e-6) * ratio, 'block left of the number column');
          }
        } finally { setUnits('usd'); }
      }
    }
  });
  assert.ok(glyphSeen > 0, 'number glyph spans were exercised');
  assert.ok(badgeSeen > 0, 'venue badges were exercised');
  assert.ok(outlineSeen > 0, 'diagonal imbalance outlines were exercised');
});

test('the line spans the candle column only, never the previous or next column; exact solid, approximate dashed with the bracket dash rule', () => {
  const slot = 120, pw = slot * 3, ph = 420, view = viewNow(slot, pw, ph, 0.31, 100), lod = lodFor(view, pw, ph, slot);
  const layout = footprintLayout(slot), x = view.xOf(T, pw), colLeft = x + layout.colLeft, colRight = colLeft + layout.colWidth;
  for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    try {
      const exact = recorder(), approx = recorder(), data = dataOf([rowBar(T, 5)]);
      paintCandleLevels(exact.ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
      const approxData = dataOf([rowBar(T, null)]);
      paintCandleLevels(approx.ctx, approxData, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
      const ex = exact.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
      const ap = approx.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
      assert.equal(ex.length, 1); assert.equal(ap.length, 1);
      assert.deepEqual(ex[0]!.dash, [], 'exact line solid');
      const mark = wickMost(ratio);
      assert.deepEqual(ap[0]!.dash.map(v => Math.round(v * ratio * 1e6) / 1e6), [3 * mark, 2 * mark], 'approx line uses the bracket dash rule (3 mark widths dash, 2 gap)');
      for (const op of [ex[0]!, ap[0]!]) {
        const b = lineBox(op);
        assert.ok(b.x0 >= colLeft - 1 / ratio - 1e-6 && b.x0 <= colRight + 1e-6, 'starts in this column');
        assert.ok(b.x1 <= colRight + 1e-6 && b.x1 > colLeft, 'ends in this column, short of the next candle gutter');
      }
      // Next candle's gutter (its block and bracket) is strictly to the right.
      const nextX = view.xOf(T + M5, pw), nextColLeft = nextX + layout.colLeft;
      assert.ok(lineBox(ex[0]!).x1 < nextColLeft - 1e-6, 'never reaches the next candle column');
      assert.ok(lineBox(ex[0]!).x0 > x - layout.colLeft, 'never left of its own column');
    } finally { paintAt(null); }
  }
});

test('rows under 2 CSS px have no line; the block remains; both switches off makes zero canvas calls', () => {
  const slot = 120, pw = slot * 3, ph = 280, span = pw * M5 / slot, t0 = T - 0.5 * M5;
  const view = new View({ t0, t1: t0 + span, p0: 100, p1: 100 + 5 * ph / 1.5 });
  const data = dataOf([rowBar(T)]);
  for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    try {
      const r = recorder();
      paintCandleLevels(r.ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
      assert.equal(r.ops.filter(o => o.kind === 'stroke' && o.style === p.poc).length, 0, `no line under 2 CSS px rows at DPR ${ratio}`);
      assert.ok(r.ops.some(o => o.kind === 'fill' && o.style === p.poc), 'block still drawn');
    } finally { paintAt(null); }
  }
  const off = recorder();
  paintAt(2);
  try {
    paintCandleLevels(off.ctx, data, lodFor(viewNow(slot, pw, ph), pw, ph, slot), M5, viewNow(slot, pw, ph), pw, ph, p, { ...FOOTPRINT_DEFAULTS }, new CandleValueCache());
    assert.equal(off.ops.length, 0, 'both switches off: zero canvas calls');
  } finally { paintAt(null); }
});

test('a fractionally positioned underline stays wholly above the next row', () => {
  const pw = 498, ph = 420, slot = 166;
  const fractional = viewNow(slot, pw, ph); // row bottom at 386.4 CSS px: fractional on the device grid
  const rowTop = fractional.yOf(110 + 5, ph), rowBottom = fractional.yOf(110, ph);
  const h = Math.max(1, Math.abs(fractional.yOf(0, ph) - fractional.yOf(5, ph)) - 1);
  for (const ratio of [1, 1.25, 2, 2.625, 3]) {
    paintAt(ratio);
    try {
      const drawn = recorder();
      paintCandleLevels(drawn.ctx, dataOf([rowBar(T)]), lodFor(fractional, pw, ph, slot), M5, fractional, pw, ph, p,
        { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
      const lines = drawn.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
      assert.ok(drawn.ops.some(o => o.kind === 'fill' && o.style === p.poc), 'the block still marks the row');
      const topDev = Math.ceil((rowTop + h) * ratio - 1e-9), bottomDev = Math.floor(rowBottom * ratio + 1e-9);
      const expected = Math.min(wickMost(ratio), bottomDev - topDev);
      assert.equal(lines.length, expected >= 1 ? 1 : 0, `DPR ${ratio}: ${expected} whole device pixels in the gap`);
      if (lines.length) {
        const box = lineBox(lines[0]!);
        assert.ok(box.y0 >= rowTop + h - 1e-6, `DPR ${ratio}: starts at the painted bar's bottom`);
        assert.ok(box.y1 <= rowBottom + 1e-6, `DPR ${ratio}: stays above the next row's slot (${box.y1} <= ${rowBottom})`);
        assert.ok(Math.abs(lines[0]!.width * ratio - expected) < 1e-6, `DPR ${ratio}: thickness uses the whole pixels available`);
      }
      if (ratio === 2) { assert.equal(lines.length, 1); assert.ok(Math.abs(lines[0]!.width * ratio - 1) < 1e-6, 'old code drew two device pixels into the next row'); }
      if (ratio === 1) assert.equal(lines.length, 0, 'a fractional 1 px gap at DPR 1 holds no whole device pixel');
    } finally { paintAt(null); }
  }
  // Aligned DPR 1 (the row bottom falls on the device grid): the line is present and wholly inside the gap.
  const aligned = viewNow(slot, pw, ph, 0.31, 100);
  paintAt(1);
  try {
    const drawn = recorder();
    paintCandleLevels(drawn.ctx, dataOf([rowBar(T)]), lodFor(aligned, pw, ph, slot), M5, aligned, pw, ph, p,
      { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
    const lines = drawn.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
    const line = lines[0];
    assert.ok(line, 'line drawn when the gap aligns');
    assert.ok(lineBox(line).y1 <= aligned.yOf(110, ph) + 1e-6);
  } finally { paintAt(null); }
});

test('underline sweep: rows 3-20 px, DPR 1 to 3, fractional vertical offsets; the line is wholly in the POC row gap or absent', (t) => {
  const pw = 498, ph = 420, slot = 166, ratios = [1, 1.25, 2, 2.625, 3];
  const offsets = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const summary: string[] = [];
  for (const ratio of ratios) {
    let total = 0, absent = 0;
    const byRow: string[] = [];
    for (let rowPx = 3; rowPx <= 20; rowPx++) {
      let rowAbsent = 0, rowTotal = 0;
      for (const offset of offsets) {
        const priceSpan = 5 * ph / rowPx, shift = offset * priceSpan / ph;
        const span = pw * M5 / slot, t0 = T - (0.5 + 0.31) * M5;
        const view = new View({ t0, t1: t0 + span, p0: 98 + shift, p1: 98 + priceSpan + shift });
        const h = Math.max(1, Math.abs(view.yOf(0, ph) - view.yOf(5, ph)) - 1);
        const rowTop = view.yOf(110 + 5, ph), rowBottom = view.yOf(110, ph);
        const layout = footprintLayout(slot), x = view.xOf(T, pw);
        const colLeft = x + layout.colLeft, colRight = colLeft + layout.colWidth;
        paintAt(ratio);
        try {
          const drawn = recorder();
          paintCandleLevels(drawn.ctx, dataOf([rowBar(T)]), lodFor(view, pw, ph, slot), M5, view, pw, ph, p,
            { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
          assert.ok(drawn.ops.some(o => o.kind === 'fill' && o.style === p.poc), `block drawn at ${rowPx}px DPR ${ratio} offset ${offset}`);
          const lines = drawn.ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.kind === 'stroke' && o.style === p.poc && hline(o));
          assert.ok(lines.length <= 1, `at most one line at ${rowPx}px DPR ${ratio}`);
          total++; rowTotal++;
          if (!lines.length) { absent++; rowAbsent++; }
          else {
            const line = lines[0]!, box = lineBox(line);
            assert.ok(box.y0 >= rowTop + h - 1e-6, `line top ${box.y0} inside gap start ${rowTop + h} at ${rowPx}px DPR ${ratio}`);
            assert.ok(box.y1 <= rowBottom + 1e-6, `line bottom ${box.y1} <= next row slot ${rowBottom} at ${rowPx}px DPR ${ratio}`);
            for (const v of [box.y0, box.y1, line.width]) assert.ok(Math.abs(v * ratio - Math.round(v * ratio)) < 1e-5, `whole device pixels at ${rowPx}px DPR ${ratio}: ${v}`);
            assert.ok(line.width * ratio <= wickMost(ratio) + 1e-6, 'never wider than a wick');
            assert.ok(box.x0 >= colLeft - 1 / ratio - 1e-6 && box.x1 <= colRight + 1e-6, 'stays in its candle column');
          }
        } finally { paintAt(null); }
      }
      byRow.push(`${rowPx}px:${rowAbsent}/${rowTotal}`);
    }
    summary.push(`DPR ${ratio}: absent ${absent}/${total} (rows ${byRow.join(' ')})`);
  }
  t.diagnostic(summary.join('\n'));
});

test('halo and mark presence, block size: no 10-mark cap, target 6 marks wide where the gutter allows', () => {
  const slot = 220, pw = slot * 3, ph = 420, view = viewNow(slot, pw, ph), lod = lodFor(view, pw, ph, slot);
  for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    try {
      const r = recorder();
      paintCandleLevels(r.ctx, dataOf([rowBar(T)]), lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + M5 + FOOTPRINT_SETTLE_MS + 1);
      const blocks = r.ops.filter((o): o is Extract<Op, { kind: 'fill' }> => o.kind === 'fill' && o.style === p.poc);
      const halos = r.ops.filter((o): o is Extract<Op, { kind: 'fill' }> => o.kind === 'fill' && o.style === candleHalo(p));
      assert.equal(blocks.length, 1); assert.equal(halos.length, 1);
      const wDev = blocks[0]!.w * ratio, hDev = blocks[0]!.h * ratio, mark = wickMost(ratio), rowDev = Math.max(1, Math.floor(Math.abs(view.yOf(0, ph) - view.yOf(5, ph)) * ratio));
      assert.ok(Math.abs(wDev - 6 * mark) < 1e-6, `target width 6 marks (${wDev} vs ${6 * mark})`);
      assert.ok(Math.abs(hDev - Math.max(1, rowDev - 2)) < 1e-6, `height rowDev - 2 without cap (${hDev} vs ${rowDev - 2})`);
      if (ratio === 3) assert.ok(hDev > 10 * mark, 'old 10-mark cap is gone');
      assert.equal(blocks[0]!.alpha, POC_ALPHA, 'full-presence block alpha');
      assert.equal(halos[0]!.alpha, 1, 'full-presence halo alpha');
      // Halo at least one device pixel wider on every side of the block.
      const halo = halos[0]!;
      assert.ok(halo.x * ratio <= blocks[0]!.x * ratio - 1 + 1e-6 && halo.y * ratio <= blocks[0]!.y * ratio - 1 + 1e-6 && (halo.x + halo.w) * ratio >= (blocks[0]!.x + blocks[0]!.w) * ratio + 1 - 1e-6 && (halo.y + halo.h) * ratio >= (blocks[0]!.y + blocks[0]!.h) * ratio + 1 - 1e-6);
      // Two passes: every halo before every mark.
      const firstMark = r.ops.findIndex(o => o.style === p.poc);
      assert.ok(r.ops.every((o, i) => o.style !== candleHalo(p) || i < firstMark), 'halos before marks');
    } finally { paintAt(null); }
  }
});

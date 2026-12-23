import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { paintCandleLevels, candleHalo } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, FootprintLod, footprintLayout, visibilityFactor, type Bar } from '../src/app/panes/footprint.ts';
import { candleBody, candleLeft, candleShape, wickMost } from '../src/app/candle-shape.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { valueOf } from '../src/app/footprint/value.ts';
import { setUnits } from '../src/app/units.ts';
import type { CandleRow } from '../src/app/store.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), p = PALETTES.daylight!, CHAR = 6.3;
type Seg = [number, number, number, number];
type Op =
  | { kind: 'stroke'; role: 'halo' | 'mark' | 'other'; width: number; alpha: number; dash: number[]; segs: Seg[] }
  | { kind: 'fill'; role: 'halo' | 'mark' | 'other'; alpha: number; x: number; y: number; w: number; h: number };

function recorder(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [], state: Record<string, unknown> = { strokeStyle: '#000', fillStyle: '#000', lineWidth: 1, globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle' };
  let cur: [number, number] = [0, 0], pending: Seg[] = [], dash: number[] = [];
  const role = (style: unknown): Op['role'] => style === p.poc ? 'mark' : style === candleHalo(p) ? 'halo' : 'other';
  const methods: Record<string, (...a: never[]) => unknown> = {
    measureText: (s: string) => ({ width: s.length * CHAR }),
    beginPath: () => { pending = []; }, moveTo: (x: number, y: number) => { cur = [x, y]; },
    lineTo: (x: number, y: number) => { pending.push([cur[0], cur[1], x, y]); cur = [x, y]; },
    setLineDash: (d: number[]) => { dash = [...d]; }, save: () => undefined, restore: () => undefined, rect: () => undefined, clip: () => undefined,
    fill: () => undefined, strokeRect: () => undefined, fillText: () => undefined, strokeText: () => undefined,
    stroke: () => { ops.push({ kind: 'stroke', role: role(state.strokeStyle), width: Number(state.lineWidth), alpha: Number(state.globalAlpha), dash: [...dash], segs: [...pending] }); },
    fillRect: (x: number, y: number, w: number, h: number) => { ops.push({ kind: 'fill', role: role(state.fillStyle), alpha: Number(state.globalAlpha), x, y, w, h }); },
  };
  const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops };
}
const dataOf = (bars: Bar[]): FootprintData => { const d = new FootprintData(); d.step = d.fine = 5; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b])); return d; };
const bar = (t: number, minutes: number | null = 5, rows: Bar['rows'] = [[100, 0.62, 0.00456], [105, 0.000123, 0.5], [110, 1.2, 0.7]]): Bar => ({ t, minutes: minutes === null ? undefined : minutes, buyUsd: 0, sellUsd: 0, rows });
const viewOf = (slot: number, pan = 0.31, ph = 280): View => { const t0 = T - (0.5 + pan) * M5; return new View({ t0, t1: t0 + 3 * M5, p0: 60, p1: 60 + ph / 14 * 5 }); };

function run(settings: Partial<FootprintSettings>, ratio: number, slot: number, opts: { pan?: number; ph?: number; bars?: Bar[]; chartType?: 'candles' | 'bars'; lod?: { barAlpha?: number; sellBuyAlpha?: number; narrowing?: number } } = {}): { ops: Op[]; view: View; slot: number; ph: number; lod: ReturnType<FootprintLod['step']> } {
  const { ops, ctx } = recorder(), ph = opts.ph ?? 280, view = viewOf(slot, opts.pan ?? 0.31, ph), base = opts.bars ?? [bar(T)];
  const d = dataOf(base), pw = slot * 3;
  const candles: CandleRow[] = [];
  for (let t = Math.floor(view.t0 / M5) * M5 - 3 * M5; t <= view.t1 + 3 * M5; t += M5) candles.push([t, 103, 118, 101, 112, 100]);
  const input = { enabled: true, hasData: true, widthCss: slot, rowHeightCss: 14, factor: visibilityFactor(candles, M5, view, pw, ph, 14, 5) }, lodOf = new FootprintLod();
  lodOf.step(0, input); lodOf.step(1_000, input);
  const settled = lodOf.step(5_000, input);
  const lod = { ...settled, ...(opts.lod?.narrowing === undefined ? {} : { narrowing: opts.lod.narrowing }), ...(opts.lod?.barAlpha === undefined ? {} : { barAlpha: opts.lod.barAlpha }), sellBuyAlpha: opts.lod?.sellBuyAlpha ?? 1 };
  paintAt(ratio);
  try { paintCandleLevels(ctx, d, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, ...settings }, new CandleValueCache(), undefined, 0, opts.chartType ?? 'candles'); }
  finally { paintAt(null); }
  return { ops, view, slot, ph, lod };
}
const marksOfOps = (ops: Op[]): Op[] => ops.filter(o => o.role === 'mark');
const fillsMark = (ops: Op[]) => ops.filter((o): o is Extract<Op, { kind: 'fill' }> => o.role === 'mark' && o.kind === 'fill');
const strokesMark = (ops: Op[]) => ops.filter((o): o is Extract<Op, { kind: 'stroke' }> => o.role === 'mark' && o.kind === 'stroke');
const sig = (ops: Op[]): string => JSON.stringify(marksOfOps(ops).map(o => o.kind === 'fill' ? [o.kind, o.x, o.y, o.w, o.h].map(v => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v) : [o.kind, o.width, o.dash, o.segs.map(s => s.map(v => Math.round(v * 1e6) / 1e6))]));

test('POC notch is identical across every text mode, number colour and dollar/coin units with long numbers', () => {
  const modes = ['split', 'delta', 'total', 'none'] as const, numbers = ['sides', 'neutral'] as const, units = ['usd', 'coin'] as const;
  for (const ratio of [1, 1.25, 2, 2.625, 3]) for (const slot of [20, 24, 32, 46, 60, 84, 108, 120, 150, 220]) {
    let reference = '';
    for (const text of modes) for (const num of numbers) for (const unit of units) {
      setUnits(unit);
      try {
        const { ops } = run({ text, numbers: num, candlePoc: true }, ratio, slot, { lod: { sellBuyAlpha: 1 } });
        const s = sig(ops);
        if (!reference) reference = s; else assert.equal(s, reference, `${text}/${num}/${unit} at slot ${slot} ratio ${ratio}`);
      } finally { setUnits('usd'); }
    }
    assert.ok(JSON.parse(reference).length > 0, `notch drawn at slot ${slot} ratio ${ratio}`);
  }
});

test('one notch per visible candle with volume, wholly in the left gutter on whole device pixels at the POC row middle', () => {
  for (const ratio of [1, 1.25, 2, 2.625, 3]) for (const slot of [20, 32, 60, 84, 108, 150, 220]) {
    const { ops, view, lod } = run({ candlePoc: true }, ratio, slot);
    const marks = fillsMark(ops), halos = ops.filter((o): o is Extract<Op, { kind: 'fill' }> => o.role === 'halo' && o.kind === 'fill');
    assert.equal(marks.length, 1, `one solid notch at slot ${slot} ratio ${ratio}`);
    const m = marks[0]!, layout = footprintLayout(slot), x = view.xOf(T, slot * 3), normal = candleBody(slot), n = lod.narrowing;
    const shape = candleShape(slot, ratio, normal + (Math.max(1, layout.body) - normal) * n);
    const midX = view.xOf(T + M5 / 2, slot * 3), centre = midX + (x + layout.candleCenter - midX) * n;
    const bodyLeftDev = candleLeft(centre * ratio, shape), colLeftDev = (x + layout.colLeft) * ratio;
    for (const o of [m, ...halos]) {
      for (const v of [o.x, o.y, o.w, o.h]) assert.ok(Math.abs(v * ratio - Math.round(v * ratio)) < 1e-6, `device aligned ${JSON.stringify(o)} at ${ratio}`);
    }
    const right = (m.x + m.w) * ratio, leftPx = m.x * ratio;
    assert.ok(right <= bodyLeftDev + 1e-6, `notch left of body: ${right} <= ${bodyLeftDev}`);
    assert.ok(right <= colLeftDev + 1e-6, 'notch not inside number/bar column');
    const prevColRight = (x - slot * 0.02) * ratio;
    if (slot >= 84) assert.ok(leftPx >= prevColRight - 1e-6, `clear of previous column at slot ${slot}`);
    const poc = valueOf(bar(T), 5)!, rowTop = view.yOf(poc.pocLow + 5, 280) * ratio, rowBottom = view.yOf(poc.pocLow, 280) * ratio, mid = (rowTop + rowBottom) / 2;
    assert.ok(Math.abs((m.y + m.h / 2) * ratio - mid) <= 0.51, 'centred on POC row middle');
    const wick = wickMost(ratio), mark = m.w * ratio, height = m.h * ratio, rowDev = Math.floor(Math.abs(rowBottom - rowTop));
    assert.ok(Math.abs(height - Math.max(1, rowDev - 2)) <= 0.51, 'height is row less 2 device px, no 10-mark cap');
    assert.ok(mark >= wick - 1e-6 && height >= 1 - 1e-6, 'at least wickMost wide and one pixel tall');
    assert.ok(mark <= 6 * wick + 1e-6, 'block width target 6 marks');
  }
});

test('two passes: all halos first, then all marks, across three neighbouring candles and both switches', () => {
  for (const ratio of [1, 2, 3]) for (const slot of [108, 120, 150]) {
    const bars = [bar(T), bar(T + M5), bar(T + 2 * M5)];
    const { ops } = run({ candlePoc: true, candleValue: true }, ratio, slot, { bars });
    const firstMark = ops.findIndex(o => o.role === 'mark');
    assert.ok(firstMark > 0, 'marks exist');
    assert.ok(ops.every((o, i) => o.role !== 'halo' || i < firstMark), `no halo after first mark at slot ${slot} ratio ${ratio}`);
    assert.ok(fillsMark(ops).length >= 3 && strokesMark(ops).length >= 3, 'notches and brackets');
  }
});

test('a busier candle off screen changes nothing', () => {
  const visible = [bar(T), bar(T + M5)];
  const off: Bar = { ...bar(T + 20 * M5, 5, [[100, 9e9, 9e9], [105, 8e9, 8e9]]), parts: [[['binance:BTCUSDT:perp', 1, 1]], [['bybit:BTCUSDT', 1, 1]]] };
  const a = run({ candlePoc: true, candleValue: true }, 2, 120, { bars: visible });
  const b = run({ candlePoc: true, candleValue: true }, 2, 120, { bars: [...visible, off] });
  assert.deepEqual(sig(b.ops), sig(a.ops));
});

test('approximate notch is hollow (or centred-gap split when too narrow), unmistakable at DPR 1-3 and 12/14 px rows', () => {
  for (const ratio of [1, 1.25, 2, 2.625, 3]) for (const ph of [240, 280]) for (const slot of [84, 120, 150, 220]) {
    const exact = fillsMark(run({ candlePoc: true }, ratio, slot, { ph }).ops);
    const approx = fillsMark(run({ candlePoc: true }, ratio, slot, { ph, bars: [bar(T, null)] }).ops);
    assert.equal(exact.length, 1, 'solid notch one block');
    assert.ok(approx.length >= 2, `approximate notch has border/gap form at ${ratio}/${slot}`);
    assert.notDeepEqual(approx, exact);
    const e = exact[0]!;
    const eb = { x: e.x, y: e.y, w: e.w, h: e.h };
    const bad = approx.some(a => a.x === eb.x && a.y === eb.y && a.w === eb.w && a.h === eb.h);
    assert.equal(bad, false, 'approx is not one full solid block');
    for (const a of approx) assert.ok(a.x >= eb.x - 1e-6 && a.x + a.w <= eb.x + eb.w + 1e-6 && a.y >= eb.y - 1e-6 && a.y + a.h <= eb.y + eb.h + 1e-6, 'approx pieces inside notch');
  }
  // Only candlePoc on: the approximate sign exists without any bracket.
  const only = run({ candlePoc: true }, 2, 120, { bars: [bar(T, null)] });
  assert.ok(fillsMark(only.ops).length >= 2 && strokesMark(only.ops).every(s => s.segs.every(g => Math.abs(g[1] - g[3]) < 1e-6)), 'approximate block and dashed line, no bracket spine');
});

test('notch is thicker than a bracket tick by the stated factor and >= wickMost in both dimensions; switch combinations', () => {
  for (const ratio of [1, 2, 3]) {
    const both = run({ candlePoc: true, candleValue: true }, ratio, 220);
    const notch = fillsMark(both.ops)[0]!, strokes = strokesMark(both.ops);
    assert.ok(strokes.length >= 1 && strokes[0]!.width * ratio >= wickMost(ratio) - 1e-6);
    const tickLengths = strokes.flatMap(s => s.segs.filter(g => Math.abs(g[1] - g[3]) < 1e-6 && Math.abs(g[2] - g[0]) * ratio <= 3 * wickMost(ratio) + 1e-2).map(g => Math.abs(g[2] - g[0]) * ratio));
    const maxTick = Math.max(0, ...tickLengths), w = notch.w * ratio, h = notch.h * ratio;
    assert.ok(w >= 4 * wickMost(ratio) - 1e-2, `width target 6 marks (was 3): ${w}`);
    assert.ok(w <= 6 * wickMost(ratio) + 1e-2, `width never past 6 marks: ${w}`);
    assert.ok(h >= 3 * wickMost(ratio) - 1e-2, `height >= 3 marks: ${h}`);
    assert.ok(w >= Math.min(maxTick, 6 * wickMost(ratio)) - 1e-2);
    // spine passes through the notch: notch x range ends at spine x + mark/2
    const spine = strokes[0]!.segs.find(g => Math.abs(g[0] - g[2]) < 1e-6)!;
    const spineX = spine[0] * ratio, nx0 = notch.x * ratio, nx1 = (notch.x + notch.w) * ratio;
    assert.ok(spineX - wickMost(ratio) / 2 >= nx0 - 1e-3 && spineX + wickMost(ratio) / 2 <= nx1 + 1e-3, 'spine passes through notch');
  }
  const onlyPoc = run({ candlePoc: true }, 2, 120), onlyVa = run({ candleValue: true }, 2, 120), off = run({}, 2, 120);
  const pocStrokes = strokesMark(onlyPoc.ops);
  assert.ok(fillsMark(onlyPoc.ops).length === 1 && pocStrokes.length === 1 && pocStrokes.every(s => s.segs.every(g => Math.abs(g[1] - g[3]) < 1e-6)), 'only the block and its horizontal row line with candleValue off');
  assert.ok(fillsMark(onlyVa.ops).length === 0 && strokesMark(onlyVa.ops).length > 0);
  assert.equal(off.ops.length, 0, 'both switches off: zero canvas calls');
});

test('panel switch hints and Help say the block, thin line, hollow block, dashed line and selectable colour; translations carry the same keys', () => {
  const panel = fs.readFileSync('src/app/footprint/candle-levels.ts', 'utf8'), help = fs.readFileSync('src/app/help.ts', 'utf8');
  const poc = panel.split('\n').find(l => l.includes("switchRow(ours(t('Point of control per candle')"))!;
  const va = panel.split('\n').find(l => l.includes("switchRow(ours(t('Value area per candle')"))!;
  assert.match(poc, /\bblock\b/i); assert.match(poc, /\bline\b/i); assert.match(poc, /\bleft\b/i); assert.match(poc, /\bhollow\b/i); assert.match(poc, /\bdashed\b/i);
  assert.match(va, /\bleft\b/i); assert.match(va, /\bcandle-levels colour\b/i); assert.match(va, /\bdashed\b/i);
  const hline = help.split('\n').find(l => l.includes("t('In its panel, Point of control per candle"))!;
  assert.match(hline, /\bblock\b/i); assert.match(hline, /\bthin line under that row\b/i); assert.match(hline, /\bleft\b/i); assert.match(hline, /\bhollow\b/i); assert.match(hline, /\bdashed\b/i); assert.match(hline, /\bCandle levels colour\b/i);
  const newPoc = "A block left of the candle at its busiest row's height and a thin line under that row, in the candle-levels colour; hollow block and dashed line when the candle is approximate.";
  const newVa = "A bracket left of the candle from VAL to VAH, in the candle-levels colour; dashed when the candle is approximate.";
  const oldPoc = "A notch left of the candle at its busiest row's height, in the profile colour; hollow when the candle is approximate.";
  const oldVa = "A bracket left of the candle from VAL to VAH, in the profile colour; dashed when the candle is approximate.";
  for (const code of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.ok(Object.keys(pack).some(k => k.startsWith('In its panel, Point of control per candle')), code);
    assert.ok(newPoc in pack && newVa in pack, `${code}: both new switch hints`);
    assert.ok(!(oldPoc in pack) && !(oldVa in pack), `${code}: no dead old switch keys`);
  }
});

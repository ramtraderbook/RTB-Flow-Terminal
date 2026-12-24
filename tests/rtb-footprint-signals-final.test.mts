import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PALETTES, rgb, type Palette } from '../src/app/theme.ts';
import { buildLut } from '../src/app/heatmap/ramp.ts';
import { View } from '../src/app/view.ts';
import { FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FootprintData, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { signalRowLayout, placeSignalMarks, signalHaloBox, SIGNAL_SHAPE, SIGNAL_HALO_PX, SIGNAL_STACK_GAP_PX, boxesOverlap, markClearOfColumn, type SignalRowInput, type SignalBox, type PlacedOrdersMark } from '../src/app/footprint/signal-geometry.ts';
import { BIG_ORDER_MARK_MAX_ROWS, bigOrdersOf, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { SignalsView, rowSignalFacts, type SignalsFrame } from '../src/app/footprint/signal-view.ts';
import type { ExhaustionResult } from '../src/app/footprint/signals/exhaustion.ts';
import type { UnusualResult } from '../src/app/footprint/signals/unusual.ts';
import type { BigOrdersResult } from '../src/app/footprint/signals/big-orders.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import { paintSignalMarks } from '../src/app/footprint/signal-draw.ts';
import { candleHalo } from '../src/app/footprint/candle-draw.ts';
import { footprintText, numberInk } from '../src/app/footprint/ink.ts';
import { signalLegendItems } from '../src/app/footprint/signal-panel.ts';
import { setFootprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import { modeHeatStrength } from '../src/rtb/mode/footprint-mode-heat.ts';

const M1 = 60_000, SETTLE = 2 * M1;
const T = Date.UTC(2026, 11, 24, 12);
const pDay = PALETTES.daylight!, pDark = PALETTES.dark!;
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });
const ordersFacts = (sides: { buy?: number; sell?: number } = { buy: 1 }): SignalRowInput['orders'] => ({
  exact: true,
  ...(sides.buy ? { buy: { count: 1, sum: sides.buy, largest: sides.buy } } : {}),
  ...(sides.sell ? { sell: { count: 1, sum: sides.sell, largest: sides.sell } } : {}),
});
const allFacts: SignalRowInput = {
  orders: ordersFacts({ buy: 1_000_000, sell: 500_000 }),
  exhaustion: { exact: true, width: SIGNAL_SHAPE.exhaustion.maxW, aggressor: 100, side: 'buy', runIndex: 2, runLength: 3 },
  unusual: { exact: true, cell: { low: 102, volume: 500_000, threshold: 100, sigma: 4 } },
};

// ---- 1. large orders: top 3 rows per candle by sum, every row kept for the hover -----------------------------------------

test('large orders mark at most the 3 strongest rows by sum of large orders; all rows stay for the hover', () => {
  assert.equal(BIG_ORDER_MARK_MAX_ROWS, 3);
  const prints: BigOrderLike[] = [
    // row 100: 60k + 60k = 120k; row 101: 300k; row 102: 90k; row 103: 140k + 100k = 240k; row 104: 200k; row 105: 30k
    { t: T + 1_000, side: 'buy', price: 100, usd: 60_000 },
    { t: T + 1_100, side: 'sell', price: 100, usd: 60_000 },
    { t: T + 2_000, side: 'buy', price: 101, usd: 300_000 },
    { t: T + 3_000, side: 'sell', price: 102, usd: 90_000 },
    { t: T + 4_000, side: 'buy', price: 103, usd: 140_000 },
    { t: T + 4_100, side: 'sell', price: 103, usd: 100_000 },
    { t: T + 5_000, side: 'buy', price: 104, usd: 200_000 },
    { t: T + 6_000, side: 'sell', price: 105, usd: 30_000 },
  ];
  const bar: Bar = { t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [100, 101, 102, 103, 104, 105].map(low => [low, 10, 10] as [number, number, number]) };
  const ctx = { step: 1, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE };
  const result = bigOrdersOf(prints, bar, ctx, { cut: false, minUsd: 25_000 });
  assert.equal(result.rows.length, 6, 'all rows with large orders are returned');
  assert.deepEqual(result.rows.map(r => r.low), [100, 101, 102, 103, 104, 105]);
  assert.equal(result.markedRows.length, 3, 'at most 3 marked rows per candle');
  // Strongest by buy.sum + sell.sum: 101 (300k), 103 (240k), 104 (200k); ascending by low.
  assert.deepEqual(result.markedRows.map(r => r.low), [101, 103, 104]);
  // A tie on the sum keeps the lower row (deterministic) and the cap is always 3.
  const tiePrints: BigOrderLike[] = [100, 101, 102, 103].map((price, i) => ({ t: T + 100 + i, side: 'buy' as const, price, usd: 100_000 }));
  assert.deepEqual(bigOrdersOf(tiePrints, bar, ctx, { cut: false, minUsd: 25_000 }).markedRows.map(r => r.low), [100, 101, 102]);
  const data = new FootprintData(); data.step = data.fine = 1; data.version = 1; data.bars = new Map([[T, bar]]);
  const printsSource = { prints: { items: prints.map(p => ({ ...p, id: 'binance:BTCUSDT:perp' })), version: 1 }, printsRevision: 1, printsWithin: () => 25_000, printsFrom: () => 25_000 };
  const frame = new SignalsView().frame({
    data, settings: settings({ signalOrders: true, signalMinOrderUsd: 25_000 }), view: { t0: T - M1, t1: T + 2 * M1 }, tfMs: M1,
    now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE, markets: ['binance:BTCUSDT:perp'], prints: printsSource,
  });
  assert.ok(frame?.active);
  assert.equal(frame.orders.get(T)?.rows.length, 6, 'frame keeps every row for the hover');
  const facts = rowSignalFacts(frame!, T, 1);
  const orderLows = [100, 101, 102, 103, 104, 105].filter(low => facts.get(low)?.orders);
  assert.deepEqual(orderLows, [101, 103, 104], 'drawn facts carry only the 3 marked rows');
  for (const low of [100, 102, 105]) {
    const lines = signalRowLines(frame, T, 1, low, settings({ signalOrders: true, signalMinOrderUsd: 25_000 }));
    assert.ok(lines.some(l => l.label === 'Large orders in their cell' && /orders?/.test(l.text ?? '')), `hover still tells the large orders of unmarked row ${low}`);
  }
  const hoverMarked = signalRowLines(frame, T, 1, 101, settings({ signalOrders: true }));
  assert.ok(hoverMarked.some(l => l.label === 'Large orders in their cell' && l.text?.includes('$300.0k')));
});

// ---- 2. geometry: larger single pennant, halo footprint and clear gaps between stacked marks ------------------------------

test('single-mark shapes use the 14 px end piece (pennant ~8x7-8), shrink only when stacked, and keep a clear pixel including halos', () => {
  assert.ok(SIGNAL_HALO_PX >= 1, 'solid halo at least 1 px');
  const colRight = 50, rowTop = 10;
  const singleOrder = placeSignalMarks({ orders: ordersFacts({ buy: 1 }) }, { rowTop, rowH: 20, colRight }).marks[0] as PlacedOrdersMark;
  assert.equal(singleOrder.kind, 'orders');
  assert.ok(singleOrder.box.w >= 7.8 && singleOrder.box.w <= 8.2, `pennant width ${singleOrder.box.w}`);
  assert.ok(singleOrder.box.h >= 7 && singleOrder.box.h <= 8, `pennant height ${singleOrder.box.h}`);
  assert.equal(singleOrder.sides.length, 1);
  assert.ok(signalHaloBox(singleOrder.box).x >= colRight + 1 - 1e-9, 'never nearer to a figure than the old 1 px offset');
  assert.ok(markClearOfColumn(singleOrder.box, colRight, rowTop, 20), 'ink clear of numbers');
  for (const kind of ['exhaustion', 'unusual'] as const) {
    const facts: SignalRowInput = kind === 'exhaustion' ? { exhaustion: allFacts.exhaustion } : { unusual: allFacts.unusual };
    const mark = placeSignalMarks(facts, { rowTop, rowH: 20, colRight }).marks[0]!;
    assert.ok(mark.box.h >= 7.5, `${kind} single mark height ${mark.box.h}`);
    const halo = signalHaloBox(mark.box);
    assert.ok(halo.x >= colRight + 1 - 1e-9 && halo.x + halo.w <= colRight + 14 + 1e-9, `${kind} halo in end piece`);
    assert.ok(halo.y >= rowTop - 1e-9 && halo.y + halo.h <= rowTop + 20 + 1e-9, `${kind} halo in row`);
  }
  // Three marks stacked: each smaller than alone, halos disjoint with a clear pixel gap, inks 3 px apart.
  const stacked = placeSignalMarks(allFacts, { rowTop, rowH: 24, colRight });
  assert.equal(stacked.marks.length, 3, 'all three fit on a 24 px row');
  for (const m of stacked.marks) {
    const alone = m.kind === 'orders' ? singleOrder.box : placeSignalMarks(m.kind === 'exhaustion' ? { exhaustion: allFacts.exhaustion } : { unusual: allFacts.unusual }, { rowTop, rowH: 20, colRight }).marks[0]!.box;
    assert.ok(m.box.h < alone.h - 1e-6 && m.box.w < alone.w - 1e-6, `${m.kind} is smaller when stacked (${m.box.w}x${m.box.h} vs ${alone.w}x${alone.h})`);
  }
  for (let i = 0; i < stacked.marks.length; i++) {
    const a = stacked.marks[i]!, ha = signalHaloBox(a.box);
    assert.ok(markClearOfColumn(a.box, colRight, rowTop, 24), `${a.kind} ink clear`);
    assert.ok(ha.y >= rowTop - 1e-9 && ha.y + ha.h <= rowTop + 24 + 1e-9, `${a.kind} halo inside row`);
    for (let j = i + 1; j < stacked.marks.length; j++) {
      const b = stacked.marks[j]!, hb = signalHaloBox(b.box);
      assert.equal(boxesOverlap(a.box, b.box), false, `${a.kind} and ${b.kind} inks do not overlap`);
      assert.equal(boxesOverlap(ha, hb), false, `${a.kind} and ${b.kind} halos do not overlap`);
      const outerGap = Math.max(hb.y - (ha.y + ha.h), ha.y - (hb.y + hb.h));
      assert.ok(outerGap >= SIGNAL_STACK_GAP_PX - 1e-9, `${a.kind}/${b.kind} clear outer gap ${outerGap}`);
      const inkGap = Math.max(b.box.y - (a.box.y + a.box.h), a.box.y - (b.box.y + b.box.h));
      assert.ok(inkGap >= 2 * SIGNAL_HALO_PX + SIGNAL_STACK_GAP_PX - 1e-9, `${a.kind}/${b.kind} clear ink gap ${inkGap}`);
    }
  }
  // Still priority orders > exhaustion > unusual; on short rows lower priorities drop before overlap ever happens.
  for (let rowH = 3; rowH <= 40; rowH++) {
    const got = placeSignalMarks(allFacts, { rowTop, rowH, colRight });
    for (let i = 0; i < got.marks.length; i++) {
      const a = got.marks[i]!, ha = signalHaloBox(a.box);
      assert.ok(markClearOfColumn(a.box, colRight, rowTop, rowH), `rowH ${rowH} ${a.kind}`);
      assert.ok(ha.y >= rowTop - 1e-9 && ha.y + ha.h <= rowTop + rowH + 1e-9, `rowH ${rowH} halo inside row`);
      assert.ok(ha.x >= colRight + 1 - 1e-9 && ha.x + ha.w <= colRight + 14 + 1e-9, `rowH ${rowH} halo inside end piece`);
      for (let j = i + 1; j < got.marks.length; j++) {
        const b = got.marks[j]!, hb = signalHaloBox(b.box);
        assert.equal(boxesOverlap(a.box, b.box), false, `rowH ${rowH} ink overlap`);
        assert.equal(boxesOverlap(ha, hb), false, `rowH ${rowH} halo overlap`);
      }
    }
    if (rowH <= 7) assert.equal(got.marks.length, 0, `rowH ${rowH} too short for any mark`);
  }
});

// ---- 3. painted halos: panel colour, solid at full presence, around every shape, behind the ink --------------------------

interface POp { type: 'fill' | 'stroke'; box: SignalBox; style: string; alpha: number; width: number; order: number }
function recCtx() {
  const ops: POp[] = [];
  const state: Record<string, unknown> = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, lineJoin: 'miter', lineCap: 'butt' };
  const stack: Record<string, unknown>[] = [];
  let path: SignalBox | null = null; let cur: [number, number] = [0, 0];
  const add = (x: number, y: number): void => { if (!path) path = { x, y, w: 0, h: 0 }; else { const x0 = Math.min(path.x, x), y0 = Math.min(path.y, y), x1 = Math.max(path.x + path.w, x), y1 = Math.max(path.y + path.h, y); path = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; } };
  const methods: Record<string, (...a: never[]) => unknown> = {
    save: () => { stack.push({ ...state }); },
    restore: () => { const old = stack.pop(); if (old) { for (const k of Object.keys(state)) delete state[k]; Object.assign(state, old); } },
    beginPath: () => { path = null; },
    closePath: () => undefined,
    moveTo: (x: number, y: number) => { cur = [x, y]; add(x, y); },
    lineTo: (x: number, y: number) => { add(cur[0], cur[1]); add(x, y); cur = [x, y]; },
    roundRect: (x: number, y: number, w: number, h: number) => { add(x, y); add(x + w, y + h); },
    rect: (x: number, y: number, w: number, h: number) => { add(x, y); add(x + w, y + h); },
    fill: () => { if (path) ops.push({ type: 'fill', box: path, style: String(state.fillStyle), alpha: Number(state.globalAlpha), width: 0, order: ops.length }); },
    stroke: () => { if (path) { const p = Math.max(0, Number(state.lineWidth) / 2); ops.push({ type: 'stroke', box: { x: path.x - p, y: path.y - p, w: path.w + 2 * p, h: path.h + 2 * p }, style: String(state.strokeStyle), alpha: Number(state.globalAlpha), width: Number(state.lineWidth), order: ops.length }); } },
    fillRect: (x: number, y: number, w: number, h: number) => { ops.push({ type: 'fill', box: { x, y, w, h }, style: String(state.fillStyle), alpha: Number(state.globalAlpha), width: 0, order: ops.length }); },
    strokeRect: (x: number, y: number, w: number, h: number) => { const p = Math.max(0, Number(state.lineWidth) / 2); ops.push({ type: 'stroke', box: { x: x - p, y: y - p, w: w + 2 * p, h: h + 2 * p }, style: String(state.strokeStyle), alpha: Number(state.globalAlpha), width: Number(state.lineWidth), order: ops.length }); },
    setLineDash: () => undefined,
    measureText: () => ({ width: 0 }),
    fillText: () => undefined,
    strokeText: () => undefined,
  };
  const ctx = new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops };
}

function paintMarks(facts: SignalRowInput[], palette: Palette, rowPx = 25, settingsPatch: Partial<FootprintSettings> = {}) {
  const rows: Bar['rows'] = facts.map((_, i) => [100 + i, 10, 0]);
  const data = new FootprintData(); data.step = data.fine = 1; data.version = 1;
  const bar: Bar = { t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows };
  data.bars = new Map([[T, bar]]);
  const exhaustion = new Map<number, ExhaustionResult>(), unusual = new Map<number, UnusualResult | undefined>(), orders = new Map<number, BigOrdersResult>();
  const whole: SignalRowInput = {
    orders: facts.find(f => f.orders)?.orders, exhaustion: facts.find(f => f.exhaustion)?.exhaustion, unusual: facts.find(f => f.unusual)?.unusual,
  };
  if (whole.exhaustion) {
    const lowEx = facts.findIndex(f => f.exhaustion) + 100;
    exhaustion.set(T, { exact: whole.exhaustion.exact, judged: true, partsChecked: false, low: null, high: { rows: [{ low: lowEx, buy: 100, sell: 0, aggressor: 100 }] } });
  }
  if (whole.unusual) {
    const lowUn = facts.findIndex(f => f.unusual) + 100;
    unusual.set(T, { exact: whole.unusual.exact, cells: [{ ...whole.unusual.cell, low: lowUn }] });
  }
  if (whole.orders) {
    const lowOrd = facts.findIndex(f => f.orders) + 100;
    const orderRow = { low: lowOrd, buy: whole.orders.buy ?? { count: 0, sum: 0, largest: 0 }, sell: whole.orders.sell ?? { count: 0, sum: 0, largest: 0 } };
    orders.set(T, { exact: whole.orders.exact, cut: false, rows: [orderRow], markedRows: [orderRow] });
  }
  const frame: SignalsFrame = {
    active: true, settingsKey: 's', ctx: { step: 1, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE },
    fineStep: 1, visibleTimes: [T], exhaustion, unusual, orders, coverage: new Map(), unjudged: new Map(),
    path: null, notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [],
  };
  const ph = 400, rowH = rowPx, span = ph / rowH;
  const view = new View({ t0: T - M1 / 2, t1: T + 1.5 * M1, p0: 99, p1: 99 + span });
  const pw = 400, slot = pw * M1 / (view.t1 - view.t0);
  const paintSettings = settings({ signalOrders: true, signalExhaustion: true, signalUnusual: true, signalPocPath: true, ...settingsPatch });
  const layout = signalRowLayout(footprintLayout(slot), paintSettings);
  const r = recCtx();
  paintSignalMarks(r.ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, '1m', view, pw, ph, palette, layout, paintSettings, frame);
  return { ops: r.ops, layout, view, pw, colRight0: layout.colLeft + layout.colWidth };
}

test('painted marks get a solid panel-colour halo behind the ink, 1 px outside every shape, before the mark', () => {
  for (const palette of [pDay, pDark, PALETTES.terminal!, PALETTES.classic!]) {
    const halo = candleHalo(palette);
    assert.equal(halo, palette.panel);
    const { ops } = paintMarks([{ orders: ordersFacts({ buy: 1 }) }], palette, 20);
    const haloOps = ops.filter(op => op.style === halo);
    const inkOps = ops.filter(op => op.style === numberInk('buy', 'sides', palette));
    assert.ok(haloOps.length >= 1, 'halo drawn');
    assert.ok(inkOps.length >= 1, 'ink drawn');
    assert.ok(haloOps.every(op => op.alpha === 1), `halo solid at full presence (${haloOps.map(op => op.alpha)})`);
    assert.ok(Math.max(...haloOps.map(op => op.order)) < Math.min(...inkOps.map(op => op.order)), 'halo painted before ink');
    const hx0 = Math.min(...haloOps.map(op => op.box.x)), hy0 = Math.min(...haloOps.map(op => op.box.y));
    const hx1 = Math.max(...haloOps.map(op => op.box.x + op.box.w)), hy1 = Math.max(...haloOps.map(op => op.box.y + op.box.h));
    const ix0 = Math.min(...inkOps.map(op => op.box.x)), iy0 = Math.min(...inkOps.map(op => op.box.y));
    const ix1 = Math.max(...inkOps.map(op => op.box.x + op.box.w)), iy1 = Math.max(...inkOps.map(op => op.box.y + op.box.h));
    assert.ok(hx0 <= ix0 - SIGNAL_HALO_PX + 1e-6 && hy0 <= iy0 - SIGNAL_HALO_PX + 1e-6, `${palette.label}: halo at least ${SIGNAL_HALO_PX} px wider on the top/left`);
    assert.ok(hx1 >= ix1 + SIGNAL_HALO_PX - 1e-6 && hy1 >= iy1 + SIGNAL_HALO_PX - 1e-6, `${palette.label}: halo at least ${SIGNAL_HALO_PX} px wider on the bottom/right`);
    assert.ok(haloOps.every(op => op.box.x >= 0 && op.box.y >= 0));
  }
  // Stacked marks keep their halos and inks apart with a clear pixel (even at full rowH 24).
  const { ops } = paintMarks([{ orders: ordersFacts({ buy: 1 }) }, { exhaustion: allFacts.exhaustion }, { unusual: allFacts.unusual }], pDay, 25);
  const halo = candleHalo(pDay);
  const halos = ops.filter(op => op.style === halo), inks = ops.filter(op => op.style !== halo);
  assert.ok(halos.length >= 3 && inks.length >= 3);
  const boxes = (list: POp[]): SignalBox[] => {
    const groups: POp[][] = [];
    for (const op of list) {
      const g = groups.find(group => group[0]!.style === op.style && Math.abs(group[0]!.box.y - op.box.y) < 20);
      if (g) g.push(op); else groups.push([op]);
    }
    return groups.map(g => ({ x: Math.min(...g.map(o => o.box.x)), y: Math.min(...g.map(o => o.box.y)), w: Math.max(...g.map(o => o.box.x + o.box.w)) - Math.min(...g.map(o => o.box.x)), h: Math.max(...g.map(o => o.box.y + o.box.h)) - Math.min(...g.map(o => o.box.y)) }));
  };
  const ib = boxes(inks);
  for (let i = 0; i < ib.length; i++) for (let j = i + 1; j < ib.length; j++) assert.equal(boxesOverlap(ib[i]!, ib[j]!), false, 'stacked painted inks do not overlap');
  assert.ok(ib.length >= 2);
});

// ---- 4. contrast over the heat at every strength, all themes, for every mark ink and the panel halo -------------------------

const lum = (c: readonly number[]): number => { const [r, g, b] = c.map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: readonly number[], b: readonly number[]): number => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]; return (hi + 0.05) / (lo + 0.05); };
const composite = (color: readonly number[], bg: readonly number[], f: number): [number, number, number] => [0, 1, 2].map(i => color[i]! * f + bg[i]! * (1 - f)) as [number, number, number];
function rampColor(lut: Uint8Array, pos: number): [number, number, number] {
  const u = Math.min(1, Math.max(0, pos)) * 256 - 0.5, i0 = Math.floor(u), f = u - i0;
  const ch = (c: number): number => (lut[Math.min(255, Math.max(0, i0)) * 4 + c]! * (1 - f) + lut[Math.min(255, Math.max(0, i0 + 1)) * 4 + c]! * f) / 255;
  return [ch(0), ch(1), ch(2)];
}

test('mark inks clear the panel-colour halo and the heat behind at every strength in every theme, as the numbers do', () => {
  try {
    for (const [modeLabel, heat] of [['outside the mode', null], ['in the mode', 0.34]] as const) {
      if (heat === null) setFootprintModeHeat(null); else setFootprintModeHeat(heat);
      for (const [id, p] of Object.entries(PALETTES)) {
        const halo = candleHalo(p);
        assert.equal(halo, p.panel, `${id}: halo is the panel colour`);
        const inks = [footprintText(p), numberInk('buy', 'sides', p), numberInk('sell', 'sides', p)];
        for (const ink of inks) {
          const vsHalo = contrast(rgb(ink), rgb(halo));
          assert.ok(vsHalo >= 3, `${id} ${modeLabel}: ink ${ink} vs panel halo ${halo} = ${vsHalo.toFixed(2)}:1`);
          if (heat !== null) assert.ok(vsHalo >= 4.5, `${id} in the mode: derived ink ${ink} vs halo = ${vsHalo.toFixed(2)}:1`);
          const lut = buildLut(p.dark), panel = rgb(p.panel);
          for (const level of ['off', 'faint', 'soft', 'medium'] as const) {
            const f = modeHeatStrength(p, level);
            for (let i = 0; i <= 20; i++) {
              const pos = i / 20;
              const rawHeat = composite(rampColor(lut, pos), panel, f);
              const behindHalo = composite(panel, rawHeat, 1);
              const got = contrast(rgb(ink), behindHalo);
              assert.ok(got >= 3, `${id} ${modeLabel} ${level} at ${pos}: ink vs opaque halo over heat = ${got.toFixed(2)}:1`);
              const readable = Math.max(contrast(rgb(ink), rgb(halo)), contrast(rgb(ink), rawHeat));
              assert.ok(readable >= 3, `${id} ${modeLabel} ${level} at ${pos}: readable ${readable.toFixed(2)}:1`);
            }
          }
        }
      }
    }
  } finally { setFootprintModeHeat(null); }
});

// ---- 5. legend/panel/docs/packs say the rule plainly ----------------------------------------------------------------------

test('legend, panel, docs and all language packs say the large-order cap and halo plainly; Spanish stays exact', () => {
  const orders = signalLegendItems().find(item => item.key === 'orders')!;
  assert.match(orders.desc, /strongest 3 rows/i);
  assert.match(orders.desc, /sum/i);
  assert.match(orders.desc, /halo/i);
  const panelSrc = fs.readFileSync('src/app/footprint/signal-panel.ts', 'utf8');
  assert.match(panelSrc, /strongest 3 rows/);
  assert.match(panelSrc, /sum/);
  assert.match(panelSrc, /halo/);
  const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'];
  const packs = codes.map(code => JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>);
  const es = packs[1]!;
  assert.ok(Object.keys(es).some(k => /strongest 3 rows.*sum.*halo/i.test(k)), 'new legend key in packs');
  assert.ok(Object.values(es).filter(v => /3 filas/i.test(v) && /suma/i.test(v)).length >= 1, 'Spanish says 3 rows and sum');
  const firstKeys = Object.keys(packs[0]!).sort();
  for (let i = 0; i < codes.length; i++) assert.deepEqual(Object.keys(packs[i]!).sort(), firstKeys, `${codes[i]} same key set`);
  const guideEs = JSON.parse(fs.readFileSync('src/rtb/guide/i18n/es.json', 'utf8')) as Record<string, string>;
  assert.ok(Object.values(guideEs).some(v => /3 filas/i.test(v) && /suma/i.test(v)), 'Spanish guide says 3 rows by sum');
  const docs = fs.readFileSync('docs/rtb/footprint-signals.md', 'utf8') + '\n' + fs.readFileSync('docs/rtb/footprint-signals-ui.md', 'utf8');
  for (const phrase of ['markedRows', '3 strongest rows', 'SIGNAL_HALO_PX', 'panel colour']) assert.ok(docs.toLowerCase().includes(phrase.toLowerCase()), `docs mention ${phrase}`);
});

test('painted ink of each stacked mark stays inside its own placed box, so tabs never reach the pennant', () => {
  const facts: SignalRowInput = { orders: ordersFacts({ buy: 1 }), exhaustion: allFacts.exhaustion };
  for (const rowPx of [17, 20, 25]) {
    const { ops, colRight0, view, pw } = paintMarks([{ orders: facts.orders, exhaustion: facts.exhaustion }], pDay, rowPx);
    const colRight = view.xOf(T, pw) + colRight0, rowTop = view.yOf(101, 400);
    const placed = placeSignalMarks(facts, { rowTop, rowH: rowPx - 1, colRight });
    assert.equal(placed.marks.length, 2);
    const inks = ops.filter(op => op.style !== candleHalo(pDay));
    const inside = (b: SignalBox, o: SignalBox): boolean => b.x >= o.x - 1e-6 && b.y >= o.y - 1e-6 && b.x + b.w <= o.x + o.w + 1e-6 && b.y + b.h <= o.y + o.h + 1e-6;
    for (const op of inks) assert.ok(placed.marks.some(m => inside(op.box, m.box)), `row ${rowPx}: ink ${JSON.stringify(op.box)} inside a placed box`);
  }
});

test('stacked marks keep full size on a tall row and shrink only where the row lacks room', () => {
  const facts: SignalRowInput = { orders: ordersFacts({ buy: 1 }), exhaustion: allFacts.exhaustion };
  const heights = (rowH: number): number[] => placeSignalMarks(facts, { rowTop: 0, rowH, colRight: 0 }).marks.map(m => m.box.h);
  assert.deepEqual(heights(30), [SIGNAL_SHAPE.orders.h, SIGNAL_SHAPE.exhaustion.h]);
  assert.ok(heights(18).every((h, i) => h < [SIGNAL_SHAPE.orders.h, SIGNAL_SHAPE.exhaustion.h][i]!));
});

test('a row with both sides gives each pennant about 6 px where the row has room, and still fits a short row', () => {
  const facts: SignalRowInput = { orders: ordersFacts({ buy: 2, sell: 1 }) };
  const at = (rowH: number) => placeSignalMarks(facts, { rowTop: 0, rowH, colRight: 0 }).marks[0];
  for (const rowH of [15, 19, 24]) assert.ok((at(rowH)!.box.h - 1) / 2 >= 6 - 1e-9, `row ${rowH}: each pennant ${(at(rowH)!.box.h - 1) / 2}`);
  assert.ok(at(11), 'an 11 px row still shows both sides');
  assert.ok(at(11)!.box.h <= 9 + 1e-9);
});

test('in a stack on a tall row the two-sided mark still gives each pennant about 6 px', () => {
  const facts: SignalRowInput = { orders: ordersFacts({ buy: 2, sell: 1 }), unusual: allFacts.unusual };
  const at = (rowH: number) => placeSignalMarks(facts, { rowTop: 0, rowH, colRight: 0 }).marks;
  const tall = at(30);
  assert.equal(tall.length, 2);
  assert.ok((tall[0]!.box.h - 1) / 2 >= 6 - 1e-9, `pennant ${(tall[0]!.box.h - 1) / 2}`);
  assert.equal(tall[1]!.box.h, SIGNAL_SHAPE.unusual.h);
  assert.ok(tall[1]!.halo.y - (tall[0]!.halo.y + tall[0]!.halo.h) >= SIGNAL_STACK_GAP_PX - 1e-9);
  assert.ok(at(22)[0]!.box.h <= 9 + 1e-9);
});

test('the exhaustion mark lands on the drawn row holding the fine extreme, and an unchanged frame with a fine load does no new work', () => {
  const fineRows: Bar['rows'] = [];
  for (let low = 0; low <= 118; low += 2) fineRows.push([low, low === 0 ? 5000 : low === 102 ? 600 : low === 110 ? 200 : low === 118 ? 50 : 5, 0]);
  const load = (step: number, rows: Bar['rows']) => ({ version: 1, step, bars: new Map<number, Bar>([[T, { t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows }]]) });
  const data = load(32, [[0, 5000, 0], [32, 50, 0], [64, 50, 0], [96, 900, 0]]);
  const req = { data, fineData: load(2, fineRows), settings: settings({ signalExhaustion: true, signalUnusual: true }), view: { t0: T - M1, t1: T + M1 }, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE, markets: [], prints: null };
  const view = new SignalsView();
  const frame = view.frame(req);
  assert.equal(frame.exhaustion.get(T)?.high?.rows.at(-1)?.low ?? Math.max(...(frame.exhaustion.get(T)?.high?.rows.map(r => r.low) ?? [])), 118);
  const marked = [...rowSignalFacts(frame, T, 32)].filter(([, f]) => f.exhaustion).map(([bin]) => bin * 32);
  assert.deepEqual(marked, [96], 'row 96..128 holds the extreme at 118');
  assert.equal(view.frame(req), frame, 'same frame object: nothing was recomputed');
});

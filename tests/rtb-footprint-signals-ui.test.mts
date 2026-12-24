import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { setUnits } from '../src/app/units.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { FootprintData, footprintLayout, paintFootprint, type Bar } from '../src/app/panes/footprint.ts';
import type { Row } from '../src/app/footprint/types.ts';
import { FOOTPRINT_DEFAULTS, readFootprint, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { readSettings, type AppState } from '../src/app/store.ts';
import { settingsOf, settingsToApply } from '../src/app/layouts/layouts.ts';
import { signalRowLayout, placeSignalMarks, boxesOverlap, markClearOfColumn, SIGNAL_MARK_PRIORITY, type SignalRowInput, type SignalBox } from '../src/app/footprint/signal-geometry.ts';
import { signalReserve, signalMinOrderUsd, signalSettingsKey, signalSwitches, SIGNAL_DEFAULT_ORDER_USD } from '../src/app/footprint/signal-settings.ts';
import { SignalsView, rowSignalFacts, type SignalsFrame } from '../src/app/footprint/signal-view.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import { paintSignalMarks } from '../src/app/footprint/signal-draw.ts';
import { paintSignalPocPath } from '../src/app/footprint/signal-path.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { numberSlotWidth, numberFitSlotPx, numberFits, effectiveNumberSize } from '../src/app/footprint/number-size.ts';
import { defaultModeState, enter, leave, modeSnapshotOf, readModeState, updateModeSettings, zoomTarget } from '../src/rtb/mode/footprint-mode.ts';
import { footprintSignalRows, signalLegendItems, signalLegendSvg } from '../src/app/footprint/signal-panel.ts';
import { FOOTPRINT_STYLES } from '../src/app/footprint/styles/index.ts';
import { footprintText } from '../src/app/footprint/ink.ts';
import { signalFineStep, signalFineWant, SIGNAL_FINE_MARGIN_BARS } from '../src/app/footprint/signal-fine.ts';
import { signalsNotJudgedNote, notJudgedReason } from '../src/app/footprint/signal-status.ts';

const M1 = 60_000, SETTLE = 120_000;
const T = Date.UTC(2026, 11, 20, 12);
const pDay = PALETTES.daylight!, pDark = PALETTES.dark!;
const row = (low: number, buy: number, sell: number): Row => [low, buy, sell];
const allSignals = { signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true } as const;
const settings = (patch: Partial<FootprintSettings> = {}): FootprintSettings => ({ ...FOOTPRINT_DEFAULTS, ...patch });

function rowsOf(): Row[] { return [row(100, 500, 400), row(101, 900, 700), row(102, 300, 800), row(103, 1000, 200)]; }
function dataOf(bars: readonly Bar[]): FootprintData {
  const d = new FootprintData(); d.step = d.fine = 1; d.version = 1; d.bars = new Map(bars.map(b => [b.t, b]));
  return d;
}
const twoBars = (): Bar[] => [
  { t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: rowsOf() },
  { t: T + M1, minutes: 0, buyUsd: 0, sellUsd: 0, rows: rowsOf() },
];

/** A hand-built signal frame with all marks on every row stress (one closed candle and one forming candle). */
function stressFrame(): SignalsFrame {
  const ex = (exact: boolean) => ({ exact, judged: true, partsChecked: false, low: null, high: { rows: [100, 101, 102, 103].map((low, i) => ({ low, buy: 10 + i, sell: 0, aggressor: 10 + i })) } });
  const un = (exact: boolean) => ({ exact, cells: [100, 102, 103].map(low => ({ low, volume: 9000, threshold: 100, sigma: 4 })) });
  const ord = (exact: boolean) => { const rows = [100, 101, 102, 103].map(low => ({ low, buy: { count: 1, sum: 50_000, largest: 50_000 }, sell: { count: 1, sum: 40_000, largest: 40_000 } })); return { exact, cut: false, rows, markedRows: rows }; };
  return {
    active: true, settingsKey: 'stress', ctx: { step: 1, tfMs: M1, now: T + 2 * M1 + SETTLE, sourceNow: T + 2 * M1 + SETTLE },
    fineStep: 1, visibleTimes: [T, T + M1],
    exhaustion: new Map([[T, ex(true)], [T + M1, ex(false)]]),
    unusual: new Map([[T, un(true)], [T + M1, un(false)]]),
    orders: new Map([[T, ord(true)], [T + M1, ord(false)]]),
    coverage: new Map([[T, { cut: false, uncovered: false }], [T + M1, { cut: false, uncovered: false }]]),
    unjudged: new Map(), path: null, notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: [],
  };
}

// ---- settings, layouts and geometry --------------------------------------------------------------------------------------

test('fine signal step: fixed fine step scaled by price like the grid ($1 1m, $2 5m and 15m, $5 1h for BTC); view plus small margin', () => {
  assert.equal(signalFineStep(M1, 0.25, 48_000), 1);
  assert.equal(signalFineStep(5 * M1, 0.25, 48_000), 2);
  assert.equal(signalFineStep(15 * M1, 0.25, 48_000), 2);
  assert.equal(signalFineStep(60 * M1, 0.25, 48_000), 5);
  for (const tf of [M1, 5 * M1, 15 * M1, 60 * M1]) for (const fine of [0.01, 0.25, 1, 5]) {
    const step = signalFineStep(tf, fine, 48_000);
    assert.ok(step > 0 && Number.isFinite(step));
    assert.ok(Math.abs(step / fine - Math.round(step / fine)) < 1e-9, 'whole multiple of recorded fine step');
  }
  assert.equal(signalFineStep(M1, 0.025, 3_000), 0.05);
  assert.equal(signalFineStep(5 * M1, 0.025, 3_000), 0.1);
  assert.equal(signalFineStep(15 * M1, 0.025, 3_000), 0.1);
  assert.equal(signalFineStep(60 * M1, 0.025, 3_000), 0.25);
  assert.equal(signalFineStep(M1, 0), 0);
  assert.equal(signalFineStep(0, 0.25), 0);
  const view = { t0: 1_000_000, t1: 1_900_000 }, tf = 300_000, want = signalFineWant(view, tf);
  assert.equal(want.from, Math.floor((view.t0 - SIGNAL_FINE_MARGIN_BARS * tf) / tf) * tf);
  assert.equal(want.to, Math.ceil((view.t1 + SIGNAL_FINE_MARGIN_BARS * tf) / tf) * tf);
  assert.ok(want.to - want.from <= view.t1 - view.t0 + 2 * (SIGNAL_FINE_MARGIN_BARS + 1) * tf, 'only view plus small margin');
});

test('signal settings are optional additive fields, default large-order size $1.5M, absent at defaults and carried in layouts', () => {
  assert.equal('signalExhaustion' in readFootprint(undefined), false);
  assert.equal('signalUnusual' in readFootprint(undefined), false);
  assert.equal('signalOrders' in readFootprint(undefined), false);
  assert.equal('signalPocPath' in readFootprint(undefined), false);
  assert.equal('signalAuction' in (readFootprint({ signalAuction: true }) as unknown as Record<string, unknown>), false);
  for (const key of ['signalExhaustion', 'signalUnusual', 'signalOrders', 'signalPocPath'] as const) {
    assert.equal((readFootprint({ [key]: true }) as unknown as Record<string, unknown>)[key], true, `${key} on reads on`);
    assert.equal(key in readFootprint({ [key]: false }), false, `${key} false/absent stays absent`);
    assert.equal(key in readFootprint({ [key]: 'yes' }), false, `${key} invalid stays absent`);
  }
  assert.equal(readFootprint({ signalMinOrderUsd: 50_000 }).signalMinOrderUsd, 50_000);
  for (const bad of [0, 24_999, '50000', Number.NaN, Number.POSITIVE_INFINITY, 1e11]) assert.equal('signalMinOrderUsd' in readFootprint({ signalMinOrderUsd: bad }), false, `invalid min ${String(bad)}`);
  assert.equal(SIGNAL_DEFAULT_ORDER_USD, 1_500_000);
  assert.equal(signalMinOrderUsd({}), 1_500_000);
  assert.equal(signalMinOrderUsd({ signalMinOrderUsd: 50_000 }), 50_000);
  assert.equal(signalMinOrderUsd({ signalMinOrderUsd: 1 } as never), 1_500_000);
  const defaults = readSettings({});
  const mine = { ...defaults, footprint: { ...defaults.footprint, ...allSignals, signalMinOrderUsd: 75_000 } } as unknown as AppState;
  const kept = settingsOf(mine);
  for (const key of Object.keys(allSignals) as (keyof typeof allSignals)[]) assert.equal(kept.footprint![key], true, `layout carries ${key}`);
  assert.equal(kept.footprint!.signalMinOrderUsd, 75_000);
  const applied = settingsToApply(kept, readSettings({}) as unknown as AppState);
  assert.equal(applied.footprint.signalOrders, true);
  assert.equal(applied.footprint.signalMinOrderUsd, 75_000);
  const bad = readSettings({ footprint: { ...allSignals, signalOrders: 'yes', signalMinOrderUsd: 10 } as never });
  assert.equal(bad.footprint.signalOrders, undefined);
  assert.equal(bad.footprint.signalMinOrderUsd, undefined);
  assert.equal('signalOrders' in FOOTPRINT_DEFAULTS, false);
  assert.equal(signalReserve({}), 0);
  assert.equal(signalReserve({ signalPocPath: true }), 0, 'path alone reserves no end piece');
  assert.equal(signalReserve({ signalOrders: true }), 14);
  assert.equal(signalSwitches({}).orders, false);
  assert.equal(signalSwitches({ signalOrders: true }).orders, true);
  assert.notEqual(signalSettingsKey({ signalOrders: true }), signalSettingsKey({}));
});

test('end-piece reservation shrinks the column only while a mark switch is on; number fit and Auto width know the room', () => {
  for (const slot of [109, 120, 173, 220, 400]) {
    const base = footprintLayout(slot);
    assert.equal(signalRowLayout(base, {}), base, 'off: exact upstream geometry object');
    assert.equal(signalRowLayout(base, { signalPocPath: true }), base, 'path only: geometry unchanged');
    for (const flag of ['signalExhaustion', 'signalUnusual', 'signalOrders'] as const) {
      const got = signalRowLayout(base, { [flag]: true });
      assert.equal(got.colWidth, Math.max(1, base.colWidth - 14));
      assert.equal(got.colLeft, base.colLeft);
    }
  }
  for (const size of ['normal', 'medium', 'large'] as const) {
    assert.ok(numberFitSlotPx(size, 14) >= numberFitSlotPx(size, 0), `${size} reserve never narrows fit`);
    assert.ok(numberSlotWidth(size, 14) >= numberSlotWidth(size, 0), `${size} Auto slot grows`);
    if (size !== 'normal') assert.ok(numberFits(size, { rowPx: 100, slotPx: numberSlotWidth(size, 14) }, 14));
    assert.equal(effectiveNumberSize('large', { rowPx: 100, slotPx: numberSlotWidth('medium', 14) }, 14), 'medium');
    assert.equal(effectiveNumberSize('large', { rowPx: 100, slotPx: numberSlotWidth('medium', 0) }, 14), 'normal', 'without the reserved room large falls further');
  }
  const z0 = zoomTarget({ plotW: 412, tfMs: 3_600_000, setting: 'auto', phonePortrait: true, numberSize: 'medium' });
  const zs = zoomTarget({ plotW: 412, tfMs: 3_600_000, setting: 'auto', phonePortrait: true, numberSize: 'medium', signals: true });
  assert.ok(zs.slotPx > z0.slotPx, 'mode Auto width accounts for the end piece');
  assert.ok(zs.slotPx + 1e-9 >= numberSlotWidth('medium', 14));
});

test('signal marks never overlap each other or the number column; drops follow priority orders > exhaustion > unusual', () => {
  const all: SignalRowInput = {
    orders: { exact: true, buy: { count: 2, sum: 60_000, largest: 30_000 }, sell: { count: 1, sum: 50_000, largest: 50_000 } },
    exhaustion: { exact: true, width: 8.2, aggressor: 100, side: 'buy', runIndex: 0, runLength: 3 },
    unusual: { exact: true, cell: { low: 105, volume: 500_000, threshold: 20, sigma: 0 } },
  };
  const rowH = 37, rowTop = 100, colRight = 77.5;
  const placed = placeSignalMarks(all, { rowTop, rowH, colRight });
  assert.equal(placed.dropped.length, 0);
  assert.deepEqual(placed.marks.map(m => m.kind).sort(), [...SIGNAL_MARK_PRIORITY].sort());
  for (let i = 0; i < placed.marks.length; i++) {
    const a = placed.marks[i]!;
    assert.ok(markClearOfColumn(a.box, colRight, rowTop, rowH), `${a.kind} stays clear and inside the row`);
    assert.ok(a.box.x >= colRight + 1);
    for (let j = i + 1; j < placed.marks.length; j++) assert.equal(boxesOverlap(a.box, placed.marks[j]!.box), false, `${a.kind} and ${placed.marks[j]!.kind} stay apart`);
  }
  const expectKeep = (h: number, kept: readonly string[], dropped: readonly string[]): void => {
    const got = placeSignalMarks(all, { rowTop, rowH: h, colRight });
    assert.deepEqual(got.marks.map(m => m.kind).sort(), [...kept].sort(), `height ${h} kept`);
    assert.deepEqual(got.dropped.sort(), [...dropped].sort(), `height ${h} dropped`);
    for (let i = 0; i < got.marks.length; i++) for (let j = i + 1; j < got.marks.length; j++) assert.equal(boxesOverlap(got.marks[i]!.box, got.marks[j]!.box), false);
    for (const m of got.marks) assert.ok(markClearOfColumn(m.box, colRight, rowTop, h));
  };
  expectKeep(37, ['orders', 'exhaustion', 'unusual'], []);
  expectKeep(30, ['orders', 'exhaustion', 'unusual'], []);
  expectKeep(20, ['orders', 'exhaustion'], ['unusual']);
  expectKeep(15, ['orders', 'exhaustion'], ['unusual']);
  expectKeep(8, [], ['orders', 'exhaustion', 'unusual']);
  const single = placeSignalMarks({ orders: { exact: true, buy: { count: 1, sum: 30_000, largest: 30_000 } } }, { rowTop, rowH: 7, colRight });
  assert.deepEqual(single.marks.map(m => m.kind), [], 'a single mark is never shrunk to fit a row shorter than it');
  const singleRow = placeSignalMarks({ orders: { exact: true, buy: { count: 1, sum: 30_000, largest: 30_000 } } }, { rowTop, rowH: 11, colRight });
  assert.deepEqual(singleRow.marks.map(m => m.kind), ['orders']);
  const tiny = placeSignalMarks({ orders: all.orders, exhaustion: all.exhaustion }, { rowTop, rowH: 11, colRight });
  assert.deepEqual(tiny.marks.map(m => m.kind), ['orders'], 'a too-tall higher priority is dropped, the lower one that fits remains');
  const kinds = ['exhaustion', 'unusual', 'orders'] as const;
  for (let mask = 1; mask < 8; mask++) {
    const facts: SignalRowInput = {};
    for (let k = 0; k < 3; k++) if (mask & (1 << k)) facts[kinds[k]!] = (all as Record<string, unknown>)[kinds[k]!] as never;
    for (let h = 3; h <= 40; h++) {
      const got = placeSignalMarks(facts, { rowTop, rowH: h, colRight });
      for (let i = 0; i < got.marks.length; i++) {
        const m = got.marks[i]!;
        assert.ok(markClearOfColumn(m.box, colRight, rowTop, h), `${mask}/${h}/${m.kind}`);
        for (let j = i + 1; j < got.marks.length; j++) assert.equal(boxesOverlap(m.box, got.marks[j]!.box), false);
      }
    }
  }
});

// ---- real painter overlap sweep --------------------------------------------------------------------------------------------

interface DrawOp { type: 'fill' | 'stroke' | 'text'; box: SignalBox; text?: string; dash: boolean }
function recordCtx() {
  const ops: DrawOp[] = [];
  const stateStack: Record<string, unknown>[] = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, textAlign: 'left', lineJoin: 'miter', lineCap: 'butt' };
  let dash: number[] = [], dashSeen = false, cur: [number, number] = [0, 0];
  let path: { minX: number; minY: number; maxX: number; maxY: number; has: boolean } | null = null;
  const widthOf = (text: string): number => { const m = /([0-9.]+)px/.exec(String(state.font)); return text.length * Number(m?.[1] ?? 10) * 0.6; };
  const ensure = () => { if (!path) path = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, has: false }; return path; };
  const add = (x: number, y: number): void => { const p = ensure(); if (!Number.isFinite(x) || !Number.isFinite(y)) return; p.minX = Math.min(p.minX, x); p.maxX = Math.max(p.maxX, x); p.minY = Math.min(p.minY, y); p.maxY = Math.max(p.maxY, y); p.has = true; };
  const pathBox = (pad: number): SignalBox | null => {
    const p = path;
    if (!p || !p.has) return null;
    return { x: p.minX - pad, y: p.minY - pad, w: p.maxX - p.minX + pad * 2, h: p.maxY - p.minY + pad * 2 };
  };
  const methods: Record<string, (...a: never[]) => unknown> = {
    save: () => { stateStack.push({ ...state }); },
    restore: () => { const prev = stateStack.pop(); if (prev) { for (const k of Object.keys(state)) delete state[k]; Object.assign(state, prev); } },
    setLineDash: (d: number[]) => { dash = [...d]; if (d.length) dashSeen = true; },
    beginPath: () => { path = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, has: false }; },
    closePath: () => undefined,
    moveTo: (x: number, y: number) => { cur = [x, y]; add(x, y); },
    lineTo: (x: number, y: number) => { add(cur[0], cur[1]); add(x, y); cur = [x, y]; },
    arc: (cx: number, cy: number, r: number) => { add(cx - r, cy - r); add(cx + r, cy + r); },
    rect: (x: number, y: number, w: number, h: number) => { add(x, y); add(x + w, y + h); },
    roundRect: (x: number, y: number, w: number, h: number) => { add(x, y); add(x + w, y + h); },
    fill: () => { const box = pathBox(0); if (box) ops.push({ type: 'fill', box, dash: dash.length > 0 }); },
    stroke: () => { const box = pathBox(Math.max(0, Number(state.lineWidth) / 2)); if (box) ops.push({ type: 'stroke', box, dash: dash.length > 0 }); },
    fillRect: (x: number, y: number, w: number, h: number) => { ops.push({ type: 'fill', box: { x, y, w, h }, dash: false }); },
    strokeRect: (x: number, y: number, w: number, h: number) => { const pad = Number(state.lineWidth) / 2; ops.push({ type: 'stroke', box: { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 }, dash: dash.length > 0 }); },
    measureText: (text: string) => ({ width: widthOf(text) }),
    fillText: (text: string, x: number, y: number) => {
      const w = widthOf(text), align = String(state.textAlign), size = Number.parseFloat(/([0-9.]+)px/.exec(String(state.font))?.[1] ?? '10.5') || 10.5;
      const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
      ops.push({ type: 'text', text: String(text), box: { x: x0, y: y - size / 2, w, h: size }, dash: false });
    },
    strokeText: () => undefined,
  };
  const ctx = new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops, sawDash: () => dashSeen };
}

function paintSweep(style: FootprintSettings['style'], size: 'normal' | 'medium' | 'large', slot: number) {
  const data = dataOf(twoBars()), frame = stressFrame();
  const rowH = 32, ph = 640, priceSpan = ph / rowH;
  const pw = slot * 2.4, v = new View({ t0: T - 0.37 * M1, t1: T + 2.03 * M1, p0: 98, p1: 98 + priceSpan });
  const lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  const patch: Partial<FootprintSettings> = { ...allSignals, signalPocPath: false, ...(size === 'normal' ? {} : { numberSize: size }) };
  const layout = signalRowLayout(footprintLayout(slot), settings(patch));
  const r = recordCtx();
  paintAt(1);
  try {
    const painter = style ? FOOTPRINT_STYLES.find(s => s.id === style)!.paint : paintFootprint;
    painter(r.ctx, data, lod, '1m', v, pw, ph, pDay, undefined, { marks: null, settings: settings(patch), signals: frame });
  } finally { paintAt(null); }
  const lastText = r.ops.reduce((last, op, i) => op.type === 'text' ? i : last, -1);
  const marks = r.ops.slice(lastText + 1).filter(op => op.type !== 'text');
  const texts = r.ops.filter((op): op is DrawOp & { type: 'text'; text: string } => op.type === 'text');
  const endPieces = frame.visibleTimes.map(t => {
    const left = v.xOf(t, pw) + layout.colLeft + layout.colWidth;
    return { t, x0: left, x1: left + (layout.endPiece ?? 0), left: v.xOf(t, pw) + layout.colLeft, right: left };
  });
  return { marks, texts, endPieces, layout, r, pw, ph };
}

test('overlap sweep: every mark box across all styles, sizes, slots 109-400 and forming/closed stays in its candle end piece and off every printed figure', () => {
  let totalMarks = 0, totalFigures = 0, stroked = false, filled = false;
  for (const style of [undefined, 'delta', 'volume', 'cells'] as const) {
    for (const size of ['normal', 'medium', 'large'] as const) {
      for (let slot = 109; slot <= 400; slot++) {
        const out = paintSweep(style, size, slot);
        assert.ok(out.marks.length > 0, `${style ?? 'bars'} ${size} slot ${slot}: marks drawn`);
        totalMarks += out.marks.length; totalFigures += out.texts.length;
        for (const m of out.marks) {
          stroked ||= m.type === 'stroke'; filled ||= m.type === 'fill';
          assert.ok(m.box.x >= -1e-6 && m.box.y >= -1e-6 && m.box.x + m.box.w <= out.pw + 1e-6 && m.box.y + m.box.h <= out.ph + 1e-6, `${style ?? 'bars'} ${size} slot ${slot}: mark inside plot`);
          assert.ok(out.endPieces.some(p => m.box.x >= p.x0 - 1 && m.box.x + m.box.w <= p.x1 + 1), `${style ?? 'bars'} ${size} slot ${slot}: mark x ${m.box.x}..${m.box.x + m.box.w} in an end piece`);
          for (const tx of out.texts) assert.equal(boxesOverlap(m.box, tx.box), false, `${style ?? 'bars'} ${size} slot ${slot}: mark over figure "${tx.text}" at ${tx.box.x}..${tx.box.x + tx.box.w}`);
        }
      }
    }
  }
  assert.ok(totalFigures > 1000, `many printed figures recorded: ${totalFigures}`);
  assert.ok(totalMarks > 1000, `many marks recorded: ${totalMarks}`);
  assert.ok(stroked, 'forming candle marks are outlined');
  assert.ok(filled, 'closed candle marks are solid');
});

// ---- frames, hover, painting and modes ------------------------------------------------------------------------------------

test('real signals view finds exhaustion, unusual and order marks on the drawn rows; forming/incomplete is approximate; cut/uncovered and not judged are explicit', () => {
  const list: Bar[] = [];
  for (let i = 0; i < 31; i++) list.push({ t: T - (31 - i) * M1, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 10, 0), row(101, 20, 0)] });
  const targetRows: Row[] = [];
  for (let low = 100; low <= 119; low++) targetRows.push(row(low, low === 100 ? 5000 : low === 117 ? 600 : low === 118 ? 200 : low === 119 ? 50 : 5, 0));
  list.push({ t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: targetRows });
  const data = dataOf(list);
  const prints = {
    prints: { items: [
      { t: T + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy' as const, price: 104, usd: 2_000_000 },
      { t: T + 2_000, id: 'other:X', side: 'sell' as const, price: 104, usd: 90_000 },
    ], version: 1 }, printsRevision: 1,
    printsWithin: () => 25_000, printsFrom: () => 25_000,
  };
  const view = new SignalsView();
  const req = { data, settings: settings(allSignals), view: { t0: T - 3 * M1, t1: T + 3 * M1 }, tfMs: M1, now: T + M1 + SETTLE, sourceNow: T + M1 + SETTLE, markets: ['binance:BTCUSDT:perp'], prints };
  const frame = view.frame(req);
  const facts = rowSignalFacts(frame, T, 1);
  assert.ok([...facts.values()].some(f => f.exhaustion), 'exhaustion mark on the drawn extreme row');
  assert.equal([...facts.values()].some(f => (f as unknown as Record<string, unknown>).auction), false, 'no auction fact');
  assert.ok([...facts.values()].some(f => f.unusual), 'unusual cells found');
  assert.deepEqual([...facts.values()].flatMap(f => f.orders?.buy ? [f.orders.buy] : []), [{ count: 1, sum: 2_000_000, largest: 2_000_000 }]);
  const hover = signalRowLines(frame, T, 1, 104, settings(allSignals));
  assert.ok(signalRowLines(frame, T, 1, 119, settings(allSignals)).some(l => l.label === 'Exhaustion at the extremes' && l.text?.includes('all markets counted together')));
  assert.ok(signalRowLines(frame, T, 1, 100, settings(allSignals)).some(l => l.label === 'Unusual cells' && l.text?.includes('much more volume than the rows of recent candles')));
  assert.ok(hover.some(l => l.label === 'Large orders in their cell' && l.text?.includes('bought 1 order,') && l.text?.includes('$2.0M')));
  assert.ok(!signalRowLines(frame, T, 1, 100, settings(allSignals)).some(l => /unfinished|auction/i.test(l.label + (l.text ?? ''))));
  assert.ok(!hover.some(l => /unfinished|auction/i.test(l.label + (l.text ?? ''))));
  const cutFrame = view.frame({ ...req, prints: { ...prints, printsWithin: () => 1_500_001, printsFrom: () => 1_500_001 } });
  assert.equal(cutFrame.ordersCut, true);
  assert.ok(signalRowLines(cutFrame, T, 1, 100, settings(allSignals)).some(l => l.text?.includes('cut at 5,000 orders')));
  const uncoveredFrame = view.frame({ ...req, prints: { ...prints, printsWithin: () => Infinity, printsFrom: () => Infinity } });
  assert.equal(uncoveredFrame.ordersUncovered, true);
  assert.ok(signalRowLines(uncoveredFrame, T, 1, 100, settings(allSignals)).some(l => l.text?.includes('does not reach this candle or the chosen order size')));
  const oneRow = dataOf([{ t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 100, 0)] }]);
  const rangeFrame = new SignalsView().frame({ data: oneRow, settings: settings({ signalExhaustion: true }), view: { t0: T - M1, t1: T + M1 }, tfMs: 1, now: T + 1 + SETTLE, sourceNow: T + 1 + SETTLE, markets: [], prints: null });
  assert.equal(rangeFrame.unjudged.get(T)?.includes('range'), true);
  assert.ok(signalRowLines(rangeFrame, T, 1, 100, settings({ signalExhaustion: true })).some(l => l.label === 'Not judged' && /range too small to judge/i.test(l.text ?? '')));
  const note = signalsNotJudgedNote({ key: 'k', ordersCut: false, ordersUncovered: false, notJudged: true, reasons: ['range'], at: 0 });
  assert.ok(note && /range too small to judge/i.test(note));
  const es = JSON.parse(fs.readFileSync('src/rtb/i18n/es.json', 'utf8')) as Record<string, string>;
  assert.equal(es['Range too small to judge'], 'rango demasiado chico para juzgar');
  assert.equal(notJudgedReason({ exact: true, judged: false, partsChecked: false, high: null, low: null }, 'range'), 'range');
  assert.equal(notJudgedReason({ exact: true, judged: true, partsChecked: false, high: null, low: null }, 'range'), null);
  assert.equal(notJudgedReason(undefined, 'history'), 'history');
});

test('all styles draw marks with side colours and neutral shapes; off makes zero calls; approximate forms hollow/dashed; all palettes keep ink', () => {
  for (const style of [undefined, 'delta', 'volume', 'cells'] as const) {
    for (const palette of [pDay, pDark]) {
      const data = dataOf(twoBars()), frame = stressFrame();
      const slot = 180, rowH = 32, ph = 640, priceSpan = ph / rowH, pw = slot * 2.4;
      const v = new View({ t0: T - 0.37 * M1, t1: T + 2.03 * M1, p0: 98, p1: 98 + priceSpan });
      const r = recordCtx(), lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
      paintAt(1);
      try { (style ? FOOTPRINT_STYLES.find(s => s.id === style)!.paint : paintFootprint)(r.ctx, data, lod, '1m', v, pw, ph, palette, undefined, { marks: null, settings: settings({ ...allSignals, signalPocPath: false }), signals: frame }); } finally { paintAt(null); }
      assert.ok(r.ops.some(op => op.type === 'text'), `${style ?? 'bars'} prints figures`);
      assert.ok(r.ops.some(op => op.type === 'stroke'), 'marks forming candle outlined');
    }
  }
  const data = dataOf(twoBars()), off = recordCtx();
  const v = new View({ t0: T - 0.37 * M1, t1: T + 2.03 * M1, p0: 98, p1: 118 });
  paintSignalMarks(off.ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, '1m', v, 180 * 2.4, 640, pDay, footprintLayout(180), settings({}), null);
  assert.equal(off.ops.length, 0);
  assert.ok(footprintText(pDay).length > 0 && footprintText(pDark).length > 0);
});

test('POC path draws base line in the row gap, gap connectors and nodes; off or approximate draws none; colour follows profile choice', () => {
  const bars = [
    { t: T, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 10, 0), row(101, 500, 0)] },
    { t: T + M1, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [row(100, 10, 0), row(101, 10, 0), row(102, 500, 0)] },
  ];
  const data = dataOf(bars);
  const frame = new SignalsView().frame({ data, settings: settings(allSignals), view: { t0: T, t1: T + M1 }, tfMs: M1, now: T + 2 * M1 + SETTLE, sourceNow: T + 2 * M1 + SETTLE, markets: [], prints: null });
  const slot = 180, pw = slot * 2, ph = 420, layout = signalRowLayout(footprintLayout(slot), settings(allSignals));
  const view = new View({ t0: T, t1: T + M1, p0: 95, p1: 95 + 420 / 24 });
  const r = recordCtx();
  paintSignalPocPath(r.ctx, frame.path, { barAlpha: 1 }, M1, view, pw, ph, pDay, settings({ ...allSignals, signalPocPath: true }), layout);
  assert.ok(r.ops.length > 0, 'path draws lines and nodes');
  const off = recordCtx();
  paintSignalPocPath(off.ctx, frame.path, { barAlpha: 1 }, M1, view, pw, ph, pDay, settings({ ...allSignals, signalPocPath: false }), layout);
  assert.equal(off.ops.length, 0);
  const approxData = dataOf(bars);
  approxData.bars.set(T + M1, { ...approxData.bars.get(T + M1)!, minutes: 0 }); approxData.version++;
  const approxFrame = new SignalsView().frame({ data: approxData, settings: settings(allSignals), view: { t0: T, t1: T + M1 }, tfMs: M1, now: T + 2 * M1 + SETTLE, sourceNow: T + 2 * M1 + SETTLE, markets: [], prints: null });
  const r2 = recordCtx();
  paintSignalPocPath(r2.ctx, approxFrame.path, { barAlpha: 1 }, M1, new View({ t0: T + M1, t1: T + 2 * M1, p0: 95, p1: 95 + 420 / 24 }), pw, ph, pDay, settings({ ...allSignals, signalPocPath: true }), layout);
  assert.equal(r2.ops.length, 0, 'incomplete candle omitted, path broken');
  const cache = new CandleValueCache(), r4 = recordCtx();
  paintCandleUnderlay(r4.ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, M1, view, pw, ph, pDay, settings({ signalPocPath: true }), cache, T + 2 * M1 + SETTLE, frame);
  assert.ok(r4.ops.length > 0);
  assert.equal(cache.computations, 0, 'path-only underlay computes no candle-level value');
});

test('mode takes the signal switches over and gives each back; one remembered switch on by default; layouts and old snapshots', () => {
  assert.equal(defaultModeState().signals, true);
  assert.equal(readModeState({ signals: 'no' }).signals, true);
  assert.equal(readModeState({ signals: false }).signals, false);
  assert.equal(updateModeSettings(defaultModeState(), { signals: false }).signals, false);
  const before = { signalExhaustion: false, signalUnusual: true, signalOrders: false, signalPocPath: true };
  const snap = modeSnapshotOf({ show: { footprint: true, stats: true }, barStats: ['vol'], footprint: before }, { t0: 0, t1: 10, p0: 1, p1: 2 }, false, 1000, { coin: 'BTC', marketId: 'binance:BTCUSDT:perp' });
  assert.equal(snap.signalExhaustion, false); assert.equal(snap.signalUnusual, true); assert.equal(snap.signalOrders, false); assert.equal(snap.signalPocPath, true);
  const entered = enter(defaultModeState(), snap, { plotW: 412, tfMs: M1, phonePortrait: true, dpr: 1 });
  assert.deepEqual(entered.patch!.signals, { signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true });
  const left = leave(entered.state, 2000);
  assert.deepEqual(left.patch!.signals, before);
  const offMode = updateModeSettings(defaultModeState(), { signals: false });
  const enteredOff = enter(offMode, snap, { plotW: 412, tfMs: M1, phonePortrait: true, dpr: 1 });
  assert.deepEqual(enteredOff.patch!.signals, { signalExhaustion: false, signalUnusual: false, signalOrders: false, signalPocPath: false });
  assert.deepEqual(leave(enteredOff.state, 2000).patch!.signals, before);
  const oldSnap = { ...snap } as Record<string, unknown>;
  for (const key of ['signalExhaustion', 'signalUnusual', 'signalOrders', 'signalPocPath']) delete oldSnap[key];
  const oldLoaded = readModeState({ snapshot: oldSnap }).snapshot!;
  assert.equal(oldLoaded.signalExhaustion, undefined);
  const oldEntered = enter(defaultModeState(), oldLoaded, { plotW: 412, tfMs: M1, phonePortrait: true, dpr: 1 });
  assert.equal(oldEntered.patch!.signals, undefined);
  assert.equal(leave(oldEntered.state, 2000).patch!.signals, undefined);
  assert.ok(zoomTarget({ plotW: 412, tfMs: M1, setting: 'auto', phonePortrait: true, numberSize: 'medium', signals: true }).slotPx
    > zoomTarget({ plotW: 412, tfMs: M1, setting: 'auto', phonePortrait: true, numberSize: 'medium', signals: false }).slotPx);
});

test('panel section has four switches, size control, default note, legend and live notes; all packs carry the keys and no auction text', () => {
  const src = fs.readFileSync('src/app/footprint/signal-panel.ts', 'utf8');
  for (const key of ['Signals', 'Exhaustion at the extremes', 'Unusual cells', 'Large orders in their cell', 'Point-of-control path between candles', 'Smallest large order']) assert.ok(src.includes(`t('${key}')`), `panel key ${key}`);
  assert.ok(src.includes("ours(t('Signals'))"));
  assert.ok(src.includes('signal-legend'));
  assert.ok(src.includes('Default $1.5M'));
  assert.equal(signalLegendItems().length, 6);
  assert.ok(!signalLegendItems().some(item => item.key === ('auction' as string)));
  for (const key of ['exhaustion', 'unusual', 'orders', 'path', 'zone', 'untouched'] as const) assert.ok(signalLegendSvg(key, { text: '#000', muted: '#555', poc: '#80f', candleUp: '#0a0', candleDown: '#a00', panel: '#fff' }).includes('svg'));
  const es = JSON.parse(fs.readFileSync('src/rtb/i18n/es.json', 'utf8')) as Record<string, string>;
  assert.equal(es['Signals'], 'Señales');
  assert.equal(es['Exhaustion at the extremes'], 'Agotamiento en los extremos');
  assert.equal(es['Unusual cells'], 'Celdas fuera de lo normal');
  assert.equal(es['Large orders in their cell'], 'Órdenes grandes en su celda');
  assert.equal(es['Point-of-control path between candles'], 'Camino del POC entre velas');
  assert.equal(es['Range too small to judge'], 'rango demasiado chico para juzgar');
  assert.ok(!Object.keys(es).some(k => /Unfinished auction/.test(k)));
  const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'];
  const first = Object.keys(JSON.parse(fs.readFileSync(`src/rtb/i18n/${codes[0]}.json`, 'utf8'))).sort();
  for (const code of codes) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.deepEqual(Object.keys(pack).sort(), first, `${code}: same overlay keys`);
    for (const key of ['Signals', 'Exhaustion at the extremes', 'Unusual cells', 'Large orders in their cell', 'Point-of-control path between candles', 'Smallest large order', 'Signals in the mode', 'Range too small to judge', 'Not judged on some candles:', 'Turn the four footprint signals (exhaustion, unusual cells, large orders and the point-of-control path) on while in the mode; off turns them off. Leaving restores the signal switches you had.', 'Default $1.5M (BTC-sized): on a live day of BTC, with at most 3 rows a candle, it marked about 0.4 rows a candle at 1m, 1.3 at 5m, 2.4 at 15m and 3 at 1h; choose any size from $25,000 up.']) {
      assert.ok(typeof pack[key] === 'string' && pack[key]!.trim().length > 0 && pack[key] !== key, `${code}: ${key}`);
    }
    const guide = JSON.parse(fs.readFileSync(`src/rtb/guide/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.ok(Object.keys(guide).some(k => k.startsWith('In the **Footprint** panel, the **Signals** section')), `${code}: guide signals intro translated`);
  }
  const doc = fs.readFileSync('docs/rtb/footprint-mode.md', 'utf8');
  for (const phrase of ['zonesPoc', 'zone and point-of-control switches', 'boot restore']) assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()), `footprint-mode.md mentions ${phrase}`);
});

test('signal guide tells the means and limits, with Spanish names and no auction text', () => {
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  const esGuide = JSON.parse(fs.readFileSync('src/rtb/guide/i18n/es.json', 'utf8')) as Record<string, string>;
  const esText = Object.values(esGuide).join(' ');
  for (const phrase of ['Agotamiento en los extremos', 'Celdas fuera de lo normal', 'Órdenes grandes en su celda', 'Camino del POC entre velas', 'rango demasiado chico para juzgar']) assert.ok(esText.includes(phrase), `Spanish guide mentions ${phrase}`);
  for (const phrase of ['equal price bands', '21-row and a 26-row', 'three strongest rows', 'not proof', 'cut at 5,000', 'not judged', 'hollow', 'dashed']) assert.ok(guide.toLowerCase().includes(phrase.toLowerCase()), `guide explains ${phrase}`);
  assert.ok(!/auction|subasta/i.test(guide));
  assert.ok(!/auction|subasta/i.test(esText));
});

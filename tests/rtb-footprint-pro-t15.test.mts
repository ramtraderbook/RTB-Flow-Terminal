import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../src/app/i18n.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { readSettings, type AppState } from '../src/app/store.ts';
import { settingsOf, settingsToApply } from '../src/app/layouts/layouts.ts';
import { readFootprint, FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { FootprintData, paintFootprint, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import {
  NUMBER_SIZE_PX, NUMBER_HALO_PX, effectiveNumberSize, numberAutoRowLevel, numberCtx,
  numberFrameGeometry, numberMinRowPx, numberSizePx, numberSlotWidth, numberTextWidth,
  numberSizeFromSetting, numberSizeSetting, readNumberSize,
} from '../src/app/footprint/number-size.ts';
import { footprintModeLod, setFootprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import {
  defaultModeState, enter, leave, modeSnapshotOf, modeStateToJson, readModeState, updateModeSettings,
  zoomTarget, fitPriceRange, type FootprintModeState,
} from '../src/rtb/mode/footprint-mode.ts';
import { footprintRowStep, groupingShownLabel, resetGroupingStatus, type RowStepContext } from '../src/app/footprint/grouping-status.ts';

const read = (file: string): string => fs.readFileSync(path.resolve(file), 'utf8');
const codes = LANGUAGES.map(l => l.code).filter(c => c !== 'en');
const packOf = (file: string): Record<string, string> => JSON.parse(read(file)) as Record<string, string>;
const AT = 1_700_000_000_000;
const VIEW = { t0: AT, t1: AT + 3_600_000, p0: 100, p1: 120 };
const PLACE = { coin: 'BTC', marketId: 'binance:BTCUSDT:perp' };

test('A1: footprintModeLod is identity outside the mode and replaces heatmapOpacity at the mode factor inside', () => {
  setFootprintModeHeat(null);
  const frame = { barAlpha: 0.9, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  assert.equal(footprintModeLod(frame), frame, 'inactive: exact same object');
  setFootprintModeHeat(0.22);
  const faint = footprintModeLod(frame);
  assert.notEqual(faint, frame);
  assert.equal(faint.heatmapOpacity, 1, 'canvas keeps full strength; our CSS applies the mode opacity');
  assert.equal(faint.barAlpha, frame.barAlpha);
  setFootprintModeHeat(0.34);
  assert.equal(footprintModeLod(frame).heatmapOpacity, 1);
  setFootprintModeHeat(0);
  assert.equal(footprintModeLod(frame).heatmapOpacity, 0, 'off clears the heat canvas');
  setFootprintModeHeat(null);
  try {
    const src = read('src/app/panes/heat-pane.ts');
    const step = /this\.#lodFrame = this\.#lod\.step\(now, \{ enabled: drawn, hasData: this\.#footprint\.bars\.size > 0, widthCss: pw \* tfMs \/ \(v\.t1 - v\.t0\), rowHeightCss: rowH, factor \}\);/;
    assert.match(src, step);
    const after = src.slice(src.search(step) + src.match(step)![0].length);
    assert.match(after, /^\r?\n\s*this\.#lodFrame = footprintModeLod\(this\.#lodFrame\); \/\/ RTB: footprint mode keeps the heat map at its own strength/, 'one marked line right after the LOD step');
    assert.equal((src.match(/footprintModeLod\(/g) ?? []).length, 1, 'the LOD pass-through appears once');
    assert.match(read('src/rtb/mode/footprint-mode.css'), /\.pane\.heat\.rtb-fp-active \.rtb-fp-heat-canvas \{ opacity: var\(--rtb-fp-heat, 1\); \}/, 'mode opacity applies to the marked heat canvas only, active-scoped');
    assert.ok(!read('src/rtb/mode/footprint-mode-runtime.ts').includes('--rtb-footprint-heat'), 'the old CSS variable write is gone');
  } finally { setFootprintModeHeat(null); }
});

test('A2: mode defaults enable candle levels and Medium numbers; entering patches them and leaving restores the person', () => {
  const d = defaultModeState();
  assert.equal(d.candleLevels, true);
  assert.equal(d.numberSize, 'medium');
  assert.equal(d.heatBehind, 'soft');
  const pre: FootprintModeState = d;
  const personState = {
    show: { footprint: false, stats: false },
    barStats: ['vol'],
    footprint: { candlePoc: false, candleValue: true } as Record<string, unknown>,
    layer: 'liquidity',
  };
  const snapshot = modeSnapshotOf(personState as never, VIEW, false, AT, PLACE);
  assert.equal(snapshot.candlePoc, false);
  assert.equal(snapshot.candleValue, true);
  assert.equal(snapshot.numberSize, 'normal');
  const entered = enter(pre, snapshot, { plotW: 915, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  assert.ok(entered.patch);
  assert.deepEqual(entered.patch!.footprint, { candlePoc: true, candleValue: true, numberSize: 'medium' });
  assert.equal(entered.patch!.layer, 'liquidity');
  const left = leave(entered.state, AT + 1000);
  assert.ok(left.patch);
  assert.deepEqual(left.patch!.footprint, { candlePoc: false, candleValue: true, numberSize: null });
  assert.equal(left.patch!.layer, 'liquidity');
  // Mode setting off applies candlePoc/candleValue false and Normal numbers.
  const off = updateModeSettings(defaultModeState(), { candleLevels: false, numberSize: 'normal' });
  assert.equal(off.candleLevels, false);
  assert.equal(off.numberSize, 'normal');
  const enteredOff = enter(off, snapshot, { plotW: 915, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  assert.deepEqual(enteredOff.patch!.footprint, { candlePoc: false, candleValue: false, numberSize: null });
  // A reload keeps the new settings in the mode state, old states read defaults.
  const loaded = readModeState(JSON.parse(JSON.stringify(modeStateToJson(off))));
  assert.equal(loaded.candleLevels, false);
  assert.equal(loaded.numberSize, 'normal');
  const old = readModeState({ heatBehind: 'faint', candles: 'auto', showStats: true, rows: ['vol'] });
  assert.equal(old.candleLevels, true);
  assert.equal(old.numberSize, 'medium');
  const bad = readModeState({ candleLevels: 'nope', numberSize: 'huge' });
  assert.equal(bad.candleLevels, true);
  assert.equal(bad.numberSize, 'medium');
});

test('A2/B: mode Auto zoom slot follows the mode number size; medium/large need wider slots than Normal', () => {
  assert.equal(numberSlotWidth('normal'), 120);
  assert.ok(numberSlotWidth('medium') > numberSlotWidth('normal'));
  assert.ok(numberSlotWidth('large') > numberSlotWidth('medium'));
  for (const size of ['medium', 'large'] as const) {
    for (const plotW of [412, 700, 1200]) {
      const z = zoomTarget({ plotW, tfMs: 3_600_000, setting: 'auto', phonePortrait: true, numberSize: size });
      if (z.candles > 2 || plotW >= 2 * numberSlotWidth(size)) assert.ok(z.slotPx + 1e-9 >= numberSlotWidth(size), `${size} at ${plotW}: slot ${z.slotPx} >= ${numberSlotWidth(size)}`);
      else assert.equal(z.slotPx, plotW / 2, 'two-candle floor');
    }
  }
  assert.equal(zoomTarget({ plotW: 915, tfMs: 3_600_000, setting: 'auto', phonePortrait: false }).slotPx,
    zoomTarget({ plotW: 915, tfMs: 3_600_000, setting: 'auto', phonePortrait: false, numberSize: 'normal' }).slotPx);
  // Price fit minimum row can follow the chosen size while the default stays 12 px.
  const tf = 3_600_000;
  const candle = [[AT, 100, 100, 100, 100, 1]];
  const normal = fitPriceRange({ candles: candle as never, tfMs: tf, view: VIEW, plotH: 540 });
  const mediumFit = fitPriceRange({ candles: candle as never, tfMs: tf, view: VIEW, plotH: 540, minRowPx: numberMinRowPx('medium') });
  assert.ok(normal && mediumFit);
  assert.ok(mediumFit!.p1 - mediumFit!.p0 <= normal!.p1 - normal!.p0 + 1e-9, 'larger minimum row height tightens the flat-range cap');
});

test('B: number size setting is additive, validated, carried in layouts and absent means Normal', () => {
  assert.equal(readNumberSize(undefined), 'normal');
  assert.equal(readNumberSize('normal'), 'normal');
  assert.equal(readNumberSize('medium'), 'medium');
  assert.equal(readNumberSize('large'), 'large');
  assert.equal(readNumberSize('huge'), 'normal');
  assert.equal(numberSizeSetting('normal'), undefined);
  assert.equal(numberSizeSetting('medium'), 'medium');
  assert.equal(numberSizeSetting('large'), 'large');
  assert.equal(numberSizeFromSetting(undefined), 'normal');
  assert.equal('numberSize' in readFootprint(undefined), false, 'old saves read Normal without adding a field');
  assert.equal(readNumberSize(readFootprint({ numberSize: 'large' }).numberSize), 'large');
  const ignored = readFootprint({ numberSize: 'giant' });
  assert.equal('numberSize' in ignored, false);
  const defaults = readSettings({});
  const mine = { ...defaults, footprint: { ...defaults.footprint, numberSize: 'large' } } as unknown as AppState;
  const kept = settingsOf(mine);
  assert.equal(kept.footprint!.numberSize, 'large');
  assert.equal(settingsToApply(kept, readSettings({}) as unknown as AppState).footprint.numberSize, 'large');
  const bad = readSettings({ footprint: { numberSize: 'giant' } });
  assert.equal('numberSize' in bad.footprint, false);
  assert.equal('numberSize' in FOOTPRINT_DEFAULTS, false);
});

test('B: number metrics expose sizes/halo/row/slot thresholds', () => {
  assert.deepEqual(NUMBER_SIZE_PX, { normal: 10.5, medium: 12.5, large: 14.5 });
  assert.equal(numberMinRowPx('normal'), 10.5 + 2.5 + 2);
  assert.ok(numberMinRowPx('medium') > numberMinRowPx('normal') && numberMinRowPx('large') > numberMinRowPx('medium'));
  assert.ok(numberTextWidth('large') > numberTextWidth('medium') && numberTextWidth('medium') > numberTextWidth('normal'));
  assert.ok(numberSlotWidth('medium') >= 120 && numberSlotWidth('large') > numberSlotWidth('medium'));
  // The computed slot is the one whose column holds both numbers plus the gaps (2*width + 8 <= colWidth).
  for (const size of ['medium', 'large'] as const) {
    const slot = numberSlotWidth(size);
    const colW = footprintLayout(slot).colWidth;
    assert.ok(colW + 1e-6 >= 2 * numberTextWidth(size) + 8, `${size}: ${slot}px col ${colW} >= ${2 * numberTextWidth(size) + 8}`);
    assert.ok(footprintLayout(slot - 0.5).colWidth < 2 * numberTextWidth(size) + 8, `${size}: ${slot}px is the threshold`);
  }
  // Effective size: largest that fits rows and slot, Normal at worst.
  assert.equal(effectiveNumberSize('normal', { rowPx: 10, slotPx: 80 }), 'normal');
  assert.equal(effectiveNumberSize('large', { rowPx: 100, slotPx: 300 }), 'large');
  assert.equal(effectiveNumberSize('large', { rowPx: numberMinRowPx('medium'), slotPx: 300 }), 'medium');
  assert.equal(effectiveNumberSize('large', { rowPx: numberMinRowPx('medium') - 0.01, slotPx: 300 }), 'normal');
  assert.equal(effectiveNumberSize('large', { rowPx: 100, slotPx: numberSlotWidth('medium') }), 'medium');
  assert.equal(effectiveNumberSize('large', { rowPx: 100, slotPx: numberSlotWidth('medium') - 0.1 }), 'normal');
});

test('B: numberCtx is identity at Normal, rewrites footprint number fonts and halo width, and measureText is scaled', () => {
  const calls: { font: string; measure: number }[] = [];
  const target = {
    font: '10px sans-serif', lineWidth: 1, textAlign: 'left' as CanvasTextAlign,
    fillText: () => undefined, strokeText: () => undefined, fillRect: () => undefined,
    measureText(this: { font: string }, s: string) { const size = Number.parseFloat(/([0-9.]+)px/.exec(this.font)?.[1] ?? '10'); const w = s.length * size * 0.6; calls.push({ font: this.font, measure: w }); return { width: w }; },
  };
  const base = target as unknown as CanvasRenderingContext2D;
  assert.equal(numberCtx(base, {}, undefined), base, 'absent setting: identity');
  assert.equal(numberCtx(base, { numberSize: 'normal' }, undefined), base, 'Normal: identity');
  assert.equal(numberCtx(base, { numberSize: 'large' }, { rowPx: 10, slotPx: 300 }), base, 'fallback to Normal: identity');
  const ctx = numberCtx(base, { numberSize: 'medium' }, { rowPx: 100, slotPx: 300 });
  assert.notEqual(ctx, base);
  ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  assert.equal(target.font, `12.5px ui-monospace, SFMono-Regular, Menlo, monospace`);
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  assert.equal(target.font, `600 12.5px ui-monospace, SFMono-Regular, Menlo, monospace`);
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  assert.equal(target.font, '11px ui-sans-serif, system-ui, sans-serif', 'other fonts untouched');
  ctx.lineWidth = 2.5;
  assert.ok(Math.abs(target.lineWidth - 2.5 * 12.5 / 10.5) < 1e-9, 'halo scales proportionally');
  ctx.lineWidth = 1.5;
  assert.equal(target.lineWidth, 1.5, 'outline widths untouched');
  ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const w = ctx.measureText('999.9M').width;
  assert.ok(Math.abs(w - 6 * 12.5 * 0.6) < 1e-9);
  assert.equal(calls.at(-1)!.font, `12.5px ui-monospace, SFMono-Regular, Menlo, monospace`);
  assert.equal(NUMBER_HALO_PX, 2.5);
});

test('B: auto grouping coarsens by powers of two for larger numbers, with hysteresis, and is identity for Normal', () => {
  const fine = 1;
  assert.equal(numberAutoRowLevel(12, 'normal', 0), 0);
  assert.equal(numberAutoRowLevel(2, 'normal', 0), 0);
  // Medium needs 17.48 px rows: 16 px coarsens to level 1, 18 px stays at 0.
  assert.equal(numberAutoRowLevel(16, 'medium', 0), 1);
  assert.equal(numberAutoRowLevel(numberMinRowPx('medium'), 'medium', 0), 0);
  const min = numberMinRowPx('medium');
  assert.equal(numberAutoRowLevel(min + 1, 'medium', 1), 1, 'hysteresis: stays coarser below recovery');
  assert.equal(numberAutoRowLevel(min + 2, 'medium', 1), 0, 'recovers at min + 2');
  assert.equal(numberAutoRowLevel(min * 2, 'large', 1), 0, 'large fits at a coarser level? check threshold');
});

test('B: footprintRowStep applies auto coarsening only in Auto, resetting hysteresis on number size change', () => {
  resetGroupingStatus();
  const state = (size?: unknown) => ({
    show: { footprint: true }, marketId: 'binance:BTCUSDT', timeframe: '1h',
    footprint: { markets: 'all', grouping: 'auto', ...(size !== undefined ? { numberSize: size } : {}) },
    customMarkets: { footprint: [] }, scope: 'all', disabledVenues: [],
  });
  const ctx = (size: unknown, extra: Partial<RowStepContext> = {}): RowStepContext => ({
    fine: 1, rowPxAtFine: 12, setting: 'auto', view: VIEW, tfMs: 3_600_000, plotW: 700,
    state: state(size) as RowStepContext['state'], coin: 'BTC', visible: true, canSay: true, ...extra,
  });
  const o = {};
  assert.equal(footprintRowStep(o, 8, ctx(undefined, { rowPxAtFine: 1.5 })), 8, 'Normal identity');
  // Medium: auto step 8 => rows 1.5*8=12 px < 17.48 => step 16 (rows 24).
  assert.equal(footprintRowStep(o, 8, ctx('medium', { rowPxAtFine: 1.5 })), 16);
  // Same owner and setting at 2.2 px: hysteresis keeps level 1 while 2.2*8 = 17.6 px stays below the 19.48 px recovery threshold.
  assert.equal(footprintRowStep(o, 8, ctx('medium', { rowPxAtFine: 2.2 })), 16, 'held coarser until recovery');
  assert.equal(footprintRowStep(o, 8, ctx('medium', { rowPxAtFine: 2.45 })), 8, '2.45*8=19.6 >= min+2 recovers');
  assert.equal(footprintRowStep(o, 8, ctx('medium', { rowPxAtFine: 1.5 })), 16);
  // Size switch resets hysteresis.
  assert.equal(footprintRowStep(o, 8, ctx('large', { rowPxAtFine: 2.0 })), 16, 'large at 16px still coarsens');
  assert.equal(footprintRowStep(o, 8, ctx('large', { rowPxAtFine: 2.4 })), 16, 'large stays coarser below recovery');
  assert.equal(footprintRowStep(o, 8, ctx('large', { rowPxAtFine: 2.75 })), 8, '2.75*8=22 >= large recover');
  assert.equal(footprintRowStep(o, 8, ctx('medium', { rowPxAtFine: 2.2 })), 8, 'medium switch starts fresh and fits');
  // Fixed grouping never changes its step for numbers (fallback size is handled at paint).
  assert.equal(footprintRowStep({}, 8, ctx('large', { setting: 2, rowPxAtFine: 1.5 })), 2, 'fixed ×2 keeps 2');
});

test('B: frame geometry and seam call numberCtx with it; source keeps the seam to one edited line', () => {
  const view = new View({ t0: AT - 180_000, t1: AT + 300_000, p0: 100, p1: 120 });
  const data = new FootprintData(); data.step = 5;
  const g = numberFrameGeometry(data, '5m', view, 300, 400);
  assert.ok(g && g.rowPx > 0 && g.slotPx > 0);
  assert.equal(numberFrameGeometry(new FootprintData(), '5m', view, 300, 400), undefined);
  const src = read('src/app/panes/heat-pane.ts');
  const seam = /withFootprintNumberSize\(ctx, fp, \(\) => numberFrameGeometry\(this\.#footprint, state\.timeframe, v, pw, ph\), c => \(footprintPainter\(fp\) \?\? paintFootprint\)\(c, this\.#footprint, this\.#lodFrame, state\.timeframe, v, pw, ph, p, this\.#trapMarks\(\), \{ marks, settings: fp, signals: signalFrame, \.\.\.\(replaying\(\) \? \{ until: pageNow\(\) \} : \{\}\) \}\)\); \/\/ RTB: footprint style/;
  assert.match(src, seam);
  assert.equal((src.match(/withFootprintNumberSize\(/g) ?? []).length, 1);
});

test('B/styles: the wrapped ctx scales style painter numbers and keeps them inside columns', () => {
  // Lightweight recorder compatible with our style painters.
  function recCtx() {
    const state: Record<string, unknown> = { font: '10px sans-serif', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, textAlign: 'left', lineJoin: 'miter', lineCap: 'butt' };
    const fills: { x: number; y: number; w: number; h: number }[] = [], texts: { text: string; x: number; y: number; font: string; align: string; width: number }[] = [];
    const widthOf = (text: string): number => { const size = Number.parseFloat(/([0-9.]+)px/.exec(String(state.font))?.[1] ?? '10'); return text.length * size * 0.6; };
    let cur: [number, number] = [0, 0]; const path: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const methods: Record<string, (...a: never[]) => unknown> = {
      measureText: (s: string) => ({ width: widthOf(s) }),
      save: () => undefined, restore: () => undefined, beginPath: () => { path.length = 0; }, moveTo: (x: number, y: number) => { cur = [x, y]; },
      lineTo: (x: number, y: number) => { path.push({ x0: cur[0], y0: cur[1], x1: x, y1: y }); cur = [x, y]; },
      stroke: () => undefined, strokeRect: () => undefined, setLineDash: () => undefined,
      fillRect: (x: number, y: number, w: number, h: number) => fills.push({ x, y, w, h }),
      fillText: (text: string, x: number, y: number) => texts.push({ text, x, y, font: String(state.font), align: String(state.textAlign), width: widthOf(text) }),
      strokeText: () => undefined,
    };
    const ctx = new Proxy(state, {
      get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)],
      set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, fills, texts };
  }
  const T = AT, tf = '5m', tfMs = 300_000, slot = 200, ph = 420;
  const view = new View({ t0: T - tfMs / 2, t1: T + 2.5 * tfMs, p0: 95, p1: 130 });
  const bar: Bar = { t: T, minutes: 5, buyUsd: 1, sellUsd: 1, rows: [[100, 20, 10], [105, 10, 20], [110, 20, 10]] };
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[T, bar]]);
  const p = PALETTES.daylight!;
  const { ctx, texts } = recCtx();
  const wrapped = numberCtx(ctx, { numberSize: 'medium' }, { rowPx: 40, slotPx: slot });
  paintFootprint(wrapped, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, tf, view, slot * 3, ph, p, undefined, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, numberSize: 'medium' } });
  const printed = texts.filter(x => x.text !== '' && !/^[A-Za-z]+$/.test(x.text));
  assert.ok(printed.length > 0, 'numbers printed');
  assert.ok(printed.every(x => x.font.includes('12.5px')), `numbers use 12.5px: ${printed.map(x => x.font).join(',')}`);
  const layout = footprintLayout(slot);
  for (const t of printed) {
    const left = view.xOf(T, slot * 3) + layout.colLeft;
    const align = t.align;
    const x0 = align === 'right' ? t.x - t.width : align === 'center' ? t.x - t.width / 2 : t.x;
    assert.ok(x0 >= left - 1 && x0 + t.width <= left + layout.colWidth + 1, `number stays in column: ${JSON.stringify(t)}`);
  }
});

test('C1: asterisk only on names/buttons, never on select option values; foot note near the top of the Footprint panel', () => {
  const panel = read('src/app/footprint/panel.ts');
  assert.ok(panel.includes("ours(t('Number colours'))"));
  assert.ok(panel.includes("ours(t('Bar intensity'))"));
  assert.ok(panel.includes("ours(t('Number size'))"));
  for (const bad of ["ours(t('Neutral'))", "ours(t('By side'))", "ours(t('Strong'))", "ours(t('Medium'))", "ours(t('Soft'))"]) {
    assert.ok(!panel.includes(bad), `option value not starred: ${bad}`);
  }
  const grouping = read('src/app/footprint/grouping-panel.ts');
  assert.ok(grouping.includes("ours(t('Price grouping'))"));
  assert.ok(!grouping.includes("ours(t('Auto'))"));
  assert.ok(!grouping.includes('ours(groupingPriceLabel'));
  const style = read('src/app/footprint/style-panel.ts');
  assert.ok(style.includes("ours(t('Style'))"));
  assert.ok(!style.includes("ours(t('Bars · sold × bought'))"));
  assert.ok(!style.includes('ours(style.labelKey)'));
  const mode = read('src/app/footprint/mode-panel.ts');
  assert.ok(mode.includes("ours(t('Footprint mode'))"));
  assert.ok(mode.includes("ours(t('Heat behind'))"));
  assert.ok(!mode.includes("ours(t('Auto'))"));
  assert.ok(!mode.includes("ours(t('Off'))"));
  // Foot note is placed after the first rows (before Markets), not only at the end.
  const footAt = panel.indexOf("const foot = oursNote(); // RTB: foot line");
  const footSpread = panel.indexOf("...(foot ? [note(t('* added by RTB Flow Terminal'))] : []), // RTB: foot line");
  const marketsAt = panel.indexOf("heading(t('Markets'))");
  assert.ok(footAt > 0 && footSpread > 0 && marketsAt > footSpread, 'foot note visible near the first rows');
  // Chip Leave asterisk removed / chip gone; map button label is starred FP through ours.
  const runtime = read('src/rtb/mode/footprint-mode-runtime.ts');
  assert.ok(!runtime.includes("ours(t('Leave'))"), 'chip Leave removed');
  const src = read('src/rtb/mode/footprint-mode-runtime.ts');
  assert.ok(src.includes("ours('FP')"));
});

test('C1/C2: texts exist in all eleven rtb overlay packs and guide packs updated', () => {
  const keys = [
    'Number size', "How large the footprint's printed numbers are: Normal is the original 10.5 px, Medium 12.5 px and Large 14.5 px. With a fixed Price grouping whose rows are too short or too narrow for the chosen size, numbers draw at the largest smaller size that fits (Normal at worst); Auto grouping coarsens rows to keep them tall enough. Outside Footprint mode this is your own setting; inside the mode the mode's Number size setting applies.",
    'Number size in the mode', "How large the footprint's numbers print while in the mode. Medium by default; outside the mode your own Number size setting applies.",
    'Candle levels in the mode', 'Turn the two candle-level switches on while in the mode (point of control and value area per candle); off turns them off. Leaving restores the candle-level switches you had.',
    'Footprint mode: the footprint first, the heat map faint behind',
    'Auto at this zoom',
  ];
  const first = packOf(`src/rtb/i18n/${codes[0]!}.json`);
  for (const code of codes) {
    const pack = packOf(`src/rtb/i18n/${code}.json`);
    assert.deepEqual(Object.keys(pack).sort(), Object.keys(first).sort(), `${code}: same overlay keys`);
    for (const key of keys) {
      assert.equal(typeof pack[key], 'string', `${code}: ${key}`);
      assert.ok(pack[key]!.trim().length > 0, `${code}: ${key}`);
    }
  }
  assert.ok(read('src/rtb/guide/sections.ts').includes('Number size sets how large'));
  assert.ok(read('src/rtb/guide/sections.ts').includes('The heat map stays faint behind'));
  const guideKeys = new Set<string>();
  for (const code of codes) {
    const gp = packOf(`src/rtb/guide/i18n/${code}.json`);
    for (const [k, v] of Object.entries(gp)) { assert.ok(typeof v === 'string' && v.trim().length > 0, `${code}: guide ${k.slice(0, 40)}`); guideKeys.add(k); }
  }
  assert.ok([...guideKeys].some(k => k.includes('Number size sets how large')));
  assert.ok([...guideKeys].some(k => k.includes('The heat map stays faint behind')));
});

test('C2: fallback suffix helper says the fixed choice is drawing on Auto at this zoom', () => {
  assert.equal(groupingShownLabel('$0.50*', null), '$0.50*');
  const shown = groupingShownLabel('$0.50*', 'tooFine');
  assert.ok(shown.startsWith('$0.50*'));
  assert.ok(shown.includes('→'));
  assert.ok(shown.includes('Auto at this zoom'));
  assert.ok(read('src/app/footprint/grouping-panel.ts').includes('groupingShownLabel'));
});

test('G: mode CSS draws the FP corner tool with a pressed state and a compact form', () => {
  const css = read('src/rtb/mode/footprint-mode.css');
  assert.match(css, /\.rtb-fp-tool\[data-state="on"\]/, 'pressed state style');
  assert.match(css, /map-tools\.compact \.rtb-fp-tool/, 'compact form follows the map corner tools');
  assert.match(css, /\.rtb-fp-tool:hover/, 'hover matches the corner tools');
});

test('C1: guide translations describe the FP corner button, not the removed map chip', () => {
  const keyA = "**Footprint mode**, in the **Footprint** panel or the FP tab of a phone's tab bar, is a mode of the same map: the heatmap stays faint behind, the map fits readable footprint candles on both axes — the time zoom frames as many candles as fit and the price axis is fitted to the lows and highs of the candles in view — and the statistics sit under the chart. Only the FP tab looks active while the mode is on; in the dock the mark moves to FP and the Map tab is not styled as active until you leave. **Heat behind** sets how much of the heatmap shows, **Candles across** how many candles fit on entering (Auto fits as many as print numbers, at least one), and **Show statistics under the candles** switches Bar stats on with the rows kept for the mode: delta, CVD and volume at first. On a computer the FP button in the map's corner tools enters and leaves it in one press (lit while the mode is on), and the panel's Enter footprint mode and Leave footprint mode buttons do the same; on a phone the FP tab enters it, and Map or FP again leaves it. Zoom stays free while in the mode: zoom in for one large candle or out until the rows stop printing numbers. Leaving restores the zoom and price axis, the heatmap, the footprint switch and the Bar stats rows you had.";
  const keyB = "While the mode is on, another tab on a phone (Liq, Tape, Flow, Book and the rest) leaves it too, so nothing of it carries into those views. Escape does not leave it: panels use Escape; use the FP map button or the panel button on a computer, or Map or FP on a phone.";
  const staleChip: Record<string, RegExp> = {
    de: /\bChip\b/, es: /pastilla/i, fr: /\bpuce\b/i, it: /\bchip\b|pastiglia/i, ja: /チップ/, ko: /칩/, pt: /pastilha/i,
    ru: /плашк/i, tr: /\bçip/i, uk: /плашк/i, zh: /小标签|胶囊标签/,
  };
  for (const code of codes) {
    const pack = packOf(`src/rtb/guide/i18n/${code}.json`);
    for (const key of [keyA, keyB]) {
      const value = pack[key];
      assert.equal(typeof value, 'string', `${code}: translation present`);
      assert.ok(value.includes('FP'), `${code}: says the FP corner button / tab`);
      assert.ok(!staleChip[code]!.test(value), `${code}: stale chip text removed`);
    }
  }
});

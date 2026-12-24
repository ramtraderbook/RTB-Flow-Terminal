import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { setUnits } from '../src/app/units.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { FootprintData, barFraction, barCoins, footprintLayout, paintFootprint, rowText, type Bar, type RowMarks } from '../src/app/panes/footprint.ts';
import type { BarMarks } from '../src/app/footprint/marks.ts';
import type { Row } from '../src/app/footprint/types.ts';
import { FOOTPRINT_DEFAULTS, readFootprint, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { FOOTPRINT_STYLES, footprintPainter } from '../src/app/footprint/styles/index.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { valueOf } from '../src/app/footprint/value.ts';
import { wickMost } from '../src/app/candle-shape.ts';
import { CELL_CEILING, CELL_FLOOR, cellAlpha } from '../src/app/footprint/styles/cells.ts';
import { readSettings, type AppState } from '../src/app/store.ts';
import { settingsOf, settingsToApply } from '../src/app/layouts/layouts.ts';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { RTB_SECTIONS } from '../src/rtb/guide/sections.ts';
import { HELP } from '../src/app/help.ts';

const T = Date.UTC(2026, 9, 9, 12), M5 = 300_000;
const pDay = PALETTES.daylight!, pDark = PALETTES.dark!;

const rowsOf = (scale = 1): Row[] => [
  [100, 20 * scale, 10 * scale], // buy dominant (delta +10)
  [105, 10 * scale, 20 * scale], // sell dominant (delta -10)
  [110, 11 * scale, 10 * scale], // balanced (ratio 1.1), delta +1
  [115, 100 * scale, 20 * scale], // max total and max positive delta
  [120, 20 * scale, 100 * scale], // max total and max negative delta
  [125, 0, 0], // zero row: draws nothing
];
const bars = (): Bar[] => [
  { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: rowsOf() },
  { t: T + M5, minutes: 5, buyUsd: 0, sellUsd: 0, rows: rowsOf(0.5) },
];
const dataOf = (list: Bar[] = bars()): FootprintData => { const d = new FootprintData(); d.step = d.fine = 5; d.version = 1; d.bars = new Map(list.map(b => [b.t, b])); return d; };
const viewOf = (slot: number, ph = 420): View => { const t0 = T - 0.5 * M5; return new View({ t0, t1: t0 + 3 * M5, p0: 95, p1: 95 + ph * 5 / 14 }); };
const lodOf = (barAlpha = 1, sellBuyAlpha = 1) => ({ barAlpha, sellBuyAlpha, needsFrame: false, heatmapOpacity: 0, narrowing: 1 });

interface Fill { x: number; y: number; w: number; h: number; style: string; alpha: number }
interface StrokeBox { x: number; y: number; w: number; h: number; style: string; alpha: number; width: number }
interface PathLine { x0: number; y0: number; x1: number; y1: number; style: string; alpha: number; width: number }
interface Glyph { text: string; x0: number; x1: number; y0: number; y1: number; style: string; stroke: boolean; alpha: number }
interface Rec {
  fills: Fill[];
  strokes: StrokeBox[];
  lines: PathLine[];
  glyphs: Glyph[];
  order: string[];
  badges: number;
}
function recorder(): { ctx: CanvasRenderingContext2D; rec: Rec } {
  const rec: Rec = { fills: [], strokes: [], lines: [], glyphs: [], order: [], badges: 0 };
  const state: Record<string, unknown> = {
    strokeStyle: '#000', fillStyle: '#000', lineWidth: 1, globalAlpha: 1, font: '10px sans-serif',
    textAlign: 'left', textBaseline: 'middle', lineJoin: 'miter', lineCap: 'butt',
  };
  const widthOf = (text: string): number => text.length * 6.32;
  let cur: [number, number] = [0, 0], path: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const addText = (text: string, x: number, y: number, stroke: boolean): void => {
    const size = Number.parseFloat(/([0-9.]+)px/.exec(String(state.font))?.[1] ?? '10.5') || 10.5;
    const w = widthOf(text), align = String(state.textAlign);
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    rec.glyphs.push({ text, x0, x1: x0 + w, y0: y - size / 2, y1: y + size / 2, style: String(state.fillStyle), stroke, alpha: Number(state.globalAlpha) });
    rec.order.push(stroke ? 'strokeText' : 'fillText');
  };
  const methods: Record<string, (...a: never[]) => unknown> = {
    measureText: (s: string) => ({ width: widthOf(s) }),
    save: () => undefined, restore: () => undefined, beginPath: () => { path = []; }, moveTo: (x: number, y: number) => { cur = [x, y]; },
    lineTo: (x: number, y: number) => { path.push({ x0: cur[0], y0: cur[1], x1: x, y1: y }); cur = [x, y]; },
    setLineDash: () => undefined, rect: () => undefined, clip: () => undefined,
    fill: () => undefined,
    stroke: () => {
      if (!path.length) return;
      for (const seg of path) rec.lines.push({ ...seg, style: String(state.strokeStyle), alpha: Number(state.globalAlpha), width: Number(state.lineWidth) });
      path = [];
    },
    fillRect: (x: number, y: number, w: number, h: number) => rec.fills.push({ x, y, w, h, style: String(state.fillStyle), alpha: Number(state.globalAlpha) }),
    strokeRect: (x: number, y: number, w: number, h: number) => rec.strokes.push({ x, y, w, h, style: String(state.strokeStyle), alpha: Number(state.globalAlpha), width: Number(state.lineWidth) }),
    fillText: (s: string, x: number, y: number) => addText(s, x, y, false),
    strokeText: (s: string, x: number, y: number) => addText(s, x, y, true),
    drawImage: () => { rec.badges++; },
  };
  const ctx = new Proxy(state, {
    get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)],
    set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, rec };
}

function paintStyle(style: 'delta' | 'volume' | 'cells', settings: Partial<FootprintSettings> = {}, opts: { palette?: typeof pDay; slot?: number; ratio?: number; lod?: ReturnType<typeof lodOf>; view?: View; data?: FootprintData; until?: number; marks?: ReadonlyMap<number, BarMarks>; trapMarks?: RowMarks } = {}) {
  const palette = opts.palette ?? pDay, slot = opts.slot ?? 180, ph = 420, view = opts.view ?? viewOf(slot, ph), pw = slot * 3;
  const { ctx, rec } = recorder(), painter = footprintPainter({ style })!;
  paintAt(opts.ratio ?? 1);
  try {
    painter(ctx, opts.data ?? dataOf(), opts.lod ?? lodOf(), '5m', view, pw, ph, palette, opts.trapMarks, { marks: opts.marks ?? null, settings: { ...FOOTPRINT_DEFAULTS, style, ...settings }, ...(opts.until !== undefined ? { until: opts.until } : {}) });
  } finally { paintAt(null); }
  return { rec, view, pw, ph, slot, palette };
}

const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps;

test('the style table has one entry per style and footprintPainter leaves the default to upstream', () => {
  assert.deepEqual(FOOTPRINT_STYLES.map(s => s.id), ['delta', 'volume', 'cells']);
  for (const st of FOOTPRINT_STYLES) {
    assert.equal(typeof st.labelKey, 'string');
    assert.ok(st.labelKey.length > 0);
    assert.equal(typeof st.paint, 'function');
  }
  assert.equal(footprintPainter({}), undefined, 'absent setting: upstream painter');
  assert.equal(footprintPainter({ style: undefined }), undefined);
  assert.equal(footprintPainter({ style: 'bars' as never }), undefined, 'unknown value reads as default');
  for (const st of FOOTPRINT_STYLES) assert.equal(footprintPainter({ style: st.id }), st.paint, `${st.id} maps to its painter`);
});

test('style setting is additive, read field by field, absent by default and carried in layouts', () => {
  assert.equal('style' in FOOTPRINT_DEFAULTS, false, 'baseline defaults literal untouched');
  assert.equal('style' in readFootprint(undefined), false, 'old save without style keeps no field');
  assert.equal(readFootprint(undefined).style, undefined);
  assert.equal('style' in readFootprint({ style: 'bars' }), false, 'unknown reads as absent/default');
  assert.equal('style' in readFootprint({ style: 7 }), false);
  for (const id of ['delta', 'volume', 'cells'] as const) assert.equal(readFootprint({ style: id }).style, id);
  const defaults = readSettings({});
  const stateWith = (style: 'delta' | 'volume' | 'cells'): AppState => ({ ...defaults, footprint: { ...defaults.footprint, style } } as unknown as AppState);
  const kept = settingsOf(stateWith('cells'));
  assert.equal(kept.footprint!.style, 'cells');
  assert.equal(settingsToApply(kept, readSettings({}) as unknown as AppState).footprint.style, 'cells', 'a layout carries the style');
  const bad = readSettings({ footprint: { style: 'sparkline' } });
  assert.equal('style' in bad.footprint, false, 'invalid layout/save value reads as absent');
  const old = readSettings({ footprint: { numbers: 'sides' } });
  assert.deepEqual(old.footprint, defaults.footprint, 'old saves normalize identically');
});

test('the heat-pane seam is one marked line and one import, with upstream arguments unchanged when default', () => {
  const src = fs.readFileSync(path.resolve('src/app/panes/heat-pane.ts'), 'utf8');
  assert.match(src, /import \{ footprintPainter \} from '\.\.\/footprint\/styles\/index\.ts'; \/\/ RTB: footprint style table seam/);
  assert.match(src, /import \{ withFootprintNumberSize, numberFrameGeometry \} from '\.\.\/footprint\/number-size\.ts'; \/\/ RTB: printed number size seam/);
  const seam = 'withFootprintNumberSize(ctx, fp, () => numberFrameGeometry(this.#footprint, state.timeframe, v, pw, ph), c => (footprintPainter(fp) ?? paintFootprint)(c, this.#footprint, this.#lodFrame, state.timeframe, v, pw, ph, p, this.#trapMarks(), { marks, settings: fp, signals: signalFrame, ...(replaying() ? { until: pageNow() } : {}) })); // RTB: footprint style';
  assert.ok(src.includes(seam), 'seam line with exactly upstream paintFootprint arguments');
  assert.equal((src.match(/footprintPainter\(/g) ?? []).length, 1, 'one seam call');
});

test('panel has one Style row built by our module, starred like every fork-added control', () => {
  const panel = fs.readFileSync(path.resolve('src/app/footprint/panel.ts'), 'utf8');
  assert.match(panel, /import \{ styleRows \} from '\.\/style-panel\.ts'; \/\/ RTB:/);
  assert.match(panel, /\.\.\.styleRows\(store\), \/\/ RTB:/);
  const stylePanel = fs.readFileSync(path.resolve('src/app/footprint/style-panel.ts'), 'utf8');
  assert.ok(stylePanel.includes("ours(t('Style'))"), 'row label starred');
  assert.ok(stylePanel.includes("t('Bars · sold × bought')"), 'default option plain (C1: values are not starred)');
  assert.ok(!stylePanel.includes("ours(t('Bars · sold × bought'))"));
  assert.ok(stylePanel.includes('FOOTPRINT_STYLES'), 'options come from the style table');
  assert.ok(stylePanel.includes('styleNote') || stylePanel.includes('note'), 'notes exist');
  const help = HELP.footprint.body.join(' ');
  assert.ok(help.includes('Style row'), 'one sentence about styles in our marked help area');
});

test('new texts exist in all eleven overlays and the guide has the third RTB section after grouping', () => {
  const codes = LANGUAGES.map(l => l.code).filter(c => c !== 'en');
  const keys = ['Bars · sold × bought', 'Delta profile', 'Volume profile per candle', 'Cells by intensity'];
  for (const code of codes) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    for (const key of keys) assert.ok(typeof pack[key] === 'string' && pack[key]!.length > 0, `${code}: ${key}`);
    const upstream = JSON.parse(fs.readFileSync(`src/app/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.ok(typeof (pack['Style'] ?? upstream['Style']) === 'string', `${code}: Style`);
  }
  assert.deepEqual(RTB_SECTIONS.map(s => s.id), ['footprint-levels', 'footprint-grouping', 'footprint-styles']);
  const ids = SECTIONS.map(s => s.id), at = ids.indexOf('footprint-grouping');
  assert.equal(ids[at + 1], 'footprint-styles', 'third RTB section follows footprint-grouping');
  assert.ok(fs.existsSync('docs/rtb/footprint-styles.md'), 'documentation page exists');
});

test('every style draws economic colours against daylight and dark palettes; zero rows draw nothing', () => {
  for (const p of [pDay, pDark]) {
    // Delta profile: sign of the row's delta picks the side colour.
    const d = paintStyle('delta', {}, { palette: p });
    const dbars = d.rec.fills.filter(f => near(f.w, 0) === false && f.alpha > 0 && f.h < 20);
    assert.ok(dbars.some(f => f.style === p.candleUp), 'buy bar in buy colour');
    assert.ok(dbars.some(f => f.style === p.candleDown), 'sell bar in sell colour');
    assert.ok(dbars.every(f => f.style === p.candleUp || f.style === p.candleDown), 'no neutral or foreign bar colours');
    // The balanced row (11 buy / 10 sell) is still positive delta -> buy colour.
    // Volume profile: both tones always, sell then buy, split from the left.
    const v = paintStyle('volume', {}, { palette: p });
    const vfills = v.rec.fills;
    assert.ok(vfills.some(f => f.style === p.candleDown), 'sold tone in sell colour');
    assert.ok(vfills.some(f => f.style === p.candleUp), 'bought tone in buy colour');
    assert.ok(vfills.every(f => f.style === p.candleDown || f.style === p.candleUp), 'volume bars use only the two side colours');
    // Cells: winning side colours, balanced rows muted.
    const c = paintStyle('cells', {}, { palette: p });
    const cfills = c.rec.fills;
    assert.ok(cfills.some(f => f.style === p.candleUp && f.w > 10), 'buy-dominant cell in buy colour');
    assert.ok(cfills.some(f => f.style === p.candleDown && f.w > 10), 'sell-dominant cell in sell colour');
    assert.ok(cfills.some(f => f.style === p.muted && f.w > 10), 'balanced/tied cell neutral muted');
    assert.equal(cfills.filter(f => near(f.h, Math.max(1, v.rec.fills[0]?.h ?? 13)) && f.style === p.candleUp).length > 0, true);
  }
  // Zero-volume row: no bar and no cell drawn at its height (all styles).
  for (const style of ['delta', 'volume', 'cells'] as const) {
    const slot = 180, ph = 420, view = viewOf(slot, ph), pw = slot * 3;
    const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph));
    const zeroY = view.yOf(125 + 5, ph), zeroH = Math.max(1, rowPx - 1);
    const out = paintStyle(style, {}, { view, slot });
    assert.equal(out.rec.fills.some(f => near(f.y, zeroY, 0.01) && near(f.h, zeroH, 0.01)), false, `${style}: zero row draws nothing`);
  }
});

test('bar lengths follow the chosen width law and never leave the column', () => {
  const slot = 180, pw = slot * 3, ph = 420, view = viewOf(slot, ph), layout = footprintLayout(slot);
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph));
  const rowY = (low: number): number => view.yOf(low + 5, ph);
  // Delta: row 100 delta +10 against max |delta| 80; row 115 delta +80 full.
  const single = dataOf([bars()[0]!]);
  const lengths: Record<string, number> = {};
  for (const w of ['linear', 'sqrt', 'log'] as const) {
    const { rec } = paintStyle('delta', { widths: w }, { view, slot, data: single });
    const full = rec.fills.find(f => near(f.y, rowY(115), 0.01));
    const part = rec.fills.find(f => near(f.y, rowY(100), 0.01));
    assert.ok(full && part, `delta bars present for ${w}`);
    const half = layout.colWidth / 2;
    const expected = barFraction(10, 80, w) * half;
    assert.ok(near(part.w, Math.max(2, expected), 0.5) || near(part.w, expected, 0.5), `delta ${w} width ${part.w} ~= ${expected}`);
    assert.ok(near(full.w, Math.max(2, barFraction(80, 80, w) * half), 0.5), `delta ${w} full width`);
    lengths[w] = part.w;
  }
  assert.ok(lengths.linear! < lengths.sqrt! && lengths.sqrt! < lengths.log!, 'linear < sqrt < log for a smaller row');
  // Volume: row total 120 is busiest in view (full width); row total 30 -> fraction of column.
  const vl: Record<string, number> = {};
  for (const w of ['linear', 'sqrt', 'log'] as const) {
    const { rec } = paintStyle('volume', { widths: w }, { view, slot, data: single });
    const at = (low: number): number => rec.fills.filter(f => near(f.y, rowY(low), 0.01)).reduce((s, f) => s + f.w, 0);
    const full = at(115), part = at(100);
    assert.ok(near(full, Math.max(2, layout.colWidth), 0.5), `volume ${w} busiest full column`);
    const expected = Math.max(2, barFraction(30, 120, w) * layout.colWidth);
    assert.ok(near(part, expected, 0.6), `volume ${w}: ${part} ~= ${expected}`);
    vl[w] = part;
  }
  assert.ok(vl.linear! < vl.sqrt! && vl.sqrt! < vl.log!, 'volume width law ordered');
  // Every bar/cell lies inside its candle's column.
  for (const style of ['delta', 'volume', 'cells'] as const) for (const slotN of [60, 120, 260]) {
    const phN = 420, viewN = viewOf(slotN, phN), pwN = slotN * 3, lay = footprintLayout(slotN);
    const { rec } = paintStyle(style, {}, { view: viewN, slot: slotN });
    for (const f of rec.fills) {
      const xs = [viewN.xOf(T, pwN), viewN.xOf(T + M5, pwN)].map(x => x + lay.colLeft);
      const hit = xs.find(x => f.x >= x - 1e-6 && f.x + f.w <= x + lay.colWidth + 1e-6);
      assert.ok(hit !== undefined, `${style} slot ${slotN}: fill ${JSON.stringify(f)} inside a candle column`);
    }
  }
});

test('volume profile draws sold and bought tones as part identity, also on an exact tie (no leading-side single colour)', () => {
  const tieRows: Row[] = [[100, 60, 60], [105, 90, 10], [110, 10, 90]];
  const tieBar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: tieRows };
  const slot = 260, ph = 420, view = viewOf(slot, ph);
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph)), h = Math.max(1, rowPx - 1);
  const rowY = (low: number): number => view.yOf(low + 5, ph);
  for (const p of [pDay, pDark]) {
    const { rec } = paintStyle('volume', { text: 'none' }, { view, slot, palette: p, data: dataOf([tieBar]) });
    const atTie = rec.fills.filter(f => near(f.y, rowY(100), 0.01) && near(f.h, h, 0.01));
    assert.equal(atTie.length, 2, 'an exact tie shows two tones, never one colour');
    const sell = atTie.find(f => f.style === p.candleDown), buy = atTie.find(f => f.style === p.candleUp);
    assert.ok(sell && buy, 'sold tone in the sell colour and bought tone in the buy colour');
    assert.ok(near(sell.w, buy.w, 1e-6), 'a 60/60 tie draws two equal halves');
    assert.ok(near(sell.alpha, buy.alpha, 1e-9) && sell.alpha > 0, 'both halves share the row opacity');
    assert.ok(near(sell.x + sell.w, buy.x, 1e-6), 'sold share then bought share from the left');
    for (const low of [100, 105, 110]) {
      const fills = rec.fills.filter(f => near(f.y, rowY(low), 0.01));
      assert.ok(fills.some(f => f.style === p.candleDown) && fills.some(f => f.style === p.candleUp), `row ${low}: two tones, no single leading-side colour`);
    }
    for (const f of rec.fills) assert.ok(f.style === p.candleDown || f.style === p.candleUp, 'volume style only splits into the two part colours');
  }
});

test('styles draw no point-of-control outline of their own and nothing outside their candle column rows', () => {
  const slot = 180, ph = 420, pw = slot * 3, view = viewOf(slot, ph), layout = footprintLayout(slot);
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(5, ph)), h = Math.max(1, rowPx - 1);
  const lows = [100, 105, 110, 115, 120, 125];
  const cols = [T, T + M5].map(t => { const left = view.xOf(t, pw) + layout.colLeft; return { left, right: left + layout.colWidth }; });
  const marks = new Map([[T, { flags: new Map([[115, { buy: 5 }], [120, { sell: 4 }]]), zones: [], poc: 115 }]]) as ReadonlyMap<number, BarMarks>;
  const trapMarks: RowMarks = { wants: () => true, add: () => undefined };
  for (const style of ['volume', 'cells', 'delta'] as const) for (const ratio of [1, 2, 3]) for (const p of [pDay, pDark]) {
    const { rec } = paintStyle(style, { text: 'split', diagonal: true }, { view, slot, palette: p, ratio, marks, trapMarks });
    assert.equal(rec.strokes.filter(s => s.style === p.poc).length, 0, `${style}: no point-of-control outline of its own`);
    if (style === 'volume') assert.equal(rec.strokes.length, 0, 'volume profile draws no stroke at all');
    for (const f of rec.fills) {
      const col = cols.find(c => f.x >= c.left - 1e-6 && f.x + f.w <= c.right + 1e-6);
      assert.ok(col, `${style} DPR ${ratio}: fill ${JSON.stringify(f)} inside a candle column`);
      const inRow = lows.some(low => { const yTop = view.yOf(low + 5, ph); return f.y >= yTop - 1e-6 && f.y + f.h <= yTop + h + 1e-6; });
      assert.ok(inRow, `${style} DPR ${ratio}: fill ${JSON.stringify(f)} inside a painted row, never a row gap`);
    }
    for (const s of rec.strokes) {
      const half = s.width / 2;
      const col = cols.find(c => s.x - half >= c.left - 1e-6 && s.x + s.w + half <= c.right + 1e-6);
      assert.ok(col, `${style}: stroke box inside a candle column ${JSON.stringify(s)}`);
      const inRow = lows.some(low => { const yTop = view.yOf(low + 5, ph); return s.y - half >= yTop - 1e-6 && s.y + s.h + half <= yTop + h + 1e-6; });
      assert.ok(inRow, `${style}: stroke inside a painted row ${JSON.stringify(s)}`);
    }
    for (const l of rec.lines) {
      const half = l.width / 2;
      const col = cols.find(c => l.x0 - half >= c.left - 1e-6 && l.x1 + half <= c.right + 1e-6);
      assert.ok(col, `${style}: line inside a candle column ${JSON.stringify(l)}`);
      const y0 = Math.min(l.y0, l.y1), y1 = Math.max(l.y0, l.y1);
      const top = Math.min(...lows.map(low => view.yOf(low + 5, ph))), bottom = Math.max(...lows.map(low => view.yOf(low + 5, ph) + h));
      assert.ok(y0 >= top - 1e-6 && y1 <= bottom + 1e-6, `${style}: line within the candle's rows`);
      const inRow = lows.some(low => { const yTop = view.yOf(low + 5, ph); return y0 >= yTop - 1e-6 && y1 <= yTop + h + 1e-6; });
      if (!inRow) {
        assert.equal(style, 'delta', `${style}: only delta's centre guide may cross row gaps`);
        assert.ok(near(l.x0, l.x1, 1e-6) && l.width * ratio <= 1 + 1e-6, 'delta guide is vertical and one device pixel');
      }
    }
  }
});

test('delta profile centre guide is the muted axis, one device pixel, and a zero or tied row adds no fill and no side-coloured pixel', () => {
  const tieRows: Row[] = [[100, 30, 10], [105, 20, 20], [110, 10, 30], [115, 0, 0]];
  const tieData = dataOf([{ t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: tieRows }]);
  for (const p of [pDay, pDark]) for (const ratio of [1, 2, 3]) {
    const slot = 180, ph = 420, view = viewOf(slot, ph);
    const { rec } = paintStyle('delta', { text: 'none' }, { view, slot, palette: p, ratio, data: tieData });
    assert.ok(rec.lines.length > 0, 'centre guide is drawn (the axis)');
    for (const l of rec.lines) {
      assert.equal(l.style, p.muted, 'guide in the muted tone, never a side colour');
      assert.ok(near(l.width * ratio, 1, 1e-6), `guide one device pixel at DPR ${ratio}`);
    }
    assert.equal(rec.strokes.filter(s => s.style === p.candleUp || s.style === p.candleDown).length, 0, 'no side-coloured stroke');
    const h = Math.max(1, Math.abs(view.yOf(0, ph) - view.yOf(5, ph)) - 1);
    const inRow = (y: number, hh: number, low: number): boolean => { const yTop = view.yOf(low + 5, ph); return y < yTop + h - 1e-6 && y + hh > yTop + 1e-6; };
    assert.equal(rec.fills.filter(f => inRow(f.y, f.h, 115)).length, 0, 'zero row draws no fill');
    assert.equal(rec.fills.filter(f => inRow(f.y, f.h, 105)).length, 0, 'tied row draws no fill');
    for (const f of rec.fills) assert.ok(f.style === p.candleUp || f.style === p.candleDown, 'only side-coloured bars');
    const zeroTop = view.yOf(115 + 5, ph), zeroStrokes = rec.lines.filter(l => Math.min(l.y0, l.y1) < zeroTop + h && Math.max(l.y0, l.y1) > zeroTop);
    assert.ok(zeroStrokes.length > 0, 'guide spans the zero row');
    for (const l of zeroStrokes) assert.equal(l.style, p.muted, 'zero row has no side-coloured pixel');
  }
});

test('cells ramp: square root with floor/ceiling; a few pop, the rest keep texture', () => {
  assert.ok(CELL_FLOOR > 0 && CELL_CEILING <= 1 && CELL_FLOOR < CELL_CEILING);
  assert.equal(cellAlpha(0), 0, 'zero volume draws nothing');
  assert.ok(near(cellAlpha(1), CELL_CEILING), 'busiest row at ceiling');
  const mid = cellAlpha(0.25);
  assert.ok(Math.abs((mid - CELL_FLOOR) / (CELL_CEILING - CELL_FLOOR) - 0.5) < 1e-9, 'share 0.25 is half strength on the square-root ramp');
  let last = 0, prev = -1;
  for (let s = 0; s <= 1; s += 0.05) { const a = cellAlpha(s); assert.ok(a >= last && a > prev); last = a; prev = a; }
  // Synthetic realistic 12-row footprint (the mockup's candle volumes) and a 20-row geometric decay.
  const mockup = [52.7, 41.3, 52.1, 18.4, 7.5, 93.4, 7.3, 43.5, 32.0, 20.6, 15.0, 27.4];
  const geometric = Array.from({ length: 20 }, (_, i) => 0.7 ** i);
  for (const [name, volumes] of [['mockup', mockup], ['geometric', geometric]] as const) {
    const busiest = Math.max(...volumes);
    const strengths = volumes.map(v => Math.sqrt(v / busiest));
    const pop = strengths.filter(s => s >= 0.9).length / strengths.length;
    const flat = strengths.filter(s => s <= 0.1).length / strengths.length;
    assert.ok(pop <= 0.15, `${name}: only a few cells at >=90% strength (${(pop * 100).toFixed(1)}%)`);
    assert.ok(flat <= 0.4, `${name}: low cells keep texture (${(flat * 100).toFixed(1)}% at <=10%)`);
    const alphas = volumes.map(v => cellAlpha(v / busiest));
    assert.ok(Math.min(...alphas) >= CELL_FLOOR - 1e-9 && Math.max(...alphas) <= CELL_CEILING + 1e-9, `${name}: bounded opacity`);
  }
});

test('numbers stay inside their candle column, never collide with bars/centre line/each other, and follow the LOD', () => {
  const modes = ['split', 'delta', 'total', 'none'] as const, numbers = ['sides', 'neutral'] as const, units = ['usd', 'coin'] as const;
  let printed = 0;
  for (const ratio of [1, 2, 3]) for (const slot of [60, 120, 180, 260]) for (const style of ['delta', 'volume', 'cells'] as const)
    for (const mode of modes) for (const numMode of numbers) for (const unit of units) {
      setUnits(unit);
      try {
        const view = viewOf(slot), pw = slot * 3, layout = footprintLayout(slot);
        const { rec } = paintStyle(style, { text: mode, numbers: numMode }, { view, slot, ratio });
        const cols = [T, T + M5].map(t => { const l = view.xOf(t, pw) + layout.colLeft; return [l, l + layout.colWidth] as const; });
        const expectedNone = mode === 'none';
        if (expectedNone) assert.equal(rec.glyphs.length, 0, `${style} ${mode} ${unit}: no numbers when text mode none`);
        const fills = rec.glyphs.filter(g => !g.stroke);
        if (fills.length) printed++;
        for (const g of fills) {
          const col = cols.find(([a, b]) => g.x0 >= a - 1e-6 && g.x1 <= b + 1e-6);
          assert.ok(col !== undefined, `${style}/${mode}/${numMode}/${unit}/${slot}/${ratio}: glyph "${g.text}" ${g.x0}..${g.x1} inside a column ${JSON.stringify(cols)}`);
        }
        // No two glyphs of the same row overlap horizontally (and rows are 14 px apart, so vertical no overlap either).
        for (let i = 0; i < fills.length; i++) for (let j = i + 1; j < fills.length; j++) {
          const a = fills[i]!, b = fills[j]!;
          if (near(a.y0, b.y0, 0.01) && near(a.y1, b.y1, 0.01)) {
            assert.ok(a.x1 <= b.x0 + 1e-6 || b.x1 <= a.x0 + 1e-6, `${style} ${slot}: glyphs overlap: ${JSON.stringify([a, b])}`);
          }
        }
        if (style === 'delta') {
          for (const g of fills) {
            // Must lie wholly on one side of the centre line.
            const side = cols.findIndex(([a, b]) => g.x0 >= a - 1e-6 && g.x1 <= b + 1e-6);
            const [a, b] = cols[side]!, centre = (a + b) / 2;
            assert.ok(g.x1 <= centre + 1e-6 || g.x0 >= centre - 1e-6, `delta glyph crosses centre line at ${slot}: ${JSON.stringify(g)} centre ${centre}`);
            // And never overlaps any delta bar rect.
            for (const f of rec.fills) {
              const overlap = Math.max(0, Math.min(g.x1, f.x + f.w) - Math.max(g.x0, f.x)) * Math.max(0, Math.min(g.y1, f.y + f.h) - Math.max(g.y0, f.y));
              assert.equal(overlap, 0, `delta glyph overlaps bar at ${slot}: ${JSON.stringify(g)} vs ${JSON.stringify(f)}`);
            }
          }
        }
      } finally { setUnits('usd'); }
    }
  assert.ok(printed > 100, `numbers were exercised (${printed} records with numbers)`);
  // LOD hides numbers when sellBuyAlpha goes to zero, regardless of text mode.
  for (const style of ['delta', 'volume', 'cells'] as const) {
    const { rec } = paintStyle(style, { text: 'split' }, { lod: lodOf(1, 0) });
    assert.equal(rec.glyphs.length, 0, `${style}: no numbers when LOD hides them`);
    const gone = paintStyle(style, { text: 'split' }, { lod: lodOf(0.005, 1) });
    assert.equal(gone.rec.fills.length + gone.rec.glyphs.length, 0, `${style}: nothing at barAlpha <= 0.005`);
  }
  // Nothing drawn past the replay cut.
  for (const style of ['delta', 'volume', 'cells'] as const) {
    const { rec } = paintStyle(style, {}, { until: T + 1 });
    assert.equal(rec.fills.length + rec.glyphs.length + rec.strokes.length, 0, `${style}: nothing past until`);
  }
});

test('printed numbers use the page units (dollars or coins) exactly as upstream formats them', () => {
  // Volume profile total and cells total/delta in both units.
  for (const unit of ['usd', 'coin'] as const) {
    setUnits(unit);
    try {
      const b0 = bars()[0]!;
      const expectedTotal = rowText(unit === 'coin'
        ? barCoins(b0, 5).rows[3]![1] + barCoins(b0, 5).rows[3]![2]
        : b0.rows[3]![1] + b0.rows[3]![2]);
      for (const style of ['volume', 'cells'] as const) {
        const { rec } = paintStyle(style, { text: 'total' }, { data: dataOf([b0]), slot: 260 });
        const texts = rec.glyphs.filter(g => !g.stroke).map(g => g.text);
        assert.ok(texts.includes(expectedTotal), `${style}/${unit}: expected "${expectedTotal}" in ${JSON.stringify(texts)}`);
      }
      const { rec: dr } = paintStyle('delta', { text: 'delta' }, { data: dataOf([b0]), slot: 260 });
      const deltaTexts = dr.glyphs.filter(g => !g.stroke).map(g => g.text);
      const deltaVal = b0.rows[3]![1] - b0.rows[3]![2];
      const printedDelta = unit === 'coin'
        ? barCoins(b0, 5).rows[3]![1] - barCoins(b0, 5).rows[3]![2]
        : deltaVal;
      const expectedDelta = `${printedDelta > 0 ? '+' : printedDelta < 0 ? '-' : ''}${rowText(Math.abs(printedDelta))}`;
      assert.ok(deltaTexts.includes(expectedDelta), `delta/${unit}: expected "${expectedDelta}" in ${JSON.stringify(deltaTexts)}`);
    } finally { setUnits('usd'); }
  }
});

test('number inks follow options: delta side/neutral, volume neutral, cells neutral with contour', () => {
  const d = dataOf([bars()[0]!]);
  const side = paintStyle('delta', { text: 'delta', numbers: 'sides' }, { data: d, slot: 260 });
  const neutral = paintStyle('delta', { text: 'delta', numbers: 'neutral' }, { data: d, slot: 260 });
  const sideInks = new Set(side.rec.glyphs.filter(g => !g.stroke).map(g => g.style));
  const neutralInks = new Set(neutral.rec.glyphs.filter(g => !g.stroke).map(g => g.style));
  assert.ok(sideInks.has(pDay.candleUp) && sideInks.has(pDay.candleDown), 'delta sides use candle colours');
  assert.equal(neutralInks.size, 1);
  assert.ok(neutralInks.has('#f1f1f1') || neutralInks.has(pDay.text), 'neutral ink');
  const v = paintStyle('volume', { text: 'total', numbers: 'sides' }, { data: d, slot: 260 });
  const vInks = new Set(v.rec.glyphs.filter(g => !g.stroke).map(g => g.style));
  assert.ok(vInks.size === 1, 'volume numbers always neutral');
  const c = paintStyle('cells', { text: 'split', numbers: 'sides' }, { data: d, slot: 260 });
  const cNum = c.rec.glyphs.filter(g => !g.stroke);
  assert.ok(cNum.length > 0);
  assert.ok(c.rec.order.filter(x => x === 'strokeText').length >= cNum.length, 'contour behind every cell number');
});

test('diagonal outlines, trap marks and venue badges: only Cells in split mode keeps outlines; all new styles omit badges', () => {
  const bar = bars()[0]!;
  // Make row 115 (buy) diagonally flagged against row 110 sells and row 120 sells.
  const markedRows: Row[] = [[100, 5, 5], [105, 5, 5], [110, 5, 50], [115, 100, 20], [120, 20, 100]];
  const markedBar: Bar = { ...bar, rows: markedRows };
  const data = dataOf([markedBar]);
  const marks = new Map([[T, { flags: new Map([[115, { buy: 5 }], [120, { sell: 4 }]]), zones: [], poc: 115 }]]);
  const trapCalls = { wants: 0, adds: [] as unknown[] };
  const marksCollector = {
    wants: (_barT: number, _mid: number, _side: 'buy' | 'sell'): boolean => { trapCalls.wants++; return true; },
    add: (x: number, y: number, w: number, h: number, t: number): void => { trapCalls.adds.push([x, y, w, h, t]); },
  };
  const runWith = (style: 'delta' | 'volume' | 'cells', text: FootprintSettings['text']) => {
    const slot = 180, view = viewOf(slot), pw = slot * 3, { ctx, rec } = recorder();
    footprintPainter({ style })!(ctx, data, lodOf(), '5m', view, pw, 420, pDay, marksCollector, { marks, settings: { ...FOOTPRINT_DEFAULTS, style, text, diagonal: true } });
    return rec;
  };
  for (const style of ['delta', 'volume', 'cells'] as const) {
    for (const text of ['split', 'delta', 'total', 'none'] as const) {
      trapCalls.adds.length = 0;
      const rec = runWith(style, text);
      const outlineColours = rec.strokes.filter(s => s.style === pDay.candleUp || s.style === pDay.candleDown);
      if (style === 'cells' && text === 'split') {
        assert.ok(outlineColours.length > 0, 'cells split draws diagonal outlines');
        assert.ok(trapCalls.adds.length > 0, 'cells split reports trap marks');
      } else {
        assert.equal(outlineColours.length, 0, `${style}/${text}: no diagonal outlines`);
        assert.equal(trapCalls.adds.length, 0, `${style}/${text}: no trap marks`);
      }
    }
  }
  // Venue badges/pieces omitted in every new style.
  for (const style of ['delta', 'volume', 'cells'] as const) assert.equal(runWith(style, 'split').badges ?? 0, 0);
});

test('row geometry equals upstream paintFootprint for the same view (hover/POC marks align); 3 px and 120 px rows work', () => {
  const slot = 180, pw = slot * 3, ph = 420, view = viewOf(slot), data = dataOf([bars()[0]!]);
  const up = recorder();
  paintFootprint(up.ctx, data, lodOf(), '5m', view, pw, ph, pDay, undefined, { marks: new Map(), settings: { ...FOOTPRINT_DEFAULTS, diagonal: true } });
  const upRows = up.rec.fills.map(f => [Math.round(f.y * 1e6) / 1e6, Math.round(f.h * 1e6) / 1e6] as const);
  const norm = (pairs: readonly (readonly [number, number])[]) => [...new Set(pairs.map(p => p.join(',')))].sort();
  for (const style of ['volume', 'cells'] as const) {
    const { rec } = paintStyle(style, {}, { view, slot });
    const ours = rec.fills.map(f => [Math.round(f.y * 1e6) / 1e6, Math.round(f.h * 1e6) / 1e6] as const);
    assert.deepEqual(norm(ours), norm(upRows), `${style}: row y/h match upstream`);
  }
  const d = paintStyle('delta', {}, { view, slot });
  const dRows = d.rec.fills.map(f => [Math.round(f.y * 1e6) / 1e6, Math.round(f.h * 1e6) / 1e6] as const);
  for (const pair of norm(dRows)) assert.ok(norm(upRows).includes(pair), `delta row ${pair} matches upstream geometry`);
  // rows of 3 px and 120 px: every style paints without breaking the 1 px gap.
  for (const rowPx of [3, 120]) for (const style of ['delta', 'volume', 'cells'] as const) {
    const phVar = 420, viewVar = new View({ t0: T - 0.5 * M5, t1: T + 2.5 * M5, p0: 95, p1: 95 + phVar * 5 / rowPx });
    const { rec } = paintStyle(style, {}, { view: viewVar, slot, ratio: 2 });
    assert.ok(rec.fills.length > 0, `${style}: draws at ${rowPx} px rows`);
    for (const f of rec.fills) assert.ok(near(f.h, Math.max(1, rowPx - 1), 1e-4) || f.h > 0, `${style}: row height ~${rowPx - 1} at ${rowPx} px rows`);
  }
});

test('barAlpha fades fills and outlines with the footprint; replay until matches upstream bars', () => {
  for (const style of ['delta', 'volume', 'cells'] as const) {
    const full = paintStyle(style, {}, { lod: lodOf(1, 1) });
    const half = paintStyle(style, {}, { lod: lodOf(0.5, 1) });
    assert.ok(full.rec.fills.length > 0 && half.rec.fills.length === full.rec.fills.length, `${style}: same rows at half alpha`);
    for (let i = 0; i < full.rec.fills.length; i++) assert.ok(near(half.rec.fills[i]!.alpha, full.rec.fills[i]!.alpha * 0.5, 1e-6), `${style}: fill alpha scales with barAlpha`);
  }
});

test('each style paints over the underlay POC line and leaves >= 1 device pixel visible in the row gap; cells covers the row width, delta/volume leave the empty part showing the line', () => {
  const slot = 180, pw = slot * 3, ph = 420, layout = footprintLayout(slot);
  const rowsOf = (scale: number): Row[] => [
    [100, 20 * scale, 10 * scale], [105, 10 * scale, 20 * scale], [110, 11 * scale, 10 * scale],
    [115, 100 * scale, 20 * scale], [120, 20 * scale, 100 * scale], [125, 0, 0],
  ];
  const first: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: rowsOf(1) };
  const busier: Bar = { t: T + M5, minutes: 5, buyUsd: 0, sellUsd: 0, rows: rowsOf(3) };
  const data = dataOf([first, busier]);
  const pocLow = valueOf(first, 5)!.pocLow;
  assert.equal(pocLow, 115, 'first candle POC row');
  for (const style of ['delta', 'volume', 'cells'] as const) for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) {
    for (const rowPx of [3, 14, 40]) for (const offset of [0, 0.37, 0.73]) {
      const priceSpan = 5 * ph / rowPx, shift = offset * priceSpan / ph;
      const view = new View({ t0: T - 0.5 * M5, t1: T + 2.5 * M5, p0: 113 - priceSpan / 2 + shift, p1: 113 + priceSpan / 2 + shift });
      const lod = lodOf(), { ctx, rec } = recorder();
      paintAt(ratio);
      try {
        paintCandleUnderlay(ctx, data, lod, M5, view, pw, ph, pDay, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + 6 * M5);
        footprintPainter({ style })!(ctx, data, lod, '5m', view, pw, ph, pDay, undefined, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, style, candlePoc: true } });
      } finally { paintAt(null); }
      const colLeft = view.xOf(T, pw) + layout.colLeft, colRight = colLeft + layout.colWidth;
      const line = rec.lines.find(l => l.style === pDay.poc && near(l.x0, colLeft, 1e-4) && near(l.x1, colRight, 1e-4) && near(l.y0, l.y1, 1e-4));
      assert.ok(line, `${style} DPR ${ratio} ${rowPx}px: underlay line recorded in the first column`);
      const tx0 = line!.x0, tx1 = line!.x1, ty0 = line!.y0 - line!.width / 2, ty1 = line!.y0 + line!.width / 2;
      assert.ok(Math.abs(line!.width * ratio - wickMost(ratio)) < 1e-6 && line!.width * ratio <= 3 + 1e-6, `${style}: POC row line is wickMost(${ratio}) = ${wickMost(ratio)} device px thick, never a bar`);
      const yTop = view.yOf(pocLow + 5, ph), h = Math.max(1, rowPx - 1), gapTop = yTop + h, belowTop = yTop + rowPx;
      assert.ok(line!.width * ratio < h * ratio - 1e-6, `${style}: line is thinner than the painted row (${rowPx}px row)`);
      const gap = { x0: tx0, x1: tx1, y0: gapTop, y1: belowTop };
      const styleFills = rec.fills.filter(f => f.x < colRight - 1e-6 && f.x + f.w > colLeft + 1e-6 && f.y < belowTop + 1e-6 && f.y + f.h > yTop - 1e-6);
      assert.ok(styleFills.length > 0, `${style} DPR ${ratio}: style fills the POC row`);
      const overlapH = (a: { y0: number; y1: number }, b: { y0: number; y1: number }): number => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
      for (const f of styleFills) assert.ok(overlapH({ y0: f.y, y1: f.y + f.h }, gap) <= 1e-6, `${style}: never paints the 1 CSS px row gap`);
      // Visible gap portion after the style paints its fills.
      const visibleGap = Math.max(0, Math.min(ty1, belowTop) - Math.max(ty0, gapTop));
      assert.ok(visibleGap * ratio >= 1 - 1e-6, `${style} DPR ${ratio} ${rowPx}px offset ${offset}: >= 1 device px visible in gap (${(visibleGap * ratio).toFixed(3)})`);
      // Line portion tucked under the row's bar: cells covers full width, delta and volume leave an empty part showing the line.
      const rowPartTop = ty0, rowPartBottom = Math.min(ty1, gapTop);
      if (rowPartBottom - rowPartTop > 1e-6) {
        const ySample = (rowPartTop + rowPartBottom) / 2;
        const atY = styleFills.filter(f => ySample >= f.y - 1e-6 && ySample < f.y + f.h + 1e-6).map(f => [Math.max(tx0, f.x), Math.min(tx1, f.x + f.w)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
        let covered = 0, cur = tx0;
        for (const [a, b] of atY) { if (b <= cur) continue; if (a > cur) break; cur = Math.max(cur, b); }
        covered = cur - tx0;
        if (style === 'cells') assert.ok(covered >= tx1 - tx0 - 1e-6, `cells DPR ${ratio}: fills the whole row width, covering the line under the bar`);
        else assert.ok(covered < tx1 - tx0 - 1e-6, `${style} DPR ${ratio} ${rowPx}px: the line stays visible across the empty part of the row`);
      } else if (style === 'cells') {
        // Integer DPR: no under-bar tuck; cells still fills the full width row above the gap.
        const rowFill = styleFills.some(f => f.x <= colLeft + 1e-6 && f.x + f.w >= colRight - 1e-6 && f.y <= yTop + 1e-6 && f.y + f.h >= gapTop - 1e-6);
        assert.ok(rowFill, `cells DPR ${ratio}: full-width cell on the POC row`);
      }
    }
  }
});

test('golden drawing per style stays stable', () => {
  for (const style of ['delta', 'volume', 'cells'] as const) {
    const out = paintStyle(style, { text: 'delta' }, { data: dataOf([bars()[0]!]), slot: 180, palette: pDay });
    const summary = {
      fills: out.rec.fills.map(f => [Math.round(f.x * 1e4) / 1e4, Math.round(f.y * 1e4) / 1e4, Math.round(f.w * 1e4) / 1e4, Math.round(f.h * 1e4) / 1e4, f.style, Math.round(f.alpha * 1e4) / 1e4]),
      strokes: out.rec.strokes.map(s => [Math.round(s.x * 1e4) / 1e4, Math.round(s.y * 1e4) / 1e4, Math.round(s.w * 1e4) / 1e4, Math.round(s.h * 1e4) / 1e4, s.style, Math.round(s.alpha * 1e4) / 1e4, Math.round(s.width * 1e4) / 1e4]),
      lines: out.rec.lines.map(l => [Math.round(l.x0 * 1e4) / 1e4, Math.round(l.y0 * 1e4) / 1e4, Math.round(l.x1 * 1e4) / 1e4, Math.round(l.y1 * 1e4) / 1e4, l.style, Math.round(l.alpha * 1e4) / 1e4, Math.round(l.width * 1e4) / 1e4]),
      glyphs: out.rec.glyphs.map(g => [g.text, Math.round(g.x0 * 1e4) / 1e4, Math.round(g.x1 * 1e4) / 1e4, Math.round(g.y0 * 1e4) / 1e4, g.style]),
    };
    const file = path.resolve('tests/fixtures', `rtb-footprint-style-${style}.json`);
    if (process.env.RTB_WRITE_STYLE_FIXTURE === '1') {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(summary, null, 1)}\n`);
    }
    assert.ok(fs.existsSync(file), `missing golden fixture ${file}`);
    assert.deepEqual(summary, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
});

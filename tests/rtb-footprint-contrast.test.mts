import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES, contrastRatio, mixHex } from '../src/app/theme.ts';
import { barAlpha } from '../src/app/footprint/ink.ts';
import { BRACKET_ALPHA, LINE_ALPHA, MARK_FADE, POC_ALPHA, candleHalo, paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FootprintData, FootprintLod, footprintLayout, paintFootprint, type Bar } from '../src/app/panes/footprint.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { marksOf } from '../src/app/footprint/marks.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { View } from '../src/app/view.ts';

// Measurable rule, using the real opacities and compositing (not solid colours):
// At full footprint opacity (lod.barAlpha = 1) a mark is drawn as halo = mix(bg, candleHalo(p), alpha) then line = mix(halo, p.poc, alpha),
// with alpha = POC_ALPHA or BRACKET_ALPHA. The rule is: line vs map background (p.bg) >= 3:1 on every palette (explicitly daylight, dark,
// blush, deepteal), and for a row fill at Strong or Medium intensity (colour composited on bg at barAlpha) either line vs halo >= 3:1 or
// halo vs fill >= 3:1. The halo is the cached panel-tone value (computed once per palette).
const mixed = (bg: string, fg: string, alpha: number): string => mixHex(bg, fg, alpha);
const drawnPixel = (p: (typeof PALETTES)[string], bg: string, alpha: number): { halo: string; line: string } => {
  const halo = mixed(bg, candleHalo(p), alpha);
  return { halo, line: mixed(halo, p.poc, alpha) };
};
test('POC and bracket marks over their panel-tone halo keep >=3:1 at the real opacities and compositing', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const halo = candleHalo(p);
    assert.equal(candleHalo(p), halo, `${id}: halo computed once per palette`);
    assert.equal(halo, p.panel);
    for (const [label, alpha] of [['POC notch solid', POC_ALPHA], ['POC notch hollow outline', POC_ALPHA], ['bracket', BRACKET_ALPHA]] as const) {
      assert.ok(contrastRatio(drawnPixel(p, p.bg, alpha).line, p.bg) >= 3, `${id} ${label}: line vs map ${contrastRatio(drawnPixel(p, p.bg, alpha).line, p.bg).toFixed(2)}`);
      for (const intensity of ['strong', 'medium'] as const) {
        for (const [imbalanced, color] of [[true, p.candleUp], [true, p.candleDown], [false, p.muted]] as const) {
          const fill = mixed(p.bg, color, barAlpha(imbalanced, p.dark, intensity));
          const { halo: haloPixel, line } = drawnPixel(p, fill, alpha);
          const lineVsHalo = contrastRatio(line, haloPixel), haloVsFill = contrastRatio(haloPixel, fill);
          assert.ok(lineVsHalo >= 3 || haloVsFill >= 3, `${id} ${label} ${intensity} ${color}: line/halo ${lineVsHalo.toFixed(2)} halo/fill ${haloVsFill.toFixed(2)}`);
        }
      }
    }
  }
  for (const id of ['daylight', 'dark', 'blush', 'deepteal']) {
    const p = PALETTES[id]!;
    assert.ok(contrastRatio(drawnPixel(p, p.bg, BRACKET_ALPHA).line, p.bg) >= 3, `${id}: bracket vs map >= 3:1 at real opacity`);
  }
});

interface StrokeSeg { x1: number; y1: number; x2: number; y2: number; style: string; alpha: number; lineWidth: number }

function styledCtx(): { ctx: CanvasRenderingContext2D; segments: StrokeSeg[]; fills: { x: number; y: number; w: number; h: number; style: string; alpha: number }[] } {
  const segments: StrokeSeg[] = [], fills: { x: number; y: number; w: number; h: number; style: string; alpha: number }[] = [];
  let cur: [number, number] = [0, 0], pending: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const state: Record<string, unknown> = { strokeStyle: '#000', fillStyle: '#000', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', lineWidth: 1, lineJoin: 'miter' };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (s: unknown) => ({ width: String(s).length * 6.2 }),
    beginPath: () => { cur = [0, 0]; pending = []; }, closePath: () => undefined, rect: () => undefined, clip: () => undefined, fill: () => undefined,
    save: () => undefined, restore: () => undefined, fillText: () => undefined, strokeText: () => undefined,
    fillRect: (x: unknown, y: unknown, w: unknown, h: unknown) => { fills.push({ x: x as number, y: y as number, w: w as number, h: h as number, style: String(state.fillStyle), alpha: Number(state.globalAlpha) }); },
    setLineDash: () => undefined,
    moveTo: (x: unknown, y: unknown) => { cur = [x as number, y as number]; },
    lineTo: (x: unknown, y: unknown) => { pending.push({ x1: cur[0], y1: cur[1], x2: x as number, y2: y as number }); cur = [x as number, y as number]; },
    strokeRect: (x: unknown, y: unknown, w: unknown, h: unknown) => {
      const x0 = x as number, y0 = y as number, x1 = x0 + (w as number), y1 = y0 + (h as number), style = String(state.strokeStyle);
      const alpha = Number(state.globalAlpha), lineWidth = Number(state.lineWidth);
      segments.push({ x1: x0, y1: y0, x2: x1, y2: y0, style, alpha, lineWidth }, { x1: x1, y1: y0, x2: x1, y2: y1, style, alpha, lineWidth }, { x1: x1, y1: y1, x2: x0, y2: y1, style, alpha, lineWidth }, { x1: x0, y1: y1, x2: x0, y2: y0, style, alpha, lineWidth });
    },
    stroke: () => { const alpha = Number(state.globalAlpha), lineWidth = Number(state.lineWidth), style = String(state.strokeStyle); for (const seg of pending) segments.push({ ...seg, style, alpha, lineWidth }); },
  };
  const ctx = new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, segments, fills };
}


function levelsAt(slot: number, elapsed: number, value: boolean) {
  const T = 1_700_000_000_000, tf = 60_000, pw = slot * 5, ph = 140;
  const data = new FootprintData();
  data.step = 5;
  data.bars.set(T, { t: T, minutes: 1, buyUsd: 90, sellUsd: 5, rows: [[110, 90, 5]] });
  const view = new View({ t0: T - tf, t1: T + 4 * tf, p0: 90, p1: 140 });
  const lodder = new FootprintLod();
  const input = { enabled: true, hasData: true, widthCss: slot, rowHeightCss: 14, factor: (slot / 24 - 0.5) / 3 };
  lodder.step(0, input);
  const lod = lodder.step(elapsed, input);
  const p = PALETTES.daylight!, g = styledCtx();
  paintAt(3);
  try {
    paintCandleLevels(g.ctx, data, lod, tf, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: !value, candleValue: value }, new CandleValueCache(), T + 6 * tf);
  } finally { paintAt(null); }
  const ops = value ? g.segments : g.fills;
  const halo = ops.find(op => op.style === candleHalo(p));
  const mark = ops.find(op => op.style === p.poc);
  assert.ok(halo && mark);
  return { p, lod, halo, mark };
}
test('flagged candles keep their diagonal outline and get the gutter notch, with no POC outline inside the row', () => {
  const T = Date.UTC(2026, 9, 9, 12), bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 90], [105, 20, 10], [110, 90, 5], [115, 100, 4], [120, 120, 4]] };
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[T, bar]]);
  const marks = new Map([[T, marksOf(bar, 5, DEFAULT_STAT_OPTIONS)]]);
  assert.ok(marks.get(T)!.flags.get(120)?.buy !== undefined, 'POC row is flagged');
  const g = styledCtx(), p = PALETTES.daylight!;
  const view = new View({ t0: T - 300_000 / 2, t1: T + 1.5 * 300_000, p0: 95, p1: 130 });
  // Underlay first (the row line under the numbers), then the footprint rows, then our block/bracket.
  paintCandleUnderlay(g.ctx, data, { barAlpha: 1, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, 300_000, view, 900, 420, p,
    { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), Date.now());
  paintFootprint(g.ctx, data, { barAlpha: 1, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, '5m', view, 900, 420, p, undefined, { marks, settings: { ...FOOTPRINT_DEFAULTS, diagonal: true } });
  paintCandleLevels(g.ctx, data, { barAlpha: 1, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, 300_000, view, 900, 420, p,
    { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), Date.now(), 0);
  const flag = g.segments.filter(s => s.style === p.candleUp || s.style === p.candleDown);
  const pocStrokes = g.segments.filter(s => s.style === p.poc), notch = g.fills.filter(f => f.style === p.poc);
  assert.ok(flag.length > 0, 'diagonal outline recorded');
  assert.ok(notch.length > 0, 'gutter notch recorded');
  assert.equal(g.segments[0], pocStrokes[0], 'the underlay row line is stroked before the footprint rows and their outlines');
  assert.equal(pocStrokes.filter(s => Math.abs(s.y1 - s.y2) > 1e-6).length, 0, 'no POC outline drawn inside the row');
  // The underlay line is a horizontal segment in the bottom row gap, never a vertical or short outline stroke.
  assert.equal(pocStrokes.length, 1, 'one horizontal row line from the underlay');
  for (const s of pocStrokes) assert.ok(Math.abs(s.y1 - s.y2) < 1e-6 && Math.abs(s.x1 - s.x2) > 1, 'only the thin horizontal row line strokes POC colour');
  const colLeft = view.xOf(T, 900) + footprintLayout(450).colLeft;
  for (const f of notch) assert.ok(f.x + f.w <= colLeft + 1e-6, 'notch in the left gutter');
});

test('a visible notch stays legible at the settled footprint opacity across every palette and candle colours; halo is full opacity and at least 1 device px around mark and spine', () => {
  const T = 1_700_000_000_000, tf = 60_000, pw = 230, ph = 140;
  const lodder = new FootprintLod();
  const input = { enabled: true, hasData: true, widthCss: 46, rowHeightCss: 14, factor: (46 / 24 - 0.5) / 3 };
  lodder.step(0, input);
  const lod = lodder.step(1_000, input);
  const bar: Bar = { t: T, minutes: 1, buyUsd: 90, sellUsd: 5, rows: [[110, 90, 5]] };
  const data = new FootprintData();
  data.step = 5;
  data.bars.set(T, bar);
  const view = new View({ t0: T - tf, t1: T + 4 * tf, p0: 90, p1: 140 });
  paintAt(3);
  try {
    for (const mode of ['exact', 'approx'] as const) for (const id of Object.keys(PALETTES)) {
      const p = PALETTES[id]!, { ctx, fills } = styledCtx();
      paintCandleLevels(ctx, data, lod, tf, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), mode === 'exact' ? T + 6 * tf : T + 10_000);
      const marks = fills.filter(f => f.style === p.poc), halo = fills.find(f => f.style === candleHalo(p));
      assert.ok(marks.length > 0 && halo, `${id} ${mode}: notch and halo`);
      assert.equal(marks.length, mode === 'exact' ? 1 : 4, `${id} ${mode}: ${mode === 'exact' ? 'solid' : 'hollow'} notch form`);
      const mark = marks[0]!;
      assert.equal(halo!.alpha, Math.min(1, lod.barAlpha / MARK_FADE), `${id} ${mode}: halo alpha follows presence`);
      assert.equal(halo!.alpha, 1, `${id} ${mode}: full-presence halo is opaque`);
      for (const m of marks) assert.equal(m.alpha, 1, `${id} ${mode}: mark full presence at settled barAlpha`);
      const r = 3;
      // The halo wraps the whole notch: every border strip of the hollow form or the solid block sits inside it by >= 1 device px.
      for (const m of marks) assert.ok(halo!.x * r <= m.x * r - 1 + 1e-6 && halo!.y * r <= m.y * r - 1 + 1e-6 && (halo!.x + halo!.w) * r >= (m.x + m.w) * r + 1 - 1e-6 && (halo!.y + halo!.h) * r >= (m.y + m.h) * r + 1 - 1e-6, `${id} ${mode}: halo at least 1 device px wider every side`);
      const x = mark.x + mark.w / 2, y = mark.y + mark.h / 2;
      for (const bg of [p.panel, p.candleUp, p.candleDown]) {
        const pixel = fills.filter(f => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h).reduce((under, f) => mixHex(under, f.style, f.alpha), bg);
        const got = contrastRatio(pixel, bg), vsHalo = contrastRatio(p.poc, candleHalo(p));
        assert.ok(bg === p.panel ? got >= 3 : got >= 3 || vsHalo >= 3, `${id} ${mode} over ${bg}: ${got.toFixed(2)} (mark/halo ${vsHalo.toFixed(2)})`);
      }
      assert.ok(contrastRatio(p.poc, candleHalo(p)) >= 3, `${id}: mark vs halo >= 3:1`);
    }
    // Bracket spine halo: full opacity and wider than the spine's own stroke by at least 1 device px on each side.
    const p = PALETTES.daylight!, g = styledCtx();
    paintCandleLevels(g.ctx, data, lod, tf, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache(), T + 6 * tf);
    const spine = g.segments.find(s => s.style === p.poc), spineHalo = g.segments.find(s => s.style === candleHalo(p));
    assert.ok(spine && spineHalo, 'spine and halo strokes recorded');
    assert.equal(spineHalo!.alpha, 1, 'spine halo full opacity');
    assert.equal(spine!.alpha, BRACKET_ALPHA, 'spine keeps its 0.95 opacity at full presence');
    assert.ok(spineHalo!.lineWidth * 3 >= spine!.lineWidth * 3 + 2, 'spine halo at least 1 device px wider on each side');
  } finally { paintAt(null); }
});

test('S4: the entering mark does not pave over a Highlights ring first', () => {
  for (const value of [false, true]) {
    const { p, lod, halo } = levelsAt(46, 3, value);
    assert.ok(lod.barAlpha > 0.005 && lod.barAlpha < 0.025);
    assert.ok(contrastRatio(mixHex(p.candleDown, halo.style, halo.alpha), p.candleDown) < 1.2);
  }
});

test('S4: marks and halos follow footprint presence: settled 20 px candles are deliberately faint, full alpha from 30 px', () => {
  const settledAt = (slot: number) => {
    const lodder = new FootprintLod();
    const input = { enabled: true, hasData: true, widthCss: slot, rowHeightCss: 14, factor: (slot / 24 - 0.5) / 3 };
    lodder.step(0, input);
    return lodder.step(1_000, input);
  };
  let first = 0;
  for (let slot = 1; slot <= 120; slot++) if (settledAt(slot).barAlpha >= MARK_FADE) { first = slot; break; }
  assert.equal(first, 30, 'first settled slot whose footprint barAlpha reaches 0.25');
  const faint = settledAt(20);
  assert.ok(Math.abs(faint.barAlpha - 1 / 9) < 0.005, `settled 20 px barAlpha ${faint.barAlpha}`);
  for (const value of [false, true] as const) {
    const at20 = levelsAt(20, 1_000, value);
    const presence20 = Math.min(1, at20.lod.barAlpha / MARK_FADE);
    assert.ok(presence20 > 0.4 && presence20 < 0.5, 'settled 20 px presence ~=0.44');
    assert.equal(at20.mark.alpha, (value ? BRACKET_ALPHA : POC_ALPHA) * presence20);
    assert.equal(at20.halo.alpha, presence20);
    assert.ok(at20.mark.alpha < 1, 'deliberately faint at 20 px');
  }
  for (const slot of [...Array.from({ length: 31 }, (_, i) => first + i), 120]) {
    const lod = settledAt(slot);
    assert.ok(lod.barAlpha >= MARK_FADE, `${slot} px settled barAlpha >= 0.25`);
    for (const value of [false, true] as const) {
      const at = levelsAt(slot, 1_000, value);
      assert.equal(at.mark.alpha, value ? BRACKET_ALPHA : POC_ALPHA, `${slot} px full mark alpha`);
      assert.equal(at.halo.alpha, 1, `${slot} px opaque halo at full presence`);
    }
  }
});

test('the larger POC block keeps >=3:1 mark-vs-halo on every palette; the line is a quieter (0.66) secondary mark; a custom colour is drawn as chosen and the halo stays the panel tone', () => {
  const T = 1_700_000_000_000, tf = 60_000, pw = 230, ph = 140;
  const lodder = new FootprintLod();
  const input = { enabled: true, hasData: true, widthCss: 46, rowHeightCss: 14, factor: (46 / 24 - 0.5) / 3 };
  lodder.step(0, input); lodder.step(1_000, input);
  const lod = { ...lodder.step(1_000, input), sellBuyAlpha: 0 };
  const bar: Bar = { t: T, minutes: 1, buyUsd: 90, sellUsd: 5, rows: [[110, 90, 5]] };
  const data = new FootprintData(); data.step = 5; data.bars.set(T, bar);
  const view = new View({ t0: T - tf, t1: T + 4 * tf, p0: 90, p1: 140 });
  paintAt(3);
  try {
    for (const [id, pal] of Object.entries(PALETTES)) {
      const g = styledCtx();
      paintCandleUnderlay(g.ctx, data, lod, tf, view, pw, ph, pal, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + 6 * tf);
      paintCandleLevels(g.ctx, data, lod, tf, view, pw, ph, pal, { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), T + 6 * tf);
      const block = g.fills.find(f => f.style === pal.poc), halo = g.fills.find(f => f.style === candleHalo(pal));
      const line = g.segments.find(s => s.style === pal.poc && Math.abs(s.y1 - s.y2) < 1e-6);
      assert.ok(block && halo && line, `${id}: block, halo and line drawn`);
      assert.ok(block!.h * 3 > 10 * Math.max(1, Math.round(3)), `${id}: block at the new full-row size, not the old 10-mark cap`);
      assert.ok(halo!.x * 3 <= block!.x * 3 - 1 + 1e-6 && (halo!.x + halo!.w) * 3 >= (block!.x + block!.w) * 3 + 1 - 1e-6, `${id}: halo at least 1 device px wider`);
      assert.ok(contrastRatio(pal.poc, candleHalo(pal)) >= 3, `${id}: default mark vs halo >= 3:1`);
      assert.ok(line!.alpha < block!.alpha, `${id}: line quieter than block`);
      assert.ok(Math.abs(line!.alpha - LINE_ALPHA) < 1e-6, `${id}: line alpha 0.66`);
      assert.ok(contrastRatio(mixHex(pal.bg, pal.poc, LINE_ALPHA), pal.bg) >= 2, `${id}: line still reads (>=2:1) though quieter by design`);
      assert.ok((halo!.x + halo!.w) * 3 <= Math.min(line!.x1, line!.x2) * 3 + 1e-6, `${id}: no halo reaches the line's column`);
    }
    // A custom colour, even one below 3:1 against the halo, is kept and drawn; the halo stays the panel tone.
    const pal = PALETTES.daylight!, g = styledCtx();
    paintCandleUnderlay(g.ctx, data, lod, tf, view, pw, ph, pal, { ...FOOTPRINT_DEFAULTS, candlePoc: true, levelColor: '#ffffff' }, new CandleValueCache(), T + 6 * tf);
    paintCandleLevels(g.ctx, data, lod, tf, view, pw, ph, pal, { ...FOOTPRINT_DEFAULTS, candlePoc: true, levelColor: '#ffffff' }, new CandleValueCache(), T + 6 * tf);
    assert.ok(g.fills.some(f => f.style === '#ffffff' && f.h > 0.1), 'custom block colour drawn');
    assert.ok(g.segments.some(s => s.style === '#ffffff' && Math.abs(s.y1 - s.y2) < 1e-6), 'custom line colour drawn');
    assert.ok(g.fills.some(f => f.style === candleHalo(pal)), 'halo stays panel tone');
    assert.ok(!g.fills.some(f => f.style === pal.poc) && !g.segments.some(s => s.style === pal.poc), 'theme POC not used for a custom colour');
  } finally { paintAt(null); }
});

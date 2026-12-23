import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES, contrastRatio, mixHex } from '../src/app/theme.ts';
import { barAlpha } from '../src/app/footprint/ink.ts';
import { BRACKET_ALPHA, POC_ALPHA, candleHalo, paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FootprintData, paintFootprint, type Bar } from '../src/app/panes/footprint.ts';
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
    for (const [label, alpha] of [['POC', POC_ALPHA], ['bracket', BRACKET_ALPHA]] as const) {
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

interface StrokeSeg { x1: number; y1: number; x2: number; y2: number; style: string }

function styledCtx(): { ctx: CanvasRenderingContext2D; segments: StrokeSeg[] } {
  const segments: StrokeSeg[] = [];
  let cur: [number, number] = [0, 0], pending: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const state: Record<string, unknown> = { strokeStyle: '#000', fillStyle: '#000', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', lineWidth: 1, lineJoin: 'miter' };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (s: unknown) => ({ width: String(s).length * 6.2 }),
    beginPath: () => { cur = [0, 0]; pending = []; }, closePath: () => undefined, rect: () => undefined, clip: () => undefined, fill: () => undefined,
    save: () => undefined, restore: () => undefined, fillRect: () => undefined, fillText: () => undefined, strokeText: () => undefined,
    setLineDash: () => undefined,
    moveTo: (x: unknown, y: unknown) => { cur = [x as number, y as number]; },
    lineTo: (x: unknown, y: unknown) => { pending.push({ x1: cur[0], y1: cur[1], x2: x as number, y2: y as number }); cur = [x as number, y as number]; },
    strokeRect: (x: unknown, y: unknown, w: unknown, h: unknown) => {
      const x0 = x as number, y0 = y as number, x1 = x0 + (w as number), y1 = y0 + (h as number), style = String(state.strokeStyle);
      segments.push({ x1: x0, y1: y0, x2: x1, y2: y0, style }, { x1: x1, y1: y0, x2: x1, y2: y1, style }, { x1: x1, y1: y1, x2: x0, y2: y1, style }, { x1: x0, y1: y1, x2: x0, y2: y0, style });
    },
    stroke: () => { for (const seg of pending) segments.push({ ...seg, style: String(state.strokeStyle) }); },
  };
  const ctx = new Proxy(state, { get: (t, k) => typeof k === 'string' && k in methods ? methods[k] : t[String(k)], set: (t, k, v) => { if (typeof k === 'string') t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, segments };
}

test('flagged POC rows inset the outline so it never collinearly overdraws a diagonal-imbalance outline', () => {
  const T = Date.UTC(2026, 9, 9, 12), bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 90], [105, 20, 10], [110, 90, 5], [115, 100, 4], [120, 120, 4]] };
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[T, bar]]);
  const marks = new Map([[T, marksOf(bar, 5, DEFAULT_STAT_OPTIONS)]]);
  assert.ok(marks.get(T)!.flags.get(120)?.buy !== undefined, 'POC row is flagged');
  const g = styledCtx(), p = PALETTES.daylight!;
  const view = new View({ t0: T - 300_000 / 2, t1: T + 1.5 * 300_000, p0: 95, p1: 130 });
  paintFootprint(g.ctx, data, { barAlpha: 1, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, '5m', view, 900, 420, p, undefined, { marks, settings: { ...FOOTPRINT_DEFAULTS, diagonal: true } });
  paintCandleLevels(g.ctx, data, { barAlpha: 1, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0, narrowing: 1 }, 300_000, view, 900, 420, p,
    { ...FOOTPRINT_DEFAULTS, candlePoc: true }, new CandleValueCache(), Date.now(), 0, marks);
  const flag = g.segments.filter(s => s.style === p.candleUp || s.style === p.candleDown);
  const poc = g.segments.filter(s => s.style === p.poc && (Math.abs(s.y2 - s.y1) < 1e-6 || Math.abs(s.x2 - s.x1) < 1e-6));
  assert.ok(flag.length > 0 && poc.length > 0, 'both outlines recorded');
  const collinear = (a: StrokeSeg, b: StrokeSeg): boolean => {
    const ah = Math.abs(a.y2 - a.y1) < 1e-6, bh = Math.abs(b.y2 - b.y1) < 1e-6;
    if (ah && bh && Math.abs(a.y1 - b.y1) < 1e-6) return Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2)) <= Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2)) + 1e-6;
    if (!ah && !bh && Math.abs(a.x1 - b.x1) < 1e-6) return Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2)) <= Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) + 1e-6;
    return false;
  };
  for (const a of poc) for (const b of flag) assert.equal(collinear(a, b), false, `POC segment overdraws flag segment: ${JSON.stringify(a)} ${JSON.stringify(b)}`);
});

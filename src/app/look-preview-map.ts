/**
 * The Design Studio's mini map: a cached Canvas 2D painter of one scene (look-scene.ts), the page's own chart as the Studio hands it over
 * (`setScene`, look-live.ts) or, until the map has drawn, the sample below. Heatmap (`heatmap/ramp.ts` `buildLut()`), VWAP and level lines,
 * candles, trade bubbles, the liquidation levels' lane, the book's bars, the price axis and the price's tag, in the colours of any theme.
 *
 * Caches at most 2 painted scenes keyed by `(themeKey(resolveThemeId(theme)), width, height, dpr, scene version)` (DPR capped at 2), so
 * Hold-to-Compare A/B flips blit instantaneously and non-palette hover changes (Design, LED, glow, finish, focus, cap, Waves, backlight,
 * preview mode) perform zero chart repaints.
 */
import { buildLut, stopsFor } from './heatmap/ramp.ts';
import { paletteOf, resolveThemeId, rgb, textOn, themeKey, type Palette } from './theme.ts';
import { price as fmtPrice } from './format.ts';
import { niceStep } from './view.ts';
import { bubbleRadius } from './prints.ts';
import type { MiniHeat, MiniScene } from './look-scene.ts';

export interface PreviewCandle {
  readonly o: number;
  readonly h: number;
  readonly l: number;
  readonly c: number;
  readonly v: number;
}

export interface PreviewWall {
  readonly price: number;
  readonly strength: number;
  readonly spread: number;
  readonly phase: number;
}

export interface PreviewBubble {
  readonly index: number;
  readonly price: number;
  readonly radius: number;
  readonly buy: boolean;
}

export const PREVIEW_MARK_PRICE = 78422.7;
const MIN_PRICE = 75800;
const MAX_PRICE = 80800;
const CANDLE_COUNT = 48;
const MAX_CACHE_ENTRIES = 2;

function buildCandles(): readonly PreviewCandle[] {
  const raw: { o: number; h: number; l: number; c: number; v: number }[] = [];
  let px = 77180;
  for (let i = 0; i < CANDLE_COUNT; i++) {
    const o = px;
    const wave = Math.sin(i * 0.28 + 0.4) * 185 + Math.cos(i * 0.63) * 110;
    const drift = i < 14 ? 46 : i < 29 ? -32 : i < 40 ? 64 : -18;
    const c = o + wave + drift;
    const upper = 48 + ((i * 41 + 17) % 128);
    const lower = 44 + ((i * 59 + 23) % 118);
    const h = Math.max(o, c) + upper;
    const l = Math.min(o, c) - lower;
    const v = 260 + ((i * 97 + 31) % 940);
    raw.push({ o, h, l, c, v });
    px = c;
  }
  // Anchor final candle close exactly on PREVIEW_MARK_PRICE while preserving realistic range inside [MIN_PRICE, MAX_PRICE].
  const shift = PREVIEW_MARK_PRICE - raw[raw.length - 1]!.c;
  const clamped = raw.map(bar => {
    const clampP = (p: number): number => Math.max(MIN_PRICE + 260, Math.min(MAX_PRICE - 260, p + shift));
    const o = clampP(bar.o), c = clampP(bar.c);
    const h = Math.min(MAX_PRICE - 140, Math.max(o, c, clampP(bar.h)));
    const l = Math.max(MIN_PRICE + 140, Math.min(o, c, clampP(bar.l)));
    return { o, h, l, c, v: bar.v };
  });
  const last = clamped[clamped.length - 1]!;
  clamped[clamped.length - 1] = {
    ...last,
    c: PREVIEW_MARK_PRICE,
    h: Math.max(last.h, PREVIEW_MARK_PRICE + 42),
    l: Math.min(last.l, PREVIEW_MARK_PRICE - 58),
  };
  return clamped;
}

export const PREVIEW_CANDLES: readonly PreviewCandle[] = buildCandles();

export const PREVIEW_WALLS: readonly PreviewWall[] = [
  { price: 80180, strength: 0.78, spread: 210, phase: 0.2 },
  { price: 79560, strength: 0.92, spread: 190, phase: 1.1 },
  { price: 78980, strength: 0.72, spread: 175, phase: 2.3 },
  { price: 78420, strength: 0.62, spread: 165, phase: 3.1 },
  { price: 77860, strength: 0.88, spread: 185, phase: 4.0 },
  { price: 77180, strength: 0.82, spread: 210, phase: 5.1 },
  { price: 76460, strength: 0.74, spread: 230, phase: 5.9 },
];

export const PREVIEW_BUBBLES: readonly PreviewBubble[] = [
  { index: 6, price: PREVIEW_CANDLES[6]!.c, radius: 5.5, buy: true },
  { index: 12, price: PREVIEW_CANDLES[12]!.c, radius: 7.5, buy: true },
  { index: 19, price: PREVIEW_CANDLES[19]!.c, radius: 6.5, buy: false },
  { index: 25, price: PREVIEW_CANDLES[25]!.c, radius: 8.5, buy: false },
  { index: 32, price: PREVIEW_CANDLES[32]!.c, radius: 6.0, buy: true },
  { index: 37, price: PREVIEW_CANDLES[37]!.c, radius: 9.0, buy: true },
  { index: 43, price: PREVIEW_CANDLES[43]!.c, radius: 6.0, buy: false },
  { index: 46, price: PREVIEW_CANDLES[46]!.c, radius: 7.0, buy: true },
];

/** The sample's heatmap: its walls, each a band that swells and fades across the chart. */
function sampleHeat(cols: number, rows: number): MiniHeat {
  const at = new Float32Array(cols * rows);
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const pr = MAX_PRICE - ((y + 0.5) / rows) * (MAX_PRICE - MIN_PRICE);
    let energy = 0.05 + 0.04 * Math.sin(x * 0.24 + y * 0.31);
    for (const wall of PREVIEW_WALLS) {
      const dist = (pr - wall.price) / wall.spread;
      if (Math.abs(dist) < 2.2) energy += Math.exp(-dist * dist * 2.1) * wall.strength * (0.72 + 0.28 * Math.sin(x / cols * Math.PI * 2.4 + wall.phase));
    }
    at[y * cols + x] = energy > 0.14 ? Math.min(1, energy) : 0;
  }
  return { kind: 'size', cols, rows, at, up: null, shifted: false };
}

let vwapHeld = PREVIEW_CANDLES[0]!.o;
/** What the miniature shows before the map has drawn (and in tests): one candle a unit of time. */
export const SAMPLE_SCENE: MiniScene = {
  t0: 0, t1: CANDLE_COUNT, p0: MIN_PRICE, p1: MAX_PRICE, version: 0, barMs: 1, price: PREVIEW_MARK_PRICE, rising: true,
  candles: PREVIEW_CANDLES.map((c, t) => ({ t, o: c.o, h: c.h, l: c.l, c: c.c })),
  heat: sampleHeat(56, 44),
  bubbles: PREVIEW_BUBBLES.map(b => ({ t: b.index + 0.5, price: b.price, size: (b.radius / 9) ** 2, buy: b.buy })),
  lines: [{ price: 79560, from: 0, to: CANDLE_COUNT }],
  vwaps: [PREVIEW_CANDLES.map((c, t) => ({ t: t + 0.5, vwap: vwapHeld = vwapHeld * 0.86 + (c.h + c.l + c.c) / 3 * 0.14 }))],
  liq: Array.from({ length: 24 }, (_, i) => { const price = MIN_PRICE + 220 + i / 23 * (MAX_PRICE - MIN_PRICE - 440); return { price, share: 0.22 + (i * 37 + 13) % 73 / 100, above: price > PREVIEW_MARK_PRICE }; }),
  book: Array.from({ length: 34 }, (_, i) => { const price = MIN_PRICE + 180 + i / 33 * (MAX_PRICE - MIN_PRICE - 360); return { price, share: 0.18 + (i * 29 + 7) % 79 / 100, above: price > PREVIEW_MARK_PRICE }; }),
};

const luts = new Map<string, Uint8Array>();
function lutFor(dark: boolean, shifted: boolean): Uint8Array {
  const key = `${dark}|${shifted}`;
  let lut = luts.get(key);
  if (!lut) luts.set(key, lut = buildLut(dark, shifted));
  return lut;
}

/** The step between the axis's prices, about one every 34 px. */
const tickStep = (scene: MiniScene, h: number): number => niceStep(scene.p1 - scene.p0, Math.max(2, h / 34));

/** The plot of the miniature's chart: the map without its axis, profile and liquidation lanes. */
function plotOf(w: number, h: number, scene: MiniScene): { compact: boolean; axisW: number; profileW: number; liqW: number; plotW: number; plotH: number } {
  const compact = w < 300 || h < 150, letters = fmtPrice(Math.max(scene.p1, scene.price ?? 0), tickStep(scene, h)).length;
  const axisW = Math.max(compact ? 44 : 50, Math.ceil(letters * (compact ? 5.2 : 5.8)) + 8);
  const profileW = compact ? 16 : 34;
  const liqW = compact || !scene.liq ? 0 : (w >= 390 ? 44 : 26);
  return { compact, axisW, profileW, liqW, plotW: Math.max(80, w - axisW - profileW - liqW), plotH: Math.max(40, h - (compact ? 6 : 12)) };
}

/** Where the price is now on the miniature's chart (the last candle, at the mark), in the map's CSS px: large orders start their waves there. */
export function previewPricePoint(w: number, h: number, scene: MiniScene = SAMPLE_SCENE): { readonly x: number; readonly y: number } {
  const { plotW, plotH } = plotOf(w, h, scene), last = scene.candles[scene.candles.length - 1], span = scene.t1 - scene.t0;
  const x = last ? (last.t + scene.barMs / 2 - scene.t0) / span * plotW : plotW, y = (1 - ((scene.price ?? last?.c ?? (scene.p0 + scene.p1) / 2) - scene.p0) / (scene.p1 - scene.p0)) * plotH;
  return { x: Math.max(0, Math.min(plotW, x)), y: Math.max(0, Math.min(plotH, y)) };
}

/** CSS linear-gradient string for the mini toolbar heatmap scale pill, synced to `heatmap/ramp.ts`. */
export function previewRampCss(dark: boolean): string {
  const stops = stopsFor(dark);
  return `linear-gradient(90deg,${stops.map(([pos, col]) => `${col} ${Math.round(pos * 100)}%`).join(',')})`;
}

function rgbaOf(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a.toFixed(3)})`;
}

/** The heatmap's cells as a small picture, stretched over the plot: one draw in place of a rectangle a cell. Made once, at the first scene painted. */
let heatPicture: HTMLCanvasElement | null = null;

function paintHeat(ctx: CanvasRenderingContext2D, palette: Palette, heat: MiniHeat, plotW: number, plotH: number): void {
  const { cols, rows, at, up, kind } = heat, inks = new Uint8ClampedArray(512 * 4);
  const lut = kind === 'size' ? lutFor(palette.dark, heat.shifted) : null, full = palette.dark ? 0.95 : 1;
  // The colours the map's own shader gives a cell (heatmap/gl.ts), and the levels' picture its sides' (`#paintLiqImage`), worked out once each.
  for (let side = 0; side < 2; side++) {
    const soft = rgb(side ? palette.askSoft : palette.bidSoft), deep = rgb(side ? palette.ask : palette.bid), candle = rgb(side ? palette.candleUp : palette.candleDown);
    for (let k = 1; k < 256; k++) {
      const f = k / 255, o = (side * 256 + k) * 4, e = Math.min(1, f / 0.06);
      for (let c = 0; c < 3; c++) inks[o + c] = lut ? lut[k * 4 + c]! : (kind === 'sides' ? soft[c]! + (deep[c]! - soft[c]!) * f : candle[c]!) * 255;
      inks[o + 3] = (lut ? e * e * (3 - 2 * e) * full : kind === 'sides' ? f ** 0.75 * full : f) * 255;
    }
  }
  const canvas = heatPicture ??= document.createElement('canvas');
  if (canvas.width !== cols || canvas.height !== rows) { canvas.width = cols; canvas.height = rows; }
  const own = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!own || typeof own.createImageData !== 'function' || typeof ctx.drawImage !== 'function') return;
  const data = own.createImageData(cols, rows), cells = new Uint32Array(data.data.buffer), colours = new Uint32Array(inks.buffer);
  for (let i = 0; i < at.length; i++) cells[i] = colours[Math.round(at[i]! * 255) + (up?.[i] === 1 ? 256 : 0)]!;
  own.putImageData(data, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 0, 0, plotW, plotH);
  ctx.restore();
}

function paintScene(ctx: CanvasRenderingContext2D, palette: Palette, w: number, h: number, dpr: number, scene: MiniScene): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  const { compact, axisW, profileW, liqW, plotW, plotH } = plotOf(w, h, scene), axisX = w - axisW;
  const yOf = (price: number): number => (1 - (price - scene.p0) / (scene.p1 - scene.p0)) * plotH;
  const xOf = (t: number): number => (t - scene.t0) / (scene.t1 - scene.t0) * plotW;

  // 1. Resting liquidity, or the liquidation levels, whichever the map shows.
  if (scene.heat) paintHeat(ctx, palette, scene.heat, plotW, plotH);

  // 2. The price tag's place first, so the axis's prices never stand behind it (none while the price is off the chart).
  const shown = scene.price !== null && scene.price > scene.p0 && scene.price < scene.p1 ? scene.price : null;
  const markY = shown === null ? -100 : Math.round(yOf(shown)) + 0.5, tagH = compact ? 13 : 15;
  const tagY = shown === null ? -100 : Math.max(1, Math.min(h - tagH - 1, Math.round(markY - tagH / 2))), tagCenterY = tagY + tagH / 2;

  // Subtle horizontal gridlines + price axis labels.
  const step = tickStep(scene, h);
  ctx.strokeStyle = rgbaOf(palette.line, palette.dark ? 0.52 : 0.72);
  ctx.lineWidth = 1;
  ctx.fillStyle = palette.muted;
  ctx.font = compact ? '600 8.5px ui-monospace, monospace' : '600 9.5px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  for (let k = Math.ceil(scene.p0 / step); k * step <= scene.p1; k++) {
    const y = Math.round(yOf(k * step)) + 0.5;
    if (y < 8 || y > plotH - 6) continue;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(axisX, y);
    ctx.stroke();
    if (Math.abs(y - tagCenterY) >= tagH * 0.92) ctx.fillText(fmtPrice(k * step, step), axisX + 4, y);
  }

  // What is drawn by time or price stays on the plot.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, plotW, plotH);
  ctx.clip?.();

  // 3. Key levels, dashed, and the VWAP lines.
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = rgbaOf(palette.level, 0.78);
  for (const line of scene.lines) {
    const y = Math.round(yOf(line.price)) + 0.5, x0 = Math.max(0, xOf(line.from)), x1 = Math.min(plotW, xOf(line.to));
    if (y < 0 || y > plotH || x1 <= x0) continue;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = palette.vwap;
  ctx.lineWidth = compact ? 1.25 : 1.5;
  for (const points of scene.vwaps) {
    let open = false;
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      // The point before the left edge and the one after the right are drawn to, so the line runs across the whole plot.
      if ((points[i + 1]?.t ?? Infinity) < scene.t0) continue;
      if (open) ctx.lineTo(xOf(p.t), yOf(p.vwap)); else ctx.moveTo(xOf(p.t), yOf(p.vwap));
      open = true;
      if (p.t > scene.t1) break;
    }
    if (open) ctx.stroke();
  }
  ctx.lineWidth = 1;

  // 4. Candles.
  const stepX = scene.barMs / (scene.t1 - scene.t0) * plotW;
  const bodyW = Math.max(1.5, Math.min(24, stepX * (stepX < 14 ? 0.62 : 0.72)));
  for (const bar of scene.candles) {
    const cx = xOf(bar.t + scene.barMs / 2), col = bar.c >= bar.o ? palette.candleUp : palette.candleDown;
    const yTop = yOf(Math.max(bar.o, bar.c)), yBot = yOf(Math.min(bar.o, bar.c));
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(Math.round(cx) + 0.5, yOf(bar.h));
    ctx.lineTo(Math.round(cx) + 0.5, yOf(bar.l));
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(cx - bodyW / 2, yTop, bodyW, Math.max(1.4, yBot - yTop));
  }

  // 5. Trade bubbles, sized as the map sizes them, on a chart a third as wide.
  for (const b of scene.bubbles) {
    const r = Math.max(2, bubbleRadius(b.size, 1) * (compact ? 0.25 : 0.34)), col = b.buy ? palette.bid : palette.ask;
    ctx.beginPath();
    ctx.arc(xOf(b.t), yOf(b.price), r, 0, Math.PI * 2);
    ctx.fillStyle = rgbaOf(col, palette.dark ? 0.28 : 0.22);
    ctx.fill();
    ctx.strokeStyle = rgbaOf(col, 0.92);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.restore();

  // 6. The liquidation levels' lane: above the price they buy, below it they sell.
  if (liqW > 0 && scene.liq) {
    ctx.fillStyle = rgbaOf(palette.panel, palette.dark ? 0.68 : 0.82);
    ctx.fillRect(plotW, 0, liqW, plotH);
    ctx.strokeStyle = rgbaOf(palette.line, 0.78);
    ctx.beginPath();
    ctx.moveTo(Math.round(plotW) + 0.5, 0);
    ctx.lineTo(Math.round(plotW) + 0.5, plotH);
    ctx.stroke();
    for (const bar of scene.liq) {
      ctx.fillStyle = rgbaOf(bar.above ? palette.bid : palette.ask, 0.7);
      ctx.fillRect(plotW + 2, yOf(bar.price) - 1, Math.max(1, Math.min(1, bar.share) * (liqW - 4)), 2.2);
    }
  }

  // 7. The resting book's bars beside the axis.
  ctx.strokeStyle = rgbaOf(palette.line, 0.78);
  ctx.beginPath();
  ctx.moveTo(Math.round(axisX) + 0.5, 0);
  ctx.lineTo(Math.round(axisX) + 0.5, h);
  ctx.stroke();
  for (const bar of scene.book) {
    const len = Math.max(1, Math.min(1, bar.share) * (profileW - 3));
    ctx.fillStyle = rgbaOf(bar.above ? palette.ask : palette.bid, 0.62);
    ctx.fillRect(axisX - 2 - len, yOf(bar.price) - 1.5, len, compact ? 2.5 : 3.2);
  }

  // 8. The price: a dashed line and its tag on the axis.
  if (shown === null) return;
  const ink = scene.rising ? palette.bid : palette.ask;
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.moveTo(0, markY);
  ctx.lineTo(axisX, markY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = ink;
  ctx.fillRect(axisX + 1, tagY, Math.max(32, axisW - 2), tagH);
  ctx.fillStyle = textOn(ink, 1, palette);
  ctx.font = compact ? '700 8.5px ui-monospace, monospace' : '700 9.5px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(fmtPrice(shown, step), axisX + 4, tagCenterY + 0.5);
}

interface CacheEntry {
  key: string;
  canvas: HTMLCanvasElement;
}

export interface PreviewMapRenderer {
  readonly canvas: HTMLCanvasElement;
  /** Number of full scene repaints performed (increments ONLY on cache miss). */
  readonly drawCount: number;
  /** Number of visible canvas presentations (cache-hit blits + direct paints). */
  readonly blitCount: number;
  /** Current number of cached offscreen scenes (always <= 2). */
  readonly cacheSize: number;
  /** Render (or blit from cache) for `(theme, width, height, dpr)`. Returns true iff a full scene paint occurred. */
  render(theme: string, width: number, height: number, dpr: number): boolean;
  /** Draw this scene from the next `render` on: the page's chart, or the sample. */
  setScene(scene: MiniScene): void;
  /** Release cached offscreen canvases. */
  clearCache(): void;
}

/**
 * Create a deterministic, 2-entry cached mini-heatmap renderer bound to `canvas` (or a newly created `<canvas>`).
 * Safe when `getContext('2d')` returns `null` (headless / FakeDOM environments).
 */
export function createPreviewMap(canvas?: HTMLCanvasElement): PreviewMapRenderer {
  const el = canvas ?? document.createElement('canvas');
  const cache = new Map<string, CacheEntry>();
  let drawCount = 0;
  let blitCount = 0;
  let lastPaintedKey = '';
  let scene = SAMPLE_SCENE;

  const putCache = (key: string, offscreen: HTMLCanvasElement): void => {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, { key, canvas: offscreen });
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
      else break;
    }
  };

  const render = (theme: string, width: number, height: number, rawDpr: number): boolean => {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const dpr = Math.min(2, Math.max(1, Math.round((Number.isFinite(rawDpr) ? rawDpr : 1) * 4) / 4));
    const id = resolveThemeId(theme);
    const tKey = themeKey(id);
    const key = `${tKey}|${w}|${h}|${dpr}|${scene.version}`;
    if (key === lastPaintedKey) return false;

    const ctx = typeof el.getContext === 'function' ? el.getContext('2d') : null;
    if (!ctx) return false;

    const pxW = Math.max(1, Math.round(w * dpr));
    const pxH = Math.max(1, Math.round(h * dpr));
    if (el.width !== pxW) el.width = pxW;
    if (el.height !== pxH) el.height = pxH;

    // Cache HIT: blit immediately with zero full scene repaint (instant Hold-to-Compare A/B flip).
    const hit = cache.get(key);
    if (hit && typeof ctx.drawImage === 'function') {
      cache.delete(key);
      cache.set(key, hit);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect?.(0, 0, pxW, pxH);
      ctx.drawImage(hit.canvas, 0, 0);
      blitCount++;
      lastPaintedKey = key;
      return false;
    }

    const palette = paletteOf(id);

    // Paint into a cached offscreen canvas when supported so future A/B flips stay zero-redraw.
    if (typeof ctx.drawImage === 'function') {
      const offscreen = document.createElement('canvas');
      offscreen.width = pxW;
      offscreen.height = pxH;
      const offCtx = typeof offscreen.getContext === 'function' ? offscreen.getContext('2d') : null;
      if (offCtx) {
        paintScene(offCtx, palette, w, h, dpr, scene);
        putCache(key, offscreen);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect?.(0, 0, pxW, pxH);
        ctx.drawImage(offscreen, 0, 0);
        drawCount++;
        blitCount++;
        lastPaintedKey = key;
        return true;
      }
    }

    // Fallback when offscreen context or drawImage is unavailable (e.g. minimal canvas stub): paint directly onto target.
    paintScene(ctx, palette, w, h, dpr, scene);
    drawCount++;
    blitCount++;
    lastPaintedKey = key;
    return true;
  };

  return {
    get canvas() { return el; },
    get drawCount() { return drawCount; },
    get blitCount() { return blitCount; },
    get cacheSize() { return cache.size; },
    setScene: next => { scene = next; },
    render,
    clearCache() {
      cache.clear();
      lastPaintedKey = '';
    },
  };
}

/**
 * Deterministic cached Canvas 2D mini-heatmap renderer for the Design Studio's Mini LiquidityMapperFast preview.
 * Renders realistic BTC candles, resting liquidity bands via `heatmap/ramp.ts` `buildLut()`, sparse trade bubbles,
 * VWAP + key level lines, right-side liquidation levels lane, book profile bars, price axis labels, and live mark-price tag
 * using real `Palette` colours across all 26 dark/light + custom themes.
 *
 * Caches at most 2 offscreen rendered scenes keyed by `(themeKey(resolveThemeId(theme)), width, height, dpr)` (DPR capped at 2)
 * so Hold-to-Compare A/B flips blit instantaneously and non-palette hover changes (Design, LED, glow, finish, focus, cap,
 * Waves, backlight, preview mode) perform zero chart repaints.
 */
import { buildLut, stopsFor } from './heatmap/ramp.ts';
import { paletteOf, resolveThemeId, rgb, textOn, themeKey, type Palette } from './theme.ts';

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

let lutDark: Uint8Array | null = null;
let lutLight: Uint8Array | null = null;

function lutFor(dark: boolean): Uint8Array {
  if (dark) return (lutDark ??= buildLut(true));
  return (lutLight ??= buildLut(false));
}

export interface PreviewBubblePoint {
  readonly x: number;
  readonly y: number;
  readonly buy: boolean;
  readonly strength: number;
}

/** Project `PREVIEW_BUBBLES` into canvas CSS pixel coordinates matching `paintScene` so live Waves launch directly from the bubbles. */
export function previewBubblePoints(w: number, h: number): readonly PreviewBubblePoint[] {
  const compact = w < 300 || h < 150;
  const axisW = compact ? 44 : 50;
  const profileW = compact ? 16 : 34;
  const liqW = compact ? 0 : (w >= 390 ? 44 : 26);
  const gutter = axisW + profileW + liqW;
  const plotW = Math.max(80, w - gutter);
  const plotH = Math.max(40, h - (compact ? 6 : 12));
  const stepX = plotW / PREVIEW_CANDLES.length;
  const yOf = (price: number): number => (1 - (price - MIN_PRICE) / (MAX_PRICE - MIN_PRICE)) * plotH;
  return PREVIEW_BUBBLES.map(b => ({
    x: (b.index + 0.5) * stepX,
    y: yOf(b.price),
    buy: b.buy,
    strength: Math.max(0.7, Math.min(1.35, b.radius / 6.5)),
  }));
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

function formatPrice(price: number): string {
  return String(Math.round(price)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function paintScene(ctx: CanvasRenderingContext2D, palette: Palette, w: number, h: number, dpr: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  const compact = w < 300 || h < 150;
  const axisW = compact ? 44 : 50;
  const profileW = compact ? 16 : 34;
  const liqW = compact ? 0 : (w >= 390 ? 44 : 26);
  const gutter = axisW + profileW + liqW;
  const plotW = Math.max(80, w - gutter);
  const plotH = Math.max(40, h - (compact ? 6 : 12));
  const yOf = (price: number): number => (1 - (price - MIN_PRICE) / (MAX_PRICE - MIN_PRICE)) * plotH;

  // 1. Resting liquidity walls / heatmap bands rendered via real `heatmap/ramp.ts` LUT.
  const lut = lutFor(palette.dark);
  const cols = compact ? 36 : 56;
  const rows = compact ? 28 : 44;
  const cw = plotW / cols;
  const rh = plotH / rows;
  for (let x = 0; x < cols; x++) {
    const nx = x / cols;
    for (let y = 0; y < rows; y++) {
      const pr = MAX_PRICE - ((y + 0.5) / rows) * (MAX_PRICE - MIN_PRICE);
      let energy = 0.05 + 0.04 * Math.sin(x * 0.24 + y * 0.31);
      for (const wall of PREVIEW_WALLS) {
        const dist = (pr - wall.price) / wall.spread;
        if (Math.abs(dist) < 2.2) {
          const drift = 0.72 + 0.28 * Math.sin(nx * Math.PI * 2.4 + wall.phase);
          energy += Math.exp(-dist * dist * 2.1) * wall.strength * drift;
        }
      }
      if (energy <= 0.14) continue;
      const clamped = Math.min(1, energy);
      const idx = Math.min(255, Math.max(0, Math.round(clamped * 255))) * 4;
      const r = lut[idx]!, g = lut[idx + 1]!, b = lut[idx + 2]!;
      const alpha = palette.dark
        ? Math.min(0.88, (clamped - 0.1) * 0.98)
        : Math.min(0.82, (clamped - 0.12) * 0.92);
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
      ctx.fillRect(x * cw, y * rh, cw + 0.6, rh + 0.6);
    }
  }

  // 2. Precompute mark-price pill geometry so price-axis ticks never collide behind the live mark tag.
  const markY = Math.round(yOf(PREVIEW_MARK_PRICE)) + 0.5;
  const tagH = compact ? 13 : 15;
  const tagY = Math.max(1, Math.min(h - tagH - 1, Math.round(markY - tagH / 2)));
  const tagCenterY = tagY + tagH / 2;
  const minTickClearance = tagH * 0.92;

  // Subtle horizontal gridlines + price axis labels.
  const stepPrice = h < 160 ? 1500 : h < 250 ? 1000 : 500;
  const firstPrice = Math.ceil((MIN_PRICE + 200) / stepPrice) * stepPrice;
  ctx.strokeStyle = rgbaOf(palette.line, palette.dark ? 0.52 : 0.72);
  ctx.lineWidth = 1;
  ctx.fillStyle = palette.muted;
  ctx.font = compact ? '600 8.5px ui-monospace, monospace' : '600 9.5px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  const axisX = w - axisW;
  for (let pr = firstPrice; pr <= MAX_PRICE - 200; pr += stepPrice) {
    const y = Math.round(yOf(pr)) + 0.5;
    if (y < 8 || y > plotH - 6) continue;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(axisX, y);
    ctx.stroke();
    if (Math.abs(y - tagCenterY) >= minTickClearance) {
      ctx.fillText(formatPrice(pr), axisX + 4, y);
    }
  }

  // 3. Key level dashed line (PDH) & VWAP curve.
  const pdhY = Math.round(yOf(79560)) + 0.5;
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = rgbaOf(palette.level, 0.78);
  ctx.beginPath();
  ctx.moveTo(0, pdhY);
  ctx.lineTo(plotW, pdhY);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = palette.vwap;
  ctx.lineWidth = compact ? 1.25 : 1.5;
  ctx.beginPath();
  let vwapAcc = PREVIEW_CANDLES[0]!.o;
  for (let i = 0; i < PREVIEW_CANDLES.length; i++) {
    const bar = PREVIEW_CANDLES[i]!;
    const mid = (bar.h + bar.l + bar.c) / 3;
    vwapAcc = vwapAcc * 0.86 + mid * 0.14;
    const x = (i + 0.5) * (plotW / PREVIEW_CANDLES.length);
    const y = yOf(vwapAcc);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.lineWidth = 1;

  // 4. Deterministic BTC candles.
  const stepX = plotW / PREVIEW_CANDLES.length;
  const bodyW = Math.max(2, Math.min(8, stepX * 0.58));
  for (let i = 0; i < PREVIEW_CANDLES.length; i++) {
    const bar = PREVIEW_CANDLES[i]!;
    const cx = (i + 0.5) * stepX;
    const up = bar.c >= bar.o;
    const col = up ? palette.candleUp : palette.candleDown;
    const yHigh = yOf(bar.h);
    const yLow = yOf(bar.l);
    const yTop = yOf(Math.max(bar.o, bar.c));
    const yBot = yOf(Math.min(bar.o, bar.c));
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(Math.round(cx) + 0.5, yHigh);
    ctx.lineTo(Math.round(cx) + 0.5, yLow);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(cx - bodyW / 2, yTop, bodyW, Math.max(1.8, yBot - yTop));
  }

  // 5. Sparse buy/sell trade bubbles.
  const bubbleScale = compact ? 0.65 : 1;
  for (const b of PREVIEW_BUBBLES) {
    const cx = (b.index + 0.5) * stepX;
    const cy = yOf(b.price);
    const r = Math.max(3, b.radius * bubbleScale);
    const col = b.buy ? palette.bid : palette.ask;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = rgbaOf(col, palette.dark ? 0.28 : 0.22);
    ctx.fill();
    ctx.strokeStyle = rgbaOf(col, 0.92);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.lineWidth = 1;

  // 6. Right-side liquidation levels lane (desktop & medium widths).
  if (liqW > 0) {
    ctx.fillStyle = rgbaOf(palette.panel, palette.dark ? 0.68 : 0.82);
    ctx.fillRect(plotW, 0, liqW, plotH);
    ctx.strokeStyle = rgbaOf(palette.line, 0.78);
    ctx.beginPath();
    ctx.moveTo(Math.round(plotW) + 0.5, 0);
    ctx.lineTo(Math.round(plotW) + 0.5, plotH);
    ctx.stroke();
    const count = 24;
    for (let i = 0; i < count; i++) {
      const pr = MIN_PRICE + 220 + (i / (count - 1)) * (MAX_PRICE - MIN_PRICE - 440);
      const y = yOf(pr);
      const frac = 0.22 + (((i * 37 + 13) % 73) / 100);
      const len = Math.max(4, Math.min(liqW - 4, frac * (liqW - 4)));
      ctx.fillStyle = rgbaOf(pr > PREVIEW_MARK_PRICE ? palette.bid : palette.ask, 0.7);
      ctx.fillRect(plotW + 2, y - 1, len, 2.2);
    }
  }

  // 7. Right-side resting book profile bars.
  const profileRight = axisX - 2;
  ctx.strokeStyle = rgbaOf(palette.line, 0.78);
  ctx.beginPath();
  ctx.moveTo(Math.round(axisX) + 0.5, 0);
  ctx.lineTo(Math.round(axisX) + 0.5, h);
  ctx.stroke();
  const profCount = compact ? 22 : 34;
  for (let i = 0; i < profCount; i++) {
    const pr = MIN_PRICE + 180 + (i / (profCount - 1)) * (MAX_PRICE - MIN_PRICE - 360);
    const y = yOf(pr);
    const frac = 0.18 + (((i * 29 + 7) % 79) / 100);
    const len = Math.max(3, Math.min(profileW - 3, frac * (profileW - 3)));
    ctx.fillStyle = rgbaOf(pr > PREVIEW_MARK_PRICE ? palette.ask : palette.bid, 0.62);
    ctx.fillRect(profileRight - len, y - 1.5, len, compact ? 2.5 : 3.2);
  }

  // 8. Live mark-price dashed horizontal line + right-axis price tag.
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = palette.bid;
  ctx.beginPath();
  ctx.moveTo(0, markY);
  ctx.lineTo(axisX, markY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = palette.bid;
  ctx.fillRect(axisX + 1, tagY, Math.max(32, axisW - 2), tagH);
  ctx.fillStyle = textOn(palette.bid, 1, palette);
  ctx.font = compact ? '700 8.5px ui-monospace, monospace' : '700 9.5px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(formatPrice(PREVIEW_MARK_PRICE), axisX + 4, tagCenterY + 0.5);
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
    const key = `${tKey}|${w}|${h}|${dpr}`;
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
        paintScene(offCtx, palette, w, h, dpr);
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
    paintScene(ctx, palette, w, h, dpr);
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
    render,
    clearCache() {
      cache.clear();
      lastPaintedKey = '';
    },
  };
}

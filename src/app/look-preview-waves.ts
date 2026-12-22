/**
 * Live Canvas 2D Waves & Glass Refraction preview engine for the Design Studio miniature.
 *
 * Faithfully mirrors `glass/ui-glass.ts` (`OVER` + `FRAG`) and `glass/waves.ts` (`GLASS_INDEX = 1.5`,
 * chromatic dispersion triad, edge-lit bevel rim caustics, and splitter echoes) without spawning an extra
 * WebGL2 context inside the Design Studio modal.
 *
 * Runs strictly while `Waves = Glass` is active in the miniature; `Waves = Solid` clears and hides the layer
 * with zero per-frame work.
 */
import { mixHex, rgb, type Palette } from './theme.ts';
import type { ResolvedChrome } from './chrome-profile.ts';
import { previewBubblePoints } from './look-preview-map.ts';

export interface PreviewGlassRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly kind: 'bar' | 'panel' | 'wall';
  readonly radius: number;
}

export interface PreviewWavesFrameInput {
  readonly now: number;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly mapRect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly rects: readonly PreviewGlassRect[];
  readonly palette: Palette;
  readonly chrome: ResolvedChrome;
  readonly reducedMotion: boolean;
}

export interface PreviewWavesController {
  readonly canvas: HTMLCanvasElement;
  readonly frameCount: number;
  draw(input: PreviewWavesFrameInput): void;
  clear(): void;
  resetClock(now?: number): void;
}

const WAVE_PERIOD_MS = 840;
const WAVE_LIFE_MS = 3200;
const WAVE_SPEED = 0.24; // CSS px per ms (~240 px/s, scaled for miniature workspace)
const GLASS_INDEX = 1.5;
const SEED_OFFSET_MS = 2650; // Immediately displays 3 active waves mid-flight on Frame 0

interface ActiveWave {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly age: number;
  readonly env: number;
  readonly buy: boolean;
  readonly hex: string;
}

function rgbaOf(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a.toFixed(3)})`;
}

function traceRounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rad > 0 && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function perimeterIntersections(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): readonly (readonly [number, number])[] {
  const pts: [number, number][] = [];
  const x1 = rx + rw;
  const y1 = ry + rh;
  const pushHorizontal = (y: number): void => {
    const dy = y - cy;
    const rem = r * r - dy * dy;
    if (rem < 0) return;
    const dx = Math.sqrt(rem);
    if (cx - dx >= rx && cx - dx <= x1) pts.push([cx - dx, y]);
    if (dx > 2 && cx + dx >= rx && cx + dx <= x1) pts.push([cx + dx, y]);
  };
  const pushVertical = (x: number): void => {
    const dx = x - cx;
    const rem = r * r - dx * dx;
    if (rem < 0) return;
    const dy = Math.sqrt(rem);
    if (cy - dy >= ry && cy - dy <= y1) pts.push([x, cy - dy]);
    if (dy > 2 && cy + dy >= ry && cy + dy <= y1) pts.push([x, cy + dy]);
  };
  pushHorizontal(ry);
  pushHorizontal(y1);
  pushVertical(rx);
  pushVertical(x1);
  // If wave is close to the edge even before intersecting, add nearest perimeter point so rim greets incoming light.
  if (pts.length === 0) {
    const nx = clamp(cx, rx, x1);
    const ny = clamp(cy, ry, y1);
    const dist = Math.hypot(nx - cx, ny - cy);
    if (Math.abs(r - dist) < 34) pts.push([nx, ny]);
  }
  return pts;
}

function drawRadialGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rad: number,
  innerColor: string,
  midColor: string,
  outerColor: string,
): void {
  if (typeof ctx.createRadialGradient === 'function') {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, innerColor);
    g.addColorStop(0.42, midColor);
    g.addColorStop(1, outerColor);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = midColor;
    ctx.fillRect(x - rad * 0.4, y - rad * 0.4, rad * 0.8, rad * 0.8);
  }
}

export function createPreviewWaves(existingCanvas?: HTMLCanvasElement): PreviewWavesController {
  const canvas = existingCanvas ?? document.createElement('canvas');
  canvas.className = 'ls-mini-waves';
  canvas.setAttribute('aria-hidden', 'true');

  let originMs: number | null = null;
  let frames = 0;
  let lastPxW = 0;
  let lastPxH = 0;

  const clear = (): void => {
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const resetClock = (now?: number): void => {
    const base = typeof now === 'number' && Number.isFinite(now) ? now : (typeof performance !== 'undefined' ? performance.now() : 0);
    originMs = base - SEED_OFFSET_MS;
  };

  const draw = (input: PreviewWavesFrameInput): void => {
    const { width, height, dpr, mapRect, rects, palette, chrome, reducedMotion } = input;
    if (width <= 0 || height <= 0) return;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return;

    const effDpr = Math.min(2, Math.max(1, dpr || 1));
    const pxW = Math.max(1, Math.round(width * effDpr));
    const pxH = Math.max(1, Math.round(height * effDpr));
    if (pxW !== lastPxW || pxH !== lastPxH) {
      canvas.width = pxW;
      canvas.height = pxH;
      lastPxW = pxW;
      lastPxH = pxH;
    }

    if (originMs === null) resetClock(input.now);
    const elapsed = reducedMotion ? SEED_OFFSET_MS : Math.max(0, input.now - originMs!);

    const points = previewBubblePoints(Math.max(80, mapRect.w), Math.max(40, mapRect.h));
    const nPts = points.length;
    const latestIdx = Math.floor(elapsed / WAVE_PERIOD_MS);
    const waves: ActiveWave[] = [];
    for (let k = latestIdx - 4; k <= latestIdx; k++) {
      if (k < 0) continue;
      const age = elapsed - k * WAVE_PERIOD_MS;
      if (age <= 0 || age > WAVE_LIFE_MS) continue;
      const pt = points[((k * 3 + 1) % nPts + nPts) % nPts]!;
      const r = age * WAVE_SPEED;
      const env = (age < 90 ? age / 90 : Math.exp(-(age - 90) / 1150)) * pt.strength;
      if (env < 0.03) continue;
      waves.push({
        cx: mapRect.x + pt.x,
        cy: mapRect.y + pt.y,
        r,
        age,
        env,
        buy: pt.buy,
        hex: pt.buy ? palette.bid : palette.ask,
      });
    }

    const dark = palette.dark;
    ctx.setTransform(effDpr, 0, 0, effDpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // ---- Pass 1: Open-screen concentric wave fronts (`OVER` shader equivalent) ----
    ctx.save();
    ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    const walls = rects.filter(r => r.kind === 'wall');

    for (const wv of waves) {
      const waveCol = dark ? wv.hex : mixHex(wv.hex, '#000000', 0.45);
      const coreCol = dark ? mixHex(wv.hex, '#ffffff', 0.38) : mixHex(wv.hex, '#000000', 0.30);

      // Soft outer luminous halo around crest
      ctx.beginPath();
      ctx.arc(wv.cx, wv.cy, wv.r, 0, Math.PI * 2);
      ctx.strokeStyle = rgbaOf(waveCol, (dark ? 0.16 : 0.12) * wv.env);
      ctx.lineWidth = 7.5;
      ctx.stroke();

      // Primary crisp wave crest
      ctx.beginPath();
      ctx.arc(wv.cx, wv.cy, wv.r, 0, Math.PI * 2);
      ctx.strokeStyle = rgbaOf(coreCol, (dark ? 0.48 : 0.36) * wv.env);
      ctx.lineWidth = 1.75;
      ctx.stroke();

      // Trailing secondary harmonic ripple
      if (wv.r > 18) {
        ctx.beginPath();
        ctx.arc(wv.cx, wv.cy, wv.r - 13, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaOf(waveCol, (dark ? 0.24 : 0.18) * wv.env);
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // Fresh trade-bubble impact flash
      if (wv.age < 640) {
        const flash = (1 - wv.age / 640) * wv.env;
        drawRadialGlow(
          ctx,
          wv.cx,
          wv.cy,
          26 + wv.age * 0.04,
          rgbaOf(coreCol, (dark ? 0.36 : 0.24) * flash),
          rgbaOf(waveCol, (dark ? 0.16 : 0.10) * flash),
          'rgba(0,0,0,0)',
        );
      }

      // Faint reflected echoes bouncing off Flow|Map and Map|Book glass splitters
      for (const wall of walls) {
        const wallX = wall.x + wall.w * 0.5;
        const distWall = Math.abs(wallX - wv.cx);
        if (wv.r > distWall + 6) {
          const mirrorX = 2 * wallX - wv.cx;
          ctx.beginPath();
          ctx.arc(mirrorX, wv.cy, wv.r * 0.96, 0, Math.PI * 2);
          ctx.strokeStyle = rgbaOf(waveCol, (dark ? 0.15 : 0.10) * wv.env);
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // ---- Pass 2: Frosted Glass Plates, Chromatic Refraction & Edge-Lit Rim Caustics (`FRAG` equivalent) ----
    for (const rect of rects) {
      if (rect.w <= 0 || rect.h <= 0) continue;

      if (rect.kind === 'wall') {
        // Glass splitter seam: subtle frosted divider that lights up intensely where wave rings strike it.
        ctx.save();
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        const wx = rect.x + rect.w * 0.5;
        for (const wv of waves) {
          const dx = wx - wv.cx;
          const rem = wv.r * wv.r - dx * dx;
          if (rem < 0) continue;
          const dy = Math.sqrt(rem);
          const col = dark ? wv.hex : mixHex(wv.hex, '#000000', 0.38);
          for (const hitY of [wv.cy - dy, wv.cy + dy]) {
            if (hitY < rect.y - 16 || hitY > rect.y + rect.h + 16) continue;
            drawRadialGlow(
              ctx,
              wx,
              hitY,
              22,
              rgbaOf(dark ? mixHex(col, '#ffffff', 0.45) : col, (dark ? 0.85 : 0.55) * wv.env),
              rgbaOf(col, (dark ? 0.38 : 0.24) * wv.env),
              'rgba(0,0,0,0)',
            );
          }
        }
        ctx.restore();
        continue;
      }

      ctx.save();
      ctx.beginPath();
      traceRounded(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius);
      if (typeof ctx.clip === 'function') ctx.clip();

      // 2a. Base frosted glass body using OKLCH resolver's safe surface tint + vertical sky sheen
      ctx.fillStyle = rect.kind === 'bar' ? chrome.glSurfaceHi : chrome.glSurface;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

      if (typeof ctx.createLinearGradient === 'function') {
        const sky = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
        sky.addColorStop(0, dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.28)');
        sky.addColorStop(0.55, 'rgba(255,255,255,0)');
        sky.addColorStop(1, dark ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.05)');
        ctx.fillStyle = sky;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      // 2b. Slowed & bent chromatic wave refraction inside the glass (`GLASS_INDEX = 1.5`)
      ctx.save();
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      for (const wv of waves) {
        const nx = clamp(wv.cx, rect.x, rect.x + rect.w);
        const ny = clamp(wv.cy, rect.y, rect.y + rect.h);
        const dEdge = Math.hypot(nx - wv.cx, ny - wv.cy);
        if (wv.r < dEdge - 14) continue;
        const rGlass = Math.max(4, dEdge + (wv.r - dEdge) / GLASS_INDEX);
        const baseCol = dark ? wv.hex : mixHex(wv.hex, '#000000', 0.42);
        const warmShift = dark ? mixHex(wv.hex, '#ff9068', 0.35) : mixHex(wv.hex, '#6e2214', 0.35);
        const coolShift = dark ? mixHex(wv.hex, '#68d4ff', 0.38) : mixHex(wv.hex, '#0e4c70', 0.35);
        const capAlpha = (dark ? 0.17 : 0.13) * wv.env;

        // Refractive sky-slope wave tilt shimmer across glass face
        ctx.beginPath();
        ctx.arc(wv.cx, wv.cy, rGlass, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? `rgba(255,255,255,${(0.10 * wv.env).toFixed(3)})` : `rgba(15,23,42,${(0.08 * wv.env).toFixed(3)})`;
        ctx.lineWidth = 11;
        ctx.stroke();

        // Chromatic dispersion triad (`0.965r`, `1.00r`, `1.035r`)
        ctx.beginPath();
        ctx.arc(wv.cx, wv.cy, rGlass * 0.965, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaOf(warmShift, capAlpha * 0.95);
        ctx.lineWidth = 3.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(wv.cx, wv.cy, rGlass, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaOf(dark ? mixHex(baseCol, '#ffffff', 0.35) : baseCol, capAlpha * 1.15);
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(wv.cx, wv.cy, rGlass * 1.035, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaOf(coolShift, capAlpha * 0.95);
        ctx.lineWidth = 3.2;
        ctx.stroke();

        // Soft entry bloom near closest glass edge (capped so text stays WCAG-readable)
        const edgeProx = Math.exp(-Math.pow((wv.r - dEdge) / 68, 2));
        if (edgeProx > 0.08) {
          drawRadialGlow(
            ctx,
            nx,
            ny,
            42,
            rgbaOf(baseCol, (dark ? 0.22 : 0.14) * wv.env * edgeProx),
            rgbaOf(baseCol, (dark ? 0.09 : 0.06) * wv.env * edgeProx),
            'rgba(0,0,0,0)',
          );
        }
      }
      ctx.restore();

      // 2c. Edge-lit glass rim caustics (3.5px perimeter bevel lights up brightly where waves strike!)
      if (typeof ctx.clip === 'function' && rect.w > 8 && rect.h > 8) {
        ctx.save();
        ctx.beginPath();
        traceRounded(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius);
        traceRounded(ctx, rect.x + 3.5, rect.y + 3.5, rect.w - 7, rect.h - 7, Math.max(0, rect.radius - 2));
        ctx.clip('evenodd');
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        for (const wv of waves) {
          const hits = perimeterIntersections(wv.cx, wv.cy, wv.r, rect.x, rect.y, rect.w, rect.h);
          if (hits.length === 0) continue;
          const rimCol = dark ? wv.hex : mixHex(wv.hex, '#000000', 0.34);
          const hotCol = dark ? mixHex(wv.hex, '#ffffff', 0.55) : rimCol;
          for (const [hx, hy] of hits) {
            drawRadialGlow(
              ctx,
              hx,
              hy,
              54,
              rgbaOf(hotCol, (dark ? 0.92 : 0.62) * wv.env),
              rgbaOf(rimCol, (dark ? 0.46 : 0.30) * wv.env),
              'rgba(0,0,0,0)',
            );
          }
        }
        ctx.restore();
      }

      // 2d. Permanent crisp glass bevel catchlights (1px top/left lit, 1px bottom/right shaded)
      ctx.fillStyle = chrome.glRim;
      ctx.fillRect(rect.x, rect.y, rect.w, 1);
      ctx.fillRect(rect.x, rect.y, 1, rect.h);
      ctx.fillStyle = dark ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.14)';
      ctx.fillRect(rect.x, rect.y + rect.h - 1, rect.w, 1);
      ctx.fillRect(rect.x + rect.w - 1, rect.y, 1, rect.h);

      ctx.restore();
    }

    frames++;
  };

  return {
    canvas,
    get frameCount() { return frames; },
    draw,
    clear,
    resetClock,
  };
}

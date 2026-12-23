/**
 * Live Canvas 2D Waves & Glass Refraction preview engine for the Design Studio miniature.
 *
 * Mirrors `glass/ui-glass.ts` (`OVER` + `FRAG`) and takes every optical parameter directly from
 * `glass/surface.ts` (`lightOf`) so the miniature can never disagree with the real WebGL2 glass:
 * bars and splitters always draw with `lightOf('bar', ...)`, while pop-up panels and menus draw
 * with `lightOf('panel', ...)` (rim gain and shoulder roll-off, interior cap, clear vs matte ring/ghost/split,
 * blurred map-canvas frost with contrast guard, smoked tint darkening, and fluted cylindrical reeds).
 *
 * Runs strictly while `Waves = Glass` is active in the miniature; `Waves = Solid` clears and hides the layer
 * with zero per-frame work. Frost blur and fluted reed patterns cache across frames and only rebuild on theme/size change.
 */
import { lightness } from './colour.ts';
import { mixHex, rgb, type Palette } from './theme.ts';
import type { ResolvedChrome } from './chrome-profile.ts';
import { HAND_SPEED, HandRings } from './glass/hand.ts';
import { GLASS_DEFAULTS, lightOf, readGlass, textLimit, type GlassSettings, type SurfaceLight } from './glass/surface.ts';
import { previewPricePoint } from './look-preview-map.ts';
import type { MiniScene } from './look-scene.ts';

export interface PreviewGlassRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly kind: 'bar' | 'panel' | 'wall';
  readonly radius: number;
}

/** A flow row's end on the miniature, where its large changes start their waves (`onLargeFlow` on the page). */
export interface PreviewWaveSource {
  readonly x: number;
  readonly y: number;
  readonly buy: boolean;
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
  /** The flow rows' ends, by venue and by size. Waves start there and at the price, as on the page. */
  readonly flowEnds?: readonly PreviewWaveSource[];
  /** What the miniature's map shows (the sample when left out): the price waves start at its price. */
  scene?: MiniScene;
  /** Active pop-up glass settings (`glass/surface.ts`); defaults to `GLASS_DEFAULTS` when omitted. */
  readonly glass?: GlassSettings;
  /** Miniature map canvas sampled and blurred small whenever a panel rect has `frost > 0`. */
  readonly mapCanvas?: HTMLCanvasElement | null;
  /** Revision key of `mapCanvas` (theme + dimensions) so the small frost blur only rebuilds when the map changes. */
  readonly mapRevision?: string;
}

export interface PreviewWavesController {
  readonly canvas: HTMLCanvasElement;
  readonly frameCount: number;
  /** Optical parameters last applied to bar rects during `draw()` (exact `lightOf('bar', ...)` result). */
  readonly lastBarLight: SurfaceLight | null;
  /** Optical parameters last applied to pop-up panel/menu rects during `draw()` (exact `lightOf('panel', ...)` result). */
  readonly lastPanelLight: SurfaceLight | null;
  draw(input: PreviewWavesFrameInput): void;
  clear(): void;
  resetClock(now?: number): void;
  /** The rings of the pointer over the miniature's glass (glass/hand.ts), the page's own numbers, in neither side's colour. */
  readonly hand: HandRings;
}

const WAVE_PERIOD_MS = 840;
const WAVE_LIFE_MS = 3200;
const WAVE_SPEED = 0.24; // CSS px per ms (~240 px/s, scaled for miniature workspace)
const GLASS_INDEX = 1.5;
const SEED_OFFSET_MS = 2650; // Immediately displays 3 active waves mid-flight on Frame 0
/** Shoulder roll-off knee matching `surface.ts` (`RIM_KNEE_SHARE`) and `ui-glass.ts` (`rimRoll`). */
const RIM_KNEE_SHARE = 0.55;
/** Smoke mix targets matching `ui-glass.ts` (`dark ? vec3(0.0) : vec3(0.25, 0.27, 0.30)`). */
const SMOKE_DARK = '#000000';
const SMOKE_LIGHT = '#40454d';

interface ActiveWave {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly age: number;
  readonly env: number;
  readonly hex: string;
  /** Laid by the pointer, not by an order: it lights a border only where it reaches it. */
  readonly hand: boolean;
}

/** The orders at the price, in turn: side and size (1 = a middling one). */
const PRICE_ORDERS: readonly { readonly buy: boolean; readonly strength: number }[] = [
  { buy: true, strength: 1.3 }, { buy: false, strength: 0.85 }, { buy: true, strength: 0.75 }, { buy: false, strength: 1.2 }, { buy: true, strength: 1 },
];
const FLOW_STRENGTH = 0.8;
/** From one flow row to the next: shares no factor with any number of rows the column can hold (1 to 10), so each takes its turn. */
const FLOW_STRIDE = 11;
/** How much of a ring's height the miniature draws for the fine wake, which it has no water for. */
const WAKE_SHARE = 0.35;

/**
 * Resolve the exact optical parameters (`SurfaceLight`) the miniature uses for one piece of glass:
 * bars and splitters always take `lightOf('bar', ...)`, while pop-up panels and menus take `lightOf('panel', ...)`.
 */
export function previewGlassParams(
  kind: PreviewGlassRect['kind'],
  glass: GlassSettings,
  dark: boolean,
): SurfaceLight {
  return lightOf(kind === 'panel' ? 'panel' : 'bar', glass, dark, 0);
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Soft asymptotic roll-off matching `ui-glass.ts` inside light (`cap * (1 - exp(-x / cap))`). */
function softCap(x: number, cap: number): number {
  if (!(x > 0) || !(cap > 1e-4)) return 0;
  return cap * (1 - Math.exp(-x / cap));
}

/** C1 shoulder roll-off matching `surface.ts` and `ui-glass.ts` (`cap <= 0` means no roll-off, used by bars). */
function rimRoll(x: number, cap: number): number {
  if (!(x > 0)) return 0;
  if (!(cap > 1e-4)) return x;
  const knee = cap * RIM_KNEE_SHARE;
  if (x <= knee) return x;
  const head = cap - knee;
  return knee + head * (1 - Math.exp(-(x - knee) / head));
}

function perimeterIntersections(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): [number, number][] {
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

/** Snap an origin point onto the nearest point on a rectangle's border (even when the origin lies inside the rect). */
function nearestBorderPoint(cx: number, cy: number, rx: number, ry: number, rw: number, rh: number): [number, number] {
  const x1 = rx + rw, y1 = ry + rh;
  let nx = clamp(cx, rx, x1);
  let ny = clamp(cy, ry, y1);
  if (cx > rx && cx < x1 && cy > ry && cy < y1) {
    const dl = cx - rx, dr = x1 - cx, dt = cy - ry, db = y1 - cy;
    const nearest = Math.min(dl, dr, dt, db);
    if (nearest === dl) nx = rx;
    else if (nearest === dr) nx = x1;
    else if (nearest === dt) ny = ry;
    else ny = y1;
  }
  return [nx, ny];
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
  if (!(rad > 0.5)) return;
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
  const hand = new HandRings();
  let lastPxW = 0;
  let lastPxH = 0;
  let lastBarLight: SurfaceLight | null = null;
  let lastPanelLight: SurfaceLight | null = null;

  // Cached small blurred copy of the miniature's own map canvas (rebuilt only on theme/size change, never per frame).
  let frostCanvas: HTMLCanvasElement | null = null;
  let frostScratch: HTMLCanvasElement | null = null;
  let frostKey = '';

  // Cached tiny 1D repeating pattern for vertical fluted reeds (rebuilt only when ribWidth/ribShade/polarity changes).
  let ribPattern: CanvasPattern | null = null;
  let ribPatternKey = '';
  // Cached WCAG frost contrast veil alpha (rebuilt only on palette/frost/tint change, never per frame).
  let frostVeilKey = '';
  let frostVeilVal = 0;

  /** Build or reuse a tiny blurred copy of the miniature's own map canvas using a 2-pass bilinear pyramid. */
  const ensureFrost = (
    mapCanvas: HTMLCanvasElement | null | undefined,
    mapRect: PreviewWavesFrameInput['mapRect'],
    mapRevision: string | undefined,
    bg: string,
  ): HTMLCanvasElement | null => {
    if (!mapCanvas || mapCanvas.width < 1 || mapCanvas.height < 1 || mapRect.w < 4 || mapRect.h < 4) return null;
    const fw = Math.max(16, Math.min(96, Math.round(mapRect.w / 6)));
    const fh = Math.max(12, Math.min(72, Math.round(mapRect.h / 6)));
    const key = `${mapRevision ?? ''}|${bg}|${fw}x${fh}|${mapCanvas.width}x${mapCanvas.height}`;
    if (frostCanvas && frostKey === key) return frostCanvas;

    const dst = frostCanvas ?? document.createElement('canvas');
    const dstCtx = typeof dst.getContext === 'function' ? dst.getContext('2d') : null;
    if (!dstCtx || typeof dstCtx.drawImage !== 'function') return null;
    if (dst.width !== fw) dst.width = fw;
    if (dst.height !== fh) dst.height = fh;
    frostCanvas = dst;

    // Composite over theme bg first so transparent cells never blur black on light themes (mirrors `ui-glass.ts`).
    dstCtx.setTransform(1, 0, 0, 1, 0, 0);
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.fillStyle = bg;
    dstCtx.fillRect(0, 0, fw, fh);
    dstCtx.drawImage(mapCanvas, 0, 0, fw, fh);

    // Two cheap downsample/upsample bilinear passes turn the 1/6-scale map into a creamy frosted backdrop.
    const sw = Math.max(8, fw >> 1);
    const sh = Math.max(6, fh >> 1);
    const tmp = frostScratch ?? document.createElement('canvas');
    const tmpCtx = typeof tmp.getContext === 'function' ? tmp.getContext('2d') : null;
    if (tmpCtx && typeof tmpCtx.drawImage === 'function') {
      if (tmp.width !== sw) tmp.width = sw;
      if (tmp.height !== sh) tmp.height = sh;
      frostScratch = tmp;
      tmpCtx.setTransform(1, 0, 0, 1, 0, 0);
      tmpCtx.imageSmoothingEnabled = true;
      for (let pass = 0; pass < 2; pass++) {
        tmpCtx.clearRect(0, 0, sw, sh);
        tmpCtx.drawImage(dst, 0, 0, sw, sh);
        dstCtx.clearRect(0, 0, fw, fh);
        dstCtx.drawImage(tmp, 0, 0, fw, fh);
      }
    }

    frostKey = key;
    return dst;
  };

  /** Build or reuse a 9×1 repeating CanvasPattern matching `ui-glass.ts` fluted reed crest/groove relief. */
  const ensureRibPattern = (
    ctx: CanvasRenderingContext2D,
    ribWidth: number,
    ribShade: number,
    dark: boolean,
  ): CanvasPattern | null => {
    if (typeof ctx.createPattern !== 'function') return null;
    const w = Math.max(2, Math.round(ribWidth));
    const key = `${w}|${ribShade.toFixed(4)}|${dark ? 1 : 0}`;
    if (ribPatternKey === key) return ribPattern;
    const patCanvas = document.createElement('canvas');
    patCanvas.width = w;
    patCanvas.height = 1;
    const pCtx = typeof patCanvas.getContext === 'function' ? patCanvas.getContext('2d') : null;
    if (!pCtx) return null;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5;
      const groove = smoothstep(0.34, 0.5, Math.abs(u));
      const crest = Math.exp(-Math.pow((u + 0.16) / 0.22, 2));
      const delta = (crest * 0.9 - groove * 1.15) * ribShade;
      if (delta > 0.001) {
        pCtx.fillStyle = `rgba(255,255,255,${clamp(delta * (dark ? 2.4 : 3.0), 0, 0.24).toFixed(3)})`;
        pCtx.fillRect(x, 0, 1, 1);
      } else if (delta < -0.001) {
        pCtx.fillStyle = `rgba(0,0,0,${clamp(-delta * (dark ? 3.2 : 2.6), 0, 0.28).toFixed(3)})`;
        pCtx.fillRect(x, 0, 1, 1);
      }
    }
    ribPattern = ctx.createPattern(patCanvas, 'repeat');
    ribPatternKey = key;
    return ribPattern;
  };

  const clear = (): void => {
    hand.clear();
    frostKey = '';
    frostCanvas = null;
    frostScratch = null;
    ribPattern = null;
    ribPatternKey = '';
    frostVeilKey = '';
    frostVeilVal = 0;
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

    const dark = palette.dark;
    const glassSettings = input.glass ? readGlass(input.glass) : GLASS_DEFAULTS;
    const barLight = previewGlassParams('bar', glassSettings, dark);
    const panelLight = previewGlassParams('panel', glassSettings, dark);
    lastBarLight = barLight;
    lastPanelLight = panelLight;

    // Waves start where the page's do: every other one at the price, the rest at the flow rows' ends in turn (by venue, by size).
    const price = previewPricePoint(Math.max(80, mapRect.w), Math.max(40, mapRect.h), input.scene);
    const ends = input.flowEnds ?? [];
    const latestIdx = Math.floor(elapsed / WAVE_PERIOD_MS);
    const waves: ActiveWave[] = [];
    for (let k = Math.max(0, latestIdx - 4); k <= latestIdx; k++) {
      const age = elapsed - k * WAVE_PERIOD_MS;
      if (age <= 0 || age > WAVE_LIFE_MS) continue;
      const n = k >> 1, end = k % 2 === 1 && ends.length > 0 ? ends[(n * FLOW_STRIDE) % ends.length]! : null;
      const order = PRICE_ORDERS[(ends.length > 0 ? n : k) % PRICE_ORDERS.length]!;
      const env = (age < 90 ? age / 90 : Math.exp(-(age - 90) / 1150)) * (end ? FLOW_STRENGTH : order.strength);
      if (env < 0.03) continue;
      waves.push({
        cx: end ? end.x : mapRect.x + price.x,
        cy: end ? end.y : mapRect.y + price.y,
        r: age * WAVE_SPEED,
        age,
        env,
        hex: (end ?? order).buy ? palette.bid : palette.ask,
        hand: false,
      });
    }
    for (const h of hand.drawn(input.now)) {
      waves.push({ cx: h.x, cy: h.y, r: h.r, age: h.r / HAND_SPEED, env: h.env * (hand.settings.style === 'wake' ? WAKE_SHARE : 1), hex: palette.text, hand: true });
    }

    // Prepare blurred frost backdrop once only when at least one panel rect needs frost.
    const needsFrost = panelLight.frost > 0.001 && rects.some(r => r.kind === 'panel' && r.w > 8 && r.h > 8);
    const frostSrc = needsFrost ? ensureFrost(input.mapCanvas, mapRect, input.mapRevision, palette.bg) : null;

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

      // The flash where it starts
      if (wv.age < 640 && !wv.hand) {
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
      if (!wv.hand) for (const wall of walls) {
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

    // ---- Pass 2: Glass Plates, Blurred Frost, Fluted Reeds, Interior Calm & Edge-Lit Rims (`FRAG` equivalent) ----
    const capRef = dark ? 0.12 : 0.10;
    for (const rect of rects) {
      if (rect.w <= 0 || rect.h <= 0) continue;

      if (rect.kind === 'wall') {
        // Glass splitter seam: subtle frosted divider that lights up where wave rings strike it.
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

      const light = rect.kind === 'panel' ? panelLight : barLight;

      ctx.save();
      ctx.beginPath();
      traceRounded(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius);
      if (typeof ctx.clip === 'function') ctx.clip();

      // 2a. Base glass tint (darkened toward obsidian/slate for Smoked glass via `light.tintSmoke`)
      const rawTint = rect.kind === 'bar' ? chrome.face : palette.panel;
      const panelTint = light.tintSmoke > 0 ? mixHex(rawTint, dark ? SMOKE_DARK : SMOKE_LIGHT, light.tintSmoke) : rawTint;
      ctx.fillStyle = panelTint;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

      // 2b. Blurred miniature map frost inside the 3 px rim inset (`light.frost`, `light.frostContrast`, fluted `light.ribWidth`/`light.ribBend`)
      if (light.frost > 0.001 && frostSrc && typeof ctx.drawImage === 'function' && rect.w > 8 && rect.h > 8) {
        const fx0 = Math.max(rect.x + 3, mapRect.x);
        const fy0 = Math.max(rect.y + 3, mapRect.y);
        const fx1 = Math.min(rect.x + rect.w - 3, mapRect.x + mapRect.w);
        const fy1 = Math.min(rect.y + rect.h - 3, mapRect.y + mapRect.h);
        if (fx1 > fx0 && fy1 > fy0) {
          const scaleX = frostSrc.width / Math.max(1, mapRect.w);
          const scaleY = frostSrc.height / Math.max(1, mapRect.h);
          const sy = clamp((fy0 - mapRect.y) * scaleY, 0, Math.max(0, frostSrc.height - 1));
          const sh = Math.max(1, Math.min(frostSrc.height - sy, (fy1 - fy0) * scaleY));
          ctx.save();
          ctx.globalAlpha = clamp(light.frost, 0, 1);
          if (light.ribWidth > 0.5) {
            // Cylindrical fluted reeds: each 9 px rib samples a sideways-bent slice (`light.ribBend`) of the blurred map.
            const step = light.ribWidth;
            const bendHalf = light.ribBend * 0.55;
            const firstCol = Math.floor((fx0 - rect.x) / step);
            const lastCol = Math.ceil((fx1 - rect.x) / step);
            for (let col = firstCol; col < lastCol; col++) {
              const rx0 = Math.max(fx0, rect.x + col * step);
              const rx1 = Math.min(fx1, rect.x + (col + 1) * step);
              const rw = rx1 - rx0;
              if (rw <= 0.25) continue;
              const midMapX = (rx0 + rx1) * 0.5 - mapRect.x;
              const srcHalf = (rw * 0.5 + bendHalf) * scaleX;
              const scx = midMapX * scaleX;
              const sx0 = clamp(scx - srcHalf, 0, Math.max(0, frostSrc.width - 1));
              const sx1 = clamp(scx + srcHalf, sx0 + 0.5, frostSrc.width);
              ctx.drawImage(frostSrc, sx0, sy, sx1 - sx0, sh, rx0, fy0, rw, fy1 - fy0);
            }
          } else {
            const sx = clamp((fx0 - mapRect.x) * scaleX, 0, Math.max(0, frostSrc.width - 1));
            const sw = Math.max(1, Math.min(frostSrc.width - sx, (fx1 - fx0) * scaleX));
            ctx.drawImage(frostSrc, sx, sy, sw, sh, fx0, fy0, fx1 - fx0, fy1 - fy0);
          }
          ctx.restore();

          // Contrast-preserving resting veil scaled by `light.frostContrast` (6:1 on satin/smoked vs 5.2:1 on frosted/fluted).
          if (light.frostContrast > 0) {
            const vKey = `${panelTint}|${palette.panel}|${palette.text}|${palette.muted}|${dark ? 1 : 0}|${light.frostContrast}|${light.frost.toFixed(4)}`;
            if (vKey !== frostVeilKey) {
              frostVeilKey = vKey;
              const yTint = lightness(panelTint);
              const yLim = textLimit(palette.panel, [palette.text, palette.muted], dark, light.frostContrast);
              const headroom = Math.abs(yLim - yTint);
              const strictBias = clamp((light.frostContrast - 4.6) * 0.14, 0, 0.24);
              const tightBoost = headroom < 0.015 ? 0.12 : 0;
              frostVeilVal = clamp((strictBias + tightBoost) * light.frost, 0, 0.34);
            }
            if (frostVeilVal > 0.005) {
              ctx.fillStyle = rgbaOf(panelTint, frostVeilVal);
              ctx.fillRect(fx0, fy0, fx1 - fx0, fy1 - fy0);
            }
          }
        }
      }

      // 2c. Fluted vertical reed shading (`light.ribWidth`, `light.ribShade`)
      const flutePat = light.ribWidth > 0.5 && light.ribShade > 0 ? ensureRibPattern(ctx, light.ribWidth, light.ribShade, dark) : null;
      if (flutePat) {
        ctx.save();
        if (typeof ctx.translate === 'function') {
          ctx.translate(rect.x, rect.y);
          ctx.fillStyle = flutePat;
          ctx.fillRect(0, 0, rect.w, rect.h);
        } else {
          ctx.fillStyle = flutePat;
          ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        }
        ctx.restore();
      }

      // 2d. Resting vertical sky sheen matching `ui-glass.ts` (`dark ? 0.05 : 0.035`)
      if (typeof ctx.createLinearGradient === 'function') {
        const sky = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
        sky.addColorStop(0, dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.24)');
        sky.addColorStop(0.55, 'rgba(255,255,255,0)');
        sky.addColorStop(1, dark ? 'rgba(0,0,0,0.14)' : 'rgba(0,0,0,0.04)');
        ctx.fillStyle = sky;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      // 2e. Inside wave & spark light driven strictly by `light.cap`, `insideRing`, `insideSplit`, `insideGhost`, `insideGlow*`, `insideWave`, `insideSlope`
      if (light.cap > 1e-4) {
        const capScale = light.cap / capRef;
        ctx.save();
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        for (const wv of waves) {
          if (wv.hand && rect.kind === 'panel' && light.insideRing < 0.001) continue; // matte inside: the hand shows on the border alone
          const [nx, ny] = nearestBorderPoint(wv.cx, wv.cy, rect.x, rect.y, rect.w, rect.h);
          const dEdge = Math.hypot(nx - wv.cx, ny - wv.cy);
          const insidePanel = rect.kind === 'panel';
          if (!insidePanel && wv.r < dEdge - 14) continue;
          const rGlass = Math.max(4, dEdge + Math.max(0, wv.r - dEdge) / GLASS_INDEX);
          const baseCol = dark ? wv.hex : mixHex(wv.hex, '#000000', 0.42);

          // Refractive sky-slope wave tilt shimmer across glass face (`light.insideSlope`, `light.insideWave`)
          if (light.insideSlope > 0.001 && light.insideWave > 0.001 && wv.r >= dEdge - 14) {
            const slopeAlpha = softCap(0.11 * wv.env * light.insideSlope * light.insideWave, light.cap);
            if (slopeAlpha > 0.003) {
              ctx.beginPath();
              ctx.arc(wv.cx, wv.cy, rGlass, 0, Math.PI * 2);
              ctx.strokeStyle = dark
                ? `rgba(255,255,255,${slopeAlpha.toFixed(3)})`
                : `rgba(15,23,42,${slopeAlpha.toFixed(3)})`;
              ctx.lineWidth = 10;
              ctx.stroke();
            }
          }

          // Sharp travelling ring inside (`light.insideRing` = 1 on bars and Clear, 0 on Satin/Frosted/Smoked/Fluted)
          if (light.insideRing > 0.001 && wv.r >= dEdge - 14) {
            const ringAlpha = softCap((dark ? 0.22 : 0.16) * wv.env * light.insideRing, light.cap) * 1.15;
            if (ringAlpha > 0.003) {
              if (light.insideSplit > 0.0005) {
                const warmShift = dark ? mixHex(wv.hex, '#ff9068', 0.35) : mixHex(wv.hex, '#6e2214', 0.35);
                const coolShift = dark ? mixHex(wv.hex, '#68d4ff', 0.38) : mixHex(wv.hex, '#0e4c70', 0.35);
                ctx.beginPath();
                ctx.arc(wv.cx, wv.cy, rGlass * (1 - light.insideSplit), 0, Math.PI * 2);
                ctx.strokeStyle = rgbaOf(warmShift, ringAlpha * 0.85);
                ctx.lineWidth = 3.0;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(wv.cx, wv.cy, rGlass, 0, Math.PI * 2);
                ctx.strokeStyle = rgbaOf(dark ? mixHex(baseCol, '#ffffff', 0.35) : baseCol, ringAlpha);
                ctx.lineWidth = 2.4;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(wv.cx, wv.cy, rGlass * (1 + light.insideSplit), 0, Math.PI * 2);
                ctx.strokeStyle = rgbaOf(coolShift, ringAlpha * 0.85);
                ctx.lineWidth = 3.0;
                ctx.stroke();
              } else {
                ctx.beginPath();
                ctx.arc(wv.cx, wv.cy, rGlass, 0, Math.PI * 2);
                ctx.strokeStyle = rgbaOf(dark ? mixHex(baseCol, '#ffffff', 0.30) : baseCol, ringAlpha);
                ctx.lineWidth = 2.6;
                ctx.stroke();
              }
            }
          }

          // Diffused pure-colour inside glow (`light.insideGlowSpread`, `insideGlowSpeed`, `insideGlowGain`, capped by `light.cap`)
          const edgeProx = insidePanel ? 0.65 + 0.35 * Math.exp(-Math.pow((wv.r - dEdge) / 90, 2)) : Math.exp(-Math.pow((wv.r - dEdge) / 68, 2));
          if (edgeProx > 0.08 && !wv.hand) {
            const spread = Math.min(Math.max(rect.w, rect.h) * 0.9, light.insideGlowSpread + wv.age * light.insideGlowSpeed);
            const rawGlow = (dark ? 0.14 : 0.10) * wv.env * edgeProx * (light.insideGlowGain / 2.2) * capScale;
            const glowA = softCap(rawGlow, light.cap) * (dark ? 1.35 : 1.05);
            if (glowA > 0.004) {
              drawRadialGlow(
                ctx,
                nx,
                ny,
                spread,
                rgbaOf(baseCol, glowA),
                rgbaOf(baseCol, glowA * 0.42),
                'rgba(0,0,0,0)',
              );
            }
          }

          // Binocular mirror ghost (`light.insideGhost` = 1 on bars and Clear, 0 on Satin/Frosted/Smoked/Fluted)
          if (light.insideGhost > 0.5 && wv.env > 0.48) {
            const gx = width * 0.5 + (width * 0.5 - wv.cx) * 0.8;
            const gy = height * 0.5 + (height * 0.5 - wv.cy) * 0.8;
            if (gx >= rect.x - 40 && gx <= rect.x + rect.w + 40 && gy >= rect.y - 40 && gy <= rect.y + rect.h + 40) {
              const ghostA = softCap(0.08 * wv.env * light.insideGhost, light.cap);
              if (ghostA > 0.003) {
                ctx.beginPath();
                ctx.arc(gx, gy, Math.max(8, wv.age * 0.22), 0, Math.PI * 2);
                ctx.strokeStyle = rgbaOf(dark ? mixHex(baseCol, '#ffffff', 0.25) : baseCol, ghostA);
                ctx.lineWidth = 4.5;
                ctx.stroke();
              }
            }
          }
        }
        ctx.restore();
      }

      // 2f. Edge-lit glass rim caustics (`light.rimGain`, `light.rimCap`, `light.rimSplit`, fluted `light.ribWidth`)
      if (light.rimGain > 1e-4 && typeof ctx.clip === 'function' && rect.w > 8 && rect.h > 8) {
        ctx.save();
        ctx.beginPath();
        traceRounded(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius);
        traceRounded(ctx, rect.x + 3.5, rect.y + 3.5, rect.w - 7, rect.h - 7, Math.max(0, rect.radius - 2));
        ctx.clip('evenodd');
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        const splitOff = light.rimSplit > 0.0005 ? clamp(light.rimSplit * 220, 1.5, 11) : 0;

        for (const wv of waves) {
          const hits = perimeterIntersections(wv.cx, wv.cy, wv.r, rect.x, rect.y, rect.w, rect.h);
          // Panels always greet orders on their nearest border point regardless of distance (`surface.ts` `placePanelSpark`).
          if (rect.kind === 'panel' && !wv.hand && wv.env > 0.14) {
            const [nx, ny] = nearestBorderPoint(wv.cx, wv.cy, rect.x, rect.y, rect.w, rect.h);
            if (!hits.some(([hx, hy]) => Math.hypot(hx - nx, hy - ny) < 12)) hits.push([nx, ny]);
          }
          if (hits.length === 0) continue;
          const rimCol = dark ? wv.hex : mixHex(wv.hex, '#000000', 0.34);
          const hotCol = dark ? mixHex(wv.hex, '#ffffff', 0.55) : rimCol;
          const warmCol = splitOff > 0 ? (dark ? mixHex(wv.hex, '#ff9068', 0.42) : mixHex(wv.hex, '#6e2214', 0.38)) : rimCol;
          const coolCol = splitOff > 0 ? (dark ? mixHex(wv.hex, '#68d4ff', 0.44) : mixHex(wv.hex, '#0e4c70', 0.38)) : rimCol;
          const rolled = rimRoll((dark ? 0.88 : 0.62) * wv.env * light.rimGain, light.rimCap);
          const peakA = clamp(rolled, 0, 1);
          if (peakA <= 0.004) continue;

          for (const [hx, hy] of hits) {
            if (splitOff > 0) {
              const onVertical = Math.abs(hx - rect.x) < 1.2 || Math.abs(hx - (rect.x + rect.w)) < 1.2;
              const tx = onVertical ? 0 : splitOff;
              const ty = onVertical ? splitOff : 0;
              drawRadialGlow(ctx, hx - tx, hy - ty, 44, rgbaOf(warmCol, peakA * 0.52), rgbaOf(warmCol, peakA * 0.22), 'rgba(0,0,0,0)');
              drawRadialGlow(ctx, hx + tx, hy + ty, 44, rgbaOf(coolCol, peakA * 0.52), rgbaOf(coolCol, peakA * 0.22), 'rgba(0,0,0,0)');
            }
            drawRadialGlow(
              ctx,
              hx,
              hy,
              52,
              rgbaOf(hotCol, peakA),
              rgbaOf(rimCol, peakA * 0.48),
              'rgba(0,0,0,0)',
            );
          }
        }
        if (flutePat) {
          ctx.globalCompositeOperation = 'source-over';
          if (typeof ctx.translate === 'function') {
            ctx.translate(rect.x, rect.y);
            ctx.fillStyle = flutePat;
            ctx.fillRect(0, 0, rect.w, rect.h);
          } else {
            ctx.fillStyle = flutePat;
            ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
          }
        }
        ctx.restore();
      }

      // 2g. Permanent crisp glass bevel catchlights (1px top/left lit, 1px bottom/right shaded)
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
    get lastBarLight() { return lastBarLight; },
    get lastPanelLight() { return lastPanelLight; },
    draw,
    clear,
    resetClock,
    hand,
  };
}

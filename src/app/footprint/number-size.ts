// RTB: footprint number size setting helpers: font scaling wrapper, fit thresholds and Auto grouping row coarsening (T15, B).
import { FOOTPRINT_POLICY, footprintLayout, type FootprintData } from '../panes/footprint.ts';
import { MODE_NUMBER_HALO_PX } from './ink.ts';
import { TIMEFRAMES } from '../hub.ts';
import { signalReserve, type SignalSettingsShape } from './signal-settings.ts'; // RTB: signal end piece room in number fit

export type FootprintNumberSize = 'normal' | 'medium' | 'large';
export type StoredNumberSize = 'medium' | 'large';

/** Printed number sizes in CSS px: Normal is upstream's original 10.5, Medium 12.5 and Large 14.5. */
export const NUMBER_SIZE_PX: Readonly<Record<FootprintNumberSize, number>> = Object.freeze({ normal: 10.5, medium: 12.5, large: 14.5 });
export const NUMBER_HALO_PX = 2.5;
/** Widest compact figure the formatter prints (including a sign): fit footprint number columns on it. */
export const NUMBER_TEXT_SAMPLE = '+1000.0M';
export const NUMBER_ROW_GAP_PX = 2;
export const NUMBER_ROW_RECOVER_PX = 2;
export const NUMBER_AUTO_MAX_LEVEL = 16;
/** Monospace glyph width as an em share (the same estimate the tests and the layout thresholds use). */
export const NUMBER_CHAR_EM = 0.6;
export const NUMBER_SLOT_PAD = 8;
export const FOOTPRINT_FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, monospace';
export const FOOTPRINT_NUMBER_FONT = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
const FOOTPRINT_FONT_RE = /^(600 )?10\.5px ui-monospace, SFMono-Regular, Menlo, monospace$/;

const RANK: Readonly<Record<FootprintNumberSize, number>> = Object.freeze({ normal: 0, medium: 1, large: 2 });
const DESCENDING: readonly FootprintNumberSize[] = Object.freeze(['large', 'medium', 'normal']);

export function readNumberSize(value: unknown): FootprintNumberSize {
  return value === 'medium' || value === 'large' ? value : 'normal';
}

/** The stored setting value: Medium/Large are stored, Normal is its absence (so old saves stay identical). */
export function numberSizeSetting(size: FootprintNumberSize): StoredNumberSize | undefined {
  return size === 'normal' ? undefined : size;
}

export function numberSizeFromSetting(value: unknown): FootprintNumberSize { return readNumberSize(value); }

export function numberSizePx(size: FootprintNumberSize): number { return NUMBER_SIZE_PX[size]; }

/** Halo stroke width for a size, proportional to the font size (2.5 px at Normal). */
export function numberHaloPx(size: FootprintNumberSize): number { return NUMBER_HALO_PX * numberSizePx(size) / NUMBER_SIZE_PX.normal; }

/** Minimum row height (CSS px) at which a size's printed numbers fit without touching the next row: font + halo + 2. */
export function numberMinRowPx(size: FootprintNumberSize): number { return numberSizePx(size) + numberHaloPx(size) + NUMBER_ROW_GAP_PX; }

/** Estimated width of the sample the split number alignment measures (`999.9M`) at `size`. */
export function numberTextWidth(size: FootprintNumberSize): number { return NUMBER_TEXT_SAMPLE.length * NUMBER_CHAR_EM * numberSizePx(size); }

const fitSlots = new Map<string, number>();
/** The narrowest slot whose column holds both split numbers and gaps: column width >= 2 * width + 8, less any signal end piece. */
export function numberFitSlotPx(size: FootprintNumberSize, reserve = 0): number {
  const r = Math.max(0, Number.isFinite(reserve) ? reserve : 0), key = `${size}|${r}`;
  const held = fitSlots.get(key);
  if (held !== undefined) return held;
  if (r === 0 && size === 'normal') { fitSlots.set(key, FOOTPRINT_POLICY.sellBuyEnterWidth); return FOOTPRINT_POLICY.sellBuyEnterWidth; }
  if (r === 0) {
    const need = 2 * numberTextWidth(size) + NUMBER_SLOT_PAD;
    let lo = 1, hi = 10_000;
    for (let i = 0; i < 80 && hi - lo > 1e-7; i++) {
      const mid = (lo + hi) / 2;
      if (footprintLayout(mid).colWidth >= need - 1e-12) hi = mid; else lo = mid;
    }
    fitSlots.set(key, hi);
    return hi;
  }
  // With the end piece reserved, keep at least the same column room the size's threshold had without it.
  const targetCol = size === 'normal' ? footprintLayout(FOOTPRINT_POLICY.sellBuyEnterWidth).colWidth : 2 * numberTextWidth(size) + NUMBER_SLOT_PAD;
  let lo: number = FOOTPRINT_POLICY.sellBuyEnterWidth, hi: number = Math.max(10_000, FOOTPRINT_POLICY.sellBuyEnterWidth * 4);
  while (footprintLayout(hi).colWidth - r < targetCol && hi < 1e7) hi *= 2;
  for (let i = 0; i < 80 && hi - lo > 1e-7; i++) {
    const mid = (lo + hi) / 2;
    if (footprintLayout(mid).colWidth - r >= targetCol - 1e-12) hi = mid; else lo = mid;
  }
  fitSlots.set(key, hi);
  return hi;
}

/** The slot width Auto framing aims for at a number size: Normal keeps 120 px without signals, larger sizes need their fit width. */
export function numberSlotWidth(size: FootprintNumberSize, reserve = 0): number {
  if (size === 'normal' && !(reserve > 0)) return FOOTPRINT_POLICY.sellBuyEnterWidth;
  return Math.max(FOOTPRINT_POLICY.sellBuyEnterWidth, numberFitSlotPx(size, reserve));
}

export interface NumberGeometry { rowPx: number; slotPx: number }

/** Whether a size's numbers fit both the row height and the slot width (Normal is the baseline identity). */
export function numberFits(size: FootprintNumberSize, geom: NumberGeometry, reserve = 0): boolean {
  if (size === 'normal') return true;
  if (!(geom.rowPx + 1e-9 >= numberMinRowPx(size))) return false;
  if (!(geom.slotPx + 1e-9 >= numberFitSlotPx(size, reserve))) return false;
  return true;
}

/** Largest size no larger than `chosen` that fits the geometry, Normal at worst (the truthful fallback for fixed grouping/zoom). */
export function effectiveNumberSize(chosen: FootprintNumberSize, geom?: NumberGeometry | null, reserve = 0): FootprintNumberSize {
  if (chosen === 'normal' || !geom) return chosen;
  for (const size of DESCENDING) {
    if (RANK[size] > RANK[chosen]) continue;
    if (numberFits(size, geom, reserve)) return size;
  }
  return 'normal';
}

/** Auto grouping coarsening level (extra powers of two above the automatic step) for the chosen size, with hysteresis. */
export function numberAutoRowLevel(rowPx: number, size: FootprintNumberSize, prevLevel = 0, coarsenNormal = false): number {
  if ((size === 'normal' && !coarsenNormal) || !(rowPx > 0) || !Number.isFinite(rowPx)) return 0; // RTB: in the mode even Normal rows coarsen to print figures
  const min = numberMinRowPx(size), recover = min + NUMBER_ROW_RECOVER_PX;
  let level = Math.max(0, Math.min(NUMBER_AUTO_MAX_LEVEL, Number.isFinite(prevLevel) ? Math.floor(prevLevel) : 0));
  if (rowPx * 2 ** level < min - 1e-9) {
    while (level < NUMBER_AUTO_MAX_LEVEL && rowPx * 2 ** level < min - 1e-9) level++;
  } else {
    while (level > 0 && rowPx * 2 ** (level - 1) >= recover - 1e-9) level--;
  }
  return level;
}

export interface FramedGeometry { rowPx: number; slotPx: number }

/** The row height and slot width of a footprint frame for the number size fit decisions; undefined when the frame has no valid geometry. */
export function numberFrameGeometry(data: Pick<FootprintData, 'step'>, tf: string, view: { readonly t1: number; readonly t0: number; yOf(value: number, ph: number): number }, pw: number, ph: number): FramedGeometry | undefined {
  const step = data.step, tfMs = TIMEFRAMES[tf] ?? 3_600_000;
  if (!(step > 0) || !(view.t1 > view.t0) || !(pw > 0) || !(ph > 0)) return undefined;
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph));
  const slotPx = pw * tfMs / (view.t1 - view.t0);
  if (!(rowPx > 0) || !(slotPx > 0) || !Number.isFinite(rowPx) || !Number.isFinite(slotPx)) return undefined;
  return { rowPx, slotPx };
}

/** Rewrite an assignment to one of the footprint's number fonts (10.5 px regular or 600) to the scaled size. */
export function scaledNumberFont(font: string, sizePx: number): string {
  const m = FOOTPRINT_FONT_RE.exec(font);
  return m ? `${m[1] ?? ''}${sizePx}px ${FOOTPRINT_FONT_FAMILY}` : font;
}

function scaledContext(ctx: CanvasRenderingContext2D, sizePx: number): CanvasRenderingContext2D {
  const ratio = sizePx / NUMBER_SIZE_PX.normal;
  const bound = new Map<PropertyKey, unknown>();
  return new Proxy(ctx, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value === 'function') {
        let fn = bound.get(prop);
        if (!fn) { fn = (value as (...args: unknown[]) => unknown).bind(target); bound.set(prop, fn); }
        return fn;
      }
      return value;
    },
    set(target, prop, value) {
      if (prop === 'font' && typeof value === 'string') {
        Reflect.set(target, prop, scaledNumberFont(value, sizePx), target);
        return true;
      }
      if (prop === 'lineWidth' && typeof value === 'number' && (value === NUMBER_HALO_PX || value === MODE_NUMBER_HALO_PX)) {
        Reflect.set(target, prop, value * ratio, target);
        return true;
      }
      return Reflect.set(target, prop, value, target);
    },
  });
}

const ctxCache = new WeakMap<CanvasRenderingContext2D, Map<FootprintNumberSize, CanvasRenderingContext2D>>();

/**
 * The context the footprint painter draws its numbers with: `ctx` itself (identity) when the chosen size is Normal or falls back to it,
 * otherwise a cached thin delegating wrapper per context and effective size. Normal does no allocation and no lookup.
 */
export function numberCtx(ctx: CanvasRenderingContext2D, settings: SignalSettingsShape, geom?: NumberGeometry | null): CanvasRenderingContext2D {
  const chosen = readNumberSize(settings?.numberSize);
  if (chosen === 'normal' || !geom) return ctx;
  const size = effectiveNumberSize(chosen, geom, signalReserve(settings));
  if (size === 'normal') return ctx;
  let perCtx = ctxCache.get(ctx);
  if (!perCtx) ctxCache.set(ctx, perCtx = new Map());
  const held = perCtx.get(size);
  if (held) return held;
  const wrapped = scaledContext(ctx, numberSizePx(size));
  perCtx.set(size, wrapped);
  return wrapped;
}

/** Lazy variant for the paint seam: Normal returns `ctx` immediately and never runs the geometry factory. */
export function numberCtxFor(ctx: CanvasRenderingContext2D, settings: SignalSettingsShape, geometry: () => NumberGeometry | undefined): CanvasRenderingContext2D {
  if (readNumberSize(settings?.numberSize) === 'normal') return ctx;
  return numberCtx(ctx, settings, geometry());
}


// ---- Native-context scaling for the real page ---------------------------------------------------------------
// On a real CanvasRenderingContext2D, wrapping the context in a Proxy makes every canvas property read, write and
// method call in the footprint painter pass a JS trap (a few percent of main-thread time in the mode). Instead the
// context's own accessors intercept only the state the painter writes repeatedly: font and lineWidth are scaled, and
// font, fillStyle, strokeStyle and lineWidth skip a repeated identical write (native CSS font/colour setters parse
// their string each time). An own measureText caches exact native measurements while a scaled paint is active. save
// and restore keep those caches true; everything else reaches the browser directly. Normal settings never install
// or use any of this, and the own accessors are removed in finally after every paint, so they never stay on the
// map's context after leaving the mode, switching the footprint off or an exception.

type PropGet = (this: CanvasRenderingContext2D) => unknown;
type PropSet = (this: CanvasRenderingContext2D, value: unknown) => void;
type Method = (this: CanvasRenderingContext2D, ...args: never[]) => unknown;

interface NativeScale {
  installed: boolean;
  props: Record<string, PropertyDescriptor> | null;
  sizePx: number;
  fonts: Map<string, string>;
  widths: Map<string, Map<string, TextMetrics>>;
  nativeMeasure: (this: CanvasRenderingContext2D, text: string) => TextMetrics;
  fontGet: (this: CanvasRenderingContext2D) => string;
  fontSet: (this: CanvasRenderingContext2D, value: string) => void;
  lwGet: (this: CanvasRenderingContext2D) => number;
  lwSet: (this: CanvasRenderingContext2D, value: number) => void;
  fill: { get: PropGet; set: PropSet } | null;
  stroke: { get: PropGet; set: PropSet } | null;
  nativeSave: Method | null;
  nativeRestore: Method | null;
  lastFont: string;
  lastLw: number;
  lastFill: unknown;
  lastStroke: unknown;
  stack: { font: string; lw: number; fill: unknown; stroke: unknown }[];
}

const nativeScales = new WeakMap<CanvasRenderingContext2D, NativeScale>();

function protoAccessor(ctx: CanvasRenderingContext2D, prop: string): { get?: PropGet; set?: PropSet; value?: unknown; data?: boolean } | null {
  let cur: object | null = ctx;
  while (cur && cur !== Object.prototype) {
    const desc = Object.getOwnPropertyDescriptor(cur, prop);
    if (desc) {
      if ('value' in desc) return { value: desc.value, data: true };
      return { get: desc.get as PropGet | undefined, set: desc.set as PropSet | undefined };
    }
    cur = Object.getPrototypeOf(cur) as object | null;
  }
  return null;
}

function resetNativeCache(scale: NativeScale, ctx: CanvasRenderingContext2D): void {
  scale.lastFont = scale.fontGet.call(ctx);
  scale.lastLw = scale.lwGet.call(ctx);
  scale.lastFill = scale.fill ? scale.fill.get.call(ctx) : undefined;
  scale.lastStroke = scale.stroke ? scale.stroke.get.call(ctx) : undefined;
  scale.stack.length = 0;
}

function buildNativeProps(ctx: CanvasRenderingContext2D, scale: NativeScale): Record<string, PropertyDescriptor> {
  const props: Record<string, PropertyDescriptor> = {
    font: {
      configurable: true, enumerable: true, get: () => scale.fontGet.call(ctx),
      set: (value: string) => {
        if (!scale.sizePx || typeof value !== 'string') { scale.fontSet.call(ctx, value); return; }
        let scaled = scale.fonts.get(value);
        if (scaled === undefined) {
          scaled = scaledNumberFont(value, scale.sizePx);
          if (scale.fonts.size >= 64) scale.fonts.clear();
          scale.fonts.set(value, scaled);
        }
        if (scaled === scale.lastFont) return;
        scale.fontSet.call(ctx, scaled);
        scale.lastFont = scaled;
      },
    },
    lineWidth: {
      configurable: true, enumerable: true, get: () => scale.lwGet.call(ctx),
      set: (value: number) => {
        let next = value;
        if (scale.sizePx && typeof value === 'number' && (value === NUMBER_HALO_PX || value === MODE_NUMBER_HALO_PX)) next = value * scale.sizePx / NUMBER_SIZE_PX.normal;
        if (scale.sizePx && next === scale.lastLw) return;
        scale.lwSet.call(ctx, next);
        if (scale.sizePx) scale.lastLw = next;
      },
    },
    measureText: {
      configurable: true, enumerable: true, writable: true,
      value: (text: string): TextMetrics => {
        if (!scale.sizePx) return scale.nativeMeasure.call(ctx, text);
        const fontKey = scale.lastFont;
        let byFont = scale.widths.get(fontKey);
        if (!byFont) {
          if (scale.widths.size >= 32) scale.widths.clear();
          byFont = new Map();
          scale.widths.set(fontKey, byFont);
        }
        let metrics = byFont.get(text);
        if (metrics === undefined) {
          if (byFont.size >= 2048) byFont.clear();
          metrics = scale.nativeMeasure.call(ctx, text);
          byFont.set(text, metrics);
        }
        return metrics;
      },
    },
  };
  if (scale.fill) {
    const fill = scale.fill;
    props.fillStyle = {
      configurable: true, enumerable: true, get: () => fill.get.call(ctx),
      set: (value: unknown) => {
        if (scale.sizePx && value === scale.lastFill) return;
        fill.set.call(ctx, value);
        if (scale.sizePx) scale.lastFill = value;
      },
    };
  }
  if (scale.stroke) {
    const stroke = scale.stroke;
    props.strokeStyle = {
      configurable: true, enumerable: true, get: () => stroke.get.call(ctx),
      set: (value: unknown) => {
        if (scale.sizePx && value === scale.lastStroke) return;
        stroke.set.call(ctx, value);
        if (scale.sizePx) scale.lastStroke = value;
      },
    };
  }
  if (scale.nativeSave && scale.nativeRestore) {
    const nativeSave = scale.nativeSave, nativeRestore = scale.nativeRestore;
    props.save = {
      configurable: true, enumerable: true, writable: true,
      value: function (): void {
        if (scale.sizePx) scale.stack.push({ font: scale.lastFont, lw: scale.lastLw, fill: scale.lastFill, stroke: scale.lastStroke });
        nativeSave.call(ctx);
      },
    };
    props.restore = {
      configurable: true, enumerable: true, writable: true,
      value: function (): void {
        nativeRestore.call(ctx);
        if (!scale.sizePx) return;
        const held = scale.stack.pop();
        if (held) { scale.lastFont = held.font; scale.lastLw = held.lw; scale.lastFill = held.fill; scale.lastStroke = held.stroke; }
        else resetNativeCache(scale, ctx);
      },
    };
  }
  return props;
}

function installNativeScale(ctx: CanvasRenderingContext2D): NativeScale | null {
  let scale = nativeScales.get(ctx);
  if (!scale) {
    const font = protoAccessor(ctx, 'font'), lw = protoAccessor(ctx, 'lineWidth'), measure = protoAccessor(ctx, 'measureText');
    if (font?.data || lw?.data || !font?.get || !font?.set || !lw?.get || !lw?.set || measure?.data !== true || typeof measure.value !== 'function') return null;
    const own = (name: string): { get: PropGet; set: PropSet } | null => {
      const d = protoAccessor(ctx, name);
      return d && !d.data && d.get && d.set ? { get: d.get, set: d.set } : null;
    };
    const save = protoAccessor(ctx, 'save'), restore = protoAccessor(ctx, 'restore');
    scale = {
      installed: false, props: null, sizePx: 0, fonts: new Map(), widths: new Map(),
      nativeMeasure: measure.value as (this: CanvasRenderingContext2D, text: string) => TextMetrics,
      fontGet: font.get as (this: CanvasRenderingContext2D) => string,
      fontSet: font.set as (this: CanvasRenderingContext2D, value: string) => void,
      lwGet: lw.get as (this: CanvasRenderingContext2D) => number,
      lwSet: lw.set as (this: CanvasRenderingContext2D, value: number) => void,
      fill: own('fillStyle'), stroke: own('strokeStyle'),
      nativeSave: save?.data === true && typeof save.value === 'function' ? save.value as Method : null,
      nativeRestore: restore?.data === true && typeof restore.value === 'function' ? restore.value as Method : null,
      lastFont: '', lastLw: 0, lastFill: undefined, lastStroke: undefined, stack: [],
    };
    nativeScales.set(ctx, scale);
  }
  if (scale.installed) return scale;
  if (!scale.props) scale.props = buildNativeProps(ctx, scale);
  try { Object.defineProperties(ctx, scale.props); } catch { return null; }
  scale.installed = true;
  return scale;
}

/** Remove the own accessors so an inactive context is native again (no per-write JS wrapper outside a paint scope). */
function uninstallNativeScale(ctx: CanvasRenderingContext2D, scale: NativeScale): void {
  if (!scale.installed) return;
  for (const name of Object.keys(scale.props ?? {})) {
    try { delete (ctx as unknown as Record<string, unknown>)[name]; } catch { /* not configurable: leaves a pass-through */ }
  }
  scale.installed = false;
  scale.sizePx = 0;
  scale.stack.length = 0;
}

/**
 * Run `paint` with the footprint's chosen number size applied to the real context without wrapping every canvas call.
 * Normal (or a fallback to Normal) is the plain call with no geometry work. A larger effective size reaches the canvas
 * through a few own accessors rather than a JavaScript Proxy on every property and method; exact measured widths are
 * cached while the paint is active. The own accessors are removed in `finally`, so they never stay on the map's
 * context after leaving the mode, switching the footprint off, or an exception. A CanvasRenderingContext2D.reset()
 * called inside the painter is not supported by these caches (the footprint painters do not call it). Targets without
 * native prototype accessors (test doubles) fall back to the existing Proxy wrapper.
 */
export function withFootprintNumberSize<T>(
  ctx: CanvasRenderingContext2D,
  settings: SignalSettingsShape,
  geometry: () => NumberGeometry | undefined,
  paint: (ctx: CanvasRenderingContext2D) => T,
): T {
  const chosen = readNumberSize(settings?.numberSize);
  const suspended = (): void => { const held = nativeScales.get(ctx); if (held?.installed) uninstallNativeScale(ctx, held); };
  if (chosen === 'normal') { suspended(); return paint(ctx); }
  const geom = geometry();
  const size = effectiveNumberSize(chosen, geom, signalReserve(settings));
  if (size === 'normal') { suspended(); return paint(ctx); }
  const scale = installNativeScale(ctx);
  if (!scale) return paint(numberCtx(ctx, settings, geom));
  const previous = scale.sizePx, nextPx = numberSizePx(size);
  // Fonts and measured widths are keyed by the effective font string, so caches stay valid across frames;
  // the accessors exist only for the duration of the paint scope.
  if (previous !== nextPx) { scale.sizePx = nextPx; scale.fonts.clear(); }
  resetNativeCache(scale, ctx);
  try { return paint(ctx); }
  finally {
    scale.stack.length = 0;
    if (scale.sizePx !== previous) { scale.sizePx = previous; scale.fonts.clear(); }
    uninstallNativeScale(ctx, scale);
  }
}

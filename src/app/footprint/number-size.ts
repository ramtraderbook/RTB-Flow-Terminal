// RTB: footprint number size setting helpers: font scaling wrapper, fit thresholds and Auto grouping row coarsening (T15, B).
import { FOOTPRINT_POLICY, footprintLayout, type FootprintData } from '../panes/footprint.ts';
import { MODE_NUMBER_HALO_PX } from './ink.ts';
import { TIMEFRAMES } from '../hub.ts';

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

const fitSlots = new Map<FootprintNumberSize, number>();
/** The narrowest slot whose column holds both split numbers and gaps: column width >= 2 * width + 8. */
export function numberFitSlotPx(size: FootprintNumberSize): number {
  const held = fitSlots.get(size);
  if (held !== undefined) return held;
  if (size === 'normal') { fitSlots.set(size, FOOTPRINT_POLICY.sellBuyEnterWidth); return FOOTPRINT_POLICY.sellBuyEnterWidth; }
  const need = 2 * numberTextWidth(size) + NUMBER_SLOT_PAD;
  let lo = 1, hi = 10_000;
  for (let i = 0; i < 80 && hi - lo > 1e-7; i++) {
    const mid = (lo + hi) / 2;
    if (footprintLayout(mid).colWidth >= need - 1e-12) hi = mid; else lo = mid;
  }
  fitSlots.set(size, hi);
  return hi;
}

/** The slot width Auto framing aims for at a number size: Normal keeps upstream's 120 px, larger sizes need their fit width. */
export function numberSlotWidth(size: FootprintNumberSize): number {
  if (size === 'normal') return FOOTPRINT_POLICY.sellBuyEnterWidth;
  return Math.max(FOOTPRINT_POLICY.sellBuyEnterWidth, numberFitSlotPx(size));
}

export interface NumberGeometry { rowPx: number; slotPx: number }

/** Whether a size's numbers fit both the row height and the slot width (Normal is the baseline identity). */
export function numberFits(size: FootprintNumberSize, geom: NumberGeometry): boolean {
  if (size === 'normal') return true;
  if (!(geom.rowPx + 1e-9 >= numberMinRowPx(size))) return false;
  if (!(geom.slotPx + 1e-9 >= numberFitSlotPx(size))) return false;
  return true;
}

/** Largest size no larger than `chosen` that fits the geometry, Normal at worst (the truthful fallback for fixed grouping/zoom). */
export function effectiveNumberSize(chosen: FootprintNumberSize, geom?: NumberGeometry | null): FootprintNumberSize {
  if (chosen === 'normal' || !geom) return chosen;
  for (const size of DESCENDING) {
    if (RANK[size] > RANK[chosen]) continue;
    if (numberFits(size, geom)) return size;
  }
  return 'normal';
}

/** Auto grouping coarsening level (extra powers of two above the automatic step) for the chosen size, with hysteresis. */
export function numberAutoRowLevel(rowPx: number, size: FootprintNumberSize, prevLevel = 0): number {
  if (size === 'normal' || !(rowPx > 0) || !Number.isFinite(rowPx)) return 0;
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
export function numberCtx(ctx: CanvasRenderingContext2D, settings: { readonly numberSize?: unknown }, geom?: NumberGeometry | null): CanvasRenderingContext2D {
  const chosen = readNumberSize(settings.numberSize);
  if (chosen === 'normal' || !geom) return ctx;
  const size = effectiveNumberSize(chosen, geom);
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
export function numberCtxFor(ctx: CanvasRenderingContext2D, settings: { readonly numberSize?: unknown }, geometry: () => NumberGeometry | undefined): CanvasRenderingContext2D {
  if (readNumberSize(settings.numberSize) === 'normal') return ctx;
  return numberCtx(ctx, settings, geometry());
}

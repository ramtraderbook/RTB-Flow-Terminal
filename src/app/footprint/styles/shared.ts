// RTB: shared geometry, number and fill helpers for our footprint styles (S6).
import { TIMEFRAMES } from '../../hub.ts';
import type { FootprintData, FootprintLook, LodFrame, RowMarks, Bar } from '../../panes/footprint.ts';
import type { Row } from '../types.ts';
import { barCoins, footprintLayout, rowText } from '../../panes/footprint.ts';
import { footprintModeHeat } from '../../../rtb/mode/footprint-mode-lod.ts';
import type { Palette } from '../../theme.ts';
import type { View } from '../../view.ts';
import { inCoins } from '../../units.ts';
import type { FootprintSettings } from '../settings.ts';
import { barAlpha, footprintText, MODE_NUMBER_BACKING_ALPHA, MODE_NUMBER_HALO_PX, numberContour } from '../ink.ts';
import { signalRowLayout } from '../signal-geometry.ts'; // RTB: signal end piece reserve
import { paintSignalMarks } from '../signal-draw.ts'; // RTB: footprint signals end piece

/** The same signature as upstream `paintFootprint`, so the heat-pane seam is one call whichever style is chosen. */
export type FootprintPainter = (
  ctx: CanvasRenderingContext2D,
  data: FootprintData,
  lod: LodFrame,
  tf: string,
  view: View,
  pw: number,
  ph: number,
  p: Palette,
  marks?: RowMarks,
  look?: FootprintLook,
) => void;

/** The footprint row font; upstream uses the same literal (not exported). */
export const STYLE_FONT = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
export const STYLE_NUMBER_HALO_PX = 2.5;
/** Below this barAlpha nothing of the footprint is drawn (upstream gate). */
export const STYLE_FADE_MIN = 0.005;
/** Numbers show while the LOD number tween is above this (upstream ends at 0.01). */
export const STYLE_TEXT_MIN = 0.01;
/** Horizontal breathing room between a bar/centre line and a printed number in the column. */
export const STYLE_NUMBER_GAP = 2.5;
/** Inner padding that keeps every number clear of neighbouring columns and the column edge. */
export const STYLE_COLUMN_PAD = 1;

export interface StyleFrame {
  tfMs: number;
  step: number;
  slot: number;
  rowPx: number;
  layout: { body: number; candleCenter: number; colLeft: number; colWidth: number };
  until: number;
  mode: FootprintSettings['text'];
  widths: FootprintSettings['widths'];
  intensity: FootprintSettings['bars'];
  numbers: FootprintSettings['numbers'];
  coins: boolean;
  /** `sellBuyAlpha` is high enough and text mode is not `none`. */
  prints: boolean;
  textAlpha: number;
}

/** Geometry shared by every style: exactly upstream's slot, row height, 1 px gap, grouping and replay cut. */
export function styleFrame(data: FootprintData, lod: LodFrame, tf: string, view: View, pw: number, ph: number, look?: FootprintLook): StyleFrame | null {
  const step = data.step;
  if (!(step > 0) || lod.barAlpha <= STYLE_FADE_MIN || !(pw > 0) || !(view.t1 > view.t0)) return null;
  const tfMs = TIMEFRAMES[tf] ?? 3_600_000, slot = pw * tfMs / (view.t1 - view.t0);
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph));
  const settings = look?.settings;
  const layout = signalRowLayout(footprintLayout(slot), settings); // RTB: signal end piece reserve
  const mode = settings?.text ?? 'split';
  return {
    tfMs, step, slot, rowPx, layout,
    until: look?.until ?? Infinity,
    mode,
    widths: settings?.widths ?? 'sqrt',
    intensity: settings?.bars ?? 'medium',
    numbers: settings?.numbers ?? 'sides',
    coins: inCoins(),
    prints: lod.sellBuyAlpha > STYLE_TEXT_MIN && mode !== 'none',
    textAlpha: lod.sellBuyAlpha,
  };
}

/** Whether a bar belongs to the view's catalogue of rows (busiest reference includes the replay cut, as upstream). */
export const countedBar = (bar: Bar, view: View, f: StyleFrame): boolean =>
  bar.t + f.tfMs >= view.t0 && bar.t <= view.t1 && bar.t + f.tfMs <= f.until;

/** Whether a bar is drawn in this frame (upstream's skip order: past the replay cut first). */
export const drawnBar = (bar: Bar, view: View, f: StyleFrame): boolean =>
  bar.t + f.tfMs <= f.until && bar.t + f.tfMs >= view.t0 && bar.t <= view.t1;

/** The row's figures in the page's units (dollars or coins), while its geometry always reads the dollars. */
export const printedRows = (bar: Bar, f: StyleFrame): readonly Row[] => f.coins ? barCoins(bar, f.step).rows : bar.rows;

/** The candle's left column edge and row top/height, matching upstream `paintFootprint`. */
export const columnLeft = (bar: Bar, view: View, pw: number, f: StyleFrame): number => view.xOf(bar.t, pw) + f.layout.colLeft;
export const rowTop = (low: number, view: View, ph: number, f: StyleFrame): number => view.yOf(low + f.step, ph);
export const paintedHeight = (f: StyleFrame): number => Math.max(1, f.rowPx - 1);

/** The row of the candle with the most total volume (first on a tie, as the legacy POC and marks). */
export function pocLow(bar: Bar): number | null {
  let best = 0, low: number | null = null;
  for (const [rLow, buy, sell] of bar.rows) {
    const total = buy + sell;
    if (total > best) { best = total; low = rLow; }
  }
  return low;
}

/** Signed size, exactly upstream's `signed`: ASCII sign and `rowText(|v|)`. */
export const signedText = (value: number): string =>
  (value < 0 ? '-' : value > 0 ? '+' : '') + rowText(Math.abs(value));

/** The side's candle colour, or the theme's muted tone where balanced. */
export const sideColor = (side: 'buy' | 'sell' | null, p: Palette): string =>
  side === 'buy' ? p.candleUp : side === 'sell' ? p.candleDown : p.muted;

/** Row opacity from the person's Bar intensity setting, multiplied by the frame's barAlpha fade. */
export const rowOpacity = (imbalanced: boolean, p: Palette, f: StyleFrame, barAlphaValue: number): number =>
  barAlpha(imbalanced, p.dark, f.intensity) * barAlphaValue;

export interface PendingFill { x: number; y: number; w: number; h: number; color: string; alpha: number }

/** Fills batched per colour: one fillStyle assignment per colour group, one fillRect per rect; no blur or shadow. */
export function fillRects(ctx: CanvasRenderingContext2D, fills: readonly PendingFill[]): void {
  if (!fills.length) return;
  const groups = new Map<string, PendingFill[]>();
  for (const fill of fills) {
    if (!(fill.w > 0) || !(fill.h > 0) || !(fill.alpha > 0)) continue;
    let list = groups.get(fill.color);
    if (!list) groups.set(fill.color, list = []);
    list.push(fill);
  }
  for (const [color, list] of groups) {
    ctx.fillStyle = color;
    let alpha = Number.NaN;
    for (const fill of list) {
      if (fill.alpha !== alpha) { ctx.globalAlpha = fill.alpha; alpha = fill.alpha; }
      ctx.fillRect(fill.x, fill.y, fill.w, fill.h);
    }
  }
}

export interface NumberJob { text: string; x: number; y: number; align: 'left' | 'right' | 'center'; ink: string }

/**
 * Write a frame's numbers with the background-tone contour behind each (the shared contour approach of `footprint/ink.ts`):
 * common stroke/font state once, then per number align, contour, ink. Batches the property writes as fills are batched per colour.
 */
export function writeNumbers(ctx: CanvasRenderingContext2D, jobs: readonly NumberJob[], contour: string, alpha: number): void {
  if (!jobs.length) return;
  ctx.globalAlpha = alpha;
  ctx.font = STYLE_FONT;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = footprintModeHeat() !== null ? MODE_NUMBER_HALO_PX : STYLE_NUMBER_HALO_PX;
  ctx.strokeStyle = contour;
  let align = '', ink = '';
  for (const job of jobs) {
    if (job.align !== align) { ctx.textAlign = job.align; align = job.align; }
    ctx.strokeText(job.text, job.x, job.y);
    if (job.ink !== ink) { ctx.fillStyle = job.ink; ink = job.ink; }
    ctx.fillText(job.text, job.x, job.y);
  }
}

/** Soft panel backing behind printed numbers while the mode is active, only where each label sits. */
export function drawNumberBackings(
  ctx: CanvasRenderingContext2D,
  texts: readonly { text: string; x: number; y: number; align: 'left' | 'right' | 'center' }[],
  panel: string,
  height: number,
  alpha = 1,
): void {
  if (footprintModeHeat() === null || !texts.length || !(alpha > 0.01)) return;
  ctx.save();
  ctx.globalAlpha = MODE_NUMBER_BACKING_ALPHA * alpha;
  ctx.fillStyle = panel;
  for (const t of texts) {
    const w = ctx.measureText(t.text).width;
    const x0 = t.align === 'right' ? t.x - w : t.align === 'center' ? t.x - w / 2 : t.x;
    if (w > 0) ctx.fillRect(x0 - 4, t.y - height / 2, w + 8, height);
  }
  ctx.restore();
}

/** Neutral number ink (volume profile and cells), high enough contrast over fills with the contour. */
export const neutralInk = (p: Palette): string => footprintText(p);
/** Contour behind every number: the palette's background tone. */
export const numberOutline = (p: Palette): string => numberContour(p);

export function paintStyleSignals(
  ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tf: string, view: View, pw: number, ph: number,
  p: Palette, f: StyleFrame, look: FootprintLook | undefined,
): void {
  if (!look?.signals || !look.settings) return;
  paintSignalMarks(ctx, data, lod, tf, view, pw, ph, p, f.layout, look.settings, look.signals, f.until);
}

export { rowText };


// RTB: paint per-candle point of control and value area marks in the left gutter beside the candle (neutral profile colour, or the chosen one).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, LodFrame } from '../panes/footprint.ts';
import { footprintLayout } from '../panes/footprint.ts';
import { BAR_MOST_PX, candleBody, candleLeft, candleShape, wickMost } from '../candle-shape.ts';
import type { ChartType } from '../chart-type.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox } from './value.ts';
import { levelColorOf } from './candle-colour.ts';
import { signalRowLayout } from './signal-geometry.ts'; // RTB: signal end piece reserves room in the row column

const HALOS = new WeakMap<Palette, string>();
/** Line opacities actually drawn (times the presence fade, MARK_FADE): POC block full, bracket slightly quieter, row line a secondary 0.66 (the block is the first channel); all over the halo so 3:1 against the map. */
export const POC_ALPHA = 1, BRACKET_ALPHA = 0.95, LINE_ALPHA = 0.66;
/** Marks follow the footprint's presence, not its strength: full opacity once barAlpha >= 0.25, fading only over the first quarter of the fade-in. */
export const MARK_FADE = 0.25;
/** Target POC block width in wick widths: 6 marks (about 6 CSS px at DPR 1-3), including the spine column; shrunk to the free gutter. */
export const POC_WIDTH_MARKS = 6;
const HDPR = 3;

/** The outline/block halo tone, in the palette's panel colour, computed once per palette (no blur/shadow). */
export function candleHalo(p: Palette): string {
  let halo = HALOS.get(p);
  if (halo === undefined) { halo = p.panel; HALOS.set(p, halo); }
  return halo;
}

/** Dash rule in device pixels scaled by ratio: dash = 3 mark widths, gap = 2 mark widths (clearly dashed at DPR 3 on a 46 px slot). Shared with the underlay line. */
export const dashFor = (widthDev: number, ratio: number, approx: boolean): number[] => approx ? [3 * widthDev / ratio, 2 * widthDev / ratio] : [];

/** Marks follow the footprint's presence: full opacity once barAlpha >= MARK_FADE, fading only over the first quarter of the fade-in. */
export const markPresence = (lod: LodFrame): number => Math.min(1, Math.max(0, lod.barAlpha / MARK_FADE));

/** The shared footprint frame geometry for the per-candle marks and the underlay row line. */
export interface CandleFrame { step: number; slot: number; rowPx: number; layout: ReturnType<typeof footprintLayout> }
export function candleFrame(data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number, settings?: FootprintSettings): CandleFrame | null {
  if (!(data.step > 0) || lod.barAlpha <= 0.005 || !(pw > 0) || !(view.t1 > view.t0)) return null;
  const step = data.step, slot = pw * tfMs / (view.t1 - view.t0), rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph));
  return { step, slot, rowPx, layout: signalRowLayout(footprintLayout(slot), settings) };
}

/** One footprint price row as upstream paints it: top `yOf(low + step)` and height `max(1, rowPx - 1)`, leaving the 1 CSS px gap. */
export function paintedRow(view: View, ph: number, low: number, step: number, rowPx: number): { yTop: number; h: number } {
  return { yTop: view.yOf(low + step, ph), h: Math.max(1, rowPx - 1) };
}

interface GutterPlace { k: number; prevSafe: number; freeLeft: number }
/**
 * The spine/block column in the gutter left of the body, on whole device pixels: mark-width gap preferred left of the body, shrunk
 * first (never under 1 device px) when room is short; always left, omitted only when no room remains. Shared by bracket and block so
 * they can never disagree.
 */
function gutterPlace(x: number, bodyLeftDev: number, originCss: number, ratio: number, slot: number, mark: number): GutterPlace | null {
  const prevRightDev = (originCss + x - slot * 0.02) * ratio, minK = Math.ceil(prevRightDev), maxK = bodyLeftDev - mark - 1;
  let k: number | null = null;
  if (maxK >= minK) k = Math.min(Math.max(minK, bodyLeftDev - 2 * mark), maxK);
  else if (maxK >= prevRightDev - 1) k = maxK; // short by under one device pixel: keep the 1-px gap against the column antialias edge
  return k === null ? null : { k, prevSafe: minK, freeLeft: Math.max(0, k - minK) };
}

interface BracketMark { kind: 'bracket'; segs: [number, number, number, number][]; dash: number[]; alpha: number; haloAlpha: number }
interface BlockMark { kind: 'block'; xDev: number; yDev: number; wDev: number; hDev: number; haloLeftDev: number; haloRightDev: number; approx: boolean; alpha: number; haloAlpha: number }
type FrameMark = BracketMark | BlockMark;

/** Trace a list of segments as subpaths. */
function trace(ctx: CanvasRenderingContext2D, segs: readonly [number, number, number, number][]): void {
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segs) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
}

interface CandleLevelBox { x: number; y: number; w: number; h: number }

/** Builds the frame's mark geometry (bracket and block), shared by the painter and the mode's overlay keep-out boxes. */
function frameMarks(data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number, settings: FootprintSettings,
  cache: CandleValueCache, sourceNow: number, originCss: number, chartType: ChartType): { marks: FrameMark[]; ratio: number; mark: number } | null {
  if (!(settings.candlePoc || settings.candleValue)) return null;
  const frame = candleFrame(data, lod, tfMs, view, pw, ph, settings);
  if (!frame) return null;
  const values = cache.get(data, settings);
  if (!values.size) return null;
  const { step, slot, rowPx, layout } = frame, ratio = pixelRatio();
  const now = pageNow(), settleNow = replaying() ? Infinity : sourceNow;
  const narrow = Math.max(0, Math.min(1, lod.narrowing)), mark = wickMost(ratio);
  const presence = markPresence(lod);
  const marks: FrameMark[] = [];
  for (const bar of data.bars.values()) {
    if (bar.t + tfMs > (replaying() ? now : Infinity) || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const v = values.get(bar.t);
    if (!v) continue;
    const approx = valueApprox(bar, bar.t, tfMs, now, settleNow), x = view.xOf(bar.t, pw);
    // Mirror the candle's exact body placement (HeatPane.#candlePlace/CandleBatch) on whole device pixels.
    const normal = candleBody(slot), bodyPx = normal + (Math.max(1, layout.body) - normal) * narrow;
    const shape = candleShape(slot, ratio, chartType === 'bars' ? Math.min(BAR_MOST_PX, bodyPx) : bodyPx);
    const midX = view.xOf(bar.t + tfMs / 2, pw), footX = x + layout.candleCenter;
    const centre = narrow > 0 ? midX + (footX - midX) * narrow : midX;
    const bodyLeftDev = candleLeft((originCss + centre) * ratio, shape);
    const place = gutterPlace(x, bodyLeftDev, originCss, ratio, slot, mark);
    if (!place) continue;
    if (settings.candleValue && v.val !== null && v.vah !== null) {
      const top = view.yOf(v.vah, ph), bottom = view.yOf(v.val, ph), lo = Math.min(top, bottom), hi = Math.max(top, bottom);
      if (hi >= 0 && lo <= ph) {
        const bx = (place.k + mark / 2) / ratio - originCss, y0 = Math.max(0.5 / ratio, lo), y1 = Math.min(ph - 0.5 / ratio, hi);
        if (y1 > y0) {
          const segs: [number, number, number, number][] = [[bx, y0, bx, y1]], tickDev = Math.min(3 * mark, Math.max(0, place.k - place.prevSafe));
          if (tickDev > 0) {
            const dx = -tickDev / ratio;
            if (lo >= 0) { const yy = (Math.round(lo * ratio) + 0.5) / ratio; segs.push([bx, yy, bx + dx, yy]); }
            if (hi <= ph) { const yy = (Math.round(hi * ratio) + 0.5) / ratio; segs.push([bx, yy, bx + dx, yy]); }
          }
          marks.push({ kind: 'bracket', segs, dash: dashFor(mark, ratio, approx), alpha: BRACKET_ALPHA * presence, haloAlpha: presence });
        }
      }
    }
    if (settings.candlePoc) {
      const row = paintedRow(view, ph, v.pocLow, step, rowPx), rowTop = row.yTop, rowBottom = rowTop + rowPx;
      if (rowBottom >= 0 && rowTop <= ph) {
        const rowDev = Math.max(1, Math.floor(rowPx * ratio)), hDev = Math.max(1, rowDev - 2);
        const yDev = Math.round(((rowTop + rowBottom) / 2) * ratio - hDev / 2);
        // Target width 6 marks (spine's mark + up to 5 more to the left), shrunk to the free gutter less one device pixel of gap.
        const extraLeft = Math.min((POC_WIDTH_MARKS - 1) * mark, Math.max(0, place.freeLeft - 1)), xDev = place.k - extraLeft, wDev = mark + extraLeft;
        const haloLeftDev = Math.min(xDev - 1, Math.max(place.prevSafe, xDev - mark));
        const haloRightDev = Math.max(xDev + wDev + 1, Math.min(bodyLeftDev, xDev + wDev + mark));
        marks.push({ kind: 'block', xDev, yDev, wDev, hDev, haloLeftDev, haloRightDev, approx, alpha: POC_ALPHA * presence, haloAlpha: presence });
      }
    }
  }
  return { marks, ratio, mark };
}

/** RTB: boxes of the per-candle value-area brackets and POC blocks drawn this frame, in plot px (the mode's overlay text keeps clear of them). */
export function candleLevelBoxes(data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number, settings: FootprintSettings,
  cache: CandleValueCache = candleValueCache, sourceNow = pageNow(), originCss = 0, chartType: ChartType = 'candles'): CandleLevelBox[] {
  const built = frameMarks(data, lod, tfMs, view, pw, ph, settings, cache, sourceNow, originCss, chartType);
  if (!built) return [];
  const { marks, ratio, mark } = built, out: CandleLevelBox[] = [];
  for (const rec of marks) {
    if (rec.kind === 'bracket') {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [ax, ay, bx, by] of rec.segs) { x0 = Math.min(x0, ax, bx); x1 = Math.max(x1, ax, bx); y0 = Math.min(y0, ay, by); y1 = Math.max(y1, ay, by); }
      const half = mark / ratio / 2;
      if (x1 >= x0 && y1 >= y0) out.push({ x: x0 - half, y: y0 - half, w: x1 - x0 + 2 * half, h: y1 - y0 + 2 * half });
    } else {
      out.push({ x: rec.xDev / ratio - originCss, y: rec.yDev / ratio, w: rec.wDev / ratio, h: rec.hDev / ratio });
    }
  }
  return out;
}

/**
 * Per-candle marks in the left gutter beside each candle:
 * - Point of control: a BLOCK at the busiest row's height, target 6 wick widths (6 marks at DPR 1-3, about 6 CSS px) extending left from
 *   the spine column (never under the spine's own mark width, shrunk to the free gutter less 1 device px); height is the row's height less
 *   1 device px top and bottom (no 10-mark cap). Solid when exact; approximate is hollow (outline `mark`, panel interior) or, where the block
 *   is too narrow for a hollow interior, split by a centred horizontal gap of 2 mark widths. Same gutter placement as the bracket (so with
 *   the bracket on the spine passes through the block). Drawn in every text mode and units identically. The thin row LINE of the point of
 *   control is painted before the rows by `candle-underlay.ts` (`paintCandleUnderlay`), under the bars and numbers, not here.
 * - Value area: the bracket spine at VAL..VAH with end ticks in the same gutter, dashed when approximate.
 * All halos of the frame are drawn first, then all marks (bracket and block), so no candle's halo can cover another candle's mark.
 * Everything is on whole device pixels and follows the shape actually drawn for the chart type. Drawn only while footprint bars are drawn
 * and does nothing when both switches are off.
 */
export function paintCandleLevels(ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number,
  p: Palette, settings: FootprintSettings, cache: CandleValueCache = candleValueCache, sourceNow = pageNow(), originCss = 0,
  chartType: ChartType = 'candles'): void {
  const built = frameMarks(data, lod, tfMs, view, pw, ph, settings, cache, sourceNow, originCss, chartType);
  if (!built) return;
  const { marks, ratio, mark } = built, markColor = levelColorOf(settings.levelColor, p);
  ctx.save();
  // Pass 1: every halo of the frame first.
  for (const rec of marks) {
    ctx.setLineDash(rec.kind === 'bracket' ? rec.dash : []);
    ctx.globalAlpha = rec.haloAlpha;
    if (rec.kind === 'bracket') {
      ctx.strokeStyle = candleHalo(p); ctx.lineWidth = mark * HDPR / ratio; trace(ctx, rec.segs); ctx.stroke();
    } else {
      ctx.fillStyle = candleHalo(p);
      ctx.fillRect(rec.haloLeftDev / ratio - originCss, (rec.yDev - mark) / ratio, (rec.haloRightDev - rec.haloLeftDev) / ratio, (rec.hDev + 2 * mark) / ratio);
    }
  }
  // Pass 2: every mark of the frame (bracket and block).
  for (const rec of marks) {
    ctx.globalAlpha = rec.alpha;
    if (rec.kind === 'bracket') {
      ctx.setLineDash(rec.dash); ctx.strokeStyle = markColor; ctx.lineWidth = mark / ratio; trace(ctx, rec.segs); ctx.stroke();
    } else {
      ctx.setLineDash([]);
      const nx = rec.xDev / ratio - originCss, ny = rec.yDev / ratio, nw = rec.wDev / ratio, nh = rec.hDev / ratio;
      ctx.fillStyle = markColor;
      if (!rec.approx) { ctx.fillRect(nx, ny, nw, nh); continue; }
      const border = mark;
      if (rec.wDev >= 2 * border + 1 && rec.hDev >= 2 * border + 1) {
        // Hollow block: four mark border strips, panel-tone halo showing inside.
        ctx.fillRect(nx, ny, nw, border / ratio);
        ctx.fillRect(nx, (rec.yDev + rec.hDev - border) / ratio, nw, border / ratio);
        ctx.fillRect(nx, (rec.yDev + border) / ratio, border / ratio, (rec.hDev - 2 * border) / ratio);
        ctx.fillRect((rec.xDev + rec.wDev - border) / ratio - originCss, (rec.yDev + border) / ratio, border / ratio, (rec.hDev - 2 * border) / ratio);
      } else {
        // Too narrow/short to hollow: solid block split by one centred horizontal gap (2 mark widths, clamped, >=1 px each side).
        const gapDev = Math.max(2, Math.min(2 * mark, rec.hDev - 2));
        if (rec.hDev - gapDev >= 2) {
          const topH = Math.floor((rec.hDev - gapDev) / 2), bottomH = rec.hDev - gapDev - topH;
          ctx.fillRect(nx, ny, nw, topH / ratio);
          ctx.fillRect(nx, (rec.yDev + topH + gapDev) / ratio, nw, bottomH / ratio);
        } else ctx.fillRect(nx, ny, nw, nh);
      }
    }
  }
  ctx.restore();
}

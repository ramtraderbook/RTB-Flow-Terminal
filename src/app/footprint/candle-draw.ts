// RTB: paint per-candle point of control and value area on the footprint overlay (neutral profile colour, never a side's colour).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, LodFrame } from '../panes/footprint.ts';
import { barCoins, footprintLayout, rowText } from '../panes/footprint.ts';
import { candleBody, candleLeft, candleShape } from '../candle-shape.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { inCoins } from '../units.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import type { Bar } from './types.ts';
import type { BarMarks } from './marks.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox } from './value.ts';

const FONT = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace', BOLD = `600 ${FONT}`;
const signed = (value: number): string => (value < 0 ? '-' : value > 0 ? '+' : '') + rowText(Math.abs(value));
const HALOS = new WeakMap<Palette, string>();

/** The outline halo tone, in the palette's panel colour, computed once per palette (no blur/shadow). */
export function candleHalo(p: Palette): string {
  let halo = HALOS.get(p);
  if (halo === undefined) { halo = p.panel; HALOS.set(p, halo); }
  return halo;
}

/** Widest of the normal and bold faces for `text`, so glyph spans cover either printed weight. */
function wide(ctx: CanvasRenderingContext2D, text: string): number {
  ctx.font = FONT; const a = ctx.measureText(text).width;
  ctx.font = BOLD; const b = ctx.measureText(text).width;
  return Math.max(a, b);
}

/** Horizontal spans (padded 1 px) of the numbers paintFootprint prints on one row, empty when numbers are not printed. */
function textSpans(ctx: CanvasRenderingContext2D, bar: Bar, rowIndex: number, step: number, mode: FootprintSettings['text'], left: number, layout: { colLeft: number; colWidth: number }): [number, number][] {
  if (!(rowIndex >= 0) || mode === 'none') return [];
  const said = inCoins() ? barCoins(bar, step).rows : bar.rows, row = said[rowIndex];
  if (!row) return [];
  const [, buy, sell] = row;
  ctx.font = FONT; const numberWidth = ctx.measureText('999.9M').width, split = left + Math.min(numberWidth + 5.5, layout.colWidth / 2);
  if (mode === 'split') {
    const ws = wide(ctx, rowText(sell)), wb = wide(ctx, rowText(buy));
    return [[split - 2.5 - ws - 1, split - 2.5 + 1], [split + 2.5 - 1, split + 2.5 + wb + 1]];
  }
  const value = mode === 'delta' ? buy - sell : buy + sell, text = mode === 'delta' ? signed(value) : rowText(value);
  const right = Math.min(left + layout.colWidth, split + numberWidth + 5.5), cx = (left + right) / 2, w = wide(ctx, text);
  return [[cx - w / 2 - 1, cx + w / 2 + 1]];
}

/** Remove the x spans from [x1, x2], returning the remaining intervals. */
function outsideSpans(x1: number, x2: number, spans: readonly (readonly [number, number])[]): [number, number][] {
  let parts: [number, number][] = [[x1, x2]];
  for (const [a, b] of spans) {
    const next: [number, number][] = [];
    for (const [s, e] of parts) {
      if (b <= s || a >= e) { next.push([s, e]); continue; }
      if (a > s) next.push([s, Math.min(e, a)]);
      if (b < e) next.push([Math.max(s, b), e]);
    }
    parts = next;
  }
  return parts.filter(([s, e]) => e - s > 0.5);
}

/** Stroke the current path once as a thin panel-tone halo and once as the 1-device-pixel POC line (no blur/shadow). */
function strokeWithHalo(ctx: CanvasRenderingContext2D, p: Palette, ratio: number, alpha: number, dash: number[]): void {
  ctx.setLineDash(dash);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = candleHalo(p); ctx.lineWidth = 3 / ratio; ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = p.poc; ctx.lineWidth = 1 / ratio; ctx.stroke();
}

/**
 * Thin outline around each candle's busiest row (POC: its row middle is the price) and a quiet bracket in the free slot gap beside the
 * candle from VAL to VAH, dashed when approximate, in the palette's neutral profile colour over a thin panel-tone halo. The bracket
 * mirrors `HeatPane.#candlePlace`/`CandleBatch` (candleShape/candleLeft, pixelRatio, the loader's narrowing) on whole device pixels:
 * one device pixel gap left of the body, or right of it when left has no free pixel against the previous candle's column; where no free
 * pixel exists either side it is omitted rather than overdrawing the body or a column. On a row with a diagonal-imbalance flag the POC
 * outline is always inset inside the row/column (clearing the flag stroke, which sits at the row/half edges) so both outlines stay readable. The POC outline skips the printed numbers' glyph spans.
 * Drawn only while footprint bars are drawn (barAlpha), and does nothing at all when both switches are off (no value work, no canvas).
 */
export function paintCandleLevels(ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number,
  p: Palette, settings: FootprintSettings, cache: CandleValueCache = candleValueCache, sourceNow = pageNow(), originCss = 0,
  _marks?: ReadonlyMap<number, BarMarks> | null): void {
  if (!(settings.candlePoc || settings.candleValue) || !(data.step > 0) || lod.barAlpha <= 0.005 || !(pw > 0) || !(view.t1 > view.t0)) return;
  const values = cache.get(data, settings);
  if (!values.size) return;
  const step = data.step, slot = pw * tfMs / (view.t1 - view.t0), layout = footprintLayout(slot), ratio = pixelRatio();
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph)), now = pageNow(), settleNow = replaying() ? Infinity : sourceNow;
  const printNumbers = lod.sellBuyAlpha > 0.01 && settings.text !== 'none', narrow = Math.max(0, Math.min(1, lod.narrowing));
  ctx.save();
  for (const bar of data.bars.values()) {
    if (bar.t + tfMs > (replaying() ? now : Infinity) || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const v = values.get(bar.t);
    if (!v) continue;
    const approx = valueApprox(bar, bar.t, tfMs, now, settleNow), x = view.xOf(bar.t, pw), left = x + layout.colLeft;
    if (settings.candlePoc) {
      const yTop = view.yOf(v.pocLow + step, ph), h = Math.max(1, rowPx - 1);
      if (yTop + h >= 0 && yTop <= ph) {
        // Inset inside the row and column so any diagonal-imbalance outline (which sits at the row/half edges) stays readable.
        const flagW = h >= 8 ? 1.5 : 1, inset = 0.75 + flagW / 2 + 1 / ratio;
        const xLc = left + inset, xRc = left + layout.colWidth - inset, yTc = yTop + inset, yBc = yTop + h - inset;
        const xL = (Math.ceil((originCss + xLc) * ratio - 0.5) + 0.5) / ratio - originCss;
        const xR = (Math.floor((originCss + xRc) * ratio - 0.5) + 0.5) / ratio - originCss;
        const yT = (Math.ceil(yTc * ratio - 0.5) + 0.5) / ratio;
        const yB = (Math.floor(yBc * ratio - 0.5) + 0.5) / ratio;
        if (xR > xL && yB > yT) {
          const spans = printNumbers ? textSpans(ctx, bar, bar.rows.findIndex(r => r[0] === v.pocLow), step, settings.text, left, layout) : [];
          let drew = false;
          const hLine = (y: number): void => { for (const [s, e] of outsideSpans(xL, xR, spans)) { ctx.moveTo(s, y); ctx.lineTo(e, y); drew = true; } };
          const vLine = (lx: number): void => { if (!spans.some(([a, b]) => lx >= a && lx <= b)) { ctx.moveTo(lx, yT); ctx.lineTo(lx, yB); drew = true; } };
          ctx.beginPath(); hLine(yT); hLine(yB); vLine(xL); vLine(xR);
          if (drew) strokeWithHalo(ctx, p, ratio, 0.9 * lod.barAlpha, approx ? [3, 2] : []);
        }
      }
    }
    if (settings.candleValue && v.val !== null && v.vah !== null) {
      const top = view.yOf(v.vah, ph), bottom = view.yOf(v.val, ph), lo = Math.min(top, bottom), hi = Math.max(top, bottom);
      if (hi >= 0 && lo <= ph) {
        // Mirror the candle's exact body placement on whole device pixels and pick a free 1-device-pixel column beside it.
        const normal = candleBody(slot), bodyPx = normal + (Math.max(1, layout.body) - normal) * narrow;
        const shape = candleShape(slot, ratio, bodyPx);
        const midX = view.xOf(bar.t + tfMs / 2, pw), footX = x + layout.candleCenter;
        const centre = narrow > 0 ? midX + (footX - midX) * narrow : midX;
        const bodyLeftDev = candleLeft((originCss + centre) * ratio, shape), bodyRightDev = bodyLeftDev + shape.body;
        const prevRightDev = (originCss + x - slot * 0.02) * ratio, colLeftDev = (originCss + x + layout.colLeft) * ratio;
        const leftMarginMax = Math.floor(bodyLeftDev - 0.5 - 0.5 * ratio), leftPref = Math.min(bodyLeftDev - 2, leftMarginMax), leftMin = Math.ceil(prevRightDev);
        const rightMarginMin = Math.ceil(bodyRightDev + 0.5 * ratio - 0.5), rightPref = Math.max(bodyRightDev + 1, rightMarginMin), rightMax = Math.ceil(colLeftDev) - 1;
        let k: number | null = null, side: 'left' | 'right' = 'left';
        if (leftPref >= leftMin) k = leftPref;
        else if (leftMarginMax >= leftMin) k = leftMarginMax;
        else if (rightPref <= rightMax) { k = rightPref; side = 'right'; }
        else if (rightMarginMin <= rightMax) { k = rightMarginMin; side = 'right'; }
        if (k !== null) {
          const bx = (k + 0.5) / ratio - originCss, y0 = Math.max(0.5 / ratio, lo), y1 = Math.min(ph - 0.5 / ratio, hi);
          if (y1 > y0) {
            const available = side === 'left' ? k - leftMin : rightMax - k, tickPixels = Math.min(Math.max(1, Math.round(3 * ratio)), Math.max(0, available));
            ctx.beginPath(); ctx.moveTo(bx, y0); ctx.lineTo(bx, y1);
            if (tickPixels > 0) {
              const dx = (side === 'left' ? -tickPixels : tickPixels) / ratio;
              if (lo >= 0) { const yy = (Math.round(lo * ratio) + 0.5) / ratio; ctx.moveTo(bx, yy); ctx.lineTo(bx + dx, yy); }
              if (hi <= ph) { const yy = (Math.round(hi * ratio) + 0.5) / ratio; ctx.moveTo(bx, yy); ctx.lineTo(bx + dx, yy); }
            }
            strokeWithHalo(ctx, p, ratio, 0.55 * lod.barAlpha, approx ? [3, 2] : []);
          }
        }
      }
    }
  }
  ctx.restore();
}

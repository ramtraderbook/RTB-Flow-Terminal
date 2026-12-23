// RTB: paint per-candle point of control and value area on the footprint overlay (neutral profile colour, never a side's colour).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, LodFrame } from '../panes/footprint.ts';
import { barCoins, footprintLayout, rowText } from '../panes/footprint.ts';
import { inCoins } from '../units.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import type { Bar } from './types.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox } from './value.ts';

const FONT = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace', BOLD = `600 ${FONT}`;
const signed = (value: number): string => (value < 0 ? '-' : value > 0 ? '+' : '') + rowText(Math.abs(value));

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

/**
 * Thin outline around each candle's busiest row (POC: its row middle is the price) and a quiet bracket at the candle's left edge from
 * VAL to VAH, dashed when approximate, in the palette's neutral profile colour. The outline's segments skip the printed numbers' glyph
 * spans (horizontal runs stop around them, vertical sides are dropped where a span covers their x), so it never paints across numbers.
 * Drawn only while footprint bars are drawn (barAlpha), and does nothing at all when both switches are off (no value work, no canvas).
 */
export function paintCandleLevels(ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number,
  p: Palette, settings: FootprintSettings, cache: CandleValueCache = candleValueCache): void {
  if (!(settings.candlePoc || settings.candleValue) || !(data.step > 0) || lod.barAlpha <= 0.005 || !(pw > 0) || !(view.t1 > view.t0)) return;
  const values = cache.get(data, settings);
  if (!values.size) return;
  const step = data.step, slot = pw * tfMs / (view.t1 - view.t0), layout = footprintLayout(slot);
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph)), now = pageNow(), until = replaying() ? now : Infinity;
  const printNumbers = lod.sellBuyAlpha > 0.01 && settings.text !== 'none';
  ctx.save();
  for (const bar of data.bars.values()) {
    if (bar.t + tfMs > until || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const v = values.get(bar.t);
    if (!v) continue;
    const approx = valueApprox(bar, bar.t, tfMs, now), x = view.xOf(bar.t, pw), left = x + layout.colLeft;
    if (settings.candlePoc) {
      const yTop = view.yOf(v.pocLow + step, ph), h = Math.max(1, rowPx - 1);
      if (yTop + h >= 0 && yTop <= ph) {
        const xL = Math.round(left) + 0.5, xR = Math.max(xL + 1, Math.round(left + layout.colWidth) - 0.5);
        const yT = Math.round(yTop) + 0.5, yB = Math.max(yT + 1, Math.round(yTop + h) - 0.5);
        const spans = printNumbers ? textSpans(ctx, bar, bar.rows.findIndex(r => r[0] === v.pocLow), step, settings.text, left, layout) : [];
        let drew = false;
        const hLine = (y: number): void => { for (const [s, e] of outsideSpans(xL, xR, spans)) { ctx.moveTo(s, y); ctx.lineTo(e, y); drew = true; } };
        const vLine = (lx: number): void => { if (!spans.some(([a, b]) => lx >= a && lx <= b)) { ctx.moveTo(lx, yT); ctx.lineTo(lx, yB); drew = true; } };
        ctx.globalAlpha = 0.9 * lod.barAlpha; ctx.strokeStyle = p.poc; ctx.lineWidth = 1; ctx.setLineDash(approx ? [3, 2] : []);
        ctx.beginPath(); hLine(yT); hLine(yB); vLine(xL); vLine(xR);
        if (drew) ctx.stroke();
      }
    }
    if (settings.candleValue && v.val !== null && v.vah !== null) {
      const top = view.yOf(v.vah, ph), bottom = view.yOf(v.val, ph), lo = Math.min(top, bottom), hi = Math.max(top, bottom);
      if (hi >= 0 && lo <= ph) {
        const bx = Math.round(x + layout.candleCenter - layout.body / 2) + 0.5, tick = 3;
        ctx.globalAlpha = 0.55 * lod.barAlpha; ctx.strokeStyle = p.poc; ctx.lineWidth = 1; ctx.setLineDash(approx ? [3, 2] : []);
        ctx.beginPath(); ctx.moveTo(bx, Math.max(0.5, lo)); ctx.lineTo(bx, Math.min(ph - 0.5, hi));
        if (lo >= 0) { const yy = Math.round(lo) + 0.5; ctx.moveTo(bx, yy); ctx.lineTo(bx - tick, yy); }
        if (hi <= ph) { const yy = Math.round(hi) + 0.5; ctx.moveTo(bx, yy); ctx.lineTo(bx - tick, yy); }
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// RTB: paint per-candle point of control and value area on the footprint overlay (neutral profile colour, never a side's colour).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, LodFrame } from '../panes/footprint.ts';
import { barCoins, barFraction, footprintLayout, rowText } from '../panes/footprint.ts';
import { barPieces } from '../panes/ladder-pieces.ts';
import { BAR_MOST_PX, candleBody, candleLeft, candleShape, wickMost } from '../candle-shape.ts';
import type { ChartType } from '../chart-type.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { inCoins } from '../units.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import type { Bar } from './types.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox } from './value.ts';

const FONT = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace', BOLD = `600 ${FONT}`;
const signed = (value: number): string => (value < 0 ? '-' : value > 0 ? '+' : '') + rowText(Math.abs(value));
const HALOS = new WeakMap<Palette, string>();
/** Line opacities actually drawn (times lod.barAlpha): POC full, bracket slightly quieter; both over the halo so 3:1 against the map. */
export const POC_ALPHA = 1, BRACKET_ALPHA = 0.95;
const HDPR = 3;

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

/** Stroke the current path once as a panel-tone halo scaled to the mark and once as the POC mark (no blur/shadow). */
function strokeWithHalo(ctx: CanvasRenderingContext2D, p: Palette, ratio: number, widthDev: number, alpha: number, dash: number[]): void {
  ctx.setLineDash(dash);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = candleHalo(p); ctx.lineWidth = widthDev * HDPR / ratio; ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = p.poc; ctx.lineWidth = widthDev / ratio; ctx.stroke();
}
/** Dash rule in device pixels scaled by ratio: dash = 3 mark widths, gap = 2 mark widths (clearly dashed at DPR 3 on a 46 px slot). */
const dashFor = (widthDev: number, ratio: number, approx: boolean): number[] => approx ? [3 * widthDev / ratio, 2 * widthDev / ratio] : [];

/**
 * Thin outline around each candle's busiest row (POC: its row middle is the price) and a quiet bracket in the free slot gap beside the
 * candle from VAL to VAH, dashed when approximate, in the palette's neutral profile colour over a thin panel-tone halo. The bracket
 * mirrors `HeatPane.#candlePlace`/`CandleBatch` (candleShape/candleLeft, pixelRatio, the loader's narrowing) on whole device pixels:
 * marks are `wickMost(ratio)` device pixels wide with a gap of the same size left of the body (shrunk first, never under 1 device pixel)
 * when room is short; there is no right fallback: when no room remains left the bracket is omitted. Dash rule in device pixels: dash =
 * 3 mark widths, gap = 2 mark widths. The POC outline is inset inside the row/column (clearing diagonal-imbalance outlines and always
 * clipped right of the candle body when drawn after the candles) and skips the printed numbers' glyph spans.
 * Drawn only while footprint bars are drawn (barAlpha), and does nothing at all when both switches are off (no value work, no canvas).
 */
export function paintCandleLevels(ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number,
  p: Palette, settings: FootprintSettings, cache: CandleValueCache = candleValueCache, sourceNow = pageNow(), originCss = 0,
  chartType: ChartType = 'candles'): void {
  if (!(settings.candlePoc || settings.candleValue) || !(data.step > 0) || lod.barAlpha <= 0.005 || !(pw > 0) || !(view.t1 > view.t0)) return;
  const values = cache.get(data, settings);
  if (!values.size) return;
  const step = data.step, slot = pw * tfMs / (view.t1 - view.t0), layout = footprintLayout(slot), ratio = pixelRatio();
  const rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph)), now = pageNow(), settleNow = replaying() ? Infinity : sourceNow;
  const printNumbers = lod.sellBuyAlpha > 0.01 && settings.text !== 'none', narrow = Math.max(0, Math.min(1, lod.narrowing));
  const mark = wickMost(ratio);
  let busiest = 0;
  if (settings.candlePoc) for (const bar of data.bars.values()) for (const r of bar.rows) busiest = Math.max(busiest, r[1] + r[2]);
  ctx.save();
  for (const bar of data.bars.values()) {
    if (bar.t + tfMs > (replaying() ? now : Infinity) || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const v = values.get(bar.t);
    if (!v) continue;
    const approx = valueApprox(bar, bar.t, tfMs, now, settleNow), x = view.xOf(bar.t, pw), left = x + layout.colLeft;
    // Mirror the candle's exact body placement (HeatPane.#candlePlace/CandleBatch) on whole device pixels.
    const normal = candleBody(slot), bodyPx = normal + (Math.max(1, layout.body) - normal) * narrow;
    const shape = candleShape(slot, ratio, chartType === 'bars' ? Math.min(BAR_MOST_PX, bodyPx) : bodyPx), midX = view.xOf(bar.t + tfMs / 2, pw), footX = x + layout.candleCenter;
    const centre = narrow > 0 ? midX + (footX - midX) * narrow : midX;
    const bodyLeftDev = candleLeft((originCss + centre) * ratio, shape), bodyRightDev = bodyLeftDev + shape.body;
    if (settings.candlePoc) {
      const yTop = view.yOf(v.pocLow + step, ph), h = Math.max(1, rowPx - 1);
      if (yTop + h >= 0 && yTop <= ph) {
        // Inset inside the row and column so any diagonal-imbalance outline (which sits at the row/half edges) stays readable.
        const flagW = h >= 8 ? 1.5 : 1, inset = 0.75 + flagW / 2 + mark / ratio;
        const xLc = left + inset, xRc = left + layout.colWidth - inset, yTc = yTop + inset, yBc = yTop + h - inset;
        const xL = (Math.ceil((originCss + xLc) * ratio - 0.5) + 0.5) / ratio - originCss;
        const xR = (Math.floor((originCss + xRc) * ratio - 0.5) + 0.5) / ratio - originCss;
        const yT = (Math.ceil(yTc * ratio - 0.5) + 0.5) / ratio;
        const yB = (Math.floor(yBc * ratio - 0.5) + 0.5) / ratio;
        if (xR > xL && yB > yT) {
          const rowIndex = bar.rows.findIndex(r => r[0] === v.pocLow);
          const numberSpans = printNumbers ? textSpans(ctx, bar, rowIndex, step, settings.text, left, layout) : [];
          const badgeSpans: [number, number][] = [], haloPad = 1.5 * mark / ratio;
          if (rowIndex >= 0 && bar.parts?.[rowIndex]?.length && data.venueOrder.length && busiest > 0) {
            const own = bar.rows[rowIndex]!, fraction = barFraction(own[1] + own[2], busiest, settings.widths);
            if (fraction > 0) {
              const barWidth = Math.max(2, Math.min(layout.colWidth, layout.colWidth * fraction));
              const values = data.venueOrder.map(id => { let v = 0; for (const part of bar.parts![rowIndex!]!) if (part[0] === id) v += part[1] + part[2]; return v; });
              for (const piece of barPieces(data.venueOrder, values, own[1] + own[2], left, barWidth, 3)) {
                const w = Math.max(1, piece.w - (piece.w >= 3 ? 1 : 0));
                if (piece.id === null || w < 11 || h < 9) continue;
                const cx = piece.x + w / 2;
                if (numberSpans.some(([a, b]) => cx + 4.5 > a && cx - 4.5 < b)) continue; // paintFootprint omits badges under numbers
                badgeSpans.push([cx - 4.5 - haloPad, cx + 4.5 + haloPad]);
              }
            }
          }
          const spans: [number, number][] = [...numberSpans, ...badgeSpans];
          let drew = false;
          const hLine = (y: number): void => { for (const [s, e] of outsideSpans(xL, xR, spans)) { ctx.moveTo(s, y); ctx.lineTo(e, y); drew = true; } };
          const vLine = (lx: number): void => { if (!spans.some(([a, b]) => lx >= a && lx <= b)) { ctx.moveTo(lx, yT); ctx.lineTo(lx, yB); drew = true; } };
          const bodyRightCss = bodyRightDev / ratio - originCss;
          if (numberSpans.length > 1 && settings.text === 'split') {
            const px = 1 / ratio, half = mark * px / 2, first = Math.min(...numberSpans.map(s => s[0])), last = Math.max(...numberSpans.map(s => s[1]));
            let lx = Math.max(bodyRightCss + px + half, Math.min(left - 3 * half, first - half));
            let rx = Math.min(left + layout.colWidth + slot * 0.02 - half, Math.max(left + layout.colWidth + 3 * half, last + half));
            const inside = (x: number): [number, number] | undefined => badgeSpans.find(([a, b]) => x >= a && x <= b);
            const inL = inside(lx); if (inL) lx = inL[0]; if (lx < bodyRightCss + px + half) lx = bodyRightCss + px + half;
            const inR = inside(rx); if (inR) rx = inR[1];
            const cap = (cx: number, dir: 1 | -1, room: number): void => {
              if (room < half - 1) return;
              const limit = badgeSpans.reduce((most, [a, b]) => dir > 0 ? (a > cx ? Math.min(most, a - cx) : most) : (b < cx ? Math.min(most, cx - b) : most), Infinity);
              const tick = dir * Math.max(0, Math.min(3 * mark * px, room, limit));
              if (!approx) { ctx.moveTo(cx + tick, yT); ctx.lineTo(cx, yT); ctx.lineTo(cx, yB); ctx.lineTo(cx + tick, yB); }
              else {
                const mid = (yT + yB) / 2, gap = Math.min(2 * mark * px, Math.max(0, yB - yT - px)), g = gap / 2;
                if (g > 0) {
                  ctx.moveTo(cx + tick, yT); ctx.lineTo(cx, yT); ctx.lineTo(cx, mid - g);
                  ctx.moveTo(cx, mid + g); ctx.lineTo(cx, yB); ctx.lineTo(cx + tick, yB);
                } else { ctx.moveTo(cx + tick, yT); ctx.lineTo(cx, yT); ctx.lineTo(cx, yB); ctx.lineTo(cx + tick, yB); }
              }
              drew = true;
            };
            ctx.save(); ctx.beginPath(); ctx.rect(Math.max(0, bodyRightCss), 0, Math.max(0, pw - Math.max(0, bodyRightCss)), ph); ctx.clip();
            ctx.beginPath(); cap(lx, 1, first - lx); cap(rx, -1, rx - last);
            if (drew) strokeWithHalo(ctx, p, ratio, mark, POC_ALPHA * lod.barAlpha, []);
            ctx.restore();
          } else if (bodyRightCss < pw) {
            ctx.save(); ctx.beginPath(); ctx.rect(Math.max(0, bodyRightCss), 0, pw - Math.max(0, bodyRightCss), ph); ctx.clip();
            ctx.beginPath(); hLine(yT); hLine(yB); vLine(xL); vLine(xR);
            if (drew) strokeWithHalo(ctx, p, ratio, mark, POC_ALPHA * lod.barAlpha, dashFor(mark, ratio, approx));
            ctx.restore();
          }
        }
      }
    }
    if (settings.candleValue && v.val !== null && v.vah !== null) {
      const top = view.yOf(v.vah, ph), bottom = view.yOf(v.val, ph), lo = Math.min(top, bottom), hi = Math.max(top, bottom);
      if (hi >= 0 && lo <= ph) {
        // Always left of the body (no right fallback): mark widths of gap preferred, shrunk to 1 device px where room is short; omit if none.
        const prevRightDev = (originCss + x - slot * 0.02) * ratio, minK = Math.ceil(prevRightDev), maxK = bodyLeftDev - mark - 1;
        let chosen: number | null = null;
        if (maxK >= minK) chosen = Math.min(Math.max(minK, bodyLeftDev - 2 * mark), maxK);
        else if (maxK >= prevRightDev - 1) chosen = maxK; // short by under one device pixel: keep the 1-px gap, line pixel only touches the column's antialias edge
        if (chosen !== null) {
          const k = chosen;
          const bx = (k + mark / 2) / ratio - originCss, y0 = Math.max(0.5 / ratio, lo), y1 = Math.min(ph - 0.5 / ratio, hi);
          if (y1 > y0) {
            const tickDev = Math.min(3 * mark, Math.max(0, k - minK));
            ctx.beginPath(); ctx.moveTo(bx, y0); ctx.lineTo(bx, y1);
            if (tickDev > 0) {
              const dx = -tickDev / ratio;
              if (lo >= 0) { const yy = (Math.round(lo * ratio) + 0.5) / ratio; ctx.moveTo(bx, yy); ctx.lineTo(bx + dx, yy); }
              if (hi <= ph) { const yy = (Math.round(hi * ratio) + 0.5) / ratio; ctx.moveTo(bx, yy); ctx.lineTo(bx + dx, yy); }
            }
            strokeWithHalo(ctx, p, ratio, mark, BRACKET_ALPHA * lod.barAlpha, dashFor(mark, ratio, approx));
          }
        }
      }
    }
  }
  ctx.restore();
}

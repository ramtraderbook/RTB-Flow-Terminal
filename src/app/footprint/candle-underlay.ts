// RTB: the per-candle point-of-control row line, painted BEFORE the footprint rows so it sits under the bars and numbers (S15, owner's option B).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, LodFrame } from '../panes/footprint.ts';
import { wickMost } from '../candle-shape.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox } from './value.ts';
import { levelColorOf } from './candle-colour.ts';
import { LINE_ALPHA, candleFrame, dashFor, markPresence, paintedRow } from './candle-draw.ts';
import { paintSignalPocPath } from './signal-path.ts'; // RTB: point-of-control path between candles
import { signalsCache } from './signals/cache.ts'; // RTB: cached POC values for the path fallback
import type { SignalsFrame } from './signal-view.ts'; // RTB: shared signal frame

interface UnderlayLine { x0: number; x1: number; top: number; bottom: number; dash: number[] }

/**
 * Draw the thin point-of-control row line for each visible candle under the footprint, before the rows (upstream `paintFootprint` or a
 * style) are painted: the upper part may tuck under the POC row's painted bar by up to half a device pixel, while the line's bottom sits on
 * the row slot bottom (the top of the row below's painted rect, so it never enters that row) and at least one full device pixel stays visible
 * in the 1 CSS px gap upstream leaves between rows at every fractional alignment and DPR 1-3. The line is `wickMost(ratio)` device pixels
 * thick (the same wick thickness as the marks, never thicker than 1 CSS px), spans the candle's bar/number column exactly, uses the
 * candle-levels colour at `LINE_ALPHA * presence` (quieter than the block), has no halo, is dashed with the bracket rule when the candle is
 * approximate, and is omitted for rows under 2 CSS px (no whole CSS gap) or while there is no volume. Values come from the shared
 * `CandleValueCache`; with `candlePoc` off it makes zero canvas calls and computes nothing.
 */
export function paintCandleUnderlay(ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number,
  p: Palette, settings: FootprintSettings, cache: CandleValueCache = candleValueCache, sourceNow = pageNow(), signalsFrame?: SignalsFrame | null): void {
  if (!settings.candlePoc && !settings.signalPocPath) return;
  const frame = candleFrame(data, lod, tfMs, view, pw, ph, settings);
  if (!frame) return;
  const { step, rowPx, layout } = frame;
  if (!(rowPx >= 2)) return;
  const ratio = pixelRatio(), mark = wickMost(ratio), color = levelColorOf(settings.levelColor, p);
  const now = pageNow(), settleNow = replaying() ? Infinity : sourceNow;
  const alpha = LINE_ALPHA * markPresence(lod), lines: UnderlayLine[] = [];
  const values = settings.candlePoc ? cache.get(data, settings) : new Map();
  if (settings.candlePoc && !values.size && !settings.signalPocPath) return;
  for (const bar of data.bars.values()) {
    if (!settings.candlePoc) break;
    if (bar.t + tfMs > (replaying() ? now : Infinity) || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const v = values.get(bar.t);
    if (!v) continue;
    const approx = valueApprox(bar, bar.t, tfMs, now, settleNow);
    const { yTop } = paintedRow(view, ph, v.pocLow, step, rowPx);
    const bottom = yTop + rowPx; // top of the row below's painted rect: the line never crosses it
    const top = bottom - mark / ratio; // `mark` device px thick, bottom on the gap bottom
    const x0 = view.xOf(bar.t, pw) + layout.colLeft;
    lines.push({ x0, x1: x0 + layout.colWidth, top, bottom, dash: dashFor(mark, ratio, approx) });
  }
  if (lines.length) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = mark / ratio;
    ctx.lineCap = 'butt';
    for (const line of lines) {
      ctx.setLineDash(line.dash);
      ctx.beginPath();
      const y = (line.top + line.bottom) / 2;
      ctx.moveTo(line.x0, y);
      ctx.lineTo(line.x1, y);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (settings.signalPocPath) {
    let path = signalsFrame?.path ?? null;
    if (!signalsFrame) {
      const times: number[] = [];
      for (const bar of data.bars.values()) {
        if (bar.t + tfMs > (replaying() ? now : Infinity) || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
        times.push(bar.t);
      }
      times.sort((a, b) => a - b);
      if (times.length && data.bars.has(times[0]! - tfMs)) times.unshift(times[0]! - tfMs);
      path = signalsCache.pocPath(data, { step, tfMs, now, sourceNow: settleNow === Infinity ? now : sourceNow }, times);
    }
    const exact = new Set<number>();
    if (path) for (const pt of path.points) if (pt.exact) exact.add(pt.t);
    paintSignalPocPath(ctx, path, lod, tfMs, view, pw, ph, p, settings, layout, settings.candlePoc ? (t => exact.has(t)) : undefined);
  }
}

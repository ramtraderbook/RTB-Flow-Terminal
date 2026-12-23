// RTB: paint per-candle point of control and value area on the footprint overlay (neutral profile colour, never a side's colour).
// Type-only imports keep this module out of the footprint -> bar-stats import direction (panes/footprint.ts calls this painter).
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintData, FootprintLook, LodFrame } from '../panes/footprint.ts';

interface Layout { body: number; candleCenter: number; colLeft: number; colWidth: number }

/**
 * Thin outline around each candle's busiest row (POC) and a quiet bracket at the candle's left edge from VAL to VAH, dashed when the
 * candle is approximate. Drawn only while footprint bars are drawn (barAlpha), on rounded half-pixel edges so it stays crisp and clear of
 * the printed row numbers. Does nothing when both switches are off, so default drawing is unchanged.
 */
export function paintCandleValues(ctx: CanvasRenderingContext2D, data: FootprintData, lod: LodFrame, tfMs: number, view: View, pw: number, ph: number,
  p: Palette, look: FootprintLook | undefined, layout: Layout): void {
  const s = look?.settings;
  if (!s || (!s.candlePoc && !s.candleValue) || !(data.step > 0) || lod.barAlpha <= 0.005) return;
  const marks = look?.marks;
  if (!marks) return;
  const step = data.step, rowPx = Math.abs(view.yOf(0, ph) - view.yOf(step, ph)), until = look?.until ?? Infinity;
  const x0 = (t: number): number => view.xOf(t, pw);
  ctx.save();
  for (const bar of data.bars.values()) {
    if (bar.t + tfMs > until || bar.t + tfMs < view.t0 || bar.t > view.t1) continue;
    const v = marks.get(bar.t)?.value;
    if (!v) continue;
    const approx = look?.approx?.(bar) === true, left = x0(bar.t);
    if (s.candlePoc) {
      const yTop = view.yOf(v.pocLow + step, ph), h = Math.max(1, Math.round(rowPx - 1));
      if (yTop + h >= 0 && yTop <= ph) {
        ctx.globalAlpha = 0.9 * lod.barAlpha; ctx.strokeStyle = p.poc; ctx.lineWidth = 1; ctx.setLineDash([]);
        ctx.strokeRect(Math.round(left + layout.colLeft) + 0.5, Math.round(yTop) + 0.5, Math.max(1, Math.round(layout.colWidth) - 1), h);
      }
    }
    if (s.candleValue) {
      const top = view.yOf(v.vah, ph), bottom = view.yOf(v.val, ph), lo = Math.min(top, bottom), hi = Math.max(top, bottom);
      if (hi >= 0 && lo <= ph) {
        const x = Math.round(left + layout.candleCenter - layout.body / 2) + 0.5, tick = 3;
        const y0 = Math.max(0.5, lo), y1 = Math.min(ph - 0.5, hi);
        ctx.globalAlpha = 0.55 * lod.barAlpha; ctx.strokeStyle = p.poc; ctx.lineWidth = 1; ctx.setLineDash(approx ? [3, 2] : []);
        ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1);
        if (lo >= 0) { ctx.moveTo(x, Math.round(lo) + 0.5); ctx.lineTo(x + tick, Math.round(lo) + 0.5); }
        if (hi <= ph) { ctx.moveTo(x, Math.round(hi) + 0.5); ctx.lineTo(x + tick, Math.round(hi) + 0.5); }
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

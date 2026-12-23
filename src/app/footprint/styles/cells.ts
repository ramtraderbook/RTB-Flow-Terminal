// RTB: Cells by intensity ("cluster") footprint style (S6): one full-width shaded cell per row.
import { imbalance } from '../../panes/footprint.ts';
import {
  STYLE_COLUMN_PAD, STYLE_FONT, STYLE_NUMBER_GAP, columnLeft, countedBar, drawnBar,
  fillRects, neutralInk, numberOutline, paintedHeight, pocLow, printedRows, rowText, rowTop, sideColor, signedText,
  styleFrame, writeNumbers, type FootprintPainter, type PendingFill,
} from './shared.ts';

/**
 * Opacity floor and ceiling of the cell ramp. Every row keeps visible texture above the floor; the ceiling leaves
 * headroom so no cell looks clipped or saturated, and only a few cells reach the top of the square-root ramp.
 */
export const CELL_FLOOR = 0.18, CELL_CEILING = 0.86;

/** Cell opacity from a row's share of the busiest total volume: floor + (ceiling-floor) * sqrt(share), 0 for no volume. */
export function cellAlpha(share: number): number {
  if (!(share > 0)) return 0;
  return CELL_FLOOR + (CELL_CEILING - CELL_FLOOR) * Math.sqrt(Math.min(1, share));
}

interface PendingText { text: string; x: number; y: number; align: 'left' | 'right' | 'center'; ink: string }

export const paintCells: FootprintPainter = (ctx, data, lod, tf, view, pw, ph, p, marks, look) => {
  const f = styleFrame(data, lod, tf, view, pw, ph, look);
  if (!f) return;
  let busiest = 0;
  for (const bar of data.bars.values()) {
    if (!countedBar(bar, view, f)) continue;
    for (const [, buy, sell] of bar.rows) busiest = Math.max(busiest, buy + sell);
  }
  if (!(busiest > 0)) return;

  const splitMode = f.mode === 'split';
  const contour = numberOutline(p), neutral = neutralInk(p);
  const width = f.layout.colWidth, half = width / 2, h = paintedHeight(f);
  const fills: PendingFill[] = [], pocOutlines: PendingFill[] = [], texts: PendingText[] = [];
  const flagsFor = splitMode && look?.settings.diagonal !== false ? look?.marks ?? null : null;
  const outlines: { x: number; y: number; w: number; h: number; color: string }[] = [];

  ctx.save();
  ctx.font = STYLE_FONT;
  ctx.textBaseline = 'middle';
  const inner = width - 2 * STYLE_COLUMN_PAD;
  const halfRoom = half - STYLE_NUMBER_GAP - STYLE_COLUMN_PAD;

  for (const bar of data.bars.values()) {
    if (!drawnBar(bar, view, f)) continue;
    const left = columnLeft(bar, view, pw, f), center = left + half;
    const said = printedRows(bar, f), poc = pocLow(bar), flags = flagsFor?.get(bar.t)?.flags;
    for (let r = 0; r < bar.rows.length; r++) {
      const own = bar.rows[r]!, [low, buy, sell] = own, [printedBuy, printedSell] = [said[r]![1], said[r]![2]];
      const total = buy + sell;
      if (!(total > 0)) continue;
      const yTop = rowTop(low, view, ph, f);
      if (yTop + h < 0 || yTop > ph) continue;
      const side = imbalance(buy, sell), color = sideColor(side, p);
      const alpha = cellAlpha(total / busiest) * lod.barAlpha;
      if (alpha > 0) {
        fills.push({ x: left, y: yTop, w: width, h, color, alpha });
        if (poc !== null && low === poc) pocOutlines.push({ x: left, y: yTop, w: width, h, color: p.poc, alpha: lod.barAlpha });
      }
      if (splitMode) {
        const flag = flags?.get(low);
        if (flag && h >= 3) {
          if (flag.sell !== undefined) outlines.push({ x: left + 0.75, y: yTop + 0.75, w: Math.max(0, half - 1.5), h: h - 1.5, color: p.candleDown });
          if (flag.buy !== undefined) outlines.push({ x: center + 0.75, y: yTop + 0.75, w: Math.max(0, half - 1.5), h: h - 1.5, color: p.candleUp });
        }
        if (side && marks?.wants(bar.t, low + f.step / 2, side)) marks.add(left, yTop, width, h, bar.t);
      }
      if (f.prints) {
        if (splitMode) {
          const sellText = rowText(printedSell), buyText = rowText(printedBuy);
          if (ctx.measureText(sellText).width <= halfRoom + 1e-6) texts.push({ text: sellText, x: center - STYLE_NUMBER_GAP, y: yTop + h / 2, align: 'right', ink: neutral });
          if (ctx.measureText(buyText).width <= halfRoom + 1e-6) texts.push({ text: buyText, x: center + STYLE_NUMBER_GAP, y: yTop + h / 2, align: 'left', ink: neutral });
        } else {
          const delta = printedBuy - printedSell;
          const text = f.mode === 'delta' ? signedText(delta) : rowText(printedBuy + printedSell);
          if (ctx.measureText(text).width <= inner + 1e-6) texts.push({ text, x: center, y: yTop + h / 2, align: 'center', ink: neutral });
        }
      }
    }
  }

  fillRects(ctx, fills);
  if (pocOutlines.length) {
    ctx.strokeStyle = p.poc;
    ctx.lineWidth = 1.6;
    for (const o of pocOutlines) { ctx.globalAlpha = o.alpha; ctx.strokeRect(o.x, o.y, o.w, o.h); }
  }
  if (outlines.length) {
    ctx.globalAlpha = lod.barAlpha;
    for (const o of outlines) {
      if (!(o.w > 0) || !(o.h > 0)) continue;
      ctx.strokeStyle = o.color;
      ctx.lineWidth = o.h >= 8 ? 1.5 : 1;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
    }
  }
  writeNumbers(ctx, texts, contour, f.textAlpha);
  ctx.restore();
};

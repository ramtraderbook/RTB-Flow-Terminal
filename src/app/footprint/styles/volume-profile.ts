// RTB: Volume profile per candle footprint style (S6): one bar per row from the column's left edge, split into sold then bought shares.
import { barFraction, imbalance } from '../../panes/footprint.ts';
import {
  STYLE_COLUMN_PAD, STYLE_FONT, columnLeft, countedBar, drawnBar, fillRects, neutralInk, numberOutline,
  paintedHeight, pocLow, printedRows, rowOpacity, rowText, rowTop, signedText, styleFrame, writeNumbers,
  type FootprintPainter, type PendingFill,
} from './shared.ts';

interface PendingText { text: string; x: number; y: number; align: 'left' | 'right'; ink: string }

export const paintVolumeProfile: FootprintPainter = (ctx, data, lod, tf, view, pw, ph, p, _marks, look) => {
  const f = styleFrame(data, lod, tf, view, pw, ph, look);
  if (!f) return;
  let busiest = 0;
  for (const bar of data.bars.values()) {
    if (!countedBar(bar, view, f)) continue;
    for (const [, buy, sell] of bar.rows) busiest = Math.max(busiest, buy + sell);
  }
  if (!(busiest > 0)) return;

  const width = f.layout.colWidth, pad = STYLE_COLUMN_PAD;
  const ink = neutralInk(p), contour = numberOutline(p), h = paintedHeight(f);
  const fills: PendingFill[] = [], texts: PendingText[] = [], outlines: PendingFill[] = [];

  ctx.save();
  ctx.font = STYLE_FONT;
  ctx.textBaseline = 'middle';
  const inner = width - 2 * pad;

  for (const bar of data.bars.values()) {
    if (!drawnBar(bar, view, f)) continue;
    const left = columnLeft(bar, view, pw, f), right = left + width;
    const said = printedRows(bar, f), poc = pocLow(bar);
    for (let r = 0; r < bar.rows.length; r++) {
      const own = bar.rows[r]!, [low, buy, sell] = own, [printedBuy, printedSell] = [said[r]![1], said[r]![2]];
      const total = buy + sell;
      if (!(total > 0)) continue;
      const yTop = rowTop(low, view, ph, f);
      if (yTop + h < 0 || yTop > ph) continue;
      const barWidth = Math.min(width, Math.max(2, width * barFraction(total, busiest, f.widths)));
      const alpha = rowOpacity(imbalance(buy, sell) !== null, p, f, lod.barAlpha);
      const soldW = barWidth * (sell / total), boughtW = barWidth - soldW;
      if (soldW > 0) fills.push({ x: left, y: yTop, w: soldW, h, color: p.candleDown, alpha });
      if (boughtW > 0) fills.push({ x: left + soldW, y: yTop, w: boughtW, h, color: p.candleUp, alpha });
      if (poc !== null && low === poc) outlines.push({ x: left, y: yTop, w: barWidth, h, color: p.poc, alpha: lod.barAlpha });
      if (f.prints) {
        const delta = printedBuy - printedSell;
        const text = f.mode === 'delta' ? signedText(delta) : rowText(printedBuy + printedSell);
        const tw = ctx.measureText(text).width;
        if (tw <= inner + 1e-6) {
          const barEnd = left + barWidth;
          if (barEnd + 4 + tw <= right - pad + 1e-6) {
            texts.push({ text, x: barEnd + 4, y: yTop + h / 2, align: 'left', ink });
          } else if (barEnd - 4 - tw >= left + pad - 1e-6) {
            texts.push({ text, x: barEnd - 4, y: yTop + h / 2, align: 'right', ink });
          }
        }
      }
    }
  }

  fillRects(ctx, fills);
  // Profile-colour outline on each candle's point-of-control row (neutral, never a side colour).
  if (outlines.length) {
    ctx.strokeStyle = p.poc;
    ctx.lineWidth = 1.6;
    for (const o of outlines) { ctx.globalAlpha = o.alpha; ctx.strokeRect(o.x, o.y, o.w, o.h); }
  }
  writeNumbers(ctx, texts, contour, f.textAlpha);
  ctx.restore();
};

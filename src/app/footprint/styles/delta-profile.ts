// RTB: Delta profile footprint style (S6): one signed bar per row from the column's centre line.
import { barFraction } from '../../panes/footprint.ts';
import { numberInk } from '../ink.ts';
import { pixelRatio } from '../../pixel-ratio.ts';
import {
  STYLE_COLUMN_PAD, STYLE_FONT, STYLE_NUMBER_GAP, columnLeft, countedBar, drawnBar, drawNumberBackings, fillRects, neutralInk,
  numberOutline, paintedHeight, paintStyleSignals, printedRows, rowOpacity, rowTop, signedText, styleFrame, writeNumbers,
  type FootprintPainter, type PendingFill,
} from './shared.ts';

interface PendingText { text: string; x: number; y: number; align: 'left' | 'right'; ink: string }

export const paintDeltaProfile: FootprintPainter = (ctx, data, lod, tf, view, pw, ph, p, _marks, look) => {
  const f = styleFrame(data, lod, tf, view, pw, ph, look);
  if (!f) return;
  let maxAbs = 0, anyVolume = 0;
  for (const bar of data.bars.values()) {
    if (!countedBar(bar, view, f)) continue;
    for (const [, buy, sell] of bar.rows) {
      const delta = buy - sell, abs = Math.abs(delta), total = buy + sell;
      if (abs > maxAbs) maxAbs = abs;
      if (total > anyVolume) anyVolume = total;
    }
  }
  if (!(anyVolume > 0)) return;

  const half = f.layout.colWidth / 2;
  const alpha = rowOpacity(true, p, f, lod.barAlpha);
  const contour = numberOutline(p), neutral = neutralInk(p);
  const fills: PendingFill[] = [], texts: PendingText[] = [], lines: { x: number; y0: number; y1: number }[] = [];

  ctx.save();
  ctx.font = STYLE_FONT;
  ctx.textBaseline = 'middle';
  const room = half - STYLE_NUMBER_GAP - STYLE_COLUMN_PAD, h = paintedHeight(f);

  for (const bar of data.bars.values()) {
    if (!drawnBar(bar, view, f)) continue;
    const left = columnLeft(bar, view, pw, f), center = left + half;
    const said = printedRows(bar, f);
    let lineTop = Infinity, lineBottom = -Infinity;
    for (let r = 0; r < bar.rows.length; r++) {
      const own = bar.rows[r]!, [low] = own, [printedBuy, printedSell] = [said[r]![1], said[r]![2]];
      const yTop = rowTop(low, view, ph, f);
      if (yTop + h < 0 || yTop > ph) continue;
      if (yTop < lineTop) lineTop = yTop;
      if (yTop + h > lineBottom) lineBottom = yTop + h;
      const total = own[1] + own[2];
      if (!(total > 0)) continue;
      const delta = own[1] - own[2];
      if (delta !== 0 && maxAbs > 0) {
        // Same width law as upstream (`barFraction`) against the largest |delta| in view.
        const length = Math.min(half, Math.max(2, half * barFraction(Math.abs(delta), maxAbs, f.widths)));
        if (length > 0) {
          if (delta > 0) fills.push({ x: center, y: yTop, w: length, h, color: p.candleUp, alpha });
          else fills.push({ x: center - length, y: yTop, w: length, h, color: p.candleDown, alpha });
        }
      }
      if (f.prints) {
        const signed = printedBuy - printedSell, text = signedText(signed);
        if (ctx.measureText(text).width <= room + 1e-6) {
          const ink = f.numbers === 'neutral' ? neutral : signed > 0 ? numberInk('buy', 'sides', p) : signed < 0 ? numberInk('sell', 'sides', p) : neutral;
          if (delta > 0) texts.push({ text, x: center - STYLE_NUMBER_GAP, y: yTop + h / 2, align: 'right', ink });
          else texts.push({ text, x: center + STYLE_NUMBER_GAP, y: yTop + h / 2, align: 'left', ink });
        }
      }
    }
    if (lineTop < lineBottom) lines.push({ x: center, y0: lineTop, y1: lineBottom });
  }

  drawNumberBackings(ctx, texts, p.panel, h, f.textAlpha);
  // Centre lines first, then bars, then numbers. The guide is the axis: muted tone, one device pixel, never a side colour.
  if (lines.length) {
    ctx.globalAlpha = 0.55 * lod.barAlpha;
    ctx.strokeStyle = p.muted;
    ctx.lineWidth = 1 / pixelRatio();
    ctx.beginPath();
    for (const line of lines) { ctx.moveTo(line.x, line.y0); ctx.lineTo(line.x, line.y1); }
    ctx.stroke();
  }
  fillRects(ctx, fills);
  writeNumbers(ctx, texts, contour, f.textAlpha);
  ctx.restore();
  paintStyleSignals(ctx, data, lod, tf, view, pw, ph, p, f, look); // RTB: footprint signals
};

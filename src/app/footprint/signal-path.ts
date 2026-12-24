// RTB: the point-of-control path between candles (T19, S19): thin line along each exact candle's POC row base
// and across the free gap between consecutive exact candles, with a node; broken by a missing/incomplete candle.
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { FootprintSettings } from './settings.ts';
import { levelColorOf } from './candle-colour.ts';
import type { PocPathResult } from './signals/poc-path.ts';

export interface PocPathLayout { colLeft: number; colWidth: number; endPiece?: number }

/** The profile-colour line under an exact candle's POC row, plus gap connectors and nodes for its exact segments. */
export function paintSignalPocPath(
  ctx: CanvasRenderingContext2D,
  path: PocPathResult | null | undefined,
  lod: { barAlpha: number },
  tfMs: number,
  view: View,
  pw: number,
  ph: number,
  p: Palette,
  settings: FootprintSettings,
  layout: PocPathLayout,
  skipBase?: (t: number) => boolean,
): void {
  if (!settings.signalPocPath || !path || !path.points.length || lod.barAlpha <= 0.005) return;
  const presence = Math.min(1, Math.max(0, lod.barAlpha / 0.25));
  if (!(presence > 0)) return;
  const color = levelColorOf(settings.levelColor, p);
  const thick = 1.2, link = 1.5;
  void tfMs;
  const cellLeft = (t: number): number => view.xOf(t, pw) + layout.colLeft;
  const cellRight = (t: number): number => cellLeft(t) + layout.colWidth;
  const baseRight = (t: number): number => cellRight(t) + (layout.endPiece ?? 0);
  const yBase = (low: number): number => view.yOf(low, ph) - thick / 2;
  const exactPoints = path.points.filter(pt => pt.exact);
  if (!exactPoints.length) return;
  const exactByT = new Map<number, (typeof exactPoints)[number]>();
  for (const pt of exactPoints) exactByT.set(pt.t, pt);

  ctx.save();
  ctx.globalAlpha = presence;
  ctx.strokeStyle = color; ctx.fillStyle = color;
  // Under-POC base lines, stopping at the end piece (through it when marks reserve it), within the candle's column.
  ctx.lineWidth = thick; ctx.lineCap = 'butt';
  ctx.beginPath();
  for (const pt of exactPoints) {
    if (skipBase?.(pt.t)) continue;
    if (pt.end <= view.t0 || pt.start >= view.t1) continue;
    if (pt.low === undefined) continue;
    const y = yBase(pt.low);
    ctx.moveTo(cellLeft(pt.t), y); ctx.lineTo(baseRight(pt.t), y);
  }
  ctx.stroke();

  // Connectors in the free gap between columns, plus a node at each endpoint.
  ctx.lineWidth = link; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const seg of path.segments) {
    ctx.strokeStyle = color;
    const a = exactByT.get(seg.from.t), b = exactByT.get(seg.to.t);
    if (!a || !b || b.t !== a.t + tfMs) continue;
    if (a.end <= view.t0 || b.start >= view.t1) continue;
    const gapX = view.xOf(b.t, pw); // midway in the free gap between the previous column and the next candle body
    const x0 = baseRight(a.t), x1 = cellLeft(b.t);
    const ya = yBase(a.low), yb = yBase(b.low);
    ctx.beginPath();
    ctx.moveTo(x0, ya); ctx.lineTo(gapX, ya); ctx.lineTo(gapX, yb); ctx.lineTo(x1, yb);
    ctx.stroke();
    const nodeR = 2.5;
    for (const y of Math.abs(ya - yb) < 0.25 ? [ya] : [ya, yb]) {
      ctx.beginPath(); ctx.arc(gapX, y, nodeR, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = p.panel; ctx.stroke();
      ctx.strokeStyle = color;
    }
  }
  ctx.restore();
}

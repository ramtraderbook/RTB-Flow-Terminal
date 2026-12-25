import type { Palette } from '../theme.ts';
import type { Projection, Pt } from '../draw/geometry.ts';
import type { Anchor } from '../draw/model.ts';
import type { Evidence } from '../draw/kit/evidence.ts';
import { DAY, GRAIN_MS, dayAt, type Days } from './candles.ts';
import type { MacroChart } from './chart.ts';
import { pullAt, standing, type MacroTarget, type Scene } from './magnet.ts';

/** What drawing adds to the canvas that follows the pointer: how far each turn pulls, what the magnet holds with its days close up, and a drawing's hits. */

const BOLD = '600 11px ui-sans-serif, system-ui, sans-serif', SMALL = '11px ui-sans-serif, system-ui, sans-serif';
const ring = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void => { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke(); };

/** Around the pointer, a ring for each turn as wide as it pulls: strongest beside the pointer, gone two hundred and fifty pixels away. */
export function paintReach(ctx: CanvasRenderingContext2D, s: Scene, q: Pt, base: number, p: Palette): void {
  ctx.save(); ctx.lineWidth = 1; ctx.strokeStyle = p.text;
  for (const v of standing(s, 60)) { const d = Math.hypot(v.x - q.x, v.y - q.y); if (d > 250) continue; ctx.globalAlpha = 0.42 * (1 - d / 250); ctx.setLineDash([2, 3]); ring(ctx, v.x, v.y, base * pullAt(s.pr, v.q)); ctx.setLineDash([]); ctx.globalAlpha *= 1.6; ring(ctx, v.x, v.y, 2.5); }
  ctx.restore();
}

/** Where a drawing's lines met a turn since it was made: a ring round each, in its colour. */
export function paintHits(ctx: CanvasRenderingContext2D, e: Evidence, days: Days, pr: Projection, color: string, p: Palette): void {
  ctx.save(); for (const q of e.hits) { const x = pr.x(days.from + (q.day + 0.5) * DAY), y = pr.y(q.p); if (x < -8 || x > pr.w + 8 || y < -8 || y > pr.h + 8) continue; ctx.strokeStyle = p.bg; ctx.lineWidth = 4; ctx.globalAlpha = 0.8; ring(ctx, x, y, 6); ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.globalAlpha = 1; ring(ctx, x, y, 6); }
  ctx.restore();
}
export function paintRings(ctx: CanvasRenderingContext2D, at: readonly Anchor[], pr: Projection, p: Palette): void { ctx.save(); ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; for (const q of at) ring(ctx, pr.x(q.t), pr.y(q.p), 5.5); ctx.restore(); }

/** The days inside the candle, close up: as many beside it as make a month, the one caught ringed at its price. */
const LENS = { w: 178, h: 78 };
function paintLens(ctx: CanvasRenderingContext2D, chart: MacroChart, day: number, price: number, x: number, y: number, p: Palette): void {
  const d = chart.days, grain = chart.drawnGrain, bar = chart.barUnder(chart.view.xOf(d.from + (day + 0.5) * DAY, chart.plotW)), span = Math.round(GRAIN_MS[grain] / DAY), a0 = bar ? dayAt(d, bar.bars.t[bar.i]!) : day, b0 = bar ? dayAt(d, bar.bars.end[bar.i]! - 1) : day;
  const n = Math.max(33, span + 4), mid = Math.round((a0 + b0) / 2), a = Math.max(0, Math.min(d.n - n, mid - (n >> 1))), b = Math.min(d.n - 1, a + n - 1); let lo = Infinity, hi = 0; for (let i = a; i <= b; i++) { lo = Math.min(lo, d.l[i]!); hi = Math.max(hi, d.h[i]!); } if (!(hi > lo)) return;
  const wide = LENS.w / (b - a + 1), at = (v: number): number => y + 7 + (Math.log(hi) - Math.log(v)) / (Math.log(hi) - Math.log(lo)) * (LENS.h - 14);
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, LENS.w, LENS.h); ctx.clip(); ctx.fillStyle = p.bg; ctx.fillRect(x, y, LENS.w, LENS.h);
  // The candle on the chart is this stretch of days.
  ctx.fillStyle = p.text; ctx.globalAlpha = 0.07; ctx.fillRect(x + (a0 - a) * wide, y, (b0 - a0 + 1) * wide, LENS.h); ctx.globalAlpha = 1;
  for (let i = a; i <= b; i++) { const o = d.o[i]!, c = d.c[i]!, cx = x + (i - a + 0.5) * wide; ctx.fillStyle = chart.bodyInk(c >= o); ctx.globalAlpha = i >= a0 && i <= b0 ? 1 : 0.45; ctx.fillRect(cx - 0.5, at(d.h[i]!), 1, Math.max(1, at(d.l[i]!) - at(d.h[i]!))); const t = at(Math.max(o, c)); ctx.fillRect(cx - wide * 0.34, t, wide * 0.68, Math.max(1, at(Math.min(o, c)) - t)); }
  const cx = x + (day - a + 0.5) * wide, cy = at(price); ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, Math.round(cy) + 0.5); ctx.lineTo(x + LENS.w, Math.round(cy) + 0.5); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1.5; ring(ctx, cx, cy, 4.5); ctx.restore();
}

/** What the magnet holds, beside it: its name and price, the day and how long it stood, and that day among its neighbours where the chart draws longer candles. */
export function paintCaught(ctx: CanvasRenderingContext2D, chart: MacroChart, m: MacroTarget, x: number, y: number, touch: boolean, p: Palette): void {
  const lens = m.day !== null && chart.drawnGrain !== 'day' && chart.flat === 0; ctx.save(); ctx.font = BOLD; const a = ctx.measureText(m.title).width; ctx.font = SMALL; const b = m.more ? ctx.measureText(m.more).width : 0;
  const w = Math.max(a, b, lens ? LENS.w : 0) + 14, h = 20 + (m.more ? 14 : 0) + (lens ? LENS.h + 6 : 0), gap = touch ? 58 : 18, right = x + gap + w < chart.plotW - 4 || x < w + gap;
  const px = Math.max(4, Math.min(chart.plotW - w - 4, right ? x + gap : x - gap - w)), up = y - gap - h > 4, py = up ? y - gap - h : Math.min(chart.plotH - h - 4, y + gap);
  ctx.globalAlpha = 0.96; ctx.fillStyle = p.panel; ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(Math.round(px) + 0.5, Math.round(py) + 0.5, Math.round(w), Math.round(h), 4); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = p.text; ctx.font = BOLD; ctx.fillText(m.title, px + 7, py + 11); if (m.more) { ctx.fillStyle = p.muted; ctx.font = SMALL; ctx.fillText(m.more, px + 7, py + 25); }
  if (lens) paintLens(ctx, chart, m.day!, m.p, Math.round(px + (w - LENS.w) / 2), Math.round(py + h - LENS.h - 6), p); ctx.restore();
}

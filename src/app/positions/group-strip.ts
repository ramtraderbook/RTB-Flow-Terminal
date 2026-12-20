/**
 * A group's buying and selling on the chart, as a strip of bars along the plot's foot, buying up and selling down, its stretch marked off by a
 * bracket: the Groups pop-up's (groups-panel.ts) for the group chosen there, each half hour of the last 24 hours, while it is open. Market orders drew
 * one for a group by account size until 2026-12-17: its bars are in the pane already, and its circles are lit now (group-circles.ts).
 */
import type { Bounds } from '../view.ts';
import type { Box } from '../placement.ts';
import { plusTone, type Palette } from '../theme.ts';
import { netBuying, type FlowRow, type FlowSplit } from '../group-flows.ts';

export interface StripBar { from: number; to: number; net: number }
/** `caption`: whose bars and their sum; `tone`: 1 bought on balance, -1 sold. Its bars are ordered by time and never overlap. */
export interface GroupStrip { key: string; from: number; to: number; bars: readonly StripBar[]; caption: string; tone: 1 | -1 | 0 }

const DAY = 86_400_000;
/** The bars' and the caption's heights, and the room left under them, in px. */
const BARS_H = 52, CAP_H = 19, FOOT = 26;

/** One band's bars over the 24 hours to the newest snapshot, in dollars or (`coins`) in coins at each snapshot's price; null: no snapshot held. */
export function stripBarsOf(rows: readonly FlowRow[], split: FlowSplit, index: number, coins: boolean): { from: number; to: number; bars: StripBar[]; net: number } | null {
  const last = rows[rows.length - 1];
  if (!last) return null;
  const to = last.asOf, from = to - DAY, bars: StripBar[] = [];
  let net = 0, end = from;
  for (const r of rows) {
    const cell = (split === 'pnl' ? r.pnl : r.size)?.[index];
    // The pairs the pop-up's sum counts (`unusual`), each drawn from where the one before it ended.
    if (!cell || r.asOf <= from || r.asOf > to) continue;
    const value = netBuying(cell) / (coins ? r.mark : 1), start = Math.max(r.fromAsOf, end);
    net += value;
    if (r.asOf > start) { bars.push({ from: start, to: r.asOf, net: value }); end = r.asOf; }
  }
  return { from, to, bars, net };
}

/** Where the strip of a stretch is drawn, in window pixels; null: not in view. */
export function stripBoxOf(s: { from: number; to: number }, v: Bounds, plot: { x: number; y: number; w: number; h: number }, foot: number): Box | null {
  const x = (t: number): number => Math.max(0, Math.min(1, (t - v.t0) / (v.t1 - v.t0))) * plot.w, left = x(s.from), right = x(s.to);
  return right - left > 8 ? { left: plot.x + left, right: plot.x + right, top: plot.y + foot - FOOT - BARS_H - CAP_H, bottom: plot.y + foot } : null;
}

/** Draws it over the plot (`pw` × `ph`), above `foot` (the Volume bars' top where they are drawn). */
export function paintGroupStrip(ctx: CanvasRenderingContext2D, s: GroupStrip, v: Bounds, pw: number, foot: number, p: Palette): void {
  const x = (t: number): number => (t - v.t0) / (v.t1 - v.t0) * pw, left = x(s.from), right = x(s.to);
  if (!(right > 4) || !(left < pw - 4) || !(foot - BARS_H - CAP_H > 60)) return;
  const x0 = Math.max(0, left), x1 = Math.min(pw, right), bottom = Math.round(foot - FOOT), top = bottom - BARS_H, mid = top + BARS_H / 2, accent = plusTone(p);
  ctx.save();
  ctx.globalAlpha = 0.9; ctx.fillStyle = p.panel; ctx.fillRect(x0, top, x1 - x0, BARS_H);
  ctx.save(); ctx.beginPath(); ctx.rect(x0, top, x1 - x0, BARS_H); ctx.clip();
  const peak = s.bars.reduce((m, b) => Math.max(m, Math.abs(b.net)), 0) || 1;
  // Time with no snapshot: hatched, not a half hour of nothing.
  ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
  let at = s.from;
  for (const b of [...s.bars, { from: s.to, to: s.to, net: 0 }]) {
    if (b.from - at > 5 * 60_000) {
      const a = Math.max(x(at), 0), z = Math.min(x(b.from), pw);
      ctx.save(); ctx.beginPath(); ctx.rect(a, top, z - a, BARS_H); ctx.clip(); ctx.beginPath();
      for (let h = a - BARS_H; h < z; h += 6) { ctx.moveTo(h, bottom); ctx.lineTo(h + BARS_H, top); }
      ctx.stroke(); ctx.restore();
    }
    at = b.to;
  }
  ctx.globalAlpha = 1;
  for (const b of s.bars) {
    const a = x(b.from), z = x(b.to), gap = z - a > 4 ? 1 : 0, h = Math.max(b.net ? 1 : 0, Math.abs(b.net) / peak * (BARS_H / 2 - 3));
    ctx.fillStyle = b.net > 0 ? p.bid : p.ask;
    ctx.fillRect(a, b.net > 0 ? mid - h : mid, Math.max(1, z - a - gap), h);
  }
  ctx.fillStyle = p.muted; ctx.globalAlpha = 0.7; ctx.fillRect(x0, mid, x1 - x0, 1);
  ctx.restore();
  // The bracket round the 24 hours, and a dotted line up from where they begin.
  ctx.globalAlpha = 1; ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath();
  if (left >= 0) { ctx.moveTo(x0 + 1, bottom); ctx.lineTo(x0 + 1, top); } else ctx.moveTo(x0, top);
  ctx.lineTo(x1 - 1, top);
  if (right <= pw) ctx.lineTo(x1 - 1, bottom);
  ctx.stroke();
  if (left > 0) {
    ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.beginPath();
    ctx.moveTo(Math.round(left) + 0.5, 0); ctx.lineTo(Math.round(left) + 0.5, top); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  // The caption over it, ending where the stretch does, whole inside the plot.
  ctx.font = '600 11.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const w = Math.ceil(ctx.measureText(s.caption).width) + 16, cx = Math.max(2, Math.min(pw - w - 2, x1 - w)), cy = top - CAP_H - 2;
  ctx.fillStyle = p.panel; ctx.fillRect(cx, cy, w, CAP_H);
  ctx.fillStyle = accent; ctx.fillRect(cx, cy, 3, CAP_H);
  ctx.fillStyle = s.tone > 0 ? p.bid : s.tone < 0 ? p.ask : p.text; ctx.fillText(s.caption, cx + 10, cy + CAP_H / 2 + 0.5);
  ctx.restore();
}

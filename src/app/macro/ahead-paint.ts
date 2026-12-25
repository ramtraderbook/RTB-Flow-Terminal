import type { Palette } from '../theme.ts';
import { DAY } from './candles.ts';
import type { GuestRoom } from './chart.ts';

/**
 * The pictures of a price supposed on a day to come: the way there over the chart, in the colours of whatever is asked (the Compass's zones, or how high
 * the price would stand by the signals), and for one signal the two prices on every day to come beyond which it would be among its lowest or its highest.
 */
const BOLD = '600 11px ui-sans-serif, system-ui, sans-serif', SMALL = '10px ui-sans-serif, system-ui, sans-serif', SMALL_BOLD = '600 10px ui-sans-serif, system-ui, sans-serif';
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
/** Words over a picture, on a rim of the page's own colour so that a line under them does not cut them. */
export function words(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, rim: string): void { ctx.lineJoin = 'round'; ctx.strokeStyle = rim; ctx.lineWidth = 3; ctx.globalAlpha = 0.85; ctx.strokeText(text, x, y); ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.fillText(text, x, y); }

/** A place on the way: the moment, the price, the colour from there on, and the part of the scale it is in (a tick stands where that changes). */
export interface WayStep { readonly t: number; readonly price: number; readonly ink: string; readonly part: number }
export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Where its end is, to take hold of, and what it says there. */
export interface Ring { readonly x: number; readonly y: number; readonly box: Box }

/** The way to a price of a day to come, a tick where a part of the scale ends; at its end a ring to take hold of, and what would be read there: over it, or `under` it where something else is said above. */
export function paintWay(ctx: CanvasRenderingContext2D, r: GuestRoom, way: readonly WayStep[], said: readonly [string, string], kept: boolean, touch: boolean, under = false): Ring {
  const { p, view: v, w: pw, h: ph } = r, at = way.map(s => ({ x: v.xOf(s.t, pw), y: v.yOf(s.price, ph), ink: s.ink, part: s.part })), end = at[at.length - 1]!;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.lineJoin = ctx.lineCap = 'round';
  if (at.length > 1) {
    const all = new Path2D(); at.forEach((q, i) => { if (i) all.lineTo(q.x, q.y); else all.moveTo(q.x, q.y); }); ctx.globalAlpha = 0.85; ctx.strokeStyle = p.bg; ctx.lineWidth = 5.4; ctx.stroke(all); ctx.globalAlpha = 1; ctx.lineWidth = 2.6;
    for (let i = 1; i < at.length; i++) { ctx.strokeStyle = at[i]!.ink; line(ctx, at[i - 1]!.x, at[i - 1]!.y, at[i]!.x, at[i]!.y); }
    const dx = end.x - at[0]!.x, dy = end.y - at[0]!.y, len = Math.max(1, Math.hypot(dx, dy)); ctx.strokeStyle = p.text; ctx.lineWidth = 1.5;
    for (let i = 1; i < at.length; i++) if (at[i]!.part !== at[i - 1]!.part) { const x = (at[i]!.x + at[i - 1]!.x) / 2, y = (at[i]!.y + at[i - 1]!.y) / 2; line(ctx, x - dy / len * 5, y + dx / len * 5, x + dy / len * 5, y - dx / len * 5); }
  }
  ctx.restore();
  const R = kept ? touch ? 9 : 6 : 4.5; ctx.fillStyle = p.bg; ctx.strokeStyle = end.ink; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(end.x, end.y, R, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  // What it would read there, beside its end: on the left of it where the axis is near, as it mostly is.
  ctx.font = BOLD; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const a = ctx.measureText(said[0]).width; ctx.font = SMALL; const wide = Math.max(a, ctx.measureText(said[1]).width) + 20 + (kept ? 16 : 0), tall = 34, x = clamp(end.x + 14 + wide < pw ? end.x + 14 : end.x - 14 - wide, 4, Math.max(4, pw - wide - 4)), above = end.y - tall - 10, below = end.y + 14, y = clamp(under ? below + tall < ph - 4 ? below : above : above > 4 ? above : below, 4, ph - tall - 4);
  ctx.globalAlpha = 0.96; ctx.fillStyle = p.panel; ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(wide), tall, 3); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = end.ink; ctx.fillRect(x + 1, y + 1, 4, tall - 1);
  ctx.fillStyle = p.text; ctx.font = BOLD; ctx.fillText(said[0], x + 12, y + 11.5); ctx.fillStyle = p.muted; ctx.font = SMALL; ctx.fillText(said[1], x + 12, y + 24.5); if (kept) { ctx.fillStyle = p.muted; ctx.font = BOLD; ctx.textAlign = 'center'; ctx.fillText('×', x + wide - 10, y + 11.5); ctx.textAlign = 'left'; }
  return { x: end.x, y: end.y, box: { x, y, w: wide, h: tall } };
}

/** The prices of a day to come beyond which a signal would be among its lowest or its highest; null where no price within reach does it. */
export interface Doors { readonly at: number; readonly low: number | null; readonly high: number | null }
/**
 * A signal's two doors through the room right of today: under the one it would be among its lowest, over the other among its highest. The room beyond
 * them is shaded in the colour it would have there; the words stand at the day pointed at, for the door the way does not lead to.
 */
export function paintDoors(ctx: CanvasRenderingContext2D, r: GuestRoom, doors: readonly Doors[], inks: { readonly low: string; readonly high: string }, at: { readonly doors: Doors; readonly led: 'low' | 'high' | null; readonly low: string; readonly high: string }): void {
  const { p, view: v, w: pw, h: ph } = r, x = (t: number): number => v.xOf(t + DAY / 2, pw), y = (q: number): number => v.yOf(q, ph); ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.lineJoin = 'round';
  for (const side of ['low', 'high'] as const) {
    const ink = inks[side], edge = side === 'low' ? ph : 0, on = doors.filter(d => d[side] !== null); if (on.length > 1) {
      const path = new Path2D(), room = new Path2D(); on.forEach((d, i) => { const q = y(d[side]!); if (i) { path.lineTo(x(d.at), q); room.lineTo(x(d.at), q); } else { path.moveTo(x(d.at), q); room.moveTo(x(d.at), q); } }); room.lineTo(x(on[on.length - 1]!.at), edge); room.lineTo(x(on[0]!.at), edge); room.closePath();
      ctx.globalAlpha = p.dark ? 0.13 : 0.1; ctx.fillStyle = ink; ctx.fill(room); ctx.globalAlpha = 0.9; ctx.strokeStyle = p.bg; ctx.lineWidth = 4; ctx.stroke(path); ctx.globalAlpha = 1; ctx.strokeStyle = ink; ctx.lineWidth = 1.8; ctx.stroke(path);
    }
    const q = at.doors[side]; if (q === null || side === at.led) continue; const px = x(at.doors.at), py = clamp(y(q), 5, ph - 5); ctx.fillStyle = p.bg; ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, 3.4, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    ctx.font = SMALL_BOLD; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const text = at[side], wide = ctx.measureText(text).width, left = px + 9 + wide < pw - 4 ? px + 9 : px - 9 - wide; words(ctx, text, Math.max(4, left), clamp(side === 'low' ? py + 13 : py - 13, 8, ph - 8), p.text, p.bg);
  }
  ctx.restore();
}

/**
 * A line laid across a pane at the pointer's height: rest it on one low and see which others came as far. Where the reading went beyond it, on the
 * side away from the middle, the room between the two is shaded and the line is solid. `y`: its height; `text`: what a reading there says, for the axis.
 */
export interface Level { readonly y: number; readonly text: string; /** The reading drawn in the pane, as its places on the screen, and the height of the middle of its scale. */ readonly xs: readonly number[]; readonly ys: readonly number[]; readonly middle: number }
/** The pointer's own height, or that of the day's reading where the two are this close: a line can then be laid on a low exactly. */
const HOLDS = 5;
export const restAt = (y: number, reading: number): number => Math.abs(y - reading) <= HOLDS ? reading : y;
export function paintLevel(ctx: CanvasRenderingContext2D, p: Palette, l: Level, pane: { readonly top: number; readonly h: number; readonly plotW: number; readonly axisX: number; readonly w: number }): void {
  const { xs, ys } = l, y = Math.round(l.y) + 0.5, low = l.y > l.middle, beyond = (q: number): boolean => low ? q > l.y + 0.25 : q < l.y - 0.25; ctx.save(); ctx.beginPath(); ctx.rect(0, pane.top + 1, pane.axisX, pane.h - 1); ctx.clip();
  if (xs.length > 1) {
    const body = new Path2D(); body.moveTo(xs[0]!, l.y); for (let i = 0; i < xs.length; i++) body.lineTo(xs[i]!, low ? Math.max(l.y, ys[i]!) : Math.min(l.y, ys[i]!)); body.lineTo(xs[xs.length - 1]!, l.y); body.closePath(); ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.26 : 0.2; ctx.fill(body);
    ctx.globalAlpha = 0.95; ctx.strokeStyle = p.text; ctx.lineWidth = 1.6; for (let i = 0; i < xs.length; i++) { if (!beyond(ys[i]!)) continue; let j = i; while (j + 1 < xs.length && beyond(ys[j + 1]!)) j++; line(ctx, xs[i]! - 0.6, y, Math.max(xs[j]!, xs[i]! + 1.2) + 0.6, y); i = j; }
  }
  ctx.globalAlpha = 0.9; ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); line(ctx, 0, y, pane.axisX, y); ctx.setLineDash([]); ctx.restore();
  // On a phone's narrow axis the figure is wider than it is, and reaches over the plot's end.
  ctx.font = BOLD; const x = Math.min(pane.axisX, pane.w - Math.ceil(ctx.measureText(l.text).width) - 9), at = clamp(l.y, pane.top + 9, pane.top + pane.h - 9); ctx.fillStyle = p.text; ctx.fillRect(x + 1, at - 8, pane.w - x - 1, 16); ctx.fillStyle = p.bg; ctx.font = BOLD; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(l.text, x + 6, at + 0.5, pane.w - x - 9);
}

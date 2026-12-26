import { tn } from '../i18n.ts';
import type { Palette } from '../theme.ts';
import type { Pass } from './ahead-marks.ts';
import { DAY } from './candles.ts';
import type { GuestRoom } from './chart.ts';
import { shareAs } from './dates.ts';
import type { ByDay, Side } from './streaks.ts';

/**
 * The pictures of a price supposed on a day to come: the way there over the chart, in the colours of whatever is asked (the Compass's zones, or how high
 * the price would stand by the signals), and for one signal the two prices on every day to come beyond which it would be among its lowest or its highest.
 */
const BOLD = '600 11px ui-sans-serif, system-ui, sans-serif', SMALL = '10px ui-sans-serif, system-ui, sans-serif', SMALL_BOLD = '600 10px ui-sans-serif, system-ui, sans-serif';
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
/** Words over a picture, on a rim of the page's own colour so that a line under them does not cut them. */
export function words(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, rim: string): void { ctx.lineJoin = 'round'; ctx.strokeStyle = rim; ctx.lineWidth = 3; ctx.globalAlpha = 0.85; ctx.strokeText(text, x, y); ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.fillText(text, x, y); }

/** A place on the way: the moment, the price, and the colour of what is read there. */
export interface WayStep { readonly t: number; readonly price: number; readonly ink: string }
export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Where its end is, to take hold of, and what it says there; and where the marks across the way are, to be pointed at. */
export interface Ring { readonly x: number; readonly y: number; readonly box: Box; readonly marks: readonly { readonly x: number; readonly y: number }[] }

/** The way to a price of a day to come, a mark across it where another range begins (`lit`: the one pointed at); at its end a ring to take hold of, and what would be read there: over it, or `under` it where something else is said above. */
export function paintWay(ctx: CanvasRenderingContext2D, r: GuestRoom, way: readonly WayStep[], passes: readonly Pass[], lit: number, said: readonly [string, string], kept: boolean, touch: boolean, under = false): Ring {
  const { p, view: v, w: pw, h: ph } = r, at = way.map(s => ({ x: v.xOf(s.t, pw), y: v.yOf(s.price, ph), ink: s.ink })), end = at[at.length - 1]!, marks = passes.map(q => ({ x: v.xOf(q.t, pw), y: v.yOf(q.price, ph) }));
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.lineJoin = ctx.lineCap = 'round';
  if (at.length > 1) {
    const all = new Path2D(); at.forEach((q, i) => { if (i) all.lineTo(q.x, q.y); else all.moveTo(q.x, q.y); }); ctx.globalAlpha = 0.85; ctx.strokeStyle = p.bg; ctx.lineWidth = 5.4; ctx.stroke(all); ctx.globalAlpha = 1; ctx.lineWidth = 2.6;
    for (let i = 1; i < at.length; i++) { ctx.strokeStyle = at[i]!.ink; line(ctx, at[i - 1]!.x, at[i - 1]!.y, at[i]!.x, at[i]!.y); }
    ctx.strokeStyle = p.text;
    marks.forEach((q, k) => { const i = Math.max(1, at.findIndex(s => s.x >= q.x)), dx = at[i]!.x - at[i - 1]!.x, dy = at[i]!.y - at[i - 1]!.y, len = Math.max(0.01, Math.hypot(dx, dy)), half = k === lit ? 8 : 5; ctx.lineWidth = k === lit ? 2.6 : 1.5; line(ctx, q.x - dy / len * half, q.y + dx / len * half, q.x + dy / len * half, q.y - dx / len * half); });
  }
  ctx.restore();
  const R = kept ? touch ? 9 : 6 : 4.5; ctx.fillStyle = p.bg; ctx.strokeStyle = end.ink; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(end.x, end.y, R, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  // What it would read there, beside its end: on the left of it where the axis is near, as it mostly is.
  ctx.font = BOLD; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const a = ctx.measureText(said[0]).width; ctx.font = SMALL; const wide = Math.max(a, ctx.measureText(said[1]).width) + 20 + (kept ? 16 : 0), tall = 34, x = clamp(end.x + 14 + wide < pw ? end.x + 14 : end.x - 14 - wide, 4, Math.max(4, pw - wide - 4)), above = end.y - tall - 10, below = end.y + 14, y = clamp(under ? below + tall < ph - 4 ? below : above : above > 4 ? above : below, 4, ph - tall - 4);
  ctx.globalAlpha = 0.96; ctx.fillStyle = p.panel; ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(wide), tall, 3); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = end.ink; ctx.fillRect(x + 1, y + 1, 4, tall - 1);
  ctx.fillStyle = p.text; ctx.font = BOLD; ctx.fillText(said[0], x + 12, y + 11.5); ctx.fillStyle = p.muted; ctx.font = SMALL; ctx.fillText(said[1], x + 12, y + 24.5); if (kept) { ctx.fillStyle = p.muted; ctx.font = BOLD; ctx.textAlign = 'center'; ctx.fillText('×', x + wide - 10, y + 11.5); ctx.textAlign = 'left'; }
  return { x: end.x, y: end.y, box: { x, y, w: wide, h: tall }, marks };
}

/** Where a kept place is, while something else is shown. */
export function paintRing(ctx: CanvasRenderingContext2D, r: GuestRoom, at: number, price: number): void { const { p, view: v } = r; ctx.save(); ctx.beginPath(); ctx.rect(0, 0, r.w, r.h); ctx.clip(); ctx.globalAlpha = 0.8; ctx.fillStyle = p.bg; ctx.strokeStyle = p.muted; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(v.xOf(at + DAY / 2, r.w), v.yOf(price, r.h), 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); ctx.restore(); }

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
    ctx.font = SMALL_BOLD; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const text = at[side], wide = ctx.measureText(text).width, left = Math.max(4, px + 9 + wide < pw - 4 ? px + 9 : px - 9 - wide), at0 = clamp(side === 'low' ? py + 13 : py - 13, 8, ph - 8);
    // On a phone they reach over the candles and what is written there: they stand on a ground of their own.
    if (r.narrow) { ctx.globalAlpha = 0.84; ctx.fillStyle = p.bg; ctx.fillRect(left - 4, at0 - 8, wide + 8, 16); ctx.globalAlpha = 1; } words(ctx, text, left, at0, p.text, p.bg);
  }
  ctx.restore();
}

/**
 * A line laid across a pane at the pointer's height: rest it on one low and see which others came as far. The room between it and the reading is shaded on the
 * side the reading was on less often, and the line is solid there; the stretch the day pointed at is in is shaded more strongly up to that day, as a bar fills.
 * At its right end stand the days the reading was over it and under it. `y`: its height; `v`: what a reading there would be, and `say`: a reading in words.
 */
export interface Level {
  readonly y: number; readonly v: number; readonly say: (v: number) => string;
  /** The reading by day (NaN: none), and as its places on the screen. */
  readonly read: ByDay; readonly xs: readonly number[]; readonly ys: readonly number[];
  /** The colour of the day's own reading, where the strip has no single one; and whether the strip has a card of its own open there. */
  readonly ink?: string; readonly carded?: boolean;
  /** Right of today the line lies on what is read at the place supposed: where that stands on the screen, for the ring that is drawn there once more over the line. */
  readonly ring?: number;
  /** The column beside a strip that has rows is free at the line's height: the counts stand there, beside the figure. */
  readonly beside?: boolean;
}
/** What the chart has counted for it: the days on either side in all, the side that is shaded, and from where to where on the screen the stretch pointed at has run so far. */
export interface Counted { readonly above: number; readonly below: number; readonly side: Side; readonly ran: readonly [number, number] | null }
/** The pointer's own height, or that of the day's reading where the two are this close: a line can then be laid on a low exactly. */
const HOLDS = 5;
export const restAt = (y: number, reading: number): number => Math.abs(y - reading) <= HOLDS ? reading : y;
/** The free column beside a pane holds the counts where it is as wide as this (px); without it they stand at the plot's own end. */
const BESIDE = 96;
export function paintLevel(ctx: CanvasRenderingContext2D, p: Palette, l: Level, c: Counted, pane: { readonly top: number; readonly h: number; readonly plotW: number; readonly axisX: number; readonly w: number; readonly free: boolean; /** What the strip's keys cover of the plot's right end, px. */ readonly keys: number }): void {
  const { xs, ys } = l, y = Math.round(l.y) + 0.5, low = c.side === 'below', beyond = (q: number): boolean => low ? q > l.y + 0.25 : q < l.y - 0.25; ctx.save(); ctx.beginPath(); ctx.rect(0, pane.top + 1, pane.axisX, pane.h - 1); ctx.clip();
  // The days over it and under it stand at its right end as a fraction's two numbers, on a ground of their own where they lie over the plot; near the pane's foot the
  // pair moves up together, and beside the strip's keys it stops before them. With a hand right of today they never lie over the plot: what the line is held against, the
  // last years above all, is what is looked at then.
  const all = c.above + c.below, rare = Math.min(c.above, c.below) / all, aside = (pane.free || l.beside === true) && pane.axisX - pane.plotW >= BESIDE, foot = Math.min(l.y + 9, pane.top + pane.h - 6), over = Math.min(l.y - 8, foot - 13), end = aside ? pane.plotW + 8 : pane.plotW - 6 - (over < pane.top + 33 ? pane.keys : 0);
  const counts = all > 0 && (aside || l.ring === undefined) ? ([[c.above, over, !low], [c.below, foot, low]] as const).map(([n, at, own]) => ({ at, own, text: `${tn(n, '{n} day', '{n} days', { n: n.toLocaleString('en-US') })} · ${shareAs(n / all, rare > 0 && rare < 0.1)}` })) : [];
  if (counts.length && !aside) { const wide = Math.max(...counts.map(q => { ctx.font = q.own ? SMALL_BOLD : SMALL; return ctx.measureText(q.text).width; })); ctx.globalAlpha = 0.86; ctx.fillStyle = p.panel; ctx.fillRect(end - wide - 4, over - 7, wide + 8, foot - over + 14); ctx.globalAlpha = 1; }
  if (xs.length > 1) {
    const body = new Path2D(); body.moveTo(xs[0]!, l.y); for (let i = 0; i < xs.length; i++) body.lineTo(xs[i]!, low ? Math.max(l.y, ys[i]!) : Math.min(l.y, ys[i]!)); body.lineTo(xs[xs.length - 1]!, l.y); body.closePath(); ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.26 : 0.2; ctx.fill(body);
    if (c.ran) { ctx.save(); ctx.beginPath(); ctx.rect(c.ran[0], pane.top, Math.max(1.5, c.ran[1] - c.ran[0]), pane.h); ctx.clip(); ctx.globalAlpha = 0.45; ctx.fill(body); ctx.restore(); }
    ctx.globalAlpha = 0.95; ctx.strokeStyle = p.text; ctx.lineWidth = 1.6; for (let i = 0; i < xs.length; i++) { if (!beyond(ys[i]!)) continue; let j = i; while (j + 1 < xs.length && beyond(ys[j + 1]!)) j++; line(ctx, xs[i]! - 0.6, y, Math.max(xs[j]!, xs[i]! + 1.2) + 0.6, y); i = j; }
  }
  ctx.globalAlpha = 0.9; ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); line(ctx, 0, y, pane.axisX, y); ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.textAlign = aside ? 'left' : 'right'; ctx.textBaseline = 'middle'; for (const q of counts) { ctx.font = q.own ? SMALL_BOLD : SMALL; words(ctx, q.text, end, q.at, q.own ? p.text : p.muted, p.panel); }
  if (l.ring !== undefined && l.ring <= pane.plotW) paintReadingRing(ctx, p, l.ring, l.y, l.ink ?? p.text);
  ctx.restore(); paintFigure(ctx, p, l.say(l.v), l.y, pane);
}
/** The figure of a height, on the scale beside it. On a phone's narrow axis it is wider than that, and reaches over the plot's end. */
export function paintFigure(ctx: CanvasRenderingContext2D, p: Palette, text: string, y: number, pane: { readonly top: number; readonly h: number; readonly axisX: number; readonly w: number }): void {
  ctx.font = BOLD; const x = Math.min(pane.axisX, pane.w - Math.ceil(ctx.measureText(text).width) - 9), at = clamp(y, pane.top + 9, pane.top + pane.h - 9); ctx.fillStyle = p.text; ctx.fillRect(x + 1, at - 8, pane.w - x - 1, 16); ctx.fillStyle = p.bg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + 6, at + 0.5, pane.w - x - 9);
}
/** The open ring at what is read on a day to come. */
export function paintReadingRing(ctx: CanvasRenderingContext2D, p: Palette, x: number, y: number, ink: string): void { ctx.fillStyle = p.panel; ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 3.6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); }

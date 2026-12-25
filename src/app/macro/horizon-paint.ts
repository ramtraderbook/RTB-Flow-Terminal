import { words, type Box } from './ahead-paint.ts';
import { DAY } from './candles.ts';
import type { GuestRoom } from './chart.ts';
import { macroPrice } from './dates.ts';
import { LINES, bendsBetween, daysAfter, pricesOn, reachIn, widest, type Fan, type HorizonFile, type Line, type Prices } from './horizon-file.ts';
import type { MacroView } from './scale.ts';

/**
 * Horizon's pictures over the chart: the fan of the two years ahead, how often such ranges held along its edge, and the line through it at the day pointed
 * at. All of it in the theme's plain ink: a range says how far, not which way, so it has neither the colour of buying nor that of selling.
 */
const BOLD = '600 10px ui-sans-serif, system-ui, sans-serif', SMALL = '10px ui-sans-serif, system-ui, sans-serif';
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** Whether two places on the picture touch, or stand closer than `gap` px side by side. */
const meet = (a: Box, b: Box, gap = 0): boolean => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h && b.y < a.y + a.h;
const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };

/** A range of the fan: the outer one, or the inner one within it. */
export type Band = 'wide' | 'narrow';
/** The range a price of a day to come lies in, or null outside them all. */
export function bandOf(p: Prices, price: number): Band | null { return price >= p.p25! && price <= p.p75! ? 'narrow' : p.p10 !== undefined && price >= p.p10 && price <= p.p90! ? 'wide' : null; }
/** The day under a place of the plot, as days after the close it is made from. */
export const dayUnder = (f: HorizonFile, v: MacroView, x: number, w: number): number => Math.floor(daysAfter(f, v.tOf(x, w)));
/** Where the close so many days on stands: in the middle of its day, as every close of the chart. */
export const xOn = (f: HorizonFile, v: MacroView, n: number, w: number): number => v.xOf(f.asOf + (n - 0.5) * DAY, w);

const FAST = 30;
/** The places of its lines on the screen. A line is straight where equal steps are equal growth; where they are equal dollars it bends a little on its way, to be seen in the first weeks alone, where it opens fastest: there it is followed day by day. */
function traces(f: HorizonFile, v: MacroView, w: number, h: number): { readonly x: readonly number[]; readonly y: Readonly<Partial<Record<Line, readonly number[]>>> } {
  const days = v.scale === 'log' ? bendsBetween(f, 0, Infinity) : [...Array(FAST).keys(), ...bendsBetween(f, FAST, Infinity)], prices = days.map(n => pricesOn(f, n)!), y: Partial<Record<Line, number[]>> = {};
  for (const k of LINES) if (f.lines[k]) y[k] = prices.map(p => clamp(v.yOf(p[k]!, h), -1e5, 1e5)); return { x: days.map(n => xOn(f, v, n, w)), y };
}
const along = (x: readonly number[], y: readonly number[]): Path2D => { const p = new Path2D(); x.forEach((q, i) => { if (i) p.lineTo(q, y[i]!); else p.moveTo(q, y[i]!); }); return p; };
function between(x: readonly number[], top: readonly number[], foot: readonly number[]): Path2D { const p = along(x, top); for (let i = x.length - 1; i >= 0; i--) p.lineTo(x[i]!, foot[i]!); p.closePath(); return p; }

/** How strongly the two ranges are inked, the inner one over the outer; and how much stronger the one pointed at is. On a day of limited trust both are paler, and their edges broken. */
const INK = { full: [0.07, 0.097], limited: [0.05, 0.06], thin: [0, 0.11], none: [0, 0] } as const, LIT = { wide: 0.15, narrow: 0.09 } as const;

/** The fan, behind the candles and all that is drawn over them. */
export function paintFan(ctx: CanvasRenderingContext2D, r: GuestRoom, f: HorizonFile): void {
  const { p, view: v, w, h } = r, { x, y } = traces(f, v, w, h), [wide, narrow] = INK[f.trust], more = p.dark ? 1.25 : 1; if (!y.p50) return; ctx.save(); ctx.lineJoin = 'round'; ctx.fillStyle = ctx.strokeStyle = p.text;
  if (y.p10) { ctx.globalAlpha = wide * more; ctx.fill(between(x, y.p90!, y.p10)); } ctx.globalAlpha = narrow * more; ctx.fill(between(x, y.p75!, y.p25!));
  // Its outer edges, a hair: the palest range would be lost on the grid's own lines.
  ctx.lineWidth = 1; if (f.trust === 'limited') ctx.setLineDash([5, 4]); for (const k of LINES) { if (k === 'p50' || !y[k]) continue; ctx.globalAlpha = f.trust === 'limited' ? 0.5 : k === 'p10' || k === 'p90' || !y.p10 ? 0.3 : 0.16; ctx.stroke(along(x, y[k])); }
  ctx.globalAlpha = 0.85; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.setLineDash([0.1, 4.4]); ctx.stroke(along(x, y.p50)); ctx.restore();
}
/** The range pointed at, brighter than the other. */
export function paintLit(ctx: CanvasRenderingContext2D, r: GuestRoom, f: HorizonFile, band: Band): void {
  const { x, y } = traces(f, r.view, r.w, r.h); if (!y.p50) return; ctx.save(); ctx.beginPath(); ctx.rect(0, 0, r.w, r.h); ctx.clip(); ctx.fillStyle = r.p.text; ctx.globalAlpha = LIT[band];
  if (band === 'narrow') ctx.fill(between(x, y.p75!, y.p25!)); else if (y.p10) { ctx.fill(between(x, y.p90!, y.p75!)); ctx.fill(between(x, y.p25!, y.p10)); } ctx.restore();
}

// ---- how often it held -----------------------------------------------------------------------------------------------------------------

/** A figure of the record at the fan's edge: where its tick stands, and its two lines, whole and short. */
export interface Mark { readonly days: number; readonly x: number; readonly y: number; readonly whole: readonly [string, string]; readonly short: readonly [string, string]; readonly wide: number; readonly narrow: number }
export interface Tag extends Mark { readonly said: readonly [string, string]; readonly box: Box }
const TALL = 24, STANDS = 7, APART = 8, CLOSE = 60;
/**
 * Which figures of the record are said, and where: over the edge, each ending at its own day, since the fan opens to the right. The farthest first,
 * which is said at every zoom; then the nearer ones, whole or in short, as each has room right of today beside those there are already, and the
 * nearest only where it is no closer to the next. `right`: where the words end at the latest, and `end`: where the picture does; `free`: the places something else stands on (the legend).
 */
export function placeMarks(marks: readonly Mark[], room: { readonly today: number; readonly right: number; readonly end?: number; readonly h: number }, free: readonly Box[] = []): Tag[] {
  const out: Tag[] = [], sorted = [...marks].sort((a, b) => b.days - a.days);
  sorted.forEach((m, i) => {
    if (m.x < 0 || m.x > (room.end ?? room.right) + 8 || (i > 0 && i === sorted.length - 1 && sorted[i - 1]!.x - m.x < CLOSE)) return;
    for (const [said, w] of [[m.whole, m.wide], [m.short, m.narrow]] as const) {
      const first = i === 0, box = { x: clamp(m.x - w, 4, Math.max(4, room.right - w)), y: clamp(m.y - STANDS - TALL, first ? 2 : -Infinity, room.h - TALL - 2), w, h: TALL };
      if (!(first && said === m.short) && (box.x < room.today || box.y < 2 || [...out.map(t => t.box), ...free].some(b => meet(box, b, APART)))) continue; out.push({ ...m, said, box }); return;
    }
  }); return out;
}
/** The record on the fan's upper edge: a tick at the day it was measured on and how many of a hundred ended inside, never without what the range aims at. Gives the places it stands on. */
export function paintRecord(ctx: CanvasRenderingContext2D, r: GuestRoom, f: HorizonFile, say: (n: number, aim: number) => { readonly whole: readonly [string, string]; readonly short: readonly [string, string] }, room: { readonly today: number; readonly right: number }, free: readonly Box[]): Box[] {
  const { p, view: v, w, h } = r; if (!f.lines.p50) return []; const { hi, of } = widest(f); ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
  const long = (s: readonly [string, string]): number => { ctx.font = BOLD; const a = ctx.measureText(s[0]).width; ctx.font = SMALL; return Math.ceil(Math.max(a, ctx.measureText(s[1]).width)); };
  const marks = f.record.rows.map((q): Mark => { const s = say(q[of], f.record[of]); return { days: q.days, x: xOn(f, v, q.days, w), y: v.yOf(pricesOn(f, q.days)![hi]!, h), ...s, wide: long(s.whole), narrow: long(s.short) }; });
  const tags = placeMarks(marks, { ...room, end: w, h }, free); for (const t of tags) {
    const x = Math.round(t.x) + 0.5, end = t.box.x + t.box.w; ctx.strokeStyle = p.text; ctx.globalAlpha = 0.8; ctx.lineWidth = 1; line(ctx, x, t.y, x, t.y - STANDS + 2); ctx.globalAlpha = 1;
    ctx.font = BOLD; words(ctx, t.said[0], end, t.box.y + 6, p.text, p.bg); ctx.font = SMALL; words(ctx, t.said[1], end, t.box.y + 18, p.muted, p.bg);
  }
  ctx.restore(); return tags.map(t => t.box);
}

// ---- at the day pointed at -------------------------------------------------------------------------------------------------------------

/** Two prices closer than this (px) are not both written beside the line; the edges of the outer range come first, then the middle. */
const LEAST = 14, FIRST: readonly Line[] = ['p10', 'p90', 'p50', 'p25', 'p75'];
/** Which of the lines have their price written: `y` by line. */
export function pricesSaid(y: Readonly<Partial<Record<Line, number>>>, h: number): Line[] { const out: Line[] = []; for (const k of FIRST) { const q = y[k]; if (q !== undefined && q > 6 && q < h - 6 && out.every(o => Math.abs(y[o]! - q) >= LEAST)) out.push(k); } return out; }
/** A price as the fan has it: three figures. */
export const three = (p: number): number => Number(p.toPrecision(3));
/**
 * A line up through the fan at a day, with a tick where it meets each of the five and its price beside it: on the side where fewer of them would stand
 * on something said already (`taken`: a price supposed there, the record), and none that would.
 */
export function paintPlumb(ctx: CanvasRenderingContext2D, r: GuestRoom, f: HorizonFile, n: number, at: number, taken: readonly Box[]): void {
  const { p, view: v, w, h } = r, prices = pricesOn(f, n); if (!prices) return; const y: Partial<Record<Line, number>> = {}, x = Math.round(at) + 0.5, { lo, hi } = widest(f);
  // The day is as wide as the zoom makes it: the ticks stand where the lines are under the pointer, and say the day's own prices.
  const there = pricesOn(f, clamp(daysAfter(f, v.tOf(at, w)) - 0.5, 0, reachIn(f)))!; for (const k of LINES) if (there[k]) y[k] = v.yOf(there[k], h);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; line(ctx, x, y[hi]!, x, y[lo]!); ctx.lineWidth = 1.6; ctx.globalAlpha = 1; for (const k of LINES) if (y[k] !== undefined) line(ctx, x - 4, y[k], x + 4, y[k]);
  ctx.font = BOLD; ctx.textBaseline = 'middle'; const said = pricesSaid(y, h).map(k => ({ text: macroPrice(three(prices[k]!)), y: y[k]! })), wide = Math.max(0, ...said.map(s => ctx.measureText(s.text).width));
  const box = (right: boolean, q: number): Box => ({ x: right ? x + 8 : x - 8 - wide, y: q - 7, w: wide, h: 14 }), clear = (right: boolean): typeof said => said.filter(s => !taken.some(b => meet(box(right, s.y), b, 2))), fits = (right: boolean): boolean => right ? x + 8 + wide < w - 2 : x - 8 - wide > 2;
  const a = clear(true), b = clear(false), right = !fits(false) || (fits(true) && a.length >= b.length); ctx.textAlign = right ? 'left' : 'right'; for (const s of right ? a : b) words(ctx, s.text, right ? x + 8 : x - 8, s.y, p.text, p.bg); ctx.restore();
}

// ---- small, for its key in the bar -----------------------------------------------------------------------------------------------------

const SMALL_STEPS = 24;
/** The fan as paths on a window `w` by `h`, as high as it is wide open: its ranges, its middle, and the price it starts from. */
export function fanPaths(f: Fan, w: number, h: number, pad = 2): { readonly wide: string; readonly narrow: string; readonly mid: string; readonly now: number } | null {
  if (!f.lines.p50) return null; const days = Array.from({ length: SMALL_STEPS + 1 }, (_, i) => reachIn(f) * i / SMALL_STEPS), at = days.map(n => pricesOn(f, n)!), all = at.flatMap(p => Object.values(p)), lo = Math.log(Math.min(...all)), hi = Math.log(Math.max(...all)), span = Math.max(0.05, hi - lo), mid = (hi + lo) / 2;
  const x = (i: number): string => (i / SMALL_STEPS * w).toFixed(1), y = (p: number): number => h / 2 - (Math.log(p) - mid) / span * (h - 2 * pad), run = (k: Line, back = false): string => (back ? at.map((_, i) => SMALL_STEPS - i) : at.map((_, i) => i)).map(i => `${x(i)} ${y(at[i]![k]!).toFixed(2)}`).join('L'), band = (a: Line, b: Line): string => `M${run(a)}L${run(b, true)}Z`;
  return { wide: f.lines.p10 ? band('p90', 'p10') : '', narrow: band('p75', 'p25'), mid: `M${run('p50')}`, now: Number(y(f.close).toFixed(2)) };
}

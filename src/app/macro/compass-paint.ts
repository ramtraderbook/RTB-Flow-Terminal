import type { Palette } from '../theme.ts';
import { words } from './ahead-paint.ts';
import { DAY } from './candles.ts';
import type { GuestRoom, StripRoom } from './chart.ts';
import { ENTERS, SIGNALS, zoneOf, type Compass, type Crest, type Signal, type Standing, type Step } from './compass-file.ts';

/**
 * The Compass's pictures. One ruler makes them all: the seven zones on a scale where equal steps are equal growth, from a little under the lowest
 * level to a little over the highest. The strip under the price is that ruler laid along the days, the one beside the price axis is the same at
 * tonight's prices, and the gauge in the bar has it for a scale. Colour says how high a reading is and nothing else; ink is for the signals: their marks,
 * how long each held, and the days beyond their levels.
 */
export type ZoneInks = readonly string[];
/** From the lowest zone to the highest, the stronger the further from balance; on a colour-blind safe theme from blue to orange. */
const DARK = ['#00f5aa', '#00b880', '#3d8f86', '#5ab4ff', '#ffa628', '#ff525c', '#c2183c'], LIGHT = ['#00553e', '#08875c', '#58a698', '#2f7fd8', '#c67d08', '#dd3b46', '#8a1026'];
const SAFE_DARK = ['#8fdcff', '#2f9fe8', '#3b6ea3', '#a9b4c0', '#f0d58a', '#ff9320', '#d4470f'], SAFE_LIGHT = ['#0b3f7a', '#1f6fc4', '#6fa3d6', '#7a828c', '#c9962b', '#d95f00', '#8f3500'];
export const zoneInks = (p: Palette): ZoneInks => p.colourSafe ? (p.dark ? SAFE_DARK : SAFE_LIGHT) : p.dark ? DARK : LIGHT;

/** How far the ruler reaches under its lowest level and over its highest: room at the foot, where readings have gone each time; over the top only the first years did. */
const LOW = 0.51, HIGH = 1.19;
/** The readings at the two ends of the ruler. */
export const rulerEnds = (levels: readonly number[]): readonly [number, number] => [levels[0]! * LOW, levels[levels.length - 1]! * HIGH];
/** Where a reading stands on it, 0 at the foot to 1 at the top; one beyond an end stands at that end. */
export function placeOf(m: number, levels: readonly number[]): number { const [lo, hi] = rulerEnds(levels); return Math.min(1, Math.max(0, Math.log(m / lo) / Math.log(hi / lo))); }
/** A reading as it is written: ×0.44, ×1.35, ×30.9. */
export const readingText = (m: number): string => !(m > 0) ? '–' : `×${m.toFixed(m >= 9.995 ? 1 : 2)}`;

const FONT = '11px ui-sans-serif, system-ui, sans-serif', BOLD = '600 11px ui-sans-serif, system-ui, sans-serif', SMALL = '10px ui-sans-serif, system-ui, sans-serif', SMALL_BOLD = '600 10px ui-sans-serif, system-ui, sans-serif';
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };

/** The levels a signal is given at, by its place among the six. */
export const DOOR: Readonly<Record<Signal, number>> = { deep: 0, value: 1, risk: 4, extreme: 5 };
const HEAD = 20, FOOT = 6;
/** The strip's own scale. */
export function stripY(r: Pick<StripRoom, 'top' | 'h'>, levels: readonly number[]): (m: number) => number { const head = r.top + HEAD, foot = r.top + r.h - FOOT; return m => foot - placeOf(m, levels) * (foot - head); }
/** The reading a height in the strip stands for. */
export function stripM(r: Pick<StripRoom, 'top' | 'h'>, levels: readonly number[]): (y: number) => number { const head = r.top + HEAD, foot = r.top + r.h - FOOT, [lo, hi] = rulerEnds(levels); return y => lo * (hi / lo) ** clamp((foot - y) / (foot - head), 0, 1); }
const dayX = (r: StripRoom, d: number): number => r.view.xOf(r.days.from + (d + 0.5) * DAY, r.plotW);

/** Draw a line in the colour of the zone it is in, changing exactly where the zones meet; only the zones between its lowest and its highest reading. */
function strokeZones(ctx: CanvasRenderingContext2D, path: Path2D, inks: ZoneInks, y: (m: number) => number, levels: readonly number[], x0: number, x1: number, top: number, foot: number, [low, high]: readonly [number, number]): void {
  for (let z = zoneOf(low, levels); z <= zoneOf(high, levels); z++) {
    const a = z === 6 ? top : y(levels[z]!), b = z === 0 ? foot : y(levels[z - 1]!); ctx.save(); ctx.beginPath(); ctx.rect(x0, a, x1 - x0, b - a); ctx.clip(); ctx.strokeStyle = inks[z]!; ctx.stroke(path); ctx.restore();
  }
}

/** The lowest and the highest reading of a way. */
const reach = (way: readonly { readonly m: number }[]): readonly [number, number] => way.reduce<[number, number]>(([a, b], s) => [Math.min(a, s.m), Math.max(b, s.m)], [Infinity, 0]);

/** Where a signal's mark stands: on its level, the outer two a little beyond it, so that two that came together stand apart. */
export const pegY = (s: Signal, levels: readonly number[], y: (m: number) => number): number => y(levels[DOOR[s]]!) + (s === 'deep' ? 3 : s === 'extreme' ? -2 : 0);
/** What stands in the strip beside the line: how far the reading went between two halvings, the days each signal held, and since when no risk signal came. */
export interface StripWords { readonly crests: readonly Crest[]; readonly held: readonly (readonly (readonly [number, number])[])[]; readonly quiet: { readonly day: number; readonly text: string } | null }
/**
 * The strip: the reading of every day on a scale that never changes with the window, so that a height means the same on every day. A signal is a mark
 * on the level the reading went through, a disc for the first of each side and a diamond for the outer one, hollow before the day its rule was written.
 * From it the level is a solid line for as long as the signal held, and dashed again once the next entry would give another. The space between a level
 * and the reading beyond it is shaded.
 */
export function paintStrip(ctx: CanvasRenderingContext2D, r: StripRoom, c: Compass, said: StripWords): void {
  const { p, view: v, plotW: pw, days, top, h } = r, { levels } = c.file, inks = zoneInks(p), y = stripY(r, levels), foot = top + h, hi = rulerEnds(levels)[1];
  const step = Math.max(1, Math.floor(0.8 * (v.t1 - v.t0) / DAY / pw)), a = clamp(Math.floor((v.t0 - days.from) / DAY) - step, 0, days.n), b = clamp(Math.ceil((v.t1 - days.from) / DAY) + step, 0, c.last + 1), on: number[] = [];
  for (let i = a - a % step; i < b; i += step) if (c.reading[i]! > 0) on.push(i); if (b > 0 && c.reading[b - 1]! > 0 && on[on.length - 1] !== b - 1) on.push(b - 1);
  ctx.save(); ctx.beginPath(); ctx.rect(0, top + 1, pw, h - 1); ctx.clip(); ctx.lineWidth = 1; ctx.strokeStyle = p.muted;
  for (const m of [levels[0]!, levels[1]!, levels[4]!, levels[5]!]) { const q = Math.round(y(m)) + 0.5; ctx.globalAlpha = 0.5; ctx.setLineDash([2, 4]); line(ctx, 0, q, pw, q); }
  ctx.setLineDash([]); ctx.globalAlpha = 0.55; const even = Math.round(y(1)) + 0.5; line(ctx, 0, even, pw, even); ctx.globalAlpha = 1;
  if (on.length > 1) {
    const x = on.map(d => dayX(r, d)), at = on.map(d => y(c.reading[d]!));
    // Fainter before the day the curve behind the balance was public as it is now: what it said then nobody could read.
    const born = clamp(dayX(r, c.curveSince), 0, pw); ctx.lineJoin = 'round';
    for (const [x0, x1, alpha] of [[0, born, 0.45], [born, pw, 1]] as const) {
      if (x1 <= x0) continue;
      // The days of this part and one beyond each end, and how low and high they read: a level or a zone that none of them comes to is not drawn.
      let i0 = 0, i1 = x.length - 1; while (i0 < i1 && x[i0 + 1]! <= x0) i0++; while (i1 > i0 && x[i1 - 1]! >= x1) i1--; if (i1 === i0) continue;
      let least = Infinity, most = 0; const path = new Path2D(); path.moveTo(x[i0]!, at[i0]!); for (let i = i0; i <= i1; i++) { const m = c.reading[on[i]!]!; if (m < least) least = m; if (m > most) most = m; if (i > i0) path.lineTo(x[i]!, at[i]!); }
      const pool = (level: number, low: boolean): void => {
        if (low ? least >= level : most <= level) return; const door = y(level), body = new Path2D(); body.moveTo(x[i0]!, door); for (let i = i0; i <= i1; i++) body.lineTo(x[i]!, low ? Math.max(door, at[i]!) : Math.min(door, at[i]!)); body.lineTo(x[i1]!, door); body.closePath(); ctx.fillStyle = p.text; ctx.globalAlpha = 0.1 * alpha; ctx.fill(body);
      };
      ctx.save(); ctx.beginPath(); ctx.rect(x0, top, x1 - x0, h); ctx.clip(); pool(levels[1]!, true); pool(levels[0]!, true); pool(levels[4]!, false); pool(levels[5]!, false);
      ctx.globalAlpha = 0.72 * alpha; ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; SIGNALS.forEach((s, k) => { const q = Math.round(y(levels[DOOR[s]]!)) + 0.5; for (const [from, to] of said.held[k]!) { const h0 = Math.max(x0, dayX(r, from)), h1 = Math.min(x1, dayX(r, to)); if (h1 > h0) line(ctx, h0, q, h1, q); } });
      ctx.globalAlpha = 0.8 * alpha; ctx.strokeStyle = p.panel; ctx.lineWidth = 4.4; ctx.stroke(path); ctx.globalAlpha = alpha; ctx.lineWidth = 2; strokeZones(ctx, path, inks, y, levels, x0, x1, top, foot, [least, most]); ctx.restore();
    }
    // A reading past the ruler's top runs along it, broken: how far it went stands beside it.
    ctx.strokeStyle = p.panel; ctx.lineWidth = 2.6; ctx.setLineDash([2, 3]); for (let i = 1; i < on.length; i++) if (c.reading[on[i]!]! > hi && c.reading[on[i - 1]!]! > hi) line(ctx, x[i - 1]!, at[i]!, x[i]!, at[i]!); ctx.setLineDash([]);
    if (born > 0 && born < pw && c.reading[c.curveSince]! > 0) { ctx.fillStyle = p.panel; ctx.strokeStyle = inks[zoneOf(c.reading[c.curveSince]!, levels)]!; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(born, y(c.reading[c.curveSince]!), 3, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); }
  }
  ctx.font = SMALL; ctx.textBaseline = 'middle';
  for (const m of c.marks) if (m.kind !== 'up' && m.kind !== 'down') paintPeg(ctx, dayX(r, m.day), pegY(m.kind, levels, y), m.known, p, r.narrow ? 2.6 : 3.1, m.kind === 'deep' || m.kind === 'extreme');
  // The great highs of the reading over it (at the top, where there is no room over it, beside the hill once it has come down), its lows over the level they lay under.
  let right = -Infinity; ctx.font = SMALL_BOLD; const under = top + HEAD + 5, numbers: (readonly [number, number, number])[] = [];
  for (const q of said.crests) {
    if (!q.high && r.narrow) continue; const over = q.high && y(q.m) - 13 < top + HEAD - 2; let d = q.day; if (over) while (d < c.last && !(y(c.reading[d]!) > under + 7)) d++;
    const x = dayX(r, d), text = readingText(q.m).slice(1), wide = ctx.measureText(text).width, left = over ? x + 5 : x - wide / 2; if (x < 0 || left < 2 || left + wide > pw - 2 || left < right + 4) continue;
    right = left + wide; const row = over ? under : q.high ? y(q.m) - 8 : y(levels[1]!) - 8; numbers.push([left, right, row]); ctx.textAlign = 'left'; words(ctx, text, left, row, p.text, p.panel);
  }
  // Since when no risk signal came, between the two risk levels: after a high's number that stands in its way, and not at all where there is no room left.
  if (said.quiet) {
    ctx.font = SMALL; const row = (y(levels[4]!) + y(levels[5]!)) / 2, wide = ctx.measureText(said.quiet.text).width; let x = dayX(r, said.quiet.day) + 12;
    for (const [from, to, at] of numbers) if (Math.abs(at - row) < 11 && from < x + wide + 6 && to > x - 6) x = to + 8;
    if (x > 0 && x + wide < pw - 8) { ctx.textAlign = 'left'; words(ctx, said.quiet.text, x, row, p.muted, p.panel); }
  }
  ctx.restore();
  // The scale itself, as every strip has it at its right.
  ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = p.muted; const taken: number[] = [];
  for (const m of [1, levels[0]!, levels[4]!, levels[5]!, levels[1]!]) { const q = y(m); if (taken.some(o => Math.abs(o - q) < 11)) continue; taken.push(q); ctx.fillText(`×${Number(m.toPrecision(2))}`, r.axisX + (r.narrow ? 4 : 6), q); }
}
export function paintPeg(ctx: CanvasRenderingContext2D, x: number, y: number, known: boolean, p: Palette, size: number, outer: boolean): void {
  const shape = (s: number): void => { ctx.beginPath(); if (outer) { const a = s * 1.32; ctx.moveTo(x, y - a); ctx.lineTo(x + a, y); ctx.lineTo(x, y + a); ctx.lineTo(x - a, y); ctx.closePath(); } else ctx.arc(x, y, s, 0, 2 * Math.PI); };
  ctx.lineJoin = 'miter'; ctx.fillStyle = p.panel; shape(size + 1.6); ctx.fill(); ctx.fillStyle = known ? p.text : p.panel; ctx.strokeStyle = p.text; ctx.lineWidth = 1.4; shape(size); ctx.fill(); ctx.stroke();
}

/**
 * One of the four signals beside the strip, at the end of its level. Its lamp: lit while the signal it gave holds, half lit where it has to be let go
 * of first before it can come again, a ring where the next entry gives it. Then the price it waits for.
 */
export interface DoorRow { readonly signal: Signal; readonly name: string; readonly text: string; readonly standing: Standing }
/** Where the rows stand: in the column beside the strip, or in the room after today where that column is closed; null where neither has room. */
export function bayOf(r: StripRoom, last: number): readonly [number, number] | null { if (r.axisX - r.plotW >= 100) return [r.plotW, r.axisX]; const x = dayX(r, last) + 16; return !r.narrow && x > 0 && r.plotW - x >= 140 ? [Math.max(x, r.plotW - 170), r.plotW] : null; }
/** The height of each row: at its level, moved apart where two levels lie too close for their words. */
export function rowsY(r: StripRoom, levels: readonly number[]): Readonly<Record<Signal, number>> {
  const y = stripY(r, levels), step = 15, foot = r.top + r.h - 9, deep = Math.min(foot, y(levels[0]!) + 3), value = Math.min(deep - step, y(levels[1]!)), extreme = Math.max(r.top + 12, y(levels[5]!) - 2), risk = Math.max(extreme + step, y(levels[4]!)); return { deep, value, risk, extreme };
}
export function paintRows(ctx: CanvasRenderingContext2D, r: StripRoom, levels: readonly number[], [x0, x1]: readonly [number, number], rows: readonly DoorRow[], under: Signal | null): void {
  const { p } = r, y = stripY(r, levels), at = rowsY(r, levels), inks = zoneInks(p); ctx.textBaseline = 'middle'; if (x1 <= r.plotW) { ctx.globalAlpha = 0.9; ctx.fillStyle = p.panel; ctx.fillRect(x0, r.top + 1, x1 - x0, r.h - 1); ctx.globalAlpha = 1; }
  for (const q of rows) {
    const yy = at[q.signal], level = y(levels[DOOR[q.signal]]!), ink = inks[ENTERS[q.signal]]!; if (q.signal === under) { ctx.globalAlpha = 0.09; ctx.fillStyle = p.text; ctx.fillRect(x0 + 1, yy - 7.5, x1 - x0 - 2, 15); ctx.globalAlpha = 1; }
    // The level itself runs on into its row.
    ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x0, Math.round(level) + 0.5); ctx.lineTo(x0 + 5, Math.round(yy) + 0.5); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    const lit = q.standing === 'active', half = q.standing !== 'ready' && !lit; ctx.lineWidth = 1.3; ctx.strokeStyle = lit || half ? ink : p.muted; ctx.beginPath(); ctx.arc(x0 + 11, yy, 3.5, 0, 2 * Math.PI); if (lit) { ctx.fillStyle = ink; ctx.fill(); } ctx.stroke(); if (half) { ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x0 + 11, yy, 3.5, 0, Math.PI); ctx.fill(); }
    ctx.textAlign = 'right'; ctx.font = SMALL; const wide = ctx.measureText(q.text).width; ctx.fillStyle = q.signal === under ? p.text : p.muted; ctx.fillText(q.text, x1 - 8, yy + 0.5); ctx.textAlign = 'left'; ctx.font = SMALL_BOLD; ctx.fillStyle = p.text; ctx.fillText(q.name, x0 + 19, yy + 0.5, Math.max(20, x1 - x0 - 31 - wide));
  }
}

/**
 * What follows the pointer in the strip: the day's reading, or one only supposed, and the way there where one is drawn. With none the line runs on past
 * today as it would if the price stood still (`still`), and says so: it is the line a hand in the room over it bends.
 */
export interface StripNow { readonly day: number; readonly m: number; readonly head: readonly { readonly text: string; readonly quiet?: boolean }[]; readonly way: readonly Step[] | null; readonly supposed: boolean; readonly still: { readonly way: readonly Step[]; readonly text: string } | null }
export function paintStripOver(ctx: CanvasRenderingContext2D, r: StripRoom, c: Compass, now: StripNow): void {
  const { p, plotW: pw, top } = r, { levels } = c.file, inks = zoneInks(p), y = stripY(r, levels), zone = zoneOf(now.m, levels), { supposed } = now; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  let x = 17, wide = 0; ctx.font = BOLD; for (const q of now.head) { ctx.font = q.quiet ? FONT : BOLD; wide += ctx.measureText(q.text).width + 7; } ctx.globalAlpha = 0.86; ctx.fillStyle = p.panel; ctx.fillRect(4, top + 4, Math.min(pw - 8, wide + 14), 14); ctx.globalAlpha = 1;
  if (now.m > 0) { ctx.fillStyle = ctx.strokeStyle = inks[zone]!; if (supposed) { ctx.lineWidth = 1.4; ctx.setLineDash([2, 1.5]); ctx.strokeRect(6.7, top + 7.7, 6.6, 6.6); ctx.setLineDash([]); } else ctx.fillRect(6, top + 7, 8, 8); }
  for (const q of now.head) { ctx.font = q.quiet ? FONT : BOLD; ctx.fillStyle = q.quiet ? p.muted : p.text; ctx.fillText(q.text, x, top + 5.5); x += ctx.measureText(q.text).width + 7; }
  if (!(now.m > 0)) return; ctx.save(); ctx.beginPath(); ctx.rect(0, top + 1, pw, r.h - 1); ctx.clip();
  const dot = (cx: number, m: number, open: boolean): void => { ctx.fillStyle = open ? p.panel : inks[zoneOf(m, levels)]!; ctx.strokeStyle = open ? inks[zoneOf(m, levels)]! : p.panel; ctx.lineWidth = open ? 2 : 1.6; ctx.beginPath(); ctx.arc(cx, y(m), open ? 3.6 : 4, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); };
  const at = (s: Step): number => dayX(r, c.asOf + s.days);
  if (!now.way && now.still && now.still.way.length > 1 && dayX(r, c.last) < pw) {
    const { way, text } = now.still, end = way[way.length - 1]!, path = new Path2D(); way.forEach((s, i) => { if (i) path.lineTo(at(s), y(s.m)); else path.moveTo(at(s), y(s.m)); });
    ctx.globalAlpha = 0.8; ctx.lineWidth = 1.7; ctx.setLineDash([1.5, 3.5]); strokeZones(ctx, path, inks, y, levels, 0, pw, top, top + r.h, reach(way)); ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.font = SMALL; ctx.textBaseline = 'middle'; const wide = ctx.measureText(text).width, right = Math.min(pw - 6, at(end)); if (right - wide > dayX(r, c.last) + 8) words(ctx, text, right - wide, Math.min(y(end.m) + 11, top + r.h - 6), p.muted, p.panel);
  }
  if (now.way) {
    const last = now.way[now.way.length - 1]!, x0 = dayX(r, c.last), path = new Path2D(); path.moveTo(x0, y(c.reading[c.last]!)); for (const s of now.way) path.lineTo(at(s), y(s.m));
    ctx.lineWidth = 2; ctx.setLineDash([2.5, 3]); strokeZones(ctx, path, inks, y, levels, 0, pw, top, top + r.h, reach([{ m: c.reading[c.last]! }, ...now.way])); ctx.setLineDash([]); dot(x0, c.reading[c.last]!, false); dot(at(last), last.m, true);
  }
  if (!supposed) dot(dayX(r, now.day), now.m, now.day > c.asOf);
  ctx.restore();
}

/** The ruler beside the price axis: the closes at which the zones meet, and a tick at balance. It keeps this much of the column there for itself. */
export const RULER_ROOM = 9;
export function paintRuler(ctx: CanvasRenderingContext2D, r: GuestRoom, edges: readonly number[], balance: number, supposed: boolean): void {
  const w = r.narrow ? 5 : 6, x = r.axisX - w - 1, { p, view: v, h } = r, inks = zoneInks(p), ends = [edges[0]! * LOW, ...edges, edges[5]! * HIGH], y = (q: number): number => v.yOf(q, h), top = y(ends[7]!), foot = y(ends[0]!); if (foot < 0 || top > h) return;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, r.axisX, h); ctx.clip(); ctx.fillStyle = p.panel; ctx.fillRect(x - 1.5, top - 1.5, w + 3, foot - top + 3);
  for (let z = 0; z < 7; z++) { const a = y(ends[z + 1]!), b = y(ends[z]!); ctx.fillStyle = inks[z]!; ctx.fillRect(x, a + (z < 6 ? 0.5 : 0), w, Math.max(0.6, b - a - 1)); }
  const even = y(balance); ctx.fillStyle = p.text; ctx.fillRect(x - 4, even - 0.75, w + 4, 1.5);
  if (supposed) { ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.setLineDash([2, 2]); ctx.strokeRect(x - 1.5, top - 1.5, w + 2.5, foot - top + 3); }
  ctx.restore();
}

/** A price a row beside the strip speaks of, across the chart: where a close tonight would do it. */
export function paintDoor(ctx: CanvasRenderingContext2D, r: GuestRoom, price: number, zone: number, text: string): void {
  const { p, view: v, h } = r, y = Math.round(v.yOf(price, h)) + 0.5, ink = zoneInks(p)[zone]!; if (y < 0 || y > h) return; ctx.save(); ctx.beginPath(); ctx.rect(0, 0, r.axisX, h); ctx.clip(); ctx.strokeStyle = p.bg; ctx.globalAlpha = 0.7; ctx.lineWidth = 3.4; line(ctx, 0, y, r.axisX, y);
  ctx.globalAlpha = 1; ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]); line(ctx, 0, y, r.axisX, y); ctx.setLineDash([]); ctx.font = BOLD; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; words(ctx, text, r.w - 8, y > 22 ? y - 6 : y + 15, p.text, p.bg); ctx.textAlign = 'left'; ctx.restore();
}

/** The days of the outer zones shaded behind the candles, the outermost the stronger. */
const SHADE: readonly number[] = [0.2, 0.1, 0, 0, 0, 0.1, 0.2];
export function paintStripes(ctx: CanvasRenderingContext2D, r: GuestRoom, c: Compass): void {
  const { p, view: v, w, h, days } = r, inks = zoneInks(p), { levels } = c.file, a = clamp(Math.floor((v.t0 - days.from) / DAY), 0, days.n), b = clamp(Math.ceil((v.t1 - days.from) / DAY), 0, c.last + 1), x = (d: number): number => v.xOf(days.from + d * DAY, w);
  for (let d = a; d < b;) { const m = c.reading[d]!, z = m > 0 ? zoneOf(m, levels) : 3; let e = d + 1; while (e < b && (c.reading[e]! > 0 ? zoneOf(c.reading[e]!, levels) : 3) === z) e++; if (SHADE[z]) { ctx.globalAlpha = SHADE[z]! * (d < c.curveSince ? 0.6 : 1); ctx.fillStyle = inks[z]!; ctx.fillRect(x(d), 0, Math.max(0.7, x(e) - x(d)), h); } d = e; }
  ctx.globalAlpha = 1;
}
/** Where the reading stood over the four years before each day, as prices: nine tenths of those days between the outer pair, half of them between the inner. */
export function paintRails(ctx: CanvasRenderingContext2D, r: GuestRoom, c: Compass, rails: readonly Float64Array[]): void {
  const { p, view: v, w, h, days } = r, n = rails.length, step = Math.max(1, Math.floor((v.t1 - v.t0) / DAY / w)), a = clamp(Math.floor((v.t0 - days.from) / DAY) - step, 0, days.n), b = clamp(Math.ceil((v.t1 - days.from) / DAY) + step, 0, c.last + 1), on: number[] = [];
  for (let d = a - a % step; d < b; d += step) if (rails[0]![d]! > 0) on.push(d); if (on.length < 2) return; const x = on.map(d => v.xOf(days.from + (d + 0.5) * DAY, w)), y = (rail: Float64Array): number[] => on.map(d => v.yOf(rail[d]!, h));
  ctx.lineWidth = 1; ctx.strokeStyle = ctx.fillStyle = p.text;
  for (let k = 0; k < n >> 1; k++) {
    const lo = y(rails[k]!), hi = y(rails[n - 1 - k]!); ctx.beginPath(); x.forEach((q, i) => { if (i) ctx.lineTo(q, hi[i]!); else ctx.moveTo(q, hi[i]!); }); for (let i = x.length - 1; i >= 0; i--) ctx.lineTo(x[i]!, lo[i]!); ctx.closePath(); ctx.globalAlpha = p.dark ? 0.05 : 0.045; ctx.fill();
    ctx.globalAlpha = 0.34; for (const row of [lo, hi]) { ctx.beginPath(); x.forEach((q, i) => { if (i) ctx.lineTo(q, row[i]!); else ctx.moveTo(q, row[i]!); }); ctx.stroke(); }
  }
  if (n % 2) { const mid = y(rails[n >> 1]!); ctx.globalAlpha = 0.5; ctx.setLineDash([5, 4]); ctx.beginPath(); x.forEach((q, i) => { if (i) ctx.lineTo(q, mid[i]!); else ctx.moveTo(q, mid[i]!); }); ctx.stroke(); ctx.setLineDash([]); }
  ctx.globalAlpha = 1;
}
/** Where the zones meet on a dial, 0 at its left end to 1 at its right. */
export const dialShares = (levels: readonly number[]): number[] => levels.map(m => placeOf(m, levels));

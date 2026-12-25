import { t } from '../../i18n.ts';
import type { Palette } from '../../theme.ts';
import { LOSS, PROFIT } from '../scale.ts';
import type { Coin, Truth } from './truth.ts';
import type { Column, Mark, Stretch, Tone } from './types.ts';

/**
 * What a scene of the course draws on the chart: lines, rings, coins with their stickers, a hundred coins where they last moved, a strip of the coins at a
 * loss. Each is drawn anew with every picture, so it stays on its day and price while the window moves. Words keep clear of one another and of the price:
 * each looks for the place beside its point where it covers least, and keeps it.
 */
export interface Box { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; /** A line: words may stand on it where all other places are worse. */ readonly thin?: boolean }
export interface Room {
  readonly g: CanvasRenderingContext2D; readonly p: Palette; readonly T: Truth;
  /** The plot, and whether it is a phone's. */
  readonly w: number; readonly h: number; readonly narrow: boolean;
  x(day: number): number; y(price: number): number;
  /** Where the price's part of the plot ends: at the top of a strip under it, or at the plot's foot. The price axis: where it begins, and how wide it is. */
  readonly foot: number; readonly axisX: number; readonly axisW: number;
  /** The last day on the chart: it moves on while a stretch is uncovered. */
  readonly last: number;
  /** The words there are already, and which place each has, so that none jumps while the chart moves. */
  readonly taken: Box[]; readonly sides: Map<string, number>; readonly moving: boolean;
  /** Where the price runs, in every column of px. */
  readonly run: Run;
}
/** How high and how low a line reaches in each column of px. */
export interface Run { readonly top: Float32Array; readonly foot: Float32Array }
export function runOf(w: number, n: number, at: (i: number) => readonly [number, number]): Run {
  const run: Run = { top: new Float32Array(Math.max(0, Math.ceil(w)) + 1).fill(Infinity), foot: new Float32Array(Math.max(0, Math.ceil(w)) + 1).fill(-Infinity) }; let [x0, y0] = n ? at(0) : [0, 0];
  for (let i = 1; i < n; i++) {
    const [x1, y1] = at(i); if (x1 >= 0 && x0 <= w) for (let c = Math.max(0, Math.floor(x0)); c <= Math.min(w, x1); c++) { const a = y0 + (y1 - y0) * clamp((c - x0) / (x1 - x0 || 1), 0, 1), b = y0 + (y1 - y0) * clamp((c + 1 - x0) / (x1 - x0 || 1), 0, 1); run.top[c] = Math.min(run.top[c]!, a, b); run.foot[c] = Math.max(run.foot[c]!, a, b); }
    x0 = x1; y0 = y1;
  } return run;
}
type Of<K extends Mark['k']> = Extract<Mark, { k: K }>;

const BOLD = '600 12px ui-sans-serif, system-ui, sans-serif', SMALL = '600 11px ui-sans-serif, system-ui, sans-serif', PLATE = 22, ROW = 16;
/** The share of the plot a strip under the price takes, with its caption; and where the strip is what is looked at. */
export const STRIP = 0.27, TALL = 0.47;
/** What a tone is written in, and what it is filled with. The person's own things and what is asked about wear the colour of the page's controls. */
export const ink = (p: Palette, tone: Tone = 'plain'): string => tone === 'loss' ? (p.dark ? '#c084fc' : '#7e22ce') : tone === 'profit' ? (p.dark ? '#2dd4bf' : '#0f766e') : tone === 'accent' ? p.ui : p.text;
export const fill = (p: Palette, tone: Tone = 'plain'): string => tone === 'loss' ? LOSS : tone === 'profit' ? PROFIT : tone === 'accent' ? p.ui : p.text;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export type Side = 'up' | 'down' | 'right' | 'left';
/** Words on a plate beside a point (or beside the first of several that will do), on the side where they cover least of other words and of the price; further away where no side is free, and then with a line to their point (`tie`). `rings`: how far out they may go. */
export function words(r: Room, text: string, x: number | readonly (number | Spot)[], y: number, o: { readonly tone?: Tone | undefined; readonly off?: number; readonly sides?: readonly Side[]; readonly key?: string; readonly tie?: boolean; readonly rings?: number } = {}): Box {
  const { g } = r, off = o.off ?? 12, sides = o.sides ?? ['up', 'down', 'right', 'left'], key = o.key ?? text; g.save(); g.font = BOLD; const rows = wrapped(g, text, r.w - 24), w = Math.ceil(Math.max(...rows.map(q => g.measureText(q).width))) + 14, h = PLATE + ROW * (rows.length - 1);
  const places: readonly Spot[] = typeof x === 'number' ? [{ x, y }] : x.map(q => typeof q === 'number' ? { x: q, y } : q), each = sides.length * places.length, most = each * (o.rings ?? 5);
  const spot = (i: number): Box => {
    const side = sides[i % sides.length]!, { x, y } = places[Math.floor(i % each / sides.length)]!, far = off + Math.floor(i / each) * (h + 3), up = side === 'up' || side === 'down';
    const x0 = clamp(up ? x - w / 2 : side === 'right' ? x + far : x - far - w, 3, Math.max(3, r.w - w - 3)), y0 = clamp(up ? (side === 'up' ? y - far - h : y + far) : y - h / 2, 3, Math.max(3, r.h - h - 3)); return { x0, y0, x1: x0 + w, y1: y0 + h };
  };
  const over = (b: Box): number => r.taken.reduce((sum, q) => sum + Math.max(0, Math.min(b.x1, q.x1) - Math.max(b.x0, q.x0)) * Math.max(0, Math.min(b.y1, q.y1) - Math.max(b.y0, q.y0)) * (q.thin ? 0.5 : 4), 0);
  // Another word is never covered while there is any other way; then the price; and of the places that are left the nearest one, in the order of the sides.
  const cost = (i: number): number => { const b = spot(i); let run = 0; for (let c = Math.max(0, Math.floor(b.x0)); c <= Math.min(r.w, b.x1); c++) { const tall = Math.min(r.run.foot[c]!, b.y1) - Math.max(r.run.top[c]!, b.y0); if (tall >= -2) run += 1 + 0.5 * Math.max(0, tall); } return over(b) + run + 45 * Math.floor(i / each) + 20 * Math.floor(i % each / sides.length) + 14 * (i % sides.length); };
  const was = r.sides.get(key); let best = was ?? 0; if (was === undefined || !r.moving) { let least = was === undefined ? Infinity : cost(was) - 30; for (let i = 0; i < most; i++) { const k = cost(i); if (k < least) { best = i; least = k; } } r.sides.set(key, best); } const b = spot(best); r.taken.push({ x0: b.x0 - 2, y0: b.y0 - 2, x1: b.x1 + 2, y1: b.y1 + 2 });
  if (o.tie && best >= each) { const from = places[Math.floor(best % each / sides.length)]!, to = { x: clamp(from.x, b.x0 + 4, b.x1 - 4), y: clamp(from.y, b.y0, b.y1) }, long = Math.hypot(to.x - from.x, to.y - from.y); if (long > 12) { const whole = g.globalAlpha; g.globalAlpha = whole * 0.7; g.strokeStyle = ink(r.p, o.tone); g.lineWidth = 1; g.beginPath(); g.moveTo(from.x + (to.x - from.x) * 8 / long, from.y + (to.y - from.y) * 8 / long); g.lineTo(to.x, to.y); g.stroke(); g.globalAlpha = whole; } }
  plate(r, b, rows, o.tone); g.restore(); return b;
}
/** Words that are longer than the plot is wide, in several rows. */
function wrapped(g: CanvasRenderingContext2D, text: string, most: number): string[] { if (g.measureText(text).width <= most) return [text]; const rows: string[] = []; for (const word of text.split(' ')) { const last = rows[rows.length - 1]; if (last !== undefined && g.measureText(`${last} ${word}`).width <= most) rows[rows.length - 1] = `${last} ${word}`; else rows.push(word); } return rows; }
function plate(r: Room, b: Box, rows: readonly string[], tone?: Tone): void {
  const { g, p } = r, x = Math.round(b.x0) + 0.5, y = Math.round(b.y0) + 0.5, whole = g.globalAlpha; g.font = BOLD;
  g.globalAlpha = whole * 0.95; g.fillStyle = p.panel; g.beginPath(); g.roundRect(x, y, b.x1 - b.x0, b.y1 - b.y0, 4); g.fill(); g.globalAlpha = whole; g.lineWidth = tone && tone !== 'plain' ? 1.5 : 1; g.strokeStyle = tone && tone !== 'plain' ? ink(p, tone) : p.line; g.stroke();
  g.fillStyle = p.text; g.textAlign = 'left'; g.textBaseline = 'middle'; rows.forEach((q, i) => g.fillText(q, x + 6.5, y + PLATE / 2 + ROW * i + 0.5));
}
/** Words without a plate, in a halo of the page's ground. */
export function caption(r: Pick<Room, 'g' | 'p'>, text: string, x: number, y: number, o: { readonly tone?: Tone | undefined; readonly align?: CanvasTextAlign; readonly muted?: boolean } = {}): void {
  const { g, p } = r; g.save(); g.font = SMALL; g.textAlign = o.align ?? 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = p.bg; g.strokeText(text, x, y); g.fillStyle = o.muted ? p.muted : ink(p, o.tone); g.fillText(text, x, y); g.restore();
}
/** Words on a filled ground of a colour of their own. */
function filled({ g, p }: Pick<Room, 'g' | 'p'>, text: string, x: number, y: number): void { g.save(); g.font = SMALL; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = p.bg; g.fillText(text, x, y); g.restore(); }
/** How wide a caption is. */
const wideOf = ({ g }: Pick<Room, 'g'>, text: string): number => { g.save(); g.font = SMALL; const w = g.measureText(text).width; g.restore(); return w; };
/** A ring on the price line. */
export function ring(r: Room, x: number, y: number, tone: Tone = 'plain', size = 5.5): void { const { g, p } = r; g.beginPath(); g.arc(x, y, size, 0, 2 * Math.PI); g.fillStyle = p.bg; g.fill(); g.lineWidth = 2.4; g.strokeStyle = ink(p, tone); g.stroke(); }
/** The shape of a bell in the colour that is set, by the middle of its dome. */
export function chime(g: CanvasRenderingContext2D, x: number, y: number, k = 1): void { g.beginPath(); g.moveTo(x - 7 * k, y + 6.5 * k); g.quadraticCurveTo(x - 4.6 * k, y + 4 * k, x - 4.6 * k, y); g.arc(x, y, 4.6 * k, Math.PI, 0); g.quadraticCurveTo(x + 4.6 * k, y + 4 * k, x + 7 * k, y + 6.5 * k); g.closePath(); g.fill(); g.beginPath(); g.arc(x, y + 8.1 * k, 1.9 * k, 0, 2 * Math.PI); g.fill(); }
/** A bell on the day it rings, over a line down to the dates. */
function bell(r: Room, m: Of<'bell'>): void {
  const { g, p } = r, x = Math.round(r.x(m.day)) + 0.5, whole = g.globalAlpha; if (x < -8 || x > r.w + 8) return; g.strokeStyle = g.fillStyle = ink(p, m.tone); g.globalAlpha = whole * 0.5; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, 21); g.lineTo(x, r.h); g.stroke(); g.globalAlpha = whole; chime(g, x, 10.5);
  if (m.words) words(r, m.words, x, 13, { tone: m.tone, sides: ['right', 'left', 'down'], key: `bell ${m.day}` });
}
/** A coin: a disc in its colour, with a rim so that two that touch are two. */
export function disc(g: CanvasRenderingContext2D, p: Palette, x: number, y: number, size: number, loss: boolean): void { g.beginPath(); g.arc(x, y, size, 0, 2 * Math.PI); g.fillStyle = loss ? LOSS : PROFIT; g.fill(); g.lineWidth = 1; g.strokeStyle = p.bg; g.stroke(); }

// ---- under the price line ----------------------------------------------------------------------------------------------------------

/** What lies behind the price: stretches of days and bands of prices. `k`: how far it has come, 0 to 1. */
export function behind(r: Room, m: Mark, k: number): void {
  const { g, p } = r; if (k <= 0) return; g.save(); g.globalAlpha = k;
  if (m.k === 'days') { const x0 = r.x(m.from - 0.5), x1 = Math.max(x0 + 2, r.x(m.to + 0.5)); g.globalAlpha = k * (m.tone === 'plain' || !m.tone ? 0.1 : p.dark ? 0.26 : 0.16); g.fillStyle = fill(p, m.tone); g.fillRect(x0, 0, x1 - x0, r.h); }
  if (m.k === 'band') { const [x0, x1, y0, y1] = bandBox(r, m); g.globalAlpha = k * (m.tone === 'plain' || !m.tone ? 0.13 : p.dark ? 0.3 : 0.2); g.fillStyle = fill(p, m.tone); g.fillRect(x0, y0, x1 - x0, y1 - y0); }
  g.restore();
}
const bandBox = (r: Room, m: Of<'band'>): [number, number, number, number] => { const x0 = m.from === undefined ? 0 : r.x(m.from), x1 = m.to === undefined ? r.w : Math.max(x0 + 3, r.x(m.to)), y0 = r.y(m.hi); return [x0, x1, y0, Math.max(y0 + 2, r.y(m.lo))]; };

// ---- over it -----------------------------------------------------------------------------------------------------------------------

/** The ground a mark needs for itself once it stands: known before any words get their place, so that none is written where a later mark will lie. */
export function ground(r: Room, m: Mark): readonly Box[] {
  const { T } = r, about = (x: number, y: number, by: number): Box => ({ x0: x - by, y0: y - by, x1: x + by, y1: y + by });
  switch (m.k) {
    case 'line': { const y = r.y(m.price); return [{ x0: 0, y0: y - 1.5, x1: r.w, y1: y + 1.5, thin: true }]; }
    case 'curve': { const out: Box[] = []; let last: Spot | null = null; for (const q of along(r, m, 24)) { if (last) out.push({ x0: last.x, y0: Math.min(last.y, q.y) - 1.5, x1: q.x, y1: Math.max(last.y, q.y) + 1.5, thin: true }); last = q; } return out; }
    case 'flag': return m.day > r.last ? [] : [about(r.x(m.day), r.y(T.close(m.day)), 7)];
    case 'leaps': return m.of.filter(q => q[1] <= r.last).flatMap(([i, j]) => { const x = r.x(i), y = r.y(T.close(i)), w = (r.x(j) - x) / 4, h = (r.y(T.close(j)) - y) / 4; return [0, 1, 2, 3].map(n => ({ x0: x + n * w, y0: y + n * h + Math.min(0, h) - 1.5, x1: x + (n + 1) * w, y1: y + n * h + Math.max(0, h) + 1.5, thin: true })); });
    case 'coin': return [about(r.x(m.day), r.y(T.close(m.day)), r.narrow ? 7 : 8.5)];
    case 'bell': return m.day > r.last ? [] : [about(r.x(m.day), 13, 9)];
    case 'drop': { const x = r.x(m.day), a = r.y(m.from), b = r.y(m.to); return [{ x0: x - 7, y0: Math.min(a, b) - 1, x1: x + 7, y1: Math.max(a, b) + 1 }]; }
    case 'columns': return [{ x0: r.x(m.from), y0: 0, x1: r.w, y1: r.h }];
    default: return [];
  }
}

export function over(r: Room, m: Mark, k: number): void {
  if (k <= 0 && !stands(m)) return; const { g, p, T } = r; g.save(); g.globalAlpha = k;
  switch (m.k) {
    case 'line': {
      const y = Math.round(r.y(m.price)) + 0.5; if (y < -20 || y > r.h + 20) break; g.strokeStyle = ink(p, m.tone); g.lineWidth = m.dashed ? 1.4 : 1.8; if (m.dashed) g.setLineDash([5, 4]); g.beginPath(); g.moveTo(0, y); g.lineTo(r.w * Math.min(1, k * 1.2), y); g.stroke(); g.setLineDash([]);
      if (m.words) words(r, m.words, [8, r.w * 0.3, r.w * 0.52, r.w * 0.74, r.w - 8], y, { tone: m.tone, off: 4, sides: m.under ? ['down'] : ['up', 'down'], key: `line ${m.words}`, rings: 1 }); break;
    }
    case 'curve': curve(r, m, k); break;
    case 'spans': spans(r, m); break;
    case 'flag': {
      if (m.day > r.last) break; const x = r.x(m.day), y = r.y(T.close(m.day)); if (x < -4 || x > r.w + 4) break;
      ring(r, x, y, m.tone); if (m.words) words(r, m.words, x, y, { tone: m.tone, sides: m.under ? ['down', 'up', 'right', 'left'] : ['up', 'down', 'right', 'left'], key: `flag ${m.day}`, tie: true }); break;
    }
    case 'coin': {
      const x = r.x(m.day), y = r.y(T.close(m.day)), size = r.narrow ? 7 : 8.5; disc(g, p, x, y, size * Math.min(1, 0.4 + 0.6 * k), !!m.loss);
      if (m.words) words(r, m.words, x, y, { tone: m.loss ? 'loss' : 'profit', off: 13, key: `coin ${m.day}`, tie: true }); break;
    }
    case 'band': {
      const [x0, x1, y0, y1] = bandBox(r, m); g.strokeStyle = ink(p, m.tone); g.globalAlpha = k * 0.9; g.lineWidth = 1.4; g.beginPath(); for (const y of [y0, y1]) { g.moveTo(x0, Math.round(y) + 0.5); g.lineTo(x1, Math.round(y) + 0.5); } g.stroke(); g.globalAlpha = k;
      // Inside a tall band near its upper edge, inside a lower one in its middle, over one that has no room for them.
      const mid = (x0 + x1) / 2, tall = y1 - y0; if (m.words) words(r, m.words, tall > 60 ? [mid, x0 + (x1 - x0) * 0.25, x0 + (x1 - x0) * 0.75] : mid, tall > 60 ? Math.max(0, y0) : (y0 + y1) / 2, { tone: m.tone, off: tall > 60 ? 6 : tall > 30 ? -PLATE / 2 : tall / 2 + 4, sides: tall > 60 ? ['down'] : ['up', 'down'], key: `band ${m.words}` }); break;
    }
    case 'days': if (m.words) words(r, m.words, (Math.max(0, r.x(m.from)) + Math.min(r.w, r.x(m.to))) / 2, 6, { tone: m.tone, off: 2, sides: ['down'], key: `days ${m.from}` }); break;
    case 'bell': bell(r, m); break;
    case 'paint': painted(r, m); break;
    case 'drop': {
      const x = r.x(m.day), y0 = r.y(m.from), y1 = y0 + (r.y(m.to) - y0) * k, way = Math.sign(y1 - y0) || 1; g.strokeStyle = p.bg; g.lineCap = 'round';
      for (const [width, color] of [[5.5, p.bg], [2.2, ink(p, m.tone)]] as const) { g.lineWidth = width; g.strokeStyle = color; g.beginPath(); g.moveTo(x - 7, y0); g.lineTo(x + 7, y0); g.moveTo(x, y0); g.lineTo(x, y1); g.moveTo(x - 5, y1 - way * 7); g.lineTo(x, y1); g.lineTo(x + 5, y1 - way * 7); g.stroke(); }
      if (m.words) words(r, m.words, x, (y0 + r.y(m.to)) / 2, { tone: m.tone, sides: ['right', 'left', 'up', 'down'], key: `drop ${m.day}`, tie: true }); break;
    }
    case 'leaps': for (const [i, j] of m.of) {
      if (j > r.last) continue; const x0 = r.x(i), y0 = r.y(T.close(i)), x = x0 + (r.x(j) - x0) * k, y = y0 + (r.y(T.close(j)) - y0) * k, way = Math.atan2(y - y0, x - x0); g.lineCap = 'round';
      for (const [width, color] of [[5.5, p.bg], [2.2, ink(p, T.close(j) > T.close(i) ? 'profit' : 'loss')]] as const) { g.lineWidth = width; g.strokeStyle = color; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); for (const side of [-0.5, 0.5]) { g.moveTo(x, y); g.lineTo(x - 9 * Math.cos(way + side), y - 9 * Math.sin(way + side)); } g.stroke(); }
    } break;
    case 'bars': bars(r, m, k); break;
    case 'strip': strip(r, m); break;
    case 'gauge': gauge(r, m); break;
    case 'columns': g.globalAlpha = 1; columns(r, m, k); break;
    case 'signs': posts(r, m.of.map(q => ({ ...q, tone: q.up ? 'profit' : 'loss', strong: true }))); break;
    case 'stickers': stickers(r, m, k); break;
    // In a corner that is free: over the price, or under it.
    case 'note': words(r, m.words, [{ x: 8, y: 8 }, { x: r.w - 8, y: r.foot - 8 }, { x: r.w - 8, y: 8 }], 0, { off: 0, sides: ['down', 'up'], key: 'note', rings: 1 }); break;
    case 'hundred': case 'lamps': break;
  }
  g.restore();
}

/** Where a line of its own runs, by steps of so many px and at both its ends. */
function* along(r: Room, m: Of<'curve'>, step: number): Generator<Spot> {
  const from = Math.max(m.from, Math.floor(dayAt(r, 0))), to = Math.min(m.to, Math.ceil(dayAt(r, r.w))), by = Math.max(1, step / (r.x(1) - r.x(0))); for (let d = from; ; d += by) { const i = Math.min(to, Math.round(d)), v = m.of[i]; if (v !== undefined && Number.isFinite(v)) yield { x: r.x(i), y: r.y(v) }; if (i >= to) return; }
}
function curve(r: Room, m: Of<'curve'>, k: number): void {
  const { g, p } = r, path = new Path2D(), of = [...along(r, m, 1)], end = of[of.length - 1]; if (!end) return; of.forEach((q, i) => { if (i) path.lineTo(q.x, q.y); else path.moveTo(q.x, q.y); });
  g.save(); g.beginPath(); g.rect(0, 0, of[0]!.x + (end.x - of[0]!.x) * Math.min(1, k * 1.2) + 2, r.h); g.clip(); g.lineJoin = 'round'; if (m.tone === 'accent') { g.strokeStyle = p.bg; g.lineWidth = 5; g.globalAlpha *= 0.7; g.stroke(path); g.globalAlpha /= 0.7; } g.strokeStyle = m.tone || !m.dashed ? ink(p, m.tone) : p.muted; g.lineWidth = m.tone === 'accent' ? 2.4 : 1.5; if (m.dashed) g.setLineDash([5, 4]); g.stroke(path); g.restore();
  if (m.words) words(r, m.words, end.x, end.y, { tone: m.tone, off: 10, sides: ['up', 'down', 'left'], key: `curve ${m.id}`, tie: true });
}
/** Each day as a bar from its lowest price to its highest, with a tick to the right where it closed. */
function spans(r: Room, m: Of<'spans'>): void {
  const { g, p, T } = r, each = r.x(1) - r.x(0), wide = Math.max(1.5, Math.min(7, each * 0.3)); for (let i = Math.max(0, m.from); i <= Math.min(m.to, r.last); i++) { const x = r.x(i), up = T.close(i) >= T.close(Math.max(0, i - 1)), y0 = r.y(T.days.h[i]!), y1 = r.y(T.days.l[i]!); g.fillStyle = fill(p, up ? 'profit' : 'loss'); g.globalAlpha *= 0.55; g.fillRect(x - wide / 2, y0, wide, Math.max(1, y1 - y0)); g.globalAlpha /= 0.55; g.fillRect(x - wide / 2, Math.round(r.y(T.close(i))) - 1, wide / 2 + Math.max(3, each * 0.42), 2); }
}
/** The price line once more, in a colour on the days that answer. */
function painted(r: Room, m: Of<'paint'>): void {
  const { g, p, T } = r, from = Math.max(0, Math.floor(dayAt(r, 0))), to = Math.min(r.last, Math.ceil(dayAt(r, r.w))); g.lineWidth = 4; g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath(); g.rect(0, 0, r.w, r.h); g.clip();
  for (let i = from; i <= to; i++) {
    const tone = m.tone(i); if (!tone) continue; g.strokeStyle = ink(p, tone); g.beginPath(); g.moveTo(r.x(i - 0.5), (r.y(T.close(Math.max(0, i - 1))) + r.y(T.close(i))) / 2); g.lineTo(r.x(i), r.y(T.close(i)));
    while (i < to && m.tone(i + 1) === tone) { i++; g.lineTo(r.x(i), r.y(T.close(i))); } g.lineTo(r.x(i + 0.25), r.y(T.close(i))); g.stroke();
  }
}
const dayAt = (r: Room, x: number): number => { const a = r.x(0), b = r.x(1000); return (x - a) / (b - a) * 1000; };

/** The ground of what stands under the price: its own floor, its caption, and the plot's part it takes. */
const floorOf = (r: Room): { edge: number; top: number; foot: number } => { const edge = Math.round(r.foot); return { edge, top: edge + 22, foot: r.h - 1 }; };
function floor(r: Room, text: string | undefined, tone?: Tone): { top: number; foot: number } {
  const { g, p } = r, { edge: top, foot } = floorOf(r); g.save(); g.globalAlpha *= 0.94; g.fillStyle = p.panel; g.fillRect(0, top, r.w, r.h - top); g.restore(); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, top + 0.5); g.lineTo(r.w, top + 0.5); g.stroke();
  if (text) caption(r, text, 8, top + 11, { tone }); r.taken.push({ x0: 0, y0: top, x1: r.w, y1: r.h }); return floorOf(r);
}
type Low = Of<'strip' | 'bars' | 'gauge'>;
export const isLow = (m: Mark): m is Low => m.k === 'strip' || m.k === 'bars' || m.k === 'gauge';
interface Scale { readonly y: (v: number) => number; readonly ticks: readonly (readonly [v: number, words: string])[] }
const inside = (day: number, part: Stretch): boolean => day > part.from && day <= part.to;
/** Where a number lies in what stands under the price, and the numbers written beside it: there is nothing down there without something to read it against. */
function scaleOf(r: Room, m: Low, part?: Stretch): Scale {
  const { top, foot } = floorOf(r), on = (lo: number, hi: number, as = (v: number): number => v) => (v: number): number => foot - (foot - top) * clamp((as(v) - as(lo)) / (as(hi) - as(lo)), 0, 1);
  if (m.k === 'strip') return { y: on(0, 100), ticks: [0, 50, 100].map(n => [n, String(n)]) }; if (m.k === 'gauge') return { y: on(m.lo, m.hi, m.log ? Math.log : undefined), ticks: m.ticks.map(v => [v, m.says(v)]) };
  const of = m.of.flatMap(([day, v]) => part && !inside(day, part) ? [] : [v]), hi = Math.max(...of, 1e-9), lo = Math.min(...of, 0) * 1.05;
  return { y: on(lo, hi), ticks: rounds(Math.max(hi, -lo), (foot - top) / (hi - lo)).flatMap(v => v && lo < 0 ? [v, -v] : [v]).filter(v => v >= lo && v <= hi).map(v => [v, m.says(v)]) };
}
/** Round numbers from nothing up towards the largest, three at most, and only two where the middle one would stand too close to its neighbours. `each`: how many px one is. */
function rounds(most: number, each: number): number[] { const ten = 10 ** Math.floor(Math.log10(most)), step = [0.5, 1, 2, 5].map(k => k * ten).find(v => most / v < 3)!, all = [0, step, 2 * step].filter(v => v <= most); return all.length === 3 && step * each < 17 ? [0, 2 * step] : all; }
/** A hairline at each number of the scale. */
function rules(r: Room, of: Scale, x0 = 0, x1 = r.w): void { const { g, p } = r; g.save(); g.globalAlpha *= 0.7; g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); for (const [v] of of.ticks) { const y = Math.round(of.y(v)) - 0.5; g.moveTo(x0, y); g.lineTo(x1, y); } g.stroke(); g.restore(); }
/** What stands under the price has nothing to do with dollars, so the price axis ends where it begins, and the numbers of its own scale stand there. */
export function beside(r: Room, m: Mark, k: number): void {
  if (m.k === 'columns' && (k > 0 || stands(m))) besideColumns(r, m); if (k <= 0 || !isLow(m)) return; const { g, p } = r, { edge } = floorOf(r), { y, ticks } = scaleOf(r, m, m.k === 'bars' ? m.parts?.[m.parts.length - 1] : undefined); g.save(); g.globalAlpha = k; g.fillStyle = p.panel; g.fillRect(r.axisX + 1, edge, r.axisW - 1, r.h - edge); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); g.moveTo(r.axisX, edge + 0.5); g.lineTo(r.axisX + r.axisW, edge + 0.5); g.stroke();
  // The number of a line with a name stands in the line's colour, and one of the scale's own that is too near gives way to it. In a low strip one from the middle of the scale gives way to those at its ends.
  const lines = m.k === 'gauge' ? m.lines ?? [] : [], row = (v: number): number => Math.min(r.h - 7, y(v)), put = (v: number, text: string): void => g.fillText(text, r.axisX + 6, row(v)), ends = [ticks[0], ticks[ticks.length - 1]], crowded = (v: number): boolean => ends.every(q => q?.[0] !== v) && ends.some(q => !!q && Math.abs(row(q[0]) - row(v)) < 10);
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (const [v, text] of ticks) if (!crowded(v) && !lines.some(q => Math.abs(y(q.at) - y(v)) < 12)) put(v, text);
  if (m.k === 'gauge' && lines.length) { g.font = SMALL; g.fillStyle = p.ui; for (const { at } of lines) put(at, m.says(at)); } g.restore();
}
function bars(r: Room, m: Of<'bars'>, k: number): void {
  const { g, p } = r, { top } = floor(r, m.words, m.tone), { span = 1, parts = [] } = m, wide = Math.max(1.5, Math.min(26, (r.x(span) - r.x(0)) * 0.72)), signed = m.of.some(q => q[1] < 0);
  for (const part of parts.length ? parts : [undefined]) {
    const scale = scaleOf(r, m, part), zero = scale.y(0), x0 = part ? Math.max(0, r.x(part.from)) : 0; rules(r, scale, x0, part ? Math.min(r.w, r.x(part.to)) : r.w); if (signed) { g.globalAlpha = k; g.strokeStyle = p.muted; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, Math.round(zero) - 0.5); g.lineTo(part ? Math.min(r.w, r.x(part.to)) : r.w, Math.round(zero) - 0.5); g.stroke(); }
    for (const [day, value] of m.of) { const x = r.x(day - (span - 1) / 2), tall = (zero - scale.y(value)) * k; if (x < -wide || x > r.w + wide || day > r.last || (part && !inside(day, part))) continue; g.globalAlpha = k * ((m.at === undefined || m.at === day) && (!m.on || m.on(day)) ? 1 : 0.45); g.fillStyle = fill(p, signed ? value < 0 ? 'loss' : 'profit' : m.tone); g.fillRect(x - wide / 2, zero - Math.max(0, tall), wide, Math.max(1, Math.abs(tall))); }
    g.globalAlpha = k; if (part?.words) caption(r, part.words, x0 + 8, top - 11);
    // The last stretch is read against the axis; one before it against numbers at its own left edge, and a line parts it from the next.
    if (part && part !== parts[parts.length - 1]) { for (const [v, text] of scale.ticks) caption(r, text, x0 - 5, scale.y(v), { muted: true, align: 'right' }); const x = Math.round(r.x(part.to)) + 0.5; g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, r.h); g.stroke(); }
  }
}
/** A reading on a scale of its own, day by day, and a second one beside it. A line across it has its name beside the strip's own, its number on the axis, and what lies over it wears its colour. */
function gauge(r: Room, m: Of<'gauge'>): void {
  const { g, p } = r, { top, foot } = floor(r, m.words), scale = scaleOf(r, m), { y } = scale, from = Math.max(0, Math.floor(dayAt(r, 0))), to = Math.min(m.upto ?? r.last, Math.ceil(dayAt(r, r.w))); rules(r, scale);
  const through = (of: ArrayLike<number>): Path2D => { const path = new Path2D(); let on = false; for (let i = from; i <= to; i++) { const v = of[i]!; if (!Number.isFinite(v)) { on = false; continue; } if (on) path.lineTo(r.x(i), y(v)); else path.moveTo(r.x(i), y(v)); on = true; } return path; }, own = through(m.of);
  const draw = (color: string, width: number, y0: number, y1: number, path = own): void => { g.save(); g.beginPath(); g.rect(0, y0, r.w, y1 - y0); g.clip(); g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.stroke(path); g.restore(); }; draw(p.text, 1.5, top - 2, foot + 2); if (m.second) draw(p.ui, 2, top - 2, foot + 2, through(m.second.of));
  for (const line of m.lines ?? []) { const at = Math.round(y(line.at)) + 0.5; draw(p.ui, 2.4, top - 2, at); g.strokeStyle = p.ui; g.lineWidth = 1.4; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(0, at); g.lineTo(r.w, at); g.stroke(); g.setLineDash([]); }
  let x = 8 + wideOf(r, m.words) + 14; for (const line of [...m.lines ?? [], ...(m.second ? [m.second] : [])]) { caption(r, line.words, x, top - 11, { tone: 'accent' }); x += wideOf(r, line.words) + 14; }
  for (const day of m.points ?? []) if (day >= from && day <= to && Number.isFinite(m.of[day]!)) ring(r, r.x(day), y(m.of[day]!), 'plain', 4);
}
/** The coins at a loss of a hundred, day by day, on a scale from none to all; the number a bell rings at as a line across it. */
function strip(r: Room, m: Of<'strip'>): void {
  const { g, p, T } = r, { top, foot } = floor(r, t('coins at a loss, out of 100'), 'loss'), scale = scaleOf(r, m), { y } = scale, from = Math.max(0, Math.floor(dayAt(r, 0))), to = Math.min(r.last, Math.ceil(dayAt(r, r.w))); rules(r, scale); g.save(); g.beginPath(); g.rect(0, top - 2, r.w, foot - top + 3); g.clip();
  const path = new Path2D(); let first = -1, end = -1; for (let i = from; i <= to; i++) { const n = T.seen[i]!; if (n < 0) continue; if (first < 0) { path.moveTo(r.x(i), y(n)); first = i; } else path.lineTo(r.x(i), y(n)); end = i; }
  if (first >= 0) { const area = new Path2D(path); area.lineTo(r.x(end), foot); area.lineTo(r.x(first), foot); area.closePath(); const whole = g.globalAlpha; g.globalAlpha = whole * 0.2; g.fillStyle = LOSS; g.fill(area); g.globalAlpha = whole; g.strokeStyle = ink(p, 'loss'); g.lineWidth = 1.5; g.lineJoin = 'round'; g.stroke(path); }
  g.restore();
  if (m.bell !== undefined) { const at = Math.round(y(m.bell)) + 0.5; g.strokeStyle = p.ui; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, at); g.lineTo(r.w, at); g.stroke(); caption(r, String(m.bell), r.w - 5, at - 8, { tone: 'accent', align: 'right' }); }
}
/** The coins by the price on their stickers, as bars from the chart's right edge: purple over the day's price, teal under it, a stretch of them picked out. */
function stickers(r: Room, m: Of<'stickers'>, k: number): void {
  const { g, p, T } = r, { cost } = T, at = cost.columnAt(T.time(m.day + 1)), price = T.close(m.day), room = Math.min(190, r.w * 0.26), all: { y0: number; y1: number; n: number; lo: number; hi: number }[] = [];
  // Each step of prices between its own two edges; where they are too thin to be seen, several are one bar.
  for (let i = 0; i < cost.rows; i++) {
    const lo = cost.price(i - 0.5), hi = cost.price(i + 0.5), y0 = r.y(hi), y1 = Math.min(r.foot, r.y(lo)), n = cost.coins(at, i), q = all[all.length - 1]; if (y0 >= r.foot || y1 <= 0) continue; if (q && q.y1 - q.y0 < 3) { q.y0 = y0; q.hi = hi; q.n += n; } else all.push({ y0, y1, n, lo, hi });
  }
  const most = Math.max(0, ...all.map(b => b.n)); if (!most) return;
  for (const b of all) { const on = m.lo === undefined || (b.hi > m.lo * 1.002 && b.lo < m.hi! * 0.998), wide = room * b.n / most * k; g.globalAlpha = k * (on ? 0.95 : 0.4); g.fillStyle = m.lo !== undefined && on ? p.ui : Math.sqrt(b.lo * b.hi) > price ? LOSS : PROFIT; g.fillRect(r.w - wide, b.y0 + 0.4, wide, Math.max(1, b.y1 - b.y0 - 0.8)); }
  g.globalAlpha = k; words(r, t('coins by their sticker price'), r.w - 6, 6, { off: 0, sides: ['down'], key: 'stickers' });
}

// ---- sums beside the price ---------------------------------------------------------------------------------------------------------

/** Columns of which only a part is new: the rest stands there before it comes. */
const stands = (m: Mark): boolean => m.k === 'columns' && m.of.some(c => c.of.some(s => s.fresh));
const total = (c: Column): number => c.of.reduce((n, s) => n + s.value, 0);
/** Where they stand: names under them, as many rows as the longest one takes, and numbers over them. */
function frame(r: Room, m: Of<'columns'>): { x0: number; cell: number; top: number; foot: number; names: readonly (readonly string[])[]; y: (v: number) => number; ticks: readonly number[] } {
  const { g } = r, x0 = Math.max(0, Math.round(r.x(m.from))), cell = (r.w - x0) / m.of.length; g.save(); g.font = SMALL; const names = m.of.map(c => wrapped(g, c.words, cell - 6)); g.restore();
  const top = 52, foot = r.h - 10 - 14 * Math.max(...names.map(q => q.length)), most = Math.max(...m.of.map(total)); return { x0, cell, top, foot, names, y: v => foot - (foot - top) * v / most, ticks: rounds(most, (foot - top) / most) };
}
function columns(r: Room, m: Of<'columns'>, k: number): void {
  const { g, p } = r, { x0, cell, foot, names, y, ticks } = frame(r, m), wide = Math.min(m.of.length === 1 ? 128 : 74, cell * 0.62), all = stands(m) ? 1 : k; g.fillStyle = p.panel; g.fillRect(x0, 0, r.w - x0, r.h); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); g.moveTo(x0 + 0.5, 0); g.lineTo(x0 + 0.5, r.h); g.stroke();
  rules(r, { y, ticks: ticks.map(v => [v, '']) }, x0); r.taken.push({ x0, y0: 0, x1: r.w, y1: r.h }); caption(r, m.words, x0 + 10, 16, { muted: true });
  m.of.forEach((c, i) => {
    const mid = x0 + cell * (i + 0.5), x = mid - wide / 2, over: { text: string; tone: Tone | undefined }[] = []; let sum = 0; names[i]!.forEach((q, j) => caption(r, q, mid, foot + 12 + 14 * j, { align: 'center' })); if (c.ask) { g.save(); g.font = '600 26px ui-sans-serif, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = p.ui; g.fillText('?', mid, c.of.length ? y(total(c)) - 30 : foot - 24); g.restore(); }
    for (const s of c.of) {
      const come = s.fresh ? k : all, y0 = y(sum + s.value * come), y1 = y(sum), tall = Math.max(1.5, y1 - y0 - (sum ? 1 : 0)), ink2 = s.tone && s.tone !== 'plain' ? fill(p, s.tone) : p.muted; g.save();
      if (s.gone) { g.globalAlpha = come; g.strokeStyle = ink(p, s.tone); g.lineWidth = 1.4; g.setLineDash([4, 3]); g.strokeRect(x + 0.7, y0 + 0.7, wide - 1.4, Math.max(1, tall - 1.4)); } else { g.globalAlpha = (s.tone && s.tone !== 'plain' ? 0.9 : 0.55) * (s.fresh ? come : 1); g.fillStyle = ink2; g.fillRect(x, y1 - (sum ? 1 : 0) - tall, wide, tall); } g.restore();
      // Inside its part where there is the height and the width for it, or else over the column.
      if (s.words) { const long = wideOf(r, s.words); if (tall >= 18 && long <= cell - 4) { g.save(); g.globalAlpha = come; if (!s.gone && s.tone && s.tone !== 'plain' && long <= wide - 6) filled(r, s.words, mid, (y0 + y1) / 2); else caption(r, s.words, mid, (y0 + y1) / 2, { tone: s.gone ? s.tone : undefined, align: 'center' }); g.restore(); } else if (come > 0.5) over.unshift({ text: s.words, tone: s.tone }); } sum += s.value * come;
    }
    over.reverse().forEach((q, j) => caption(r, q.text, mid, y(sum) - 11 - 15 * j, { tone: q.tone, align: 'center' }));
  });
}
/** Their scale takes the place of the price's, which has nothing to say of them. */
function besideColumns(r: Room, m: Of<'columns'>): void {
  const { g, p } = r, { y, ticks } = frame(r, m); g.save(); g.fillStyle = p.panel; g.fillRect(r.axisX + 1, 0, r.axisW - 1, r.h); g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (const v of ticks) g.fillText(m.says(v), r.axisX + 6, y(v)); g.restore();
}

// ---- days to be told apart ---------------------------------------------------------------------------------------------------------

export interface Post { readonly day: number; readonly words: string; readonly tone?: Tone | undefined; /** Taken, or under the hand. */ readonly strong?: boolean; /** Which way it went from there. */ readonly up?: boolean }
export interface Posts { /** Where each can be taken hold of. */ readonly heads: readonly Spot[]; readonly how: 'rings' | 'plates' | 'numbers' }
/** What a finger needs for itself, and the disc in the middle of it. */
const REACH = 44, HEAD = 13;
/**
 * Several days, each to be taken hold of by itself. Where their rings on the price stand far enough apart, each has its words beside it. Where a finger could not tell
 * them apart every one gets a head at the plot's top or foot, on the side the price leaves free, an even way from the next, and a pole from there to its day: with the
 * day's words where there is the width for them, or else with its number.
 */
export function posts(r: Room, of: readonly Post[]): Posts {
  const { g, T } = r, rings = of.map(q => ({ x: r.x(q.day), y: r.y(T.close(q.day)) })), tight = rings.some((a, i) => rings.some((b, k) => k > i && Math.hypot(a.x - b.x, a.y - b.y) < REACH)), said = of.map(q => q.up === undefined ? q.words : `${q.words} ${q.up ? '↑' : '↓'}`);
  const rung = (i: number): void => { const { x, y } = rings[i]!, q = of[i]!, size = q.strong && !tight ? 8 : 6.5; ring(r, x, y, q.tone, size); r.taken.push({ x0: x - 8, y0: y - 8, x1: x + 8, y1: y + 8 }); };
  if (!tight) { of.forEach((_, i) => rung(i)); of.forEach((q, i) => words(r, said[i]!, rings[i]!.x, rings[i]!.y, { tone: q.tone, off: 13, sides: ['down', 'up', 'right', 'left'], key: `post ${q.day}`, tie: true })); return { heads: rings, how: 'rings' }; }
  g.save(); g.font = BOLD; const all = of.map((_, i) => i).sort((a, b) => rings[a]!.x - rings[b]!.x), rows = [all.filter(i => rings[i]!.y > r.foot / 2), all.filter(i => rings[i]!.y <= r.foot / 2)], wide = said.map(s => Math.max(REACH, Math.ceil(g.measureText(s).width) + 14)), named = rows.every(row => row.reduce((n, i) => n + wide[i]! + 6, 0) <= r.w - 6);
  const size = (i: number): number => named ? wide[i]! + 6 : REACH + 2, heads: Spot[] = [], top = REACH / 2, foot = r.foot - REACH / 2;
  rows.forEach((row, k) => {
    // As near to their days as they come, from the left and from the right; halfway between the two they stand even.
    let edge = 3; const a = row.map(i => { const x = Math.max(rings[i]!.x, edge + size(i) / 2); edge = x + size(i) / 2; return x; }); edge = r.w - 3; for (let j = row.length - 1; j >= 0; j--) { a[j] = Math.min(a[j]!, edge - size(row[j]!) / 2); edge = a[j]! - size(row[j]!) / 2; }
    edge = r.w - 3; const b = [...row].reverse().map(i => { const x = Math.min(rings[i]!.x, edge - size(i) / 2); edge = x - size(i) / 2; return x; }).reverse(); edge = 3; row.forEach((i, j) => { b[j] = Math.max(b[j]!, edge + size(i) / 2); edge = b[j]! + size(i) / 2; });
    row.forEach((i, j) => { heads[i] = { x: (a[j]! + b[j]!) / 2, y: k ? foot : top }; });
  });
  of.forEach((q, i) => { const h = heads[i]!, { x, y } = rings[i]!, way = Math.sign(y - h.y) || 1, whole = g.globalAlpha; g.globalAlpha = whole * (q.strong ? 1 : 0.6); g.strokeStyle = ink(r.p, q.tone); g.lineWidth = q.strong ? 1.8 : 1.2; g.beginPath(); g.moveTo(h.x, h.y + way * HEAD); g.lineTo(x, y - way * 6); g.stroke(); g.globalAlpha = whole; });
  of.forEach((q, i) => {
    rung(i); const { x, y } = heads[i]!, half = named ? wide[i]! / 2 : HEAD; r.taken.push({ x0: x - half, y0: y - HEAD, x1: x + half, y1: y + HEAD }); if (named) { plate(r, { x0: x - half, y0: y - PLATE / 2, x1: x + half, y1: y + PLATE / 2 }, [said[i]!], q.tone); return; }
    g.beginPath(); g.arc(x, y, HEAD, 0, 2 * Math.PI); g.fillStyle = q.strong ? ink(r.p, q.tone) : r.p.panel; g.fill(); g.lineWidth = 1.5; g.strokeStyle = ink(r.p, q.tone); g.stroke(); g.fillStyle = q.strong ? r.p.bg : r.p.text; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(q.up === undefined ? String(i + 1) : q.up ? '↑' : '↓', x, y + 0.5);
  });
  g.restore(); return { heads, how: named ? 'plates' : 'numbers' };
}

// ---- a hundred coins ---------------------------------------------------------------------------------------------------------------

export interface Spot { x: number; y: number }
/** Where a hundred coins lie: each on the price line on the day it last moved, pushed up or down until none covers another; those from before the window at its left edge. */
export function swarm(r: Pick<Room, 'w' | 'h' | 'x' | 'y'>, coins: readonly Coin[], size: number, foot: number): Spot[] {
  const put: Spot[] = [], step = 2 * size + 1, near = step * step * 0.98;
  for (const c of coins) {
    const x = clamp(c.day < 0 ? 0 : r.x(c.day), size + 3, r.w - size - 2), y0 = clamp(c.price > 0 ? r.y(c.price) : foot, size + 3, foot - size - 2); let y = y0;
    for (let i = 0; i < 120; i++) { const k = Math.ceil(i / 2) * (i % 2 ? -1 : 1); y = y0 + k * step * 0.5; if (y < size + 2 || y > foot - size - 1) continue; if (!put.some(q => (q.x - x) ** 2 + (q.y - y) ** 2 < near)) break; }
    put.push({ x, y });
  }
  return put;
}

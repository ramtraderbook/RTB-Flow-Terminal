import { el } from '../../dom.ts';
import { isCoarse } from '../../device.ts';
import { deviceLength, pixelRatio } from '../../pixel-ratio.ts';
import type { Palette } from '../../theme.ts';
import { DAY } from '../candles.ts';
import { macroPrice } from '../dates.ts';
import type { MacroPage } from '../page.ts';

/**
 * What the tour draws over the Macro view: the hand that points at a day, the light that runs from that day to the dials that answer it, and the
 * marks of a scene (a fall measured, days marked, a part of the page ringed). It lies over everything and takes no press; the chart under it is
 * the real one, moved by the same means a hand has. A scene's marks are functions drawn anew each frame, so they stay on their days and prices
 * while the chart moves.
 */
export interface Pt { readonly x: number; readonly y: number }
export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export type Mark = (g: CanvasRenderingContext2D, s: Stage, now: number) => void;

const BOLD = '600 12px ui-sans-serif, system-ui, sans-serif';
/** An arrow with its tip at 0, 0. */
const ARROW: readonly (readonly [number, number])[] = [[0, 0], [0, 19], [4.4, 14.9], [7.3, 21.5], [10, 20.3], [7.2, 13.9], [13.2, 13.4]];

export class Stage {
  readonly root = el('div', { class: 'mc-tour-over' });
  readonly #canvas = el('canvas', { ariaHidden: 'true' });
  readonly #marks = new Set<Mark>();
  /** Drawn in the place of the scene's marks: what follows the visitor's own pointer while it has the chart. */
  instead: Mark | null = null;
  /** The day the drawn hand points at (between two while it moves); null: there is no hand. */
  hand: number | null = null;
  /** Whether the hand has just pressed: 0 to 1, let go again at 0. */
  press = 0;
  /** A place the hand rests at that is no day: a key of the bar. */
  at: Pt | null = null;
  #home: Box = { x: 0, y: 0, w: 0, h: 0 }; #chart: Pt = { x: 0, y: 0 }; #put = ''; #mine = false;

  constructor(readonly page: MacroPage) { this.root.append(this.#canvas); }

  add(m: Mark): () => void { this.#marks.add(m); return () => { this.#marks.delete(m); }; }
  /** Nothing of a scene stays behind it. */
  clear(): void { this.#marks.clear(); this.instead = null; this.hand = null; this.at = null; this.press = 0; this.release(); for (const n of [...this.root.children]) if (n !== this.#canvas) n.remove(); }
  /** Whether the chart's pointer is the tour's hand. */
  get mine(): boolean { return this.#mine; }
  /** The chart's pointer goes back to the visitor. */
  release(): void { if (!this.#mine) return; this.#mine = false; this.#put = ''; this.page.chart.pointer = null; this.page.chart.invalidateOver(); }

  get p(): Palette { return this.page.palette; }
  get w(): number { return this.#home.w; }
  /** The chart's plot, and the column of the coins beside it. */
  get plot(): Box { const c = this.page.chart; return { x: this.#chart.x, y: this.#chart.y, w: c.plotW, h: c.plotH }; }
  get column(): Box { const c = this.page.chart; return { x: this.#chart.x + c.plotW, y: this.#chart.y, w: c.ladderW, h: c.plotH }; }
  x(day: number): number { const c = this.page.chart; return this.#chart.x + c.view.xOf(this.page.allDays.from + (day + 0.5) * DAY, c.plotW); }
  y(price: number): number { const c = this.page.chart; return this.#chart.y + c.view.yOf(price, c.plotH); }
  /** The lowest the plot can be written on: over the replay's slider where that is out. */
  get floor(): number { const p = this.plot, b = this.box(this.page.replayBar); return b && b.y < p.y + p.h ? b.y : p.y + p.h; }
  /** The moment and the price at a place on the page. */
  tAt(x: number): number { const c = this.page.chart; return c.view.tOf(x - this.#chart.x, c.plotW); }
  priceAt(y: number): number { const c = this.page.chart; return c.view.pOf(y - this.#chart.y, c.plotH); }
  /** Where a day closed, on the page. */
  on(day: number): Pt { const d = this.page.allDays, i = Math.max(0, Math.min(d.n - 1, Math.round(day))); return { x: this.x(day), y: this.y(d.c[i]!) }; }
  /** Where a part of the page is, or null when it is not to be seen (a dial that slid out of a phone's row). */
  box(node: Element | null): Box | null {
    if (!node) return null; const r = node.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
    const row = node.closest('.mc-swipe')?.getBoundingClientRect(); if (row && (r.left < row.left - 2 || r.right > row.right + 2)) return null;
    return { x: r.left - this.#home.x, y: r.top - this.#home.y, w: r.width, h: r.height };
  }

  /** Point the chart at the hand's day, and draw what there is. */
  frame(now: number): void {
    const a = this.page.root.getBoundingClientRect(), b = this.page.chart.root.getBoundingClientRect(); this.#home = { x: a.left, y: a.top, w: a.width, h: a.height }; this.#chart = { x: b.left - a.left, y: b.top - a.top };
    if (this.hand !== null) {
      const c = this.page.chart, q = this.on(this.hand), x = q.x - this.#chart.x, y = Math.max(0, Math.min(c.plotH - 1, q.y - this.#chart.y)), key = `${x.toFixed(1)}|${y.toFixed(1)}|${this.page.days.n}`; this.#mine = true;
      if (key !== this.#put || !c.pointer) { this.#put = key; c.pointer = { x, y, region: 'plot', touch: false, alt: false }; c.invalidateOver(); }
    }
    const r = pixelRatio(), w = deviceLength(a.left, a.width, r), h = deviceLength(a.top, a.height, r), c = this.#canvas; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.setTransform(r, 0, 0, r, 0, 0);
    this.root.classList.toggle('lent', this.instead !== null); for (const m of this.instead ? [this.instead] : this.#marks) draw(m, g, this, now);
    const tip = this.at ?? (this.hand === null ? null : this.on(this.hand)); if (tip) this.#paintHand(g, tip);
  }
  #paintHand(g: CanvasRenderingContext2D, q: Pt): void {
    g.save(); g.translate(q.x, q.y); const k = 1 - 0.14 * this.press;
    if (isCoarse()) { finger(g, this.p, 17 * k, this.press); g.restore(); return; }
    if (this.press > 0) { g.beginPath(); g.arc(0, 0, 6 + 12 * this.press, 0, 2 * Math.PI); g.strokeStyle = this.p.accent; g.lineWidth = 2; g.globalAlpha = 1 - 0.6 * this.press; g.stroke(); g.globalAlpha = 1; }
    g.scale(k, k); g.beginPath(); ARROW.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath();
    g.shadowColor = 'rgba(0, 0, 0, .45)'; g.shadowBlur = 5; g.shadowOffsetY = 2; g.fillStyle = '#fff'; g.fill(); g.shadowColor = 'transparent'; g.strokeStyle = '#111'; g.lineWidth = 1.4; g.lineJoin = 'round'; g.stroke(); g.restore();
  }
}

/** A finger's place: a ring of light, fuller while it presses. */
function finger(g: CanvasRenderingContext2D, p: Palette, r: number, press: number): void { g.beginPath(); g.arc(0, 0, r, 0, 2 * Math.PI); g.fillStyle = p.accent; g.globalAlpha = 0.22 + 0.3 * press; g.fill(); g.globalAlpha = 1; g.strokeStyle = p.accent; g.lineWidth = 2; g.stroke(); }
export const draw = (m: Mark, g: CanvasRenderingContext2D, s: Stage, now: number): void => { g.save(); m(g, s, now); g.restore(); };

// ---- marks -----------------------------------------------------------------------------------------------------------------------

/** Words on a plate, so they read over candles: at `x`, `y` in the middle of its height, to the right of it (1), to the left (-1) or about it (0). */
export function plate(g: CanvasRenderingContext2D, p: Palette, text: string, x: number, y: number, side: -1 | 0 | 1, most = Infinity): Box {
  g.font = BOLD; const w = Math.ceil(g.measureText(text).width) + 14, h = 22, left = Math.max(3, Math.min(most - w - 3, side > 0 ? x : side < 0 ? x - w : x - w / 2));
  g.globalAlpha *= 0.96; g.fillStyle = p.panel; g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); g.roundRect(Math.round(left) + 0.5, Math.round(y - h / 2) + 0.5, w, h, 4); g.fill(); g.stroke();
  g.fillStyle = p.text; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, Math.round(left) + 7.5, Math.round(y) + 1); return { x: left, y: y - h / 2, w, h };
}

/** A ring round a part of the page: `k` how far it has come. */
export const ring = (of: () => Box | null, k: () => number = () => 1): Mark => (g, s) => {
  const b = of(), a = k(); if (!b || a <= 0) return; const by = 3 + 9 * (1 - a); g.globalAlpha = a; g.strokeStyle = s.p.accent; g.beginPath(); g.roundRect(b.x - by, b.y - by, b.w + 2 * by, b.h + 2 * by, 6);
  g.lineWidth = 6; g.globalAlpha = 0.22 * a; g.stroke(); g.lineWidth = 2; g.globalAlpha = a; g.stroke();
};

/** Light running along thin lines from a point of the chart to what answers it: to the foot of a part over it, or to the near edge of one beside it. */
export const wires = (from: () => Pt, to: () => readonly (Box | null)[], k: () => number): Mark => (g, s, now) => {
  const a = from(), grown = k(); if (grown <= 0) return; g.lineCap = 'round'; g.lineJoin = 'round';
  to().forEach((b, i) => {
    if (!b) return; const beside = b.y < a.y && b.y + b.h > a.y, end = beside ? { x: b.x - 1, y: a.y } : { x: b.x + b.w / 2, y: b.y + b.h + 4 }, dx = end.x - a.x, dy = end.y - a.y;
    const c1 = beside ? { x: a.x + dx * 0.45, y: a.y } : { x: a.x, y: a.y + dy * 0.5 }, c2 = beside ? { x: end.x - dx * 0.45, y: end.y } : { x: end.x, y: end.y - dy * 0.5 };
    const at = (u: number): Pt => { const v = 1 - u, q = (m: 'x' | 'y'): number => v ** 3 * a[m] + 3 * v * v * u * c1[m] + 3 * v * u * u * c2[m] + u ** 3 * end[m]; return { x: q('x'), y: q('y') }; };
    const run = (u0: number, u1: number, width: number, alpha: number, color: string): void => { g.beginPath(); const n = Math.max(2, Math.ceil((u1 - u0) * 40)); for (let q = 0; q <= n; q++) { const z = at(u0 + (u1 - u0) * q / n); if (q) g.lineTo(z.x, z.y); else g.moveTo(z.x, z.y); } g.lineWidth = width; g.globalAlpha = alpha; g.strokeStyle = color; g.stroke(); };
    run(0, grown, 4.5, 0.55, s.p.bg); run(0, grown, 1.5, 0.75, s.p.accent); if (grown < 1) return;
    const u = (now / 1100 + i * 0.17) % 1; run(Math.max(0, u - 0.16), u, 3.2, 1, s.p.accent);
  });
};

/** From one day's price to another's, with what lies between them in words: a level line from the first, and a measure down (or up) to the second. */
export const span = (from: () => { day: number; price: number }, to: () => { day: number; price: number }, words: string, k: () => number, color?: string): Mark => (g, s) => {
  const a = from(), b = to(), grown = k(); if (grown <= 0) return; const x0 = s.x(a.day), y0 = s.y(a.price), x1 = s.x(b.day), y1 = s.y(b.price), along = Math.min(1, grown * 2), down = Math.max(0, grown * 2 - 1), room = s.plot;
  g.beginPath(); g.rect(room.x, room.y, room.w, room.h); g.clip(); g.strokeStyle = color ?? s.p.text; g.lineWidth = 1.6; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + (x1 - x0) * along, y0); g.stroke(); g.setLineDash([]); if (!down) return;
  const y = y0 + (y1 - y0) * down, way = Math.sign(y1 - y0) || 1; g.lineWidth = 2; g.beginPath(); g.moveTo(x1, y0); g.lineTo(x1, y); g.moveTo(x1 - 4.5, y - way * 6); g.lineTo(x1, y); g.lineTo(x1 + 4.5, y - way * 6); g.stroke();
  if (down < 0.5) return; g.globalAlpha = (down - 0.5) * 2; g.font = BOLD; const wide = g.measureText(words).width + 22, right = x1 + wide < room.x + room.w; plate(g, s.p, words, x1 + (right ? 9 : -9), y0 + (y1 - y0) * 0.5, right ? 1 : -1, room.x + room.w);
};

/** A day held in view: an upright line through it with its date, and a ring where it closed. */
export const flag = (day: () => number, words: string, k: () => number = () => 1, over = ''): Mark => (g, s) => {
  const a = k(); if (a <= 0) return; const q = s.on(day()), room = s.plot; if (q.x < room.x || q.x > room.x + room.w) return; g.globalAlpha = a; g.strokeStyle = s.p.text; g.lineWidth = 1.4; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(q.x, room.y); g.lineTo(q.x, s.floor); g.stroke(); g.setLineDash([]);
  g.fillStyle = s.p.bg; g.lineWidth = 2.2; g.beginPath(); g.arc(q.x, q.y, 5.5, 0, 2 * Math.PI); g.fill(); g.stroke(); if (words) plate(g, s.p, words, q.x, s.floor - 16, 0, room.x + room.w); if (over) plate(g, s.p, over, q.x, s.floor - 41, 0, room.x + room.w);
};

/**
 * How far falls went: from the level of each high to its lowest price, as the strip's bars hang, with a ring at the low. On a chart of equal growth a
 * longer line is a deeper fall, so they can be told apart by the eye. `k`: how far each is drawn.
 */
export const hung = (falls: readonly { readonly high: number; readonly low: number }[], k: (i: number) => number): Mark => (g, s) => {
  const d = s.page.allDays, room = s.plot; g.beginPath(); g.rect(room.x, room.y, room.w, room.h); g.clip(); g.lineJoin = 'round'; g.lineCap = 'round';
  falls.forEach((f, i) => {
    const a = Math.min(1, k(i)); if (a <= 0) return; const x0 = s.x(f.high), x = s.x(f.low), top = s.y(d.h[f.high]!), foot = s.y(d.l[f.low]!), along = Math.min(1, a * 2.5), down = Math.max(0, (a - 0.4) / 0.6);
    for (const [width, ink] of [[5.5, s.p.bg], [2.2, s.p.text]] as const) { g.lineWidth = width; g.strokeStyle = ink; g.beginPath(); g.moveTo(x0, top); g.lineTo(x0 + (x - x0) * along, top); if (down) g.lineTo(x, top + (foot - top) * down); g.stroke(); }
    if (a === 1) { g.fillStyle = s.p.bg; g.lineWidth = 2.2; g.strokeStyle = s.p.text; g.beginPath(); g.arc(x, foot, 4.5, 0, 2 * Math.PI); g.fill(); g.stroke(); }
  });
};

/** A price of the past in view: a ring where it was, and its words. */
export const seen = (day: number, price: number, words: string, k: () => number = () => 1): Mark => (g, s) => {
  const a = k(), x = s.x(day), y = s.y(price), room = s.plot; if (a <= 0 || x < room.x || x > room.x + room.w) return; g.globalAlpha = a; g.fillStyle = s.p.bg; g.strokeStyle = s.p.text; g.lineWidth = 2.2; g.beginPath(); g.arc(x, y, 5, 0, 2 * Math.PI); g.fill(); g.stroke(); if (words) plate(g, s.p, words, x, y + 16.5, 0, room.x + room.w); // over the chart's own label of that low, whole
};

/** The day under the visitor's own hand: a ring where it closed, and beside it what it was and what a press would do, where the eyes are. */
export const held = (day: () => number | null, words: (day: number) => readonly string[]): Mark => (g, s) => {
  const i = day(); if (i === null) return; const q = s.on(i), room = s.plot; if (q.x < room.x || q.x > room.x + room.w || q.y < room.y || q.y > room.y + room.h) return; g.fillStyle = s.p.bg; g.strokeStyle = s.p.text; g.lineWidth = 2.2; g.beginPath(); g.arc(q.x, q.y, 5.5, 0, 2 * Math.PI); g.fill(); g.stroke();
  const left = q.x > room.x + room.w * 0.62, down = q.y < room.y + room.h - 60 ? 1 : -1; words(i).forEach((w, n) => { plate(g, s.p, w, q.x + (left ? -14 : 14), q.y + 25 * n * down, left ? -1 : 1, room.x + room.w); });
};

/** Today's price, asked about: rings going out from it. */
export const asked = (day: () => number, words: string): Mark => (g, s, now) => {
  const q = s.on(day()); g.strokeStyle = s.p.text; for (const i of [0, 0.5]) { const u = (now / 1600 + i) % 1; g.globalAlpha = 0.9 * (1 - u); g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 5 + 17 * u, 0, 2 * Math.PI); g.stroke(); }
  g.globalAlpha = 1; g.fillStyle = s.p.bg; g.lineWidth = 2.2; g.beginPath(); g.arc(q.x, q.y, 5, 0, 2 * Math.PI); g.fill(); g.stroke(); const room = s.plot, right = q.x + 28 + g.measureText(words).width + 20 < room.x + room.w; plate(g, s.p, words, q.x + (right ? 26 : 8), q.y + (right ? 0 : -34), right ? 1 : -1, room.x + room.w);
};

/** Where the visitor's own hand comes in: a ring that sways a little, no arrow, for theirs is on the page as well. */
export const yourTurn = (words: string, on: () => boolean): Mark => (g, s, now) => {
  if (!on()) return; const p = s.plot, x = p.x + p.w * 0.46 + Math.sin(now / 520) * Math.min(46, p.w * 0.09), y = p.y + p.h * 0.5; g.save(); g.translate(x, y); finger(g, s.p, 17, 0); g.restore(); plate(g, s.p, words, x + 26, y, 1, p.x + p.w);
};

import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import type { Palette } from '../theme.ts';
import { textOn } from '../theme.ts';
import { CandleBatch, type BatchInk, type CandleKind } from '../candle-paint.ts';
import { candleMinPx, candleShape, stickMinPx } from '../candle-shape.ts';
import { compactBar } from '../device.ts';
import { deviceLength, pixelRatio, screenRatio, sharpens, unsharpen, type Sharpened } from '../pixel-ratio.ts';
import { paintWatermark } from '../watermark.ts';
import { TAG_H, paintKeyTags, placeKeyTags, type KeyTag } from '../keylevels/paint.ts';
import { distToSegment, type Projection } from '../draw/geometry.ts';
import { downLength, paintDown, textRunsDown } from '../vertical-text.ts';
import { macMenuClick, macPointer, travelled } from '../heatmap/cell-menu.ts';
import { DAY, GRAIN_MS, barAt, barsOf, dayAt, emptyDays, type Bars, type Days, type Grain } from './candles.ts';
import { LOSS, MacroView, PROFIT, Stretch, dragZoom, priceTicks, priceZoom, roomFor, steadyPrice, withRoom, zoomPress, type Prices, type Scale, type ZoomPress } from './scale.ts';
import { pulledTo } from './pull.ts';
import type { CostMap, Holders } from './data.ts';
import { HALVINGS } from './fold.ts';
import { knownDay } from './math.ts';
import type { Turn } from './turns.ts';
import type { OnDay } from './here.ts';
import { paintLevel, restAt, type Level } from './ahead-paint.ts';
import { countsOf, isBeyond, rareSide, rarerSide, streakOn, type Streak } from './streaks.ts';
import type { Asked } from './streak-card.ts';
import { axisPrice, barWords, changeText, coinsText, dateTicks, dayWords, macroPrice, multipleText, shareText } from './dates.ts';

/**
 * The Macro chart: every day of a coin on one canvas, whole or a month at a time, on a scale where equal steps are equal growth. What it draws is
 * handed to it (the days, the lines over the price, the strips under it, the coins' cost behind it); it owns the window, the pointer and the
 * gestures. Two canvases: the chart itself, drawn when the window or the data change, and over it what follows the pointer, so moving the mouse
 * draws no candle again.
 */
export interface ChartLine {
  readonly id: string; readonly name: string; readonly color: string; readonly width: number; readonly dashed: boolean;
  /** What it is called where it stands alone, for one whose name only says which of an indicator's lines it is. */
  readonly whole?: string;
  /** Dollars by day (already at its multiple), NaN where it has none; that multiple, and the one it has by itself. */
  readonly data: Float64Array; readonly by: number; readonly home: number;
  /** What a line that was pulled away leaves in its own place (pull.ts): dotted, and with no tag on the axis. Its id is that line's and GHOST. */
  readonly ghost?: boolean;
  /** The day it was published (its place in the days): before it the line is hindsight and is drawn fainter. */
  readonly since: number;
  /** Bands over the line, between each of these multiples of it and the next, numbered from the lowest. */
  readonly bands?: readonly number[];
}
/** What is added to a line's id for what it left in its own place. */
export const GHOST = '~';
export interface ChartStrip {
  readonly id: string; readonly name: string; readonly color: string; readonly data: Float64Array; readonly log: boolean;
  /** Where each day's reading stood among all before it (math.ts `standing`). */
  readonly place: Float64Array;
  /** Values worth a line across it. */
  readonly marks: readonly number[]; readonly since: number; readonly say: (v: number) => string;
  /** What draws it instead of the chart, where it is no plain line on a scale of its own. */
  readonly art?: StripArt;
}
/** Where a strip stands: its plot from the left edge to `plotW`, the free column beside it (under the coins' column) to `axisX`, and its axis to `w`. */
export interface StripRoom { readonly top: number; readonly h: number; readonly plotW: number; readonly axisX: number; readonly w: number; readonly view: MacroView; readonly days: Days; readonly p: Palette; readonly narrow: boolean }
/** A strip that draws itself, on the chart's grid and panel: how tall it stands, its picture, and what follows the pointer over it. */
export interface StripArt { height(chart: number, narrow: boolean): number; paint(ctx: CanvasRenderingContext2D, r: StripRoom): void; follow(ctx: CanvasRenderingContext2D, r: StripRoom, q: Pointer | null): void; /** The line across it at the pointer's height, where it has one scale there. */ level?(r: StripRoom, q: Pointer): Level | null; /** The same without a hand on it, for a picture of the chart in the Design Studio; left out, the picture has no such strip. */ readonly still?: StripArt }
/** The room of a guest on the chart: the plot (`w` by `h`), and where the price axis begins. */
export interface GuestRoom { readonly w: number; readonly h: number; readonly axisX: number; readonly axisW: number; readonly view: MacroView; readonly days: Days; readonly p: Palette; readonly narrow: boolean }
/** A part of the chart that can be taken by itself: where it stands (px from the chart's corner), and a panel's name. */
export interface ChartPart { readonly is: 'price' | 'cost' | 'strip' | 'all'; readonly name: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/**
 * What else has a place on the chart and draws there itself: behind the candles and, with the pointer, over it all. It has the empty room right of
 * today to itself, where nothing of the chart's own answers the pointer, unless a drawing tool is in hand (it hears of no pointer then).
 */
export interface ChartGuest {
  /** The days of room it wants after today, and the pixels it stands on beside the price axis. */
  readonly ahead: number; readonly edge: number;
  /** Days it needs after today at every zoom, and the pixels that stay free after them; and the lowest and highest price it draws between two moments, for the scale to hold them too. */
  readonly least?: number; readonly spare?: number; reach?(t0: number, t1: number): { readonly lo: number; readonly hi: number } | null;
  /** A price that is to stay in sight for now, wherever the scale stands: it widens as far as that takes, and comes back after it. `clear`: how far below the plot's top it is to stand (px), where words of it would lie under the legend. */
  holds?(): number | null; readonly clear?: number;
  /** Where the pointer is, told before anything that follows it is drawn, the strips included. */
  heed?(q: Pointer | null): void;
  behind(ctx: CanvasRenderingContext2D, r: GuestRoom): void;
  over(ctx: CanvasRenderingContext2D, r: GuestRoom): void;
  /** The pointer goes down, along and up again: whether the first was on something of its own, or a finger's right of today in a strip that it answers. One that went down there stays there. */
  grab(x: number, y: number, touch: boolean): boolean; pull(x: number, y: number): void; drop(): void; click(x: number, y: number, touch: boolean): boolean; cursor(x: number, y: number): string;
}
/** A day coins that had lain for years moved: how many, and the years they had lain at the least. */
export interface Bubble { readonly day: number; readonly coins: number }
/** A visit of the price to a band: the days it stood there. */
export interface Span { readonly from: number; readonly to: number }
/** Lines from where a day's coins had lain to that day. */
export interface Arcs { readonly day: number; readonly from: readonly { day: number; coins: number }[] }

export interface ChartHost {
  palette(): Palette;
  /** The candles as the page draws them: filled, hollow or bars, in the theme's colours or the person's own. */
  candles(): { kind: CandleKind; ink(up: boolean): BatchInk };
  title(): string;
  /** The drawings on the chart (their prices' tags for the axis), and what belongs to editing them over it. */
  paintDrawings(ctx: CanvasRenderingContext2D, pr: Projection): KeyTag[];
  paintEditing(ctx: CanvasRenderingContext2D, pr: Projection): void;
}
/** The drawing tools, as the chart hands them the pointer: each says whether the event was theirs. */
export interface ChartTools {
  down(x: number, y: number, touch: boolean): boolean; move(x: number, y: number, alt: boolean, touch: boolean): boolean; up(): boolean;
  click(x: number, y: number, alt: boolean, touch: boolean): boolean; cancel(): void; leave(): void; cursor(): string;
}
/** Where the pointer is: over the plot, a strip, the ladder, the price axis or the dates; null when it is off the chart. */
export interface Pointer { readonly x: number; readonly y: number; readonly region: Region; readonly touch: boolean; readonly alt: boolean }
export type Region = 'plot' | 'strip' | 'ladder' | 'axis' | 'foot';

export const AXIS_W = 66, SLIM_W = 34, FOOT_H = 22, LADDER_W = 150;
/** A chart narrower than this (px) is a phone's: its columns take less. The coins' is a stripe there, as wide as those beside a phone's map (heat-pane.ts `PROFILE_STRIP_W`), its two shares written upright beside it. */
const NARROW = 560, STRIPE_W = 16, STRIPE_WORDS = 17;
const FONT = '11px ui-sans-serif, system-ui, sans-serif', BOLD = '600 11px ui-sans-serif, system-ui, sans-serif', SMALL = '10px ui-sans-serif, system-ui, sans-serif';
/** The shortest and the longest stretch of time on the chart (days). */
const SPAN_LEAST = 24, SPAN_MOST = 40 * 365;
/** How far over a finger's tip its aim stands (px). */
const AIM_UP = 56;
/** How long a mouse rests on a line before its card opens (ms): one that only passes over it opens none. */
const RESTS = 180;
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** How far along a movement is at each frame, 0 to 1. Its time runs from its first frame on and no faster than frames come, so a busy computer slows a movement down and never skips it. */
function journey(ms: number): (now: number) => number { let at = 0, last = NaN; return now => { if (last <= now) at += Math.min(50, now - last); last = now; return clamp(at / ms, 0, 1); }; }
const BANDS = ['#4c6ef5', '#228be6', '#15aabf', '#12b886', '#40c057', '#a9c22f', '#fab005', '#fd7e14', '#fa5252'];

/** What a strip is at its least (px): one that draws itself needs room for its words. */
const STRIP_LEAST = 34, ART_LEAST = 78;
/**
 * How tall each strip under the price stands (px). One that draws itself says how tall (`own`), the others share what their number allows,
 * together no more than half of the chart but for a strip's least. One a hand has set (`tall`: its share of the chart) stands as tall as that;
 * those give way where the prices would be left with less than a quarter of the chart.
 */
export function stripHeights(h: number, strips: readonly { id: string; own: number }[], tall: Readonly<Record<string, number>>): number[] {
  const least = strips.map(s => s.own ? Math.min(ART_LEAST, s.own) : STRIP_LEAST), set = strips.map((s, i) => tall[s.id] ? Math.max(least[i]!, Math.round(tall[s.id]! * h)) : 0), given = strips.map((s, i) => set[i] || s.own);
  const others = given.filter(k => !k).length, taken = given.reduce((a, b) => a + b, 0), each = others ? Math.round(clamp(Math.min(h * Math.min(0.5, 0.14 * others), h * 0.5 - taken) / others, STRIP_LEAST, 92)) : 0, out = given.map(k => k || each);
  const over = out.reduce((a, b) => a + b, 0) - (h - FOOT_H - Math.max(110, h * 0.25)), loose = out.reduce((a, k, i) => a + (set[i] ? k - least[i]! : 0), 0);
  return over > 0 && loose > 0 ? out.map((k, i) => set[i] ? Math.round(least[i]! + (k - least[i]!) * Math.max(0, 1 - over / loose)) : k) : out;
}

/** What the price is drawn in instead of candles: the average place of a reading from day `a` to before day `b` (0 to 1, NaN: none), and the colour of a place. */
export interface Dye { over(a: number, b: number): number; ink(place: number): string }

/** What the chart is measured against when it is flattened: the reference's name and its dollars by day. */
export interface Measure { readonly name: string; readonly ref: Float64Array }

export class MacroChart {
  readonly root = el('div', { class: 'mc-chart' });
  readonly base = el('canvas', { class: 'mc-base' });
  readonly over = el('canvas', { class: 'mc-over', tabIndex: 0, ariaLabel: t('The whole price history: drag to move, scroll or drag with the right button to zoom, double-click to show all of it') });
  readonly view = new MacroView({ t0: 0, t1: 1, p0: 1, p1: 2 });
  days: Days = emptyDays();
  decimals = 2;
  lines: readonly ChartLine[] = [];
  strips: readonly ChartStrip[] = [];
  /** How tall the strips a hand has set stand: their share of the chart, by id. */
  tall: Readonly<Record<string, number>> = {};
  cost: CostMap | null = null;
  dye: Dye | null = null;
  /** How strongly the coins' cost is drawn (0 to 1), and how much of that is left while something is being drawn over it. */
  tint = 1; #hush = 1; #hushTo = 1; #hushAt = 0; readonly #hushed = new Set<string>();
  holders: 'off' | Holders = 'off';
  ladder = false;
  halvings = true;
  turns: readonly Turn[] = [];
  bubbles: readonly Bubble[] = [];
  arcs: Arcs | null = null;
  guest: ChartGuest | null = null;
  band: { lo: number; hi: number; visits: readonly Span[] } | null = null;
  grain: Grain | 'auto' = 'auto';
  measure: Measure | null = null;
  /** How far the chart is turned from dollars (0) to multiples of its measure (1). */
  flat = 0;
  /** Whether the prices follow the candles in view; off once a hand has moved them. */
  auto = true;
  /** The course has the chart: it sets the window itself, prices and all, and nothing the visitor drew or left open is on it. */
  led = false;
  /** The price as one line through the days' closes instead of candles. */
  plain = false;
  pointer: Pointer | null = null;
  /** The legend's foot and right edge over the plot (px), which labels and controls keep clear of. */
  legendBottom = 0; legendRight = 0; legendFoot = 0;
  /** How much of the plot's foot Replay's bar stands on (px). */
  footRoom = 0;
  /** Called with the day pointed at, when it changes (the last day when the pointer is off the chart). */
  onPoint: (day: number) => void = () => {};
  /** Called when the days or prices in sight change, or the chart's size: what stands over it is put in place anew. */
  onView: () => void = () => {};
  /** The drawing tools first: each says whether the event was theirs. */
  tools: ChartTools | null = null;
  /** A press that did not move, where no tool took it. */
  onClick: (x: number, y: number, region: Region) => void = () => {};
  /** A band of prices pulled out on the ladder. */
  onBand: (lo: number, hi: number, done: boolean) => void = () => {};
  /** A line pulled to another multiple, by its tag or in the plot; and one that was, sent back to its own place. */
  onPull: (id: string, by: number, done: boolean) => void = () => {};
  onHome: (id: string) => void = () => {};
  onMenu: (e: MouseEvent, region: Region) => void = () => {};
  /** A strip pulled taller or lower by its top edge (its share of the chart), or that edge pressed (null). */
  onTall: (id: string, share: number | null, done: boolean) => void = () => {};
  /** A price rested on, on the axis or the column beside it; null when the pointer leaves them or takes hold of something. */
  onPrice: (price: number | null, y: number) => void = () => {};
  /** A line over the price rested on, or a stretch beyond the level in a strip: how long the price or the reading had been there by then; null when the pointer leaves it. */
  onAsk: (q: Asked | null) => void = () => {};
  /** Days lit up while a price is rested on: what is left there of each day's coins, all of it at a loss or in profit now. */
  glow: { readonly on: readonly OnDay[]; readonly loss: boolean } | null = null;
  /** Lines lit up from outside the chart (the legend's row under the pointer), by id, and the one under the pointer itself. */
  lit: readonly string[] = []; #line: string | null = null;
  /** The pointer's rest on what `onAsk` tells of: since when, and whether it has been told; and whether a hand is moving the chart, which asks for nothing. */
  #rest = { since: 0, wait: 0, told: false }; #askedLine: { readonly id: string; readonly streak: Streak; readonly day: number } | null = null; #dragging = false;
  /** The strip whose top edge is under the pointer or held, -1: none. */
  #edge = -1;
  /** What is left of every day's coins, as discs along the price; empty when the layer is off. */
  stay: readonly OnDay[] = [];

  #w = 0; #h = 0;
  #frame = 0; #overFrame = 0;
  #baseDirty = true;
  #pointed = -2;
  #bars: { days: Days; grain: Grain; bars: Bars } | null = null;
  #measured: { days: Days; ref: Float64Array | null; flat: number; out: Days; k: Float64Array | null } | null = null;
  #map: { cost: CostMap; who: Holders; dark: boolean; images: { profit: HTMLCanvasElement; loss: HTMLCanvasElement } } | null = null;
  #tags: KeyTag[] = [];
  #move: { id: number; until: (now: number) => boolean } | null = null;
  #moving = 0;
  #glides = new Map<string, { k: number; left: number; clock: (now: number) => number }>();

  constructor(private host: ChartHost) {
    this.root.append(this.base, this.over);
    this.#listen();
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { this.resize(); this.#changedView(); }).observe(this.root);
    sharpens(this.#sharp);
  }
  readonly #sharp: Sharpened = { resize: () => this.resize(), paint: () => { this.#paint(); this.#paintOver(); } };
  /** Taken off the page for good: no picture draws it any more. */
  done(): void { unsharpen(this.#sharp); cancelAnimationFrame(this.#frame); cancelAnimationFrame(this.#overFrame); this.#move = null; }

  // ---- the room --------------------------------------------------------------------------------------------------------------------

  get width(): number { return this.#w; }
  get height(): number { return this.#h; }
  /** Where each strip begins under the plot, and after the last where they all end. */
  #tops: { strips: readonly ChartStrip[]; tall: Readonly<Record<string, number>>; h: number; w: number; at: number[] } = { strips: [], tall: {}, h: 0, w: 0, at: [0] };
  get #stripsAt(): number[] {
    const { strips, tall } = this, m = this.#tops; if (m.strips === strips && m.tall === tall && m.h === this.#h && m.w === this.#w) return m.at;
    const at = [0]; for (const k of stripHeights(this.#h, strips.map(s => ({ id: s.id, own: s.art?.height(this.#h, this.#w < NARROW) ?? 0 })), tall)) at.push(at[at.length - 1]! + k);
    this.#tops = { strips, tall, h: this.#h, w: this.#w, at }; return at;
  }
  /** How much of each strip's right end its keys cover (legend.ts), px: words that would run under them go below, or stop before. */
  keysWide: readonly number[] = [];
  /** Where a strip begins on the chart (px from its top), and how tall it is. */
  stripTop(i: number): number { return this.plotH + (this.#stripsAt[i] ?? 0); }
  stripTall(i: number): number { const at = this.#stripsAt; return (at[i + 1] ?? 0) - (at[i] ?? 0); }
  /** The strip whose top edge is within reach of a point, or -1: a few pixels for a mouse, more for a finger. */
  edgeAt(x: number, y: number, touch = false): number {
    if (x >= this.#w - this.axisW) return -1; const reach = touch ? 13 : 4; let best = -1, off = reach + 0.1;
    for (let i = 0; i < this.strips.length; i++) { const d = Math.abs(y - this.stripTop(i)); if (d < off) { off = d; best = i; } } return best;
  }
  /** The price axis: on a phone as narrow as "100K", its tags reaching over the plot's end where a price is longer; the course's own drawings keep the room they were made for. */
  get axisW(): number { return this.#w < NARROW ? this.led ? 52 : SLIM_W : AXIS_W; }
  /** Whether it is a phone's narrow axis, whose figures begin nearer its edge. */
  get slim(): boolean { return this.axisW === SLIM_W; }
  /** A figure on the axis, in the pen's colour and face: on the narrow one it ends at the chart's edge, and a long one reaches over the free column beside the axis before it is squeezed. */
  #axisFigure(ctx: CanvasRenderingContext2D, text: string, y: number): void {
    if (!this.slim) { ctx.fillText(text, this.#w - this.axisW + 6, y, this.axisW - 8); return; }
    ctx.save(); ctx.textAlign = 'right'; ctx.fillText(text, this.#w - 3, y, SLIM_W - 5 + (y >= this.plotH ? this.ladderW : 0)); ctx.restore();
  }
  /** A price's tag on the axis: as wide as the axis, or on the narrow one as its own words. */
  #axisTag(ctx: CanvasRenderingContext2D, text: string, y: number, half: number, fill: string, ink: string): void {
    ctx.font = BOLD; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; const wide = this.slim ? Math.max(SLIM_W, Math.ceil(ctx.measureText(text).width) + 8) : this.axisW, x = this.#w - wide;
    ctx.fillStyle = fill; ctx.fillRect(x + 1, y - half, wide - 1, half * 2); ctx.fillStyle = ink; ctx.fillText(text, x + (this.slim ? 5 : 6), y + 0.5, wide - (this.slim ? 6 : 8));
  }
  /** The coins' column: bars, or on a phone a stripe, which leaves a guest's own edge beside it free. */
  get ladderW(): number { return !this.ladder || !this.cost || this.flat !== 0 ? 0 : this.#w < NARROW ? STRIPE_W + (this.#guest?.edge ?? 0) : Math.min(LADDER_W, Math.round(this.#w * 0.2)); }
  /** As narrow as a phone's. */
  get narrow(): boolean { return this.#w < NARROW; }
  /** Whether the coins' column is a phone's stripe. */
  get striped(): boolean { return this.narrow && this.ladderW > 0; }
  get plotW(): number { return Math.max(10, this.#w - this.axisW - this.ladderW); }
  get plotH(): number { const at = this.#stripsAt; return Math.max(10, this.#h - FOOT_H - at[at.length - 1]!); }
  regionAt(x: number, y: number, touch = false): Region {
    if (y >= this.#h - FOOT_H) return 'foot';
    // A stripe is narrower than a finger: it answers to one from a little beside it, more on the side of the prices, where nothing else is that small.
    if (touch && y < this.plotH && this.striped && x >= this.plotW - 6 && x < this.#w - this.axisW + (this.slim ? 4 : 10)) return 'ladder';
    if (x >= this.#w - this.axisW) return 'axis';
    if (y >= this.plotH) return 'strip';
    return x >= this.plotW ? 'ladder' : 'plot';
  }
  #stripRoom(i: number, p: Palette): StripRoom { return { top: this.stripTop(i), h: this.stripTall(i), plotW: this.plotW, axisX: this.#w - this.axisW, w: this.#w, view: this.view, days: this.days, p, narrow: this.#w < NARROW }; }
  /** Where a strip stands, by its id. */
  roomOf(id: string): StripRoom | null { const i = this.strips.findIndex(s => s.id === id); return i < 0 ? null : this.#stripRoom(i, this.host.palette()); }
  /**
   * What stands on this one canvas, for whoever takes a part of it alone (the screenshot tool): the price; the coins' column with the prices beside it, where it
   * is more than a phone's stripe; every strip; and all of it together with the dates. Without a strip the price has the dates to itself and is all there is.
   */
  parts(): ChartPart[] {
    const w = this.#w, h = this.#h, ph = this.plotH, some = this.strips.length > 0; if (!w || !h) return [];
    return [{ is: 'price', name: '', x: 0, y: 0, w, h: some ? ph : h }, ...(this.ladderW > 0 && !this.striped ? [{ is: 'cost' as const, name: t('Coins’ cost'), x: this.plotW, y: 0, w: w - this.plotW, h: ph }] : []),
      ...this.strips.map((s, i) => ({ is: 'strip' as const, name: s.name, x: 0, y: this.stripTop(i), w, h: this.stripTall(i) })), ...(some ? [{ is: 'all' as const, name: '', x: 0, y: 0, w, h }] : [])];
  }
  #guestRoom(p: Palette): GuestRoom { return { w: this.plotW, h: this.plotH, axisX: this.#w - this.axisW, axisW: this.axisW, view: this.view, days: this.days, p, narrow: this.#w < NARROW }; }
  /** The guest, where there is one and the chart shows dollars (turned to multiples there is no price for it to stand at). */
  get #guest(): ChartGuest | null { return this.flat === 0 && this.days.n ? this.guest : null; }
  get projection(): Projection {
    const v = this.view, w = this.plotW, h = this.plotH;
    return { x: q => v.xOf(q, w), y: p => v.yOf(p, h), t: x => v.tOf(x, w), p: y => v.pOf(y, h), w, h };
  }

  resize(): void {
    const box = this.root.getBoundingClientRect(), r = pixelRatio();
    this.#w = Math.round(box.width); this.#h = Math.round(box.height);
    const w = deviceLength(box.left, box.width, r), h = deviceLength(box.top, box.height, r);
    // A canvas given another size is empty: what is on it is to be drawn again, by whoever draws next (a sharp picture does at once).
    for (const c of [this.base, this.over]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.#baseDirty = true; }
  }

  /** The coins' cost steps back while a tool is in hand, a drawing selected or a price rested on, so that what lies over it reads. */
  hush(why: 'draw' | 'price' | 'bands', on: boolean): void { if (on) this.#hushed.add(why); else this.#hushed.delete(why); const to = this.#hushed.size ? 0.5 : 1; if (to === this.#hushTo) return; this.#hushTo = to; this.#hushAt = performance.now(); if (reducedMotion() || document.hidden) this.#hush = to; this.invalidate(); }
  #settle(now: number): void { if (this.#hush === this.#hushTo) return; const left = this.#hushTo - this.#hush, k = Math.min(1, Math.max(0.02, (now - this.#hushAt) / 260)); this.#hush = Math.abs(left) < 0.02 || k >= 1 ? this.#hushTo : this.#hush + left * k; this.invalidate(); }
  /** Draw all of it now, as it is without a pointer over it. */
  still(): void { const q = this.pointer, line = this.#line; this.pointer = null; this.#line = null; this.#paint(); this.#paintOver(); this.pointer = q; this.#line = line; }
  /** Without the handles and helps of a drawing in hand, from now on or until now: a picture shows the drawing, as the live view's do. */
  bare(on: boolean): void { this.#bare = on; this.#paintOver(); }
  #bare = false;
  invalidate(): void { this.#baseDirty = true; if (!this.#frame && this.#w > 0) this.#frame = requestAnimationFrame(now => this.#tick(now)); }
  invalidateOver(): void { if (!this.#frame && !this.#overFrame) this.#overFrame = requestAnimationFrame(() => { this.#overFrame = 0; this.#paintOver(); }); }
  #tick(now: number): void {
    this.#frame = 0;
    if (this.#move && !this.#move.until(now)) this.#move = null;
    for (const [id, g] of this.#glides) { const s = g.clock(now); g.left = (1 - s) ** 3; if (s >= 1) this.#glides.delete(id); }
    this.#paint(); this.#paintOver();
    if (this.#move || this.#glides.size) this.invalidate(); this.#settle(now);
  }

  // ---- the window ------------------------------------------------------------------------------------------------------------------

  /** From the first day held to a little past the last. */
  get whole(): { t0: number; t1: number } {
    const { from, n } = this.days; if (!n) return { t0: 0, t1: DAY };
    const span = n * DAY; return { t0: from - span * 0.012, t1: from + span + this.after(span, 0.05) };
  }
  /** The room left after today where `span` is on the screen: a share of it, and more of it for a guest who has something to say there. */
  after(span: number, share = 0.06): number { const g = this.guest, least = (g?.least ?? 0) * DAY; return Math.max(span * share, Math.min(g?.ahead ?? 0, span / DAY * 0.14) * DAY, least && least + (span + least) * (g?.spare ?? 0) / this.plotW); }
  /** What stays free at the plot's right end where a guest's days fill the room after today (px): on a phone the words beside the stripe stand there. */
  get endRoom(): number { return this.striped ? STRIPE_WORDS + 3 : 12; }
  /** Show a stretch of time, moving there over `ms` (the span by equal shares, so a year and sixteen are the same journey apart). */
  go(t0: number, t1: number, ms = 420): void { if (!(t1 > t0)) return;
    this.auto = true;
    const v = this.view, a0 = v.t0, a1 = v.t1, spanA = Math.max(DAY, a1 - a0), spanB = Math.max(DAY, t1 - t0);
    if (ms <= 0 || reducedMotion() || !(a1 > a0) || document.hidden) { v.t0 = t0; v.t1 = t1; this.#move = null; this.#changedView(); return; }
    const clock = journey(ms), id = ++this.#moving;
    // The place that stands still on the screen while the span changes, so the journey is one zoom and not a slide and a zoom.
    const grow = Math.abs(spanB - spanA) > spanA * 1e-3, still = grow ? (a0 * spanB - t0 * spanA) / (spanB - spanA) : 0;
    this.#move = { id, until: now => {
      const s = clock(now), e = s < 0.5 ? 4 * s ** 3 : 1 - (-2 * s + 2) ** 3 / 2;
      if (grow) { const span = spanA * (spanB / spanA) ** e, f = (still - a0) / spanA; v.t0 = still - f * span; v.t1 = v.t0 + span; }
      else { v.t0 = a0 + (t0 - a0) * e; v.t1 = a1 + (t1 - a1) * e; }
      if (s >= 1) { v.t0 = t0; v.t1 = t1; }
      this.onView();
      return s < 1;
    } };
    this.invalidate();
  }
  /** Whether the window is on its way somewhere. */
  get moving(): boolean { return this.#move !== null; }
  /** A finger's touch leaves its day pointed at: this lets go of it. */
  letGo(): void { this.#unask(); if (this.pointer) { this.#tellPrice(false); this.pointer = null; this.invalidateOver(); } }
  fit(ms = 420): void { const w = this.whole; this.go(w.t0, w.t1, ms); }
  /** The last `years` up to now. */
  last(years: number, ms = 420): void { const end = this.days.from + this.days.n * DAY, span = years * 365.25 * DAY; this.go(end - span, end + this.after(span), ms); }
  zoom(factor: number, x = this.plotW / 2): void { this.#stop(); this.view.zoomTime(this.#allowed(factor), x, this.plotW); this.#hold(); this.#changedView(); }
  /** Turn the chart from dollars to multiples of a line and back. */
  turnTo(measure: Measure | null, ms = 700): void {
    const to = measure ? 1 : 0, from = this.flat; if (measure) this.measure = measure;
    this.auto = true;
    if (reducedMotion() || ms <= 0) { this.flat = to; if (!measure) this.measure = null; this.#changedView(); return; }
    const clock = journey(ms), id = ++this.#moving;
    this.#move = { id, until: now => {
      const s = clock(now), e = 1 - (1 - s) ** 3; this.flat = from + (to - from) * e;
      if (s >= 1) { this.flat = to; if (!to) this.measure = null; this.onView(); }
      return s < 1;
    } };
    this.invalidate();
  }
  #stop(): void { this.#move = null; if (this.flat !== 0 && this.flat !== 1) { this.flat = Math.round(this.flat); if (!this.flat) this.measure = null; } }
  /** The highest price there has been. */
  get #top(): number { let top = 0; for (const p of this.days.h) if (p > top) top = p; return top; }
  #zoomPrices(factor: number, y: number): void { this.#take(); this.view.zoomPrice(priceZoom(this.view, factor, this.#top), y, this.plotH); }
  /** The price a zoom pressed at a place of the plot holds still: the one there where a line is drawn, else near the candle of its day (scale.ts). */
  #still(x: number, y: number, region: Region): number {
    const b = this.bars(), i = region !== 'plot' || !b.n || this.lineUnder(x, y) ? -1 : Math.max(0, barAt(b, Math.min(this.view.tOf(x, this.plotW), b.end[b.n - 1]! - 1))); return steadyPrice(this.view, y, this.plotH, i < 0 ? null : { h: b.h[i]!, l: b.l[i]! });
  }
  #allowed(factor: number): number { const days = (this.view.t1 - this.view.t0) / DAY; return clamp(days * factor, SPAN_LEAST, SPAN_MOST) / days; }
  /** Never so far that no day is left in view: a fifth of the plot at the least keeps some. */
  #hold(): void {
    const v = this.view, span = v.t1 - v.t0, first = this.days.from, last = first + this.days.n * DAY; if (!this.days.n) return;
    const by = v.t0 > last - span * 0.12 ? last - span * 0.12 - v.t0 : v.t1 < first + span * 0.12 ? first + span * 0.12 - v.t1 : 0;
    v.t0 += by; v.t1 += by;
  }
  #changedView(): void { this.onView(); this.invalidate(); }

  // ---- what there is ---------------------------------------------------------------------------------------------------------------

  /** The factor each day's dollars are drawn at: 1, or how the measure stood then against now (as far as the chart is turned). */
  factor(day: number): number { const k = this.#measuredDays().k; return k ? k[clamp(day, 0, k.length - 1)]! : 1; }
  #measuredDays(): { out: Days; k: Float64Array | null } {
    const m = this.#measured, ref = this.flat > 0 ? this.measure?.ref ?? null : null;
    if (m && m.days === this.days && m.ref === ref && m.flat === this.flat) return m;
    const d = this.days; let out = d, k: Float64Array | null = null;
    if (ref && d.n) {
      let last = NaN; for (let i = Math.min(d.n, ref.length) - 1; i >= 0 && !(last > 0); i--) last = ref[i]!;
      k = Float64Array.from({ length: d.n }, (_, i) => (last / ref[i]!) ** this.flat);
      const by = (a: Float64Array): Float64Array => a.map((v, i) => v * k![i]!); let first = 0;
      while (first < d.n && !Number.isFinite(k[first]!)) first++;
      const cut = (a: Float64Array): Float64Array => by(a).subarray(first);
      out = { from: d.from + first * DAY, n: d.n - first, o: cut(d.o), h: cut(d.h), l: cut(d.l), c: cut(d.c), v: d.v.subarray(first) };
    }
    this.#measured = { days: d, ref, flat: this.flat, out, k };
    return this.#measured;
  }
  /** What a multiple of 1 is in the chart's dollars: the measure as it stands now. */
  get unit(): number { const r = this.measure?.ref; if (!r) return 1; for (let i = r.length - 1; i >= 0; i--) if (r[i]! > 0) return r[i]!; return 1; }

  /** The length the candles are drawn at: the shortest with room for a candle, or the one held (longer where that has no room at all). */
  get drawnGrain(): Grain {
    const least = candleMinPx(screenRatio()), room = (g: Grain): number => this.plotW * GRAIN_MS[g] / (this.view.t1 - this.view.t0);
    const fits: Grain = room('day') >= Math.max(least, 4) ? 'day' : room('week') >= Math.max(least, 4) ? 'week' : 'month';
    if (this.grain === 'auto') return fits;
    return this.grain === 'day' && room('day') < 1 ? (room('week') < 1 ? 'month' : 'week') : this.grain === 'week' && room('week') < 1 ? 'month' : this.grain;
  }
  bars(grain = this.drawnGrain): Bars {
    const days = this.#measuredDays().out, held = this.#bars;
    if (held && held.days === days && held.grain === grain) return held.bars;
    const bars = barsOf(days, grain); this.#bars = { days, grain, bars }; return bars;
  }
  /** The close of a day as the chart draws it (in its measure, where it has one). */
  closeOn(day: number): number { return this.#measuredDays().out.c[day] ?? NaN; }
  /** The candle under `x`, where one is. */
  barUnder(x: number): { bars: Bars; i: number; x: number } | null {
    const bars = this.bars(), i = barAt(bars, this.view.tOf(x, this.plotW));
    return i < 0 ? null : { bars, i, x: this.view.xOf((bars.t[i]! + bars.end[i]!) / 2, this.plotW) };
  }
  /** The day the pointer is on, or the last one. */
  get day(): number { const q = this.pointer; return q && q.region !== 'axis' && q.region !== 'ladder' ? clamp(dayAt(this.days, this.view.tOf(q.x, this.plotW)), 0, this.days.n - 1) : this.days.n - 1; }

  // ---- the chart -------------------------------------------------------------------------------------------------------------------

  #paint(): void {
    if (!this.#baseDirty || !this.#w) return;
    this.#baseDirty = false;
    const ctx = this.base.getContext('2d')!, r = this.base.width / Math.max(1, this.root.getBoundingClientRect().width), p = this.host.palette(), w = this.#w, h = this.#h, pw = this.plotW, ph = this.plotH;
    ctx.setTransform(r, 0, 0, r, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
    if (!this.days.n) { ctx.fillStyle = p.muted; ctx.font = FONT; ctx.textAlign = 'center'; ctx.fillText(t('Loading the whole history…'), pw / 2, ph / 2); return; }
    const bars = this.bars(); this.#setPrices(bars);
    const v = this.view, ticks = dateTicks(v.t0, v.t1, pw), prices = priceTicks(v.p0, v.p1, ph, v.scale);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    if (this.holders !== 'off' && this.cost) this.#paintHolders(ctx, p, pw, ph);
    if (!this.led) this.#paintBand(ctx, p, pw, ph);
    // The grid under everything, a year's line a little stronger than a month's.
    ctx.lineWidth = 1; ctx.strokeStyle = p.line;
    for (const k of ticks) { ctx.globalAlpha = k.strong ? 0.9 : 0.5; const x = Math.round(v.xOf(k.t, pw)) + 0.5; line(ctx, x, 0, x, ph); }
    ctx.globalAlpha = 0.6; for (const q of prices) { const y = Math.round(v.yOf(q, ph)) + 0.5; line(ctx, 0, y, pw, y); }
    ctx.globalAlpha = 1;
    paintWatermark(ctx, p, pw, ph, this.host.title());
    if (this.halvings) this.#paintHalvings(ctx, p, pw, ph);
    for (const l of this.lines) if (l.bands) this.#paintBands(ctx, l, l.bands, p, pw, ph);
    this.#guest?.behind(ctx, this.#guestRoom(p));
    if (!this.led) this.#paintArcs(ctx, p, pw, ph); if (this.stay.length) { const last = this.days.c[this.days.n - 1]!; for (const loss of [true, false]) this.#paintDiscs(ctx, this.stay.filter(q => this.days.c[q.day]! > last === loss), loss, p, pw, ph, 1); }
    if (this.plain) this.#paintCloses(ctx, p, pw, ph); else this.#paintCandles(ctx, bars, p, pw, ph);
    for (const l of this.lines) if (l.ghost && this.flat === 0) this.#paintLine(ctx, l, pw, ph, v, 0, p);
    for (const l of this.lines) if (!l.ghost) this.#paintLine(ctx, l, pw, ph, v, 0, p);
    this.#paintMultiples(ctx, p, pw, ph);
    this.#paintBubbles(ctx, p, pw, ph);
    this.#paintTurns(ctx, p, pw, ph);
    const drawn = this.flat === 0 && !this.led ? this.host.paintDrawings(ctx, { ...this.projection, taken: this.#named }) : [];
    ctx.restore();
    this.#paintAxis(ctx, p, prices, drawn);
    this.strips.forEach((s, i) => this.#paintStrip(ctx, s, i, p, ticks));
    // The dates at the foot, along the whole plot.
    ctx.fillStyle = p.panel; ctx.fillRect(0, h - FOOT_H, w, FOOT_H); ctx.strokeStyle = p.line; line(ctx, 0, h - FOOT_H + 0.5, w, h - FOOT_H + 0.5);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; let right = -Infinity;
    for (const k of ticks) {
      ctx.font = k.strong ? BOLD : FONT; ctx.fillStyle = k.strong ? p.text : p.muted; const x = v.xOf(k.t, pw), half = ctx.measureText(k.text).width / 2;
      if (x - half < 4 || x + half > pw - 4 || x - half < right + 10) continue;
      ctx.fillText(k.text, x, h - FOOT_H / 2 + 0.5); right = x + half;
    }
    ctx.textAlign = 'left';
  }

  /** Where the prices stand by themselves, as the candles or a hand have set them: without what they are widened by for a price pointed at in a strip. */
  get prices(): Prices { return this.#stretch.rest ?? { p0: this.view.p0, p1: this.view.p1 }; }
  set prices(to: Prices) { this.#stretch.end(); this.view.p0 = to.p0; this.view.p1 = to.p1; }
  readonly #stretch = new Stretch(); #asked: number | null = null; #let: number | null = null;
  /** A hand moves the prices: they are its own from where they stand, and what is kept beyond them does not pull them back. */
  #take(): void { this.auto = false; this.#stretch.end(); this.#let = this.#guest?.holds?.() ?? null; }
  /** The window of prices for this frame. */
  #setPrices(bars: Bars): void {
    if (this.led) { this.#stretch.end(); return; } const v = this.view; ({ p0: v.p0, p1: v.p1 } = this.prices); if (this.auto) this.#fitPrices(bars);
    const asked = this.#guest?.holds?.() ?? null; if (this.auto || asked !== this.#let) this.#let = null; if (asked === null && !this.#stretch.rest) return;
    const to = this.#stretch.to({ p0: v.p0, p1: v.p1 }, this.#let === null ? asked : null, v.scale, this.plotH, performance.now(), reducedMotion() || document.hidden, this.#guest?.clear); v.p0 = to.p0; v.p1 = to.p1; if (to.moving) this.invalidate();
  }
  /** Another price is asked for, or none any more: the scale answers where it has to. */
  #heard(): void {
    const asked = this.#guest?.holds?.() ?? null; if (asked === this.#asked) return; this.#asked = asked; if (this.#stretch.rest) { this.invalidate(); return; }
    if (asked !== null) { const { up, down } = roomFor(this.prices, asked, this.view.scale, this.plotH, this.#guest?.clear); if (up || down) this.invalidate(); }
  }

  /** The prices that hold the candles in view, with room for the legend above them and for Replay's bar under the lowest one and its label. */
  #fitPrices(bars: Bars): void {
    const v = this.view; let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < bars.n; i++) { if (bars.end[i]! < v.t0) continue; if (bars.t[i]! > v.t1) break; if (bars.l[i]! < lo) lo = bars.l[i]!; if (bars.h[i]! > hi) hi = bars.h[i]!; }
    const more = this.#guest?.reach?.(v.t0, v.t1); if (more) { lo = Math.min(lo, more.lo); hi = Math.max(hi, more.hi); } if (!(hi > 0) || !(lo > 0)) return;
    const { p0, p1 } = withRoom(lo, hi, v.scale, clamp((this.legendBottom + (this.legendRight > this.plotW * 0.7 ? 28 : 10)) / this.plotH, 0.07, 0.34), clamp((this.footRoom + 22) / this.plotH, 0.07, 0.3)); v.p0 = p0; v.p1 = p1;
  }

  /** Every day's close, none left out: a ring on a day has to lie on the line. */
  #paintCloses(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    const v = this.view, { from, n, c } = this.days, a = clamp(Math.floor((v.t0 - from) / DAY) - 1, 0, n), b = clamp(Math.ceil((v.t1 - from) / DAY) + 1, 0, n); let up = false;
    ctx.strokeStyle = p.text; ctx.lineWidth = 1.7; ctx.lineJoin = 'round'; ctx.beginPath();
    for (let i = a; i < b; i++) { if (!(c[i]! > 0)) continue; const x = v.xOf(from + (i + 0.5) * DAY, pw), y = v.yOf(c[i]!, ph); if (up) ctx.lineTo(x, y); else { ctx.moveTo(x, y); up = true; } } ctx.stroke();
  }

  #paintCandles(ctx: CanvasRenderingContext2D, bars: Bars, p: Palette, pw: number, ph: number): void {
    const v = this.view, slot = pw * GRAIN_MS[bars.grain] / (v.t1 - v.t0), look = this.host.candles(); if (this.dye) { this.#paintDyed(ctx, this.dye, p, pw, ph); return; }
    let i = 0; while (i < bars.n && bars.end[i]! < v.t0) i++;
    if (slot < stickMinPx(screenRatio())) {
      // No room for a mark a candle: the line through the closes.
      ctx.strokeStyle = p.text; ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.beginPath(); let up = false;
      for (; i < bars.n && bars.t[i]! <= v.t1; i++) { const x = v.xOf((bars.t[i]! + bars.end[i]!) / 2, pw), y = v.yOf(bars.c[i]!, ph); if (up) ctx.lineTo(x, y); else { ctx.moveTo(x, y); up = true; } }
      ctx.stroke(); return;
    }
    const shape = candleShape(slot, this.base.width / this.#w), kind = shape.body < 3 && look.kind !== 'bars' ? 'filled' : look.kind, batch = new CandleBatch(kind, shape, 0, ph);
    const inks = [look.ink(false), look.ink(true)].map(k => shape.body < 3 ? { ...k, wick: k.body, tint: k.body, border: k.body, rim: 0 } : k) as [BatchInk, BatchInk];
    for (; i < bars.n && bars.t[i]! <= v.t1; i++) batch.add(v.xOf((bars.t[i]! + bars.end[i]!) / 2, pw), v.yOf(bars.h[i]!, ph), v.yOf(bars.l[i]!, ph), v.yOf(bars.o[i]!, ph), v.yOf(bars.c[i]!, ph), inks[bars.c[i]! >= bars.o[i]! ? 1 : 0]);
    batch.paint(ctx, { halo: p.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.75)', edge: 1, tint: 0 });
  }

  /**
   * The price in the colours of a reading, day by day: what it said, there where the price was. One broad line through the closes, for a candle's own
   * colours say up and down, and in some themes they are the same two. Grey where the reading had no place yet.
   */
  #paintDyed(ctx: CanvasRenderingContext2D, dye: Dye, p: Palette, pw: number, ph: number): void {
    const v = this.view, { from, n, c } = this.days, step = Math.max(1, Math.round((v.t1 - v.t0) / DAY / pw)), a = clamp(Math.floor((v.t0 - from) / DAY) - step, 0, n - 1), b = clamp(Math.ceil((v.t1 - from) / DAY) + step, 0, n - 1), all = new Path2D(), by = new Map<number, Path2D>(); let was = -1, x0 = 0, y0 = 0;
    const put = (i: number): void => {
      const x = v.xOf(from + (i + 0.5) * DAY, pw), y = v.yOf(c[i]! * this.factor(i), ph); if (!Number.isFinite(y)) return;
      if (was >= 0) { const q = dye.over(was + 1, i + 1), k = Number.isFinite(q) ? Math.round(q * 28) : -1; let path = by.get(k); if (!path) by.set(k, path = new Path2D()); for (const one of [path, all]) { one.moveTo(x0, y0); one.lineTo(x, y); } } was = i; x0 = x; y0 = y;
    };
    for (let i = a - a % step; i < b; i += step) if (i >= 0) put(i); put(b);
    ctx.save(); ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = p.bg; ctx.globalAlpha = 0.85; ctx.lineWidth = 7.5; ctx.stroke(all); ctx.globalAlpha = 1; ctx.lineWidth = 4.5; for (const [k, path] of by) { ctx.strokeStyle = k < 0 ? p.line : dye.ink(k / 28); ctx.stroke(path); } ctx.restore();
  }

  /** Bands over a line, cool at the foot and warm at the top as this chart has always had them, each with its number at its newest end; fainter before the day it was published. */
  #paintBands(ctx: CanvasRenderingContext2D, l: ChartLine, at: readonly number[], p: Palette, pw: number, ph: number): void {
    const v = this.view, { from, n } = this.days, step = Math.max(1, Math.floor((v.t1 - v.t0) / DAY / pw * 2)), a = clamp(Math.floor((v.t0 - from) / DAY) - step, 0, n - 1), b = clamp(Math.ceil((v.t1 - from) / DAY) + step, 0, n - 1), on: number[] = [];
    for (let i = a - a % step; i < b; i += step) if (l.data[i]! > 0) on.push(i); if (l.data[b]! > 0) on.push(b); if (on.length < 2) return;
    const x = on.map(i => v.xOf(from + (i + 0.5) * DAY, pw)), born = clamp(v.xOf(from + (l.since + 0.5) * DAY, pw), 0, pw), y = at.map(k => on.map(i => v.yOf(l.data[i]! * this.factor(i) * k, ph))), end = Math.min(pw - 12, x[x.length - 1]! + 9); ctx.save();
    for (let k = 0; k + 1 < at.length; k++) {
      const lo = y[k]!, hi = y[k + 1]!, path = new Path2D(); x.forEach((q, i) => { if (i) path.lineTo(q, lo[i]!); else path.moveTo(q, lo[i]!); }); for (let i = x.length - 1; i >= 0; i--) path.lineTo(x[i]!, hi[i]!); path.closePath();
      ctx.fillStyle = BANDS[Math.round(k / Math.max(1, at.length - 2) * (BANDS.length - 1))]!; 
      for (const [x0, x1, alpha] of [[0, born, 0.45], [born, pw, 1]] as const) if (x1 > x0) { ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, ph); ctx.clip(); ctx.globalAlpha = alpha * (p.dark ? 0.3 : 0.26); ctx.fill(path); ctx.restore(); }
      const foot = lo[lo.length - 1]!, top = hi[hi.length - 1]!; if (foot - top >= 11 && end > x[0]!) { ctx.globalAlpha = 0.85; ctx.fillStyle = p.text; ctx.font = SMALL; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(k + 1), end, (foot + top) / 2); }
    }
    ctx.restore();
  }

  /** The line over the price within reach of a point of the plot; with an id, that one alone. */
  lineUnder(x: number, y: number, reach = 5, only?: string): ChartLine | null {
    if (this.flat !== 0 || !this.days.n) return null;
    const v = this.view, pw = this.plotW, ph = this.plotH, { from, n } = this.days, d = dayAt(this.days, v.tOf(x, pw)), span = Math.max(1, Math.ceil(reach * (v.t1 - v.t0) / DAY / pw)); let best: ChartLine | null = null, least = reach;
    for (const l of this.lines) if (only === undefined || l.id === only) for (let i = Math.max(1, d - span); i <= Math.min(n - 1, d + span); i++) {
      const p0 = l.data[i - 1]!, p1 = l.data[i]!; if (!(p0 > 0) || !(p1 > 0)) continue;
      const off = distToSegment({ x, y }, { a: { x: v.xOf(from + (i - 0.5) * DAY, pw), y: v.yOf(p0, ph) }, b: { x: v.xOf(from + (i + 0.5) * DAY, pw), y: v.yOf(p1, ph) } }); if (off < least) { least = off; best = l; }
    }
    return best;
  }
  /** The line pointed at, over the chart: stronger, with its name and what it stood at that day beside the pointer. */
  #paintLit(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number, day: number): void {
    const asked = this.#askedLine, mine = this.lines.find(l => l.id === (asked?.id ?? this.#line)), on = this.lines.filter(l => l === mine || this.lit.includes(l.id)); if (!on.length) return;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); if (asked && mine) this.#paintBeyond(ctx, mine, asked, pw, ph); for (const l of on) this.#paintLine(ctx, { ...l, width: l.width + 1.4 }, pw, ph, this.view, 0, p); ctx.restore();
    // Its name, until the card that tells more of it is there.
    const q = this.pointer, value = mine?.data[day]; if (!mine || !q || asked || !(value! > 0)) return;
    const name = this.#nameOf(mine), said = macroPrice(value!); ctx.save(); ctx.font = BOLD; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const a = ctx.measureText(name).width, w = a + ctx.measureText(said).width + 36, x = q.x + 14 + w < pw ? q.x + 14 : q.x - 14 - w, y = clamp(q.y - 30, 4, ph - 24);
    ctx.globalAlpha = 0.95; ctx.fillStyle = p.panel; ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), 20, 3); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = mine.color; ctx.fillRect(x + 7, y + 9, 10, 3); ctx.fillStyle = p.text; ctx.fillText(name, x + 22, y + 11); ctx.fillText(said, x + 30 + a, y + 11); ctx.restore();
  }

  #nameOf(l: ChartLine): string { const name = l.whole ?? l.name; return l.by === 1 ? name : `${name} ${multipleText(l.by)}`; }
  /** The room between the price and a line on the days beyond it, on the side asked about: the stretch pointed at stronger up to that day, as a bar fills. */
  #paintBeyond(ctx: CanvasRenderingContext2D, l: ChartLine, { streak, day }: { readonly streak: Streak; readonly day: number }, pw: number, ph: number): void {
    const v = this.view, { from, n, c } = this.days, beyond = isBeyond(i => c[i]!, i => l.data[i]!, streak.side), step = Math.max(1, Math.floor(0.8 * (v.t1 - v.t0) / DAY / pw)), a = clamp(Math.floor((v.t0 - from) / DAY) - step, 0, n), b = clamp(Math.ceil((v.t1 - from) / DAY) + step, 0, n), x = (i: number): number => v.xOf(from + (i + 0.5) * DAY, pw), body = new Path2D(), half = Math.max(0.4, 0.5 * (x(step) - x(0)));
    for (let i = a - a % step; i < b; i += step) {
      if (i < 0 || !beyond(i)) continue; let j = i; while (j + step < b && beyond(j + step)) j += step;
      body.moveTo(x(i) - half, v.yOf(l.data[i]!, ph)); for (let k = i; k <= j; k += step) body.lineTo(x(k), v.yOf(l.data[k]!, ph)); body.lineTo(x(j) + half, v.yOf(l.data[j]!, ph)); body.lineTo(x(j) + half, v.yOf(c[j]!, ph)); for (let k = j; k >= i; k -= step) body.lineTo(x(k), v.yOf(c[k]!, ph)); body.lineTo(x(i) - half, v.yOf(c[i]!, ph)); body.closePath(); i = j;
    }
    ctx.fillStyle = l.color; ctx.globalAlpha = 0.34; ctx.fill(body); const own = streak.now; if (own) { const x0 = x(own.stretch.from) - half, x1 = x(day) + half; ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, ph); ctx.clip(); ctx.globalAlpha = 0.6; ctx.fill(body); ctx.restore(); } ctx.globalAlpha = 1;
  }

  // ---- how long it stayed there ------------------------------------------------------------------------------------------------------

  /**
   * What the pointer rests on, and how long the price or the reading had been beyond it by the day pointed at: a line over the price (a finger reaches further
   * than a mouse, and one whose card is open is let go of a little later, so that a hand can follow it along), or a stretch beyond the level in a strip.
   */
  #askOf(q: Pointer | null, p: Palette): { asked: Asked; line: ChartLine | null } | null {
    if (!q || this.#dragging || this.led || this.flat !== 0 || this.tools?.cursor() || q.x >= this.plotW) return null; const { days } = this, { n, c } = days;
    if (q.region === 'plot') {
      const l = this.lineUnder(q.x, q.y, q.touch ? 12 : 5) ?? (this.#askedLine ? this.lineUnder(q.x, q.y, 16, this.#askedLine.id) : null); if (!l) return null; const day = knownDay(l.data, this.day), at = l.data[day]!; if (!(at > 0) || !(c[day]! > 0)) return null;
      const read = (i: number): number => c[i]!, line = (i: number): number => l.data[i]!, side = rareSide(countsOf(read, line, n)) ?? (c[day]! < at ? 'below' : 'above'), streak = streakOn(read, line, side, day, n);
      return { line: l, asked: { name: this.#nameOf(l), color: l.color, said: macroPrice(at), level: null, streak, days, touch: q.touch, x: q.x, y: this.view.yOf(at, this.plotH), under: !q.touch && c[day]! >= at } };
    }
    const at = q.region === 'strip' ? this.#levelAt(q, p) : null; if (!at || at.l.carded || at.l.ring !== undefined) return null;
    const { s, r, l, day } = at, line = (): number => l.v, streak = streakOn(l.read, line, rarerSide(countsOf(l.read, line, n)), day, n); if (!streak.now || streak.now.back) return null;
    return { line: null, asked: { name: s.name, color: l.ink ?? s.color, said: l.say(l.read(day)), level: l.say(l.v), streak, days, touch: q.touch, x: q.x, y: r.top + 8, under: false } };
  }
  #unask(): void { const { wait, told } = this.#rest; window.clearTimeout(wait); this.#rest = { since: 0, wait: 0, told: false }; this.#askedLine = null; if (told) this.onAsk(null); }
  /** It is told once the pointer has rested on something a moment, and from then on at once for whatever it comes to, until there is nothing under it. */
  #ask(q: Pointer | null, p: Palette): void {
    const at = this.#askOf(q, p), rest = this.#rest; if (!at) { this.#unask(); return; }
    if (!rest.since) { rest.since = performance.now(); rest.wait = window.setTimeout(() => this.invalidateOver(), RESTS + 12); }
    if (!rest.told && !q!.touch && performance.now() - rest.since < RESTS) return; rest.told = true; this.#askedLine = at.line ? { id: at.line.id, streak: at.asked.streak, day: knownDay(at.line.data, this.day) } : null; this.onAsk(at.asked);
  }

  /** A line over the price: whole and solid from the day it was published, fainter before it. */
  #paintLine(ctx: CanvasRenderingContext2D, l: ChartLine, pw: number, ph: number, v: MacroView, top: number, p: Palette): void {
    const k = this.#glideOf(l.id), at = (i: number): number => v.yOf(l.data[i]! * this.factor(i) * k, ph) + top;
    this.#stroke(ctx, l.data, l.since, at, pw, l.color, l.width, l.ghost ? [0.1, 5] : l.dashed ? [6, 5] : [], p, !l.ghost);
  }
  /** A line sent to another multiple goes there rather than jumping: `k` is where it comes from, as a part of where it now belongs. */
  glide(id: string, k: number): void { if (reducedMotion() || document.hidden || !(k > 0) || k === 1) return; this.#glides.set(id, { k, left: 1, clock: journey(320) }); this.invalidate(); }
  #glideOf(id: string): number { const g = this.#glides.get(id); return g ? g.k ** g.left : 1; }
  /** Beside the end of a line drawn at a multiple of itself, that multiple; over the line where its end is past the plot's. A phone has no room for it: its legend says it. */
  #paintMultiples(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    if (this.flat !== 0 || this.#w < NARROW) return; const v = this.view, { from, n } = this.days, said: { text: string; color: string; x: number; y: number }[] = []; ctx.save(); ctx.font = BOLD; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    for (const l of this.lines) {
      if (l.by === 1 || l.ghost) continue; const i = knownDay(l.data, clamp(Math.floor((v.tOf(pw, pw) - from) / DAY), 0, n - 1)), at = l.data[i]!; if (!(at > 0)) continue;
      const text = multipleText(l.by), w = ctx.measureText(text).width, end = v.xOf(from + (i + 0.5) * DAY, pw) + 7, x = Math.min(end, pw - w - 5), y = v.yOf(at * this.#glideOf(l.id), ph) - (x < end ? 11 : 0); if (y >= 8 && y <= ph - 8 && x >= 4) said.push({ text, color: l.color, x, y });
    }
    let last = -Infinity;
    for (const { text, color, x, y: own } of said.sort((a, b) => a.y - b.y)) {
      const y = Math.max(own, last + 13); last = y; ctx.strokeStyle = p.bg; ctx.lineWidth = 4; ctx.globalAlpha = 0.85; ctx.strokeText(text, x, y); ctx.globalAlpha = 1; ctx.fillStyle = color; ctx.fillText(text, x, y);
    }
    ctx.restore();
  }
  #stroke(ctx: CanvasRenderingContext2D, data: Float64Array, since: number, at: (i: number) => number, pw: number, color: string, width: number, dash: readonly number[], p: Palette, mark = true): void {
    const v = this.view, { from, n } = this.days, perDay = pw * DAY / (v.t1 - v.t0), step = Math.max(1, Math.floor(0.8 / perDay));
    const a = clamp(Math.floor((v.t0 - from) / DAY) - step, 0, n), b = clamp(Math.ceil((v.t1 - from) / DAY) + step, 0, n);
    const run = (i0: number, i1: number, alpha: number): void => {
      if (i1 <= i0) return;
      const path = new Path2D(); let on = false;
      const put = (i: number): void => { const y = data[i]!; if (!Number.isFinite(y) || !(Number.isFinite(at(i)))) { on = false; return; } const x = v.xOf(from + (i + 0.5) * DAY, pw), yy = clamp(at(i), -4000, 8000); if (on) path.lineTo(x, yy); else { path.moveTo(x, yy); on = true; } };
      for (let i = i0; i < i1; i += step) put(i);
      put(i1 - 1);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.setLineDash([]); ctx.globalAlpha = 0.75 * alpha; ctx.strokeStyle = p.bg; ctx.lineWidth = width + 2.4; ctx.stroke(path);
      ctx.setLineDash([...dash]); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(path);
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    };
    // From the first day in view, on a multiple of the step, so a line does not shimmer as it is dragged.
    const i0 = a - a % step, turn = clamp(since, i0, b);
    run(i0, Math.min(b, turn + 1), 0.42); run(turn, b, 1);
    if (mark && since > a && since < b && Number.isFinite(data[since]!)) {
      const x = v.xOf(from + (since + 0.5) * DAY, pw), y = at(since);
      ctx.fillStyle = p.bg; ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
  }

  #paintHalvings(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    const v = this.view; ctx.save(); ctx.font = SMALL; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left'; ctx.lineWidth = 1;
    const wide = ctx.measureText(t('Halving {year}', { year: '2024' })).width + 12, close = HALVINGS.some((at, i) => i > 0 && v.xOf(at, pw) - v.xOf(HALVINGS[i - 1]!, pw) < wide);
    for (const at of HALVINGS) {
      const x = Math.round(v.xOf(at, pw)) + 0.5; if (x < -2 || x > pw + 2) continue;
      ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.75; ctx.setLineDash([2, 4]); line(ctx, x, 0, x, ph); ctx.setLineDash([]);
      ctx.fillStyle = p.muted; ctx.globalAlpha = 1; ctx.fillText(close ? '½' : t('Halving {year}', { year: String(new Date(at).getUTCFullYear()) }), x + 4, ph - 5);
    }
    ctx.restore();
  }

  /** The great turns by name: the price, and under a low how far it had fallen from the high before it. The largest in view, none over another. */
  /** Where the great turns are named, for the drawings' own words to keep clear of. */
  #named: { x0: number; x1: number; y0: number; y1: number }[] = [];
  #paintTurns(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    this.#named = []; if (!this.turns.length || this.flat !== 0) return;
    const v = this.view, { from, h } = this.days, inView = this.turns.filter(q => { const x = v.xOf(from + (q.day + 0.5) * DAY, pw); return x > 8 && x < pw - 8; });
    const most = Math.max(4, Math.round(pw / 130)), taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
    ctx.save(); ctx.font = BOLD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const q of [...inView].sort((a, b) => b.size - a.size).slice(0, most * 2)) {
      if (taken.length >= most) break;
      const x = v.xOf(from + (q.day + 0.5) * DAY, pw), y = v.yOf(q.p, ph), up = q.side === 'high';
      let text = macroPrice(q.p);
      if (!up) { let top = 0; for (let i = 0; i < q.day; i++) if (h[i]! > top) top = h[i]!; if (top > q.p) text += ` ${changeText(q.p / top - 1)}`; }
      const w = ctx.measureText(text).width + 8, cx = clamp(x, w / 2 + 2, pw - w / 2 - (this.striped ? STRIPE_WORDS : 2)), cy = y + (up ? -13 : 13), box = { x0: cx - w / 2 - 3, x1: cx + w / 2 + 3, y0: cy - 9, y1: cy + 9 };
      if (cy < 9 || (cy < this.legendBottom && box.x0 < this.legendRight) || cy > ph - 16 || taken.some(o => o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0)) continue;
      taken.push(box);
      ctx.globalAlpha = 0.78; ctx.fillStyle = p.bg; ctx.fillRect(cx - w / 2, cy - 7.5, w, 15); ctx.globalAlpha = 1; ctx.fillStyle = p.text; ctx.fillText(text, cx, cy + 0.5);
    }
    ctx.restore(); this.#named = taken;
  }

  /** Coins by the day they last moved, on the price of that day: the area is the coins, on one scale for every price and every day. Days lit up (`lit`) grow where even the largest would be too small to see. */
  #paintDiscs(ctx: CanvasRenderingContext2D, on: readonly OnDay[], loss: boolean, p: Palette, pw: number, ph: number, least: number, lit = false): void {
    const v = this.view, { from, c } = this.days, young = this.days.n - 30, seen: { x: number; y: number; r: number; young: boolean }[] = [], top = lit ? Math.max(...on.map(q => q.coins), 1) : 0, by = lit ? Math.max(1, 9 / (14 * Math.sqrt(top / 1e5))) : 1; ctx.save(); ctx.fillStyle = loss ? LOSS : PROFIT; ctx.strokeStyle = loss ? (p.dark ? '#c084fc' : '#7e22ce') : (p.dark ? '#2dd4bf' : '#0f766e');
    for (const q of on) { const r = 14 * by * Math.sqrt(q.coins / 1e5); if (r < least || q.day >= this.days.n) continue; const x = v.xOf(from + (q.day + 0.5) * DAY, pw); if (x > -40 && x < pw + 40) seen.push({ x, y: v.yOf(c[q.day]! * this.factor(q.day), ph), r: Math.min(34, r), young: q.day >= young }); }
    seen.sort((a, b) => b.r - a.r);
    // Coins of the last month move on every day: rings only, so that they are not read as held.
    for (const q of seen.slice(0, 900)) { ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 2 * Math.PI); if (lit) { ctx.save(); ctx.globalAlpha = 0.85; ctx.strokeStyle = p.bg; ctx.lineWidth = 3.6; ctx.stroke(); ctx.restore(); } ctx.globalAlpha = q.young ? 0.05 : lit ? 0.4 : 0.26; ctx.fill(); ctx.globalAlpha = 0.9; ctx.lineWidth = q.r > 4 ? 1.4 : 0.8; ctx.stroke(); } ctx.restore();
  }
  #paintBubbles(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    for (const b of this.bubblesIn()) {
      ctx.globalAlpha = 0.28; ctx.fillStyle = p.poc; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 2 * Math.PI); ctx.fill();
      ctx.globalAlpha = 0.95; ctx.strokeStyle = p.poc; ctx.lineWidth = this.arcs?.day === b.day ? 2.5 : 1.2; ctx.stroke();
    }
    ctx.globalAlpha = 1; void pw; void ph;
  }
  /** The largest of the bubbles in view, as they stand on the chart. */
  bubblesIn(): { day: number; coins: number; x: number; y: number; r: number }[] {
    if (!this.bubbles.length || !this.days.n) return [];
    const v = this.view, pw = this.plotW, ph = this.plotH, { from, h } = this.days, seen: { day: number; coins: number; x: number }[] = [];
    for (const b of this.bubbles) { const x = v.xOf(from + (b.day + 0.5) * DAY, pw); if (x > -20 && x < pw + 20) seen.push({ day: b.day, coins: b.coins, x }); }
    seen.sort((a, b) => b.coins - a.coins);
    const kept = seen.slice(0, Math.round(clamp(pw / 16, 24, 110))), top = kept[0]?.coins ?? 1;
    return kept.map(b => { const r = 3 + 19 * Math.sqrt(b.coins / top); return { ...b, r, y: v.yOf(h[b.day]! * this.factor(b.day), ph) - r - 4 }; });
  }

  /** From each day a move's coins had lain since, a line to the day they moved: as thick as they were many. */
  #paintArcs(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    const a = this.arcs; if (!a) return;
    const v = this.view, { from, c } = this.days, at = (d: number): [number, number] => [v.xOf(from + (d + 0.5) * DAY, pw), v.yOf((c[clamp(d, 0, this.days.n - 1)] ?? 1) * this.factor(d), ph)];
    const [x1, y1] = at(a.day), most = Math.max(...a.from.map(q => q.coins), 1);
    ctx.save(); ctx.strokeStyle = p.poc; ctx.lineCap = 'round';
    for (const q of a.from) {
      const [x0, y0] = at(Math.max(0, q.day)), k = q.coins / most, lift = Math.min(y0, y1) - 24 - 0.16 * Math.abs(x1 - x0);
      ctx.globalAlpha = 0.18 + 0.55 * Math.sqrt(k); ctx.lineWidth = 0.8 + 7 * Math.sqrt(k); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2, lift, x1, y1); ctx.stroke();
    }
    ctx.restore();
  }

  #paintBand(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    const b = this.band; if (!b || this.flat !== 0) return;
    const v = this.view, y0 = v.yOf(b.hi, ph), y1 = v.yOf(b.lo, ph), { from } = this.days;
    ctx.save(); ctx.fillStyle = p.accent; ctx.globalAlpha = 0.1; ctx.fillRect(0, y0, pw, y1 - y0);
    // Each visit stands out within it, from the first of its days to the last.
    ctx.globalAlpha = 0.26; for (const s of b.visits) { const x0 = v.xOf(from + s.from * DAY, pw), x1 = v.xOf(from + (s.to + 1) * DAY, pw); ctx.fillRect(x0, y0, Math.max(2, x1 - x0), y1 - y0); }
    ctx.globalAlpha = 0.7; ctx.strokeStyle = p.accent; ctx.lineWidth = 1; line(ctx, 0, Math.round(y0) + 0.5, pw, Math.round(y0) + 0.5); line(ctx, 0, Math.round(y1) + 0.5, pw, Math.round(y1) + 0.5);
    ctx.restore();
  }

  // ---- what the coins cost ---------------------------------------------------------------------------------------------------------

  /**
   * The coins there by what they last cost, week by week. The same map is laid twice, in the colour of a loss above the price and in that of a
   * profit under it, each cut along the days' own closes: the edge between them is the price itself, never a blend of the two colours.
   */
  #paintHolders(ctx: CanvasRenderingContext2D, p: Palette, pw: number, ph: number): void {
    const cost = this.cost!, who = this.holders as Holders, v = this.view, end = this.days.from + this.days.n * DAY;
    if (!this.#map || this.#map.cost !== cost || this.#map.who !== who || this.#map.dark !== p.dark) this.#map = { cost, who, dark: p.dark, images: holderImages(cost, who, p.dark) };
    const x0 = v.xOf(cost.time(0) - cost.every / 2, pw), x1 = v.xOf(cost.time(cost.cols - 1) + cost.every / 2, pw), y = (q: number): number => v.yOf(q, ph), right = Math.min(pw + 2, v.xOf(Math.min(end, cost.time(cost.cols - 1) + cost.every / 2), pw));
    const closes = this.#closes(pw, ph); if (closes.length < 2 || right <= 0) return;
    for (const [image, edge] of [[this.#map.images.loss, -20], [this.#map.images.profit, ph + 20]] as const) {
      const cut = new Path2D(); cut.moveTo(closes[0]![0], edge); for (const [x, at] of closes) cut.lineTo(x, at); const last = closes[closes.length - 1]!; cut.lineTo(Math.max(last[0], right), last[1]); cut.lineTo(Math.max(last[0], right), edge); cut.closePath();
      ctx.save(); ctx.globalAlpha = this.tint * this.#hush; ctx.clip(cut); ctx.beginPath(); ctx.rect(-10, -20, right + 10, ph + 40); ctx.clip(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      this.#layMap(ctx, image, x0, x1, y, pw, ph); ctx.restore();
    }
  }
  /** The days' closes in view, as drawn, at most one a pixel. */
  #closes(pw: number, ph: number): [number, number][] {
    const v = this.view, d = this.#measuredDays().out, perDay = pw * DAY / (v.t1 - v.t0), step = Math.max(1, Math.floor(0.9 / perDay)), a = clamp(Math.floor((v.t0 - d.from) / DAY) - step, 0, d.n), b = clamp(Math.ceil((v.t1 - d.from) / DAY) + step, 0, d.n), out: [number, number][] = [];
    for (let i = a; i < b; i += step) { const q = d.c[i]!; if (q > 0) out.push([v.xOf(d.from + (i + 0.5) * DAY, pw), clamp(v.yOf(q, ph), -1e5, 1e5)]); }
    return out;
  }
  #layMap(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, x0: number, x1: number, y: (q: number) => number, pw: number, ph: number): void {
    const cost = this.cost!, top = 10 ** (cost.low + (cost.rows - 0.5) / cost.per), foot = 10 ** (cost.low - 0.5 / cost.per);
    if (this.flat === 0 && this.view.scale === 'log') ctx.drawImage(image, x0, y(top), x1 - x0, y(foot) - y(top));
    else if (this.flat === 0) {
      // Dollars evenly spaced: each price step as tall as it is there.
      const step = 2; for (let r = 0; r < cost.rows; r += step) { const a = y(10 ** (cost.low + (r - 0.5) / cost.per)), b = y(10 ** (cost.low + (r + step - 0.5) / cost.per)); if (a < -2 || b > ph + 2) continue; ctx.drawImage(image, 0, Math.max(0, cost.rows - r - step), cost.cols, step, x0, b, x1 - x0, a - b + 0.5); }
    } else {
      // Turned to multiples: each week moves up or down as its measure stood then.
      const wide = (x1 - x0) / cost.cols; for (let c = 0; c < cost.cols; c++) { const x = x0 + c * wide; if (x > pw || x + wide < 0) continue; const k = this.factor(dayAt(this.days, cost.time(c) - DAY)); if (!Number.isFinite(k)) continue; const a = y(top * k), b = y(foot * k); ctx.drawImage(image, c, 0, 1, cost.rows, x, a, wide + 0.6, b - a); }
    }
  }

  /** The coins there by what they last cost, on the day pointed at: in profit under the price, at a loss above it. Bars, or on a phone a stripe. */
  #paintLadder(ctx: CanvasRenderingContext2D, p: Palette): void {
    const w = this.ladderW, cost = this.cost; if (!w || !cost) return;
    const x0 = this.plotW, ph = this.plotH, v = this.view, day = this.day, at = this.days.from + (day + 1) * DAY, col = cost.columnAt(at), close = this.days.c[day]!;
    ctx.fillStyle = p.panel; ctx.globalAlpha = 1; ctx.fillRect(x0, 0, w, ph); ctx.strokeStyle = p.line; ctx.lineWidth = 1; line(ctx, x0 + 0.5, 0, x0 + 0.5, ph);
    if (col < 0) return;
    const who: Holders = this.holders === 'old' ? 'old' : 'all', coins = cost.column(col, who), least = 3, bins: { y0: number; y1: number; n: number; old: number; p: number; r0: number; r1: number }[] = [];
    const old = who === 'all' ? cost.column(col, 'old') : null; let above = 0, below = cost.freeAt(col, who), most = 0;
    // A stripe is filled to its ends: the row that is cut there counts too.
    const reach = this.striped ? 0.5 : 0;
    for (let r = 0; r < cost.rows; r++) {
      const n = coins[r]!; if (!n) continue;
      const q = cost.price(r), won = n * cost.under(r, close); below += won; above += n - won;
      const y = v.yOf(q, ph); if (v.yOf(cost.price(r - reach), ph) < 0 || v.yOf(cost.price(r + reach), ph) > ph) continue;
      const last = bins[bins.length - 1];
      if (last && last.y1 - y < least && (last.p > close) === (q > close)) { last.n += n; last.old += old?.[r] ?? 0; last.y0 = Math.min(last.y0, y); last.r1 = r; } else bins.push({ y0: y, y1: y, n, old: old?.[r] ?? 0, p: q, r0: r, r1: r });
    }
    for (const b of bins) most = Math.max(most, b.n);
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, w, ph); ctx.clip();
    const keep = this.#guest?.edge ?? 0, full = w - 10 - keep, end = x0 + w - keep, y = v.yOf(close, ph);
    const inkOf = (loss: boolean): string => p.dark ? (loss ? '#c084fc' : '#2dd4bf') : (loss ? '#7e22ce' : '#0f766e'), all = above + below;
    if (this.striped) {
      // Each price's coins as the strength of their side's colour, in the inks they have behind the candles; a hair of the ground parts two prices, as in the map's stripes.
      const wide = w - 1 - keep, row = (top: number, foot: number, loss: boolean, k: number): void => { if (foot <= top) return; const ramp = coinRamp(loss, p.dark); ctx.globalAlpha = ramp[k + 3]! / 255; ctx.fillStyle = `rgb(${ramp[k]!},${ramp[k + 1]!},${ramp[k + 2]!})`; ctx.fillRect(x0 + 1, top, wide, foot - top); };
      bins.forEach((b, i) => {
        const foot = Math.min(v.yOf(cost.price(b.r0 - 0.5), ph), i ? v.yOf(cost.price(bins[i - 1]!.r1 + 0.5), ph) : Infinity), top = v.yOf(cost.price(b.r1 + 0.5), ph), gap = foot - top > 2.2 ? 0.6 : 0, k = 4 * Math.round(255 * (b.n / most) ** 0.42);
        // The price stands inside its own row: what is over it there is at a loss, what is under it in profit.
        row(top + gap, Math.min(foot, y), true, k); row(Math.max(top + gap, y), foot, false, k);
      });
      ctx.globalAlpha = 1; if (y > 0 && y < ph) { ctx.fillStyle = p.text; ctx.fillRect(x0, Math.round(y) - 0.5, wide + 1, 1.5); } ctx.restore();
      // A low chart has room for one of the two: the larger share.
      const lost = t('{share} at a loss', { share: shareText(above / all) }), won = t('{share} in profit', { share: shareText(below / all) }), both = 6 + this.#uprightLong(ctx, lost) + 8 + this.#uprightLong(ctx, won) + 20 <= ph;
      if (both || above > below) this.#sayUpright(ctx, p, lost, inkOf(true), 6, false); if (both || above <= below) this.#sayUpright(ctx, p, won, inkOf(false), ph - 20, true); return;
    }
    for (let i = 0; i < bins.length; i++) {
      const b = bins[i]!, next = bins[i + 1], y1 = b.y1 + 0.5, y0 = next ? Math.max(next.y1 + 0.5, y1 - 9) : y1 - least, tall = Math.max(1, y1 - y0 - (y1 - y0 > 2.5 ? 0.8 : 0)), color = b.p > close ? LOSS : PROFIT, wide = full * b.n / most;
      ctx.globalAlpha = p.dark ? 0.55 : 0.42; ctx.fillStyle = color; ctx.fillRect(x0 + 1, y0, wide, tall);
      // The part that had lain still for five months, darker inside it.
      if (old) { ctx.globalAlpha = 1; ctx.fillRect(x0 + 1, y0, full * Math.min(b.n, b.old) / most, tall); }
    }
    ctx.globalAlpha = 1;
    if (y > 0 && y < ph) { ctx.strokeStyle = p.text; ctx.setLineDash([3, 3]); line(ctx, x0, Math.round(y) + 0.5, x0 + w, Math.round(y) + 0.5); ctx.setLineDash([]); }
    // What it adds up to, over the bars: the share at a loss at the top, in profit at the foot, each on its own side of the price.
    ctx.font = BOLD; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const say = (text: string, sub: string, yy: number, color: string): void => {
      const wide = Math.max(ctx.measureText(text).width, ctx.measureText(sub).width) + 8; ctx.globalAlpha = 0.86; ctx.fillStyle = p.panel; ctx.fillRect(end - wide - 3, yy - 9, wide, 31); ctx.globalAlpha = 1;
      ctx.fillStyle = color; ctx.font = BOLD; ctx.fillText(text, end - 7, yy); ctx.fillStyle = p.muted; ctx.font = SMALL; ctx.fillText(sub, end - 7, yy + 14); ctx.font = BOLD;
    };
    const counted = (n: number): string => `${coinsText(n)} BTC`;
    say(t('{share} at a loss', { share: shareText(above / all) }), counted(above), 14, inkOf(true));
    say(t('{share} in profit', { share: shareText(below / all) }), counted(below), ph - 28, inkOf(false));
    ctx.restore(); ctx.textAlign = 'left';
  }
  /** How long those words are upright, their ground included. */
  #uprightLong(ctx: CanvasRenderingContext2D, text: string): number { ctx.save(); ctx.font = BOLD; const long = textRunsDown() ? downLength(ctx, text, 13) : ctx.measureText(text).width; ctx.restore(); return long + 8; }
  /** Words upright at the plot's right end, beside the stripe they are about, in the room the chart leaves after today: from `at` down, or with `foot` up to it. */
  #sayUpright(ctx: CanvasRenderingContext2D, p: Palette, text: string, color: string, at: number, foot: boolean): void {
    const long = this.#uprightLong(ctx, text), top = foot ? at - long : at, x = this.plotW - STRIPE_WORDS / 2; ctx.save(); ctx.font = BOLD;
    ctx.globalAlpha = 0.82; ctx.fillStyle = p.bg; ctx.fillRect(x - 7.5, top, 15, long); ctx.globalAlpha = 1; ctx.fillStyle = color;
    if (textRunsDown()) paintDown(ctx, text, x, top + 4, 13); else { ctx.translate(x, top + long - 4); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, 0, 0.5); } ctx.restore();
  }

  // ---- axis and strips -------------------------------------------------------------------------------------------------------------

  #paintAxis(ctx: CanvasRenderingContext2D, p: Palette, ticks: readonly number[], drawn: readonly KeyTag[]): void {
    const v = this.view, ph = this.plotH, x = this.#w - this.axisW, last = this.days.n - 1, close = this.days.c[last]! * this.factor(last), up = this.days.c[last]! >= this.days.o[last]!;
    ctx.fillStyle = p.panel; ctx.fillRect(x, 0, this.axisW, this.#h); ctx.strokeStyle = p.line; ctx.lineWidth = 1; line(ctx, x + 0.5, 0, x + 0.5, this.#h);
    const yClose = v.yOf(close, ph), here = yClose > -9 && yClose < ph + 9, wishes: KeyTag[] = [...drawn];
    this.lines.forEach((l, i) => { const y = l.ghost ? null : this.lineY(l); if (y !== null) wishes.push({ key: `line|${l.id}`, y, rank: i, text: this.#axisText(this.#lineNow(l)), older: false, color: l.color }); });
    this.#tags = placeKeyTags(wishes, here ? [{ y0: yClose - 9, y1: yClose + 9 }] : [], ph);
    ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = p.muted;
    for (const q of ticks) { const y = v.yOf(q, ph); if (y < 8 || y > ph - 8 || (here && Math.abs(y - yClose) < 15) || this.#tags.some(k => Math.abs(k.y - y) < TAG_H / 2 + 6)) continue; this.#axisFigure(ctx, this.#axisText(q), y); }
    paintKeyTags(ctx, this.#tags, x, this.axisW, p, this.slim);
    if (here) {
      const color = this.host.candles().ink(up).body; ctx.save(); ctx.strokeStyle = color; ctx.setLineDash([4, 3]); line(ctx, 0, Math.round(yClose) + 0.5, this.plotW, Math.round(yClose) + 0.5); ctx.restore();
      // On the narrow scale as short as the figures beside it: the stripe left of it stays whole, and the line at the top has the price in full.
      this.#axisTag(ctx, this.flat === 1 ? multipleText(close / this.unit) : this.slim ? axisPrice(close, true) : macroPrice(close).slice(1), clamp(yClose, 9, ph - 9), 9, color, textOn(color, 1, p));
    }
    // The lamp of the axis: the prices follow the candles, or stand where a hand has put them.
    ctx.font = SMALL; ctx.fillStyle = p.muted; ctx.textAlign = 'center';
    if (!this.auto && !this.led) { if (this.slim) ctx.textAlign = 'right'; ctx.fillText(t('Auto off'), this.slim ? this.#w - 3 : x + this.axisW / 2, ph - 8); }
    ctx.textAlign = 'left';
  }
  #axisText(q: number): string { return this.flat === 1 ? multipleText(q / this.unit) : axisPrice(q, this.slim); }
  #lineNow(l: ChartLine): number { for (let i = l.data.length - 1; i >= 0; i--) if (Number.isFinite(l.data[i]!)) return l.data[i]! * this.factor(i); return NaN; }
  /** Where a line stands on the axis now, where that is in view. */
  lineY(l: ChartLine): number | null { const y = this.view.yOf(this.#lineNow(l) * this.#glideOf(l.id), this.plotH); return y >= 6 && y <= this.plotH - 6 ? y : null; }
  /** The line whose tag is under a point of the axis. */
  tagAt(y: number): ChartLine | null { const k = this.#tags.find(q => q.key.startsWith('line|') && Math.abs(q.y - y) <= TAG_H / 2 + 1); return k ? this.lines.find(l => `line|${l.id}` === k.key) ?? null : null; }

  /** The lowest and highest reading in view, for a strip's own scale. */
  #range(s: ChartStrip): [number, number] | null {
    const v = this.view, { from, n } = this.days, a = clamp(Math.floor((v.t0 - from) / DAY), 0, n), b = clamp(Math.ceil((v.t1 - from) / DAY), 0, n); let lo = Infinity, hi = -Infinity;
    for (let i = a; i < b; i++) { const q = s.data[i]!; if (!Number.isFinite(q) || (s.log && !(q > 0))) continue; if (q < lo) lo = q; if (q > hi) hi = q; }
    if (!(hi >= lo)) return null;
    if (hi === lo) { hi += Math.abs(hi) * 0.1 || 1; lo -= Math.abs(lo) * 0.1 || 1; }
    return [lo, hi];
  }
  #stripScale(s: ChartStrip, top: number, h: number): ((q: number) => number) | null {
    const r = this.#range(s); if (!r) return null;
    const f = s.log ? Math.log : (x: number): number => x, lo = f(r[0]), hi = f(r[1]), y0 = top + 15, y1 = top + h - 6;
    return q => y1 - (f(q) - lo) / (hi - lo) * (y1 - y0);
  }
  #paintStrip(ctx: CanvasRenderingContext2D, s: ChartStrip, i: number, p: Palette, ticks: readonly { t: number; strong: boolean }[]): void {
    const top = this.stripTop(i), h = this.stripTall(i), plot = this.plotW, v = this.view, y = s.art ? null : this.#stripScale(s, top, h);
    ctx.save(); ctx.fillStyle = p.panel; ctx.fillRect(0, top, this.#w, h); ctx.strokeStyle = p.line; ctx.lineWidth = 1; line(ctx, 0, top + 0.5, this.#w, top + 0.5); line(ctx, this.#w - this.axisW + 0.5, top, this.#w - this.axisW + 0.5, top + h);
    ctx.beginPath(); ctx.rect(0, top + 1, plot, h - 1); ctx.clip();
    ctx.globalAlpha = 0.5; for (const k of ticks) { if (!k.strong) continue; const x = Math.round(v.xOf(k.t, plot)) + 0.5; line(ctx, x, top, x, top + h); } ctx.globalAlpha = 1;
    if (y) {
      for (const q of s.marks) { const yy = Math.round(y(q)) + 0.5; if (yy < top + 8 || yy > top + h - 2) continue; ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.7; ctx.setLineDash([3, 3]); line(ctx, 0, yy, plot, yy); ctx.setLineDash([]); ctx.globalAlpha = 1; }
      this.#paintRecord(ctx, s, top, h, p, plot);
      this.#stroke(ctx, s.data, s.since, i => y(s.data[i]!), plot, s.color, 1.5, [], p);
    }
    ctx.restore();
    if (s.art) { ctx.save(); s.art.paint(ctx, this.#stripRoom(i, p)); ctx.restore(); return; }
    ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = p.muted; const r = this.#range(s);
    if (r && y) for (const q of [r[1], r[0]]) this.#axisFigure(ctx, s.say(q), clamp(y(q), top + 9, top + h - 8));
    // A strip pulled tall says what lies between its ends too.
    const steps = Math.floor((h - 21) / 52); if (r && y && steps > 1) for (let k = 1; k < steps; k++) { const f = k / steps, q = s.log ? Math.exp(Math.log(r[0]) + f * Math.log(r[1] / r[0])) : r[0] + f * (r[1] - r[0]), yy = y(q); this.#axisFigure(ctx, s.say(q), yy); ctx.globalAlpha = 0.45; ctx.strokeStyle = p.line; line(ctx, 0, Math.round(yy) + 0.5, plot, Math.round(yy) + 0.5); ctx.globalAlpha = 1; }
  }
  /**
   * The days the reading was among the highest or the lowest twentieth of all there had been until then: marked along the strip's top or foot.
   * Hollow before the day it was published, when nobody was watching it; what is solid is its record.
   */
  #paintRecord(ctx: CanvasRenderingContext2D, s: ChartStrip, top: number, h: number, p: Palette, pw: number): void {
    const v = this.view, { from, n } = this.days, a = clamp(Math.floor((v.t0 - from) / DAY), 0, n), b = clamp(Math.ceil((v.t1 - from) / DAY), 0, n);
    for (const side of ['high', 'low'] as const) {
      const hot = (i: number): boolean => side === 'high' ? s.place[i]! >= 0.95 : s.place[i]! <= 0.05, yy = side === 'high' ? top + 2 : top + h - 5;
      for (let i = a; i < b; i++) {
        if (!hot(i)) continue;
        let j = i; while (j + 1 < b && (hot(j + 1) || (j + 2 < b && hot(j + 2))) && (j + 1 < s.since) === (i < s.since)) j++;
        const x0 = v.xOf(from + i * DAY, pw), x1 = Math.max(x0 + 1.5, v.xOf(from + (j + 1) * DAY, pw));
        if (i >= s.since) { ctx.fillStyle = p.text; ctx.globalAlpha = 0.75; ctx.fillRect(x0, yy, x1 - x0, 3); } else { ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.8; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, yy + 0.5, Math.max(1, x1 - x0 - 1), 2); }
        ctx.globalAlpha = 1; i = j;
      }
    }
  }
  /** The strip under a point, and the one whose name was pressed. */
  stripAt(y: number): ChartStrip | null { const at = this.#stripsAt, q = y - this.plotH; return q < 0 ? null : this.strips.find((_, i) => q < at[i + 1]!) ?? null; }

  // ---- what follows the pointer ----------------------------------------------------------------------------------------------------

  /** The grip on every strip's top edge; the one under the pointer or held shows the whole edge. */
  #paintEdges(ctx: CanvasRenderingContext2D, p: Palette): void {
    const wide = this.#w - this.axisW, x = Math.round(this.plotW / 2); ctx.save();
    this.strips.forEach((_, i) => {
      const y = this.stripTop(i), on = i === this.#edge; if (on) { ctx.globalAlpha = 0.55; ctx.fillStyle = p.text; ctx.fillRect(0, y - 1, wide, 2); }
      ctx.globalAlpha = 1; ctx.fillStyle = p.panel; ctx.strokeStyle = on ? p.text : p.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x - 19.5, y - 3.5, 40, 7, 3.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = on ? p.text : p.muted; for (const k of [-6, 0, 6]) ctx.fillRect(x + k - 1, y - 1, 3, 2);
    });
    ctx.restore();
  }

  #paintOver(): void {
    if (!this.#w) return;
    const ctx = this.over.getContext('2d')!, r = this.over.width / Math.max(1, this.root.getBoundingClientRect().width), p = this.host.palette(), q = this.pointer, pw = this.plotW, ph = this.plotH, v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.over.width, this.over.height); ctx.setTransform(r, 0, 0, r, 0, 0);
    if (!this.days.n) return;
    const day = this.day; if (day !== this.#pointed) { this.#pointed = day; this.onPoint(day); }
    this.#paintLadder(ctx, p); const free = this.tools?.cursor() ? null : q; this.#guest?.heed?.(free); this.#heard();
    this.strips.forEach((s, i) => {
      if (s.art) { ctx.save(); s.art.follow(ctx, this.#stripRoom(i, p), free); ctx.restore(); return; }
      const top = this.stripTop(i), y = this.#stripScale(s, top, this.stripTall(i)), known = knownDay(s.data, day), value = s.data[known]!, x = v.xOf(this.days.from + (known + 0.5) * DAY, pw), place = s.place[known]!;
      ctx.font = BOLD; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; const name = s.name, wide = ctx.measureText(name).width, said = Number.isFinite(value) ? s.say(value) : '–', stands = Number.isFinite(place) ? t('higher than {share} of the days before', { share: shareText(place) }) : '';
      const far = 25 + wide + ctx.measureText(said).width, long = stands ? ctx.measureText(stands).width : 0, under = long > 0 && far + 8 + long > pw - (this.keysWide[i] ?? 0), told = long > 0 && !(under && free?.region === 'strip' && this.stripAt(free.y) === s);
      ctx.globalAlpha = 0.8; ctx.fillStyle = p.panel; ctx.fillRect(4, top + 6, far + (told && !under ? long + 10 : 0) - 7, 13); if (told && under) ctx.fillRect(4, top + 19, long + 18, 13); ctx.globalAlpha = 1;
      ctx.fillStyle = s.color; ctx.fillRect(6, top + 9, 7, 7); ctx.fillStyle = p.text; ctx.fillText(name, 17, top + 7); ctx.fillText(said, 25 + wide, top + 7); ctx.font = FONT; ctx.fillStyle = p.muted; if (told) ctx.fillText(stands, under ? 17 : far + 8, top + (under ? 20 : 7));
      if (y && Number.isFinite(value) && x >= 0 && x <= pw) { ctx.fillStyle = p.bg; ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y(value), 3, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); }
    });
    this.#paintEdges(ctx, p);
    if (this.glow && this.flat === 0) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, this.plotH); ctx.clip(); this.#paintDiscs(ctx, this.glow.on, this.glow.loss, p, pw, this.plotH, 1.2, true); ctx.restore(); }
    this.#ask(q, p); this.#paintLit(ctx, p, pw, ph, day);
    const guest = this.#guest; if (guest) { ctx.save(); guest.over(ctx, this.#guestRoom(p)); ctx.restore(); }
    if (this.flat === 0 && !this.led && !this.#bare) this.host.paintEditing(ctx, this.projection);
    if (!q || q.region === 'axis') { if (q) this.#paintPriceTag(ctx, q.y, p); return; }
    if (q.region === 'ladder') { ctx.strokeStyle = p.muted; ctx.setLineDash([3, 3]); line(ctx, 0, Math.round(q.y) + 0.5, this.#w - this.axisW, Math.round(q.y) + 0.5); ctx.setLineDash([]); this.#paintPriceTag(ctx, q.y, p); return; }
    if (q.region === 'strip' && q.x >= pw) return;
    const under = this.barUnder(q.x), x = Math.round(under?.x ?? q.x) + 0.5;
    ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.globalAlpha = 0.9; line(ctx, x, 0, x, this.#h - FOOT_H);
    if (q.region === 'plot') line(ctx, 0, Math.round(q.y) + 0.5, this.#w - this.axisW, Math.round(q.y) + 0.5);
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (q.region === 'plot') this.#paintPriceTag(ctx, q.y, p); else if (q.region === 'strip' && free) this.#paintLevel(ctx, p, free);
    // On a phone the day itself, as the legend and the gauges there go by it.
    const text = under && !compactBar() ? barWords(under.bars.t[under.i]!, under.bars.grain) : dayWords(under ? this.days.from + this.day * DAY : v.tOf(q.x, pw)); ctx.font = BOLD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12, cx = clamp(x, w / 2, pw - w / 2); ctx.fillStyle = p.text; ctx.fillRect(cx - w / 2, this.#h - FOOT_H + 2, w, FOOT_H - 4); ctx.fillStyle = p.bg; ctx.fillText(text, cx, this.#h - FOOT_H / 2 + 0.5); ctx.textAlign = 'left';
    if (this.#aim) this.#paintLoupe(ctx, p, this.#aim);
  }
  /** The line across the pane under the pointer. */
  #paintLevel(ctx: CanvasRenderingContext2D, p: Palette, q: Pointer): void {
    const own = this.#levelAt(q, p); if (!own) return;
    const { s, r, l, day } = own, { from, n } = this.days, at = (): number => l.v, c = countsOf(l.read, at, n), side = rarerSide(c), { now } = streakOn(l.read, at, side, day, n), x = (d: number): number => r.view.xOf(from + d * DAY, r.plotW);
    paintLevel(ctx, p, l, { ...c, side, ran: now && !now.back ? [x(now.stretch.from), x(day + 1)] : null }, { ...r, free: !s.art, keys: this.keysWide[this.strips.indexOf(s)] ?? 0 });
  }
  /** The strip under the pointer with its line, and the last day up to the one pointed at that has a reading. */
  #levelAt(q: Pointer, p: Palette): { readonly s: ChartStrip; readonly r: StripRoom; readonly l: Level; readonly day: number } | null {
    const i = this.strips.findIndex(s => s === this.stripAt(q.y)), s = this.strips[i]; if (!s) return null; const r = this.#stripRoom(i, p), l = s.art ? s.art.level?.(r, q) ?? null : this.#levelOf(s, r, q); if (!l) return null;
    let day = this.day; while (day > this.day - 10 && day > 0 && !Number.isFinite(l.read(day))) day--; return { s, r, l, day };
  }
  /** That of a strip the chart draws itself: from under its heading to its foot, resting on the day's own reading where the pointer is beside it. */
  #levelOf(s: ChartStrip, r: StripRoom, q: Pointer): Level | null {
    const y = this.#stripScale(s, r.top, r.h), range = this.#range(s); if (!y || !range) return null; const head = y(range[1]), foot = y(range[0]); if (q.y < head - 6 || q.y > foot + 5) return null;
    // Beside the day's own reading or one of the strip's marks the line rests on that: whichever is nearer.
    const known = knownDay(s.data, this.day), near = [s.data[known]!, ...s.marks].map(v => ({ v, y: y(v) })).filter(k => k.y >= head - 0.5 && k.y <= foot + 0.5 && restAt(q.y, k.y) === k.y).sort((a, b) => Math.abs(a.y - q.y) - Math.abs(b.y - q.y))[0];
    const at = near?.y ?? clamp(q.y, head, foot), share = (foot - at) / (foot - head), v = near?.v ?? (s.log ? Math.exp(Math.log(range[0]) + share * Math.log(range[1] / range[0])) : range[0] + share * (range[1] - range[0])), read = (d: number): number => s.data[d]!;
    return { y: at, v, say: s.say, read, ...traceOf(r, read, y) };
  }
  #paintPriceTag(ctx: CanvasRenderingContext2D, y: number, p: Palette): void {
    if (y > this.plotH) return;
    const q = this.view.pOf(y, this.plotH); this.#axisTag(ctx, this.flat === 1 ? multipleText(q / this.unit) : macroPrice(q).slice(1), y, 8, p.text, p.bg);
  }

  // ---- hands -----------------------------------------------------------------------------------------------------------------------

  /** Where a held finger aims: over its tip, so it covers neither the place nor what the magnet says of it. Null while no finger does. */
  #aim: { x: number; y: number } | null = null;
  #aimAt(x: number, y: number): void {
    const q = this.#aim = { x: clamp(x, 0, this.plotW - 1), y: clamp(y - AIM_UP, 0, this.plotH - 1) }; this.pointer = { ...q, region: 'plot', touch: true, alt: false };
    this.tools?.move(q.x, q.y, false, false); this.invalidateOver();
  }
  /** What is under the aim, larger, in a glass beside it: the chart and what is drawn over it. On the left where there is room (most hands come from the right), and low enough to leave the magnet's word over the aim free. */
  #paintLoupe(ctx: CanvasRenderingContext2D, p: Palette, q: { x: number; y: number }): void {
    const R = 44, near = 2.2, x = q.x + (q.x - 2 * R - 34 >= 0 ? -1 : 1) * (R + 34), y = clamp(q.y + 26, R + 4, this.plotH - R - 4), k = this.base.width / this.#w, half = R / near;
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, R, 0, 2 * Math.PI); ctx.clip(); ctx.fillStyle = p.bg; ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
    for (const c of [this.base, this.over]) ctx.drawImage(c, (q.x - half) * k, (q.y - half) * k, 2 * half * k, 2 * half * k, x - R, y - R, 2 * R, 2 * R);
    ctx.restore(); ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, R, 0, 2 * Math.PI); ctx.stroke();
  }

  /** Whether a place lies right of today, where a guest has room. */
  #ahead(x: number): boolean { return !!this.#guest?.ahead && x < this.plotW && this.view.tOf(x, this.plotW) >= this.days.from + this.days.n * DAY; }
  /** The pointer held in the strip at a height and right of today, however far the hand strays. */
  #within(y: number): void { const q = this.pointer, i = this.strips.findIndex(s => s === this.stripAt(y)); if (!q || i < 0) return; const top = this.stripTop(i), first = this.view.xOf(this.days.from + (this.days.n + 0.5) * DAY, this.plotW); this.pointer = { ...q, region: 'strip', x: Math.min(Math.max(q.x, first), this.plotW - 1), y: clamp(q.y, top + 1, top + this.stripTall(i) - 1) }; }
  #at(e: { clientX: number; clientY: number }): { x: number; y: number } { const b = this.over.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
  #priced = false;
  #tellPrice(on: boolean): void { const q = this.pointer, at = on && q && this.flat === 0 && this.days.n > 0 && (q.region === 'ladder' || q.region === 'axis') && q.y > 0 && q.y < this.plotH ? q.y : null; if (at === null && !this.#priced) return; this.#priced = at !== null; this.onPrice(at === null ? null : this.view.pOf(at, this.plotH), at ?? 0); }
  #point(e: PointerEvent): void { const { x, y } = this.#at(e), touch = e.pointerType === 'touch'; this.pointer = { x, y, region: this.regionAt(x, y, touch && !this.tools?.cursor()), touch, alt: e.altKey }; }

  #listen(): void {
    const over = this.over, held = new Map<number, { x: number; y: number }>();
    type Hand = { mode: 'pan' | 'price' | 'time' | 'tool' | 'band' | 'pull' | 'aim' | 'read' | 'guest' | 'edge' | 'none'; region: Region; x: number; y: number; moved: boolean; from: number; line?: ChartLine; by?: number; /** A strip's edge held: which strip, how far off the edge the hand is, and where the strip ends. */ edge?: { id: string; off: number; end: number; share: number } };
    let hand: Hand | null = null, pinch: { d: number; x: number; span: number; t: number } | null = null, speed = { v: 0, at: 0 }, drew = -Infinity, aiming = 0;
    // The day a finger chose, by a tap or by being held on the chart: it stays shown when the finger is gone, until the next touch.
    let kept: { x: number; y: number } | null = null;
    // The right button (Ctrl and a click on a Mac): dragged it zooms, let go where it was pressed it opens the menu.
    let right: { id: number; region: Region; x: number; y: number; zoom: ZoomPress; moved: boolean } | null = null;
    const v = this.view, unaim = (): void => { window.clearTimeout(aiming); aiming = 0; this.#aim = null; };
    over.addEventListener('pointerdown', e => {
      if ((e.button === 2 || macMenuClick(e, macPointer())) && !held.size && !right) {
        this.#stop(); this.#point(e); const { x, y, region } = this.pointer!; right = { id: e.pointerId, region, x, y, moved: false, zoom: zoomPress(v, x, y, this.#still(x, y, region), { time: region !== 'axis' && region !== 'ladder', price: region !== 'strip' && region !== 'foot' }, this.auto) };
        try { over.setPointerCapture(e.pointerId); } catch { /* gone already */ } over.focus({ preventScroll: true }); this.#line = null; this.#dragging = true; this.#edge = -1; this.#tellPrice(false); this.invalidateOver(); return;
      }
      if (e.button > 0 || right) return;
      this.#stop(); this.#point(e); const q = this.pointer!; held.set(e.pointerId, { x: q.x, y: q.y }); try { over.setPointerCapture(e.pointerId); } catch { /* gone already */ }
      over.focus({ preventScroll: true });
      if (held.size === 2) {
        const [a, b] = [...held.values()] as [{ x: number; y: number }, { x: number; y: number }], x = (a.x + b.x) / 2; if (hand?.mode === 'tool') this.tools?.cancel(); else if (hand?.mode === 'guest') this.guest?.drop();
        hand = null; unaim(); this.#dragging = true; this.#tellPrice(false); pinch = { d: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), x, span: v.t1 - v.t0, t: v.tOf(x, this.plotW) }; return;
      }
      // Right of today a strip is as low as a finger is wide, and what a finger does there is point: its edges are taken by what is right on them.
      const edge = this.tools?.cursor() ? -1 : this.edgeAt(q.x, q.y, q.touch && !this.#ahead(q.x));
      if (edge >= 0) { const top = this.stripTop(edge); this.#edge = edge; hand = { mode: 'edge', region: q.region, x: q.x, y: q.y, moved: false, from: 0, edge: { id: this.strips[edge]!.id, off: q.y - top, end: top + this.stripTall(edge), share: 0 } }; this.#showCursor(); this.invalidateOver(); return; }
      const under = q.region === 'axis' ? this.tagAt(q.y) : q.region === 'plot' && !q.touch && !this.tools?.cursor() ? this.lineUnder(q.x, q.y) : null, pull = under?.ghost ? null : under;
      const mode: Hand['mode'] = !this.tools?.cursor() && this.#guest?.grab(q.x, q.y, q.touch) ? 'guest' : q.region === 'axis' ? (pull ? 'pull' : q.touch && q.y >= this.plotH ? 'none' : 'price') : q.region === 'foot' ? 'time' : q.region === 'ladder' ? 'band' : q.region === 'plot' && this.flat === 0 && this.tools?.down(q.x, q.y, q.touch) ? 'tool' : 'pan';
      hand = { mode, region: q.region, x: q.x, y: q.y, moved: false, from: v.pOf(q.y, this.plotH), ...(pull ? { line: pull, by: pull.by } : {}) }; speed = { v: 0, at: performance.now() };
      // A finger on the coins' column is told of the price there, as a mouse is; one that goes along it pulls out a band.
      if (q.touch && mode === 'band') this.#tellPrice(true);
      // A finger held still with a tool in hand aims; one that moves on moves the chart, one that lifts places the point where it was.
      if (q.touch && mode === 'pan' && this.tools?.cursor() === 'crosshair') { const h = hand; unaim(); aiming = window.setTimeout(() => { if (hand === h && !h.moved && held.size === 1) { h.mode = 'aim'; h.moved = true; this.#aimAt(h.x, h.y); } }, 240); }
      // Without a tool a finger held still takes hold of the days: it leads through them, as a mouse does, where one that moves at once moves the chart.
      else if (q.touch && mode === 'pan') { const h = hand; unaim(); aiming = window.setTimeout(() => { if (hand === h && !h.moved && held.size === 1) { h.mode = 'read'; h.moved = true; this.invalidateOver(); } }, 240); }
      // What the guest has under a finger shows as soon as it rests there: a second one may still be on its way, to zoom.
      else if (q.touch && mode === 'guest') { const h = hand; unaim(); aiming = window.setTimeout(() => { if (hand === h && !h.moved && held.size === 1) { h.moved = true; this.guest?.pull(h.x, h.y); this.invalidate(); } }, 240); }
      this.invalidateOver();
    });
    over.addEventListener('pointermove', e => {
      if (right?.id === e.pointerId) {
        // The pointer shown stays on the place pressed, which stands still: the day the page tells of is that one all the way.
        const at = this.#at(e); if (!(right.moved = travelled(right.moved, right, at))) return;
        dragZoom(v, right.zoom, at, this.plotW, this.plotH, f => this.#allowed(f), this.#top); if (right.zoom.held) this.#take(); this.#hold(); this.#changedView(); return;
      }
      this.#point(e); if (hand?.mode === 'guest' && hand.region === 'strip') this.#within(hand.y); const q = this.pointer!, was = held.get(e.pointerId), pw = this.plotW, ph = this.plotH;
      if (was) held.set(e.pointerId, { x: q.x, y: q.y });
      if (pinch && held.size >= 2) {
        const [a, b] = [...held.values()] as [{ x: number; y: number }, { x: number; y: number }], x = (a.x + b.x) / 2, span = clamp(pinch.span * pinch.d / Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), SPAN_LEAST * DAY, SPAN_MOST * DAY);
        v.t0 = pinch.t - x / pw * span; v.t1 = v.t0 + span; this.#hold(); this.#changedView(); return;
      }
      if (hand && was) {
        if (!hand.moved && Math.hypot(q.x - hand.x, q.y - hand.y) < (q.touch ? 8 : 3)) return;
        if (hand.mode === 'edge') { const g = hand.edge!; hand.moved = true; g.share = clamp((g.end - (q.y - g.off)) / this.#h, 0.03, 0.9); this.onTall(g.id, g.share, false); this.invalidate(); return; }
        if (hand.mode === 'aim') { this.#aimAt(q.x, q.y); return; }
        // A finger that goes up or down in a strip reads it, row by row: nothing moves for it.
        if (!hand.moved && q.touch && hand.mode === 'pan' && hand.region === 'strip' && Math.abs(q.y - hand.y) > Math.abs(q.x - hand.x)) { hand.mode = 'read'; hand.moved = true; }
        if (hand.mode === 'read') { this.invalidateOver(); return; }
        // A line taken hold of in the plot is pulled by a hand that goes up or down; one that goes along moves the chart.
        if (!hand.moved && hand.mode === 'pan' && hand.line && Math.abs(q.y - hand.y) > 1.5 * Math.abs(q.x - hand.x)) hand.mode = 'pull';
        hand.moved = this.#dragging = true; this.#tellPrice(false); this.#line = hand.mode === 'pull' ? hand.line!.id : null; const dx = q.x - was.x, dy = q.y - was.y;
        if (hand.mode === 'tool') { this.tools!.move(q.x, q.y, q.alt, q.touch); this.invalidate(); return; }
        if (hand.mode === 'guest') { this.guest?.pull(q.x, q.y); this.invalidate(); return; }
        if (hand.mode === 'pan') {
          // A strip has a scale of its own: a hand in one moves through the time alone, never the prices over it.
          v.pan(dx, 0, pw, ph); const prices = hand.region !== 'strip'; if (prices && !this.auto) { this.#take(); v.pan(0, dy, pw, ph); }
          // A hand that means up or down takes the prices off the candles' lead.
          else if (prices && Math.abs(q.y - hand.y) > 46 && Math.abs(q.y - hand.y) > 2 * Math.abs(q.x - hand.x)) this.#take();
          const now = performance.now(); speed = { v: 0.6 * speed.v + 0.4 * dx / Math.max(1, now - speed.at), at: now };
        } else if (hand.mode === 'price') this.#zoomPrices(Math.exp(dy * 0.006), ph / 2);
        else if (hand.mode === 'time') v.zoomTime(this.#allowed(Math.exp(-dx * 0.005)), pw, pw);
        else if (hand.mode === 'band') { const p = v.pOf(clamp(q.y, 0, ph), ph); this.onBand(Math.min(hand.from, p), Math.max(hand.from, p), false); return; }
        else if (hand.mode === 'pull') { this.onPull(hand.line!.id, pulledTo(v, q.y, ph, { from: hand.from, by: hand.by!, home: hand.line!.home }), false); return; }
        this.#hold(); this.#changedView(); return;
      }
      if (this.flat === 0 && q.region === 'plot') this.tools?.move(q.x, q.y, q.alt, q.touch); else this.tools?.leave();
      this.#line = q.region === 'plot' && !q.touch && !this.tools?.cursor() ? this.lineUnder(q.x, q.y)?.id ?? null : null;
      this.#edge = q.touch || this.tools?.cursor() ? -1 : this.edgeAt(q.x, q.y); this.#showCursor(); this.#tellPrice(true); this.invalidateOver();
    });
    const end = (e: PointerEvent, taken: boolean): void => {
      if (right?.id === e.pointerId) {
        const { moved, region } = right; right = null; this.#dragging = false; this.#point(e); this.invalidate();
        // Windows asks for the browser's menu only now, and wherever the pointer is, over ours too; a Mac did at the press.
        const stop = (m: Event): void => { m.preventDefault(); m.stopPropagation(); }; window.addEventListener('contextmenu', stop, true); window.setTimeout(() => window.removeEventListener('contextmenu', stop, true), 300);
        if (!taken && !moved) this.onMenu(e, region); return;
      }
      const h = hand, aim = this.#aim, before = kept; kept = null; unaim(); held.delete(e.pointerId); if (held.size < 2) pinch = null; if (held.size) return; this.#dragging = false;
      hand = null; if (!h) { if (e.pointerType === 'touch') this.pointer = null; this.invalidateOver(); return; }
      this.#point(e); const q = this.pointer!, p = v.pOf(clamp(q.y, 0, this.plotH), this.plotH);
      if (h.mode === 'edge') { if (h.moved) this.onTall(h.edge!.id, h.edge!.share, true); else if (!taken) this.onTall(h.edge!.id, null, true); this.#edge = -1; if (q.touch) this.pointer = null; }
      else if (h.mode === 'guest') { this.guest?.drop(); if (!taken && !h.moved) this.guest?.click(q.x, q.y, q.touch); if (q.touch) this.pointer = null; }
      else if (h.mode === 'aim') { if (!taken && aim && this.tools?.click(aim.x, aim.y, false, true)) drew = performance.now(); this.tools?.leave(); this.pointer = null; }
      else if (h.mode === 'pull' && h.moved) this.onPull(h.line!.id, pulledTo(v, q.y, this.plotH, { from: h.from, by: h.by!, home: h.line!.home }), true);
      else if (taken) { if (h.mode === 'tool') this.tools?.cancel(); }
      else if (h.mode === 'read') kept = { x: q.x, y: q.y };
      else if (h.mode === 'tool' && h.moved) this.tools?.up();
      else if (h.mode === 'band' && h.moved) this.onBand(Math.min(h.from, p), Math.max(h.from, p), true);
      else if (!h.moved) { if (h.mode === 'tool') this.tools?.up(); const mine = q.region === 'plot' && this.flat === 0 && this.tools?.click(q.x, q.y, q.alt, q.touch); if (mine) drew = performance.now(); else if (this.tools?.cursor() || !this.#guest?.click(q.x, q.y, q.touch)) { this.onClick(q.x, q.y, q.region); if (q.touch && h.mode === 'pan' && !(before && Math.hypot(before.x - q.x, before.y - q.y) < 28)) kept = { x: q.x, y: q.y }; } }
      else if (h.mode === 'pan' && Math.abs(speed.v) > 0.25 && performance.now() - speed.at < 60 && !reducedMotion()) this.#fling(speed.v);
      // What a finger was told of a price stays until the next touch, wherever that is.
      if (q.touch && h.mode === 'band') {
        if (h.moved || taken) this.#tellPrice(false);
        else { kept = { x: q.x, y: q.y }; document.addEventListener('pointerdown', () => { kept = null; this.letGo(); }, { capture: true, once: true }); }
      }
      this.invalidate();
    };
    over.addEventListener('pointerup', e => end(e, false));
    over.addEventListener('pointercancel', e => end(e, true));
    over.addEventListener('pointerleave', e => { if (held.size || right || (kept && e.pointerType === 'touch')) return; this.pointer = null; this.#line = null; this.#edge = -1; this.tools?.leave(); this.#tellPrice(false); this.invalidateOver(); });
    over.addEventListener('wheel', e => {
      e.preventDefault(); this.#stop(); const { x, y } = this.#at(e), region = this.regionAt(x, y), unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 200 : 1, dy = clamp(e.deltaY * unit, -240, 240), dx = clamp(e.deltaX * unit, -240, 240);
      if (Math.abs(dx) > Math.abs(dy) && !e.shiftKey) v.pan(-dx, 0, this.plotW, this.plotH);
      else if (region === 'axis' || e.shiftKey) this.#zoomPrices(Math.exp((dy || dx) * 0.0016), clamp(y, 0, this.plotH));
      else v.zoomTime(this.#allowed(Math.exp(dy * 0.0016)), clamp(x, 0, this.plotW), this.plotW);
      this.#hold(); this.#changedView();
    }, { passive: false });
    over.addEventListener('dblclick', e => { const { x, y } = this.#at(e), region = this.regionAt(x, y); if (this.edgeAt(x, y) >= 0 && !this.tools?.cursor()) return;
      // A line that was pulled goes back, by itself, by its tag, or by what it left in its place.
      const mine = region === 'axis' ? this.tagAt(y) : region === 'plot' && !this.tools?.cursor() ? this.lineUnder(x, y) : null; if (mine && (mine.ghost || mine.by !== mine.home)) { this.onHome(mine.id); return; }
      if (region === 'axis') { this.auto = true; this.#changedView(); } else if (performance.now() - drew > 700 && this.tools?.cursor() !== 'crosshair') this.fit(); });
    over.addEventListener('contextmenu', e => { if (this.#aim || right) { e.preventDefault(); return; } const { x, y } = this.#at(e); this.onMenu(e, this.regionAt(x, y)); });
  }
  /** The colour of a rising or a falling candle's body, as the chart draws it. */
  bodyInk(up: boolean): string { return this.host.candles().ink(up).body; }
  #showCursor(): void {
    const q = this.pointer; if (!q) return;
    const own = this.tools?.cursor() ? '' : this.#guest?.cursor(q.x, q.y) ?? '', c = this.#edge >= 0 ? 'row-resize' : own ? own : q.region === 'axis' ? (this.tagAt(q.y) ? 'grab' : 'ns-resize') : q.region === 'foot' ? 'ew-resize' : q.region === 'ladder' ? 'row-resize' : (q.region === 'plot' && (this.tools?.cursor() || (this.#line ? (this.#line.endsWith(GHOST) ? 'pointer' : 'grab') : ''))) || 'default';
    if (this.over.style.cursor !== c) this.over.style.cursor = c;
  }
  /** Let go while moving: the chart runs on and comes to rest. */
  #fling(v0: number): void {
    let v = clamp(v0, -6, 6), last = performance.now(); const id = ++this.#moving;
    this.#move = { id, until: now => { const dt = Math.min(40, now - last); last = now; this.view.pan(v * dt, 0, this.plotW, this.plotH); v *= Math.exp(-dt / 220); this.#hold(); this.onView(); return Math.abs(v) > 0.02; } };
    this.invalidate();
  }
}

const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
/** A reading by day as its places in a strip: of the days in view and one beyond each side, no more of them than the screen can show. */
export function traceOf(r: StripRoom, read: (day: number) => number, y: (v: number) => number): { xs: number[]; ys: number[] } {
  const { view: v, days, plotW: pw } = r, step = Math.max(1, Math.floor(0.8 * (v.t1 - v.t0) / DAY / pw)), a = clamp(Math.floor((v.t0 - days.from) / DAY) - step, 0, days.n), b = clamp(Math.ceil((v.t1 - days.from) / DAY) + step, 0, days.n), xs: number[] = [], ys: number[] = [];
  for (let d = a - a % step; d < b; d += step) { const q = y(read(d)); if (Number.isFinite(q)) { xs.push(v.xOf(days.from + (d + 0.5) * DAY, pw)); ys.push(q); } } return { xs, ys };
}

const RAMPS = new Map<string, Uint8ClampedArray>();
/**
 * The coins' colour in profit or at a loss, by strength (0 to 255): from nothing to the hue itself at two thirds, then toward the page's far end
 * (light on a dark page, deep on a light one).
 */
function coinRamp(loss: boolean, dark: boolean): Uint8ClampedArray {
  const key = `${loss}|${dark}`, had = RAMPS.get(key); if (had) return had;
  const [rgb, far] = (loss ? [[147, 51, 234], dark ? [240, 205, 255] : [82, 6, 158]] : [[13, 148, 136], dark ? [178, 245, 234] : [0, 84, 77]]) as [number[], number[]], ramp = new Uint8ClampedArray(256 * 4);
  for (let k = 0; k < 256; k++) { const s = k / 255, m = clamp((s - 0.62) / 0.38, 0, 1); for (let c = 0; c < 3; c++) ramp[4 * k + c] = rgb[c]! + (far[c]! - rgb[c]!) * m; ramp[4 * k + 3] = 255 * Math.min(1, s / 0.62) * (dark ? 0.9 : 0.72 + 0.22 * m); }
  RAMPS.set(key, ramp); return ramp;
}

/**
 * The holder map as two pictures, one in the hue of a profit and one in that of a loss: a pixel a week and price step, as strong as the share of
 * all coins then that last moved there (on a scale that lets a hundredth of the largest still be seen).
 */
export function holderImages(cost: CostMap, who: Holders, dark: boolean): { profit: HTMLCanvasElement; loss: HTMLCanvasElement } {
  const { cols, rows } = cost, level = new Uint8Array(cols * rows);
  for (let c = 0; c < cols; c++) {
    let all = 0; for (let r = 0; r < rows; r++) all += cost.coins(c, r, who);
    if (all > 0) for (let r = 0; r < rows; r++) { const share = cost.coins(c, r, who) / all; if (share > 1e-5) level[(rows - 1 - r) * cols + c] = Math.min(255, Math.round(255 * Math.min(1, (share / 0.035) ** 0.42))); }
  }
  const picture = (loss: boolean): HTMLCanvasElement => {
    const image = document.createElement('canvas'); image.width = cols; image.height = rows; const g = image.getContext('2d')!, px = g.createImageData(cols, rows), out = px.data, ramp = coinRamp(loss, dark);
    // An empty step keeps the hue without its strength, so that smoothing never pulls black into an edge.
    for (let i = 0; i < level.length; i++) { const k = 4 * level[i]!; out[4 * i] = ramp[k]!; out[4 * i + 1] = ramp[k + 1]!; out[4 * i + 2] = ramp[k + 2]!; out[4 * i + 3] = ramp[k + 3]!; }
    g.putImageData(px, 0, 0); return image;
  };
  return { profit: picture(false), loss: picture(true) };
}

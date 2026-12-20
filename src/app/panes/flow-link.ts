import type { Liquidation } from '../../shared/liquidations.ts';
import { liquidationKey } from '../liquidations.ts';
import { printKey, type Print } from '../prints.ts';
import type { RowOrders } from '../cvd/row-reads.ts';
import { FLOW_HOVER_MAX, FLOW_MORE_MAX, isLiquidationOf, isOrderOf, type FlowLit, type FlowPick } from '../size-history/chart-link.ts';

/** A market order or a liquidation where the map drew it, or would: its centre and its radius (a diamond's half-diagonal), in plot pixels. */
export type LinkedMark = { x: number; y: number; r: number } & ({ print: Print; liq?: undefined } | { liq: Liquidation; print?: undefined });

/** What the map knows as it draws its pointer's layer: the marks it drew, and where one it did not draw would stand. */
export interface LinkScene {
  pick: FlowPick | null;
  /** The marks drawn at rest of the kind the pick is of: a new list each time the map is drawn, the same one between. */
  drawn(pick: FlowPick): readonly LinkedMark[];
  /** Every one the page holds of that kind, in time order. */
  held(pick: FlowPick): readonly (Print | Liquidation)[];
  /** Whether the layer's settings and the venues let one through, and all that answer depends on as a key. Those they leave out are not counted either. */
  allows(pick: FlowPick, item: Print | Liquidation): boolean;
  rule(pick: FlowPick): string;
  /** Where one stands on the map as drawn now, or null: out of view. Its size is against the largest drawn at rest, or the bar's own `largest` where that is larger. */
  place(pick: FlowPick, item: Print | Liquidation, largest: number): { x: number; y: number; r: number } | null;
  hidden(pick: FlowPick): FlowLit['hidden'];
  /** The size from which the page's own book holds every order of the bar's candle: Infinity where it was never filled for it, as while Trades is off. */
  floor(pick: FlowPick): number;
  /** The same for as much of the candle as the map was filled for: one at its edge has its bubbles on the map, and more of them out of it. */
  within(pick: FlowPick): number;
  /** A row of the flow column: what is known of its orders, asked for while it is the one pointed at; and those of them on the map, the same list while neither changes. */
  row(pick: FlowPick): RowOrders;
  placed(pick: FlowPick, row: RowOrders): { marks: readonly LinkedMark[]; of: number; within: number };
}

/** How long the other marks take to step back, and to come forward again. */
const EASE_MS = 110;
/** How long nothing to light is waited for before the others come forward: a pointer passing an empty bar, or the gap between two rows, changes nothing. */
const GRACE_MS = 130;
/** How long a pointer rests on a bar whose orders the page may lack before the recording is asked for its largest, once, and the longest candle it is asked for. */
const REST_MS = 300, REST_SPAN_MS = 4 * 3_600_000;
/** How many candles' orders read are kept, and how many of one are gone through for those to draw. */
const READS_MAX = 12, TOP_MAX = 2_000;
/** A reading that failed is tried again after this while its bar is still the one read. */
const RETRY_MS = 15_000;

/** Whether a mark is a market order, rather than a liquidation. */
export const isPrint = (item: Print | Liquidation): item is Print => item.side === 'buy' || item.side === 'sell';

/** The first of `items` (in time order) at or after `t`. */
function firstAt(items: readonly { t: number }[], t: number): number {
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid]!.t < t) lo = mid + 1; else hi = mid; }
  return lo;
}

interface Read {
  orders: readonly Print[]; keys: ReadonlySet<string>; state: 'reading' | 'failed' | 'part' | 'ready'; whole: boolean;
  /** The size from which it holds every order of the candle: Infinity before anything was read. */
  floor: number;
  /** The bar it was asked for, and when (the wall clock's): one asked before its candle had ended is of the candle until then. */
  pick: FlowPick; at: number;
  failedAt: number;
}
interface BarList {
  pick: FlowPick; rule: string; floor: number;
  /** The book's own array (another one once an order comes out of turn or is let go; the same one when they are added at its end) and the candle's stretch of it. */
  items: readonly unknown[]; first: number; end: number;
  read: Read | null; state: string; top: readonly (Print | Liquidation)[]; of: number | null;
  /** The marks last made of it, and the drawing of the map they were made for. */
  made: { drawn: unknown; found: Found } | null;
}
/** `known`: how many of the bar's own the page has, in view or not; `least`: the smallest order among the marks. */
interface Found { marks: readonly LinkedMark[]; of: number | null; within?: number; away: boolean; known: number; least: number }

/**
 * The marks of the Flow history bar pointed at or clicked, or of the flow column's row pointed at, which is read and placed elsewhere
 * (cvd/row-reads.ts, panes/row-marks.ts) and lit here, so that only one is lit at a time. A bar's are found among what the map has drawn and what the page holds, and drawn again in the pointer's
 * layer, so a pointer moving from bar to bar never draws the map: the map itself is drawn again only while the other marks step back or come
 * forward (`back`), which stays as it is from one bar to the next. A frame in which nothing of this changed works nothing out. No mark moves or changes
 * its size; with reduced motion the step is at once. Pure but for the clock and the timers it is given (tests/app-flow-link.test.mts).
 */
export class FlowLink {
  #marks: readonly LinkedMark[] = [];
  /** The bar the marks are of, the last that had any, with what was read of it: drawn on while the others come forward. */
  #of: { pick: FlowPick; read: Read | null; row: RowOrders | null } | null = null;
  #ease = { from: 0, to: 0, at: -Infinity };
  #emptySince: number | null = null;
  #rest: { pick: FlowPick; at: number } | null = null;
  #reads = new Map<string, Read>();
  /** The bar read and the last one lit, which is drawn on while nothing takes its place: the newest first. */
  #lists: BarList[] = [];
  #said = '';
  #told: FlowPick | null = null;
  #row = false;
  /**
   * A row of the flow column has its orders on the map: lit, or stepping back, or the next row's are still read where one's were. What is held in
   * another pane gives way for as long, or it would come back between two rows, over the marks of the first.
   */
  get row(): boolean { return this.#row; }

  constructor(private readonly host: {
    /** The market orders of a stretch from a size up: all of them (`whole`), or its largest in one question; and the size from which none is missing. */
    read(from: number, to: number, minUsd: number, whole: boolean): Promise<{ prints: Print[]; whole: boolean; floor: number }>;
    coin(): string;
    /** The whole map has to be drawn again, or the pointer's layer alone, at the next frame or after `ms` (the last one asked for counts: one timer). */
    redraw(): void;
    again(ms?: number): void;
    told(pick: FlowPick | null, lit: FlowLit): void;
    still(): boolean;
    now(): number;
    /** The wall clock's time, as the orders carry. */
    clock(): number;
  }) {}

  /** How far the other marks have stepped back: 0 not at all, 1 all the way. */
  get back(): number {
    const { from, to, at } = this.#ease, k = Math.max(0, Math.min(1, (this.host.now() - at) / EASE_MS));
    return from + (to - from) * k * (2 - k);
  }
  get marks(): readonly LinkedMark[] { return this.#marks; }
  /** What they are of. */
  get of(): FlowPick | null { return this.#of?.pick ?? null; }

  #aim(to: number): void {
    if (this.#ease.to === to) return;
    const still = this.host.still();
    this.#ease = { from: still ? to : this.back, to, at: still ? -Infinity : this.host.now() };
    this.host.redraw();
  }

  /** The marks of the pick as the map stands now. Called as the pointer's layer is drawn, after the map where both are. */
  find(scene: LinkScene): void {
    const { pick } = scene, now = this.host.now(), hidden = pick ? scene.hidden(pick) : null, row = pick?.row ? scene.row(pick) : null, orders = pick?.kind === 'orders' && hidden === null && !row;
    let read = pick && orders ? pick.held ? this.#read(pick, true) : this.#known(pick) : null, found: Found = pick ? this.#marksOf(scene, pick, read, row) : { marks: [], of: null, away: false, known: 0, least: Infinity }, waiting = false, wake = row?.wake ?? Infinity;
    // Pointed at, and the page may lack its orders, the smaller ones or all of them: a pointer that rests there asks the recording once.
    const more = pick !== null && orders && scene.floor(pick) > pick.min && read?.state !== 'ready', lacks = more && (!found.marks.length || (!read?.orders.length && found.known < FLOW_HOVER_MAX));
    if (pick && lacks && !pick.held && !(read && this.#current(read, pick)) && pick.to - pick.from <= REST_SPAN_MS) {
      if (this.#rest?.pick !== pick) this.#rest = { pick, at: now };
      const left = this.#rest.at + REST_MS - now; // a timer may wake a hair early: what is left is waited for again
      if (left <= 0) read = this.#read(pick, false); else { waiting = true; wake = left; }
    } else if (this.#rest?.pick !== pick) this.#rest = null;
    if (found.marks.length) {
      this.#marks = found.marks; this.#of = { pick: pick!, read, row }; this.#emptySince = null;
      this.#aim(1);
    } else if (this.#of || this.back > 0 || this.#ease.to > 0) {
      // Nothing to light here: the last bar's stay as the others come forward, unless another bar's take their place meanwhile. A bar clicked waits for
      // its reading with none lit, and the last one's do not come back after it: they would read as its own.
      const reads = pick?.held === true && read?.state === 'reading';
      if (reads) this.#of = null;
      this.#marks = this.#of ? this.#marksOf(scene, this.#of.pick, this.#of.read, this.#of.row).marks : [];
      if (reads) this.#emptySince = null;
      else if ((this.#emptySince ??= now) + GRACE_MS > now && !this.host.still()) wake = Math.min(wake, this.#emptySince + GRACE_MS - now);
      else this.#aim(0);
      if (this.#ease.to === 0 && this.back <= 0) { this.#of = null; this.#marks = []; this.#emptySince = null; }
    }
    this.#row = (this.#of?.row ?? null) !== null || (this.#row && row?.state === 'reading');
    if (this.back !== this.#ease.to) this.host.redraw();
    // One that failed is tried again for the bar clicked, or for a pointer that would ask for it; never waited for once its time has passed.
    const retry = read?.state === 'failed' && (pick!.held || (lacks && pick!.to - pick!.from <= REST_SPAN_MS)) ? read.failedAt + RETRY_MS - now : 0;
    if (retry > 0) wake = Math.min(wake, retry);
    if (wake < Infinity) this.host.again(Math.max(1, Math.ceil(wake)));
    // The candle reaches out of what the map was filled for, and what was read of it ends above the smallest one lit: others as large may lie out there.
    const beyond = pick !== null && orders && read?.state !== 'ready' && found.least < Math.min(scene.floor(pick), read?.floor ?? Infinity);
    const unread = more && !pick!.held && !read && !waiting && !found.marks.length;
    const lit: FlowLit = row ? { shown: found.marks.length, of: found.of, more: row.floor > pick!.min || (row.state === 'ready' && row.more), away: found.away, hidden, state: row.state, row: { floor: row.floor, shorter: row.more, within: found.within ?? found.marks.length, ...(row.about ? { about: row.about } : {}), ...(row.sums ? { sums: row.sums } : {}) } }
      : { shown: found.marks.length, of: found.of, more, away: found.away || beyond, hidden, state: waiting ? 'reading' : unread ? 'part' : read?.state ?? 'ready' };
    const said = `${lit.shown}|${lit.of}|${lit.more}|${lit.away}|${lit.hidden}|${lit.state}|${lit.row?.floor}|${lit.row?.shorter}|${lit.row?.within}|${lit.row?.about}|${lit.row?.sums?.per}|${lit.row?.sums?.why}`;
    if (pick !== this.#told || said !== this.#said) { this.#told = pick; this.#said = said; this.host.told(pick, lit); }
  }

  /** A bar's own that the page knows of, the largest first: in its books, and in the candle's own reading; and how many a clicked bar has in all. */
  #listOf(scene: LinkScene, pick: FlowPick, read: Read | null): BarList {
    // Of the book's, only those of a size that the book or what was read holds every order from: the others are the few the stream happened to bring.
    // A candle read whole that had none yet is read: what the stream brings since is all of it.
    const floor = pick.kind === 'orders' && read?.state !== 'ready' ? Math.min(scene.within(pick), read?.floor ?? Infinity) : 0;
    const items = scene.held(pick), first = firstAt(items, pick.from), end = firstAt(items, pick.to), state = read?.state ?? '', rule = scene.rule(pick), was = this.#lists.find(l => l.pick === pick);
    if (was && was.rule === rule && was.floor === floor && was.items === items && was.first === first && was.end === end && was.read === read && was.state === state) return was;
    const mine = (item: Print | Liquidation): boolean => (isPrint(item) ? isOrderOf(pick, item) : isLiquidationOf(pick, item)) && scene.allows(pick, item), top: (Print | Liquidation)[] = [];
    // What was read, and of the book's what that reading did not have: those since, whichever exchange's clock they carry, and those it left out.
    for (const order of read?.orders ?? []) if (mine(order)) top.push(order);
    for (let i = first; i < end; i++) { const item = items[i]!; if (item.usd >= floor && mine(item) && !(read && isPrint(item) && read.keys.has(printKey(item)))) top.push(item); }
    top.sort((a, b) => b.usd - a.usd);
    // The liquidations' book holds every one of them; the orders are counted only where the whole candle was read.
    const of = pick.held && (pick.kind === 'liquidations' || state === 'ready') ? top.length : null;
    const list: BarList = { pick, rule, floor, items, first, end, read, state, top: top.slice(0, TOP_MAX), of, made: null };
    this.#lists = [list, ...this.#lists.filter(l => l.pick !== pick)].slice(0, 2);
    return list;
  }

  #marksOf(scene: LinkScene, pick: FlowPick, read: Read | null, row: RowOrders | null): Found {
    if (row) { const { marks, of, within } = scene.placed(pick, row); return { marks, of, within, away: within < of, known: row.orders.length, least: Infinity }; }
    if ((pick.kind !== 'orders' && pick.kind !== 'liquidations') || scene.hidden(pick) !== null) return { marks: [], of: null, away: false, known: 0, least: Infinity };
    const drawn = scene.drawn(pick), list = this.#listOf(scene, pick, read);
    if (list.made?.drawn === drawn) return list.made.found;
    const key = (item: Print | Liquidation): string => isPrint(item) ? printKey(item) : liquidationKey(item);
    const marks = drawn.filter(m => m.print ? m.print.usd >= list.floor && isOrderOf(pick, m.print) : isLiquidationOf(pick, m.liq)), has = new Set(marks.map(m => key(m.print ?? m.liq))), most = marks.length + (pick.held ? FLOW_MORE_MAX : FLOW_HOVER_MAX), largest = list.top[0]?.usd ?? 0;
    let away = false;
    for (const item of list.top) {
      if (marks.length >= most) break;
      const k = key(item);
      if (has.has(k)) continue;
      has.add(k);
      const at = scene.place(pick, item, largest);
      if (!at) away = true; else marks.push(isPrint(item) ? { ...at, print: item } : { ...at, liq: item });
    }
    const found = { marks, of: list.of, away, known: list.top.length, least: marks.reduce((least, m) => m.print ? Math.min(least, m.print.usd) : least, Infinity) };
    list.made = { drawn, found };
    return found;
  }

  #key(pick: FlowPick): string { return `${this.host.coin()}|${pick.from}|${pick.to}|${pick.min}`; }
  /** What was read of a bar before, if anything that still says something: a reading that stands, or an older one with orders to light. */
  #known(pick: FlowPick): Read | null {
    const read = this.#reads.get(this.#key(pick));
    return read && (this.#current(read, pick) || (read.state !== 'failed' && read.orders.length > 0)) ? read : null;
  }
  /**
   * Whether a reading still stands for the bar: one that failed, for `RETRY_MS`; one asked before its candle had ended, only while that same bar is read
   * and its candle still runs (the stream's orders are added to it meanwhile; read at another time, or once it has ended, the candle is read again).
   * A pointer is content with a whole one until the candle ends: it counts nothing.
   */
  #current(read: Read, pick: FlowPick): boolean {
    if (read.state === 'failed') return this.host.now() - read.failedAt < RETRY_MS;
    return read.state === 'reading' || read.at >= pick.to || ((read.pick === pick || (read.whole && !pick.held)) && this.host.clock() < pick.to);
  }
  /** A candle's orders from the bar's smallest up, read once and kept: the page holds only the largest of a wide window. A click asks for all of them. */
  #read(pick: FlowPick, whole: boolean): Read {
    const key = this.#key(pick), held = this.#reads.get(key);
    if (held && this.#current(held, pick) && (held.whole || !whole || held.state === 'ready')) {
      if (pick.held && held.state === 'reading') held.pick = pick; // clicked again before it came: it is this bar's, not read twice
      return held;
    }
    const mine: Read = { orders: held?.orders ?? [], keys: held?.keys ?? new Set(), floor: held?.floor ?? Infinity, state: 'reading', whole, pick, at: this.host.clock(), failedAt: 0 };
    this.#reads.delete(key); this.#reads.set(key, mine);
    for (const old of this.#reads.keys()) { if (this.#reads.size <= READS_MAX) break; this.#reads.delete(old); }
    this.host.read(pick.from, pick.to, pick.min, whole).then(r => {
      mine.orders = r.prints; mine.keys = new Set(r.prints.map(printKey)); mine.floor = r.floor; mine.state = r.whole ? 'ready' : 'part'; this.host.again();
    }, () => { mine.state = 'failed'; mine.failedAt = this.host.now(); this.host.again(); });
    return mine;
  }

  /** The lit mark nearest a point, if the point is on it. */
  at(x: number, y: number): LinkedMark | null {
    if (this.#ease.to === 0 || this.#of?.pick.row) return null; // a row's are lit while the pointer is in its column
    let best: LinkedMark | null = null, near = Infinity;
    for (const m of this.#marks) {
      const d = m.liq ? Math.abs(m.x - x) + Math.abs(m.y - y) : Math.hypot(m.x - x, m.y - y);
      if (d <= m.r + 3 && d < near) { best = m; near = d; }
    }
    return best;
  }
}

/**
 * Draw the lit marks: the orders of one candle stand almost on top of each other, and a ring around each would make one blot over their colours, so
 * there is one outline around them all, the smaller drawn over the larger. `mark` draws what a mark carries (its exchange's sign, its size).
 */
export function paintLinked(ctx: CanvasRenderingContext2D, marks: readonly LinkedMark[], k: number, p: { text: string; panel: string; bid: string; ask: string }, mark: (m: LinkedMark) => void): void {
  if (!marks.length || k <= 0) return;
  const path = (m: LinkedMark, r: number): void => {
    ctx.beginPath();
    if (m.liq) { ctx.moveTo(m.x, m.y - r); ctx.lineTo(m.x + r, m.y); ctx.lineTo(m.x, m.y + r); ctx.lineTo(m.x - r, m.y); ctx.closePath(); } else ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
  };
  const order = [...marks].sort((a, b) => b.r - a.r);
  ctx.save();
  ctx.globalAlpha = k; ctx.fillStyle = p.text;
  for (const m of order) { path(m, m.r + (m.liq ? 3 : 2)); ctx.fill(); }
  ctx.strokeStyle = p.panel; ctx.lineWidth = 1;
  for (const m of order) {
    const buys = m.liq ? m.liq.side === 'short' : m.print.side === 'buy';
    ctx.globalAlpha = k; ctx.fillStyle = buys ? p.bid : p.ask; path(m, m.r); ctx.fill();
    ctx.globalAlpha = 0.8 * k; ctx.stroke();
    ctx.globalAlpha = k; mark(m);
  }
  ctx.restore();
}

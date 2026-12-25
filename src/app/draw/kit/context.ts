import { DAY, dayAt, type Days } from '../../macro/candles.ts';
import { countsGrowth, type Projection, type Pt } from '../geometry.ts';
import type { Anchor, Drawing } from '../model.ts';
import type { KitEnv } from './hook.ts';
import type { Look, Shape } from './shapes.ts';

/** A price for every moment: a straight line on the drawing's own ruler, a level, a curve. */
export type PriceAt = (t: number) => number;

const memos = new WeakMap<Drawing, Map<string, { days: Days | null; value: unknown }>>();

/** One long count at a time for each drawing: what it is of, how far it is, and what it came to. */
interface Job { sign: string; days: Days | null; steps: Iterator<void, unknown> | null; value: unknown; timer: ReturnType<typeof setTimeout> | null }
const jobs = new Map<string, Job>();
const QUIET = 160, SLICE = 7;
/** Told when a long count is done, so a card that waits for it can look again (the Macro page sets it). */
export const long: { done: () => void } = { done: () => {} };
function work(j: Job): void {
  const until = performance.now() + SLICE; j.timer = null; if (!j.steps) return;
  do { const r = j.steps.next(); if (r.done) { j.value = r.value; j.steps = null; long.done(); return; } } while (performance.now() < until); j.timer = setTimeout(() => work(j), 0);
}

/**
 * What a tool builds its marks with. A drawing's lines are straight on the ruler it was drawn on, in growth or in dollars, and stay the same
 * lines on the other scale, where they bend: a line through 2015 and 2018 says the same whichever way the chart is looked at.
 */
export class Ctx {
  readonly shapes: Shape[] = [];
  /** The points placed, as time and price and on the plot. */
  readonly a: readonly Anchor[]; readonly q: readonly Pt[];
  readonly log: boolean; readonly growth: boolean;
  /** The first and last moment in view, a little past the edges. */
  readonly t0: number; readonly t1: number;
  constructor(readonly d: Drawing, readonly pr: Projection, readonly env: KitEnv, readonly draft = false) {
    this.a = d.points; this.log = countsGrowth(pr); this.growth = d.ruler === 'growth'; this.q = d.points.map(q => this.at(q.t, q.p)); this.t0 = pr.t(-60); this.t1 = pr.t(pr.w + 60);
  }
  get days(): Days | null { return this.env.days; }
  get n(): number { return this.a.length; }
  opt(key: string, fallback: string): string; opt(key: string, fallback: number): number; opt(key: string, fallback: boolean): boolean;
  opt(key: string, fallback: string | number | boolean): string | number | boolean { const v = this.d.opts?.[key]; return typeof v === typeof fallback ? v! : fallback; }
  /** Work done once for a drawing and a history, however often it is painted. */
  memo<T>(key: string, make: () => T): T {
    let m = memos.get(this.d); if (!m) memos.set(this.d, m = new Map()); const held = m.get(key); if (held && held.days === this.env.days) return held.value as T;
    const value = make(); m.set(key, { days: this.env.days, value }); return value;
  }

  /**
   * A long count, done between the frames once the drawing has been left alone for a moment; null until it is done. `of` says what it is of
   * besides the points: the same again is not counted again, something else drops what was under way.
   */
  slowly<T>(key: string, of: string, make: () => Iterator<void, T>): T | null {
    const id = `${this.d.id}|${key}`, sign = `${of}|${this.d.points.map(q => `${q.t},${q.p}`).join(';')}`, held = jobs.get(id); if (held && held.sign === sign && held.days === this.env.days) return held.steps ? null : held.value as T;
    if (held?.timer) clearTimeout(held.timer); if (jobs.size > 60) for (const [k, j] of jobs) if (!j.steps) { jobs.delete(k); break; }
    const j: Job = { sign, days: this.env.days, steps: make(), value: null, timer: null }; jobs.set(id, j); j.timer = setTimeout(() => work(j), QUIET); return null;
  }

  // ---- the ruler -------------------------------------------------------------------------------------------------------------------

  f(p: number): number { return this.growth ? Math.log(p) : p; }
  g(v: number): number { return this.growth ? Math.exp(v) : v; }
  /** The price a share `v` of the way from `a` to `b` on the ruler. */
  mix(a: number, b: number, v: number): number { return this.g(this.f(a) + (this.f(b) - this.f(a)) * v); }
  at(t: number, p: number): Pt { return { x: this.pr.x(t), y: p > 0 && Number.isFinite(p) ? Math.max(-1e5, Math.min(1e5, this.pr.y(p))) : 1e5 }; }
  /** The line through two points, as a price for every moment. Two points at one moment make none (NaN). */
  through(a: Anchor, b: Anchor): PriceAt { const fa = this.f(a.p), k = (this.f(b.p) - fa) / (b.t - a.t); return t => this.g(fa + k * (t - a.t)); }
  /** The same line through another point. */
  along(a: Anchor, b: Anchor, c: Anchor): PriceAt { const fc = this.f(c.p), k = (this.f(b.p) - this.f(a.p)) / (b.t - a.t); return t => this.g(fc + k * (t - c.t)); }
  /** A place in the box two points span: `u` along its time, `v` along its price, 0 at the first and 1 at the second. */
  uv(a: Anchor, b: Anchor): (u: number, v: number) => Pt { const fa = this.f(a.p), k = this.f(b.p) - fa; return (u, v) => this.at(a.t + (b.t - a.t) * u, this.g(fa + k * v)); }

  // ---- marks -----------------------------------------------------------------------------------------------------------------------

  line(pts: readonly Pt[], look: Look = {}): void { this.shapes.push({ k: 'line', pts, look }); }
  fill(pts: readonly Pt[], look: Look = {}): void { this.shapes.push({ k: 'fill', pts, look }); }
  dot(q: Pt, r = 3, look: Look = {}, hollow = false): void { this.shapes.push({ k: 'dot', x: q.x, y: q.y, r, hollow, look }); }
  text(q: Pt, text: string, o: { align?: CanvasTextAlign; size?: number; bold?: boolean; plate?: boolean; must?: boolean; away?: -1 | 1; look?: Look } = {}): void {
    this.shapes.push({ k: 'text', x: q.x, y: q.y, text, align: o.align ?? 'left', size: o.size ?? 11, bold: o.bold ?? true, plate: o.plate ?? true, must: o.must ?? false, ...(o.away ? { away: o.away } : {}), look: o.look ?? {} });
  }
  /** The points of a price over a stretch of time: two where it is straight on the screen, a point every few pixels where it bends. */
  sampled(price: PriceAt, t0: number, t1: number): Pt[] {
    const a = Math.min(t0, t1), b = Math.max(t0, t1); if (this.growth === this.log) return [this.at(a, price(a)), this.at(b, price(b))];
    const from = Math.max(a, this.t0), to = Math.min(b, this.t1); if (!(to > from)) return [this.at(a, price(a)), this.at(b, price(b))];
    const steps = Math.max(2, Math.min(160, Math.ceil((this.pr.x(to) - this.pr.x(from)) / 7))); return Array.from({ length: steps + 1 }, (_, i) => { const t = from + (to - from) * i / steps; return this.at(t, price(t)); });
  }
  curve(price: PriceAt, t0: number, t1: number, look: Look = {}): void { const pts = this.sampled(price, t0, t1); if (pts.length > 1) this.line(pts, { mark: 'price', ...look }); }
  /** The line through two points between them, and past them as the drawing runs on. */
  run(a: Anchor, b: Anchor, left: boolean, right: boolean, look: Look = {}): PriceAt | null {
    if (a.t === b.t) { this.line([this.at(a.t, a.p), this.at(b.t, b.p)], look); return null; }
    const [s, e] = a.t < b.t ? [a, b] : [b, a], price = this.through(s, e); this.curve(price, left ? this.t0 : s.t, right ? this.t1 : e.t, look); return price;
  }
  level(p: number, t0: number, t1: number, look: Look = {}): void { if (p > 0) this.line([this.at(t0, p), this.at(t1, p)], { mark: 'price', ...look }); }
  upright(t: number, look: Look = {}): void { const x = this.pr.x(t); this.line([{ x, y: -50 }, { x, y: this.pr.h + 50 }], { mark: 'time', ...look }); }
  /** The area between two prices over a stretch of time. */
  between(p: PriceAt, r: PriceAt, t0: number, t1: number, look: Look = {}): void { this.fill([...this.sampled(p, t0, t1), ...this.sampled(r, t0, t1).reverse()], look); }

  // ---- the history -----------------------------------------------------------------------------------------------------------------

  /** The day a moment falls on, kept on the history; -1 without one. */
  day(t: number): number { const d = this.days; return d && d.n ? Math.max(0, Math.min(d.n - 1, dayAt(d, t))) : -1; }
  timeOf(day: number): number { return this.days!.from + (day + 0.5) * DAY; }
  /** The end of the last day held, or the drawing's own right end without a history. */
  get last(): number { const d = this.days; return d && d.n ? d.from + d.n * DAY : Math.max(...this.a.map(q => q.t)); }
}

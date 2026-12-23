/**
 * Zooming the order book. Its zoom is a scale (pixels per unit of price) that moves smoothly; the price step per row follows from it along one
 * list of steps, and the rows grow between steps. These are the pure parts: the steps, the step for a scale, where the rows are, the offset
 * that keeps a price at a height, and the wheel.
 */

/** Price step per row in USD for BTC, finest to coarsest: the round ones the Group select offers. A zoom has more between them (`ZOOM_STEPS`). */
export const GROUPS: readonly number[] = [0.1, 0.2, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500, 1000];

/**
 * The steps a zoom (wheel, price-column drag, pinch) groups along: every one of `GROUPS` and more between them, each at most a third more than
 * the one before (Karl, 2026-12-22: on the round steps alone the rows grew "very thick and even thicker" to two and a half times before they
 * split up again). From 1 up they are whole numbers of halves, so pull/stack, kept on a grid of 0.5 (`pullBase`), has its rows at each; below 1
 * they are whole numbers of ticks, the first of which has nothing between it and the next.
 */
export const ZOOM_STEPS: readonly number[] = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, ...[10, 100].flatMap(d => [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8].map(m => m * d)), 1000];

/**
 * The steps for another coin, priced near `price`: BTC's list moved by the whole decades between that price and $100,000, so it spans the
 * same share of the price (BTC's own list when the price is not known).
 */
export function groupsFor(price: number, steps: readonly number[] = GROUPS): readonly number[] {
  if (!(price > 0)) return steps;
  const shift = Math.round(Math.log10(price / 100_000));
  return shift === 0 ? steps : steps.map(g => Number((g * 10 ** shift).toPrecision(6)));
}

/**
 * `notches` steps along `steps` from `step` (negative: finer, positive: coarser), stopping at the ends. `step` need not be on the list
 * (the automatic step is not always): it counts as lying between its neighbours, and a step beyond an end stays where it is.
 */
export function stepBy(step: number, notches: number, steps: readonly number[] = GROUPS): number {
  if (!notches || !(step > 0)) return step;
  const eps = 1e-9;
  if (notches > 0) {
    const at = steps.findIndex(s => s > step * (1 + eps));
    return at < 0 ? step : steps[Math.min(steps.length - 1, at + notches - 1)]!;
  }
  let at = -1;
  steps.forEach((s, i) => { if (s < step * (1 - eps)) at = i; });
  return at < 0 ? step : steps[Math.max(0, at + notches + 1)]!;
}


/** The height a row is drawn at when its step was chosen (the Group list, Auto, a reset): the book at rest, and the least a zoom draws. */
export const ROW_PX = 17;
/** How tall the finest step's rows may grow at the most zoomed-in, as a share of `ROW_PX`. */
export const MAX_ROW_RATIO = 2.5;
/**
 * The share by which a step's rows may pass the bounds before the zoom regroups (hysteresis): a step stays while its rows are at least
 * 1 - slack of `ROW_PX`, and a finer one takes over only once its rows would be 1 + slack of it. A hand that wobbles about a boundary does not
 * flap the step (each regroup saves the grouping and lets the cues go).
 */
export const STEP_SLACK = 0.06;

/**
 * The zoom is a scale, pixels per unit of price, and it moves smoothly: the grouping is the finest step whose rows are at least `ROW_PX` tall
 * at that scale, and the rows are as tall as the step makes them (from `ROW_PX` up to the next step's ratio, a third more on `ZOOM_STEPS`). Zooming in, the
 * rows swell until the next finer step's rows would be `ROW_PX` tall, and the book regroups there: the prices stay where they were on screen,
 * only the bins change. The scale's range: the coarsest step at `ROW_PX`, the finest at `MAX_ROW_RATIO` times it.
 */
export function scaleRange(steps: readonly number[] = GROUPS, minRow = ROW_PX): { min: number; max: number } {
  return { min: minRow / steps[steps.length - 1]!, max: (minRow * MAX_ROW_RATIO) / steps[0]! };
}

/**
 * The step for `scale` (px per unit of price), keeping `current` (the step drawn now, which may be off the list: the automatic one) while its
 * rows stay within `STEP_SLACK` of the bounds, so a zoom never regroups the moment it starts, and never back and forth about a boundary.
 */
export function stepForScale(scale: number, current: number, steps: readonly number[] = GROUPS, minRow = ROW_PX, slack = STEP_SLACK): number {
  const eps = 1e-9;
  if (current > 0 && current * scale >= minRow * (1 - slack) && !steps.some(g => g < current * (1 - eps) && g * scale >= minRow * (1 + slack))) return current;
  return steps.find(g => g * scale >= minRow * (1 - eps)) ?? steps[steps.length - 1]!;
}

/**
 * Where the book's rows are. The mark's bin is centred on the line `yc` (where the middle row of a book of `ROW_PX` rows has its centre) when
 * the book is not scrolled (`offset` 0), and `offset` rows from it otherwise (positive: higher prices come down into view; it may be a fraction
 * once a zoom has held a price under the pointer). The rows run from `head` to `yEnd` (the last whole row of `ROW_PX` rows, as at rest), the
 * first and the last cut by those edges while they are taller than `ROW_PX`: row `r` shows bin `top - r` and starts at `y0 + r * rowH`. At
 * `ROW_PX` with no offset this is exactly the book of whole rows from `head` down.
 */
export interface BookFrame { markBin: number; top: number; rows: number; y0: number; rowH: number; yc: number; yEnd: number }
export function bookFrame(o: { mark: number; step: number; rowH: number; offset: number; head: number; h: number }): BookFrame {
  const whole = Math.max(6, Math.floor((o.h - o.head) / ROW_PX));
  const yc = o.head + Math.floor(whole / 2) * ROW_PX + ROW_PX / 2, yEnd = o.head + whole * ROW_PX;
  const markBin = Math.floor(o.mark / o.step), rowH = o.rowH;
  // The bin position at height y (a whole number on a row's top edge): the rows' bins are its floor.
  const at = (y: number): number => markBin + 0.5 + o.offset + (yc - y) / rowH;
  const top = Math.ceil(at(o.head) - 1e-9) - 1, bottom = Math.floor(at(yEnd) + 1e-9);
  return { markBin, top, rows: Math.max(1, top - bottom + 1), y0: yc - (top + 1 - (markBin + 0.5 + o.offset)) * rowH, rowH, yc, yEnd };
}

/**
 * The row whose drawn pixels hold height `y`: rows are drawn from whole pixels (`Math.round(y0 + r * rowH)`), so a point just above a rounded
 * edge belongs to the row drawn there, not to the one the fractional edge would give (the pointer always names the row it is seen on).
 */
export function rowAtY(y: number, y0: number, rowH: number): number {
  let r = Math.floor((y - y0) / rowH);
  if (Math.round(y0 + (r + 1) * rowH) <= y) r++;
  else if (Math.round(y0 + r * rowH) > y) r--;
  return r;
}

/** The price at height `y` of a book laid out as `bookFrame` lays it out (continuous: the zoom holds this price at this height). */
export function priceAtY(o: { mark: number; step: number; rowH: number; offset: number; yc: number; y: number }): number {
  return (Math.floor(o.mark / o.step) + 0.5 + o.offset + (o.yc - o.y) / o.rowH) * o.step;
}

/** The offset (in rows, possibly a fraction) that puts `price` at height `y` when the book is grouped by `step` with rows `rowH` tall. */
export function offsetHolding(o: { mark: number; step: number; rowH: number; price: number; y: number; yc: number }): number {
  return o.price / o.step - (Math.floor(o.mark / o.step) + 0.5) - (o.yc - o.y) / o.rowH;
}

/**
 * What a zoom holds still. The mark stays on its line while the book is centred on it (so the book swells and shrinks around the price and
 * nothing slides past), and the price under the pointer stays where it is once the book has been scrolled off the mark or with Alt held.
 * The wheel, a drag on the price column and a pinch follow this one rule.
 */
export const holdsMark = (o: { offsetRows: number; alt: boolean; mark: number }): boolean => o.offsetRows === 0 && !o.alt && o.mark > 0;

/**
 * The wheel as the order book uses it: each event moves a goal for the scale (its logarithm) and the book follows the goal over a few frames,
 * so a click of a mouse wheel is a short smooth zoom of `perClick` and a touchpad's small deltas zoom in proportion. A free-spinning wheel once
 * threw the zoom from one end of the list to the other, so nothing is banked: an event moves the goal by `maxEvent` at most (however many
 * clicks the browser folded into it), the goal never runs more than `lead` ahead of where the book is, and the book follows at `rate` at most
 * (natural-log units a second: five of the Group list's steps a second). Turning the wheel back starts from where the book is, never held up.
 */
export class WheelZoom {
  #goal = 0;
  #active = false;
  constructor(readonly perClick = Math.log(1.2), readonly maxEvent = Math.log(1.25), readonly lead = Math.log(2), readonly rate = 5 * Math.log(2.5), readonly tauMs = 70) {}
  get active(): boolean { return this.#active; }
  get goal(): number { return this.#goal; }
  /** An event's vertical delta (px; positive scrolls down, which zooms out) at the log scale `cur`, within [`lo`, `hi`]: the new goal. */
  add(delta: number, cur: number, lo = -Infinity, hi = Infinity): number {
    if (!delta) return this.#active ? this.#goal : cur;
    const d = Math.max(-this.maxEvent, Math.min(this.maxEvent, (-delta * this.perClick) / 100));
    if (!this.#active || (this.#goal - cur) * d < 0) this.#goal = cur;
    this.#goal = Math.max(lo, Math.min(hi, Math.max(cur - this.lead, Math.min(cur + this.lead, this.#goal + d))));
    this.#active = this.#goal !== cur;
    return this.#goal;
  }
  /** One frame `dtMs` after the last at log scale `cur`: where the book goes, or null once it has reached the goal (nothing more to draw). */
  advance(cur: number, dtMs: number): number | null {
    if (!this.#active) return null;
    const diff = this.#goal - cur, limit = (this.rate * Math.max(0, dtMs)) / 1000;
    let next = cur + Math.max(-limit, Math.min(limit, diff * (1 - Math.exp(-Math.max(0, dtMs) / this.tauMs))));
    if (Math.abs(this.#goal - next) < 1e-3) { next = this.#goal; this.#active = false; }
    return next;
  }
  /** Something else moved the zoom (a drag, a pinch, a Group pick): the wheel lets its goal go. */
  stop(): void { this.#active = false; }
}

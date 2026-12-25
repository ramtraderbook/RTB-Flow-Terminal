import { ARGUS_HOLDS, type ArgusFile, type ArgusKind, type ArgusWarning } from './files.ts';

/**
 * What Argus's list means at a moment: which warnings run and how long they still have, whether it has looked lately, how many of the last ones came true,
 * and where the marks of the earlier ones stand on the time axis. Pure, tests/inner-argus.test.mts.
 */
const MINUTE = 60_000;
/** When it has not looked for this long, the page says when it last did. */
export const OVERDUE_MS = 20 * MINUTE;

interface Span { readonly t0: number; readonly t1: number }
/**
 * Where in the width of the chart a moment is brought to, from 0 to 1: its middle, or, where the panel it was chosen in stands over that, the middle of the wider
 * part beside it. One of just now goes no further than near the right end, since the chart would be half empty else, and where it is to be seen already the chart stays as it is (null).
 */
export function placeOf(at: number, now: number, { t0, t1 }: Span, plot: { readonly x: number; readonly w: number }, panel: { readonly left: number; readonly right: number } | null): number | null {
  const near = 24, late = now - at < 0.2 * (t1 - t0), end = plot.x + plot.w, x = plot.x + (at - t0) / (t1 - t0) * plot.w, under = (place: number): boolean => panel !== null && place > panel.left - near && place < panel.right + near;
  if (late && x > plot.x + near && x <= end && !under(x)) return null; let from = plot.x, to = end;
  if (panel && under((from + to) / 2) && Math.max(panel.left - from, to - panel.right) > 2 * near) { if (panel.left - from > to - panel.right) to = panel.left; else from = panel.right; }
  return (from + (to - from) * (late ? 0.8 : 0.5) - plot.x) / plot.w;
}

/**
 * The time by the clock the warnings are written with. On a device whose own clock is wrong no warning may show that is over, nor one with more than its hour
 * left: `skew` is what the pass knows of that clock (the service's less this one's). And it is never earlier than Argus's last look, counted on from
 * there by the device's steady clock, which nobody sets.
 */
export class ServiceClock {
  #skew = 0; #floor = -Infinity;
  constructor(private wall: () => number = Date.now, private steady: () => number = () => performance.now()) {}
  /** A file has come: when Argus last looked, and what the pass says of this device's clock now. */
  told(checked: number, skew: number): void { this.#skew = skew; this.#floor = Math.max(this.#floor, checked - this.steady()); }
  now(): number { return Math.max(this.wall() + this.#skew, this.#floor + this.steady()); }
}

/**
 * The list as it stood at a moment: no warning given after it, and of one whose hour was not over by then neither how big that hour was nor whether the warning
 * came true. A replay sees no more than that. The same list holds from `from` until `until`.
 */
export interface Known { readonly all: readonly ArgusWarning[]; readonly from: number; readonly until: number; readonly list: readonly ArgusWarning[] }
export function knownAt(file: ArgusFile, at: number): Known {
  const all = file.warnings; let n = all.length; while (n > 0 && all[n - 1]!.t > at) n--;
  const list = all.slice(0, n); let until = all[n]?.t ?? Infinity, i = n - 1;
  for (; i >= 0 && list[i]!.t + ARGUS_HOLDS > at; i--) { until = Math.min(until, list[i]!.t + ARGUS_HOLDS); list[i] = { ...list[i]!, after: null, came: null }; }
  return { all, from: Math.max(n ? list[n - 1]!.t : -Infinity, i >= 0 ? list[i]!.t + ARGUS_HOLDS : -Infinity), until, list };
}

/** Whether two lists say the same: a file read again that brings nothing new changes nothing on the page. */
export const sameList = (a: readonly ArgusWarning[], b: readonly ArgusWarning[]): boolean => a.length === b.length && a.every((w, i) => { const o = b[i]!; return w.t === o.t && w.kind === o.kind && w.came === o.came && w.after === o.after && w.before === o.before; });

/** What it says at a moment: the warnings whose hour is not over, the one that ends last first; the minutes that one has left (60 … 1; 0 with none) and when it ends. */
export interface ArgusNow { readonly running: readonly ArgusWarning[]; readonly left: number; readonly until: number; readonly checked: number; readonly overdue: boolean }
export function argusNow(file: ArgusFile, at: number): ArgusNow {
  const running = file.warnings.filter(w => w.t <= at && at < w.t + ARGUS_HOLDS).reverse(), until = running.length ? running[0]!.t + ARGUS_HOLDS : 0;
  return { running, left: running.length ? leftOf(running[0]!, at) : 0, until, checked: file.checked, overdue: at - file.checked > OVERDUE_MS };
}
/** How long until the minutes left change (ms), with a warning running. */
export const nextMinute = (now: ArgusNow, at: number): number => Math.max(1, now.until - at - (now.left - 1) * MINUTE);

/** How a warning ended: its hour still runs, it came true, it did not; `soon`: its hour is just over, and what that brought has not come yet; `open`: it is not known. */
export type ArgusEnd = 'runs' | 'soon' | 'came' | 'not' | 'open';
const SOON_MS = 30 * MINUTE;
export const endOf = (w: ArgusWarning, at: number): ArgusEnd => at < w.t + ARGUS_HOLDS ? 'runs' : w.came !== null ? w.came ? 'came' : 'not' : w.after === null && at < w.t + ARGUS_HOLDS + SOON_MS ? 'soon' : 'open';
/** The minutes a warning's hour still has: 60 … 1, 0 once it is over. */
export const leftOf = (w: ArgusWarning, at: number): number => Math.min(60, Math.max(0, Math.ceil((w.t + ARGUS_HOLDS - at) / MINUTE)));

/** Of the last `n` warnings whose end is known, how many came true; `kind`: of those of that kind among them. */
export interface Count { readonly n: number; readonly came: number; readonly kind: ArgusKind | null }
/** The last ones looked back at, whatever is counted, so that the kinds add up to no more than all; and the fewest anything is said of: of all kinds together, and of one. */
const LAST = 30, LEAST = 5, LEAST_OF_KIND = 10;
export const ARGUS_KINDS: readonly ArgusKind[] = ['bigger', 'wakes', 'storm'];
function count(list: readonly ArgusWarning[], kind: ArgusKind | null): Count | null {
  const known = list.slice(-LAST).filter(w => w.came !== null && (kind === null || w.kind === kind));
  return known.length >= (kind ? LEAST_OF_KIND : LEAST) ? { n: known.length, came: known.filter(w => w.came).length, kind } : null;
}
/** Beside one warning: of its own kind where there are enough of them, else of all; null where there are too few to say anything. */
export const countFor = (list: readonly ArgusWarning[], kind: ArgusKind): Count | null => count(list, kind) ?? count(list, null);
/** All of them, then each kind there are enough of. */
export const counts = (list: readonly ArgusWarning[]): Count[] => [count(list, null), ...ARGUS_KINDS.map(kind => count(list, kind))].filter((c): c is Count => c !== null);

/**
 * A mark on the time axis: the warnings from the `from`th to the `to`th of the list, at the middle of their minutes. `full` where the hour after was what every one
 * of them said, `hollow` where it was for none, `half` for anything between and where it is not known.
 */
export interface Mark { readonly t: number; readonly from: number; readonly to: number; readonly form: 'full' | 'hollow' | 'half' }
export const formOf = (set: readonly ArgusWarning[]): Mark['form'] => set.every(w => w.came === true) ? 'full' : set.every(w => w.came === false) ? 'hollow' : 'half';
/** A mark's height, its width, and the width of one that stands for several (px); two never come closer than a pixel. */
export const MARK_H = 7, MARK_W = 7, JOINED_W = 11;
/**
 * One mark for those that would touch, where a pixel is `scale` ms wide. Always worked out from the oldest one on, so that none falls apart or joins another
 * while the chart is only moved.
 */
export function joinMarks(list: readonly ArgusWarning[], scale: number): Mark[] {
  const sets: { sum: number; from: number; to: number }[] = [], mid = (s: { sum: number; from: number; to: number }): number => s.sum / (s.to - s.from + 1), wide = (s: { from: number; to: number }): number => s.to > s.from ? JOINED_W : MARK_W;
  list.forEach((w, i) => {
    let set = { sum: w.t, from: i, to: i };
    // Joined to the one before it, two may reach one still further back.
    for (let last = sets[sets.length - 1]; last && mid(set) - mid(last) < ((wide(set) + wide(last)) / 2 + 1) * scale; last = sets[sets.length - 1]) { sets.pop(); set = { sum: last.sum + set.sum, from: last.from, to: set.to }; }
    sets.push(set);
  });
  return sets.map(s => ({ t: mid(s), from: s.from, to: s.to, form: formOf(list.slice(s.from, s.to + 1)) }));
}
/** The mark nearest to `x` within `reach` (px), or null. `xOf`: where a moment stands. */
export function markNear(marks: readonly Mark[], xOf: (t: number) => number, x: number, reach: number): Mark | null {
  let best: Mark | null = null, off = reach;
  for (const m of marks) { const d = Math.abs(xOf(m.t) - x); if (d <= off) { best = m; off = d; } }
  return best;
}

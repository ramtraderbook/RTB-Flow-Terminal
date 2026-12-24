// RTB: the print book's coverage of one candle, from the evidence the hub keeps (its answer count and windows):
// covered, cut (an answer said it was full at its limit above the requested size), or not reached (no window covers
// the candle, the answer was asked from a larger size, or the page book let small orders go).
import { printsStateOf, type PrintsWindow } from './print-windows.ts';

export interface PrintCoverageSource {
  readonly prints?: { readonly items: readonly unknown[]; readonly whole?: number };
  readonly book?: () => { readonly items: readonly unknown[]; readonly whole?: number };
  printsFrom(from: number, to: number): number;
  printsWithin(from: number, to: number): number;
}

export interface PrintCoverage {
  /** covered: every order from the requested size up is held; cut: a full answer above it; trimmed: the page book let small orders go; uncovered: asked from a larger size; missing: no window covers this candle; none: no answer yet. */
  state: 'covered' | 'cut' | 'trimmed' | 'uncovered' | 'missing' | 'none';
  floor: number;
}

const EPS = 1e-9;
const finite = (n: number): boolean => Number.isFinite(n);

export function printCoverage(src: PrintCoverageSource | null | undefined, t: number, tfMs: number, minUsd: number): PrintCoverage {
  if (!src) return { state: 'none', floor: Infinity };
  const book = src.prints ?? src.book?.();
  if (!book) return { state: 'none', floor: Infinity };
  const whole = typeof book.whole === 'number' && Number.isFinite(book.whole) ? book.whole : 0;
  const to = t + tfMs;
  const st = printsStateOf(book);
  if (st) {
    const from = src.printsFrom(t, to);
    if (!finite(from)) return { state: st.answers > 0 ? 'missing' : 'none', floor: Infinity };
    const wins = [...(st.main && st.main.revision === st.revision() ? [st.main] : []), ...st.own].filter(w => w.t0 <= t && (w.live || w.t1 >= to));
    const eff = (w: PrintsWindow): number => Math.max(w.floor + (w.cut ? 0.01 : 0), whole);
    let best: PrintsWindow | null = null, bestFloor = Infinity;
    for (const w of wins) { const f = eff(w); if (f < bestFloor) { bestFloor = f; best = w; } }
    if (!best) return { state: 'uncovered', floor: from };
    if (bestFloor <= minUsd + EPS) return { state: 'covered', floor: bestFloor };
    if (whole > minUsd + EPS && bestFloor <= whole + 0.005) return { state: 'trimmed', floor: bestFloor };
    if (best.cut && best.min <= minUsd + EPS) return { state: 'cut', floor: bestFloor };
    return { state: 'uncovered', floor: bestFloor };
  }
  // A book without the hub's evidence (tests and other sources): the numeric floors alone.
  const from = src.printsFrom(t, to), within = src.printsWithin(t, to);
  const finiteFrom = finite(from), finiteWithin = finite(within);
  if (!finiteFrom && !finiteWithin && book.items.length === 0) return { state: 'none', floor: Infinity };
  if (!finiteFrom || !finiteWithin) return { state: 'uncovered', floor: Infinity };
  const floor = Math.max(from, within);
  if (floor > minUsd + EPS) return whole > minUsd + EPS && floor <= whole + 0.005 ? { state: 'trimmed', floor } : { state: 'cut', floor };
  return { state: 'covered', floor };
}

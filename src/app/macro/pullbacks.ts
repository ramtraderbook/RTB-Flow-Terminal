/**
 * What this coin's own past says about a retracement: where earlier moves of a like size were given back to before price went on, against the
 * same count on shuffled prices (blocks of the same daily moves in another order, which have no memory of any level). Drawn as ticks along the
 * Fibonacci tool, with how many of them stopped at one of its levels and how many would have by chance. Pure; tests/macro-pullbacks.test.mts.
 */

/** A leg and how much of it was given back before price passed its end again: 0.5 is half; 1 or more, all of it. Not over yet: `open`. */
export interface Pullback { readonly from: number; readonly to: number; readonly turned: number; readonly size: number; readonly back: number; readonly open: boolean }

/** How a move is measured: in dollars, or in growth (equal steps are equal percentages), which is how a log chart shows it. */
export type Ruler = 'price' | 'growth';

/**
 * The legs of one direction (`up`: from a low to a high) that a turn of at least `turn` (a growth) ended, in the highs and lows of the days. The
 * legs alternate, so each is counted once, and how deep it was given back is known when price passes its end or gives back all of it.
 */
export function pullbacksOf(h: ArrayLike<number>, l: ArrayLike<number>, up: boolean, turn: number, ruler: Ruler): Pullback[] {
  const n = h.length, hi = (i: number): number => up ? Math.log(h[i]!) : -Math.log(l[i]!), lo = (i: number): number => up ? Math.log(l[i]!) : -Math.log(h[i]!);
  const legs: { a: number; b: number }[] = []; let a = 0, b = 0, rising = true;
  // A zigzag: a leg ends at its highest day once price has turned `turn` from it.
  for (let i = 1; i < n; i++) {
    if (rising) { if (hi(i) >= hi(b)) b = i; else if (hi(b) - lo(i) >= turn) { if (hi(b) - lo(a) >= turn) legs.push({ a, b }); rising = false; a = i; } }
    else if (lo(i) <= lo(a)) a = i; else if (hi(i) - lo(a) >= turn) { rising = true; b = i; }
  }
  const at = ruler === 'growth' ? (x: number): number => x : (x: number): number => up ? Math.exp(x) : -Math.exp(-x);
  return legs.map(({ a, b }) => {
    let deep = b, i = b + 1, open = true;
    for (; i < n; i++) { if (hi(i) > hi(b)) { open = false; break; } if (lo(i) < lo(deep) || deep === b) deep = i; if (lo(i) <= lo(a)) { open = false; break; } }
    const size = hi(b) - lo(a), top = at(hi(b)), foot = at(lo(a));
    return { from: a, to: b, turned: deep, size, back: deep === b ? 0 : (top - at(lo(deep))) / (top - foot), open };
  });
}

/** How near a level (as a share of the move) a pullback has to end to count as ending at it. */
export const NEAR = 0.02;
export const nearLevel = (back: number, levels: readonly number[], near = NEAR): boolean => levels.some(q => Math.abs(q - back) <= near);

export interface Evidence { readonly n: number; readonly at: number; /** How many of as many would have by chance: the average over the shuffled histories, and what 9 in 10 of them stayed between. */ readonly chance: number; readonly low: number; readonly high: number; readonly backs: readonly number[] }

/** A small generator with a seed, so the comparison is the same each time it is drawn. */
function random(seed: number): () => number { let s = seed >>> 0; return () => { s = s + 0x6d2b79f5 | 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }

/**
 * The evidence for a move of `size` (a growth): this coin's finished pullbacks after moves at least half that size, how many ended at a level, and
 * how many do on the same days shuffled in blocks of `block`. The levels at 0 and 1 are left out: every pullback starts at one and stops at the other.
 * A step at a time, one shuffled history each, so a page can fit it between its frames.
 */
export function* evidenceSteps(h: ArrayLike<number>, l: ArrayLike<number>, c: ArrayLike<number>, up: boolean, size: number, ruler: Ruler, ratios: readonly number[], shuffles = 120, block = 20): Generator<void, Evidence, void> {
  const turn = Math.max(0.05, size * 0.15), least = size * 0.5, levels = ratios.filter(q => q > 0 && q < 1);
  const count = (hh: ArrayLike<number>, ll: ArrayLike<number>): number[] => pullbacksOf(hh, ll, up, turn, ruler).filter(p => !p.open && p.size >= least && p.back < 1).map(p => p.back);
  const backs = count(h, l), at = backs.filter(b => nearLevel(b, levels)).length, n = c.length, shares: number[] = [];
  if (backs.length >= 3) {
    // Each day as its growth from the close before: how far its high, its low and its own close were from there.
    const rnd = random(20261222), hh = new Float64Array(n), ll = new Float64Array(n), high = new Float64Array(n), low = new Float64Array(n), close = new Float64Array(n);
    for (let j = 1; j < n; j++) { const before = c[j - 1]!; high[j] = h[j]! / before; low[j] = l[j]! / before; close[j] = c[j]! / before; }
    for (let s = 0; s < shuffles; s++) {
      let p = c[0]!, j = 0, left = 0; hh[0] = h[0]!; ll[0] = l[0]!;
      for (let i = 1; i < n; i++) { if (left-- <= 0) { j = 1 + Math.floor(rnd() * (n - 1)); left = block - 1; } else if (++j >= n) j = 1; hh[i] = p * high[j]!; ll[i] = p * low[j]!; p *= close[j]!; }
      const found = count(hh, ll); if (found.length) shares.push(found.filter(b => nearLevel(b, levels)).length / found.length);
      yield;
    }
  }
  shares.sort((x, y) => x - y);
  const of = (q: number): number => shares.length ? shares[Math.min(shares.length - 1, Math.floor(q * shares.length))]! * backs.length : NaN;
  return { n: backs.length, at, chance: shares.length ? shares.reduce((x, y) => x + y, 0) / shares.length * backs.length : NaN, low: of(0.05), high: of(0.95), backs };
}
/** The same, all at once. */
export function evidenceFor(...a: Parameters<typeof evidenceSteps>): Evidence { const g = evidenceSteps(...a); let r = g.next(); while (!r.done) r = g.next(); return r.value; }

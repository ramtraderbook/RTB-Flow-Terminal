/**
 * The Liquidations panel's teaching scene (2026-12-22, in place of the 2026-12-18 sample, which was 16 columns of a few cells and looked like
 * nothing on the map): one made-up stretch of levels at their true prices, drawn small once for every look, so what each look does is seen by
 * comparing the pictures. Drawn through the map's own rules (`heatGrid`, `heatStrengths`), so a rule that changes changes the pictures.
 *
 * What is in it, each there to tell one look from another:
 * - the price, drifting down and turning; the shorts' levels above it, the longs' below, each gone once the price reaches it;
 * - one lasting wall on each side, far larger than the rest (Largest only keeps these);
 * - a block of large levels side by side (the biggest-stand-out rule lights it; Local does not, each is as large as its neighbours);
 * - lone levels of a middling size with little beside them (Local lights them);
 * - a quiet first part at an eighth of the dollars, with levels of its own (Each moment brings it up beside the busy part);
 * - small levels of every length everywhere.
 *
 * Fixed numbers, no randomness at run time: the same scene on every page.
 */
import { heatGrid, heatStrengths, type HeatInput } from './liq-heat.ts';
import { keepSides, keptArray, type LiqLookScale, type LiqSides } from './liq-map.ts';
import type { LiqRow, PriceCells } from './liq-rows.ts';

const HOUR = 3_600_000;
/** The scene's grid: snapshots across, price cells down (the first at `p1`), its prices and times; a level is one cell of `step` dollars. */
export const SAMPLE = { cols: 72, cells: 64, p0: 96_000, p1: 104_000, step: 125, t0: 0, t1: 72 * HOUR } as const;
/** The first snapshot of the busy part; before it every amount is an eighth. */
const BUSY = 27, QUIET = 1 / 8;
/** The made-up price of snapshot `k`: down over the scene, with a turn up in the middle. */
export const sampleMark = (k: number): number => {
  const x = k / (SAMPLE.cols - 1);
  return 100_700 - 1_500 * x + 520 * Math.sin(x * 7.2) + 160 * Math.sin(x * 23);
};

/** A level: its price, the snapshots it stands over (`from` up to `to`) and its dollars. */
interface Level { price: number; from: number; to: number; usd: number }
/** The features, named for the tests: a wall on each side, the block's levels, the lone levels, and the quiet part's own. */
const WALLS: readonly Level[] = [{ price: 97_300, from: 0, to: 72, usd: 34e6 }, { price: 102_700, from: 16, to: 72, usd: 24e6 }];
const BLOCK: readonly Level[] = [0, 1, 2, 3, 4, 5].map(i => ({ price: 98_560 - i * 125, from: BUSY + 4, to: 66 + (i % 3) * 3, usd: 6e6 + (i % 2) * 5e5 }));
const LONE: readonly Level[] = [{ price: 103_560, from: 30, to: 62, usd: 2.4e6 }, { price: 96_440, from: 20, to: 70, usd: 2.4e6 }, { price: 101_800, from: 44, to: 72, usd: 2.6e6 }];
const EARLY: readonly Level[] = [{ price: 98_940, from: 2, to: BUSY, usd: 26e6 }, { price: 102_060, from: 0, to: BUSY - 4, usd: 20e6 }, { price: 103_190, from: 6, to: BUSY, usd: 11e6 }, { price: 98_060, from: 8, to: BUSY, usd: 12e6 }];
export const SAMPLE_PLACES = { walls: WALLS, block: BLOCK, lone: LONE, early: EARLY, busy: BUSY } as const;

function levels(): Level[] {
  let seed = 11;
  const next = (): number => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; };
  const out = [...WALLS, ...BLOCK, ...LONE, ...EARLY];
  // Small levels: most of them very small, a few near the middling ones.
  for (let i = 0; i < 190; i++) {
    const price = SAMPLE.p0 + (Math.floor(next() * SAMPLE.cells) + 0.5) * SAMPLE.step, from = Math.floor(next() * SAMPLE.cols - 8), long = 4 + Math.floor(next() * 26);
    out.push({ price, from: Math.max(0, from), to: from + long, usd: 60_000 + 1_100_000 * next() ** 4 });
  }
  return out;
}

/** The made-up snapshots: each level where it stands, on its side of the price, until the price has reached it. */
function sampleRows(): LiqRow[] {
  const all = levels(), gone = new Set<Level>(), empty = new Float32Array(0), rows: LiqRow[] = [];
  for (let c = 0; c < SAMPLE.cols; c++) {
    const mark = sampleMark(c), before = sampleMark(Math.max(0, c - 1)), long = new Map<number, number>(), short = new Map<number, number>();
    for (const l of all) {
      if (c < l.from || c >= l.to || gone.has(l)) continue;
      if ((l.price - mark) * (l.price - before) <= 0 || Math.abs(l.price - mark) < SAMPLE.step) { gone.add(l); continue; }
      const side = l.price < mark ? long : short, k = Math.floor(l.price / SAMPLE.step);
      side.set(k, (side.get(k) ?? 0) + l.usd * (c < BUSY ? QUIET : 1));
    }
    const list = (m: Map<number, number>): PriceCells => { const s = [...m].sort((a, b) => a[0] - b[0]); return { k: Int32Array.from(s, x => x[0]), usd: Float32Array.from(s, x => x[1]) }; };
    rows.push({ asOf: c * HOUR, createdAt: c * HOUR, fetchedAt: c * HOUR, mark, long: empty, short: empty, longCoin: empty, shortCoin: empty, cells: { step: SAMPLE.step, long: list(long), short: list(short) } });
  }
  return rows;
}
let made: LiqRow[] | null = null;

/** The snapshots `from` up to `to` and the prices between `p0` and `p1` (whole cells): the whole scene, or a part of it drawn larger. */
export interface SampleCut { from: number; to: number; p0: number; p1: number }
export const SAMPLE_WHOLE: SampleCut = { from: 0, to: SAMPLE.cols, p0: SAMPLE.p0, p1: SAMPLE.p1 };

/**
 * The scene, or a cut of it, drawn under a look's scaling and the sides shown: each cell's strength (0 to 1, before Contrast) and side (1: longs),
 * by column then cell (`c * cells + j`), as the map's own picture is. The scale is the whole scene's: a cut is a part of the same picture.
 */
export function samplePicture(scale: LiqLookScale, sides: LiqSides = 'both', cut: SampleCut = SAMPLE_WHOLE): { alpha: Float32Array; side: Uint8Array; cols: number; cells: number } {
  const local = scale.shading === 'local', rows = made ??= sampleRows();
  const input: HeatInput = { rows, edges: [], capMs: HOUR, t0: SAMPLE.t0, t1: SAMPLE.t1, p0: SAMPLE.p0, p1: SAMPLE.p1, cols: SAMPLE.cols, cells: SAMPLE.cells,
    now: SAMPLE.t1, perMoment: !local && scale.across === 'moment', eachSide: !local && sides === 'both' && scale.sideScale === 'each', keptSide: keptArray(sides, false) };
  const grid = heatGrid(input);
  keepSides(grid, sides, false);
  const { alpha, side } = heatStrengths(grid, scale.shading, input);
  const top = sampleCell(cut.p1 - SAMPLE.step / 2), cells = Math.round((cut.p1 - cut.p0) / SAMPLE.step), cols = cut.to - cut.from;
  if (cols === SAMPLE.cols && cells === SAMPLE.cells) return { alpha, side, cols, cells };
  const a = new Float32Array(cols * cells), s = new Uint8Array(cols * cells);
  for (let c = 0; c < cols; c++) {
    const at = (cut.from + c) * SAMPLE.cells + top;
    a.set(alpha.subarray(at, at + cells), c * cells); s.set(side.subarray(at, at + cells), c * cells);
  }
  return { alpha: a, side: s, cols, cells };
}

/** The cell a price is drawn in. */
export const sampleCell = (price: number): number => Math.floor((SAMPLE.p1 - price) / SAMPLE.step);

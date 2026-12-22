/**
 * The Liquidations panel's teaching sample (the 2026-12-18 settings design, round 3: one sample between Show and Strength). Made-up levels,
 * drawn through the map's own rules (`heatGrid`, `heatStrengths`), so a change to Shading, Compare across, Side scale, Contrast or Sides
 * shows on the sample as it does on the map:
 *
 * - the price drifting down, 3 % over the sample;
 * - one lasting large band of longs' liquidations at a fixed price (Local lights it, its neighbours are small);
 * - a block of large shorts' levels side by side (Balanced lights it; Local not, each is as large as its neighbours);
 * - a quiet first half at a third of the dollars (Each moment brings it up beside the busy half);
 * - one short spike above the price, in a single snapshot;
 * - the shorts' levels smaller than the longs' (dust at a third; Each side brings them up);
 * - dust everywhere.
 *
 * Fixed numbers, no randomness at run time: the same picture on every page.
 */
import { heatGrid, heatStrengths, type HeatInput } from './liq-heat.ts';
import { keepSides, keptArray, type LiqLookScale, type LiqSides } from './liq-map.ts';
import type { LiqRow } from './liq-rows.ts';

const HOUR = 3_600_000;
/** The sample's grid: snapshots across, price cells down (the first at `p1`), its prices and times. */
export const SAMPLE = { cols: 16, cells: 24, p0: 92_000, p1: 104_000, t0: 0, t1: 16 * HOUR } as const;
const EDGES: readonly number[] = Array.from({ length: 100 }, (_, i) => (i + 1) * 0.1);
/**
 * The features, each a price range (one cell is 500) and its dollars: the band and the spike narrow, as a real wall is (Local lights a level
 * above its neighbours, not one as wide as them); the block three cells of large levels side by side; the spike in one snapshot only.
 */
const BAND = { lo: 94_200, hi: 94_300, usd: 30_000_000 }, BLOCK = { lo: 101_000, hi: 102_500, usd: 4_500_000 }, SPIKE = { lo: 99_700, hi: 99_800, usd: 6_000_000, at: 11 };
/** The made-up price of snapshot `k`. */
export const sampleMark = (k: number): number => 100_000 - 3_000 * k / (SAMPLE.cols - 1);

/** The dollars a feature puts in a bucket: its part of the range. */
const share = (f: { lo: number; hi: number; usd: number }, lo: number, hi: number): number => Math.max(0, Math.min(hi, f.hi) - Math.max(lo, f.lo)) * f.usd / (f.hi - f.lo);

/** The made-up rows: each bucket's dollars added up from the price outwards, as the service writes them. */
function sampleRows(): LiqRow[] {
  let seed = 7;
  const dust = (): number => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; };
  const rows: LiqRow[] = [];
  for (let k = 0; k < SAMPLE.cols; k++) {
    const mark = sampleMark(k), quiet = k < SAMPLE.cols / 2 ? 1 / 3 : 1, long = new Float32Array(EDGES.length), short = new Float32Array(EDGES.length);
    let l = 0, s = 0;
    for (let i = 0; i < EDGES.length; i++) {
      const near = i ? EDGES[i - 1]! / 100 : 0, far = EDGES[i]! / 100;
      const lLo = mark * (1 - far), lHi = mark * (1 - near), sLo = mark * (1 + near), sHi = mark * (1 + far), wide = (lHi - lLo) / 500;
      // Dust: 100k to 600k dollars per 500 of price, the shorts' at a third.
      const lu = (100_000 + 500_000 * dust()) * wide + share(BAND, lLo, lHi);
      const su = (100_000 + 500_000 * dust()) * wide / 3 + share(BLOCK, sLo, sHi) + (k === SPIKE.at ? share(SPIKE, sLo, sHi) : 0);
      l += lu * quiet; s += su * quiet;
      long[i] = l; short[i] = s;
    }
    const at = k * HOUR;
    rows.push({ asOf: at, createdAt: at, fetchedAt: at, mark, long, short, longCoin: new Float32Array(EDGES.length), shortCoin: new Float32Array(EDGES.length) });
  }
  return rows;
}
const ROWS = sampleRows();

/**
 * The sample drawn under a look's scaling and the sides shown: each cell's strength (0 to 1, before Contrast) and side (1: longs), by
 * column then cell (`c * cells + j`), as the map's own picture is.
 */
export function samplePicture(scale: LiqLookScale, sides: LiqSides): { alpha: Float32Array; side: Uint8Array } {
  const local = scale.shading === 'local';
  const input: HeatInput = { rows: ROWS, edges: EDGES, capMs: HOUR, t0: SAMPLE.t0, t1: SAMPLE.t1, p0: SAMPLE.p0, p1: SAMPLE.p1, cols: SAMPLE.cols, cells: SAMPLE.cells,
    now: SAMPLE.t1, perMoment: !local && scale.across === 'moment', eachSide: !local && sides === 'both' && scale.sideScale === 'each', keptSide: keptArray(sides, false) };
  const grid = heatGrid(input);
  keepSides(grid, sides, false);
  const { alpha, side } = heatStrengths(grid, scale.shading, input);
  return { alpha, side };
}

/** The cell a price is drawn in, and where the features stand (for the tests). */
export const sampleCell = (price: number): number => Math.floor((SAMPLE.p1 - price) / (SAMPLE.p1 - SAMPLE.p0) * SAMPLE.cells);
export const SAMPLE_PLACES = { band: BAND, block: BLOCK, spike: SPIKE } as const;

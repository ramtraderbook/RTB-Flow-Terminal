/**
 * How the liquidation levels turn dollars into length and colour (Karl's picks of 2026-12-09, from side-by-side pictures of today's look and
 * each proposal on the same snapshots; Research_Findings.md "Signal channels"). Pure: the liquidation column, its sub-columns and the map's
 * lanes read their scales from here.
 *
 * - Bars stay linear, on a steady ruler (`levelRuler`): a full-width bar stands for the largest row of the view and half a view either side,
 *   over `RULER_SHARE`. Nothing looks cut off, a bar twice as long is twice the dollars, and a small pan moves no bar.
 * - Lanes are as strong as `laneHeat` says: by the logarithm against the median row, bent by a power, full only at the largest row of the view
 *   and half a view either side, so small rows stay faint but seen and only the largest few stand out. Scales offers two other shadings:
 *   Steps (`stepStrength`, six shades a factor of three apart) and Local (`localStrengths`, each row against the rows around it).
 * - What the running totals leave out above and below the view is said at their ends (liq-levels.ts `beyondView`).
 */
/** The share of the width the steady ruler gives the largest row it holds. */
export const RULER_SHARE = 0.8;
/** The most rows the ruler reads (twice a view of 3 px rows on the tallest screens is under 2,000). */
export const RULER_ROWS = 10_000;

/** The view and half a view either side of it: where the steady ruler and the lanes' strength look for their largest row. */
export function rulerSpan(p0: number, p1: number): { lo: number; hi: number } {
  const half = Math.max(0, p1 - p0) / 2;
  return { lo: p0 - half, hi: p1 + half };
}

/**
 * The dollars a full-width bar stands for on the steady ruler: the largest row near the view (liq-levels.ts `rulerMax`, at least `inView`, the largest row in
 * the view itself) over `RULER_SHARE`, never below 1. A row in view is at most four fifths of the width; where a larger row stands just out of
 * view the bars in view are shorter, and they do not change as the view moves until such a row comes within half a view.
 */
export const steadyScale = (near: number, inView: number): number => Math.max(1, Math.max(near, inView) / RULER_SHARE);

/**
 * The dollars a full-width bar stands for under Fit view (the Levels control's Scales): the largest row in view at `RULER_SHARE` of the
 * width, so zoomed in the bars use the room; never below 1. The bars change as the view moves, as a larger row comes into it or leaves.
 */
export const fitScale = (inView: number): number => Math.max(1, inView / RULER_SHARE);

/** Dollars under which a lane's row is not coloured. */
export const LANE_FLOOR = 1e4;

/**
 * The colour strength of a lane's rows (Karl's pick of 2026-12-09, Neon's log-power): 0.04 + 0.84 × (ln(1 + u / m) / ln(1 + top / m))^1.4,
 * where `m` is the median of `values` (the rows in view, each side apart) and `top` the largest row of the view and half a view either side
 * (`rulerSpan`; never under the largest in view). The smallest rows are a faint 0.04, the median about 0.08, only the largest reach 0.88, and
 * a pan changes no row's strength until a larger row comes near. Nothing under `LANE_FLOOR`. Measured on 60 snapshots at ±20 %: dollars left
 * invisible in both the column's bars and the lanes fell from 6.0 % to 1.4 % against the old rule (linear to the 97th percentile, cut at
 * 6 %), and rows at the strongest value from 3.1 % to 0.2 %.
 */
export function laneHeat(values: readonly number[], top: number): (usd: number) => number {
  const sorted = values.filter(v => v > 0).sort((a, b) => a - b);
  if (!sorted.length) return () => 0;
  return heatOver(sorted[sorted.length >> 1]!, Math.max(top, sorted[sorted.length - 1]!));
}
/**
 * `laneHeat`'s rule once its median `med` and its largest `max` are known (the liquidation heat map finds them without sorting: liq-heat.ts).
 * `floor`: the least amount coloured, `LANE_FLOOR` in dollars (the heat map in coins passes its worth in coins).
 */
export function heatOver(med: number, max: number, floor = LANE_FLOOR): (usd: number) => number {
  const den = Math.log1p(max / med);
  // One row, or rows all alike: each is the largest.
  if (!(den > 0)) return usd => usd < floor ? 0 : 0.88;
  return usd => usd < floor ? 0 : 0.04 + 0.84 * Math.min(1, Math.log1p(usd / med) / den) ** 1.4;
}

/**
 * The median of the positive `values` (the upper one of an even count, as `laneHeat` takes it), 0 where none is positive. Steps and Local
 * measure every row against it, so a zoom that scales every row alike changes no strength.
 */
export function positiveMedian(values: readonly number[]): number {
  const sorted = values.filter(v => v > 0).sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1]! : 0;
}

/** Under Steps and Local, rows under this share of the median row are not drawn (the floor moves with the zoom, as the median does). */
export const SHADE_FLOOR = 1 / 9;
/** Steps' shades, from the first (the median row's) to the last, each `STEP_RATIO` times the dollars of the one before. */
export const STEP_SHADES = [0.05, 0.16, 0.32, 0.52, 0.72, 0.88] as const;
export const STEP_RATIO = 3;
/** Each step's edge is a blend over ±`STEP_BLEND` of it, so a pan that moves the median a little moves no row a whole shade. */
const STEP_BLEND = 0.1;
const clamp01 = (v: number): number => v <= 0 ? 0 : v >= 1 ? 1 : v;

/**
 * A row's strength under Steps (the Levels control's Scales; picked by Karl, 2026-12-09, from pictures of seven kinds of shading): six shades,
 * each three times the dollars of the one before, counted from `med`, the median row in view. Under a ninth of it nothing; to it 0.05; then
 * 0.16 at the median, 0.32 at three times it, 0.52 at nine, 0.72 at 27 and 0.88 from 81 times on. So a shade reads as a multiple of the
 * ordinary row, the same at every zoom: on 60 snapshots at three zooms rows alike in strength fell from a third (Balanced) to 6 %.
 */
export function stepStrength(usd: number, med: number): number {
  if (!(usd > 0) || !(med > 0) || usd < med * SHADE_FLOOR) return 0;
  let s: number = STEP_SHADES[0];
  for (let i = 0; i + 1 < STEP_SHADES.length; i++) {
    const at = med * STEP_RATIO ** i;
    s += (STEP_SHADES[i + 1]! - STEP_SHADES[i]!) * clamp01((usd - (1 - STEP_BLEND) * at) / (2 * STEP_BLEND * at));
  }
  return s;
}
/** The lanes' strength under Steps over `values` (the rows in view, each side apart, as `laneHeat` reads them); `top` is not read. */
export function stepsHeat(values: readonly number[], _top: number): (usd: number) => number {
  const med = positiveMedian(values);
  return usd => stepStrength(usd, med);
}

/**
 * Local's neighbourhood widened where the rows are coarse (the liquidation heat map beyond 5 %, whose buckets are 5/16 % wide: ±0.5 % holds
 * one or two of them): out to the `each`th neighbour on either side where that lies beyond `LOCAL_SPAN`, at most `most` of the price.
 */
export interface LocalWiden { each: number; most: number }
/** Local's neighbourhood: the rows within this share of a row's price either side of it. */
export const LOCAL_SPAN = 0.005;
/** Fewer neighbours than this, and a row is measured against the median row in view instead of theirs. */
export const LOCAL_MIN_NEIGHBOURS = 5;
/**
 * A row's strength under Local against `ref`, the dollars of an ordinary row around it: twice it or less is a faint 0.04, four times 0.32,
 * eight times 0.60 and sixteen times or more 0.88. Nothing under a ninth of `med`, the median row in view.
 */
export function localStrength(usd: number, ref: number, med: number): number {
  if (!(usd > 0) || !(med > 0) || usd < med * SHADE_FLOOR) return 0;
  return 0.04 + 0.84 * clamp01(Math.log2(usd / (2 * ref)) / 3);
}

/** A row as Local reads it: its middle price and what stands of each side there. */
export interface ShadeRow { p: number; long: number; short: number }
/**
 * Each row's strength under Local (picked by Karl, 2026-12-09): each side against its own neighbours, the rows of that side within
 * `LOCAL_SPAN` of the row's price that hold at least the floor (a ninth of `med`), the row itself left out. `ref` is their median, never under
 * half of `med`, or `med` itself where fewer than `LOCAL_MIN_NEIGHBOURS` stand there. So a row lights where it stands above the levels around
 * it, whatever they hold: a $3M row among $2M rows stays faint, a $1M row among $100K rows stands out. `rows` in any order; the answer is in
 * theirs. Read the rows half a view either side of the screen too, so a row near its edge has its neighbours and a pan moves little.
 */
export function localStrengths(rows: readonly ShadeRow[], med: number, widen?: LocalWiden): { long: Float64Array; short: Float64Array } {
  const out = { long: new Float64Array(rows.length), short: new Float64Array(rows.length) };
  if (!(med > 0)) return out;
  const floor = med * SHADE_FLOOR, scratch: number[] = [];
  for (const side of ['long', 'short'] as const) {
    // The rows of this side that count as neighbours, by price.
    const held = rows.map((r, i) => i).filter(i => rows[i]![side] >= floor).sort((a, b) => rows[a]!.p - rows[b]!.p);
    const at = held.map(i => rows[i]!.p);
    let lo = 0, hi = 0;
    for (let k = 0; k < held.length; k++) {
      const i = held[k]!, p = rows[i]!.p;
      let from = p * (1 - LOCAL_SPAN), to = p * (1 + LOCAL_SPAN);
      // Widened (the heat map's coarse outer buckets): out to the `each`th neighbour either way where it stands farther, never past `most`.
      // Both ends still only grow with the row's price, so the two pointers stay valid.
      if (widen) {
        from = Math.max(p * (1 - widen.most), Math.min(from, at[Math.max(0, k - widen.each)]!));
        to = Math.min(p * (1 + widen.most), Math.max(to, at[Math.min(at.length - 1, k + widen.each)]!));
      }
      while (lo < at.length && at[lo]! < from) lo++;
      if (hi < lo) hi = lo;
      while (hi < at.length && at[hi]! <= to) hi++;
      scratch.length = 0;
      for (let j = lo; j < hi; j++) if (held[j] !== i) scratch.push(rows[held[j]!]![side]);
      const ref = scratch.length < LOCAL_MIN_NEIGHBOURS ? med : Math.max(positiveMedian(scratch), med / 2);
      out[side][i] = localStrength(rows[i]![side], ref, med);
    }
  }
  return out;
}

/**
 * The lanes' shading chosen (`LiqLevelSettings.laneShading`): Balanced (`laneHeat`, the default), Steps (`stepStrength`) or Local
 * (`localStrengths`). Find gaps (2026-12-09, a brighter Balanced) is retired: saved or linked, it reads as Steps (liq-url.ts).
 */
export type LaneShading = 'balanced' | 'steps' | 'local';
export const LANE_SHADINGS: readonly LaneShading[] = ['balanced', 'steps', 'local'];
/**
 * The strength rule of a shading by dollars alone. Local's needs each row's neighbours (`localStrengths`); by dollars alone it measures a row
 * against the median row in view, as it does where too few neighbours stand.
 */
export const shadingHeat = (shading: LaneShading): typeof laneHeat => shading === 'steps' ? stepsHeat : shading === 'local' ? medianLocalHeat : laneHeat;
function medianLocalHeat(values: readonly number[], _top: number): (usd: number) => number {
  const med = positiveMedian(values);
  return usd => localStrength(usd, med, med);
}

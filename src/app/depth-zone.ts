/**
 * The Depth band under the pointer, shaded on the map where its money lies (Karl, 2026-11-27: "if you hover over the depth chart, it highlights
 * that area on the main chart"). A Depth pane shares the band it lights (`state.depthHover`, as the order book shares its row: not saved, worked
 * out again after each of its drawings, let go of only by the pane that set it) and the map's pointer layer shades it (`HeatPane.#paintDepthZone`):
 * - the ring pointed at, from the band inside it to its own edge on its side of the price, strongest; the band whole, from the price, faintly;
 *   the same ring across the price at half, as the pane lights it (depth-look.ts `litWeights`);
 * - the order book: over the map's past, column by column on the price each pixel column's bands were centred on (`DepthBands.mid`), so the
 *   heat inside the ribbon is the money the band counts there, and the column read brighter;
 * - the liquidation levels: their history is not on the map, whose stripe right of the live edge draws the live levels (read every 5 minutes
 *   since 2026-11-24, a newer snapshot than the history's newest), so the ring is shaded across the stripe from the mark of the snapshot it
 *   draws (`stripeRing`: until 2026-12-03 the history's newest, up to 2 % away in a fast hour), its edges dashed unless the table reads that
 *   very snapshot. The moment read is a slab aligned on the x-axis with the hovered column / crosshair (`momentPlace`), centred on the
 *   snapshot's mark (the price its buckets were measured from), with a "positions as of <time>" plate placed clear of the toolbar, legend and
 *   note (`asOfLabelY`). The band is named, and its edge's price given on the axis, on the stripe's zone. Their edges are the history's bucket
 *   edges the figure was read from, not the bands asked.
 *
 * `?depthZone=off` draws none, for comparing.
 */

import { bandText } from './depth-settings.ts';

export type ZoneSide = 'up' | 'down';

export interface DepthZone {
  /** The Depth pane that shares it (its hover source): only that pane lets it go. */
  pane: string;
  source: 'book' | 'liq';
  side: ZoneSide;
  /** The ring's edges as fractions of the price: from the band inside it (0 for the first band) to its own. */
  inner: number; outer: number;
  /** The ring's ink (the palette's bid or ask colour, as the pane draws that side) and the side across the price's. */
  ink: 'bid' | 'ask'; across: 'bid' | 'ask';
  /**
   * The moment read: its x-axis time span (aligned with the hovered column / crosshair), the price its bands were measured from, and when
   * those positions stood (the levels' snapshot `asOf`, shown in the "positions as of …" plate; null for the order book).
   */
  moment: { t0: number; t1: number; centre: number; asOf: number | null };
  /** The order book: each pixel column's centre over [t0, t1] (0 or NaN: none), the first `cut` columns only (a replay's moment). */
  ribbon: { t0: number; t1: number; w: number; mid: ArrayLike<number>; cut: number } | null;
  /** The liquidation levels: the mark of the snapshot the stripe draws, the ring shaded across the stripe from it; `strong` while the moment read is that snapshot. */
  now: { centre: number; strong: boolean } | null;
}

/** A snapshot of the levels: the time its positions describe, and its mark, the price they were measured from. */
export interface LevelsSnapshot { asOf: number; mark: number }

/**
 * The ring across the stripe: centred on the mark of the snapshot the stripe draws (`live`, the live levels), else, where it draws none (off,
 * not read yet), on the history's newest (`newest`); `strong` while the table reads that very snapshot (`read`, the same time). Null without either.
 */
export function stripeRing(live: LevelsSnapshot | null, newest: LevelsSnapshot | null, read: LevelsSnapshot | null): { centre: number; strong: boolean } | null {
  const shown = live && live.mark > 0 ? live : newest && newest.mark > 0 ? newest : null;
  return shown ? { centre: shown.mark, strong: !!read && read.asOf === shown.asOf } : null;
}

/**
 * Where the moment read is drawn on the map (`xOf` maps a time to x; the plot spans `xMin`..`xMax`): the slab of its column, at least `minW`
 * wide (`momentSlab`), always aligned on the x-axis with the hovered column / crosshair (both for the order book and for liquidation levels).
 * `carry` is always null; `slab` is null where none of the column is in view.
 */
export function momentPlace(m: DepthZone['moment'], xOf: (t: number) => number, minW: number, xMin: number, xMax: number): { slab: { x0: number; x1: number } | null; carry: null } {
  return { slab: momentSlab(xOf(m.t0), xOf(m.t1), minW, xMin, xMax), carry: null };
}

/** A keep-out rectangle on the main chart plot (corner tools, legend, note). */
export interface LabelKeepOut { x0: number; y0: number; x1: number; y1: number }

/**
 * Vertical placement (`y` top) for the "positions as of …" plate (`tx..tx + w`, height `h`) on a plot `ph` px tall, keeping clear of `keep`
 * and inside `[0, ph - h]`. Tries each preferred spot in `spots` first (outside the ring's outer edges), then walks down from the top margin
 * past any overlapping keep-out box (so the plate is never clipped behind corner tools or the legend when the ring's outer edges are off-plot),
 * then tries the bottom margin, falling back to an on-plot spot or clamped inside the plot.
 */
export function asOfLabelY(spots: readonly number[], tx: number, w: number, h: number, ph: number, keep: readonly LabelKeepOut[], margin = 4): number {
  const hi = Math.max(0, ph - h), minY = Math.min(margin, hi), maxY = Math.max(0, ph - h - margin);
  const inBounds = (y: number): boolean => y >= 0 && y + h <= ph;
  const hits = (y: number): LabelKeepOut | undefined => keep.find(k => tx < k.x1 && tx + w > k.x0 && y < k.y1 && y + h > k.y0);
  const clear = (y: number): boolean => inBounds(y) && !hits(y);
  const preferred = spots.find(clear);
  if (preferred !== undefined) return preferred;
  let topY = minY;
  for (let i = 0; i <= keep.length; i++) {
    const hit = hits(topY);
    if (!hit) break;
    topY = Math.ceil(hit.y1);
  }
  if (clear(topY)) return topY;
  if (clear(maxY)) return maxY;
  const anyOnPlot = spots.find(inBounds);
  if (anyOnPlot !== undefined) return anyOnPlot;
  return Math.max(0, Math.min(hi, topY));
}

/**
 * Whether two zones draw the same: the pane works its zone out at every drawing and tells the page only when this says no. The ribbon is the
 * same while it is of the same answer (its centres' array) up to the same column.
 */
export function sameZone(a: DepthZone, b: DepthZone): boolean {
  const ra = a.ribbon, rb = b.ribbon, na = a.now, nb = b.now;
  return a.pane === b.pane && a.source === b.source && a.side === b.side && a.inner === b.inner && a.outer === b.outer && a.ink === b.ink && a.across === b.across
    && a.moment.t0 === b.moment.t0 && a.moment.t1 === b.moment.t1 && a.moment.centre === b.moment.centre && a.moment.asOf === b.moment.asOf
    && (ra === rb || (!!ra && !!rb && ra.mid === rb.mid && ra.t0 === rb.t0 && ra.t1 === rb.t1 && ra.w === rb.w && ra.cut === rb.cut))
    && (na === nb || (!!na && !!nb && na.centre === nb.centre && na.strong === nb.strong));
}

/**
 * The page's zone after a Depth pane drew (`zone`: the band it lit, or null), or undefined where it stays as it is: a pane lets go only of the zone
 * it shared (each pane draws at its own times), and the page is told only when the zone changed (`sameZone`). With one band lit on the page
 * (depth-look.ts `paneLit`), the pane that lights none never takes the map from the one that does, whichever draws first.
 */
export function zoneAfter(cur: DepthZone | null, pane: string, zone: DepthZone | null): DepthZone | null | undefined {
  if (zone === null) return cur !== null && cur.pane === pane ? null : undefined;
  return cur !== null && sameZone(cur, zone) ? undefined : zone;
}

/** Whether the page draws the zone at all (`?depthZone=off` does not). */
export function depthZoneOn(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).get('depthZone') !== 'off';
}

/** A ring's prices: from `inner` to `outer` of `centre`, above it ('up') or below it ('down'), `lo` under `hi`; null without a price. */
export function ringPrices(centre: number, side: ZoneSide, inner: number, outer: number): { lo: number; hi: number } | null {
  if (!(centre > 0) || !(outer > inner) || !(inner >= 0)) return null;
  return side === 'up' ? { lo: centre * (1 + inner), hi: centre * (1 + outer) } : { lo: centre * Math.max(0, 1 - outer), hi: centre * (1 - inner) };
}

/**
 * A band's ring as fractions of the price, from the edge of the band inside it (0 for the first) to its own: the order book's from the bands
 * asked (`radii`); the liquidation levels' from the history's bucket edges (percentages) each band reads (`idx`, `bandIndex`), since a band
 * between two edges reads the narrower one. Null where the band reads no bucket, or reads the same one as the band inside it (no ring).
 */
export function ringOf(radii: readonly number[], j: number, buckets?: { edges: readonly number[]; idx: readonly number[] }): { inner: number; outer: number } | null {
  if (!buckets) {
    const outer = radii[j] ?? NaN, inner = j > 0 ? radii[j - 1] ?? NaN : 0;
    return outer > inner && inner >= 0 ? { inner, outer } : null;
  }
  const b = buckets.idx[j] ?? -1, inside = j > 0 ? buckets.idx[j - 1] ?? -1 : -1;
  const outer = b >= 0 ? (buckets.edges[b] ?? NaN) / 100 : NaN, inner = inside >= 0 ? (buckets.edges[inside] ?? NaN) / 100 : 0;
  return outer > inner && inner >= 0 ? { inner, outer } : null;
}

/** A column of the ribbon on the map: its x edges and the price its bands were centred on. */
export interface RibbonColumn { x0: number; x1: number; centre: number }

/**
 * The ribbon's runs on the map: the consecutive pixel columns that have a centre, each with its x edges (`xOf` maps a time to the map's x); a
 * column without one ends a run. Columns wholly left of `xMin` or right of `xMax` are left out, and the edges are held inside them.
 */
export function ribbonRuns(r: NonNullable<DepthZone['ribbon']>, xOf: (t: number) => number, xMin: number, xMax: number): RibbonColumn[][] {
  const runs: RibbonColumn[][] = [], n = Math.max(0, Math.min(r.w, r.cut, r.mid.length)), span = r.t1 - r.t0;
  if (!(span > 0) || !(r.w > 0)) return runs;
  let run: RibbonColumn[] | null = null;
  for (let c = 0; c < n; c++) {
    const centre = r.mid[c]!, a = xOf(r.t0 + c / r.w * span), b = xOf(r.t0 + (c + 1) / r.w * span);
    if (!(centre > 0) || b <= xMin || a >= xMax) { run = null; continue; }
    const col = { x0: Math.max(xMin, a), x1: Math.min(xMax, b), centre };
    if (run) run.push(col); else runs.push(run = [col]);
  }
  return runs;
}

/** The slab of the moment read on the map: at least `minW` wide, centred on its column where the column is narrower; null outside [xMin, xMax]. */
export function momentSlab(x0: number, x1: number, minW: number, xMin: number, xMax: number): { x0: number; x1: number } | null {
  const mid = (x0 + x1) / 2, half = Math.max(x1 - x0, minW) / 2, a = Math.max(xMin, mid - half), b = Math.min(xMax, mid + half);
  return b > a ? { x0: a, x1: b } : null;
}

/** The edge's label beside the moment: the band as the table names it (`bandText`), signed by its side (+2.5 % above the price, −2.5 % below). */
export function edgeLabel(side: ZoneSide, outer: number): string {
  return `${side === 'up' ? '+' : '−'}${bandText(outer)} %`;
}

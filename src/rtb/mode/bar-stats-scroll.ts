// RTB: whole-row scrolling for a phone's Bar stats table in Footprint mode: stops come from the real bands (rows and 14 px kind
// headings) and the end is always reachable with the last row whole; outside the mode the raw offset and clipped bands are kept.

/** The room the table leaves above its rows, CSS px (upstream lower-panes.ts `#strip`'s `top = 3`). */
export const BAR_STATS_TOP_PX = 3;

/** One band of the table as it scrolls: a row (20 px) or a kind heading (14 px). */
export interface BarStatsScrollBand { readonly h: number; readonly row: boolean }

/** A band as placed for a scroll offset: `y` its top, `h` its height, `painted` whether it is wholly inside the canvas. */
export interface BarStatsBandLayout { readonly y: number; readonly h: number; readonly painted: boolean }

const heightOf = (h: number): number => Number.isFinite(h) && h > 0 ? h : 0;
const finiteTop = (top: number): number => Number.isFinite(top) && top >= 0 ? top : BAR_STATS_TOP_PX;

/**
 * Where the table's bands stand for a scroll offset: `y = top - scroll + prefix`. In the mode (`modeOn`) a band is painted only when it is
 * wholly inside the canvas [0, ph] (so no row is cut at rest); outside the mode every band is painted and simply clipped by the canvas,
 * exactly as the table always did.
 */
export function barStatsBandLayout(bands: readonly BarStatsScrollBand[], top: number, scroll: number, ph: number, modeOn: boolean): BarStatsBandLayout[] {
  const t = Number.isFinite(top) ? top : BAR_STATS_TOP_PX;
  const s = Number.isFinite(scroll) ? scroll : 0;
  // A body shorter than a row (or, with only headings, shorter than a heading) cannot hold any band whole: draw it clipped as outside
  // the mode, never as an empty table.
  const rowH = bands.reduce((m, b) => b.row ? Math.max(m, heightOf(b.h)) : m, 0);
  const anyH = rowH > 0 ? rowH : bands.reduce((m, b) => Math.max(m, heightOf(b.h)), 0);
  const clipOnly = modeOn && Number.isFinite(ph) && ph > 0 && anyH > 0 && ph < anyH;
  const out: BarStatsBandLayout[] = [];
  let y = t - s;
  for (const b of bands) {
    const h = heightOf(b.h);
    out.push({ y, h, painted: !modeOn || clipOnly || (y >= -0.01 && y + h <= ph + 0.01) });
    y += h;
  }
  return out;
}

/** The band under `y`: only painted bands answer; -1 for none (outside the mode every band is painted, so the former layout answers). */
export function barStatsBandIndex(layout: readonly BarStatsBandLayout[], y: number): number {
  return layout.findIndex(b => b.painted && y >= b.y && y < b.y + b.h);
}

/**
 * Rest scroll positions in CSS px: 0 (bands start under the top room), each point where a real band (a row or a kind heading) starts at the
 * canvas top (`top + prefix`), and the end, which brings the last BAND whole at the last stop — heading or row, so a folded group at the
 * end can be reached and opened again — never past `under`. Stops rise strictly.
 */
export function barStatsScrollStops(bands: readonly BarStatsScrollBand[], under: number, top = BAR_STATS_TOP_PX): number[] {
  const t = finiteTop(top);
  const u = Number.isFinite(under) && under > 0 ? under : 0;
  if (!(u > 0) || !bands.length) return [0];
  const hs = bands.map(b => heightOf(b.h));
  let prefixLast = 0;
  for (let i = 0; i < bands.length - 1; i++) prefixLast += hs[i]!;
  // The end brings the last band whole: with its top at 0 (scroll = top + its prefix) or at `under`, whichever is sooner; at `under` the
  // content's foot sits 3 px above the canvas foot, so the last band is whole whenever its top is still >= 0.
  const end = Math.min(u, t + prefixLast);
  if (!(end > 0)) return [0];
  const stops: number[] = [0];
  const push = (raw: number): void => {
    const s = Math.round(raw * 1e6) / 1e6;
    if (!(s > 0) || s > end + 1e-6) return;
    const last = stops[stops.length - 1]!;
    if (s > last + 1e-9) stops.push(s);
  };
  let acc = 0;
  for (let i = 0; i < bands.length; i++) { push(t + acc); acc += hs[i]!; }
  push(end);
  if (stops[stops.length - 1]! < end - 1e-6) stops.push(Math.round(end * 1e6) / 1e6);
  return stops;
}

/** Whether statistic rows are still hidden below this scroll (the mode's more-rows fade/chevron): off exactly at the last stop. */
export function barStatsScrollMore(scroll: number, bands: readonly BarStatsScrollBand[], under: number, top = BAR_STATS_TOP_PX): boolean {
  const u = Number.isFinite(under) && under > 0 ? under : 0;
  if (!(u > 0)) return false;
  const stops = barStatsScrollStops(bands, u, top), last = stops[stops.length - 1] ?? 0;
  return last > 0.01 && scroll < last - 0.01;
}

/** The nearest whole-row rest position to `scroll` from the real bands (never past the last stop), so a rest shows whole rows. */
export function snapBarStatsScroll(scroll: number, bands: readonly BarStatsScrollBand[], under: number, top = BAR_STATS_TOP_PX): number {
  const u = Number.isFinite(under) && under > 0 ? under : 0;
  const s = Math.max(0, Math.min(u, Number.isFinite(scroll) ? scroll : 0));
  const stops = barStatsScrollStops(bands, u, top);
  let best = 0;
  for (const stop of stops) if (Math.abs(stop - s) < Math.abs(best - s)) best = stop;
  return best;
}

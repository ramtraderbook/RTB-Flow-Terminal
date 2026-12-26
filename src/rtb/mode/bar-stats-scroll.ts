// RTB: whole-row scrolling for a phone's Bar stats table (phone details follow-up): rows shown at rest are whole and a scroll rests on whole rows.

/** The room the table leaves above its rows, CSS px (upstream lower-panes.ts `#strip`'s `top = 3`). */
export const BAR_STATS_TOP_PX = 3;

/**
 * Rest scroll positions in CSS px: 0 (rows start under the top room) and each point where a row's top meets the canvas top
 * (3 + k × pitch), up to `under`. At every one of them the rows in view are whole: rows 0.. start at 3 or a row starts at 0.
 */
export function barStatsScrollStops(pitch: number, under: number): number[] {
  const p = Number.isFinite(pitch) && pitch > 0 ? pitch : 0;
  const u = Number.isFinite(under) && under > 0 ? under : 0;
  if (!(p > 0) || !(u > 0)) return [0];
  const stops = [0];
  for (let s = BAR_STATS_TOP_PX + p; s <= u + 1e-6; s += p) stops.push(s);
  return stops;
}

/** The nearest whole-row rest position to `scroll` (0 or 3 + k × pitch, never past `under`), so a scroll that ends shows whole rows. */
export function snapBarStatsScroll(scroll: number, pitch: number, under: number): number {
  const u = Number.isFinite(under) && under > 0 ? under : 0;
  const s = Math.max(0, Math.min(u, Number.isFinite(scroll) ? scroll : 0));
  const stops = barStatsScrollStops(pitch, u);
  let best = 0;
  for (const stop of stops) if (Math.abs(stop - s) < Math.abs(best - s)) best = stop;
  return best;
}

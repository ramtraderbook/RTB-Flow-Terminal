// RTB: a Bar stats row's name plate must never cover a figure of the first candle (phone details S4).
// The plate is drawn at x = 2 CSS px, 4 px left of its text, `label` px wide plus 10 px (4 px inside and 6 px after the text).

/** Left edge of a row's name plate, CSS px. */
export const BAR_NAME_LEFT = 2;
/** Width the name plate adds to its label's text: 4 px left inside and 6 px right. */
export const BAR_NAME_SIDE = 10;

/** Right edge of a row's name plate for a measured label width (CSS px). */
export function barNameRight(labelWidth: number): number {
  const wide = Number.isFinite(labelWidth) && labelWidth > 0 ? labelWidth : 0;
  return BAR_NAME_LEFT + wide + BAR_NAME_SIDE;
}

/** Left edge of a figure `width` px wide centred in a cell at `x`..`x + w` (CSS px). */
export function barFigureLeft(x: number, w: number, width: number): number {
  return x + (w - Math.max(0, Number.isFinite(width) ? width : 0)) / 2;
}

/**
 * Whether a figure whose box starts at `left` stays clear of the row's name plate, with `gap` px between them (CSS px).
 * A figure that would meet the plate is left out whole rather than printed half under it.
 */
export function barFigureClear(labelWidth: number, left: number, gap = 2): boolean {
  if (!Number.isFinite(left)) return false;
  const pad = Number.isFinite(gap) && gap > 0 ? gap : 0;
  return left >= barNameRight(labelWidth) + pad;
}

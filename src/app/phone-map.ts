/**
 * What a phone's map draws at its own size (Karl, 2026-12-23: the small screen shows a part of the page at any moment, so that part has to be
 * worth the most). A phone's plot is about 300 px wide. Framed on the computer's 110 candles, each had 2.7 px and lay as a thin outline over
 * the heat, and the trades' circles, as wide as a computer's, covered the newest of them after a quarter of a minute: the price, the first thing
 * asked of the page, was the one thing that could not be read. Pure, `tests/app-phone-map.test.mts`; `phone` is the arrangement (device.ts), so
 * a computer's map, however narrow, is as it was, and a tablet held upright has the room for a computer's figures again.
 */

/** How many candles a computer's map is framed on. */
export const FIT_CANDLES = 110;
/** The room a phone gives each candle it is framed on (px): a body to be read and a gap to the next. */
const PHONE_CANDLE_PX = 5.5;
/** The fewest candles a phone is framed on: two days of hourly ones. */
const PHONE_LEAST = 48;
/** The plot (px) on which a phone's marks are as large as a computer's. */
const FULL_MARKS_PX = 620;
/** The narrowest candle body, in px, with anything to see inside it: narrower, an outline alone is lost over the heat. */
const HOLLOW_LEAST = 5;
/** The narrowest candles, in px, that the seconds' dashed line may run through. */
const TRACE_LEAST = 10;

/** How many candles a map with a plot this wide (0: not laid out yet) is framed on. */
export function fitCandles(plotW: number, phone: boolean): number {
  return phone && plotW > 0 ? Math.max(PHONE_LEAST, Math.min(FIT_CANDLES, Math.round(plotW / PHONE_CANDLE_PX))) : FIT_CANDLES;
}
/** How large the trades' circles are on a plot this wide, against a computer's. */
export const circleScale = (plotW: number, phone: boolean): number => phone ? Math.max(0.5, Math.min(1, plotW / FULL_MARKS_PX)) : 1;
/** How many circles a plot this wide holds at most: the largest orders in view. */
export function circleLimit(plotW: number, phone: boolean): number {
  const small = circleScale(plotW, phone) < 1;
  return Math.max(small ? 16 : 40, Math.min(400, Math.round(plotW / (small ? 16 : 9))));
}
/** Whether a candle with a body this wide (px) can be its outline alone, with the orders inside it in sight. */
export const hollowFits = (bodyPx: number, phone: boolean): boolean => !phone || bodyPx >= HOLLOW_LEAST;
/** Whether the seconds' dashed line is drawn through candles this wide (px): through a phone's narrow ones it only hides them. */
export const traceFits = (slotPx: number, phone: boolean): boolean => !phone || slotPx >= TRACE_LEAST;

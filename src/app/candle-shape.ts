import { CANDLE_LINE_PX } from './price-line.ts';

/**
 * The shape of a candle in whole DEVICE pixels, at any zoom and on any screen (Karl, 2026-12-16: "this level of zooming out causes the candle
 * wicks and the candles to misalign"). Until then a body was drawn where its price and time fell, a fraction of a pixel anywhere, and the wick
 * beside it rounded on its own: up to a pixel right of the body's middle, another distance for every candle, both edges blurred.
 *
 * One shape holds for every candle of a frame, worked out from the slot's width alone, so neither a drag nor the live edge changes a width:
 * - The wick is a whole number of pixels, `round(ratio)` at the most, and a third of a narrow body, rounded up: rounded down it was a third of
 *   a CSS pixel on a phone, lost over the heat.
 * - The body is one whose width has the wick's parity, so the wick stands exactly in its middle: 1 3 5 7 ... with a wick of 1; 4 6 8 ... with
 *   a wick of 2. Zooming therefore changes a body by two pixels, or by one where the wick grows with it, never more.
 * - A pixel at least is left between neighbours wherever a slot has two.
 * Only a candle's left edge is rounded (`candleLeft`); its wick, border, halo and ring are placed from that edge, never rounded on their own.
 *
 * Everything that draws a candle, or at one, reads it: the map's candles of every chart type, the longer ones zoomed out, the volume bars under
 * them, the Highlights' ring, the high and low tags, the anchor's preview. Pure; tests/candle-shape.test.mts.
 */
export interface CandleShape {
  /** Device pixels to a CSS pixel. */
  readonly ratio: number;
  /** The slot's width in device pixels, not rounded: candles stand a slot apart. */
  readonly slot: number;
  /** Whole device pixels: the body, the wick (an OHLC bar's stem and ticks), the border inside a filled body, the line of an outlined one, the halo around it all. */
  readonly body: number; readonly wick: number; readonly border: number; readonly line: number; readonly halo: number;
}

/** The width in px of a candle's body in a slot of `slotPx`: most of the slot, never more than 40 px. Every candle has it, the one still forming too. */
export const candleBody = (slotPx: number): number => Math.max(1, Math.min(slotPx * 0.72, 40));
/** The widest an OHLC bar is, both ticks and the stem, in CSS pixels: wider slots leave it room rather than longer ticks. */
export const BAR_MOST_PX = 17;

/** The narrowest slot, in device pixels, with room for a body (3), its wick (1) and a gap (1). */
export const CANDLE_SLOT_DEVICE = 4;
/**
 * The narrowest a candle is drawn before longer ones take its place (`HeatPane.drawnTf`), in CSS pixels on a screen of `ratio`: a slot with room
 * for a body, a wick and a gap, and never under CANDLE_LINE_PX. The volume bars and the panes' bars under the map take the same, so a bar
 * stands under a candle.
 */
export const candleMinPx = (ratio: number): number => Math.max(CANDLE_LINE_PX, CANDLE_SLOT_DEVICE / (ratio > 0 ? ratio : 1));

/**
 * The narrowest slot the longest candles there are, with none longer to take their place, are still drawn in, in CSS pixels: a stick and a gap
 * on a screen of `ratio`, and never under CANDLE_LINE_PX. Narrower, the price is the line through the closes.
 */
export const stickMinPx = (ratio: number): number => Math.max(CANDLE_LINE_PX, 2 / (ratio > 0 ? ratio : 1));

/** The widest wick on a screen of `ratio`. */
export const wickMost = (ratio: number): number => Math.max(1, Math.round(ratio));
/** The wick of a body `body` pixels wide: a third of it, rounded up. */
export const wickOf = (body: number, most: number): number => Math.min(most, Math.max(1, Math.ceil(body / 3)));
/** Whether a body of this width has its wick exactly in its middle: the two have the same parity. */
const centred = (body: number, most: number): boolean => (body - wickOf(body, most)) % 2 === 0;

/** Under any whole number a sum or a product can miss by floating error, so a slot of exactly six pixels is six in every frame. */
const HAIR = 1e-6;
/** Where a left edge's rounding turns, a hair off the half pixel: whole slots put every candle of a frame on the same fraction, often exactly a half. */
const TURN = 0.5 + 1 / 4099;

/**
 * The shape of the candles in slots `slotPx` wide, in CSS pixels, on a screen of `ratio`. `bodyPx`: how wide the body would be (`candleBody`;
 * beside the footprint's rows, narrower): the nearest width a wick stands in the middle of (the narrower of two), with a gap left beside it.
 */
export function candleShape(slotPx: number, ratio: number, bodyPx = candleBody(slotPx)): CandleShape {
  const slot = Math.max(1, slotPx * ratio), most = wickMost(ratio), room = Math.max(1, Math.floor(slot + HAIR) - 1), want = bodyPx * ratio;
  let body = Math.max(1, Math.min(room, Math.floor(want + HAIR)));
  while (body > 1 && !centred(body, most)) body--;
  // The next width that may be used, one or two pixels wider, where it is nearer what is wanted and still leaves the gap.
  let next = body + 1;
  while (!centred(next, most)) next++;
  if (next <= room && next - want < want - body - HAIR) body = next;
  const broad = Math.max(1, Math.floor(1.5 * ratio));
  return { ratio, slot, body, wick: wickOf(body, most), border: Math.min(most, Math.floor(body / 5)), line: broad, halo: broad };
}

/**
 * How strong the theme's edge is drawn as a filled candle's border, by its slot's width in CSS pixels: it comes in as a body gets room for it, from
 * none at EDGE_FROM_PX to whole at EDGE_WHOLE_PX. Switched on at one width it turned a narrow candle almost white in one step of the zoom.
 */
export const edgeStrength = (slotPx: number): number => Math.max(0, Math.min(1, (slotPx - EDGE_FROM_PX) / (EDGE_WHOLE_PX - EDGE_FROM_PX)));
const EDGE_FROM_PX = 5, EDGE_WHOLE_PX = 14;

/** The left edge, in device pixels, of a candle whose middle falls at `centre` (device pixels, not rounded). */
export const candleLeft = (centre: number, shape: CandleShape): number => Math.floor(centre - shape.body / 2 + TURN);

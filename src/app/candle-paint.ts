import type { CandleInk } from './candle-colours.ts';
import { candleLeft, type CandleShape } from './candle-shape.ts';

/**
 * The map's candles drawn (heat-pane `#paintCandles`): the chart's own and the longer ones zoomed out through the same few drawing calls, so the
 * two never look different. Every edge is a whole device pixel (candle-shape.ts). The frame's candles are collected first and drawn together, a
 * path a colour: the halos as one shape under them all, so a candle's never darkens its neighbour's body, then the wicks, the bodies and the
 * borders. No two candles of a frame touch, so nothing depends on their order.
 */
export type CandleKind =
  /** A filled body with its border and its wick. */
  | 'filled'
  /** A body's outline on a halo (the chart type). */
  | 'outline'
  /** A bare outline, so the live trades or the positions inside the body show. */
  | 'bare'
  /** A stem from the low to the high, the open a tick to its left and the close one to its right. */
  | 'bars';

/**
 * What a candle is drawn in: its colours, the wick's beside the footprint's rows (`tint`), how strong its border is (`rim`, 0 to 1) and whether
 * its body may be see-through (`sheer`: a script's colour), so its wick must not run on under it.
 */
export interface BatchInk extends CandleInk { tint: string; rim: number; sheer: boolean }

/** A frame's look beside the shape. */
export interface CandleLook {
  halo: string;
  /** How strong the halo, the wick and the border of a filled candle are: they fade beside the footprint's rows. */
  edge: number;
  /** How strong the wick is drawn over in its ink's `tint`: 0 but beside the footprint's rows. */
  tint: number;
}

interface Group { ink: BatchInk; wicks: Path2D; bodies: Path2D; borders: Path2D }
interface Ring { color: string; x: number; y: number; w: number; h: number }

export class CandleBatch {
  readonly #kind: CandleKind;
  readonly #shape: CandleShape;
  readonly #origin: number;
  readonly #height: number;
  readonly #halos = new Path2D();
  readonly #groups = new Map<BatchInk, Group>();
  readonly #rings: Ring[] = [];

  /** `origin`: where the plot starts on its canvas, in CSS pixels; `height`: the plot's, past which an edge is cut off. */
  constructor(kind: CandleKind, shape: CandleShape, origin: number, height: number) { this.#kind = kind; this.#shape = shape; this.#origin = origin; this.#height = height; }

  /** A price's y as a whole device pixel: the same price is the same pixel in every candle. Far off the plot, just off it. */
  #y(y: number): number { return Math.round(Math.max(-40, Math.min(this.#height + 40, y)) * this.#shape.ratio); }

  /** One candle: the middle of its body and its prices in the plot's CSS pixels. `ring`: the colour of the ring around it, '' for none. */
  add(x: number, yHigh: number, yLow: number, yOpen: number, yClose: number, ink: BatchInk, ring = ''): void {
    const { body, wick, border, line, halo, ratio } = this.#shape, left = candleLeft((this.#origin + x) * ratio, this.#shape), stem = left + (body - wick) / 2;
    const open = this.#y(yOpen), close = this.#y(yClose), high = Math.min(this.#y(yHigh), open, close), low = Math.max(this.#y(yLow), open, close);
    // A body is at least as tall as a wick is wide, so an unchanged price is a line: about the price, inside the wick where that is long enough.
    let top = Math.min(open, close), bottom = Math.max(open, close); const shade = this.#halos;
    if (bottom - top < wick) { top = Math.max(high, Math.min(Math.max(high, low - wick), top - Math.floor((wick - bottom + top) / 2))); bottom = top + wick; }
    let g = this.#groups.get(ink);
    if (!g) this.#groups.set(ink, g = { ink, wicks: new Path2D(), bodies: new Path2D(), borders: new Path2D() });
    if (this.#kind === 'filled' && body <= wick && ink.wick === ink.body) {
      // A stick, no wider than its wick and of its colour: one mark from end to end.
      top = Math.min(top, high); bottom = Math.max(bottom, low);
      g.bodies.rect(left, top, body, bottom - top); shade.rect(left - halo, top - halo, body + 2 * halo, bottom - top + 2 * halo);
    } else if (this.#kind === 'bars') {
      // The ticks are as thick as the stem and stay on it: at the very high or low they do not stick out past it.
      const foot = Math.max(low, high + wick), side = (body - wick) / 2, at = (y: number): number => Math.max(high, Math.min(foot - wick, y - Math.floor(wick / 2)));
      g.bodies.rect(stem, high, wick, foot - high); shade.rect(stem - halo, high, wick + 2 * halo, foot - high);
      if (side > 0) {
        g.bodies.rect(left, at(open), side, wick); g.bodies.rect(stem + wick, at(close), side, wick);
        shade.rect(left - halo, at(open) - halo, side + halo, wick + 2 * halo); shade.rect(stem + wick, at(close) - halo, side + halo, wick + 2 * halo);
      }
    } else if (this.#kind === 'filled' && !ink.sheer) {
      // The wick in one piece, the body over it: half the marks of the one below, which tells where a thousand candles are drawn.
      if (low > high) { g.wicks.rect(stem, high, wick, low - high); shade.rect(stem - halo, high, wick + 2 * halo, low - high); }
      g.bodies.rect(left, top, body, bottom - top); shade.rect(left - halo, top - halo, body + 2 * halo, bottom - top + 2 * halo);
      if (border > 0 && ink.rim > 0) frame(g.borders, left, top, body, bottom - top, border);
    } else {
      // The wick stops at a body that can be seen through.
      const halos = this.#kind !== 'bare', filled = this.#kind === 'filled';
      if (top > high) { g.wicks.rect(stem, high, wick, top - high); if (halos) shade.rect(stem - halo, high, wick + 2 * halo, top - high); }
      if (low > bottom) { g.wicks.rect(stem, bottom, wick, low - bottom); if (halos) shade.rect(stem - halo, bottom, wick + 2 * halo, low - bottom); }
      if (halos) shade.rect(left - halo, top - halo, body + 2 * halo, bottom - top + 2 * halo);
      if (filled) {
        g.bodies.rect(left, top, body, bottom - top);
        if (border > 0 && ink.rim > 0) frame(g.borders, left, top, body, bottom - top, border);
      } else frame(g.borders, left, top, body, bottom - top, line, 2); // a narrow one is solid: with a pixel open inside it was lost over the heat
      if (this.#kind === 'outline') {
        // The middle left clear: a rectangle wound the other way takes it out of the halo.
        const in2 = 2 * (line + halo), w = body - in2, h = bottom - top - in2;
        if (w > 0 && h > 0) shade.rect(left + body - line - halo, top + line + halo, -w, h);
      }
    }
    if (ring) this.#rings.push({ color: ring, x: left, y: top, w: body, h: bottom - top });
  }

  paint(ctx: CanvasRenderingContext2D, look: CandleLook): void {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fill = (path: Path2D, color: string, alpha: number, rule: CanvasFillRule = 'nonzero'): void => { if (alpha > 0.005) { ctx.globalAlpha = Math.min(1, alpha); ctx.fillStyle = color; ctx.fill(path, rule); } };
    if (this.#kind !== 'bare') fill(this.#halos, look.halo, look.edge);
    // A glowing ring in the candle's own colour, a pixel clear of its body, under every candle so that it covers none (a canvas's blur is in
    // device pixels whatever the transform).
    const r = this.#shape.ratio, line = Math.max(1, Math.round(2.4 * r)), away = Math.max(1, Math.round(r)) + line / 2;
    ctx.globalAlpha = 1; ctx.lineWidth = line;
    for (const q of this.#rings) { ctx.shadowColor = ctx.strokeStyle = q.color; ctx.shadowBlur = 12; ctx.strokeRect(q.x - away, q.y - away, q.w + 2 * away, q.h + 2 * away); }
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
    const plain = this.#kind === 'bare' ? 0.9 : 1;
    for (const { ink, wicks, bodies, borders } of this.#groups.values()) {
      if (this.#kind === 'bars') { fill(bodies, ink.body, 1); continue; }
      if (this.#kind !== 'filled') { fill(wicks, ink.wick, plain); fill(borders, ink.border, plain, 'evenodd'); continue; }
      fill(wicks, ink.wick, look.edge);
      fill(wicks, ink.tint, look.tint);
      fill(bodies, ink.body, 1);
      fill(borders, ink.border, look.edge * ink.rim, 'evenodd');
    }
    ctx.restore();
  }
}

/** A frame `t` thick inside a rectangle, for an even-odd fill; the whole of it where fewer than `open` pixels would be left inside. */
function frame(path: Path2D, x: number, y: number, w: number, h: number, t: number, open = 1): void {
  path.rect(x, y, w, h);
  if (w >= 2 * t + open && h >= 2 * t + open) path.rect(x + t, y + t, w - 2 * t, h - 2 * t);
}

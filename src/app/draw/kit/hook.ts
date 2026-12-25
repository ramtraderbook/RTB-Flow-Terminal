import type { Days } from '../../macro/candles.ts';
import type { CostMap } from '../../macro/data.ts';
import type { Turn } from '../../macro/turns.ts';
import type { Palette } from '../../theme.ts';
import type { Handle, Projection, Pt, Segment } from '../geometry.ts';
import type { Anchor, Drawing } from '../model.ts';

/**
 * Where the toolbox (the other files of this folder, some eighty tools) meets the rest of the drawing code. The page loads this file alone; the
 * tools come the first time one is used or a drawing made with one is on the chart, and put themselves in `book`. Until then such a drawing is
 * kept and not drawn.
 */

/** What a chart gives the tools to work with besides a drawing's points. `days` is null where the page holds no long history of the coin. */
export interface KitEnv { readonly coin: string; readonly days: Days | null; readonly turns: readonly Turn[]; readonly now: number; /** Where the coins there are last moved, by week (Bitcoin only). */ readonly cost?: CostMap | null }

export interface KitBook {
  known(tool: string): boolean;
  /** What a drawing's tool is called. */
  name(d: Drawing): string;
  /** The points a tool needs before it can be finished, and the most it takes (more than `least`: a double click or Enter ends it). */
  least(tool: string): number; most(tool: string): number;
  /** Whether it is drawn by a drag, as a pen is. */
  pen(tool: string): boolean;
  /** What a new drawing of the tool is given besides its points, and whether its lines are straight on a ruler the chart chooses. */
  fresh(tool: string): Partial<Drawing>; ruled(tool: string): boolean;
  /** The points as the tool keeps them, once it is placed or changed (a square stays square, a pen's stroke is thinned). */
  settle(d: Drawing, pr: Projection): Drawing;
  /** What the next click does, in words, with `n` points placed. */
  step(tool: string, n: number, touch: boolean): string;
  strokes(d: Drawing, pr: Projection): Segment[];
  inside(d: Drawing, q: Pt, pr: Projection): boolean;
  handles(d: Drawing, pr: Projection): Handle[];
  paint(ctx: CanvasRenderingContext2D, d: Drawing, pr: Projection, p: Palette, alpha: number, draft: boolean): void;
}

/** A chart without a long history: the tools draw what they can from the points alone. */
export const NO_ENV: KitEnv = { coin: '', days: null, turns: [], now: 0 };
/** `env` is the chart's the drawing code is working for at the moment (draw/controller.ts sets it before it paints or looks for a hit). */
export const kit: { book: KitBook | null; env: KitEnv } = { book: null, env: NO_ENV };

let loading: Promise<boolean> | null = null;
/** Fetch the tools, once; false where they could not be. */
export function loadKit(): Promise<boolean> {
  return loading ??= import('./book.ts').then(m => { kit.book = m.book; return true; }, () => { loading = null; return false; });
}

/** The most points one drawing keeps: a pen's stroke, thinned, is well under it. */
export { MAX_KIT_POINTS } from '../model.ts';
export type { Anchor };

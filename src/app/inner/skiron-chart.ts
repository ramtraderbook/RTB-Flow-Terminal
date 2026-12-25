import { CONTROL_BY_ID } from '../bar/catalog.ts';
import type { InfoLine } from '../infobox.ts';
import type { LabelBoard } from '../labels.ts';
import type { Layer } from '../store.ts';
import type { Bounds } from '../view.ts';

/** Its name, the same in every language, as the bar's catalogue has it. */
export const SKIRON = CONTROL_BY_ID.get('skiron')!.label();
/** A reading of Skiron's under the pointer: its card, and the bar or the step it is of, framed on the pointer's layer. */
export interface SkironRead { readonly lines: InfoLine[]; light(ctx: CanvasRenderingContext2D): void }
/** The key of the hourly maps for the Heatmap deck: both sides' shades against each other, the share the darkest stands for ('' until a map is drawn), and what that says in words. */
export interface SkironKey { readonly ramp: string; readonly most: string; readonly tip: string }
/**
 * What the live chart asks of Skiron (panes/heat-pane.ts `skiron`), set by skiron.ts and null for everyone whose membership does not open it: nothing
 * of it runs, or is fetched, on their page.
 */
export interface SkironOnChart {
  /** The width of the block of the next hour and the gap before it, px; null while it is not shown. `phone`: the narrow one. */
  block(layer: Layer, phone: boolean): { readonly w: number; readonly gap: number } | null;
  /**
   * Draws the block between `x0` and `x1` (which can lie past the plot's edge, `pw`, as it goes out of view with "now"). `under`: what stands over its
   * top there, down to that px, or null where its head can stand on the tools' row.
   */
  paintBlock(ctx: CanvasRenderingContext2D, o: { x0: number; x1: number; pw: number; ph: number; under: number | null; view: Bounds; board: LabelBoard }): void;
  /** Draws the hourly maps of the past under everything else on the map (the Skiron layer). */
  paintPast(ctx: CanvasRenderingContext2D, o: { view: Bounds; pw: number; ph: number; dpr: number }): void;
  /** What the block says at a price, whose height there is `y`; null where it shows no map. */
  ahead(price: number, y: number): SkironRead | null;
  /** What the map of a past hour says at a price; null where none is read. */
  past(at: number, price: number, o: { view: Bounds; pw: number; ph: number }): SkironRead | null;
  /** The key of what `paintPast` drew last, in a theme's colours. */
  key(theme: string): SkironKey;
}

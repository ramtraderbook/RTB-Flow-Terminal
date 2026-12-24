// RTB: the footprint's row step, published by the map for the signal alerts, so an alert judges the very rows the marks do
// (with the footprint hidden: the rows it would draw at this zoom).
import type { AppState } from '../store.ts';
import type { Bounds } from '../view.ts';
import { footprintFineAt } from './grouping.ts';
import { footprintRowStep, type RowStepContext } from './grouping-status.ts';

let provider: ((state: AppState) => number) | null = null;
export function publishSignalRowStep(read: (state: AppState) => number): void { provider = read; }
/** The row step of the chart's footprint, or 0 while it is not known (nothing is judged then). */
export const signalRowStep = (state: AppState): number => provider?.(state) ?? 0;

export interface ChartRowStepInput {
  state: AppState;
  /** The step of the rows loaded for the drawn footprint of this market set and timeframe, 0 where there are none. */
  drawnStep: number;
  /** The recorded fine step, 0 while unknown (then the one a market first seen at this price is given). */
  fine: number;
  rowPx: (price: number) => number;
  level: (fineRowPx: number) => number;
  view: Bounds;
  tfMs: number;
  candles?: RowStepContext['candles'];
  plotW: number;
  plotH: number;
  coin: string;
}

/** Hysteresis of its own: asking while hidden must not move the map's. */
const owner = {};
export function chartRowStep(o: ChartRowStepInput): number {
  if (o.state.show.footprint && o.drawnStep > 0) return o.drawnStep;
  const fine = o.fine > 0 ? o.fine : footprintFineAt(o.state.mark.price);
  if (!(fine > 0) || !(o.plotH > 0) || !(o.view.p1 > o.view.p0)) return 0;
  const rowPx = o.rowPx(fine);
  return footprintRowStep(owner, fine * 2 ** o.level(rowPx), { fine, rowPxAtFine: rowPx, setting: o.state.footprint.grouping, view: o.view, tfMs: o.tfMs, candles: o.candles, plotW: o.plotW, state: o.state, coin: o.coin, visible: false, canSay: false });
}

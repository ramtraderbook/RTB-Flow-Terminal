// RTB: the footprint's row step, published by the map for the signal alerts, so an alert judges the very rows the marks do
// (with the footprint hidden: the rows it would draw at this zoom).
import type { AppState } from '../store.ts';
import type { Bounds } from '../view.ts';
import { footprintFineAt } from './grouping.ts';
import { footprintRowStep, type RowStepContext } from './grouping-status.ts';
import { TIMEFRAMES } from '../hub.ts';
import { currentCoin } from '../coin.ts';
import { FootprintLod } from '../panes/footprint.ts';

let provider: ((state: AppState) => number) | null = null;

/** RTB: what the map's pane gives the row step (its public parts only), so the pane keeps one marked call into our module. */
export interface RowStepPane {
  readonly view: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number; yOf(price: number, height: number): number };
  readonly plotW: number;
  readonly plotH: number;
  readonly footprintData: { holds(markets: readonly string[], tf: string): boolean; readonly step: number; readonly fine: number };
  footprintMarkets(state: AppState): string[];
  candlesDrawn(state: AppState): RowStepContext['candles'];
}
/** RTB: publish the pane's row step for the alerts: the rows drawn, or (with the footprint hidden) the rows it would draw at this zoom. */
export function publishSignalRowStep(pane: RowStepPane): void {
  provider = state => {
    const ph = pane.plotH, tf = state.timeframe;
    const drawnStep = pane.footprintData.holds(pane.footprintMarkets(state), tf) ? pane.footprintData.step : 0;
    return chartRowStep({
      state, drawnStep, fine: pane.footprintData.fine,
      rowPx: fine => Math.abs(pane.view.yOf(0, ph) - pane.view.yOf(fine, ph)),
      level: px => new FootprintLod().level(px), view: pane.view, tfMs: TIMEFRAMES[tf] ?? 3_600_000,
      candles: pane.candlesDrawn(state), plotW: pane.plotW, plotH: ph, coin: currentCoin().coin,
    });
  };
}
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

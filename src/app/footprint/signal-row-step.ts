// RTB: the footprint's row step, published by the map for the signal alerts, so an alert judges the very rows the marks do
// (with the footprint hidden: the rows it would draw at this zoom).
import type { AppState } from '../store.ts';
import type { Bounds } from '../view.ts';
import { footprintFineAt } from './grouping.ts';
import { footprintRowStep, type RowStepContext } from './grouping-status.ts';
import { TIMEFRAMES } from '../hub.ts';
import { currentCoin } from '../coin.ts';
import { FootprintLod } from '../panes/footprint.ts';
import { fitPrices } from '../panes/heat-zoom.ts';
import { layoutMode, type LayoutMode } from '../device.ts';
import { axisOf, fillsArea, type DockTab } from '../dock.ts';
import { fitCandles } from '../phone-map.ts';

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
  /** Report the grouping status for the panel/notice (false for a fallback step the alerts work out on their own). */
  report?: boolean;
}

/** Hysteresis of its own: asking while hidden must not move the map's. */
const owner = {};
const fallbackOwner = {};
function chartRowStepWith(ownerKey: object, o: ChartRowStepInput): number {
  if (o.state.show.footprint && o.drawnStep > 0) return o.drawnStep;
  const fine = o.fine > 0 ? o.fine : footprintFineAt(o.state.mark.price);
  if (!(fine > 0) || !(o.plotH > 0) || !(o.view.p1 > o.view.p0)) return 0;
  const rowPx = o.rowPx(fine);
  return footprintRowStep(ownerKey, fine * 2 ** o.level(rowPx), { fine, rowPxAtFine: rowPx, setting: o.state.footprint.grouping, view: o.view, tfMs: o.tfMs, candles: o.candles, plotW: o.plotW, state: o.state, coin: o.coin, visible: false, canSay: false, report: o.report });
}
export function chartRowStep(o: ChartRowStepInput): number { return chartRowStepWith(owner, o); }

/** What the screen gives the fallback row step: the plot's likely height by the page's own arrangement, or what is measured. */
export interface SignalScreen {
  width: number;
  height: number;
  layout: LayoutMode;
  /** Toolbar height in CSS px. */
  topBar: number;
  /** Status bar (desktop) or tab bar (phone portrait) height in CSS px. */
  bottomBar: number;
}
/** The time axis along the map's bottom (`TIME_H` in heat-pane.ts): 22 CSS px, kept here without importing the pane. */
export const SIGNAL_TIME_AXIS_H = 22;
function cssHeight(selector: string): number {
  if (typeof document === 'undefined') return 0;
  const el = document.querySelector(selector);
  const h = el && typeof (el as HTMLElement).getBoundingClientRect === 'function' ? (el as HTMLElement).getBoundingClientRect().height : 0;
  return Number.isFinite(h) && h > 0 ? h : 0;
}
/** The phone compact bar's second row (the timeframes) at <= 680 px: mobile.css `.tb-time`'s border-box min-height. */
export const SIGNAL_PHONE_TIME_ROW_H = 44;
/** The phone compact bar's first row at <= 680 px: mobile.css `.tb-main`'s border-box min-height (46 px). */
export const SIGNAL_PHONE_MAIN_ROW_H = 46;
/** The covering tab this phone page opens on, from the page's own `<main data-tab>`; empty when no page or dock is there. */
function currentTab(): string {
  if (typeof document === 'undefined') return '';
  const main = document.querySelector('main');
  if (!main) return '';
  const dataset = (main as HTMLElement).dataset;
  if (dataset?.tab) return dataset.tab;
  return typeof (main as Element).getAttribute === 'function' ? (main as Element).getAttribute('data-tab') ?? '' : '';
}
/** The hidden timeframe row's height: its computed stylesheet height where the browser gives one, else mobile.css's 44 px. */
function stylesheetTimeRowHeight(): number {
  if (typeof document !== 'undefined' && typeof getComputedStyle === 'function') {
    const el = document.querySelector('.tb-time');
    if (el) {
      const cs = getComputedStyle(el);
      for (const value of [cs.minHeight, cs.height]) {
        const px = parseFloat(value);
        if (Number.isFinite(px) && px > 0 && px < 400) return px;
      }
    }
  }
  return SIGNAL_PHONE_TIME_ROW_H;
}
/** The screen as the page arranges it: measured bars where the page is laid out, else the page's own minimum heights. */
export function readSignalScreen(): SignalScreen {
  const width = typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : 1280;
  const height = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 720;
  const layout = layoutMode();
  const measuredBar = cssHeight('.toolbar');
  const timeRow = cssHeight('.tb-time');
  const tab = currentTab();
  // On an upright phone at <= 680 px the compact bar has two rows; a tab that covers the map hides the timeframe row in the
  // stylesheet, but the map it stands for (Map tab) has that row: count it so the fallback measures the map's plot, not the bar's.
  const covered = layout === 'phone' && width <= 680 && tab !== '' && fillsArea(tab as DockTab, axisOf(layout)) && !(timeRow > 0);
  const topBar = layout === 'desktop'
    ? measuredBar || 72
    : layout === 'phone' && width <= 680
      ? (measuredBar > 0 ? measuredBar + (covered ? stylesheetTimeRowHeight() : 0) : SIGNAL_PHONE_MAIN_ROW_H + SIGNAL_PHONE_TIME_ROW_H)
      : measuredBar || 46;
  const bottomBar = layout === 'desktop' ? cssHeight('.statusbar') || 24 : layout === 'phone' ? cssHeight('.dock') || 52 : 0;
  return { width, height, layout, topBar, bottomBar };
}
/** The map's likely plot height: the window less the page's bars and the time axis. */
export function likelyPlotHeight(screen: SignalScreen): number {
  return Math.max(1, screen.height - screen.topBar - screen.bottomBar - SIGNAL_TIME_AXIS_H);
}
/** The latest contiguous run of chart candles, at most 110 and with gaps over three candles left out (as the map's `fit` takes it). */
function recentCandles(candles: AppState['candles'], tfMs: number, most = 110): AppState['candles'] {
  let from = candles.length;
  while (from > 0 && candles.length - from < most && (from === candles.length || candles[from]![0] - candles[from - 1]![0] <= tfMs * 3)) from--;
  return candles.slice(Math.max(0, from));
}
/**
 * RTB: the row step the map (or the Footprint mode, whose number size the mode writes into the state) would draw when no map step has
 * been published (a phone opened on a tab that covers the map): the same page rules as the map, from coin, price, timeframe and screen.
 * - the recorded fine step for the price (`footprintFineAt`);
 * - the typical price span of the recent contiguous chart candles (the same run and `fitPrices` the map's `fit` uses);
 * - the plot's likely height from the screen's page bars (or the measured ones);
 * - `FootprintLod` coarsening to 12-16 px rows and the number size's Auto coarsening (`footprintRowStep`);
 * - the saved grouping setting: `auto`, or a fixed multiple of the fine step, subject to the same 3 px minimum and 5,000-row cap with
 *   the map's own fallback to Auto (its own hysteresis, never the map's).
 * 0 when there is no price or fine step yet. Once the map draws it publishes its own step (`signalRowStep`), which rules over this.
 */
export function fallbackSignalRowStep(state: AppState, coin: string = currentCoin().coin, screen: SignalScreen = readSignalScreen()): number {
  const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000;
  const fine = footprintFineAt(state.mark.price);
  if (!(fine > 0)) return 0;
  const plotH = likelyPlotHeight(screen);
  if (!(plotH > 0)) return 0;
  // The map's own opening width and candles (phone-map.ts `fitCandles`): a phone's map is framed on fewer, wider candles, and its gutter is
  // the slim price scale plus the profile stripe when the book profile shows. Unchanged desktop estimate.
  const phone = screen.layout !== 'desktop';
  const plotW = phone
    ? Math.max(1, screen.width - 18 - (state.show.profile ? 16 : 0))
    : Math.max(200, screen.width * 0.618);
  const most = fitCandles(plotW, phone);
  const candles = recentCandles(state.candles, tfMs, most);
  const prices = fitPrices(candles, state.mark.price);
  if (!prices || !(prices.p1 > prices.p0)) return 0;
  const last = candles[candles.length - 1];
  const t1 = last ? last[0] + tfMs : tfMs * most;
  const spanBars = Math.max(40, Math.min(most, candles.length || 80));
  const view = { t0: t1 - tfMs * spanBars, t1, p0: prices.p0, p1: prices.p1 };
  const priceSpan = prices.p1 - prices.p0;
  return chartRowStepWith(fallbackOwner, {
    state, drawnStep: 0, fine, rowPx: price => price * plotH / priceSpan,
    level: px => new FootprintLod().level(px), view, tfMs, candles, plotW, plotH, coin, report: false,
  });
}

// RTB: live fixed price grouping status for the map's notice and the Footprint panel's row, plus the per-pane hysteresis and step seam.
// The decision itself is pure in grouping.ts.
import { t } from '../i18n.ts';
import { replaying } from '../replay/clock.ts';
import { footprintFineAt, footprintStep, readGrouping, rowsInView, type GroupingCandle, type GroupingState, type GroupingStep, type GroupingWhy } from './grouping.ts';
import { numberAutoRowLevel, readNumberSize } from './number-size.ts';
import { footprintModeHeat } from '../../rtb/mode/footprint-mode-lod.ts'; // RTB: Normal rows coarsen for figures in the mode

/** The parts of the page state the grouping decision and panel status depend on (a subset of AppState). */
export interface GroupingStateSource {
  show: { readonly footprint: boolean };
  marketId: string;
  timeframe: string;
  footprint: { readonly markets: string; readonly grouping?: unknown; readonly numberSize?: unknown };
  customMarkets?: { readonly footprint: readonly string[] };
  scope?: string;
  disabledVenues?: readonly string[];
}

/** What the status is of: coin, market id, timeframe, grouping setting, markets counted and recorded fine step. */
export function groupingContextKey(state: GroupingStateSource, coin: string, fine: number, setting?: unknown): string {
  const markets = [state.footprint.markets, ...(state.customMarkets?.footprint ?? []), state.scope ?? '', ...(state.disabledVenues ?? [])].join(',');
  return `${coin}|${state.marketId}|${state.timeframe}|${readGrouping(setting !== undefined ? setting : state.footprint.grouping)}|${readNumberSize(state.footprint.numberSize)}|${markets}|${fine}`;
}

export interface GroupingStatus { result: GroupingStep | null; fine: number; context: string; producing: boolean; at: number }
const EMPTY_STATUS: GroupingStatus = { result: null, fine: 0, context: '', producing: false, at: -Infinity };
let status: GroupingStatus = EMPTY_STATUS;
/** A panel status not refreshed within this long (the seam stopped producing) is stale and ignored. */
export const GROUPING_STATUS_FRESH_MS = 1_500;
const listeners = new Set<() => void>();

export const groupingStatus = (): GroupingStatus => status;
export function resetGroupingStatus(): void {
  if (status === EMPTY_STATUS) return;
  status = EMPTY_STATUS; for (const listener of [...listeners]) listener();
}
export function onGroupingStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A fallback reason as the map notice and the panel's row say it. */
export function groupingFallbackText(why: GroupingWhy): string {
  return why === 'tooFine'
    ? t('Fixed price grouping is too fine for this zoom: the rows fall back to Auto.')
    : t('Fixed price grouping has too many rows at this zoom: the rows fall back to Auto.');
}

/** The visible label of a grouping choice: the saved fixed choice still says it is drawing on Auto at this zoom. */
export function groupingShownLabel(label: string, fallback: GroupingWhy | null): string {
  return fallback === null ? label : `${label} → ${t('Auto at this zoom')}`;
}

export interface GroupingPanelView { fine: number; fallback: GroupingWhy | null; fromStatus: boolean }
/** What the panel should show: the live status only when it matches this page's coin/markets/fine AND the footprint is producing. */
export function groupingPanelView(state: GroupingStateSource, coin: string, markPrice: number, now: number): GroupingPanelView {
  const s = status, fresh = s.producing && state.show.footprint && s.result !== null && now - s.at >= 0 && now - s.at <= GROUPING_STATUS_FRESH_MS && s.context === groupingContextKey(state, coin, s.fine);
  const fallback = fresh && s.result?.mode === 'fallback' && s.result.why !== undefined ? s.result.why : null;
  return { fine: fresh && s.fine > 0 ? s.fine : footprintFineAt(markPrice), fallback, fromStatus: fresh };
}

function reportStatus(result: GroupingStep, fine: number, context: string, producing: boolean): void {
  const before = status, changed = before.result?.mode !== result.mode || before.result?.why !== result.why || before.fine !== fine || before.context !== context || before.producing !== producing;
  status = { result, fine, context, producing, at: Date.now() };
  if (changed) for (const listener of [...listeners]) listener();
}

export interface RowStepContext {
  fine: number;
  rowPxAtFine: number;
  setting?: unknown;
  view: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number };
  tfMs: number;
  /** Chart candles for the truthful rows-in-view estimate; absent means unknown (no cap fallback). */
  candles?: readonly GroupingCandle[];
  /** Plot width in CSS px, to key the rows memo by whole pixels rather than milliseconds. */
  plotW?: number;
  state: GroupingStateSource;
  coin: string;
  /** The footprint is switched on and its bars were actually shown in the last frame. */
  visible: boolean;
  /** The shared `.map-said` box is free (no candle-length note on screen). */
  canSay: boolean;
  /** Called only on a fallback transition that is actually said (visible, no note, not replaying). */
  say?: (text: string) => void;
  /** Report the status for the panel/notice (false for a fallback step the alerts work out without the map). */
  report?: boolean;
}

interface CapMemo { candles: readonly GroupingCandle[] | undefined; length: number; step: number; viewKey: string; rows: number | null }
interface OwnerState {
  key: string;
  hysteresis: Readonly<GroupingState>;
  lastMode: GroupingStep['mode'] | null;
  lastWhy?: GroupingWhy;
  pending: GroupingWhy | null;
  announced: GroupingWhy | null;
  cap: CapMemo | null;
  numberLevel: number;
}
const owners = new WeakMap<object, OwnerState>();

function viewPixelKey(view: RowStepContext['view'], plotW: number): string {
  if (plotW > 0 && view.t1 > view.t0) {
    const msPerPx = (view.t1 - view.t0) / plotW;
    return `${Math.round(view.t0 / msPerPx)}|${Math.round(view.t1 / msPerPx)}`;
  }
  return `${view.t0}|${view.t1}`;
}

/**
 * The explicit seam `HeatPane.#footprintAsk` calls around the unchanged automatic step expression: pure decision through `footprintStep`,
 * hysteresis keyed by setting/fine/timeframe/coin/markets so a change starts fresh, rows estimate memoised by whole-pixel view and candle
 * set, status scoped to what it is of, and the map notice only on a transition while visible and the shared `.map-said` box is free
 * (never while replaying; deferred until live again).
 */
export function footprintRowStep(owner: object, autoStep: number, input: RowStepContext): number {
  const setting = readGrouping(input.setting), key = groupingContextKey(input.state, input.coin, input.fine, setting);
  let st = owners.get(owner);
  if (!st || st.key !== key) {
    st = { key, hysteresis: { tooFine: false, crowded: false }, lastMode: null, pending: null, announced: null, cap: null, numberLevel: 0 };
    owners.set(owner, st);
  }
  // Fine unknown yet is undecided: no Auto transition, no status/notice toggling across a load or coin switch.
  if (!(input.fine > 0) || !(autoStep > 0)) return autoStep > 0 ? autoStep : 0;
  let rows: number | null | undefined;
  if (setting !== 'auto') {
    const candidate = input.fine * setting;
    if (candidate < autoStep) {
      const viewKey = viewPixelKey(input.view, input.plotW ?? 0), length = input.candles?.length ?? -1;
      if (st.cap && st.cap.candles === input.candles && st.cap.length === length && st.cap.step === candidate && st.cap.viewKey === viewKey) rows = st.cap.rows;
      else { rows = input.candles ? rowsInView(candidate, input.view, input.tfMs, input.candles) : null; st.cap = { candles: input.candles, length, step: candidate, viewKey, rows }; }
    } else rows = null;
  }
  let effectiveAuto = autoStep;
  if (setting === 'auto') {
    const size = readNumberSize(input.state.footprint.numberSize);
    const coarsenNormal = footprintModeHeat() !== null; // RTB: in the mode even Normal rows stay tall enough to print their figures (phone details)
    if ((size === 'normal' && !coarsenNormal) || !(input.fine > 0) || !(input.rowPxAtFine > 0)) st.numberLevel = 0;
    else {
      const autoRowPx = input.rowPxAtFine * (autoStep / input.fine);
      st.numberLevel = numberAutoRowLevel(autoRowPx, size, st.numberLevel, coarsenNormal);
      if (st.numberLevel > 0) effectiveAuto = autoStep * 2 ** st.numberLevel;
    }
  } else {
    st.numberLevel = 0;
  }
  const result = footprintStep({
    fine: input.fine, autoStep, rowPxAtFine: input.rowPxAtFine, setting, state: st.hysteresis,
    view: input.view, tfMs: input.tfMs, candles: input.candles, rows,
  });
  st.hysteresis = result.state;
  const wasMode = st.lastMode, wasWhy = st.lastWhy;
  const entered = result.mode === 'fallback' && result.why !== undefined
    && (wasMode === null ? replaying() : wasMode !== 'fallback' || wasWhy !== result.why);
  if (entered) st.pending = result.why ?? null;
  if (result.mode !== 'fallback') { st.pending = null; st.announced = null; }
  st.lastMode = result.mode; st.lastWhy = result.why;
  if (input.report !== false) reportStatus(result, input.fine, key, input.state.show.footprint);
  if (st.pending && !replaying() && input.visible && input.canSay && input.say) {
    input.say(groupingFallbackText(st.pending));
    st.announced = st.pending; st.pending = null;
  }
  return setting === 'auto' ? effectiveAuto : result.step;
}

// RTB: Footprint mode state machine (S8, S14): pure decisions only, no DOM, store or loaders.
import { FOOTPRINT_POLICY } from '../../app/panes/footprint.ts';
import { TIME_SPAN_MS } from '../../app/panes/heat-zoom.ts';
import { footprintFineAt, readGrouping } from '../../app/footprint/grouping.ts';
import { numberSlotWidth, numberSizeFromSetting, numberSizeSetting, readNumberSize, type FootprintNumberSize } from '../../app/footprint/number-size.ts';
import { HEAT_FACTORS, type HeatBehind } from './footprint-mode-heat.ts';
import { modeTagRoomTime } from './footprint-mode-lod.ts';
export { modeTagRoomTime } from './footprint-mode-lod.ts'; // RTB: the live tag's room, shared with targetView
import { SIGNAL_END_PIECE_PX } from '../../app/footprint/signal-settings.ts'; // RTB: end-piece room in the mode's Auto width
import { gridStepFor } from '../../shared/grid.ts';
import type { CandleRow } from '../../app/types.ts';

/** The localStorage key of our own mode state; never a store setting or a layout key. */
export const FOOTPRINT_MODE_KEY = 'hlm-footprint-mode-v1';
/** The key keeping this tab's own page id in sessionStorage (shared with boot-owner checks). */
export const FOOTPRINT_MODE_PAGE_KEY = 'hlm-footprint-mode-page';
/** The phone tab id of our own button; it is not an upstream DockTab. */
export const FOOTPRINT_MODE_TAB = 'fp';
/** The smallest plot width (CSS px) a mode zoom is worked out from: narrower than one readable footprint candle means the map has no real width yet (hidden by a covering tab) and the zoom waits for its first real width. */
export const MIN_MODE_PLOT_W = 120;
/** A page's active mode session is stored with its owner id and a heartbeat; another page treats it as its own with the same id (a reload) or, when the owner differs, only after this long without a heartbeat. */
export const MODE_OWNER_STALE_MS = 120_000;
/** How often the owning page writes its heartbeat while the mode is active. */
export const MODE_HEARTBEAT_MS = 10_000;
/** Extra CSS px above the footprint's readable width Auto aims for, so a slot never lands a floating rounding error below the threshold. */
export const AUTO_WIDTH_MARGIN_PX = 1;
/** The rows the mode shows under the candles at first: delta, CVD and volume (owner, L14). */
export const DEFAULT_MODE_ROWS: readonly string[] = Object.freeze(['delta', 'cvd', 'vol']);

export type CandleFit = 'auto' | 2 | 3 | 5 | 8;
export type ModeNumberSize = FootprintNumberSize;
export type ModeLayer = 'liquidity' | 'liquidation'; // RTB: layers the mode can hold temporarily (upstream's Skiron heat layer was retired)
export type ModeChange = 'timeframe' | 'market' | 'replay' | 'goTo' | 'bars';

export { HEAT_FACTORS, type HeatBehind } from './footprint-mode-heat.ts';
export const CANDLE_CHOICES: readonly CandleFit[] = Object.freeze(['auto', 2, 3, 5, 8]);

export interface BoundsView { t0: number; t1: number; p0: number; p1: number }
/** Where a snapshot was taken (a coin change reloads the page): the coin and market the page was on. */
export interface ModePlace { coin: string; marketId: string }
export interface ModeSnapshot {
  /** Whether the footprint was shown before entering. */
  footprint: boolean;
  /** Whether Bar stats was shown before entering. */
  stats: boolean;
  /** The Bar stats rows before entering, in their order. */
  barStats: string[];
  /** The map's view (time and price) before entering. */
  view: BoundsView;
  /** Whether the map followed the live edge before entering. */
  follow: boolean;
  /** `pageNow()` when the snapshot was taken, to shift a following view back to the live edge on leaving. */
  at: number;
  /** The coin the snapshot was taken on; empty for a snapshot written before this field existed. */
  coin: string;
  /** The market on screen when the snapshot was taken; empty for a snapshot written before this field existed. */
  marketId: string;
  /** The person's candle-level switches before entering; absent in snapshots from before the mode touched them. */
  candlePoc?: boolean;
  candleValue?: boolean;
  /** The person's stacked-imbalance-zones and untouched-points-of-control switches before entering; absent in older snapshots. */
  zones?: boolean;
  nakedPoc?: boolean;
  /** The person's number size before entering; absent in older snapshots. */
  numberSize?: FootprintNumberSize;
  /** The map layer before entering; absent in older snapshots. */
  layer?: ModeLayer;
  /** The person's Trades (`show.bubbles`) and chart liquidation marks (`liquidations.on`) before entering; absent in older snapshots. */
  bubbles?: boolean;
  liquidations?: boolean;
  /** The person's four footprint signal switches before entering; absent in older snapshots. */
  signalExhaustion?: boolean;
  signalUnusual?: boolean;
  signalOrders?: boolean;
  signalPocPath?: boolean;
}
export interface FootprintModeState {
  heatBehind: HeatBehind;
  candles: CandleFit;
  /** Whether the mode switches the two candle-level switches on (true) or off (false). */
  candleLevels: boolean;
  /** Whether the mode switches the stacked-imbalance-zones and untouched-points-of-control layers on (true) or off (false). */
  zonesPoc: boolean;
  /** Whether the mode switches the footprint signals and POC path on (true) or off (false); on by default. */
  signals: boolean;
  /** The number size used inside the mode (Medium by default); outside the person's own footprint.numberSize applies. */
  numberSize: ModeNumberSize;
  /** Whether entering the mode switches Bar stats on. */
  showStats: boolean;
  /** The rows remembered for the mode (default delta, CVD, volume; picked rows update this, never the outside rows). */
  rows: string[];
  /** Whether the mode is on now (persisted only so a reload inside the mode can restore the snapshot and stay outside). */
  active: boolean;
  snapshot: ModeSnapshot | null;
}
export interface ModeFootprintPatch {
  candlePoc?: boolean;
  candleValue?: boolean;
  /** null restores Normal (the setting's absence). */
  numberSize?: 'medium' | 'large' | null;
}
/** The two layers that run on from a closed candle: stacked imbalance zones and untouched points of control. */
export interface ModeRunsPatch {
  zones?: boolean;
  nakedPoc?: boolean;
}
/** The four footprint signal switches the mode takes over and gives back. */
export interface ModeSignalsPatch {
  signalExhaustion?: boolean;
  signalUnusual?: boolean;
  signalOrders?: boolean;
  signalPocPath?: boolean;
}
export const MODE_SIGNAL_KEYS = ['signalExhaustion', 'signalUnusual', 'signalOrders', 'signalPocPath'] as const;
export type ModeSignalKey = (typeof MODE_SIGNAL_KEYS)[number];
export interface ModePatch {
  show: { footprint: boolean; stats?: boolean; bubbles?: boolean };
  /** Whether the chart's liquidation marks (`liquidations.on`) change. */
  liquidations?: { on: boolean };
  barStats?: string[];
  footprint?: ModeFootprintPatch;
  /** Whether the stacked-imbalance-zones and untouched-points-of-control switches change. */
  runs?: ModeRunsPatch;
  /** Whether the footprint signal switches change. */
  signals?: ModeSignalsPatch;
  layer?: ModeLayer;
}
export interface ZoomTarget { candles: number; slotPx: number; spanMs: number; dpr: number }
export interface EnterOptions { plotW: number; tfMs: number; phonePortrait: boolean; dpr?: number; numberSize?: unknown }
export interface EnterResult { state: FootprintModeState; patch: ModePatch | null; zoom: ZoomTarget | null; heatFactor: number }
export interface LeaveResult { state: FootprintModeState; patch: ModePatch | null; view: BoundsView | null; follow: boolean; liveMargin: number }
export interface ViewTarget { view: BoundsView; liveMargin: number }

export function defaultModeState(): FootprintModeState {
  return { heatBehind: 'soft', candles: 'auto', candleLevels: true, zonesPoc: true, signals: true, numberSize: 'medium', showStats: true, rows: [...DEFAULT_MODE_ROWS], active: false, snapshot: null };
}

export function parseHeatBehind(value: unknown): HeatBehind {
  if (value === 'off' || value === 'faint' || value === 'soft' || value === 'medium') return value;
  if (value === 'normal') return 'medium';
  return 'soft';
}

export function parseCandleFit(value: unknown): CandleFit {
  return value === 2 || value === 3 || value === 5 || value === 8 || value === 'auto' ? value : 'auto';
}

/** Mode number size: absent or invalid reads as the mode's default Medium. */
export function parseModeNumberSize(value: unknown): ModeNumberSize {
  return value === 'normal' || value === 'medium' || value === 'large' ? value : 'medium';
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const viewOf = (value: unknown): BoundsView | null => {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<Record<keyof BoundsView, unknown>>;
  return finite(v.t0) && finite(v.t1) && finite(v.p0) && finite(v.p1) && v.t1 > v.t0 && v.p1 > v.p0 ? { t0: v.t0, t1: v.t1, p0: v.p0, p1: v.p1 } : null;
};
const readSnapshot = (value: unknown): ModeSnapshot | null => {
  if (!value || typeof value !== 'object') return null;
  const s = value as Partial<Record<keyof ModeSnapshot, unknown>>;
  const view = viewOf(s.view);
  if (typeof s.footprint !== 'boolean' || typeof s.stats !== 'boolean' || !Array.isArray(s.barStats) || !s.barStats.every(row => typeof row === 'string') || !view || typeof s.follow !== 'boolean' || !finite(s.at)) return null;
  return {
    footprint: s.footprint, stats: s.stats, barStats: [...s.barStats], view, follow: s.follow, at: s.at,
    coin: typeof s.coin === 'string' ? s.coin : '', marketId: typeof s.marketId === 'string' ? s.marketId : '',
    ...(typeof s.candlePoc === 'boolean' ? { candlePoc: s.candlePoc } : {}),
    ...(typeof s.candleValue === 'boolean' ? { candleValue: s.candleValue } : {}),
    ...(typeof s.zones === 'boolean' ? { zones: s.zones } : {}),
    ...(typeof s.nakedPoc === 'boolean' ? { nakedPoc: s.nakedPoc } : {}),
    ...(s.numberSize !== undefined ? { numberSize: readNumberSize(s.numberSize) } : {}),
    ...(typeof s.bubbles === 'boolean' ? { bubbles: s.bubbles } : {}),
    ...(typeof s.liquidations === 'boolean' ? { liquidations: s.liquidations } : {}),
    ...(typeof s.signalExhaustion === 'boolean' ? { signalExhaustion: s.signalExhaustion } : {}),
    ...(typeof s.signalUnusual === 'boolean' ? { signalUnusual: s.signalUnusual } : {}),
    ...(typeof s.signalOrders === 'boolean' ? { signalOrders: s.signalOrders } : {}),
    ...(typeof s.signalPocPath === 'boolean' ? { signalPocPath: s.signalPocPath } : {}),
    ...(s.layer === 'liquidity' || s.layer === 'liquidation' ? { layer: s.layer } : {}), // RTB: preserve the saved layer choice
  };
};
const cloneSnapshot = (snapshot: ModeSnapshot): ModeSnapshot => ({ ...snapshot, barStats: [...snapshot.barStats], view: { ...snapshot.view } });

export function readModeState(raw: unknown): FootprintModeState {
  if (!raw || typeof raw !== 'object') return defaultModeState();
  const s = raw as Partial<Record<keyof FootprintModeState, unknown>>;
  const snapshot = readSnapshot(s.snapshot);
  return {
    heatBehind: parseHeatBehind(s.heatBehind),
    candles: parseCandleFit(s.candles),
    candleLevels: typeof s.candleLevels === 'boolean' ? s.candleLevels : true,
    zonesPoc: typeof s.zonesPoc === 'boolean' ? s.zonesPoc : true,
    signals: typeof s.signals === 'boolean' ? s.signals : true,
    numberSize: parseModeNumberSize(s.numberSize),
    showStats: typeof s.showStats === 'boolean' ? s.showStats : true,
    rows: Array.isArray(s.rows) ? s.rows.filter((row): row is string => typeof row === 'string').slice(0, 64) : [...DEFAULT_MODE_ROWS],
    active: s.active === true && snapshot !== null,
    snapshot,
  };
}

export function modeStateToJson(state: FootprintModeState): unknown {
  return {
    heatBehind: state.heatBehind,
    candles: state.candles,
    candleLevels: state.candleLevels,
    zonesPoc: state.zonesPoc,
    signals: state.signals,
    numberSize: state.numberSize,
    showStats: state.showStats,
    rows: [...state.rows],
    active: state.active,
    snapshot: state.snapshot ? cloneSnapshot(state.snapshot) : null,
  };
}

/** What entering saves from the page state and the map view. */
export function modeSnapshotOf(state: { show: { footprint: boolean; stats: boolean; bubbles?: boolean }; barStats: readonly string[]; liquidations?: { on?: unknown }; footprint?: { candlePoc?: unknown; candleValue?: unknown; zones?: unknown; nakedPoc?: unknown; signalExhaustion?: unknown; signalUnusual?: unknown; signalOrders?: unknown; signalPocPath?: unknown; numberSize?: unknown }; layer?: unknown }, view: BoundsView, follow: boolean, at: number, place: ModePlace): ModeSnapshot {
  const fp = state.footprint ?? {};
  return {
    footprint: state.show.footprint, stats: state.show.stats, barStats: [...state.barStats],
    view: { t0: view.t0, t1: view.t1, p0: view.p0, p1: view.p1 }, follow, at, coin: place.coin, marketId: place.marketId,
    ...(typeof state.show.bubbles === 'boolean' ? { bubbles: state.show.bubbles } : {}),
    ...(typeof state.liquidations?.on === 'boolean' ? { liquidations: state.liquidations.on } : {}),
    candlePoc: fp.candlePoc === true, candleValue: fp.candleValue === true,
    zones: fp.zones === true, nakedPoc: fp.nakedPoc === true,
    numberSize: numberSizeFromSetting(fp.numberSize),
    signalExhaustion: fp.signalExhaustion === true, signalUnusual: fp.signalUnusual === true,
    signalOrders: fp.signalOrders === true, signalPocPath: fp.signalPocPath === true,
    ...(state.layer === 'liquidity' || state.layer === 'liquidation' ? { layer: state.layer } : {}), // RTB: preserve the saved layer choice
  };
}

/** Whether a snapshot was taken on this coin and market: only then is its stored view put back on boot. */
export function sameSnapshotPlace(snapshot: ModeSnapshot, place: ModePlace): boolean {
  return snapshot.coin === place.coin && snapshot.marketId === place.marketId;
}

export function heatFactor(state: Pick<FootprintModeState, 'heatBehind'>): number {
  return HEAT_FACTORS[state.heatBehind];
}

/**
 * The time span to frame when entering (or refitting) the mode. Auto aims a slot `AUTO_WIDTH_MARGIN_PX` above the width at which the footprint
 * prints its numbers (`numberSlotWidth`), and when the plot is too narrow for two such slots it fits one candle whose numbers show rather than two
 * narrower slots with none. A phone portrait uses the same readable-width rule. Explicit choices fit 2, 3, 5 or 8.
 * The result is in CSS pixels; DPR is carried only for callers and never changes the layout.
 */
export function zoomTarget(o: { plotW: number; tfMs: number; setting: CandleFit; phonePortrait: boolean; dpr?: number; numberSize?: unknown; signals?: boolean }): ZoomTarget {
  const plotW = finite(o.plotW) && o.plotW > 0 ? o.plotW : 360;
  const tfMs = finite(o.tfMs) && o.tfMs > 0 ? o.tfMs : 3_600_000;
  const readable = numberSlotWidth(readNumberSize(o.numberSize), o.signals === true ? SIGNAL_END_PIECE_PX : 0);
  // A small margin above the readable width keeps the slot strictly above the threshold after span/count arithmetic (1000/120 used to land at 119.99999999999999).
  let count = o.setting === 'auto' ? Math.max(1, plotW / (readable + AUTO_WIDTH_MARGIN_PX)) : Math.max(1, o.setting);
  const spanMs = Math.max(TIME_SPAN_MS.min, Math.min(TIME_SPAN_MS.max, count * tfMs));
  count = spanMs / tfMs;
  return { candles: count, slotPx: plotW / count, spanMs, dpr: finite(o.dpr) && o.dpr > 0 ? o.dpr : 1 };
}

/** Enter the mode: the patch for the store and the target zoom; entering twice changes nothing. */
export function enter(state: FootprintModeState, snapshot: ModeSnapshot, options: EnterOptions): EnterResult {
  if (state.active) return { state, patch: null, zoom: null, heatFactor: heatFactor(state) };
  const saved = cloneSnapshot(snapshot);
  const next: FootprintModeState = { ...state, active: true, snapshot: saved, rows: [...state.rows] };
  const zoom = zoomTarget({ plotW: options.plotW, tfMs: options.tfMs, setting: state.candles, phonePortrait: options.phonePortrait, ...(options.dpr !== undefined ? { dpr: options.dpr } : {}), numberSize: state.numberSize, signals: state.signals });
  const patch: ModePatch = {
    show: { footprint: true, ...(state.showStats ? { stats: true } : {}), bubbles: false },
    liquidations: { on: false },
    ...(state.showStats ? { barStats: [...state.rows] } : {}),
    footprint: { candlePoc: state.candleLevels, candleValue: state.candleLevels, numberSize: numberSizeSetting(state.numberSize) ?? null },
    runs: { zones: state.zonesPoc, nakedPoc: state.zonesPoc },
    ...(signalSnapshotDefined(saved) ? { signals: modeSignalsPatch(state.signals) } : {}),
    layer: 'liquidity',
  };
  return { state: next, patch, zoom, heatFactor: heatFactor(next) };
}

function signalSnapshotDefined(snapshot: ModeSnapshot): boolean {
  return MODE_SIGNAL_KEYS.some(key => typeof snapshot[key] === 'boolean');
}
/** All four signal switches set to the mode switch value. */
export function modeSignalsPatch(value: boolean): ModeSignalsPatch {
  return { signalExhaustion: value, signalUnusual: value, signalOrders: value, signalPocPath: value };
}

/** Leave the mode: the exact inverse patch of the snapshot and the view to put back (shifted to the live edge when it followed). */
export function leave(state: FootprintModeState, now: number): LeaveResult {
  const snapshot = state.snapshot;
  if (!state.active || !snapshot) return { state, patch: null, view: null, follow: false, liveMargin: 0 };
  const next: FootprintModeState = { ...state, active: false, snapshot: null, rows: [...state.rows] };
  const shift = snapshot.follow ? now - snapshot.at : 0;
  const view: BoundsView = { t0: snapshot.view.t0 + shift, t1: snapshot.view.t1 + shift, p0: snapshot.view.p0, p1: snapshot.view.p1 };
  const liveMargin = snapshot.follow ? snapshot.view.t1 - snapshot.at : view.t1 - now;
  const fpPatch: ModeFootprintPatch = {};
  if (snapshot.candlePoc !== undefined) fpPatch.candlePoc = snapshot.candlePoc;
  if (snapshot.candleValue !== undefined) fpPatch.candleValue = snapshot.candleValue;
  if (snapshot.numberSize !== undefined) fpPatch.numberSize = numberSizeSetting(snapshot.numberSize) ?? null;
  const runsPatch: ModeRunsPatch = {};
  if (snapshot.zones !== undefined) runsPatch.zones = snapshot.zones;
  if (snapshot.nakedPoc !== undefined) runsPatch.nakedPoc = snapshot.nakedPoc;
  const signalsPatch: ModeSignalsPatch = {};
  for (const key of MODE_SIGNAL_KEYS) if (typeof snapshot[key] === 'boolean') signalsPatch[key] = snapshot[key];
  return {
    state: next,
    patch: {
      show: { footprint: snapshot.footprint, stats: snapshot.stats, ...(snapshot.bubbles !== undefined ? { bubbles: snapshot.bubbles } : {}) },
      ...(snapshot.liquidations !== undefined ? { liquidations: { on: snapshot.liquidations } } : {}),
      barStats: [...snapshot.barStats], ...(Object.keys(fpPatch).length ? { footprint: fpPatch } : {}),
      ...(Object.keys(runsPatch).length ? { runs: runsPatch } : {}),
      ...(Object.keys(signalsPatch).length ? { signals: signalsPatch } : {}),
      ...(snapshot.layer !== undefined ? { layer: snapshot.layer } : {}),
    },
    view, follow: snapshot.follow, liveMargin,
  };
}

/** On boot, a page closed inside the mode puts the snapshot back first and stays outside. */
export const restoreAfterBoot = leave;

/** Remember the rows picked in Bar stats while the mode is on, without touching the outside rows in the snapshot. */
export function rememberModeRows(state: FootprintModeState, rows: readonly string[]): FootprintModeState {
  if (!state.active) return state;
  if (rows.length === state.rows.length && rows.every((row, i) => row === state.rows[i])) return state;
  return { ...state, rows: [...rows] };
}

/** Apply validated preference changes, keeping active and snapshot as they are. */
export function updateModeSettings(state: FootprintModeState, patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats' | 'candleLevels' | 'zonesPoc' | 'signals' | 'numberSize'>>): FootprintModeState {
  return {
    ...state,
    heatBehind: patch.heatBehind !== undefined ? parseHeatBehind(patch.heatBehind) : state.heatBehind,
    candles: patch.candles !== undefined ? parseCandleFit(patch.candles) : state.candles,
    candleLevels: typeof patch.candleLevels === 'boolean' ? patch.candleLevels : state.candleLevels,
    zonesPoc: typeof patch.zonesPoc === 'boolean' ? patch.zonesPoc : state.zonesPoc,
    signals: typeof patch.signals === 'boolean' ? patch.signals : state.signals,
    numberSize: patch.numberSize !== undefined ? parseModeNumberSize(patch.numberSize) : state.numberSize,
    showStats: typeof patch.showStats === 'boolean' ? patch.showStats : state.showStats,
  };
}

/**
 * The view for a zoom target: a static map keeps its centre. Following live with a timeframe `tfMs` keeps the whole
 * slot of the candle under way inside the plot (its candle body and printed numbers), with a small pad inside the span;
 * without `tfMs` it keeps the live edge's share of the span as before. The price window is untouched.
 */
/** RTB: only two or more drawn lane levels need the map's liveShare room in the mode; one or none keep 9116d6a3's framing. */
export function modeLaneShare(lanes: number, share: number): number { return lanes >= 2 ? share : 0; }

export function targetView(current: BoundsView, follow: boolean, now: number, spanMs: number, tfMs?: number, minLiveShare = 0, liveRoomPx = 0, plotW = 0): ViewTarget {
  const span = spanMs > 0 ? spanMs : 1;
  if (follow) {
    const tf = finite(tfMs) && tfMs > 0 ? tfMs : 0;
    let margin: number;
    if (tf > 0) {
      const end = (Math.floor(now / tf) + 1) * tf, pad = Math.min(tf * 0.04, Math.max(0, span - tf));
      margin = Math.max(0, Math.min(span, end + pad - now));
    } else {
      const oldSpan = current.t1 - current.t0;
      const frac = oldSpan > 0 && Number.isFinite(oldSpan) ? Math.max(0, Math.min(1, (current.t1 - now) / oldSpan)) : 0.08;
      margin = Math.max(0, Math.min(span, frac * span));
    }
    // RTB: keep the live candle's whole slot clear of a price tag that reaches over the plot (phone details S1/S2).
    const room = modeTagRoomTime(liveRoomPx, plotW, span);
    if (room > 0) margin = Math.min(span, margin + room);
    // RTB: keep at least the map's own room right of the live edge (lanes of liquidation levels; upstream liveShare).
    if (finite(minLiveShare) && minLiveShare > 0) margin = Math.max(margin, Math.min(span, span * minLiveShare));
    const t1 = now + margin;
    return { view: { t0: t1 - span, t1, p0: current.p0, p1: current.p1 }, liveMargin: margin };
  }
  const center = (current.t0 + current.t1) / 2;
  const t0 = center - span / 2, t1 = center + span / 2;
  return { view: { t0, t1, p0: current.p0, p1: current.p1 }, liveMargin: t1 - now };
}

/** How much of the candles' high–low range is added on each side when the mode frames the price axis. */
export const PRICE_FIT_PAD = 0.15;
/** The smallest price span a fit uses, in map grid steps (`gridStepFor(price)`): a flat candle still gets a sensible band. */
export const PRICE_FIT_MIN_GRID_STEPS = 4;
/** The row height (CSS px) the minimum price span keeps where it binds: the footprint LOD's stay-for-numbers height. */
export const PRICE_FIT_MIN_ROW_PX = 12;

export interface PriceFitInput {
  candles: readonly CandleRow[];
  /** The chart's timeframe in ms: a candle is in the window when it overlaps [t0, t1). */
  tfMs: number;
  view: { readonly t0: number; readonly t1: number };
  /** The plot's height in CSS px, for the minimum span's row-height cap (0 or absent skips the cap). */
  plotH: number;
  /** The footprint's Price grouping setting: a fixed multiple uses that row step for the row-height cap. */
  grouping?: unknown;
  /** The minimum row height kept where the range allows (defaults to PRICE_FIT_MIN_ROW_PX). */
  minRowPx?: number;
}

/**
 * The price band for the mode's new time window: the lowest low and highest high of the chart market's own candles overlapping
 * [view.t0, view.t1), padded by PRICE_FIT_PAD of their range on each side. A minimum span of PRICE_FIT_MIN_GRID_STEPS grid steps
 * keeps a flat candle sensible, capped at plotH × rowStep / PRICE_FIT_MIN_ROW_PX so a fixed grouping keeps rows at least ~12 px
 * tall where the range allows; under Auto the LOD regroups rows to 12–16 px itself. Null when no valid candle falls in the window.
 */
export function fitPriceRange(o: PriceFitInput): { p0: number; p1: number } | null {
  const view = o.view, tfMs = o.tfMs;
  if (!finite(tfMs) || !(tfMs > 0) || !view || !(view.t1 > view.t0)) return null;
  let lo = Infinity, hi = -Infinity, found = false;
  for (const c of o.candles) {
    const t = c[0];
    if (!finite(t) || !(t + tfMs > view.t0 && t < view.t1)) continue;
    const high = c[2], low = c[3];
    if (!finite(high) || !finite(low) || !(low > 0) || !(high >= low)) continue;
    found = true;
    if (low < lo) lo = low;
    if (high > hi) hi = high;
  }
  if (!found || !(hi >= lo)) return null;
  const mid = (lo + hi) / 2;
  const grid = gridStepFor(mid);
  const fine = footprintFineAt(mid);
  if (!(grid > 0) || !(fine > 0)) return null;
  const grouping = readGrouping(o.grouping);
  const rowStep = grouping === 'auto' ? fine : fine * grouping;
  const range = hi - lo;
  let span = range * (1 + 2 * PRICE_FIT_PAD);
  let minSpan = grid * PRICE_FIT_MIN_GRID_STEPS;
  const minRowPx = finite(o.minRowPx) && o.minRowPx > 0 ? o.minRowPx : PRICE_FIT_MIN_ROW_PX;
  if (finite(o.plotH) && o.plotH > 0) {
    const cap = o.plotH * rowStep / minRowPx;
    if (cap > 0) minSpan = Math.min(minSpan, cap);
  }
  if (minSpan > 0) span = Math.max(span, minSpan);
  if (!(span > 0)) return null;
  let p0 = mid - span / 2, p1 = mid + span / 2;
  if (p0 < 0) { p1 -= p0; p0 = 0; }
  return { p0, p1 };
}

/** What a tap on 'fp', 'map' or another dock tab does to the mode. */
export function modeTabAction(tab: string, active: boolean): { enter: boolean; leave: boolean; showMap: boolean } {
  if (tab === FOOTPRINT_MODE_TAB) return active ? { enter: false, leave: true, showMap: true } : { enter: true, leave: false, showMap: true };
  if (tab === 'map') return active ? { enter: false, leave: true, showMap: false } : { enter: false, leave: false, showMap: false };
  return active ? { enter: false, leave: true, showMap: false } : { enter: false, leave: false, showMap: false };
}

/** What a page change does while the mode is on: timeframe refits; a market change on the same coin, replay, Go to and Bars stay. A coin change reloads the page, so it is no running-page change. */
export function modeChangeAction(change: ModeChange, active: boolean): 'stay' | 'refit' | 'leave' {
  if (!active) return 'stay';
  if (change === 'timeframe') return 'refit';
  return 'stay';
}

/** The FP tab belongs to the phone layouts alone (desktop keeps the Footprint panel). */
export function footprintTabVisible(layout: string): boolean {
  return layout !== 'desktop';
}


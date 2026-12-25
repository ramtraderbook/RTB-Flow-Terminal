import type { LevelsFrame } from './wire.ts';
import type { CandleRow, LayerLevel, Market, OiBar } from './types.ts';
import type { OiPart } from './oi-change.ts';
import type { TimeZone } from './format.ts';
import { HEAT_STYLES, type HeatStyleId } from './heatmap/lut.ts';
import { readBookLevels, type BookLevels } from './heatmap/gl.ts';
import { HEAT_LIT, readHeatLit, readHeatScale, type HeatScale } from './heatmap/scales.ts';
import { clampContrast } from './heatmap/window.ts';
import type { MorePane } from './pane-on.ts';
import { readLiqLooks, readLiqMap, type LiqMapSettings, type LiqSavedLook } from './liq-map.ts';
import { LT_DEFAULTS, LT_REV4_HALF_LIFE_BP, type LtParams } from './lt.ts';
import { DEFAULT_THEME, PHONE_DARK_THEME, resolveThemeId, paletteOf } from './theme.ts';
import { RTB_LEGACY_LOOK, readLook, type LookSettings } from './look.ts';
import { readStatOptions, type StatOptions } from './stat-options.ts';
import { readHighlight, type HighlightOptions } from './anomaly.ts';
import { DEFAULT_SOUNDS, readSounds, type SoundSettings } from './sound/rules.ts';
import { readCvd, type CvdSettings } from './cvd/settings.ts';
import { readAbsorption, type AbsorptionSettings } from './absorption.ts';
import { readBubbles, type BubbleSettings } from './prints.ts';
import { readLiquidations, type LiquidationSettings } from './liquidations.ts';
import { readKeyLevels, type KeyLevelSettings } from './keylevels/settings.ts';
import { readVwap, type VwapSettings } from './vwap/settings.ts';
import { readTpo, type TpoSettings } from './tpo/settings.ts';
import { readDrawSettings, type DrawSettings } from './draw/settings.ts';
import { readChartType, type ChartType } from './chart-type.ts';
import { readCandleColors, type CandleColors } from './candle-colours.ts';
import { readHiddenLines, type HiddenLines } from './panes/line-isolate.ts';
import { readFootprint, type FootprintSettings } from './footprint/settings.ts';
import { readDelta, type DeltaSettings } from './delta/settings.ts';
import { isCoarse, isPhone } from './device.ts';
import { isHandheldPhone, readPhoneHistory, type PhoneHistory } from './history-window.ts';
import { readScriptBars } from './script/bars.ts';
import { LS_METRICS, type LsMetric } from '../shared/long-short.ts';
import { HL_SPLITS, HL_UNITS, LS_NET_GROUPS, LS_VIEWS, type HlSplit, type HlUnit, type LsNetGroups, type LsView } from './hl-split.ts';
import { readCustomMarkets, readPicks, type CustomMarkets } from './market-choice.ts';
import { readBookMarkets, type BookMarkets } from './book-markets.ts';
import { readPullWindow, type PullWindow } from './panes/pull-stack.ts';
import { readLadderLength, type LadderLength } from './panes/ladder-weight.ts';
import { readLadderCues, type LadderCues } from './panes/ladder-cue-settings.ts';
import { readDepthSettings, type DepthSettings, type DepthSource } from './depth-settings.ts';
import { readDepthCopies, type DepthCopy } from './depth-copies.ts';
import type { EngineState } from './sound/engine.ts';
import type { RangeSelection } from './range/selection.ts';
import { hasTop, readTraded, topFromStrip, type TradedSettings } from './traded/settings.ts';
import { withTopOn } from './traded/profiles.ts';
import { t } from './i18n.ts';
import { liqLevelsUrl, readLiqLevels, whoseKey, type LiqLevelSettings } from './liq-url.ts'; // RTB: liqLevelsUrl for our layer guard
import { WAVE_STRENGTH_DEFAULT, readWaveStrength } from './glass/waves.ts';
import { GLASS_DEFAULTS, readGlass, type GlassSettings } from './glass/surface.ts';
import { HAND_DEFAULTS, readHand, type HandSettings } from './glass/hand.ts';
import type { ReplayView } from './replay/clock.ts';
import { isFundingPick, type FundingPick } from './funding.ts';
import { readUnits, type Units } from './units.ts';
import type { DepthZone } from './depth-zone.ts';
import { readFlowView, type FlowView } from './tns/model.ts';
import { TRADES_DEFAULTS, readTrades, tradesRev5Default, type TradesSettings } from './trades/settings.ts';

export type Layer = 'liquidity' | 'liquidation' | 'stopLoss' | 'takeProfit' | 'skiron';
/**
 * Layers that can be chosen today: the order book's heatmap, and the liquidation levels' history as a heat map under the same candles
 * (liq-heat.ts, 2026-12-18), of the kinds and traders the Levels control shows and on its Scales. The others need a data source that is not
 * connected; the Layer menu stands in the Heatmap deck and Settings once two can be chosen (toolbar.ts `LAYER_CHOICE`, 2026-11-12).
 * Today's liquidation levels stay where they are: the column and the lanes at the live edge, from the Chart deck (`liqLevels`).
 * `skiron` (inner/skiron-past.ts) is offered while a membership opens it (`Store.offerSkiron`).
 */
export const AVAILABLE_LAYERS: readonly Layer[] = ['liquidity', 'liquidation', 'skiron'];
export type LadderMode = 'aggregated' | 'single' | 'compact';
export type LadderShow = 'levels' | 'cumulative' | 'both';
/** Which kind of market the liquidity views draw: spot books, perpetual books, or every enabled venue. */
export type Scope = 'all' | 'spot' | 'perp';
export type { CandleRow, LayerLevel, Market, OiBar };

/**
 * Which panes are on the first time. No pane under the map is (Karl, 2026-10-17: depth and open interest were, and no extra pane should be):
 * each is one switch away. The flow column and the book beside the map are on.
 */
export const DEFAULT_SHOW: AppState['show'] = { profile: true, traded: false, depth: false, oi: false, delta: false, ls: false, funding: false, candles: true, footprint: false, stats: false, lt: false, mirror: true, volume: true, bubbles: true, cvd: true, book: true, script: true, sizes: false };
/**
 * The width a first visit's defaults are judged by: the window's, and for a phone held sideways its short side, so it starts as the same phone held
 * upright does (its Book tab was gone for good after a first visit on its side, 2026-12-22). A tablet's short side is over 640 px: its own width.
 */
export const firstWidth = (w = typeof window === 'undefined' ? 1920 : window.innerWidth, h = typeof window === 'undefined' ? 1080 : window.innerHeight, touch = isCoarse()): number =>
  touch && Math.min(w, h) <= 640 ? Math.min(w, h) : w;
/**
 * The panes a first visit starts with. The flow column takes a few hundred pixels beside the map, so on a window that is wide enough for the
 * map to stay readable with it (a phone has its tabs instead) it starts on; a medium window (a tablet held sideways, a small laptop) starts
 * with the map alone, and Flow is one click in the top bar. The book starts collapsed on every desktop and tablet since 2026-12-02 (below).
 */
export function defaultShow(width: number = firstWidth()): AppState['show'] {
  // Karl, 2026-12-02: a desktop opens with the order book collapsed, so the map has the room (one click in the top bar opens it). A phone
  // keeps it: its tab bar hides a tab whose pane is off.
  return { ...DEFAULT_SHOW, cvd: width <= 640 || width >= 1500, book: width <= 640 };
}

/**
 * The liquidation levels a first visit starts with: liquidations of everyone and, on a desktop, the take profits' dashed curve in the column
 * (Karl, 2026-12-02: "adding the take profit, the take profits overlay" to the default desktop view). A phone keeps liquidations alone. A save or
 * a layout that holds no levels setting reads this too (new features start on); one that holds a setting keeps it (`readLiqLevels`).
 */
export function defaultLiqLevels(width: number = firstWidth()): LiqLevelSettings {
  return { ...readLiqLevels(undefined), takes: width > 640 };
}

/** Statistics shown by default in the bar-stats strip (ids from panes/bar-stats.ts). */
export const DEFAULT_BAR_STATS: readonly string[] = ['vol', 'delta', 'cvd'];

export interface AppState {
  connected: boolean;
  status: string;
  markets: Market[];
  marketId: string;
  /** Instrument whose candles/OI are shown: the market itself, or the reference series when it has none. */
  seriesInstrument: string;
  mark: { price: number; asOf: number };
  levels: LevelsFrame | null;
  /** Venues whose book has left the map, with the frame time (`asOf`) they were last on it, for `BOOK_HOLD_MS` (`cvd/ids.ts`). */
  bookGone: Readonly<Record<string, number>>;
  timeframe: string;
  layer: Layer;
  layers: Record<string, LayerLevel[]>;
  candles: CandleRow[];
  /**
   * The timeframe the candles were loaded for: after a change of timeframe the candles shown are those kept of the new one, or none, until
   * its read lands, but a change during the page's first read leaves the ones before standing; a reader that pairs them with other data of
   * the new timeframe waits for them. Absent until a first load: the chart's.
   */
  candlesTimeframe?: string;
  oi: OiBar[];
  /** Instrument the OI bars belong to (the market's own, or a reference perp when the market has no OI history); empty while venues are added together. */
  oiInstrument: string;
  /**
   * Whose open interest the OI pane, the bar statistics and NL/NS count: every perpetual of the ALL VENUES lines added together (the default)
   * or the chart market's own (a reference perpetual standing in where it has none).
   */
  oiMarkets: 'all' | 'chart' | 'custom';
  /** The markets picked for the footprint and for the open interest when their choice is 'custom' (market-choice.ts: exchanges and kinds, never ids). */
  customMarkets: CustomMarkets;
  /** Whose order books the Depth pane, the Liquidity Tracker and their sounds add up (book-markets.ts): the venues switched on, the chart market's, or `bookPicks`. */
  bookMarkets: BookMarkets;
  /** The books picked for `bookMarkets` 'custom': exchanges and kinds (`binance/perp`), as `customMarkets` keeps its picks, apart from them so a pick here never reloads open interest. */
  bookPicks: string[];
  /** Each venue's bars while they are added together (`oi` is then their sum, oi-change.ts `sumOi`); empty for one market. */
  oiParts: OiPart[];
  /** One market's `oi` from an inverse market: the one price its coins are put at (its USD over it, `Hub.oiSeries`); 0 for a linear market. */
  oiPrice: number;
  /** Another choice of markets than the one shown is being read and nothing it counts is held yet: the OI pane says so (`Hub.loadOi`). */
  oiReading: boolean;
  /**
   * The minute readings of the markets counted (`oi`/`oiParts`), each its own bars a minute apart where it was read that often, over the last
   * `fineSpanMs` (a day; on a server a week of Hyperliquid's while the Funding pane shows it; an inverse market's at the one price its bars on screen are at): NL/NS works a candle out minute by minute where they cover it
   * (delta/nlns.ts). Empty on a one-minute chart (the candle is the minute) and while nothing that uses NL/NS is shown (`Hub.loadOiFine`).
   */
  oiFine: OiPart[];
  /** How the OI pane's change bars are coloured: by who opened and closed (NL/NS, worked out minute by minute where it can be), or rises and falls. */
  oiChange: 'who' | 'net';
  /** The venue whose funding and premium the Funding pane shows (funding.ts); '' until one is picked: Hyperliquid where it lists the coin; 'all': every venue's funding with their median. */
  fundingVenue: FundingPick;
  /** Whether the Funding, Open Interest, Long/Short, Liquidity Tracker, Delta and Flow history panes draw their tables (panes/pane-table.ts; the Depth pane's is in its own settings). */
  fundingTable: boolean;
  oiTable: boolean;
  lsTable: boolean;
  ltTable: boolean;
  deltaTable: boolean;
  sizesTable: boolean;
  /** The Flow history pane's size bars: each band's buys less its sells by its sign, or its buys up and its sells down (panes/size-history-pane.ts). */
  sizeBars: 'delta' | 'split';
  show: { profile: boolean; /** The traded-volume column beside the profile (not on phones). */ traded: boolean; depth: boolean; oi: boolean; /** The Delta pane under the map (taker delta and CVD by candle). */ delta: boolean; /** The Long/Short pane (the venues' published long/short account ratios). */ ls: boolean; /** The Funding pane: a venue's premium and funding, and on Hyperliquid who opened. */ funding: boolean; candles: boolean; footprint: boolean; /** The Bar stats table under the map (its own switch since 2026-10-20; it was the footprint's before). */ stats: boolean; lt: boolean; mirror: boolean; volume: boolean; bubbles: boolean; /** The taker-flow (CVD) column left of the map, and the order book column right of it. */ cvd: boolean; book: boolean; /** The Scripts pane under the map: a row for each of the person's scripts (script/). */ script: boolean; /** The Flow history pane under the map: liquidations, open interest's change and market orders by size, per candle (panes/size-history-pane.ts). */ sizes: boolean };
  /** The CVD column's settings. */
  cvd: CvdSettings;
  /** What the flow column shows: the taker flow lines, or Trades (blocks of time or each order). */
  flowView: FlowView;
  /** Trades: what a row is (each order, or a block of seconds), the smallest order counted (0: any size), the side, and whether a burst is one row (trades/settings.ts). */
  trades: TradesSettings;
  /** What counts as standing out (anomalous volume, OI change, ...), shared by every pane. */
  highlight: HighlightOptions;
  /** Absorption marks on the map: whether they show, and the threshold they are judged at. */
  absorption: AbsorptionSettings;
  /** How the trade bubbles are drawn (whether they are is `show.bubbles`). */
  tradeBubbles: BubbleSettings;
  /** The liquidations drawn on the map (liquidations.ts). */
  liquidations: LiquidationSettings;
  /** The previous day's, week's and month's levels on the map (keylevels/). */
  keyLevels: KeyLevelSettings;
  /** Hyperliquid's liquidation prices drawn over the map and in the profile column (liq-levels.ts). */
  liqLevels: LiqLevelSettings;
  /** The VWAP lines: the session's, its bands and the anchored ones (vwap/). */
  vwap: VwapSettings;
  /** The TPO (Market Profile) drawn on the map (tpo/). */
  tpo: TpoSettings;
  /** The next click on the map places a VWAP anchor (not saved; arming the Range tool ends it). */
  vwapAnchoring: boolean;
  /** The Volume profile panel's Place anchor is armed: the next click on the map sets the columns' anchor (not saved). */
  profileAnchoring: boolean;
  /** The VWAP anchor being moved by the next click on the map (its id; null: the click adds one). Not saved. */
  anchorMove: string | null;
  /** Where an anchor being placed would go before it is placed: a tap on a touch screen, or the arrow keys (a candle's start). Not saved. */
  anchorPreview: number | null;
  /** How the drawing tools behave: the magnet, walls, keeping a tool, showing and locking (draw/settings.ts; the drawings are kept apart, draw/storage.ts). */
  draw: DrawSettings;
  /** How the map draws its price (chart-type.ts). */
  chartType: ChartType;
  /** Whether the highest and the lowest price on screen carry a tag of their price (chart-extremes.ts, 2026-12-01; on by default). */
  extremeTags: boolean;
  /** The candles' own colours, rising and falling, body, border and wick; the theme's where none is chosen (candle-colours.ts). */
  candleColors: CandleColors;
  /** The lines each pane with several hides, by a coin-free key (panes/line-isolate.ts; 2026-12-04): none by default, a venue added later shown. */
  hiddenLines: HiddenLines;
  /** The footprint's own settings (whether it shows is `show.footprint`; its imbalance options are `barStatOptions`). */
  footprint: FootprintSettings;
  /** The Delta pane's settings: bars or CVD candles, where the CVD restarts, divergences. */
  delta: DeltaSettings;
  /** The Binance series the Long/Short pane shows: every account, its top traders' accounts or their positions (the other venues publish one each). */
  lsMetric: LsMetric;
  /** Whether the Long/Short pane draws the exchanges' lines (2026-12-01: off, Hyperliquid's lines alone, on a scale of their own; nothing is read from the exchanges). */
  lsExchanges: boolean;
  /** How the Long/Short pane splits Hyperliquid's line (hl-sides.ts, 2026-11-27): everyone with the profitable and the losing traders, the PnL bands or the size bands. */
  lsHl: HlSplit;
  /** Whether Hyperliquid's lines count the wallets on each side or the dollars they hold. */
  lsHlUnit: HlUnit;
  /** What the Long/Short pane draws: the long shares, or Hyperliquid's net exposure by PnL (hl-net.ts, 2026-12-11; offered where Hyperliquid's groups are). */
  lsView: LsView;
  /** Net exposure by PnL's groups: live labels, or fixed at an anchor. */
  lsNetGroups: LsNetGroups;
  /** Sound notifications: master switch, volume, which trades count and the size tiers. */
  sounds: SoundSettings;
  /** Whether the browser lets sound play yet (it holds audio until a click or key press). */
  soundState: EngineState;
  /** Time of the last sound decision, so the toolbar can flash. */
  lastSound: number;
  /** Spot / perpetual / both filter on the enabled venues for the liquidity views. It never changes which venues are enabled. */
  scope: Scope;
  /** Enabled bar statistics in display order. */
  barStats: string[];
  /** Bar-stats options (imbalance thresholds, size buckets, units, cell style). */
  barStatOptions: StatOptions;
  /** Liquidity Tracker settings and which view of it the row draws. */
  lt: LtParams & { view: 'lines' | 'imbalance' };
  /** 'aggregated' draws every enabled venue; otherwise a single instrument id. */
  heatmapSource: string;
  disabledVenues: string[];
  /** Heatmap colouring: ramp style, one contrast slider (-100 to 100, 50 = percentile baseline; see heatmap/window.ts), colour scale, Walls lit (%) and whether the baseline follows the data. */
  heat: { style: HeatStyleId; auto: boolean; contrast: number; smooth: BookLevels; scale: HeatScale; lit: number };
  /** The Liquidations layer's own settings (liq-map.ts): its shading and its Contrast, apart from the order book's and the column's. */
  liqMap: LiqMapSettings;
  /** The visitor's own looks for the Liquidations layer (liq-map.ts `readLiqLooks`): theirs, not a layout's. */
  liqLooks: LiqSavedLook[];
  grouping: 'auto' | number;
  ladderMode: LadderMode;
  ladderShow: LadderShow;
  /** How many venue lines the Compact book draws over its running total (0: none; panes/ladder-curves.ts). */
  ladderCurves: LadderCurves;
  /** Replay (replay/clock.ts): what its controls show, null when live. Not saved: a page always opens live. */
  replay: ReplayView | null;
  /** The order book's pull/stack window in seconds (0: off). */
  pullStack: PullWindow;
  /** What lights in the order book when a venue's displayed depth changes, and the heat strip under each venue's part of a level (panes/ladder-cue-settings.ts). */
  ladderCues: LadderCues;
  /** The Depth pane's bands and how they are drawn (depth-settings.ts). */
  depthBands: DepthSettings;
  /** What the Depth pane adds up, and the Liquidation levels view's own bands. */
  depthSource: DepthSource;
  liqBands: DepthSettings;
  /** The Depth panes beyond the first, each with a setup of its own (depth-copies.ts). */
  depthCopies: DepthCopy[];
  /** Whether the first Depth pane is among the Depth panes: false once it was closed while copies are left (depth-copies.ts). */
  depthFirst: boolean;
  ladderVenue: string;
  /** Instrument ids that get their own book in Single mode (empty = every enabled venue). */
  ladderVenues: string[];
  theme: string;
  /** Orthogonal UI design, component anatomy (LEDs, focus, split cap, tactile finish), and FPS meter mode (`look.ts`); personal, never in a layout. */
  look: LookSettings;
  /** Which revision of the first-visit defaults the saved settings were written under (`DEFAULTS_REV`). */
  defaultsRev: number;
  /** Whether the theme was picked from the menu: a saved one that was not is the page's default of the time, not a choice (`initialState`). */
  themePicked: boolean;
  /** The light theme and the dark one that the phone bar's light-or-dark key switches between: the last of each kind shown (`themeChange`). */
  themeSlots: { light: string; dark: string };
  /** What the chrome around the chart is made of, in any theme: solid, or glass that the market's large orders light (glass/ui-glass.ts). */
  material: 'solid' | 'glass';
  /** Waves switched itself off here once (glass/slow-guard.ts): from then on it stays as the person has it. */
  wavesKept: boolean;
  /**
   * How strongly the waves are drawn, 0 (barely there) to 100 (the Waves panel's Strength; glass/waves.ts `strengthGain`), on top of the
   * field's own limit on how full a busy market may make it. The page's glass and the Tape's both.
   */
  waveStrength: number;
  /** Pop-up panel and menu glass kind and optional slider overrides (glass/surface.ts); personal, never in a layout. */
  glass: GlassSettings;
  /** What a pointer over the glass sends out, and how strongly and how far (glass/hand.ts); personal, never in a layout. */
  hand: HandSettings;
  followLive: boolean;
  /** Keep the screen on while the page is open (a phone's screen sleeping stops the recording). */
  keepAwake: boolean;
  /** The browser tab's title starts with the price, and its icon is the candle under way (tab-title.ts); kept in this browser, never in a layout. */
  tabPrice: boolean; tabIcon: boolean;
  /** How much recorded history a phone reads when the page opens (app/history-window.ts); read once, at the start. */
  phoneHistory: PhoneHistory;
  /** What a phone's Tape tab shows: the list of every order (the default) or the tape as a chart (`PhoneTape`); kept in this browser, never in a layout. */
  phoneTape: PhoneTape;
  /** Whether a phone's bar has the Tape tab: off since 2026-12-22 (Karl), switched on in Settings; kept in this browser, never in a layout. */
  phoneTapeTab: boolean;
  /**
   * The pane a phone's More tab has open, or null (dock.ts `borrowed`): on the screen for as long as that tab is, whatever its switch in `show` says, so
   * looking at it leaves nothing behind (no tab in the bar, no pane under a computer's map). Not saved: the tab is.
   */
  morePane: MorePane | null;
  /** How long the order book's bars are on a phone (`LadderLength`, panes/ladder-weight.ts); kept in this browser, never in a layout. */
  ladderLength: LadderLength;
  /** What a phone's Flow tab shows: the flow by exchange (the default), by order size or by trader (`PhoneFlow`, its three keys in the tab's header); kept in this browser, never in a layout. */
  phoneFlow: PhoneFlow;
  /** What a phone's Stats tab shows: the statistics chosen (`barStats`, the default), or the ones of the order flow, or all of them, which leave that choice as it is (panes/bar-stats.ts `statsShown`); kept in this browser, never in a layout. */
  phoneStats: PhoneStats;
  /**
   * The take profits' lane by the newest candle also where the liquidation column draws their curve (Levels control; Karl, 2026-11-30: the
   * curve over the profiles by default, the lane off); off by default, kept in this browser, never in a layout.
   */
  takesLane: boolean;
  /**
   * Whether whose levels to show was chosen in this browser (`Store.set` sees it): until then a member's phone shows all three groups, any other
   * page everyone's (liq-view.ts `givenSplit`); never in a layout.
   */
  levelsPicked: boolean;
  /**
   * What opens the heatmap's cell details (`CellDetails`, heatmap/rest-card.ts, heatmap/cell-menu.ts; Karl, 2026-12-10): Off (the small box
   * alone), the right-click menu (the default), or On hover (the card opens once the pointer rests on a cell, a click pins it, and the menu
   * still offers it). The person's own, kept in this browser, never in a layout. A touch screen has Off and On (the menu): a saved On hover
   * acts as the menu there and is not rewritten (`cellMode`, heatmap/cell-menu.ts).
   */
  cellDetails: CellDetails;
  /** How many of the chart's candles scripts read (`script/bars.ts`): the person's own, not a layout's. */
  scriptBars: number;
  /**
   * The top bar folded away, the chart taking its room, as a browser's full screen does (a tablet's screen is short); a tab at the top
   * brings it back. Kept in this browser, never in a layout: it is about the screen, not about what the chart shows.
   */
  barCollapsed: boolean;
  /** The clock the page's times are on: the computer's own, or UTC. */
  timeZone: TimeZone;
  /** What sizes are written in: dollars, or the coin on screen (units.ts). The person's own, like the clock: kept in this browser, never in a layout. */
  units: Units;
  /**
   * Shared cursor: `t` is authoritative; each pane converts it to its own x. `price` is only set by the heatmap. `touch` marks a hover
   * that a finger pinned (it stays until the next tap or drag, and its readouts sit above the finger).
   */
  hover: { t: number; price: number | null; y: number; source: 'heat' | 'depth' | `depth:${number}` | 'oi' | 'lt' | 'bars' | 'cvd' | 'trades' | 'delta' | 'ls' | 'funding' | 'script' | 'sizes' | 'positions'; touch?: boolean } | null;
  /**
   * The order book's row under a mouse pointer (Karl, 2026-11-04): its prices from `lo` for one `step` (the book's grouping), and its side of
   * the price. The map and the flow column's price strip draw its price, as the panes under the map follow the map's pointer. Not saved.
   */
  bookHover: { lo: number; step: number; side: 'ask' | 'bid' } | null;
  /**
   * The Depth band under the pointer in a Depth pane (Karl, 2026-11-27): the map shades where its money lies (depth-zone.ts). Shared by the pane
   * that lights it after each of its drawings and let go of by that pane alone, as `bookHover` is by the book. Not saved.
   */
  depthHover: DepthZone | null;
  /** The Range tool's selection (a box on the map, or a stretch of time), being dragged or made; and whether the next drag selects (range/). Not saved. */
  range: RangeSelection | null;
  rangeTool: boolean;
  /** The Traded feature's settings: its column's bars and markers, and the point-of-control lines on the chart (`show.traded` switches it). */
  traded: TradedSettings;
}

type Listener = (state: AppState, changed: ReadonlySet<keyof AppState>) => void;

/**
 * A phone's Tape tab (Karl, 2026-11-14): 'list', every order as it arrives, newest on top (the flow column's Tape view), the default; or
 * 'chart', the tape drawn by price with the book either side and the last seconds' trail (panes/candle-pane.ts), the tab's only view before.
 * Switched by a button in the top bar while the tab is open, and in Settings.
 */
export type PhoneTape = 'list' | 'chart';
export const readPhoneTape = (saved: unknown): PhoneTape => saved === 'chart' ? 'chart' : 'list';
/**
 * What opens the card of a heatmap cell's details (heatmap/rest-card.ts): 'hover', the pointer resting on the cell, and a click pins it (the
 * default); 'click', only a click, which pins it; 'off', never (the small box that follows the pointer stays). Anything else reads as 'hover'.
 */
export type CellDetails = 'off' | 'menu' | 'hover';
export const readCellDetails = (saved: unknown): CellDetails => saved === 'off' || saved === 'hover' ? saved : 'menu';
/**
 * A phone's Flow tab's view (Karl, 2026-11-29: Sizes "in view", one tap from Flow; 2026-12-23: By trader too); the flow column's own `flowView` is the
 * desktop's. By trader chosen on a page without the trader groups (no tiers) reads as By venue there (cvd-pane.ts `#view`), and is kept.
 */
export type PhoneFlow = 'flow' | 'sizes' | 'traders';
export const readPhoneFlow = (saved: unknown): PhoneFlow => saved === 'sizes' || saved === 'traders' ? saved : 'flow';
/** A phone's Stats tab's view: the statistics chosen, the order flow's, or all. A view of its own, so that a look at all of them never costs the list somebody put together. */
export type PhoneStats = 'mine' | 'flow' | 'all';
export const readPhoneStats = (saved: unknown): PhoneStats => saved === 'flow' || saved === 'all' ? saved : 'mine';

/**
 * The page's units from a page save (units.ts): as saved, and coins where the save holds none (a first visit, or a save from before the page
 * had units; coins have been the default since revision 10, and before it such a save read as the coin only where the Depth pane's own Units
 * choice of then had chosen it). A save of revision 9 or older that holds dollars, which every save wrote down, reads as coins once
 * (`initialState`). A page save only: a layout never carries the page's units.
 */
export function savedUnits(saved: Partial<AppState>): Units {
  return Object.hasOwn(saved, 'units') ? readUnits(saved.units) : 'coin';
}

const PERSISTED: (keyof AppState)[] = ['keepAwake', 'tabPrice', 'tabIcon', 'phoneHistory', 'phoneTape', 'phoneTapeTab', 'ladderLength', 'phoneFlow', 'phoneStats', 'takesLane', 'levelsPicked', 'cellDetails', 'scriptBars', 'barCollapsed', 'material', 'wavesKept', 'waveStrength', 'glass', 'hand', 'timeZone', 'units', 'timeframe', 'layer', 'show', 'cvd', 'flowView', 'trades', 'heatmapSource', 'disabledVenues', 'scope', 'highlight', 'absorption', 'tradeBubbles', 'liquidations', 'keyLevels', 'liqLevels', 'liqMap', 'liqLooks', 'vwap', 'tpo', 'footprint', 'delta', 'sounds', 'heat', 'lt', 'barStats', 'barStatOptions', 'grouping', 'ladderMode', 'ladderShow', 'ladderCurves', 'pullStack', 'ladderCues', 'depthBands', 'depthSource', 'liqBands', 'depthCopies', 'depthFirst', 'ladderVenue', 'ladderVenues', 'theme', 'look', 'themePicked', 'themeSlots', 'defaultsRev', 'traded', 'oiMarkets', 'oiChange', 'fundingVenue', 'fundingTable', 'oiTable', 'lsTable', 'ltTable', 'deltaTable', 'sizesTable', 'sizeBars', 'lsMetric', 'lsExchanges', 'lsHl', 'lsHlUnit', 'lsView', 'lsNetGroups', 'customMarkets', 'bookMarkets', 'bookPicks', 'draw', 'chartType', 'extremeTags', 'candleColors', 'hiddenLines'];
/**
 * The saved settings: the saved keys only, from an object (a backup can bring any text here, backup.ts). The keys spread into the state as
 * they are, without a reader of their own below, are checked for their type here; every other one is read field by field further on.
 */
/** Whether this browser holds the page's settings from an earlier visit; asked before the first save. */
export const knownHere = (): boolean => { try { return window.localStorage.getItem('hlm-app-v2') !== null; } catch { return false; } };
function readSaved(): Partial<AppState> {
  let raw: unknown;
  try { const text = window.localStorage.getItem('hlm-app-v2'); raw = text ? JSON.parse(text) : null; } catch { return {}; }
  return savedFields(raw);
}
export function savedFields(raw: unknown): Partial<AppState> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>, out: Record<string, unknown> = {};
  const strings = (v: unknown): boolean => Array.isArray(v) && v.every(x => typeof x === 'string');
  const typed: Partial<Record<keyof AppState, (v: unknown) => boolean>> = {
    keepAwake: v => typeof v === 'boolean', heatmapSource: v => typeof v === 'string', ladderVenue: v => typeof v === 'string', disabledVenues: strings, ladderVenues: strings,
  };
  for (const key of PERSISTED) if (Object.hasOwn(r, key) && (typed[key]?.(r[key]) ?? true)) out[key] = r[key];
  // Read from older saves to carry them forward (`readSettings`: the measure strip became the profile along the top).
  if (Object.hasOwn(r, 'measureStrip')) out.measureStrip = r.measureStrip;
  return out as Partial<AppState>;
}

/** How many venue lines the Compact book may draw. */
export const LADDER_CURVES = [0, 3, 5, 8] as const;
export type LadderCurves = (typeof LADDER_CURVES)[number];

/** The settings a saved layout holds: what the chart shows and how, never the coin, the venues, the theme, the time zone or the sounds. */
export const LAYOUT_KEYS = ['timeframe', 'layer', 'show', 'cvd', 'flowView', 'trades', 'scope', 'highlight', 'absorption', 'tradeBubbles', 'liquidations', 'keyLevels', 'liqLevels', 'liqMap', 'vwap', 'tpo', 'footprint', 'delta',
  'heat', 'lt', 'barStats', 'barStatOptions', 'grouping', 'ladderMode', 'ladderShow', 'ladderCurves', 'pullStack', 'ladderCues', 'depthBands', 'depthSource', 'liqBands', 'depthCopies', 'depthFirst', 'traded', 'oiMarkets', 'oiChange', 'fundingVenue', 'fundingTable', 'oiTable', 'lsTable', 'ltTable', 'deltaTable', 'sizesTable', 'sizeBars', 'lsMetric', 'lsExchanges', 'lsHl', 'lsHlUnit', 'lsView', 'lsNetGroups', 'customMarkets', 'bookMarkets', 'bookPicks', 'chartType', 'extremeTags', 'candleColors', 'hiddenLines'] as const satisfies readonly (keyof AppState)[];
export type Settings = Pick<AppState, (typeof LAYOUT_KEYS)[number]>;

/** The timeframes (hub.ts TIMEFRAMES; a test keeps the two the same). */
export const TIMEFRAME_IDS: readonly string[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
const HEAT_DEFAULTS: AppState['heat'] = { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'apart', lit: HEAT_LIT.default };

/** A flat settings object from storage or a file: each field the defaults have, kept when it has the default's type (a number must be finite). */
export function sameShape<T extends object>(defaults: T, raw: unknown): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (raw && typeof raw === 'object') {
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = (raw as Record<string, unknown>)[key];
      if (typeof value === typeof fallback && (typeof value !== 'number' || Number.isFinite(value))) out[key] = value;
    }
  }
  return out as T;
}

/**
 * The settings of a saved page or a saved layout, field by field: anything missing or not valid gets its default. A layouts file can come
 * from anywhere, so nothing reaches the state without passing here.
 */
export function readSettings(saved: Partial<Record<keyof AppState, unknown>>): Settings {
  const heat = sameShape(HEAT_DEFAULTS, saved.heat), lt = saved.lt as { view?: unknown } | undefined;
  // A save or a layout from when the profile along the top was the measure strip (`measureStrip`): the strip becomes the profile along the
  // top (`readTraded`), and where it showed, the Volume profile it now belongs to is switched on, or the strip would be gone.
  const strip = hasTop(saved.traded) ? null : topFromStrip((saved as Record<string, unknown>).measureStrip);
  const traded = readTraded(saved.traded, strip), show = sameShape(defaultShow(), saved.show);
  // The Bar stats table showed with the footprint until it had its own switch: a save or a layout from before keeps it where the footprint was on.
  const oldShow = saved.show as Record<string, unknown> | undefined;
  if (oldShow && typeof oldShow === 'object' && typeof oldShow.stats !== 'boolean') show.stats = oldShow.footprint === true;
  const copies = readDepthCopies(saved.depthCopies);
  return {
    timeframe: typeof saved.timeframe === 'string' && TIMEFRAME_IDS.includes(saved.timeframe) ? saved.timeframe : '1h',
    // A layer saved before it was withdrawn, or Liquidations when this deployment has no levels URL, would otherwise open on an empty chart.
    layer: AVAILABLE_LAYERS.includes(saved.layer as Layer) && (saved.layer !== 'liquidation' || !!liqLevelsUrl()) ? saved.layer as Layer : 'liquidity',
    show: strip?.on ? { ...show, traded: true } : show,
    cvd: readCvd(saved.cvd), flowView: readFlowView(saved.flowView), trades: readTrades(saved.trades), highlight: readHighlight(saved.highlight), absorption: readAbsorption(saved.absorption), tradeBubbles: readBubbles(saved.tradeBubbles),
    liquidations: readLiquidations(saved.liquidations), keyLevels: readKeyLevels(saved.keyLevels), liqLevels: saved.liqLevels === undefined ? defaultLiqLevels() : readLiqLevels(saved.liqLevels), liqMap: readLiqMap(saved.liqMap), vwap: readVwap(saved.vwap), tpo: readTpo(saved.tpo), footprint: readFootprint(saved.footprint),
    delta: readDelta(saved.delta), lsMetric: (LS_METRICS as readonly unknown[]).includes(saved.lsMetric) ? saved.lsMetric as LsMetric : 'accounts',
    // New on 2026-12-01: no save holds a choice, so the exchanges' lines show for every save, as before (no revision of the defaults).
    lsExchanges: saved.lsExchanges !== false,
    lsHl: (HL_SPLITS as readonly unknown[]).includes(saved.lsHl) ? saved.lsHl as HlSplit : 'groups', lsHlUnit: (HL_UNITS as readonly unknown[]).includes(saved.lsHlUnit) ? saved.lsHlUnit as HlUnit : 'wallets',
    // New on 2026-12-11: no save holds a choice, so every save shows the long shares, as before (no revision of the defaults).
    lsView: (LS_VIEWS as readonly unknown[]).includes(saved.lsView) ? saved.lsView as LsView : 'share', lsNetGroups: (LS_NET_GROUPS as readonly unknown[]).includes(saved.lsNetGroups) ? saved.lsNetGroups as LsNetGroups : 'live', pullStack: readPullWindow(saved.pullStack),
    ladderCues: readLadderCues(saved.ladderCues),
    depthBands: readDepthSettings(saved.depthBands, 'book'),
    depthSource: saved.depthSource === 'liq' ? 'liq' : 'book',
    liqBands: readDepthSettings(saved.liqBands, 'liq'),
    // The Depth panes beyond the first; the first is among them unless closed while copies are left (none left: it is the one).
    depthCopies: copies, depthFirst: saved.depthFirst !== false || !copies.length,
    traded,
    scope: saved.scope === 'spot' || saved.scope === 'perp' ? saved.scope : 'all',
    heat: { ...heat, style: HEAT_STYLES.some(style => style.id === heat.style) ? heat.style : 'size', smooth: readBookLevels(heat.smooth), contrast: clampContrast(heat.contrast), scale: readHeatScale(heat.scale), lit: readHeatLit(heat.lit) },
    lt: { ...sameShape(LT_DEFAULTS, saved.lt), view: lt?.view === 'imbalance' ? 'imbalance' : 'lines' },
    // Bounded against a broken save, not below the statistics there are (38 since 2026-10-20: a cap of 24 lost the All preset's last 14 on reload).
    barStats: Array.isArray(saved.barStats) ? saved.barStats.filter((id): id is string => typeof id === 'string').slice(0, 64) : [...DEFAULT_BAR_STATS],
    barStatOptions: readStatOptions(saved.barStatOptions),
    grouping: saved.grouping === 'auto' || (typeof saved.grouping === 'number' && Number.isFinite(saved.grouping) && saved.grouping > 0) ? saved.grouping : 'auto',
    // Compact is the default since 2026-10-12 (Aggregated before): a page that saved Aggregated keeps it, since a choice and the old default look the same.
    ladderMode: saved.ladderMode === 'single' || saved.ladderMode === 'aggregated' ? saved.ladderMode : 'compact',
    ladderCurves: LADDER_CURVES.includes(saved.ladderCurves as LadderCurves) ? saved.ladderCurves as LadderCurves : 5,
    ladderShow: saved.ladderShow === 'levels' || saved.ladderShow === 'cumulative' ? saved.ladderShow : 'both',
    oiMarkets: saved.oiMarkets === 'chart' || saved.oiMarkets === 'custom' ? saved.oiMarkets : 'all',
    // New on 2026-11-07: no save holds a choice, so the bars by who opened show for every save (it needs no revision of the defaults).
    oiChange: saved.oiChange === 'net' ? 'net' : 'who',
    fundingVenue: isFundingPick(saved.fundingVenue) ? saved.fundingVenue : '',
    // New on 2026-11-08: no save holds a choice, so they show for every save, as the Depth pane's does (no revision of the defaults).
    fundingTable: saved.fundingTable !== false,
    oiTable: saved.oiTable !== false,
    lsTable: saved.lsTable !== false,
    // New on 2026-11-13, shown for every save in the same way.
    ltTable: saved.ltTable !== false,
    deltaTable: saved.deltaTable !== false,
    // New on 2026-11-21, shown for every save in the same way.
    sizesTable: saved.sizesTable !== false,
    sizeBars: saved.sizeBars === 'split' ? 'split' : 'delta',
    customMarkets: readCustomMarkets(saved.customMarkets),
    // New on 2026-11-13: no save holds a choice, so every save counts the venues switched on, as before.
    bookMarkets: readBookMarkets(saved.bookMarkets),
    bookPicks: readPicks(saved.bookPicks, false),
    chartType: readChartType(saved.chartType),
    // New on 2026-12-01: no save holds a choice, so the tags show for every save (no revision of the defaults).
    extremeTags: saved.extremeTags !== false,
    candleColors: readCandleColors(saved.candleColors),
    // New on 2026-12-04: absent means every line shown (no revision of the defaults).
    hiddenLines: readHiddenLines(saved.hiddenLines),
  };
}

/** The first-visit themes (theme.ts, where the Plus page reads them too). */
export { DEFAULT_THEME, PHONE_DARK_THEME };
/**
 * The themes a page opened in by default before revision 7: Light, and Terminal (for a day on 2026-10-17, and on a phone set to dark since
 * 2026-11-01). A save from before revision 7 that holds one of them unpicked holds a default; any other theme in it was picked (`initialState`).
 * Fixed for good: from revision 7 a save's flag says itself, whatever the default is now.
 */
const DEFAULTS_BEFORE_THE_FLAG: ReadonlySet<string> = new Set(['light', 'terminal']);
/**
 * The theme a page shows until one is picked: Colour-blind safe, light on a desktop; on a phone, the phone's own light or dark setting (Karl,
 * 2026-11-01: "according to whether the user has his mobile device set on dark theme or light theme"), light being Colour-blind safe, light and
 * dark being Dark (Karl, 2026-11-30: "the dark mode by default instead of the terminal theme"; Terminal from 2026-11-01). Followed live while
 * nothing is picked (main.ts).
 */
export function autoTheme(phone: boolean, dark: boolean): string { return phone && dark ? PHONE_DARK_THEME : DEFAULT_THEME; }
/** Whether the device asks pages to be dark. */
export const prefersDark = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
/** The change that shows theme `id`, picked or not; it is remembered as the theme of its kind, for the light-or-dark key. */
export function themeChange(state: Pick<AppState, 'themeSlots'>, id: string, picked: boolean): Pick<AppState, 'theme' | 'themePicked' | 'themeSlots'> {
  return { theme: id, themePicked: picked, themeSlots: { ...state.themeSlots, [paletteOf(id).dark ? 'dark' : 'light']: id } };
}
/**
 * The light-or-dark key's slots once theme `id` is shown and its kind may have changed (a theme of one's own whose background was moved from light
 * to dark): it takes its kind's slot, the other slot goes back to its default if it held it, and a slot holding a theme that is no longer there
 * (deleted, in this tab or another) goes back to its default too.
 */
export function slotsFor(slots: AppState['themeSlots'], id: string): AppState['themeSlots'] {
  const alive = (x: string): boolean => resolveThemeId(x) === x;
  const out = { light: alive(slots.light) ? slots.light : DEFAULT_THEME, dark: alive(slots.dark) ? slots.dark : PHONE_DARK_THEME };
  if (!alive(id)) return out;
  const kind = paletteOf(id).dark ? 'dark' : 'light', other = kind === 'dark' ? 'light' : 'dark';
  return { ...out, [kind]: id, ...(out[other] === id ? { [other]: other === 'dark' ? PHONE_DARK_THEME : DEFAULT_THEME } : {}) } as AppState['themeSlots'];
}
/** The theme the light-or-dark key brings: the one of the other kind last shown. */
export function flippedTheme(state: Pick<AppState, 'theme' | 'themeSlots'>): string { return paletteOf(state.theme).dark ? state.themeSlots.light : state.themeSlots.dark; }
/** A remembered theme of the given kind, or null for a name that is not one (or not of that kind). */
function slotTheme(v: unknown, dark: boolean): string | null {
  if (typeof v !== 'string') return null;
  const id = resolveThemeId(v);
  return paletteOf(id).dark === dark ? id : null;
}
/**
 * The revision of the first-visit defaults. The page saves its whole settings on any change, so a default is written down whether chosen
 * or not; when a default changes, a save from before it (an older or no revision) would keep the old one for ever. Revision 1: Depth and
 * Open interest start off. A save of that kind holding both on, the old default, has them turned off once; one that holds only one of
 * them on was a choice and is left. Revision 2 (2026-10-20): what was new that day shows, as Karl asked ("the UI needs to show the new"):
 * the volume profile's days are drawn on the chart, their lines and their profiles, where a save holds no period and no profile (never
 * chosen: the choice came that day), and the measure strip along the top of the map is on (on a desktop: a phone has no room for it).
 * Revision 3 (2026-10-20): the measure strip became the volume profile turned onto the time axis, set in the Volume profile's panel and
 * switched with it (Karl: "why not do basically exactly a clone of the profile, but at the top of the chart"). A save's strip is read into
 * the profile along the top by `readSettings` (saved layouts too; traded/profiles.ts since): its switch as it was, Delta as traded volume, OI change as open interest, and the
 * Volume profile switched on where the strip showed, or the strip would be gone. A save from before revision 2, and a first visit, had the
 * strip on (on a desktop): they get the profile along the top, and with it the Volume profile.
 * Revision 4 (2026-10-26, Karl: the phone's tab bar and "the liquidity tracker is very useful ... set it to 100 basis points by default", then
 * "set desktop to the same 100 bp as well"): the Liquidity Tracker's half-life is 100 bp on every screen, and on a phone the Flow and LT tabs are
 * always there at first. A save from before it held a half-life of 10 bp, the old default that every save wrote down: it read as 100 once
 * (any other, and any chosen since, was kept; revision 5 has 10 again). A touch screen's save from before it also has the Flow and LT panes on once (the tab bar hides
 * a tab whose pane is off, and a Flow saved off was never found again); a desktop, and a desktop window that happens to be narrow, keeps its panes.
 * No revision for 2026-10-28 (Karl: the daily profile off by default, and the profile along the top): a first visit draws the days' lines
 * without their profiles and the Volume profile's column without the band along the top, and a save from before revision 2 has no
 * profiles either; a save since holds both as it saved them, as Scripts switched on by default left a saved off.
 * No revision for 2026-11-17 (Karl: the volume profile off at a first visit): a first visit on any screen has the Volume profile off; every
 * save holds the switch as it was, chosen or not, so a person who had it keeps it.
 * Revision 5 (2026-11-03, Karl: "set the liquidity tracker to 10bp as default, it is currently 100bp"): the half-life is 10 bp again on every
 * screen. A save of revision 4 holding 100 bp, its default that every save wrote down, reads as 10 once; a revision-4 save whose owner chose
 * 100 cannot be told apart and reads 10 too, once. Any other half-life is kept, and so is a 100 in an older save (10 was the default then,
 * so 100 was a choice) or in a save of revision 5.
 * Revision 6 (2026-11-14, Karl: "a good default setting for the tape is activating the burst grouping ... and each order any size"): Trades
 * opens on Each order, any size, a burst of orders one row. A save of revision 5 or older holding revision 5's Trades settings (a second a
 * row, any size, both sides, grouping off), which every save wrote down whether chosen or not, reads the new ones once; a field it lacks (a
 * save from before Trades had it) counts as that default. A save that changed any of them keeps what it holds, and so does one of revision 6.
 * Revision 7 (2026-11-21, Karl: "currently it's the light theme, and I want it to be the colorblind safe light version"): a page opens in
 * Colour-blind safe, light. A theme counts only where it was picked (`themePicked`), so a save that never picked one follows the new default
 * without a revision; this one is for the light-or-dark key, whose light slot every save wrote down as Light. A save of revision 6 or older
 * that never picked a theme reads that slot as Colour-blind safe, light once; a save that picked one keeps its slots, and so does one of
 * revision 7.
 * Revision 8 (2026-11-29, Karl: "I want the waves to be on by default on the mobile map view"): a phone (a phone's arrangement on a touch
 * screen, as revision 4's) opens with Waves on (`material` glass). Every save wrote the material down whether chosen or not, so a phone's save
 * of revision 7 or older reads as Waves on once; one whose owner had switched Waves off cannot be told apart and has them on once too. A
 * desktop, a desktop window that happens to be narrow and a save of revision 8 keep what they hold.
 * Revision 9 (2026-11-30, Karl: "the mobile view should use the dark mode by default instead of the terminal theme. And when switching to the
 * light mode, it should use the same colorblind light theme that the desktop version is already using by default"): a phone set to dark opens
 * in Dark (`PHONE_DARK_THEME`), and the light-or-dark key brings Dark and Colour-blind safe, light. Every save wrote the key's two slots down,
 * Terminal and (before revision 7) Light, and a press of the key counts as a pick, so a phone's save of revision 8 or older reads Terminal as
 * Dark and Light as Colour-blind safe, light once, in its slots and as its theme, picked or not; one whose owner had chosen Terminal or Light
 * cannot be told apart and has the new ones once too. A desktop, a desktop window that happens to be narrow and a save of revision 9 keep what
 * they hold.
 * No revision for 2026-12-02 (Karl: "collapse [the order book] by default" and "adding ... the take profits overlay" to the default desktop
 * view): a first visit on a desktop or tablet opens with the book collapsed (`defaultShow`) and the take profits' dashed curve on in the
 * liquidation column (`defaultLiqLevels`); a phone keeps its book tab and liquidations alone. Every save holds both as it saved them, chosen or
 * not, so a returning visitor keeps their book and their levels.
 * Revision 10 (2026-12-05, Karl: "I want the page to load by coin by default. So currently it uses USD"): sizes are written in the coin on
 * screen (`units`, units.ts) on every screen. Every save wrote its units down whether chosen or not, so a save of revision 9 or older holding
 * dollars reads as coins once; one whose owner had chosen dollars cannot be told apart and has coins once too. A save holding coins, and a
 * save of revision 10, keep what they hold.
 * No revision for 2026-12-03 (Karl: "I want these values to be the default for the liq depth map"): the Depth pane's levels open on Standard,
 * ±1, 5, 10, 15, 20, 25 % (`LIQ_DEFAULT`). Every save since 2026-11-05 wrote `liqBands` down, Wide unless another was picked, so a returning
 * visitor keeps Wide, which the Bands menu shows among the levels' presets until another is picked; a revision would have to move a save's
 * Wide (and the old default's Custom list) to Standard once, the chosen and the never-chosen alike.
 * Revision 11 (2026-12-10, Karl: "I like the spot and perps apart option. I want you to set that as the default"): the heatmap's Colour scale
 * (`heat.scale`, heatmap/scales.ts) opens on Spot and perps apart (`apart`) on every screen. Every save since the scale arrived wrote
 * `classic` down whether chosen or not (and older saves had no `scale` at all), so a save of revision 10 or older whose scale reads `classic`
 * reads as `apart` once; one whose owner had chosen Classic cannot be told apart and has `apart` once too. Walls in an older save, and any
 * scale in a save of revision 11, keep what they hold.
 * No revision for 2026-12-13 (Karl: "if a person visits the site for the first time, [the absorption marks] shouldn't be activated"): a first
 * visit on any screen has Absorption off (`ABSORPTION_DEFAULTS`, absorption.ts). Every save holds its switch, chosen or not, so a returning
 * visitor keeps the marks they have.
 * No revision for 2026-12-22 (Karl: "enable waves by default now on desktop as well ... new visitors"): a first visit on any screen opens with
 * Waves on. Every save holds its material, so a returning desktop visitor keeps Waves as they have it, on or off.
 */
export const DEFAULTS_REV = 11;

export function initialState(phone: boolean = isPhone(), touch: boolean = isCoarse()): AppState {
  const saved = readSaved();
  const state: AppState = {
    connected: false, status: t('connecting'), markets: [], marketId: '', seriesInstrument: '', mark: { price: 0, asOf: 0 }, levels: null, bookGone: {},
    layers: {}, candles: [], oi: [], oiInstrument: '', oiParts: [], oiPrice: 0, oiReading: false, oiFine: [], sounds: { ...DEFAULT_SOUNDS }, soundState: 'locked', lastSound: 0, vwapAnchoring: false, anchorMove: null, anchorPreview: null, profileAnchoring: false, heatmapSource: 'aggregated', disabledVenues: [],
    ladderVenue: '', ladderVenues: [], replay: null, draw: readDrawSettings(undefined), theme: DEFAULT_THEME, look: { ...RTB_LEGACY_LOOK }, themePicked: false, themeSlots: { light: DEFAULT_THEME, dark: PHONE_DARK_THEME }, defaultsRev: DEFAULTS_REV, material: 'solid', wavesKept: false, morePane: null, phoneTapeTab: false, ladderLength: 'distance', waveStrength: WAVE_STRENGTH_DEFAULT, glass: { ...GLASS_DEFAULTS }, hand: { ...HAND_DEFAULTS }, followLive: true, keepAwake: false, tabPrice: true, tabIcon: true, phoneHistory: 'auto', phoneTape: 'list', phoneFlow: 'flow', phoneStats: 'mine', takesLane: false, levelsPicked: false, cellDetails: 'menu', liqLooks: [], scriptBars: readScriptBars(undefined, false), barCollapsed: false, timeZone: 'local', units: 'coin', hover: null, bookHover: null, depthHover: null, range: null, rangeTool: false,
    ...saved, ...readSettings(saved),
  };
  // A save's measure strip was read into the profile along the top (`readSettings`): it is no setting of its own any more.
  delete (state as unknown as Record<string, unknown>).measureStrip;
  // The volume profile (the traded column, now with its lines on the chart) is off unless chosen: a save from before it had settings of its
  // own holds the column's old default, not a choice. (A page's save only: a saved layout always carries its own.) A measure strip that
  // showed is the exception: `readSettings` switched the Volume profile on for it, the profile along the top being part of it now.
  if (saved.traded === undefined && topFromStrip((saved as Record<string, unknown>).measureStrip)?.on !== true) state.show.traded = false;
  state.sounds = readSounds(saved.sounds);
  state.draw = readDrawSettings(saved.draw);
  state.timeZone = saved.timeZone === 'utc' ? 'utc' : 'local';
  state.units = savedUnits(saved);
  // Every save writes the theme down whether chosen or not (Terminal for a day on 2026-10-17): one that was not picked from the menu or the
  // light-or-dark key is the page's default of its time, and the theme follows `autoTheme` below; the saves since carry the pick.
  state.themePicked = saved.themePicked === true;
  const slots = saved.themeSlots as { light?: unknown; dark?: unknown } | undefined;
  state.themeSlots = { light: slotTheme(slots?.light, false) ?? DEFAULT_THEME, dark: slotTheme(slots?.dark, true) ?? PHONE_DARK_THEME };
  const rev = typeof saved.defaultsRev === 'number' ? saved.defaultsRev : 0;
  if (rev < 1 && state.show.depth && state.show.oi) state.show = { ...state.show, depth: false, oi: false };
  if (rev < 2) {
    // The days' lines, as a first visit has them; their profiles are off by default since 2026-10-28, so a save this old gets none.
    if (!state.traded.lines.length && state.traded.profiles === null) state.traded = { ...state.traded, lines: ['day'] };
    // The strip revision 2 turned on is the profile along the top now, which shows with the Volume profile. A first visit gets the Volume
    // profile with its column and no band (off by default since 2026-10-28); a save this old gets the band it was given then.
    if (!phone) {
      if (Object.keys(saved).length) state.traded = { ...state.traded, placements: withTopOn(state.traded.placements) };
      // Not on a first visit on any screen (Karl, 2026-11-17: "the volume profile should be disabled by default when someone loads the page for
      // the first time"; on a touch screen it was off since 2026-11-03): a save this old gets it, as it was given then.
      if (Object.keys(saved).length) state.show = { ...state.show, traded: true };
    }
  }
  // The panes: a touch screen only (a desktop browser window that was narrow once is not a phone, and its panes stay as it chose them).
  // LT was turned on here too while it had a tab; it has none since 2026-11-01 and, switched on, sits under the map (2026-11-03): it is
  // something to switch on (Karl), so neither a first visit nor an old save has it turned on, nor a tablet that has the phone's arrangement
  // since 2026-11-03 (Sol).
  if (rev < 4 && phone && touch) state.show = { ...state.show, cvd: true };
  // The half-life: every screen. Revision 4's default is not a choice (every save of it wrote it down); another value is.
  if (rev === 4 && state.lt.halfLifeBp === LT_REV4_HALF_LIFE_BP) state.lt = { ...state.lt, halfLifeBp: LT_DEFAULTS.halfLifeBp };
  // Trades: revision 5's settings, written down by every save of it, are revision 6's once (each order, any size, bursts one row).
  if (rev < 6 && tradesRev5Default(saved.trades)) state.trades = { ...TRADES_DEFAULTS };
  // Revision 10: coins on every screen. Dollars in an older save are the default it wrote down, read as coins once.
  if (rev < 10 && state.units === 'usd') state.units = 'coin';
  // Revision 11: Spot and perps apart on every screen. Classic in an older save is the default it wrote down, read as apart once.
  if (rev < 11 && state.heat.scale === 'classic') state.heat = { ...state.heat, scale: 'apart' };
  state.defaultsRev = DEFAULTS_REV;
  const savedTheme = resolveThemeId(state.theme);
  // A save of revision 7 or later says itself: one that never picked a theme follows today's default, whatever default it wrote down. An older
  // save cannot be taken at its word: the flag came on 2026-10-17, and until 2026-11-01 the page kept an earlier pick on the screen but saved it
  // as not picked. So there a theme other than Light or Terminal (the defaults then) was picked: it counts as picked, and the device's setting
  // never replaces it; an unpicked Light or Terminal is a default and follows today's (Light was it until 2026-11-21).
  if ((typeof saved.themePicked !== 'boolean' || rev < 7) && typeof saved.theme === 'string' && !DEFAULTS_BEFORE_THE_FLAG.has(savedTheme)) state.themePicked = true;
  // Revision 7: the light-or-dark key's light slot of a save that never picked a theme is the light default of its time, Light until 2026-11-21.
  if (rev < 7 && !state.themePicked && state.themeSlots.light === 'light') state.themeSlots = { ...state.themeSlots, light: DEFAULT_THEME };
  // Revision 9: on a phone, Terminal reads as Dark and Light as Colour-blind safe, light, once, in the key's slots and as the theme, picked or not.
  const phoneOnce = (id: string): string => !(phone && touch && rev < 9) ? id : id === 'terminal' ? PHONE_DARK_THEME : id === 'light' ? DEFAULT_THEME : id;
  state.themeSlots = { light: phoneOnce(state.themeSlots.light), dark: phoneOnce(state.themeSlots.dark) };
  state.theme = state.themePicked ? phoneOnce(savedTheme) : autoTheme(phone && touch, prefersDark());
  state.themeSlots = { ...state.themeSlots, [paletteOf(state.theme).dark ? 'dark' : 'light']: state.theme };
  // A first visit opens with Waves on, on any screen; revision 8: a phone's save from before it reads them on once (DEFAULTS_REV).
  state.material = saved.material === 'glass' || !Object.keys(saved).length || (phone && touch && rev < 8) ? 'glass' : 'solid';
  state.wavesKept = saved.wavesKept === true;
  // New on 2026-12-21: orthogonal design, component anatomy, and FPS meter style. RTB: an absent `look` (existing RTB profiles and first visits) keeps the pre-Design-Studio look; a saved `look` opts into the new families.
  state.look = Object.hasOwn(saved, 'look') ? readLook(saved.look, RTB_LEGACY_LOOK) : { ...RTB_LEGACY_LOOK }; // RTB: saved `look` falls back to the RTB legacy look field by field.
  // New on 2026-11-06, so no save holds a strength that was not chosen: it needs no revision of the defaults.
  state.waveStrength = readWaveStrength(saved.waveStrength);
  // New field for pop-up glass kind and sliders: no earlier save holds one, so it needs no revision of the defaults.
  state.glass = readGlass(saved.glass);
  state.hand = readHand(saved.hand);
  state.barCollapsed = saved.barCollapsed === true;
  // New on 2026-11-07, both on: a save from before holds neither, so no revision of the defaults is needed.
  state.tabPrice = saved.tabPrice !== false; state.tabIcon = saved.tabIcon !== false;
  state.phoneHistory = readPhoneHistory(saved.phoneHistory);
  state.phoneTape = readPhoneTape(saved.phoneTape);
  // New on 2026-12-22: a save from before holds neither, so no revision of the defaults is needed (the Tape of who was on it: dock.ts `keepOldTab`).
  state.phoneTapeTab = saved.phoneTapeTab === true;
  state.ladderLength = readLadderLength(saved.ladderLength);
  state.phoneFlow = readPhoneFlow(saved.phoneFlow);
  // New on 2026-12-24: a save from before holds none, and shows the statistics it chose, as it did.
  state.phoneStats = readPhoneStats(saved.phoneStats);
  // New on 2026-11-30, off: a save from before holds none, so no revision of the defaults is needed.
  state.takesLane = saved.takesLane === true;
  // New on 2026-12-23: in a save from before it other groups than a first visit's were chosen; everyone's cannot be told from that default.
  state.levelsPicked = typeof saved.levelsPicked === 'boolean' ? saved.levelsPicked : whoseKey(state.liqLevels) !== whoseKey(defaultLiqLevels());
  // New on 2026-12-10 and never shipped before it: a save holds none, so no revision of the defaults is needed.
  state.cellDetails = readCellDetails(saved.cellDetails);
  // New on 2026-12-18 and never shipped before it: a save holds none.
  state.liqLooks = readLiqLooks(saved.liqLooks);
  state.scriptBars = readScriptBars(saved.scriptBars, typeof window !== 'undefined' && isHandheldPhone());
  state.replay = null;
  return state;
}

/** Minimal observable store; listeners receive the set of keys changed in one microtask batch. */
export class Store {
  state: AppState;
  #listeners = new Set<Listener>();
  #pending = new Set<keyof AppState>();
  #scheduled = false;
  /** Set once another tab restored a backup (main.ts): this page's settings are from before it and are no longer written. */
  #saving = true;
  /**
   * The heat map chosen, where the page has no liquidation heat map to draw (every coin but BTC): that page's is the order book's whatever is asked for,
   * and the choice is kept and saved for BTC. Liquidations chosen on BTC used to open every other coin on a map without any heat (Karl, 2026-12-23).
   * On BTC itself a page saved with Skiron's maps waits the same way while no membership opens them (`offerSkiron`).
   */
  #layerOnBtc: Layer | null = null;
  #skiron = false;
  /** RTB: Footprint mode draws liquidity temporarily without changing the person's saved layer choice. */
  #rtbHeldLayer: Layer | null = null;
  #rtbTemporaryLayer = false;
  /** RTB: the person's saved layer choice, even while the mode draws another on this coin. */
  rtbLayerChoice(): Layer { return this.#rtbHeldLayer ?? this.#layerOnBtc ?? this.state.layer; }
  /** RTB: draw the mode's resting-order heat without updating the saved layer choice. */
  rtbDrawLayer(layer: Layer): void {
    if (this.#rtbHeldLayer === null) this.#rtbHeldLayer = this.#layerOnBtc ?? this.state.layer;
    this.#rtbTemporaryLayer = true;
    try { this.set({ layer }); } finally { this.#rtbTemporaryLayer = false; }
  }
  /** `liqMap`: whether this page has a liquidation heat map (liq-map.ts `liqMapHere`); its coin is the page's for its whole life. */
  constructor(state: AppState, private readonly liqMap = true) {
    this.state = state;
    if (!liqMap || state.layer === 'skiron') { this.#layerOnBtc = state.layer; state.layer = 'liquidity'; }
  }
  /** Skiron's hourly maps can be drawn here now, or no longer: what was chosen comes back, or the order book's stands in for it. */
  offerSkiron(on: boolean): void {
    if (on === this.#skiron) return;
    this.#skiron = on;
    // RTB: while the mode holds its temporary layer, an offer leaves what is drawn alone; the saved choice returns on leaving.
    if (this.#rtbHeldLayer === null && (this.#layerOnBtc ?? this.state.layer) === 'skiron') this.set({ layer: 'skiron' });
  }
  /** Whether they can be chosen here, beside the liquidation heat map. */
  get skironOffered(): boolean { return this.#skiron && this.liqMap; }
  /** The heat map this page draws where `layer` is chosen; the choice is kept where that is another. */
  #layerDrawn(layer: Layer): Layer {
    const here = layer === 'skiron' ? this.skironOffered : this.liqMap;
    this.#layerOnBtc = here ? null : layer;
    return here ? layer : 'liquidity';
  }
  stopSaving(): void { this.#saving = false; }
  get saving(): boolean { return this.#saving; }
  subscribe(listener: Listener): () => void { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  set(patch: Partial<AppState>): void {
    // The levels' setting is checked where it is written, not only where it is read back (Sol, review 2026-11-19): a patch with all three
    // kinds off, or a malformed one, becomes the free view, as a save of it would.
    if (patch.liqLevels) patch = { ...patch, liqLevels: readLiqLevels(patch.liqLevels) };
    // Other groups than before were chosen here, unless the write says they were not (the page's own, main.ts `giveGroups`).
    if (patch.liqLevels && patch.levelsPicked === undefined && whoseKey(patch.liqLevels) !== whoseKey(this.state.liqLevels)) patch = { ...patch, levelsPicked: true };
    if (patch.look) patch = { ...patch, look: readLook(patch.look, RTB_LEGACY_LOOK) }; // RTB: look patches validate against the RTB legacy fallback.
    if (patch.glass) patch = { ...patch, glass: readGlass(patch.glass) };
    if (patch.hand) patch = { ...patch, hand: readHand(patch.hand) };
    if (patch.layer) {
      // RTB: our mode's temporary draw keeps the saved layer; any other layer write is the person's choice and keeps it.
      if (!this.#rtbTemporaryLayer && this.#rtbHeldLayer !== null) this.#rtbHeldLayer = null;
      if (this.#rtbTemporaryLayer) { const here = patch.layer === 'skiron' ? this.skironOffered : this.liqMap; patch = { ...patch, layer: here ? patch.layer : 'liquidity' }; }
      else patch = { ...patch, layer: this.#layerDrawn(patch.layer) };
    }
    for (const key of Object.keys(patch) as (keyof AppState)[]) { (this.state as unknown as Record<string, unknown>)[key] = patch[key]; this.#pending.add(key); }
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      const changed = this.#pending; this.#pending = new Set();
      for (const listener of this.#listeners) listener(this.state, changed);
      if (this.#saving && [...changed].some(key => PERSISTED.includes(key))) {
        try { window.localStorage.setItem('hlm-app-v2', JSON.stringify(Object.fromEntries(PERSISTED.map(key => [key, key === 'layer' ? this.#rtbHeldLayer ?? this.#layerOnBtc ?? this.state.layer : this.state[key]])))); } catch { /* storage unavailable */ }
      }
    });
  }
}

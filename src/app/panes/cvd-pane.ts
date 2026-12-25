import { PALETTES, type Palette, paletteOf } from '../theme.ts';
import { el } from '../dom.ts';
import { helpButton } from '../help.ts';
import { clock, clockSeconds, price as fmtPrice, startOfDay } from '../format.ts';
import { measureInfoBox, paintInfoBox, type InfoLine } from '../infobox.ts';
import { emptyScopeMessage, kindOf, type Kind } from '../scope.ts';
import { isPhone, layoutMode, onLayoutMode } from '../device.ts';
import { GestureRecognizer, axisPinchScale, bindTouch, type GestureHandlers, type Pt } from '../touch.ts';
import { timeAxis } from '../time-axis.ts';
import { setHtml } from './lower-panes.ts';
import { flowIds, flowLoadIds, pinChoices, priceFlowId } from '../cvd/ids.ts';
import { explainMissing, noticeRows, type NoticeAction } from '../cvd/missing.ts';
import { buildFamilies } from '../cvd/families.ts';
import { flowWindow } from '../cvd/window.ts';
import { MAX_PINNED, rankingKey } from '../cvd/settings.ts';
import { venueLabel } from '../venues.ts';
import { selectRow, sizeRow, switchRow, numberRow, togglePanel, note, heading, type Panel } from '../ui.ts';
import { settingsIcon } from '../pane-tune.ts';
import { flowHistoryRows } from '../size-history/switch.ts';
import { COMMON_SIZES, SIZE_FLOOR_USD, SIZE_MAX_USD, sizeText } from '../sizes.ts';
import { currentCoin, scaledUsd, unscaledUsd } from '../coin.ts';
import { wrapText } from '../text-fit.ts';
import type { AppState, Store } from '../store.ts';
import type { Hub } from '../hub.ts';
import type { View } from '../view.ts';
import { Ranker } from '../cvd/rank.ts';
import { aggregateFamilies, buildModel, type CvdModel, type LaneLine } from '../cvd/model.ts';
import { SIZE_TFS, buildSizeModel, sizeTf, type SizeBars, type SizeModel } from '../cvd/sizes.ts';
import { FootprintData, type FootprintLoad } from './footprint.ts';
import { MAX_PROFILE_INSTRUMENTS, SIZE_EDGES } from '../../shared/footprint.ts';
import { PRINT_FLOOR_USD } from '../../shared/prints.ts';
import type { FlowLit, FlowPick } from '../size-history/chart-link.ts';
import { BANDS } from '../size-history/model.ts';
import { rowPick, stretchOf, type RowSource } from '../cvd/row-pick.ts';
import { rowNote } from '../cvd/row-note.ts';
import type { FlowTrack } from '../cvd/track.ts';
import { bandSlots, grossOf, moneyDots, perDot, trackSlots, type DotMarket, type RowSums } from '../cvd/row-sums.ts';
import { HEIGHT_MODES, locateRow, maxScroll, rowHeights, type RowLayout } from '../cvd/layout.ts';
import { CVD_SPANS, CVD_SPAN_MS, RANK_WINDOWS, rankWindowMs, type CvdSettings, type CvdSpan, type RankWindow } from '../cvd/settings.ts';
import { aggregateHover, aggregateLabel, flowWindows, heroLabel, labelHeight, rowHover, rowLabel, sizeRowHover, sizeRowLabel, windowName, type FlowCursor, type FlowWindows, type LabelLine } from '../cvd/text.ts';
import { inCoins, signedAmount, unitFloor, unitName, units, type Units } from '../units.ts';
import { PRICE_AXIS_W, columnAt, flowExtendHours, heroHeight, heroPoint, laneEnd, laneRange, niceTicks, pinchSpan, priceRange, sharedRange, spanOnPhone, type Range } from '../cvd/hero.ts';
import { laneColors, type LaneColors } from '../cvd/colors.ts';
import { PriceTrack, type PriceColumns } from '../cvd/price.ts';
import type { BurstEvent } from '../cvd/burst.ts';
import { burstSizeRows, panelSwitchRow } from '../sound/panel.ts';
import { CvdStrip } from './cvd-strip.ts';
import type { Print } from '../prints.ts';
import { t } from '../i18n.ts';
import { DRAG_MIN_PX, selects } from '../range/selection.ts';
import { drawVenueMark } from '../venue-marks.ts';
import type { RangeTool } from '../range/tool.ts';
import { pageNow, replaying, replayPace } from '../replay/clock.ts';
import { flowEndChange, type FlowEnd } from '../cvd/flash.ts';
import { FitGrid } from '../ui/fit-grid.ts';
import { pixelRatio, sharpens } from '../pixel-ratio.ts';
import { TradesView } from './trades-view.ts';
import type { PairFeed } from './trades-traders.ts';
import { linesView, type FlowView } from '../tns/model.ts';
import { buildTraderModel, everyoneNet, traderHeroLabel, traderHover, traderRanges, traderRowLabel, traderStep, traderTopLabel, type TraderModel } from '../cvd/traders.ts';
import type { TraderSplit } from '../cvd/settings.ts';
import { FlowSlotCache, flowEdge, makersSeen } from '../live-lanes.ts';
import type { LiveFlows } from '../live-flows.ts';

/** What the By trader view reads (set by the page, under the tiers only): its own reader of the live flows, and whether this browser may ask it. */
export interface TraderFeed { flows: LiveFlows; allowed: () => boolean; seePlus: (from: HTMLElement) => void }

const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif', MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const PAD = 6, LINE_H = 12;
/**
 * A pointer crosses the column all the time: it rests on a row this long, within so many px, before the first one lights its orders on the map. From
 * then on the next row lights at once, also after the pointer was on none for a moment (the top row, the price).
 */
const ROW_REST_MS = 150, ROW_REST_PX = 8, ROW_WARM_MS = 1_500;
/** How far the box may stand higher than it did without what it says of the map, where it has no room beside the pointer. */
const ROW_RAISE_PX = 12;
/** The label column: a third of the pane, within these limits. */
const GUTTER_MIN = 76, GUTTER_MAX = 120;
const MIN_ROW = 56, MIN_AGG = 92, PRICE_H = 44;
/** The shortest a venue row is on a phone: its label is three lines of 12 px. */
const PHONE_MIN_ROW = 60;
/** And a group's (By trader), whose label is three lines: nine of them stand under the chart of a phone 844 px tall without scrolling. */
const PHONE_TRADER_ROW = 42;
/** The least room the line that reads the chart out keeps beside the keys of a phone held sideways (px): with less, the keys take their short names. */
const READOUT_MIN = 150;
/** Flow is held a second at a time for at most this long (the ring holds a day and a half); a window reaching further back reads minutes there. */
const HISTORY_CAP_MS = 24 * 3_600_000;
/** Older flow (minutes) is asked from a boundary of this many ms before the window. */
const MINUTES_FROM_MS = 6 * 3_600_000;
const SPAN_LABELS: Record<CvdSpan, string> = { map: t('Map'), '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '24h': '24h' };

/** What the last frame drew, for the checks that look at the pane without reading its pixels. */
export interface CvdSnapshot { rows: string[]; scroll: number; maxScroll: number; heights: { agg: number; price: number; rows: number[] }; spanMs: number; columns: number; empty: string | null; gutter: number;
  /** Where the price strip's price comes from (an instrument's recorded seconds, or null for candle closes), how many of its columns are filled and how many different prices they hold, and when the flow began if the window reaches before it. */
  price: { id: string | null; filled: number; distinct: number }; since: number | null;
  /** The lines of the notice above the rows (why an exchange with flow is not shown), empty when every exchange is. */
  notice: string[];
  /** The x of the line drawn for the pointer of another pane (null when there is none), and the time the pointer of this one has shared. */
  sharedX: number | null; sharedTime: number | null;
  /** The Sizes view's rows as drawn (empty in the other views), and the bars' timeframe they were read from. */
  sizes: string[]; sizeTf: string | null;
  /** The By trader view as drawn (null in the others): the bars it was read from and each group's net over the window, Everyone first. */
  traders: { step: number; drawn: boolean; short: boolean; nets: [string, number][] } | null;
  /** The row whose orders the map lights, and what the map told of it. */
  row: { key: string; from: number; to: number; min: number; max: number; lit: FlowLit | null } | null }

const fit = (ctx: CanvasRenderingContext2D, text: string, width: number): string => {
  if (ctx.measureText(text).width <= width) return text;
  let end = text.length; while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > width) end--;
  return `${text.slice(0, end)}…`;
};

/**
 * The taker-flow column left of the map: the cumulative volume delta (buys at market minus sells at market) of every exchange, spot and
 * perpetual, with the exchanges ranked by volume and the labels on the left so nothing sits on the ends of the
 * lines. The numbers come from `cvd/model.ts` and the words from `cvd/text.ts`; this class is the canvas, the pointer and the controls.
 */
/** How long a line end's flash lasts (ms). */
const FLASH_LIFE_MS = 750;

export class CvdPane {
  readonly root = el('section', { class: 'pane cvd' });
  readonly controls = el('div', { class: 'pane-head' });
  #wrap = el('div', { class: 'cvd-wrap' });
  /** Says why an exchange that has flow is not among the rows (the filter, a switched-off chip, the row limit...), with a button to undo it. */
  #notice = el('div', { class: 'cvd-notice', role: 'status', hidden: true });
  #noticeKey = ''; #noticeRows: string[] = [];
  #canvas = document.createElement('canvas');
  #ctx: CanvasRenderingContext2D;
  /**
   * Another pane's pointer, a line across the column, on a canvas of its own over the lines: a pointer moving over the map moves the line
   * alone (`syncHover`), where it drew the whole column again at every pixel (Research_Findings.md).
   */
  #lineCanvas = document.createElement('canvas');
  #lineCtx: CanvasRenderingContext2D;
  /**
   * The flashes at the lines' ends (Karl, 2026-10-17): each line's end as it last stood (`cvd/flash.ts`), and the flashes its changes started,
   * drawn on a canvas of their own over the lines so a flash animates without the column being drawn again; whether the window drawn ends
   * at the live edge (only there do they flash), and the frame or, with reduced motion, the timer that draws them next.
   */
  #flashCanvas = el('canvas', { class: 'cvd-flash', ariaHidden: 'true' });
  #flashCtx: CanvasRenderingContext2D;
  #ends = new Map<string, FlowEnd>();
  #flashes: { x: number; y: number; k: number; color: string; at: number }[] = [];
  #atLive = false;
  #flashFrame = 0; #flashTimer = 0;
  /** A change large enough to be seen across the page (window CSS px, signed USD): the glass sends a wave from there (set by the page). */
  onLargeFlow: (x: number, y: number, usd: number) => void = () => {};
  #w = 0; #h = 0; #dpr = 1; #frame = 0;
  #palette: Palette = PALETTES.light!;
  #ranker = new Ranker();
  /** How many markets' history was still on its way when the rows were last put in order, and whether that order was ever made of all of it. */
  #rankWaits = 0;
  #rankWhole = false;
  #price = new PriceTrack();
  #priceFor = ''; #priceAt = 0; #priceLoading = false;
  /** The window the phone's chart drew, as its legend names it: the span's own name, or how long the flow it fitted to is ("6M"). */
  #windowName = '1h';
  /** The windows the desktop column's labels and boxes name (cvd/text.ts `flowWindows`), as the last frame drew them. */
  #windows: FlowWindows | null = null;
  /** The same windows for the By size view's rows, whose ranking figures are read from minute bars, not from the seconds the page holds. */
  #sizeWindows: FlowWindows | null = null;
  /** Whether the gutter writes its figures without their unit, and the gutter, unit and coin that was decided for (`#bareFor`). */
  #bare = false; #bareKey = '';
  /** The newest price the phone's chart drew (its legend names it), NaN when it drew none; and the ranges its lines were drawn over, for the dots of a cursor. */
  #priceNow = NaN;
  #heroGeo: { inner: { y: number; h: number }; spot: Range | null; perp: Range | null; price: Range | null } | null = null;
  /** The price strip's columns and the instrument whose recorded seconds gave them (null: candle closes and marks), as the last model was built. */
  #priceCols: PriceColumns | null = null; #priceId: string | null = null;
  /** When the flow began, if the window starts before it (shown as a note on the aggregate row). */
  #since: number | null = null;
  /** The window starts before the flow because the source keeps no older flow (not because recording began then). */
  #sinceHeld = false;
  /** Fixed spans for which this phone visit has already asked the source for older recorded flow (`extendFlow`): asked once per span. */
  #flowAsked = new Set<CvdSpan>();
  #model: CvdModel | null = null; #modelKey = '';
  /**
   * The units the lines and labels were last drawn in (units.ts), and a dollar in them at the newest price (`unitFloor`: the floor that keeps
   * a nearly flat line from being blown up into noise, so it looks the same in either units).
   */
  #unitsDrawn: Units = units(); #floor = 1;
  #layout: RowLayout | null = null;
  #scroll = 0;
  #hover: { x: number; y: number } | null = null;
  /**
   * The row the pointer rests on, whose orders the map lights (cvd/row-pick.ts), and what the map says of them: the mouse's and the pen's, never a
   * finger's. `#beside`: the map shows none of the column's window. `#moving`: a drag is under way, which is no pointing.
   */
  #pointed: FlowPick | null = null; #lit: FlowLit | null = null; #beside = false; #moving = false;
  #rest: { key: string; x: number; y: number; at: number } | null = null; #restTimer = 0; #warmUntil = -Infinity;
  #sizeIds: readonly string[] = [];
  /** The bars the By size rows are drawn from, as their lines were last made. */
  #sizeShown: { kinds: SizeBars[]; tfMs: number; version: string } | null = null;
  /** The size the row pointed at is of; null: it is of every size, and added up from its markets' flow. */
  #band: number | null = null;
  #sums: { key: string; start: number; sums: RowSums } | null = null;
  /** What the row pointed at bought and sold, as about so many dots (cvd/row-sums.ts): the same object for a few seconds, or for as long as nothing of it changed. */
  rowSums(pick: FlowPick, count: (priceAt: (t: number) => number) => number): RowSums | null {
    const at = pick.row, band = this.#band, shown = this.#sizeShown;
    if (!at || pick !== this.#pointed || (band !== null && !shown?.kinds.length)) return null;
    const series = this.#priceId ? this.hub.flow.track(this.#priceId) : undefined, priceAt = (t: number): number => { const v = series ? series.priceAt(Math.floor(t / 1000)) : NaN; return v === v ? v : this.#price.at(t); };
    const dots = count(priceAt), key = `${at.key}|${band === null ? `${this.hub.flow.loads}|${Math.floor(at.end / 60_000)}` : `${shown!.version}|${shown!.tfMs}|${Math.floor(at.end / shown!.tfMs)}`}|${Math.floor(at.start / 60_000)}|${perDot(1e9, dots)}`;
    if (this.#sums?.key === key) return this.#sums.sums;
    const { start, end } = at, tracks = pick.ids.map(id => ({ id, track: this.hub.flow.track(id) })).filter((m): m is { id: string; track: FlowTrack } => m.track !== undefined);
    const { slots, over } = band === null ? { slots: trackSlots(tracks.map(m => m.track), Math.max(60_000, Math.ceil((end - start) / 1_000 / 60_000) * 60_000), start, end), over: null } : bandSlots(shown!.kinds, shown!.tfMs, band, start, end, scaledUsd, replaying());
    const gross = grossOf(slots), per = perDot(gross, dots), sec = (ms: number): number => Math.floor(ms / 1000) - 1, was = this.#sums;
    // The recording's newest seconds change the bars many times a minute: the same row with the same money in it keeps its dots.
    if (was && was.key.startsWith(`${at.key}|`) && was.sums.per === per && Math.abs(was.sums.gross - gross) < per && was.start === Math.floor(start / 60_000)) { this.#sums = { ...was, key }; return was.sums; }
    let made: readonly Print[] | null = null;
    const markets: DotMarket[] = tracks.map(({ id, track }) => ({ id, traded: (a, b) => track.cumGross(track.settled(sec(b))) - track.cumGross(track.settled(sec(a))), priceAt: t => track.priceAt(Math.floor(t / 1000)) }));
    this.#sums = { key, start: Math.floor(start / 60_000), sums: { gross, over, per, priceAt, dots: () => made ??= moneyDots(slots, per, markets.length ? markets : [{ id: pick.ids[0] ?? '', traded: () => 1, priceAt }], start, end) } };
    return this.#sums.sums;
  }
  /** Another row is pointed at, or none (set by the page). */
  onPick: (() => void) | null = null;
  get pick(): FlowPick | null { return this.#pointed; }
  /** A row's orders are on the map, this one's or the last one's while this one is read (set by the page). */
  rowLit = false;
  /** The stretch lit, for the map to shade while it shows more than that. */
  get bar(): { from: number; to: number; held: boolean } | null {
    const at = this.#pointed?.row, { t0, t1 } = this.view, slack = Math.max(2_000, 0.005 * (t1 - t0)); // it is drawn once a second, the map more often
    return at && this.rowLit && (at.start > t0 + slack || at.end < Math.min(t1, pageNow()) - slack) ? { from: at.start, to: at.end, held: false } : null;
  }
  /** What the map shows of the row: said in its box. */
  said(pick: FlowPick, lit: FlowLit): void { if (pick === this.#pointed) { this.#lit = lit; this.invalidate(); } }
  /**
   * A finger on a phone (`bindTouch`): where it scrubs now (a drag across the lines, or a press held and moved), and the moment a tap or a hold
   * pinned (it stays until the next tap, and moves left with the lines as time passes). What it points at is read out under the header.
   */
  #scrub: { x: number; y: number } | null = null; #pin: { t: number; y: number } | null = null;
  #readout = el('span', { class: 'readout' });
  /** The header's layout (ui/fit-grid.ts). */
  #fit: FitGrid | null = null;
  /** A fling after a vertical drag (the frame running it), and the finger separation a pinch counts its steps from. */
  #fling = 0; #pinchBase = 0;
  /** The Range tool (set by the page): a sideways drag across the lines selects that stretch of time. */
  range: RangeTool | null = null;
  #gutter = GUTTER_MIN;
  /** The window the last frame drew, for `followMap`. */
  #drawn: { t0: number; t1: number } | null = null;
  #empty: string | null = null;
  /** Where the plot was drawn, and where the line for another pane's pointer was (null: none), so a pointer elsewhere redraws only when that line moves. */
  #plot = { x: 0, w: 0 }; #sharedX: number | null = null;
  /** The price strip's scale as last drawn (its prices from `lo` to `hi` over its inner `y`, `h`), and the height of the order book's row's line in it. */
  #priceScale: { lo: number; hi: number; y: number; h: number } | null = null; #bookY: number | null = null;
  #spanButtons = new Map<CvdSpan, HTMLButtonElement>();
  #spanSelect = el('select', { class: 'cvd-span-select', ariaLabel: t('Time span') });
  #gear = el('button', { type: 'button', class: 'icon-btn cvd-gear', ariaLabel: t('Settings'), tip: t('How the column ranks and draws the exchanges.') });
  /** The column's views, a tab each in the header's name (the flow by venue, by size and by trader, and the Tape); a phone's Flow tab shows the first three (`phoneView`). */
  #viewTabs = new Map<FlowView, HTMLButtonElement>();
  #helpFlow = helpButton('cvd'); #helpTrades = helpButton('trades'); #helpSizes = helpButton('cvdSizes'); #helpTraders = helpButton('cvdTraders');
  /** The By trader view (cvd/traders.ts): its reader, the bars kept between frames, what the last frame drew, and the row of keys under the header. */
  #traders: TraderFeed | null = null;
  readonly #traderSlots = new FlowSlotCache();
  #traderModel: TraderModel | null = null; #traderKey = ''; #tradersRead = false;
  #splitButtons = new Map<TraderSplit, HTMLButtonElement>();
  #splitBar = el('div', { class: 'cvd-split', hidden: true });
  #plusLink = el('button', { type: 'button', class: 'pos-plus-link', textContent: t('See what Plus adds'), hidden: true, onclick: () => { this.#traders?.seePlus(this.#plusLink); } });
  /**
   * The Sizes view's bars (cvd/sizes.ts): for each timeframe asked, the bars without rows of the spot and of the perpetual markets of the
   * ALL VENUES lines (their order statistics are the only place sizes are kept). The last few timeframes are kept, so a span chosen again
   * draws at once and a window whose timeframe changed is drawn from the one before until the new bars cover it.
   */
  #sizeBars = new Map<string, { spot: FootprintData; perp: FootprintData }>();
  /** The minutes of the ranking window the rows' figures are read from, where the bars drawn are not those (another timeframe, or a window behind now). */
  #rankBars = { spot: new FootprintData(true), perp: new FootprintData(true) };
  #sizeTf: string | null = null; #sizeShownTf: string | null = null;
  #sizeModel: SizeModel | null = null; #sizeKey = '';
  readonly #sizeLoad: FootprintLoad = (inst, tf, from, to, rows, lines, budget, venues, sums) => this.hub.footprint(inst, tf, from, to, rows, lines, budget, venues, sums);
  /** The source has more than it answered (a membership's older history): the sizes are asked for again. */
  olderChanged(): void { for (const pair of [...this.#sizeBars.values(), this.#rankBars]) { pair.spot.forget(); pair.perp.forget(); } this.invalidate(); }
  /** Hours of the recorded history over [from, to) came in late: their sizes are asked for again, and drawn as held until then. */
  lateHours(from: number, to: number): void { for (const pair of [...this.#sizeBars.values(), this.#rankBars]) { pair.spot.again(from, to); pair.perp.again(from, to); } this.invalidate(); }
  /** The span buttons' cell, which only the flow view has. */
  #cells: HTMLElement | null = null;
  #shownView: FlowView | null = null;
  /** Trades, the column's second view (blocks of time or each order; set up in the constructor). */
  readonly trades: TradesView;
  /** Whether the column is covered by another tab (a phone shows one tab at a time by its stylesheet, never by `hidden`; set by the page). */
  covered: () => boolean = () => false;
  /**
   * On a phone, the view its tab asks for (the Flow tab the lines its three keys choose, `phoneFlow`; the Tape tab the list), the saved view left
   * alone for the desktop; null elsewhere (set by the page).
   */
  phoneView: () => FlowView | null = () => null;
  /** The column was shown or hidden, or its view changed: what wants the tape (Trades) is weighed again (set by the page). */
  onVisibility: () => void = () => {};
  /** Bursts the alert engine has seen, drawn as markers on their rows (set from outside; newest last). */
  events: readonly BurstEvent[] = [];
  #timer = 0;
  /** What the pane listens to besides its own elements: let go of at `dispose`. */
  #off: (() => unknown)[] = [];
  /** The rows of dots above the exchanges, and the settings panel while it is open (so the controls that depend on each other can be redrawn). */
  #strip: CvdStrip; #panel: Panel | null = null;
  /** What the ranking was last made from: a change to the strip's own settings leaves the rows where they are. */
  #rankingKey: string;

  constructor(host: HTMLElement, private store: Store, private hub: Hub, private view: View) {
    this.#strip = new CvdStrip(store, hub); this.#rankingKey = rankingKey(store.state.cvd);
    this.trades = new TradesView(store);
    this.root.append(this.controls, this.#splitBar, this.#strip.root, this.#notice, this.#wrap, this.trades.root);
    this.#lineCanvas.className = 'cvd-line';
    this.#wrap.append(this.#canvas, this.#lineCanvas, this.#flashCanvas);
    host.append(this.root);
    this.#ctx = this.#canvas.getContext('2d')!; this.#lineCtx = this.#lineCanvas.getContext('2d')!; this.#flashCtx = this.#flashCanvas.getContext('2d')!;
    new ResizeObserver(() => this.#resize()).observe(this.#wrap);
    sharpens({ resize: () => this.#sizeCanvases(), paint: () => { if (this.#flowOn()) { this.#render(); this.#flashNow(); } } });
    this.#buildControls();
    // The layout shows and hides the column (its switch, a fold, the phone's tabs): the view shown follows, so a list out of sight draws nothing.
    const shown = new MutationObserver(() => this.viewChanged()), sized = new ResizeObserver(() => this.#fitName());
    shown.observe(this.root, { attributes: true, attributeFilter: ['hidden'] }); sized.observe(this.root);
    this.#off.push(() => shown.disconnect(), () => sized.disconnect(), () => this.trades.dispose());
    // The name's width changes with the font once it has loaded.
    void document.fonts?.ready.then(() => this.#fitName());
    this.viewChanged();
    this.#bindInput();
    // The price's marks are kept while the column is out of sight too (a phone shows it only on its own tab): minutes spent on another tab
    // would otherwise be a straight line between two candle closes when the price comes to be drawn.
    this.#off.push(this.store.subscribe((state, changed) => { if (changed.has('mark') && state.mark.price > 0 && !replaying()) this.#price.add(Date.now(), state.mark.price); }));
    // A tablet turned over changes arrangement, and the span the chips mark with it (a phone's map span reads as an hour).
    this.#off.push(onLayoutMode(() => { this.viewChanged(); this.#syncControls(); this.invalidate(); }));
    // Redraw when on-demand older flow starts or finishes loading on a phone (clears "Loading older flow…" even when nothing new landed).
    if (this.hub.source.onFlowReach) this.#off.push(this.hub.source.onFlowReach(() => this.invalidate()));
    // The window moves on by itself (and a venue can go quiet without sending anything), so the column redraws once a second while it is on screen.
    this.#timer = window.setInterval(() => { if (this.#flowOn() && !document.hidden) { this.invalidate(); this.#strip.refresh(); } }, 1000);
  }

  /**
   * The name's tabs in full while the pane's tools still fit on the name's line beside them, else short (a language's short form): measured,
   * since the line's other keys and the language set what fits. Only the header changes, so the pane's width (what calls this) does not.
   */
  #fitName(): void {
    if (this.root.hidden) return;
    const name = this.controls.querySelector<HTMLElement>(':scope > .cvd-views'), tools = this.controls.querySelector<HTMLElement>(':scope > .pane-tools');
    if (!name) return;
    // A phone's Flow tab keeps three keys (By venue | By size | By trader) that share the row by the length of their words: every name whole
    // inside its key, else the short ones (Venue | Size | Trader), else those a little smaller. Measured, never chosen by language (Italian's
    // "Per dimensione" ran past its key at 320 px, 2026-12-04). Held sideways a key is as wide as its words and the readout has what is left of
    // the row, so there its room is what is measured.
    if (isPhone()) {
      const sideways = layoutMode() === 'phone-landscape', tabs = [...name.querySelectorAll<HTMLElement>('.cvd-view')];
      const cut = (word: '.long' | '.short'): boolean => sideways && !this.#readout.hidden && this.#readout.clientWidth < READOUT_MIN || tabs.some(tab => {
        const text = tab.querySelector<HTMLElement>(word);
        if (!text || tab.offsetWidth === 0) return false;
        const style = getComputedStyle(tab), room = tab.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return text.getBoundingClientRect().width > room + 0.5;
      });
      this.root.classList.remove('narrow', 'narrower');
      if (!cut('.long')) return;
      this.root.classList.add('narrow');
      this.root.classList.toggle('narrower', cut('.short'));
      return;
    }
    if (!tools) return;
    // Every label in full, then short (Venue, Size, Tape), then tighter, then the header may wrap. Each step is
    // taken only while the pane's tools still fall to a second line or the header runs out of its width.
    const fits = (): boolean => tools.offsetTop <= name.offsetTop + name.offsetHeight / 2 && this.controls.scrollWidth <= this.controls.clientWidth + 1;
    this.root.classList.remove('narrow', 'narrower');
    if (fits()) return;
    this.root.classList.add('narrow');
    if (fits()) return;
    this.root.classList.add('narrower');
  }
  /** The view the column shows: the saved one, or a phone's tab's (`phoneView`). */
  #view(): FlowView { const view = this.phoneView() ?? this.store.state.flowView; return view === 'traders' && !this.#traders ? 'flow' : view; }
  /** The By trader view is there from now on, with its tab (never without the tiers: nothing of it is asked for or shown then). */
  setTraders(feed: PairFeed): void {
    this.#traders = feed; this.#viewTabs.get('traders')!.hidden = false; this.trades.setTraders(feed);
    feed.flows.subscribe(() => { if (this.#view() === 'traders') this.invalidate(); });
    this.viewChanged(); this.#fitName();
  }
  get activeView(): FlowView { return this.#view(); }
  /**
   * Whether the flow lines are on screen: the column shown and not covered by another of a phone's tabs, in the flow view. Every drawing of
   * the lines and the dot rows waits on it (a phone keeps the column in the page for its Tape tab even with the column switched off).
   */
  #flowOn(): boolean { return !this.root.hidden && !this.covered() && linesView(this.#view()); }
  /**
   * The view changed (the tabs, a layout, a phone turned into a desktop) or the column was shown or hidden: the lines, the notice and the dot
   * rows show in the flow view, Trades in its own; the header's span buttons, settings and help follow the view.
   */
  viewChanged(): void {
    this.#placeSplit();
    // The flow lines show in three views: by exchange, by order size and by trader, with a top row, the price and the span chips in each.
    const view = this.#view(), flow = linesView(view), visible = !this.root.hidden && !this.covered();
    for (const [id, tab] of this.#viewTabs) { const on = id === view; tab.classList.toggle('on', on); tab.setAttribute('aria-pressed', String(on)); }
    // Each list shown only while it is the view and the column is on screen (a folded or closed column draws nothing and wants no tape).
    this.trades.setShown(visible && view === 'trades');
    this.onVisibility();
    if (view === this.#shownView) { this.#fitName(); if (flow && visible) this.invalidate(); return; }
    this.#shownView = view;
    // Leaving the Sizes view lets its timeframe go (review 2026-11-25): back on it, the window chooses one afresh.
    if (view !== 'sizes') this.#sizeTf = null;
    // The view on the pane itself, for the stylesheet (a phone gives Trades' header one row of keys, the Flow view two).
    this.root.dataset.view = view;
    this.#panel?.close(); this.#panel = null;
    this.#wrap.hidden = !flow; this.#readout.hidden = !flow; this.#helpFlow.hidden = view !== 'flow'; this.#helpSizes.hidden = view !== 'sizes'; this.#helpTraders.hidden = view !== 'traders'; this.#helpTrades.hidden = flow;
    this.#splitBar.hidden = view !== 'traders';
    if (view !== 'traders' || !visible) this.#pauseTraders();
    if (this.#cells) this.#cells.hidden = !flow;
    this.#gear.dataset.tip = view === 'flow' ? t('How the column ranks and draws the exchanges.') : view === 'sizes' ? t('How the column draws the order sizes, and its dot rows.') : t('Tape settings: what a row is, the smallest order, the side.');
    // The notice is the Flow view's (it says why an exchange is not a row): hidden in the others, and said again when it comes back (its words
    // may have changed meanwhile).
    if (view !== 'flow') this.#notice.hidden = true;
    this.#noticeKey = '';
    // The dot rows count every exchange's orders: over Hyperliquid's groups they would be another market's figures.
    this.#strip.covered = !flow || view === 'traders'; this.#strip.refresh();
    if (flow) { this.#sharedX = null; this.#paintSharedLine(); this.invalidate(); }
    this.#fitName();
  }

  /**
   * Where the By trader view's keys stand: its groups in a row under the column's header, on a phone inside the header, over the line that reads the
   * chart out, which stays beside the chart; and the way to Plus at the end of that row, on a phone under the words in the rows' room (`#render`
   * sets its height). The view has no use for the gear (its one choice is in sight), whose place a phone keeps empty (mobile.css), so that the
   * three views' keys do not move under the finger.
   */
  #placeSplit(): void {
    const phone = isPhone(), home = phone ? this.#wrap : this.#splitBar, idle = this.#view() === 'traders' && !phone;
    if ((this.#splitBar.parentElement === this.controls) !== phone) { if (phone) this.#readout.before(this.#splitBar); else this.controls.after(this.#splitBar); }
    if (this.#plusLink.parentElement !== home) { this.#plusLink.style.top = ''; home.append(this.#plusLink); }
    if (this.#gear.hidden !== idle) this.#gear.hidden = idle;
  }

  get header(): HTMLElement { return this.controls; }
  /** The span the column draws: the setting, except that a phone's Flow view fills the area with no map to follow, so the map's span reads as an hour there. */
  #span(): CvdSpan { const span = this.store.state.cvd.span; return isPhone() ? spanOnPhone(span) : span; }
  /** Its settings, as its gear opens them: the Tape list's while that view shows, else the column's (a phone's Settings sheet opens them too). */
  openSettings(): void {
    if (this.#view() === 'trades') { this.trades.openSettings(this.#gear); return; }
    this.#panel = togglePanel(this.#gear, { title: t('Flow column'), width: 380, align: 'left', onClose: () => { this.#panel = null; } }, (_tools, body) => this.#buildSettings(body));
  }

  setPalette(name: string): void {
    this.#palette = paletteOf(name); this.#strip.setPalette(this.#palette); this.trades.setPalette(this.#palette);
    // A theme's frame changes the buttons' padding and borders, and so what fits beside the name.
    this.#fitName();
    // The readout and the chips under the header speak in the lines' colours.
    const colors = laneColors(this.#palette); this.root.style.setProperty('--cvd-spot', colors.spot); this.root.style.setProperty('--cvd-perp', colors.perp);
    this.invalidate();
  }
  invalidate(): void { if (!this.#frame) this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#render(); }); }
  /**
   * The map's view changed (it does on every frame while it follows the market, and while the pointer moves over it): with the Map span the column
   * follows it, but only redraws when the window has moved by a pixel of its own plot, so a hover on the map costs the column nothing.
   */
  followMap(): void {
    if (this.#span() !== 'map' || !this.#flowOn()) return;
    const drawn = this.#drawn, pixel = (this.view.t1 - this.view.t0) / Math.max(1, this.#model?.columns ?? 200);
    if (drawn && Math.abs(this.view.t0 - drawn.t0) < pixel && Math.abs(this.view.t1 - drawn.t1) < pixel) return;
    this.invalidate();
  }
  /**
   * The pointer of another pane moved (the map, or one of the panes under it): the column draws a vertical line at the same moment, and
   * redraws only when that line would move to another pixel (or appear, or go).
   */
  /**
   * The order book's row under the pointer changed (`bookHover`): the price strip draws a line at its price, and the column redraws only when
   * that line would move to another pixel (or appear, or go). The flow rows have no price to show it on.
   */
  syncBookHover(): void {
    const y = this.#bookLineY();
    if (y === this.#bookY) return;
    this.#bookY = y; this.invalidate();
  }
  /** The height of the line for the book's row in the price strip as last drawn, or null when there is none or its price is out of the strip's range. */
  #bookLineY(): number | null {
    const b = this.store.state.bookHover, s = this.#priceScale;
    if (!b || !s || !(s.hi > s.lo) || replaying()) return null;
    const price = b.lo + b.step / 2;
    return price < s.lo || price > s.hi ? null : Math.round(s.y + s.h - (price - s.lo) / (s.hi - s.lo) * s.h);
  }
  syncHover(): void {
    const x = this.#sharedLineX();
    if (x === this.#sharedX) return;
    this.#sharedX = x; this.#paintSharedLine();
  }
  /** The line for another pane's pointer at `#sharedX` (none while it is null), on its own canvas. */
  #paintSharedLine(): void {
    const ctx = this.#lineCtx, x = this.#sharedX;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.#lineCanvas.width, this.#lineCanvas.height);
    if (x === null || !this.#flowOn() || this.#w < 60 || this.#h < 60) return;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.strokeStyle = this.#palette.muted; ctx.lineWidth = 1; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, this.#h); ctx.stroke(); ctx.globalAlpha = 1;
  }
  /** The x of the line for another pane's pointer in the plot as last drawn, or null when it points at no moment this column shows. */
  #sharedLineX(): number | null {
    const hv = this.store.state.hover, m = this.#model;
    if (!hv || hv.source === 'cvd' || !m || !(m.t1 > m.t0) || hv.t < m.t0 || hv.t > m.t1) return null;
    return Math.round(this.#plot.x + (hv.t - m.t0) / (m.t1 - m.t0) * this.#plot.w);
  }
  /** Tell the other panes which moment the pointer is on (their own lines follow it), once per column; and take it back when the pointer goes. */
  #shareTime(x: number | null): void {
    const m = this.#model, hover = this.store.state.hover;
    if (x === null || !m || x < this.#plot.x || x > this.#plot.x + this.#plot.w) { if (hover?.source === 'cvd') this.store.set({ hover: null }); return; }
    const col = Math.max(0, Math.min(m.columns - 1, Math.floor((x - this.#plot.x) / this.#plot.w * m.columns))), time = m.t0 + (col + 0.5) / m.columns * (m.t1 - m.t0);
    if (hover?.source === 'cvd' && hover.t === time) return;
    this.store.set({ hover: { t: time, price: null, y: 0, source: 'cvd' } });
  }

  /** The settings changed (or the person asked for a fresh ranking). */
  refresh(): void { this.#ranker.reset(); this.#syncControls(); this.#modelKey = ''; this.invalidate(); if (this.#flowOn()) this.#strip.refresh(); this.trades.redraw(); }
  /** The column's settings changed: the ranking starts afresh unless only the dot rows' own were touched, which do not move the exchanges. */
  settingsChanged(): void {
    const key = rankingKey(this.store.state.cvd);
    if (key !== this.#rankingKey) { this.#rankingKey = key; this.refresh(); return; }
    this.#syncControls(); this.invalidate(); if (this.#flowOn()) this.#strip.refresh();
  }
  /** Trades that printed just now, for the blink of the dot rows. */
  flash(prints: readonly Print[]): void { this.#strip.flash(prints); }
  dispose(): void { window.clearInterval(this.#timer); window.clearTimeout(this.#restTimer); this.#point(null); window.clearTimeout(this.#flashTimer); this.#stopFling(); for (const off of this.#off) off(); this.#off = []; this.#strip.dispose(); this.#fit?.disconnect(); }

  /** What the last frame drew. */
  get snapshot(): CvdSnapshot {
    const layout = this.#layout, model = this.#model;
    return { rows: model?.rows.map(r => r.key) ?? [], scroll: this.#scroll, maxScroll: layout ? maxScroll(layout, this.#h) : 0, heights: layout ? { agg: layout.agg, price: layout.price, rows: layout.rows } : { agg: 0, price: 0, rows: [] },
      spanMs: model ? model.t1 - model.t0 : 0, columns: model?.columns ?? 0, empty: this.#empty, gutter: this.#gutter, price: this.#priceStats(), since: this.#since, notice: this.#noticeRows, sharedX: this.#sharedX, sharedTime: this.store.state.hover?.source === 'cvd' ? this.store.state.hover.t : null,
      traders: this.#view() === 'traders' && this.#traderModel ? { step: this.#traderModel.step, drawn: this.#traderModel.drawn, short: this.#traderModel.short, nets: [this.#traderModel.everyone, ...this.#traderModel.rows].map((r): [string, number] => [r.key, r.lane.delta]) } : null,
      sizes: this.#view() === 'sizes' ? this.#sizeModel?.rows.map(r => r.key) ?? [] : [], sizeTf: this.#view() === 'sizes' ? this.#sizeShownTf : null,
      row: this.#pointed?.row ? { key: this.#pointed.row.key, from: this.#pointed.row.start, to: this.#pointed.row.end, min: this.#pointed.min, max: this.#pointed.max, lit: this.#lit } : null };
  }
  get model(): CvdModel | null { return this.#model; }
  /** What the dot rows last drew. */
  get strip(): CvdStrip { return this.#strip; }
  #priceStats(): { id: string | null; filled: number; distinct: number } {
    const last = this.#priceCols?.last, seen = new Set<number>();
    if (last) for (const v of last) if (v === v) seen.add(v);
    return { id: this.#priceId, filled: last ? last.reduce((n, v) => n + (v === v ? 1 : 0), 0) : 0, distinct: seen.size };
  }

  // ---- controls -------------------------------------------------------------------------------------------------------------------

  #buildControls(): void {
    const seg = el('div', { class: 'seg cvd-seg' });
    for (const span of CVD_SPANS) {
      const button = el('button', { type: 'button', textContent: SPAN_LABELS[span], tip: span === 'map' ? t("Follow the map's time span") : t('Show the last {span}', { span: SPAN_LABELS[span] }), onclick: () => this.#set({ span }) });
      button.dataset.span = span;
      this.#spanButtons.set(span, button); seg.append(button);
      this.#spanSelect.append(new Option(span === 'map' ? t('Map span') : SPAN_LABELS[span], span));
    }
    this.#spanSelect.onchange = () => this.#set({ span: this.#spanSelect.value as CvdSpan });
    this.#gear.innerHTML = settingsIcon(15);
    this.#gear.onclick = () => this.openSettings();
    // The span buttons are the header's one cell (ui/fit-grid.ts): on the title's line when they fit there, a whole row under it when not.
    seg.dataset.fit = 'row';
    const cells = el('div', {}, seg);
    this.#cells = seg;
    // The pane's name is its views' tabs (Karl, 2026-11-12: the flow column holds what traded, a view at a time); the strong keeps the name's
    // place in the header (the layout puts the pane's tools after it).
    const views: [FlowView, string, string, string][] = [
      ['flow', t('By venue'), t('Venue'), t('Taker flow: cumulative volume delta (market buys minus market sells) per exchange, spot and perpetual. Biggest exchanges first; the top row adds them all.')],
      // Karl, 2026-11-25: the venues' rows replaced by sizes of market orders, a view of its own (a key on the folded column's strip too); since
      // 2026-12-04 beside the exchanges' (Karl: the two are the same flow broken down two ways), the Tape after them.
      ['sizes', t('By size'), t('Size'), t('By size: taker flow by market order size. A row for each of the Flow history\'s six sizes, from under $25K to $5M and over, each with its spot and perpetual cumulative volume delta; the top row adds them all.')],
      // Karl, 2026-12-22: who bought and sold, beside where and how large.
      ['traders', t('By trader'), t('Trader'), t('By trader: what groups of traders bought less what they sold at market on Hyperliquid BTC, by all-time profit or by account size.')],
      ['trades', t('Tape'), t('Tape'), t('Tape: what was bought and sold at market, each order (by default, a burst of them one row) or a block of time per row, newest on top, with the markets it came from and its largest orders.')],
    ];
    const name = el('strong', { class: 'seg cvd-views', role: 'group', ariaLabel: t('Flow column view') }, ...views.map(([id, long, short, tip]) => {
      const tab = el('button', { type: 'button', class: 'cvd-view', tip, ariaLabel: long, onclick: () => this.#pick(id) },
        el('span', { class: 'long', textContent: long }), el('span', { class: 'short', textContent: short, ariaHidden: 'true' }));
      tab.dataset.view = id; tab.hidden = id === 'traders'; this.#viewTabs.set(id, tab);
      return tab;
    }));
    // A phone's Tape is a tab of its own, whose own row says its name (trades-view.ts), so this header is not shown there; its Flow tab keeps the other three
    // in sight (Karl, 2026-11-29: Sizes, as it was named, was in no menu he could find; 2026-12-23: By trader too, one tap away in every arrangement).
    this.controls.append(name, cells, this.#spanSelect, this.#gear, this.#helpFlow, this.#helpSizes, this.#helpTraders, this.#helpTrades, this.#readout);
    const splits: [TraderSplit, string, string][] = [
      ['sides', t('+PnL | −PnL'), t('Traders whose all-time profit is above zero, and those below')],
      ['pnl', t('PnL groups'), t('Eight groups by all-time profit, from the largest winners to the largest losers')],
      ['size', t('Account size'), t('Eight groups by account size, from the largest to the smallest')],
    ];
    this.#splitBar.append(el('div', { class: 'seg', role: 'group', ariaLabel: t('Trader groups') }, ...splits.map(([id, label, tip]) => {
      const key = el('button', { type: 'button', textContent: label, tip, onclick: () => { this.#scroll = 0; this.#set({ traders: id }); } });
      this.#splitButtons.set(id, key); return key;
    })), this.#plusLink);
    this.#fit = new FitGrid(this.controls, cells, this.root);
    this.#syncControls();
  }
  /** A view's tab pressed: the column's view, or on a phone the Flow tab's (`phoneFlow`: the Tape is a tab of its own there). */
  #pick(id: FlowView): void {
    if (!isPhone()) { if (this.store.state.flowView !== id) this.store.set({ flowView: id }); return; }
    if (id !== 'trades' && this.store.state.phoneFlow !== id) this.store.set({ phoneFlow: id });
  }
  #syncControls(): void {
    const span = this.#span();
    for (const [id, button] of this.#spanButtons) { const on = id === span; button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on)); }
    if (this.#spanSelect.value !== span) this.#spanSelect.value = span;
    for (const [id, button] of this.#splitButtons) { const on = id === this.store.state.cvd.traders; button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on)); }
  }
  #set(patch: Partial<CvdSettings>): void {
    this.store.set({ cvd: { ...this.store.state.cvd, ...patch } });
    this.settingsChanged();
  }
  #buildSettings(body: HTMLElement): void {
    const c = this.store.state.cvd;
    // The Sizes view: what ranks, pins and flags the exchanges means nothing there; its rows always start at zero at the left edge.
    if (this.#view() === 'sizes') {
      body.append(
        note(t("A row for each size of market order, the Flow history's six: the running delta of its spot and its perpetual orders from the left edge, from the order statistics kept every minute (so a line moves a minute at a time). Added together, the six rows make the top row.")),
        // The figures beside the lines are their net over the span drawn (Karl, 2026-12-04); this window sets the share and the recent figures.
        // A phone's are over the time pressed (`rankWindowMs`).
        ...(isPhone() ? [] : [selectRow(t('Share over'), t("The window each size's share of the six sizes' volume is taken over, and the top row's recent figures and the boxes' buys and sells. The figure beside a line is its net over the span drawn."), RANK_WINDOWS.map(w => [w, w] as [string, string]), c.rank, v => this.#set({ rank: v as RankWindow }))]),
        note(t('Spot and perpetual keep colours of their own (the dots by S and P), whichever way the money moved. Numbers carry the sign.')),
        ...this.#stripSettings(c),
        ...flowHistoryRows(this.store),
        panelSwitchRow(this.store, 'flow'),
      );
      return;
    }
    body.append(
      // The phone's chart draws spot and perpetual on one axis of dollars, or each over its own range (see `CvdSettings.scale`); in coins
      // (units.ts) the axis is the coin's, so the words do not name dollars.
      ...(isPhone() ? [selectRow(t('Flow lines'), inCoins() ? t('Spot and perpetual on one axis, so their sizes read against each other, or each over its own range, so their shapes do.') : t('Spot and perpetual on one axis of dollars, so their sizes read against each other, or each over its own range, so their shapes do.'),
        [['shared', inCoins() ? t('One shared axis') : t('One axis of dollars')], ['own', t('Each over its own range')]], c.scale, v => this.#set({ scale: v === 'own' ? 'own' : 'shared' }))] : []),
      ...(isPhone() ? [] : [selectRow(t('Rank and share over'), t("The window the exchanges are ranked over and each one's share of the volume is taken over, and the top row's recent figures and the boxes' buys and sells. The figure beside a line is its net over the span drawn."), RANK_WINDOWS.map(w => [w, w] as [string, string]), c.rank, v => this.#set({ rank: v as RankWindow }))]),
      numberRow(t('Exchanges shown'), t('How many exchange rows to show, biggest first. 0 shows every exchange that has traded; the column scrolls.'), { min: 0, step: 1, max: 32, value: c.top }, v => this.#set({ top: v })),
      selectRow(t('Row heights'), t('Golden: each rank is a little over half as tall as the one above it. Volume: as tall as its share of the volume. Equal: all the same. The top row is always the tallest.'), HEIGHT_MODES.map(m => [m, m === 'golden' ? t('Golden ratio') : m === 'volume' ? t('By volume') : t('Equal')] as [string, string]), c.heights, v => this.#set({ heights: v as CvdSettings['heights'] })),
      switchRow(t('Re-rank automatically'), t('Re-order the rows by volume every few minutes. Off keeps the first layout until you change something here.'), c.auto, v => { this.#set({ auto: v }); }),
      numberRow(t('Re-rank every (minutes)'), t('How often the order may change; the numbers beside the rows are always current.'), { min: 1, step: 1, max: 60, value: c.refreshMin }, v => this.#set({ refreshMin: v })),
      this.#pinPicker(c.pinned),
      switchRow(t('Flag quiet exchanges'), t('Mark an exchange that has not traded in the last five completed minutes with !5m.'), c.quietFlag, v => this.#set({ quietFlag: v })),
      switchRow(t('Start each line at zero'), t('Draw every line from zero at the left edge, so rows can be compared. Off draws the running total since the history began.'), c.rebase, v => this.#set({ rebase: v })),
      note(t('Spot and perpetual keep colours of their own (the dots by S and P), whichever way the money moved. Numbers carry the sign.')),
      ...(isPhone() ? [] : this.#stripSettings(c)),
      // The size rows' history candle by candle: a pane under the chart (panes/size-history-pane.ts), on a phone too.
      ...flowHistoryRows(this.store),
      heading(t('Bursts')),
      switchRow(t('Mark bursts on the lines'), t("A small triangle on an exchange's line where it bought (up) or sold (down) far more at market in ten seconds than it usually does. Only bursts seen while this page is open are marked."), c.bursts, v => this.#set({ bursts: v })),
      ...burstSizeRows(this.store),
      panelSwitchRow(this.store, 'flow'),
    );
  }

  /** The rows of dots above the exchanges: whether they show, the sizes they split the trades at (the Bar stats' sizes are the starting values), and the blink. */
  #stripSettings(c: CvdSettings): HTMLElement[] {
    // Whales never start under retail, as in the Bar stats; the panel is drawn again so the other one shows what it was moved to.
    const again = (): void => this.#panel?.render((_tools, body) => this.#buildSettings(body));
    const floor = scaledUsd(SIZE_FLOOR_USD), presets = COMMON_SIZES.map(scaledUsd), below = t('From {min}: smaller orders are kept only as one sum.', { min: `$${sizeText(floor)}` });
    return [
      heading(t('Dot rows')),
      switchRow(t('Show the dot rows'), t('Buys against sells over the last minutes, and by market order size, above the exchanges.'), c.strip, v => this.#set({ strip: v })),
      sizeRow(t('Retail'), t('The dot rows put market orders under this size together.'), { sign: '<', value: scaledUsd(c.stripRetailUsd), presets, min: floor, max: scaledUsd(SIZE_MAX_USD), hint: below },
        v => { const r = unscaledUsd(v); this.#set({ stripRetailUsd: r, stripWhaleUsd: Math.max(c.stripWhaleUsd, r) }); again(); }),
      sizeRow(t('Whales'), t('The dot rows put market orders of this size and over on their last row.'), { sign: '≥', value: scaledUsd(c.stripWhaleUsd), presets, min: floor, max: scaledUsd(SIZE_MAX_USD), hint: below },
        v => { const w = unscaledUsd(v); this.#set({ stripWhaleUsd: w, stripRetailUsd: Math.min(c.stripRetailUsd, w) }); again(); }),
      switchRow(t('Smallest orders on their own row'), t('Puts the market orders under $25K on a row of their own instead of with the retail ones.'), c.stripSmall, v => this.#set({ stripSmall: v })),
      switchRow(t('Blink on orders'), t('The leading dot of a size row lights for a moment when a market order of that size prints. It stays still when the system asks for less motion.'), c.stripBlink, v => this.#set({ stripBlink: v })),
    ];
  }

  /** The exchanges that stay in the list whatever their rank: one toggle each, so a person pins whichever they follow. */
  #pinPicker(pinned: readonly string[]): HTMLElement {
    const chips = el('div', { class: 'chips pin-chips' });
    const choices = pinChoices(this.store.state, this.hub.flow.ids, pinned);
    for (const key of choices) {
      const on = pinned.includes(key);
      const chip = el('button', { type: 'button', class: `chip pin-chip${on ? ' on' : ''}`, textContent: venueLabel(key), onclick: () => {
        const now = this.store.state.cvd.pinned, next = now.includes(key) ? now.filter(k => k !== key) : [...now, key].slice(0, MAX_PINNED);
        chip.classList.toggle('on', next.includes(key)); chip.setAttribute('aria-pressed', String(next.includes(key)));
        this.#set({ pinned: next });
      } });
      chip.setAttribute('aria-pressed', String(on)); chips.append(chip);
    }
    if (!choices.length) chips.append(el('span', { class: 'desc', textContent: t('No exchanges yet.') }));
    return el('div', { class: 'field pin-field', tip: t('Exchanges that stay in the list even when they are not among the biggest. They take the last places.') },
      el('span', { class: 'label' }, el('span', { class: 'name', textContent: t('Keep listed') }), el('span', { class: 'desc', textContent: t('Exchanges that stay in the list even when they are not among the biggest. They take the last places.') })), chips);
  }

  // ---- pointer --------------------------------------------------------------------------------------------------------------------

  #bindInput(): void {
    const c = this.#canvas;
    const local = (e: MouseEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener('wheel', e => {
      const layout = this.#layout; if (!layout) return;
      const limit = maxScroll(layout, this.#h); if (limit <= 0) return;
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? this.#h : 1;
      this.#scrollTo(this.#scroll + e.deltaY * lines);
    }, { passive: false });
    // The mouse and the pen. A finger is the recogniser's (`#bindFingers`): it needs a pan that tells scrolling from scrubbing, which pointer events do not.
    let drag: { y: number; scroll: number } | null = null, selecting: { x: number } | null = null;
    c.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || (e.button !== 0 && e.pointerType === 'mouse')) return;
      const at = local(e), time = this.#timeAt(at.x);
      if (this.range && time !== null && at.x >= this.#plot.x && selects(this.range.armed, e)) {
        selecting = { x: at.x }; this.#moving = true; this.range.begin({ t: time, p: null }); c.setPointerCapture(e.pointerId); this.invalidate(); return;
      }
      const { y } = local(e); drag = { y, scroll: this.#scroll };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const { x, y } = local(e);
      if (selecting) { const time = this.#timeAt(x); if (time !== null) this.range?.move({ t: time, p: null }); this.#shareTime(x); return; }
      if (drag && this.#layout && maxScroll(this.#layout, this.#h) > 0 && Math.abs(y - drag.y) > 4) { this.#moving = true; this.#scrollTo(drag.scroll - (y - drag.y)); }
      else this.#hover = { x, y };
      c.style.cursor = drag && Math.abs(y - drag.y) > 4 ? 'grabbing' : 'crosshair';
      this.#shareTime(x);
      this.invalidate();
    });
    const release = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      this.#moving = false;
      const sel = selecting;
      if (sel) {
        selecting = null; const { x } = local(e), time = this.#timeAt(x);
        if (time === null || e.type === 'pointercancel') this.range?.cancel(); else this.range?.end({ t: time, p: null }, Math.abs(x - sel.x) < DRAG_MIN_PX);
        if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
        return;
      }
      drag = null; if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId); c.style.cursor = 'crosshair'; this.invalidate(); };
    c.addEventListener('pointerup', release); c.addEventListener('pointercancel', release);
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') return; this.#hover = null; this.#shareTime(null); this.invalidate(); });
    c.addEventListener('dblclick', () => { this.#scroll = 0; this.invalidate(); });
    c.style.cursor = 'crosshair';
    this.#bindFingers();
  }

  /**
   * A finger (Karl, 2026-10-26, the Flow view for a phone): a drag along the lines scrubs them, and the readout under the header says what
   * they hold there; a drag across them scrolls the exchanges, with the fling a lifted finger leaves; a tap pins the moment under it (tap it
   * again to let it go), a press held moves the pin; two fingers apart or together step the span shorter or longer; a double tap scrolls
   * back to the top. The Range tool, when armed, takes a drag along the lines as it does on the other panes.
   */
  #bindFingers(): void {
    let mode: 'scrub' | 'scroll' | 'select' | null = null, startY = 0, base = 0, last: Pt | null = null, from: Pt | null = null;
    const handlers: GestureHandlers = {
      down: () => this.#stopFling(),
      tap: p => this.#pinAt(p, true),
      doubleTap: () => { this.#unpin(); this.#stopFling(); this.#scroll = 0; this.invalidate(); },
      hold: p => this.#pinAt(p, false), holdMove: p => this.#pinAt(p, false),
      panStart: p => {
        mode = null; from = p; last = p;
        if (this.range?.armed && p.x >= this.#plot.x && this.#timeAt(p.x) !== null) { mode = 'select'; this.range.begin({ t: this.#timeAt(p.x)!, p: null }); }
      },
      pan: (d, p) => {
        last = p;
        if (mode === 'select') { const time = this.#timeAt(p.x); if (time !== null) this.range?.move({ t: time, p: null }); return; }
        // Along the lines or across them, judged once by the first move, and kept until the finger lifts.
        if (mode === null) { mode = Math.abs(d.x) > Math.abs(d.y) * 1.2 ? 'scrub' : 'scroll'; startY = p.y - d.y; base = this.#scroll; if (mode === 'scrub') this.#unpin(); }
        if (mode === 'scrub') { this.#scrub = { x: p.x, y: p.y }; this.invalidate(); }
        else this.#scrollTo(base - (p.y - startY));
      },
      panEnd: v => {
        const was = mode; mode = null;
        if (was === 'select') {
          const time = last ? this.#timeAt(last.x) : null;
          if (v === null || time === null) this.range?.cancel(); else this.range?.end({ t: time, p: null }, !last || !from || Math.abs(last.x - from.x) < DRAG_MIN_PX);
        } else if (was === 'scrub') { this.#scrub = null; this.invalidate(); }
        else if (was === 'scroll' && v) this.#startFling(-v.y);
      },
      pinchStart: info => { this.#scrub = null; this.#pinchBase = info.now.dx; },
      pinch: info => {
        // Time is the horizontal axis: only the span moves (the map's window has nothing to do here), a step for each time the fingers have gone a third apart or together.
        if (!isPhone()) return;
        const ratio = axisPinchScale(this.#pinchBase, info.now.dx), now = this.#span(), next = pinchSpan(now, ratio);
        if (next === now) return;
        this.#pinchBase = info.now.dx; this.#unpin(); this.#set({ span: next });
      },
      cancel: () => { if (mode === 'select') this.range?.cancel(); mode = null; this.#scrub = null; this.invalidate(); },
    };
    bindTouch(this.#canvas, new GestureRecognizer(handlers));
  }

  #scrollTo(value: number): void {
    const layout = this.#layout; if (!layout) return;
    const next = Math.max(0, Math.min(maxScroll(layout, this.#h), Math.round(value)));
    if (next !== this.#scroll) { this.#scroll = next; this.invalidate(); }
  }
  /** Keep scrolling after a finger lifted at `velocity` (px/ms, positive scrolls down), slowing as a rolling thing does; not with reduced motion, and a touch stops it. */
  #startFling(velocity: number): void {
    this.#stopFling();
    const layout = this.#layout, reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!layout || reduced || !(Math.abs(velocity) > 0.08) || maxScroll(layout, this.#h) <= 0) return;
    let v = velocity, at = this.#scroll, then = performance.now();
    const step = (now: number): void => {
      const dt = Math.min(48, now - then); then = now;
      at += v * dt; v *= Math.pow(0.95, dt / 16.7);
      const limit = this.#layout ? maxScroll(this.#layout, this.#h) : 0;
      this.#scrollTo(at);
      this.#fling = Math.abs(v) < 0.02 || at <= 0 || at >= limit || document.hidden ? 0 : requestAnimationFrame(step);
    };
    this.#fling = requestAnimationFrame(step);
  }
  #stopFling(): void { if (this.#fling) { cancelAnimationFrame(this.#fling); this.#fling = 0; } }

  /** The pin at the moment under a finger (null outside the lines): a tap near the pin lets it go, where `toggle` is set; a hold moves it. */
  #pinAt(p: Pt, toggle: boolean): void {
    const time = p.x >= this.#plot.x && p.x <= this.#plot.x + this.#plot.w ? this.#timeAt(p.x) : null, held = this.#pinX();
    if (time === null || (toggle && held !== null && Math.abs(held - p.x) < 24)) { this.#unpin(); return; }
    this.#pin = { t: time, y: p.y }; this.invalidate();
  }
  #unpin(): void { if (this.#pin) { this.#pin = null; this.invalidate(); } }
  /** Where the pinned moment is on the lines now (it moves left as time passes), or null with no pin or one the window has left behind. */
  #pinX(): number | null {
    const m = this.#model, pin = this.#pin;
    if (!pin || !m || !(m.t1 > m.t0)) return null;
    const x = this.#plot.x + (pin.t - m.t0) / (m.t1 - m.t0) * this.#plot.w;
    return x >= this.#plot.x && x <= this.#plot.x + this.#plot.w ? x : null;
  }
  /** Whatever points at the lines now: a finger scrubbing, a pin, or the mouse. */
  #pointer(): { x: number; y: number; touch: boolean } | null {
    if (this.#scrub) return { ...this.#scrub, touch: true };
    const x = this.#pinX();
    if (x !== null && this.#pin) return { x, y: this.#pin.y, touch: true };
    return this.#hover ? { ...this.#hover, touch: false } : null;
  }

  #resize(): void {
    this.#sizeCanvases();
    this.#flashes = [];
    this.#modelKey = '';
    this.invalidate();
  }
  /** The column's canvases sized at `pixelRatio()`; a sharp picture sizes them alone (the rows are worked out for CSS pixels, so they stand). */
  #sizeCanvases(): void {
    const r = this.#wrap.getBoundingClientRect();
    this.#w = Math.max(1, Math.floor(r.width)); this.#h = Math.max(1, Math.floor(r.height)); this.#dpr = pixelRatio();
    this.#canvas.width = Math.round(this.#w * this.#dpr); this.#canvas.height = Math.round(this.#h * this.#dpr);
    this.#canvas.style.width = `${this.#w}px`; this.#canvas.style.height = `${this.#h}px`;
    this.#flashCanvas.width = this.#canvas.width; this.#flashCanvas.height = this.#canvas.height;
    this.#flashCanvas.style.width = this.#canvas.style.width; this.#flashCanvas.style.height = this.#canvas.style.height;
    this.#lineCanvas.width = this.#canvas.width; this.#lineCanvas.height = this.#canvas.height;
    this.#lineCanvas.style.width = this.#canvas.style.width; this.#lineCanvas.style.height = this.#canvas.style.height;
  }

  // ---- data -----------------------------------------------------------------------------------------------------------------------

  /**
   * Minute candles of the market on screen for the price strip, fetched now and then (the live marks carry it between). `lead`: how much earlier than the
   * window they are wanted (By size: a bar's length, see `#render`).
   */
  #loadPrice(now: number, from: number, lead = 0): void {
    const id = this.store.state.seriesInstrument || this.store.state.marketId;
    // Not before the map has a window (at startup the window begins at zero), nor before its first columns on the server's page (`Hub.mapFirst`).
    if (!id || this.#priceLoading || !(from > 0) || this.hub.mapFirst()) return;
    // Replay: candles up to the last minute over by its moment, asked again as it moves on; live, again after a minute.
    const replay = replaying(), want = `${id}|${Math.floor(from / 3_600_000)}|${lead}${replay ? `|${Math.floor(now / 60_000)}` : ''}`;
    if (want === this.#priceFor && (replay || Date.now() - this.#priceAt < 60_000)) return;
    this.#priceLoading = true;
    this.hub.source.candles(id, '1m', from - lead - 120_000, replay ? Math.floor(now / 60_000) * 60_000 - 1 : now + 60_000).then(rows => {
      if (this.store.state.seriesInstrument !== id && this.store.state.marketId !== id) return;
      this.#price.load(rows as unknown as number[][], Date.now()); this.#priceFor = want; this.#priceAt = Date.now(); this.#modelKey = ''; this.invalidate();
    }, () => { this.#priceAt = Date.now(); this.#priceFor = want; }).finally(() => { this.#priceLoading = false; });
  }

  /**
   * The Sizes view's rows for the window the column draws (cvd/sizes.ts): ask for the bars without rows of the spot and the perpetual markets of
   * the ALL VENUES lines (`aggregateFamilies`, the instruments the top row adds up), on the timeframe the window and the columns call for
   * (`sizeTf`), over the window and the ranking window before now; draw them from the bars of the timeframe asked, or, until those cover the
   * window, from a timeframe held before that does.
   */
  #sizeRows(s: AppState, model: CvdModel, now: number): SizeModel {
    const tf = this.#sizeTf = sizeTf(model.t1 - model.t0, model.columns, this.#sizeTf);
    const lanes = aggregateFamilies(this.hub.flow, flowIds(s, this.hub.flow.ids), id => kindOf(s.markets, id)).aggregate.flatMap(f => f.lanes);
    const ids = { spot: lanes.filter(l => l.kind === 'spot').map(l => l.id).sort().slice(0, MAX_PROFILE_INSTRUMENTS), perp: lanes.filter(l => l.kind === 'perp').map(l => l.id).sort().slice(0, MAX_PROFILE_INSTRUMENTS) };
    this.#sizeIds = [...ids.spot, ...ids.perp];
    // Held by last use: the one asked now goes last, so the oldest other goes first when more than three are held.
    let held = this.#sizeBars.get(tf);
    if (held) this.#sizeBars.delete(tf);
    else held = { spot: new FootprintData(true), perp: new FootprintData(true) };
    this.#sizeBars.set(tf, held);
    for (const key of this.#sizeBars.keys()) { if (this.#sizeBars.size <= 3) break; if (key !== tf) this.#sizeBars.delete(key); }
    // The figures are over the ranking window ending now, read from its minutes. Minutes drawn up to now are those: one question serves both,
    // asked from the ranking window's start where it is earlier. Otherwise the window drawn is asked alone and the ranking window apart (review
    // 2026-11-25: the window and the ranking window asked as one, a map panned back days asked every minute from there to now). On a phone the two
    // are one window (`rankWindowMs`), so the bars drawn serve both on every timeframe: a day's shares do not ask for a day of minutes.
    const rankMs = rankWindowMs(s.cvd, isPhone()), rankFrom = now - rankMs, joint = isPhone() || (tf === '1m' && model.t1 >= now - 60_000);
    const view = { t0: joint ? Math.min(model.t0, rankFrom) : model.t0, t1: joint ? Math.max(model.t1, now) : model.t1, p0: 0, p1: 1 };
    const ask = (bars: { spot: FootprintData; perp: FootprintData }, at: string, window: { t0: number; t1: number; p0: number; p1: number }): void => {
      for (const kind of ['spot', 'perp'] as const) {
        const data = bars[kind], list = ids[kind];
        if (!list.length) data.clear();
        else data.ensure(list.join(','), at, window, 0, this.#sizeLoad, () => { this.#sizeKey = ''; this.invalidate(); }, [], this.hub.sourceNow());
      }
    };
    ask(held, tf, view);
    const counted = joint ? held : this.#rankBars;
    if (!joint) ask(this.#rankBars, '1m', { t0: rankFrom, t1: now, p0: 0, p1: 1 });
    // Whether a timeframe's bars are those of these markets and cover the window drawn (to the newest moment it shows).
    const ready = (at: string, bars: { spot: FootprintData; perp: FootprintData }): boolean => (['spot', 'perp'] as const).every(kind => {
      const list = ids[kind], data = bars[kind], span = data.answered;
      return !list.length || (data.holds(list, at) && span !== null && span.from <= model.t0 && span.to >= Math.min(model.t1, now));
    });
    // Until they do, the window is drawn from the latest used of the others that does.
    let shown = held, shownTf = tf;
    if (!ready(tf, held)) for (const [at, bars] of [...this.#sizeBars].reverse()) if (at !== tf && ready(at, bars)) { shown = bars; shownTf = at; break; }
    const tfMs = SIZE_TFS.find(x => x.tf === shownTf)?.ms ?? 60_000;
    // In coins each bar is valued at the price strip's price at its middle (`#priceAtTime`'s sources, the track looked up once): the prices it
    // reads (the flow and the candles loaded) are part of what the rows are, as the units are.
    const coins = inCoins(), track = coins && this.#priceId ? this.hub.flow.track(this.#priceId) : undefined;
    const priceAt = (time: number): number => { const v = track ? track.priceAt(Math.floor(time / 1000)) : NaN; return v === v ? v : this.#price.at(time); };
    const key = [shown.spot.version, shown.perp.version, counted.spot.version, counted.perp.version, shownTf, joint, ids.spot.length, ids.perp.length, model.t0, model.t1, model.columns, Math.floor(now / 1000), rankMs, replaying(), counted.spot.answered?.from, counted.perp.answered?.from,
      coins ? `coins|${this.hub.flow.version}|${this.#price.length}|${this.#price.lastTime}|${this.#priceId ?? ''}` : 'usd'].join('|');
    if (key !== this.#sizeKey || !this.#sizeModel) {
      // A kind's bars, once answered (and, for the figures, answered back to the ranking window's start: an older source slices a day of many
      // markets newest first, and figures over part of it would read short); until then null, and the figures are read from the bars drawn
      // (review 2026-11-26: switched to minutes, the figures read $0 until the first answer).
      const side = (bars: { spot: FootprintData; perp: FootprintData }, at: string, kind: 'spot' | 'perp', from = Infinity) => {
        const data = bars[kind], span = data.answered;
        return ids[kind].length && data.holds(ids[kind], at) && span !== null && span.from <= from ? { bars: data.bars, answered: span } : null;
      };
      const spot = side(shown, shownTf, 'spot'), perp = side(shown, shownTf, 'perp');
      this.#sizeShown = { kinds: [spot, perp].filter(held => held !== null), tfMs, version: `${shownTf}|${shown.spot.version}|${shown.perp.version}` };
      this.#sizeModel = buildSizeModel({ spot, perp, tfMs, t0: model.t0, t1: model.t1, columns: model.columns, now, rankMs, replay: replaying(),
        figures: { spot: side(counted, '1m', 'spot', rankFrom), perp: side(counted, '1m', 'perp', rankFrom), tfMs: 60_000 }, ...(coins ? { coins: { priceAt } } : {}) });
      this.#sizeKey = key; this.#sizeShownTf = shownTf;
    }
    return this.#sizeModel;
  }
  /** What the Sizes view says in place of its rows: while its first bars are read, or when the source holds none for the window. */
  #sizeEmpty(sizes: SizeModel): string | null {
    if (sizes.rows.some(r => r.lanes.length)) return null;
    const held = this.#sizeBars.get(this.#sizeTf ?? '');
    const unanswered = !!held && held.spot.answered === null && held.perp.answered === null;
    // A source that fails is asked again every few seconds: said so, rather than reading for ever (review 2026-11-25).
    if (unanswered && held.spot.tally.answers + held.perp.tally.answers === 0 && held.spot.tally.failures + held.perp.tally.failures > 0) return t('The order sizes could not be read: asked again in a few seconds.');
    if (held && (held.spot.busy || held.perp.busy || unanswered)) return t('Reading the order sizes…');
    return t('No order sizes recorded for this window.');
  }

  /** The By trader view's rows for the window drawn: the files asked for, their bars taken from the cache, the lines made (cvd/traders.ts). */
  #traderRows(feed: TraderFeed, model: CvdModel, now: number): TraderModel {
    const { flows } = feed, { t0, t1, columns } = model, step = traderStep(t1 - t0, columns), replayAt = replaying() ? now : null;
    this.#tradersRead = true;
    flows.ensure({ t0, t1, tfMs: step, now: Date.now(), visible: !document.hidden, replayAt, active: true, coin: currentCoin().coin });
    const split = this.store.state.cvd.traders, edge = flowEdge(flows.newestEnd, flows.tailAt, now, replayAt), coins = inCoins();
    const key = [flows.version, step, columns, t0, t1, edge, split, coins, flows.since].join('|');
    if (key !== this.#traderKey || !this.#traderModel) {
      const slots = this.#traderSlots.get({ historyVersion: flows.historyVersion, tailVersion: flows.tailVersion, tailChangedFrom: flows.tailChangedFrom, step, replayAt,
        from: Math.floor(t0 / step) * step, to: Math.ceil(t1 / step) * step }, () => flows.dataView());
      this.#traderModel = buildTraderModel({ slots, step, t0, t1, columns, split, since: flows.since, edge, knows: at => flows.knows(at, at + step, step), makers: makersSeen(this.#traderSlots.rows), coins });
      this.#traderKey = key;
    }
    return this.#traderModel;
  }
  /** The By trader view is off the screen: its reader asks nothing more (it would go on reading its last window), and its next frame starts anew. */
  #pauseTraders(): void {
    if (!this.#tradersRead) return;
    this.#tradersRead = false; this.#traderModel = null; this.#traderKey = '';
    this.#traders?.flows.ensure({ t0: 0, t1: 0, tfMs: 60_000, now: Date.now(), visible: false, replayAt: null, active: false, coin: currentCoin().coin });
  }
  /** What the By trader view says in place of its rows, or null where it has lines to draw. */
  #traderEmpty(feed: TraderFeed, traders: TraderModel): string | null {
    if (currentCoin().coin !== 'BTC') return t('Trader groups are recorded for BTC only.');
    if (!feed.allowed()) return t('The trader groups are part of Plus.');
    if (feed.flows.refused) return t('The server did not accept this browser\'s Plus. Plus is checked again shortly.');
    if (feed.flows.featureOff) return t('This server does not record trader groups.');
    if (traders.drawn) return null;
    const trouble = feed.flows.trouble;
    if (trouble) return t('The trader groups could not be read. They are asked for again shortly.');
    return traders.pending || feed.flows.loading || !feed.flows.hasAnswered ? t('Loading…') : t('No trader groups recorded for this window.');
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------------------

  #render(): void {
    if (!this.#flowOn() || this.#w < 60 || this.#h < 60) { this.#point(null); this.#pauseTraders(); return; }
    const s = this.store.state, cfg = s.cvd, now = pageNow(), p = this.#palette, ctx = this.#ctx;
    this.#ranker.refreshMs = cfg.refreshMin * 60_000; this.#ranker.auto = cfg.auto;
    const span = this.#span(), phone = isPhone();
    const spanMs = span === 'map' ? Math.max(60_000, this.view.t1 - this.view.t0) : CVD_SPAN_MS[span];
    const ids = flowIds(s, this.hub.flow.ids);
    // The price comes from the recorded seconds of the market on screen when it has them (the same trades as the flow, a second at a time).
    const priceId = priceFlowId([s.seriesInstrument, s.marketId], id => this.hub.flow.has(id));
    const rankMs = rankWindowMs(cfg, phone), reach = Math.max(spanMs, rankMs, 3_600_000);
    // By trader reads files of its own: of the exchanges' flow only the price strip's market is wanted.
    const feed = this.#view() === 'traders' ? this.#traders : null;
    const loadIds = feed ? [] : flowLoadIds(s, this.hub.flow.ids);
    const flowIdsToLoad = priceId && !loadIds.includes(priceId) ? [...loadIds, priceId] : loadIds;
    // Loading keeps the real clock (the seconds held end at the real now); the window shown ends at the page's now (a replay's moment).
    const secondsFrom = Math.max(Date.now() - HISTORY_CAP_MS, Math.min(now, span === 'map' ? this.view.t1 : now) - reach - 60_000);
    void this.hub.ensureFlow(flowIdsToLoad, secondsFrom);
    // A window reaching back before the seconds the page holds draws its older part from the minutes: asked from a six-hour boundary (so
    // zooming out does not ask again at every step) up to the hour after the latest of the seconds begins. That is where the seconds
    // were loaded from, not the clock: it stays put until the ring has held a day and a half, and then moves on by the hour.
    const wanted = span === 'map' ? this.view.t0 : now - CVD_SPAN_MS[span], older = wanted < secondsFrom - 60_000;
    let latest = -Infinity;
    if (older) for (const id of flowIdsToLoad) { const first = this.hub.flow.get(id)?.span?.first; if (first !== undefined && first * 1000 > latest) latest = first * 1000; }
    // Nothing traded in the last day (the seconds were asked for and none came): the minutes are asked for up to the hour that is coming.
    if (older && latest === -Infinity && !this.hub.flow.missing(flowIdsToLoad, secondsFrom).length) latest = now;
    const minutesFrom = Math.floor((wanted - 3_600_000) / MINUTES_FROM_MS) * MINUTES_FROM_MS, minutesTo = Math.ceil((latest + 120_000) / 3_600_000) * 3_600_000;
    if (older && latest > -Infinity) void this.hub.ensureFlowMinutes(flowIdsToLoad, minutesFrom, minutesTo);
    // An order made while the exchanges' history was still coming is of whichever answered first (MEXC's 11 % over Binance's 32 %), and would be held for a
    // minute: it is made again as the rest arrive. On a phone the ranking counts the older minutes too. With re-ranking off, only until it was whole once.
    const waits = this.hub.flow.missing(flowIdsToLoad, secondsFrom).length + (phone && older && latest > -Infinity ? this.hub.flow.minutesMissing(flowIdsToLoad, minutesFrom, minutesTo).length : 0);
    if (waits < this.#rankWaits && (cfg.auto || !this.#rankWhole)) this.#ranker.reset();
    this.#rankWaits = waits; if (!waits && flowIdsToLoad.length) this.#rankWhole = true;
    let earliest = Infinity;
    for (const id of ids) { const first = this.hub.flow.track(id)?.first; if (first !== null && first !== undefined && first * 1000 < earliest) earliest = first * 1000; }
    // The groups' own recording says where their window can begin, not the exchanges' seconds this page holds.
    if (feed) earliest = feed.flows.since ?? 0;
    // On a phone whose chosen span reaches before the flow held, ask the browser source once per span to read the older hours' flow minutes.
    if (phone && !replaying() && this.hub.source.extendFlow && !this.#flowAsked.has(cfg.span)) {
      const hours = flowExtendHours(cfg.span, now, earliest);
      if (hours !== null) { this.#flowAsked.add(cfg.span); this.hub.source.extendFlow(hours); }
    }
    // A phone's default span (the saved `map`: no chip was ever chosen) is up to an hour and no more than the flow holds, as the map's span is on a
    // desktop: a page that has just opened draws its first minutes across the whole chart, not a few seconds at the edge of an empty hour.
    const fit = phone && cfg.span === 'map';
    const win = fit ? flowWindow({ span: 'map', mapT0: now - CVD_SPAN_MS['1h'], mapT1: now, now, earliest }) : flowWindow({ span, mapT0: this.view.t0, mapT1: this.view.t1, now, earliest }), { t0, t1 } = win;
    this.#windowName = fit ? windowName(Math.round((t1 - t0) / 1000)) : span;
    this.#since = win.since; this.#sinceHeld = older && this.hub.flowMinutesState === 'unavailable';
    if (s.mark.price > 0 && !replaying()) this.#price.add(Date.now(), s.mark.price);

    this.#gutter = Math.max(GUTTER_MIN, Math.min(GUTTER_MAX, Math.round(this.#w * 0.34)));
    // On a phone the price has an axis at the right of the plot, and every row keeps the room so a moment sits above the same pixel in all of them.
    const plotW = Math.max(20, this.#w - this.#gutter - (phone ? PRICE_AXIS_W : PAD)), columns = Math.max(24, Math.min(900, Math.floor(plotW)));
    // By size, the window begins inside a bar, which is valued in coins at the price in its middle: with no candle there, every figure beside the rows was a
    // dash for two minutes in five on a day's window.
    const barMs = this.#view() === 'sizes' ? SIZE_TFS.find(x => x.tf === sizeTf(t1 - t0, columns, this.#sizeTf))?.ms ?? 0 : 0;
    this.#loadPrice(now, t0, barMs);
    // The lines' ends flash only in a window that ends now (within a column): not in a replay, nor on a map moved back into the past.
    this.#atLive = !replaying() && t1 >= Date.now() - Math.max(2_000, (t1 - t0) / columns);
    // In the Sizes view the top row starts at zero at the left edge whatever the setting, as the size rows under it do, so the six add up to it
    // there (review 2026-11-25). The lines and their figures are drawn in the page's units (units.ts): another units is another model, and the
    // dot rows say it again.
    const lineCfg = this.#view() === 'sizes' && !cfg.rebase ? { ...cfg, rebase: true } : cfg, unitsNow = units();
    const key = [this.hub.flow.version, columns, Math.floor(t0 / Math.max(1000, spanMs / columns)), Math.floor(now / 1000), span, rankMs, cfg.top, cfg.heights, cfg.auto, cfg.refreshMin, cfg.pinned.join(','), cfg.quietFlag, lineCfg.rebase, s.scope, s.disabledVenues.join(','), ids.length, this.#price.length, priceId ?? '', unitsNow].join('|');
    if (key !== this.#modelKey || !this.#model) {
      this.#model = buildModel({ flow: this.hub.flow, ids, kindOf: id => kindOf(s.markets, id), t0, t1, columns, now, settings: lineCfg, ranker: this.#ranker, coins: inCoins(), ...(phone ? { drawnMs: rankMs } : {}) });
      this.#priceId = priceId; this.#priceCols = this.#priceColumns(this.#model);
      this.#strip.setCounted(this.#model.counted); this.#strip.wake();
      this.#modelKey = key;
    }
    if (unitsNow !== this.#unitsDrawn) { this.#unitsDrawn = unitsNow; this.#strip.refresh(); }
    this.#floor = inCoins() ? unitFloor(this.#unitPrice()) : 1;
    const model = this.#model;
    this.#drawn = { t0: this.view.t0, t1: this.view.t1 };
    // What the labels say of the window drawn and the ranking window (Karl, 2026-12-04: the figures beside the rows are the window's, and the
    // ranking window's are named). A phone's default span is worked out from the flow it fitted to: the hour's name once it is one. The baseline is the one
    // the lines were made with (the By size view starts them at zero whatever the setting).
    const rankEnd = model.nowSec * 1000;
    // The ranking figures count the seconds the page holds (a day from a server; from when the page opened in a browser), so for the first hour
    // after a page opens they are of fewer minutes than the window: they are named by what they hold (`rankFrom`).
    let rankFrom = Infinity;
    for (const id of model.counted) { const first = this.hub.flow.get(id)?.span?.first; if (first !== undefined && first * 1000 < rankFrom) rankFrom = first * 1000; }
    const windowsIn = { t0, t1, live: this.#atLive, chip: fit ? t1 - t0 >= CVD_SPAN_MS['1h'] ? '1h' : null : span === 'map' ? null : span, rankSec: model.rankSec, rankEnd, rankLive: !replaying() && rankEnd >= Date.now() - 5_000,
      rebase: lineCfg.rebase, bare: this.#bareFor(ctx), now: Date.now(), drawn: phone, merge: !feed && this.#view() !== 'sizes' };
    this.#windows = flowWindows({ ...windowsIn, rankFrom: Number.isFinite(rankFrom) ? rankFrom : null });
    this.#sizeWindows = this.#view() === 'sizes' ? flowWindows(windowsIn) : null;
    const w = this.#windows;
    // The Sizes view: the same top row and price strip, a row per size under them.
    const sizes = this.#view() === 'sizes' ? this.#sizeRows(s, model, now) : null;
    const traders = feed ? this.#traderRows(feed, model, now) : null;
    if (feed) { const locked = !feed.allowed() && currentCoin().coin === 'BTC'; if (this.#plusLink.hidden === locked) this.#plusLink.hidden = !locked; }
    // The Sizes view says what its own rows lack: the exchanges' rows can be empty while the size rows are drawn (a replay from before the
    // seconds the page holds ranks no exchange, and the size bars come from the server's minutes).
    this.#empty = feed && traders ? this.#traderEmpty(feed, traders) : emptyScopeMessage(s) ?? (!ids.length ? t('No venues are enabled.') : sizes ? this.#sizeEmpty(sizes) : !model.rows.length ? t('Waiting for trades…') : null);
    if (!sizes && !feed) this.#updateNotice(model, s);
    // A phone has no strip for the price: the aggregate row is the chart, as tall as the pane makes it, with the price over the lines.
    const shares = traders ? this.#empty ? [] : traders.rows.map(() => 1) : sizes ? sizes.rows.map(() => 1) : model.rows.map(r => r.share);
    // The groups' rows are one height everywhere: they share one scale (`traderRanges`).
    const layout = phone ? rowHeights(traders ? 'equal' : cfg.heights, this.#h, shares, { minRow: traders ? PHONE_TRADER_ROW : PHONE_MIN_ROW, price: 0, agg: heroHeight(this.#h, layoutMode() === 'phone-landscape') })
      : rowHeights(sizes || traders ? 'equal' : cfg.heights, this.#h, shares, { minRow: MIN_ROW, minAgg: MIN_AGG, price: PRICE_H });
    this.#layout = layout;
    this.#scroll = Math.max(0, Math.min(maxScroll(layout, this.#h), this.#scroll));
    // A pin whose moment has left the window (it moves left as time passes) is let go.
    if (this.#pin && this.#pinX() === null) this.#pin = null;

    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.clearRect(0, 0, this.#w, this.#h);
    const colors = laneColors(p), plot = { x: this.#gutter, w: plotW };
    this.#plot = plot;
    // The venue rows scroll under the aggregate and the price strip, so they are drawn first and the strip over them.
    const top = layout.agg + layout.price;
    ctx.save(); ctx.beginPath(); ctx.rect(0, top, this.#w, this.#h - top); ctx.clip();
    let y = top - this.#scroll;
    // A size's lines start at zero at the left edge whatever the setting (its bars are read for the window only), so they are scaled as such.
    const ranges = traders && !this.#empty ? traderRanges(traders.rows, this.#floor) : null;
    if (traders) { if (ranges) traders.rows.forEach((row, i) => {
      const h = layout.rows[i]!;
      if (y + h > top && y < this.#h) this.#paintRow(ctx, p, colors, plot, y, h, [row.lane], traderRowLabel(row, traders, w, h), false, true, ranges[i]);
      y += h;
    }); }
    else if (sizes) sizes.rows.forEach((row, i) => {
      const h = layout.rows[i]!;
      if (y + h > top && y < this.#h) this.#paintRow(ctx, p, colors, plot, y, h, row.lanes, sizeRowLabel(row, this.#sizeWindows ?? w, h), false, true);
      y += h;
    });
    else model.rows.forEach((row, i) => {
      const h = layout.rows[i]!;
      if (y + h > top && y < this.#h) this.#paintRow(ctx, p, colors, plot, y, h, row.lanes, rowLabel(row, w, h, cfg.quietFlag), cfg.bursts, cfg.rebase);
      y += h;
    });
    ctx.restore();
    ctx.fillStyle = p.panel; ctx.fillRect(0, 0, this.#w, top);
    // What the phone's chart draws under the price: every exchange's two lines or, by trader, Everyone on Hyperliquid BTC, one line from zero on an
    // axis with figures. The settings are the ones the lines were made with (the Sizes view starts them at zero whatever the setting).
    const chart = traders ? { ...model, spot: null, perp: this.#empty ? null : traders.everyone.lane } : model;
    if (phone) this.#paintHero(ctx, p, colors, plot, layout.agg, chart, traders ? { ...lineCfg, rebase: true, scale: 'shared' } : lineCfg,
      () => traders ? traderHeroLabel(this.#empty ? null : traders, w, this.#priceNow, layout.agg) : heroLabel(model, this.#windowName, lineCfg.rebase, this.#priceNow, this.#filterNote(s)));
    else {
      if (traders) this.#paintRow(ctx, p, colors, plot, 0, layout.agg, this.#empty ? [] : [traders.everyone.lane], this.#empty ? [] : traderTopLabel(traders, w, layout.agg), false, true, this.#empty ? null : laneRange(traders.everyone.lane, true, this.#floor));
      else this.#paintRow(ctx, p, colors, plot, 0, layout.agg, [model.spot, model.perp].filter((l): l is LaneLine => l !== null), aggregateLabel(model, w, layout.agg, this.#filterNote(s)), false, lineCfg.rebase);
      this.#paintPrice(ctx, p, plot, layout.agg, layout.price, model);
    }
    // On a phone the chart marks where the flow begins and the readout says since when; the note over the lines is for the desktop column,
    // except while older flow is being loaded on demand.
    const flowLoading = phone && !feed && this.#flowLoading() && (this.#since !== null || !Number.isFinite(earliest));
    if (flowLoading) this.#paintSince(ctx, p, plot, this.#since ?? now, true);
    else if (this.#since !== null && !phone) this.#paintSince(ctx, p, plot, this.#since);
    ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.moveTo(0, top + 0.5); ctx.lineTo(this.#w, top + 0.5); ctx.stroke(); ctx.globalAlpha = 1;
    if (maxScroll(layout, this.#h) > 0) this.#paintScrollbar(ctx, p, layout);
    if (this.#empty) { ctx.fillStyle = p.muted; ctx.font = `12px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // By trader without lines has no rows at all: its words stand in the top row's room, in lines, clear of the price strip; on a phone, whose
      // top row draws the price, in the rows' room, with the way to Plus under them where the groups are a part of it.
      if (traders) {
        const said = wrapText(text => ctx.measureText(text).width, this.#empty, this.#w - 32, 4), first = phone ? top + 40 : layout.agg / 2 - (said.length - 1) / 2 * 17;
        said.forEach((line, i) => { ctx.fillText(line, this.#w / 2, first + i * 17); });
        if (phone) this.#plusLink.style.top = `${Math.round(first + said.length * 17)}px`;
      } else ctx.fillText(this.#empty, this.#w / 2, Math.min(this.#h - 20, top + 36)); }
    this.#paintRange(ctx, p, plot, model);
    this.#sharedX = this.#sharedLineX(); this.#paintSharedLine();
    if (traders) { this.#rest = null; this.#beside = false; this.#point(null); } // the groups' orders are not among the map's bubbles
    else this.#pointRow(model, sizes, layout);
    this.#paintHover(ctx, p, chart, layout, plot, w);
    if (phone) this.#updateReadout(chart, this.#empty ? null : traders);
  }

  // ---- the row pointed at, on the map ---------------------------------------------------------------------------------------------

  #point(pick: FlowPick | null): void {
    if (pick === this.#pointed) return;
    // The same row a little later: what was said of it stands until the map says more.
    if (!pick?.row || pick.row.key !== this.#pointed?.row?.key) this.#lit = null;
    this.#pointed = pick; this.onPick?.();
  }
  /**
   * What a row adds up: a size's orders on every market of the top row, or every order the recording keeps one by one, of an exchange or, `null`, of
   * all of them: the top row.
   */
  #rowSource(model: CvdModel, sizes: SizeModel | null, index: number | null): RowSource | null {
    const coin = currentCoin().coin, of = (what: string, min: number, max: number, ids: readonly string[], orders = true): RowSource | null => ids.length ? { key: `${what}|${coin}|${min}|${max}|${ids.join(',')}`, min, max, ids, orders } : null;
    if (index === null) { this.#band = null; return of('all', scaledUsd(PRINT_FLOOR_USD), Infinity, model.counted); }
    if (!sizes) { const row = model.rows[index]; this.#band = null; return row ? of('venue', scaledUsd(PRINT_FLOOR_USD), Infinity, row.lanes.map(l => l.id)) : null; }
    const at = sizes.rows[index]?.band ?? -1, band = BANDS[at];
    this.#band = at;
    return band ? of('size', scaledUsd(SIZE_EDGES[band[0]]!), band[1] + 1 < SIZE_EDGES.length ? scaledUsd(SIZE_EDGES[band[1] + 1]!) : Infinity, this.#sizeIds, band[0] > 0) : null;
  }
  /** The row under the pointer is the map's to light: after a short rest the first time, then each as the pointer comes to it. */
  #pointRow(model: CvdModel, sizes: SizeModel | null, layout: RowLayout): void {
    const at = this.#moving || isPhone() ? null : this.#hover, hit = at && locateRow(layout, this.#scroll, this.#h, at.y), now = performance.now();
    const row = (hit?.kind === 'row' || hit?.kind === 'agg') && !this.#empty ? this.#rowSource(model, sizes, hit.kind === 'row' ? hit.index : null) : null;
    this.#beside = false;
    if (!at) this.#warmUntil = -Infinity;
    if (!at || !row) { this.#rest = null; this.#point(null); return; }
    if (now >= this.#warmUntil) {
      const rest = this.#rest;
      if (!rest || rest.key !== row.key || Math.hypot(at.x - rest.x, at.y - rest.y) > ROW_REST_PX) this.#rest = { key: row.key, x: at.x, y: at.y, at: now };
      const left = this.#rest!.at + ROW_REST_MS - now;
      if (left > 0) { window.clearTimeout(this.#restTimer); this.#restTimer = window.setTimeout(() => { this.invalidate(); }, Math.ceil(left)); this.#point(null); return; }
    }
    this.#warmUntil = now + ROW_WARM_MS; // longer than between two drawings, which come once a second under a still pointer
    const stretch = stretchOf({ t0: model.t0, t1: model.t1, live: this.#atLive, replay: replayPace(), since: this.#since }, this.view);
    this.#beside = !stretch;
    this.#point(stretch && rowPick(this.#pointed, row, stretch));
  }

  /** The Range tool's selection, as a lightly shaded band across the rows between dashed edges, where the column shows its time. */
  #paintRange(ctx: CanvasRenderingContext2D, p: Palette, plot: { x: number; w: number }, model: CvdModel): void {
    const sel = this.store.state.range; if (!sel || !(model.t1 > model.t0)) return;
    const xOf = (time: number): number => plot.x + (time - model.t0) / (model.t1 - model.t0) * plot.w;
    const x0 = Math.max(plot.x, xOf(sel.t0)), x1 = Math.min(plot.x + plot.w, xOf(sel.t1));
    if (x1 <= x0) return;
    ctx.save(); ctx.fillStyle = p.text; ctx.globalAlpha = 0.07; ctx.fillRect(x0, 0, x1 - x0, this.#h); ctx.globalAlpha = 1;
    ctx.strokeStyle = p.text; ctx.setLineDash([5, 4]); ctx.beginPath();
    for (const x of [x0, x1]) if (x > plot.x && x < plot.x + plot.w) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, this.#h); }
    ctx.stroke(); ctx.restore();
  }
  /** The time at `x` on the column's lines (held inside them), or null before there is a model. */
  #timeAt(x: number): number | null {
    const m = this.#model; if (!m || !(m.t1 > m.t0) || !(this.#plot.w > 0)) return null;
    return m.t0 + Math.max(0, Math.min(1, (x - this.#plot.x) / this.#plot.w)) * (m.t1 - m.t0);
  }

  /** A row: its lanes as lines (each on its own scale), the quiet lanes faded, their bursts when `bursts`, and its label in the gutter on the left. */
  #paintRow(ctx: CanvasRenderingContext2D, p: Palette, colors: LaneColors, plot: { x: number; w: number }, y: number, h: number, lanes: readonly LaneLine[], label: readonly LabelLine[], bursts: boolean, rebase: boolean, scale?: Range | null): void {
    const pad = 6, inner = { y: y + pad + 2, h: Math.max(8, h - 2 * pad - 4) }, columns = this.#model!.columns;
    ctx.save(); ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, Math.round(y + h) - 0.5); ctx.lineTo(this.#w, Math.round(y + h) - 0.5); ctx.stroke(); ctx.restore();
    // Rows on one scale (By trader) stand each about its own middle, so where zero is has to be drawn.
    if (scale && scale.lo < 0 && scale.hi > 0) {
      const zero = Math.round(inner.y + inner.h * scale.hi / (scale.hi - scale.lo)) + 0.5;
      ctx.save(); ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(plot.x, zero); ctx.lineTo(plot.x + plot.w, zero); ctx.stroke(); ctx.restore();
    }
    for (const lane of lanes) {
      const color = lane.quiet ? (lane.kind === 'spot' ? colors.spotQuiet : colors.perpQuiet) : (lane.kind === 'spot' ? colors.spot : colors.perp);
      this.#paintLane(ctx, lane, color, plot, inner, columns, rebase, p, scale === undefined ? undefined : scale);
      if (bursts) this.#paintEvents(ctx, lane, color, plot, inner, columns, rebase);
    }
    this.#paintLabel(ctx, p, colors, y, h, label);
  }

  /** A row's label in the gutter at the left, centred on the row: its lines (a venue's mark or a lane's dot ahead of the text, or the price's short line), clipped to the gutter. */
  #paintLabel(ctx: CanvasRenderingContext2D, p: Palette, colors: LaneColors, y: number, h: number, label: readonly LabelLine[]): void {
    ctx.save(); ctx.beginPath(); ctx.rect(0, y, this.#gutter - 4, h); ctx.clip();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const room = this.#gutter - 10;
    let ly = y + (h - labelHeight(label)) / 2 + LINE_H / 2;
    label.forEach((line, i) => {
      if (i > 0) ly += LINE_H;
      ly += line.gap ?? 0;
      let x = PAD;
      // The ranking window's figures in the top row are fainter than the window's, whose lines they sit beside.
      ctx.globalAlpha = line.dim ? 0.72 : 1;
      if (line.mark) { drawVenueMark(ctx, line.mark, x + 6, ly, 12); x += 16; }
      if (line.dot) { ctx.fillStyle = line.dot === 'spot' ? colors.spot : colors.perp; ctx.beginPath(); ctx.arc(x + 3, ly, 3, 0, Math.PI * 2); ctx.fill(); x += 11; }
      // The price's legend is the short line it is drawn with over the chart.
      if (line.swatch) { ctx.strokeStyle = p.text; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x - 1, ly); ctx.lineTo(x + 8, ly); ctx.stroke(); x += 11; }
      ctx.font = line.bold ? `600 11px ${SANS}` : `11px ${line.dot || line.swatch ? MONO : SANS}`;
      // A delta in the colour of its sign, as the line's end flashes (`buy` and `sell`, cvd/text.ts `leanTone`).
      ctx.fillStyle = line.tone === 'muted' ? p.muted : line.tone === 'buy' ? p.bid : line.tone === 'sell' ? p.ask : p.text;
      // A line that does not fit takes its shorter form where it has one ("6.9 days" for "Last 6.9 days"), else it is cut.
      const width = room - (x - PAD), text = line.alt !== undefined && ctx.measureText(line.text).width > width ? line.alt : line.text;
      ctx.fillText(fit(ctx, text, width), x, ly);
    });
    ctx.restore();
  }
  /**
   * Whether the gutter writes its figures without their unit (the top row names it once): in coins, where the widest figure a lane can carry
   * with its unit ("S −00.0K DOGE") does not fit beside its dot. Decided from that template for the gutter, the unit and the coin, never from
   * the figures drawn, so the column does not change its words as a figure gains a digit.
   */
  #bareFor(ctx: CanvasRenderingContext2D): boolean {
    const key = `${this.#gutter}|${units()}|${unitName()}`;
    if (key === this.#bareKey) return this.#bare;
    ctx.save(); ctx.font = `11px ${MONO}`;
    this.#bare = inCoins() && ctx.measureText(`${t('S')} −00.0K ${unitName()}`).width > this.#gutter - 10 - 11;
    ctx.restore();
    this.#bareKey = key;
    return this.#bare;
  }

  #scaleOf(lane: LaneLine, rebase: boolean): Range | null { return laneRange(lane, rebase, this.#floor); }
  /** The newest price, for a dollar's worth of coin (`#floor`): the mark, else the price strip's newest column; NaN with neither. */
  #unitPrice(): number {
    const mark = this.store.state.mark.price, last = this.#priceCols?.last;
    if (mark > 0) return mark;
    if (last) for (let c = last.length - 1; c >= 0; c--) if (last[c]! > 0) return last[c]!;
    return Number.NaN;
  }

  /** `scale`: the range the line is drawn over, where it is not its own (the phone's chart puts spot and perpetual on one axis). */
  #paintLane(ctx: CanvasRenderingContext2D, lane: LaneLine, color: string, plot: { x: number; w: number }, inner: { y: number; h: number }, columns: number, rebase: boolean, p: Palette, scale: Range | null = this.#scaleOf(lane, rebase)): void {
    if (!scale) return;
    const X = (c: number): number => plot.x + (c + 0.5) / columns * plot.w, Y = (v: number): number => inner.y + inner.h - (v - scale.lo) / (scale.hi - scale.lo) * inner.h;
    ctx.save();
    // The envelope: where the running delta went inside a column, which a line through the last values would hide at coarse spans.
    if (lane.series) {
      ctx.globalAlpha = 0.2; ctx.fillStyle = color;
      let start = -1;
      const close = (end: number): void => {
        if (start < 0) return;
        ctx.beginPath();
        for (let c = start; c <= end; c++) ctx.lineTo(X(c), Y(lane.hi[c]!));
        for (let c = end; c >= start; c--) ctx.lineTo(X(c), Y(lane.lo[c]!));
        ctx.closePath(); ctx.fill(); start = -1;
      };
      for (let c = 0; c < columns; c++) { if (Number.isNaN(lane.last[c]!)) { close(c - 1); continue; } if (start < 0) start = c; }
      close(columns - 1);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false, lastC = -1;
    for (let c = 0; c < columns; c++) {
      const v = lane.last[c]!;
      if (Number.isNaN(v)) { pen = false; continue; }
      if (pen) ctx.lineTo(X(c), Y(v)); else { ctx.moveTo(X(c), Y(v)); pen = true; }
      lastC = c;
    }
    ctx.stroke();
    // The line ends at the right edge with nothing laid over it: a dot says where "now" is.
    if (lastC >= 0) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(lastC), Y(lane.last[lastC]!), 2.4, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    if (lastC >= 0) this.#flashEnd(lane, X(lastC), Y(lane.last[lastC]!), this.#atLive && lastC === columns - 1 && this.#scroll === 0, p);
  }

  /**
   * The line's end flashes when its running delta moved since the last drawing: green when buying moved it, red when selling did, as wide
   * as the change was large. Read from the series itself, not the drawn line, and only from the seconds at its live edge (`flowEndChange`),
   * so a window that slides or rebases, or older history loaded under the line, flashes nothing. Only at the live edge; a change large
   * enough is sent on as a wave (`onLargeFlow`).
   */
  #flashEnd(lane: LaneLine, x: number, y: number, live: boolean, p: Palette): void {
    const key = `${lane.id}|${lane.kind}`, series = lane.series;
    if (!series || series.empty) { this.#ends.delete(key); return; }
    const { end, change } = flowEndChange(series, this.#ends.get(key), performance.now());
    if (end) this.#ends.set(key, end); else this.#ends.delete(key);
    if (!live) return;
    const min = scaledUsd(5_000);
    if (!(Math.abs(change) >= min)) return;
    const k = Math.min(1, Math.log10(Math.abs(change) / min) / 2), color = change > 0 ? p.bid : p.ask;
    this.#flashes.push({ x, y, k, color, at: performance.now() });
    if (this.#flashes.length > 48) this.#flashes.splice(0, this.#flashes.length - 48);
    if (Math.abs(change) >= scaledUsd(100_000)) { const r = this.#canvas.getBoundingClientRect(); this.onLargeFlow(r.left + x, r.top + y, change); }
    this.#animateFlashes();
  }

  /**
   * Draw the flashes: on every display frame while one runs, or with reduced motion, where a flash is its halo alone, at full and then gone
   * at half its life, once for each change of what shows (a timer clears each halo on time).
   */
  #animateFlashes(): void {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      if (this.#flashFrame) { cancelAnimationFrame(this.#flashFrame); this.#flashFrame = 0; }
      window.clearTimeout(this.#flashTimer); this.#flashTimer = 0;
      const now = performance.now(), half = FLASH_LIFE_MS / 2;
      this.#flashes = this.#flashes.filter(f => now - f.at < half);
      this.#paintFlashes(now, true);
      if (!this.#flashes.length) return;
      const next = Math.min(...this.#flashes.map(f => f.at + half)) - now;
      this.#flashTimer = window.setTimeout(() => { this.#flashTimer = 0; this.#animateFlashes(); }, Math.max(0, next) + 1);
      return;
    }
    if (this.#flashFrame) return;
    const draw = (): void => {
      this.#flashFrame = 0;
      const now = performance.now();
      this.#flashes = this.#flashes.filter(f => now - f.at < FLASH_LIFE_MS);
      this.#paintFlashes(now, false);
      if (this.#flashes.length && !document.hidden) this.#flashFrame = requestAnimationFrame(draw);
    };
    this.#flashFrame = requestAnimationFrame(draw);
  }
  /** The flashes still running, drawn as they are now (a sharp picture's sizing cleared their canvas; their own loop draws them next). */
  #flashNow(): void {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, now = performance.now();
    this.#flashes = this.#flashes.filter(f => now - f.at < (reduced ? FLASH_LIFE_MS / 2 : FLASH_LIFE_MS));
    this.#paintFlashes(now, reduced);
  }
  #paintFlashes(now: number, reduced: boolean): void {
    const ctx = this.#flashCtx;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0); ctx.clearRect(0, 0, this.#w, this.#h);
    for (const f of this.#flashes) {
      const age = now - f.at, t = age / FLASH_LIFE_MS, fade = reduced ? (t < 0.5 ? 1 : 0) : (1 - t) ** 2;
      // A halo on the dot, and a ring running out from it as far as the change was large.
      ctx.globalAlpha = 0.55 * fade; ctx.fillStyle = f.color;
      ctx.beginPath(); ctx.arc(f.x, f.y, 2.6 + 2.2 * f.k, 0, Math.PI * 2); ctx.fill();
      if (!reduced) {
        ctx.globalAlpha = 0.7 * fade; ctx.strokeStyle = f.color; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(f.x, f.y, 3 + (5 + 9 * f.k) * Math.sqrt(t), 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** A small triangle on the line where a burst of buying or selling was seen while the page was open (up for buying, down for selling). */
  #paintEvents(ctx: CanvasRenderingContext2D, lane: LaneLine, color: string, plot: { x: number; w: number }, inner: { y: number; h: number }, columns: number, rebase: boolean): void {
    const model = this.#model!, scale = this.#scaleOf(lane, rebase); if (!scale) return;
    for (const e of this.events) {
      if (e.id !== lane.id || e.t < model.t0 || e.t > model.t1) continue;
      const c = Math.min(columns - 1, Math.max(0, Math.floor((e.t - model.t0) / (model.t1 - model.t0) * columns))), v = lane.last[c]!;
      if (Number.isNaN(v)) continue;
      const x = plot.x + (c + 0.5) / columns * plot.w, y = inner.y + inner.h - (v - scale.lo) / (scale.hi - scale.lo) * inner.h, up = e.delta > 0;
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y + (up ? -9 : 9)); ctx.lineTo(x - 4, y + (up ? -2 : 2)); ctx.lineTo(x + 4, y + (up ? -2 : 2)); ctx.closePath(); ctx.fill();
    }
  }

  #paintPrice(ctx: CanvasRenderingContext2D, p: Palette, plot: { x: number; w: number }, y: number, h: number, model: CvdModel): void {
    const columns = model.columns, cols = this.#priceCols ?? this.#price.columns(model.t0, model.t1, columns);
    ctx.save(); ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(0, Math.round(y + h) - 0.5); ctx.lineTo(this.#w, Math.round(y + h) - 0.5); ctx.stroke();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const st = this.store.state, track = replaying() ? this.hub.flow.track(st.seriesInstrument || st.marketId) : undefined;
    const sec = Math.floor(pageNow() / 1000) - 1, last = replaying() ? (track ? track.priceAt(track.settled(sec)) : NaN) : st.mark.price, ly = y + h / 2;
    ctx.font = `600 11px ${SANS}`; ctx.fillStyle = p.text; ctx.fillText(t('PRICE'), PAD, ly - LINE_H / 2);
    ctx.font = `11px ${MONO}`; ctx.fillStyle = p.muted; ctx.fillText(fit(ctx, last > 0 ? fmtPrice(last) : '–', this.#gutter - 10), PAD, ly + LINE_H / 2);
    this.#priceScale = null;
    if (cols.min <= cols.max) {
      const pad = (cols.max - cols.min) * 0.12 || cols.max * 0.0005, lo = cols.min - pad, hi = cols.max + pad, inner = { y: y + 7, h: h - 14 };
      ctx.strokeStyle = p.text; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.3; ctx.beginPath();
      let pen = false;
      for (let c = 0; c < columns; c++) {
        const v = cols.last[c]!; if (Number.isNaN(v)) { pen = false; continue; }
        const x = plot.x + (c + 0.5) / columns * plot.w, yy = inner.y + inner.h - (v - lo) / (hi - lo) * inner.h;
        if (pen) ctx.lineTo(x, yy); else { ctx.moveTo(x, yy); pen = true; }
      }
      ctx.stroke(); ctx.globalAlpha = 1;
      this.#priceScale = { lo, hi, y: inner.y, h: inner.h };
    }
    // The order book's row under the pointer, across the strip at its price, in its side's colour (the map draws it too).
    this.#bookY = this.#bookLineY();
    if (this.#bookY !== null) {
      ctx.strokeStyle = this.store.state.bookHover?.side === 'ask' ? p.ask : p.bid; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.setLineDash([5, 3]);
      ctx.beginPath(); ctx.moveTo(plot.x, this.#bookY + 0.5); ctx.lineTo(plot.x + plot.w, this.#bookY + 0.5); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /**
   * The phone's chart (Karl, 2026-10-26: "overlaying the price with the top aggregated CVDs, one y-axis for the CVD and one for the price"): the
   * aggregate row, as tall as the pane makes it, with the price drawn over the flow. While `scale` is shared the spot and perpetual lines stand
   * on one axis of dollars at the left (its numbers inside the plot, over a halo), so their sizes read against each other; `own` gives each its
   * range, as every row has, so their shapes do. The price has its own axis in the margin at the right, with a tag at the newest price, and a
   * time axis runs along the foot. The gutter's label is the legend (`label`, asked for once the newest price is known): each line's colour beside its
   * figure, the price's short line beside the price. By trader has one line there, Everyone's on Hyperliquid BTC.
   */
  #paintHero(ctx: CanvasRenderingContext2D, p: Palette, colors: LaneColors, plot: { x: number; w: number }, h: number, model: CvdModel, cfg: CvdSettings, label: () => readonly LabelLine[]): void {
    const columns = model.columns, rebase = cfg.rebase, TOP = 12, FOOT = 22, inner = { y: TOP, h: Math.max(24, h - TOP - FOOT) };
    const lanes = [model.spot, model.perp].filter((l): l is LaneLine => l !== null);
    const shared = cfg.scale === 'shared' && lanes.length ? sharedRange(lanes, rebase, this.#floor) : null;
    const cols = this.#priceCols, prices = cols ? priceRange(cols.min, cols.max) : null;
    // Where each line stands, kept for the dots a finger's cursor puts on them.
    this.#heroGeo = { inner, spot: model.spot ? shared ?? this.#scaleOf(model.spot, rebase) : null, perp: model.perp ? shared ?? this.#scaleOf(model.perp, rebase) : null, price: prices };
    const X = (c: number): number => plot.x + (c + 0.5) / columns * plot.w, right = plot.x + plot.w;
    const yOf = (r: Range, v: number): number => inner.y + inner.h - (v - r.lo) / (r.hi - r.lo) * inner.h;
    const halo = (text: string, x: number, y: number, align: CanvasTextAlign): void => { ctx.textAlign = align; ctx.lineWidth = 4; ctx.strokeStyle = p.panel; ctx.strokeText(text, x, y); ctx.fillText(text, x, y); };
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, this.#w, h); ctx.clip();
    ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';

    // The time axis: a faint line at each tick through the plot, and its label along the foot.
    ctx.font = `10px ${SANS}`;
    const axis = timeAxis(model.t0, model.t1, plot.w, text => ctx.measureText(text).width, { minPx: 42, dateOnFirst: false });
    ctx.strokeStyle = p.line; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.beginPath();
    for (const tick of axis.ticks) { const x = Math.round(plot.x + (tick - model.t0) / (model.t1 - model.t0) * plot.w) + 0.5; if (x > plot.x && x < right) { ctx.moveTo(x, inner.y); ctx.lineTo(x, inner.y + inner.h); } }
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = p.muted;
    for (const label of axis.labels) { ctx.textAlign = 'center'; ctx.fillText(label.text, plot.x + label.x, h - FOOT / 2 + 1); }
    // Where the flow begins, when it began after the window did: what is left of the line is nobody's data, not a quiet market.
    if (this.#since !== null) {
      const x = Math.round(plot.x + (this.#since - model.t0) / (model.t1 - model.t0) * plot.w) + 0.5;
      if (x > plot.x && x < right) { ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.8; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, inner.y); ctx.lineTo(x, inner.y + inner.h); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
    }

    // The flow's axis in the page's units (dollars, or coins: units.ts): gridlines and their numbers (shared axis only: with a range each
    // there is no one set of figures to name), zero stronger.
    ctx.font = `10px ${MONO}`;
    const dollars = shared ? niceTicks(shared.lo, shared.hi, 4) : null;
    if (shared && dollars) {
      ctx.lineWidth = 1;
      for (const v of dollars.values) {
        const y = Math.round(yOf(shared, v)) + 0.5;
        ctx.strokeStyle = v === 0 ? p.muted : p.line; ctx.globalAlpha = v === 0 ? 0.7 : 0.6; ctx.setLineDash(v === 0 ? [5, 4] : [1, 3]);
        ctx.beginPath(); ctx.moveTo(plot.x, y); ctx.lineTo(right, y); ctx.stroke();
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }

    // The flow: spot under perpetual, as in the rows.
    // `undefined`, not null, where each has its own range: a null range is a line with nothing to draw it over.
    for (const lane of lanes) this.#paintLane(ctx, lane, lane.kind === 'spot' ? colors.spot : colors.perp, plot, inner, columns, rebase, p, shared ?? undefined);

    // The price over the flow, and its axis: a number and a small tick at each round price, and a tag at the newest.
    if (cols && prices) {
      ctx.strokeStyle = p.text; ctx.globalAlpha = 0.9; ctx.lineWidth = 1.5; ctx.beginPath();
      let pen = false, lastC = -1;
      for (let c = 0; c < columns; c++) {
        const v = cols.last[c]!; if (Number.isNaN(v)) { pen = false; continue; }
        if (pen) ctx.lineTo(X(c), yOf(prices, v)); else { ctx.moveTo(X(c), yOf(prices, v)); pen = true; }
        lastC = c;
      }
      ctx.stroke(); ctx.globalAlpha = 1;
      const ticks = niceTicks(prices.lo, prices.hi, 4);
      ctx.fillStyle = p.muted; ctx.font = `10px ${MONO}`; ctx.textAlign = 'left'; ctx.lineWidth = 1; ctx.strokeStyle = p.muted;
      const newest = lastC >= 0 ? yOf(prices, cols.last[lastC]!) : -1;
      for (const v of ticks.values) {
        const y = yOf(prices, v);
        ctx.beginPath(); ctx.moveTo(right, Math.round(y) + 0.5); ctx.lineTo(right + 4, Math.round(y) + 0.5); ctx.stroke();
        if (newest < 0 || Math.abs(y - newest) > 10) ctx.fillText(fmtPrice(v, ticks.step), right + 7, y);
      }
      if (lastC >= 0) {
        const value = cols.last[lastC]!, text = fmtPrice(value), tagW = PRICE_AXIS_W - 2, tagH = 16, y = Math.max(inner.y, Math.min(inner.y + inner.h, newest));
        ctx.fillStyle = p.text; ctx.fillRect(right + 1, y - tagH / 2, tagW, tagH);
        ctx.fillStyle = p.panel; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'center'; ctx.fillText(fit(ctx, text, tagW - 4), right + 1 + tagW / 2, y + 0.5);
        // The dot at the line's end, as the flow lines have.
        ctx.fillStyle = p.text; ctx.beginPath(); ctx.arc(X(lastC), newest, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      // The legend wants the newest price: the label is made here, where it is known.
      this.#priceNow = lastC >= 0 ? cols.last[lastC]! : NaN;
    } else this.#priceNow = NaN;
    // The dollars' numbers last, over the lines on a halo, so no line strikes one through.
    if (shared && dollars) {
      ctx.font = `10px ${MONO}`; ctx.fillStyle = p.muted;
      for (const v of dollars.values) { const y = yOf(shared, v); if (y > inner.y + 4 && y < inner.y + inner.h - 4) halo(v === 0 ? '0' : signedAmount(v), plot.x + 4, y - 7, 'left'); }
    }
    ctx.restore();

    this.#paintLabel(ctx, p, colors, 0, h, label());
  }

  /** What the lines say where a finger points (or at the newest moment when none does), in the line under the header: the time, the price, and each kind's running delta (by trader Everyone's), in the colours of the lines. */
  #updateReadout(model: CvdModel, traders: TraderModel | null): void {
    // Only a pointer over the lines points at a moment (one in the gutter would read the window's edge).
    const cur = this.#pointer(), time = cur && cur.x >= this.#plot.x && cur.x <= this.#plot.x + this.#plot.w ? this.#timeAt(cur.x) : null, col = time === null ? -1 : columnAt(model.t0, model.t1, model.columns, time);
    const at = col >= 0 ? col : model.columns - 1, point = heroPoint(model, this.#priceCols, at);
    // Seconds only where a column is a few of them wide (a window of a quarter of an hour or less): on four hours or a day the minute says all there is.
    const at0 = model.t0 + (col + 0.5) / model.columns * (model.t1 - model.t0), when = col < 0 ? '' : model.t1 - model.t0 <= 900_000 ? clockSeconds(at0) : clock(at0);
    const part = (kind: 'sp' | 'pp', letter: string, v: number | null): string => v === null ? '' : ` <span class="${kind}">${letter} <b>${signedAmount(v)}</b></span>`;
    // The groups' files end some seconds before now: with no finger on the lines Everyone is read where the line ends, not at the window's last column.
    const everyone = traders ? col < 0 ? laneEnd(model.perp) : point.perp : null;
    const since = col < 0 && this.#since !== null && !this.#flowLoading() ? ` <span class="since">${t('since {time}', { time: clock(this.#since, this.#since < startOfDay(pageNow())) })}</span>` : '';
    setHtml(this.#readout, `${when ? `<span class="when">${when}</span> ` : ''}${point.price !== null ? `<b>${fmtPrice(point.price)}</b>` : ''}${traders ? everyone === null ? '' : ` <span class="pp">${traders.everyone.name} <b>${everyoneNet(traders, everyone)}</b></span>` : part('sp', t('S'), point.spot) + part('pp', t('P'), point.perp)}${since}`);
  }

  /** The notice above the rows: written again only when what it says changes (a node is not touched otherwise). */
  #updateNotice(model: CvdModel, s: AppState): void {
    const flow = this.hub.flow, withFlow = flow.ids.filter(id => flow.get(id)?.empty === false), winStart = model.nowSec - model.rankSec + 1;
    const missing = explainMissing(s, withFlow, new Set(model.rows.map(r => r.key)), id => flow.get(id)?.gross(winStart, model.nowSec) ?? 0);
    const rows = noticeRows(missing, venueLabel, s.scope === 'spot' ? 'spot' : 'perp');
    const key = rows.map(r => `${r.text}\u0001${r.action?.label ?? ''}`).join('\u0002');
    if (key === this.#noticeKey) return;
    this.#noticeKey = key; this.#noticeRows = rows.map(r => r.text);
    this.#notice.hidden = rows.length === 0;
    this.#notice.replaceChildren(...rows.map(row => {
      const children: (Node | string)[] = [el('span', { class: 'cvd-notice-text', textContent: row.text, tip: row.full })];
      if (row.action) { const { label, run } = row.action; children.push(el('button', { type: 'button', class: 'chip cvd-notice-btn', textContent: label, onclick: () => this.#runNotice(run) })); }
      return el('div', { class: 'cvd-notice-row' }, ...children);
    }));
  }
  /** What a notice's button does: undo the thing that hides the exchanges, and make the list again now, not at the next re-rank. */
  #runNotice(action: NoticeAction): void {
    if (action.kind === 'both') this.store.set({ scope: 'all' });
    else this.store.set({ disabledVenues: this.store.state.disabledVenues.filter(v => !action.venues.includes(v)) });
    this.refresh();
  }

  /**
   * With the Spot or Perp filter on: which kind this is, and how many exchanges with flow it leaves out (null with the filter off). Fewer
   * exchanges trade spot than perpetuals here, so "only five rows" with Spot on is the filter at work, not a missing row.
   */
  #filterNote(s: AppState): { kind: Kind; hidden: number } | undefined {
    if (s.scope === 'all') return undefined;
    const withFlow = (id: string): boolean => this.hub.flow.get(id)?.empty === false, count = (state: AppState): number => buildFamilies(flowIds(state, this.hub.flow.ids).filter(withFlow), id => kindOf(s.markets, id)).length;
    return { kind: s.scope, hidden: Math.max(0, count({ ...s, scope: 'all' }) - count(s)) };
  }

  /** The price strip's columns: the market's recorded seconds where it has them, the candle closes and marks for what came before (or all of it, when it has none). */
  #priceColumns(model: CvdModel): PriceColumns {
    const columns = model.columns, track = this.#price.columns(model.t0, model.t1, columns), series = this.#priceId ? this.hub.flow.track(this.#priceId) : undefined;
    if (!series || series.first === null) return track;
    const from = Math.floor(model.t0 / 1000), to = Math.max(from + 1, Math.ceil(model.t1 / 1000)), last = new Float64Array(columns);
    series.priceColumns(from, to, columns, last);
    let min = Infinity, max = -Infinity;
    for (let c = 0; c < columns; c++) {
      const v = last[c]! === last[c]! ? last[c]! : track.last[c]!; last[c] = v;
      if (v === v) { if (v < min) min = v; if (v > max) max = v; }
    }
    return { last, ...(min <= max ? { min, max } : { min: NaN, max: NaN }) };
  }
  /** The price at `time` (ms), from the same source as the strip. */
  #priceAtTime(time: number): number {
    const series = this.#priceId ? this.hub.flow.track(this.#priceId) : undefined, v = series ? series.priceAt(Math.floor(time / 1000)) : NaN;
    return v === v ? v : this.#price.at(time);
  }

  /** Whether the source is currently loading older flow hours on demand (phone only). */
  #flowLoading(): boolean { return isPhone() && this.hub.source.flowReach?.().loading === true; }

  /** "Flow recorded since 13:54", muted, at the left of the aggregate row: the window reaches back before the recording began. */
  #paintSince(ctx: CanvasRenderingContext2D, p: Palette, plot: { x: number; w: number }, since: number, loading = false): void {
    const startOfToday = startOfDay(pageNow());
    ctx.save(); ctx.font = `10px ${SANS}`; ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const time = clock(since, since < startOfToday);
    const text = loading ? t('Loading older flow…') : this.#sinceHeld ? t('Flow since {time}: older flow is not available from this source', { time }) : t('Flow recorded since {time}', { time });
    ctx.fillText(fit(ctx, text, plot.w - 12), plot.x + 6, 5);
    ctx.restore();
  }

  #paintScrollbar(ctx: CanvasRenderingContext2D, p: Palette, layout: RowLayout): void {
    const top = layout.agg + layout.price, room = this.#h - top, limit = maxScroll(layout, this.#h);
    const thumb = Math.max(24, room * room / (room + limit)), at = top + (room - thumb) * (this.#scroll / limit);
    ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = p.muted; ctx.fillRect(this.#w - 4, at, 3, thumb); ctx.restore();
  }

  #paintHover(ctx: CanvasRenderingContext2D, p: Palette, model: CvdModel, layout: RowLayout, plot: { x: number; w: number }, w: FlowWindows): void {
    const hover = this.#pointer(); if (!hover) return;
    const hit = locateRow(layout, this.#scroll, this.#h, hover.y), phone = isPhone();
    if (!hit) return;
    const col = Math.max(0, Math.min(model.columns - 1, Math.floor((hover.x - plot.x) / plot.w * model.columns))), inPlot = hover.x >= plot.x && hover.x <= plot.x + plot.w;
    const time = model.t0 + (col + 0.5) / model.columns * (model.t1 - model.t0);
    // Shade the row under the pointer (not the phone's chart, which the readout speaks for), and draw the time cursor down the plot.
    let rowTop = 0, rowH = layout.agg;
    if (hit.kind === 'price') { rowTop = layout.agg; rowH = layout.price; }
    else if (hit.kind === 'row') { rowTop = layout.agg + layout.price - this.#scroll + layout.rows.slice(0, hit.index).reduce((a, b) => a + b, 0); rowH = layout.rows[hit.index]!; }
    ctx.save();
    if (!(phone && hit.kind === 'agg')) { ctx.globalAlpha = 0.05; ctx.fillStyle = p.text; ctx.fillRect(0, Math.max(rowTop, hit.kind === 'row' ? layout.agg + layout.price : 0), this.#w, rowH); ctx.globalAlpha = 1; }
    if (inPlot) { ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.7; const x = Math.round(plot.x + (col + 0.5) / model.columns * plot.w) + 0.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.#h); ctx.stroke(); ctx.globalAlpha = 1; }
    if (phone && inPlot) this.#paintDots(ctx, p, model, col, plot);
    ctx.restore();
    // The phone's chart is read in the line under the header, so no box covers it; a venue's row has its box, above the finger so the finger does not hide it.
    if (phone && hit.kind === 'agg') return;
    let lines: InfoLine[];
    // Over the plot the box reads the pointer's column (its last value: stamped with the column's end); over the labels, the windows alone.
    const cursor: FlowCursor | null = inPlot ? { column: col, time: model.t0 + (col + 1) / model.columns * (model.t1 - model.t0) } : null;
    // What the map shows of the row's orders; `plain`: the box without it, which it must not cover more of the rows below than.
    const lit = !hover.touch && hit.kind !== 'price' && (this.#pointed || this.#beside) ? rowNote({ pick: this.#pointed, lit: this.#lit, follows: this.#span() === 'map' }) : [];
    let plain: InfoLine[] | null = null;
    const trader = this.#view() === 'traders' ? this.#traderModel : null;
    if (trader && hit.kind !== 'price') {
      const row = hit.kind === 'row' ? trader.rows[hit.index] : trader.everyone;
      if (!row || this.#empty) return;
      lines = traderHover(row, trader, w, cursor, hit.kind === 'agg');
    }
    else if (hit.kind === 'agg') {
      lines = aggregateHover(model, w, cursor);
      // What its dots on the map are, and what the rows under it light.
      if (!hover.touch && !isPhone()) { plain = lines; lines = [...lines, ...lit.map((line, i) => i ? line : { ...line, rule: true }), { text: t('Point at a row below to light its orders on the chart.'), color: 'muted', wrap: true, ...(lit.length ? {} : { rule: true }) }]; }
    }
    else if (hit.kind === 'price') { const v = this.#priceAtTime(time); lines = [{ text: t('Price'), bold: true }, { text: clock(time, true), color: 'muted' }, { label: t('Price here'), text: Number.isFinite(v) ? fmtPrice(v) : '–', rule: true }]; }
    else if (this.#view() === 'sizes') {
      const row = this.#sizeModel?.rows[hit.index];
      if (!row) return;
      const box = (said: readonly InfoLine[]): InfoLine[] => sizeRowHover(row, this.#sizeWindows ?? w, cursor, this.#sizeModel!.tfMs, said);
      lines = box(lit); if (lit.length) plain = box([]);
    }
    else { lines = rowHover(model.rows[hit.index]!, w, cursor, lit); if (lit.length) plain = rowHover(model.rows[hit.index]!, w, cursor); }
    let raise = 0;
    if (plain) {
      const box = measureInfoBox(ctx, lines), beside = hover.x + 14 + box.w <= this.#w || hover.x - 14 - box.w >= 0;
      raise = Math.max(0, Math.min(box.h - measureInfoBox(ctx, plain).h, beside ? Infinity : ROW_RAISE_PX));
    }
    paintInfoBox(ctx, lines, hover.x, hover.y - raise, { x0: 0, y0: 0, x1: this.#w, y1: this.#h }, p, { placement: hover.touch ? 'up' : 'down' });
  }

  /** A dot on each of the chart's lines where the cursor is (the flow of each kind and the price), ringed in the panel's colour so it stands off the line. */
  #paintDots(ctx: CanvasRenderingContext2D, p: Palette, model: CvdModel, column: number, plot: { x: number; w: number }): void {
    const geo = this.#heroGeo; if (!geo) return;
    const colors = laneColors(p), point = heroPoint(model, this.#priceCols, column), x = plot.x + (column + 0.5) / model.columns * plot.w;
    const y = (r: Range, v: number): number => geo.inner.y + geo.inner.h - (v - r.lo) / (r.hi - r.lo) * geo.inner.h;
    const dots: [Range | null, number | null, string][] = [[geo.spot, point.spot, colors.spot], [geo.perp, point.perp, colors.perp], [geo.price, point.price, p.text]];
    for (const [range, value, color] of dots) {
      if (!range || value === null) continue;
      ctx.beginPath(); ctx.arc(x, y(range, value), 4.2, 0, Math.PI * 2); ctx.fillStyle = p.panel; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y(range, value), 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    }
  }
}


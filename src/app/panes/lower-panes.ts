import { PALETTES, mixHex, textOn, type Palette, paletteOf } from '../theme.ts';
import { setTip } from '../tip.ts';
import { helpButton } from '../help.ts';
import { TIMEFRAMES, type DepthAnswer, type Hub } from '../hub.ts';
import { DEPTH_DEFAULT, LENS_KINDS, LENS_MAX, LIQ_DEFAULT, bandEditText, bandText, bandsOf, parseBands, presetMenu, presetReadable, type DepthPreset, type DepthSettings, type LensKind } from '../depth-settings.ts';
import { DEFAULT_BAR_STATS, readPhoneStats, type Store, type AppState, type OiBar, type CandleRow } from '../store.ts';
import { chainedOi, heldOiAt, oiChangeByTime, oiDeltas, oiPartsUntil, oiSumOf, oiUsdChangeByTime, oiVenuesAt, type OiPart, type OiVenue } from '../oi-change.ts';
import { anomalies, type Anomalies, type HighlightOptions } from '../anomaly.ts';
import { venueLabel } from '../venues.ts';
import { kindOf } from '../scope.ts';
import { bookCountOutOf, bookEmptyMessage, bookIds, bookMarketIds } from '../book-markets.ts';
import { BookVenues } from './book-venues.ts';
import { ASKS, BIDS, DepthBars, fitsBars, neededBars, pixelFlags, sideFlags } from '../depth-bars.ts';
import type { View } from '../view.ts';
import { clock, price as fmtPrice, usd } from '../format.ts';
import { gutter, leftGutter, scaleText, scaleW, timeTicks, AXIS_W, SLIM, type HeatPane } from './heat-pane.ts';
import { BAR_STATS, GROUP_SHORT, GROUP_TITLES, HEAD_H, PRESETS, coverageOf, csvCell, csvHead, statTitle, dayStartOf, deviation, enabledStats, liquidationBuckets, pinnedLines, pinsAfterClick, readsRows, coinRunOf, rowScale, statCellLines, statDef, statsShown, strength, tableBands, viewCellLines, type StatCell, type StatDef, type StatGroup, type StatInput, type StatTone, type TableBand, type ViewCell } from './bar-stats.ts';
import { barFigureClear, barFigureLeft, barNameRight } from '../../rtb/mode/bar-stats-names.ts'; // RTB: row names never cover a figure
import { barStatsBandIndex, barStatsBandLayout, barStatsScrollMore, snapBarStatsScroll } from '../../rtb/mode/bar-stats-scroll.ts'; // RTB: scroll rests on whole table rows
import { footprintModeHeat } from '../../rtb/mode/footprint-mode-lod.ts'; // RTB: whole-row scroll/paint only in Footprint mode
import { resolveZone } from '../traded/settings.ts';
import { resetKeys } from '../delta/candles.ts';
import { liquidationCover, type LiquidationDays } from '../liq-days.ts';
import { flowHistoryRows } from '../size-history/switch.ts';
import { CARD_GAP, HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import { barAt, columnAt, depthCardLines, depthColumns, depthKey, depthRankBrief, liqCardLines, liqColumnRows, liqReading, liqTakesLine, ltCardLines, oiCardLines, oiTail, readAt, readsBooksNow, slotAt } from './pane-cards.ts';
import { bandIndex, bandOnEdge, type LiqRow } from '../liq-history.ts';
import { TAKE_DASH, type LevelsKind } from '../liq-levels.ts';
import { liqLevelsUrl } from '../liq-url.ts';
import { bidAskKey, depthBuyLessSell, depthOrderSides, levelsOrderSide, type DepthSides } from '../order-side.ts';
import { curveOf, groupTitle, kindName, levelsDescription, viewKey, type LiqView } from '../liq-view.ts';
import { closeLevels, levelsOpen, toggleLevels } from '../levels-control.ts';
import { firstDepthSetup, type DepthSetup } from '../depth-setup.ts';
import { depthName, isDepthPane } from '../depth-copies.ts';
import { depthUnderSplit, ordersAbsent, readFailed } from '../liq-words.ts';
import { wrapText } from '../text-fit.ts';
import { DAY_MS, FREE_DAYS, plusTiers } from '../plus/config.ts';
import { liqHistoryChanged, onLiqHistory, sharedLiqHistory } from '../liq-history-shared.ts';
import { plus } from '../plus/pass.ts';
import { togglePlus } from '../plus/panel.ts';
import type { StatOptions } from '../stat-options.ts';
import { el, setHidden } from '../dom.ts';
import { addTune, settingsIcon, type Tune } from '../pane-tune.ts';
import { PaneTable, headed, ratioCell, ratioFigure, sideRatio, tableInk, tableLines, tableRowCap, type TableCell, type TablePlace, type TableRoom } from './pane-table.ts';
import { isPhone } from '../device.ts';
import { placeTags, short, TAG_H, type EndTag } from './end-tags.ts';
import { PaneHead, ROW, byDefault, leverOf, rowOf, type Reading, type Row } from '../pane-head.ts';
import { depthAnswer, depthNarrow, depthWidest, evenly, leading, tableReading, takersTimes, takersWidest, toneOf, whoAnswer, whoReading, whoWidest } from '../pane-answers.ts';
import { filledColumns, gapText, liqGaps, paintGaps, type LiqGap } from './depth-gaps.ts';
import { BandLayer, LitPainter, bandUnder, depthLook, paneLit, type LitBand } from './depth-look.ts';
import { depthZoneOn, ringOf, stripeRing, zoneAfter, type DepthZone } from '../depth-zone.ts';
import { lensWeights, logBend, logShare, logValue, moneyAt, warpColumns, type LensSpec } from './depth-lens.ts';
import { DepthHistory, RANK_FINE_MS, cannotRank, rankAt, rankKind, rankValue, type BandRank, type RankSide } from '../depth-history.ts';
import { niceTicks } from '../cvd/hero.ts';
import { button, checkRow, heading, note, numberRow, selectRow, sizeControl, sizeRow, sortableList, switchRow, togglePanel, type Panel } from '../ui.ts';
import { COMMON_SIZES, SIZE_FLOOR_USD, SIZE_MAX_USD, sizeText } from '../sizes.ts';
import { paintColumn } from './column-read.ts';
import { imbalanceAxis, ltInCoins, ltPartAt, ltPrices, shownBy, type LtParts, type LtSeries } from '../lt.ts';
import { LT_HALF_LIVES } from '../../shared/lt-sample.ts';
import { GestureRecognizer, bindTouch, type GestureHandlers, type Pt } from '../touch.ts';
import { panelSwitchRow, panelSwitchOn, panelSwitchTip, setPanelSwitch } from '../sound/panel.ts';
import { t, tn } from '../i18n.ts';
import { currentCoin, scaledUsd, unscaledUsd } from '../coin.ts';
import { figure, inCoins, signedFigure, unitFloor, unitName, units as pageUnits } from '../units.ts';
import { fetchOiHistory, webGet } from '../../shared/history.ts';
import { aggregateOi } from '../../shared/series.ts';
import { BAR_CUT_H, BAR_CUT_PX, barScale, cutGap } from '../bar-scale.ts';
import { OiLongHistory, oiLongChain, oiLongPeriod, oiLongSeamOf, type OiLongAnchor, type OiLongHeld } from './oi-long.ts';
import { binanceOiArchive } from '../../shared/oi-archive.ts';
import { drawnStart, groupChanges, groupCandles, groupParts, groupUsd, groupVenues, groupWho, takerSidedShare, type OiGrouped } from './oi-group.ts';
import { drawnTimeframe } from '../measures/volume-strip.ts';
import { DRAG_MIN_PX, selects, type RangePane } from '../range/selection.ts';
import type { RangeTool } from '../range/tool.ts';
import type { FlowBook } from '../flow-book.ts';
import { buildOiMarketsPanel, marketPicker } from '../market-picker.ts';
import { addFootprintPreset } from '../footprint/stats-preset-panel.ts'; // RTB: Footprint preset in Bar stats settings
import { pageNow, replaying } from '../replay/clock.ts';
import { coinSize, coinText, nlnsWhoLines, whoParts, type NlnsCandle } from '../delta/nlns.ts';
import type { NlnsSource } from '../delta/nlns-source.ts';
import { pixelRatio, sharpens, unsharpen } from '../pixel-ratio.ts';
import { candleSplitStyles, emphasisFloor, medianRow } from '../traded/emphasis.ts';
import type { OiPaneHeld } from '../range/oi-lines.ts';
import type { BarsPaneHeld } from '../range/bars-lines.ts';
import type { Bar } from './footprint.ts';
import { ltHeldKey, type LtPaneHeld } from '../range/lt-lines.ts';
import { depthHeldKey, type DepthPaneHeld } from '../range/depth-lines.ts';
import { HAND_MS, paneFrames, type PaneJob } from './pane-frames.ts';

/**
 * Header readouts are rewritten on every pointer move by every pane. Assigning the text a node already has still re-parses it and
 * invalidates style and layout, so a node is written only when what it says changes.
 */
const written = new WeakMap<Element, string>();
export const setHtml = (node: Element | null, html: string): void => { if (!node || written.get(node) === html) return; written.set(node, html); node.innerHTML = html; };
export const setText = (node: Element | null, text: string): void => { if (!node || written.get(node) === text) return; written.set(node, text); node.textContent = text; };

/** Every time pane on the page (a Depth copy until it is closed), so that one taking another Depth pane's reading lets go of its pin (`takeReading`). */
const timePanes = new Set<TimePane>();

/** A canvas pane whose x axis is the main chart's time axis. */
export abstract class TimePane {
  readonly root = document.createElement('section');
  protected head = document.createElement('div');
  protected canvas = document.createElement('canvas');
  protected ctx: CanvasRenderingContext2D;
  /**
   * The width from the plot's left edge to the canvas's right edge (what the panes draw in), its height and the pixel ratio. The plot starts
   * where the map's does, after the columns left of the map (`#left`), so time lines up with the map's; the panes draw in the plot's
   * coordinates and leave the strip under those columns empty.
   */
  protected w = 0; protected h = 0; protected dpr = 1;
  #canvasW = 0;
  /** The canvas has no width (the pane is closed, or on a phone its tab is not the one shown): nothing it would draw could be seen. */
  #hidden = false;
  /**
   * Covered by a maximized pane of the map's column (layout.ts #setMax): laid out still, but out of sight, so it draws nothing and its cards
   * (hover, pinned) are put away, as a hidden pane's are; uncovered, it draws again. Its cards are top-layer popovers: drawn, they floated over
   * the maximized chart (review r1).
   */
  #covered = false;
  cover(on: boolean): void {
    if (on === this.#covered) return;
    this.#covered = on;
    if (!on) { this.invalidate(); return; }
    this.#endPan();
    paneFrames.cancel(this.#job);
    if (this.#pinned) this.#unpin();
    this.undrawn();
  }
  /** Let go of a finger's pin and of the pointer: the pane's card goes at its next drawing (a pane left drawn under a maximized map, review r3). */
  dismiss(): void { if (this.#pinned) this.#unpin(); this.pointer = null; this.invalidate(); }
  /** Its name for the hover and the Range tool (`id`). */
  protected get paneSource(): RangePane { return this.#source; }
  /**
   * Take the pane off the page for good (a second Depth pane closed, depth-copies.ts): nothing of it is sized, drawn or watched any more, and its
   * cards go with it.
   */
  protected dispose(): void {
    this.#covered = true; this.#endPan();
    paneFrames.cancel(this.#job);
    if (this.#pinned) this.#unpin();
    this.undrawn();
    this.#resizer.disconnect(); unsharpen(this.#sharp); timePanes.delete(this);
    this.root.remove();
  }
  get #left(): number { return leftGutter(this.store.state); }
  protected palette = PALETTES.light!;
  /** Its drawing in the panes' turns (pane-frames.ts): ahead of the others while the hand moves on it. */
  readonly #job: PaneJob = { run: () => this.#prepare(), first: () => this.#pointer !== null && performance.now() - this.#handAt < HAND_MS };
  /** What the map does with a gesture on the time axis these panes share with it (set by `useTimeGestures`). */
  #time: ReturnType<HeatPane['timeGestures']> | null = null;
  /** What the map does with a wheel turn over a pane: it zooms the time axis they share (set by `useTimeGestures`). */
  #wheel: HeatPane['timeWheel'] | null = null;
  /**
   * A mouse press with the main button that may become a drag moving the time axis the panes share with the map (Karl, 2026-11-17: a pane, even
   * maximized, could not be moved): the pointer, where it was pressed and last moved to, and whether it has gone far enough to be a drag.
   */
  #pan: { id: number; x0: number; x: number; moved: boolean } | null = null;
  #pinned: Pt | null = null;
  /** The pin is of a time, the page's one reading: it goes once another pane or the map takes the reading or lets go of it (`#pinTaken`). One of the pane's own thing (`pinPoint`) does not. */
  #pinReads = false;
  #source: RangePane;
  /** What sizes and draws it for a sharp picture, and what watches its canvas's size: let go of when the pane is taken off the page (`dispose`). */
  readonly #sharp: { resize(): void; paint(): void };
  readonly #resizer: ResizeObserver;
  /** Where the pointer (or the pinned finger) is, in the page, for a popup that is a page element rather than canvas drawing. */
  #pointer: { x: number; y: number } | null = null;
  /** When the hand last moved here (pointed, pinned or left): its drawings go first in the panes' turns for `HAND_MS` after (pane-frames.ts). */
  #handAt = -Infinity;
  protected get pointer(): { x: number; y: number } | null { return this.#pointer; }
  protected set pointer(p: { x: number; y: number } | null) { this.#pointer = p; this.#handAt = performance.now(); }
  /** The Range tool (set by the page), and a stretch of time being selected here: where the drag began, and where a finger last was. */
  #range: RangeTool | null = null;
  #selecting: { x: number; id: number } | null = null;
  #touchSelect: { start: Pt; at: Pt } | null = null;

  /**
   * `cls` names its kind (its class and, unless `id` is given, its name for the hover and the Range tool); a second pane of a kind has a name of
   * its own (`id`: a Depth pane's copy, `depth:2`, depth-copies.ts), so the pointer over one is not taken for the pointer over the other.
   */
  constructor(host: HTMLElement, protected store: Store, protected view: View, cls: string, id: RangePane = cls as RangePane) {
    this.root.className = `pane ${cls}`; this.head.className = 'pane-head';
    this.root.append(this.head, this.canvas); host.append(this.root);
    this.ctx = this.canvas.getContext('2d')!;
    this.#resizer = new ResizeObserver(() => this.#resize());
    this.#resizer.observe(this.canvas);
    // A pane that is not shown keeps its canvas of no size: drawing it would draw nothing.
    this.#sharp = { resize: () => this.#resize(), paint: () => { if (!this.#covered && this.canvas.getBoundingClientRect().width > 0) this.#prepare(); } };
    sharpens(this.#sharp);
    const source = this.#source = id;
    timePanes.add(this);
    // A drag across a pane selects a stretch of time for the Range tool while it is armed, or with Ctrl (Cmd on a Mac) held. Otherwise a drag with
    // the main button moves the time axis the panes share with the map, as a finger's does: not from a table's rows it chooses (`ownsPress`), and
    // only once it has gone DRAG_MIN_PX, so a click (a table's row, a Bar stats candle) and a double click (maximize) stay what they were.
    this.canvas.addEventListener('pointerdown', e => {
      this.rangeGesture = false;
      if (e.pointerType === 'touch') return;
      this.#endPan();
      const x = e.clientX - this.canvas.getBoundingClientRect().left - this.#left;
      if (this.#range && selects(this.#range.armed, e) && x >= 0 && x <= this.plotW) {
        this.rangeGesture = true; this.#selecting = { x, id: e.pointerId }; this.#range.begin({ t: this.#timeAt(x), p: null }, source); this.canvas.setPointerCapture(e.pointerId);
        return;
      }
      this.#mouseAt(e);
      if (e.button !== 0 || !this.#time || x < 0 || this.ownsPress(x)) return;
      this.#pan = { id: e.pointerId, x0: x, x, moved: false };
      this.canvas.setPointerCapture(e.pointerId);
    });
    // A drag that moved the axis ends in no click: the table's row or the candle under where it was let go is not chosen.
    this.canvas.addEventListener('pointerup', e => { const pan = this.#pan; if (!pan || e.pointerId !== pan.id) return; if (pan.moved) this.rangeGesture = true; this.#endPan(); });
    // A drag the browser took away, or a capture lost, lets go of the map too: left held, the map would stop following the market.
    // A Range selection the browser took away is cancelled the same way: left set, every hover moved it and the next release ended it.
    const lost = (e: PointerEvent): void => {
      if (e.pointerId === this.#pan?.id) this.#endPan();
      if (this.#selecting && e.pointerId === this.#selecting.id) { this.#selecting = null; this.#range?.cancel(); }
    };
    this.canvas.addEventListener('pointercancel', lost);
    this.canvas.addEventListener('lostpointercapture', lost);
    // The wheel zooms the time axis the panes share with the map, as it does on the map's time strip.
    this.canvas.addEventListener('wheel', e => {
      if (!this.#wheel) return;
      e.preventDefault();
      const x = e.clientX - this.canvas.getBoundingClientRect().left - this.#left;
      this.#wheel(Math.max(0, Math.min(this.plotW, x)), this.plotW, e);
    }, { passive: false });
    this.canvas.addEventListener('pointerup', e => {
      const sel = this.#selecting; if (!sel || !this.#range) return;
      const x = e.clientX - this.canvas.getBoundingClientRect().left - this.#left; this.#selecting = null;
      this.#range.end({ t: this.#timeAt(x), p: null }, Math.abs(x - sel.x) < DRAG_MIN_PX);
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const r = this.canvas.getBoundingClientRect(), x = e.clientX - r.left - this.#left, y = e.clientY - r.top;
      this.#mouseAt(e);
      if (this.#selecting) this.#range?.move({ t: this.#timeAt(x), p: null });
      const pan = this.#pan;
      if (pan && e.pointerId === pan.id) {
        // The button let go without an up reaching the pane (review r1): the drag ends there, rather than panning on with a plain hover.
        if (e.pointerType === 'mouse' && !(e.buttons & 1)) this.#endPan();
        else {
          if (!pan.moved && Math.abs(x - pan.x0) >= DRAG_MIN_PX) { pan.moved = true; this.#time?.down?.({ x: pan.x0, y }); this.#time?.panStart?.({ x: pan.x0, y }); }
          if (pan.moved) { this.#time?.pan?.({ x: x - pan.x, y: 0 }, { x, y }, { x: 0, y: 0 }); pan.x = x; }
        }
      }
      this.canvas.style.cursor = this.#pan?.moved ? 'grabbing' : this.#range?.armed && x <= this.plotW ? 'crosshair' : '';
      if (x < 0) { this.store.set({ hover: null }); return; }
      // Where the pane answers the pointer itself (Bar stats' View column), the time the panes share is left alone, and only it is drawn again.
      // A drag moving the axis passes over a table as over the plot: its rows are not lit for a release that chooses none (review r1).
      if (!this.#pan?.moved && this.ownsPoint(x)) { if (this.store.state.hover) this.store.set({ hover: null }); this.invalidate(); return; }
      // Over the price axis the pointer reads the right edge of the plot, so a pane past its newest point keeps showing that (readAt).
      this.store.set({ hover: { t: this.view.tOf(Math.min(x, this.plotW), this.plotW), price: null, y, source } });
    });
    // Off its table no time was read, so letting go of the time draws nothing: the pane draws itself again.
    this.canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { this.pointer = null; if (this.store.state.hover) this.store.set({ hover: null }); else this.invalidate(); } });
    bindTouch(this.canvas, new GestureRecognizer(this.#touchHandlers()), () => this.#left);
  }

  /** Let the panes' finger gestures, mouse drags and wheel turns move the map's time axis (called once the map exists). */
  useTimeGestures(time: ReturnType<HeatPane['timeGestures']>, wheel: HeatPane['timeWheel']): void { this.#time = time; this.#wheel = wheel; }
  /** Let go of a mouse drag on the axis, if one is held: the map decides whether it follows the market on (its `panEnd`). */
  #endPan(): void {
    const pan = this.#pan; if (!pan) return;
    this.#pan = null;
    if (this.canvas.hasPointerCapture(pan.id)) this.canvas.releasePointerCapture(pan.id);
    if (pan.moved) { this.canvas.style.cursor = ''; this.#time?.panEnd?.(null); }
  }
  /**
   * Let a drag across the pane select a stretch of time for the Range tool, and put the tool's button for this pane in its header, before its
   * menu and close button (layout.ts `#mover`): a drag here sums up this pane without looking for the map's Select (Karl, 2026-11-13).
   */
  useRange(range: RangeTool): void {
    this.#range = range;
    const button = range.paneButton(this.#source), tools = this.head.querySelector(':scope > .pane-tools');
    if (tools) tools.prepend(button); else this.head.append(button);
  }
  /** Tell the Range tool this pane drew again (its summary of a selection made in it is worked out again, at most once a second). */
  protected rangeChanged(): void { this.#range?.paneChanged(this.#source); }
  /** What the pane stands for changed before it drew again: the Range tool reads its summary after its next drawing (`RangeTool.paneLater`). */
  protected rangeStale(): void { this.#range?.paneLater(); }
  /** The time at `x`, held inside the plot. */
  #timeAt(x: number): number { return this.view.tOf(Math.max(0, Math.min(this.plotW, x)), this.plotW); }

  /**
   * A tap pins the readout at that time (tap it again to let it go), holding and dragging scrubs it, and dragging or pinching moves
   * the time axis the panes share with the map. Everything else about the finger is the map's business, so it is handed over.
   */
  #touchHandlers(): GestureHandlers {
    const pin = (p: Pt): void => {
      if (p.x < 0 || p.x > this.plotW) { this.#unpin(); return; }
      this.#pinned = p; this.#pinReads = true; this.pinChanged();
      const box = this.canvas.getBoundingClientRect(); this.pointer = { x: box.left + this.#left + p.x, y: box.top + p.y };
      this.store.set({ hover: { t: this.view.tOf(p.x, this.plotW), price: null, y: p.y, source: this.#source, touch: true } });
    };
    return {
      down: p => this.#time?.down?.(p),
      tap: p => { if (this.claimTap(p)) return; if (this.#pinned && !this.#pinTaken() && Math.hypot(this.#pinned.x - p.x, this.#pinned.y - p.y) < 28) this.#unpin(); else pin(p); },
      doubleTap: p => { this.#unpin(); this.#time?.doubleTap?.(p); },
      hold: pin, holdMove: pin,
      panStart: p => {
        this.#unpin();
        if (this.#range?.armed && p.x <= this.plotW) { this.#touchSelect = { start: p, at: p }; this.#range.begin({ t: this.#timeAt(p.x), p: null }, this.#source); return; }
        this.#time?.panStart?.(p);
      },
      pan: (d, p, v) => { this.dragged(d.y); if (this.#touchSelect) { this.#touchSelect.at = p; this.#range?.move({ t: this.#timeAt(p.x), p: null }); return; } this.#time?.pan?.(d, p, v); },
      panEnd: v => {
        const touch = this.#touchSelect;
        if (touch) { this.#touchSelect = null; if (v === null) this.#range?.cancel(); else this.#range?.end({ t: this.#timeAt(touch.at.x), p: null }, Math.abs(touch.at.x - touch.start.x) < DRAG_MIN_PX); return; }
        this.#time?.panEnd?.(v);
      },
      pinchStart: info => { this.#unpin(); this.#time?.pinchStart?.(info); },
      pinch: info => this.#time?.pinch?.(info),
      pinchEnd: () => this.#time?.pinchEnd?.(),
      cancel: () => { if (this.#touchSelect) { this.#touchSelect = null; this.#range?.cancel(); } this.#time?.cancel?.(); },
    };
  }
  #unpin(): void {
    this.#dropPin();
    if (this.store.state.hover?.touch) this.store.set({ hover: null }); else this.invalidate();
  }
  /**
   * Let go of a finger's pin here; the pointer the pin set goes with it (left set, a table on a plate stayed over the chart after the finger had let go).
   * `rows`: and of the rows a finger holds lit in the pane's tables.
   */
  #dropPin(rows = true): void { this.#pinned = null; this.pointer = null; if (rows) this.pinChanged(); }
  /**
   * Whether a finger's pin here reads nothing any more: the page's one reading is another pane's or the map's now, or was let go of there (a pan, a
   * pinch, a double tap). Left standing, the next tap on its place only let it go, and a table on a plate stayed (Neon, 2026-12-14).
   */
  #pinTaken(): boolean { const hv = this.store.state.hover; return this.#pinReads && !(hv?.touch && hv.source === this.#source); }
  /** A mouse or pen is on the pane: the pointer is its own from here, no longer the one a finger's pin left. */
  #mouseAt(e: PointerEvent): void { if (this.#pinReads) this.#pinned = null; this.pointer = { x: e.clientX, y: e.clientY }; }
  /**
   * Take the page's reading for what a finger chose of this pane's own (the Depth pane's row it holds lit, pane-table.ts `holdTap`), as a pin here
   * takes it, where the reading is one `from` names (another Depth pane's): it goes, and a finger's pin there with it. A pin here stays, and so does
   * a reading on the map or another kind of pane, which lights no Depth band. One reading among the Depth panes, so one Depth band lit (review of
   * 74680393: a row tapped in one Depth pane lit beside another pane's pinned band).
   */
  protected takeReading(from: (source: string) => boolean): void {
    const hv = this.store.state.hover;
    if (!hv || hv.source === this.#source || !from(hv.source)) return;
    for (const pane of timePanes) if (pane !== this && pane.#source === hv.source && pane.#pinned) pane.#dropPin();
    this.store.set({ hover: null });
  }
  /**
   * Pin the pointer at `p` (plot coordinates) for what the pane itself answers there (a script's tag, past the plot): no time is pinned, and
   * the pin goes as any does, with a tap near it or the pane hidden, or by `unpinPoint` (the pane's own thing tapped again).
   */
  protected unpinPoint(): void { this.#unpin(); }
  protected pinPoint(p: Pt): void {
    const box = this.canvas.getBoundingClientRect();
    this.#pinned = p; this.#pinReads = false; this.pointer = { x: box.left + this.#left + p.x, y: box.top + p.y };
    if (this.store.state.hover) this.store.set({ hover: null }); else this.invalidate();
  }
  /** Whether the last press began a Range selection: the click it ends in is the selection's, not a click on the pane. */
  protected rangeGesture = false;
  /** Whether the pane answers the pointer at `x` (plot coordinates) itself, rather than as a time on the axis the panes share. */
  protected ownsPoint(_x: number): boolean { return false; }
  /** Whether a mouse press at `x` (plot coordinates) is the pane's own (a table's row it chooses), rather than the start of a drag on the time axis. */
  protected ownsPress(_x: number): boolean { return false; }
  /** Whether a tap at `p` (plot coordinates) is the pane's own (a row of its table), rather than one that pins the readout. */
  protected claimTap(_p: Pt): boolean { return false; }
  /** A finger dragged across the pane went `dy` px down: what is taller than the pane follows it (a phone's Bar stats). */
  protected dragged(_dy: number): void {}
  /** A finger's pin was set, moved or let go of: what a tap held for the pane itself goes with it (the Depth pane's row, pane-table.ts `holdTap`). */
  protected pinChanged(): void {}
  /** Header element, the grip target for drag-reordering. */
  get header(): HTMLElement { return this.head; }
  get plotW(): number { return Math.max(1, this.w - gutter(this.store.state)); }
  setPalette(name: string): void { this.palette = paletteOf(name); this.invalidate(); }
  /**
   * Draw again in the panes' turns (pane-frames.ts: at the next frame, or one or two later while other panes draw), unless the canvas has no
   * width: a pane not on screen asks for nothing (on a phone the panes under the map sit in tabs, and the shown tab's data changes asked the
   * hidden ones for frames several times a second, each only to find it had no room). Its canvas getting a width again (the resize) draws it.
   * `urgent`: at the next frame whatever the turns, for the map's window moved by a hand, which every pane must follow in the same frame.
   */
  invalidate(urgent = false): void { if (!this.#hidden && !this.#covered) paneFrames.request(this.#job, urgent); }
  #resize(): void {
    // Hidden is no width (closed, or a phone tab not shown); a pane squeezed to no height still draws its header's readout and its marks.
    const r = this.canvas.getBoundingClientRect(), hidden = r.width < 1, was = this.#hidden;
    this.#canvasW = Math.max(1, Math.floor(r.width)); this.h = Math.max(1, Math.floor(r.height)); this.dpr = pixelRatio();
    this.canvas.width = Math.round(this.#canvasW * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
    this.#hidden = hidden;
    // Hidden now: the pane draws nothing once, as it did each frame before (its table, card and marks are put away), then waits.
    if (hidden) { this.#endPan(); if (!was) this.#prepare(); return; }
    // Urgent: the canvas was just cleared by its new size, and is blank until it draws (a splitter dragged, a pane maximized or given back).
    this.invalidate(true);
  }
  #afterMask: (() => void) | null = null;
  /** Schedule a pane table draw after the replay mask and range band so a right-aligned plate over the plot is never erased by the mask. */
  protected deferOverlay(fn: () => void): void { this.#afterMask = fn; }
  #runOverlay(): void {
    const fn = this.#afterMask; this.#afterMask = null;
    if (!fn) return;
    this.ctx.font = '11px ui-sans-serif, system-ui, sans-serif'; this.ctx.textBaseline = 'middle';
    this.ctx.globalAlpha = 1; this.ctx.lineWidth = 1; this.ctx.setLineDash([]);
    fn();
  }
  #prepare(): void {
    const left = this.#left;
    this.w = Math.max(1, this.#canvasW - left);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.ctx.clearRect(0, 0, this.#canvasW, this.h);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, this.dpr * left, 0);
    this.ctx.font = '11px ui-sans-serif, system-ui, sans-serif'; this.ctx.textBaseline = 'middle';
    if (this.view.t1 > this.view.t0 && this.w > 1) {
      this.cursorT = null; this.scaleAt = null; this.leftTag = false; this.#afterMask = null; this.#column = null; this.#tagged = [];
      if (this.#pinned && this.#pinTaken()) this.#dropPin(this.store.state.hover !== null);
      this.#grid(); this.draw(); this.#paintRead(); this.#replayMask(); this.#rangeBand(); this.#runOverlay(); this.#crosshair();
    } else { if (this.#pinned) this.#unpin(); this.undrawn(); }
  }
  /** A figure on the pane's own scale, at the height `y` (heat-pane.ts `scaleText`: where a phone has it). */
  protected scaleSays(text: string, y: number): void {
    if (this.#tagged.some(at => Math.abs(at - y) < TAG_H - 1)) return;      // a line's own figure stands there
    scaleText(this.ctx, this.store.state, text, this.w, y, this.palette.panel);
  }
  /** The heights the lines' own figures took in this drawing. */
  #tagged: number[] = [];
  /** On a phone, the figures at the lines' ends as tags in the price strip (end-tags.ts). Before the scale's figures, which give way to them. */
  protected endTags(tags: readonly EndTag[], height = this.h): void {
    if (!isPhone()) return;
    const { ctx, palette: p } = this, wide = SLIM ? scaleW(this.store.state) : AXIS_W, placed = placeTags(tags, height);
    this.#tagged = placed.map(tag => tag.y);
    ctx.save(); ctx.textAlign = 'center'; ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const tag of placed) {
      ctx.fillStyle = tag.color; ctx.fillRect(this.w - wide + 1, tag.y - TAG_H / 2, wide - 2, TAG_H);
      ctx.fillStyle = textOn(tag.color, 1, p); ctx.fillText(short(tag.text), this.w - wide / 2, tag.y + 0.5, wide - 4);
    }
    ctx.restore();
  }
  #grid(): void {
    const { ctx, palette: p, view: v } = this, pw = this.plotW;
    ctx.strokeStyle = p.line; ctx.globalAlpha = 0.6; ctx.beginPath();
    for (const t of timeTicks(v.t0, v.t1, pw)) { const x = Math.round(v.xOf(t, pw)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, this.h); }
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = p.panel; ctx.fillRect(this.w - AXIS_W, 0, AXIS_W, this.h);
  }
  /** The Range tool's selection, as a lightly shaded band across the pane between dashed edges (a box on the map is its stretch of time here). */
  #rangeBand(): void {
    const sel = this.store.state.range; if (!sel) return;
    const { ctx, palette: p } = this, pw = this.plotW;
    const x0 = Math.max(0, this.view.xOf(sel.t0, pw)), x1 = Math.min(pw, this.view.xOf(sel.t1, pw));
    if (x1 <= x0) return;
    ctx.save(); ctx.fillStyle = p.text; ctx.globalAlpha = 0.07; ctx.fillRect(x0, 0, x1 - x0, this.h); ctx.globalAlpha = 1;
    ctx.strokeStyle = p.text; ctx.setLineDash([5, 4]); ctx.beginPath();
    for (const x of [x0, x1]) if (x > 0 && x < pw) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, this.h); }
    ctx.stroke(); ctx.restore();
  }
  /**
   * The time under the pointer as a vertical line in every pane, and in the pane the pointer is over (or a finger pinned) its height as a
   * horizontal line too, as on the map, with the value at that height in a tag on the scale where the pane says it (`scaleAt`).
   */
  #crosshair(): void {
    const hv = this.store.state.hover; if (!hv) return;
    const { ctx, palette: p } = this;
    const x = this.view.xOf(this.cursorT ?? hv.t, this.plotW);
    if (x < 0 || x > this.plotW) return;
    ctx.strokeStyle = p.muted; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, this.h);
    const here = this.crossY && hv.source === this.#source && hv.y >= 0 && hv.y <= this.h;
    if (here) { const y = Math.round(hv.y) + 0.5; ctx.moveTo(0, y); ctx.lineTo(this.plotW, y); }
    ctx.stroke(); ctx.setLineDash([]);
    const text = here ? this.scaleAt?.(hv.y) ?? null : null;
    if (!text) return;
    ctx.save();
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tagH = 16, top = Math.round(Math.max(0, Math.min(this.h - tagH, hv.y - tagH / 2))), wide = SLIM ? Math.max(AXIS_W, Math.ceil(ctx.measureText(text).width) + 6) : AXIS_W, left = this.w - wide;
    ctx.fillStyle = p.text; ctx.fillRect(left, top, wide, tagH);
    ctx.fillStyle = p.bg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, left + wide / 2, top + tagH / 2 + 0.5);
    // The same value at the plot's left end, where the pane asks for it (`leftTag`): the eye need not cross the pane to the scale.
    if (this.leftTag) { const w = Math.ceil(ctx.measureText(text).width) + 10; ctx.fillStyle = p.text; ctx.fillRect(0, top, w, tagH); ctx.fillStyle = p.bg; ctx.fillText(text, w / 2, top + tagH / 2 + 0.5); }
    ctx.restore();
  }
  /** The column read, as `reads` took it while the pane drew. */
  #column: { from: number; to: number } | null = null;
  /**
   * The column this pane's readout, card and table speak of, from its start to its end in time: said by the pane as it draws, at every drawing,
   * and shaded over what it drew while a pointer reads the time axis (column-read.ts; what the column holds shows the stronger for it). Under
   * another pane's pointer it is shaded where that pointer stands in it; past the newest column, or at a gap, only this pane's own pointer reads
   * the column beside it. Not while a stretch is being selected: the Range tool speaks of them all.
   */
  protected reads(from: number, to: number): void {
    const { hover, range } = this.store.state;
    if (hover && !range?.draft && (this.pointer !== null || (hover.t >= from && hover.t < to))) this.#column = { from, to };
  }
  #paintRead(): void {
    const c = this.#column, pw = this.plotW;
    if (c) paintColumn(this.ctx, this.palette, this.view.xOf(c.from, pw), this.view.xOf(c.to, pw), pw, 0, this.h);
  }
  /** The value at a height of the pane, for the crosshair's tag on the scale: set by the pane as it draws (null: no tag, the line alone). */
  protected scaleAt: ((y: number) => string | null) | null = null;
  /** Whether the crosshair's value tag shows at the plot's left end too: set by the pane as it draws (off unless it says so, as where its table stands over that end). */
  protected leftTag = false;
  /** Whether the pointer's height means anything in this pane (a table's rows take no horizontal line). */
  protected crossY = true;
  /** Where the readout stands when it is not under the pointer (past the newest point it shows the newest): the cursor is drawn there. Set by `draw`. */
  protected cursorT: number | null = null;
  protected abstract draw(): void;
  /** Replay: what came after its moment is not shown, as on the map. */
  #replayMask(): void {
    if (!replaying()) return;
    const x = Math.max(0, Math.min(this.plotW, this.view.xOf(pageNow(), this.plotW)));
    if (x < this.plotW) { this.ctx.fillStyle = this.palette.bg; this.ctx.fillRect(x, 0, this.plotW - x, this.h); }
  }
  /** The pane was asked to draw but cannot (it is hidden, or has no size): let go of anything it put outside its canvas. A pin it holds is released first (and only its own, so a pin on another pane stays), or the card would come back at the same spot the next time the tab is shown. */
  protected undrawn(): void {}
}

/** Where the OI pane's bars come from when it is not the chart market alone: the venues added together, or the market standing in. */
export function oiSourceText(state: Pick<AppState, 'oiParts' | 'oiInstrument' | 'seriesInstrument'>, counted?: number): string | null {
  if (state.oiParts.length > 1) return counted !== undefined && counted < state.oiParts.length ? t('{n} of {m} venues', { n: counted, m: state.oiParts.length }) : t('{n} venues added together', { n: state.oiParts.length });
  return state.oiInstrument && state.oiInstrument !== state.seriesInstrument ? t('from {venue}', { venue: `${venueLabel(state.oiInstrument)} ${state.oiInstrument.split(':').slice(1).join(':')}` }) : null;
}

/** The Depth pane's Liquidation levels series: the Depth series' shape, the rows it was built from and the row each pixel column draws (-1: none; `liqColumnRows`: the row in force at its end), and what it was built for. */
type LiqSeries = {
  key: string; series: { t0: number; t1: number; w: number; radii: readonly number[]; answer: DepthAnswer }; rowAt: Int32Array; rows: LiqRow[];
  /** The history bucket each band reads (-1: none), and the bands asked beyond its reach (or, from the rollups, not one of their bands). */
  idx: number[]; omitted: number[];
  /** The buckets' outer edges (percentages of the mark): a band's figure reaches `edges[idx[j]]`, where the map shades it (depth-zone.ts). */
  edges: readonly number[];
  /** The stretch of the view whose history is Plus and closed to this visitor (`LiqHistory.closedBefore`), from where the recording begins, or null. */
  closed: { from: number; to: number } | null;
  /** Where what is closed to this visitor ends (`LiqHistory.closedBefore`, not cut to the view, so a view wholly closed draws and reads nothing), or -Infinity. */
  closedTo: number;
  /** The stretches nothing can fill (depth-gaps.ts), marked as such. */
  gaps: LiqGap[];
  /**
   * Where only the orders are missing in a view of liquidations with stops, the liquidations' own rows and the column each draws in place of
   * the view's (-1: none; `filledColumns`), or null. Read and drawn, never published: the Range summary keeps the view's own rows.
   */
  filled: { rows: LiqRow[]; rowAt: Int32Array } | null;
  /** What it shows (`liq-view.ts`), how long a row stands without a later one (90 minutes; a rollup's four hours and that), whether it is the rollups. */
  view: LiqView; holdMs: number; wide: boolean;
  /** The profitable traders' orders the view shows are not on the server for some of this stretch (`LiqHistory.ordersAbsent`): said, never borrowed. */
  absent: boolean;
  /** The take profits, a layer of their own (a dashed line), in the same shape: per column and band, below the price (`bid`) and above. */
  takes: { bid: Float32Array; ask: Float32Array; bidCoin: Float32Array; askCoin: Float32Array; rowAt: Int32Array } | null;
  /** The take profits' rows, which the table and the header read at a moment as they read `rows` (null: none drawn). */
  takeRows: LiqRow[] | null;
};
/**
 * A difference as the Depth pane and the Liquidity Tracker's header write it, with its sign (a minus sign, not a hyphen): in the page's units
 * (units.ts), dollars as the page writes them, coins as the tables do (`tableSigned`: three significant figures, a fraction never 0).
 */
const signedText = (value: number): string => inCoins() ? tableSigned(value) : `${value >= 0 ? '+' : '−'}${usd(Math.abs(value))}`;
/** A readout figure's class where it is buying less selling: the buy colour above zero, the sell colour below, none at zero (never the plain text
 * colour for a figure that leans: in Terminal that is the buy colour whatever the sign; Karl, 2026-11-22). */
const leanClass = (value: number): string => value > 0 ? ' class="bid"' : value < 0 ? ' class="ask"' : '';
/** The Depth table's figures: three significant figures (263M, 1.38B), so its columns stay narrow enough to sit beside the plot. */
const tableFigures = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
export const tableText = (value: number): string => Number.isFinite(value) ? tableFigures.format(value) : '–';
/** An amount in the Depth pane's units: dollars as the page writes them, coins to three significant figures (0.0125, 5.51K), never a fraction rounded to 0. */
const amountText = (value: number, coins: boolean): string => coins ? tableText(value) : usd(value);
export const tableSigned = (value: number): string => Number.isFinite(value) ? `${value >= 0 ? '+' : '−'}${tableFigures.format(Math.abs(value))}` : '–';
/** Why typed bands cannot be used, in words. */
function bandError(code: 'empty' | 'number' | 'range' | 'count' | 'repeat'): string {
  return code === 'empty' ? t('Type at least one band.') : code === 'number' ? t('Use numbers only, for example 0.25, 0.5, 1.')
    : code === 'range' ? t('Each band is from 0.05 to 50 %.') : code === 'count' ? t('At most six bands.') : t('Each band once.');
}

/** The Depth pane's columns drawn through a weighted lens, and what they were worked out from. */
interface LensHeld {
  bid: ArrayLike<number>; ask: ArrayLike<number>; takeBid: ArrayLike<number> | null; takeAsk: ArrayLike<number> | null; top: number; radii: string; kind: LensKind; strength: number;
  /** The columns the weights were read over (Even room reads the peaks of those, which a replay's moment widens). */
  cols: number;
  weights: Float64Array; wBid: Float32Array; wAsk: Float32Array; wTakeBid: Float32Array | null; wTakeAsk: Float32Array | null;
}
/**
 * The lens's switch (Karl, 2026-11-23): a magnifying glass drawn in the text's ink, whose glass fills with the buy colour, catches a glint and
 * glows while the lens is on (styles.css `.lens-btn`); a halo in the colour itself, so it reads on a light ground as on a dark one.
 */
function lensIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true');
  const part = (tag: string, cls: string, attrs: Record<string, string>): void => {
    const e = document.createElementNS(ns, tag); e.setAttribute('class', cls);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    svg.append(e);
  };
  part('circle', 'lens-glass', { cx: '6.6', cy: '6.6', r: '4.6' });
  part('path', 'lens-glint', { d: 'M3.9 5.6a2.9 2.9 0 0 1 2.2-2.1' });
  part('circle', 'lens-ring', { cx: '6.6', cy: '6.6', r: '4.6' });
  part('path', 'lens-handle', { d: 'M10.1 10.1l4 4' });
  return svg;
}

/**
 * Depth over time in nested bands (depth-settings.ts): for each moment, the bids and the asks within each distance of the books' own price,
 * asks up and bids down. Each band holds every one inside it, so the layers are drawn as rings, the strongest colour at the centre and the
 * lightest outside, with the widest band's edge outlined. The table at the right reads every band at the pointer's time (else the newest), a
 * click on a row brings that band forward (drawn with the ones inside it, at its own scale, and judged by Highlights), and the header reads it.
 */
/** The liquidation levels' history every Depth pane reads (made at the first one's start), and the panes told when an answer lands. */
// The history is shared with the main pane's Liquidations layer (liq-history-shared.ts).
const depthHistory = sharedLiqHistory;
const depthHistoryChanged = liqHistoryChanged;

/** The levels are read about every half an hour: past two of those a phone's plate says how old they are. */
const LEVELS_OLD_MIN = 60;
export class DepthPane extends TimePane {
  #series: { t0: number; t1: number; w: number; radii: readonly number[]; answer: DepthAnswer; ids?: readonly string[]; answeredAt?: number } | null = null;
  /** How far the liquidation history's buckets reach (a fraction of the price), once its index is read: bands past it are not drawn. */
  #liqReach: number | null = null;
  /** The bands last drawn for a view and the bands asked (`viewKey|bands`), for the Range summary's key. */
  #liqDrawn: { key: string; radii: readonly number[] } | null = null;
  /** What the pane said last instead of drawing liquidation levels (none recorded yet, out of reach), or '' (drawn, or loading); the reach then. */
  #liqSay = ''; #liqReachSaid: number | null = null;
  /** What the pane drew last, for its Range summary (range/depth-lines.ts): the same object while that does not change. */
  #held: DepthPaneHeld | null = null;
  get rangeHeld(): DepthPaneHeld | null { return this.#held; }
  /** What a snapshot of the pane is for, now: the source, the books counted (the order book's: Venues, the page's one choice) and the bands. */
  rangeKey(state: AppState): string {
    const setup = this.setup;
    if (setup.source() !== 'liq') return depthHeldKey('book', bookIds(state), bandsOf(setup.bands('book')));
    // Liquidation levels: what they show, and the bands the pane draws: those within the history's reach once it is known, or as last drawn
    // for this view and these bands (the rollups have bands of their own: `#liqSeries`).
    const reach = this.#liqReach, bands = bandsOf(setup.bands('liq')), view = viewKey(setup.view()), drawn = this.#liqDrawn;
    const radii = drawn?.key === `${view}|${bands.join(',')}` ? drawn.radii : reach === null ? bands : bands.filter(r => r <= reach * (1 + 1e-9));
    // Under the tiers, where the history is closed now (null while a pass counts): a snapshot of another cutoff is not summed. A wide view's
    // rollups too once Plus went, whatever the loader's wide flag still says: only a drawing changes it (Sol r2, P2-1).
    const cutoff = plusTiers() ? this.#history.closedBefore(Date.now()) : null;
    return depthHeldKey('liq', [], radii, view, cutoff);
  }
  /** Why the liquidation levels have nothing to sum up, or '': another coin, or every band beyond the history's reach. */
  rangeEmpty(coin: string): string {
    if (this.setup.source() !== 'liq') return '';
    if (coin !== 'BTC') return t('Liquidation levels are for BTC only for now.');
    const reach = this.#liqReach;
    if (reach !== null && !bandsOf(this.setup.bands('liq')).some(r => r <= reach * (1 + 1e-9))) return t('Liquidation levels reach ±{pct} % at most.', { pct: reach * 100 });
    return this.#liqSay;
  }
  #publish(held: DepthPaneHeld | null): void { if (held !== this.#held) { this.#held = held; this.rangeChanged(); } }
  #key = ''; #busy = false;
  /** When the last request was made, and how long the worker took to answer it (the live edge is asked again on a clock that allows for it). */
  #askedAt = 0; #tookMs = 0;
  /** The candles the highlight is judged on (`depth-bars.ts`), and what it says for each pixel column of the answer drawn (0, BIDS, ASKS), worked out when either changes, not on every frame the pointer moves. */
  #bars: DepthBars;
  #marks: { series: object; key: string; marks: Uint8Array } | null = null;
  /** The watched band's own columns of an answer, for Highlights judged a pixel column at a time. */
  #watchedCols: { answer: DepthAnswer; band: number; bid: Float32Array; ask: Float32Array } | null = null;
  /** The pane is too short for a popup drawn on it, so where the table is not drawn what the pointer is over is said in a page element. */
  #card = new HoverCard();
  #lines: InfoLine[] | null = null;
  /**
   * The bands' figures on the pane (pane-table.ts): a click on a row brings that band forward, or puts it back; a row under the pointer lights its
   * band on the chart and the map as the pointer over that band does (`rowBand`), and a finger's tap holds it so, as a tap on the chart does.
   */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn), holdTap: true }, row => this.#clickRow(row));
  /** The bands drawn as terraces (depth-look.ts), cached: a pointer move only copies them. */
  readonly #bandLayer = new BandLayer();
  /** The band under the pointer, lit with its neighbours (depth-look.ts), and the one lit last (kept while the pointer stays near its edges). */
  readonly #litPainter = new LitPainter();
  #lit: LitBand | null = null;
  /** The lit band as the map shades it (depth-zone.ts), worked out by this drawing (null: none lit) and shared once it is done (`#shareZone`). */
  #zone: DepthZone | null = null;
  /** Each band's history at a fixed step (depth-history.ts), read once the order book's table or card wants a rank, for where a reading stands in it. */
  readonly #bandHistory = new DepthHistory((ids, from, to, step) => this.hub.source.columns(ids, from, to, step, true), () => this.invalidate(), () => this.hub.sourceNow());
  get bandHistory(): DepthHistory { return this.#bandHistory; }
  /** The ranks last worked out, and of what (`rankKey`). */
  #ranks: { key: string; ranks: { bid: BandRank | null; ask: BandRank | null }[] } = { key: '', ranks: [] };
  /** The Sound box in the header (the depth sound's switch). */
  #bell = document.createElement('input');
  readonly #preset = document.createElement('select');
  /** The Bands control (its tip says the source's presets), and the menu it lists now (`presetMenu`, joined), filled again only when that changes. */
  #bandsLabel: HTMLElement | null = null;
  #presetList = '';
  readonly #edit = document.createElement('button');
  readonly #scale = document.createElement('select');
  readonly #tableBox = document.createElement('input');
  /** The lens (depth-lens.ts) on the plot's top left: its switch, its kind and its strength, the strength's figure beside it. */
  readonly #lensRoot = el('div', { class: 'depth-lens' });
  readonly #lensButton = el('button', { type: 'button', class: 'lens-btn' });
  readonly #lensKind = document.createElement('select');
  readonly #lensStrength = document.createElement('input');
  readonly #lensValue = el('span', { class: 'lens-value' });
  /** The strength while the slider moves, before it is let go of and written (null: the setting's). */
  #lensLive: number | null = null;
  /** The columns last drawn through the lens, and of what: a pointer move draws the same arrays, so the terraces' layer is not built again. */
  #lensHeld: LensHeld | null = null;
  readonly #source = document.createElement('select');
  /** With the levels as the source, what they show, named as the curve is, and pressed to choose it (the levels control). */
  readonly #levelsButton = el('button', { type: 'button', class: 'levels-btn', hidden: true });
  #bellLabel: HTMLElement | null = null;
  /** Whose books the bands add up (book-markets.ts), one choice with the Liquidity Tracker's. */
  readonly #venues: BookVenues;
  #panel: Panel | null = null;
  /** The liquidation levels' history (liq-history.ts), read a UTC day at a time while the pane shows Liquidation levels. */
  // The server's boundary decides what goes with a pass, sale or no sale. While Plus is not on sale the page closes nothing by itself: every
  // day is asked for, and only the gate's own refusal closes one (and the days before it).
  // One history for every Depth pane (depth-copies.ts): they share the map's time axis and read the same files, so a second pane asks for
  // nothing the first holds; an answer that lands redraws them all (`depthHistoryChanged`).
  readonly #history = depthHistory();
  #offHistory: () => void = () => {};
  /** The Liquidation levels series last built, with the row in force in each pixel column, kept until the history, the view or the bands change. */
  #liq: LiqSeries | null = null;
  /**
   * Where the history is closed to this visitor (Plus), a button on the pane says so and opens what Plus is: a page element, so that it
   * can be pressed and read like any other. Placed by each drawing at the closed stretch's near end (`#lockAt`, a plot x, or null: none).
   */
  readonly #lock = el('button', { type: 'button', class: 'plus-lock', hidden: true });
  #lockAt: number | null = null;
  /**
   * Its setup (depth-setup.ts): the page's own keys for the first Depth pane, its own record for a copy (depth-copies.ts). Nothing of the pane's
   * setup is read but through here.
   */
  readonly setup: DepthSetup;
  /** What a copy lets go of when it is taken off the page (`destroy`): the membership's listener and the header's fold. */
  #offPlus: () => void = () => {};
  #tune: Tune | null = null;
  /** Its row, plate and drawer on a phone (pane-head.ts), which shows the first Depth pane alone; and the figures behind what the row says. */
  #phone: PaneHead | null = null;
  #reading: (() => Reading) | null = null;
  readonly #onHistory = (): void => this.invalidate();
  constructor(host: HTMLElement, store: Store, view: View, private hub: Hub, setup: DepthSetup = firstDepthSetup(store)) {
    super(host, store, view, 'depth', setup.id);
    this.setup = setup;
    this.#offHistory = onLiqHistory(this.#onHistory);
    this.#bars = new DepthBars((ids, from, to, stepMs) => hub.source.columns(ids, from, to, stepMs));
    // A copy is named by its number ("Depth 2"), so the panes, the Range tool's list and a closed pane's undo tell them apart.
    const name = depthName(setup.n);
    this.head.innerHTML = `<strong></strong><span class="readout"></span>`;
    this.head.querySelector('strong')!.textContent = name;
    this.head.querySelector('strong')!.after(helpButton('depthPane'));
    // What the bands add up: the order book's resting orders, or the liquidation levels of Hyperliquid's BTC positions.
    const source = el('label', { class: 'ctl', tip: t('What the bands add up: the order book\'s resting bids and asks, or the liquidation levels of Hyperliquid\'s BTC positions (longs below the price, shorts above), from HyperTracker about every 30 minutes.') }, t('Source'));
    this.#source.append(new Option(t('Order book'), 'book'));
    if (liqLevelsUrl()) this.#source.append(new Option(t('Levels'), 'liq'));
    this.#source.onchange = () => this.setup.setSource(this.#source.value === 'liq' && liqLevelsUrl() ? 'liq' : 'book');
    source.append(this.#source);
    this.#levelsButton.setAttribute('aria-haspopup', 'dialog'); this.#levelsButton.setAttribute('aria-expanded', 'false');
    // The first pane opens the page's one choice (the liquidation column's too); a copy its own, which has no columns to split.
    // The first pane draws one series whatever the split (`depthView`): its control says what, and under a split of traders why. Either's
    // foot offers more Depth panes in words (`levelsOffers`: a pane for each column of a split, or another like this one).
    this.#levelsButton.onclick = () => {
      toggleLevels(this.#levelsButton, this.setup.levels(), this.setup.first ? { oneSeries: () => { const under = this.setup.allUnder(); return under ? depthUnderSplit(under) : ''; }, depthFrom: this.setup.id } : { hideSplit: true, depthFrom: this.setup.id });
    };
    // Whose books: the venues switched on, the chart market's, or the markets chosen (shared with the Liquidity Tracker).
    this.#venues = new BookVenues(store);
    // The bands: a preset, or the person's own (Edit… opens them in a panel).
    // Each source its own presets (`presetMenu`), listed by `#sync`.
    const bands = el('label', { class: 'ctl' }, t('Bands'));
    this.#bandsLabel = bands;
    this.#preset.onchange = () => {
      const source = this.setup.source(), value = this.#preset.value;
      const preset = presetReadable(source, value) ? value : (source === 'liq' ? LIQ_DEFAULT : DEPTH_DEFAULT).preset;
      this.#set({ preset, focus: null });
      if (preset === 'custom' && !this.#panel) this.#openEdit();
    };
    bands.append(this.#preset);
    this.#edit.type = 'button'; this.#edit.textContent = t('Edit…'); setTip(this.#edit, t('Set your own bands.'));
    this.#edit.onclick = () => this.#openEdit();
    // One group, so the header's rule that puts its last control at the right edge moves the select and its button together.
    const group = el('span', { class: 'ctl ctl-group' }, bands, this.#edit);
    const scale = el('label', { class: 'ctl', tip: `${t('Linear: heights in proportion to the money. Detail: the square root of it, so a thin inner band shows; the figures stay the money.')} ${t('The lens at the plot\'s top left, while on, bends the heights further.')}` }, t('Scale'));
    this.#scale.append(new Option(t('Linear'), 'linear'), new Option(t('Detail'), 'detail'));
    this.#scale.onchange = () => this.#set({ scale: this.#scale.value === 'detail' ? 'detail' : 'linear' });
    scale.append(this.#scale);
    // Dollars or the coin is the page's choice (units.ts, issue 9: the top bar's USD / coin button), not the pane's.
    const table = el('label', { class: 'ctl', tip: `${t('Each band\'s bids, asks and their difference in a table on the pane, at the pointer\'s time or the newest. Click a row to bring that band forward.')} ${t('× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.')}` });
    this.#tableBox.type = 'checkbox'; this.#tableBox.onchange = () => this.#set({ table: this.#tableBox.checked });
    table.append(this.#tableBox, t('Table'));
    // The lens (Karl, 2026-11-23): its switch, kind and strength together on the plot's top left, not in the header. The switch is a lens of its
    // own whose glass lights and glows while it is on; the kind and the strength are all its settings, so it has no settings key.
    setTip(this.#lensButton, t('Lens: the bands near the price drawn larger than the far ones, so a thin inner band has room. The table keeps the money.'));
    this.#lensButton.setAttribute('aria-label', t('Lens'));
    this.#lensButton.append(lensIcon(), el('span', {}, t('Lens')));
    this.#lensButton.onclick = () => this.#set({ lens: !this.#settings().lens });
    for (const kind of LENS_KINDS) this.#lensKind.append(new Option(kind === 'log' ? t('Log curve') : kind === 'width' ? t('Per % of price') : t('Even room'), kind));
    setTip(this.#lensKind, t('Log curve: heights on a logarithmic curve of the money, so small amounts show; the scale stays the money. Per % of price: each band\'s ring by its money per 1 % of price, so the wide outer rings shrink. Even room: each ring as tall at its busiest in view. With the last two the outer edge is not the total: the scale keeps its zero and the crosshair reads the moment under it.'));
    this.#lensKind.onchange = () => { const kind = this.#lensKind.value; if ((LENS_KINDS as readonly string[]).includes(kind)) this.#set({ lensKind: kind as LensKind }); };
    this.#lensStrength.type = 'range'; this.#lensStrength.min = '0'; this.#lensStrength.max = String(LENS_MAX); this.#lensStrength.step = '0.05';
    setTip(this.#lensStrength, t('How strongly the lens magnifies: 0 not at all, 2 the most.'));
    this.#lensStrength.setAttribute('aria-label', t('Lens strength'));
    // The plot follows the slider as it moves; the setting is written once it is let go of.
    this.#lensStrength.oninput = () => { this.#lensLive = Number(this.#lensStrength.value); this.#lensValue.textContent = this.#lensLive.toFixed(2); this.invalidate(); };
    this.#lensStrength.onchange = () => this.#set({ lensStrength: Number(this.#lensStrength.value) });
    this.#lensRoot.append(this.#lensButton, this.#lensKind, this.#lensStrength, this.#lensValue);
    // An extreme balance can sound; its band, how rare and the hours it is judged against are in the Sounds panel.
    const bell = document.createElement('label'); bell.className = 'ctl'; this.#bell.type = 'checkbox';
    this.#bell.onchange = () => setPanelSwitch(this.store, 'depthPane', this.#bell.checked);
    bell.append(this.#bell, t('Sound')); setTip(bell, panelSwitchTip('depthPane'));
    this.#bellLabel = bell;
    // The switches last, the table's at the right end (as on every pane).
    this.head.append(source, this.#levelsButton, this.#venues.root, group, scale, bell, table);
    this.root.append(this.#lensRoot);
    this.syncSound(); this.#sync(); this.#placeLens();
    if (setup.first) this.#phone = this.#phoneHead(name);
    this.#tune = addTune(this.head, [this.#venues.root, group, scale, bell, table], name, { fold: true });
    this.#lock.onclick = () => { togglePlus(this.#lock); };
    this.#armDay();
    this.root.append(this.#lock);
    // A pass that comes or goes opens or closes the older days: the series is built again from what may now be read.
    this.#offPlus = plus().subscribe(() => { this.#history.accessChanged(); this.#liq = null; this.invalidate(); this.rangeStale(); });
  }
  /** On a phone: the source is the row's slot, the lens a key beside it, and the settings are those of the source shown. */
  #phoneHead(name: string): PaneHead {
    const lens = el('button', { type: 'button', class: 'ph-lens', ariaLabel: t('Lens'), onclick: () => this.#set({ lens: !this.#settings().lens }) }, lensIcon());
    setTip(lens, t('Lens: the bands near the price drawn larger than the far ones, so a thin inner band has room. The table keeps the money.'));
    this.#lensKey = lens;
    const liq = (): boolean => this.setup.source() === 'liq';
    return new PaneHead(this.root, this.head, {
      name, tab: 'depth', help: 'depthPane', key: lens,
      ...(liqLevelsUrl() ? { slot: { label: t('Source'), options: () => [{ value: 'book', label: t('Book') }, { value: 'liq', label: t('Liq') }], value: () => liq() ? 'liq' : 'book', set: (v: string) => this.setup.setSource(v === 'liq' ? 'liq' : 'book') } } : {}),
      rows: (): (Row | null)[] => {
        const s = this.#settings(), d = liq() ? LIQ_DEFAULT : DEPTH_DEFAULT;
        return [
          ...(liq() ? [{ kind: 'key', label: t('Levels'), text: this.#levelsButton.textContent ?? '', press: () => this.#levelsButton.click(), more: true } satisfies Row] : this.#venues.rows()),
          rowOf(this.#preset, t('Bands'), d.preset),
          s.preset === 'custom' ? { kind: 'key', label: t('Your bands'), text: t('Edit…'), press: () => this.#openEdit(), more: true } : null,
          rowOf(this.#scale, t('Scale'), d.scale),
          s.lens ? rowOf(this.#lensKind, t('Lens'), d.lensKind, 0) : null,
          s.lens ? { kind: 'fader', label: t('Lens strength'), min: 0, max: LENS_MAX, step: 0.05, value: this.#lensLive ?? s.lensStrength, say: v => v.toFixed(2), base: d.lensStrength,
            set: v => { this.#lensLive = v; this.invalidate(); }, done: v => this.#set({ lensStrength: v }) } : null,
          liq() ? null : leverOf(this.#bell, t('Sound')),
          leverOf(this.#tableBox, t('Table'), d.table),
        ];
      },
      reading: () => this.#reading?.() ?? null,
      widest: () => liqLevelsUrl() ? [...depthWidest(false), ...depthWidest(true)] : depthWidest(false), narrow: () => liqLevelsUrl() ? [...depthNarrow(false), ...depthNarrow(true)] : depthNarrow(false),
    });
  }
  #lensKey: HTMLButtonElement | null = null;
  /** Its name: "Depth", or a copy's "Depth 2". */
  get title(): string { return depthName(this.setup.n); }
  /**
   * Take a copy off the page for good (closed: depth-copies.ts): its levels control and its bands' panel close, it stops listening for the
   * membership and the shared history, and nothing of it is drawn or watched any more.
   */
  destroy(): void {
    if (levelsOpen(this.#levelsButton)) closeLevels(false);
    this.#panel?.close();
    this.#offPlus(); this.#offHistory(); window.clearTimeout(this.#dayTimer); this.#dayTimer = 0;
    this.#tune?.dispose(); this.#card.remove(); this.#venues.close();
    this.dispose();
  }
  /** Under the tiers, the timer that wakes the pane at the next UTC midnight, when the free days move. */
  #dayTimer = 0;
  /**
   * Under the tiers the free days end at UTC midnight: the pane draws again then and its Range summary is read again, a hidden pane's included,
   * which its key then says is of another cutoff (Sol, P2-7). Off the tiers nothing is armed.
   */
  #armDay(): void {
    window.clearTimeout(this.#dayTimer); this.#dayTimer = 0;
    if (!plusTiers()) return;
    const now = Date.now(), next = Math.floor(now / DAY_MS) * DAY_MS + DAY_MS + 1_000;
    this.#dayTimer = window.setTimeout(() => { this.#dayTimer = 0; this.#liq = null; this.invalidate(); this.rangeStale(); this.#armDay(); }, next - now);
  }
  /** The lock at the near end of the closed stretch, under the header and inside the plot; out of sight when nothing in view is closed. */
  #placeLock(): void {
    const at = this.#lockAt, lock = this.#lock;
    if (at === null) { if (!lock.hidden) lock.hidden = true; return; }
    const text = t('Earlier history: Plus');
    if (lock.textContent !== text) {
      lock.textContent = text;
      setTip(lock, t('The liquidation levels\' history is free for the last {n} days. What is older is part of Plus, which pays for the servers that record it. Press for what Plus is.', { n: FREE_DAYS }));
    }
    if (lock.hidden) lock.hidden = false;
    const w = lock.offsetWidth, x = Math.max(4, Math.min(this.plotW - w - 4, at - w - 8));
    const left = `${Math.round(leftGutter(this.store.state) + x)}px`, top = `${this.#headHeight() + 6 + this.#lensRoot.offsetHeight + 4}px`;
    if (lock.style.left !== left) lock.style.left = left;
    if (lock.style.top !== top) lock.style.top = top;
  }
  /** The venues or the source changed: the bands are asked again. */
  refresh(): void { this.#sync(); this.#key = ''; this.invalidate(); this.rangeStale(); }
  /** Hours of the recorded history over [from, to) came in late: the bands, the highlight's candles and the ranks read them again. */
  lateHours(from: number, to: number): void { this.#bars.again(from, to); this.#bandHistory.again(from); this.refresh(); }
  /** The settings changed (here, a layout, another tab): the header shows them; only other bands are asked for (they are part of the request's key). */
  settingsChanged(): void { this.#sync(); this.invalidate(); this.rangeStale(); }
  /** Show the depth sound's switch as the settings have it (it is also in the Sounds panel). */
  syncSound(): void { this.#bell.checked = panelSwitchOn(this.store, 'depthPane'); this.#phone?.sync(); }
  /** The bands of the source shown. */
  #settings(): DepthSettings { return this.setup.bands(this.setup.source()); }
  #sync(): void {
    const liq = this.setup.source() === 'liq', s = this.#settings();
    this.#source.value = liq ? 'liq' : 'book';
    // The levels show what the page's one choice says (`liq-view.ts`) as with no split (`depthView`): the button beside the Source names the
    // curve and opens the choice.
    const view = this.setup.view(), caption = kindName(curveOf(view));
    this.#levelsButton.hidden = !liq;
    if (this.#levelsButton.textContent !== caption) this.#levelsButton.textContent = caption;
    // Split is the column's and the stripe's (owner's rule, 2026-11-20): Liquidations | Stops draws here as Liq + stops, and Everyone |
    // Profitable as everyone's levels, which the tip says.
    const under = this.setup.allUnder(), split = under ? `${depthUnderSplit(under)} ` : '';
    setTip(this.#levelsButton, `${split}${levelsDescription(view)} ${t('Press to choose what the levels show.')}`);
    // The depth sound and the venues are the order book's: they have nothing to say about liquidation levels.
    // The depth sound is judged on the first pane's bands: a copy has no switch for it (it is in the Sounds panel too).
    if (this.#bellLabel) this.#bellLabel.hidden = liq || !this.setup.first;
    this.#venues.root.hidden = liq; this.#venues.sync();
    this.#listPresets(liq, s.preset);
    this.#preset.value = s.preset; this.#edit.hidden = s.preset !== 'custom';
    this.#scale.value = s.scale; this.#tableBox.checked = s.table;
    // The lens: lit while on; its kind and strength shown only then.
    this.#lensLive = null;
    const lensState = s.lens ? 'on' : 'off';
    if (this.#lensButton.dataset.state !== lensState) this.#lensButton.dataset.state = lensState;
    this.#lensButton.setAttribute('aria-pressed', String(s.lens));
    this.#lensRoot.classList.toggle('off', !s.lens);
    if (this.#lensKind.value !== s.lensKind) this.#lensKind.value = s.lensKind;
    if (this.#lensStrength.value !== String(s.lensStrength)) this.#lensStrength.value = String(s.lensStrength);
    this.#lensValue.textContent = s.lensStrength.toFixed(2);
    if (this.#lensKey) { this.#lensKey.classList.toggle('on', s.lens); this.#lensKey.ariaPressed = String(s.lens); }
    this.#phone?.sync();
  }
  /**
   * The Bands menu of the source shown, with `current` chosen (`presetMenu`: a preset of the levels' from before 2026-12-03 is listed while it is
   * the one chosen), and the control's tip naming the source's presets. The same select, so a menu open on it stays the one shown.
   */
  #listPresets(liq: boolean, current: DepthPreset): void {
    const menu = presetMenu(liq ? 'liq' : 'book', current), list = `${liq ? 'liq' : 'book'}:${menu.join(',')}`;
    if (list === this.#presetList) return;
    const tip = liq ? t('The distances from the price the pane adds up, each band holding the ones inside it: Narrow ±1 % to ±5 %, Medium ±1 % to ±10 %, Standard ±1 %, then ±5 % to ±25 % in steps of 5 %, Log ±1.25 % doubling to ±20 %, then ±25 %, or your own.')
      : t('The distances from the price the pane adds up, each band holding the ones inside it: Near ±0.13 % to ±2 %, Balanced ±0.31 % to ±5 %, Wide ±1.25 % to ±20 %, or your own.');
    if (this.#presetList.split(':')[0] !== list.split(':')[0] && this.#bandsLabel) setTip(this.#bandsLabel, tip);
    this.#presetList = list;
    const names: Record<DepthPreset, string> = {
      near: t('Near ±2 %'), balanced: t('Balanced ±5 %'), wide: t('Wide ±20 %'),
      narrow: t('Narrow ±5 %'), medium: t('Medium ±10 %'), standard: t('Standard ±25 %'), log: t('Log ±25 %'), custom: t('Custom'),
    };
    this.#preset.replaceChildren(...menu.map(p => new Option(names[p], p)));
  }
  /** The lens's controls on the plot's top left, under the header (the Plus lock, when shown, goes under them). */
  #placeLens(): void {
    const left = `${Math.round(leftGutter(this.store.state) + 6)}px`, top = `${this.#headHeight() + 6}px`, box = this.#lensRoot.style;
    if (box.left !== left) box.left = left;
    if (box.top !== top) box.top = top;
  }
  /** The header over the plot: the desktop's own, or a phone's row. */
  #headHeight(): number { return this.#phone && isPhone() ? ROW : this.head.offsetHeight; }
  #set(patch: Partial<DepthSettings>): void {
    const source = this.setup.source();
    this.setup.setBands(source, { ...this.setup.bands(source), ...patch });
  }
  /** The person's own bands, typed as percentages in a panel by the bands' select. */
  #openEdit(): void {
    const anchor = this.#edit.hidden ? this.#preset : this.#edit;
    const build = (_tools: HTMLElement, body: HTMLElement): void => {
      const s = this.#settings();
      const input = el('input', { type: 'text', class: 'depth-bands-input', value: s.custom.map(bandEditText).join(', '), spellcheck: false });
      input.setAttribute('aria-label', t('Your bands, in percent'));
      const error = el('p', { class: 'panel-note depth-band-error' }); error.hidden = true;
      const apply = (): void => {
        const parsed = parseBands(input.value);
        if ('error' in parsed) { error.textContent = bandError(parsed.error); error.hidden = false; return; }
        const reach = this.#history.index?.edges.at(-1) ?? 25;
        if (this.setup.source() === 'liq' && parsed.bands.some(r => r * 100 > reach * (1 + 1e-9))) {
          error.textContent = t('Liquidation levels reach ±{pct} % at most.', { pct: reach }); error.hidden = false; return;
        }
        error.hidden = true;
        this.#set({ preset: 'custom', custom: parsed.bands, focus: null });
        this.#panel?.close();
      };
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } };
      input.oninput = () => { error.hidden = true; };
      body.append(note(t('Distances from the price in percent, smallest first, up to six, from 0.05 to 50, with a point for decimals: for example 0.25, 0.5, 1, 2, 5.')), input, error, button(t('Apply'), apply, '', 'depth-bands-apply'));
      requestAnimationFrame(() => input.focus());
    };
    this.#panel = togglePanel(anchor, { title: t('Your bands'), width: 320, align: 'right', onClose: () => { this.#panel = null; } }, build);
  }
  protected draw(): void {
    this.#lines = null;
    this.#table.clear();
    this.#lockAt = null;
    this.#zone = null;
    this.#paint();
    this.#shareZone(this.#zone);
    this.#placeLens();
    this.#placeLock();
    const at = this.pointer;
    if (this.#lines && at) this.#card.show(this.#lines, at.x, at.y); else this.#card.hide();
  }
  protected override undrawn(): void { this.#lines = null; this.#table.clear(); this.#table.release(); this.#card.hide(); this.#lockAt = null; this.#zone = null; this.#shareZone(null); this.#placeLens(); this.#placeLock(); }
  /**
   * Share the band lit here with the map (`depthHover`), which shades where its money lies, or let go of it where this pane shared it: another
   * Depth pane's is never let go of from here (each pane draws at its own times). The page is told only when the zone changed (depth-zone.ts `zoneAfter`).
   */
  #shareZone(zone: DepthZone | null): void {
    const next = zoneAfter(this.store.state.depthHover, this.paneSource, zone);
    if (next !== undefined) this.store.set({ depthHover: next });
  }
  protected override ownsPoint(x: number): boolean { return this.#table.owns(x, this.pointer); }
  protected override ownsPress(x: number): boolean { return this.#table.takesPress(x, this.pointer); }
  /** A finger's tap on a row: its band brought forward or put back, and the row held lit, which takes another Depth pane's reading (`takeReading`). */
  protected override claimTap(p: Pt): boolean {
    if (!this.#table.tap(p)) return false;
    if (this.#table.pointed) this.takeReading(isDepthPane);
    return true;
  }
  /** A finger's row lit by its tap goes when the finger pins, scrubs or lets go of a reading on the chart. */
  protected override pinChanged(): void { this.#table.release(); }
  #clickRow(row: number): void { const s = this.#settings(); this.#set({ focus: s.focus === row ? null : row }); }

  /**
   * The Liquidation levels series for the view, in the Depth series' shape, or why there is none: each pixel column holds the snapshot in force
   * at its end (the column holding now, at now: `liqColumnRows`), from when it was fetched until the next, at most 90 minutes (past that the
   * snapshots stopped and the column is empty), its bands read from the snapshot's buckets. Never past now, or past the replay's moment.
   */
  #liqSeries(pw: number, asked: readonly number[]): string | LiqSeries {
    let radii = asked;
    const v = this.view, now = Date.now(), view = this.setup.view(), vk = viewKey(view);
    this.#history.ensure(v.t0, v.t1, now, depthHistoryChanged, view);
    const index = this.#history.index, shape = this.#history.shape(view);
    if (!shape.wide) {
      if (!index) return t('The liquidation levels\' history is loading…');
      if (index.first === null) return t('No liquidation levels recorded yet.');
    }
    const edges = shape.edges;
    // A wide view with no buckets to read: a rollup it needs that could not be read is said so (round 3), their orders alone not on the server
    // too (round 2); only a read still to come is loading (Sol, review 2026-11-19).
    if (!edges) return shape.failed ? readFailed(shape.failed, view) : this.#history.ordersAbsent(view, v.t0, v.t1) ? ordersAbsent(view.group) : t('The liquidation levels\' history is loading…');
    // The history's buckets end at its last edge (±25 %): a wider band would leave out what lies past it, so it is not drawn. The rollups'
    // thirteen buckets end on the order book's preset bands and the levels' Log: a band between two of their edges (Standard's ±15 %) would
    // read a narrower one, so it is not drawn either.
    const reach = edges[edges.length - 1]! / 100, bucket = (r: number): number => shape.wide ? bandOnEdge(edges, r) : bandIndex(edges, r);
    const inReach = radii.filter(r => r <= reach * (1 + 1e-9) && (!shape.wide || bucket(r) >= 0)), omitted = radii.filter(r => !inReach.includes(r));
    this.#liqReach = reach;
    this.#liqDrawn = { key: `${vk}|${asked.join(',')}`, radii: inReach };
    if (!inReach.length) return shape.wide ? t('Views this wide read the 4-hour history, which has none of these bands; every band of the Log preset is in it.') : t('Liquidation levels reach ±{pct} % at most.', { pct: reach * 100 });
    radii = inReach;
    const w = depthColumns(pw), k = radii.length, t0 = v.t0, t1 = v.t1, until = replaying() ? pageNow() : now;
    // Plus: the history before the free days is closed to a visitor without a pass, from where the recording begins.
    const closedTo = shape.wide ? null : this.#history.closedBefore(now), closedFrom = Math.max(t0, index?.first ?? t0);
    // Only where something was recorded and is in view: a view wholly before the recording began has nothing closed in it.
    const closedEnd = closedTo === null ? -Infinity : Math.min(closedTo, t1);
    const closed = closedEnd > closedFrom ? { from: closedFrom, to: closedEnd } : null;
    const key = `${this.#history.version}|${vk}|${shape.wide}|${t0}|${t1}|${w}|${radii.join(',')}|${Math.floor(until / 5_000)}|${closedTo ?? ''}`;
    if (this.#liq?.key === key) return this.#liq;
    const s = this.#history.series(t0, t1, view), idx = radii.map(bucket);
    // Each pixel column holds the row in force at its end (the one holding now, at now), from its fetch until the next, at most `holdMs`.
    const build = (rows: LiqRow[]): { bid: Float32Array; ask: Float32Array; bidCoin: Float32Array; askCoin: Float32Array; rowAt: Int32Array } => {
      const bid = new Float32Array(w * k), ask = new Float32Array(w * k), bidCoin = new Float32Array(w * k), askCoin = new Float32Array(w * k);
      const rowAt = liqColumnRows(rows, t0, t1, w, until, s.holdMs, closedTo ?? -Infinity);
      for (let x = 0; x < w; x++) {
        const row = rows[rowAt[x]!];
        if (!row) continue;
        for (let j = 0; j < k; j++) {
          const b = idx[j]!; if (b < 0) continue;
          bid[x * k + j] = row.long[b]!; ask[x * k + j] = row.short[b]!; bidCoin[x * k + j] = row.longCoin[b]!; askCoin[x * k + j] = row.shortCoin[b]!;
        }
      }
      return { bid, ask, bidCoin, askCoin, rowAt };
    };
    const main = build(s.rows);
    // The gaps that cannot be filled: rows past the view are read only where the view's own stop short of its end, to see what ends a gap.
    const last = s.rows[s.rows.length - 1], beyond = !!last && Math.min(t1, until) - last.fetchedAt > s.holdMs;
    const rowsOf = (of: LiqView): LiqRow[] => this.#history.rows(t0, beyond ? t1 + 2 * 86_400_000 : t1, of);
    // The liquidations' own rows say who left a gap out, and fill it where only the orders are missing. A view without them (stops or take
    // profits alone) asks for their days over the view once it has a gap, and says the gap is the recording's only until they are in over it.
    const liqView: LiqView = { ...view, liq: true, stops: false, takes: false }, fills = curveOf(view) === 'both';
    let own: LiqRow[] | undefined;
    const ownRows = (from: number, to: number): LiqRow[] | null => {
      if (!view.liq) {
        if (own === undefined) this.#history.ensure(v.t0, v.t1, now, depthHistoryChanged, liqView);
        if (!this.#history.holds(liqView, from, to)) { own ??= []; return null; }
      }
      return own?.length ? own : (own = rowsOf(liqView));
    };
    const gaps = liqGaps(beyond ? rowsOf(view) : s.rows, { t0, t1, until, holdMs: s.holdMs, closedTo: closedTo ?? -Infinity, held: (from, to) => this.#history.holds(view, from, to),
      liq: ownRows, fills });
    // Where only the orders are missing, the columns the view's rows leave empty draw the liquidations alone; the gap's marker says so.
    let filled: { rows: LiqRow[]; rowAt: Int32Array } | null = null;
    if (fills && gaps.some(g => g.drawn)) {
      const rows = own?.length ? own : rowsOf(liqView), alone = build(rows);
      const rowAt = filledColumns(main.rowAt, alone.rowAt, gaps, x => Math.min(t0 + (x + 1) / w * (t1 - t0), until));
      for (let x = 0; x < w; x++) {
        if (rowAt[x]! < 0) continue;
        for (let j = 0; j < k; j++) { const c = x * k + j; main.bid[c] = alone.bid[c]!; main.ask[c] = alone.ask[c]!; main.bidCoin[c] = alone.bidCoin[c]!; main.askCoin[c] = alone.askCoin[c]!; }
      }
      if (rowAt.some(i => i >= 0)) filled = { rows, rowAt };
    }
    this.#liq = { key, series: { t0, t1, w, radii, answer: { k, bid: main.bid, ask: main.ask, bidCoin: main.bidCoin, askCoin: main.askCoin } }, rowAt: main.rowAt, rows: s.rows, idx, omitted, edges, closed, gaps, filled,
      view, holdMs: s.holdMs, wide: s.wide, absent: s.ordersAbsent, takes: s.takes ? build(s.takes) : null, takeRows: s.takes, closedTo: closedTo ?? -Infinity };
    return this.#liq;
  }

  /** The columns through a weighted lens (depth-lens.ts), worked out again only for another answer, band brought forward, bands, kind or strength. */
  #lensColumns(spec: LensSpec, radii: readonly number[], top: number, k: number, w: number, cols: number, bid: ArrayLike<number>, ask: ArrayLike<number>, takeBid: ArrayLike<number> | null, takeAsk: ArrayLike<number> | null): LensHeld {
    const held = this.#lensHeld, radiiKey = radii.join(',');
    if (held && held.bid === bid && held.ask === ask && held.takeBid === takeBid && held.takeAsk === takeAsk && held.top === top && held.radii === radiiKey && held.kind === spec.kind && held.strength === spec.strength
      && (spec.kind !== 'even' || held.cols === cols)) return held;
    const weights = lensWeights(spec, radii, top, { bid, ask, k, cols });
    this.#lensHeld = { bid, ask, takeBid, takeAsk, top, radii: radiiKey, kind: spec.kind, strength: spec.strength, cols, weights,
      wBid: warpColumns(bid, w, k, top, weights), wAsk: warpColumns(ask, w, k, top, weights),
      wTakeBid: takeBid ? warpColumns(takeBid, w, k, top, weights) : null, wTakeAsk: takeAsk ? warpColumns(takeAsk, w, k, top, weights) : null };
    return this.#lensHeld;
  }

  #paint(): void {
    const { ctx, palette: p, view: v } = this, pw = this.plotW, ph = this.h;
    const state = this.store.state, liq = this.setup.source() === 'liq', settings = this.#settings(), radii = bandsOf(settings);
    const readout = this.head.querySelector('.readout');
    const say = (text: string): void => { ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.fillText(text, 12, ph / 2); setHtml(readout, ''); this.#reading = null; this.#phone?.nothing(); };
    const coin = currentCoin().coin;
    let s: { t0: number; t1: number; w: number; radii: readonly number[]; answer: DepthAnswer } | null;
    let liqHeld: LiqSeries | null = null;
    if (liq) {
      if (coin !== 'BTC') { say(t('Liquidation levels are for BTC only for now.')); return; }
      const built = this.#liqSeries(pw, radii);
      // A message that is not "loading" is the summary's too (nothing recorded yet), until the series draws; a new one, or the reach becoming
      // known, wakes the summary (this paint publishes nothing).
      const said = typeof built === 'string' && built !== t('The liquidation levels\' history is loading…') ? built : '';
      if (said !== this.#liqSay || this.#liqReach !== this.#liqReachSaid) { this.#liqSay = said; this.#liqReachSaid = this.#liqReach; this.rangeStale(); }
      if (typeof built === 'string') { say(built); return; }
      liqHeld = built; s = built.series;
    } else {
      this.#venues.follow();
      const ids = bookIds(state);
      const emptyScope = bookEmptyMessage(state);
      if (emptyScope) { say(emptyScope); return; }
      const key = depthKey(ids, v.t0, v.t1, pw, radii.join(','), this.hub.columnsVersion);
      // What is live changes without the view moving: asked again every second and a half, or less often when an answer takes long.
      const refresh = v.t1 > Date.now() - 2 * MINUTE && performance.now() - this.#askedAt > Math.max(1_500, 3 * this.#tookMs);
      if ((key !== this.#key || refresh) && !this.#busy && ids.length) {
        this.#key = key; this.#busy = true;
        const asked = this.#askedAt = performance.now();
        const w = depthColumns(pw), t0 = v.t0, t1 = v.t1, asking = radii;
        const venues = [...ids];
        void this.hub.depth(ids, t0, t1, w, asking).then(answer => { this.#tookMs = performance.now() - asked; this.#series = { t0, t1, w, radii: asking, answer, ids: venues, answeredAt: Date.now() }; this.#busy = false; this.invalidate(); }, () => { this.#busy = false; });
      }
      s = this.#series;
      if (!s) { say(t('Depth history is collecting…')); return; }
    }
    // Until the answer for new bands arrives, the one there is is drawn with its own bands. The page's units (units.ts): the answer carries its
    // bands in coins beside its dollars (each price bin's dollars over its own price), and Highlights keep judging the dollars.
    const k = s.answer.k, coins = inCoins();
    if (!(k > 0)) return;
    const bid = coins ? s.answer.bidCoin : s.answer.bid, ask = coins ? s.answer.askCoin : s.answer.ask;
    const top = settings.focus !== null && settings.focus < k ? settings.focus : k - 1, focused = top < k - 1 || settings.focus !== null;
    const at = (x: number, j: number): number => x * k + j;
    // The snapshot of what is drawn: a new one for a new answer (or liquidation series), units or watched band.
    {
      const was = this.#held, rows = liqHeld ? liqHeld.rows : null;
      // Liquidation levels: a rebuild for a view that moved (following live, every frame) says the same until its snapshots, bands or whole minutes
      // of its span change.
      // Under the tiers the snapshot's key carries where its history was closed (`depthHeldKey`'s cutoff), as the pane's `rangeKey` does now.
      const cutoff = plusTiers() && liqHeld && Number.isFinite(liqHeld.closedTo) ? liqHeld.closedTo : null;
      const sameLiq = (): boolean => !!was && !!rows && !!was.rows && was.source === 'liq' && was.key === depthHeldKey('liq', [], s.radii, liqHeld ? viewKey(liqHeld.view) : '', cutoff) && was.rows.length === rows.length && rows.every((r, i) => r === was.rows![i])
        && was.radii.join(',') === s.radii.join(',') && Math.floor(was.t0 / MINUTE) === Math.floor(s.t0 / MINUTE) && Math.floor(was.t1 / MINUTE) === Math.floor(s.t1 / MINUTE)
        && was.t1 >= pageNow() && (was.ordersAbsent ?? false) === (liqHeld?.absent ?? false) && (was.closedBefore ?? -Infinity) === (liqHeld ? liqHeld.closedTo : -Infinity);
      if (!was || (was.bid !== s.answer.bid && !sameLiq()) || was.coins !== coins || was.focus !== top || was.coin !== coin) {
        const ids = liqHeld ? [] : (this.#series?.ids ?? []);
        this.#publish({ key: depthHeldKey(liqHeld ? 'liq' : 'book', ids, s.radii, liqHeld ? viewKey(liqHeld.view) : '', cutoff), source: liqHeld ? 'liq' : 'book', ids, t0: s.t0, t1: s.t1, w: s.w, radii: s.radii,
          bid: s.answer.bid, ask: s.answer.ask, bidCoin: s.answer.bidCoin, askCoin: s.answer.askCoin, present: liqHeld ? null : s.answer.present ?? null,
          centred: liqHeld ? null : s.answer.centred ?? null, stepMs: liqHeld ? 0 : s.answer.stepMs ?? MINUTE, answeredAt: liqHeld ? Infinity : this.#series?.answeredAt ?? 0,
          rows, buckets: liqHeld ? liqHeld.idx : null, omitted: liqHeld ? liqHeld.omitted : [], coins, coin, focus: top, ...(liqHeld?.closed ? { closedFrom: liqHeld.closed.from, closedTo: liqHeld.closed.to } : {}), ...(liqHeld && Number.isFinite(liqHeld.closedTo) ? { closedBefore: liqHeld.closedTo } : {}),
          ...(liqHeld ? { view: liqHeld.view, holdMs: liqHeld.holdMs, wide: liqHeld.wide, ordersAbsent: liqHeld.absent } : {}) });
      }
    }
    // A column holds something where the book had depth, or (liquidation levels) where a snapshot is in force, money in its bands or not.
    const has = (x: number): boolean => x >= 0 && x < s.w && (liqHeld ? liqHeld.rowAt[x]! >= 0 || (liqHeld.filled?.rowAt[x] ?? -1) >= 0 : bid[at(x, k - 1)]! > 0 || ask[at(x, k - 1)]! > 0);
    // Replay: only the columns up to its moment speak (the rest is covered).
    // Liquidation levels: the column holding the moment speaks too, drawn at the moment itself (`liqColumnRows`); a book column holding it is a
    // mean of minutes after it.
    const cutW = replaying() ? Math.max(0, Math.min(s.w, Math.floor((pageNow() - s.t0) / (s.t1 - s.t0) * s.w) + (liqHeld ? 1 : 0))) : s.w;
    // The take profits (a dashed line each side, never added to the levels: they sit on the other side of the price), on the same scale.
    const takes = liqHeld?.takes ?? null, takeBid = takes ? (coins ? takes.bidCoin : takes.bid) : null, takeAsk = takes ? (coins ? takes.askCoin : takes.ask) : null;
    // Through the lens (depth-lens.ts) the bands are drawn from weighted copies of the columns; everything read as money keeps `bid` and `ask`.
    const lensOn = settings.lens, lensSpec: LensSpec = { kind: settings.lensKind, strength: this.#lensLive ?? settings.lensStrength }, weighted = lensOn && lensSpec.kind !== 'log' && lensSpec.strength > 0;
    const drawn = weighted ? this.#lensColumns(lensSpec, s.radii, top, k, s.w, cutW, bid, ask, takeBid, takeAsk) : null;
    const dBid = drawn ? drawn.wBid : bid, dAsk = drawn ? drawn.wAsk : ask, dTakeBid = drawn ? drawn.wTakeBid : takeBid, dTakeAsk = drawn ? drawn.wTakeAsk : takeAsk;
    let max = 0, lastX = -1;
    for (let x = 0; x < cutW; x++) { max = Math.max(max, dBid[at(x, top)]!, dAsk[at(x, top)]!, dTakeBid?.[at(x, top)] ?? 0, dTakeAsk?.[at(x, top)] ?? 0); if (has(x)) lastX = x; }
    if (!(max > 0)) max = 1;
    const colT = (x: number): number => s.t0 + x / s.w * (s.t1 - s.t0);
    const unit = coins ? ` ${coin}` : '';
    // Plus: the stretch of the view whose history is closed to this visitor; the lock stands at its near end.
    const closed = liqHeld?.closed ?? null, closedX = closed ? Math.min(pw, v.xOf(closed.to, pw)) : 0;
    if (liq && lastX < 0) {
      if (closed) { say(t('This stretch of the liquidation levels\' history is part of Plus.')); this.#lockAt = closedX; return; }
      if (liqHeld?.gaps.length) { say(gapText(liqHeld.gaps[0]!, !!liqHeld.takes)); return; }
      const kind = liqHeld ? curveOf(liqHeld.view) : 'liq';
      // The profitable traders' orders the server does not have yet: said so, never everyone's drawn under their name.
      if (liqHeld?.absent) { say(ordersAbsent(liqHeld.view.group)); return; }
      say(kind === 'takes' ? t('No take-profit levels recorded for this stretch of time.') : kind === 'stops' ? t('No stop levels recorded for this stretch of time.') : kind === 'both' ? t('No snapshot with both liquidations and stops in this stretch of time.')
        : t('No liquidation levels recorded for this stretch of time.'));
      return;
    }
    // What the table, the header and the card read is a moment, the same at any zoom (Karl, 2026-11-21: zoomed out, they read the newest pixel
    // column, which over three weeks is 40 minutes wide, and so the snapshot before the newest). Liquidation levels: the row in force at the
    // pointer's time, else at the newest moment in view, read from the rows themselves. The order book: the column under the pointer; with no
    // pointer, or past the newest column, the books as they stand now (the worker's live columns) while the view reaches the live edge, since
    // a column is a mean over its whole width; else the newest column.
    const until = replaying() ? pageNow() : Date.now(), newestT = Math.min(until, s.t1);
    // `alone`: the row read is the liquidations' alone, drawn where only the orders are missing, and the gap that says so.
    const liqRead = (pointer: number | null): { row: LiqRow | null; take: LiqRow | null; alone: LiqGap | null } => {
      if (!liqHeld) return { row: null, take: null, alone: null };
      const o = { pointer, t1: s.t1, until, holdMs: liqHeld.holdMs, closedTo: liqHeld.closedTo }, read = liqReading(liqHeld.rows, liqHeld.takeRows, o);
      const row = liqHeld.rows[read.row] ?? null, take = liqHeld.takeRows?.[read.take] ?? null, filled = liqHeld.filled;
      const alone = !row && filled ? liqHeld.gaps.find(g => g.drawn && read.at >= g.from && read.at < g.to) ?? null : null;
      if (!alone || !filled) return { row, take, alone: null };
      const own = filled.rows[liqReading(filled.rows, null, o).row] ?? null;
      return own ? { row: own, take, alone } : { row, take, alone: null };
    };
    const takesToo = !!liqHeld?.takes;
    // A row's figure for band `j` in the pane's units (0 for a band it has no bucket for): longs (or take profits) below the price, shorts above.
    const liqFigure = (row: LiqRow, side: 'long' | 'short', j: number): number => {
      const b = liqHeld!.idx[j]!; if (b < 0) return 0;
      return (coins ? (side === 'long' ? row.longCoin : row.shortCoin) : (side === 'long' ? row.long : row.short))[b] ?? 0;
    };
    // The books now, while the view reaches the live edge and the live feed is fresh (`readsBooksNow`).
    const newestBooks = liq ? null : s.answer.newest ?? null;
    const liveNow = newestBooks && readsBooksNow({ liveAt: newestBooks.at, until, t1: s.t1, replay: replaying(), pointer: null, nowColumnStart: Infinity, pastNewest: false }).header ? newestBooks : null;
    const liveFigure = (side: 'bid' | 'ask', j: number): number => (coins ? (side === 'bid' ? liveNow!.bidCoin : liveNow!.askCoin) : (side === 'bid' ? liveNow!.bid : liveNow!.ask))[j] ?? 0;
    // A book missing from the live feed (a venue reconnecting) is missing from the books now, so the reading says how many it counted: three
    // venues out for half a minute took a quarter off the ±5 % band (2026-11-21). Out of the books counted with every feed there: a venue that
    // reconnects leaves the books asked for at once (`bookCountOutOf`).
    // Only for an answer asked for the books counted now: after a change of scope, chips or coin the answer drawn is still the one before.
    const askedNow = liveNow ? new Set(bookIds(state)) : null, answerIds = this.#series?.ids ?? null;
    const current = !!askedNow && !!answerIds && answerIds.length === askedNow.size && answerIds.every(id => askedNow.has(id));
    const outOf = current ? bookCountOutOf(state) : 0, liveShort = liveNow && outOf > 0 && liveNow.present < outOf ? t('{n} of {total} markets', { n: liveNow.present, total: outOf }) : '';
    // The header reads the watched band at the newest moment (Liquidation levels: longs and shorts, and when those positions stood).
    if (liq) {
      const { row, take, alone } = liqRead(null), view = liqHeld!.view;
      // Whose levels (the Source names which).
      const whose = view.group !== 'all' ? `${groupTitle(view.group)} · ` : '';
      setHtml(readout, row ? depthLiqReadout({ whose, band: bandText(s.radii[top]!), long: liqFigure(row, 'long', top), short: liqFigure(row, 'short', top), coins, unit, kind: alone ? 'liq' : curveOf(view),
        take: take ? { long: liqFigure(take, 'long', top), short: liqFigure(take, 'short', top) } : null, asOf: clock(row.asOf) }) : '');
    } else if (liveNow || lastX >= 0) {
      const b = liveNow ? liveFigure('bid', top) : bid[at(lastX, top)]!, a = liveNow ? liveFigure('ask', top) : ask[at(lastX, top)]!;
      const total = b + a, lean = total > 0 ? (b - a) / total : 0, r = sideRatio(b, a);
      const dominant = Math.abs(lean) < 0.005 ? '' : ` <b class="${lean > 0 ? 'bid' : 'ask'}">${lean > 0 ? t('bids') : t('asks')} +${(Math.abs(lean) * 100).toFixed(1)}%${r ? ` · ${ratioFigure(r.ratio)}` : ''}</b>`;
      setHtml(readout, `±${bandText(s.radii[top]!)}% B <b class="bid">${amountText(b, coins)}</b> A <b class="ask">${amountText(a, coins)}</b> Δ <b${leanClass(b - a)}>${coins ? tableSigned(b - a) : signedText(b - a)}</b>${unit}${dominant}${liveNow && liveShort ? ` · ${liveShort}` : ''}`);
    } else setHtml(readout, '');
    // The order book's column under the pointer, past the newest the newest; with no pointer the newest.
    let readX = lastX, readTime = lastX >= 0 ? colT(lastX) : NaN, pointed = false, under = -1;
    const hv = state.hover;
    if (hv && this.pointer) {
      pointed = true;
      const column = columnAt(s.t0, s.t1, s.w, hv.t);
      under = column < cutW ? column : -1;
      const found = readAt(has(under) ? under : -1, hv.t, lastX, lastX >= 0 ? colT(lastX) : undefined);
      // Past the newest the crosshair stands where the reading is: the newest column, or (Liquidation levels) the newest moment.
      if (liq) { if (hv.t >= until) this.cursorT = newestT; } else if (found >= 0 && found !== under) this.cursorT = colT(found + 0.5);
      readX = found >= 0 && has(found) ? found : -1;
      readTime = readX >= 0 ? colT(readX) : hv.t;
    }
    const mid = Math.round(ph / 2), half = ph / 2 - 6, detail = settings.scale === 'detail';
    // A height's share of the half plot for a drawn value, and back: linear, the square root (Detail), or the lens's logarithmic curve.
    const logC = lensOn && lensSpec.kind === 'log' ? logBend(lensSpec.strength) : 0;
    // Detail's square root applies after the lens's curve, as it does after its weights.
    const share = (value: number): number => { const f = logC ? logShare(value, max, logC) : value / max; return detail ? Math.sqrt(f) : f; };
    const shareValue = (f: number): number => { const g = detail ? f * f : f; return logC ? logValue(g, max, logC) : g * max; };
    const yOf = (value: number): number => value > 0 ? share(value) * half : 0;
    // Through a weighted lens a height is money only within a column (each ring has its own weight): the tag reads the column the reading is of
    // (under the pointer, or the newest past it), and says nothing past its widest band.
    this.scaleAt = y => {
      const u = shareValue(Math.abs(y - mid) / half);
      if (!drawn) return amountText(u, coins);
      const col = readX >= 0 ? readX : under;
      if (col < 0) return null;
      const money = y < mid ? moneyAt(ask, dAsk, col, k, top, drawn.weights, u) : moneyAt(bid, dBid, col, k, top, drawn.weights, u);
      return money === null ? null : amountText(money, coins);
    };
    const xs = new Float64Array(s.w + 1);
    for (let x = 0; x <= s.w; x++) xs[x] = v.xOf(colT(x), pw);
    // Each side in the colour of what its orders do (order-side.ts): the book's asks above sell and its bids below buy; the liquidation levels'
    // shorts above are bought back and their longs below sold, so they draw the other way round (as the map's liquidation column does); take
    // profits alone as the book. Up and down stay the price's.
    const levelsKind = liq ? curveOf(liqHeld!.view) : null, sides = depthOrderSides(levelsKind), upInk = p[bidAskKey(sides.above)], downInk = p[bidAskKey(sides.below)];
    // The widest band's edge in a stronger ink than its fill (darker on a light theme, lighter on a dark one): Highlights mark it.
    const edge = (side: string): string => mixHex(side, p.text, 0.35);
    // The bands as terraces (depth-look.ts): each band a sheet on the next wider one, every band's true edge inked, a contact seam and a thin
    // bevel; drawn once into a cached layer per answer, view, size and palette. `?depthLook=today` draws the plain rings, for comparing.
    if (depthLook() !== 'today') this.#bandLayer.paint(ctx, { look: depthLook() === 'edges' ? 'edges' : 'terraces', palette: p, up: upInk, down: downInk, w: s.w, k, top, bid: dBid, ask: dAsk, xs, mid, yOf, pw, ph }, this.dpr);
    else {
      // The rings, the widest first: its colour the lightest, the band at the centre the side's own colour; each is opaque, so no layer shows through another.
      const shade = (side: string, j: number): string => mixHex(p.bg, side, top === 0 ? 1 : 0.3 + 0.7 * (1 - j / top));
      for (let j = top; j >= 0; j--) {
        ctx.fillStyle = shade(upInk, j);
        for (let x = 0; x < s.w; x++) { const h = yOf(dAsk[at(x, j)]!); if (h > 0) ctx.fillRect(xs[x]!, mid - h, xs[x + 1]! - xs[x]! + 0.6, h); }
        ctx.fillStyle = shade(downInk, j);
        for (let x = 0; x < s.w; x++) { const h = yOf(dBid[at(x, j)]!); if (h > 0) ctx.fillRect(xs[x]!, mid, xs[x + 1]! - xs[x]! + 0.6, h); }
      }
      ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
      for (const [values, sign, colour] of [[dAsk, -1, edge(upInk)], [dBid, 1, edge(downInk)]] as const) {
        ctx.strokeStyle = colour; ctx.beginPath();
        let open = false;
        for (let x = 0; x < s.w; x++) {
          const h = yOf(values[at(x, top)]!);
          if (!(h > 0)) { open = false; continue; }
          const y = mid + sign * h;
          if (!open) { ctx.moveTo(xs[x]!, y); open = true; } else ctx.lineTo(xs[x]!, y);
          ctx.lineTo(xs[x + 1]!, y);
        }
        ctx.stroke();
      }
      ctx.lineWidth = 1;
    }
    // The table's reading (see above): each band's figures, and what its foot says of them; read before the band lit, which a row of the table
    // can choose. Pointing at the column that holds now, or past the newest column, reads the books now too: that column is a mean of the minutes in it.
    const nowX = Math.max(0, Math.min(s.w - 1, Math.floor((newestT - s.t0) / (s.t1 - s.t0) * s.w)));
    let rows: { r: number; bid: number; ask: number }[], foot: string, readRow: LiqRow | null = null, readTake: LiqRow | null = null, readAlone: LiqGap | null = null, live = false;
    if (liq) {
      ({ row: readRow, take: readTake, alone: readAlone } = liqRead(pointed ? hv!.t : null));
      rows = s.radii.map((r, j) => ({ r, bid: readRow ? liqFigure(readRow, 'long', j) : NaN, ask: readRow ? liqFigure(readRow, 'short', j) : NaN }));
      const gap = !readRow && pointed ? liqHeld!.gaps.find(g => hv!.t >= g.from && hv!.t < g.to) : undefined;
      foot = readRow ? t('positions as of {time}', { time: clock(readRow.asOf, true) }) : gap ? gapText(gap, takesToo) : '';
    } else {
      live = !!liveNow && readsBooksNow({ liveAt: liveNow.at, until, t1: s.t1, replay: replaying(), pointer: pointed ? hv!.t : null, nowColumnStart: colT(nowX), pastNewest: readX >= 0 && readX === lastX && !has(under) }).table;
      rows = s.radii.map((r, j) => ({ r, bid: live ? liveFigure('bid', j) : readX >= 0 ? bid[at(readX, j)]! : NaN, ask: live ? liveFigure('ask', j) : readX >= 0 ? ask[at(readX, j)]! : NaN }));
      if (live) { readTime = liveNow!.at; if (pointed) this.cursorT = newestT; }
      foot = Number.isFinite(readTime) ? (pointed && !live ? clock(readTime, true) : `${t('newest')} ${clock(readTime)}`) : '';
    }
    if (this.#phone && isPhone()) {
      const below = rows[top]?.bid ?? NaN, above = rows[top]?.ask ?? NaN, levels = levelsKind !== null && levelsKind !== 'takes', group = liqHeld?.view.group ?? 'all';
      const old = readRow && !replaying() ? Math.floor((until - readRow.asOf) / MINUTE) : 0, past = pointed && !live && (liq ? hv!.t < until : readX !== lastX);
      const when = liq ? readRow ? clock(readRow.asOf, true) : '' : Number.isFinite(readTime) ? clock(readTime, true) : '', heads = depthHeads(levelsKind), cells = rows;
      if (!Number.isFinite(below) || !Number.isFinite(above)) { this.#reading = null; this.#phone.nothing(past ? clock(hv!.t, true) : null); }
      else {
        const said = depthAnswer(below, above, levels);
        this.#reading = () => tableReading(['', ...heads, 'Δ', '×'], depthTableRows(cells, p, sides), when);
        this.#phone.say({ lead: said.lead, rest: [...said.rest!, { text: `±${bandText(s.radii[top]!)}%` }], at: past ? when : null,
          scope: liq ? `${group === 'all' ? venueLabel('hyperliquid:BTC') : groupTitle(group)} · ${readRow ? clock(readRow.asOf) : ''}` : `${t('{n} markets', { n: live ? liveNow!.present : bookIds(state).length })} · ${unitName()}`,
          caveat: liq ? !past && old > LEVELS_OLD_MIN ? t('{n} min ago', { n: old }) : null : live && liveShort ? liveShort : null });
      }
    }
    // The band under the pointer, in this pane, lit with its neighbours and the same band across the price; the table lights its row and its
    // lines speak of it (Karl, 2026-11-22). Over bare ground, past the newest column or in another pane, nothing is lit. A row of the table under
    // the pointer, or tapped, lights its band as the pointer over that band would (`rowBand`; Karl, 2026-12-03: "the same effect basically that
    // happens if you hover over the depth map directly, but from the summary table"), ahead of a reading a finger pinned on the chart, at the
    // moment the table reads, which the map shades from the column holding it (`litCol`: the pinned one; with no pin, or one past the newest
    // such as a tap in the empty strip the table stands in, the levels' newest snapshot's, the books now, or the newest column, as the table
    // reads them there). The mouse is never over both: over the plot no row is lit. One Depth pane on the page lights a band (`paneLit`): a row
    // lit here goes once the reading is another Depth pane's.
    const overPlot = pointed && hv!.source === this.paneSource && under >= 0 && hv!.y >= 0 && hv!.y <= ph;
    const { lit, fromRow } = paneLit({ table: this.#table, on: settings.table, own: this.paneSource, hover: hv, rows, top,
      plot: () => overPlot ? bandUnder({ k, top, bid: dBid, ask: dAsk, mid, yOf }, under, hv!.y, this.#lit, ph > 320 ? 3 : 1.5) : null });
    this.#lit = lit;
    const litCol = !fromRow ? under : liq ? (pointed && hv!.t < until ? under : lastX) : live ? nowX : readX;
    if (lit) this.#litPainter.paint(ctx, { look: 'terraces', palette: p, up: upInk, down: downInk, w: s.w, k, top, bid: dBid, ask: dAsk, xs, mid, yOf, pw, ph }, lit, this.dpr);
    // The take profits of the watched band: a dashed line in the text's ink each side (`TAKE_DASH`, their look everywhere), so they read apart
    // from the levels' rings; each dash cased in the page's ground, so it stands out on the bands' fills as well as on the empty plot.
    if (takes && dTakeBid && dTakeAsk) {
      ctx.save(); ctx.setLineDash(TAKE_DASH as number[]); ctx.lineCap = 'butt';
      for (const [values, sign] of [[dTakeAsk, -1], [dTakeBid, 1]] as const) {
        ctx.beginPath();
        let open = false;
        for (let x = 0; x < s.w; x++) {
          const h = takes.rowAt[x]! >= 0 ? yOf(values[at(x, top)]!) : 0;
          if (!(h > 0)) { open = false; continue; }
          const y = mid + sign * h;
          if (!open) { ctx.moveTo(xs[x]!, y); open = true; } else ctx.lineTo(xs[x]!, y);
          ctx.lineTo(xs[x + 1]!, y);
        }
        ctx.strokeStyle = p.bg; ctx.globalAlpha = 0.85; ctx.lineWidth = 4; ctx.stroke();
        ctx.strokeStyle = p.text; ctx.globalAlpha = 1; ctx.lineWidth = 1.75; ctx.stroke();
      }
      ctx.restore();
    }
    // Highlights: where the watched band was unusually heavy on one side, that side's edge is drawn thick across the column.
    if (state.highlight.on && !liq) {
      const marks = this.#highlight(s, state, top);
      for (let x = 0; x < s.w; x++) {
        const mark = marks[x] ?? 0; if (!mark) continue;
        const w = xs[x + 1]! - xs[x]! + 0.6;
        if (mark === ASKS) { const h = yOf(dAsk[at(x, top)]!); ctx.fillStyle = edge(p.ask); ctx.fillRect(xs[x]!, mid - h - 1, w, 3); }
        if (mark === BIDS) { const h = yOf(dBid[at(x, top)]!); ctx.fillStyle = edge(p.bid); ctx.fillRect(xs[x]!, mid + h - 2, w, 3); }
      }
    }
    // The closed stretch (Plus) is hatched, faintly, so that it does not read as a time with nothing recorded, and ends on a dashed line.
    if (closed) {
      const from = Math.max(0, v.xOf(closed.from, pw));
      if (closedX > from + 1) {
        ctx.save(); ctx.beginPath(); ctx.rect(from, 0, closedX - from, ph); ctx.clip();
        ctx.strokeStyle = p.line; ctx.beginPath();
        for (let x = from - ph; x < closedX; x += 12) { ctx.moveTo(x, ph); ctx.lineTo(x + ph, 0); }
        ctx.stroke(); ctx.restore();
        const edgeX = Math.round(closedX) + 0.5;
        ctx.strokeStyle = p.muted; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(edgeX, 0); ctx.lineTo(edgeX, ph); ctx.stroke(); ctx.setLineDash([]);
        this.#lockAt = closedX;
      }
    }
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(pw, mid + 0.5); ctx.stroke();
    if (liqHeld) paintGaps(ctx, liqHeld.gaps, { xOf: time => v.xOf(time, pw), pw, ph, mid, muted: p.muted, bg: p.bg, takes: !!liqHeld.takes });
    // The scale: the top, half the height (a quarter of the top on Detail, which is the square root) and zero, the same up and down.
    // Through a weighted lens no one figure stands for a height across the columns: the scale keeps its zero alone (the crosshair's tag reads the column).
    const halfValue = shareValue(0.5);
    ctx.fillStyle = p.muted; ctx.textAlign = 'left';
    if (!drawn) {
      this.scaleSays(amountText(max, coins), mid - half); this.scaleSays(amountText(max, coins), mid + half);
      if (half > 40) { this.scaleSays(amountText(halfValue, coins), mid - half / 2); this.scaleSays(amountText(halfValue, coins), mid + half / 2); }
    }
    this.scaleSays('0', mid);
    // The profitable traders' orders the view shows are not on the server for some of this stretch: said over what is drawn (their liquidations
    // alone, or nothing beside them), on a plate so it reads over the bands, on up to three lines as the column says it (Sol, review 2026-11-19,
    // round 2).
    if (liqHeld?.absent) {
      const measure = (text: string): number => ctx.measureText(text).width, lines = wrapText(measure, ordersAbsent(liqHeld.view.group), Math.max(40, pw - 24), 3);
      ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      // Under the lens's controls at the plot's top left.
      const below = this.#lensRoot.offsetHeight > 0 ? this.#lensRoot.offsetHeight + 6 : 0;
      ctx.globalAlpha = 0.85; ctx.fillStyle = p.bg; ctx.fillRect(8, 4 + below, Math.max(0, ...lines.map(measure)) + 8, 2 + 14 * lines.length);
      ctx.globalAlpha = 1; ctx.fillStyle = p.muted; lines.forEach((line, i) => ctx.fillText(line, 12, 11 + below + 14 * i)); ctx.restore();
    }
    // The lit band, shaded on the map where its money lies (depth-zone.ts): its ring from the band inside it to its own edge, measured from the
    // price its figure was. The order book's on each column's own centre (the books now where the table reads them); the levels' from the read
    // snapshot's mark out to the bucket edges their figures reach, aligned on the x-axis with the hovered cursor / column, with the ring across
    // the stripe from the snapshot the stripe draws (`stripeRing`: the live levels, else the history's newest; not in a replay, which has none).
    if (lit && depthZoneOn()) {
      const inkOf = (side: 'up' | 'down'): 'bid' | 'ask' => bidAskKey(side === 'up' ? sides.above : sides.below);
      const ink = inkOf(lit.side), across = inkOf(lit.side === 'up' ? 'down' : 'up'), m0 = colT(litCol), m1 = colT(litCol + 1);
      const ring = ringOf(s.radii, lit.j, liqHeld ? { edges: liqHeld.edges, idx: liqHeld.idx } : undefined);
      if (ring && liqHeld) {
        const row = readRow ?? liqHeld.rows[liqHeld.rowAt[litCol] ?? -1] ?? liqHeld.filled?.rows[liqHeld.filled.rowAt[litCol] ?? -1] ?? null, newest = liqRead(null).row, src = this.hub.liqLevels;
        const drawn = src.state === 'off' || src.state === 'other-coin' ? null : src.levels;
        const atT = pointed && (!fromRow || hv!.t < until) ? (this.cursorT ?? hv!.t) : null;
        if (row) this.#zone = { pane: this.paneSource, source: 'liq', side: lit.side, ...ring, ink, across, moment: { t0: atT ?? m0, t1: atT ?? m1, centre: row.mark, asOf: row.asOf }, ribbon: null,
          now: replaying() ? null : stripeRing(drawn, newest, row) };
      } else if (ring) {
        const mids = s.answer.mid ?? null, centre = live && liveNow ? liveNow.mid : mids?.[litCol] ?? NaN;
        if (centre > 0) this.#zone = { pane: this.paneSource, source: 'book', side: lit.side, ...ring, ink, across, moment: { t0: m0, t1: m1, centre, asOf: null },
          ribbon: mids ? { t0: s.t0, t1: s.t1, w: s.w, mid: mids, cut: cutW } : null, now: null };
      }
    }
    // The card of the moment read, whose lines the rows do not say are the table's too: the watched band's balance and rank, the take profits.
    let card: InfoLine[] | null = null, brief: InfoLine[] = [];
    if (!pointed && !settings.table) { /* neither the card nor the table's lines are wanted */ }
    else if (liq) {
      const tk = readTake ? { bid: liqFigure(readTake, 'long', top), ask: liqFigure(readTake, 'short', top) } : null;
      // A row of the liquidations alone (only the orders missing) is named as theirs, and the card and the table say what is missing and who left it out.
      const shown = readAlone ? { ...liqHeld!.view, stops: false, takes: false } : liqHeld!.view;
      if (readRow) card = liqCardLines({ asOf: readRow.asOf, bands: rows, watched: top, units: pageUnits(), coin, view: shown, takes: tk });
      if (card && readAlone) card.push({ text: gapText(readAlone, takesToo), color: 'muted', wrap: true });
      // In a short pane the one row in brief: what a row of the liquidations alone is missing, else the take profits beside them.
      if (readRow && readAlone) brief = [{ text: gapText(readAlone, takesToo), color: 'muted' }];
      else if (readRow && tk) brief = [liqTakesLine(tk, pageUnits(), coin)];
    }
    // Where each band's reading stands in its own history (depth-history.ts): the order book's, once the table or a card wants it, at the moment
    // the table reads, in the units shown.
    // A figure read finely (the books now, or a column of at most RANK_FINE_MS of minutes) is ranked as the table shows it, against the closing
    // minutes before its moment; a coarser view's column (a mean book, its inner bands spread thin by every move) is not, and there the newest
    // closing minute at or before the moment is ranked and said with its time.
    // A source whose own minutes began too recently to rank (the browser engine) is never asked for the history: an empty week and a window
    // every 16 minutes, for nothing.
    const counted = liq ? [] : bookIds(state), ruledOut = !liq && cannotRank(null, false, this.hub.source.depthSince?.(counted) ?? null, this.hub.sourceNow());
    const history = !liq && !ruledOut && (pointed || settings.table) ? this.#bandHistory.get(counted, s.radii) : null;
    const fine = live || (s.answer.stepMs ?? Infinity) <= RANK_FINE_MS;
    const rankSide = (b: 'bid' | 'ask'): RankSide => coins ? (b === 'bid' ? 'bidCoin' : 'askCoin') : b;
    // The moment ranked: the books now, or the column read (only where its books agreed on a price); in a coarser view the pointer's own moment
    // (not its column's start, which the zoom moves), or the newest with no pointer.
    const fineMoment = live && liveNow ? liveNow.at : readX >= 0 && (s.answer.centred?.[readX] ?? 1) > 0 ? colT(readX) : NaN;
    const presentNow = live && liveNow ? liveNow.present : readX >= 0 ? s.answer.present?.[readX] ?? null : null;
    const rankMoment = fine ? fineMoment : pointed ? Math.min(hv!.t, newestT) : newestT;
    // Worked out again only when the reading or the history changes, not on every frame the pointer moves within a column.
    const rankKey = history ? `${history.version}|${history.key}|${counted.join(',')}|${coins}|${fine}|${rankMoment}|${presentNow}|${rows.map(r => `${r.bid},${r.ask}`).join(';')}` : '';
    if (this.#ranks.key !== rankKey) this.#ranks = { key: rankKey, ranks: history && Number.isFinite(rankMoment) ? s.radii.map((_, j) => fine
      ? { bid: rankValue(history, rankSide('bid'), j, rankMoment, rows[j]!.bid, counted, null, presentNow), ask: rankValue(history, rankSide('ask'), j, rankMoment, rows[j]!.ask, counted, null, presentNow) }
      : { bid: rankAt(history, rankSide('bid'), j, rankMoment, counted), ask: rankAt(history, rankSide('ask'), j, rankMoment, counted) }) : [] };
    const ranks = this.#ranks.ranks;
    const whole = !!history && this.#bandHistory.wholeFor(counted);
    // A source that keeps less than the minimum can never rank (the public site's browser engine holds about a day of closing minutes, and the
    // long history's tiles are means): known from where its own minutes began, or once its history is whole and still that short, the card says
    // the band's rank in view as it did before the history, and the table keeps no rank row.
    const unranked = !liq && (ruledOut || cannotRank(history, whole, null, this.hub.sourceNow()));
    // The lines speak of the band under the pointer, else of the watched one (brought forward, else the widest).
    const said = lit ? lit.j : top;
    if (!liq && (pointed || settings.table) && (live || readX >= 0)) {
      if (unranked) {
        const here = rows[said]!.bid + rows[said]!.ask;
        let rank = 1, of = 0;
        for (let x = 0; x < cutW; x++) { const total = bid[at(x, said)]! + ask[at(x, said)]!; if (total > 0) { of++; if (total > here) rank++; } }
        card = depthCardLines({ time: readTime, bands: rows, watched: said, units: pageUnits(), coin, rank, of });
      } else {
        // Where the band stands in its history takes the place of its rank among the columns in view (which changed with the zoom).
        const placeOf = { bid: ranks[said]?.bid ?? null, ask: ranks[said]?.ask ?? null, loading: !history, whole };
        card = depthCardLines({ time: readTime, bands: rows, watched: said, units: pageUnits(), coin, rank: null, of: 0, history: placeOf });
        brief = depthRankBrief(s.radii[said]!, placeOf);
      }
    }
    // Under a heading naming the band they speak of; where they do not fit under the rows (a short pane), the one row in brief: the band's place in its
    // history, or the take profits beside the liquidation levels. The table keeps that row's room in every frame where it has one to say at all (the
    // book's history always, take profits where the view holds them, a gap's reason where the view draws the liquidations alone), so a moment
    // without one does not move its rows.
    const lines = headed(`±${bandText(s.radii[liq ? top : said]!)}%`, tableLines(card)), keepBrief = liq ? !!liqHeld?.takeRows?.length || !!liqHeld?.filled : !unranked;
    const placed = settings.table ? this.#drawTable(rows, this.pointer !== null, !hv, focused ? top : -1, foot, unit, depthHeads(levelsKind), sides, lines, brief, keepBrief, `${liq ? `liq ${liqHeld ? viewKey(liqHeld.view) : ''}` : 'book'}\u0001${s.radii[top]}\u0001${state.marketId}`, fine ? ranks : [], lit ? lit.j : -1) : null;
    // With Table on the pane shows no card (Karl, 2026-11-22: a table selected, no pop-up; the pop-up only with Table off): the card only where no table
    // is drawn, Table off or no room for one, even beside a table too short for every line (other panes keep theirs there, pane-table.ts).
    if (pointed && card && !placed) this.#lines = card;
  }

  /**
   * The bands' figures (pane-table.ts): a row a band (bids, asks, bids less asks), the band brought forward lit, the column titles over them, the card's
   * `lines` the rows do not say under them (where those do not fit, the one row of `brief`, whose room the rows keep with `keepBrief`) and the time read
   * under those. The header reads the watched band; where even a row a band does not fit, the table is not drawn and the card says it instead. Where it
   * went, or null (no table: the card's place).
   * `rest`: no pointer anywhere reads a moment (its lines are then the ones the rows stand in the middle with); `restKey`: the source, the band and the
   * market the table is of (`TableSpec.restKey`).
   */
  #drawTable(rows: readonly { r: number; bid: number; ask: number }[], pointing: boolean, rest: boolean, focus: number, time: string, unit: string, titles: readonly [string, string], sides: DepthSides, lines: readonly InfoLine[], brief: readonly InfoLine[], keepBrief: boolean, restKey: string, ranks: readonly { bid: BandRank | null; ask: BandRank | null }[] = [], lit = -1): TablePlace | null {
    const { ctx, palette: p } = this;
    const heads = ['', titles[0], titles[1], 'Δ', '×'];
    // A table on a plate over the plot starts under the lens's controls at its top left where it reaches that far across.
    const lensH = this.#lensRoot.offsetHeight, lensW = this.#lensRoot.offsetWidth;
    return this.#table.draw(ctx, p, { w: this.w, h: this.h, plotW: this.plotW, axisW: scaleW(this.store.state), pointing, rest, ...(lensH > 0 ? { plateTop: lensH + 10, plateTopX: lensW + 14 } : {}) }, {
      heads, minCols: 3, focus, lit, foot: rows.some(r => Number.isFinite(r.bid)) ? `${time}${unit}` : time, rows: depthTableRows(rows, p, sides, ranks), lines, brief, briefRoom: keepBrief, restKey,
    });
  }

  /** The watched band's columns of an answer, as two plain series (Highlights judged a pixel column at a time). */
  #watched(answer: DepthAnswer, band: number, w: number): { bid: Float32Array; ask: Float32Array } {
    const held = this.#watchedCols;
    if (held && held.answer === answer && held.band === band) return held;
    const bid = new Float32Array(w), ask = new Float32Array(w);
    for (let x = 0; x < w; x++) { bid[x] = answer.bid[x * answer.k + band]!; ask[x] = answer.ask[x * answer.k + band]!; }
    this.#watchedCols = { answer, band, bid, ask };
    return this.#watchedCols;
  }

  /**
   * Which pixel columns of the answer `s` stand out in the watched band, and on which side (0, BIDS, ASKS): the page's one rule (Highlights: how
   * many deviations over how many candles before), judged a candle at a time over the recording merged to each candle (`depth-bars.ts`), so
   * zooming and panning do not change it. A view of more candles than that can carry (a fine timeframe zoomed far out) is judged a pixel
   * column at a time, as before.
   */
  #highlight(s: { t0: number; t1: number; w: number; radii: readonly number[]; answer: DepthAnswer }, state: AppState, band: number): Uint8Array {
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, h = state.highlight, radius = s.radii[band]!;
    // Up to the replay's moment, or live to the end of the forming candle (the real clock: what is recorded).
    const need = neededBars(s.t0, s.t1, tf, h.length, replaying() ? pageNow() : (Math.floor(Date.now() / tf) + 1) * tf);
    if (fitsBars(need, tf)) {
      this.#bars.ensure(bookMarketIds(state), radius, tf, need, Date.now(), () => this.invalidate());
      const key = `bars|${this.#bars.version}|${need.from}|${need.to}|${tf}|${h.length}|${h.mult}|${radius}`;
      if (this.#marks?.series !== s || this.#marks.key !== key) this.#marks = { series: s, key, marks: pixelFlags(this.#bars.flags(need, tf, h), need.from, tf, s.t0, s.t1, s.w) };
    } else {
      const columnsPerBar = s.w * tf / Math.max(1, s.t1 - s.t0), key = `pixels|${columnsPerBar}|${h.length}|${h.mult}|${band}`;
      if (this.#marks?.series !== s || this.#marks.key !== key) { const cols = this.#watched(s.answer, band, s.w); this.#marks = { series: s, key, marks: sideFlags(cols.bid, cols.ask, h, columnsPerBar) }; }
    }
    return this.#marks.marks;
  }
}

/**
 * Which markets each bar's change is made of (venues added together), as `sumOi` counts them (read at both ends of the bar, a reading held
 * as it holds there): the Range summary compares a stretch only with windows made of the same markets, not merely as many.
 */
export function oiCohorts(oi: readonly OiBar[], parts: readonly OiPart[], tf: number): string[] {
  const carry = Math.max(2 * tf, 10 * 60_000), sorted = parts.map(part => ({ id: part.id, bars: [...part.bars].sort((a, b) => a[0] - b[0]) })).sort((a, b) => a.id < b.id ? -1 : 1);
  return oi.map(bar => sorted.filter(part => heldOiAt(part.bars, bar[0], carry) && heldOiAt(part.bars, bar[0] - tf, carry)).map(part => part.id).join(','));
}

/** What the OI pane's open interest is of: the coin, the timeframe and whose (the Range summary's snapshot must be of the same). */
export const oiHeldKey = (state: Pick<AppState, 'marketId' | 'timeframe' | 'oiMarkets' | 'oiParts' | 'oiInstrument'>): string =>
  `${state.marketId}|${state.timeframe}|${state.oiMarkets}|${state.oiParts.length > 1 ? state.oiParts.map(part => part.id).join(',') : state.oiInstrument}`;

/**
 * What the Bar stats pane's Range summary is worked out for (range/bars-lines.ts): the chart and candle markets, the timeframe, the markets
 * the footprint counts, the OI pane's markets, the statistics chosen in their order and the options their arithmetic uses (not how the cells
 * look, nor where the running sums start: the summary adds up each candle's own increment), and in coins the units (units.ts: the table's
 * sizes are worked out in them, so a snapshot of the other units is not this one).
 */
export const barStatsHeldKey = (state: Pick<AppState, 'marketId' | 'seriesInstrument' | 'timeframe' | 'barStats' | 'phoneStats' | 'barStatOptions' | 'oiMarkets' | 'oiParts' | 'oiInstrument'>, markets: readonly string[]): string => {
  const o = state.barStatOptions;
  return [state.marketId, state.seriesInstrument, state.timeframe, markets.join(','), state.oiMarkets, state.oiParts.length > 1 ? state.oiParts.map(part => part.id).join(',') : state.oiInstrument,
    enabledStats(statsShown(state)).map(def => def.id).join(','), o.imbRatio, o.imbMinUsd, o.stackedN, o.imbZeros, o.retailUsd, o.whaleUsd, o.oiUnits].join('|') + (inCoins() ? '|coins' : '');
};

/** The chart market's coin ("BTC"), for amounts of it. */
const coinOf = (state: Pick<AppState, 'markets' | 'marketId'>): string => state.markets.find(m => (m.instrumentId ?? m.id) === state.marketId)?.base ?? '';

/**
 * The OI pane's readout of who made a change (NL/NS): its parts, the side of the change first (what opened on a rise, what closed on a fall),
 * so that with what went to no side they add up to the change. Each part in the colour of what its orders did (new longs and shorts closed
 * bought) and without a sign: the word says whether it opened or closed, and "Shorts closed −8.4K" in the buy colour said two things at once
 * (Karl, 2026-11-22). Where part of the candle was not recorded, what went to no side is said here too: the parts alone read as the whole of it.
 */
function whoText(c: NlnsCandle | undefined, d: number): string {
  if (!c || d === 0) return '';
  const opened = [[t('New longs'), c.longOpened, 'bid'], [t('New shorts'), c.shortOpened, 'ask']] as const, closed = [[t('Shorts closed'), c.shortClosed, 'bid'], [t('Longs closed'), c.longClosed, 'ask']] as const;
  return [...(d > 0 ? [...opened, ...closed] : [...closed, ...opened])].filter(([, x]) => x !== 0).map(([label, x, tone]) => ` ${label} <b class="${tone}">${coinSize(x, '')}</b>`).join('')
    + (c.lost && c.unknown > 0 ? ` ${t('Side unknown')} <b>${coinSize(c.unknown, '')}</b>` : '');
}

/**
 * The Depth table's two column titles: the book's Bid | Ask (`kind` null), the liquidation levels' Longs | Shorts (below the price, then above), and
 * take profits alone Bids | Asks: they are resting orders, the shorts' buys below and the longs' sells above, as the header and the card name them.
 */
export function depthHeads(kind: LevelsKind | null): [string, string] {
  return kind === null ? [t('Bid'), t('Ask')] : kind === 'takes' ? [t('Bids'), t('Asks')] : [t('Longs'), t('Shorts')];
}

/**
 * The Depth pane's table (both sources): a band a row, its two sides (bids and asks; longs below the price and shorts above), its Δ (what its orders
 * would buy less what they would sell, `depthBuyLessSell`: the bids less the asks, the shorts less the longs, in the buy colour where buying is
 * larger and the sell colour where selling is, as the cards colour theirs), and how many times the larger side is the smaller in that side's colour
 * (pane-table.ts `ratioCell`). Each side's figures take the colour of what its orders do (`sides`, order-side.ts): the bids' buy colour, the longs'
 * sell colour (a long is closed by a sell), so × points at the column of its colour and Δ has the colour of the side it favours. A band not read
 * has dashes.
 */
export function depthTableRows(rows: readonly { r: number; bid: number; ask: number }[], p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>, sides: DepthSides = depthOrderSides(null),
  ranks: readonly ({ bid: BandRank | null; ask: BandRank | null } | undefined)[] = []): TableCell[][] {
  // The palette `ratioCell` reads, its first side (`bid`) in the colour of the side below the price.
  const ink = { bid: p[bidAskKey(sides.below)], ask: p[bidAskKey(sides.above)], text: p.text, muted: p.muted };
  // Where a figure stands in its own history (depth-history.ts): a bar under it that far across, and the figure bold past the 95th percentile or under the 5th.
  const ranked = (r: BandRank | null | undefined): Pick<TableCell, 'bar' | 'bold'> => r ? { bar: r.p, bold: rankKind(r).extreme } : {};
  const deltaCell = (below: number, above: number): TableCell => {
    if (!Number.isFinite(below) || !Number.isFinite(above)) return { text: '–' };
    const d = depthBuyLessSell(below, above, sides);
    return d === 0 ? { text: '0', color: p.muted } : { text: tableSigned(d), color: tableInk(d > 0 ? p.bid : p.ask, p) };
  };
  return rows.map((row, j) => [{ text: `±${bandText(row.r)}%` }, { text: tableText(row.bid), color: tableInk(ink.bid, p), ...ranked(ranks[j]?.bid) }, { text: tableText(row.ask), color: tableInk(ink.ask, p), ...ranked(ranks[j]?.ask) },
    deltaCell(row.bid, row.ask), ratioCell(row.bid, row.ask, ink)]);
}

/**
 * The Depth pane's header over the liquidation levels: the watched band's two sides, their Δ (what they would buy less what they would sell, as
 * in the table: the shorts less the longs, take profits alone the bids less the asks, in the colour of the side it favours), the larger side named
 * with how many times the other it is, the take profits beside them, and when the positions stood. Every figure is in the colour of what its orders would do (order-side.ts): the longs below in the sell colour, the shorts above in the
 * buy colour; take profits alone are resting orders, lettered and named as the book's (B and A, bids and asks: the shorts' buys below).
 */
export function depthLiqReadout(h: { whose: string; band: string; long: number; short: number; coins: boolean; unit: string; kind: LevelsKind; take: { long: number; short: number } | null; asOf: string }): string {
  const sides = depthOrderSides(h.kind), below = bidAskKey(sides.below), above = bidAskKey(sides.above), r = sideRatio(h.long, h.short), d = depthBuyLessSell(h.long, h.short, sides);
  const alone = h.kind === 'takes', names = alone ? [t('bids'), t('asks')] : [t('longs'), t('shorts')], letters = alone ? ['B', 'A'] : ['L', 'S'];
  const larger = r?.lead ? ` <b class="${r.lead > 0 ? below : above}">${r.lead > 0 ? names[0] : names[1]} ${ratioFigure(r.ratio)}</b>` : '';
  // The take profits beside the levels: the sells that close longs above the price, the buys that close shorts below.
  const tp = h.take ? ` · ${t('take profits')} <b class="${bidAskKey(levelsOrderSide('takes', 'short'))}">▲${amountText(h.take.short, h.coins)}</b> <b class="${bidAskKey(levelsOrderSide('takes', 'long'))}">▼${amountText(h.take.long, h.coins)}</b>` : '';
  return `${h.whose}±${h.band}% ${letters[0]} <b class="${below}">${amountText(h.long, h.coins)}</b> ${letters[1]} <b class="${above}">${amountText(h.short, h.coins)}</b> Δ <b${d ? ` class="${d > 0 ? 'bid' : 'ask'}"` : ''}>${h.coins ? tableSigned(d) : signedText(d)}</b>${h.unit}${larger}${tp} · ${t('positions as of {time}', { time: h.asOf })}`;
}

/**
 * What the OI table says under its rows where its card's lines do not fit (`TableSpec.brief`): the figures (the level, the change, the candle before,
 * the rank, who opened and closed) without the sentences that say how they were read, which take two or three rows each. The pane shows no card
 * beside its table (Karl, 2026-12-05), so these are what is left of a candle with a note more than the pane has room for.
 */
export const oiTableBrief = (lines: readonly InfoLine[]): InfoLine[] => lines.filter(line => !line.wrap);

const SHORT_SIGMA = /[-−]?\d+(?:\.\d+)?(?:e[+-]?\d+)?σ/i;
const sameInfoLines = (a: readonly InfoLine[], b: readonly InfoLine[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i] || (x.label === b[i]!.label && x.text === b[i]!.text && x.rule === b[i]!.rule));
const compactUnusual = (lines: readonly InfoLine[], sigma?: number | null): InfoLine[] => {
  const unusual = t('Unusual');
  const direct = sigma !== undefined && sigma !== null && Number.isFinite(sigma) ? `${sigma.toFixed(1)}σ` : null;
  return lines.map(line => {
    if (line.label !== unusual) return line;
    const text = direct ?? SHORT_SIGMA.exec(line.text)?.[0] ?? line.text;
    return text !== line.text ? { ...line, text } : line;
  });
};
const stripCoinSuffix = (lines: readonly InfoLine[], coin: string): InfoLine[] => {
  if (!coin) return [...lines];
  const suffix = ` ${coin}`;
  return lines.map(line => line.label !== undefined && line.text.endsWith(suffix) ? { ...line, text: line.text.slice(0, -suffix.length) } : line);
};

/**
 * Progressive fallbacks for the OI table's summary under its rows (`TableSpec.briefs`, Karl 2026-12-06). A flagged big candle adds `Unusual`
 * (one row taller and often wider across translations), and active candles often add `Takers even` or `Side unknown` (10–11 rows vs 9): stripping
 * only wrapped notes (`oiTableBrief`) left the whole summary blank whenever one extra row or wide line missed the pane's room. Each step sheds
 * less essential context (and drops the redundant trailing coin unit, already in the foot, when width is tight) so `New longs` / `New shorts` /
 * `Longs closed` / `Shorts closed` stay together and visible wherever they fit, keeping `Takers even` / `Side unknown` when they are the only
 * attribution on the candle.
 */
export function oiTableBriefs(lines: readonly InfoLine[], opts: { coin?: string; sigma?: number | null } = {}): InfoLine[][] {
  const base = oiTableBrief(lines), out: InfoLine[][] = [], coin = opts.coin ?? '';
  const push = (next: InfoLine[]): void => { if (next.length && (!out.length || !sameInfoLines(next, out[out.length - 1]!))) out.push(next); };
  const pushTight = (next: InfoLine[]): void => { push(next); if (coin) push(stripCoinSuffix(next, coin)); };
  const unusual = t('Unusual'), rank = t('Rank in view'), before = t('Candle before'), oiLabel = t('Open interest');
  const even = t('Takers even'), unknown = t('Side unknown');
  const who = new Set([t('New longs'), t('New shorts'), t('Longs closed'), t('Shorts closed')]);
  const hasWho = (xs: readonly InfoLine[]): boolean => xs.some(l => l.label !== undefined && who.has(l.label));
  let cur = base;
  push(cur);
  cur = compactUnusual(cur, opts.sigma); pushTight(cur);
  cur = cur.filter(l => !(l.label === undefined && l.color === 'muted')); pushTight(cur);
  if (hasWho(cur)) { cur = cur.filter(l => l.label !== even && l.label !== unknown); pushTight(cur); }
  cur = cur.filter(l => l.label !== unusual); pushTight(cur);
  cur = cur.filter(l => l.label !== rank); pushTight(cur);
  cur = cur.filter(l => l.label !== before); pushTight(cur);
  cur = cur.filter(l => !(l.label === undefined && l.color === 'above')); pushTight(cur);
  cur = cur.filter(l => l.label !== even && l.label !== unknown); pushTight(cur);
  if (hasWho(cur)) {
    cur = cur.filter(l => l.label !== oiLabel); pushTight(cur);
    cur = cur.filter(l => l.label !== 'Δ'); pushTight(cur);
  }
  push(base.filter(l => l.label === oiLabel || l.label === 'Δ'));
  push(base.filter(l => l.label === 'Δ'));
  push(base.filter(l => l.label === oiLabel));
  return out;
}

/**
 * Room the OI table reserves at rest when Highlights is on: one extra row for `Unusual` where the pane fits it, so hovering a flagged big candle
 * keeps every line without shifting the venue rows.
 */
export function oiTableReserve(lines: readonly InfoLine[], highlightOn: boolean): InfoLine[][] | undefined {
  if (!highlightOn) return undefined;
  const base = compactUnusual(oiTableBrief(lines)), unusual = t('Unusual');
  if (!base.length || base.some(l => l.label === unusual)) return undefined;
  return [[...base, { label: unusual, text: '99.9σ', bold: true }]];
}

/** The OI pane's table: a venue a row, its open interest in coins, its change over the candle read and its share of those read then. */
export function oiTableRows(venues: readonly OiVenue[], p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>): TableCell[][] {
  return venues.map(v => [{ text: venueLabel(v.id) }, { text: tableText(v.oi) }, { text: v.change === null ? '–' : tableSigned(v.change), color: v.change ? tableInk(v.change > 0 ? p.bid : p.ask, p) : undefined }, { text: `${Math.round(v.share * 100)}%`, color: p.muted }]);
}

/**
 * The OI pane's table rows over the historical estimate before the seam (or a gap candle with no per-venue readings): keeps the same venue
 * order as `oiVenuesAt` (newest OI descending) so rows never jump across the seam, fills each venue read in the estimate with its OI, Δ, and
 * share of the estimated total, and shows muted dashes for venues whose history does not reach back that far.
 */
export function oiEstimateTableRows(parts: readonly OiPart[], at: ReadonlyMap<string, { oi: number; change: number | null }> | undefined, estimateLevel: number, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>): TableCell[][] {
  const ordered = [...parts].sort((a, b) => (b.bars[b.bars.length - 1]?.[4] ?? 0) - (a.bars[a.bars.length - 1]?.[4] ?? 0));
  // Never over the whole: a venue that returns after a gap is not in the estimate yet, though its reading is here.
  let read = 0; for (const part of parts) read += at?.get(part.id)?.oi ?? 0;
  const whole = estimateLevel > 0 ? Math.max(estimateLevel, read) : 0;
  return ordered.map(part => {
    const v = at?.get(part.id);
    if (!v) return [{ text: venueLabel(part.id) }, { text: '–', color: p.muted }, { text: '–', color: p.muted }, { text: '–', color: p.muted }];
    return [
      { text: venueLabel(part.id) },
      { text: tableText(v.oi) },
      { text: v.change === null ? '–' : tableSigned(v.change), color: v.change ? tableInk(v.change > 0 ? p.bid : p.ask, p) : undefined },
      { text: whole > 0 ? `${Math.round(v.oi / whole * 100)}%` : '–', color: p.muted },
    ];
  });
}

/** The OI change bars' alpha with Highlights off (on: 1 for a bar that stands out, 0.38 for the rest), and the faintest an NL/NS bar's weaker side is drawn. */
const OI_BAR_ALPHA = 0.75, OI_WEAK_ALPHA = 0.14;

/**
 * Open interest is a level, so it is drawn as one: a step line that holds each sample until the next, a dimmer continuation to the
 * newest candle (no sample has arrived since), and below it the change between samples, with unusually large changes at full weight. Each
 * change bar is split by who made it (NL/NS, delta/nlns.ts, worked out minute by minute where the minute readings reach): a rise by the new
 * longs and new shorts it holds, a fall by the longs and shorts closed, each part's share of the bar its share of what opened (or closed);
 * or, set to Net, coloured by whether open interest rose or fell.
 */
export class OiPane extends TimePane {
  #cache: { oi: readonly OiBar[]; parts: readonly OiPart[]; key: string; delta: Float64Array; flag: Uint8Array; sigma: Float64Array } | null = null;
  #card = new HoverCard();
  #lines: InfoLine[] | null = null;
  readonly #venues = document.createElement('select');
  readonly #choose = document.createElement('button');
  readonly #bars = document.createElement('select');
  readonly #tableBox = document.createElement('input');
  /** Each venue's reading on the pane while venues are added together (pane-table.ts): the chart shows their sum, the table who holds it and who moved it. */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn) });
  #panel: Panel | null = null;
  /** `nlns`: the NL/NS model the Delta and Funding panes read too (delta/nlns-source.ts). */
  constructor(host: HTMLElement, store: Store, view: View, flow: FlowBook, private readonly nlns: NlnsSource, private readonly reach: (t0: number) => void = () => {}) {
    super(host, store, view, 'oi');
    this.head.innerHTML = `<strong>${t('Open Interest')}</strong><span class="readout"></span>`;
    this.head.querySelector('strong')!.after(helpButton('oiPane'));
    // Whose open interest: the perpetuals of the venues switched on added together, or the chart market's own.
    const wrap = document.createElement('label'); wrap.className = 'ctl'; setTip(wrap, t('Whose open interest this pane, the bar statistics, NL/NS and the Long/Short pane count: the perpetuals of every venue switched on added together, the chart market alone, or the markets you choose.')); wrap.append(t('Venues'));
    this.#venues.append(new Option(t('All perpetuals'), 'all'), new Option(t('The chart market'), 'chart'), new Option(t('Chosen markets'), 'custom'));
    this.#venues.value = store.state.oiMarkets;
    this.#venues.onchange = () => { const v = this.#venues.value; store.set({ oiMarkets: v === 'chart' || v === 'custom' ? v : 'all' }); if (v === 'custom' && !this.#panel) { this.#choose.hidden = false; this.#choose.click(); } };
    // The markets picked, in a panel (the Delta pane opens the same one while it shows NL/NS).
    this.#choose.type = 'button'; this.#choose.textContent = t('Choose…'); setTip(this.#choose, t('Pick the perpetuals whose open interest is added together.'));
    this.#choose.hidden = store.state.oiMarkets !== 'custom';
    const build = (_tools: HTMLElement, body: HTMLElement): void => buildOiMarketsPanel(store, flow, body, () => this.#panel?.render(build));
    this.#choose.onclick = () => { this.#panel = togglePanel(this.#choose, { title: t('Open interest markets'), width: 380, align: 'right', onClose: () => { this.#panel = null; } }, build); };
    // What the change bars say: who opened and closed (NL/NS), or only whether open interest rose or fell.
    const bars = document.createElement('label'); bars.className = 'ctl'; bars.append(t('Bars'));
    setTip(bars, t('Split each change bar by who opened and who closed (NL/NS, worked out minute by minute where the minute readings reach), or colour it by whether open interest rose or fell.'));
    this.#bars.append(new Option('NL/NS', 'who'), new Option(t('Net'), 'net'));
    this.#bars.value = store.state.oiChange;
    this.#bars.onchange = () => store.set({ oiChange: this.#bars.value === 'net' ? 'net' : 'who' });
    bars.append(this.#bars);
    // One group, so the header's rule that puts its last control at the right edge moves the select and its button together.
    const group = document.createElement('span'); group.className = 'ctl ctl-group';
    const table = el('label', { class: 'ctl', tip: t('Each venue\'s open interest, its change over the candle and its share in a table on the pane, at the pointer\'s time or the newest.') });
    this.#tableBox.type = 'checkbox'; this.#tableBox.checked = store.state.oiTable; this.#tableBox.onchange = () => store.set({ oiTable: this.#tableBox.checked });
    table.append(this.#tableBox, t('Table'));
    wrap.append(this.#venues); group.append(bars, wrap, this.#choose, table); this.head.append(group);
    addTune(this.head, [bars, table], t('Open Interest'), { fold: true });
    this.#phone = new PaneHead(this.root, this.head, {
      name: t('Open interest'), tab: 'oi', help: 'oiPane',
      slot: { label: t('Bars'), options: () => [{ value: 'who', label: 'NL/NS' }, { value: 'net', label: t('Net') }], value: () => store.state.oiChange, set: v => store.set({ oiChange: v === 'net' ? 'net' : 'who' }) },
      rows: (): (Row | null)[] => [rowOf(this.#venues, t('Markets'), byDefault().oiMarkets),
        store.state.oiMarkets === 'custom' ? { kind: 'key', label: t('Chosen markets'), text: t('Choose…'), press: () => this.#choose.click(), more: true } : null,
        leverOf(this.#tableBox, t('Table'), byDefault().oiTable)],
      reading: () => this.#reading?.() ?? null,
      widest: whoWidest,
    });
  }
  /** Its row, plate and drawer on a phone (pane-head.ts), and the figures behind what the row says. */
  readonly #phone: PaneHead;
  #reading: (() => Reading) | null = null;

  /** Reflect the settings in the header's controls and draw again. */
  settingsChanged(): void {
    const s = this.store.state;
    if (this.#bars.value !== s.oiChange) this.#bars.value = s.oiChange; if (this.#venues.value !== s.oiMarkets) this.#venues.value = s.oiMarkets;
    this.#tableBox.checked = s.oiTable; this.#phone.sync(); this.invalidate();
  }

  /** The NL/NS candles by start, kept while the model is the same one (it is worked out at most once a second; the pane paints more often). */
  #who: { model: readonly NlnsCandle[]; byStart: Map<number, NlnsCandle> } | null = null;
  #whoByStart(model: readonly NlnsCandle[]): Map<number, NlnsCandle> {
    if (this.#who?.model !== model) this.#who = { model, byStart: new Map(model.map(c => [c.t, c] as const)) };
    return this.#who.byStart;
  }
  /**
   * The median of what opened (on a rise) or closed (on a fall) in the change bars in view, the scale the bars' lean is judged on, kept while
   * the model and the bars in view are the same: a pointer move draws the pane again and must not sort them again.
   */
  #lean: { who: ReadonlyMap<number, NlnsCandle>; delta: Float64Array; from: number; to: number; median: number } | null = null;
  #leanMedian(who: ReadonlyMap<number, NlnsCandle>, oi: readonly OiBar[], delta: Float64Array, visible: readonly number[]): number {
    const from = visible[0] ?? -1, to = visible[visible.length - 1] ?? -1, held = this.#lean;
    if (held && held.who === who && held.delta === delta && held.from === from && held.to === to) return held.median;
    const sizes: number[] = [];
    for (const i of visible) { const d = i > 0 ? delta[i]! : 0, c = d !== 0 ? who.get(oi[i]![0]) : undefined; if (!c) continue; const q = whoParts(c, d > 0); sizes.push(q.buy + q.sell + q.none); }
    const median = medianRow(sizes);
    this.#lean = { who, delta, from, to, median };
    return median;
  }
  /**
   * The chart candles' level, venues, changes and candles as the drawn candles (oi-group.ts), kept while the same bars are drawn at the same
   * length: a pointer move draws the pane again with them.
   */
  #group: { oi: readonly OiBar[]; parts: readonly OiPart[]; candles: readonly CandleRow[]; drawnMs: number; out: OiGrouped } | null = null;
  #grouped(oi: readonly OiBar[], parts: readonly OiPart[], tfMs: number, drawnMs: number, candles: readonly CandleRow[]): OiGrouped {
    const held = this.#group;
    if (held && held.oi === oi && held.parts === parts && held.candles === candles && held.drawnMs === drawnMs) return held.out;
    // Each chart candle's change as the bars count it: venues added together by their own changes, one market from its bar before.
    const fine = parts.length > 1 ? oiChangeByTime(oi, parts, tfMs) : new Map(oi.slice(1).map((b, i) => [b[0], b[4] - oi[i]![4]] as const));
    const { oi: level, change } = groupChanges(oi, fine, drawnMs);
    const venues = groupVenues(oi, parts.length > 1 ? parts : [], tfMs, drawnMs);
    const out: OiGrouped = { oi: level, parts: parts.length > 1 ? groupParts(parts, drawnMs) : [...parts], change, candles: groupCandles(candles, drawnMs),
      venues, read: level.map(b => venues.read.get(b[0]) ?? 0), fine: { oi, parts, tfMs, candles }, drawnMs };
    this.#group = { oi, parts, candles, drawnMs, out };
    return out;
  }
  #groupedWhoHeld: { fine: ReadonlyMap<number, NlnsCandle>; drawnMs: number; first: number; out: Map<number, NlnsCandle> } | null = null;
  /** NL/NS in the drawn candles, but for the first (`first`): its change is unknown (`groupChanges`), so it has no parts either. */
  #groupedWho(fine: ReadonlyMap<number, NlnsCandle>, drawnMs: number, first: number): Map<number, NlnsCandle> {
    const held = this.#groupedWhoHeld;
    if (held?.fine !== fine || held.drawnMs !== drawnMs || held.first !== first) {
      const out = groupWho(fine.values(), drawnMs); out.delete(first);
      this.#groupedWhoHeld = { fine, drawnMs, first, out };
    }
    return this.#groupedWhoHeld!.out;
  }
  /** Each bar's change (oi-change.ts: venues added together count their own changes) and the ones that stand out. */
  #analysis(oi: readonly OiBar[], highlight: HighlightOptions, parts: readonly OiPart[], tfMs: number, given: ReadonlyMap<number, number> | null = null) {
    const key = `${highlight.mult}|${highlight.length}|${tfMs}`;
    if (this.#cache && this.#cache.oi === oi && this.#cache.parts === parts && this.#cache.key === key) return this.#cache;
    const change = given ?? (parts.length > 1 ? oiChangeByTime(oi, parts, tfMs) : null);
    const delta = change ? Float64Array.from(oi, bar => change.get(bar[0]) ?? 0) : oiDeltas(oi), size = delta.map(Math.abs);
    const found = anomalies(size, highlight);
    this.#cache = { oi, parts, key, delta, flag: found.flag, sigma: found.sigma };
    return this.#cache;
  }
  protected draw(): void {
    this.#lines = null;
    this.#table.clear();
    const held = this.#held;
    this.#paint();
    const at = this.pointer;
    if (this.#lines && at) this.#card.show(this.#lines, at.x, at.y); else this.#card.hide();
    // The Range summary is worked out again only for new data (a pointer move draws the pane with the same snapshot).
    if (this.#held !== held) this.rangeChanged();
  }
  protected override undrawn(): void { this.#lines = null; this.#table.clear(); this.#card.hide(); }
  protected override ownsPoint(x: number): boolean { return this.#table.owns(x, this.pointer); }
  /** What the pane drew last, for the Range summary of a selection made in it (range/oi-lines.ts); null before it drew any bar. */
  get rangeHeld(): OiPaneHeld | null { return this.#held; }
  #held: OiPaneHeld | null = null;
  /**
   * Keep what this drawing is made of: the same series, venues, cut and model the bars are drawn from. The same object while none of it
   * changed (a pointer move draws the pane again), so the summary is worked out again only for new data.
   */
  #keep(state: AppState, oi: readonly OiBar[], parts: readonly OiPart[], tf: number, flag: Uint8Array | null, seam: number | null, who: ReadonlyMap<number, NlnsCandle> | null,
    drawn: (OiGrouped & { name: string }) | null = null): void {
    const key = oiHeldKey(state), replayAt = replaying() ? Math.floor(pageNow() / tf) * tf : null, held = this.#held;
    const whoOn = state.oiChange === 'who', candles = drawn ? drawn.candles : state.candles;
    if (held && held.key === key && held.oi === oi && held.parts === (parts.length > 1 ? parts : held.parts) && held.who === who && held.whoOn === whoOn && held.flag === flag && held.candles === candles && held.seam === seam && held.replayAt === replayAt && held.tfMs === tf && held.usdAt === (parts.length > 1 ? 0 : state.oiPrice)) return;
    const aggregated = parts.length > 1, inst = state.oiInstrument, chart = state.seriesInstrument || state.marketId;
    const own = aggregated ? state.seriesInstrument === state.marketId : inst === chart;
    const name = (id: string): string => `${venueLabel(id)} ${id.split(':').slice(1).join(':')}`;
    const sum = aggregated ? oiSumOf(parts, tf) : null;
    // Grouped: the venues counted, their cohorts, their own changes and the USD from the chart candles' own (oi-group.ts), so the summary adds
    // up to the bars drawn; a change in USD at the one price of one inverse market, else at each chart candle's close.
    const usdAt = aggregated ? 0 : state.oiPrice, fineCloses = drawn && own ? new Map(drawn.fine.candles.map(c => [c[0], c[4]] as const)) : null;
    const usd = drawn && (own || usdAt > 0) ? groupUsd(oiUsdChangeByTime(drawn.fine.oi, drawn.fine.parts, drawn.fine.tfMs, at => fineCloses?.get(at), usdAt), drawn.fine.oi, drawn.drawnMs) : null;
    this.#held = {
      key, oi, tfMs: tf, tf: drawn ? drawn.name : state.timeframe, ...(drawn ? { change: drawn.change, venueChange: drawn.venues.change, ...(usd ? { usd } : {}) } : {}), venues: sum ? drawn ? drawn.read : sum.venues : null,
      counted: sum ? oi.map(bar => (drawn ? drawn.venues.counted : sum.counted).get(bar[0]) ?? 0) : null, cohorts: aggregated ? drawn ? oi.map(bar => drawn.venues.cohorts.get(bar[0]) ?? '') : oiCohorts(oi, parts, tf) : null, parts: aggregated ? parts : [], who, whoOn, flag,
      candles, ownPrice: own, priceMarket: chart ? name(chart) : '', coin: coinOf(state),
      market: aggregated ? null : inst ? name(inst) : null, ids: aggregated ? parts.map(part => part.id) : inst ? [inst] : [], usdAt: aggregated ? 0 : state.oiPrice, seam, replayAt,
    };
  }
  /** Replay: the bars that ended by its moment, kept until the next candle (the analysis is cached on the array); live, all of them. */
  #oiCut: { src: readonly OiBar[]; slot: number; out: OiBar[] } | null = null;
  #oiAt(bars: OiBar[], tf: number): OiBar[] {
    if (!replaying()) return bars;
    const slot = Math.floor(pageNow() / tf);
    if (this.#oiCut?.src === bars && this.#oiCut.slot === slot) return this.#oiCut.out;
    const out = bars.filter(b => b[0] + tf <= slot * tf);
    this.#oiCut = { src: bars, slot, out };
    return out;
  }
  /**
   * The venues' own history further back than the readings held (oi-long.ts), read by the pane straight from the venues in a page and on a
   * server alike (the server's store holds a month): Bybit's from its API (years), Binance's from its daily archive (oi-archive.ts; years, about
   * half of the open interest added up). Each its own reader, window and retries.
   */
  readonly #long = new OiLongHistory((id, period, from, to) => {
    const listing = currentCoin().markets.bybit;
    if (!listing || `bybit:${listing.symbol}` !== id) return Promise.resolve([]);
    // Readings, each the close of the period that ends at it (`fetchOiHistory`): bars of the period they were read at.
    return fetchOiHistory(id, period, from, to, webGet, listing).then(rows => aggregateOi(rows, period));
  }, () => this.invalidate());
  readonly #longBinance = new OiLongHistory((id, period, from, to) => {
    const listing = currentCoin().markets.binance;
    if (!listing || listing.inverse || `binance:${listing.symbol}` !== id) return Promise.resolve([]);
    // The archive's readings are in the market's own units (1000PEPEUSDT's thousands): in coins as every other reading.
    return binanceOiArchive(listing.symbol, from, to, webGet).then(rows => aggregateOi(rows.map(r => ({ ...r, base: Number(r.base) * listing.unit })), period));
  }, () => this.invalidate());
  #seam: { parts: readonly OiPart[]; oi: readonly OiBar[]; id: string; seam: OiLongAnchor | null } | null = null;
  #chained: { seam: OiLongAnchor; period: number; rows: readonly (readonly OiBar[])[]; out: { bars: OiBar[]; venues: string[][]; sums: number[]; at: ReadonlyMap<string, { oi: number; change: number | null }>[] } } | null = null;
  /**
   * The long view, for venues added together that count Binance's or Bybit's perpetual and a view that starts before the readings held: the
   * seam (`oiLongSeamOf`), the venues' readings before it chained back from the line's level there (`oiLongChain`: each step moves by the
   * venues read at both its ends), and their period (the chart's while none are held yet). Null otherwise, and in a replay, which shows what
   * was known at its moment. Not for a view inside the readings held (review, 2026-10-30: the estimate took the place of the readings).
   */
  #extension(parts: readonly OiPart[], oi: readonly OiBar[], tf: number): { seam: OiLongAnchor; period: number; bars: readonly OiBar[]; venues: readonly (readonly string[])[]; sums: readonly number[]; at: readonly ReadonlyMap<string, { oi: number; change: number | null }>[] } | null {
    if (replaying() || parts.length < 2) return null;
    const markets = currentCoin().markets;
    const bybit = markets.bybit && !markets.bybit.inverse ? `bybit:${markets.bybit.symbol}` : null, binance = markets.binance && !markets.binance.inverse ? `binance:${markets.binance.symbol}` : null;
    const longIds = [binance, bybit].filter((id): id is string => id !== null && parts.some(part => part.id === id));
    if (!longIds.length) return null;
    const key = longIds.join(',');
    if (this.#seam?.parts !== parts || this.#seam.oi !== oi || this.#seam.id !== key) this.#seam = { parts, oi, id: key, seam: oiLongSeamOf(parts, longIds, oi) };
    const seam = this.#seam.seam, v = this.view;
    if (!seam || v.t0 >= oi[0]![0]) return null;
    const period = oiLongPeriod(tf, v.t1 - v.t0, this.plotW), held = new Map<string, OiLongHeld>();
    for (const [id, reader] of [[bybit, this.#long], [binance, this.#longBinance]] as const) {
      if (!id || !seam.at.has(id)) continue;
      const rows = reader.rows(id, period, v, seam.t);
      if (rows) held.set(id, rows);
    }
    if (!held.size) return { seam, period: tf, bars: [], venues: [], sums: [], at: [] };
    // One period for the chain: the one asked where a venue holds it, else the nearest held; a venue still being read at it waits.
    const use = [...held.values()].some(h => h.period === period) ? period : [...held.values()][0]!.period;
    const rows = new Map([...held].filter(([, h]) => h.period === use).map(([id, h]) => [id, h.bars] as const)), list = [...rows.values()];
    const was = this.#chained;
    const sameSeam = (a: OiLongAnchor): boolean => a.t === seam.t && a.level === seam.level && a.at.size === seam.at.size && [...a.at].every(([id, x]) => seam.at.get(id) === x);
    if (!was || !sameSeam(was.seam) || was.period !== use || was.rows.length !== list.length || list.some((r, i) => r !== was.rows[i])) this.#chained = { seam, period: use, rows: list, out: oiLongChain(rows, use, seam) };
    const out = this.#chained!.out;
    return { seam, period: use, bars: out.bars, venues: out.venues, sums: out.sums, at: out.at };
  }
  #paint(): void {
    const { ctx, palette: p, view: v } = this, pw = this.plotW, ph = this.h, state: AppState = this.store.state;
    // Replay: the bar under way at its moment would carry what came after; only bars that ended by then.
    if (this.#venues.value !== state.oiMarkets) this.#venues.value = state.oiMarkets;
    setHidden(this.#choose, state.oiMarkets !== 'custom');
    // Venues added together: the sum is made of the bars that ended by the replay's moment (oiPartsUntil), as NL/NS makes its own.
    const chartTf = TIMEFRAMES[state.timeframe] ?? 3_600_000, chartParts = oiPartsUntil(state.oiParts, chartTf, replaying() ? Math.floor(pageNow() / chartTf) * chartTf : Infinity);
    // Venues added together: the level chained from the bars' changes (it ends at the total now), so a venue whose readings start or stop
    // makes no step the bars do not show.
    const chartOi = chartParts.length > 1 ? chainedOi(oiSumOf(chartParts, chartTf)) : this.#oiAt(state.oi, chartTf), highlight = state.highlight;
    // The view's start, for older bars than the recent ones (Hub.oiReach: read once, kept).
    if (chartOi.length && !replaying()) this.reach(v.t0);
    // Zoomed out, the map's longer candles (`drawnTimeframe`, as the Volume strip): the bars are those candles, their changes and NL/NS parts
    // the chart candles' added up (oi-group.ts), and everything below (hover, table, Highlights, the Range summary) reads them.
    const drawnTf = drawnTimeframe(chartTf, v.t1 - v.t0, pw), grouped = drawnTf.ms > chartTf && chartOi.length && !replaying() ? this.#grouped(chartOi, chartParts, chartTf, drawnTf.ms, state.candles) : null;
    const tf = grouped ? drawnTf.ms : chartTf, parts = grouped ? grouped.parts : chartParts, oi = grouped ? grouped.oi : chartOi;
    const readout = this.head.querySelector('.readout');
    const say = (html: string): void => setHtml(readout, html);
    if (!oi.length) { this.#held = null; ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.fillText(state.oiReading ? t('Reading open interest…') : t('No open-interest history for this market yet.'), 12, ph / 2); say(''); this.#reading = null; this.#phone.nothing(); return; }
    const analysis = this.#analysis(oi, highlight, parts, tf, grouped ? grouped.change : null);
    const drawn = grouped ? { ...grouped, name: drawnTf.name } : null;
    // Further back than the readings held, the venues' history goes on from the seam (oi-long.ts): the bars before it, one venue's readings
    // alone, give way to it. It is drawn dashed with faint rise-or-fall bars: an estimate, chained over the venues read at both ends of each
    // step. (While its readings are read, the bars before the seam stay drawn.)
    const ext = this.#extension(parts, oi, tf), early = ext?.bars ?? [], seamI = early.length ? ext!.seam.index : 0, ep = ext?.period ?? tf;
    const visible: number[] = [], shownEarly: number[] = [];
    for (let i = seamI; i < oi.length; i++) if (oi[i]![0] + tf >= v.t0 && oi[i]![0] <= v.t1) visible.push(i);
    for (let j = 0; j < early.length; j++) if (early[j]![0] + ep >= v.t0 && early[j]![0] <= v.t1) shownEarly.push(j);
    // A view starting between the last reading's period and the seam: the last reading's level is what the line holds there.
    if (!shownEarly.length && early.length && early[early.length - 1]![0] < v.t0 && v.t0 < oi[seamI]![0]) shownEarly.push(early.length - 1);
    const seam = early.length ? oi[seamI]![0] : null;
    if (!visible.length && !shownEarly.length) { this.#keep(state, oi, parts, tf, highlight.on ? analysis.flag : null, seam, null, drawn); ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.fillText(ext && (this.#long.loading || this.#longBinance.loading) ? t('Reading the venues\' open-interest history…') : t('No open-interest samples in view.'), 12, ph / 2); say(''); this.#reading = null; this.#phone.nothing(); return; }
    // Geometry: the level on top, the change below (when the pane is tall enough to hold both).
    const split = ph >= 84, lineBottom = split ? Math.round(ph * 0.6) : ph - 6, bandTop = lineBottom + 12, bandBottom = ph - 5, mid = (bandTop + bandBottom) / 2, half = (bandBottom - bandTop) / 2;
    let lo = Infinity, hi = -Infinity;
    for (const i of visible) { const b = oi[i]!; lo = Math.min(lo, b[3], b[4]); hi = Math.max(hi, b[2], b[4]); }
    for (const j of shownEarly) { const b = early[j]!; lo = Math.min(lo, b[3], b[4]); hi = Math.max(hi, b[2], b[4]); }
    // The change bars against `barScale` (bar-scale.ts): the few changes far larger than the rest are cut at the band's edge and marked,
    // rather than drawing every other bar as a sliver.
    // The estimate's bars before the seam share the scale: one length, one scale on both sides of it.
    const earlyChange = (j: number): number => j > 0 ? early[j]![4] - early[j - 1]![4] : 0;
    const scaleDelta = barScale([...visible.map(i => Math.abs(analysis.delta[i]!)), ...shownEarly.map(j => Math.abs(earlyChange(j)))]);
    const pad = Math.max((hi - lo) * 0.18, hi * 0.0004), min = lo - pad, max = hi + pad;
    const y = (value: number) => 6 + (1 - (value - min) / (max - min)) * (lineBottom - 6);
    this.scaleAt = at => at <= lineBottom ? amount(min + (1 - (at - 6) / (lineBottom - 6)) * (max - min))
      : split && at >= bandTop && at <= bandBottom && scaleDelta > 0 ? `${at <= mid ? '+' : '−'}${amount(Math.abs(mid - at) / half * scaleDelta)}` : null;
    const xc = (i: number) => v.xOf(oi[i]![0] + tf / 2, pw), xe = (j: number) => v.xOf(early[j]![0] + ep / 2, pw);
    const first = visible.length ? Math.max(seamI, visible[0]! - 1) : -1, last = visible.length ? visible[visible.length - 1]! : -1;
    const lastBar = oi[oi.length - 1]!, newestCandle = state.candles[state.candles.length - 1];
    const newestRead = chartOi[chartOi.length - 1]!, reachT = Math.min(v.t1, Math.max(newestRead[0] + chartTf, newestCandle ? newestCandle[0] + chartTf : 0));
    const xEnd = Math.min(pw, v.xOf(reachT, pw)), xSampled = Math.min(pw, xc(oi.length - 1));
    const line = (from: number, to: number): void => { // step line over bars first..to, ending at the newest sample's centre
      ctx.beginPath(); ctx.moveTo(xc(from), y(oi[from]![4]));
      for (let i = from + 1; i <= to; i++) { ctx.lineTo(xc(i), y(oi[i - 1]![4])); ctx.lineTo(xc(i), y(oi[i]![4])); }
    };
    // Who made each change (NL/NS), by candle start, while the bars are split by who: the view's candles from its left edge (the pane shows no
    // running sums, so the Delta pane's restart is not needed here).
    // From the first drawn candle's start: its parts are of every chart candle in it, not only of those right of the view's edge.
    const fineWho = state.oiChange === 'who' ? this.#whoByStart(this.nlns.forView(state, grouped ? drawnStart(v.t0, tf) : v.t0, v.t1, pageNow(), 'none')) : null;
    const who = fineWho && grouped ? this.#groupedWho(fineWho, tf, oi[0]![0]) : fineWho;
    this.#keep(state, oi, parts, tf, highlight.on ? analysis.flag : null, seam, who, drawn);
    // Change histogram.
    if (split) {
      const emphasise = highlight.on;
      // Who made the change, by side: the buyers' part or the sellers' drawn stronger the more it outweighed the other, as the volume bars draw
      // their bigger side (traded/emphasis.ts), always: the two sides are stacked in one bar, so which made it does not show by length. The scale
      // is the parts' own, in coins: τ from the median of what opened (a rise) or closed (a fall) in the bars in view, and a floor of the
      // profiles' $25k (scaled to the coin) at the chart's price; without a price, the bars are drawn even.
      const mark = state.mark.price > 0 ? state.mark.price : state.candles[state.candles.length - 1]?.[4] ?? 0;
      const lean = who && mark > 0 ? { median: this.#leanMedian(who, oi, analysis.delta, visible), floor: emphasisFloor() / mark } : null;
      ctx.globalAlpha = 0.5; ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(0, Math.round(mid) + 0.5); ctx.lineTo(pw, Math.round(mid) + 0.5); ctx.stroke(); ctx.globalAlpha = 1;
      for (const i of visible) {
        if (i === 0) continue;
        const d = analysis.delta[i]!; if (d === 0) continue;
        const cut = Math.abs(d) > scaleDelta;
        const x0 = v.xOf(oi[i - 1]![0] + tf, pw), x1 = v.xOf(oi[i]![0] + tf, pw), h = Math.max(1, Math.min(1, Math.abs(d) / (scaleDelta || 1)) * half), w = Math.max(1, x1 - x0 - 1);
        const alpha = !emphasise ? OI_BAR_ALPHA : analysis.flag[i] ? 1 : 0.38;
        let cap = d > 0 ? p.bid : p.ask;
        // A bar whose side mostly did not come from its takers (sided by the way the price went, or no side known: no flow recorded) is drawn as
        // rising or falling, as Bars: Net draws every bar: the who colours are the takers' (review, 2026-11-22).
        const whoC = who?.get(oi[i]![0]);
        if (who && !(whoC && takerSidedShare(whoC) < 0.5)) {
          // Outward from the zero line: the buyers' part, the sellers', then what went to no side, each its share of what opened (a rise) or
          // closed (a fall). A fall's parts are lighter, outlined where the bar is wide enough: closed, as the Delta pane's Four parts draws them.
          const c = whoC, parts = c ? whoParts(c, d > 0) : null, total = parts ? parts.buy + parts.sell + parts.none : 0;
          // Each side's alpha as the volume strip sets it: worked out on the plain bar's weight (a fall's lighter: 0.55 of it, its stronger side at
          // most 0.8), then scaled by the bar's Highlights weight, so a bar that does not stand out stays fainter than one that does, its stronger
          // side too; the weaker side never fainter than OI_WEAK_ALPHA (or the bar).
          const plain = d > 0 ? OI_BAR_ALPHA : OI_BAR_ALPHA * 0.55, k = alpha / OI_BAR_ALPHA, fill = plain * k;
          const weighed = (a: number): number => Math.max(Math.min(fill, OI_WEAK_ALPHA), Math.min(1, a * k));
          const [buyStyle, sellStyle] = parts && lean ? candleSplitStyles(parts.buy, parts.sell, parts.none, lean.median, lean.floor, p, plain, d > 0 ? 1 : 0.8 * OI_BAR_ALPHA)
            : [{ color: p.candleUp, alpha: plain }, { color: p.candleDown, alpha: plain }];
          const segments: [number, string, number][] = parts && total > 0 ? [[parts.buy, buyStyle.color, weighed(buyStyle.alpha)], [parts.sell, sellStyle.color, weighed(sellStyle.alpha)], [parts.none, p.muted, fill]] : [[1, p.muted, fill]];
          const sum = total > 0 ? total : 1;
          let at = 0;
          for (const [size, color, a] of segments) {
            if (!(size > 0)) continue;
            const len = size / sum * h, y0 = d > 0 ? mid - at - len : mid + at;
            ctx.globalAlpha = a; ctx.fillStyle = color; ctx.fillRect(x0 + 0.5, y0, w, len);
            // A fall's outline: at the bar's weight, or the side's own where it is the weaker (an outline at full weight undid the dimming).
            if (d < 0 && w >= 6 && len >= 3) { ctx.globalAlpha = Math.min(alpha, a / 0.55); ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x0) + 1, Math.round(y0) + 0.5, Math.max(1, Math.round(w) - 1), Math.max(1, Math.round(len) - 1)); }
            at += len;
          }
          if (parts && total > 0) cap = parts.buy >= parts.sell && parts.buy >= parts.none ? p.candleUp : parts.sell >= parts.none ? p.candleDown : p.muted;
        } else {
          ctx.globalAlpha = alpha; ctx.fillStyle = cap;
          ctx.fillRect(x0 + 0.5, d > 0 ? mid - h : mid, w, h);
        }
        // A bar past the scale is cut at the band's edge: a gap across it near its end says it goes on (the popup gives its size).
        if (cut) cutGap(ctx, x0 + 0.5, d > 0 ? mid - h + BAR_CUT_PX : mid + h - BAR_CUT_PX - BAR_CUT_H, w);
        if (emphasise && analysis.flag[i]) { // a small cap outside the bar says "this one stands out"
          ctx.globalAlpha = alpha; ctx.fillStyle = cap;
          ctx.fillRect(x0 + 0.5, d > 0 ? mid - h - 2.5 : mid + h + 0.5, w, 2);
        }
      }
      // Before the seam: the estimate's changes, rising or falling only (no takers there), at the dashed line's weight.
      for (const j of shownEarly) {
        const d = earlyChange(j); if (d === 0) continue;
        const x0 = v.xOf(early[j - 1]![0] + ep, pw), x1 = v.xOf(early[j]![0] + ep, pw), h = Math.max(1, Math.min(1, Math.abs(d) / (scaleDelta || 1)) * half), w = Math.max(1, x1 - x0 - 1);
        ctx.globalAlpha = OI_BAR_ALPHA * 0.45; ctx.fillStyle = d > 0 ? p.bid : p.ask;
        ctx.fillRect(x0 + 0.5, d > 0 ? mid - h : mid, w, h);
        if (Math.abs(d) > scaleDelta) cutGap(ctx, x0 + 0.5, d > 0 ? mid - h + BAR_CUT_PX : mid + h - BAR_CUT_PX - BAR_CUT_H, w);
      }
      ctx.globalAlpha = 1;
    }
    if (isPhone() && visible.length) {
      const from = Math.round(y((shownEarly.length ? early[shownEarly[0]!]! : oi[first]!)[4])) + 0.5;
      ctx.save(); ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.7; ctx.setLineDash([1, 3]); ctx.beginPath(); ctx.moveTo(0, from); ctx.lineTo(pw, from); ctx.stroke(); ctx.restore();
    }
    // Level: soft area, step line, dashed continuation, sample dots.
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.lineWidth = 1.6; ctx.strokeStyle = p.accent; ctx.fillStyle = p.accent;
    if (shownEarly.length) {
      // The venues' history: a step line through the estimate's readings, the last stepping to the line's level where the line starts (the
      // chain is anchored there), faint and dashed as the stretches with fewer venues are. Readings under 6 px apart (a day apart over
      // a year) are joined straight: steps that narrow broke the dashes into specks.
      const j0 = Math.max(0, shownEarly[0]! - 1), j1 = Math.min(early.length - 1, shownEarly[shownEarly.length - 1]! + 1), joins = j1 === early.length - 1;
      const endX = joins ? xc(seamI) : xe(j1), stepped = pw * ep / Math.max(1, v.t1 - v.t0) >= 6;
      const trace = (): void => {
        ctx.beginPath(); ctx.moveTo(xe(j0), y(early[j0]![4]));
        for (let j = j0 + 1; j <= j1; j++) { if (stepped) ctx.lineTo(xe(j), y(early[j - 1]![4])); ctx.lineTo(xe(j), y(early[j]![4])); }
        if (joins) { if (stepped) ctx.lineTo(endX, y(early[j1]![4])); ctx.lineTo(endX, y(oi[seamI]![4])); }
      };
      trace(); ctx.lineTo(endX, lineBottom); ctx.lineTo(xe(j0), lineBottom); ctx.closePath();
      ctx.globalAlpha = 0.05; ctx.fill();
      trace(); ctx.globalAlpha = 0.45; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    // Venues added together: where fewer of them have a reading than elsewhere in view (a recording gap), the sum is drawn dashed and faint,
    // so a gap does not read as positions opened or closed.
    // Grouped: the venues read at each drawn candle's last chart candle, held as the chart candles hold them (`groupVenues`).
    const venues = parts.length > 1 ? grouped ? grouped.read : oiSumOf(parts, tf).venues : null, most = venues ? Math.max(...visible.map(i => venues[i] ?? 0)) : 0;
    if (visible.length) {
      // The line holds the last sample on screen. It ends at the newest sample's centre only when that sample is the one on screen; looking at
      // the past it carries its level to the edge of the view, and the newest value (which is somewhere to the right) is not joined to it.
      const tail = oiTail(oi.length, last, xSampled, pw), endY = y(oi[last]![4]);
      line(first, last); ctx.lineTo(tail.x, endY); ctx.lineTo(tail.x, lineBottom); ctx.lineTo(xc(first), lineBottom); ctx.closePath();
      ctx.globalAlpha = 0.09; ctx.fill(); ctx.globalAlpha = 1;
      if (venues && visible.some(i => (venues[i] ?? 0) < most)) {
        const full = (i: number): boolean => (venues[i] ?? 0) >= most;
        for (let i = first; i <= last; i++) {
          const x0 = i === first ? xc(i) : xc(i), y0 = y(oi[Math.max(first, i - 1)]![4]);
          ctx.setLineDash(full(i) ? [] : [3, 3]); ctx.globalAlpha = full(i) ? 1 : 0.45; ctx.beginPath();
          if (i === first) { ctx.moveTo(x0, y(oi[i]![4])); } else { ctx.moveTo(x0, y0); ctx.lineTo(x0, y(oi[i]![4])); }
          ctx.lineTo(i === last ? tail.x : xc(i + 1), y(oi[i]![4])); ctx.stroke();
        }
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      } else { line(first, last); ctx.lineTo(tail.x, endY); ctx.stroke(); }
      if (tail.live && xEnd > xSampled + 2) { ctx.globalAlpha = 0.55; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(xSampled, y(lastBar[4])); ctx.lineTo(xEnd, y(lastBar[4])); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
      ctx.lineWidth = 1;
      const spacing = visible.length > 1 ? (xc(visible[visible.length - 1]!) - xc(visible[0]!)) / (visible.length - 1) : 99;
      if (spacing >= 9) { ctx.fillStyle = p.accent; for (const i of visible) { ctx.beginPath(); ctx.arc(xc(i), y(oi[i]![4]), 2.4, 0, Math.PI * 2); ctx.fill(); } }
    }
    ctx.restore();
    ctx.fillStyle = p.muted; ctx.textAlign = 'left';
    // A coin counted in billions (PEPE) would not fit the axis written out in full, nor would any on a phone's narrow scale.
    const amount = (v: number): string => isPhone() ? coinSize(v, '') : Math.abs(v) >= 1e6 ? usd(v) : fmtPrice(v, 1);
    // What is open now stands at the line's end on a phone, and a dotted line keeps the level the view begins with, to read the rest against.
    if (visible.length && oi[last]![0] + tf >= v.t0 && last === oi.length - 1) this.endTags([{ y: y(oi[last]![4]), text: amount(oi[last]![4]), color: p.accent }], lineBottom);
    this.scaleSays(amount(max), 10); this.scaleSays(amount(min), lineBottom - 4);
    if (split && visible.length) { this.scaleSays(`±${amount(scaleDelta)}`, mid); }
    // Readout: the hovered sample, else the newest, with where the data comes from and how old it is.
    const hover = state.hover;
    // Over the venues' history: the estimate there, marked as one, with the venues it was chained over. Keep the Table drawn across the seam too
    // (Karl, 2026-12-06: hovering left of the seam on 1m zoomed out made the table vanish and popped the floating card back up).
    if (hover && early.length && hover.t < oi[seamI]![0]) {
      let j = 0;
      while (j + 1 < early.length && early[j + 1]![0] <= hover.t) j++;
      this.reads(early[j]![0], early[j]![0] + ep);
      const there = early[j]!, change = j > 0 ? there[4] - early[j - 1]![4] : null, sign = change === null ? '' : change > 0 ? '+' : change < 0 ? '−' : '';
      const before = j > 1 ? early[j - 1]![4] - early[j - 2]![4] : null;
      const name = Object.entries(TIMEFRAMES).find(([, ms]) => ms === ep)?.[0] ?? '';
      const venues = ext!.venues[j] ?? [], sum = ext!.sums[j] ?? 0, k = sum > 0 ? (there[4] / sum).toFixed(2) : '';
      const from = venues.length > 1 ? t('from Binance\'s and Bybit\'s {period} history, scaled to meet the line', { period: name })
        : venues[0]?.startsWith('binance:') ? t('from Binance\'s {period} history ×{k}, scaled to meet the line', { period: name, k })
        : t('from Bybit\'s {period} history ×{k}, scaled to meet the line', { period: name, k });
      const card = oiCardLines({ time: there[0], level: there[4], change, before, rank: null, of: 0, sigma: null, source: from, staleMin: null, estimate: true });
      if (this.pointer) this.#lines = card;
      if (state.oiTable && parts.length > 1) {
        const room: TableRoom = { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: false }, foot = `${clock(there[0], true)} ${coinOf(state)}`;
        const lines = tableLines(card), briefs = oiTableBriefs(lines, { coin: coinOf(state) });
        if (this.#table.draw(ctx, p, room, { heads: ['', 'OI', 'Δ', t('Share')], minCols: 2, cardCols: 1, focus: -1, foot, rows: oiEstimateTableRows(parts, ext!.at[j], there[4], p), lines, briefs, briefRows: state.oiChange === 'who' ? 4 : 2, restKey: `${state.marketId}\u0001${state.timeframe}\u0001${state.oiChange}\u0001${highlight.on}` })) this.#lines = null;
      }
      const estimated = clock(there[0], true);
      this.#reading = () => whoReading(null, change, there[4], estimated, [from]);
      this.#phone.say({ ...whoAnswer(null, change, there[4]), at: estimated });
      say(`${t('base')} <b>≈ ${fmtPrice(there[4], 1)}</b>${change === null ? '' : ` Δ <b class="${change > 0 ? 'bid' : change < 0 ? 'ask' : ''}">≈ ${sign}${fmtPrice(Math.abs(change), 1)}</b>`} <span class="muted">${from}</span>`);
      return;
    }
    let shown = oi.length - 1;
    if (hover) { shown = -1; for (let i = 0; i < oi.length; i++) if (oi[i]![0] <= hover.t) shown = i; else break; if (shown < 0) shown = 0; }
    const bar = oi[shown]!, d = shown > 0 ? analysis.delta[shown]! : 0, flagged = highlight.on && analysis.flag[shown] === 1;
    const age = pageNow() - newestRead[0], stale = age > Math.max(3 * chartTf, 3 * 60_000);
    const sign = d > 0 ? '+' : d < 0 ? '−' : '';
    const from = oiSourceText(state, venues?.[shown]), source = from ? ` <span class="muted">${from}</span>` : '';
    const sigma = flagged && Number.isFinite(analysis.sigma[shown]) ? ` <span class="muted">${analysis.sigma[shown]!.toFixed(1)}σ</span>` : '';
    const over = hover && this.pointer ? barAt(oi, tf, hover.t) : -1;
    this.reads(bar[0], bar[0] + tf);
    if (over === oi.length - 1 && hover && hover.t >= oi[over]![0] + tf) this.cursorT = oi[over]![0] + tf / 2;
    // A bar's card: its level and change (the bar's own: the venues added up by their changes), the change before, its rank among the bars in view and
    // how unusual it is, then who made the change (NL/NS) before its closing words.
    let counted: number[] | null = null;
    const cardAt = (i: number): InfoLine[] => {
      const there = oi[i]!, change = i > 0 ? analysis.delta[i]! : null, size = change === null ? 0 : Math.abs(change), seen = counted ??= visible.filter(j => j > 0);
      const lines = oiCardLines({
        time: there[0], level: there[4], change, before: i > 1 ? analysis.delta[i - 1]! : null,
        rank: change === null || !seen.length ? null : 1 + seen.filter(j => Math.abs(analysis.delta[j]!) > size).length, of: seen.length,
        sigma: highlight.on && analysis.flag[i] === 1 && Number.isFinite(analysis.sigma[i]) ? analysis.sigma[i]! : null,
        source: oiSourceText(state, venues?.[i]),
        staleMin: i === oi.length - 1 && stale ? Math.round(age / 60_000) : null,
      });
      const c = who?.get(there[0]);
      if (c && lines.length) lines.splice(lines.length - 1, 0, ...nlnsWhoLines(c, coinOf(state)));
      return lines;
    };
    if (over >= 0) this.#lines = cardAt(over);
    // Who holds it and who moved it, at the bar read, and under them what the card says of that bar (its level, change, rank, who opened and closed).
    // With Table on the pane shows no card, as the Depth pane does (Karl, 2026-12-05: "when the table is enabled, it should never appear"): wherever
    // the table is drawn the card is not, also beside a table too short for every line. A candle whose card says a note more than the one at rest
    // (some venues not read minute by minute, a side the price decided) did not fit and brought the card back on that candle alone, so it came and
    // went as the pointer crossed the candles. Where the lines do not fit, their figures without the notes do (`oiTableBrief`).
    // Grouped: the venues as read at the drawn candle's last chart candle (its level's), each with its own change over the drawn candle as the
    // chart candles count it (`groupVenues`), as the Range rows say.
    const venuesThen = state.oiTable && parts.length > 1 ? grouped
      ? oiVenuesAt(grouped.fine.parts, grouped.fine.tfMs, grouped.venues.closeAt.get(bar[0]) ?? bar[0]).map(v => ({ ...v, change: grouped.venues.change.get(v.id)?.get(bar[0]) ?? null }))
      : oiVenuesAt(parts, tf, bar[0]) : [];
    if (venuesThen.length) {
      const room: TableRoom = { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: !hover }, foot = `${hover ? clock(bar[0], true) : `${t('newest')} ${clock(bar[0])}`} ${coinOf(state)}`;
      const lines = tableLines(over === shown && this.#lines ? this.#lines : cardAt(shown));
      const shownSigma = flagged && Number.isFinite(analysis.sigma[shown]) ? analysis.sigma[shown]! : null;
      const briefs = oiTableBriefs(lines, { coin: coinOf(state), sigma: shownSigma });
      const restLines = !hover && !this.pointer ? oiTableReserve(lines, highlight.on) : undefined;
      if (this.#table.draw(ctx, p, room, { heads: ['', 'OI', 'Δ', t('Share')], minCols: 2, cardCols: 1, focus: -1, foot, rows: oiTableRows(venuesThen, p), lines, briefs, briefRows: state.oiChange === 'who' ? 4 : 2, restKey: `${state.marketId}\u0001${state.timeframe}\u0001${state.oiChange}\u0001${highlight.on}`, ...(restLines ? { restLines } : {}) })) this.#lines = null;
    } else if (state.oiTable && parts.length > 1) {
      // Gap candle with no per-venue readings: keep the venue list with muted dashes so the table never vanishes mid-hover.
      const room: TableRoom = { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: !hover }, foot = `${hover ? clock(bar[0], true) : `${t('newest')} ${clock(bar[0])}`} ${coinOf(state)}`;
      const lines = tableLines(over === shown && this.#lines ? this.#lines : cardAt(shown));
      const shownSigma = flagged && Number.isFinite(analysis.sigma[shown]) ? analysis.sigma[shown]! : null;
      const briefs = oiTableBriefs(lines, { coin: coinOf(state), sigma: shownSigma });
      const restLines = !hover && !this.pointer ? oiTableReserve(lines, highlight.on) : undefined;
      if (this.#table.draw(ctx, p, room, { heads: ['', 'OI', 'Δ', t('Share')], minCols: 2, cardCols: 1, focus: -1, foot, rows: oiEstimateTableRows(parts, undefined, bar[4], p), lines, briefs, briefRows: state.oiChange === 'who' ? 4 : 2, restKey: `${state.marketId}\u0001${state.timeframe}\u0001${state.oiChange}\u0001${highlight.on}`, ...(restLines ? { restLines } : {}) })) this.#lines = null;
    }
    if (isPhone()) {
      // As its bar is drawn: by who, unless most of it could not be told from who traded (then it stands as a rise or a fall).
      const c = who?.get(bar[0]) ?? null, sided = c && takerSidedShare(c) >= 0.5 ? c : null, change = shown > 0 ? d : null, when = clock(bar[0], true);
      const all = state.oiParts.length, here = venues?.[shown] ?? all, inst = state.oiInstrument || state.marketId;
      const fewer = all > 1 && here < all ? t('{n} of {m} venues', { n: here, m: all }) : null;
      this.#reading = () => whoReading(sided, change, bar[4], when, [...(fewer ? [fewer] : []), ...(sided?.byPrice ? [t('Where a market\'s flow is not recorded, the way the price went decides.')] : [])]);
      this.#phone.say({ ...whoAnswer(sided, change, bar[4]), at: hover && shown !== oi.length - 1 ? when : null,
        scope: `${all > 1 ? tn(all, '{n} venue', '{n} venues') : `${venueLabel(inst)} ${inst.split(':').slice(1).join(':')}`} · ${coinOf(state)}`,
        caveat: stale ? t('{n} min ago', { n: Math.round(age / 60_000) }) : fewer });
    }
    say(`${t('base')} <b>${fmtPrice(bar[4], 1)}</b> Δ <b class="${d > 0 ? 'bid' : d < 0 ? 'ask' : ''}">${sign}${fmtPrice(Math.abs(d), 1)}</b>${whoText(who?.get(bar[0]), d)}${sigma}${source}${stale ? ` <span class="ask">${t('last sample {n} min ago', { n: Math.round(age / 60_000) })}</span>` : ''}`);
  }
}

/** The Liquidity Tracker's size filters' menus (any size can be typed; the menus' "any" and "no cap" are 0). */
const MIN_SIZES = [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];
const MAX_SIZES = [100_000, 250_000, 500_000, 1_000_000, 5_000_000];
/** The half-lives a phone has a chip for (the others are in the sheet's menu); 10 bp is the default (Karl, 2026-11-03). */
const LT_CHIPS: readonly number[] = [10, 25, 50, 100, 250];
const MINUTE = 60_000;

/** Liquidity Tracker row: distance-weighted bid and ask liquidity of the books counted (Venues: book-markets.ts) added up, over time (see lt.ts). */
export class LtPane extends TimePane {
  /** The series drawn, with the markets it was asked for (its parts are theirs, in that order). */
  /** The last answer, its windows' length, and what it was asked for (the venues and settings then, not the controls' later values). */
  #series: (LtSeries & { stepMs: number; ids: readonly string[]; asked: { halfLifeBp: number; minUsd: number; maxUsd: number; average: boolean }; answeredAt: number }) | null = null;
  /** What the pane drew last, for its Range summary (range/lt-lines.ts): the same object while that does not change. */
  #held: LtPaneHeld | null = null;
  get rangeHeld(): LtPaneHeld | null { return this.#held; }
  /**
   * What a snapshot of the pane is for, now: the books counted (Venues), the half-life, the size filters and the mode; in coins the timeframe of
   * the candles that price it (the chart's, or the one before while its candles still stand: store.ts `candlesTimeframe`).
   */
  rangeKey(state: AppState): string { return ltHeldKey(bookIds(state), state.lt, state.candlesTimeframe ?? state.timeframe); }
  #publish(held: LtPaneHeld | null): void { if (held !== this.#held) { this.#held = held; this.rangeChanged(); } }
  #key = ''; #busy = false; #lastAt = 0;
  #sync: (() => void)[] = [];
  #card = new HoverCard();
  #lines: InfoLine[] | null = null;
  readonly #tableBox = document.createElement('input');
  /** Whose books the lines add up (book-markets.ts), one choice with the Depth pane's. */
  readonly #venues: BookVenues;
  /** Each market's figures at the window read, on the pane (pane-table.ts): who holds the liquidity the lines add up, and which way each leans. */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn) });
  /** The markets in the table's order (`ltRank`: the most liquidity on average over the windows each holds first), worked out once per series. */
  #rank: { series: object; n: number; order: number[] } | null = null;
  constructor(host: HTMLElement, store: Store, view: View, private hub: Hub) {
    super(host, store, view, 'lt');
    this.hub.onLtLane = () => this.invalidate();
    this.head.innerHTML = `<strong>${t('Liquidity Tracker')}</strong><span class="readout"></span>`;
    this.head.querySelector('strong')!.after(helpButton('ltPane'));
    this.#titleTip();
    const lt = () => this.store.state.lt;
    const patch = (change: Partial<AppState['lt']>) => this.store.set({ lt: { ...lt(), ...change } });
    // One group, so the header's rule that puts its last control at the right edge moves them all together (each went on its own, so only the last
    // one stood at the right).
    const group = el('span', { class: 'ctl ctl-group' }); this.head.append(group);
    // Whose books, first (shared with the Depth pane): the venues switched on, the chart market's, or the markets chosen.
    this.#venues = new BookVenues(store); group.append(this.#venues.root);
    this.#sync.push(() => this.#venues.sync());
    const select = (label: string, title: string, options: [string, string][], get: () => string, set: (value: string) => void): HTMLLabelElement => {
      const wrap = document.createElement('label'); wrap.className = 'ctl'; setTip(wrap, title); wrap.append(label);
      const control = document.createElement('select');
      for (const [value, text] of options) control.append(new Option(text, value));
      control.value = get(); control.onchange = () => set(control.value);
      wrap.append(control); group.append(wrap);
      this.#sync.push(() => { if (control.value !== get()) control.value = get(); });
      return wrap;
    };
    // Any size, typed or from the menu; 0 is no filter.
    const size = (label: string, title: string, sign: '≥' | '≤', none: string, presets: readonly number[], get: () => number, put: (usd: number) => void): HTMLLabelElement => {
      const wrap = document.createElement('label'); wrap.className = 'ctl'; setTip(wrap, title); wrap.append(label);
      const control = sizeControl(label, { sign, value: scaledUsd(get()), presets: presets.map(scaledUsd), min: 1, max: scaledUsd(SIZE_MAX_USD), none }, v => put(v === 0 ? 0 : unscaledUsd(v)));
      wrap.append(control.root); group.append(wrap);
      this.#sync.push(() => control.set(scaledUsd(get())));
      return wrap;
    };
    // Exactly the half-lives the recording keeps the tracker for (`shared/lt-sample.ts`).
    const half = select(t('Half-life'), t("Distance from the touch, in basis points of price, at which a level's weight halves"), LT_HALF_LIVES.map(v => [String(v), `${v} bp`]), () => String(lt().halfLifeBp), v => patch({ halfLifeBp: Number(v) }));
    const min = size(t('Min'), t('Ignore price bins smaller than this'), '≥', t('any'), MIN_SIZES, () => lt().minUsd, v => patch({ minUsd: v }));
    const max = size(t('Max'), t('Ignore price bins larger than this'), '≤', t('no cap'), MAX_SIZES, () => lt().maxUsd, v => patch({ maxUsd: v }));
    // A pane's choices come first and its switches after them, the table's last at the right end (as on every pane).
    const viewChoice = select(t('View'), t('Bid and ask lines, or the imbalance (bid - ask) / (bid + ask)'), [['lines', t('Bid & ask')], ['imbalance', t('Imbalance')]], () => lt().view, v => patch({ view: v as AppState['lt']['view'] }));
    const avg = document.createElement('label'); avg.className = 'ctl'; setTip(avg, t('Divide by the summed weights of the non-empty levels, as if each had size 1'));
    const box = document.createElement('input'); box.type = 'checkbox'; box.checked = lt().average; box.onchange = () => patch({ average: box.checked });
    avg.append(box, t('Per level')); group.append(avg);
    // The balance tipping can sound (the threshold and the volume are in the Sounds panel).
    const bell = document.createElement('label'); bell.className = 'ctl'; const bellBox = document.createElement('input'); bellBox.type = 'checkbox';
    bellBox.onchange = () => setPanelSwitch(this.store, 'depth', bellBox.checked);
    bell.append(bellBox, t('Sound')); setTip(bell, t('Within 1% of the price, the bids outweigh the asks (or the other way round) by more than this share. It sounds once and again only after the book has come back. Three steps.')); group.append(bell);
    this.#sync.push(() => { bellBox.checked = panelSwitchOn(this.store, 'depth'); });
    this.#sync.push(() => { if (box.checked !== lt().average) box.checked = lt().average; });
    const table = el('label', { class: 'ctl', tip: `${t('Each venue\'s weighted bids and asks, their imbalance and its share of the total in a table on the pane, at the pointer\'s time or the newest. The largest venues get a row each; the rest are added up in the last row.')} ${t('× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.')}` });
    this.#tableBox.type = 'checkbox'; this.#tableBox.checked = store.state.ltTable; this.#tableBox.onchange = () => store.set({ ltTable: this.#tableBox.checked });
    table.append(this.#tableBox, t('Table')); group.append(table);
    this.#sync.push(() => { this.#tableBox.checked = this.store.state.ltTable; });
    addTune(this.head, [this.#venues.root, half, min, max, viewChoice, avg, bell, table], t('Liquidity Tracker'), { fold: true });
    const own = (wrap: HTMLElement): HTMLElement => wrap.querySelector<HTMLElement>('.size-ctl')!, pick = (wrap: HTMLElement): HTMLSelectElement => wrap.querySelector('select')!, d = byDefault();
    this.#phone = new PaneHead(this.root, this.head, {
      name: t('Liquidity Tracker'), help: 'ltPane', widest: () => [t('Bids {value}', { value: '1.29×' }), t('Asks {value}', { value: '1.29×' })],
      // One tap to each half-life (the owner's wish of 2026-10-26: a menu is a long way to the one wanted): the ones used, and the one chosen.
      slot: { label: t('Half-life'), options: () => LT_HALF_LIVES.filter(bp => LT_CHIPS.includes(bp) || bp === lt().halfLifeBp).map(bp => ({ value: String(bp), label: String(bp), tip: `${bp} bp` })), value: () => String(lt().halfLifeBp), set: v => patch({ halfLifeBp: Number(v) }) },
      rows: () => [
        ...this.#venues.rows(),
        rowOf(pick(half), t('Half-life'), String(d.lt.halfLifeBp)),
        { kind: 'own', label: t('Min'), control: own(min), changed: lt().minUsd !== d.lt.minUsd, reset: () => patch({ minUsd: d.lt.minUsd }) },
        { kind: 'own', label: t('Max'), control: own(max), changed: lt().maxUsd !== d.lt.maxUsd, reset: () => patch({ maxUsd: d.lt.maxUsd }) },
        rowOf(pick(viewChoice), t('View'), d.lt.view),
        leverOf(box, t('Per level'), d.lt.average), leverOf(bellBox, t('Sound')), leverOf(this.#tableBox, t('Table'), d.ltTable),
      ],
      reading: () => this.#reading?.() ?? null,
    });
    this.#sync.push(() => this.#phone.sync());
  }
  /** Its row and drawer on a phone, where it stands under the map without a tab of its own (pane-head.ts), and the figures behind what the row says. */
  readonly #phone: PaneHead;
  #reading: (() => Reading) | null = null;
  /** Recompute on the next draw and reflect persisted settings in the controls. */
  refresh(): void { this.#key = ''; for (const sync of this.#sync) sync(); this.invalidate(); this.rangeStale(); }
  /** The units the title's tip was written in (it names them). */
  #tipUnits = '';
  #titleTip(): void {
    const now = pageUnits(); if (now === this.#tipUnits) return;
    this.#tipUnits = now;
    setTip(this.head.querySelector('strong')!, inCoins()
      ? t("Weighted {unit} liquidity near the touch: each venue counted (Venues) measured from its own best bid and best ask, then added up. A level weighs 1 at the touch and halves every half-life. The size filter applies to a venue's aggregated size at one price bin, not to individual orders.", { unit: unitName() })
      : t("Weighted USD liquidity near the touch: each venue counted (Venues) measured from its own best bid and best ask, then added up. A level weighs 1 at the touch and halves every half-life. The size filter applies to a venue's aggregated size at one price bin, not to individual orders."));
  }
  /**
   * The series in coins (lt.ts `ltInCoins`, each window at the chart candles overlapping it, `tfMs` long: none, no coin figure), worked out once
   * per series, candles and timeframe, and only in coins.
   */
  #coinSeries: { series: object; candles: unknown; tfMs: number; prices: Float64Array; value: ReturnType<typeof ltInCoins> } | null = null;
  #inCoins(s: LtSeries & { stepMs: number }, candles: AppState['candles'], tfMs: number): { prices: Float64Array; value: ReturnType<typeof ltInCoins> } {
    const held = this.#coinSeries;
    if (held && held.series === s && held.candles === candles && held.tfMs === tfMs) return held;
    const prices = ltPrices(s.times, s.stepMs, candles, tfMs);
    this.#coinSeries = { series: s, candles, tfMs, prices, value: ltInCoins(s, prices) };
    return this.#coinSeries;
  }

  protected draw(): void {
    this.#lines = null;
    this.#table.clear();
    this.#titleTip();
    this.#paint();
    const at = this.pointer;
    if (this.#lines && at) this.#card.show(this.#lines, at.x, at.y); else this.#card.hide();
  }
  protected override undrawn(): void { this.#lines = null; this.#table.clear(); this.#card.hide(); }
  protected override ownsPoint(x: number): boolean { return this.#table.owns(x, this.pointer); }
  #paint(): void {
    const { ctx, palette: p, view: v } = this, pw = this.plotW, ph = this.h, state = this.store.state, lt = state.lt;
    this.#venues.follow();
    const ids = bookIds(state);
    const emptyScope = bookEmptyMessage(state);
    // Nothing to add up: the reason on the pane, and no figures in the header from the books counted before.
    if (emptyScope) { this.#reading = null; this.#phone.nothing(); this.#publish(null); setText(this.head.querySelector('.readout'), ''); ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.fillText(emptyScope, 12, ph / 2); return; }
    const t0 = Math.floor(v.t0 / MINUTE) * MINUTE, t1 = Math.ceil(v.t1 / MINUTE) * MINUTE;
    // Where the trackers come from: the lane (the tracker alone, asked for by this pane: lt-lane.ts) where the source has one and no size filter is
    // set; the recorded columns (the books the map is drawn from, which a size filter needs, and which the browser engine has at hand) otherwise.
    const lane = this.hub.ltLane, useLane = lane.serve(ids, v, pw, lt.halfLifeBp, lt.minUsd > 0 || lt.maxUsd > 0);
    // Each market's part is asked for whenever more than one market is counted: the table lists them, and the Range summary measures only the
    // windows that hold every one of them (a window lacking one reads lower for that alone).
    const parts = ids.length > 1;
    const key = useLane ? `lane|${ids.join(',')}|${t0}|${t1}|${lane.version}|${lt.halfLifeBp}|${lt.average}|${parts}`
      : `${ids.join(',')}|${t0}|${t1}|${this.hub.columnsVersion}|${lt.halfLifeBp}|${lt.minUsd}|${lt.maxUsd}|${lt.average}|${parts}`;
    const liveTail = v.t1 > Date.now() - 2 * MINUTE;
    if (ids.length && !this.#busy && (key !== this.#key || (liveTail && performance.now() - this.#lastAt > 1_500))) {
      this.#key = key; this.#busy = true; this.#lastAt = performance.now();
      const params = { halfLifeBp: lt.halfLifeBp, minUsd: scaledUsd(lt.minUsd), maxUsd: scaledUsd(lt.maxUsd), average: lt.average };
      // While the lane holds nothing for the step or half-life just chosen, the series on screen stays (it carries its own step) rather than a blank.
      const asked = [...ids], settings = { halfLifeBp: lt.halfLifeBp, minUsd: lt.minUsd, maxUsd: lt.maxUsd, average: lt.average };
      void this.hub.lt(asked, t0, t1, params, useLane, parts).then(r => { if (!(useLane && !lane.holds && this.#series)) this.#series = { ...r, stepMs: r.stepMs ?? this.hub.columnStepMs, ids: asked, asked: settings, answeredAt: Date.now() }; this.#busy = false; this.invalidate(); }, () => { this.#busy = false; });
    }
    const s = this.#series, readout = this.head.querySelector('.readout')!;
    if (!s || !s.times.length) { this.#reading = null; this.#phone.nothing(); this.#publish(null); ctx.fillStyle = p.muted; ctx.fillText(t('Liquidity tracker is collecting…'), 12, ph / 2); setText(readout, ''); return; }
    let n = s.times.length;
    // In a replay only the windows that had ended by its moment: one under way then is the mean of samples taken after it.
    if (replaying()) n = shownBy(s.times, s.stepMs, pageNow());
    // In coins (units.ts) the figures and the lines are each window's dollars over its price (lt.ts `ltInCoins`); the filters stay dollars, and
    // the imbalance is the same in either units.
    // The candles are priced at their own timeframe (store.ts `candlesTimeframe`: right after a switch they can be the one before's).
    const coins = inCoins(), pricedBy = state.candlesTimeframe ?? state.timeframe;
    const inCoin = coins ? this.#inCoins(s, state.candles, TIMEFRAMES[pricedBy] ?? 3_600_000) : null, bidS = inCoin?.value.bid ?? s.bid, askS = inCoin?.value.ask ?? s.ask;
    {
      // The snapshot of what is drawn: a new one only for a new answer, a replay's cut moving, or its minute; in coins also new prices (the
      // candles), and either way other units (the key holds them).
      // No book to ask for (none yet, or the books counted away from the feed for a moment: book-markets.ts): nothing is asked and the old
      // series stays drawn, but it stands for no book now.
      // A toggle either way changes the coin arrays held (none in dollars), so it republishes, under the key of the units now.
      const replayAt = replaying() ? Math.floor(pageNow() / MINUTE) * MINUTE : null, was = this.#held;
      if (!ids.length) this.#publish(null);
      else if (!was || was.times !== s.times || was.shown !== n || was.replayAt !== replayAt || (was.coins?.bid ?? null) !== (inCoin?.value.bid ?? null)) {
        const a = s.asked;
        this.#publish({ key: ltHeldKey(s.ids, a, pricedBy), ids: s.ids, names: bookNames(s.ids, state.markets), halfLifeBp: a.halfLifeBp, minUsd: a.minUsd, maxUsd: a.maxUsd,
          minApplied: scaledUsd(a.minUsd), maxApplied: scaledUsd(a.maxUsd), average: a.average,
          times: s.times, bid: s.bid, ask: s.ask, parts: s.parts ?? null, approx: s.approx ?? null, stepMs: s.stepMs, shown: n, replayAt, answeredAt: s.answeredAt,
          ...(inCoin ? { coins: { bid: inCoin.value.bid, ask: inCoin.value.ask, coin: unitName() } } : {}) });
      }
    }
    if (!n) { setText(readout, ''); return; }
    const step = s.stepMs, xOf = (t: number) => v.xOf(t + step / 2, pw);
    let max = 0;
    // A window with no price to value it at in coins (NaN: no candle at all) is drawn as a gap, never read into the scale.
    for (let i = 0; i < n; i++) if (s.times[i]! + step >= v.t0 && s.times[i]! <= v.t1 && bidS[i] === bidS[i] && askS[i] === askS[i]) max = Math.max(max, bidS[i]!, askS[i]!);
    ctx.fillStyle = p.muted; ctx.textAlign = 'left';
    if (lt.view === 'lines') {
      // The dollar floor is a dollar's worth of the coin in coins (units.ts `unitFloor`, at the newest window's price): the same lines either way.
      const hi = Math.max(max, unitFloor(inCoin?.prices[n - 1] ?? 0)) * 1.08, y = (value: number) => ph - 6 - value / hi * (ph - 12);
      this.scaleAt = at => amountText(Math.max(0, (ph - 6 - at) / (ph - 12) * hi), coins);
      // On a phone the lines have round gridlines to read their height by and a tag at their ends with the newest figure, as the map's price has;
      // the desktop keeps its two numbers (Karl, 2026-10-26: the tracker is the pane that is looked at).
      const phone = isPhone(), ticks = phone ? niceTicks(0, hi, 3).values.filter(value => value > 0) : [];
      if (phone && ticks.length) {
        ctx.save(); ctx.strokeStyle = p.line; ctx.globalAlpha = 0.8; ctx.lineWidth = 1; ctx.setLineDash([1, 3]); ctx.beginPath();
        for (const value of ticks) { const gy = Math.round(y(value)) + 0.5; ctx.moveTo(0, gy); ctx.lineTo(pw, gy); }
        ctx.stroke(); ctx.restore();
      }
      if (state.highlight.on) { // the gap between the lines takes the colour of the side with more, stronger the larger the imbalance
        for (let i = 0; i < n; i++) {
          const t = s.times[i]!, b = bidS[i]!, a = askS[i]!, total = b + a; if (t + step < v.t0 - step || t > v.t1 + step || !(total > 0)) continue;
          const x0 = xOf(t - step / 2), x1 = xOf(t + step / 2), imbalance = Math.abs(b - a) / total, top = y(Math.max(a, b)), bottom = y(Math.min(a, b));
          ctx.globalAlpha = 0.06 + 0.4 * Math.min(1, imbalance / 0.4); ctx.fillStyle = b >= a ? p.bid : p.ask;
          ctx.fillRect(x0, top, Math.max(1, x1 - x0 - 0.3), Math.max(1, bottom - top));
        }
        ctx.globalAlpha = 1;
      }
      for (const [data, color] of [[bidS, p.bid], [askS, p.ask]] as const) {
        ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath();
        ltLinePath(ctx, s.times, data, n, step, v, xOf, y);
        ctx.stroke();
      }
      ctx.lineWidth = 1; ctx.fillStyle = p.muted;
      if (!phone) { this.scaleSays(amountText(hi, coins), 10); this.scaleSays('0', ph - 8); }
      else {
        // The newest figure of each line, in a tag at its end (the ask above the bid, never one over the other), and the round numbers between the tags.
        const last = n - 1;
        if (last >= 0 && s.times[last]! + step >= v.t0 && s.times[last]! <= v.t1 + step && bidS[last] === bidS[last] && askS[last] === askS[last]) this.endTags([{ y: y(askS[last]!), text: amountText(askS[last]!, coins), color: p.ask }, { y: y(bidS[last]!), text: amountText(bidS[last]!, coins), color: p.bid }]);
        for (const value of [0, ...ticks]) this.scaleSays(value === 0 ? '0' : amountText(value, coins), value === 0 ? ph - 8 : y(value));
      }
    } else {
      const mid = ph / 2, half = ph / 2 - 6;
      // The axis follows the data in view, as the lines' does (a book is rarely more than a few percent out of balance, and on ±100 % that is a hair):
      // the largest imbalance on screen, up to the next of 2, 5, 10, 20, 50 and 100 %. The height of a bar is its share of that.
      let largest = 0;
      for (let i = 0; i < n; i++) {
        const t = s.times[i]!, total = s.bid[i]! + s.ask[i]!; if (t + step < v.t0 || t > v.t1 || total <= 0) continue;
        largest = Math.max(largest, Math.abs(s.bid[i]! - s.ask[i]!) / total);
      }
      const axis = imbalanceAxis(largest);
      this.scaleAt = at => { const share = (mid - at) / half * axis; return `${share >= 0 ? '+' : '−'}${(Math.abs(share) * 100).toFixed(1)}%`; };
      for (let i = 0; i < n; i++) {
        const t = s.times[i]!, total = s.bid[i]! + s.ask[i]!; if (t + step < v.t0 || t > v.t1 || total <= 0) continue;
        const imb = (s.bid[i]! - s.ask[i]!) / total, x0 = xOf(t - step / 2), x1 = xOf(t + step / 2), height = Math.abs(imb) / axis * half;
        ctx.fillStyle = imb >= 0 ? p.bid : p.ask; ctx.globalAlpha = state.highlight.on ? 0.3 + 0.65 * Math.min(1, Math.abs(imb) / 0.5) : 0.7;
        ctx.fillRect(x0, imb >= 0 ? mid - height : mid, Math.max(1, x1 - x0 - 0.4), Math.max(1, height));
      }
      ctx.globalAlpha = 1; ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(pw, mid + 0.5); ctx.stroke();
      const edge = `${Math.round(axis * 100)}%`;
      ctx.fillStyle = p.muted; this.scaleSays(`+${edge}`, 10); this.scaleSays('0', mid); this.scaleSays(`-${edge}`, ph - 8);
    }
    // Readout follows the cursor, else the newest point.
    let at = n - 1;
    if (state.hover) { at = 0; for (let i = 0; i < n; i++) if (s.times[i]! <= state.hover.t) at = i; }
    // In coins the window's own figures, and the coin named after them (the header's numbers are bare, as the Depth header's are).
    // The imbalance from the dollars: the same as from the window's coins (one price values both sides), and known where they are not (no candle
    // overlaps the window: its figures are dashes, and no coin is named beside them).
    const db = s.bid[at]!, da = s.ask[at]!, b = bidS[at]!, a = askS[at]!, total = db + da, r = sideRatio(b, a), imb = total > 0 ? Math.round((db - da) / total * 100) : 0;
    const unit = coins && Number.isFinite(b) && Number.isFinite(a) ? ` ${unitName()}` : '';
    const larger = r?.lead ? ` <b class="${r.lead > 0 ? 'bid' : 'ask'}">${r.lead > 0 ? t('bids') : t('asks')} ${ratioFigure(r.ratio)}</b>` : '';
    // ≈: part of the line was worked out from the minutes' average books (a size filter, or minutes recorded before the tracker was kept: see the help).
    setHtml(readout, `${s.estimated ? '≈ ' : ''}${t('Bid')} <b class="bid">${amountText(b, coins)}</b> ${t('Ask')} <b class="ask">${amountText(a, coins)}</b>${unit} Δ <b${leanClass(b - a)}>${signedText(b - a)}</b> ${t('imb')} <b${leanClass(imb)}>${imb > 0 ? '+' : imb < 0 ? '−' : ''}${Math.abs(imb)}%</b>${larger} · ${tn(s.ids.length, '{n} venue', '{n} venues')}`);
    if (isPhone()) {
      const lead = leading(b, a), when = clock(s.times[at]!, true), window = at;
      this.#phone.say({ lead: !lead || !lead.lead ? evenly() : lead.lead > 0 ? { text: t('Bids {value}', { value: lead.text }), tone: 'bid' } : { text: t('Asks {value}', { value: lead.text }), tone: 'ask' },
        rest: [{ text: `LT ${lt.halfLifeBp} bp` }, { text: t('Bids {value}', { value: amountText(b, coins) }) }, { text: t('Asks {value}', { value: amountText(a, coins) }) }], at: state.hover && at < n - 1 ? when : null });
      this.#reading = () => {
        const whole = { name: t('Total'), cells: [{ text: amountText(b, coins), tone: 'bid' as const }, { text: amountText(a, coins), tone: 'ask' as const }, { text: `${imb > 0 ? '+' : imb < 0 ? '−' : ''}${Math.abs(imb)}%`, tone: toneOf(imb) }] };
        if (!s.parts || s.ids.length < 2) return { when, cols: [t('Bid'), t('Ask'), t('imb')], rows: [whole] };
        const order = ltRank(s.parts, s.times.length, s.ids.length, n), from = inCoin ? { times: s.times, bid: bidS, ask: askS, parts: inCoin.value.parts ?? s.parts } : s;
        return tableReading(ltHeads(s.parts), ltTableRows(ltRowsAt(from, bookNames(s.ids, state.markets), order, window, 12), p), when, whole);
      };
    }
    // The card reads the windows shown too: in a replay, never one under way at its moment or after it (the mask covers pixels, not the card).
    const over = state.hover && this.pointer ? readAt(slotAt(s.times.subarray(0, n), step, state.hover.t), state.hover.t, n - 1, s.times[n - 1]) : -1;
    if (over >= 0 && state.hover && state.hover.t >= s.times[over]! + step) this.cursorT = s.times[over]! + step / 2;
    this.reads(s.times[at]!, s.times[at]! + step);
    const cardAt = (i: number): InfoLine[] => ltCardLines({ time: s.times[i]!, bid: bidS[i]!, ask: askS[i]!, halfLifeBp: lt.halfLifeBp, venues: s.ids.length, ...(coins ? { coin: unitName() } : {}) });
    if (over >= 0) this.#lines = cardAt(over);
    // Each market at the window read (the readout's), and under them the card's lines (the total, its balance and how it was weighted): a table drawn,
    // complete or not, takes the card's place, as on every pane with one.
    if (state.ltTable && s.parts && s.ids.length > 1) {
      const parts = s.parts, windows = s.times.length;
      // The order is the series' (worked out once for it): rows keep their places while the pointer moves and as the newest window changes. It
      // ranks the dollars in either units; the rows say the window's figures as shown (in coins each at the window's price).
      if (this.#rank?.series !== s || this.#rank.n !== n) this.#rank = { series: s, n, order: ltRank(parts, windows, s.ids.length, n) };
      const names = bookNames(s.ids, state.markets), cap = tableRowCap(ph);
      const rows = ltRowsAt(inCoin ? { times: s.times, bid: bidS, ask: askS, parts: inCoin.value.parts ?? parts } : s, names, this.#rank.order, at, cap);
      const foot = `${s.estimated ? '≈ ' : ''}${state.hover ? clock(s.times[at]!, true) : `${t('newest')} ${clock(s.times[at]!)}`}`;
      // Per level is what the series was worked out with (its parts carry the weights), not the setting, which a new series may still be on its way for.
      const heads = ltHeads(parts), lines = headed(t('Total'), tableLines(over === at && this.#lines ? this.#lines : cardAt(at)));
      const cells = rows.length ? ltTableRows(rows, p) : this.#rank.order.slice(0, cap).map(m => [{ text: names[m] ?? '' }, ...Array.from({ length: heads.length - 1 }, () => ({ text: '–', color: p.muted }))]);
      if (cells.length && this.#table.draw(ctx, p, { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: !state.hover }, { heads, minCols: 3, plateMin: heads.length - 1, cardCols: 1, focus: -1, foot, rows: cells, lines, restKey: `${state.marketId}\u0001${state.timeframe}` })) this.#lines = null;
    }
  }
}

/**
 * One line of the Liquidity Tracker on the path begun: through the windows of the first `n` in view (a window either side of it too, so the line
 * runs off the edges), starting afresh after a gap of more than two and a half windows and after a window with no figure (NaN: in coins one no
 * chart candle prices, lt.ts `ltPrices`), so it never joins across either. A window with a figure alone between windows without one is a short
 * dash a window wide, so it does not vanish (a lone window beside a gap of time alone draws nothing, as it always did).
 */
export function ltLinePath(ctx: Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo'>, times: ArrayLike<number>, data: ArrayLike<number>, n: number, step: number, view: { t0: number; t1: number },
  x: (t: number) => number, y: (value: number) => number): void {
  const gap = step * 2.5;
  let prev = -Infinity, afterNaN = false, lone: { t: number; px: number; py: number; nan: boolean } | null = null;
  const dash = (l: { t: number; px: number; py: number }): void => { const half = Math.max(1.5, Math.abs(x(l.t + step) - x(l.t)) / 2); ctx.moveTo(l.px - half, l.py); ctx.lineTo(l.px + half, l.py); };
  for (let i = 0; i < n; i++) {
    const t = times[i]!; if (t + step < view.t0 - step || t > view.t1 + step) continue;
    if (data[i] !== data[i]) { if (lone) dash(lone); lone = null; prev = -Infinity; afterNaN = true; continue; }
    const px = x(t), py = y(data[i]!);
    if (t - prev > gap) { if (lone?.nan) dash(lone); ctx.moveTo(px, py); lone = { t, px, py, nan: afterNaN }; } else { ctx.lineTo(px, py); lone = null; }
    afterNaN = false; prev = t;
  }
  if (lone?.nan) dash(lone);
}

/** A row of the Liquidity Tracker's table: a market (or the rest added up), its weighted bids and asks at the window read, and its share of the lines' total (null in the Per level mode). */
export interface LtRow { name: string; bid: number; ask: number; share: number | null }

/**
 * The markets of a series' parts in the table's order: the most liquidity on average over the windows each holds of the `n` read (a replay cuts
 * the rest) first, so the order barely moves as the series is read again every second or two (the newest window alone swapped markets of about
 * the same size), and a market recorded over part of the view is judged by its size there, not put below the rest for the windows it lacks; a
 * market with nothing in any of them is left out.
 */
export function ltRank(parts: LtParts, windows: number, owners: number, n: number): number[] {
  const mean = new Float64Array(owners).fill(-1);
  for (let m = 0; m < owners; m++) {
    let sum = 0, count = 0;
    for (let j = 0; j < n; j++) {
      const b = parts.bid[m * windows + j]!, a = parts.ask[m * windows + j]!;
      if (Number.isNaN(b) || Number.isNaN(a)) continue;
      sum += b + a; count++;
    }
    if (count) mean[m] = sum / count;
  }
  return Array.from({ length: owners }, (_, m) => m).filter(m => mean[m]! >= 0).sort((a, b) => mean[b]! - mean[a]! || a - b);
}

/** The Liquidity Tracker table's heads: no share in the Per level mode, which is the series' own (its parts carry the weights), as in `ltRowsAt`. */
export const ltHeads = (parts: LtParts): string[] => (parts.wBid ? ['', t('Bid'), t('Ask'), t('imb'), '×'] : ['', t('Bid'), t('Ask'), t('imb'), t('Share'), '×']);

/**
 * The table's rows at window `k`: the markets in `order` that have something in it, as many as `cap`, the rest added up in the last row (a
 * market with nothing there has no row and is not among the rest). The Per level mode is the series' own (its parts carry the weights): each
 * market's own average, the rest pooled over their weights, and no share, since the pooled weights do not add up to the lines'. Outside it
 * every row has a share, 0 where the lines read nothing (a size filter no bin passes), so every row has the table's columns.
 */
export function ltRowsAt(s: Pick<LtSeries, 'times' | 'bid' | 'ask' | 'parts'>, names: readonly string[], order: readonly number[], k: number, cap: number): LtRow[] {
  const parts = s.parts, windows = s.times.length;
  if (!parts || cap < 1) return [];
  const here = order.filter(m => ltPartAt(parts, windows, m, k) !== null);
  if (!here.length) return [];
  const average = parts.wBid !== undefined, total = s.bid[k]! + s.ask[k]!;
  const share = (b: number, a: number): number | null => (average ? null : total > 0 ? (b + a) / total : 0);
  const shown = here.length <= cap ? here : here.slice(0, cap - 1), rest = here.slice(shown.length);
  const rows: LtRow[] = shown.map(m => { const f = ltPartAt(parts, windows, m, k)!; return { name: names[m] ?? '', bid: f.bid, ask: f.ask, share: share(f.bid, f.ask) }; });
  if (rest.length) {
    let b = 0, a = 0, wb = 0, wa = 0;
    for (const m of rest) { const at = m * windows + k; b += parts.bid[at]!; a += parts.ask[at]!; wb += parts.wBid?.[at] ?? 0; wa += parts.wAsk?.[at] ?? 0; }
    const bid = average ? (wb > 0 ? b / wb : 0) : b, ask = average ? (wa > 0 ? a / wa : 0) : a;
    rows.push({ name: tn(rest.length, '{n} other', '{n} others'), bid, ask, share: share(b, a) });
  }
  return rows;
}

/** The Liquidity Tracker's table: a market a row, its bids and asks, its imbalance (bids less asks over both), where there is one its share, and how many times the larger side is the smaller (last: imb says the lean too, Share is said nowhere else). */
export function ltTableRows(rows: readonly LtRow[], p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>): TableCell[][] {
  return rows.map(r => {
    const both = r.bid + r.ask, imb = both > 0 ? Math.round((r.bid - r.ask) / both * 100) : 0;
    const cells: TableCell[] = [{ text: r.name }, { text: tableText(r.bid), color: tableInk(p.bid, p) }, { text: tableText(r.ask), color: tableInk(p.ask, p) },
      { text: imb === 0 ? '0%' : `${imb > 0 ? '+' : '−'}${Math.abs(imb)}%`, color: imb ? tableInk(imb > 0 ? p.bid : p.ask, p) : p.muted }];
    if (r.share !== null) cells.push({ text: `${Math.round(r.share * 100)}%`, color: p.muted });
    cells.push(ratioCell(r.bid, r.ask, p));
    return cells;
  });
}

/**
 * The names of books in a table: the venue's ("Binance", "Binance spot"), and where two would read the same (a server's spot and perpetual
 * markets of one exchange share its venue name), the spot one says so.
 */
export function bookNames(ids: readonly string[], markets: AppState['markets']): string[] {
  const names = ids.map(id => venueLabel(id)), count = new Map<string, number>();
  for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
  return names.map((name, i) => (count.get(name)! > 1 && kindOf(markets, ids[i]!) === 'spot' && !/spot/i.test(name) ? `${name} ${t('Spot')}` : name));
}

/** What a Bar stats row draws that a pointer move does not change (`BarStatsPane.#rowPaint`): its scale, its unusual candles, and per slot its cell's strength (0 to 1) and fill. */
interface RowPaint { scale: { lo: number; hi: number } | null; found: Anomalies | null; strength: Float64Array; fill: (string | null)[] }

/** Strip under the chart with the enabled per-candle statistics, aligned to the candle slots (footprint on); its settings key chooses, orders and configures them. */
/** What the Bar stats table worked out last (`BarStatsPane.#table`). */
type StatTable = { key: unknown[]; times: number[]; defs: StatDef[]; values: (number | null)[][]; input: StatInput; inputs: StatInput[]; cover: (Bar | null)[]; shown: (number | null)[][]; shownInput: StatInput; shownInputs: StatInput[]; view: { at: string; cells: (ViewCell | null)[] } | null; /** Bought and sold at market by candle, for a phone's row; worked out when it is first said. */ sides?: { buys: (number | null)[]; sells: (number | null)[] } };
/** The least height of a row a phone's finger reads. */
const PHONE_ROW = 20;
export class BarStatsPane extends TimePane {
  /** A table: the pointer's height is a row, not a value, so it takes no horizontal line. */
  protected override crossY = false;
  /** The strip is too short for a popup drawn on it, so the cell's popup is a page element. */
  #card = new HoverCard();
  /** The cards of the pinned candles, page elements of their own beside the hover card: one each, kept for the next pin. */
  #pinCards: HoverCard[] = [];
  #cell: StatCell | null = null;
  /** The popup of the View column's cell under the pointer, when it is there. */
  #viewLines: InfoLine[] | null = null;
  /**
   * The candles pinned by a click (their starts, oldest pin first), and the market, the markets counted and the timeframe they were pinned on: each
   * shown with every statistic until it is clicked again, Esc is pressed, or any of those changes. A click pins one candle alone; a Shift+click adds
   * a candle to the others (or takes it away), up to `MAX_PINS`, to read them side by side. (Not Ctrl: Ctrl+drag selects a Range, and a Ctrl+click
   * would clear one.)
   */
  #pins: number[] = [];
  #pinsOn = '';
  #pinContext(state: AppState): string { return `${state.marketId}|${state.timeframe}|${this.heat.footprintMarkets(state).join(',')}`; }
  /** The liquidations by candle, worked out from the days the shared loader holds (`LiquidationDays`, liq-days.ts) while neither changes. */
  #liqBuckets: { key: string; value: StatInput['liquidations'] } | null = null;
  #button = document.createElement('button');
  #panel: Panel | null = null;
  /**
   * The open interest's change in USD, worked out once per set of bars, parts and candles (the pane paints on every pointer move), and only with
   * the option in USD. In coins too: the cells' look and ranks read the dollars' table in either units (the figures written are the coin's own
   * change, bar-stats.ts).
   */
  #usd: { oi: unknown; parts: unknown; candles: unknown; price: number; tfMs: number; map: Map<number, number> } | null = null;
  #oiUsd(state: AppState, parts: readonly OiPart[], tfMs: number, candles: ReadonlyMap<number, CandleRow>): Map<number, number> | undefined {
    if (state.barStatOptions.oiUnits !== 'usd') return undefined;
    const held = this.#usd;
    if (held && held.oi === state.oi && held.parts === parts && held.candles === state.candles && held.price === state.oiPrice && held.tfMs === tfMs) return held.map;
    const map = oiUsdChangeByTime(state.oi, parts, tfMs, t => candles.get(t)?.[4], state.oiPrice);
    this.#usd = { oi: state.oi, parts, candles: state.candles, price: state.oiPrice, tfMs, map };
    return map;
  }
  /** `liqDays`: the liquidations by UTC day, one loader shared with the Flow history pane (liq-days.ts). */
  constructor(host: HTMLElement, store: Store, view: View, private heat: HeatPane, private hub: Hub, private readonly liqDays: LiquidationDays) {
    super(host, store, view, 'bars');
    liqDays.listen(() => this.invalidate());
    this.head.innerHTML = `<strong>${t('Bar stats')}</strong><span class="readout"></span>`;
    this.head.querySelector('strong')!.after(helpButton('stats'));
    // The settings key, drawn as the sliders every settings key in the page wears (the flow column's, a pane's, the top bar's split keys), at
    // the end of the header: a button reading "Stats" beside the name "Bar stats" read as part of the name (Karl, 2026-11-20).
    this.#button.type = 'button'; this.#button.className = 'icon-btn stats-gear'; this.#button.setAttribute('aria-label', `${t('Settings')}: ${t('Bar stats')}`);
    this.#button.innerHTML = settingsIcon(15);
    setTip(this.#button, t('Choose, order and configure the statistics shown for each candle'));
    this.#button.onclick = () => { this.#panel = togglePanel(this.#button, { title: t('Bar stats'), width: 440, align: 'right', onClose: () => { this.#panel = null; } }, (tools, body) => this.#build(tools, body)); };
    this.head.append(this.#button);
    this.#phone = this.#phoneHead();
    this.canvas.addEventListener('click', e => this.#click(e));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.#pins.length) { this.#pins = []; this.invalidate(); } });
  }
  /** Redraw after the configuration changed and keep an open panel in step. */
  refresh(): void { this.#panel?.render((tools, body) => this.#build(tools, body)); this.#phone.sync(); this.invalidate(); }

  /** Its row, plate and drawer on a phone (pane-head.ts), and the figures behind what the row says: every statistic shown, of the candle read. */
  readonly #phone: PaneHead;
  #reading: (() => Reading) | null = null;
  /** On a phone what is shown is a view of its own (`phoneStats`): the list somebody chose, the order flow's, or all of them; only the first is edited here. */
  #phoneHead(): PaneHead {
    const store = this.store, options = (): StatOptions => store.state.barStatOptions, set = (change: Partial<StatOptions>): void => store.set({ barStatOptions: { ...options(), ...change } });
    const d = byDefault(), markets = (): string => store.state.footprint.markets;
    return new PaneHead(this.root, this.head, {
      name: t('Bar stats'), tab: 'stats', help: 'stats',
      slot: { label: t('Show'), options: () => [{ value: 'mine', label: t('Mine') }, { value: 'flow', label: t('Flow') }, { value: 'all', label: t('All') }], value: () => store.state.phoneStats, set: v => store.set({ phoneStats: readPhoneStats(v) }) },
      rows: (): (Row | null)[] => [
        { kind: 'choice', label: t('Markets'), options: [{ value: 'all', label: t('All switched on') }, { value: 'chart', label: t('The chart market') }, { value: 'custom', label: t('Chosen markets') }], value: markets(), base: d.footprint.markets,
          set: v => { store.set({ footprint: { ...store.state.footprint, markets: v === 'chart' || v === 'custom' ? v : 'all' } }); if (v === 'custom') this.#button.click(); } },
        store.state.phoneStats === 'mine' ? { kind: 'key', label: t('Rows'), text: t('{n} of {total}', { n: enabledStats(store.state.barStats).length, total: BAR_STATS.length }), press: () => this.#button.click(), more: true } : null,
        { kind: 'choice', label: t('Cells'), options: [{ value: 'filled', label: t('Filled') }, { value: 'unusual', label: t('Unusual (σ)') }, { value: 'line', label: t('Line') }, { value: 'text', label: t('Text only') }], value: options().cells, base: d.barStatOptions.cells, set: v => set({ cells: v as StatOptions['cells'] }) },
        { kind: 'choice', label: t('CVD from'), options: [{ value: 'view', label: t('The left edge') }, { value: 'day', label: t("Each day's start") }], value: options().cvdFrom, base: d.barStatOptions.cvdFrom, set: v => set({ cvdFrom: v === 'day' ? 'day' : 'view' }) },
        { kind: 'lever', label: t('Group rows by kind'), on: options().grouped, base: d.barStatOptions.grouped, set: grouped => set({ grouped }) },
        { kind: 'lever', label: t('Sound'), on: panelSwitchOn(store, 'bars'), set: on => setPanelSwitch(store, 'bars', on) },
        { kind: 'key', label: t('Export CSV'), text: t('Save'), press: () => this.#export() },
      ],
      reading: () => this.#reading?.() ?? null,
      widest: () => takersWidest('1.29×'),
    });
  }
  /** A phone's pane holds a few rows and all of them are many: a finger's drag up or down moves them. How far they are moved, and how far they can be. */
  #scroll = 0; #under = 0;
  protected override dragged(dy: number): void {
    const to = Math.max(0, Math.min(this.#under, this.#scroll - dy));
    if (to !== this.#scroll) { this.#scroll = to; this.invalidate(); }
  }

  #build(tools: HTMLElement, body: HTMLElement): void {
    const state = this.store.state, options = state.barStatOptions;
    const chosen = enabledStats(state.barStats).map(def => def.id);
    const setStats = (ids: string[]) => this.store.set({ barStats: ids });
    const setOptions = (change: Partial<StatOptions>) => this.store.set({ barStatOptions: { ...this.store.state.barStatOptions, ...change } });

    for (const [label, ids] of [[t('Default'), PRESETS.default], [t('Order flow'), PRESETS.flow], [t('All'), PRESETS.all], [t('None'), PRESETS.none]] as const) tools.append(button(label, () => setStats([...ids])));
    const exportButton = button(t('Export CSV'), () => this.#export()); setTip(exportButton, t('Save the candles in view as a CSV file: one line per candle, a column per statistic shown.')); tools.append(exportButton);
    tools.append(el('span', { class: 'muted', textContent: t('{shown} of {total} shown', { shown: chosen.length, total: BAR_STATS.length }) }));

    body.append(heading(t('Sound')), panelSwitchRow(this.store, 'bars'));
    // The market orders by size, liquidations and open interest candle by candle as bars, in a pane of their own (the flow column's switch too).
    body.append(...flowHistoryRows(this.store));
    // Whose orders the table counts: the footprint's setting, so the two never need two loads and agree when both show.
    const fp = state.footprint, setMarkets = (markets: typeof fp.markets) => this.store.set({ footprint: { ...this.store.state.footprint, markets } });
    body.append(heading(t('Markets')),
      selectRow(t('Count'), t('Whose market orders the footprint and the bar statistics count.'), [['all', t('Aggregated: every market switched on')], ['chart', t('The chart market')], ['custom', t('Chosen markets')]], fp.markets, v => setMarkets(v === 'chart' || v === 'custom' ? v : 'all')),
      ...(fp.markets === 'custom' ? [marketPicker(this.store, this.hub.flow, 'footprint')] : []),
      note(t('The footprint counts the same markets: changing them here changes them there.')));
    body.append(heading(t('Shown, in order')));
    addFootprintPreset(this.store, tools, body); // RTB: Footprint preset in Bar stats settings
    if (!chosen.length) body.append(note(t('Nothing selected: tick statistics below to add them.')));
    else {
      body.append(note(t('The strip shows them top to bottom in this order. Drag a row by its dots to reorder it (or focus the dots and press the up and down arrow keys); × hides it.')));
      body.append(sortableList(chosen.map(id => { const def = statDef(id)!; return { id, label: def.label, title: statTitle(def) }; }), setStats, id => setStats(chosen.filter(x => x !== id))));
    }

    for (const group of Object.keys(GROUP_TITLES) as StatGroup[]) {
      body.append(heading(GROUP_TITLES[group]));
      for (const def of BAR_STATS.filter(d => d.group === group))
        body.append(checkRow(def.label, statTitle(def), chosen.includes(def.id), on => setStats(on ? [...chosen, def.id] : chosen.filter(id => id !== def.id))));
    }

    body.append(heading(t('Options')));
    body.append(
      selectRow(t('Cells'), t("Filled: shaded by size among the candles in view (log scale between the 2nd and 99th percentile). Unusual: shaded by how far each stands above its own recent candles, the Highlights' baseline, from 0 to 3σ. Line: each row drawn as a line. Text only: coloured by sign."),
        [['filled', t('Filled')], ['unusual', t('Unusual (σ)')], ['line', t('Line')], ['text', t('Text only')]], options.cells, v => setOptions({ cells: v as StatOptions['cells'] })),
      switchRow(t('Group rows by kind'), t('Gather the rows under a header per kind, in the order chosen within each; click a header to fold its rows away.'), options.grouped, grouped => setOptions({ grouped })),
      selectRow(t('CVD from'), t("Where cvd, cvd retail and cvd whales start: the chart's left edge, or each day's start in the chart's time zone (the day the left edge falls in is loaded whole)."),
        [['view', t('The left edge')], ['day', t("Each day's start")]], options.cvdFrom, v => setOptions({ cvdFrom: v === 'day' ? 'day' : 'view' })),
      selectRow(t('OI change in'), t("Open-interest change in base coin (the series' own unit) or as USD (change times the bar's close)"), [['base', t('Base coin')], ['usd', 'USD']], options.oiUnits, v => setOptions({ oiUnits: v as StatOptions['oiUnits'] })),
      numberRow(t('Imbalance ratio'), t('A level counts as imbalanced when its volume is at least this many times the opposite volume one row away'), { min: 1, step: 0.5, value: options.imbRatio }, v => setOptions({ imbRatio: v })),
      numberRow(t('Imbalance min USD'), t('Ignore imbalanced levels smaller than this'), { min: 0, step: scaledUsd(1000), value: scaledUsd(options.imbMinUsd) }, v => setOptions({ imbMinUsd: unscaledUsd(v) })),
      numberRow(t('Stacked rows'), t('Adjacent imbalanced rows on one side that count as a stack'), { min: 2, step: 1, value: options.stackedN }, v => setOptions({ stackedN: Math.round(v) })),
    );
    // Any size from the floor: under it the recording keeps one sum. Whales never start under retail; moving one past the other moves both.
    const floor = scaledUsd(SIZE_FLOOR_USD), presets = COMMON_SIZES.map(scaledUsd), below = t('From {min}: smaller orders are kept only as one sum.', { min: `$${sizeText(floor)}` });
    const now = () => this.store.state.barStatOptions;
    body.append(
      sizeRow(t('Retail'), t('Market orders under this size are retail (delta retail, cvd retail).'), { sign: '<', value: scaledUsd(options.retailUsd), presets, min: floor, max: scaledUsd(SIZE_MAX_USD), hint: below },
        v => { const r = unscaledUsd(v); setOptions({ retailUsd: r, whaleUsd: Math.max(now().whaleUsd, r) }); }),
      sizeRow(t('Whales'), t('Market orders of this size and over are whales (delta whales, cvd whales).'), { sign: '≥', value: scaledUsd(options.whaleUsd), presets, min: floor, max: scaledUsd(SIZE_MAX_USD), hint: below },
        v => { const w = unscaledUsd(v); setOptions({ whaleUsd: w, retailUsd: Math.min(now().retailUsd, w) }); }),
    );
  }

  /** The units the open panel was built in: its lines say the statistics in them (`statTitle`), so it is built again when they change. */
  #panelUnits = pageUnits();
  protected draw(): void {
    this.#cell = null; this.#viewLines = null;
    if (this.#panelUnits !== pageUnits()) { this.#panelUnits = pageUnits(); this.#panel?.render((tools, body) => this.#build(tools, body)); }
    const held = this.#held, pins = this.#strip();
    // The Range summary is worked out again only for a new table (a pointer move draws the pane from the same one).
    if (this.#held !== held) this.rangeChanged();
    const at = this.pointer, lines = this.#cell ? statCellLines(this.#cell) : this.#viewLines;
    if (lines && at) this.#card.show(lines, at.x, at.y); else this.#card.hide();
    this.#showPins(pins);
  }

  /** The cards of the pinned candles, left to right, each clear of the one before it (the candles may be a slot apart, and a card is a few hundred pixels wide). */
  #showPins(pins: readonly { lines: InfoLine[]; x: number; y: number }[]): void {
    while (this.#pinCards.length < pins.length) this.#pinCards.push(new HoverCard());
    let free = -Infinity;
    pins.forEach((pin, i) => { const card = this.#pinCards[i]!; card.show(pin.lines, Math.max(pin.x, free), pin.y); free = card.right + 6 - CARD_GAP; });
    for (let i = pins.length; i < this.#pinCards.length; i++) this.#pinCards[i]!.hide();
  }

  protected override undrawn(): void { this.#cell = null; this.#viewLines = null; this.#card.hide(); for (const card of this.#pinCards) card.hide(); }

  /** What the table worked out last, for the Range summary of a selection made in this pane (range/bars-lines.ts); null without a table. */
  get rangeHeld(): BarsPaneHeld | null { return this.#held; }
  #held: BarsPaneHeld | null = null;
  /**
   * What the table worked out last, kept while nothing it was worked out from changes (a pointer move only redraws), and what Export CSV writes:
   * `input` reads the bars without rows (`HeatPane.statSums`), `inputs` each statistic's own (the footprint's bars with rows for those that read
   * rows, `readsRows`), and `cover` each slot's bar for its share recorded (the one without rows, else the one with). `values` are in dollars
   * (what the cells' look, the paint and the ranks read); `shown` in the page's units (what they write: the same rows in dollars), worked out from
   * `shownInput` and `shownInputs`, the same inputs in coins (units.ts).
   */
  #table: StatTable | null = null;
  /** Where the View column is (plot coordinates), while it is drawn: the pointer there reads it, not a candle. */
  #viewSpan: [number, number] | null = null;
  /**
   * What each row draws that a pointer move does not change (`RowPaint`), kept for the table, the candles in view, the cells, the Highlights and
   * the palette it was worked out for. 2026-11-25: zoomed out over two days of 5m candles with every statistic shown, a pointer move cost about
   * 110 ms, most of it each row's Highlights baseline (`anomalies`, a pass over its length before every candle), its scale's sort and the colour
   * of every cell, all worked out again at every move.
   */
  #rowPaint: { key: string; table: object; palette: Palette; rows: Map<number, RowPaint> } | null = null;
  /** The table's body as last drawn (`#strip`): its picture, and what it was drawn for (the view and sizes, the rows' paint, the options, the View figures). */
  #bodyCanvas = document.createElement('canvas');
  #body: { key: string; paint: unknown; options: unknown; view: unknown } | null = null;
  /** The bands as last drawn, top to bottom (what a click on a header folds). */
  #layout: { band: TableBand; y: number; h: number; painted: boolean }[] = [];
  protected override ownsPoint(x: number): boolean { return !!this.#viewSpan && x >= this.#viewSpan[0] && x <= this.#viewSpan[1]; }

  /** A click on a kind's header folds or unfolds its rows; on a candle it pins it alone (on the pinned one, lets it go), and with Shift it adds it to the pinned ones. Not while the Range tool selects. */
  #click(e: MouseEvent): void {
    const state = this.store.state;
    if (this.rangeGesture || e.ctrlKey || e.metaKey || state.rangeTool) { this.rangeGesture = false; return; }
    const box = this.canvas.getBoundingClientRect(), x = e.clientX - box.left - leftGutter(state), y = e.clientY - box.top;
    const hit = this.#layout[barStatsBandIndex(this.#layout, y)]; // RTB: only painted rows/heads answer
    if (hit?.band.kind === 'head') {
      const group = hit.band.group, folded = state.barStatOptions.folded;
      this.store.set({ barStatOptions: { ...state.barStatOptions, folded: folded.includes(group) ? folded.filter(g => g !== group) : [...folded, group] } });
      return;
    }
    const table = this.#table, tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    if (!table || x < 0 || x > this.plotW) return;
    const at = this.view.tOf(x, this.plotW), start = table.times.find(s => at >= s && at < s + tfMs);
    if (start === undefined) return;
    const on = this.#pinContext(state);
    if (this.#pinsOn !== on) this.#pins = [];
    this.#pinsOn = on;
    this.#pins = pinsAfterClick(this.#pins, start, e.shiftKey);
    this.invalidate();
  }

  /**
   * The liquidations by candle over the table's candles, from the days answered (kept while neither they nor the candles change), and in coins
   * (only) their coins too (units.ts).
   */
  #liquidationsFor(ids: readonly string[], times: readonly number[], tfMs: number, coverFrom: number): StatInput['liquidations'] {
    const held = this.liqDays, coins = inCoins();
    if (ids.join(',') !== held.ids) return undefined;
    // By the minute too: the candle under way counts once the minute it starts in has been asked about.
    const key = `${held.version}|${held.ids}|${times[0]}|${times.length}|${times[times.length - 1]}|${tfMs}|${coverFrom}|${Math.floor(Date.now() / 60_000)}${coins ? '|coins' : ''}`;
    if (this.#liqBuckets?.key === key) return this.#liqBuckets.value;
    const value = liquidationBuckets(held.days, ids, times, tfMs, coverFrom, Date.now(), coins);
    this.#liqBuckets = { key, value };
    return value;
  }

  /** A message in place of the table, on up to three lines of the plot's width (two in a pane of the least height), about its middle: a phone's is narrower than most languages' sentences. */
  #say(text: string): void {
    if (this.root.dataset.rtbMore !== undefined) delete this.root.dataset.rtbMore; // RTB: no table, no more-rows sign
    const { ctx } = this, measure = (line: string): number => ctx.measureText(line).width, lines = wrapText(measure, text, Math.max(40, this.plotW - 24), this.h >= 56 ? 3 : 2);
    ctx.save(); ctx.fillStyle = this.palette.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, 12, this.h / 2 + (i - (lines.length - 1) / 2) * 14)); ctx.restore();
    this.#reading = null; this.#phone.nothing();
  }

  #strip(): { lines: InfoLine[]; x: number; y: number }[] {
    const { ctx, palette: p, view: v } = this, pw = this.plotW, ph = this.h, state = this.store.state;
    const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000, chosen = statsShown(state), defs = enabledStats(chosen), options = state.barStatOptions;
    const readout = this.head.querySelector('.readout'), daily = options.cvdFrom === 'day';
    // The bars without rows (dollars, order statistics, minutes, size lines: quick over any window), and the footprint's bars with rows, loaded
    // and read only for a statistic that reads rows or their markets, or the dollars from a source whose bars without rows carry none.
    // In coins with CVD from each day's start, from a source whose bars without rows carry no coins (`FootprintData.coins`), the running sums
    // read rows too (`readsRows`): their bars reach back past the chart's candles, which price such a bar.
    const sums = this.heat.statSums, coinRun = coinRunOf(inCoins(), options, sums.coins);
    const rowData = this.heat.footprintData, fromRows = defs.map(def => readsRows(def, sums.totals, coinRun)), anyRows = fromRows.some(Boolean);
    // Aggregated, the rows count every market the footprint adds together; open interest stays the OI pane's one market (as its row's tip says),
    // and the liquidations count the perpetuals whatever the Spot / Perp filter (`liquidationMarkets`, below).
    const markets = this.heat.footprintMarkets(state), stats = daily
      ? tn(defs.length, "{n} stat · cvd from each day's start", "{n} stats · cvd from each day's start")
      : tn(defs.length, '{n} stat · cvd sums the bars loaded for the view', '{n} stats · cvd sums the bars loaded for the view');
    // The size of the rows the footprint rows of the table (poc, imbalances) are read on: the footprint's at this zoom, whether it shows or not.
    const rowSize = anyRows && rowData.step > 0 ? ` · ${t('rows of {step}', { step: `$${fmtPrice(rowData.step, rowData.step)}` })}` : '';
    setText(readout, (markets.length > 1 ? `${t('{n} markets', { n: markets.length })} · ${stats}` : stats) + rowSize);
    this.#viewSpan = null; this.#layout = [];
    if (this.root.dataset.rtbMore !== undefined) delete this.root.dataset.rtbMore; // RTB: the more-rows sign goes when no table is drawn
    if (!defs.length) { this.#say(t('No statistics selected: use the settings key to add some.')); this.#table = null; this.#held = null; return []; }
    // Replay: only the candles that ended by its moment (a candle under way would carry its future executions).
    // The candles of the view and one each side (what the footprint asks for), not every bar it still holds: the running sums (cvd) start at the
    // view, whatever was looked at before; from each day's start, at the start of the day the left edge falls in (loaded whole for it).
    const zone = resolveZone('page', state.timeZone), from = daily ? Math.min(v.t0, dayStartOf(v.t0, zone)) : v.t0;
    const now = pageNow(), until = replaying() ? now : Infinity, near = (start: number): boolean => start + tfMs <= until && start + 2 * tfMs > from && start < v.t1 + tfMs;
    // One slot per candle: the chart's candles, and a bar the footprint holds where a candle is missing. A candle without executions (before the
    // recording, a gap) is a slot without a bar: the rows read from the candles and open interest still show there.
    const starts = new Set<number>();
    for (const c of state.candles) if (near(c[0])) starts.add(c[0]);
    for (const b of sums.bars.values()) if (near(b.t)) starts.add(b.t);
    if (anyRows) for (const b of rowData.bars.values()) if (near(b.t)) starts.add(b.t);
    const times = [...starts].sort((a, b) => a - b);
    if (!times.length) { this.#say(t('Bar stats appear once executions are recorded for the visible candles.')); this.#table = null; this.#held = null; return []; }
    const parts = oiPartsUntil(state.oiParts, tfMs, replaying() ? Math.floor(now / tfMs) * tfMs : Infinity);
    // The exchange's own candles (Binance's): the candle delta and the fills read them.
    const taker = defs.some(def => def.id === 'takerDelta' || def.id === 'fills' || def.id === 'avgFill') ? this.heat.takerRows(state, tfMs, times[0]!) : null;
    // Liquidations of the perpetuals counted, whatever the Spot / Perp filter (`liquidationMarkets`, the Flow history's list too: the two share
    // the loader), a UTC day per answer, over the days of the table's candles (none after now). A candle before the record reaches is not known:
    // the source keeps a week (a page's own engine a day), and only since the recording started. The edge is taken to the next whole minute (a
    // candle half expired is not known either), which also keeps it from changing on every frame.
    const liqTo = Math.min(times[times.length - 1]! + tfMs, Date.now()), liqCover = liquidationCover(this.hub.source.kind, this.hub.recordedSince, Date.now(), this.hub.older?.first);
    // A list without a perpetual (the chart market or chosen markets all spot, or every perpetual venue switched off) has none to count: its
    // cells stay empty rather than read 0.
    const liqMarkets = this.heat.liquidationMarkets(state), liqPerps = liqMarkets.some(id => kindOf(state.markets, id) !== 'spot');
    let liquidations: StatInput['liquidations'];
    if (this.hub.source.liquidations && defs.some(def => def.id === 'liq' || def.id === 'liqNet') && liqPerps) {
      this.liqDays.ensure('bars', liqMarkets.join(','), Math.max(times[0]!, liqCover), liqTo);
      liquidations = this.#liquidationsFor(liqMarkets, times, tfMs, liqCover);
    }
    const restart = daily ? resetKeys(times, 'day', zone) : undefined;
    // Worked out again only when what it is worked out from changes: a pointer move redraws from what is held. The clock counts by the minute
    // (the coverage of the candle under way).
    // Whether a perpetual's executions are counted (a market of unknown kind may be one): oi × delta reads them against open interest.
    const perps = markets.some(id => kindOf(state.markets, id) !== 'spot');
    // In coins (units.ts) the figures are worked out in the coin too, each part at its own price (bar-stats.ts): the units are part of what the
    // table is.
    const coins = inCoins();
    const key = [sums.version, sums.totals, sums.coins, sums.cuts, anyRows ? rowData.version : -1, anyRows ? rowData.step : 0, state.candles, state.oi, parts, state.oiPrice, chosen, options, taker, liquidations, zone, times[0], times[times.length - 1], times.length, tfMs, Math.floor(now / 60_000), perps, coins];
    let table = this.#table;
    if (!table || table.key.length !== key.length || table.key.some((k, i) => k !== key[i])) {
      const candles = new Map(state.candles.map(c => [c[0], c] as const));
      const input: StatInput = { bars: times.map(start => sums.bars.get(start) ?? null), times, tfMs, now, ...(taker ? { taker } : {}), ...(liquidations ? { liquidations } : {}), ...(restart ? { restart } : {}),
        step: anyRows ? rowData.step : 0, options, cuts: sums.cuts, candles, oi: new Map(state.oi.map(b => [b[0], b] as const)), oiChange: oiChangeByTime(state.oi, parts, tfMs), oiUsd: this.#oiUsd(state, parts, tfMs, candles), perps };
      // (The rows' size is said only where a statistic reads rows: the Range summary names it from `step`.)
      const rowInput: StatInput | null = anyRows ? { ...input, bars: times.map(start => rowData.bars.get(start) ?? null), cuts: rowData.cuts, step: rowData.step } : null;
      // The look (the dollars: shading, ranks, Unusual) reads what dollars mode reads; only the coins written follow `coinRun` (a running sum
      // read from rows to be priced), so the rows still loading change no cell's look (review round 4).
      const lookRows = defs.map(def => readsRows(def, sums.totals));
      const inputs = defs.map((_, i) => lookRows[i] && rowInput ? rowInput : input);
      // The cells' shading, Unusual, lines, paint and ranks read the dollars in either units, so toggling them changes no cell's look (a percentile
      // cut or a flag would flip where every value moved by its own price): the figures written (cells, cards, pins, the View column, Export CSV
      // and the Range summary) are the coin's, worked out from the same inputs in coins.
      const values = defs.map((def, i) => def.compute(inputs[i]!));
      const shownInput: StatInput = coins ? { ...input, coins } : input, shownRow: StatInput | null = coins && rowInput ? { ...rowInput, coins } : rowInput;
      const shownInputs = coins ? defs.map((_, i) => fromRows[i] && shownRow ? shownRow : shownInput) : inputs;
      table = this.#table = { key, times, defs, values, input, inputs, cover: input.bars.map((bar, i) => bar ?? rowInput?.bars[i] ?? null),
        shown: coins ? defs.map((def, i) => def.compute(shownInputs[i]!)) : values, shownInput, shownInputs, view: null };
    }
    // The Range summary's snapshot: the same object while the table and what it is worked out for stay (range/bars-lines.ts). Only once the
    // footprint holds the bars of these markets and this timeframe: the map switches it in its own frame, and this pane can draw first after
    // a click, with the new choice but the old bars (published under the new key, they would be summed up, and kept, as the new markets').
    const heldKey = barStatsHeldKey(state, markets), ours = sums.holds(markets, state.timeframe) && (!anyRows || rowData.holds(markets, state.timeframe));
    // The summary writes figures: the table's in the page's units, with the inputs they were worked out from.
    if (ours && (this.#held?.input !== table.shownInput || this.#held.key !== heldKey)) {
      const chart = state.seriesInstrument || state.marketId;
      this.#held = { key: heldKey, tfMs, tf: state.timeframe, input: table.shownInput, inputs: table.shownInputs, times: table.times, defs: table.defs, values: table.shown,
        markets: markets.length, oiMarkets: Math.max(1, state.oiParts.length), coin: coinOf(state),
        candleMarket: chart ? `${venueLabel(chart)} ${chart.split(':').slice(1).join(':')}` : '', quote: state.markets.find(m => (m.instrumentId ?? m.id) === chart)?.quote ?? '',
        replayAt: replaying() ? Math.floor(now / tfMs) * tfMs : null, answered: sums.answered };
    }
    const { inputs, values: rowsValues, shown: shownValues, shownInputs } = table, all = table.cover;
    // A row taken at the nearest box edge for some bar (the source had no sums for the size set), or from a cut answer, says so: ≈ before its name.
    const labelOf = new Map(defs.map((def, i) => [def.id, def.approx?.(inputs[i]!) ? `≈${def.label}` : def.label]));
    // The bands: rows as chosen, or under a header per kind; the rows share what the headers leave.
    const bands = tableBands(defs, options), rowCount = bands.filter(b => b.kind === 'row').length, top = 3;
    const rowH = Math.max(isPhone() ? PHONE_ROW : 15, (ph - 6 - (bands.length - rowCount) * HEAD_H) / Math.max(1, rowCount));
    this.#under = isPhone() ? Math.max(0, Math.ceil(6 + (bands.length - rowCount) * HEAD_H + rowCount * rowH - ph)) : 0; this.#scroll = Math.min(this.#scroll, this.#under);
    // RTB: whole-row scroll snapping and whole-band painting apply in Footprint mode only; outside it the raw offset, clipped partial rows
    // and the former hit tests are kept exactly as before (743042cc).
    const modeOn = footprintModeHeat() !== null;
    const scrollBands = bands.map(band => ({ h: band.kind === 'head' ? HEAD_H : rowH, row: band.kind === 'row' }));
    // A body lower than one row draws clipped as outside the mode (never an empty table); the whole-row snap does not apply there.
    const rowBandH = scrollBands.reduce((m, b) => b.row ? Math.max(m, b.h) : m, 0);
    const wholeScroll = modeOn && !(rowBandH > 0 && ph < rowBandH);
    const scroll = isPhone() && wholeScroll ? snapBarStatsScroll(this.#scroll, scrollBands, this.#under) : this.#scroll;
    {
      if (modeOn) {
        const more = barStatsScrollMore(scroll, scrollBands, this.#under) ? 'yes' : 'no'; // RTB: says when rows/headings are hidden below; off at the last stop
        if (this.root.dataset.rtbMore !== more) this.root.dataset.rtbMore = more;
        // RTB: the chevron stands inside the plot's right end (past the centred cell values), so it covers no figure.
        const rightPos = `${Math.max(4, Math.round(this.w - pw) + 4)}px`;
        try { if (this.root.style?.getPropertyValue?.('--rtb-more-right') !== rightPos) this.root.style?.setProperty?.('--rtb-more-right', rightPos); } catch { /* no style (tests) */ }
      } else {
        if (this.root.dataset.rtbMore !== undefined) delete this.root.dataset.rtbMore;
        try { if (this.root.style?.getPropertyValue?.('--rtb-more-right')) this.root.style?.removeProperty?.('--rtb-more-right'); } catch { /* no style (tests) */ }
      }
    }
    const placed = barStatsBandLayout(scrollBands, top, scroll, ph, modeOn);
    const layout = this.#layout = bands.map((band, i) => ({ band, y: placed[i]!.y, h: placed[i]!.h, painted: placed[i]!.painted }));
    const gridBottom = top - scroll + scrollBands.reduce((a, b) => a + b.h, 0), slot = pw * tfMs / (v.t1 - v.t0), cells = options.cells, filled = cells === 'filled' || cells === 'unusual';
    const visible = times.map((_, i) => i).filter(i => times[i]! + tfMs > v.t0 && times[i]! < v.t1);
    if (!visible.length) { this.#say(t('No executions recorded for the candles in view.')); return []; }
    // A candle the recording holds only in part: the rows read from executions are drawn faint there (rec % says how much).
    const partial = all.map((bar, i) => { const share = bar ? coverageOf(bar, times[i]!, tfMs, now) : null; return share !== null && share < 0.95; });
    // Under the pointer: the candle (any pane's pointer says which, the time axis being shared) and, from this pane's own pointer, the band; or,
    // right of the plot, the band's View figure.
    const vx = pw + 3, vw = Math.min(this.w - pw - 6, 120);
    this.#viewSpan = vw >= 24 ? [vx, vx + vw] : null;
    const box = this.pointer ? this.canvas.getBoundingClientRect() : null, local = box ? this.pointer!.x - box.left - leftGutter(state) : -1, overView = this.ownsPoint(local);
    const bandAt = (y: number): number => barStatsBandIndex(layout, y); // RTB: only painted bands answer the pointer
    const hv = state.hover, viewBand = overView && box ? bandAt(this.pointer!.y - box.top) : -1;
    const under = hv && !overView ? times.findIndex(start => hv.t >= start && hv.t < start + tfMs) : -1;
    // Past the newest candle this pane's own pointer reads the newest (readAt); another pane's pointer there marks nothing here.
    const hoverIdx = overView ? -1 : hv && this.pointer ? readAt(under, hv.t, times.length - 1, times[times.length - 1]!) : under;
    if (hoverIdx >= 0 && hoverIdx !== under) this.cursorT = times[hoverIdx]! + tfMs / 2;
    const hoverBand = hv && hv.source === 'bars' ? bandAt(hv.y) : -1;
    let hoverCell: StatCell | null = null, viewHover: InfoLine[] | null = null;
    const toneColor = (tone: StatTone | null): string => tone === 'buy' ? p.candleUp : tone === 'sell' ? p.candleDown : p.muted;
    const toneOf = (def: StatDef, value: number): StatTone => def.scale === 'category' ? def.tone?.(value) ?? 'text' : def.scale === 'diverging' ? (value - (def.center ?? 0) >= 0 ? 'buy' : 'sell') : 'text';
    const shown = (def: StatDef, value: number | null | undefined): string => value === null || value === undefined ? '–' : def.format(value) || (def.id === 'cover' ? '100%' : '—');
    // Each row's scale, unusual candles and cell colours, worked out once for this table, these candles in view, these cells and Highlights and
    // this palette (a pointer move draws from them).
    const paintKey = `${visible[0]}|${visible[visible.length - 1]}|${visible.length}|${cells}|${state.highlight.on}|${state.highlight.mult}|${state.highlight.length}`;
    if (!this.#rowPaint || this.#rowPaint.table !== table || this.#rowPaint.key !== paintKey || this.#rowPaint.palette !== p) this.#rowPaint = { key: paintKey, table, palette: p, rows: new Map() };
    const rowPaints = this.#rowPaint.rows;
    const paintOf = (def: StatDef, rowIndex: number, values: readonly (number | null)[], ranked: boolean, texts: readonly (number | null)[] = values): RowPaint => {
      const held = rowPaints.get(rowIndex);
      if (held) return held;
      const scale = ranked ? rowScale(def, visible.map(i => values[i])) : null;
      // Each row's own baseline (the Highlights' window and multiple): its unusual candles are outlined while Highlights is on, and Unusual shades by it.
      const found = ranked && (state.highlight.on || cells === 'unusual') ? anomalies(Float64Array.from(values, value => value === null || value === undefined ? NaN : deviation(def, value)), state.highlight) : null;
      const strengths = new Float64Array(values.length).fill(NaN), fill = new Array<string | null>(values.length).fill(null);
      if (def.scale !== 'category') for (const i of visible) {
        const value = values[i];
        if (value === null || value === undefined) continue;
        // Unusual: how far above its own recent candles, from 0 to 3σ (none while the baseline warms up); else its size among the candles in view.
        // A value flagged against a flat baseline (no spread, so no σ) is as unusual as a value can be.
        const sigma = found?.sigma[i];
        const k = cells === 'unusual' ? (found?.flag[i] && !(sigma! > 0) ? 1 : sigma !== undefined && Number.isFinite(sigma) ? Math.min(1, Math.max(0, sigma) / 3) : 0) : strength(def, value, scale);
        // The strength is the dollars'; the hue the figure written's (in coins the coin's, whose sign a near-even candle can flip).
        const tone = ((texts[i] ?? value) - (def.center ?? 0)) >= 0 ? p.candleUp : p.candleDown;
        // A filled cell takes its colours from the theme (the page's own colour toward its accent, or toward the side's colour) and its figures
        // from textOn: a fixed light ramp made a row of pale bars on every dark theme.
        strengths[i] = k;
        fill[i] = def.scale === 'sequential' ? mixHex(p.panel, p.ui, 0.12 + 0.76 * k) : def.scale === 'diverging' ? mixHex(mixHex(p.panel, tone, 0.18), tone, k) : p.panel;
      }
      const made: RowPaint = { scale, found, strength: strengths, fill };
      rowPaints.set(rowIndex, made);
      return made;
    };
    // A mark's tint by the side it stands for (three at most, worked out once a draw).
    const markFill = { buy: mixHex(p.panel, p.candleUp, 0.32), sell: mixHex(p.panel, p.candleDown, 0.32), text: mixHex(p.panel, p.muted, 0.32) };
    // The table's body (every cell and the View column's figures) is drawn into a picture of its own while nothing it shows changes, and laid on
    // the canvas: a pointer move draws only what follows the pointer (a header lit, the tints and boxes, the pinned columns, the row names over
    // them). 2026-11-25: with every statistic shown over two days of 5m candles, each pointer move drew all 22,000 cells again (about 110 ms).
    const viewAt = `${visible[0]}|${visible[visible.length - 1]}|${visible.length}`;
    // The View column's figures, worked out again only for other candles in view or other figures.
    if (this.#viewSpan && table.view?.at !== viewAt) table.view = { at: viewAt, cells: defs.map((def, r) => def.view?.(shownInputs[r]!, visible, shownValues[r]!) ?? null) };
    // The units too: the figures written change with them, the paint (the dollars') does not.
    const bodyKey = `${v.t0}|${v.t1}|${pw}|${this.w}|${ph}|${this.dpr}|${this.#viewSpan ? `${vx}:${vw}` : '-'}|${layout.map(l => `${l.y}:${l.h}:${l.painted ? 1 : 0}`).join(',')}${coins ? '|coins' : ''}`;
    if (!this.#body || this.#body.key !== bodyKey || this.#body.paint !== this.#rowPaint || this.#body.options !== options || this.#body.view !== table.view) {
      const canvas = this.#bodyCanvas, cw = Math.max(1, Math.round(this.w * this.dpr)), chh = Math.max(1, Math.round(this.h * this.dpr));
      if (canvas.width !== cw || canvas.height !== chh) { canvas.width = cw; canvas.height = chh; }
      const b = canvas.getContext('2d')!;
      b.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); b.clearRect(0, 0, this.w, this.h);
      b.globalAlpha = 1; b.lineWidth = 1; b.textBaseline = 'middle'; b.textAlign = 'center'; b.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      // RTB: each row's name plate width, measured once for the frame, so a figure it would cover is left out whole (S4).
      const nameLabelW = new Map<number, number>();
      b.save(); b.font = '10px ui-sans-serif, system-ui, sans-serif';
      for (const { band } of layout) if (band.kind === 'row') nameLabelW.set(band.index, b.measureText(labelOf.get(band.def.id)!).width);
      b.restore();
      layout.forEach(({ band, y, h, painted }) => {
        if (!painted) return; // RTB: in the mode only whole rows/heads are drawn, never one cut at an edge
        if (band.kind === 'head') { this.#head(b, band, y, h, false); return; }
        // `values` (dollars) shade, rank and judge; `texts` (the page's units) are written, and their sign gives a figure its side's colour.
        const { def, index: rowIndex } = band, values = rowsValues[rowIndex]!, texts = shownValues[rowIndex]!, ranked = def.scale !== 'plain' && def.scale !== 'category';
        const paint = paintOf(def, rowIndex, values, ranked, texts), unusual = state.highlight.on ? paint.found?.flag ?? null : null;
        if (!filled) { b.globalAlpha = 0.5; b.strokeStyle = p.line; b.beginPath(); b.moveTo(0, Math.round(y + h - 1) + 0.5); b.lineTo(pw, Math.round(y + h - 1) + 0.5); b.stroke(); b.globalAlpha = 1; }
        if (cells === 'line' && def.scale !== 'category') { this.#line(b, def, values, visible, times, y, h, slot, partial, unusual); return; }
        for (const i of visible) {
          const x = v.xOf(times[i]!, pw), w = Math.max(1, slot - 1), value = values[i], fade = def.source === 'executions' && partial[i] ? 0.45 : 1;
          if (value === null || value === undefined) {
            if (filled) { b.globalAlpha = 0.5; b.fillStyle = p.line; b.fillRect(x, y, w, h - 1); b.globalAlpha = 1; }
            if (slot >= 48 && barFigureClear(nameLabelW.get(rowIndex) ?? 0, barFigureLeft(x, w, b.measureText('–').width))) { b.fillStyle = p.muted; b.fillText('–', x + w / 2, y + (h - 1) / 2); } // RTB: not under the name
            continue;
          }
          if (def.scale === 'category') {
            // A mark per candle: tinted by the side it stands for, empty where there is nothing to mark.
            const mark = def.format(value), tone = mark ? def.tone?.(value) ?? null : null, fill = tone ? markFill[tone] : p.panel;
            b.globalAlpha = fade;
            if (filled || cells === 'line') { b.fillStyle = fill; b.fillRect(x, y, w, h - 1); }
            const markW = mark ? b.measureText(mark).width : 0; // RTB: a mark under its row's name is left out
            if (mark && markW <= w - 2 && barFigureClear(nameLabelW.get(rowIndex) ?? 0, barFigureLeft(x, w, markW))) { b.fillStyle = (filled || cells === 'line') && tone ? textOn(fill, 1, p) : toneColor(tone); b.fillText(mark, x + w / 2, y + (h - 1) / 2); } // RTB: not under the name
            b.globalAlpha = 1;
            continue;
          }
          // The cell's strength and fill as worked out for the row (`paintOf`).
          const figure = texts[i] ?? null, signed = figure ?? value;
          const t = paint.strength[i]!, tone = (signed - (def.center ?? 0)) >= 0 ? p.candleUp : p.candleDown, fill = paint.fill[i] ?? p.panel;
          if (filled) {
            b.globalAlpha = fade; b.fillStyle = fill;
            b.fillRect(x, y, w, h - 1);
            if (def.scale === 'plain') { b.strokeStyle = p.line; b.strokeRect(x + 0.5, y + 0.5, w - 1, h - 2); }
            b.globalAlpha = 1;
          }
          if (unusual?.[i]) { b.save(); b.lineWidth = 1.6; b.strokeStyle = p.text; b.globalAlpha = 0.95 * fade; b.strokeRect(x + 0.8, y + 0.8, Math.max(1, w - 1.6), h - 2.6); b.restore(); }
          if (slot >= 48) {
            const figureText = figure === null ? '–' : def.format(figure), figureW = b.measureText(figureText).width; // RTB: no half-covered figure under the name (S4)
            if (barFigureClear(nameLabelW.get(rowIndex) ?? 0, barFigureLeft(x, w, figureW))) {
              b.fillStyle = filled ? (def.scale === 'plain' ? p.text : textOn(fill, 1, p)) : def.scale === 'diverging' ? tone : p.text;
              b.globalAlpha = (filled ? 1 : 0.6 + 0.4 * t) * fade;
              b.fillText(figureText, x + w / 2, y + (h - 1) / 2); b.globalAlpha = 1;
            }
          }
        }
      });
      // The View column, right of the plot under the price axis and the columns: each row over the candles in view (its tip says how).
      if (this.#viewSpan && table.view) {
        const viewCells = table.view.cells;
        b.save();
        b.globalAlpha = 0.6; b.strokeStyle = p.line; b.beginPath(); b.moveTo(Math.round(pw) + 0.5, top); b.lineTo(Math.round(pw) + 0.5, gridBottom); b.stroke(); b.globalAlpha = 1;
        for (const { band, y, h, painted } of layout) {
          if (band.kind !== 'row' || !painted) continue; // RTB: View figures only on painted rows
          const cell = viewCells[band.index] ?? null;
          const fill = cell && cell.tone !== 'text' ? mixHex(p.panel, toneColor(cell.tone), 0.22) : mixHex(p.panel, p.ui, 0.08);
          b.fillStyle = fill; b.fillRect(vx, y, vw, h - 1);
          if (cell) {
            let size = 11; b.font = `${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            while (size > 8 && b.measureText(cell.value).width > vw - 4) { size--; b.font = `${size}px ui-monospace, SFMono-Regular, Menlo, monospace`; }
            if (b.measureText(cell.value).width <= vw - 2) { b.fillStyle = textOn(fill, 1, p); b.fillText(cell.value, vx + vw / 2, y + (h - 1) / 2); }
          }
        }
        b.restore();
      }
      this.#body = { key: bodyKey, paint: this.#rowPaint, options, view: table.view };
    }
    // Laid at its own pixels: at a fractional pixel ratio (125 %, 150 %) the picture's whole pixels are not the pane's w x dpr.
    ctx.drawImage(this.#bodyCanvas, 0, 0, this.#bodyCanvas.width / this.dpr, this.#bodyCanvas.height / this.dpr);
    // A kind's header under the pointer is lit (a click folds or unfolds it), the View column's edge kept across it.
    for (const index of new Set([hoverBand, viewBand])) {
      const lit = index >= 0 ? layout[index] : undefined;
      if (lit?.band.kind !== 'head') continue;
      this.#head(ctx, lit.band, lit.y, lit.h, true);
      if (this.#viewSpan) { ctx.save(); ctx.globalAlpha = 0.6; ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(Math.round(pw) + 0.5, lit.y); ctx.lineTo(Math.round(pw) + 0.5, lit.y + lit.h); ctx.stroke(); ctx.restore(); }
    }
    const hovered = hoverBand >= 0 ? layout[hoverBand] : undefined;
    // The cell under the pointer: what its popup says.
    if (hoverIdx >= 0 && hovered?.band.kind === 'row') {
      const { def, index: rowIndex } = hovered.band, values = rowsValues[rowIndex]!, texts = shownValues[rowIndex]!, ranked = def.scale !== 'plain' && def.scale !== 'category';
      const found = paintOf(def, rowIndex, values, ranked, texts).found, unusual = state.highlight.on ? found?.flag ?? null : null, mine = values[hoverIdx];
      if (mine !== null && mine !== undefined) {
        const previous = hoverIdx > 0 && times[hoverIdx - 1] === times[hoverIdx]! - tfMs ? texts[hoverIdx - 1] : null;
        const seenValues = visible.map(i => values[i]).filter((x): x is number => x !== null && x !== undefined), rank = (x: number) => def.scale === 'diverging' ? deviation(def, x) : x;
        const share = all[hoverIdx] ? coverageOf(all[hoverIdx]!, times[hoverIdx]!, tfMs, now) : null;
        const sigma = found?.sigma[hoverIdx], written = texts[hoverIdx], title = statTitle(def);
        hoverCell = {
          label: labelOf.get(def.id)!, title: def.approx?.(inputs[rowIndex]!) ? `${title} ${def.approxNote?.() ?? t('≈ About: for some of these minutes only the size boxes are known (an older server, or minutes it has not filled in yet), so this line is drawn at the nearest box edge.')}` : title,
          value: shown(def, written), tone: written === null || written === undefined ? 'text' : toneOf(def, written), time: clock(times[hoverIdx]!, true),
          previous: previous === null || previous === undefined ? null : shown(def, previous), rank: ranked ? 1 + seenValues.filter(x => rank(x) > rank(mine)).length : null, of: seenValues.length,
          sigma: (unusual?.[hoverIdx] || cells === 'unusual') && sigma !== undefined && Number.isFinite(sigma) && sigma > 0 ? sigma : null,
          partial: def.source === 'executions' && share !== null && share < 0.95 ? Math.round(share * 100) : null,
        };
      }
    }
    // The tints and boxes over the candles stay inside the plot: a candle cut by its right edge would mark the View column beside it (review
    // 2026-11-26: drawn before the View column until the body became a picture of its own, which covered them).
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, this.h); ctx.clip();
    // The cell under the pointer: its column and row tinted, the cell itself boxed, and a popup beside the pointer.
    if (hoverIdx >= 0) {
      const x = v.xOf(times[hoverIdx]!, pw), w = Math.max(1, slot - 1);
      ctx.save(); ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.12 : 0.08; ctx.fillRect(x, top, w, gridBottom - top);
      if (hovered?.band.kind === 'row') {
        ctx.fillRect(0, hovered.y, pw, hovered.h - 1);
        ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + 0.5, Math.round(hovered.y) + 0.5, Math.max(1, Math.round(w) - 1), Math.round(hovered.h) - 2);
      } else { ctx.globalAlpha = 0.5; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + 0.5, top + 0.5, Math.max(1, Math.round(w) - 1), gridBottom - top - 1); }
      ctx.restore();
      this.#cell = hoverCell;
    }
    // The pinned candles: each column boxed, and a card of every statistic beside it (gone with it out of view, back with it), left to right.
    if (this.#pinsOn !== this.#pinContext(state)) this.#pins = [];
    const pins: { lines: InfoLine[]; x: number; y: number }[] = [];
    for (const start of this.#pins) {
      const pinIdx = times.indexOf(start);
      if (pinIdx < 0 || !visible.includes(pinIdx)) continue;
      const x = v.xOf(times[pinIdx]!, pw), w = Math.max(1, slot - 1);
      ctx.save(); ctx.strokeStyle = p.text; ctx.lineWidth = 2; ctx.strokeRect(Math.round(x) + 1, top + 1, Math.max(1, Math.round(w) - 2), gridBottom - top - 2); ctx.restore();
      // On a phone the row over the table says this candle, and a press on it every figure: a card would lie over that row.
      if (isPhone()) continue;
      const page = this.canvas.getBoundingClientRect();
      pins.push({ lines: pinnedLines(clock(times[pinIdx]!, true), defs.map((def, r) => { const value = shownValues[r]![pinIdx]; return { label: labelOf.get(def.id)!, value: shown(def, value), tone: value === null || value === undefined ? 'text' : toneOf(def, value) }; })),
        x: page.left + leftGutter(state) + x + w, y: page.top });
    }
    ctx.restore();
    pins.sort((a, b) => a.x - b.x);
    // The View column's figure under the pointer: boxed, and its popup.
    if (this.#viewSpan && table.view) {
      const lit = viewBand >= 0 ? layout[viewBand] : undefined;
      if (lit?.band.kind === 'row') {
        ctx.save(); ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(Math.round(vx) + 0.5, Math.round(lit.y) + 0.5, Math.round(vw) - 1, Math.round(lit.h) - 2); ctx.restore();
        viewHover = viewCellLines(labelOf.get(lit.band.def.id)!, table.view.cells[lit.band.index] ?? null, statTitle(lit.band.def), visible.length);
      }
    }
    if (viewHover) this.#viewLines = viewHover;
    const latest = visible[visible.length - 1]!, read = hoverIdx >= 0 ? hoverIdx : latest, bar = all[read] ?? null;
    this.#sayCandle(table, read, read !== latest, markets.length, labelOf, shown, toneOf, bar ? coverageOf(bar, times[read]!, tfMs, now) : null);
    // The row names last, over the tints and boxes.
    ctx.textAlign = 'left'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    for (const { band, y, h, painted } of layout) {
      if (band.kind !== 'row' || !painted) continue; // RTB: a row's name only where its whole row is in view
      const label = labelOf.get(band.def.id)!, w = ctx.measureText(label).width + 10;
      ctx.globalAlpha = 0.88; ctx.fillStyle = p.panel; ctx.fillRect(2, y + 2, w, h - 5); ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.fillText(label, 6, y + (h - 1) / 2);
    }
    return pins;
  }

  /** The candle read, in a phone's row: who traded more at market and by how much, and its volume; the figures behind it are the table's own column. */
  #sayCandle(table: StatTable, i: number, older: boolean, markets: number, labels: ReadonlyMap<string, string>, says: (def: StatDef, value: number | null | undefined) => string, toneOf: (def: StatDef, value: number) => StatTone, share: number | null): void {
    if (!isPhone()) return;
    const sides = table.sides ??= { buys: statDef('buyVol')!.compute(table.shownInput), sells: statDef('sellVol')!.compute(table.shownInput) };
    const buys = sides.buys[i] ?? null, sells = sides.sells[i] ?? null, when = clock(table.times[i]!, true), scope = `${markets > 1 ? t('{n} markets', { n: markets }) : t('The chart market')} · ${unitName()}`, at = older ? when : null;
    this.#reading = () => ({ when, notes: share !== null && share < 0.95 ? [t('{share}% recorded', { share: Math.round(share * 100) })] : [], rows: table.defs.map((def, r) => { const value = table.shown[r]![i], tone = value === null || value === undefined ? 'text' : toneOf(def, value);
      return { name: labels.get(def.id) ?? def.label, cells: [{ text: says(def, value), tone: tone === 'buy' ? 'bid' as const : tone === 'sell' ? 'ask' as const : '' as const }] }; }) });
    if (buys === null || sells === null) { this.#phone.say({ lead: { text: '–', tone: 'muted' }, scope, at, opens: table.defs.some((_, r) => (table.shown[r]![i] ?? null) !== null) }); return; }
    this.#phone.say({ lead: takersTimes(buys, sells), rest: [{ text: `${t('Volume')} ${figure(buys + sells)}` }, { text: `Δ ${signedFigure(buys - sells)}` }], scope, at });
  }

  /** A kind's header across the table: ▾ open, ▸ folded with how many rows it holds (a click folds or unfolds it), lit while the pointer is on it. */
  #head(ctx: CanvasRenderingContext2D, band: Extract<TableBand, { kind: 'head' }>, y: number, h: number, lit: boolean): void {
    const p = this.palette;
    ctx.save(); ctx.fillStyle = mixHex(p.panel, p.ui, lit ? 0.24 : 0.14); ctx.fillRect(0, y, this.w, h - 1);
    ctx.textAlign = 'left'; ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.fillStyle = p.muted;
    ctx.fillText(`${band.folded ? '▸' : '▾'} ${GROUP_SHORT[band.group]}${band.folded ? ` · ${band.count}` : ''}`, 6, y + (h - 1) / 2);
    ctx.restore();
  }

  /**
   * Line: a row drawn as a line through its candles (broken where one has no value), on its own scale: a share around 50 % or a signed figure
   * about its centre line, with each candle's side shaded from it, and the rest from their lowest to their highest in view. Unusual candles get
   * a ring while Highlights is on.
   */
  #line(ctx: CanvasRenderingContext2D, def: StatDef, values: readonly (number | null)[], visible: readonly number[], times: readonly number[], y: number, h: number, slot: number, partial: readonly boolean[], unusual: Uint8Array | null): void {
    const { palette: p, view: v } = this, pw = this.plotW, center = def.center ?? 0, seenValues = visible.flatMap(i => { const x = values[i]; return x === null || x === undefined ? [] : [x]; });
    if (!seenValues.length) return;
    const diverging = def.scale === 'diverging', reach = diverging ? Math.max(...seenValues.map(x => Math.abs(x - center))) || 1 : 0;
    const lo = Math.min(...seenValues), hi = Math.max(...seenValues), span = hi - lo || 1, pad = 3;
    const yOf = (x: number): number => diverging ? y + h / 2 - (x - center) / reach * (h / 2 - pad) : y + h - pad - (x - lo) / span * (h - 2 * pad);
    ctx.save();
    if (diverging) {
      ctx.globalAlpha = 0.5; ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(0, Math.round(y + h / 2) + 0.5); ctx.lineTo(pw, Math.round(y + h / 2) + 0.5); ctx.stroke();
      for (const i of visible) {
        const x = values[i]; if (x === null || x === undefined) continue;
        const left = v.xOf(times[i]!, pw), w = Math.max(1, slot * 0.6), top = Math.min(yOf(x), y + h / 2);
        ctx.globalAlpha = 0.35 * (def.source === 'executions' && partial[i] ? 0.5 : 1); ctx.fillStyle = x >= center ? p.candleUp : p.candleDown;
        ctx.fillRect(left + (slot - w) / 2, top, w, Math.abs(yOf(x) - (y + h / 2)));
      }
    }
    ctx.globalAlpha = 0.9; ctx.strokeStyle = diverging ? p.text : p.ui; ctx.lineWidth = 1.4; ctx.beginPath();
    let open = false;
    for (const i of visible) {
      const x = values[i];
      if (x === null || x === undefined) { open = false; continue; }
      const px = v.xOf(times[i]!, pw) + slot / 2, py = yOf(x);
      if (open) ctx.lineTo(px, py); else { ctx.moveTo(px, py); open = true; }
    }
    ctx.stroke();
    // A value with none beside it (zoomed to one candle, or between gaps) is a dot, not a line of no length.
    ctx.fillStyle = diverging ? p.text : p.ui;
    visible.forEach((i, k) => {
      const x = values[i], before = k > 0 ? values[visible[k - 1]!] : null, after = k < visible.length - 1 ? values[visible[k + 1]!] : null;
      if (x === null || x === undefined || (before !== null && before !== undefined) || (after !== null && after !== undefined)) return;
      ctx.beginPath(); ctx.arc(v.xOf(times[i]!, pw) + slot / 2, yOf(x), 2, 0, Math.PI * 2); ctx.fill();
    });
    if (unusual) for (const i of visible) {
      const x = values[i]; if (!unusual[i] || x === null || x === undefined) continue;
      ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(v.xOf(times[i]!, pw) + slot / 2, yOf(x), 3, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  /** Export CSV: the table's candles in view, one line each, every statistic shown as its number or its mark (empty where it has none). */
  #export(): void {
    const table = this.#table, shown = enabledStats(this.store.state.barStats);
    // Only a table of the statistics now chosen, in the page's units now (one held from before a change is not written).
    if (!table || table.defs.length !== shown.length || table.defs.some((def, i) => def !== shown[i]) || !!table.shownInput.coins !== inCoins()) return;
    const v = this.view, tfMs = TIMEFRAMES[this.store.state.timeframe] ?? 3_600_000;
    const at = table.times.map((_, i) => i).filter(i => table.times[i]! + tfMs > v.t0 && table.times[i]! < v.t1);
    if (!at.length) return;
    // The figures as written, in the page's units: a size's head names the coin in coins (`csvHead`), as it always was in dollars.
    const lines = [['candle_start_utc', ...table.defs.map(def => csvHead(def))].join(',')];
    for (const i of at) lines.push([new Date(table.times[i]!).toISOString(), ...table.shown.map((row, r) => csvCell(table.defs[r]!, row[i]))].join(','));
    const name = `bar-stats-${this.store.state.marketId.replace(/[^A-Za-z0-9]+/g, '-')}-${this.store.state.timeframe}-${new Date(table.times[at[at.length - 1]!]!).toISOString().slice(0, 16).replace(/[-:]/g, '')}Z.csv`;
    // With a byte-order mark, so a spreadsheet reads the marks (▲, −) as UTF-8.
    const url = URL.createObjectURL(new Blob([`\ufeff${lines.join('\n')}\n`], { type: 'text/csv' })), link = el('a', { href: url, download: name });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

import { bookGlow, type HeatRenderer, type HeatStyle } from '../heatmap/gl.ts';
import { HeatCanvas, heatRenderer } from '../heatmap/canvas.ts';
import { buildLut } from '../heatmap/lut.ts';
import { CONTRAST, baselineFor, clampContrast, colourWindow, heldInUnits, nextBaseline, type Baseline } from '../heatmap/window.ts';
import type { HeatScale } from '../heatmap/scales.ts';
import { PREVIEW_CACHE_IDLE_MS, boundsCover, cachedForView, keepOnlyScale, nextScaleToWarm, pruneScaleCache, routeRasterAnswer, scaleViewKey, type CachedScaleMeta, type RasterPurpose } from '../heatmap/scale-preview.ts';
import type { RasterGroup, RasterStats } from '../worker/raster.worker.ts';
import { gridRowPrice, rasterFloor } from '../heatmap/coins.ts';
import { amount, figure, inCoins, inUnits, unitFloor, units } from '../units.ts';
import { isCoarse, isHandset, isPhone } from '../device.ts';
import { levelsHistoryShown } from '../depth-copies.ts';
import { dimOutside, mirrorFrame, mirrorStats, paintBand, paintMirrorBox, percentText, type MirrorLine, type MirrorStats } from '../mirror.ts';
import { PROFILE_CANDLES_BACK_MS, TIMEFRAMES, askedSpan, valueAreaKey, windowProfileKey, type Hub, type RasterResult, type RasterScale } from '../hub.ts';
import { ensureDeltaFlow } from '../delta/flows.ts';
import { StripHighlightMemo, coarseCandles, drawnTimeframe, joinRows, paintVolumeStrip, stripBars, stripHistoryFrom, stripLines, stripNamesTop, withEarlier, type StripBar } from '../measures/volume-strip.ts';
import { StripOrderCache, WHOLE_RANGE_STEP, stripOrdersOf } from '../measures/strip-orders.ts';
import { gridStepFor } from '../../shared/grid.ts';
import { MAX_PROFILE_INSTRUMENTS, type ProfileAnswer } from '../../shared/footprint.ts';
import type { ValueLevels } from '../../shared/profile.ts';
import { DRAWN_SHARE, answerLevels, candleAnswer, candleBarMs, candleLevels, gatedCarries, LinesCalendar, loadedColumnWanted, mergeCandleProfiles, periodWindows, recordedWindowLevels, recordedWindows, recordingStart, requestStep, touchedAt, windowKind, windowLabel, windowZone } from '../traded/levels.ts';
import { LABEL_FLOOR, ageAlpha, ageRanks, carriedLines, runPieces, type CarriedLine, type Carry } from '../traded/carry.ts';
import { LabelBoard } from '../labels.ts';
import type { ProfileWindow, SessionDef } from '../traded/sessions.ts';
import type { Kernels } from '../kernels.ts';
import { PALETTES, cautionInk, rgb, textOn, type Palette, paletteOf } from '../theme.ts';
import { View, niceStep, type Bounds } from '../view.ts';
import { anchorDate, anchorDay, clock, clockYear, price as fmtPrice, priceDecimals, axisPrice, startOfDay, timeZone, usd, zoneName } from '../format.ts';
import { besideKey, momentCentre, timeAxis } from '../time-axis.ts';
export { timeTicks } from '../time-axis.ts';
import type { Store, AppState, CandleRow } from '../store.ts';
import { paneOn } from '../pane-on.ts';
import { MAX_BINS, cumulative, groupLevels, groupSpan, type Grouped } from './levels-data.ts';
import { Held, ROW_HOLD_MS, booksReaching, depthBand, depthBandLines, depthHereLine, depthToHere, depthRow, depthRowLines, liqCardLines, liqCardRow, seamCardLines, seamSpan, type DepthRow } from '../hover-rows.ts';
import { emptyScopeMessage, heatmapSourceOf, kindOf, mapIds, type Kind } from '../scope.ts';
import { venueOfInstrument } from '../cvd/families.ts';
import { fitText, wrapText } from '../text-fit.ts';
import { downLength, paintDown, textRunsDown } from '../vertical-text.ts';
import { fitScale, steadyScale } from '../liq-math.ts';
import { paintCurveFills, paintInnerCurves, paintKindBar } from '../liq-paint.ts';
import { BREADTH_GAP, BREADTH_W, breadthBars, breadthMax, oneTraderIn, oneTraderSteps, paintBreadth, paintOneTrader, takeCountAt, type OneTraderStep, type TakeBreadth } from '../take-breadth.ts';
import { circleColor, oneTraderLines, paintCircleLit } from '../take-circle.ts';
import { dayNumber, depthStartLines, depthStartShown } from '../depth-start.ts';
import { watchArchiveNotice, withArchiveNotice } from '../../rtb/archive/notice.ts'; // RTB: optional legend row for the local depth archive.
import { LIQ_PROFILE_ROWS, binsBetween, captionPlace, dollarPriceOf, levelsInCoins, liqCurves, liqProfile, liqStanding, onTheWay, partsBetween, partsSaid, profileMaxima, rowInCoins, rulerMax, beyondView, seamStats, standingBelow, standingBetween, standingBins, standingSaid, TAKE_DASH, type CurvePoint, type Lane, type LiqLevels, type LiqRow, type LiqParts, type LiqSet, type LiqStanding } from '../liq-levels.ts';
import { SPLIT_COLUMN_W, captionKeepOut, cornerSpan, laneNames, laneNamesStep, COMPACT_LANE_W, liqColumnWidth, liveShare, ownScalesOf, pinnedCaptions, placeCaptions, scaleRuns, scalesOfRuns, splitHeadsOf, splitWidth, stripePlan, subColumnsOf, subIndexAt, whyLines, type LaneName, type NamesStep, type Rect, type StripePlan, type Sub, type SubScale } from '../liq-split.ts';
import { MAP_PLOT_FLOOR } from '../layouts/dock-model.ts';
import { bubbleHidden, bubbleRadius, printPriceLines, readWhole, topPrints, type Print } from '../prints.ts';
import { circleLimit, circleScale, fitCandles, hollowFits, traceFits } from '../phone-map.ts';
import { FlowLink, isPrint, paintLinked, type LinkedMark } from './flow-link.ts';
import { plotKey, rowGrow, RowPicture, RowPlaces, rowRadius } from './row-marks.ts';
import { ROW_MAX, RowReads, type RowOrders } from '../cvd/row-reads.ts';
import { RowSlices } from '../cvd/row-slices.ts';
import { dotsFor, type RowSums } from '../cvd/row-sums.ts';
import { SIZE_EDGES } from '../../shared/footprint.ts';
import type { FlowLit, FlowPick } from '../size-history/chart-link.ts';
import type { Box } from '../placement.ts';
import { periodRowLines, saidNet, tradedFigures, tradedLines, tradedNetLine, tradedRowAt, tradedRowsHeld, type TradedRows } from '../traded.ts';
import { MEASURES, measureDef, metricWords, type ProfileMetric } from '../measures/registry.ts';
import { lineMetric, onPriceAxis, placedOn } from '../traded/profiles.ts';
import { MAX_BANDS, arrangeProfiles, arrangeSides, columnHit, type Arranged, type ProfileRoom } from '../traded/arrange.ts';
import { flowIds, flowLoadIds, instrumentShown, liquidationIds, mapVenues, oiFlowIds, shownKey } from '../cvd/ids.ts';
import { aggregateIds } from '../cvd/model.ts';
import { resolvePicks } from '../market-choice.ts';
import { iconsOf, markLines, markSize, marksCoins, sameMarks, type AbsorptionMark, type MarkIcon } from '../absorption.ts';
import { CardFront } from '../card-front.ts';
import { diamondRadius, forcedMarks, liquidationCoins, liquidationHidden, liquidationLines, type Liquidation } from '../liquidations.ts';
import { venueLabel } from '../venues.ts';
import { CellSlot, cellKey, describeSources, type CellAnswer } from '../cell-sources.ts';
import { anomalies, type Anomalies } from '../anomaly.ts';
import { paintWatermark } from '../watermark.ts';
import { FOOTPRINT_SETTLE_MS, FootprintData, FootprintLod, VENUE_LINES, footprintLayout, footprintWant, paintFootprint, readBar, type FootprintLoad, rowCellAt, rowCellLines, statsMargin, visibilityFactor, type Bar as FootprintBar, type LodFrame, type RowCell } from './footprint.ts';
import { besideRing, layoutInfo, measureInfoBox, paintInfoBox, wrapWithin, type InfoColor, type InfoLine, type InfoRect } from '../infobox.ts';
import { TrapData, trapStatusText, trapText, type Trap } from '../traps.ts';
import { GestureRecognizer, axisPinchScale, bindTouch, type GestureHandlers, type PinchInfo, type Pt } from '../touch.ts';
import { PRICE_SPAN_SHARE, TIME_SPAN_MS, fitPrices, focusWindow, followPrice, holdPixel, limitFactor, liveEdgeShown, priceAtEdge, priceHeldAfter, priceRef, regionAt, wheelZoom, zoomedView } from './heat-zoom.ts';
import { goToBounds, goToTimeWindow, overviewFitPrices, sameBounds, type PriceFit } from './go-to.ts';
import { language, t, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { FREE_DAYS, plusFree, plusTiers } from '../plus/config.ts';
import { togglePlus } from '../plus/panel.ts';
import { setTip } from '../tip.ts';
import { openMenu, type MenuItem } from '../menu.ts';
import { toast } from '../toast.ts';
import { blockMsOf, editScope, withEdits } from '../tpo/settings.ts';
import { currentCoin, scaledUsd, unscaledUsd } from '../coin.ts';
import { liqLevelsUrl, traderSplit, type LiqGroup } from '../liq-url.ts';
import { compareLocked, curveOf, groupName, heldBack, kindName, laneGroupsOf, levelsDescription, liveAsk, liveLaneSplit, liveLaneView, liveSplit, liveView, takesBeside, lockedChoice, lockedNote, narrowView, ownTakes, pairApart, pairColumns, pairKey, plusOn, sharedScale, shownGroups, viewKey, viewParts, type LiqPair, type LiqView } from '../liq-view.ts';
import { apartTitles, columnNotes, columnTip, columnTitles, liqWhy, takesLeftOut, takesRatioWords, narrowFor, ordersAbsent, readFailed, pairDescription, pairName, snapshotGap, splitName, splitNotes, splitTip, staleOfAll, staleWords } from '../liq-words.ts';
import { levelsOrderSide } from '../order-side.ts';
import { asOfLabelY, edgeLabel, momentPlace, ribbonRuns, ringPrices, type RibbonColumn, type ZoneSide } from '../depth-zone.ts';
import { mirrorSplits, readingTexts, setBoxLines, stripeBoxLines } from '../liq-box.ts';
import { layNote, noStripeHeld, paintStripe, stripeNote, stripeStands, type LaneCaption, type StripeHeld, type StripePainted } from '../liq-stripe.ts';
import { levelsMap, toggleLevels } from '../levels-control.ts';
import { linesToAsk } from '../sizes.ts';
import { MAX_COUNT, chartKinds, linesCount, linesSource, profileAnchorOf, resolveZone, type LineKind, type TradedSettings } from '../traded/settings.ts';
import { ANCHOR_BAR_MS, PROFILE_ANCHOR_REACH_MS, PROFILE_FINE_REACH_MS, anchorAt, anchorSnapshot, anchorTag, answerFits, snapshotDue, type AnchorSnapshot, type ProfileAnchorStart } from '../traded/anchor.ts';
import { liveUpdate, scriptStart, type ScriptBarsState } from '../script/bars.ts';
import { TablePicture, wholeHeight } from '../script/table.ts';
import { TABLES_SHARE_H, gripOf, movedBox, pinnedAt, pulledScale, restBox, settle, shareOut, spotAt, spotNow, tableAt, tableRoom, SIZE_SCALE, type Box as TableBox, type TableAt } from '../script/table-place.ts';
import { TABLE_PLACES, type ScriptTable, type TablePlace } from '../script/protocol.ts';
import type { TableSpot } from '../script/types.ts';
import { dayStartOf, enabledStats, readsRows, statsShown, coinRunOf } from './bar-stats.ts';
import { preRollMs } from '../size-history/model.ts';
import { WARM_IDLE, WARM_LOOK_MS, warmAfter, warmLiquidationSpan, warmNext, type WarmState } from '../size-history/warm.ts';
import { liquidationCover, type LiquidationDays } from '../liq-days.ts';
import { quietMs } from '../quiet.ts';
import { answerMedian, emphasisFloor, medianRow, splitStyles } from '../traded/emphasis.ts';
import { BROWSER_RETENTION_MS, RETENTION_MS } from '../../shared/recorder.ts';
import { MAX_BACK_MS, barMsFor, keyLines, neededFrom, type KeyLine } from '../keylevels/levels.ts';
import { anyLine } from '../keylevels/settings.ts';
import { historyTarget, profileCompanion, profileTarget, type HistoryTarget, type KeyLevelHistory } from '../keylevels/history.ts';
import { TakerRows } from '../measures/taker-rows.ts';
import { paintKeyLevels, paintKeyTags, periodDate, placeKeyTags, underTag, type KeyTag } from '../keylevels/paint.ts';
import { ANCHOR_REACH_MS, anchorBars, candleStartAt, mergeVwapBars, rollingBarMs, rollingFrom, rollingSeries, sessionsOf, vwapBarMs, vwapBarsOf, vwapSeries, whaleSeries, type RollingState, type VwapBar, type VwapPoint } from '../vwap/vwap.ts';
import { vwapTargets, type VwapMarketState } from '../vwap/markets.ts';
import { anchorsOf } from '../vwap/settings.ts';
import { resolveRule, ruleCode, ruleKey, ruleSpan, searchBarMs, type Anchor, type AnchorRule, type Resolved } from '../anchors/anchors.ts';
import { FootprintMarks } from '../footprint/marks.ts';
import { candleLevelBoxes, paintCandleLevels } from '../footprint/candle-draw.ts'; // RTB: per-candle POC / value area overlay
import { paintCandleUnderlay } from '../footprint/candle-underlay.ts'; // RTB: point-of-control row line under the rows
import { appendCandleLevelLines } from '../footprint/value-lines.ts'; // RTB: append POC / VAH / VAL hover lines
import { FootprintRuns, paintRuns } from '../footprint/runs.ts';
import { publishSignalRowStep } from '../footprint/signal-row-step.ts'; // RTB: the alerts judge the marks' rows
import { footprintRowStep } from '../footprint/grouping-status.ts'; // RTB: fixed price grouping seam (pure decision, hysteresis and notice in our module)
import { footprintModeHeat, footprintModeLiveFollow, footprintModeLod, modeTagRoomBaseKey, modeTagRoomKey, nextModeTagRoom, type ModeTagRoomLayout, type ModeTagRoomState } from '../../rtb/mode/footprint-mode-lod.ts'; // RTB: footprint mode keeps the heat map at its own strength
import { modeLaneShare } from '../../rtb/mode/footprint-mode.ts'; // RTB: the single tested lane-share rule
import { footprintPainter } from '../footprint/styles/index.ts'; // RTB: footprint style table seam
import { SignalHost } from '../footprint/signal-host.ts'; // RTB: footprint signals seam
import { withFootprintNumberSize, numberFrameGeometry } from '../footprint/number-size.ts'; // RTB: printed number size seam
import { footprintColumnBoxes, modeExtremeTag, type Box as ModeBox } from '../footprint/extreme-tag.ts'; // RTB: mode price tags clear of footprint figures/marks/badges
import { modeBoxClear, modeKeepOut } from '../footprint/mode-captions.ts'; // RTB: mode overlay text and plates clear of footprint figures/marks/badges/brackets
import { cutForReplay, paintVwap, type VwapLine } from '../vwap/paint.ts';
import { DRAG_MIN_PX, MINUTE, selects, type RangeSelection } from '../range/selection.ts';
import { distancePct } from './ladder-info.ts';
import { LevelSelect, type BandRegion } from '../liq-band/select.ts';
import { bigOnes, largestOne, type BandRead } from '../liq-band/model.ts';
import { HOLD_CADENCES, LEADS, hotShare, contrastLut, liqMapOff, pictureOf, heatGrid, heatStrengths, hotColour, usableHeatScale, whoColours, whoHolds, withGlow, type GlowInput, type HeatGrid, type HeatInput, type HeatScaleUsed } from '../liq-heat.ts';
import type { LaneShading } from '../liq-math.ts';
import { keepSides, keptArray, LAYER_NAMES, layerTip, liqBoxSum, liqMapCaption, liqMapHere, liqMapReading, liqMapShown, pairRows, sidesGrid, type LiqBoxSum, type LiqHeatPicture, type LiqScaleDrawn, type LiqSides } from '../liq-map.ts';
import { gapText, liqMapGaps, paintGaps, type LiqGap } from './depth-gaps.ts';
import { liqHistoryChanged, onLiqHistory, sharedLiqHistory, sharedPriceDays } from '../liq-history-shared.ts';
import { LIQ_HOLD_MS, familiesFor } from '../liq-history.ts';
import { withPriceRows } from '../price-days.ts';
import type { LiqRow as HistoryRow } from '../liq-rows.ts';
import { cellMenuItems, cellMode, macMenuClick, macPointer, menuFooter, menuHint, menuTitle, travelled } from '../heatmap/cell-menu.ts';
import { CLOSE_TAB, OUTLINE_MS, REST_MS, REST_PX, cardHeight, cardWidth, paintBandOutline, paintCloseTab, paintRestCard, peakOf, rowHistory, spansDays, venueShares, type RestCard } from '../heatmap/rest-card.ts';
import { drawVenueMark } from '../venue-marks.ts';
import { draftLabel } from '../range/stats.ts';
import type { RangePoint, RangeTool } from '../range/tool.ts';
import { paintDivergence, type Divergence } from '../delta/divergence.ts';
import { TopBands, topMarks, type TopProfile } from '../measures/strip.ts';
import { BAND_GAP, flowRows, volumeBand, withFlowCoins, type TimeRows } from '../measures/model.ts';
import { BAR_MOST_PX, candleBody, candleLeft, candleShape, edgeStrength, stickMinPx, type CandleShape } from '../candle-shape.ts';
import { CandleBatch, type BatchInk, type CandleKind } from '../candle-paint.ts';
import { LINE_POINT_PX, countdown, lineSide, thinLine, type LinePoint } from '../price-line.ts';
import { candleInk, candleTone } from '../candle-colours.ts';
import { candleHolding, newestCandle, sameButLast, zoomedCandles } from '../zoomed-candles.ts';
import { EXTREME_TAG_H, extremeTagPlace, viewExtremes } from '../chart-extremes.ts';
import { candlesAt, formingCandle, pageNow, replaying, replayView } from '../replay/clock.ts';
import { TapeGL, type DustStyle } from '../tape/gl.ts';
import { TraceIndex, gapMarks, secondsPath, traceGapColumns } from '../tape/trace.ts';
import { curveColors } from './ladder-curves.ts';
import { CandleSwitch, type Drawn, type SwitchNote } from '../candle-switch.ts';
import { PRICE_TIMEFRAMES, priceInstrument, priceTarget, type PriceHistoryAnswer, type PriceTarget } from '../../shared/price-history.ts';
import type { DrawController } from '../draw/controller.ts';
import { paintDrawings, paintEditing } from '../draw/paint.ts';
import type { Projection } from '../draw/geometry.ts';
import { wallRows, type CandleUnder } from '../draw/magnet.ts';
import { CHART_HIDDEN, type ChartChoice, type ChartType } from '../chart-type.ts';
import { barsFitView, candleCoverage, candlePriceRange, isCovered, priceBounds, priceOverviewNeeded, pricePointAt, pricePoints, priceWindow, uncoveredRuns, type Covered, type PricePoint, type PriceWindow } from '../price-history.ts';
import { liveCanvas } from '../live-canvas.ts';
import type { BookGrid, LiqGrid } from '../look-scene.ts';
import { deviceLength, pixelRatio, screenRatio, sharpens } from '../pixel-ratio.ts';
import { TpoLayer, type TpoFrame } from '../tpo/layer.ts';
import type { TpoInfo } from '../tpo/panel.ts';
import { paneFrames, type PaneJob } from './pane-frames.ts';
import type { LegendBlock } from '../positions/legend.ts';
import type { SkironOnChart } from '../inner/skiron-chart.ts';
import { HEAD_ALPHA, HEAD_INSET, HEAD_PITCH, PLATE_H, TOOLS_TOP, bodyFont, firstLine, footScale, headBand, liqHeading, nameFont, plateTop, roleFont, roleInk, rowNameSize, rowNameTop, toolsH, toolsRight, type HeadLine } from '../map-top.ts';

/** The colour of a flag on a candle's wick: amber reads on every theme and is neither side's colour. */
const TRAP_COLOR = '#f5a524';
/** The amber a profile with no room is said in, as a column's header says a cut record. */
const HIDDEN_COLOR = '#e6a700';

/** Glows around whale bubbles, by colour, radius (whole px) and pixel ratio. */
const glows = new Map<string, { image: HTMLCanvasElement; half: number }>();
/**
 * The soft glow around a whale's bubble: the shadow a 1.8 px ring of radius `r` casts with a 10 px blur, drawn once for each colour and
 * size and copied after that. A blurred shadow on every whale bubble on every frame was most of what the map cost the graphics card
 * zoomed out, where nearly every bubble shown is a whale.
 */
function glowOf(color: string, r: number, dpr: number): { image: HTMLCanvasElement; half: number } {
  const radius = Math.max(1, Math.round(r)), key = `${color}|${radius}|${dpr}`;
  let glow = glows.get(key);
  if (glow) return glow;
  if (glows.size > 160) glows.clear();
  // The blur reaches about three times its sigma (half the blur, in device pixels) past the ring.
  const half = Math.ceil(radius + 2 + 16 / dpr), image = document.createElement('canvas'), g = image.getContext('2d')!;
  image.width = image.height = Math.ceil(half * 2 * dpr);
  // The ring is drawn off the canvas and its shadow, offset back into the middle, is all that lands (shadows ignore the transform).
  const away = 4 * half;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.shadowColor = color; g.shadowBlur = 10; g.shadowOffsetX = away * dpr;
  g.lineWidth = 1.8; g.strokeStyle = '#000'; g.beginPath(); g.arc(half - away, half, radius, 0, Math.PI * 2); g.stroke();
  glow = { image, half }; glows.set(key, glow);
  return glow;
}
/**
 * How long, at least, the column's estimate from the candles stands while its window or its rows move (a drag, a zoom, the price scale):
 * working it out is a pass over every bar of the window spread over the rows each covers, 24 ms at $20 rows, 93 ms at $5, 228 ms at $2 and
 * 1.1 s at $0.50 (BTC, 21 weeks of 5-minute bars, perpetual and spot; measured in review, 2026-10-24). It stands four times as long as the
 * last one took, so a drag spends a fifth of its time on it at most.
 */
const LOADED_COLUMN_MS = 250;
/** How strongly the trade bubbles, the absorption squares and the liquidations are drawn while position circles are lit, which they would cover. */
const STEP_BACK = 0.12;
/** The order drawn as the largest bubble where the map draws none to measure by (Trades off): BTC's, scaled with the coin. */
const FULL_BUBBLE_USD = 25_000_000;
/** Over more than this share of its stretch no order of the row's size is kept one by one: its sums are drawn. */
const ROW_BARE = 0.5;
/** How far behind a window that has ended the candles known may be for the column's estimate still to stand (the history asks for its newest bars every minute). */
const LOADED_LAG_MS = 10 * 60_000;
/** Replay: each VWAP line up to the last bar that ended by its moment (so its tag is the VWAP then); live, the lines as they are. */
const replayCut = (lines: VwapLine[], at: number): VwapLine[] => cutForReplay(lines, at, replaying());
/** Up to when several markets' bars are all closed: the earliest of their last reads, on a bar's start (a bar ending by it counts). */
const cutoffOf = (hs: readonly KeyLevelHistory[], bar: number): number => Math.min(...hs.map(h => Math.floor(h.heldTo / bar) * bar));
/** Where the markets' bars are all known from (`KeyLevelHistory.knownFrom`): the latest, so a market that does not reach a line's start holds it back. */
const knownFrom = (hs: readonly KeyLevelHistory[]): number => Math.max(...hs.map(h => h.knownFrom));
/**
 * A line of several markets carried on at its last value to when the markets were last read (`to`): it ends at the last bar every one of them
 * has closed, up to a bar back (four hours for a year's window), and would otherwise stop short of the live candle and of its axis tag.
 */
const carried = (points: VwapPoint[], to: number): VwapPoint[] => { const last = points[points.length - 1]; return last && to > last.t ? [...points, { ...last, t: to }] : points; };
/** What the VWAP lines need (`#vwapPlan`): the sessions and their bar, the anchors and theirs, the rolling windows and theirs, and how far back each history must reach. */
/**
 * The bars a session or anchored VWAP of one size adds up (`#vwapBars`): where they are known from, from when they are the chart's own candles,
 * and for several markets when those were last read (the lines are carried on to it; -Infinity for one market, whose bar under way is drawn).
 */
interface VwapBars { rows: readonly VwapBar[]; liveFrom: number; from: number; readTo: number }
/**
 * An anchored VWAP as the plan has it: the anchor's id, its number in the coin's list, where it starts now (a live one where its rule
 * resolves), its bars (`anchorBars`: the body's, and the head's for the stretch to its first whole bar), its colour slot and own colour, and
 * a live one's rule name for its label.
 */
interface PlannedAnchor { id: string; n: number; at: number; bar: number; head: number; slot: number; name?: string; tag?: string }
interface VwapPlan {
  sessions: ProfileWindow[]; sessionBar: number; anchors: PlannedAnchor[]; reach: Map<number, number>;
  rolling: { days: number; ms: number; bar: number }[]; rollingReach: Map<number, number>;
}

/** Width of the price axis, the profile column and the traded-volume column. A phone gives them less (and no traded column), so the map keeps most of the screen (see `setCompactGutters`). */
export let AXIS_W = 64;
/**
 * A phone's price scale (Karl, 2026-12-24: its numbers "are taking up a lot of space", so abbreviate them, tilt them, "or perhaps both at the same
 * time"): a strip whose prices lie on their side, shortened where the last digits say nothing, 40 px narrower than an upright one. What is read as a
 * number stands upright and reaches over the plot's end: the live price, the price under the finger, a level's name.
 */
export let SLIM = false;
export const SLIM_W = 18;
/** How far from the right edge a finger takes hold of the scale: the strip alone is narrower than a fingertip. */
const holdW = (): number => SLIM ? 34 : AXIS_W;
/** The room a pane under the map has for its own scale: all right of the plot on a phone, whose strip is too narrow for a figure. */
export const scaleW = (state: AppState): number => SLIM ? gutter(state) : AXIS_W;
/** A figure on such a pane's scale, at `y`; on a phone it ends at the pane's edge, on a ground of its own where it is wider than the scale. */
export function scaleText(ctx: CanvasRenderingContext2D, state: AppState, text: string, w: number, y: number, ground: string): void {
  if (!SLIM) { ctx.fillText(text, w - AXIS_W + 6, y); return; }
  const ink = ctx.fillStyle, wide = ctx.measureText(text).width, room = gutter(state) - 4;
  ctx.save(); ctx.textAlign = 'right';
  if (wide > room) { ctx.fillStyle = ground; ctx.globalAlpha = 0.85; ctx.fillRect(w - wide - 5, y - 7, wide + 5, 14); ctx.globalAlpha = 1; ctx.fillStyle = ink; }
  ctx.fillText(text, w - 2, y); ctx.restore();
}
/** The countdown box under the price tag. */
const COUNTDOWN_H = 15;
export let PROFILE_W = 128;
export let TRADED_W = 96;
/** What a column's pointer opens beside it: a row's box at its height, or the header's box for the whole window, opening downward. */
/** The letter a line's tag on the price axis carries when several kinds are drawn, as the key levels' D, W and M. */
const KIND_CODE: Record<LineKind | 'view', string> = { view: '', day: 'D', week: 'W', month: 'M', sessions: 'S' };
/** The previous period's levels carried across the one under way: a long dash (the value area's own is [6, 4], an untouched run's dots), faint lines and clearer names. */
const CARRY_DASH = [12, 5], CARRY_LINE_ALPHA = 0.6;
const CARRY_WORDS = { poc: t('POC'), vah: t('VAH'), val: t('VAL') } as const;
type ColumnBox = { lines: InfoLine[]; y: number; placement?: 'center' | 'down' };
/** A period profile drawn on the chart, for the pointer: where it begins, its rows and scale, and what its box says of it. */
type ProfileHit = { x0: number; room: number; row: number; max: number; rows: Map<number, [number, number]>; coins: Map<number, [number, number]> | null; total: number; split: boolean; name: string; levels: ValueLevels; source: string | null };
/** The row of a period profile under the pointer. */
type ProfileRowHit = { hit: ProfileHit; k: number; buy: number; sell: number };
/**
 * Keep the click a browser makes of a tap (after the finger lifts) from landing on what the tap just opened under the finger: a menu's row
 * would be chosen, a sheet's scrim would close it. The first click within `ms` is dropped, wherever it lands.
 */
function swallowClick(ms = 400): void {
  const drop = (e: MouseEvent): void => { e.preventDefault(); e.stopPropagation(); stop(); };
  const stop = (): void => { clearTimeout(timer); document.removeEventListener('click', drop, true); };
  document.addEventListener('click', drop, true);
  const timer = setTimeout(stop, ms);
}

/** The width the price labels need for the coin on screen: BTC's fit the usual width, a coin priced in millionths needs about eleven characters. */
function axisNeed(): number {
  const price = currentCoin().price;
  return price > 0 && price < 1 ? Math.ceil((Math.ceil(-Math.log10(price * 0.0005)) + 2) * 6.5 + 12) : 0;
}
/**
 * How many volume profile columns fit beside the map, right and left of it together: as many as leave it half the pane (the price axis and
 * the profile counted), one at least.
 */
let COLUMNS_FIT = Infinity;
/** Whether the map is compact (a phone's), its columns narrowed (`setCompactGutters`). */
let COMPACT = false;
/** The map pane's width as last laid out (`setCompactGutters`): whether a split liquidation column fits is measured on it. */
let PANE_W = Infinity;
/**
 * The book profile of a compact map with liquidation levels, and of a phone's: a strip whose rows hold the book's depth as the strength of their
 * side's colour (Karl, 2026-11-01: on a phone the two columns left the map too little room, and the liquidation levels are the more useful).
 * The one stripe beside such a map since 2026-12-23: the levels are the lanes on the plot (`liqColumnWidth`).
 */
export const PROFILE_STRIP_W = 16;
const axisWidth = (compact: boolean): number => isPhone() ? SLIM_W : Math.max(compact ? 58 : 64, axisNeed());
export function setCompactGutters(compact: boolean, paneW = Infinity): void {
  COMPACT = compact; PANE_W = paneW;
  levelsMap.compact = compact;
  SLIM = isPhone(); AXIS_W = axisWidth(compact); PROFILE_W = compact ? 84 : 128; TRADED_W = compact ? 0 : 96;
  COLUMNS_FIT = TRADED_W > 0 ? Math.max(1, Math.floor((paneW / 2 - AXIS_W - PROFILE_W) / TRADED_W)) : 0;
}
/** Whether the volume profile columns can be drawn: switched on, and the map is wide enough to have them (a phone has none). */
export const tradedShown = (state: AppState): boolean => state.show.traded && TRADED_W > 0;
const NO_SIDES: ReturnType<typeof arrangeSides> = { right: [], left: [], hidden: [] };
let sidesMemo: { set: object; fit: number; sides: ReturnType<typeof arrangeSides> } | null = null;
/**
 * The columns drawn right and left of the map, nearest the map first, as many as fit (`COLUMNS_FIT`, both sides together), and those
 * switched on with no room (traded/arrange.ts); none while the Volume profile is off. Worked out again only when the places or the room change.
 */
export function sideColumns(state: AppState): ReturnType<typeof arrangeSides> {
  if (!state.show.traded) return NO_SIDES;
  const set = state.traded.placements, fit = TRADED_W > 0 ? COLUMNS_FIT : 0;
  if (sidesMemo?.set !== set || sidesMemo.fit !== fit) sidesMemo = { set, fit, sides: arrangeSides(set, fit) };
  return sidesMemo.sides;
}
export const TIME_H = 22;
/**
 * How many candles before the view's left edge the scripts read, so a line that needs a window of candles is already worked out there: the
 * VWAP script's 48 and a 200-candle average both fit. A longer window shows its first candles on the screen, as on any chart.
 */
export const SCRIPT_WARM_BARS = 200;
/**
 * What the chart's candles cover, for the history rows' memos: how many, the first and last start, and the sum of every start, so a gap that
 * moved inside the series counts as a change (count and ends alone missed it, and the map kept a candle twice: Sol, 2026-11-03), never the
 * forming candle's prices. `cut` is the replay's candle.
 */
export function coverageKey(candles: readonly CandleRow[], cut: number): string {
  const first = candles[0]?.[0] ?? 0;
  let sum = 0; for (const c of candles) sum += (c[0] - first) / 60_000;
  return `${candles.length}|${first}|${candles[candles.length - 1]?.[0] ?? 0}|${sum}|${cut}`;
}
/** The exchange's candles of the chart's timeframe where the chart's own do not reach (before them, in their holes); in a replay, those closed by `at`. */
function historyRows(answer: PriceHistoryAnswer, candles: readonly CandleRow[], tf: number, at: number, replay: boolean): CandleRow[] {
  const starts = new Set(candles.map(c => c[0])), last = candles[candles.length - 1]?.[0] ?? Infinity;
  return answer.candles.filter(c => c[0] < last && !starts.has(c[0]) && (!replay || c[0] + tf <= at)) as CandleRow[];
}
/** The index of the first of `bars` (sorted by start) that starts at or after `t`. */
function lowerBound(bars: readonly CandleRow[], t: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (bars[mid]![0] < t) lo = mid + 1; else hi = mid; }
  return lo;
}
/** The chart's candles with `history` before them and in their holes, in time order. */
function withHistory(history: readonly CandleRow[], candles: readonly CandleRow[]): CandleRow[] {
  const before = !candles.length || history[history.length - 1]![0] < candles[0]![0];
  return before ? [...history, ...candles] : [...history, ...candles].sort((a, b) => a[0] - b[0]);
}

/** A candle length's name ("4h", "1d", "1w"), as the price history names its intervals. */
const priceTimeframeName = (ms: number): string => Object.entries(PRICE_TIMEFRAMES).find(([, v]) => v === ms)?.[0] ?? '';
/** How long the note about the candles drawn stays. */
const SAID_MS = 2_800;
/** What it says (candle-switch.ts). */
function switchWords(note: SwitchNote): string {
  if (note.kind === 'line') return t('Zoomed out: a line through the closes now');
  const timeframe = priceTimeframeName(note.ms);
  if (note.kind === 'chosen') return t('Zoom in for {chosen} candles: this far out the map draws {timeframe}', { chosen: priceTimeframeName(note.chosen), timeframe });
  return note.kind === 'longer' ? t('Zoomed out: {timeframe} candles now', { timeframe }) : t('Zoomed in: {timeframe} candles now', { timeframe });
}

/** The height of a phone's levels button on the map (styles.css `.liq-phone`), a finger's. */
const LIQ_PHONE_H = 34;
/** A plot narrower than this (a phone, a split screen) gets the compact legend, whole-dollar prices and a shorter history note. */
const NARROW_PLOT = 420;
/*
 * The wide liquidation column's heading keeps the grid every column's heading keeps (map-top.ts): on the tools' row the button that says what
 * is shown and chooses it (`#liqKind`, a page element; under a drawn split each sub-column's name over its own and the button a key at the right end), from
 * the first line under that row the take profits weighed against the levels (each sub-column's own under a split), then the notes, then
 * History, a map button (`#paintLiqColumn`, `#paintLiqSplit`, `liqHeading`). What the longest bar holds stands under the column (`#sayBarMax`);
 * the totals are read by pointing (`#paintLiqReading`): LEVEL MAX, CUM MAX and TP MAX stood here until 2026-12-13 and hid the profiles.
 */
/** The width the heading's words have in a column `W` wide (the button's shadow and a pixel kept at the right). */
const liqRoom = (W: number): number => W - HEAD_INSET - 4;
/** The most room the legend's title and prices ask beside the map's corner tools before these drop their names (px): about a candle's line of figures. */
const LEGEND_NEED_PX = 272;
/** Candles narrower than this (px) show no footprint rows. */
const OLDER_ROWS_PX = 10;
/** The least room beside the corner tools the legend takes (px): with less (a narrow map) it stands under them, as wide as the plot. */
const LEGEND_MIN_BESIDE_PX = 160;
/** The legend's script lines: how many at most (the others are counted), and the room each of a line's buttons takes (px), on a phone too. */
const SCRIPT_LINES = 6, SCRIPT_TOOL_W = 20, SCRIPT_TOOL_W_TOUCH = 28;
/** The legend's fold key for the scripts' lines (script-pane.ts `placeLegendFold`): its room on the title line, a finger's on a phone. */
const FOLD_KEY_W = 36, FOLD_KEY_W_TOUCH = 46;

/** A line of the map's legend for a script drawn on the map (given by the Scripts pane): its name, colour, values or state, and how many buttons it has. */
/** The id of the legend's line for a script previewed from the Scripts panel (script-pane.ts `mapLegend`): no script of the person's. */
export const PREVIEW_LINE = '+preview';
export interface ScriptLegendLine { id: string; name: string; color: string; text: string; tone: 'text' | 'muted' | 'error'; tools: number; table?: ScriptTable; spot?: TableSpot }
/** A script's table as it stands on the map: its box on the plot, the size it is drawn at, whether the legend holds it, and whether a hand may move it. */
interface TableDrawn { id: string; box: TableBox; picY: number; at: TableAt; scale: number; held: boolean; movable: boolean; cut: boolean; asked: ScriptTable; spot: TableSpot | null; picture: TablePicture }
/** The room between a table and the edge of its plate. */
const TABLE_PAD_X = 6, TABLE_PAD_Y = 5;
/** The corner of a table that sizes it (px), and for a finger. */
const GRIP_PX = 13, GRIP_TOUCH_PX = 26;
/** A map pane narrower than this gets the narrow price axis and profile column. */
const COMPACT_PANE = 520;

/** Whether the liquidation column stands between the map and the profile column: Liquidation levels and their column on, BTC, an address. */
export const liqColumnShown = (state: AppState): boolean => { const l = state.liqLevels as AppState['liqLevels'] | undefined; return !!l && l.on && l.column && currentCoin().coin === 'BTC' && !!liqLevelsUrl(); };
/**
 * The width the liquidation column takes (as wide as the profile column), or 0. A compact map has none: its lanes show the levels, a group each
 * under a split (Karl, 2026-12-23, of the strips it had: "they don't add much value"), and the Liq tab holds the whole ladder. A split (Plus,
 * 2026-11-19) widens it to two sub-columns where the plot the unsplit column leaves keeps the desktop's floor (`liqColumnWidth`), so it never
 * folds a side column; with less room the column stays one, and says so (`narrowNote`).
 */
/**
 * The splits the one chosen can draw, widest first (2026-12-03, the Plus column builder): under side by side each group's liquidations beside
 * its stops, then the groups each added up (`whole`); else the split alone. None without one.
 */
const splitLadder = (state: AppState): LiqPair[] => { const pair = liveSplit(state.liqLevels); return !pair ? [] : pair.whole ? [pair, pair.whole] : [pair]; };
/** The widths a split chosen asks of the liquidation column (`splitWidth`: a sub-column a column), widest first, or none. */
const splitAsked = (state: AppState): number[] => splitLadder(state).map(splitWidth);
/** The traders waiting at each price beside a column's take profits, with what still stands of those (take-breadth.ts). */
interface TakeCounts { b: TakeBreadth; s: LiqStanding }
/** A circle on the take profits' curve as drawn: its middle, its step across, whose counts it is from and what it marks (take-circle.ts). */
interface TakeCircle { x: number; y: number; from: number; to: number; step: number; counts: TakeCounts; mark: OneTraderStep }
/** A column's box as the overlay asks for it, drawn on the pointer's layer; a circle's is joined `to` it by a line, both in its colour. */
interface BesideBox { lines: MirrorLine[]; y: number; placement: 'down' | 'up' | 'center'; to?: { x: number; color: string } }
/** How near a circle the pointer stands on it, and a finger's pin. */
const CIRCLE_REACH = 10, CIRCLE_REACH_TOUCH = 18;
const liqColumnW = (state: AppState): number => liqColumnWidth({ shown: liqColumnShown(state), compact: COMPACT, column: PROFILE_W, split: liqColumnShown(state) ? splitAsked(state) : 0,
  plotUnsplit: PANE_W - (AXIS_W + PROFILE_W + profileColumnW(state) + (sideColumns(state).right.length + sideColumns(state).left.length) * TRADED_W), floor: MAP_PLOT_FLOOR });
/** The split the liquidation column draws this frame: the widest of the ones the chosen split can draw that the room holds, or null. */
export const drawnSplit = (state: AppState): LiqPair | null => {
  if (COMPACT) return null;
  const W = liqColumnW(state);
  return W >= SPLIT_COLUMN_W ? splitLadder(state).find(p => splitWidth(p) === W) ?? null : null;
};
/** Whether the liquidation column is drawn split this frame (two sub-columns or more): a split chosen and drawn, and room for it. */
export const liqSplitDrawn = (state: AppState): boolean => drawnSplit(state) !== null;
/**
 * Whether the lanes draw the groups chosen for them alone (`laneGroups`): never on a phone, and not switched off on a compact map that has the
 * column on: it draws none, so its lanes are where those levels show.
 */
const lanesApart = (s: AppState['liqLevels'], compact: boolean): boolean => !isPhone() && s.laneGroups !== undefined && !(compact && !s.laneGroups.length && s.column);
/**
 * What the stripe's lanes draw on a stripe `width` px wide (`compact`: a narrow map's, whose lanes may be thinner) for these settings: the groups chosen for the lanes
 * (`laneChoice`: the profiles', or others; none at all where they are switched off), as a split (`pair`) or one group's. A phone's map follows
 * its Liq tab's buttons, which choose one set for both (`lanesApart`). `view` is the source's own (`liveView`).
 */
export function stripeLanesOf(state: AppState, view: LiqView, width: number, compact = false): { plan: StripePlan; pair: LiqPair | null } {
  const s = state.liqLevels, least = compact ? COMPACT_LANE_W : undefined, apart = lanesApart(s, compact);
  if (apart && !s.laneGroups?.length) return { plan: { lanes: [], takes: null, takesWhose: null, standalone: false }, pair: null };
  if (!apart) { const pair = liveSplit(s); return { plan: stripePlan(pair, width, { least }), pair }; }
  const pair = liveLaneSplit(s), alone = pair ? null : liveLaneView(s);
  return { plan: stripePlan(pair, width, { least, alone: alone && viewKey(alone) !== viewKey(view) ? alone : null, takesGroup: view.group }), pair };
}
/**
 * The width the book profile takes: its column, or `PROFILE_STRIP_W` in a compact map with liquidation levels (`liqColumnShown`) or a phone's
 * (Karl, 2026-12-23: another coin's column took 78 px of a phone's 327, and its book is a tab away), or 0.
 */
export function profileColumnW(state: AppState): number { return !state.show.profile ? 0 : COMPACT && (isPhone() || liqColumnShown(state)) ? PROFILE_STRIP_W : PROFILE_W; }
/**
 * Where the profile column's Mirror box stands, for a map `pw` × `ph` (Karl, 2026-11-20: "it should pop up right besides the column that I'm
 * actually hovering over"): pointing at the profile column's left edge (`x`) and kept left of it, so over the liquidation column where that
 * stands between the map and this one, and never over the columns right of it or the price axis. Kept inside the map alone, it stood a whole
 * column away, beside the liquidation column. Over that column it keeps below its heading (`liqHead`, its height), whose button and History
 * lie over the canvas and would hide its first lines, wherever the box (`boxH` tall) fits under it with its 2 px margins; on a map too
 * short for that it may go anywhere from the top, as before, so it never runs off the plot's foot (Sol, review 2026-11-20). With no
 * liquidation column (a compact map has none) it is where it always was: inside the map, against its edge, under the map's corner tools
 * (`tools`: how far down they reach), which lie over the canvas too.
 */
export function profileBoxFrame(state: AppState, pw: number, ph: number, liqHead: number, boxH: number, tools = 0): { x: number; bounds: { x0: number; y0: number; x1: number; y1: number } } {
  const liqW = liqColumnW(state), x = pw + liqW, wide = liqW >= PROFILE_W, head = wide ? Math.max(liqHead, tools) : tools;
  return { x, bounds: { x0: 0, y0: head + boxH + 4 <= ph ? head : 0, x1: wide ? x : pw, y1: ph } };
}
/**
 * Where the Mirror box of a split liquidation column's sub-column `at` stands (Karl's pick of 2026-11-20): the left one's beside the map's
 * edge, as the unsplit column's; the right one's against its own left edge (`subX0`), over the left sub-column, and below the column's heading
 * where the box fits under it, as `profileBoxFrame` keeps the profile column's. Bounded by the map's edge it stood a sub-column away. Over the
 * map it keeps under the corner tools (`tools`), whose buttons would hide its first line.
 */
export function liqSubBoxFrame(at: number, subX0: number, pw: number, ph: number, liqHead: number, boxH: number, tools = 0): { x: number; bounds: { x0: number; y0: number; x1: number; y1: number } } {
  const head = at === 0 ? tools : Math.max(liqHead, tools); // the right one's box is wider than the left sub-column: it reaches over the map as well
  return { x: subX0, bounds: { x0: 0, y0: head + boxH + 4 <= ph ? head : 0, x1: at === 0 ? pw : subX0, y1: ph } };
}
/** A liquidation column's box on the pointer's layer; a circle's (`BesideBox.to`) has its colour for an edge and a line from the box to the circle. */
function paintColumnBox(ctx: CanvasRenderingContext2D, box: BesideBox, frame: { x: number; bounds: { x0: number; y0: number; x1: number; y1: number } }, p: Palette, pick: (color: InfoColor) => string): void {
  const { to } = box, at = paintInfoBox(ctx, box.lines, frame.x, box.y, frame.bounds, p, { pick, placement: box.placement, wrapAt: wrapWithin(frame.bounds.x0, frame.bounds.x1), ...(to ? { edge: to.color } : {}) });
  if (!to || !at) return;
  const x = at.x + at.w, y = Math.max(at.y + 8, Math.min(box.y, at.y + at.h - 8));
  ctx.save(); ctx.strokeStyle = to.color; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(to.x - 7, box.y); ctx.stroke(); ctx.restore();
}
/** The room a column's card takes over the plot at its right end (its usual widest, 250 px of words, with its padding and its gap). */
const CARD_ROOM = 300;
/**
 * Where a card over the plot's right end may start: under the corner tools (`tools`, 0 where the map has none) and, on a plot too narrow to hold
 * the legend beside the card, under the legend, whose keys lie over the canvas too; the legend takes at most a third of the plot.
 */
export function cardsTop(tools: number, legend: { right: number; bottom: number }, pw: number, ph: number): number {
  return legend.right > pw - CARD_ROOM ? Math.max(tools, Math.min(legend.bottom + 4, ph / 3)) : tools;
}
export function gutter(state: AppState): number { return AXIS_W + liqColumnW(state) + profileColumnW(state) + sideColumns(state).right.length * TRADED_W; }
/** The width the columns left of the map take, between the flow column and the map: the map and the panes under it start after them. */
export function leftGutter(state: AppState): number { return sideColumns(state).left.length * TRADED_W; }
/**
 * What `gutter` and `leftGutter` together would be for a map pane `paneW` wide, without setting anything: the desktop's layout asks it
 * of the widths it could give the map before it gives one (layouts/dock-model.ts `chooseFold`). Under `COMPACT_PANE` the columns are
 * narrowed and the traded ones go, so a narrower pane can have the wider plot (500 px: 90 of gutter; 560 px: 416).
 */
export function gutterAt(paneW: number, state: AppState): number {
  const compact = paneW < COMPACT_PANE, axis = axisWidth(compact), profile = compact ? 84 : 128, traded = compact ? 0 : 96;
  const fit = traded > 0 ? Math.max(1, Math.floor((paneW / 2 - axis - profile) / traded)) : 0;
  const liq = liqColumnShown(state);
  const book = !state.show.profile ? 0 : compact && (isPhone() || liq) ? PROFILE_STRIP_W : profile;
  const sides = state.show.traded && fit > 0 ? arrangeSides(state.traded.placements, fit) : NO_SIDES, rest = axis + book + (sides.right.length + sides.left.length) * traded;
  // The liquidation column by the frame's own rule (`liqColumnW`), at this width: a split only where the plot keeps the floor.
  const liqW = liqColumnWidth({ shown: liq, compact, column: profile, split: splitAsked(state), plotUnsplit: paneW - rest - profile, floor: MAP_PLOT_FLOOR });
  return rest + liqW;
}
/**
 * What a map pane `paneW` wide is weighed with where a computer's window decides which panels fold (`chooseFold`): `gutterAt`, and on a compact map
 * the strips its liquidation column had until 2026-12-23. That room is the lanes' now, not a reason to leave a panel open: a window that folded one
 * for the wide map with its column still does.
 */
export function weighedGutterAt(paneW: number, state: AppState): number {
  const n = paneW < COMPACT_PANE && liqColumnShown(state) ? liveSplit(state.liqLevels)?.cols.length ?? 1 : 0;
  return gutterAt(paneW, state) + (n > 1 ? n * (n > 3 ? 10 : 12) : n * PROFILE_STRIP_W);
}
/**
 * The side of the book the map's hover names at a cell: the one holding more there, or none for a cell that holds nothing (right of the
 * live edge, a gap in the recording, beyond the prices recorded), which read "Bid $0" even above the price (Karl, 2026-11-01).
 */
/** A cell of the recording a card or the Source line is about (`cellKey`), with the markets it counts. */
type CellQuestion = NonNullable<ReturnType<typeof cellKey>> & { ids: string[] };
/** The cell a click pinned the card of, in the map's own coordinates, and when (for its outline). */
/** A pinned card: the cell's moment and price, when it opened (its outline runs from then) and the coin it is of. */
/** A pinned card: its cell, when it was pinned, the coin and the layer it was read on (a flip of either lets it go). */
/** `ahead`: a bar of the block of the next hour, which has a price and no moment (`#blockAt`), whatever the layer. */
export interface CardPin { t: number; price: number; since: number; coin: string; layer: AppState['layer']; ahead?: true }

/** The upper edge of the time axis as it is drawn: the stretch of time over its width (`w`, from the plot's left edge), its height in the pane (`y`), and up to where a phone's key stands on it. */
export interface EdgeRow { readonly palette: Palette; readonly t0: number; readonly t1: number; readonly w: number; readonly y: number; readonly from: number }
/**
 * Small marks on that edge (`HeatPane.edgeMarks`; inner/argus-paint.ts has some), each pressed like a button. Whoever owns them paints them and says
 * where one is; the axis' own drag and wheel work on them as beside them.
 */
export interface EdgeMarks {
  paint(ctx: CanvasRenderingContext2D, row: EdgeRow): void;
  /** On the pointer's layer: the one pointed at, or open. */
  light(ctx: CanvasRenderingContext2D, row: EdgeRow): void;
  /** Whether one is there; a finger reaches further. */
  hit(x: number, y: number, finger: boolean): boolean;
  /** The pointer is on one at `x`; null: it has left it. */
  point(x: number | null): void;
  /** `began`: when the press did, or for a finger the earliest it can have (performance.now()); `origin`: the plot's corner in the window. */
  press(x: number, finger: boolean, began: number, origin: { readonly left: number; readonly top: number }): void;
}

export function bookSide(cell: { bid: number; ask: number } | null): 'bid' | 'ask' | null {
  if (!cell || !(cell.bid > 0 || cell.ask > 0)) return null;
  return cell.ask > cell.bid ? 'ask' : 'bid';
}
/** Which side of the map a column is on. */
type Side = 'right' | 'left';
/**
 * The measures asked by price this frame: each drawn column's measure once, whichever side it is on and however many sides, then the lines'
 * measure while the chart window's lines are drawn (asked with no room for its column too, since the lines are drawn from it), and traded
 * volume while periods are drawn (it says which venues the recording holds).
 */
export function priceQuestions(state: AppState): ProfileMetric[] {
  const s = state.traded, sides = sideColumns(state), asked = new Set([...sides.right, ...sides.left].map(p => p.metric));
  if (s.windowLines && (s.poc || s.va)) asked.add(lineMetric(s.placements));
  // The periods judge which venues the recording holds by the traded-volume answer (`#recordedIds`): asked for them, columns or none.
  if (chartKinds(s).length) asked.add('volume');
  return [...asked];
}

/** Rolling volume baseline for a candle array, keyed by the sensitivity it was computed with. */
interface VolumeAnalysis { candles: AppState['candles']; key: string; found: Anomalies }

/** The main chart: GL heatmap texture, candles, volume, axes, price profile and crosshair. */
/** What the volume strip drew last: its bars, the recorded rows, the markets they add up, and what its box needs. */
interface StripState { bars: StripBar[]; rows: TimeRows | null; ids: string[]; tf: number; top: number; market: string; tfName: string; reports: boolean; total: number }

/** Cached raster for one colour scale of the current view, used for instant hover preview swaps. */
interface ScaleCacheEntry extends CachedScaleMeta {
  readonly madeAt: number;
  readonly data: Float32Array;
  readonly score: Float32Array | null;
  readonly groups: RasterGroup[] | null;
  readonly stats: RasterStats;
  readonly w: number;
  readonly h: number;
  readonly coins: boolean;
  readonly floor: number;
  readonly baseline: Baseline | null;
}

/** Snapshot of the committed heatmap state captured when a colour-scale preview starts, restored if the list closes without choosing. */
interface ScalePreviewSnapshot {
  readonly scale: HeatScale;
  readonly grid: { data: Float32Array; w: number; h: number; bounds: Bounds; coins: boolean; floor: number } | null;
  readonly score: Float32Array | null;
  readonly groups: RasterGroup[] | null;
  readonly groupsScale: HeatScale;
  readonly stats: RasterStats;
  readonly baseline: Baseline | null;
  readonly baselineKey: string;
  readonly forceBaseline: boolean;
  readonly outgoing: Baseline | null;
  readonly rasteredKey: string;
  readonly rasteredVersion: number;
  readonly lastRasterAt: number;
}

/** The map as the Design Studio's miniature takes it (`HeatPane.miniature`). */
export interface MapMiniature {
  view: Bounds; now: number; follow: boolean; price: number; candles: readonly CandleRow[] | null; book: BookGrid | null; liq: LiqGrid | null;
  prints: Print[]; lines: { price: number; from: number; to: number }[]; vwaps: VwapLine['points'][];
}

export class HeatPane {
  readonly root = document.createElement('section');
  gl: HeatRenderer;
  /** Called if a parallel-compiled WebGL2 heatmap shader fails late and falls back to the 2D canvas. */
  onGraphicsFailed: () => void = () => {};
  readonly overlay = document.createElement('canvas');
  readonly view = new View({ t0: 0, t1: 0, p0: 0, p1: 0 });
  stats: RasterStats = { p15: 0, p50: 0, p96: 0, max: 0 };
  /** Mirror-hover comparison for the pointer over the profile column, or null (read by tests, drawn on the profile). */
  mirror: MirrorStats | null = null;
  /** The pointer on one of the columns beside the map (the liquidation column or the profile column), for its Mirror comparison. */
  #profileHover: { y: number; x?: number; column: 'liq' | 'book' | 'seam' } | null = null;
  /** Where this frame's note under the legend (Liquidation levels') stands, laid out before the stripe's captions so they keep clear of it. */
  #liqNoteBox: { x0: number; x1: number; top: number; bottom: number } | null = null;
  /** RTB: footprint rows and candle-level marks kept clear of overlay text and plates while the footprint mode is on. */
  #modeAvoid: ModeBox[] = [];
  /** Each lane of the stripe's rows in view as last painted (the levels', the take profits', a split's right set's), kept by their keys (liq-stripe.ts). */
  readonly #liqHeld: StripeHeld = noStripeHeld();
  /** The wide liquidation column as last drawn with its curves (its left and width, the curves' width, their dollars at full width), for `#paintLiqReadout`. */
  #liqScale: { x0: number; W: number; width: number; maxCum: number; takes?: LiqStanding | null; inset?: number } | null = null;
  /** The set the unsplit column drew this frame (the page's one series, or the sum a split too narrow falls back to), for the pointer's reading. */
  #liqDrawnSet: LiqSet | null = null;
  /** A split column's sub-columns as drawn this frame with their curves (left, right), for `#paintLiqReadout`; null where nothing is split. */
  #liqSubs: { x0: number; W: number; width: number; maxCum: number; set: LiqSet; takes?: LiqStanding | null; inset?: number }[] | null = null;
  /** The pointer over a volume profile column (its y, and which column: its side and its place there, nearest the map first), or null. */
  #tradedHover: { y: number; side: Side; i: number } | null = null;
  #profileBox: BesideBox | null = null;
  /** The circles on the take profits' curves as this overlay frame drew them, for the pointer (`#takeCircleAt`). */
  #takeCircles: TakeCircle[] = [];
  /**
   * This overlay frame's column boxes (the profile column's, the liquidation column's or a split's, the seam's, a volume profile column's),
   * drawn last on the pointer's layer (`#paintHoverLayer`) so that nothing drawn after them crosses them: a column's edge, the badge of what
   * had no room, a saved Range, the legend (Karl, 2026-11-21: the liquidation column's edge ran through the Stops box). Each overlay frame
   * sets them and every pointer-only frame after it draws them again; the column under the pointer is part of the hover key (`#hoverKey`),
   * so a pointer moving on a column draws the overlay, and these, again.
   */
  #columnBoxes: ((ctx: CanvasRenderingContext2D) => void)[] = [];
  /** The last values given to --gutter and --gutter-left on the pane, so a frame that changes nothing writes nothing. */
  #gutterCss = ''; #leftCss = '';
  /** What the corner tools' names were last judged on (`#fitCorner`), and the room the legend wants for its title and prices (`#paintLegend`). */
  #cornerKey = ''; #legendNeed = LEGEND_NEED_PX;
  /** The corner buttons' elements (the desktop's row, a phone's Draw key) and their rectangle as last measured, with what it was measured for (`#cornerTools`). */
  #cornerEls: (HTMLElement | null)[] = [null, null];
  #cornerBox: { key: string; box: Rect | null } = { key: '', box: null };
  /**
   * The corner tools' row: where it ends this frame (map-top.ts `toolsRight`), its widths named and as drawings alone (measured when what
   * sizes them changes), the shift its CSS holds, and the liquidation stripe's left edge with its lanes' titles as last painted (null: none).
   */
  #toolsAt: { right: number; anchored: boolean } = { right: Infinity, anchored: false };
  #toolsW = { key: '', named: 0, compact: 0 };
  #toolsShift = 0;
  #laneEdge: number | null = null;
  /** Whether the corner tools' row is on the map to place (not a phone's, not the compact bar's, which takes it off): only then does it follow the lanes. */
  #toolsLive = false;
  /** The stripe's caption plates of this frame, their places across (`#placeLiqCaptions`), placed and painted once the map's lines and the volume strip are drawn (`#paintLiqPlates`). */
  #liqPlates: (LaneCaption & { x: number; w: number; rank: number })[] | null = null;
  /** This frame's plates stand pinned to the plot's right edge (a phone, a narrow plot: `pinnedCaptions`), not over their lanes. */
  #liqPinned = false;
  /** The names over the lanes, for lanes of many groups too narrow for their plates (`laneNames`): this frame's, and how the last ones stood (`laneNamesStep`). */
  #laneNames: { step: 'rows' | 'upright'; items: (LaneCaption & LaneName)[] } | null = null;
  #laneNamed: { key: string; step: NamesStep; y: number | null } | null = null;
  /** Where this frame's volume strip printed its names (`paintVolumeStrip`), which the stripe's captions keep clear of. */
  #stripNames: { x0: number; x1: number; y0: number; y1: number }[] = [];
  onStats: () => void = () => {};
  onView: () => void = () => {};
  /** Whether scripts are running and read the candles (main.ts): then the price history reaches `SCRIPT_WARM_BARS` before the view too. */
  scriptsReading: () => boolean = () => false;
  onFrame: () => void = () => {};
  /** The Delta pane's price/CVD divergences in view (set in main; none while that pane is not drawn). */
  divergences: () => readonly Divergence[] = () => [];
  /** A script's colour for the candle starting at `t` (`$price.color = ...`), or '' for the candle's own (set by the Scripts pane). */
  candleColor: (t: number) => string = () => '';
  /** The scripts placed on the map draw here, over the candles and the lines, in the map's price and time (set by the Scripts pane); `edge`: where tags and labels at its right end stop. */
  scriptLayer: ((ctx: CanvasRenderingContext2D, pw: number, ph: number, edge: number) => void) | null = null;
  /** The PnL positions' dots (positions/, set by the page under the tiers only): drawn first on the overlay, over the heatmap and under everything else, so the candles stay crisp in front. */
  positionsLayer: ((ctx: CanvasRenderingContext2D, pw: number, ph: number) => void) | null = null;
  /** What the Range panel lights of them, over everything drawn on the plot (none at rest). */
  positionsOver: ((ctx: CanvasRenderingContext2D, pw: number, ph: number) => void) | null = null;
  /** The dot under the pointer: its box, ahead of the heatmap's, and what it draws on the pointer's layer (positions/hover.ts). */
  positionsHover: ((x: number, y: number, pw: number, ph: number, touch: boolean) => { lines: InfoLine[]; edge: string; x: number; y: number; r: number; line: readonly (readonly [number, number])[]; over: boolean; moving: boolean; paint(ctx: CanvasRenderingContext2D): void } | null) | null = null;
  /**
   * A click on a position's circle whose box the pointer shows (`#dotShown`): the trader card (positions/trader/card.ts). `at`: the plot's top left in
   * window px, where the card is placed by. False: nothing took it (the click goes on to the cards' rule).
   */
  positionsClick: ((x: number, y: number, pw: number, ph: number, touch: boolean, at: { left: number; top: number }) => boolean) | null = null;
  /** Where the last drawing showed a position's box: the pointer there, and the box (a finger taps it to open the card). */
  #dotShown: { x: number; y: number; touch: boolean; rect: { x: number; y: number; w: number; h: number } | null } | null = null;
  /** The dot under the pointer, its radius and whether it is one lit, or null: a trade's bubble gives way to a dot no larger than it, and to one lit. */
  positionsDot: ((x: number, y: number, pw: number, ph: number, touch: boolean) => { r: number; lit: boolean; gone: boolean } | null) | null = null;
  /** Whether the dots are drawn now (`Positions.drawn`, set with them): the candles are then hollow, as under the trade dust (Karl, 2026-12-10). */
  positionsDrawn: (() => boolean) | null = null;
  /** What is known of the trade whose bubble is under the pointer: its box and the line of the position it opened or closed; 'soon': its label is on its way; a number: so many traders in one transaction; null: nothing (`Positions.bubble`). */
  bubbleTold: ((print: Print, x: number, y: number, r: number, pw: number, ph: number) => { lines: InfoLine[]; moving: boolean; /** Its line, where it runs on from the bubble, and whether the box would better stand over it. */ line?: readonly (readonly [number, number])[]; over?: boolean; paint(ctx: CanvasRenderingContext2D): void } | 'soon' | number | null) | null = null;
  /** Asked once a drawing: the colour of the ring round a bubble whose order opened a position still open, null for none (`Positions.rings`). */
  bubbleRings: (() => ((print: Print) => string | null) | null) | null = null;
  /** Whether a label of that kind is known of a trade, or on its way: it then answers before the positions' circles behind it. */
  bubbleKnown: ((print: Print) => boolean) | null = null;
  /** Whether the last drawing of the dots lit those of a lane of Market orders: what is drawn over them steps back. */
  circlesLit: (() => boolean) | null = null;
  /** The circles of the bar of Market orders read there (`Positions.paintBar`), on the pointer's layer. */
  positionsBar: ((ctx: CanvasRenderingContext2D, pw: number, ph: number) => void) | null = null;
  /** The bar read in Market orders while a lane is pointed at, or clicked (`held`): shaded across the map on the pointer's layer. */
  paneBar: (() => { from: number; to: number; held: boolean } | null) | null = null;
  /** The bar of Flow history, or the row of the flow column, read there, whose own marks light up on the map (`#link`), and who is told what the map shows of it. */
  flowPick: (() => FlowPick | null) | null = null;
  /** What the flow column's row pointed at bought and sold, as about so many dots (cvd/row-sums.ts); null while the column holds nothing of it. */
  rowSums: ((pick: FlowPick, count: (priceAt: (t: number) => number) => number) => RowSums | null) | null = null;
  onFlowLit: ((pick: FlowPick | null, lit: FlowLit) => void) | null = null;
  /** Whether a row's orders are on the map (`FlowLink.row`), said at every drawing of the pointer's layer, before the bar is shaded. */
  onRowLit: ((on: boolean) => void) | null = null;
  /** Their rows in the map's legend, in the legend's room (positions/legend.ts, set with the dots): drawn under the candle's figures. */
  positionsLegend: ((ctx: CanvasRenderingContext2D, room: number) => LegendBlock | null) | null = null;
  /** More rows of the same kind under them, in this order (inner/live.ts: Skiron's and Argus's); one that has nothing to say gives null. */
  readonly legendRows: ((ctx: CanvasRenderingContext2D, room: number) => LegendBlock | null)[] = [];
  /** The block of the next hour (inner/skiron.ts), set while a membership opens it; null on everyone else's page. */
  skiron: SkironOnChart | null = null;
  /** Where the block stands in this frame, px (its right end can lie past the plot's), and the gap before it; null while it does not. */
  #blockAt: { x0: number; x1: number; gap: number } | null = null;
  /** What it takes of the plot's right end, px, in view or gone out of it with "now": the words over the map end before it either way. 0 without it. */
  #blockTakes = 0;
  /**
   * The drawing tools (draw/controller.ts, set by the page): their drawings are painted over the scripts, what belongs to editing on a canvas
   * of their own above the map (left out of a screenshot), and the pointer goes to them first.
   */
  draw: DrawController | null = null;
  /** Where the map's menu opens (`#cellMenu`): one invisible point, moved to the pointer each time. */
  #menuAnchor: HTMLElement | null = null;
  /** Marks on the upper edge of the time axis (inner/live.ts: Argus's), pressed like buttons. */
  edgeMarks: EdgeMarks | null = null;
  /** A mouse press on one of them (`moved`: it became a drag of the axis), and whether the pointer is on one. */
  #edgePress: { x: number; y: number; at: number; moved: boolean } | null = null;
  #edgePointed = false;
  get #edgeRow(): EdgeRow { return { palette: this.#palette, t0: this.view.t0, t1: this.view.t1, w: this.plotW, y: this.plotH, from: this.#layerKeyEnd }; }
  #edgeMarkAt(x: number, y: number, finger = false): boolean { return this.edgeMarks !== null && this.#tablesFree() && this.edgeMarks.hit(x, y, finger); }
  #pointEdge(x: number | null): void { if (x === null && !this.#edgePointed) return; this.#edgePointed = x !== null; this.edgeMarks?.point(x); this.invalidateHover(); }
  #pressEdge(x: number, finger: boolean, began: number): void {
    // The double click this may begin does not refit the chart.
    const box = this.overlay.getBoundingClientRect(); this.#drawClickAt = performance.now(); this.edgeMarks?.press(x, finger, began, { left: box.left + this.#left, top: box.top });
  }

  /** The map's menu's rows about (px, py) seen through `view`, with what a choice needs; null where it would have none. */
  #menuRows(px: number, py: number, seen: Bounds, touch: boolean): { where: 'plot' | 'column' | 'scale'; items: MenuItem[]; t: number; price: number; bell: number | null; tpo: { select(id: string): void } | null } | null {
    const state = this.store.state, pw = this.plotW, ph = this.plotH;
    // The price scale is the drawn axis at the pane's right edge (`#onScale`); the columns between the plot and it (the liquidation levels, the
    // book's profile, the columns by price) have a price and no minute. Until 2026-12-10 the scale was taken as the AXIS_W right of the plot,
    // which with the columns on was the first column, and a right click on the drawn axis opened nothing.
    const inH = py >= 0 && py <= ph;
    const where = !inH ? null : px >= 0 && px <= pw ? 'plot' : this.#onScale(px, py) ? 'scale' : px > pw ? 'column' : null;
    if (!where) return null;
    const view = new View(seen), t = view.tOf(px, pw), price = view.pOf(py, ph), draw = this.draw;
    // The TPO's rows are read with the view the press saw (its windows follow the view).
    const live = this.view.clone(); this.view.set(seen);
    const hit = where === 'plot' && state.tpo.on ? this.#tpo.hit(px, py, view, ph) : null, tpo = hit ? this.#tpoRows(hit) : null;
    const bell = draw && price > 0 && Number.isFinite(price) ? Number(price.toFixed(priceDecimals(price))) : null;
    const items = cellMenuItems({ where, mode: cellMode(state.cellDetails, touch), replay: replaying(), card: where === 'plot' && this.#cardAt(t, price), liq: state.layer === 'liquidation', ...(this.#inBlock(px) ? { skiron: true } : {}), alert: bell !== null ? fmtPrice(bell) : null, tpo: tpo?.items ?? null });
    this.view.set(live);
    return items.length ? { where, items, t, price, bell, tpo } : null;
  }

  /**
   * The map's menu about the point (px, py) of the plot seen through `view` (the view at the press, so a live update cannot move what it is
   * about), opened at (clientX, clientY): its rows from what is there (heatmap/cell-menu.ts). False, and nothing opened, where it has no row.
   * `done` runs after any choice (a finger's pinned crosshair is put away). Once it closes, a mouse's keyboard goes back to the map.
   */
  #cellMenu(px: number, py: number, view: Bounds, clientX: number, clientY: number, opts: { touch: boolean; done?: () => void }): boolean {
    const rows = this.#menuRows(px, py, view, opts.touch);
    if (!rows) return false;
    const { where, items, t, price, bell, tpo } = rows, draw = this.draw;
    const anchor = this.#menuAnchor ??= document.body.appendChild(el('div', { class: 'map-menu-anchor' }));
    Object.assign(anchor.style, { position: 'fixed', left: `${clientX}px`, top: `${clientY}px`, width: '1px', height: '1px', pointerEvents: 'none' });
    openMenu(anchor, items, '', { onPreview: () => {}, onSelect: id => {
      opts.done?.();
      // Opened from the menu, the details retire the hint that pointed at it.
      if (id === 'details') { if (this.openCellCard({ t, price })) menuHint.retire(); }
      // A bell that cannot be added (the drawings locked, the coin's hundred reached) says why: the menu has closed, and the drawing bar may be away.
      else if (id === 'alert' && draw && bell !== null) { if (!draw.addAlertLevel(bell) && draw.message) toast(draw.message.text); }
      else if (id === 'recenter') this.fit();
      else if (id.startsWith('tpo:')) tpo?.select(id.slice(4));
      this.invalidate();
    } }, 'left', {
      // A sheet's title: the moment and the price; on the price scale or a column beside the map, which have no moment, the price alone.
      title: where !== 'plot' ? fmtPrice(bell ?? price) : menuTitle(clock(t, spansDays(view.t0, view.t1)), fmtPrice(bell ?? price)),
      // The point it opened from takes no focus: the keyboard comes back to the map (not after a choice that put it somewhere else).
      onClose: () => { if (!opts.touch && (document.activeElement === null || document.activeElement === document.body)) this.overlay.focus({ preventScroll: true }); },
    });
    return true;
  }
  /** Each frame, where the drawing tools' controls go: the plot's left edge in the pane, its projection and the legend's foot (set by the page). */
  onDrawFrame: ((f: { left: number; pr: Projection; legendBottom: number }) => void) | null = null;
  /**
   * A row of the Chart type menu pointed at, drawn without being kept: a type (the price drawn that way, even while it is hidden) or Hidden
   * (the map without the price); null: as kept, `state.chartType` and `state.show.candles`. What is drawn follows it, and so does the drawn
   * candles' length (`drawnTf`); the price history goes by what is kept (while a preview lasts the pointer is on the menu).
   */
  previewChartType: ChartChoice | null = null;
  /** The candles drawn changed (a zoom, a timeframe, a market): the top bar lights the timeframe that is on the map (set by the page). */
  onDrawn: ((drawn: Drawn) => void) | null = null;
  /** The note on the map as the candles turn into longer or shorter ones, gone by itself (candle-switch.ts). */
  readonly #said = el('div', { class: 'map-said', role: 'status', hidden: true });
  #saidTimer = 0;
  readonly #switch = new CandleSwitch(drawn => this.onDrawn?.(drawn), note => this.#say(switchWords(note)));
  #say(text: string): void {
    window.clearTimeout(this.#saidTimer);
    this.#said.textContent = text; this.#said.hidden = false;
    this.#saidTimer = window.setTimeout(() => { this.#said.hidden = true; }, SAID_MS);
  }
  /** Tell `#switch` what this frame draws the price as. Not while the Chart type menu shows another type: nothing is kept yet. */
  #seeDrawn(state: AppState): void {
    if (this.previewChartType !== null || !(this.plotW > 0)) return;
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, shown = state.show.candles && state.chartType !== 'line', ms = shown ? this.drawnTf(state) : tf;
    const candles = !shown || (ms > tf ? this.#zoomedShown(state) : this.plotW * tf / (this.view.t1 - this.view.t0) >= stickMinPx(screenRatio()));
    this.#switch.drewAs(tf, `${state.marketId}|${state.chartType}|${state.show.candles}|${this.plotW}`, candles ? { ms, line: false } : { ms: tf, line: true });
  }
  /** The type the candles are drawn in this frame (the one pointed at in the menu, else the one kept). */
  #drawnType(state: AppState): ChartType { const p = this.previewChartType; return p !== null && p !== CHART_HIDDEN ? p : state.chartType; }
  /** Whether the price is painted this frame: as kept (`show.candles`) unless a row of the Chart type menu is pointed at. */
  #pricePainted(state: AppState): boolean { const p = this.previewChartType; return p === null ? state.show.candles : p !== CHART_HIDDEN; }
  readonly #drawEdit = document.createElement('canvas');
  #drawEditCtx: CanvasRenderingContext2D;
  /** The levels' tags on the price axis this frame, placed with the key levels'. */
  #drawTags: KeyTag[] = [];
  /** A mouse press on the plot (where, and whether it has moved far enough to be a pan): one that did not is a click, for the drawing tools. */
  #press: { x: number; y: number; moved: boolean } | null = null;
  /** A finger dragging a drawing's handle or the drawing itself. */
  #touchDraw = false;
  /** When the drawing tools last took a click: a double click on a drawing selects it and does not recentre the map. */
  #drawClickAt = 0;
  /** The popup lines of the person's scripts drawn on the map, at the candle starting at `t` (set by the Scripts pane). */
  scriptHover: (t: number, y: number, touch: boolean) => InfoLine[] = () => [];
  /** The popup of a script's mark under the pointer (`x`, `y` in the plot), its colour and its box; null where none is (set by the Scripts pane). */
  scriptMarkAt: (x: number, y: number, touch: boolean) => { lines: InfoLine[]; color: string; box: { x: number; y: number; w: number; h: number } } | null = () => null;
  /**
   * The legend's lines for the scripts drawn on the map, at the candle starting at `t` (null: the newest), with values for the first `valued`
   * of them only (set by the Scripts pane).
   */
  scriptLegend: (t: number | null, valued: number) => ScriptLegendLine[] = () => [];
  /** Where each script line's buttons go, in this pane's own pixels, once the legend is drawn (the Scripts pane places them). */
  onScriptLegend: (places: readonly { id: string; x: number; y: number }[], sheet: boolean) => void = () => {};
  /** Whether the legend's script lines are folded away (script-pane.ts), and where its fold key goes (null: no scripts, no key). */
  scriptsFolded: () => boolean = () => false;
  onScriptFold: (at: { x: number; y: number; count: number } | null) => void = () => {};
  /** The scripts' tables (script/table.ts): a picture each, and where each was drawn last, the one on top last. */
  #tables = new Map<string, TablePicture>(); #tablesDrawn: TableDrawn[] = [];
  /** The table under the pointer (or tapped); the one a hand moves or sizes, with where it was taken; what tables at rest make way for. */
  #tableHover: string | null = null;
  /** The visible data row currently under the pointer inside `#tableHover`, and the last pointer position over a table (re-resolved after layout). */
  #tableHoverRow: number | null = null;
  #tablePointer: Pt | null = null;
  /** Where a mouse let a table go: whether it is still on it is seen once the table is drawn where it stands then (`#paintTables`). */
  #tableLeft: Pt | null = null;
  #tableHand: { id: string; kind: 'move' | 'size'; from: Pt; start: TableDrawn; moved: boolean; x: number; y: number; scale: number } | null = null;
  #tablesClear: TableBox[] = []; #legendParts: TableBox[] = []; #tablesLost = 0; #countRoom = { up: 0, down: 0 }; #legendTableAt = { x: 6, y: 0 }; #touchTable = false;
  /** What a hand did with a table, for the Scripts pane to keep (null: back to where its script has it), and its small buttons. */
  onTable: { spot(id: string, spot: TableSpot | null): void; fold(id: string): void; open(id: string, anchor: HTMLElement): void } | null = null;
  readonly #tableTools = el('div', { class: 'table-tools' });
  #glCanvas = document.createElement('canvas');
  #ctx: CanvasRenderingContext2D;
  /**
   * The pointer's layer, over the overlay: the legend (it reads the candle under the pointer), the Range box, the book's row, the crosshair
   * and its box. A frame that only moves the pointer draws this alone (`#renderHover`) while what the overlay itself draws of the pointer
   * stays the same (`#hoverKey`): every move drew the whole map again, 19-26 frames a second on a wide 4K window (Research_Findings.md).
   */
  readonly #hoverCanvas = document.createElement('canvas');
  #hoverCtx: CanvasRenderingContext2D;
  /** A frame is wanted for the pointer's layer (`invalidateHover`); `#dirty` asks for the whole map. */
  #hoverDirty = false;
  /** `#hoverKey` as the overlay was last drawn: a pointer move that changes it draws the whole map. */
  #hoverKeyDrawn = '';
  /** The pane's whole width; the plot and everything right of it start after the columns left of the map (`#left`). */
  #paneW = 0; #h = 0; #dpr = 1;
  #dirty = true;
  /** When the map was last drawn: the countdown redraws it once a second only when nothing else has (a quiet market). */
  #lastRender = 0;
  #overview = false;
  /** Whether the price history read is shown (its legend and line): not when it was read only for the scripts' warm-up before the view. */
  #overviewShown = false;
  #overviewTarget: PriceTarget | null = null;
  #overviewContext: { key: string; candles: readonly CandleRow[]; window: PriceWindow | null; shown: boolean } | null = null;
  #overviewPoints: { answer: PriceHistoryAnswer; cut: number; runs: PricePoint[][] } | null = null;
  /** The line as drawn: the runs without the parts the chart's candles cover, worked out again only when the answer or what the candles cover changes. */
  #overviewDrawn: { runs: PricePoint[][]; key: string; drawn: { t: number; price: number }[][]; covered: Covered[] } | null = null;
  /** The exchange's candles drawn where the chart's own do not reach (`historyCandles`), and the two together in time order. */
  #history: { answer: PriceHistoryAnswer; key: string; rows: CandleRow[] } | null = null;
  #allCandles: { history: readonly CandleRow[]; candles: readonly CandleRow[]; rows: readonly CandleRow[] } | null = null;
  /** A Go to needing price history may fit it on arrival, only while time and price stay where that action put them (keeping `price` centred when one was given). */
  #priceFit: PriceFit | null = null;
  #dataVersion = 0; #rasteredVersion = -1; #rasteredKey = ''; #lastRasterAt = 0;
  #liveMargin = 0;
  /**
   * A hand put the price at the top or bottom of the map or off it, a pan mostly up or down or Alt + wheel while following (`priceHeldAfter`): the
   * map no longer brings the current price back to the middle while it follows the market, which would undo that look above or below the price,
   * and Live shows. A pan mostly up or down or Alt + wheel that leaves the price in the clear, a recentre, Live, Go to and a drawing's focus clear it.
   */
  #priceHeld = false;
  /** How far the gesture under way has panned the map, in pixels: at its end, a pan mostly up or down decides whether the price is held (`#settleFollow`). */
  #panDx = 0;
  #panDy = 0;
  /** The following was paused last frame (a hand moving the map, a drawing being placed): when that ends, `#settleFollow` decides. */
  #followPaused = false;
  /**
   * A hand has moved the map since the last decision: the first frame with no hand on it decides (`#settleFollow`), even when the press, the move and
   * the release all came between two frames, so no frame saw the map held (Sol, 2026-11-05).
   */
  #settlePending = false;
  /** A hand has moved or zoomed the view since it was last framed (`fit`, `placeAt`): a late refill of the candles does not frame it again (`untouched`). */
  #handled = false;
  /** Back to the live candle at the zoom the map has, shown while the map stays where it was left in time or a hand holds the price (`jumpToNow`). */
  readonly #liveButton = el('button', { class: 'map-live', type: 'button', tip: t('Back to the live candle at this zoom. While the live candle is on screen the chart follows it.') }, t('Live'));
  /**
   * A phone's switch between the two heat maps (Karl, 2026-12-23: "a single button that allows people to switch between the normal heat map and the
   * liquidation heat map"), at the left end of the map's foot, in a thumb's reach: one key in two halves that names both maps, the one drawn lit, so
   * it reads as a choice of one before it is pressed. The same choice as Layer in Settings and in the Heatmap deck. It stands on the time row, which
   * writes no label under it (`#layerKeyEnd`), so that it covers no price and no candle; the stylesheet shows it where the Draw key is a phone's
   * (styles.css).
   */
  readonly #layerKey = el('div', { class: 'map-heat-keys', role: 'group', ariaLabel: t('Layer'), tip: layerTip(), hidden: !liqMapHere() }, ...LAYER_NAMES.map(([id, textContent]) => {
    const half = el('button', { type: 'button', class: 'map-heat-phone', textContent, onclick: () => this.store.set({ layer: id }) });
    half.dataset.layer = id; return half;
  }));
  /** Where the key ends on the plot (px), 0 while it is out of sight: told by an observer, so that no frame reads a layout for it. */
  #layerKeyEnd = 0;
  /** How much higher what stands at the plot's foot goes to clear the key, which reaches 16 px into it. */
  get #footLift(): number { return this.#layerKeyEnd ? 12 : 0; }
  /**
   * The liquidation column's History (Karl, 2026-11-17: few visitors knew the levels have a history; 2026-11-21: people must see it to find
   * it): a map button under the heading's lines (map-top.ts `liqHeading`), it opens the Depth pane on Liquidation levels, which follows the kinds
   * the levels show (liquidations, stops, take profits), and is out of sight while that is what the pane shows. A page element over the drawing, placed
   * where the column is drawn (`#paintLiqColumn`); the heading's band is as tall as what it holds (`#liqHeadH`), History included.
   */
  /** The Liquidations layer's last drawing (liq-heat.ts): what it was made for, its grid, strengths, and picture, kept while nothing it reads changed. */
  #heat: (LiqHeatPicture & { key: string; baseKey: string; paintKey: string; alpha: Float32Array; side: Uint8Array; scale: HeatScaleUsed; heldApplied: boolean; image: HTMLCanvasElement; glow: GlowInput | null; gaps: LiqGap[]; empty: boolean; closed: boolean }) | null = null;
  /** When the Liquidations layer was last worked out, and the redraw promised for when a moving view rests (`HEAT_EVERY_MS`). */
  #heatAt = -Infinity;
  /** How long the last one took, in ms. */
  #heatTook = 0; #sharpTimer = 0;
  #heatTimer = 0;
  /** The redraw for when a day's true prices are waited for no longer (price-days.ts `awaited`). */
  #awaitTimer = 0;
  readonly #liqHistory = el('button', { class: 'liq-history', type: 'button', hidden: true, tip: plusFree() && !plusTiers() ? t('How the levels shown here changed over time, whatever kinds the button at the top of the column shows (liquidations, stops, take profits): opens them in the Depth pane.') : t('How the levels shown here changed over time, whatever kinds the button at the top of the column shows (liquidations, stops, take profits): opens them in the Depth pane. The last {n} days are free; older history is part of Plus.', { n: FREE_DAYS }) }, t('History'));
  /** The lock where the Liquidations layer's history is closed to this visitor (Plus), at the closed stretch's near end, as in the Depth pane; Plus opens only from a press on it. */
  readonly #liqLock = el('button', { type: 'button', class: 'plus-lock', hidden: true });
  /** The colours of +PnL vs −PnL, named on the map itself at its foot while it is drawn (a phone has no key in a toolbar). */
  readonly #liqWho = el('div', { class: 'liq-who-key', hidden: true }); #liqWhoOn = false;
  #liqHeadH = liqHeading(undefined, 0, false).band;
  /** What each column's longest bar holds, said under it on the time axis's strip once that is drawn (`#sayBarMax`); made afresh each frame. */
  #barMax: { x: number; text: string }[] = [];
  /**
   * What the levels show, and the way to choose it (Plus, 2026-11-17): a button in the wide column's heading named for what is drawn, which
   * opens the menu (`liq-menu.ts`). A page element placed where the column is drawn, as History is; shown while the wide column is.
   */
  readonly #liqKind = el('button', { class: 'liq-kind', type: 'button', hidden: true });
  /**
   * A phone's way to the same choice (Karl, 2026-12-08: on the Map tab it took the Settings sheet and five taps): its map has the column as a
   * strip, without a heading to hold the button above, so a button under the legend says what the levels show and whose, over their note.
   */
  readonly #liqPhone = el('button', { class: 'liq-kind liq-phone', type: 'button', hidden: true });
  /** The button's words as last fitted (`#placeLiqKind`): what they were made for, and the width they had. */
  #liqKindFit = '';
  /** Whether the button had no room for the group it shows (it then says the kind alone, and the group is a line of the heading: `columnNotes`). */
  #liqKindGroupOff = false;
  /** The stripe's lanes as painted this frame (`paintStripe`: each with its set, its rows and the group its reading names), for the hover box; or null. */
  #liqLanes: StripePainted | null = null;
  #palette = PALETTES.light!;
  /** The heading lines' inks (map-top.ts `roleInk`): the palette's text and muted colours and its caution words colour. */
  #inks(): { text: string; muted: string; caution: string } { const p = this.#palette; return { text: p.text, muted: p.muted, caution: cautionInk(p) }; }
  /** Each measure column's heading band this frame (`side|i`): a press on it selects nothing (`#paintColumn`). */
  #columnHeads = new Map<string, number>();
  /** The palette the volume profile is drawn in (`#tradedPalette`), kept while neither the theme nor the colours chosen change. */
  #tradedPal: { key: string; base: Palette; p: Palette } | null = null;
  /**
   * The palette the volume profile is drawn in, wherever (its columns, its bands along the top, its profiles and lines on the chart, the volume
   * strip, the line where an anchored window begins): the theme's, with the buy, sell and level colours chosen in its panel (`traded.colors`).
   * One object while they stay the same, so what is worked out from a palette once (`emphasisRamps`) is not worked out again every frame.
   */
  #tradedPalette(state: AppState): Palette {
    const c = state.traded.colors, base = this.#palette;
    if (!c.buy && !c.sell && !c.levels) return base;
    const key = `${c.buy ?? ''}|${c.sell ?? ''}|${c.levels ?? ''}`;
    if (this.#tradedPal?.key !== key || this.#tradedPal.base !== base) this.#tradedPal = { key, base, p: { ...base, bid: c.buy ?? base.bid, ask: c.sell ?? base.ask, poc: c.levels ?? base.poc } };
    return this.#tradedPal.p;
  }
  /** The frame's corner radius (CSS `--radius`, read when the palette changes): the legend plate has the corners the page's boxes have. */
  #radius = 3;
  /** Colour window from the raster's percentiles (nextBaseline): new for a new view, then held, or blended toward the cells every 10 s in Auto. */
  #baseline: Baseline | null = null;
  /**
   * The baseline as it was in the units the page has just left (app/units.ts), kept from a switch until a raster in the new units comes: the
   * grid still drawn in the old units is coloured by it exactly, never by the new one put back at a view that has moved since.
   */
  #outgoing: Baseline | null = null;
  #forceBaseline = true;
  /** The venues and size the colour window was taken for. */
  #baselineKey = '';
  #drag: { x: number; y: number; shift: boolean; panning: boolean } | null = null;
  /** The Range tool (set by the page), and a selection being dragged here: where it began, and where a finger last was. */
  range: RangeTool | null = null;
  /** A stretch of prices selected on the level stripes, the liquidation column or the book's profile (liq-band/select.ts). */
  #bandSel = new LevelSelect({
    regions: () => this.bandRegions(), price: () => this.#liqPrice(this.store.state), pOf: y => this.view.pOf(y, this.plotH), yOf: at => this.view.yOf(at, this.plotH),
    plotH: () => this.plotH, palette: () => this.#palette, coin: () => currentCoin().coin, anchor: () => this.overlay,
    onScreen: (x0, y0, x1, y1) => { const r = this.plotRect(), x = r?.x ?? 0, y = r?.y ?? 0; return { left: x + x0, top: y + y0, right: x + x1, bottom: y + y1 }; },
    began: () => { this.range?.stop(); }, redraw: () => this.invalidateHover(),
  });
  #bandBook: { frame: unknown; key: string; read: BandRead } | null = null;

  /** The columns a selection can be made on, as the last frame drew them: the stripe's lanes, the liquidation column's, the book's profile. */
  bandRegions(): BandRegion[] {
    const state = this.store.state, out: BandRegion[] = [], src = this.hub.liqLevels, painted = this.#liqLanes, pw = this.plotW;
    if (replaying()) return out;
    const said = (s: LiqStanding | null): BandRead | null => s && { usd: s, said: standingSaid(s, inCoins()) };
    const region = (x0: number, x1: number, top: number, set: LiqSet, kind: ReturnType<typeof curveOf>, standing: () => LiqStanding | null, held: () => { levels: LiqLevels | null; taken: ReturnType<LiqSet['taken']> }): BandRegion => ({
      key: `${kind}|${set.view.group}`, x0, x1, top, solo: false, column: { key: `${kind}|${set.view.group}`, kind, group: set.view.group },
      read: () => said(set.state === 'ready' && set.levels ? standing() : null),
      big: w => { const { levels, taken } = held(), s = set.state === 'ready' ? standing() : null; return levels && s ? bigOnes(levels, taken, inCoins() ? levelsInCoins(levels) : levels, s, w) : null; },
      asOf: () => { const at = set.asOfs(); return kind === 'liq' ? at.liq : kind === 'both' ? Math.min(at.liq ?? Infinity, at.orders ?? Infinity) : at.orders; },
      largest: w => { const { levels, taken } = held(); return levels && set.state === 'ready' ? largestOne(levels, taken, inCoins() ? levelsInCoins(levels) : levels, w) : null; },
      // Liquidations and stops apart while the column adds them up (only the set's own drawing: the takes lane has none).
      parts: kind === 'both' ? () => { const ps = set.state === 'ready' ? set.partStandings() : null; return ps && { liq: said(ps.liq)!, stops: said(ps.stops)! }; } : undefined,
      // The group's take profits where its column draws them beside its curve (a dashed curve on a scale of its own, so never a column of their
      // own to select): 'off' where it draws none, 'none' where they cannot be had, null while they are being read.
      takes: kind === 'takes' ? undefined : () => {
        const st = src.takesStateOf(set.view);
        return st === 'off' ? 'off' : st === 'ready' ? said(src.takesStandingOf(set.view)) : st === 'unavailable' || st === 'missing' || st === 'other-coin' ? 'none' : null;
      },
    });
    const ofSet = (x0: number, x1: number, top: number, set: LiqSet): BandRegion => region(x0, x1, top, set, curveOf(set.view), () => set.standing(), () => ({ levels: set.levels, taken: set.taken() }));
    for (const l of painted?.lanes ?? []) out.push(ofSet(l.lane.x0, l.lane.x1, 0, l.set));
    if (painted?.takes) out.push(region(painted.takes.lane.x0, painted.takes.lane.x1, 0, src, 'takes', () => src.takesStanding(), () => ({ levels: src.takes, taken: src.takesTaken() })));
    const liqW = liqColumnW(state), bookW = profileColumnW(state);
    if (liqColumnShown(state) && liqW >= PROFILE_W) {
      if (this.#liqSubs) for (const sub of this.#liqSubs) out.push(ofSet(sub.x0, sub.x0 + sub.W, this.#liqHeadH, sub.set));
      else if (this.#liqDrawnSet?.state === 'ready') out.push(ofSet(pw, pw + liqW, this.#liqHeadH, this.#liqDrawnSet));
    }
    if (state.levels && bookW >= PROFILE_W) out.push({ key: 'book', x0: pw + liqW, x1: pw + liqW + bookW, top: this.#profileHeadH(false), solo: true, column: { key: 'book', kind: 'book', group: null }, read: (lo, hi) => this.#bookStanding(lo, hi), asOf: () => null });
    return out;
  }
  /** The book's resting orders as the levels' sums are kept (asks above the price in the 'short' array, bids below in 'long'), over a stretch and up to the price. */
  #bookStanding(lo: number, hi: number): BandRead | null {
    const state = this.store.state, frame = state.levels, price = this.#liqPrice(state);
    if (!frame || !(price > 0)) return null;
    const p0 = Math.min(lo, price), p1 = Math.max(hi, price), step = Math.max(niceStep(hi - lo, 100), niceStep(p1 - p0, 800)), ids = this.#enabledIds(), key = `${lo}|${hi}|${Math.floor(p0 / step)}|${Math.floor(p1 / step)}|${step}|${inCoins()}|${ids.join()}`;
    if (this.#bandBook?.frame === frame && this.#bandBook.key === key) return this.#bandBook.read;
    const g = groupLevels(this.kernels, frame, ids, step, p0, p1, inCoins());
    const sums = (rows: typeof g): LiqStanding => {
      const n = g.nBins, k = new Int32Array(n), long = new Float64Array(n + 1), short = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) { k[i] = g.bin0 + i; long[i + 1] = long[i]! + rows.totalBid[i]!; short[i + 1] = short[i]! + rows.totalAsk[i]!; }
      return { k, step, long, short };
    };
    const usd = sums(g), read = { usd, said: g.coins ? sums(g.coins) : usd };
    this.#bandBook = { frame, key, read };
    return read;
  }
  #selecting: { x: number; y: number; view: Bounds; travelled: boolean; menu: boolean } | null = null;
  /** A drag on a volume profile column: where it began and on which (it selects whole rows of the column, over the column's window). */
  #columnSelect: { y: number; side: Side; i: number } | null = null;
  /** Each column's point of control and value area over its window, and the answer and rows they were read from. */
  readonly #levelsMemo = new Map<ProfileMetric, { answer: ProfileAnswer; step: number; share: number; levels: ValueLevels | null }>();
  /** The traded-volume column's estimate from the candles, built once for the rows it came from and not oftener than `LOADED_COLUMN_MS` (a drag moves its window every frame). */
  #loadedCol: { rows: Map<number, number>; step: number; from: number; to: number; at: number; cost: number; answer: ProfileAnswer; split: boolean; markets: string; sources: string; anchored: boolean } | null = null;
  #loadedTimer = 0;
  /** What the column's window was worked out from the candles as, by what it depends on: one slot that replaces itself, so a drag cannot fill `#candleLevels` with windows nobody asks for twice. */
  #columnSlot: { key: string; value: { levels: ValueLevels; rows: Map<number, number>; buys: Map<number, number> | null; spot: boolean } | null } | null = null;
  /** The days, weeks or sessions the lines are drawn for, and what they were worked out for. */
  #vaWindows: { key: string; picks: ProfileWindow[][]; windows: ProfileWindow[] } | null = null;
  /** Each kind's calendar of windows for the lines, laid out once and picked from as the chart pans (`#linesWindows`). */
  readonly #linesCalendars = new Map<LineKind, LinesCalendar>();
  /** How old each window is among its own series by the calendar up to now (`#ageRanks`), for the fading of the lines and profiles, and the carries (`#carries`): each by what it was worked out for. */
  #aged: { lines: LineKind[]; profiles: LineKind | null; sessions: SessionDef[]; zone: string; tz: string; minute: number; ranks: Map<string, number> } | null = null;
  #carried: { lines: LineKind[]; sessions: SessionDef[]; source: string; keeps: number; zone: string; tz: string; minute: number; real: number; carries: Carry[] } | null = null;
  /** Levels of days, weeks or sessions worked out from candles, by window, bar size, rows and share; a window under way with the candles' version. */
  readonly #candleLevels = new Map<string, { levels: ValueLevels; rows: Map<number, number>; buys: Map<number, number> | null; spot: boolean } | null>();
  /** When each past point of control was first traded at again (`#touchedAfter`), by window, price and the candles read. */
  readonly #touched = new Map<string, number | null>();
  /** Each on-chart profile's rows on the display grid, by what they were grouped from (an answer, or a candle estimate), kept while it is. */
  /** Each period profile's rows on its grid (dollars, which lay it out) and, in coins (app/units.ts), what they print (`coins`). */
  readonly #profileRows = new WeakMap<object, { row: number; rows: Map<number, [number, number]>; coins: Map<number, [number, number]> | null; max: number; median: number; total: number }>();
  /** The period profiles drawn in the last frame, for the pointer: where each begins, its rows and scale, and what its box says of it. */
  #profileHits: ProfileHit[] = [];
  /** The volume strip's recorded rows (kept while what they come from is), and what it drew last frame, for the pointer. */
  #stripRows: { key: string; rows: TimeRows } | null = null;
  /** The chart's candles with the exchange's before them (`withEarlier`), kept while both are the same. */
  #stripCandles: { drawn: readonly CandleRow[]; own: ReadonlyMap<number, CandleRow>; rows: readonly CandleRow[] } | null = null;
  /** The strip's Highlights, worked out again only when its bars' figures or the options change. */
  readonly #stripHighlights = new StripHighlightMemo();
  readonly #takerRows = new TakerRows();
  /** The exchange's candles of the strip's longer timeframe (`stripTimeframe`): its own reader, so the Bar stats' at the chart's are not read again each frame. */
  readonly #coarseTaker = new TakerRows();
  /** The strip's candles of its longer timeframe (`coarseCandles`), kept while what they come from is the same. */
  #coarseCandles: { drawn: readonly CandleRow[]; exchange: ReadonlyMap<number, CandleRow> | null; tf: number; rows: readonly CandleRow[]; own: ReadonlyMap<number, CandleRow> } | null = null;
  /** The candles drawn while zoomed out (`zoomedRows`), and what they were made from. */
  #zoomed: { drawn: readonly CandleRow[]; chart: number; answer: PriceHistoryAnswer | null; tf: number; cut: number; forming: number; rows: CandleRow[] } | null = null;
  #strip: StripState | null = null;
  /** Where the Volume bars along the foot begin as last drawn, null where there are none. */
  get volumeTop(): number | null { return this.#strip?.top ?? null; }
  /** The market orders of the strip's candles pointed at (the footprint's statistics of the strip's markets, read on hover). */
  #orders = new StripOrderCache();
  /** The volume profile's tags on the price axis, placed with the key levels' and the VWAP's. */
  #valueTags: KeyTag[] = [];
  /** The names put at the lines' right ends this frame (Volume profile, key levels, VWAP). */
  readonly #labels = new LabelBoard();
  /** The TPO on the map (tpo/layer.ts), made on first use (the hub is a constructor parameter). */
  #tpoLayer: TpoLayer | null = null;
  get #tpo(): TpoLayer { return this.#tpoLayer ??= new TpoLayer(this.hub, () => this.invalidate()); }
  /** What the TPO is given each frame. */
  #tpoFrame(state: AppState): TpoFrame {
    return { state, view: this.view, pw: this.plotW, ph: this.plotH, edge: this.#plotEnd(this.plotW), now: pageNow(), replay: replaying(), peerIds: state.tpo.hollow && state.tpo.source === 'chart' ? flowIds(state, this.hub.flow.ids) : [], nameOf: w => this.#windowName(state, w) };
  }
  /**
   * The small box last drawn for a finger's pinned crosshair that ends by saying a tap opens the map's menu (a touch screen's right click), where
   * it stands (plot coordinates) and the moment and price it is about. Worked out again each time the pointer's layer is drawn, so it is never
   * older than the box on the screen.
   */
  #touchBox: { rect: InfoRect; t: number; price: number } | null = null;
  /**
   * A TPO block's rows for the map's menu (ids `tpo:…`): split its window there, merge the window with the one before or after, fold or lay out,
   * undo this coin's edits; and what a choice of one does.
   */
  #tpoRows(hit: NonNullable<ReturnType<TpoLayer['hit']>>): { items: MenuItem[]; select(id: string): void } {
    const state = this.store.state, s = state.tpo, prof = hit.profile, b = prof.blocks.find(x => x.k === hit.k);
    const scope = editScope(currentCoin().coin, s.period, blockMsOf(s)), windows = this.#tpo.windows(this.#tpoFrame(state));
    const w = windows.find(x => x.key === prof.key), range = !w || w.base === 'range';
    // Merges join windows that touch (overlapping sessions never do); a Range's composite is no window to edit.
    const before = range ? undefined : windows.find(x => x !== w && x.base !== 'range' && x.to === w!.from);
    const after = range ? undefined : windows.find(x => x !== w && x.base !== 'range' && x.from === w!.to);
    const items: MenuItem[] = [
      { id: 'tpo:split', label: b && !hit.compact ? t('Split the window at {time}', { time: clock(b.t) }) : t('Split the window here'), disabled: range || hit.compact || !b || b.t <= prof.from },
      { id: 'tpo:prev', label: t('Merge with the window before'), disabled: !before },
      { id: 'tpo:next', label: t('Merge with the window after'), disabled: !after },
      { id: 'tpo:fold', label: s.unfold ? t('Fold into profiles') : t('Lay out in time') },
      { id: 'tpo:reset', label: t('Undo splits and merges'), disabled: !(s.splits[scope]?.length || s.merges[scope]?.length) },
    ];
    // A merge where a window was cut takes the cut back; otherwise it joins the later window, from its start, to the one before it.
    const join = (later: { from: number; base: string }): void => {
      const now = this.store.state.tpo, cut = `${later.from}@${later.base}`;
      this.store.set({ tpo: now.splits[scope]?.includes(cut) ? withEdits(now, 'splits', scope, l => l.filter(x => x !== cut)) : withEdits(now, 'merges', scope, l => [...l, later.base]) });
    };
    const select = (id: string): void => {
      const now = this.store.state.tpo;
      // The coin, kind of window or block length changed while the menu was open: its choices were about windows no longer drawn.
      if (editScope(currentCoin().coin, now.period, blockMsOf(now)) !== scope) return;
      if (id === 'split' && b && w && !range) {
        // The calendar window the moment falls in (a merged window holds several): a cut at one's start takes that merge back.
        const member = w.spans.find(x => b.t >= x.from && b.t < x.to);
        if (!member) return;
        if (member.from === b.t && now.merges[scope]?.includes(member.key)) this.store.set({ tpo: withEdits(now, 'merges', scope, l => l.filter(x => x !== member.key)) });
        else this.store.set({ tpo: withEdits(now, 'splits', scope, l => [...l, `${b.t}@${member.key}`]) });
      }
      else if (id === 'prev' && w && before) join(w);
      else if (id === 'next' && after) join(after);
      else if (id === 'fold') this.store.set({ tpo: { ...now, unfold: !now.unfold } });
      else if (id === 'reset') { const { [scope]: _s, ...splits } = now.splits, { [scope]: _m, ...merges } = now.merges; this.store.set({ tpo: { ...now, splits, merges } }); }
    };
    return { items, select };
  }
  /** For the TPO panel: Auto's row size, whose candles, the block's minutes. */
  tpoInfo(): TpoInfo { return this.#tpo.info(this.#tpoFrame(this.store.state)); }
  /** Whether the Volume profile draws lines of the TPO's windows, which then follow the TPO's levels (one set of lines, never two). */
  #tpoLinesElsewhere(state: AppState): boolean {
    const s = state.traded;
    return state.tpo.on && state.tpo.lines && state.show.traded && (s.poc || s.va) && s.lines.includes(state.tpo.period);
  }
  /** The key levels' market and zone, how far back their candles are needed, and their lines, each kept until what it depends on changes. */
  #keyContext: { key: string; target: HistoryTarget | null; zone: string; barMs: number } | null = null;
  #keyFrom: { key: string; from: number } | null = null;
  #keyLines: { key: string; lines: KeyLine[] } | null = null;
  /** The VWAP's plan (sessions, anchors, bar sizes) and its lines, kept until what they depend on changes; its tags this frame. */
  #vwapPlanned: { key: string; plan: VwapPlan } | null = null;
  /** What the rolling windows' histories reach, as the VWAP panel says it (`onRollingReach` when it changes). */
  #rollingReachKey = '';
  #vwapDrawn: { key: string; lines: VwapLine[] } | null = null;
  #rollingDrawn: { key: string; lines: VwapLine[] } | null = null;
  /** The markets the VWAP lines read (`vwapTargets`), kept until the source, the choices, the chart's market or the coin change. */
  #vwapMarketsHeld: { key: string; targets: HistoryTarget[] } | null = null;
  /** One market's bars as the VWAP reads them, by the history's bars they were made from (a history's bars are a new list when they change). */
  #vwapBarsOf = new WeakMap<readonly CandleRow[], VwapBar[]>();
  #vwapTags: KeyTag[] = [];
  /** A click on the map while an anchor is being placed (set by the page): the time clicked. */
  onAnchor: ((t: number) => void) | null = null;
  /** A click on the map while the profile anchor is being placed (set by the page): the time clicked. */
  onProfileAnchor: ((t: number) => void) | null = null;
  /** A tap on a touch screen while an anchor is being placed (set by the page): where it would go, shown before it is put there. */
  onAnchorPreview: ((t: number) => void) | null = null;
  /** Told when the anchored window is taken again, so an open Volume profile panel says when (set by the page). */
  onAnchoredWindow: () => void = () => {};
  /** The anchored window held between its updates, a request to take it again now, and the timer that redraws when it is due. */
  #anchorSnap: AnchorSnapshot | null = null;
  #anchorForce = false;
  /** Update now pressed in a replay: the window's question asked again (its bounds are the moment shown's, not a snapshot's). */
  #replayRev = 0;
  #anchorTimer = 0;
  /** Whether a rolling window's history reaches a whole window changed (set by the page): the VWAP panel says which have no line. */
  onRollingReach: () => void = () => {};
  /** A click on the header of the profile along the top (set by the page): its settings, in the Volume profile panel. */
  onTopProfile: () => void = () => {};
  /** A double click on the plot (set by the page): the map maximized to the whole screen, or the panels given back; false when that changes nothing (nothing to fold away). */
  onMaximize: () => boolean = () => false;
  /** What last pressed on the map (a mouse, a pen, a finger): a finger's double tap does not maximize. */
  #lastPointer = '';
  /** What of the profiles has no room changed (a resize, a taller legend): the open panel says it again. */
  onArrangedChange: () => void = () => {};
  #hiddenKey = '';
  /** The tags the key levels want on the price axis this frame. */
  #keyTags: KeyTag[] = [];
  #touchSelect: { start: Pt; at: Pt } | null = null;
  /**
   * Right-button drag: zoom about the press point, from the view as it was at press time; `moved` once it has zoomed, `travelled` once it has gone
   * `DRAG_MIN_PX` from the press (for good: one that comes back is still a zoom, and opens no menu).
   */
  #zoomDrag: { x: number; y: number; view: Bounds; moved: boolean; travelled: boolean } | null = null;
  #wasLoaded = false;
  #footprint = new FootprintData();
  readonly #signals = new SignalHost(); // RTB: footprint signals frame and fine load
  /** The Flow history's bars: their statistics and minutes alone, without rows (FootprintData `sumsOnly`), loaded apart from the footprint's. */
  #sizes = new FootprintData(true);
  /**
   * The Bar stats' bars without rows (2026-11-25): their dollars, statistics, minutes and the table's size lines, over the table's window, for
   * every statistic that reads no price row (`StatDef.reads`). A week of thirteen markets is one answer of a tenth of a second where the rows
   * took some twenty (24 answers and 11 s for three days of 15m candles on the local recording, Research_Findings.md).
   */
  #statSums = new FootprintData(true);
  /** The footprint's imbalance marks, worked out once a load (or when the options change). */
  #footprintMarks = new FootprintMarks();
  /** The stacked-imbalance zones and naked points of control running on from closed candles. */
  #footprintRuns = new FootprintRuns();
  /** Rejected aggressive buying and selling on closed candles, decided once per candle on a row step that does not depend on the zoom. */
  #traps = new TrapData();
  /** The pulsing layer: a canvas of its own above the overlay, redrawn a few times a second only while a trap is in view. */
  readonly #pulse = document.createElement('canvas');
  #pulseRects: { x: number; y: number; w: number; h: number; active: boolean }[] = [];
  #pulseFrame = 0; #pulseDrawn = 0;
  #lod = new FootprintLod();
  #lodFrame: LodFrame = { barAlpha: 0, sellBuyAlpha: 0, needsFrame: false, heatmapOpacity: 1, narrowing: 0 };
  /** The bands along the top of the map (measures/): the columns' measures added up by time, under the legend. */
  readonly #bands = new TopBands();
  /** Where the profiles went this frame (traded/arrange.ts), and the small tags that say how many had no room, for the pointer. */
  #arranged: Arranged = { right: [], left: [], top: [], hidden: [] };
  #hiddenTags: { x: number; y: number; w: number; h: number }[] = [];
  #volume: VolumeAnalysis | null = null;
  /** Absorption icons drawn in the last frame (centre, size, the marks they stand for), for hover. */
  #absorptionIcons: { x: number; y: number; s: number; marks: AbsorptionMark[]; usd: number }[] = [];
  /** The squares last worked out, for the view they were worked out at (see #paintAbsorption). */
  /** The squares as last laid out: for the book's `version` and the view `view` (`key` both), from `marks` (the marks in view, largest first). */
  #absorptionLayout: { key: string; view: string; marks: readonly AbsorptionMark[]; t0: number; shown: MarkIcon[] } | null = null;
  /** The thresholds of the last frame, kept while nothing they depend on changed (the book, the settings, the minute, the venues). */
  #absorptionKey = ''; #absorptionThresholds: Map<string, number | null> = new Map();
  /** Bubbles drawn in the last frame, for hover. */
  #bubbles: { x: number; y: number; r: number; print: Print }[] = [];
  /** The trades' bubbles as last drawn, in the plot's px. */
  get bubblesDrawn(): readonly { x: number; y: number; r: number; print: Print }[] { return this.#bubbles; }
  /** Where the Live button stands, in the plot's px; null while it is away. */
  get liveArea(): { x0: number; x1: number; y0: number; y1: number } | null {
    const b = this.#liveButton;
    if (b.hidden || !b.offsetWidth) return null;
    const x0 = b.offsetLeft - this.#left, y0 = b.offsetTop;
    return { x0, x1: x0 + b.offsetWidth, y0, y1: y0 + b.offsetHeight };
  }
  /** The liquidations drawn this frame (half-diagonal `r`), for the pointer. */
  #diamonds: { x: number; y: number; r: number; liq: Liquidation }[] = [];
  /** The raster drawn: in coins where `coins` says so (app/units.ts), with a dollar in its units (`floor`, heatmap/coins.ts `rasterFloor`). */
  #grid: { data: Float32Array; w: number; h: number; bounds: Bounds; coins: boolean; floor: number } | null = null;
  /** Precomputed ramp score of `#grid` (null for Classic), kept alongside `#grid` for preview snapshot/restore and 2D swaps. */
  #score: Float32Array | null = null;
  /** Per-group legend windows in dollars returned by the last non-classic raster, and which scale produced them. */
  #groups: RasterGroup[] | null = null;
  #groupsScale: HeatScale = 'classic';
  /** A row of the Colour scale list pointed at (or focused with the keyboard), drawn without writing to the store; null at rest. */
  #previewScale: HeatScale | null = null;
  /** Committed state saved when a colour-scale preview begins, put back on `previewScale(null)` and dropped on commit. */
  #previewSnapshot: ScalePreviewSnapshot | null = null;
  /** Latest raster per scale for the current view (at most three entries) for instant hover swaps. */
  readonly #scaleCache = new Map<HeatScale, ScaleCacheEntry>();
  /** True while background warming of uncached scales is active (Heatmap panel open or scale select hovered/focused). */
  #scaleWarming = false;
  /** Frees non-drawn cached scales after a minute without a preview or warm trigger, unless the Heatmap panel holds them. */
  #scaleIdleTimer = 0;
  /** True while the Heatmap panel is open: its scales stay warm however long it is read before a row is pointed at. */
  #scaleHeld = false;
  /** Key of the LUT currently installed on `gl` (`dark|shifted`), so theme or scale changes update it once. */
  #lutKey = '';
  /** The raster as the walls are read from it (the type of `#grid`). */
  get grid(): { data: Float32Array; w: number; h: number; bounds: Bounds; coins: boolean; floor: number } | null { return this.#grid; }
  /**
   * What the recording holds in the cell under the pointer, and in the pinned cell: the worker's answer for each (`CellSlot`: never another cell's,
   * asked again when a new picture is held), apart, so the two never ask each other's again.
   */
  #cellAnswer = new CellSlot<CellAnswer>();
  #pinAnswer = new CellSlot<CellAnswer>();
  /** Bumped whenever another picture is held (`#grid`): the cells are asked about again, and the cards built again. */
  #gridGen = 0;
  /** Where the pointer came to rest on the heat, since when, and when its card first showed (heatmap/rest-card.ts; NaN until it does). */
  #rest: { t: number; price: number; x: number; y: number; since: number; shown: number } | null = null;
  /**
   * The cell a click pinned the card of (mouse and pen only), in the map's own coordinates, and when; what was pinned before the click, so the
   * double click it may begin puts it back; where the last frame drew it (its close key apart); and where the last frame found the pointer on a
   * heat cell whose card a click can pin (`#paintCrosshair`), which is what a click pins, after everything else that takes a press has declined.
   */
  #cardPin: CardPin | null = null;
  #pinBefore: { pin: CardPin | null; at: number } | null = null;
  #pinRect: { card: InfoRect; close: InfoRect } | null = null;
  #heatBoxAt: { x: number; y: number } | null = null;
  /** The last card built for the pointer's rest and for the pin, kept while nothing they are made of changed. */
  #cardMemo = new Map<'hover' | 'pin', { key: string; answer: CellAnswer | null; card: RestCard }>();
  /** Where a finger pinned the crosshair (the map's own coordinates), and the gesture in progress. */
  #pin: Pt | null = null;
  /** The corner of the legend plate as the last frame drew it, so what stands under the legend (the levels' note, the bands, the drawing tools, the stripe's captions) can keep clear of it. */
  #legendBox = { right: 340, bottom: 42 };
  /** The legend's depth row as last worked out, by what changes it (`#depthRow`). */
  #depthHeld: { key: string; lines: readonly string[]; width: number } | null = null;
  #panKind: 'map' | 'price' | 'time' | null = null;
  #axisDrag: { view: Bounds; x: number; y: number } | null = null;
  /** A pinch: the view and the time and price under the fingers' midpoint when it began, and how far the pan had moved the map before it. */
  #pinch: { view: Bounds; t: number; p: number; dx: number; dy: number } | null = null;
  /** A mouse drag on the price scale: the view when it began, where the pointer was, the price it holds still, and `moved` once it has zoomed. */
  #scaleDrag: { y: number; view: Bounds; hold: number; moved: boolean } | null = null;
  #fling = 0;
  /**
   * The trade dust (tape/gl.ts): every market order since the page opened, on a canvas of its own between the heatmap and the overlay, so
   * candles, bubbles and lines stay above it; null until first shown, and for good where the card cannot draw it. Arrivals redraw this
   * canvas alone (`tapeArrived`), never the overlay; its accent animates only while one is fading.
   */
  #dustCanvas = document.createElement('canvas');
  #dust: TapeGL | null = null; #dustFailed = false; #dustFrame = 0; #dustDrawn = 0;
  /** The price lines through the dust, by pixel column (tape/trace.ts), and the dashed part before them, kept until what it is read from changes. */
  #trace = new TraceIndex();
  #secondsRuns: { key: string; runs: number[][] } | null = null;

  constructor(host: HTMLElement, private store: Store, private hub: Hub, private kernels: Kernels) {
    watchArchiveNotice(hub.source, () => this.invalidate()); // RTB: repaint when manifest coverage changes.
    this.root.className = 'pane heat';
    this.#pulse.className = 'pulse';
    this.#dustCanvas.className = 'dust';
    liveCanvas(this.#dustCanvas, () => { if (!this.#suspended) this.#drawDust(); });
    sharpens({ resize: () => this.#sizeCanvases(), paint: () => { if (!this.#suspended && !this.root.hidden) this.#render(); } });
    this.#drawEdit.className = 'draw-edit'; this.#drawEdit.setAttribute('data-no-capture', '');
    this.#hoverCanvas.className = 'hover';
    this.#liveButton.hidden = true; this.#liveButton.dataset.shortcut = 'now';
    this.#liveButton.addEventListener('click', () => this.jumpToNow());
    new ResizeObserver(() => {
      const end = this.#layerKey.offsetWidth ? 8 + this.#layerKey.offsetWidth : 0;
      if (end !== this.#layerKeyEnd) { this.#layerKeyEnd = end; this.invalidate(); }
    }).observe(this.#layerKey);
    // The first Depth pane on Levels, brought back where it was closed beside a copy (depth-copies.ts), so the history is seen at once.
    this.#liqHistory.addEventListener('click', () => this.store.set({ show: { ...this.store.state.show, depth: true }, depthSource: 'liq', depthFirst: true }));
    // The Liquidations layer redraws as the history's answers land (the page lives as long as this pane).
    onLiqHistory(() => { if (this.store.state.layer === 'liquidation') this.invalidate(); });
    for (const button of [this.#liqKind, this.#liqPhone]) {
      button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
      // Where the column is too narrow to split, the control says it draws one series, and what (Sol, review 2026-11-27).
      button.addEventListener('click', () => {
        toggleLevels(button, this.store, { oneSeries: () => {
          // What the column draws instead of the split chosen, said: one series without room for any split, the groups added up without room
          // for side by side (2026-12-03); null while it draws the split chosen, as a compact map's lanes do.
          const pair = liveSplit(this.store.state.liqLevels), drawn = drawnSplit(this.store.state);
          return !pair || COMPACT ? null : !drawn ? narrowFor(pair) : pairKey(drawn) !== pairKey(pair) ? narrowFor(pair, drawn) : null;
        }, depthFrom: null });
      });
    }
    // The pointer's layer right after the overlay: over it and under what is stacked over it, as when it was drawn into the overlay.
    this.#liqLock.addEventListener('click', () => { togglePlus(this.#liqLock); });
    this.root.append(this.#glCanvas, this.#dustCanvas, this.#pulse, this.#drawEdit, this.overlay, this.#hoverCanvas, this.#liveButton, this.#layerKey, this.#liqKind, this.#liqPhone, this.#liqHistory, this.#liqLock, this.#liqWho, this.#said, this.#tableTools);
    this.#bindTableTools();
    host.append(this.root);
    // WebGL2, or a 2D canvas where the browser gives none; the 2D picture may need a fresh element in the canvas's place, so the pane takes the renderer's.
    this.gl = heatRenderer(this.#glCanvas);
    this.#glCanvas = this.gl.canvas;
    this.gl.onFailed = () => this.#fallbackTo2D();
    // A 2D picture the browser discarded comes back empty: draw it again at once rather than at the next change (review r14).
    this.#glCanvas.addEventListener('contextrestored', () => this.invalidate());
    this.#ctx = this.overlay.getContext('2d')!;
    this.#hoverCtx = this.#hoverCanvas.getContext('2d')!;
    this.#drawEditCtx = this.#drawEdit.getContext('2d')!;
    new ResizeObserver(() => this.#resize()).observe(this.root);
    this.hub.onRaster = result => this.#onRaster(result);
    this.hub.onColumns = () => { this.#dataVersion++; this.invalidate(); };
    this.#bindInput();
    window.setInterval(() => { this.hub.invalidateColumns(); this.invalidate(); }, 30_000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.hub.priceHistory.stop(); else this.invalidate(); });
  }

  #glRetryTimer: ReturnType<typeof setTimeout> | null = null;
  #fallbackTo2D(): void {
    if (this.#glRetryTimer !== null) { clearTimeout(this.#glRetryTimer); this.#glRetryTimer = null; }
    if (this.gl instanceof HeatCanvas) return;
    const target = this.#glCanvas.cloneNode(false) as HTMLCanvasElement;
    this.#glCanvas.replaceWith(target);
    this.#glCanvas = target;
    this.gl = new HeatCanvas(target, 'failed');
    this.#glCanvas.addEventListener('contextrestored', () => this.invalidate());
    this.#lutKey = '';
    this.gl.resize(this.plotW, this.plotH, isCoarse() ? Math.min(this.#dpr, 2) : this.#dpr);
    this.#syncLut();
    if (this.#grid) this.gl.upload(this.#grid.data, this.#grid.w, this.#grid.h, this.#grid.bounds, this.#score);
    this.onGraphicsFailed();
    this.invalidate();
  }

  /** The heat map key as the page stands: the half of the layer drawn is lit, whoever chose it. */
  #syncLayerKey(state: AppState): void {
    if (this.#layerKey.dataset.layer === state.layer) return;
    this.#layerKey.dataset.layer = state.layer;
    for (const half of this.#layerKey.children as Iterable<Element> as Iterable<HTMLElement>) {
      const on = half.dataset.layer === state.layer;
      half.dataset.state = on ? 'on' : 'off'; half.setAttribute('aria-pressed', String(on));
    }
  }

  /** Where the plot starts in the pane: after the columns left of the map. The overlay draws in the plot's coordinates, those columns at negative x. */
  get #left(): number { return leftGutter(this.store.state); }
  /** The width from the plot's left edge to the pane's right edge: what everything drawn right of the plot (the columns, the axis) measures from. */
  get #w(): number { return Math.max(1, this.#paneW - this.#left); }
  get plotW(): number { return Math.max(1, this.#w - gutter(this.store.state)); }
  get plotH(): number { return Math.max(1, this.#h - TIME_H); }
  setPalette(name: string): void {
    this.#palette = paletteOf(name);
    // A theme brings its frame and so its type: the column's button is fitted again at the next drawing.
    this.#liqKindFit = '';
    this.#radius = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--radius')) || 0;
    this.#syncLut(); this.invalidate();
  }
  /** The colour scale we want drawn right now (preview if active, else committed; Classic under Sides). */
  #targetScale(state: AppState): HeatScale { return state.heat.style === 'size' ? (this.#previewScale ?? state.heat.scale) : 'classic'; }
  /** The colour scale currently drawn on the map (matches `#grid` once loaded so LUT, legend and pixels switch together). */
  get drawnScale(): HeatScale {
    const state = this.store.state;
    if (state.heat.style !== 'size') return 'classic';
    return this.#grid ? this.#groupsScale : this.#targetScale(state);
  }
  #syncLut(): void {
    const heat = this.store.state.heat, shifted = heat.style === 'size' && this.drawnScale === 'walls';
    const key = `${this.#palette.dark ? 1 : 0}|${shifted ? 1 : 0}`;
    if (key === this.#lutKey) return;
    this.#lutKey = key;
    this.gl.setLut(buildLut(this.#palette.dark, shifted));
  }

  /** Executions per candle for the bar-stats strip (loaded only while the footprint is on). */
  get footprintData(): FootprintData { return this.#footprint; }
  /** The Flow history's bars, without rows (`#sizes`). */
  get sizesData(): FootprintData { return this.#sizes; }
  /** The source has more than it answered (a membership's older history, archive/chart-history.ts): the bars are asked for again. */
  olderChanged(): void { for (const bars of [this.#footprint, this.#sizes, this.#statSums, this.#signals.fine]) bars.forget(); this.invalidate(); } // RTB: also forget the fine exhaustion load
  /** Hours of the recorded history over [from, to) came in late: their bars are asked for again, and drawn as held until then. */
  lateHours(from: number, to: number): void { for (const bars of [this.#footprint, this.#sizes, this.#statSums, this.#signals.fine]) bars.again(from, to); this.invalidate(); } // RTB: also re-read the fine exhaustion load
  /** The Bar stats' bars without rows (`#statSums`). */
  get statSums(): FootprintData { return this.#statSums; }
  /**
   * Whether the Bar stats table reads the footprint's bars with rows: a statistic shown reads rows or their markets, or reads the bars'
   * dollars from a source whose bars without rows carry none, or is a running sum in coins from each day's start (`readsRows`). Otherwise it
   * reads `#statSums` alone and no row is loaded for it.
   */
  statsReadRows(state: AppState): boolean {
    if (!paneOn(state, 'stats')) return false;
    const totals = this.#statSums.totals, coinRun = coinRunOf(inCoins(), state.barStatOptions, this.#statSums.coins);
    return enabledStats(statsShown(state)).some(def => readsRows(def, totals, coinRun));
  }

  /**
   * The window currently mapped onto the colour ramp: under Classic (or Sides), the percentile baseline shifted by the contrast slider;
   * under Spot and perps apart or Walls, the spot group's window when spot is drawn else the perp group's, in the page's units (app/units.ts).
   */
  get window(): { lo: number; hi: number; coins: boolean } {
    const coins = inCoins(), { heat } = this.store.state;
    if (heat.style === 'size' && this.#groups?.length && this.#groupsScale !== 'classic') {
      const g = this.#groups.find(item => item.kind === 'spot') ?? this.#groups[0]!;
      const base = this.#groupsScale === 'apart' ? colourWindow(g, heat.contrast, 1) : { lo: g.lo, hi: g.hi };
      const mid = (this.view.p0 + this.view.p1) / 2;
      if (coins && mid > 0) return { lo: base.lo / mid, hi: base.hi / mid, coins: true };
      return { lo: base.lo, hi: base.hi, coins: false };
    }
    return this.#windowIn(coins);
  }

  /**
   * The baseline in the page's units: the one held, put into them (`baselineInUnits`, at the view's middle price, its timers kept) the first
   * time anything reads it after the units are switched (the legend reads the window at once, the next frame before it asks for a raster). So a
   * switch never takes a new window, and a first raster in the new units that holds nothing leaves no baseline in the units the page left.
   */
  #baselineNow(): Baseline | null {
    const b = this.#baseline;
    // Held in the page's units (in dollars always): as it is, with no work (review 4).
    if (!b || (b.coins === true) === inCoins()) return b;
    const v = this.view, held = heldInUnits({ baseline: b, outgoing: this.#outgoing }, inCoins(), (v.p0 + v.p1) / 2);
    this.#baseline = held.baseline; this.#outgoing = held.outgoing;
    return this.#baseline;
  }

  /**
   * The colour window in coins (`coins`) or dollars: the page's, or that of a grid still drawn in the units the page has just left, until its
   * raster in the new units comes: the baseline it had then (`#outgoing`), so the picture neither flashes nor drifts as the map pans meanwhile.
   */
  #windowIn(coins: boolean): { lo: number; hi: number; coins: boolean } {
    const v = this.view, held = this.#baselineNow();
    const b = !held || (held.coins === true) === coins ? held : baselineFor({ baseline: held, outgoing: this.#outgoing }, coins, (v.p0 + v.p1) / 2);
    // The window `colourWindow` makes, told which units it is in (one object, as before the units).
    const w = colourWindow(b, this.store.state.heat.contrast, b?.floor ?? rasterFloor(coins, v.p0, v.p1)) as { lo: number; hi: number; coins: boolean };
    w.coins = b ? b.coins === true : coins;
    return w;
  }

  /** The colour window after a raster in coins (`coins`) or dollars, with a dollar in its units `floor` (heatmap/coins.ts). */
  #updateBaseline(coins: boolean, floor: number, stats: { p15: number; p96: number } = this.stats, now = performance.now()): void {
    if (!(stats.p96 > 0)) return;
    this.#baseline = nextBaseline(this.#baselineNow(), stats, { auto: this.store.state.heat.auto, force: this.#forceBaseline, spanP: this.view.p1 - this.view.p0, now, coins, floor });
    this.#forceBaseline = false;
  }
  invalidate(): void { this.#dirty = true; this.#schedule(); }
  /**
   * The pointer moved (here or over another pane), nothing else: the next frame draws the pointer's layer alone, or the whole map where what
   * the overlay draws of the pointer changed (`#hoverKey`: the strip's bar, the bubbles' venue, the columns' mirrors under it).
   */
  invalidateHover(): void { this.#hoverDirty = true; this.#schedule(); }
  #schedule(): void { if (!this.#suspended) paneFrames.request(this.#job); }
  /**
   * Its drawing in the turns it shares with the book and the panes under it (pane-frames.ts): the lead, drawn first in the frame it asks for
   * whatever the budget; the book and the panes draw after it where the frame still has room.
   */
  readonly #job: PaneJob = {
    lead: true, first: () => false,
    run: () => { if (this.#dirty || this.#hoverKey(this.store.state) !== this.#hoverKeyDrawn) this.#render(); else if (this.#hoverDirty) this.#renderHover(); },
  };
  /**
   * What the overlay draws of the pointer, as a key: the volume strip's bar under it, the venue whose bubbles step forward, the top bands'
   * framed buckets, the profile's, liquidation column's and traded column's mirrors (which follow it to the pixel), and a finger's pin.
   * The rest of the pointer (the crosshair, its box, the legend's candle) is the pointer's layer. The drawings say themselves when their
   * hover changes (`redraw`).
   */
  #hoverKey(state: AppState): string {
    const hv = state.hover, pw = this.plotW, ph = this.plotH, profile = this.#profileHover, traded = this.#tradedHover;
    const x = hv ? this.view.xOf(hv.t, pw) : NaN, y = hv && hv.source === 'heat' && hv.price !== null ? this.view.yOf(hv.price, ph) : NaN;
    // As the strip judges its bar (`#paintVolume`): only a pointer of this map, inside the strip's rows.
    const strip = state.show.volume && Number.isFinite(y) ? this.#stripAt(x, y, ph, pw) : -1;
    const focus = state.show.bubbles && this.#dim === 1 ? this.#bubbleFocus(state, pw, ph) ?? '' : '';
    const pin = hv?.touch ? `${x},${y}` : '';
    const bands = this.#bands.hoverKey(state, { view: this.view, ph });
    // On a split liquidation column Mirror reads the sub-column under the pointer (`#paintLiqSplit`): a move across the divider at one height
    // changes what the overlay draws (Sol, review 2026-11-19).
    const drawnCols = profile?.column === 'liq' && profile.x !== undefined ? drawnSplit(state)?.cols.length ?? 0 : 0;
    const side = drawnCols > 0 ? `,${subIndexAt(profile!.x!, pw, liqColumnW(state), drawnCols)}` : '';
    // A circle of the take profits' curve has a card of its own: a move onto one or off it at one height changes it too.
    const circle = this.#takeCircleAt(), on = circle ? `,${circle.mark.side}${circle.mark.band}` : '';
    return `${strip}|${focus}|${pin}|${bands}|${profile ? `${profile.column},${profile.y}${side}${on}` : ''}|${traded ? `${traded.side},${traded.i},${traded.y}` : ''}`;
  }
  /**
   * Covered by a view of its own (the phone's Candle tab): nothing is drawn, the dust included, until it shows again, when it draws at once.
   * A covered map drew at 1 x 1 px every frame, and its dust some 55 times a second (measured 2026-10-16).
   */
  #suspended = false;
  setSuspended(on: boolean): void {
    if (on === this.#suspended) return;
    this.#suspended = on;
    if (on) this.hub.priceHistory.stop();
    if (on && this.#pulseFrame) { cancelAnimationFrame(this.#pulseFrame); this.#pulseFrame = 0; }
    if (!on) this.invalidate();
  }
  dataChanged(): void { this.#dataVersion++; this.invalidate(); }

  #resize(): void {
    this.#sizeCanvases();
    this.#rasteredKey = ''; this.onView(); this.invalidate();
  }
  /**
   * The overlay's canvases, the heatmap's and the dust's, sized for the pane at `pixelRatio()`. A sharp picture sizes them alone (pixel-ratio.ts):
   * the heatmap's raster is in CSS pixels and the view has not moved, so nothing is asked for again.
   */
  #sizeCanvases(): void {
    const rect = this.root.getBoundingClientRect();
    this.#paneW = Math.max(1, Math.floor(rect.width)); this.#h = Math.max(1, Math.floor(rect.height)); this.#dpr = pixelRatio();
    // A narrow map (a phone, or half of a landscape one) gives the axis and the profile less room, so the plot keeps most of it.
    setCompactGutters(this.#paneW < COMPACT_PANE, this.#paneW);
    // As many pixels as the screen gives the box, or the whole picture is drawn scaled by one and every thin line in it is blurred.
    this.overlay.width = deviceLength(rect.left, this.#paneW, this.#dpr); this.overlay.height = deviceLength(rect.top, this.#h, this.#dpr);
    this.overlay.style.width = `${this.#paneW}px`; this.overlay.style.height = `${this.#h}px`;
    this.#pulse.width = this.overlay.width; this.#pulse.height = this.overlay.height;
    this.#pulse.style.width = this.overlay.style.width; this.#pulse.style.height = this.overlay.style.height;
    this.#drawEdit.width = this.overlay.width; this.#drawEdit.height = this.overlay.height;
    this.#drawEdit.style.width = this.overlay.style.width; this.#drawEdit.style.height = this.overlay.style.height;
    this.#hoverCanvas.width = this.overlay.width; this.#hoverCanvas.height = this.overlay.height;
    this.#hoverCanvas.style.width = this.overlay.style.width; this.#hoverCanvas.style.height = this.overlay.style.height;
    this.#positionGl();
  }
  #positionGl(): void {
    // The heatmap and the dust start where the plot does: after the columns left of the map.
    const left = `${this.#left}px`;
    if (this.#glCanvas.style.left !== left) { this.#glCanvas.style.left = left; this.#dustCanvas.style.left = left; }
    this.#glCanvas.style.width = `${this.plotW}px`; this.#glCanvas.style.height = `${this.plotH}px`;
    // The heatmap is blocks of colour, so a finger's screen (3 device pixels to a CSS pixel) gains nothing from filling every one of them; the browser scales a 2x canvas up.
    this.gl.resize(this.plotW, this.plotH, isCoarse() ? Math.min(this.#dpr, 2) : this.#dpr);
    this.#dust?.resize(this.plotW, this.plotH, this.#dustDpr());
  }

  #dustDpr(): number { return isCoarse() ? Math.min(this.#dpr, 2) : this.#dpr; }

  /** Whether the dust is drawn: the bubbles and their Live trades switch on, something held, and not in replay (it holds only what arrived live). */
  #dustOn(state: AppState): boolean { return state.show.bubbles && state.tradeBubbles.live && this.hub.tape !== null && !replaying(); }

  /**
   * Where an order at `price` that traded at `t` sits on the screen (window CSS px), for the glass's light (glass/ui-glass.ts); null when
   * the map does not show that time or price, is hidden or covered by a maximized pane (layout.ts #setMax), or replays.
   */
  liveSpot(price: number, t: number): { x: number; y: number } | null {
    if (this.#suspended || replaying() || this.root.hidden || this.root.closest('.max-lower') !== null) return null;
    const pw = this.plotW, ph = this.plotH, x = this.view.xOf(t, pw), y = this.view.yOf(price, ph);
    if (!(x >= 0 && x <= pw + 2 && y >= 0 && y <= ph)) return null;
    const r = this.overlay.getBoundingClientRect();
    return r.width > 0 ? { x: r.left + this.#left + Math.min(x, pw), y: r.top + y } : null;
  }

  /** Orders arrived for the dust: it is redrawn on the next frame, alone (the overlay's price line follows with its own next frame). */
  tapeArrived(): void { if (!this.#dustFrame && !document.hidden && !this.#suspended) this.#dustFrame = requestAnimationFrame(() => { this.#dustFrame = 0; this.#drawDust(); }); }

  /**
   * The dust's renderer, once it can draw: made the first time the dust is shown, when the page has a moment, and its programs built beside
   * the page (gl-build.ts); null until then, and for good where the card cannot draw it (said once in the console). Its WebGL context alone
   * took 320 ms of this thread when made on the page's first frames, its programs another ~100 ms (Research_Findings.md, 2026-11-07). The
   * orders wait in the ring meanwhile and are drawn when it can.
   */
  #dustPending = false;
  #ensureDust(): TapeGL | null {
    if (this.#dustFailed || !this.hub.tape) return null;
    const dust = this.#dust;
    if (dust) {
      // A lost context answers "not built" for ever (the dust is not made again): it is let go rather than looked at every frame.
      if (dust.gl.isContextLost()) { this.#dust = null; this.#dustFailed = true; console.warn('live trades are no longer drawn here: the card dropped their canvas'); this.invalidate(); return null; }
      try { if (dust.built()) return dust; } catch (error) { this.#dust = null; this.#dustFailed = true; console.warn('live trades cannot be drawn here:', error); this.invalidate(); return null; }
      // Still being built: looked at again on the next frame.
      this.tapeArrived();
      return null;
    }
    if (this.#dustPending) return null;
    this.#dustPending = true;
    const make = (): void => {
      this.#dustPending = false;
      if (this.#dust || this.#dustFailed || !this.hub.tape) return;
      try { this.#dust = new TapeGL(this.#dustCanvas, this.hub.tape); this.#dust.resize(this.plotW, this.plotH, this.#dustDpr()); }
      catch (error) { this.#dustFailed = true; console.warn('live trades cannot be drawn here:', error); this.invalidate(); }
      this.tapeArrived();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(make, { timeout: 1_500 }); else window.setTimeout(make, 300);
    return null;
  }

  /**
   * Draw the dust for the view as it is (the map's own frames move the view; this never does). While an arrival accent fades it asks for
   * another frame, at most about 30 a second, none with the page hidden or with reduced motion.
   */
  #drawDust(): void {
    const state = this.store.state;
    if (!this.#dustOn(state)) { this.#dust?.clear(); return; }
    const dust = this.#ensureDust(), tape = this.hub.tape; if (!dust || !tape) return;
    const p = this.#palette, shown = instrumentShown(state);
    dust.setMask(tape.ids.flatMap((id, i) => shown(id) ? [] : [i]));
    const style: DustStyle = { bid: rgb(p.bid), ask: rgb(p.ask), mid: rgb(p.dark ? '#d8dce4' : '#3a3f48'), rim: rgb(p.bg), floorUsd: scaledUsd(100), ceilUsd: scaledUsd(250_000), volLo: scaledUsd(100), volHi: scaledUsd(2_000_000), opacity: state.tradeBubbles.liveOpacity * (1 - 0.85 * this.#lodFrame.barAlpha) };
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, now = performance.now();
    this.#dustDrawn = now;
    const fading = dust.draw(this.view, style, this.#dustDpr(), `${style.floorUsd}|${p.bid}|${p.ask}`, reduced ? Infinity : now);
    if (fading && !this.#dustFrame && !document.hidden) {
      const next = (time: number): void => { this.#dustFrame = 0; if (this.#suspended) return; if (time - this.#dustDrawn >= 30) this.#drawDust(); else if (!document.hidden) this.#dustFrame = requestAnimationFrame(next); };
      this.#dustFrame = requestAnimationFrame(next);
    }
  }

  /** Frame the most recent candles with the current price in the middle of the price axis (`fitPrices`). */
  fit(): void {
    this.#demo = null; this.#stopFling();
    if (replaying()) { this.placeAt(pageNow()); return; }
    // Asked to frame, whether or not there is anything to frame on yet: a refill of the candles that comes later frames it then (main.ts).
    this.#handled = false;
    this.#forceBaseline = true;
    const { candles, mark, timeframe } = this.store.state;
    const tf = TIMEFRAMES[timeframe] ?? 3_600_000;
    // Only the latest contiguous run: stored candle history can have multi-day holes.
    let from = candles.length;
    const most = fitCandles(this.plotW, isPhone());
    while (from > 0 && candles.length - from < most && (from === candles.length || candles[from]![0] - candles[from - 1]![0] <= tf * 3)) from--;
    const recent = candles.slice(Math.max(0, from));
    const prices = fitPrices(recent, mark.price);
    // Neither candles nor a price yet (a start that did not wait for one): nothing to frame, so the view stays unset and the first frame
    // that has either frames it (`#render`), rather than a price axis around 1 that the price recentres but never widens.
    if (!prices) return;
    const now = pageNow();
    let span = tf * Math.max(40, Math.min(most, recent.length || 80));
    // With little depth to draw, frame what there is so the heatmap is visible rather than a sliver. The website's long history counts: a first
    // visit was framed on the minutes since it opened, one candle of an hourly chart (Karl, 2026-12-07).
    const since = this.hub.framedSince();
    if (since > 0 && now - since < span * 0.7) span = Math.max(75 * 60_000, (now - since) * 1.35);
    this.#liveMargin = span * this.#liveShare();
    if (this.skiron) this.#liveMargin = this.#liveRoom(span);
    this.view.set({ t0: now + this.#liveMargin - span, t1: now + this.#liveMargin, p0: prices.p0, p1: prices.p1 });
    this.#priceHeld = false; this.#panDx = 0; this.#panDy = 0; this.#settlePending = false; this.#followPaused = false; this.store.set({ followLive: true });
    this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  /** How many lanes of levels the choice asks for right of the live edge (1 where it compares nothing, or none are drawn). */
  #lanesAsked(state: AppState): number {
    const s = state.liqLevels;
    if (!s.on || currentCoin().coin !== 'BTC') return 1;
    const drawn = lockedChoice(s, compareLocked()), groups = (COMPACT && !lanesApart(s, true) ? shownGroups(drawn) : laneGroupsOf(drawn)).length;
    return plusOn() ? Math.max(1, groups) : 1;
  }
  #lanesSeen = 0;
  /** The share of the map a recentre leaves right of the live edge: 8 %, or the room several lanes of levels need to be read (liq-split.ts `liveShare`). */
  #liveShare(): number {
    const lanes = replaying() ? 1 : this.#lanesAsked(this.store.state);
    return liveShare(lanes, this.plotW, COMPACT);
  }
  /** What it leaves there in a view `span` wide: that share of it, or the room the block of the next hour asks where that is more. */
  #liveRoom(span: number): number { const pw = this.plotW; return span * Math.max(this.#liveShare(), pw > 0 ? this.#blockRoom(this.store.state, span, pw) / pw : 0); }

  /** The block of the next hour as this map has it: the narrow one on a phone and on a map as narrow; none on a map with no room to read it, or not laid out yet. */
  #blockSize(pw: number): { w: number; gap: number } | null { return pw < 140 ? null : this.skiron?.block(COMPACT || pw < NARROW_PLOT) ?? null; }
  /** The room it asks right of "now", px: its own and its gap, and before it the candle under way or the lanes of levels. 0 while it does not show. */
  #blockRoom(state: AppState, span: number, pw: number): number {
    const size = this.#blockSize(pw); if (!size) return 0;
    // Of a wide candle what is still to come of it; a narrow one's whole width, so that the map does not move with every new candle.
    const px = span > 0 ? pw / span : 0, slot = this.drawnTf(state) * px, ahead = Math.min(slot, Math.max(24, (this.#candleEnd(state) - pageNow()) * px)), lanes = state.liqLevels.on && !replaying() ? this.#lanesAsked(state) * (COMPACT ? 18 : 44) : 0;
    return Math.min(pw * 0.4, Math.max(ahead, lanes) + size.gap + size.w);
  }
  /** When the candle under way ends. */
  #candleEnd(state: AppState): number {
    const now = pageNow(), tf = this.drawnTf(state), last = state.candles[state.candles.length - 1]?.[0] ?? NaN;
    return (last <= now && now < last + tf ? last : Math.floor(now / tf) * tf) + tf;
  }
  /** The room the block asked for in the last frame, the move of the live edge under way for it, when a hand last left the view, and the look after that. */
  #roomAsked = 0; #roomMove: { from: number; to: number; at: number } | null = null; #settledAt = 0; #roomTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * While the block shows and the map follows the market, the room right of "now" is at least what it asks. Short of it (the block came, a zoom or a
   * hand left less) the view moves once, within a quarter of a second, when no hand is on it; as the block goes, it gives back what it took. A hand
   * that takes the map ends the move where it is.
   */
  #keepRoom(state: AppState, held: boolean): void {
    const pw = this.plotW, span = this.view.t1 - this.view.t0, need = this.#blockRoom(state, span, pw), was = this.#roomAsked, now = performance.now(), have = this.#liveMargin / span * pw;
    this.#roomAsked = need;
    if (held || !state.followLive || this.#demo || !(pw > 0) || !(span > 0)) { this.#roomMove = null; return; }
    if (need !== was || !this.#roomMove) {
      const to = need > 0 ? (have < need - 1 ? need : null) : was > 0 && (this.#roomMove || Math.abs(have - was) < 2) ? this.#liveShare() * pw : null;
      // The block comes and goes at a press, so at once; after a turn of the wheel, whose next may follow, once the view has rested.
      const rest = need > 0 && was > 0 ? this.#settledAt + 200 - now : 0;
      this.#roomMove = to !== null && rest <= 0 ? { from: have, to, at: now } : null;
      if (to !== null && rest > 0) this.#roomTimer ??= setTimeout(() => { this.#roomTimer = null; this.invalidate(); }, rest);
    }
    const move = this.#roomMove; if (!move) return;
    const done = this.#stillMotion?.matches ? 1 : Math.min(1, (now - move.at) / 250);
    this.#liveMargin = (move.from + (move.to - move.from) * (1 - (1 - done) ** 3)) / pw * span;
    if (done < 1) this.invalidate(); else this.#roomMove = null;
  }
  /** Where the block stands: at the plot's right end, or right of the newest candle where that is further on, and so out of view with it. */
  #blockPlace(state: AppState, pw: number): { x0: number; x1: number; gap: number } | null {
    const size = this.#blockSize(pw), v = this.view; this.#blockTakes = size ? size.gap + size.w : 0; if (!size || !(v.t1 > v.t0)) return null;
    const x0 = Math.max(Math.round(pw - size.w), Math.ceil(v.xOf(this.#candleEnd(state), pw)) + size.gap);
    return x0 < pw ? { x0, x1: x0 + size.w, gap: size.gap } : null;
  }
  /** What of the block is in sight, in the page's own px; null while it does not stand there (plus/doors.ts rings it). */
  blockRect(): { left: number; top: number; width: number; height: number } | null {
    const at = this.#blockAt, r = this.plotRect(); return at && r ? { left: r.x + at.x0, top: r.y, width: Math.min(at.x1, r.w) - at.x0, height: r.h } : null;
  }
  /** Where what is drawn and named at the plot's right end stops: at its edge, or before the block. */
  #plotEnd(pw: number): number { return this.#blockAt ? Math.max(0, this.#blockAt.x0 - this.#blockAt.gap) : pw; }

  /**
   * Back to the live candle at the zoom the map has (TradingView's "scroll to the most recent bar"): the time span kept, the live edge where a
   * recentre puts it, the current price in the middle of the price span the map has, followed again. Recenter (`fit`) frames the recent candles anew.
   */
  jumpToNow(): void {
    this.#demo = null; this.#stopFling();
    const v = this.view;
    if (!(v.t1 > v.t0)) { this.fit(); return; }
    const span = v.t1 - v.t0, pSpan = v.p1 - v.p0, now = pageNow(), mark = this.#displayState().mark.price, mid = mark > 0 ? mark : (v.p0 + v.p1) / 2;
    this.#liveMargin = this.#liveRoom(span);
    v.set({ t0: now + this.#liveMargin - span, t1: now + this.#liveMargin, p0: mid - pSpan / 2, p1: mid + pSpan / 2 });
    this.#priceHeld = false; this.#panDx = 0; this.#panDy = 0; this.#settlePending = false; this.#followPaused = false; this.store.set({ followLive: true });
    this.#rasteredKey = ''; this.onView(); this.invalidate();
  }
  setModeView(v: Bounds, follow: boolean, liveMargin: number): void { this.#demo = null; this.#stopFling(); this.#roomAsked = 0; this.#roomMove = null; if (this.#roomTimer) { clearTimeout(this.#roomTimer); this.#roomTimer = null; } this.#blockAt = null; this.view.set(v); this.#priceFit = null; this.#liveMargin = liveMargin; this.#priceHeld = false; this.#panDx = 0; this.#panDy = 0; this.#settlePending = false; this.#followPaused = false; this.#handled = true; if (this.store.state.followLive !== follow) this.store.set({ followLive: follow }); this.#rasteredKey = ''; this.#atCandles = null; this.onView(); this.invalidate(); } // RTB: footprint mode view and follow hook
  modeLiveShare(): number { return modeLaneShare(this.#lanesAsked(this.store.state), this.#liveShare()); } // RTB: footprint mode keeps lane room only when two or more lanes draw
  #modeRoom: ModeTagRoomState | null = null; // RTB: the price tag's room over the plot, widest per candle and layout
  /**
   * RTB: how far the live price tag (and its countdown) reaches left over the plot, in CSS px, so the mode's live framing keeps the live
   * candle's column, frames and marks clear of it (phone details S1/S2). Zero on a desktop, whose tag stays within the price axis, and when
   * the tag stays within the right columns. The logic is pure in `nextModeTagRoom`: it starts afresh at a new candle or layout (instrument,
   * coin, timeframe, pane/plot width, SLIM) and within one candle and layout only grows (the widest measured shape held), so the framing
   * moves at most once while the price crosses a tag-width boundary and never back within the candle. A tick without a tag (mark 0 or no
   * price painted) keeps the room held for the same candle and layout rather than collapsing it under the view.
   */
  modeLiveRoomPx(): number {
    if (footprintModeHeat() === null) return 0;
    const state = this.store.state;
    if (this.#w <= 0 || this.plotW <= 0) return 0;
    const tf = this.#zoomedShown(state) ? this.drawnTf(state) : TIMEFRAMES[state.timeframe] ?? 3_600_000;
    const layout: ModeTagRoomLayout = {
      candle: Math.floor(pageNow() / tf), paneW: this.#w, plotW: this.plotW, timeframe: state.timeframe, slim: SLIM,
      instrument: state.seriesInstrument || state.marketId, coin: currentCoin().coin,
    };
    const baseKey = modeTagRoomBaseKey(layout), mark = state.mark.price;
    if (!(mark > 0) || !this.#pricePainted(state)) return this.#modeRoom && this.#modeRoom.baseKey === baseKey ? this.#modeRoom.px : 0;
    const tagText = this.#tagPrice(mark);
    this.#modeRoom = nextModeTagRoom(this.#modeRoom, {
      baseKey,
      measureKey: modeTagRoomKey({ ...layout, text: tagText }),
      measure: () => {
        const ctx = this.#ctx, font = ctx.font;
        try {
          ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
          const wide = SLIM ? Math.max(AXIS_W, Math.ceil(ctx.measureText(tagText.replace(/\d/g, '8')).width) + 8) : AXIS_W;
          return Math.max(0, wide - (this.#w - this.plotW));
        } catch { return 0; } finally { ctx.font = font; }
      },
    });
    return this.#modeRoom.px;
  }

  /**
   * The rule TradingView's charts keep: the map follows the market while the live edge is on it, at the zoom it has, and stays where it was left
   * once the live edge is off it, until a hand brings the live edge back or Live or a recentre does. Decided when a hand lets go of the map (a
   * drag, a pinch, a fling come to rest, a wheel turn, a key) and when a drawing being placed lets go of it; a pan mostly up or down that leaves
   * the price at the top or bottom of the map or off it holds it there (`priceHeldAfter`).
   */
  #settleFollow(): void {
    const v = this.view, now = pageNow(), follow = liveEdgeShown(v, now);
    this.#priceHeld = priceHeldAfter({ dx: this.#panDx, dy: this.#panDy, follow, edge: priceAtEdge(v, this.#displayState().mark.price), held: this.#priceHeld });
    this.#panDx = 0; this.#panDy = 0; this.#settlePending = false; this.#handled = true;
    this.#liveMargin = v.t1 - now; this.#roomMove = null; this.#settledAt = performance.now();
    if (follow !== this.store.state.followLive) this.store.set({ followLive: follow });
  }
  /**
   * The following waits while a hand moves the map (a drag, either button, a finger, a pinch, a fling) and while a drawing is being placed or
   * dragged, so the map stays under it rather than sliding on with the market.
   */
  /** After a wheel turn or a zoom key: decided now, or when the hand that holds the map lets go, so a pan under way keeps its distance (Sol). */
  #settleAfterZoom(): void {
    if (this.#followHeld()) { this.#liveMargin = this.view.t1 - pageNow(); this.#settlePending = true; this.#handled = true; }
    else this.#settleFollow();
  }
  /** No hand has moved or zoomed the view since it was last framed, and none holds it now: a late refill of the candles may frame it (main.ts). */
  get untouched(): boolean { return !this.#handled && !this.#settlePending && !this.#followHeld(); }
  #followHeld(): boolean {
    return !!this.#drag?.panning || !!this.#zoomDrag?.moved || !!this.#scaleDrag?.moved || this.#panKind !== null || this.#pinch !== null || this.#fling !== 0
      || !!this.draw?.dragging || this.draw?.draft != null;
  }

  /**
   * What the tour's demonstration of the right-button drag found and puts back: the view, and how far ahead of now the live edge was. A view framed
   * anew meanwhile (`fit`, `placeAt`, `goTo`, `focusOn`: another market, a timeframe, a recentre) forgets it, so the picture goes on from that view
   * and puts that one back, not the old (Sol, 2026-11-03).
   */
  #demo: { view: Bounds; liveMargin: number } | null = null;
  /** The chart's plot on the page (CSS pixels), where the tour's hand moves: right of the columns placed left of it, above the time strip. */
  plotRect(): { x: number; y: number; w: number; h: number } | null {
    const r = this.overlay.getBoundingClientRect();
    return r.width > 0 ? { x: r.left + this.#left, y: r.top, w: this.plotW, h: this.plotH } : null;
  }
  /**
   * The tour's demonstration of the right-button drag: the view the drag would give, pressed at `press` and now at `at` (plot pixels), from the
   * view the demonstration began on (`zoomedView`, the drag's own rule). The first call keeps that view and the live edge's margin; `endDemo`
   * puts both back, so the page is as it was whatever the demonstration did.
   */
  demoZoom(press: { x: number; y: number }, at: { x: number; y: number }): void {
    this.#demo ??= { view: this.view.clone(), liveMargin: this.#liveMargin };
    this.view.set(zoomedView(this.#demo.view, press, at, this.plotW, this.plotH, this.#priceRef(this.store.state.mark.price)));
    this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }
  /** The view as it was before the demonstration, moved on by the time that has passed while the map follows the market. */
  endDemo(): void {
    const demo = this.#demo; if (!demo) return;
    this.#demo = null;
    const shift = this.store.state.followLive ? pageNow() + demo.liveMargin - demo.view.t1 : 0;
    this.view.set({ ...demo.view, t0: demo.view.t0 + shift, t1: demo.view.t1 + shift });
    this.#liveMargin = demo.liveMargin; this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  /** One step of time zoom from the keyboard (in: `dir` 1), as the wheel does with Shift over the chart: about the live edge while the map follows the market. The price stays as it is. */
  zoomStep(dir: 1 | -1): void {
    const pw = this.plotW, v = this.view, state = this.store.state;
    if (!(pw > 0) || !(v.t1 > v.t0)) return;
    const factor = limitFactor(Math.exp(-dir * 0.25), v.t1 - v.t0, TIME_SPAN_MS.min, TIME_SPAN_MS.max);
    v.zoomTime(factor, holdPixel({ axis: 'time', pointer: pw / 2, size: pw, alt: false, follow: state.followLive, mark: state.mark.price, markPixel: 0, nowPixel: v.xOf(pageNow(), pw) }), pw);
    this.#settleAfterZoom(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  #currentScaleViewKey(state: AppState, ids: readonly string[]): string {
    return scaleViewKey({ ids, plotW: this.plotW, plotH: this.plotH, smooth: state.heat.smooth === 'auto', coins: inCoins(), lit: state.heat.lit });
  }
  #viewTag(ids: readonly string[], smooth: boolean, scale: HeatScale): string {
    return `${ids.join(',')}|${this.plotW}x${this.plotH}|${smooth ? 's' : 'r'}|${scale}`;
  }
  #rasterKeyFor(ids: readonly string[], smooth: boolean, scale: HeatScale, coins: boolean, lit: number): string {
    return `${this.#viewTag(ids, smooth, scale)}|${coins ? 'coins' : 'usd'}${scale === 'walls' ? `|${lit}` : ''}`;
  }

  #resetScaleIdleTimer(): void {
    if (this.#scaleIdleTimer) window.clearTimeout(this.#scaleIdleTimer);
    this.#scaleIdleTimer = 0;
    if (this.#scaleHeld) return;
    this.#scaleIdleTimer = window.setTimeout(() => {
      this.#scaleIdleTimer = 0;
      if (this.#previewScale !== null) { this.#resetScaleIdleTimer(); return; }
      this.#scaleWarming = false;
      this.#dropUnusedScales();
    }, PREVIEW_CACHE_IDLE_MS);
  }

  #dropUnusedScales(): void {
    const keep = this.#grid ? this.#groupsScale : null;
    keepOnlyScale(this.#scaleCache, keep);
    this.gl.dropSlots?.(keep ?? undefined);
  }

  /** Swap a cached scale entry onto the map immediately (rebinds GPU texture slot when available, else re-uploads). */
  #applyCachedScale(entry: ScaleCacheEntry, state: AppState, ids: readonly string[], isPreview: boolean): void {
    const smooth = state.heat.smooth === 'auto';
    this.stats = entry.stats;
    this.#grid = { data: entry.data, w: entry.w, h: entry.h, bounds: entry.bounds, coins: entry.coins, floor: entry.floor }; this.#gridGen++;
    this.#score = entry.score;
    this.#groups = entry.groups;
    this.#groupsScale = entry.scale;
    this.#outgoing = null;
    if (entry.scale === 'classic') {
      if (isPreview && this.#previewSnapshot && this.#previewSnapshot.scale === 'classic') {
        this.#baseline = this.#previewSnapshot.baseline;
      } else if (entry.baseline) {
        this.#baseline = entry.baseline;
      } else if (entry.stats.p96 > 0) {
        this.#baseline = nextBaseline(null, entry.stats, { auto: state.heat.auto, force: true, spanP: this.view.p1 - this.view.p0, now: performance.now(), coins: entry.coins, floor: entry.floor });
      }
    }
    this.#baselineKey = this.#viewTag(ids, smooth, entry.scale);
    this.#forceBaseline = false;
    this.#rasteredKey = this.#rasterKeyFor(ids, smooth, entry.scale, entry.coins, state.heat.lit);
    this.#rasteredVersion = entry.dataVersion;
    this.#lastRasterAt = entry.madeAt;
    if (!this.gl.useSlot?.(entry.scale)) {
      if (this.gl.uploadSlot) this.gl.uploadSlot(entry.scale, entry.data, entry.w, entry.h, entry.bounds, entry.score, true);
      else this.gl.upload(entry.data, entry.w, entry.h, entry.bounds, entry.score);
    }
    this.#syncLut();
    this.onStats();
    this.invalidate();
  }

  /** Preview a heatmap colour scale without writing it to the store (`null` restores what was drawn before previewing). */
  previewScale(scale: HeatScale | null): void {
    if (scale === null) {
      this.#previewScale = null;
      const snap = this.#previewSnapshot;
      this.#previewSnapshot = null;
      if (!snap) return;
      this.stats = snap.stats;
      this.#grid = snap.grid; this.#gridGen++;
      this.#score = snap.score;
      this.#groups = snap.groups;
      this.#groupsScale = snap.groupsScale;
      this.#baseline = snap.baseline;
      this.#baselineKey = snap.baselineKey;
      this.#forceBaseline = snap.forceBaseline;
      this.#outgoing = snap.outgoing;
      this.#rasteredKey = snap.rasteredKey;
      this.#rasteredVersion = snap.rasteredVersion;
      this.#lastRasterAt = snap.lastRasterAt;
      if (snap.grid) {
        const cached = this.#scaleCache.get(snap.groupsScale);
        const slotMatches = cached?.data === snap.grid.data && cached.score === snap.score;
        if (!slotMatches || !this.gl.useSlot?.(snap.groupsScale)) {
          if (this.gl.uploadSlot) this.gl.uploadSlot(snap.groupsScale, snap.grid.data, snap.grid.w, snap.grid.h, snap.grid.bounds, snap.score, true);
          else this.gl.upload(snap.grid.data, snap.grid.w, snap.grid.h, snap.grid.bounds, snap.score);
        }
      }
      this.#syncLut();
      this.onStats();
      this.invalidate();
      return;
    }
    const state = this.store.state;
    if (isPhone() || state.heat.style !== 'size') return;
    if (this.#previewScale === scale) return;
    if (this.#previewSnapshot === null) {
      this.#previewSnapshot = {
        scale: state.heat.scale,
        grid: this.#grid,
        score: this.#score,
        groups: this.#groups,
        groupsScale: this.#groupsScale,
        stats: { ...this.stats },
        baseline: this.#baseline,
        baselineKey: this.#baselineKey,
        forceBaseline: this.#forceBaseline,
        outgoing: this.#outgoing,
        rasteredKey: this.#rasteredKey,
        rasteredVersion: this.#rasteredVersion,
        lastRasterAt: this.#lastRasterAt,
      };
      const ids = this.#enabledIds();
      if (this.#grid && ids.length && this.view.t1 > this.view.t0) {
        const vk = this.#currentScaleViewKey(state, ids);
        if (!cachedForView(this.#scaleCache, this.#groupsScale, vk, this.view) && boundsCover(this.#grid.bounds, this.view)) {
          this.#scaleCache.set(this.#groupsScale, {
            scale: this.#groupsScale, viewKey: vk, dataVersion: this.#rasteredVersion, madeAt: this.#lastRasterAt,
            data: this.#grid.data, score: this.#score, groups: this.#groups, stats: { ...this.stats },
            bounds: this.#grid.bounds, w: this.#grid.w, h: this.#grid.h, coins: this.#grid.coins, floor: this.#grid.floor,
            baseline: this.#groupsScale === 'classic' ? this.#baseline : null,
          });
        }
      }
    }
    this.#previewScale = scale;
    this.#resetScaleIdleTimer();
    const ids = this.#enabledIds();
    if (!ids.length || !(this.view.t1 > this.view.t0)) return;
    const vk = this.#currentScaleViewKey(state, ids);
    const cached = cachedForView(this.#scaleCache, scale, vk, this.view);
    if (cached) {
      if (this.#grid?.data === cached.data && this.#groupsScale === scale && this.#score === cached.score) {
        this.#syncLut(); this.onStats();
        return;
      }
      this.#applyCachedScale(cached, state, ids, true);
      return;
    }
    // Not cached yet: request it before other warm work so it lands and draws as soon as possible.
    this.#manageRaster();
    this.invalidate();
  }

  /** Called when `store.state.heat` changes: commits a matching preview without restoring or forcing a new window, and swaps cached scales immediately. */
  heatChanged(): void {
    const state = this.store.state;
    if (state.heat.style !== 'size') {
      this.#previewScale = null;
      this.#previewSnapshot = null;
      this.#scaleWarming = false;
      this.#dropUnusedScales();
      return;
    }
    if (this.#previewScale !== null && (state.heat.scale === this.#previewScale || state.heat.scale !== this.#previewSnapshot?.scale)) {
      this.#previewSnapshot = null;
      this.#previewScale = null;
    }
    const scale = this.#targetScale(state);
    if (this.#previewScale === null && this.#groupsScale !== scale && this.view.t1 > this.view.t0) {
      const ids = this.#enabledIds();
      if (ids.length) {
        const vk = this.#currentScaleViewKey(state, ids);
        const cached = cachedForView(this.#scaleCache, scale, vk, this.view);
        if (cached) this.#applyCachedScale(cached, state, ids, false);
      }
    }
  }

  /**
   * Warm uncached colour scales for the current view in the background (desktop Heatmap panel open or scale select hovered/focused).
   * `hold`: the Heatmap panel opened, so what is warmed stays until it closes (`heatPanelClosed`); a list pointed at outside it is let go
   * a minute after its last use.
   */
  warmScales(hold = false): void {
    const state = this.store.state;
    if (isPhone() || state.heat.style !== 'size') return;
    if (hold) this.#scaleHeld = true;
    this.#scaleWarming = true;
    this.#resetScaleIdleTimer();
    this.#stepWarm();
  }

  /** Heatmap panel (or tablet Settings sheet) closed: end any preview, stop warming and free non-drawn cached scales. */
  heatPanelClosed(): void {
    this.#scaleHeld = false;
    this.#scaleWarming = false;
    if (this.#scaleIdleTimer) { window.clearTimeout(this.#scaleIdleTimer); this.#scaleIdleTimer = 0; }
    if (this.#previewScale !== null) this.previewScale(null);
    this.#dropUnusedScales();
  }

  #stepWarm(): void {
    const v = this.view;
    if (!(v.t1 > v.t0) || !this.#wasLoaded) return;
    const ids = this.#enabledIds();
    if (!ids.length) return;
    const state = this.store.state, { heat } = state;
    const smooth = heat.smooth === 'auto', coins = inCoins();
    const vk = this.#currentScaleViewKey(state, ids);
    const drawn = this.#targetScale(state);
    const drawnKey = this.#rasterKeyFor(ids, smooth, drawn, coins, heat.lit);
    const drawnNeedsRaster = !boundsCover(this.gl.coverage, v)
      || (this.#grid !== null && this.#groupsScale !== drawn)
      || this.#rasteredVersion !== this.#dataVersion
      || this.#rasteredKey !== drawnKey;
    const next = nextScaleToWarm({
      phone: isPhone(),
      style: heat.style,
      warming: this.#scaleWarming,
      busy: this.hub.rasterBusy,
      drawnNeedsRaster,
      committed: heat.scale,
      preview: this.#previewScale,
      viewKey: vk,
      view: v,
      dataVersion: this.#dataVersion,
      cache: this.#scaleCache,
    });
    if (!next) return;
    const spanT = v.t1 - v.t0, spanP = v.p1 - v.p0;
    const bounds: Bounds = { t0: v.t0 - spanT * 0.2, t1: v.t1 + spanT * 0.2, p0: v.p0 - spanP * 0.2, p1: v.p1 + spanP * 0.2 };
    const cap = Math.min(2600, this.gl.maxSize);
    const w = Math.min(cap, Math.round(this.plotW * 1.4)), h = Math.min(cap, Math.round(this.plotH * 1.4));
    const spot = next === 'classic' ? undefined : ids.filter(id => kindOf(state.markets, id) === 'spot');
    const scaleReq: RasterScale = next === 'classic'
      ? { scale: 'classic', preview: true }
      : { scale: next, lit: heat.lit / 100, spot, auto: heat.auto, force: false, spanP, view: { t0: v.t0, t1: v.t1, p0: v.p0, p1: v.p1 }, preview: true };
    this.hub.raster(ids, bounds, w, h, smooth, coins, scaleReq, { purpose: 'warm', viewKey: vk, dataVersion: this.#dataVersion });
  }

  #onRaster(result: RasterResult): void {
    const state = this.store.state, { heat } = state;
    const ids = this.#enabledIds();
    const vk = this.#currentScaleViewKey(state, ids);
    const scale: HeatScale = result.scale ?? 'classic';
    const purpose: RasterPurpose = result.purpose ?? 'draw';
    const decision = routeRasterAnswer(
      { scale, purpose, coins: result.coins, viewKey: result.viewKey ?? '', bounds: result.bounds },
      {
        coins: inCoins(),
        style: heat.style,
        committed: heat.scale,
        preview: this.#previewScale,
        drawnScale: this.#grid ? this.#groupsScale : null,
        viewKey: vk,
        view: this.view,
        allowCacheOther: this.#scaleWarming || this.#previewScale !== null,
      },
    );
    if (!decision.cache && !decision.draw) {
      // An answer in the units the page has just stopped writing is let go; next frame asks in the new units.
      if (result.coins !== inCoins()) this.invalidate();
      else if (this.#previewScale !== null && this.#groupsScale !== this.#previewScale) this.#manageRaster();
      else this.#stepWarm();
      return;
    }
    const floor = rasterFloor(result.coins, result.bounds.p0, result.bounds.p1);
    const now = performance.now();
    const score = result.score ?? null;
    const groups = result.groups ?? null;
    let entryBaseline: Baseline | null = null;
    if (decision.updateCommittedBaseline) {
      this.#updateBaseline(result.coins, floor, result.stats, now);
      if (scale === 'classic') entryBaseline = this.#baseline;
    } else if (scale === 'classic') {
      const prev = this.#previewSnapshot?.scale === 'classic' ? this.#previewSnapshot.baseline : (this.#scaleCache.get('classic')?.baseline ?? null);
      entryBaseline = result.stats.p96 > 0
        ? nextBaseline(prev, result.stats, { auto: heat.auto, force: prev === null, spanP: this.view.p1 - this.view.p0, now, coins: result.coins, floor })
        : prev;
    }
    if (decision.cache) {
      this.#scaleCache.set(scale, {
        scale, viewKey: vk, dataVersion: result.dataVersion ?? this.#dataVersion, madeAt: now,
        data: result.data, score, groups, stats: result.stats,
        bounds: result.bounds, w: result.w, h: result.h, coins: result.coins, floor,
        baseline: entryBaseline,
      });
      if (!decision.draw && this.gl.uploadSlot) {
        this.gl.uploadSlot(scale, result.data, result.w, result.h, result.bounds, score, false);
      }
    }
    if (decision.draw) {
      this.stats = result.stats;
      if (scale === 'classic' && !decision.updateCommittedBaseline && entryBaseline) {
        this.#baseline = entryBaseline;
      }
      // The grid drawn is in the page's units from now on: the window it had in the units left goes.
      this.#outgoing = null;
      this.#grid = { data: result.data, w: result.w, h: result.h, bounds: result.bounds, coins: result.coins, floor }; this.#gridGen++;
      this.#score = score;
      this.#groups = groups;
      this.#groupsScale = scale;
      const smooth = heat.smooth === 'auto';
      // A raster of the committed scale keeps what its request wrote (`#manageRaster`: the key, data version and time it was asked with), so
      // a resize, a venue switched or new columns while it was made still ask again. A preview or warm answer is drawn only for the view as
      // it is now (`routeRasterAnswer`), and its request wrote none of them.
      if (this.#previewScale !== null || purpose === 'warm') {
        this.#rasteredKey = this.#rasterKeyFor(ids, smooth, scale, result.coins, heat.lit);
        this.#rasteredVersion = result.dataVersion ?? this.#dataVersion;
        this.#lastRasterAt = now;
      }
      if (this.#previewScale !== null) {
        this.#baselineKey = this.#viewTag(ids, smooth, scale);
        this.#forceBaseline = false;
      }
      if (this.gl.uploadSlot) this.gl.uploadSlot(scale, result.data, result.w, result.h, result.bounds, score, true);
      else this.gl.upload(result.data, result.w, result.h, result.bounds, score);
      this.#wasLoaded = true;
      this.#syncLut();
      this.onStats();
      this.invalidate();
    }
    if (this.#previewScale !== null && this.#groupsScale !== this.#previewScale) this.#manageRaster();
    else this.#stepWarm();
  }

  #enabledIds(): string[] {
    const state = this.store.state;
    if (!state.levels) return [];
    const books = this.hub.mapBooks(), source = books.some(b => b.id === state.heatmapSource) ? state.heatmapSource : heatmapSourceOf(state);
    if (source !== 'aggregated') return [source];
    return mapIds(state, books);
  }

  #manageRaster(): void {
    const v = this.view;
    if (!(v.t1 > v.t0)) return;
    const state = this.store.state, { heat } = state;
    if (state.layer !== 'liquidity') {
      // Order-book raster and scale warming are skipped while another layer is shown; keep depth columns loading only when a Depth pane uses them.
      if (paneOn(state, 'depth')) void this.hub.loadColumns(v, this.plotW).catch(error => console.error('column load failed', error));
      return;
    }
    const ids = this.#enabledIds();
    const smooth = heat.smooth === 'auto', coins = inCoins();
    const scale = this.#targetScale(state);
    const vk = this.#currentScaleViewKey(state, ids);
    if (this.#scaleCache.size) {
      const removed = pruneScaleCache(this.#scaleCache, vk, v);
      for (const dropped of removed) this.gl.dropSlot?.(dropped);
    }
    // The units (app/units.ts) are in the raster's key, not the colour window's: a switch asks for the raster again in the new units, and the
    // window held is put into them (`#baselineNow`), so the colours stay where they were. Scale goes in `view` so a new scale takes new windows.
    const view = this.#viewTag(ids, smooth, scale);
    const key = this.#rasterKeyFor(ids, smooth, scale, coins, heat.lit);
    const cov = this.gl.coverage;
    const outside = !boundsCover(cov, v);
    const scaleMismatch = this.#grid !== null && this.#groupsScale !== scale;
    // What is live is drawn again every second and a half, or, where a raster takes long (days of many venues), no more often than leaves the
    // worker seven eighths of its time: there the live minute is a pixel or two at the edge, and a whole raster every 1.5-2 s of 0.5-0.7 s
    // kept a third of a core busy for it (Research_Findings.md). New columns, a pan or a zoom are drawn at once whatever this says.
    const stale = this.#rasteredVersion !== this.#dataVersion || this.#rasteredKey !== key || scaleMismatch || performance.now() - this.#lastRasterAt > Math.max(1_500, 8 * this.hub.busyMs);
    // A new view of other venues, scale or size takes a new colour window; a pan, a zoom or a switch of the units only asks for a new raster.
    if (this.#previewScale === null && this.#baselineKey !== view) { this.#baselineKey = view; this.#forceBaseline = true; }
    void this.hub.loadColumns(v, this.plotW).catch(error => console.error('column load failed', error));
    if (!ids.length) return;
    if (outside || stale) {
      const spanT = v.t1 - v.t0, spanP = v.p1 - v.p0;
      const bounds: Bounds = { t0: v.t0 - spanT * 0.2, t1: v.t1 + spanT * 0.2, p0: v.p0 - spanP * 0.2, p1: v.p1 + spanP * 0.2 };
      const cap = Math.min(2600, this.gl.maxSize);
      const w = Math.min(cap, Math.round(this.plotW * 1.4)), h = Math.min(cap, Math.round(this.plotH * 1.4));
      const previewing = this.#previewScale !== null;
      const spot = scale === 'classic' ? undefined : ids.filter(id => kindOf(state.markets, id) === 'spot');
      const scaleReq: RasterScale | undefined = scale === 'classic'
        ? (previewing ? { scale: 'classic', preview: true } : undefined)
        : { scale, lit: heat.lit / 100, spot, auto: heat.auto, force: previewing ? false : this.#forceBaseline, spanP, view: { t0: v.t0, t1: v.t1, p0: v.p0, p1: v.p1 }, ...(previewing ? { preview: true } : {}) };
      if (this.hub.raster(ids, bounds, w, h, smooth, coins, scaleReq, { purpose: 'draw', viewKey: vk, dataVersion: this.#dataVersion })) {
        this.#lastRasterAt = performance.now();
        if (!previewing || !scaleMismatch) { this.#rasteredVersion = this.#dataVersion; this.#rasteredKey = key; }
      }
      return;
    }
    this.#stepWarm();
  }

  /** How tall the finest price row of the raster drawn is, in CSS pixels (none known: as thin as they come). */
  #bookRowPx(): number { return (this.stats.step ?? 0) * this.plotH / Math.max(1e-9, this.view.p1 - this.view.p0); }

  #style(): HeatStyle {
    // The window in the units of the grid drawn: the page's, or for a moment after a switch those it was made in.
    const p = this.#palette, { heat } = this.store.state, w = this.#windowIn(this.#grid?.coins ?? inCoins());
    const opacity = heat.style === 'size' ? this.#lodFrame.heatmapOpacity : (p.dark ? 0.95 : 1) * this.#lodFrame.heatmapOpacity;
    const shift = 0.75 * (clampContrast(heat.contrast) - CONTRAST.neutral) / CONTRAST.neutral;
    return { bid: rgb(p.bid), bidSoft: rgb(p.bidSoft), ask: rgb(p.ask), askSoft: rgb(p.askSoft), min: w.lo, max: w.hi, mode: heat.style, opacity, floor: this.#grid?.floor ?? 1, shift, straight: this.#groupsScale === 'walls',
      glow: heat.smooth === 'auto' || heat.smooth === 'off' ? null : bookGlow(heat.smooth, this.#bookRowPx()) };
  }

  /**
   * Centre the map on `t` at the span it has, leaving the live edge as a drag does, and fit the price to the candles there when there are
   * any (the price may have been far from today's). The depth and the panes under the map load what the new window needs on their own.
   */
  /** Draw again for the countdown when nothing else has for most of a second (a quiet market): the page shown, the candles on. */
  tick(): void {
    if (document.visibilityState === 'visible' && this.store.state.show.candles && performance.now() - this.#lastRender > 900) this.invalidate();
  }

  /**
   * What the map shows now, for the Design Studio's miniature (look-live.ts), or null before the map has a view. Its own pictures are handed
   * over as they stand, the raster or the levels' strengths among them, so the miniature draws them in another theme and asks for nothing.
   */
  miniature(): MapMiniature | null {
    const v = this.view;
    if (!(v.t1 > v.t0) || !(v.p1 > v.p0)) return null;
    const state = this.#displayState(), g = this.#grid, h = this.#heat, style = this.#style(), shifted = this.#groupsScale !== 'classic';
    return {
      view: v.clone(), now: pageNow(), follow: state.followLive, price: state.mark.price, candles: state.show.candles ? this.candlesDrawn(state) : null,
      book: state.layer === 'liquidity' && g && this.#lodFrame.heatmapOpacity > 0.003
        ? { data: g.data, score: style.mode === 'size' ? this.#score : null, w: g.w, h: g.h, bounds: g.bounds, min: style.min, max: style.max, floor: style.floor ?? 1, shift: style.shift ?? 0, mode: style.mode, shifted } : null,
      liq: state.layer === 'liquidation' && h && !h.empty
        ? { alpha: h.alpha, side: h.side, cols: h.grid.cols, cells: h.grid.cells, bounds: h.grid, lut: contrastLut(state.liqMap.contrast), opacity: state.liqMap.opacity / 100, longsUp: h.takesAlone } : null,
      prints: state.show.bubbles ? this.#bubbles.map(b => b.print) : [],
      lines: this.#keyLevelLines(state).map(l => ({ price: l.price, from: l.from, to: l.to })),
      vwaps: this.#vwapLines(state).filter(l => l.kind === 'session' || l.kind === 'anchor' || l.kind === 'rolling').map(l => l.points),
    };
  }

  /** Replay: its moment becomes the map's live edge (at the span the map has), followed as it moves on. */
  placeAt(t: number): void {
    this.#demo = null; this.#stopFling();
    const v = this.view, span = v.t1 - v.t0, margin = this.skiron ? this.#liveRoom(span) : span * 0.08;
    let lo = Infinity, hi = -Infinity;
    const tf = TIMEFRAMES[this.store.state.timeframe] ?? 3_600_000;
    for (const c of this.store.state.candles) if (c[0] + 1 > t - span && c[0] + tf <= t) { lo = Math.min(lo, c[3]); hi = Math.max(hi, c[2]); }
    const pad = (hi - lo) * 0.18;
    v.set({ t0: t + margin - span, t1: t + margin, p0: hi > lo ? lo - pad : v.p0, p1: hi > lo ? hi + pad : v.p1 });
    this.#liveMargin = margin; this.#priceHeld = false; this.#panDx = 0; this.#panDy = 0; this.#settlePending = false; this.#followPaused = false; this.#handled = false; this.store.set({ followLive: true }); this.#rasteredKey = ''; this.#atCandles = null; this.onView(); this.invalidate();
  }

  /**
   * Centre the map on `t` at its current time span, leaving follow-live off. Without `price`, fits the price axis to the candles there (and
   * to overview history on arrival when candles do not cover the view). With a positive finite `price` (e.g. a position's "Show on map"),
   * centres the price axis on `price` with a sensible candle-fit height, and keeps `price` centred if overview history later refits the height.
   */
  goTo(t: number, price?: number): void {
    if (!Number.isFinite(t)) return;
    this.#demo = null; this.#stopFling();
    const v = this.view, state = this.store.state, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    const { t0, t1 } = goToTimeWindow(v, t, TIME_SPAN_MS.min, tf * 80);
    // Fitted to the candles that are drawn, whichever series they are of (the line is cut on them, so they are what is on screen; a view they
    // do not cover is fitted to the line when it comes, `#priceFit`).
    const range = candlePriceRange(state.candles, tf, t0, t1);
    const target = price !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;
    v.set(goToBounds(v, t, range, { minSpanMs: TIME_SPAN_MS.min, fallbackSpanMs: tf * 80, ...(target !== undefined ? { price: target } : {}) }));
    // Planned on the candles that are drawn (`state.candles`), as the line is cut on them: where they cover the view there is no line to fit to.
    this.#priceFit = priceOverviewNeeded(state.candles, tf, v, this.plotW, Date.now())
      ? { bounds: v.clone(), ...(target !== undefined ? { price: target } : {}) }
      : null;
    this.store.set({ followLive: false }); this.#priceHeld = false; this.#panDx = 0; this.#panDy = 0; this.#settlePending = false; this.#followPaused = false; this.#handled = true; this.#liveMargin = v.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  /** While replaying, the candles as they were at its moment (the one under way rebuilt from the recorded price a second), kept per second. */
  #atCandles: { key: string; src: readonly CandleRow[]; rows: CandleRow[] } | null = null;
  #shownCandles(state: AppState): readonly CandleRow[] {
    // Again when flow arrives: paused before it loaded, the candle under way would otherwise stay without it.
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, at = pageNow(), key = `${tf}|${Math.floor(at / 1000)}|${this.hub.flow.version}`;
    if (this.#atCandles?.key === key && this.#atCandles.src === state.candles) return this.#atCandles.rows;
    const id = state.seriesInstrument || state.marketId, start = Math.floor(at / tf) * tf, DAY = 86_400_000;
    if (Date.now() - start < DAY - 3_600_000) void this.hub.ensureFlow([id], start - 60_000);
    else void this.hub.ensureFlowMinutes([id], Math.floor((start - 3_600_000) / 21_600_000) * 21_600_000, Math.ceil((start + tf + 3_600_000) / 3_600_000) * 3_600_000);
    const track = this.hub.flow.track(id);
    const rows = candlesAt(state.candles, tf, at, track ? formingCandle(track, start, at) : null);
    this.#atCandles = { key, src: state.candles, rows };
    return rows;
  }

  /** The state as the map draws it: while replaying, the candles as they were at its moment and the price then. */
  #displayState(): AppState {
    const state = this.store.state;
    if (!replaying()) return state;
    const candles = this.#shownCandles(state) as CandleRow[], last = candles[candles.length - 1];
    return { ...state, candles, mark: { price: last ? last[4] : 0, asOf: pageNow() } };
  }

  #render(): void {
    this.#lastRender = performance.now();
    this.#dirty = false; this.#hoverDirty = false;
    // A hand or a drawing that held the map has let go of it: whether it follows on is decided where the live edge now is (`#settleFollow`).
    const held = this.#followHeld();
    if (!held && (this.#followPaused || this.#settlePending)) this.#settleFollow();
    this.#followPaused = held;
    const state = this.#displayState();
    if (this.#paneW <= 1 || this.#h <= 1) return;
    if (!(this.view.t1 > this.view.t0) && (state.candles.length || state.mark.price)) this.fit();
    // More lanes of levels chosen: the live edge moves left to make room for them (`#liveShare`), once, as a recentre would put it.
    const lanes = this.#lanesAsked(state);
    if (lanes > this.#lanesSeen && this.#lanesSeen > 0 && state.followLive && !held && !replaying()) this.#liveMargin = Math.max(this.#liveMargin, (this.view.t1 - this.view.t0) * this.#liveShare());
    this.#lanesSeen = lanes;
    if (this.skiron || this.#roomAsked > 0) this.#keepRoom(state, held);
    if (state.followLive && this.view.t1 > this.view.t0) {
      if (held) this.#liveMargin = this.view.t1 - pageNow();
      else {
        const shift = pageNow() + this.#liveMargin - this.view.t1;
        if (Math.abs(shift) > 0) { this.view.t0 += shift; this.view.t1 += shift; }
        footprintModeLiveFollow(this.view, pageNow(), TIMEFRAMES[state.timeframe] ?? 3_600_000, replaying(), this.#liveMargin, this.plotW, lanes, this.modeLiveShare(), this.modeLiveRoomPx()); // RTB: keep the live candle's whole slot in the mode, clear of the price tag
        // And the price (`followPrice`): the live candle stays on the map however far the market runs, unless a hand put it at an edge or off the map.
        const price = followPrice({ p0: this.view.p0, p1: this.view.p1, mark: state.mark.price, held: this.#priceHeld });
        if (price.p0 !== this.view.p0) { this.view.p0 = price.p0; this.view.p1 = price.p1; this.#rasteredKey = ''; }
      }
    }
    // Live shows while the map does not follow the live candle all the way: left where it was in time, or a hand holding the price (a look above or
    // below it, which a trend can carry the candle off).
    const away = (!state.followLive || this.#priceHeld) && !held && !replaying() && this.view.t1 > this.view.t0;
    if (this.#liveButton.hidden === away) this.#liveButton.hidden = !away;
    this.#syncLayerKey(state);
    this.#positionGl();
    this.#ensureOverview(state);
    const gutterCss = `${gutter(state)}px`, leftCss = `${this.#left}px`;
    if (this.#gutterCss !== gutterCss) { this.#gutterCss = gutterCss; this.root.style.setProperty('--gutter', gutterCss); }
    if (this.#leftCss !== leftCss) { this.#leftCss = leftCss; this.root.style.setProperty('--gutter-left', leftCss); }
    this.#fitCorner(this.plotW);
    this.#manageRaster();
    this.#signals.ensurePrints(state, this.hub, this.view); // RTB: Trades and signal prints share one floor
    if (state.liquidations.on) this.hub.ensureLiquidations(this.view, scaledUsd(state.liquidations.minUsd));
    if (state.keyLevels.on && anyLine(state.keyLevels)) this.#ensureKeyLevels(state);
    if (state.vwap.on) this.#ensureVwap(state);
    if (state.tpo.on) this.#tpo.ensure(this.#tpoFrame(state));
    if (state.show.traded) {
      // What is on the chart draws its lines from the column's answer; a day, week or session draws them from the value areas, so on a map with no
      // room for the column (a phone) its whole-period profile would be read for nothing. Another measure than traded volume draws its lines
      // from its column's answer whatever the period, so that one is asked even with no room for the columns.
      // A measure drawn on both sides is one question (the hub keeps one answer a measure): moving a column to the other side asks nothing new.
      for (const metric of priceQuestions(state)) this.#ensureTraded(state, metric);
      this.#ensureValueAreas(state);
      this.#ensurePastProfiles(state);
    }
    // The absorption column judges groups at the thresholds the marks use, which need the recent minutes the marks load: with the marks off,
    // those minutes alone (and none for a fixed threshold). The column's groups are added up where they are kept (`Hub.ensureMetricProfile`).
    // A band along the top adds up the marks' own groups, so while one shows absorption they are loaded as for the marks (only a band that
    // fits: where they go is worked out here, before the data is asked for, and kept for the overlay).
    this.#arranged = this.#arrange(state);
    const hiddenKey = this.#arranged.hidden.map(p => p.id).join(',');
    if (hiddenKey !== this.#hiddenKey) { this.#hiddenKey = hiddenKey; queueMicrotask(() => this.onArrangedChange()); }
    const set = state.traded.placements, column = state.show.traded && MEASURES.some(m => m.judgedByMarks && onPriceAxis(set, m.id)), marked = state.absorption.on || topMarks(state, this.#arranged.top);
    if (marked || (column && state.absorption.mode === 'auto')) { const { ids, thresholds } = this.#absorptionContext(state); this.hub.ensureAbsorption(ids, ids.map(id => thresholds.get(id) ?? null), this.view, state.absorption.sdMinutes, !marked); }
    this.#stepFootprint(state);
    // Under a dominant footprint the heatmap is gone altogether, so there is nothing to draw.
    this.#syncLut();
    if (state.layer === 'liquidity' && this.#lodFrame.heatmapOpacity > 0.003) {
      this.gl.draw(this.view, { ...this.#style(), until: this.#heatUntil() });
      if (this.gl.pending && this.#grid !== null) {
        if (this.#glRetryTimer === null) this.#glRetryTimer = setTimeout(() => { this.#glRetryTimer = null; this.invalidate(); }, 16);
      } else if (this.#glRetryTimer !== null) {
        clearTimeout(this.#glRetryTimer); this.#glRetryTimer = null;
      }
    } else this.gl.clear();
    this.#drawDust();
    this.#paintOverlay(state);
    // After the overlay: the strip's bars and the bubbles it judges the pointer against are this frame's.
    this.#hoverKeyDrawn = this.#hoverKey(state);
    this.onFrame();
  }

  /** A frame that only moved the pointer: the pointer's layer alone, over the overlay as it was last drawn (`invalidateHover`). */
  #renderHover(): void {
    this.#hoverDirty = false;
    if (this.#paneW <= 1 || this.#h <= 1) return;
    this.#paintHoverLayer(this.#displayState());
  }

  #footprintIds: { key: unknown[]; ids: string[] } | null = null;
  /**
   * The markets the footprint counts, sorted: the chart market alone, or (Aggregated) those of the flow column's ALL VENUES lines, which the
   * Delta pane adds up too (`aggregateIds`: the venues switched on, inside the Spot / Perp filter, one spot and one perpetual market each), so
   * the bar statistics' delta and the Delta pane's agree; at most MAX_PROFILE_INSTRUMENTS. Worked out again only when what it depends on changes.
   */
  footprintMarkets(state: AppState): string[] {
    if (state.footprint.markets === 'chart') return [state.marketId];
    // Picked: the markets of the picks on this coin, whatever the chips and the filter say (an empty list counts none).
    if (state.footprint.markets === 'custom') {
      const key = [state.markets, state.customMarkets.footprint, this.hub.flow.ids.length, this.hub.flow.loads];
      if (!this.#footprintIds || this.#footprintIds.key.length !== key.length || this.#footprintIds.key.some((k, i) => k !== key[i])) this.#footprintIds = { key, ids: resolvePicks(state, this.hub.flow, state.customMarkets.footprint, false) };
      return this.#footprintIds.ids;
    }
    // What the set depends on: the markets, the chips and the filter, which books are on the map, and the flow held (a load can make a market
    // with older minutes count, `FlowBook.loads`), compared by value where they are not replaced when they change.
    const onMap = mapVenues(state), key = [state.markets, state.disabledVenues, state.scope, onMap ? [...onMap].sort().join(',') : null, this.hub.flow.ids.length, this.hub.flow.loads];
    if (!this.#footprintIds || this.#footprintIds.key.length !== key.length || this.#footprintIds.key.some((k, i) => k !== key[i])) this.#footprintIds = { key, ids: aggregateIds(this.hub.flow, flowIds(state, this.hub.flow.ids), id => kindOf(state.markets, id)).sort().slice(0, MAX_PROFILE_INSTRUMENTS) };
    // None (every venue off, or none inside the filter) counts none: the chart market is not put in their place.
    return this.#footprintIds.ids;
  }

  #liquidationIds: { key: unknown[]; ids: string[] } | null = null;
  /**
   * The markets whose liquidations the Flow history and the Bar stats count (one list: they share the liquidation loader). With the footprint's
   * Aggregated markets the perpetuals of every venue switched on, whatever the Spot / Perp filter (`liquidationIds`); with the chart market or
   * chosen markets those, as picked. Worked out again only when what it depends on changes (the filter is not part of it).
   */
  liquidationMarkets(state: AppState): string[] {
    if (state.footprint.markets === 'chart' || state.footprint.markets === 'custom') return this.footprintMarkets(state);
    const onMap = mapVenues(state), key = [state.markets, state.disabledVenues, onMap ? [...onMap].sort().join(',') : null, this.hub.flow.ids.length, this.hub.flow.loads];
    if (!this.#liquidationIds || this.#liquidationIds.key.length !== key.length || this.#liquidationIds.key.some((k, i) => k !== key[i])) this.#liquidationIds = { key, ids: liquidationIds(state, this.hub.flow, id => kindOf(state.markets, id)) };
    return this.#liquidationIds.ids;
  }

  /** The source's question for the footprint's bars. */
  readonly #footprintLoad: FootprintLoad = (inst, tf, from, to, rows, lines, budget, venues, sums, priority, signal) => this.hub.footprint(inst, tf, from, to, rows, lines, budget, venues, sums, priority, signal); // RTB: carries the fine load's AbortSignal

  /**
   * What the footprint's bars are asked for while the footprint shows or a Bar stats statistic reads rows (`statsReadRows`): the markets, the
   * rows the footprint would draw at this zoom whether it shows or not (so the table's rows, point of control and imbalances, are the
   * footprint's own when both are on), and the window: the view, from the start of the day its left edge falls in for a running sum read from
   * rows (from each day's start). No size lines but for running sums read from rows in coins (cvd retail and whales priced by the rows): the
   * table reads them from its bars without rows (`#statSumsAsk`).
   */
  #footprintAsk(state: AppState): { markets: string[]; window: Bounds; rowStep: number; cuts: number[] } {
    const v = this.view, ph = this.plotH, fine = this.#footprint.fine;
    const fineRowPx = fine > 0 ? Math.abs(v.yOf(0, ph) - v.yOf(fine, ph)) : 0;
    const rowStep = footprintRowStep(this, fine > 0 ? fine * 2 ** this.#lod.level(fineRowPx) : 0, { fine, rowPxAtFine: fineRowPx, setting: state.footprint.grouping, view: v, tfMs: TIMEFRAMES[state.timeframe] ?? 3_600_000, candles: this.candlesDrawn(state), plotW: this.plotW, state, coin: currentCoin().coin, visible: state.show.footprint && this.#lodFrame.barAlpha > 0.05, canSay: this.#said.hidden, say: text => this.#say(text) }); // RTB: fixed price grouping around the unchanged automatic step expression
    // From the start of the day only for a running sum read from rows (cvd from an older source, or any in coins from a source whose bars
    // without rows carry no coins): the row statistics read the view alone.
    const coinRun = coinRunOf(inCoins(), state.barStatOptions, this.#statSums.coins);
    const dayRows = paneOn(state, 'stats') && state.barStatOptions.cvdFrom === 'day' && enabledStats(statsShown(state)).some(def => def.running && readsRows(def, this.#statSums.totals, coinRun));
    const from = this.#signals.unusualFrom(dayRows ? Math.min(v.t0, dayStartOf(v.t0, resolveZone('page', state.timeZone))) : v.t0, state.footprint, TIMEFRAMES[state.timeframe] ?? 3_600_000); // RTB: unusual baseline bars loaded before the view
    const cuts = dayRows && coinRun ? linesToAsk([state.barStatOptions.retailUsd, state.barStatOptions.whaleUsd], scaledUsd) : [];
    // A map zoomed out past drawing its rows reads none of a membership's older history for them (weeks of files, for nothing seen).
    const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000, unseen = this.hub.older?.first != null && this.plotW * tfMs / (v.t1 - v.t0) < OLDER_ROWS_PX && !this.statsReadRows(state);
    const t0 = unseen ? Math.max(from, Math.min(this.hub.recordedSince, v.t1 - tfMs)) : from;
    return { markets: this.footprintMarkets(state), window: t0 !== v.t0 ? { t0, t1: v.t1, p0: v.p0, p1: v.p1 } : v, rowStep, cuts };
  }

  /**
   * What the Bar stats' bars without rows (`#statSums`) are asked for: the footprint's markets, the table's window (the view, from the start of
   * the day its left edge falls in for running sums from each day's start) and its retail and whale sizes as size lines (those between box
   * edges, so the line statistics are exact at any size from the floor). No row size.
   */
  #statSumsAsk(state: AppState): { markets: string[]; window: Bounds; cuts: number[] } {
    const v = this.view, cuts = linesToAsk([state.barStatOptions.retailUsd, state.barStatOptions.whaleUsd], scaledUsd);
    const from = state.barStatOptions.cvdFrom === 'day' ? Math.min(v.t0, dayStartOf(v.t0, resolveZone('page', state.timeZone))) : v.t0;
    return { markets: this.footprintMarkets(state), window: from < v.t0 ? { t0: from, t1: v.t1, p0: v.p0, p1: v.p1 } : v, cuts };
  }

  /**
   * What the Flow history's bars (`#sizes`, without rows) are asked for: the footprint's markets, over the view with the Highlights' length of
   * candles before it for the baselines (at least 36 candles and six hours: size-history/model.ts). No size lines: it reads none.
   */
  #sizesAsk(state: AppState): { markets: string[]; window: Bounds } {
    const v = this.view, tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    const from = state.highlight.on ? v.t0 - preRollMs(state.highlight.length, tfMs) : v.t0;
    return { markets: this.footprintMarkets(state), window: from < v.t0 ? { t0: from, t1: v.t1, p0: v.p0, p1: v.p1 } : v };
  }

  /** The Flow history's warm-up (size-history/warm.ts `warmNext`). */
  #warm: WarmState = WARM_IDLE;
  /** The liquidation days the warm-up holds (main.ts sets it to the panes' shared loader, liq-days.ts): its `warm`, and its `tally`. */
  liquidationDays: Pick<LiquidationDays, 'warm' | 'tally'> | null = null;

  /**
   * One look of the Flow history's warm-up, while it does not show (size-history/warm.ts): once the page's own requests have drained and the
   * map's own first load is in, ask for the bars it would ask for first (without rows, `#sizes`), one question at a time and nothing on the
   * clock, then the liquidation days its row reads. Four looks a second, not every frame.
   */
  #warmStep(state: AppState, now: number): void {
    if (now - this.#warm.at < WARM_LOOK_MS) return;
    const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000, fp = this.#sizes;
    const { markets, window } = this.#sizesAsk(state);
    const want = footprintWant(window, tfMs), liq = this.liquidationMarkets(state), days = this.liquidationDays;
    const { state: next, act } = warmNext(this.#warm, {
      now, key: markets.length ? `${markets.join(',')}|${state.timeframe}` : '', hidden: document.visibilityState === 'hidden',
      mapFirst: this.hub.mapFirst(), quietMs: quietMs(now), barsBusy: fp.busy,
      barsCovered: fp.holds(markets, state.timeframe) && fp.covers(want.from, want.to),
      // The perpetuals' liquidations whatever the Spot / Perp filter, as the pane counts them (`liquidationMarkets`).
      days: !!days && !!this.hub.source.liquidations && liq.some(id => kindOf(state.markets, id) !== 'spot'),
      answers: fp.tally.answers + (days?.tally.answers ?? 0), failures: fp.tally.failures + (days?.tally.failures ?? 0),
    });
    this.#warm = next;
    if (act === 'bars') this.#warm = warmAfter(this.#warm, fp.ensure(markets.join(','), state.timeframe, window, 0, this.#footprintLoad, () => this.invalidate(), [], this.hub.sourceNow(), true));
    else if (act === 'days') {
      const wall = Date.now(), span = warmLiquidationSpan(window.t0, this.view.t1, tfMs, wall, liquidationCover(this.hub.source.kind, this.hub.recordedSince, wall, this.hub.older?.first));
      this.#warm = warmAfter(this.#warm, span ? days!.warm(liq.join(','), span.from, span.to) : 'done');
    }
  }

  /**
   * Advance the footprint level of detail for this frame (also drives the heatmap dimming), and load the bars: those with rows the footprint
   * reads while it shows, and the Bar stats table while a statistic it shows reads rows (`#footprintAsk`, `statsReadRows`); apart from them,
   * without rows, the Bar stats' own (`#statSumsAsk`) while it shows and the Flow history's (`#sizesAsk`) while it shows, or warmed while it
   * does not.
   */
  #stepFootprint(state: AppState): void {
    publishSignalRowStep(this); // RTB: the alerts read the rows the footprint draws, or would draw at this zoom while hidden
    const v = this.view, pw = this.plotW, ph = this.plotH, now = performance.now(), drawn = state.show.footprint;
    if (v.t1 > v.t0) {
      // The Flow history's warm-up may ask for its bars while it does not show, so that switching it on draws at once (size-history/warm.ts).
      if (!state.show.sizes) this.#warmStep(state, now);
      else {
        const { markets, window } = this.#sizesAsk(state);
        if (!markets.length) this.#sizes.clear();
        else this.#sizes.ensure(markets.join(','), state.timeframe, window, 0, this.#footprintLoad, () => this.invalidate(), [], this.hub.sourceNow());
      }
      if (paneOn(state, 'stats')) {
        const { markets, window, cuts } = this.#statSumsAsk(state);
        if (!markets.length) this.#statSums.clear();
        else {
          // The table's own window at high priority; once it is held, its margin (half of it again on each side, `statsMargin`) at low priority
          // and with nothing on the clock, so zooming out a little or panning finds the bars held rather than waiting on the source (2026-11-30).
          const key = markets.join(','), tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000, now = this.hub.sourceNow(), want = footprintWant(window, tfMs);
          const asked = this.#statSums.ensure(key, state.timeframe, window, 0, this.#footprintLoad, () => this.invalidate(), cuts, now, false, 'high');
          if (!asked && this.#statSums.holds(markets, state.timeframe) && this.#statSums.covers(want.from, want.to)) {
            this.#statSums.ensure(key, state.timeframe, statsMargin(window, tfMs, now), 0, this.#footprintLoad, () => this.invalidate(), cuts, now, true, 'low');
          }
        }
      }
    }
    if (!(drawn || this.statsReadRows(state)) || !(v.t1 > v.t0)) {
      // The footprint's fade-out still runs its frames, and a trap scan under way stops (review 2026-11-22: with the Flow history on, this return
      // used to come after them).
      this.#signals.clearFine(); // RTB: drop the fine exhaustion load when nothing is drawn
      this.#lodFrame = this.#lod.step(now, { enabled: false, hasData: false, widthCss: 0, rowHeightCss: 0, factor: 0 });
      this.#traps.clear();
      if (this.#lodFrame.needsFrame) this.invalidate();
      return;
    }
    const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    const { markets, window, rowStep, cuts } = this.#footprintAsk(state);
    if (!markets.length) this.#footprint.clear();
    if (markets.length) this.#footprint.ensure(markets.join(','), state.timeframe, window, rowStep, this.#footprintLoad, () => this.invalidate(), cuts, this.hub.sourceNow());
    const rowH = rowStep > 0 ? Math.abs(v.yOf(0, ph) - v.yOf(rowStep, ph)) : 0;
    // The candles drawn, the exchange's before the chart's own among them: a view older than the chart's candles has its footprint too (Plus).
    const factor = visibilityFactor(this.candlesDrawn(state), tfMs, v, pw, ph, rowH || 1, rowStep || 1);
    // The table alone draws nothing on the map: the footprint's level of detail stays off, and with it the heatmap's dimming and the traps.
    this.#lodFrame = this.#lod.step(now, { enabled: drawn, hasData: this.#footprint.bars.size > 0, widthCss: pw * tfMs / (v.t1 - v.t0), rowHeightCss: rowH, factor });
    this.#lodFrame = footprintModeLod(this.#lodFrame); // RTB: footprint mode keeps the heat map at its own strength
    this.#signals.ensureFine({ data: this.#footprint, state, view: v, drawn, markets, tf: state.timeframe, tfMs, load: this.#footprintLoad, onLoad: () => this.invalidate(), sourceNow: this.hub.sourceNow(), lod: this.#lodFrame, rowPx: rowH, plotW: pw }); // RTB: fixed fine exhaustion load, only while marks can draw
    // A trap needs the candles and the footprint to be the same market's; a chart showing a reference series instead says nothing about this market's flow.
    // Only while the footprint shows: switched off with the table still on, its fade must not start another scan.
    if (drawn && this.#lodFrame.barAlpha > 0.05 && state.seriesInstrument === state.marketId && !replaying()) {
      this.#traps.ensure({ inst: state.marketId, tf: state.timeframe, tfMs, candles: state.candles, fine: this.#footprint.fine, view: v, load: (inst, tf, from, to, rows) => this.hub.footprint(inst, tf, from, to, rows), onLoad: () => this.invalidate() });
    } else this.#traps.clear();
    if (this.#lodFrame.needsFrame) this.invalidate();
  }

  /**
   * The exchange's own candles of the series the chart reads, by start, from `from` on, with their taker buys (index 7) and, where it reports
   * them, their trades and quote volumes (8 to 10): Binance's; null for a market that does not say who bought. Loaded on demand; the chart is
   * drawn again when they land. The volume strip's candle bars read them, and the Bar stats table's candle delta and fills (buys, volume and
   * price of one snapshot: the chart's candle under way moves on between the minutes it is read).
   */
  takerRows(state: AppState, tf: number, from: number): Map<number, CandleRow> | null {
    return this.#takerRows.get(this.hub, state, tf, from, () => this.invalidate());
  }

  /** The Delta pane's divergences on the price: the two swings joined above the highs (sellers', ask colour) or below the lows (buyers', bid colour). */
  #paintDivergences(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const list = this.divergences();
    if (!list.length) return;
    const v = this.view, p = this.#palette, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, label = t('CVD divergence');
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    for (const d of list) paintDivergence(ctx, d, v.xOf(d.from + tf / 2, pw), v.yOf(d.priceFrom, ph), v.xOf(d.to + tf / 2, pw), v.yOf(d.priceTo, ph), d.kind === 'bear' ? p.ask : p.bid, label);
    ctx.restore();
  }

  #paintOverlay(state: AppState): void {
    const ctx = this.#ctx, w = this.#w, h = this.#h, pw = this.plotW, ph = this.plotH, v = this.view, p = this.#palette, left = this.#left;
    // The plot's width, for a probe of the layout (it reads the page, not arithmetic).
    if (this.root.dataset.plotW !== String(pw)) this.root.dataset.plotW = String(pw);
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.clearRect(0, 0, this.#paneW, h);
    // Everything is drawn in the plot's coordinates: the plot starts at 0, the columns left of the map are at negative x.
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, this.#dpr * left, 0);
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    this.#modeAvoid = this.#modeFootprintAvoid(state, pw, ph); // RTB: overlay text/plates avoid the mode's footprint data
    // Background layer: paint the Liquidations raster before PnL position circles, grid, watermark, and candles so it never covers overlays.
    this.#liqLockAt = null; this.#liqWhoOn = false;
    if (state.layer === 'liquidation') this.#paintLiqHeat(ctx, state, pw, ph); else this.#clearLiqHeat();
    this.#blockAt = this.#blockPlace(state, pw);
    this.#placeLiqLock(pw, ph);
    this.#placeLiqWho(ph);
    // The PnL positions (under the tiers, while on): over the heatmap, under everything else drawn on it, the candles crisp in front.
    this.positionsLayer?.(ctx, pw, ph);
    // grid
    ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.fillStyle = p.muted;
    const pStep = niceStep(v.p1 - v.p0, ph / 46);
    ctx.globalAlpha = 0.6; ctx.beginPath();
    for (let q = Math.ceil(v.p0 / pStep) * pStep; q <= v.p1; q += pStep) { const y = Math.round(v.yOf(q, ph)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(pw, y); }
    const { ticks, labels: timeLabels } = timeAxis(v.t0, v.t1, pw, text => ctx.measureText(text).width, besideKey(this.#layerKeyEnd, pw));
    for (const t of ticks) { const x = Math.round(v.xOf(t, pw)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, ph); }
    ctx.stroke(); ctx.globalAlpha = 1;
    const market = state.markets.find(m => (m.instrumentId ?? m.id) === state.marketId);
    paintWatermark(ctx, p, pw, ph, [market?.base && market.quote ? `${market.base}/${market.quote}` : '', state.timeframe].filter(Boolean).join(' · '));
    this.mirror = null; this.#columnBoxes = []; this.#takeCircles = [];
    this.#paintHistoryStart(ctx, pw, ph, p, state);
    this.#paintTapeStart(ctx, state, pw, ph, p);
    this.#paintProfileAnchor(ctx, pw, ph, this.#tradedPalette(state));
    this.#paintLayers(ctx, state, pw, ph);
    this.#laneEdge = null;
    if (state.liqLevels.on) this.#paintLiquidationLevels(ctx, state, this.#plotEnd(pw), ph); else this.#placeLiqPhone(null);
    if (this.#blockAt) this.#laneEdge = Math.min(this.#laneEdge ?? Infinity, this.#blockAt.x0);
    // The corner tools' row follows the lanes (`#fitCorner`, at the next frame's start): where this frame's lanes want it elsewhere, one more frame.
    if (this.#toolsLive) { const at = this.#cornerAt(pw); if (at.right !== this.#toolsAt.right || at.anchored !== this.#toolsAt.anchored) this.invalidate(); }
    this.#paintVolume(ctx, state, pw, ph, this.#lodFrame.narrowing);
    // Under the candles as the volume bars are, and under the legend and the corner buttons, whose bottoms it is placed by; over what the
    // columns add up, with the marks' absorption thresholds; what it asked for redraws the map when it comes.
    this.#bands.paint(ctx, state, this.hub, { view: v, pw, ph, palette: this.#tradedPalette(state), legendBottom: this.#legendBox.bottom, window: this.#tradedWindow(), absorption: () => this.#absorptionContext(state), loaded: () => this.invalidate() }, this.#arranged.top);
    this.#pulseRects = [];
    if (state.show.footprint) {
      const marks = this.#footprintMarks.get(this.#footprint, state.barStatOptions), fp = state.footprint;
      const signalFrame = this.#signals.frameFor({ data: this.#footprint, state, view: v, tfMs: TIMEFRAMES[state.timeframe] ?? 3_600_000, now: pageNow(), sourceNow: this.hub.sourceNow(), replaying: replaying(), markets: this.footprintMarkets(state), prints: this.hub }); // RTB: footprint signals frame
      paintCandleUnderlay(ctx, this.#footprint, this.#lodFrame, TIMEFRAMES[state.timeframe] ?? 3_600_000, v, pw, ph, p, fp, undefined, this.hub.sourceNow(), signalFrame); // RTB: point-of-control row line under the rows
      // Zones and naked points of control only while the footprint itself shows, faded with it: zoomed out, its data is still loaded.
      if ((fp.zones || fp.nakedPoc) && this.#lodFrame.barAlpha > 0.05 && state.seriesInstrument === state.marketId) {
        const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000;
        // In a view older than the chart's candles those between the two may not be held: whether a point of control was touched since is not known.
        const drawn = this.candlesDrawn(state), own = drawn.indexOf(state.candles[0]!), whole = own <= 0 || drawn[own - 1]![0] >= drawn[own]![0] - tfMs;
        paintRuns(ctx, this.#footprintRuns.get(this.#footprintMarks.key, marks, drawn, tfMs, this.#footprint.step, pageNow(), { zones: fp.zones, pocs: fp.nakedPoc && whole }, v.t1), v, pw, ph, p, this.#lodFrame.barAlpha);
      }
      withFootprintNumberSize(ctx, fp, () => numberFrameGeometry(this.#footprint, state.timeframe, v, pw, ph), c => (footprintPainter(fp) ?? paintFootprint)(c, this.#footprint, this.#lodFrame, state.timeframe, v, pw, ph, p, this.#trapMarks(), { marks, settings: fp, signals: signalFrame, ...(replaying() ? { until: pageNow() } : {}) })); // RTB: footprint style
    }
    this.#startPulse();
    this.#labels.clear(); // the frame's labels begin here: the profiles' captions first, then the lines'
    if (!replaying()) this.#paintBlock(ctx, pw, ph); // before all that can reach past "now" (the price line, scripts, drawings), which stays over it
    // The TPO's profiles first: a past window's volume profile drawn over one as its outline (layout A) reads where the TPO's blocks stand.
    if (state.tpo.on) {
      // The Volume profile's lines stand for a calendar window the TPO draws as it is, when they are drawn for it; for the others (split,
      // merged, a Range's, beyond the lines' count) the TPO draws its own point of control.
      const elsewhere = this.#tpoLinesElsewhere(state), lined = elsewhere ? new Set(this.#linesWindows(state).map(w => w.key)) : null;
      this.#tpo.paint(ctx, this.#tpoFrame(state), p, this.#labels, key => !!lined?.has(key) && this.#tpo.plain(key)); // under the candles, as the period profiles
    }
    this.#paintPastProfiles(ctx, state, pw, ph); // under the candles: the shape of each past window behind its own bars
    const pricePainted = this.#pricePainted(state);
    this.#seeDrawn(state);
    if (pricePainted) this.#paintOverview(ctx, state, pw, ph);
    if (pricePainted) this.#paintCandles(ctx, state, pw, ph, this.#lodFrame.narrowing);
    if (state.show.footprint) paintCandleLevels(ctx, this.#footprint, this.#lodFrame, TIMEFRAMES[state.timeframe] ?? 3_600_000, v, pw, ph, p, state.footprint, undefined, this.hub.sourceNow(), this.#left, this.#drawnType(state)); // RTB: per-candle POC / value area overlay, after candles/ring; drawn chart type for bars shape
    if (pricePainted) this.#paintDivergences(ctx, state, pw, ph); // joined swings need the candles they join
    this.#paintTrace(ctx, state, pw, ph); // over the candles (hollow while the dust shows), under the bubbles
    this.#paintBubbles(ctx, state, pw, ph); // above the candles, so a large trade is never hidden behind one
    this.#paintLiquidations(ctx, state, pw, ph); // above the bubbles: a forced order is one of the market orders, marked as forced
    this.#paintAbsorption(ctx, state, pw, ph);
    // The Volume profile's, the key levels' and the VWAP's names at the lines' right ends share one board, so none is printed over another.
    this.#valueTags = this.#paintValueLines(ctx, state, pw, ph);
    this.#labels.avoid = this.#modeAvoid.map(b => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h })); // RTB: line name plates clear of footprint in the mode
    this.#keyTags = state.keyLevels.on ? paintKeyLevels(ctx, this.#keyLevelLines(state), v, pw, ph, p, state.keyLevels, pageNow(), this.#keyLevelContext(state).zone, this.#labels, this.#plotEnd(pw)) : [];
    this.#vwapTags = state.vwap.on ? paintVwap(ctx, this.#vwapLines(state), v, pw, ph, p, state.vwap, this.#labels, state.vwap.anchors[currentCoin().coin] ?? [], this.#plotEnd(pw)) : [];
    this.scriptLayer?.(ctx, pw, ph, this.#plotEnd(pw));
    this.#drawTags = this.draw ? paintDrawings(ctx, this.draw, this.drawProjection(), p) : [];
    this.positionsOver?.(ctx, pw, ph);
    // Replay: nothing after its moment is shown (the heatmap under this canvas included), and a line marks it.
    if (replaying()) {
      const x = Math.max(0, Math.min(pw, v.xOf(pageNow(), pw)));
      if (x < pw) { ctx.fillStyle = p.bg; ctx.fillRect(x, 0, pw - x, ph); }
      ctx.strokeStyle = p.text; ctx.globalAlpha = 0.6; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, ph); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      this.#paintBlock(ctx, pw, ph); // the map written down for that hour, not covered with what came after it
    }
    // The price line, in the colour of the candle under way (rising or falling), as is its tag on the axis.
    const mark = state.mark.price, side = lineSide(state.candles, state.seriesInstrument, state.marketId);
    const markColor = side ? candleTone(state.candleColors, side, p) : p.ask;
    if (mark > 0) {
      const y = v.yOf(mark, ph);
      if (y >= 0 && y <= ph) { ctx.strokeStyle = markColor; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(pw, y + 0.5); ctx.stroke(); ctx.setLineDash([]); }
    }
    // The highest and the lowest price on screen, tagged with their prices, over the price line (chart-extremes.ts).
    if (pricePainted && state.extremeTags) this.#paintExtremes(ctx, state, pw, ph);
    // The stripe's captions over everything drawn on the plot, so no line or bar runs across one (placed with the stripe).
    this.#paintLiqPlates(ctx);
    // profile column, traded-volume column and price axis
    // The liquidation column, then the profile column: the book as it is now, not shown in replay, which has no book of its moment.
    this.#barMax = [];
    if (liqColumnW(state)) this.#paintLiqColumn(ctx, state, pw, ph); else { this.#liqScale = null; this.#liqSubs = null; this.#liqDrawnSet = null; this.#placeLiqHistory(null, liqHeading(document.documentElement.dataset.frame, 0, false)); this.#placeLiqKind(null, 0, state); }
    if (state.show.profile && !replaying()) this.#paintProfile(ctx, state, pw, ph);
    if (this.#profileHover?.column === 'seam' && !replaying()) this.#paintSeam(ctx, state, pw, ph);
    if (tradedShown(state)) this.#paintTraded(ctx, state, pw, ph);
    this.#paintHidden(ctx, pw, ph);
    const axisX = w - AXIS_W;
    ctx.fillStyle = p.panel; ctx.fillRect(axisX, 0, AXIS_W, h);
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(axisX + 0.5, 0); ctx.lineTo(axisX + 0.5, h); ctx.stroke();
    ctx.fillStyle = p.muted; ctx.textAlign = 'left';
    // The countdown to the candle's close sits under the price tag (above it at the foot of the axis), inside the band kept clear of other tags.
    // To the close of the candle drawn: zoomed out, the longer one, whose length the top bar lights.
    const markY = Math.min(ph - 8, Math.max(8, v.yOf(mark, ph))), tf = this.#zoomedShown(state) ? this.drawnTf(state) : TIMEFRAMES[state.timeframe] ?? 3_600_000;
    const clockText = mark > 0 && this.#pricePainted(state) ? countdown(pageNow(), tf) : null, clockBelow = markY + 9 + COUNTDOWN_H <= ph;
    const band = { y0: markY - 9 - (clockText && !clockBelow ? COUNTDOWN_H : 0), y1: markY + 9 + (clockText && clockBelow ? COUNTDOWN_H : 0) };
    const keyTags = placeKeyTags([...this.#drawTags, ...this.#valueTags, ...this.#keyTags, ...this.#vwapTags], mark > 0 ? [band] : [], ph);
    if (SLIM) this.#paintSlimPrices(ctx, pStep, ph, axisX, y0y1 => keyTags.some(k => k.y > y0y1[0] - 7 && k.y < y0y1[1] + 7) || (mark > 0 && y0y1[1] > band.y0 && y0y1[0] < band.y1));
    else for (let q = Math.ceil(v.p0 / pStep) * pStep; q <= v.p1; q += pStep) { const y = v.yOf(q, ph); if (y > 6 && y < ph - 6 && !underTag(keyTags, y) && !(mark > 0 && y > band.y0 && y < band.y1)) ctx.fillText(fmtPrice(q, pStep), axisX + 6, y); }
    paintKeyTags(ctx, keyTags, axisX, AXIS_W, p, SLIM);
    if (mark > 0) {
      const y = Math.min(ph - 8, Math.max(8, v.yOf(mark, ph)));
      const x = this.#axisTag(ctx, this.#tagPrice(mark), y, markColor, textOn(markColor, 1, p));
      if (clockText) {
        const top = clockBelow ? y + 9 : y - 9 - COUNTDOWN_H, wide = w - x;
        ctx.fillStyle = p.panel; ctx.fillRect(x + 1, top, wide - 1, COUNTDOWN_H);
        ctx.strokeStyle = markColor; ctx.lineWidth = 1; ctx.strokeRect(x + 1.5, top + 0.5, wide - 2, COUNTDOWN_H - 1);
        ctx.fillStyle = p.text; ctx.font = `${SLIM ? 9 : 10}px ui-monospace, SFMono-Regular, Menlo, monospace`; ctx.fillText(clockText, x + (SLIM ? 4 : 6), top + COUNTDOWN_H / 2 + 0.5, wide - 6);
        ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      }
    }
    // time axis (under the columns left of the map too)
    ctx.fillStyle = p.panel; ctx.fillRect(-left, ph, w + left, TIME_H);
    ctx.fillStyle = p.muted; ctx.textAlign = 'center'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    for (const label of timeLabels) ctx.fillText(label.text, label.x, ph + TIME_H / 2);
    // Which clock the labels are on, under the price axis where no tick label goes (a screenshot says it too).
    ctx.textAlign = 'right'; ctx.fillText(zoneName(), w - 6, ph + TIME_H / 2);
    // Under the liquidation column and the book's, where the axis has no labels: what each column's longest bar holds (`#sayBarMax`).
    ctx.textAlign = 'left'; ctx.font = bodyFont(pw < NARROW_PLOT ? 9.5 : 10);
    for (const { x, text } of this.#barMax) ctx.fillText(text, x, ph + TIME_H / 2);
    ctx.textAlign = 'center'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    this.edgeMarks?.paint(ctx, this.#edgeRow);
    this.#paintHoverLayer(state);
    // After the legend: the drawing tools' controls are placed under its foot (`onDrawFrame`).
    this.#paintDrawEdit();
  }

  /** A price as a tag on the axis writes it: a phone's leaves the cents of a price in the thousands to the figure at the top of the page. */
  #tagPrice(value: number, step = 0): string { return SLIM && value >= 1000 && step === 0 ? fmtPrice(value, 1) : fmtPrice(value, step); }
  /**
   * A price's tag on the axis at `y`; `beyond`: it stands for a price above or below the view, which an arrowhead at its left says. Gives where the tag
   * begins: on a phone it reaches over the plot's end, as wide as its price.
   */
  #axisTag(ctx: CanvasRenderingContext2D, text: string, y: number, fill: string, ink: string, beyond: 'up' | 'down' | null = null): number {
    const wide = SLIM ? Math.max(AXIS_W, Math.ceil(ctx.measureText(text).width) + (beyond ? 14 : 8)) : AXIS_W, x = this.#w - wide;
    ctx.fillStyle = fill; ctx.fillRect(x + 1, y - 9, wide - 1, 18);
    ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.fillText(text, x + (beyond ? 10 : SLIM ? 4 : 6), y);
    if (beyond) { const up = beyond === 'up'; ctx.beginPath(); ctx.moveTo(x + 3, y + (up ? 2 : -2)); ctx.lineTo(x + 8, y + (up ? 2 : -2)); ctx.lineTo(x + 5.5, y + (up ? -3 : 3)); ctx.closePath(); ctx.fill(); }
    return x;
  }
  /** A phone's scale (`SLIM`): the prices on their side, read from the foot up as the lanes' names are, as many as have room along it. */
  #paintSlimPrices(ctx: CanvasRenderingContext2D, step: number, ph: number, axisX: number, taken: (y: readonly [number, number]) => boolean): void {
    const v = this.view, first = Math.ceil(v.p0 / step), last = Math.floor(v.p1 / step), text = (i: number, n: number): string => axisPrice(i * step, step * n);
    const longOf = (n: number): number => Math.max(ctx.measureText(text(Math.ceil(first / n) * n, n)).width, ctx.measureText(text(Math.floor(last / n) * n, n)).width);
    const apart = Math.abs(v.yOf(first * step, ph) - v.yOf((first + 1) * step, ph)), every = [1, 2, 5, 10].find(n => n * apart >= longOf(n) + 8) ?? 10, long = longOf(every);
    const turn = textRunsDown() ? Math.PI / 2 : -Math.PI / 2;
    ctx.save(); ctx.textAlign = 'center';
    for (let i = Math.ceil(first / every) * every; i <= last; i += every) {
      const y = v.yOf(i * step, ph), half = long / 2 + 1; if (y - half < 2 || y + half > ph - 2 || taken([y - half, y + half])) continue;
      ctx.save(); ctx.translate(axisX + AXIS_W / 2 + 0.5, y); ctx.rotate(turn); ctx.fillText(text(i, every), 0, 0.5); ctx.restore();
    }
    ctx.restore();
  }

  /** The block of the next hour, its head under whatever stands over it: a phone's Draw key, or the corner tools where a narrow map keeps them in its corner. */
  #paintBlock(ctx: CanvasRenderingContext2D, pw: number, ph: number): void {
    const at = this.#blockAt; if (!at) return;
    if (this.#modeAvoid.length && !modeBoxClear({ x: at.x0, y: 0, w: at.x1 - at.x0, h: ph }, this.#modeAvoid)) return; // RTB: the block and its heading keep clear of footprint figures in the mode
    const tools = this.#cornerTools(pw), under = tools && tools.x1 > at.x0 && tools.x0 < at.x1 ? tools.y1 + 5 : null;
    this.skiron?.paintBlock(ctx, { x0: at.x0, x1: at.x1, pw, ph, under, view: this.view, board: this.#labels });
  }

  /**
   * The pointer's layer (`#hoverCanvas`): the overlay's last strokes before it had one, in their order (the legend, what the map says when it
   * has nothing to draw, the Range box, the book's row, the crosshair and its box). Drawn after the overlay, and alone for a pointer move.
   */
  #paintHoverLayer(state: AppState): void { this.#front.paint(this.#hoverCtx, this.#dpr, () => this.#paintHover(state)); }
  /** The cards of that layer in front of the map's own buttons, which are stacked over its canvas. */
  readonly #front = new CardFront(this.root, this.#hoverCanvas);
  #paintHover(state: AppState): void {
    const ctx = this.#hoverCtx, pw = this.plotW, ph = this.plotH, p = this.#palette;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.clearRect(0, 0, this.#paneW, this.#h);
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, this.#dpr * this.#left, 0);
    // What the overlay leaves set for its last strokes (the time axis's font and alignment), which these were drawn with.
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillStyle = p.muted; ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.globalAlpha = 1; ctx.setLineDash([]);
    // The marks of the Flow history bar read there, under the legend and every box.
    this.#paintLink(ctx, state, pw, ph);
    this.#paintPaneBar(ctx, ph); // the bar's time under its circles, which stand on it
    this.positionsBar?.(ctx, pw, ph);
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const legendBottom = this.#legendBox.bottom;
    this.#paintLegend(ctx, state);
    this.#paintTableBand(ctx, pw, ph);
    // The legend changed height (a candle's figures on two lines, a script's line, the row saying where the recorded depth begins): the
    // bands, the note under it, the corner tools and the drawing tools are placed by its foot, and the overlay was drawn by the old one (in a
    // whole frame as well: without a band, the levels' note stood a frame under the new row), so the map is drawn again under it.
    if (this.#legendBox.bottom !== legendBottom || this.#bands.misplaced(this.#legendBox.bottom)) this.invalidate();
    // Under the legend, whose last row can be the one saying where the recorded depth begins, and under the levels' note, which stands under
    // the legend too and says "Liquidation levels are loading." at the same first load: a young recording's first load has all three. Only a
    // hint: where a short map (a phone held sideways) has no room for it above the volume strip's names, it is left out, not drawn over them.
    // The book's hint alone: under the Liquidations layer the map says in its own words that its history is loading.
    if (!this.#wasLoaded && state.levels && state.layer === 'liquidity') {
      const y = Math.max(50, this.#legendBox.bottom + 8, state.liqLevels.on && this.#liqNoteBox ? this.#liqNoteBox.bottom + 8 : 0);
      const foot = state.show.volume && this.candlesDrawn(state).length ? stripNamesTop(ph, volumeBand(ph)) : ph;
      if (y + 6 <= foot) { ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.fillText(t('Collecting depth history…'), 12, y); }
    }
    const emptyScope = heatmapSourceOf(state) === 'aggregated' ? emptyScopeMessage(state) : null;
    if (emptyScope) { // the filter selected nothing: say so instead of drawing a blank map
      ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif'; const width = ctx.measureText(emptyScope).width + 28;
      ctx.fillStyle = p.panel; ctx.globalAlpha = 0.92; ctx.fillRect(pw / 2 - width / 2, ph / 2 - 20, width, 40); ctx.globalAlpha = 1;
      ctx.strokeStyle = p.line; ctx.strokeRect(pw / 2 - width / 2 + 0.5, ph / 2 - 19.5, width - 1, 39);
      ctx.fillStyle = p.text; ctx.textAlign = 'center'; ctx.fillText(emptyScope, pw / 2, ph / 2); ctx.textAlign = 'left'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    }
    this.#paintRange(ctx, state, pw, ph);
    if (!this.#columnBoxes.length) this.#paintRangeLabel(ctx, state, pw, ph);   // with a column box, after it (below)
    this.#paintDepthZone(ctx, state, pw, ph);
    this.#paintBookRow(ctx, state, pw, ph);
    this.#paintLiqReadout(ctx, state, ph);
    this.edgeMarks?.light(ctx, this.#edgeRow);
    this.#paintCrosshair(ctx, state, pw, ph);
    this.#paintPinned(ctx, state, pw, ph);
    this.#paintAnchorPreview(ctx, state, pw, ph);
    this.#bandSel.paint(ctx);
    // The column boxes over both canvases (`#columnBoxes`), with a plain solid pen whatever was drawn before them; then only the size tag of
    // a Range being dragged, which a drag on a volume profile column has beside that column's box.
    if (this.#columnBoxes.length) { ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.lineWidth = 1; for (const paint of this.#columnBoxes) paint(ctx); this.#paintRangeLabel(ctx, state, pw, ph); }
  }

  /**
   * The liquidation column's cumulative curve read at the pointer's price (an X request of 2026-11-12: "can I see cumulative levels at each
   * price point?"): wherever the map's crosshair is, or the pointer on the column itself while Mirror is off (with it on, its band says the
   * same), a dashed line across the column, a dot on the curve, and what would be liquidated if price got there, with how far that is. A
   * compact map has no column: nothing there.
   */
  #paintLiqReadout(ctx: CanvasRenderingContext2D, state: AppState, ph: number): void {
    const hv = state.hover, col = this.#profileHover;
    if (!liqColumnW(state) || replaying() || this.#takeCircleAt()) return;   // on a circle its own card says it
    const y = hv?.source === 'heat' && hv.price !== null ? this.view.yOf(hv.price, ph) : col?.column === 'liq' && !state.show.mirror ? col.y : NaN;
    if (!(y >= 0 && y <= ph)) return;
    const price = this.#liqPrice(state), at = this.view.pOf(y, ph);
    // A split: each sub-column reads its own set at the pointer's price, on its own scale (or the shared one).
    if (this.#liqSubs) { for (const sub of this.#liqSubs) this.#paintLiqReading(ctx, sub, sub.set, y, price, at, ph); return; }
    const scale = this.#liqScale;
    if (scale) this.#paintLiqReading(ctx, scale, this.#liqDrawnSet ?? this.hub.liqLevels, y, price, at, ph);
  }

  /** The reading of one column (`scale`, as drawn) at the pointer's line `y` (price `at`): what goes from the price out to it, in `set`. */
  #paintLiqReading(ctx: CanvasRenderingContext2D, scale: { x0: number; W: number; width: number; maxCum: number; takes?: LiqStanding | null; inset?: number }, set: LiqSet, y: number, price: number, at: number, ph: number): void {
    if (set.state !== 'ready') return;
    const s = set.standing(), way = s ? onTheWay(s, price, at) : null;
    if (!way) return;
    // Take profits on alone are coloured by what the orders do, as their curve is: the buys below the price in the rising colour.
    const alone = set.levels?.kind === 'takes', p = this.#palette, color = (way.side === 'long') !== alone ? p.candleDown : p.candleUp, { x0, W } = scale, line = Math.round(y) + 0.5;
    // The dot on the curve, whole even where nothing goes yet (the curve then runs along the column's left edge), and on the dashed line.
    const x = Math.min(x0 + W - 4, Math.max(x0 + 4, x0 + (scale.inset ?? 0) + Math.min(1, way.usd / scale.maxCum) * scale.width));
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, 0, W, ph); ctx.clip();
    ctx.strokeStyle = color; ctx.globalAlpha = 0.75; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x0, line); ctx.lineTo(x0 + W, line); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(x, line, 3.5, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = p.panel; ctx.stroke();
    // How far (in the precision the stripe's box and Mirror use), and what goes on the way: the distance is dropped where both do not fit.
    // Liq + stops: the total and its two parts under it, wrapped to the column ("Total $X = liquidations $Y + stops $Z"). In the page's units
    // (app/units.ts: in coins each bin over its own price); the dot stands where the dollars put it, on the curve as drawn.
    const coins = inCoins(), saidWay = coins && s ? onTheWay(standingSaid(s, true), price, at) ?? way : way, parts = set.partStandings();
    const reading = readingTexts(saidWay, price, at, parts ? partsSaid(parts, coins) : null);
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    const text = ctx.measureText(reading.full).width <= W - 14 ? reading.full : reading.short;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    // Under the figure: its two parts (Liq + stops), and that the profitable traders' orders are not on the server where the view asks for them.
    const wrapped = (words: string): string[] => wrapText(w => ctx.measureText(w).width, words, W - 14, 4);
    // The take profits on the same way, where their dashed curve stands beside the levels (Astra, 2026-12-09: on its own scale the curve finds
    // their bumps, and this weighs one against the levels' figure above it).
    const takesWay = scale.takes && !alone ? onTheWay(coins ? standingSaid(scale.takes, true) : scale.takes, price, at) : null;
    const more = [...(reading.split ? wrapped(reading.split) : []), ...(takesWay ? wrapped(`${t('Take profits')} ${amount(takesWay.usd)}`) : []), ...(set.ordersAbsent() ? wrapped(ordersAbsent(set.view.group)) : [])];
    const tw = Math.max(...[text, ...more].map((words, i) => { ctx.font = `${i ? '' : '600 '}10px ui-sans-serif, system-ui, sans-serif`; return ctx.measureText(words).width; }));
    // Above the line, or below it near the top, and never on the column's heading (its band hides the curve there anyway).
    const tall = 13 + 12 * more.length, right = x0 + W - 4, room = this.#liqHeadH + 8;
    const ty = y - 6 - tall < room ? Math.max(y + 12, room) : y - 12 - 12 * more.length;
    ctx.globalAlpha = 0.94; ctx.fillStyle = p.panel; ctx.fillRect(right - tw - 5, ty - 7, tw + 9, tall + 1);
    ctx.globalAlpha = 1; ctx.lineWidth = 1; ctx.strokeStyle = color; ctx.strokeRect(right - tw - 4.5, ty - 6.5, tw + 8, tall);
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.fillStyle = p.text; ctx.fillText(text, right, ty);
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.fillStyle = p.muted;
    more.forEach((words, i) => ctx.fillText(words, right, ty + 12 * (i + 1)));
    ctx.restore();
  }

  /**
   * While an anchor is being placed with a mouse: where a click would put it, before it is put there. A dashed line at the start of the candle
   * under the pointer (the anchor snaps to it) and its date and time; over the empty future, or further back than the anchor can reach, what
   * a click would say instead. A touch screen has no pointer to follow: its note says to tap the candle.
   */
  #paintAnchorPreview(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const vwap = state.vwapAnchoring, chosen = state.anchorPreview, hover = state.hover?.source === 'heat' ? state.hover : null;
    if ((!vwap && !state.profileAnchoring) || (chosen === null && !hover)) return;
    // The candle drawn (a longer one zoomed out, `drawnTf`): a click puts the anchor at its start (main.ts `anchorSpot`).
    const tf = this.drawnTf(state), now = Date.now(), p = this.#palette;
    const at = chosen ?? (vwap ? candleStartAt(hover!.t, tf) : this.profileAnchorAt(hover!.t, state));
    // The line where the candle's slot begins, whole device pixels wide and in place, as the candles beside it are (candle-shape.ts).
    const line = Math.max(1, Math.round(1.5 * this.#dpr)), x = (Math.round((this.#left + this.view.xOf(at, pw)) * this.#dpr - line / 2) + line / 2) / this.#dpr - this.#left;
    const tooOld = at < now - (vwap ? ANCHOR_REACH_MS : PROFILE_ANCHOR_REACH_MS), future = at > now;
    const text = future ? t('No candle there yet') : tooOld ? (vwap ? t('Too far back: an anchor reaches ten years.') : t('Too far back: the columns reach two years.'))
      : chosen !== null ? clockYear(at, now) : `${clockYear(at, now)} · ${t('click to place')}`;   // its year when not this year's (an anchor reaches ten years)
    const color = future || tooOld ? p.muted : vwap ? p.vwap : p.poc;
    ctx.save();
    if (!future && !tooOld && x >= 0 && x <= pw) {
      // The candle itself, faintly, and the line where it opens.
      const x2 = this.view.xOf(at + (vwap ? tf : Math.max(tf, ANCHOR_BAR_MS)), pw);
      ctx.fillStyle = color; ctx.globalAlpha = 0.1; ctx.fillRect(x, 0, Math.max(2, x2 - x), ph);
      ctx.strokeStyle = color; ctx.lineWidth = line / this.#dpr; ctx.globalAlpha = 0.95; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    // Beside the pointer; a tap's or the keys' preview (no pointer) mid-height, clear of the legend and its buttons at the top.
    const w = ctx.measureText(text).width + 14, h = 20, y = Math.max(14, Math.min(ph - h - 4, (hover?.y ?? ph * 0.45) - h - 14));
    // Beside the line, on whichever side has room.
    const base = (future || tooOld) && hover ? this.view.xOf(hover.t, pw) : x, left = base + 8 + w > pw ? base - 8 - w : base + 8;
    ctx.globalAlpha = 0.94; ctx.fillStyle = p.panel; ctx.fillRect(left, y, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(Math.round(left) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, h - 1);
    ctx.fillStyle = future || tooOld ? p.muted : p.text; ctx.fillText(text, left + 7, y + h / 2);
    ctx.restore();
  }

  /** What belongs to editing the drawings, on its own canvas over the map, in the plot's coordinates as the overlay draws. */
  #paintDrawEdit(): void {
    const ctx = this.#drawEditCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.#drawEdit.width, this.#drawEdit.height);
    if (!this.draw) return;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, this.#dpr * this.#left, 0);
    const pr = this.drawProjection();
    paintEditing(ctx, this.draw, pr, this.#palette);
    this.onDrawFrame?.({ left: this.#left, pr, legendBottom: this.#legendBox.bottom });
  }

  /** The map's time and price in the plot's pixels and back, for the drawing tools. */
  drawProjection(): Projection {
    const v = this.view, w = this.plotW, h = this.plotH;
    return { x: t => v.xOf(t, w), y: q => v.yOf(q, h), t: x => v.tOf(x, w), p: y => v.pOf(y, h), w, h, ...(this.#blockAt ? { edge: this.#plotEnd(w) } : {}) };
  }

  /**
   * The candle under `x` as the map draws it, for the magnet: the one whose drawn body (narrowed beside the footprint's rows) is nearest,
   * within its slot; its time is where its body is drawn (the middle of its slot, or left of it beside the footprint's rows), so a point
   * caught on it lands on the body seen.
   */
  candleAt(x: number): CandleUnder | null {
    // The candles as the map draws them: in a replay, cut to its moment (`#displayState`), so the magnet never catches one from after it.
    const state = this.#displayState(); if (!state.show.candles) return null;
    // Zoomed out, the longer candles drawn (`zoomedRows`), whole and in the middle of their slots.
    const zoom = this.#zoomedShown(state) ? this.drawnTf(state) : 0;
    const candles = zoom ? this.zoomedRows(state, zoom) : this.candlesDrawn(state), tf = zoom || (TIMEFRAMES[state.timeframe] ?? 3_600_000), v = this.view, pw = this.plotW, ph = this.plotH;
    if (!candles.length || !(pw > 0)) return null;
    const bar = Math.max(1, pw * tf / (v.t1 - v.t0)), narrowing = zoom ? 0 : this.#lodFrame.narrowing, place = this.#candlePlace(tf, narrowing, state.chartType === 'bars');
    const at = v.tOf(x, pw);
    // The candles are in time order: the one whose slot holds the pointer, and its neighbours (a narrowed body sits left of its slot's middle).
    let lo = 0, hi = candles.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (candles[mid]![0] <= at) lo = mid; else hi = mid - 1; }
    let best: CandleUnder | null = null, bestD = Infinity;
    for (let i = Math.max(0, lo - 1); i <= Math.min(candles.length - 1, lo + 1); i++) {
      const c = candles[i]!, cx = place.middle(c[0]), d = Math.abs(cx - x);
      if (d > bar / 2 + 1 || d >= bestD) continue;
      best = { t: narrowing > 0 ? v.tOf(cx, pw) : c[0] + tf / 2, x: cx, open: c[1], high: c[2], low: c[3], close: c[4], y: q => v.yOf(q, ph) }; bestD = d;
    }
    return best;
  }

  /** The walls of resting liquidity in the heat map's column under `x`, among the rows in view (draw/magnet.ts `wallRows`). */
  wallsAt(x: number): { p: number; usd: number }[] {
    const g = this.#grid; if (!g || replaying()) return [];
    const key = this.#wallsKey(x, g), held = this.#walls;
    if (held && held.key === key && held.grid === g) return held.walls;
    const walls = this.#wallsOf(x, g);
    this.#walls = { key, grid: g, walls };
    return walls;
  }
  #walls: { key: string; grid: object; walls: { p: number; usd: number }[] } | null = null;
  #wallsKey(x: number, g: NonNullable<HeatPane['grid']>): string {
    const v = this.view, b = g.bounds, gx = Math.floor((v.tOf(x, this.plotW) - b.t0) / (b.t1 - b.t0) * g.w);
    return `${gx}|${v.p0}|${v.p1}`;
  }
  #wallsOf(x: number, g: NonNullable<HeatPane['grid']>): { p: number; usd: number }[] {
    const v = this.view, b = g.bounds, t = v.tOf(x, this.plotW), gx = Math.floor((t - b.t0) / (b.t1 - b.t0) * g.w);
    if (gx < 0 || gx >= g.w) return [];
    const row = (p: number): number => Math.floor((p - b.p0) / (b.p1 - b.p0) * g.h);
    const y0 = Math.max(0, row(v.p0)), y1 = Math.min(g.h - 1, row(v.p1));
    if (y1 <= y0) return [];
    // The magnet judges walls by their dollars in either units (app/units.ts): a raster in coins is put back, each row times its own price.
    const values = new Float32Array(y1 - y0 + 1);
    for (let y = y0; y <= y1; y++) { const i = (y * g.w + gx) * 2; values[y - y0] = (g.data[i]! + g.data[i + 1]!) * (g.coins ? gridRowPrice(y, g.h, b.p0, b.p1) : 1); }
    return wallRows(values, i => gridRowPrice(y0 + i, g.h, b.p0, b.p1));
  }

  /** The book's row around `price` now, in the rows the book profile beside the map shows: its resting USD by side and its size; null in a replay. */
  restingAt(price: number): { bid: number; ask: number; step: number } | null {
    const frame = this.store.state.levels; if (!frame || replaying()) return null;
    const v = this.view, step = niceStep(v.p1 - v.p0, this.plotH / 3);
    const g = groupLevels(this.kernels, frame, this.#enabledIds(), step, price - step, price + step), i = Math.floor(price / step) - g.bin0;
    if (i < 0 || i >= g.nBins) return { bid: 0, ask: 0, step };
    return { bid: g.totalBid[i]!, ask: g.totalAsk[i]!, step };
  }

  /** Centre the map on a stretch of time and prices (a drawing found in its list), widening the view where it does not fit. */
  focusOn(box: { t0: number; t1: number; p0: number; p1: number }): void {
    this.#demo = null; this.#stopFling();
    const v = this.view;
    v.set(focusWindow(v, box));
    this.store.set({ followLive: false }); this.#priceHeld = false; this.#liveMargin = v.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  /**
   * The Range tool's selection: a dashed box, or for a stretch of time a band the height of the map, lightly shaded. While it is dragged a
   * tag beside it gives its size (minutes, and a box's height as a share of its price).
   */
  #paintRange(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const r = this.#rangeRect(state, pw, ph); if (!r) return;
    const p = this.#palette, { x0, x1, y0, y1 } = r;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.fillStyle = p.text; ctx.globalAlpha = 0.07; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1;
    // A light edge under the dashes, so the box reads over dark cells, bright walls and bubbles alike.
    const rect = [Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.max(1, Math.round(x1 - x0) - 1), Math.max(1, Math.round(y1 - y0) - 1)] as const;
    ctx.strokeStyle = p.panel; ctx.lineWidth = 3; ctx.globalAlpha = 0.85; ctx.strokeRect(...rect); ctx.globalAlpha = 1;
    ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.setLineDash([5, 4]); ctx.strokeRect(...rect); ctx.setLineDash([]);
    ctx.restore();
  }

  /**
   * The size tag of a Range being dragged, after the column boxes (`#columnBoxes`) as the last thing on the pointer's layer: a drag on a
   * volume profile column keeps its row's box beside the pointer, where it covered the tag (Sol, review 2026-11-21). The Range's box itself
   * stays under the column boxes (`#paintRange`).
   */
  #paintRangeLabel(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const r = this.#rangeRect(state, pw, ph); if (!r || !r.sel.draft) return;
    const p = this.#palette, { x0, y0, y1 } = r, label = draftLabel(r.sel);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineWidth = 1; ctx.setLineDash([]);
    const w = ctx.measureText(label).width + 12, tx = Math.min(pw - w - 2, Math.max(2, x0)), ty = y0 > 24 ? y0 - 22 : Math.min(ph - 22, y1 + 4);
    ctx.fillStyle = p.panel; ctx.globalAlpha = 0.94; ctx.fillRect(tx, ty, w, 18); ctx.globalAlpha = 1;
    ctx.strokeStyle = p.line; ctx.strokeRect(tx + 0.5, ty + 0.5, w - 1, 17);
    ctx.fillStyle = p.text; ctx.fillText(label, tx + 6, ty + 9);
    ctx.restore();
  }

  /** Where the Range lies on the plot (its corners, held a hair past the plot's edges, the full height for one with no prices), or null where none shows. */
  #rangeRect(state: AppState, pw: number, ph: number): { sel: NonNullable<AppState['range']>; x0: number; x1: number; y0: number; y1: number } | null {
    const sel = state.range; if (!sel) return null;
    const v = this.view, box = sel.p0 !== null && sel.p1 !== null;
    const x0 = Math.max(-2, v.xOf(sel.t0, pw)), x1 = Math.min(pw + 2, v.xOf(sel.t1, pw));
    if (x1 < 0 || x0 > pw) return null;
    const y0 = box ? Math.max(-2, v.yOf(sel.p1!, ph)) : -2, y1 = box ? Math.min(ph + 2, v.yOf(sel.p0!, ph)) : ph + 2;
    if (y1 < 0 || y0 > ph) return null;
    return { sel, x0, x1, y0, y1 };
  }

  /** A point of the map for the Range tool, held inside the plot. */
  #rangePoint(x: number, y: number): RangePoint {
    const pw = this.plotW, ph = this.plotH;
    return { t: this.view.tOf(Math.max(0, Math.min(pw, x)), pw), p: this.view.pOf(Math.max(0, Math.min(ph, y)), ph) };
  }

  /**
   * The corner buttons the map shows as one rectangle on the plot (`cornerSpan`): the desktop's row (`.map-tools`) or a phone's Draw key
   * (`.map-draw-phone`, which the compact bar shows in the row's place; reading the row alone left a phone's captions under the key). Measured
   * again only when what sizes them can have changed: the plot's width and the columns left of it, their names shown or folded and which of
   * them show (`#fitCorner`'s key and the same reads, none of them layout), the frame and the arrangement. So a drawing that keeps clear of
   * them (the stripe's captions) reads no layout.
   */
  #cornerTools(pw: number): Rect | null {
    const els = this.#cornerEls, html = document.documentElement.dataset;
    (['.map-tools', '.map-draw-phone'] as const).forEach((selector, i) => { if (!els[i]?.isConnected) els[i] = this.root.querySelector<HTMLElement>(selector); });
    const [tools, drawKey] = els;
    const key = `${pw}|${this.#left}|${this.#cornerKey}|${tools ? `${tools.hidden}|${tools.classList.contains('compact')}|${tools.querySelectorAll(':scope > :not([hidden])').length}` : '-'}|${drawKey ? `${drawKey.hidden}` : '-'}|${html.frame ?? ''}|${html.layout ?? ''}|${html.bar ?? ''}`;
    if (key !== this.#cornerBox.key) this.#cornerBox = { key, box: cornerSpan(els, this.#left) };
    return this.#cornerBox.box;
  }

  /**
   * The map's corner tools (Layouts, Go to, Select, Draw, Recenter) wear their names only where the plot leaves the legend the room its title and
   * prices want beside them, and their drawings alone where it does not (Karl, 2026-11-03: at 1,600 px with both columns open the named buttons
   * covered the market's name and its prices). Judged on the plot, not the window (a window as wide with a column folded has room for the names),
   * with the names measured on and a step of slack, so a width at the edge does not flip back and forth.
   */
  #fitCorner(pw: number): void {
    const tools = this.root.querySelector<HTMLElement>('.map-tools');
    // No row to place (a phone, the compact bar): nothing follows the lanes, and none of the frame's checks asks for another frame (review r1, P1).
    this.#toolsLive = !!tools && !isPhone();
    if (!tools || !this.#toolsLive) { this.#toolsAt = { right: Infinity, anchored: false }; return; }
    const html = document.documentElement;
    // Its widths, named and drawings alone, measured again only when what sizes them can have changed.
    const wKey = `${tools.querySelectorAll(':scope > :not([hidden])').length}|${tools.textContent?.length ?? 0}|${html.dataset.frame ?? ''}|${html.lang}`;
    if (wKey !== this.#toolsW.key) {
      const was = tools.classList.contains('compact');
      tools.classList.remove('compact'); const named = tools.offsetWidth;
      tools.classList.add('compact'); const compact = tools.offsetWidth;
      tools.classList.toggle('compact', was);
      this.#toolsW = { key: wKey, named, compact };
    }
    // Where it ends: left of the liquidation lanes and their titles, else in the corner (`toolsRight`). While a hand moves the map (the
    // live edge moves with it) the row stays where it was, and goes where it belongs once the hand lets go.
    const at = this.#cornerAt(pw);
    if (at.right !== this.#toolsAt.right || at.anchored !== this.#toolsAt.anchored) this.#toolsAt = at;
    const shift = Math.max(0, pw - 8 - this.#toolsAt.right);
    if (shift !== this.#toolsShift) { this.#toolsShift = shift; tools.style.setProperty('--tools-shift', `${shift}px`); }
    const key = `${pw}|${this.#toolsAt.right}|${this.#legendNeed}|${wKey}`;
    if (key === this.#cornerKey) return;
    this.#cornerKey = key;
    const was = tools.classList.contains('compact');
    tools.classList.toggle('compact', this.#toolsRight(pw) - 20 - this.#toolsW.named < this.#legendNeed + (was ? 16 : 0));
  }
  /** Where the corner tools' row should end now (`toolsRight`), or where it is while a hand moves the map. */
  #cornerAt(pw: number): { right: number; anchored: boolean } {
    if (this.#followHeld() && Number.isFinite(this.#toolsAt.right)) return this.#toolsAt;
    // The legend stands beside the row with 20 px between (`#paintLegend`): the row moves only where that leaves it its least room (review r1).
    return toolsRight({ pw, edge: this.#laneEdge, width: this.#toolsW.compact, minLeft: LEGEND_MIN_BESIDE_PX + 20, anchored: this.#toolsAt.anchored });
  }
  /** The corner tools' row's right edge on the plot (px from its left): the plot's corner, or left of the liquidation lanes. */
  #toolsRight(pw: number): number { return Math.min(pw - 8, Number.isFinite(this.#toolsAt.right) ? this.#toolsAt.right : pw - 8); }

  #paintLegend(ctx: CanvasRenderingContext2D, state: AppState): void {
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, p = this.#palette;
    const under = (c: CandleRow): boolean => state.hover!.t >= c[0] && state.hover!.t < c[0] + tf;
    // Zoomed out, the candle drawn under the pointer (a longer one, made of the chart's), and the title says how long the drawn ones are.
    const zoom = this.#zoomedShown(state) ? this.drawnTf(state) : 0, rows = zoom ? this.zoomedRows(state, zoom) : null;
    const hovered = rows ? (state.hover ? candleHolding(rows, zoom, state.hover.t) : undefined) : state.hover ? state.candles.find(under) ?? this.historyCandles(state).find(under) : undefined;
    const c = hovered ?? (rows ? rows[rows.length - 1] : state.candles[state.candles.length - 1]);
    const name = state.marketId.replace(':', ' · ');
    const borrowed = state.seriesInstrument && state.seriesInstrument !== state.marketId ? `  ·  ${t('candles from {instrument}', { instrument: state.seriesInstrument.replace(':', ' · ') })}` : '';
    const zoomed = zoom ? `  ·  ${t('zoomed out: {timeframe} candles', { timeframe: priceTimeframeName(zoom) })}` : '';
    const title = `${name}  ${state.timeframe}${borrowed}${zoomed}`;
    // On a phone the plate has to fit the plot beside a narrow profile: whole prices, and the volume on the title's line.
    const phone = this.plotW < NARROW_PLOT, px = (value: number): string => phone && value >= 1000 ? fmtPrice(value, 1) : fmtPrice(value);
    let detail = '', tail = '', up = true;
    if (c) {
      up = c[4] >= c[1];
      const at = state.candles.indexOf(c), found = this.#volumeAnalysis(state).found, z = found.sigma[at], unusual = state.highlight.on && found.flag[at] === 1;
      // The candle's volume is in coins (`CandleRow`): written as it always was in dollars mode, in the coin's own form in coins (app/units.ts).
      if (phone) { detail = isPhone() && !hovered ? '' : `O ${px(c[1])}  H ${px(c[2])}  L ${px(c[3])}  C ${px(c[4])}`; tail = `${t('Vol')} ${figure(c[5])}`; }
      else {
        detail = `O ${fmtPrice(c[1])}  H ${fmtPrice(c[2])}  L ${fmtPrice(c[3])}  C ${fmtPrice(c[4])}  ${t('Vol')} ${figure(c[5])}${unusual && Number.isFinite(z) ? `  ${t('({z}σ above its baseline)', { z: z!.toFixed(1) })}` : ''}`;
        // With the footprint on, the candle under the pointer says what its check found, or why it has none: no event and no data are different things.
        const check = hovered && state.show.footprint && this.#lodFrame.barAlpha >= 0.3 ? trapStatusText(this.#traps.decisionOf(hovered[0])) : null;
        if (check) { ctx.font = '11px ui-sans-serif, system-ui, sans-serif'; const extended = `${detail}  ·  ${check}`; if (ctx.measureText(extended).width < this.plotW - 40) detail = extended; }
      }
    }
    // A translucent plate keeps the text readable over bright heat.
    // The map's corner tools (Go to, Select, Recenter) lie over the top right of the plot: the text ends before them (with an ellipsis) instead of running under them.
    const corner = this.root.querySelector<HTMLElement>('.map-tools'), beside = corner ? this.#toolsRight(this.plotW) - corner.offsetWidth - 20 : this.plotW - 20;
    // Where even their drawings alone leave the legend too little room beside them (a narrow map), it stands under them instead, as wide as the plot.
    const stacked = corner !== null && corner.offsetWidth > 0 && beside < LEGEND_MIN_BESIDE_PX, free = stacked ? this.plotW - 20 : Math.max(160, beside), room = this.#blockTakes ? Math.min(free, this.plotW - this.#blockTakes - 12) : free;
    const dy = stacked && corner ? Math.max(0, corner.offsetTop + corner.offsetHeight + 4 - (ctx.canvas as HTMLCanvasElement).offsetTop - 6) : 0;
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    const wide = (text: string): number => ctx.measureText(text).width, tailW = tail ? wide(tail) + 10 : 0;
    const detailNatural = detail ? wide(detail) : 0;
    // The candle's figures on two lines where one does not fit beside the corner tools (Karl, 2026-11-03: at 1,600 px the close was cut
    // off): the open and high on the first, the low, the close and the rest on the second; the title keeps its corner.
    const cut = phone ? -1 : detail.indexOf('  L ');
    let detail2 = '';
    if (detailNatural > room && cut > 0) { detail2 = fitText(wide, detail.slice(cut + 2), room); detail = detail.slice(0, cut); }
    detail = fitText(wide, detail, room);
    const extra = [phone && borrowed ? borrowed.replace(/^\s*·\s*/, '') : '', this.#overviewLegend(state)].filter(Boolean).join('  ·  ');
    const note = fitText(wide, extra, room), noteW = note ? wide(note) : 0, detailW = Math.max(detail ? wide(detail) : 0, detail2 ? wide(detail2) : 0);
    // The scripts drawn on the map, a line each under the candle's: a swatch of its colour, its name, its buttons right after the name
    // (where they stay whatever the values beside them, so they do not move from under a pointer coming to them), then its values at this
    // candle or what it is doing. At most a few, the others counted. In a phone's arrangement the buttons are a finger's size (as their
    // style makes them) and the lines as tall; there, and on a narrow map, the names alone.
    const touch = isPhone(), namesOnly = phone || touch, lineH = touch ? 24 : 16;
    // Where the legend cannot list them all, those with a table (one, two buttons of it on their line) come before the others.
    const told = this.scriptLegend(hovered ? hovered[0] : null, namesOnly ? 0 : SCRIPT_LINES), scripts = told.length > SCRIPT_LINES ? [...told.filter(s => s.table), ...told.filter(s => !s.table)] : told;
    // Folded away (a member, 2026-12-18: with several scripts the lines and their tables took much of a small screen), only the title's key
    // says how many there are; a preview's line is not a script of the person's (`mapLegend`), so it is never counted nor folded.
    const owned = told.filter(s => s.id !== PREVIEW_LINE), folded = owned.length > 0 && this.scriptsFolded();
    // Folded, the tables go with the lines, wherever they were dragged (Neon, 2026-12-18: handed on as free tables, the legend's own stood
    // on the map); a preview keeps its line.
    const listed = folded ? scripts.filter(s => s.id === PREVIEW_LINE) : scripts.slice(0, SCRIPT_LINES), unlisted = folded ? 0 : scripts.length - listed.length;
    const foldW = owned.length ? (touch ? FOLD_KEY_W_TOUCH : FOLD_KEY_W) : 0;
    const toolsW = listed.map(s => s.tools * (touch ? SCRIPT_TOOL_W_TOUCH : SCRIPT_TOOL_W));
    const scriptNames = listed.map((s, k) => fitText(wide, s.name, room - toolsW[k]! - 30));
    const scriptValues = listed.map((s, k) => namesOnly || !s.text ? '' : fitText(wide, s.text, Math.max(0, room - 30 - wide(scriptNames[k]!) - toolsW[k]! - 12)));
    const moreScripts = unlisted > 0 ? tn(unlisted, '+{n} more script', '+{n} more scripts') : '';
    const scriptsW = Math.max(0, ...listed.map((_, k) => 18 + wide(scriptNames[k]!) + 6 + toolsW[k]! + (scriptValues[k] ? 6 + wide(scriptValues[k]!) : 0)), moreScripts ? wide(moreScripts) : 0);
    const textH = (detail ? 36 : 22) + (detail2 ? 14 : 0) + (note ? 14 : 0), scriptRows = listed.length + (moreScripts ? 1 : 0);
    // The PnL positions' rows (positions/legend.ts), under the candle's figures and the note, before the scripts; left out of `#legendNeed`
    // like the depth row, so switching the layer never changes the corner tools' look.
    const blocks = [this.positionsLegend?.(ctx, room) ?? null, ...this.legendRows.map(row => row(ctx, room))].filter(b => b !== null), positionsH = blocks.reduce((sum, b) => sum + b.height, 0);
    // Where the map's recorded depth begins, while the view starts before it (`depthStartShown`, `#depthRow`): the plate's last row, so nothing
    // above it moves when it comes or goes, with a sample of the dashed line that marks the moment on the map where the scripts have their
    // swatches. Left out of `#legendNeed`, so the corner tools never change their look as a drag brings the line in or out.
    const namesH = scriptRows ? scriptRows * lineH + 2 : 0;
    const depthTop = 6 + textH + positionsH + namesH, since = this.#mapRecordedFrom(state), levels = state.layer === 'liquidation';
    const depth = depthStartShown(since, this.view.t0, this.view.t1) ? this.#depthRow(wide, since, room, dy, levels) : null;
    const { lines: depthLines, width: depthW } = withArchiveNotice(this.hub.source, state, this.view, () => this.#enabledIds(), wide, room, () => dy ? undefined : this.#cornerTools(this.plotW)?.x0, depth) ?? { lines: [], width: 0 }; // RTB: append to the existing depth legend layout.
    // The scripts' tables, at the legend's foot: of the newest candle, whatever the pointer is on, so they are laid out once an answer. None
    // where the names alone are listed: their buttons open them in a panel there. They end above the plot's foot, with room
    // for the line that counts those left out.
    const tables = this.#legendTables(namesOnly ? [] : listed, room, listed.length > 1, this.plotH - dy - depthTop - 14 * depthLines.length - 21), moreTables = tables.missing ? tn(tables.missing, '+{n} more table', '+{n} more tables') : '';
    ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
    const shownTitle = fitText(wide, phone ? `${name}  ${state.timeframe}` : title, Math.max(0, room - tailW - foldW)), titleW = wide(shownTitle);
    // The room the legend wants beside the corner tools, in steps (a candle's figures a pixel wider must not judge the tools again).
    this.#legendNeed = Math.min(LEGEND_NEED_PX, Math.ceil(Math.max(detailNatural, wide(phone ? `${name}  ${state.timeframe}` : title) + tailW + foldW) / 16) * 16);
    const plateW = Math.max(titleW + tailW + foldW, detailW, noteW, scriptsW, depthW, ...blocks.map(b => b.width)) + 14, plateH = textH + positionsH + namesH + 14 * depthLines.length;
    // The tables stand on a plate of their own width joined under it, so they hide no more of the map than they need.
    const tablesW = Math.max(tables.width, moreTables ? wide(moreTables) : 0), tablesH = tables.height + (moreTables ? 14 + (tables.height ? 0 : 4) : 0);
    const tableW = tablesH ? tablesW + 14 : 0, tableH = tablesH ? tablesH + 3 : 0, tablesY = 6 + plateH;
    this.#legendBox = { right: 6 + Math.max(plateW, tableW), bottom: tablesY + dy + tableH };
    // The line that counts the tables left out moves what is under it, which can make room for one or take it again: the other tables are placed
    // as if it were always there, or the two answers would alternate (Neon, 2026-12-17).
    const line = listed.some(s => s.table && !tables.held.has(s.id)) ? tables.height ? 14 : 21 : 0, drawn = moreTables ? line : 0;
    this.#countRoom = { up: drawn, down: line - drawn };
    this.#legendParts = [{ x: 0, y: 0, w: 6 + plateW, h: tablesY + dy }, ...(tableH || line ? [{ x: 0, y: 0, w: 6 + Math.max(tableW, line ? wide(tn(9, '+{n} more table', '+{n} more tables')) + 14 : 0), h: tablesY + dy + tableH + line - drawn }] : [])];
    // Shifted by a translation alone, undone after: a save and restore here would also take back the font, alignment and colours this leaves set,
    // which what is drawn after the legend inherits (Sol: the crosshair's labels took the title's 600 12px).
    if (dy) ctx.translate(0, dy);
    ctx.globalAlpha = 0.82; ctx.fillStyle = p.panel; const round = Math.min(6, this.#radius * 2); ctx.beginPath(); ctx.roundRect(6, 6, plateW, plateH, tableH ? [round, round, tableW < plateW ? round : 0, 0] : round); ctx.fill();
    // Denser than the plate above: a table is columns of small figures, read without its words being known by heart.
    if (tableH) { ctx.globalAlpha = 0.92; ctx.beginPath(); ctx.roundRect(6, tablesY, tableW, tableH, [0, tableW > plateW ? round : 0, round, round]); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left'; ctx.fillStyle = p.text; ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(shownTitle, 12, 16);
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    // The key right after the title, before the volume a phone writes there, so a figure that changes never moves it from under a finger; centred
    // on the title's line as the lines' buttons are on theirs, in the map pane's own pixels.
    if (tail) { ctx.fillStyle = p.muted; ctx.fillText(tail, 12 + titleW + (foldW ? foldW + 8 : 10), 16); }
    this.onScriptFold(foldW ? { x: (ctx.canvas as HTMLCanvasElement).offsetLeft + this.#left + 12 + titleW + 6, y: (ctx.canvas as HTMLCanvasElement).offsetTop + dy + 16 - (touch ? 11 : 8), count: owned.length } : null);
    if (detail) { ctx.fillStyle = candleTone(state.candleColors, up ? 'up' : 'down', p); ctx.fillText(detail, 12, 32); if (detail2) ctx.fillText(detail2, 12, 46); }
    // The note stands under the prices, or under the title where there are none (it stood below the plate then, over what follows).
    if (note) { ctx.fillStyle = p.muted; ctx.fillText(note, 12, detail ? (detail2 ? 60 : 46) : 32); }
    let blockY = 6 + textH;
    for (const b of blocks) { b.paint(ctx, 12, blockY); blockY += b.height; }
    const places: { id: string; x: number; y: number }[] = [];
    let y = 6 + textH + positionsH + lineH / 2;
    listed.forEach((s, k) => {
      ctx.fillStyle = s.color || p.vwap; ctx.fillRect(12, y - 4, 8, 8);
      // Where no values are shown (names alone) the name carries the script's state: muted while it waits, red when it stopped.
      ctx.fillStyle = !scriptValues[k] && s.tone === 'error' ? p.ask : !scriptValues[k] && s.tone === 'muted' ? p.muted : p.text; ctx.fillText(scriptNames[k]!, 24, y);
      const toolsX = 24 + wide(scriptNames[k]!) + 6;
      places.push({ id: s.id, x: toolsX, y: y - (touch ? 11 : 8) });
      if (scriptValues[k]) { ctx.fillStyle = s.tone === 'error' ? p.ask : p.muted; ctx.fillText(scriptValues[k]!, toolsX + toolsW[k]! + 6, y); }
      y += lineH;
    });
    if (moreScripts) { ctx.fillStyle = p.muted; ctx.fillText(moreScripts, 12, y); }
    let tableY = tablesY;
    this.#tablesDrawn = []; this.#legendTableAt = { x: 6, y: tablesY + dy };
    for (const { line, at, picture } of tables.shown) {
      ctx.fillStyle = p.line; ctx.fillRect(12, tableY + 3, tablesW, 1);
      picture.paint(ctx, 12, tableY);
      this.#tablesDrawn.push(this.#tableDrawn(line, at, picture, { x: 6, y: tableY + dy, w: picture.width + 12, h: picture.height + 3 }, tableY + dy, true));
      tableY += picture.height;
    }
    if (moreTables) { ctx.textAlign = 'left'; ctx.fillStyle = p.muted; ctx.font = '11px ui-sans-serif, system-ui, sans-serif'; ctx.fillText(moreTables, 12, tableY + (tables.height ? 7 : 10)); }
    if (depthLines.length) {
      // The sample in the swatches' column, three dashes of the line's pattern; the pen given back as it was found.
      const mid = depthTop + 4, pen = ctx.strokeStyle;
      ctx.strokeStyle = p.muted; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(16.5, mid - 7); ctx.lineTo(16.5, mid + 7); ctx.stroke(); ctx.setLineDash([]); ctx.strokeStyle = pen;
      ctx.fillStyle = p.muted; depthLines.forEach((line, n) => ctx.fillText(line, 24, mid + 14 * n));
    }
    if (dy) ctx.translate(0, -dy);
    // The buttons are page elements over this canvas, placed in the pane's own pixels (the plot starts after the columns left of it).
    const canvas = ctx.canvas as HTMLCanvasElement;
    this.onScriptLegend(places.map(q => ({ id: q.id, x: canvas.offsetLeft + this.#left + q.x, y: canvas.offsetTop + dy + q.y })), namesOnly);
    this.#paintTables(ctx, namesOnly ? [] : (folded ? listed : told).filter(s => s.table && !tables.held.has(s.id)));
  }

  /** Where a table stands now: where a hand holds it, else by the person's word, the script's or the page's (`tableAt`). */
  #tableAtNow(line: ScriptLegendLine): TableAt {
    const at = tableAt(line.table!, line.spot), hand = this.#tableHand;
    if (hand?.id !== line.id || !hand.moved) return at;
    return hand.kind === 'size' ? { ...at, scale: hand.scale } : { ...at, dx: 0, dy: 0 };
  }
  #tablePicture(id: string): TablePicture { let picture = this.#tables.get(id); if (!picture) this.#tables.set(id, picture = new TablePicture()); return picture; }
  #tableDrawn(line: ScriptLegendLine, at: TableAt, picture: TablePicture, box: TableBox, picY: number, held: boolean): TableDrawn {
    return { id: line.id, box, picY, at, scale: picture.scale, held, movable: line.tools > 0, cut: picture.cut, asked: line.table!, spot: spotNow(line.table!, line.spot), picture };
  }
  /** The tables at the legend's foot, one under another, sharing the height; those with no room for even a row are counted. */
  #legendTables(listed: readonly ScriptLegendLine[], room: number, headed: boolean, below: number): { shown: { line: ScriptLegendLine; at: TableAt; picture: TablePicture }[]; held: Set<string>; width: number; height: number; missing: number } {
    const plot = { w: this.plotW, h: this.plotH }, here = listed.flatMap(line => { if (!line.table) return []; const at = this.#tableAtNow(line); return at.place === 'top left' && at.dx === undefined ? [{ line, at }] : []; });
    const most = Math.max(0, Math.min(below, Math.max(0, ...here.map(h => tableRoom(plot, h.at.scale).height))));
    const out = { shown: [] as { line: ScriptLegendLine; at: TableAt; picture: TablePicture }[], held: new Set(here.map(h => h.line.id)), width: 0, height: 0, missing: 0 };
    // As many as fit, the first ones: shared among all of them, a short map's height would leave each with no room for a row.
    for (let n = here.length; n > 0; n--) {
      const some = here.slice(0, n), shares = shareOut(some.map(h => wholeHeight(h.line.table!, headed, true) * h.at.scale), most);
      const shown = some.map(({ line, at }, k) => {
        const picture = this.#tablePicture(line.id);
        picture.set({ id: line.id, name: line.name, color: line.color, table: line.table! }, { width: Math.min(room, tableRoom(plot, at.scale).width), height: Math.ceil(shares[k]!) }, at.scale, headed, true, this.#palette, this.#dpr);
        return { line, at, picture };
      });
      if (n > 1 && shown.some(s => !s.picture.height)) continue;
      for (const s of shown) if (s.picture.height) { out.shown.push(s); out.width = Math.max(out.width, s.picture.width); out.height += s.picture.height; }
      break;
    }
    out.missing = here.length - out.shown.length + this.#tablesLost;
    return out;
  }
  /** The room the tables have: the plot, without what the block of the next hour takes of its right end, in view or not, so that none moves as that goes. */
  #tablePlot(): { w: number; h: number } { return { w: this.plotW - this.#blockTakes, h: this.plotH }; }
  /**
   * The tables that stand elsewhere on the map, each on a plate of its own under its script's name: those at rest at one of the six places, clear
   * of the legend, the corner buttons, the bands along the top and each other, then those a hand moved, on top.
   */
  #paintTables(ctx: CanvasRenderingContext2D, lines: readonly ScriptLegendLine[]): void {
    const pw = this.plotW, ph = this.plotH, plot = this.#tablePlot(), p = this.#palette, all = new Set([...lines.map(l => l.id), ...this.#tablesDrawn.map(d => d.id)]);
    for (const id of this.#tables.keys()) if (!all.has(id)) this.#tables.delete(id);
    const taken: TableBox[] = [...this.#legendParts], corner = this.#cornerTools(pw), note = this.store.state.liqLevels.on ? this.#liqNoteBox : null, { up, down } = this.#countRoom;
    if (corner) taken.push({ x: corner.x0, y: 0, w: corner.x1 - corner.x0, h: corner.y1 - this.overlay.offsetTop });
    if (note) taken.push({ x: note.x0, y: note.top - up, w: note.x1 - note.x0, h: note.bottom - note.top + up + down });
    for (const band of this.#arranged.top) taken.push({ x: 0, y: band.top - up, w: pw, h: band.height + up + down });
    if (!this.#liveButton.hidden) { const b = this.#liveButton; taken.push({ x: b.offsetLeft - this.overlay.offsetLeft - this.#left, y: b.offsetTop - this.overlay.offsetTop, w: b.offsetWidth, h: ph }); }
    if (this.#layerKeyEnd) taken.push({ x: 0, y: ph - 10 - this.#footLift, w: this.#layerKeyEnd, h: ph });
    this.#tablesClear = taken;
    const resting: TableBox[] = [];
    const asks = lines.map(line => ({ line, at: this.#tableAtNow(line) })), pad = 2 * TABLE_PAD_Y;
    let lost = 0;
    const place = ({ line, at }: (typeof asks)[number], height: number, boxOf: (w: number, h: number) => { box: TableBox; place: TablePlace } | null): void => {
      const picture = this.#tablePicture(line.id), room = tableRoom(plot, at.scale);
      picture.set({ id: line.id, name: line.name, color: line.color, table: line.table! }, { width: Math.max(0, room.width - 2 * TABLE_PAD_X), height: Math.max(0, Math.min(room.height, Math.ceil(height)) - pad) }, at.scale, true, false, p, this.#dpr);
      if (!picture.height) { lost++; return; }
      const stands = boxOf(picture.width + 2 * TABLE_PAD_X, picture.height + pad);
      if (!stands) { lost++; return; }
      this.#tablesDrawn.push(this.#tableDrawn(line, { ...at, place: stands.place }, picture, stands.box, stands.box.y + TABLE_PAD_Y, false));
    };
    for (const where of TABLE_PLACES) {
      const here = asks.filter(a => a.at.place === where && a.at.dx === undefined); if (!here.length) continue;
      const shares = here.length > 1 ? shareOut(here.map(a => wholeHeight(a.line.table!, true, false) * a.at.scale + pad), ph * TABLES_SHARE_H) : [ph];
      here.forEach((a, k) => place(a, shares[k]!, (w, h) => { const at = settle(where, w, h, plot, taken, [...this.#legendParts, ...resting]); if (at) resting.push(at.box); return at; }));
    }
    const hand = this.#tableHand;
    for (const a of asks) if (a.at.dx !== undefined) place(a, ph, (w, h) => ({ place: a.at.place, box: hand?.id === a.line.id ? { x: Math.max(2, Math.min(plot.w - w - 2, hand.x)), y: Math.max(2, Math.min(ph - h - 2, hand.y)), w, h } : movedBox({ place: a.at.place, dx: a.at.dx!, dy: a.at.dy! }, w, h, plot) }));
    // Those with no room are counted in the legend, as its own are, never just gone. (Its line for them takes a little of the room: with it they
    // fit no better, and without it no worse, so the count does not go back and forth.)
    if (lost !== this.#tablesLost) { this.#tablesLost = lost; this.invalidateHover(); }
    // The one under the pointer comes to the front, so one another table covers can be read and taken.
    const lit = hand?.id ?? this.#tableHover, round = Math.min(6, this.#radius * 2), front = this.#tablesDrawn.findIndex(d => d.id === lit);
    if (front >= 0) this.#tablesDrawn.push(...this.#tablesDrawn.splice(front, 1));
    for (const d of this.#tablesDrawn) {
      if (!d.held) {
        // As dense as the legend's: columns of small figures over a bright map.
        ctx.globalAlpha = 0.92; ctx.fillStyle = p.panel; ctx.beginPath(); ctx.roundRect(d.box.x, d.box.y, d.box.w, d.box.h, round); ctx.fill(); ctx.globalAlpha = 1;
        d.picture.paint(ctx, d.box.x + TABLE_PAD_X, d.box.y + TABLE_PAD_Y);
      }
      if (d.id !== lit || !d.movable) continue;
      // Under the pointer it shows it is a thing of its own: its edge, and the corner that sizes it.
      const { x, y, w, h } = d.box, grip = gripOf(pinnedAt(d.at)), gx = grip.right ? x + w - 2.5 : x + 2.5, gy = grip.bottom ? y + h - 2.5 : y + 2.5, sx = grip.right ? -1 : 1, sy = grip.bottom ? -1 : 1;
      ctx.lineWidth = 1; ctx.setLineDash([]); ctx.strokeStyle = p.muted; ctx.beginPath(); ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, round); ctx.stroke();
      ctx.strokeStyle = p.text; ctx.beginPath(); for (const k of [3, 6]) { ctx.moveTo(gx + sx * k, gy); ctx.lineTo(gx, gy + sy * k); } ctx.stroke();
    }
    if (this.#tableHover !== null && !this.#tablesDrawn.some(d => d.id === this.#tableHover)) { this.#tableHover = null; this.#tableHoverRow = null; this.#tablePointer = null; }
    // Sized past the pointer's reach or snapped away from it, a table let go is no longer under it: its buttons go now, not at the next move.
    const left = this.#tableLeft; this.#tableLeft = null;
    if (left && !hand) { const hit = this.#tableUnder(left.x, left.y); this.#hoverTable(hit?.table.id ?? null, hit?.row ?? null, hit ? left : null); }
    this.#placeTableTools();
  }
  /** The table at (`x`, `y`) that a hand may take, the top one; `touch`: its sizing corner reaches a finger's width. */
  #tableUnder(x: number, y: number, touch = false): { table: TableDrawn; grip: boolean; row: number | null } | null {
    const reach = touch ? GRIP_TOUCH_PX : GRIP_PX;
    for (let k = this.#tablesDrawn.length - 1; k >= 0; k--) {
      const d = this.#tablesDrawn[k]!, b = d.box; if (!d.movable || x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) continue;
      const g = gripOf(pinnedAt(d.at));
      const grip = (g.right ? b.x + b.w - x : x - b.x) <= reach && (g.bottom ? b.y + b.h - y : y - b.y) <= reach;
      return { table: d, grip, row: grip ? null : d.picture.rowAt(y - d.picY) };
    }
    return null;
  }
  /** Whether presses are the tables' now: not while a tool is armed that takes the next press on the plot. */
  #tablesFree(): boolean { const st = this.store.state; return !this.range?.armed && !this.draw?.placing && !st.vwapAnchoring && !st.profileAnchoring; }
  #takeTable(at: Pt, touch = false): boolean {
    const hit = this.#tablesFree() ? this.#tableUnder(at.x, at.y, touch) : null; if (!hit) return false;
    this.#tableHand = { id: hit.table.id, kind: hit.grip ? 'size' : 'move', from: at, start: hit.table, moved: false, x: hit.table.box.x, y: hit.table.box.y, scale: hit.table.scale };
    this.#tableHover = hit.table.id; this.#tableHoverRow = null; this.#tablePointer = null; this.invalidateHover();
    return true;
  }
  #pullTable(at: Pt): void {
    const hand = this.#tableHand; if (!hand) return;
    const dx = at.x - hand.from.x, dy = at.y - hand.from.y;
    if (!hand.moved && Math.hypot(dx, dy) < DRAG_MIN_PX) return;
    hand.moved = true;
    if (hand.kind === 'size') hand.scale = pulledScale(pinnedAt(hand.start.at), { box: hand.start.box, scale: hand.start.scale }, dx, dy); else { hand.x = hand.start.box.x + dx; hand.y = hand.start.box.y + dy; }
    this.invalidateHover();
  }
  /** The hand lets the table go: where it is now, or how large, is kept with the script; `keep` false puts it back as it was taken. */
  #dropTable(keep = true): void {
    const hand = this.#tableHand; if (!hand) return;
    const now = this.#tablesDrawn.find(d => d.id === hand.id);
    this.#tableHand = null; this.invalidateHover();
    if (!keep || !hand.moved || !now) return;
    const { asked, spot } = hand.start, next: TableSpot = { ...spot };
    if (hand.kind === 'size') {
      // Near the script's own size is the script's own size.
      const own = SIZE_SCALE[asked.size ?? 'normal'];
      if (Math.abs(hand.scale - own) < 0.03) delete next.scale; else next.scale = { by: Math.round(hand.scale * 1000) / 1000, was: asked.size ?? '' };
      // A moved one grew from its top left: where that leaves it is where it stands now.
      if (now.at.dx !== undefined) next.at = { ...spotAt(now.box, this.#tablePlot(), []), was: asked.place ?? '' };
    } else {
      const plot = this.#tablePlot(), others = this.#tablesDrawn.filter(d => d.id !== hand.id && !d.held && d.at.dx === undefined).map(d => d.box);
      const rests = TABLE_PLACES.map((place: TablePlace) => ({ place, ...(place === 'top left' ? this.#legendTableAt : restBox(place, now.box.w, now.box.h, plot, [...this.#tablesClear, ...others])) }));
      // Let go on the legend it goes into it, its place at the top left, rather than lie over the prices and the scripts' buttons.
      const onLegend = this.#legendParts.some(b => now.box.x < b.x + b.w - 8 && now.box.y < b.y + b.h - 8), at = onLegend ? { place: 'top left' as const, dx: undefined } : spotAt(now.box, plot, rests);
      if (at.dx === undefined && at.place === (asked.place ?? 'top left')) delete next.at; else next.at = { ...at, was: asked.place ?? '' };
    }
    this.onTable?.spot(hand.id, next.at || next.scale ? next : null);
  }
  /** The small buttons beside the table under the pointer: the whole of it where some is left out, back to where its script has it, fold it away. */
  #bindTableTools(): void {
    const box = this.#tableTools, key = (cls: string, words: string, run: (id: string, b: HTMLElement) => void): HTMLButtonElement => { const b = el('button', { type: 'button', class: cls, ariaLabel: words, tip: words }); b.onclick = () => { const id = this.#tableHover; if (id !== null) run(id, b); }; return b; };
    box.hidden = true; box.setAttribute('data-no-capture', '');
    box.append(key('table-whole', t('Show the whole table'), (id, b) => this.onTable?.open(id, b)), key('table-back', t('Back to the script\'s own place and size'), id => { this.#hoverTable(null); this.onTable?.spot(id, null); }), key('table-fold', t('Fold this script\'s table away'), id => { this.#hoverTable(null); this.onTable?.fold(id); }));
    box.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch' && e.relatedTarget !== this.overlay) this.#hoverTable(null); });
  }
  #tableToolsKey = '';
  #placeTableTools(): void {
    const box = this.#tableTools, d = this.#tableHand?.moved ? undefined : this.#tablesDrawn.find(x => x.id === this.#tableHover && x.movable);
    const key = d ? `${d.id}|${Math.round(d.box.x)},${Math.round(d.box.y)},${Math.round(d.box.w)}|${d.cut}|${d.spot !== null}|${this.#left}|${this.#tablePlot().w}` : '';
    if (key === this.#tableToolsKey) return;
    this.#tableToolsKey = key;
    setHidden(box, !d); if (!d) return;
    setHidden(box.querySelector<HTMLElement>('.table-whole')!, !d.cut); setHidden(box.querySelector<HTMLElement>('.table-back')!, d.spot === null);
    // Beside it, toward the side with room, touching it so the pointer never leaves the two on its way.
    const w = box.offsetWidth, x = d.box.x + d.box.w + w <= this.#tablePlot().w ? d.box.x + d.box.w : d.box.x - w;
    box.style.left = `${Math.round(this.overlay.offsetLeft + this.#left + x)}px`; box.style.top = `${Math.round(this.overlay.offsetTop + d.box.y)}px`;
  }
  /** Where each table stands now, in page pixels, for a check from outside (`__hlm`). */
  get tableBoxes(): { id: string; x: number; y: number; w: number; h: number; scale: number; cut: boolean }[] { const r = this.overlay.getBoundingClientRect(); return this.#tablesDrawn.map(d => ({ id: d.id, x: r.left + this.#left + d.box.x, y: r.top + d.box.y, w: d.box.w, h: d.box.h, scale: d.scale, cut: d.cut })); }
  #hoverTable(id: string | null, row: number | null = null, pt: Pt | null = null): void {
    const nextRow = id === null ? null : row;
    const nextPt = id === null ? null : pt;
    const samePt = this.#tablePointer === nextPt || (!!this.#tablePointer && !!nextPt && this.#tablePointer.x === nextPt.x && this.#tablePointer.y === nextPt.y);
    if (id === this.#tableHover && nextRow === this.#tableHoverRow && samePt) return;
    this.#tableHover = id; this.#tableHoverRow = nextRow; this.#tablePointer = nextPt; this.invalidateHover();
  }
  /**
   * Resolves the stationary or moving pointer against the current frame's laid-out `#tablesDrawn`, highlights the hovered data row in place,
   * and paints its price band (`table.row(..., band=[lo, hi])`) underneath the legend and cards via `destination-over`.
   */
  #paintTableBand(ctx: CanvasRenderingContext2D, pw: number, ph: number): void {
    if (this.#tableHand || this.#tableHover === null || !this.#tablesFree()) return;
    const hit = this.#tablePointer ? this.#tableUnder(this.#tablePointer.x, this.#tablePointer.y) : null;
    const d = hit && hit.table.id === this.#tableHover ? hit.table : null;
    const row = hit && hit.table.id === this.#tableHover ? hit.row : null;
    this.#tableHoverRow = row;
    if (!d || row === null) return;
    const band = d.asked.bands?.[row];
    if (!band) return;
    const p = this.#palette;
    // Highlight the visible row inside the card itself (on top of its plate, under nothing else).
    const rect = d.picture.rowRect(row);
    if (rect) {
      ctx.save();
      ctx.fillStyle = p.text; ctx.globalAlpha = 0.12;
      ctx.fillRect(d.box.x + (d.held ? 2 : 2), d.picY + rect.y, d.box.w - 4, rect.h);
      ctx.restore();
    }
    const yHi = this.view.yOf(band.hi, ph), yLo = this.view.yOf(band.lo, ph);
    const y0 = Math.max(0, Math.min(yHi, yLo)), y1 = Math.min(ph, Math.max(yHi, yLo));
    if (y1 <= y0) return;
    const color = band.color || p.text;
    const regions = this.bandRegions().filter(r => !r.solo);
    const edgeRight = Math.max(pw, ...regions.map(r => r.x1));
    ctx.save();
    // Paint strictly underneath the already-drawn legend and table cards on the hover canvas.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = color; ctx.globalAlpha = 0.11;
    ctx.fillRect(0, y0, pw, y1 - y0);
    // Also light up the matching slice of any visible liquidation stripes / columns beside the plot.
    ctx.globalAlpha = 0.24;
    for (const r of regions) {
      const ry0 = Math.max(r.top, y0), ry1 = Math.min(ph, y1);
      if (ry1 > ry0) ctx.fillRect(r.x0, ry0, r.x1 - r.x0, ry1 - ry0);
    }
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.globalAlpha = 0.7; ctx.setLineDash([]);
    ctx.beginPath();
    for (const yRaw of [yHi, yLo]) {
      if (yRaw < 0 || yRaw > ph) continue;
      const y = Math.round(yRaw) + 0.5;
      ctx.moveTo(0, y); ctx.lineTo(edgeRight, y);
    }
    ctx.stroke();
    // Price tags on the plot's right edge for visible band endpoints only (never an off-screen midpoint), with contrast via textOn().
    // Switch back to source-over so the pill text draws on top of its own pill fill (destination-over would put text behind the fill).
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    const ink = textOn(color, 1, p);
    const pill = (at: number, yRaw: number): void => {
      if (yRaw < 8 || yRaw > ph - 8) return;
      const text = fmtPrice(at), w = ctx.measureText(text).width + 10, x = this.#plotEnd(pw) - 2;
      ctx.globalAlpha = 0.92; ctx.fillStyle = color; ctx.fillRect(x - w, yRaw - 8, w, 16);
      ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.fillText(text, x - 5, yRaw + 0.5);
    };
    const hiVis = yHi >= 8 && yHi <= ph - 8, loVis = yLo >= 8 && yLo <= ph - 8;
    if (y1 - y0 >= 18) { if (hiVis) pill(band.hi, yHi); if (loVis) pill(band.lo, yLo); }
    else if (hiVis) pill(band.hi, yHi);
    else if (loVis) pill(band.lo, yLo);
    ctx.restore();
  }

  /**
   * The legend's depth row (`#paintLegend`) for a start `since`, in the legend's `room` (`dy` its drop under the corner buttons): its lines
   * and the width it takes in the plate. The plate is one rectangle from the title down, so beside the corner buttons the row keeps to the
   * legend's room and stops short of them (a phone's Draw key too, which `room` does not know): a row wider than the others would carry the
   * plate's top edge behind them; where the plate stands under the buttons it has the legend's whole room, as every row has. Asked only while
   * the row shows, and worked out again only when the start, whether it falls on today, the room, the language or the zone change: the
   * pointer's layer draws the legend on every move.
   */
  #depthRow(wide: (words: string) => number, since: number, room: number, dy: number, levels = false): { lines: readonly string[]; width: number } {
    const cornerBox = this.#cornerTools(this.plotW), depthRoom = Math.round(Math.max(40, (cornerBox && !dy ? Math.min(room, cornerBox.x0 - 20) : room) - 12));
    const now = pageNow(), key = `${since}|${dayNumber(since) === dayNumber(now)}|${depthRoom}|${language()}|${timeZone()}|${levels}`;
    if (this.#depthHeld?.key !== key) {
      const lines = depthStartLines(wide, since, now, depthRoom, levels);
      this.#depthHeld = { key, lines, width: lines.length ? 12 + Math.max(...lines.map(wide)) : 0 };
    }
    return this.#depthHeld;
  }

  /** Plan only when the data or a whole minute of the view changes; pointer redraws never scan coverage or start a read. */
  #ensureOverview(state: AppState): void {
    if (!state.show.candles || this.#suspended || this.root.hidden || document.hidden) { this.#overview = false; this.#overviewShown = false; this.hub.priceHistory.stop(); return; }
    const v = this.view, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, now = Date.now(), history = this.hub.priceHistory;
    // While scripts run they read the candles drawn (`candlesDrawn`) and some before the left edge, so a line is already worked out where the view
    // begins (Karl, 2026-11-03: the VWAP script began at the 500th candle back, wherever that fell): those are asked for too.
    const warm = this.scriptsReading() ? SCRIPT_WARM_BARS : 0;
    // Candles longer than the chart's while zoomed out (`drawnTf`): their length, so the exchange's candles before the chart's own are as long. Not
    // for a line, which keeps its own resolution, nor for a type only previewed in the menu.
    const wide = state.chartType === 'line' ? tf : drawnTimeframe(tf, v.t1 - v.t0, this.plotW).ms;
    const key = `${state.marketId}|${state.seriesInstrument}|${tf}|${Math.floor(v.t0 / 60_000)}|${Math.ceil(v.t1 / 60_000)}|${Math.floor(now / 60_000)}|${this.plotW}|${history.answer?.tfMs ?? 0}|${warm}|${wide}`;
    let context = this.#overviewContext;
    if (!context || context.key !== key || context.candles !== state.candles) {
      // The candles that are drawn, whichever market they are of: the line is cut on exactly these, so a line is planned only where it will show
      // (and, for the scripts, where their warm-up before the view lies: drawn there, it is off the screen).
      const wanted = priceOverviewNeeded(state.candles, tf, { t0: v.t0 - warm * tf, t1: v.t1 }, this.plotW, now);
      this.#overviewTarget = wanted ? priceTarget(currentCoin(), state.marketId, kindOf(state.markets, state.marketId) ?? 'perp') : null;
      const window = wanted && this.#overviewTarget ? priceWindow(v, this.plotW, now, history.answer?.tfMs, tf, warm, wide > tf ? wide : 0) : null;
      // Shown (its legend, its line) only where the view itself needs it, not for the scripts' warm-up alone, which lies off the screen (Sol).
      const shown = warm > 0 ? priceOverviewNeeded(state.candles, tf, v, this.plotW, now) : wanted;
      context = this.#overviewContext = { key, candles: state.candles, window, shown };
    }
    this.#overview = context.window !== null && this.#overviewTarget !== null;
    this.#overviewShown = this.#overview && context.shown;
    if (this.#overview && context.window && this.#overviewTarget) history.ensure(this.#overviewTarget, context.window, () => { this.#fitOverview(); this.invalidate(); });
    else history.stop();
    if (this.#overview) this.#fitOverview();
  }

  #overviewRuns(): PricePoint[][] {
    const answer = this.hub.priceHistory.answer; if (!this.#overview || !answer) return [];
    const at = pageNow(), cut = replaying() || answer.asOf > at ? Math.floor(at / 1000) : 0;
    if (!this.#overviewPoints || this.#overviewPoints.answer !== answer || this.#overviewPoints.cut !== cut) this.#overviewPoints = { answer, cut, runs: pricePoints(answer, at, replaying()) };
    return this.#overviewPoints.runs;
  }

  /**
   * The line without the parts where the chart draws candles (Karl, 2026-10-24: the line across the candles was noise; it is for where the
   * chart has none): cut at the candles' edge, taken up after a gap in them. The candles that count are the ones drawn, `state.candles`.
   */
  #overviewLine(state: AppState): { t: number; price: number }[][] {
    const runs = this.#overviewRuns(), candles = state.candles, tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    // The candles' coverage changes when one starts or the series is replaced, never when the forming one moves: the key names those.
    const key = `${candles.length}|${candles[0]?.[0] ?? 0}|${candles[candles.length - 1]?.[0] ?? 0}|${tfMs}`;
    if (this.#overviewDrawn?.runs !== runs || this.#overviewDrawn.key !== key) { const covered = candleCoverage(candles, tfMs); this.#overviewDrawn = { runs, key, drawn: uncoveredRuns(runs, covered), covered }; }
    return this.#overviewDrawn.drawn;
  }

  /** Whether the price history is drawn as candles: it is of the chart's timeframe and of the market the chart's candles are of. */
  #historyAsCandles(state: AppState, answer: PriceHistoryAnswer): boolean {
    return answer.tfMs === (TIMEFRAMES[state.timeframe] ?? 3_600_000) && answer.instrumentId === priceInstrument(state.seriesInstrument || state.marketId);
  }

  /**
   * The exchange's candles of the chart's own timeframe and market where the chart's candles do not reach (before them, in a hole between
   * them, or all of them while the chart's are on their way), from the price history (Karl, 2026-10-28: history drawn as the recorded
   * candles are, not as a line). They are drawn as candles, said under the pointer, caught by the magnet and added to the Volume bars as
   * the candles' part. None while the history is coarser (a long view: the line stands in for it) or of another market (its line is dashed).
   */
  historyCandles(state: AppState): readonly CandleRow[] {
    const answer = this.hub.priceHistory.answer, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    if (!this.#overview || !answer || !answer.candles.length || !this.#historyAsCandles(state, answer)) return [];
    const candles = state.candles, at = pageNow(), replay = replaying(), cut = replay ? Math.floor(at / tf) : 0;
    const key = coverageKey(candles, cut);
    if (this.#history?.answer !== answer || this.#history.key !== key) this.#history = { answer, key, rows: historyRows(answer, candles, tf, at, replay) };
    return this.#history.rows;
  }

  /** The chart's candles with the exchange's before them and in their holes (`historyCandles`), in time order. */
  candlesDrawn(state: AppState): readonly CandleRow[] {
    const history = this.historyCandles(state), candles = state.candles;
    if (!history.length) return candles;
    if (this.#allCandles?.history !== history || this.#allCandles.candles !== candles) this.#allCandles = { history, candles, rows: withHistory(history, candles) };
    return this.#allCandles.rows;
  }

  /**
   * The price history's answer where its bars are the candles before the chart's own while zoomed out: coarser than the chart's candles, of the
   * market they are of, and needed for the view (`#overviewShown`). Null otherwise (another market's history is the dashed line), and for one
   * held from a wider view (`barsFitView`).
   */
  #coarseAnswer(state: AppState): PriceHistoryAnswer | null {
    const a = this.hub.priceHistory.answer, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, v = this.view;
    return this.#overviewShown && a !== null && a.candles.length > 0 && a.tfMs > tf && a.instrumentId === priceInstrument(state.seriesInstrument || state.marketId)
      && barsFitView(a.tfMs, drawnTimeframe(tf, v.t1 - v.t0, this.plotW).ms, this.#overviewContext?.window?.tfMs ?? 0) ? a : null;
  }

  /**
   * How long the candles drawn are: the chart's own; zoomed out until a slot has no room for a candle (`candleMinPx`), the shortest
   * longer timeframe whose slots have (the Volume bars' rule, `drawnTimeframe`), or the price history's bars before the chart's candles where
   * they are longer still. The chart's own for a line, which runs through the closes at any zoom.
   */
  drawnTf(state: AppState = this.store.state): number {
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    if (this.#drawnType(state) === 'line' || !(this.plotW > 0)) return tf;
    const v = this.view, wide = drawnTimeframe(tf, v.t1 - v.t0, this.plotW).ms;
    return wide > tf ? Math.max(wide, this.#coarseAnswer(state)?.tfMs ?? 0) : tf;
  }
  /** Whether the candles drawn are longer ones (`drawnTf`), with room for a stick at least (`stickMinPx`). */
  #zoomedShown(state: AppState): boolean {
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, zoom = this.drawnTf(state), v = this.view;
    return zoom > tf && this.plotW * zoom / (v.t1 - v.t0) >= stickMinPx(screenRatio());
  }

  /**
   * The candles drawn while zoomed out (`zoomed-candles.ts`): the chart's added up into candles of `tf`, the price history's before them. Made
   * again when either changes; a live update of the candle under way (the chart's candles the same but for their last) only makes the newest
   * longer candle again. In a replay, made again as the moment shown passes the end of a price-history bar.
   */
  zoomedRows(state: AppState, tf: number): readonly CandleRow[] {
    const drawn = this.candlesDrawn(state), answer = this.#coarseAnswer(state), held = this.#zoomed, chart = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    // The longer candle under way, by the page's clock: when it closes they are made again (a quiet market makes no new chart candle then).
    const now = pageNow(), forming = Math.floor(now / tf) * tf, cut = replaying() ? Math.floor(now / (answer?.tfMs ?? tf)) : 0;
    if (held && held.answer === answer && held.tf === tf && held.chart === chart && held.cut === cut && held.forming === forming) {
      if (held.drawn === drawn) return held.rows;
      // A live update of the candle under way (every other row the very same one: a refresh that put new rows at the same times is not one,
      // Sol, review 2026-11-11): only the newest longer candle again, while the chart's candles begin before it (so it is theirs).
      const newest = drawn[drawn.length - 1], last = held.rows[held.rows.length - 1];
      if (newest && last && sameButLast(held.drawn, drawn) && last[0] === forming && Math.floor(newest[0] / tf) * tf === forming && drawn[0]![0] < last[0]) {
        const rows = held.rows.slice(0, -1); rows.push(newestCandle(drawn, tf));
        this.#zoomed = { ...held, drawn, rows };
        return rows;
      }
    }
    const rows = zoomedCandles(drawn, chart, tf, answer ? { rows: answer.candles, ms: answer.tfMs } : null, now, replaying() ? now : Infinity);
    this.#zoomed = { drawn, chart, answer, tf, cut, forming, rows };
    return rows;
  }

  /**
   * `candlesDrawn` for the scripts, with a memo of its own: they read the store's candles, and the map draws a replay from candles cut to its
   * moment, so one memo for both was built again at every frame and the scripts ran as often (Sol, 2026-11-03). The same series either way.
   */
  scriptCandles(state: AppState): readonly CandleRow[] {
    const long = this.#scriptLong(state);
    if (long) return long;
    const answer = this.hub.priceHistory.answer, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, candles = state.candles;
    if (!this.#overview || !answer || !answer.candles.length || !this.#historyAsCandles(state, answer)) return candles;
    const at = pageNow(), replay = replaying(), cut = replay ? Math.floor(at / tf) : 0, held = this.#scriptRows;
    if (held?.answer === answer && held.candles === candles && held.cut === cut) return held.rows;
    // The history rows as the map holds them when its coverage is the same (`coverageKey`), so the scripts read the series the map draws.
    const key = coverageKey(candles, cut), history = held?.answer === answer && held.key === key ? held.history : historyRows(answer, candles, tf, at, replay);
    const rows = history.length ? withHistory(history, candles) : candles;
    this.#scriptRows = { answer, candles, cut, key, history, rows };
    return rows;
  }
  #scriptRows: { answer: PriceHistoryAnswer; candles: readonly CandleRow[]; cut: number; key: string; history: readonly CandleRow[]; rows: readonly CandleRow[] } | null = null;
  /** Told when the scripts' candles from the exchange change how they stand (`scriptBarsState`): the scripts look again (set by the page). */
  onScriptHistory: () => void = () => {};
  #scriptLongRows: { base: string; candles: readonly CandleRow[]; rows: readonly CandleRow[] } | null = null;
  #scriptStateKey = '';
  /**
   * The chart market's candles the scripts read (`script/bars.ts`, `state.scriptBars`): the exchange's, of the chart's timeframe, from
   * `scriptStart` (it moves a chunk at a time, so a script runs from its first candle once a chunk, not at every candle), the chart's own
   * candles after them and in their place where both have one; in a replay none after the moment shown. Asked for once the map has its first
   * data, through the venue's queue, and handed over only once they reach the start or hold all the exchange has: never while they are being
   * read, each part of which would be another first candle for every script. Null while they are not there or cannot be (the chart's market
   * has no history the page can read, the chart shows another market's candles, a view all before the start): the scripts read the
   * chart's candles and the price history as before.
   */
  #scriptLong(state: AppState): readonly CandleRow[] | null {
    const r = this.#scriptReading(state);
    this.#scriptLoaded(r.state);
    if (!r.h || (r.state.state !== 'ready' && r.state.state !== 'short')) return null;
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, candles = state.candles, replay = replaying(), at = pageNow(), cut = replay ? Math.floor(at / tf) : 0;
    // A view (nearly) all before the start keeps the price history's candles for it; one that reaches across the start keeps these, which
    // hold far more than one read of the price history (2,000 candles) would.
    if (this.view.t1 < r.start + SCRIPT_WARM_BARS * tf) return null;
    // Made again when the history changes, the start moves, a candle begins or the chart's candles are replaced; a live update of the
    // candle under way (the series' last: the history's bars all start before it) only puts the new one in its place (Karl's advisor,
    // 2026-11-10: filtering 10,000 bars at every trade).
    const held = this.#scriptLongRows, last = candles[candles.length - 1]![0];
    const base = `${r.h.version}|${r.start}|${cut}|${candles.length}|${candles[0]![0]}|${last}`;
    // A live update keeps every candle but the last as the same row (`mergeLive`): a list read again, whose rows are new, is built again
    // (`liveUpdate`).
    if (held && held.base === base && (held.candles === candles || liveUpdate(held.candles, candles, held.rows))) {
      if (held.candles === candles) return held.rows;
      const rows = held.rows.slice(0, -1); rows.push(candles[candles.length - 1]!);
      this.#scriptLongRows = { ...held, candles, rows };
      return rows;
    }
    const starts = new Set(candles.map(c => c[0]));
    const history = r.h.bars.filter(b => b[0] >= r.start && b[0] < last && !starts.has(b[0]) && (!replay || b[0] + tf <= at));
    const own = candles.filter(c => c[0] >= r.start);
    const rows = history.length ? withHistory(history, own) : own;
    this.#scriptLongRows = { base, candles, rows };
    return rows;
  }
  /** Where the scripts' candles from the exchange stand (`ScriptBarsState`), asking for them when they are wanted and the map has its first data. */
  #scriptReading(state: AppState): { h: KeyLevelHistory | null; start: number; state: ScriptBarsState } {
    const bars = state.scriptBars, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, start = scriptStart(Date.now(), tf, bars);
    const target = historyTarget(state.marketId, currentCoin());
    const none = (market: string): { h: null; start: number; state: ScriptBarsState } => ({ h: null, start, state: { state: 'none', have: 0, want: bars, market } });
    if (!target?.own || state.seriesInstrument !== state.marketId) return none(target ? `${venueLabel(target.id)} ${target.listing.symbol}` : '');
    const h = this.hub.scriptHistory(tf, bars, target.id), market = `${venueLabel(target.id)} ${target.listing.symbol}`;
    // The chart's own candles not in yet: whose market they are of is not settled, so nothing is asked.
    if (!state.candles.length) return { h: null, start, state: { state: 'loading', have: 0, want: bars, market } };
    // Not before the map's first columns, on a page reading the exchanges itself too (every visitor runs the VWAP starter).
    if (!this.hub.firstColumnsPending()) h.ensure(target, start, tf, () => this.#scriptLoaded(this.#scriptReading(this.store.state).state));
    if (h.id !== target.id || h.barMs !== tf) return { h: null, start, state: { state: 'loading', have: 0, want: bars, market } };
    const have = h.bars.length - lowerBound(h.bars, start), reach = h.reach(start);
    if (h.state === 'unavailable') return { h: null, start, state: { state: 'failed', have, want: bars, market } };
    if (reach === 'yes') return { h, start, state: { state: 'ready', have, want: bars, market } };
    if (reach === 'never' && (h.exhausted || h.limited) && h.bars.length) return { h, start, state: { state: 'short', have, want: bars, market } };
    return { h: null, start, state: { state: reach === 'never' ? 'failed' : 'loading', have, want: bars, market } };
  }
  /** Where the scripts' candles from the exchange stand, for the Scripts panel. */
  scriptBarsState(): ScriptBarsState { return this.#scriptReading(this.store.state).state; }
  /** The scripts look again when how their candles stand changes (a read came, they are whole), not at every frame. */
  #scriptLoaded(st: ScriptBarsState): void {
    const key = `${st.state}|${st.state === 'loading' ? Math.floor(st.have / 5_000) : st.have}|${st.want}|${st.market}`;
    if (key !== this.#scriptStateKey) { this.#scriptStateKey = key; queueMicrotask(() => this.onScriptHistory()); }
  }

  #fitOverview(): void {
    // Not while the tour's picture has the view: it is put back as it was, and the fit is made then (Sol, 2026-11-03).
    if (this.#demo) return;
    const pending = this.#priceFit, v = this.view, answer = this.hub.priceHistory.answer;
    if (!pending || !answer || !this.#overviewTarget) return;
    if (!sameBounds(v, pending.bounds)) { this.#priceFit = null; return; }
    const bounds = priceBounds(answer, this.#overviewTarget.id, v, pageNow(), replaying());
    if (!bounds) return;
    const next = overviewFitPrices(pending, bounds);
    v.p0 = next.p0; v.p1 = next.p1; this.#priceFit = null; this.#rasteredKey = '';
  }

  #overviewLegend(state: AppState): string {
    if (!this.#overviewShown) return '';
    const h = this.hub.priceHistory, a = h.answer, target = this.#overviewTarget;
    let text = '';
    if (a?.candles.length && target) {
      const tf = Object.entries(PRICE_TIMEFRAMES).find(([, ms]) => ms === a.tfMs)?.[0] ?? '';
      const market = `${venueLabel(a.instrumentId)} ${target.listing.symbol} ${target.kind === 'spot' ? t('Spot') : t('Perp')}`;
      text = t('Price · {market} · {timeframe}', { market, timeframe: tf });
      // The price only where the line is drawn: over a candle the candle says it, and the line's close would be one nothing on the chart shows.
      this.#overviewLine(state);
      const at = state.hover?.t ?? Math.min(pageNow(), this.view.t1);
      const point = this.#historyAsCandles(state, a) || isCovered(this.#overviewDrawn?.covered ?? [], at) || (this.#zoomedShown(state) && this.#coarseAnswer(state) === a) ? null : pricePointAt(this.#overviewRuns(), at, a.tfMs);
      if (point) text += `  ${fmtPrice(point.price)}`;
    }
    const status = h.status === 'stale' ? t('Price history is stale; trying again in a minute.') : h.status === 'failed' ? t('Price history could not be loaded; trying again in a minute.') : h.status === 'empty' ? t('No price history for this time.') : !a?.candles.length ? t('Reading price history…') : '';
    return [text, status].filter(Boolean).join('  ·  ');
  }

  /** A true price series; separate paths preserve exchange gaps and never splice a reference market into the selected market's live trades. */
  #paintOverview(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const answer = this.hub.priceHistory.answer; if (!this.#overviewShown || !answer || this.#historyAsCandles(state, answer)) return;
    // Zoomed out, the chart market's history is drawn as candles (`zoomedRows`); another market's stays the dashed line.
    if (this.#zoomedShown(state) && this.#coarseAnswer(state) === answer) return;
    const runs = this.#overviewLine(state), v = this.view, p = this.#palette;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.9 * (1 - 0.85 * this.#lodFrame.barAlpha);
    if (priceInstrument(state.marketId) !== answer.instrumentId) ctx.setLineDash([5, 3]);
    ctx.beginPath();
    for (const run of runs) {
      let started = false;
      for (const point of run) {
        if (point.t < v.t0 - answer.tfMs || point.t > v.t1 + answer.tfMs) continue;
        const x = v.xOf(point.t, pw), y = v.yOf(point.price, ph);
        if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; }
      }
    }
    ctx.lineWidth = 3.5; ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.85)'; ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = p.dark ? '#ffffff' : '#111318'; ctx.stroke(); ctx.restore();
  }

  /**
   * Where the recorded depth begins, when that is inside the view: a page that reads the exchanges itself records only while it is
   * open, so the map to the left of this line is empty by nature and the line says so rather than leaving it to look broken.
   */
  /**
   * The price lines through the dust: the chart market's (its orders reduced to each pixel column's first, extremes and last price, over a
   * dark edge so it reads over any colour), and with Venue lines every other market shown, faint. Before the page held orders, the chart
   * market's line comes dashed from its prices a second where the flow column holds them. A line breaks where its market traded nothing
   * for ten seconds (or three columns).
   */
  #paintTrace(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const tape = this.hub.tape;
    if (!this.#dustOn(state) || !tape) return;
    const v = this.view, p = this.#palette, ms = (v.t1 - v.t0) / pw, c0 = Math.floor(v.t0 / ms), c1 = Math.ceil(v.t1 / ms), gap = traceGapColumns(ms);
    const fade = 1 - 0.85 * this.#lodFrame.barAlpha;
    if (fade <= 0.02) return;
    const stroke = (runs: number[][], color: string, width: number, alpha: number): void => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha * fade; ctx.beginPath();
      for (const run of runs) for (let i = 0; i < run.length; i += 2) { const x = v.xOf((run[i]! + 0.5) * ms, pw), y = v.yOf(run[i + 1]!, ph); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    };
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.lineJoin = 'round';
    if (tape.written > 0) this.#trace.update(tape, v.t0, v.t1, ms);
    const chart = tape.ids.indexOf(state.marketId);
    if (state.tradeBubbles.venueLines && tape.written > 0) {
      const colors = curveColors(p, 8), shown = instrumentShown(state);
      tape.ids.forEach((id, i) => { if (i !== chart && shown(id)) stroke(this.#trace.path(i, c0, c1, gap), colors[i % colors.length]!, 1, 0.55); });
    }
    // Before the orders held, the chart market's prices a second, dashed (they are averages over a second, not each order).
    const held = tape.written > 0 ? (tape.segments[0]?.from ?? v.t1) : v.t1, series = this.hub.flow.get(state.marketId);
    const slot = pw * (TIMEFRAMES[state.timeframe] ?? 3_600_000) / (v.t1 - v.t0);
    if (series && traceFits(slot, isPhone()) && held > v.t0 && (Math.min(v.t1, held) - v.t0) / 1000 <= 200_000) {
      // Worked out again only when the market, the zoom, the seconds in view or the flow held change: never for a pointer move.
      const s0 = Math.floor(v.t0 / 1000), s1 = Math.floor(Math.min(v.t1, held) / 1000), key = `${state.marketId}|${ms}|${s0}|${s1}|${this.hub.flow.loads}`;
      if (this.#secondsRuns?.key !== key) this.#secondsRuns = { key, runs: secondsPath(sec => series.ownPrice(sec), s0, s1, ms, 10) };
      const runs = this.#secondsRuns.runs;
      ctx.setLineDash([4, 3]); stroke(runs, p.bg, 3, 0.5); stroke(runs, p.dark ? '#ffffff' : '#111318', 1.2, 0.75); ctx.setLineDash([]);
    }
    // Neutral, never a side's colour (a theme's text colour can be the buy green): white over a dark map, near-black over a light one.
    const ink = p.dark ? '#ffffff' : '#111318';
    if (chart >= 0) { const runs = this.#trace.path(chart, c0, c1, gap); stroke(runs, p.bg, 3.5, 0.6); stroke(runs, ink, 1.5, 0.95); }
    ctx.restore();
  }

  /** Where the anchored columns begin: a dashed line in the profile colour, named with when the window was taken. */
  #paintProfileAnchor(ctx: CanvasRenderingContext2D, pw: number, ph: number, p: Palette): void {
    const a = this.store.state.show.traded ? this.anchoredWindow() : null, v = this.view;
    if (!a || a.state || !(a.from > v.t0 && a.from < v.t1)) return;
    const x = Math.round(v.xOf(a.from, pw)) + 0.5;
    ctx.save(); ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.strokeStyle = p.poc; ctx.globalAlpha = 0.7; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); ctx.setLineDash([]);
    // Under the legend, the corner buttons and the line credited under the legend, on a box as the lines' labels are.
    const text = t('Profiles from here, updated {time}', { time: clock(a.to) }), y = Math.max(6, this.#legendBox.bottom + 22), w = ctx.measureText(text).width;
    ctx.globalAlpha = 0.85; ctx.fillStyle = p.panel; ctx.fillRect(x + 2, y - 2, w + 6, 15);
    ctx.fillStyle = p.poc; ctx.globalAlpha = 1; ctx.fillText(text, x + 5, y);
    ctx.restore();
  }

  /** Where the live trades begin (the page opened, or the ring let the oldest go), and each gap after the price line breaks at: a dotted line and a short note. */
  #paintTapeStart(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number, p: Palette): void {
    const tape = this.hub.tape, v = this.view;
    if (!this.#dustOn(state) || !tape || !tape.segments.length) return;
    const from = Math.max(tape.segments[0]!.from, tape.heldFrom), marks = [{ t: from, label: t('live trades from {time}', { time: clock(from) }) }];
    for (const at of gapMarks(tape.segments, from, (v.t1 - v.t0) / pw)) marks.push({ t: at, label: t('gap in live trades') });
    ctx.save(); ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
    for (const m of marks) {
      if (!(m.t > v.t0 && m.t < v.t1)) continue;
      const x = Math.round(v.xOf(m.t, pw)) + 0.5;
      ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.5; ctx.setLineDash([1, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); ctx.setLineDash([]);
      // Beside the block of the next hour the words have no room right of a line near "now": they stand left of it, over the volume bars.
      const w = this.#blockAt ? ctx.measureText(m.label).width : 0, left = this.#blockAt !== null && x + 5 + w > this.#plotEnd(pw), foot = left && this.volumeTop !== null ? this.volumeTop - 3 : ph - 6 - (x < this.#layerKeyEnd ? this.#footLift : 0);
      ctx.textAlign = left ? 'right' : 'left';
      if (left) { ctx.fillStyle = p.bg; ctx.globalAlpha = 0.8; ctx.fillRect(x - 8 - w, foot - 12, w + 6, 14); }
      ctx.fillStyle = p.muted; ctx.globalAlpha = 0.85; ctx.fillText(m.label, left ? x - 5 : x + 5, foot);
    }
    ctx.restore();
  }

  /**
   * Where the map's recorded depth begins (`Hub.depthSince`): a dashed line at the moment, nothing left of which has depth to draw. Its words
   * are the legend's last row (`#paintLegend`, `depthStartLines`), which keeps its place whatever the line does (Karl, 2026-11-26: printed
   * beside the line they moved with every drag and landed among the legend's lines).
   */
  #paintHistoryStart(ctx: CanvasRenderingContext2D, pw: number, ph: number, p: Palette, state: AppState): void {
    const since = this.#mapRecordedFrom(state), v = this.view;
    if (!(since > v.t0 && since < v.t1)) return;
    const x = Math.round(v.xOf(since, pw)) + 0.5;
    ctx.save();
    ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.55; ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
  }

  /**
   * Liquidation levels (the Chart deck's Liq levels): the prices that would liquidate Hyperliquid's open BTC positions (the levels file,
   * from HyperTracker's snapshots), as a stripe right of the live edge so the heatmap's past keeps its own colours: what waits ahead of the
   * price, gone once price trades through it; a note under the legend says where they come from and how old they are. `pw`: where all of it ends, at
   * the plot's edge or before the block of the next hour.
   */
  #paintLiquidationLevels(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const src = this.hub.liqLevels, p = this.#palette, v = this.view, view = liveView(state.liqLevels);
    // Nothing drawn answers the pointer until this frame draws it again (another coin, a replay: neither lane stands).
    this.#liqLanes = null; this.#liqNoteBox = null;
    const ask = liveAsk(state.liqLevels);
    src.ensure(currentCoin(), () => this.invalidate(), ask.view, ask.right, ask.also, ask.warm);
    // They are on unless switched off, so where they cannot be (no address, another coin, a replay) the map says nothing: the button's panel
    // says why.
    if (src.state === 'off' || src.state === 'other-coin' || replaying()) { this.#placeLiqPhone(null); return; }
    src.observe(this.#dollarPrice(state));
    // Under a split of liquidations beside stops the stripe draws both (a lane each), so the note says both, and when their orders stood.
    // A split of traders draws a lane a group where the stripe has room for them (`laneViews`), from the groups chosen for
    // the lanes, the profiles' own or others (`stripeLanesOf`).
    const x0 = this.#liqStripeLeft(this.plotW), { plan, pair } = stripeLanesOf(state, view, pw - x0, COMPACT);
    // A phone's button says what they are and whose (`#placeLiqPhone`), so the note under it is the venue, the time and whose data.
    const phone = isPhone() && liqColumnW(state) < PROFILE_W, button = phone ? this.#placeLiqPhone(view, pair) : this.#placeLiqPhone(null);
    let note = stripeNote(src, view, pair, plan, phone);
    const stands = !!plan.lanes.length && stripeStands(src, plan);
    if (stands && src.candlesLate()) note = `${note} · ${t('Hyperliquid\'s candles could not be read, so a level price has passed may still show.')}`;
    // The note's lines first, so the captions keep clear of them: on a narrow map what it says last (stops as of, the take profits, the other
    // group's times) goes to the next line, cut only where a short map leaves no room for another: the parts are whole phrases (`noteLines`).
    ctx.save();
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    // Under the legend (whose last row says where the recorded depth begins); on a short map in fewer lines, so the captions keep their
    // room below it (`noteMostLines`), and never down to the volume strip's names (`layNote`).
    const under = this.#legendBox.bottom + 6 + button, measure = (words: string): number => ctx.measureText(words).width;
    const foot = state.show.volume && this.candlesDrawn(state).length ? stripNamesTop(ph, volumeBand(ph)) : ph;
    // Beside the block of the next hour also while that goes out of view with "now", so that no word changes its line as a hand moves the map.
    const laid = (pw: number): ReturnType<typeof layNote> => layNote(measure, note, Math.max(40, pw - 24), { ph, under, foot }), { lines, top } = laid(this.plotW - this.#blockTakes);
    ctx.restore();
    this.#liqNoteBox = { x0: 8, x1: 8 + Math.max(0, ...lines.map(measure)), top, bottom: top + 13 * lines.length };
    if (stands) {
      // What was painted is all that answers the pointer and all that is captioned (liq-stripe.ts `paintStripe`).
      const painted = paintStripe(ctx, { src, plan, x0, pw, ph, view: v, colors: p, held: this.#liqHeld, takesInColumn: !state.takesLane && this.#takesInColumn(state), shared: state.liqLevels.laneStrength === 'shared', shading: state.liqLevels.laneShading ?? 'balanced' });
      if (painted) {
        this.#liqLanes = painted;
        if (painted.captions) this.#placeLiqCaptions(ctx, painted.captions, pw);
        // The corner tools end left of the stripe and of its lanes' titles (`#fitCorner`).
        const lanes = [...(painted.takes ? [painted.takes.lane] : []), ...painted.lanes.map(l => l.lane)];
        // Pinned plates stand under the corner tools, not beside them: only the lanes move the tools.
        if (lanes.length) this.#laneEdge = Math.min(...lanes.map(l => l.x0), ...(this.#liqPinned ? [] : this.#liqPlates ?? []).map(pl => pl.x));
      }
    }
    ctx.save();
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.fillStyle = p.muted; ctx.globalAlpha = 0.9;
    lines.forEach((line, n) => ctx.fillText(line, 8, top + n * 13));
    ctx.restore();
  }

  /**
   * A phone's button to what the levels show, under the legend: named for what the stripe draws and whose ("Liq levels · Everyone"), a lock
   * where a Plus choice is held back. Returns the height it takes over the note (0: out of sight, `view` null).
   */
  #placeLiqPhone(view: LiqView | null, pair: LiqPair | null = null): number {
    const button = this.#liqPhone;
    if (!view) { if (!button.hidden) button.hidden = true; return 0; }
    const s = this.store.state.liqLevels, curve = curveOf(view), kind = curve === 'liq' ? t('Liq levels') : kindName(curve);
    // A split is named by its columns (`pairName`): one group's kinds side by side with whose they are, several groups by name.
    const words = !pair ? `${kind} · ${groupName(view.group)}` : pair.split === 'kinds' ? `${pairName(pair)} · ${groupName(view.group)}` : pairApart(pair) ? `${pair.split === 'cohorts' ? t('All three') : splitName(pair.split)} · ${t('Liq | Stops')}` : `${kind} · ${pair.split === 'cohorts' ? t('All three') : pairName(pair)}`, top = `${this.#legendBox.bottom + 6}px`;
    if (button.textContent !== words) { button.textContent = words; button.setAttribute('aria-label', `${words}. ${t('Press to choose what the levels show.')}`); }
    button.classList.toggle('locked', heldBack(s, plusOn()));
    if (button.style.top !== top) button.style.top = top;
    if (button.hidden) button.hidden = false;
    return LIQ_PHONE_H + 6;
  }

  /**
   * Where the captions of the stripe's lanes stand (`items`): a caption at the top of the take profits' lane without a split (Karl,
   * 2026-11-18, read that lane as the stops'; the levels' lane needs none, the column's button beside it names what it holds), and every
   * lane's under a split. Each is a plate with a small sample of its look (dashed for take profits, solid for levels), inside its lane where it
   * fits, else ending at the lane's right edge and reaching left over the map (`captionPlace`), never wider than the plot (a longer word ends
   * in "…"), clear of the corner buttons the map shows (a phone's Draw key too), the legend (where the "depth recorded from" note is a row),
   * the note under the legend and each other: in the rows they always stood in where those are clear, else each at the highest free place (`captionKeepOut`,
   * `placeCaptions`). Measured here; placed and painted by `#paintLiqPlates` once the map's lines and the volume strip are drawn.
   */
  #placeLiqCaptions(ctx: CanvasRenderingContext2D, items: readonly LaneCaption[], pw: number): void {
    ctx.save();
    const narrow = this.plotW < NARROW_PLOT, title = nameFont(rowNameSize(narrow)), SAMPLE = 12;
    const wide = (font: string, words: string): number => { ctx.font = font; return ctx.measureText(words).width; };
    // A phone or a narrow plot names every lane upright (Karl, 2026-12-22), through the same `laneNames` as a wide map's thin lanes: they keep
    // their height while a hand moves the map. Where the plot is too low for the words (a phone held sideways), rows pinned to its right edge
    // in the lanes' order (`pinnedCaptions`, placed in `#paintLiqPlates`): level plates that followed the lanes slid and jumped (2026-11-29).
    // Three lanes or more too narrow for their plates are each named over their own lane (`laneNamesStep`), and pinned too only where a lane is
    // thinner than an upright plate.
    const small = narrow || isPhone(), said = items.length > 0 && items.every(item => item.words), own = small ? !said : items.filter(item => item.words && !item.dashed).length < 3, size = rowNameSize(narrow);
    const key = own ? '' : `${size}|${items.map(item => `${item.words}${item.old ? '!' : ''}`).join('|')}`, was = this.#laneNamed?.key === key ? this.#laneNamed : null;
    const down = textRunsDown(), names = own ? [] : items.map(item => {
      const whole = SAMPLE + wide(title, item.words) + 12;
      return { ...item, need: whole, tall: Math.ceil((item.dashed ? SAMPLE : 0) + (down ? downLength(ctx, item.words) : wide(title, item.words)) + 12), groupW: Math.ceil(wide(title, item.group)) + 12, kindW: Math.ceil((item.dashed ? SAMPLE : 0) + wide(title, item.kind)) + 12 };
    });
    const low = small && Math.max(0, ...names.map(name => name.tall)) > this.plotH * 0.6;
    const step = own || low ? 'own' : small ? 'upright' : laneNamesStep(names, was?.step ?? null);
    this.#laneNamed = step === 'own' && small ? null : own ? null : { key, step, y: was && (was.step === step || this.#followHeld()) ? was.y : null };
    this.#laneNames = null;
    if (step === 'rows' || step === 'upright') {
      this.#laneNames = { step, items: names }; this.#liqPlates = null; this.#liqPinned = false;
      ctx.restore();
      return;
    }
    this.#liqPinned = small || step === 'row';
    // The take profits' plate goes first where not every plate has room (rank 1): the split's own lanes keep theirs.
    this.#liqPlates = items.map(item => {
      // A title's plate is as wide as its title; the out-of-date line under the titles is a plate of its own (`#paintLiqPlates`).
      const need = item.words ? SAMPLE + wide(title, item.words) + 12 : wide(bodyFont(10), t('Out of date')) + 12;
      const w = Math.min(Math.max(40, pw - 16), Math.ceil(need));
      return { ...item, ...(this.#liqPinned ? { x: Math.max(2, pw - 2 - w), w } : captionPlace(item.lane, w)), rank: item.dashed ? 1 : 0 };
    });
    ctx.restore();
  }

  /**
   * The stripe's caption plates of this frame, placed (`captionKeepOut`, `placeCaptions`: the volume strip's names are known by now, and a
   * plate with no room above the plot's foot is left out) and painted on plates of the panel's colour so they read in every theme, after the
   * map's lines, bars and candles (the price line, the VWAP and key levels, the volume strip), none of which is drawn across one (2026-11-19:
   * on a phone held sideways a dashed line ran across the take profits' plate and the volume bars over it). A lane's title is a name on the
   * tools' row (map-top.ts: the size every column's name has there, centred on the buttons, which end left of the stripe), and a lane whose
   * levels are out of date says so under it in the theme's caution words (Karl, 2026-11-24).
   */
  #paintLiqPlates(ctx: CanvasRenderingContext2D): void {
    const plates = this.#liqPlates, p = this.#palette, wide = this.plotW, pw = this.#plotEnd(wide);
    this.#liqPlates = null;
    if (this.#laneNames) { this.#paintLaneNames(ctx, this.#laneNames); this.#laneNames = null; return; }
    if (!plates?.length) return;
    const look = document.documentElement.dataset.frame, size = rowNameSize(wide < NARROW_PLOT), SAMPLE = 12, warn = t('Out of date');
    const keep = modeKeepOut(captionKeepOut({ corner: this.#cornerTools(wide), legend: this.#legendBox, note: this.#liqNoteBox, names: this.#stripNames }), this.#modeAvoid); // RTB: captions keep clear of footprint data in the mode
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    // Titled lanes out of date say so under their titles (Karl, 2026-11-24): one plate under them all where all are (one snapshot), else one under
    // each. The plates are placed with the titles (`placeCaptions`, after them, last where room is short), so none lands on a title, a note or past
    // the plot's foot (review r1, P2).
    ctx.font = bodyFont(10);
    const need = Math.ceil(ctx.measureText(warn).width) + 12, titled = plates.filter(pl => pl.words), fitX = (x: number, w: number): number => Math.max(2, Math.min(x, pw - 2 - w));
    const warns = titled.length && titled.every(pl => pl.old) ? [{ x: fitX(Math.min(...titled.map(pl => pl.x)), need), w: need, rank: 2 }]
      : titled.filter(pl => pl.old).map(pl => ({ x: fitX(pl.x, Math.max(pl.w, need)), w: Math.max(pl.w, need), rank: 2 }));
    // Pinned (a phone, a narrow plot): right-aligned rows in the lanes' order, the out-of-date line a row of its own under them.
    let ys: (number | null)[];
    if (this.#liqPinned) {
      const spots = pinnedCaptions([...plates.map(pl => ({ w: pl.w })), ...warns.map((wn, i) => ({ w: wn.w, row: i === 0 }))], keep, plateTop(look), PLATE_H, pw - 2, this.plotH);
      spots.forEach((spot, i) => { if (spot) (i < plates.length ? plates[i]! : warns[i - plates.length]!).x = spot.x; });
      ys = spots.map(spot => spot?.y ?? null);
    } else ys = placeCaptions([...plates, ...warns], keep, plateTop(look), PLATE_H, this.plotH);
    const fit = (words: string, room: number): string => fitText(w2 => ctx.measureText(w2).width, words, room);
    // A label, not a button (map-top.ts): a plate like the legend's, rounded and without an edge.
    const plate = (x: number, y: number, w: number): void => {
      ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.beginPath(); ctx.roundRect(x, y, w, PLATE_H, Math.min(6, this.#radius * 2)); ctx.fill(); ctx.globalAlpha = 1;
    };
    const warnAt = (x: number, y: number, w: number): void => { plate(x, y, w); ctx.font = bodyFont(10); ctx.fillStyle = cautionInk(p); ctx.fillText(fit(warn, w - 12), x + 6, y + PLATE_H / 2 + 0.5); };
    plates.forEach(({ x, w, words, dashed }, i) => {
      const y = ys[i];
      if (y === null || y === undefined) return;
      // The one lane of no split, which the column's button names, says only that it is out of date.
      if (!words) { warnAt(x, y, w); return; }
      plate(x, y, w);
      const mid = y + PLATE_H / 2;
      ctx.strokeStyle = p.text; ctx.lineWidth = 3; ctx.setLineDash(dashed ? TAKE_DASH as number[] : []); ctx.lineDashOffset = 0;
      ctx.beginPath(); ctx.moveTo(x + 5, mid); ctx.lineTo(x + 5 + SAMPLE - 2, mid); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = nameFont(size); ctx.fillStyle = p.text;
      ctx.fillText(fit(words, w - SAMPLE - 12), x + 7 + SAMPLE, mid + 0.5);
    });
    warns.forEach(({ x, w }, i) => { const y = ys[plates.length + i]; if (y !== null && y !== undefined) warnAt(x, y, w); });
    ctx.restore();
  }

  /**
   * The names over the lanes (`laneNames`: a group's once over its lanes with a bracket, and the kinds; or upright, one a lane). They begin under
   * the corner tools' row wherever it stands: it stays where it is while a hand moves the map, so names on that row would drop under it and come
   * back up at every pan to the left. The legend keeps its width meanwhile too, so the names keep their height and pass under it.
   */
  #paintLaneNames(ctx: CanvasRenderingContext2D, { step, items }: { step: 'rows' | 'upright'; items: readonly (LaneCaption & LaneName)[] }): void {
    const p = this.#palette, wide = this.plotW, pw = this.#plotEnd(wide), size = rowNameSize(wide < NARROW_PLOT), SAMPLE = 12, warn = t('Out of date'), corner = this.#cornerTools(wide), named = this.#laneNamed, down = step === 'upright' && textRunsDown();
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = bodyFont(10);
    const held = this.#followHeld(), note = this.#liqNoteBox, { y, plates, brackets } = laneNames(step, items, { held, packed: wide < NARROW_PLOT || isPhone(), keepOut: modeKeepOut(captionKeepOut({ corner: null, legend: this.#legendBox, note, names: this.#stripNames }), this.#modeAvoid), // RTB: captions keep clear of footprint data in the mode
      top: Math.max(plateTop(document.documentElement.dataset.frame), corner ? corner.y1 + 4 : 0), right: pw, bottom: this.plotH - 2, h: PLATE_H, oldW: Math.ceil(down ? downLength(ctx, warn) : ctx.measureText(warn).width) + 12, wasY: named?.y ?? null });
    // RTB: in the mode a caption with no whole place clear of footprint data is left out, never cut short or laid over a figure.
    if (this.#modeAvoid.length) plates.splice(0, plates.length, ...plates.filter(pl => modeBoxClear({ x: pl.x, y: pl.y, w: pl.w, h: pl.h }, this.#modeAvoid) && (pl.says !== 'whole' || pl.h >= items[pl.item]!.tall)));
    if (named) named.y = y;
    if (held) {
      ctx.beginPath(); ctx.rect(0, 0, wide, this.plotH); ctx.rect(0, 0, this.#legendBox.right, this.#legendBox.bottom); if (note) ctx.rect(note.x0, note.top, note.x1 - note.x0, note.bottom - note.top);
      ctx.clip('evenodd');
    }
    // On the panel's colour first, so it reads over the lanes in every theme.
    for (const [ink, width] of [[p.panel, 4], [p.text, 1.5]] as const) {
      ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
      for (const b of brackets) { ctx.moveTo(b.x0 + 1, b.y + 3); ctx.lineTo(b.x0 + 1, b.y + 0.5); ctx.lineTo(b.x1 - 1, b.y + 0.5); ctx.lineTo(b.x1 - 1, b.y + 3); }
      ctx.stroke();
    }
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    for (const { item, says, x, y, w, h } of plates) {
      const { words, group, kind, dashed } = items[item]!, upright = step === 'upright', sample = dashed && says !== 'group' && says !== 'old', long = upright ? h : w;
      ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(6, this.#radius * 2)); ctx.fill(); ctx.globalAlpha = 1;
      ctx.save();
      // An upright plate reads from its foot: a quarter turn, from a whole pixel so its words stay sharp. Where the characters stand (vertical-text.ts) it
      // reads from its top: its sample there, turned with the line, and its words down from it.
      if (down) { ctx.translate(x + Math.round(w / 2), y); ctx.rotate(Math.PI / 2); }
      else if (upright) { ctx.translate(x + Math.round(w / 2), y + h); ctx.rotate(-Math.PI / 2); } else ctx.translate(x, y + Math.round(h / 2));
      if (sample) { ctx.strokeStyle = p.text; ctx.lineWidth = 3; ctx.setLineDash(TAKE_DASH as number[]); ctx.lineDashOffset = 0; ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(5 + SAMPLE - 2, 0); ctx.stroke(); ctx.setLineDash([]); }
      ctx.font = says === 'old' ? bodyFont(10) : nameFont(size); ctx.fillStyle = says === 'old' ? cautionInk(p) : p.text;
      const from = sample ? 7 + SAMPLE : 6;
      const name = says === 'old' ? warn : says === 'group' ? group : says === 'kind' ? kind : words, shown = fitText(text => down ? downLength(ctx, text) : ctx.measureText(text).width, name, long - from - 5);
      if (down) { ctx.rotate(-Math.PI / 2); paintDown(ctx, shown, 0, from); } else ctx.fillText(shown, from, 0.5);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Where the order book's heatmap ends: at the live edge, to its whole pixel, as the stripe of levels begins there. A column stands for a minute, or
   * for up to a quarter of an hour from afar, and the one under way was drawn over all of it: over the first lane, a pixel or two of it at 1h and
   * most of it at 5m. A clock that runs late takes nothing of what is known off the map: up to the newest price and the newest books.
   */
  #heatUntil(): number {
    const { mark, levels } = this.store.state, pw = this.plotW, at = replaying() ? pageNow() : Math.max(pageNow(), mark.asOf || 0, levels?.asOf ?? 0);
    return pw > 0 ? this.view.tOf(Math.round(this.view.xOf(at, pw)), pw) : at;
  }

  /** Where the liquidation stripe begins: the live edge (the plot's left edge when that is off to the left). */
  #liqStripeLeft(pw: number): number { return Math.max(0, Math.round(this.view.xOf(pageNow(), pw))); }

  /** The chart's price when it is in dollars (a dollar or a dollar stablecoin), else NaN: Liquidation levels compare it with Hyperliquid's. */
  #dollarPrice(state: AppState): number { return dollarPriceOf(state); }

  /** The price Liquidation levels measure from: the chart's when it is in dollars, else Hyperliquid's as last read. */
  #liqPrice(state: AppState): number {
    const own = this.#dollarPrice(state);
    return own > 0 ? own : this.hub.liqLevels.lastPrice();
  }

  /**
   * What a level under the pointer holds, for the hover box: only on the stripe, on a row strong enough to be drawn there, from the lane under
   * the pointer as painted (its set, its rows and the group its reading names, or the take profits' by the live edge); measured from the chart's
   * price, else Hyperliquid's as the set's own levels last saw it.
   */
  #liquidationLines(state: AppState, x: number, y: number, ph: number, touch: boolean): InfoLine[] {
    const src = this.hub.liqLevels, painted = this.#liqLanes, v = this.view, slop = touch ? 6 : 2;
    if (replaying() || !painted) return [];
    const on = (l: { lane: Lane }): boolean => x >= l.lane.x0 && x < l.lane.x1, inTakes = !!painted.takes && on(painted.takes);
    const lane = inTakes ? painted.takes : painted.lanes.find(on), set = inTakes ? src : painted.lanes.find(on)?.set, levels = inTakes ? src.takes : set?.levels;
    if (!lane || !set || !levels || set.state !== 'ready') return [];
    const { rows, heat } = lane.drawn;
    const shown = (r: LiqRow, side: 'long' | 'short'): boolean => r[`${side}Left`] > 0 && heat(r[`${side}Left`], r, side) > 0;
    let row: LiqRow | null = null, best = Infinity;
    for (const r of rows) {
      const top = v.yOf(r.p1, ph), bottom = v.yOf(r.p0, ph);
      if (y < top - slop || y > bottom + slop || !(shown(r, 'long') || shown(r, 'short'))) continue;
      const d = Math.abs(y - (top + bottom) / 2);
      if (d < best) { best = d; row = r; }
    }
    if (!row) return [];
    const found = row, own = this.#liqPrice(state), price = own > 0 || inTakes ? own : src.lastPriceOf(levels);
    if (!inTakes) return setBoxLines(found, set, price, side => shown(found, side), lane.whose);
    // What the box says of the take profits, in the page's units (app/units.ts): in coins the row and the standing each bin over its own price.
    const coins = inCoins(), standing = src.takesStanding();
    const lines = stripeBoxLines(found, levels.kind, price, standing ? standingSaid(standing, coins) : null, null, side => shown(found, side), lane.whose, coins ? rowInCoins(levels, src.takesTaken(), found) : found);
    // The profitable traders' orders the view asks for are not on the server: said where a level is read, never drawn from everyone's.
    return src.ordersAbsent() ? [...lines, { text: ordersAbsent(src.view.group), color: 'muted', wrap: true, rule: true }] : lines;
  }

  #paintLayers(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    if (state.layer === 'liquidation' || state.layer === 'liquidity') return;
    const levels = state.layers[state.layer] ?? [];
    if (!levels.length) return;
    const max = Math.max(...levels.map(l => l.notionalUsd), 1);
    const p = this.#palette;
    for (const level of levels) {
      const y = this.view.yOf(level.price, ph);
      if (y < 0 || y > ph) continue;
      // Provider levels are coloured by where they sit relative to price: ask colour above the mark, bid colour below. Unreachable while only the
      // liquidity layer exists; a stop-loss layer brought back must colour by what its orders do (order-side.ts: the buy-stops above buy), as a
      // take-profit layer already does (the longs' above sell).
      ctx.fillStyle = level.price >= state.mark.price ? p.ask : p.bid; ctx.globalAlpha = 0.18 + 0.7 * Math.sqrt(level.notionalUsd / max);
      ctx.fillRect(0, y - 1.5, pw, 3);
    }
    ctx.globalAlpha = 1;
  }

  /** Clear the Liquidations layer's cached picture and published scale together so the key and open Range panel never outlive it. */
  #clearLiqHeat(): void {
    const hadHeat = this.#heat !== null, hadDrawn = this.#liqDrawn !== null;
    this.#heat = null;
    if (hadDrawn) { this.#liqDrawn = null; this.onStats(); }
    if (hadHeat || hadDrawn) this.range?.refreshHeld();
  }

  /** Asks for a frame once the view may have come to rest, again while it has not: the frame draws the glow at its full sharpness. */
  #sharpenSoon(): void {
    window.clearTimeout(this.#sharpTimer);
    this.#sharpTimer = window.setTimeout(() => {
      this.invalidate();
      if (this.#drag?.panning || this.#zoomDrag || this.#scaleDrag) this.#sharpenSoon();
    }, HEAT_REST_MS + 20);
  }

  /** Paint `alpha`/`side` into `image` with the current Contrast LUT and theme candle colours (fast path for contrast/theme preview). */
  #paintLiqImage(image: HTMLCanvasElement, cols: number, cells: number, alpha: Float32Array, side: Uint8Array, takesAlone: boolean, contrast: number, p: Palette, glow: GlowInput | null = null, compare = false): void {
    const tall = cells * (glow?.up ?? 1);
    if (image.width !== cols || image.height !== tall) { image.width = cols; image.height = tall; }
    const c2 = image.getContext('2d')!, data = c2.createImageData(cols, tall), px = data.data;
    // Coloured by what the levels do (Karl's rule): the longs' liquidations and stops sell, below the price, in the falling colour; the
    // shorts' buy, above it, in the rising one. Take profits alone the other way round, as the stripe draws them.
    // Comparing +PnL and −PnL, by who holds more instead (`whoHolds`): the side is said by where a level stands, above the price or below it.
    const who = whoColours(p.dark), inksOf = (compare ? [who.plus, who.minus, who.mixed] : takesAlone ? [p.candleUp, p.candleDown] : [p.candleDown, p.candleUp]).map(css => rgbOf(c2, css)), lut = contrastLut(contrast);
    if (glow) {
      // At true prices (price-days.ts): the big levels glow, their lines paler or deeper than their side's colour (liq-heat.ts `withGlow`).
      const lit = withGlow(alpha, side, lut, glow), hot = inksOf.map(rgb => hotColour(rgb, p.dark, compare));
      // The colours of each opacity, a side at a time, worked out once; a run of like columns is written as one stretch of each line.
      const ink = new Uint8ClampedArray(256 * 4 * 4);
      inksOf.forEach((rgb, s) => {
        for (let b = 0; b < 256; b++) {
          const f = glow.style === 'plain' ? 0 : hotShare(b / 255), h = hot[s]!;
          const at = (b * 4 + s) * 4;
          for (let k = 0; k < 3; k++) ink[at + k] = rgb[k]! + (h[k]! - rgb[k]!) * f;
          ink[at + 3] = b;
        }
      });
      // `withGlow`'s own numbers are the table's places.
      const inks = new Uint32Array(ink.buffer), whole = new Uint32Array(px.buffer);
      for (let c = 0; c < cols; c++) {
        const wide = glow.runs ? glow.runs[c]! : 1;
        for (let j = 0, i = c * tall, o = c; wide && j < tall; j++, i++, o += cols) {
          const code = lit[i]!;
          if (!code) continue;
          const of = inks[code]!;
          for (let x = o; x < o + wide; x++) whole[x] = of;
        }
      }
      c2.putImageData(data, 0, 0);
      return;
    }
    for (let c = 0; c < cols; c++) for (let j = 0; j < cells; j++) {
      const i = c * cells + j, a = alpha[i]!;
      if (!(a > 0)) continue;
      const o = (j * cols + c) * 4, rgb = inksOf[side[i]! - 1] ?? inksOf[1]!;
      px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = lut[Math.round(Math.min(1, a) * 255)]!;
    }
    c2.putImageData(data, 0, 0);
  }

  /** Where the lock on the closed stretch stands (a plot x), or null with nothing closed in view; set by each drawing. */
  #liqLockAt: number | null = null;
  /** The lock's size and what it was read for (the plot's, and the frame, whose font it takes): read again only when that changes, not every frame. */
  #liqLockSize = { key: '', w: 0, h: 0, end: 0 };
  /**
   * The stretch of the view recorded but closed to this visitor (Plus: from the history's first snapshot to the free days' start), hatched
   * faintly under the candles to a dashed line, as the Depth pane draws it (Karl, 2026-12-22: zoomed out, it was blank without a word).
   */
  #paintLiqClosed(ctx: CanvasRenderingContext2D, first: number, closed: number, pw: number, ph: number): void {
    const v = this.view, p = this.#palette, x0 = Math.max(0, v.xOf(first, pw)), x1 = Math.min(pw, v.xOf(closed, pw));
    if (!(x1 > x0 + 1)) return;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, ph); ctx.clip();
    ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.14; ctx.lineWidth = 1; ctx.beginPath();
    // The hatch keeps its place on the chart while the view moves: it starts from the line, not from the screen.
    for (let x = v.xOf(closed, pw) % 12 - ph - 12 + Math.floor(x0 / 12) * 12; x < x1; x += 12) { ctx.moveTo(x, ph); ctx.lineTo(x + ph, 0); }
    ctx.stroke();
    if (x1 < pw) { ctx.globalAlpha = 0.7; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(Math.round(x1) - 0.5, 0); ctx.lineTo(Math.round(x1) - 0.5, ph); ctx.stroke(); }
    ctx.restore();
    this.#liqLockAt = x1;
  }
  /** The names of the comparison's colours at the plot's foot, at its left (`#liqWho`); a comparison is Plus, so the lock is never there with it. */
  #placeLiqWho(ph: number): void {
    const key = this.#liqWho, on = this.#liqWhoOn;
    if (key.hidden === on) key.hidden = !on;
    if (!on) return;
    const c = whoColours(this.#palette.dark), made = `${c.plus}|${ph}|${this.#left}|${this.#liqLockAt === null}|${this.#footLift}`;
    if (key.dataset.made === made) return;
    if (!key.dataset.made?.startsWith(`${c.plus}|`)) {
      key.replaceChildren(...([[c.plus, `${groupName('profitable')} ≥ ${LEADS}×`], [c.mixed, t('Mixed')], [c.minus, `${groupName('losing')} ≥ ${LEADS}×`]] as const).map(([colour, name]) => {
        const dot = el('i'); dot.style.background = colour;
        return el('span', {}, dot, name);
      }));
      setTip(key, t('The colour says who holds more of a level: at least twice as much as the other group, or mixed. How strong it is says how large, both groups together.'));
    }
    key.dataset.made = made;
    key.style.left = `${Math.round(this.#left) + 10}px`; key.style.top = `${Math.round(ph - key.offsetHeight - (this.#liqLockAt === null ? 10 : 36) - this.#footLift)}px`;
  }
  /** The lock at the closed stretch's near end, at the plot's foot (the legend and the tools hold its top); out of sight with nothing closed in view. */
  #placeLiqLock(pw: number, ph: number): void {
    const at = this.#liqLockAt, lock = this.#liqLock;
    if (at === null) { if (!lock.hidden) lock.hidden = true; return; }
    const text = t('Earlier history: Plus');
    if (lock.textContent !== text) {
      lock.textContent = text;
      setTip(lock, t('The liquidation levels\' history is free for the last {n} days. What is older is part of Plus, which pays for the servers that record it. Press for what Plus is.', { n: FREE_DAYS }));
    }
    if (lock.hidden) lock.hidden = false;
    // Beside Live where that shows: it stands at the plot's foot too, at the right.
    const size = this.#liqLockSize, html = document.documentElement.dataset;
    const key = `${pw}|${ph}|${html.frame ?? ''}|${html.material ?? ''}|${this.#liveButton.hidden}`;
    if (size.key !== key || !size.w) {
      size.key = key; size.w = lock.offsetWidth; size.h = lock.offsetHeight;
      size.end = Math.min(pw - 4, (this.liveArea?.x0 ?? Infinity) - 6);
    }
    // Left of the line; where the stretch is narrower than the lock, from the plot's edge on.
    const x = Math.max(4, Math.min(size.end - size.w, at - size.w - 8));
    const left = `${Math.round(this.#left + x)}px`, top = `${Math.round(ph - size.h - 10 - this.#footLift)}px`;
    if (lock.style.left !== left) lock.style.left = left;
    if (lock.style.top !== top) lock.style.top = top;
  }

  /**
   * The Liquidations layer (liq-heat.ts): the liquidation levels' history of the kinds and traders the map shows (liq-map.ts `liqMapShown`:
   * the levels column's, or its own; everyone's liquidations without Plus), of the sides it shows, on its own shading, under the candles. BTC
   * only, as the history is. The newest snapshot stands to now, faintly hatched from its time, with a tick there. +PnL and −PnL are drawn on
   * one scale: the other group's history is read too, and until it is the map is drawn on its own (nothing is held from it).
   */
  #paintLiqHeat(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const p = this.#palette;
    // Contrast at its left end: the layer is off.
    if (liqMapOff(state.liqMap.contrast)) { this.#clearLiqHeat(); return; }
    if (currentCoin().coin !== 'BTC' || !liqLevelsUrl()) { this.#clearLiqHeat(); this.#sayHeat(ctx, pw, ph, t('Liquidation levels are for BTC only for now.')); return; }
    // Loading and access cutoff use real wall time so replay never collides with the Depth pane's clock or shifts the free-history gate;
    // drawing and reading cut at `pageNow()`.
    const history = sharedLiqHistory(), v = this.view, wallNow = Date.now(), now = pageNow(), shown = liqMapShown(state.liqMap, state.liqLevels, plusOn(), compareLocked()), view = shown.view;
    // What the drawing needs read. Comparing +PnL and −PnL it is both groups' files, which are the −PnL traders' (everyone's less the others').
    const compare = shown.compare, needs: LiqView = compare ? { ...view, group: 'losing' } : view, plusView: LiqView = { ...view, group: 'profitable' };
    history.ensure(v.t0, v.t1, wallNow, liqHistoryChanged, needs);
    const s = history.series(v.t0, v.t1, view), shape = history.shape(needs), index = history.index;
    // The days there are at true prices (price-days.ts) in place of the distance rows of the same time; the wide rollups have none.
    const prices = sharedPriceDays(), fineOf = (of: LiqView): HistoryRow[][] => s.wide ? [] : prices.days(of, familiesFor(compare ? needs : of), v.t0, v.t1, wallNow, liqHistoryChanged);
    const fine = fineOf(view), atPrices = fine.some(d => d.length > 0);
    if (atPrices) s.rows = withPriceRows(s.rows, fine);
    // A day whose true prices are on their way is left empty for a moment, not drawn as the distance rows' smear first.
    const soon = s.wide ? { spans: [], until: 0 } : prices.awaited(familiesFor(needs), v.t0, v.t1, wallNow), comes = (from: number, to: number): boolean => soon.spans.some(([a, b]) => from < b && to >= a);
    window.clearTimeout(this.#awaitTimer);
    if (soon.spans.length) { s.rows = s.rows.filter(r => r.cells || !comes(r.asOf, r.asOf)); this.#awaitTimer = window.setTimeout(() => this.invalidate(), Math.max(0, soon.until - wallNow) + 20); }
    // Comparing: the snapshots both have, one for one (liq-map.ts `pairRows`).
    let plusRows: HistoryRow[] | null = null;
    if (compare) {
      const more = fineOf(plusView), theirs = history.series(v.t0, v.t1, plusView).rows;
      const pair = pairRows(s.rows, more.some(d => d.length > 0) ? withPriceRows(theirs, more) : theirs);
      s.rows = pair.all; plusRows = pair.plus;
    }
    // The states the Depth pane says (lower-panes.ts `#liqSeries`): nothing recorded yet; a file the view needs that could not be read; the
    // profitable traders' orders not on the server; else loading.
    if (!shape.wide && index && index.first === null) { this.#clearLiqHeat(); this.#sayHeat(ctx, pw, ph, t('No liquidation levels recorded yet.')); return; }
    const closed = s.wide ? null : history.closedBefore(wallNow);
    if (closed !== null && index?.first) this.#paintLiqClosed(ctx, index.first, closed, pw, ph);
    const checkFrom = Math.max(v.t0, closed ?? -Infinity, index?.first ?? -Infinity), checkTo = Math.min(v.t1, wallNow);
    const pendingDays = !s.wide && !s.rows.length && checkTo > checkFrom && !history.holds(needs, checkFrom, checkTo);
    const absentOnly = !s.rows.length && !view.liq && history.ordersAbsent(needs, v.t0, v.t1);
    if (!s.edges || (!s.rows.length && (shape.failed || absentOnly || pendingDays || soon.spans.length > 0))) {
      this.#clearLiqHeat();
      if (closed !== null && Math.min(v.t1, wallNow) <= closed) { this.#sayHeat(ctx, pw, ph, t('This stretch of the liquidation levels\' history is part of Plus.')); return; }
      this.#sayHeat(ctx, pw, ph, shape.failed ? readFailed(shape.failed, needs) : history.ordersAbsent(needs, v.t0, v.t1) ? ordersAbsent(needs.group) : t('The liquidation levels\' history is loading…'));
      return;
    }
    // A row stands to the next one, at most three times the series' cadence: 90 minutes for the ~29-minute rows, 12 hours for 4-hour rollups.
    const capMs = s.wide ? HOLD_CADENCES * Math.max(3_600_000, s.holdMs - LIQ_HOLD_MS) : LIQ_HOLD_MS;
    // The map's own shading (liq-map.ts). Local measures a bucket against its neighbours, which the 4-hour rollups' 13 wide buckets do not
    // have: there Balanced is drawn and the key says why (the three advisers, 2026-12-18).
    const chosen = state.liqMap.shading, shading: LaneShading = s.wide && chosen === 'local' ? 'balanced' : chosen;
    const { cols, cells, up: sharp } = pictureOf(pw, ph, this.#dpr, isCoarse(), atPrices);
    const takesAlone = view.takes && !view.liq && !view.stops, coins = inCoins(), sides = state.liqMap.sides;
    // Compare over time and Longs and shorts (liq-map.ts): Local compares each level with its neighbours and has neither; one side has its own scale.
    const moment = shading !== 'local' && state.liqMap.across === 'moment', each = shading !== 'local' && sides === 'both' && state.liqMap.sideScale === 'each';
    // The other PnL group, for the scale both share (Local compares each level with its own neighbours and shares none).
    const partner = shading !== 'local' ? shown.partner : null;
    if (partner) history.ensure(v.t0, v.t1, wallNow, liqHistoryChanged, partner);
    const ps = partner ? history.series(v.t0, v.t1, partner) : null;
    if (ps && partner) { const more = fineOf(partner); if (more.some(d => d.length > 0)) ps.rows = withPriceRows(ps.rows, more); }
    const pooled = !!(ps?.edges && ps.rows.length && ps.wide === s.wide);
    // Colour range (liq-map.ts `hold`): Hold draws on the scale on screen when it was pressed, let go when what is drawn changes (kind,
    // traders, unit, the rollups; not a flip between +PnL and −PnL, whose scale is shared, nor Sides); Auto follows the view but keeps its
    // scale while the chart is dragged, worked out again when it rests. Local has no range: it compares each level with its neighbours. A
    // PnL group's scale before the other group's history came is not taken (it would move when it comes).
    // Each moment holds nothing: its shades are shares of each snapshot's largest, not amounts.
    const holdAt = `${curveOf(view)}|${view.group === 'all' ? 'all' : 'pnl'}|${coins}|${s.wide}|${each}`, fitAt = `${holdAt}|${sides}`, fits = !partner || pooled;
    const moving = !!(this.#drag?.panning || this.#zoomDrag || this.#scaleDrag);
    let held: HeatScaleUsed | null = null;
    if (moment) this.#liqMapHeld = null;
    else if (shading !== 'local') {
      if (state.liqMap.hold) {
        if (this.#liqMapHeld && this.#liqMapHeld.at !== holdAt) {
          this.#liqMapHeld = null;
          queueMicrotask(() => { const m = this.store.state.liqMap; if (m.hold) this.store.set({ liqMap: { ...m, hold: false } }); });
        } else {
          this.#liqMapHeld ??= this.#liqFit?.hold === holdAt && usableHeatScale(this.#liqFit.scale, each) ? { at: holdAt, scale: this.#liqFit.scale } : null;
          held = this.#liqMapHeld?.scale ?? null;
        }
      } else {
        this.#liqMapHeld = null;
        if (moving && this.#liqFit?.at === fitAt && usableHeatScale(this.#liqFit.scale, each)) held = this.#liqFit.scale;
      }
    }
    const contrast = state.liqMap.contrast;
    const baseKey = [history.version, prices.version, viewKey(view), v.p0, v.p1, cols, cells, shading, coins, Math.floor(now / 60_000), closed ?? '', s.rows.length, s.wide, held ? `${held.med}|${held.top}|${held.short?.med ?? ''}|${held.short?.top ?? ''}` : '', sides, pooled ? ps!.rows.length : '-', moment, each, compare].join('|');
    const paintKey = [contrast, p.candleUp, p.candleDown, p.dark, state.liqMap.style].join('|');
    const key = `${baseKey}|${v.t0}|${v.t1}|${paintKey}`;
    const dt = (v.t1 - v.t0) / cols;
    let heat = this.#heat;
    // Publish scale with longs/shorts in trader-side order (take profits alone store shorts below mark and longs above).
    const pubScaleOf = (scale: HeatScaleUsed): HeatScaleUsed => takesAlone && each && scale.short
      ? { med: scale.short.med, top: scale.short.top, max: scale.short.max, floor: scale.floor, short: { med: scale.med, top: scale.top, max: scale.max } }
      : scale;
    const sameGridWindow = !!heat && heat.baseKey === baseKey && Math.abs(v.t0 - heat.grid.t0) < dt && Math.abs(v.t1 - heat.grid.t1) < dt;
    // The glow's rows a pixel: two on a sharp screen, one while the view moves (a picture just made is being made again), two again at rest.
    const still = !moving && performance.now() - this.#heatAt >= HEAT_REST_MS;
    if (sameGridWindow && heat) {
      if (heat.glow && heat.glow.up !== sharp && still) { heat.glow.up = sharp; heat.paintKey = ''; }
      // Sub-column live-edge shift or contrast/palette-only change: keep the cached grid/strengths instead of rebuilding ~20 MB every 150 ms.
      if (heat.paintKey !== paintKey) {
        if (heat.glow) heat.glow.style = state.liqMap.style;
        this.#paintLiqImage(heat.image, cols, cells, heat.alpha, heat.side, takesAlone, contrast, p, heat.glow, compare);
        heat.paintKey = paintKey;
        heat.key = key;
        this.#publishLiqScale({ shading, chosen, view, coins, wide: s.wide, takesAlone, contrast, held: heat.heldApplied && state.liqMap.hold, sides, pooled: heat.pool?.group ?? null, caption: liqMapCaption(shown, COMPACT), moment, each, compare, hot: !!heat.glow && heat.glow.style !== 'plain', ...pubScaleOf(heat.scale) });
      }
    } else {
      // A redraw costs some 50 ms: while the view moves the last picture is drawn where it now stands, worked out again at most every
      // `HEAT_EVERY_MS` (where one takes long, a quarter of the time at the most), and once more when the view rests.
      const since = performance.now() - this.#heatAt, every = Math.min(600, Math.max(HEAT_EVERY_MS, 4 * this.#heatTook));
      if (heat && heat.key !== key && since < every) {
        if (!this.#heatTimer) this.#heatTimer = window.setTimeout(() => { this.#heatTimer = 0; this.invalidate(); }, every - since + 5);
      } else if (heat?.key !== key) {
        this.#heatAt = performance.now();
        // Look ahead past the viewport when the last in-view row stops short of the end, so outages use the same intervals as gap detection.
        let nextAsOf: number | null = null;
        if (s.rows.length) {
          const lastAsOf = s.rows.reduce((m, r) => Math.max(m, r.asOf), -Infinity);
          if (Math.min(v.t1, now) - lastAsOf > capMs) {
            for (const r of history.rows(v.t0, v.t1 + 2 * 86_400_000, needs)) {
              if (r.asOf > lastAsOf && (nextAsOf === null || r.asOf < nextAsOf)) nextAsOf = r.asOf;
            }
          }
        }
        const keptSide = keptArray(sides, takesAlone);
        // Under Each moment the other PnL group's snapshot of the same time counts in each moment's largest, so both share it.
        const input: HeatInput = { rows: s.rows, edges: s.edges, capMs, t0: v.t0, t1: v.t1, p0: v.p0, p1: v.p1, cols, cells, now, closedBefore: closed, coins,
          perMoment: moment, eachSide: each, momentWith: moment && pooled ? ps!.rows : null, nextAsOf, keptSide };
        const grid = heatGrid(input);
        keepSides(grid, sides, takesAlone);
        // Where nothing could be recorded (depth-gaps.ts `liqMapGaps`), read as the Depth pane reads them.
        const gaps = liqMapGaps(needs, s.rows, { rows: (t0, t1, of) => history.rows(t0, t1, of), holds: (of, from, to) => history.holds(of, from, to),
          ensure: (t0, t1, of) => history.ensure(t0, t1, wallNow, liqHistoryChanged, of) }, { t0: v.t0, t1: v.t1, now, capMs, closedTo: closed ?? -Infinity }).filter(g => !comes(g.from, g.to));
        // Nothing in force anywhere in view: said in words (below), as the Depth pane says it.
        const empty = grid.rowAt.every(k => k < 0);
        // The other group's grid doubles a redraw (some 45 ms more over 20 days): made only to fit the scale, not while one is held (Hold, or
        // Auto during a drag); the pointer's reading of both groups makes it when it needs it.
        let pool: { grid: HeatGrid | null; input: HeatInput; group: LiqGroup } | null = null;
        if (pooled) {
          const pin: HeatInput = { ...input, rows: ps!.rows, edges: ps!.edges!, momentWith: moment ? s.rows : null, nextAsOf: null };
          pool = { grid: held ? null : sidesGrid(pin, sides, takesAlone), input: pin, group: partner!.group };
        }
        const { alpha, side: lit, heldApplied, ...scale } = heatStrengths(grid, shading, input, held, pool?.grid);
        // Comparing: who holds each level, in amounts whatever the shades say (Each moment's are shares).
        const amounts: HeatInput = { ...input, perMoment: false, momentWith: null }, plus = plusRows ? sidesGrid({ ...amounts, rows: plusRows }, sides, takesAlone) : null;
        const side = plus ? whoHolds(moment ? sidesGrid(amounts, sides, takesAlone) : grid, plus, lit) : lit;
        // The scale the view was fitted to, for Hold to take and for a drag to keep; capture only a usable scale.
        if (!heldApplied && shading !== 'local' && !moment && fits && usableHeatScale(scale, each)) {
          this.#liqFit = { at: fitAt, hold: holdAt, scale };
          if (state.liqMap.hold) this.#liqMapHeld = { at: holdAt, scale };
        }
        const image = this.#heat?.image ?? document.createElement('canvas');
        // The glow: per column, whether what stood there is at true prices and where its mark is.
        let glow: GlowInput | null = null;
        if (atPrices) {
          const dp = (v.p1 - v.p0) / cells, markAt = new Int32Array(cols).fill(-1);
          for (let c = 0; c < cols; c++) {
            const row = grid.rows[grid.rowAt[c]!];
            // Above the picture is -2, so it is not taken for "not at true prices".
            if (row?.cells) { const j = Math.floor((v.p1 - row.mark) / dp); markAt[c] = j < 0 ? -2 : Math.min(j, cells); }
          }
          const step = grid.rows.find(r => r.cells)?.cells?.step ?? 0;
          glow = { cols, cells, style: state.liqMap.style, up: still ? sharp : 1, cellPx: step / dp * ph / cells, markAt, runs: grid.runs };
        }
        this.#paintLiqImage(image, cols, cells, alpha, side, takesAlone, contrast, p, glow, compare);
        heat = this.#heat = { key, baseKey, paintKey, alpha, side, scale, heldApplied, grid, input, image, glow, takesAlone, sides, pool, plus, gaps, empty, closed: closed !== null && closed > v.t0 };
        this.#heatTook = performance.now() - this.#heatAt;
        if (glow && glow.up !== sharp) this.#sharpenSoon();
        // A Range box on the layer reads this picture: it says the new one.
        this.range?.refreshHeld();
        this.#publishLiqScale({ shading, chosen, view, coins, wide: s.wide, takesAlone, contrast, held: heldApplied && state.liqMap.hold, sides, pooled: pool?.group ?? null, caption: liqMapCaption(shown, COMPACT), moment, each, compare, hot: !!glow && glow.style !== 'plain', ...pubScaleOf(scale) });
      }
    }
    if (!heat) return;
    this.#liqWhoOn = compare;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    const g = heat.grid, gx0 = v.xOf(g.t0, pw), gy0 = v.yOf(g.p1, ph);
    // Opacity (liq-map.ts): the whole picture, the scale and the key unchanged.
    ctx.globalAlpha = state.liqMap.opacity / 100;
    ctx.drawImage(heat.image, gx0, gy0, v.xOf(g.t1, pw) - gx0, v.yOf(g.p0, ph) - gy0);
    ctx.globalAlpha = 1;
    const from = heat.grid.heldFrom, heldEnd = Math.min(heat.grid.heldTo ?? now, now, v.t1);
    if (from !== null && heldEnd > from) {
      const x0 = Math.max(0, v.xOf(from, pw)), x1 = Math.min(pw, v.xOf(heldEnd, pw));
      if (x1 > x0) {
        ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, ph); ctx.clip();
        ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.16; ctx.lineWidth = 1; ctx.beginPath();
        for (let x = x0 - ph - ((x0 - ph) % 8); x < x1; x += 8) { ctx.moveTo(x, ph); ctx.lineTo(x + ph, 0); }
        ctx.stroke(); ctx.restore();
      }
      const xt = v.xOf(from, pw);
      if (xt >= 0 && xt <= pw) { ctx.globalAlpha = 0.7; ctx.fillStyle = p.muted; ctx.fillRect(Math.round(xt), 0, 1, 6); }
    }
    paintGaps(ctx, heat.gaps, { xOf: time => v.xOf(time, pw), pw, ph, mid: ph / 2, muted: p.muted, bg: p.bg });
    ctx.restore();
    // Nothing in force anywhere in view, said as the Depth pane says it: what is closed to this visitor, else what was not recorded.
    if (heat.empty && !heat.gaps.length) {
      const kind = curveOf(view);
      this.#sayHeat(ctx, pw, ph, heat.closed ? t('This stretch of the liquidation levels\' history is part of Plus.') : kind === 'takes' ? t('No take-profit levels recorded for this stretch of time.')
        : kind === 'stops' ? t('No stop levels recorded for this stretch of time.') : kind === 'both' ? t('No snapshot with both liquidations and stops in this stretch of time.')
        : t('No liquidation levels recorded for this stretch of time.'));
    }
  }

  /**
   * Where what the map draws was first recorded, for the legend's row and the dashed line (`depthStartShown`): the book's depth, or under the
   * Liquidations layer the levels history's first snapshot (BTC only; 0 while its index is not read).
   */
  #mapRecordedFrom(state: AppState): number {
    if (state.layer !== 'liquidation') return this.hub.depthSince();
    return currentCoin().coin === 'BTC' && liqLevelsUrl() && !liqMapOff(state.liqMap.contrast) ? sharedLiqHistory().index?.first ?? 0 : 0;
  }

  /** The scale the layer was last fitted to the view (`at`: what was drawn), and the one Hold keeps (`#paintLiqHeat`). */
  #liqFit: { at: string; hold: string; scale: HeatScaleUsed } | null = null;
  #liqMapHeld: { at: string; scale: HeatScaleUsed } | null = null;
  /** The scale the Liquidations layer was last drawn on, for the Heatmap deck's key (`onStats`). */
  #liqDrawn: LiqScaleDrawn | null = null;
  get liqMapScale(): LiqScaleDrawn | null { return this.#liqDrawn; }
  /**
   * A Range box on the Liquidations layer, read from the picture the map drew so it says what is drawn: null where that picture does not
   * cover the box (panned or zoomed away, another coin, not drawn yet), 'none' where nothing stood in it and nothing is missing.
   */
  liqBox(sel: RangeSelection): LiqBoxSum | 'none' | null {
    const heat = this.#heat, drawn = this.#liqDrawn;
    if (sel.p0 === null || sel.p1 === null || !heat || !drawn) return null;
    const g = heat.grid, end = Math.min(sel.t1, heat.input.now);
    // The box's minutes are whole ones: a minute past the picture's edge is the same box.
    if (sel.t0 < g.t0 - MINUTE || end > g.t1 + MINUTE || Math.min(sel.p0, sel.p1) < g.p0 || Math.max(sel.p0, sel.p1) > g.p1) return null;
    const sum = liqBoxSum(heat, sel.t0, sel.t1, sel.p0, sel.p1, drawn);
    return !(sum.long + sum.short > 0) && !sum.gaps.length && !sum.closed ? 'none' : { ...sum, unread: sum.gaps.map(g => gapText(g, sum.kind === 'takes')) };
  }
  #publishLiqScale(next: LiqScaleDrawn): void {
    const was = this.#liqDrawn;
    this.#liqDrawn = next;
    // The key changes only when something it shows does: a pan that keeps the amounts within a few per cent does not touch the toolbar.
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.02 * Math.max(Math.abs(a), Math.abs(b));
    if (was && was.shading === next.shading && was.chosen === next.chosen && was.coins === next.coins && was.wide === next.wide && was.takesAlone === next.takesAlone && was.held === next.held
      && was.contrast === next.contrast && was.sides === next.sides && was.pooled === next.pooled && was.caption === next.caption && viewKey(was.view) === viewKey(next.view)
      && was.compare === next.compare && was.moment === next.moment && was.each === next.each && near(was.med, next.med) && near(was.top, next.top) && near(was.floor, next.floor)
      && near(was.short?.med ?? 0, next.short?.med ?? 0) && near(was.short?.top ?? 0, next.short?.top ?? 0)) return;
    this.onStats();
  }

  /** A word in the middle of the Liquidations layer where it has nothing to draw. */
  #sayHeat(ctx: CanvasRenderingContext2D, pw: number, ph: number, text: string): void {
    ctx.save(); ctx.fillStyle = this.#palette.muted; ctx.textAlign = 'center'; ctx.fillText(text, pw / 2, ph / 2); ctx.restore();
  }

  /**
   * What the Liquidations layer reads under the pointer (liq-map.ts `liqMapReading`), the other PnL group's bucket only where comparing
   * groups is open (`compareLocked`).
   */
  #liqHeatLines(at: number, price: number): { mark: number; lines: InfoLine[] } | null {
    const heat = this.#heat;
    if (!heat) return null;
    const read = liqMapReading(heat, this.#liqDrawn, at, price, compareLocked());
    if (read) return read;
    // In a gap: what it is (depth-gaps.ts), under what the map draws.
    const gap = heat.gaps.find(g => at >= g.from && at < g.to);
    return gap ? { mark: 0, lines: [...(this.#liqDrawn ? [{ text: this.#liqDrawn.caption, color: 'muted' as const }] : []), { text: gapText(gap) }] } : null;
  }


  /** Volume baseline and anomaly flags for the candles on screen, recomputed only when the candles or the sensitivity change. */
  #volumeAnalysis(state: AppState): VolumeAnalysis {
    const key = `${state.highlight.mult}|${state.highlight.length}`;
    if (this.#volume && this.#volume.candles === state.candles && this.#volume.key === key) return this.#volume;
    const values = new Float64Array(state.candles.length);
    for (let i = 0; i < values.length; i++) values[i] = state.candles[i]![5];
    this.#volume = { candles: state.candles, key, found: anomalies(values, state.highlight) };
    return this.#volume;
  }

  /**
   * Volume histogram along the bottom of the chart. Ordinary bars stay dim; bars above the rolling mean + k sigma are full strength,
   * the dashed line is that threshold, and a faint column behind an anomalous bar marks its time slot all the way up the chart.
   */
  #paintVolume(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number, narrowing: number): void {
    this.#strip = null; this.#stripNames = [];
    if (!state.show.volume || !this.candlesDrawn(state).length) return;
    const chartTf = TIMEFRAMES[state.timeframe] ?? 3_600_000, v = this.view, p = this.#palette;
    // Zoomed out until the chart's candles have no room (`drawnTimeframe`), the strip's bars are of a longer timeframe: what the venues traded
    // in it where the recording reaches, the exchange's own candles of it before (Karl, 2026-10-30: thousands of hourly bars froze the page).
    // Beside the footprint's rows the bars are the chart's candles, so they narrow with it only then.
    const { ms: tf, name: tfName } = drawnTimeframe(chartTf, v.t1 - v.t0, pw), coarse = tf !== chartTf;
    if (coarse) narrowing = 0;
    // Each bar on its candle's own pixels.
    const { shape, middle } = this.#candlePlace(tf, narrowing), body = shape.body / this.#dpr;
    // A profile by time where the recording reaches, the market's own candles before it (measures/volume-strip.ts, Karl, 2026-10-20): the
    // venues' flow on the candles' boundaries, from a run of the Highlights' length before the screen so their baseline starts on it.
    const now = pageNow(), ids = flowIds(state, this.hub.flow.ids), tracks = ids.flatMap(id => { const k = this.hub.flow.track(id); return k ? [k] : []; }), coins = inCoins();
    const margin = Math.max(0, state.highlight.length) * tf, left = Math.floor((v.t0 - margin) / tf) * tf, kept = askedSpan(left, Math.min(v.t1, now));
    // A membership's older history is flow a minute at a time from weeks back (archive/chart-history.ts).
    const older = this.hub.flowMinutesState === 'ready' ? this.hub.older?.flowFirst ?? null : null, asked = older === null ? kept : { from: Math.min(kept.from, Math.max(left, older)), to: kept.to };
    let rows: TimeRows | null = null;
    if (tracks.length && asked.to > asked.from) {
      ensureDeltaFlow(this.hub, flowLoadIds(state, this.hub.flow.ids), asked.from, Date.now());
      // The closed buckets worked out once (again only when the flow loads more or the markets change), the one under way each second.
      const from = Math.floor(asked.from / tf) * tf, open = Math.max(from, Math.min(asked.to, Math.floor(now / tf) * tf));
      // In coins (app/units.ts) the rows carry what the box prints too, from the markets' coin tracks; the bars stay on the dollars.
      const coinTracks = coins ? ids.flatMap(id => { const k = this.hub.flow.track(id, true); return k ? [k] : []; }) : null;
      const made = (a: number, b: number): TimeRows => { const r = flowRows(tracks, a, b, tf, now); return coinTracks ? withFlowCoins(r, coinTracks) : r; };
      const key = `${tf}|${from}|${open}|${ids.join(',')}|${this.hub.flow.loads}|${coins ? 'coins' : 'usd'}`;
      if (this.#stripRows?.key !== key) this.#stripRows = { key, rows: made(from, open) };
      rows = asked.to > open ? joinRows(this.#stripRows.rows, made(open, asked.to)) : this.#stripRows.rows;
    }
    // The seam is where the recording kept begins (`recordedSince`, as the status bar says it), not where the flow loaded so far reaches: a
    // stretch still loading is a gap that fills in, never a candle that flashes over recorded history.
    const recorded = this.hub.recordedSince > 0 ? this.hub.recordedSince : rows?.recordedSince ?? null, since = older === null ? recorded : Math.min(older, recorded ?? older);
    // Before the recording: the chart market's candles, split by their taker buys where the exchange says them (Binance's, read by the page).
    // The candles are the series the chart reads (`seriesInstrument`: another market's when the chart's own has none), named and split as it.
    const series = state.seriesInstrument || state.marketId, target = historyTarget(series, currentCoin()), venue = target?.id.slice(0, target.id.indexOf(':')) ?? '';
    const binance = !!target && target.own && (venue === 'binance' || venue === 'binancespot'), market = venueLabel(target?.own ? target.id : series);
    // Where the view begins before the chart's first candle, the exchange's own candles of the timeframe stand in back to its start
    // (`stripHistoryFrom`): those read before for a wider view are drawn too, wherever they fall in it.
    const drawn = this.candlesDrawn(state);
    let own: ReadonlyMap<number, CandleRow> | null = null, candles = drawn;
    if (coarse) {
      // The exchange's candles of the strip's timeframe from the view's start (with the Highlights' run before it), and the chart's added up
      // into it where those are not (yet) there, or for a market whose exchange does not say who bought.
      const earliest = Math.floor((v.t0 - margin) / tf) * tf;
      const exchange = binance && (since === null || earliest < since) ? this.#coarseTaker.get(this.hub, state, tf, earliest, () => this.invalidate()) : null;
      const held = this.#coarseCandles;
      if (held?.drawn !== drawn || held.exchange !== exchange || held.tf !== tf) this.#coarseCandles = { drawn, exchange, tf, ...coarseCandles(drawn, chartTf, tf, exchange) };
      candles = this.#coarseCandles!.rows; own = this.#coarseCandles!.own;
    } else {
      const firstDrawn = drawn[0]![0], reach = binance ? stripHistoryFrom(firstDrawn, v.t0 - margin, tf) : Infinity;
      const earliest = Math.min(reach, drawn.find(c => c[0] + tf >= v.t0 - margin)?.[0] ?? v.t0);
      let taker: Map<number, CandleRow> | null = null;
      if (binance && (since === null || earliest < since)) own = taker = this.takerRows(state, tf, earliest);
      if (taker && reach < firstDrawn) {
        if (this.#stripCandles?.drawn !== drawn || this.#stripCandles.own !== taker) this.#stripCandles = { drawn, own: taker, rows: withEarlier(drawn, taker, firstDrawn) };
        candles = this.#stripCandles.rows;
      }
    }
    const place = (start: number): { x: number; w: number } => ({ x: middle(start), w: body });
    const all = stripBars(candles, tf, rows, since, now, v.t0 - margin, v.t1, place, start => own?.get(start), replaying(), coins);
    const first = all.findIndex(b => b.t + tf >= v.t0), cut = first < 0 ? all.length : first, bars = all.slice(cut);
    const found = state.highlight.on ? this.#stripHighlights.of(all, state.highlight) : null, highlights = found ? { flag: found.flag.slice(cut), threshold: found.threshold.slice(cut) } : null;
    const height = volumeBand(ph), top = ph - height - 6;
    const total = bars.reduce((sum, b) => b.source === 'recorded' ? sum + b.buy + b.sell : sum, 0);
    const hv = state.hover, hy = hv && hv.source === 'heat' && hv.price !== null ? v.yOf(hv.price, ph) : NaN, at = hv?.t ?? NaN;
    // A bar answers for the whole of its time, whichever pixels it stands on.
    const hovered = hy >= top && hy <= ph ? bars.findIndex(b => at >= b.t && at < b.t + tf) : -1;
    // The candles' part named ≈ while any of its bars is an estimate (its volume at its typical price), plainly where all are as reported.
    const estimated = bars.some(b => b.source === 'candle' && !b.exact);
    this.#stripNames = paintVolumeStrip(ctx, bars, { pw: this.#plotEnd(pw), ph, height, palette: this.#tradedPalette(state), bars: state.traded.bars, emphasis: state.traded.emphasis, highlights,
      recorded: `${t('Volume')} · ${tfName}`, candles: estimated ? t('≈ {market} {tf} candles', { market, tf: tfName }) : t('{market} {tf} candles', { market, tf: tfName }), hovered,
      // The note under the legend, where a short map's one line reaches the names (`layNote`): a name under it is left out.
      clear: state.liqLevels.on && this.#liqNoteBox ? { x0: this.#liqNoteBox.x0 - 4, x1: this.#liqNoteBox.x1 + 4, y0: this.#liqNoteBox.top, y1: this.#liqNoteBox.bottom } : null });
    this.#strip = { bars, rows, ids, tf, top, market, tfName, reports: binance, total };
  }

  /**
   * The market orders of a recorded strip bar, from the footprint's statistics of the strip's own markets for that candle (one request, rows
   * of the whole range, the whale size as a line, each market's part), read once the pointer rests on it; undefined for a bar of no recording
   * or with too many markets for one question. In a replay only the minutes before the replay's time are asked. An answer without the bar
   * fails (asked again later): a bar the recording holds has its minutes, so its absence is not a candle without statistics.
   */
  #stripOrders(state: AppState, s: StripState, bar: StripBar, whale: number): ReturnType<StripOrderCache['want']> | undefined {
    const to = replaying() ? Math.min(bar.t + s.tf, Math.floor(pageNow() / 60_000) * 60_000) : bar.t + s.tf;
    // A bar of a longer timeframe than the chart's (zoomed out, `drawnTimeframe`) is several of the footprint's candles: not asked.
    if (bar.source === 'candle' || bar.source === 'gap' || !s.ids.length || s.ids.length > MAX_PROFILE_INSTRUMENTS || !(to > bar.t) || s.tf !== (TIMEFRAMES[state.timeframe] ?? 3_600_000)) { this.#orders.rest(); return undefined; }
    // The whale size is part of the question: another size is other whale dollars, even where neither is asked as a line.
    const cuts = linesToAsk([state.barStatOptions.whaleUsd], scaledUsd), index = cuts.findIndex(c => Math.abs(c - whale) <= 1e-6 * whale), inst = s.ids.join(',');
    const key = `${inst}|${state.timeframe}|${bar.t}|${cuts.join(',')}|${whale}`, open = bar.t + s.tf + FOOTPRINT_SETTLE_MS > Date.now();
    return this.#orders.want(key, { to, open }, at => this.hub.footprint(inst, state.timeframe, bar.t, at, WHOLE_RANGE_STEP, cuts, undefined, s.ids.length > 1).then(body => {
      const raw = body.bars.find(b => b.t === bar.t);
      if (!raw) throw new Error('the candle is not in the answer');
      return stripOrdersOf(readBar(raw, cuts.length, body.venues), { size: whale, index }, s.tf);
    }), () => this.invalidate());
  }

  /** The volume strip's bar under the pointer, while it is over the strip (the strip owns its rectangle). */
  #stripAt(x: number, y: number, ph: number, pw: number): number {
    const s = this.#strip; if (!s || y < s.top || y > ph) return -1;
    const at = this.view.tOf(x, pw);
    return s.bars.findIndex(b => at >= b.t && at < b.t + s.tf);
  }

  /**
   * Large executed trades as bubbles at their time and price, coloured by the side that took liquidity, their area in proportion to the
   * notional with the largest in view the biggest (see bubbleRadius). Only the
   * biggest few hundred in view are drawn, so zooming out keeps the picture about size; trades at or above the whale tier get a glow.
   * They fade under the footprint, whose rows say the same thing in more detail. A bubble large enough carries its exchange's mark, and
   * while the pointer is on one, the bubbles of the other venues step back and that venue's own are ringed: where else it traded.
   */
  /** The largest prints and liquidations in view as last found (`#printsInView`), each with the key it was found for. */
  #bubblesHeld: { key: string; list: Print[] } = { key: '', list: [] };
  #liquidationsHeld: { key: string; list: Liquidation[] } = { key: '', list: [] };
  /**
   * `topPrints` for the view, kept while nothing it reads has changed: it scanned the window on every frame, half of the bubbles' drawing and
   * two thirds of the liquidations' on Karl's 2560 px map (2026-11-14). The window is widened to whole pixels of the view's time, so what is
   * kept depends on its key alone, whichever frame found it: the book's version (bumped on every change of its items), `filters` (the sizes,
   * the side and the venues `instrumentShown` lets in, `shownKey`), the pixel grid (the span over the plot's width) and the pixels the view
   * starts and ends on, its prices and the count. A print up to a pixel beyond either edge may be drawn, as far in as its bubble reaches. A
   * replay moves its right edge every frame (the replay's moment): it asks afresh.
   */
  #printsInView<T extends { t: number; price: number; usd: number }>(held: { key: string; list: T[] }, book: { readonly items: T[]; readonly version: number }, filters: string, pw: number, limit: number, hidden: (p: T) => boolean): T[] {
    const v = this.view;
    if (replaying()) return topPrints(book.items, v.t0, Math.min(v.t1, pageNow()), v.p0, v.p1, limit, hidden);
    const px = (v.t1 - v.t0) / pw, i0 = Math.floor(v.t0 / px), i1 = Math.ceil(v.t1 / px);
    const key = `${book.version}|${filters}|${px}|${i0}|${i1}|${v.p0}|${v.p1}|${limit}`;
    if (held.key !== key) { held.list = topPrints(book.items, i0 * px, i1 * px, v.p0, v.p1, limit, hidden); held.key = key; }
    return held.list;
  }

  /** `STEP_BACK` while position circles are lit under the bubbles, the absorption squares and the liquidations, else 1: those circles answer the pointer before them. */
  #back = 1;
  /** How strongly those three were last drawn: `#back`, or less while a bar of Flow history has its own lit over them (`#link`, `#linkFades`). */
  #dim = 1;
  #bubbleMax = 0;
  #diamondMax = 0;
  /**
   * The bar of Flow history pointed at or clicked there (panes/flow-link.ts): its orders, or its liquidations, are drawn again in the pointer's layer
   * at full strength, and the map's own step back behind them. With Trades off its orders are drawn all the same, and nothing steps back for them: no
   * trade is on the map for them to stand out from.
   */
  readonly #link = new FlowLink({
    read: async (from, to, minUsd, whole) => { if (whole) return readWhole((a, b) => this.hub.printsIn(a, b, minUsd), from, to, minUsd); const a = await this.hub.printsIn(from, to, minUsd); return { ...a, whole: a.floor <= minUsd }; },
    coin: () => currentCoin().coin,
    redraw: () => { this.invalidateHover(); }, again: ms => { if (ms === undefined) { this.invalidateHover(); return; } clearTimeout(this.#linkTimer); this.#linkTimer = setTimeout(() => { this.invalidateHover(); }, ms); },
    told: (pick, lit) => { this.onFlowLit?.(pick, lit); },
    still: () => this.#stillMotion?.matches === true, now: () => performance.now(), clock: () => Date.now(),
  });
  #linkTimer: ReturnType<typeof setTimeout> | undefined;
  /** The orders of the flow column's row pointed at, where they stand on the map, and the picture of them the pointer's layer copies. */
  readonly #rows = new RowReads({
    ask: (from, to, minUsd, only, signal) => this.hub.printsOf(from, to, minUsd, only, signal), live: () => this.hub.prints, from: (from, to) => this.hub.printsFrom(from, to), revision: () => `${currentCoin().coin}|${this.hub.printsRevision}`,
    now: () => performance.now(), clock: () => this.hub.sourceNow(), told: () => { this.invalidateHover(); },
  });
  /** The row pointed at whose orders are read from everywhere in its stretch. */
  #sampled = '';
  readonly #slices = new RowSlices({
    ask: (starts, ms, minUsd, signal) => this.hub.printsAt(starts, ms, minUsd, signal), coin: () => currentCoin().coin, revision: () => String(this.hub.printsRevision),
    now: () => performance.now(), clock: () => this.hub.sourceNow(), told: () => { this.invalidateHover(); },
  });
  /**
   * What is drawn of the flow column's row: always dots (Karl, 2026-12-17: "the other ones just show a smear, a smudge, a dirty line"). Its orders, all of
   * them where they can be read, else some from everywhere in the stretch; and where the recording keeps none of its size, what they add up to.
   */
  #rowOf(pick: FlowPick, pw: number, ph: number): RowOrders {
    const at = pick.row!, v = this.view, x0 = Math.max(0, v.xOf(at.start, pw)), x1 = Math.min(pw, v.xOf(Math.min(at.end, pick.to), pw));
    const sums = this.rowSums?.(pick, priceAt => dotsFor(x0, x1, x => Math.max(0, Math.min(ph, v.yOf(priceAt(v.t0 + x / pw * (v.t1 - v.t0)), ph))))) ?? null;
    const added = (why: 'small' | 'bare' | 'none', state: RowOrders['state'] = 'ready', wake = Infinity): RowOrders => ({ orders: sums?.dots() ?? [], floor: pick.min, state, more: false, wake, ...(sums ? { sums: { per: sums.per, why } } : {}) });
    if (pick.kind !== 'orders') return added('small');
    // The way a row is read is kept while it is pointed at, unless its orders became far fewer (zoomed in): at the limit it would change with every bar.
    const many = (sums?.over ?? 0) > ROW_MAX * (this.#sampled === at.key ? 0.5 : 1);
    this.#sampled = many ? at.key : '';
    if (sums && many) {
      this.#rows.leave();
      const some = this.#slices.want({ key: at.key, from: at.start, to: Math.min(at.end, pick.to), min: pick.min, max: pick.max, ids: pick.ids, least: scaledUsd(SIZE_EDGES[1]!) }, {
        key: plotKey(v, pw, ph, 1, at.start), at: t => { const x = v.xOf(t, pw), y = v.yOf(sums.priceAt(t), ph); return x >= 0 && x <= pw && y >= 0 && y <= ph ? { x, y } : null; },
      });
      if (some.bare > ROW_BARE || (!some.orders.length && some.state === 'failed')) return added('bare', some.state, some.wake);
      return some.mean > 0 ? { ...some, about: Math.max(some.orders.length, sums.gross / some.mean) } : some;
    }
    this.#slices.leave();
    const own = this.#rows.want({ key: at.key, from: pick.from, to: pick.to, min: pick.min, max: pick.max, ids: pick.ids });
    // Read, and none of them there though the row traded: they are not kept one by one here, or were all too small to be.
    return sums && sums.gross > 0 && own.state !== 'reading' && !own.orders.length ? added(own.state === 'failed' || own.floor >= pick.max ? 'bare' : 'none', own.state, own.wake) : own;
  }
  readonly #rowPlaces = new RowPlaces();
  readonly #rowPicture = new RowPicture();
  /** Whether what is lit, or was last, is liquidations. */
  #linkForced = false;
  #linkFades(state: AppState): boolean { return this.#linkForced || state.show.bubbles; }
  #dimOf(state: AppState): number { return Math.min(this.#back, 1 - (1 - STEP_BACK) * (this.#linkFades(state) ? this.#link.back : 0)); }
  readonly #stillMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  #paintLink(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const v = this.view, p = this.#palette, s = state.tradeBubbles, l = state.liquidations, shown = instrumentShown(state), until = replaying() ? pageNow() : Infinity, bar = this.flowPick?.() ?? null;
    const of = (pick: FlowPick): boolean => pick.kind === 'liquidations';
    if (!bar?.row || bar.kind !== 'orders') this.#rows.leave();
    if (!bar?.row) this.#slices.leave();
    const grow = rowGrow((v.t1 - v.t0) / pw);
    // Against the largest bubble drawn; with none drawn on one scale for the coin, so a bar or a row of small orders is not drawn as one of large ones.
    const radius = (usd: number, largest: number): number => bubbleRadius(usd, Math.max(this.#bubbleMax || scaledUsd(FULL_BUBBLE_USD), largest)) * s.scale;
    this.#link.find({
      pick: bar && (bar.row || bar.to <= until) ? bar : null, // a replay moved back past the bar: the pane lets go of it at its own drawing, after this one
      drawn: pick => of(pick) ? this.#diamonds : this.#bubbles,
      held: pick => of(pick) ? this.hub.liquidations.items : this.hub.prints.items,
      // A bar names its sizes and its side: the Trades button's are for the trades the map shows on its own.
      allows: (_, item) => shown(item.id) && (isPrint(item) || !liquidationHidden(item, l)),
      rule: pick => `${of(pick) ? `${scaledUsd(l.minUsd)}|${l.side}` : ''}|${shownKey(state)}`,
      place: (_, item, largest) => {
        const x = v.xOf(item.t, pw), y = v.yOf(item.price, ph);
        if (x < 0 || x > pw || y < 0 || y > ph || item.t >= until) return null;
        return { x, y, r: isPrint(item) ? radius(item.usd, largest) : diamondRadius(item.usd, Math.max(this.#diamondMax, largest)) * l.scale * Math.max(2 / 3, circleScale(pw, isPhone())) };
      },
      hidden: pick => {
        if (!of(pick)) return null;
        return !l.on ? 'off' : (pick.side !== null && l.side !== 'both' && (l.side === 'short' ? 'buy' : 'sell') !== pick.side) || !pick.ids.some(shown) ? 'settings' : null;
      },
      floor: pick => this.hub.printsFrom(pick.from, pick.to), within: pick => this.hub.printsWithin(pick.from, pick.to),
      row: pick => this.#rowOf(pick, pw, ph),
      placed: (pick, { orders, sums }) => this.#rowPlaces.place(orders, {
        key: `${sums ? 'sums' : 'orders'}|${plotKey(v, pw, ph, this.#dpr, pick.row!.start)}|${s.scale}|${until === Infinity ? '' : Math.floor(until / 1000)}|${pick.to}`, w: pw, h: ph,
        x: t => v.xOf(t, pw), y: price => v.yOf(price, ph), from: pick.row!.start, until: Math.min(until, pick.to), r: usd => rowRadius(unscaledUsd(usd)), grow: grow * s.scale,
      }, sums !== undefined),
    });
    this.onRowLit?.(this.#link.row);
    const lit = this.#link.of ?? bar;
    if (lit) this.#linkForced = of(lit); // what is lit, not what is pointed at: that may have none; but a bar clicked is read with nothing lit
    if (Math.abs(this.#dimOf(state) - this.#dim) > 0.001) this.invalidate(); // the map's own were drawn for what was lit before: they step back, or no longer do
    const k = this.#link.back;
    if (k <= 0 || !this.#link.marks.length) return;
    const mark = (on: CanvasRenderingContext2D, m: LinkedMark): void => {
      const size = m.liq ? Math.min(14, Math.round(m.r * 0.85)) : Math.min(18, Math.max(10, Math.round(m.r * 0.9)));
      if (m.liq ? m.r >= 10 : s.marks && m.r >= 7) drawVenueMark(on, (m.print ?? m.liq!).id, m.x, !m.liq && s.labels && m.r >= 16 ? m.y - size * 0.45 : m.y, size);
      if (!m.print || !s.labels || (s.marks && m.r < 16)) return;
      const label = amount(inUnits(m.print.usd, m.print.price)), font = Math.min(12, Math.max(9, m.r * 0.5));
      on.font = `600 ${font}px ui-sans-serif, system-ui, sans-serif`;
      if (on.measureText(label).width > 2 * m.r - 4) return;
      const y = s.marks ? m.y + size * 0.55 + font * 0.2 : m.y;
      on.save(); on.textAlign = 'center'; on.textBaseline = 'middle'; on.lineWidth = 3; on.strokeStyle = p.dark ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.85)'; on.fillStyle = p.text;
      on.strokeText(label, m.x, y); on.fillText(label, m.x, y); on.restore();
    };
    if (this.#link.of?.row) {
      this.#rowPicture.draw(ctx, this.#link.marks, k, { w: pw, h: ph, dpr: this.#dpr, look: `${s.marks}|${s.labels}|${units()}` }, p, mark);
      return;
    }
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    paintLinked(ctx, this.#link.marks, k, p, m => { mark(ctx, m); });
    ctx.restore();
  }

  /**
   * The bar read in Market orders while a lane of it is pointed at, shaded across the map, so a bar of the pane is found on the candles. One clicked
   * stays, with its edges drawn as the pane draws them. The pointer's layer: moving along a lane never draws the map again.
   */
  #paintPaneBar(ctx: CanvasRenderingContext2D, ph: number): void {
    const bar = this.paneBar?.() ?? null, p = this.#palette;
    if (!bar) return;
    const x0 = Math.max(0, this.view.xOf(bar.from, this.plotW)), x1 = Math.min(this.plotW, this.view.xOf(bar.to, this.plotW));
    if (x1 <= 0 || x0 >= this.plotW) return;
    ctx.save();
    ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.1 : 0.07; ctx.fillRect(x0, 0, Math.max(1, x1 - x0), ph);
    if (bar.held) { ctx.globalAlpha = 0.45; for (const t of [bar.from, bar.to]) { const x = Math.round(this.view.xOf(t, this.plotW)); if (x >= 0 && x <= this.plotW) ctx.fillRect(t === bar.from ? x : x - 1, 0, 1, ph); } }
    ctx.restore();
  }

  #paintBubbles(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#bubbles = [];
    this.#back = this.circlesLit?.() === true ? STEP_BACK : 1; // the dots are drawn first: they know by now
    const back = this.#dim = this.#dimOf(state);
    this.#bubbleMax = 0;
    if (!state.show.bubbles) return;
    const v = this.view, p = this.#palette, fade = 1 - 0.85 * this.#lodFrame.barAlpha;
    if (fade <= 0.02) return;
    const small = circleScale(pw, isPhone()), limit = circleLimit(pw, isPhone());
    const s = state.tradeBubbles, shown = instrumentShown(state);
    const hidden = (print: Print): boolean => bubbleHidden(print, s) || !shown(print.id);
    const visible = this.#printsInView(this.#bubblesHeld, this.hub.prints, `${scaledUsd(s.minUsd)}|${s.side}|${shownKey(state)}`, pw, limit, hidden);
    if (!visible.length) return;
    const whale = scaledUsd(state.sounds.tiers[2]?.usd ?? 400_000);
    ctx.save();
    const ordered = [...visible].sort((a, b) => a.usd - b.usd), largest = this.#bubbleMax = ordered[ordered.length - 1]!.usd;
    for (const print of ordered) {
      const x = v.xOf(print.t, pw), y = v.yOf(print.price, ph), r = small < 1 ? Math.max(3, bubbleRadius(print.usd, largest) * s.scale * small) : bubbleRadius(print.usd, largest) * s.scale;
      if (x < -r || x > pw + r) continue;
      this.#bubbles.push({ x, y, r, print });
    }
    const focus = back < 1 ? null : this.#bubbleFocus(state, pw, ph), venueOf = (print: Print): string => print.id.slice(0, print.id.indexOf(':'));
    const dim = (print: Print): number => back < 1 ? back : focus !== null && venueOf(print) !== focus ? 0.2 : 1, ringed = this.bubbleRings?.() ?? null;
    for (const { x, y, r, print } of this.#bubbles) {
      const color = print.side === 'buy' ? p.bid : p.ask, k = dim(print);
      ctx.globalAlpha = s.opacity * fade * k; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.95 * fade * k;
      if (print.usd >= whale && k === 1) { const glow = glowOf(color, r, this.#dpr); ctx.drawImage(glow.image, x - glow.half, y - glow.half, glow.half * 2, glow.half * 2); }
      ctx.lineWidth = print.usd >= whale ? 1.8 : 1; ctx.strokeStyle = print.usd >= whale ? (p.dark ? '#ffffff' : '#14171c') : color;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      // An order that opened a position still open: ringed in its side's colour, with a soft edge, where its circle stands (Karl, 2026-12-13).
      const ring = ringed?.(print) ?? null;
      if (ring) { ctx.strokeStyle = ring; ctx.globalAlpha = 0.28 * fade * k; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = fade * k; ctx.lineWidth = 2; ctx.stroke(); }
      // The hovered venue's bubbles, ringed in the text colour a little outside their own edge.
      if (focus !== null && k === 1) { ctx.globalAlpha = fade; ctx.lineWidth = 1.5; ctx.strokeStyle = p.text; ctx.beginPath(); ctx.arc(x, y, r + 2.5, 0, Math.PI * 2); ctx.stroke(); }
    }
    // The exchange's mark in each bubble that can hold it; with sizes written too, the mark goes above the middle and the size below it.
    const MARK_MIN_R = 7, BOTH_MIN_R = 16, markSize = (r: number): number => Math.min(18, Math.max(10, Math.round(r * 0.9)));
    if (s.marks) for (const b of this.#bubbles) {
      if (b.r < MARK_MIN_R) continue;
      const size = markSize(b.r), k = dim(b.print);
      ctx.globalAlpha = fade * (back < 1 ? back : k < 1 ? 0.35 : 1);
      drawVenueMark(ctx, b.print.id, b.x, s.labels && b.r >= BOTH_MIN_R ? b.y - size * 0.45 : b.y, size);
    }
    // The size written in each bubble that can hold it, the largest first; one that would run into another's is left to the hover box.
    if (s.labels) {
      const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
      ctx.globalAlpha = fade; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3;
      ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.85)'; ctx.fillStyle = p.text;
      for (let i = this.#bubbles.length - 1; i >= 0; i--) {
        const b = this.#bubbles[i]!, label = amount(inUnits(b.print.usd, b.print.price)), size = Math.min(12, Math.max(9, b.r * 0.5));
        // A bubble with a mark in its middle writes its size under the mark, if it is large enough for both, and otherwise not at all.
        const marked = s.marks && b.r >= MARK_MIN_R;
        if (marked && b.r < BOTH_MIN_R) continue;
        const ly = marked ? b.y + markSize(b.r) * 0.55 + size * 0.2 : b.y;
        ctx.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`;
        const w = ctx.measureText(label).width;
        if (w > 2 * b.r - 4) continue;
        const box = { x0: b.x - w / 2, x1: b.x + w / 2, y0: ly - size / 2, y1: ly + size / 2 };
        if (placed.some(q => q.x0 < box.x1 && box.x0 < q.x1 && q.y0 < box.y1 && box.y0 < q.y1)) continue;
        ctx.globalAlpha = fade * dim(b.print);
        placed.push(box); ctx.strokeText(label, b.x, ly); ctx.fillText(label, b.x, ly);
      }
    }
    ctx.restore();
  }

  /**
   * Where candles `len` long stand and how they are shaped (candle-shape.ts), for everything drawn as one or beside one: `x`, the middle of the
   * body of the candle starting at `t` before it is put on whole device pixels, and `middle`, where that puts it, both in the plot's CSS pixels.
   * `narrowing`: how far the candle has slid to the left of its slot, its body narrowed, for the footprint's rows. An OHLC bar is no wider than
   * BAR_MOST_PX.
   */
  #candlePlace(len: number, narrowing = 0, bars = false): { shape: CandleShape; x: (t: number) => number; middle: (t: number) => number } {
    const v = this.view, pw = this.plotW, slot = Math.max(1, pw * len / (v.t1 - v.t0)), layout = footprintLayout(slot), normal = candleBody(slot);
    const body = normal + (Math.max(1, layout.body) - normal) * narrowing, shape = candleShape(slot, this.#dpr, bars ? Math.min(BAR_MOST_PX, body) : body);
    const x = (t: number): number => { const middle = v.xOf(t + len / 2, pw); return narrowing > 0 ? middle + (v.xOf(t, pw) + layout.candleCenter - middle) * narrowing : middle; };
    return { shape, x, middle: t => (candleLeft((this.#left + x(t)) * this.#dpr, shape) + shape.body / 2) / this.#dpr - this.#left };
  }

  #paintCandles(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number, narrowing = 0): void {
    const tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, v = this.view, p = this.#palette;
    // While the trade dust or the PnL positions show, a candle is its outline and a thin wick: a filled body (and its halo) would hide the
    // orders or the positions' dots inside it (Karl, 2026-12-10, for the positions). Outline candles are outlines always; OHLC bars and the line
    // are drawn their own way (chart-type.ts).
    const type = this.#drawnType(state), over = (this.#dustOn(state) && !this.#dustFailed) || this.positionsDrawn?.() === true;
    // Where a slot has no room for a candle (`candleMinPx`) the candles drawn are longer ones made of them (`drawnTf`, `zoomedRows`; a user,
    // 2026-11-11: "need to be able to see candles on higher zoom outs"): hundreds of marks a pixel or two wide showed neither shape nor
    // direction (and a 45-day view of hourly ones was drawn at 14 frames a second, 2026-10-30). Only where even those would be too narrow
    // (a view of years with no price history) is it the line through the closes.
    const zoomed = type !== 'line' && this.#zoomedShown(state), len = zoomed ? this.drawnTf(state) : tf, bar = Math.max(1, pw * len / (v.t1 - v.t0));
    if (zoomed) narrowing = 0;
    const volume = zoomed ? null : this.#volumeAnalysis(state), hot = (i: number): boolean => volume !== null && state.highlight.on && volume.found.flag[i] === 1;
    const thin = !zoomed && bar < stickMinPx(screenRatio());
    const hollow = over && hollowFits(candleBody(bar), isPhone()), kind: CandleKind = type === 'bars' ? 'bars' : type === 'outline' ? 'outline' : hollow ? 'bare' : 'filled';
    if (type === 'line' || thin) { this.#paintCloseLine(ctx, state, pw, ph, tf, footprintLayout(bar), narrowing, hot, thin); return; }
    // Every candle, the one still forming too, has the same body and stands in the middle of its slot, so the spacing is the same all along. With
    // the footprint on, it slides to the left of its slot and keeps a solid body, the row column takes the rest.
    const { shape, x } = this.#candlePlace(len, narrowing, kind === 'bars'), batch = new CandleBatch(kind, shape, this.#left, ph);
    // A candle's own colours or the theme's (candle-colours.ts); a script's colour for the candle comes first (not for the longer candles: it is
    // a chart candle's). A candle too narrow for a body beside its wick has the wick in the body's colour, so its direction shows, unless a wick
    // colour was chosen. The theme's border is for wide candles of the chart's own: the narrow ones have none, and so neither have the longer ones
    // that take their place, however wide, or the look would change with the length.
    const inks = new Map<string, BatchInk>(), stick = kind === 'filled' && shape.body < 3, rim = zoomed ? 0 : edgeStrength(bar);
    const inkOf = (up: boolean, script: string): BatchInk => {
      const key = up ? `up${script}` : `down${script}`, held = inks.get(key); if (held) return held;
      const dir = up ? 'up' : 'down', own = state.candleColors[dir], ink = candleInk(state.candleColors, dir, p, kind === 'filled', script), tint = own.wick ?? ink.body;
      const made = { ...ink, wick: stick ? tint : ink.wick, tint, rim: own.border ? 1 : rim, sheer: script !== '' };
      inks.set(key, made); return made;
    };
    // Highlights rings a candle of unusual volume, hollow, filled or a bar, while it is wide enough to be told from its neighbours: narrower, the
    // ring (a blur each) covers the candles beside it, and the volume strip marks the candle as well. Its width apart from the footprint's:
    // beside the footprint's rows a body is thin by design, its neighbours far apart.
    const ringed = candleBody(bar) >= 3;
    const draw = (rows: readonly CandleRow[], rings: boolean): void => {
      // Those in view alone: the rows are in time order, and a chart can hold tens of thousands.
      for (let i = lowerBound(rows, v.t0 - len); i < rows.length; i++) {
        const c = rows[i]!; if (c[0] > v.t1) return;
        const ink = inkOf(c[4] >= c[1], zoomed ? '' : this.candleColor(c[0]));
        batch.add(x(c[0]), v.yOf(c[2], ph), v.yOf(c[3], ph), v.yOf(c[1], ph), v.yOf(c[4], ph), ink, rings && hot(i) ? ink.body : '');
      }
    };
    if (zoomed) draw(this.zoomedRows(state, len), false);
    // The exchange's candles before the chart's own; Highlights rings only the chart's own (its baseline is theirs).
    else { draw(this.historyCandles(state), false); draw(state.candles, ringed); }
    // A contrasting halo/outline keeps candles legible over both pink and green heat; it fades out over the dimmed footprint view. Beside the
    // footprint's rows the wick takes the body's colour (its own, where it has one), the edge fading under it.
    batch.paint(ctx, { halo: p.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.7)', edge: 1 - 0.85 * narrowing, tint: Math.min(1, narrowing * 1.5) });
  }

  /** RTB: boxes of the mode's footprint row columns and candle-level brackets for overlay text/plates to keep clear of (empty outside the mode). */
  #modeFootprintAvoid(state: AppState, pw: number, ph: number): ModeBox[] {
    if (!(footprintModeHeat() !== null && state.show.footprint && this.#lodFrame.barAlpha > 0.005 && this.#footprint.step > 0)) return [];
    const v = this.view, tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000, slot = pw * tfMs / (v.t1 - v.t0), lay = this.#signals.rowLayout(slot, state.footprint);
    return [
      ...footprintColumnBoxes(this.#footprint.bars.values(), { tfMs, pw, ph, step: this.#footprint.step, xOf: (t, w) => v.xOf(t, w), yOf: (q, h) => v.yOf(q, h), colLeft: lay.colLeft, colWidth: lay.colWidth + (lay.endPiece ?? 0), from: v.t0, to: v.t1 }),
      ...candleLevelBoxes(this.#footprint, this.#lodFrame, tfMs, v, pw, ph, state.footprint, undefined, this.hub.sourceNow(), this.#left, this.#drawnType(state)),
    ];
  }

  /**
   * The highest and the lowest price of the candles on screen, each with a tiny tag of its exact price on a short leader beside its candle (Karl,
   * 2026-12-01; chart-extremes.ts): of the candles drawn (the longer ones zoomed out), or of the closes where the price is a line (the type, or
   * candles too narrow for bodies). Placed where the candle is drawn, beside the footprint's rows too; none in a replay after its moment; a
   * price above or below the plot has no tag. Neutral colours: a price, not a side.
   */
  #paintExtremes(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const v = this.view, p = this.#palette, tf = TIMEFRAMES[state.timeframe] ?? 3_600_000, type = this.#drawnType(state);
    if (!(pw > 0) || !(v.t1 > v.t0)) return;
    const bar = Math.max(1, pw * tf / (v.t1 - v.t0)), zoomed = type !== 'line' && this.#zoomedShown(state), len = zoomed ? this.drawnTf(state) : tf;
    const closes = !zoomed && (type === 'line' || bar < stickMinPx(screenRatio())), rows = zoomed ? this.zoomedRows(state, len) : this.candlesDrawn(state);
    const found = viewExtremes(rows, len, v.t0, v.t1, closes, replaying() ? pageNow() : Infinity);
    if (!found) return;
    // Where #paintCandles puts a candle: the middle of its slot, slid left beside the footprint's rows (`narrowing`); the zoomed ones in the middle.
    const place = this.#candlePlace(len, zoomed ? 0 : this.#lodFrame.narrowing, type === 'bars'), xOf = closes ? place.x : place.middle;
    const gap = closes ? 4 : Math.max(2, place.shape.body / this.#dpr / 2) + 3;
    const tags = found.high.price === found.low.price ? [found.high] : [found.high, found.low];
    // RTB: in Footprint mode the tags must never cover footprint figures, marks, venue badges or value brackets; outside it nothing changes.
    const modeFootprint = this.#modeAvoid.length > 0, avoid: ModeBox[] = [...this.#modeAvoid];
    ctx.save();
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineWidth = 1;
    for (const e of tags) {
      const text = fmtPrice(e.price), w = Math.ceil(ctx.measureText(text).width) + 8;
      if (modeFootprint) {
        const placed = modeExtremeTag({ x: xOf(e.t), y: v.yOf(e.price, ph), w, h: EXTREME_TAG_H, pw: this.#plotEnd(pw), ph, gap, high: e === found.high, avoid });
        if (!placed) continue;
        ctx.strokeStyle = p.muted; ctx.beginPath(); ctx.moveTo(placed.leader.x0, placed.leader.y0); ctx.lineTo(placed.leader.x1, placed.leader.y1); ctx.stroke();
        ctx.globalAlpha = 0.92; ctx.fillStyle = p.bg; ctx.fillRect(placed.left, placed.top, placed.w, placed.h); ctx.globalAlpha = 1;
        ctx.strokeStyle = p.line; ctx.strokeRect(placed.left + 0.5, placed.top + 0.5, placed.w - 1, placed.h - 1);
        ctx.fillStyle = p.text; ctx.fillText(text, placed.left + 4, placed.top + placed.h / 2 + 0.5);
        avoid.push({ x: placed.left, y: placed.top, w: placed.w, h: placed.h });
        continue;
      }
      const at = extremeTagPlace(xOf(e.t), v.yOf(e.price, ph), w, this.#plotEnd(pw), ph, gap);
      if (!at) continue;
      const ly = Math.round(at.y) + 0.5;
      ctx.strokeStyle = p.muted; ctx.beginPath(); ctx.moveTo(at.from, ly); ctx.lineTo(at.to, ly); ctx.stroke();
      ctx.globalAlpha = 0.92; ctx.fillStyle = p.bg; ctx.fillRect(at.left, at.top, w, EXTREME_TAG_H); ctx.globalAlpha = 1;
      ctx.strokeStyle = p.line; ctx.strokeRect(at.left + 0.5, at.top + 0.5, w - 1, EXTREME_TAG_H - 1);
      ctx.fillStyle = p.text; ctx.fillText(text, at.left + 4, at.top + EXTREME_TAG_H / 2 + 0.5);
    }
    ctx.restore();
  }

  /**
   * The line through the closes: each candle's close at the middle of its body (narrowed beside the footprint's rows as the candles are),
   * broken where a candle is missing, in the text's colour over a halo; a candle of unusual volume is ringed where its close is.
   */
  #paintCloseLine(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number, tf: number, layout: { candleCenter: number }, narrowing: number, hot: (i: number) => boolean, thin = false): void {
    const v = this.view, p = this.#palette;
    let points: LinePoint[] = [];
    // Through the exchange's closes before the chart's own and in their holes (`candlesDrawn`); only the chart's own are ringed.
    const all = this.candlesDrawn(state), own = all === state.candles ? null : new Map(state.candles.map((c, i) => [c[0], i]));
    let last = -Infinity;
    for (let k = 0; k < all.length; k++) {
      const c = all[k]!;
      if (c[0] + tf < v.t0 - tf || c[0] > v.t1 + tf) continue;
      const xClassic = v.xOf(c[0] + tf / 2, pw), x = xClassic + (v.xOf(c[0], pw) + layout.candleCenter - xClassic) * narrowing;
      points.push({ x, y: v.yOf(c[4], ph), i: own ? own.get(c[0]) ?? -1 : k, t: c[0], brk: !points.length || c[0] - last > tf * 1.5 });
      last = c[0];
    }
    // Candles narrower than `stickMinPx`: a point every LINE_POINT_PX, and no rings (the volume strip's Highlights still mark the candles).
    if (thin) points = thinLine(points, LINE_POINT_PX);
    const path = (): void => {
      ctx.beginPath();
      for (const q of points) if (q.brk) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
    };
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.75)'; ctx.lineWidth = 4; path(); ctx.stroke();
    ctx.strokeStyle = p.text; ctx.lineWidth = 1.8; path(); ctx.stroke();
    if (!thin) for (const q of points) if (q.i >= 0 && hot(q.i)) { const color = this.candleColor(q.t) || p.text; ctx.shadowColor = color; ctx.shadowBlur = 10; ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(q.x, q.y, 5, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0; }
    ctx.restore();
  }

  /**
   * Left edge of a column (in the plot's coordinates): right of the map after the profile when that is shown, the first nearest the map; left
   * of it at negative x, the first against the map's left edge and the others outward.
   */
  #columnX(side: Side, i: number): number {
    const state = this.store.state;
    return side === 'right' ? this.plotW + liqColumnW(state) + profileColumnW(state) + i * TRADED_W : -(i + 1) * TRADED_W;
  }
  /** The volume profile column under `x`: its side, its place there and its measure; null off the columns. */
  #columnAt(x: number): { side: Side; i: number; metric: ProfileMetric } | null {
    const state = this.store.state; if (!tradedShown(state)) return null;
    const sides = sideColumns(state), hit = columnHit(x, this.#columnX('right', 0), sides.right.length, sides.left.length, TRADED_W);
    return hit ? { ...hit, metric: sides[hit.side][hit.i]!.metric } : null;
  }

  /** The rows the traded column draws: the profile's step, so the two columns share their rows. */
  #tradedStep(): number { const v = this.view; return niceStep(v.p1 - v.p0, this.plotH / 3); }

  /** A day, week, month or session as its lines' labels name it ("Oct 17", "Week Oct 12", "Oct 2026", "Asia Oct 17"). */
  #windowName(state: AppState, w: ProfileWindow): string {
    const zone = windowZone(w, state.traded, state.timeZone);
    return windowLabel(w, at => periodDate(at, 'day', zone), t('Week'), at => periodDate(at, 'month', zone));
  }
  /**
   * The window the columns add up: always what is on the map, its whole minutes up to the one that is open (in a replay, up to the moment
   * shown), so the fixed column at the side is in step with the chart; days, weeks, months and sessions are drawn on the chart itself.
   */
  #tradedWindow(): { from: number; to: number } {
    const v = this.view, MIN = 60_000, replay = replayView();
    const q = replay ? MIN * Math.max(1, Math.round(replay.speed / 60)) : MIN;
    const open = replay ? Math.floor(pageNow() / q) * q : (Math.floor(pageNow() / MIN) + 1) * MIN;
    return { from: Math.floor(v.t0 / MIN) * MIN, to: Math.min(Math.ceil(v.t1 / MIN) * MIN, open) };
  }
  /**
   * The window the columns by price add up: the anchored one while the columns are anchored (`anchoredWindow`), else what is on the chart.
   * The bands along the top are by time and stay with the chart (`#tradedWindow`).
   */
  #columnWindow(): { from: number; to: number } {
    const a = this.anchoredWindow();
    return a ? { from: a.from, to: a.to } : this.#tradedWindow();
  }
  /**
   * The anchored window (`traded/anchor.ts`) while the columns add up from an anchor: from the coin's anchor, while the candle estimate can
   * still reach it, to the last whole five minutes when it was last due; taken again when it is due, at Update now, or when the anchor, the
   * coin or the interval changes, and drawn again at the time it is due. In a replay, up to the five minutes the moment shown is in, worked
   * out again as the replay moves (a step back is never shown a window that ends after it). Null when the columns add up what is on the chart,
   * or the coin has no anchor they can reach.
   */
  anchoredWindow(): AnchorSnapshot | null {
    const s = this.store.state.traded;
    if (s.columns !== 'anchor') return null;
    const coin = currentCoin().coin, mine = profileAnchorOf(s, coin);
    if (!mine) return null;
    // A live anchor whose candle is still being found, whose period has none yet, or an anchor further back than the columns reach: the
    // window holds nothing and the columns say why (Sol and the advisor, 2026-11-11: never the chart's totals under an anchor).
    const start = this.profileAnchorStart(mine);
    if (start.state !== 'ready') {
      const to = Math.floor(Date.now() / ANCHOR_BAR_MS) * ANCHOR_BAR_MS;
      if (start.state === 'coming' && !this.#anchorTimer) this.#anchorTimer = window.setTimeout(() => { this.#anchorTimer = 0; this.invalidate(); }, 2_000);
      return { key: `${coin}|${start.state}`, from: to, to, at: Date.now(), state: start.state };
    }
    const anchor = start.at, bar = this.#anchorBar(anchor);
    // In a replay whose moment is not five minutes past the anchor yet (or is before it), the window holds nothing yet, as a live one in its
    // first five minutes: the columns stay empty (nothing is asked of an empty window), never the chart's totals under the anchor (Sol, code
    // review 2026-11-10, round 3).
    if (replaying()) { const at = pageNow(), to = Math.floor(at / bar) * bar; return { key: 'replay', from: anchor, to, at, rev: this.#replayRev }; }
    const held = this.#anchorSnap, now = Date.now(), snap = anchorSnapshot(held, `${coin}|${anchor}|${s.every}`, anchor, s.every, now, this.#anchorForce, bar);
    this.#anchorForce = false;
    if (snap !== held) {
      this.#anchorSnap = snap;
      window.clearTimeout(this.#anchorTimer);
      this.#anchorTimer = window.setTimeout(() => { this.#anchorTimer = 0; this.invalidate(); }, Math.max(1_000, snapshotDue(snap, s.every) - now + 50));
      queueMicrotask(() => this.onAnchoredWindow());
    }
    return snap;
  }
  /**
   * Where the profile's anchor starts now: a fixed one at its moment, a live one where its rule lands (`ruleStart`), on the five minutes the
   * columns' window is on; 'far' when further back than the columns reach (`PROFILE_ANCHOR_REACH_MS`), 'none' when not begun.
   */
  profileAnchorStart(a: Anchor): ProfileAnchorStart {
    let at: number, approx = false;
    if (a.rule) { const r = this.ruleStart(a.rule); if (r.state !== 'ready') return r; at = r.at; approx = !!r.approx; } else at = a.at!;
    at = Math.floor(at / ANCHOR_BAR_MS) * ANCHOR_BAR_MS;
    // Older than the five-minute candles reach: on the bar of the coarser ones the window is worked out from (said as its start).
    const bar = this.#anchorBar(at); at = Math.floor(at / bar) * bar;
    const now = Date.now();
    if (at > now) return { state: 'none' };
    return at < now - PROFILE_ANCHOR_REACH_MS ? { state: 'far', at } : { state: 'ready', at, ...(approx ? { approx } : {}) };
  }
  /**
   * The bars an anchored window from `at` is worked out on: five minutes while they reach it (`PROFILE_FINE_REACH_MS`, 21 weeks), else the
   * zone's own bar (an hour, or half an hour in a zone off the hour), so every period's start falls on one; reaching two years.
   */
  #anchorBar(at: number): number {
    return at < Date.now() - PROFILE_FINE_REACH_MS ? this.#keyLevelContext(this.store.state).barMs : ANCHOR_BAR_MS;
  }
  /** The candle size the traded-volume column's estimate is read from: the anchored window's bars (`#anchorBar`), else the profile's own. */
  #columnBar(state: AppState): number {
    const a = this.anchoredWindow();
    return a && !a.state ? Math.max(this.#anchorBar(a.from), this.#profileCandles(state, 'day').barMs) : this.#profileCandles(state, 'day').barMs;
  }
  /** Take the anchored window again now (the panel's Update now). */
  updateAnchored(): void { this.#anchorForce = true; this.#replayRev++; this.invalidate(); }
  /** The map's grid step at the current price. */
  #gridStep(): number { const m = this.store.state.mark.price; return gridStepFor(m > 0 ? m : Math.max(1e-9, (this.view.p0 + this.view.p1) / 2)); }
  /** The rows the point of control and the value area are read from: the grid step times the setting, never the column's rows, which follow the zoom. */
  #levelStep(): number { return this.#gridStep() * this.store.state.traded.rows; }
  /**
   * Where a column's numbers begin when that is after the chart's left edge (null when they cover all of it): the later of the start its
   * source was asked from (eight days back at most, `askedSpan`) and the first minute every venue in it was recorded. Zoomed out to months,
   * the column is the last eight days, and says so (Karl, 2026-10-20: one profile across the whole chart, from nobody knew where).
   */
  #columnCovers(metric: ProfileMetric): number | null { return this.#loadedColumn(metric) ? null : this.#recordedSince(this.#heldAnswer(metric)); }
  /** Where an answer's numbers begin when that is after the chart's left edge (null when they cover all of it, or there is no answer). */
  #recordedSince(answer: ProfileAnswer | null): number | null {
    if (!answer) return null;
    let since = answer.from;
    for (const inst of answer.instruments) if (inst.earliest !== null && inst.earliest > since) since = inst.earliest;
    return since > this.#columnWindow().from + 60_000 ? since : null;
  }
  /**
   * The traded-volume column's estimate from the exchange candles, in the same shape as the recording's answer, when the recording holds
   * under `DRAWN_SHARE` of the window on the map and the candles hold the window (`#windowFromCandles`, for the markets the column counts:
   * `#columnMarkets`); else null and the column is the recording's. One source for the whole column, never the two added (the recording
   * counts every venue, a candle one or two markets). Karl, 2026-10-24: zoomed out to months the column showed only the last days, with
   * nothing for the rest that the page had loaded. Not in a replay (its window is the replay's), and only traded volume: no exchange
   * publishes where absorption, liquidations or open interest happened. `split` false: the candles do not say who bought, so the column has
   * one volume and no sides. `markets` names what it was worked out from, for its box.
   */
  #loadedColumn(metric: ProfileMetric): { answer: ProfileAnswer; split: boolean; markets: string } | null {
    if (metric !== 'volume') return null;
    const state = this.store.state, win = this.#columnWindow();
    if (!this.#loadedWanted(state, win)) return null;
    const step = requestStep(this.#tradedStep(), this.#levelStep(), this.#gridStep() / 40), now = Date.now(), c = this.#loadedCol;
    const mine = this.#columnMarkets(state), sources = `${mine.main?.id ?? ''}|${mine.spot?.id ?? ''}`;
    // A drag, a zoom or a change of the price scale moves the window or the rows every frame: what was worked out stands for a while, longer
    // the longer it took, and the pane is drawn again when it is due. Not once the markets it counts have changed (Spot, a chip): it is of others.
    // Not across an anchored window taken again or moved, nor from an anchored window to the chart's or back (the window changes then, not
    // as a drag does): the estimate held would be another stretch's under this one's header (Sol, code review 2026-11-10, rounds 2 and 3).
    const moved = c !== null && (c.from !== win.from || c.to !== win.to), anchored = this.anchoredWindow() !== null;
    if (c && c.sources === sources && (c.step !== step || moved) && !(moved && (anchored || c.anchored))) {
      const hold = Math.max(LOADED_COLUMN_MS, 4 * c.cost);
      if (now - c.at < hold) {
        if (!this.#loadedTimer) this.#loadedTimer = window.setTimeout(() => { this.#loadedTimer = 0; this.invalidate(); }, hold - (now - c.at) + 5);
        return c;
      }
    }
    const started = performance.now();
    const r = this.#windowFromCandles(state, { key: 'day|map', name: '', from: win.from, to: win.to }, step, state.traded.share / 100, pageNow(), true);
    if (!r) return null;
    // Built again for an anchored window that has the chart's very bounds too, so the estimate says which it is of (Sol, code review round 4).
    if (!c || c.rows !== r.rows || c.step !== step || c.from !== win.from || c.to !== win.to || c.anchored !== anchored) {
      const { answer, split } = candleAnswer(r.rows, r.buys, step, win.from, win.to);
      this.#loadedCol = { rows: r.rows, step, from: win.from, to: win.to, at: now, cost: performance.now() - started, answer, split, markets: r.markets, sources, anchored };
    }
    return this.#loadedCol;
  }
  /**
   * Whether the column's estimate from the candles is wanted for this window, whether or not the candles are in yet: the recording holds under
   * `DRAWN_SHARE` of it (`#volumeSince`), some venue is counted at all, the window is not older than the candles reach (`PROFILE_CANDLES_BACK_MS`:
   * none are asked for beyond it), and a market of the column's own is there to read (`#columnMarkets`).
   */
  #loadedWanted(state: AppState, win: { from: number; to: number } = this.#columnWindow()): boolean {
    if (replaying() || !state.show.traded || !(win.to > win.from) || win.from < Date.now() - (this.anchoredWindow() ? PROFILE_ANCHOR_REACH_MS : PROFILE_CANDLES_BACK_MS)) return false;
    const mine = this.#columnMarkets(state);
    if (!mine.main && !mine.spot) return false;
    const ids = flowIds(state, this.hub.flow.ids);
    if (!ids.length) return false;
    return loadedColumnWanted(this.#volumeSince(win, ids), win.from, win.to);
  }
  /**
   * Whether a press on the volume column must not start a Range selection: the estimate is drawn, or it is wanted and the candles it is read
   * from are still on their way. Never where they cannot come (a history shorter than the window, an exchange that does not answer): the
   * column then shows the recording, and a press on it selects.
   */
  #loadedBlocksRange(state: AppState): boolean {
    if (this.#loadedColumn('volume')) return true;
    const win = this.#columnWindow();
    if (!this.#loadedWanted(state, win)) return false;
    const mine = this.#columnMarkets(state), spotOnly = !mine.main, primary = spotOnly ? mine.spot : mine.main;
    if (!primary) return false;
    const h = this.hub.profileHistory(this.#columnBar(state), spotOnly ? 'spot' : 'main');
    return h.id !== primary.id || h.reach(win.from) === 'coming';
  }
  /**
   * Where the recording behind the traded-volume column begins inside the window (`recordingStart`: from what does not depend on the window
   * an answer was asked for, so a zoom out not yet answered does not flash the estimate on; before an answer is held, from where the hub knows
   * the recording began).
   */
  #volumeSince(win: { from: number; to: number }, ids: readonly string[]): number | null {
    const held = this.hub.profile('volume')?.answer;
    return recordingStart(win, askedSpan(win.from, win.to).from, held ? held.instruments : null, this.hub.recordedSince, ids);
  }
  /** Whether a market is a spot or a perpetual one: the market list says, else its venue's name does (Binance spot's candles are `binancespot`). */
  #marketKind(state: AppState, id: string): Kind { return kindOf(state.markets, id) ?? (/spot$|^coinbase$/.test(venueOfInstrument(id)) ? 'spot' : 'perp'); }
  /**
   * The candle markets the column's estimate is worked out from: the coin's usual one (`main`) and the spot market that joins it (`spot`),
   * each only where its venue's chip is on and it is inside the Spot / Perp / Both filter, as the recording's flow column counts. A market
   * the filter or a chip leaves out is no part of the estimate, and where none is left there is no estimate (never another market's).
   */
  #columnMarkets(state: AppState): { main: HistoryTarget | null; spot: HistoryTarget | null } {
    const { target, spot } = this.#profileCandles(state, 'day');
    const counts = (m: HistoryTarget | null): HistoryTarget | null => m && !state.disabledVenues.includes(venueOfInstrument(m.id)) && (state.scope === 'all' || this.#marketKind(state, m.id) === state.scope) ? m : null;
    return { main: counts(target), spot: counts(spot) };
  }
  /** What the market is called in a box that names where an estimate comes from ("Binance Perp"). */
  #marketLabel(state: AppState, m: HistoryTarget): string {
    // A spot venue's own name says so already ("Binance spot"); a perpetual's does not.
    const name = venueLabel(m.id);
    return this.#marketKind(state, m.id) === 'spot' ? (/spot/i.test(name) ? name : `${name} ${t('Spot')}`) : `${name} ${t('Perp')}`;
  }
  /** Whether anything on the chart is drawn from the traded-volume column's numbers: a volume column at a side, or the chart window's lines read from volume. */
  #loadedServes(state: AppState): boolean {
    const sides = sideColumns(state), s = state.traded;
    return [...sides.right, ...sides.left].some(c => c.metric === 'volume') || (s.windowLines && (s.poc || s.va) && lineMetric(s.placements) === 'volume');
  }
  /** Ask for the candles the column's estimate is read from, only while the recording holds too little of the window to be the column. */
  #ensureLoadedColumn(state: AppState): void {
    const win = this.#columnWindow();
    if (!this.#loadedWanted(state, win)) return;
    const mine = this.#columnMarkets(state), barMs = this.#columnBar(state), at = Math.floor(win.from / barMs) * barMs;
    if (mine.main) this.hub.profileHistory(barMs, 'main').ensure(mine.main, at, barMs, () => this.invalidate());
    if (mine.spot) this.hub.profileHistory(barMs, 'spot').ensure(mine.spot, at, barMs, () => this.invalidate());
  }
  /** The point of control and the value area of what is on the chart, read from the column's answer over every price (kept until either changes). */
  #viewLevels(metric: ProfileMetric): ValueLevels | null {
    const answer = this.#columnAnswer(metric); if (!answer) return null;
    const step = this.#levelStep(), share = this.store.state.traded.share / 100, m = this.#levelsMemo.get(metric);
    if (m && m.answer === answer && m.step === step && m.share === share) return m.levels;
    const levels = answerLevels(answer, step, share);
    this.#levelsMemo.set(metric, { answer, step, share, levels });
    return levels;
  }
  /**
   * What a column draws: its measure's answer by price once one is held, the last one while a new one loads; the same answer on either side
   * of the map (`Hub.profile`).
   */
  #columnAnswer(metric: ProfileMetric): ProfileAnswer | null { return this.#loadedColumn(metric)?.answer ?? this.#heldAnswer(metric); }
  /**
   * The hub's answer to the question the columns ask now: anchored, only one asked for an anchored window (tagged 'anchor'), never what is
   * still held from the chart's window before (it would be drawn under the anchored header), nor one for a window not begun yet; following the
   * chart, never an anchored one.
   */
  #heldAnswer(metric: ProfileMetric): ProfileAnswer | null {
    const held = this.hub.profile(metric);
    return held && answerFits(held.tag, this.anchoredWindow()) ? held.answer : null;
  }

  /**
   * Ask for what a column adds up over the window on the map (whole minutes, up to the one that is open), on the instruments the flow
   * column counts, on rows that both the column's rows and the level rows divide (see `requestStep`): traded volume, or another measure.
   */
  #ensureTraded(state: AppState, metric: ProfileMetric): void {
    const v = this.view;
    if (!(v.t1 > v.t0) || !(v.p1 > v.p0)) return;
    const { from, to } = this.#columnWindow(), anchor = this.anchoredWindow(), anchored = anchor !== null;
    // What is on the chart keeps changing only while it follows the live edge; an anchored window only when it is taken again (its own key,
    // whether or not the chart follows the live edge). Open interest and liquidations count the perpetuals whatever the Spot / Perp filter says
    // (the measure's `perpetualsOnly`, `oiFlowIds`), as the OI pane and the Flow history do.
    const live = !anchored && state.followLive && !replaying(), ids = (measureDef(metric).perpetualsOnly ? oiFlowIds : flowIds)(state, this.hub.flow.ids), end = to;
    const step = requestStep(this.#tradedStep(), this.#levelStep(), this.#gridStep() / 40), asked = { tag: anchor ? anchorTag(anchor) : '', settled: false };
    this.hub.ensureProfile(metric, ids, from, end, step, live, asked, measureDef(metric).judgedByMarks ? this.#absorptionContext(state).thresholds : undefined);
    if (metric === 'volume' && this.#loadedServes(state)) this.#ensureLoadedColumn(state);
  }

  /**
   * Whose candles the key levels are read from, the zone their days start in and the candle size that starts a bar on every one of its
   * period boundaries (again when the market, the coin, a zone or the day changes: a zone can move by half an hour for daylight saving).
   */
  #keyLevelContext(state: AppState): { target: HistoryTarget | null; zone: string; barMs: number } {
    const coin = currentCoin(), now = pageNow(), key = `${state.marketId}|${coin.coin}|${state.traded.zone}|${state.timeZone}|${Math.floor(now / 86_400_000)}`;
    if (this.#keyContext?.key !== key) {
      const zone = resolveZone(state.traded.zone, state.timeZone);
      this.#keyContext = { key, target: historyTarget(state.marketId, coin), zone, barMs: barMsFor(zone, now - MAX_BACK_MS, now) };
    }
    return this.#keyContext;
  }
/**
   * What the VWAP lines need: the sessions touching the chart (and their bar size), each anchor of the coin (and its bar size, by its age),
   * each rolling window (and its bar size, by the window alone), and for each bar size how far back its candles must reach: a rolling window
   * from a whole window before the view, no further back than its history keeps. Worked out again when the settings, the zone, the coin, the
   * view's hour or the clock's minute change.
   */
  #vwapPlan(state: AppState): VwapPlan {
    const s = state.vwap, v = this.view, now = pageNow(), MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000, { zone, barMs } = this.#keyLevelContext(state), coin = currentCoin().coin;
    // Where each anchor stands now (a live one moves with its rule), before the key: an anchor that moves is another plan. The colours are
    // not part of it: a colour chosen repaints the lines, it does not work them out again (Sol, 2026-11-11).
    const anchors = this.#planAnchors(state, coin, zone, barMs, now), { colors: _colors, anchors: _anchors, ...rest } = s;
    const key = `${JSON.stringify(rest)}|${anchors.map(a => `${a.id}:${a.at}:${a.slot}:${a.name ?? ''}`).join(',')}|${zone}|${barMs}|${coin}|${Math.floor(v.t0 / HOUR)}|${Math.ceil(v.t1 / HOUR)}|${Math.floor(now / MIN)}`;
    if (this.#vwapPlanned?.key === key) return this.#vwapPlanned.plan;
    // The whale VWAP follows the same sessions, so they are worked out for either.
    const sessions = s.session || s.whale ? sessionsOf(s.period, zone, Math.max(v.t0, now - MAX_BACK_MS), v.t1, now, s.startMinute) : [];
    const sessionBar = vwapBarMs(sessions.length ? now - sessions[0]!.from : 0, barMs);
    const reach = new Map<number, number>();
    const need = (bar: number, from: number): void => { reach.set(bar, Math.min(reach.get(bar) ?? Infinity, Math.floor(from / bar) * bar)); };
    if (sessions.length && s.session) need(sessionBar, sessions[0]!.from);
    // The body from the first whole bar after the anchor; the stretch before it is the head's, read on its own.
    for (const a of anchors) need(a.bar, Math.ceil(a.at / a.bar) * a.bar);
    // A whole window before the view, no further back than the history keeps (`rollingFrom`); windows of one bar size share one history.
    const rolling = s.rolling.map(days => ({ days, ms: days * DAY, bar: rollingBarMs(days) })), rollingReach = new Map<number, number>(), real = Date.now();
    for (const r of rolling) rollingReach.set(r.bar, Math.min(rollingReach.get(r.bar) ?? Infinity, rollingFrom(r.days, v.t0, v.t1, now, real)));
    const plan: VwapPlan = { sessions, sessionBar, anchors, reach, rolling, rollingReach };
    this.#vwapPlanned = { key, plan };
    return plan;
  }
  /**
   * The coin's anchors drawn (not hidden), each where it stands now: a fixed one at its moment, a live one where its rule resolves
   * (`#resolveRule`). One whose candles are still on their way, or that nothing resolves (no candle in its stretch), is left out until it does.
   */
  #planAnchors(state: AppState, coin: string, zone: string, zoneBar: number, now: number): PlannedAnchor[] {
    const out: PlannedAnchor[] = [];
    // A live anchor is named by its rule's code (AVWAP PWH), a fixed one by its date (AVWAP Nov 9 06:00): a name that says where it starts and
    // stays when another is removed (Sol, review 2026-11-11: "AVWAP 1" said nothing and changed number).
    let fixed = 0;
    for (const a of anchorsOf(state.vwap, coin, now)) {
      const n = a.rule ? 0 : ++fixed;
      if (a.hidden) continue;
      const r = a.rule ? this.#resolveRule(a.rule, state, zone, zoneBar, now) : null;
      const at = a.rule ? (r?.state === 'ready' ? r.at : undefined) : a.at;
      if (at === undefined || at > now) continue;
      out.push({ id: a.id, n, at, ...anchorBars(at, now), slot: a.slot, name: `${t('AVWAP')} ${a.rule ? ruleCode(a.rule) : anchorDate(at)}`, ...(a.rule ? {} : { tag: `${t('AVWAP')} ${anchorDay(at)}` }) });
    }
    return out;
  }
  /** Where each anchored VWAP's line was last drawn from, by the anchor's id and where it starts (`anchorDrawnFrom`). */
  readonly #anchorDrawn = new Map<string, number | null>();
  /** Where an anchored VWAP's line is drawn from (its first point), null when it has none: later than its anchor where no finer candles reach it. */
  anchorDrawnFrom(id: string, at: number): number | null { return this.#anchorDrawn.get(`${id}|${at}`) ?? null; }
  /** The bar a profile anchor at `at` is worked out on (`#anchorBar`), for its panel's date field. */
  profileAnchorBar(at: number): number { return this.#anchorBar(at); }
  /**
   * Where a profile anchor placed at `t` goes (a click, the arrow keys, the preview of either): the start of the candle drawn there, on the bar
   * its columns are worked out on (five minutes, hours past 21 weeks; `#anchorBar`), so the moment previewed is the moment added up from (Sol,
   * review 2026-11-11: 13:35 shown and kept, 13:00 used).
   */
  profileAnchorAt(t: number, state: AppState = this.store.state): number { const at = anchorAt(t, this.drawnTf(state)), bar = this.#anchorBar(at); return Math.floor(at / bar) * bar; }
  /** Where a live anchor's rule lands now, for the panels (the VWAP's rows, the profile's): the reading the lines use. */
  ruleStart(rule: AnchorRule): Resolved {
    const state = this.store.state, { zone, barMs } = this.#keyLevelContext(state);
    return this.#resolveRule(rule, state, zone, barMs, pageNow());
  }
  /** Where each live anchor resolved, by rule, zone and market, and what it was read from (a minute, the candles, the spans landed). */
  readonly #ruleMemo = new Map<string, { key: string; out: Resolved }>();
  /** Counts the short spans of candles that landed (`Hub.spanBars`): a line or a rule waiting for one is worked out again. */
  #spanVersion = 0;
  #spanLanded = (): void => { this.#spanVersion++; this.invalidate(); };
  /**
   * Where a live anchor's rule resolves now (`anchors/anchors.ts resolveRule`), on the chart market's own candles (the key levels' market:
   * the one standing in for it where its history cannot be read): its period's bars of `searchBarMs`, asked for back to the start of the
   * stretch it searches, then the minutes inside the bar that won. In a replay, at its moment, with the bar under way left out.
   */
  #resolveRule(rule: AnchorRule, state: AppState, zone: string, zoneBar: number, now: number): Resolved {
    const target = this.#keyLevelContext(state).target;
    if (!target) return { state: 'none' };
    // The memo first: this runs dozens of times a frame (the anchored window is asked for by every column), and the period's bounds take the
    // zone's clock arithmetic (code review 2026-11-11, about 0.1 ms each). Worked out again each minute or when what it reads changes.
    const barMs = searchBarMs(rule.period, this.#ruleZoneBar(rule, zone, zoneBar, now)), replay = replaying();
    const h = rule.point === 'start' ? null : this.hub.vwapHistory(target.id, barMs);
    const memoKey = `${ruleKey(rule)}|${zone}|${target.id}|${barMs}`;
    // The real clock's minute too: a history that failed is asked again within a minute even while a replay is paused (its `now` stands
    // still; Sol, review round 3), and a read that settled (`settled`, a failure included) is worked out again at once.
    const key = `${Math.floor(now / 60_000)}|${Math.floor(Date.now() / 60_000)}|${h ? `${h.id}:${h.version}:${h.settled}:${h.knownFrom}:${h.exhausted}:${h.limited}:${h.state}` : ''}|${replay}|${this.#spanVersion}`;
    const held = this.#ruleMemo.get(memoKey);
    if (held?.key === key) return held.out;
    const span = ruleSpan(rule, zone, now);
    if (h) h.ensure(target, span.from, barMs, () => this.invalidate());
    // A market listed after the stretch began (its history begins later) is read from its first candle: nothing traded before it.
    // A history that could not be read, or whose exchange serves no further back, says so (Sol, review 2026-11-11: "finding it" forever).
    const mine = !!h && h.id === target.id && h.barMs === barMs;
    // Failed: nothing could be read, or the read further back failed and waits its minute (it still holds newer bars; Sol, review round 2).
    const failed = mine && (h.state === 'unavailable' || (h.knownFrom > span.from && !h.exhausted && !h.limited && h.reach(span.from) === 'never'));
    const coarse = mine && h.bars.length ? { bars: h.bars, barMs, knownFrom: h.exhausted ? Math.min(h.knownFrom, span.from) : h.knownFrom, failed, limited: h.limited }
      : mine && (failed || h.exhausted) ? { bars: [], barMs, knownFrom: failed ? Infinity : span.from, failed } : null;
    const out = resolveRule(rule, zone, now, replay, coarse, (from, to) => this.hub.spanRead(target, 60_000, from, to, this.#spanLanded));
    this.#ruleMemo.set(memoKey, { key, out });
    if (this.#ruleMemo.size > 64) this.#ruleMemo.delete(this.#ruleMemo.keys().next().value!);
    return out;
  }
  /**
   * The bars a rule may be searched on without one crossing its period's bounds: the key levels' (their zone's offset over the last 62 days),
   * or finer where the offset over the rule's whole stretch needs it (a previous quarter or year begun under another offset: Lord Howe moves by
   * half an hour for daylight saving; Sol, review 2026-11-11). Worked out once a day for each period and zone.
   */
  readonly #ruleZoneBars = new Map<string, number>();
  #ruleZoneBar(rule: AnchorRule, zone: string, zoneBar: number, now: number): number {
    if (rule.point === 'start' || (rule.period !== 'quarter' && rule.period !== 'year')) return zoneBar;
    // Over a window that holds every such stretch searched from any moment of this day (a previous year begins under two years back, a
    // previous quarter under seven months), so a replay that crosses a period's start within the day is not given the wrong bars (Sol, round 5).
    const DAY = 86_400_000, day = Math.floor(now / DAY) * DAY, back = rule.period === 'year' ? 2 * 366 * DAY : 214 * DAY;
    const key = `${rule.period}|${zone}|${zoneBar}|${day}`;
    let bar = this.#ruleZoneBars.get(key);
    if (bar === undefined) {
      bar = Math.min(zoneBar, barMsFor(zone, day - back, day + DAY));
      this.#ruleZoneBars.set(key, bar);
      if (this.#ruleZoneBars.size > 64) this.#ruleZoneBars.delete(this.#ruleZoneBars.keys().next().value!);
    }
    return bar;
  }

  /**
   * Whether the rolling VWAP over `days` can be drawn: its histories hold a whole window up to now ('yes'), may still ('coming'), will not
   * because the history of a market is shorter than the window ('short'; with several markets every one must reach), or one could not be
   * read and is tried again in a minute ('failed'). For the VWAP panel; no market with a history the page can read is said there already.
   */
  rollingReach(days: number): RollingState {
    const targets = this.#vwapMarkets(this.store.state); if (!targets.length) return 'coming';
    const bar = rollingBarMs(days), hs = targets.map(t => this.hub.vwapHistory(t.id, bar, true)), need = Date.now() - days * 86_400_000;
    if (hs.some((h, i) => h.id !== targets[i]!.id || h.barMs !== bar)) return 'coming';
    const reach = hs.map(h => h.reach(need));
    if (reach.every(r => r === 'yes')) return 'yes';
    if (reach.some((r, i) => r === 'never' && !((hs[i]!.exhausted || hs[i]!.limited) && hs[i]!.bars.length))) return 'failed';
    return reach.some(r => r === 'coming') ? 'coming' : 'short';
  }
  /** The markets the VWAP lines read and how each stands (`VwapMarketState`), for the VWAP panel. */
  vwapMarketStates(): VwapMarketState[] {
    const state = this.store.state, plan = this.#vwapPlan(state);
    const sizes = [...[...plan.reach].map(([bar, from]) => ({ bar, from, rolling: false })), ...[...plan.rollingReach].map(([bar, from]) => ({ bar, from, rolling: true }))];
    return this.#vwapMarkets(state).map(target => {
      const hs = sizes.map(z => ({ z, h: this.hub.vwapHistory(target.id, z.bar, z.rolling) })).filter(x => x.h.id === target.id);
      const readTo = hs.length ? Math.min(...hs.map(x => x.h.heldTo)) : -Infinity, ended = hs.filter(x => x.h.bars.length && x.h.knownFrom > x.z.from && (x.h.exhausted || x.h.limited));
      const at = (s: VwapMarketState['state']): VwapMarketState => ({ target, state: s, readTo, from: ended.length ? Math.max(...ended.map(x => x.h.knownFrom)) : -Infinity });
      if (hs.some(x => x.h.state === 'unavailable')) return at('failed');
      if (hs.length < sizes.length || hs.some(x => !x.h.bars.length)) return at('coming');
      // Asked again every minute and tried again a minute after a failure: three minutes without a read is a market whose reads keep failing.
      if (hs.length && Date.now() - readTo > 3 * 60_000) return at('stale');
      return at(ended.length ? 'short' : 'ready');
    });
  }
  /** Redraw when a VWAP history changes, and tell the page when what the panel says of it has changed (`onRollingReach`), not on every refresh. */
  #vwapLoaded(): void {
    this.invalidate();
    const s = this.store.state.vwap;
    const key = s.on ? `${s.rolling.map(days => `${days}:${this.rollingReach(days)}`).join(',')}|${this.vwapMarketStates().map(m => `${m.target.id}:${m.state}`).join(',')}` : '';
    if (key !== this.#rollingReachKey) { this.#rollingReachKey = key; this.onRollingReach(); }
  }
  /** The markets the VWAP lines read (`vwapTargets`): the chart's own (or the one standing in for it), or the chosen ones the coin is listed on. */
  #vwapMarkets(state: AppState): HistoryTarget[] {
    const s = state.vwap, coin = currentCoin(), key = `${s.source}|${s.picks.join(',')}|${state.marketId}|${coin.coin}`;
    if (this.#vwapMarketsHeld?.key !== key) this.#vwapMarketsHeld = { key, targets: vwapTargets(s.source, s.picks, state.marketId, coin) };
    return this.#vwapMarketsHeld.targets;
  }
  /** Ask for the candles the VWAP lines need, one history per market and bar size, and the whale sums from the first session (within the week recorded). */
  #ensureVwap(state: AppState): void {
    const plan = this.#vwapPlan(state);
    for (const target of this.#vwapMarkets(state)) {
      for (const [bar, from] of plan.reach) this.hub.vwapHistory(target.id, bar).ensure(target, from, bar, () => this.#vwapLoaded());
      for (const [bar, from] of plan.rollingReach) this.hub.vwapHistory(target.id, bar, true).ensure(target, from, bar, () => this.#vwapLoaded());
    }
    // The seven days the recorder keeps, from a whole hour: a start moving with the clock would ask again every minute.
    const kept = Math.ceil((Date.now() - 7 * 86_400_000) / 3_600_000) * 3_600_000;
    if (state.vwap.whale && plan.sessions.length) this.hub.ensureWhale(flowIds(state, this.hub.flow.ids), Math.max(plan.sessions[0]!.from, kept), scaledUsd(state.vwap.whaleUsd));
  }
  /** The markets' histories of one bar size, or null until every one is its market's and holds bars, read up to a known time. */
  #vwapHistories(targets: readonly HistoryTarget[], bar: number, rolling: boolean): KeyLevelHistory[] | null {
    const hs = targets.map(t => this.hub.vwapHistory(t.id, bar, rolling));
    return targets.length && hs.every((h, i) => h.id === targets[i]!.id && h.barMs === bar && h.bars.length > 0 && Number.isFinite(h.heldTo)) ? hs : null;
  }
  /** One market's history as the VWAP reads it, made again only when its bars change. */
  #barsOf(h: KeyLevelHistory): VwapBar[] {
    let out = this.#vwapBarsOf.get(h.bars);
    if (!out) { out = vwapBarsOf(h.bars); this.#vwapBarsOf.set(h.bars, out); }
    return out;
  }
  /**
   * The bars a session or anchored VWAP of `bar` adds up, where they are known from (`from`: a line whose start is before it waits), and from
   * when the chart's own candles stand in for the history (`liveFrom`). One market: its history's bars and, after the last of them, the chart's
   * own candles when they are of the same market and no coarser (the bar under way is then the chart's, not the history's partial one, so no
   * volume is counted twice). Several markets: their bars added up, only those every market has closed (`mergeVwapBars`). Null until every
   * history is its market's.
   */
  #vwapBars(state: AppState, bar: number, targets: readonly HistoryTarget[]): VwapBars | null {
    if (targets.length > 1) {
      const hs = this.#vwapHistories(targets, bar, false);
      return hs ? { rows: mergeVwapBars(hs.map(h => h.bars), bar, cutoffOf(hs, bar)), liveFrom: Infinity, from: knownFrom(hs), readTo: Math.min(...hs.map(h => h.heldTo)) } : null;
    }
    const target = targets[0]; if (!target) return null;
    const h = this.hub.vwapHistory(target.id, bar);
    if (h.id !== target.id || h.barMs !== bar || !h.bars.length) return null;
    const held = h.bars, lastStart = held[held.length - 1]![0], tf = TIMEFRAMES[state.timeframe] ?? 3_600_000;
    if (!(target.own && state.seriesInstrument === state.marketId && tf <= bar)) return { rows: this.#barsOf(h), liveFrom: Infinity, from: h.knownFrom, readTo: -Infinity };
    const live = state.candles.filter(c => c[0] >= lastStart);
    if (!live.length) return { rows: this.#barsOf(h), liveFrom: Infinity, from: h.knownFrom, readTo: -Infinity };
    const first = live[0]![0];
    // A held bar reaching into the chart's candles would count that stretch twice.
    return { rows: [...this.#barsOf(h).filter(b => b[0] + bar <= first), ...vwapBarsOf(live)], liveFrom: first, from: h.knownFrom, readTo: -Infinity };
  }
  /**
   * The rolling VWAPs' lines, from their own histories alone (the chart's candles are not added at the end: the window's start moves by its
   * bars, and the line is then the same at every timeframe), worked out again only when a window or one of those histories changes, not with
   * the chart's candle under way. Several markets: only the bars every one has closed, each window whole only from where every history
   * reaches back to.
   */
  #rollingLines(plan: VwapPlan, targets: readonly HistoryTarget[]): { key: string; lines: VwapLine[] } {
    const key = plan.rolling.map(r => `${r.days}:${targets.map(t => { const h = this.hub.vwapHistory(t.id, r.bar, true); return `${h.id}:${h.version}:${h.heldTo}:${h.knownFrom}`; }).join('+')}`).join(',');
    if (this.#rollingDrawn?.key === key) return this.#rollingDrawn;
    const lines: VwapLine[] = [];
    for (const r of plan.rolling) {
      const hs = this.#vwapHistories(targets, r.bar, true); if (!hs) continue;
      const one = hs.length === 1 ? hs[0]! : null, cutoff = one ? one.heldTo : cutoffOf(hs, r.bar);
      const points = one ? rollingSeries(this.#barsOf(one), r.bar, r.ms, cutoff, one.knownFrom) : carried(rollingSeries(mergeVwapBars(hs.map(h => h.bars), r.bar, cutoff), r.bar, r.ms, cutoff, knownFrom(hs)), Math.min(...hs.map(h => h.heldTo)));
      if (points.length) lines.push({ kind: 'rolling', n: r.days, points, live: true, key: `rolling|${r.days}` });
    }
    this.#rollingDrawn = { key, lines };
    return this.#rollingDrawn;
  }
  /** The VWAP lines for the view, worked out again only when the plan, a history or the chart's last candle changes. */
  #vwapLines(state: AppState): VwapLine[] {
    const s = state.vwap; if (!s.on) return [];
    const targets = this.#vwapMarkets(state); if (!targets.length) return [];
    const plan = this.#vwapPlan(state), tail = state.candles[state.candles.length - 1], rolling = this.#rollingLines(plan, targets);
    const versions = [...plan.reach.keys()].map(bar => `${bar}:${targets.map(t => { const h = this.hub.vwapHistory(t.id, bar); return `${h.id}:${h.version}:${h.heldTo}:${h.knownFrom}`; }).join('+')}`).join(',');
    // With the venues on screen: switched, the sums held are another set's until the new ones come.
    const whaleIds = flowIds(state, this.hub.flow.ids), w = this.hub.whale, whaleKey = w ? `${w.key}|${w.at}|${w.tail.size}|${[...w.tail.values()].at(-1)?.[1] ?? 0}|${[...w.tail.values()].at(-1)?.[3] ?? 0}|${whaleIds.join(',')}` : '';
    // Replay: again each minute shown, for the whale lines' minutes closed by then.
    // The chart's own candles only for one market's lines (several markets' are their histories' closed bars alone): a trade would otherwise
    // add up every market's bars again (Sol, code review 2026-11-10).
    const chartKey = targets.length > 1 ? '' : `${state.candles.length}|${tail ? `${tail[0]}|${tail[2]}|${tail[3]}|${tail[5]}` : ''}`;
    const key = `${this.#vwapPlanned?.key}|${versions}|${rolling.key}|${chartKey}|${whaleKey}|${this.#spanVersion}${replaying() ? `|r${Math.floor(pageNow() / 60_000)}` : ''}`;
    if (this.#vwapDrawn?.key === key) return replayCut(this.#vwapDrawn.lines, pageNow());
    const lines: VwapLine[] = [], now = pageNow();
    // Each bar size's bars once, for the session and the anchors that share it (several markets are added up once).
    const bySize = new Map<number, VwapBars | null>();
    const barsFor = (bar: number): VwapBars | null => {
      if (!bySize.has(bar)) bySize.set(bar, this.#vwapBars(state, bar, targets));
      return bySize.get(bar)!;
    };
    const sessionBars = plan.sessions.length ? barsFor(plan.sessionBar) : null;
    if (sessionBars && s.session) for (const w of plan.sessions) {
      // A session whose start the history does not reach yet has no true average: it waits rather than show a wrong one.
      if (sessionBars.from > w.from) continue;
      const points = w.to > now ? carried(vwapSeries(sessionBars.rows, w.from, w.to), sessionBars.readTo) : vwapSeries(sessionBars.rows, w.from, w.to);
      if (points.length) lines.push({ kind: 'session', n: 0, points, live: w.to > now, key: w.key, bar: plan.sessionBar, liveFrom: sessionBars.liveFrom });
    }
    lines.push(...rolling.lines);
    // The whale lines of each session, from where the recording's count of large orders begins when that is later; only the sums of the size asked.
    const whale = this.hub.whale;
    if (s.whale && whale && whale.minUsd === scaledUsd(s.whaleUsd) && whale.ids.size === whaleIds.length && whaleIds.every(id => whale.ids.has(id))) {
      const rows = this.hub.whaleRows();
      for (const w of plan.sessions) {
        // Replay: only the minutes over by the moment shown (a minute's sums are known at its end).
        const upTo = replaying() ? Math.min(w.to, now - 60_000 + 1) : w.to;
        // The recording's start as the minute it falls in: the sums are kept a minute at a time, and that minute's orders were recorded.
        const since = whale.since !== null ? Math.floor(whale.since / 60_000) * 60_000 : w.from;
        const { buys, sells } = whaleSeries(rows, Math.max(w.from, since), upTo, Math.min(w.to, now)), live = w.to > now;
        if (buys.length) lines.push({ kind: 'whaleBuy', n: 0, points: buys, live, key: `whale-buy|${w.key}` });
        if (sells.length) lines.push({ kind: 'whaleSell', n: 0, points: sells, live, key: `whale-sell|${w.key}` });
      }
    }
    for (const a of plan.anchors) {
      // The body's bars from the first whole one after the anchor (a bar begun before it would carry volume from before the moment chosen),
      // and before them the head: the anchor's own stretch to that bar, read at the finest size that starts at it. A head still on its way
      // keeps the line back rather than start it late.
      const body = barsFor(a.bar), boundary = Math.ceil(a.at / a.bar) * a.bar;
      if (!body || body.from > boundary) continue;
      let head: VwapBar[] = [];
      if (a.head && boundary > a.at) {
        const spans = targets.map(target => this.hub.spanBars(target, a.head, a.at, boundary, this.#spanLanded));
        if (spans.some(x => x === null)) continue;
        head = spans.length === 1 ? vwapBarsOf(spans[0]!) : mergeVwapBars(spans as (readonly CandleRow[])[], a.head, boundary);
      }
      const rows = head.length ? [...head, ...body.rows.filter(b => b[0] >= boundary)] : body.rows;
      const points = carried(vwapSeries(rows, a.at, Infinity), body.readTo);
      if (points.length) lines.push({ kind: 'anchor', n: a.n, id: a.id, slot: a.slot, ...(a.name ? { name: a.name } : {}), ...(a.tag ? { tag: a.tag } : {}), points, live: true, key: `anchor|${a.id}|${a.at}`, bar: a.bar, liveFrom: body.liveFrom, ...(head.length ? { head: { bar: a.head, to: boundary } } : {}) });
      // Where the line is drawn from: later than the anchor where no finer candles reach it on this market (the panel says so).
      this.#anchorDrawn.set(`${a.id}|${a.at}`, points[0]?.t ?? null);
      if (this.#anchorDrawn.size > 32) this.#anchorDrawn.delete(this.#anchorDrawn.keys().next().value!);
    }
    this.#vwapDrawn = { key, lines };
    return replayCut(lines, now);
  }

  /** Ask for the hourly candles the key levels need for this view (how far back is worked out again only when the view's hour changes). */
  #ensureKeyLevels(state: AppState): void {
    const { target, zone, barMs } = this.#keyLevelContext(state), s = state.keyLevels, HOUR = 3_600_000, now = pageNow();
    const key = `${zone}|${s.day.prev}${s.day.mid}${s.day.open}${s.day.sofar}|${s.week.prev}${s.week.mid}${s.week.open}${s.week.sofar}|${s.month.prev}${s.month.mid}${s.month.open}${s.month.sofar}|${Math.floor(this.view.t0 / HOUR)}|${Math.floor(now / HOUR)}`;
    if (this.#keyFrom?.key !== key) this.#keyFrom = { key, from: neededFrom(s, zone, this.view.t0, now) };
    this.hub.keyHistory.ensure(target, this.#keyFrom.from, barMs, () => this.invalidate());
  }
  /**
   * The key levels for the view, from the exchange's candles and, after the last of them, the chart's own candles when they are of the same
   * market and no coarser than those (they move with every trade; the exchange's are asked again every five minutes). Worked out again when
   * the candles, the settings, the view's hour or the clock's minute change, never for a frame that only moves the pointer.
   */
  #keyLevelLines(state: AppState): KeyLine[] {
    const s = state.keyLevels, h = this.hub.keyHistory, v = this.view, now = pageNow(), MIN = 60_000, HOUR = 3_600_000;
    if (!s.on || !anyLine(s) || !h.bars.length) return [];
    const { target, zone, barMs } = this.#keyLevelContext(state);
    if (!target || target.id !== h.id || barMs !== h.barMs) return [];
    // Replay: only the bars closed by its moment (a bar under way carries its future high and low).
    const held = replaying() ? h.bars.filter(b => b[0] + h.barMs <= now) : h.bars;
    if (!held.length) return [];
    const lastStart = held[held.length - 1]![0], tf = TIMEFRAMES[state.timeframe] ?? HOUR;
    const live = target.own && state.seriesInstrument === state.marketId && tf <= barMs ? state.candles.filter(c => c[0] >= lastStart) : [];
    const tail = live[live.length - 1];
    const key = `${h.id}|${h.version}|${JSON.stringify(s)}|${zone}|${Math.floor(v.t0 / HOUR)}|${Math.ceil(v.t1 / HOUR)}|${Math.floor(now / MIN)}|${live.length}|${tail ? `${tail[0]}|${tail[2]}|${tail[3]}` : ''}`;
    if (this.#keyLines?.key !== key) {
      const bars = live.length ? [...held, ...live].sort((a, b) => a[0] - b[0]) : held;
      // The chart's own candles run on from the last bar to now, so they carry what is known up to now.
      this.#keyLines = { key, lines: keyLines(bars, s, { zone, t0: v.t0, t1: v.t1, now, untouched: s.untouched, heldFrom: h.heldFrom, heldTo: live.length ? now : replaying() ? Math.min(h.heldTo ?? now, now) : h.heldTo }) };
    }
    return this.#keyLines.lines;
  }

  /** How much of its trades the page's data source keeps (a server a week, a page reading the exchanges itself a day). */
  #recordingKeeps(): number { return this.hub.source.kind === 'browser' ? BROWSER_RETENTION_MS : RETENTION_MS; }
  /**
   * The days, weeks or sessions the lines are drawn for: from the recording, only as many as it can still work out and only those that
   * began inside what it keeps. They are the last ones up to the chart's right edge, whether or not they reach its left one: zoomed in on
   * the last hours, last month's untouched point of control still runs on across the chart, and says whose it is; zoomed in or out, the same
   * number (a weekday session's too, which used to get fewer zoomed in). Each kind drawn on the chart (`chartKinds`: those whose lines are on,
   * and the profiles' kind) gives its own, in turn.
   */
  #linesWindows(state: AppState): ProfileWindow[] {
    const MIN = 60_000, s = state.traded, now = pageNow(), real = Date.now(), keeps = this.#recordingKeeps(), end = Math.min(this.view.t1, now);
    const kinds = chartKinds(s);
    // Each kind's last `count` up to the edge, from its calendar laid out once (`LinesCalendar`): the same array while the edge pans inside one
    // window, so the list is put together again only when one of them changes (or the settings, or the real clock's minute).
    const picks = kinds.map(period => {
      const k = { ...s, period }, calendar = this.#linesCalendars.get(period) ?? new LinesCalendar();
      this.#linesCalendars.set(period, calendar);
      return calendar.windows(k, state.timeZone, end, linesCount(k, keeps));
    });
    const key = `${kinds.join(',')}|${s.source}|${keeps}|${Math.floor(real / MIN)}`, held = this.#vaWindows;
    if (held?.key !== key || held.picks.length !== picks.length || picks.some((p, i) => p !== held.picks[i])) {
      const out: ProfileWindow[] = [];
      kinds.forEach((period, i) => out.push(...(linesSource({ ...s, period }) === 'recorded' ? recordedWindows(picks[i], real, keeps) : picks[i])));
      this.#vaWindows = { key, picks, windows: out };
    }
    return this.#vaWindows!.windows;
  }
  /**
   * How old each window is: the number of windows of its own series that have begun after it by now (0: the one under way, or the last of a
   * series between its windows), by the calendar and so the same whatever the chart shows (panning back does not make an old day new) and
   * whether or not its neighbours were drawn. For the fading of the lines and the profiles; worked out once a minute.
   */
  #ageRanks(state: AppState): Map<string, number> {
    const s = state.traded, now = pageNow(), minute = Math.floor(now / 60_000), c = this.#aged;
    if (c && c.lines === s.lines && c.profiles === s.profiles && c.sessions === s.sessions && c.zone === s.zone && c.tz === state.timeZone && c.minute === minute) return c.ranks;
    const windows: ProfileWindow[] = [];
    for (const period of chartKinds(s)) {
      const span = (period === 'month' ? 31 : period === 'week' ? 7 : 1) * 86_400_000;
      for (const w of periodWindows({ ...s, period }, state.timeZone, now - (MAX_COUNT + 2) * span - 3 * 86_400_000, now + 1)) if (w.from <= now) windows.push(w);
    }
    const ranks = ageRanks(windows);
    this.#aged = { lines: s.lines, profiles: s.profiles, sessions: s.sessions, zone: s.zone, tz: state.timeZone, minute, ranks };
    return ranks;
  }
  /**
   * The previous windows carried across the ones under way (`gatedCarries`, from the whole calendar, however many are drawn), for each kind whose
   * lines are on, where the source can still be worked out: from the recording only a kind it holds two windows of (a week never, a page that
   * keeps a day no previous day) and a source that began inside what it keeps; the window before it is never put in its place. How much of the
   * source was seen and whether its answer is whole are the lines' own rules (`#windowLevels`), judged where it is drawn. Worked out again each minute.
   */
  #carries(state: AppState): Carry[] {
    const s = state.traded, MIN = 60_000, now = pageNow(), real = Date.now(), keeps = this.#recordingKeeps(), c = this.#carried;
    if (!s.carry || (!s.poc && !s.va) || !s.lines.length) return [];
    const minute = Math.floor(now / MIN), realMinute = Math.floor(real / MIN);
    if (c && c.lines === s.lines && c.sessions === s.sessions && c.source === s.source && c.keeps === keeps && c.zone === s.zone && c.tz === state.timeZone && c.minute === minute && c.real === realMinute) return c.carries;
    const carries = gatedCarries(s, state.timeZone, now, real, keeps);
    this.#carried = { lines: s.lines, sessions: s.sessions, source: s.source, keeps, zone: s.zone, tz: state.timeZone, minute, real: realMinute, carries };
    return carries;
  }
  /** Where a window's lines come from: the recording or candles (a month's always candles). */
  #windowSource(state: AppState, w: ProfileWindow): TradedSettings['source'] { return linesSource({ period: windowKind(w), source: state.traded.source }); }
  /** The candles days, weeks and sessions are worked out from (`candles`): whose, and their size for that kind (the panel says the same). */
  #profileCandles(state: AppState, kind: LineKind): { target: HistoryTarget | null; spot: HistoryTarget | null; barMs: number } {
    const coin = currentCoin(), target = profileTarget(coin);
    return { target, spot: profileCompanion(coin, target), barMs: candleBarMs({ period: kind, sessions: state.traded.sessions }) };
  }
  /** Ask for what the lines of the days, weeks or sessions are worked out from: the recording's value areas, or the candles. */
  #ensureValueAreas(state: AppState): void {
    const s = state.traded;
    // A profile on the chart is drawn on its window's levels, so they are wanted for it even with no line drawn.
    if (!s.poc && !s.va && !s.profiles) return;
    const shown = this.#linesWindows(state), have = new Set(shown.map(w => w.key));
    // The previous windows carried across the ones under way are asked for whatever the count drawn (a single day drawn still carries
    // yesterday's), but only for their levels: nobody asks whether their point of control was traded through unless they are drawn.
    const carried = this.#carries(state).map(c => c.source).filter(w => !have.has(w.key)), windows = [...shown, ...carried];
    if (!windows.length) return;
    const extra = new Set(carried.map(w => w.key));
    const recorded = windows.filter(w => this.#windowSource(state, w) === 'recorded');
    if (recorded.length) this.hub.ensureValueAreas(this.#recordedIds(state), recorded, this.#levelStep(), s.share / 100);
    // The candles, of each size the kinds use: what the lines come from, or, from the recording, what tells whether a past point of control
    // was traded through since (`#touchedAfter`), from each window's end.
    const from = new Map<number, number[]>(), fromCandles = new Map<number, number[]>(), now = pageNow();
    for (const w of windows) {
      const fromRecording = this.#windowSource(state, w) === 'recorded';
      // From the recording only an ended window's point of control can have been traded through since (the one under way would ask for
      // candles from tomorrow, which come never, and hold the months' back).
      if (fromRecording && (extra.has(w.key) || !(s.naked && s.poc) || w.to > now)) continue;
      const { barMs } = this.#profileCandles(state, windowKind(w)), at = fromRecording ? w.to : w.from, list = from.get(barMs) ?? [];
      list.push(at); from.set(barMs, list);
      if (!fromRecording) { const own = fromCandles.get(barMs) ?? []; own.push(at); fromCandles.set(barMs, own); }
    }
    // Newest first: back to the newest window the candles do not reach yet, then on back with each load (Karl, 2026-10-20: four months of
    // five-minute bars are twenty-four requests, and the month under way, which needs six, waited for all of them).
    // The spot market's candles are asked the same way beside the perpetual's (`profileCompanion`), for the windows drawn from candles only:
    // they join those profiles; a recorded window's untouched point of control is read from the perpetual's alone.
    const coin = currentCoin(), target = profileTarget(coin), spot = profileCompanion(coin, target);
    for (const [barMs, all] of from) {
      for (const [market, which] of [[target, 'main'], [spot, 'spot']] as const) {
        const ats = which === 'spot' ? fromCandles.get(barMs) ?? [] : all;
        if (which === 'spot' && (!market || !ats.length)) continue;
        const h = this.hub.profileHistory(barMs, which), held = market && h.id === market.id && h.barMs === barMs ? h.heldFrom : Infinity;
        const missing = ats.filter(at => at < held), at = missing.length ? Math.max(...missing) : Math.min(...ats);
        h.ensure(market, Math.floor(at / barMs) * barMs, barMs, () => this.invalidate());
      }
    }
  }
  /**
   * When price first traded at a past window's point of control after the window ended: a time, null when it has not (as far as the
   * candles known reach), undefined when that cannot be told because the candles at hand begin after the window ended. The profile's own
   * candles reach back past every window the lines are drawn for; the chart's may not (zoomed in, they begin after a past window ended, and
   * a touch before them would be missed, drawing a point of control as untouched without evidence).
   */
  #touchedAfter(state: AppState, price: number, w: ProfileWindow, step: number): number | null | undefined {
    const { target, barMs } = this.#profileCandles(state, windowKind(w)), h = this.hub.profileHistory(barMs);
    const own = !!target && h.id === target.id && h.barMs === barMs && h.heldFrom <= w.to;
    const candles = own ? h.bars : state.candles;
    if (!own && !(candles.length && candles[0]![0] <= w.to)) return undefined;
    // A replay reads only the candles over by its moment (a forming one carries its future high and low), and the moment moves one candle at a time.
    const size = own ? barMs : TIMEFRAMES[state.timeframe] ?? 3_600_000, closed = replaying() ? { by: pageNow(), barMs: size } : undefined, last = candles[candles.length - 1]!;
    // Everything the answer depends on: the window's end (a session edited to end elsewhere keeps its start and its key), the candles read, and the candle under way's range.
    const key = `${own ? `${h.id}|${barMs}|${h.version}` : `chart|${candles.length}|${last[0]}|${last[2]}|${last[3]}|${last[4]}`}|${w.key}|${w.to}|${price}|${step}|${closed ? Math.floor(closed.by / size) : ''}`;
    if (!this.#touched.has(key)) {
      if (this.#touched.size > 200) this.#touched.clear();
      this.#touched.set(key, touchedAt(price, w.to, candles, step / 2, closed));
    }
    return this.#touched.get(key)!;
  }
  /**
   * The levels of one window from the candles (`candleLevels`) and how far they reach (`upTo`: the candles known, `heldTo`, so a history
   * that stopped being refreshed draws no further than it knows), or null when they cannot be drawn yet or at all: the history does not
   * reach its start, the window has ended but the candles known do not reach its end, or fewer than `DRAWN_SHARE` of its bars up to there
   * are there. A window whose bars are all final is worked out once; any other again when the candles change. `rows`: the estimate by row
   * of `step`, which the window's profile on the chart draws, and `buys` the part bought at market (null where the candles do not say).
   * The spot market's candles join once they reach the window as the perpetual's do (`spot`); until then the perpetual's draw alone.
   */
  #windowFromCandles(state: AppState, w: ProfileWindow, step: number, share: number, now: number, column = false): { levels: ValueLevels; upTo: number; rows: Map<number, number>; buys: Map<number, number> | null; spot: boolean; markets: string } | null {
    const { target, spot, barMs: own } = this.#profileCandles(state, windowKind(w)), barMs = column ? this.#columnBar(state) : own;
    // The traded-volume column counts the markets the chips and the Spot / Perp filter leave on (`#columnMarkets`), and may be the spot market's
    // alone; the days, weeks and sessions on the chart are the coin's usual market with its spot market, whatever is on. `lag`: how far behind a
    // window that has ended the candles known may be (a column follows a pan off the live edge; a period's lines are drawn only once final).
    const mine = column ? this.#columnMarkets(state) : { main: target, spot }, spotOnly = column && !mine.main, primary = spotOnly ? mine.spot : mine.main, lag = column ? LOADED_LAG_MS : 0;
    if (!primary) return null;
    const h = this.hub.profileHistory(barMs, spotOnly ? 'spot' : 'main');
    if (h.id !== primary.id || h.barMs !== barMs || h.heldFrom > w.from) return null;
    // Replay: the candles up to its moment (a bar under way carries its future).
    let heldTo = Math.min(h.heldTo, now);
    // A window that has ended needs the candles to reach its end; the column's, under way or ended, needs them to reach (within `lag`) its end
    // or now: candles whose refreshes stopped would otherwise be 100 % of a window cut at where they stop, and drawn against the 90 % rule.
    if (column ? heldTo < Math.min(w.to, now) - lag : w.to <= now && heldTo < w.to) return null;
    // The spot market's join a window that has ended once they reach its end, and one under way only while they are as current as the
    // perpetual's (within a bar): a spot history that stopped would otherwise hold the profile back to where it stopped.
    const second = spotOnly ? null : mine.spot, s = second ? this.hub.profileHistory(barMs, 'spot') : null, sHeldTo = s ? Math.min(s.heldTo, now) : -Infinity;
    const joined = !!s && s.id === second!.id && s.barMs === barMs && s.heldFrom <= w.from && (w.to <= now ? sHeldTo >= w.to - lag : sHeldTo >= heldTo - barMs);
    if (joined) heldTo = Math.min(heldTo, sHeldTo);
    // Ended a bar before the candles known reach: its bars are final. Until then it is worked out again as they come; and an answer is kept
    // for good only when it is final, drawn and whole (the spot market's in it where they joined), never a rejected one that more could fix.
    const ended = w.to + barMs <= heldTo;
    const final = `${primary.id}|${joined ? second!.id : ''}|${barMs}|${step}|${share}|${w.from}|${w.to}`, live = `${final}|${h.version}|${joined ? s!.version : ''}|${Math.floor(heldTo / barMs)}`;
    type Worked = { levels: ValueLevels; rows: Map<number, number>; buys: Map<number, number> | null; spot: boolean };
    const work = (): Worked | null => {
      let r = candleLevels(h.bars, w.from, w.to, barMs, step, share, heldTo), merged = false;
      if (joined) { const other = candleLevels(s!.bars, w.from, w.to, barMs, step, share, heldTo); if (other.covered >= DRAWN_SHARE) { r = mergeCandleProfiles(r, other, step, share); merged = true; } }
      return r.covered >= DRAWN_SHARE && r.levels ? { levels: r.levels, rows: r.rows, buys: r.buys, spot: merged } : null;
    };
    let held: Worked | null | undefined;
    if (column) {
      // The column's window changes with every drag: kept in a slot of its own, not among the periods' windows (which it would push out). A
      // window that has ended and came out whole is kept by its final key, as the periods' are, so the candles' refresh each minute does not
      // work a static view out again; any other is worked out again when the candles change.
      const slot = this.#columnSlot;
      if (slot && (slot.key === live || (ended && slot.key === final))) held = slot.value;
      else {
        const value = work();
        this.#columnSlot = { key: ended && value && (!joined || value.spot) ? final : live, value };
        held = value;
      }
    } else {
      held = ended ? this.#candleLevels.get(final) : undefined;
      if (held === undefined) {
        if (!this.#candleLevels.has(live)) {
          // A bound on what is kept: the oldest go first (20 windows of each session at most are drawn).
          if (this.#candleLevels.size > 400) for (const k of [...this.#candleLevels.keys()].slice(0, 200)) this.#candleLevels.delete(k);
          const value = work();
          this.#candleLevels.set(live, value);
          if (ended && value && (!joined || value.spot)) this.#candleLevels.set(final, value);
        }
        held = this.#candleLevels.get(live);
      }
    }
    return held ? { levels: held.levels, rows: held.rows, buys: held.buys, spot: held.spot, upTo: Math.min(w.to, heldTo), markets: column ? [primary, ...(held.spot ? [second!] : [])].map(m => this.#marketLabel(state, m)).join(' + ') : '' } : null;
  }
  /**
   * A window's levels for its lines: the TPO's while it shows and the lines follow it (windows of its kind: one set of lines, never two), else
   * the Volume profile's. Null while the TPO's candles do not reach the window yet (never the volume's in their place: the measure would change
   * under the line).
   */
  #lineLevels(state: AppState, ids: readonly string[], w: ProfileWindow, step: number, share: number, now: number): { levels: ValueLevels; upTo: number; tpo?: boolean } | null {
    if (this.#tpoFollows(state, w)) { const levels = this.#tpo.levels(this.#tpoFrame(state), w); return levels ? { levels, upTo: Math.min(w.to, now), tpo: true } : null; }
    return this.#windowLevels(state, ids, w, step, share, now);
  }
  #tpoFollows(state: AppState, w: ProfileWindow): boolean { return state.tpo.on && state.tpo.lines && windowKind(w) === state.tpo.period; }
  /**
   * A past day, week, month or session's levels as its lines draw them, and how far what they come from reaches; null when it is not drawn:
   * from candles (`#windowFromCandles`), or from the recording's value area once the answer is for the whole window (one from before it
   * ended waits for the next) and the recording holds `DRAWN_SHARE` of it. Its profile on the chart draws on the same condition.
   */
  #windowLevels(state: AppState, ids: readonly string[], w: ProfileWindow, step: number, share: number, now: number): { levels: ValueLevels; upTo: number } | null {
    if (this.#windowSource(state, w) === 'candles') { const r = this.#windowFromCandles(state, w, step, share, now); return r ? { levels: r.levels, upTo: r.upTo } : null; }
    return recordedWindowLevels(this.hub.valueAreas.get(valueAreaKey(ids, step, share, w)), w, now);
  }
  /**
   * The venues past days, weeks and sessions are worked out on from the recording: those the flow column counts that the recording holds at
   * all (the traded column's answer says which: one it has never recorded has no first minute). A server records some of the venues a page
   * can count; one it never records is no part of the recording, as it is no part of the column, and judging the windows on it called every
   * one of them unknown, so no past line was ever drawn (14 of 27 venues on the local server, 2026-10-19). A venue the recording holds but
   * missed in a window still makes that window's share unknown. Until the column has answered, every venue the flow column counts.
   */
  #recordedIds(state: AppState): string[] {
    const ids = flowIds(state, this.hub.flow.ids), held = this.hub.traded?.answer;
    if (!held) return ids;
    const recorded = new Set(held.instruments.filter(i => i.earliest !== null).map(i => i.id));
    return ids.filter(id => recorded.has(id) || !held.instruments.some(i => i.id === id));
  }
  /** The kind whose profiles are drawn on the chart, or null: a kind chosen, with the volume profile shown. */
  #profilesKind(state: AppState): LineKind | null { return state.show.traded ? state.traded.profiles : null; }
  /** Ask for the traded volume by price of the past windows whose lines are drawn from the recording (candles need nothing more). */
  #ensurePastProfiles(state: AppState): void {
    const kind = this.#profilesKind(state);
    if (!kind || linesSource({ period: kind, source: state.traded.source }) !== 'recorded') return;
    const ids = this.#recordedIds(state), step = this.#levelStep(), share = state.traded.share / 100, now = pageNow(), v = this.view;
    // Only the profiles' kind (another kind's would lie over them), and only those on the chart: the windows reach back further, for the
    // points of control that run on.
    const drawn = this.#linesWindows(state).filter(w => windowKind(w) === kind && w.to > v.t0 && w.from < v.t1 && this.#windowLevels(state, ids, w, step, share, now) !== null);
    this.hub.ensureWindowProfiles(ids, drawn, step);
  }
  /**
   * Each day, week, month or session of the profiles' kind (`profiles`) draws its traded-volume profile on the chart, over its own time: bars from
   * its start (or the chart's left edge, for one that began before it), the longest 60 % of its width on the chart, under the candles over a backing that mutes the map; from the recording in the bid and ask colours, from candles (an
   * estimate, marked ≈ on its lines) in the profile colour alone, since a candle says nothing of who traded. A window narrower than 24 px
   * draws none.
   */
  #paintPastProfiles(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#profileHits = [];
    const kind = this.#profilesKind(state); if (!kind) return;
    const v = this.view, p = this.#tradedPalette(state), now = pageNow(), step = this.#levelStep(), share = state.traded.share / 100, ids = this.#recordedIds(state);
    const row = Math.max(step, this.#tradedStep()), fromCandles = linesSource({ period: kind, source: state.traded.source }) === 'candles';
    const halo = p.dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.7)', ages = this.#ageRanks(state);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    for (const w of this.#linesWindows(state)) {
      if (windowKind(w) !== kind || (replaying() && w.to > now)) continue;
      const drawn = this.#windowLevels(state, ids, w, step, share, now); if (!drawn) continue;
      // Over the part of the window on the chart: one that began left of it draws from its left edge, and one that runs on past its right edge
      // scales to it, so a month zoomed in on its last days still shows its profile (Karl, 2026-10-20) and its longest row stays on the chart.
      const x0 = Math.max(0, v.xOf(w.from, pw)), x1 = Math.min(pw, v.xOf(Math.min(w.to, now, drawn.upTo), pw));
      if (x1 - x0 < 24) continue;
      // The older among the windows shown, the fainter (the two newest in full): the newest read first and none disappears. The backing under the bars stays whole.
      const fade = ageAlpha(ages.get(w.key) ?? MAX_COUNT);
      // Each row of the display grid: [buy, sell], regrouped only when what it comes from or the rows change, never per frame. From candles
      // the split is their taker buys (Binance's), and where the candles do not say, all of a row is in the first, drawn grey.
      const candle = fromCandles ? this.#windowFromCandles(state, w, step, share, now) : null;
      const from = fromCandles ? candle?.rows : this.hub.windowProfiles.get(windowProfileKey(ids, step, w))?.answer;
      if (!from) continue;
      const split = !candle || candle.buys !== null;
      let grouped = this.#profileRows.get(from);
      if (!grouped || grouped.row !== row || (grouped.coins !== null) !== inCoins()) {
        // In coins, each part over the price it is placed at (a recorded row's middle; a candle estimate's row, to within its candle's price).
        const rows = new Map<number, [number, number]>(), coins = inCoins() ? new Map<number, [number, number]>() : null;
        const into = (price: number, a: number, b: number): void => {
          const k = Math.floor(price / row * (1 + 1e-12)), c = rows.get(k) ?? [0, 0]; c[0] += a; c[1] += b; rows.set(k, c);
          if (coins && price > 0) { const d = coins.get(k) ?? [0, 0]; d[0] += a / price; d[1] += b / price; coins.set(k, d); }
        };
        if (from instanceof Map) for (const [k, usd] of from) { const bought = candle?.buys ? Math.min(usd, candle.buys.get(k) ?? 0) : usd; into((k + 0.5) * step, bought, candle?.buys ? usd - bought : 0); }
        else for (const inst of from.instruments) for (const [low, buy, sell] of inst.rows) into(low + inst.step / 2, buy, sell);
        let max = 0, total = 0; for (const [a, b] of rows.values()) { max = Math.max(max, a + b); total += a + b; }
        grouped = { row, rows, coins, max, total, median: medianRow([...rows.values()].map(([a, b]) => a + b)) }; this.#profileRows.set(from, grouped);
      }
      const { rows, coins, max, median, total } = grouped;
      if (!(max > 0)) continue;
      // With the TPO drawing this window too, the volume profile is its outline over the TPO's letters, as wide as the TPO's longest row (layout A).
      // Laid out in time, the TPO's columns stand where this profile would: it is left out rather than drawn over them.
      const shared = state.tpo.on && windowKind(w) === state.tpo.period, over = shared ? this.#tpo.box(w.key) : null, bx = over ? over.x0 : x0;
      if (shared && !over && this.#tpo.draws(w.key)) continue;
      const room = over ? over.width : (x1 - x0) * 0.6, floor = emphasisFloor(), on = state.traded.emphasis && state.traded.bars === 'split', edges: [number, number, number][] = [];
      for (const [k, [a, b]] of rows) {
        const y0 = v.yOf((k + 1) * row, ph), y1 = v.yOf(k * row, ph); if (y1 < 0 || y0 > ph) continue;
        const hgt = Math.max(1, y1 - y0 - 0.5), len = (a + b) / max * room;
        if (over) { edges.push([y0, y0 + hgt, bx + len]); continue; }
        // A backing mutes the map under the bar, so the bar reads over the hottest heat as over none.
        ctx.globalAlpha = 1; ctx.fillStyle = halo; ctx.fillRect(x0, y0, len, hgt);
        if (candle) edges.push([y0, y0 + hgt, x0 + len]);
        // Candles that do not say who bought: the whole row in a neutral grey, never a side's colour.
        if (!split) { ctx.globalAlpha = 0.75 * fade; ctx.fillStyle = p.muted; ctx.fillRect(x0, y0, len, hgt); continue; }
        // The stronger side brighter and the weaker dimmer, on the scale the columns use (τ from the window's median row).
        const buyLen = len * a / (a + b), [first, second] = splitStyles(a, b, median, floor, p, on);
        if (a > 0) { ctx.globalAlpha = first.alpha * fade; ctx.fillStyle = first.color; ctx.fillRect(x0, y0, buyLen, hgt); }
        if (b > 0) { ctx.globalAlpha = second.alpha * fade; ctx.fillStyle = second.color; ctx.fillRect(x0 + buyLen, y0, len - buyLen, hgt); }
      }
      ctx.globalAlpha = 1;
      const name = this.#windowName(state, w), { target, barMs } = this.#profileCandles(state, kind), minutes = Math.round(barMs / 60_000);
      const market = target ? venueLabel(target.id) : '';
      if ((candle || over) && edges.length) {
        // From candles, an estimate: outlined in the profile colour along its edge and named with where it comes from (Karl, 2026-10-20). Over
        // the TPO, the outline alone, in the text's colour with a halo so it reads over the coloured blocks.
        edges.sort((a, b) => a[0] - b[0]);
        const trace = (): void => {
          ctx.beginPath();
          let last: [number, number, number] | null = null;
          for (const e of edges) {
            if (!last || e[0] - last[1] > 1.5) { if (last) ctx.lineTo(bx, last[1]); ctx.moveTo(bx, e[0]); }
            ctx.lineTo(e[2], e[0]); ctx.lineTo(e[2], e[1]); last = e;
          }
          if (last) ctx.lineTo(bx, last[1]);
          ctx.stroke();
        };
        if (over) { ctx.strokeStyle = halo; ctx.lineWidth = 3; ctx.globalAlpha = fade; trace(); }
        ctx.strokeStyle = over ? p.text : p.poc; ctx.lineWidth = over ? 1.25 : 1; ctx.globalAlpha = 0.9 * fade; trace(); ctx.globalAlpha = 1;
        const top = edges[0]![0];
        ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        if (!candle) { this.#profileHits.push({ x0: bx, room: over!.width, row, max, rows, coins, total, split, name, levels: drawn.levels, source: null }); continue; }
        // Above its top row, but never under the legend or the bands along the top, where a tall profile's top row often is; within its own
        // width on the chart, shortened to its name where the source does not fit, and left out where it would cover another label.
        const clear = Math.max(this.#legendBox.bottom, ...this.#arranged.top.map(b => b.top + b.height)) + 9, ly = Math.max(top - 9, clear), room = Math.min(x1, pw) - x0;
        const label = [t('≈ {name} · {market} {minutes}-min candles', { name, market, minutes }), `≈ ${name}`].find(text => ctx.measureText(text).width + 8 <= room);
        const lw = label ? ctx.measureText(label).width + 8 : 0;
        if (label && this.#labels.claim({ x0, x1: x0 + lw, y0: ly - 7, y1: ly + 7 })) {
          const named = Math.max(LABEL_FLOOR, fade);
          ctx.globalAlpha = 0.85 * named; ctx.fillStyle = p.panel; ctx.fillRect(x0, ly - 7, lw, 14);
          ctx.globalAlpha = named; ctx.fillStyle = p.poc; ctx.fillText(label, x0 + 4, ly);
        }
      }
      const source = !candle ? null : split
        ? t('{market} {minutes}-minute candles, each spread over its range and split by its taker buys: an estimate.', { market: candle.spot ? t('{venue} futures and spot', { venue: market }) : market, minutes })
        : t('{market} candles do not say who bought: the total only.', { market });
      this.#profileHits.push({ x0: bx, room, row, max, rows, coins, total, split, name: candle ? `≈ ${name}` : name, levels: drawn.levels, source });
    }
    ctx.restore();
  }

  /** The row of a period profile under the pointer (the profile drawn last first), with a little slack beside short bars. */
  #periodProfileAt(x: number, y: number, ph: number): ProfileRowHit | null {
    const price = this.view.pOf(y, ph);
    for (let i = this.#profileHits.length - 1; i >= 0; i--) {
      const hit = this.#profileHits[i]!, k = Math.floor(price / hit.row * (1 + 1e-12)), r = hit.rows.get(k);
      if (!r) continue;
      const len = (r[0] + r[1]) / hit.max * hit.room;
      if (x >= hit.x0 - 2 && x <= hit.x0 + Math.max(6, len) + 2) return { hit, k, buy: r[0], sell: r[1] };
    }
    return null;
  }

  /**
   * The point of control (a line) and the value area high and low (dashed) on the chart, in the profile colour over a halo that keeps them
   * apart from the map: across the whole chart for what is on it, or over each day, week or session. A past point of control nobody has
   * traded through since (a naked one) runs on, dotted, to where it was (or to the right edge). A day, week or session is drawn only when
   * its source saw at least `DRAWN_SHARE` of it (the recording, weighted by each venue's volume; the candles, their bars): a part of one
   * is not that period's profile. From candles the labels say ≈, an estimate. The previous window's levels are carried across the whole of the
   * one under way (`carries`, traded/carry.ts), long-dashed and fainter, named "Previous …", touched or not, in place of the source's own
   * untouched run there; the older windows shown fade by rank. Each line is labelled with whose it is and its price; the
   * lines that reach the right edge (the window under way, and an untouched point of control running on) are also tagged on the price
   * axis, as the VWAP is: the tags returned, for the axis to place with the others.
   */
  #paintValueLines(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): KeyTag[] {
    const s = state.traded;
    if (!state.show.traded || (!s.poc && !s.va)) return [];
    const v = this.view, p = this.#tradedPalette(state), now = pageNow(), step = this.#levelStep();
    // `live`: the window under way (or what is on the chart), whose lines end at the right edge. `kind`: whose they are.
    // `rank`: how many windows of its series come after it among those shown, for the fading.
    const segments: { x0: number; x1: number; levels: ValueLevels; name: string; naked: number | null; live: boolean; key: string; kind: LineKind | 'view'; estimate?: boolean; rank: number }[] = [];
    const ids = this.#recordedIds(state), share = s.share / 100, ages = this.#ageRanks(state);
    // The lines are traded volume's when its column is chosen, else the first column's. Another measure than traded volume draws its own
    // levels, over the window the columns add up (what is on the chart, or the day, week or session under way): past days, weeks and
    // sessions are traded volume's.
    const lines = lineMetric(s.placements);
    // Across the chart, the columns' own levels (what is on the chart), when the periods grid's Chart window row is ticked, whatever periods
    // are drawn with them (Karl, 2026-10-20).
    if (s.windowLines) {
      // From where the column's numbers begin: a chart wider than what it could add up gets lines over the part it did, not across all of it.
      // Anchored, from the anchor: the levels are of everything since it.
      const levels = this.#viewLevels(lines), covers = this.#columnCovers(lines), start = covers ?? this.anchoredWindow()?.from ?? null;
      // Read from the candles' estimate (the column's, `#loadedColumn`), they say so with a ≈ on their labels and tags, as the period lines from candles do.
      if (levels) segments.push({ x0: start === null ? 0 : Math.max(0, v.xOf(start, pw)), x1: pw, levels, name: '', naked: null, live: true, key: 'view', kind: 'view', estimate: !!this.#loadedColumn(lines), rank: 0 });
    }
    // The days, weeks, months or sessions drawn on the chart (always traded volume's).
    {
      const windows = this.#linesWindows(state);
      for (const w of windows) {
        // The levels and how far what they were worked out from reaches: a line is drawn no further than that. A window there only for its
        // profile (its kind's lines off) draws none.
        if (!s.lines.includes(windowKind(w))) continue;
        const source = this.#windowSource(state, w);
        // In a replay the recording's window under way is not drawn (its answer is from after the moment); the TPO's is, from candles over by then.
        if (source === 'recorded' && replaying() && w.to > now && !this.#tpoFollows(state, w)) continue;
        const drawn = this.#lineLevels(state, ids, w, step, share, now); if (!drawn) continue;
        const { levels, upTo } = drawn;
        const end = Math.min(w.to, now, upTo), x0 = v.xOf(w.from, pw), x1 = v.xOf(end, pw);
        let naked: number | null = null;
        // Untouched since it ended: it runs on to the right edge; touched: to where; not known yet (no candles that far back): not drawn.
        if (s.naked && w.to <= now) { const touched = this.#touchedAfter(state, levels.poc, w, step); naked = touched === undefined ? null : touched === null ? pw : v.xOf(touched, pw); }
        if (Math.max(x1, naked ?? x1) < 0 || x0 > pw) continue;
        const name = this.#windowName(state, w);
        segments.push({ x0, x1, levels, name: drawn.tpo ? `${name} ${t('TPO')}` : source === 'candles' ? `≈ ${name}` : name, naked, live: w.to > now, key: w.key, kind: windowKind(w), rank: ages.get(w.key) ?? MAX_COUNT });
      }
    }
    // The previous window's levels carried across the whole of the one under way, whatever the count shown and whether or not price has traded
    // through them: only where the lines' own rules draw the source (the recording whole and held for `DRAWN_SHARE` of it, or the candles reaching
    // it), never the window before it.
    const carries: { x0: number; x1: number; lines: CarriedLine[]; name: string; estimate: boolean; kind: LineKind; source: string; key: string }[] = [];
    const hidden = new Map<string, { from: number; to: number }>();
    for (const c of s.poc || s.va ? this.#carries(state) : []) {
      const drawn = this.#lineLevels(state, ids, c.source, step, share, now); if (!drawn) continue;
      // To the end of the window under way; in a replay only to its moment (what is right of it is masked, and a name there would be cut off).
      const over = { from: c.current.from, to: replaying() ? Math.min(c.current.to, now) : c.current.to };
      const x0 = v.xOf(over.from, pw), x1 = v.xOf(over.to, pw);
      if (x1 < 0 || x0 > pw) continue;
      carries.push({ x0, x1, lines: carriedLines(drawn.levels, over, s), name: t('Previous {name}', { name: this.#windowName(state, c.source) + (drawn.tpo ? ` ${t('TPO')}` : '') }), estimate: !drawn.tpo && this.#windowSource(state, c.source) === 'candles', kind: windowKind(c.source), source: c.source.key, key: c.current.key });
    }
    if (!segments.length && !carries.length) return [];
    // A source's own untouched run is, over the period under way, the carry's line (the same level), which draws it dashed and fainter touched or
    // not: the run is left out over that period alone (`runPieces`), so no level is drawn twice and the gap before a session that began later and
    // what is left of the run past the period's end keep their dots. Older windows' runs stay as they are.
    if (s.poc) for (const c of carries) hidden.set(c.source, { from: c.x0, to: c.x1 });
    // With several kinds drawn, a tag on the axis says whose it is (D, W, M, S), as the key levels' do; the lines of a longer period are
    // heavier, so the month's stand out over the days'.
    const many = new Set([...segments, ...carries].map(x => x.kind)).size > 1, code = (kind: LineKind | 'view', what: string, estimate = false): string => { const text = many && kind !== 'view' ? `${KIND_CODE[kind]} ${what}` : what; return estimate ? `≈ ${text}` : text; };
    const weight = (kind: LineKind | 'view'): number => kind === 'month' ? 1.5 : kind === 'week' ? 1.25 : 1;
    const tags: KeyTag[] = [];
    const tag = (key: string, price: number, text: string, rank: number, older: boolean): void => { if (s.tags) tags.push({ key: `vp|${key}`, y: v.yOf(price, ph), rank, text, older, color: p.poc }); };
    const halo = p.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.75)';
    const line = (x0: number, x1: number, price: number, width: number, dash: number[]): void => {
      const y = Math.round(v.yOf(price, ph)) + 0.5; if (y < -2 || y > ph + 2 || x1 <= x0) return;
      ctx.setLineDash(dash);
      ctx.strokeStyle = halo; ctx.lineWidth = width + 2; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      ctx.strokeStyle = p.poc; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    };
    // Labels wait until every line is drawn, the points of control's first: one that would cover another already placed is left out.
    const labels: { text: string; x: number; y: number; rank: number; alpha: number }[] = [];
    const label = (text: string, x: number, price: number, rank: number): void => { const y = v.yOf(price, ph); if (y >= 6 && y <= ph - 6 && x >= 30) labels.push({ text, x, y, rank, alpha: ctx.globalAlpha }); };
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    for (const seg of segments) {
      // The older among the windows shown, the fainter (the two newest in full); their names keep a floor, and rank after the newer windows'.
      const fade = ageAlpha(seg.rank), older = seg.rank >= 1 ? 2 : 0;
      ctx.globalAlpha = fade;
      const x0 = Math.max(-4, seg.x0), x1 = Math.min(pw + 4, seg.x1), { poc, vah, val } = seg.levels;
      const heavy = weight(seg.kind);
      if (s.va) { line(x0, x1, vah, heavy, [6, 4]); line(x0, x1, val, heavy, [6, 4]); }
      // What is left of its untouched run beside its carry (all of it where it has none); the run is named where its last piece ends.
      const hide = hidden.get(seg.key) ?? null, pieces = s.poc && seg.naked !== null && seg.naked > x1 ? runPieces(x1, seg.naked, hide) : [];
      const runsOn = pieces.length > 0, runsTo = runsOn ? Math.min(pw, pieces[pieces.length - 1]![1]) : x1;
      if (s.poc) { line(x0, x1, poc, 2 * heavy, []); for (const [a, b] of pieces) line(a, Math.min(pw + 4, b), poc, 2 * heavy, [2, 3]); }
      ctx.setLineDash([]);
      // The chart window's lines are named only beside a period's, which carry their own names.
      const base = seg.kind === 'view' && many ? t('Chart') : seg.name, own = seg.estimate ? `≈ ${base}`.trim() : base, name = own ? `${own} ` : '', pocText = `${name}${t('POC')} ${fmtPrice(poc, step)}`;
      ctx.globalAlpha = Math.max(LABEL_FLOOR, fade);
      if (s.labels && x1 - x0 > 70) {
        // The point of control is named where it ends: at the end of its run when it runs on.
        if (s.poc) label(pocText, runsTo, poc, (runsOn ? 2 : 0) + older);
        if (s.va) { label(`${name}${t('VAH')} ${fmtPrice(vah, step)}`, x1, vah, 1 + older); label(`${name}${t('VAL')} ${fmtPrice(val, step)}`, x1, val, 1 + older); }
      } else if (s.labels && runsOn && runsTo - Math.max(0, x1) > 70) label(pocText, runsTo, poc, 2 + older);   // only its run is on the chart
      // A longer period's tags go first where two would meet.
      const first = 1 - (heavy - 1);
      if (seg.live) { if (s.poc) tag(`${seg.key}|poc`, poc, code(seg.kind, t('POC'), seg.estimate), first, false); if (s.va) { tag(`${seg.key}|vah`, vah, code(seg.kind, t('VAH'), seg.estimate), first + 1.5, false); tag(`${seg.key}|val`, val, code(seg.kind, t('VAL'), seg.estimate), first + 1.5, false); } }
      else if (runsOn && seg.naked! >= pw && pieces[pieces.length - 1]![1] >= pw) tag(`${seg.key}|poc`, poc, code(seg.kind, t('POC')), 8 - (heavy - 1), true);   // untouched to now: outlined, as an older key level
    }
    // The carries: the previous window's lines across the one under way, long-dashed and faint, named "Previous …", after the current ones.
    for (const c of carries) {
      const x0 = Math.max(-4, c.x0), x1 = Math.min(pw + 4, c.x1), heavy = weight(c.kind), shown = Math.min(pw, c.x1) - Math.max(0, c.x0) > 70;
      for (const l of c.lines) {
        ctx.globalAlpha = CARRY_LINE_ALPHA;
        line(x0, x1, l.price, (l.what === 'poc' ? 2 : 1) * heavy, CARRY_DASH);
        ctx.setLineDash([]);
        // Named at its right end, after the current window's own names and before older windows'.
        ctx.globalAlpha = LABEL_FLOOR;
        if (s.labels && shown) label(`${c.estimate ? '≈ ' : ''}${c.name} ${CARRY_WORDS[l.what]} ${fmtPrice(l.price, step)}`, c.x1, l.price, l.what === 'poc' ? 0.5 : 1.5);
        // Outlined on the axis, as any level of a period that is over: after the current window's tags and before an older window's untouched run's.
        if (c.x1 >= pw - 1 || replaying()) tag(`${c.key}|prev-${l.what}`, l.price, code(c.kind, t('p{what}', { what: CARRY_WORDS[l.what] }), c.estimate), 5 - (heavy - 1) + (l.what === 'poc' ? 0 : 1), true);
      }
    }
    ctx.globalAlpha = 1;
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const l of labels.sort((a, b) => a.rank - b.rank)) {
      const w = ctx.measureText(l.text).width + 8, right = Math.min(this.#plotEnd(pw) - 2, l.x - 2), box = { x0: right - w, x1: right, y0: l.y - 7, y1: l.y + 7 };
      if (this.#modeAvoid.length && !modeBoxClear({ x: box.x0, y: box.y0, w, h: 14 }, this.#modeAvoid)) continue; // RTB: mode profile labels keep clear of footprint figures
      if (!this.#labels.claim(box)) continue;
      ctx.globalAlpha = l.alpha * 0.85; ctx.fillStyle = p.panel; ctx.fillRect(box.x0, box.y0, w, 14);
      ctx.globalAlpha = l.alpha; ctx.fillStyle = p.poc; ctx.fillText(l.text, right - 4, l.y);
    }
    ctx.restore(); ctx.globalAlpha = 1; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    return tags;
  }

  /** The column's rows a drag from `y0` to `y1` covers, as prices: whole rows of the column, so the selection is what the bars show. */
  #columnBand(y0: number, y1: number): { p0: number; p1: number } {
    const v = this.view, ph = this.plotH, step = this.#tradedStep();
    const a = v.pOf(Math.max(0, Math.min(ph, y0)), ph), b = v.pOf(Math.max(0, Math.min(ph, y1)), ph);
    return { p0: Math.floor(Math.min(a, b) / step) * step, p1: (Math.floor(Math.max(a, b) / step) + 1) * step };
  }

  /**
   * The traded-volume column: for each row of the profile's step, what was bought (bid colour) and sold (ask colour) at market over the window
   * on the map, as one bar split in two; the row with the most volume is outlined. The header gives the total and the largest row, or when
   * the recording began when the window reaches back further than that.
   */
  #paintTraded(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    // One column a measure, side by side on each side; the box of the row under the pointer goes last, over the map beside them: left of
    // the right columns, right of the left ones.
    let box: (ColumnBox & { side: Side }) | null = null;
    const sides = sideColumns(state);
    for (const side of ['right', 'left'] as const) sides[side].forEach((p, i) => { const b = this.#paintColumn(ctx, state, pw, ph, p.metric, side, i, this.#columnX(side, i)); if (b) box = { ...b, side }; });
    if (box) {
      const b: ColumnBox & { side: Side } = box, x = b.side === 'right' ? this.#columnX('right', 0) : 0, palette = this.#palette;
      this.#columnBoxes.push(c => { paintInfoBox(c, b.lines, x, b.y, { x0: 0, y0: 0, x1: pw, y1: ph }, palette, { placement: b.placement ?? 'center' }); });
    }
  }

  /**
   * One measure's column at `x0` (the `i`th of its side): its bars, value area, selection, hovered row and header; the hovered row's box, for
   * the caller to draw. A column left of the map is the mirror of one right of it: its bars grow from the edge against the map outward and its
   * price tags stand at its outer edge, so both sides face the chart; its header reads as the others do.
   */
  #paintColumn(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number, metric: ProfileMetric, side: Side, i: number, x0: number): ColumnBox | null {
    const p = this.#tradedPalette(state), v = this.view, W = TRADED_W, answer = this.#columnAnswer(metric), left = side === 'left';
    // Where a bar of `length` starting `from` px off the map-side edge lies: rightward from the left edge on the right, leftward on the left.
    const bar = (from: number, length: number): [number, number] => left ? [x0 + W - 1 - from - length, length] : [x0 + 1 + from, length];
    // The column's inside, off the edge line on the map's side.
    const inner = left ? x0 : x0 + 1;
    // The rows' dollars lay the column out; in coins (app/units.ts) they carry what it prints too (`TradedRows.coins`).
    const rows: TradedRows | null = answer ? tradedRowsHeld(answer, this.#tradedStep(), v.p0, v.p1, inCoins()) : null;
    const s = state.traded, levels = this.#viewLevels(metric), loaded = this.#loadedColumn(metric), unsplit = !!loaded && !loaded.split;
    // The heading (map-top.ts): the measure's name on the tools' row, then from the first line under it the total, the line under it, and the
    // difference of the two sides (none for an estimate whose candles do not say who bought).
    const look = document.documentElement.dataset.frame, firstY = firstLine(look), headH = headBand(look, rows && rows.total > 0 && !unsplit ? 3 : 2);
    this.#columnHeads.set(`${side}|${i}`, headH);
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, W, ph); ctx.clip();
    ctx.fillStyle = p.panel; ctx.fillRect(x0, 0, W, ph);
    // The value area, shaded behind the bars.
    if (s.valueArea && levels) {
      const ya = v.yOf(levels.vah, ph), yb = v.yOf(levels.val, ph);
      ctx.fillStyle = p.poc; ctx.globalAlpha = 0.12; ctx.fillRect(inner, ya, W - 1, yb - ya); ctx.globalAlpha = 1;
    }
    if (rows && rows.max > 0) {
      // One-sidedness is judged on one scale, τ from the median row of the whole answer, not of the prices on screen (traded/emphasis.ts).
      const width = W - 6, median = answer ? answerMedian(answer, rows.step) : 0, floor = emphasisFloor();
      for (let i = 0; i < rows.buy.length; i++) {
        const b = rows.buy[i]!, sl = rows.sell[i]!, total = b + sl; if (!(total > 0)) continue;
        const low = (rows.bin0 + i) * rows.step, y0 = v.yOf(low + rows.step, ph), y1 = v.yOf(low, ph);
        if (y1 < 0 || y0 > ph) continue;
        const hgt = Math.max(1, y1 - y0 - 0.5);
        ctx.globalAlpha = 0.85;
        const len = Math.max(1, total / rows.max * width), buyLen = len * b / total;
        // An estimate from the candles is outlined in the profile colour, as the Volume bars and the candle profiles are (one market's, not the venues').
        const outline = (): void => {
          const [x, w] = bar(0, len); ctx.globalAlpha = 0.85; ctx.strokeStyle = p.poc; ctx.fillStyle = p.poc; ctx.lineWidth = 1;
          if (hgt >= 2) ctx.strokeRect(x + 0.5, y0 + 0.5, Math.max(0, w - 1), Math.max(0, hgt - 1)); else ctx.fillRect(x, y0, w, 1);
        };
        if (loaded && !loaded.split) { const [x, w] = bar(0, len); ctx.globalAlpha = 0.75; ctx.fillStyle = p.muted; ctx.fillRect(x, y0, w, hgt); outline(); continue; }
        if (s.bars === 'delta') {
          // The whole row faintly, and the difference over it on the same scale in the colour of the side that was the bigger: a busy row whose
          // two sides were close still shows, as busy and balanced, never as a row where nothing traded (Karl, 2026-10-20).
          const net = b - sl;
          ctx.globalAlpha = 0.25; ctx.fillStyle = p.muted; ctx.fillRect(bar(0, len)[0], y0, len, hgt); ctx.globalAlpha = 0.85;
          if (Math.abs(net) > 0) { const n = Math.max(1, Math.abs(net) / rows.max * width); ctx.fillStyle = net > 0 ? p.bid : p.ask; ctx.fillRect(bar(0, n)[0], y0, n, hgt); }
          if (loaded) outline();
          continue;
        }
        // The first side (bid colour) against the map's edge, then the second, on both sides of the map.
        const [first, second] = splitStyles(b, sl, median, floor, p, s.emphasis);
        if (b > 0) { const [x, w] = bar(0, Math.max(0.5, buyLen)); ctx.globalAlpha = first.alpha; ctx.fillStyle = first.color; ctx.fillRect(x, y0, w, hgt); }
        if (sl > 0) { const [x, w] = bar(buyLen, Math.max(0.5, len - buyLen)); ctx.globalAlpha = second.alpha; ctx.fillStyle = second.color; ctx.fillRect(x, y0, w, hgt); }
        if (loaded) outline();
      }
      ctx.globalAlpha = 1;
    }
    // The point of control across the column, at its price, and the value area's edges: the same levels the lines on the chart draw.
    if (s.valueArea && levels) {
      const mark = (price: number, width: number, dash: number[]): void => { const y = Math.round(v.yOf(price, ph)) + 0.5; if (y < 0 || y > ph) return; ctx.setLineDash(dash); ctx.strokeStyle = p.poc; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(inner, y); ctx.lineTo(inner + W - 1, y); ctx.stroke(); };
      mark(levels.vah, 1, [3, 2]); mark(levels.val, 1, [3, 2]); mark(levels.poc, 2, []); ctx.setLineDash([]); ctx.lineWidth = 1;
      // Their prices at the column's outer edge, the point of control's first: one that would cover another, or the header, is left out.
      ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = left ? 'left' : 'right'; ctx.textBaseline = 'middle';
      const placed: number[] = [];
      for (const [code, price] of [[t('POC'), levels.poc], [t('VAH'), levels.vah], [t('VAL'), levels.val]] as const) {
        const y = v.yOf(price, ph); if (y < headH + 7 || y > ph - 7 || placed.some(q => Math.abs(q - y) < 12)) continue;
        placed.push(y);
        const text = `${code} ${fmtPrice(price, this.#levelStep())}`, w = ctx.measureText(text).width + 6;
        ctx.globalAlpha = 0.85; ctx.fillStyle = p.panel; ctx.fillRect(left ? x0 + 1 : x0 + W - w - 1, y - 6, w, 12);
        ctx.globalAlpha = 1; ctx.fillStyle = p.poc; ctx.fillText(text, left ? x0 + 4 : x0 + W - 4, y);
      }
    }
    // A selection made on the column (its window, a band of its rows), shaded on it.
    const sel = state.range, win = this.#columnWindow();
    if (sel && !loaded && sel.p0 !== null && sel.p1 !== null && Math.abs(sel.t0 - win.from) < 60_000 && Math.abs(sel.t1 - win.to) < 120_000) {
      const ya = v.yOf(sel.p1, ph), yb = v.yOf(sel.p0, ph);
      ctx.fillStyle = p.text; ctx.globalAlpha = 0.14; ctx.fillRect(inner, ya, W - 1, yb - ya); ctx.globalAlpha = 1;
      ctx.strokeStyle = p.text; ctx.setLineDash([5, 4]); ctx.strokeRect(inner + 0.5, Math.round(ya) + 0.5, W - 2, Math.max(1, Math.round(yb - ya) - 1)); ctx.setLineDash([]);
    }
    // The row under the pointer, framed; over the header, none: the header's box speaks for the whole window.
    const hover = this.#tradedHover?.side === side && this.#tradedHover.i === i ? this.#tradedHover : null, onHead = !!hover && hover.y < headH;
    const hoverRow = rows && hover && !onHead ? tradedRowAt(rows, v.pOf(hover.y, ph)) : -1;
    if (rows && hoverRow >= 0) {
      const low = (rows.bin0 + hoverRow) * rows.step, y0 = v.yOf(low + rows.step, ph), y1 = v.yOf(low, ph);
      ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.strokeRect(x0 + 0.5, Math.round(y0) + 0.5, W - 1, Math.max(1, Math.round(y1 - y0))); ctx.globalAlpha = 1;
    }
    const headSize = pw < NARROW_PLOT ? 9.5 : 10, headRoom = W - HEAD_INSET - 4;
    ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.fillRect(inner, 0, W - 1, headH); ctx.globalAlpha = 1;
    const nameSize = rowNameSize(pw < NARROW_PLOT);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = nameFont(nameSize); ctx.fillStyle = p.text;
    // Its name, or its short one where the whole has no room ("Open interest change" is "OI change" in a 120 px column).
    const def = measureDef(metric), measure = (words: string): number => ctx.measureText(words).width;
    ctx.fillText(measure(def.name()) <= headRoom ? def.name() : fitText(measure, def.short(), headRoom), x0 + HEAD_INSET, rowNameTop(look, nameSize));
    ctx.fillStyle = p.muted; ctx.font = bodyFont(headSize);
    const held = this.hub.profile(metric), flags = held && answer ? held.flags : { cut: false, incomplete: false };
    // Open interest's change not placed is said in coins only where the source gives its coins (app/units.ts): a total in dollars is never put
    // over today's price, so in coins a source that says dollars only leaves it unsaid ('–').
    const measured = measureDef(metric).header(rows, flags);
    let { head, sub } = measured;
    // An estimate from the candles says so, in the profile colour, where a recording's window says "since" in amber.
    const anchored = this.anchoredWindow(), fromText = anchored ? (anchored.from < startOfDay(Date.now()) ? clockYear(anchored.from) : clock(anchored.from)) : '';
    if (loaded) { head = `≈ ${head}`; sub = anchored ? t('≈ from {time}', { time: fromText }) : t('≈ from candles'); }
    if (this.hub.profileState(metric) === 'unavailable' && !rows) sub = t('not on this server');
    ctx.fillText(head, x0 + HEAD_INSET, firstY);
    let lineY = firstY + HEAD_PITCH;
    // A window that reaches back before the recording, or a measure whose record is cut, says so in the dot rows' amber; so does a chart wider
    // than what the column could add up (a source answers eight days at most, `askedSpan`): the column then holds only its newest part.
    const covers = this.#columnCovers(metric);
    if (covers !== null && !loaded) sub = t('since {time}', { time: clock(covers, covers < startOfDay(Date.now())) });
    // Anchored: where its numbers begin, in the line the row's largest figure takes otherwise (the header box still gives it), only where the
    // answer knows when each of its markets with something in it began recording (liquidations do not say: their own line stays; a market
    // with no trades recorded at all, a venue whose book alone is read, has none and adds nothing), and never over a warning.
    else if (anchored && !loaded && !measured.warn && !!answer?.instruments.some(inst => inst.earliest !== null) && answer.instruments.every(inst => inst.earliest !== null || !inst.rows.length)) sub = t('from {time}', { time: fromText });
    const warn = !loaded && (covers !== null || measured.warn);
    if (anchored?.state) sub = anchored.state === 'coming' ? t('finding the anchor…') : anchored.state === 'far' ? t('anchor too far back') : anchored.state === 'failed' ? t('anchor: candles not read, retrying')
      : anchored.state === 'short' ? t('anchor: history too short') : t('anchor not begun yet');
    if (sub) { if (warn || (anchored?.state && anchored.state !== 'coming')) ctx.fillStyle = cautionInk(p); else if (loaded) ctx.fillStyle = p.poc; ctx.fillText(sub, x0 + HEAD_INSET, lineY); }
    if (rows && rows.total > 0 && !unsplit) { const net = saidNet(rows); ctx.fillStyle = net > 0 ? p.bid : net < 0 ? p.ask : p.muted; ctx.fillText(tradedNetLine(rows), x0 + HEAD_INSET, lineY + HEAD_PITCH, headRoom); }
    ctx.restore(); ctx.textBaseline = 'middle';
    // The edge line on the map's side: a right column's left edge, a left column's right edge.
    const edge = left ? x0 + W - 0.5 : x0 + 0.5;
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(edge, 0); ctx.lineTo(edge, ph); ctx.stroke();
    // The box stands beside the columns, over the map, like the profile's comparison.
    // It opens downward from under the chart's corner buttons, which would otherwise cover its first lines.
    // Where the estimate comes from, and, where its candles do not say who bought, that its column has one volume and no sides.
    const coarse = this.#columnBar(state), note = loaded ? [t('An estimate from the candles of {market}, the volume of each spread over its range: not the recording.', { market: loaded.markets }),
      ...(coarse > ANCHOR_BAR_MS ? [t('The anchor is older than the five-minute candles reach (21 weeks), so these are {minutes}-minute ones.', { minutes: String(Math.round(coarse / 60_000)) })] : []), ...(unsplit ? [t('{market} candles do not say who bought: the total only.', { market: loaded.markets })] : [])].join(' ') : null;
    const windowWords = anchored ? t('From {from} to {to}', { from: clockYear(anchored.from), to: clock(anchored.to, true) }) : t('What is on the chart');
    if (rows && hover && onHead) return { lines: tradedFigures(rows, levels, state.mark.price, windowWords, metricWords(metric), note, !unsplit), y: 34, placement: 'down' };
    return rows && hover && hoverRow >= 0 ? { lines: tradedLines(rows, hoverRow, levels, metricWords(metric), note, !unsplit), y: hover.y } : null;
  }

  /**
   * The room the profiles have now (traded/arrange.ts): the columns that fit beside the map (none on a phone), the bands that may stack (one
   * on a phone, as before) and where the bands go, under the legend and the corner buttons. Also read by the panel, for what has no room.
   */
  profileRoom(): ProfileRoom {
    const state = this.store.state, tools = this.root.querySelector<HTMLElement>('.map-tools');
    return { sides: tradedShown(state) ? COLUMNS_FIT : 0, maxBands: TRADED_W > 0 ? MAX_BANDS : 1,
      band: { legendBottom: this.#legendBox.bottom, toolsBottom: tools ? tools.offsetTop + tools.offsetHeight + 3 : 0, ph: this.plotH, volume: state.show.volume } };
  }

  /** Where the profiles go this frame; the corner buttons are measured only while a band is wanted. */
  #arrange(state: AppState): Arranged {
    if (!state.show.traded) return { right: [], left: [], top: [], hidden: [] };
    const set = state.traded.placements;
    if (placedOn(set, 'top').length) return arrangeProfiles(set, this.profileRoom());
    const sides = sideColumns(state);
    return { right: sides.right, left: sides.left, top: [], hidden: sides.hidden };
  }

  /**
   * What had no room, said where it would have been (Karl's rule: never dropped without a word): a small tag at the foot of the outermost
   * column for the columns, under the lowest band for the bands, each a button to the panel's places. A phone has no columns at all, which
   * its panel says, so only its bands are counted here.
   */
  #paintHidden(ctx: CanvasRenderingContext2D, pw: number, ph: number): void {
    this.#hiddenTags = [];
    const hidden = this.#arranged.hidden; if (!hidden.length) return;
    const p = this.#palette, sides = hidden.filter(x => x.placement !== 'top').length, bands = hidden.length - sides;
    const tag = (n: number, x: number, y: number, w: number): void => {
      const text = tn(n, '{n} hidden for space', '{n} hidden for space');
      ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      const width = Math.min(w, ctx.measureText(text).width + 12), x0 = Math.round(x + (w - width) / 2);
      ctx.globalAlpha = 0.92; ctx.fillStyle = p.panel; ctx.fillRect(x0, y, width, 15); ctx.globalAlpha = 1;
      ctx.strokeStyle = HIDDEN_COLOR; ctx.setLineDash([2, 2]); ctx.strokeRect(x0 + 0.5, y + 0.5, width - 1, 14); ctx.setLineDash([]);
      ctx.fillStyle = HIDDEN_COLOR; ctx.fillText(text, x0 + width / 2, y + 8, width - 6);
      this.#hiddenTags.push({ x: x0, y, w: width, h: 15 });
    };
    const shown = this.#arranged;
    if (sides && TRADED_W > 0) {
      const side: Side = shown.right.length ? 'right' : 'left', n = shown[side].length;
      if (n) tag(sides, this.#columnX(side, n - 1) + 3, ph - 20, TRADED_W - 6);
    }
    if (bands) {
      const last = shown.top[shown.top.length - 1], y = last ? last.top + last.height + 3 : this.#legendBox.bottom + BAND_GAP;
      tag(bands, this.#plotEnd(pw) - 156, y, 150);
    }
    ctx.textAlign = 'left'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  }
  /** Whether a point of the map is on a tag of what had no room. */
  #onHiddenTag(x: number, y: number): boolean { return this.#hiddenTags.some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); }

  #paintProfile(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const frame = state.levels; if (!frame) return;
    const p = this.#palette, v = this.view;
    const ids = this.#enabledIds();
    const step = niceStep(v.p1 - v.p0, ph / 3);
    // The bars are laid out from the dollars (`g`), so the picture is the same in either units; the figures, the Mirror and the box say the
    // page's units (`shown`: in coins each row over the price in its middle, `Grouped.coins`; app/units.ts), each MAX what the row or side
    // with the longest bar holds.
    const g = groupLevels(this.kernels, frame, ids, step, v.p0, v.p1, inCoins()), shown = g.coins ?? g;
    const cum = cumulative(g, state.mark.price);
    let maxLevel = 0, levelSaid = 0;
    for (let i = 0; i < g.nBins; i++) { const level = g.totalBid[i]! + g.totalAsk[i]!; if (level > maxLevel) { maxLevel = level; levelSaid = shown.totalBid[i]! + shown.totalAsk[i]!; } }
    const W = profileColumnW(state), strip = W < PROFILE_W;
    const maxCum = Math.max(cum.maxBid, cum.maxAsk, 1), x0 = pw + liqColumnW(state), width = W - 6;
    // A compact map's heading alone says the longer running total (`cumSaid`): elsewhere it is read by pointing, and the longest bar is said under the column.
    const cumShown = shown === g ? cum : cumulative(shown, state.mark.price), cumSaid = shown === g ? maxCum : cum.maxAsk > cum.maxBid ? cumShown.maxAsk : cumShown.maxBid;
    if (shown === g) levelSaid = maxLevel;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, W, ph); ctx.clip();
    ctx.fillStyle = p.panel; ctx.fillRect(x0, 0, W, ph);
    for (let i = 0; i < g.nBins; i++) {
      const lo = (g.bin0 + i) * step, y1 = v.yOf(lo, ph), y0 = v.yOf(lo + step, ph);
      if (y1 < 0 || y0 > ph) continue;
      const hgt = Math.max(1, y1 - y0 - 0.5);
      const b = g.totalBid[i]!, a = g.totalAsk[i]!;
      if (strip) {
        // The strip: each row's depth as the strength of its side's colour (by the square root, so a thin row still shows), the deepest the boldest.
        const depth = Math.max(a, b);
        if (depth > 0) { ctx.globalAlpha = 0.14 + 0.86 * Math.sqrt(depth / Math.max(maxLevel, 1)); ctx.fillStyle = a > b ? p.ask : p.bid; ctx.fillRect(x0 + 1, y0, W - 1, hgt); }
        continue;
      }
      if (cum.bid[i]! > 0) { ctx.globalAlpha = 0.16; ctx.fillStyle = p.bid; ctx.fillRect(x0, y0, cum.bid[i]! / maxCum * width, hgt); }
      if (cum.ask[i]! > 0) { ctx.globalAlpha = 0.16; ctx.fillStyle = p.ask; ctx.fillRect(x0, y0, cum.ask[i]! / maxCum * width, hgt); }
      if (b > 0) { ctx.globalAlpha = 0.85; ctx.fillStyle = p.bid; ctx.fillRect(x0, y0, Math.max(1, b / maxLevel * width), hgt); }
      if (a > 0) { ctx.globalAlpha = 0.85; ctx.fillStyle = p.ask; ctx.fillRect(x0, y0, Math.max(1, a / maxLevel * width), hgt); }
    }
    ctx.globalAlpha = 1;
    // The pointer's row and band go under the heading, which stays whole; a total whose edge it covers is said in the box.
    this.#profileBox = null;
    this.#paintProfileMirror(ctx, state, shown, step, x0, ph, W, this.#profileHeadH(strip));
    if (!strip && COMPACT) {
      // A compact map (a phone's): no corner tools' row to stand on and 84 px across, so its two figure lines stay at the top.
      ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.fillRect(x0 + 1, 0, W - 1, 28); ctx.globalAlpha = 1;
      ctx.fillStyle = p.muted; ctx.font = bodyFont(pw < NARROW_PLOT ? 9.5 : 10); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(t('LEVEL MAX {value}', { value: figure(levelSaid) }), x0 + 4, 4); ctx.fillText(t('CUM MAX {value}', { value: figure(cumSaid) }), x0 + 4, 16);
    }
    if (!strip && !COMPACT) {
      // The heading (map-top.ts): the column's name on the tools' row, and nothing under it over the bars; the longest bar's figure under the column.
      const look = document.documentElement.dataset.frame;
      const fit = (words: string): string => fitText(w => ctx.measureText(w).width, words, W - HEAD_INSET - 4);
      ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.fillRect(x0 + 1, 0, W - 1, headBand(look, 0)); ctx.globalAlpha = 1;
      const nameSize = rowNameSize(pw < NARROW_PLOT);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = nameFont(nameSize); ctx.fillStyle = p.text;
      ctx.fillText(fit(t('Profile')), x0 + HEAD_INSET, rowNameTop(look, nameSize));
      this.#sayBarMax(ctx, x0, W, levelSaid, pw);
    }
    ctx.restore(); ctx.textBaseline = 'middle';
    const box = this.#profileBox as BesideBox | null; // set by #paintProfileMirror above
    if (box) {
      // The comparison pops up beside the profile column, pointing at it, and only while the pointer is on the column (`profileBoxFrame`).
      this.#profileBox = null;
      const frame = mirrorFrame(ctx, box.lines, h => profileBoxFrame(state, pw, ph, this.#liqHeadH, h, this.#toolsFoot()));
      this.#columnBoxes.push(c => { paintMirrorBox(c, box.lines, frame.x, box.y, frame.bounds, p, k => k === 'above' ? p.ask : k === 'below' ? p.bid : k === 'muted' ? p.muted : p.text, box.placement); });
    }
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(x0 + 0.5, 0); ctx.lineTo(x0 + 0.5, ph); ctx.stroke();
  }

  /** How far down what lies over the canvas at the plot's right end reaches: a column's card over the map starts under it (`cardsTop`). */
  /** Under the corner tools' row, which lie over what is drawn: where a box that stands by a circle begins. */
  #toolsClear(): number { return this.#toolsLive ? firstLine(document.documentElement.dataset.frame) : 0; }
  #toolsFoot(): number { return cardsTop(this.#toolsLive ? firstLine(document.documentElement.dataset.frame) : 0, this.#legendBox, this.plotW, this.plotH); }
  /** How far down the book column's heading reaches: none on a compact map's strip, two lines on its full column, the name's row elsewhere. */
  #profileHeadH(strip: boolean): number { return strip ? 0 : COMPACT ? 28 : headBand(document.documentElement.dataset.frame, 0); }

  /**
   * What the longest bar of the column at `x0`, `W` wide, holds (`value`, in the page's units), said under the column once the time axis is
   * drawn (map-top.ts `footScale`): with its unit where that fits, else without, else the figure alone. Nothing where no row holds anything.
   */
  #sayBarMax(ctx: CanvasRenderingContext2D, x0: number, W: number, value: number, pw: number): void {
    if (!(value > 0)) return;
    ctx.save(); ctx.font = bodyFont(pw < NARROW_PLOT ? 9.5 : 10);
    const text = footScale(words => ctx.measureText(words).width, [t('Max bar {value}', { value: amount(value) }), t('Max bar {value}', { value: figure(value) }), figure(value)], W - HEAD_INSET - 2);
    ctx.restore();
    if (text) this.#barMax.push({ x: x0 + HEAD_INSET, text });
  }

  /**
   * The profile column under the pointer (Karl's pick of 2026-11-20 from the hover-box proposal): the row there, its size and the two books
   * holding most of it (`depthRowLines`), read once a second while the pointer stays on it (`#heldRow`); then, with Mirror on, the band from
   * the price to the pointer and its mirror, framed and compared in one line, with how far the books' feeds reach; with Mirror off, or on the
   * price's own row (no band), how far they reach there. The band counts from the price even when the price is off screen: from a grouping that
   * holds it (`groupSpan`, as the order book does), not from the view's edge; with too many rows for one grouping it says part is outside.
   * Mirror off has no band, so the box says what rests from the price to the pointer (`depthToHere`; it stood over the column as CUM MAX until
   * 2026-12-13). `head` is how far down the column's heading reaches: a pill under it would be covered, so the box says those totals too.
   * `g` is the column's grouping in the page's units (app/units.ts), and so are the row, the band, its pills and the box's figures.
   */
  #paintProfileMirror(ctx: CanvasRenderingContext2D, state: AppState, g: Grouped, step: number, x0: number, ph: number, W: number, head: number): void {
    const hv = this.#profileHover, p = this.#palette, v = this.view, mark = state.mark.price, frame = state.levels;
    if (!hv || hv.column !== 'book' || !(mark > 0) || !frame) return;
    const at = v.pOf(hv.y, ph), hb = Math.floor(at / step) - g.bin0;
    if (hb < 0 || hb >= g.nBins) return;
    const side = at < mark ? 'bid' : 'ask', wide = W >= PROFILE_W, row = this.#heldRow(g, hb, side), lines = depthRowLines(row, step);
    let band = false;
    const b = depthBand(g, mark, hb, () => {
      const span = groupSpan(v.p0, v.p1, mark, step), spanned = span ? groupLevels(this.kernels, frame, g.ids, step, span.lo, span.hi, inCoins()) : null;
      return spanned ? spanned.coins ?? spanned : null;
    });
    if (b && !state.show.mirror) lines.push(...depthToHere(side === 'bid' ? b.below : b.above, side, b.markBin < 0 || b.markBin >= b.grid.nBins));
    if (b && state.show.mirror) {
      const G = b.grid, { above, below, loBin, hiBin } = b;
      const stats = mirrorStats(mark, mark + (b.hoverBin - b.markBin) * step, above, below, b.clipped);
      if (stats) {
        band = true; this.mirror = stats;
        const pct = percentText(stats);
        const top = v.yOf((G.bin0 + hiBin + 1) * step, ph), bottom = v.yOf((G.bin0 + loBin) * step, ph);
        // The strip has no room for the band's pills, and an edge off the screen or under the heading shows none: the box says those totals.
        dimOutside(ctx, x0, W, 0, ph, top, bottom, p.panel, 0.6);
        paintBand(ctx, p, x0, W, { y: top, color: p.ask, label: wide && top >= head ? `${figure(stats.aboveUsd)} · ${pct}` : '' }, { y: bottom, color: p.bid, label: wide && bottom >= head && bottom <= ph ? `${figure(stats.belowUsd)} · ${pct}` : '' }, { y0: head, y1: ph });
        const reach = { bid: booksReaching(frame, G.ids, mark, (G.bin0 + loBin) * step, step, 'bid'), ask: booksReaching(frame, G.ids, mark, (G.bin0 + hiBin) * step, step, 'ask'), of: G.ids.length };
        lines.push(...depthBandLines({ bid: below, ask: above, pct, reach, totals: !wide || top < head || bottom > ph, clipped: stats.clipped }));
      }
    }
    if (!band) lines.push(depthHereLine(booksReaching(frame, g.ids, mark, row.lo, step, side), g.ids.length));
    // The row the box speaks of, outlined in the column.
    const ry0 = v.yOf(row.hi, ph), ry1 = v.yOf(row.lo, ph);
    ctx.save(); ctx.globalAlpha = 0.9; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(x0 + 1.5, Math.round(ry0) - 0.5, W - 3, Math.max(2, Math.round(ry1 - ry0) + 1)); ctx.restore();
    this.#profileBox = { lines, y: hv.y, placement: side === 'ask' ? 'down' : 'up' };
  }

  /** The row read for the profile column's box, kept for `ROW_HOLD_MS` while the pointer stays on the same row of the same books. */
  #rowHeld = new Held<DepthRow>(ROW_HOLD_MS);
  /** The row at bin `i` of `g`, read again at most once a `ROW_HOLD_MS`; another row, side, zoom, set of books or units reads at once. */
  #heldRow(g: Grouped, i: number, side: 'bid' | 'ask'): DepthRow {
    return this.#rowHeld.get(`${side}|${g.bin0 + i}|${g.step}|${g.ids.join(',')}|${inCoins() ? 'coins' : 'usd'}`, performance.now(), () => depthRow(g, i, side));
  }

  /**
   * History, a map button at the column's inset under its heading's lines (`x`, a plot x; null: out of sight), and the heading band's height
   * (`liqHeading`: History and its shadow included where it shows).
   */
  #placeLiqHistory(x: number | null, heading: { historyTop: number; band: number }): void {
    const link = this.#liqHistory;
    this.#liqHeadH = heading.band;
    if (x === null) { if (!link.hidden) link.hidden = true; return; }
    const left = `${Math.round(this.#left + x + HEAD_INSET)}px`, top = `${heading.historyTop}px`;
    if (link.style.left !== left) link.style.left = left;
    if (link.style.top !== top) link.style.top = top;
    if (link.hidden) link.hidden = false;
  }

  /**
   * The button that says what the column shows and chooses it, at the top of the wide column (`x`, a plot x, `W` its width), or out of sight
   * (null). It names what is drawn: the kind, then the group where one is shown and it fits (else the group goes on a line of the heading, and
   * its tip says everything drawn); without Plus, a saved Plus choice is held back and a lock says so. Under a drawn split the columns' names
   * stand on the tools' row over their own columns (`#paintLiqSplit`), and this is the chooser alone: a settings button at the column's right
   * end, whose tip says what the split draws (Karl, 2026-12-03: as one bordered button holding every column's name, it read as a selector
   * with nothing chosen, and its hover lit all the names at once).
   */
  #placeLiqKind(x: number | null, W: number, state: AppState): void {
    const button = this.#liqKind;
    if (x === null) { if (!button.hidden) button.hidden = true; return; }
    const s = state.liqLevels, view = liveView(s), held = heldBack(s, plusOn()), room = liqRoom(W), html = document.documentElement.dataset, pair = liveSplit(s);
    // The split drawn (`drawnSplit`: under side by side without room for every column, the groups added up).
    const drawn = W >= SPLIT_COLUMN_W ? drawnSplit(state) : null, tune = !!drawn, coins = inCoins();
    // Fitted again for another frame or material too: their fonts differ (the Bevel frame's is Tahoma at 11 px), and what fits with one may
    // not with another, so the group is always on the button or a line of the heading, never cut. The units change the split's tip.
    const counted = !!this.hub.liqLevels.takesBreadthOf(drawn ? drawn.left : view);
    const sameScale = s.takesScale === 'same', fit = `${viewKey(view)}|${pairKey(pair)}|${pairKey(drawn)}|${held}|${room}|${tune}|${coins}|${sameScale}|${counted}|${html.frame ?? ''}|${html.material ?? ''}`;
    if (fit !== this.#liqKindFit && pair) {
      this.#liqKindFit = fit;
      button.classList.remove('locked');
      if (button.hidden) button.hidden = false;
      if (drawn) {
        // Drawn: a settings button (`split-tune`), its tip a line each for what the split draws, its one scale and its take profits; first,
        // where side by side has no room, what is drawn instead.
        const narrow = pairKey(drawn) !== pairKey(pair) ? [narrowFor(pair, drawn)] : [];
        const tip = [...narrow, splitTip(drawn, coins, sharedScale(drawn), sameScale, counted)].join('\n');
        button.dataset.tip = tip; button.setAttribute('aria-label', tip.replace(/\n/g, ' '));
        button.classList.add('split-tune'); button.style.maxWidth = ''; button.style.width = ''; button.replaceChildren();
        // Its levels control opens over the split's columns, its right edge on the button's (levels-control.ts `popoverPlace`).
        button.dataset.popAlign = 'end';
      } else {
        // Too narrow to draw it: the split's name ("Liq | Stops", "Everyone | +PnL") on the column's own button, and the heading says what is drawn instead.
        // On a phone's side "All three", as held upright (`#placeLiqPhone`): a member has them there unasked, and the three names were cut off.
        const tip = [pairDescription(pair, false), ...(takesBeside(pair.left) ? [takesLeftOut(sameScale)] : []), t('Press to choose what the levels show.')].join(' ');
        button.dataset.tip = tip; button.setAttribute('aria-label', tip);
        button.classList.remove('split-tune'); button.style.maxWidth = `${room}px`; button.style.width = ''; button.textContent = pair.split === 'cohorts' && isHandset() ? t('All three') : pairName(pair);
        delete button.dataset.popAlign;
      }
      this.#liqKindGroupOff = false;
    } else if (fit !== this.#liqKindFit) {
      this.#liqKindFit = fit;
      button.classList.toggle('locked', held);
      button.style.maxWidth = `${room}px`;
      const kind = kindName(curveOf(view)), group = view.group !== 'all' ? groupName(view.group) : '';
      // Everything drawn, for the tip and a screen reader: what the curve sums, the take-profit bars beside it, whose.
      const tip = held ? t('Shown: {what}. Your choice is part of Plus and comes back with it. Press to choose what the levels show.', { what: viewParts(view).join(' · ') }) + (takesBeside(view) ? ` ${takesLeftOut(sameScale)}` : '')
        : columnTip(view, levelsDescription(view), sameScale, counted);
      button.dataset.tip = tip; button.setAttribute('aria-label', tip);
      // The longest words that fit, measured once for these words and this width (a change of language rebuilds the page).
      if (button.hidden) button.hidden = false;
      button.classList.remove('split-tune'); button.style.width = '';
      delete button.dataset.popAlign;
      button.textContent = group ? `${kind} · ${group}` : kind;
      if (group && button.scrollWidth > button.clientWidth) button.textContent = kind;
      this.#liqKindGroupOff = !!group && button.textContent === kind;
    }
    // The settings button at the column's right end, the column's inset in from it; any other at the column's inset from its left.
    const at = tune ? x + W - HEAD_INSET - toolsH(html.frame) : x + HEAD_INSET;
    const left = `${Math.round(this.#left + at)}px`, top = `${TOOLS_TOP}px`;
    if (button.style.left !== left) button.style.left = left;
    if (button.style.top !== top) button.style.top = top;
    if (button.hidden) button.hidden = false;
  }

  /**
   * The liquidation column (Liquidation levels' own, between the map and the profile column): in each row what still stands of what is shown
   * (longs in the falling colour, shorts in the rising one) and a curve of everything from the price out to each price, lightly filled behind
   * the bars, which reads "this much goes if price gets here" (and the pointer reads it at its price: `#paintLiqReadout`). Take profits,
   * where shown, are dashed bars from the column's right edge (`TAKE_DASH`), never added to the rest. The heading's button names what the
   * curve adds up (it is the curve's caption); after the figures, the group where the button has no room for it, and a note that the take
   * profits are not in the curve while they are shown, without pointing at anything (2026-11-18). Until the levels are there, or in a replay, it says why
   * it is empty.
   */
  #paintLiqColumn(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#liqScale = null; this.#liqSubs = null;
    const p = this.#palette, v = this.view, src = this.hub.liqLevels, x0 = pw, W = liqColumnW(state);
    // A split chosen and drawn: two sub-columns where there is room (`#paintLiqSplit`). Where there is none the column draws what the split
    // falls back to (`narrowView`: liquidations and stops added up, or everyone's levels) and says so in its heading (`narrowNote`).
    const pair = liveSplit(state.liqLevels), drawn = drawnSplit(state);
    if (drawn) { this.#paintLiqSplit(ctx, state, pw, ph, drawn); return; }
    const set: LiqSet = pair?.split === 'kinds' ? src.setOf(narrowView(pair)) : src;
    this.#liqDrawnSet = set;
    const s = set.levels && set.state === 'ready' && !replaying() ? set.standing() : null;
    // The heading's button whenever the column is drawn (what is shown can be chosen in a replay too: the Depth pane's history follows it);
    // History while it has levels, unless the Depth pane already shows their history.
    this.#placeLiqKind(x0, W, state);
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, W, ph); ctx.clip();
    ctx.fillStyle = p.panel; ctx.fillRect(x0, 0, W, ph);
    // The take profits' curve, beside liquidations or stops (on alone they are the curve).
    const size = pw < NARROW_PLOT ? 9.5 : 10, takesCurve = set.levels?.kind !== 'takes' && src.takesState === 'ready' && !!src.takesStanding();
    ctx.font = `${size}px ui-sans-serif, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const wide = (words: string): number => ctx.measureText(words).width;
    // After the line of figures (map-top.ts), each in its role: that a split has no room (or, under the tiers' comparison lock, that a saved
    // split of traders is drawn as its left group: a quiet note), the group where the button had no room for it, that the group's orders are not
    // on the server; at most three lines each. How the take profits are drawn is the button's tip's (`columnTip`).
    const look = document.documentElement.dataset.frame;
    const notes = s ? columnNotes(set.view, pair ? false : !this.#liqKindGroupOff, set.ordersAbsent(), pair ? narrowFor(pair) : lockedNote(state.liqLevels), staleWords(set)) : [];
    const left: HeadLine[] = notes.flatMap(note => { ctx.font = roleFont(note.role, size); return wrapText(wide, note.text, liqRoom(W), 3).map(text => ({ text, role: note.role })); });
    ctx.font = bodyFont(size);
    // The one line of figures: the take profits weighed against the levels while their curve is drawn (its row kept while it says nothing, so
    // the notes and History under it never move). LEVEL MAX, CUM MAX and TP MAX stood over it until 2026-12-13 and hid the profile.
    const figureRows = s && takesCurve ? 1 : 0;
    const history = !!s && !levelsHistoryShown(state, isPhone()), heading = liqHeading(look, figureRows + left.length, history);
    this.#placeLiqHistory(history ? x0 : null, heading);
    if (!s) {
      const why = replaying() ? t('Liquidation levels show the live market only.') : liqWhy(set, set.asOfs().liq) || t('Liquidation levels are loading.');
      // The reason, word-wrapped to the column's width, from the first line under the heading's button.
      ctx.fillStyle = p.muted;
      let line = '', y = heading.first;
      for (const word of why.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && wide(next) > liqRoom(W)) { ctx.fillText(line, x0 + HEAD_INSET, y); y += HEAD_PITCH; line = word; } else line = next;
      }
      if (line) ctx.fillText(fitText(wide, line, liqRoom(W)), x0 + HEAD_INSET, y);
      ctx.restore();
      ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(x0 + 0.5, 0); ctx.lineTo(x0 + 0.5, ph); ctx.stroke();
      return;
    }
    const step = niceStep(v.p1 - v.p0, ph / 3), price = this.#liqPrice(state);
    const prof = liqProfile(s, step, v.p0, v.p1, price);
    // The take profits, a dashed curve over the levels' profile on a scale of their own (Karl, 2026-11-30: as the phone's Liq tab draws them;
    // on the levels' scale they were a sliver, a quarter of the liquidations' dollars), never added to the levels nor setting the bars' scale.
    const ts = takesCurve ? src.takesStanding() : null, tprof = ts ? liqProfile(ts, step, v.p0, v.p1, price) : null;
    // The bars on the steady ruler (liq-math.ts; Karl's pick of 2026-12-09): a full-width bar stands for the largest row within half a view of
    // the view, over four fifths, so nothing looks cut off and a pan moves no bar; or under Fit view (`barLength`) the largest row in view over
    // four fifths.
    // How many traders wait at each price, a strip at the column's left edge with the bars and curves beside it (take-breadth.ts).
    const counts = this.#takeCounts(set.view, set.levels?.kind === 'takes' ? s : ts), inset = counts ? BREADTH_W + BREADTH_GAP : 0, bx = x0 + inset;
    const fit = state.liqLevels.barLength === 'fit', width = W - 6 - inset;
    const ruler = fit ? fitScale(prof.maxLevel) : steadyScale(rulerMax(s, step, v.p0, v.p1), prof.maxLevel);
    // The take profits' curve on a scale of its own (Karl, 2026-12-09: on the levels' scale its bumps, where take profits gather, were too small
    // to see), or on the levels' dollar scale where chosen (`takesScale` 'same'): one scale for both curves, as long as the longer of them.
    const ownTakes = state.liqLevels.takesScale !== 'same', levelCum = Math.max(prof.maxCum, 1), takeCum = tprof ? Math.max(tprof.maxCum, 1) : 1;
    const maxCum = tprof && !ownTakes ? Math.max(levelCum, takeCum) : levelCum, maxTake = tprof && !ownTakes ? maxCum : takeCum;
    // The cumulative curves, as CoinMarketCap's liquidation map draws them turned
    // upright: lightly filled behind the rows' bars, their edge drawn over them, so "this much goes if price gets here" reads at every price.
    const curves = liqCurves(prof, price), xOf = (q: CurvePoint): number => bx + Math.min(1, q.usd / maxCum) * width;
    // Take profits on alone are the curve: dashed, never filled, the buys below the price in the rising colour and the sells above in the falling one.
    const alone = set.levels?.kind === 'takes', below = alone ? p.candleUp : p.candleDown, above = alone ? p.candleDown : p.candleUp;
    const sides = ([[curves.long, below], [curves.short, above]] as const).filter(([pts]) => pts.length > 1);
    // Liquidations and stops added up are told apart (Karl's pick, 2026-12-09): the liquidations' bars solid and their curve filled, the stops'
    // part of each bar pale and outlined and their part of the curve a pale band outside the liquidations'.
    const parts = set.levels?.kind === 'both' ? set.partStandings() : null, liqProf = parts ? liqProfile(parts.liq, step, v.p0, v.p1, price) : null;
    if (!alone) paintCurveFills(ctx, curves, liqProf ? liqCurves(liqProf, price) : null, { long: below, short: above }, xOf, bx, q => v.yOf(q, ph));
    for (let r = 0; r < prof.long.length; r++) {
      const lo = (prof.row0 + r) * step, y1 = v.yOf(lo, ph), y0 = v.yOf(lo + step, ph);
      if (y1 < 0 || y0 > ph) continue;
      const hgt = Math.max(1, y1 - y0 - 0.5), long = prof.long[r]!, short = prof.short[r]!;
      if (alone) {
        // Their bars dashed as beside the others, but from the left edge, where the levels' bars stand.
        for (const [value, color] of [[long, below], [short, above]] as const) {
          if (!(value > 0)) continue;
          ctx.globalAlpha = 0.95; ctx.strokeStyle = color; ctx.lineWidth = hgt; ctx.setLineDash(TAKE_DASH as number[]); ctx.lineDashOffset = 0;
          ctx.beginPath(); ctx.moveTo(bx, y0 + hgt / 2); ctx.lineTo(bx + Math.max(3, value / ruler * width), y0 + hgt / 2); ctx.stroke(); ctx.setLineDash([]);
        }
      } else {
        if (long > 0) paintKindBar(ctx, bx, y0, Math.max(1, long / ruler * width), hgt, p.candleDown, liqProf ? (liqProf.long[r] ?? 0) / long : 1);
        if (short > 0) paintKindBar(ctx, bx, y0, Math.max(1, short / ruler * width), hgt, p.candleUp, liqProf ? (liqProf.short[r] ?? 0) / short : 1);
      }
    }
    ctx.globalAlpha = 0.95; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
    if (alone) ctx.setLineDash(TAKE_DASH as number[]);
    for (const [pts, color] of sides) {
      ctx.beginPath(); ctx.moveTo(xOf(pts[0]!), v.yOf(pts[0]!.p, ph));
      for (const q of pts) ctx.lineTo(xOf(q), v.yOf(q.p, ph));
      ctx.strokeStyle = color; ctx.stroke();
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.lineWidth = 1; ctx.lineJoin = 'miter';
    if (liqProf) paintInnerCurves(ctx, liqCurves(liqProf, price), xOf, q => v.yOf(q, ph), p.candleDown, p.candleUp);
    if (tprof) this.#paintTakeCurve(ctx, tprof, price, bx, width, maxTake, ph, ownTakes ? 0.94 : 1);
    if (counts) this.#paintTakeCounts(ctx, counts, breadthMax(counts.b, counts.s, v.p0, v.p1), x0, ph, alone ? prof : tprof, usd => xOf({ p: 0, usd: alone ? usd : usd / Math.max(1, maxTake) * maxCum * (ownTakes ? 0.94 : 1) }));
    // What the curves leave out above and below the view, at their ends.
    this.#beyondSaid = { above: false, below: false };
    this.#paintBeyond(ctx, s, price, x0, W, ph, alone ? p.candleDown : p.candleUp, alone ? p.candleUp : p.candleDown);
    // The pointer's layer reads the curve where the pointer is (`#paintLiqReadout`), on this scale.
    this.#liqScale = { x0, width, maxCum, W, takes: tprof ? ts : null, inset };
    // The pointer's row and band go under the heading, which stays whole; a total whose edge it covers is said in the card.
    this.#profileBox = null;
    if (!this.#paintTakeCircle(ctx, set, price, x0, ph, W)) this.#paintLiqColumnMirror(ctx, state, s, price, x0, ph, W, set, ts, counts);
    ctx.font = bodyFont(size); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    // What the longest bar holds, under the column (app/units.ts): in coins read from the same row in coins; the bars stay laid out by the dollars.
    this.#sayBarMax(ctx, x0, W, inCoins() ? profileMaxima(prof, liqProfile(standingSaid(s, true), step, v.p0, v.p1, price)).level : prof.maxLevel, pw);
    // The heading: its button (a page element), the take profits weighed against the levels on the line every column's figures start on, then
    // the notes (whose; a warning), then History (a page element).
    ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.fillRect(x0 + 1, 0, W - 1, this.#liqHeadH); ctx.globalAlpha = 1;
    ctx.fillStyle = p.muted;
    if (tprof && ts) {
      // What the view holds of each, both sides, in the page's units: the leading side named first (`takesRatioWords`).
      const coins = inCoins(), ratio = takesRatioWords(standingBetween(standingSaid(s, coins), v.p0, v.p1), standingBetween(standingSaid(ts, coins), v.p0, v.p1));
      if (ratio) ctx.fillText(fitText(wide, ratio, liqRoom(W)), x0 + HEAD_INSET, heading.first);
    }
    const inks = this.#inks();
    left.forEach((note, n) => { ctx.font = roleFont(note.role, size); ctx.fillStyle = roleInk(note.role, inks); ctx.fillText(note.text, x0 + HEAD_INSET, heading.first + HEAD_PITCH * (figureRows + n)); });
    ctx.font = bodyFont(size);
    ctx.restore(); ctx.textBaseline = 'middle';
    const box = this.#profileBox as BesideBox | null; // set by #paintLiqColumnMirror or #paintTakeCircle above
    if (box) {
      this.#profileBox = null;
      const frame = mirrorFrame(ctx, box.lines, h => liqSubBoxFrame(0, x0, pw, ph, this.#liqHeadH, h, this.#toolsFoot())); // as a split's left one
      this.#columnBoxes.push(c => { paintColumnBox(c, box, frame, p, k => k === 'above' ? (alone ? p.candleDown : p.candleUp) : k === 'below' ? (alone ? p.candleUp : p.candleDown) : k === 'buy' ? p.candleUp : k === 'sell' ? p.candleDown : k === 'muted' ? p.muted : p.text); });
    }
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(x0 + 0.5, 0); ctx.lineTo(x0 + 0.5, ph); ctx.stroke();
  }

  /**
   * The liquidation column split in two (Plus, 2026-11-19; `liqSplitDrawn`): liquidations beside stops of the chosen traders, on one dollar
   * scale (a bar compares across the divider); everyone's levels beside the profitable traders', each on its own (everyone's are larger); or
   * the profitable traders' beside everyone else's (2026-11-27), on one dollar scale, the left column a set of its own (`leftSet`: the
   * source draws everyone's as its one series) and each column with its own take profits (`ownTakes`). Each sub-column draws as the column does (`#paintLiqSub`): what still stands of each row and the curve from the price out, under
   * its take profits weighed against its levels (`splitHeadsOf`), its longest bar's figure under it (`#sayBarMax`), under its title on the tools' row (`columnTitles`; the settings button that
   * chooses stands at the column's right end: `#placeLiqKind`). Whether the columns share one scale, and how the take profits are drawn, the
   * button's tip says (`splitTip`; lines under the figures until 2026-12-03). The take profits go with the left column, dashed bars from its
   * right edge, as they go with the left set everywhere. A sub-column with nothing to draw says why under the heading. A line after the figures
   * says whose levels the columns are, or what they add up, then any warning.
   */
  #paintLiqSplit(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number, pair: LiqPair): void {
    const p = this.#palette, v = this.view, src = this.hub.liqLevels, x0 = pw, W = splitWidth(pair), live = !replaying();
    this.#placeLiqKind(x0, W, state);
    this.#liqDrawnSet = null;
    // Each column's set, left to right: the left one the source's own (or the left column's own set: `leftSet`), a middle one a set of its
    // own (the +PnL traders' under Everyone | +PnL | −PnL), the right one the source's right column.
    const { cols, sets, stands, tss } = this.#splitColumns(pair), n = cols.length;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, W, ph); ctx.clip();
    ctx.fillStyle = p.panel; ctx.fillRect(x0, 0, W, ph);
    const size = pw < NARROW_PLOT ? 9.5 : 10, takesShown = tss.some(ts => !!ts);
    ctx.font = `${size}px ui-sans-serif, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const wide = (words: string): number => ctx.measureText(words).width;
    const subs = subColumnsOf(x0, W, n), subRoom = (sub: Sub): number => sub.w - HEAD_INSET - 4, look = document.documentElement.dataset.frame;
    // After the figures and the words across, each in its role: whose levels both columns are (liquidations beside stops of the +PnL traders)
    // or what both add up (everyone beside the +PnL traders), that the take profits are not in the curve, and that the +PnL traders' orders are
    // not on the server.
    // Each group whose orders are not on the server, once (the +PnL traders' order file missing takes both cohorts' stops and take profits); and,
    // under a split of traders, the columns standing on another snapshot than the newest (everyone's file a snapshot ahead of the +PnL and −PnL
    // traders' pair: the columns do not add up then, and say so; Sol, review 2026-11-27).
    const held = sets.filter((set): set is LiqSet => !!set);
    const absent = [...new Set(held.filter(set => set.ordersAbsent()).map(set => set.view.group))];
    const stale = staleOfAll(held.filter(set => !!set.levels && set.state === 'ready'));
    const gap = traderSplit(pair.split) ? snapshotGap(held) : '';
    // How the take profits are drawn is said in the control's tip (`splitTip`), not here (2026-12-03).
    // Drawn in place of side by side, which has no room here (the groups added up: `drawnSplit`), said first (2026-12-03).
    const chosen = liveSplit(state.liqLevels), narrow: HeadLine[] = chosen && pairKey(chosen) !== pairKey(pair) ? [{ text: narrowFor(chosen, pair), role: 'note' }] : [];
    const notes: HeadLine[] = [...narrow, ...splitNotes(pair, absent, stale, gap)].flatMap(note => { ctx.font = roleFont(note.role, size); return wrapText(wide, note.text, liqRoom(W), 3).map(text => ({ text, role: note.role })); });
    ctx.font = bodyFont(size);
    // The profiles, and the scales they are drawn on: one shared (liquidations beside stops), or one each.
    const step = niceStep(v.p1 - v.p0, ph / 3), price = this.#liqPrice(state);
    const profs = stands.map(st => st ? liqProfile(st, step, v.p0, v.p1, price) : null);
    const tprofs = tss.map(ts => ts ? liqProfile(ts, step, v.p0, v.p1, price) : null);
    // The columns that share a scale (`scaleRuns`: all of them, each its own, or under side by side each group's two).
    const runs = scaleRuns(pair), own = ownScalesOf(profs), none: SubScale = { maxLevel: 0, maxCum: 0 };
    // Each column's bars on the steady ruler (liq-math.ts): its largest row within half a view of the view over four fifths, shared along its
    // run; and, where chosen (`takesScale` 'same'), its take profits' curve on the levels' dollar scale, the run's longest of either curve.
    const ownTakes = state.liqLevels.takesScale !== 'same', fit = state.liqLevels.barLength === 'fit';
    const ruled = own.map((sc, i): SubScale => {
      const st = stands[i] ?? null;
      if (!sc || !st) return none;
      return { maxLevel: fit ? sc.maxLevel : Math.max(rulerMax(st, step, v.p0, v.p1), sc.maxLevel), maxCum: Math.max(sc.maxCum, ownTakes ? 0 : tprofs[i]?.maxCum ?? 0) };
    });
    const scales = scalesOfRuns(ruled, runs).map(sc => ({ maxLevel: steadyScale(sc.maxLevel, 0), maxCum: sc.maxCum }));
    // The take profits' own scale where chosen (Karl, 2026-11-30): one across the columns where they share a dollar scale, as the phone's Liq
    // tab draws them (`maxTake`: a group with fewer take profits reads smaller), else each column's own. On the levels' scale: the column's.
    const runOf = (i: number): readonly number[] => runs.find(run => run.includes(i)) ?? [i];
    const takeMax = (i: number): number => ownTakes ? Math.max(1, ...runOf(i).map(j => tprofs[j]?.maxCum ?? 0)) : scales[i]!.maxCum;
    // Each sub-column's own longest bar, said under it as it prints (app/units.ts): in coins what that row holds, read from its rows in coins;
    // the bars and curves are laid out by the dollars.
    const coins = inCoins();
    subs.forEach((sub, i) => {
      const prof = profs[i] ?? null, st = stands[i] ?? null;
      if (prof && st) this.#sayBarMax(ctx, sub.x0, sub.w, coins ? profileMaxima(prof, liqProfile(standingSaid(st, true), step, v.p0, v.p1, price)).level : prof.maxLevel, pw);
    });
    // Under its name, its take profits weighed against its own levels over the view (`takesRatioWords`), where it has both: the one line over the
    // profiles since 2026-12-13, its row kept while take profits show so that panning never moves the notes and History under it.
    const weighed = (i: number): string[] | null => {
      const st = stands[i] ?? null, ts = tss[i] ?? null;
      if (!st) return null;
      const ratio = ts && tprofs[i] ? takesRatioWords(standingBetween(standingSaid(st, coins), v.p0, v.p1), standingBetween(standingSaid(ts, coins), v.p0, v.p1)) : '';
      return ratio ? [ratio] : [];
    };
    // One scale or each its own is said in the control's tip and the levels control's live line (`oneScaleWords`), no longer across here.
    const heads = splitHeadsOf(wide, { lines: subs.map((_, i) => weighed(i)), across: null, subRoom: subRoom(subs[0]!), wholeRoom: liqRoom(W) });
    const ownRows = Math.max(heads.rows, takesShown ? 1 : 0);
    const history = !!stands[0] && !levelsHistoryShown(state, isPhone()), heading = liqHeading(look, ownRows + notes.length, history);
    this.#placeLiqHistory(history ? x0 : null, heading);
    // Each sub-column's bars and curve, or why it has none.
    // How many traders wait at each price beside each column that draws its take profits, on one scale where those share theirs (`takeMax`).
    const counts = cols.map((col, i) => stands[i] && tss[i] ? this.#takeCounts(col, tss[i]!) : null), most = counts.map(c => c ? breadthMax(c.b, c.s, v.p0, v.p1) : 1);
    const drawn: { x0: number; W: number; width: number; maxCum: number; set: LiqSet; takes: LiqStanding | null; inset: number }[] = [];
    subs.forEach((sub, i) => {
      const prof = profs[i] ?? null, set = sets[i] ?? null, scale = scales[i]!;
      if (prof && set) { this.#paintLiqSub(ctx, prof, tprofs[i] ?? null, sub, scale, step, price, ph, takeMax(i), ownTakes ? 0.94 : 1, set.levels?.kind === 'both' ? set.partStandings() : null, stands[i] ?? null, counts[i] ?? null, Math.max(...runOf(i).map(j => most[j] ?? 1))); const inset = counts[i] ? BREADTH_W + BREADTH_GAP : 0; drawn.push({ x0: sub.x0, W: sub.w, width: sub.w - 6 - inset, maxCum: scale.maxCum, set, takes: tprofs[i] ? tss[i] ?? null : null, inset }); return; }
      const why = !live ? t('Liquidation levels show the live market only.') : (set ? liqWhy(set, set.asOfs().liq) : '') || t('Liquidation levels are loading.');
      // Under the heading band (`#liqHeadH`, History's row included), which is painted over the rows at 0.9: the first lines were
      // drawn under it and veiled until 2026-11-21.
      const from = this.#liqHeadH;
      ctx.globalAlpha = 1; ctx.fillStyle = p.muted;
      wrapText(wide, why, subRoom(sub), whyLines(ph, from)).forEach((line, n) => ctx.fillText(line, sub.x0 + HEAD_INSET, from + 4 + 12 * n));
    });
    this.#liqSubs = drawn;
    // The dividers, then the heading band over the rows: the button (a page element, each sub-column's name over its own), each column's own
    // line on the line every column's figures start on, then the notes.
    // Under side by side of several groups the divider inside a group's pair is lighter than the one between groups (2026-12-03).
    const apart = pairApart(pair), inPair = (i: number): boolean => apart && cols[i - 1]?.group === cols[i]!.group;
    ctx.strokeStyle = p.line; ctx.lineWidth = 1;
    for (const faint of [false, true]) {
      ctx.globalAlpha = faint ? 0.4 : 1; ctx.beginPath();
      subs.forEach((sub, i) => { if (i > 0 && inPair(i) === faint) { ctx.moveTo(sub.x0 + 0.5, 0); ctx.lineTo(sub.x0 + 0.5, ph); } });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Mirror on the sub-column under the pointer, its band and box on that column's set: under the heading, which stays whole.
    this.#profileBox = null;
    const hv = this.#profileHover, at = hv?.x !== undefined ? subIndexAt(hv.x, x0, W, n) : 0, ms = stands[at] ?? null, mset = sets[at] ?? null, atSub = subs[at]!;
    if (ms && mset && !this.#paintTakeCircle(ctx, mset, price, atSub.x0, ph, atSub.w)) this.#paintLiqColumnMirror(ctx, state, ms, price, atSub.x0, ph, atSub.w, mset, tss[at] ?? null, counts[at] ?? null);
    ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.fillRect(x0 + 1, 0, W - 1, this.#liqHeadH); ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const top = heading.first;
    subs.forEach((sub, i) => {
      const h = heads.subs[i]!;
      ctx.font = bodyFont(size); ctx.fillStyle = p.muted;
      h.own.forEach((line, n) => ctx.fillText(line, sub.x0 + HEAD_INSET, top + HEAD_PITCH * n));
    });
    // Each column's title on the tools' row over its own column, as Profile's stands over its column (map-top.ts), the last one clear of the
    // settings button at the column's right end (`#placeLiqKind`).
    // A title with no room gives way to its short form (a kind's short name), then to "…". Under side by side each group is named once, over
    // its pair (`apartTitles`).
    const nameSize = rowNameSize(pw < NARROW_PLOT), titles = apart ? apartTitles(cols) : columnTitles(cols), shorts = apart ? apartTitles(cols, true) : columnTitles(cols, true), tuneRoom = toolsH(look) + 6;
    ctx.globalAlpha = 1; ctx.font = nameFont(nameSize); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = p.text;
    subs.forEach((sub, i) => {
      const room = sub.w - HEAD_INSET - 4 - (i === n - 1 ? tuneRoom : 0), title = titles[i]!;
      ctx.fillText(wide(title) <= room ? title : fitText(wide, shorts[i]!, room), sub.x0 + HEAD_INSET, rowNameTop(look, nameSize));
    });
    // The words across both columns.
    const below = top + HEAD_PITCH * (heads.rows - heads.across.length);
    ctx.globalAlpha = 1; ctx.font = bodyFont(size); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = p.muted;
    heads.across.forEach((line, n) => ctx.fillText(line, x0 + HEAD_INSET, below + HEAD_PITCH * n));
    const inks = this.#inks();
    notes.forEach((note, n) => { ctx.font = roleFont(note.role, size); ctx.fillStyle = roleInk(note.role, inks); ctx.fillText(note.text, x0 + HEAD_INSET, top + HEAD_PITCH * (ownRows + n)); });
    ctx.restore(); ctx.textBaseline = 'middle';
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(x0 + 0.5, 0); ctx.lineTo(x0 + 0.5, ph); ctx.stroke();
    // The right sub-column's box stands over the left one and the map's edge: drawn last, on the pointer's layer (`#columnBoxes`).
    const box = this.#profileBox as BesideBox | null; // set by #paintLiqColumnMirror or #paintTakeCircle above
    if (box) {
      this.#profileBox = null;
      const frame = mirrorFrame(ctx, box.lines, h => liqSubBoxFrame(at, atSub.x0, pw, ph, this.#liqHeadH, h, this.#toolsFoot()));
      this.#columnBoxes.push(c => { paintColumnBox(c, box, frame, p, k => k === 'above' ? p.candleUp : k === 'below' ? p.candleDown : k === 'buy' ? p.candleUp : k === 'sell' ? p.candleDown : k === 'muted' ? p.muted : p.text); });
    }
  }

  /**
   * A split column's sets, left to right (the left one the source's own, or the left column's own set: `leftSet`; a middle one a set of its own,
   * the +PnL traders' under Everyone | +PnL | −PnL; the right one the source's right column), what stands of each (live only), and the take
   * profits drawn beside each column's curve: the left one's, the source's own; or each column's own (the traders split by their PnL:
   * `ownTakes`). One reading for the column's drawing (`#paintLiqSplit`) and the map's lane of take profits (`#takesInColumn`).
   */
  #splitColumns(pair: LiqPair): { cols: LiqView[]; sets: (LiqSet | null)[]; stands: (LiqStanding | null)[]; tss: (LiqStanding | null)[] } {
    const src = this.hub.liqLevels, live = !replaying(), cols = pairColumns(pair);
    // Each column's set by its view (2026-12-03, under side by side every column a set of its own): the source's own where it is the source's
    // one series (the left column's: `leftSet`), its right column's, else a set of its own (`setOf`).
    const own = viewKey(src.view), right = src.right, rightKey = right ? viewKey(right.view) : null;
    const sets: (LiqSet | null)[] = cols.map(col => { const key = viewKey(col); return key === own ? src : key === rightKey ? right : src.setOf(col); });
    const stands = sets.map(set => set && set.levels && set.state === 'ready' && live ? set.standing() : null);
    const tss = cols.map((col, i) => !stands[i] ? null : ownTakes(pair) ? (src.takesStateOf(col) === 'ready' ? src.takesStandingOf(col) : null)
      : i === 0 && src.takesState === 'ready' ? src.takesStanding() : null);
    return { cols, sets, stands, tss };
  }

  /**
   * Whether the liquidation column draws the take profits' curve this frame (`#paintLiqColumn`, `#paintLiqSplit`): then the map's lane of take
   * profits stands down unless `takesLane` asks for it (Karl, 2026-11-30: "by default deactivate the take profit visualization and instead
   * overlay them on the profiles"). Where the column draws none (switched off, a compact map, a replay, levels not ready, take profits alone, which
   * are the curve, a group whose orders are missing or still loading) the lane stays, so the take profits always show somewhere. Read before
   * the stripe is painted, which comes first in a frame, from what the column will draw.
   */
  #takesInColumn(state: AppState): boolean {
    if (!liqColumnW(state) || replaying()) return false;
    const src = this.hub.liqLevels, pair = liveSplit(state.liqLevels), drawn = drawnSplit(state);
    if (drawn) return this.#splitColumns(drawn).tss.some(ts => !!ts);
    const set: LiqSet = pair?.split === 'kinds' ? src.setOf(narrowView(pair)) : src;
    return !!set.levels && set.state === 'ready' && set.levels.kind !== 'takes' && src.takesState === 'ready' && !!src.takesStanding();
  }

  /**
   * One sub-column of a split (`sub`), as the column draws its rows (`#paintLiqColumn`): the curves of what goes from the price out, lightly
   * filled behind the bars and edged over them; the bars of what still stands, longs in the falling colour and shorts in the rising one; and
   * the take profits (`tprof`: the left column's, or each column's own under the traders split by their PnL), their dashed curve on `takeMax`
   * (`#paintTakeCurve`), never in the levels' curve. Never take profits on alone: a split always has liquidations or stops to draw.
   */
  #paintLiqSub(ctx: CanvasRenderingContext2D, prof: ReturnType<typeof liqProfile>, tprof: ReturnType<typeof liqProfile> | null, sub: Sub, scale: SubScale, step: number, price: number, ph: number, takeMax = 1, takeShare = 0.94, parts: LiqParts | null = null, standing: LiqStanding | null = null, counts: TakeCounts | null = null, most = 1): void {
    // The strip of traders at its left edge (take-breadth.ts), the bars and curves beside it.
    const inset = counts ? BREADTH_W + BREADTH_GAP : 0, p = this.#palette, v = this.view, x0 = sub.x0 + inset, width = sub.w - 6 - inset, maxLevel = scale.maxLevel, maxCum = scale.maxCum;
    const curves = liqCurves(prof, price), xOf = (q: CurvePoint): number => x0 + Math.min(1, q.usd / maxCum) * width;
    const sides = ([[curves.long, p.candleDown], [curves.short, p.candleUp]] as const).filter(([pts]) => pts.length > 1);
    // Liquidations and stops added up told apart, as the column does (`parts`).
    const liqProf = parts ? liqProfile(parts.liq, step, v.p0, v.p1, price) : null;
    const inner = liqProf && liqProf.long.length === prof.long.length ? liqProf : null;
    paintCurveFills(ctx, curves, inner ? liqCurves(inner, price) : null, { long: p.candleDown, short: p.candleUp }, xOf, x0, q => v.yOf(q, ph));
    for (let r = 0; r < prof.long.length; r++) {
      const lo = (prof.row0 + r) * step, y1 = v.yOf(lo, ph), y0 = v.yOf(lo + step, ph);
      if (y1 < 0 || y0 > ph) continue;
      const hgt = Math.max(1, y1 - y0 - 0.5), long = prof.long[r]!, short = prof.short[r]!;
      if (long > 0) paintKindBar(ctx, x0, y0, Math.max(1, long / maxLevel * width), hgt, p.candleDown, inner ? (inner.long[r] ?? 0) / long : 1);
      if (short > 0) paintKindBar(ctx, x0, y0, Math.max(1, short / maxLevel * width), hgt, p.candleUp, inner ? (inner.short[r] ?? 0) / short : 1);
    }
    ctx.globalAlpha = 0.95; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
    for (const [pts, color] of sides) {
      ctx.beginPath(); ctx.moveTo(xOf(pts[0]!), v.yOf(pts[0]!.p, ph));
      for (const q of pts) ctx.lineTo(xOf(q), v.yOf(q.p, ph));
      ctx.strokeStyle = color; ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.lineWidth = 1; ctx.lineJoin = 'miter';
    if (inner) paintInnerCurves(ctx, liqCurves(inner, price), xOf, q => v.yOf(q, ph), p.candleDown, p.candleUp);
    if (tprof) this.#paintTakeCurve(ctx, tprof, price, x0, width, takeMax, ph, takeShare);
    if (counts && tprof) this.#paintTakeCounts(ctx, counts, most, sub.x0, ph, tprof, usd => x0 + Math.min(1, usd / Math.max(1, takeMax)) * width * takeShare);
    if (standing) this.#paintBeyond(ctx, standing, price, sub.x0, sub.w, ph, p.candleUp, p.candleDown);
  }

  /** How many traders wait at each price of the take profits a view draws (`standing`: what is left of them), or null where the file does not say. */
  #takeCounts(view: LiqView, standing: LiqStanding | null): TakeCounts | null {
    const b = standing ? this.hub.liqLevels.takesBreadthOf(view) : null;
    return b && standing ? { b, s: standing } : null;
  }

  /** The strip of traders at a column's left edge (`x0`), and a circle on every step of the take profits' curve (`prof`, across by `xOf`) that one trader makes. */
  #paintTakeCounts(ctx: CanvasRenderingContext2D, c: TakeCounts, most: number, x0: number, ph: number, prof: ReturnType<typeof liqProfile> | null, xOf: (usd: number) => number): void {
    const p = this.#palette, v = this.view, color = { long: p.candleUp, short: p.candleDown }, yOf = (q: number): number => v.yOf(q, ph);
    paintBreadth(ctx, breadthBars(c.b, c.s, v.p0, v.p1), c.b.step, most, x0, yOf, color, p.line, ph);
    if (!prof) return;
    const steps = oneTraderSteps(c.b, c.s, prof);
    paintOneTrader(ctx, steps, xOf, yOf, color, p.panel);
    for (const mark of steps) this.#takeCircles.push({ x: xOf(mark.usd), y: yOf(mark.p), from: xOf(mark.usd - mark.tall / 2), to: xOf(mark.usd + mark.tall / 2), step: prof.step, counts: c, mark });
  }

  /** The circle under the pointer on the liquidation column, the nearest one in reach (none under the heading, which covers them), or null. */
  #takeCircleAt(): TakeCircle | null {
    const hv = this.#profileHover;
    if (hv?.column !== 'liq' || hv.x === undefined) return null;
    let on: TakeCircle | null = null, least = this.#pin ? CIRCLE_REACH_TOUCH : CIRCLE_REACH;
    for (const c of this.#takeCircles) { const d = Math.hypot(c.x - hv.x, c.y - hv.y); if (d <= least && c.y > this.#liqHeadH) { least = d; on = c; } }
    return on;
  }

  /**
   * The circle pointed at, with Mirror or without (take-circle.ts): its band of prices lit, its step whole, and a card of its own, joined to it, in place
   * of the one any other price there has. False where the pointer is on none, and the column answers as ever.
   */
  #paintTakeCircle(ctx: CanvasRenderingContext2D, set: LiqSet, price: number, x0: number, ph: number, W: number): boolean {
    const c = this.#takeCircleAt(), f = c ? oneTraderIn(c.counts.b, c.counts.s, c.mark.side, c.mark.band) : null;
    if (!c || !f) return false;
    const p = this.#palette, v = this.view, color = circleColor(c.mark.side, p), y = (q: number): number => v.yOf(q, ph), out = c.mark.side === 'long' ? -1 : 1, half = c.step / 2;
    dimOutside(ctx, x0, W, 0, ph, y(f.hi), y(f.lo), p.panel, 0.55);
    paintCircleLit(ctx, c.x, c.y, [c.from, y(c.mark.p - out * half), c.to, y(c.mark.p + out * half)], color, p.panel);
    // In coins at the price of their largest order, so that the parts add up.
    const said = (usd: number): number => inCoins() ? usd / f.at : usd, bin = (set.levels?.step ?? 0) / 2;
    this.#profileBox = { lines: oneTraderLines({ side: c.mark.side, lo: f.lo, hi: f.hi, all: said(f.all), top: said(f.top), from: f.at - bin, to: f.at + bin, price }), y: c.y, placement: 'center', to: { x: c.x, color } };
    return true;
  }

  /** Whether the column drawn last says what stands above and below the view (`#paintBeyond`): the Mirror band's pills keep clear of those lines. */
  #beyondSaid = { above: false, below: false };
  /**
   * What a column's running totals leave out (liq-levels.ts `beyondView`; Karl's pick of 2026-12-09): the shorts above the view under the
   * heading band, the longs below it at the foot, each the amount in the page's units and its share of all its side's levels, on a plate in
   * its side's colour (`above` for the shorts, `below` for the longs). A side with nothing beyond the view, or under 2 % of its side, says
   * nothing.
   */
  #paintBeyond(ctx: CanvasRenderingContext2D, s: LiqStanding, price: number, x0: number, W: number, ph: number, above: string, below: string): void {
    const v = this.view, b = beyondView(standingSaid(s, inCoins()), price, v.p0, v.p1), room = liqRoom(W);
    if (!b.long && !b.short) return;
    ctx.save(); ctx.font = bodyFont(10); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    const wide = (words: string): number => ctx.measureText(words).width;
    const said = (part: { amount: number; share: number }): { value: string; share: string } => ({ value: figure(part.amount), share: String(Math.round(part.share * 100)) });
    for (const [part, y, color, upper] of [[b.short, this.#liqHeadH + 3, above, true], [b.long, ph - 16, below, false]] as const) {
      if (!part || y < 0 || y + 13 > ph) continue;
      // The share goes first where the words do not fit (a sub-column of a split), so the amount is never cut.
      const full = upper ? t('{value} more above ({share}%)', said(part)) : t('{value} more below ({share}%)', said(part));
      const text = fitText(wide, wide(full) <= room ? full : upper ? t('{value} more above', said(part)) : t('{value} more below', said(part)), room), w = wide(text);
      ctx.globalAlpha = 0.86; ctx.fillStyle = this.#palette.panel; ctx.fillRect(x0 + HEAD_INSET - 3, y - 1, w + 6, 14);
      ctx.globalAlpha = 1; ctx.fillStyle = color; ctx.fillText(text, x0 + HEAD_INSET, y + 1);
      this.#beyondSaid[upper ? 'above' : 'below'] = true;
    }
    ctx.restore();
  }

  /**
   * The take profits' curve laid over a column's profile (Karl, 2026-11-30: "overlay it on top of the existing profiles", as the phone's Liq tab
   * draws them): what would be filled on the way from the price out to each price, dashed and never filled, from the same edge as the levels'
   * curve, on `maxTake`: their own scale (its longest point 94 % of the width, so its end never lies on the levels' longest; Karl, 2026-12-09:
   * their bumps are what people read), or where chosen (`takesScale` 'same') the levels' own dollar scale (`share` 1, so a price where the take
   * profits outweigh the levels reads so), the buys below the price (the shorts' take profits) in the rising colour and the sells above (the
   * longs') in the falling one.
   */
  #paintTakeCurve(ctx: CanvasRenderingContext2D, tprof: ReturnType<typeof liqProfile>, price: number, x0: number, width: number, maxTake: number, ph: number, share = 0.94): void {
    const p = this.#palette, v = this.view, curves = liqCurves(tprof, price), xOf = (q: CurvePoint): number => x0 + Math.min(1, q.usd / Math.max(1, maxTake)) * width * share;
    ctx.save(); ctx.globalAlpha = 0.95; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.setLineDash(TAKE_DASH as number[]); ctx.lineDashOffset = 0;
    for (const [pts, color] of [[curves.long, p.candleUp], [curves.short, p.candleDown]] as const) {
      if (pts.length < 2) continue;
      ctx.beginPath(); ctx.moveTo(xOf(pts[0]!), v.yOf(pts[0]!.p, ph));
      for (const q of pts) ctx.lineTo(xOf(q), v.yOf(q.p, ph));
      ctx.strokeStyle = color; ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * The seam between the liquidation column and the profile column, pointed at: the book against the liquidations from the price out to the
   * pointer and its mirror, as one band across both columns, and a box that weighs them (`seamCardLines`, cut down on Karl's pick of
   * 2026-11-20): per side what rests in the book against what would be liquidated (the bids against the longs below, the asks against the
   * shorts above), how far the book's feeds reach, and how old the levels are next to a book that is now. No cover verdicts, rank
   * correlations, neighbour ratios or whole-screen lines. The book counts from the price even when the price is off screen (`groupSpan`). It
   * weighs what the column beside it draws (`#liqDrawnSet`: under a split too narrow to draw, what it falls back to); beside a drawn split,
   * the source's one series: the left set under liquidations beside stops and everyone beside the +PnL traders, everyone's (the columns
   * added up, as the Depth pane draws it) under the +PnL traders beside everyone else and all three.
   */
  #paintSeam(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const hv = this.#profileHover, src: LiqSet = this.#liqDrawnSet ?? this.hub.liqLevels, frame = state.levels, s = src.levels && src.state === 'ready' ? src.standing() : null;
    // The seam weighs the book against what would be forced out; take profits alone are resting orders like the book's own, so there is none.
    if (!hv || hv.column !== 'seam' || !frame || !s || !liqColumnW(state) || !state.show.profile || src.levels?.kind === 'takes') return;
    const p = this.#palette, v = this.view, step = niceStep(v.p1 - v.p0, ph / 3), price = this.#liqPrice(state);
    if (!(price > 0)) return;
    const at = v.pOf(hv.y, ph), d = Math.abs(at - price);
    // The prices grouped: the view, or where the band runs past it (the price scrolled away), the view and the whole band (`seamSpan`), so the
    // book and the levels count from the price, not from the view's edge; only as many rows as the liquidation profile holds (`LIQ_PROFILE_ROWS`,
    // under the grouping's own `MAX_BINS`), past which levels at the far end would read as none (Sol, review 2026-11-20).
    const past = price - d < v.p0 || price + d > v.p1, span = past ? seamSpan(v.p0, v.p1, price, d, step, Math.min(MAX_BINS, LIQ_PROFILE_ROWS)) : null;
    const p0 = span?.lo ?? v.p0, p1 = span?.hi ?? v.p1;
    // A band past the view that no grouping could hold: its amounts are the view's part only, and the box says so (Sol, review 2026-11-20).
    const clipped = past && !span;
    // The book and the levels in the page's units (app/units.ts: in coins each book row and each bin over its own price); nothing here is laid
    // out by them but the pills' and the box's figures.
    const coins = inCoins(), usdRows = groupLevels(this.kernels, frame, this.#enabledIds(), step, p0, p1, coins), g = usdRows.coins ?? usdRows;
    const prof = liqProfile(standingSaid(s, coins), step, p0, p1, price);
    // The two columns' rows at the same prices (both begin at floor(p0 / step), so the offset is 0 unless one of them ends sooner).
    const long = new Float64Array(g.nBins), short = new Float64Array(g.nBins);
    for (let i = 0; i < g.nBins; i++) { const j = g.bin0 + i - prof.row0; if (j >= 0 && j < prof.long.length) { long[i] = prof.long[j]!; short[i] = prof.short[j]!; } }
    const st = seamStats({ row0: g.bin0, step, bid: g.totalBid, ask: g.totalAsk, long, short }, price, d, unitFloor(price));
    const x0 = pw, liqW = liqColumnW(state), W = liqW + profileColumnW(state), top = v.yOf(price + d, ph), bottom = v.yOf(price - d, ph);
    ctx.save();
    // The pills stand over the book's column: the box says the same totals, so
    // none where its heading or the view's foot would cut one. The band keeps under both headings, which stay whole.
    const head = this.#profileHeadH(profileColumnW(state) < PROFILE_W), liqHead = this.#liqHeadH;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, liqHead, liqW, ph - liqHead); ctx.rect(x0 + liqW, head, W - liqW, ph - head); ctx.clip();
    dimOutside(ctx, x0, W, 0, ph, top, bottom, p.panel, 0.55);
    paintBand(ctx, p, x0, W, { y: top, color: p.candleUp, label: top >= head ? `${figure(st.above.book)} · ${figure(st.above.liq)}` : '' }, { y: bottom, color: p.candleDown, label: bottom >= head && bottom <= ph ? `${figure(st.below.book)} · ${figure(st.below.liq)}` : '' }, { y0: head, y1: ph });
    ctx.restore();
    // The seam itself, lit while it is pointed at.
    ctx.strokeStyle = p.ui; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0 + liqW, 0); ctx.lineTo(x0 + liqW, ph); ctx.stroke();
    ctx.restore();
    const kind = src.levels?.kind ?? 'liq', pctOf = d / price * 100;
    // How far the book's feeds reach at the band's two far rows, and how old the levels' snapshot is (the page's clock, as the column's).
    const bidRow = Math.floor((price - d) / step) * step, askRow = Math.floor((price + d) / step) * step, asOfs = src.asOfs(), now = pageNow();
    const lines = seamCardLines({ kind, pct: `${pctOf < 1 ? pctOf.toFixed(2) : pctOf.toFixed(1)}%`, above: { book: st.above.book, liq: st.above.liq }, below: { book: st.below.book, liq: st.below.liq },
      reach: { bid: booksReaching(frame, g.ids, price, bidRow, step, 'bid'), ask: booksReaching(frame, g.ids, price, askRow, step, 'ask'), of: g.ids.length },
      minutes: { positions: asOfs.liq ? (now - asOfs.liq) / 60_000 : null, orders: asOfs.orders ? (now - asOfs.orders) / 60_000 : null }, clipped });
    // The box keeps below what lies over the canvas and would hide its first lines: the map's corner tools, the legend where the plot is narrow.
    const bounds = { x0: 0, y0: Math.min(this.#toolsFoot(), ph / 3), x1: pw, y1: ph }, y = hv.y;
    this.#columnBoxes.push(c => { paintMirrorBox(c, lines, x0, y, bounds, p, k => k === 'above' ? p.ask : k === 'below' ? p.bid : k === 'buy' ? p.candleUp : k === 'sell' ? p.candleDown : k === 'muted' ? p.muted : p.text, y < ph / 2 ? 'down' : 'up'); });
  }

  /**
   * Mirror hover on the liquidation column (Karl's pick of 2026-11-20): the band of the longs that go if price falls to the pointer against
   * the shorts that go if it rises as far, framed with its totals on the pills, and a card for the row under the pointer, as the column draws
   * its rows (`liqCardLines`): what still stands there, how many positions or orders the snapshot puts there and the largest, then which side
   * of the band is heavier and how many times the other (`liqBandVerdict`), with its totals where no pill shows them (a split's
   * sub-column, an edge off the screen), and where the column draws the take profits' curve (`takes`), the take profits on the way from the
   * price to the pointer, as the phone's finger table says them (2026-11-30).
   */
  #paintLiqColumnMirror(ctx: CanvasRenderingContext2D, state: AppState, usdStanding: LiqStanding, price: number, x0: number, ph: number, W: number, set: LiqSet = this.hub.liqLevels, takes: LiqStanding | null = null, counts: TakeCounts | null = null): void {
    const hv = this.#profileHover, p = this.#palette, v = this.view;
    if (!hv || hv.column !== 'liq' || !state.show.mirror || !(price > 0)) return;
    // Every figure, the band's verdict and the box in the page's units (app/units.ts: in coins each bin over its own price); the band and the
    // row are prices, the same in either.
    const coins = inCoins(), s = standingSaid(usdStanding, coins), levels = set.levels && coins ? levelsInCoins(set.levels) : set.levels;
    const at = v.pOf(hv.y, ph), d = Math.abs(at - price);
    const below = Math.max(0, standingBelow(s, 'long', price) - standingBelow(s, 'long', price - d));
    const above = Math.max(0, standingBelow(s, 'short', price + d) - standingBelow(s, 'short', price));
    const stats = mirrorStats(price, at, above, below);
    if (!stats) return;
    const top = v.yOf(price + d, ph), bottom = v.yOf(price - d, ph), pct = percentText(stats);
    // A split's sub-column has no room for the band's pills, and one under the column's heading would be covered, or would cover what stands beyond the
    // view (`#paintBeyond`, a line at either end): its box says the same.
    const wide = W >= PROFILE_W, y0 = (wide ? this.#liqHeadH : 0) + (this.#beyondSaid.above ? 17 : 0), y1 = ph - (this.#beyondSaid.below ? 18 : 0);
    const room = (y: number): boolean => wide && y >= y0 && y <= y1;
    dimOutside(ctx, x0, W, 0, ph, top, bottom, p.panel, 0.6);
    // In the colours of what the orders would do, as the column and its box: the shorts above are bought back, take profits alone sell there.
    const buysAbove = levelsOrderSide(set.levels?.kind ?? 'liq', 'short') === 'buy';
    paintBand(ctx, p, x0, W, { y: top, color: buysAbove ? p.candleUp : p.candleDown, label: room(top) ? `${figure(stats.aboveUsd)} · ${pct}` : '' }, { y: bottom, color: buysAbove ? p.candleDown : p.candleUp, label: room(bottom) ? `${figure(stats.belowUsd)} · ${pct}` : '' }, { y0, y1 });
    // The row under the pointer: the column's row on the snapshot's own bins (`liqCardRow`), so what stands, the snapshot's amount, its count and
    // its largest describe the same prices.
    const row = liqCardRow(at, niceStep(v.p1 - v.p0, ph / 3), set.levels?.step ?? 0), { lo, hi } = row, step = hi - lo, side = at < price ? 'long' : 'short';
    const kind = set.levels?.kind ?? 'liq', partsHeld = kind === 'both' ? set.partStandings() : null, parts = partsHeld ? partsSaid(partsHeld, coins) : null;
    // What still stands in the row and what the snapshot put there, by bin number (`standingBins`, `binsBetween`): whole bins, no proration, no
    // bin lost to rounding.
    const whole = levels ? liqStanding(levels, null) : null;
    const level = row.kLo !== null ? standingBins(s, side, row.kLo, row.kHi) : Math.max(0, standingBelow(s, side, hi) - standingBelow(s, side, lo));
    const total = whole && row.kLo !== null ? Math.max(level, standingBins(whole, side, row.kLo, row.kHi)) : level;
    // The largest one is the one with the most dollars, said in the page's units (`binsBetween`'s `said`).
    const bins = set.levels && levels && row.kLo !== null ? binsBetween(set.levels, side, row.kLo, row.kHi, levels) : { positions: 0, top: 0 };
    const usdRow = coins && set.levels && row.kLo !== null ? standingBins(liqStanding(set.levels, null), side, row.kLo, row.kHi) : 0, share = usdRow > 0 && set.levels && row.kLo !== null ? binsBetween(set.levels, side, row.kLo, row.kHi).top / usdRow : undefined;
    const ry0 = v.yOf(hi, ph), ry1 = v.yOf(lo, ph);
    ctx.save(); ctx.globalAlpha = 0.9; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(x0 + 1.5, Math.round(ry0) - 0.5, W - 3, Math.max(2, Math.round(ry1 - ry0) + 1)); ctx.restore();
    // The take profits on the way to the pointer, on its side: the shorts' below the price (the arrays' long side), the longs' above.
    const ts = takes ? standingSaid(takes, coins) : null;
    const takesOnWay = !ts ? null : side === 'long' ? Math.max(0, standingBelow(ts, 'long', price) - standingBelow(ts, 'long', at)) : Math.max(0, standingBelow(ts, 'short', at) - standingBelow(ts, 'short', price));
    const here = counts ? takeCountAt(counts.b, counts.s, side, at) : null;
    const lines = liqCardLines({ kind, side, lo, hi, step, level, total, split: parts ? partsBetween(parts, side, lo, hi) : null, positions: bins.positions, top: bins.top, ...(share !== undefined ? { share } : {}),
      below, above, pct, totals: !room(top) || !room(bottom), bandSplit: parts ? mirrorSplits(parts, price, d, below, above) : null, takes: takesOnWay, traders: here && { ...here, top: coins ? here.top / here.at : here.top } });
    this.#profileBox = { lines, y: hv.y, placement: stats.hoveredSide === 'above' ? 'down' : 'up' };
  }

  /**
   * The order book's row under the pointer (`bookHover`; Karl, 2026-11-04: "if hovering with the mouse over the order book, make horizontal
   * lines appear on the main chart"): its price across the map and through its columns to the axis, in its side's colour, the row's prices
   * shaded where the book's grouping is wider than a few pixels here, and on the axis the price the book writes for it. A price above or below
   * the view keeps its tag at that edge. Not in a replay, which has no book.
   */
  #paintBookRow(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const b = state.bookHover; if (!b || replaying()) return;
    const v = this.view, p = this.#palette, color = b.side === 'ask' ? p.ask : p.bid, axisX = this.#w - AXIS_W;
    const yHi = v.yOf(b.lo + b.step, ph), yLo = v.yOf(b.lo, ph), y = Math.round(v.yOf(b.lo + b.step / 2, ph)) + 0.5, inView = y >= 0 && y <= ph;
    if (yLo - yHi >= 3 && yLo > 0 && yHi < ph) { ctx.fillStyle = color; ctx.globalAlpha = 0.1; ctx.fillRect(0, Math.max(0, yHi), axisX, Math.min(ph, yLo) - Math.max(0, yHi)); }
    if (inView) { ctx.strokeStyle = color; ctx.globalAlpha = 0.85; ctx.setLineDash([6, 3]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(axisX, y); ctx.stroke(); ctx.setLineDash([]); }
    ctx.globalAlpha = 1;
    // Beyond the view, a small arrowhead at the tag's left says which way.
    ctx.textBaseline = 'middle'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    this.#axisTag(ctx, this.#tagPrice(b.lo, b.step), Math.min(ph - 9, Math.max(9, y)), color, textOn(color, 1, p), inView ? null : y < 0 ? 'up' : 'down');
  }

  /**
   * The Depth band under the pointer in a Depth pane (`depthHover`, depth-zone.ts; Karl, 2026-11-27: "if you hover over the depth chart, it
   * highlights that area on the main chart"): the ring pointed at in the colour the pane draws its side in, the band whole from the price
   * faintly, the same ring across the price at half (as the pane lights it). The order book's over the map's past on each column's own centre,
   * so the heat inside it is the money the band counts there; the levels' across the stripe right of the live edge from the snapshot the stripe
   * draws, its edges dashed while the pane reads another. The moment read brighter, aligned on the x-axis with the hovered column / crosshair
   * (depth-zone.ts `momentPlace`): the levels' on their snapshot's mark, with a "positions as of …" plate kept clear of the toolbar, legend and
   * note (`asOfLabelY`). The band is named, and its edge's price given on the axis (clamped with an arrowhead when out of view, as the book's
   * row has), on the stripe's zone where it is drawn, else on the moment's.
   */
  #paintDepthZone(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    const z = state.depthHover; if (!z) return;
    const v = this.view, p = this.#palette, ink = p[z.ink], acrossInk = p[z.across], axisX = this.#w - AXIS_W, other: ZoneSide = z.side === 'up' ? 'down' : 'up';
    const yOf = (price: number): number => v.yOf(price, ph), xOf = (t: number): number => v.xOf(t, pw);
    // Where an edge `at` (a fraction of the price) of `side` stands at `centre`.
    const edgeY = (centre: number, side: ZoneSide, at: number): number => yOf(side === 'up' ? centre * (1 + at) : centre * Math.max(0, 1 - at));
    // The layers of a ring, in drawing order: the band whole from the price (only where a band lies inside it), the ring, the ring across the price.
    const layers: { side: ZoneSide; inner: number; colour: string; alpha: number }[] = [
      ...(z.inner > 0 ? [{ side: z.side, inner: 0, colour: ink, alpha: 0.05 }] : []),
      { side: z.side, inner: z.inner, colour: ink, alpha: 0.15 },
      { side: other, inner: z.inner, colour: acrossInk, alpha: 0.075 },
    ];
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, axisX, ph); ctx.clip();
    // A box of every layer over [x0, x1] at `centre`, `k` times as strong, the ring's outer edge (and the one across) drawn `dash`ed or solid.
    const boxes = (x0: number, x1: number, centre: number, k: number, dash: number[]): void => {
      for (const l of layers) {
        const r = ringPrices(centre, l.side, l.inner, z.outer); if (!r) continue;
        const y0 = yOf(r.hi), y1 = yOf(r.lo);
        ctx.globalAlpha = Math.min(1, l.alpha * k); ctx.fillStyle = l.colour; ctx.fillRect(x0, y0, x1 - x0, Math.max(1, y1 - y0));
      }
      ctx.setLineDash(dash); ctx.lineWidth = 1;
      for (const [side, colour, alpha] of [[z.side, ink, 0.8], [other, acrossInk, 0.4]] as const) {
        const y = Math.round(edgeY(centre, side, z.outer)) + 0.5;
        ctx.globalAlpha = Math.min(1, alpha * Math.max(0.6, k)); ctx.strokeStyle = colour; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      }
      ctx.setLineDash([]);
    };
    // The order book: a ribbon column by column over the past, each on the price its bands were centred on.
    if (z.ribbon) {
      const runs = ribbonRuns(z.ribbon, xOf, 0, pw);
      const shape = (run: readonly RibbonColumn[], side: ZoneSide, inner: number): void => {
        ctx.beginPath();
        run.forEach((c, i) => { const y = edgeY(c.centre, side, z.outer); if (i === 0) ctx.moveTo(c.x0, y); else ctx.lineTo(c.x0, y); ctx.lineTo(c.x1, y); });
        for (let i = run.length - 1; i >= 0; i--) { const c = run[i]!, y = edgeY(c.centre, side, inner); ctx.lineTo(c.x1, y); ctx.lineTo(c.x0, y); }
        ctx.closePath();
      };
      const edge = (run: readonly RibbonColumn[], side: ZoneSide): void => {
        ctx.beginPath();
        run.forEach((c, i) => { const y = Math.round(edgeY(c.centre, side, z.outer)) + 0.5; if (i === 0) ctx.moveTo(c.x0, y); else ctx.lineTo(c.x0, y); ctx.lineTo(c.x1, y); });
      };
      for (const run of runs) {
        for (const l of layers) { shape(run, l.side, l.inner); ctx.globalAlpha = l.alpha; ctx.fillStyle = l.colour; ctx.fill(); }
        ctx.lineWidth = 1; ctx.lineJoin = 'round';
        edge(run, z.side); ctx.globalAlpha = 0.7; ctx.strokeStyle = ink; ctx.stroke();
        edge(run, other); ctx.globalAlpha = 0.35; ctx.strokeStyle = acrossInk; ctx.stroke();
      }
    }
    // The liquidation levels: across the stripe and the columns right of the live edge, from the snapshot the stripe draws, as strong while
    // another snapshot is read (the zone asked for, as every hover of the history does), its edges dashed then.
    const stripeX0 = z.now && !replaying() ? Math.max(0, Math.round(xOf(pageNow()))) : axisX;
    if (z.now && stripeX0 < axisX) boxes(stripeX0, axisX, z.now.centre, 1, z.now.strong ? [] : [4, 3]);
    // The moment read, brighter: a slab at least a few pixels wide, aligned on the x-axis with the hovered column / crosshair (depth-zone.ts
    // `momentPlace`), snapped to whole pixels centred on the crosshair so fill, border and crosshair line up cleanly.
    const { slab: rawSlab } = momentPlace(z.moment, xOf, 5, 0, pw);
    const slab = rawSlab ? (() => {
      const sw = Math.min(pw, Math.max(1, Math.round(rawSlab.x1 - rawSlab.x0))), sm = Math.round((rawSlab.x0 + rawSlab.x1) / 2);
      const sx0 = Math.max(0, Math.min(pw - sw, sm - Math.floor(sw / 2)));
      return { x0: sx0, x1: sx0 + sw };
    })() : null;
    if (slab) {
      boxes(slab.x0, slab.x1, z.moment.centre, 2.6, []);
      const r = ringPrices(z.moment.centre, z.side, z.inner, z.outer);
      if (r) { const y0 = yOf(r.hi), y1 = yOf(r.lo); ctx.globalAlpha = 0.95; ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.strokeRect(slab.x0 + 0.5, Math.round(y0) + 0.5, Math.max(1, slab.x1 - slab.x0 - 1), Math.max(1, Math.round(y1 - y0) - 1)); }
    }
    ctx.restore();
    // A liquidation levels slab says when those positions stood, as the pane's table does, on a plate clear of the corner tools, legend and note
    // (`asOfLabelY`): outside the ring's outer edges when on-plot and clear, else placed cleanly under any overlapping top chrome so it is never clipped.
    if (slab && z.moment.asOf !== null) {
      ctx.save();
      ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const text = t('positions as of {time}', { time: clock(z.moment.asOf, true) }), w = Math.ceil(ctx.measureText(text).width) + 10, h = 15;
      const minX = pw >= w + 8 ? 4 : 0, maxX = pw >= w + 8 ? pw - w - 4 : Math.max(0, axisX - w);
      const tx = Math.max(minX, Math.min(maxX, Math.round((slab.x0 + slab.x1) / 2 - w / 2)));
      // The plate's top `gap` beyond the ring's outer edge on `side`.
      const beyond = (side: ZoneSide, gap: number): number => Math.round(side === 'down' ? edgeY(z.moment.centre, 'down', z.outer) + gap : edgeY(z.moment.centre, 'up', z.outer) - gap - h);
      const keep = captionKeepOut({ corner: this.#cornerTools(pw), legend: this.#legendBox, note: state.liqLevels.on ? this.#liqNoteBox : null });
      const ly = asOfLabelY([beyond(other, 4), beyond(z.side, 10)], tx, w, h, ph, keep);
      ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.beginPath(); ctx.roundRect(tx, ly, w, h, 4); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(tx + 0.5, ly + 0.5, w - 1, h - 1, 4); ctx.stroke();
      ctx.fillStyle = p.text; ctx.fillText(text, tx + 5, ly + h / 2 + 0.5);
      ctx.restore();
    }
    // The zone the band is named on and whose edge the axis gives: the stripe's where it is drawn (beside the axis), else the moment's slab.
    const named = z.now && stripeX0 < axisX ? { centre: z.now.centre, x0: stripeX0, x1: stripeX0 }
      : slab ? { centre: z.moment.centre, x0: slab.x0, x1: slab.x1 } : null;
    const centre = named?.centre ?? z.moment.centre;
    // The band named beside it, at its outer edge, on a plate that reads over the heat and the candles.
    const edgePrice = z.side === 'up' ? centre * (1 + z.outer) : centre * Math.max(0, 1 - z.outer), ey = yOf(edgePrice), inView = ey >= 0 && ey <= ph;
    if (named && inView) {
      ctx.save();
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const label = edgeLabel(z.side, z.outer), w = Math.ceil(ctx.measureText(label).width) + 10, h = 16;
      const lx = named.x1 + 6 + w <= axisX ? named.x1 + 6 : Math.max(0, named.x0 - 6 - w), ly = Math.max(0, Math.min(ph - h, Math.round(ey - h / 2)));
      ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.panel; ctx.beginPath(); ctx.roundRect(lx, ly, w, h, 4); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(lx + 0.5, ly + 0.5, w - 1, h - 1, 4); ctx.stroke();
      ctx.fillStyle = p.text; ctx.fillText(label, lx + 5, ly + h / 2 + 0.5);
      ctx.restore();
    }
    // The edge's price on the axis, in the side's colour; above or below the view, at that edge with an arrowhead.
    if (edgePrice > 0) {
      ctx.save(); ctx.textBaseline = 'middle'; ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      this.#axisTag(ctx, this.#tagPrice(edgePrice), Math.min(ph - 9, Math.max(9, ey)), ink, textOn(ink, 1, p), inView ? null : ey < 0 ? 'up' : 'down');
      ctx.restore();
    }
  }

  #paintCrosshair(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#touchBox = null; this.#heatBoxAt = null; this.#dotShown = null;
    const hv = state.hover; if (!hv) { this.#orders.rest(); this.#rest = null; return; }
    const p = this.#palette, v = this.view;
    const x = v.xOf(hv.t, pw), inX = x >= 0 && x <= pw, ownY = hv.source === 'heat' && hv.price !== null;
    const y = ownY ? v.yOf(hv.price!, ph) : -1;
    // Replay: right of its moment everything is covered, so nothing there answers the pointer; nor does anything under the pinned card, or at
    // the pinned cell, whose card is already there.
    const here = inX && !(replaying() && hv.t > pageNow()) && !(ownY && this.#onPin(x, y));
    // The block of the next hour has prices and no moment: no upright line there, and no time on the axis.
    const block = ownY && inX && this.#inBlock(x);
    ctx.strokeStyle = p.muted; ctx.setLineDash([3, 3]); ctx.globalAlpha = 0.8; ctx.beginPath();
    if (inX && !block) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, ph); }
    if (ownY && y >= 0 && y <= ph) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(pw, Math.round(y) + 0.5); }
    ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (ownY && y >= 0 && y <= ph) this.#axisTag(ctx, this.#tagPrice(hv.price!), y, p.text, p.bg);
    let trapHit: Trap | null = null, rowHit: ReturnType<HeatPane['footprintCellUnder']> = null, measured: ReturnType<TopProfile['readout']> = null, profiled: ProfileRowHit | null = null, stripped = -1;
    let tpoHit: ReturnType<TpoLayer['hit']> = null, rested = false;
    const touch = hv.touch === true;
    if (touch && ownY && inX && y >= 0 && y <= ph) { ctx.strokeStyle = p.text; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
    stripped = ownY && here ? this.#stripAt(x, y, ph, pw) : -1;
    // A script's mark is a small target someone aimed at: it answers before what is drawn under it.
    const marked = ownY && here && stripped < 0 ? this.scriptMarkAt(x, y, touch) : null;
    const linked = ownY && here && stripped < 0 && !marked ? this.#link.at(x, y) : null; // a mark lit for a bar of Flow history answers first
    const litHere = ownY && here && !linked && this.#litAt(x, y, pw, ph, touch); // a lit circle answers before the squares, diamonds and bubbles that step back for it
    const absorbed = ownY && here && stripped < 0 && !marked && !linked && !litHere ? this.#absorptionAt(x, y) : null;
    const forced = linked ? (linked.liq ? { r: linked.r, liq: linked.liq, y: linked.y } : null) : ownY && here && stripped < 0 && !absorbed && !litHere ? this.#diamondAt(x, y) : null;
    const bubble = ownY && here && stripped < 0 && !absorbed && !forced ? this.#bubbleAt(x, y) : null, hit = linked?.print ? { r: linked.r, print: linked.print } : bubble && this.#dotOver(bubble, x, y, pw, ph, touch) ? null : bubble;
    if (stripped < 0) this.#orders.rest();
    // A position's dot comes ahead of everything spread over the map (the heat, the TPO, the profiles, the bands), and gives way to what is drawn over
    // it: a script's mark, a liquidation, an absorption mark, a trade's bubble smaller than it, a footprint row.
    const dotted = ownY && here && y >= 0 && y <= ph && stripped < 0 && !marked && !absorbed && !forced && !hit && !this.#trapUnder(x, hv.t, hv.price!, pw) && !this.#footprintUnder(x, hv.t, hv.price!, pw) ? this.positionsHover?.(x, y, pw, ph, touch) ?? null : null;
    if (stripped >= 0) { // a bar of the volume strip: it owns its rectangle, over whatever is drawn there
      const s = this.#strip!, bar = s.bars[stripped]!, whale = scaledUsd(state.barStatOptions.whaleUsd);
      const lines = stripLines(bar, { rows: s.rows, tf: s.tf, now: pageNow(), market: s.market, tfName: s.tfName, reports: s.reports, total: s.total, orders: this.#stripOrders(state, s, bar, whale), whaleUsd: whale });
      paintInfoBox(ctx, lines, x, s.top - 8, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { placement: 'up' });
    } else if (marked) { // a script's mark: its text in its colour, what the script says of it, and the script's name
      const edge = marked.color, pick = (c: InfoColor): string => c === 'above' ? edge : c === 'muted' ? p.muted : p.text;
      paintInfoBox(ctx, marked.lines, x, touch ? marked.box.y - 8 : marked.box.y + marked.box.h / 2, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { edge, pick, gap: Math.max(10, marked.box.w / 2 + 8), placement: touch ? 'up' : 'center' });
    } else if (forced) { // a liquidation under the pointer: which positions were closed, where, and what the exchange reported
      const long = forced.liq.side === 'long';
      paintInfoBox(ctx, liquidationLines(forced.liq), x, touch ? forced.y - forced.r - 8 : forced.y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { edge: long ? p.candleDown : p.candleUp, gap: forced.r + 10, placement: touch ? 'up' : 'center' });
    } else if (absorbed) { // an absorption mark under the pointer: what was taken, where, and at which threshold
      const passiveBuyers = absorbed.marks[0]!.side === 'sell';
      paintInfoBox(ctx, markLines(absorbed.marks, state.absorption), x, touch ? absorbed.y - absorbed.s - 8 : absorbed.y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { edge: passiveBuyers ? p.bid : p.ask, gap: absorbed.s / 2 + 10, placement: touch ? 'up' : 'center' });
    } else if (hit) { // a large trade under the pointer: say what it was
      const { print } = hit, venue = venueLabel(print.id), symbol = print.id.split(':').slice(1).join(':'), buy = print.side === 'buy';
      const told = this.bubbleTold?.(print, v.xOf(print.t, pw), v.yOf(print.price, ph), hit.r, pw, ph) ?? null, known = typeof told === 'object' ? told : null;
      if (known) { known.paint(ctx); if (known.moving) requestAnimationFrame(() => this.invalidateHover()); }
      const lines: InfoLine[] = known ? known.lines : [
        { text: `${buy ? t('BUY') : t('SELL')}  ${amount(inUnits(print.usd, print.price))}`, bold: true, color: buy ? 'buy' : 'sell', mark: print.id },
        { label: t('Venue'), text: `${venue} ${symbol}` },
        ...printPriceLines(print),
        { label: t('Time'), text: `${clock(print.t, true)}:${String(new Date(print.t).getSeconds()).padStart(2, '0')}` },
        ...(told === 'soon' ? [{ label: t('Trader'), text: t('in a few seconds…'), color: 'muted' as const }] : typeof told === 'number' ? [{ label: t('Traders'), text: t('{n} in one transaction', { n: told }) }] : []),
      ];
      // Beside a mouse pointer the box stands clear of the bubble; above a finger, so the hand does not cover it; of one whose position's line runs on from it, clear of that too.
      const bounds = { x0: 0, y0: told !== null ? this.#toolsClear() : 0, x1: pw, y1: ph };
      const at = known?.line ? besideRing({ x: v.xOf(print.t, pw), y: v.yOf(print.price, ph), r: hit.r + 6, over: touch || known.over === true }, measureInfoBox(ctx, lines), bounds, known.line, this.#legendBox) : null;
      paintInfoBox(ctx, lines, x, touch ? y - hit.r - 8 : y, bounds, p, { edge: known ? (buy ? p.bid : p.ask) : buy ? p.candleUp : p.candleDown, gap: hit.r + 10, placement: touch ? 'up' : 'center', ...(at ? { at } : {}) });
    } else if (dotted) { // a position's dot: its own box and line
      dotted.paint(ctx);
      // Over or under the dot (over first for a finger), clear of its line and of the map's buttons.
      const bounds = { x0: 0, y0: this.#toolsClear(), x1: pw, y1: ph };
      const rect = paintInfoBox(ctx, dotted.lines, x, dotted.y, bounds, p, { edge: dotted.edge, at: besideRing({ x: dotted.x, y: dotted.y, r: dotted.r, over: touch || dotted.over }, measureInfoBox(ctx, dotted.lines), bounds, dotted.line, this.#legendBox) });
      this.#dotShown = { x, y, touch, rect };
      if (dotted.moving) requestAnimationFrame(() => this.invalidateHover());
    } else if (block) { // a bar of the next hour's map: what it says there, pinned as a cell's reading is
      const read = this.#onPin(x, y) || y < 0 || y > ph ? null : this.skiron?.ahead(hv.price!, y) ?? null;
      if (read) { read.light(ctx); this.#paintSkironBox(ctx, state, read.lines, hv.t, hv.price!, x, y, pw, ph, touch); }
    } else if (ownY && here && state.tpo.on && (tpoHit = this.#tpo.hit(x, y, v, ph))) { // a block of the TPO: its half hour, its row and what they say
      this.#tpo.paintHit(ctx, tpoHit, v, pw, ph, p);
      // A finger has no right click: its box ends by saying a tap on it opens the map's menu (`#openTouchBox`).
      const lines = this.#tpo.lines(this.#tpoFrame(state), tpoHit), footer = touch ? this.#footerAt(x, y) : null;
      const rect = paintInfoBox(ctx, footer ? [...lines, { text: footer, color: 'muted' }] : lines, x, touch ? y - 24 : y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { placement: touch ? 'up' : 'center' });
      if (footer && rect) this.#touchBox = { rect, t: hv.t, price: hv.price! };
    } else if (ownY && here && (profiled = this.#periodProfileAt(x, y, ph))) { // a row of a day's, week's, month's or session's profile, painted over the rest
      const { hit, k, buy, sell } = profiled, step = hit.row, said = inCoins() ? hit.coins?.get(k) : undefined;
      const lines = periodRowLines({ name: hit.name, low: k * step, high: (k + 1) * step, step, buy, sell, total: hit.total, split: hit.split, levels: hit.levels, source: hit.source, ...(said ? { said: { buy: said[0], sell: said[1] } } : {}) });
      paintInfoBox(ctx, lines, x, touch ? y - 24 : y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { placement: touch ? 'up' : 'center' });
    } else if (ownY && here && (trapHit = this.#trapUnder(x, hv.t, hv.price!, pw))) {
      this.#paintTrapPopup(ctx, trapHit, x, y, pw, ph, touch);
    } else if (ownY && here && (rowHit = this.#footprintUnder(x, hv.t, hv.price!, pw))) {
      this.#paintFootprintPopup(ctx, rowHit, x, y, pw, ph, touch);
    } else if (ownY && here && (measured = this.#bands.readout(x, y, hv.t))) { // a bucket of a band along the top: its box, under the band
      paintInfoBox(ctx, measured.lines, x, measured.y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { placement: 'down' });
    } else if (ownY && here) {
      // The price and the book there, then what the scripts on the map draw at that candle.
      const scripted = this.scriptHover(hv.t, y, touch);
      const liquidation = state.liqLevels.on ? this.#liquidationLines(state, x, y, ph, touch) : [];
      // The Liquidations layer: what stood there, its price read from that snapshot's mark.
      const heat = state.layer === 'liquidation' ? this.#liqHeatLines(hv.t, hv.price!) : null;
      if (state.layer === 'liquidity' || heat || liquidation.length || scripted.length) {
        const from = heat ? heat.mark : liquidation.length ? this.#liqPrice(state) : 0, lines: InfoLine[] = [{ label: t('Price'), text: from > 0 ? `${fmtPrice(hv.price!)} · ${distancePct(hv.price!, from)}` : fmtPrice(hv.price!) }];
        const cell = state.layer === 'liquidity' ? this.valueAt(hv.t, hv.price!) : null;
        if (cell) {
          const side = bookSide(cell), source = side ? this.#sourceOf(hv.t, hv.price!, side) : '';
          if (side) lines.push({ label: side === 'ask' ? t('Ask') : t('Bid'), text: amount(inUnits(Math.max(cell.bid, cell.ask), cell.price)), color: side === 'ask' ? 'above' : 'below', bold: true });
          if (source) lines.push({ label: t('Source'), text: source });
        }
        if (heat) lines.push(...heat.lines);
        lines.push(...liquidation);
        lines.push(...scripted);
        // On hover the card opens once a mouse rests here and a click pins it, never beside a pinned one; over the liquidation levels' stripe,
        // which is not the book's, the box alone (the menu still offers the cell's details there).
        const lanes = this.#liqLanes, onLevels = [...(lanes?.lanes ?? []), ...(lanes?.takes ? [lanes.takes] : [])].some(l => x >= l.lane.x0 && x < l.lane.x1);
        const mode = cellMode(state.cellDetails, touch), hovers = !touch && mode === 'hover' && !onLevels && cell !== null;
        if (hovers) this.#heatBoxAt = { x, y };
        // The Liquidations layer On hover: its box is the reading already, and a click pins it there (`#unclaimedClick`).
        else if (heat && !touch && mode === 'hover' && !onLevels) this.#heatBoxAt = { x, y };
        if (hovers && !this.#pinShown(pw, ph)) { this.#paintHeatBox(ctx, state, lines, [...liquidation, ...scripted], hv.t, hv.price!, x, y, pw, ph, touch); rested = true; }
        else {
          // A finger's box ends by saying a tap opens the menu; a mouse's, until the menu has opened the details once, that a right click does.
          const footer = touch ? this.#footerAt(x, y) : menuHint.shows(mode, false) && this.#cardAt(hv.t, hv.price!) ? t('Right-click for cell details') : null;
          const rect = paintInfoBox(ctx, footer ? [...lines, { text: footer, color: 'muted' }] : lines, x, touch ? y - 24 : y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { placement: touch ? 'up' : 'center' });
          if (touch && footer && rect) this.#touchBox = { rect, t: hv.t, price: hv.price! };
        }
      }
    }
    if (!rested) this.#rest = null;
    // The moment under the crosshair, kept inside the plot: past its right end it covered the column's "Max bar" (`#sayBarMax`), and beside a
    // phone's heat map key, which stands on the row's left end.
    if (inX && !block) { const at = momentCentre(x, pw, this.#layerKeyEnd); ctx.fillStyle = p.text; ctx.fillRect(at - 40, ph + 2, 80, 18); ctx.fillStyle = p.bg; ctx.textAlign = 'center'; ctx.fillText(clock(hv.t, true), at, ph + 11); }
  }

  /** Whether a point of the plot is in the block of the next hour, as last drawn. */
  #inBlock(x: number): boolean { return this.#blockAt !== null && x >= this.#blockAt.x0; }
  /** Skiron's reading at the pointer, as the Liquidations layer's: a click pins it where the setting is On hover, and a finger's box opens the map's menu. */
  #paintSkironBox(ctx: CanvasRenderingContext2D, state: AppState, lines: InfoLine[], at: number, price: number, x: number, y: number, pw: number, ph: number, touch: boolean): void {
    const mode = cellMode(state.cellDetails, touch); if (!touch && mode === 'hover') this.#heatBoxAt = { x, y };
    const footer = touch ? this.#footerAt(x, y) : menuHint.shows(mode, false) && this.#cardAt(at, price) ? t('Right-click for cell details') : null;
    const bounds = { x0: 0, y0: this.#toolsClear(), x1: this.#inBlock(x) ? Math.max(0, this.#blockAt!.x0 - 2) : pw, y1: ph };
    const rect = paintInfoBox(ctx, footer ? [...lines, { text: footer, color: 'muted' }] : lines, x, touch ? y - 24 : y, bounds, this.#palette, { placement: touch ? 'up' : 'center', wrapAt: wrapWithin(bounds.x0, bounds.x1) });
    if (touch && footer && rect) this.#touchBox = { rect, t: at, price };
  }

  /** The rows of flagged candles that the footprint should mark: the wick's imbalanced cells on the flagged side. */
  #trapMarks(): { wants(barT: number, mid: number, side: 'buy' | 'sell'): boolean; add(x: number, y: number, w: number, h: number, barT: number): void } | undefined {
    if (!this.#traps.traps.length || this.#lodFrame.barAlpha < 0.3) return undefined;
    return {
      wants: (barT, mid, side) => this.#traps.on(barT).some(t => t.side === 'buyers' ? side === 'buy' && mid >= t.zoneLow && mid <= t.zoneHigh : side === 'sell' && mid >= t.zoneLow && mid <= t.zoneHigh),
      add: (x, y, w, h, barT) => { this.#pulseRects.push({ x, y, w, h, active: this.#traps.on(barT).some(t => t.state === 'active') }); },
    };
  }

  /** The trap whose wick is under the pointer in the footprint's rows, if any (and only while the footprint is clearly visible). */
  #trapUnder(x: number, t: number, price: number, pw: number): Trap | null {
    if (this.#lodFrame.barAlpha < 0.3 || !this.#traps.traps.length) return null;
    const tfMs = TIMEFRAMES[this.store.state.timeframe] ?? 3_600_000, start = Math.floor(t / tfMs) * tfMs;
    const slot = pw * tfMs / (this.view.t1 - this.view.t0), left = this.view.xOf(start, pw) + footprintLayout(slot).colLeft;
    if (x < left) return null;
    return this.#traps.on(start).find(trap => price >= trap.zoneLow && price <= trap.zoneHigh) ?? null;
  }

  /** The footprint row under the pointer (and its candle), while the footprint is clearly on screen; null elsewhere. Also read by tests. */
  footprintCellUnder(x: number, t: number, price: number, pw: number): { bar: FootprintBar; cell: RowCell; x: number; y: number; w: number; h: number } | null {
    const data = this.footprintData, step = data.step, v = this.view;
    if (!(step > 0) || this.#lodFrame.barAlpha < 0.3) return null;
    const tfMs = TIMEFRAMES[this.store.state.timeframe] ?? 3_600_000, start = Math.floor(t / tfMs) * tfMs, bar = data.bars.get(start);
    if (!bar || (replaying() && start + tfMs > pageNow())) return null;
    const slot = pw * tfMs / (v.t1 - v.t0), layout = this.#signals.rowLayout(slot, this.store.state.footprint), left = v.xOf(start, pw) + layout.colLeft; // RTB: signal end piece reserves room
    const hitWidth = this.#signals.hitWidth(layout); // RTB: hovering a mark in the end piece is its row
    if (x < left || x > left + hitWidth) return null;
    const cell = rowCellAt(bar, step, price);
    if (!cell) return null;
    const ph = this.plotH, rowPx = Math.abs(v.yOf(0, ph) - v.yOf(step, ph));
    return { bar, cell, x: left, y: v.yOf(cell.low + step, ph), w: hitWidth, h: Math.max(1, rowPx - 1) };
  }
  #footprintUnder(x: number, t: number, price: number, pw: number): ReturnType<HeatPane['footprintCellUnder']> { return this.footprintCellUnder(x, t, price, pw); }

  /** Box the row under the pointer and say what it holds. */
  #paintFootprintPopup(ctx: CanvasRenderingContext2D, hit: NonNullable<ReturnType<HeatPane['footprintCellUnder']>>, x: number, y: number, pw: number, ph: number, touch: boolean): void {
    const p = this.#palette;
    ctx.save(); ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.strokeRect(Math.round(hit.x) + 0.5, Math.round(hit.y) + 0.5, Math.max(1, Math.round(hit.w) - 1), Math.max(1, Math.round(hit.h)));
    ctx.restore();
    const state = this.store.state, diagonal = state.footprint.diagonal ? this.#footprintMarks.get(this.#footprint, state.barStatOptions).get(hit.bar.t)?.flags.get(hit.cell.low) : undefined;
    // As many of the row's venues by name as the pane has room for (a short map, a phone with another pane open): the rest go together.
    const markets = this.footprintMarkets(state).length;
    let venueLines = VENUE_LINES, lines = rowCellLines(hit.cell, hit.bar, this.footprintData.step, state.timeframe, diagonal, markets, venueLines);
    while (venueLines >= 0 && layoutInfo(() => 0, lines).height > ph - 8) lines = rowCellLines(hit.cell, hit.bar, this.footprintData.step, state.timeframe, diagonal, markets, --venueLines);
    appendCandleLevelLines(lines, hit.cell, hit.bar, venueLines, diagonal, markets, this.footprintData.step, state.timeframe, this.footprintData, TIMEFRAMES[state.timeframe] ?? 3_600_000, state.footprint, ph - 8, undefined, this.hub.sourceNow(), this.#signals.hoverLines(hit.bar.t, this.footprintData.step, hit.cell.low, state.footprint)); // RTB: append POC / VAH / VAL lines and signals when on and refit
    paintInfoBox(ctx, lines, x, y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { placement: touch ? 'up' : 'center' });
  }

  #paintTrapPopup(ctx: CanvasRenderingContext2D, trap: Trap, x: number, y: number, pw: number, ph: number, touch = false): void {
    const p = this.#palette;
    const texts = trapText(trap, { market: this.store.state.marketId, timeframe: this.store.state.timeframe });
    const lines: InfoLine[] = texts.map((text, i) => i === 0 ? { text, bold: true, color: 'above' } : { text, wrap: true });
    paintInfoBox(ctx, lines, x, touch ? y - 26 : y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { edge: TRAP_COLOR, placement: touch ? 'up' : 'center', pick: c => c === 'above' ? TRAP_COLOR : c === 'muted' ? p.muted : p.text });
  }

  /** Redraw the pulse layer now, and keep it going (about 20 frames a second, slowly breathing) while a trap that is still live is in view. */
  #startPulse(): void {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.#drawPulse(performance.now(), reduced);
    if (this.#pulseFrame || reduced || this.#suspended || !this.#pulseRects.some(r => r.active)) return;
    const tick = (time: number): void => {
      this.#pulseFrame = 0;
      if (document.hidden || this.#suspended || !this.#pulseRects.some(r => r.active)) return;
      if (time - this.#pulseDrawn >= 50) this.#drawPulse(time, false);
      this.#pulseFrame = requestAnimationFrame(tick);
    };
    this.#pulseFrame = requestAnimationFrame(tick);
  }
  #drawPulse(time: number, still: boolean): void {
    const ctx = this.#pulse.getContext('2d')!, pw = this.plotW, ph = this.plotH;
    this.#pulseDrawn = time;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.clearRect(0, 0, this.#paneW, this.#h);
    if (!this.#pulseRects.length) return;
    // In the plot's coordinates, as the overlay draws.
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, this.#dpr * this.#left, 0);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    // A 2.4 s breath between a faint and a clear glow; a trap that is no longer live (old, or price came back) is a still, faint outline.
    const breath = still ? 0.5 : 0.5 + 0.5 * Math.sin(time / 2400 * Math.PI * 2);
    for (const r of this.#pulseRects) {
      const alpha = r.active ? 0.12 + 0.3 * breath : 0.1;
      ctx.fillStyle = `rgba(245, 165, 36, ${alpha})`; ctx.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
      ctx.strokeStyle = `rgba(245, 165, 36, ${r.active ? 0.35 + 0.5 * breath : 0.3})`; ctx.lineWidth = 1.2; ctx.strokeRect(r.x - 0.5, r.y - 0.5, r.w + 1, r.h + 1);
    }
    ctx.restore();
  }

  /**
   * The instruments absorption is judged on (every market the page knows and everything with flow, with its chip on and its book on the
   * map: `instrumentShown`; executions follow the chips, not the Spot/Perp filter, as the bubbles do) and the threshold each is judged at now.
   */
  #absorptionContext(state: AppState): { ids: string[]; thresholds: Map<string, number | null> } {
    const ids = flowLoadIds(state, this.hub.flow.ids).filter(instrumentShown(state));
    const s = state.absorption, minute = Math.floor(Date.now() / 60_000);
    // The minutes' version, not the book's: a new group leaves the thresholds as they were, and the same map lets the book's judged marks
    // take the group in place of judging every group again.
    const key = `${this.hub.absorption.minutesVersion}|${minute}|${s.mode}|${s.k}|${s.sdMinutes}|${s.fixedUsd}|${ids.join(',')}`;
    if (key !== this.#absorptionKey) { this.#absorptionKey = key; this.#absorptionThresholds = this.hub.absorption.thresholds(ids, s, Date.now()); }
    return { ids, thresholds: this.#absorptionThresholds };
  }

  /**
   * Absorption marks: a dot on the level where it happened and, offset from it with a dotted line (so it never covers the bubble of the same
   * orders), a square in the passive side's colour: below the level when passive buyers took market sells, above it when passive sellers
   * took market buys. Squares of one side that would overlap are drawn as one with their volume added, and when there are more than fit,
   * the largest are drawn. A square's area is in proportion to its volume, the largest in view the biggest (see markSize).
   */
  #paintAbsorption(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#absorptionIcons = [];
    const s = state.absorption; if (!s.on) return;
    const v = this.view, p = this.#palette, { ids, thresholds } = this.#absorptionContext(state);
    const OFFSET = 20, span = v.t1 - v.t0, pixelMs = span / pw;
    // The squares are worked out again only when the marks, the scale or the plot change, or the map has moved by a whole pixel: a frame that
    // only moves the pointer, or follows the live edge by part of a pixel, draws the same squares moved by what the map moved (`dx`).
    const view = `${this.#absorptionKey}|${Math.round(span)}|${v.p0}|${v.p1}|${pw}|${ph}|${Math.floor(v.t0 / pixelMs)}`, key = `${this.hub.absorption.version}|${view}`;
    let layout = this.#absorptionLayout;
    if (layout?.key !== key) {
      // The largest first, as the squares take them (no sort of tens of thousands of marks for each new group).
      const marks = this.hub.absorption.marksByUsd(ids, thresholds, v.t0, v.t1, v.p0, v.p1);
      // A new version of the book that left every mark in view as it was keeps the squares: 23 of 33 versions in a busy half minute
      // (2026-11-14, Karl's 2560 px map), each of which clustered ~24,000 marks again in 6-10 ms. A mark judged again is a new object
      // (`AbsorptionBook.#markOf`), so the same objects in the same order are the same marks.
      if (layout && layout.view === view && sameMarks(layout.marks, marks)) layout.key = key;
      else {
        const icons = iconsOf(marks, m => v.xOf((m.t0 + m.t1) / 2, pw), m => v.yOf(m.price, ph), pw, ph);
        layout = this.#absorptionLayout = { key, view, marks, t0: v.t0, shown: icons.sort((a, b) => b.usd - a.usd).slice(0, Math.max(30, Math.min(200, Math.round(pw / 12)))) };
      }
    }
    const { shown } = layout, dx = (layout.t0 - v.t0) / pixelMs;
    if (shown.length) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
      const edge = p.dark ? '#f2f2f2' : '#14171c', largest = shown[0]!.usd, back = this.#dim;
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      for (let i = shown.length - 1; i >= 0; i--) {   // the largest last, on top
        const icon = shown[i]!, x = icon.x + dx, passiveBuyers = icon.side === 'sell', color = passiveBuyers ? p.bid : p.ask;
        const size = markSize(icon.usd, largest), iy = icon.y + (passiveBuyers ? OFFSET : -OFFSET);
        ctx.globalAlpha = 0.9 * back; ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, icon.y); ctx.lineTo(Math.round(x) + 0.5, iy + (passiveBuyers ? -size / 2 : size / 2)); ctx.stroke(); ctx.setLineDash([]);
        ctx.globalAlpha = back; ctx.fillStyle = color; ctx.fillRect(x - 2, icon.y - 2, 4, 4);
        ctx.fillRect(x - size / 2, iy - size / 2, size, size);
        ctx.strokeStyle = edge; ctx.strokeRect(Math.round(x - size / 2) + 0.5, Math.round(iy - size / 2) + 0.5, Math.round(size) - 1, Math.round(size) - 1);
        this.#absorptionIcons.push({ x, y: iy, s: size, marks: icon.marks, usd: icon.usd });
      }
      if (s.volume && back === 1) {
        // The volumes after every square, the largest first: one that would cover a square or a label already written is left out (the
        // hover box has it), and one that would run off the chart goes on the square's left.
        const taken = this.#absorptionIcons.map(i => ({ x0: i.x - i.s / 2, y0: i.y - i.s / 2, x1: i.x + i.s / 2, y1: i.y + i.s / 2 }));
        ctx.lineWidth = 3; ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.8)'; ctx.fillStyle = p.text;
        for (const icon of [...this.#absorptionIcons].reverse()) {
          const label = amount(inCoins() ? marksCoins(icon.marks) : icon.usd), w = ctx.measureText(label).width;
          let x0 = icon.x + icon.s / 2 + 3; if (x0 + w > this.#plotEnd(pw) - 2) x0 = icon.x - icon.s / 2 - 3 - w;
          const box = { x0, y0: icon.y - 6, x1: x0 + w, y1: icon.y + 6 };
          if (taken.some(r => r.x0 < box.x1 && box.x0 < r.x1 && r.y0 < box.y1 && box.y0 < r.y1)) continue;
          taken.push(box); ctx.strokeText(label, x0, icon.y); ctx.fillText(label, x0, icon.y);
        }
      }
      ctx.restore();
    }
    // Say where the picture is not the whole truth: more marks than one answer carries.
    // Only where the cut reached marks: the server keeps the largest, so a cut below the threshold left out nothing that would be drawn.
    const capped = ids.filter(id => { const least = this.hub.absorptionCut.get(id), threshold = thresholds.get(id); return least !== undefined && threshold !== null && threshold !== undefined && least >= threshold; });
    const notes: string[] = [];
    if (capped.length) notes.push(t('Absorption: only the largest marks of {venues} are drawn in this window.', { venues: [...new Set(capped.map(venueLabel))].join(', ') }));
    if (this.hub.absorptionState === 'unavailable') notes.push(t('Absorption is not available from this server.'));
    else if (this.hub.absorptionState === 'failed') notes.push(t('Absorption history could not be loaded; trying again in a minute.'));
    if (notes.length) {
      ctx.save(); ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      const bandH = Math.max(34, Math.min(ph * 0.17, 150));
      notes.forEach((text, i) => { const y = ph - bandH - 10 - (notes.length - 1 - i) * 14; ctx.lineWidth = 3; ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.85)'; ctx.strokeText(text, 8, y); ctx.fillStyle = '#e6a700'; ctx.fillText(text, 8, y); });
      ctx.restore();
    }
  }

  /** The threshold each venue is judged at now, in words for the settings panel ("Binance $774K · Bybit $472K"); empty before any is known. */
  absorptionThresholdText(): string {
    const { thresholds } = this.#absorptionContext(this.store.state), byVenue = new Map<string, number>();
    for (const [id, value] of thresholds) if (value !== null) { const venue = venueLabel(id); byVenue.set(venue, Math.max(byVenue.get(venue) ?? 0, value)); }
    return [...byVenue].sort((a, b) => b[1] - a[1]).map(([venue, value]) => `${venue} $${usd(value)}`).join(' · ');
  }

  /** How the liquidations' diamonds are drawn at this zoom (liquidations.ts `forcedMarks`). */
  #forcedLook(state: AppState): { size: number; alpha: number } {
    const v = this.view, pw = this.plotW;
    return forcedMarks((v.t1 - v.t0) / pw, state.liquidations.near, circleScale(pw, isPhone()));
  }
  /** Switched on while the map is too far out for them, the key would seem to do nothing: the map says what brings them (as for a timeframe with no room). */
  #forcedOn: boolean | null = null;
  #tellForced(state: AppState): void {
    const on = state.liquidations.on, was = this.#forcedOn; this.#forcedOn = on;
    if (on && was === false && !this.#forcedLook(state).size) this.#say(t('Zoom in to see the liquidations'));
  }

  /**
   * Liquidations as diamonds where the market was when they came: in the sell colour where longs were closed (the exchange sold them), the
   * buy colour where shorts were, as every mark on the page; the diamond and its hard edge say forced. The area is in proportion to the USD
   * closed, the largest in view the biggest, and only the largest few hundred in view are drawn. A venue switched off, or with no book on the
   * map, is left out, as for the bubbles (`instrumentShown`); one large enough carries its exchange's mark, and with labels on the larger ones
   * have their size beside them.
   */
  #paintLiquidations(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#diamonds = []; this.#diamondMax = 0;
    this.#tellForced(state);
    const s = state.liquidations; if (!s.on) return;
    const v = this.view, p = this.#palette, shown = instrumentShown(state), look = this.#forcedLook(state);
    if (!look.size) return;
    const hidden = (l: Liquidation): boolean => liquidationHidden(l, s) || !shown(l.id);
    const visible = this.#printsInView(this.#liquidationsHeld, this.hub.liquidations, `${scaledUsd(s.minUsd)}|${s.side}|${shownKey(state)}`, pw, Math.max(30, Math.min(300, Math.round(pw / 10))), hidden);
    if (!visible.length) return;
    const ordered = [...visible].sort((a, b) => a.usd - b.usd), largest = this.#diamondMax = ordered[ordered.length - 1]!.usd, edge = p.dark ? '#ffffff' : '#14171c', back = this.#dim * look.alpha;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    for (const l of ordered) {
      const x = v.xOf(l.t, pw), y = v.yOf(l.price, ph), r = diamondRadius(l.usd, largest) * s.scale * look.size;
      if (x < -r || x > pw + r) continue;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.globalAlpha = 0.8 * back; ctx.fillStyle = l.side === 'long' ? p.ask : p.bid; ctx.fill();
      ctx.globalAlpha = (r >= 8 ? 1 : 0.75) * back; ctx.lineWidth = r >= 8 ? 1.4 : r >= 5 ? 1 : 0.7; ctx.strokeStyle = edge; ctx.stroke();
      if (r >= 10) drawVenueMark(ctx, l.id, x, y, Math.min(14, Math.round(r * 0.85)));
      this.#diamonds.push({ x, y, r, liq: l });
    }
    if (s.labels && this.#dim === 1 && look.alpha === 1) {
      // The size beside the larger diamonds, the largest first; one that would run into a diamond or a label already written is left to the box.
      const taken = this.#diamonds.map(d => ({ x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r }));
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.lineWidth = 3; ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.85)'; ctx.fillStyle = p.text;
      for (let i = this.#diamonds.length - 1; i >= 0; i--) {
        const d = this.#diamonds[i]!; if (d.r < 7) continue;
        const label = amount(inCoins() ? liquidationCoins(d.liq) : d.liq.usd), w = ctx.measureText(label).width;
        let x0 = d.x + d.r + 3; if (x0 + w > this.#plotEnd(pw) - 2) x0 = d.x - d.r - 3 - w;
        const box = { x0, y0: d.y - 6, x1: x0 + w, y1: d.y + 6 };
        if (taken.some(r => r.x0 < box.x1 && box.x0 < r.x1 && r.y0 < box.y1 && box.y0 < r.y1)) continue;
        taken.push(box); ctx.strokeText(label, x0, d.y); ctx.fillText(label, x0, d.y);
      }
    }
    ctx.restore();
  }

  /** The drawn liquidation the pointer is on (inside its diamond, with a few pixels of slack), the nearest if several. */
  #diamondAt(x: number, y: number): { r: number; liq: Liquidation; y: number } | null {
    let best: { r: number; liq: Liquidation; y: number } | null = null, bestD = Infinity;
    for (const d of this.#diamonds) { const reach = Math.abs(d.x - x) + Math.abs(d.y - y); if (reach <= d.r + 3 && reach < bestD) { best = d; bestD = reach; } }
    return best;
  }

  /** The absorption icon under the pointer, if any. */
  #absorptionAt(x: number, y: number): { marks: AbsorptionMark[]; s: number; y: number } | null {
    for (let i = this.#absorptionIcons.length - 1; i >= 0; i--) { const icon = this.#absorptionIcons[i]!; if (Math.abs(icon.x - x) <= icon.s / 2 + 3 && Math.abs(icon.y - y) <= icon.s / 2 + 3) return icon; }
    return null;
  }

  /**
   * The venue whose bubble the pointer is on (an absorption mark under the pointer comes first, as the popup has it), or null. The bubbles
   * have their places for this frame already.
   */
  #bubbleFocus(state: AppState, pw: number, ph: number): string | null {
    const hv = state.hover; if (!hv || hv.source !== 'heat' || hv.price === null || (replaying() && hv.t > pageNow())) return null;
    const x = this.view.xOf(hv.t, pw), y = this.view.yOf(hv.price, ph);
    if (x < 0 || x > pw || y < 0 || y > ph || this.#absorptionAt(x, y) || this.#diamondAt(x, y)) return null;
    const hit = this.#bubbleAt(x, y);
    // A trade whose order is told apart speaks of its position, not of its venue: that one's line is what stands out.
    if (hit && (this.#dotOver(hit, x, y, pw, ph, hv.touch === true) || this.bubbleKnown?.(hit.print))) return null;
    return hit ? hit.print.id.slice(0, hit.print.id.indexOf(':')) : null;
  }

  /**
   * Whether a position's dot answers the pointer ahead of a trade's bubble there: bubbles are drawn over the dots and let them show through, so a smaller one shows in it. One
   * lit while the bubbles are faded always does; one closed since never, nor any behind a trade with a label of its own (the one that opened a position stands on its circle's spot,
   * and answers for both).
   */
  #dotOver(bubble: { r: number; print: Print }, x: number, y: number, pw: number, ph: number, touch: boolean): boolean {
    const dot = this.positionsDot?.(x, y, pw, ph, touch) ?? null;
    return dot !== null && ((dot.lit && this.#back < 1) || (dot.r <= bubble.r && !dot.gone && !this.bubbleKnown?.(bubble.print)));
  }

  /** Whether a position's circle lit is under the pointer: it answers before whatever was drawn over it, faded. One dimmed with the rest does not. */
  #litAt(x: number, y: number, pw: number, ph: number, touch: boolean): boolean { return this.#back < 1 && this.positionsDot?.(x, y, pw, ph, touch)?.lit === true; }

  /** The drawn bubble nearest the pointer, if the pointer is on it (a few pixels of slack for the small ones). */
  #bubbleAt(x: number, y: number): { r: number; print: Print } | null {
    let best: { r: number; print: Print } | null = null, bestD = Infinity;
    for (const b of this.#bubbles) { const d = Math.hypot(b.x - x, b.y - y); if (d <= b.r + 3 && d < bestD) { best = b; bestD = d; } }
    return best;
  }

  /**
   * The cell of the recording under (t, price) that the card and the Source line are about: the recorded column holding the moment (cut at a
   * replay's moment), the band of prices the picture's row stands for, and the markets counted, as one key (`cellKey`). Null outside the picture.
   */
  #cellOf(t: number, price: number): CellQuestion | null {
    const g = this.#grid; if (!g) return null;
    const b = g.bounds, dp = (b.p1 - b.p0) / g.h, y = Math.floor((price - b.p0) / dp);
    if (y < 0 || y >= g.h || t < b.t0 || t >= b.t1) return null;
    const ids = this.#enabledIds(), p0 = b.p0 + y * dp, q = cellKey(ids, t, this.hub.columnStepMs, p0, p0 + dp, replaying() ? Math.floor(pageNow() / 1000) * 1000 : Infinity);
    return q ? { ...q, ids } : null;
  }

  /** The worker's answer for a cell, by `slot` (the pointer's or the pin's): only ever that cell's, asked when it is not held. */
  #answerOf(slot: CellSlot<CellAnswer>, q: CellQuestion): CellAnswer | null {
    return slot.read(q.key, this.#gridGen, () => this.hub.cell(q.ids, q.t0, q.t1, q.p0, q.p1, true), () => this.invalidateHover());
  }

  /**
   * The venue behind the liquidity in the cell under (t, price) on `side`: "@binance-spot" when it is nearly all one venue (90 % or
   * more), otherwise the largest with its share and how many others share the cell. Empty until the worker has answered about that cell.
   */
  #sourceOf(t: number, price: number, side: 'bid' | 'ask'): string {
    const q = this.#cellOf(t, price), answer = q ? this.#answerOf(this.#cellAnswer, q) : null;
    return answer ? describeSources(answer.items, side) : '';
  }

  /**
   * The heat's box at the pointer, and, once the pointer has rested there, the card of that cell (heatmap/rest-card.ts), whole and at once: its
   * box with the band, the interval and both sides, and the drawer under it. It waits for the worker's answer about the cell (a few
   * milliseconds; at most half a second more), so the exchanges come with the rest. `extra`: the liquidation and script lines the box ends with.
   */
  #paintHeatBox(ctx: CanvasRenderingContext2D, state: AppState, lines: readonly InfoLine[], extra: readonly InfoLine[], at: number, price: number, x: number, y: number, pw: number, ph: number, touch: boolean): void {
    const now = performance.now(), r = this.#rest;
    // A box under the hand of a drag is never opened; a pointer that strays starts its rest again.
    if (!r || Math.hypot(x - this.view.xOf(r.t, pw), y - this.view.yOf(r.price, ph)) > REST_PX || this.#drag || this.#zoomDrag || this.#bandSel.dragging) {
      const rest = this.#rest = { t: at, price, x, y, since: now, shown: Number.NaN };
      for (const wait of [REST_MS + 10, REST_MS + 510]) window.setTimeout(() => { if (this.#rest === rest) this.invalidateHover(); }, wait);
    }
    const rest = this.#rest!, rested = now - rest.since;
    let card = rested >= REST_MS ? this.#cardFor('hover', state, at, price) : null;
    if (card && !card.venues && rested < REST_MS + 500 && Number.isNaN(rest.shown)) card = null;
    if (!card) { paintInfoBox(ctx, lines, x, touch ? y - 24 : y, { x0: 0, y0: 0, x1: pw, y1: ph }, this.#palette, { placement: touch ? 'up' : 'center' }); return; }
    if (Number.isNaN(rest.shown)) rest.shown = now;
    this.#paintCard(ctx, state, card, at, price, extra, x, y, pw, ph, touch, rest.shown, false);
  }

  /**
   * The card of the cell under (at, price), for the pointer's rest or the pin (each its own answer and memo): the price's row over the window on
   * the chart (cut at a replay's moment), the exchanges behind its larger side, and how many markets' books reached it.
   */
  #cardFor(which: 'hover' | 'pin', state: AppState, at: number, price: number): RestCard | null {
    const g = this.#grid, cell = this.valueAt(at, price), q = this.#cellOf(at, price);
    if (!g || !cell || !q) return null;
    const answer = this.#answerOf(which === 'pin' ? this.#pinAnswer : this.#cellAnswer, q);
    const b = g.bounds, v = this.view, dt = (b.t1 - b.t0) / g.w, y = Math.floor((price - b.p0) / (b.p1 - b.p0) * g.h);
    const from = Math.floor(Math.max(v.t0, b.t0) / dt), to = Math.ceil(Math.min(v.t1, b.t1, pageNow()) / dt);
    const key = `${this.#gridGen}|${q.key}|${at}|${from}|${to}|${inCoins()}|${language()}|${state.markets.length}`, held = this.#cardMemo.get(which);
    if (held && held.key === key && held.answer === answer) return held.card;
    const history = rowHistory(g, y, from * dt, to * dt, 240, g.coins ? cell.price : 1), shown = history && peakOf(history) ? history : null;
    const side = bookSide(cell) ?? (shown ? peakOf(shown)?.side : null) ?? 'bid';
    const venues = answer ? venueShares(answer.items, side) : null, kinds = new Map<string, Kind>();
    for (const row of venues ?? []) { const k = row.id ? kindOf(state.markets, row.id) : null; if (row.id && k) kinds.set(row.id, k); }
    const card: RestCard = { price: cell.price, side, at, history: shown, venues, kinds, reach: answer?.reach ?? null };
    this.#cardMemo.set(which, { key, answer, card });
    return card;
  }

  /**
   * The lines of a card's box: the cell's price band (and how far it is, beside the liquidation levels) and time interval, then what rests there,
   * asks over bids where both do (each an average over the cell, ≈), then `extra`.
   */
  #cardLines(state: AppState, at: number, price: number, extra: readonly InfoLine[], days: boolean): InfoLine[] {
    const g = this.#grid, cell = this.valueAt(at, price), q = this.#cellOf(at, price);
    if (!g || !cell || !q) return [...extra];
    const width = q.p1 - q.p0, step = width > 0 ? 10 ** Math.floor(Math.log10(width)) : 0, band = `${fmtPrice(q.p0, step)} – ${fmtPrice(q.p1, step)}`;
    const from = state.liqLevels.on ? this.#liqPrice(state) : 0;
    const lines: InfoLine[] = [{ label: t('Price'), text: from > 0 ? `${band} · ${distancePct((q.p0 + q.p1) / 2, from)}` : band }, { label: t('Time'), text: `${clock(q.t0, days)} – ${clock(q.t1, days)}` }];
    if (cell.ask > 0) lines.push({ label: t('Ask'), text: `≈${amount(inUnits(cell.ask, cell.price))}`, color: 'above', bold: true });
    if (cell.bid > 0) lines.push({ label: t('Bid'), text: `≈${amount(inUnits(cell.bid, cell.price))}`, color: 'below', bold: true });
    return [...lines, ...extra];
  }

  /**
   * A card at the pointer (or the pin) at (x, y): the outline along the cell's band first, then the box beside the point as the small box is,
   * the drawer under it, or over it where there is no room below, the whole kept on the plot (under the close key, for a pinned one).
   */
  #paintCard(ctx: CanvasRenderingContext2D, state: AppState, card: RestCard, at: number, price: number, extra: readonly InfoLine[], x: number, y: number, pw: number, ph: number, touch: boolean, shown: number, pinned: boolean): InfoRect | null {
    const p = this.#palette, q = this.#cellOf(at, price), days = card.history ? spansDays(card.history.t0, card.history.t1) : spansDays(this.view.t0, this.view.t1);
    const lines = this.#cardLines(state, at, price, extra, days);
    if (q) {
      const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, share = still ? 1 : (performance.now() - shown) / OUTLINE_MS;
      paintBandOutline(ctx, x, this.view.yOf(q.p1, ph), this.view.yOf(q.p0, ph), pw, share, p);
      if (share < 1) requestAnimationFrame(() => this.invalidateHover());
    }
    const small = measureInfoBox(ctx, lines), w = Math.max(small.w, cardWidth(ctx, card)), h = cardHeight(card), top = pinned ? CLOSE_TAB + 2 : 2;
    let bx = x + 14; if (bx + w > pw) bx = x - 14 - w;
    bx = Math.max(2, Math.min(bx, pw - w - 2));
    let by = touch ? y - 38 - small.h : y - small.h / 2;
    by = Math.max(top, Math.min(by, ph - 2 - small.h));
    let below = by + small.h - 1 + h <= ph - 2;
    if (!below && by + 1 - h < top) { by = Math.max(top, ph - 2 - (small.h - 1 + h)); below = true; }
    const box = paintInfoBox(ctx, lines, x, y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { at: { x: bx, y: by }, minW: w });
    if (!box) return null;
    const dy = below ? box.y + box.h - 1 : box.y + 1 - h;
    paintRestCard(ctx, card, { x: box.x, y: dy, w: box.w, h }, p);
    return { x: box.x, y: Math.min(box.y, dy), w: box.w, h: box.h + h - 1 };
  }

  /**
   * The pinned card, at its cell, whatever the pointer does, through pans and zooms; let go where it can no longer be (another layer, Off,
   * another coin). Out of view, or after a replay's moment, it is not drawn (nor closed by a click or Esc) until its cell is back.
   */
  #paintPinned(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number): void {
    this.#pinRect = null;
    const pin = this.#cardPin; if (!pin) return;
    // A bar of the next hour's block goes with the block, not with the layer.
    const gone = pin.ahead ? !this.skiron?.block(COMPACT) : state.layer !== pin.layer;
    if (state.cellDetails === 'off' || gone || pin.coin !== currentCoin().coin) { this.#unpinCard(); return; }
    if (!this.#pinShown(pw, ph)) return;
    const { x, y } = this.#pinPoint(pin, pw, ph);
    if (!pin.ahead && pin.layer === 'liquidation') { this.#paintLiqPin(ctx, pin, x, y, pw, ph); return; }
    if (pin.ahead) {
      const read = this.skiron?.ahead(pin.price, y);
      // A new map on its way: the pin waits.
      if (read) { read.light(ctx); this.#paintPinBox(ctx, read.lines, x, y, this.#blockAt!.x0, ph, 3); }
      return;
    }
    const card = this.#cardFor('pin', state, pin.t, pin.price);
    if (!card) return;
    const liquidation = state.liqLevels.on ? this.#liquidationLines(state, x, y, ph, false) : [], scripted = this.scriptHover(pin.t, y, false);
    const rect = this.#paintCard(ctx, state, card, pin.t, pin.price, [...liquidation, ...scripted], x, y, pw, ph, false, pin.since, true);
    if (!rect) return;
    const close = { x: rect.x + rect.w - CLOSE_TAB, y: rect.y - CLOSE_TAB + 1, w: CLOSE_TAB, h: CLOSE_TAB };
    paintCloseTab(ctx, close.x, close.y, this.#palette);
    this.#pinRect = { card: rect, close };
  }

  /**
   * The Liquidations layer's pinned reading: what the pointer's box says there (the price and its distance from that snapshot's mark, the
   * levels, both PnL groups where comparing), read again from the picture on the screen, with a ring at the pinned point and the close key.
   * Under liquidations with stops it says that one position can add both.
   */
  #paintLiqPin(ctx: CanvasRenderingContext2D, pin: CardPin, x: number, y: number, pw: number, ph: number): void {
    const read = this.#liqHeatLines(pin.t, pin.price), p = this.#palette;
    if (!read) { this.#cardPin = null; this.#pinRect = null; return; }
    const lines: InfoLine[] = [{ label: t('Price'), text: read.mark > 0 ? `${fmtPrice(pin.price)} · ${distancePct(pin.price, read.mark)}` : fmtPrice(pin.price) }, { label: t('Time'), text: clock(pin.t, true) }, ...read.lines];
    if (this.#liqDrawn && curveOf(this.#liqDrawn.view) === 'both') lines.push({ text: t('One position can add both a liquidation and a stop.'), color: 'muted' });
    this.#paintPinBox(ctx, lines, x, y, pw, ph, 3);
  }

  /** A pinned reading's box with a ring at its point and its close key, kept left of `pw` (the plot's right end, or the block of the next hour). */
  #paintPinBox(ctx: CanvasRenderingContext2D, lines: readonly InfoLine[], x: number, y: number, pw: number, ph: number, first: number): void {
    const p = this.#palette;
    ctx.save(); ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    // Placed as the book's card is: beside the point, on its left where the right has no room, its first rows (price, time, what it
    // reads) level with the point and the rest below, under the close key's row.
    const size = measureInfoBox(ctx, lines), head = measureInfoBox(ctx, lines.slice(0, first)), top = CLOSE_TAB + 2;
    let bx = x + 14; if (bx + size.w > pw) bx = x - 14 - size.w;
    bx = Math.max(2, Math.min(bx, pw - size.w - 2));
    const by = Math.max(top, Math.min(y - head.h / 2, ph - 2 - size.h));
    const rect = paintInfoBox(ctx, lines, x, y, { x0: 0, y0: 0, x1: pw, y1: ph }, p, { at: { x: bx, y: by } });
    if (!rect) return;
    const close = { x: rect.x + rect.w - CLOSE_TAB, y: rect.y - CLOSE_TAB + 1, w: CLOSE_TAB, h: CLOSE_TAB };
    paintCloseTab(ctx, close.x, close.y, p);
    this.#pinRect = { card: rect, close };
  }

  /** Whether (x, y), in the plot's coordinates, is on the pinned card or its close key, or at the pinned cell itself. */
  #onPin(x: number, y: number): boolean {
    const r = this.#pinRect, pin = this.#cardPin;
    if (!r || !pin) return false;
    const within = (b: InfoRect): boolean => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    const at = this.#pinPoint(pin, this.plotW, this.plotH);
    return within(r.card) || within(r.close) || Math.hypot(x - at.x, y - at.y) <= REST_PX;
  }
  /** Where a pin stands on the plot: at its moment and price, or in the middle of the block at its price (NaN while the block is not drawn). */
  #pinPoint(pin: CardPin, pw: number, ph: number): { x: number; y: number } {
    const block = this.#blockAt;
    return { x: !pin.ahead ? this.view.xOf(pin.t, pw) : block ? Math.min(pw - 6, (block.x0 + block.x1) / 2) : NaN, y: this.view.yOf(pin.price, ph) };
  }

  /** The pinned cell, if any. */
  get cardPin(): CardPin | null { return this.#cardPin; }

  /** Let the pinned card go (Esc, its close key, the setting Off). */
  #unpinCard(): void {
    if (!this.#cardPin) return;
    this.#cardPin = null; this.#pinRect = null; this.#pinAnswer.clear(); this.#cardMemo.delete('pin'); this.invalidateHover();
  }

  /** The setting Cell details changed: Off lets a pinned card go, and the pointer's card follows the new rule at once. */
  cellDetailsChanged(): void {
    if (this.store.state.cellDetails === 'off') this.#unpinCard();
    this.#rest = null; this.invalidateHover();
  }

  /** Whether the pinned card is on the screen: its cell in view and, in a replay, not after the moment shown (else it waits, `#paintPinned`). */
  #pinShown(pw: number, ph: number): boolean {
    const pin = this.#cardPin; if (!pin) return false;
    const { x, y } = this.#pinPoint(pin, pw, ph);
    return !(!pin.ahead && replaying() && pin.t > pageNow()) && x >= 0 && x <= pw && y >= 0 && y <= ph;
  }

  /**
   * Whether the cell at (t, price) has a card: the book's layer, the setting not Off, a picture holding the cell, and in a replay a moment not
   * after the one shown. Over the liquidation levels' stripe as anywhere: the cell beneath it.
   */
  #cardAt(t: number, price: number): boolean {
    const state = this.store.state, x = this.view.xOf(t, this.plotW);
    if (state.cellDetails === 'off') return false;
    if (this.#inBlock(x)) return !!this.skiron?.ahead(price, this.view.yOf(price, this.plotH));
    if (replaying() && t > pageNow()) return false;
    // The Liquidations layer: its reading of that moment and price (liq-map.ts `liqMapReading`, or a gap's words), pinned where it is.
    if (state.layer === 'liquidation') return this.#liqHeatLines(t, price) !== null;
    return this.valueAt(t, price) !== null && this.#cellOf(t, price) !== null;
  }

  /**
   * Open the card of the cell at (t, price) at once and pin it there, whatever opened it (the map's menu, a click on hover; any trigger may call
   * it): no rest to wait for, the outline run from now; it replaces a card already pinned. False, and nothing pinned, where the cell has no card.
   */
  openCellCard(cell: { t: number; price: number }): boolean {
    if (!this.#cardAt(cell.t, cell.price)) return false;
    this.#cardPin = { t: cell.t, price: cell.price, since: performance.now(), coin: currentCoin().coin, layer: this.store.state.layer, ...(this.#inBlock(this.view.xOf(cell.t, this.plotW)) ? { ahead: true as const } : {}) };
    this.#cardMemo.delete('pin'); this.#rest = null; this.invalidateHover();
    return true;
  }

  /**
   * A click on the map that nothing else took (pointerup, after the tools, the anchors and the drawings declined it), mouse and pen, never the
   * second click of a double click: it lets a pinned card on the screen go; else, with the setting On hover, it pins the card under it.
   */
  #unclaimedClick(at: { x: number; y: number }, e: PointerEvent): void {
    if ((e.pointerType !== 'mouse' && e.pointerType !== 'pen') || e.detail > 1) return;
    if (this.#pinRect) { this.#pinBefore = { pin: this.#cardPin, at: performance.now() }; this.#unpinCard(); return; }
    if (this.store.state.cellDetails !== 'hover') return;
    const box = this.#heatBoxAt; if (!box || Math.hypot(box.x - at.x, box.y - at.y) > REST_PX) return;
    const before = this.#cardPin;
    if (this.openCellCard({ t: this.view.tOf(at.x, this.plotW), price: this.view.pOf(at.y, this.plotH) })) this.#pinBefore = { pin: before, at: performance.now() };
  }

  /** The last line of a finger's small box at (x, y): what a tap on it opens (`menuFooter`), or null where the map's menu would have no row. */
  #footerAt(x: number, y: number): string | null { return menuFooter(this.#menuRows(x, y, this.view, true)?.items ?? []); }

  /**
   * Shift+F10 or the Menu key (shortcuts.ts): the map's menu at the crosshair while the pointer is on the map, else at the newest candle's close
   * at the view's middle time; only while the map has the keyboard (nothing else focused, no menu, sheet or window open). False where it opened none.
   */
  keyMenu(): boolean {
    if (typeof document === 'undefined') return false;
    const active = document.activeElement;
    if ((active && active !== document.body && active !== this.overlay) || document.querySelector('.menu, .sheet, dialog[open]')) return false;
    const state = this.store.state, hv = state.hover, pw = this.plotW, ph = this.plotH, v = this.view;
    let px = Number.NaN, py = Number.NaN;
    if (hv && hv.source === 'heat' && !hv.touch && hv.price !== null) { px = v.xOf(hv.t, pw); py = v.yOf(hv.price, ph); }
    if (!(px >= 0 && px <= pw && py >= 0 && py <= ph)) {
      const rows = this.#displayState().candles, close = rows.length ? rows[rows.length - 1]![4] : state.mark.price;
      px = pw / 2; py = Math.max(0, Math.min(ph, v.yOf(close > 0 ? close : (v.p0 + v.p1) / 2, ph)));
    }
    const r = this.overlay.getBoundingClientRect();
    if (!this.#cellMenu(px, py, v.clone(), r.left + this.#left + px, r.top + py, { touch: false })) return false;
    // The browser's own menu, which the same key asks for, is not shown over the map's.
    const stop = (e: Event): void => e.preventDefault();
    window.addEventListener('contextmenu', stop, true); window.setTimeout(() => window.removeEventListener('contextmenu', stop, true), 1000);
    return true;
  }

  /**
   * Bid/ask USD of the rasterised cell under (t, price), and the price its row stands for, or null outside the texture and right of where the
   * heatmap is drawn (`#heatUntil`). Dollars in either units (a raster in coins is put back, times the row's price), so a raster of the units the
   * page has just left never prints as these.
   */
  valueAt(t: number, price: number): { bid: number; ask: number; price: number } | null {
    const g = this.#grid; if (!g || t > this.#heatUntil()) return null;
    const b = g.bounds, x = Math.floor((t - b.t0) / (b.t1 - b.t0) * g.w), y = Math.floor((price - b.p0) / (b.p1 - b.p0) * g.h);
    if (x < 0 || y < 0 || x >= g.w || y >= g.h) return null;
    const i = (y * g.w + x) * 2, rowPrice = gridRowPrice(y, g.h, b.p0, b.p1), k = g.coins ? rowPrice : 1;
    return { bid: g.data[i]! * k, ask: g.data[i + 1]! * k, price: rowPrice };
  }

  // ---- touch ----------------------------------------------------------------------------------------------------------------------

  /**
   * One finger: a tap pins the crosshair and its readouts where it landed (tapping the pin again, or panning, lets it go); holding
   * and then dragging scrubs the crosshair along; a plain drag pans, and keeps going after the lift. A drag that starts on the price
   * axis zooms the price scale, and one on the time axis zooms time. Two fingers pinch: the horizontal separation scales time and the
   * vertical one scales price, about the midpoint, so what is under each finger stays under it. A double tap recentres.
   */
  #touchHandlers(): GestureHandlers {
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {
      // A finger landing ends a fling, and what the hand did before is decided now (as the next frame would), so neither the fling's distance nor
      // a pan's not yet settled is counted into the gesture the finger starts.
      down: () => { this.#stopFling(); if (this.#settlePending && !this.#followHeld()) this.#settleFollow(); },
      tap: p => {
        // A tap on a table (a tablet) shows its buttons and its corner; one elsewhere puts them away.
        const table = this.#tablesFree() ? this.#tableUnder(p.x, p.y, true) : null;
        if (table) { this.#unpin(); this.#hoverTable(table.table.id); return; }
        if (this.#tableHover !== null) { this.#hoverTable(null); return; }
        // Placing an anchor: a tap shows where it would go, and Place here puts it there (a finger covers the candle it lands on).
        if ((this.store.state.vwapAnchoring || this.store.state.profileAnchoring) && p.x >= 0 && p.x <= this.plotW && p.y <= this.plotH) { this.onAnchorPreview?.(this.view.tOf(p.x, this.plotW)); return; }
        // (A finger that stayed longer than this would have been a hold: touch.ts.)
        if (this.#edgeMarkAt(p.x, p.y, true)) { this.#unpin(); this.#pressEdge(p.x, true, performance.now() - 420); swallowClick(); return; }
        if (this.#bands.onHeader(p.x, p.y) || this.#onHiddenTag(p.x, p.y)) { this.onTopProfile(); return; }
        // The pinned card takes a finger's taps too: near its close key (a finger's reach around it) one lets it go, anywhere on it one does nothing.
        const pinned = this.#pinRect;
        if (pinned) {
          const c = pinned.close, card = pinned.card;
          if (p.x >= c.x - 12 && p.x <= c.x + c.w + 12 && p.y >= c.y - 12 && p.y <= c.y + c.h + 12) { this.#unpinCard(); return; }
          if (p.x >= card.x && p.x <= card.x + card.w && p.y >= card.y && p.y <= card.y + card.h) return;
        }
        if (p.x >= 0 && p.x <= this.plotW && p.y <= this.plotH && this.draw?.click(p, false, true)) { this.#drawClickAt = performance.now(); this.#unpin(); return; }
        // A tap on a position's box opens its trader's card; on the box that says the menu, the menu (before the pin's own rule: a box kept inside the map can stand over the pin).
        if (this.#clickDot(p, true)) { swallowClick(); return; }
        if (this.#openTouchBox(p)) return;
        // Elsewhere a tap lets a pinned card go, and does nothing more (one tap, one thing).
        if (pinned) { this.#unpinCard(); return; }
        if (this.#pinActive() && Math.hypot(this.#pin!.x - p.x, this.#pin!.y - p.y) < 28) this.#unpin(); else this.#pinAt(p);
      },
      // A tap on the box soon after the tap that pinned it, near it, is a double tap to the recogniser: still the box's, not a refit.
      doubleTap: p => { if (this.#openTouchBox(p)) return; if (this.draw?.placing || this.store.state.vwapAnchoring || this.store.state.profileAnchoring || performance.now() - this.#drawClickAt < 600) return; this.#unpin(); this.fit(); },
      // A short tick under the finger says the hold registered (where the browser allows it: it wants the page to have been used first).
      hold: p => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); this.#pinAt(p); },
      holdMove: p => this.#pinAt(p),
      panStart: p => {
        this.#unpin();
        if (p.x >= 0 && p.x <= this.plotW && p.y <= this.plotH && this.#takeTable(p, true)) { this.#touchTable = true; return; }
        if (!this.range?.armed && p.x >= 0 && p.x <= this.plotW && p.y <= this.plotH && this.draw?.down(p, true)) { this.#touchDraw = true; return; }
        if (this.range?.armed && p.x >= 0 && p.x <= this.plotW && p.y <= this.plotH) { this.#touchSelect = { start: p, at: p }; this.range.begin(this.#rangePoint(p.x, p.y)); return; }
        this.#panKind = p.y > this.plotH ? 'time' : p.x > this.#w - holdW() ? 'price' : 'map';
        this.#axisDrag = this.#panKind === 'map' ? null : { view: this.view.clone(), x: 0, y: 0 };
      },
      pan: (d, at) => { if (this.#touchTable) { this.#pullTable(at); return; } if (this.#touchDraw) { this.draw?.move(at, false, true); return; } if (this.#touchSelect) { this.#touchSelect.at = at; this.range?.move(this.#rangePoint(at.x, at.y)); return; } this.#touchPan(d); },
      panEnd: v => {
        if (this.#touchTable) { this.#touchTable = false; this.#dropTable(v !== null); return; }
        // No velocity: the gesture was cancelled (a second finger, the browser took it), and the drawing goes back to where it was.
        if (this.#touchDraw) { this.#touchDraw = false; if (v === null) this.draw?.cancelPointer(); else this.draw?.up(); return; }
        const touch = this.#touchSelect;
        if (touch) { this.#touchSelect = null; if (v === null) this.range?.cancel(); else this.range?.end(this.#rangePoint(touch.at.x, touch.at.y), Math.hypot(touch.at.x - touch.start.x, touch.at.y - touch.start.y) < DRAG_MIN_PX); return; }
        const kind = this.#panKind; this.#panKind = null; this.#axisDrag = null;
        if (kind === 'map' && v && !reducedMotion && Math.hypot(v.x, v.y) > 0.08) this.#startFling(v);
        this.invalidate();
      },
      pinchStart: info => this.#pinchBegin(info),
      pinch: info => this.#pinchTo(info),
      pinchEnd: () => { this.#pinch = null; this.invalidate(); },
      cancel: () => { if (this.#touchTable) { this.#touchTable = false; this.#dropTable(false); } if (this.#touchDraw) { this.#touchDraw = false; this.draw?.cancelPointer(); } this.#panKind = null; this.#axisDrag = null; this.#pinch = null; if (this.#touchSelect) { this.#touchSelect = null; this.range?.cancel(); } this.invalidate(); },
    };
  }

  /** The handlers the panes under the map use for the time axis they share: dragging pans it, pinching zooms it, a double tap recentres. */
  timeGestures(): Pick<GestureHandlers, 'down' | 'panStart' | 'pan' | 'panEnd' | 'pinchStart' | 'pinch' | 'pinchEnd' | 'doubleTap' | 'cancel'> {
    const base = this.#touchHandlers();
    // Only time is shared: a finger's height in a lower pane says nothing about price, so it is flattened out of the pinch.
    const flat = (i: PinchInfo): PinchInfo => ({ ...i, mid: { x: i.mid.x, y: 0 }, startMid: { x: i.startMid.x, y: 0 }, start: { ...i.start, dy: 0 } });
    return {
      down: base.down,
      panStart: () => { this.#unpin(); this.#panKind = 'map'; this.#axisDrag = null; },
      pan: d => this.#touchPan({ x: d.x, y: 0 }),
      panEnd: v => { this.#panKind = null; if (v && Math.abs(v.x) > 0.08) this.#startFling({ x: v.x, y: 0 }); this.invalidate(); },
      pinchStart: info => this.#pinchBegin(flat(info)),
      pinch: info => this.#pinchTo(flat(info)),
      pinchEnd: base.pinchEnd,
      doubleTap: () => { this.#unpin(); this.fit(); },
      cancel: base.cancel,
    };
  }

  /**
   * A wheel turn over a pane under the map: it zooms the time axis they share, as the wheel on the map's time strip does (`region: 'time'`), held at
   * the live edge while the map follows the market, else at the pointer (with Alt, the pointer always). Price is the map's alone and is left as it
   * is. `x` is the pointer in the pane's plot and `width` that plot's width, so the pointer is taken as a share of it.
   */
  timeWheel(x: number, width: number, e: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'altKey'>): void {
    const pw = this.plotW, ph = this.plotH, v = this.view, state = this.store.state, mark = state.mark.price;
    const px = Math.max(0, Math.min(pw, x / Math.max(1, width) * pw));
    const zoom = wheelZoom({ region: 'time', shift: false, alt: e.altKey, follow: state.followLive, deltaY: e.deltaY, deltaMode: e.deltaMode, x: px, y: 0, plotW: pw, plotH: ph, view: v, mark, markY: v.yOf(mark, ph), nowX: v.xOf(pageNow(), pw) });
    if (!zoom.time) return;
    v.zoomTime(zoom.time.factor, zoom.time.hold, pw);
    this.#settleAfterZoom(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  /**
   * Which of the columns beside the map is at `x`: the seam between the liquidation column and the profile column (a few px either side of
   * it, while both show), the liquidation column (nearest the map), then the profile column; null for none.
   */
  #besideAt(x: number): 'liq' | 'book' | 'seam' | null {
    const state = this.store.state, pw = this.plotW, liq = liqColumnW(state), book = profileColumnW(state);
    // The seam takes a few px each side; beside a 16 px strip fewer, so most of the strip is still the book's.
    if (liq && book && Math.abs(x - (pw + liq)) <= (book < PROFILE_W ? 4 : 6)) return 'seam';
    if (liq && x > pw && x <= pw + liq) return 'liq';
    return book && x > pw + liq && x <= pw + liq + book ? 'book' : null;
  }

  /** Whether a finger's pin is what is on show now (a tap on a pane under the map replaces it with its own). */
  /**
   * A tap at `p` on the small box drawn for the pinned crosshair that says the menu: open the map's menu (a sheet) about its moment and price.
   * Only while that box is the one on the screen; after a choice the pin is put away. The tap the browser turns into a click after it is kept
   * from landing on the menu just opened under the finger.
   */
  #openTouchBox(p: Pt): boolean {
    const box = this.#touchBox, hv = this.store.state.hover, state = this.store.state;
    if (!box || !hv?.touch || hv.price === null || state.vwapAnchoring || state.profileAnchoring || this.draw?.placing) return false;
    const { rect } = box;
    if (p.x < rect.x || p.x > rect.x + rect.w || p.y < rect.y || p.y > rect.y + rect.h) return false;
    const pw = this.plotW, ph = this.plotH, r = this.overlay.getBoundingClientRect();
    if (!this.#cellMenu(this.view.xOf(box.t, pw), this.view.yOf(box.price, ph), this.view.clone(), r.left + this.#left + p.x, r.top + p.y, { touch: true, done: () => this.#unpin() })) return false;
    swallowClick();
    this.invalidate();
    return true;
  }
  /** A click on the position whose box shows (a mouse: on its circle, where the pointer is; a finger: on its box): its trader's card. */
  #clickDot(p: Pt, touch: boolean, modified = false): boolean {
    const d = this.#dotShown;
    // Only a plain press, and a mouse's inside the plot (a modified click keeps the map's own meaning; the axes are not the circles'). A finger
    // taps the box, which may stand over an axis.
    if (!d || d.touch !== touch || !this.positionsClick || modified || (!touch && (p.x < 0 || p.y < 0 || p.x > this.plotW || p.y > this.plotH))) return false;
    const r = d.rect, on = touch ? !!r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h : Math.hypot(d.x - p.x, d.y - p.y) <= 6;
    if (!on) return false;
    const box = this.overlay.getBoundingClientRect();
    return this.positionsClick(d.x, d.y, this.plotW, this.plotH, touch, { left: box.left + this.#left, top: box.top });
  }
  #pinActive(): boolean { const hv = this.store.state.hover; return this.#pin !== null && (this.#profileHover !== null || this.#tradedHover !== null || (hv?.touch === true && hv.source === 'heat')); }
  /** Drop the pinned crosshair (and the profile comparison), if any. */
  #unpin(): void {
    if (!this.#pin && !this.#profileHover && !this.#tradedHover) return;
    this.#pin = null; this.#profileHover = null; this.#tradedHover = null;
    if (this.store.state.hover?.touch) this.store.set({ hover: null });
    this.invalidate();
  }
  /** Pin the crosshair at `p`: on the map it is the usual crosshair with its readouts, on the profile column the Mirror comparison, anywhere else nothing. */
  #pinAt(p: Pt): void {
    const pw = this.plotW, ph = this.plotH, v = this.view;
    this.#pin = p;
    const column = this.#columnAt(p.x);
    this.#tradedHover = null;
    if (p.x >= 0 && p.x <= pw && p.y >= 0 && p.y <= ph) {
      this.#profileHover = null;
      this.store.set({ hover: { t: v.tOf(p.x, pw), price: v.pOf(p.y, ph), y: p.y, source: 'heat', touch: true } });
    } else if (this.#besideAt(p.x) && p.y >= 0 && p.y <= ph) {
      this.#profileHover = { y: p.y, x: p.x, column: this.#besideAt(p.x)! }; this.store.set({ hover: null });
    } else if (column && p.y >= 0 && p.y <= ph) {
      this.#profileHover = null; this.#tradedHover = { y: p.y, side: column.side, i: column.i }; this.store.set({ hover: null });
    } else { this.#pin = null; this.#profileHover = null; this.store.set({ hover: null }); }
    this.invalidate();
  }

  #touchPan(d: Pt): void {
    const pw = this.plotW, ph = this.plotH, kind = this.#panKind;
    if (kind === 'map') {
      this.view.pan(d.x, d.y, pw, ph); this.#panDx += d.x; this.#panDy += d.y; this.#settlePending = true;
      this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
      return;
    }
    const z = this.#axisDrag; if (!z) return;
    z.x += d.x; z.y += d.y;
    const v0 = z.view;
    if (kind === 'price') {
      // Drag down to zoom out, up to zoom in, about the middle of the scale (the same sense as the right-button drag).
      const mid = (v0.p0 + v0.p1) / 2, span = Math.max((v0.p1 - v0.p0) * Math.exp(z.y * 0.006), this.#priceRef(this.store.state.mark.price) * PRICE_SPAN_SHARE.min);
      this.view.set({ ...v0, p0: mid - span / 2, p1: mid + span / 2 });
    } else {
      const mid = (v0.t0 + v0.t1) / 2, span = Math.max(30_000, (v0.t1 - v0.t0) * Math.exp(-z.x * 0.006));
      this.view.set({ ...v0, t0: mid - span / 2, t1: mid + span / 2 });
    }
    this.#settlePending = true; this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  #pinchBegin(info: PinchInfo): void {
    this.#unpin(); this.#stopFling();
    const pw = this.plotW, ph = this.plotH, v = this.view;
    const mx = Math.max(0, Math.min(pw, info.mid.x)), my = Math.max(0, Math.min(ph, info.mid.y));
    this.#pinch = { view: v.clone(), t: v.tOf(mx, pw), p: v.pOf(my, ph), dx: this.#panDx, dy: this.#panDy };
  }
  #pinchTo(info: PinchInfo): void {
    const z = this.#pinch; if (!z) return;
    const pw = this.plotW, ph = this.plotH, v0 = z.view;
    const sx = axisPinchScale(info.start.dx, info.now.dx), sy = axisPinchScale(info.start.dy, info.now.dy);
    const mark = this.store.state.mark.price || (v0.p0 + v0.p1) / 2;
    const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
    const tSpan = clamp((v0.t1 - v0.t0) / sx, 30_000, 400 * 86_400_000), pSpan = clamp((v0.p1 - v0.p0) / sy, mark * 1e-4, mark * 2);
    const mx = clamp(info.mid.x, 0, pw), my = clamp(info.mid.y, 0, ph);
    const t0 = z.t - mx / pw * tSpan, p1 = z.p + my / ph * pSpan;
    this.view.set({ t0, t1: t0 + tSpan, p0: p1 - pSpan, p1 });
    // Moving the two fingers together is a pan as well: mostly up or down, it decides whether the price is held where it was put (`#settleFollow`).
    this.#panDx = z.dx + info.mid.x - info.startMid.x; this.#panDy = z.dy + info.mid.y - info.startMid.y; this.#settlePending = true;
    this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  /** Carry on panning after the finger lifts, slowing to a stop (about a quarter of a second per e-fold of speed). */
  #startFling(v: Pt): void {
    this.#stopFling();
    const limit = (x: number): number => Math.max(-4, Math.min(4, x));
    let vx = limit(v.x), vy = limit(v.y), last = performance.now();
    const step = (now: number): void => {
      const dt = Math.min(48, now - last); last = now;
      this.view.pan(vx * dt, vy * dt, this.plotW, this.plotH); this.#panDx += vx * dt; this.#panDy += vy * dt; this.#settlePending = true;
      this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
      const decay = Math.exp(-dt / 260); vx *= decay; vy *= decay;
      this.#fling = Math.hypot(vx, vy) < 0.02 || document.hidden ? 0 : requestAnimationFrame(step);
    };
    this.#fling = requestAnimationFrame(step);
  }
  #stopFling(): void { if (this.#fling) { cancelAnimationFrame(this.#fling); this.#fling = 0; this.invalidate(); } }

  /** Whether (`x`, `y`) is on the price scale, the column at the right edge that carries the prices (the profile column beside it is not the scale). */
  #onScale(x: number, y: number): boolean { return y >= 0 && y <= this.plotH && x >= this.#w - AXIS_W; }

  /** The price the span limits are a share of: the current price, or the middle of the view before there is one. */
  #priceRef(mark: number): number { return priceRef(mark, this.view.p0, this.view.p1); }

  /** The price scale is being dragged: `y` pixels below where it began zooms out by exp(0.006 per pixel), holding the price where the drag took hold. */
  #dragScale(y: number): void {
    const z = this.#scaleDrag; if (!z) return;
    const v0 = z.view, ph = this.plotH, ref = this.#priceRef(this.store.state.mark.price);
    const factor = limitFactor(Math.exp((y - z.y) * 0.006), v0.p1 - v0.p0, ref * PRICE_SPAN_SHARE.min, ref * PRICE_SPAN_SHARE.max);
    const anchor = v0.p0 + (1 - z.hold / ph) * (v0.p1 - v0.p0), span = (v0.p1 - v0.p0) * factor, p1 = anchor + z.hold / ph * span;
    this.view.set({ ...v0, p0: p1 - span, p1 });
    z.moved = true; this.#settlePending = true; this.#rasteredKey = ''; this.onView(); this.invalidate();
  }

  #bindInput(): void {
    const el = this.overlay;
    // The map takes the keyboard when pressed (out of the Tab order): Shift+F10 and the Menu key open its menu there, and the menu gives it back.
    el.tabIndex = -1; el.style.outline = 'none';
    // In the plot's coordinates: the columns left of the map are at negative x.
    const local = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left - this.#left, y: e.clientY - r.top }; };
    const touched = () => { this.#settlePending = true; this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate(); };
    // The wheel on the chart zooms time and price together by the same factor (the picture keeps its shape), on the price scale price alone, on the
    // time strip time alone; Shift on the chart zooms time only (`wheelZoom`). Each axis holds still what is being watched: the live edge and the
    // current price while the map follows the market, so it swells and shrinks around them instead of sliding; the point under the pointer on a map
    // moved by hand, and with Alt.
    el.addEventListener('wheel', e => {
      e.preventDefault();
      const { x, y } = local(e), pw = this.plotW, ph = this.plotH, v = this.view, state = this.store.state, mark = state.mark.price;
      const zoom = wheelZoom({ region: regionAt(x, y, pw, ph), shift: e.shiftKey, alt: e.altKey, follow: state.followLive, deltaY: e.deltaY, deltaMode: e.deltaMode, x, y, plotW: pw, plotH: ph, view: v, mark, markY: v.yOf(mark, ph), nowX: v.xOf(pageNow(), pw) });
      if (zoom.price) v.zoomPrice(zoom.price.factor, zoom.price.hold, ph);
      if (zoom.time) v.zoomTime(zoom.time.factor, zoom.time.hold, pw);
      // Alt holds the point under the pointer: a zoom that leaves the current price at the top or bottom or off the map holds it there, so it is not
      // brought back to the middle from under the pointer; one that leaves it in the clear lets it go.
      if (e.altKey && zoom.price && state.followLive) this.#priceHeld = priceAtEdge(v, this.#displayState().mark.price);
      this.#settleAfterZoom(); this.#rasteredKey = ''; this.onView(); this.invalidate();
    }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      this.#lastPointer = e.pointerType;
      if (e.pointerType === 'touch') return;
      const { x, y } = local(e);
      // The plot is from 0 to plotW: the columns left of the map are at negative x and take their own presses. Placing an anchor, a press is
      // a press like any other (a drag pans, a wheel zooms): the anchor is placed by a click, on the release (`pointerup`). Placed on the
      // press, a drag meant to bring older candles into view put the anchor where it began, on today's (a user, 2026-11-10).
      const onPlot = x >= 0 && x <= this.plotW && y <= this.plotH;
      // A press on the pinned card is the card's: its close key lets it go, anywhere else on it neither pans nor pins.
      const pinned = this.#pinRect, inRect = (b: InfoRect): boolean => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      if (pinned && (inRect(pinned.card) || inRect(pinned.close))) { e.preventDefault(); if (e.button === 0 && inRect(pinned.close)) this.#unpinCard(); this.#press = null; return; }
      if (e.button === 0 && (this.#bands.onHeader(x, y) || this.#onHiddenTag(x, y))) { this.onTopProfile(); return; }
      // The levels' stripes with the Select tool or Ctrl, as anything on the plot; their column and the book's beside the map with a plain drag,
      // as the columns by price there.
      if (e.button === 0 && y >= 0 && y <= this.plotH && (x > this.plotW ? y >= (this.#bandSel.at(x)?.top ?? 0) : onPlot && this.range !== null && selects(this.range.armed, e)) && this.#bandSel.down(x, y)) { el.setPointerCapture(e.pointerId); return; }
      if (this.range && selects(this.range.armed, e) && onPlot) {
        this.#bandSel.end();
        // A Mac's Ctrl+click is its right click (not while the tool is armed): decided on the release, by whether the press travelled (a drag
        // stays a selection).
        this.#selecting = { x, y, view: this.view.clone(), travelled: false, menu: !this.range.armed && macMenuClick(e, macPointer()) }; this.range.begin(this.#rangePoint(x, y)); el.setPointerCapture(e.pointerId); return;
      }
      const column = this.#columnAt(x);
      // A selection on the column is a question to the recording: there is none to ask of an estimate from candles (the press pans the chart),
      // and none either while the estimate is wanted and its candles are on their way (it would shade the estimate that replaces the recording);
      // where they cannot come the column is the recording's and a press selects. Nor on an anchored window that holds nothing yet (its first
      // five minutes, or a replay before them): there is no stretch to select.
      const cw = this.#columnWindow();
      // Nor on the column's heading, whose band veils the rows under it: a click on the column's name would have selected a row nobody sees.
      const head = column ? this.#columnHeads.get(`${column.side}|${column.i}`) ?? 0 : 0;
      if (this.range && e.button === 0 && column && y >= head && y <= this.plotH && cw.to > cw.from && !(column.metric === 'volume' && this.#loadedBlocksRange(this.store.state))) {
        this.#bandSel.end(); this.#columnSelect = { y, side: column.side, i: column.i };
        const { from, to } = this.#columnWindow(), band = this.#columnBand(y, y);
        this.range.begin({ t: from, p: band.p0 }); this.range.move({ t: to, p: band.p1 }, { t: from, p: band.p0 });
        el.setPointerCapture(e.pointerId); return;
      }
      if (e.button === 2) { this.#zoomDrag = { x, y, view: this.view.clone(), moved: false, travelled: false }; el.setPointerCapture(e.pointerId); return; }
      if (e.button !== 0) return;
      // A script's table is taken by a press anywhere on it, or sized by its corner (Shift still pans the map under it).
      if (onPlot && !e.shiftKey && this.#takeTable({ x, y })) { this.#press = null; if (this.store.state.hover) this.store.set({ hover: null }); el.setPointerCapture(e.pointerId); return; }
      // A mark on the time axis' edge is pressed like a button; a press on it that travels drags the axis, as beside it.
      if (!e.shiftKey && this.#edgeMarkAt(x, y)) { this.#edgePress = { x, y, at: performance.now(), moved: false }; this.#press = null; this.#drag = { x, y, shift: true, panning: false }; el.setPointerCapture(e.pointerId); return; }
      // The drawing tools come next: a press on the selected drawing's handle or stroke drags it instead of the map.
      if (onPlot && this.draw?.down({ x, y }, false)) { this.#press = null; this.#drawClickAt = performance.now(); el.setPointerCapture(e.pointerId); return; }
      this.#press = onPlot ? { x, y, moved: false } : null;
      if (this.#onScale(x, y)) {
        // Dragging the price scale zooms it (up zooms in, down zooms out) about the current price, or the price under the pointer when that is off the map.
        const v = this.view, ph = this.plotH, mark = this.store.state.mark.price;
        this.#scaleDrag = { y, view: v.clone(), hold: holdPixel({ axis: 'price', pointer: y, size: ph, alt: false, follow: false, mark, markPixel: v.yOf(mark, ph), nowPixel: 0 }), moved: false };
        el.setPointerCapture(e.pointerId); el.style.cursor = 'ns-resize'; return;
      }
      // On the time strip under the plot a drag moves time alone, as with Shift: the price is not on show there (under a maximized pane the strip
      // is all of the map that shows, and a drag on it moved the price out of sight).
      this.#drag = { x, y, shift: e.shiftKey || y > this.plotH, panning: false }; el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const { x, y } = local(e);
      // A mouse moved while the keys had chosen where an anchor goes takes the choice back: the preview follows it again, and a click places
      // where it shows (Sol, review 2026-11-11: the line drawn was the keys' while a click placed at the mouse).
      if (this.store.state.anchorPreview !== null && (this.store.state.vwapAnchoring || this.store.state.profileAnchoring) && (e.movementX || e.movementY)) this.store.set({ anchorPreview: null });
      if (this.#tableHand) { this.#pullTable({ x, y }); if (this.#tableHand.kind === 'move') el.style.cursor = 'grabbing'; return; }
      if (this.#scaleDrag) { this.#dragScale(y); return; }
      // Over a script's table the pointer is the table's: no crosshair under the figures being read, the hand that moves it, its corner.
      const table = !this.#drag && !this.#zoomDrag && !this.#columnSelect && !this.#selecting && !this.#bandSel.dragging && !this.draw?.dragging && this.#tablesFree() ? this.#tableUnder(x, y) : null;
      this.#hoverTable(table?.table.id ?? null, table?.row ?? null, table ? { x, y } : null);
      if (table) {
        const g = gripOf(pinnedAt(table.table.at)); el.style.cursor = table.grip ? (g.right === g.bottom ? 'nwse-resize' : 'nesw-resize') : 'grab';
        this.draw?.leave(); this.#profileHover = null; this.#tradedHover = null; if (this.store.state.hover) this.store.set({ hover: null });
        return;
      }
      const edge = this.#edgePress;
      if (edge && !edge.moved) { if (Math.hypot(x - edge.x, y - edge.y) < DRAG_MIN_PX) return; edge.moved = true; }
      const marked = !this.#drag && !this.#zoomDrag && !this.#columnSelect && !this.#selecting && !this.#bandSel.dragging && !this.draw?.dragging && this.#edgeMarkAt(x, y);
      this.#pointEdge(marked ? x : null);
      if (marked) { el.style.cursor = 'pointer'; this.draw?.leave(); this.#profileHover = null; this.#tradedHover = null; if (this.store.state.hover) this.store.set({ hover: null }); return; }
      if (this.#bandSel.dragging) { this.#bandSel.move(x, y); this.#profileHover = null; if (this.store.state.hover) this.store.set({ hover: null }); return; }
      if (this.draw?.dragging) { this.draw.move({ x, y }, e.altKey, false); const axis = this.draw.dragAxis; el.style.cursor = axis === 'p' ? 'ns-resize' : axis === 't' ? 'ew-resize' : 'grabbing'; return; }
      const press = this.#press;
      if (press && !press.moved && Math.hypot(x - press.x, y - press.y) >= DRAG_MIN_PX) press.moved = true;
      if (this.#columnSelect && this.range) {
        const { from, to } = this.#columnWindow(), band = this.#columnBand(this.#columnSelect.y, y);
        this.range.move({ t: to, p: band.p1 }, { t: from, p: band.p0 });
        this.#tradedHover = { y, side: this.#columnSelect.side, i: this.#columnSelect.i }; this.invalidate();
        return;
      }
      if (this.#selecting && this.range) {
        this.#selecting.travelled = travelled(this.#selecting.travelled, this.#selecting, { x, y });
        this.range.move(this.#rangePoint(x, y));
        if (x >= 0 && x <= this.plotW && y <= this.plotH) this.store.set({ hover: { t: this.view.tOf(x, this.plotW), price: this.view.pOf(y, this.plotH), y, source: 'heat' } });
        return;
      }
      const hit = this.#columnAt(x), overColumn = hit !== null && y >= (this.#columnHeads.get(`${hit.side}|${hit.i}`) ?? 0) && y <= this.plotH;
      const onPlot = x >= 0 && x <= this.plotW && y <= this.plotH;
      // The drawing tools follow the pointer: the next point's preview with a tool armed, else what of the drawings is under it.
      if (onPlot && !this.#drag?.panning) this.draw?.move({ x, y }, e.altKey, false); else if (!onPlot) this.draw?.leave();
      const drawHover = onPlot && !this.draw?.placing ? this.draw?.hover ?? null : null;
      el.style.cursor = this.#onScale(x, y) ? 'ns-resize' : this.#bands.onHeader(x, y) || this.#onHiddenTag(x, y) ? 'pointer'
        : drawHover ? (!this.draw!.canDrag(drawHover.id) ? 'pointer' : drawHover.part === 'handle' ? (drawHover.axis === 'p' ? 'ns-resize' : drawHover.axis === 't' ? 'ew-resize' : 'grab') : drawHover.id === this.draw!.selected && drawHover.part === 'stroke' ? 'move' : 'pointer')
        : overColumn || (x > this.plotW && y >= (this.#bandSel.at(x)?.top ?? Infinity) && y <= this.plotH) || ((this.range?.armed || this.store.state.vwapAnchoring || this.store.state.profileAnchoring || this.draw?.placing) && onPlot) ? 'crosshair' : '';
      if (this.#zoomDrag) {
        // Drag right zooms the time axis in, drag up zooms the price axis in (left/down zoom out).
        const z = this.#zoomDrag;
        z.travelled = travelled(z.travelled, z, { x, y });
        this.view.set(zoomedView(z.view, z, { x, y }, this.plotW, this.plotH, this.#priceRef(this.store.state.mark.price))); z.moved = true; this.#settlePending = true;
        this.#liveMargin = this.view.t1 - pageNow(); this.#rasteredKey = ''; this.onView(); this.invalidate();
        return;
      }
      if (this.#drag && (this.#drag.panning || !this.draw?.placing || press?.moved)) {
        const dx = x - this.#drag.x, dy = this.#drag.shift ? 0 : y - this.#drag.y;
        this.view.pan(dx, dy, this.plotW, this.plotH); this.#panDx += dx; this.#panDy += dy; this.#drag.x = x; this.#drag.y = y; this.#drag.panning = true; touched();
      }
      if (x >= 0 && x <= this.plotW && y <= this.plotH) this.store.set({ hover: { t: this.view.tOf(x, this.plotW), price: this.view.pOf(y, this.plotH), y, source: 'heat' } });
      else this.store.set({ hover: null });
      const beside = this.#besideAt(x), column = this.#columnAt(x);
      this.#profileHover = !this.#drag && beside && y >= 0 && y <= this.plotH ? { y, x, column: beside } : null;
      this.#tradedHover = !this.#drag && column && y >= 0 && y <= this.plotH ? { y, side: column.side, i: column.i } : null;
      this.invalidateHover();
    });
    el.addEventListener('pointerup', e => {
      if (e.pointerType === 'touch') return;
      if (this.#tableHand) { this.#dropTable(); this.#tableLeft = local(e); el.style.cursor = 'grab'; if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); return; }
      if (this.#bandSel.dragging) { this.#bandSel.up(); if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); return; }
      if (this.draw?.dragging) { this.draw.up(); if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); el.style.cursor = ''; return; }
      const column = this.#columnSelect;
      if (column && this.range) {
        // A click without a drag selects the one row under it.
        const { y } = local(e), { from, to } = this.#columnWindow(), band = this.#columnBand(column.y, y); this.#columnSelect = null;
        this.range.end({ t: to, p: band.p1 }, false, { t: from, p: band.p0 });
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
        return;
      }
      const sel = this.#selecting;
      if (sel && this.range) {
        const { x, y } = local(e); this.#selecting = null;
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
        // A Mac's Ctrl+click that did not travel: the map's menu about the press, and the selection it began put away.
        if (sel.menu && !travelled(sel.travelled, sel, { x, y })) { this.range.cancel(); this.#cellMenu(sel.x, sel.y, new View(sel.view), e.clientX, e.clientY, { touch: false }); this.invalidate(); return; }
        this.range.end(this.#rangePoint(x, y), Math.hypot(x - sel.x, y - sel.y) < DRAG_MIN_PX);
        return;
      }
      // A press that did not move is a click: it places the anchor being placed; else the drawing tools place a point, or select (or let go
      // of) a drawing.
      const press = this.#press; this.#press = null;
      const edge = this.#edgePress; this.#edgePress = null;
      if (edge && !edge.moved && e.button === 0) this.#pressEdge(edge.x, false, edge.at);
      const anchoring = this.store.state.vwapAnchoring || this.store.state.profileAnchoring;
      if (press && !press.moved && e.button === 0 && anchoring) {
        const at = this.view.tOf(local(e).x, this.plotW);
        this.#drawClickAt = performance.now();   // the double click this may begin does not refit the chart (Sol, review round 2)
        if (this.store.state.vwapAnchoring) this.onAnchor?.(at); else this.onProfileAnchor?.(at);
      } else if (press && !press.moved && e.button === 0) {
        // Then the drawing tools, which place a point, or select (or let go of) a drawing; a click none of them took is the cards' (`#unclaimedClick`).
        const at = local(e);
        if (this.draw?.click(at, e.altKey, false)) this.#drawClickAt = performance.now(); else if (!this.#clickDot(at, false, e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)) this.#unclaimedClick(at, e);
      }
      // A right click that did not travel (`travelled`, for good once it went `DRAG_MIN_PX`): the map's menu about the cell under the press, the
      // view put back from any pixel the press zoomed (heatmap/cell-menu.ts). On the release, so a right drag (a zoom) never opens it on any system.
      const zd = this.#zoomDrag;
      if (zd && e.button === 2 && !travelled(zd.travelled, zd, local(e))) {
        this.view.set(zd.view); this.#zoomDrag = null; if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
        this.#cellMenu(zd.x, zd.y, new View(zd.view), e.clientX, e.clientY, { touch: false });
        this.invalidate();
        return;
      }
      const moved = !!this.#drag?.panning || !!this.#zoomDrag?.moved;
      this.#drag = null; this.#zoomDrag = null; this.#scaleDrag = null; el.style.cursor = this.#onScale(local(e).x, local(e).y) ? 'ns-resize' : ''; if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      // Let go of the map: the next frame decides whether it follows on (`#settleFollow`).
      if (moved || this.#settlePending) this.invalidate();
    });
    el.addEventListener('pointercancel', e => {
      if (e.pointerType === 'touch') return;
      this.#press = null; this.#edgePress = null; this.#dropTable(false); this.draw?.cancelPointer(); if (this.#bandSel.dragging) this.#bandSel.cancel();
      // A drag the browser took away ends here, so the map is not left waiting on a hand that has gone.
      if (this.#drag || this.#zoomDrag || this.#scaleDrag) { this.#drag = null; this.#zoomDrag = null; this.#scaleDrag = null; this.invalidate(); }
    });
    el.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') return; this.#pointEdge(null); if (!this.#tableHand && !(e.relatedTarget instanceof Node && this.#tableTools.contains(e.relatedTarget))) this.#hoverTable(null); if (!this.draw?.dragging) this.draw?.leave(); if (!this.#scaleDrag) el.style.cursor = ''; this.#profileHover = null; this.#tradedHover = null; if (!this.#drag && !this.#zoomDrag) { this.store.set({ hover: null }); this.invalidateHover(); } });
    // A double click on the plot maximizes the map to the whole screen, or gives the panels back, where there is something to fold away (a pane
    // under it or a column beside it; TradingView's, Karl 2026-11-17); on its axes and columns, or with nothing to fold, it recentres the map. Neither while a tool is armed or when it
    // selected a drawing (its first click was the drawing tools').
    el.addEventListener('dblclick', e => {
      // A finger's double tap is the map's own gesture (it recentres, `doubleTap`).
      if (this.#lastPointer === 'touch' || this.draw?.placing || this.store.state.vwapAnchoring || this.store.state.profileAnchoring || performance.now() - this.#drawClickAt < 600) return;
      const at = local(e), pinned = this.#pinRect;
      if (this.#tableUnder(at.x, at.y)) return;   // a table's, like a press on it
      // On the pinned card it is the card's (its presses are); else its first click may have pinned a card, which the double click puts back.
      if (pinned && at.x >= pinned.card.x && at.x <= pinned.card.x + pinned.card.w && at.y >= pinned.card.y - CLOSE_TAB && at.y <= pinned.card.y + pinned.card.h) return;
      if (this.#pinBefore && performance.now() - this.#pinBefore.at < 600) { this.#cardPin = this.#pinBefore.pin; this.#pinBefore = null; this.#cardMemo.delete('pin'); this.invalidateHover(); }
      if (!this.store.state.rangeTool && at.x >= 0 && at.x < this.plotW && at.y >= 0 && at.y < this.plotH && this.onMaximize()) return;
      this.fit();
    });
    bindTouch(el, new GestureRecognizer(this.#touchHandlers()), () => this.#left);
    // Esc lets the pinned card go: one press, one thing, so not while a window, a menu or a panel is open (each takes its own Esc first), nor
    // in a field, nor once something else used the key.
    if (typeof window !== 'undefined') window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !this.#pinRect || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as { tagName?: unknown; isContentEditable?: unknown } | null;
      if (target && (target.isContentEditable === true || (typeof target.tagName === 'string' && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))) return;
      if (document.querySelector('dialog[open], .menu, .panel, .sheet, .look-studio-host')) return;
      e.preventDefault(); this.#unpinCard();
    });
  }
}

/** The Liquidations layer is worked out at most this often while the view moves (liq-heat.ts: some 50 ms a time). */
const HEAT_EVERY_MS = 150;
/** How long after a redraw of the Liquidations layer the view counts as at rest. */
const HEAT_REST_MS = 220;

/** A CSS colour's red, green and blue as the canvas reads it (the palette's colours come in any CSS form). */
function rgbOf(ctx: CanvasRenderingContext2D, css: string): [number, number, number] {
  ctx.fillStyle = '#000'; ctx.fillStyle = css;
  const v = String(ctx.fillStyle);
  if (v[0] === '#') { const n = parseInt(v.slice(1, 7), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  const m = v.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : [128, 128, 128];
}


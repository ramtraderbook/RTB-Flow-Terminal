# Footprint signals UI (T18, T19)

Pure detectors and their incremental cache live in `src/app/footprint/signals/` (`docs/rtb/footprint-signals.md`). This fork's
drawing, settings, hover, legend and status modules live beside them but outside that directory:

- `signal-settings.ts` — optional additive `FootprintSettings` fields (`signalExhaustion`, `signalUnusual`, `signalOrders`,
  `signalPocPath`, `signalMinOrderUsd`), absent by default and validated field by field in `readFootprint`, carried in layouts.
  `signalReserve` is 14 px while any of the three end-piece mark switches is on (0 for the path alone, 0 with every switch off).
  The default smallest large order is `SIGNAL_DEFAULT_ORDER_USD = 1_500_000` (BTC-sized, scaled with the coin), chosen from live
  data (see `docs/rtb/footprint-signals.md`); the recording floor remains $25,000.
- `signal-geometry.ts` — reserves the 14 px end piece in `signalRowLayout` (identity with switches off, S3) and places each row's
  marks. A single mark uses its full size: side pennant ~8 x 7.6 px (`SIGNAL_SHAPE.orders`), exhaustion tabs 8.2 x 8.9 px,
  unusual tab 7.6 x 8 px. A row with both order sides draws two pennants: alone on its row the mark grows
  from 9 px up to 13 px (two 6 px pennants) where the row has room. When marks are stacked (including a candle row's two order sides), they keep full size where the
  row has room and otherwise scale down together (never below 0.5) so all fit, otherwise lower priorities drop (`orders > exhaustion > unusual`) and never shrink into
  the number column. Every placed mark carries a `halo` box expanded by `SIGNAL_HALO_PX = 1` px on every side; halo boxes of
  stacked marks stay at least `SIGNAL_STACK_GAP_PX = 1` px apart, so ink shapes are 3 px apart (clear pixel between stacked
  marks, including exhaustion tabs and the pennant), and both halo and ink stay wholly inside the row and the candle's own end
  piece (`colRight` includes `view.xOf(t, pw)`). The outer halo starts at the old ink x offsets (1.0/1.3/1.5 px), so a halo is
  never nearer to a figure than the old mark ink and the ink itself is 1 px farther. `exhaustionTabWidth` shrinks tabs toward
  the extreme.
- `signal-view.ts` — `SignalsView` builds the view's `SignalsFrame` on the detectors' incremental cache (bars in view only; print
  book filtered to counted markets and, in replay only, orders up to the moment shown; per-bar coverage kept apart as not loaded,
  coverage not reaching this candle or size, and confirmed cap; not-judged answers kept apart from nothing found; live orders never cut
  by a slow PC clock). Coverage is cached per print-book revision/version and view, not re-read on idle frames. An unchanged frame returns the same
  maps/objects with zero detector work. Every switch off clears the last frame so no stale hover text remains. `SignalsFrame` has `exhaustion`, `unusual`, `orders`, `coverage`, `unjudged`, `path`.
- `signal-draw.ts` — draws the three marks after bars and numbers in every painter (default bars and the three styles), each with its own opacity (the numbers' level when numbers print, else the bars' level, the same in every style, never the canvas opacity left by the last row; JD-B-101): shrinking
  tabs (exhaustion), solid neutral tab (unusual), solid side-coloured pennants (large orders buy/sell, both stacked with a 1 px
  ink gap). Every shape is painted over a **solid panel-colour halo** (the panel colour, `candleHalo(p)` = `p.panel`, `SIGNAL_HALO_PX = 1` px
  outside the ink, opaque at full presence) before its ink; neutral ink uses `footprintText`; side pennants use `numberInk`, which
  in Footprint mode is the heat-adjusted 4.5:1 ink. Marks fade with `lod.barAlpha` (presence = clamp(barAlpha/0.25)) and are
  omitted when numbers do not print unless the row is still at least 9 px tall. Approximate candles draw hollow/outlined forms
  (halo stroke wider than the ink stroke). Only `markedRows` (at most the strongest 3 rows / the 3 strongest rows per candle by sum of large orders) are
  marked; the hover still reads all rows. The mark's absolute x is the candle's own column right plus the end-piece offset (never
  a fixed x shared by all candles).
- `signal-path.ts` — point-of-control path between candles: thin line in `levelColorOf(settings.levelColor, p)` along each exact
  candle's POC row base (through the reserved end piece when present), connectors in the free gap between columns with nodes;
  incomplete/missing POC breaks it. Drawn in `candle-underlay.ts` before rows and candles, so it never crosses a figure.
- `signal-hover.ts` — row hover lines in plain words with figures: exhaustion equal-price-band volumes (inside to extreme) with each band's share of the candle, all counted markets together, both extremes when they share a drawn row,
  (or “Range too small to judge” / Spanish “rango demasiado chico para juzgar” where not judged), unusual volume/ratio/sigma/
  threshold with “much more volume than the rows of recent candles”, large orders count/sum/largest, POC path (the join sentence only where a segment exists; an isolated point is not said joined, and one segment names the side it joins), not-judged reason, and large-order coverage states kept apart (not loaded, coverage not reaching this candle or size, confirmed cut). `appendCandleLevelLines` accepts the signal lines as a tail so the popup refits venue lines to fit.
- `signal-status.ts` / `signal-panel.ts` — the Footprint panel **Signals*** section: four switches (exhaustion, unusual cells,
  large orders in their cell, POC path), the page's size row for the smallest large order (floor $25,000, default $1.5M, coin-
  scaled), the six-item legend drawn like the system B artboard, and two live one-line notes (not judged; large orders
  cut/uncovered) plus the honesty note and the data-chosen default note. The legend CSS lives only in
  `src/rtb/mode/footprint-mode.css`.
- Mode: entering applies the one remembered `signals` switch (default true) to all four fields, leaving restores each still equal
  to what the mode applied, boot restore uses the same guard, and layouts carrying footprint settings drop the mode's signal patch.
  The mode's Auto width uses `numberSlotWidth(size, 14)` while its signals switch is on; number fit (`numberFitSlotPx`,
  `numberFits`, `effectiveNumberSize`) accounts for the reserve.

Contrast: `tests/rtb-footprint-signals-final.test.mts` checks every palette's neutral, buy and sell mark inks against the panel
halo (>=3:1 outside the mode, >=4.5:1 for the mode's heat-adjusted inks) and, at every heat strength (off/faint/soft/medium) and
every ramp position, against the opaque panel halo over the heat, as the numbers are checked.

Honesty: forming/incomplete candles are approximate (hollow/outlined, omitted from path), detectors' cut/uncovered and not-judged
answers are displayed, and no claim of a pull, hidden order, delta at the extreme or intra-minute path is made. Outside all
switches the drawing is identical to upstream's (S3 golden fixture).

## Fixed fine load for exhaustion

`signal-fine.ts` holds the pure rule: `signalFineStep(tfMs, fine, price)` scales the target with the coin's price like the
page's own 1-2-5 grid (`gridStepFor(price)`), rounded to a whole multiple of the recorded fine step. At BTC's $10 grid this gives
**$1 at 1m, $2 at 5m and 15m, $5 at 1h, $10 at 4h, $20 at 1d**; at ETH around $3,000 (grid $0.50, fine $0.025) it gives $0.05,
$0.10, $0.10 and $0.25. It never depends on zoom or the grouping. `signalFineWant(view, tfMs, margin)` asks only for the view's
whole candles plus `SIGNAL_FINE_MARGIN_BARS` (2) candles on each side.

`SignalHost` (new module, keeping upstream hooks tiny) keeps a second `FootprintData` (`fine`) loaded through the same footprint
route with that fixed row step, only while **Exhaustion at the extremes** is on, the footprint draws, its marks can draw at the
current level of detail (bars present and numbers or tall enough rows) and the view spans at most `signalFineMaxCandles(plotW)`
candles (`signalFineMaxCandles(plotW)`: one candle per `SIGNAL_FINE_MIN_CANDLE_PX` 12 px of map width plus `SIGNAL_FINE_VIEW_MARGIN`
6, hard safety cap `SIGNAL_FINE_SAFETY_CANDLES` 1,000; `SIGNAL_FINE_MAX_CANDLES` 150 without a width): 15-22 px candles on a
2,758 px map ask, while a zoomed-out week at 5m (2,016 candles) asks nothing
The load is bounded by `withFootprintDeadline` (60 s deadline, 5 s backoff doubling to 30 s): on timeout the request's own signal
is aborted (the map's fine load carries it through `hub.footprint`, the source and `ChartHistory`; one caller's abort never cancels
the shared grid answer), a cancellable source frees its slot at once, a non-cancellable one (the browser engine) has its slot
abandoned after 5 s so the loader always asks again, at most two slots are live (probes are serialized after an abandoned slot),
and a late answer is dropped (JD-A-101, JD-B-103). It keeps its own budget
and settled bars, is cleared when exhaustion is off, and follows `olderChanged`/`lateHours` like the other loads.
`signalUnusualFrom` extends the footprint load backward by the allowed recent stretch (`length × span factor` = 60 slots, never beyond the week kept; nothing extra on 1d) while
**Unusual cells** is on, so the live map actually holds the baseline those cells are judged against even with holes in the recording. `SignalsView.frame`
reads exhaustion from that fine data (falling back to the drawn data only when no fine load is supplied, e.g. old adapter tests),
draws the mark at the drawn row that holds the fine extreme (by the middle of the fine row, never the nearest row boundary), and passes the fine step so hover figures and prices are the fine
ones. When the fine load is absent (step 0 / no bars), or the detector answers
`judged: false`, the row is reported as **not judged** (reason `fine-loading` while it is in flight or not answered yet, `fine-missing`
where the source gave no fine rows, `range` or `history`), apart from “judged, nothing found”: the panel's one-line note says
`Not judged on some candles:` plus the plain reasons, and the row hover says “Still loading fine rows…” from “No fine rows from
this source”, and “Range too small to judge” where the range cannot resolve the bands (JD-B-106).

Measured on the live local server `http://127.0.0.1:8787` with GET only (Hyperliquid BTC-PERP, 16 candles per question: a
12-candle mode view plus the 2-candle margin each side): 5m at the fixed $2 step returned 29,114 bytes in 2.2 ms (1.8 ms repeat);
1m at $1 returned 13,070 bytes in 1.2 ms; 1h at $5 returned 45,324 bytes in 4.2 ms. The mode's 2–12 visible candles are therefore
a small question, well inside the signal load's own budget.

## Real painter overlap sweep

`tests/rtb-footprint-signals-ui.test.mts` records every figure box and every mark box through the real `footprintLayout` /
`signalRowLayout` and the real painters (default bars and the three styles), across all styles, all three number sizes, every
integer slot 109–400 px, one closed and one forming candle, checking every mark stays in its candle's end piece and never
overlaps a printed figure. This replaced the earlier test that accepted marks drawn at a fixed x.

`tests/rtb-footprint-overlap.test.mts` is the optional real-browser version (skipped unless `RTB_OVERLAP_PROOF=1`; it locates an
installed Chrome/Chromium or `FP_CHROME`, so it downloads no browser). It runs the live page from Vite dev against the loopback
live server's GET/WS data, hooks the map overlay canvas's text and shape calls, and sweeps every combination of 360, 390, 412,
820, 1366 and 1920 px wide; Normal, Medium and Large numbers; the four styles; 1m, 5m, 15m and 1h; and coins and dollars
(576 configurations), on real frames containing closed candles and the live candle. Measured 2026-12-24: 981 frames (921 with
marks), 46,931 footprint figures and 36,603 mark boxes checked, 0 hits. In the same live page, request counts with signals off
matched `5daff606` (enter 13, pan 7, zoom 6, two paired rounds); signals on added one prints answer and one footprint answer on
entering (15–16), with pan and zoom request counts at or below the baseline. Forced full redraws in the mode at 412×915 with
CPU 4× throttling over four paired rounds gave frame intervals (median / 95th percentile): signals off 116.7 / 166.6 ms and
signals on 116.6 / 166.6 ms.

The fine load has its own `SignalsCache`: sharing one with the drawn rows reset both on every frame, so an unchanged frame
recomputed everything. An unchanged frame with a fine load now returns the same frame object.

`HeatPane.footprintCellUnder` widens the row hit to `SignalHost.hitWidth(layout)` (the column plus its reserved end piece), so
pointing at a mark in the 14 px end piece shows that row's hover (JD-B-102). The exhaustion switch, legend and tooltip say exactly
3 equal price bands (not “3 or more”; JD-B-107).

Unusual cells and large orders are read from the drawn rows; `signal-row-step.ts` publishes that step (or, with the footprint
hidden, the one it would draw) so their alerts judge the same rows. When no map step has been published yet (a phone opened on a tab
that covers the map), the alerts work out a sound step of their own (`fallbackSignalRowStep`) from the fine step for the price, the
recent contiguous candles' fitted price span, the plot's likely height on the screen (counting the compact bar's hidden timeframe row
on an upright phone covering tab), the number size and the grouping setting (`docs/rtb/footprint-signals.md`); the map's published
step rules as soon as it draws.

## Alerts in the Sounds panel (T21)

`src/app/footprint/signal-alert-panel.ts` appends the **Footprint signals** rows to the Sounds panel: the three alert
switches (`sounds.panels.footprint.exhaustion|unusual|orders`, all off), the order alert's own **Smallest order to alert
(USD)** threshold (`sounds.panels.footprint.minOrderUsd`, default BTC-sized $5M, scaled with the coin) and the marks'
**Smallest large order** (`state.footprint.signalMinOrderUsd`, default $1.5M); the notes say the order alert has a size of its own
($5M) above the marks' ($1.5M; JD-A-105), the two-minute settlement wait, that the footprint need not be shown, that bars load only
while a switch is on, that a hidden tab whose timers slow to about once a minute still alerts for the candle settled since its
last tick while the 90 s gap is only a heuristic and a phone in a pocket or a suspended tab may miss alerts; a tab asleep for
minutes misses those candles (JD-B-104), that nothing fires in a replay, and that unusual cells need 30 recorded candles (not on 1d). Returning from replay, another coin, market set or timeframe, sounds off or sleep arms afresh, so only candles that settle
while the alerts are active and watched alert; the order alert's orders are private rows of its own (it never touches the hub's
book or floors), the hub is handed to the loader when `main.ts` builds the alerts (one marked line), an unanswered request stops
holding the loader after 60 s and its late answer is dropped, the alert's print call asks `printsOf` for the chart's markets alone
where available, else narrows a cut answer by size and judges the 5,000 cap on the answer before filtering by market (so an old
server's cut still warns in Recent; JD-A-104), the footprint bars and alert print requests have the same aborting 60 s deadline,
30 s backoff cap and 5 s abandonment for a source that ignores the signal (JD-A-101), and a pending candle stays judgeable until
120 s after settlement so a 20-45 s answer still alerts it once, late and with its own candle, the hover and the alerts say one order or several with `tn()` (the
unusual alert's `marked {n}` included; JD-B-108), coverage
and the per-answer stamp come from the hub's own answer evidence, and a flat baseline omits sigma. The alert switches are also
persisted in `state.sounds` (read field by field by `readPanelSounds`) and obey the
master Sounds switch, the four-sounds cap, the Recent list and Notify's Panel alerts switch and sender lock.

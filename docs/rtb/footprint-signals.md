# Footprint signals* (T16/T18/T19)

Pure detectors for the chosen Footprint analytics (S18/S19/S20), implemented under `src/app/footprint/signals/`; the drawing,
settings, hover and status live outside that directory (`docs/rtb/footprint-signals-ui.md`). Every detector reads the footprint
rows in **dollars** on the loaded row step; the page's units (`usd` / coin) do not change a detector's values. Each result carries
`exact`: true only for a closed candle with every minute recorded and settled (`!valueApprox`), false for forming, settling,
partial or unknown-coverage candles. Exactness is judged from each bar's **own** start and length (`bar.t + tfMs`, settled at
`bar.t + tfMs + FOOTPRINT_SETTLE_MS`), never from timeframe-aligned clock buckets, so custom candle starts work.

There are three mark detectors (exhaustion at the extremes, unusual cells, large orders in their cell) and the
point-of-control path between candles.

## API for the drawing task

Pure detectors (`exhaustionOf`, `unusualOf`, `bigOrdersOf`, `pocPathOf`) remain available for one-off calculations. The drawing
uses the incremental cache, which keeps results per bar and works only on what changed.

```ts
import { SignalsCache, signalsCache } from './signals/cache.ts';
// ctx = { step, tfMs, now, sourceNow?, replay? }; `times` is the view's bar starts (sorted or not).
cache.exhaustion(data, ctx, options?, times?)        // ReadonlyMap<t, ExhaustionResult>
cache.unusual(data, ctx, options?, times?)           // ReadonlyMap<t, UnusualResult | undefined>
cache.pocPath(data, ctx, times?)                     // PocPathResult
cache.bigOrders(data, prints, printsRevision, ctx, options, times?) // ReadonlyMap<t, BigOrdersResult>; options.cut is REQUIRED
// Per bar on demand (same options/semantics):
cache.exhaustionAt(data, t, ctx, options?)
cache.unusualAt(data, t, ctx, options?)
cache.pocPointAt(data, t, ctx)                       // PocPoint | null | undefined
cache.bigOrdersAt(data, t, prints, printsRevision, ctx, options) // options.cut is REQUIRED
```

- **On demand / incremental.** `times` restricts a map call to the bars in view (absent requested times are skipped and never blank
  the answer); `unusual` seeds its rolling baseline from the exact bars just before the first requested bar (their rows are read,
  their results are not computed). Calling with `times` omitted asks for all loaded bars. Per-bar getters return the cached object
  (same reference while unchanged).
- **Cache invalidation.** A bar's result is kept while its data, `step`, detector options, timeframe and relevant prints are the
  same. A new load version refreshes only bars whose data actually changed (bars are compared by object reference, rows
  reference/length, minutes, parts and row-content hash; `FootprintData` replaces changed bars rather than mutating them).
  Unchanged bars are not re-hashed or recomputed. `work` counts detector invocations per detector (`exhaustion`, `unusual`,
  `bigOrders`, `pocPoint`); `computations` is their sum. The change log is bounded at 64 entries; a baseline older than its
  oldest entry is conservatively treated as affected and recomputed.
- **Parts parsing.** Per-market `parts` are parsed only by the exhaustion detector that needs them. Unusual cells and the POC
  path read rows without touching `parts`, keeping the cache fast.
- **Late trade / settled-bar changes.** A new bar object at the same key with changed rows or parts clears that bar's relevant
  results and adds a change-log entry. Unusual results are validated lazily: the changed bar and every later bar whose stored
  recent baseline holds it recompute; bars beyond that baseline keep their cached objects. A minutes-only change keeps detector
  bodies and refreshes `exact` everywhere.
- **Live update.** Changing the candle under way and the one just closed works out only those bars; the rest of a day is not
  recomputed. An unchanged frame returns the same cached maps/results with no detector work. Live large-order results are never
  cut by the PC clock (`ctx.now` cuts only when `ctx.replay` is true), so a slow PC clock never hides live orders or causes work
  on idle clock ticks.
- **POC path.** Per-bar POC values are cached; `pocPath` assembles points/segments for the requested bars (include one bar before
  the view if the segment entering the view is wanted). `pocPointAt` returns `undefined` for an absent bar and `null` when it has no
  POC.
- **Replay.** With `ctx.replay: true`, big orders ignore prints after `ctx.now` in both the pure detector and the cache; moving
  the page clock back or forward invalidates only the answers whose cutoff changed.

## Rules and defaults (plain words)

### 1. Exhaustion at the extremes — `EXHAUSTION_DEFAULTS = { minRows: 3, minStartShare: 0.05, strict: true, zoneShare: 0.15, minShrink: 3 }`

- **Aggressor volume:** buys at the high, sells at the low.
- **Equal price bands:** take the outer `zoneShare` (default **15 %**) of the candle's traded price span (from the bottom of the
  lowest traded row to the top of the highest) and split it into `minRows` (default **3**) **equal price bands**. A row that
  straddles a band edge contributes its aggressor volume by the share of its price range lying in each band, so a 21-row and a
  26-row candle with the same price profile judge alike and a nearby row step keeps the same marks far more often.
- **Rule:** aggressive volume must be positive in every band and shrink from the inside band toward the extreme band by band
  (`strict: true`: strictly `>`; false allows ties). The inside-most band must hold at least `minStartShare` (default **5 %**) of
  the candle's total volume and at least `minShrink` (default **3×**) the extreme band's aggressive volume. Empty/dust rows
  (under 0.01 % of the candle's volume) do not set the extreme.
- **Same market:** where the bar carries per-market `parts`, markets whose own aggressor volume is positive and shrinks in every
  band must together hold at least **half** of the zone's aggressor volume; otherwise the run is only markets' price offsets and
  is rejected. `partsChecked` says whether parts were checked; where absent the aggregate rule is used and `partsChecked: false`.
- **Not judged:** a one-row candle, no traded span, or a price span narrower than one loaded row per band
  (`bandPrice < rowStep`) is not judged (`judged: false`, `high/low: null`), apart from judged-and-nothing-found. The hover says
  “Range too small to judge” (Spanish “rango demasiado chico para juzgar”).

### 2. Unusual cells — `UNUSUAL_DEFAULTS = { length: 30, mult: 3.5, maxCells: 3 }`

- **Rule:** collect the positive row volumes of the previous `length` (default **30**) fully recorded closed candles that fall in
  the recent stretch `[bar.t - 2 × length × tfMs, bar.t)` (twice the span those candles cover). At least `length` exact candles in
  that stretch are required. Every positive current cell is judged against that pooled distribution with the shared anomaly rule:
  volume strictly above `mean + mult × population sd` (two-pass arithmetic, default `mult = 3.5`). Every row of the recent candles
  is an observation; a brand-new price level is judged like any other, and the current candle never enters its own baseline.
- **Cap:** keep at most the `maxCells` (default **3**) strongest cells of a candle, ranked by sigma then volume, returned ascending
  by price. This keeps one volume spike from lighting a third of a candle's rows and keeps a phone candle calm.
- **Not judged:** `undefined` when fewer than `length` exact candles lie inside the time-limited stretch, or the pooled baseline
  has fewer than `WARMUP` (12) row values. A long hole therefore leaves no baseline instead of reaching before it. A
  forming/incomplete current candle still yields cells with `exact: false`.

### 3. Big orders in their cell — `BIG_ORDER_FLOOR_USD = 25_000`, `SIGNAL_DEFAULT_ORDER_USD = 1_500_000`

- **Rule:** recorded market orders with `usd >= minUsd` (the page's chosen floor, default **scaled $1.5M**; see below) whose `t`
  (first fill) is in `[bar.t, bar.t + tfMs)`, and in replay only `t <= ctx.now`, placed in the candle where they started and the
  row of their **start price**: a buy at its lowest fill (`lo ?? price`), a sell at its highest fill (`hi ?? price`), as the
  recorder's own order counts do (`binOf` on `step`). Several venues' prints add together. Result rows (ascending low) have
  `{ count, sum, largest }` per side (`buy`, `sell`); orders under the floor and outside the candle are ignored.
- **Clock:** live pages keep every held print even if the PC clock is behind exchange time; the cutoff applies only in replay.
- **Cut required:** `options.cut` is a required boolean (`BigOrdersOptions = { minUsd?, cut: boolean }`). `exact` remains the
  candle's coverage flag, independent of `cut`.
- **Default size from data:** measured on 36 live 5m BTC candles (2026-12-24, 417 drawn rows at $10, all counted markets), $25K
  marked 136/136 rows in an hour sample and 100 % of the 36-candle sample; $1M marked 26.6 %, $1.5M marked 14.4 % (12.6 % on
  average per candle) and $2M 8.6 %. The default is therefore **$1.5M (BTC-sized, scaled with the coin)**, staying within the
  10–15 % target on a normal 5m candle; the panel's note says so and any size from $25,000 up can be chosen. $25K is still the
  recording's floor and the hard minimum.
- **Asking prints so the 5,000 cap is rarely reached:** the prints answer holds the **largest 5,000 prints of the requested
  window**. Ask for the view's own time window (plus one candle of padding), never a whole day/month. Pass the counted markets'
  ids and the coin-scaled floor (server `/api/v2/prints` supports `inst=…&max=…` / `min=…`). If a window is still cut, the page's
  `readWhole` splits a cut stretch up to 12 asks or asks the candle(s) individually; mark `cut: true` for the bars whose source
  window was cut. Reuse the prints the page already holds for bubbles and signals (`hub.prints`, `hub.printsRevision`,
  `hub.printsWithin` / `hub.printsFrom`, `hub.ensurePrints`), sharing one print floor (minimum of Trades' bubble floor and the
  signal floor).

### 4. POC path between candles — `pocPathOf(bars, ctx)`

- Each candle's POC uses the existing footprint rule (`valueOf`: first busiest row, price at the row middle, row low kept).
- `points` lists every candle with rows in time order (including approximate ones, with `exact: false`); `segments` join consecutive
  exact POCs whose candles are consecutive in time (`next.t === prev.t + tfMs`). A candle with no POC, an incomplete/forming
  candle or a missing candle (time gap) breaks the path; no segment crosses it. Top-level `exact` is false if any input candle was
  not closed and fully recorded.

### Fixed fine load for exhaustion

`signalFineStep(tfMs, fine, price?)` scales the fine row step with the coin's price like the page's own 1-2-5 price grid
(`gridStepFor(price)`), rounded to a whole multiple of the recorded fine step: at BTC's $10 grid that gives **$1 at 1m, $2 at
5m and 15m, $5 at 1h** (4×, 8×, 8× and 20× BTC's $0.25 fine step), $10 at 4h and $20 at 1d; at ETH around $3,000 (grid $0.50,
fine $0.025) it gives $0.05, $0.10, $0.10 and $0.25. It never depends on zoom or grouping. `signalFineWant(view, tfMs, margin)`
asks only for the view's whole candles plus `SIGNAL_FINE_MARGIN_BARS` (2) candles on each side, never a day. Exhaustion reads this
second load while it is on and the footprint draws, asked only while its marks can draw (level of detail) and for at most
`signalFineMaxCandles(plotW)` candles: one per `SIGNAL_FINE_MIN_CANDLE_PX` (12 px, the width where marks start to draw) of
map width plus `SIGNAL_FINE_VIEW_MARGIN` (6, the 2-candle padding each side and rounding), capped at `SIGNAL_FINE_SAFETY_CANDLES`
(1,000), with `SIGNAL_FINE_MAX_CANDLES` (150) only when no width is known; 15-22 px candles on a 2,758 px map ask, while a
zoomed-out week at 5m (2,016 candles) asks nothing. The load has a 60 s deadline in our code
(`withFootprintDeadline`), a 5 s backoff doubling to 30 s, at most two live slots, abort propagation through `hub.footprint`, the
source and `ChartHistory` (a shared grid answer is never rejected for another caller), immediate slot release for a cancellable
request and slot abandonment after 5 s for a source that ignores the signal; a late answer is dropped (JD-A-101). Unusual cells, large orders and the POC path stay on the drawn rows. The mark
is drawn at the drawn row holding the fine extreme and the hover gives the fine figures and prices.
Exhaustion's hover reports the measured equal-price-band volumes (from the inside toward the extreme) with each band's share of the
candle's total volume, never the row sequence; when both fine extremes land in one drawn row both are kept in the hover and drawn
where the row has room (high first).

## What is not judged, and when

| Situation | Exhaustion | Unusual | Large orders / POC path |
| --- | --- | --- | --- |
| One-row candle / no traded price span | `judged: false`, `high/low: null` | — | POC path omitted for that candle; an isolated exact POC is not told joined |
| Price span narrower than one loaded row per band | `judged: false`, `high/low: null` | — | — |
| Fewer than `length` exact candles inside twice the baseline span | — | `undefined` (not judged) | — |
| Baseline pooled rows fewer than `WARMUP` (12) | — | `undefined` | — |
| Forming candle, missing minutes, not settled | Still judged where resolution allows; `exact: false` | Cells still yielded where baseline exists; `exact: false` | Approximate (`exact: false`); no POC segment crosses it |
| Bar has no `parts` (single venue or source without) | Aggregate rule; `partsChecked: false` | — | — |
| Print after `ctx.now` (only in replay) | — | — | Big orders ignore it |
| Print source not loaded yet / coverage not reaching the candle or requested size | — | — | Coverage state said once (not loaded; coverage does not reach this candle or size); never called a cut |
| Source print window cut at 5,000 (confirmed cap) | — | — | Big orders reports the caller's `cut`; hover and panel say the answer was cut at 5,000 orders |

## Measured behaviour

### Exhaustion stability across nearby steps

Equal price bands with split boundary rows replaced the old bin-count bands after the verifier measured that a nearby row step
kept the same marks only **41–64 %** of the time. Re-measured on the live local server (GET only, 2026-12-24, counted BTC markets)
for nearby steps differing by about 5–12 % (**$2 vs $2.25** at 5m and 15m; **$5 vs $5.25** at 1h): the overall judged-candle mark
key (high/low presence) agreed on **99.0 %** of judged candles (308/311), broken down as **98.6 %** at 5m (142/144, 12h),
**98.9 %** at 15m (94/95, 24h) and **100 %** at 1h (72/72, 72h); among the 20 candles marked at either step, 17 kept the same mark
(85 %). The core property is also tested: the same normalized outer profile in 21-row and 26-row candles produces the same
judgement (`tests/rtb-footprint-signals.test.mts`), and one-row or too-coarse candles are not judged at all.

### Unusual cells (share of positive cells marked, before cap)

Measured on 3 days of live BTC perps (2026-12-21..24): 1.3–1.9 % of positive cells at 1m, 1.2–1.6 % at 5m, 1.0–1.6 % at 15m,
0.1–0.5 % at 1h (about half the 1h cells had a complete recent baseline). The new cap of 3 strongest cells per candle only lowers
the count further and keeps one spike from lighting a third of a candle.

### Live day: share of drawn rows marked, 1m / 5m / 15m / 1h

Measured read-only from `http://127.0.0.1:8787` on the live day (24 h to 2026-12-24 13:07 UTC, all 12 counted BTC markets,
prints from $1.5M up — 718 prints, under the 5,000 cap — rows grouped at **$10** as in the default-size measurement below; the
cap keeps at most the strongest 3 rows per candle):

| Timeframe | Bars | Drawn rows | Marked rows (top 3 per candle) | Share of drawn rows marked |
| --- | ---: | ---: | ---: | ---: |
| 1m | 1,405 | 15,786 | 536 | **3.4 %** |
| 5m | 282 | 4,962 | 380 | **7.7 %** |
| 15m | 95 | 2,405 | 228 | **9.5 %** |
| 1h | 24 | 1,071 | 72 | **6.7 %** |

The share of *drawn rows* depends on how coarse the rows are, so it was repeated on the same day at coarser groupings
(727 prints from $1.5M); uncapped means every row with a large order:

| Timeframe | $10 uncapped → capped | $32 uncapped → capped | $64 uncapped → capped | Marked rows a candle |
| --- | --- | --- | --- | --- |
| 1m | 3.9 → 3.4 % | 8.5 → 8.2 % | 12.1 → 12.0 % | 0.3–0.4 |
| 5m | 11.3 → 7.7 % | 23.2 → 19.3 % | 31.3 → 29.3 % | 1.1–1.4 |
| 15m | 21.1 → 9.5 % | 40.0 → 25.8 % | 50.3 → 41.8 % | 2.0–2.4 |
| 1h | 39.7 → 6.7 % | 61.9 → 20.5 % | 71.8 → 36.7 % | 2.9–3.0 |

The cap bounds marks at 3 rows a candle at every timeframe; on coarse rows (few rows a candle) those 3 are still a
large share of the candle, and at 1h nearly every candle carries all 3.

### Default large-order size

Measured 2026-12-24 11:2x UTC with GET only from `http://127.0.0.1:8787` on 36 live 5m BTC candles (417 drawn rows at $10, all 12
counted BTC markets; each candle's prints asked from the server): $25K marked 136/136 rows in a 1-hour sample and every row in
the 36-candle sample, $500K 56.4 %, $1M 26.6 %, $1.25M 18.9 %, **$1.5M 14.4 % (12.6 % average per candle)**, $2M 8.6 % and
$5M 2.6 %. The default is $1.5M (BTC-sized).

## Alerts at the close (T21, S19/S20)

`src/app/footprint/signals/alerts.ts` adds three optional alerts for the chosen marks, configured in the Sounds panel under
**Footprint signals** (each off by default; `state.sounds.panels.footprint`):

- **Exhaustion at the extremes**, **Unusual cells**, and **Large orders in their cell** each fire at most once for a candle and kind.
- A candle is eligible only once it is closed and **settled**: `end + FOOTPRINT_SETTLE_MS` (two minutes) after its close, so late
  trades the recorder settles in that window are included. It must be fully recorded (`candleExact`, all minutes present) and it
  must have closed after the page opened (its close time is later than the page's opening); it enters the pending queue within
  `BAR_FRESH_MS` (30 s) of settlement (extended by the real tick gap on a throttled tab), and once queued stays judgeable until
  120 s after settlement (`FOOTPRINT_PENDING_STALE_MS`), so a pending candle does not go stale while its own 20-45 s request is out. Only a candle that **settles while the alerts are active and watched** alerts: a page opened before the close is
  armed from its opening; a return from replay, another coin, market set or timeframe, all switches or sounds off, or a real sleep
  (`footprintAlertsTick` in `signal-tick.ts` calls `FootprintAlerts.sleep` when the gap exceeds `FOOTPRINT_SLEEP_GAP_MS`, 90 s) arms afresh from the
  source's now, so a candle that settled while away never alerts. A throttled hidden tab (ticks about a minute apart, gap up to
  90 s) is not a sleeping computer: it still judges the candle that settled since its last tick, with freshness extended by the
  real gap, never a candle older than one missed look and never twice for one candle (JD-B-104). Ticks 2 to 89 s apart keep a
  short queue (at most three) of every candle that settled since the last tick while the page lived, each with its own row
  step, freshness (`BAR_FRESH_MS` plus that real gap) and loads, judged in order and once each, removed when judged or stale;
  no candle from a real sleep or closed before the page opened is queued, and any bars or prints answer wakes the judge so an
  exact 60 s cadence still alerts when prints arrive just after the bars. A server answering in 20-45 s therefore alerts every
  eligible candle once, late and with its own candle. If a candle is covered but not
  exact yet (its last minute is missing from the first answer), it is not marked handled while fresh: after `FOOTPRINT_REFRESH_MS`
  the bars are asked again and it is judged when exact (JD-A-103). **A candle that closed before the page opened never alerts,
  whatever re-arms**: the page's opening is kept on the source's clock (`startedAt`, moved onto `sourceNow` on the first tick) and
  every candidate must close strictly after it, so a market list, coin or timeframe change after the first tick cannot bring an
  older candle back. Nothing fires in a replay. A handled key
  `coin|markets|timeframe|kind|bar time` persists for the session, so switching timeframe away and back does not fire the same
  candle twice.
- The alerts judge **the very rows the marks do**: exhaustion on its fixed fine load, unusual cells and large orders on the drawn
  grouping's row step (`signal-row-step.ts`, published by the map; with the footprint hidden, the step it would draw at this
  zoom), with the same detector defaults, `signalMinOrderUsd` and strongest-3-rows cap. The step is read once for each candle at its
  settlement and kept until it is judged: a zoom or the map's first draw while its load is out cannot change it (JD-A-102). The only
  exception is a candle judged while no map step exists yet (a map that never drew, or its step not published yet): the engine's
  fallback step is used and gives way once to the map's step when it arrives. **A map that never drew publishes no step** (a phone opened on a tab that
  covers the map, the map suspended before its first frame), so the engine works out a sound step of its own
  (`fallbackSignalRowStep`), never a fixed constant:
  - the fine step is the recording's for this coin price (`footprintFineAt`);
  - the price span is the typical range of the recent contiguous chart candles, taken with the map `fit`'s own rule (up to 110
    contiguous candles, gaps over three candles left out, `fitPrices` around the current price);
  - the plot's likely height is the screen's height less the page's bars (measured where the page is laid out, else the page's own
    minimum heights: toolbar, status bar on desktop or tab bar on phone, and the 22 px time axis). On an upright phone at <= 680 px a
    tab that covers the map hides the compact bar's timeframe row (`.tb-time`, 44 px), but the map it stands for has that row on the
    Map tab: the fallback takes the row off the plot too, measuring it where it can and otherwise using its stylesheet height, so at
    360x640, 390x844 and 412x915 the fallback sees 474, 678 and 749 px like the map (not 518, 722 and 793). The map's footprint LOD
    coarsens the rows to 12-16 px and the number size's Auto rule coarsens them further (`footprintRowStep`);
  - the saved grouping setting applies as on the map: `auto`, or a fixed multiple of the fine step, subject to the same 3 px minimum
    row height and 5,000-row cap with the map's fallback to Auto (its own hysteresis, never the map's). The Footprint mode's number size
    reaches the state's `numberSize`, so it is what the fallback reads.
  The alert's price is the middle of the row it judged at that step. Once the map draws, its published step rules over the fallback
  for a candle not yet read; a step read once for a candle is kept. The order alert has its own sensitivity threshold, **Smallest order to
  alert (USD)** in the Sounds panel (default BTC-sized `$5,000,000`, scaled with the coin), above the marks' **Smallest large order**
  (default `$1,500,000`): a large order below the alert size marks its row but does not alert; raising the marks' own
  `signalMinOrderUsd` also raises what the alert can see. Its side is that of the named row's larger sum (none when even, which
  plays one repeated note). The order alert's orders are its own: `signals/print-windows.ts` asks `source.printsOf` for the chart's
  markets alone where the source takes them (`printsOf`, the route's `inst`; looked up when called, so a source attached or replaced
  after the hub was made, like `ChartHistory`, is seen), else asks `source.prints` and, when that answer is cut at 5,000, narrows by
  size (to `Smallest order to alert (USD)`), for the candle's window and keeps its rows privately for at most four candles. A cut
  is judged on the answer BEFORE filtering by market (`getPrintsOf` keeps `everyone`), so an old server's cut that leaves no order
  of the chart's markets still gives its warning in Recent (and Notify), never silently (JD-A-104). Its request is aborted after
  the same 60 s deadline, backs off 5 s doubling to 30 s, keeps at most two live slots (abandoned after 5 s when the source ignores
  the signal, probes serialized thereafter), and a late answer is dropped. Nothing of it touches `hub.prints`, `printsFrom`, `printsWithin`, the
  floors or trimming, so the map, Tapes and bubbles read exactly what they read without the alerts whatever the alerts do. There is
  no fallback to the hub's book before the first map frame: `main.ts` hands the hub to the alerts when they are made (one marked
  line, `hub,`, where `FootprintAlerts` is built), so the loader knows its source and book from the start. **One request holds the
  loader for 60 s** (`OWN_PRINT_TIMEOUT_MS`): after that the next candle may ask, and an answer that arrives late (after the limit
  or after its request was superseded) is dropped; a refused request frees the loader at once for the next tick. The marks read the
  hub's book and coverage, and what the hub does not expose (the window it holds, its floor, whether the answer
  was full, a stamp per answer, live as judged when asked) comes from one marked `RTB:` call in `hub.ts` where the hub itself
  takes an answer (`rtbPrintsTaken`), passing what it already has there; the hub constructor is untouched.
- Candle close, settlement, staleness and arming are all on the source's clock (page arm times are moved onto it), so a page clock
  ahead of or behind the server's neither silences nor replays alerts.
- Data loading is gated: with every footprint alert switch off (or while this tab can neither hear a sound nor send a Panel alert)
  nothing is loaded. While a switch is on, only the settled candle's bars are loaded (two `FootprintData`: the fine step for
  exhaustion, the drawn step for unusual cells and large orders, with the baseline stretch of up to 60 slots for unusual cells).
  The baseline is never asked beyond the week the recording keeps (`unusualLoadFrom`), and where 30 candles can never be had (1d)
  nothing is asked and unusual cells are not judged; marks use the same rule. Bars older than the current window are pruned.
  Both loads handed to the alert's `FootprintData` objects are bounded by `withFootprintDeadline` (60 s deadline, 5 s backoff
  doubling to 30 s, slot abandoned after 5 s if the source ignores the signal): a footprint request that never settles rejects,
  frees the loader and is asked again after its pause, a late answer is dropped, and the pending candle stays judgeable up to
  120 s after settlement so the alert still comes when a slow 20-45 s answer arrives (JD-A-101, item 3).
- Firing goes through the existing panel alert machinery (`Alerts.footprintAlert` → `#fire`): the master Sounds switch and volume,
  the four-sounds-in-ten-seconds cap, the Recent list, Notify's **Panel alerts** switch and one-tab sender lock all apply without a
  second path. The footprint tick runs after every other panel, so it never takes the last sound slot from them (JD-B-108). A hidden
  tab whose timers slow to about once a minute still alerts for the candle that settled since its last tick, freshness extended by
  the real gap, never twice for one candle; the 90 s gap is only a heuristic, and a phone in a pocket or a suspended tab may miss
  alerts, while a tab asleep for minutes misses those candles and alerts again from the first candle that settles after it wakes.
  The panel note and guide say so (JD-B-104).
- Text names the kind, coin, timeframe, price and measured figures, in the page's units (`amount`/`figure`; the `AlertSize` keeps
  the sentence rewrite for the Recent list when units change). Exhaustion reports the shrinking band volumes (`→`) and its high/low
  price; unusual cells report the strongest cell's volume against its threshold and sigma, and on a flat baseline (sigma exactly
  zero, no sigma) leave the sigma out in the hover too (`print-coverage.ts` gives the same evidence to the hover and the
  alerts: covered, cut at 5,000 only when the answer said it was full, coverage does not reach this candle or size when asked
  from a larger size or the page book let small orders go); large orders report the strongest
  marked row's price and bought/sold counts, totals and largest, with the cut note only when the print answer hit its 5,000 cap
  (a full own answer at 5,000 orders is called a confirmed cap; an ordinary answer is not). Side
  colour (`AlertEntry.side`) is set only for large orders; exhaustion and unusual cells always use `null`. Counts of orders use
  `tn()` (`1 order`, `2 orders`) in both the hover and the alerts, with the eleven RTB overlay packs carrying each language's plural
  forms (Russian and Ukrainian one/few/many/other included).
- Where the panel says what it needs: Sound panel notes state the two-minute wait, that the page must stay open and timers running,
  that no alert fires in replay, what a throttled hidden tab does (the 90 s gap is a heuristic; a phone in a pocket or a suspended
  tab may miss alerts) and that a sleeping one misses old candles, that the order alert's size is its own above the marks'
  (default $5M against $1.5M), and that unusual cells need 30 recorded candles and are not judged on 1d.
- The fine load is asked only while its marks can draw and for a bounded stretch (`signalFineMaxCandles`: one candle per 12 px
  of map width plus 6 margin candles, at most 1,000 safety candles; 150 when no width is known); a zoomed-out week at 5m asks
  nothing, while 15-22 px candles on a 2,758 px map ask. The hover and panel note tell fine rows still loading (`fine-loading`) apart from no fine rows from the source
  (`fine-missing`) (JD-B-106). The exhaustion rule uses exactly three equal price bands, said as three in panel and guide
  (JD-B-107).

### Unusual cells on the drawn rows (live, 2026-12-24)

Read-only from `http://127.0.0.1:8787`, 11 BTC markets, 6 h of 1m, 24 h of 5m, 48 h of 15m and 96 h of 1h candles, at the drawn
row steps the marks and alerts read. Share of traded cells marked (marked cells a candle):

| Timeframe | $10 | $32 | $64 |
| --- | --- | --- | --- |
| 1m | 1.14 % (0.16) | 1.80 % (0.09) | 1.87 % (0.06) |
| 5m | 1.17 % (0.22) | 1.84 % (0.12) | 1.77 % (0.07) |
| 15m | 0.75 % (0.24) | 1.37 % (0.15) | 1.39 % (0.08) |
| 1h | 0.50 % (0.26) | 0.55 % (0.09) | 0.65 % (0.06) |

Never more than 3 a candle. A fine-step judgement ($1–$5) was rejected: it marks cells nobody sees in the drawn rows.

### Measured alert rates (live day, 2026-12-24)

Read-only from the live local server `http://127.0.0.1:8787` over the 24 hours to 2026-12-24 14:30 UTC, on the 11 recorded BTC
instruments the server lists (`binance:BTCUSDT`, `okx:BTC-USDT-SWAP`, `bybit:BTCUSDT`, `bitget:BTCUSDT`, `deribit:BTC-PERPETUAL`,
`hyperliquid:BTC-PERP`, `binancespot:BTCUSDT`, `bybitspot:BTCUSDT`, `coinbase:BTC-USD`, `okxspot:BTC-USDT`, `bitgetspot:BTCUSDT`),
row step $2 (the fine step the alerts then read; large orders are now judged on the drawn rows, so their rate is only indicative), 24 h of fully recorded bars (280 five-minute, 93 fifteen-minute) and one print read (min $1.5M; 785
prints for 5m run, 868 for 15m run):

| Alert | 5m alerts / day | 5m per hour | 15m alerts / day | 15m per hour |
| --- | ---: | ---: | ---: | ---: |
| Exhaustion at the extremes (defaults) | 3 | 0.1 | 2 | 0.1 |
| Unusual cells (defaults, 30 bars, 3.5σ) | 71 | 3.0 | 28 | 1.2 |
| Large orders in their cell (marks min $1.5M) | 187 | 7.8 | 87 | 3.6 |
| Large orders in their cell (alert default **$5M**) | 56 | 2.3 | 41 | 1.7 |
| Large orders (for comparison: $4M) | 75 | 3.1 | 54 | 2.3 |
| Large orders (for comparison: $7.5M) | 37 | 1.5 | 27 | 1.1 |
| Large orders (for comparison: $10M) | 17 | 0.7 | 15 | 0.6 |

Unusual cells at other sensitivities for context: 4σ 58/2.4 per hour at 5m (24/1.0 at 15m), 4.5σ 52/2.2 (23/1.0), 5σ 38/1.6
(17/0.7), 6σ 30/1.3 (11/0.5). The order alert default `$5M` was chosen because $1.5M was 7.8 an hour at 5m (one every ~7.7
minutes), while $5M keeps it around 2.3 an hour at 5m and 1.7 at 15m; the threshold is a Sound panel row following the existing
per-alert size-threshold pattern, and the detector itself still reads the marks' `signalMinOrderUsd` and 3-row cap.

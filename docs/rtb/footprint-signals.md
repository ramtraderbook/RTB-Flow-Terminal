# Footprint signals* (T16)

Pure detectors for the chosen Footprint analytics (S18/S20), implemented under `src/app/footprint/signals/` with no drawing, no
settings UI, no texts and no upstream file touched. Every detector reads the footprint rows in **dollars** on the loaded row step; the
page's units (`usd` / coin) do not change a detector's values. Each result carries `exact`: true only for a closed candle with every
minute recorded and settled (`!valueApprox`), false for forming, settling, partial or unknown-coverage candles. A forming candle never
gives `exact: true` for unfinished auction or exhaustion. Exactness is judged from each bar's **own** start and length
(`bar.t + tfMs`, settled at `bar.t + tfMs + FOOTPRINT_SETTLE_MS`), never from timeframe-aligned clock buckets, so custom candle
starts work.

## API for the drawing task

Pure detectors (`unfinishedOf`, `exhaustionOf`, `unusualOf`, `bigOrdersOf`, `pocPathOf`) remain available for one-off calculations.
The drawing should use the incremental cache, which keeps results per bar and works only on what changed.

```ts
import { SignalsCache, signalsCache } from './signals/cache.ts';
// ctx = { step, tfMs, now, sourceNow? }; `times` is the view's bar starts (sorted or not).
cache.unfinished(data, ctx, options?, times?)        // ReadonlyMap<t, UnfinishedResult>
cache.exhaustion(data, ctx, options?, times?)        // ReadonlyMap<t, ExhaustionResult>
cache.unusual(data, ctx, options?, times?)           // ReadonlyMap<t, UnusualResult | undefined>
cache.pocPath(data, ctx, times?)                     // PocPathResult
cache.bigOrders(data, prints, printsRevision, ctx, options?, times?) // ReadonlyMap<t, BigOrdersResult>
// Per bar on demand (same options/semantics):
cache.unfinishedAt(data, t, ctx, options?)
cache.exhaustionAt(data, t, ctx, options?)
cache.unusualAt(data, t, ctx, options?)
cache.pocPointAt(data, t, ctx)                       // PocPoint | null | undefined
cache.bigOrdersAt(data, t, prints, printsRevision, ctx, options?)
```

- **On demand / incremental.** `times` restricts a map call to the bars in view; `unusual` seeds its rolling baseline from the
  last `length` exact bars before the first requested bar (their rows are read, their results are not computed). Calling with
  `times` omitted asks for all loaded bars. Per-bar getters return the cached object (same reference while unchanged).
- **Cache invalidation.** A bar's result is kept while its data, `step`, detector options, timeframe and relevant prints are the
  same. A new load version only refreshes bars whose data actually changed (bars are compared by object reference, rows
  reference/length, minutes and row-content hash; the page's `FootprintData` replaces changed bars rather than mutating them).
  Unchanged bars are not re-hashed or recomputed. `work` counts detector invocations per detector (`unfinished`, `exhaustion`,
  `unusual`, `bigOrders`, `pocPoint`); `computations` is their sum.
- **Late trade / settled-bar changes.** A new bar object at the same key with changed rows clears that bar's row-based results and
  adds a change-log entry. Unusual results are validated lazily: the changed bar and every later bar whose previous-`length` exact
  baseline holds it recompute; bars beyond that baseline and bars before it keep their cached objects. A minutes-only change does
  not invalidate detector bodies (only `exact`), and the same baseline is rechecked against the current exactness.
- **Live update.** Changing the candle under way and the one just closed works out only those bars (plus big-orders bars whose print
  slice changed); the rest of a 1,440-bar day is not recomputed. An unchanged frame returns the same cached maps/results with no
  detector work.
- **POC path.** Per-bar POC values are cached; `pocPath` assembles points/segments for the requested bars (include one bar before
  the view if the segment entering the view is wanted). `pocPointAt` returns `undefined` for an absent bar and `null` when it has no
  POC.

## Rules and defaults

Defaults were chosen on a real day (2026-12-23 UTC) of BTC aggregated perpetuals (Hyperliquid, Binance, Bybit, OKX, Bitget, Deribit)
from the live server at 8787, step $5 (fine $0.25), read with GET only.

### 1. Unfinished auction — `UNFINISHED_DEFAULTS = { minShare: 0.003 }`

- **Extremes:** the highest and lowest **traded rows of the counted markets** (`buy + sell > 0`) in the loaded rows, not the chart
  candle's high/low. Reason: the footprint is the counted markets added together on one grid; venues trade a few basis points apart and
  the chart market's wick can belong to an uncounted market or leave no row of the counted markets. Empty rows inside the candle are
  never extremes (a one-row candle reports the same row as both extremes).
- **Rule:** an extreme is unfinished when **both** sides are positive and the smaller side is `>= minShare × candle total volume`
  (`total = sum of all rows`). Boundary is inclusive (`>=`); zero `minShare` still requires both sides `> 0`. This minimum keeps dust
  from counting relative to the candle's own rows.
- **Why default 0.003:** on the live day it fired on **3.2 % of 5m candles** and **2.1 % of 15m candles** (a clear minority); higher
  shares (0.5 %) were too rare (1.1–1.8 %), lower ones grew noisy (6.7 % at 0.2 %).

### 2. Exhaustion at the extremes — `EXHAUSTION_DEFAULTS = { minRows: 3, minStartShare: 0.05, strict: true }`

- **Aggressor volume:** buys at the high, sells at the low (`aggressor` in each result row).
- **Rule:** at least `minRows` consecutive grid rows ending at the extreme traded row, with aggressive volume shrinking toward the
  extreme: `aggressor[i] > aggressor[i+1]` for `strict: true` (or `>=` when false). Rows are ordered from the inside of the candle
  toward the extreme (highs ascending, lows descending). Every row in the run must have positive aggressor volume; a missing row, an
  empty row or a zero-aggressor row breaks the run. The inside-most (starting) row's aggressor volume must be `>= minStartShare ×
  candle total volume`.
- **Why default 0.05 / 3 / strict:** on the live day **16.0 % of 5m** and **5.3 % of 15m** candles fired (a minority, not noise);
  0.01 fired on 40–56 % (most candles, useless as a channel); strict and non-strict measured the same on continuous data; strict is the
  definition. Defaults `minRows: 3` means three rows including the extreme (two strict decreases).

### 3. Unusual cells — `UNUSUAL_DEFAULTS = { length: 30, mult: 2 }`

- **Rule:** for each cell of the current candle, the baseline is the volumes that **same price row** actually traded in the previous
  `length` closed, fully recorded candles on the same step. A row absent from a past candle is not a zero observation, and a price
  level with fewer than `WARMUP` (12) baseline values is not judged (a brand-new price level does not pop merely for being new).
  Each cell is judged with `src/app/anomaly.ts`'s exact arithmetic (`anomalies`: strictly above `mean + mult × population sd`,
  population sd in two passes, strict `>`; `threshold` and `sigma` come from that rule). The current candle never enters its own
  baseline. The implementation uses the same two-pass arithmetic without allocating `anomalies` arrays per cell, and its results are
  pinned bit-for-bit to the saved `anomalies`-based oracle.
- **Undefined:** returns `undefined` while fewer than `length` exact previous candles exist or when the baseline holds fewer than
  `WARMUP` row values in total. A forming/incomplete current candle still yields cells with `exact: false`.
- **Why default 30 / 2:** on the live day **1.59 % of cells** (5m) and **1.15 %** (15m) were marked (120/7,548 and 34/2,963), inside
  the 1–3 % signal-channel target, with unusual cells in ~16 % of candles. `mult 2` is the shared rule's default sensitivity; longer
  baselines gave lower shares, shorter ones left some price rows without enough history. Pooling all prices of past candles was
  measured too and rejected: it needed `mult ≈ 3.25` to stay at 1–3 % and blurred which price was unusual.

### 4. Big orders in their cell — `BIG_ORDER_FLOOR_USD = 25_000`

- **Rule:** recorded market orders with `usd >= minUsd` (default `scaledUsd(25_000)`, coin-scaled as the page's size floors) whose
  `t` (first fill) is in `[bar.t, bar.t + tfMs)`, placed in the candle where they started and the row of their **start price**:
  a buy at its lowest fill (`lo ?? price`), a sell at its highest fill (`hi ?? price`), as the recorder's own order counts do (`binOf`
  on `step`, row low `bin × step`). Several venues' prints add together. Result rows (ascending low) have `{ count, sum, largest }`
  per side (`buy`, `sell`); orders under the floor and outside the candle are ignored.
- **Cut:** `cut` is `options.cut` when supplied, else `prints.length >= PRINTS_PER_ANSWER` (5,000), so a caller can say the window's
  answer was cut. `exact` remains the candle's coverage flag, independent of `cut`.
- **Asking prints so the 5,000 cap is rarely reached.** The prints answer holds the **largest 5,000 prints of the requested window**.
  Ask for the view's own time window (plus one candle of padding), never a whole day/month: a full day of aggregated BTC perps at
  $25K from the live server returned exactly 5,000 prints with `cut: true`, while a candle or a short view window normally returns
  fewer. Pass the counted markets' ids and the coin-scaled `$25K` floor (server `/api/v2/prints` supports `inst=…&max=…` /
  `min=…`, the source's `printsIn(from,to,minUsd)` / `printsOf(from,to,minUsd,{max,ids})` / `source.prints(from,to,minUsd)` do the
  same), and call with `min = scaledUsd(25_000)`. If a window is still cut, halve it (`readWhole` in `src/app/prints.ts` splits a cut
  stretch up to 12 asks) or ask the candle(s) individually; mark `cut: true` for the bars whose source window was cut.
- **Reusing what the page already holds for the bubbles.** `hub.prints` is the `PrintBook` (`TimeBook<Print>`) the trade bubbles
  already fill and keep current (`hub.prints.items`, `.whole`, `.version`), with `hub.printsRevision` bumped when it changes. Use
  `hub.prints.items` filtered to the counted market ids and the bar's `[t, t + tfMs)` (prints carry `id`, `t`, `side`, `price`,
  `usd`, `lo`, `hi`) and pass `printsRevision = hub.printsRevision` to the cache; its print index updates only bars whose print
  slice changed. Coverage/completeness is already tracked: `hub.printsWithin(from,to)` / `hub.printsFrom(from,to)` return the size
  from which every order of that range is held (`Infinity` = the book was not filled for that range; a value `> minUsd` means only
  the larger orders are complete, so set `cut: true` or narrow the range). If the book does not cover the view, call
  `hub.ensurePrints(view, minUsd)` (one padded view request; it records the same floor/cut) or `hub.printsIn(from,to,minUsd)` for
  just the missing bar range, then reuse that answer without asking per candle.

### 5. POC path between candles — `pocPathOf(bars, ctx)`

- Each candle's POC uses the existing footprint rule (`valueOf`: first busiest row, price at the row middle, row low kept).
- `points` lists every candle with rows in time order (including approximate ones, with `exact: false`); `segments` join consecutive
  exact POCs whose candles are consecutive in time (`next.t === prev.t + tfMs`). A candle with no POC, an incomplete/forming candle
  or a missing candle (time gap) breaks the path; no segment crosses it. Input order does not matter. Top-level `exact` is false if
  any input candle was not closed and fully recorded.

## Honesty limits (S20)

- Extremes are judged at the loaded **row**, never at the tick; inverse order and empty rows are handled explicitly.
- No delta at the extreme and no path inside a minute are produced.
- Approximate/forming candles remain approximate (`exact: false`); callers should draw them hollow/≈ or omit them from alerts.
- Large orders are only the recorded orders from the $25K floor; a 5,000-order answer cut is reported by `cut` so the caller can say
  it. The day read on the live server was cut; short view windows are the intended query.
- Cache correctness assumes bars and prints already handed over are immutable (the page replaces changed bars; pass a new
  `printsRevision` when prints change). A same-object in-place row edit is not detected; a new bar object at the same key is.

## Tests, cost and equality

- `tests/rtb-footprint-signals.test.mts`: definitions, boundaries, ties, empty rows, one-row candles, inverse row order, several
  venues/parts, incomplete minutes, forming candles, different grouping steps, units unaffected, cache reuse/exactness.
- `tests/rtb-footprint-signals-incremental.test.mts`: new pure/cache results compared bit-for-bit to the **saved oracle fixture**
  (verbatim copies of the pre-optimisation detectors using `anomalies`), late-trade invalidation (changed bar + only bars whose
  baseline holds it), custom starts exactness at the bar's own end, work counts per detector, and cost targets.
- **Measured costs** (1,440 1m candles × 60 rows, step $5, Node on this PC; test diagnostics):
  - before the incremental rewrite: full-day first run **≈ 560–700 ms** (620 ms on the test harness; a visible stall, several seconds
    on a phone);
  - after: first view of **60 candles × 60 rows** **≈ 17–24 ms** (under 30 ms), unchanged frame **≈ 0.1–0.3 ms** (under 1 ms, zero
    detector work), live update of the candle under way + just closed **≈ 1.0–1.8 ms** (under 2 ms; 2 bars recomputed per detector,
    1 big-orders bar when only the live candle got a new print), full day **≈ 60–76 ms** cold and **≈ 54–75 ms** in the timed test
    (under 100 ms).
- Cost techniques: unusual keeps one rolling window per price row (last K exact bars, per-bin value arrays with a head index) for
  batch passes (and a mini-batch for a small live delta), reuses parsed rows per bar, and judges with the shared rule's two-pass
  arithmetic without per-cell allocations; `#syncData` only hashes bars whose object/rows/minutes actually changed and skips the
  structural pass when the map shape is unchanged; big-orders batches append-only print revisions incrementally.

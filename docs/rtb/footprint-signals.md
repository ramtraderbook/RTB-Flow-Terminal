# Footprint signals* (T16)

Pure detectors for the chosen Footprint analytics (S18/S20), implemented under `src/app/footprint/signals/` with no drawing, no
settings UI, no texts and no upstream file touched. Every detector reads the footprint rows in **dollars** on the loaded row step; the
page's units (`usd` / coin) do not change a detector's values. Each result carries `exact`: true only for a closed candle with every
minute recorded and settled (`!valueApprox`), false for forming, settling, partial or unknown-coverage candles. A forming candle never
gives `exact: true` for unfinished auction or exhaustion. Exactness is judged from each bar's **own** start and length
(`bar.t + tfMs`, settled at `bar.t + tfMs + FOOTPRINT_SETTLE_MS`), never from timeframe-aligned clock buckets, so custom candle
starts work.

The unfinished-auction and exhaustion results also carry `judged` and `partsChecked`: `judged: false` means the loaded row is too
coarse to resolve the rule's price band (“not judged”, an answer apart from judged-and-nothing-found), and `partsChecked` says whether
the bar had per-market `parts` and the same-market rule was applied. Unusual cells use `undefined` for “not judged” and
`{ exact, cells: [] }` for “judged, nothing stands out”.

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
cache.bigOrders(data, prints, printsRevision, ctx, options, times?) // ReadonlyMap<t, BigOrdersResult>; options.cut is REQUIRED
// Per bar on demand (same options/semantics):
cache.unfinishedAt(data, t, ctx, options?)
cache.exhaustionAt(data, t, ctx, options?)
cache.unusualAt(data, t, ctx, options?)
cache.pocPointAt(data, t, ctx)                       // PocPoint | null | undefined
cache.bigOrdersAt(data, t, prints, printsRevision, ctx, options) // options.cut is REQUIRED
cache.bigOrders requires options.cut (a boolean); it is no longer guessed from the length of the filtered prints array.
```

- **On demand / incremental.** `times` restricts a map call to the bars in view (absent requested times are skipped and never blank the
  answer); `unusual` seeds its rolling baseline from the exact bars just before the first requested bar (their rows are read, their
  results are not computed). Calling with `times` omitted asks for all loaded bars. Per-bar getters return the cached object (same
  reference while unchanged).
- **Cache invalidation.** A bar's result is kept while its data, `step`, detector options, timeframe and relevant prints are the
  same. A new load version only refreshes bars whose data actually changed (bars are compared by object reference, rows
  reference/length, minutes, parts and row-content hash; the page's `FootprintData` replaces changed bars rather than mutating them).
  Unchanged bars are not re-hashed or recomputed. `work` counts detector invocations per detector (`unfinished`, `exhaustion`,
  `unusual`, `bigOrders`, `pocPoint`); `computations` is their sum. The change log is bounded at 64 entries; a baseline older than
  its oldest entry is conservatively treated as affected and recomputed.
- **Late trade / settled-bar changes.** A new bar object at the same key with changed rows or parts clears that bar's row/parts-based
  results and adds a change-log entry. Unusual results are validated lazily: the changed bar and every later bar whose stored
  recent baseline holds it recompute; bars beyond that baseline keep their cached objects. A minutes-only change keeps detector bodies
  and refreshes `exact` everywhere (per-bar and map calls); the same baseline is rechecked against current exactness.
- **Live update.** Changing the candle under way and the one just closed works out only those bars (plus big-orders bars whose print
  slice or `ctx.now` cutoff changed); the rest of a 1,440-bar day is not recomputed. An unchanged frame returns the same cached
  maps/results with no detector work.
- **POC path.** Per-bar POC values are cached; `pocPath` assembles points/segments for the requested bars (include one bar before
  the view if the segment entering the view is wanted). `pocPointAt` returns `undefined` for an absent bar and `null` when it has no
  POC.
- **Replay.** Big orders ignore prints after `ctx.now` in both the pure detector and the cache; moving the page clock back or
  forward invalidates only the answers whose cutoff changed.

## Rules and defaults (plain words)

### 1. Unfinished auction — `UNFINISHED_DEFAULTS = { minShare: 0.05, bandShare: 0.1 }`

- **Extremes:** the highest and lowest **traded rows of the counted markets** (`buy + sell > 0`) in the loaded rows, after ignoring
  dust rows under **0.01 %** (`EXTREME_MIN_SHARE = 0.0001`) of the candle's total volume. Empty rows are never extremes. A $0.01
  trade one row beyond the high cannot move the extreme.
- **Rule:** look at the outer `bandShare` (default **10 %**) of the candle's traded price span at the high and at the low. The
  extreme is unfinished when **both sides traded inside that outer band** and the smaller side is at least `minShare` (default
  **5 %**) of the candle's own total volume. The mark stays at the extreme row (`low`); `buy`/`sell` are the band's sums. Boundary
  is inclusive (`>=`); zero `minShare` still requires both sides `> 0`.
- **Same market:** where the bar carries per-market `parts`, at least one market must itself show both sides in the extreme band
  (otherwise two markets' price offsets meet); `partsChecked` reports whether this was checked. Where `parts` are absent the
  aggregate rows are used and `partsChecked: false` says so.
- **Not judged:** when the outer band is narrower than one loaded price row (`spanBins × bandShare < 1`), the candle is not judged
  (`judged: false`, `high/low: null`). A one-row candle is still judged on its row; a candle with no volume is judged and finds
  nothing.
- **Why:** the old single-row extreme and 0.3 % threshold hung on the row size (on real BTC 3 days it fired on 4.9 % of 1m candles
  at $1, 34 % at $5, 60 % at $10 and 89 % at $25). Judging the outer band with a 5 % floor and refusing rows that cannot resolve
  the band gives a small share at every step where it is judged; coarse steps say not judged instead of marking nearly every
  candle.

### 2. Exhaustion at the extremes — `EXHAUSTION_DEFAULTS = { minRows: 3, minStartShare: 0.05, strict: true, zoneShare: 0.15, minShrink: 3 }`

- **Aggressor volume:** buys at the high, sells at the low.
- **Rule:** take the outer `zoneShare` (default **15 %**) of the candle's traded price span and split it into `minRows` equal
  price bands (default **3**; `minRows` is now the number of bands, each at least one row wide). Aggressive volume must be positive
  in every band and shrink from the inside band toward the extreme band by band (`strict: true`: strictly `>`; false allows ties).
  The inside-most band must hold at least `minStartShare` (default **5 %**) of the candle's total volume, and at least
  `minShrink` (default **3×**) the extreme band's aggressive volume. Empty/dust rows do not set the extreme.
- **Same market:** where the bar carries per-market `parts`, markets whose own aggressor volume is positive and shrinks in every
  band must together hold at least **half** of the zone's aggressor volume; otherwise the run is only markets' price offsets and is
  rejected. `partsChecked` says whether parts were checked; where absent the aggregate rule is used and `partsChecked: false`.
- **Not judged:** when a band is narrower than one loaded price row (`spanBins × zoneShare / minRows < 1`) or the candle has one
  row/no price span, `judged: false`. Coarse rows are not judged rather than firing on almost every candle.
- **Why:** on the same real BTC 3 days the old 3-row run fired on 46 % of 1m candles at $5 and 82 % at $10; the band rule gives
  1–13 % where judged, and parts majority removes cross-venue offset artifacts.

### 3. Unusual cells — `UNUSUAL_DEFAULTS = { length: 30, mult: 3.5 }`

- **Rule:** collect the positive row volumes of the previous `length` (default **30**) fully recorded closed candles that fall in
  the recent stretch `[bar.t - 2 × length × tfMs, bar.t)` (twice the span those candles cover). At least `length` exact candles in
  that stretch are required. Every positive current cell is judged against that pooled distribution with the shared anomaly rule:
  volume strictly above `mean + mult × population sd` (two-pass arithmetic, default `mult = 3.5`). Every row of the recent candles
  is an observation; a brand-new price level is judged like any other (no “same price row” requirement), and the current candle
  never enters its own baseline.
- **Not judged:** `undefined` when fewer than `length` exact candles lie inside the time-limited stretch, or the pooled baseline
  has fewer than `WARMUP` (12) row values. A long hole (e.g. 1,000 candles) therefore leaves no baseline instead of reaching
  before it. A forming/incomplete current candle still yields cells with `exact: false`.
- **Why pooled recent rows:** the same-price baseline had enough history for only 10–28 % of cells and never judged new prices;
  pooling recent rows judges every positive cell and still pops for about 1–2 % of cells (table below). On the 3-day live BTC
  sample this marked **1.3–1.9 %** of positive cells at 1m, **1.2–1.6 %** at 5m, **1.0–1.6 %** at 15m and **0.1–0.5 %** at 1h (only
  about half the 1h cells had a complete recent baseline in the 72-hour sample). The original same-price baseline marked 0.3–1.5 %
  of cells on the same sample.

### 4. Big orders in their cell — `BIG_ORDER_FLOOR_USD = 25_000`

- **Rule:** recorded market orders with `usd >= minUsd` (default `scaledUsd(25_000)`, coin-scaled as the page's size floors) whose
  `t` (first fill) is in `[bar.t, bar.t + tfMs)` **and `t <= ctx.now`** (replay ignores future prints), placed in the candle where
  they started and the row of their **start price**: a buy at its lowest fill (`lo ?? price`), a sell at its highest fill
  (`hi ?? price`), as the recorder's own order counts do (`binOf` on `step`, row low `bin × step`). Several venues' prints add
  together. Result rows (ascending low) have `{ count, sum, largest }` per side (`buy`, `sell`); orders under the floor and outside
  the candle are ignored.
- **Cut required:** `options.cut` is a required boolean (`BigOrdersOptions = { minUsd?, cut: boolean }`); the detector no longer
  guesses it from `prints.length`, because that length is after filtering and says nothing about the source window's cap. `exact`
  remains the candle's coverage flag, independent of `cut`.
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

## What is not judged, and when

| Situation | Unfinished / exhaustion | Unusual |
| --- | --- | --- |
| Row band narrower than one loaded price row | `judged: false`, `high/low: null` | — |
| One-row candle / no traded price span | Unfinished: judged on its row. Exhaustion: `judged: false` | — |
| Fewer than `length` exact candles inside twice the baseline span | — | `undefined` (not judged) |
| Baseline pooled rows fewer than `WARMUP` (12) | — | `undefined` |
| Forming candle, missing minutes, not settled | Still judged where resolution allows; `exact: false` | Cells still yielded where baseline exists; `exact: false` |
| Bar has no `parts` (single venue or source without) | Aggregate rule; `partsChecked: false` says same-market check was unavailable | — |
| Print after `ctx.now` (replay) | — | Big orders ignore it |
| Source print window cut at 5,000 | Big orders reports the caller's `cut` | — |

## Real rates by step (before and after the fix)

Measured **2026-12-24 10:37 UTC** with GET only from the live local server `http://127.0.0.1:8787`: 3 days
(2026-12-21 10:34 to 2026-12-24 10:33 UTC) of six BTC perpetuals aggregated (Hyperliquid, Binance, Bybit, OKX, Bitget, Deribit),
rows requested at $0.50 then grouped in the detector, 1m/5m/15m/1h. ETH was not recorded by this server. **Before** is the original
T16 code; **After** is this branch. “After judged” is the share of candles (or positive cells for unusual) that had enough row
resolution/baseline to be judged at all; the mark rates in After are over all loaded candles/cells (so a coarse step that is mostly
not judged cannot show a high mark rate). Auto rows are simulated from the median visible price range over sliding windows of up to
120 candles on a 600 px plot, taking the dyadic multiple of $0.25 nearest the requested 10.5/12.5/14.5 px row height (the actual
row height is shown in parentheses).

### Unfinished auction (share of loaded candles marked at high or low)

| TF | Step | Before | After | After judged |
|---|---|---:|---:|---:|
| 1m | $1 | 4.9% | 6.8% | 100.0% |
| 1m | $2 | 11.6% | 6.8% | 99.9% |
| 1m | $5 | 34.0% | 9.6% | 90.4% |
| 1m | $10 | 59.8% | 2.4% | 21.6% |
| 1m | $25 | 88.8% | 0.6% | 1.3% |
| 1m | Auto 10.5px ($8, 8.5px) | 51.5% | 4.4% | 39.6% |
| 1m | Auto 12.5px ($16, 17.0px) | 77.0% | 1.1% | 5.4% |
| 1m | Auto 14.5px ($16, 17.0px) | 77.0% | 1.1% | 5.4% |
| 5m | $1 | 1.0% | 3.7% | 100.0% |
| 5m | $2 | 2.2% | 3.6% | 100.0% |
| 5m | $5 | 11.1% | 4.9% | 100.0% |
| 5m | $10 | 30.0% | 8.6% | 81.6% |
| 5m | $25 | 73.4% | 3.1% | 12.6% |
| 5m | Auto 10.5px ($32, 14.6px) | 81.5% | 1.9% | 6.1% |
| 5m | Auto 12.5px ($32, 14.6px) | 81.5% | 1.9% | 6.1% |
| 5m | Auto 14.5px ($32, 14.6px) | 81.5% | 1.9% | 6.1% |
| 15m | $1 | 0.0% | 3.5% | 100.0% |
| 15m | $2 | 0.3% | 3.5% | 100.0% |
| 15m | $5 | 1.4% | 4.2% | 100.0% |
| 15m | $10 | 6.6% | 3.8% | 99.0% |
| 15m | $25 | 51.6% | 6.6% | 39.0% |
| 15m | Auto 10.5px ($64, 8.2px) | 90.9% | 2.1% | 3.5% |
| 15m | Auto 12.5px ($128, 16.4px) | 95.8% | 1.0% | 1.0% |
| 15m | Auto 14.5px ($128, 16.4px) | 95.8% | 1.0% | 1.0% |
| 1h | $1 | 0.0% | 2.8% | 100.0% |
| 1h | $2 | 0.0% | 2.8% | 100.0% |
| 1h | $5 | 0.0% | 5.6% | 100.0% |
| 1h | $10 | 1.4% | 4.2% | 100.0% |
| 1h | $25 | 12.5% | 5.6% | 88.9% |
| 1h | Auto 10.5px ($128, 14.8px) | 97.2% | 1.4% | 4.2% |
| 1h | Auto 12.5px ($128, 14.8px) | 97.2% | 1.4% | 4.2% |
| 1h | Auto 14.5px ($128, 14.8px) | 97.2% | 1.4% | 4.2% |

### Exhaustion at the extremes (share of loaded candles with a shrinking run)

| TF | Step | Before | After | After judged |
|---|---|---:|---:|---:|
| 1m | $1 | 0.3% | 3.2% | 99.9% |
| 1m | $2 | 3.9% | 2.8% | 97.9% |
| 1m | $5 | 46.1% | 1.0% | 19.6% |
| 1m | $10 | 82.3% | 0.4% | 2.5% |
| 1m | $25 | 58.3% | 0.0% | 0.2% |
| 1m | Auto 10.5px ($8, 8.5px) | 73.8% | 0.2% | 4.9% |
| 1m | Auto 12.5px ($16, 17.0px) | 86.3% | 0.1% | 0.6% |
| 1m | Auto 14.5px ($16, 17.0px) | 86.3% | 0.1% | 0.6% |
| 5m | $1 | 0.0% | 6.8% | 100.0% |
| 5m | $2 | 0.0% | 7.1% | 100.0% |
| 5m | $5 | 19.6% | 6.6% | 78.1% |
| 5m | $10 | 74.0% | 2.0% | 19.5% |
| 5m | $25 | 87.5% | 0.2% | 1.0% |
| 5m | Auto 10.5px ($32, 14.6px) | 77.4% | 0.1% | 0.6% |
| 5m | Auto 12.5px ($32, 14.6px) | 77.4% | 0.1% | 0.6% |
| 5m | Auto 14.5px ($32, 14.6px) | 77.4% | 0.1% | 0.6% |
| 15m | $1 | 0.0% | 11.1% | 100.0% |
| 15m | $2 | 0.0% | 10.5% | 100.0% |
| 15m | $5 | 2.1% | 12.9% | 98.6% |
| 15m | $10 | 47.4% | 9.8% | 54.7% |
| 15m | $25 | 87.5% | 1.4% | 6.6% |
| 15m | Auto 10.5px ($64, 8.2px) | 62.0% | 0.0% | 0.0% |
| 15m | Auto 12.5px ($128, 16.4px) | 14.6% | 0.0% | 0.0% |
| 15m | Auto 14.5px ($128, 16.4px) | 14.6% | 0.0% | 0.0% |
| 1h | $1 | 0.0% | 9.7% | 100.0% |
| 1h | $2 | 0.0% | 9.7% | 100.0% |
| 1h | $5 | 0.0% | 12.5% | 100.0% |
| 1h | $10 | 5.6% | 9.7% | 100.0% |
| 1h | $25 | 61.1% | 6.9% | 31.9% |
| 1h | Auto 10.5px ($128, 14.8px) | 56.9% | 0.0% | 0.0% |
| 1h | Auto 12.5px ($128, 14.8px) | 56.9% | 0.0% | 0.0% |
| 1h | Auto 14.5px ($128, 14.8px) | 56.9% | 0.0% | 0.0% |

### Unusual cells (share of positive cells marked)

| TF | Step | Before cells | After cells | After judged cells |
|---|---|---:|---:|---:|
| 1m | $1 | 1.5% | 1.3% | 99.0% |
| 1m | $2 | 1.4% | 1.4% | 99.0% |
| 1m | $5 | 1.4% | 1.7% | 99.0% |
| 1m | $10 | 1.5% | 1.8% | 99.0% |
| 1m | $25 | 1.5% | 1.9% | 98.9% |
| 1m | Auto 10.5px ($8, 8.5px) | 1.4% | 1.8% | 99.0% |
| 1m | Auto 12.5px ($16, 17.0px) | 1.4% | 1.8% | 98.9% |
| 1m | Auto 14.5px ($16, 17.0px) | 1.4% | 1.8% | 98.9% |
| 5m | $1 | 1.1% | 1.2% | 97.3% |
| 5m | $2 | 1.1% | 1.3% | 97.3% |
| 5m | $5 | 1.0% | 1.4% | 97.3% |
| 5m | $10 | 1.0% | 1.5% | 97.2% |
| 5m | $25 | 1.1% | 1.6% | 97.2% |
| 5m | Auto 10.5px ($32, 14.6px) | 1.1% | 1.5% | 97.1% |
| 5m | Auto 12.5px ($32, 14.6px) | 1.1% | 1.5% | 97.1% |
| 5m | Auto 14.5px ($32, 14.6px) | 1.1% | 1.5% | 97.1% |
| 15m | $1 | 0.8% | 1.0% | 89.5% |
| 15m | $2 | 0.7% | 1.1% | 89.5% |
| 15m | $5 | 0.7% | 1.2% | 89.5% |
| 15m | $10 | 0.6% | 1.2% | 89.5% |
| 15m | $25 | 0.7% | 1.2% | 89.3% |
| 15m | Auto 10.5px ($64, 8.2px) | 0.8% | 1.2% | 89.4% |
| 15m | Auto 12.5px ($128, 16.4px) | 0.7% | 1.6% | 89.0% |
| 15m | Auto 14.5px ($128, 16.4px) | 0.7% | 1.6% | 89.0% |
| 1h | $1 | 0.4% | 0.4% | 53.3% |
| 1h | $2 | 0.4% | 0.5% | 53.4% |
| 1h | $5 | 0.4% | 0.3% | 53.3% |
| 1h | $10 | 0.4% | 0.2% | 53.2% |
| 1h | $25 | 0.3% | 0.1% | 52.9% |
| 1h | Auto 10.5px ($128, 14.8px) | 0.3% | 0.0% | 51.6% |
| 1h | Auto 12.5px ($128, 14.8px) | 0.3% | 0.0% | 51.6% |
| 1h | Auto 14.5px ($128, 14.8px) | 0.3% | 0.0% | 51.6% |

## Honesty limits (S20)

- Extremes are judged at the loaded **row** (or the outer band of rows whose width the row can resolve), never at the tick; inverse
  order and empty rows are handled explicitly. Dust under 0.01 % of the candle's volume never sets an extreme.
- No delta at the extreme and no path inside a minute are produced.
- Approximate/forming candles remain approximate (`exact: false`); callers should draw them hollow/≈ or omit them from alerts.
- Unfinished/exhaustion say `judged: false` when rows are too coarse; unusual says `undefined` when the recent baseline is
  incomplete. `partsChecked` says whether the same-market rule could be applied.
- Large orders are only the recorded orders from the $25K floor; orders after `ctx.now` are ignored in replay; a 5,000-order answer
  cut is reported by the caller's required `cut`. The day read on the live server was cut; short view windows are the intended query.
- Cache correctness assumes bars and prints already handed over are immutable (the page replaces changed bars; pass a new
  `printsRevision` when prints change). A same-object in-place row edit is not detected; a new bar object at the same key is.
  Memory stays bounded structurally: one entry per loaded bar, at most 32 cached map objects, a 64-entry change log, one print
  slice per bar and a rolling baseline window per call.

## Tests, cost and equality

- `tests/rtb-footprint-signals.test.mts`: definitions, bands and boundaries, ties, dust, empty rows, one-row candles, inverse row
  order, several venues/parts (same-market and majority rules), incomplete minutes, forming candles, different grouping steps,
  units unaffected, cache reuse/exactness, replay clock cutoff for big orders.
- `tests/rtb-footprint-signals-incremental.test.mts`: new pure/cache results compared bit-for-bit to independent slow oracles
  (including `anomalies` for unusual cells), late-trade invalidation (changed bar + bars whose baseline holds it), custom starts
  exactness at the bar's own end, work counts per detector. Timing is printed as diagnostics only, never asserted (load made
  millisecond assertions flaky).
- `tests/rtb-footprint-signals-fixes.test.mts`: the verification findings — absent requested times in batch unusual, stale cells
  after the 64-entry change log, minutes-only `exact`, synthetic firing rates across $1/$2/$5/$10/$25 steps.
- `tests/rtb-footprint-signals-fuzz.test.mts`: 3,000 seeded mutations (late trades, dropped bars, gaps, step and option changes,
  replay clock back and forth, minutes-only changes, parts changes, prints out of order) comparing cache maps and per-bar results
  against the pure detectors every step, with full checks periodically.
- **Measured costs** (1,440 1m candles × 60 rows, step $5, Node on this PC; diagnostics only, not asserted):
  - first view of **60 candles × 60 rows** ≈ **20–30 ms**; unchanged frame ≈ **0.1–0.6 ms** (zero detector work); live update of
    the candle under way + just closed ≈ **1.0–1.8 ms** (2 bars recomputed per detector, 1 big-orders bar when only the live candle
    got a new print); full day ≈ **60–85 ms** cold.
- Cost techniques: unusual keeps one rolling baseline window (last K exact bars inside the time span, pooled volume array with a
  head index, mean/sd computed once per bar) for batch passes and a mini-batch for a small live delta, reuses parsed rows (with
  parts) per bar; `#syncData` only hashes bars whose object/rows/minutes/parts actually changed; big-orders batches append-only
  print revisions incrementally.

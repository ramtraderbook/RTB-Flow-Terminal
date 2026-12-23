# Fixed price grouping

The Footprint's **Price grouping** setting (`state.footprint.grouping`, optional; absent reads as `auto`) chooses the price
step of its rows:

- `auto` (the default and every old save or layout) uses the existing automatic regional grouping `fine * 2 ** lod.level(fineRowPx)`
  (12–16 CSS px rows, the same `FootprintLod` hysteresis). When the Footprint's Number size is Medium or Large it also coarsens the result by extra powers of two
  (`2 ** numberLevel`) so rows reach the size's minimum height (font + scaled halo + 2 px: 17.48 px Medium, 19.95 px Large):
  `numberAutoRowLevel` (`src/app/footprint/number-size.ts`) raises the level while the Auto rows are under that minimum and recovers only at minimum + 2 px
  (hysteresis), up to `NUMBER_AUTO_MAX_LEVEL`; `footprintRowStep` (`grouping-status.ts`) keeps the level per pane and resets it when the number size, grouping or
  context changes. Normal number size is the identity (level 0, the original step).
- a fixed multiple `1, 2, 4, 8, 16, 32, 64` of the recorded fine step (`fine * multiple`). It is saved coin-free as the multiplier, so a
  layout made on BTC means the same rows on ETH; the panel shows the resulting price size for the coin on screen (for example `$4`, `$0.10`,
  `$0.000002`). Its step is not changed by Number size; if its rows are too short or narrow for the chosen size, painting falls back to the
  largest smaller size that fits (Normal at worst; see `docs/rtb/footprint-mode.md`).

## Fallback and notice

A fixed multiple is used when its rows can be drawn and fit the view; otherwise the frame falls back to automatic grouping and says so:

- **Row height**: fixed rows apply from **3 CSS px** and recover only at **4 CSS px** (one pixel of hysteresis). `paintFootprint` draws each
  row `rowPx - 1` tall with a 1 px gap: below 3 px a 1–2 px bar and its gap blur together at DPR 1 (below 2 px the `Math.max(1, …)` floor
  makes rows overlap). At 3 px a DPR 1 bar is 2 CSS px with a 1 px gap and the per-candle POC notch keeps `rowDev - 2 >= 1` device px
  without hitting the painter's clamp; diagonal imbalance outlines are skipped by the painter below `h >= 3` (rowPx 4) and return there.
  Tall rows (a coarse fixed step zoomed in, 40–200 px) draw normally. The existing number LOD keys on the actual row height
  (`rowHeightCss`), hiding numbers below 14 px (12 to stay) and drawing them from there, so nothing prints over small fixed rows.
- **Rows in view**: at most **5,000 rows**, recovery at **4,000 rows** (20 % hysteresis). The count is truthful and cheap: for each chart
  candle reached by the seam and overlapping the time view, it sums the price bins its own high–low range intersects at the candidate
  step (`floor(high / step) - floor(low / step) + 1`, so unaligned bounds are counted by bins, not spans). A 700 px plot with 5 px rows and
  40 candles whose ranges span 2 bins each holds 80 rows, not the old span product (5,600), so a fixed step finer than Auto is usable in
  ordinary zooms. The estimate is memoised per pane by candidate step, whole-pixel view key and candle set identity/length (never by the
  view to the millisecond); a candle change recomputes. When candles are unknown the count is unknown and the cap does not fall back
  (the row-height rule still applies). The cap is checked only when the fixed step is finer than the automatic step (the only case that
  adds rows; a coarser fixed step draws fewer than Auto by design and is not capped).
  - Measured in Node with a no-op canvas context, `paintFootprint` costs about 0.4–0.5 ms at 1,000 rows in view, 0.7–1.7 ms at 5,000 and
    about 2 ms at 20,000; 5,000 rows of answer JSON are roughly 125 KB at ~25 bytes a row, against `FOOTPRINT_BUDGET`'s 5,000
    instrument-minutes per answer. 5,000 / 4,000 keeps both paint and a rows answer bounded.
  - **What the cap does and does not bound**: it bounds the rows of the visible candles (paint) and a view-only rows answer. The seam
    receives the view and the chart candles only; when a running statistic makes the footprint ask from the start of the day (`dayRows`,
    `heat-pane.ts`), that earlier part of the window is not in the seam's candle estimate, so the load for a day-start running statistic is
    not capped by this number (the visible paint still is). A backend-side row cap or passing the actual ask window into the seam would be
    needed to bound that extended load.

The notice is transition-only: it is said once when the frame enters a fallback (or its reason changes), only while the footprint is
switched on and its bars are actually shown (`state.show.footprint` and the previous frame's LOD `barAlpha > 0.05`), and only when the
shared `.map-said` box is free (no candle-length note on screen; a pending notice waits and says once it is free). It is never said while
replaying; a fallback that starts (or changes reason) in replay is said once when live and visible again. `fine = 0` is treated as
undecided, not as a return to Auto, and a fresh context's fallback on load/coin/timeframe change is its initial state, not a transition:
nothing is announced there and no status toggles across a load. The per-pane hysteresis and notice state is keyed by setting, fine step, number size, timeframe, coin, market id and the markets counted, and starts fresh when any of them changes (a chosen multiple that qualifies at 3.5 px
is not held back by an old 1.75 px fallback).

The panel row uses the live status only when it belongs to the current coin, timeline, market set, setting, number size and fine step, the footprint
is switched on and producing, and the status is fresh (within 1.5 s). Otherwise it shows price sizes from the current mark price's grid
and no fallback note; this fixes stale notes with the footprint off and stale prices after a coin switch. While a saved fixed choice is in fallback,
its selected option label is shown with ` → Auto at this zoom` (`groupingShownLabel`), so the saved choice still names its price size while saying what is drawn;
the fallback note below explains why. Option values (Auto and the fixed price sizes) stay plain; only the `Price grouping` name is starred.

## No backend change

The recording and its questions already accept any whole multiple of the recorded fine step without a backend change:

- `FootprintRecorder` sets a market's `fine` step from `gridStepFor(price) / 40` on its first fill (`src/shared/footprint.ts:722`).
- `queryMany` (and `query`, which calls it) computes `step = fine * max(1, round(rowStep / fine))` (`src/shared/footprint.ts:1226`)
  and merges each market's recorded bins onto that step (`whole` when the factor is an integer, line 1234 and 1251). Any positive `rowStep`
  is accepted and rounded to a multiple of `fine`; the HTTP route only rejects negative `rows` (`src/server/v2/api.mts:909`).

The chosen multiple is applied at the single existing step point in `HeatPane.#footprintAsk`, as one explicit modified line that wraps the
unchanged upstream automatic expression in a call to our `footprintRowStep` (`src/app/panes/heat-pane.ts`, `#footprintAsk`):
`fine > 0 ? fine * 2 ** this.#lod.level(fineRowPx) : 0` is still evaluated, so `FootprintLod.level` runs exactly as in Auto and keeps
its hysteresis for number visibility, fades and `heatmapShare`. `footprintRowStep` returns that step under Auto with any number-size row coarsening
(`autoStep * 2 ** numberLevel`), and the fixed step otherwise. Everything else (hysteresis state per pane in a `WeakMap`, the rows memo,
the live status and the notice) is in `src/app/footprint/grouping-status.ts`; no upstream object is patched. Because the fixed step does
not depend on zoom, `FootprintData`'s grid key (`src/app/panes/footprint.ts:326`) stays the same while zooming and does not ask for the
bars again; changing the setting or crossing a fallback changes the grid and asks for the view again while old bars stay drawn.

## Older history (Plus archive) and finer grouping

The long history's files may hold older minutes recorded on coarser rows. When a fixed (or Auto) grouping asks for rows finer than what
was recorded, the archive spreads one recorded bucket's volume across several rows, so those rows—and the per-candle point of control and
value area computed from them—are estimates even though the candle is settled and covered. The page cannot currently know a bar's
recorded archive step: `FootprintResponse` and `Bar` carry only answer-level `step`/`fine` and `older?: boolean`
(`src/app/source.ts:76-78`, `src/app/footprint/types.ts:8-25`); `chart-history.ts` assigns `step` from the requested/live step and
`fine` from the live source or the `ROW_STEP` fallback (`:471,514,537,555-556`) and marks archive bars only `older: true` (`:917-927`);
`chart-files.ts:120-145` reads the block's height and spreads file bins onto the requested step (`size = height / step`); and the archive
writer already chooses the hour's finest minute step and spreads coarser minutes onto it (`src/rtb/orderflow/chart-writer.mts:56-84`), so
the per-minute recorded step is not in the file at all. The same can happen in Auto today when its requested step is finer than the archive
bucket. Detecting it would need the archive format/writer to record a per-minute/per-bar recorded footprint step (or expose the block
height at least for reader spreading) and chart-files/chart-history to carry it on each `Bar`, after which `valueApprox`
(`src/app/footprint/value.ts`) could mark such bars ≈ and the grouping could fall back or warn. That is not changed here; the grouping
panel note says plainly that older history may be recorded on coarser rows and a finer grouping then spreads it.

## Shared with the rest of the footprint

Bar stats, imbalance marks, stacked zones, naked points of control, the traps, row hover/Range readings and the per-candle point of control and
value area all read `FootprintData.step` and the same bars. They therefore automatically use the fixed grouping, and with `auto` nothing changes:
the golden drawing test (`tests/rtb-footprint-defaults.test.mts`) stays identical. When the setting changes, `FootprintData.ensure` sees a
new grid key (`step|cuts`), asks the visible window again (sliced by `FOOTPRINT_BUDGET`, newest first) while keeping the old bars drawn
until the answer replaces them; `#sizes` warm-up and `#statSums` are sums-only and unaffected. A layout applied with a multiple on
another coin uses that coin's `fine` × the same multiplier (labels follow its fine; too fine at the current zoom falls back to Auto). The
phone's `history-window.ts` memory share counts recorded footprint rows read from files, not this display grouping, so it is unchanged;
the same paint/rows cap applies. In replay the grouping still applies; the notice is suppressed while replaying and said once live if
still in fallback.

## Known limits

- **Numbers on old rows during a reload (also possible in Auto)**: while a changed grouping is reloading, the old bars stay drawn at
  their old `FootprintData.step` until the answer arrives, while the LOD's number gate already uses the new frame's `rowHeight` from the
  requested step. Old finer rows can therefore print numbers for a frame or a slice until the new answer replaces them. This is the same
  class as Auto's step changes upstream; fixing it would mean editing upstream `panes/footprint.ts`/`HeatPane` paint gating.
- **Bar stats Range summary not keyed by grouping**: the Bar stats table's Range summary keeps a snapshot keyed without the grouping
  multiple (the same class exists upstream); a Range panel reopened over an unchanged view while the grouping changes can show the previous
  rows' summary until the snapshot key changes. Fixing it means editing `range/bars-lines.ts` / its held key.
- **Cap is skipped when fixed is coarser than Auto**: by design, a coarser fixed step draws fewer rows than Auto, so the 5,000-row cap is
  only applied when the fixed step is finer than Auto. A coarse fixed step zoomed out over very many bars relies on Auto's own existing
  bounds.
- **Older archive history can be spread onto finer rows**: described above; per-candle values on such bars are estimates not marked ≈
  until the archive exposes its recorded step.
- **Day-start running-statistic load is not capped**: the visible rows estimate does not include the earlier part of the window a
  running statistic asks from the start of the day (`#footprintAsk` `dayRows`); a backend row cap or passing the actual ask window into
  the seam is needed for that.

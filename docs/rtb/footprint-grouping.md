# Fixed price grouping

The Footprint's **Price grouping** setting (`state.footprint.grouping`, optional; absent reads as `auto`) chooses the price
step of its rows:

- `auto` (the default and every old save or layout) uses the existing automatic regional grouping unchanged: `fine * 2 ** lod.level(fineRowPx)`,
  with rows kept 12–16 CSS px tall and the same hysteresis (`FootprintLod`).
- a fixed multiple `1, 2, 4, 8, 16, 32, 64` of the recorded fine step (`fine * multiple`). It is saved coin-free as the multiplier, so a
  layout made on BTC means the same rows on ETH; the panel shows the resulting price size for the coin on screen (for example `$4`, `$0.10`,
  `$0.000002`).

## Fallback and notice

A fixed multiple is used when its rows can be drawn and fit the view; otherwise the frame falls back to automatic grouping and says so:

- **Row height**: fixed rows apply from **3 CSS px** and recover only at **4 CSS px** (one pixel of hysteresis). `paintFootprint` draws each
  row `rowPx - 1` tall with a 1 px gap: below 3 px a 1–2 px bar and its gap blur together at DPR 1 (below 2 px the `Math.max(1, …)` floor
  makes rows overlap). At 3 px a DPR 1 bar is 2 CSS px with a 1 px gap and the per-candle POC notch keeps `rowDev - 2 >= 1` device px
  without hitting the painter's clamp; diagonal imbalance outlines are skipped by the painter below `h >= 3` (rowPx 4) and return there.
  Tall rows (a coarse fixed step zoomed in, 40–200 px) draw normally. The existing number LOD keys on the actual row height
  (`rowHeightCss`), hiding numbers below 14 px (12 to stay) and drawing them from there, so nothing prints over small fixed rows.
- **Rows in view**: at most **5,000 rows** (rows per bar × bars in view), recovery at **4,000 rows** (20 % hysteresis), matching
  `FOOTPRINT_BUDGET`'s 5,000 instrument-minutes per answer. Measured in Node with a no-op canvas context, `paintFootprint` cost about
  0.4–0.5 ms for 1,000 rows in view, 0.7–1.7 ms for 5,000 and about 2 ms for 20,000; the cap bounds both the paint and the number of
  rows an answer can produce for a fine fixed step. It is counted only when the fixed step is finer than the automatic step (only then
  can it add rows over today's grouping).

While a fallback is active the map shows a short `.map-said` notice on the transition into the fallback (or a change of reason), never
every frame and never during replay; the Footprint panel row shows the same state under the select, and the saved multiple stays selected
so zooming back in restores it.

## No backend change

The recording and its questions already accept any whole multiple of the recorded fine step without a backend change:

- `FootprintRecorder` sets a market's `fine` step from `gridStepFor(price) / 40` on its first fill (`src/shared/footprint.ts:722`).
- `queryMany` (and `query`, which calls it) computes `step = fine * max(1, round(rowStep / fine))` (`src/shared/footprint.ts:1226`)
  and merges each market's recorded bins onto that step (`whole` when the factor is an integer, line 1234 and 1251). Any positive `rowStep`
  is accepted and rounded to a multiple of `fine`; the HTTP route only rejects negative `rows` (`src/server/v2/api.mts:907-908`).

The chosen multiple is applied at the single existing step point in `HeatPane.#footprintAsk`, as one explicit modified line that wraps the
unchanged upstream automatic expression in a call to our `footprintRowStep` (`src/app/panes/heat-pane.ts`, `#footprintAsk`):
`fine > 0 ? fine * 2 ** this.#lod.level(fineRowPx) : 0` is still evaluated, so `FootprintLod.level` runs exactly as in Auto and keeps
its hysteresis for number visibility, fades and `heatmapShare`. Everything else (hysteresis state per pane in a `WeakMap`, the live
status and the notice) is in `src/app/footprint/grouping-status.ts`; no upstream object is patched. Because the fixed step does not
depend on zoom, `FootprintData`'s grid key (`src/app/panes/footprint.ts:325`) stays the same while zooming and does not ask for the
bars again; changing the setting or crossing a fallback changes the grid and asks for the view again while old bars stay drawn.

## Shared with the rest of the footprint

Bar stats, imbalance marks, stacked zones, naked points of control, the traps, row hover/Range readings and the per-candle point of control and
value area all read `FootprintData.step` and the same bars. They therefore automatically use the fixed grouping, and with `auto` nothing changes:
the golden drawing test (`tests/rtb-footprint-defaults.test.mts`) stays identical.

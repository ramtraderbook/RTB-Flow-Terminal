# Fixed price grouping

The Footprint's **Price grouping** setting (`state.footprint.grouping`, optional; absent reads as `auto`) chooses the price
step of its rows:

- `auto` (the default and every old save or layout) uses the existing automatic regional grouping unchanged: `fine * 2 ** lod.level(fineRowPx)`,
  with rows kept 12–16 CSS px tall and the same hysteresis (`FootprintLod`).
- a fixed multiple `1, 2, 4, 8, 16, 32, 64` of the recorded fine step (`fine * multiple`). It is saved coin-free as the multiplier, so a
  layout made on BTC means the same rows on ETH; the panel shows the resulting price size for the coin on screen (for example `$4`, `$0.10`,
  `$0.000002`).

## Fallback and notice

A fixed multiple is used when its rows are legible and affordable; otherwise the frame falls back to the automatic step and says so:

- **Legibility**: a row must be at least **12 CSS px** tall. That is the automatic policy's own `coarsenHeight` (`FOOTPRINT_POLICY` in
  `src/app/panes/footprint.ts`): below it automatic grouping itself already coarsens. Once fallen back, a fixed step returns only when rows reach
  **16 CSS px** (`refineHeight`), the same 12–16 px band automatic grouping uses, so zooming across the limit does not flap.
- **Rows in view**: at most **5,000 rows** (rows per bar × bars in view, `FOOTPRINT_BUDGET`'s figure), with recovery at **4,000 rows**.
  Measured at the footprint's normal visibility (a 14 px slot on a 900 px plot is about 64 bars; a 420 px plot with 12 px rows holds 35 rows a
  bar), that is about 2,240 rows. The cap is counted only when the fixed step is finer than the automatic step (only then can it add rows over
  today's grouping; falling back to Auto would otherwise draw at least as many rows).

While a fallback is active the map shows a short note in its existing `.map-said` notice (once on entering the fallback or when the reason
changes, not on every frame), the Footprint panel row shows the same state under the select, and the raw saved multiple stays selected so zooming
back in restores it.

## No backend change

The recording and its questions already accept any whole multiple of the recorded fine step without a backend change:

- `FootprintRecorder` sets a market's `fine` step from `gridStepFor(price) / 40` on its first fill (`src/shared/footprint.ts:722`).
- `queryMany` (and `query`, which calls it) computes `step = fine * max(1, round(rowStep / fine))` (`src/shared/footprint.ts:1226`)
  and merges each market's recorded bins onto that step (`whole` when the factor is an integer, line 1234 and 1251). Any positive `rowStep`
  is accepted and rounded to a multiple of `fine`; the HTTP route only rejects negative `rows` (`src/server/v2/api.mts:907-908`).

The chosen multiple is applied at the single existing step point in `HeatPane.#footprintAsk` (`src/app/panes/heat-pane.ts:2235-2238`), through
the pure `footprintStep` in `src/app/footprint/grouping.ts`. Because the fixed step does not depend on zoom, `FootprintData`'s grid key
(`src/app/panes/footprint.ts:325`) stays the same across zooming and does not ask for the bars again; only a fallback changes the grid.

## Shared with the rest of the footprint

Bar stats, imbalance marks, stacked zones, naked points of control, the traps, row hover/Range readings and the per-candle point of control and
value area all read `FootprintData.step` and the same bars. They therefore automatically use the fixed grouping, and with `auto` nothing changes:
the golden drawing test (`tests/rtb-footprint-defaults.test.mts`) stays identical.

# Footprint mode

Footprint mode (T5, S8) is a mode of the same map: no new pane, canvas, backend or loader. Entering shows the footprint, dims the heatmap behind it, zooms the time axis to readable candles and shows Bar stats under the chart with delta, CVD and volume at first; leaving gives back the zoom, the heatmap, the footprint switch and the Bar stats switch and rows that were there before. The person's Footprint style, grouping, colours and other Footprint settings remain ordinary settings and save as usual.

## What the owner decided (L12, L14)

- Free zoom, as the map already works: zooming in may leave one large candle; zooming out makes candles smaller until the numbers stop printing. No forced one-candle snap and no forced delta-only portrait style; the Footprint style is the person's own setting.
- A phone gets an `FP` tab in the dock right after Map; on a computer the Footprint panel's button enters and leaves and a chip at the top of the map says the mode is on and leaves in one press.
- Bar stats defaults to **delta, CVD, volume** (three rows; liquidations are not shown by default). Rows picked in Bar stats while in the mode are remembered as the mode's rows and never overwrite the rows outside.
- Our CSS is in `src/rtb/mode/footprint-mode.css`, never in `mobile.css` or `styles.css`.
- Outside the mode nothing changes: first visit, saves and layouts are as before.

## Pure state machine (`src/rtb/mode/footprint-mode.ts`)

`FootprintModeState` holds:

- `heatBehind`: `'off' | 'faint' | 'normal'` — extra dimming of the heatmap behind the footprint. Factors: `off = 0`, `faint = 0.25` (default, 25 % visible), `normal = 1` (no extra dimming; the footprint's own fade still applies).
- `candles`: `'auto' | 2 | 3 | 5 | 8` — how many candles fit when entering. Auto reads `FOOTPRINT_POLICY.sellBuyEnterWidth` (120 px), the width at which the footprint prints numbers, and clamps so at least two candles fit (slot never wider than half the plot). On a phone portrait this is about three candles at 360-412 px.
- `showStats`: boolean (default true) — whether entering turns Bar stats on.
- `rows`: string[] (default `['delta', 'cvd', 'vol']`) — the rows kept for the mode.
- `active` and `snapshot` — persisted only so a page closed inside the mode can restore the snapshot on boot and start outside.

`enter(state, snapshot, options)` returns the patch (`show.footprint: true`, `show.stats: true` when `showStats`, `barStats: rows`) and the zoom target (`zoomTarget`). Entering twice is a no-op.

`leave(state, now)` returns the exact inverse patch from the snapshot (`show.footprint`, `show.stats`, `barStats` in their original order) and the restored view:

- If the map was **not following** live, the exact view (`t0`, `t1`, `p0`, `p1`) is restored.
- If it **was following** live, the restored time window is shifted by `now - snapshot.at`, keeping the live edge's original margin (`snapshot.view.t1 - snapshot.at`), and following is restored. The price window is restored as it was.

Leaving without entering is a no-op. `restoreAfterBoot` is `leave`: a reload inside the mode applies the snapshot first and stays outside. The snapshot also carries the coin and `marketId` it was taken on (`modeSnapshotOf(..., place)`, `sameSnapshotPlace`). On boot the snapshot's switches and Bar stats rows are restored either way, but its stored view is applied with `setModeView` only when the coin and market still match; a coin change reloads the page (new `?coin=` address), so on another coin or market the normal framing of the new coin stands and the page still starts outside the mode. A snapshot written before the coin and market fields existed restores its switches and rows but never its view.

`rememberModeRows` stores row picks made inside the mode only; picks made outside do not change the mode's rows. `modeChangeAction` decides: a timeframe change **stays** and refits the zoom for the new candles; a coin change **leaves** (settings restored, old-coin view not applied; the normal coin-change framing frames the new coin); replay changes, Go to and Bar stats changes stay. `modeTabAction` gives the tab rules: FP enters/leaves showing Map; Map while active leaves; any other dock tab while active leaves without showing Map.

The state lives in our own localStorage key `hlm-footprint-mode-v1`; it never adds keys to `AppState`, the saved page (`hlm-app-v2`), layouts or the dock tab key (`hlm-dock-tab-v4`).

## Seams in upstream files

Only marked added lines, no modified upstream lines:

- `src/app/main.ts` — an import of `attachFootprintMode` from `src/rtb/mode/footprint-mode-ui.ts` and one call after the first `heat.fit()` with `{ store, dock, heat, refreshPanel }`.
- `src/app/panes/heat-pane.ts` — one marked method `setModeView(v, follow, liveMargin)` that sets the view, live margin, follow flag and invalidates once. This lets entering and leaving set the exact view without touching the map's private follow state in upstream code.
- `src/app/footprint/panel.ts` — a marked import of `footprintModeRows` and one marked spread call in the panel body.
- `src/app/help.ts` — one marked help sentence in `HELP.footprint.body`.

No change to `dock.ts`, `store.ts`, `toolbar.ts`, `mobile.css`, `styles.css`, `layout.ts` or `src/app/panes/footprint.ts`.

### Heat dimming

The heatmap's strength is applied in `HeatPane.#style()` through `#lodFrame.heatmapOpacity` (`heatmapShare(barAlpha)`), used by both the WebGL and 2D renderers. To avoid modifying that upstream line, the mode factor is applied in our CSS to the heat renderer canvas alone: `.pane.heat > canvas:first-child { opacity: var(--rtb-footprint-heat, 1); }`. The WebGL/2D heat canvas is the first child of `.pane.heat`; the overlay (candles, price line, footprint, candle levels, levels), the dust canvas and the pulse canvas are separate and keep their contrast. Nothing per frame beyond the browser compositing that one opacity; the variable is written only when entering, leaving or changing the setting.

### Phone FP tab and map tab id

The FP tab is a button of our own appended to `dock.root` right after the Map button, styled by the upstream `.dock-tab` rules. It is inside `.dock`, which is hidden on desktop and shown on phone layouts, so it is present on every phone layout and absent on desktop/tablets in desktop layout. It is not a `DockTab`, not in `DOCK_TABS`, and never written to the dock storage or `DEFAULT_TAB`.

Tapping FP when inactive enters the mode and shows Map through `dock.show('map')` (which does not save the chosen tab); tapping FP again or tapping Map leaves it. Tapping any other tab leaves it through the wrapped `dock.onChange`. While active, our module marks the FP button active and moves `dock.ink` under it, and `<main>` keeps `data-tab="map"` so every upstream phone layout and `mobile.css` rule for the Map needs no new id. Our CSS adds only a `text-overflow` safeguard on dock tab labels so one more tab fits at 360-430 px.

### Phone FP tab: Bar stats under the map and the Stats tab

Upstream `mobile.css` hides `.chart-col > .pane:not(.heat)` under the map unless the pane's own tab is open (`main[data-tab="stats"]` for `.pane.bars`). Our runtime writes markers on `<html>` while the mode is active: `data-rtb-fp="on"` whenever the mode is active, and `data-rtb-fp-stats="on"` only while the mode's **Show statistics under the candles** setting is on. `footprint-mode.css` therefore shows `.pane.bars` on the FP tab (`main[data-tab="map"]`) only behind `html[data-rtb-fp-stats]` and only on phone layouts: upright (`data-layout^="phone"`) it takes 30% of the area under the map (about 240 px at 412x915) and held sideways (`data-layout="phone-landscape"`) it takes 38% of the width beside the map (about 320 px at 844x390, with the map still drawing and resizing in the first grid column). Those are upstream's default Stats-tab shares (portrait 0.3, landscape 0.38). Nothing is shown on a plain Map tab outside the mode, and with the setting off the stats marker is absent so the pane stays hidden.

Tapping the **Stats** tab that appears while the mode has statistics on leaves the mode but keeps `show.stats` on (the snapshot's outside Bar stats rows are restored), so the tab the person tapped stays and opens; our runtime does not mark Map as lit. Any other tab leaves the mode normally and restores the snapshot's switches.

## Boot, view and hooks

- `attachFootprintMode` loads our key; if it was `active` with a snapshot (page closed inside the mode), it applies the snapshot state and view and clears active (stays outside). The view is applied only when the snapshot's coin and `marketId` match the ones on screen (`restoreModeAfterBoot`); otherwise the snapshot switches and rows are restored and normal framing of the new coin stays.
- It wraps `dock.onChange`, subscribes to the store (row picks, timeframe refit, coin leave) and wraps `heat.fit` so a recentre or a refit while active keeps the readable footprint zoom (via `targetView` keeping the live edge's share of the span, or the centre when static).
- `enter` writes the snapshot to our key **before** applying the patch.
- The chip (`Footprint mode* · Leave*`) is mounted inside `heat.root` and shown only while active. Escape does not leave the mode; panels use Escape.
- Help: one sentence in `HELP.footprint`, and the guide section `footprint-mode` (`src/rtb/guide/sections.ts` + eleven `src/rtb/guide/i18n/*.json` overlays; the earlier `RTB_SECTIONS` export stays its three sections and `RTB_ALL_SECTIONS` adds the mode section).
- New texts live in `src/rtb/i18n/*.json` (eleven packs) and every user-facing control label goes through `ours()`.

## Tests

- `tests/rtb-footprint-mode.test.mts` — pure state machine (random enter/leave inverses, snapshot restore on boot, snapshot coin/market place, rows inside/outside, zoom targets and DPR independence, tab/change rules, no saved keys or layout keys), pack coverage, hook source assertions.
- `tests/rtb-footprint-mode-ui.test.mts` — guide section and overlays, panel labels through `ours()`, FP button/ink/CSS seams (including the scoped `.pane.bars` Map-tab rules), help sentence, docs.
- `tests/rtb-footprint-mode-runtime.test.mts` — the real runtime controller against fake store/dock/heat: phone entry/exit mode markers, stats marker with the setting off, tapping the Stats tab leaves the mode and keeps statistics open, and boot restore with the same/other coin or market.
- `tests/rtb-guide-overlay.test.mts`, `tests/rtb-guide-labels.test.mts` — updated for the fourth RTB section (`RTB_MODE_SECTION` / `RTB_ALL_SECTIONS`).

Known limits and what to look at in a live check: the FP tab shares the bar at 360 px with all tabs enabled (labels shorten rather than overlap); the chip at the top centre of the map should not cover the map legend or tools on small windows; entering/leaving uses the map's own painters, so a visible footprint load may trail the zoom by its normal load time; no new data is requested.

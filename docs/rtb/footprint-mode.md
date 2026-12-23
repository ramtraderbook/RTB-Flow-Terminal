# Footprint mode

Footprint mode (T5, S8) is a mode of the same map: no new pane, canvas, backend or loader. Entering shows the footprint, dims the heatmap behind it, fits the time axis and the price axis to readable candles and shows Bar stats under the chart with delta, CVD and volume at first; leaving gives back the zoom, the price window, the heatmap, the footprint switch and the Bar stats switch and rows that were there before. The person's Footprint style, grouping, colours and other Footprint settings remain ordinary settings and save as usual.

## What the owner decided (L12, L14)

- Free zoom, as the map already works: zooming in may leave one large candle; zooming out makes candles smaller until the numbers stop printing. No forced one-candle snap and no forced delta-only portrait style; the Footprint style is the person's own setting.
- A phone gets an `FP` tab in the dock right after Map; on a computer the Footprint panel's button enters and leaves and a small chip at the map's plot bottom-left says the mode is on and leaves in one press. The chip is desktop only: on a phone layout the FP tab itself shows the state and no chip is drawn.
- Bar stats defaults to **delta, CVD, volume** (three rows; liquidations are not shown by default). Rows picked in Bar stats while in the mode are remembered as the mode's rows and never overwrite the rows outside. Bar stats stays on with the outside rows restored when the person taps the Stats tab that the mode showed under the map.
- Our CSS is in `src/rtb/mode/footprint-mode.css`, never in `mobile.css` or `styles.css`; it does not restyle upstream's dock tabs.
- Outside the mode nothing changes: first visit, saves and layouts are as before.

## Pure state machine (`src/rtb/mode/footprint-mode.ts`)

`FootprintModeState` holds:

- `heatBehind`: `'off' | 'faint' | 'normal'` — extra dimming of the heatmap behind the footprint. Factors: `off = 0`, `faint = 0.25` (default, 25 % visible), `normal = 1` (no extra dimming; the footprint's own fade still applies).
- `candles`: `'auto' | 2 | 3 | 5 | 8` — how many candles fit when entering. Auto aims a slot `AUTO_WIDTH_MARGIN_PX` (1 px) above `FOOTPRINT_POLICY.sellBuyEnterWidth` (120 px), the width at which the footprint prints numbers, and clamps so at least two candles fit (slot never wider than half the plot). The 1 px margin keeps floating point division from landing at 119.99999999999999 (which happened for many integer plot widths, e.g. 1000, 308, 368, 383, 413) below the strict `>= 120` threshold. Under 240 px a two-candle plot cannot reach 120 px; Auto caps at two candles there (the slot is at most half the plot). DPR never changes the layout in CSS pixels.
- `showStats`: boolean (default true) — whether entering turns Bar stats on.
- `rows`: string[] (default `['delta', 'cvd', 'vol']`) — the rows kept for the mode.
- `active` and `snapshot` — persisted only so a reload inside the mode can restore the snapshot on boot and start outside.

`enter(state, snapshot, options)` returns the patch (`show.footprint: true`, `show.stats: true` when `showStats`, `barStats: rows`) and the zoom target (`zoomTarget`). Entering twice is a no-op.

`leave(state, now)` returns the exact inverse patch from the snapshot (`show.footprint`, `show.stats`, `barStats` in their original order) and the restored view:

- If the map was **not following** live, the view (`t0`, `t1`, `p0`, `p1`) is restored.
- If it **was following** live, the restored time window is shifted by `now - snapshot.at`, keeping the live edge's original margin (`snapshot.view.t1 - snapshot.at`), and following is restored. The price window (`p0`/`p1`) is restored exactly as it was in both cases.
- Leaving without entering is a no-op. `restoreAfterBoot` is `leave`: a reload inside the mode applies the snapshot first and stays outside. The snapshot also carries the coin and `marketId` it was taken on (`modeSnapshotOf(..., place)`, `sameSnapshotPlace`). On boot the snapshot's switches and Bar stats rows are restored either way, but its stored view is applied with `setModeView` only when the coin and market still match; a coin change reloads the page (new `?coin=` address), so on another coin or market the normal framing of the new coin stands and the page still starts outside the mode. A snapshot written before the coin and market fields existed restores its switches and rows but never its view.

`rememberModeRows` stores row picks made inside the mode only; picks made outside do not change the mode's rows.

`modeChangeAction` decides: a timeframe change **stays** and refits the time zoom and price axis for the new candles; a `marketId` change on the running page is a market of the SAME coin (real coin changes reload the page), so it **stays** in the mode and keeps the view without refitting; replay changes, Go to and Bar stats changes stay. Only a coin change (which reloads the page) leaves the mode in practice. `modeTabAction` gives the tab rules: FP enters/leaves showing Map; Map while active leaves; any other dock tab while active leaves without showing Map.

## Storage, page ownership and shared settings

The state lives in our own localStorage key `hlm-footprint-mode-v1`; it never adds keys to `AppState`, the saved page (`hlm-app-v2`), layouts or the dock tab key (`hlm-dock-tab-v4`).

- **Owner id and heartbeat**: each page gets an id (kept per tab in `sessionStorage` under `hlm-footprint-mode-page`, or in memory when session storage is unavailable). An active session is stored with `owner` and a `beat` timestamp, written on entering and refreshed every `MODE_HEARTBEAT_MS` (10 s) while active (and on each active save). A stored active session belongs to a page only when its `owner` equals that page's id (a reload of the same tab) or when the owner is gone: `owner` differs and `now - beat >= MODE_OWNER_STALE_MS` (120 s, longer than a hidden background tab's throttled timer), or the stored record is from before ownership existed.
- **Another live page never consumes it**: a page with a different id that opens while the stored owner's heartbeat is fresh loads only the mode settings and stays outside; it leaves the stored `active` and `snapshot` untouched. A crashed owner's leftover (stale heartbeat) is taken and restored once, and the new page starts outside.
- **Mode settings stay shared**: `heatBehind`, `candles`, `showStats` and `rows` are merged from storage on every save (a page writes only the setting it changed) so another page writing a setting never drops the active owner's snapshot, and the active owner's heartbeat or leave keeps settings another page changed. A `storage` event syncs settings into a live page.
- The snapshot is written before the store patch when entering and cleared after the inverse patch when leaving.

## Seams in upstream files

Only marked added lines, no modified upstream lines:

- `src/app/main.ts` — an import of `attachFootprintMode` from `src/rtb/mode/footprint-mode-ui.ts` and one call after the first `heat.fit()` with `{ store, dock, heat, refreshPanel }`.
- `src/app/panes/heat-pane.ts` — one marked method `setModeView(v, follow, liveMargin)` that sets the view, live margin, follow flag and invalidates once.
- `src/app/footprint/panel.ts` — a marked import of `footprintModeRows` and one marked spread call in the panel body.
- `src/app/help.ts` — one marked help sentence in `HELP.footprint.body`.

No change to `dock.ts`, `store.ts`, `toolbar.ts`, `mobile.css`, `styles.css`, `layout.ts` or `src/app/panes/footprint.ts`.

### Heat dimming

The heatmap's strength is applied in `HeatPane.#style()` through `#lodFrame.heatmapOpacity` (`heatmapShare(barAlpha)`), used by both the WebGL and 2D renderers. To avoid modifying that upstream line, the mode factor is applied in our CSS to the heat renderer canvas alone: `.pane.heat > canvas:first-child { opacity: var(--rtb-footprint-heat, 1); }`. The WebGL/2D heat canvas is the first child of `.pane.heat`; the overlay (candles, price line, footprint, candle levels, levels), the dust canvas and the pulse canvas are separate and keep their contrast. Nothing per frame beyond the browser compositing that one opacity; the variable is written only when entering, leaving or changing the setting.

### Phone FP tab, chip and map zoom

The FP tab is a button of our own appended to `dock.root` right after the Map button, styled by the upstream `.dock-tab` rules. It is inside `.dock`, which is hidden on desktop and shown on phone layouts, so it is present on every phone layout and absent on desktop/tablets in desktop layout. It is not a `DockTab`, not in `DOCK_TABS`, and never written to the dock storage or `DEFAULT_TAB`.

Tapping FP when inactive enters the mode and shows Map through `dock.show('map')` (which does not save the chosen tab); tapping FP again or tapping Map leaves it. Tapping any other tab leaves it through the wrapped `dock.onChange`. While active, our module marks the FP button active and moves `dock.ink` under it, and `<main>` keeps `data-tab="map"` so every upstream phone layout and `mobile.css` rule for the Map needs no new id.

### Single active tab (`markTabs`)

Inside the mode **only the FP tab looks active**: it is the only dock button with the upstream `on` class and `aria-selected="true"`, and it also carries `aria-pressed="true"`; every other dock tab (the Map among them) has `on` removed and `aria-selected="false"` (and their `aria-pressed` set false where present). On leaving, the module marks just the dock's own tab (`dock.tab`) active again and clears FP's classes and ARIA attributes, so exactly one tab is active after every leave route (chip, panel button, FP/Map click, another tab, Stats, layout apply, footprint switched off).

Upstream's `Dock` marks its own tab from `#apply` (on `sync`, `show` and `select`) and moves its ink from its own `ResizeObserver` and `onLayoutMode` listener; the page's layout subscriber calls `dock.sync` on store changes too (that was what re-lit Map and moved the mark back under Map inside the mode). Without editing `dock.ts` or `mobile.css`, our runtime wraps `dock.show`, `dock.select`, `dock.sync` and `dock.onChange` (calling the original first and re-marking FP afterwards when still active on Map), marks the tabs in `updateVisuals`, and registers its own `dock.root` `ResizeObserver` **after** the dock's constructor observer so its ink placement on FP runs after the dock's own placement on a resize or rotation. `onLayoutMode` listeners run in registration order too (the dock's before ours). The ink values are FP's `offsetLeft`/`offsetWidth` upright and `offsetTop`/`offsetHeight` held sideways; desktop layouts still never read dock offsets or write its ink.

When entering from a covering tab (Flow, Tape, upright Liq/Book), the heat pane is `display:none` and its `plotW` is 1. The runtime never frames the mode from a width below `MIN_MODE_PLOT_W = 120` (one readable footprint candle): it switches to Map, leaves the zoom target pending, and applies it on the map's first real width (the heat pane's `ResizeObserver` or the next animation frame). A timeframe change while the width is still pending waits for the same first real width. The runtime still wraps `heat.fit` minimally so a recentre/refit while the mode is active keeps the readable zoom; it refuses to act unless the mode is active and its view was actually applied, so it can never re-apply a mode zoom after leaving or after a boot restore that decided not to apply the stored view.

The chip is shown on desktop layouts only and placed as a small tag at the plot's bottom-left, `left: calc(var(--gutter-left, 0px) + 8px)` and `bottom: calc(var(--draw-foot, 30px) + 38px)` above the time axis and the replay bar; the plot's gutters are respected in its `max-width`. That keeps it clear of the legend and corner tools at the top (read upstream's `.map-said` centring and `.map-tools` corner positions) and off the candle figure line. On a phone layout the chip is hidden by both the runtime (`hidden`) and CSS: the FP tab is the control and shows the state.

#### Dock bar and CSS scope

`footprint-mode.css` no longer carries a global `.dock-tab > span` ellipsis rule: upstream's own dock bar lays its tabs out as equal `flex: 1 1 0` buttons with `min-width: 0`, a font that shrinks to `min(11.5px, 2.55vw)`, and no scrolling or wrapping; a label wider than its box simply overflows its own button. With twelve tabs at 360-430 px each tab is about 30-36 px wide, and our short `FP` label fits inside that same box without changing upstream's labels. The CSS only scopes its mode markers and the `.rtb-fp-*` chip rules (and its own FP tab styles stay none beyond upstream's `.dock-tab`).

### Phone FP tab: Bar stats under the map and the Stats tab

Upstream `mobile.css` hides `.chart-col > .pane:not(.heat)` under the map unless the pane's own tab is open (`main[data-tab="stats"]` for `.pane.bars`). Our runtime writes markers on `<html>` while the mode is active: `data-rtb-fp="on"` whenever the mode is active, and `data-rtb-fp-stats="on"` only while the mode's **Show statistics under the candles** setting is on. `footprint-mode.css` therefore shows `.pane.bars` on the FP tab (`main[data-tab="map"]`) only behind `html[data-rtb-fp-stats]` and only on phone layouts: upright (`data-layout^="phone"`) it takes 30% of the area under the map and held sideways (`data-layout="phone-landscape"`) it takes 38% of the width beside the map, with the map still drawing and resizing in the first grid column. Those are upstream's default Stats-tab shares (portrait 0.3, landscape 0.38), and they stay usable:

| Phone height (portrait, 412 px wide) | Main area (height − 144 px chrome: 92 toolbar + 52 dock) | Bar stats (30%) | Map (70%) | Three-row height ((stats − 42 header − 6 margin) / 3) |
| --- | --- | --- | --- | --- |
| 640 px | 496 px | 149 px | 347 px | 33.6 px |
| 780 px | 636 px | 191 px | 445 px | 47.6 px |
| 915 px | 771 px | 231 px | 540 px | 61.1 px |

At 844 × 390 held sideways the 60 px dock rail leaves 784 px; the map takes 62% (486 px wide) and Bar stats 38% (298 px), leaving the map height the whole area (about 298 px after a 92 px toolbar) and rows about 83 px tall. The map therefore stays at 70% of the area upright (well over 55%) and the three default rows stay over 20 px each from 640 px up, so the 30%/38% share is unchanged. Nothing is shown on a plain Map tab outside the mode, and with the setting off the stats marker is absent so the pane stays hidden.

Tapping the **Stats** tab that appears while the mode has statistics on leaves the mode but keeps `show.stats` on (the snapshot's outside Bar stats rows are restored), so the tab the person tapped stays and opens; our runtime does not mark Map as lit. Any other tab leaves the mode normally and restores the snapshot's switches.

### Leaving: state, ink and routes

`leaveMode` sets the module state inactive **before** applying the store patch, so the store subscriber can never see the old active session and place the dock ink back on FP. On every leave route (chip, panel button, Map/FP, another phone tab, layout apply, footprint switched off), `updateVisuals` removes FP's active mark/ARIA, marks only the dock's own tab active again and hands the dock ink back to that tab (Map when the dock tab is still Map). On a desktop layout the runtime never reads dock offsets or writes the ink at all; on a phone layout ink is placed only on entering, when the active dock tab changes, on layout-mode change, and when the dock root resizes (`ResizeObserver`), never on unrelated store ticks (`mark`, `hover`, levels, etc.). The store subscriber reacts only to `show` (footprint switched off inside the mode leaves it with footprint kept off), `barStats` (remember mode rows), `timeframe` (refit) and ignores a same-coin `marketId` change.

### Layouts inside the mode

Applying a saved layout or a preset inside the mode is detected without an upstream edit by wrapping `LayoutActions.prototype.applyPreset` and `LayoutActions.prototype.applySaved` from our runtime (the same style as the `dock.onChange` and `heat.fit` wrappers). Immediately after the layout call, while the store already holds the applied state, the runtime leaves the mode and drops from the inverse patch every snapshot key the layout set: `show.footprint` and `show.stats` when the layout carried them (a panes-only layout carries `show.stats` because Bar stats is a pane switch), and `barStats` when the layout carried rows. The layout therefore stands as applied. Because the state is already inactive when the store's microtask subscriber runs, the layout's rows are never remembered as the mode's own rows. The layout's view (not a layout key) is restored as usual.

**Documented limit — saving a layout inside the mode**: `LayoutActions.save`/`update` capture `settingsOf(store.state)` synchronously, and the save UI offers no hook our module can subscribe to without an upstream change. A layout saved while the mode is active therefore records the mode's switches (`show.footprint`, `show.stats`) and remembered rows as they are, not the outside values; the panel note and guide say so in one honest sentence. Applying such a layout later leaves the mode (as above) and stands with those saved values. Intercepting save would need an upstream event/callback in `src/app/layouts/actions.ts` (`save`/`update` after `#capture` or a callback on the panel's save button).

### Footprint switched off inside the mode

Switching the footprint off while the mode is active (the panel's switch, a shortcut or anything setting `show.footprint` false) leaves the mode: the person's choice stands (`show.footprint` stays off), and the other snapshot values (`show.stats` and the outside Bar stats rows, plus the view) are restored. The subscriber returns immediately after leaving so no second leave or ink placement runs.

### Boot restore and its timing

`attachFootprintMode` is called in `main.ts` after `await hub.start()`/`loadSeries()` and the first `heat.fit()`, so the runtime's storage read, tab injection and restore only run at that point. Until then the page is live with the mode's saved switches/rows and the FP tab appears late; an earlier hook would need an upstream line calling `attachFootprintMode` (or a boot hook that reads our stored settings before the awaits, near the `store` creation in `main.ts`).

Within that late attach, the restore is guarded against clobbering a change made since boot: for each key (`show.footprint`, `show.stats`, `barStats`) it restores the snapshot value only when the current value still equals what the mode applied (footprint `true`; stats `true` when the mode shows statistics, else the snapshot value; rows the mode rows when it shows statistics, else the snapshot rows). A key the person changed while the page was loading is kept. The restore runs before the store subscription is registered, so restored outside rows are never remembered as mode rows, and it always ends outside the mode.

### Price held while following: documented limit

`HeatPane` keeps the held-price flag in a private field (`#priceHeld`) with no public getter, and its marked `setModeView` clears it. The mode snapshot can record the view's `p0`/`p1` but cannot read or restore whether the price was deliberately held off-centre while following live; entering clears that hold and leaving cannot bring it back (the follow price rule then centres price again if the map is following). This limit is documented here and the guide's wording says the off-centre price hold is not restored instead of claiming everything is restored exactly. `src/app/help.ts`'s marked help sentence says "Leaving restores the zoom, heatmap, Footprint switch and Bar stats rows you had" without mentioning the held-price limit; it does not use "exactly", but if a fuller sentence is wanted it would need an edit to `help.ts` (outside this task's surfaces).

### Price axis fit

Entering and a timeframe refit (also a recentre through the wrapped `heat.fit`) frame the **price axis** as well as the time axis, in the pure `fitPriceRange` (`src/rtb/mode/footprint-mode.ts`), applied by the runtime when it builds the mode view before calling `heat.setModeView`:

- **Only the chart market's own candles** (`state.seriesInstrument === state.marketId`) for the current timeframe (empty `candlesTimeframe` or the current one): a borrowed reference series gets the time zoom alone and never a price fit.
- **Which candles**: those overlapping the new time window (`start + tfMs > t0 && start < t1`) with finite positive lows/highs. At least one must fall in the window; otherwise the price stays as it was (time only).
- **Range and margin**: `p0`/`p1` are the lowest low and highest high of those candles, centred on their midpoint, padded by **15 % of the range on each side** (`PRICE_FIT_PAD = 0.15`, so a normal span is 1.3× the candle range).
- **Minimum span**: at least 4 grid steps (`PRICE_FIT_MIN_GRID_STEPS = 4`) (`gridStepFor(mid)`, the same helper the recorder and the footprint's fine step use: `fine = gridStepFor(mid) / 40 = footprintFineAt(mid)`), so a flat candle still gets a sensible band. That minimum is capped at `plotH × rowStep / PRICE_FIT_MIN_ROW_PX` (12 px, the LOD's stay-for-numbers height; 0 plot height skips the cap): `rowStep` is the fixed grouping's `fine × multiple` when the person chose one, else `fine` under Auto, where the footprint's own LOD regroups rows to 12–16 px. At BTC ≈ $46,950 (grid step $10, fine $0.25, plot height 540 px): Auto's cap is 540 × 0.25 / 12 = $11.25 (45 fine rows at 12 px), while a fixed 8× grouping ($2 rows) takes min($40, $90) = $40 (20 rows at 27 px); a 1× fixed grouping uses the $11.25 cap. Existing candle ranges wider than the minimum can be larger (e.g. the live page's $46,870–$46,990 range with 15 % each side gives ≈$156, which the LOD regroups to ≈13.8 px rows).
- **Follow live**: the fitted `p0/p1` are written with the time view into `heat.setModeView`; the map's own `followPrice` later keeps the mark clear of the 10 % top/bottom band by shifting the window while keeping **our** span (`p1 - p0`), so following live never reverts to the old wide price range.
- **One-shot late fit**: if own candles (or the new timeframe's candles) are not ready at entering or refitting, the runtime applies the time zoom with the previous price window and sets `priceFitPending`. The first store change that brings own candles of the right timeframe applies the price fit once to the current view and clears the flag; later live candle ticks, mark/hover ticks and a same-coin market switch never refit it. Free zoom afterwards is therefore untouched.
- **Leaving** restores the snapshot's `p0`/`p1` exactly (with the time window as before: shifted to the live edge when it followed), and clears any pending late fit.

## Tests

- `tests/rtb-footprint-mode.test.mts` — pure state machine (random enter/leave inverses, snapshot restore on boot, snapshot coin/market place, rows inside/outside, zoom targets over every integer width 232..2000 and DPRs, tab/change rules, no saved keys or layout keys), pack coverage.
- `tests/rtb-footprint-mode-ui.test.mts` — guide section and overlay coverage, page overlay packs, help sentence, upstream seam source assertions, docs.
- `tests/rtb-footprint-mode-runtime.test.mts` — the real runtime controller against fake store/dock/heat: phone entry/exit markers, deferred first fit from a covering tab, ink hand-back on every leave route including Stats, two pages over one storage with ownership/heartbeat and shared settings, layout apply leaving without restoring layout keys, same-coin market change, the minimal `fit` wrapper, selective boot restore, footprint-off leave, no dock work per store tick or on desktop, chip hidden on phones, and boot restore coin/market matching.
- `tests/rtb-guide-overlay.test.mts`, `tests/rtb-guide-labels.test.mts` — the fourth RTB section (`RTB_MODE_SECTION` / `RTB_ALL_SECTIONS`), first block labels and all eleven guide packs.

Known limits and what to look at in a live check: the FP tab shares the bar at 360-430 px with all tabs enabled (upstream's equal flex tabs; our short FP label fits and does not restyle theirs); inside the mode only FP is active and the ink stays under FP after `dock.sync`, a resize and rotation; the price axis fits the candles in the new time window on entering and timeframe change (and once when the first own candles arrive) rather than keeping the old wide axis; the desktop chip sits as a small tag at the plot's bottom-left above the time axis and replay bar (check it clears the legend/tools and replay controls across themes/widths); entering/leaving uses the map's own painters, so a visible footprint load may trail the zoom by its normal load time; no new data is requested; entering from a covering phone tab should frame the mode only after Map has its real width.

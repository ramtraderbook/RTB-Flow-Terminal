# RTB Flow Terminal

RTB Flow Terminal is a free, open-source live liquidity heatmap, order book, and order-flow workbench for crypto — combining spot and perpetual markets across major exchanges into a single GPU-accelerated chart for 147 coins, Bitcoin first. Built to run directly in your browser with no account, no sign-up, and no exchange API keys, while keeping its core data plane, compute kernels, renderer, and indicator VM clean and reusable under the MIT licence.

RTB Flow Terminal by ramtraderbook (https://github.com/ramtraderbook/RTB-Flow-Terminal), based on LiquidityMapperFast by Karl (https://github.com/Karlheinzniebuhr/LiquidityMapperFast), MIT license

**[Open liquiditymapper.com](https://liquiditymapper.com/)** · [Architecture & Base Layer](docs/architecture.md) · [Run Locally](docs/run-locally.md) · [Full Reference](docs/reference.md)

![BTC on RTB Flow Terminal: the order books as a heatmap behind the candles, Hyperliquid's liquidation levels and the book's profile on the right](docs/images/hero.jpg)

<sub>A day of BTC recorded by the optional local server across 25 markets: aggregated resting order books as a heatmap behind the candles, Hyperliquid's liquidation levels, and the book's profile on the right.</sub>

---

## Contents

- [Design Philosophy](#design-philosophy)
- [Features](#features)
- [How It Works](#how-it-works)
- [Supported Markets & Coins](#supported-markets--coins)
- [Quick Start](#quick-start)
- [Controls & URL Parameters](#controls--url-parameters)
- [Building on the Base Layer](#building-on-the-base-layer)
- [Self-Hosting & Configuration](#self-hosting--configuration)
- [Hosted Services & Plus](#hosted-services--plus)
- [Known Limits](#known-limits)
- [Project Layout & Verification](#project-layout--verification)
- [Documentation](#documentation)
- [Feedback & Licence](#feedback--licence)

---

## Design Philosophy

Most crypto order-flow tools ask you to trade off **speed**, **analytical depth**, or **openness**: hosted terminals keep their engines and data models closed behind subscriptions, while quick browser demos drop multi-venue accuracy or stall under full order books. LiquidityMapperFast refuses that compromise:

- **Zero-config start, zero browser runtime dependencies.** Open the page and it connects directly to public exchange feeds from a Web Worker. There is no UI framework, no login wall, and no required backend.
- **Fast on real books.** Hot inner loops (heatmap rasterisation, level spreading, distance merging) run in pure Rust/WebAssembly (`crates/hlm-kernels/`) behind a WebGL2 shader renderer with an automatic 2D-canvas fallback and frame-paced multi-pane drawing.
- **Honest recording — never fabricated history.** Stale or disconnected feeds leave explicit gaps instead of being carried forward. Every pane tracks exact recording coverage, marks partial candles hollow, draws a dashed line where recording began, and warns when a view extends beyond recorded data.
- **App first, reusable base layer underneath.** Rather than building one monolithic app or premature abstract packages, the data engine, Rust/WASM kernels, heatmap renderer, and sandboxed script VM live behind strict import boundaries enforced on every test run so other tools can build on top.
- **Local-first and read-only.** Settings, layouts, drawings, scripts, and browser recordings stay on your device. Nothing places orders or accepts exchange credentials.

---

## Features

### Heatmap, Order Book & Depth

- **Aggregated or single-venue heatmap**: resting order books across every enabled spot and perpetual market converted to USD (with coin-unit scaling toggle) on a shared 1-2-5 price grid (~0.02% of price), sampled every 5 seconds and averaged into sparse minute columns.
- **Size & Sides rendering**: sequential log-scale **Size** colour ramp (default) or two-hue linear **Sides** ramp, controlled by a single **Contrast** slider (`-100` to `100`, baseline `50`) plus a live LED **frame-rate meter** in the status bar.
- **Liquidity Tracker (`LT`)**: distance-weighted bid and ask USD size, `2^(-d / half-life)` where `d` is distance in basis points from the touch (so venues with different tick sizes agree), with configurable half-life, min/max bin size, per-level average, and line or imbalance modes recomputed live from the minute columns.
- **Order book ladder & profile**: live bids/asks beside the chart with smooth scroll/drag price regrouping, compact/aggregated/single-venue views, per-venue share/rank hover readouts, **Venue lines** across the map, and **Pull/Stack** resting delta cues.
- **Mirror hover comparison**: hovering the profile column or order book frames symmetric bid/ask bands at equal distance from the mark price, labels cumulative USD size on each side, dims the rest, and shows which side dominates.
- **Depth pane (`Order book` or `Levels`)**: tracks aggregated resting liquidity or Hyperliquid BTC liquidation levels over time by distance band; hovering or clicking a row in the Depth table lights its matching band across both the chart and the map. Multiple Depth panes can be added side by side to compare cohorts or kinds.

### Order Flow & Execution

- **Flow column (`By venue`, `By size`, `Tape`)**:
  - **By venue**: per-exchange cumulative volume delta (spot and perpetuals in distinct colours) with window ranking and a synced hover cursor showing net flow, buy/sell breakdown, and volume share.
  - **By size**: six order-size bands showing separate spot and perpetual running delta.
  - **Tape**: real-time market orders rendered as clock-aligned multi-second blocks (default 1 s) or as an **Each order** stream (continuing backward through recorded orders from $25K with explicit gap markers), paired with an inspector pane.
- **Footprint & rejected aggression**: per-candle volume/delta clusters on the chart with optional cues highlighting rejected aggressive buying and selling.
- **Bar stats, Delta & CVD candles**: tabular per-candle statistics beneath the chart alongside candle delta and cumulative volume delta series.
- **Flow history**: multi-row anomaly-scored strip tracking liquidations split by side, open-interest change, and six order-size bands on a square-root scale.
- **Trade bubbles & Absorption**: scaled market-order bubbles and absorption marks drawn directly on the map, keyed to immutable versioned snapshots for smooth panning.

### Derivatives & Liquidation Levels

- **Cross-exchange derivatives panes**: open interest (exchange public history plus live 1-minute samples and Binance daily archives), funding (completed settlements, accruing rate, premium, and who opened), long/short ratios, and exchange liquidations.
- **Hyperliquid BTC levels**: live and historical **Liquidation levels**, **Stop loss**, and **Take profit** levels (shown with dashed strokes on their own side-swapped lane so they never distort the liquidation curve), plus trader cohort splits (**Everyone**, **+PnL**, **−PnL**, 2- and 3-column layouts) and Hyperliquid long/short wallet/dollar ratios.

### Chart Analysis, Replay & Scripting

- **VWAP & anchored profiles**: session, rolling, and fixed/calendar-anchored VWAP lines with deviation bands.
- **TPO (Market Profile) & Volume profile**: period profiles with point of control (POC), value area, initial balance, hollow rows for secondary venues, and instant fold/unfold (`U`); shared anchor rules for Volume profile.
- **Key levels**: automatic hourly/daily/session reference levels with non-overlapping price-axis tags.
- **Drawing tools (`D`)**: eight tools on the left rail — **level / ray**, **zone**, **trend line**, **vertical line**, **note** (with leader line), **Fib retracement** (`0.236`–`0.786`), **parallel channel**, and **long / short position** (entry, stop, target) — with undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`).
- **Range tool (`X`)**: drag any time span to inspect a synchronous, coverage-aware summary from every visible pane (map, OI, Delta, Bar stats, Long/Short, Funding, Depth, Liquidity Tracker, and Scripts).
- **Go to (`G`) & Replay**: jump to any recorded timestamp and replay history as if it were live at `1×`, `10×`, `60×`, or `300×` speed with live candle reconstruction.
- **Sandboxed Scripts VM**: write, preview on hover, import, and export custom indicators in a clean-room zero-`eval` interpreter running in a Web Worker. Features prototype-less objects, per-step and allocation budgets, wall-clock deadlines, incremental live-bar execution, and constant-time rolling windows over up to **100,000 candles** (10,000 default on desktop, 2,000 on phones). Includes **Copy for AI** plus published [script reference](src/app/public/script-reference.md) and optional read-mostly browser agent tools (`document.modelContext`).

### Alerts, Personalization & Mobile

- **Highlights (`H`)**: one consistent anomaly rule across every pane that lifts unusual bars above quiet baseline activity.
- **Sounds & Glass Waves**: configurable audio cues on large market-order sweeps and rare panel events, plus optional **Waves** WebGL glass panels that illuminate on large orders.
- **Notify (desktop & phone alerts)**: browser notification pop-ups and messages to your own **Telegram** bot, **ntfy** topic, or **Discord** webhook, sent directly by a Web Worker in your open tab (no server holds your tokens or watches your alerts; tokens are excluded from layout backups).
- **Screenshot annotator (`S`)**: capture and annotate the current chart straight from the browser.
- **Layouts & backups**: six ready-made layouts (**Default**, **Map only**, **Order book**, **Order flow**, **Positioning**, **Everything**) plus custom saved layout cards, draggable splitters, and JSON backup/restore.
- **23 themes in 4 frames**: Text mode (**Terminal**, **Amber**, **Blue Mode**), Bevel (**Classic 95**), Paper (**Latte**, **Parchment**, **Newsprint**, **Blush**), and crisp light/dark palettes including **Colour-blind safe, light** (default) and **High contrast, light** — plus a built-in theme editor.
- **12 languages**: English, Spanish, German, French, Portuguese, Italian, Russian, Ukrainian, Turkish, Chinese, Japanese, and Korean — auto-detected from browser preferences and applied to every canvas label, popup, tooltip, and the built-in **Guide**.
- **Phones & tablets**: dedicated responsive layouts with portrait bottom tab bar (**Liq**, **Tape**, **Flow**, **Map**, **Book**), landscape side rail, and memory-bounded history import so mobile browsers stay stable. First-time visitors also get a one-minute **Tour**.

---

## How It Works

The app runs in **two modes** behind the same `DataSource` interface:

```text
Browser-only (default on static hosts)
  exchange WebSockets / REST ─▶ feeds.worker.ts (src/shared/Engine) ─▶ IndexedDB (24 h)
                                        │
                                        ▼
                       raster worker + Rust/WASM ─▶ WebGL2 / 2D canvas

Optional local server (BTC recording)
  exchange feeds ─▶ LiveFeedManager ─▶ v2 recorders (src/server/v2, SQLite 7 d)
                                        │
                 /api/v2/columns + /api/v2/ws (binary, ~4 Hz)
                                        │
                                        ▼
                       raster worker + Rust/WASM ─▶ WebGL2 / 2D canvas
```

| Aspect | Browser-only (`liquiditymapper.com` / `dev:client`) | Local server (`npm run dev` / `npm run live`) |
| --- | --- | --- |
| **Where feeds connect** | Directly from your browser in a Web Worker | Single Node.js process bound to `127.0.0.1:8787` |
| **Coins** | 147 coins (BTC + alts listed on ≥ 9 default markets) | Records **BTC**; other coins automatically use browser mode |
| **Venues** | Up to **12** markets (11 recommended defaults + MEXC) | Up to **29** markets across **20** exchanges |
| **Local retention** | **24 hours** per coin in IndexedDB (single-tab Web Lock) | **7 rolling days** in SQLite (`data/runtime/`, ~2 GB disk) |
| **Records while tab closed** | No (tab must stay open) | Yes (while the server process runs) |
| **Hosting needed** | Any HTTPS static host (Cloudflare Pages, etc.) | Local machine (or a dedicated small VPS) |

On startup, the local server streams stored history in short non-blocking turns (`StartGate` holds `/api/v2/*` queries while `/api/v2/ready` responds immediately) so a page never falls back to browser mode mid-boot.

The [RTB heatmap archive](docs/rtb/depth-archive.md) extends local BTC depth from verified nightly backups and optional RTB Flow Data. The [order-flow archive](docs/rtb/orderflow-archive.md) serves the Terminal’s own recorded footprint, flow, prints and liquidations over the same origin.

[Export local recordings to CSV](docs/rtb/csv-exports.md) with `rtb export` or the loopback MCP tool, including published archive history.

---

## Supported Markets & Coins

### Browser Markets (12 markets, 7+1 exchanges)

The default set enables **11 spot and perpetual markets** chosen for 24 h volume, open interest, and deep, fresh public books:

| Exchange | Perpetual | Spot | Enabled by default |
| --- | :---: | :---: | :---: |
| **Binance** | ✓ | ✓ | Yes |
| **Bybit** | ✓ (full-depth book) | ✓ (full-depth book) | Yes |
| **OKX** | ✓ | ✓ | Yes |
| **Bitget** | ✓ | ✓ | Yes |
| **Hyperliquid** | ✓ | — | Yes |
| **Deribit** | ✓ (full ungrouped book) | — | Yes |
| **Coinbase** | — | ✓ | Yes |
| **MEXC** | ✓ (20 levels) | — | Optional (off by default) |

- **Why Gate.io and MEXC are not in the default set**: both carry significant volume but expose only shallow public book snapshots.
- **Geo-restriction handling**: Binance spot automatically falls back to `data-api.binance.vision` / `data-stream.binance.vision` (port 443) when primary endpoints refuse; if a venue remains unreachable from your region, the page flags it and suggests a VPN while keeping other venues running.
- **Local server additions (up to 29 markets across 20 exchanges)**: adds Gate.io, Kraken, KuCoin, HTX, Bitfinex, BitMEX, Crypto.com, Bitstamp, WhiteBIT, Phemex, dYdX, and Aster on BTC.

### Coins (147 listed)

Any coin listed on at least **9 of the 11** default markets (with price agreement within 2% after unit normalisation such as `1000PEPE` / `kPEPE` and OKX contract sizes) enters `src/app/public/coins.json` (rebuilt daily in CI at 03:17 UTC). All trade, bubble, absorption, footprint, sound, and tracker size thresholds scale automatically with the square root of the coin's 24 h volume ratio against BTC (`×1`, `×0.4`, `×0.1`, `×0.04`, `×0.01`) so settings carry cleanly across coins. See [docs/coins.md](docs/coins.md).

---

## Quick Start

Requires **Node.js 22.13+** (on the 22 line) or **23.4+** — current LTS recommended (`node:sqlite` is built in).

```bash
git clone https://github.com/Karlheinzniebuhr/LiquidityMapperFast.git
cd LiquidityMapperFast
npm ci --include=dev
```

Run in the mode you want:

```bash
npm run dev:client    # browser-only dev server (no SQLite recorder): http://localhost:5173
npm run dev           # build + local BTC server (7-day SQLite history): http://127.0.0.1:8787
npm run live          # restart the already-built local server without rebuilding
npm run dev:fixture   # build + local server with offline synthetic feeds
npm run build:site    # typecheck + static production bundles into dist/
npm run preview:site  # preview the built static site locally
```

> **Non-technical setup:** On [liquiditymapper.com](https://liquiditymapper.com/), click **Run locally** in the bottom status bar and then **Copy for AI** to get a guided setup prompt for your AI assistant, or follow [docs/run-locally.md](docs/run-locally.md) step by step. Put the clone outside cloud-synced folders (OneDrive, iCloud, Dropbox) so the SQLite database is never synced mid-write.

---

## Controls & URL Parameters

Press **`?`** (or click **Keys** in the status bar) inside the app at any time for the full shortcut sheet, and to change a key: click it, then press another.

| Key | Action |
| --- | --- |
| `1`–`7` | Switch timeframe (`1m` to `1d`) |
| `R` / `Home` | Recenter on the live edge |
| `+` / `−` | Zoom time axis |
| `F` `T` `L` `A` `P` `O` `K` `V` `H` | Toggle **F**ootprint, **T**rades, **L**iquidations, **A**bsorption, Volume **p**rofile, TP**O**, **K**ey levels, **V**WAP, **H**ighlights |
| `U` | Fold/unfold TPO profiles |
| `G` | Open **Go to** timestamp (and **Replay from here**) |
| `X` | Arm **Range** summary drag (`Esc` cancels) |
| `D` | Open **Draw** rail (`Delete` removes selection; `Ctrl+Z` / `⌘Z` undo; `Ctrl+Shift+Z` / `Ctrl+Y` redo) |
| `S` | Open **Screenshot** annotator |
| `[` / `]` | Show/hide left (Flow) and right (Book) columns |

<details>
<summary>Mouse &amp; chart gestures</summary>

| Gesture | Effect |
| --- | --- |
| **Wheel on chart** | Zoom time and price proportionally together |
| **Shift + wheel on chart** | Zoom time axis only |
| **Wheel or drag on price scale** | Zoom price axis around current price (`Alt + wheel` around pointer) |
| **Drag / Shift + drag** | Pan both axes / time axis only |
| **Right-drag** | Right/up zooms time/price in; left/down zooms out |
| **Double-click chart** | Return to the live edge |
| **Wheel / drag on order book** | Smoothly scale row height and regroup price ticks automatically |
| **Hover profile or order book** | Symmetric **Mirror** liquidity balance and horizontal price line across map |
| **Hover / click Depth table row** | Highlight that distance band on both the chart and the map |
| **Drag splitters / pane grips** | Resize or reorder columns and panes (`←`/`→` moves a focused splitter by 16 px, `Shift` 64 px) |

</details>

**Useful URL query parameters:**

- `?coin=ETH` — open directly on another supported coin (`lmf.coin` remembers your last choice).
- `?lang=de` — override automatic language detection (`en`, `es`, `de`, `fr`, `pt`, `it`, `ru`, `uk`, `tr`, `zh`, `ja`, `ko`).
- `?source=browser` or `?source=server` — force the data source when served by the local server.
- `?persist=0` — disable IndexedDB recording for that browser session.
- `?tour=0` — skip the first-visit tour.

---

## Building on the Base Layer

LiquidityMapperFast is factored into **four standalone MIT-licensed modules** so you can embed its exchange connectors, recorders, compute kernels, heatmap renderer, or indicator interpreter without taking the full workbench. All three TypeScript modules have **zero npm or Node runtime dependencies** and are fenced by `tests/layer-boundaries.test.mts` (using the TypeScript compiler API and TypeChecker to prevent DOM or app-state leaks).

| Module | Entry point | Runtime | Purpose |
| --- | --- | --- | --- |
| **Data plane** | `src/shared/index.ts` | Browser, Web Worker, Node `>=22.13` | `BookConnector`, deterministic `Engine` (`step(now)`), exchange connectors, `ValuedBook`, distance merge, depth/footprint/flow/absorption recorders with pluggable `*Store` interfaces, fill-to-order `OrderBuilder`, coverage tracking, and internal v2 binary wire (`wire.ts`). |
| **Compute kernels** | `crates/hlm-kernels/` (`src/app/wasm/`) | Rust (`rlib`) + WASM (`cdylib`) | Stateless pure functions over flat typed arrays (`spread_levels`, `raster_columns`, `blur_rows`, `merge_by_distance`). Prebuilt `.wasm` and glue are committed so Node/web builds need no Rust toolchain; `src/shared/merge.ts` mirrors the merge in JS. |
| **Heatmap renderer** | `src/app/heatmap/index.ts` | Browser canvas | `heatRenderer(canvas)` draws an interleaved `[bid, ask]` `Float32Array` grid over `Bounds` via WebGL2 (`HeatGL`) or a matching 2D-canvas fallback (`HeatCanvas`), plus pure colour ramps (`ramp.ts`) and contrast windows (`window.ts`). Free of app state and i18n. |
| **Script interpreter** | `src/app/script/lang/index.ts` | Browser, Web Worker, Node | Clean-room, zero-`eval` indicator VM: prototype-less objects, step/allocation budgets, constant-time windows up to 100,000 bars, and incremental live-bar evaluation (`createRunner`). |

### Library declarations & runnable examples

Emit standalone JS + `.d.ts` declarations for the three TypeScript entry points into `build/lib/` (the root package intentionally remains `"private": true`):

```bash
npm run build:lib
```

Compile and run the included examples:

```bash
npm run build:tools
node build/tools/examples/headless-engine.mjs           # offline custom BookConnector + Engine
node build/tools/examples/headless-engine.mjs --live 8  # live BTC feeds straight in Node (no browser)
node build/tools/examples/wire-roundtrip.mjs            # encode/decode internal v2 binary frames
node build/tools/examples/wire-roundtrip.mjs --live     # attach to ws://127.0.0.1:8787/api/v2/ws
node build/tools/examples/script-eval.mjs               # run a sandboxed indicator script
```

### Stability boundaries

- **Reusable core (`src/shared/index.ts`, `src/app/heatmap/index.ts`, `src/app/script/lang/index.ts`, `crates/hlm-kernels/`)**: minimal surfaces checked by `tsconfig.lib.json` (`"types": []`) and `tests/layer-boundaries.test.mts`. Exported directly from the repo rather than published to npm; pin a commit when consuming downstream.
- **Internal v2 binary wire (`src/shared/wire.ts`)**: `u32`-length-prefixed JSON header + 8-byte-aligned typed-array payload co-shipped by the server and page. It is an **internal, unversioned** format — decoders strictly validate structure, alignment, bounds, disjoint slices, and monotonic timestamps (and reject `SharedArrayBuffer`), while zero-copy views expect immutable input buffers.
- **Local programmatic access**: while `npm run live` is running, non-browser local clients (`curl`, scripts, bots) omit `Origin` and can read `/api/v2/*` and `/api/v2/ws` directly.

See [docs/architecture.md](docs/architecture.md) for the full embedding guide and standalone renderer contract.

---

## Self-Hosting & Configuration

Forks and static builds can override or disable the optional hosted services at **build time** (via environment variables or a root `.env` file) without modifying source code:

| Variable | Effect |
| --- | --- |
| `VITE_HISTORY_BASE` | `https://` base URL of a compatible history service (e.g. `https://history.example/v1`), or `off` / empty string to run strictly from live exchange feeds. |
| `VITE_LIQ_LEVELS_URL` | `https://` URL of a compatible liquidation-levels JSON endpoint, or `off` / empty string to hide the layer and the Depth pane's `Levels` source. |
| `HLM_SOURCEMAP=off` | Omit `.js.map` source maps from Vite production bundles (`dist/assets/`). |

- Malformed, non-HTTPS (outside `localhost`, `127.0.0.1`, `[::1]`), query/fragment-bearing, or credential-bearing `VITE_*` values safely resolve to empty (`''`) instead of falling back to `liquiditymapper.com`.
- Custom non-default origins are always fetched unauthenticated so a first-party Plus pass is never sent elsewhere.
- Runtime overrides (`?history=`, `?levels=`, `?plus=`) are strictly **loopback-only** on every build to prevent spoofed chart links.

### Local server environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Listen port on `127.0.0.1`. (Browser storage is per-origin, so keep the same host and port.) |
| `HISTORY_DB` | `data/runtime/history.sqlite` | Path to the SQLite database. |
| `HLM_DEFAULT_VENUES` | recommended set | Set `all` to select every supported venue on first run, or `configured` to keep flag-configured feeds. |
| `HLM_ALLOWED_HOSTS` | localhost / IPs only | Comma-separated extra hostnames accepted by `src/server/request-guard.mts` for deliberate remote hosting. |
| `SLOW_LOG` | *(off)* | File path for JSON-line server stall traces (slices ≥ 40 ms, GC ≥ 20 ms, loop lag every 10 s; capped at 64 MiB). |

**Localhost request guard:** the local server rejects cross-origin browser requests and unexpected `Host` headers so arbitrary websites cannot talk to your `127.0.0.1` instance. See [docs/deployment.md](docs/deployment.md) before exposing a server on the public internet (and never host it on a machine holding exchange API keys).

### RTB Flow Terminal on a Windows server

This RTB addition provides `rtb.cmd` for running the local server permanently on Windows with Task Scheduler: in PowerShell, use `.\rtb start` (hidden or `-Visible`), `.\rtb stop`, `.\rtb restart`, `.\rtb status`, `.\rtb logs`, and `.\rtb install` / `.\rtb uninstall` for the boot task. Configuration lives in an optional git-ignored `rtb.env` (see `rtb.env.example`), and logs go to `data/logs/` (last 14 days kept). Stop gracefully before updating or rebooting; never close the visible window with X. The original `npm run live` command still works unchanged. See [docs/rtb/operations-windows.md](docs/rtb/operations-windows.md) for the full guide, update steps and rollback.

See [Daily backup](docs/rtb/operations-windows.md#daily-backup) for verified SQLite snapshots and restore, and [Weekly upstream review](docs/rtb/operations-windows.md#weekly-upstream-review) for report-only checks and owner-approved updates.

---

## Hosted Services & Plus

Two optional hosted services supply what an unassisted browser tab cannot fetch on its own:

1. **History service**: records BTC order books (so the heatmap opens with hours already filled before you arrive) plus flow, liquidations, and open interest for BTC and 20 additional high-volume coins.
2. **Levels service**: serves Hyperliquid BTC liquidation levels, stop-loss and take-profit clusters, and trader cohort snapshots.

**Plus**, an optional paid part ($10 a month through Patreon), pays for them. It opens the BTC liquidation-level history from before today and the previous seven UTC days, trader groups side by side, and the +PnL positions on the chart. **Every feature computed in your browser from public exchange feeds stays permanently free and open source.** See [docs/plus.md](docs/plus.md).

---

## Known Limits

- **Not trading advice, not an execution terminal.** Nothing places orders, and no metric or cue is presented as a predictive signal.
- **Visible venues only.** The map shows only the exchanges you enable; hidden, iceberg, and off-exchange orders are invisible.
- **12 browser markets vs 29 local-server markets.** Additional exchange adapters stay on the local Node.js server (BTC only).
- **Shallow fresh snapshots far from price.** Binance USD-M snapshots begin at 1,000 levels (~0.16% from the touch on BTC); deeper prices populate as levels update.
- **No back-filled depth or footprint.** Recording begins when the browser tab or local server starts; sleeping mobile screens leave gaps (`Keep screen on` helps; 11 live markets consume roughly 200–300 MB/h on mobile data).
- **No per-order IDs in Liquidity Tracker.** Its size filter applies to each venue's aggregated size per price bin.
- **Single-threaded local server & storage caps.** The legacy history store enforces a hard 224 MiB file budget and refuses writes above it until pruned; heavy local host saturation can drop executions (shown as explicit gaps).
- **Browser-sent Notify alerts.** Telegram, ntfy, and Discord alerts only run while a browser tab for that coin stays open.

---

## Project Layout & Verification

| Path | Role |
| --- | --- |
| `src/shared/` | Zero-dependency data plane shared by browser and server (`index.ts` barrel, engine, connectors, recorders, `wire.ts`). |
| `src/app/` | Browser single-page workbench (no framework): `heatmap/`, `script/lang/`, `panes/`, `cvd/`, `trades/`, `tpo/`, `vwap/`, `keylevels/`, `range/`, `notify/`, `sound/`, `agent/`, `guide/`, `i18n/`, `plus/`. |
| `src/server/v2/` | Data plane used by the UI: SQLite stores, `/api/v2/*` HTTP routes, `/api/v2/ws` binary stream, non-blocking startup (`StartGate`), `WorkLane`, `slow-log.mts`. |
| `src/adapters/`, `src/core/`, `src/domain/`, `src/server/` | Legacy v1 server venue adapters, valuation helpers, HTTP shell, and `request-guard.mts`. |
| `crates/hlm-kernels/` | Rust/WASM compute kernels (compiled output committed under `src/app/wasm/`). |
| `examples/` | Runnable standalone examples for the engine, binary wire, and script interpreter. |
| `tests/`, `scripts/` | Strict TypeScript Node test suite (`node --test`) and maintenance tooling. |

### Common verification & maintenance commands

```bash
npm test                                    # build node + tools and run full Node test suite
npm run typecheck                           # check all four strict TypeScript projects
npm run build                               # typecheck + server + tools + main & Plus Vite bundles
npm run build:lib                           # emit standalone library JS + .d.ts into build/lib/
npm run test:wasm                           # run native Rust unit tests for crates/hlm-kernels
npm run build:wasm                          # rebuild src/app/wasm/ (requires wasm32 target & wasm-bindgen-cli 0.2.129)
npm run parity -- [seconds] [port]          # compare browser connectors against a running local server
npm run reference                           # regenerate script-reference.md, scripts.json, and llms.txt
npm run coins -- --out src/app/public/coins.json  # refresh the shipped coin list
npm run i18n:template -- <code>             # generate a translation template for a new UI language
npm run i18n:guide -- <code>                # generate a translation template for the built-in Guide
```

---

## Documentation

| Document | Audience & contents |
| --- | --- |
| **In-app Guide & Tour** | End users — interactive one-minute tour and control-by-control guide (translated into all 12 languages). |
| [docs/architecture.md](docs/architecture.md) | Developers building on top — the four standalone modules, library build, examples, internal wire contract, and `VITE_*` self-hosting rules. |
| [docs/reference.md](docs/reference.md) | Contributors — exhaustive feature-by-feature technical reference (preserves the full original README). |
| [docs/run-locally.md](docs/run-locally.md) | Traders running a local BTC recorder — step-by-step setup, updates, ports, layout backup transfer, and troubleshooting. |
| [docs/deployment.md](docs/deployment.md) | Self-hosters — Cloudflare Pages deployment, browser-only CORS notes, bandwidth, request guard, and source-map controls. |
| [docs/coins.md](docs/coins.md) | Coin listing rules, 1000x/contract unit conversions, and volume-scaled threshold math. |
| [docs/languages.md](docs/languages.md) | Translation architecture and steps to add or refine a language pack. |
| [docs/plus.md](docs/plus.md) | Liquidation, stop, take-profit, and trader-cohort data contract and Plus boundaries. |
| [docs/guides/your-setup.md](docs/guides/your-setup.md) | Illustrated guide to layouts, custom themes, and backups. |
| [docs/apparent-framerate.md](docs/apparent-framerate.md) | Frame pacing, rendering pipeline, and apparent frame-rate notes. |
| [AGENTS.md](AGENTS.md) | Coding conventions, performance invariants, and test rules for contributors and AI agents. |

---

## Feedback & Licence

Found a bug, have an idea, or want to improve a translation? [Open an issue](https://github.com/Karlheinzniebuhr/LiquidityMapperFast/issues) or reach out to [@karlbooklover](https://x.com/karlbooklover) on X. If you submit a pull request, please keep all four TypeScript projects strict, preserve the layer boundaries enforced by `tests/layer-boundaries.test.mts`, and note how you verified your change. If LiquidityMapperFast is useful to you, a star on GitHub helps other traders find it.

**Code:** MIT — see [LICENSE](LICENSE).

**Hosted data:** The data recorded and served by `liquiditymapper.com`'s own servers (recorded history, liquidation levels, and stop / take-profit levels) is **not** covered by the MIT licence. Any site, app, or fork that displays data fetched from those services must show a visible attribution reading **Data: liquiditymapper.com**, linked to `https://liquiditymapper.com/`, wherever the data appears. See the [data credit terms](https://liquiditymapper.com/terms/#data-credit).

# RTB Flow Terminal

RTB Flow Terminal is a free, open-source live liquidity heatmap, order book, and order-flow workbench for crypto — combining spot and perpetual markets across major exchanges into a single GPU-accelerated chart for 147 coins, Bitcoin first. Built to run directly in your browser with no account, no sign-up, and no exchange API keys, while keeping its core data plane, compute kernels, renderer, and indicator VM clean and reusable under the MIT licence.

RTB Flow Terminal by ramtraderbook (https://github.com/ramtraderbook/RTB-Flow-Terminal), based on LiquidityMapperFast by Karl (https://github.com/Karlheinzniebuhr/LiquidityMapperFast), MIT license

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-1479b8?style=flat-square&labelColor=0b1018" alt="MIT License" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Node.js-22.13%2B_%7C_23.4%2B-ff8a00?style=flat-square&labelColor=0b1018" alt="Node.js 22.13+ or 23.4+" /></a>
  <a href="docs/coins.md"><img src="https://img.shields.io/badge/Coins-147_(BTC_First)-ffe14a?style=flat-square&labelColor=0b1018" alt="147 Coins, Bitcoin First" /></a>
  <a href="docs/languages.md"><img src="https://img.shields.io/badge/Languages-12_Built--In-c4a7ff?style=flat-square&labelColor=0b1018" alt="12 Built-In Languages" /></a>
</p>

<p align="center">
  <strong>A free, open-source live liquidity heatmap, order book, and order-flow workbench for crypto</strong> — combining spot and perpetual markets across major exchanges into a single GPU-accelerated chart for <strong>147 coins</strong>, Bitcoin first. Built to run directly in your browser with <strong>no account, no sign-up, and zero exchange API keys inside the app</strong>, while keeping its core data plane, compute kernels, renderer, and indicator VM clean and reusable under the MIT licence.
</p>

<p align="center">
  <strong><a href="https://liquiditymapper.com/">Open liquiditymapper.com</a></strong> &nbsp;·&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;·&nbsp;
  <a href="docs/architecture.md">Architecture &amp; Base Layer</a> &nbsp;·&nbsp;
  <a href="docs/run-locally.md">Run Locally</a> &nbsp;·&nbsp;
  <a href="docs/reference.md">Full Reference</a>
</p>

<p align="center">
  <img src="docs/images/readme/hero-workbench.png" alt="LiquidityMapperFast workbench architecture: By-venue CVD and 1s Tape on the left, aggregated 25-venue BTC thermal heatmap with candlesticks, VWAP, trade bubbles, Hyperliquid liquidation levels, and aligned order-book profile in the center, Liquidity Tracker and Depth bands below, and live Order Book ladder on the right" width="100%" />
  <br />
  <sub><em>The LiquidityMapperFast workbench at a glance: <strong>By-venue CVD</strong> &amp; <strong>1s Tape</strong> on the left, aggregated 25-venue BTC thermal heatmap with candlesticks, <strong>Hyperliquid liquidation levels</strong>, and aligned <strong>Book Profile</strong> in the center, <strong>Depth &amp; Liquidity Tracker</strong> below, and live <strong>Order Book</strong> ladder on the right.</em></sub>
</p>

<p align="center">
  <sub>
    <a href="#design-philosophy">Philosophy</a> ·
    <a href="#features">Features</a> ·
    <a href="#how-it-works">How It Works</a> ·
    <a href="#security-model--local-cli-connectors">Security &amp; CLI</a> ·
    <a href="#supported-markets--coins">Markets &amp; Coins</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#controls--url-parameters">Controls &amp; URLs</a> ·
    <a href="#building-on-the-base-layer">Base Layer</a> ·
    <a href="#self-hosting--configuration">Self-Hosting</a> ·
    <a href="#hosted-services--plus">Hosted Services &amp; Plus</a> ·
    <a href="#known-limits">Limits</a> ·
    <a href="#project-layout--verification">Layout</a> ·
    <a href="#documentation">Docs</a> ·
    <a href="#feedback--licence">Licence</a>
  </sub>
</p>

---

## Design Philosophy

Most crypto order-flow tools force a compromise between **speed**, **analytical depth**, and **openness**: hosted terminals keep their engines and data models closed behind subscriptions, while quick browser demos drop multi-venue accuracy or stall under full order books. LiquidityMapperFast refuses that tradeoff:

- **Zero-config start, zero browser runtime dependencies** — Open the page and it connects directly to public exchange feeds from a Web Worker. No UI framework, no login wall, and no required backend.
- **Fast on real books** — Hot inner loops (heatmap rasterisation, level spreading, distance merging) run in pure Rust/WebAssembly (`crates/hlm-kernels/`) behind a WebGL2 shader renderer with an automatic 2D-canvas fallback and frame-paced multi-pane drawing.
- **Audited venues — quality over inflated exchange counts** — Most aggregators compete on headline venue counts without asking whether every exchange improves the map. LiquidityMapperFast audits every public order book against live traded flow, depth reach, update cadence, and feed integrity — capping, keeping off by default, or excluding venues with toxic or distorted order books, unverifiable volume, or noisy feeds, and automatically dropping crossed or stale books at runtime (see [Audited venues](#audited-venues-why-some-exchanges-are-capped-or-excluded)).
- **Honest recording — never fabricated history** — Stale or disconnected feeds leave explicit gaps instead of being carried forward. Every pane tracks exact recording coverage, draws partly recorded Flow history bars hollow, marks a dashed line where recording began, and warns when a view extends beyond recorded data.
- **App first, reusable base layer underneath** — Rather than building one monolithic app or premature abstract packages, the data engine, Rust/WASM kernels, heatmap renderer, and sandboxed script VM live behind strict import boundaries enforced on every test run so other tools can build on top.
- **Local-first, zero-inbound security boundary** — Settings, layouts, drawings, scripts, and browser recordings stay on your device. Neither `liquiditymapper.com` nor the local `8787` recorder ever holds exchange API keys, wallet signing code, or remote executable plugins, and nothing external can call into the app. Optional private account connectivity flips the model inside out: separate local processes push scoped snapshots over loopback `127.0.0.1` via the `lmf` CLI (see [Security Model & Local CLI Connectors](#security-model--local-cli-connectors)).

<p align="center">
  <img src="docs/images/readme/honest-recording.svg" alt="Naive carry-forward vs LiquidityMapperFast honest recording: dashed recording-start line, hatched disconnect gap, hollow partial Flow history bar, and per-pane coverage ribbon" width="100%" />
  <br />
  <sub><em>Why coverage honesty matters: naive carry-forward smears stale books into fake ghost walls across an outage, whereas LiquidityMapperFast marks recording start, hatches feed gaps, renders partly recorded Flow history bars hollow, and tracks coverage per pane.</em></sub>
</p>

---

## Features

### Heatmap, Order Book & Depth

<p align="center">
  <img src="docs/images/readme/heatmap-mirror.gif" alt="Animated BTC liquidity heatmap on a 1-2-5 price grid with resting order-book profile, Pull/Stack resting deltas, and symmetric Mirror hover comparing equidistant bid and ask liquidity bands" width="100%" />
  <br />
  <sub><em>Live BTC thermal heatmap on a 1-2-5 price grid with resting order-book profile, Pull/Stack cues, and symmetric <strong>Mirror hover</strong> framing equal basis-point bands above and below mark price to show which side dominates in real time.</em></sub>
</p>

- **Aggregated or single-venue heatmap**: resting order books across every enabled spot and perpetual market converted to USD (with coin-unit scaling toggle) on a shared 1-2-5 price grid (~0.02% of price), sampled every 5 seconds and averaged into sparse minute columns.
- **Size & Sides rendering**: sequential log-scale **Size** colour ramp (default) or two-hue linear **Sides** ramp, controlled by a single **Contrast** slider (`-100` to `100`, baseline `50`) plus a live LED **frame-rate meter** in the status bar.
- **Order book ladder & profile**: live bids/asks beside the chart with smooth scroll/drag price regrouping, compact/aggregated/single-venue views, per-venue share/rank hover readouts, **Venue lines** across the map, and **Pull/Stack** resting delta cues.
- **Mirror hover comparison**: hovering the profile column or order book frames symmetric bid/ask bands at equal distance from the mark price, labels cumulative USD size on each side, dims the rest, and shows which side dominates.
- **Depth pane (`Order book` or `Levels`)**: tracks aggregated resting liquidity or Hyperliquid BTC liquidation levels over time by distance band; hovering or clicking a row in the Depth table lights its matching band across both the chart and the map. Multiple Depth panes can be added side by side to compare cohorts or kinds.

<p align="center">
  <img src="docs/images/readme/liquidity-tracker.gif" alt="Animated Liquidity Tracker sweeping exponential distance half-life from 20 to 150 basis points and updating synchronized Bid vs Ask USD curves and imbalance oscillator" width="100%" />
  <br />
  <sub><em><strong>Liquidity Tracker (<code>LT</code>)</strong> exponential weighting <code>2^(-d / half-life)</code>: sweeping the half-life from 20 bps (touch focus) to 150 bps (deep walls) live-updates weighted Bid/Ask USD curves and imbalance across venues with different tick sizes.</em></sub>
</p>

- **Liquidity Tracker (`LT`)**: distance-weighted bid and ask USD size, `2^(-d / half-life)` where `d` is distance in basis points from the touch (so venues with different tick sizes agree), with configurable half-life, min/max bin size, per-level average, and line or imbalance modes recomputed live from the minute columns.

### Order Flow & Execution

<p align="center">
  <img src="docs/images/readme/order-flow-execution.gif" alt="Animated Order Flow and Execution workbench showing Trade bubbles, Absorption halos, zoomed Footprint cluster with rejected aggression, Flow history Highlights strip, By-venue CVD, and Live Tape blocks" width="100%" />
  <br />
  <sub><em>Proportional <strong>Trade bubbles</strong> and <strong>Absorption</strong> halos on the map, zoomed <strong>Footprint</strong> clusters with rejected-aggression cues, anomaly-scored <strong>Flow history</strong> (<code>H</code>), diverging <strong>By-venue CVD</strong>, and clock-aligned <strong>Tape</strong> blocks.</em></sub>
</p>

- **Flow column (`By venue`, `By size`, `Tape`)**:
  - **By venue**: per-exchange cumulative volume delta (spot and perpetuals in distinct colours) with window ranking and a synced hover cursor showing net flow, buy/sell breakdown, and volume share.
  - **By size**: six order-size bands showing separate spot and perpetual running delta.
  - **Tape**: real-time market orders rendered as clock-aligned multi-second blocks (default 1 s) or as an **Each order** stream (continuing backward through recorded orders from $25K with explicit gap markers), paired with an inspector pane.
- **Footprint & rejected aggression**: per-candle volume/delta clusters on the chart with optional cues highlighting rejected aggressive buying and selling.
- **Bar stats, Delta & CVD candles**: tabular per-candle statistics beneath the chart alongside candle delta and cumulative volume delta series.
- **Flow history**: multi-row anomaly-scored strip tracking liquidations split by side, open-interest change, and six order-size bands on a square-root scale.
- **Trade bubbles & Absorption**: scaled market-order bubbles and absorption marks drawn directly on the map, keyed to immutable versioned snapshots for smooth panning.

### Derivatives & Liquidation Levels

<p align="center">
  <img src="docs/images/readme/derivatives-levels.gif" alt="Animated unified Derivatives and Hyperliquid BTC levels view showing candles over the historical liquidations heatmap, three vertical cohort map stripes (Everyone, +PnL, −PnL), paired side-by-side Liq and Stops part-profiles per cohort with shaded cumulative curves and dashed side-swapped Take-Profit curves, plus Open Interest and Funding / HL Long-Short telemetry" width="100%" />
  <br />
  <sub><em>Unified <strong>Hyperliquid BTC levels</strong> setup: candles over the historical liquidations heatmap, three cohort map <strong>stripes</strong> (<code>Everyone</code> · <code>+PnL</code> · <code>−PnL</code>), paired <code>Liq | Stops</code> <strong>part profiles</strong> with shaded cumulative curves and dashed side-swapped <strong>Take profit</strong> curves on each <code>Liq</code> column, plus live Open Interest and Funding / HL Long-Short telemetry.</em></sub>
</p>

- **Cross-exchange derivatives panes**: open interest (exchange public history plus live 1-minute samples and Binance daily archives), funding (completed settlements, accruing rate, premium, and who opened), long/short ratios, and exchange liquidations.
- **Hyperliquid BTC levels**: live and historical **Liquidation levels**, **Stop loss**, and **Take profit** levels — with Liquidations and Stops combined or split into paired side-by-side `Liq | Stops` part profiles alongside vertical map stripes (with bright price-facing cluster edges and whale diamonds), and **Take profit** isolated on its own dashed, side-swapped cumulative curve so closing sells above price and buys below price never distort liquidation totals — plus trader cohort splits (**Everyone**, **+PnL**, **−PnL**, 2- and 3-column layouts) and Hyperliquid long/short wallet/dollar ratios.

### Chart Analysis, Replay & Scripting

<p align="center">
  <img src="docs/images/readme/analysis-replay.gif" alt="Animated Chart Analysis and Replay showing VWAP with deviation bands, TPO Market Profile folding and unfolding with POC, Range tool drag with live coverage-aware summary HUD, and Replay stepping from 1x to 300x" width="100%" />
  <br />
  <sub><em>Gold <strong>VWAP</strong> deviation bands, <strong>TPO Market Profile</strong> folding and unfolding (<code>U</code>) around its orchid POC, an animated <strong>Range tool (<code>X</code>)</strong> drag reading synchronous summaries from every visible pane, and <strong>Replay (<code>G</code>)</strong> stepping from <code>1×</code> to <code>300×</code>.</em></sub>
</p>

- **VWAP & anchored profiles**: session, rolling, and fixed/calendar-anchored VWAP lines with deviation bands.
- **TPO (Market Profile) & Volume profile**: period profiles with point of control (POC), value area, initial balance, hollow rows for secondary venues, and instant fold/unfold (`U`); shared anchor rules for Volume profile.
- **Key levels**: automatic hourly/daily/session reference levels with non-overlapping price-axis tags.
- **Drawing tools (`D`)**: eight tools on the left rail — **level / ray**, **zone**, **trend line**, **vertical line**, **note** (with leader line), **Fib retracement** (`0.236`–`0.786`), **parallel channel**, and **long / short position** (entry, stop, target) — with undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`).
- **Range tool (`X`)**: drag any time span to inspect a synchronous, coverage-aware summary from every visible pane (map, OI, Delta, Bar stats, Long/Short, Funding, Depth, Liquidity Tracker, and Scripts).
- **Go to (`G`) & Replay**: jump to any recorded timestamp and replay history as if it were live at `1×`, `10×`, `60×`, or `300×` speed with live candle reconstruction.

<p align="center">
  <img src="docs/images/readme/scripts-vm.svg" alt="Sandboxed Scripts VM architecture: clean-room zero-eval Web Worker with prototype-less objects, step and allocation budgets, wall-clock deadlines, and O(1) constant-time rolling windows over up to 100,000 candles" width="100%" />
  <br />
  <sub><em>Clean-room, zero-<code>eval</code> <strong>Sandboxed Scripts VM</strong> inside a Web Worker: prototype-less objects, per-step and allocation budgets, wall-clock deadlines, and <code>O(1)</code> constant-time rolling windows over up to 100,000 candles.</em></sub>
</p>

- **Sandboxed Scripts VM**: write, preview on hover, import, and export custom indicators in a clean-room zero-`eval` interpreter running in a Web Worker. Features prototype-less objects, per-step and allocation budgets, wall-clock deadlines, incremental live-bar execution, and constant-time rolling windows over up to **100,000 candles** (10,000 default on desktop, 2,000 on phones). Includes **Copy for AI** plus published [script reference](src/app/public/script-reference.md) and optional read-mostly browser agent tools (`document.modelContext`).

### Macro: The Whole Price History

- **Two views, one page**: the **View** knob (or `W`) turns the page from *Live* to **Macro**, a coin's whole price history by the day — BTC since August 2010, ETH since March 2016, and XRP, SOL, BNB, DOGE, ADA, TRX, LINK, and ZEC — while the live view keeps recording behind it.
- **What the coins cost their holders** (BTC): the coins drawn behind the candles by the price at which each last moved, with a column that says how many coins are in profit at any price on any day.
- **57 indicators with gauges**: price against its own past, holders' cost, who is moving coins, miners, and long-run curves. Each reading is placed among all the days before it and made from the past alone, and whatever lies before the day a rule was published is drawn as hindsight.
- **All signals together**: 33 of those indicators vote in one reading, four groups with one vote each, with a heat map that has a row for every signal.
- **Replay, Fold, and a drawing toolbox**: cut the whole page at any past day and run history on from there, lay the four-year stretches over one another, and draw with channels, pitchforks, Fibonacci, Gann, waves, and forecasts that also lie on the live chart. A two-minute tour comes with it, and a course that puts common beliefs about Bitcoin to the test on the real chart.
- **The Compass** (BTC): how far the price stands from a balance of its own, in seven zones, with four signals and what any price would read tonight or on a day to come. The balance is made of the same two things as the public AHR999 index: the average cost of buying every day for 200 days, and the long-term growth curve. *Plus* sends its signals to your phone.

### Alerts, Personalization & Mobile

<p align="center">
  <img src="docs/images/readme/themes-showcase.svg" alt="Showcase of LiquidityMapperFast's 23 themes across 4 shape languages: Editor (Colour-blind safe light default and Dark), Bevel (Classic 95), Text Mode (Terminal, Amber, Blue Mode), and Paper (Newsprint, Latte, Parchment, Blush)" width="100%" />
  <br />
  <sub><em><strong>23 WCAG-checked themes across 4 distinct shape languages</strong> — Editor, Bevel (Classic 95), Text Mode (Terminal, Amber, Blue Mode), and Paper — paired with 12 languages, 6 layouts, and dedicated phone/tablet docks.</em></sub>
</p>

- **Highlights (`H`)**: one consistent anomaly rule across every pane that lifts unusual bars above quiet baseline activity.
- **Sounds & Glass Waves**: configurable audio cues on large market-order sweeps and rare panel events, plus optional **Waves** WebGL glass panels that illuminate on large orders.
- **Notify (desktop & phone alerts)**: browser notification pop-ups and messages to your own **Telegram** bot, **ntfy** topic, or **Discord** webhook, sent directly by a Web Worker in your open tab (no server holds your tokens or watches your alerts; tokens are excluded from layout backups).
- **Messages with the page closed** (*Plus*): the Compass's signals by web push or Telegram, on average once or twice a year; with Pro, also a warning when a bigger move is likely in the next hour. This site's server sends them, and Telegram needs no bot of your own.
- **Screenshot annotator (`S`)**: capture and annotate the current chart straight from the browser, in the Live view and in Macro.
- **Layouts & backups**: six ready-made layouts (**Default**, **Map only**, **Order book**, **Order flow**, **Positioning**, **Everything**) plus custom saved layout cards, draggable splitters, and JSON backup/restore.
- **23 themes in 4 frames**: Text mode (**Terminal**, **Amber**, **Blue Mode**), Bevel (**Classic 95**), Paper (**Latte**, **Parchment**, **Newsprint**, **Blush**), and crisp light/dark palettes including **Colour-blind safe, light** (default) and **High contrast, light** — plus a built-in theme editor.
- **12 languages**: English, Spanish, German, French, Portuguese, Italian, Russian, Ukrainian, Turkish, Chinese, Japanese, and Korean — auto-detected from browser preferences and applied to every canvas label, popup, tooltip, and the built-in **Guide**.
- **Phones & tablets**: dedicated responsive layouts with portrait bottom tab bar (**Liq**, **Tape**, **Flow**, **Map**, **Book**), landscape side rail, and memory-bounded history import so mobile browsers stay stable. First-time visitors also get a one-minute **Tour**.

---

## How It Works

The app runs in **two modes** behind the same `DataSource` interface:

<p align="center">
  <img src="docs/images/readme/architecture-modes.svg" alt="Two-mode dataflow architecture: Browser-only mode (12 exchange feeds, feeds.worker.ts, IndexedDB 24h) and Optional Local Server (29 markets, LiveFeedManager, SQLite 7d, StartGate + /api/v2/ws binary stream) feeding one shared DataSource interface, Raster Worker with Rust/WASM hlm-kernels, and WebGL2 or 2D Canvas renderer" width="100%" />
  <br />
  <sub><em>Browser-only static mode and the optional local BTC recorder converge behind the same <code>DataSource</code> contract into the Rust/WASM raster worker and WebGL2 / 2D-canvas pipeline.</em></sub>
</p>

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

## Security Model & Local CLI Connectors

Most trading terminals eventually embed exchange SDKs, wallet signing code, or remote JavaScript plugin marketplaces directly inside the browser app — inviting credential theft, supply-chain attacks, and Safe Browsing warnings while breaking sandbox isolation. LiquidityMapperFast **flips that architecture inside out**: **nothing external can call into the app, and the app itself holds zero exchange keys.** Instead, you dial in locally from outside via the `lmf` CLI and standard Unix pipes.

<p align="center">
  <img src="docs/images/readme/security-cli-boundary.svg" alt="Inverted Security Architecture and Local lmf CLI Boundary: separate local processes and OS per-user config vault pushing authenticated lmf-account/1 snapshots through one narrow 127.0.0.1 loopback gate into an isolated AccountBridge and data-no-capture canvases, blocking remote plugins, browser keys, external inbound traffic, and proxy headers" width="100%" />
  <br />
  <sub><em><strong>Flip-it-inside-out security perimeter:</strong> exchange keys and connectors live strictly outside the app, browser, repo, and <code>8787</code> recorder — pushing read-only <code>lmf-account/1</code> snapshots across a single per-adapter Bearer-authenticated loopback gate into isolated <code>data-no-capture</code> overlay canvases.</em></sub>
</p>

| Security Layer | Guarantee |
| --- | --- |
| **Zero keys in app, browser, repo, or recorder** | `liquiditymapper.com` stays permanently free of exchange API keys, wallet signing code, and remote executable JS plugins (`import()` from Gists or CDNs is rejected by design). Credentials never enter the browser, `localStorage`, IndexedDB, layout backups, the git repo (`.env` / `data/`), `history.sqlite`, `/mcp`, or the `127.0.0.1:8787` recorder process — publisher token hashes and key files live exclusively in your OS per-user config vault (`~/.config/liquiditymapper/` with `0600` permissions on Linux/macOS/WSL, `%LOCALAPPDATA%\LiquidityMapper\` on Windows). |
| **Out-of-band local `lmf` CLI & Unix pipes** | Connectors run as separate local processes outside both the browser and the `8787` server: either the standalone strictly `GET`-only Binance USD-M/Spot poller (zero writes, zero `listenKey` calls so running trading bots are never disrupted, covering conditional `openAlgoOrders`) or **any language / trading bot** (Python + `ccxt`, Rust, Go, Node) printing newline-delimited `lmf-account/1` JSON snapshots into `lmf account push --as <name>` (with offline conformance checks via `lmf adapter check`). |
| **One narrow, hardened loopback gate** | `lmf account pair <name>` mints a per-adapter 256-bit scoped Bearer token (stored as a salted SHA-256 hash on the server, verified with `timingSafeEqual`, revocable instantly via `lmf account revoke <name>`). Both `POST /api/v2/account/snapshot` (256 KiB cap) and the private same-origin WebSocket enforce loopback-only TCP peers, loopback `Host`, zero proxy forwarding headers (`Forwarded`, `X-Forwarded-*`, `CF-Connecting-IP`), browser `Origin` rejection on publisher endpoints, and **automatic shutdown whenever `HLM_ALLOWED_HOSTS` is set**. |
| **Read-only by construction & private rendering** | `lmf-account/1` v1 rejects `execute` capabilities, renders native exchange prices (never shifted by cross-venue basis), applies stale-section protection so protective stops never vanish on transient poll hiccups, walls `AccountBridge` off from `history.sqlite` and `/mcp`, and renders private overlays onto dedicated `data-no-capture` canvases excluded from screenshots and backups by default. For zero-secret wallet viewing in the browser, an optional public Hyperliquid `0x…` address observer reads public state with no credentials. |

```bash
# Pair a local adapter (mints a per-adapter 256-bit Bearer token in your OS config vault)
npm run --silent lmf -- account pair my-bot

# Stream strictly GET-only Binance USD-M/Spot state OR pipe any local bot / CCXT script
npm run --silent lmf -- account binance --as my-binance
python3 my_ccxt_bot.py | npm run --silent lmf -- account push --as my-bot
```

> [!NOTE]
> **Branch status:** The `lmf` CLI and `lmf-account/1` local adapter bridge are under active development on branch `feat/account-overlay`. On `master`, the workbench remains 100% public-market read-only while preserving every security boundary above by design.

---

## Supported Markets & Coins

<p align="center">
  <img src="docs/images/readme/markets-coins.svg" alt="Supported markets and 147-coin listing funnel (147 coins on at least 9 of 11 defaults, 95 on 10+, 62 on all 11), venue coverage by mode, Binance geo-fallback, unit normalisation, and square-root volume-ratio 5-tier auto-scaling curve" width="100%" />
  <br />
  <sub><em>Listing funnel across the 11 default browser markets (<code>147</code> coins ≥ 9 markets · <code>95</code> ≥ 10 · <code>62</code> all 11), unit normalisation, and the 5-tier <code>sqrt(volume ratio)</code> auto-scaling curve so BTC settings translate cleanly to every altcoin.</em></sub>
</p>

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

- **Geo-restriction handling**: Binance spot automatically falls back to `data-api.binance.vision` / `data-stream.binance.vision` (port 443) when primary endpoints refuse; if a venue remains unreachable from your region, the page flags it and suggests a VPN while keeping other venues running.
- **Local server additions (up to 29 markets across 20 exchanges)**: adds Gate.io, Kraken, KuCoin, HTX, Bitfinex, BitMEX, Crypto.com, Bitstamp, WhiteBIT, Phemex, dYdX, and Aster on BTC.

### Audited Venues: Why Some Exchanges Are Capped or Excluded

Rather than inflating headline venue counts with every public WebSocket on the internet, every candidate exchange is audited side by side against live traded flow, resting depth reach, open interest, update cadence, and book integrity. Because an aggregated heatmap adds resting books together, even one distorted or toxic order book can drown out real market depth across every other venue — so exchanges that degrade the data are capped, kept off by default, or excluded outright (see [docs/reference.md](docs/reference.md) and [docs/coins.md](docs/coins.md)):

- **MEXC perpetual** *(optional, off by default, capped to 20 levels)*: rests `$309M`–`$485M` within 50 bp (`3×`–`5×` Binance's resting depth) on only ~25% of Binance's live traded flow, and exposes no CORS REST headers; including its full book would let one venue dominate every wall on the map without reflecting where trading actually occurs.
- **BloFin** *(excluded)*: rests up to `2×` Binance's depth within 10 bp (`$70M`–`$108M`; `~$400M` within 50 bp) on ~3% of Binance's volume, distorting aggregated liquidity.
- **Kraken Futures (`PF_XBTUSD`)** *(excluded)*: disproportionate resting depth (`$30M` / `$85M` within 10 / 50 bp on `$0.4B`/day) paired with ~760 book messages/s (`~100 KB/s`, more than all 11 default markets combined) and no CORS REST.
- **Gate.io perpetual** *(optional on local server, excluded from defaults)*: reports roughly `2×` its observed live traded flow (`$4.53B` 24 h reported vs 21% of Binance's live 5-min flow) while capping public REST snapshots at 300 levels (~15 bp) with ~3.4 s response latency.
- **Bitunix** *(excluded from browser, optional on local server)*: publishes no open interest to corroborate reported volume, floods full-book snapshots at `~1.5 MB/s` (~20× all 11 default markets combined), and omits trade IDs and sub-second timestamps.
- **Live runtime & listing guards**: ungrouped browser books are withheld on any locked or crossed touch (best bid ≥ best ask), grouped/server books are pulled off the map whenever crossed by `>5 bp`, one-sided or stale feeds drop out automatically, and altcoin listings enforce `≥9` of 11 default markets with `≤2%` cross-venue price agreement (catching real ticker collisions such as Binance spot `LIT` trading at `0.21×` price).

### Coins (147 listed)

Any coin listed on at least **9 of the 11** default markets (with price agreement within 2% after unit normalisation such as `1000PEPE` / `kPEPE` and OKX contract sizes) enters `src/app/public/coins.json` (rebuilt daily in CI at 03:17 UTC). All trade, bubble, absorption, footprint, sound, and tracker size thresholds scale automatically with the square root of the coin's 24 h volume ratio against BTC (`×1`, `×0.4`, `×0.1`, `×0.04`, `×0.01`) so settings carry cleanly across coins. See [docs/coins.md](docs/coins.md).

### The Macro View's Sources (10 coins)

The Macro view's daily candles are joined end to end from **Bitstamp** (BTC), **Bitfinex** (ETH, XRP, ZEC), and **Binance**; before any of them traded Bitcoin, its price is an estimate from the chain. Its on-chain figures and that estimate come from **[Bitview](https://bitview.space)**, a free and open service. All of it lies in files of the page's own (`src/app/public/macro/`), which the daily CI run brings to the last finished day (`scripts/macro-files.mts`), so your browser asks Binance and Bitview for the day under way alone. See "The Macro view" in [docs/reference.md](docs/reference.md).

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

> [!TIP]
> **Non-technical setup:** On [liquiditymapper.com](https://liquiditymapper.com/), click **Run locally** in the bottom status bar and then **Copy for AI** to get a guided setup prompt for your AI assistant, or follow [docs/run-locally.md](docs/run-locally.md) step by step. Put the clone outside cloud-synced folders (OneDrive, iCloud, Dropbox) so the SQLite database is never synced mid-write.

---

## Controls & URL Parameters

<p align="center">
  <img src="docs/images/readme/controls-deck.svg" alt="Keyboard and gesture command deck showing Timeframes 1-7 and +/- zoom, 9 single-key Overlays F T L A P O K V H, Tools and View keys D X G S U R [ ] ?, and core mouse gestures" width="100%" />
  <br />
  <sub><em>Machined single-key command deck spanning timeframes (<code>1</code>–<code>7</code>, <code>+</code>/<code>−</code>), nine live chart overlays, workbench tools, and core mouse gestures.</em></sub>
</p>

Press **`?`** (or click **Keys** in the status bar) inside the app at any time for the full shortcut sheet — click any rebindable key and press another to customise it.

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
| `W` | Turn from the **Live** view to **Macro**, and back |

<details>
<summary><strong>Mouse &amp; chart gestures (10 interactions)</strong></summary>

<br />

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

### URL Query Parameters

| Parameter | Effect |
| --- | --- |
| `?coin=ETH` | Open directly on another supported coin (`lmf.coin` remembers your last choice). |
| `?view=macro` | Open the **Macro** view (with `&coin=ETH`, on another of its ten coins). |
| `?lang=de` | Override automatic language detection (`en`, `es`, `de`, `fr`, `pt`, `it`, `ru`, `uk`, `tr`, `zh`, `ja`, `ko`). |
| `?source=browser` / `?source=server` | Force the data source when served by the local server. |
| `?persist=0` | Disable IndexedDB recording for that browser session. |
| `?tour=0` | Skip the first-visit tour. |

---

## Building on the Base Layer

LiquidityMapperFast is factored into **four standalone MIT-licensed modules** so you can embed its exchange connectors, recorders, compute kernels, heatmap renderer, or indicator interpreter without taking the full workbench. All three TypeScript modules have **zero npm or Node runtime dependencies** and are fenced by `tests/layer-boundaries.test.mts` (using the TypeScript compiler API and TypeChecker to prevent DOM or app-state leaks).

<p align="center">
  <img src="docs/images/readme/base-layer-modules.svg" alt="Four isolated MIT base-layer modules fenced by tests/layer-boundaries.test.mts (src/shared/index.ts, crates/hlm-kernels/, src/app/heatmap/index.ts, src/app/script/lang/index.ts) and the internal v2 binary wire packet layout" width="100%" />
  <br />
  <sub><em>Four standalone MIT modules enforced by the TypeScript Compiler API fence (<code>tests/layer-boundaries.test.mts</code>), plus the zero-copy 8-byte-aligned internal v2 binary wire packet layout.</em></sub>
</p>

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

> [!NOTE]
> **Localhost request guard:** the local server rejects cross-origin browser requests and unexpected `Host` headers so arbitrary websites cannot talk to your `127.0.0.1` instance, and setting `HLM_ALLOWED_HOSTS` automatically disables the loopback-only local account bridge (`feat/account-overlay`). See [docs/deployment.md](docs/deployment.md) before exposing a server on the public internet (and never host it on a machine holding exchange API keys).

### RTB Flow Terminal on a Windows server

This RTB addition provides `rtb.cmd` for running the local server permanently on Windows with Task Scheduler: in PowerShell, use `.\rtb start` (hidden or `-Visible`), `.\rtb stop`, `.\rtb restart`, `.\rtb status`, `.\rtb logs`, and `.\rtb install` / `.\rtb uninstall` for the boot task. Configuration lives in an optional git-ignored `rtb.env` (see `rtb.env.example`), and logs go to `data/logs/` (last 14 days kept). Stop gracefully before updating or rebooting; never close the visible window with X. The original `npm run live` command still works unchanged. See [docs/rtb/operations-windows.md](docs/rtb/operations-windows.md) for the full guide, update steps and rollback.

See [Daily backup](docs/rtb/operations-windows.md#daily-backup) for verified SQLite snapshots and restore, and [Weekly upstream review](docs/rtb/operations-windows.md#weekly-upstream-review) for report-only checks and owner-approved updates.

---

## Hosted Services & Plus

Two optional hosted services supply what an unassisted browser tab cannot fetch on its own:

1. **History service**: records BTC order books (so the heatmap opens with hours already filled before you arrive) plus flow, liquidations, and open interest for BTC and 20 additional high-volume coins.
2. **Levels service**: serves Hyperliquid BTC liquidation levels, stop-loss and take-profit clusters, and trader cohort snapshots.

**Plus**, an optional paid part ($10 a month through Patreon), pays for them. It opens the BTC liquidation-level history from before today and the previous seven UTC days, trader groups side by side, the PnL positions on the chart, and the Compass's signals as messages to your phone. **Every feature computed in your browser from public exchange feeds stays permanently free and open source.** See [docs/plus.md](docs/plus.md).

---

## Known Limits

- **Not trading advice, not an in-app execution terminal.** No metric or cue is presented as a predictive signal, and the app itself holds zero exchange API keys and places no orders. Optional local account overlays (in active development on `feat/account-overlay`) are pushed out-of-band over loopback via the `lmf` CLI and remain strictly read-only (`execute` rejected in `lmf-account/1` v1).
- **Visible venues only.** The map shows only the exchanges you enable; hidden, iceberg, and off-exchange orders are invisible.
- **12 browser markets vs 29 local-server markets.** Additional exchange adapters stay on the local Node.js server (BTC only).
- **Shallow fresh snapshots far from price.** Binance USD-M snapshots begin at 1,000 levels (~0.16% from the touch on BTC); deeper prices populate as levels update.
- **No back-filled depth or footprint.** Recording begins when the browser tab or local server starts; sleeping mobile screens leave gaps (`Keep screen on` helps; 11 live markets consume roughly 200–300 MB/h on mobile data).
- **No per-order IDs in Liquidity Tracker.** Its size filter applies to each venue's aggregated size per price bin.
- **Single-threaded local server & storage caps.** The legacy history store enforces a hard 224 MiB file budget and refuses writes above it until pruned; heavy local host saturation can drop executions (shown as explicit gaps).
- **Browser-sent Notify alerts.** Telegram, ntfy, and Discord alerts only run while a browser tab for that coin stays open; only a membership's messages (above) come without one.

---

## Project Layout & Verification

| Path | Role |
| --- | --- |
| `src/shared/` | Zero-dependency data plane shared by browser and server (`index.ts` barrel, engine, connectors, recorders, `wire.ts`). |
| `src/app/` | Browser single-page workbench (no framework): `heatmap/`, `script/lang/`, `panes/`, `cvd/`, `trades/`, `tpo/`, `vwap/`, `keylevels/`, `range/`, `notify/`, `sound/`, `agent/`, `guide/`, `i18n/`, `plus/`, `macro/`. |
| `src/server/v2/` | Data plane used by the UI: SQLite stores, `/api/v2/*` HTTP routes, `/api/v2/ws` binary stream, non-blocking startup (`StartGate`), `WorkLane`, `slow-log.mts`. |
| `src/adapters/`, `src/core/`, `src/domain/`, `src/server/` | Legacy v1 server venue adapters, valuation helpers, HTTP shell, and `request-guard.mts`. |
| `crates/hlm-kernels/` | Rust/WASM compute kernels (compiled output committed under `src/app/wasm/`). |
| `examples/` | Runnable standalone examples for the engine, binary wire, and script interpreter. |
| `tests/`, `scripts/` | Strict TypeScript Node test suite (`node --test`) and maintenance tooling. |

### Verification & maintenance commands

```bash
npm test                                    # build node + tools and run full Node test suite
npm run typecheck                           # check all four strict TypeScript projects
npm run build                               # typecheck + server + tools + main & Plus Vite bundles
```

<details>
<summary><strong>Library, Rust/WASM, parity, coin list, Macro files &amp; i18n maintenance commands (9 scripts)</strong></summary>

<br />

```bash
npm run build:lib                           # emit standalone library JS + .d.ts into build/lib/
npm run test:wasm                           # run native Rust unit tests for crates/hlm-kernels
npm run build:wasm                          # rebuild src/app/wasm/ (requires wasm32 target & wasm-bindgen-cli 0.2.129)
npm run parity -- [seconds] [port]          # compare browser connectors against a running local server
npm run reference                           # regenerate script-reference.md, scripts.json, and llms.txt
npm run coins -- --out src/app/public/coins.json  # refresh the shipped coin list
npm run macro:files -- --out src/app/public/macro  # bring the shipped Macro histories to the last finished day
npm run i18n:template -- <code>             # generate a translation template for a new UI language
npm run i18n:guide -- <code>                # generate a translation template for the built-in Guide
```

</details>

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

> [!IMPORTANT]
> **Hosted data:** The data recorded and served by `liquiditymapper.com`'s own servers (recorded history, liquidation levels, and stop / take-profit levels) is **not** covered by the MIT licence. Any site, app, or fork that displays data fetched from those services must show a visible attribution reading **Data: liquiditymapper.com**, linked to `https://liquiditymapper.com/`, wherever the data appears. See the [data credit terms](https://liquiditymapper.com/terms/#data-credit).

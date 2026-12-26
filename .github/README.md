# RTB Flow Terminal

English | [Español](README.es.md)

**A free, open-source workbench for reading crypto order books and order flow. It runs on your own computer, with no account, no exchange API keys and no order placement.**

![RTB Flow Terminal on a 1-hour BTC/USDT perpetual chart: liquidity heatmap with candles, VWAP bands and volume bars, liquidation levels, the Tape on the left and the Profile column (resting order book by price) on the right, with Data: Server in the bottom bar](../docs/rtb/images/workbench.png)

*A 1-hour BTC/USDT perpetual chart in the Live view: the liquidity heatmap with candles, VWAP bands and volume bars (Volume · 1h); the Liquidation levels column and the Profile column (the resting order book by price) on the right; the Tape (Each order) on the left; and the bottom bar showing **Data: Server**, 11 of 11 venues live.*

## What it is

It is a browser page fed by public exchange data. While it runs, a small local server records Bitcoin for you; other coins are read directly by the browser.

- A **heatmap** is a colour map of resting orders: each price row is coloured by how much buy and sell liquidity is there, across time.
- A **footprint** shows, for each candle, how much was sold and bought at every price row inside that candle.

This is a fork of [LiquidityMapperFast](https://github.com/Karlheinzniebuhr/LiquidityMapperFast) by Karl (MIT). The original page is all still here: heatmap, order book, flow column and Tape, VWAP, volume profile, TPO, key levels, replay, scripts, alerts and the Macro view. Upstream fixes and features are reviewed and merged from time to time. The [full README](../README.md) describes every feature.

## What this version adds

**Reading the footprint**

- **Footprint mode (`FP*`)**: one press fits readable footprint candles, fades the heatmap behind them and shows Bar stats beneath ([mode](../docs/rtb/footprint-mode.md)).
- **Candle levels**: each footprint candle can mark its point of control (**POC**) and value area (**VAH**, **VAL**); off outside the mode, on inside ([levels](../docs/rtb/footprint.md)).
- **Fixed row grouping**: rows at 1–64× the recorded price step, falling back to Auto when too short or too many ([grouping](../docs/rtb/footprint-grouping.md)).
- **Footprint signals**: marks for exhaustion at the extremes, unusual cells, large orders and a POC path, with optional sound or Notify alerts ([signals](../docs/rtb/footprint-signals.md), [alerts](../docs/rtb/footprint-signals-ui.md)).
- **Number colours**: neutral numbers, or coloured by side, sold in the falling colour and bought in the rising one ([styles](../docs/rtb/footprint-styles.md)).

**Keeping your history**

- **Verified nightly backup**: an online SQLite snapshot checked by size, SHA-256 and `quick_check`, newest three kept; requires `.\rtb install-backup` ([guide](../docs/rtb/operations-windows.md#daily-backup)).
- **Long history archives**: completed UTC days from your verified backup fill a heatmap archive and an order-flow archive; requires `.\rtb install-backup` ([heatmap](../docs/rtb/depth-archive.md), [order flow](../docs/rtb/orderflow-archive.md)).
- **Nightly completeness check**: a read-only comparison of published order-flow days with their exact inputs; requires `.\rtb install-backup` ([check](../docs/rtb/orderflow-archive.md#read-only-completeness-check)).

**Running it on Windows and with AI**

- **Windows commands and watchdog**: `.\rtb start`, `.\rtb stop`, `.\rtb status`, backup and restore, a boot task and a one-minute watchdog ([guide](../docs/rtb/operations-windows.md)).
- **AI tools and CSV export**: three read-only local MCP tools for AI assistants, one that writes CSV, and `rtb export` for CSVs ([tools](../docs/rtb/mcp-tools.md), [export](../docs/rtb/csv-exports.md)).

![Footprint mode on a 15-minute BTC/USDT perpetual chart: footprint numbers per price row, the FP* button lit in the map tools, and Bar stats under the map showing delta, CVD and volume rows](../docs/rtb/images/footprint-mode.png)

*Footprint mode on 15-minute BTC/USDT perpetual (`FP*` lit in the map's tools): footprint numbers per price row, with Bar stats under the map showing delta, CVD and volume over 11 markets.*

## Install

You need [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/en/download) 22.13 or later on the 22 line, or 23.4 or later (current LTS is best), about 2 GB of disk for a week of Bitcoin history, and a few minutes for the first build. Put the folder somewhere OneDrive, iCloud or Dropbox does not sync.

### Quick try (any system, with npm)

```bash
git clone https://github.com/ramtraderbook/RTB-Flow-Terminal.git
cd RTB-Flow-Terminal
npm ci --include=dev
npm run build
npm run live
```

Open <http://127.0.0.1:8787/?coin=BTC>. The bar at the bottom says **Data: Server** once the page reads your recorder, and venues appear over the first half minute. Keep that window open: closing it stops the recording. Ctrl+C stops it cleanly. (`npm run dev` does the build and starts the server in one command.)

If Windows PowerShell says running scripts is disabled, type `npm.cmd` instead of `npm`.

### Permanent on Windows (with `rtb`)

In the repository folder, after the same clone:

```powershell
npm ci --include=dev
npm run build
.\rtb start
.\rtb status
```

Open <http://127.0.0.1:8787/?coin=BTC>; `.\rtb status` shows whether the server runs, its health and the live venues. In `cmd.exe`, type `rtb ...`; in PowerShell, type `.\rtb ...`. The original `npm run live` still works.

- To start it at boot and restart it after a crash, in **PowerShell as administrator**, run `.\rtb install` (it registers the boot task and the one-minute watchdog). Read the short note on limiting write access to the folder before installing, in the [operations guide](../docs/rtb/operations-windows.md#startup-task-rtb-install).
- For the nightly verified backup and archives, in **PowerShell as administrator**, run `.\rtb install-backup` (daily at 03:30 server time).
- Optional settings (port, extra host names, archive paths) go in an `rtb.env` file next to the repository; see `rtb.env.example`.

## Daily use on Windows

Run these from the repository folder. Let one command finish before giving another; backup, restore and archive hold locks and can take a while.

| Command | What it does |
| --- | --- |
| `.\rtb start` | Starts the server hidden in the background and waits until the port answers. |
| `.\rtb stop` | Stops it cleanly. Run this before rebooting or updating. |
| `.\rtb restart` | Stops it and starts it again. |
| `.\rtb status` | Shows running state, port, health, live venues, disk, last log lines, tasks and last backup. |
| `.\rtb logs` | Prints the last 100 lines of today's log; `.\rtb logs -Follow` keeps watching. |
| `.\rtb backup` | Makes and verifies a backup now, publishes the archives and runs the completeness check (`-NoArchive` skips the archive part). |
| `.\rtb backups` | Lists the daily backups. |
| `.\rtb restore latest` | Stops the server, keeps the current data aside and restores a backup; it asks you to retype the name (`-Yes` skips that). |
| `.\rtb archive -Check` | Read-only check of the published order-flow days against their exact inputs; one line per incomplete day. |

Use `.\rtb stop` rather than closing the server's window or shutting Windows down directly: a clean stop closes the SQLite stores properly.

## From a phone or another computer

By default the server answers this computer only (`127.0.0.1`). To open the page from a phone or another computer, put it behind a local reverse proxy or private network and list that host name in `HLM_ALLOWED_HOSTS` in `rtb.env`: see [Configuration](../docs/rtb/operations-windows.md#configuration-rtbenv) in the operations guide. Read the [deployment notes](../docs/deployment.md) before exposing it to the public internet.

## Limits

- **Recording starts when you start it.** Nothing is backfilled, gaps stay as gaps, and the computer must be awake and online to record.
- **The live recorder keeps 7 rolling days of Bitcoin history** in SQLite (about 2 GB); the oldest day leaves as a new one arrives. Other coins are read by your browser, which keeps 24 hours per coin in its own storage and records only while a tab is open.
- **Archives hold what your own recorder recorded**, plus anything you import yourself with the optional import commands in the operations guide. They do not download the hosted history service.
- **The website liquiditymapper.com and the optional hosted Plus service (paid through Patreon) belong to Karl** and are not part of this project. The code here is MIT. Hosted data served by those services is not covered by MIT and carries its own attribution terms (Data: liquiditymapper.com). The page can read hosted liquidation levels and history from that service, only to read; local recording needs no account or pass.
- **Not financial advice.** No figure or mark is a prediction, and the app places no orders.
- **The daily backup sits on the same disk** as the data; it does not protect against losing the disk or the server.

## Help and credit

- Problems with this version or its additions: [open an issue here](https://github.com/ramtraderbook/RTB-Flow-Terminal/issues).
- A problem also present in the original belongs in [Karl's repository](https://github.com/Karlheinzniebuhr/LiquidityMapperFast/issues).
- RTB Flow Terminal by ramtraderbook, based on LiquidityMapperFast by Karl, MIT licence. Code: [MIT](../LICENSE).

More: [full README](../README.md) · [RTB docs index](../docs/rtb/README.md) · [Windows operations guide](../docs/rtb/operations-windows.md) · the in-app Guide and the `?` shortcuts sheet.

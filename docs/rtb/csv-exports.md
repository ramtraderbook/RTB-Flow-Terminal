# Export recorded data as CSV

On the Windows recorder, run `npm run build:tools` after updating, then use:

```powershell
.\rtb export footprint -From 2026-12-01 -To 2026-12-02 -Instrument binance:BTCUSDT -Gzip
.\rtb export depth -From 2026-12-01T10:00Z -To 2026-12-01T12:00Z -Instrument binance:BTCUSDT -PriceFrom 80000 -PriceTo 90000 -PriceStep 50
.\rtb exports
```

`-Instrument` can be a comma-separated list. Without it the export considers all known markets for the dataset, including published archive markets. `rtb export` uses the running local recorder's configured loopback MCP endpoint; it does not open a second connection to the SQLite files. `rtb exports` lists completed folders and sizes in bytes without contacting the recorder. MCP must be enabled to export. The command waits for completion; wide ranges can take time and other recorder MCP calls share the same queue.

An AI client can call `rtb_export_csv` instead. For example:

```json
{"dataset":"flow","from":"2026-12-01","to":"2026-12-02","instrument":"binance:BTCUSDT","gzip":true}
```

For depth, supply `price_from`, `price_to`, and `price_step`. Use `instruments` for an array instead of `instrument`. The tool returns the local folder, filename, and manifest counts, not the CSV contents. The same loopback and origin checks apply as for the other [RTB MCP tools](mcp-tools.md). No membership, hosted data service, or direct reads of external raw data are used.

## Files and coverage

Each run creates a new folder under `data/exports/` named with the UTC creation time, dataset, effective range, and a short unique suffix. It contains `<dataset>.csv` (or `.csv.gz`), `README.md`, and `manifest.json`. The CSV is UTF-8 with headers. The range is start-inclusive, end-exclusive: dates mean UTC midnight, timestamps must have a zone, and numeric times are epoch milliseconds. The exporter only reads whole closed minutes, narrowing the window at its ends if needed. Events within those minutes keep their original millisecond timestamp. Rows are grouped by source within each day, not guaranteed chronological; sort by `time_ms` in analysis.

All rows begin with `time_utc`, `time_ms`, `venue`, `instrument`, `source`. Sources are `live`, `archive:terminal`, or `archive:<recorded provider>`. A live observation wins on the same instrument and time for that dataset. Archive data can fill a hole, but a multi-minute archive observation that overlaps live data is left out whole; it is not split. An import for one instrument does not stand for other markets.

The manifest lists the effective range, columns, selected and observed markets, row count, observed source spans per instrument with their time resolution, native price step where known, and gaps (intervals when at least one selected market lacked an observation). Use source spans to identify which markets were missing. The manifest limits source spans and gaps to 8,192 entries each and reports omissions; an export of a sparse long history does not silently pretend to be complete. An observed-empty interval can have no CSV rows. For liquidations, an interval with no recorded event has no coverage proof: a gap can mean either no reported event or no recording. Recorded print and liquidation floors, feeds' throttling, and the absorption recorder's thresholds still apply.

Exports are capped at 365 days (31 days for depth), 5,000,000 data rows, and 4,096 requested price bins for depth. Narrow the range or price window if an export hits a limit. The writer streams rows and keeps coverage for one UTC day at a time (plus the previous day for archived OI buckets crossing midnight). It checks the disk before opening a file, reserves 1 GiB of free space for the recorder, and counts actual file bytes against `RTB_EXPORTS_MAX_GB` (20 GiB by default, set it in `rtb.env` and restart the recorder). A failed export is not listed as complete. Use `rtb exports -Prune 30` to remove completed exports at least 30 days old, or `rtb exports -Remove <folder-name>` to remove one completed export. Use the folder name, not a path.

## Dataset columns after the common columns

| Dataset | Columns | Meaning |
| --- | --- | --- |
| `candles` | `open, high, low, close, volume_usd, price_basis` | One minute per instrument. Recorder OHLC when available with recorded flow volume; otherwise OHLC of recorded second price marks (`second_marks`), not exact trade extremes. No price marks or native OHLC means no candle. |
| `footprint` | `price_lo, price_hi, buy_usd, sell_usd, delta_usd` | Native price bins for each observed minute; delta is buys less sells. |
| `flow` | `buy_usd, sell_usd, delta_usd, last_price` | Taker totals per instrument and minute; last price is blank when not recorded. |
| `prints` | `side, price, usd, lo, hi, fills` | Recorded large market orders, with execution span and fill count when held. |
| `liquidations` | `side, price, usd, reported_price, kind` | `side` is the position closed. A bankruptcy report can differ from the charted price. |
| `absorptions` | `side, price, peak_usd, steps_json` | Recorded candidate group at first fill; `peak_usd` is the first step’s credit, matching the recorder and MCP. Steps are `[credit, usd, fills, first_ms, last_ms]`. |
| `oi` | `interval_ms, open_base, high_base, low_base, close_base, close_quote` | Open interest in base units plus the USD close when recorded. Archived buckets keep their native interval. |
| `depth` | `window_minutes, price_lo, price_hi, bid_usd, ask_usd, samples` | Mean displayed depth across the recorded samples. Native bin centres are assigned to the requested price grid; a finer output step cannot recover finer prices. Exact archived minute inputs win; labeled two-minute quantized tiles can stand in only when those inputs are absent and provenance is known. |

## Analyze the files

- **Excel:** Import an uncompressed CSV with **Data → From Text/CSV**, delimiter comma, UTF-8. Use text for `instrument`, `source`, and `time_utc` if you want to preserve their original representation. Unzip `.gz` first.
- **Python:** `df = pandas.read_csv('flow.csv.gz').sort_values('time_ms')`; then `df['time_utc'] = pandas.to_datetime(df['time_utc'], utc=True)`. Read `manifest.json` before resampling or filling any gaps.
- **Lab:** Import the CSV as a table; use `time_ms` as the UTC time axis and group by `instrument` and `source`. Use `delta_usd` for signed taker flow and retain the manifest alongside the analysis.

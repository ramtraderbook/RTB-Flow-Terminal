# RTB order-flow archive

`rtb archive` and `rtb backup` (unless `-NoArchive`) publish completed UTC days from the Terminal’s verified SQLite backup, never the active recorder. The scheduled **RTB Daily Backup** task passes `-NoArchive`, so it only makes and verifies the backup; run `rtb archive` separately to publish days. The default destination is `data/rtb-archive/orderflow/` (`RTB_ORDERFLOW_ARCHIVE_DIR` overrides it). Keep it separate from heatmap, backups, and the live recorder. `rtb status` reports the active date range and combined exact-input and delivery size. Both archives honor `RTB_ARCHIVE_MAX_DAYS`; unset keeps all published days. New Terminal inputs include only days that ended at least two hours before backup creation and started within the recorder’s seven-day retention. The partially pruned edge day is skipped, including on the first run; older OI alone is not frozen as if it were a full order-flow input.

## Exact inputs and delivery

- `days/<date>.<sequence>.<SHA-256>.rto.gz`: version 1 gzip JSON of one UTC day with a per-day monotonic replacement sequence before the content digest (legacy `<date>.<SHA-256>.rto.gz` inputs read as sequence 0), with provenance, original footprint grids, per-price USD/counts and size statistics, original per-second flow blobs, large prints, liquidations, absorption groups and minute moments, trade coverage clipped to the day, and native OI interval OHLC rows including sample counts and time/quality metadata. SQLite numeric values are represented losslessly, and flow blobs are base64. Missing observations are not synthesized. A day is immutable after publication; the writer lock prevents simultaneous jobs.
- `snapshots/<generation>/btc/latest.json` and `btc/{cbars,crows,cwide,crowswide,cflow,cbig,cbigwide,cliq}/<epoch-ms>.bin`: existing HLMX v1, with hourly blocks. Fine rows and prints are in four-hour files, the rest in daily files. `cbigwide` keeps the largest 100 prints per hour for broad windows, while `cbig` retains all recorded prints. All observed market IDs are preserved. Chart delivery uses the reader’s Float32 amount columns and a single row grid per hour; mixed grids project by price overlap. Exact source data stays in `days/`.
- `btc/m1/<hour-ms>.bin`: existing HLMC v1 kinds 8/9 for absorption and kind 10 for one-minute, one-sided OI closes. The daily input also keeps complete native OI bars, not just their closes. Native OI buckets are filed by their UTC close day. Absorption and OI are available to server-side consumers; this change adds no chart seam for them.

Delivery files are staged before the atomic `current.json` switch. Replacing a day writes a new versioned input with the next sequence beside the old one; the old input is never unlinked while `current.json` can still reference it and superseded inputs are pruned only after a successful publication. A leftover duplicate after a kill is resolved deterministically by the highest-sequence complete input (never filesystem mtime), so an unpublished complete replacement wins over the previously published file and is not deleted before publication; only a legacy same-sequence tie prefers the published input. The choice is logged. Unchanged days reuse their files in subsequent generations; retention drops older inputs only after publication. One preceding generation stays available to in-flight requests. `OrderflowDay` is the input contract for a future importer: it must supply canonical market IDs, provenance, correct resolutions and actual coverage. A future Terminal/RTB Flow Data composition step must resolve overlap locally before publishing the day. This implementation imports RTB Flow Data liquidations through `rtb archive -ImportCryptoHft` (see below); `aggTrades` → footprint/flow/prints is future work.

## Local pages

The server exposes only published delivery assets through the guarded same-origin `/rtb-archive/orderflow/btc/` route. The client never follows a manifest link or sends a membership pass on this route. Browser-only hosted history still requires its usual membership and secret link. `?history=off` disables local archive loading for that page. Requests can extend the footprint, delta/flow, volume, large prints and liquidations before the live recorder’s retained range; held local data wins at the join and missing data remains missing. The existing chart reader’s aggregation caps and 24 MiB phone / 96 MiB desktop cache apply. Neither the app nor the publisher writes to the live SQLite stores.

## One-day sizing

Read-only benchmark of the December 15, 2026 UTC day, using the newest verified backup at measurement time. These are gzip bytes for raw dataset values serialized as lossless JSON (BLOBs in base64), before delivery files. This is sizing evidence, not a retention quota. The full archive smoke wrote 35,832,755 bytes of exact inputs for that date (34.17 MiB) after normalization. A daily input represents what the verified backup held; later recorder corrections do not revise a day already archived.

| Dataset | Rows | Gzip bytes |
|---|---:|---:|
| Footprint and statistics | 9,448 | 24,348,360 |
| Flow minutes | 9,448 | 5,350,638 |
| Large prints | 186,441 | 4,809,452 |
| Liquidations | 3,816 | 75,521 |
| Absorption groups | 54,160 | 1,629,447 |
| Absorption minutes | 9,448 | 311,389 |
| Overlapping coverage spans | 68 | 3,076 |
| OI bars | 5,493 | 362,102 |
| **Total** | **278,322** | **36,889,985** |

Reproduce the sizing with `node --experimental-transform-types scripts/rtb/archive/benchmark-orderflow.mts <daily-backups-dir> <YYYY-MM-DD>`.

## CryptoHFT liquidations input

`src/rtb/archive/raw-l2-source.mts` (`buildLiquidationDay`) converts Binance BTCUSDT perpetual liquidation rows into the `OrderflowDay` contract with provenance `CryptoHFT via RTB Flow Data (liquidations)`: the forced order side maps to the Terminal's position side (SELL → long liquidated, BUY → short liquidated), `kind` is `fill`, and rows below the $100 Terminal floor are omitted. The one-day benchmark `scripts/rtb/archive/benchmark-cryptohft.mts` writes such a day into a temporary order-flow archive, verifies the exact input and the delivered `cliq` file with the existing decoders, and reports output sizes and timing in `%TEMP%\rtb-cryptohft-bench\REPORT.md`.

## CryptoHFT liquidations batch import

`rtb archive -ImportCryptoHft` also imports Binance BTCUSDT perpetual liquidations for every available completed UTC day (2025-06-28 through the last completed day; 443 dates) from `RTB_FLOW_LIQUIDATIONS_DIR`, read-only. `-From`/`-To` select an inclusive completed-day range shared with the heatmap import. The Node CLI and Python Parquet reader both run at BelowNormal priority, one day at a time, holding the archive writer locks for the batch; `rtb status` reports the resulting range and size.

- **Own precedence:** Terminal verified nightly backup liquidations always win per instrument-minute. When a day already has a Terminal order-flow input, imported liquidations are added only for instrument-minutes where the Terminal day has no liquidation event; all other sections of that day (footprint, flow, prints, absorption, coverage, OI) are preserved. Imported liquidation-only days use provenance `CryptoHFT via RTB Flow Data (liquidations)` and the $100 floor already applied by the converter. A composed day records both provenances joined by ` + `. Nightly Terminal ingestion also composes its own day into an existing liquidation-only input, keeping Terminal precedence, instead of skipping the date.
- **Retention coordination:** the importer defers creating or extending a day within the Terminal recorder’s seven-day retention until the nightly archive has stored a Terminal input for that day; older days outside retention may remain liquidation-only.
- **Resumable and atomic:** each day's source file SHA-256 is recorded in the order-flow archive's `cryptohft-import.json`; a resumed run skips days with the same manifest and avoids re-reading the source. Composing a day writes its new exact input atomically and publication switches the snapshot once at the end of the batch (or by the next resumed run if killed), pruning superseded inputs afterwards. A killed run before publication leaves the prior `current.json` and snapshot serving intact.
- **Measured cost:** about 6 minutes wall and 0.02 GB total output for 443 days (one-day benchmark 2026-09-01: 966 kept events, 0.81 s). Run it off-hours; full historical import is performed by the operator after review, not by tests.
- **Live server build and per-set bounds:** run `npm run build` and restart the live server (`rtb restart`) with the new build before and after the import (the CLI prints this reminder at the end). `btc/latest.json` publishes per-set `bounds` (`first`/`last` epoch ms, half-open) so the local chart reader asks chart sets only inside their own range while liquidations still load from 2025-06-28.
- **Future (not in this step):** RTB Flow Data `aggTrades` → footprint / flow / prints per the `OrderflowDay` contract. Fidelity will be noted when implemented: aggTrades are aggregated fills rather than Terminal-rebuilt market orders (so prints/order counts can differ), per-second flow and footprint price bins come from taker side (`is_buyer_maker`), and a day's sources must be composed into one `OrderflowDay` input before `writeOrderDay` because the archive accepts one input per UTC day.


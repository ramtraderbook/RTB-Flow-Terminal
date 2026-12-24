# RTB heatmap archive

The local server extends BTC depth history with the Terminal's own recordings, plus an optional 14-day import of Binance BTCUSDT perpetual from RTB Flow Data. The live recorder remains authoritative. This archive is separate from the live recorder and its prune path; it does not backfill the live SQLite databases.

## Operate it

From the built RTB checkout on Windows:

```powershell
rtb archive
rtb archive -ImportFlowData
rtb archive -ImportCryptoHft [-From <YYYY-MM-DD>] [-To <YYYY-MM-DD>]
rtb status
```

- `rtb archive` uses the newest verified nightly backup. It verifies the backup before reading and archives completed UTC days not already stored. Failed verification stops publication. A UTC day becomes eligible two hours after it ends, measured against the backup’s creation time. New inputs skip the oldest partially retained UTC day instead of publishing an immutable truncated copy. `rtb backup` invokes the same archive step immediately after its backup succeeds, naming that just-verified copy, unless `-NoArchive` is given; `-NoArchive` logs `Archive: skipped (-NoArchive)` and leaves archived inputs untouched. The scheduled **RTB Daily Backup** task (registered by `rtb install-backup`) runs `rtb backup` without `-NoArchive`, so it makes and verifies the SQLite backup and runs the same archive step. There is no separate archive task; archive results are logged in the daily RTB log. An archive failure does not invalidate the verified backup.
- `-ImportFlowData` also imports up to the latest 14 completed UTC days from the SQLite file configured in `RTB_FLOW_DEPTH_DB`. A rollback-journal database opens in place with `mode=ro` under SQLite's shared lock (no copy, no sidecars); a hot `-journal` or unexpected WAL sidecar is refused. A WAL-mode database is never opened in place: it is copied to a safe temp directory only after a free-space check and a proof that the main file and WAL stayed unchanged across the copy (bounded retries), followed by an integrity check. It uses indexed, bounded queries, and never reads Parquet. Each level's size in coins is multiplied by its source price and binned on a $100 grid; only observed 30-second snapshots contribute to a minute. Missing snapshots do not contribute zeros. An existing input day is not downloaded or recorded again.
- `rtb status` shows the first and last observed UTC days and the active size (compressed daily inputs plus published tiles). Run `npm run build:tools` before using the archive command after an update.

## Location and retention

`RTB_ARCHIVE_DIR` defaults to `<repo>/data/rtb-archive/heatmap/`. Choose a directory outside the live recorder and backup directories. Exact compressed daily inputs are under `days/`, with separate, versioned and checksummed files per source. They hold the original minute grids, Float32 USD values and sample counts (the live recorder's exact inputs to a wider merge), including tracker values/counts where present. Wider windows are rebuilt from those inputs, never from quantized tiles, so exact extension still works after the backups and recorder minutes expire.

Retention is forever by default. To keep a bounded archive, set `RTB_ARCHIVE_MAX_DAYS` to a positive count of UTC days, ending on the last archived UTC day. After a successful publication, older daily inputs are removed and their windows are no longer served. Removing the setting does not recover pruned dates. The publisher stages a complete snapshot before atomically replacing `current.json`; an unsuccessful build leaves the old snapshot available. One previous snapshot is retained for in-flight reads. Allow disk space for the inputs, active and previous snapshots, and one staged snapshot. Build time grows with the retained archive. Do not edit `days/` or `snapshots/` manually while the writer is running; after a crash, confirm the writer PID in `.writer.lock` is gone before removing a stale lock.

If the staged heatmap snapshot rename returns `EPERM`, `EACCES`, or `EBUSY` (for example, while a Windows scanner holds a new tile open), the CLI warns on stderr before each of up to nine retries, with about 5.6 seconds of total backoff. If the rename still fails, the CLI reports failure without changing `current.json`; the next run can reuse the saved daily inputs.

For the December 15, 2026 verification day, the Terminal's 9,447 recorded book-minutes for 11 books took **8,033,107 bytes (7.66 MiB)** of exact daily input and **34.59 MiB** of tiles. The Flow Data input for that date took **625,483 bytes (0.60 MiB)**; 14 imported dates took 8,572,615 bytes (8.18 MiB) combined. Their daily input sizes ranged from about 0.18 to 0.94 MiB, depending on coverage and bin density. These are measurements, not quotas.

## Serving and precedence

Local-server pages discover the archive lazily at the fixed same-origin `/rtb-archive/btc/latest.json` URL. No external depth history URL or query override is tried if the archive is missing. `?history=off` disables it on that page; browser-only mode keeps its separate history configuration. The server serves only the BTC manifest and HLMT tiles behind the existing request guard. Stable URLs revalidate with ETags because an import or retention can change a historical pack. The archive worker uses the existing 48 MiB tile cache, 16 MiB per-file limit and four parallel requests for desktop and mobile.

Provider precedence is ranked per book and day: **Terminal own > CryptoHFT raw L2 > RTB Flow Data $100**. Terminal minutes replace the selected imported provider at the same book and timestamp. Where the raw-L2 `cryptohft` input covers a book and UTC day, it replaces the `$100` `flow` input for that book (its gaps stay gaps and are never filled from the $100 copy, including exact reads of a slice wholly inside a gap, judged from whole-day input metadata); books or days without raw L2 still use `flow` where present. Legacy `.flow` files remain immutable in `days/` but contribute no rows for a book/day covered by `cryptohft`. A window cut by a grid change is marked `cut`: it uses one contiguous run on one grid, preferring the run containing the first authoritative Terminal minute when both sources occur. It does not interpret coarse buckets as native Terminal detail or sum the sources on overlap. On the page, the archive fills only missing local windows. A window without observations stays a gap; observed empty depth is not a gap. Manifest coverage and provenance record the winning provider, grid and import flag per interval (for example raw L2 at the native `$20` step instead of the legacy `$100` step), and the archive notice derives its step words from that coverage.

## Reproduce the one-day benchmark

```sh
node --experimental-transform-types scripts/rtb/archive/benchmark.mts <daily-backups-dir> <depth-history-db>
```

On Node 24 the benchmark prefers December 15, 2026 if fully covered, otherwise the most complete recent completed day. Separate processes measure per-source peak RSS. The script creates packs and `REPORT.md` under the system temp directory's `rtb-archive-bench/`; move the previous report aside before rerunning. The report includes per-level bytes, timings, peak RSS, rows read, projections, and quantization error from decoding every pack and comparing sampled windows with directly summed minute columns.

## CryptoHFT raw L2 one-day benchmark

`src/rtb/archive/raw-l2-source.mts` reconstructs the Binance BTCUSDT perpetual book from CryptoHFT checkpoints and sequence-validated diffs (re-seeding on each checkpoint, treating sequence breaks and declared conversion-report gaps as unobserved samples, never fabricating them) and samples each 5-second book through `DepthRecorder` with its native grid step and `MIN_BIN_USD`, including Liquidity Tracker samples. It also maps liquidation rows to `OrderflowDay` (forced SELL → long liquidated, BUY → short liquidated, `kind: 'fill'`, USD floor 100). Provenance strings are `CryptoHFT via RTB Flow Data (raw L2)` and `CryptoHFT via RTB Flow Data (liquidations)`.

Reproduce the isolated one-day benchmark (reads one day's read-only Parquet from configured paths, writes temporary archives only under `%TEMP%\rtb-cryptohft-bench\`, verifies the exact input and every tile/delivery with the existing decoders, and removes its temporary archives, keeping `REPORT.md`):

```sh
node --experimental-transform-types scripts/rtb/archive/benchmark-cryptohft.mts \
  --day 2026-09-01 --python <pyarrow-python> --l2-root <depth_l2_raw-dir> \
  --liquidations-dir <liquidations-dir>
```

The batch import tooling is now `rtb archive -ImportCryptoHft` (see below); the generated `REPORT.md` records the one-day measurements and the proposed full-import plan.

## CryptoHFT raw L2 and liquidation batch import

Owner-approved historical import from CryptoHFT via RTB Flow Data (completed partitions only, read-only):

- **Command:** `rtb archive -ImportCryptoHft` imports all available completed UTC days: raw L2 depth (2026-06-17 through 2026-12-13, 180 days) into the heatmap archive and liquidations (2025-06-28 through the last completed day) into the order-flow archive. `-From 2026-12-12 -To 2026-12-13` restricts both datasets to an inclusive completed UTC date range. `rtb.env` supplies the read-only source roots `RTB_CRYPTOHFT_L2_ROOT` (the `depth_l2_raw` directory containing `diff/`, `checkpoint/` and `reports/`) and `RTB_FLOW_LIQUIDATIONS_DIR` (the daily `YYYY-MM-DD.parquet` directory), plus optional `RTB_CRYPTOHFT_PYTHON` (a Python interpreter with `pyarrow`; defaults to `python`). No private paths are committed.
- **Run it off-hours:** the measured one-day benchmark (2026-09-01) took about 42 s wall and 16 MB of heatmap output; 180 days extrapolate to about **2 hours** wall and **2.7 GB** total heatmap output (0.41 GiB exact daily inputs + 2.28 GiB tiles, about 102.8 GiB read from the read-only raw L2 source). Liquidations extrapolate to about **6 minutes** and **0.02 GB** for 443 days. Peak temporary memory is around 1 GiB per worker process.
- **One day at a time, resumable:** workers process one completed UTC day sequentially, never the active/current or a future day, and hold both archive writer locks for the whole batch. A concurrent nightly `rtb archive` refuses cleanly with the existing writer-lock error. A free-disk precheck reuses the archive reserve before starting, each import writes one atomic exact daily input and atomically updates its per-archive `cryptohft-import.json` state (`v: 1`, per-day source manifest checksum), logs per-day lines to the daily `rtb log`, and publication happens once at the end (heatmap and order-flow manifests switch atomically). If a run is killed, rerunning `rtb archive -ImportCryptoHft` skips days already imported with the same source manifest and resumes the remaining days, publishing once at the end. Source manifests use the report plus diff/checkpoint shard names and sizes (liquidations use the file SHA-256), so resumed days are not re-read from Parquet.
- **Priority:** the Node process sets itself to Windows `BelowNormal` priority through the configured Python helper and the Python Parquet reader sets its own process to `BelowNormal` (no-op on non-Windows), keeping the import from starving interactive work.
- **Live server build:** build and restart the live server with the new build before and after the import (`npm run build`, then `rtb restart`) so the serving process runs the new provider-precedence and per-set archive code; `rtb archive -ImportCryptoHft` prints this reminder at the end.
- **Order flow from aggTrades:** the 2026-12-10..2026-12-14 reconstruction from RTB Flow Data `aggTrades` is now available as `rtb archive -ImportAggTrades`; see [orderflow-archive.md](orderflow-archive.md).

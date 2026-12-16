# RTB depth tile builder

The offline builder reads completed UTC days and writes existing HLMT v1 depth tiles. It neither writes to the live recorder nor changes how the app discovers history.

## Inputs and output

- Terminal: use the **newest verified nightly backup**, not the live `depth-v2.sqlite`. The reader uses SQLite read-only mode, keeps each book's native grid, and includes its Liquidity Tracker samples where available.
- RTB Flow Data: configure the location of `depth_history.db`. The reader opens it with `mode=ro` and scans only indexed SQLite ranges, in at most one-hour depth queries. It reads Binance BTCUSDT perpetual only. Each level's size in coins is multiplied by its source price, binned on a $100 grid, and averaged over the snapshots actually present in the minute. Missing snapshots do not contribute zeros.
- `buildTiles({ columns, books, from, to, outDir })` writes `btc/latest.json`, `btc/t/<level>/<start-ms>.bin`, and each level's `head.bin`. The manifest identifies the sources and advertises tiles only (no `m1` hour files). All twelve zoom levels reuse the live recorder's sample-weighted merge, with its normal sparse-bin floor for Terminal recordings. The Flow-only source keeps all its bins before HLMT quantization. A fully unobserved window has no column; an observed empty book is still an observation.
- `preferOwn()` replaces fallback minutes with Terminal minutes at the same book and timestamp. A window cut by a grid change is marked `cut`: it uses one contiguous run on one grid, preferring the run containing the first Terminal minute when both sources occur. It does not interpret Flow's coarse buckets as native Terminal detail or sum the two sources on overlap.

The builder writes a deterministic snapshot of the supplied range, not a publisher. Rebuilding the same days with the same inputs produces the same bytes. To extend a range, it needs the original minute inputs for that range; quantized packs are not suitable inputs. Build in an offline staging directory, not in a directory served to readers. A nightly publisher still needs durable minute inputs (or exact sums and sample counts for unsettled windows), atomic publication, an archive outside the live prune path, and a way to keep coarse windows consistent as days are added.

## One-day benchmark

On a Node version with native TypeScript transforms enabled (Node 24 used for the benchmark):

```sh
node --experimental-transform-types scripts/rtb/archive/benchmark.mts <daily-backups-dir> <depth-history-db>
```

The benchmark checks the newest backup manifest, prefers December 15, 2026 if fully covered, otherwise picks the most complete recent completed day. It uses separate processes for per-source peak RSS. Packs go in a fresh directory under the system temp directory's `rtb-archive-bench/`; `REPORT.md` at that root is created exclusively, so move the previous report aside before rerunning. The report lists sizes, row counts, timings, peak RSS, projections, and quantization error from decoding every pack and comparing sampled windows with directly summed minute columns.

## App integration pending

Use an explicit same-origin archive base for RTB, with no request to a hosted history service for this feature. Reuse the archive worker and its fetch/cache budgets. The current reader prefers archived windows before an overlap cutoff; RTB needs to give local recorder data priority on overlap and use the archive only for history or gaps the local source does not cover. Test the transition at a grid change and when a window contains both live and archived minutes before serving the archive to browsers.

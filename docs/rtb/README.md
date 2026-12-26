# RTB Flow Terminal docs

Short READMEs: [English](../../.github/README.md) · [Español](../../.github/README.es.md)  
Full reference (upstream's, still the guide for every feature): [README.md](../../README.md)

One line per document in `docs/rtb/`, starting with what a user needs. Most documents also record the design choices and known limits behind a feature.

## For users

| Document | What it covers |
| --- | --- |
| [operations-windows.md](operations-windows.md) | Running the local server permanently on Windows with `rtb`: commands, boot task and watchdog, `rtb.env`, backup and restore, updates and rollback, self-checks. |
| [csv-exports.md](csv-exports.md) | Exporting recordings and archives to CSV with `rtb export` or `rtb_export_csv`: datasets, columns, limits, `manifest.json`, pruning. |
| [mcp-tools.md](mcp-tools.md) | The local loopback-only MCP tools (`rtb_volume_profile`, `rtb_book_walls`, `rtb_session_summary`, `rtb_export_csv`): arguments, `sources`, coverage and gaps. |

## Features and archives

| Document | What it covers |
| --- | --- |
| [footprint-mode.md](footprint-mode.md) | Footprint mode (`FP*`): what entering and leaving changes, Heat behind, candles across, number size, phone tab, Bar stats under the map, and where the hooks sit. |
| [footprint.md](footprint.md) | Per-candle point of control and value area: the POC block and line, the VAL–VAH bracket, `≈` on approximate candles, colour notes. |
| [footprint-grouping.md](footprint-grouping.md) | Fixed price grouping: the 1–64× multipliers, fallback to Auto and its notice, known limits. |
| [footprint-styles.md](footprint-styles.md) | The four footprint styles (bars, delta profile, volume profile per candle, cells by intensity): what each draws and leaves out. |
| [footprint-stats-preset.md](footprint-stats-preset.md) | The two Bar stats presets (Footprint and the ten-row buy/sell preset) and the rows they select. |
| [ours-mark.md](ours-mark.md) | Why controls added by RTB Flow Terminal carry `*` (`FP*`, `Number colours*`) and where the mark is applied. |
| [depth-archive.md](depth-archive.md) | Heatmap archive: exact daily inputs, serving to the page, provider precedence, optional imports, one-day benchmarks. |
| [orderflow-archive.md](orderflow-archive.md) | Order-flow archive: exact daily inputs, chart delivery, the read-only `rtb archive -Check` completeness check, imports and provenance. |

## Internal design notes

| Document | What it covers |
| --- | --- |
| [footprint-signals.md](footprint-signals.md) | Pure detectors behind the footprint marks (exhaustion, unusual cells, large orders, POC path): rules, defaults, incremental cache, exactness. |
| [footprint-signals-ui.md](footprint-signals-ui.md) | Drawing, geometry, hover lines, legend, status and the Sounds-panel alerts for the footprint signals. |
| [i18n.md](i18n.md) | RTB text overlays: how fork translations merge with upstream's language and guide packs, and how to add a language or a text. |
| [upstream-sync-2026-12-23.md](upstream-sync-2026-12-23.md) | Record of one upstream merge: conflicts resolved, hooks checked, validation and open items. |

## Assets

| Path | What it is |
| --- | --- |
| [brand/README.md](brand/README.md) | Source of the RTB Flow Terminal app icon (derived files live in `src/app/public/icons/`). |
| [images/workbench.png](images/workbench.png) | Live workbench screenshot used in the short READMEs. |
| [images/footprint-mode.png](images/footprint-mode.png) | Footprint mode screenshot used in the short READMEs. |

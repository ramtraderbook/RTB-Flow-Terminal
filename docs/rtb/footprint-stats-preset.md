# Footprint stats preset

A one-tap **Footprint** preset for the **Bar stats** table, added by S7. It changes nothing by default: a first visit, every existing save and every saved layout keep their rows.

## What it selects

`src/app/footprint/stats-preset.ts` is the pure definition (`FOOTPRINT_STATS`, `applyFootprintPreset`, `isFootprintPreset`, `restorePrevious`, `footprintStatsEntry`). In this order the preset shows:

| id | shows |
| --- | --- |
| `vol` | executed volume of the candle (buy + sell) |
| `delta` | buy minus sell volume |
| `poc` | point of control, the footprint row with the most volume |
| `pocMove` | how far the point of control moved from the candle before |
| `pocPos` | where the point of control sat in the candle's range (0 % low, 100 % high) |
| `imbalances` | count of diagonal imbalances |
| `stacked` | count of stacked imbalance runs |

The order is the preset's order; `isFootprintPreset` is true only for that exact list in that order.

## Controls

- **Bar stats settings**: the preset buttons row (Default, Order flow, All, None) gains a **Footprint** button. While the rows are the preset it has the lit (`on`) state and **Back to my rows** appears beside it, restoring the rows the person had before the tap, in their order.
- **Footprint panel**: a **Show footprint statistics** button under **Show the footprint**. One press applies the preset (unless the rows are already the preset) and switches the Bar stats pane on when it was hidden (`show.stats: true`). It is the same session state as the Bar stats control.

The previous rows are kept in memory per page for the visit only (`WeakMap` in `src/app/footprint/stats-preset-panel.ts`). No new saved key or store field is added; after a reload a page already on the preset shows it active but has no earlier rows to restore. Old saves with unknown or removed statistic ids are preserved exactly in what `applyFootprintPreset` returns as `previous` and what `restorePrevious` puts back.

## Rows cost and phone fit

`vol` and `delta` read each bar's totals. `poc`, `pocMove`, `pocPos`, `imbalances` and `stacked` read the footprint's price rows (`StatDef.reads: 'rows'`), so when the Footprint is off the Bar stats table loads those rows for these rows; the Bar stats settings note says so. With the Footprint on, the table reads the rows already loaded for the map. The preset is seven rows: it fits a phone's Stats tab (portrait share 0.3) without scrolling down to a small 360×640 screen (rows stay above the 15 px floor); desktop rows are 24 px nominal (`tableHeight`).

## Integration

- `src/app/panes/lower-panes.ts` (upstream Bar stats settings builder) gains only two marked added lines: one `// RTB:` import and one `// RTB:` call to `addFootprintPreset(this.store, tools, body)` after the "Shown, in order" heading.
- `src/app/footprint/panel.ts` gains two marked added lines: one import of `footprintStatsRows` and one spread call right after the footprint switch.
- Texts go through `t()`; fork-only keys live in `src/rtb/i18n/*.json` (all eleven languages) and the guide paragraph lives in `src/rtb/guide/sections.ts` with its translations in `src/rtb/guide/i18n/*.json`.

## Tests

`tests/rtb-footprint-stats-preset.test.mts`: registry existence and order, apply/restore, idempotence, `isFootprintPreset`, unchanged defaults, Footprint panel entry behavior (`show.stats`), and source-level checks of the marked upstream hooks. Also run `tests/app-bar-stats.test.mts`, `tests/layouts.test.mts`, `tests/app-guide-i18n.test.mts`, `tests/rtb-guide-*.test.mts`, `tests/app-i18n-packs.test.mts` and the other `tests/rtb-*.test.mts`.

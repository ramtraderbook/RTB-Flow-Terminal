# Footprint stats presets

One-tap presets for the **Bar stats** table, added by S7 (the Footprint preset) and S16 (the ten-row preset of the owner's reference). They change nothing by default: a first visit, every existing save and every saved layout keep their rows.

## What they select

`src/app/footprint/stats-preset.ts` is the pure definition: the preset table `STATS_PRESETS: readonly { id, labelKey, stats }[]`, the two row lists `FOOTPRINT_STATS` and `ORDER_FLOW_FULL_STATS`, and `preset`, `applyPreset`, `applyFootprintPreset`, `isPresetActive`, `isFootprintPreset`, `activePresetId`, `choosePreset`, `restorePrevious`, `footprintStatsEntry`.

### `footprint` — label `Footprint`

In this order the preset shows:

| id | StatDef label | shows |
| --- | --- | --- |
| `vol` | `vol` | executed volume of the candle (buy + sell) |
| `delta` | `delta` | buy minus sell volume |
| `poc` | `poc` | point of control, the footprint row with the most volume |
| `pocMove` | `poc move` | how far the point of control moved from the candle before |
| `pocPos` | `poc in range` | where the point of control sat in the candle's range (0 % low, 100 % high) |
| `imbalances` | `imb #` | count of diagonal imbalances |
| `stacked` | `stacked` | count of stacked imbalance runs |

### `orderFlowFull` — label `Buy / sell detail`

The ten rows of the owner's reference (S16), in its order, using only existing `StatDef`s:

| id | StatDef label | StatDef meaning | `reads` |
| --- | --- | --- | --- |
| `buyVol` | `buy vol` | Volume bought at the ask (market buys) | `totals` |
| `sellVol` | `sell vol` | Volume sold at the bid (market sells) | `totals` |
| `vol` | `vol` | Executed volume of the bar (buy + sell) | `totals` |
| `delta` | `delta` | Buy minus sell volume of the bar | `totals` |
| `deltaPct` | `delta %` | Delta as a share of the bar's volume (+100 % all buying, −100 % all selling) | `totals` |
| `buys` | `buys` | Number of market buys in the bar | — |
| `sells` | `sells` | Number of market sells in the bar | — |
| `liq` | `liq` | Liquidations reported in the candle on the perpetuals counted | — (`source: market`) |
| `liqNet` | `liq Δ` | Shorts liquidated less longs liquidated in the candle | — (`source: market`) |
| `oiChange` | `oi chg` | Open-interest change over the bar | — (`source: market`) |

All ten ids exist and mean what the reference names; none was invented.

Upstream's own **Order flow** preset (`PRESETS.flow` in `src/app/panes/bar-stats.ts`) holds a different set of nine rows: `delta`, `cvd`, `divergence`, `effort`, `closePos`, `whaleShare`, `sizeSkew`, `oiQuad`, `cover`. It is neither the same ten nor a superset, so the new button was named **Buy / sell detail** (label key `Buy / sell detail`) to describe the rows plainly and avoid confusion with the adjacent upstream **Order flow** button; "Order flow, all rows" was not used because it still reads as a variant of upstream's preset.

The order of each list is the preset's order; `isPresetActive` is true only for that exact list in that order, so at most one preset is active at a time.

## Controls

- **Bar stats settings**: upstream's preset button row (Default, Order flow, All, None) is followed by **Footprint*** and **Buy / sell detail***. While a preset's rows are shown its button has the lit (`on`) state and `aria-pressed="true"`; the other is off. **Back to my rows*** appears beside them when a preset is active and rows from before the first preset in the row are remembered, restoring those rows in their order.
- **Remembered rows**: `choosePreset(current, id, previous)` keeps what the person had before the **first** preset applied in a row. Applying preset B while A is active keeps the remembered rows (it never makes A the previous rows); A → B → back restores the original rows, as do A → back and B → A → back. Pressing the active preset again changes nothing (idempotent). A page that opened already on a preset has nothing remembered and shows no Back button until a preset is applied from the person's own rows.
- **Footprint panel**: its **Show footprint statistics*** button is unchanged and applies only the short `footprint` preset (never the ten-row preset), switching the Bar stats pane on (`show.stats: true`) when hidden.
- **Notes**: the existing note about the footprint's price rows stays. Only while **Buy / sell detail** is active, the panel adds the page's own liquidation-coverage wording (`Binance, Bybit, OKX and Deribit publish their liquidations; …`, the existing `t()` key in the liquidations help, already in upstream's packs, so no new key) and, on a phone layout only (`isPhone()` from `src/app/device.ts`), a short note that ten rows get short on a phone held upright. The `oursNote()` foot line (`* added by RTB Flow Terminal`) stays once at the end of the panel.

The previous rows are kept in memory per page for the visit only (`WeakMap` in `src/app/footprint/stats-preset-panel.ts`). No new saved key or store field is added; after a reload a page already on a preset shows it active but has no earlier rows to restore. Old saves with unknown or removed statistic ids are preserved exactly in what `applyPreset` returns as `previous` and what `restorePrevious` puts back.

## Rows cost and phone fit

For the ten-row preset:

- `buyVol`, `sellVol`, `vol`, `delta` and `deltaPct` read each bar's bought and sold totals (`reads: 'totals'`). `buys` and `sells` read the bar's order statistics. `liq`, `liqNet` and `oiChange` read the candle/liquidation/open-interest inputs (`source: 'market'`).
- None of the ten has `reads: 'rows'` or `reads: 'parts'`, and none is a `running` sum, so `readsRows(def, true, false)` is false for all ten (and with coins and daily CVD restarts too): on a source that sends totals (current servers and browsers) the ten rows force no footprint price rows. On an older source without totals, the five `totals` rows load rows by upstream's own rule (`readsRows(def, false, false)` true for those five).

Phone fit uses the pane's formula `rowH = max(15, (ph − 6 − heads · HEAD_H) / rowCount)` with `HEAD_H = 14` and a phone portrait pane share of `0.3`:

| viewport height | `ph = 0.3 · H` | rows, ungrouped (`heads = 0`, default) | rows, grouped by kind (`heads = 3`) |
| --- | --- | --- | --- |
| 915 px | 274.5 px | 10 rows: `(274.5 − 6) / 10 = 26.85 px` | 3 headers + 10 rows: `(274.5 − 6 − 42) / 10 = 22.65 px` |
| 640 px | 192 px | 10 rows: `(192 − 6) / 10 = 18.6 px` | 3 headers + 10 rows: `(192 − 6 − 42) / 10 = 14.4 → 15 px` floor |

At 360×640 with grouping on, the three headers and ten rows need `6 + 3 · 14 + 10 · 15 = 198 px`, 6 px more than the 192 px pane, so the rows sit at the 15 px floor and the table overflows. That is why the phone note says the rows get short. For comparison the seven-row Footprint preset stays above the floor: at 640 px, `(192 − 6) / 7 = 26.57 px` ungrouped and `(192 − 6 − 2 · 14) / 7 = 22.57 px` grouped; at 915 px, 38.36 px ungrouped and 34.36 px grouped.

## Integration

- `src/app/panes/lower-panes.ts` (upstream Bar stats settings builder) gains only two marked added lines: one `// RTB:` import and one `// RTB:` call to `addFootprintPreset(this.store, tools, body)` after the "Shown, in order" heading.
- `src/app/footprint/panel.ts` gains two marked added lines: one import of `footprintStatsRows` and one spread call right after the footprint switch.
- Texts go through `t()`; label keys live in the pure table (`t('Footprint')`, `t('Buy / sell detail')`), every call site wraps labels with `ours()`, and fork-only keys live in `src/rtb/i18n/*.json` (all eleven languages). The guide paragraph lives in `src/rtb/guide/sections.ts` with its translations in `src/rtb/guide/i18n/*.json`.

## Tests

`tests/rtb-footprint-stats-preset.test.mts`: registry existence, labels/meanings and order of both presets; table contents; apply/restore and `choosePreset` across both presets (A → B → back, A → back, B → A → back, idempotence, active preset never made the previous rows); `isPresetActive`/`isFootprintPreset`/`activePresetId`; unchanged defaults; reads and that none forces footprint rows; Footprint panel entry behavior (`show.stats`); source-level checks of the marked upstream hooks, `ours()` labels, phone gating and notes; all eleven RTB overlay packs and the guide overlays. Also run `tests/rtb-ours-mark.test.mts`, `tests/app-bar-stats.test.mts`, `tests/layouts.test.mts`, `tests/app-guide-i18n.test.mts`, `tests/rtb-guide-*.test.mts`, `tests/app-i18n-packs.test.mts` and the other `tests/rtb-*.test.mts`.

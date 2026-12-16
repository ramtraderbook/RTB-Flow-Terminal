# RTB local MCP tools

The RTB tools read the live recorder and **published local archives** through the existing loopback-only MCP endpoint. No membership, hosted history or RTB Flow Data database is consulted. Existing non-RTB tools are unchanged. [`rtb_export_csv`](csv-exports.md) writes CSV files locally and returns the output path and manifest counts; its detailed provenance and coverage are in `manifest.json`.

Each successful analytical answer has `sources`. Each entry names a metric, UTC `[from, to)` span, markets with observations, resolution, and gaps. `source` is `live recorder`, `rtb archive: terminal`, `rtb archive: imported <provider>` (from the stored day), or `null` for an unobserved span. Price resolution reports the native grid or the coarsest grid within that source entry; the actual answer’s grid is in `step`. An imported day containing only Binance perpetual never appears to cover another market. A gap means missing *observations*, not zero volume or no events. Source detail is bounded (`omittedSources`, `omittedGaps`); ask a smaller window for detail.

Requests stream one exact daily input at a time (128 MiB compressed / 256 MiB inflated limit); one RTB query at a time can use the installed archives. Exact day files are verified against the published input digests. The tools do not read unpublished inputs. Shared `RTB_ARCHIVE_MAX_DAYS` retention controls what the archive publisher keeps, not the age of an otherwise valid request.

## `rtb_volume_profile`

A free, read-only BTC volume profile from live and archived footprint minutes. Where both sources have the same instrument-minute, the recorder wins. It needs no membership, uses no hosted service, and is available through the existing loopback-only MCP endpoint.

| Argument | Meaning |
| --- | --- |
| `from`, `to` | Required start and exclusive end, as ISO 8601 UTC strings or epoch milliseconds. Only whole closed minutes are queried. Maximum requested window: **90 days**. Without an archive, the recorder’s retained range applies. |
| `instrument` or `instruments` | One recorded market ID, or a list of up to 48. Use the same ID format as `get_coverage`. With neither argument, the tool uses the locally held or archived BTC spot and perpetual footprint markets. Duplicate IDs count once. Unrecorded IDs are rejected. |
| `step` | Optional price bucket width in USD. Defaults to the coarsest selected footprint grid, and cannot be finer than that grid. |
| `value_area` | Optional share of volume, from above 0 to 1. Defaults to `0.70`. |

Example `tools/call` parameters (choose times inside your own recording):

```json
{
  "name": "rtb_volume_profile",
  "arguments": {
    "instrument": "binance:BTCUSDT",
    "from": "2026-12-04T10:00Z",
    "to": "2026-12-04T10:02Z",
    "step": 10
  }
}
```

Example decoded JSON result:

```json
{
  "coin": "BTC",
  "instruments": ["binance:BTCUSDT"],
  "from": "2026-12-04T10:00Z",
  "to": "2026-12-04T10:02Z",
  "clipped": false,
  "step": 10,
  "merged": false,
  "valueArea": 0.7,
  "columns": ["price", "buy", "sell", "total", "delta"],
  "rows": [[90015, 20, 10, 30, 10], [90005, 0, 10, 10, -10]],
  "poc": 90015,
  "vah": 90020,
  "val": 90010,
  "totals": {"buy": 20, "sell": 20, "delta": 0},
  "coverage": {
    "requestedMinutes": 2,
    "queriedMinutes": 2,
    "recordedMinutes": 1,
    "completeMinutes": 1,
    "gaps": [["2026-12-04T10:01Z", "2026-12-04T10:02Z"]],
    "omittedGaps": 0,
    "byInstrument": [["binance:BTCUSDT", 1]]
  }
}
```

Rows descend by bucket midpoint. Each stored price cell is assigned as a whole by its midpoint; a common grid is not finer than the underlying footprints. For archived ranges longer than seven days the working grid is at least $25; the tool may widen it further to bound aggregation and stay within 300 output price buckets and the MCP answer budget. `merged` indicates widening; no volume is dropped. All volumes are taker USD and delta is buy minus sell. For several instruments, `byVenue` lists `[venue, buy, sell, delta]`. The POC is the busiest bucket’s midpoint. The value area expands from it toward the larger adjacent volume (both sides on ties); VAL and VAH are the outer edges. With no volume, the three levels are `null`.

`from` and `to` describe the aligned window queried, not a claim that the whole window was recorded. `clipped` indicates alignment or retention changed a boundary. Coverage counts whole minutes requested, queried, held by at least one selected instrument, and held by every selected instrument, respectively. `gaps` lists up to 32 UTC intervals `[start, end)` where at least one selected footprint is missing. `omittedGaps` counts additional intervals; use a shorter request to see them. A minute without footprint rows is not evidence that no trades occurred. No missing volume is estimated or filled in.

## `rtb_book_walls`

Finds large BTC bid and ask buckets in the live recorder and published heatmap archive. It is read-only and uses no membership or hosted data. Each column is a one-minute mean of available book samples, normally taken every 5 seconds. A wall is a run of consecutive qualifying **minute buckets**, not a tracked order. A changing set of usable markets starts a new run rather than turning a disappearing feed into a pulled wall.

| Argument | Meaning |
| --- | --- |
| `from`, `to` | Required ISO 8601 UTC strings or epoch milliseconds. Only closed data is queried; maximum requested window: **7 days**, at any archived age. |
| `instrument` or `instruments` | One recorded market ID, a list of up to 48, or neither to select all locally held BTC depth markets. Duplicate IDs count once. |
| `side` | `bid`, `ask`, or `both` (default). |
| `min_usd` | Positive minimum displayed USD per bucket. If omitted, each minute and side uses the larger of **$250,000** and **four times the lower median** of positive merged buckets within the price band. |
| `within_pct` | Maximum absolute distance from the minute’s reference price: above 0 and at most 10, default 3. The reference is the median across usable markets of the midpoints of their innermost positive bid and ask bins. It is a book-based approximation, not a trade price. |
| `limit` | Return 1–50 walls, default 20. The largest peaks come first; `omittedWalls` includes both the limit and any further truncation to fit the MCP answer budget. |

Example `tools/call` parameters:

```json
{
  "name": "rtb_book_walls",
  "arguments": {
    "instrument": "binance:BTCUSDT",
    "from": "2026-12-04T10:00Z",
    "to": "2026-12-04T11:00Z",
    "side": "bid",
    "min_usd": 1000000
  }
}
```

Each wall returns the bucket midpoint (`price`), `side`, `peakUsd`, `averageUsd`, UTC `firstSeen` and `lastSeen` minute starts, `lifetimeMinutes` (number of qualifying minutes including both endpoints), contributing `venues`, and absolute `firstDistancePct` and `lastDistancePct`. Native depth bins are assigned by their midpoints to the widest selected grid, `step`. The average weights each qualifying observation equally. `minUsd: null` indicates the automatic threshold.

Archive walls prefer exact minute inputs. When all exact input files for a published day are absent, they can use complete two-minute HLMT windows, marked `quantized HLMT`. A mixed Binance tile with no provable Terminal/import attribution remains a gap. Two-minute tile windows are not expanded into synthetic minutes; coverage counts their observed bucket starts, and `resolutionMinutes` and the wall’s own `step` describe the estimate. Archive episodes use `unclear` / `archived_depth_only`: they do not infer a pull, fill, or still-resting order. A provenance or resolution change breaks a wall episode.

**How to read `outcome` and `evidence`:**

- `still_resting` / `last_queried_minute`: The bucket still qualified in the final queried minute with a usable book from every selected market. This does not show presence at the exact end timestamp.
- To infer a disappearance outcome, both the last qualifying minute and the following minute must have fully sampled usable books from every selected market. The bucket must remain within the price band and each last-minute contributor’s far recorded reach, and its combined displayed USD must fall by at least half and stop qualifying.
- `absorbed/filled`: Under those conditions, a contributor’s own USD fell by at least half and recorded trades hit the bucket on the taking side (sells into bids, buys into asks) in the two transition minutes. A matching local absorption group whose first fill is in those minutes is also positive evidence. The `evidence` field distinguishes `matching_taker_trade` from `matching_absorption_group`. Neither establishes how much of the wall filled or whether all contributors filled.
- `pulled` / `no_recorded_touch`: The transition met the depth checks; both book references on each contributor remained on the away side at both observations, each contributor had uninterrupted recorded trade coverage across both minutes, and no known trade or returned absorption group reached or crossed the bucket. This is consistent with a pull, not a confirmed cancellation.
- `unclear`: A missing market or unusable book (`depth_gap`), incomplete sampling, the bucket leaving recorded reach or the configured band, too small a drop, missing trade coverage, or possible price contact without matching fill evidence. A missing absorption group is never evidence by itself.

Coverage separates minutes requested and queried from minutes with any depth (`recordedMinutes`), depth on all selected markets (`completeMinutes`), at least one usable two-sided book (`usableMinutes`), and usable books with all 12 samples per selected market (`fullySampledMinutes`). `byInstrument` lists `[id, minuteCount]`. `gaps` gives up to 32 UTC intervals `[start, end)` without usable depth for the full selection; `omittedGaps` counts additional intervals. Minutes with some usable books can show observed walls, but the tool does not infer a removal across a gap in the full selection. Use a smaller range or select fewer markets to inspect gaps in detail.

## `rtb_session_summary`

A read-only summary of local BTC recordings, with no membership or hosted data. `from` and exclusive `to` are required (ISO 8601 UTC or epoch milliseconds). The tool uses whole closed minutes inside the requested window (maximum **90 days**). Archive flow and events are used before the live retention boundary; the recorder owns the retained range. Set `instrument` for one market, `instruments` for up to 48, or omit both for all locally held BTC markets. Duplicate IDs count once. `top` defaults to 10 and accepts 1–20. `include_walls` defaults to `true`; set it to `false` to skip the depth scan. Summaries longer than seven days skip walls and give the reason.

Example `tools/call` parameters (choose a window inside your recording):

```json
{
  "name": "rtb_session_summary",
  "arguments": {
    "from": "2026-12-04T10:00Z",
    "to": "2026-12-04T11:00Z",
    "instruments": ["binance:BTCUSDT", "bybit:BTCUSDT"],
    "top": 5,
    "include_walls": false
  }
}
```

- **Price:** `open`, `high`, `low`, `close`, percent change, and the first and last observed minute from one market. The tool prefers local 1-minute candles and checks Binance BTCUSDT perpetual first when selected. If the requested window includes archived marks, it uses those and later recorded flow marks of the same market. Otherwise it prefers local candles and falls back to local flow minute marks. A mark is the volume-weighted price of that minute’s last traded second; fallback OHLC uses first, highest, lowest and last **marks**, not trade extrema. It identifies the source and never stitches markets together.
- **Flow:** Total and per-venue market buy USD, sell USD, delta, observed minute-close cumulative delta min/max/close, and share of observed volume in percent. `flow.columns` names the totals’ fields; `flow.byVenue` adds the venue name in the first position. Paths start from zero and add only available observations; missing minutes are not samples. Cross-venue extrema are from the combined minute closes, not the sum of individual extrema. Fields are `null` when there is no observation; volume share is `null` with no positive volume.
- **Divergence:** `price_up_delta_down` or `price_down_delta_up` when the observed price change and recorded delta have opposite signs. This needs at least two price minutes. It is not a trading signal or a claim about missing data; inspect coverage before drawing conclusions.
- **Events:** `prints` lists the largest stored market orders (recorder floor $25,000 on BTC). `liquidations` gives total observed `longUsd` and `shortUsd`, per-venue rows `[venue, longUsd, shortUsd]`, and the largest reported events. `null` means a side has no observed event, not zero liquidations. `absorptions` lists the strongest retained groups by peak credited USD. The result names the event columns; the absorption side is the taker’s side, while the liquidation side is the position closed. Totals and ranking use the selected instruments. Events are ordered by size; if a read reaches the recorder’s cap even after splitting to minutes, its section says `capped` and totals are lower bounds.
- **Profile and walls:** The profile reuses `rtb_volume_profile` for POC, VAH and VAL on its default grid and 70% value area. Walls reuse `rtb_book_walls` for the top five from selected instruments with local depth. `wallStep` gives the grid and `omittedWalls` reports additional walls. If skipped, the wall fields and `coverage.depth` are `null`.

`archivedOpenInterest`, when present, reports the first and last observed closes and number of native bars at the finest retained interval per instrument; it does not join venues or imply continuous observations. Coverage and resolution are listed under the `oi` source metric.

`coverage` is separate for price, flow, prints, liquidations, absorption, footprint, and depth. `recordedMinutes` counts minutes with an observation from at least one source in that section; `completeMinutes` counts minutes with observations for every applicable instrument, not continuous event-feed uptime. `minutesByInstrument` follows the top-level `instruments` order (`null` means not applicable to that section). Gaps are UTC `[start, end)` intervals lacking the section’s observation on at least one applicable source; a gap list may omit intervals, counted in `omittedGaps`. Flow and footprint count actual rows, price counts actual candles or marks, and absorption counts settled minute records; its recording floors and capped groups are reported. Prints use trade-listener coverage as a proxy, not a separate print-feed record. Liquidation coverage counts minutes with stored events only; it cannot tell quiet from missing. `reporting` names known reporters and identifies Binance’s throttling. If the combined answer exceeds the MCP size budget, lower-ranked events and some gap intervals may be left out (`truncatedForSize`). No missing trades, liquidations, or price points are filled in.

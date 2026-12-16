# RTB local MCP tools

## `rtb_volume_profile`

A free, read-only BTC volume profile from the local footprint recorder. It reads only locally held footprint minutes, including those in `depth-v2.sqlite`. It needs no membership, uses no hosted service, and is available through the existing loopback-only MCP endpoint.

| Argument | Meaning |
| --- | --- |
| `from`, `to` | Required start and exclusive end, as ISO 8601 UTC strings or epoch milliseconds. Only whole closed minutes inside the requested window and the recorder’s **7-day** retention are queried. |
| `instrument` or `instruments` | One recorded market ID, or a list of up to 48. Use the same ID format as `get_coverage`. With neither argument, the tool uses the locally held BTC spot and perpetual footprint markets. Duplicate IDs count once. Unrecorded IDs are rejected. |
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

Rows descend by bucket midpoint. Each stored price cell is assigned as a whole by its midpoint; a common grid is not finer than the underlying footprints. The tool may widen the grid to stay within 300 price buckets and the MCP answer budget. `merged` indicates widening; no volume is dropped. All volumes are taker USD and delta is buy minus sell. For several instruments, `byVenue` lists `[venue, buy, sell, delta]`. The POC is the busiest bucket’s midpoint. The value area expands from it toward the larger adjacent volume (both sides on ties); VAL and VAH are the outer edges. With no volume, the three levels are `null`.

`from` and `to` describe the aligned window queried, not a claim that the whole window was recorded. `clipped` indicates alignment or retention changed a boundary. Coverage counts whole minutes requested, queried, held by at least one selected instrument, and held by every selected instrument, respectively. `gaps` lists up to 32 UTC intervals `[start, end)` where at least one selected footprint is missing. `omittedGaps` counts additional intervals; use a shorter request to see them. A minute without footprint rows is not evidence that no trades occurred. No missing volume is estimated or filled in.

## `rtb_book_walls`

Finds large BTC bid and ask buckets in the local `depth_columns` recording. It is read-only and uses no membership or hosted data. Each column is a one-minute mean of available book samples, normally taken every 5 seconds. A wall is a run of consecutive qualifying **minute buckets**, not a tracked order. A changing set of usable markets starts a new run rather than turning a disappearing feed into a pulled wall.

| Argument | Meaning |
| --- | --- |
| `from`, `to` | Required ISO 8601 UTC strings or epoch milliseconds. Only whole closed minutes inside the requested window and the **7-day** retention are queried. |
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

Each wall returns the bucket midpoint (`price`), `side`, `peakUsd`, `averageUsd`, UTC `firstSeen` and `lastSeen` minute starts, `lifetimeMinutes` (number of qualifying minutes including both endpoints), contributing `venues`, and absolute `firstDistancePct` and `lastDistancePct`. Native depth bins are assigned by their midpoints to the widest selected grid, `step`. The average weights each qualifying minute equally. `minUsd: null` indicates the automatic threshold.

**How to read `outcome` and `evidence`:**

- `still_resting` / `last_queried_minute`: The bucket still qualified in the final queried minute with a usable book from every selected market. This does not show presence at the exact end timestamp.
- To infer a disappearance outcome, both the last qualifying minute and the following minute must have fully sampled usable books from every selected market. The bucket must remain within the price band and each last-minute contributor’s far recorded reach, and its combined displayed USD must fall by at least half and stop qualifying.
- `absorbed/filled`: Under those conditions, a contributor’s own USD fell by at least half and recorded trades hit the bucket on the taking side (sells into bids, buys into asks) in the two transition minutes. A matching local absorption group whose first fill is in those minutes is also positive evidence. The `evidence` field distinguishes `matching_taker_trade` from `matching_absorption_group`. Neither establishes how much of the wall filled or whether all contributors filled.
- `pulled` / `no_recorded_touch`: The transition met the depth checks; both book references on each contributor remained on the away side at both observations, each contributor had uninterrupted recorded trade coverage across both minutes, and no known trade or returned absorption group reached or crossed the bucket. This is consistent with a pull, not a confirmed cancellation.
- `unclear`: A missing market or unusable book (`depth_gap`), incomplete sampling, the bucket leaving recorded reach or the configured band, too small a drop, missing trade coverage, or possible price contact without matching fill evidence. A missing absorption group is never evidence by itself.

Coverage separates minutes requested and queried from minutes with any depth (`recordedMinutes`), depth on all selected markets (`completeMinutes`), at least one usable two-sided book (`usableMinutes`), and usable books with all 12 samples per selected market (`fullySampledMinutes`). `byInstrument` lists `[id, minuteCount]`. `gaps` gives up to 32 UTC intervals `[start, end)` without usable depth for the full selection; `omittedGaps` counts additional intervals. Minutes with some usable books can show observed walls, but the tool does not infer a removal across a gap in the full selection. Use a smaller range or select fewer markets to inspect gaps in detail.

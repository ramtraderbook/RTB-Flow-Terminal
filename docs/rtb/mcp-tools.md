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

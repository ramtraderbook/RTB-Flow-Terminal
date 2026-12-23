# Footprint in RTB Flow Terminal

## Per-candle point of control and value area

The Footprint panel has two switches under **Candle levels**, both off by default:

- **Point of control per candle** outlines each candle's busiest row in the palette's profile (POC) colour.
- **Value area per candle** draws a quiet bracket at the candle's left edge from VAL to VAH, in the same neutral colour.

They are read from the rows the footprint already holds, at the row step those rows are grouped at now. The value-area walk and its 70 % share reuse `src/shared/profile.ts` (`valueArea`); it is made to start at the legacy POC row (the first row with the largest sold + bought, as `footprint/marks.ts` and `pocOf` in `bar-stats.ts`) by reversing the dense volume rows when needed and adding a subnormal sentinel past the far end so the shared tie-break picks that row, without duplicating the walk. The POC is the busiest row's **middle price** (`low + step/2`), formatted with half-step decimals so it never rounds to a row edge; VAH and VAL are the top and bottom row edges. The result is cached in our own per-load cache (`value-cache.ts`), computed lazily and only when either switch is on: with both off there is no value work at load or paint.

### Honesty rules

- With automatic row grouping, zooming regroups the rows, so POC, VAH and VAL move with the grouping. The panel note says this; they are readings of the rows as displayed, not fixed levels.
- A candle still forming, recorded only in part (under 95 % of its minutes, the Bar stats "Recorded" rule), or from a source with no coverage metadata (`minutes` absent, even when closed) is unknown/approximate: its hover lines are prefixed with `≈`, and the drawn POC outline and value-area bracket are dashed.
- A bar whose traded range is too sparse for the shared profile range keeps its legacy POC (and POC hover line/outline) with no value area rather than suppressing the POC.
- The marks use neutral identity colours (the palette's POC colour), never the buy or sell colours: these are price levels, not sides.
- Both switches default to off and old saves/layouts read them as off, so the default footprint drawing is unchanged (guarded by `tests/rtb-footprint-defaults.test.mts`).
- Hovering a footprint row shows POC, VAH and VAL for its candle whenever either switch is on; the POC line uses the row middle's precision.

No new guide section is added; the Footprint `?` help text mentions the feature.

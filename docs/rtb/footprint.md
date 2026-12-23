# Footprint in RTB Flow Terminal

## Per-candle point of control and value area

The Footprint panel has two switches under **Candle levels**, both off by default:

- **Point of control per candle** outlines each candle's busiest row in the palette's profile (POC) colour.
- **Value area per candle** draws a quiet bracket at the candle's left edge from VAL to VAH, in the same neutral colour.

They are read from the rows the footprint already holds, at the row step those rows are grouped at now. The POC is the busiest row's **middle price** (`low + step/2`), formatted with half-step decimals so it never rounds to a row edge (with a fallback to the row's low–high text when an extreme step's precision cap would collapse it); VAH and VAL are the top and bottom row edges. The dense volume rows run from the lowest to the highest traded row with real empty rows inside as zero rows, and the 70 % value-area walk starts at the legacy POC row (the first row with the largest sold + bought, as `footprint/marks.ts` and `pocOf` in `bar-stats.ts`) and mirrors `shared/profile.ts`'s expansion rule. This is a deliberate, documented exception to "no duplicated calculation": `shared/profile.ts` exposes only `valueArea(volumes, share)` / `levelsOf(rows, step, share)` with no start-row parameter (and is not edited here); our walk is pinned to its result by tests wherever its POC row agrees. The result is cached in our own per-load cache (`value-cache.ts`), computed lazily and only when either switch is on: with both off there is no value work at load or paint.

### Honesty rules

- With automatic row grouping, zooming regroups the rows, so POC, VAH and VAL move with the grouping. The panel note says this; they are readings of the rows as displayed, not fixed levels.
- A candle still forming, a candle with any minute slot not recorded (fewer `minutes` than the minute starts in its interval — not a 95 % threshold), or a source with no coverage metadata (`minutes` absent, even when closed) is approximate: its hover lines are prefixed with `≈`, and the drawn POC outline and value-area bracket are dashed. A fully recorded closed candle at any timeframe (including one not a whole number of minutes) is exact.
- A bar whose traded range is too sparse for the shared profile range keeps its legacy POC (and POC hover line/outline) with no value area rather than suppressing the POC.
- The marks use neutral identity colours (the palette's POC colour), never the buy or sell colours: these are price levels, not sides.
- Both switches default to off and old saves/layouts read them as off, so the default footprint drawing is unchanged (guarded by `tests/rtb-footprint-defaults.test.mts`). The settings fields are optional additions over the untouched defaults literal.
- Hovering a footprint row shows POC, VAH and VAL for its candle whenever either switch is on; the POC line uses the row middle's precision.

The Guide's `footprint-levels` section (`src/rtb/guide/`, "A candle's point of control and value area") covers this feature; the Footprint `?` help text also mentions it.

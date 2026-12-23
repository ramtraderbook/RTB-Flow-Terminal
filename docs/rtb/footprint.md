# Footprint in RTB Flow Terminal

## Per-candle point of control and value area

The Footprint panel has two switches under **Candle levels**, both off by default:

- **Point of control per candle** outlines each candle's busiest row in the palette's profile (POC) colour.
- **Value area per candle** draws a quiet bracket at the candle's left edge from VAL to VAH, in the same neutral colour.

They are read from the rows the footprint already holds, at the row step those rows are grouped at now. The value-area walk and its 70 % share reuse `src/shared/profile.ts` (`levelsOf` / `valueArea`); the point of control keeps the footprint's existing rule (the first row with the largest sold + bought volume), so ties agree with `footprint/marks.ts` and `pocOf` in `bar-stats.ts` instead of the profile's tie-to-middle convention. The result is worked out once per load with the existing marks cache (`FootprintMarks`), never in the paint loop or on pointer moves.

### Honesty rules

- With automatic row grouping, zooming regroups the rows, so POC, VAH and VAL move with the grouping. The panel note says this; they are readings of the rows as displayed, not fixed levels.
- A candle still forming, or recorded only in part (under 95 % of its minutes, the Bar stats "Recorded" rule), is approximate: its hover lines are prefixed with `≈`, and the drawn value-area bracket is dashed.
- The marks use neutral identity colours (the palette's POC colour), never the buy or sell colours: these are price levels, not sides.
- Both switches default to off and old saves/layouts read them as off, so the default footprint drawing is unchanged (guarded by `tests/rtb-footprint-defaults.test.mts`).
- Hovering a footprint row shows POC, VAH and VAL for its candle whenever either switch is on.

No new guide section is added; the Footprint `?` help text mentions the feature.

# Footprint styles

The Footprint's **Style** row (in the **Cells** section of the panel, marked with `*`) chooses how each price row is drawn.
The original sold | bought bars stay the default and are still drawn by upstream's `paintFootprint`
(`src/app/panes/footprint.ts`, not modified). The three new styles are opt-in and live in our own table.

## The style table

`src/app/footprint/styles/index.ts` exports `FOOTPRINT_STYLES` (`{ id, labelKey, paint }[]`) and
`footprintPainter(settings)`. It returns our painter for a non-default style and `undefined` for the default (absent or
unknown `style`), so the seam in `src/app/panes/heat-pane.ts` calls one line:

```ts
(footprintPainter(fp) ?? paintFootprint)(ctx, this.#footprint, this.#lodFrame, state.timeframe, v, pw, ph, p, this.#trapMarks(), { marks, settings: fp, ...(replaying() ? { until: pageNow() } : {}) }); // RTB: footprint style
```

One import line names `footprintPainter`. Nothing else in `heat-pane.ts` changes, so with no `style` the call is
upstream's painter with identical arguments (S1/S3).

The setting is `FootprintSettings.style?: 'delta' | 'volume' | 'cells'`, an optional additive field read field by field
in `readFootprint` (`src/app/footprint/settings.ts`). An old save or layout without it, or with an unknown value, reads
as the original bars; a valid value travels in layouts like the other footprint settings.

## Styles

| id | Panel label | Draws | Numbers (Text mode) | Leaves out |
| --- | --- | --- | --- | --- |
| *(absent)* | Bars · sold × bought | Upstream's bar per row by total volume in the leading side's colour, with the two-number layout. | Sold × bought, Delta, Total or None, as upstream. | Nothing: default drawing is untouched. |
| `delta` | Delta profile | One signed bar per row from the column's centre line; right in the buy colour when bought > sold, left in the sell colour when sold > bought; length by `barFraction` of `\|delta\|` against the largest `\|delta\|` row in view; a tied/zero row draws no bar. A faint muted centre line spans the candle's rows. | Signed delta (`+` / `-` sign and `rowText`), in side colours or neutral per **Number colours**; every choice except **None** prints the signed delta. | Bar intensity, diagonal imbalance outlines, trap marks, venue badges and pieces, and the sold / bought halves. |
| `volume` | Volume profile per candle | One bar per row from the column's left edge, length by `barFraction` of total volume against the busiest row in view, split into sold share then bought share in the sell and buy colours at the chosen **Bar intensity**. The candle's point-of-control row is outlined in the profile colour (`p.poc`, neutral). | Neutral ink: row total (`split` and `total`), or signed delta when **Numbers** is **Delta**; **None** prints nothing. | Diagonal imbalance outlines, trap marks, venue badges and pieces. |
| `cells` | Cells by intensity | One full-width cell per row in the leading side's colour (`imbalance()` 1.15× rule; `p.muted` grey when balanced), opacity from total volume against the busiest row in view on a square-root ramp. The point-of-control cell is outlined in the profile colour. Drawn as split halves only in the sense that diagonal outlines/traps appear when **Numbers** is **Sold × bought**. | Neutral ink with the background contour: `split` → sold \| bought; `delta` → signed delta; `total` → total; `none` → none. | Venue badges and pieces; **Bar width**, **Bar intensity** and **Number colours** are ignored. Diagonal imbalance outlines and trap marks are drawn only in `split` mode (the two-number layout keeps fixed halves); in `delta`/`total`/`none` there are no halves and they are omitted. |

All three styles use the same row geometry as upstream (`footprintLayout`, `view.yOf(low + step)`, `h = max(1, rowPx - 1)`,
the 1 px gap), the same visibility gates (`barAlpha <= 0.005` draws nothing), the same replay cut (`until`), the same
number LOD (`sellBuyAlpha`), the same units (`inCoins()` and `barCoins`, formatted through `rowText`, matching upstream
dollars or coins), and no blur or shadow. Fills are batched per colour; numbers are written after the fills with a
2.5 px background-tone contour (`footprint/ink.ts` `numberContour`/`footprintText`). Because row geometry is upstream's,
the hover hit test (`rowCellAt`, independent of the painter), our POC block/line and bracket (`candle-draw.ts`), and
upstream diagonal outlines stay aligned.

Delta and volume profiles have no fixed sold | bought halves, so diagonal imbalance outlines, trap marks and venue
badges/pieces are omitted there: an outline would mark no half and a badge would cover the layout. Cells keeps the
two-number split, so in `split` mode it draws the diagonal outlines (left half sells, right half buys) and reports trap
marks exactly when needed; venue badges/pieces are still omitted.

Numbers never leave their candle column or overlap another column: delta places its number on the opposite side of the
centre line from the bar and skips it when the half-column is too narrow; volume places it after the bar end (or before
it if that does not fit) inside the column; cells uses fixed halves in `split` and the centre otherwise, skipping a
number that would not fit.

### Cells intensity ramp

`cellAlpha(share)` in `styles/cells.ts` is `CELL_FLOOR + (CELL_CEILING - CELL_FLOOR) * sqrt(share)` for `share =
total / busiest` in `(0, 1]`, and `0` for no volume:

- `CELL_FLOOR = 0.18` — quiet rows keep visible texture instead of vanishing against the map.
- `CELL_CEILING = 0.86` — only the busiest row reaches the top, and the remaining headroom keeps ratios readable and
  avoids cells looking clipped or saturated (the signal-channel rule: a few cells pop, the rest keep texture).
- Measured on the mockup's 12-row candle volumes: 8.3 % of rows are at ≥ 90 % ramp strength (one row, the busiest) and
  0 % are at ≤ 10 % strength; on a 20-row geometric decay (ratio 0.7): 5 % at ≥ 90 % strength and 35 % at ≤ 10 % ramp
  strength, but all of those still paint at ≥ floor opacity so they keep texture (minimum alpha 0.18, maximum 0.86).
  The test pins these numbers (`tests/rtb-footprint-style.test.mts`).

Numbers in every style use the page's units exactly as upstream prints them: dollars as `rowText` (`volText`) or coins as
`rowText` over `barCoins` (the row's dollars over its middle price), and the delta sign follows upstream (`+` / `-`).
The column geometry is always laid out from the row dollars, so the picture does not change with the unit setting.

## Adding a style

1. Add `src/app/footprint/styles/<id>.ts` exporting a `FootprintPainter` with the same parameter list as
   `paintFootprint` (use `styleFrame` and the helpers in `styles/shared.ts` for geometry, fade gates, row units, batched
   fills and contoured numbers).
2. Add `'<id>'` to `FootprintStyle` in `src/app/footprint/settings.ts` (already `readStyle`-validated) and one entry to
   `FOOTPRINT_STYLES` in `styles/index.ts` with `labelKey: t('…')` and `paint`; the panel options come from the table.
3. Add the new label and note to all eleven `src/rtb/i18n/*.json` overlays, the style note in
   `src/app/footprint/style-panel.ts`, and a line in `docs/rtb/footprint-styles.md` and the `footprint-styles` guide
   section (`src/rtb/guide/sections.ts` + eleven guide overlays).
4. Add painter tests (colours, width law, numbers, geometry, replay, units, overlaps, cost) in
   `tests/rtb-footprint-style*.test.mts`.

## Known limits and design notes

- The new styles omit venue pieces/badges; the row popup still lists each market's part (it reads `rowCellAt`, not the
  painter).
- Delta and volume styles omit diagonal imbalance outlines and trap marks by design (no fixed halves).
- Approved mockup: `D:/RTB-Flow-Terminal/design/footprint-pro/10-styles.html` (dark and daylight, phone and desktop
  crops), kept outside the repository as a visual reference.
- Cost (Node, no-op canvas, median of repeats, 1,000 / 5,000 rows in view): reported in the task verification; the
  styles use shared batched fills and must stay within about twice upstream's painter cost.

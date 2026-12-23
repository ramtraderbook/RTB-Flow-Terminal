// RTB: RTB-owned guide sections and their insertion into upstream's guide list.
// Texts stay in English here; their translations live in ./i18n/<code>.json.
import type { Section } from '../../app/guide/content.ts';

/** Upstream section our sections follow; when it is renamed or removed they fall back to the end. */
export const RTB_GUIDE_ANCHOR = 'footprint';

export const RTB_SECTIONS: readonly Section[] = [
  {
    id: 'footprint-levels', title: 'A candle\'s point of control and value area',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, two switches under **Candle levels** add two readings to every candle of the footprint. **Point of control per candle** marks each candle\'s busiest row with a block beside the candle, on its left, at the height of that row, and a thin line under that row; the point of control is the middle of that row\'s price range. **Value area per candle** brackets the rows that hold about 70% of its volume around that row, from VAL at the bottom to VAH at the top. **Candle levels colour** sets the colour of the block, the line and the bracket, the profile colour until you choose another. Both are off at first.' },
      { t: 'p', text: 'The asterisk (*) marks controls added by RTB Flow Terminal: they are not part of the original page.' },
      { t: 'p', text: 'Both are read from the rows as the footprint groups them now. With automatic grouping, zooming regroups the rows, so the point of control and the edges of the value area move with them: they are levels of the rows on screen, not fixed prices.' },
      { t: 'p', text: 'A candle\'s levels are marked ≈ in its hover figures, its value-area bracket is dashed, its point-of-control block is hollow and its line is dashed, while the candle is still forming or has only just ended, when some minute of it has no trade recorded on any of the markets counted, or when its coverage is not known. With several markets added together, a market that was not recorded while the others traded is not detected, so the lack of ≈ is not proof that every market was recorded for every minute.' },
      { t: 'p', text: 'Their marks are in a neutral colour, never in the buy or sell colour: they are price levels, not sides.' },
      { t: 'p', text: 'The Bar stats settings key also has a Footprint preset beside Default, Order flow, All and None. One press shows volume, delta, point of control, how far it moved and where it sat in each candle\'s range, plus imbalance and stacked-imbalance counts; Back to my rows restores the rows you had during the same visit. Those readings use the footprint\'s price rows, so Bar stats loads them even when the Footprint is off; with it on they are the rows already drawn. The default rows and every saved page are unchanged. Beside it, Buy / sell detail shows ten rows: buy and sell volume, total volume, delta and delta %, buy and sell trade counts, liquidations, net liquidations and open-interest change.' },
    ],
  },
  {
    id: 'footprint-grouping', title: 'A fixed price grouping for the footprint',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, **Price grouping** chooses the price step of the footprint\'s rows: **Auto**, the default, or a fixed size, shown as the price size it covers for the coin on screen. Auto regroups the rows as you zoom so they stay readable, which also changes which rows stand out; a fixed size keeps the same price rows at every zoom, so imbalances, zones, candle levels and the Bar stats rows are read on one grouping. A fixed choice is kept as a multiple of the coin\'s fine grid step, so a layout applied to another coin uses the same multiple there.' },
      { t: 'p', text: 'A fixed size that would draw rows under a few pixels tall, or too many rows in view, falls back to automatic grouping: the map says so once and the panel notes it while it lasts. The printed numbers leave on their own when rows get short.' },
      { t: 'p', text: 'Older history may have been recorded on coarser rows; a finer grouping then spreads that volume over its rows, which is an estimate, not a measurement. Changing the grouping reloads the footprint.' },
    ],
  },
  {
    id: 'footprint-styles', title: 'Footprint styles',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, **Style** chooses how each price row is drawn: **Bars · sold × bought**, the default, keeps the original two-number drawing; **Delta profile**, **Volume profile per candle** and **Cells by intensity** redraw the same rows and keep the same row heights, point-of-control block, row line, value-area bracket and row hover totals. The choice is saved with the page and travels in layouts; every old save and layout reads the original bars.' },
      { t: 'p', text: '**Delta profile** draws one signed bar per row from the column\'s centre line: right in the buy colour when the row bought more at market, left in the sell colour when it sold more, with length by Bar width against the largest net row in view, and prints the signed delta (side colours or neutral per Number colours). **Volume profile per candle** draws one bar per row from the column\'s left edge, split into the sold share then the bought share in the sell and buy colours at Bar intensity, length by total volume against the busiest row in view, and prints the row total (or delta when Numbers is Delta) in neutral ink; its point-of-control row is outlined in the profile colour.' },
      { t: 'p', text: '**Cells by intensity** fills one full-width cell per row in the leading side\'s colour (grey when balanced), with strength from total volume against the busiest row in view on a square-root ramp (a floor so quiet rows keep texture, a ceiling below full so a few cells pop without clipping); the number inside follows Numbers: sold | bought (split), delta, total or none, in neutral ink with a background contour.' },
      { t: 'p', text: 'All three keep the same row heights and 1 px gap as the original bars, so the row hover, hover totals, point-of-control block and row line, value-area bracket, grouping, replay cut and approximate forms stay aligned. Delta profile and Volume profile leave out diagonal imbalance outlines, trap marks and venue badges because they have no fixed sold / bought halves; Cells draws the outlines and traps only with Numbers on Sold × bought, and all three leave out venue badges and venue pieces. The original bars stay the default and the panel\'s note under Style says what the chosen style leaves out.' },
    ],
  },
];

function insertRtbSections(sections: Section[]): void {
  const found = sections.findIndex(section => section.id === RTB_GUIDE_ANCHOR);
  sections.splice(found >= 0 ? found + 1 : sections.length, 0, ...RTB_SECTIONS);
}

/** Return a copy with the RTB sections right after the anchor section, or at the end when the anchor id is gone. */
export function withRtbGuideSections(upstream: readonly Section[]): Section[] {
  const out = [...upstream];
  insertRtbSections(out);
  return out;
}

/** Join the RTB sections into the module's own section array in place, once, after its literal is created. */
export function joinRtbGuideSections(sections: readonly Section[]): readonly Section[] {
  insertRtbSections(sections as Section[]);
  return sections;
}

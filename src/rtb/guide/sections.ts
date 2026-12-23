// RTB: RTB-owned guide sections and their insertion into upstream's guide list.
// Texts stay in English here; their translations live in ./i18n/<code>.json.
import type { Section } from '../../app/guide/content.ts';

/** Upstream section our sections follow; when it is renamed or removed they fall back to the end. */
export const RTB_GUIDE_ANCHOR = 'footprint';

export const RTB_SECTIONS: readonly Section[] = [
  {
    id: 'footprint-levels', title: 'A candle\'s point of control and value area',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, two switches under **Candle levels** add two readings to every candle of the footprint. **Point of control per candle** outlines each candle\'s busiest row, the price where it traded the most; **Value area per candle** brackets the rows that hold about 70% of its volume around that row, from **VAL** at the bottom to **VAH** at the top. Both are off at first.' },
      { t: 'p', text: 'Both are read from the rows as the footprint groups them now. With automatic grouping, zooming regroups the rows, so the point of control and the edges of the value area move with them: they are levels of the rows on screen, not fixed prices.' },
      { t: 'p', text: 'A candle still forming, recorded only in part, or whose coverage is not known is marked ≈ in its hover figures, and its value-area bracket is dashed.' },
      { t: 'p', text: 'Their marks are in a neutral colour, never in the buy or sell colour: they are price levels, not sides.' },
    ],
  },
];

/**
 * Insert the RTB sections right after the anchor section, or at the end when the anchor id is gone.
 * Upstream's array and section objects are never changed.
 */
export function withRtbGuideSections(upstream: readonly Section[]): Section[] {
  const out = [...upstream];
  const found = out.findIndex(section => section.id === RTB_GUIDE_ANCHOR);
  out.splice(found >= 0 ? found + 1 : out.length, 0, ...RTB_SECTIONS);
  return out;
}

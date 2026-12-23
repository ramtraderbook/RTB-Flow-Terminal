// RTB: RTB-owned guide sections and their insertion into upstream's guide list.
// Texts stay in English here; their translations live in ./i18n/<code>.json.
import type { Section } from '../../app/guide/content.ts';

/** Upstream section our sections follow; when it is renamed or removed they fall back to the end. */
export const RTB_GUIDE_ANCHOR = 'footprint';

export const RTB_SECTIONS: readonly Section[] = [
  {
    id: 'footprint-levels', title: 'A candle\'s point of control and value area',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, two switches under **Candle levels** add two readings to every candle of the footprint. **Point of control per candle** marks each candle\'s busiest row, at the middle of that row\'s price range. Where the sold and bought numbers are printed, it marks both ends of the row outside the two numbers, never around one side alone; otherwise it outlines the row. **Value area per candle** brackets the rows that hold about 70% of its volume around that row, from VAL at the bottom to VAH at the top. Both are off at first.' },
      { t: 'p', text: 'Both are read from the rows as the footprint groups them now. With automatic grouping, zooming regroups the rows, so the point of control and the edges of the value area move with them: they are levels of the rows on screen, not fixed prices.' },
      { t: 'p', text: 'A candle\'s levels are marked ≈ in its hover figures, its value-area bracket is dashed and its point-of-control mark is broken or dashed, while the candle is still forming or has only just ended, when some minute of it has no trade recorded on any of the markets counted, or when its coverage is not known. With several markets added together, a market that was not recorded while the others traded is not detected, so the lack of ≈ is not proof that every market was recorded for every minute.' },
      { t: 'p', text: 'Their marks are in a neutral colour, never in the buy or sell colour: they are price levels, not sides.' },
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

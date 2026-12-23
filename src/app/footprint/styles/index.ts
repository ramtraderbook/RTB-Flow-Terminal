// RTB: the footprint style table (S6). One file per style; the default bars stay upstream's `paintFootprint`.
import { t } from '../../i18n.ts';
import type { FootprintSettings } from '../settings.ts';
import type { FootprintPainter } from './shared.ts';
import { paintDeltaProfile } from './delta-profile.ts';
import { paintVolumeProfile } from './volume-profile.ts';
import { paintCells } from './cells.ts';

export type FootprintStyleId = 'delta' | 'volume' | 'cells';

export interface FootprintStyle {
  id: FootprintStyleId;
  /** The English label key through t() (so the language packs carry it); the panel shows it star-marked. */
  labelKey: string;
  paint: FootprintPainter;
}

/** Our style table: the default bars are absent from it (`footprintPainter` returns undefined for them). */
export const FOOTPRINT_STYLES: readonly FootprintStyle[] = Object.freeze([
  { id: 'delta', labelKey: t('Delta profile'), paint: paintDeltaProfile },
  { id: 'volume', labelKey: t('Volume profile per candle'), paint: paintVolumeProfile },
  { id: 'cells', labelKey: t('Cells by intensity'), paint: paintCells },
]);

/** Our painter for a non-default style, or undefined so upstream's painter runs untouched. */
export function footprintPainter(settings: Pick<FootprintSettings, 'style'>): FootprintPainter | undefined {
  const entry = FOOTPRINT_STYLES.find(style => style.id === settings.style);
  return entry?.paint;
}

export { paintDeltaProfile, paintVolumeProfile, paintCells };

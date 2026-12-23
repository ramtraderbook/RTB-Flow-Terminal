// RTB: the Footprint panel's per-candle POC / value area rows, kept in our own file so panel.ts gets one marked call.
import { heading, note, switchRow } from '../ui.ts';
import { t } from '../i18n.ts';
import type { FootprintSettings } from './settings.ts';
import { ours } from '../../rtb/ui/ours.ts'; // RTB: mark fork-added control labels

export function candleLevelRows(fp: FootprintSettings, set: (change: Partial<FootprintSettings>) => void): HTMLElement[] {
  return [
    heading(ours(t('Candle levels'))),
    switchRow(ours(t('Point of control per candle')), t('A notch left of the candle at its busiest row\'s height, in the profile colour; hollow when the candle is approximate.'), fp.candlePoc === true, candlePoc => set({ candlePoc })),
    switchRow(ours(t('Value area per candle')), t('A bracket left of the candle from VAL to VAH, in the profile colour; dashed when the candle is approximate.'), fp.candleValue === true, candleValue => set({ candleValue })),
    note(t('Read from the rows as they are grouped now: with automatic grouping, zooming regroups the rows and the levels move with them. A candle is marked ≈ while forming or settling (two minutes past its close), when a minute has no trade recorded on any of the markets counted, or when its coverage is not known; no ≈ does not prove every market was recorded for every minute.')),
  ];
}

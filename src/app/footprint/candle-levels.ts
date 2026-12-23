// RTB: the Footprint panel's per-candle POC / value area rows, kept in our own file so panel.ts gets one marked call.
import { heading, note, switchRow } from '../ui.ts';
import { t } from '../i18n.ts';
import type { FootprintSettings } from './settings.ts';

export function candleLevelRows(fp: FootprintSettings, set: (change: Partial<FootprintSettings>) => void): HTMLElement[] {
  return [
    heading(t('Candle levels')),
    switchRow(t('Point of control per candle'), t('Outline the busiest row of each candle, in the profile colour.'), fp.candlePoc === true, candlePoc => set({ candlePoc })),
    switchRow(t('Value area per candle'), t('Bracket the rows that hold 70% of each candle\'s volume around its point of control.'), fp.candleValue === true, candleValue => set({ candleValue })),
    note(t('Read from the rows as they are grouped now: with automatic grouping, zooming regroups the rows and the levels move with them. A candle still forming, recorded only in part, or from a source that does not report coverage is marked ≈ in its hover figures.')),
  ];
}

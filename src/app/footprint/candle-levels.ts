// RTB: the Footprint panel's per-candle POC / value area rows, kept in our own file so panel.ts gets one marked call.
import { heading, note, switchRow } from '../ui.ts';
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { paletteOf, type Palette } from '../theme.ts';
import { lineSwatch } from '../anchors/controls.ts';
import type { FootprintSettings } from './settings.ts';
import { levelColorWarnings, readLevelColor } from './candle-colour.ts';
import { ours } from '../../rtb/ui/ours.ts'; // RTB: mark fork-added control labels

/** The page's current palette, for the quiet contrast / near-side notes when a panel is built without one (the store's theme id lives on the root). */
function pagePalette(fallback?: Palette): Palette {
  if (fallback) return fallback;
  const root = typeof document === 'undefined' ? undefined : document.documentElement;
  return paletteOf(root?.dataset.themeId);
}

export function candleLevelRows(fp: FootprintSettings, set: (change: Partial<FootprintSettings>) => void, palette?: Palette): HTMLElement[] {
  const p = pagePalette(palette), chosen = readLevelColor(fp.levelColor), shown = chosen ?? p.poc;
  const swatch = lineSwatch(shown, true, t('Candle levels'), color => set({ levelColor: color ?? undefined }), () => undefined, 'footprint-level-colour');
  const sideNote = el('p', { class: 'panel-note', hidden: true });
  const contrastNote = el('p', { class: 'panel-note', hidden: true });
  const updateNotes = (value: string | null): void => {
    const color = value === null ? chosen : readLevelColor(value) ?? chosen;
    const warnings = levelColorWarnings(color, p);
    sideNote.hidden = warnings.side === null;
    if (warnings.side) sideNote.textContent = t('Close to the {side} colour: these marks may read as a side.', { side: t(warnings.side === 'buy' ? 'buy' : 'sell') });
    contrastNote.hidden = !warnings.lowContrast;
    if (warnings.lowContrast) contrastNote.textContent = t('{line}: this colour is hard to see on this theme.', { line: t('Candle levels colour') });
  };
  swatch.swatch.addEventListener('input', () => updateNotes(swatch.swatch.value));
  swatch.swatch.addEventListener('change', () => updateNotes(swatch.swatch.value));
  swatch.reset?.addEventListener('click', () => updateNotes(null));
  updateNotes(null);
  const colourRow = el('div', { class: 'field color-field footprint-color' },
    el('span', { class: 'label' }, el('span', { class: 'name', textContent: ours(t('Candle levels colour')) }), el('span', { class: 'desc', textContent: t('The value-area bracket, the point-of-control block and the line under its row. The theme\'s profile colour until you choose another.') })),
    el('span', { class: 'swatch-pair' }, ...(swatch.reset ? [swatch.reset] : []), swatch.swatch));
  return [
    heading(ours(t('Candle levels'))),
    switchRow(ours(t('Point of control per candle')), t('A block left of the candle at its busiest row\'s height and a thin line under that row, in the candle-levels colour; hollow block and dashed line when the candle is approximate.'), fp.candlePoc === true, candlePoc => set({ candlePoc })),
    switchRow(ours(t('Value area per candle')), t('A bracket left of the candle from VAL to VAH, in the candle-levels colour; dashed when the candle is approximate.'), fp.candleValue === true, candleValue => set({ candleValue })),
    colourRow, sideNote, contrastNote,
    note(t('Read from the rows as they are grouped now: with automatic grouping, zooming regroups the rows and the levels move with them. A candle is marked ≈ while forming or settling (two minutes past its close), when a minute has no trade recorded on any of the markets counted, or when its coverage is not known; no ≈ does not prove every market was recorded for every minute.')),
  ];
}

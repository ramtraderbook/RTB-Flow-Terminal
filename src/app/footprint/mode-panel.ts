// RTB: the Footprint panel's Footprint mode section (S8, S14).
import { el } from '../dom.ts';
import { button, heading, note, selectRow, switchRow } from '../ui.ts';
import { t, tn } from '../i18n.ts';
import { ours } from '../../rtb/ui/ours.ts';
import { getFootprintModeState, setFootprintModeSettings, toggleFootprintMode } from '../../rtb/mode/footprint-mode-runtime.ts';

export function footprintModeRows(): HTMLElement[] {
  const mode = getFootprintModeState(), active = mode.active;
  const toggle = el('div', { class: 'layout-tools' }, button(
    ours(active ? t('Leave footprint mode') : t('Enter footprint mode')),
    () => toggleFootprintMode(),
    active ? t('Leave') : t('The map fitted to readable footprint candles on both axes, with the statistics under the chart.'),
    active ? 'on' : '',
  ));
  const candleOptions: [string, string][] = [
    ['auto', ours(t('Auto'))],
    ...([2, 3, 5, 8] as const).map((n): [string, string] => [String(n), ours(tn(n, '{n} candle', '{n} candles'))]),
  ];
  return [
    heading(ours(t('Footprint mode'))),
    toggle,
    selectRow(
      ours(t('Heat behind')),
      t('How much of the heatmap stays visible behind the footprint while the mode is active.'),
      [['off', ours(t('Off'))], ['faint', ours(t('Faint'))], ['normal', ours(t('Normal'))]],
      mode.heatBehind,
      v => setFootprintModeSettings({ heatBehind: v === 'off' || v === 'normal' ? v : 'faint' }),
    ),
    selectRow(
      ours(t('Candles across')),
      t('How many candles fit on screen when the mode starts. Auto fits as many as print numbers, at least two.'),
      candleOptions,
      String(mode.candles),
      v => setFootprintModeSettings({ candles: v === '2' || v === '3' || v === '5' || v === '8' ? Number(v) as 2 | 3 | 5 | 8 : 'auto' }),
    ),
    switchRow(
      ours(t('Show statistics under the candles')),
      t('Show the Bar stats table under the candles while in the mode, with the rows kept for the mode.'),
      mode.showStats,
      showStats => setFootprintModeSettings({ showStats }),
    ),
    note(t('Zoom stays free in the mode. Leaving restores the zoom and price axis, the heatmap, the Footprint switch and the Bar stats rows you had.')),
    note(t('Applying a layout leaves the mode so the layout stands; saving a layout while in the mode records the mode\'s panels and rows, not those you had outside.')),
  ];
}

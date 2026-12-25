// RTB: the Footprint panel's Footprint mode section (S8, S14).
import { el } from '../dom.ts';
import { button, heading, note, selectRow, switchRow } from '../ui.ts';
import { t, tc, tn } from '../i18n.ts';
import { ours } from '../../rtb/ui/ours.ts';
import { getFootprintModeState, setFootprintModeSettings, toggleFootprintMode } from '../../rtb/mode/footprint-mode-runtime.ts';

export function footprintModeRows(): HTMLElement[] {
  const mode = getFootprintModeState(), active = mode.active;
  const headingEl = heading(ours(t('Footprint mode'))); headingEl.dataset.tip = t('Footprint mode: the footprint first, the heat map faint behind');
  const toggle = el('div', { class: 'layout-tools' }, button(
    ours(active ? t('Leave footprint mode') : t('Enter footprint mode')),
    () => toggleFootprintMode(),
    active ? tc('Leave', 'footprint mode') : t('The map fitted to readable footprint candles on both axes, with the statistics under the chart.'),
    active ? 'on' : '',
  ));
  const candleOptions: [string, string][] = [
    ['auto', t('Auto')],
    ...([2, 3, 5, 8] as const).map((n): [string, string] => [String(n), tn(n, '{n} candle', '{n} candles')]),
  ];
  return [
    headingEl,
    toggle,
    selectRow(
      ours(t('Heat behind')),
      t('How much of the heatmap stays visible behind the footprint while the mode is active.'),
      [['off', t('Off')], ['faint', t('Faint')], ['soft', t('Soft')], ['medium', tc('Medium', 'footprint strength')]],
      mode.heatBehind,
      v => setFootprintModeSettings({ heatBehind: v === 'off' || v === 'faint' || v === 'medium' ? v : 'soft' }),
    ),
    selectRow(
      ours(t('Candles across')),
      t('How many candles fit on screen when the mode starts. Auto fits as many as print numbers, at least one.'),
      candleOptions,
      String(mode.candles),
      v => setFootprintModeSettings({ candles: v === '2' || v === '3' || v === '5' || v === '8' ? Number(v) as 2 | 3 | 5 | 8 : 'auto' }),
    ),
    switchRow(
      ours(t('Candle levels in the mode')),
      t('Turn the two candle-level switches on while in the mode (point of control and value area per candle); off turns them off. Leaving restores the candle-level switches you had.'),
      mode.candleLevels,
      candleLevels => setFootprintModeSettings({ candleLevels }),
    ),
    switchRow(
      ours(t('Zones and untouched POC in the mode')),
      t('Turn Stacked imbalance zones and Untouched points of control on while in the mode; off turns them off. Leaving restores the zone and point-of-control switches you had.'),
      mode.zonesPoc,
      zonesPoc => setFootprintModeSettings({ zonesPoc }),
    ),
    switchRow(
      ours(t('Signals in the mode')),
      t('Turn the four footprint signals (exhaustion, unusual cells, large orders and the point-of-control path) on while in the mode; off turns them off. Leaving restores the signal switches you had.'),
      mode.signals,
      signals => setFootprintModeSettings({ signals }),
    ),
    selectRow(
      ours(t('Number size in the mode')),
      t('How large the footprint\'s numbers print while in the mode. Medium by default; outside the mode your own Number size setting applies.'),
      [['normal', t('Normal')], ['medium', tc('Medium', 'number size')], ['large', t('Large')]],
      mode.numberSize,
      v => setFootprintModeSettings({ numberSize: v === 'normal' || v === 'large' ? v : 'medium' }),
    ),
    switchRow(
      ours(t('Show statistics under the candles')),
      t('Show the Bar stats table under the candles while in the mode, with the rows kept for the mode.'),
      mode.showStats,
      showStats => setFootprintModeSettings({ showStats }),
    ),
    note(t('Entering switches Trades and Liquidations (the chart marks, not the liquidation levels column) off so they do not cover the numbers. Inside the mode their usual buttons and keys can switch either on; leaving restores what you had, or keeps a switch you left different from the mode\'s setting, and entering again switches both off.')),
    note(t('Zoom stays free in the mode. Leaving restores the zoom and price axis, the heatmap, the Footprint switch and the Bar stats rows you had.')),
    note(t('Applying a layout leaves the mode so the layout stands; saving a layout while in the mode records the mode\'s panels and rows, not those you had outside.')),
  ];
}

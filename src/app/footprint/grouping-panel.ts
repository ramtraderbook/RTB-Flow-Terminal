// RTB: the Footprint panel's fixed price grouping row and its live fallback note.
import type { Store } from '../store.ts';
import { el } from '../dom.ts';
import { selectRow } from '../ui.ts';
import { t } from '../i18n.ts';
import { currentCoin } from '../coin.ts';
import { ours } from '../../rtb/ui/ours.ts'; // RTB: mark fork-added control labels
import { GROUPING_MULTIPLES, groupingPriceLabel, readGrouping, type PriceGrouping } from './grouping.ts';
import { groupingFallbackText, groupingPanelView, groupingShownLabel, onGroupingStatus, resetGroupingStatus } from './grouping-status.ts';

export function priceGroupingRows(store: Store, onChange: (grouping: PriceGrouping) => void): HTMLElement[] {
  let fine = groupingPanelView(store.state, currentCoin().coin, store.state.mark.price, Date.now()).fine;
  const current = readGrouping(store.state.footprint.grouping);
  const labels = (): [string, string][] => [['auto', t('Auto')], ...GROUPING_MULTIPLES.map((m): [string, string] => [String(m), groupingPriceLabel(fine, m)])];
  const row = selectRow(
    ours(t('Price grouping')),
    t('With Auto the rows regroup as you zoom. A fixed size keeps the same price rows at every zoom, and falls back to Auto with a note when they would be too fine to draw or too many to fit. Bar stats, imbalances, zones and candle levels read the same rows. Older history may be recorded on coarser rows; a finer grouping then spreads it.'),
    labels(), String(current), value => { resetGroupingStatus(); onChange(value === 'auto' ? 'auto' : readGrouping(Number(value))); },
  );
  const select = row.querySelector('select')!;
  const status = el('p', { class: 'panel-note', hidden: true });
  const sync = (): void => {
    const view = groupingPanelView(store.state, currentCoin().coin, store.state.mark.price, Date.now());
    fine = view.fine;
    const texts = labels();
    for (let i = 0; i < texts.length; i++) { const option = select.options[i]; if (option && option.textContent !== texts[i]![1]) option.textContent = texts[i]![1]; }
    const chosen = readGrouping(store.state.footprint.grouping);
    const selected = chosen === 'auto' ? 0 : GROUPING_MULTIPLES.indexOf(chosen) + 1;
    const option = select.options[selected];
    if (option) {
      const base = texts[selected]?.[1] ?? option.textContent ?? '';
      const shown = chosen === 'auto' ? base : groupingShownLabel(base, view.fallback);
      if (option.textContent !== shown) option.textContent = shown;
    }
    status.hidden = view.fallback === null;
    if (view.fallback !== null) status.textContent = groupingFallbackText(view.fallback);
  };
  const off = onGroupingStatus(() => { if (!row.isConnected) { off(); return; } sync(); });
  sync();
  return [row, status];
}

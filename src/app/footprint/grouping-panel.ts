// RTB: the Footprint panel's fixed price grouping row and its live fallback note.
import type { Store } from '../store.ts';
import { el } from '../dom.ts';
import { selectRow } from '../ui.ts';
import { t } from '../i18n.ts';
import { GROUPING_MULTIPLES, footprintFineAt, groupingPriceLabel, readGrouping, type PriceGrouping } from './grouping.ts';
import { groupingFallbackText, groupingStatus, onGroupingStatus, resetGroupingStatus } from './grouping-status.ts';

export function priceGroupingRows(store: Store, onChange: (grouping: PriceGrouping) => void): HTMLElement[] {
  let fine = groupingStatus().fine || footprintFineAt(store.state.mark.price);
  const current = readGrouping(store.state.footprint.grouping);
  const labels = (): [string, string][] => [['auto', t('Auto')], ...GROUPING_MULTIPLES.map((m): [string, string] => [String(m), groupingPriceLabel(fine, m)])];
  const row = selectRow(
    t('Price grouping'),
    t('With Auto the rows regroup as you zoom. A fixed size keeps the same price rows at every zoom, and falls back to Auto with a note when they would be too fine to draw or too many to fit. Bar stats, imbalances, zones and candle levels read the same rows.'),
    labels(), String(current), value => { resetGroupingStatus(); onChange(value === 'auto' ? 'auto' : readGrouping(Number(value))); },
  );
  const select = row.querySelector('select')!;
  const status = el('p', { class: 'panel-note', hidden: true });
  const sync = (): void => {
    const latest = groupingStatus();
    if (latest.fine > 0) fine = latest.fine;
    const texts = labels();
    for (let i = 0; i < texts.length; i++) { const option = select.options[i]; if (option && option.textContent !== texts[i]![1]) option.textContent = texts[i]![1]; }
    const result = latest.result;
    const fallback = result?.mode === 'fallback' && result.why !== undefined;
    status.hidden = !fallback;
    if (fallback) status.textContent = groupingFallbackText(result.why!);
  };
  const off = onGroupingStatus(() => { if (!row.isConnected) { off(); return; } sync(); });
  sync();
  return [row, status];
}

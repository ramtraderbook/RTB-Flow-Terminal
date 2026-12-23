// RTB: the Footprint panel's Style row and its one-line note (S6, S14 starred labels).
import type { Store } from '../store.ts';
import { el } from '../dom.ts';
import { selectRow } from '../ui.ts';
import { t } from '../i18n.ts';
import { ours } from '../../rtb/ui/ours.ts';
import { FOOTPRINT_STYLES, type FootprintStyleId } from './styles/index.ts';

function styleNote(id: FootprintStyleId | 'bars'): string {
  if (id === 'delta') return t('One signed bar per row from the column\'s centre line: right in the buy colour for net buying, left in the sell colour for net selling, length by the chosen Bar width against the largest net row in view. Prints the signed delta, in side colours or neutral per Number colours. Leaves out the Bar intensity, diagonal imbalance outlines, trap marks, venue badges and the sold / bought halves; every Numbers choice except None prints the signed delta.');
  if (id === 'volume') return t('One bar per row from the column\'s left edge, split into the sold share then the bought share in the sell and buy colours at the chosen Bar intensity, length by total volume against the busiest row in view. Prints the row total, or the delta when Numbers is Delta, in neutral ink; Number colours has no effect there. Leaves out diagonal imbalance outlines, trap marks and venue badges; the point of control is marked only by the Candle levels switches.');
  if (id === 'cells') return t('One full-width cell per row in the leading side\'s colour (profile grey when balanced), strength from total volume against the busiest row in view on a square-root ramp. Prints sold | bought (split), delta, total or nothing inside in neutral ink. Diagonal imbalance outlines and trap marks are drawn only with Numbers on Sold × bought; leaves out venue badges and ignores Bar width, Bar intensity and Number colours.');
  return t('The original drawing: one bar per row by total volume, in the leading side\'s colour, and two numbers sold × bought (or Delta, Total or None). Keeps diagonal imbalance outlines, venue badges and the Bar intensity choice.');
}

export function styleRows(store: Store): HTMLElement[] {
  const current = store.state.footprint.style ?? 'bars';
  const note = el('p', { class: 'panel-note' });
  const options: [string, string][] = [
    ['bars', ours(t('Bars · sold × bought'))],
    ...FOOTPRINT_STYLES.map((style): [string, string] => [style.id, ours(style.labelKey)]),
  ];
  const apply = (value: string): void => {
    const next = FOOTPRINT_STYLES.find(style => style.id === value)?.id;
    const { style: _old, ...rest } = store.state.footprint;
    store.set({ footprint: next ? { ...rest, style: next } : rest });
    note.textContent = styleNote(next ?? 'bars');
  };
  const row = selectRow(
    ours(t('Style')),
    t('How each price row is drawn. The original bars stay the default.'),
    options,
    current,
    apply,
  );
  note.textContent = styleNote(current as FootprintStyleId | 'bars');
  return [row, note];
}

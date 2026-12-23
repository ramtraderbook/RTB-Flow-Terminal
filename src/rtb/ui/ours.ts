// RTB: one mark on the labels of controls the RTB fork adds, so they can be told apart from upstream Karl's controls.
import { t } from '../../app/i18n.ts';

/** The mark appended to fork-added control names; empty string switches every label mark and the foot note off. */
export const OURS_MARK = '*';

/** A fork-added control's name: `label*`, never `label**`; an empty mark leaves the label as it is. */
export function ours(label: string, mark: string = OURS_MARK): string {
  return mark && !label.endsWith(mark) ? `${label}${mark}` : label;
}

/** The panels' foot line saying what the mark means; empty when OURS_MARK is empty. */
export function oursNote(mark: string = OURS_MARK): string {
  return mark ? t('* added by RTB Flow Terminal') : '';
}

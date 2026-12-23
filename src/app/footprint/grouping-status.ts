// RTB: live fixed price grouping status for the map's notice and the Footprint panel's row (the decision itself is pure in grouping.ts).
import { t } from '../i18n.ts';
import type { GroupingStep, GroupingWhy } from './grouping.ts';

export interface GroupingStatus { result: GroupingStep | null; fine: number }
let status: GroupingStatus = { result: null, fine: 0 };
const listeners = new Set<() => void>();

export const groupingStatus = (): GroupingStatus => status;
export function resetGroupingStatus(): void {
  if (!status.result) return;
  status = { result: null, fine: status.fine }; for (const listener of [...listeners]) listener();
}
export function onGroupingStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A fallback reason as the map notice and the panel's row say it. */
export function groupingFallbackText(why: GroupingWhy): string {
  return why === 'illegible'
    ? t('Fixed price grouping is not readable at this zoom: the rows fall back to Auto.')
    : t('Fixed price grouping has too many rows at this zoom: the rows fall back to Auto.');
}

/**
 * Record what a frame decided; updates the panel row and returns the map's short notice when the fixed step has just fallen back (or
 * the reason changed), never on every frame of a zoom. Leaving fallback clears the notice for the next fall.
 */
export function reportGrouping(result: GroupingStep, fine: number): string | null {
  const before = status.result, changed = before?.mode !== result.mode || before?.why !== result.why || status.fine !== fine;
  status = { result, fine };
  if (changed) for (const listener of [...listeners]) listener();
  return result.mode === 'fallback' && result.why && (before?.mode !== 'fallback' || before.why !== result.why)
    ? groupingFallbackText(result.why) : null;
}

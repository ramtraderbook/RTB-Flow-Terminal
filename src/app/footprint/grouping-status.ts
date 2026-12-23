// RTB: live fixed price grouping status for the map's notice and the Footprint panel's row, plus the per-pane hysteresis and step seam.
// The decision itself is pure in grouping.ts.
import { t } from '../i18n.ts';
import { replaying } from '../replay/clock.ts';
import { footprintStep, type GroupingState, type GroupingStep, type GroupingWhy } from './grouping.ts';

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
  return why === 'tooFine'
    ? t('Fixed price grouping is too fine for this zoom: the rows fall back to Auto.')
    : t('Fixed price grouping has too many rows at this zoom: the rows fall back to Auto.');
}

/**
 * Record what a frame decided; updates the panel row and returns the map's short notice when the fixed step has just fallen back (or
 * the reason changed), never on every frame of a zoom. Leaving fallback clears the notice for the next fall.
 */
export function reportGrouping(result: GroupingStep, fine: number): string | null {
  const before = status.result, changed = before?.mode !== result.mode || before?.why !== result.why || status.fine !== fine;
  if (changed) { status = { result, fine }; for (const listener of [...listeners]) listener(); }
  return result.mode === 'fallback' && result.why && (before?.mode !== 'fallback' || before.why !== result.why)
    ? groupingFallbackText(result.why) : null;
}

export interface RowStepContext {
  fine: number;
  rowPxAtFine: number;
  setting?: unknown;
  view: { readonly t0: number; readonly t1: number; readonly p0: number; readonly p1: number };
  tfMs: number;
  /** Called only on a fallback transition (entering it, or its reason changing), and never while replaying. */
  say?: (text: string) => void;
}
const hysteresis = new WeakMap<object, Readonly<GroupingState>>();

/**
 * The explicit seam `HeatPane.#footprintAsk` calls around the unchanged automatic step expression: pure decision through `footprintStep`,
 * hysteresis kept per pane object, the panel's live status updated, and the map's notice only on a transition (and not in replay).
 */
export function footprintRowStep(owner: object, autoStep: number, input: RowStepContext): number {
  const result = footprintStep({
    fine: input.fine, autoStep, rowPxAtFine: input.rowPxAtFine, setting: input.setting,
    state: hysteresis.get(owner), view: input.view, tfMs: input.tfMs,
  });
  hysteresis.set(owner, result.state);
  const said = reportGrouping(result, input.fine);
  if (said && !replaying()) input.say?.(said);
  return result.step;
}

// RTB: one-tap Footprint preset for the Bar stats table (S7). Pure: no store, DOM or loaders.
export const FOOTPRINT_STATS: readonly string[] = Object.freeze(['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked']);

export interface FootprintPresetChange {
  /** The rows the preset selects, in its order. */
  next: string[];
  /** The rows the person had, in their order, including unknown or removed ids from an older save. */
  previous: string[];
}

/** What one tap on the Footprint preset selects, and the rows to put back when it is left. */
export function applyFootprintPreset(current: readonly string[]): FootprintPresetChange {
  return { next: [...FOOTPRINT_STATS], previous: [...current] };
}

/** Whether the chosen rows are exactly the Footprint preset, in its order. */
export function isFootprintPreset(current: readonly string[]): boolean {
  return current.length === FOOTPRINT_STATS.length && FOOTPRINT_STATS.every((id, i) => current[i] === id);
}

/** The rows the person had before the preset, exactly in their order. */
export function restorePrevious(previous: readonly string[]): string[] {
  return [...previous];
}

/**
 * Entering the Footprint preset from the Footprint panel: switch Bar stats on when it is hidden (`showStats`) and apply the preset
 * unless the rows are already its own. An unknown old id in `current` stays in `previous` for the visit.
 */
export function footprintStatsEntry(current: readonly string[], previous: readonly string[] | null, statsShown: boolean): { barStats: string[]; previous: string[] | null; showStats: boolean } {
  if (isFootprintPreset(current)) return { barStats: [...current], previous: previous === null ? null : [...previous], showStats: !statsShown };
  const change = applyFootprintPreset(current);
  return { barStats: change.next, previous: change.previous, showStats: !statsShown };
}

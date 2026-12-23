// RTB: one-tap presets for the Bar stats table (S7, S16). Pure presets: no store, DOM or loaders.
import { t } from '../i18n.ts';

export type StatsPresetId = 'footprint' | 'orderFlowFull';

export interface StatsPreset {
  id: StatsPresetId;
  /** The English label key, through t() so the language packs carry it. */
  labelKey: string;
  /** The rows the preset selects, in its order. */
  stats: readonly string[];
}

/** The Footprint preset: readings that use the footprint's price rows (S7). */
export const FOOTPRINT_STATS: readonly string[] = Object.freeze(['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked']);

/** The ten rows of the owner's reference (S16): volume sides, delta, trade counts, liquidations and open-interest change. */
export const ORDER_FLOW_FULL_STATS: readonly string[] = Object.freeze(['buyVol', 'sellVol', 'vol', 'delta', 'deltaPct', 'buys', 'sells', 'liq', 'liqNet', 'oiChange']);

/** The presets offered in Bar stats settings, in their button order. */
export const STATS_PRESETS: readonly StatsPreset[] = Object.freeze([
  { id: 'footprint', labelKey: t('Footprint'), stats: FOOTPRINT_STATS },
  { id: 'orderFlowFull', labelKey: t('Buy / sell detail'), stats: ORDER_FLOW_FULL_STATS },
]);

/** One preset by id. */
export function preset(id: StatsPresetId): StatsPreset {
  return STATS_PRESETS.find(entry => entry.id === id)!;
}

export interface FootprintPresetChange {
  /** The rows the preset selects, in its order. */
  next: string[];
  /** The rows the person had, in their order, including unknown or removed ids from an older save. */
  previous: string[];
}

/** What one tap on a preset selects, and the rows to put back when it is left. */
export function applyPreset(current: readonly string[], id: StatsPresetId): FootprintPresetChange {
  return { next: [...preset(id).stats], previous: [...current] };
}

/** What one tap on the Footprint preset selects, and the rows to put back when it is left. */
export function applyFootprintPreset(current: readonly string[]): FootprintPresetChange {
  return applyPreset(current, 'footprint');
}

/** Whether the chosen rows are exactly one preset, in its order. */
export function isPresetActive(current: readonly string[], id: StatsPresetId): boolean {
  const stats = preset(id).stats;
  return current.length === stats.length && stats.every((row, i) => current[i] === row);
}

/** Whether the chosen rows are exactly the Footprint preset, in its order. */
export function isFootprintPreset(current: readonly string[]): boolean {
  return isPresetActive(current, 'footprint');
}

/** Which preset is active, if any; only one can match at a time. */
export function activePresetId(current: readonly string[]): StatsPresetId | null {
  return STATS_PRESETS.find(entry => isPresetActive(current, entry.id))?.id ?? null;
}

/** The rows the person had before the preset, exactly in their order. */
export function restorePrevious(previous: readonly string[]): string[] {
  return [...previous];
}

/**
 * One press on a preset, with the rows remembered from before the first preset applied in a row (`previous`, null when none):
 * applying another preset while one is active keeps those remembered rows; it never makes the active preset the previous rows.
 * Pressing the active preset changes nothing.
 */
export function choosePreset(current: readonly string[], id: StatsPresetId, previous: readonly string[] | null): { barStats: string[]; previous: string[] | null } {
  if (isPresetActive(current, id)) return { barStats: [...current], previous: previous === null ? null : [...previous] };
  const first = activePresetId(current) === null && previous === null;
  return {
    barStats: applyPreset(current, id).next,
    previous: first ? [...current] : previous === null ? null : [...previous],
  };
}

/**
 * Entering the Footprint preset from the Footprint panel: switch Bar stats on when it is hidden (`showStats`) and apply the preset
 * unless the rows are already its own. An unknown old id in `current` stays in `previous` for the visit; an active other preset
 * never replaces the remembered rows from before the first preset.
 */
export function footprintStatsEntry(current: readonly string[], previous: readonly string[] | null, statsShown: boolean): { barStats: string[]; previous: string[] | null; showStats: boolean } {
  const step = choosePreset(current, 'footprint', previous);
  return { barStats: step.barStats, previous: step.previous, showStats: !statsShown };
}

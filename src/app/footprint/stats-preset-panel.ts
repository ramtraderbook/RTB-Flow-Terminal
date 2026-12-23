// RTB: UI for the Footprint preset in Bar stats and its one-tap entry in the Footprint panel.
import type { AppState, Store } from '../store.ts';
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { button, note } from '../ui.ts';
import { applyFootprintPreset, footprintStatsEntry, isFootprintPreset, restorePrevious } from './stats-preset.ts';
import { ours, oursNote } from '../../rtb/ui/ours.ts'; // RTB: mark fork-added control labels and foot note

/** What each open page had before its Footprint preset: kept for this visit only, never a new saved key. */
const previousByStore = new WeakMap<Store, string[]>();

/**
 * Add the Footprint preset control and its adjacent Back to my rows action to Bar stats settings (called once by the upstream panel
 * builder), and the note about the price rows it reads to the panel's body.
 */
export function addFootprintPreset(store: Store, tools: HTMLElement, body: HTMLElement): void {
  const state = store.state, active = isFootprintPreset(state.barStats), previous = previousByStore.get(store);
  const preset = button(ours(t('Footprint')), () => {
    if (isFootprintPreset(store.state.barStats)) return;
    previousByStore.set(store, [...store.state.barStats]);
    store.set({ barStats: applyFootprintPreset(store.state.barStats).next });
  }, t('Show the Footprint preset: volume, delta, point of control, its move and position, imbalances and stacked rows.'), active ? 'on' : '');
  preset.setAttribute('aria-pressed', String(active));
  tools.append(preset);
  if (active && previous !== undefined) tools.append(button(ours(t('Back to my rows')), () => {
    const kept = previousByStore.get(store);
    if (kept === undefined) return;
    previousByStore.delete(store);
    store.set({ barStats: restorePrevious(kept) });
  }));
  body.append(note(t('Reads the footprint\'s price rows for the point of control and imbalances, so Bar stats loads them even with the Footprint off; with it on, it reads the rows already drawn.')));
  const foot = oursNote(); if (foot) body.append(note(foot)); // RTB: foot line for fork-added labels
}

/** The Footprint panel's row: one press switches Bar stats on (if hidden) and applies the Footprint preset. */
export function footprintStatsRows(store: Store): HTMLElement[] {
  const show = (): void => {
    const state = store.state, previous = previousByStore.get(store) ?? null;
    const entry = footprintStatsEntry(state.barStats, previous, state.show.stats);
    if (!isFootprintPreset(state.barStats) && entry.previous !== null) previousByStore.set(store, entry.previous);
    const patch: Partial<AppState> = { barStats: entry.barStats };
    if (entry.showStats) patch.show = { ...state.show, stats: true };
    store.set(patch);
  };
  return [el('div', { class: 'layout-tools' }, button(ours(t('Show footprint statistics')), show, t('Switches Bar stats on and applies the Footprint preset.')))];
}

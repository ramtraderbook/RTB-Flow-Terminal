// RTB: UI for the Bar stats presets and the Footprint preset's one-tap entry in the Footprint panel.
import type { AppState, Store } from '../store.ts';
import { el } from '../dom.ts';
import { isPhone } from '../device.ts';
import { t } from '../i18n.ts';
import { button, note } from '../ui.ts';
import { STATS_PRESETS, activePresetId, choosePreset, footprintStatsEntry, isPresetActive, restorePrevious } from './stats-preset.ts';
import { ours, oursNote } from '../../rtb/ui/ours.ts'; // RTB: mark fork-added control labels and foot note

/** What each open page had before its first preset in a row: kept for this visit only, never a new saved key. */
const previousByStore = new WeakMap<Store, string[]>();

/** Each preset button's tooltip, by preset id. */
const tipOf = (id: string): string => id === 'footprint'
  ? t('Show the Footprint preset: volume, delta, point of control, its move and position, imbalances and stacked rows.')
  : t('Show the ten rows: buy and sell volume, total volume, delta and delta %, buy and sell trade counts, liquidations, net liquidations and open-interest change.');

/**
 * Add the preset controls and their adjacent Back to my rows action to Bar stats settings (called once by the upstream panel
 * builder), and the notes about the rows they read to the panel's body.
 */
export function addFootprintPreset(store: Store, tools: HTMLElement, body: HTMLElement): void {
  const state = store.state, active = activePresetId(state.barStats), previous = previousByStore.get(store);
  for (const preset of STATS_PRESETS) {
    const on = active === preset.id;
    const control = button(ours(preset.labelKey), () => {
      if (isPresetActive(store.state.barStats, preset.id)) return;
      const step = choosePreset(store.state.barStats, preset.id, previousByStore.get(store) ?? null);
      if (step.previous === null) previousByStore.delete(store); else previousByStore.set(store, step.previous);
      store.set({ barStats: step.barStats });
    }, tipOf(preset.id), on ? 'on' : '');
    control.setAttribute('aria-pressed', String(on));
    tools.append(control);
  }
  if (active !== null && previous !== undefined) tools.append(button(ours(t('Back to my rows')), () => {
    const kept = previousByStore.get(store);
    if (kept === undefined) return;
    previousByStore.delete(store);
    store.set({ barStats: restorePrevious(kept) });
  }));
  body.append(note(t('Reads the footprint\'s price rows for the point of control and imbalances, so Bar stats loads them even with the Footprint off; with it on, it reads the rows already drawn.')));
  if (active === 'orderFlowFull') {
    body.append(note(t('Binance, Bybit, OKX and Deribit publish their liquidations; Binance only its largest each second, so a cascade there shows fewer than happened. Hyperliquid, Coinbase and the other exchanges publish none.')));
    if (isPhone()) body.append(note(t('Ten rows are many on a phone held upright: the rows get short.')));
  }
  const foot = oursNote(); if (foot) body.append(note(foot)); // RTB: foot line for fork-added labels
}

/** The Footprint panel's row: one press switches Bar stats on (if hidden) and applies the Footprint preset. */
export function footprintStatsRows(store: Store): HTMLElement[] {
  const show = (): void => {
    const state = store.state, previous = previousByStore.get(store) ?? null;
    const entry = footprintStatsEntry(state.barStats, previous, state.show.stats);
    if (!isPresetActive(state.barStats, 'footprint') && entry.previous !== null) previousByStore.set(store, entry.previous);
    const patch: Partial<AppState> = { barStats: entry.barStats };
    if (entry.showStats) patch.show = { ...state.show, stats: true };
    store.set(patch);
  };
  return [el('div', { class: 'layout-tools' }, button(ours(t('Show footprint statistics')), show, t('Switches Bar stats on and applies the Footprint preset.')))];
}

import type { AppState } from './store.ts';

/** The panes under the map a phone opens from its More tab, by their switches (dock.ts). */
export type MorePane = 'depth' | 'oi' | 'delta' | 'ls' | 'stats';

/**
 * Whether a pane is there to be drawn: switched on, or open from a phone's More tab (`AppState.morePane`), which leaves its switch alone. What asks
 * whether a pane's data is wanted asks this; what lists or flips the switches themselves reads `show`.
 */
export const paneOn = (state: Pick<AppState, 'show'> & Partial<Pick<AppState, 'morePane'>>, key: keyof AppState['show']): boolean => state.show[key] || state.morePane === key;

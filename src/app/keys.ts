import { capsOf, readChosen, workOut, type Chosen, type Shortcut } from './shortcuts.ts';

/**
 * The keys a person gave the shortcuts, kept in this browser under a key of their own (so they travel in a backup and not in a layout), and
 * the keys in force worked out from them. Everything that names a key asks here: the listener (main.ts), the list (keys-panel.ts), the
 * tooltips (tip.ts) and the tour.
 */
export const KEYS_KEY = 'hlm-keys-v1';

function load(): Chosen {
  try { return readChosen(JSON.parse(window.localStorage.getItem(KEYS_KEY) ?? '{}')); } catch { return {}; }
}

let chosen = load(), inForce: readonly Shortcut[] = workOut(chosen);
const watchers = new Set<() => void>();
function apply(next: Chosen): void { chosen = next; inForce = workOut(next); for (const run of [...watchers]) run(); }

/** The table with the keys in force. */
export const shortcuts = (): readonly Shortcut[] => inForce;
export const chosenKeys = (): Chosen => chosen;
/** The caps of the shortcut `id`, its changeable key first; none for one that has no key or is not in the table. */
export function keyCaps(id: string): readonly string[] { const s = inForce.find(x => x.id === id); return s ? capsOf(s) : []; }

/** Put a person's keys in force and keep them. */
export function setKeys(next: Chosen): void {
  apply(next);
  try { if (Object.keys(next).length) window.localStorage.setItem(KEYS_KEY, JSON.stringify(next)); else window.localStorage.removeItem(KEYS_KEY); } catch { /* storage unavailable: kept for this visit */ }
}
/** Another tab of the page changed them (main.ts). */
export const keysFromStorage = (): void => apply(load());
/** Call `run` whenever the keys in force change; returns how to stop. */
export function onKeys(run: () => void): () => void { watchers.add(run); return () => { watchers.delete(run); }; }

import { SEEN_KEY, SEEN_MAX, knows } from './news.ts';

/**
 * Which entries of What's new this browser has opened the list for: what the dot on its button goes by. The newest entries' ids are built into
 * the page (`__NEWS_IDS__`, scripts/news-files.mts), so the dot asks nobody anything. The ids seen are a key of their own (`SEEN_KEY`), outside
 * the page's settings, the layouts and a backup (backup.ts): they are about this browser.
 */

/** The page's saved settings (store.ts): a browser that has them was here before this visit. */
const SETTINGS_KEY = 'hlm-app-v2';

/** The ids of the newest entries this build has, newest first. */
export const BUILT_IN: readonly string[] = typeof __NEWS_IDS__ === 'string' ? __NEWS_IDS__.split(' ').filter(Boolean) : [];

/** The ids a saved value holds; null where nothing readable is saved. */
export function readSeen(saved: string | null): string[] | null {
  let raw: unknown;
  try { raw = JSON.parse(saved ?? 'null'); } catch { return null; }
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string').slice(0, SEEN_MAX) : null;
}

/** Ids put together, each once, newest first (an id begins with its day), the newest alone kept. */
export const together = (...lists: readonly (readonly string[])[]): string[] => [...new Set(lists.flat())].sort().reverse().slice(0, SEEN_MAX);

type Box = Pick<Storage, 'getItem' | 'setItem'>;

export class NewsSeen {
  #ids: readonly string[];
  /** Called when the dot may have to come or go. */
  onChange: () => void = () => {};

  /**
   * A browser without the key: one that was here before has opened the list for nothing yet; on a first visit nothing is news, which is
   * written down at once, or the second visit would find its own settings and take all of it for new. One that keeps nothing says nothing is new.
   */
  constructor(private builtIn: readonly string[], private box: () => Box = () => window.localStorage) {
    let ids: readonly string[] | null = builtIn;
    try {
      const at = box();
      ids = readSeen(at.getItem(SEEN_KEY));
      if (ids === null && at.getItem(SETTINGS_KEY) === null) { ids = together(builtIn); at.setItem(SEEN_KEY, JSON.stringify(ids)); }
    } catch { ids ??= builtIn; }
    this.#ids = ids ?? [];
  }

  /** Whether this build has entries the list was not opened for. */
  get unseen(): boolean { return this.builtIn.some(id => !knows(this.#ids, id)); }

  /** The list was opened and showed `ids`, which can be of a newer build than this one. What another tab wrote meanwhile is kept. */
  saw(ids: readonly string[]): void {
    let saved: readonly string[] = [];
    try { saved = readSeen(this.box().getItem(SEEN_KEY)) ?? []; } catch { /* storage unavailable: kept for this visit */ }
    this.#ids = together(saved, this.#ids, ids, this.builtIn);
    try { this.box().setItem(SEEN_KEY, JSON.stringify(this.#ids)); } catch { /* storage unavailable: kept for this visit */ }
    this.onChange();
  }

  /** Another tab opened the list (main.ts, a `storage` event). */
  reread(): void {
    let saved: string[] | null = null;
    try { saved = readSeen(this.box().getItem(SEEN_KEY)); } catch { /* storage unavailable */ }
    if (saved) { this.#ids = together(saved, this.#ids); this.onChange(); }
  }
}

/** This page's. Made as the page's code is read, before anything of it can save a setting, by which a first visit is told. */
export const newsSeen = new NewsSeen(BUILT_IN);

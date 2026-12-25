import { layoutMode } from './device.ts';
import { el, setHidden } from './dom.ts';
import { screenRatio } from './pixel-ratio.ts';
import type { StatusBar } from './statusbar.ts';

/** The least and the greatest width of the display, and what stays free on either side of it (CSS px). */
export const LED_MIN = 300, LED_MAX = 560, SIDE = 14;
/**
 * How wide it is in the `free` middle of the bar, and how far from the bar's buttons: in the middle of it; null where there is too little room (pure, tested).
 * `notice`: what the notice of a newer page takes while it stands there, to the left of it.
 */
export function ledPlace(free: number, notice = 0): { readonly width: number; readonly right: number } | null {
  const room = Math.floor(free) - 2 * SIDE; if (room < LED_MIN) return null;
  // An even width, so that its lamps, two pixels apart, fill it.
  const width = Math.max(LED_MIN, Math.min(LED_MAX, notice > 0 ? room - Math.ceil(notice) - SIDE : room) & ~1); return { width, right: notice > 0 ? 0 : Math.floor((room - width) / 2) + SIDE };
}

/** This browser's, for all its tabs: `off` where the display was switched off. */
export const LED_KEY = 'hlm-status-led-v1';

/**
 * The place of a wide display in the middle of the desktop's bottom bar, for the members' features that have something to say there (inner/). For anyone else
 * it is not in the page at all. It is kept free from the start, so that nothing in the bar moves when the display comes to speak, and makes its room by leaving
 * out the words on the recording (`StatusBar.brief`), which the Data button says then. Where the window has too little room for it, the bar is as it is for everyone.
 */
export class StatusLed {
  readonly root = el('div', { class: 'status-led', hidden: true });
  #offered = false; #on = true; #fits = false; #was = '';
  readonly #told = new Set<() => void>();
  constructor(private bar: StatusBar, private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = local()) {
    this.#on = this.#read();
    if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key !== LED_KEY) return; this.#on = this.#read(); this.fit(); });
    // The notice of a newer page stands beside it, and takes its room from it while it does.
    new MutationObserver(() => { if (this.shown) this.fit(); }).observe(bar.notices, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  }

  /** Whether there is something to be shown here (a membership came or ended). */
  offer(offered: boolean): void { if (offered === this.#offered) return; this.#offered = offered; this.fit(); }
  /** Whether it is switched on; whether the window has the room for it; whether it stands there now. */
  get on(): boolean { return this.#on; }
  set on(on: boolean) { if (on === this.#on) return; this.#on = on; try { if (on) this.storage?.removeItem(LED_KEY); else this.storage?.setItem(LED_KEY, 'off'); } catch { /* for this visit */ } this.fit(); }
  get fits(): boolean { return this.#fits; }
  get shown(): boolean { return !this.root.hidden; }
  /** Told when any of these changed, or its place in the bar. */
  listen(told: () => void): void { this.#told.add(told); }

  /** Measured when the layout changes (status-leads.ts), never when the data does. */
  fit(): void {
    const { bar, root } = this, could = this.#offered && layoutMode() === 'desktop', free = could ? bar.middle() : 0, fits = ledPlace(free) !== null, show = fits && this.#on;
    if (show && !root.isConnected) bar.controls.before(root);
    bar.brief = show; setHidden(root, !show);
    if (show) { let place = ledPlace(free)!; const notice = bar.notices.firstElementChild as HTMLElement | null; this.#put(place); if (notice && !notice.hidden) { this.#put({ width: LED_MIN, right: 0 }); place = ledPlace(free, notice.getBoundingClientRect().width)!; this.#put(place); } }
    const now = `${fits}|${show}|${root.style.width}|${root.style.marginRight}|${screenRatio()}`; if (now === this.#was) return; this.#was = now; this.#fits = fits; for (const told of this.#told) told();
  }
  #put(place: { readonly width: number; readonly right: number }): void { this.root.style.width = `${place.width}px`; this.root.style.marginRight = `${place.right}px`; }
  #read(): boolean { try { return this.storage?.getItem(LED_KEY) !== 'off'; } catch { return true; } }
}
function local(): Storage | null { try { return window.localStorage; } catch { return null; } }

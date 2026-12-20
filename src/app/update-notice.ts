import { el } from './dom.ts';
import { t } from './i18n.ts';
import { mayOffer, updateNavigationUrl, type BuildAnswer } from './update-check.ts';

/**
 * Apply a detected build update using an eligible same-origin `location.replace()` URL so modern browsers can perform a smooth
 * cross-document View Transition and bypass any stale HTML cache, falling back to `location.reload()` when a URL cannot be formed.
 */
export function navigateToUpdate(deployed: string | null = null, loc: Pick<Location, 'href' | 'replace' | 'reload'> = location): void {
  const next = updateNavigationUrl(loc.href, deployed);
  if (next) loc.replace(next);
  else loc.reload();
}

/**
 * Says that the site serves a newer build than this tab runs (update-check.ts), with a Reload button: on a computer in the status bar, where
 * it covers nothing (the notices under the top bar lie over the map's own buttons), and on a phone under the top bar with the page's other
 * notices, over the map's Draw button and the legend's first row until it is answered, as they are (a phone's bar keeps its height when a
 * notice comes or goes, mobile.css; toolbar.ts places it). Only its button reloads; the page never does by itself. Its ✕ puts it away for a
 * day (`mayOffer`). What's new, before Reload, says what the newer version brings (`whatsNew`: news/panel.ts, where what this tab does not
 * have yet is marked). It is left out of screenshots (`data-no-capture`): a picture someone shares should not carry it.
 */
export class UpdateNotice {
  readonly root = el('div', { class: 'notice info update-notice', role: 'status', hidden: true,
    tip: t('The site was updated after this tab was opened. A tab keeps the version it started with until it is reloaded, and it never reloads by itself.') });
  #dismissedAt = 0;
  #deployed: string | null = null;
  #reloading = false;
  #reloadGen = 0;
  #leaving = false;
  #raf1 = 0;
  #raf2 = 0;
  #goTimer: ReturnType<typeof setTimeout> | null = null;
  #recoverTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #reloadBtn: HTMLButtonElement;
  /** Optional hook invoked when the user dismisses the notice, so background prewarming stops immediately. */
  onDismiss: (() => void) | null = null;

  constructor(whatsNew: () => void, private now: () => number = Date.now, reload?: (deployed: string | null) => void) {
    this.root.setAttribute('data-no-capture', '');
    const say = el('span', { class: 'update-say' },
      el('span', { class: 'update-text', textContent: t('A newer version of this page is out.') }),
      el('button', { type: 'button', class: 'update-news', textContent: t('What\'s new'), tip: t('What the newer version brings'), onclick: () => whatsNew() }));
    this.#reloadBtn = el('button', { type: 'button', class: 'update-reload', textContent: t('Reload'),
      tip: t('Load the newer version now. Your settings are kept; the live trades start empty again.'),
      onclick: () => this.#triggerReload(reload) });
    this.root.append(
      el('span', { class: 'notice-mark mark-info', ariaHidden: 'true' }),
      say,
      this.#reloadBtn,
      el('button', { type: 'button', class: 'notice-close', tip: t('Not now'), ariaLabel: t('Not now'), onclick: () => {
        if (this.#reloading) return;
        this.#dismissedAt = this.now();
        this.root.hidden = true;
        this.onDismiss?.();
      } }));
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => { this.#leaving = true; this.#reloadGen++; this.#clearTimers(); });
      window.addEventListener('pageshow', () => this.#resetReloading());
    }
  }

  /** Whether the notice is currently allowed to be shown (false during the 24-hour quiet window after dismissal). */
  mayOfferNow(): boolean { return mayOffer(this.#dismissedAt, this.now()); }

  #clearTimers(): void {
    if (this.#raf1 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.#raf1);
    if (this.#raf2 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.#raf2);
    this.#raf1 = 0; this.#raf2 = 0;
    if (this.#goTimer !== null) { clearTimeout(this.#goTimer); this.#goTimer = null; }
    if (this.#recoverTimer !== null) { clearTimeout(this.#recoverTimer); this.#recoverTimer = null; }
  }

  #resetReloading(): void {
    this.#reloadGen++;
    this.#clearTimers();
    this.#leaving = false;
    if (!this.#reloading) return;
    this.#reloading = false;
    this.#reloadBtn.disabled = false;
    this.#reloadBtn.textContent = t('Reload');
    delete this.root.dataset.reloading;
    if (typeof document !== 'undefined') delete document.documentElement.dataset.hlmUpdating;
  }

  #triggerReload(customReload?: (deployed: string | null) => void): void {
    if (this.#reloading) return;
    this.#reloading = true;
    this.#leaving = false;
    const gen = ++this.#reloadGen;
    this.#reloadBtn.disabled = true;
    this.#reloadBtn.textContent = t('Reloading…');
    this.root.dataset.reloading = '1';
    if (typeof document !== 'undefined') document.documentElement.dataset.hlmUpdating = '1';
    const deployed = this.#deployed;
    if (customReload) { customReload(deployed); return; }
    // Recover cleanly if a `beforeunload` prompt (e.g. an active data export) lets the user cancel the navigation.
    this.#recoverTimer = setTimeout(() => {
      this.#recoverTimer = null;
      if (!this.#leaving && gen === this.#reloadGen) this.#resetReloading();
    }, 3_000);
    (this.#recoverTimer as { unref?: () => void }).unref?.();
    // Let the immediate "Reloading…" state and updating cue paint once before navigating so both click acknowledgement and any outgoing
    // cross-document View Transition snapshot clearly communicate that an update is underway.
    let fired = false;
    const go = (): void => {
      if (fired || gen !== this.#reloadGen) return;
      fired = true;
      if (this.#raf1 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.#raf1);
      if (this.#raf2 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.#raf2);
      this.#raf1 = 0; this.#raf2 = 0;
      if (this.#goTimer !== null) { clearTimeout(this.#goTimer); this.#goTimer = null; }
      navigateToUpdate(deployed);
    };
    if (typeof requestAnimationFrame === 'function') {
      this.#raf1 = requestAnimationFrame(() => {
        this.#raf1 = 0;
        if (gen !== this.#reloadGen) return;
        this.#raf2 = requestAnimationFrame(() => { this.#raf2 = 0; go(); });
      });
      this.#goTimer = setTimeout(go, 80);
      (this.#goTimer as { unref?: () => void }).unref?.();
    } else go();
  }

  /** What the site's last answer means: show the notice (unless it was put away less than a day ago), take it back, or leave it as it is. */
  answer(meaning: BuildAnswer, deployed: string | null = null): void {
    if (meaning === 'offer') {
      this.#deployed = deployed;
      if (mayOffer(this.#dismissedAt, this.now())) this.root.hidden = false;
    } else if (meaning === 'withdraw') {
      this.#deployed = null;
      this.root.hidden = true;
    }
  }
}

import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import type { Alerts } from '../sound/alerts.ts';
import { button, heading, switchRow } from '../ui.ts';
import { ARGUS, noticeWords } from './argus-words.ts';
import { ARGUS_HOLDS, type ArgusWarning } from './files.ts';

/**
 * The notice of a new warning, for a member who asked for it: through the page's own alerts, so as a sound where Sounds is on and as a message where Notify
 * sends (sound/alerts.ts, notify/). Off until it is switched on; once a warning; and none for one that is no news any more, because the page has just been
 * opened or the computer slept. It reaches nobody while the page is closed. tests/inner-argus-notice.test.mts.
 */
export const FRESH_MS = 5 * 60_000;
/** This browser's, for all its tabs: whether it is on, and which warnings the person was told of, so that a page loaded again does not say one twice. */
export const NOTICE_KEY = 'hlm-argus-v1';
interface Kept { readonly on: boolean; readonly told: readonly string[] }
export function readKept(raw: string | null): Kept {
  try { const o = JSON.parse(raw ?? 'null') as { on?: unknown; told?: unknown } | null; return { on: o?.on === true, told: Array.isArray(o?.told) ? o.told.filter((x): x is string => typeof x === 'string').slice(-20) : [] }; } catch { return { on: false, told: [] }; }
}
const idOf = (w: ArgusWarning): string => `${w.t}|${w.kind}`;
/** Those of the list that are news at `now` and were not told yet. */
export const newsIn = (list: readonly ArgusWarning[], told: readonly string[], now: number): ArgusWarning[] => list.filter(w => w.t <= now && now - w.t <= FRESH_MS && !told.includes(idOf(w)));

export class ArgusNotice {
  #kept: Kept;
  /** Switched here, in the Sounds or the Notify panel, or in another tab. */
  onChange: () => void = () => {};
  /** `open`: whether the plan is there. */
  constructor(private alerts: Pick<Alerts, 'argus' | 'test' | 'more' | 'out'>, private open: () => boolean, private storage: Pick<Storage, 'getItem' | 'setItem'> | null = local()) {
    this.#kept = this.#read();
    alerts.more = again => open() ? [heading(ARGUS), this.row(again), el('div', { class: 'tier-test' }, button(t('Test'), () => { alerts.test('argus', null); }, t('Hear this sound')))] : [];
    if (alerts.out) alerts.out.more = again => open() ? [this.row(again)] : [];
    if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key !== NOTICE_KEY) return; const { on } = this.#kept; this.#kept = this.#read(); if (on !== this.#kept.on) this.onChange(); });
  }
  get on(): boolean { return this.#kept.on; }
  set(on: boolean): void { this.#keep({ ...this.#kept, on }); this.onChange(); }
  /** The list as it was read, at `now` by the clock the warnings are written with. One counts as told once it was: heard here, or sent. */
  look(list: readonly ArgusWarning[], now: number): void {
    if (!this.on || !this.open()) return;
    const told = newsIn(list, this.#kept.told, now).filter(w => this.alerts.argus(Date.now(), noticeWords(w, w.t + ARGUS_HOLDS), idOf(w), FRESH_MS)).map(idOf); if (told.length) this.#keep({ ...this.#kept, told: [...this.#kept.told, ...told].slice(-20) });
  }
  /** Its switch, the same one wherever it stands; `name`: where the panel has said already what it is about. */
  row(again: () => void, name = t('Notify me when Argus warns')): HTMLElement { return switchRow(name, t('Once per warning while the page is open: a sound if Sounds is on, and a message wherever Notify sends.'), this.on, on => { this.set(on); again(); }); }
  /** Whether anything would come of it as the page's alerts are set. */
  reaches(sounds: boolean): boolean { return sounds || this.alerts.out?.wants('argus') === true; }

  #read(): Kept { try { return readKept(this.storage?.getItem(NOTICE_KEY) ?? null); } catch { return readKept(null); } }
  #keep(next: Kept): void { this.#kept = next; try { this.storage?.setItem(NOTICE_KEY, JSON.stringify(next)); } catch { /* kept for this visit */ } }
}
function local(): Storage | null { try { return window.localStorage; } catch { return null; } }

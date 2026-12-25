import { t } from '../../i18n.ts';
import { el } from '../../dom.ts';
import { lazy, preload } from '../../lazy.ts';
import { dismissToast, toast } from '../../toast.ts';
import { loadLeft } from '../load.ts';
import type { MacroPage } from '../page.ts';
import { chapterOf, type ChapterId } from './order.ts';
import type { MacroCourse } from './run.ts';

/** Fetch the course before it is asked for; `all`: with the one file of the coins' past that the view itself does not open with. */
export function courseAhead(all = false): void { preload(() => import('./run.ts')); if (all) void loadLeft('left'); }

/**
 * The way into the course: the Course key. The course itself, its questions and what it draws, is a file of its own; only this much of it comes with the
 * page, and the rest is fetched a little after the view has opened, so that a later deploy cannot take it away from an open page.
 */
export class CourseDoor {
  run: MacroCourse | null = null; #asked = 0;
  constructor(private page: MacroPage) {}
  get running(): boolean { return this.run !== null; }
  ahead(): void { courseAhead(); }
  /** For an indicator's window: a line that leads to the chapter which puts its idea to the test. */
  lineTo(indicator: string): HTMLButtonElement[] { const id = chapterOf(indicator); return id ? [el('button', { type: 'button', class: 'more mc-in-course', textContent: t('Test the idea behind it in the course →'), onclick: () => { void this.take(id); } })] : []; }

  /** Open it: where it was left, or at one of its chapters. It is about Bitcoin; a view that shows another coin comes back to that coin afterwards. */
  async take(chapter?: ChapterId): Promise<void> {
    if (this.run) { if (chapter) this.run.open(chapter); return; } const { page } = this, coin = page.coin; page.tour.stop(); if (coin !== 'BTC') await page.setCoin('BTC'); const asked = ++this.#asked, since = performance.now(), back = (): void => { if (coin !== 'BTC') void page.setCoin(coin); };
    // On a slow line the press is answered before the course is there.
    let said = false; const late = window.setTimeout(() => { said = true; toast(t('One moment while the course loads.'), { ms: 30_000 }); }, 700);
    const file = lazy(() => import('./run.ts')); for (let waited = 0; (!page.allDays.n && waited < 20_000) || (!page.fresh && waited < 2500); waited = performance.now() - since) await new Promise(done => window.setTimeout(done, 80));
    const m = await file; window.clearTimeout(late); if (said) dismissToast(); if (asked !== this.#asked) return; if (!m || !page.allDays.n || !page.shown) { if (page.shown) back(); return; }
    this.run = new m.MacroCourse(page, { ended: restore => { this.run = null; if (restore) back(); } }, chapter); this.run.begin();
  }
  /** `restore`: false where the page has gone on to something else, another coin or the other view. */
  stop(restore = true): void { this.#asked++; this.run?.end(restore); }
}

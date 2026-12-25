import { lazy } from '../../lazy.ts';
import { MACRO_TOUR_KEY, loadRecord, record, shouldInvite } from '../../tour/record.ts';
import type { MacroPage } from '../page.ts';
import { asks, factsOf } from './facts.ts';
import type { SceneId } from './scenes.ts';
import type { MacroTour, Place } from './tour.ts';

/**
 * The way into the Macro view's tour: the one time it starts by itself, and the guide, whose first section it is, with its "Show me". The tour is fetched when it is first
 * wanted; only this much of it comes with the page. What the browser remembers of it is that it was shown and how it ended (tour/record.ts).
 */
/** A moment to see where the switch has led, and the longest the view waits for the tour's file before it opens without its strip (ms). */
const LOOK_AROUND = 700, MOUNT_WAIT = 1500;

export class TourDoor {
  #tour: MacroTour | null = null; #asked = 0;
  /** The one that is to begin by itself, while its file is on its way; `#late`: the visitor went to work before it came, so it does not begin any more. */
  #coming: Promise<MacroTour | null> | null = null; #late = false;
  constructor(private page: MacroPage, private host: { /** Whether it may start by itself on this page at all. */ readonly offered: boolean; guide(section: string): void; /** The Guide's key shows itself once: that is where the tour can be had again. */ hint(): void }) {}
  get running(): boolean { return this.#tour !== null; }

  /** The view is about to be opened. The first time, the tour's strip takes its place before that, so the chart has its height when it comes into sight. */
  async mount(): Promise<void> {
    if (!this.host.offered || this.#tour || !shouldInvite(loadRecord(MACRO_TOUR_KEY)) || document.querySelector('dialog[open]')) return;
    this.#late = false; const coming = this.#coming ??= this.#make(true).finally(() => { this.#coming = null; }); await Promise.race([coming, new Promise(done => window.setTimeout(done, MOUNT_WAIT))]);
    if (!this.#coming) return; const hands = new AbortController(); void coming.then(() => { hands.abort(); });
    for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, e => { if (e.isTrusted) this.#late = true; }, { capture: true, passive: true, signal: hands.signal });
  }
  /**
   * The view has landed: the tour begins once nothing lies over it. On a slow line its file may still be on its way. Then it begins when it comes,
   * but never under the hands of someone who has gone to work meanwhile: for them the Guide's key shows itself, and the tour waits for their next visit.
   */
  async landed(): Promise<void> {
    const { page } = this, since = performance.now(); if (this.#coming) { await this.#coming; if (this.#late) { if (page.shown && !this.#tour) this.host.hint(); return; } }
    const tour = this.#tour, from = performance.now(); if (!tour || tour.running) return;
    while (this.#tour === tour) {
      const free = page.shown && page.allDays.n > 0 && !page.chart.moving && !document.querySelector('dialog[open], .panel, .menu'), now = performance.now();
      if (free && now - since > LOOK_AROUND) { record('seen', Date.now(), MACRO_TOUR_KEY); tour.begin(); return; } if (now - from > 20_000) { tour.end('left'); return; }
      await new Promise(done => window.setTimeout(done, 120));
    }
  }
  /** Whether a part of it has something to show here. */
  can(part: SceneId): boolean { const { page } = this; return part === 'compass' ? page.compass.held !== null : part === 'coins' || part === 'signals' ? page.coin === 'BTC' : part !== 'before' || !page.allDays.n || asks(factsOf(page.coin, page.allDays).like); }
  /**
   * From the guide: all of it, or the part that shows one thing, with a key that leads `back` to where it was asked for. It waits
   * for the coin's history, and a moment longer for the price of today. A part this coin has nothing for is taken by the one all of them have.
   */
  async take(only?: SceneId, back?: () => void): Promise<void> {
    this.stop(); this.page.course.stop(); const asked = ++this.#asked, since = performance.now(), { page } = this;
    for (let waited = 0; (!page.allDays.n && waited < 20_000) || (!page.fresh && waited < 2500); waited = performance.now() - since) await new Promise(done => window.setTimeout(done, 80));
    if (asked !== this.#asked || !page.allDays.n || !page.shown) return; const tour = await this.#make(false, only && !this.can(only) ? 'then' : only, back); if (!tour) return;
    if (asked !== this.#asked) { tour.end('left'); return; } if (!only) record('seen', Date.now(), MACRO_TOUR_KEY); tour.begin();
  }
  stop(): void { this.#asked++; this.#late = true; this.#tour?.end('left'); }

  /** The screen was turned: the same scene once more, on the page as it is now. */
  async #turned(auto: boolean, only: SceneId | undefined, back: (() => void) | undefined, from: Place): Promise<void> {
    const asked = ++this.#asked, tour = await this.#make(auto, only, back, from); if (!tour) return; await new Promise(done => window.setTimeout(done, 250));
    if (asked !== this.#asked || !this.page.shown) { tour.end('left'); return; } tour.begin();
  }

  async #make(auto: boolean, only?: SceneId, back?: () => void, from?: Place): Promise<MacroTour | null> {
    const m = await lazy(() => import('./tour.ts')); if (!m || this.#tour || (auto && !from && this.#late)) return null;
    return this.#tour = new m.MacroTour(this.page, { auto, only, from, guide: back ?? (() => this.host.guide('macro-try')), ended: (how, took, began, turned) => { this.#tour = null; if (turned) { void this.#turned(auto && !took, only, back, turned); return; } if (!only && began) record(how === 'done' ? 'done' : 'dismissed', Date.now(), MACRO_TOUR_KEY); if (auto && began && !took) this.host.hint(); } });
  }
}

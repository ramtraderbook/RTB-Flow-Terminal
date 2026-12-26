import { t, tc } from '../i18n.ts';
import { el } from '../dom.ts';
import { lazy } from '../lazy.ts';
import { closeMenus } from '../menu.ts';
import { toast } from '../toast.ts';
import { MACRO_TOUR_KEY, loadRecord, shouldInvite } from '../tour/record.ts';
import { closePanel } from '../ui.ts';
import { viewKnob, type Knob, type KnobFeel } from './knob.ts';
import type { MacroDeps, MacroPage } from './page.ts';

/**
 * The switch between the page's two views, Live and Macro. It is all of the Macro view that the page loads by itself: the rest is fetched the
 * first time it is asked for (or when the pointer comes to the switch) and kept. Going there and back is one movement: the live view shrinks to
 * the point it is on sixteen years of history while the history opens around it, and the other way round.
 */
export type ViewName = 'live' | 'macro';
/** The live chart's stretch of time, its newest price, and where its plot and that price stand in the window. */
export interface LiveWindow { t0: number; t1: number; mark: number; box: DOMRect; y: number }
export interface SwitchHost extends Omit<MacroDeps, 'leave' | 'knob'> {
  /** The live view stops drawing while it is covered, and wakes again; its last picture stays on it. */
  covered(on: boolean): void;
  window(): LiveWindow;
  /** The live view's top bar, its panes and a phone's tabs (`rest`): put away while the other view shows. */
  readonly bar: HTMLElement; readonly main: HTMLElement; readonly rest: readonly HTMLElement[];
  /** The height of the bar along the page's foot, which stays under both views. */
  foot(): number;
  /** Open the page on another coin. */
  setCoin(coin: string): void;
  changed(now: ViewName): void;
}
/** `CLICK_MS`: what the knob takes to its next stop. The page goes once it has clicked there, so the one is seen to do the other. */
const MS = 950, TURN_MS = 700, CLICK_MS = 190, PARAM = 'view';
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Whether the page's address asks for the Macro view. */
export const asksForMacro = (search: string): boolean => new URLSearchParams(search).get(PARAM) === 'macro';

export class ViewSwitch {
  now: ViewName = 'live'; page: MacroPage | null = null;
  /** What a hand hears of the knob; null in silence. */
  feel: () => KnobFeel | null = () => null;
  readonly #told: ((page: MacroPage) => void)[] = [];
  /** Runs `then` with the Macro view once it is there: at once, or when it is first opened. */
  whenPage(then: (page: MacroPage) => void): void { if (this.page) then(this.page); else this.#told.push(then); }
  #deck: HTMLElement | null = null; readonly #knobs = new Set<Knob<ViewName>>(); #busy = false; #loading: Promise<MacroPage | null> | null = null;
  /** Where every knob stands, and whether that view is still on its way: one made meanwhile (the Macro bar's, the first time) joins the others there. */
  #at: ViewName = 'live'; #coming = false; #wish: { to: ViewName; coin: string | undefined; plain: boolean } | null = null;
  constructor(private host: SwitchHost) { window.addEventListener('resize', () => { if (this.now === 'macro') requestAnimationFrame(() => this.#lineUp()); }); }

  /** The switch in a deck of its own, for a full bar, and by itself for a phone's. */
  deck(): HTMLElement { return this.#deck = viewDeck(this.knob()); }
  knob(): HTMLElement {
    const l = viewKnob<ViewName>([{ id: 'live', word: t('Live'), tip: t('The Live view: the order books, trades and liquidations of the last hours and days') }, { id: 'macro', word: t('Macro'), tip: MACRO_TIP() }], this.#at, to => { if (to === 'live' && this.page) this.page.toLive(); else void this.go(to); }, () => this.feel());
    l.root.addEventListener('pointerenter', () => { void this.#load(); }, { once: true }); l.set(this.#at, this.#coming); this.#knobs.add(l); if (this.now === 'macro') requestAnimationFrame(() => this.#lineUp()); return l.root;
  }
  /** Fetch what the Macro view needs ahead of time (macro.ts). */
  warm(): void { this.#tourToo(true); void import('./macro.ts').then(m => m.warm(this.host.coin())).catch(() => { /* said when it is asked for */ }); }

  /** The view's tour is a file of its own. The first time it comes beside the view, so its strip is there as the view opens (tour/door.ts asks for it again, and says so where it cannot be had). */
  #tourToo(always = false): void { if (always || (this.host.tours && shouldInvite(loadRecord(MACRO_TOUR_KEY)))) void import('./tour/tour.ts').catch(() => {}); }
  #load(): Promise<MacroPage | null> {
    if (!this.#loading) this.#tourToo();
    return this.#loading ??= lazy(() => import('./macro.ts')).then(m => {
      if (!m) { this.#loading = null; return null; }
      const page = this.page = new m.MacroPage({ store: this.host.store, coin: () => this.host.coin(), leave: coin => { void this.go('live', coin); }, guide: section => this.host.guide(section), appearance: () => this.host.appearance(), daily: this.host.daily, members: this.host.members, tours: this.host.tours, knob: () => this.knob(), barsMoved: () => { this.host.barsMoved(); } });
      document.body.append(page.root); for (const then of this.#told.splice(0)) then(page); return page;
    });
  }

  /** Show the other view. `coin`: the live view on that coin (where it is another, the page opens on it). `quick`: without the movement. `plain`: to be shown something there, so its tour does not start by itself. */
  async go(to: ViewName, coin?: string, quick = false, plain = false): Promise<void> {
    // Turned again before the page is there, the knob turns all the same, and the page follows it once it can.
    if (this.#busy) { this.#wish = { to, coin, plain }; this.#turn(to, true); return; }
    if (to === this.now) return;
    const held = document.activeElement?.closest('.mc-views') !== null && document.activeElement !== null; let gone = false;
    this.#busy = true; this.#turn(to, to === 'macro');
    try {
      const landed = quick || still() ? null : new Promise(done => window.setTimeout(done, CLICK_MS)), page = await this.#load(); if (page && to === 'macro' && !plain) await page.tour.mount(); await landed;
      if (!page) { delete document.documentElement.dataset.view; toast(t('The Macro view could not be loaded. Check your connection and try again.')); return; }
      if (to === 'macro') await this.#enter(page, quick); else gone = await this.#leave(page, coin, quick);
    } finally {
      const wish = this.#wish; this.#busy = false; this.#wish = null;
      if (!gone && wish && wish.to !== this.now) void this.go(wish.to, wish.coin, false, wish.plain); else { if (!gone) this.#turn(this.now); if (held) this.#hold(); }
    }
  }

  async #enter(page: MacroPage, quick: boolean): Promise<void> {
    const from = this.host.window(), main = this.host.main, moves = !quick && !still() && from.t1 > from.t0 && from.box.width > 1;
    closeMenus(); closePanel();
    page.root.style.setProperty('--mc-foot', `${this.host.foot()}px`);
    this.now = 'macro'; this.host.covered(true); if (moves) main.classList.add('mc-shrinking');
    this.#put(true); this.#say(); const ready = page.show(); this.#lineUp(); if (moves) turnOver(page.bar.root, true);
    if (!moves) { await ready; void page.tour.landed(); return; }
    // The live view stays on top while the history loads (a moment, the first time), then shrinks into it.
    await Promise.race([ready, new Promise(done => window.setTimeout(done, 2500))]); if (page.chart.days.n && !this.#wish) this.#turn('macro');
    if (page.chart.days.n && !page.folded) { const start = over(page, from); page.chart.view.t0 = start.t0; page.chart.view.t1 = start.t1; page.begin(MS); await this.#move(page, from); }
    this.#settle(); void page.tour.landed();
  }
  /** True where the page itself opens again, on another coin. */
  async #leave(page: MacroPage, coin?: string, quick = false): Promise<boolean> {
    if (coin !== undefined && coin !== this.host.coin()) { address(false); this.host.setCoin(coin); return true; }
    const from = this.host.window(); page.quiet();
    if (!quick && !still() && from.t1 > from.t0 && from.box.width > 1 && page.chart.days.n && !page.folded) {
      this.host.main.classList.add('mc-shrinking'); const end = over(page, from); page.chart.go(end.t0, end.t1, MS); await this.#move(page, from);
    }
    this.now = 'live'; this.#put(false); this.#settle(); page.hide(); this.host.covered(false); this.#say(); if (!quick) turnOver(this.host.bar, false); return false;
  }
  /**
   * The Macro bar's switch stands on the very spot the live view's does, so it can be turned back under the same finger: its deck as large as that
   * one however much either bar is drawn in, and on a touch screen whose live bar is one row, moved along to its place there.
   */
  #lineUp(): void {
    const root = this.page?.root.style, tall = this.#deck?.offsetHeight ?? 0; if (root) { root.setProperty('--mc-view-zoom', this.host.bar.style.getPropertyValue('--bar-zoom') || '1'); if (tall > 20) { root.setProperty('--mc-deck', `${tall}px`); root.setProperty('--mc-views', `${this.#deck!.querySelector<HTMLElement>('.mc-views')!.offsetHeight}px`); } }
    const [mine, theirs] = [this.page?.bar.root, this.host.bar].map(b => b?.querySelector<HTMLElement>('.tb-bar > .mc-views, .tb-time > .mc-views')?.getBoundingClientRect() ?? null); if (!this.page) return;
    const by = mine && theirs && theirs.width && Math.abs(mine.top - theirs.top) < 20 ? theirs.left - mine.left : 0; if (Math.abs(by) < 0.5) return;
    const bar = this.page.bar.root, was = parseFloat(bar.style.getPropertyValue('--mc-views-on')) || 0; bar.style.setProperty('--mc-views-on', `${Math.max(0, was + by).toFixed(1)}px`);
  }
  #settle(): void { const m = this.host.main; m.classList.remove('mc-shrinking'); m.style.transform = m.style.opacity = ''; }

  /** Draw the live view as large as its stretch of time is on the history at each moment, over the place it has there. */
  #move(page: MacroPage, from: LiveWindow): Promise<void> {
    const main = this.host.main, home = main.getBoundingClientRect(), chart = page.chart, at = chart.root.getBoundingClientRect(), left = from.box.left - home.left, up = from.y - home.top;
    return new Promise(done => {
      const start = performance.now(), tick = (): void => {
        const v = chart.view, w = chart.plotW, x = at.left + v.xOf(from.t0, w), s = (v.xOf(from.t1, w) - v.xOf(from.t0, w)) / from.box.width;
        // The live chart's own height at first, the history's once it is small: between them, from the one to the other.
        const e = Math.min(1, Math.max(0, (1 - s) / 0.75)), y = (1 - e) * from.y + e * (at.top + v.yOf(from.mark, chart.plotH));
        main.style.transform = `translate(${(x - left * s - home.left).toFixed(2)}px, ${(y - up * s - home.top).toFixed(2)}px) scale(${s.toFixed(5)})`;
        main.style.opacity = Math.min(1, Math.max(0, (s - 0.03) / 0.22)).toFixed(3);
        if (chart.moving && performance.now() - start < MS * 5) requestAnimationFrame(tick); else done();
      };
      tick();
    });
  }
  /** The live view's parts are out of sight and out of reach while the history shows, and the page's address says which view is on. */
  #put(away: boolean): void { if (away) document.documentElement.dataset.view = 'macro'; else delete document.documentElement.dataset.view; for (const n of [this.host.bar, this.host.main, ...this.host.rest]) n.inert = away; address(away); }
  #say(): void { this.host.changed(this.now); }
  /** Every knob there is stands at `at`: both bars have one, and one of them takes over from the other in the middle of the movement. `coming`: that view is not there yet, and its lamp runs. */
  #turn(at: ViewName, coming = false): void { this.#at = at; this.#coming = coming; for (const l of this.#knobs) l.set(at, coming); }
  /** The keyboard's place goes with the knob: the one it was on is out of reach now. */
  #hold(): void { for (const l of this.#knobs) if (l.root.getClientRects().length && !l.root.closest('[inert]')) l.root.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true }); }
}

/** The stretch of time the history's chart shows when the live view on it stands exactly where it stands in the window: where the movement begins and ends, so neither end jumps. */
function over(page: MacroPage, from: LiveWindow): { t0: number; t1: number } { const per = (from.t1 - from.t0) / from.box.width, t0 = from.t0 - (from.box.left - page.chart.root.getBoundingClientRect().left) * per; return { t0, t1: t0 + page.chart.plotW * per }; }

function address(macro: boolean): void {
  const url = new URL(location.href); if (macro) url.searchParams.set(PARAM, 'macro'); else url.searchParams.delete(PARAM);
  if (url.href !== location.href) window.history.replaceState(window.history.state, '', url);
}
/** The decks of a bar turn over one after another, as the figures of a departure board do; the switch itself stays where it is. */
function turnOver(bar: HTMLElement, down: boolean): void {
  if (still()) return;
  [...bar.children].forEach((d, i) => { if (d instanceof HTMLElement) d.style.setProperty('--turn-at', String(i)); });
  bar.classList.toggle('up', !down); bar.classList.add('mc-turning'); window.setTimeout(() => bar.classList.remove('mc-turning', 'up'), TURN_MS);
}

const MACRO_TIP = (): string => t('The Macro view: the whole price history, where the coins last moved, the cycle indicators and the drawing tools');
/** The switch in its deck: the first of both bars, at the same place in each. */
export function viewDeck(knob: HTMLElement): HTMLElement { const box = el('fieldset', { class: 'deck deck-view' }, el('legend', { textContent: tc('View', 'Live or Macro') }), knob); box.dataset.deck = 'view'; return box; }

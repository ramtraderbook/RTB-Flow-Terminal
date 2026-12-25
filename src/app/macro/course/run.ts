import './course.css';
import { t } from '../../i18n.ts';
import { shortcuts } from '../../keys.ts';
import { matchShortcut } from '../../shortcuts.ts';
import type { MacroPage } from '../page.ts';
import type { MacroSettings } from '../state.ts';
import type { ChainSeries } from '../data.ts';
import { loadChain, loadCost, loadLeft } from '../load.ts';
import { Board } from './board.ts';
import { chapter as hindsight, watched } from './chapters/hindsight.ts';
import { makeControl } from './controls.ts';
import { COURSE_KEY, OLD_KEY, readKept } from './kept.ts';
import { ORDER, place, type ChapterId } from './order.ts';
import { Panel, type Put } from './panel.ts';
import { CHAPTERS, NEW, Play, type Kept } from './play.ts';
import { Truth, type Needs } from './truth.ts';
import { END, type Answer, type Chapter, type Scene } from './types.ts';

/**
 * The course while it runs. It has the chart to itself: the page's bar and what is written over the chart step aside, the settings are lent
 * (state.ts `lend`), and the questions draw on the chart's own canvases (board.ts). Whichever way it ends, the page is as it was, and the course is taken
 * up again where it was left. Its first page needs the price alone; what a chapter stands on is fetched when it is opened, and quietly a little before.
 */
export interface CourseHow { /** `restore`: the page is to be as it was before; otherwise it has already gone on to something else. */ ended(restore: boolean): void }
/** The price alone, as one line on a scale of multiples: a coin that doubles goes up by as much anywhere on it. */
const PLAIN: Partial<MacroSettings> = { on: [], dyed: false, holders: 'off', ladder: false, turns: false, halvings: false, woke: false, stay: false, fold: '', measure: '', scale: 'log', grain: 'auto', tray: false, compass: { on: false, line: false, rails: false, stripes: false } };
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class MacroCourse {
  readonly panel: Panel; board: Board | null = null; play: Play | null = null; readonly #off = new AbortController();
  #over = false; #at: 'cover' | 'chapter' | 'last' = 'cover'; #you = ''; #put: Put | null = null;
  /** Whoever was the chart's guest before, and is again afterwards. */
  #host: MacroPage['chart']['guest'] = null;
  readonly #before: { t0: number; t1: number; p0: number; p1: number };

  constructor(private page: MacroPage, private how: CourseHow, private first?: ChapterId) {
    const v = page.chart.view; this.#before = { t0: v.t0, t1: v.t1, ...page.chart.prices };
    this.panel = new Panel({ back: () => this.#back(), list: () => this.#list(), leave: () => this.end(), open: id => this.open(id), last: () => { this.#at = 'last'; this.#show(); }, take: (a, said) => this.take(a, said), on: () => this.on(), forget: () => { this.play = new Play(this.play!.T, NEW); this.#save(); try { window.localStorage.removeItem(OLD_KEY); } catch { /* storage unavailable */ } this.#list(); } });
  }

  begin(): void {
    const { page } = this, { chart } = page; page.quiet(); if (page.replaying) page.toggleReplay();
    page.settings.lend(PLAIN); if (chart.flat !== 0) chart.turnTo(null, 0); chart.led = chart.plain = true; chart.pointer = null;
    page.root.dataset.course = ''; page.root.append(this.panel.root); page.barsMoved(); chart.resize(); chart.invalidate(); this.#listen();
    const T = new Truth(page.allDays); this.play = new Play(T, this.#read()); this.board = new Board(page, T, still()); chart.root.append(this.board.root); this.#host = chart.guest; chart.guest = this.board; if (this.first) this.open(this.first); else this.#show();
  }

  // ---- what the chapters stand on --------------------------------------------------------------------------------------------------

  /** Fetch it, each file once while the page is open; whether all of it came. */
  async #bring({ chain = [], cost, left }: Needs): Promise<boolean> {
    const { T } = this.play!, [c, l, ...s] = await Promise.all([cost ? loadCost('cost') : null, left ? loadLeft('left') : null, ...chain.map(id => loadChain(id))] as const);
    T.give({ chain: new Map(chain.flatMap((id, i): [string, ChainSeries][] => { const q = s[i]; return q ? [[id, q]] : []; })), ...(c ? { cost: c } : {}), ...(l ? { left: l } : {}) }); return T.has({ chain, ...(cost ? { cost } : {}), ...(left ? { left } : {}) });
  }
  /** A chapter whose numbers aren't there yet: said, and shown as soon as they are. */
  async #fill(c: Chapter): Promise<void> {
    const { panel } = this, here = (): boolean => !this.#over && this.#at === 'chapter' && this.play!.chapter === c; panel.wait(); if (!this.board!.scene) this.board!.show(this.#all());
    const came = await this.#bring(c.needs); if (!here()) return; if (came) this.#show(); else panel.failed(() => { if (here()) void this.#fill(c); });
  }
  /** While somebody reads: the numbers of the chapter that comes next, and of those done, whose sentences are then said anew. */
  #ahead(): void {
    window.clearTimeout(this.#soon); this.#soon = window.setTimeout(async () => {
      const play = this.play!, at = this.#at === 'chapter' && play.chapter ? ORDER[place(play.chapter.id)] : play.next; for (const c of CHAPTERS) if ((c.id === at || c.id in play.done) && !play.T.has(c.needs)) await this.#bring(c.needs);
      if (!this.#over && play === this.play && play.renew()) { this.#save(); if (this.#at === 'cover') this.#show(); }
    }, 1500);
  }
  #soon = 0;

  // ---- the dialogue ----------------------------------------------------------------------------------------------------------------

  /** A chapter: from where it was left, or from its first question. */
  open(id: ChapterId): void { this.play!.open(id); this.#at = 'chapter'; this.#you = ''; this.#save(); this.#show(); }
  #list(): void { this.on(false); this.#at = 'cover'; this.#you = ''; this.#show(); }
  #back(): void { const play = this.play!; if (this.#at !== 'chapter' || !play.canBack) { this.#list(); return; } play.back(); this.#you = ''; this.#save(); this.#show(); }
  on(show = true): void { const play = this.play!, read = play.held !== null; if (read) { play.on(); this.#save(); } if (show) this.#show(read); }
  /** An answer, and how it stands over the reply. */
  take(a: Answer, said: string): void {
    const play = this.play!, board = this.board!, put = this.#put!, v = play.answer(a); this.#you = said; this.#save(); if (!play.held) { this.#show(); return; }
    this.panel.held(play, { ask: put.ask, you: said }, a, v); if (v.look) board.show(v.look); this.#bars();
  }
  /** What there is to show now. The control of a question is made once the chart shows its scene. `read`: the last reply has just been gone on from. */
  #show(read = false): void {
    const play = this.play!, board = this.board!, panel = this.panel; if (this.#at === 'chapter' && play.chapter && !play.T.has(play.chapter.needs)) { void this.#fill(play.chapter); return; } this.#bars(); this.#ahead(); if (this.#at === 'last') { const c = play.ctx, own = watched(c); panel.last(play, own); board.show(own ? hindsight.questions.since!.scene(c) : this.#all()); return; } if (this.#at === 'cover' || !play.chapter) { panel.cover(play); board.show(this.#all()); return; }
    if (play.id === END) { panel.end(play); if (!board.scene || board.scene.blind) board.show(this.#all()); return; }
    const q = play.question!, c = play.ctx, k = q.control(c), put = this.#put = { you: this.#you, reply: play.reply, read, lead: q.lead?.(c) ?? '', ask: q.ask(c), dk: k.do === 'words' ? '' : q.dk ? q.dk(c) : t('I don’t know'), opening: play.met === 1 && !play.reply };
    panel.question(play, put, () => { board.show(q.scene(c)); return makeControl(k, { c, board, draft: d => panel.draft(d), take: (a, said) => this.take(a, said), sentence: { tapped: play.words, tap: id => { play.tap(id); this.#save(); return play.word(id); }, passed: () => play.passed() } }); });
  }
  /** The whole history up to today. */
  #all(): Scene { const last = this.play!.T.days.n - 1; return { from: 0, to: last, cut: last }; }
  #bars(): void { const play = this.play!; window.setTimeout(() => { if (!this.#over) this.panel.progress(play.done, this.#at === 'chapter' && play.chapter ? play.chapter.id : null, play.share); }, 60); }

  #read(): Kept { const days = this.page.allDays.n; try { const { localStorage } = window; return readKept(localStorage.getItem(COURSE_KEY), days, localStorage.getItem(OLD_KEY)); } catch { return NEW; } }
  #save(): void { try { window.localStorage.setItem(COURSE_KEY, JSON.stringify(this.play!.kept)); } catch { /* storage unavailable: it lasts as long as the page */ } }

  // ---- the keyboard ----------------------------------------------------------------------------------------------------------------

  /** The view's own keys rest while the course has the chart, but the screenshot's; Escape leaves it, Enter takes what is chosen. */
  #listen(): void {
    const { signal } = this.#off, busy = (): boolean => document.querySelector('dialog[open], .menu, .panel') !== null;
    window.addEventListener('keydown', e => {
      if (busy()) return; if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.end(); return; }
      if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return; } if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && this.panel.enter()) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, { capture: true, signal });
    // One of the page's own still works: the course has no bar, so the key is the only way to take a picture of it.
    const picture = (e: KeyboardEvent): boolean => matchShortcut(e, false, shortcuts())?.action.kind === 'screenshot';
    document.addEventListener('keydown', e => { if (!busy() && !e.ctrlKey && !e.metaKey && !e.altKey && !picture(e)) e.stopPropagation(); }, { signal });
  }

  /** Everything goes back to its place. The answers are kept. */
  end(restore = true): void {
    if (this.#over) return; this.#over = true; this.#off.abort(); window.clearTimeout(this.#soon); const { page } = this, { chart } = page, b = this.#before; if (this.play) this.on(false);
    this.panel.remove(); this.board?.end(); if (this.board && chart.guest === this.board) chart.guest = this.#host; chart.led = chart.plain = false; delete page.root.dataset.course; page.setAsOf(null); page.settings.lend(null); const m = page.settings.state.measure; if (m) page.measure(m); page.refresh();
    page.barsMoved(); chart.resize(); if (restore) Object.assign(chart.view, b); chart.invalidate(); if (restore) chart.over.focus({ preventScroll: true }); this.how.ended(restore);
  }
}

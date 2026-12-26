import { lately } from '../away/times.ts';
import { awayBlock } from '../away/view.ts';
import type { BarSwitch } from '../bar/editor.ts';
import { compactBar } from '../device.ts';
import { el } from '../dom.ts';
import { clockYear } from '../format.ts';
import { explain, questionButton } from '../help.ts';
import { t } from '../i18n.ts';
import { closeSheet } from '../sheet.ts';
import { button, heading, note, openPanel, switchRow, type Panel } from '../ui.ts';
import { ArgusRing, arrowIcon, markIcon } from './argus-clock.ts';
import { argusHelp } from './argus-help.ts';
import { arrowOf, type NoNews } from './argus-news.ts';
import { newsWords } from './argus-news-words.ts';
import type { ArgusNotice } from './argus-notice.ts';
import { changeWords, moveOf, spanOf } from './argus-stripe-words.ts';
import { countFor, counts, endOf, formOf, leftOf, type Known } from './argus-state.ts';
import { ARGUS, clockWords, countWords, endWords, kindCount, kindName, kindShort, manyWords, moveText, neverSays, sinceWords, untilWords, type Says } from './argus-words.ts';
import { ARGUS_HOLDS, type ArgusNews, type ArgusWarning } from './files.ts';

/** What the panel and the cards are told, and what they ask for (argus.ts). */
export interface PanelHost {
  says(): Says | null;
  known(): Known | null;
  /** The moment shown, and the oldest one the list goes back to. */
  at(): number;
  since(): number;
  /** What else it had said by then, the oldest first, or why there is no list of it; and that the list was looked at. */
  news(): readonly ArgusNews[] | NoNews;
  looked(): void;
  /** The switch of its stripe in the bottom bar, where there is such a bar. */
  stripeSwitch(): BarSwitch | null;
  readonly notice: ArgusNotice;
  /** Whether the page's sounds are on. */
  sounds(): boolean;
  /** Bring a moment to the live chart, beside the panel where that stands over its middle. */
  go(at: number, panel: () => { readonly left: number; readonly right: number } | null): Promise<void>;
  /** Other marks are to be lit. */
  relight(): void;
}
type Build = (tools: HTMLElement, body: HTMLElement) => void;
/** What is open: `card`: the warnings of the mark it was opened from, null for the panel; `list` and `words`: what it was last written with. */
interface Open { panel: Panel | null; readonly build: Build; readonly card: readonly ArgusWarning[] | null; list: Known['list'] | null; words: string }
/** The warnings the panel shows and the news, how many more a press adds, and under how many warnings it says since when they are kept. */
const ROWS = 10, NEWS_ROWS = 6, MORE = 20;
/** What a row speaks of: a warning, or the minute of a piece of news. */
interface Row { readonly t: number; readonly news: boolean }
const sameRow = (a: Row | null, b: Row | null): boolean => a?.t === b?.t && a?.news === b?.news;
/** How long the chart shows the place a row led to, once the panel has gone. */
const SHOWN_MS = 5_000;

/**
 * What Argus's clock and its stripe open, and what a mark on the time axis does, in the page's own panel frame. The panel: what runs, or when Argus last looked,
 * its switches, what else it has said, and the last warnings, each leading to its place. A card: one warning, or the few that stand in one mark, beside their
 * hours. Both are written again only when what they say has changed. What they say: argus-words.ts, argus-news-words.ts.
 */
export class ArgusPanels {
  #open: Open | null = null;
  #rows = ROWS; #told = NEWS_ROWS; #anchor: HTMLElement | null = null; #closed = { t: 0, at: -Infinity };
  /** The row pointed at, and the one that was pressed: their marks are lit. */
  #over: Row | null = null; #shown: Row | null = null; #fade: ReturnType<typeof setTimeout> | undefined;
  constructor(private host: PanelHost) {}

  /** Whether the panel is open, with its lists. */
  get listed(): boolean { return this.#open?.panel != null && this.#open.card === null; }
  /** The panel of its clock or its stripe (`key`), or away with it. */
  toggle(key: HTMLElement): void {
    if (this.#open?.panel?.anchor === key) { this.#open.panel.close(); return; }
    this.#rows = ROWS; this.#told = NEWS_ROWS; this.#start(key, 380, this.#panel, null);
  }
  /** The card of the warnings in a mark, beside `box`. A press on the mark whose card is open has closed it already, as a press anywhere outside it does: it stays closed. */
  card(set: readonly ArgusWarning[], box: { left: number; right: number; top: number; bottom: number }, began: number): void {
    if (this.#closed.t === set[0]!.t && began - this.#closed.at < 50) return;
    const anchor = this.#anchor ??= document.body.appendChild(el('div')); Object.assign(anchor.style, { position: 'fixed', pointerEvents: 'none', left: `${box.left}px`, top: `${box.top}px`, width: '1px', height: '1px' });
    this.#start(anchor, set.length > 1 ? 360 : 300, this.#card, set).placeNear(box);
  }
  #start(anchor: HTMLElement, width: number, build: Build, card: readonly ArgusWarning[] | null): Panel {
    this.#light(null, null); const next: Open = { panel: null, build, card, list: this.host.known()?.list ?? null, words: '' };
    const panel = next.panel = openPanel(anchor, { title: ARGUS, width, onClose: () => { if (card) this.#closed = { t: card[0]!.t, at: performance.now() }; if (this.#open === next) this.#open = null; this.#light(null, null); } }, (tools, body) => { this.#open = next; build(tools, body); });
    next.words = this.#words(); this.host.relight(); return panel;
  }
  /** Whether it says something else now: then it is written again. */
  sync(): void {
    const o = this.#open; if (!o?.panel) return; const list = this.host.known()?.list ?? null; if (!this.host.says() || o.card && !this.#set().length) { o.panel.close(); return; }
    const words = this.#words(); if (list === o.list && words === o.words) return; o.list = list; o.words = words; o.panel.render(o.build);
    // The row under the pointer may be another one now.
    const row = o.panel.body.querySelector<HTMLElement>('.ar-row[data-t]:hover'); this.#light(row ? { t: Number(row.dataset.t), news: row.classList.contains('ar-told') } : null, this.#shown);
  }
  /** All in it that changes by itself or by a switch elsewhere, the list aside. */
  #words(): string {
    const says = this.host.says(), at = this.host.at(), { notice } = this.host;
    if (!this.#open?.card) { const news = this.host.news(); return `${says ? clockWords(says) : ''}|${notice.on}|${notice.reaches(this.host.sounds())}|${this.#rows}|${this.#told}|${typeof news === 'string' ? news : `${news.length} ${news.at(-1)?.t}`}|${JSON.stringify(this.host.stripeSwitch())}`; }
    return this.#set().map(w => `${endOf(w, at)}${this.#left(w)}`).join();
  }
  /** The marks to light: a card's, or that of a row. */
  lit(): { readonly from: number; readonly to: number; readonly card: boolean } | null {
    const set = this.#open?.card, one = this.#over ?? this.#shown; return set ? { from: set[0]!.t, to: set[set.length - 1]!.t, card: true } : one === null || one.news ? null : { from: one.t, to: one.t, card: false };
  }
  /** The minute to light, that of a row of the news. */
  minute(): number | null { const one = this.#over ?? this.#shown; return one?.news ? one.t : null; }
  #light(over: Row | null, shown: Row | null): void { clearTimeout(this.#fade); if (sameRow(over, this.#over) && sameRow(shown, this.#shown)) return; this.#over = over; this.#shown = shown; this.host.relight(); }

  /** The card's warnings as they are known now: their figures may have come since it was opened. */
  #set(): readonly ArgusWarning[] { const set = this.#open?.card, list = this.host.known()?.list; return set && list ? list.filter(w => set.some(s => s.t === w.t && s.kind === w.kind)) : []; }
  /** The minutes a warning still has; none are counted in a replay, which may stand still. */
  #left(w: ArgusWarning): number | null { return this.host.says() === 'replay' ? null : leftOf(w, this.host.at()); }

  // ---- the panel ----
  #panel: Build = (tools, body) => {
    const { notice } = this.host, says = this.host.says(), list = this.host.known()?.list ?? null; if (!says) return; const again = (): void => { this.sync(); };
    tools.append(this.#question()); body.append(this.#state(says), awayBlock('argus', t('When Argus warns'), { lead: () => list ? lately(list.map(w => w.t), this.host.since(), this.host.at()) : [], follows: true }), notice.row(again, t('A sound and a message from this page'))); if (notice.on && !notice.reaches(this.host.sounds())) body.append(note(t('Sounds and Notify are both off now, so nothing comes through.')));
    const stripe = this.host.stripeSwitch(); if (stripe) body.append(switchRow(stripe.name, stripe.tip, stripe.on, on => { stripe.set(on); })); body.append(...this.#news());
    if (!list) return; const shown = list.slice(-this.#rows).reverse(), rest = list.length - shown.length, [all, ...kinds] = counts(list), said = [...(list.length ? [] : [t('None so far.')]), ...(all ? [countWords(all)] : []), ...(list.length < ROWS ? [`${sinceWords(this.host.since())}.`] : [])].join(' ');
    body.append(heading(t('Recent warnings')), ...(said ? [note(said)] : []), ...(kinds.length ? [el('p', { class: 'panel-note ar-kinds' }, ...kinds.map(c => el('span', { textContent: kindCount({ ...c, kind: c.kind! }) })))] : []), ...(shown.length ? [this.#table(shown)] : []),
      ...(rest ? [button(t('Show {n} earlier', { n: Math.min(rest, MORE) }), () => { this.#rows += MORE; this.sync(); }, '', 'ar-more')] : []));
  };
  /** What else it said, the newest first; nothing of it where there is no such list. */
  #news(): HTMLElement[] {
    const news = this.host.news(), head = heading(t('Recent anomalies')); if (news === 'absent') return []; if (typeof news === 'string') return [head, note(news === 'loading' ? t('Loading…') : t('This list cannot be loaded right now.'))]; this.host.looked();
    const shown = news.slice(-this.#told).reverse(), rest = news.length - shown.length;
    return [head, shown.length ? el('div', { class: 'ar-table' }, ...shown.map(n => this.#happened(n))) : note(t('None so far.')), ...(rest ? [button(t('Show {n} earlier', { n: Math.min(rest, MORE) }), () => { this.#told += MORE; this.sync(); }, '', 'ar-more')] : [])];
  }
  /** One of them: which way, what and when, and how far the price went. One of Bitcoin leads to its minute on the map. */
  #happened(n: ArgusNews): HTMLElement {
    const words = newsWords(n), when = clockYear(n.t), change = changeWords(n), said = [arrowIcon(arrowOf(n)), el('span', { textContent: words }), small(when), ...(change ? [el('span', { class: 'ar-size', textContent: moveOf(n) }), el('span', { class: 'ar-size muted', textContent: spanOf(n) })] : [])];
    if (n.coin !== 'BTC') return el('div', { class: 'ar-row ar-told' }, ...said);
    const row = el('button', { type: 'button', class: 'coin-row ar-row ar-told', tip: t('Show on the map'), ariaLabel: `${[words, change, when].filter(Boolean).join(', ')}. ${t('Show on the map')}` }, ...said); this.#leads(row, { t: n.t, news: true }, n.kind); return row;
  }
  /** A row that lights what it speaks of while it is pointed at, and leads there. */
  #leads(row: HTMLElement, to: Row, kind: string): void {
    row.dataset.t = String(to.t); row.dataset.focus = `${to.t}|${kind}`; row.onclick = () => { void this.#go(to); }; row.onfocus = row.onpointerenter = () => { this.#light(to, this.#shown); }; row.onblur = row.onpointerleave = () => { this.#light(null, this.#shown); };
  }
  /** What runs and until when; or how it stands with Argus. */
  #state(says: Says): HTMLElement {
    const ring = new ArgusRing(), now = typeof says === 'object' ? says : null; ring.turn(says);
    const lines = now?.running.length ? [...now.running.flatMap(w => [strong(kindName(w.kind)), small(untilWords(leftOf(w, this.host.at()), w.t + ARGUS_HOLDS))]), small(neverSays()), ...(now.overdue ? [small(clockWords({ ...now, running: [] }))] : [])]
      : [strong(clockWords(says)), ...(says === 'replay' ? [small(t('Below are the warnings known at this moment of the replay.'))] : now?.overdue ? [small(t('No new warning can come until Argus checks again.'))] : [])];
    return el('div', { class: 'ar-state' }, ring.root, el('div', {}, ...lines));
  }

  // ---- a card ----
  #card: Build = (_, body) => {
    const set = this.#set(), last = set[set.length - 1], list = this.host.known()?.list; if (!last || !list) return; const one = set.length === 1, at = this.host.at(), end = endOf(last, at);
    if (one) body.append(el('div', { class: 'ar-one' }, strong(kindName(last.kind)), small(clockYear(last.t)), this.#bars(last),
      el('p', { class: 'ar-end' }, markIcon(formOf(set)), el('span', { textContent: endWords(end, this.#left(last)) })), ...(last.before === null && (end === 'runs' || end === 'soon') ? [small(t('Its figures appear in a few minutes.'))] : [])));
    else body.append(el('div', { class: 'ar-one' }, strong(manyWords(set.length))), this.#table([...set].reverse()));
    const count = countFor(list, last.kind); body.append(...(one && count ? [note(countWords(count))] : []), note(neverSays()));
  };
  /** The two hours of one warning, on one scale. */
  #bars(w: ArgusWarning): HTMLElement { const max = Math.max(w.before ?? 0, w.after ?? 0); return el('div', { class: 'ar-bars' }, small(t('The hour before')), ...size('before', w.before, max), small(t('The hour after')), ...size('after', w.after, max)); }

  // ---- what both have ----
  /** The warnings one below the other, the two hours of all of them on one scale. */
  #table(rows: readonly ArgusWarning[]): HTMLElement {
    const max = Math.max(0, ...rows.map(w => Math.max(w.before ?? 0, w.after ?? 0))), at = this.host.at();
    const root = el('div', { class: 'ar-table' }, el('div', { class: 'ar-legend' }, el('i', { class: 'ar-bar before' }), small(t('The hour before')), el('i', { class: 'ar-bar after' }), small(t('The hour after'))), ...rows.map(w => {
      const end = endWords(endOf(w, at), this.#left(w)), when = clockYear(w.t);
      const row = el('button', { type: 'button', class: 'coin-row ar-row', tip: `${end} ${t('Show on the map')}`, ariaLabel: `${kindName(w.kind)}, ${when}. ${t('The hour before')}: ${figure(w.before)}. ${t('The hour after')}: ${figure(w.after)}. ${end}` },
        markIcon(formOf([w])), el('span', { textContent: kindShort(w.kind) }), small(when), ...size('before', w.before, max), ...size('after', w.after, max));
      this.#leads(row, { t: w.t, news: false }, w.kind); return row;
    })); return root;
  }
  /** To a row's place on the chart. A phone's sheets cover that, and the way over from the Macro view closes the panel: it is lit for a moment then. */
  async #go(to: Row): Promise<void> {
    const root = this.#open?.panel?.root; if (compactBar()) { this.#open?.panel?.close(); closeSheet(); }
    await this.host.go(to.t, () => root?.isConnected ? root.getBoundingClientRect() : null);
    const open = this.#open?.panel != null; this.#light(open ? this.#over : null, to); if (!open) this.#fade = setTimeout(() => { this.#light(null, null); }, SHOWN_MS);
  }
  /** The "?" at its name: what Argus is, with its figure, at the top of the panel (as help.ts does for the page's own). */
  #question(): HTMLButtonElement {
    const q = questionButton(ARGUS), text = (): Element | null => q.closest('.panel')?.querySelector('.help-inline[data-topic="argus"]') ?? null;
    queueMicrotask(() => { if (text()) q.classList.add('open'); });
    q.onclick = event => {
      event.stopPropagation(); const panel = this.#open?.panel, shown = text(); if (!panel) return;
      if (shown) shown.remove(); else { const box = el('div', { class: 'help-inline' }); box.dataset.topic = 'argus'; explain(box, argusHelp()); panel.body.prepend(box); panel.body.scrollTop = 0; }
      q.classList.toggle('open', !shown); panel.reposition();
    };
    return q;
  }
}
const strong = (text: string): HTMLElement => el('p', { class: 'ar-strong', textContent: text }), small = (text: string): HTMLElement => el('span', { class: 'ar-small muted', textContent: text });
const figure = (v: number | null): string => v === null ? '–' : moveText(v);
/** How big an hour was: its bar and its figure. */
function size(which: 'before' | 'after', v: number | null, max: number): HTMLElement[] {
  const bar = el('i', { class: `ar-bar ${which}` }); bar.style.width = v === null || max <= 0 ? '0' : `${Math.max(1.5, v / max * 100)}%`; return [el('span', { class: `ar-track ${which}` }, bar), el('span', { class: `ar-size ${which}`, textContent: figure(v) })];
}

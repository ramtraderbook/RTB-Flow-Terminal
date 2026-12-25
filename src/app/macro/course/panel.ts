import { t, tc, tn } from '../../i18n.ts';
import { el, setHidden } from '../../dom.ts';
import { lastWord, type Asked, type Draft } from './controls.ts';
import { ORDER, PARTS, place, type ChapterId } from './order.ts';
import { CHAPTERS, type Done, type Play } from './play.ts';
import { END, type Answer, type Chapter, type Memory, type Verdict } from './types.ts';

/**
 * The course's side of the dialogue: what was said last, the question, how it is answered, and one key to go on, always in the same place. Beside the
 * chart where there is the width, under it on an upright screen. It knows nothing of the numbers: the run (run.ts) tells it what to say.
 */
export interface PanelHost { back(): void; list(): void; leave(): void; open(id: ChapterId): void; last(): void; take(a: Answer, said: string): void; on(): void; forget(): void }
/** A question as it is put. */
export interface Put { readonly you: string; readonly reply: string; /** It was read already, with something to look at beside it. */ readonly read: boolean; readonly lead: string; readonly ask: string; readonly dk: string; readonly opening: boolean }

/** A number and its per cent sign stay on one line. */
const one = (text: string): string => text.replace(/ %/g, '\u00a0%');
const para = (cls: string, text: string): HTMLElement[] => text ? [el('p', { class: cls, textContent: one(text) })] : [];
const quoted = (text: string): string => t('“{sentence}”', { sentence: text });

export class Panel {
  readonly root = el('section', { class: 'mc-course tour-card', ariaLabel: t('Course') });
  readonly #segs = el('div', { class: 'mc-course-segs', ariaHidden: 'true' }, ...PARTS.flatMap(p => p.of.map((_, i) => el('i', { class: i ? '' : 'first' }))));
  readonly #back = el('button', { type: 'button', class: 'mc-course-icon', ariaLabel: t('Back to the previous question'), tip: t('Back to the previous question') });
  readonly #where = el('button', { type: 'button', class: 'mc-course-where', tip: t('All chapters') });
  readonly #leave = el('button', { type: 'button', class: 'mc-course-leave', textContent: t('Leave'), tip: t('Go back to your own chart. Your place is saved.') });
  readonly #text = el('div', { class: 'mc-course-text' });
  /** What is read out as it comes: the reply and the next question. */
  readonly #live = el('p', { class: 'mc-course-live', ariaLive: 'polite' });
  readonly #less = el('button', { type: 'button', class: 'mc-course-less' }); readonly #none = el('button', { type: 'button', class: 'mc-course-less' });
  readonly #go = el('button', { type: 'button', class: 'tour-next mc-course-go' });
  readonly #foot = el('div', { class: 'mc-course-foot' }, this.#less, this.#none, this.#go);
  readonly #page = el('div', { class: 'mc-course-page' }, this.#text, this.#foot);
  #asked: Asked | null = null; #draft: Draft | null = null; #onward: (() => void) | null = null; /** A question is being put: what its control starts with is nobody's choice yet. */ #untouched = false;

  constructor(private host: PanelHost) {
    this.#back.onclick = () => host.back(); this.#where.onclick = () => host.list(); this.#leave.onclick = () => host.leave(); this.#go.onclick = () => this.#onward?.();
    this.root.append(this.#live, this.#segs, el('header', { class: 'mc-course-head' }, this.#back, this.#where, this.#leave), this.#page);
    // Only where there is more to read than fits do the keys lie over the words, on a ground of their own.
    const size = new ResizeObserver(() => this.#fits()); size.observe(this.#page); size.observe(this.#text); this.#page.addEventListener('scroll', () => this.#fits(), { passive: true });
  }
  /** Whether there is more than fits, and whether some of it lies further down. */
  #fits(): void { const q = this.#page; q.classList.toggle('more', q.scrollHeight > q.clientHeight + 1); q.classList.toggle('below', q.scrollTop + q.clientHeight < q.scrollHeight - 6); }

  /** A piece for each chapter along the upper edge, a gap between the parts: those done, and how far the open one has come. */
  progress(done: Done, open: ChapterId | null, share: number): void { ORDER.forEach((id, i) => { (this.#segs.children[i] as HTMLElement).style.setProperty('--k', String(id === open ? share : id in done ? 1 : 0)); }); }

  // ---- the pages -------------------------------------------------------------------------------------------------------------------

  /** New words, and the keys under them; the page begins at its top again. */
  #turn(kind: string, head: string, back: boolean, of: readonly Node[], keys: { less?: [string, () => void] | null; none?: [string, () => void] | null; go?: [string, () => void] | null }, say = ''): void {
    this.#asked?.end(); this.#asked = null; this.#draft = null; this.root.dataset.is = kind; this.#where.textContent = head; setHidden(this.#where, !head); this.#back.style.visibility = back ? '' : 'hidden'; this.#text.replaceChildren(...of);
    for (const [b, k] of [[this.#less, keys.less], [this.#none, keys.none]] as const) { setHidden(b, !k); if (k) { b.textContent = k[0]; b.onclick = k[1]; } }
    this.#key(keys.go ?? null); this.#page.scrollTop = 0; this.#live.textContent = say;
  }
  /** Once somebody has set something to take, the keys are always in sight. Until then they come after the answers and never lie over them. */
  #key(go: [string, () => void] | null, ready = true): void { setHidden(this.#go, !go); this.#foot.classList.toggle('free', !go || !ready || this.#untouched); if (!go) { this.#onward = null; return; } if (this.#go.textContent !== go[0]) this.#go.textContent = go[0]; this.#onward = go[1]; this.#go.disabled = !ready; }

  wait(): void { this.#turn('wait', '', false, para('mc-course-said', t('One moment while the chart history loads.')), {}); }
  failed(again: () => void): void { this.#turn('wait', '', false, para('mc-course-said', t('Part of the chart history didn’t load, and this chapter needs all of it.')), { go: [t('Try again'), again] }); this.#go.focus({ preventScroll: true }); }

  /** The first page: what this is, and the sentences in their parts, each with a line on what its chapter is about until it has been tested. */
  cover(play: Play): void {
    const next = play.next, any = Object.keys(play.done).length > 0, going = play.chapter !== null && play.id !== END, begun = any || going, at = play.chapter?.id;
    const line = (id: ChapterId): HTMLElement => {
      const c = CHAPTERS[place(id) - 1]!, own = play.done[id], open = going && at === id;
      return el('li', {}, el('button', { type: 'button', class: own ? 'done' : open ? 'open' : '', onclick: () => this.host.open(id) }, el('b', { textContent: own ? '✓' : String(place(id)), ariaHidden: 'true' }), el('span', {}, own ?? quoted(c.belief()), ...(open ? [el('small', { textContent: t('you are here') })] : []), ...(own ? [] : [el('em', { textContent: c.about() })]))));
    };
    let sure = false; const forget = el('button', { type: 'button', class: 'mc-course-forget', textContent: t('Clear your answers and start over'), onclick: () => { if (sure) { this.host.forget(); return; } sure = true; forget.textContent = t('Press once more to clear them all'); } });
    this.#turn('cover', '', false, [
      el('h2', { class: 'mc-course-title', textContent: t('Putting {n} sentences to the test', { n: CHAPTERS.length }) }),
      ...(begun ? [] : para('mc-course-lead', t('Each chapter starts with a sentence many people believe and follows where it leads until the chart disagrees. You answer right on the chart, and what you pick decides the next question. There are no grades.'))),
      ...PARTS.flatMap(p => [el('h3', { class: 'mc-course-part', textContent: p.name() }), el('ol', { class: 'mc-course-list' }, ...p.of.map(line))]),
      ...para('mc-course-small', begun ? t('Your answers are saved only in this browser.') : t('A chapter takes about five minutes. Start with any of them, and pause whenever you like. Your answers are saved only in this browser.')), ...(begun ? [forget] : []),
    ], { less: any && !next ? [t('Leave'), () => this.host.leave()] : play.done.hindsight ? [t('Your sentences'), () => this.host.last()] : null, go: next ? [!begun ? tc('Start', 'the course') : t('Continue with chapter {n}', { n: place(next) }), () => this.host.open(next)] : [t('Your sentences'), () => this.host.last()] });
    this.#go.focus({ preventScroll: true });
  }
  /** Which chapter this is: 3 of 14. */
  #of(c: Chapter): string { return t('{n} of {all}', { n: place(c.id), all: CHAPTERS.length }); }

  /** A question, with what was said to the last answer over it. */
  question(play: Play, put: Put, make: () => Asked): void {
    const c = play.chapter!, id = 'mc-course-ask', slot = el('div', { class: 'mc-course-slot', role: 'group' }); slot.setAttribute('aria-labelledby', id);
    this.#turn('ask', this.#of(c), play.canBack, [
      ...(put.opening ? [el('p', { class: 'mc-course-belief', textContent: quoted(c.belief()) })] : [el('p', { class: 'mc-course-thread', textContent: quoted(c.belief()) })]), ...this.#said(put.you, put.reply, put.read), ...para('mc-course-lead', put.lead), el('h2', { class: 'mc-course-ask', id, textContent: one(put.ask) }), slot,
    ], { less: put.dk ? [put.dk, () => this.host.take({ kind: 'dk' }, put.dk)] : null }, [put.read ? '' : put.reply, put.lead, put.ask].filter(Boolean).join(' '));
    this.#untouched = true; const asked = this.#asked = make(); this.#untouched = false; slot.append(asked.root); if (asked.none) { const words = asked.none; setHidden(this.#none, false); this.#none.textContent = words; this.#none.onclick = () => this.host.take({ kind: 'none' }, words); }
    asked.first?.focus({ preventScroll: true });
  }
  /** What was answered, and the page's reply. */
  #said(you: string, reply: string, read = false): Node[] { return reply ? [el('div', { class: read ? 'mc-course-talk read' : 'mc-course-talk' }, ...(you ? [el('p', { class: 'mc-course-you' }, el('span', { textContent: t('You') }), ' ', one(you))] : []), ...para('mc-course-said', reply))] : []; }
  /** What would be answered now, on the key that takes it. */
  draft(d: Draft | null): void {
    this.#draft = d; this.#key([d?.words ?? t('Go with this'), () => this.#take()], d !== null);
  }
  #take(): void { const d = this.#draft; if (d && !(this.#asked && lastWord(this.#asked))) this.host.take(d.a, d.said); }

  /** What came of an answer, while there is something to look at: the guess beside what it is, and a key to go on. */
  held(play: Play, put: Pick<Put, 'ask' | 'you'>, a: Answer, v: Verdict): void {
    const asked = this.#asked; this.#asked = null; const c = play.chapter!; asked?.end(); asked?.show?.(a, v);
    this.#turn('held', this.#of(c), true, [...para('mc-course-asked', put.ask), ...this.#said(put.you, v.say), ...(asked?.show ? [asked.root] : [])], { go: [t('Continue'), () => this.host.on()] }, v.say); this.#go.focus({ preventScroll: true });
  }

  /** The end of a chapter: the sentence as it began and as it stands, how others call it, and what it leads to. */
  end(play: Play): void {
    const c = play.chapter!, x = play.ctx, next = play.next, last = place(c.id) === CHAPTERS.length || !next;
    this.#turn('end', this.#of(c), play.canBack, [
      ...para('mc-course-was', quoted(c.belief())), ...para('mc-course-own', play.done[c.id] ?? c.own(x)), ...para('mc-course-said', c.end(x)), ...para('mc-course-small', c.names(x)),
      // What a chapter leads to is the one after it. Whoever has that behind them, or began further on, is told which sentence comes next.
      ...(last ? [] : para('mc-course-ask', place(next) === place(c.id) + 1 ? c.on(x) : quoted(CHAPTERS[place(next) - 1]!.belief()))),
    ], { less: [t('Pause here'), () => this.host.leave()], go: last ? [t('Your sentences'), () => this.host.last()] : [t('On to chapter {n}', { n: place(next) }), () => this.host.open(next)] }); this.#go.focus({ preventScroll: true });
  }

  /** The last page: each sentence as people say it and as it stands now, how sure somebody was on the way, and what has become of their edges (`watched`). */
  last(play: Play, watched: string): void {
    const { m } = play, sure = sures(m), dk = m.dk;
    this.#turn('last', '', false, [
      el('h2', { class: 'mc-course-title', textContent: t('Your sentences') }),
      el('ol', { class: 'mc-course-pairs' }, ...CHAPTERS.map(c => el('li', {}, el('p', { class: 'mc-course-was', textContent: quoted(c.belief()) }), el('p', { class: 'mc-course-own', textContent: play.done[c.id] ?? t('Not tested yet.') })))),
      ...(sure.length ? [el('p', { class: 'mc-course-lead', textContent: t('How sure you were, out of 100, that the low was in on December 5, 2026:') }), el('dl', { class: 'mc-course-sure' }, ...sure.flatMap(([when, n]) => { const bar = el('i'); bar.style.setProperty('--k', String(n / 100)); return [el('dt', { textContent: when }), el('dd', {}, bar, el('b', { textContent: String(n) }))]; }))] : []),
      ...para('mc-course-small', dk ? tn(dk, 'You said “I don’t know” once. When you look at a chart, that’s often the best answer.', 'You said “I don’t know” {n} times. When you look at a chart, that’s often the best answer.') : ''),
      ...para('mc-course-lead', watched), ...para('mc-course-lead', t('Everything from the course is in the Macro view. The coloured map behind the price shows the stickers, and every count is in the indicator bar.')),
    ], { less: [t('All chapters'), () => this.host.list()], go: [t('Back to the chart'), () => this.host.leave()] }); this.#go.focus({ preventScroll: true });
  }

  /** Enter takes what is chosen, wherever the keyboard stands but on another key. */
  enter(): boolean { const at = document.activeElement; if (at instanceof HTMLButtonElement || at instanceof HTMLAnchorElement || this.#go.hidden || this.#go.disabled) return false; this.#onward?.(); return true; }
  remove(): void { this.#asked?.end(); this.#asked = null; this.root.remove(); }
}
/** How sure somebody was, in the order they were asked. */
function sures(m: Memory): [string, number][] { return [...(m.sure1 === undefined ? [] : [[t('at first'), m.sure1] as [string, number]]), ...(m.sure2 === undefined ? [] : [[t('after chapter {n}', { n: place('lamps') }), m.sure2] as [string, number]]), ...(m.sure3 === undefined ? [] : [[t('at the end'), m.sure3] as [string, number]])]; }

import { t } from '../../i18n.ts';
import { el, setHidden } from '../../dom.ts';
import { shareText } from '../dates.ts';
import { CROSS, lone } from '../../ui/lone.ts';

/**
 * The tour's words: a strip of the page under the chart, as the words under a film. It covers nothing and dims nothing, and the view over it stays
 * the visitor's to use. Along its upper edge a bar for each scene, the one that plays filling up; in it one figure that answers what is shown,
 * a line or two of words, and the keys, always in the same place. Every caption of the tour lies in one cell, the hidden ones too, so the strip is
 * as tall as its longest from the start and the chart over it never jumps.
 */
export interface Caption { readonly id: string; readonly title: string; readonly body: string; /** Keys of the caption's own, under its words. */ readonly keys?: readonly HTMLElement[] }
/** A row of the strip's figure: a share or a count as a bar. */
export interface FigureRow { readonly word: string; readonly value: string; /** 0 to 1 */ readonly share: number; readonly color: string }
/** How far a fall went under its high (0 to 1), and whether it is still under way. */
export interface DepthBar { readonly word: string; readonly depth: number; readonly open?: boolean }
export interface StripKeys { back(): void; toggle(): void; next(): void; end(): void; guide(): void }
/** What the keys say. `part`: a part shown from the guide, whose key leads back there; `over`: it has been shown. */
export interface StripState { readonly playing: boolean; readonly lit: 'play' | 'next' | 'guide' | null; readonly first: boolean; readonly last: boolean; readonly still: boolean; readonly part: boolean; readonly over: boolean }

/** Two bars, a triangle, and arrows, drawn as the live tour's play mark is: by shape alone, in the colour of the key. */
const ICON = { back: '<path d="M15.5 5l-7 7 7 7"/>', next: '<path d="M8.5 5l7 7-7 7"/>', pause: '<path fill="currentColor" stroke="none" d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>', play: '<path fill="currentColor" stroke="none" d="M8 4.6l11 7.4-11 7.4z"/>', end: CROSS } as const;
/** The arrow beside a key's words; alone on a key it is drawn as every mark that stands alone is (ui/lone.ts). */
const icon = (id: keyof typeof ICON): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg>`, alone = (b: HTMLButtonElement, id: keyof typeof ICON): HTMLButtonElement => lone(b, ICON[id], 18, 2.4);

export class Strip {
  readonly root = el('section', { class: 'mc-tour tour-card', ariaLabel: t('Tour of the Macro view') });
  /** The panel of lamps, larger, as the tour's standing figure. */
  readonly lamps = el('canvas', { ariaHidden: 'true', width: 0, height: 0 });
  readonly #bars = el('div', { class: 'mc-tour-bars', ariaHidden: 'true' }); readonly #words = el('div', { class: 'mc-tour-words' }); readonly #rows = el('div', { class: 'mc-tour-rows', hidden: true }); readonly #depths = el('div', { class: 'mc-tour-depths', ariaHidden: 'true', hidden: true });
  readonly #said = el('p', { class: 'vh', role: 'status' });
  readonly #says = new Map<string, { root: HTMLElement; title: HTMLElement; body: HTMLElement }>(); #on = '';
  readonly #back; readonly #play; readonly #next; readonly #word = el('span', { hidden: true }); readonly #guide;

  constructor(keys: StripKeys) {
    const key = (id: keyof typeof ICON, tip: string, run: () => void, cls = ''): HTMLButtonElement => { const b = el('button', { type: 'button', class: `mc-tour-key ${cls}`, tip, ariaLabel: tip, onclick: run }); return alone(b, id); };
    this.#back = key('back', t('Back'), () => keys.back()); this.#play = key('pause', t('Pause the tour'), () => keys.toggle()); this.#next = key('next', t('Next'), () => keys.next(), 'mc-tour-next'); this.#next.innerHTML = icon('next'); this.#next.prepend(this.#word);
    this.#guide = key('back', t('Back to the Guide'), () => keys.guide(), 'mc-tour-guide'); this.#guide.classList.remove('lone'); this.#guide.innerHTML = icon('back'); this.#guide.append(t('Guide'));
    this.root.setAttribute('role', 'region');
    this.root.append(this.#bars, el('div', { class: 'mc-tour-figure' }, this.lamps, this.#rows, this.#depths), this.#words, el('div', { class: 'mc-tour-keys' }, this.#guide, this.#back, this.#play, this.#next, key('end', t('End the tour'), () => keys.end(), 'mc-tour-end')), this.#said);
    this.root.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || !(e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return; e.preventDefault(); e.stopPropagation(); if (e.key === 'ArrowLeft') keys.back(); else keys.next();
    });
  }

  /** The captions there will be, and how many scenes the bar along the edge counts. */
  fill(captions: readonly Caption[], scenes: number): void {
    this.#says.clear(); this.#on = '';
    this.#words.replaceChildren(...captions.map(c => {
      const title = el('h2', { class: 'tour-title', textContent: c.title }), body = el('p', { class: 'tour-body', textContent: c.body }), root = el('div', { class: 'mc-tour-say' }, title, body, ...(c.keys?.length ? [el('div', { class: 'mc-tour-more' }, ...c.keys)] : []));
      this.#says.set(c.id, { root, title, body }); return root;
    }));
    this.#bars.replaceChildren(...Array.from({ length: scenes }, () => el('i', {}))); setHidden(this.#bars, scenes < 2);
  }
  /** Show a caption; its words can be other ones than those it came with (a day's own figures). */
  say(id: string, title?: string, body?: string, quiet = false): void {
    const c = this.#says.get(id); if (!c) return; if (title !== undefined && c.title.textContent !== title) c.title.textContent = title; if (body !== undefined && c.body.textContent !== body) c.body.textContent = body;
    if (this.#on !== id) { this.#says.get(this.#on)?.root.classList.remove('on'); this.#on = id; c.root.classList.add('on'); } else if (quiet) return;
    this.#said.textContent = `${c.title.textContent}. ${c.body.textContent}`;
  }
  get saying(): string { return this.#on; }
  /** The height the words take: the lamps get as much, so they never make the strip taller. */
  get room(): number { return this.#words.clientHeight; }
  /** The words that are shown, for the time they take to read. */
  get words(): string { const c = this.#says.get(this.#on); return c ? `${c.title.textContent}${c.body.textContent}` : ''; }

  /** How far the tour is: the scenes before are full, the one playing `k` of the way. */
  progress(scene: number, k: number): void {
    const bars = this.#bars.children; for (let i = 0; i < bars.length; i++) { const to = i < scene ? 1 : i > scene ? 0 : k, b = bars[i] as HTMLElement, v = to.toFixed(3); if (b.style.getPropertyValue('--k') !== v) b.style.setProperty('--k', v); }
  }
  /** `playing`: it goes on by itself, so the key in the middle pauses it. `lit`: the key that is the one to press. */
  state({ playing, lit, first, last, still, part, over }: StripState): void {
    const want = playing ? 'pause' : 'play', tip = playing ? t('Pause the tour') : over ? t('Play it again') : t('Continue the tour'); if (this.#play.dataset.is !== want) { this.#play.dataset.is = want; alone(this.#play, want); } if (this.#play.dataset.tip !== tip) { this.#play.setAttribute('aria-label', tip); this.#play.dataset.tip = tip; }
    this.root.classList.toggle('part', part); setHidden(this.#guide, !part); setHidden(this.#back, part); setHidden(this.#next, part && last); setHidden(this.#play, still && !over); this.#back.disabled = first;
    this.#play.classList.toggle('asks', lit === 'play' && !still); this.#next.classList.toggle('asks', lit === 'next' || (lit === 'play' && still)); this.#guide.classList.toggle('asks', lit === 'guide');
  }
  /** What the key to go on does here, where that is not simply the next scene; null: only its arrow. */
  word(text: string | null): void { setHidden(this.#word, text === null); this.#word.textContent = text ?? ''; this.#next.classList.toggle('worded', text !== null); this.#next.classList.toggle('lone', text === null); this.#next.setAttribute('aria-label', text ?? t('Next')); }
  /** The falls side by side, each a bar that hangs from its high as far as it went: `shown` of them, as the light comes to them. */
  depths(bars: readonly DepthBar[], shown: number): void {
    setHidden(this.lamps, true); setHidden(this.#rows, true); setHidden(this.#depths, false);
    if (this.#depths.children.length !== bars.length) this.#depths.replaceChildren(...bars.map(q => { const n = el('div', { class: q.open ? 'open' : '' }, el('span', { textContent: q.word }), el('i', {}), el('b', {}, el('span', { textContent: '−' }), shareText(q.depth))); n.style.setProperty('--k', q.depth.toFixed(4)); return n; }));
    [...this.#depths.children].forEach((n, i) => { n.classList.toggle('on', i < shown); });
  }
  /** The figure: the lamps, or rows of its own. */
  figure(rows: readonly FigureRow[] | null): void {
    setHidden(this.lamps, rows !== null); setHidden(this.#rows, rows === null); setHidden(this.#depths, true); if (!rows) return;
    if (this.#rows.children.length !== rows.length) this.#rows.replaceChildren(...rows.map(() => el('div', { class: 'mc-tour-row' }, el('span', {}), el('i', {}), el('b', {}))));
    rows.forEach((r, i) => { const [word, bar, value] = this.#rows.children[i]!.children as unknown as [HTMLElement, HTMLElement, HTMLElement]; if (word.textContent !== r.word) word.textContent = r.word; if (value.textContent !== r.value) value.textContent = r.value; bar.style.setProperty('--k', r.share.toFixed(3)); bar.style.setProperty('--c', r.color); });
  }
}

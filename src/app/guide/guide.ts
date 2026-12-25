/// <reference types="vite/client" />
import { el } from '../dom.ts';
import { compactBar, isCoarse } from '../device.ts';
import { makeDraggable } from '../drag.ts';
import { applyRtbGuideWords } from '../../rtb/guide/overlay.ts'; // RTB: guide overlay packs
import { bookOf, figureCaption, readingMinutes, sectionsOf, sectionsShown, type Block, type Book, type FigureId, type Section } from './content.ts';
import { createFigure } from './figures.ts';
import { parseInline } from './markup.ts';
import { blockPath, buildIndex, canSearch, entriesOf, search, snippet, type Found, type Piece } from './search.ts';
import { language, t } from '../i18n.ts';
import { setGuideWords, tg } from './words.ts';
import { macroTour, showGuide, takeTour } from '../help.ts';
import type { SceneId } from '../macro/tour/scenes.ts';
import { plusTiers } from '../plus/config.ts';
import { textSizeKeys } from '../text-size.ts';

/** The guide's words in each language, each fetched only when the guide opens in that language (`i18n/<code>.json`, English being the text itself). */
const packs = import.meta.glob<Record<string, string>>('./i18n/*.json', { import: 'default' });

/**
 * The guide: a modal with the table of contents on the left and the text on the right, opened by the Guide button, by a "?" panel's link
 * (`#guide/<section>`), or by that address. It is loaded on demand. Figures animate only while they are on screen and stop with the guide.
 * A search box above the contents list answers in its place while something is typed (`search.ts`); on a narrow window, where the contents
 * list is the picker in the title bar, the answer drops over the text.
 *
 * Each of the page's two views has a guide of its own in it, with its own contents and its own tour; it opens at that of the view that shows, and
 * the pair of keys over the contents turns to the other. The search looks in both. In the Macro view's, "Show me" beside a passage has the tour
 * play what it says on the page itself, and a key there leads back to the same passage. Its first section is the tour and the course, with their keys.
 */
let open: { dialog: HTMLDialogElement; to(id: string, at?: string): void; close(): void } | null = null;
let opening = false;
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = (): boolean => typeof matchMedia === 'function' && matchMedia('(max-width: 860px)').matches;

function inline(source: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const part of parseInline(source)) {
    if (part.kind === 'text') fragment.append(part.text);
    else fragment.append(el(part.kind === 'b' ? 'strong' : part.kind === 'i' ? 'em' : part.kind === 'code' ? 'code' : 'kbd', { textContent: part.text }));
  }
  return fragment;
}

/** One of the guide's animated figures outside the guide (a help topic's picture), with the caption the guide gives it, in the page's language. */
export async function guideFigure(id: FigureId): Promise<{ root: HTMLElement; dispose(): void }> {
  await loadWords();
  return createFigure(id, tg(figureCaption(id)));
}

/** Fetch the guide's words for the page's language; a language file that cannot be fetched leaves the guide in English rather than not opening. */
async function loadWords(): Promise<void> {
  const code = language(), load = code === 'en' ? undefined : packs[`./i18n/${code}.json`];
  if (!load) { setGuideWords({}); return; }
  try { setGuideWords(await load()); } catch (error) { console.error(`The guide's ${code} words could not be loaded; the guide stays in English.`, error); setGuideWords({}); }
  await applyRtbGuideWords(code); // RTB: merge our guide overlay under the words just set
}

/** Every block, list item and key row carries where it stands (`data-b`, `search.ts`'s `blockPath`), so a search result can take the reader to it. */
function renderBlock(block: Block, figures: { dispose(): void }[], at: (item?: number) => string, show: (part: SceneId | undefined, path: string) => Node[], way: (to: 'tour' | 'course' | undefined) => Node[]): HTMLElement {
  switch (block.t) {
    case 'p': { const p = el('p'); p.dataset.b = at(); p.append(inline(tg(block.text)), ...show(block.show, at()), ...way(block.go)); return p; }
    case 'list': { const ul = el('ul'); block.items.forEach((item, i) => { const li = el('li'); li.dataset.b = at(i); li.append(inline(tg(item)), ...show(block.show?.[i], at(i))); ul.append(li); }); return ul; }
    case 'note': { const n = el('aside', { class: block.kind === 'warn' ? 'note warn' : 'note' }); n.dataset.b = at(); n.append(el('b', { textContent: block.kind === 'warn' ? t('Keep in mind') : t('Tip') }), inline(tg(block.text))); return n; }
    case 'fig': { const f = createFigure(block.id, tg(block.caption)); figures.push(f); f.root.dataset.b = at(); return f.root; }
    case 'keys': {
      const table = el('table', { class: 'keys' });
      block.rows.forEach(([keys, does], i) => { const row = el('tr'), a = el('td'), b = el('td'); row.dataset.b = at(i); a.append(inline(tg(keys))); b.append(inline(tg(does))); row.append(a, b); table.append(row); });
      return table;
    }
  }
}

function renderSection(section: Section, index: number, figures: { dispose(): void }[], show: (section: string, part: SceneId, path: string) => void, go: (to: 'tour' | 'course') => void): HTMLElement {
  const root = el('section', { class: 'guide-section', id: `guide-${section.id}` }), tours = macroTour();
  const key = (part: SceneId | undefined, path: string): Node[] => !part || !tours?.can(part) ? [] : [document.createTextNode(' '), el('button', { type: 'button', class: 'guide-show', textContent: t('Show me'), tip: t('Plays on the page itself. A button there brings you back to this line.'), onclick: () => show(section.id, part, path) })];
  const way = (to: 'tour' | 'course' | undefined): Node[] => !to || !tours ? [] : [el('button', { type: 'button', class: to === 'tour' ? 'guide-tour' : 'guide-go', textContent: to === 'tour' ? t('Take the tour') : t('Take the course'), onclick: () => go(to) })];
  root.append(el('h2', {}, el('span', { class: 'num' }), tg(section.title)));
  section.blocks.forEach((block, b) => root.append(renderBlock(block, figures, item => blockPath(index, b, item), key, way)));
  return root;
}

/** A search result's text as nodes: the stretches the query matched are marked. */
function marked(pieces: Piece[]): (Node | string)[] {
  return pieces.map(piece => piece.mark ? el('mark', { textContent: piece.text }) : piece.text);
}

/** Open the guide, at `section` when given, or at a passage of it (and go there if it is already open). */
export async function openGuide(section?: string, at?: string): Promise<void> {
  if (open) { if (section) open.to(section, at); return; }
  if (opening) return;
  opening = true;
  try { await loadWords(); } finally { opening = false; }
  if (open) { if (section) (open as { to(id: string, at?: string): void }).to(section, at); return; }
  // The tour was asked for while the words were being fetched: it has the page, and the guide waits to be asked again.
  if (document.querySelector('dialog.tour')) return;
  const figures: { dispose(): void }[] = [];
  // The sections this page shows (a section of the tiers only under them), and those of each view: the contents, the text, the search and the reading time.
  const SECTIONS = sectionsShown(plusTiers()), books: Record<Book, readonly Section[]> = { live: sectionsOf('live', plusTiers()), macro: sectionsOf('macro', plusTiers()) };
  const shows: Book = document.documentElement.dataset.view === 'macro' ? 'macro' : 'live'; let book: Book = section ? bookOf(section, shows) : shows;
  const dialog = el('dialog', { class: 'guide', ariaLabel: t('Guide') });
  const closeButton = el('button', { type: 'button', class: 'guide-x', tip: t('Close the guide (Esc)'), ariaLabel: t('Close the guide') });
  const tourButton = el('button', { type: 'button', class: 'guide-tour', textContent: t('Take the tour'), onclick: () => { close(); takeTour(); } });
  const sub = el('span', { class: 'sub' }), head = el('header', { class: 'guide-head' }, el('div', {}, el('h1', { textContent: t('Guide') }), sub), tourButton, closeButton);
  const which = (id: Book, word: string, tip: string): HTMLButtonElement => { const b = el('button', { type: 'button', textContent: word, tip, onclick: () => { turnTo(id); scroller.scrollTop = tops[id]; spy(); } }); b.dataset.book = id; return b; };
  const bookKeys = el('div', { class: 'seg plain guide-books', role: 'group', ariaLabel: t('Guide for Live or Macro') }, which('live', t('Live'), t('The guide to the Live view')), which('macro', t('Macro'), t('The guide to the Macro view')));
  const toc = el('nav', { class: 'guide-toc', ariaLabel: t('Contents') });
  const select = el('select', { class: 'guide-jump', ariaLabel: t('Jump to a section') });
  const scroller = el('div', { class: 'guide-scroll', tabIndex: -1 }), article = el('article', { class: 'guide-article' });
  const links = new Map<string, HTMLAnchorElement>(), roots = new Map<string, HTMLElement>(), tops: Record<Book, number> = { live: 0, macro: 0 };
  // What a passage says, played on the page: the guide makes way for it, and comes back to the passage when it is asked to.
  SECTIONS.forEach((section, i) => { const root = renderSection(section, i, figures, (id, part, path) => { close(); macroTour()?.play(part, () => showGuide(id, path)); }, to => { close(); if (to === 'tour') macroTour()?.play(); else macroTour()?.course(); }); roots.set(section.id, root); article.append(root); });
  /** The other view's guide in place of this one: its sections, its contents, its tour and how long it takes to read. */
  function turnTo(next: Book): void {
    if (dialog.dataset.book) tops[book] = scroller.scrollTop; book = next; dialog.dataset.book = next; links.clear(); toc.replaceChildren(); select.replaceChildren(); let group: HTMLOptGroupElement | null = null;
    for (const b of bookKeys.querySelectorAll('button')) { const on = b.dataset.book === next; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    for (const [id, root] of roots) { const i = books[next].findIndex(s => s.id === id); root.hidden = i < 0; if (i >= 0) root.querySelector('.num')!.textContent = String(i + 1); }
    books[next].forEach((section, i) => {
      if (section.part) { toc.append(el('div', { class: 'guide-part', textContent: tg(section.part) })); group = el('optgroup', { label: tg(section.part) }); select.append(group); }
      const a = el('a', { href: `#guide/${section.id}`, class: 'guide-link' }, el('span', { class: 'num', textContent: String(i + 1) }), tg(section.title));
      a.addEventListener('click', event => { event.preventDefault(); scrollTo(section.id); });
      links.set(section.id, a); toc.append(a); (group ?? select).append(new Option(`${i + 1}. ${tg(section.title)}`, section.id));
    });
    const n = readingMinutes(books[next]);
    sub.textContent = next === 'macro' ? t('About {n} minutes to read. “Show me” plays it on the page.', { n }) : isCoarse() ? t('About {n} minutes to read. Pictures move: tap to look closer, pause or scrub them.', { n }) : t('About {n} minutes to read. Pictures move: hover, pause or scrub them.', { n });
    // The Macro view's tour is the first thing in its guide, with a key of its own there.
    tourButton.hidden = next === 'macro'; tourButton.dataset.tip = t('A one-minute tour of the page: what the map shows and where everything is. The Guide goes deeper.');
  }
  article.append(el('footer', { class: 'guide-end' }, el('p', { textContent: isCoarse() ? t('That is the whole page. Everything else is a long press away: every button explains itself, and the ? beside a pane says what it is.') : t('That is the whole page. Everything else is a hover away: every button explains itself, and the ? beside a pane says what it is.') }),
    el('button', { type: 'button', textContent: t('Back to the top'), onclick: () => scroller.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }) })));
  scroller.append(article);

  // The search: a box over the contents list, whose place the answer takes while something is typed.
  const index = buildIndex(entriesOf(SECTIONS, tg));
  const query = el('input', { type: 'text', class: 'guide-q', placeholder: t('Search the guide'), ariaLabel: t('Search the guide'), autocomplete: 'off', spellcheck: false, enterKeyHint: 'search' });
  query.setAttribute('role', 'searchbox'); query.setAttribute('inputmode', 'search'); query.setAttribute('autocapitalize', 'off');
  const clearButton = el('button', { type: 'button', class: 'guide-q-x', hidden: true, tip: t('Clear the search'), ariaLabel: t('Clear the search'), onclick: () => { setQuery(''); query.focus(); } });
  const results = el('div', { class: 'guide-toc guide-results' });
  results.setAttribute('aria-live', 'polite');
  const side = el('div', { class: 'guide-side' }, bookKeys, el('div', { class: 'guide-search', role: 'search' }, query, clearButton), toc, results);
  dialog.append(head, el('div', { class: 'guide-body' }, side, scroller));
  document.body.append(dialog);
  select.onchange = () => scrollTo(select.value);
  // On a touch screen the size of the text (mobile.css): beside the close key, and on a narrow window beside the section picker.
  closeButton.before(textSizeKeys(scroller));
  head.append(select);

  /** The way to a section goes past what is between, except into the other view's guide, which has no way there. */
  const inBook = (id: string): ScrollBehavior => { const to = bookOf(id, book), turns = to !== book; if (turns) turnTo(to); return turns || reducedMotion() ? 'auto' : 'smooth'; };
  function scrollTo(id: string): void {
    const target = roots.get(id); if (!target) return; const behavior = inBook(id);
    scroller.scrollTo({ top: target.offsetTop - 8, behavior });
    highlight(id); history.replaceState(history.state, '', `#guide/${id}`);
  }
  let current = books[book][0]!.id;
  function highlight(id: string): void { current = id; for (const [key, link] of links) link.classList.toggle('on', key === id); select.value = id; links.get(id)?.scrollIntoView({ block: 'nearest' }); }

  // The paragraph a result names (or "Show me" was pressed in) comes to the top and is lit for a moment.
  let flashTimer = 0;
  function goTo(id: string, path = '', atOnce = false): HTMLElement | null {
    const target = path ? article.querySelector<HTMLElement>(`[data-b="${path}"]`) : null;
    if (!target) { scrollTo(id); } else {
      // Measured by where it is drawn, not by `offsetTop`: a key-table row's offset parent is its table, not the scroller.
      const behavior = atOnce ? (inBook(id), 'auto') : inBook(id), top = scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 40;
      scroller.scrollTo({ top: Math.max(0, top), behavior });
      article.querySelectorAll('.flash').forEach(node => node.classList.remove('flash'));
      void target.offsetWidth; target.classList.add('flash');
      clearTimeout(flashTimer); flashTimer = window.setTimeout(() => target.classList.remove('flash'), 2400);
      highlight(id); history.replaceState(history.state, '', `#guide/${id}`);
    }
    return target;
  }
  function pick(found: Found): void {
    goTo(SECTIONS[found.section]!.id, found.path);
    if (narrow()) { results.classList.add('away'); scroller.focus({ preventScroll: true }); } // the text is what the reader came for, and the keys scroll it
  }

  const lead = new Map<number, string>();
  for (const ix of index) if (!ix.entry.title && !lead.has(ix.entry.section)) lead.set(ix.entry.section, ix.entry.text);
  function showResults(): void {
    const text = query.value.trim(), active = canSearch(text);
    clearButton.hidden = query.value === '';
    side.toggleAttribute('data-searching', active);
    results.classList.remove('away'); results.replaceChildren();
    if (!active) { links.get(current)?.scrollIntoView({ block: 'nearest' }); return; } // a letter is not a question yet: the contents list is back, at the section being read
    const found = search(index, text);
    if (!found.length) { results.append(el('p', { class: 'guide-none', textContent: t('Nothing in the guide matches that.') })); return; }
    // Those of the guide that is open first; one of the other view's says so.
    const other = (f: Found): boolean => bookOf(SECTIONS[f.section]!.id, book) !== book;
    for (const f of [...found.filter(f => !other(f)), ...found.filter(other)]) {
      const { id } = SECTIONS[f.section]!, title = tg(SECTIONS[f.section]!.title), its = bookOf(id, book);
      const body = f.title ? snippet(lead.get(f.section) ?? '', []) : snippet(f.text, f.ranges);
      results.append(el('button', { type: 'button', class: 'guide-hit', onclick: () => pick(f) },
        el('span', { class: 'num', textContent: String(books[its].findIndex(s => s.id === id) + 1) }),
        el('span', { class: 'guide-hit-t' }, el('b', {}, ...(f.title ? marked(snippet(title, f.ranges, 200)) : [title])), ...(other(f) ? [el('span', { class: 'guide-hit-b', textContent: its === 'macro' ? t('In the Macro view') : t('In the Live view') })] : []), el('span', { class: 'guide-hit-s' }, ...marked(body)))));
    }
  }
  function setQuery(text: string): void { query.value = text; showResults(); }
  query.addEventListener('input', showResults);
  query.addEventListener('focus', () => { if (canSearch(query.value)) results.classList.remove('away'); });
  // Enter and the arrows belong to an input method while it is composing (Japanese, Chinese, Korean); 229 is what Safari sends after it.
  const composing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;
  query.addEventListener('keydown', event => {
    if (composing(event)) return;
    if (event.key === 'Enter') { event.preventDefault(); results.querySelector<HTMLButtonElement>('.guide-hit')?.click(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); results.querySelector<HTMLButtonElement>('.guide-hit')?.focus(); }
  });
  results.addEventListener('keydown', event => {
    const hits = [...results.querySelectorAll<HTMLButtonElement>('.guide-hit')], at = hits.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); hits[Math.min(hits.length - 1, at + 1)]!.focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); if (at === 0) query.focus(); else hits[at - 1]!.focus(); }
  });
  // A slash goes to the box, as on most pages with one (not while typing in a field or choosing in the picker).
  dialog.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
    event.preventDefault(); query.focus(); query.select();
  });

  // The section at the top of the text is the one the index marks.
  const spy = (): void => {
    const edge = scroller.scrollTop + 40, sections = books[book]; let current = sections[0]!.id;
    for (const section of sections) if (roots.get(section.id)!.offsetTop <= edge) current = section.id;
    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) current = sections[sections.length - 1]!.id;
    highlight(current);
  };
  scroller.addEventListener('scroll', () => requestAnimationFrame(spy), { passive: true });

  // Movable by its title bar like the panels (not by the close button or the section picker in it), and kept inside the page when that changes size.
  const drag = makeDraggable(dialog, { grabs: target => target.closest('.guide-head') !== null && !target.closest('button, select, a'), enabled: () => !compactBar(), size: () => ({ width: dialog.offsetWidth, need: dialog.offsetHeight }) });
  const keepInside = (): void => drag.clamp();
  window.addEventListener('resize', keepInside);

  const close = (): void => {
    if (!open) return; open = null;
    window.removeEventListener('resize', keepInside);
    clearTimeout(flashTimer);
    for (const figure of figures) figure.dispose();
    dialog.close(); dialog.remove();
    if (/^#guide/.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
  };
  closeButton.onclick = close;
  // Esc first puts away what was typed in the search box, and closes the guide only when there is nothing there to put away.
  // A browser lets a page refuse Esc only after a key or pointer event not already used up: where it will not be refused (text put in by dictation, a second Esc),
  // the dialog is closing whatever is said here, so the guide closes with it (`close` below is idempotent) and can be opened again.
  dialog.addEventListener('cancel', event => { if (query.value !== '' && event.cancelable) { event.preventDefault(); setQuery(''); query.focus(); return; } event.preventDefault(); close(); });
  dialog.addEventListener('close', close);
  dialog.addEventListener('pointerdown', event => { if (event.target === dialog) close(); }); // a click on the dimmed margin
  turnTo(book); dialog.showModal();
  open = { dialog, to: (id, path) => { goTo(id, path); }, close };
  highlight(books[book][0]!.id);
  const wanted = section && roots.has(section) ? section : null;
  // Back from what "Show me" played: at the passage again, its key ready for another press.
  if (wanted) requestAnimationFrame(() => { goTo(wanted, at, true)?.querySelector<HTMLElement>('.guide-show')?.focus({ preventScroll: true }); }); else history.replaceState(history.state, '', '#guide');
}

/** Open the guide when the address asks for it (`#guide` or `#guide/<section>`). */
export function openFromAddress(): boolean {
  const match = /^#guide(?:\/([a-z-]+))?$/.exec(location.hash); if (!match) return false;
  void openGuide(match[1]); return true;
}

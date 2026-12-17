import { el } from '../dom.ts';
import { dayText } from '../format.ts';
import { language, t, tc } from '../i18n.ts';
import { PLUS_NAME } from '../plus/name.ts';
import { button, heading, note, openedPanel, togglePanel } from '../ui.ts';
import { knows, readNews, type NewsEntry, type NewsKind } from './news.ts';
import { BUILT_IN, newsSeen } from './seen.ts';

/**
 * The What's new list (the status bar's button on a computer, Settings on a phone, and the notice that a newer version is out): a heading a
 * day, newest first, under it what changed, each entry with a word for its kind. It is fetched each time it is opened, never before.
 *
 * This file is part of the page's first code and must stay so, not fetched when the list is opened (`lazy`): the tab that asks for the list
 * from the notice is an old one, and the parts of its build are gone from the site.
 */

/** How long the list may take to come. */
const TIMEOUT_MS = 8_000;

const ask = async (code: string): Promise<unknown> => {
  const response = await fetch(`news/${code}.json`, { cache: 'no-cache', signal: AbortSignal.timeout(TIMEOUT_MS) });
  return response.ok ? response.json() : null;
};

/** The entries in the page's language, or in English where that file is missing or unreadable; null where neither can be had. */
export async function loadNews(code: string, from: (code: string) => Promise<unknown> = ask): Promise<{ language: string; entries: NewsEntry[] } | null> {
  for (const each of code === 'en' ? ['en'] : [code, 'en']) {
    const entries = readNews(await from(each).catch(() => null));
    if (entries) return { language: each, entries };
  }
  return null;
}

const kindWord = (kind: NewsKind): string => kind === 'new' ? t('New') : kind === 'better' ? tc('Better', 'news') : tc('Fixed', 'news');

/** The entries as page elements, a section a day. Every text is set as text. */
function days(entries: readonly NewsEntry[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  let day = '', list: HTMLElement | null = null;
  for (const entry of entries) {
    if (!list || entry.date !== day) {
      day = entry.date; list = el('ul');
      out.push(el('section', { class: 'news-day' }, heading(dayText(day)), list));
    }
    const kind = el('span', { class: 'news-kind', textContent: kindWord(entry.kind) }), text = el('span', { class: 'news-text', textContent: entry.text });
    kind.dataset.kind = entry.kind;
    // A tag after a space of its own, not a margin: on a line of its own it begins at the text's edge.
    if (entry.plus) text.append(' ', el('span', { class: 'plus-tag', textContent: PLUS_NAME }));
    // Of a build newer than this tab's: it is not on this page yet.
    if (!knows(BUILT_IN, entry.id)) text.append(' ', el('span', { class: 'plus-tag news-soon', textContent: t('Comes with the reload') }));
    list.append(el('li', {}, kind, text));
  }
  return out;
}

/** Open the list by `anchor`, or close it where it is open there. */
export function toggleNews(anchor: HTMLElement): void {
  let news: 'loading' | 'failed' | { language: string; entries: NewsEntry[] } = 'loading';
  const build = (_tools: HTMLElement, body: HTMLElement): void => {
    // `help-body`: on a touch screen it is running text, with the keys for its size (ui.ts).
    body.classList.add('help-body', 'news');
    if (news === 'loading') body.append(note(t('Loading…')));
    else if (news === 'failed') body.append(note(t('The list could not be loaded.')), button(t('Try again'), load, '', 'news-again'));
    else if (!news.entries.length) body.append(note(t('Nothing here yet.')));
    else { body.lang = news.language; body.append(...days(news.entries)); }
  };
  const panel = togglePanel(anchor, { title: t('What\'s new'), width: 460, align: 'right' }, build);
  const show = (next: typeof news): boolean => { news = next; if (!panel || openedPanel() !== panel) return false; panel.render(build); return true; };
  function load(): void {
    if (news !== 'loading') show('loading');
    void loadNews(language()).then(found => { if (show(found ?? 'failed') && found) newsSeen.saw(found.entries.map(entry => entry.id)); });
  }
  if (panel) load();
}

import { el } from './dom.ts';
import { togglePanel, type Panel } from './ui.ts';
import { t } from './i18n.ts';

/** Where the author and the code can be found. */
export const AUTHOR = Object.freeze({
  name: 'Karl',
  line: t('I love building things.'),
  x: 'https://x.com/karlbooklover',
  xHandle: '@karlbooklover',
  github: 'https://github.com/Karlheinzniebuhr/LiquidityMapperFast',
  /** Where the page is published: what a screenshot carries in its corner. */
  site: 'https://liquiditymapper.com/',
});

function link(href: string, label: string, detail: string): HTMLAnchorElement {
  return el('a', { class: 'author-link', href, target: '_blank', rel: 'noopener noreferrer' }, el('b', { textContent: label }), el('span', { textContent: detail }));
}

/** The author box: what this project is, who made it, and where to find them. Opens under `anchor`. */
export function toggleAuthor(anchor: HTMLElement): Panel | null {
  return togglePanel(anchor, { title: t('About'), width: 340, align: 'right' }, (_tools, body) => {
    body.classList.add('author-body');
    body.append(
      el('div', { class: 'author-card' },
        el('div', { class: 'avatar', textContent: AUTHOR.name[0] ?? 'K', ariaHidden: 'true' }),
        el('div', {}, el('strong', { textContent: AUTHOR.name }), el('p', { textContent: AUTHOR.line }))),
      // The map needs no account; Plus, the paid part, is a Patreon membership (the launch of the tiers, 2026-12).
      el('p', { class: 'lead', textContent: t('RTB Flow Terminal is free to use, and the code is open source: the map needs no account and nothing to sign up for.') }), // RTB: RTB Flow Terminal name
      el('p', { class: 'fine', textContent: t('RTB Flow Terminal by ramtraderbook (https://github.com/ramtraderbook/RTB-Flow-Terminal), based on LiquidityMapperFast by Karl (https://github.com/Karlheinzniebuhr/LiquidityMapperFast), MIT license') }), // RTB: credit line
      el('p', { class: 'fine', textContent: t('Your browser reads public data directly from the exchanges. Nothing you do here is sent anywhere except to log in to Plus, read its files with your pass or, if you turn on messages that arrive even when the page is closed, tell this site\'s server where to send them (your browser\'s push address or your Telegram chat). Plus is an optional paid Patreon membership. It pays for the servers behind the page and gives you access to more of what they store.') }),
      el('p', { class: 'fine', textContent: t('Notify, once you set it up, sends your alerts from your browser to the Telegram bot, ntfy topic or Discord webhook you chose, never through this site.') }),
      el('p', { class: 'fine', textContent: t('It is built in free time, so things can occasionally break; tell me when they do.') }),
      el('div', { class: 'author-links' }, link(AUTHOR.x, 'X', AUTHOR.xHandle), link(AUTHOR.github, `★ ${t('Star on GitHub')}`, t('source code and issues'))),
    );
  });
}

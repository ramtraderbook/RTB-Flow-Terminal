import { el } from '../dom.ts';
import { LANGUAGES, language, t } from '../i18n.ts';
import { button, heading, note } from '../ui.ts';
import { copyText } from '../clipboard.ts';
import { toast } from '../toast.ts';
import { showGuide } from '../help.ts';
import { saveBackup } from '../backup-panel.ts';
import { INSTALL_COMMANDS, LOCAL_ADDRESS, LOCAL_VENUES, REPO_URL, UPDATE_COMMANDS, WEBSITE_VENUES, setupPrompt } from './prompt.ts';
import { asEnglish, commandList, confirm, foldedSection } from './parts.ts';

/**
 * The Run locally panel (button.ts opens it): on the website, what a copy on one's own computer adds, the prompt for an AI assistant, the same
 * steps by hand and how to bring one's layouts along; on a page that a local server serves, the same prompt and commands to update it, and
 * the way back for a backup saved on the website. The prompt is shown, not folded away: it is about to be pasted into a program that runs
 * commands, so its first lines (what it installs, from where) are read before it is copied.
 */

/** Where a local server keeps its recordings, in its folder. */
const HISTORY_FOLDER = 'data/runtime/';

export interface RunLocalContext {
  /** This page comes from a local server (its own `/api/health` says so): the update form. */
  local: boolean;
  /** Open the Back up and restore panel by `anchor` (it takes this panel's place). */
  openBackup(anchor: HTMLElement): void;
  /** Place the panel again: a section opened or closed changes its height, and it grows up from a button at the foot of the window. */
  reposition(): void;
}

export function buildRunLocal(body: HTMLElement, ctx: RunLocalContext): void {
  const code = language(), native = LANGUAGES.find(l => l.code === code)?.name ?? code;
  const status = el('p', { class: 'panel-note rl-status', role: 'status' });
  const say = (text: string): void => { status.textContent = text; status.hidden = text === ''; };
  say('');

  // A section folded under its title; opened or closed, the panel is placed again (it grows upward from the bar).
  const section = (title: string, ...content: Node[]): HTMLDetailsElement => foldedSection(title, ctx.reposition, ...content);

  if (ctx.local) {
    body.append(el('p', { class: 'rl-lead', textContent: t('This page comes from the recorder on your computer. It records Bitcoin; other coins read the exchanges in this browser.') }));
  } else {
    // The venues are ceilings: a new copy starts with the recommended venues, as the website does, and the bar counts those switched on.
    const row = (cells: readonly string[], head = false): HTMLTableRowElement => el('tr', {}, ...cells.map((text, i) => el(head || i === 0 ? 'th' : 'td', { textContent: text, ...(head ? { scope: 'col' } : i === 0 ? { scope: 'row' } : {}) })));
    body.append(
      el('p', { class: 'rl-lead', textContent: t('Your own copy of this page, free and open source. It keeps recording Bitcoin with the page closed, while your computer is awake and online. Other coins still read the exchanges in your browser.') }),
      el('table', { class: 'rl-table' },
        el('thead', {}, row([t('Bitcoin'), t('This website'), t('Your computer')], true)),
        el('tbody', {},
          row([t('Kept in full detail'), t('The last 24 hours'), t('The last 7 days')]),
          row([t('Venues'), t('Up to {n}', { n: String(WEBSITE_VENUES) }), t('Up to {n}', { n: String(LOCAL_VENUES) })]))),
      note(t('The website also draws older Bitcoin books in less detail from its archive. A new copy starts empty and fills in as it records. It needs Git, a current Node.js and a few GB of disk.')));
  }

  // The prompt, in a box that shows its first lines and scrolls; copied whole, with the line that asks for the page's language.
  const prompt = asEnglish(el('textarea', { class: 'rl-prompt', readOnly: true, rows: 7, spellcheck: false, value: setupPrompt(code, native), ariaLabel: t('Prompt for your AI assistant') }));
  const copy = button(t('Copy for AI'), () => {
    void copyText(prompt.value).then(ok => {
      if (ok) { confirm(copy); say(''); toast(t('Copied. Paste it into your AI assistant.')); return; }
      prompt.focus(); prompt.select(); say(t('Text selected. Press Ctrl+C or ⌘C to copy.'));
    });
  }, t('Copy the prompt, to paste into an AI assistant'), 'rl-copy-prompt');
  body.append(
    heading(t('With your AI assistant')),
    el('p', { class: 'rl-say', textContent: ctx.local
      ? t('To update it, give your AI assistant the same prompt, or stop the recorder and use the commands under By hand.')
      : t('Copy this into an AI assistant that can run commands on your computer, or into any AI chat to be guided step by step.') }),
    prompt,
    el('div', { class: 'rl-copy-row' }, copy, ...(code === 'en' ? [] : [el('span', { class: 'rl-why', textContent: t('The prompt is in English, which every assistant reads, and asks for answers in your language ({language}).', { language: native }) })])),
    status);

  if (ctx.local) {
    const restore = button(t('My data…'), () => ctx.openBackup(restore), t('Everything the page keeps in this browser, to one file and back'));
    body.append(
      section(t('By hand'),
        note(t('Stop the recorder with Ctrl+C in its window, then in its folder:')),
        commandList(UPDATE_COMMANDS, say),
        note(t('The recorded history in {folder} stays.', { folder: HISTORY_FOLDER }))),
      section(t('Bring your layouts'),
        note(t('Saved a backup on the website? Restore it here.')),
        el('div', { class: 'layout-tools' }, restore)));
  } else {
    const saved = el('p', { class: 'panel-note layout-message', role: 'status', hidden: true });
    const save = button(t('Save a backup'), () => {
      const what = saveBackup();
      saved.hidden = false;
      saved.classList.toggle('error', what === null);
      saved.textContent = what === null ? t('This browser did not let the page keep it.') : t('Saved a backup with {what}.', { what });
    }, t('Write everything the page keeps in this browser to one file'));
    body.append(
      section(t('By hand'),
        note(t('In a terminal, in the folder to put it in, one line at a time:')),
        commandList(INSTALL_COMMANDS, say),
        note(t('Keep that window open while it records, and open {address}. Next time, {command} in the same folder starts it again.', { address: LOCAL_ADDRESS, command: 'npm run live' }))),
      section(t('Bring your layouts'),
        note(t('Your layouts, scripts, drawings and themes are kept in this browser, for this address. Save a backup here, then restore it on your copy: Layouts › My data… › Open a file…')),
        el('div', { class: 'layout-tools' }, save),
        saved));
  }

  const guide = el('button', { type: 'button', class: 'more', textContent: t('More in the guide →'), onclick: () => { showGuide('run-locally'); } });
  body.append(el('div', { class: 'rl-foot' }, guide, el('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer', textContent: t('Code on GitHub') })));
}

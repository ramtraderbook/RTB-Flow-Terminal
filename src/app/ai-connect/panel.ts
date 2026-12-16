import { el } from '../dom.ts';
import { LANGUAGES, language, t } from '../i18n.ts';
import { button, heading, note, switchRow } from '../ui.ts';
import { copyText } from '../clipboard.ts';
import { toast } from '../toast.ts';
import { showGuide } from '../help.ts';
import type { LocalServer } from '../served.ts';
import { REPO_URL } from '../run-local/prompt.ts';
import { asEnglish, commandCode, confirm, copyButton, foldedSection } from '../run-local/parts.ts';
import { plusEnt } from '../plus/pass.ts';
import { PLUS_ENT, plusTiers } from '../plus/config.ts';
import type { AiMember } from './member.ts';
import { CONNECT_APPS, MCP_NAME, connectPrompt, mcpUrl } from './prompt.ts';

/**
 * The Connect AI panel (button.ts opens it). An AI app on the person's computer reads the recorder through its MCP door
 * (v2/mcp.mts), so what the panel says depends on where the page comes from:
 * - the website: a browser tab is out of reach of the apps on the computer, so it says so and leads to Run locally, whose setup prompt ends
 *   by offering to connect the person's AI;
 * - a local copy whose recorder has the door: its address, the prompt for the person's AI app (shown, as Run locally's is: it is about to be
 *   pasted into a program that runs commands), the switch that lets the AI use this browser's membership (member.ts), and each app's own line
 *   by hand;
 * - a local copy whose recorder has no door (started before its last update, or with HLM_MCP=0): start it again, else update it.
 */

export interface ConnectAiContext {
  /** What the page knows about the server it came from. */
  served: LocalServer;
  /** Open the Run locally panel in this one's place. */
  openRunLocal(): void;
  /** Place the panel again: a section opened or closed changes its height, and it grows up from a button at the foot of the window. */
  reposition(): void;
  /** The membership for the person's AI (member.ts). */
  member: AiMember;
}

/** The port the recorder listens on: its own word, else the page's (a page it serves directly is on it). */
export function recorderPort(served: Pick<LocalServer, 'port'>, page: Pick<Location, 'port' | 'protocol'>): number {
  return served.port ?? (Number(page.port) || (page.protocol === 'https:' ? 443 : 80));
}

/** The $100 tier's level: downloads. */
const DOWNLOADS_ENT = 100;

/** The membership for the person's AI: the switch for a member, one line for anyone else. */
function membership(member: AiMember, reposition: () => void): HTMLElement {
  const root = el('div', {});
  const draw = (): void => {
    const ent = plusEnt(), on = member.allowed;
    root.replaceChildren(heading(t('Your membership')));
    if (ent < PLUS_ENT) {
      root.append(note(t('With Plus, your AI can also read the history of the liquidation levels, the trader groups, the +PnL positions and older trades. Log in with the Plus button first.')));
      return;
    }
    root.append(
      switchRow(t('Let my AI use my membership'), ent >= DOWNLOADS_ENT ? t('It can then read everything in Plus and download the data files to this computer.') : t('It can then read the history of the liquidation levels, the trader groups, the +PnL positions and older trades.'), on, value => { void member.set(value); }),
      note(on && member.older ? t('Your recorder is too old for this. Update it and start it again: Run locally has the steps.') : on && member.failed ? t('No answer from the recorder yet. If this stays, update it and start it again.') : t('Your login stays in this browser. Your AI\'s access ends at most a day after this page was last open.')));
  };
  draw();
  const stop = member.onChange(() => { if (!root.isConnected) { stop(); return; } const was = root.contains(document.activeElement); draw(); if (was) root.querySelector('input')?.focus(); reposition(); });
  return root;
}

export function buildConnectAi(body: HTMLElement, ctx: ConnectAiContext): void {
  const status = el('p', { class: 'panel-note rl-status', role: 'status' });
  const say = (text: string): void => { status.textContent = text; status.hidden = text === ''; };
  say('');
  const guide = el('button', { type: 'button', class: 'more', textContent: t('More in the guide →'), onclick: () => { showGuide('connect-ai'); } });
  const runLocal = (): HTMLElement => el('div', { class: 'layout-tools' }, button(t('Run locally…'), () => ctx.openRunLocal(), t('Set up or update the Bitcoin recorder on your computer.')));

  if (!ctx.served.local) {
    body.append(
      el('p', { class: 'rl-lead', textContent: t('Let an AI app on your computer, such as Claude Code, Codex or Gemini CLI, read what the page records and answer your questions about the market.') }),
      el('p', { class: 'rl-say', textContent: t('It cannot read this website: the page runs inside your browser tab, out of reach of the apps on your computer.') }),
      el('p', { class: 'rl-say', textContent: t('Your own copy of the page can be read. Its recorder keeps the last 7 days of Bitcoin and has a door for AI apps on your computer; the setup prompt in Run locally ends by offering to connect your AI.') }),
      runLocal(),
      el('div', { class: 'rl-foot' }, guide));
    return;
  }

  if (ctx.served.mcp === null) {
    body.append(
      el('p', { class: 'rl-lead', textContent: t('The recorder that serves this page has no door for AI apps yet. It was most likely started before its last update.') }),
      el('p', { class: 'rl-say', textContent: t('Stop it with Ctrl+C in its window, start it again with {command} in its folder, then reload this page.', { command: 'npm run live' }) }),
      note(t('Still no door? Update your copy first: Run locally has the steps.')),
      runLocal(),
      el('div', { class: 'rl-foot' }, guide));
    return;
  }

  const code = language(), native = LANGUAGES.find(l => l.code === code)?.name ?? code;
  const port = recorderPort(ctx.served, location), url = mcpUrl(port, ctx.served.mcp);
  const address = commandCode(url);
  const prompt = asEnglish(el('textarea', { class: 'rl-prompt', readOnly: true, rows: 7, spellcheck: false, value: connectPrompt(port, ctx.served.mcp, code, native), ariaLabel: t('Prompt for your AI assistant') }));
  const copy = button(t('Copy for AI'), () => {
    void copyText(prompt.value).then(ok => {
      if (ok) { confirm(copy); say(''); toast(t('Copied. Paste it into your AI assistant.')); return; }
      prompt.focus(); prompt.select(); say(t('Text selected. Press Ctrl+C or ⌘C to copy.'));
    });
  }, t('Copy the prompt, to paste into an AI assistant'), 'rl-copy-prompt');
  // Each app's own line, its name over it: the lines are long, and a name beside them would leave them half the panel.
  const apps = el('ul', { class: 'rl-commands rl-apps' }, ...CONNECT_APPS.map(({ app, command }) => {
    const line = command(url), text = commandCode(line);
    return el('li', {}, asEnglish(el('span', { class: 'rl-app', textContent: app })), text, copyButton(line, text, say));
  }));

  body.append(
    el('p', { class: 'rl-lead', textContent: t('AI apps on this computer, such as Claude Code, Codex or Gemini CLI, can read this recorder: what it covers, the market now, series over the last 7 days and the largest liquidations and orders. Only on this computer.') }),
    heading(t('Address')),
    el('div', { class: 'rl-commands rl-line' }, address, copyButton(url, address, say)),
    heading(t('With your AI app')),
    el('p', { class: 'rl-say', textContent: t('Copy this into an AI app on this computer that can add MCP servers. It checks the recorder, adds it and tells you when to start a new session.') }),
    prompt,
    el('div', { class: 'rl-copy-row' }, copy, ...(code === 'en' ? [] : [el('span', { class: 'rl-why', textContent: t('The prompt is in English, which every assistant reads, and asks for answers in your language ({language}).', { language: native }) })])),
    status,
    ...(plusTiers() ? [membership(ctx.member, ctx.reposition)] : []),
    foldedSection(t('By hand'), ctx.reposition,
      note(t('In a terminal, the line for your app:')),
      apps,
      note(t('VS Code, Cursor and other editors: in their MCP settings, add a server reached over HTTP, named {name}, with the address above.', { name: MCP_NAME })),
      note(t('Most apps load a new server only in a new session.'))),
    el('div', { class: 'rl-foot' }, guide, el('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer', textContent: t('Code on GitHub') })));
}

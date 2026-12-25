import { el } from './dom.ts';
import { isCoarse } from './device.ts';
import { copyText } from './clipboard.ts';
import { t, tn } from './i18n.ts';
import { clock } from './format.ts';
import { button, heading, note, openPanel, openedPanel, type Panel } from './ui.ts';
import { MAX_BACKUP_CHARS, backupFile, collectItems, queueRestore } from './backup.ts';
import { KINDS, LAST_COPY_KEY, addItems, changedSince, countsOf, fileOf, itemsHere, kindName, marksOf, readAny, readLastCopy, saysCounts, totalAdded, type Kind } from './my-data.ts';
import { saveFile } from './save-file.ts';
import { starterScripts } from './script/starter.ts';

/**
 * My data: everything a person made on this page, in one place (the Macro bar, the Layouts panel, a phone's or tablet's Settings, Run locally).
 * Each kind on its own or all of it, as a file or as text to paste; whether the last whole copy is still up to date; and any file the page ever
 * wrote read back. Reading back adds to what is here (my-data.ts), said before it is done; a whole backup can also take its place. Either way
 * the page starts again with it (backup.ts).
 */
interface Pending { readonly text: string; readonly items: Record<string, string>; readonly savedAt: number; readonly whole: boolean }
/** A file read and waiting for the person's yes; what the panel last said. Kept across redraws while it is open. */
export interface BackupState { pending: Pending | null; message: { text: string; error: boolean } | null; pasting?: boolean; sure?: boolean }
export const newBackupState = (): BackupState => ({ pending: null, message: null });

/** What a set of items holds, as a person counts it: "3 layouts, 2 scripts, 12 drawings, 1 theme, the settings". */
export function describeItems(items: Readonly<Record<string, string>>): string {
  const parts = [...saysCounts(countsOf(items)), ...(items['hlm-app-v2'] !== undefined ? [t('the settings')] : [])];
  return parts.length ? parts.join(', ') : t('nothing but small choices');
}

/** Everything as one text, remembered as the last copy; null where the browser did not let the page read its storage. */
function wholeCopy(): { text: string; what: string; now: number } | null {
  let items: Record<string, string>; try { items = collectItems(window.localStorage); } catch { return null; }
  const now = Date.now(); return { text: backupFile(items, now), what: describeItems(items), now };
}
function rememberCopy(now: number): void { try { window.localStorage.setItem(LAST_COPY_KEY, JSON.stringify({ at: now, marks: marksOf(collectItems(window.localStorage)) })); } catch { /* it then says nothing of the last copy */ } }
/**
 * Write everything the page keeps in this browser to one file, which the browser downloads: what it holds (`describeItems`), or null where
 * the browser did not let the page read its storage. This panel's, and the Run locally panel's (run-local/panel.ts).
 */
export function saveBackup(): string | null {
  const c = wholeCopy(); if (!c) return null;
  saveFile(`liquiditymapperfast-backup-${new Date(c.now).toISOString().slice(0, 10)}.json`, c.text); rememberCopy(c.now); return c.what;
}

export function openMyData(anchor: HTMLElement, align: 'left' | 'right' = 'right'): void {
  const ui = newBackupState(), build = (_tools: HTMLElement, body: HTMLElement): void => buildBackup(body, () => { if (panel && openedPanel() === panel) panel.render(build); }, ui);
  // Opened from the Layouts panel, whose button is the same: a toggle would only close that one.
  const panel: Panel | null = openPanel(anchor, { title: t('My data'), width: 440, align }, build);
}

export function buildBackup(body: HTMLElement, redraw: () => void, ui: BackupState): void {
  const say = (text: string, error = false): void => { ui.message = { text, error }; redraw(); }, refused = (): void => say(t('This browser did not let the page keep it.'), true);
  if (ui.pending) { buildPending(body, redraw, ui, ui.pending, refused); return; }
  body.append(note(t('What you make here is yours. It is kept in this browser and nowhere else. Take it with you, in parts or all at once.')));
  if (ui.message) body.append(el('p', { class: ui.message.error ? 'panel-note layout-message error' : 'panel-note layout-message', textContent: ui.message.text }));

  const here = itemsHere() ?? {}, counts = countsOf(here), list = el('div', { class: 'md-kinds' });
  for (const k of KINDS) {
    const n = counts[k], act = (label: string, tip: string, run: () => void): HTMLButtonElement => { const b = button(label, run, tip); b.disabled = !n; return b; }, file = (): { name: string; text: string } => fileOf(k, itemsHere() ?? {});
    list.append(el('div', { class: 'md-kind', ...(n ? {} : { ariaDisabled: 'true' }) }, el('b', { textContent: n ? String(n) : '–' }), el('span', { textContent: kindName(k) }),
      act(t('Download'), t('Save them to a separate file'), () => { const f = file(); saveFile(f.name, f.text); say(t('Saved as {name}. Look in your browser’s downloads.', { name: f.name })); }),
      act(t('Copy'), t('Copy them as text, to paste anywhere or back here'), () => { void copyText(file().text).then(ok => say(ok ? t('Copied: {what}.', { what: saysCounts({ [k]: n }).join('') }) : t('This browser did not let the page copy.'), !ok)); })));
  }
  body.append(list);

  // One file with all of it, and whether the last one still holds what is here.
  let last = null; try { last = readLastCopy(window.localStorage.getItem(LAST_COPY_KEY)); } catch { /* no word of it then */ }
  const made = KINDS.reduce((s, k) => s + counts[k], 0), changed = last ? changedSince(last, here) : [], fresh = !!last && !changed.length, lamp = el('span', { class: 'md-lamp' }); lamp.dataset.state = fresh ? 'ok' : made ? 'warn' : 'off';
  const stands = !last ? (made ? t('You have no full backup yet.') : t('Nothing to back up yet except your settings.')) : fresh ? t('Your last backup from {time} has everything.', { time: clock(last.at, true) }) : t('Changed since your last backup from {time}: {what}.', { time: clock(last.at, true), what: changed.map(kindName).join(', ') });
  body.append(heading(t('Everything in one file')), el('p', { class: 'md-stands' }, lamp, el('span', { textContent: stands })), el('div', { class: 'layout-tools' },
    button(t('Download everything'), () => { const what = saveBackup(); if (what === null) refused(); else say(t('Saved a backup with {what}.', { what })); }, t('Save everything the page keeps in this browser to one file, including your settings and the arrangement of the page')),
    button(t('Copy everything'), () => { const c = wholeCopy(); if (!c) { refused(); return; } void copyText(c.text).then(ok => { if (ok) rememberCopy(c.now); say(ok ? t('Copied: {what}.', { what: c.what }) : t('This browser did not let the page copy.'), !ok); }); }, t('The same data as text, to paste into a note or a message to yourself'))),
  note(t('Recorded market history and a Plus membership are not included.')));

  const file = el('input', { type: 'file', accept: 'application/json,.json,.txt,text/plain', hidden: true });
  const take = (text: string): void => {
    const read = readAny(text);
    if ('items' in read) { ui.pending = { text, ...read }; ui.message = null; ui.pasting = false; ui.sure = false; redraw(); return; }
    say(read.error === 'newer' ? t('This file is from a newer version of the page. Reload the page and try again.') : read.error === 'empty' ? t('The file holds nothing this page can read.') : read.error === 'too-large' ? t('The file is too large to be from this page.') : t('This is not a file from this page.'), true);
  };
  const open = (chosen: File | undefined): void => {
    if (!chosen) return; // A file far larger than a backup is something else: not read at all (a character is at most four bytes).
    if (chosen.size > MAX_BACKUP_CHARS * 4) { say(t('The file is too large to be from this page.'), true); return; } void chosen.text().then(take, () => say(t('This is not a file from this page.'), true));
  };
  file.onchange = () => open(file.files?.[0]);
  const drop = el('div', { class: `md-drop${isCoarse() ? ' hand' : ''}` }, ...(isCoarse() ? [] : [el('span', { textContent: t('Drop a file here, or') })]), button(t('Open a file…'), () => file.click(), t('Any file this page ever saved: you see what is inside before anything changes')), button(t('Paste'), () => { ui.pasting = !ui.pasting; redraw(); }, t('Paste the text of a backup')), file);
  const over = (e: DragEvent, on: boolean): void => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); drop.classList.toggle('over', on); };
  drop.ondragover = e => over(e, true); drop.ondragleave = e => over(e, false); drop.ondrop = e => { over(e, false); open(e.dataTransfer?.files[0]); };
  body.append(heading(t('Restore or import')), drop);
  if (ui.pasting) { const box = el('textarea', { class: 'md-paste', rows: 4, placeholder: t('Paste text here'), ariaLabel: t('Paste text here'), spellcheck: false }); box.oninput = () => { if (box.value.trim().length > 1) take(box.value); }; body.append(box); requestAnimationFrame(() => box.focus()); }
  body.append(note(t('It is added to what you have. Nothing of yours is replaced, and anything you already have is not added twice. Files from every earlier version of the page can be read.')));
}

function buildPending(body: HTMLElement, redraw: () => void, ui: BackupState, p: Pending, refused: () => void): void {
  const here = itemsHere() ?? {}, out = addItems(here, p.items, starterScripts), n = totalAdded(out), what = describeItems(p.items), added = saysCounts(out.added).join(', ');
  // Left for the reload, so nothing of this page can write over it. A tab that will not hold it restores nothing: written while this page
  // runs, the page could write its own settings back over part of it.
  const start = (text: string, said: string): void => { let queued = false; try { queued = queueRestore(window.sessionStorage, text, said); } catch { queued = false; } if (!queued) { ui.pending = null; refused(); return; } window.location.reload(); };
  body.append(heading(t('What the file holds')), note(p.savedAt ? t('Saved on {time}. It holds {what}.', { time: clock(p.savedAt, true), what }) : t('It holds {what}.', { what })));
  const lines: string[] = [n ? t('New here: {what}.', { what: added }) : t('Everything in it that you made is already here.')];
  if (n && out.same) lines.push(tn(out.same, '{n} is already here.', '{n} are already here.')); if (out.left) lines.push(tn(out.left, '{n} cannot be added: the limit for its type is reached.', '{n} cannot be added: the limit for their type is reached.'));
  body.append(el('p', { class: 'md-new', textContent: lines.join(' ') }), note(t('Your existing data stays as it is. If a script, layout or theme has the same name as yours but differs, it is added alongside yours. The page then reloads in every tab. Any unsaved script you are editing is lost.')));
  const add = button(t('Add to existing data'), () => start(backupFile(out.items, Date.now()), t('Added: {what}.', { what: added }))); add.disabled = !n;
  const swap = button(ui.sure ? t('Sure? Replaces yours') : t('Replace everything'), () => { if (!ui.sure) { ui.sure = true; redraw(); return; } start(p.text, t('The backup was restored.')); }, t('Remove everything here, including settings, and restore the backup (press twice)')); if (ui.sure) swap.classList.add('armed');
  body.append(el('div', { class: 'layout-tools' }, add, ...(p.whole ? [swap] : []), button(t('Cancel'), () => { ui.pending = null; ui.message = null; ui.sure = false; redraw(); })));
}
export type { Kind };

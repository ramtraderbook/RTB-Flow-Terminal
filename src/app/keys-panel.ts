import { el } from './dom.ts';
import { t } from './i18n.ts';
import { heading, note } from './ui.ts';
import { showGuide } from './help.ts';
import { GROUP_TITLES, capOf, capsOf, chooseKey, giveKey, givePress, SHORTCUTS, workOut, type Chosen, type KeyName, type Shortcut, type ShortcutGroup } from './shortcuts.ts';
import { chosenKeys, onKeys, setKeys, shortcuts } from './keys.ts';

/**
 * The list of keyboard shortcuts (the status bar's Keys button, and ?), made from the table itself so the two cannot disagree, and where a
 * person changes a key (Karl, 2026-12-15; designed with Neon): click it, press another. There is no edit mode: a key that can be changed is a
 * button, a fixed one a flat cap. Everything else is said and offered in the strip under the title, which is always there, so nothing in the
 * list moves: what to press, a way back to the page's own key or to none, why a key cannot be taken, and what changed, with Undo.
 */

const nameOf = (s: Shortcut): string => s.name ?? s.label;

/** What giving `id` another key (or none) changed, in words: its own first, then every shortcut that lost its key to it or has its own again. */
export function changeText(before: readonly Shortcut[], after: readonly Shortcut[], id: string): string {
  const said = (s: Shortcut): string => {
    const name = nameOf(s), caps = capsOf(s);
    if (s.key != null) return s.id === id ? t('{name} has {key} now.', { name, key: capOf(s.key) }) : t('{name} has {key} again.', { name, key: capOf(s.key) });
    return caps.length ? t('{name} keeps {key}.', { name, key: caps.join(', ') }) : t('{name} has no key now.', { name });
  };
  const changed = after.filter((s, i) => s.key !== before[i]?.key);
  return [...changed.filter(s => s.id === id), ...changed.filter(s => s.id !== id)].map(said).join(' ');
}

/** Build the list in a panel's strip and body; returns what to call when the panel closes. */
export function buildKeysPanel(tools: HTMLElement, body: HTMLElement): () => void {
  const said = el('span', { class: 'keys-said', role: 'status' }), actions = el('span', { class: 'keys-actions' });
  tools.classList.add('keys-strip'); tools.append(said, actions);
  /** The changeable caps on screen, by shortcut. */
  const keys = new Map<string, HTMLButtonElement>();
  /** The shortcut waiting for its key, or null; and why the key just pressed could not be it. */
  let armed: string | null = null, why = '';
  /** What the last change said, and the keys before it, which Undo gives back. */
  let done: { text: string; before: Chosen } | null = null;
  /** The shortcut last asked about: where the keyboard goes when the strip's button that had it is gone with what it offered. */
  let about: string | null = null;
  /** The place of a key that ended the waiting and is still held: its repeats are not for the page or the panel. */
  let holding: string | null = null;
  /** The keys are being changed here, not by another tab. */
  let mine = false;

  const button = (text: string, run: () => void): HTMLElement => el('button', { type: 'button', textContent: text, onclick: run });
  const change = (next: Chosen, text: (after: readonly Shortcut[]) => string): void => {
    const before = chosenKeys(), words = text(workOut(next));
    armed = null; why = '';
    if (words) { mine = true; setKeys(next); mine = false; done = { text: words, before }; }
    draw();
  };
  const changed = (next: Chosen, id: string): void => change(next, after => changeText(shortcuts(), after, id));
  const give = (id: string, key: KeyName | null): void => changed(giveKey(chosenKeys(), id, key), id);

  const draw = (): void => {
    const held = actions.contains(document.activeElement);
    drawKeys();
    if (held && !actions.contains(document.activeElement)) (keys.get(about ?? '') ?? actions.querySelector('button'))?.focus({ preventScroll: true });
  };
  const drawKeys = (): void => {
    const now = shortcuts(), own = chosenKeys();
    // The same refusal again is written a frame later, so that it is seen, and said by a screen reader, again.
    const say = (text: string): void => {
      if (!why || said.textContent !== text) { said.textContent = text; return; }
      said.textContent = ''; requestAnimationFrame(() => { if (why === text) said.textContent = text; });
    };
    for (const s of now) {
      const cap = keys.get(s.id); if (!cap) continue;
      const waits = armed === s.id, text = waits ? '…' : s.key != null ? capOf(s.key) : '–';
      cap.firstElementChild!.textContent = text;
      cap.classList.toggle('waits', waits); cap.classList.toggle('none', s.key == null); cap.classList.toggle('own', Object.hasOwn(own, s.id));
      cap.setAttribute('aria-label', `${s.label}: ${s.key != null ? capOf(s.key) : t('no key')}`);
    }
    const s = now.find(x => x.id === armed);
    if (s) {
      const page = SHORTCUTS.find(x => x.id === s.id)!.key ?? null;
      say(why || (s.key != null ? t('Press a key for {name}, or Delete for none.', { name: nameOf(s) }) : t('Press a key for {name}.', { name: nameOf(s) })));
      actions.replaceChildren(
        ...(page !== null && page !== s.key ? [button(t('Back to {key}', { key: capOf(page) }), () => give(s.id, page))] : []),
        ...(s.key != null ? [button(t('Remove the key'), () => give(s.id, null))] : []));
      return;
    }
    say(done?.text ?? t('Click a key to change it.'));
    const undo = done?.before;
    actions.replaceChildren(
      ...(undo ? [button(t('Undo'), () => setKeys(undo))] : []),
      ...(Object.keys(own).length ? [button(t('Reset all keys'), () => change({}, () => t('Every key is the page’s own again.')))] : []));
  };
  const arm = (id: string | null): void => { armed = id; about = id ?? about; why = ''; done = null; draw(); };

  // While a key is awaited the press is the list's alone: not a shortcut, not the panel's Escape (ui.ts), not a click of the button that has
  // the keyboard. So it is taken on the window, before every listener of the page but the anchor placing's (main.ts).
  const press = (e: KeyboardEvent): void => {
    if (armed === null) {
      if (e.type === 'keydown' && e.repeat && e.code === holding) { e.preventDefault(); e.stopImmediatePropagation(); } else if (e.type === 'keydown' || e.code === holding) holding = null;
      return;
    }
    e.stopImmediatePropagation();
    // Tab goes on to the next control, as everywhere.
    if (e.key === 'Tab') { if (e.type === 'keydown') arm(null); return; }
    const choice = e.type === 'keydown' ? chooseKey(e) : null, held = e.ctrlKey || e.metaKey || e.altKey;
    // A press held with Ctrl, Alt or ⌘ is the browser's, here too.
    if (!held) e.preventDefault();
    if (e.type !== 'keydown') return;
    if (!held && e.key === 'Escape') arm(null);
    else if (!held && !e.repeat && (e.key === 'Backspace' || e.key === 'Delete')) give(armed, null);
    else if (choice && 'name' in choice && choice.no === undefined) changed(givePress(chosenKeys(), armed, choice), armed);
    else if (choice) {
      why = 'name' in choice ? t('{key} stays as it is. Press another key.', { key: capOf(choice.name) })
        : choice.no === 'modifier' ? t('Single keys only, without Ctrl, Alt or ⌘.') : t('Only letters, digits and signs. Press another key.');
      draw();
    }
    if (armed === null) holding = e.code;
  };
  // A press on anything but a key of the list (whose click says what it does) or the strip's buttons leaves it as it was.
  const away = (e: PointerEvent): void => { if (armed !== null && !(e.target instanceof Element && e.target.closest('.keys-key, .keys-actions'))) arm(null); };
  // Another window or tab came in front: the first key pressed on coming back is not the one that was asked for.
  const left = (): void => { if (armed !== null) arm(null); };

  const caps = (s: Shortcut): Node[] => {
    const fixed = (s.fixed ?? []).map(k => el('kbd', { class: 'fixed', textContent: capOf(k) }));
    if (s.key === undefined) return fixed;
    const key = el('button', { type: 'button', class: 'keys-key', onclick: () => arm(armed === s.id ? null : s.id) }, el('kbd'));
    keys.set(s.id, key);
    return [key, ...fixed];
  };
  const of = (group: ShortcutGroup): readonly Shortcut[] => shortcuts().filter(s => s.group === group);
  const list = (...groups: ShortcutGroup[]): HTMLElement => el('div', { class: 'keys-list' }, ...groups.flatMap(group => [heading(GROUP_TITLES[group]),
    ...of(group).map(s => el('div', { class: 'keys-row' }, el('span', { class: 'keys-caps' }, ...caps(s)), el('span', { textContent: s.label })))]));
  /** Short names need no line of their own: a key and its name, one beside the other, in columns. */
  const pairs = (group: ShortcutGroup): HTMLElement => el('div', { class: `keys-list keys-group-${group}` }, heading(GROUP_TITLES[group]),
    el('div', { class: 'keys-pairs' }, ...of(group).map(s => el('span', { class: 'keys-pair' }, ...caps(s), el('span', { textContent: s.label })))));
  body.append(pairs('timeframe'), el('div', { class: 'keys-columns' }, list('show'), list('chart', 'tools')), pairs('panels'), pairs('more'),
    el('div', { class: 'keys-foot' }, note(t('Keys do nothing while you type in a field or a window is open, or with Ctrl, Alt or ⌘ held.')),
      el('button', { type: 'button', class: 'more', textContent: t('Mouse moves are in the Guide →'), onclick: () => showGuide('moving') })));
  draw();

  // Changed here, or in another tab of the page: what the strip said of an earlier change no longer holds.
  const stop = onKeys(() => { if (mine) return; armed = null; why = ''; done = null; draw(); });
  window.addEventListener('keydown', press, true); window.addEventListener('keyup', press, true); document.addEventListener('pointerdown', away, true); window.addEventListener('blur', left);
  return () => { stop(); window.removeEventListener('keydown', press, true); window.removeEventListener('keyup', press, true); document.removeEventListener('pointerdown', away, true); window.removeEventListener('blur', left); };
}

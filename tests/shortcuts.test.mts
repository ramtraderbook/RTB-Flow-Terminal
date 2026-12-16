import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHORTCUTS, capOf, capsOf, chooseKey, giveKey, givePress, matchShortcut, pressNames, readChosen, scopePatch, showPatch, timeframePatch, togglePatch, workOut, type Chosen, type Feature, type KeyPress } from '../src/app/shortcuts.ts';
import type { AppState } from '../src/app/store.ts';
import { liqLevelsUrl } from '../src/app/liq-url.ts';

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({ key, code: extra.code ?? `Key${key.toUpperCase()}`, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: { tagName: 'CANVAS' }, ...extra });
const kind = (e: KeyPress, dialog = false) => { const s = matchShortcut(e, dialog); return s ? s.action.kind === 'toggle' ? `toggle:${s.action.feature}` : s.action.kind === 'timeframe' ? `tf:${s.action.tf}` : s.action.kind : null; };

test('letters by what they type, digits by where they are, and the keys that need a modifier on some layouts', () => {
  assert.equal(kind(press('f')), 'toggle:footprint');
  assert.equal(kind(press('F')), 'toggle:footprint', 'Caps Lock or Shift: the same letter');
  assert.equal(kind(press('r')), 'recenter');
  assert.equal(kind(press('Home', { code: 'Home' })), 'recenter');
  assert.equal(kind(press('1', { code: 'Digit1' })), 'tf:1m');
  assert.equal(kind(press('&', { code: 'Digit1' })), 'tf:1m', 'AZERTY types & on the 1 key');
  assert.equal(kind(press('7', { code: 'Numpad7' })), 'tf:1d');
  assert.equal(kind(press('Home', { code: 'Numpad7' })), 'recenter', 'the numpad with NumLock off: Home, not a timeframe');
  assert.equal(kind(press('ArrowLeft', { code: 'Numpad4' })), null);
  assert.equal(kind(press('8', { code: 'Digit8' })), null);
  assert.equal(kind(press('?', { code: 'Slash' })), 'list', 'whatever Shift it took to type');
  assert.equal(kind(press('+', { code: 'NumpadAdd' })), 'zoom');
  assert.equal(kind(press('=', { code: 'Equal' })), 'zoom', 'the + key without Shift on a US keyboard');
});

test('a key is left alone while typing, with a window open, with a modifier, or once something else used it', () => {
  assert.equal(kind(press('r', { ctrlKey: true })), null, 'Ctrl+R reloads the page and does nothing else');
  assert.equal(kind(press('s', { metaKey: true })), null);
  assert.equal(kind(press('f', { ctrlKey: true, altKey: true })), null, 'AltGr types a character on many layouts');
  assert.equal(kind(press('f', { target: { tagName: 'INPUT' } })), null);
  assert.equal(kind(press('f', { target: { tagName: 'SELECT' } })), null, 'a select takes letters to choose its options');
  assert.equal(kind(press('f', { target: { tagName: 'DIV', isContentEditable: true } })), null);
  assert.equal(kind(press('f'), true), null, 'the coin picker or the screenshot editor is open');
  assert.equal(kind(press('Home', { code: 'Home', defaultPrevented: true })), null, 'a menu moved to its first row');
});

test('the map menu: Shift+F10 or the Menu key; F10 alone stays with the browser', () => {
  assert.equal(kind(press('F10', { code: 'F10', shiftKey: true })), 'menu');
  assert.equal(kind(press('F10', { code: 'F10' })), null);
  assert.equal(kind(press('ContextMenu', { code: 'ContextMenu' })), 'menu');
  assert.equal(kind(press('F10', { code: 'F10', shiftKey: true, ctrlKey: true })), null);
  assert.equal(kind(press('Home', { code: 'Home', shiftKey: true })), 'recenter', 'Shift with a key of its own still finds it');
});

test('a switch does not flip back and forth while its key is held; zoom repeats', () => {
  assert.equal(kind(press('f', { repeat: true })), null);
  assert.equal(kind(press('-', { code: 'Minus', repeat: true })), 'zoom');
});

test('no two shortcuts share a key, and every switch has one', () => {
  const seen = new Set<string>();
  for (const s of SHORTCUTS) for (const k of [...(s.key != null ? [s.key] : []), ...(s.fixed ?? [])]) { assert.ok(!seen.has(k), k); seen.add(k); }
  assert.equal(new Set(SHORTCUTS.map(s => s.id)).size, SHORTCUTS.length, 'a changed key is kept by the id');
  // Liquidation levels only where its file has an address (liq-url.ts).
  const features: Feature[] = ['footprint', 'trades', 'liquidations', ...(liqLevelsUrl() ? ['liqLevels' as const] : []), 'absorption', 'traded', 'tpo', 'keyLevels', 'vwap', 'highlights'];
  assert.deepEqual(SHORTCUTS.flatMap(s => s.action.kind === 'toggle' ? [s.action.feature] : []).sort(), [...features].sort());
  assert.ok(!seen.has('m'), "M stays free: it is Mirror's letter (its switch is in the order book's Cues panel)");
});

test('a switch flips its own feature and nothing else', () => {
  const state = { show: { footprint: false, bubbles: true, traded: false, mirror: true }, liquidations: { on: false, min: 1 }, liqLevels: { on: true }, absorption: { on: true }, keyLevels: { on: false }, vwap: { on: false }, highlight: { on: true } } as unknown as AppState;
  assert.deepEqual(togglePatch(state, 'footprint'), { show: { footprint: true, bubbles: true, traded: false, mirror: true } });
  assert.deepEqual(togglePatch(state, 'trades'), { show: { footprint: false, bubbles: false, traded: false, mirror: true } });
  assert.deepEqual(togglePatch(state, 'liquidations'), { liquidations: { on: true, min: 1 } });
  assert.deepEqual(togglePatch(state, 'liqLevels'), { liqLevels: { on: false } });
  assert.deepEqual(togglePatch(state, 'highlights'), { highlight: { on: false } });
});

test('the brackets hide or show the two columns, matched by their place on the keyboard (on many layouts a bracket needs AltGr)', () => {
  const side = (e: KeyPress): string | null => { const s = matchShortcut(e, false); return s && s.action.kind === 'column' ? s.action.side : null; };
  assert.equal(side(press('[', { code: 'BracketLeft' })), 'left');
  assert.equal(side(press(']', { code: 'BracketRight' })), 'right');
  assert.equal(side(press('ü', { code: 'BracketLeft' })), 'left', 'a German keyboard types ü on that key');
  assert.equal(side(press('[', { code: 'BracketLeft', ctrlKey: true, altKey: true })), null, 'AltGr types the bracket there: the page leaves it');
  assert.equal(side(press('[', { code: 'BracketLeft', target: { tagName: 'INPUT' } })), null, 'typing in a field');
  assert.equal(side(press('[', { code: 'BracketLeft', repeat: true })), null, 'held: not flipped back and forth');
  assert.deepEqual(SHORTCUTS.filter(s => s.action.kind === 'column').map(s => capsOf(s)[0]), ['[', ']']);
});

test('1 to 7 by place, unless Shift types a sign there: the ? of a Russian keyboard is on its 7', () => {
  assert.equal(kind(press('?', { code: 'Digit7', shiftKey: true })), 'list', 'it opened the one-day chart');
  assert.equal(kind(press('/', { code: 'Digit7', shiftKey: true })), null, 'a German /');
  assert.equal(kind(press('è', { code: 'Digit7' })), 'tf:1d', 'AZERTY without Shift');
});

test('a letter of another script is the one a Latin keyboard has in its place; a Latin letter is itself wherever it stands', () => {
  assert.equal(kind(press('а', { code: 'KeyF' })), 'toggle:footprint', 'Cyrillic');
  assert.equal(kind(press('ㄹ', { code: 'KeyF' })), 'toggle:footprint', 'Korean');
  assert.equal(kind(press('х', { code: 'BracketLeft' })), 'column');
  assert.equal(kind(press('a', { code: 'KeyQ' })), 'toggle:absorption', 'AZERTY has A on the Q key');
  assert.deepEqual(pressNames({ key: 'İ', code: 'Quote' }), ['i'], 'a Turkish capital İ is an i');
  assert.deepEqual(pressNames({ key: 'ж', code: 'Semicolon' }), [';']);
});

test('a bracket by its place only where the key types none and Shift is not held', () => {
  assert.equal(kind(press('ü', { code: 'BracketLeft' })), 'column');
  assert.equal(kind(press('{', { code: 'BracketLeft', shiftKey: true })), null);
  // A Japanese keyboard has [ where others have ]: with the left column's key gone it must not switch the right one.
  const japanese = press('[', { code: 'BracketRight' });
  assert.equal(matchShortcut(japanese, false)?.id, 'left-column');
  assert.equal(matchShortcut(japanese, false, workOut({ 'left-column': null })), null);
});

const listWith = (chosen: Chosen) => workOut(chosen);
const keyOf = (chosen: Chosen, id: string): string | null | undefined => workOut(chosen).find(s => s.id === id)!.key;
const unique = (chosen: Chosen): void => { const all = workOut(chosen).flatMap(s => [...(s.key != null ? [s.key] : []), ...(s.fixed ?? [])]); assert.equal(new Set(all).size, all.length, JSON.stringify(chosen)); };

test('nothing chosen: the page\'s own keys', () => {
  assert.deepEqual(workOut({}).map(s => [s.id, s.key]), SHORTCUTS.map(s => [s.id, s.key]));
});

test('a key given away moves: its old owner has none, and has it again as soon as it is free', () => {
  const taken = giveKey({}, 'trades', 'f');
  assert.deepEqual(taken, { trades: 'f' });
  assert.equal(keyOf(taken, 'trades'), 'f'); assert.equal(keyOf(taken, 'footprint'), null); unique(taken);
  assert.equal(matchShortcut(press('f'), false, listWith(taken))?.id, 'trades');
  assert.equal(matchShortcut(press('t'), false, listWith(taken)), null, 'its old key does nothing');
  const back = giveKey(taken, 'trades', 't');
  assert.deepEqual(back, {}, 'the page\'s own key is no choice');
  assert.equal(keyOf(back, 'footprint'), 'f');
  // Of two who chose one key the newest has it, and the other its own again.
  const two = giveKey({ trades: 'b' }, 'vwap', 'b');
  assert.deepEqual(two, { vwap: 'b' }); assert.equal(keyOf(two, 'trades'), 't'); unique(two);
  // No key is a choice too, and stays one when the key is free.
  assert.equal(keyOf(giveKey({}, 'trades', null), 'trades'), null);
  assert.deepEqual(giveKey({}, 'show-oi', null), {}, 'it has none anyway');
});

test('the fixed keys are nobody\'s to take: the list, the timeframes, the way back to now and the map\'s menu are always there', () => {
  for (const id of ['list', 'menu', 'now', 'tf-1m', 'tf-1d']) assert.equal(SHORTCUTS.find(s => s.id === id)!.key, undefined, id);
  for (const [key, code] of [['?', 'Slash'], ['1', 'Digit1'], ['7', 'Digit7'], ['Home', 'Home'], ['End', 'End'], ['ContextMenu', 'ContextMenu']] as const) {
    const choice = chooseKey(press(key, { code }));
    assert.ok(choice && 'name' in choice && choice.no === 'fixed', key);
  }
  const worst = workOut({ trades: '?', footprint: '1', vwap: 'home', list: 'x', 'tf-1m': 'b' });
  for (const s of worst) if (s.key === undefined) assert.deepEqual(s.fixed, SHORTCUTS.find(x => x.id === s.id)!.fixed);
  unique({ trades: '?', footprint: '1', vwap: 'home' });
});

const chosenName = (e: KeyPress): string | null => { const c = chooseKey(e); return c && 'name' in c && c.no === undefined ? c.name : null; };

test('what a press can be as a key: a letter, a digit or a sign alone; the rest says why not', () => {
  assert.equal(chosenName(press('b')), 'b');
  assert.equal(chosenName(press('B', { shiftKey: true })), 'b', 'Caps Lock or Shift: the same letter');
  assert.equal(chosenName(press('8', { code: 'Digit8' })), '8');
  assert.equal(chosenName(press('=', { code: 'Equal' })), '+');
  assert.equal(chosenName(press('ü', { code: 'BracketLeft' })), 'ü');
  assert.equal(chosenName(press('и', { code: 'KeyB' })), 'b', 'a Russian keyboard\'s letter by its place, as it is matched');
  for (const key of ['Enter', ' ', 'ArrowLeft', 'F5', 'PageUp', 'Insert', 'Dead']) assert.deepEqual(chooseKey(press(key, { code: key })), { no: 'unusable' }, key);
  assert.deepEqual(chooseKey(press('b', { ctrlKey: true })), { no: 'modifier' });
  assert.deepEqual(chooseKey(press('@', { code: 'KeyQ', ctrlKey: true, altKey: true })), { no: 'modifier' }, 'AltGr');
  for (const key of ['Shift', 'Control', 'AltGraph', 'CapsLock']) assert.equal(chooseKey(press(key, { code: key, ctrlKey: key === 'Control' })), null, `${key} alone: nothing to say yet`);
  assert.equal(chooseKey(press('b', { repeat: true })), null);
});

test('a key that was chosen is the one its own press finds, on every layout, whoever had it', () => {
  const presses: KeyPress[] = [];
  for (const key of 'abcdefghijklmnopqrstuvwxyzäöüßéñçığş890') presses.push(press(key, { code: 'KeyQ' }), press(key === 'ß' ? 'ẞ' : key.toUpperCase(), { code: 'KeyQ' }));
  for (const key of '!"#$%&/()=+*-_.,;:<>|@€§°^`~\'\\[]{}') presses.push(press(key, { code: 'Digit9', shiftKey: true }), press(key, { code: 'Digit3', shiftKey: true }), press(key, { code: 'BracketLeft' }));
  for (const [key, code] of [['й', 'KeyQ'], ['х', 'BracketLeft'], ['ъ', 'BracketRight'], ['ж', 'Semicolon'], ['ї', 'BracketRight'], ['ㅂ', 'KeyQ'], ['た', 'KeyQ']] as const) presses.push(press(key, { code }));
  for (const p of presses) {
    const choice = chooseKey(p);
    assert.ok(choice && 'name' in choice && choice.no === undefined, `${p.key} on ${p.code}`);
    for (const id of ['coin', 'right-column', 'footprint']) {
      const chosen = giveKey({}, id, choice.name);
      assert.equal(matchShortcut(p, false, workOut(chosen))?.id, id, `${p.key} on ${p.code}`);
      assert.deepEqual(readChosen(JSON.parse(JSON.stringify(chosen))), chosen, `${choice.name} is kept as it was chosen`);
      unique(chosen);
    }
  }
});

test('a shortcut that a press found by the key\'s place alone is told it has no key, once that key is something else', () => {
  const give = (chosen: Chosen, id: string, e: KeyPress): Chosen => { const c = chooseKey(e); assert.ok(c && 'name' in c && c.no === undefined); return givePress(chosen, id, c); };
  const ue = press('ü', { code: 'BracketLeft' });
  const german = give({}, 'show-oi', ue);
  assert.deepEqual(german, { 'show-oi': 'ü', 'left-column': null }, 'its [ needs AltGr there: it would have failed in silence');
  assert.equal(matchShortcut(ue, false, workOut(german))?.id, 'show-oi');
  assert.deepEqual(give({}, 'left-column', ue), { 'left-column': 'ü' }, 'given to the column itself');
  assert.deepEqual(give({ 'left-column': 'ü' }, 'show-oi', ue), { 'show-oi': 'ü', 'left-column': null }, 'and taken from it: not its [ again, which is that same key');
  assert.deepEqual(give({ 'left-column': 'c' }, 'show-oi', press('c')), { 'show-oi': 'c' }, 'another key taken from it: its own again');
  assert.deepEqual(give({}, 'show-oi', press('+', { code: 'BracketRight' })), { 'show-oi': '+' }, 'the German + found Zoom, never the right column');
  assert.deepEqual(give({}, 'show-oi', press('[', { code: 'BracketLeft' })), { 'show-oi': '[' }, 'a US keyboard: the key itself moves');
  // A French ^ is a dead key: in the place of [, it is that key.
  assert.equal(chosenName(press('Dead', { code: 'BracketLeft' })), '[');
});

test('what is read back from storage: junk gives the page\'s own keys, never an error, a fixed key or one key twice', () => {
  for (const junk of [null, undefined, 7, 'x', [], ['b'], {}, { trades: 5 }, { trades: {} }, { trades: 'bb' }, { trades: '' }, { trades: ' ' }, { trades: 'B' }, { trades: '=' }, { trades: 'enter' }, { trades: '?' }, { trades: '1' }, { trades: 'home' },
    { trades: 'shift+f10' }, { list: 'b' }, { menu: null }, { nothing: 'b' }, { constructor: 'b' }, JSON.parse('{"__proto__":{"trades":"b"}}')]) assert.deepEqual(readChosen(junk), {}, JSON.stringify(junk));
  assert.deepEqual(readChosen({ trades: 'b', vwap: 'b', footprint: null, draw: 'd', nothing: 'c' }), { trades: 'b', footprint: null }, 'the first of two, and no choice for the page\'s own key');
  for (const chosen of [{ trades: 'b', vwap: 'b' }, { trades: '?' }, { trades: 'f', footprint: 't' }, { 'left-column': ']', 'right-column': '[' }] as Chosen[]) unique(chosen);
  const swapped = workOut({ trades: 'f', footprint: 't' });
  assert.equal(swapped.find(s => s.id === 'trades')!.key, 'f'); assert.equal(swapped.find(s => s.id === 'footprint')!.key, 't');
});

test('the caps: a letter as a capital, where the capital is that letter', () => {
  assert.deepEqual(['f', 'ü', 'ß', '+', '-', '[', '8'].map(capOf), ['F', 'Ü', 'ß', '+', '−', '[', '8']);
  assert.deepEqual(capsOf(SHORTCUTS.find(s => s.id === 'recenter')!), ['R', 'Home']);
  assert.deepEqual(capsOf(workOut({ recenter: null }).find(s => s.id === 'recenter')!), ['Home']);
});

test('the panes in the list are the Panels deck\'s buttons, by the same names in the same order', () => {
  const panes = (file: string, start: string): string => {
    const line = fs.readFileSync(file, 'utf8').split('\n').find(l => l.startsWith(start));
    assert.ok(line, `${start} is one line of ${file}`);
    return line.slice(line.indexOf('= [[') + 2);
  };
  assert.equal(panes('src/app/shortcuts.ts', 'const PANES'), panes('src/app/toolbar.ts', 'const PANE_TOGGLES'));
});

test('what the keys without a key of their own do', () => {
  const show = { depth: false, oi: true } as AppState['show'];
  assert.deepEqual(showPatch({ show }, 'depth'), { show: { depth: true, oi: true }, depthFirst: true }, 'the first Depth pane too');
  assert.deepEqual(showPatch({ show }, 'oi'), { show: { depth: false, oi: false } });
  assert.deepEqual(timeframePatch({ timeframe: '15m' }, 1), { timeframe: '30m' });
  assert.deepEqual(timeframePatch({ timeframe: '1m' }, -1), {}); assert.deepEqual(timeframePatch({ timeframe: '1d' }, 1), {});
  assert.deepEqual((['all', 'spot', 'perp'] as const).map(scope => scopePatch({ scope }).scope), ['spot', 'perp', 'all']);
});

test('a button that names its shortcut names one of the table, and no text of the page names a key a person can change', () => {
  const files = fs.readdirSync('src/app', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).map(f => [f, fs.readFileSync(`src/app/${f}`, 'utf8')] as const);
  const ids = new Set(SHORTCUTS.map(s => s.id)), named: string[] = [];
  for (const [file, text] of files) {
    for (const [, id] of text.matchAll(/dataset\.shortcut = '([^']+)'/g)) named.push(id!);
    // The toolbar's buttons that have one, as pairs of a button and an id.
    if (file === 'toolbar.ts') for (const [, id] of text.slice(text.indexOf('for (const [button, id] of [['), text.indexOf('button.dataset.shortcut = id')).matchAll(/\[this\.#\w+, '([^']+)'\]/g)) named.push(id!);
    assert.doesNotMatch(text, /t\((['`])(?:(?!\1).)*(?:\(keyboard: |[Pp]ress [A-Z] |, [A-Z] returns )/, `${file}: the tooltip says the key (data-shortcut), the words do not`);
  }
  assert.ok(named.length > 20, `${named.length} buttons`);
  for (const id of named) assert.ok(ids.has(id) || (id === 'liqLevels' && !liqLevelsUrl()), id);
});

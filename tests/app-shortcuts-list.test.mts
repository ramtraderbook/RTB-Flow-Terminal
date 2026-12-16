import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHORTCUTS, capsOf, giveKey, workOut } from '../src/app/shortcuts.ts';
import { changeText } from '../src/app/keys-panel.ts';

// The keyboard shortcuts' pop-up (keys-panel.ts). Its caps' column had a fixed least width and caps that could shrink: "Shift+F10"
// was cut off under "Menu key", whose words broke onto two lines, and the row's name started further right than every other (Karl, 2026-12-15),
// in all twelve languages and four frames. The stylesheet lays the list out; what it has to say for that not to come back is held here.

/** The declarations the stylesheets' rules give `selector`, the rule naming it alone or among others, later ones over earlier. */
function declared(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const file of ['src/app/styles.css', 'src/app/chrome.css', 'src/app/mobile.css']) {
    const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selectors!.split(',').some(s => s.trim() === selector)) continue;
      for (const line of body!.split(';')) { const at = line.indexOf(':'); if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim(); }
    }
  }
  return out;
}

test('a cap keeps its words on one line and its own width', () => {
  const kbd = declared('.keys-list kbd');
  assert.equal(kbd['white-space'], 'nowrap', 'the words of a cap never break');
  assert.equal(kbd.flex, 'none', 'a cap never gives its width away: a narrower one is drawn over by the next');
  assert.equal(declared('.keys-caps')['flex-wrap'], 'wrap', 'caps that do not fit side by side stand one under the other');
});

test('each column is one grid, so every name in it starts at one edge: the caps\' column is as wide as the widest cap in it', () => {
  const list = declared('.keys-list'), row = declared('.keys-row');
  assert.equal(list.display, 'grid');
  assert.match(list['grid-template-columns'] ?? '', /^minmax\(\d+px, min-content\) minmax\(0, 1fr\)$/);
  assert.equal(row.display, 'grid');
  assert.equal(row['grid-template-columns'], 'subgrid', 'a row takes the list\'s columns, not columns of its own');
});

test('no language\'s cap takes the names\' room', () => {
  const wide = (text: string): number => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) >= 0x2e80 ? 1.7 : 1), 0);
  const caps = new Set(SHORTCUTS.flatMap(capsOf));
  for (const file of fs.readdirSync('src/app/i18n').filter(f => f.endsWith('.json'))) {
    const pack = JSON.parse(fs.readFileSync(`src/app/i18n/${file}`, 'utf8')) as Record<string, unknown>;
    // Fourteen letters of the caps' 11.5 px face are some 110 px of the pop-up's 350.
    for (const cap of caps) { const words = typeof pack[cap] === 'string' ? pack[cap] : cap; assert.ok(wide(words) <= 14, `${file}: ${words}`); }
  }
});

test('what the strip says of a change: its own key, whose key it was, and who has a key again', () => {
  const said = (before: Record<string, string | null>, id: string, key: string | null): string => changeText(workOut(before), workOut(giveKey(before, id, key)), id);
  assert.equal(said({}, 'trades', 'b'), 'Trades has B now.');
  assert.equal(said({}, 'trades', 'f'), 'Trades has F now. Footprint has no key now.');
  assert.equal(said({ trades: 'f' }, 'trades', 't'), 'Trades has T now. Footprint has F again.');
  assert.equal(said({}, 'trades', null), 'Trades has no key now.');
  assert.equal(said({}, 'range', 'r'), 'Range has R now. Recenter keeps Home.', 'the way back to now is never lost');
  assert.equal(said({}, 'trades', 't'), '', 'the key it has already: nothing changed, nothing to undo');
});

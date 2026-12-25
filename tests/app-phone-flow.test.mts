import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LAYOUT_KEYS, initialState, readPhoneFlow } from '../src/app/store.ts';

const saved = (blob: Record<string, unknown> | null, run: () => void): void => {
  const real = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 390, localStorage: { getItem: () => blob ? JSON.stringify(blob) : null, setItem: () => {} } };
  try { run(); } finally { if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real; }
};

test('a phone\'s Flow tab has a view of its own, by venue, by size or by trader, by venue at first; kept in this browser, never in a layout (Karl, 2026-11-29 and 2026-12-23)', () => {
  assert.deepEqual(['sizes', 'flow', 'traders', 'trades', undefined, 3, 'nonsense'].map(readPhoneFlow), ['sizes', 'flow', 'traders', 'flow', 'flow', 'flow', 'flow']);
  saved(null, () => assert.equal(initialState(true, true).phoneFlow, 'flow', 'a first visit: Flow (Sizes still reads the order sizes at 6 s)'));
  saved({ phoneFlow: 'sizes' }, () => assert.equal(initialState(true, true).phoneFlow, 'sizes'));
  saved({ phoneFlow: 'traders' }, () => assert.equal(initialState(true, true).phoneFlow, 'traders', 'the tab opens on By trader again'));
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('phoneFlow'));
  const store = fs.readFileSync('src/app/store.ts', 'utf8');
  assert.match(store, /'phoneTape', 'phoneTapeTab', 'ladderLength', 'phoneFlow', /, 'saved with the page');
});

test('the Flow tab shows its three keys in sight and a press sets the phone\'s own view; the Tape keeps its tab', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  const pane = fs.readFileSync('src/app/panes/cvd-pane.ts', 'utf8');
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(main, /cvd\.phoneView = \(\) => isPhone\(\) \? \(dock\.tab === 'candle' \? 'trades' : store\.state\.phoneFlow\) : null;/);
  assert.match(main, /if \(changed\.has\('flowView'\) \|\| changed\.has\('phoneFlow'\)\) cvd\.viewChanged\(\);/);
  assert.match(pane, /if \(!isPhone\(\)\) \{ if \(this\.store\.state\.flowView !== id\) this\.store\.set\(\{ flowView: id \}\); return; \}/);
  assert.match(pane, /if \(id !== 'trades' && this\.store\.state\.phoneFlow !== id\) this\.store\.set\(\{ phoneFlow: id \}\);/);
  assert.match(css, /html\[data-layout\^="phone"\] \.pane\.cvd:not\(\[data-view="trades"\]\) \.pane-head strong\.cvd-views \{ display: flex;/);
  assert.match(css, /strong\.cvd-views \.cvd-view\[data-view="trades"\] \{ display: none; \}/);
  assert.doesNotMatch(css, /cvd-view\[data-view="traders"\] \{ display: none/, 'By trader is one tap from the other two (Karl, 2026-12-23)');
  assert.match(css, /strong\.cvd-views \.cvd-view \{ flex: 1 1 auto;/, 'each key as wide as its words ask: equal thirds cut the longest name');
  assert.match(css, /html\[data-layout="phone"\] \.pane\.cvd:not\(\[data-view="trades"\]\) \.cvd-seg \{ order: 3; flex: 1 0 100%; \}/, 'the spans a row of their own under the keys');
});

test('the Tape tab\'s head keeps the room above its keys below them too (Karl, 2026-11-30: no space between the buttons and the bottom of the row)', () => {
  const css = fs.readFileSync('src/app/mobile.css', 'utf8'), head = fs.readFileSync('src/app/pane-head.css', 'utf8');
  assert.match(css, /html\[data-layout\^="phone"\] \.pane\.cvd \.pane-head \{[^}]*padding: 6px var\(--ph-edge\) 0;/, '6 px above the keys of every view');
  // The Tape wears the row every panel of a phone shares: keys of 40 px in 44, the same 2 px above and below them.
  assert.match(head, /html\[data-layout\^="phone"\] \.pane \.pane-head\.ph-row \{[^}]*box-sizing: border-box; height: 44px;[^}]*padding: 2px var\(--ph-edge\);/);
});

test('By trader on a phone: its groups a row of the header, the gear\'s place kept, the keys\' names in three steps, and no settings of its own (Karl, 2026-12-23)', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  const pane = fs.readFileSync('src/app/panes/cvd-pane.ts', 'utf8');
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(css, /html\[data-layout\^="phone"\] \.pane\.cvd \.pane-head \.cvd-split \{ order: 8; flex: 1 0 100%;/, 'over the line that reads the chart out (order 9)');
  assert.match(pane, /if \(phone\) this\.#readout\.before\(this\.#splitBar\); else this\.controls\.after\(this\.#splitBar\);/, 'and back under the header on the computer');
  assert.match(css, /\.pane\.cvd\[data-view="traders"\] \.pane-head \.cvd-gear \{ visibility: hidden; \}/, 'gone it would move the three keys under the finger');
  // Whole names, else the short ones, else those a little smaller; measured, so no language is named anywhere.
  assert.match(pane, /if \(!cut\('\.long'\)\) return;\n\s+this\.root\.classList\.add\('narrow'\);\n\s+this\.root\.classList\.toggle\('narrower', cut\('\.short'\)\);/);
  assert.match(css, /\.pane\.cvd\.narrower \.pane-head strong\.cvd-views \.cvd-view \{ padding: 0 4px; font-size: 13px; \}/);
  // Its one choice is in sight, so the Settings sheet has no section for it (the gear's panel would open on another view's choices).
  assert.match(main, /\(tab === 'flow' && cvd\.activeView !== 'traders'\)/);
  // Without Plus the chart keeps the price, and the words with the way there stand in the rows' room, in the pane: nothing opens by itself.
  assert.match(pane, /if \(phone\) this\.#plusLink\.style\.top = /);
});

test('the order and the shares go by the key pressed, so the phone has no second choice of time; an order made of the first answers is made again (Karl, 2026-12-23)', () => {
  const pane = fs.readFileSync('src/app/panes/cvd-pane.ts', 'utf8');
  assert.match(pane, /\.\.\.\(isPhone\(\) \? \[\] : \[selectRow\(t\('Rank and share over'\)/);
  assert.match(pane, /\.\.\.\(isPhone\(\) \? \[\] : \[selectRow\(t\('Share over'\)/);
  assert.match(pane, /const rankMs = rankWindowMs\(cfg, phone\)/);
  assert.match(pane, /\.\.\.\(phone \? \{ drawnMs: rankMs \} : \{\}\)/);
  // By size: the bars drawn serve the shares too, so a day's shares ask for no day of minutes.
  assert.match(pane, /joint = isPhone\(\) \|\| \(tf === '1m' && model\.t1 >= now - 60_000\)/);
  // MEXC answered first and stood over Binance for a minute with a third of its share.
  assert.match(pane, /if \(waits < this\.#rankWaits && \(cfg\.auto \|\| !this\.#rankWhole\)\) this\.#ranker\.reset\(\);/);
});

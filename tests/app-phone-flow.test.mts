import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LAYOUT_KEYS, initialState, readPhoneFlow } from '../src/app/store.ts';

const saved = (blob: Record<string, unknown> | null, run: () => void): void => {
  const real = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 390, localStorage: { getItem: () => blob ? JSON.stringify(blob) : null, setItem: () => {} } };
  try { run(); } finally { if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real; }
};

test('a phone\'s Flow tab has a view of its own, Flow or Sizes, Flow at first; kept in this browser, never in a layout (Karl, 2026-11-29)', () => {
  assert.deepEqual(['sizes', 'flow', 'trades', undefined, 3].map(readPhoneFlow), ['sizes', 'flow', 'flow', 'flow', 'flow']);
  saved(null, () => assert.equal(initialState(true, true).phoneFlow, 'flow', 'a first visit: Flow (Sizes still reads the order sizes at 6 s)'));
  saved({ phoneFlow: 'sizes' }, () => assert.equal(initialState(true, true).phoneFlow, 'sizes'));
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('phoneFlow'));
  const store = fs.readFileSync('src/app/store.ts', 'utf8');
  assert.match(store, /'phoneTape', 'phoneTapeTab', 'ladderLength', 'phoneFlow', /, 'saved with the page');
});

test('the Flow tab shows its two keys in sight and a press sets the phone\'s own view; the Tape keeps its tab', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  const pane = fs.readFileSync('src/app/panes/cvd-pane.ts', 'utf8');
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(main, /cvd\.phoneView = \(\) => isPhone\(\) \? \(dock\.tab === 'candle' \? 'trades' : store\.state\.phoneFlow\) : null;/);
  assert.match(main, /if \(changed\.has\('flowView'\) \|\| changed\.has\('phoneFlow'\)\) cvd\.viewChanged\(\);/);
  assert.match(pane, /if \(!isPhone\(\)\) \{ if \(this\.store\.state\.flowView !== id\) this\.store\.set\(\{ flowView: id \}\); return; \}/);
  assert.match(pane, /if \(id !== 'trades' && id !== 'traders' && this\.store\.state\.phoneFlow !== id\) this\.store\.set\(\{ phoneFlow: id \}\);/);
  assert.match(css, /html\[data-layout\^="phone"\] \.pane\.cvd:not\(\[data-view="trades"\]\) \.pane-head strong\.cvd-views \{ display: flex;/);
  assert.match(css, /strong\.cvd-views \.cvd-view\[data-view="trades"\] \{ display: none; \}/);
  assert.match(css, /strong\.cvd-views \.cvd-view\[data-view="traders"\] \{ display: none; \}/, 'By trader is a desktop view for now');
  assert.match(css, /html\[data-layout="phone"\] \.pane\.cvd:not\(\[data-view="trades"\]\) \.cvd-seg \{ order: 3; flex: 1 0 100%; \}/, 'the spans a row of their own under the keys');
});

test('the Tape tab\'s head keeps the room above its keys below them too, held upright (Karl, 2026-11-30: no space between the buttons and the bottom of the row)', () => {
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(css, /html\[data-layout\^="phone"\] \.pane\.cvd \.pane-head \{[^}]*padding: 6px var\(--ph-edge\) 0;/, '6 px above the keys of every view');
  assert.match(css, /html\[data-layout="phone"\] \.pane\.cvd\[data-view="trades"\] \.pane-head \{ padding-bottom: 6px; \}/, 'and the Tape tab\'s 6 px below them');
});

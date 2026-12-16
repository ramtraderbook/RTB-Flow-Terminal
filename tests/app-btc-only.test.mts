// Liquidation levels are BTC's alone, said before a coin is chosen and never left as live-looking buttons over a dead message (Karl,
// 2026-11-30: "if I switch to another ticker, then I get a message on the screen that liquidations are only supported for Bitcoin ... make it
// clear upfront that only Bitcoin is supported for certain features"). The picker says it above the list and names the levels on BTC's row,
// while the levels are on and have an address; the phone's Liq tab on another coin shows only the reason and the way back to BTC. The dock's
// rule (a saved Liq tab does not open on another coin) is pinned in app-dock.test.mts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file: string): string => fs.readFileSync(file, 'utf8');

test('the coin picker says it above the list and names the levels on BTC\'s row, while they are on and have an address', () => {
  const dialog = read('src/app/coin-dialog.ts'), toolbar = read('src/app/toolbar.ts');
  assert.match(dialog, /export async function openCoinDialog\(opts: \{ liq\?: boolean; positions\?: boolean \} = \{\}\): Promise<void>/);
  assert.match(dialog, /const btcNote = opts\.liq && opts\.positions \? t\('Liquidation levels and \+PnL positions are for BTC only for now\.'\) : opts\.liq \? t\('Liquidation levels are for BTC only for now\.'\)\s+: opts\.positions \? t\('\+PnL positions are for BTC only for now\.'\) : '';/);
  assert.match(dialog, /dialog\.replaceChildren\(el\('h3', \{ textContent: t\('Coin'\) \}\), \.\.\.\(btcNote \? \[el\('p', \{ class: 'coin-liq-note', textContent: btcNote \}\)\] : \[\]\), search, rows,/, 'above the search and the list, not under sixty rows');
  assert.match(dialog, /const btcOnly = \[\.\.\.\(opts\.liq \? \[t\('Liq levels'\)\] : \[\]\), \.\.\.\(opts\.positions \? \[t\('\+PnL positions'\)\] : \[\]\)\];/);
  assert.match(dialog, /coin === 'BTC' \? btcOnly : isSingleMarket\(coin\)/);
  assert.match(dialog, /tags\(c\.coin\)\.map\(textContent => el\('span', \{ class: 'coin-tag', textContent \}\)\)/);
  // The condition is the Liq tab's own: the levels on, with an address to be read from.
  assert.match(toolbar, /const liq = this\.store\.state\.liqLevels\.on && !!liqLevelsUrl\(\); void lazy\(\(\) => import\('\.\/coin-dialog\.ts'\)\)\.then\(m => m\?\.openCoinDialog\(\{ liq, positions: this\.positionsOffered\?\.\(\) \?\? false \}\)\);/);
  assert.match(read('src/app/styles.css'), /dialog\.coins p\.coin-liq-note \{[^}]*border-left: 3px solid var\(--ui\);/);
});

test('the Liq tab on another coin shows the reason and the way back to BTC, none of its buttons, upright and sideways', () => {
  const pane = read('src/app/panes/liq-pane.ts'), css = read('src/app/mobile.css');
  assert.match(pane, /if \(currentCoin\(\)\.coin !== BTC\.coin\) \{/);
  assert.match(pane, /el\('button', \{ type: 'button', class: 'liq-to-btc', textContent: t\('Switch to BTC'\), onclick: \(\) => switchCoin\(BTC\.coin\) \}\)/);
  assert.match(pane, /this\.root\.classList\.add\('other-coin'\);/);
  assert.match(css, /\.pane\.liq\.other-coin > :not\(\.liq-head, \.liq-other-coin\) \{ display: none !important; \}/, 'over the sideways display: contents too');
  assert.match(css, /html\[data-layout="phone-landscape"\] main\[data-tab="liq"\]:not\(\[data-tab="map"\]\) \.pane\.liq\.other-coin \.liq-other-coin \{ grid-column: 3; grid-row: 4 \/ -1; \}/);
  // The source says the same for the levels themselves: another coin than BTC is "other-coin".
  assert.match(read('src/app/liq-levels.ts'), /if \(coin\.coin !== BTC\.coin\) \{ this\.state = 'other-coin';/);
});

test('every language has the way back to BTC', () => {
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(read(`src/app/i18n/${lang}.json`)) as Record<string, string>;
    assert.ok(pack['Switch to BTC']?.includes('BTC'), lang);
  }
});

/** The compact bar's Plus key (2026-12-07): on a phone it takes the fold arrow's place, so folding the bar must stay reachable there and nowhere be lost. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const toolbar = read('src/app/toolbar.ts'), button = read('src/app/plus/button.ts'), css = read('src/app/mobile.css');

test('the fold arrow goes only on a phone with the Plus key, and there alone Settings folds the bar', () => {
  // The same two conditions: the phone arrangement (device.ts isPhone: data-layout phone or phone-landscape) and Plus placed (`.has-plus`).
  assert.match(css, /html\[data-layout\^="phone"\]\[data-bar="compact"\] \.toolbar\.has-plus \.bar-collapse \{ display: none; \}/);
  assert.match(toolbar, /this\.root\.classList\.toggle\('has-plus', plusPlaced\(\)\);/);
  assert.match(toolbar, /\.\.\.\(isPhone\(\) && plusPlaced\(\) \? \[fold\] : \[\]\)/);
  assert.match(toolbar, /const fold = button\(t\('Hide the controls'\), \(\) => \{ this\.#sheet\?\.close\(\); this\.store\.set\(\{ barCollapsed: true \}\); \}\);/);
  // No other rule takes the arrow off the compact bar.
  assert.equal([...css.matchAll(/bar-collapse[^{]*\{[^}]*display: none/g)].length, 1);
});

test('Plus ends the compact bar\'s row and keeps one width, on or off', () => {
  assert.match(toolbar, /this\.#flip, this\.#more, \.\.\.\(plusPlaced\(\) \? \[this\.#plus\] : \[\]\), this\.#collapse\),/);
  assert.match(css, /html\[data-bar="compact"\] \.toolbar \.plus-btn \{ position: relative; order: 6; flex: none; width: \d+px;/);
  assert.doesNotMatch(css, /\.plus-btn\.on[^{]*\{[^}]*(width|padding|border-width|font)/);
  // One element, one place: the key is not in Settings' tools as well.
  assert.doesNotMatch(toolbar, /sheet-tiles' \}, \.\.\.\(plusPlaced\(\) \? \[this\.#plus\]/);
});

test('the key shows which plan is on, the same on both bars: plain without one, solid with Plus, a plate of its own with Pro', () => {
  const styles = read('src/app/styles.css'), rule = (sel: string): string => { const i = styles.indexOf(`\n${sel} {`); assert.ok(i >= 0, sel); return styles.slice(i, styles.indexOf('}', i)); };
  assert.match(button, /key\.classList\.toggle\('on', on\); key\.dataset\.tier = pro \? 'pro' : on \? 'plus' : 'none';/);
  assert.match(button, /key\.dataset\.light = on \? 'on' : m\.state === 'checking' && !m\.unverified \? 'checking' : 'off';/);
  const key = '.toolbar .plus-btn.plus-btn.plus-btn.on'; assert.match(rule(key), /background: linear-gradient\(var\(--ui\), var\(--ui\)\)/); assert.match(rule(`${key}[data-tier="pro"]`), /color: #fff;.*background: linear-gradient\(#0a0e16/s);
  // The light that rises when it comes on stands still where motion is not wanted, and nothing of a member's look is left to a visitor's key.
  assert.match(styles, /prefers-reduced-motion: reduce\) \{ \.toolbar \.plus-btn\.on\[data-tier="pro"\]::after \{ animation: none; \} \}/); assert.doesNotMatch(css, /plus-btn[^{]*::after/);
});

test('the phone Plus sheet under the tiers: pictures and words that scroll, the price and the ways in always in sight under them', () => {
  const sheet = read('src/app/plus/sheet.ts'), sheetCss = read('src/app/plus/sheet.css');
  assert.match(sheet, /const foot = plusTiers\(\), phone = isPhone\(\) && foot/);
  assert.match(sheet, /close\), body, \.\.\.\(foot \? \[access\] : \[\]\)\);/, 'the access card is a foot of the sheet, outside what scrolls');
  assert.match(sheetCss, /\.px-foot/);
});

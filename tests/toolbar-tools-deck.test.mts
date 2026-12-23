// The top bar's last deck without the Plus button (Karl, 2026-11-30: "Since the plus feature got delayed, this part of the top bar has a gap
// ... Place the guide and author buttons in the same row"): the Guide and the Author share the first row, Install and the screenshot the
// second as halves, the screenshot taking the whole row where installing is not offered; while Plus is sold, and again under the tiers
// (`plusPlaced`, 2026-12-02), the old rows under `.deck-tools-plus`, which no rule of the free layout reaches.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLUS_FREE, PLUS_TIERS, plusPlaced, setPlusTiersForTests } from '../src/app/plus/config.ts';

const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), css = fs.readFileSync('src/app/styles.css', 'utf8');
const rule = (selector: string): string => css.split('\n').find(line => line.startsWith(`${selector} {`)) ?? '';

test('the Plus button placed (the tiers, on since the launch, or Plus sold): Plus and the Guide share the first row; without it the Guide and the Author do, the marks the second, Install before the screenshot', () => {
  assert.equal(PLUS_FREE, true); assert.equal(PLUS_TIERS, true, 'the tiers are on since the launch');
  assert.equal(plusPlaced(), true, 'so the Plus button is placed again');
  setPlusTiersForTests(false); assert.equal(plusPlaced(), false, 'Plus free without the tiers: no button'); setPlusTiersForTests(null);
  assert.match(toolbar, /!plusPlaced\(\)\s*\?\s*deck\('tools', 'RTB FLOW', \[this\.#guide, this\.#author\], \[this\.#install\.root, this\.#shot, \.\.\.unhosted\]\)/);
  assert.match(toolbar, /:\s*deck\('tools', 'RTB FLOW', \[this\.#plus, this\.#guide\], \[this\.#author, this\.#install\.root, this\.#shot, \.\.\.unhosted\]\)/, 'sold or tiered: as before');
  assert.match(toolbar, /#brand = el\('span', \{ class: 'brand' \}, lmfPlate\(\)\);/);
  const plate = toolbar.split('\n').find(line => line.startsWith('const lmfPlate =')) ?? '';
  assert.match(plate, /textContent: 'RTB FLOW'/, 'the plate shows the fork\'s short mark');
  assert.match(plate, /tip: 'RTB Flow Terminal'/, 'the tip names the fork');
  assert.match(plate, /ariaLabel: 'RTB Flow Terminal'/, 'the accessible name is the fork');
  assert.doesNotMatch(plate, /\bLMF\b|LiquidityMapperFast/, 'never upstream\'s product mark in the helper');
  assert.match(toolbar, /tools\.classList\.toggle\('deck-tools-plus', plusPlaced\(\)\);/);
});

test('the first row gives each name its own width, the second is halves, and the screenshot takes the whole row where installing is not offered', () => {
  assert.match(rule('.toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row'), /grid-template-columns: auto auto;/, 'never twice the longer name');
  assert.match(rule('.toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row:last-of-type'), /grid-template-columns: 1fr 1fr;/);
  assert.match(rule('.toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row:has(> button.install[hidden]) > button.icon-btn'), /grid-column: 1 \/ -1;/);
  assert.match(rule(':root:not([data-frame="bevel"]) .toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row:first-of-type > button'), /padding-inline: 3px;/, 'the names\' sides as the Panels deck\'s, the bevel frame its own');
});

test('the Plus layout keeps its own columns, and no rule of the free layout reaches it', () => {
  assert.match(rule('.toolbar.cockpit .deck-tools-plus .deck-row'), /grid-template-columns: minmax\(0, 1fr\) 24px 24px;/);
  assert.match(rule('.toolbar.cockpit .deck-tools-plus .deck-row:first-of-type'), /grid-template-columns: auto minmax\(0, 1fr\);/);
  assert.match(rule('.toolbar.cockpit .deck-tools-plus .deck-row:has(> button.install[hidden]) > .author-btn'), /grid-column: 1 \/ 3;/, 'the Author, by its class: a `:has()` rule ends in a class (app-css-has.test.mts)');
  const placing = css.split('\n').filter(line => /^(:root\S* )?\.toolbar\.cockpit \.deck-tools\b[^{]*\.deck-row[^{]*\{[^}]*(grid-template-columns|grid-column|padding)/.test(line));
  // The marks' own boxes (no sides: icons) are the same in both layouts; every other rule that places the rows names its layout.
  const scoped = placing.filter(line => !line.startsWith('.toolbar.cockpit .deck-tools .deck-row > button'));
  assert.equal(scoped.length, 7, scoped.join('\n'));
  for (const line of scoped) assert.match(line, /\.deck-tools(:not\(\.deck-tools-plus\)|-plus) /, line);
});

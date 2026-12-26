// RTB merge layout checks: the folded bar hides decks already folded into upright keys, and our FP* tool keeps its text/icon labels.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('a folded bar hides decks already folded into upright keys at 1100x800', () => {
  const css = fs.readFileSync('src/app/styles.css', 'utf8');
  assert.match(css, /\.toolbar\.cockpit\.collapsed > \.deck\.deck-collapsed,\s*\.toolbar\.cockpit\.collapsed\.fitting-collapsed > \.deck\[data-collapsible="1"\] \{ display: none; \}/);
  // The deck-fold rule is more specific than the plain folded-bar rule, so the companion rule must follow it in the file.
  const folded = css.indexOf('.toolbar.cockpit:not(.fitting) .deck.deck-collapsed,');
  const hidden = css.indexOf('.toolbar.cockpit.collapsed > .deck.deck-collapsed,');
  assert.ok(folded >= 0 && hidden > folded, 'the hiding rule follows the folding rule');
});

test('the folded bar keeps its expand strip and our RTB FLOW mark unchanged', () => {
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  assert.match(toolbar, /class: 'bar-expand'.*onclick: \(\) => this\.store\.set\(\{ barCollapsed: false \}\)/);
  assert.match(toolbar, /textContent: 'RTB FLOW', tip: 'RTB Flow Terminal'/);
  const fs2 = fs.readFileSync('src/rtb/mode/footprint-mode-runtime.ts', 'utf8');
  assert.match(fs2, /class: 'rtb-fp-tool'/);
  assert.match(fs2, /el\('span', \{ class: 'rtb-fp-label', textContent: ours\('FP'\) \}\)/);
});

/** A phone's Waves key (Karl, 2026-12-10): the glass in one tap from the top bar, in the Tape tab's key's place, a lens of its own over the glass. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), mobile = fs.readFileSync('src/app/mobile.css', 'utf8'), glass = fs.readFileSync('src/app/glass/ui-glass.ts', 'utf8');
const styles = fs.readFileSync('src/app/styles.css', 'utf8');

test('the key switches the same setting as the Settings sheet\'s switch and the full bar\'s lamp, and says so to a screen reader', () => {
  assert.match(toolbar, /#waves = el\('button', \{ type: 'button', class: 'waves-btn', ariaLabel: t\('Waves'\), tip: t\('Waves: [^']+'\), onclick: \(\) => this\.store\.set\(\{ material: this\.store\.state\.material === 'glass' \? 'solid' : 'glass' \}\) \}/);
  assert.match(toolbar, /lamp\(this\.#waves, state\.material === 'glass'\); this\.#waves\.setAttribute\('aria-pressed', String\(state\.material === 'glass'\)\);/);
});

test('it stands in the Tape tab\'s key\'s place: beside it in the compact row, hidden exactly where that key shows, with its widths', () => {
  assert.match(toolbar, /this\.#spacer, this\.#installBar\.root, this\.#tapeView, this\.#waves, this\.#status,/);
  assert.match(toolbar, /b\.hidden = shows === null;\n\s*\/\/[^\n]*\n\s*if \(this\.#waves\.hidden !== !b\.hidden\) this\.#waves\.hidden = !b\.hidden;/);
  // The same widths as that key at every phone width: upright it only takes that key's place in the row.
  const widths = [...mobile.matchAll(/:is\(([^)]*tape-view-btn:not\(\[hidden\]\)[^{]*)\) \{ width: (\d+)px/g)];
  assert.ok(widths.length >= 3);
  for (const [, list] of widths) assert.match(list!, /\.waves-btn:not\(\[hidden\]\)/);
  assert.match(mobile, /html\[data-layout\^="phone"\]\[data-bar="compact"\] \.toolbar \.waves-btn:not\(\[hidden\]\) \{ order: 4;[^}]*width: 44px;/);
});

test('where the row has no room for it, the key gives way, as measured in the page, never by a width; switching it measures nothing', () => {
  // As specific as the rule that shows it and more (a class), so it wins wherever that one applies.
  const show = mobile.indexOf('.toolbar .waves-btn:not([hidden]) { order: 4;'), give = mobile.indexOf('.toolbar .waves-btn.no-room:not([hidden]) { display: none; }');
  assert.ok(show > 0 && give > show);
  assert.doesNotMatch(mobile, /max-width[^{]*\{[^}]*waves-btn[^}]*display: none/, 'no width decides it');
  // Measured when the window or the fonts change (the bar's refit), the coin's name or the Install key, and the tab (setTapeView).
  assert.match(toolbar, /this\.#fit\(\); this\.#fitRow\(\);/);
  assert.match(toolbar, /roomFor\.observe\(this\.#coin\); roomFor\.observe\(this\.#installBar\.root\);/);
  assert.match(toolbar, /this\.#waves\.hidden = !b\.hidden;\n\s*this\.#askRow\(\);/);
  const sync = toolbar.slice(toolbar.indexOf('lamp(this.#waves,') - 200, toolbar.indexOf('lamp(this.#waves,') + 200);
  assert.doesNotMatch(sync, /fitRow|askRow/);
});

test('only a phone\'s bar shows it; the desktop\'s stylesheet does not know it', () => {
  assert.match(mobile, /^\.waves-btn \{ display: none; \}$/m);
  assert.doesNotMatch(styles, /waves-btn|waves-ico/);
});

test('its waves move by a transform only, only while it is on, and never with reduced motion; no blur, no backdrop filter', () => {
  const block = mobile.slice(mobile.indexOf('/* A phone\'s Waves key'), mobile.indexOf('/* Light or dark in one tap'));
  assert.match(block, /@media \(prefers-reduced-motion: no-preference\) \{\n\s*\.waves-btn\[data-state="on"\] \.waves-ico i \{ animation:/);
  for (const frames of block.matchAll(/@keyframes [\w-]+ \{([^\n]*)\}/g)) assert.doesNotMatch(frames[1]!.replace(/transform: translateX\([^)]*\)/g, ''), /:/, 'a keyframe changes nothing but a transform');
  assert.doesNotMatch(block, /backdrop-filter|blur\(|drop-shadow|box-shadow/);
  assert.match(block, /\.waves-btn\[data-state="off"\] \.waves-ico \{ opacity: \.45; \}/);
});

test('the lens is drawn over the bar but is no piece of glass: not in the medium, the rects counted or the layout key', () => {
  assert.match(glass, /const LENS = '\.waves-btn'/);
  const surfaces = glass.slice(glass.indexOf('const SURFACES'), glass.indexOf('\n', glass.indexOf('const SURFACES')));
  assert.doesNotMatch(surfaces, /waves-btn/);
  assert.doesNotMatch(glass.slice(glass.indexOf('#measure(): Surface[]'), glass.indexOf('#layoutKey()')), /LENS/);
  // A classic key's face is solid: nothing is drawn behind it. The Macro view's bar has no such key.
  assert.match(glass, /frame === 'bevel' \|\| view === 'macro' \? null : document\.querySelector<HTMLElement>\(LENS\)/);
});

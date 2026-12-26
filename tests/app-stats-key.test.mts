import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Bar stats' settings open from the sliders key every settings key wears (Karl, 2026-11-20: a button reading "Stats" beside the pane's name
// "Bar stats" read as part of the name, and the settings were not found). Pinned by the source, as the side headers are (app-side-head).
const read = (name: string): string => fs.readFileSync(path.join(process.cwd(), 'src', 'app', name), 'utf8');
const panes = read('panes/lower-panes.ts'), cvd = read('panes/cvd-pane.ts'), tune = read('pane-tune.ts'), css = read('styles.css'), mobile = read('mobile.css'), chrome = read('chrome.css'), marks = read('lone-marks.css');

test('the Bar stats header opens its settings from a sliders key that says what it opens', () => {
  assert.ok(panes.includes("this.#button.className = 'icon-btn stats-gear'"), 'the key is an icon button of its own class');
  assert.ok(panes.includes("this.#button.setAttribute('aria-label', `${t('Settings')}: ${t('Bar stats')}`)"), 'a screen reader hears whose settings it opens');
  assert.match(css, /\.pane-head :is\(\.cvd-gear, \.stats-gear\) \{ --lone: var\(--lone-sliders-15\); \}/, "it wears the shared sliders, and so does the flow column's key");
  assert.equal(/#button\.textContent\s*=\s*t\('Stats'\)/.test(panes), false, 'and no longer the word Stats');
  assert.match(css, /\.pane-head\.folding > \.tune-btn, \.pane-head :is\(\.cvd-gear, \.stats-gear\) \{ --lone:/, "and the panes' folding key");
  assert.doesNotMatch(tune + cvd + panes, /M4 7h9M17 7h3M4 17h3M11 17h9/, 'none of the three carries a drawing of its own');
});

test("the pane says its messages through the wrapping helper, never as one line past a phone's edge", () => {
  assert.ok(panes.includes("this.#say(t('No statistics selected: use the settings key to add some.'))"));
  assert.doesNotMatch(panes, /fillText\(t\('No statistics selected/);
  assert.doesNotMatch(panes, /fillText\(t\('Bar stats appear once executions are recorded/);
  assert.ok(panes.includes('this.h >= 56 ? 3 : 2'), 'three lines where the pane has the height');
});

test('the key is sized as a header key on a desktop, drawn in pixels on Classic 95, and gives way on a phone to the key every panel has', () => {
  assert.match(css, /\.pane\.bars \.pane-head > \.stats-gear \{[^}]*width: var\(--head-key\); height: var\(--head-key\)/);
  assert.match(chrome, /\.pane\.bars \.pane-head > \.stats-gear \{[^}]*--lone: var\(--lone-bv-sliders\);/);
  assert.doesNotMatch(mobile, /stats-gear/);
  assert.match(read('pane-head.css'), /html\[data-layout\^="phone"\] \.pane\.phoned > \.pane-head:not\(\.ph-row\)[^{]*\{ display: none; \}/);
});

test('the shared sliders are one drawing at any size', () => {
  const drawing = (size: number): string => new RegExp(`--lone-sliders-${size}: url\\("([^"]*)"\\)`).exec(marks)![1]!.replace(/ (?:x|y|width|height)='-?[\d.]+'/g, '');
  assert.ok(drawing(15).includes('M4 7h9M17 7h3M4 17h3M11 17h9')); for (const size of [18, 20]) assert.equal(drawing(size), drawing(15), 'only the size differs');
});

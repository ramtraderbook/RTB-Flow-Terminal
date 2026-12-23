import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { guideStrings } from '../src/app/guide/strings.ts';
import { RTB_MODE_SECTION, RTB_SECTIONS } from '../src/rtb/guide/sections.ts';

const codes = LANGUAGES.map(l => l.code).filter(code => code !== 'en');
const read = (file: string): string => fs.readFileSync(path.resolve(file), 'utf8');
const json = (file: string): Record<string, unknown> => JSON.parse(read(file)) as Record<string, unknown>;

test('the mode guide section is the fourth RTB section, joins SECTIONS and keeps the legacy RTB_SECTIONS export intact', () => {
  assert.equal(RTB_MODE_SECTION.id, 'footprint-mode');
  assert.deepEqual(RTB_SECTIONS.map(section => section.id), ['footprint-levels', 'footprint-grouping', 'footprint-styles'], 'the earlier RTB_SECTIONS export stays its three sections for the earlier tests');
  const ids = SECTIONS.map(section => section.id);
  assert.ok(ids.includes('footprint-mode'), 'SECTIONS carries the mode section');
  const at = ids.indexOf('footprint-styles');
  assert.ok(at >= 0 && ids[at + 1] === 'footprint-mode', 'the mode section follows the styles section');
  assert.equal(ids.filter(id => id === 'footprint-mode').length, 1);
  const section = SECTIONS.find(s => s.id === 'footprint-mode')!;
  assert.ok(section.blocks.length >= 3);
  const text = section.blocks.map(block => block.t === 'p' || block.t === 'note' ? block.text : '').join(' ');
  assert.match(text, /free zoom|Zoom stays free/i);
  assert.match(text, /reload/i);
  assert.match(text, /FP/);
  assert.match(text, /Map/);
  assert.match(text, /Escape/);
});

test('the eleven RTB guide packs translate every mode section string and keep upstream guide keys out of the overlay', () => {
  const strings = guideStrings([...RTB_SECTIONS, RTB_MODE_SECTION], '');
  const expected = [...new Set(strings)].sort();
  assert.ok(expected.includes(RTB_MODE_SECTION.title), 'title is a guide string');
  for (const code of codes) {
    const pack = json(`src/rtb/guide/i18n/${code}.json`) as Record<string, string>;
    assert.deepEqual(Object.keys(pack).sort(), expected, `${code}: RTB guide pack keys match all RTB sections`);
    for (const [key, value] of Object.entries(pack)) {
      assert.equal(typeof value, 'string', `${code}: ${key.slice(0, 40)}`);
      assert.ok(value.trim().length > 0, `${code}: ${key.slice(0, 40)} empty`);
      assert.notEqual(value, key, `${code}: ${key.slice(0, 40)} left in English`);
    }
    const upstream = json(`src/app/guide/i18n/${code}.json`) as Record<string, string>;
    for (const key of Object.keys(pack)) assert.equal(Object.prototype.hasOwnProperty.call(upstream, key), false, `${code}: RTB guide key also upstream: ${key.slice(0, 40)}`);
  }
});

test('the page overlay packs carry every mode text in all eleven languages', () => {
  const keys = [
    'Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Leave', 'Heat behind', 'Candles across',
    'Show statistics under the candles',
    'The map zoomed for readable footprint candles, with the statistics under the chart.',
    'Zoom stays free in the mode. Leaving restores the zoom, the heatmap, the Footprint switch and the Bar stats rows you had.',
    'How much of the heatmap stays visible behind the footprint while the mode is active.',
    'How many candles fit on screen when the mode starts. Auto fits as many as print numbers, at least two.',
    'Show the Bar stats table under the candles while in the mode, with the rows kept for the mode.',
    'Footprint mode (in the Footprint panel, or the FP tab on a phone) zooms the map to readable candles, dims the heatmap behind and shows the statistics under the chart; leaving restores the zoom, heatmap, Footprint switch and Bar stats rows you had.',
  ];
  const first = json(`src/rtb/i18n/${codes[0]!}.json`);
  for (const code of codes) {
    const pack = json(`src/rtb/i18n/${code}.json`) as Record<string, string>;
    for (const key of keys) {
      assert.equal(typeof pack[key], 'string', `${code}: ${key}`);
      assert.ok(pack[key]!.trim().length > 0, `${code}: ${key} empty`);
      assert.notEqual(pack[key], key, `${code}: ${key} left in English`);
    }
    // Placeholders agree with the English key.
    for (const [key, value] of Object.entries(pack)) {
      assert.ok(!key.endsWith('*'), `${code}: key ${key} ends with asterisk`);
      const a = [...key.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      const b = [...String(value).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      assert.deepEqual(b, a, `${code}: placeholders of ${key}`);
    }
    assert.deepEqual(Object.keys(pack).sort(), Object.keys(first).sort(), `${code}: same overlay key set`);
  }
  assert.ok(!('Footprint mode' in (json('src/app/i18n/es.json') as Record<string, unknown>)), 'new texts live in the RTB overlay only');
});

test('help has our marked sentence and the page scan sees its key', () => {
  const help = read('src/app/help.ts');
  const key = 'Footprint mode (in the Footprint panel, or the FP tab on a phone) zooms the map to readable candles, dims the heatmap behind and shows the statistics under the chart; leaving restores the zoom, heatmap, Footprint switch and Bar stats rows you had.';
  assert.ok(help.includes(`t('${key}')`), 'the help sentence is in HELP.footprint');
  assert.ok(help.includes('// RTB: footprint mode help sentence'));
  for (const code of codes) assert.equal(typeof (json(`src/rtb/i18n/${code}.json`) as Record<string, string>)[key], 'string', `${code}: help key`);
});

test('the mode panel labels every control through ours(), and the help/guide texts stay plain', () => {
  const panel = read('src/app/footprint/mode-panel.ts');
  assert.ok(panel.includes("import { ours } from '../../rtb/ui/ours.ts'"), 'mode-panel imports ours');
  for (const key of ['Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Leave', 'Heat behind', 'Candles across', 'Show statistics under the candles']) {
    assert.ok(panel.includes(`'${key}'`), `mode-panel mentions ${key}`);
  }
  for (const key of ['Off', 'Faint', 'Normal', 'Auto']) assert.ok(panel.includes(`ours(t('${key}'))`), `option ${key} is starred`);
  assert.ok(panel.includes("ours(t('Footprint mode'))"), 'heading starred');
  assert.ok(panel.includes("ours(active ? t('Leave footprint mode') : t('Enter footprint mode'))"), 'mode button starred');
  assert.ok(panel.includes("ours(t('Heat behind'))") && panel.includes("ours(t('Candles across'))") && panel.includes("ours(t('Show statistics under the candles'))"), 'row names starred');
  assert.ok(panel.includes("ours(tn(n, '{n} candle', '{n} candles'))"), 'candle count options starred');
  const section = RTB_MODE_SECTION;
  const first = section.blocks[0];
  assert.ok(first && first.t === 'p');
  for (const name of ['Footprint', 'Footprint mode', 'Heat behind', 'Candles across', 'Show statistics under the candles']) {
    assert.ok(first.text.includes(`**${name}**`), `first block bolds ${name}`);
  }
  // Long descriptions and notes are not wrapped in ours().
  assert.ok(panel.includes("t('Zoom stays free in the mode. Leaving restores the zoom, the heatmap, the Footprint switch and the Bar stats rows you had.')"));
  assert.ok(panel.includes("t('The map zoomed for readable footprint candles, with the statistics under the chart.')"));
});

test('the phone tab is our own button after Map, styled in our CSS, with no edit to mobile.css or dock storage', () => {
  const ui = read('src/rtb/mode/footprint-mode-ui.ts');
  const runtime = read('src/rtb/mode/footprint-mode-runtime.ts');
  assert.match(ui, /import '\.\/footprint-mode\.css';/, 'our CSS is imported from our UI module');
  assert.ok(ui.includes('attachFootprintMode'), 'the UI module exports the attach entry');
  const all = ui + runtime;
  assert.ok(all.includes("ours('FP')"), 'the FP tab label goes through ours()');
  assert.ok(all.includes("document.createElement('button')") || all.includes("el('button'"), 'the tab is our own button');
  assert.ok(all.includes('mapButton.after('), 'the FP button is placed right after Map');
  assert.ok(all.includes("data-tab") && all.includes('fp'), 'the button carries the fp tab id');
  assert.ok(all.includes('modeTabAction'), 'tab transitions come from the pure state machine');
  assert.ok(all.includes('dock.show(\'map\')'), 'the Map tab is shown through dock.show without writing the saved tab');
  assert.ok(!all.includes('hlm-dock-tab'), 'dock tab storage is never written');
  assert.ok(!all.includes('select(\'fp\')'), 'the FP tab is not a DockTab');
  // mobile.css stays untouched by this task.
  const mobile = read('src/app/mobile.css');
  assert.ok(!mobile.includes('rtb-fp') && !mobile.includes('footprint-mode'), 'no footprint mode rule in mobile.css');
  // Our CSS holds the heat dimming on the heat renderer canvas only.
  const css = read('src/rtb/mode/footprint-mode.css');
  assert.ok(css.includes('.pane.heat > canvas:first-child'), 'dim only the heat canvas');
  assert.ok(css.includes('--rtb-footprint-heat'), 'heat factor custom property');
  assert.ok(css.includes('.rtb-fp-chip'), 'chip styles');
  assert.ok(css.includes('[hidden]'), 'hidden chip rule');
  // main.ts hooks only the attach line and the import line, both marked.
  const main = read('src/app/main.ts');
  const ours = main.split('\n').filter(line => line.includes('footprint-mode'));
  assert.equal(ours.length, 1, 'only the import path names the mode module in main.ts');
  assert.ok(main.includes("import { attachFootprintMode } from '../rtb/mode/footprint-mode-ui.ts'; // RTB: footprint mode entry and phone tab"));
  assert.ok(main.includes('attachFootprintMode({ store, dock, heat, refreshPanel: () => toolbar.refreshOpenPanel() }); // RTB: footprint mode'));
  // panel.ts gained only the marked import and call lines.
  const panel = read('src/app/footprint/panel.ts').split('\n').filter(line => line.includes('mode-panel') || line.includes('footprintModeRows'));
  assert.equal(panel.length, 2, 'panel.ts carries the import and the row call');
  for (const line of panel) assert.ok(line.includes('// RTB: footprint mode section'), line);
});

test('our CSS shows Bar stats under the map on the FP phone tab only behind the mode stats marker, portrait and landscape', () => {
  const css = read('src/rtb/mode/footprint-mode.css');
  assert.match(css, /html\[data-rtb-fp-stats\]\[data-layout\^="phone"\] main\[data-tab="map"\] \.pane\.bars:not\(\[hidden\]\)\s*\{[^}]*display:\s*flex[^}]*flex:\s*0 0 30% !important/);
  assert.match(css, /html\[data-rtb-fp-stats\]\[data-layout="phone-landscape"\] main\[data-tab="map"\]\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*minmax\(0, 1fr\) var\(--dock-size, 38%\)/);
  assert.match(css, /html\[data-rtb-fp-stats\]\[data-layout="phone-landscape"\] main\[data-tab="map"\] \.pane\.bars:not\(\[hidden\]\)\s*\{[^}]*grid-column:\s*2[^}]*flex:\s*none !important/);
  // Every rule naming .pane.bars under the Map tab is scoped by our mode marker; nothing shows it on a plain Map tab.
  const blocks = css.split('}').map(block => block.split('{')[0] ?? '').filter(sel => sel.includes('.pane.bars') && sel.includes('data-tab="map"'));
  assert.ok(blocks.length >= 2, 'the scoped Map-tab rules are in our stylesheet');
  for (const sel of blocks) assert.ok(sel.includes('data-rtb-fp-stats'), `Map-tab .pane.bars rule is scoped: ${sel.trim()}`);
});

test('the documentation page exists and records the state machine, key and decisions', () => {
  const doc = read('docs/rtb/footprint-mode.md');
  for (const phrase of ['hlm-footprint-mode-v1', 'enter', 'leave', 'snapshot', 'Faint', '0.25', 'free zoom', 'FP', 'reload', 'heat-pane.ts']) assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()), `doc mentions ${phrase}`);
});

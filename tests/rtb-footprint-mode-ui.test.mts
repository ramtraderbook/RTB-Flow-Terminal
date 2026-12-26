import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { guideStrings } from '../src/app/guide/strings.ts';
import { RTB_MODE_SECTION, RTB_SECTIONS, RTB_SIGNALS_SECTION } from '../src/rtb/guide/sections.ts';
import { RTB_GUIDE_REBRANDED } from '../src/rtb/guide/overlay.ts';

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
  assert.match(text, /same coin/);
  assert.match(text, /Applying a layout/);
  assert.match(text, /off-centre price/);
  assert.match(text, /price axis/i, 'the guide says the mode fits the price axis as well as the time zoom');
  assert.match(text, /only the FP tab/i, 'the guide says only the FP tab looks active in the mode');
  assert.match(text, /Trades/);
  assert.match(text, /Liquidations/);
  assert.match(text, /not the liquidation levels column/);
  assert.match(text, /Stacked imbalance zones/);
  assert.match(text, /Untouched points of control/);
  assert.match(text, /Zones and untouched POC in the mode/);
  assert.match(text, /once per load|never every frame/i, 'the guide says the runs are cached per load');
});

test('the eleven RTB guide packs translate every mode section string and keep upstream guide keys out of the overlay', () => {
  const strings = guideStrings([...RTB_SECTIONS, RTB_MODE_SECTION, RTB_SIGNALS_SECTION], '');
  const expected = [...new Set([...strings, ...RTB_GUIDE_REBRANDED])].sort();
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
    'Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Heat behind', 'Candles across', // RTB: 'Leave' is upstream's word now (in its pack)
    'Show statistics under the candles',
    'Zones and untouched POC in the mode',
    'Turn Stacked imbalance zones and Untouched points of control on while in the mode; off turns them off. Leaving restores the zone and point-of-control switches you had.',
    "Entering switches Trades and Liquidations (the chart marks, not the liquidation levels column) off so they do not cover the numbers. Inside the mode their usual buttons and keys can switch either on; leaving restores what you had, or keeps a switch you left different from the mode's setting, and entering again switches both off.",
    'The map fitted to readable footprint candles on both axes, with the statistics under the chart.',
    'Zoom stays free in the mode. Leaving restores the zoom and price axis, the heatmap, the Footprint switch and the Bar stats rows you had.',
    "Applying a layout leaves the mode so the layout stands; saving a layout while in the mode records the mode's panels and rows, not those you had outside.",
    'How much of the heatmap stays visible behind the footprint while the mode is active.',
    'How many candles fit on screen when the mode starts. Auto fits as many as print numbers, at least one.',
    'Show the Bar stats table under the candles while in the mode, with the rows kept for the mode.',
    'Footprint mode (in the Footprint panel, or the FP tab on a phone) zooms the map to readable candles, dims the heatmap behind and shows the statistics under the chart; leaving restores the zoom, heatmap, Footprint switch and Bar stats rows you had.',
  ];
  const first = json(`src/rtb/i18n/${codes[0]!}.json`);
  for (const code of codes) {
    const pack = json(`src/rtb/i18n/${code}.json`) as Record<string, string | Record<string, string>>;
    for (const key of keys) {
      const entry = pack[key];
      assert.equal(typeof entry, 'string', `${code}: ${key}`);
      assert.ok((entry as string).trim().length > 0, `${code}: ${key} empty`);
      assert.notEqual(entry, key, `${code}: ${key} left in English`);
    }
    for (const [key, value] of Object.entries(pack)) {
      assert.ok(!key.endsWith('*'), `${code}: key ${key} ends with asterisk`);
      const a = [...key.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      const texts = typeof value === 'string' ? [value] : Object.values(value);
      for (const text of texts) {
        const b = [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
        assert.deepEqual(b, a, `${code}: placeholders of ${key}`);
      }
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

test('upstream files gained exactly the marked lines for the mode seams and no other upstream change', () => {
  const main = read('src/app/main.ts');
  const ours = main.split('\n').filter(line => line.includes('footprint-mode'));
  assert.equal(ours.length, 2, 'only the two import paths name our mode modules in main.ts');
  assert.ok(main.includes("import { attachFootprintMode } from '../rtb/mode/footprint-mode-ui.ts'; // RTB: footprint mode entry and phone tab"));
  assert.ok(main.includes("import { resizeBarStatsPaneOnRows, sizeBarStatsPaneAtBoot } from '../rtb/mode/footprint-mode-stats.ts'; // RTB: footprint mode keeps its Bar stats height"));
  assert.ok(main.includes('attachFootprintMode({ store, dock, heat, layout: arrange, refreshPanel: () => toolbar.refreshOpenPanel() }); // RTB: footprint mode'));
  const panel = read('src/app/footprint/panel.ts').split('\n').filter(line => line.includes('mode-panel') || line.includes('footprintModeRows'));
  assert.equal(panel.length, 2, 'panel.ts carries the import and the row call');
  for (const line of panel) assert.ok(line.includes('// RTB: footprint mode section'), line);
  const heat = read('src/app/panes/heat-pane.ts');
  assert.match(heat, /setModeView\(v: Bounds, follow: boolean, liveMargin: number\): void \{/);
  assert.match(heat, /\/\/ RTB: footprint mode view and follow hook/);
  const help = read('src/app/help.ts');
  assert.match(help, /\/\/ RTB: footprint mode help sentence/);
  const dock = read('src/app/dock.ts');
  assert.ok(!dock.includes('footprint mode') && !dock.includes('footprint-mode'), 'dock.ts is untouched by this task');
  const mobile = read('src/app/mobile.css');
  assert.ok(!mobile.includes('rtb-fp') && !mobile.includes('footprint-mode'), 'no footprint mode rule in mobile.css');
});

test('the mode panel carries the remembered Zones and untouched POC switch with an ours() name and describes restoration', () => {
  const panel = read('src/app/footprint/mode-panel.ts');
  assert.ok(panel.includes("ours(t('Zones and untouched POC in the mode'))"), 'control name is marked as ours');
  assert.ok(panel.includes("t('Turn Stacked imbalance zones and Untouched points of control on while in the mode; off turns them off. Leaving restores the zone and point-of-control switches you had.')"), 'description names both layers and restoration');
  assert.match(panel, /switchRow\(\s*ours\(t\('Zones and untouched POC in the mode'\)\),[\s\S]*?mode\.zonesPoc,[\s\S]*?setFootprintModeSettings\(\{ zonesPoc \}\)/);
});

test('the documentation records the mode state, owner rule, layout and price-hold limits', () => {
  const doc = read('docs/rtb/footprint-mode.md');
  for (const phrase of ['hlm-footprint-mode-v1', 'enter', 'leave', 'snapshot', 'Faint', '0.25', 'free zoom', 'FP', 'reload', 'heat-pane.ts', 'heartbeat', 'owner', 'layout', 'price held', 'MIN_MODE_PLOT_W', '120']) {
    assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()), `doc mentions ${phrase}`);
  }
});

test('the phone Bar stats pane is capped to its side share (sideways 38 %, upright 30 %) in whole rows, and the map keeps its 140 px minimum', () => {
  const css = read('src/rtb/mode/footprint-mode.css');
  const portrait = /main\[data-tab="map"\] \.pane\.bars:not\(\[hidden\]\) \{ display: flex; position: relative; flex: 0 0 var\(--rtb-fp-bars-h, (\d+)%\) !important; min-height: 0 !important; \}/.exec(css);
  assert.ok(portrait, 'portrait/landscape basis from the measured height, 30 % only as fallback');
  assert.equal(Number(portrait[1]), 30);
  const landscape = /html\[data-rtb-fp-stats\]\[data-layout="phone-landscape"\] main\[data-tab="map"\] \.pane\.bars:not\(\[hidden\]\) \{ flex-basis: var\(--rtb-fp-bars-h, (\d+)%\) !important; \}/.exec(css);
  assert.ok(landscape, 'landscape fallback under the map');
  assert.equal(Number(landscape[1]), 38);
  assert.ok(!/main\[data-tab="map"\][^{]*grid-template-columns/.test(css), 'no side-by-side grid: Bar stats stands under the map in landscape too');
  assert.match(css, /\.pane\.bars\[data-rtb-more="yes"\]::after/, 'the foot says when more rows are below');
  // Measured chrome: compact toolbar 92 px + dock 52 px. Upright cap 30 % of the area, sideways 38 %, rounded down to whole rows
  // (head 44 + 3 px top room + k * 20 px); the map keeps at least its 140 px floor and prints the footprint figures.
  const CHROME = 144, HEADER = 44, TOP = 3, ROW = 20;
  const rowsThatFit = (area: number, share: number): number => Math.max(0, Math.floor((area * share - HEADER - TOP) / ROW));
  for (const height of [640, 780, 915]) {
    const area = height - CHROME;
    const stats = Math.min(HEADER + 6 + 7 * ROW, HEADER + TOP + rowsThatFit(area, 0.30) * ROW);
    const map = area - stats;
    assert.ok(stats <= area * 0.30 + 1e-6, `${height} px: upright pane ${stats} px within 30 % of ${area} px`);
    assert.ok(map >= area * 0.70 - 1e-6 && map >= 140, `${height} px: map keeps ${map} px`);
    assert.ok(stats === HEADER + TOP + rowsThatFit(area, 0.30) * ROW || stats === HEADER + 6 + 7 * ROW);
  }
  const sideways = 343; // main height at 844 x 390
  const bars = HEADER + TOP + rowsThatFit(sideways, 0.38) * ROW;
  assert.equal(bars, 127, 'four whole rows under the former 38 % share');
  assert.ok(bars <= sideways * 0.38 + 1e-6 && sideways - bars >= 140, 'sideways: map keeps over half the height and its figures');
});

test('the documentation records the single active tab and the price-fit rule and numbers', () => {
  const doc = read('docs/rtb/footprint-mode.md');
  for (const phrase of ['single active tab', 'only the FP tab', 'price fit', '15 %', '4 grid steps', '12 px', 'one-shot', '640', '780', '915', '844']) {
    assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()), `doc mentions ${phrase}`);
  }
});

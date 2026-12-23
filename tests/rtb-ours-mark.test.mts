import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { parseInline } from '../src/app/guide/markup.ts';
import { guideStrings } from '../src/app/guide/strings.ts';
import { mergePacks } from '../src/rtb/i18n/overlay.ts';
import { mergeGuidePacks } from '../src/rtb/guide/overlay.ts';
import { OURS_MARK, ours, oursNote } from '../src/rtb/ui/ours.ts';

const codes = LANGUAGES.map(l => l.code).filter(code => code !== 'en');
const read = (file: string): string => fs.readFileSync(path.resolve(file), 'utf8');
const packOf = (file: string): Record<string, string> => JSON.parse(read(file)) as Record<string, string>;
const GUIDE_SENTENCE = 'The asterisk (*) marks names of controls and buttons added by RTB Flow Terminal: they are not part of the original page.';

test('ours appends the mark once with no space, is idempotent, and an empty mark leaves labels and the note off', () => {
  assert.equal(OURS_MARK, '*');
  assert.equal(ours('Colours'), 'Colours*');
  assert.equal(ours(ours('Colours')), 'Colours*');
  assert.equal(ours('Colours*'), 'Colours*', 'never two marks');
  assert.equal(ours('Colours', ''), 'Colours', 'empty mark leaves the label');
  assert.equal(ours('Colours*', ''), 'Colours*', 'empty mark does not strip a mark already in the text');
  assert.equal(ours('Colours', '†'), 'Colours†', 'a different mark appends once');
  assert.equal(oursNote(), '* added by RTB Flow Terminal');
  assert.equal(oursNote(''), '', 'empty mark means no foot note');
});

test('the foot note is translated in all eleven overlays and no pack key ends with an asterisk', () => {
  const key = '* added by RTB Flow Terminal';
  assert.equal(packOf('src/rtb/i18n/es.json')[key], '* agregado por RTB Flow Terminal');
  for (const code of codes) {
    const pack = packOf(`src/rtb/i18n/${code}.json`);
    assert.equal(typeof pack[key], 'string', `${code}: foot note key exists`);
    assert.ok(pack[key]!.trim().length > 0, `${code}: foot note is not empty`);
    assert.notEqual(pack[key], key, `${code}: foot note is translated`);
  }
  const files = [
    ...fs.readdirSync('src/app/i18n').filter(name => name.endsWith('.json')).map(name => `src/app/i18n/${name}`),
    ...fs.readdirSync('src/rtb/i18n').filter(name => name.endsWith('.json')).map(name => `src/rtb/i18n/${name}`),
  ];
  for (const file of files) {
    for (const key of Object.keys(packOf(file))) assert.ok(!key.endsWith('*'), `${file}: key "${key}" ends with an asterisk`);
  }
});

test('the guide says the asterisk marks fork-added controls, in English and all eleven packs', () => {
  const section = SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section, 'the first RTB guide section exists');
  assert.ok(section.blocks.some(block => block.t !== 'fig' && block.t !== 'keys' && 'text' in block && block.text === GUIDE_SENTENCE), 'the section states the asterisk rule');
  assert.ok(guideStrings(SECTIONS, '').includes(GUIDE_SENTENCE), 'the sentence is a guide string');
  for (const code of codes) {
    const pack = packOf(`src/rtb/guide/i18n/${code}.json`);
    assert.equal(typeof pack[GUIDE_SENTENCE], 'string', `${code}: sentence key exists in the guide pack`);
    assert.ok(pack[GUIDE_SENTENCE]!.trim().length > 0, `${code}: sentence translation is not empty`);
    assert.notEqual(pack[GUIDE_SENTENCE], GUIDE_SENTENCE, `${code}: sentence is translated`);
  }
  for (const id of ['footprint-levels', 'footprint-grouping']) {
    const s = SECTIONS.find(x => x.id === id);
    const first = s && s.blocks[0];
    if (!first || first.t !== 'p') continue;
    for (const part of parseInline(first.text)) {
      if (part.kind === 'b') assert.ok(!part.text.endsWith('*'), `${id}: guide bold label "${part.text}" stays plain`);
    }
  }
});

test('every fork-added control label goes through ours() at its own call site', () => {
  const candle = read('src/app/footprint/candle-levels.ts');
  assert.match(candle, /import \{[^}]*\bours\b[^}]*\} from '\.\.\/\.\.\/rtb\/ui\/ours\.ts'/);
  for (const key of ['Candle levels', 'Point of control per candle', 'Value area per candle', 'Candle levels colour']) {
    assert.ok(candle.includes(`ours(t('${key}'))`), `candle-levels.ts labels ${key}`);
  }
  const panel = read('src/app/footprint/panel.ts');
  assert.match(panel, /import \{[^}]*\bours\b[^}]*\} from '\.\.\/\.\.\/rtb\/ui\/ours\.ts'/);
  for (const key of ['Number colours', 'Bar intensity', 'Number size']) {
    assert.ok(panel.includes(`ours(t('${key}'))`), `panel.ts labels ${key}`);
  }
  for (const key of ['Neutral', 'By side', 'Strong', 'Medium', 'Soft', 'Normal', 'Large']) {
    assert.ok(!panel.includes(`ours(t('${key}'))`), `panel.ts option value ${key} stays plain`);
  }
  const grouping = read('src/app/footprint/grouping-panel.ts');
  assert.match(grouping, /import \{ ours \} from '\.\.\/\.\.\/rtb\/ui\/ours\.ts'/);
  assert.ok(grouping.includes("ours(t('Price grouping'))"), 'price grouping row label');
  assert.ok(!grouping.includes("ours(t('Auto'))"), 'Auto option value stays plain');
  assert.ok(!grouping.includes('ours(groupingPriceLabel(fine, m))'), 'fixed price-size option values stay plain');
  const preset = read('src/app/footprint/stats-preset-panel.ts');
  const presetTable = read('src/app/footprint/stats-preset.ts');
  assert.match(preset, /import \{[^}]*\bours\b[^}]*\} from '\.\.\/\.\.\/rtb\/ui\/ours\.ts'/);
  assert.ok(preset.includes('ours(preset.labelKey)'), 'stats-preset-panel.ts labels every preset through ours()');
  const stylePanel = read('src/app/footprint/style-panel.ts');
  assert.match(stylePanel, /import \{ ours \} from '\.\.\/\.\.\/rtb\/ui\/ours\.ts'/);
  assert.ok(stylePanel.includes("ours(t('Style'))"), 'style-panel.ts labels the Style row through ours()');
  assert.ok(!stylePanel.includes("ours(t('Bars · sold × bought'))"), 'style-panel.ts default option value stays plain');
  assert.ok(!stylePanel.includes('ours(style.labelKey)'), 'style-panel.ts style option values stay plain');
  for (const key of ['Delta profile', 'Volume profile per candle', 'Cells by intensity']) {
    assert.ok(read('src/app/footprint/styles/index.ts').includes(`t('${key}')`), `styles/index.ts label ${key} through t()`);
  }
  for (const key of ['Footprint', 'Buy / sell detail']) {
    assert.ok(presetTable.includes(`t('${key}')`), `stats-preset.ts labels ${key}`);
  }
  for (const key of ['Back to my rows', 'Show footprint statistics']) {
    assert.ok(preset.includes(`ours(t('${key}'))`), `stats-preset-panel.ts labels ${key}`);
  }
});

test('long notes, descriptions, tips and help texts are not wrapped in ours()', () => {
  const files = [
    'src/app/footprint/panel.ts', 'src/app/footprint/candle-levels.ts',
    'src/app/footprint/grouping-panel.ts', 'src/app/footprint/stats-preset-panel.ts',
  ].map(read).join('\n');
  const notes = [
    'Colour the numbers by side: sold in the falling colour and bought in the rising colour, or keep them all neutral in the text colour. Every number has a thin contour in the background colour so it reads over any bar.',
    "Controls how strongly a row's bar stands out over the chart: Strong is the full opacity, Medium and Soft let the numbers read clearly while the imbalance keeps its colour.",
    "A block left of the candle at its busiest row's height and a thin line under that row, in the candle-levels colour; hollow block and dashed line when the candle is approximate.",
    'A bracket left of the candle from VAL to VAH, in the candle-levels colour; dashed when the candle is approximate.',
    "The value-area bracket, the point-of-control block and the line under its row. The theme's profile colour until you choose another.",
    'Read from the rows as they are grouped now: with automatic grouping, zooming regroups the rows and the levels move with them. A candle is marked ≈ while forming or settling (two minutes past its close), when a minute has no trade recorded on any of the markets counted, or when its coverage is not known; no ≈ does not prove every market was recorded for every minute.',
    'With Auto the rows regroup as you zoom. A fixed size keeps the same price rows at every zoom, and falls back to Auto with a note when they would be too fine to draw or too many to fit. Bar stats, imbalances, zones and candle levels read the same rows. Older history may be recorded on coarser rows; a finer grouping then spreads it.',
    'Show the Footprint preset: volume, delta, point of control, its move and position, imbalances and stacked rows.',
    "Reads the footprint's price rows for the point of control and imbalances, so Bar stats loads them even with the Footprint off; with it on, it reads the rows already drawn.",
    'Switches Bar stats on and applies the Footprint preset.',
    'Show the ten rows: buy and sell volume, total volume, delta and delta %, buy and sell trade counts, liquidations, net liquidations and open-interest change.',
    'Ten rows are many on a phone held upright: the rows get short.',
  ];
  for (const text of notes) assert.ok(!files.includes(`ours(t('${text}'))`), `not wrapped: ${text.slice(0, 48)}`);
  assert.ok(!files.includes('ours(t(\'Fixed price grouping'), 'fallback notices stay plain');
});

test('the foot note is appended once to the Footprint panel and once to Bar stats settings', () => {
  const panel = read('src/app/footprint/panel.ts');
  const preset = read('src/app/footprint/stats-preset-panel.ts');
  for (const [name, source] of [['panel.ts', panel], ['stats-preset-panel.ts', preset]] as const) {
    assert.match(source, /import \{[^}]*\boursNote\b[^}]*\} from '\.\.\/\.\.\/rtb\/ui\/ours\.ts'/, `${name} imports oursNote`);
    assert.equal((source.match(/oursNote\(\)/g) ?? []).length, 1, `${name} calls oursNote once`);
  }
  assert.match(panel, /const foot = oursNote\(\);/, 'panel.ts reads the foot note once');
  assert.match(panel, /\.\.\.\(foot \? \[note\(t\('\* added by RTB Flow Terminal'\)\)\] : \[\]\), \/\/ RTB: foot line/, 'panel.ts appends the foot note additively and requests its key in src/app');
  assert.match(preset, /const foot = oursNote\(\); if \(foot\) body\.append\(note\(foot\)\);/, 'stats-preset-panel.ts appends the foot note conditionally');
});

test('the archive notice sentence is not a control label and stays unstarred', () => {
  const notice = read('src/rtb/archive/notice.ts');
  assert.ok(!notice.includes('rtb/ui/ours'), 'the archive notice stays a plain sentence, never a starred label');
});

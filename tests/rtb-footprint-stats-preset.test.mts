import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BAR_STATS, PRESETS, readsRows, statDef } from '../src/app/panes/bar-stats.ts';
import { DEFAULT_BAR_STATS, readSettings } from '../src/app/store.ts';
import {
  FOOTPRINT_STATS, ORDER_FLOW_FULL_STATS, STATS_PRESETS,
  activePresetId, applyFootprintPreset, applyPreset, choosePreset, footprintStatsEntry,
  isFootprintPreset, isPresetActive, preset, restorePrevious,
} from '../src/app/footprint/stats-preset.ts';
import { RTB_SECTIONS } from '../src/rtb/guide/sections.ts';
import { mergePacks } from '../src/rtb/i18n/overlay.ts';

const EXPECTED = ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked'];
const EXPECTED_FULL = ['buyVol', 'sellVol', 'vol', 'delta', 'deltaPct', 'buys', 'sells', 'liq', 'liqNet', 'oiChange'];
const FULL_LABELS: Readonly<Record<string, string>> = {
  buyVol: 'buy vol', sellVol: 'sell vol', vol: 'vol', delta: 'delta', deltaPct: 'delta %',
  buys: 'buys', sells: 'sells', liq: 'liq', liqNet: 'liq Δ', oiChange: 'oi chg',
};
const FULL_MEANINGS: Readonly<Record<string, string>> = {
  buyVol: 'market buys', sellVol: 'market sells', vol: 'Executed volume', delta: 'Buy minus sell',
  deltaPct: 'share', buys: 'market buys', sells: 'market sells', liq: 'Liquidations reported',
  liqNet: 'Shorts liquidated less longs', oiChange: 'Open-interest change',
};
const LIQUIDATION_NOTE = 'Binance, Bybit, OKX and Deribit publish their liquidations; Binance only its largest each second, so a cascade there shows fewer than happened. Hyperliquid, Coinbase and the other exchanges publish none.';
const NEW_KEYS = [
  'Buy / sell detail',
  'Show the ten rows: buy and sell volume, total volume, delta and delta %, buy and sell trade counts, liquidations, net liquidations and open-interest change.',
  'Ten rows are many on a phone held upright: the rows get short.',
];
const GUIDE_SENTENCE = 'Beside it, Buy / sell detail shows ten rows: buy and sell volume, total volume, delta and delta %, buy and sell trade counts, liquidations, net liquidations and open-interest change.';
const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'];
const read = (file: string): string => fs.readFileSync(file, 'utf8');
const packOf = (file: string): Record<string, string> => JSON.parse(read(file)) as Record<string, string>;

test('every statistic of the Footprint preset exists in the registry, once, in the preset order', () => {
  assert.deepEqual([...FOOTPRINT_STATS], EXPECTED);
  assert.equal(new Set(FOOTPRINT_STATS).size, FOOTPRINT_STATS.length, 'no repeated ids');
  for (const id of FOOTPRINT_STATS) assert.ok(statDef(id), `${id} is a registered statistic`);
  for (const id of EXPECTED) assert.ok(BAR_STATS.some(def => def.id === id), `${id} is in BAR_STATS`);
});

test('every statistic of the ten-row preset exists in the registry, once, in the reference order and meaning', () => {
  assert.deepEqual([...ORDER_FLOW_FULL_STATS], EXPECTED_FULL);
  assert.equal(new Set(ORDER_FLOW_FULL_STATS).size, ORDER_FLOW_FULL_STATS.length, 'no repeated ids');
  for (const id of ORDER_FLOW_FULL_STATS) {
    const def = statDef(id);
    assert.ok(def, `${id} is a registered statistic`);
    assert.ok(BAR_STATS.some(row => row.id === id), `${id} is in BAR_STATS`);
    assert.equal(def.label, FULL_LABELS[id], `${id} has its own label`);
    assert.ok(def.title.includes(FULL_MEANINGS[id]!), `${id} title means ${FULL_MEANINGS[id]}: ${def.title}`);
  }
  assert.ok(statDef('liq')!.title.includes('Only the venues that publish them count'), 'liq notes partial exchange coverage');
  assert.ok(statDef('oiChange')!.title.includes('Open-interest change over the bar'), 'oiChange is open-interest change');
});

test('the preset table carries both presets with their label keys and row lists', () => {
  assert.equal(STATS_PRESETS.length, 2);
  assert.deepEqual(STATS_PRESETS.map(p => p.id), ['footprint', 'orderFlowFull']);
  assert.deepEqual([...STATS_PRESETS[0]!.stats], EXPECTED);
  assert.deepEqual([...STATS_PRESETS[1]!.stats], EXPECTED_FULL);
  assert.equal(STATS_PRESETS[0]!.labelKey, 'Footprint');
  assert.equal(STATS_PRESETS[1]!.labelKey, 'Buy / sell detail');
  assert.equal(preset('footprint').id, 'footprint');
  assert.equal(preset('orderFlowFull').id, 'orderFlowFull');
});

test('applyFootprintPreset selects exactly the list in order and keeps the previous rows', () => {
  const current = ['delta', 'vol', 'cvd'];
  const { next, previous } = applyFootprintPreset(current);
  assert.deepEqual(next, EXPECTED);
  assert.deepEqual(previous, current);
  assert.notEqual(next, current, 'a new array');
  assert.notEqual(previous, current, 'a copy of what the person had');
  // Old or removed ids are preserved exactly in what goes back, in order.
  const old = ['removed-stat', 'vol', 'ghost', 'vol'];
  const applied = applyFootprintPreset(old);
  assert.deepEqual(applied.next, EXPECTED);
  assert.deepEqual(applied.previous, old);
  assert.deepEqual(restorePrevious(applied.previous), old);
  assert.deepEqual(old, ['removed-stat', 'vol', 'ghost', 'vol'], 'input untouched');
});

test('applyPreset works per preset and each keeps the rows exactly', () => {
  const current = ['delta', 'vol', 'cvd'];
  for (const p of STATS_PRESETS) {
    const applied = applyPreset(current, p.id);
    assert.deepEqual(applied.next, [...p.stats], `${p.id} selects its own rows in order`);
    assert.deepEqual(applied.previous, current, `${p.id} keeps the previous rows`);
    assert.notEqual(applied.next, p.stats, 'a fresh array');
    assert.deepEqual(restorePrevious(applied.previous), current);
  }
});

test('applying twice is idempotent for both presets', () => {
  const once = applyFootprintPreset(['vol', 'delta', 'cvd']);
  const twice = applyFootprintPreset(once.next);
  assert.deepEqual(twice.next, once.next);
  assert.equal(isFootprintPreset(twice.next), true);
  const full = applyPreset(EXPECTED_FULL, 'orderFlowFull');
  assert.deepEqual(full.next, EXPECTED_FULL);
  assert.equal(isPresetActive(full.next, 'orderFlowFull'), true);
  assert.equal(isPresetActive(applyPreset(full.next, 'orderFlowFull').next, 'orderFlowFull'), true);
});

test('isFootprintPreset and isPresetActive are true only for the exact list and order', () => {
  assert.equal(isFootprintPreset([...FOOTPRINT_STATS]), true);
  assert.equal(isFootprintPreset([...DEFAULT_BAR_STATS]), false);
  assert.equal(isFootprintPreset([]), false);
  assert.equal(isFootprintPreset(FOOTPRINT_STATS.slice(1)), false, 'missing one');
  assert.equal(isFootprintPreset([...FOOTPRINT_STATS, 'cvd']), false, 'extra one');
  assert.equal(isFootprintPreset([...FOOTPRINT_STATS].reverse()), false, 'another order');
  assert.equal(isFootprintPreset(['vol', 'delta', 'vol', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked']), false);
  assert.equal(isPresetActive([...ORDER_FLOW_FULL_STATS], 'orderFlowFull'), true);
  assert.equal(isPresetActive([...ORDER_FLOW_FULL_STATS].reverse(), 'orderFlowFull'), false, 'another order');
  assert.equal(isPresetActive(ORDER_FLOW_FULL_STATS.slice(1), 'orderFlowFull'), false, 'missing one');
  assert.equal(isPresetActive([...ORDER_FLOW_FULL_STATS, 'cvd'], 'orderFlowFull'), false, 'extra one');
  assert.equal(isPresetActive([...DEFAULT_BAR_STATS], 'orderFlowFull'), false);
});

test('only one preset is active at a time', () => {
  assert.equal(activePresetId([...FOOTPRINT_STATS]), 'footprint');
  assert.equal(activePresetId([...ORDER_FLOW_FULL_STATS]), 'orderFlowFull');
  assert.equal(activePresetId([...DEFAULT_BAR_STATS]), null);
  assert.equal(isPresetActive([...ORDER_FLOW_FULL_STATS], 'footprint'), false);
  assert.equal(isPresetActive([...FOOTPRINT_STATS], 'orderFlowFull'), false);
  assert.equal(isPresetActive(EXPECTED, 'footprint'), true);
  assert.equal(isPresetActive(EXPECTED_FULL, 'orderFlowFull'), true);
});

test('choosePreset restores the rows from before the first preset of a row across A, B and back', () => {
  const original = ['vol', 'delta', 'cvd'];
  // A -> back
  const a = choosePreset(original, 'footprint', null);
  assert.deepEqual(a.barStats, EXPECTED);
  assert.deepEqual(a.previous, original);
  assert.deepEqual(restorePrevious(a.previous!), original);
  // A -> B -> back: B must not make A the previous rows
  const ab = choosePreset(a.barStats, 'orderFlowFull', a.previous);
  assert.deepEqual(ab.barStats, EXPECTED_FULL);
  assert.deepEqual(ab.previous, original, 'the rows before A stay the previous rows');
  assert.deepEqual(restorePrevious(ab.previous!), original, 'A -> B -> back gives the original rows');
  // B -> A -> back
  const b = choosePreset(original, 'orderFlowFull', null);
  assert.deepEqual(b.barStats, EXPECTED_FULL);
  assert.deepEqual(b.previous, original);
  assert.deepEqual(restorePrevious(b.previous!), original, 'B -> back gives the original rows');
  const ba = choosePreset(b.barStats, 'footprint', b.previous);
  assert.deepEqual(ba.barStats, EXPECTED);
  assert.deepEqual(ba.previous, original, 'the rows before B stay the previous rows');
  assert.deepEqual(restorePrevious(ba.previous!), original, 'B -> A -> back gives the original rows');
  // A -> B -> A -> back still restores the first origin
  const aba = choosePreset(ba.barStats, 'orderFlowFull', ba.previous);
  assert.deepEqual(aba.barStats, EXPECTED_FULL);
  assert.deepEqual(aba.previous, original);
  // Idempotence keeps the remembered rows.
  const again = choosePreset(a.barStats, 'footprint', a.previous);
  assert.deepEqual(again.barStats, a.barStats);
  assert.deepEqual(again.previous, original);
  // A page that opened already on a preset has no previous rows to make out of another preset.
  const switched = choosePreset(EXPECTED, 'orderFlowFull', null);
  assert.deepEqual(switched.barStats, EXPECTED_FULL);
  assert.equal(switched.previous, null, 'an active preset is never remembered as the previous rows');
});

test('the defaults and the existing presets are unchanged; neither preset is the default', () => {
  assert.deepEqual([...DEFAULT_BAR_STATS], [...PRESETS.default]);
  assert.deepEqual([...readSettings({}).barStats], [...DEFAULT_BAR_STATS]);
  assert.equal(isFootprintPreset(DEFAULT_BAR_STATS), false);
  assert.equal(isPresetActive(DEFAULT_BAR_STATS, 'orderFlowFull'), false);
  assert.notDeepEqual([...FOOTPRINT_STATS], [...DEFAULT_BAR_STATS]);
  assert.notDeepEqual([...ORDER_FLOW_FULL_STATS], [...DEFAULT_BAR_STATS]);
  assert.notDeepEqual([...ORDER_FLOW_FULL_STATS], [...FOOTPRINT_STATS]);
  // Upstream's own Order flow preset is a different set of rows.
  assert.notDeepEqual([...ORDER_FLOW_FULL_STATS], [...PRESETS.flow]);
});

test('the ten-row preset reads totals and market data, never forcing footprint price rows', () => {
  const expected: Readonly<Record<string, string | undefined>> = {
    buyVol: 'totals', sellVol: 'totals', vol: 'totals', delta: 'totals', deltaPct: 'totals',
    buys: undefined, sells: undefined, liq: undefined, liqNet: undefined, oiChange: undefined,
  };
  for (const id of ORDER_FLOW_FULL_STATS) {
    const def = statDef(id)!;
    assert.equal(def.reads, expected[id], `${id} reads`);
    assert.notEqual(def.reads, 'rows', `${id} does not force footprint rows`);
    assert.notEqual(def.reads, 'parts', `${id} does not force per-market parts`);
    assert.equal(readsRows(def, true, false), false, `${id} needs no rows when the source sends totals`);
    assert.equal(readsRows(def, true, true), false, `${id} needs no rows in coin mode with daily CVD restarts`);
  }
  // Of the ten, only the five volume rows read totals; an older source without totals loads rows for those, as upstream does.
  const totals = ORDER_FLOW_FULL_STATS.filter(id => statDef(id)!.reads === 'totals');
  assert.deepEqual(totals, ['buyVol', 'sellVol', 'vol', 'delta', 'deltaPct']);
  for (const id of totals) assert.equal(readsRows(statDef(id)!, false, false), true, `${id} reads rows from an older source without totals`);
});

test('entering the preset from the Footprint panel shows Bar stats and keeps the previous rows once', () => {
  const first = footprintStatsEntry(['vol', 'cvd'], null, false);
  assert.deepEqual(first.barStats, EXPECTED);
  assert.deepEqual(first.previous, ['vol', 'cvd']);
  assert.equal(first.showStats, true);
  // Already on the preset: it stays on, keeps the remembered rows, and asks for Bar stats to show.
  const again = footprintStatsEntry(EXPECTED, ['vol', 'cvd'], false);
  assert.deepEqual(again.barStats, EXPECTED);
  assert.deepEqual(again.previous, ['vol', 'cvd']);
  assert.equal(again.showStats, true);
  const alreadyShown = footprintStatsEntry(EXPECTED, null, true);
  assert.deepEqual(alreadyShown.barStats, EXPECTED);
  assert.equal(alreadyShown.previous, null);
  assert.equal(alreadyShown.showStats, false);
  // Entering from the other preset keeps the rows from before the first preset.
  const fromOther = footprintStatsEntry(EXPECTED_FULL, ['vol', 'cvd'], true);
  assert.deepEqual(fromOther.barStats, EXPECTED);
  assert.deepEqual(fromOther.previous, ['vol', 'cvd']);
  assert.equal(fromOther.showStats, false);
});

test('the upstream Bar stats settings file gained only the marked hook lines', () => {
  const markers = read('src/app/panes/lower-panes.ts').split('\n').filter(line => line.includes('// RTB: Footprint preset'));
  assert.equal(markers.length, 2, 'one marked import and one marked helper call');
  assert.match(markers[0]!, /^import \{ addFootprintPreset \} from '\.\.\/footprint\/stats-preset-panel\.ts'; \/\/ RTB: Footprint preset/);
  assert.match(markers[1]!, /^    addFootprintPreset\(this\.store, tools, body\); \/\/ RTB: Footprint preset/);
});

test('the Footprint panel keeps only its one marked helper call and the helper switches Bar stats on', () => {
  const panel = read('src/app/footprint/panel.ts');
  const markers = panel.split('\n').filter(line => line.includes('// RTB: Footprint statistics row'));
  assert.equal(markers.length, 2, 'one marked import and one marked spread call');
  assert.match(markers[0]!, /^import \{ footprintStatsRows \} from '\.\/stats-preset-panel\.ts'; \/\/ RTB: Footprint statistics row/);
  assert.match(markers[1]!, /^    \.\.\.footprintStatsRows\(store\), \/\/ RTB: Footprint statistics row/);
  const helper = read('src/app/footprint/stats-preset-panel.ts');
  assert.match(helper, /patch\.show = \{ \.\.\.state\.show, stats: true \}/, 'hidden Bar stats is switched on (show.stats)');
  assert.match(helper, /store\.set\(patch\)/);
});

test('the Bar stats settings add both preset buttons through ours(), with phone and liquidation notes only when relevant', () => {
  const presetFile = read('src/app/footprint/stats-preset.ts');
  assert.ok(presetFile.includes("t('Footprint')"), 'the Footprint label key is extracted through t()');
  assert.ok(presetFile.includes("t('Buy / sell detail')"), 'the ten-row label key is extracted through t()');
  const panel = read('src/app/footprint/stats-preset-panel.ts');
  assert.match(panel, /import \{[^}]*\bisPhone\b[^}]*\} from '\.\.\/device\.ts'/, 'isPhone imported from the page device module');
  assert.match(panel, /ours\(preset\.labelKey\)/, 'every preset button label goes through ours()');
  assert.match(panel, /if \(active === 'orderFlowFull'\)/, 'the new notes appear only while the ten-row preset is active');
  assert.match(panel, /if \(isPhone\(\)\) body\.append\(note\(t\('Ten rows are many on a phone held upright: the rows get short\.'\)\)\)/, 'the phone note is gated on isPhone()');
  assert.ok(panel.includes(`t('${LIQUIDATION_NOTE}')`), 'the liquidation note reuses the page coverage wording');
  assert.match(panel, /const foot = oursNote\(\); if \(foot\) body\.append\(note\(foot\)\);/, 'the foot note stays');
});

test('the new UI texts are translated in all eleven RTB packs and the liquidation note in every merged pack', () => {
  for (const code of codes) {
    const pack = packOf(`src/rtb/i18n/${code}.json`);
    for (const key of NEW_KEYS) {
      assert.equal(typeof pack[key], 'string', `${code}: ${key} exists in the RTB overlay`);
      assert.ok(pack[key]!.trim().length > 0, `${code}: ${key} is not empty`);
      assert.notEqual(pack[key], key, `${code}: ${key} is translated`);
    }
    const merged = mergePacks(packOf(`src/app/i18n/${code}.json`), pack);
    assert.equal(typeof merged[LIQUIDATION_NOTE], 'string', `${code}: liquidation note is translated`);
    assert.notEqual(merged[LIQUIDATION_NOTE], LIQUIDATION_NOTE, `${code}: liquidation note is not left in English`);
  }
});

test('the guide paragraph names the ten-row preset and all eleven guide packs translate the new paragraph', () => {
  const section = RTB_SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section, 'the footprint-levels section exists');
  const para = section.blocks.find(block => (block.t === 'p' || block.t === 'note') && 'text' in block && block.text.includes('Footprint preset'));
  assert.ok(para && (para.t === 'p' || para.t === 'note') && 'text' in para, 'the statistics presets paragraph exists');
  assert.ok(para.text.includes(GUIDE_SENTENCE), 'the paragraph adds the ten-row preset sentence');
  for (const code of codes) {
    const pack = packOf(`src/rtb/guide/i18n/${code}.json`);
    assert.equal(typeof pack[para.text], 'string', `${code}: the updated paragraph key exists in the guide overlay`);
    assert.ok(pack[para.text]!.trim().length > 0, `${code}: the updated paragraph is not empty`);
    assert.notEqual(pack[para.text], para.text, `${code}: the updated paragraph is translated`);
  }
});

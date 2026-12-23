import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BAR_STATS, PRESETS, statDef } from '../src/app/panes/bar-stats.ts';
import { DEFAULT_BAR_STATS, readSettings } from '../src/app/store.ts';
import { FOOTPRINT_STATS, applyFootprintPreset, footprintStatsEntry, isFootprintPreset, restorePrevious } from '../src/app/footprint/stats-preset.ts';

const EXPECTED = ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked'];
const read = (file: string): string => fs.readFileSync(file, 'utf8');

test('every statistic of the Footprint preset exists in the registry, once, in the preset order', () => {
  assert.deepEqual([...FOOTPRINT_STATS], EXPECTED);
  assert.equal(new Set(FOOTPRINT_STATS).size, FOOTPRINT_STATS.length, 'no repeated ids');
  for (const id of FOOTPRINT_STATS) assert.ok(statDef(id), `${id} is a registered statistic`);
  for (const id of EXPECTED) assert.ok(BAR_STATS.some(def => def.id === id), `${id} is in BAR_STATS`);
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

test('applying twice is idempotent', () => {
  const once = applyFootprintPreset(['vol', 'delta', 'cvd']);
  const twice = applyFootprintPreset(once.next);
  assert.deepEqual(twice.next, once.next);
  assert.equal(isFootprintPreset(twice.next), true);
});

test('isFootprintPreset is true only for the exact list and order', () => {
  assert.equal(isFootprintPreset([...FOOTPRINT_STATS]), true);
  assert.equal(isFootprintPreset([...DEFAULT_BAR_STATS]), false);
  assert.equal(isFootprintPreset([]), false);
  assert.equal(isFootprintPreset(FOOTPRINT_STATS.slice(1)), false, 'missing one');
  assert.equal(isFootprintPreset([...FOOTPRINT_STATS, 'cvd']), false, 'extra one');
  assert.equal(isFootprintPreset([...FOOTPRINT_STATS].reverse()), false, 'another order');
  assert.equal(isFootprintPreset(['vol', 'delta', 'vol', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked']), false);
});

test('the defaults and the existing presets are unchanged; the Footprint preset is not the default', () => {
  assert.deepEqual([...DEFAULT_BAR_STATS], [...PRESETS.default]);
  assert.deepEqual([...readSettings({}).barStats], [...DEFAULT_BAR_STATS]);
  assert.equal(isFootprintPreset(DEFAULT_BAR_STATS), false);
  assert.notDeepEqual([...FOOTPRINT_STATS], [...DEFAULT_BAR_STATS]);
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
});

test('the upstream Bar stats settings file gained only the marked hook lines', () => {
  const markers = read('src/app/panes/lower-panes.ts').split('\n').filter(line => line.includes('// RTB: Footprint preset'));
  assert.equal(markers.length, 2, 'one marked import and one marked helper call');
  assert.match(markers[0]!, /^import \{ addFootprintPreset \} from '\.\.\/footprint\/stats-preset-panel\.ts'; \/\/ RTB: Footprint preset/);
  assert.match(markers[1]!, /^    addFootprintPreset\(this\.store, tools, body\); \/\/ RTB: Footprint preset/);
});

test('the Footprint panel gets its one marked helper call and the helper switches Bar stats on', () => {
  const panel = read('src/app/footprint/panel.ts');
  const markers = panel.split('\n').filter(line => line.includes('// RTB: Footprint statistics row'));
  assert.equal(markers.length, 2, 'one marked import and one marked spread call');
  assert.match(markers[0]!, /^import \{ footprintStatsRows \} from '\.\/stats-preset-panel\.ts'; \/\/ RTB: Footprint statistics row/);
  assert.match(markers[1]!, /^    \.\.\.footprintStatsRows\(store\), \/\/ RTB: Footprint statistics row/);
  const helper = read('src/app/footprint/stats-preset-panel.ts');
  assert.match(helper, /patch\.show = \{ \.\.\.state\.show, stats: true \}/, 'hidden Bar stats is switched on (show.stats)');
  assert.match(helper, /store\.set\(patch\)/);
});

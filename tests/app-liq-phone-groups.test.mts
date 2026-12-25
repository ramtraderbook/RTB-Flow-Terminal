// Whose levels a phone shows until someone chooses (Karl, 2026-12-23: +PnL, −PnL and everyone "are extremely useful" there): a member's all three
// groups side by side, anyone else's everyone. A choice made in this browser is never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readLiqLevels, whoseKey, type LiqLevelSettings } from '../src/app/liq-url.ts';
import { givenSplit } from '../src/app/liq-view.ts';
import { LAYOUT_KEYS, Store, initialState, type AppState } from '../src/app/store.ts';

const levels = (s: Partial<LiqLevelSettings> = {}): LiqLevelSettings => readLiqLevels({ liq: true, ...s });
/** The state a phone opens with from this save (null: a first visit). */
function opened(blob: Record<string, unknown> | null): AppState {
  const g = globalThis as { window?: unknown }, real = g.window;
  g.window = { innerWidth: 390, innerHeight: 844, localStorage: { getItem: () => blob ? JSON.stringify(blob) : null, setItem: () => {} } };
  try { return initialState(true, true); } finally { if (real === undefined) delete g.window; else g.window = real; }
}

test('until someone chooses, a member\'s phone has all three groups and has everyone\'s again when the membership is over; nothing else is touched', () => {
  assert.equal(givenSplit(levels(), false, true, true), 'cohorts', 'a member on a phone');
  assert.equal(givenSplit(levels({ split: 'cohorts' }), false, true, true), null, 'given already');
  assert.equal(givenSplit(levels({ split: 'cohorts' }), false, true, false), 'none', 'the membership over: no lock on groups never asked for');
  assert.equal(givenSplit(levels(), false, true, false), null, 'a visitor: one lane, as it was');
  for (const s of [levels(), levels({ split: 'cohorts' }), levels({ group: 'profitable' })]) for (const member of [true, false]) {
    assert.equal(givenSplit(s, true, true, member), null, 'a choice stays');
    assert.equal(givenSplit(s, false, false, member), null, 'a computer or a tablet');
  }
  assert.equal(givenSplit(levels({ liq: false, takes: true }), false, true, true), null, 'take profits alone are never split');
});

test('a choice of whose levels is remembered with the page\'s settings, never in a layout; a save from before it tells one from its groups', () => {
  assert.equal(opened(null).levelsPicked, false, 'a first visit');
  assert.equal(opened({ liqLevels: levels() }).levelsPicked, false, 'an old save of everyone\'s reads as the default');
  assert.equal(opened({ liqLevels: levels({ on: false, stops: true, barLength: 'fit', laneShading: 'steps', column: false }) }).levelsPicked, false, 'no group chosen among these');
  for (const s of [{ group: 'profitable' }, { split: 'pnl' }, { split: 'cohorts' }, { stops: true, split: 'kinds' }, { laneGroups: [] }, { laneGroups: ['losing'] }] as Partial<LiqLevelSettings>[])
    assert.equal(opened({ liqLevels: levels(s) }).levelsPicked, true, JSON.stringify(s));
  // Since then the save says it: all three given and not chosen, or everyone's chosen.
  assert.equal(opened({ liqLevels: levels({ split: 'cohorts' }), levelsPicked: false }).levelsPicked, false);
  assert.equal(opened({ liqLevels: levels(), levelsPicked: true }).levelsPicked, true);
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('levelsPicked'));
  assert.match(fs.readFileSync('src/app/store.ts', 'utf8').split('\n').find(l => l.startsWith('const PERSISTED'))!, /'levelsPicked'/);
});

test('only another group, a split or lanes of their own count as chosen; the page\'s own default does not', () => {
  const store = new Store(opened(null)), set = (s: Partial<LiqLevelSettings>): boolean => { store.set({ liqLevels: { ...store.state.liqLevels, ...s } }); return store.state.levelsPicked; };
  for (const s of [{ on: false }, { on: true }, { stops: true }, { takes: true }, { column: false }, { column: true }, { laneStrength: 'shared' }, { barLength: 'fit' }, { group: 'all' }] as Partial<LiqLevelSettings>[]) assert.equal(set(s), false, JSON.stringify(s));
  store.set({ liqLevels: { ...store.state.liqLevels, split: 'cohorts' }, levelsPicked: false });
  assert.deepEqual([store.state.liqLevels.split, store.state.levelsPicked], ['cohorts', false], 'given by the page');
  assert.equal(set({ split: 'none' }), true, 'everyone\'s chosen instead');
  assert.equal(givenSplit(store.state.liqLevels, store.state.levelsPicked, true, true), null, 'and kept');
  for (const s of [{ group: 'losing' }, { split: 'pnl' }, { laneGroups: [] }] as Partial<LiqLevelSettings>[]) { const other = new Store(opened(null)); other.set({ liqLevels: { ...other.state.liqLevels, ...s } }); assert.equal(other.state.levelsPicked, true, JSON.stringify(s)); }
  assert.notEqual(whoseKey(levels({ laneGroups: [] })), whoseKey(levels()), 'the lanes switched off are not the lanes as the column\'s');
});

test('the page gives them before anything is drawn and when a membership comes or goes, on a phone in the hand only, never while a pass is being renewed', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8'), at = main.indexOf('giveGroups(); plus().subscribe(giveGroups);');
  assert.ok(at > main.indexOf('const store = new Store(') && at < main.indexOf('new Hub(store') && at < main.indexOf('new Toolbar(store'));
  assert.match(main, /plus\(\)\.state === 'checking' \? null : givenSplit\(s\.liqLevels, s\.levelsPicked, isHandheldPhone\(\), plusOn\(\) && !compareLocked\(\)\)/);
  assert.match(main, /store\.set\(\{ liqLevels: \{ \.\.\.s\.liqLevels, split \}, levelsPicked: false \}\)/);
  // The sheet then opens with All three chosen: named through its box and its grid, for the designs give every `.lv .lv-view` a plain face.
  assert.match(fs.readFileSync('src/app/levels-control.css', 'utf8'), /^\.lv \.lv-views \.lv-view\.sel \{ border-color: var\(--ui\); background: /m);
});

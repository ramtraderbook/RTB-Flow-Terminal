import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEPTH_PANES_MAX, canAddDepth, closeDepth, copyNumber, depthCopyId, depthName, depthPanes, firstDepthShown, isDepthPane, levelsHistoryShown, nextCopyNumber, readDepthCopies, type DepthCopy } from '../src/app/depth-copies.ts';
import { copyDepthSetup, depthSetupOf, firstDepthSetup } from '../src/app/depth-setup.ts';
import { DEPTH_DEFAULT, LIQ_DEFAULT } from '../src/app/depth-settings.ts';
import { DEFAULT_SHOW, LAYOUT_KEYS, Store, initialState, readSettings } from '../src/app/store.ts';
import { carriedSettings, keepsSettings, paneSettings, undoCopies, undoPatch } from '../src/app/layouts/layouts.ts';
import { FREE_VIEW } from '../src/app/liq-view.ts';

/**
 * More than one Depth pane (Discord request, 2026-11-26: "the same panel with different setups"): the copies' records, how they are read back
 * from anywhere, how a pane's × closes that pane alone, and that a copy reads and writes its own setup, never the page's.
 */
const copy = (n: number, patch: Partial<DepthCopy> = {}): DepthCopy => ({ n, source: 'liq', depthBands: DEPTH_DEFAULT, liqBands: LIQ_DEFAULT, levels: { liq: true, stops: false, takes: false, group: 'losing' }, ...patch });
const settle = (): Promise<void> => new Promise(r => setTimeout(r, 0));

test('the copies are read field by field from a save, a layout, a layouts file or a backup', () => {
  assert.deepEqual(readDepthCopies(undefined), []);
  assert.deepEqual(readDepthCopies({ n: 2 }), [], 'not a list');
  const read = readDepthCopies([{ n: 2, source: 'liq', levels: { liq: false, stops: true, takes: true, group: 'profitable' } }, { n: 2, source: 'book' }, { n: 1 }, { n: 2.5 }, null, 'x', { n: 7, levels: { liq: false, stops: false, takes: false } }]);
  assert.deepEqual(read.map(c => c.n), [2, 7], 'a number from 2 up, whole, used once (the first wins)');
  assert.equal(read[0]!.source, 'liq');
  assert.deepEqual(read[0]!.levels, { liq: false, stops: true, takes: true, group: 'profitable' });
  assert.deepEqual(read[0]!.depthBands, DEPTH_DEFAULT, 'bands that cannot be read: the source\'s own defaults');
  assert.deepEqual(read[0]!.liqBands, LIQ_DEFAULT);
  assert.equal(read[1]!.source, 'book', 'anything but the levels is the order book');
  assert.deepEqual(read[1]!.levels, FREE_VIEW, 'no kind on: the free view, as the page\'s choice reads it');
  assert.equal(readDepthCopies([{ n: 3, levels: { liq: true, group: 'losing' } }])[0]!.levels.group, 'losing', 'the −PnL traders are a group of a copy too');
  assert.equal(readDepthCopies([{ n: 3, levels: { liq: true, group: 'other' } }])[0]!.levels.group, 'all');
  // At most DEPTH_PANES_MAX panes in all: the first and three copies.
  assert.equal(readDepthCopies(Array.from({ length: 9 }, (_, i) => ({ n: i + 2 }))).length, DEPTH_PANES_MAX - 1);
  // Bands are read as the first pane's are.
  assert.deepEqual(readDepthCopies([{ n: 2, depthBands: { ...DEPTH_DEFAULT, preset: 'near', lens: false } }])[0]!.depthBands, { ...DEPTH_DEFAULT, preset: 'near', lens: false });
});

test('names, ids and numbers: "Depth 2" is depth:2, a new copy takes the smallest free number', () => {
  assert.equal(depthCopyId(2), 'depth:2'); assert.equal(copyNumber('depth:2'), 2);
  for (const id of ['depth', 'depth:1', 'depth:x', 'oi', 'depth:2:3', 'depth:-2']) assert.equal(copyNumber(id), null, id);
  assert.ok(isDepthPane('depth') && isDepthPane('depth:3') && !isDepthPane('oi') && !isDepthPane('depth:1'));
  assert.equal(depthName(null), 'Depth'); assert.equal(depthName(3), 'Depth 3');
  assert.equal(nextCopyNumber([]), 2); assert.equal(nextCopyNumber([{ n: 2 }, { n: 4 }]), 3); assert.equal(nextCopyNumber([{ n: 3 }]), 2);
});

test('a pane\'s × closes that pane alone; the last Depth pane is not removed but switched off', () => {
  const two = copy(2), three = copy(3);
  assert.deepEqual(depthPanes(true, []), ['depth']);
  assert.deepEqual(depthPanes(false, []), ['depth'], 'with no copy the first is the Depth pane, whatever was saved');
  assert.deepEqual(depthPanes(true, [two, three]), ['depth', 'depth:2', 'depth:3']);
  assert.deepEqual(depthPanes(false, [two]), ['depth:2']);
  // A copy goes with its setup.
  assert.deepEqual(closeDepth('depth:2', true, [two, three]), { depthFirst: true, depthCopies: [three] });
  // The first is closed while copies are left; its setup stays in the page's keys.
  assert.deepEqual(closeDepth('depth', true, [two]), { depthFirst: false, depthCopies: [two] });
  // The last one: null, so the page switches Depth off (its setup kept).
  assert.equal(closeDepth('depth', true, []), null);
  assert.equal(closeDepth('depth:2', false, [two]), null);
  assert.equal(closeDepth('depth:9', true, [two]), null, 'not a Depth pane on the page');
  // A copy closed with the first gone and another left: the first stays gone.
  assert.deepEqual(closeDepth('depth:2', false, [two, three]), { depthFirst: false, depthCopies: [three] });
  // How many there may be.
  assert.ok(canAddDepth(true, [two, three]));
  assert.ok(!canAddDepth(true, [two, three, copy(4)]), 'four Depth panes at most');
  assert.ok(!canAddDepth(false, [two, three, copy(4)]), 'never more copies than a save keeps, the first gone or not');
  assert.ok(canAddDepth(false, [two, three]));
});

test('the copies and whether the first is among them are saved, carried by layouts and read back as one', () => {
  for (const key of ['depthCopies', 'depthFirst'] as const) assert.ok((LAYOUT_KEYS as readonly string[]).includes(key), `${key} is a layout's`);
  const s = readSettings({ depthCopies: [copy(2)], depthFirst: false });
  assert.equal(s.depthCopies.length, 1); assert.equal(s.depthFirst, false);
  assert.equal(readSettings({ depthCopies: [], depthFirst: false }).depthFirst, true, 'no copy: the first is there');
  assert.equal(readSettings({}).depthFirst, true); assert.deepEqual(readSettings({}).depthCopies, []);
  const carried = carriedSettings({ depthCopies: [copy(2), { n: 2 } as unknown as DepthCopy], depthFirst: false });
  assert.equal(carried.depthCopies?.length, 1, 'a layout\'s copies are read as a save\'s');
  assert.equal(carried.depthFirst, false);
  assert.ok(!('depthCopies' in carriedSettings({ timeframe: '5m' })), 'a layout that does not name them leaves them as they are');
  const persisted = fs.readFileSync('src/app/store.ts', 'utf8').split('\n').find(l => l.startsWith('const PERSISTED'))!;
  assert.ok(persisted.includes("'depthCopies', 'depthFirst'"), 'kept with the page\'s settings');
});

test('a copy reads and writes its own setup; the first pane, the column and the other copies keep theirs', async () => {
  const store = new Store({ ...initialState(), depthCopies: [copy(2), copy(3, { source: 'book' })], depthFirst: true });
  const pageLevels = store.state.liqLevels, pageBands = store.state.liqBands, pageSource = store.state.depthSource;
  const two = copyDepthSetup(store, 2);
  assert.equal(two.id, 'depth:2'); assert.equal(two.first, false); assert.equal(two.n, 2);
  assert.equal(two.source(), 'liq'); assert.equal(two.view().group, 'losing');
  two.setSource('book');
  two.setBands('liq', { ...LIQ_DEFAULT, preset: 'near' });
  two.levels().set({ group: 'profitable', stops: true, split: 'groups' });
  await settle();
  const after = store.state.depthCopies.find(c => c.n === 2)!;
  assert.equal(after.source, 'book'); assert.equal(after.liqBands.preset, 'near');
  assert.deepEqual(after.levels, { liq: true, stops: true, takes: false, group: 'profitable' }, 'the kinds and the group; never a split');
  assert.equal(two.levels().get().split, 'none');
  assert.equal(store.state.liqLevels, pageLevels, 'the page\'s levels choice (the column\'s) untouched');
  assert.equal(store.state.liqBands, pageBands); assert.equal(store.state.depthSource, pageSource);
  assert.equal(store.state.depthCopies.find(c => c.n === 3)!.source, 'book', 'the other copy untouched');
  // The choice keeps one kind on, as the page's does.
  two.levels().set({ liq: false, stops: false, takes: false });
  await settle();
  assert.ok(Object.values(store.state.depthCopies.find(c => c.n === 2)!.levels).some(v => v === true));
  // Told of its own changes, through the store.
  let told = 0;
  const off = two.levels().subscribe(() => { told++; });
  store.set({ depthCopies: store.state.depthCopies.map(c => c.n === 2 ? { ...c, source: 'liq' } : c) });
  await settle();
  assert.equal(told, 1); off();
  // The pane reads its record as it draws (here: once), then the copy is removed: the last record read stands for the pane until it is taken off
  // the page, and nothing is written.
  assert.equal(two.source(), 'liq');
  store.set({ depthCopies: store.state.depthCopies.filter(c => c.n !== 2) });
  await settle();
  two.setSource('book');
  await settle();
  assert.equal(two.source(), 'liq'); assert.ok(!store.state.depthCopies.some(c => c.n === 2), 'not brought back by a late write');
});

test('the first pane\'s setup is the page\'s own keys, and a new copy starts as a copy of the pane it was made from', async () => {
  const store = new Store(initialState());
  const first = firstDepthSetup(store);
  assert.equal(first.id, 'depth'); assert.ok(first.first); assert.equal(first.n, null);
  first.setSource('liq');
  first.setBands('book', { ...DEPTH_DEFAULT, preset: 'wide' });
  await settle();
  assert.equal(store.state.depthSource, 'liq'); assert.equal(store.state.depthBands.preset, 'wide');
  // Its levels are the page's choice, as with no split (`depthView`).
  store.set({ liqLevels: { ...store.state.liqLevels, liq: true, stops: true, takes: false, group: 'losing', split: 'none' } });
  await settle();
  assert.equal(first.view().group, 'losing'); assert.ok(first.view().stops);
  const made = first.record(2);
  assert.deepEqual({ n: made.n, source: made.source, preset: made.depthBands.preset, levels: made.levels }, { n: 2, source: 'liq', preset: 'wide', levels: { liq: true, stops: true, takes: false, group: 'losing' } });
  // Under Everyone | +PnL the first pane draws everyone's (the page's rule); the copy made from it starts as what it drew.
  store.set({ liqLevels: { ...store.state.liqLevels, group: 'profitable', split: 'groups' } });
  await settle();
  assert.equal(first.allUnder(), 'groups'); assert.equal(first.record(2).levels.group, 'all');
  // Under +PnL | −PnL too (2026-11-27): the first pane draws everyone's, and names that split.
  store.set({ liqLevels: { ...store.state.liqLevels, split: 'pnl' } });
  await settle();
  assert.equal(first.allUnder(), 'pnl'); assert.equal(first.view().group, 'all'); assert.equal(first.record(2).levels.group, 'all');
  store.set({ liqLevels: { ...store.state.liqLevels, split: 'groups' } });
  await settle();
  // A copy made from a copy is that copy's setup under its own number.
  store.set({ depthCopies: [copy(2)] });
  await settle();
  assert.deepEqual(depthSetupOf(store, 'depth:2').record(3), { ...copy(2), n: 3 });
  assert.equal(depthSetupOf(store, 'depth').first, true);
});

test('the page makes, places and closes the copies as their records say, with an Undo, and none on a phone', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  // Made and taken away as the settings say, before the panes are laid out again, and once as the page starts.
  assert.match(main, /syncDepthCopies\(\);\n  layout\(\);/);
  // A Depth pane's × closes that pane alone, with an Undo; the last is switched off.
  assert.match(main, /else if \(isDepthPane\(id\)\) closeDepthPane\(id\);/);
  assert.match(main, /layouts\.undoable\(t\('Closed \{name\}\.', \{ name \}\), \(\) => store\.set\(next\)\);/);
  // Its menu offers another, desktop only, while there is room for one.
  assert.match(main, /arrange\.paneItems = id => isDepthPane\(id\) && !isPhone\(\) && canAddDepth\(/);
  // Each copy has its own Range summary, gestures and palette, and is taken off the page with all of it.
  assert.match(main, /range\.dropProvider\(id\); arrange\.removeStrip\(id\); pane\.destroy\(\);/);
  // A phone shows the first pane alone.
  assert.match(main, /pane\.root\.hidden = !s\.show\.depth \|\| isPhone\(\) \|\| !depthIds\.includes\(depthCopyId\(n\)\);/);
  // The panes are laid out again only when a copy came or went; a copy's other bands only redraw it, another source or levels ask again.
  assert.match(main, /const copiesCame = changed\.has\('depthCopies'\) && syncDepthCopies\(\);\n(?:.*\n){0,3}?\s+if \(changed\.has\('show'\) \|\| changed\.has\('liqLevels'\) \|\| copiesCame \|\| changed\.has\('depthFirst'\)\) layout\(\);/);
  // A Depth pane come or gone: an open Range summary is read again.
  assert.match(main, /if \(copiesCame \|\| changed\.has\('depthFirst'\)\) range\.refreshHeld\(\);/);
  assert.match(main, /was\.source !== record\.source \|\| viewKey\(was\.levels\) !== viewKey\(record\.levels\)\) held\.refresh\(\); else held\.settingsChanged\(\);/);
  // The top bar's Depth switched on brings the first pane back too, so closing it beside a copy is never a one-way door.
  assert.match(fs.readFileSync('src/app/shortcuts.ts', 'utf8'), /\.\.\.\(key === 'depth' && on \? \{ depthFirst: true \} : \{\}\)/);
});

test('review r1: the first pane and the History button follow what is on the screen; a layout of the panes alone brings a copy back', () => {
  const s = (patch: Partial<{ depth: boolean; depthSource: 'book' | 'liq'; depthFirst: boolean; depthCopies: DepthCopy[] }>) => ({ show: { depth: patch.depth ?? true }, depthSource: patch.depthSource ?? 'book', depthFirst: patch.depthFirst ?? true, depthCopies: patch.depthCopies ?? [] });
  assert.ok(firstDepthShown(s({}), false));
  assert.ok(!firstDepthShown(s({ depthFirst: false, depthCopies: [copy(2)] }), false), 'closed beside a copy');
  assert.ok(firstDepthShown(s({ depthFirst: false, depthCopies: [copy(2)] }), true), 'a phone\'s Depth tab shows the first');
  assert.ok(!firstDepthShown(s({ depth: false }), false));
  // The History button stands while no Depth pane on the screen shows the levels' history.
  assert.ok(levelsHistoryShown(s({ depthSource: 'liq' }), false));
  assert.ok(!levelsHistoryShown(s({ depthSource: 'liq', depthFirst: false, depthCopies: [copy(2, { source: 'book' })] }), false), 'the first on Levels but closed');
  assert.ok(levelsHistoryShown(s({ depthCopies: [copy(2, { source: 'liq' })] }), false), 'a copy on Levels');
  assert.ok(!levelsHistoryShown(s({ depthCopies: [copy(2, { source: 'liq' })] }), true), 'not on a phone, which shows no copy');
  assert.ok(!levelsHistoryShown(s({ depth: false, depthSource: 'liq' }), false));
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /depthSource: 'liq', depthFirst: true \}\)\);/, 'History brings the first pane back on Levels');
  assert.equal(heat.match(/!levelsHistoryShown\(state, isPhone\(\)\)/g)?.length, 2);
  // A layout that keeps the panes alone carries the copies and whether the first is among them.
  const store = new Store({ ...initialState(), depthCopies: [copy(2)], depthFirst: false });
  const panes = paneSettings(store.state);
  assert.equal(panes.depthCopies?.length, 1); assert.equal(panes.depthFirst, false);
  assert.equal(carriedSettings(panes).depthCopies?.length, 1, 'and is read back');
});

test('review r2: Undo puts copies back one by one whatever happened to the others; a layout of the panes alone stays one', () => {
  const two = copy(2), three = copy(3), threeEdited = copy(3, { source: 'book' }), four = copy(4);
  // Depth 2 closed, then Depth 3 edited: the Undo brings Depth 2 back and keeps the edit.
  assert.deepEqual(undoCopies([two, three], [three], [threeEdited]).map(c => [c.n, c.source]), [[3, 'book'], [2, 'liq']]);
  // A copy the action made goes, unless it was changed since.
  assert.deepEqual(undoCopies([two], [two, four], [two, four]).map(c => c.n), [2]);
  assert.deepEqual(undoCopies([two], [two, four], [two, copy(4, { source: 'book' })]).map(c => c.n), [2, 4]);
  // A copy the action changed is put back where it still is as the action left it.
  assert.deepEqual(undoCopies([two], [copy(2, { source: 'book' })], [copy(2, { source: 'book' })])[0]!.source, 'liq');
  // A copy taken away and made again since is left as it is now.
  assert.deepEqual(undoCopies([two], [], [copy(2, { source: 'book' })]).map(c => [c.n, c.source]), [[2, 'book']]);
  // undoPatch uses it for depthCopies.
  assert.deepEqual(undoPatch({ depthCopies: [two, three] }, { depthCopies: [three] }, { depthCopies: [threeEdited] }).depthCopies?.map(c => c.n), [3, 2]);
  // Pane fields alone are a layout of the panes alone: updating it does not keep the chart's settings.
  assert.equal(keepsSettings({ settings: { show: DEFAULT_SHOW, depthCopies: [two], depthFirst: true } }), false);
  assert.equal(keepsSettings({ settings: { show: DEFAULT_SHOW, timeframe: '15m' } }), true);
  // The picture an Undo compares with is taken once the page has made or closed the copies the change asked for.
  assert.match(fs.readFileSync('src/app/layouts/actions.ts', 'utf8'), /change\(\);\n(?:\s+\/\/.*\n)+\s+queueMicrotask\(\(\) => \{\n\s+const after = this\.snapshot\(\);/);
});

test('review r3: an Undo brings a copy back only into a free place; a new action ends the last one\'s Undo at once; Range\'s Show menu follows the panes', () => {
  const [two, three, four, five, six, seven] = [2, 3, 4, 5, 6, 7].map(n => copy(n));
  // A layout's copies 2, 3 and 7; 7 closed and a copy added as 4: no place is left for 7.
  assert.deepEqual(undoCopies([two!, three!, seven!], [two!, three!], [two!, three!, four!]).map(c => c.n), [2, 3, 4]);
  assert.ok(undoCopies([two!, three!, seven!], [two!, three!], [two!, three!, four!]).length <= DEPTH_PANES_MAX - 1);
  // The copies the action made go first: a layout that put 4 in 7's place, undone, brings 7 back.
  assert.deepEqual(undoCopies([two!, three!, seven!], [two!, three!, four!], [two!, three!, four!]).map(c => c.n), [2, 3, 7]);
  // Several taken away (a layout without copies), two made since: as many come back as there is room for, the first first.
  assert.deepEqual(undoCopies([five!, six!, seven!], [], [two!, three!]).map(c => c.n), [2, 3, 5]);
  // With room, all of them.
  assert.deepEqual(undoCopies([five!, six!, seven!], [], []).map(c => c.n), [5, 6, 7]);
  // The newest action's Undo is the only one that works, from the moment it starts.
  const actions = fs.readFileSync('src/app/layouts/actions.ts', 'utf8');
  assert.match(actions, /const action = \+\+this\.#actions;\n\s+const before = this\.snapshot\(\);/);
  assert.match(actions, /run: \(\) => \{ if \(action === this\.#actions\) this\.#undo\(before, after\); \}/);
  // Range's Show menu: a pane taken away or switched off leaves it at once, a summary drawn or not.
  const tool = fs.readFileSync('src/app/range/tool.ts', 'utf8');
  assert.match(tool, /refreshHeld\(\): void \{\n(?:\s+\/\/.*\n)+\s+if \(this\.#panel\) this\.#syncShow\(\);/);
  assert.match(tool, /if \(this\.#armedPane === pane\) \{ this\.#armedPane = null; this\.#lamps\(\); \}\n(?:\s+\/\/.*\n)+\s+if \(this\.#panel\) this\.#syncShow\(\);/);
});

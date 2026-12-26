// Split (Plus, 2026-11-19): the liquidation column as two sub-columns, liquidations beside stops on one scale or everyone beside the
// profitable traders each on its own; the room it needs and what it falls back to; the stripe's lanes and captions; the levels control's
// column choices (the column builder since 2026-12-03: Liquidations and stops, several groups under Traders, Scale); and the words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LADDER_SUB_MIN, SPLIT_COLUMN_W, SPLIT_SUB_W, ladderSplitFits, liqColumnWidth, ownScales, placeProbeBoxes, splitFits, splitHeads, splitLanes, splitScales, placeCaptions, subAt, subColumns, whyLines, type BoxAt, type BoxSize } from '../src/app/liq-split.ts';
import { MAP_PLOT_FLOOR } from '../src/app/layouts/dock-model.ts';
import { LIQ_SPLITS, readLiqLevels, traderSplit } from '../src/app/liq-url.ts';
import { FREE_VIEW, curveOf, depthView, effectiveSplit, effectiveView, narrowView, splitPair } from '../src/app/liq-view.ts';
import { narrowNote, pairDescription, pairSummary, splitChoiceName, splitName, subNames, takesOf } from '../src/app/liq-words.ts';
import { createLevelsControl, keptSplitNote, pressGroup, pressSplit, shownSplit, type LevelsModel } from '../src/app/levels-control.ts';
import { Store, initialState, type AppState } from '../src/app/store.ts';
import { setPlusFreeForTests } from '../src/app/plus/config.ts';

// Tests of the split as Plus was sold (2026-11-24: Plus is free for now).
setPlusFreeForTests(false);
import { gutter, gutterAt, leftGutter, liqSplitDrawn, setCompactGutters } from '../src/app/panes/heat-pane.ts';
import { plus } from '../src/app/plus/pass.ts';
import type { LiqLevelSettings } from '../src/app/liq-url.ts';
import { FakeElement, FakePage } from './fake-dom.mts';

const DAY = 86_400_000;
const standInPass = (exp: number): string => `v1.${Buffer.from(JSON.stringify({ sub: 'standin', exp })).toString('base64url')}.sig`;
/** Plus on for the length of `run` (the page's shared membership, held in memory in Node). */
function withPlus<T>(run: () => T): T {
  const now = Date.now();
  plus().accept({ key: 'standin-key-0123456789', pass: standInPass(now + 23 * 3_600_000), until: now + 20 * DAY });
  try { return run(); } finally { plus().forget(); }
}
const measure = (text: string): number => text.length * 6;

test('a split column is two 100 px sub-columns; it is drawn only where the plot keeps the desktop\'s floor, never on a compact map', () => {
  assert.equal(SPLIT_COLUMN_W, 2 * SPLIT_SUB_W);
  assert.ok(SPLIT_SUB_W >= 90, 'two readable sub-columns: about 90 px each at least');
  const base = { shown: true, compact: false, column: 128, split: true, floor: MAP_PLOT_FLOOR };
  // The plot the unsplit column leaves must keep the floor once the column grows by 72 px.
  assert.equal(liqColumnWidth({ ...base, plotUnsplit: MAP_PLOT_FLOOR + 72 }), SPLIT_COLUMN_W, 'just room: split');
  assert.equal(liqColumnWidth({ ...base, plotUnsplit: MAP_PLOT_FLOOR + 71 }), 128, 'a pixel short: the column stays one');
  assert.equal(liqColumnWidth({ ...base, plotUnsplit: Infinity }), 128, 'a pane not laid out yet: one column');
  assert.equal(liqColumnWidth({ ...base, split: false, plotUnsplit: 5_000 }), 128, 'no split: one column');
  assert.equal(liqColumnWidth({ ...base, compact: true, plotUnsplit: 5_000 }), 0, 'a compact map has no column: its lanes show the levels (Karl, 2026-12-23)');
  assert.equal(liqColumnWidth({ ...base, compact: true, split: false, plotUnsplit: 5_000 }), 0, 'nor one of a single series');
  assert.equal(liqColumnWidth({ ...base, shown: false, plotUnsplit: 5_000 }), 0);
  assert.equal(splitFits(MAP_PLOT_FLOOR + 72, 128, MAP_PLOT_FLOOR), true); assert.equal(splitFits(NaN, 128, MAP_PLOT_FLOOR), false);
  assert.deepEqual(subColumns(400, SPLIT_COLUMN_W), [{ x0: 400, w: 100 }, { x0: 500, w: 100 }]);
  // The phone's Liq tab splits its ladder in halves of at least LADDER_SUB_MIN.
  assert.equal(ladderSplitFits(2 * LADDER_SUB_MIN + 8), true); assert.equal(ladderSplitFits(2 * LADDER_SUB_MIN + 7), false);
});

test('liquidations beside stops share one scale (a bar compares across the divider); everyone beside the profitable traders each its own', () => {
  const everyone = { maxLevel: 40e6, maxCum: 400e6 }, profitable = { maxLevel: 2e6, maxCum: 9e6 };
  assert.deepEqual(splitScales(everyone, profitable, false), [everyone, profitable], 'own scales: the profitable traders\' bars are not a few pixels');
  assert.deepEqual(splitScales(everyone, profitable, true), [everyone, everyone], 'shared: the larger of each');
  assert.deepEqual(splitScales({ maxLevel: 0, maxCum: 0 }, { maxLevel: 0, maxCum: 0 }, false), [{ maxLevel: 1, maxCum: 1 }, { maxLevel: 1, maxCum: 1 }], 'never divided by zero');
});

test('the split column\'s heading: each column\'s own lines under the name over it; where both share one scale, words across and no figure; nothing cut', () => {
  // Liquidations beside stops (owner, 2026-11-21): the liquidations' largest row $12.3M, their curve $120.0M; the stops' $1.2M and $9.0M. The
  // bars share the larger of each, but each heading says its own. The take profits never count (their own curve and TP MAX since 2026-11-30).
  const own = ownScales({ maxLevel: 12.3e6, maxCum: 120e6 }, { maxLevel: 1.2e6, maxCum: 9e6 });
  assert.deepEqual(own, [{ maxLevel: 12.3e6, maxCum: 120e6 }, { maxLevel: 1.2e6, maxCum: 9e6 }], 'each its own levels alone');
  assert.deepEqual(splitScales(own[0]!, own[1]!, true), [own[0], own[0]], 'the bars still share the larger of each');
  assert.deepEqual(ownScales(null, { maxLevel: 1, maxCum: 2 }), [null, { maxLevel: 1, maxCum: 2 }], 'nothing drawn, no maxima');
  const money = (v: number): string => `$${(v / 1e6).toFixed(1)}M`;
  const maxima = (sc: { maxLevel: number; maxCum: number } | null): [string, string] | null => sc && [`LEVEL MAX ${money(sc.maxLevel)}`, `CUM MAX ${money(sc.maxCum)}`];
  const kinds = splitHeads(measure, { lines: [maxima(own[0]), maxima(own[1])], across: 'Both columns on one dollar scale', subRoom: 89, wholeRoom: 189 });
  // At 6 px a letter "LEVEL MAX $12.3M" (96 px) does not fit 89 px: it wraps under itself, the value whole on the next line.
  assert.deepEqual(kinds.subs[0].own, ['LEVEL MAX', '$12.3M', 'CUM MAX', '$120.0M'], 'the liquidations\' own');
  assert.deepEqual(kinds.subs[1].own, ['LEVEL MAX', '$1.2M', 'CUM MAX $9.0M'], 'the stops\' own, not the shared scale\'s');
  assert.deepEqual(kinds.across, ['Both columns on one dollar', 'scale'], 'the words wrap across the column, never cut');
  assert.ok(kinds.across.every(line => !/\d/.test(line)), 'no figure across: at the column\'s left edge it reads as the liquidations\'');
  assert.equal(kinds.rows, 4 + 2, 'its figures and the words across (the names are on the button)');
  const waiting = splitHeads(measure, { lines: [maxima(own[0]), null], across: 'One scale', subRoom: 89, wholeRoom: 189 });
  assert.deepEqual(waiting.subs[1].own, [], 'a column with nothing to draw prints no figure: it says why instead');
  assert.equal(waiting.rows, 4 + 1);
  const groups = splitHeads(measure, { across: null, subRoom: 89, wholeRoom: 189,
    lines: [['LEVEL MAX $12.3M', 'CUM MAX $120.0M'], ['LEVEL MAX $1.2M', 'CUM MAX $9.0M']] });
  assert.deepEqual(groups.across, []);
  assert.deepEqual(groups.subs[0].own, ['LEVEL MAX', '$12.3M', 'CUM MAX', '$120.0M']);
  assert.deepEqual(groups.subs[1].own, ['LEVEL MAX', '$1.2M', 'CUM MAX $9.0M']);
  assert.equal(groups.rows, 4);
  for (const line of [...kinds.subs, ...groups.subs].flatMap(s => s.own).concat(kinds.across)) assert.ok(!line.includes('…'), `never cut: ${line}`);
  // The map says under each column its own longest bar (not the shared scale's: `#sayBarMax`). The one scale is said in words only where it is shared, in
  // the settings button's tip and the levels control's live line since 2026-12-03 (Karl: the heading read as a block of text), never across.
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /own = ownScalesOf\(profs\)/);
  assert.match(heat, /lines: subs\.map\(\(_, i\) => weighed\(i\)\), across: null/);
  const words = fs.readFileSync('src/app/liq-words.ts', 'utf8');
  assert.match(words, /return columns > 2 \? \(coins \? t\('All three columns on one scale'\) : t\('All three columns on one dollar scale'\)\) : coins \? t\('Both columns on one scale'\) : t\('Both columns on one dollar scale'\);/);
  assert.match(words, /\.\.\.\(shared \? \[oneScaleWords\(pairColumns\(p\)\.length, coins\)\] : \[\]\)/);
  assert.match(fs.readFileSync('src/app/levels-control.ts', 'utf8'), /sharedScale\(pair\) \? \[oneScaleWords\(pairColumns\(pair\)\.length, inCoins\(\)\)\] : \[\]/);
});

test('a sub-column\'s why-text never runs past the plot\'s foot under a taller heading (Sol, review 2026-11-21)', () => {
  // A 240 px map (the least a map pane is, a 218 px plot) under a tall heading: as many lines as end inside the plot, no more.
  const ph = 218, head = 140;
  const n = whyLines(ph, head);
  assert.ok(head + 4 + 12 * (n - 1) + 10 <= ph, 'the last line ends inside the plot');
  assert.ok(head + 4 + 12 * n + 10 > ph, 'and no line that would fit is left out');
  assert.equal(whyLines(2000, 60), 8, 'a tall map: as many as before');
  assert.equal(whyLines(80, 76), 1, 'no room at all: one line, its end an ellipsis');
  // Drawn under the heading band (the History link's row included), not under its text rows, where the band veiled its first lines; and the
  // words across both columns painted after the Mirror, whose dimming would split the sentence at the divider.
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /const from = this\.#liqHeadH;\n.*\n\s+wrapText\(wide, why, subRoom\(sub\), whyLines\(ph, from\)\)\.forEach\(\(line, n\) => ctx\.fillText\(line, sub\.x0 \+ HEAD_INSET, from \+ 4 \+ 12 \* n\)\)/);
  assert.ok(heat.indexOf('heads.across.forEach') > heat.indexOf('if (ms && mset) this.#paintLiqColumnMirror(ctx, state, ms, price, subs[at].x0'), 'the words across after the Mirror');
});

test('the stripe\'s lanes for liquidations beside stops: the take profits by the live edge, then liquidations, then stops beside the column; captions never overlap', () => {
  const lanes = splitLanes(100, 400, true);
  assert.ok(lanes.takes && lanes.takes.x0 === 100 && lanes.takes.x1 === 190, 'three tenths for the take profits');
  assert.ok(lanes.lanes[0]!.x0 === 192 && lanes.lanes[0]!.x1 <= lanes.lanes[1]!.x0 - 2 && lanes.lanes[1]!.x1 === 400, 'liquidations, 2 px, stops to the column');
  const none = splitLanes(100, 400, false);
  assert.equal(none.takes, null); assert.equal(none.lanes[0]!.x0, 100); assert.equal(none.lanes[1]!.x1, 400);
  const narrow = splitLanes(380, 400, true);
  for (const l of [narrow.takes!, ...narrow.lanes]) assert.ok(l.x1 >= l.x0 && l.x0 >= 380 && l.x1 <= 400, 'never outside the stripe');
  // Three plates where two would overlap: the second goes a row down, the third stays up where it is clear.
  assert.deepEqual(placeCaptions([{ x: 10, w: 80 }, { x: 60, w: 80 }, { x: 200, w: 50 }], [], 6, 15), [6, 23, 6]);
});

test('too narrow to split: liquidations beside stops fall back to the two added up, everyone beside the profitable traders to everyone\'s; Traders never written', () => {
  const kinds = splitPair(readLiqLevels({ liq: true, stops: true, takes: true, group: 'profitable', split: 'kinds' }), true)!;
  assert.deepEqual(narrowView(kinds), { liq: true, stops: true, takes: true, group: 'profitable' }, 'nothing switched on disappears');
  const groups = splitPair(readLiqLevels({ liq: true, stops: false, takes: false, group: 'profitable', split: 'groups' }), true)!;
  assert.deepEqual(narrowView(groups), { liq: true, stops: false, takes: false, group: 'all' }, 'everyone\'s, derived: the saved group stays profitable');
  assert.equal(narrowNote('Liq + stops'), 'Too narrow to split: Liq + stops');
});

test('the Split choice: liquidations beside stops turns both kinds on, everyone beside the profitable traders turns liquidations on only where neither is, and none is none', () => {
  const s = { liq: true, stops: false, takes: true, group: 'profitable' as const };
  assert.deepEqual(pressSplit(s, 'kinds', true), { change: { split: 'kinds', liq: true, stops: true, apart: false } }, 'one group\'s: side by side of groups written off');
  assert.deepEqual(pressSplit(s, 'groups', true), { change: { split: 'groups' } }, 'no Traders written, no kind changed');
  assert.deepEqual(pressSplit({ liq: false, stops: false, takes: true, group: 'all' }, 'groups', true), { change: { split: 'groups', liq: true } }, 'take profits alone: liquidations come on');
  assert.deepEqual(pressSplit(s, 'none', true), { change: { split: 'none', apart: false } });
  assert.equal(pressSplit(s, 'kinds', false), 'plus'); assert.equal(pressSplit(s, 'groups', false), 'plus');
  assert.deepEqual(pressSplit(s, 'none', false), { change: { split: 'none', apart: false } }, 'none is free');
  assert.equal(shownSplit({ ...s, split: 'groups' }, true), 'groups'); assert.equal(shownSplit({ ...s, split: 'groups' }, false), 'none', 'nothing split for a visitor');
  assert.equal(shownSplit({ ...s, split: 'kinds' }, true), 'kinds', 'liquidations beside stops with stops off: still chosen, kept (owner, 2026-11-20)');
  assert.equal(keptSplitNote({ ...s, split: 'kinds' }, true), 'Liquidations | Stops comes back when liquidations and stops are both on.', 'and the control says what brings it back');
  assert.equal(keptSplitNote({ ...s, stops: true, split: 'kinds' }, true), '', 'drawn: nothing to say');
  assert.equal(keptSplitNote({ liq: false, stops: false, takes: true, group: 'all', split: 'groups' }, true), 'Everyone | +PnL comes back when liquidations or stops are on.');
  assert.equal(keptSplitNote({ ...s, split: 'kinds' }, false), '', 'nothing split for a visitor, nothing said');
  // Through the page's store every write is read: a kind switched off keeps the split, drawn as none until the kind is on again; the group is
  // untouched by a split.
  const store = new Store(initialState());
  store.set({ liqLevels: { ...store.state.liqLevels, group: 'profitable' } });
  store.set({ liqLevels: { ...store.state.liqLevels, ...(pressSplit(store.state.liqLevels, 'groups', true) as { change: Partial<LiqLevelSettings> }).change } });
  assert.equal(store.state.liqLevels.split, 'groups'); assert.equal(store.state.liqLevels.group, 'profitable', 'Traders kept for when the split goes');
  store.set({ liqLevels: { ...store.state.liqLevels, ...(pressSplit(store.state.liqLevels, 'kinds', true) as { change: Partial<LiqLevelSettings> }).change } });
  assert.deepEqual([store.state.liqLevels.split, store.state.liqLevels.liq, store.state.liqLevels.stops], ['kinds', true, true]);
  store.set({ liqLevels: { ...store.state.liqLevels, liq: false } });
  assert.equal(store.state.liqLevels.split, 'kinds', 'either kind off: the split is kept (it was lost until 2026-11-20)');
  assert.equal(effectiveSplit(store.state.liqLevels, true), 'none', '... and drawn as none');
  store.set({ liqLevels: { ...store.state.liqLevels, liq: true } });
  assert.equal(effectiveSplit(store.state.liqLevels, true), 'kinds', 'on again: split again');
});

/** A levels model over a plain choice (no store's reader), recording what the control writes; `shut`: the tiers' comparison lock. */
function model(choice: LiqLevelSettings, member: boolean, shut = false): LevelsModel & { writes: Partial<LiqLevelSettings>[] } {
  let c = choice; const listeners = new Set<() => void>(), writes: Partial<LiqLevelSettings>[] = [];
  return { writes, get: () => c, set: change => { writes.push(change); c = readLiqLevels({ ...c, ...change }); for (const l of listeners) l(); }, subscribe: l => { listeners.add(l); return () => { listeners.delete(l); }; }, member: () => member, compareLocked: () => shut };
}
// The column builder's parts (2026-12-03): Liquidations and stops' two options, Traders' groups, Scale's two options, the section holding one.
const sidesOf = (root: FakeElement): FakeElement[] => root.querySelectorAll('[data-side]');
const groupsOf = (root: FakeElement): FakeElement[] => root.querySelectorAll('.lv-who .lv-radio');
const scalesOf = (root: FakeElement): FakeElement[] => root.querySelectorAll('[data-scale]');
const sectionOf = (root: FakeElement, inner: string): FakeElement | undefined => root.querySelectorAll('.lv-sec').find(sec => sec.querySelector(inner));
const checked = (els: FakeElement[]): (string | null)[] => els.map(e => e.getAttribute('aria-checked'));
/** A member's grid: the groups' boxes under Profiles. */
const boxesOf = (root: FakeElement): FakeElement[] => root.querySelectorAll('.lv-cell[data-surface="profiles"]');
const pressed = (els: FakeElement[]): (string | null)[] => els.map(e => e.getAttribute('aria-pressed'));

test('the levels control builds the columns (Plus, 2026-12-03): liquidations and stops added up or side by side, several groups under Traders, one scale or each its own; locked without Plus; left out where asked (the demo)', () => {
  const done = new FakePage().install();
  try {
    const m = model(readLiqLevels({ liq: true, stops: false, group: 'profitable' }), true);
    const c = createLevelsControl(m, { locked: () => { throw new Error('no lock for a member'); } });
    const root = c.root as unknown as FakeElement, sum = (): string => root.querySelector('.lv-sum')!.textContent;
    const sides = sidesOf(root), groups = groupsOf(root), scales = scalesOf(root), scale = sectionOf(root, '[data-scale]')!, boxes = (surface: string): FakeElement[] => root.querySelectorAll(`.lv-cell[data-surface="${surface}"]`);
    assert.deepEqual(sides.map(b => b.dataset.side), ['added', 'apart']); assert.deepEqual(checked(sides), ['true', 'false']);
    assert.deepEqual(groups.map(r => r.dataset.group), ['all', 'profitable', 'losing']);
    assert.equal(root.querySelector('.lv-who')!.hidden, true); assert.equal(root.querySelector('.lv-grid')!.hidden, false, 'a member turns on several groups, on each surface');
    for (const surface of ['lanes', 'profiles']) assert.deepEqual(checked(boxes(surface)), ['false', 'true', 'false'], 'the group chosen is on');
    assert.equal(root.querySelector('.lv-grid-sum')!.textContent, '1 map lane · 1 profile');
    assert.equal(scale.hidden, true, 'one column: no Scale'); assert.equal(root.querySelector('.lv-compare')!.hidden, true, 'nothing locked for a member');
    // Everyone on beside +PnL: Everyone | +PnL, on one scale as every split falls by default since 2026-12-09.
    boxes('profiles')[0]!.click();
    assert.deepEqual(m.writes.at(-1), { split: 'groups', apart: false, laneGroups: ['profitable'] }, 'no Traders written, no kind changed, the map\'s lane as it was');
    assert.deepEqual(checked(boxes('profiles')), ['true', 'true', 'false']); assert.deepEqual(checked(boxes('lanes')), ['false', 'true', 'false']);
    assert.equal(root.querySelector('.lv-grid-sum')!.textContent, '1 map lane · 2 profiles');
    assert.equal(sum(), 'Left: Everyone · Right: +PnL · Curve: Liquidations · Both columns on one dollar scale');
    assert.equal(scale.hidden, false); assert.deepEqual(checked(scales), ['true', 'false']); assert.equal(scales[1]!.textContent, 'Per column');
    scales[1]!.click();
    assert.deepEqual(m.writes.at(-1), { scale: 'own' });
    assert.deepEqual(checked(scales), ['false', 'true']); assert.equal(sum(), 'Left: Everyone · Right: +PnL · Curve: Liquidations');
    scales[0]!.click();
    assert.deepEqual(m.writes.at(-1), { scale: 'one' });
    assert.deepEqual(checked(scales), ['true', 'false']); assert.equal(sum(), 'Left: Everyone · Right: +PnL · Curve: Liquidations · Both columns on one dollar scale');
    // Side by side: each group's liquidations beside its stops (both come on); then each group on its own scale, or one for all.
    sides[1]!.click();
    assert.deepEqual(m.writes.at(-1), { apart: true, liq: true, stops: true });
    assert.deepEqual(checked(sides), ['false', 'true']);
    assert.equal(sum(), 'Everyone | +PnL · Liq | Stops · All columns on one dollar scale');
    assert.equal(scales[1]!.textContent, 'Per group');
    // Everyone off: one group left, its liquidations beside its stops.
    boxes('profiles')[0]!.click();
    assert.deepEqual(m.writes.at(-1), { group: 'profitable', split: 'kinds', apart: false, laneGroups: undefined });
    assert.match(sum(), /^Left: Liquidations · Right: Stops · \+PnL/);
    c.destroy();
    // Without Plus: side by side and the paid groups locked, comparing groups too; a press opens the presentation and writes nothing.
    const v = model(readLiqLevels({ liq: true }), false), locked: unknown[] = [];
    const lc = createLevelsControl(v, { locked: from => { locked.push(from); } }), vroot = lc.root as unknown as FakeElement;
    const [vadded, vapart] = sidesOf(vroot), vcompare = vroot.querySelector('.lv-compare')!;
    assert.ok(vapart!.classList.contains('locked') && !vadded!.classList.contains('locked')); assert.equal(vapart!.querySelector('.lv-lock')!.hidden, false);
    assert.equal(vroot.querySelector('.lv-grid')!.hidden, true, 'one group at a time');
    assert.equal(vcompare.hidden, false); assert.equal(sectionOf(vroot, '[data-scale]')!.hidden, true);
    vapart!.click(); vroot.querySelector('.lv-radio[data-group="profitable"]')!.click(); vroot.querySelector('.lv-radio[data-group="losing"]')!.click(); vcompare.querySelector('.lv-view')!.click();
    assert.equal(locked.length, 4); assert.equal(v.writes.length, 0);
    lc.destroy();
    // The demo's control has no columns to build: no Liquidations and stops, no Scale, no comparing; Traders is one choice.
    const demo = createLevelsControl(model(readLiqLevels({}), true), { locked: () => {}, hideSplit: true }), droot = demo.root as unknown as FakeElement;
    assert.equal(sidesOf(droot).length, 0); assert.equal(scalesOf(droot).length, 0); assert.equal(droot.querySelectorAll('.lv-compare').length, 0);
    assert.equal(droot.querySelector('.lv-who')!.getAttribute('role'), 'radiogroup');
    demo.destroy();
  } finally { done(); }
});

test('the words of a split: its name on the button, its name in the control, each column\'s caption, the take profits\' whose, the summary and the description', () => {
  const kinds = splitPair(readLiqLevels({ liq: true, stops: true, takes: true, group: 'profitable', split: 'kinds' }), true)!;
  const groups = splitPair(readLiqLevels({ liq: true, stops: true, split: 'groups' }), true)!;
  assert.equal(splitName('kinds'), 'Liq | Stops'); assert.equal(splitName('groups'), 'Everyone | +PnL');
  assert.deepEqual(['none', 'kinds', 'groups'].map(s => splitChoiceName(s as 'none')), ['None', 'Liquidations | Stops', 'Everyone | +PnL']);
  assert.deepEqual(subNames(kinds), ['Liquidations', 'Stops']); assert.deepEqual(subNames(groups), ['Everyone', '+PnL']);
  assert.equal(takesOf('profitable'), 'Take profits · +PnL');
  assert.equal(pairSummary(kinds), 'Left: Liquidations · Right: Stops · TP curve on the left · +PnL');
  assert.equal(pairSummary(groups), 'Left: Everyone · Right: +PnL · Curve: Liq + stops');
  assert.equal(pairDescription(groups), 'Left column: All traders. Right column: +PnL traders. Curve: Liquidation and stop levels.');
  assert.match(pairDescription(kinds), /^Left column: Liquidation levels\. Right column: Stop levels\. Take profits shown on the left\. Traders: \+PnL\.$/);
  assert.equal(splitPair({ ...FREE_VIEW, split: 'groups' }, false), null, 'nothing split without Plus');
});

test('the layout asks the same width of the map as the map takes, with a split chosen: split where it fits, one column where it does not', () => {
  const state = { ...initialState(), show: { ...initialState().show, traded: false, profile: true }, liqLevels: readLiqLevels({ liq: true, stops: true, split: 'kinds' }) } as AppState;
  withPlus(() => {
    try {
      const widths = [300, 519, 520, 560, 640, 700, 760, 800, 1000, 1400];
      for (const paneW of widths) {
        setCompactGutters(false, 2000);
        const asked = gutterAt(paneW, state);
        setCompactGutters(paneW < 520, paneW);
        assert.equal(asked, gutter(state) + leftGutter(state), `${paneW}`);
        // Split exactly where the plot keeps the floor with the wider column.
        const plot = paneW - asked;
        if (liqSplitDrawn(state)) assert.ok(plot >= MAP_PLOT_FLOOR, `${paneW}: split keeps the floor (${plot})`);
      }
      setCompactGutters(false, 1400); assert.equal(liqSplitDrawn(state), true, 'a wide desktop: split');
      setCompactGutters(false, 600); assert.equal(liqSplitDrawn(state), false, 'too narrow: one column');
      setCompactGutters(true, 400); assert.equal(liqSplitDrawn(state), false, 'a phone\'s map: never');
    } finally { setCompactGutters(false, 2000); }
  });
  // Without Plus nothing is split, however wide.
  setCompactGutters(false, 1400);
  try { assert.equal(liqSplitDrawn(state), false); } finally { setCompactGutters(false, 2000); }
});

test('the split\'s pieces are where the page draws them: the map\'s split painter, the stripe\'s lanes, the Liq tab\'s halves, the Depth pane\'s note', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'), tab = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8'), depth = fs.readFileSync('src/app/panes/lower-panes.ts', 'utf8');
  assert.match(heat, /const pair = liveSplit\(state\.liqLevels\), drawn = drawnSplit\(state\);\n\s+if \(drawn\) \{ this\.#paintLiqSplit\(ctx, state, pw, ph, drawn\); return; \}/);
  assert.match(heat, /const set: LiqSet = pair\?\.split === 'kinds' \? src\.setOf\(narrowView\(pair\)\) : src;/, 'too narrow: the sum, or everyone\'s');
  assert.match(fs.readFileSync('src/app/liq-stripe.ts', 'utf8'), /splitLanes\(x0, pw, !!takes, sets\.length\)/); assert.match(heat, /this\.#placeLiqCaptions\(ctx, painted\.captions, pw\)/);
  assert.match(heat, /const runs = scaleRuns\(pair\), own = ownScalesOf\(profs\), none: SubScale = \{ maxLevel: 0, maxCum: 0 \};/);
  assert.match(heat, /const scales = scalesOfRuns\(ruled, runs\)\.map\(sc => \(\{ maxLevel: steadyScale\(sc\.maxLevel, 0\), maxCum: sc\.maxCum \}\)\);/);
  // The left column's set: the source's own, or (+PnL | −PnL, 2026-11-27) a set of its own; each column's own take profits there.
  assert.match(heat, /const sets: \(LiqSet \| null\)\[\] = cols\.map\(col => \{ const key = viewKey\(col\); return key === own \? src : key === rightKey \? right : src\.setOf\(col\); \}\);/);
  assert.match(heat, /ownTakes\(pair\) \? \(src\.takesStateOf\(col\) === 'ready' \? src\.takesStandingOf\(col\) : null\)/);
  assert.match(heat, /this\.#paintLiqSub\(ctx, prof, tprofs\[i\] \?\? null, sub, scale, step, price, ph, takeMax\(i\), ownTakes \? 0\.94 : 1, /);
  // The phone draws its own columns (liq-chips.ts `phoneColumns`), as many as its ladder holds (`#fit`), in one painter for two or three.
  assert.match(tab, /const split = phoneSplit\(state\.liqLevels, member\), fit = this\.#fit\(phoneColumns\(state\.liqLevels, member\), split, W - AXIS\);/); assert.match(tab, /#paintColumns\(/);
  // The Depth pane is not split (owner, 2026-11-20): every place that asks what it draws (its series, its button, its Range summary's key) reads
  // its setup's view (depth-setup.ts, 2026-11-26: a second Depth pane has its own), never the left column's set; the first pane's setup is
  // `liveDepthView` of the page's choice, a copy's its own levels; only a split of traders is told in the first pane's tip, by its name.
  const setup = fs.readFileSync('src/app/depth-setup.ts', 'utf8');
  assert.equal((depth.match(/setup\.view\(\)/g) ?? []).length, 3); assert.doesNotMatch(depth, /liveView\(|liveDepthView\(/);
  assert.match(setup, /view: \(\) => liveDepthView\(s\(\)\.liqLevels\),/); assert.doesNotMatch(setup, /liveView\(|effectiveView\(/);
  // The split as chosen (`chosenSplit`), which the tiers' comparison lock never changes for the Depth pane (2026-12-02).
  assert.match(setup, /allUnder: \(\) => \{ const split = chosenSplit\(s\(\)\.liqLevels\)\?\.split \?\? 'none'; return traderSplit\(split\) \? split : null; \},/);
  assert.match(setup, /view: \(\) => plusOn\(\) \? rec\(\)\.levels : FREE_VIEW,\n\s+allUnder: \(\) => null,/);
  assert.match(depth, /const under = this\.setup\.allUnder\(\), split = under \? `\$\{depthUnderSplit\(under\)\} ` : '';/);
});

test('the Depth pane draws every choice as with Split None; under Everyone | +PnL as Everyone, the saved Traders never drawn (owner, 2026-11-20)', () => {
  const KINDS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]] as const;
  for (const [l, st, tk] of KINDS) for (const group of ['all', 'profitable'] as const) for (const split of LIQ_SPLITS) {
    const s = readLiqLevels({ liq: !!l, stops: !!st, takes: !!tk, group, split }), name = `${l}${st}${tk} ${group} ${split}`;
    const inForce = effectiveSplit(s, true), none = { ...s, split: 'none' as const };
    // The one-line rule: Depth(state) = Depth(the same state with Split None), a split of traders (in force) with Traders as Everyone.
    const trader = traderSplit(inForce);
    assert.deepEqual(depthView(s, true), depthView(trader ? { ...none, group: 'all' } : none, true), name);
    assert.deepEqual(depthView(s, true), { liq: !!l, stops: !!st, takes: !!tk, group: trader ? 'all' : group }, name);
    assert.deepEqual(depthView(s, false), FREE_VIEW, `${name}: without Plus the free view`);
  }
  // Liquidations | Stops: Liq + stops of the chosen traders (until 2026-11-20 it drew the left column, liquidations alone).
  assert.equal(curveOf(depthView(readLiqLevels({ liq: true, stops: true, takes: true, group: 'profitable', split: 'kinds' }), true)), 'both');
  // A split kept but not in force (take profits alone under Everyone | +PnL) draws as none: the saved Traders count there.
  assert.deepEqual(depthView(readLiqLevels({ liq: false, stops: false, takes: true, group: 'profitable', split: 'groups' }), true), { liq: false, stops: false, takes: true, group: 'profitable' });
  // The column and the stripe still split: their one series is the left set.
  assert.deepEqual(effectiveView(readLiqLevels({ liq: true, stops: true, split: 'kinds' }), true), { liq: true, stops: false, takes: false, group: 'all' });
});

test('the levels control keeps a split chosen while a kind it needs is off, says what brings it back, and keeps Traders\' groups on (owner, 2026-11-20; the column builder, 2026-12-03)', () => {
  const done = new FakePage().install();
  try {
    const m = model(readLiqLevels({ liq: true, stops: true, takes: false, group: 'profitable', split: 'kinds' }), true);
    const c = createLevelsControl(m, { locked: () => { throw new Error('no lock for a member'); } });
    const root = c.root as unknown as FakeElement, note = root.querySelector('.lv-split-kept')!, sum = (): string => root.querySelector('.lv-sum')!.textContent;
    const row = (part: string): FakeElement => root.querySelectorAll('.lv-row').find(b => b.dataset.part === part)!;
    const sides = sidesOf(root), groups = boxesOf(root), traders = sectionOf(root, '.lv-grid')!;
    assert.equal(note.hidden, true);
    row('stops').click();
    assert.deepEqual(m.writes.at(-1), { stops: false }); assert.equal(m.get().split, 'kinds', 'kept');
    assert.deepEqual(checked(sides), ['false', 'true'], 'side by side shown chosen, as where the map is too narrow');
    assert.equal(note.hidden, false); assert.equal(note.textContent, 'Liquidations | Stops comes back when liquidations and stops are both on.');
    assert.match(sum(), /^Curve: Liquidations · \+PnL$/, 'the live line says what is drawn: one column');
    row('stops').click();
    assert.equal(note.hidden, true); assert.match(sum(), /Left: Liquidations · Right: Stops · \+PnL/, 'on again: split again');
    // Added up, Everyone on beside +PnL, then take profits alone: kept, both groups still on, the note says what brings it back.
    sides[0]!.click();
    assert.deepEqual(m.writes.at(-1), { split: 'none', apart: false });
    groups[0]!.click(); row('takes').click(); row('liq').click(); row('stops').click();
    assert.deepEqual([m.get().liq, m.get().stops, m.get().takes, m.get().split], [false, false, true, 'groups']);
    assert.equal(traders.hidden, false);
    assert.deepEqual(checked(groups), ['true', 'true', 'false'], 'the groups chosen stay on');
    assert.equal(note.textContent, 'Everyone | +PnL comes back when liquidations or stops are on.');
    row('liq').click();
    assert.equal(note.hidden, true, 'liquidations on: split again'); assert.deepEqual(checked(groups), ['true', 'true', 'false']);
    // Side by side under the groups, then stops off: the groups drawn with liquidations alone, and the note says what brings the pairs back.
    sides[1]!.click();
    assert.deepEqual(m.writes.at(-1), { apart: true, liq: true, stops: true });
    assert.match(sum(), /^Everyone \| \+PnL · Liq \| Stops/);
    row('stops').click();
    assert.deepEqual(checked(sides), ['false', 'true'], 'kept');
    assert.equal(note.textContent, 'Liquidations | Stops comes back when liquidations and stops are both on.');
    assert.match(sum(), /^Left: Everyone · Right: \+PnL · Curve: Liquidations/);
    c.destroy();
  } finally { done(); }
});

// Karl, 2026-11-27: with Everyone | +PnL on (his saved choice) the control hid Traders, so −PnL was nowhere on the page: the column's control
// and the first Depth pane's (the same choice) both lacked it. The browser checks had all started from a choice written with no split.
test('Karl 2026-11-27: under Everyone | +PnL the control still offers −PnL; a member turns groups on and off (the column builder); where Traders is one choice a group pressed ends the split, a kept split too', () => {
  // Where Traders is one choice, a member's group ends a split of traders as saved (drawn, or kept while liquidations and stops are off), side
  // by side staying as that group's liquidations beside its stops; Liquidations | Stops stays (Traders is both its columns'); without Plus a
  // held split is not touched.
  assert.deepEqual(pressGroup(readLiqLevels({ liq: true, stops: true, split: 'groups' }), 'losing', true), { change: { group: 'losing', split: 'none', apart: false } });
  assert.deepEqual(pressGroup(readLiqLevels({ liq: false, stops: false, takes: true, group: 'profitable', split: 'groups' }), 'all', true), { change: { group: 'all', split: 'none', apart: false } }, 'a kept split ends too');
  assert.deepEqual(pressGroup(readLiqLevels({ liq: true, stops: true, split: 'groups', apart: true }), 'losing', true), { change: { group: 'losing', split: 'kinds', apart: false } }, 'side by side: that group\'s');
  assert.deepEqual(pressGroup(readLiqLevels({ liq: true, stops: true, split: 'kinds' }), 'losing', true), { change: { group: 'losing' } });
  assert.deepEqual(pressGroup(readLiqLevels({ liq: true, stops: true, split: 'groups' }), 'all', false), { change: { group: 'all' } }, 'without Plus the held split stays');
  const done = new FakePage().install();
  try {
    const m = model(readLiqLevels({ liq: true, stops: true, takes: false, group: 'all', split: 'groups' }), true);
    const c = createLevelsControl(m, { locked: () => { throw new Error('no lock for a member'); } });
    const root = c.root as unknown as FakeElement, groups = boxesOf(root), flash = root.querySelector('.lv-flash')!;
    assert.equal(sectionOf(root, '.lv-grid')!.hidden, false, 'Traders shown under the split');
    assert.deepEqual(groups.map(r => r.dataset.group), ['all', 'profitable', 'losing']);
    assert.deepEqual(checked(groups), ['true', 'true', 'false'], 'each column\'s group on');
    groups[2]!.click();
    assert.deepEqual(m.writes.at(-1), { split: 'cohorts', apart: false, laneGroups: ['all', 'profitable'] }, '−PnL on: all three, the map\'s lanes as they were');
    groups[0]!.click(); groups[1]!.click();
    assert.deepEqual(m.writes.slice(-2), [{ split: 'pnl', apart: false, laneGroups: ['all', 'profitable'] }, { group: 'losing', split: 'none', apart: false, laneGroups: ['all', 'profitable'] }], 'then +PnL | −PnL, then −PnL alone');
    assert.deepEqual(checked(groups), ['false', 'false', 'true']);
    m.set({ laneGroups: [] }); assert.equal(groups[2]!.getAttribute('aria-disabled'), 'true', 'the lanes off: the last box');
    const writes = m.writes.length;
    groups[2]!.click();
    assert.equal(m.writes.length, writes, 'the last group stays on'); assert.equal(flash.hidden, false); assert.equal(flash.textContent, 'One group stays on.');
    assert.match(root.querySelector('.lv-sum')!.textContent, /−PnL$/);
    assert.equal(effectiveSplit(m.get(), true), 'none'); assert.equal(depthView(m.get(), true).group, 'losing', 'the Depth pane draws −PnL');
    c.destroy();
    // A kept split (take profits alone under Everyone | +PnL) shows its groups on; −PnL turned on joins them, and liquidations come on to draw them.
    const k = model(readLiqLevels({ liq: false, stops: false, takes: true, group: 'profitable', split: 'groups' }), true);
    const kc = createLevelsControl(k, { locked: () => {} }), kgroups = boxesOf(kc.root as unknown as FakeElement);
    assert.deepEqual(checked(kgroups), ['true', 'true', 'false']);
    kgroups[2]!.click();
    assert.deepEqual(k.writes.at(-1), { split: 'cohorts', apart: false, laneGroups: ['all', 'profitable'], liq: true });
    assert.equal(effectiveSplit(k.get(), true), 'cohorts');
    kc.destroy();
    // Under the tiers' comparison lock Traders is one choice: a group pressed ends the kept split, so liquidations switched on again draw that
    // group, not everyone.
    const l = model(readLiqLevels({ liq: false, stops: false, takes: true, group: 'profitable', split: 'groups' }), true, true);
    const lc = createLevelsControl(l, { locked: () => {} }), lroot = lc.root as unknown as FakeElement;
    assert.equal(lroot.querySelector('.lv-who')!.getAttribute('role'), 'radiogroup');
    assert.deepEqual(checked(groupsOf(lroot)), ['true', 'false', 'false'], 'the kept split drawn as its left group');
    lroot.querySelector('.lv-radio[data-group="losing"]')!.click();
    assert.deepEqual(l.writes.at(-1), { group: 'losing', split: 'none', apart: false });
    l.set({ liq: true });
    assert.equal(effectiveSplit(l.get(), true), 'none'); assert.equal(depthView(l.get(), true).group, 'losing');
    lc.destroy();
  } finally { done(); }
});

// Sol's review of Split (2026-11-19): five P2s; the code before the fixes failed each.
test('Sol 1 (P2): a move across the split column\'s divider at one height redraws the overlay: Mirror follows the sub-column, and so does the hover key', () => {
  assert.equal(subAt(400, 400, SPLIT_COLUMN_W), 0); assert.equal(subAt(499, 400, SPLIT_COLUMN_W), 0); assert.equal(subAt(500, 400, SPLIT_COLUMN_W), 1, 'from the divider on: the right');
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  // The columns the column draws this frame (2026-12-03: under side by side the groups added up where every column has no room).
  assert.match(heat, /const drawnCols = profile\?\.column === 'liq' && profile\.x !== undefined \? drawnSplit\(state\)\?\.cols\.length \?\? 0 : 0;\s+const side = drawnCols > 0 \? `,\$\{subIndexAt\(profile!\.x!, pw, liqColumnW\(state\), drawnCols\)\}` : '';/);
  assert.match(heat, /\$\{profile \? `\$\{profile\.column\},\$\{profile\.y\}\$\{side\}\$\{on\}` : ''\}/, 'the side is part of the key, and so is the circle pointed at');
  assert.match(heat, /const circle = this\.#takeCircleAt\(\), on = circle \? `,\$\{circle\.mark\.side\}\$\{circle\.mark\.band\}` : '';/, 'a move onto a circle of the take profits\' curve or off it, at one height, redraws too');
  assert.match(heat, /at = hv\?\.x !== undefined \? subIndexAt\(hv\.x, x0, W, n\) : 0/, 'and Mirror reads the same side');
});

test('Sol 4 (P2): a column too narrow to split draws what the split falls back to (Liq | Stops: the two added up), never liquidations alone', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /    const pair = liveSplit\(state\.liqLevels\), drawn = drawnSplit\(state\);\n    if \(drawn\) \{/);
});

test('Sol 5 (P2): an empty stops lane gives no reading: the liquidations\' lane answers only inside itself', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /const on = \(l: \{ lane: Lane \}\): boolean => x >= l\.lane\.x0 && x < l\.lane\.x1/);
});

test('the seam beside a column too narrow to split weighs what the column draws (Liq | Stops: the two added up); beside a drawn split, the left set', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /  #paintSeam\(ctx: CanvasRenderingContext2D, state: AppState, pw: number, ph: number\): void \{\n    const hv = this\.#profileHover, src: LiqSet = this\.#liqDrawnSet \?\? this\.hub\.liqLevels,/);
  assert.match(heat, /const set: LiqSet = pair\?\.split === 'kinds' \? src\.setOf\(narrowView\(pair\)\) : src;\n    this\.#liqDrawnSet = set;/, 'the unsplit column keeps what it drew');
  assert.match(heat, /  #paintLiqSplit\(ctx: CanvasRenderingContext2D[^\n]*\n[^\n]*\n[^\n]*\n    this\.#liqDrawnSet = null;/, 'a drawn split keeps none: the seam weighs the left set');
});

test('the finger\'s two boxes on the phone\'s split ladder are placed together: Sol\'s case, a sweep of heights, sizes and fingers, side by side where there is room', () => {
  const on = (at: BoxAt, s: BoxSize, W: number, H: number): boolean => at.x >= 2 && at.y >= 2 && at.x + s.w <= W - 2 && at.y + s.h <= H - 2;
  const apart = (p: BoxAt, ps: BoxSize, q: BoxAt, qs: BoxSize): boolean => p.y + ps.h <= q.y || q.y + qs.h <= p.y || p.x + ps.w <= q.x || q.x + qs.w <= p.x;
  // Sol: a 480 px ladder, a finger at 241, two 120 px boxes. Placed one at a time they took 107-227 and 2-122.
  const two: [BoxSize, BoxSize] = [{ w: 230, h: 120 }, { w: 230, h: 120 }];
  const [a, b] = placeProbeBoxes(two, 241, 330, 480);
  assert.ok(a && b && on(a, two[0], 330, 480) && on(b, two[1], 330, 480) && apart(a, two[0], b, two[1]), JSON.stringify([a, b]));
  // Every finger, on ladders 480 to 844 px high, boxes 64 to 176 px high (both fitting the ladder together), on a phone's 330 px ladder.
  for (const H of [480, 560, 640, 760, 844]) for (const [ha, hb] of [[64, 64], [120, 120], [152, 152], [176, 120], [88, 176]] as const) for (let y = 0; y <= H; y += 3) {
    const s: [BoxSize, BoxSize] = [{ w: 222, h: ha }, { w: 234, h: hb }];
    const [p, q] = placeProbeBoxes(s, y, 330, H);
    assert.ok(p && q && on(p, s[0], 330, H) && on(q, s[1], 330, H), `${H} px, ${ha}/${hb}, finger ${y}: on the ladder ${JSON.stringify([p, q])}`);
    assert.ok(apart(p, s[0], q, s[1]), `${H} px, ${ha}/${hb}, finger ${y}: apart ${JSON.stringify([p, q])}`);
    assert.ok(p.x < q.x, 'the left half\'s from the left, the right half\'s to the right');
  }
  // Where the ladder has room for both side by side: beside each other, on the far side of the line, clear of it.
  const [l, r] = placeProbeBoxes(two, 100, 700, 480);
  assert.ok(l && r && l.y === r.y && l.y === 114 && l.x + 230 <= r.x, JSON.stringify([l, r]));
  // One box alone: from its own half's edge, on the far side of the line.
  assert.deepEqual(placeProbeBoxes([null, two[1]], 300, 330, 480), [null, { x: 330 - 8 - 230, y: 300 - 14 - 120 }]);
  assert.deepEqual(placeProbeBoxes([two[0], null], 100, 330, 480), [{ x: 8, y: 114 }, null]);
});

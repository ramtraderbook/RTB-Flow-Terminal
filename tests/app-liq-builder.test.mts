// The Plus column builder (Karl, 2026-12-03: "separate out stop losses and liquidations by each group. So by overall, by plus P&L and by minus
// P&L, and possibly other configurations ... full flexibility for plus"): any set of groups side by side (Everyone | −PnL added), each group's
// liquidations beside its stops (`apart`), and the scale the columns share. One saved encoding per drawn form, the presses that write it, what
// the comparison lock draws, which columns share a scale, and the widths the column falls back through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIQ_GROUPS, LIQ_SPLITS, readLiqLevels, splitGroups, traderSplit, traderSplitOf, type LiqGroup, type LiqLevelSettings, type TraderSplit } from '../src/app/liq-url.ts';
import { effectiveView, liveAsk, lockedChoice, narrowView, pairApart, pairKey, sharedScale, shownGroups, sideBySide, splitPair, viewKey, type LiqChoice, type LiqPair, type LiqView } from '../src/app/liq-view.ts';
import { pressCell, pressGroup, pressScale, pressSide, pressSplit } from '../src/app/levels-control.ts';
import { SPLIT_COLUMN_W, SPLIT_SUB_W, liqColumnWidth, scaleRuns, scalesOfRuns, splitScales, splitScalesOf, splitWidth, stripePlan } from '../src/app/liq-split.ts';
import { narrowFor, pairDescription, pairName, pairSummary, splitChoiceName, splitName } from '../src/app/liq-words.ts';
import { setPlusTiersForTests } from '../src/app/plus/config.ts';

const read = (s: Record<string, unknown> = {}): LiqLevelSettings => readLiqLevels({ liq: true, stops: true, takes: false, ...s });
type Press = { change: Partial<LiqLevelSettings> } | string;
/** A press written through the store's own reading (store.ts runs every patch through `readLiqLevels`). */
const apply = (s: LiqLevelSettings, r: Press): LiqLevelSettings => { assert.equal(typeof r, 'object', `a change, not ${String(r)}`); return readLiqLevels({ ...s, ...(r as { change: object }).change }); };
/** A column as group:kind (both: liquidations and stops added up), take profits marked with +tp. */
const colName = (c: LiqView): string => `${c.group}:${c.liq && c.stops ? 'both' : c.liq ? 'liq' : c.stops ? 'stops' : 'takes'}${c.takes ? '+tp' : ''}`;
/** A group's Profiles box pressed. */
const toggleGroup = (s: LiqLevelSettings, g: LiqGroup): Press => pressCell(s, 'profiles', g);
const drawn = (s: LiqChoice): string[] => { const p = splitPair(s, true); return p ? p.cols.map(colName) : [colName(effectiveView(s, true))]; };
/** The seven sets of groups with at least one, in `LIQ_GROUPS`' order. */
const SETS: LiqGroup[][] = [1, 2, 3, 4, 5, 6, 7].map(bits => LIQ_GROUPS.filter((_, i) => bits & (1 << i)));

test('saved: Everyone | −PnL is a split of traders; side by side and the scale are read back, and a save from before them reads as added up on each split\'s own scale', () => {
  assert.deepEqual(LIQ_SPLITS, ['none', 'kinds', 'groups', 'pnl', 'cohorts', 'groupsLosing']);
  assert.equal(traderSplit('groupsLosing'), true);
  const old = readLiqLevels({ liq: true, stops: true, split: 'groups' });
  assert.equal(old.apart, false); assert.equal(old.scale, 'auto');
  const s = read({ split: 'groupsLosing', apart: true, scale: 'own' });
  assert.deepEqual([s.split, s.apart, s.scale], ['groupsLosing', true, 'own']);
  // Anything else reads as the defaults; the free view (a malformed choice) keeps neither.
  assert.deepEqual([read({ apart: 'yes', scale: 'big' }).apart, read({ apart: 1, scale: 2 }).scale], [false, 'auto']);
  const free = readLiqLevels({ liq: 'x', apart: true, scale: 'one' });
  assert.deepEqual([free.apart, free.scale], [false, 'auto']);
  assert.deepEqual([readLiqLevels(undefined).apart, readLiqLevels(undefined).scale], [false, 'auto']);
});

test('every set of two or three groups has one split of traders, its groups left to right in the groups\' order, any order of asking', () => {
  for (const split of ['groups', 'pnl', 'cohorts', 'groupsLosing'] as TraderSplit[]) {
    assert.equal(traderSplitOf(splitGroups(split)), split);
    assert.equal(traderSplitOf([...splitGroups(split)].reverse()), split, 'any order');
  }
  assert.deepEqual(splitGroups('groupsLosing'), ['all', 'losing']);
  for (const one of LIQ_GROUPS) assert.equal(traderSplitOf([one]), null);
  assert.equal(traderSplitOf([]), null);
});

test('the encoding table: each set of groups, added up or side by side, is reached by pressing groups and draws its columns group by group', () => {
  for (const set of SETS) for (const side of [false, true]) {
    // From everyone's liquidations and stops added up: each group of the set turned on (and everyone off where the set lacks it), then side by side.
    let s = read({ group: 'all', split: 'none' });
    for (const g of set) if (!shownGroups(s).includes(g)) s = apply(s, toggleGroup(s, g));
    if (!set.includes('all')) s = apply(s, toggleGroup(s, 'all'));
    if (side) s = apply(s, pressSide(s, true, true));
    assert.deepEqual(shownGroups(s), set, `the groups shown: ${set}`);
    assert.equal(sideBySide(s), side);
    const split = traderSplitOf(set);
    if (!split) {
      // One group: none, or its liquidations beside its stops; never side by side saved.
      assert.deepEqual([s.split, s.group, s.apart], [side ? 'kinds' : 'none', set[0], false]);
      assert.deepEqual(drawn(s), side ? [`${set[0]}:liq`, `${set[0]}:stops`] : [`${set[0]}:both`]);
    } else {
      assert.deepEqual([s.split, s.apart], [split, side]);
      assert.deepEqual(drawn(s), side ? set.flatMap(g => [`${g}:liq`, `${g}:stops`]) : set.map(g => `${g}:both`), `${split} ${side ? 'side by side' : 'added up'}`);
    }
  }
});

test('turning groups on and off: the last one stays, one group left keeps side by side as its own liquidations beside its stops, and the saved group is written for one group only', () => {
  const one = read({ group: 'profitable', split: 'kinds' });
  assert.equal(pressCell({ ...one, laneGroups: [] }, 'profiles', 'profitable'), 'last', 'the last group stays on');
  const two = apply(one, toggleGroup(one, 'losing'));
  assert.deepEqual([two.split, two.apart, two.group], ['pnl', true, 'profitable'], 'Liq | Stops of one group becomes each group\'s');
  const back = apply(two, toggleGroup(two, 'profitable'));
  assert.deepEqual([back.split, back.apart, back.group], ['kinds', false, 'losing'], 'one group left: its own Liq | Stops, the group written');
  const three = apply(two, toggleGroup(two, 'all'));
  assert.deepEqual([three.split, three.apart], ['cohorts', true]);
  const off = apply(three, toggleGroup(three, 'profitable'));
  assert.deepEqual([off.split, off.apart], ['groupsLosing', true], 'Everyone | −PnL');
  // Take profits alone: several groups need liquidations or stops, so liquidations come on.
  const tps = readLiqLevels({ liq: false, stops: false, takes: true, group: 'all' });
  const tpTwo = apply(tps, toggleGroup(tps, 'profitable'));
  assert.deepEqual([tpTwo.split, tpTwo.liq, tpTwo.takes], ['groups', true, true]);
});

test('side by side and the scale: one press each, written where they count, and the Plus panel without a membership', () => {
  const groups = read({ split: 'groups', liq: true, stops: false });
  const on = apply(groups, pressSide(groups, true, true));
  assert.deepEqual([on.apart, on.liq, on.stops, on.split], [true, true, true, 'groups'], 'both kinds come on');
  assert.equal(apply(on, pressSide(on, false, true)).apart, false);
  const single = read({ split: 'none', group: 'losing' });
  const kinds = apply(single, pressSide(single, true, true));
  assert.deepEqual([kinds.split, kinds.apart], ['kinds', false]);
  assert.equal(apply(kinds, pressSide(kinds, false, true)).split, 'none');
  assert.equal(pressSide(single, true, false), 'plus');
  assert.equal(apply(groups, pressScale('one', true)).scale, 'one');
  assert.equal(pressScale('own', false), 'plus');
  // None or Liquidations | Stops chosen writes side by side off; a split of traders keeps it.
  const apart = read({ split: 'cohorts', apart: true });
  assert.equal(apply(apart, pressSplit(apart, 'kinds', true)).apart, false);
  assert.equal(apply(apart, pressSplit(apart, 'none', true)).apart, false);
  assert.equal(apply(apart, pressSplit(apart, 'pnl', true)).apart, true);
});

test('one choice of Traders (the comparison lock, a visitor, a phone\'s group cell): a group ends a split of traders, side by side kept as that group\'s Liq | Stops', () => {
  const apart = read({ split: 'groupsLosing', apart: true });
  assert.deepEqual(apply(apart, pressGroup(apart, 'losing', true)), { ...apart, group: 'losing', split: 'kinds', apart: false });
  const added = read({ split: 'groupsLosing' });
  assert.deepEqual([apply(added, pressGroup(added, 'losing', true)).split], ['none']);
});

test('the comparison lock draws a saved split of traders as its left group: under side by side that group\'s liquidations beside its stops (free), its scale kept', () => {
  for (const split of ['groups', 'pnl', 'cohorts', 'groupsLosing'] as TraderSplit[]) {
    const left = split === 'pnl' ? 'profitable' : 'all';
    assert.deepEqual(lockedChoice(read({ split, apart: true, scale: 'own' }), true), { liq: true, stops: true, takes: false, group: left, split: 'kinds', scale: 'own' });
    assert.deepEqual(lockedChoice(read({ split }), true), { liq: true, stops: true, takes: false, group: left, split: 'none', scale: 'auto' });
    // Side by side counts only with both kinds on.
    assert.equal(lockedChoice(read({ split, apart: true, stops: false }), true).split, 'none');
  }
  const s = read({ split: 'cohorts', apart: true });
  assert.equal(lockedChoice(s, false), s, 'unlocked: as it is');
});

test('the columns under side by side: take profits with each group\'s liquidations where the groups are split by their PnL, with everyone\'s alone beside one part of everyone; never with stops', () => {
  const cols = (s: Record<string, unknown>): string[] => splitPair(read({ takes: true, apart: true, ...s }), true)!.cols.map(colName);
  assert.deepEqual(cols({ split: 'groups' }), ['all:liq+tp', 'all:stops', 'profitable:liq', 'profitable:stops']);
  assert.deepEqual(cols({ split: 'groupsLosing' }), ['all:liq+tp', 'all:stops', 'losing:liq', 'losing:stops']);
  assert.deepEqual(cols({ split: 'pnl' }), ['profitable:liq+tp', 'profitable:stops', 'losing:liq+tp', 'losing:stops']);
  assert.deepEqual(cols({ split: 'cohorts' }), ['all:liq+tp', 'all:stops', 'profitable:liq+tp', 'profitable:stops', 'losing:liq+tp', 'losing:stops']);
  // The groups added up (`whole`): the split as without side by side; side by side needs both kinds on.
  const p = splitPair(read({ takes: true, apart: true, split: 'pnl' }), true)!;
  assert.equal(pairApart(p), true);
  assert.deepEqual(p.whole, splitPair(read({ takes: true, split: 'pnl' }), true));
  assert.equal(pairApart(splitPair(read({ apart: true, split: 'pnl', stops: false }), true)!), false);
  assert.equal(splitPair(read({ apart: true, split: 'kinds' }), true)!.whole, undefined, 'side by side counts under a split of traders only');
});

test('what is drawn as one series and the keys: everyone\'s with every kind on; the forms from before keep their objects and keys', () => {
  for (const split of ['groups', 'pnl', 'cohorts', 'groupsLosing'] as TraderSplit[]) {
    const s = read({ split, apart: true, takes: true }), p = splitPair(s, true)!;
    assert.deepEqual(narrowView(p), { liq: true, stops: true, takes: true, group: 'all' });
    assert.deepEqual(effectiveView(s, true), { liq: true, stops: true, takes: true, group: 'all' });
    assert.notEqual(pairKey(p), pairKey(p.whole!), 'side by side draws again');
  }
  const groups = splitPair(read({ split: 'groups' }), true)!;
  assert.deepEqual(Object.keys(groups), ['split', 'cols', 'left', 'right'], 'no scale or whole on a form from before');
  assert.equal(pairKey(groups), 'groups|110|all|110|profitable');
  assert.equal(pairKey(splitPair(read({ split: 'groups', scale: 'one' }), true)), 'groups|110|all|110|profitable|one', 'the scale chosen is in the key');
});

test('the scale: chosen, else each split\'s own rule; under side by side each group\'s liquidations and stops share one where the groups are each on their own', () => {
  const pair = (s: Record<string, unknown>): LiqPair => splitPair(read(s), true)!;
  // One scale for every split unless each its own was chosen (Karl, 2026-12-09: everyone beside one part of everyone too).
  assert.deepEqual(['kinds', 'groups', 'groupsLosing', 'pnl', 'cohorts'].map(split => sharedScale(pair({ split }))), [true, true, true, true, true]);
  assert.equal(sharedScale(pair({ split: 'groups', scale: 'one' })), true);
  assert.equal(sharedScale(pair({ split: 'pnl', scale: 'own' })), false);
  assert.deepEqual(scaleRuns(pair({ split: 'cohorts' })), [[0, 1, 2]]);
  assert.deepEqual(scaleRuns(pair({ split: 'cohorts', scale: 'own' })), [[0], [1], [2]]);
  assert.deepEqual(scaleRuns(pair({ split: 'groups', apart: true })), [[0, 1, 2, 3]], 'one scale by default');
  assert.deepEqual(scaleRuns(pair({ split: 'groups', apart: true, scale: 'own' })), [[0, 1], [2, 3]], 'each group its own, its kinds on one');
  assert.deepEqual(scaleRuns(pair({ split: 'pnl', apart: true })), [[0, 1, 2, 3]]);
  assert.deepEqual(scaleRuns(pair({ split: 'cohorts', apart: true, scale: 'own' })), [[0, 1], [2, 3], [4, 5]]);
  const own = [{ maxLevel: 4, maxCum: 40 }, { maxLevel: 2, maxCum: 10 }, { maxLevel: 0, maxCum: 0 }, { maxLevel: 8, maxCum: 5 }];
  assert.deepEqual(scalesOfRuns(own, [[0, 1], [2, 3]]), [{ maxLevel: 4, maxCum: 40 }, { maxLevel: 4, maxCum: 40 }, { maxLevel: 8, maxCum: 5 }, { maxLevel: 8, maxCum: 5 }]);
  // The two-column and three-column rules from before, unchanged.
  for (const shared of [true, false]) {
    assert.deepEqual(splitScalesOf(own.slice(0, 2), shared), splitScales(own[0]!, own[1]!, shared));
    assert.deepEqual(splitScalesOf(own.slice(0, 3), shared), shared ? Array(3).fill({ maxLevel: 4, maxCum: 40 }) : [{ maxLevel: 4, maxCum: 40 }, { maxLevel: 2, maxCum: 10 }, { maxLevel: 1, maxCum: 1 }]);
  }
});

test('the column\'s widths: every column side by side where the plot keeps its floor, else the groups added up, else one series', () => {
  const p = splitPair(read({ split: 'cohorts', apart: true }), true)!;
  assert.deepEqual([splitWidth(p), splitWidth(p.whole!)], [6 * SPLIT_SUB_W, 3 * SPLIT_SUB_W]);
  const width = (plotUnsplit: number): number => liqColumnWidth({ shown: true, compact: false, column: 128, split: [splitWidth(p), splitWidth(p.whole!)], plotUnsplit, floor: 360 });
  assert.equal(width(360 + 600 - 128), 600);
  assert.equal(width(360 + 600 - 128 - 1), 300, 'one px short of every column: the groups added up');
  assert.equal(width(360 + 300 - 128 - 1), 128, 'and short of those: the column as one');
  // The forms from before: a width, or true for two.
  assert.equal(liqColumnWidth({ shown: true, compact: false, column: 128, split: true, plotUnsplit: 2000, floor: 360 }), SPLIT_COLUMN_W);
  assert.equal(liqColumnWidth({ shown: true, compact: false, column: 128, split: 300, plotUnsplit: 2000, floor: 360 }), 300);
});

test('the stripe draws the groups added up under side by side where six or four lanes have no room: a lane a group', () => {
  const lanes = (split: TraderSplit): number => stripePlan(splitPair(read({ split, apart: true }), true), 100).lanes.length;
  assert.deepEqual((['groups', 'groupsLosing', 'pnl', 'cohorts'] as TraderSplit[]).map(lanes), [2, 2, 2, 3]);
});

test('what is asked for under side by side: the right column is the stripe\'s (the groups added up), and every column drawn or fallen back to is asked once; a visitor under the tiers asks for what the lock draws', () => {
  const s = read({ split: 'pnl', apart: true, takes: true }), p = splitPair(s, true)!;
  try {
    // Nothing locked (the tiers off, the page before the launch; under the tiers a pass of level 10 locks nothing either): the split as chosen.
    setPlusTiersForTests(false);
    const ask = liveAsk(s);
    assert.deepEqual(ask.view, { liq: true, stops: true, takes: true, group: 'all' });
    assert.deepEqual(ask.right, p.whole!.right);
    const keys = [ask.view, ask.right!, ...ask.also].map(viewKey);
    assert.equal(new Set(keys).size, keys.length, 'none twice');
    for (const col of [...p.cols, ...p.whole!.cols]) assert.ok(keys.includes(viewKey(col)), colName(col));
    // A form from before asks as it did.
    const groups = read({ split: 'groups' }), g = splitPair(groups, true)!;
    assert.deepEqual(liveAsk(groups), { view: g.left, right: g.right, also: [], warm: [] });
    // A visitor under the tiers (no pass): the comparison is locked, so the +PnL traders' liquidations beside their stops (free) are drawn
    // and asked for, and no other group's (the launch rehearsal of 2026-12-04 found this test written for the tiers off only).
    setPlusTiersForTests(true);
    const shut = liveAsk(s), q = splitPair(lockedChoice(s, true), true)!;
    assert.deepEqual(q.cols.map(colName), ['profitable:liq+tp', 'profitable:stops']);
    assert.deepEqual(shut.view, q.left);
    assert.deepEqual(shut.right, q.right);
    assert.deepEqual(shut.also, []);
  } finally {
    setPlusTiersForTests(null);
  }
});

test('the words: Everyone | −PnL named from the groups\' names, side by side said, and what a column without room for it draws', () => {
  assert.equal(splitName('groupsLosing'), 'Everyone | −PnL');
  assert.equal(splitChoiceName('groupsLosing'), 'Everyone | −PnL');
  const p = splitPair(read({ split: 'groups', apart: true, takes: true }), true)!;
  assert.equal(pairName(p), 'Everyone | +PnL · Liq | Stops');
  assert.equal(pairName(p.whole!), 'Everyone | +PnL');
  assert.match(pairSummary(p), /^Everyone \| \+PnL · Liq \| Stops · TP curve on the left$/);
  assert.match(pairDescription(p), /Each group: liquidations beside stops\./);
  assert.equal(narrowFor(p, p.whole!), 'Too narrow to split: Everyone | +PnL · Liq + stops');
  assert.equal(narrowFor(p), 'Too narrow to split: Everyone');
});

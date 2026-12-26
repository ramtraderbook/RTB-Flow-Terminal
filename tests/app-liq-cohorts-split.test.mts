// Everyone | +PnL | −PnL (Karl, 2026-11-27: "everyone and the profitable cohort and the not profitable cohort"): the liquidation column in
// three, in the map's column only (300 px where the plot keeps its floor), on one dollar scale (the two parts add up to everyone's bars), each
// column with its own take profits. The stripe draws a lane a group since 2026-12-07; the Liq tab draws its one series, everyone's, as beside a column too narrow to split; so does
// the Depth pane. The two-column splits are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LiqLevelsSource, leftSet, type LiqStanding } from '../src/app/liq-levels.ts';
import type { LiqAnswer } from '../src/app/liq-history.ts';
import { plusUrls, readLiqLevels, splitFor, traderSplit, type LiqGroup, type LiqLevelSettings } from '../src/app/liq-url.ts';
import { depthView, effectiveView, laneChoice, liveAsk, lockedChoice, narrowView, ownTakes, pairColumns, pairKey, sharedScale, splitPair, viewKey } from '../src/app/liq-view.ts';
import { columnTitles, depthUnderSplit, narrowFor, oneScaleWords, pairDescription, pairSummary, shortKindName, splitChoiceName, splitName, splitTip } from '../src/app/liq-words.ts';
import { COMPACT_LANE_W, SPLIT_COLUMN_W, liqColumnWidth, ownScalesOf, splitFits, splitHeadsOf, splitLanes, splitScalesOf, splitWidth, stripePlan, subColumns, subColumnsOf, subIndexAt } from '../src/app/liq-split.ts';
import { MAP_PLOT_FLOOR } from '../src/app/layouts/dock-model.ts';
import { PRESETS, createLevelsControl, gridSummary, groupsOn, presetOn, pressCell, pressGroup, pressPreset, pressSplit, pressSurface, type LevelsModel } from '../src/app/levels-control.ts';
import { BTC } from '../src/shared/coins.ts';
import { FakeElement, FakePage } from './fake-dom.mts';
import { setPlusTiersForTests } from '../src/app/plus/config.ts';

// The page as before the tiers (Plus free, no comparison lock): the lock under the tiers, on since the launch, is plus-tiers.test.mts.
setPlusTiersForTests(false);

const cohorts = (s: Record<string, unknown> = {}): LiqLevelSettings => readLiqLevels({ liq: true, stops: true, takes: false, split: 'cohorts', ...s });

test('Everyone | +PnL | −PnL is a fifth split, a split of traders, drawn where liquidations or stops are on', () => {
  assert.equal(readLiqLevels({ liq: true, split: 'cohorts' }).split, 'cohorts');
  assert.equal(traderSplit('cohorts'), true);
  assert.equal(splitFor('cohorts', { liq: false, stops: true }), 'cohorts'); assert.equal(splitFor('cohorts', { liq: false, stops: false }), 'none');
});

test('its three columns: everyone, the +PnL traders, everyone else; the map\'s column alone; one dollar scale; each with its own take profits', () => {
  const pair = splitPair(cohorts({ takes: true }), true)!;
  const of = (group: string): unknown => ({ liq: true, stops: true, takes: true, group });
  assert.deepEqual(pair, { split: 'cohorts', cols: [of('all'), of('profitable'), of('losing')], left: of('all'), right: of('losing') });
  assert.deepEqual(pairColumns(pair).map(v => v.group), ['all', 'profitable', 'losing']);
  assert.equal(ownTakes(pair), true); assert.equal(sharedScale(pair), true);
  assert.notEqual(pairKey(pair), pairKey(splitPair(cohorts({ takes: true, liq: false }), true)), 'a key of its own for other kinds');
  // The two-column splits are drawn on the stripe and the Liq tab too.
  for (const split of ['kinds', 'groups', 'pnl'] as const) {
    const two = splitPair(readLiqLevels({ liq: true, stops: true, split }), true)!;
    assert.equal(two.cols.length, 2); assert.equal(pairColumns(two).length, 2);
  }
});

test('one series under it is everyone\'s: the source\'s view (its left column), what a narrow column draws, the Depth pane; the source\'s right column is everyone else\'s', () => {
  const s = cohorts({ takes: true, group: 'profitable' }), pair = splitPair(s, true)!, everyone = { liq: true, stops: true, takes: true, group: 'all' };
  assert.deepEqual(effectiveView(s, true), everyone); assert.deepEqual(narrowView(pair), everyone); assert.deepEqual(depthView(s, true), everyone);
  assert.deepEqual(liveAsk(s), { view: everyone, right: { ...everyone, group: 'losing' }, also: [{ ...everyone, group: 'profitable' }], warm: [] }, 'the right column is the source\'s: its files are every column\'s; the middle one counts too');
});

test('its words: named from the group names, a name over each column, what all three share, what it falls back to', () => {
  const pair = splitPair(cohorts({ takes: true }), true)!;
  assert.equal(splitName('cohorts'), 'Everyone | +PnL | −PnL'); assert.equal(splitChoiceName('cohorts'), 'Everyone | +PnL | −PnL');
  assert.equal(pairSummary(pair), 'Everyone | +PnL | −PnL · Curve: Liq + stops · TP curve');
  assert.equal(pairDescription(pair), 'Traders: Everyone | +PnL | −PnL. Curve: Liquidation and stop levels. Take profits shown.');
  // The titles over the columns on the map's tools' row (2026-12-03), read from each column's view: whose where they differ by traders, what
  // where they differ by kind, both where both differ; a kind's short name where the full one has no room.
  assert.deepEqual(columnTitles(pairColumns(pair)), ['Everyone', '+PnL', '−PnL']);
  const kinds = splitPair(readLiqLevels({ liq: true, stops: true, split: 'kinds' }), true)!;
  assert.deepEqual(columnTitles(pairColumns(kinds)), ['Liquidations', 'Stops']); assert.deepEqual(columnTitles(pairColumns(kinds), true), ['Liq', 'Stops']);
  assert.equal(shortKindName('both'), 'Liq + stops');
  const grid = [{ liq: true, stops: false, group: 'profitable' }, { liq: false, stops: true, group: 'profitable' }, { liq: true, stops: false, group: 'losing' }] as const;
  assert.deepEqual(columnTitles(grid), ['+PnL · Liquidations', '+PnL · Stops', '−PnL · Liquidations']);
  assert.deepEqual(columnTitles(grid, true), ['+PnL · Liq', '+PnL · Stops', '−PnL · Liq']);
  // The settings button's tip, a line each: what the split draws, its one scale, how the take profits are drawn, what a press does.
  assert.equal(splitTip(pair, false, sharedScale(pair)), 'Traders: Everyone | +PnL | −PnL. Curve: Liquidation and stop levels.\nAll three columns on one dollar scale\nTake profits are dashed, on a scale of their own.\nPress to choose what the levels show.');
  assert.equal(splitTip(pair, false, true, true).split('\n')[2], 'Take profits are dashed, on the same scale as the levels.', 'chosen together, they say so');
  assert.equal(splitTip(splitPair(cohorts(), true)!, true, true), 'Traders: Everyone | +PnL | −PnL. Curve: Liquidation and stop levels.\nAll three columns on one scale\nPress to choose what the levels show.');
  const groups = splitPair(readLiqLevels({ liq: true, stops: true, split: 'groups', scale: 'own' }), true)!;
  assert.equal(sharedScale(groups), false);
  assert.equal(splitTip(groups, false, sharedScale(groups)), `${pairDescription(groups)}\nPress to choose what the levels show.`, 'each on its own scale: nothing said of one');
  assert.equal(oneScaleWords(2, false), 'Both columns on one dollar scale'); assert.equal(oneScaleWords(2, true), 'Both columns on one scale');
  assert.equal(narrowFor(pair), 'Too narrow to split: Everyone');
  assert.equal(depthUnderSplit('cohorts'), 'Under Everyone | +PnL | −PnL the Depth pane draws everyone\'s levels.');
});

test('its room: 300 px where the plot keeps the desktop\'s floor, else one column; three sub-columns and the pointer\'s one', () => {
  const pair = splitPair(cohorts(), true)!;
  assert.equal(splitWidth(pair), 300); assert.equal(splitWidth(splitPair(readLiqLevels({ liq: true, split: 'pnl' }), true)!), SPLIT_COLUMN_W);
  const base = { shown: true, compact: false, column: 128, floor: MAP_PLOT_FLOOR };
  assert.equal(liqColumnWidth({ ...base, split: 300, plotUnsplit: MAP_PLOT_FLOOR + 172 }), 300, 'just room for three');
  assert.equal(liqColumnWidth({ ...base, split: 300, plotUnsplit: MAP_PLOT_FLOOR + 171 }), 128, 'a pixel short: one column, never two of the three');
  assert.equal(liqColumnWidth({ ...base, split: true, plotUnsplit: MAP_PLOT_FLOOR + 72 }), SPLIT_COLUMN_W, 'two as before');
  assert.equal(liqColumnWidth({ ...base, split: 0, plotUnsplit: 5_000 }), 128);
  assert.equal(splitFits(MAP_PLOT_FLOOR + 172, 128, MAP_PLOT_FLOOR, 300), true); assert.equal(splitFits(MAP_PLOT_FLOOR + 171, 128, MAP_PLOT_FLOOR, 300), false);
  assert.deepEqual(subColumnsOf(400, 300, 3), [{ x0: 400, w: 100 }, { x0: 500, w: 100 }, { x0: 600, w: 100 }]);
  assert.deepEqual(subColumnsOf(0, 301, 3).map(s => s.w), [100, 100, 101], 'the last takes what is left');
  assert.deepEqual(subColumnsOf(400, 200, 2), subColumns(400, 200), 'two as before');
  assert.deepEqual([399.9, 400, 499, 500, 599, 600, 699].map(x => subIndexAt(x, 400, 300, 3)), [0, 0, 0, 1, 1, 2, 2]);
});

test('its scales and heading: one shared scale over the three (each heading its own figures), any number of sub-columns', () => {
  const sc = (maxLevel: number, maxCum: number): { maxLevel: number; maxCum: number } => ({ maxLevel, maxCum });
  assert.deepEqual(splitScalesOf([sc(100, 300), sc(30, 90), sc(70, 210)], true), [sc(100, 300), sc(100, 300), sc(100, 300)]);
  assert.deepEqual(splitScalesOf([sc(100, 300), sc(0, 0), sc(70, 210)], false), [sc(100, 300), sc(1, 1), sc(70, 210)], 'own scales never below 1');
  // Each its own: the take profits never count for LEVEL MAX (a dashed curve on a scale of their own since 2026-11-30, TP MAX).
  assert.deepEqual(ownScalesOf([sc(10, 50), null, sc(5, 20)]), [sc(10, 50), null, sc(5, 20)]);
  const measure = (text: string): number => text.length * 5;
  const heads = splitHeadsOf(measure, { lines: [['LEVEL MAX $1M', 'CUM MAX $2M'], null, ['LEVEL MAX $3M', 'CUM MAX $4M']], across: 'All three columns on one dollar scale', subRoom: 89, wholeRoom: 289 });
  assert.deepEqual(heads.subs.map(h => h.own.length), [2, 0, 2]); assert.equal(heads.across.length, 1); assert.equal(heads.rows, 3);
  // The map's column says nothing across since 2026-12-03 (the settings button's tip says it): the figures alone.
  const bare = splitHeadsOf(measure, { lines: [['LEVEL MAX $1M', 'CUM MAX $2M'], null, ['LEVEL MAX $3M', 'CUM MAX $4M']], across: null, subRoom: 89, wholeRoom: 289 });
  assert.equal(bare.across.length, 0); assert.equal(bare.rows, 2);
});

test('the stripe under it: a lane a group where each has room (Karl, 2026-12-07), the two parts everyone is made of where not, everyone\'s alone with less; a compact map keeps all three down to 16 px', () => {
  const pair = splitPair(cohorts({ takes: true }), true)!, captions = (w: number, p = pair): string[] => stripePlan(p, w).lanes.map(l => l.caption);
  for (const w of [34, 88, 300]) assert.deepEqual(captions(w), ['Everyone', '+PnL', '−PnL'], `${w} px`);
  for (const w of [22, 33]) assert.deepEqual(captions(w), ['+PnL', '−PnL'], `${w} px`);
  for (const w of [0, 9, 21]) assert.deepEqual(captions(w), ['Liq + stops · Everyone'], `${w} px`);
  const phone = (w: number): string[] => stripePlan(pair, w, { least: COMPACT_LANE_W }).lanes.map(l => l.caption);
  for (const w of [16, 24, 33]) assert.deepEqual(phone(w), ['Everyone', '+PnL', '−PnL'], `a phone, ${w} px`);
  assert.deepEqual(phone(15), ['+PnL', '−PnL']);
  const three = stripePlan(pair, 88);
  assert.deepEqual([three.lanes.map(l => l.whose), three.takes, three.takesWhose, three.standalone], [['Everyone', '+PnL', '−PnL'], 'Take profits · Everyone', 'Everyone', true]);
  // Side by side: six lanes where each has 40 px, else the groups added up.
  const six = splitPair(cohorts({ apart: true }), true)!;
  assert.deepEqual(captions(250, six), ['Everyone · Liq', 'Everyone · Stops', '+PnL · Liq', '+PnL · Stops', '−PnL · Liq', '−PnL · Stops']);
  assert.deepEqual(captions(249, six), ['Everyone', '+PnL', '−PnL']);
});

test('three lanes and six: in order, as wide as each other, never outside the stripe, each paintable at every width', () => {
  for (const n of [3, 6]) for (const takes of [true, false]) for (let w = 0; w <= 320; w++) {
    const l = splitLanes(100, 100 + w, takes, n), all = [...(l.takes ? [l.takes] : []), ...l.lanes];
    if (w < n * 2 + 2 * (n - 1)) { assert.equal(l.lanes.length, 1); continue; }
    // Equal to the pixel (2026-12-24: −PnL's was up to 2 px wider than Everyone's); what does not divide stays free before the first.
    assert.equal(l.lanes.length, n); assert.equal(all.at(-1)!.x1, 100 + w); if (l.takes) assert.equal(l.takes.x0, 100);
    const free = l.lanes[0]!.x0 - (l.takes ? l.takes.x1 + 2 : 100); assert.ok(free >= 0 && free < n, `${n} ${w}: ${free} px free`);
    all.forEach((lane, i) => { assert.ok(lane.x1 - lane.x0 >= 2, `${n} ${w}`); if (i) assert.ok(lane.x0 - all[i - 1]!.x1 >= 2, `${n} ${w}`); });
    assert.equal(new Set(l.lanes.map(x => x.x1 - x.x0)).size, 1, `${n} ${w}`);
  }
});

test('the lanes apart from the profiles (2026-12-07): saved, drawn, asked for, locked as one choice, and pressed a box at a time', () => {
  const s = cohorts({ laneGroups: ['losing', 'profitable', 'losing'], laneStrength: 'shared' });
  assert.deepEqual([s.laneGroups, s.laneStrength], [['profitable', 'losing'], 'shared'], 'in order, each once');
  for (const bad of [{ laneGroups: 'all' }, { laneGroups: ['whales'] }, { laneStrength: 'big' }]) assert.ok(!('laneGroups' in cohorts(bad)) && !('laneStrength' in cohorts(bad)));
  assert.deepEqual(splitPair(laneChoice(s), true)!.cols.map(v => v.group), ['profitable', 'losing'], 'the lanes');
  assert.deepEqual(splitPair(s, true)!.cols.map(v => v.group), ['all', 'profitable', 'losing'], 'the profiles');
  assert.equal(splitPair(laneChoice(cohorts({ laneGroups: ['losing'] })), true), null); assert.equal(laneChoice(cohorts({ laneGroups: ['losing'] })).group, 'losing');
  // Everything a lane draws is asked for, though the profiles draw another group.
  const one = readLiqLevels({ liq: true, stops: true, laneGroups: ['profitable', 'losing'] }), ask = liveAsk(one), asked = [ask.view, ...(ask.right ? [ask.right] : []), ...ask.also].map(viewKey);
  for (const v of splitPair(laneChoice(one), true)!.cols) assert.ok(asked.includes(viewKey(v)));
  // The lock counts both surfaces: one group in each is a comparison, the same group in both is not, and lanes switched off stay off.
  assert.equal(lockedChoice(one, true).group, 'profitable'); assert.equal(lockedChoice(one, true).laneGroups, undefined);
  const same = readLiqLevels({ liq: true, group: 'losing', laneGroups: ['losing'] });
  assert.equal(lockedChoice(same, true), same);
  assert.deepEqual([lockedChoice(cohorts({ laneGroups: [] }), true).group, lockedChoice(cohorts({ laneGroups: [] }), true).laneGroups], ['all', []]);
  // A press: one box, the other surface as it was; the last box stays; the usual arrangements set both, a surface switched off staying off.
  const apply = (c: LiqLevelSettings, r: { change: Partial<LiqLevelSettings> } | 'last'): LiqLevelSettings => { assert.notEqual(r, 'last'); return readLiqLevels({ ...c, ...(r as { change: object }).change }); };
  const both = (c: LiqLevelSettings): (readonly LiqGroup[])[] => [groupsOn(c, 'lanes'), groupsOn(c, 'profiles')];
  let c = readLiqLevels({ liq: true });
  c = apply(c, pressPreset(c, ['all', 'profitable', 'losing'])); assert.deepEqual(both(c), [['all', 'profitable', 'losing'], ['all', 'profitable', 'losing']]); assert.ok(presetOn(c, PRESETS[2]!));
  c = apply(c, pressCell(c, 'lanes', 'all')); assert.deepEqual(both(c), [['profitable', 'losing'], ['all', 'profitable', 'losing']]);
  c = apply(c, pressCell(c, 'profiles', 'profitable')); c = apply(c, pressCell(c, 'profiles', 'losing')); assert.deepEqual(both(c), [['profitable', 'losing'], ['all']]); assert.equal(gridSummary(c), '2 map lanes · 1 profile');
  c = apply(c, pressCell(c, 'profiles', 'all')); assert.deepEqual([both(c), c.column], [[['profitable', 'losing'], []], false]);
  c = apply(c, pressCell(c, 'lanes', 'losing')); assert.equal(pressCell(c, 'lanes', 'profitable'), 'last');
  c = apply(c, pressPreset(c, ['all'])); assert.deepEqual([both(c), c.column], [[['all'], []], false], 'the profiles stay off');
  c = apply(c, pressCell(c, 'profiles', 'losing')); assert.deepEqual([both(c), c.column], [[['all'], ['losing']], true]);
  // One choice (the comparison lock): a group ends the lanes' own; each surface a switch, the last on staying.
  assert.deepEqual(both(apply(one, pressGroup(one, 'losing', true) as { change: object })), [['losing'], ['losing']]);
  const off = apply(same, pressSurface(same, 'lanes')); assert.deepEqual(both(off), [[], ['losing']]); assert.equal(pressSurface(off, 'profiles'), 'last'); assert.deepEqual(both(apply(off, pressSurface(off, 'lanes'))), [['losing'], ['losing']]);
});

/** A levels model over a plain choice, recording what the control writes. */
function model(choice: LiqLevelSettings): LevelsModel & { writes: Partial<LiqLevelSettings>[] } {
  let c = choice; const listeners = new Set<() => void>(), writes: Partial<LiqLevelSettings>[] = [];
  return { writes, get: () => c, set: change => { writes.push(change); c = readLiqLevels({ ...c, ...change }); for (const l of listeners) l(); }, subscribe: l => { listeners.add(l); return () => { listeners.delete(l); }; }, member: () => true };
}

test('the levels control reaches all three by turning on +PnL and −PnL under Profiles; each shows on and the live line names the three', () => {
  assert.deepEqual(pressSplit(readLiqLevels({ liq: false, stops: false, takes: true }), 'cohorts', true), { change: { split: 'cohorts', liq: true } });
  const done = new FakePage().install();
  try {
    const m = model(readLiqLevels({ liq: true, stops: true }));
    const c = createLevelsControl(m, { locked: () => {} });
    const root = c.root as unknown as FakeElement, groups = (): FakeElement[] => root.querySelectorAll('.lv-cell[data-surface="profiles"]');
    assert.equal(root.querySelector('.lv-split'), null, 'no Split list since 2026-12-03');
    groups()[1]!.click();
    assert.deepEqual(m.writes.at(-1), { split: 'groups', apart: false, laneGroups: ['all'] });
    groups()[2]!.click();
    assert.deepEqual(m.writes.at(-1), { split: 'cohorts', apart: false, laneGroups: ['all'] });
    assert.deepEqual(groups().map(r => r.getAttribute('aria-checked')), ['true', 'true', 'true']);
    assert.equal(root.querySelector('.lv-sum')!.textContent, 'Everyone | +PnL | −PnL · Curve: Liq + stops · All three columns on one dollar scale');
    c.destroy();
    // From the Liq tab or a narrow map (one series): what is drawn, and why.
    const n = model(cohorts());
    const nc = createLevelsControl(n, { locked: () => {}, oneSeries: () => narrowFor(splitPair(cohorts(), true)!) });
    assert.equal((nc.root as unknown as FakeElement).querySelector('.lv-sum')!.textContent, 'Curve: Liq + stops');
    assert.equal((nc.root as unknown as FakeElement).querySelector('.lv-split-kept')!.textContent, 'Too narrow to split: Everyone');
    nc.destroy();
  } finally { done(); }
});

// The service's files: everyone's and the +PnL traders' of one snapshot, and their orders (as app-liq-pnl-split.test.mts serves them).
const MIN = 60_000, AS_OF = Date.UTC(2026, 10, 15, 11, 25), LEVELS_URL = 'http://127.0.0.1:8791/v1/btc/liquidations.json', U = plusUrls(LEVELS_URL)!;
const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)); };
type Bins = number[][];
const snap = (asOf: number): Record<string, number> => ({ asOf, createdAt: asOf + 35 * MIN, fetchedAt: asOf + 41 * MIN });
const head = { v: 1, coin: 'BTC', venue: 'hyperliquid', attribution: 'Powered by HyperTracker' };
const free = (bins: Bins): Record<string, unknown> => ({ ...head, v: 2, snapshot: { id: 'x', ...snap(AS_OF), completedAt: AS_OF }, mark: 100, positions: 10, withLiquidation: 8, longSize: 1, shortSize: 1, step: 10, bins, beyond: { longUsd: 0, shortUsd: 0 } });
const groups = (bins: Bins): Record<string, unknown> => ({ ...head, snapshot: { id: 'x', ...snap(AS_OF), completedAt: AS_OF }, mark: 100, step: 10, groups: { profitable: { positions: 4, withLiquidation: 4, longSize: 1, shortSize: 1, bins, beyond: { longUsd: 0, shortUsd: 0 } } } });
const kind = (bins: Bins, orders: number): Record<string, unknown> => ({ orders, wallets: orders, bins, beyond: { longUsd: 0, shortUsd: 0 }, cut: { longUsd: 0, shortUsd: 0 } });
const triggers = (stops: Bins, takes: Bins): Record<string, unknown> => ({ ...head, snapshot: { ...snap(AS_OF), ordersAt: AS_OF }, mark: 100, markFrom: 'positions', step: 10, orders: 9, triggers: 8, entries: 0, unsized: { orders: 0, wallets: 0 }, stops: kind(stops, 6), takes: kind(takes, 4) });
const triggerGroups = (stops: Bins, takes: Bins): Record<string, unknown> => ({ ...head, snapshot: { ...snap(AS_OF), ordersAt: AS_OF }, mark: 100, markFrom: 'positions', step: 10, groups: { profitable: { stops: kind(stops, 2), takes: kind(takes, 1), unsized: { orders: 0, wallets: 0 } } } });
const ALL: Bins = [[7, 0, 150, 0, 0, 3, 0, 100, 0], [8, 50, 100, 0, 0, 2, 0, 100, 0], [12, 0, 0, 0, 300, 0, 4, 0, 200], [13, 0, 0, 80, 0, 0, 1, 0, 80]];
const PROF: Bins = [[7, 0, 50, 0, 0, 1, 0, 50, 0], [8, 0, 100, 0, 0, 1, 0, 100, 0], [12, 0, 0, 0, 300, 0, 4, 0, 200]];
const STOPS: Bins = [[8, 300, 100, 0, 0, 2, 0, 300, 0], [12, 0, 0, 50, 150, 0, 3, 0, 100]], STOPS_P: Bins = [[8, 100, 0, 0, 0, 1, 0, 100, 0], [12, 0, 0, 0, 150, 0, 1, 0, 100]];
const TAKES: Bins = [[6, 0, 0, 0, 70, 0, 1, 0, 70], [14, 40, 20, 0, 0, 2, 0, 40, 0]], TAKES_P: Bins = [[14, 0, 20, 0, 0, 1, 0, 20, 0]];
const total = (s: LiqStanding | null): number => s ? s.long[s.long.length - 1]! + s.short[s.short.length - 1]! : NaN;

test('the source under it: everyone\'s as its view and left column, everyone else\'s as its right, the +PnL traders\' a set of its own, each column\'s take profits', async () => {
  const asked: string[] = [];
  const files: Record<string, LiqAnswer> = { [U.groups]: { status: 200, body: groups(PROF) }, [U.triggers]: { status: 200, body: triggers(STOPS, TAKES) }, [U.triggersGroups]: { status: 200, body: triggerGroups(STOPS_P, TAKES_P) } };
  const src = new LiqLevelsSource(async url => { if (url.includes('hyperliquid')) return []; asked.push(url); return free(ALL); }, () => AS_OF + 45 * MIN, () => LEVELS_URL,
    async url => { asked.push(url); return files[url] ?? { status: 404, body: null }; }, { pass: () => 'v1.pass.sig', refused: () => {} });
  const choice = cohorts({ takes: true }), pair = splitPair(choice, true)!, ask = liveAsk(choice);
  src.ensure(BTC, () => {}, ask.view, ask.right, ask.also); await settle();
  assert.equal(new Set(asked).size, asked.length, 'no file twice');
  assert.ok([LEVELS_URL, U.groups, U.triggers, U.triggersGroups].every(u => asked.includes(u)));
  // The painter's sets, as heat-pane.ts makes them: the left the source, the middle its own set, the right the source's right column.
  const sets = pairColumns(pair).map((col, i, all) => i === all.length - 1 ? src.right : i === 0 ? leftSet(src, pair) : src.setOf(col));
  assert.equal(sets[0], src); assert.deepEqual(sets.map(s => s?.view.group), ['all', 'profitable', 'losing']);
  assert.deepEqual(sets.map(s => s?.state), ['ready', 'ready', 'ready']);
  // The two parts add up to everyone's (Liq + stops), and each column's take profits too (130 = 20 + 110).
  assert.equal(total(sets[1]!.standing()) + total(sets[2]!.standing()), total(sets[0]!.standing()));
  assert.deepEqual(pairColumns(pair).map(col => total(src.takesStandingOf(col))), [130, 20, 110]);
});

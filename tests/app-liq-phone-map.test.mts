// The phone's map and its Levels sheet (Karl, 2026-12-22: "there isn't even a button to view only the plus PNL group like there is on desktop
// ... if I select all three or side by side, it does not change"): every choice the desktop has of whose levels has a button there, and each
// one draws something of its own on the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIQ_SPLITS, readLiqLevels, type LiqLevelSettings } from '../src/app/liq-url.ts';
import { liveSplit, liveView, viewKey } from '../src/app/liq-view.ts';
import { liveShare, splitLanes } from '../src/app/liq-split.ts';
import { WHO_CELLS } from '../src/app/liq-chips.ts';
import { createLevelsControl, levelsMap, type LevelsModel } from '../src/app/levels-control.ts';
import { AXIS_W, PROFILE_STRIP_W, gutter, gutterAt, liqSplitDrawn, setCompactGutters, stripeLanesOf } from '../src/app/panes/heat-pane.ts';
import { initialState, type AppState } from '../src/app/store.ts';
import { setPlusTiersForTests } from '../src/app/plus/config.ts';
import type { FakeElement } from './fake-dom.mts';
import { asPhone } from './as-phone.mts';

setPlusTiersForTests(false);

function model(choice: LiqLevelSettings, locked = false): LevelsModel & { now: () => LiqLevelSettings } {
  let c = choice; const listeners = new Set<() => void>();
  return { now: () => c, get: () => c, set: change => { c = readLiqLevels({ ...c, ...change }); for (const l of listeners) l(); }, subscribe: l => { listeners.add(l); return () => { listeners.delete(l); }; }, member: () => true, compareLocked: () => locked };
}
/** Run on a phone's page, its Levels control beside a compact map. */
const onPhone = (run: () => void): void => asPhone(() => { levelsMap.compact = true; try { run(); } finally { levelsMap.compact = false; } });
const shown = (root: FakeElement, selector: string): FakeElement[] => root.querySelectorAll(selector).filter(e => !e.hidden);

test('a phone\'s Levels sheet has a button for every choice of traders the Liq tab has, each alone lit when chosen and each drawn differently', () => onPhone(() => {
  const m = model(readLiqLevels({ liq: true, stops: true })), c = createLevelsControl(m, { locked: () => { throw new Error('nothing is locked for a member'); } }), root = c.root as unknown as FakeElement;
  assert.equal(root.querySelector('.lv-who')!.hidden, false); assert.equal(root.querySelector('.lv-presets')!.hidden, true); assert.equal(root.querySelector('.lv-grid')!.hidden, true);
  const compare = root.querySelector('.lv-compare')!; assert.equal(compare.hidden, false); assert.equal(shown(compare, '.plus-tag').length, 0, 'no Plus tag for a member'); assert.equal(shown(compare, '.lv-view-lock').length, 0);
  const buttons = [...root.querySelectorAll('.lv-who .lv-radio'), ...root.querySelectorAll('.lv-view')];
  assert.deepEqual(buttons.map(b => b.dataset.group ?? b.dataset.view).sort(), [...WHO_CELLS].sort());
  for (const side of [false, true]) {
    const drawn = new Set<string>();
    if (side) root.querySelector('[data-side="apart"]')!.click();
    for (const b of buttons) {
      b.click();
      assert.deepEqual(buttons.filter(x => x.classList.contains('sel')), [b], `${b.dataset.group ?? b.dataset.view} alone is lit`);
      assert.equal(!!m.now().apart || m.now().split === 'kinds', side, 'side by side stays as chosen');
      const pair = liveSplit(m.now()); drawn.add(pair ? pair.cols.map(viewKey).join() : viewKey(liveView(m.now())));
    }
    assert.equal(drawn.size, 7, 'seven choices, seven pictures');
  }
  c.destroy();
}));

/** The section a control stands in, and the two switches of where the levels show. */
const section = (root: FakeElement, selector: string): FakeElement => root.querySelector(selector)!.parentElement!.parentElement!;
const offered = (root: FakeElement): (string | undefined)[] => shown(root, '.lv-surface').map(b => b.dataset.surface);

test('a phone offers only what its map draws: one strength for the lanes once several groups show, and no switch, scale or bar length of a column it has not', () => {
  onPhone(() => {
    const m = model(readLiqLevels({ liq: true })), c = createLevelsControl(m, { locked: () => {} }), root = c.root as unknown as FakeElement;
    const strength = section(root, '[data-strength="shared"]'), scale = section(root, '[data-scale="one"]');
    assert.equal(strength.hidden, true); root.querySelector('[data-view="cohorts"]')!.click(); assert.equal(strength.hidden, false);
    root.querySelector('[data-strength="shared"]')!.click(); assert.equal(m.now().laneStrength, 'shared');
    assert.equal(scale.hidden, true, 'three groups, no column to scale');
    assert.deepEqual(offered(root), [], 'its lanes are always there');
    c.destroy();
  });
  // Turned on its side the map is wide and has the column: its switch and its scale are there.
  asPhone(() => {
    const m = model(readLiqLevels({ liq: true, split: 'cohorts' })), c = createLevelsControl(m, { locked: () => {} }), root = c.root as unknown as FakeElement;
    assert.deepEqual(offered(root), ['profiles']); assert.equal(section(root, '[data-scale="one"]').hidden, false);
    c.destroy();
  }, 844, 390);
});

test('under the comparison lock the phone\'s views stay locked and open Plus', () => onPhone(() => {
  let asked = 0; const m = model(readLiqLevels({ liq: true }), true), c = createLevelsControl(m, { locked: () => { asked++; } }), root = c.root as unknown as FakeElement;
  root.querySelector('[data-view="pnl"]')!.click(); assert.equal(asked, 1); assert.equal(m.now().split ?? 'none', 'none');
  root.querySelector('.lv-who [data-group="profitable"]')!.click(); assert.equal(m.now().group, 'profitable', 'one group is free');
  c.destroy();
}));

const page = (liq: Partial<LiqLevelSettings>): AppState => { const s = initialState(); return { ...s, show: { ...s.show, traded: false, profile: true }, liqLevels: readLiqLevels({ liq: true, stops: true, ...liq }) }; };
const lanesOf = (s: AppState, compact: boolean): number => stripeLanesOf(s, liveView(s.liqLevels), 92, compact).plan.lanes.length;

test('a phone\'s map has no liquidation column, whatever is chosen (Karl, 2026-12-23): the axis and the book\'s one stripe beside it, and a lane a group on it', () => asPhone(() => {
  try {
    for (const split of LIQ_SPLITS) for (const apart of [false, true]) for (const column of [false, true]) {
      const s = page({ split, apart, column }), name = `${split} ${apart} ${column}`;
      setCompactGutters(false, 2000); const asked = gutterAt(390, s);
      setCompactGutters(true, 390);
      assert.deepEqual([gutter(s), asked, liqSplitDrawn(s)], [AXIS_W + PROFILE_STRIP_W, AXIS_W + PROFILE_STRIP_W, false], name);
      assert.equal(lanesOf(s, true), split === 'cohorts' ? 3 : split === 'none' ? 1 : 2, name);
    }
  } finally { setCompactGutters(false, 2000); }
}));

test('a computer\'s compact map with its lanes switched off and the column on draws the column\'s groups in the lanes, where alone it can show them', () => {
  assert.equal(lanesOf(page({ split: 'cohorts', laneGroups: [] }), true), 3); assert.equal(lanesOf(page({ laneGroups: [] }), true), 1);
  assert.equal(lanesOf(page({ split: 'cohorts', laneGroups: [], column: false }), true), 0, 'both switched off: none');
  assert.equal(lanesOf(page({ split: 'cohorts', laneGroups: ['profitable'] }), true), 1, 'groups of their own: those');
  for (const column of [true, false]) assert.equal(lanesOf(page({ split: 'cohorts', laneGroups: [], column }), false), 0, 'a wide map: none, as chosen');
});

test('the view at the live edge leaves a compact map\'s three lanes the width a row and an upright name need, and never more than a third of the map', () => {
  // The plots of phones 360, 390 and 430 px wide.
  for (const plotW of [286, 316, 356]) {
    const w = Math.round(plotW * liveShare(3, plotW, true)), { lanes } = splitLanes(plotW - w, plotW, false, 3);
    for (const l of lanes) assert.ok(l.x1 - l.x0 >= 28, `${plotW} px: ${JSON.stringify(lanes)}`);
    assert.ok(lanes[1]!.x0 - lanes[0]!.x1 >= 4 && w <= plotW / 3, `${plotW} px: apart, ${w} px in all`);
  }
  for (const compact of [false, true]) for (const plotW of [0, 200, 316, 900, 1800]) assert.equal(liveShare(1, plotW, compact), 0.08, 'one lane, or none: as ever');
  // A wide map's room is what it was: 44 px a lane, a quarter at most; and a compact one's never less than that.
  for (const lanes of [2, 3]) for (let w = 200; w < 2400; w += 50) {
    assert.equal(liveShare(lanes, w, false), Math.max(0.08, Math.min(0.25, lanes * 44 / w)), `${lanes} lanes, ${w} px`);
    assert.ok(liveShare(lanes, w, true) >= liveShare(lanes, w, false) && liveShare(lanes, w, true) <= 1 / 3);
  }
  // A compact map leaves room for the lanes it draws (its column's groups, where the lanes were switched off beside it); a wide one counts as it did.
  assert.match(fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'), /groups = \(COMPACT && !lanesApart\(s, true\) \? shownGroups\(drawn\) : laneGroupsOf\(drawn\)\)\.length/);
});

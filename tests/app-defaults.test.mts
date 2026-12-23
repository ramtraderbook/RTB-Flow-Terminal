import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULTS_REV, DEFAULT_SHOW, LAYOUT_KEYS, defaultLiqLevels, firstWidth, defaultShow, initialState, type AppState } from '../src/app/store.ts';
import { COLUMN_SHARE, FLOW_FLOOR_W, FULL_WIDTH, MIN_FLOW_W, MIN_SIDE_W, SIDE_FLOOR_W, defaultColumns } from '../src/app/layouts/layouts.ts';

const saved = (blob: Record<string, unknown> | null, run: () => void): void => {
  const real = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 1600, localStorage: { getItem: () => blob ? JSON.stringify(blob) : null, setItem: () => {} } };
  try { run(); } finally { if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real; }
};

/** The profile along the top as the saves before the places held it (traded/profiles.ts): its measure, and whether it is on. */
const topOf = (traded: AppState['traded']): { on: boolean; metric: string } => {
  const p = traded.placements.instances.find(x => x.placement === 'top');
  return { on: p?.enabled === true, metric: p?.metric ?? '' };
};

test('a first visit starts with no pane under the map, the flow column beside it and the book collapsed (2026-12-02)', () => {
  for (const key of ['depth', 'oi', 'delta', 'ls', 'lt', 'footprint'] as const) assert.equal(DEFAULT_SHOW[key], false, key);
  assert.equal(defaultShow(1920).cvd, true);
  assert.equal(defaultShow(1920).book, false);
  assert.equal(defaultShow(390).book, true, 'a phone keeps its book tab');
  // Held sideways it is the same phone; a tablet, and a short window with a mouse, are judged by their width.
  assert.equal(firstWidth(844, 390, true), 390); assert.equal(firstWidth(1180, 820, true), 1180); assert.equal(firstWidth(820, 1180, true), 820); assert.equal(firstWidth(1600, 600, false), 1600);
  assert.equal(defaultShow(firstWidth(844, 390, true)).book, true);
});

test('a first visit on a desktop shows the take profits in the liquidation column; a phone, and a save that holds a choice, keep theirs (2026-12-02)', () => {
  assert.deepEqual(defaultLiqLevels(1920), { on: true, column: true, liq: true, stops: false, takes: true, group: 'all', split: 'none', apart: false, scale: 'auto' });
  assert.equal(defaultLiqLevels(390).takes, false);
  saved(null, () => assert.equal(initialState(false, false).liqLevels.takes, true, 'a first visit at 1600 px'));
  const held = { on: true, column: true, liq: true, stops: false, takes: false, group: 'all', split: 'none' };
  saved({ liqLevels: held }, () => assert.equal(initialState(false, false).liqLevels.takes, false, 'a saved choice is kept'));
});

test('a first visit has the absorption marks off on every screen; a returning visitor keeps the switch as saved (2026-12-13)', () => {
  for (const [phone, touch] of [[false, false], [true, true], [false, true]] as const) saved(null, () => assert.equal(initialState(phone, touch).absorption.on, false));
  for (const on of [true, false]) for (const defaultsRev of [undefined, DEFAULTS_REV]) saved({ defaultsRev, absorption: { on, mode: 'auto', k: 10, sdMinutes: 30, fixedUsd: 250_000, volume: true } }, () => assert.equal(initialState().absorption.on, on));
  saved(null, () => { const s = initialState(); assert.deepEqual([s.show.bubbles, s.liquidations.on], [true, true], 'the trades and the liquidations stay on'); });
});

test('a save written under the old defaults (Depth and Open interest both on, no revision) has them off once; a choice is kept', () => {
  saved(null, () => assert.deepEqual([initialState().show.depth, initialState().show.oi], [false, false]));
  saved({ show: { ...DEFAULT_SHOW, depth: true, oi: true } }, () => {
    const s = initialState();
    assert.deepEqual([s.show.depth, s.show.oi, s.defaultsRev], [false, false, DEFAULTS_REV]);
  });
  // Only one of them on was a choice, and so is anything saved under the new revision.
  saved({ show: { ...DEFAULT_SHOW, depth: true, oi: false } }, () => assert.deepEqual([initialState().show.depth, initialState().show.oi], [true, false]));
  saved({ defaultsRev: DEFAULTS_REV, show: { ...DEFAULT_SHOW, depth: true, oi: true } }, () => assert.deepEqual([initialState().show.depth, initialState().show.oi], [true, true]));
});

test('the volume profile is off at a first visit on every screen (Karl, 2026-11-17; touch screens since 2026-11-03)', () => {
  saved(null, () => {
    assert.equal(initialState(false, false).show.traded, false, 'a desktop with a mouse');
    assert.equal(initialState(false, true).show.traded, false, 'a tablet on its side, in the desktop arrangement');
    assert.equal(initialState(true, true).show.traded, false, 'a phone');
    assert.equal(initialState(true, false).show.traded, false, 'a narrow window');
  });
  // A save keeps what it holds.
  saved({ defaultsRev: DEFAULTS_REV, show: { ...DEFAULT_SHOW, traded: true }, traded: { lines: ['day'] } }, () => assert.equal(initialState(false, true).show.traded, true));
});

test('a save from before revision 2 shows what was new: days on the chart (their profiles off since 10-28), and the strip, now the profile along the top', () => {
  // A save of the day before: the volume profile off, no period on the chart and no profile (the choice came that day), the strip off.
  const before = { defaultsRev: 1, show: { ...DEFAULT_SHOW, traded: false }, traded: { lines: [], profiles: null, metrics: ['volume', 'oi'] }, measureStrip: { on: false, kind: 'oi' } };
  saved(before, () => {
    const s = initialState();
    assert.deepEqual([s.traded.lines, s.traded.profiles, topOf(s.traded), s.show.traded, s.defaultsRev], [['day'], null, { on: true, metric: 'oi' }, true, DEFAULTS_REV]);
    assert.deepEqual(s.traded.placements.instances.filter(p => p.placement === 'right' && p.enabled).map(p => p.metric), ['volume', 'oi'], 'the columns chosen stay, right of the map');
  });
  // Periods chosen before are kept as they were.
  saved({ ...before, traded: { lines: ['week'], profiles: null } }, () => assert.deepEqual([initialState().traded.lines, initialState().traded.profiles], [['week'], null]));
  // A first visit (a desktop): the Volume profile switched off (2026-11-17), set up with its column and its days' lines, without their profiles and without the profile along
  // the top (off by default since 10-28), which a save of the days before keeps as it saved it.
  saved(null, () => { const s = initialState(); assert.deepEqual([topOf(s.traded), s.show.traded, s.traded.lines, s.traded.profiles], [{ on: false, metric: 'volume' }, false, ['day'], null]); });
  saved({ defaultsRev: DEFAULTS_REV, traded: { placements: { version: 1, instances: [{ id: 'volume:top', enabled: true, metric: 'volume', placement: 'top' }] } } }, () => assert.deepEqual(topOf(initialState().traded), { on: true, metric: 'volume' }));
  // A save holding the days' profiles keeps them: every save from 10-20 to 10-28 wrote them down, and a choice reads the same.
  saved({ defaultsRev: DEFAULTS_REV, traded: { lines: ['day'], profiles: 'day' } }, () => assert.equal(initialState().traded.profiles, 'day'));
});

test('revision 3: a save of revision 2 carries its measure strip into the profile along the top, and the Volume profile where it showed', () => {
  const rev2 = { defaultsRev: 2, show: { ...DEFAULT_SHOW, traded: false }, traded: { lines: [], profiles: null, bars: 'delta' }, measureStrip: { on: true, kind: 'delta' } };
  saved(rev2, () => {
    const s = initialState();
    assert.deepEqual([topOf(s.traded), s.show.traded, s.traded.bars, s.traded.lines, s.defaultsRev], [{ on: true, metric: 'volume' }, true, 'delta', [], DEFAULTS_REV]);
    assert.ok(!('measureStrip' in s), 'the strip is not kept');
  });
  // A strip switched off stays off, and the Volume profile as it was; a save of revision 3 is read as it is.
  saved({ ...rev2, measureStrip: { on: false, kind: 'oi' } }, () => { const s = initialState(); assert.deepEqual([topOf(s.traded), s.show.traded], [{ on: false, metric: 'oi' }, false]); });
  saved({ ...rev2, defaultsRev: DEFAULTS_REV, measureStrip: undefined, traded: { top: { on: false, metric: 'absorption' } } }, () => { const s = initialState(); assert.deepEqual([topOf(s.traded), s.show.traded], [{ on: false, metric: 'absorption' }, false]); });
  // A save holding a strip that showed and no Volume profile settings at all keeps the profile along the top: the old "no settings, so
  // off" rule does not switch off what the strip carried in.
  saved({ defaultsRev: 2, show: { ...DEFAULT_SHOW, traded: false }, measureStrip: { on: true, kind: 'oi' } }, () => { const s = initialState(); assert.deepEqual([topOf(s.traded), s.show.traded], [{ on: true, metric: 'oi' }, true]); });
  saved({ defaultsRev: 2, show: { ...DEFAULT_SHOW, traded: true }, measureStrip: { on: false, kind: 'oi' } }, () => assert.equal(initialState().show.traded, false, 'with the strip off, the old rule stands'));
});

test('revision 4: a touch screen has the Flow pane on once; LT is left as saved', () => {
  // Karl, 2026-10-26: the phone's Flow and LT were tabs of the bar. A save of revision 3 with the Flow off has it on once.
  const rev3 = { defaultsRev: 3, show: { ...DEFAULT_SHOW, cvd: false, lt: false }, lt: { halfLifeBp: 10, minUsd: 0, maxUsd: 0, average: false, view: 'lines' } };
  saved(rev3, () => {
    const s = initialState(true, true);
    // LT is left as saved since 2026-11-03: it has no tab now, and switched on it sits under the map (an old tablet save that has the
    // phone's arrangement since then would otherwise find it forced on, Sol).
    assert.deepEqual([s.show.cvd, s.show.lt, s.defaultsRev], [true, false, DEFAULTS_REV]);
  });
  saved({ ...rev3, show: { ...rev3.show, lt: true } }, () => assert.equal(initialState(true, true).show.lt, true, 'one saved on stays on'));
  // A first visit on a phone: the Flow, and LT off (Karl, 2026-11-03: Liq took its tab, and switched on it sits under the map).
  saved(null, () => { const s = initialState(true, true); assert.deepEqual([s.show.cvd, s.show.lt], [true, false]); });
  // A desktop keeps its panes, and so does a desktop window that is only narrow (a phone's layout without a finger).
  saved(rev3, () => { for (const s of [initialState(false, false), initialState(true, false), initialState(false, true)]) assert.deepEqual([s.show.cvd, s.show.lt], [false, false]); });
  saved({ ...rev3, defaultsRev: DEFAULTS_REV }, () => assert.equal(initialState(true, true).show.cvd, false, 'anything saved under the new revision is read as it is'));
});

test('revision 5: the Liquidity Tracker is at 10 bp on every screen (Karl, 2026-11-03), a revision-4 save holding its default 100 reads 10 once', () => {
  assert.ok(DEFAULTS_REV >= 5);
  const lt = (halfLifeBp: number) => ({ halfLifeBp, minUsd: 0, maxUsd: 0, average: false, view: 'lines' });
  const screens = (): AppState[] => [initialState(true, true), initialState(false, false), initialState(true, false), initialState(false, true)];
  // A first visit: 10 on a phone, a desktop, a narrow window and a tablet.
  saved(null, () => { for (const s of screens()) assert.equal(s.lt.halfLifeBp, 10); });
  // Revision 4's default, written down by every save of it, reads 10 once; another half-life of that time was a choice and is kept.
  saved({ defaultsRev: 4, lt: lt(100) }, () => { for (const s of screens()) assert.equal(s.lt.halfLifeBp, 10); });
  saved({ defaultsRev: 4, lt: lt(25) }, () => { for (const s of screens()) assert.equal(s.lt.halfLifeBp, 25); });
  saved({ defaultsRev: 4, lt: lt(10) }, () => assert.equal(initialState(false, false).lt.halfLifeBp, 10));
  // Older saves held 10 by default, so a 100 there was a choice: kept, as is the 10 they hold (no longer read as 100).
  saved({ defaultsRev: 3, lt: lt(10) }, () => { for (const s of screens()) assert.equal(s.lt.halfLifeBp, 10); });
  saved({ defaultsRev: 3, lt: lt(100) }, () => assert.equal(initialState(false, false).lt.halfLifeBp, 100));
  // 100 chosen under revision 5 stays 100.
  saved({ defaultsRev: DEFAULTS_REV, lt: lt(100) }, () => { for (const s of screens()) assert.equal(s.lt.halfLifeBp, 100); });
});

test('the columns begin at the golden section of the window, as wide as before from 1,600 px up, and narrower in proportion under it, to a floor', () => {
  assert.ok(Math.abs(1 - 2 * COLUMN_SHARE - 0.618) < 0.001, 'the map keeps 61.8 %');
  // From 1,600 px up nothing changed (Karl's large screen was right as it was).
  assert.deepEqual(defaultColumns(1600), { flowW: 306, sideW: MIN_SIDE_W });
  assert.deepEqual(defaultColumns(1920), { flowW: 367, sideW: MIN_SIDE_W });
  assert.deepEqual(defaultColumns(2560), { flowW: 489, sideW: 489 });
  assert.deepEqual(defaultColumns(3840), { flowW: 733, sideW: 733 });
  // Under it they follow the window (the book 26.25 %, the flow column 18.75 %, as at 1,600), to their floors: the book was 420 px of a 1,280 px window.
  assert.deepEqual(defaultColumns(1500), { flowW: 287, sideW: 394 });
  assert.deepEqual(defaultColumns(1366), { flowW: 261, sideW: 359 });
  assert.deepEqual(defaultColumns(1280), { flowW: 260, sideW: 350 });
  assert.deepEqual(defaultColumns(1024), { flowW: 260, sideW: 350 });
  assert.deepEqual(defaultColumns(0), { flowW: FLOW_FLOOR_W, sideW: SIDE_FLOOR_W });
  assert.deepEqual([MIN_FLOW_W, MIN_SIDE_W, FULL_WIDTH], [300, 420, 1600]);
  let last = { flowW: 0, sideW: 0 };
  for (let width = 800; width <= 4000; width += 40) {
    const now = defaultColumns(width);
    assert.ok(now.flowW >= last.flowW && now.sideW >= last.sideW, `${width}: never narrower in a wider window`);
    assert.ok(now.sideW >= SIDE_FLOOR_W && now.flowW >= FLOW_FLOOR_W);
    last = now;
  }
});

test('the stylesheet sets the columns the same way before the page has run', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'styles.css'), 'utf8');
  const vw = `${(COLUMN_SHARE * 100).toFixed(1)}vw`;
  const book = `${(MIN_SIDE_W / FULL_WIDTH * 100).toFixed(2)}vw`, flow = `${(MIN_FLOW_W / FULL_WIDTH * 100).toFixed(2)}vw`;
  assert.ok(css.includes(`--side-w: max(clamp(${SIDE_FLOOR_W}px, ${book}, ${MIN_SIDE_W}px), ${vw})`), 'the book');
  assert.ok(css.includes(`--flow-w: max(clamp(${FLOW_FLOOR_W}px, ${flow}, ${MIN_FLOW_W}px), ${vw})`), 'the flow column');
});

test('the top bar starts unfolded; a fold is kept in this browser, never in a layout, and anything but true reads as unfolded', () => {
  // Karl, 2026-10-24: collapse the header bar to give an iPad's short screen to the chart, as a browser's full screen does.
  saved(null, () => assert.equal(initialState().barCollapsed, false));
  saved({ barCollapsed: true }, () => assert.equal(initialState().barCollapsed, true));
  saved({ barCollapsed: 'yes' }, () => assert.equal(initialState().barCollapsed, false));
  assert.equal((LAYOUT_KEYS as readonly string[]).includes('barCollapsed'), false);
});

test('Scripts is on for a first visit and for a save from before it existed; a save that holds it off keeps it off (it may have been chosen)', () => {
  assert.equal(DEFAULT_SHOW.script, true);
  saved(null, () => assert.equal(initialState().show.script, true));
  const { script: _, ...older } = DEFAULT_SHOW;
  saved({ defaultsRev: 4, show: older }, () => assert.equal(initialState().show.script, true));
  saved({ defaultsRev: 4, show: { ...DEFAULT_SHOW, script: false } }, () => assert.equal(initialState().show.script, false));
});
test('revision 6: Trades opens on each order, any size, bursts one row (Karl, 2026-11-14); a save holding revision 5 defaults moves once, a choice stays', () => {
  assert.ok(DEFAULTS_REV >= 6);
  const extra = { mode: 'trades', liqMinUsd: 1_000, pinLiq: false, byPnl: false };
  const now = { unit: 0, minUsd: 0, side: 'both', group: true, ...extra }, rev5 = { unit: 1, minUsd: 0, side: 'both', group: false };
  const screens = (): AppState[] => [initialState(true, true), initialState(false, false)];
  // A first visit, a phone and a desktop.
  saved(null, () => { for (const s of screens()) assert.deepEqual(s.trades, now); });
  // Revision 5's defaults, written down by every save of it; a save with no Trades settings; one from before the unit (All trades' grouping off).
  for (const trades of [rev5, undefined, { minUsd: 0, side: 'both', group: false }]) saved({ defaultsRev: 5, ...(trades ? { trades } : {}) }, () => { for (const s of screens()) assert.deepEqual(s.trades, now, JSON.stringify(trades)); });
  saved({ defaultsRev: 3, trades: rev5 }, () => assert.deepEqual(initialState(false, false).trades, now, 'an older revision too'));
  // Any setting changed is a choice: kept as it is.
  for (const trades of [{ ...rev5, minUsd: 25_000 }, { ...rev5, unit: 60 }, { ...rev5, side: 'buy' }, { unit: 0, minUsd: 0, side: 'both', group: false }, { ...rev5, group: true }])
    saved({ defaultsRev: 5, trades }, () => assert.deepEqual(initialState(false, false).trades, { ...trades, ...extra }, JSON.stringify(trades)));
  // The same values saved under revision 6 were chosen there: kept.
  saved({ defaultsRev: 6, trades: rev5 }, () => assert.deepEqual(initialState(false, false).trades, { ...rev5, ...extra }));
});

test('a phone\'s Tape tab shows the list of every order by default; the chart is kept once chosen, and never travels in a layout', () => {
  saved(null, () => assert.equal(initialState(true, true).phoneTape, 'list', 'a first visit'));
  saved({ defaultsRev: DEFAULTS_REV }, () => assert.equal(initialState(true, true).phoneTape, 'list', 'a save from before the choice'));
  saved({ defaultsRev: DEFAULTS_REV, phoneTape: 'chart' }, () => assert.equal(initialState(true, true).phoneTape, 'chart'));
  saved({ defaultsRev: DEFAULTS_REV, phoneTape: 'waves' }, () => assert.equal(initialState(true, true).phoneTape, 'list', 'anything else'));
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('phoneTape'));
});

test('revision 8: a phone opens with Waves on (Karl, 2026-11-29), and a phone\'s save from before it reads them on once; a first visit on any screen has them on (Karl, 2026-12-22), a desktop\'s save keeps what it holds', () => {
  assert.ok(DEFAULTS_REV >= 8);
  saved(null, () => {
    assert.equal(initialState(true, true).material, 'glass', 'a first visit on a phone');
    for (const [phone, touch, what] of [[false, false, 'a desktop'], [true, false, 'a narrow window'], [false, true, 'a tablet in the desktop arrangement']] as const) assert.equal(initialState(phone, touch).material, 'glass', `a first visit: ${what}`);
  });
  saved({ defaultsRev: 7, material: 'solid' }, () => {
    assert.equal(initialState(true, true).material, 'glass', 'a phone\'s save of revision 7, which wrote solid down unasked, once');
    assert.equal(initialState(false, false).material, 'solid', 'a desktop\'s save of revision 7');
  });
  saved({ defaultsRev: DEFAULTS_REV, material: 'solid' }, () => assert.equal(initialState(true, true).material, 'solid', 'switched off under the new revision: kept'));
  saved({ defaultsRev: DEFAULTS_REV, material: 'solid' }, () => assert.equal(initialState(false, false).material, 'solid', 'a desktop\'s save with Waves off: kept'));
  saved({ defaultsRev: DEFAULTS_REV, material: 'glass' }, () => assert.equal(initialState(false, false).material, 'glass', 'chosen on a desktop: kept'));
});
test('revision 10: the page writes sizes in coins by default on every screen (Karl, 2026-12-05); dollars in an older save read as coins once', () => {
  assert.ok(DEFAULTS_REV >= 10);
  const screens = [[false, false], [true, true], [true, false], [false, true]] as const;
  saved(null, () => { for (const [phone, touch] of screens) assert.equal(initialState(phone, touch).units, 'coin', `a first visit (${phone}, ${touch})`); });
  saved({ defaultsRev: 9, units: 'usd' }, () => { for (const [phone, touch] of screens) assert.equal(initialState(phone, touch).units, 'coin', 'a save of revision 9 wrote dollars down unasked: coins once'); });
  saved({ defaultsRev: 9, units: 'coin' }, () => assert.equal(initialState(false, false).units, 'coin'));
  saved({ defaultsRev: 3 }, () => assert.equal(initialState(false, false).units, 'coin', 'a save from before the page had units'));
  saved({ defaultsRev: 3, depthBands: { units: 'usd' } }, () => assert.equal(initialState(false, false).units, 'coin', 'the Depth pane\'s old dollars were its default too'));
  saved({ defaultsRev: DEFAULTS_REV, units: 'usd' }, () => assert.equal(initialState(false, false).units, 'usd', 'dollars chosen under the new revision: kept'));
  saved({ defaultsRev: DEFAULTS_REV, units: 'coin' }, () => assert.equal(initialState(true, true).units, 'coin'));
  saved({ defaultsRev: DEFAULTS_REV, units: 'yen' }, () => assert.equal(initialState(false, false).units, 'coin', 'anything else reads as the default'));
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('units'), 'never in a layout');
});

test('revision 11: Colour scale opens on Spot and perps apart on every screen (Karl, 2026-12-10); classic in an older save reads as apart once', () => {
  assert.ok(DEFAULTS_REV >= 11);
  const screens = [[false, false], [true, true], [true, false], [false, true]] as const;
  saved(null, () => { for (const [phone, touch] of screens) assert.equal(initialState(phone, touch).heat.scale, 'apart', `a first visit (${phone}, ${touch})`); });
  saved({ defaultsRev: 10, heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'classic', lit: 1 } }, () => {
    for (const [phone, touch] of screens) assert.equal(initialState(phone, touch).heat.scale, 'apart', 'rev 10 + classic -> apart');
  });
  saved({ defaultsRev: 10, heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'walls', lit: 1.5 } }, () => {
    for (const [phone, touch] of screens) assert.equal(initialState(phone, touch).heat.scale, 'walls', 'rev 10 + walls -> walls');
  });
  saved({ defaultsRev: 10, heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto' } }, () => {
    assert.equal(initialState(false, false).heat.scale, 'apart', 'older save with no scale -> apart');
  });
  saved({ defaultsRev: 5 }, () => {
    assert.equal(initialState(false, false).heat.scale, 'apart', 'older save with no heat -> apart');
  });
  saved({ defaultsRev: 11, heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'classic', lit: 1 } }, () => {
    for (const [phone, touch] of screens) assert.equal(initialState(phone, touch).heat.scale, 'classic', 'rev 11 + classic -> classic');
  });
  saved({ defaultsRev: DEFAULTS_REV, heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'walls', lit: 1 } }, () => {
    assert.equal(initialState(false, false).heat.scale, 'walls', 'rev 11 + walls -> walls');
  });
  saved({ defaultsRev: DEFAULTS_REV, heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'unknown', lit: 1 } }, () => {
    assert.equal(initialState(false, false).heat.scale, 'apart', 'unknown scale -> apart');
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_SHARE, DEFAULT_TAB, DOCK_TABS, axisOf, clampSize, fillsArea, keepOldTab, openingTab, resolveTab, tabsFor } from '../src/app/dock.ts';
import { DEFAULT_SHOW } from '../src/app/store.ts';
import { starterScripts } from '../src/app/script/starter.ts';

test('every window opens on the Map until a tab is tapped (Karl, 2026-12-22; Liq on a phone from 2026-11-29)', () => {
  assert.equal(DEFAULT_TAB, 'map');
  // The key is the one from before, so a tab someone left is the one they come back to.
  assert.match(fs.readFileSync('src/app/dock.ts', 'utf8'), /const KEY = 'hlm-dock-tab-v4'/);
  // main.ts says where the levels are there (on, with an address, and the coin on screen BTC) and whether the Tape has its tab.
  assert.match(fs.readFileSync('src/app/main.ts', 'utf8'), /dock\.sync\(\{ \.\.\.s\.show, script: scriptRows\(s\), liq: liqOn, liqHere: liqOn && currentCoin\(\)\.coin === BTC\.coin, tape: s\.phoneTapeTab \}\);/);
});

/** A browser's storage. */
const storage = (kept: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> & { kept: Record<string, string> } => ({ kept, getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } });
const KEY = 'hlm-dock-tab-v4';

test('who used the page before the Map came first keeps what they were used to, judged once', () => {
  // A phone that never tapped a tab opened on Liq every time: that is written down for it.
  const reader = storage();
  assert.equal(keepOldTab(reader, true, true), false); assert.equal(reader.kept[KEY], 'liq');
  // A first visit has nothing written: it opens on the Map, and goes on doing so.
  const fresh = storage();
  assert.equal(keepOldTab(fresh, false, true), false); assert.equal(fresh.kept[KEY], undefined);
  assert.equal(keepOldTab(fresh, true, true), false); assert.equal(fresh.kept[KEY], undefined, 'its second visit is not taken for an old one');
  // A computer always opened on the map; a tapped tab is kept as it is.
  const desk = storage(); keepOldTab(desk, true, false); assert.equal(desk.kept[KEY], undefined);
  const flow = storage({ [KEY]: 'flow' }); assert.equal(keepOldTab(flow, true, true), false); assert.equal(flow.kept[KEY], 'flow');
  // One left on the Tape keeps the Tape on its bar, asked once: switched off later, it stays off.
  const tape = storage({ [KEY]: 'candle' });
  assert.equal(keepOldTab(tape, true, true), true); assert.equal(keepOldTab(tape, true, true), false); assert.equal(tape.kept[KEY], 'candle');
  // No storage (a private window): the Map, and nothing thrown.
  assert.equal(keepOldTab({ getItem: () => { throw new Error('denied'); }, setItem: () => {} }, true, true), false);
  // Judged before the page writes its settings (a first visit must not look like a return), and before the dock reads the tab.
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  assert.ok(main.indexOf('const returning = knownHere();') > 0 && main.indexOf('const returning = knownHere();') < main.indexOf('new Store('));
  assert.ok(main.indexOf('keepOldTab(window.localStorage, returning, isPhone())') < main.indexOf('new Dock(main)'));
});

test('a saved Liq tab does not open on another coin: that visit opens on the Map, the saved choice stays (Karl, 2026-11-30)', () => {
  const withLiq = new Set(tabsFor({ ...DEFAULT_SHOW, liq: true })), without = new Set(tabsFor({ ...DEFAULT_SHOW, liq: false }));
  // Another coin than BTC: the levels are on and have an address, but are not there for it.
  assert.equal(openingTab('liq', withLiq, false), null);
  assert.equal(resolveTab(openingTab('liq', withLiq, false) ?? DEFAULT_TAB, { ...DEFAULT_SHOW, liq: true }), 'map', 'the Map, never "BTC only for now"');
  // BTC: the saved Liq tab opens as before; any other saved tab opens on any coin.
  assert.equal(openingTab('liq', withLiq, true), 'liq');
  for (const tab of ['candle', 'flow', 'map', 'book'] as const) assert.equal(openingTab(tab, withLiq, false), tab);
  // The levels off or without an address: no Liq tab at all, so the saved one falls back as it always did (to the map).
  assert.equal(openingTab('liq', without, false), 'liq');
  assert.equal(resolveTab('liq', { ...DEFAULT_SHOW, liq: false }), 'map');
  // Judged once, when the page first lays its tabs out: a Liq tab tapped on another coin stays open, and nothing is written to storage.
  const src = fs.readFileSync('src/app/dock.ts', 'utf8');
  assert.match(src, /if \(this\.#liqHere === null\) \{ this\.#liqHere = show\.liqHere \?\? !!show\.liq; this\.#wanted = openingTab\(this\.#wanted, available, this\.#liqHere\); \}/);
  assert.doesNotMatch(src.slice(src.indexOf('export const openingTab'), src.indexOf('/** The tabs available')), /localStorage/);
});

test('the Tape is off a phone\'s bar until its switch in Settings is on (Karl, 2026-12-22), and comes last', () => {
  assert.ok(!tabsFor({ ...DEFAULT_SHOW, liq: true }).includes('candle'));
  assert.equal(resolveTab('candle', DEFAULT_SHOW), 'map', 'switched off while it is open: the Map');
  assert.equal(tabsFor({ ...DEFAULT_SHOW, liq: true, script: true, tape: true }).at(-1), 'candle');
  assert.match(fs.readFileSync('src/app/toolbar.ts', 'utf8'), /phoneTapeTab: /);
  // A chosen tab whose pane was switched off falls back to the map.
  assert.equal(resolveTab('flow', { ...DEFAULT_SHOW, cvd: false }), 'map');
});

test('the tab a phone opens on is the leftmost of the bar (Karl, 2026-10-26): the Map (2026-12-22), then Liq, traded, resting, then worked out', () => {
  const all = { ...DEFAULT_SHOW, cvd: true, book: true, depth: true, oi: true, delta: true, ls: true, lt: true, stats: true, script: false, liq: true };
  assert.deepEqual(tabsFor(all), ['map', 'liq', 'flow', 'book', 'depth', 'oi', 'delta', 'ls', 'stats']);
  assert.equal(tabsFor(all)[0], DEFAULT_TAB, 'the first tab is the one a phone opens on');
  assert.equal(tabsFor({ ...all, script: true }).at(-1), 'script', 'the Scripts tab comes last, once its pane is switched on');
  // The panes a phone starts with (Flow and the Book are on, Liquidation levels with an address; the rest are one switch away) give four
  // tabs, the Map first. The Scripts tab needs the Scripts switch on and a script on in the Scripts pane (main.ts passes `scriptRows`), and
  // no script a page starts with is on there (the VWAP, on, draws on the map; the heat map in the pane was on from 2026-10-27 to 10-28). The
  // Liquidity Tracker has no tab on a phone: Liq took its place next to the Book (Karl, 2026-11-01); without an address for the levels there
  // is no Liq tab either.
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  assert.match(main, /const liqOn = s\.liqLevels\.on && !!liqLevelsUrl\(\);\n\s+dock\.sync\(\{ \.\.\.s\.show, script: scriptRows\(s\), liq: liqOn,/);
  assert.match(main, /const scriptRows = \(s: typeof store\.state\): boolean => s\.show\.script && script\.hasRows;/);
  assert.match(fs.readFileSync('src/app/panes/script-pane.ts', 'utf8'), /get hasRows\(\): boolean \{ return this\.#records\.some\(r => r\.on && this\.#inPane\(r\)\); \}/);
  assert.ok(!starterScripts().some(s => s.on && s.place === 'pane'), 'no script a page starts with is on in the Scripts pane');
  assert.deepEqual(tabsFor({ ...DEFAULT_SHOW, cvd: true, book: true, lt: true, liq: true, script: false }), ['map', 'liq', 'flow', 'book']);
  assert.ok(!tabsFor({ ...DEFAULT_SHOW, lt: true, liq: false }).some(tab => tab === 'liq' || (tab as string) === 'lt'));
  // Every tab is in the bar once.
  assert.equal(new Set(DOCK_TABS.map(tab => tab.id)).size, DOCK_TABS.length);
});

test('the Tape and the Flow fill the area both ways, the Book only held upright; every other tab has a map beside it and a size of its own', () => {
  for (const axis of ['portrait', 'landscape'] as const) {
    assert.ok(fillsArea('candle', axis) && fillsArea('flow', axis), `the Tape and the Flow, ${axis}`);
    assert.ok(!fillsArea('map', axis), 'the map alone is the map, not a view over it');
  }
  assert.ok(fillsArea('book', 'portrait'), 'twice the price rows upright (Karl, 2026-10-26)');
  assert.ok(!fillsArea('book', 'landscape'), 'the book stays beside the map held sideways: the screen is short, not narrow');
  assert.ok(fillsArea('liq', 'portrait') && !fillsArea('liq', 'landscape'), 'the liquidation ladder is placed as the Book is');
  // A tab with a map beside it has a default share, and none under the room a handle leaves (the map keeps 150 px of a portrait phone).
  for (const tab of DOCK_TABS) {
    for (const axis of ['portrait', 'landscape'] as const) {
      if (fillsArea(tab.id, axis) || tab.id === 'map') { assert.equal(DEFAULT_SHARE[axis][tab.id], undefined, `${axis} ${tab.id} has no share`); continue; }
      const share = DEFAULT_SHARE[axis][tab.id]!;
      assert.ok(share > 0.2 && share < 0.7, `${axis} ${tab.id}: ${share}`);
    }
  }
  assert.equal(clampSize(2000, 700, 'portrait'), 550, 'the map keeps its 150 px');
  assert.equal(axisOf('phone'), 'portrait'); assert.equal(axisOf('phone-landscape'), 'landscape');
});

test('the Stats tab follows the table\'s own switch, not the footprint\'s', () => {
  assert.ok(tabsFor({ ...DEFAULT_SHOW, stats: true }).includes('stats'));
  assert.ok(!tabsFor({ ...DEFAULT_SHOW, footprint: true, stats: false }).includes('stats'));
});

test('LT has no tab on a phone, but its switch stays in Settings > Panels there, so it can be switched on (Karl, 2026-11-03)', () => {
  assert.ok(!DOCK_TABS.some(tab => (tab.id as string) === 'lt'), 'Liq took its tab');
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.doesNotMatch(css, /\.toggles button\[data-pane="lt"\]\s*\{\s*display:\s*none/, 'the phone keeps the LT switch');
  // Switched on, it shows: under the map on the Map tab, as on a desktop (Karl, 2026-11-03: a switch that shows nothing is no use).
  assert.match(css, /main\[data-tab="map"\] \.pane\.lt:not\(\[hidden\]\) \{ display: flex;/, 'LT sits under the map on the Map tab');
});

test('the page\'s mark is the LMF plate in the phone\'s and tablet\'s bar too, at every width (Karl, 2026-12-22)', () => {
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(toolbar, /#brand = el\('span', \{ class: 'brand' \}, lmfPlate\(\)\);/);
  assert.doesNotMatch(toolbar, /textContent: 'LiquidityMapperFast'/);
  assert.doesNotMatch(css, /\.brand::before/);
});

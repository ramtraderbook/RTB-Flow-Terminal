// The map's menu (heatmap/cell-menu.ts; Karl, 2026-12-10): its rows for what is under the pointer, the setting and a replay; a right drag that
// travelled stays a zoom; the hint that points at the menu, retired once the details are opened from it; the setting Cell details.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HINT_KEY, MenuHint, cellMenuItems, cellMode, macMenuClick, menuFooter, menuTitle, travelled, type MenuPlace } from '../src/app/heatmap/cell-menu.ts';
import { LAYOUT_KEYS, readCellDetails, readSettings, savedFields } from '../src/app/store.ts';
import { DRAG_MIN_PX } from '../src/app/range/selection.ts';
import type { MenuItem } from '../src/app/menu.ts';

const TPO: MenuItem[] = ['split', 'prev', 'next', 'fold', 'reset'].map(id => ({ id: `tpo:${id}`, label: id, disabled: id === 'prev' }));
const place = (over: Partial<MenuPlace> = {}): MenuPlace => ({ where: 'plot', mode: 'menu', replay: false, card: true, alert: '92,350', tpo: null, ...over });
const ids = (over: Partial<MenuPlace> = {}): string[] => cellMenuItems(place(over)).map(x => x.id);

test('under the Liquidations layer Cell details says it pins the levels there, not the depth of the book', () => {
  const tip = (liq: boolean): string => cellMenuItems(place({ liq })).find(x => x.id === 'details')!.tip!;
  assert.match(tip(true), /^The liquidation levels at this price and moment, pinned/);
  assert.match(tip(false), /its depth over the chart/);
  assert.deepEqual(ids({ liq: true }), ['details', 'alert']);
});

test('the rows for each target: a cell, a TPO block, the price scale', () => {
  assert.deepEqual(ids(), ['details', 'alert']);
  assert.deepEqual(cellMenuItems(place()).map(x => x.label), ['Cell details', 'Alert at 92,350']);
  // On a TPO block the cell's two rows first, then its own under a heading, as they were (labels and what cannot be chosen unchanged).
  const block = cellMenuItems(place({ tpo: TPO }));
  assert.deepEqual(block.map(x => x.id), ['details', 'alert', 'tpo-heading', 'tpo:split', 'tpo:prev', 'tpo:next', 'tpo:fold', 'tpo:reset']);
  assert.deepEqual(block[2], { id: 'tpo-heading', label: 'TPO', heading: true });
  assert.equal(block.find(x => x.id === 'tpo:prev')!.disabled, true);
  // The price scale: the alert and Recenter, never the details (a price, not a cell), whatever the setting.
  assert.deepEqual(ids({ where: 'scale' }), ['alert', 'recenter']);
  assert.deepEqual(ids({ where: 'scale', mode: 'hover', tpo: TPO }), ['alert', 'recenter']);
  // A column between the map and its scale (the liquidation levels, the book's profile): a price and no minute, so the alert alone.
  assert.deepEqual(ids({ where: 'column' }), ['alert']);
  assert.deepEqual(ids({ where: 'column', mode: 'hover', tpo: TPO }), ['alert']);
  // Where the cell has no card (another layer, no picture) the row is left out, not shown disabled; without drawing tools no alert.
  assert.deepEqual(ids({ card: false }), ['alert']);
  assert.deepEqual(ids({ alert: null }), ['details']);
  assert.deepEqual(ids({ card: false, alert: null }), []);
});

test('the setting: Off leaves the details out (the map\'s menu is the alert alone, as before); On hover keeps them in the menu', () => {
  assert.deepEqual(ids({ mode: 'off' }), ['alert']);
  assert.deepEqual(ids({ mode: 'off', tpo: TPO }), ['alert', 'tpo-heading', ...TPO.map(x => x.id)]);
  assert.deepEqual(ids({ mode: 'hover' }), ['details', 'alert']);
  // A touch screen has Off and On: a saved On hover is the menu there, and stays On hover for a mouse.
  assert.equal(cellMode('hover', true), 'menu'); assert.equal(cellMode('hover', false), 'hover');
  assert.equal(cellMode('off', true), 'off'); assert.equal(cellMode('menu', true), 'menu');
});

test('a replay: no alert anywhere (its price is not now\'s), the TPO rows and Recenter kept, and a menu with no row is not opened', () => {
  assert.deepEqual(ids({ replay: true }), ['details']);
  assert.deepEqual(ids({ replay: true, card: false }), [], 'after the moment shown the cell has no card: nothing to open');
  assert.deepEqual(ids({ replay: true, tpo: TPO, card: false }), ['tpo-heading', ...TPO.map(x => x.id)]);
  assert.deepEqual(ids({ replay: true, where: 'scale' }), ['recenter']);
  assert.deepEqual(ids({ replay: true, where: 'column' }), []);
  assert.deepEqual(ids({ replay: true, mode: 'off' }), []);
});

test('a finger\'s box says what a tap opens: details and actions, actions alone, or nothing', () => {
  assert.equal(menuFooter(cellMenuItems(place())), 'Details and actions…');
  assert.equal(menuFooter(cellMenuItems(place({ mode: 'off' }))), 'Actions…');
  assert.equal(menuFooter(cellMenuItems(place({ mode: 'off', alert: null, tpo: TPO }))), 'Actions…');
  assert.equal(menuFooter(cellMenuItems(place({ replay: true, mode: 'off' }))), null, 'a replay with the setting Off: no row, no footer');
  assert.equal(menuFooter([{ id: 'tpo-heading', label: 'TPO', heading: true }]), null, 'a heading alone is no row');
  assert.equal(menuTitle('13:24', '92,350'), '13:24 · 92,350');
});

test('a right drag that has gone DRAG_MIN_PX from its start stays a zoom, even back where it began (only the ends were compared)', () => {
  const start = { x: 100, y: 100 };
  let was = false;
  for (const at of [{ x: 101, y: 100 }, { x: 102, y: 101 }]) was = travelled(was, start, at);
  assert.equal(was, false, 'a wobble under the threshold is still a click');
  for (const at of [{ x: 100 + DRAG_MIN_PX, y: 100 }, { x: 101, y: 100 }, { x: 100, y: 100 }]) was = travelled(was, start, at);
  assert.equal(was, true, 'out and back: a zoom, no menu');
  assert.equal(travelled(false, start, { x: 100, y: 100 + DRAG_MIN_PX - 0.1 }), false);
});

test('a Mac\'s Ctrl+click is its right click; Cmd stays the Range tool\'s; elsewhere Ctrl is the Range tool\'s too', () => {
  assert.equal(macMenuClick({ button: 0, ctrlKey: true, metaKey: false }, true), true);
  assert.equal(macMenuClick({ button: 0, ctrlKey: false, metaKey: true }, true), false);
  assert.equal(macMenuClick({ button: 0, ctrlKey: true, metaKey: true }, true), false);
  assert.equal(macMenuClick({ button: 0, ctrlKey: true, metaKey: false }, false), false);
  assert.equal(macMenuClick({ button: 2, ctrlKey: true, metaKey: false }, true), false);
});

test('the hint shows under a mouse with the setting on the menu until the details are opened from it, then for good on that device', () => {
  const kept = new Map<string, string>(), storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  const hint = new MenuHint(() => storage);
  assert.equal(hint.shows('menu', false), true);
  assert.equal(hint.shows('off', false), false); assert.equal(hint.shows('hover', false), false); assert.equal(hint.shows('menu', true), false);
  hint.retire();
  assert.equal(hint.shows('menu', false), false);
  assert.equal(kept.get(HINT_KEY), '1');
  assert.equal(new MenuHint(() => storage).shows('menu', false), false, 'another page load on the device: still gone');
  // Storage that refuses: the hint goes for this page and nothing throws.
  const refusing = new MenuHint(() => ({ getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } }));
  assert.equal(refusing.shows('menu', false), true); refusing.retire(); assert.equal(refusing.shows('menu', false), false);
  assert.equal(new MenuHint(() => null).shows('menu', false), true);
});

test('Cell details is the person\'s own setting: kept in this browser, never in a layout, three values, the menu by default', () => {
  assert.equal(readCellDetails('off'), 'off'); assert.equal(readCellDetails('menu'), 'menu'); assert.equal(readCellDetails('hover'), 'hover');
  for (const v of [undefined, null, '', 'click', 'Off', 'always', 1, true, {}]) assert.equal(readCellDetails(v), 'menu');
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('cellDetails'));
  assert.equal(savedFields({ cellDetails: 'hover' }).cellDetails, 'hover', 'saved with the page');
  assert.ok(!('cellDetails' in readSettings({ cellDetails: 'hover' })), 'a layout neither carries nor applies it');
});

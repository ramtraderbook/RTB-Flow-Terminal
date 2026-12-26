// What a member sees and presses of the messages that come while the page is closed (src/app/away/view.ts), on a small page, against the made-up server and
// browser of away-world.mts.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ASK_MS, type Away } from '../src/app/away/away.ts';
import type { Can, Device } from '../src/app/away/browser.ts';
import { awayBlock, awayTable } from '../src/app/away/view.ts';
import { FakePage, type FakeElement } from './fake-dom.mts';
import { LINK, settle, START, world } from './away-world.mts';

let page = new FakePage(), off = (): void => {}; const now = Date.now;
beforeEach(() => { page = new FakePage(); off = page.install(); }); afterEach(() => { off(); Date.now = now; });

type World = ReturnType<typeof world>;
interface Seen { root: FakeElement; model: Away; w: World }
/** The switches of a kind, or the table of all, on the page of this device. */
async function shown(what: 'argus' | 'compass' | 'table', device: Device = 'computer', can: Can = 'yes', w = world()): Promise<Seen> {
  Date.now = () => w.clock.now; const model = w.tab(), s = { model, device, can }, root = (what === 'table' ? awayTable(s) : awayBlock(what, 'When it does', { lead: () => [], follows: what === 'argus' }, s)) as unknown as FakeElement; page.body.append(root); await settle(); return { root, model, w };
}
const rows = (root: FakeElement): FakeElement[] => root.querySelectorAll('.field').filter(row => row.querySelector('.name'));
const names = (root: FakeElement): string[] => rows(root).map(row => row.querySelector('.name')!.textContent);
const rowOf = (root: FakeElement, name: string): FakeElement => rows(root).find(row => row.querySelector('.name')!.textContent === name)!;
/** What stands under a place's name. */
const said = (root: FakeElement, name: string): string => rowOf(root, name).querySelector('.desc')!.textContent;
const boxOf = (root: FakeElement, label: string): FakeElement & { checked: boolean; onchange(): void } => root.querySelectorAll('input').find(box => box.ariaLabel === label)! as FakeElement & { checked: boolean; onchange(): void };
async function press(root: FakeElement, label: string): Promise<void> { const box = boxOf(root, label); box.checked = !box.checked; box.onchange(); await settle(); }
const key = (root: FakeElement, words: string): FakeElement | undefined => root.querySelectorAll('button').find(b => b.textContent === words);
const half = (root: FakeElement, label: string): boolean => boxOf(root, label).parent!.classList.contains('waits');

test('nobody sees any of it whom the server has nothing for', async () => {
  for (const what of ['argus', 'compass', 'table'] as const) { const w = world(); w.server.there = false; const { root } = await shown(what, 'computer', 'yes', w); assert.equal(root.hidden, true); assert.equal(root.textContent, ''); }
});
test('no word of Argus without the plan that has him', async () => {
  const w = world(); w.server.may = ['compass']; const table = await shown('table', 'computer', 'yes', w); assert.equal(table.root.hidden, false); assert.doesNotMatch(table.root.textContent, /argus/i); for (const box of table.root.querySelectorAll('input')) assert.doesNotMatch(box.ariaLabel, /argus/i);
  assert.equal((await shown('argus', 'computer', 'yes', w)).root.hidden, true); assert.equal((await shown('compass', 'computer', 'yes', w)).root.hidden, false);
});
test('a computer and an Android phone offer themselves first, an iPhone Telegram', async () => {
  assert.deepEqual(names((await shown('argus')).root), ['This computer', 'Telegram']); assert.deepEqual(names((await shown('argus', 'phone')).root), ['This phone', 'Telegram']); assert.deepEqual(names((await shown('argus', 'iPhone', 'home')).root), ['Telegram', 'This iPhone']);
});
test('an iPhone\'s page outside the Home Screen has the way there in place of a switch', async () => {
  const { root } = await shown('argus', 'iPhone', 'home'), steps = root.querySelector('ol')!; assert.equal(boxOf(root, 'This iPhone'), undefined); assert.equal(steps.hidden, true);
  key(root, 'Show how')!.click(); assert.equal(steps.hidden, false); assert.equal(steps.querySelectorAll('li').length, 4); assert.ok(steps.querySelector('li')!.querySelector('svg'), 'the sign of Share is drawn'); assert.doesNotMatch(steps.textContent, /[{}\n]/);
  key(root, 'Hide')!.click(); assert.equal(steps.hidden, true); assert.ok(key(root, 'Show how'));
  const table = await shown('table', 'iPhone', 'home'); assert.deepEqual(table.root.querySelectorAll('.head').map(h => h.textContent), ['', 'Telegram'], 'no column for what cannot be switched'); assert.ok(key(table.root, 'Show how'));
});
test('Telegram: half way over until Start was pressed there, then on, with the trial right under it', async () => {
  const { root, w, model } = await shown('argus', 'iPhone', 'home'); await press(root, 'Telegram'); assert.equal(half(root, 'Telegram'), true); assert.equal(boxOf(root, 'Telegram').checked, false); assert.equal(boxOf(root, 'Telegram').getAttribute('aria-busy'), 'true'); assert.equal(said(root, 'Telegram'), 'Not finished yet.');
  const open = root.querySelector('a')!; assert.equal(open.getAttribute('href'), LINK); assert.equal(root.querySelectorAll('svg').some(s => s.getAttribute('shape-rendering') !== null), false, 'a phone is not shown a code for its own camera');
  w.server.chat(['argus']); await w.clock.go(ASK_MS); assert.equal(half(root, 'Telegram'), false); assert.equal(boxOf(root, 'Telegram').checked, true); assert.match(root.textContent, /Connected\. An example is in your chat\./);
  assert.match(said(root, 'Telegram'), /^On since .+\.$/); assert.doesNotMatch(said(root, 'Telegram'), /No warning yet/, 'an example is there: nothing says that nothing came');
  const trial = key(root, 'Try it with the page closed')!; assert.equal(trial.closest('.aw-try')!.parent, rowOf(root, 'Telegram').parent, 'under Telegram, not under the iPhone it does not try');
  await model.look(true); assert.equal(key(root, 'Try it with the page closed'), trial, 'the same key: it keeps the focus');
  trial.click(); await settle(); assert.match(root.textContent, /Close or leave the page now/); key(root, 'Cancel')!.click(); await settle(); assert.equal(model.armed, null);
});
test('a computer shows a code for the phone, and the way to its own Telegram; a link that ran out has a new one', async () => {
  const w = world(); w.server.until = 9_000; const { root } = await shown('argus', 'computer', 'yes', w); await press(root, 'Telegram'); assert.ok(root.querySelectorAll('svg').some(s => s.getAttribute('shape-rendering') === 'crispEdges')); assert.equal(root.querySelector('a')!.textContent, 'Or open Telegram here');
  await w.clock.go(12_000); assert.match(root.textContent, /The link has expired\./); assert.equal(half(root, 'Telegram'), false); key(root, 'New link')!.click(); await settle(); assert.equal(half(root, 'Telegram'), true); assert.equal(w.server.of('/telegram').length, 2);
  await press(root, 'Telegram'); assert.equal(half(root, 'Telegram'), false, 'a press on a switch that waits ends it');
});
test('this browser: its example is seen to leave and to arrive, on one line whose lamps come on', async () => {
  const { root, w } = await shown('argus'); assert.equal(said(root, 'This computer'), 'Only in this browser, while it is running.'); await press(root, 'This computer'); const line = root.querySelector('.aw-trip')!; assert.equal(line.dataset.at, 'sent'); assert.equal(boxOf(root, 'This computer').checked, true);
  w.clock.now += 1_264; w.browser.heard!({ lmf: 'rang', tag: 'test|argus', to: 'argus' }); await settle(); assert.equal(root.querySelector('.aw-trip'), line); assert.equal(line.dataset.at, 'here'); assert.match(line.textContent, /Arrived in 1\.3 s\./); assert.match(root.textContent, /Do not disturb/);
  await press(root, 'Telegram'); w.server.chat(['argus']); await w.clock.go(ASK_MS); assert.equal(key(root, 'Try it with the page closed')!.closest('.aw-try')!.parent, rowOf(root, 'Telegram').parent, 'both are on: under the last');
  key(root, 'Try it with the page closed')!.click(); await settle(); assert.match(root.textContent, /leave the browser running/, 'closed as a whole, a computer\'s browser gets nothing');
});
test('what went wrong is said at the place it went wrong, and for the kind it was pressed for', async () => {
  const w = world(); w.browser.says = 'denied'; const { root } = await shown('compass', 'computer', 'yes', w); await press(root, 'This computer'); assert.match(rowOf(root, 'This computer').parent!.textContent, /blocks/); assert.equal(rowOf(root, 'Telegram').parent!.querySelector('.notify-warn'), null); assert.equal(boxOf(root, 'This computer').checked, false);
});
test('the table: what comes, where to, and the other browsers of the member', async () => {
  const w = world(); w.server.places.push({ id: 'old', kind: 'push', rings: ['argus', 'compass'], lang: 'en', since: START - START % 86_400_000, rang: null }); w.server.chat(['argus', 'compass']);
  const { root } = await shown('table', 'computer', 'yes', w); assert.deepEqual(root.querySelectorAll('.head').map(h => h.textContent), ['', 'This computer', 'Telegram']); assert.deepEqual(root.querySelectorAll('.what').map(h => h.textContent), ['Argus warnings', 'Compass signals']); assert.equal(root.querySelectorAll('input').length, 4);
  assert.equal(boxOf(root, 'Argus warnings: Telegram').checked, true); assert.equal(boxOf(root, 'Argus warnings: This computer').checked, false); assert.match(root.textContent, /Telegram: On since .+\. No warning or signal yet\./); assert.match(root.textContent, /Another browser, since .+: Argus warnings, Compass signals/);
  key(root, 'Remove')!.click(); await settle(); assert.deepEqual(w.server.places.map(p => p.kind), ['telegram']); assert.equal(key(root, 'Remove'), undefined);
  await press(root, 'Compass signals: Telegram'); assert.deepEqual(w.server.places[0]!.rings, ['argus']); assert.match(root.textContent, /No warning yet\./);
});
test('a server that cannot be asked, or that has not looked for a while, is said', async () => {
  const w = world(), first = await shown('argus', 'computer', 'yes', w); w.server.chat(['argus']); await first.model.look(true); w.server.up = false;
  const times = (): number => first.root.textContent.split('Could not reach it').length - 1; await press(first.root, 'This computer'); assert.equal(times(), 1, 'at the switch that was pressed'); await first.model.look(true); assert.equal(times(), 1, 'once, although both know it'); assert.ok(key(first.root, 'Try again'));
  w.server.up = true; key(first.root, 'Try again')!.click(); await settle(); assert.doesNotMatch(first.root.textContent, /Could not reach it/); assert.doesNotMatch(first.root.textContent, /last checked/);
  w.server.looked = 6 * 60_000; await first.model.look(true); assert.match(first.root.textContent, /The server last checked at .+\. Messages may arrive late\./);
});
test('what follows is named only where something follows, and each heading has its drawing', async () => {
  const argus = (await shown('argus')).root, compass = (await shown('compass')).root, heads = (root: FakeElement): string[] => root.querySelectorAll('h4').map(h => h.textContent); assert.deepEqual(heads(argus), ['When it does', 'Even when the page is closed', 'Only while the page is open']); assert.deepEqual(heads(compass), ['When it does', 'Even when the page is closed']);
  for (const head of argus.querySelectorAll('.aw-whence')) assert.equal(head.querySelectorAll('.aw-lit').length, 1);
});

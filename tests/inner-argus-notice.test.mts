// The notice of a new warning of Argus (src/app/inner/argus-notice.ts), through the page's own alerts. Every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArgusNotice, FRESH_MS, newsIn, NOTICE_KEY, readKept } from '../src/app/inner/argus-notice.ts';
import type { ArgusKind, ArgusWarning } from '../src/app/inner/files.ts';
import { FlowBook } from '../src/app/flow-book.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import { Alerts, type AlertOut, type Player } from '../src/app/sound/alerts.ts';
import { alertNotes, readSounds, type Note } from '../src/app/sound/rules.ts';
import { initialState } from '../src/app/store.ts';

const MIN = 60_000, NOW = Date.now();
const warning = (ago: number, kind: ArgusKind = 'bigger', more: Partial<ArgusWarning> = {}): ArgusWarning => ({ t: NOW - ago, kind, before: 0.4, after: null, open: 50_000, high: 50_600, low: 49_800, came: null, ...more });
class FakePlayer implements Player { played: Note[][] = []; running = true; play(notes: readonly Note[]): boolean { if (!this.running) return false; this.played.push([...notes]); return true; } async unlock(): Promise<void> { this.running = true; } }
/** What one browser keeps, for all its tabs. */
const shelf = (): { kept: Map<string, string>; getItem(k: string): string | null; setItem(k: string, v: string): void } => { const kept = new Map<string, string>(); return { kept, getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } }; };
/** A tab of the page: its sounds on or off, and Notify, which wants the alert or not and may be another tab's to send. */
function tab(storage = shelf(), o: { sounds?: boolean; notify?: 'here' | 'elsewhere'; open?: boolean } = {}) {
  const state = initialState(), player = new FakePlayer(), sent: string[] = []; state.sounds = readSounds({ on: o.sounds !== false, volume: 1 });
  const alerts = new Alerts({ state }, new FlowBook(), player, () => NOW), out: AlertOut = { wants: p => p === 'argus' && o.notify !== undefined, sends: p => p === 'argus' && o.notify === 'here', deliver: (_, text) => { sent.push(text); return { channels: 1, done: Promise.resolve(true) }; } };
  alerts.out = out; const notice = new ArgusNotice(alerts, () => o.open !== false, storage); return { storage, state, player, alerts, notice, sent };
}

test('it is off until it is chosen, and says nothing before', () => {
  const { notice, player, storage } = tab(); assert.equal(notice.on, false); notice.look([warning(MIN)], NOW); assert.equal(player.played.length, 0); assert.equal(storage.kept.size, 0, 'nothing is kept of it either');
  let told = 0; notice.onChange = () => { told++; }; notice.set(true); assert.equal(notice.on, true); assert.equal(told, 1); notice.look([warning(MIN)], NOW); assert.equal(player.played.length, 1);
});
test('one warning is told once, also when the page is loaded again and when its figures come later', () => {
  const { notice, player, storage, alerts } = tab(); notice.set(true); const bare = { before: null, open: null, high: null, low: null };
  notice.look([warning(MIN, 'wakes', bare)], NOW); notice.look([warning(MIN, 'wakes', bare)], NOW); notice.look([warning(MIN, 'wakes')], NOW + 2 * MIN); assert.equal(player.played.length, 1); assert.equal(alerts.log.length, 1);
  assert.match(alerts.log[0]!.text, /^Argus warns: unusually big hour after a calm one\. Until \d\d:\d\d, up or down\.$/);
  const again = tab(storage); assert.equal(again.notice.on, true, 'the choice is kept'); again.notice.look([warning(MIN, 'wakes')], NOW); assert.equal(again.player.played.length, 0);
  again.notice.look([warning(MIN, 'wakes'), warning(0, 'storm')], NOW); assert.equal(again.player.played.length, 1, 'another one is news');
});
test('one older than five minutes is no news, nor one that is still to come by the clock of the service', () => {
  const { notice, player } = tab(); notice.set(true); notice.look([warning(FRESH_MS + 1), warning(3 * 60 * MIN), warning(-MIN)], NOW); assert.equal(player.played.length, 0);
  assert.deepEqual(newsIn([warning(FRESH_MS), warning(FRESH_MS + 1)], [], NOW).length, 1);
});
test('with Sounds off and Notify off nobody was told: it is said as soon as one of them is on, while it is still news', () => {
  const { notice, player, state, alerts } = tab(shelf(), { sounds: false }); notice.set(true); assert.equal(notice.reaches(false), false); notice.look([warning(MIN)], NOW); assert.equal(alerts.log.length, 0);
  state.sounds = readSounds({ on: true, volume: 1 }); notice.look([warning(MIN)], NOW + MIN); assert.equal(player.played.length, 1);
});
test('Notify sends it, with Sounds off too', () => {
  const { notice, player, sent } = tab(shelf(), { sounds: false, notify: 'here' }); notice.set(true); assert.equal(notice.reaches(false), true); notice.look([warning(MIN)], NOW); notice.look([warning(MIN)], NOW);
  assert.equal(player.played.length, 0); assert.equal(sent.length, 1); assert.match(sent[0]!, /^Argus warns: /);
});
test('where another tab sends, that one answers: hearing it here does not keep the message from going out', () => {
  const storage = shelf(), here = tab(storage, { notify: 'elsewhere' }); here.notice.set(true); here.notice.look([warning(MIN)], NOW); here.notice.look([warning(MIN)], NOW); assert.equal(here.player.played.length, 1, 'heard here once');
  const other = tab(storage, { sounds: false, notify: 'here' }); other.notice.look([warning(MIN)], NOW); assert.equal(other.sent.length, 1); const third = tab(storage); third.notice.look([warning(MIN)], NOW); assert.equal(third.player.played.length, 0, 'told now');
});
test('a burst of other sounds puts it off, no more', () => {
  const { notice, player, alerts } = tab(); notice.set(true); for (let i = 0; i < 4; i++) alerts.script(Date.now(), 'x', 'chime', String(i)); assert.equal(player.played.length, 4);
  notice.look([warning(MIN)], NOW); assert.equal(player.played.length, 4);
  // Ten seconds on there is room again; the notice asks anew with every reading of the list.
  const later = Date.now() + 11_000, now = Date.now; Date.now = () => later; try { notice.look([warning(MIN)], NOW + 11_000); } finally { Date.now = now; } assert.equal(player.played.length, 5);
});
test('a replay is silent, and what came meanwhile is said after it', () => {
  const { notice, player } = tab(); notice.set(true); startReplay(NOW - 60 * MIN); try { notice.look([warning(MIN)], NOW); assert.equal(player.played.length, 0); } finally { stopReplay(); } notice.look([warning(MIN)], NOW); assert.equal(player.played.length, 1);
});
test('without the plan there is neither a notice nor a row for it', () => {
  const { notice, player, alerts } = tab(shelf(), { open: false }); notice.set(true); notice.look([warning(MIN)], NOW); assert.equal(player.played.length, 0); assert.deepEqual(alerts.more!(() => {}), []); assert.deepEqual(alerts.out!.more!(() => {}), []);
  assert.equal(new Alerts({ state: initialState() }, new FlowBook(), new FakePlayer(), () => NOW).more, null, 'and on a page that never loaded this there is none at all');
});
test('what is kept in the browser is read with care', () => {
  assert.deepEqual([null, '', '{', '[]', '{"on":1}', '{"told":3}'].map(readKept), Array.from({ length: 6 }, () => ({ on: false, told: [] }))); assert.deepEqual(readKept('{"on":true,"told":["1|storm",7]}'), { on: true, told: ['1|storm'] });
  const { notice, storage } = tab(); notice.set(true); for (let i = 0; i < 30; i++) notice.look([warning(i * 1_000, 'bigger')], NOW); assert.ok(readKept(storage.getItem(NOTICE_KEY)).told.length <= 20);
});
test('its sound is one of its own, on one pitch: it says neither up nor down', () => {
  const notes = alertNotes('argus', null, 1); assert.equal(notes.length, 3); assert.equal(new Set(notes.map(n => n.freq)).size, 1); assert.ok(notes.every((n, i) => n.gain > 0 && (i === 0 || n.delay > notes[i - 1]!.delay)));
  assert.deepEqual(alertNotes('argus', 'buy', 1), alertNotes('argus', 'sell', 1)); assert.ok(alertNotes('argus', null, 0).every(n => n.gain === 0));
});

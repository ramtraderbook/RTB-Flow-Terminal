// The Plus server's answers about the messages that come while the page is closed (src/app/away/api.ts). Every name and figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addressOf, AwayApi, readAway, type Ask } from '../src/app/away/api.ts';

const NOW = 1_790_000_000_000;
const state = (more: object = {}): object => ({ now: NOW + 5_000, rings: ['compass', 'argus'], push: 'KEY', telegram: 'SomeTestBot', looked: { argus: NOW - 9_000, compass: null }, ways: [
  { id: 'a1', kind: 'push', lang: 'de', rings: ['argus'], since: NOW - 86_400_000, rang: NOW - 60_000 }, { id: 't1', kind: 'telegram', lang: 'en', rings: ['compass', 'argus', 'weather'], since: NOW - 86_400_000, rang: null }], ...more });
type Asked = Parameters<Ask>;
function api(answer: { status: number; body?: unknown } | null, pass: string | null | Promise<string | null> = 'PASS'): { api: AwayApi; asked: Asked[] } {
  const asked: Asked[] = []; return { api: new AwayApi(() => pass, async (...a) => { asked.push(a); return answer && { status: answer.status, body: answer.body ?? null }; }, () => NOW), asked };
}

test('what the server keeps is read as the page uses it, and only what it knows of', () => {
  const read = readAway(state(), NOW)!; assert.deepEqual(read.may, ['argus', 'compass'], 'in one order'); assert.equal(read.skew, 5_000); assert.equal(read.bot, 'SomeTestBot'); assert.deepEqual(read.looked, { argus: NOW - 9_000, compass: null });
  assert.deepEqual(read.ways.map(w => [w.place, w.kinds, w.rang]), [['browser', ['argus'], NOW - 60_000], ['telegram', ['argus', 'compass'], null]]);
  assert.equal(readAway(state({ telegram: null }), NOW)!.bot, null); assert.equal(readAway(state({ telegram: 'a/b?c' }), NOW)!.bot, null, 'no name a link could be made of');
  assert.deepEqual(readAway(state({ ways: [{ id: 'x', kind: 'fax', rings: [], since: 1 }, { kind: 'push' }, null, 7] }), NOW)!.ways, [], 'places it does not know are left out');
  assert.deepEqual(readAway(state({ rings: ['argus'] }), NOW)!.looked, { argus: NOW - 9_000 }, 'nothing of a kind the plan does not have');
  for (const wrong of [null, 'x', [], {}, state({ ways: null }), state({ push: 5 }), state({ now: 'today' }), state({ looked: 1 })]) assert.equal(readAway(wrong, NOW), null);
});

test('it asks with the pass, and without one not at all', async () => {
  const one = api({ status: 200, body: state() }); assert.equal((await one.api.state()).ok, true); assert.deepEqual(one.asked[0], ['', 'PASS', undefined, false]);
  const none = api({ status: 200, body: state() }, null); assert.deepEqual(await none.api.state(), { ok: false, why: 'none' }); assert.equal(none.asked.length, 0);
  const off = api({ status: 200, body: { ok: true } }, null); assert.equal(await off.api.off('a1'), true, 'a place is deleted by its name alone'); assert.deepEqual(off.asked[0], ['/off', null, { id: 'a1' }, true]);
  const soon = api({ status: 200, body: state() }, Promise.resolve('NEXT')); assert.equal((await soon.api.state()).ok, true); assert.equal(soon.asked[0]![1], 'NEXT', 'one that is on its way is waited for');
  const leaving = api({ status: 200, body: {} }); void leaving.api.test('a1', 'argus', true); assert.equal(leaving.asked.length, 1, 'with a pass at hand it asks at once: the page may be gone in a moment');
});

test('why there is no answer: not for this member, gone, asked too often, or out of reach', async () => {
  for (const [answer, why] of [[{ status: 404, body: { error: 'not_found' } }, 'none'], [{ status: 403, body: { error: 'plus_required' } }, 'none'], [{ status: 404, body: { error: 'no_such_way' } }, 'gone'], [{ status: 429 }, 'busy'], [{ status: 409, body: { error: 'no_telegram' } }, 'unreachable'], [{ status: 500 }, 'unreachable'], [{ status: 200, body: 'hello' }, 'unreachable'], [null, 'unreachable']] as const) {
    assert.deepEqual(await api(answer).api.state(), { ok: false, why }, JSON.stringify(answer)); assert.deepEqual(await api(answer).api.kinds('a1', []), { ok: false, why });
  }
});

test('a browser gets its name there with the answer', async () => {
  // What Chrome says of its address (`PushSubscription.toJSON`); the server takes its three parts side by side, and refuses it as it is.
  const said = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc:def', expirationTime: null, keys: { p256dh: 'POINT', auth: 'SECRET' } }, address = addressOf(said)!; assert.deepEqual(address, { endpoint: said.endpoint, p256dh: 'POINT', auth: 'SECRET' });
  for (const part of [{}, { endpoint: said.endpoint }, { ...said, keys: { p256dh: 'POINT' } }, { keys: said.keys }]) assert.equal(addressOf(part as PushSubscriptionJSON), null);
  const one = api({ status: 200, body: { ...state(), id: 'a1' } }), answer = await one.api.browser(address, ['argus'], 'de'); assert.ok(answer.ok); assert.equal(answer.value.id, 'a1');
  assert.deepEqual(one.asked[0], ['/push', 'PASS', { address: { endpoint: said.endpoint, p256dh: 'POINT', auth: 'SECRET' }, rings: ['argus'], lang: 'de' }, false]);
  assert.equal((await api({ status: 200, body: state() }).api.browser(address, [], 'de')).ok, false, 'an answer without the name is none');
});

test('the link for a chat leads to Telegram and nowhere else, and its end is told by this browser\'s clock', async () => {
  const link = 'https://t.me/SomeTestBot?start=Ab_-9', good = { link, until: NOW + 5_000 + 600_000, now: NOW + 5_000 };
  assert.deepEqual(await api({ status: 200, body: good }).api.chat(['argus'], 'en'), { ok: true, value: { link, until: NOW + 600_000 } });
  for (const wrong of ['https://t.me.example/SomeTestBot?start=Ab', 'javascript:alert(1)', 'http://t.me/SomeTestBot?start=Ab', 'https://t.me/SomeTestBot?start=Ab&x=1', 'https://t.me/SomeTestBot', 5]) assert.equal((await api({ status: 200, body: { ...good, link: wrong } }).api.chat(['argus'], 'en')).ok, false, String(wrong));
  assert.equal((await api({ status: 200, body: { link, until: NOW } }).api.chat(['argus'], 'en')).ok, false);
});

test('an example says how it went, and outlives the page when that is going', async () => {
  const one = api({ status: 200, body: { test: 'sent' } }); assert.deepEqual(await one.api.test('a1', 'argus', true), { ok: true, value: 'sent' }); assert.deepEqual(one.asked[0], ['/test', 'PASS', { id: 'a1', ring: 'argus' }, true]);
  assert.deepEqual(await api({ status: 200, body: { test: 'perhaps' } }).api.test('a1', 'argus'), { ok: false, why: 'unreachable' });
});

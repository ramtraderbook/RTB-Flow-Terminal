// The $100 plan's files (src/app/inner/): their forms, the link they are read under, when they are asked for, and that nothing is asked for or
// held without a pass of that plan. A made-up service on a clock of the test's; nothing reaches the network, and every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { ABSENT_MS, FAILED_MS, Feed, FeedDays, FeedReader, feedLinkRequest, feedUrl } from '../src/app/inner/feed.ts';
import { InnerFeeds } from '../src/app/inner/feeds.ts';
import { readArgus, readSkiron, readSkironDay, skironEdge, skironStep } from '../src/app/inner/files.ts';
import { DataLink, type LinkRequest } from '../src/app/plus/link.ts';
import { linkedPositionsFetch, type PositionsFetch } from '../src/app/positions/source.ts';
import { LIQ_LEVELS_URL } from '../src/app/liq-url.ts';
import type { LiqAnswer, LiqFetch } from '../src/app/liq-history.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR, T = Date.UTC(2026, 11, 22, 14), LEVELS_URL = 'https://levels.example/v1/btc/liquidations.json', AT = 'https://levels.example/v1/plus/btc/';
const map = (t = T, more: Record<string, unknown> = {}): Record<string, unknown> => ({ v: 1, t, mark: 50_000, first: 49_000, step: 0.01, sell: [30, 10, 0, 0], buy: [0, 0, 20, 30], past: [5, 0, 0, 5], unit: 100, ...more });
const settled = async (): Promise<void> => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

test('a map is taken whole or not at all', () => {
  const m = readSkiron(map())!; assert.equal(m.t, T); assert.deepEqual(m.past, [5, 0, 0, 5]);
  assert.ok(Math.abs(skironEdge(m, 1) - 49_000 * Math.exp(0.01)) < 1e-6); assert.equal(skironStep(m, 49_000), 0); assert.equal(skironStep(m, 49_600), 1); assert.equal(skironStep(m, 48_999), -1); assert.equal(skironStep(m, 52_000), -1);
  for (const bad of [null, [], 'x', map(T, { v: 2 }), map(T, { sell: [1, 2, 3] }), map(T, { sell: [30, 10, 0, -1] }), map(T, { step: 0 }), map(T, { first: 0 }), map(T, { past: [1, 2, 3] }), map(T, { sell: [90, 10, 0, 0] }), map(T, { mark: null }), map(NaN)]) assert.equal(readSkiron(bad), null, JSON.stringify(bad));
  assert.ok(readSkiron(map(T, { sell: [31, 11, 1, 1] })), 'whole numbers may miss their sum by a step each');
});
test('a day holds its own hours, in order', () => {
  const from = Date.UTC(2026, 11, 22), day = (maps: unknown[], more: Record<string, unknown> = {}): unknown => ({ v: 1, day: '2026-12-22', maps, none: [from + HOUR, from + 2 * DAY, 'x'], ...more });
  const d = readSkironDay(day([map(from), map(from + 2 * HOUR)]), '2026-12-22')!; assert.equal(d.maps.length, 2); assert.deepEqual(d.none, [from + HOUR]);
  assert.equal(readSkironDay(day([map(from + 2 * HOUR), map(from)]), '2026-12-22'), null, 'out of order'); assert.equal(readSkironDay(day([map(from + DAY)]), '2026-12-22'), null, 'another day’s');
  assert.equal(readSkironDay(day([]), '2026-12-21'), null, 'not the day asked for'); assert.equal(readSkironDay(day([{}]), '2026-12-22'), null); assert.deepEqual(readSkironDay(day([], { none: undefined }), '2026-12-22'), { day: '2026-12-22', maps: [], none: [] });
});
test('a warning of a kind this page does not know is left out, the others stand in order', () => {
  const w = (t: number, more: Record<string, unknown> = {}): unknown => ({ t, kind: 'bigger', before: 0.4, after: 1.2, open: 50_000, high: 51_000, low: 49_900, came: true, ...more });
  const f = readArgus({ v: 1, since: T, checked: T + HOUR, warnings: [w(T + 3 * HOUR, { kind: 'storm', after: null, came: null }), w(T), w(T + HOUR, { kind: 'news' })] })!;
  assert.deepEqual(f.warnings.map(x => [x.t, x.kind, x.after, x.came]), [[T, 'bigger', 1.2, true], [T + 3 * HOUR, 'storm', null, null]]);
  for (const bad of [null, { v: 2, since: 1, checked: 1, warnings: [] }, { v: 1, since: 1, warnings: [] }, { v: 1, since: 1, checked: 1, warnings: [{ kind: 'bigger' }] }]) assert.equal(readArgus(bad), null);
});

/** A reader over a clock, a pass and a service of the test's; `near`: the files beside the page, by name. */
function reader(answer: (url: string) => LiqAnswer | 'lost', near: Record<string, unknown> | null = null) {
  const s = { pass: null as string | null, now: T + 10 * 60_000, asked: [] as string[], sealed: [] as boolean[], refused: [] as string[] };
  const fetch: PositionsFetch = async (url, _pass, sealed) => { s.asked.push(url.replace(AT, '')); s.sealed.push(sealed); const a = answer(url.replace(AT, '')); if (a === 'lost') throw new TypeError('no answer'); return a; };
  const read = new FeedReader({ pass: () => s.pass, refused: p => { s.refused.push(p); }, levelsUrl: () => LEVELS_URL, near: () => near ? 'inner/' : null }, fetch, async url => { const f = near?.[url]; if (f === undefined) throw new Error('404'); return f; }, () => s.now);
  return { s, read };
}
test('nothing is asked for and nothing held without a pass of the plan', async () => {
  assert.equal(feedUrl(LEVELS_URL, 'skiron-maps/2026-12-22'), `${AT}skiron-maps/2026-12-22.json`); assert.equal(feedUrl('https://levels.example/x.json', 'skiron'), null);
  const { s, read } = reader(() => ({ status: 200, body: map() })), feed = new Feed(read, 'skiron', readSkiron, 20_000); let told = 0; feed.listen(() => { told++; });
  feed.want(); await settled(); assert.equal(s.asked.length, 0); assert.equal(feed.state, 'locked');
  s.pass = 'A'; feed.want(); assert.equal(feed.state, 'loading'); await settled(); assert.equal(feed.state, 'ready'); assert.equal(feed.value!.t, T); assert.ok(told >= 2);
  feed.want(); await settled(); assert.equal(s.asked.length, 1, 'not before it is due'); s.now += 20_000; feed.want(); await settled(); assert.equal(s.asked.length, 2);
  s.pass = null; assert.equal(feed.value, null, 'gone with the pass, before anything is asked'); feed.want(); assert.equal(feed.state, 'locked');
  s.pass = 'B'; assert.equal(feed.value, null, 'nor is it there for the next pass'); feed.want(); await settled(); assert.equal(s.asked.length, 3);
});
test('what is held stands while a newer one fails to come, and an absent file is left alone for a while', async () => {
  let now: LiqAnswer | 'lost' = { status: 200, body: map() }; const { s, read } = reader(() => now), feed = new Feed(read, 'skiron', readSkiron, 20_000); s.pass = 'A'; feed.want(); await settled();
  now = 'lost'; s.now += 20_000; feed.want(); await settled(); assert.equal(feed.state, 'ready'); assert.equal(feed.value!.t, T); const n = s.asked.length; s.now += FAILED_MS - 1; feed.want(); await settled(); assert.equal(s.asked.length, n); s.now += 1; feed.want(); await settled(); assert.equal(s.asked.length, n + 1);
  const none = reader(() => ({ status: 404, body: null })), other = new Feed(none.read, 'argus', readArgus, 30_000); none.s.pass = 'A'; other.want(); await settled(); assert.equal(other.state, 'absent'); none.s.now += ABSENT_MS - 1; other.want(); await settled(); assert.equal(none.s.asked.length, 1);
  const odd = reader(() => ({ status: 200, body: { v: 9 } })), wrong = new Feed(odd.read, 'argus', readArgus, 30_000); odd.s.pass = 'A'; wrong.want(); await settled(); assert.equal(wrong.state, 'failed'); assert.equal(wrong.value, null);
});
test('a refused pass is given back and never used again', async () => {
  const { s, read } = reader(() => ({ status: 403, body: { error: 'plus_required' } })), feed = new Feed(read, 'skiron', readSkiron, 20_000); s.pass = 'A'; feed.want(); await settled(); assert.deepEqual(s.refused, ['A']); assert.equal(feed.state, 'locked');
  s.now += DAY; feed.want(); await settled(); assert.equal(s.asked.length, 1); s.pass = 'B'; feed.want(); await settled(); assert.equal(s.asked.length, 2);
});
test('on this computer a file beside the page stands in, for a member too alone', async () => {
  const { s, read } = reader(() => ({ status: 403, body: { error: 'plus_required' } }), { 'inner/skiron.json': map(), 'inner/skiron-maps/2026-12-22.json': { v: 1, day: '2026-12-22', maps: [map()], none: [] } });
  const feed = new Feed(read, 'skiron', readSkiron, 20_000), days = new FeedDays(read, 'skiron-maps', readSkironDay, 60_000); feed.want(); await settled(); assert.equal(feed.state, 'locked');
  s.pass = 'A'; feed.want(); days.want(['2026-12-22']); await settled(); assert.equal(feed.state, 'ready'); assert.equal(days.get('2026-12-22')!.maps.length, 1); assert.deepEqual(s.refused, []);
});
test('days: the newest first, three at once, one long over read once, today’s again', async () => {
  const { s, read } = reader(url => ({ status: 200, body: { v: 1, day: url.slice(12, 22), maps: [], none: [] } })), days = new FeedDays(read, 'skiron-maps', readSkironDay, 60_000), wanted = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'];
  s.pass = 'A'; days.want(wanted); assert.deepEqual(s.asked, ['skiron-maps/2026-12-22.json', 'skiron-maps/2026-12-21.json', 'skiron-maps/2026-12-20.json']); assert.deepEqual(s.sealed, [false, true, true]); await settled();
  days.want(wanted); await settled(); assert.equal(s.asked.length, 5); assert.equal(days.state('2026-12-18'), 'ready'); s.now += 60_000; days.want(wanted); await settled(); assert.equal(s.asked.length, 6); assert.equal(s.asked[5], 'skiron-maps/2026-12-22.json');
  s.pass = null; assert.equal(days.get('2026-12-22'), null); days.want(wanted); s.pass = 'A'; assert.equal(days.get('2026-12-22'), null, 'gone with the pass');
});

test('they are read under the plan’s own link, which the levels service itself hands out for the pass', async () => {
  const levels = new URL(LIQ_LEVELS_URL).origin, own = `/v1/k/${'z'.repeat(43)}/`, asks: [string, string][] = [], reads: [string, string | null | undefined][] = [];
  const ask: LinkRequest = async (url, pass) => { asks.push([url, pass]); return { status: 200, body: { link: own, until: T + 6 * HOUR, now: T } }; };
  const service: LiqFetch = async (url, pass) => { reads.push([url, pass]); return { status: 200, body: map() }; };
  const link = new DataLink(undefined, feedLinkRequest(() => LIQ_LEVELS_URL, ask), () => T), read = linkedPositionsFetch(link, () => service);
  const got = await read(`${levels}/v1/plus/btc/skiron.json`, 'v1.member.sig', false); assert.equal(got.status, 200); assert.deepEqual(asks, [[`${levels}/v1/plus/btc/live-link.json`, 'v1.member.sig']]); assert.deepEqual(reads, [[`${levels}${own}plus/btc/skiron.json`, null]], 'no pass is sent with the file');
  await read(`${levels}/v1/plus/btc/argus.json`, 'v1.member.sig', false); assert.equal(asks.length, 1, 'one link for all of them');
  // A levels address that may not have the pass is not asked, and an answer that is no link is none.
  assert.equal((await feedLinkRequest(() => 'https://elsewhere.example/v1/btc/liquidations.json', ask)('x', 'v1.member.sig')).status, 403); assert.equal(asks.length, 1);
  for (const bad of [`https://elsewhere.example${own}`, '/v1/k/short/', undefined]) assert.equal((await feedLinkRequest(() => LIQ_LEVELS_URL, async () => ({ status: 200, body: { link: bad, until: T + HOUR, now: T } }))('x', 'v1.member.sig')).body, null);
});
test('a feed is asked for only while somebody wants it', async () => {
  const { s, read } = reader(url => ({ status: 200, body: url === 'skiron.json' ? map() : { v: 1, since: T, checked: T, warnings: [] } })), feeds = new InnerFeeds(read); let shown = false; s.pass = 'A';
  try {
    feeds.demand('skiron', () => shown); feeds.demand('argus', () => true); await settled(); assert.deepEqual(s.asked, ['argus.json']); shown = true; feeds.tick(); await settled(); assert.deepEqual(s.asked, ['argus.json', 'skiron.json']);
    s.pass = null; feeds.tick(); assert.equal(feeds.open, false); assert.equal(feeds.skiron.value, null); assert.equal(feeds.argus.state, 'locked');
  } finally { feeds.stop(); }
});
test('what else Argus said is a file of its own, asked for while its stripe or its list is there, and the warnings stand without it', async () => {
  let there = false; const { s, read } = reader(url => url === 'argus.json' ? { status: 200, body: { v: 1, since: T, checked: T, warnings: [] } } : there ? { status: 200, body: { v: 1, since: T, checked: T, news: [{ t: T, kind: 'market', side: 'down', coin: null, change: -0.02, span: 15 }] } } : { status: 404, body: null }), feeds = new InnerFeeds(read); let shown = false; s.pass = 'A';
  try {
    feeds.demand('argus', () => true); feeds.demand('news', () => shown); await settled(); assert.deepEqual(s.asked, ['argus.json']);
    shown = true; feeds.tick(); await settled(); assert.deepEqual(s.asked, ['argus.json', 'argus-news.json']); assert.equal(feeds.news.state, 'absent'); assert.equal(feeds.argus.state, 'ready');
    there = true; s.now += ABSENT_MS; feeds.tick(); await settled(); assert.equal(feeds.news.state, 'ready'); assert.equal(feeds.news.value!.news[0]!.kind, 'market'); const n = s.asked.filter(f => f === 'argus-news.json').length; s.now += 29_000; feeds.tick(); await settled(); assert.equal(s.asked.filter(f => f === 'argus-news.json').length, n); s.now += 1_000; feeds.tick(); await settled(); assert.equal(s.asked.filter(f => f === 'argus-news.json').length, n + 1, 'every thirty seconds');
    s.pass = null; assert.equal(feeds.news.value, null, 'gone with the pass');
  } finally { feeds.stop(); }
});
test('no map, no warning and no Horizon is among what the site serves', () => { assert.deepEqual(readdirSync('src/app/public', { recursive: true }).map(String).filter(f => /skiron|argus|horizon|^inner/i.test(f)), []); });

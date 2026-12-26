// What Argus has said beside its warnings (src/app/inner/argus-news.ts) and in what words (argus-news-words.ts, argus-stripe-words.ts). Every figure and every event is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeZone } from '../src/app/format.ts';
import { setLanguage } from '../src/app/i18n.ts';
import { agoOf, arrowOf, newOf, newsAt, NEWS_MS, seenUpTo, stripeAt, type NoNews, type Stands } from '../src/app/inner/argus-news.ts';
import { newsLines, newsWords, stripeTip } from '../src/app/inner/argus-news-words.ts';
import { argusNow, OVERDUE_MS, placeOf } from '../src/app/inner/argus-state.ts';
import { changeWords, moveOf, spanOf, stripeWords } from '../src/app/inner/argus-stripe-words.ts';
import type { Says } from '../src/app/inner/argus-words.ts';
import { NEWS_KINDS, readArgusNews, type ArgusNews, type ArgusWarning, type NewsFile, type NewsKind } from '../src/app/inner/files.ts';

setTimeZone('utc');
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, T = Math.floor(Date.now() / DAY) * DAY + 10 * HOUR;
const one = (t: number, kind: NewsKind = 'flow-spot', more: Partial<ArgusNews> = {}): ArgusNews => ({ t, kind, side: 'down', coin: null, change: -0.0051, span: 1, ...more });
const file = (news: ArgusNews[], checked: number): NewsFile => ({ since: T - 14 * DAY, checked, news });
const warning = (t: number): ArgusWarning => ({ t, kind: 'bigger', before: 0.4, after: null, open: 50_000, high: 50_600, low: 49_800, came: null });
const says = (warnings: ArgusWarning[], at: number, checked = at): Says => argusNow({ since: T, checked, warnings }, at);
/** What stands there at `at`, both lists looked at just now. */
const at = (now: number, news: ArgusNews[], warnings: ArgusWarning[] = []): ReturnType<typeof stripeAt> => stripeAt(says(warnings, now), warnings.filter(w => w.t <= now), file(news, now), now);

test('the list of news is taken whole or not at all, and a kind this page does not know is left out', () => {
  const raw = { v: 1, since: T - DAY, checked: T, news: [{ t: T - MIN, kind: 'flow-spot', side: 'down', coin: 'BTC', change: -0.0051, span: 1 }, { t: T - HOUR, kind: 'holds', side: 'up', coin: 'ABC', change: 0.02, span: 15 }] };
  assert.deepEqual(readArgusNews(raw), { since: T - DAY, checked: T, news: [raw.news[1], raw.news[0]] }, 'the oldest first');
  for (const bad of [null, [], { ...raw, v: 2 }, { ...raw, checked: null }, { ...raw, since: 'x' }, { ...raw, news: {} }, { ...raw, news: [{ kind: 'flow-spot' }] }, { ...raw, news: [7] }]) assert.equal(readArgusNews(bad), null);
  const list = (n: object): readonly ArgusNews[] => readArgusNews({ ...raw, news: [{ t: T, ...n }] })!.news;
  assert.equal(list({ kind: 'moon' }).length, 0); assert.equal(list({ kind: 'leads', side: 'up', coin: null }).length, 0, 'one coin, and not said which'); assert.equal(list({ kind: 'leads', side: 'up', coin: '<b>' }).length, 0);
  assert.deepEqual(list({ kind: 'alts', side: 'sideways', change: 0.05, span: null }), [{ t: T, kind: 'alts', side: null, coin: null, change: null, span: null }], 'a change without its time says nothing');
  assert.deepEqual(list({ kind: 'book', side: 'up' }), [{ t: T, kind: 'book', side: 'up', coin: null, change: null, span: null }]);
});

test('news stands for a quarter of an hour, then only how long ago the last word was', () => {
  const news = [one(T)]; assert.deepEqual(at(T + MIN, news).stands, { what: 'news', news: news[0] }); assert.equal(at(T + MIN, news).wait, NEWS_MS - MIN);
  assert.equal(at(T + NEWS_MS - 1, news).stands.what, 'news'); assert.deepEqual(at(T + NEWS_MS, news).stands, { what: 'last', t: T, ago: { n: 15, unit: 'min' } });
  assert.equal(at(T + 20 * MIN + 5_000, news).wait, MIN - 5_000, 'the next minute'); assert.deepEqual(at(T + 3 * HOUR + 7 * MIN, news).stands, { what: 'last', t: T, ago: { n: 3, unit: 'h' } });
  assert.equal(at(T - 1, news).stands.what, 'none', 'nothing of what is yet to come');
});
test('a warning keeps the stripe for its whole hour, whatever else happens', () => {
  const w = [warning(T)], during = at(T + 18 * MIN, [one(T + 10 * MIN)], w); assert.deepEqual(during.stands, { what: 'warning', t: T, left: 42, than: 'hour' }); assert.equal(during.missed, T + 10 * MIN); assert.equal(during.wait, MIN);
  assert.equal(at(T + 18 * MIN, [one(T + 2 * MIN)], w).missed, 0, 'what is no news any more lights nothing'); assert.equal(at(T + 18 * MIN, [one(T + 10 * MIN, 'steady')], w).missed, 0, 'nor what is in the list alone');
  // What it will be bigger than, as its kind is measured: one of them by the hour before, the others by what is usual, and those two are the greater claim.
  const than = (...kinds: ArgusWarning['kind'][]): unknown => { const { stands } = at(T + 18 * MIN, [], kinds.map((kind, i) => ({ ...warning(T + i * MIN), kind }))); return stands.what === 'warning' && stands.than; };
  assert.equal(than('bigger'), 'hour'); assert.equal(than('wakes'), 'usual'); assert.equal(than('storm'), 'usual'); assert.equal(than('bigger', 'wakes'), 'usual');
  assert.equal(at(T + HOUR, [one(T + 50 * MIN)], w).stands.what, 'news'); assert.deepEqual(at(T + HOUR, [], w).stands, { what: 'last', t: T, ago: { n: 1, unit: 'h' } }, 'a warning is an alert too');
  // Argus has not looked for a while: the warning still holds.
  assert.equal(stripeAt(says(w, T + 40 * MIN, T), w, file([], T), T + 40 * MIN).stands.what, 'warning');
});
test('of several at once the newest stands, and the lamp knows of the last one that does not', () => {
  const news = [one(T, 'liquidations'), one(T + MIN), one(T + 2 * MIN, 'large'), one(T + 3 * MIN, 'alts-volume')], now = at(T + 4 * MIN, news);
  assert.deepEqual(now.stands, { what: 'news', news: news[3] }); assert.equal(now.missed, T + MIN); assert.equal(at(T + 30_000, news).missed, 0);
  for (const kind of NEWS_KINDS) assert.equal(at(T + MIN, [one(T, kind)]).stands.what, ['flow-spot', 'flow-perp', 'liquidations', 'alts-volume', 'alts', 'market'].includes(kind) ? 'news' : 'last', kind);
});
test('it says so when Argus cannot be reached or has not looked for twenty minutes, and nothing while it does not know', () => {
  const stands = (s: Says, news: NewsFile | NoNews, now = T + 5 * HOUR): string => stripeAt(s, [], news, now).stands.what, fine = says([], T + 5 * HOUR), old = [one(T)];
  assert.equal(stands(fine, file(old, T + 5 * HOUR)), 'last'); assert.equal(stands('missing', file(old, T + 5 * HOUR)), 'offline'); assert.equal(stands(fine, 'missing'), 'offline');
  assert.equal(stands(fine, file(old, T + 5 * HOUR - OVERDUE_MS)), 'last'); assert.equal(stands(fine, file(old, T + 5 * HOUR - OVERDUE_MS - 1)), 'offline'); assert.equal(stands(says([], T + 5 * HOUR, T + 5 * HOUR - OVERDUE_MS - 1), file(old, T + 5 * HOUR)), 'offline');
  assert.equal(stands('missing', file([one(T + 5 * HOUR - MIN)], T + 5 * HOUR)), 'news', 'what it does know, it says'); assert.equal(stands('loading', file(old, T)), 'rests'); assert.equal(stands(fine, 'loading'), 'rests'); assert.equal(stands('replay', file(old, T)), 'rests');
  assert.equal(at(T + HOUR, []).stands.what, 'none');
  // It goes over by itself, with no new file to say so.
  const later = stripeAt(says([], T + 5 * HOUR), [], file(old, T + 5 * HOUR - 19 * MIN), T + 5 * HOUR); assert.equal(later.wait, MIN + 1);
});
test('where there is no list of news at all the warnings stand by themselves, and nothing is said of what is not known', () => {
  const now = T + 5 * HOUR, alone = (warnings: ArgusWarning[], checked = now): ReturnType<typeof stripeAt> => stripeAt(says(warnings, now, checked), warnings, 'absent', now);
  assert.deepEqual(alone([]).stands, { what: 'none' }); assert.deepEqual(alone([warning(T)]).stands, { what: 'none' }, 'not how long ago: it may have said something else since'); assert.equal(alone([warning(T)]).missed, 0);
  assert.deepEqual(alone([warning(now - 18 * MIN)]).stands, { what: 'warning', t: now - 18 * MIN, left: 42, than: 'hour' }); assert.equal(alone([], now - OVERDUE_MS - 1).stands.what, 'offline', 'Argus itself has not looked'); assert.equal(stripeAt('missing', [], 'absent', now).stands.what, 'offline');
});
test('only what is new runs in, once', () => {
  const news = at(T + MIN, [one(T)]).stands, name = newOf(news, T + MIN); assert.ok(name); assert.equal(newOf(at(T + 2 * MIN, [one(T)]).stands, T + 2 * MIN), name, 'the same one'); assert.equal(newOf(news, T + NEWS_MS), '');
  const hour = at(T + 5 * MIN, [one(T)], [warning(T)]).stands, warned = newOf(hour, T + 5 * MIN); assert.ok(warned); assert.notEqual(warned, name); assert.equal(newOf(at(T + 6 * MIN, [], [warning(T)]).stands, T + 6 * MIN), warned, 'the minutes only count on');
  assert.equal(newOf(at(T + 40 * MIN, [], [warning(T)]).stands, T + 40 * MIN), '', 'a page opened late finds it standing'); assert.equal(newOf(at(T + 5 * HOUR, [one(T)]).stands, T + 5 * HOUR), '');
});
test('the lamp stays out once the list was looked at, also after the page is opened again', () => {
  const kept = (text: string | null): number => seenUpTo({ getItem: () => text }); assert.equal(kept(null), 0); assert.equal(kept(String(T)), T); assert.equal(kept('soon'), 0); assert.equal(seenUpTo(null), 0); assert.equal(seenUpTo({ getItem: () => { throw new Error('no storage here'); } }), 0);
});
test('a replay knows of no news that came later', () => { const f = file([one(T), one(T + HOUR), one(T + 2 * HOUR)], T + 3 * HOUR); assert.equal(newsAt(f, T + HOUR).length, 2); assert.equal(newsAt(f, T - 1).length, 0); assert.equal(newsAt(f, T + DAY), f.news); });
test('ages: minutes, hours from the first one on, days from the second', () => assert.deepEqual([0, 59 * MIN, HOUR, 47 * HOUR, 2 * DAY, 13 * DAY + HOUR].map(agoOf), [{ n: 0, unit: 'min' }, { n: 59, unit: 'min' }, { n: 1, unit: 'h' }, { n: 47, unit: 'h' }, { n: 2, unit: 'days' }, { n: 13, unit: 'days' }]));

test('the stripe has its words in several lengths, the fullest first', () => {
  const words = (s: Stands): string[] => stripeWords(s), n = one(T);
  assert.deepEqual(words({ what: 'news', news: n }), ['HEAVY BTC SELLING · −0.5 % IN 1 MIN', 'BTC SELLING · −0.5 % IN 1 MIN', 'HEAVY BTC SELLING', 'BTC SELLING']);
  // Bigger than what comes with the room; never "big", which everyone measures by another ruler.
  const inThree = (text: string): string[] => [`${text} · 42 MIN LEFT`, `${text} · 42 MIN`, `${text} · 42'`], tail = [...inThree('BIGGER BTC MOVE LIKELY'), ...inThree('BIGGER MOVE LIKELY').slice(1), 'BIGGER MOVE LIKELY'];
  assert.deepEqual(words({ what: 'warning', t: T, left: 42, than: 'hour' }), [...inThree('BTC MOVE LIKELY BIGGER THAN LAST HOUR'), ...tail]);
  assert.deepEqual(words({ what: 'warning', t: T, left: 42, than: 'usual' }), [...inThree('BTC MOVE LIKELY BIGGER THAN USUAL'), ...tail]);
  assert.deepEqual(words({ what: 'last', t: T, ago: { n: 3, unit: 'h' } }), ['ARGUS · LAST ALERT 3 H AGO', 'ARGUS · 3 H AGO', 'ARGUS']); assert.deepEqual(words({ what: 'last', t: T, ago: { n: 2, unit: 'days' } })[0], 'ARGUS · LAST ALERT 2 DAYS AGO');
  assert.deepEqual(words({ what: 'offline' }), ['ARGUS · OFFLINE', 'ARGUS']); assert.deepEqual(words({ what: 'none' }), ['ARGUS']); assert.deepEqual(words({ what: 'rests' }), ['ARGUS']);
  assert.deepEqual(words({ what: 'news', news: one(T, 'alts-volume', { change: null, span: null }) }), ['HEAVY ALTCOIN SELLING', 'ALTCOIN SELLING']);
  setLanguage('tr', { offline: 'çevrimdışı' }); assert.equal(words({ what: 'offline' })[0], 'ARGUS · ÇEVRİMDIŞI'); setLanguage('en');
});
test('a change is said with its time, on the stripe with one decimal unless it is smaller than that', () => {
  const c = (change: number, span: number, short = false): string => changeWords(one(T, 'alts', { change, span }), short);
  assert.equal(c(-0.0052, 1), '−0.52 % in 1 min'); assert.equal(c(0.0573, 60), '+5.73 % in 1 h'); assert.equal(c(0.0573, 60, true), '+5.7 % in 1 h'); assert.equal(c(0.0004, 1, true), '+0.04 % in 1 min'); assert.equal(c(0.00001, 15, true), '0.00 % in 15 min'); assert.equal(c(-0.0619, 240), '−6.19 % in 4 h'); assert.equal(c(1.25, 90, true), '+125 % in 90 min');
});
test('every kind has a sentence for either side and for none, and an arrow only where the side is plain', () => {
  const said = new Set<string>();
  for (const kind of NEWS_KINDS) for (const side of ['up', 'down', null] as const) {
    const n = one(T, kind, { side, coin: 'ABC' }), all = [newsWords(n), ...stripeWords({ what: 'news', news: n })]; said.add(newsWords(n));
    for (const text of all) { assert.doesNotMatch(text, /\bwill\b|\bsignal|accura|\bquiet\b|\bbuy\b|\bsell\b|\bprofit|\bcockpit\b|likely/i, text); assert.ok(text.trim() === text && text.length > 0); }
    assert.equal(arrowOf(n), ['book', 'holds', 'lags', 'interest', 'absorbed'].includes(kind) ? null : side, kind);
  }
  assert.ok(said.size >= 28, 'the two sides differ'); assert.match(newsLines(one(T, 'liquidations')), /^Many Bitcoin longs liquidated\n−0\.51 % in 1 min · \w+ \d+ 10:00$/); assert.match(newsLines(one(T, 'book', { side: 'up', change: null, span: null })), /^More Bitcoin orders wait near the price\n\w+ \d+ 10:00$/);
});
test('the tip has the whole sentence with its time, and says what the lamp means while it is lit', () => {
  const now = T + 5 * MIN, news = at(now, [one(T)]), tip = (s: Stands, about: Says, last: ArgusNews | ArgusWarning | null = null, checked: number | null = now, lamp = false): string => stripeTip(s, about, last, checked, lamp);
  assert.match(tip(news.stands, says([], now)), /^Heavy Bitcoin selling on the spot market\n−0\.51 % in 1 min · \w+ \d+ 10:00$/); assert.match(tip(news.stands, says([], now), null, now, true), /\nSomething else has happened too\. Press for the list\.$/);
  const w = [warning(T)]; assert.match(tip(at(now, [], w).stands, says(w, now)), /55 min left/); assert.match(tip({ what: 'last', t: T, ago: agoOf(3 * HOUR) }, says([], now), w[0]!), /^Bigger move than the last hour\n\w+ \d+ 10:00$/);
  assert.match(tip({ what: 'offline' }, says([], now), null, T), /10:00/); assert.match(tip({ what: 'offline' }, 'missing', null, null), /cannot/); assert.match(tip({ what: 'rests' }, 'replay'), /replay/); assert.doesNotMatch(tip({ what: 'none' }, says([], now)), /clear|calm|quiet/i);
  assert.equal(moveOf(one(T, 'alts', { change: null })), ''); assert.equal(spanOf(one(T, 'alts', { span: 15 })), 'in 15 min'); assert.equal(spanOf(one(T, 'alts', { span: 60 })), 'in 1 h'); assert.equal(spanOf(one(T, 'alts', { span: null })), '');
});
test('a row brings its place beside the panel where that stands over the middle of the chart', () => {
  const plot = { x: 300, w: 800 }, view = { t0: T - 90 * HOUR, t1: T + 10 * HOUR }, to = (ago: number, panel: { left: number; right: number } | null): number | null => placeOf(T - ago, T, view, plot, panel);
  assert.equal(to(50 * HOUR, null), 0.5); assert.equal(to(50 * HOUR, { left: 900, right: 1280 }), 0.5, 'it does not stand there');
  assert.equal(to(50 * HOUR, { left: 340, right: 720 }), (800 - 190) / 800); assert.equal(to(50 * HOUR, { left: 660, right: 1040 }), 180 / 800); assert.equal(to(50 * HOUR, { left: 300, right: 1100 }), 0.5, 'it covers all of it');
  // Just now: the chart stays at its live edge, unless the panel stands over that; then the moment goes near the right end of what is free.
  assert.equal(to(MIN, null), null); assert.equal(to(MIN, { left: 340, right: 720 }), null); assert.equal(to(MIN, { left: 900, right: 1280 }), 0.8); assert.equal(to(MIN, { left: 660, right: 1040 }), 0.8 * 360 / 800);
  assert.equal(placeOf(T - MIN, T, { t0: T - 300 * HOUR, t1: T - 200 * HOUR }, plot, null), 0.8, 'the chart is somewhere in the past');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { DAY, emptyDays, type Days } from '../src/app/macro/candles.ts';
import {
  CARRY_DAYS, SIGNALS, closeDoes, compassOn, crestsOf, dayOnWay, directionOn, doorsToday, edgesAhead, edgesOn, followedBy, heldOf, holdingOn, isLow, lastIn, openDay, priceAhead, priceTonight, railsOn, readCompass,
  readingAhead, readingTonight, standingsOn, stayOn, staysOf, toldDay, wayTo, zoneOf,
} from '../src/app/macro/compass-file.ts';
import { dialShares, pegY, placeOf, rulerEnds, stripM, stripY } from '../src/app/macro/compass-paint.ts';
import { earlierStays } from '../src/app/macro/compass-words.ts';
import { CompassSource, compassUrl } from '../src/app/macro/compass-source.ts';
import { CompassView } from '../src/app/macro/compass-view.ts';
import { nearDay } from '../src/app/macro/dates.ts';
import type { MacroPage } from '../src/app/macro/page.ts';
import { MACRO_DEFAULTS, readMacroSettings } from '../src/app/macro/state.ts';
import { FREE_PASS } from '../src/app/plus/config.ts';

/** A file by a made-up rule (balance grows 0.2 % a day from 1,000, a level at each doubling): how the real one is worked out is the service's business alone. */
const START = Date.UTC(2020, 0, 1), N = 40, LEVELS = [0.25, 0.5, 1, 2, 4, 8], day = (i: number): string => new Date(START + i * DAY).toISOString().slice(0, 10);
const even = (i: number): number => 1000 * 1.002 ** i, near = (a: number, b: number, off = 1e-3): void => { assert.ok(Math.abs(a / b - 1) < off, `${a} beside ${b}`); };
const reads = [...new Array(20).fill(1.5), ...new Array(5).fill(0.9), 0.4, 0.4, 0.2, 0.2, 0.4, 0.8, 1.2, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3, 1.25], closes = reads.map((m, i) => m * even(i));
const across = Array.from({ length: 13 }, (_, i) => closes[N - 1]! * 2 ** ((i - 6) / 2)), later = [1, 2, 7, 28, 364];
const raw = (): Record<string, unknown> => ({
  version: 1, coin: 'BTC', createdAt: 1, from: day(0), asOf: day(N - 1), levels: LEVELS, reading: reads.map(m => Math.round(m * 1e4)), balance: reads.map((_, i) => even(i)),
  direction: 'u'.repeat(20) + 'd'.repeat(11) + 't'.repeat(9), marks: [[25, 'value'], [27, 'deep'], [33, 'up']],
  standings: [[0, 'rrrr'], [25, 'arrr'], [27, 'aarr'], [29, 'aarr'], [30, 'wrrr'], [31, 'rrrr']],
  rails: [5, 25, 50, 75, 95], railsFrom: 30, rail: [1, 2, 3, 4, 5].map(k => new Array(N + 1 - 30).fill(k * 1000)), known: { curve: day(10), rules: day(26) },
  tonight: { day: day(N), edges: LEVELS.map(m => m * even(N)), balance: even(N), gives: [0.5, 0.25, 4, 8].map(m => m * even(N)), again: [null, null, null, null], rising: 1300, falling: 900,
    from: 300, step: 0.05, reading: Array.from({ length: 85 }, (_, i) => 300 * Math.exp(0.05 * i) / even(N)) },
  ahead: { from: day(N - 1), price: closes[N - 1], days: later, prices: across, reading: later.map(d => across.map(p => p / even(N - 1 + d))) },
});
const chart = (n: number, shift = 0): Days => ({ ...emptyDays(), from: START - shift * DAY, n, c: Float64Array.from({ length: n }, (_, i) => closes[i - shift] ?? (i < shift ? 1 : 1100)) });

test('the file is read whole or not at all', () => {
  const f = readCompass(raw())!; assert.equal(f.from, START); assert.equal(f.asOf, START + (N - 1) * DAY); assert.equal(f.reading.length, N); near(f.reading[25]!, 0.4); assert.deepEqual(f.marks[1], { at: START + 27 * DAY, kind: 'deep' });
  assert.deepEqual(f.standings[4]!.by, ['resetting', 'ready', 'ready', 'ready']); assert.equal(f.railsFrom, START + 30 * DAY); assert.equal(f.rail.length, 5);
  const broken: [string, unknown][] = [['version', 2], ['coin', 'ETH'], ['from', '2020-1-1'], ['asOf', day(N)], ['levels', [1, 2, 3]], ['levels', [6, 5, 4, 3, 2, 1]], ['reading', reads.slice(1)], ['reading', reads.map(() => 0)], ['balance', null],
    ['direction', 'u'], ['direction', 'x'.repeat(N)], ['marks', [[N, 'value']]], ['marks', [[1, 'buy']]], ['marks', [[1.5, 'value']]], ['standings', [[0, 'rrr']]], ['standings', [[0, 'rrrz']]], ['rail', [[1]]], ['railsFrom', 2.5], ['known', {}], ['known', null], ['tonight', null],
    ['tonight', { ...raw().tonight as object, day: day(N + 1) }], ['tonight', { ...raw().tonight as object, step: 0 }], ['tonight', { ...raw().tonight as object, gives: [1] }], ['ahead', null], ['ahead', { ...raw().ahead as object, days: [2, 1] }], ['ahead', { ...raw().ahead as object, reading: [] }]];
  for (const [key, value] of broken) assert.equal(readCompass({ ...raw(), [key]: value }), null, `${key} ${JSON.stringify(value)?.slice(0, 40)}`);
  for (const bad of [null, 1, 'text', [], {}]) assert.equal(readCompass(bad), null);
});
test('on the chart’s days: its own days as they were, the day under way by its price, and the few days a late file lacks', () => {
  const f = readCompass(raw())!, c = compassOn(f, chart(N + 1, 0)); assert.equal(c.asOf, N - 1); assert.equal(c.last, N); near(c.reading[25]!, 0.4); near(c.reading[N]!, 1100 / even(N)); near(c.balance[N]!, even(N));
  assert.ok(openDay(c, N) && !openDay(c, N - 1)); assert.deepEqual(c.marks, [{ day: 25, kind: 'value', known: false }, { day: 27, kind: 'deep', known: true }, { day: 33, kind: 'up', known: true }]);
  const early = compassOn(f, chart(N + 101, 100)); assert.ok(Number.isNaN(early.reading[99]!)); near(early.reading[125]!, 0.4); assert.equal(early.marks[0]!.day, 125); assert.equal(early.rulesSince, 126); assert.equal(toldDay(early, 50), -1); assert.equal(toldDay(early, 9999), N + 100);
  const late = compassOn(f, chart(N + 60)); assert.equal(late.last, N - 1 + CARRY_DAYS); near(late.reading[N + 10]!, 1100 / even(N + 10)); assert.ok(Number.isNaN(late.reading[N + 40]!)); assert.equal(toldDay(late, N + 40), late.last);
  const past = compassOn(f, chart(30)); assert.equal(past.last, 29); assert.equal(past.asOf, N - 1); assert.equal(past.marks.length, 2, 'a chart cut at a day of the past knows no later signal');
});
test('zones, what a day was like, and what the signals could do after it', () => {
  assert.deepEqual([0.1, 0.25, 0.26, 0.5, 1, 1.2, 2.7, 5, 9].map(m => zoneOf(m, LEVELS)), [0, 0, 1, 1, 2, 3, 4, 5, 6], 'a reading on a level is in the zone under it');
  const c = compassOn(readCompass(raw())!, chart(N + 2)); assert.deepEqual(stayOn(c, 24), { zone: 2, days: 5 }); assert.deepEqual(stayOn(c, 27), { zone: 0, days: 1 }); assert.deepEqual(stayOn(c, 39), { zone: 3, days: 9 }); assert.equal(stayOn(c, 500), null);
  assert.equal(directionOn(c, 3), 'rising'); assert.equal(directionOn(c, 25), 'falling'); assert.equal(directionOn(c, 35), 'turning'); assert.equal(directionOn(c, N), 'turning', '1,100 is between the closes that would turn it'); assert.equal(directionOn(c, N + 1), null);
  const on = (d: number): string => standingsOn(c, d).by.join(' '); assert.equal(on(24), 'ready ready ready ready'); assert.equal(on(25), 'active ready ready ready'); assert.equal(on(28), 'active active ready ready'); assert.equal(on(30), 'resetting ready ready ready'); assert.equal(on(N + 1), 'ready ready ready ready');
  assert.deepEqual(standingsOn(c, 26).given, [25, -1, -1, -1]); assert.deepEqual(standingsOn(c, 36).given, [25, 27, -1, -1]);
  near(edgesOn(c, 10)![1]!, 0.5 * even(10)); near(edgesOn(c, N)![1]!, 0.5 * even(N)); assert.equal(edgesOn(c, N + 60), null);
});
test('a price tonight and a reading, a price to come and a reading: there and back', () => {
  const { tonight, ahead } = readCompass(raw())!;
  for (const p of [500, 777, 1234, 9000]) { near(readingTonight(tonight, p), p / even(N)); near(priceTonight(tonight, readingTonight(tonight, p)), p); }
  near(readingTonight(tonight, 50), 50 / even(N)); near(readingTonight(tonight, 1e6), 1e6 / even(N), 0.02);
  for (const [d, p] of [[1, 1300], [3.5, 900], [20, 2000], [200, 5000], [364, 400]] as const) { near(readingAhead(ahead, d, p), p / even(N - 1 + d)); near(priceAhead(ahead, d, readingAhead(ahead, d, p)), p); }
  for (const d of [0, 0.5, 365, NaN]) { assert.ok(Number.isNaN(readingAhead(ahead, d, 1000))); assert.ok(Number.isNaN(priceAhead(ahead, d, 1))); }
});
test('the rails as prices, from their first day to the day under way', () => {
  const c = compassOn(readCompass(raw())!, chart(N + 1)), r = railsOn(c); assert.equal(r.length, 5); assert.ok(Number.isNaN(r[0]![29]!)); near(r[0]![30]!, 0.1 * even(30)); near(r[4]![N]!, 0.5 * even(N));
});

test('how far each stretch still went, the last day in each zone, and the days a signal held', () => {
  const c = compassOn(readCompass(raw())!, chart(N + 1));
  assert.deepEqual(crestsOf(c, [START + 24 * DAY]).map(q => [q.day, Number(q.m.toFixed(2)), q.high]), [[0, 1.5, true], [20, 0.9, false], [32, 1.3, true], [27, 0.2, false]]);
  assert.deepEqual(crestsOf(c, [START + 900 * DAY]).map(q => q.day), [0, 27], 'a cut the days have not come to yet divides nothing');
  assert.deepEqual(lastIn(c, 39), [28, 29, 30, 39, -1, -1, -1]); assert.deepEqual(lastIn(c, 26), [-1, 26, 24, 19, -1, -1, -1], 'a day of the past knows no later one');
  assert.deepEqual(heldOf(c), [[[25, 31]], [[27, 30]], [], []]);
  const open = raw(); open.standings = [[0, 'rrrr'], [25, 'arrr'], [27, 'aarr']]; assert.deepEqual(heldOf(compassOn(readCompass(open)!, chart(N + 1))), [[[25, N]], [[27, N]], [], []], 'one that holds still goes on to the last day');
  assert.equal(holdingOn(c, 24), null); assert.equal(holdingOn(c, 25), null, 'given before the day its rule was written'); assert.equal(holdingOn(c, 28)?.kind, 'deep'); assert.equal(holdingOn(c, 30), null, 'let go of');
});
test('how long each signal stayed past its level: up to the next of its kind, a short way back over it left out, and only what lies before a day is known on it', () => {
  const c = compassOn(readCompass(raw())!, chart(N + 1)); assert.deepEqual(staysOf(c, 'value'), [{ day: 25, days: 5, over: true }], 'the days under the lower level are under this one too'); assert.deepEqual(staysOf(c, 'deep'), [{ day: 27, days: 2, over: true }]); assert.deepEqual(staysOf(c, 'risk'), []);
  const of = (at: Readonly<Record<number, number>>, marks: [number, string][]): Record<string, unknown> => ({ ...raw(), reading: reads.map((_, i) => Math.round((at[i] ?? 1.5) * 1e4)), marks });
  const lows = of({ 0: 0.4, 1: 0.4, 2: 0.4, 3: 0.6, 4: 0.4, 5: 0.2, 20: 0.5, 21: 0.4, 36: 0.3, 37: 0.3, 38: 0.3, 39: 0.3 }, [[0, 'value'], [5, 'deep'], [20, 'value'], [36, 'value']]);
  assert.deepEqual(staysOf(compassOn(readCompass(lows)!, chart(N)), 'value'), [{ day: 0, days: 5, over: true }, { day: 20, days: 2, over: true }, { day: 36, days: 4, over: false }], 'the last goes on');
  assert.deepEqual(staysOf(compassOn(readCompass(lows)!, chart(22)), 'value'), [{ day: 0, days: 5, over: true }, { day: 20, days: 2, over: false }], 'on a chart cut there it has only begun');
  const highs = of({ 10: 5, 11: 9, 12: 5, 13: 4, 30: 9 }, [[10, 'risk'], [11, 'extreme'], [30, 'risk'], [30, 'extreme']]);
  assert.deepEqual(SIGNALS.map(s => staysOf(compassOn(readCompass(highs)!, chart(N)), s).map(q => q.days)), [[], [], [3, 1], [1, 1]]); assert.deepEqual(SIGNALS.map(isLow), [true, true, false, false]);
});
test('the stays before a day in words: each of a few, and of more how many, the usual one and the longest', () => {
  assert.deepEqual([[], [1], [12], [12, 45, 96]].map(q => earlierStays(q, true).text), ['First time below this level.', '1 day', '12 days', '12, 45, 96 days']); assert.equal(earlierStays([], false).text, 'First time above this level.');
  assert.equal(earlierStays([12, 45, 96, 38, 38], true).text, '5: typically 38 days, longest 96'); assert.equal(earlierStays([10, 400, 20, 31], false).text, '4: typically 26 days, longest 400', 'one very long stay pulls nothing away');
  assert.equal(earlierStays([3], true).label, 'Earlier times below this level'); assert.equal(earlierStays([3], false).label, 'Earlier times above this level');
});
test('the way to a price of a day to come goes by equal growth, and says what each day of it would read', () => {
  const f = readCompass(raw())!, c = compassOn(f, chart(N + 1)), way = wayTo(c, 200, 5000); assert.equal(way.length, 73); assert.equal(way[0]!.days, 1); near(way[0]!.price, 1100); near(way[72]!.price, 5000); near(way[36]!.price, Math.sqrt(1100 * 5000));
  near(way[72]!.m, 5000 / even(N - 1 + 200)); near(way[0]!.m, 1100 / even(N)); for (let k = 1; k < way.length; k++) assert.ok(way[k]!.days > way[k - 1]!.days && way[k]!.price > way[k - 1]!.price);
  const mid = way[36]!, day = dayOnWay(c, 200, 5000, mid.days); near(day.price, mid.price); near(day.m, mid.m); near(dayOnWay(c, 200, 5000, 1).price, 1100); near(dayOnWay(c, 200, 5000, 200).price, 5000);
  const tonight = wayTo(c, 0, 900); assert.equal(tonight.length, 1); near(tonight[0]!.m, 900 / even(N));
  assert.deepEqual(wayTo(c, 365, 900), [], 'further than the file goes'); assert.deepEqual(wayTo(c, 100, NaN), []); assert.deepEqual(wayTo(compassOn(f, chart(30)), 100, 900), [], 'nothing is supposed after a day of the past');
  assert.deepEqual(edgesAhead(c, 1), f.tonight.edges); edgesAhead(c, 200).forEach((p, i) => near(p, LEVELS[i]! * even(N - 1 + 200)));
});
test('what a close today would do: the signals it gives, the ones it lets come again, and the same doors for a file some days late', () => {
  const j = raw(); j.tonight = { ...j.tonight as object, again: [even(N), null, null, null] }; const f = readCompass(j)!, c = compassOn(f, chart(N + 1)), at = (m: number): string => { const d = closeDoes(c, m * even(N)); return `${d.gives.join()}|${d.frees.join()}`; };
  assert.equal(doorsToday(c), f.tonight); assert.deepEqual([0.2, 0.3, 0.6, 1.1, 5, 9].map(at), ['value,deep|', 'value|', '|', '|value', 'risk|value', 'risk,extreme|value']);
  const late = compassOn(f, chart(N + 5)), doors = doorsToday(late); near(doors.gives[0]!, 0.5 * even(N - 1 + 5)); near(doors.again[0]!, even(N - 1 + 5)); assert.equal(doors.again[1], null);
});
test('what followed a signal: a year on or up to now, and how far it went the other way first', () => {
  const c = new Float64Array(400).fill(100); c[40] = 60; c[375] = 150; const days = { ...emptyDays(), from: START, n: 400, c };
  const low = followedBy(days, 10, true); assert.ok(low.over); near(low.change, 0.5); near(low.far, -0.4); assert.equal(low.farDays, 30);
  const high = followedBy(days, 10, false); near(high.far, 0.5); assert.equal(high.farDays, 365); const open = followedBy(days, 380, true); assert.ok(!open.over); assert.equal(open.change, 0); assert.equal(open.farDays, 0);
});
test('one scale for the strip, the ruler and the dial: each zone has its place, and what lies beyond an end stands at it', () => {
  const [lo, hi] = rulerEnds(LEVELS), shares = dialShares(LEVELS); assert.ok(lo < LEVELS[0]! && hi > LEVELS[5]!); assert.equal(placeOf(lo / 9, LEVELS), 0); assert.equal(placeOf(hi * 9, LEVELS), 1);
  assert.ok(shares.every((s, i) => s > (shares[i - 1] ?? 0) && s < 1)); const y = (m: number): number => 200 * (1 - placeOf(m, LEVELS)), [value, deep, risk, extreme] = SIGNALS.map(s => pegY(s, LEVELS, y));
  assert.ok(extreme! < risk! && risk! < value! && value! < deep!, 'each mark on the level it was given at');
  const room = { top: 300, h: 200 }, up = stripY(room, LEVELS), back = stripM(room, LEVELS); for (const m of [lo, 0.3, 1, 4, hi]) near(back(up(m)), m); near(back(up(lo) + 50), lo); near(back(300), hi);
});
test('what is kept of it: what it draws, and the fold at its signals', () => {
  assert.deepEqual(readMacroSettings({}).compass, MACRO_DEFAULTS.compass); assert.deepEqual(readMacroSettings({ compass: { on: false, rails: true, line: 'yes', more: 1 } }).compass, { ...MACRO_DEFAULTS.compass, on: false, rails: true });
  assert.equal(readMacroSettings({ fold: 'value' }).fold, 'value'); assert.equal(readMacroSettings({ fold: 'deep' }).fold, MACRO_DEFAULTS.fold);
  const now = Date.UTC(2026, 11, 23); assert.equal(nearDay(Date.UTC(2026, 10, 20), now), 'Nov 20'); assert.equal(nearDay(Date.UTC(2021, 2, 13), now), 'Mar 2021');
});

const LEVELS_URL = 'https://levels.example/v1/btc/liquidations.json', URL_ = 'https://levels.example/v1/plus/btc/compass-open.json';
const settled = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
/** A source over a clock and a service that are the test's. */
function source(answer: () => { status: number; body: unknown; retryAfter?: number }, near: unknown = null) {
  const s = { now: START + N * DAY + 3_600_000, asked: [] as [string, string][], near: 0 };
  const src = new CompassSource({ levelsUrl: () => LEVELS_URL, near: () => near ? 'macro/compass.json' : null }, async (url, pass) => { s.asked.push([url, pass]); return answer(); }, async () => { s.near++; return near; }, () => s.now);
  return { s, src };
}
test('everyone has the Compass: it is asked for once a day, and no pass goes with it', async () => {
  assert.equal(compassUrl(LEVELS_URL), URL_); assert.equal(compassUrl('https://levels.example/other.json'), null);
  const { s, src } = source(() => ({ status: 200, body: raw() })); let told = 0; src.listen(() => told++); src.want(); assert.equal(src.state, 'loading'); await settled();
  assert.deepEqual(s.asked, [[URL_, FREE_PASS]]); assert.equal(FREE_PASS, ''); assert.equal(src.state, 'ready'); assert.ok(src.file && told >= 2); src.want(); await settled(); assert.equal(s.asked.length, 1, 'it changes once a day');
});
test('a day that ended is asked for until it is in the file, and what is held stays meanwhile', async () => {
  let status = 200; const { s, src } = source(() => ({ status, body: status === 200 ? raw() : null })); src.want(); await settled();
  s.now = START + (N + 1) * DAY + 20_000; src.want(); await settled(); assert.equal(s.asked.length, 2); src.want(); await settled(); assert.equal(s.asked.length, 2, 'not again at once'); s.now += 5 * 60_000; src.want(); await settled(); assert.equal(s.asked.length, 3); assert.equal(src.state, 'ready');
  status = 500; s.now += 5 * 60_000; src.want(); await settled(); assert.equal(s.asked.length, 4); assert.equal(src.state, 'ready', 'a read that failed takes nothing away'); assert.ok(src.file);
});
test('a service without a Compass, one that has none yet and one that says something else are asked again later', async () => {
  const none = source(() => ({ status: 404, body: null })); none.src.want(); await settled(); assert.equal(none.src.state, 'absent'); assert.equal(none.s.near, 0); none.src.want(); await settled(); assert.equal(none.s.asked.length, 1); none.s.now += 31 * 60_000; none.src.want(); await settled(); assert.equal(none.s.asked.length, 2);
  const soon = source(() => ({ status: 503, body: null, retryAfter: 9 })); soon.src.want(); await settled(); assert.equal(soon.src.state, 'waiting'); soon.s.now += 10_000; soon.src.want(); await settled(); assert.equal(soon.s.asked.length, 2);
  const odd = source(() => ({ status: 200, body: { version: 1 } })); odd.src.want(); await settled(); assert.equal(odd.src.state, 'failed');
});
test('on this computer a file beside the page stands in', async () => {
  const { s, src } = source(() => ({ status: 404, body: null }), raw()); src.want(); await settled(); assert.equal(s.near, 1); assert.equal(src.state, 'ready'); assert.ok(src.file);
});
test('a card that was opened before the file came hears of it, whether or not the Compass is drawn', async () => {
  const real = globalThis.fetch; globalThis.fetch = async () => Response.json(raw());
  try {
    const page = { coin: 'BTC', days: chart(N + 1), day: N, asOf: null, shown: true, settings: { state: { compass: { ...MACRO_DEFAULTS.compass, on: false } } }, ahead: { supposed: null, kept: null, even: (to: unknown) => to }, chart: { flat: 0 }, refresh: () => { view.refresh(); } };
    const view: CompassView = new CompassView(page as unknown as MacroPage, { levelsUrl: () => 'nowhere', near: () => 'macro/compass.json' }), seen: (number | null)[] = []; view.tell(() => { seen.push(view.shown()?.m ?? null); });
    const is = (): string => view.state;
    view.refresh(); assert.equal(is(), 'loading'); assert.equal(view.shown(), null); for (let i = 0; i < 50 && is() !== 'ready'; i++) await new Promise(done => { setTimeout(done, 5); });
    assert.equal(is(), 'ready'); assert.equal(view.drawn, null); near(seen.at(-1)!, 1100 / even(N)); const told = seen.length; view.refresh(); assert.equal(seen.length, told, 'the same is not told twice');
  } finally { globalThis.fetch = real; }
});
test('no reading of the Compass, and nothing it is worked out from, is among what the site serves', () => {
  const all = readdirSync('src/app/public', { recursive: true }).map(String); assert.ok(all.length > 50); assert.deepEqual(all.filter(f => /compass/i.test(f)), []);
});

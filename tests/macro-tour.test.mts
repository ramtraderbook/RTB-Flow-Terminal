import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { DAY, firstDays, type Days } from '../src/app/macro/candles.ts';
import { readPrices } from '../src/app/macro/data.ts';
import type { MacroPage } from '../src/app/macro/page.ts';
import { MACRO_COINS, MACRO_KEY, MacroStore } from '../src/app/macro/state.ts';
import { FALLING, asks, factsOf, sinceDay } from '../src/app/macro/tour/facts.ts';
import { Film, SceneLeft, ease, readMs, rest } from '../src/app/macro/tour/film.ts';
import { LOOKS, STORY, depthWords, famousOf } from '../src/app/macro/tour/scenes.ts';
import { TOUR_KEY, loadRecord, record } from '../src/app/tour/record.ts';

const source = (path: string): string => fs.readFileSync(`src/app/${path}`, 'utf8');
const TODAY = Date.UTC(2026, 11, 21), held = (coin: string): Days => { const d = readPrices(JSON.parse(source(`public/macro/prices/${coin}.json`)))!.days; return firstDays(d, Math.floor((TODAY - d.from) / DAY) + 1); };
const day = (d: Days, i: number): string => new Date(d.from + i * DAY).toISOString().slice(0, 10);
const settled = (): Promise<void> => new Promise(done => setTimeout(done, 0));

test('a scene waits for its beats, runs only while it plays, and leaves nothing behind when it is left', async () => {
  const film = new Film(), seen: number[] = [], told: string[] = [];
  const scene = (async () => { await film.over(100, k => seen.push(Number(k.toFixed(2)))); told.push('one'); await film.over(100); told.push('two'); })();
  assert.deepEqual(seen, [0]); film.tick(40); await settled(); assert.deepEqual(told, []); film.tick(40); film.tick(40); await settled(); assert.deepEqual(told, ['one']); assert.equal(seen.at(-1), 1);
  // A frame of a computer that stood still is no more than a frame.
  film.tick(5000); await settled(); assert.deepEqual(told, ['one']); film.leave(); await assert.rejects(scene, SceneLeft); await assert.rejects(film.over(10), SceneLeft);
});

test('a question is answered, or goes on by itself once its time has played; where nothing moves it waits', async () => {
  const film = new Film(); let say: (v: string) => void = () => {}; const first = film.ask(1000, new Promise<string>(done => { say = done; })); say('behind'); assert.equal(await first, 'behind');
  const late = film.ask(100, new Promise<string>(() => {})); for (let i = 0; i < 4; i++) film.tick(30); assert.equal(await late, null);
  const still = new Film(true), got: unknown[] = [], asked = still.ask(10, new Promise<string>(() => {})).then(v => { got.push(v); }, e => { got.push(e); }); still.tick(1000); await settled(); assert.equal(got.length, 0); still.leave(); await asked; assert.ok(got[0] instanceof SceneLeft);
  let k = 0; const quiet = new Film(true); await quiet.over(5000, v => { k = v; }); assert.equal(k, 1, 'for someone who asked for no motion everything stands at its end');
});

test('movements begin and end where they should, and long words are given longer', () => {
  for (const f of [ease, rest]) { assert.equal(f(0), 0); assert.equal(f(1), 1); for (let i = 1; i <= 50; i++) assert.ok(f(i / 50) >= f((i - 1) / 50)); }
  assert.ok(readMs('Today') < readMs('Today the price stands far under its high.')); assert.ok(readMs('比特币的一生') > readMs('abcdef'));
});

test('the hand goes to the highs and lows people remember, in their order, and ends at today', () => {
  const d = held('BTC'), f = factsOf('BTC', d);
  assert.deepEqual(f.stops.map(i => day(d, i)), ['2017-12-17', '2018-12-15', '2021-11-10', '2022-11-21', '2025-10-06', '2026-12-21']); assert.equal(f.year, 2010);
  for (const coin of MACRO_COINS) { const q = held(coin), z = factsOf(coin, q); assert.ok(z.stops.length >= 2, coin); assert.equal(z.stops.at(-1), q.n - 1); assert.deepEqual([...z.stops].sort((a, b) => a - b), [...z.stops], `${coin}: in order`); assert.equal(new Set(z.stops).size, z.stops.length); }
});

test('what came after a day is told with the low on the way, where there was one', () => {
  const c = Float64Array.from([10, 20, 5, 30]), d: Days = { from: 0, n: 4, o: c, h: c, l: c, c, v: c };
  assert.deepEqual(sinceDay(d, 1), { change: 0.5, low: { day: 2, share: -0.75 } }); assert.deepEqual(sinceDay(d, 2), { change: 5, low: null });
  assert.equal(asks({ under: 0.5, today: true, falls: 1, days: [], ahead: 0 }), false);
});

/** Just enough of a page for the words of the scenes. */
const pageOf = (coin: string, days: Days, wide: number, n: { high: number; low: number; of: number }): MacroPage => ({ coin, allDays: days, root: { clientWidth: wide }, cost: coin === 'BTC' ? {} : null, tally: () => n, compass: { held: coin === 'BTC' ? {} : null }, turnsFrom: () => [{ side: 'low' }] }) as unknown as MacroPage;


test('every caption is short enough to be read while something moves, on every coin, and none tells anyone what to do', () => {
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ append() {}, dataset: {}, classList: { add() {} }, setAttribute() {}, style: {} }) };
  const none = { open: () => {}, guide: () => {}, course: () => {}, end: () => {} }; let told = 0;
  for (const coin of MACRO_COINS) for (const wide of [390, 1600]) for (const n of [{ high: 0, low: 0, of: 57 }, { high: 13, low: 0, of: 40 }]) {
    const d = held(coin), f = factsOf(coin, d), page = pageOf(coin, d, wide, n);
    for (const s of [...STORY, ...Object.values(LOOKS)]) if (s.can?.(page, f) !== false) for (const c of s.captions(f, page, none)) {
      told++; assert.ok(c.title.length > 0 && c.title.length <= 34, `${coin} ${s.id} title: ${c.title}`); assert.ok(c.body.length > 0 && c.body.length <= 165, `${coin} ${s.id} body (${c.body.length}): ${c.body}`);
      assert.doesNotMatch(`${c.title} ${c.body}`, /\b(buy|sell|bottom is in|profit from|undefined|null|NaN)\b|\{\w+\}/i, `${coin} ${s.id}`);
    }
  }
  assert.ok(told > 200); assert.deepEqual(new Set([...STORY, ...Object.values(LOOKS)].map(s => s.id)).size, STORY.length + Object.values(LOOKS).length);
});

test('of today only this is said: how deep the great falls went, and how deep this one has been', () => {
  const said = new Map(MACRO_COINS.map(coin => { const f = factsOf(coin, held(coin)); return [coin, { f, words: depthWords(f) }]; })), btc = said.get('BTC')!;
  assert.deepEqual(btc.f.depths.falls.map(q => [day(held('BTC'), q.high), (100 * q.depth).toFixed(0)]), [['2011-06-08', '93'], ['2013-11-30', '87'], ['2017-12-17', '84'], ['2021-11-10', '78']]); assert.equal(btc.f.depths.deeper, 4); assert.ok(btc.f.depths.milder);
  assert.match(btc.words, /^4 great falls .* Both are true\. Neither says what comes next\.$/); assert.match(said.get('LINK')!.words, /^1 great fall .* already gone deeper\. One fall proves nothing/); assert.match(said.get('ETH')!.words, /^2 great falls .* So few falls prove nothing/); assert.equal(said.get('DOGE')!.f.depths.falls.length, 0);
  for (const [coin, { f, words }] of said) {
    const { falls, depth, deeper, low } = f.depths; if (f.under >= FALLING) assert.ok(depth >= f.under - 1e-9 && low > f.high, coin); for (const q of falls) assert.ok(f.under < FALLING || q.depth >= f.under, `${coin}: only falls that came this far down`); assert.equal(deeper, falls.filter(q => q.depth > depth).length);
    // Days spent at a depth would read as odds: the price falls fast and recovers slowly.
    assert.doesNotMatch(words, /\bdays?\b|\bchance|\bodds|%/i, coin);
  }
});

test('without a day of the visitor’s own the tour takes the high most indicators called high', () => {
  const d = held('BTC'), f = factsOf('BTC', d), page = { ...pageOf('BTC', d, 1600, { high: 0, low: 0, of: 1 }), tally: (i: number) => ({ high: day(d, i) === '2017-12-17' ? 13 : 2, low: 0, of: 57 }) } as unknown as MacroPage; assert.equal(day(d, famousOf(page, f)), '2017-12-17');
});

test('what the tour draws with is lent: nothing of it is kept, and the visitor has everything back', () => {
  const kept = new Map<string, string>(), s = new MacroStore({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } as unknown as Storage);
  s.set({ scale: 'linear', on: ['puell'] }); const was = kept.get(MACRO_KEY), state = JSON.stringify(s.state); s.lend({ scale: 'log', on: ['lossshare'], fold: 'halving' }); assert.deepEqual([s.state.scale, s.state.on, s.state.fold], ['log', ['lossshare'], 'halving']); assert.equal(kept.get(MACRO_KEY), was);
  s.lend(null); assert.equal(JSON.stringify(s.state), state); assert.equal(kept.get(MACRO_KEY), was);
  // The heat map waits for its own scene: a line pressed on meanwhile is taken over, and the heat map is not lost by it.
  s.set({ on: ['puell', 'together'] }); s.lend({ on: ['puell'] }); s.set({ on: ['puell', 'mayer'] }); s.lend(null); assert.deepEqual(s.state.on, ['puell', 'together', 'mayer']);
  s.lend({ on: ['puell', 'mayer'] }); s.set({ on: ['mayer'] }); s.lend(null); assert.deepEqual(s.state.on, ['together', 'mayer'], 'and one switched off is off');
});

test('each view remembers its own tour, and neither is taken for the other', () => {
  record('seen', 5, 'hlm-macro-tour-v1'); assert.equal(loadRecord('hlm-macro-tour-v1')?.seen, 5); assert.equal(loadRecord(TOUR_KEY), null); record('done', 9); assert.equal(loadRecord('hlm-macro-tour-v1')?.done, undefined);
});

test('the tour that starts by itself comes beside the view; where its file is late it begins when it comes, but not under the hands of someone at work', () => {
  const door = source('macro/tour/door.ts'), way = source('macro/switch.ts');
  assert.match(way, /if \(always \|\| \(this\.host\.tours && shouldInvite\(loadRecord\(MACRO_TOUR_KEY\)\)\)\) void import\('\.\/tour\/tour\.ts'\)/); assert.match(way, /if \(!this\.#loading\) this\.#tourToo\(\);/); assert.match(way, /warm\(\): void \{ this\.#tourToo\(true\);/);
  assert.match(door, /if \(this\.#coming\) \{ await this\.#coming; if \(this\.#late\)/, 'a file that is late is waited for once the view has landed'); assert.match(door, /\(auto && !from && this\.#late\)\) return null;/, 'and no strip is put up once the visitor went to work'); assert.match(door, /stop\(\): void \{ this\.#asked\+\+; this\.#late = true;/, 'or has left the view');
  // Its strip is never there without words: the first scene waits for the dials with them in place.
  assert.match(source('macro/tour/tour.ts'), /if \(known\(\)\) return; this\.strip\.say\('life'\);/);
});

test('the live view’s tour can neither start nor be offered while the Macro view shows', () => {
  const main = source('main.ts'); assert.match(main, /setTourStarter\(\(\) => \{ if \(inMacro\(\)\) void views\.go\('live'\)\.then\(\(\) => \{ if \(!inMacro\(\)\) toolbar\.startTour\(\); \}\); else toolbar\.startTour\(\); \}\)/, 'its key in the guide goes over to the live view first'); assert.match(main, /const offer = \(\): void => \{ if \(inMacro\(\) \|\|/);
  // The way to the Compass from the Plus sheet shows the Compass, not a tour.
  assert.match(main, /views\.go\('macro', undefined, false, true\)/); assert.match(source('macro/tour/door.ts'), /shouldInvite\(loadRecord\(MACRO_TOUR_KEY\)\)/);
});

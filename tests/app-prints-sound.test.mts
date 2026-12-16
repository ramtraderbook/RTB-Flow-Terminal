import test from 'node:test';
import assert from 'node:assert/strict';
import { PrintBook, bubbleRadius, fromWire, topPrints, type Print } from '../src/app/prints.ts';
import { Coalescer, DEFAULT_LIQ_SOUNDS, DEFAULT_SOUNDS, LiqCoalescer, MIN_LIQ_TIER_USD, MIN_TIER_USD, chimeNotes, liqNotesFor, notesFor, readLiqSounds, readSounds, tierOf } from '../src/app/sound/rules.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';

const print = (t: number, usd: number, side: 'buy' | 'sell' = 'buy', id = 'binance:BTCUSDT', price = 85_000): Print => ({ t, id, side, price, usd });

test('wire rows are checked field by field and malformed ones are dropped', () => {
  assert.deepEqual(fromWire([5, 'x:BTC', 'sell', 85_000, 120_000]), { t: 5, id: 'x:BTC', side: 'sell', price: 85_000, usd: 120_000 });
  for (const bad of [null, [], [1, 2, 3], ['5', 'x', 'buy', 1, 1], [5, 'x', 'hold', 1, 1], [5, 'x', 'buy', 0, 1], [5, 'x', 'buy', 1, -1], [NaN, 'x', 'buy', 1, 1]]) assert.equal(fromWire(bad), null, JSON.stringify(bad));
});

test('the print book keeps prints in time order without duplicates when history and the live stream overlap', () => {
  const book = new PrintBook();
  assert.equal(book.add([print(3, 100), print(1, 200)]).length, 2);
  assert.deepEqual(book.items.map(p => p.t), [1, 3]);
  const v = book.version;
  assert.equal(book.add([print(3, 100)]).length, 0, 'the same print again is not new');
  assert.equal(book.version, v, 'and changes nothing');
  assert.equal(book.add([print(2, 50), print(4, 60)]).length, 2);
  assert.deepEqual(book.items.map(p => p.t), [1, 2, 3, 4], 'late prints slot into place');
  const small = new PrintBook(3); small.add([1, 2, 3, 4, 5].map(t => print(t, 10)));
  assert.deepEqual(small.items.map(p => p.t), [3, 4, 5], 'bounded: the oldest go');
  assert.equal(small.add([print(1, 10)]).length, 1, 'a dropped print can come back');
});

test('orders alike to the millisecond, the price and the cent are so many orders, in an answer and in the stream', () => {
  const book = new PrintBook(), twins = [print(5, 100), print(5, 100), print(5, 100), print(6, 100)];
  assert.equal(book.add(twins).length, 4); assert.equal(book.add(twins).length, 0, 'the same stretch read again brings none');
  assert.equal(book.add([print(5, 100)]).length, 0); assert.deepEqual(book.items.map(p => p.t), [5, 5, 5, 6]);
  const live = new PrintBook(); live.add([print(5, 100)]); assert.equal(live.add(twins).length, 3, 'an answer brings those the stream lacked');
  const small = new PrintBook(2); small.add([print(1, 10), print(1, 10)]); small.add([print(2, 10), print(3, 10)]); assert.deepEqual(small.items.map(p => p.t), [2, 3]);
  small.add([print(1, 10), print(1, 10)], { from: 0, to: 2 }); assert.deepEqual(small.items.map(p => p.t), [1, 1], 'dropped, both can come back');
});

test('a book whose window is full lets its smallest go, those of the last minutes last: what was read of a row goes on from them', () => {
  const M = 60_000, book = new PrintBook(4); book.add([print(1, 50), print(2, 900), print(3, 800)], { from: 0, to: Infinity });
  book.add([print(30 * M, 25), print(31 * M, 30)]); assert.deepEqual(book.items.map(p => p.usd), [900, 800, 25, 30]); assert.ok(book.whole > 50);
  book.add([print(32 * M, 26), print(33 * M, 27)]); assert.deepEqual(book.items.map(p => p.usd), [25, 30, 26, 27]);
  book.add([print(34 * M, 28)]); assert.deepEqual(book.items.map(p => p.usd), [30, 26, 27, 28], 'no more than it may hold'); assert.ok(book.whole > 900);
});

test('only the largest prints in the window and price range are drawn, and hidden venues never are', () => {
  const items = [print(1, 500_000), print(2, 30_000), print(3, 900_000, 'sell'), print(4, 60_000, 'buy', 'bybit:BTCUSDT'), print(5, 700_000, 'buy', 'x:BTC', 50_000), print(99, 5_000_000)];
  assert.deepEqual(topPrints(items, 0, 10, 80_000, 90_000, 10).map(p => p.t), [1, 2, 3, 4], 'outside the time or price window is excluded');
  assert.deepEqual(topPrints(items, 0, 10, 80_000, 90_000, 2).map(p => p.usd), [500_000, 900_000], 'the two largest, oldest first');
  assert.deepEqual(topPrints(items, 0, 10, 80_000, 90_000, 10, p => p.id.startsWith('bybit')).map(p => p.t), [1, 2, 3]);
});

test('bubble radius grows with the square root of size inside fixed bounds', () => {
  assert.equal(bubbleRadius(25_000, 1e9), 3, 'never smaller than a dot');
  assert.equal(bubbleRadius(5e6, 5e6), 26, 'the largest in view is the biggest');
  assert.equal(bubbleRadius(50_000, 50_000), bubbleRadius(5e7, 5e7), 'whatever its dollars: sizes are compared with what is in view');
  assert.ok(Math.abs(bubbleRadius(800_000, 3.2e6) / bubbleRadius(200_000, 3.2e6) - 2) < 1e-9, 'four times the size, twice the radius (the area follows the size)');
  assert.ok(bubbleRadius(3e6, 6e7) > 3 && bubbleRadius(3e7, 6e7) > 2 * bubbleRadius(3e6, 6e7), 'a zoomed-out day: millions apart, sizes apart');
  assert.equal(bubbleRadius(1e6, 0), 3);
});

test('a sweep across venues inside the window is one event, and sides are kept apart', () => {
  const c = new Coalescer(250);
  c.add(print(1_000, 300_000, 'buy', 'binance:BTCUSDT'), 0); c.add(print(1_040, 200_000, 'buy', 'bybit:BTCUSDT'), 40); c.add(print(1_090, 150_000, 'buy', 'binance:BTCUSDT'), 90);
  c.add(print(1_100, 800_000, 'sell', 'okx:BTC'), 100);
  assert.deepEqual(c.drain(200), [], 'nothing before the window closes');
  const first = c.drain(260);
  assert.equal(first.length, 1);
  assert.deepEqual([first[0]!.side, first[0]!.usd, first[0]!.n, first[0]!.venues, first[0]!.largest], ['buy', 650_000, 3, 2, 300_000]);
  const second = c.drain(400);
  assert.deepEqual([second[0]!.side, second[0]!.usd], ['sell', 800_000], 'the sell group had its own window');
  assert.deepEqual(c.drain(1_000), []);
  c.add(print(1, 1_000_000), 5_000); assert.equal(c.drain(5_001, true).length, 1, 'force drains early');
});

test('a trade belongs to the highest tier it reaches, which must itself be on to sound', () => {
  const tiers = DEFAULT_SOUNDS.tiers;
  assert.equal(tierOf(10_000, tiers), null);
  assert.equal(tierOf(60_000, tiers)!.tier.id, 'signal');
  assert.equal(tierOf(399_999, tiers)!.tier.id, 'surge');
  assert.equal(tierOf(400_000, tiers)!.index, 2);
  assert.equal(tierOf(9e9, tiers)!.tier.id, 'leviathan', 'the top tier is reachable');
  assert.deepEqual(tiers.filter(t => t.on).map(t => t.id), ['whale', 'leviathan'], 'by default only the big ones make a noise');
});

test('buys climb, sells fall, bigger tiers add notes, and loudness stays bounded', () => {
  const buy = notesFor('buy', 3, 2_000_000, 1_500_000, 0.5), sell = notesFor('sell', 3, 2_000_000, 1_500_000, 0.5);
  assert.equal(buy.length, 4); assert.equal(notesFor('buy', 0, 60_000, 50_000, 1).length, 1);
  assert.ok(buy.every((n, i) => i === 0 || n.freq > buy[i - 1]!.freq), 'rising');
  assert.ok(sell.every((n, i) => i === 0 || n.freq < sell[i - 1]!.freq), 'falling');
  assert.ok(buy.every((n, i) => i === 0 || n.delay > buy[i - 1]!.delay), 'one after another');
  const quiet = notesFor('buy', 2, 400_000, 400_000, 1), loud = notesFor('buy', 2, 40_000_000, 400_000, 1), muted = notesFor('buy', 2, 400_000, 400_000, 0);
  assert.ok(loud[0]!.gain > quiet[0]!.gain && loud[0]!.gain <= 0.35 * 1.15 + 1e-9, 'bigger is louder, within bounds');
  assert.ok(muted.every(n => n.gain === 0), 'volume 0 is silent');
  assert.ok(chimeNotes(1).every(n => n.wave === 'sine') && chimeNotes(1).length === 2, 'the candle chime is neutral');
});

test('saved sound settings are merged over the defaults, clamped, and thresholds stay ascending above the floor', () => {
  assert.deepEqual(readSounds(undefined), { ...DEFAULT_SOUNDS, tiers: DEFAULT_SOUNDS.tiers.map(t => ({ ...t })), liquidations: { ...DEFAULT_LIQ_SOUNDS, tiers: DEFAULT_LIQ_SOUNDS.tiers.map(t => ({ ...t })) } });
  const s = readSounds({ on: true, volume: 7, scope: 'spot', tradeSide: 'sell', tiers: [{ id: 'signal', usd: 1, on: true }, { id: 'surge', usd: 40_000, on: false }, { id: 'whale', usd: 'x' }] });
  assert.equal(s.on, true); assert.equal(s.volume, 1); assert.equal(s.scope, 'spot'); assert.equal(s.tradeSide, 'sell');
  assert.equal(s.tiers[0]!.usd, MIN_TIER_USD, 'below the server floor is raised to it');
  assert.ok(s.tiers.every((t, i) => i === 0 || t.usd > s.tiers[i - 1]!.usd), 'ascending');
  assert.equal(s.tiers[2]!.usd, 400_000, 'a bad value falls back to the default');
  assert.equal(s.tiers[1]!.on, false); assert.equal(s.tiers[0]!.on, true);
  assert.deepEqual(readSounds({ scope: 'weird', tradeSide: 'nope', volume: NaN }).scope, 'all');
  assert.equal(readSounds({ tradeSide: 'nope' }).tradeSide, 'both');
  assert.equal(readSounds({ volume: NaN }).volume, DEFAULT_SOUNDS.volume);
});

test('liquidation sound rules: 3 ascending tiers, cascade coalescer and filtered sawtooth notes', () => {
  const ls = readLiqSounds({ on: true, side: 'long', tiers: [{ id: 'snap', usd: 5, on: true }, { id: 'cascade', usd: 100, on: true }, { id: 'wipeout', usd: 'bad' }] });
  assert.equal(ls.on, true); assert.equal(ls.side, 'long');
  assert.equal(ls.tiers[0]!.usd, MIN_LIQ_TIER_USD);
  assert.ok(ls.tiers.every((t, i) => i === 0 || t.usd > ls.tiers[i - 1]!.usd), 'ascending liquidation tiers');
  assert.equal(ls.tiers[2]!.usd, 250_000);
  const liq = (t: number, side: 'long' | 'short', usd: number, id = 'binance:BTCUSDT'): Liquidation => ({ t, id, side, price: 85_000, usd, reported: 85_000, kind: 'fill' });
  const c = new LiqCoalescer(300);
  c.add(liq(1_000, 'long', 30_000, 'binance:BTCUSDT'), 0);
  c.add(liq(1_120, 'long', 45_000, 'bybit:BTCUSDT'), 120);
  c.add(liq(1_150, 'short', 20_000, 'okx:BTC-USDT-SWAP'), 150);
  assert.deepEqual(c.drain(250), []);
  const out = c.drain(350);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0]!.side, out[0]!.usd, out[0]!.n, out[0]!.venues], ['long', 75_000, 2, 2]);
  assert.equal(c.drain(500)[0]!.side, 'short');
  const up = liqNotesFor('short', 2, 300_000, 250_000, 0.8), down = liqNotesFor('long', 2, 300_000, 250_000, 0.8);
  assert.equal(up.length, 3); assert.equal(down.length, 3);
  assert.ok(up.every(n => n.wave === 'sawtooth' && (n.filterHz ?? 0) > 0), 'distinct filtered sawtooth timbre');
  assert.ok(up.every((n, i) => i === 0 || n.freq > up[i - 1]!.freq), 'short liquidation (forced buy) rises');
  assert.ok(down.every((n, i) => i === 0 || n.freq < down[i - 1]!.freq), 'long liquidation (forced sell) falls');
  assert.ok(liqNotesFor('long', 1, 50_000, 50_000, 0).every(n => n.gain === 0), 'volume 0 is silent');
});

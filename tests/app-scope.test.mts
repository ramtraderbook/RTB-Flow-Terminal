import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOKS_AWAY_MS, BOOKS_BACK_MS, BooksBack, activeIds, chipClick, emptyScopeMessage, inScope, kindOf, mapIds, scopeCounts, scopedOut } from '../src/app/scope.ts';
import type { AppState, Market } from '../src/app/store.ts';
import type { LiveBook } from '../src/app/wire.ts';

const markets: Market[] = [
  { instrumentId: 'binance:BTCUSDT', marketType: 'perpetual' }, { instrumentId: 'bybit:BTCUSDT', marketType: 'perpetual' },
  { instrumentId: 'coinbase:BTC-USD', marketType: 'spot' }, { instrumentId: 'kraken:BTC/USD', marketType: 'spot' },
];
const book = (id: string): LiveBook => ({ id, venue: id.split(':')[0]!, timestamp: 0, coarse: false, bids: { lo: new Float64Array(), hi: new Float64Array(), usd: new Float64Array() }, asks: { lo: new Float64Array(), hi: new Float64Array(), usd: new Float64Array() } });
const state = (scope: AppState['scope'], disabledVenues: string[] = [], ids = ['binance:BTCUSDT', 'bybit:BTCUSDT', 'coinbase:BTC-USD', 'kraken:BTC/USD', 'mystery:X']) =>
  ({ levels: { asOf: 0, books: ids.map(book) }, disabledVenues, scope, markets });

test('markets are spot or perpetual by their market type, unknown ones are neither', () => {
  assert.equal(kindOf(markets, 'coinbase:BTC-USD'), 'spot');
  assert.equal(kindOf(markets, 'bybit:BTCUSDT'), 'perp');
  assert.equal(kindOf(markets, 'mystery:X'), null);
  assert.equal(inScope('all', markets, 'mystery:X'), true, 'Both includes everything');
  assert.equal(inScope('spot', markets, 'mystery:X'), false);
});

test('the filter narrows the enabled venues and never widens them', () => {
  assert.deepEqual(activeIds(state('all')), ['binance:BTCUSDT', 'bybit:BTCUSDT', 'coinbase:BTC-USD', 'kraken:BTC/USD', 'mystery:X']);
  assert.deepEqual(activeIds(state('spot')), ['coinbase:BTC-USD', 'kraken:BTC/USD']);
  assert.deepEqual(activeIds(state('perp')), ['binance:BTCUSDT', 'bybit:BTCUSDT']);
  assert.deepEqual(activeIds(state('spot', ['coinbase'])), ['kraken:BTC/USD'], 'a venue switched off by its chip stays off under Spot');
});

test('a page back from a sleep keeps the books it showed on the map until their feeds are back', () => {
  const all = ['binance:BTCUSDT', 'bybit:BTCUSDT', 'coinbase:BTC-USD', 'kraken:BTC/USD'], back = new BooksBack();
  const drawn = (ids: string[], now: number, scope: AppState['scope'] = 'all', off: string[] = []): string[] => { const s = state(scope, off, ids); return mapIds(s, back.books(s.levels, now)); };
  assert.deepEqual(drawn(all, 1_000), all);
  assert.deepEqual(drawn(all.slice(1), 2_000), all.slice(1), 'awake, a book that goes is gone at once');
  assert.deepEqual(drawn(all, 3_000), all);
  // Asleep for an hour; the feeds return one by one.
  const woke = 3_600_000;
  assert.deepEqual(drawn([], woke), all, 'none is back yet');
  assert.deepEqual(drawn(['kraken:BTC/USD'], woke + 1_000), all, 'in the order they had: the same view, the same colours');
  assert.deepEqual(drawn(['kraken:BTC/USD', 'mystery:X'], woke + 1_200), [...all, 'mystery:X']);
  assert.deepEqual(drawn(['kraken:BTC/USD'], woke + 1_400, 'spot', ['coinbase']), ['kraken:BTC/USD'], 'the chips and the filter rule as ever');
  assert.deepEqual(drawn([...all].reverse(), woke + 4_000), [...all].reverse(), 'all back: the list as it comes');
  assert.deepEqual(drawn(all.slice(0, 2), woke + 5_000), all.slice(0, 2), 'and a book that goes then is gone at once again');
  // One whose feed stays away is let go after a while; a pause shorter than a sleep changes nothing.
  assert.deepEqual(drawn(all, woke + 6_000), all);
  const again = woke + 6_000 + BOOKS_AWAY_MS + 1;
  assert.deepEqual(drawn(all.slice(1), again), all);
  for (let t = again + 1_000; t < again + BOOKS_BACK_MS; t += 1_000) assert.deepEqual(drawn(all.slice(1), t), all);
  assert.deepEqual(drawn(all.slice(1), again + BOOKS_BACK_MS), all.slice(1));
  assert.deepEqual(drawn(all, again + BOOKS_BACK_MS + 1_000), all);
  assert.deepEqual(drawn(all.slice(1), again + BOOKS_BACK_MS + 1_000 + BOOKS_AWAY_MS), all.slice(1));
});

test('counts and the empty-view message describe what the filter leaves', () => {
  assert.deepEqual(scopeCounts(state('all', ['bybit'])), { spot: 2, perp: 1 });
  assert.equal(emptyScopeMessage(state('spot')), null);
  const onlyPerps = state('spot', [], ['binance:BTCUSDT', 'bybit:BTCUSDT']);
  assert.match(emptyScopeMessage(onlyPerps)!, /No spot venues are enabled/);
  assert.equal(emptyScopeMessage({ ...onlyPerps, scope: 'all' }), null, 'Both never reports an empty filter');
  assert.equal(emptyScopeMessage({ ...onlyPerps, levels: null }), null, 'nothing is loaded yet, so there is nothing to blame on the filter');
});

test('a venue the filter hides is dimmed, and a click on its chip shows it instead of flipping a switch nobody can see', () => {
  const spot = state('spot');
  assert.equal(scopedOut(spot, 'binance'), true, 'a perpetual venue under Spot');
  assert.equal(scopedOut(spot, 'coinbase'), false);
  assert.equal(scopedOut(spot, 'mystery'), true, 'a venue the market list does not classify is hidden by Spot and Perp, shown by Both');
  assert.equal(scopedOut(state('all'), 'mystery'), false);
  assert.equal(scopedOut(spot, 'nowhere'), true, 'a venue with no book at all has nothing in the filter');
  // dimmed and enabled: the click shows it
  assert.deepEqual(chipClick(spot, 'binance'), { disabledVenues: [], scope: 'all' });
  // dimmed and switched off: the click switches it on as well
  assert.deepEqual(chipClick(state('spot', ['binance', 'kraken']), 'binance'), { disabledVenues: ['kraken'], scope: 'all' });
  // not dimmed: an ordinary switch, and the filter is left alone
  assert.deepEqual(chipClick(spot, 'coinbase'), { disabledVenues: ['coinbase'] });
  assert.deepEqual(chipClick(state('spot', ['coinbase']), 'coinbase'), { disabledVenues: [] });
  assert.deepEqual(chipClick(state('all'), 'bybit'), { disabledVenues: ['bybit'] });
});

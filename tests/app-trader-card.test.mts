/** The trader card's facts (positions/trader/model.ts): the service's answer, the record's order, a close's range, Hyperliquid's answers. The figures are made up. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lifeOf, parseLives, rowOf } from '../src/app/positions/lives.ts';
import { DAY_MS, type Life } from '../src/app/positions/format.ts';
import { allTimePnl, closeProfit, closeRange, missingWhy, parseAccount, parsePortfolio, parseTrader, recordRows, shortAddress, stance } from '../src/app/positions/trader/model.ts';

const DAY = Date.parse('2026-01-05T00:00:00Z'), MIN = 60_000, M = DAY / MIN;
const ROW = ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'];
const GROUP = ['other', 'profitable', 'losing', 'unlabelled'];
const ADDRESS = `0x${'ab'.repeat(20)}`;
/** Opened `at` minutes into the day, closed (`gone`) at a minute and a price where given. */
const row = (id: number, at: number, price: number, o: { long?: 0 | 1; coins?: number; gone?: number; last?: number; end?: number; day?: number } = {}): unknown[] => {
  const m = M + (o.day ?? 0) * 1440;
  return [id, m + at, price, o.long ?? 1, 1, 2, o.coins ?? 1, o.coins ?? 1, o.coins ?? 1, price, [], m + (o.last ?? 1439), o.gone === undefined ? null : m + o.gone, o.end ?? null];
};
const answer = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  v: 1, coin: 'BTC', address: ADDRESS, row: ROW, group: GROUP,
  lives: [['2026-01-05', 1], ['2026-01-05', 2], ['2026-01-06', 3]], total: 3,
  days: { '2026-01-05': [row(1, 10, 100), row(2, 20, 110, { long: 0, gone: 90, last: 60, end: 105 })] }, more: [], unread: [], ...extra,
});

test('the service\'s answer is read, and anything else is refused whole', () => {
  const a = parseTrader(answer())!;
  assert.equal(a.address, ADDRESS);
  assert.deepEqual(a.lives, [{ day: '2026-01-05', id: 1 }, { day: '2026-01-05', id: 2 }, { day: '2026-01-06', id: 3 }]);
  assert.equal(a.total, 3);
  assert.equal(a.days.get('2026-01-05')!.n, 2);
  // An address not recorded is an answer too: the clicked row stands alone.
  const none = parseTrader(answer({ address: null, lives: [], total: 0, days: {} }))!;
  assert.equal(none.address, null);
  assert.equal(none.lives.length, 0);
  // More lives than listed: the total says so.
  assert.equal(parseTrader(answer({ total: 2_400 }))!.total, 2_400);
  // A total under what is listed is not believed.
  assert.equal(parseTrader(answer({ total: 1 }))!.total, 3);
  for (const bad of [null, [], {}, answer({ v: 2 }), answer({ address: '0xABC' }), answer({ address: `0x${'AB'.repeat(20)}` }), answer({ lives: [['2026-13-40', 1]] }),
    answer({ lives: [['2026-01-05', -1]] }), answer({ lives: [['2026-01-05', 1.5]] }), answer({ more: ['yesterday'] }), answer({ row: ROW.slice(1) }), answer({ days: { 'not a day': [] } })]) {
    assert.equal(parseTrader(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
});

test('the record lists the page\'s own copy first, then the answer\'s rows, then a file read since, and a position no file holds; newest first', () => {
  const a = parseTrader(answer())!;
  const today = parseLives({ v: 1, coin: 'BTC', day: '2026-01-06', asOf: DAY + 2 * DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(3, 5, 120, { day: 1 })] })!.rows;
  // The page's copy of position 1 says it closed; the answer's row did not know yet.
  const fresh = parseLives({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(1, 10, 100, { gone: 300, last: 280, end: 99 })] })!.rows;
  const held = (k: { day: string; id: number }): { life: Life; rows: typeof today; i: number } | null =>
    k.day === '2026-01-06' && k.id === 3 ? { life: lifeOf(today, 0, DAY + 2 * DAY_MS), rows: today, i: 0 } : k.id === 1 ? { life: lifeOf(fresh, 0, DAY + DAY_MS), rows: fresh, i: 0 } : null;
  const rows = recordRows(a, held, new Map());
  assert.deepEqual(rows.map(r => r.key.id), [3, 2, 1]);
  assert.ok(rows.find(r => r.key.id === 1)!.life!.end, 'the page\'s newer copy wins over the answer\'s');
  assert.equal(rows.find(r => r.key.id === 2)!.life!.side, -1);
  // Nothing holds it: listed with no row.
  const bare = recordRows(parseTrader(answer({ days: {} }))!, () => null, new Map());
  assert.ok(bare.every(r => r.life === null && r.i === -1));
  // A day read since fills it in.
  const file = parseLives({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(2, 20, 110, { long: 0 })] })!.rows;
  const filled = recordRows(parseTrader(answer({ days: {} }))!, () => null, new Map([['2026-01-05', { rows: file, asOf: DAY + DAY_MS }]]));
  assert.equal(filled.find(r => r.key.id === 2)!.life!.entry, 110);
});

test('a close\'s profit and its range: both sides, a short gaining as the price falls', () => {
  const a = parseTrader(answer())!;
  const short = recordRows(a, () => null, new Map()).find(r => r.key.id === 2)!.life!;
  // Short 1 BTC from 110, found closed at 105: +5.
  assert.equal(closeProfit(short), 5);
  // Between the checks the price went from 104 to 112: the profit lay between −2 and +6.
  assert.deepEqual(closeRange(short, 104, 112), { from: -2, to: 6 });
  const long: Life = { ...short, side: 1 };
  assert.deepEqual(closeRange(long, 104, 112), { from: -6, to: 2 });
  // Open, or prices that are not prices: no range.
  assert.equal(closeRange({ ...short, end: null }, 104, 112), null);
  assert.equal(closeRange(short, 0, 112), null);
  assert.equal(closeRange(short, 112, 104), null);
  assert.equal(closeProfit({ ...short, end: null }), null);
});

test('Hyperliquid\'s account: positions largest first, nothing invented for what it did not send', () => {
  const body = {
    marginSummary: { accountValue: '1000.5' },
    assetPositions: [
      { position: { coin: 'ETH', szi: '-2', positionValue: '6000', entryPx: '3100', unrealizedPnl: '200', leverage: { type: 'isolated', value: 5 }, liquidationPx: '3500' } },
      { position: { coin: 'BTC', szi: '0.5', positionValue: '45000', entryPx: '88000', unrealizedPnl: '1000', leverage: { type: 'cross', value: 20 }, liquidationPx: null } },
      { position: { coin: 'SOL', szi: '0', positionValue: '0', entryPx: '1', unrealizedPnl: '0' } },
      { position: { coin: 'XRP', szi: 'x', positionValue: '1', entryPx: '1', unrealizedPnl: '0' } },
      'not a position',
    ],
  };
  const acc = parseAccount(body, 7)!;
  assert.equal(acc.equity, 1000.5);
  assert.deepEqual(acc.positions.map(p => p.coin), ['BTC', 'ETH']);
  assert.deepEqual(acc.positions[1], { coin: 'ETH', side: -1, size: 2, usd: 6000, entry: 3100, pnl: 200, leverage: 5, cross: false, liq: 3500 });
  assert.equal(acc.positions[0]!.liq, null);
  assert.deepEqual(stance(acc.positions), { long: 45000, short: 6000, net: 39000, coins: 2 });
  for (const bad of [null, [], { marginSummary: {} , assetPositions: [] }, { marginSummary: { accountValue: '1' } }, { error: 'x' }]) assert.equal(parseAccount(bad, 0), null);
});

test('Hyperliquid\'s profit curves: the perpetuals\' all-time, month and week, in time order', () => {
  const body = [
    ['day', { pnlHistory: [[1, '5']] }],
    ['perpAllTime', { pnlHistory: [[1, '0'], [2, '10'], [2, '11'], [3, 'x'], [4, '-3']] }],
    ['perpWeek', { pnlHistory: [] }],
  ];
  const c = parsePortfolio(body)!;
  assert.deepEqual(c.all, { t: [1, 2, 4], v: [0, 10, -3] });
  assert.equal(c.week, undefined);
  assert.equal(c.month, undefined);
  assert.equal(allTimePnl(c), -3);
  assert.equal(allTimePnl({}), null);
  for (const bad of [null, {}, [], [[1, 2]]]) assert.equal(parsePortfolio(bad), null);
});

test('an address is shortened to its start and end', () => {
  assert.equal(shortAddress(ADDRESS), '0xabab…abab');
});

test('an answer names each position once, BTC\'s alone, with whole counts and days in order', () => {
  const twice = parseTrader(answer({ lives: [['2026-01-05', 1], ['2026-01-05', 1], ['2026-01-05', 2]], more: ['2026-01-03', '2026-01-01', '2026-01-03'] }))!;
  assert.deepEqual(twice.lives.map(l => l.id), [1, 2]);
  assert.deepEqual(twice.more, ['2026-01-01', '2026-01-03']);
  assert.equal(parseTrader(answer({ coin: 'ETH' })), null);
  // A count that is not whole is not taken: the count of positions listed is said instead.
  assert.equal(parseTrader(answer({ total: 10.7 }))!.total, 3);
  // The same number on two days is two positions.
  assert.deepEqual(parseTrader(answer({ lives: [['2026-01-04', 1], ['2026-01-05', 1]] }))!.lives.map(l => `${l.day}|${l.id}`), ['2026-01-04|1', '2026-01-05|1']);
  assert.deepEqual(parseTrader(answer({ unread: ['2026-01-04', '2026-01-02', '2026-01-04'] }))!.unread, ['2026-01-02', '2026-01-04']);
  assert.equal(parseTrader(answer({ unread: Array.from({ length: 600 }, () => '2026-01-01') })), null);
  assert.equal(parseTrader(answer({ more: Array.from({ length: 600 }, () => '2026-01-01') })), null);
  const many: Record<string, unknown[]> = {};
  for (let d = 0; d < 600; d++) many[new Date(DAY - d * DAY_MS).toISOString().slice(0, 10)] = [];
  assert.equal(parseTrader(answer({ days: many })), null);
});

test('a position worth under a dollar is left out, and a liquidation price far off its entry is none', () => {
  const pos = (coin: string, szi: string, usd: string, entry: string, liq: string) => ({ position: { coin, szi, positionValue: usd, entryPx: entry, unrealizedPnl: '0', leverage: { type: 'cross', value: 5 }, liquidationPx: liq } });
  const acc = parseAccount({ marginSummary: { accountValue: '10' }, assetPositions: [pos('IMX', '-0.1', '0.4', '0.12', '70156'), pos('APT', '-100', '56', '0.56', '2204923'),
    pos('BTC', '1', '45000', '45000', 'Infinity'), pos('ETH', '2', '6000', '3000', '2400'), pos('SOL', '10', '1000', '100', '4'), pos('X'.repeat(25), '1', '10', '10', '5')] }, 0)!;
  // Dust left out; a liquidation price kept near the market (ETH), none where it is far below it (SOL: 4 against a mark of 100) or not a number.
  assert.deepEqual(acc.positions.map(p => [p.coin, p.liq]), [['BTC', null], ['ETH', 2400], ['SOL', null], ['APT', null]]);
  assert.equal(stance(acc.positions).coins, 4);
  // Near the market now, not the entry: a long whose price went up thirty times keeps a liquidation price near today's.
  assert.equal(parseAccount({ marginSummary: { accountValue: '1' }, assetPositions: [pos('UP', '1', '300', '10', '250')] }, 0)!.positions[0]!.liq, 250);
  assert.equal(parseAccount({ marginSummary: { accountValue: '1' }, assetPositions: Array.from({ length: 1_001 }, () => ({})) }, 0), null);
});

test('a listed position with no row says why: too small for the files, being read, not readable, or not read here', () => {
  const a = parseTrader(answer({ more: ['2026-01-02', '2026-01-03'], unread: ['2026-01-04'] }))!;
  const none = new Set<string>();
  const no = (): boolean => false;
  assert.equal(missingWhy('2026-01-05', a, new Map(), none, none, no), 'small');
  assert.equal(missingWhy('2026-01-03', a, new Map([['2026-01-03', {}]]), none, none, no), 'small');
  assert.equal(missingWhy('2026-01-03', a, new Map(), new Set(['2026-01-03']), none, no), 'reading');
  assert.equal(missingWhy('2026-01-04', a, new Map(), none, none, no), 'unread');
  assert.equal(missingWhy('2026-01-02', a, new Map(), none, new Set(['2026-01-02']), no), 'unread');
  assert.equal(missingWhy('2026-01-02', a, new Map(), none, none, no), 'older');
  assert.equal(missingWhy('2026-01-06', a, new Map(), none, none, no), 'older');
  // A day the page holds for the map (today's, or one it drew) is read: a position not in it was too small for the files.
  assert.equal(missingWhy('2026-01-06', a, new Map(), none, none, d => d === '2026-01-06'), 'small');
  assert.equal(missingWhy('2026-01-02', a, new Map(), none, none, d => d === '2026-01-02'), 'small');
});

test('a profit curve answer with far more spans than Hyperliquid names is not one', () => {
  const span = (name: string) => [name, { pnlHistory: [[1, '0'], [2, '5']] }];
  assert.ok(parsePortfolio([span('perpAllTime')]));
  assert.equal(parsePortfolio([span('perpAllTime'), ...Array.from({ length: 64 }, (_, i) => span(`x${i}`))]), null);
  assert.equal(parsePortfolio([['perpAllTime', { pnlHistory: Array.from({ length: 20_001 }, (_, i) => [i, '1']) }]])?.all, undefined);
});

test('a row is found by its id, the first of two with one id, and none is -1', () => {
  const rows = parseLives({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(7, 10, 100), row(9, 20, 101), row(7, 30, 102)] })!.rows;
  assert.equal(rowOf(rows, 9), 1);
  assert.equal(rowOf(rows, 7), 0);
  assert.equal(rowOf(rows, 8), -1);
});

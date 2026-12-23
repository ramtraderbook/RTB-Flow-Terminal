import test from 'node:test';
import assert from 'node:assert/strict';
import { MINUS, OTHER, PLUS, PairRows, blocksOfMinutes, blocksOfOrders, byMinutes, pairSums, rowPrice, sideOfTrader } from '../src/app/trades/pairs.ts';
import { sumSlot } from '../src/app/live-lanes.ts';
import type { LiveCell, LiveFlowRow } from '../src/app/live-flows.ts';
import type { TapeOrder } from '../src/app/trader-tape.ts';

const T = 1_797_970_080_000, MIN = 60_000, ANY = { minUsd: 0, side: 'both' as const, group: true };
let n = 0;
const order = (dt: number, usd: number, pnl: number, buy = true, price = 50_000, size = 3): TapeOrder => ({ n: n++, t: T + dt, buy, usd, price, pnl, size });

test('the eight groups by all-time profit fall in the two columns, the rest in neither', () => {
  assert.deepEqual([-1, 0, 3, 4, 7].map(sideOfTrader), [OTHER, PLUS, PLUS, MINUS, MINUS]);
  assert.deepEqual([0, 1, 30, 60, 90, 120, 900].map(byMinutes), [false, false, false, true, false, true, true]);
});

test('each order goes to its own column alone; those in no group to none', () => {
  const rows = new PairRows(), orders = [order(0, 100, 0), order(500, 200, 5, false), order(900, 300, -1), order(1_500, 400, 7, false)];
  rows.add(orders, 0, 4, [], ANY);
  assert.deepEqual(rows.rows[PLUS].map(r => r.usd), [100]); assert.deepEqual(rows.rows[MINUS].map(r => r.usd), [200, 400]);
  assert.deepEqual(rows.rows[MINUS].map(r => r.buy), [false, false]);
});

test('a burst of one side in a tenth of a second is one row, whatever came in the other column meanwhile', () => {
  const rows = new PairRows();
  const orders = [order(0, 100, 0, true, 50_000), order(20, 900, 6), order(40, 300, 1, true, 60_000), order(60, 50, 0, false), order(110, 70, 0, false), order(120, 30, 0, false)];
  rows.add(orders, 0, 3, [], ANY); rows.add(orders, 3, 6, [], ANY); // in two goes: a file ends anywhere
  const [first, ...rest] = rows.rows[PLUS];
  assert.equal(first!.count, 2); assert.equal(first!.usd, 400); assert.ok(Math.abs(first!.coins - (100 / 50_000 + 300 / 60_000)) < 1e-12); assert.ok(rowPrice(first!) > 57_000);
  assert.equal(first!.pnl, -1, 'two groups in it: none is named'); assert.equal(first!.size, 3, 'the size they share is');
  assert.deepEqual(rest.map(r => [r.usd, r.count]), [[50, 1], [100, 2]]);
  const apart = new PairRows(); apart.add(orders, 0, 6, [], { ...ANY, group: false });
  assert.equal(apart.rows[PLUS].length, 5);
  for (const list of [...rows.rows, ...apart.rows]) for (let i = 1; i < list.length; i++) assert.ok(list[i]!.id > list[i - 1]!.id);
});

test('the smallest order and the side are kept to', () => {
  const orders = [order(0, 100, 0), order(1_000, 5_000, 0), order(2_000, 9_000, 0, false)], some = new PairRows(), sells = new PairRows();
  some.add(orders, 0, 3, [], { ...ANY, minUsd: 1_000 }); sells.add(orders, 0, 3, [], { ...ANY, side: 'sell' });
  assert.deepEqual(some.rows[PLUS].map(r => r.usd), [5_000, 9_000]); assert.deepEqual(sells.rows[PLUS].map(r => r.usd), [9_000]);
});

test('a gap is a line in both columns, once, where the orders go on', () => {
  const rows = new PairRows(), orders = [order(0, 1, 0), order(100, 2, 5), order(9_000, 3, 0), order(9_500, 4, 5)];
  const gaps = [{ from: T + 200, to: T + 4_000 }, { from: T + 5_000, to: T + 8_000 }];
  rows.add(orders, 0, 3, gaps, ANY); rows.add(orders, 3, 4, [gaps[0]!, { from: T + 5_000, to: T + 8_500 }], ANY);
  assert.deepEqual(rows.rows[PLUS].map(r => r.gap ?? r.usd), [1, T + 200, T + 5_000, 3]);
  assert.deepEqual(rows.rows[MINUS].map(r => r.gap ?? r.usd), [2, T + 200, T + 5_000, 4]);
  for (const list of rows.rows) for (let i = 1; i < list.length; i++) assert.ok(list[i]!.id > list[i - 1]!.id);
});

test('the last minute is added up from the orders let out, a straggler among them', () => {
  const orders = [order(-70_000, 1_000, 0), order(-50_000, 10, 0), order(-65_000, 500, 0), order(-10_000, 20, 5, false), order(-5_000, 40, -1), order(5_000, 9_999, 0)];
  const [plus, minus, other] = pairSums(orders, 5, T - MIN, T, false);
  assert.deepEqual([plus.buyUsd, plus.orders, minus.sellUsd, other.buyUsd], [10, 1, 20, 40]);
  assert.ok(Math.abs(pairSums(orders, 5, T - MIN, T, true)[MINUS].sell - 20 / 50_000) < 1e-12, 'in coins at each order\'s own price');
});

test('blocks under a minute are the orders added up: the one under way and those short of something said', () => {
  const orders = [order(0, 100, 0), order(900, 50, 5, false), order(10_500, 7, -1), order(11_000, 9, 0)];
  const blocks = blocksOfOrders(orders, 4, 10_000, ANY, T + 500, T + 12_000, [{ from: T + 9_000, to: T + 10_100 }], false);
  assert.deepEqual(blocks.map(b => [b.t - T, b.groups.map(g => g.buyUsd - g.sellUsd), b.partial, b.forming]), [[0, [100, -50, 0], true, false], [10_000, [9, 0, 7], true, true]]);
  assert.equal(blocksOfOrders(orders, 1, 10_000, ANY, T, T + 12_000, [], false).length, 1, 'only what has been let out');
});

const cell = (buy: number, sell: number): LiveCell => [0, 0, 0, 0, buy, sell], zero: LiveCell = [0, 0, 0, 0, 0, 0];
const minute = (i: number, plus: number, minus: number, other: number, coverMs = MIN): LiveFlowRow => ({
  t: T + i * MIN, coverMs, price: 50_000, all: cell(plus + other, minus), pnl: [cell(plus, 0), zero, zero, zero, zero, cell(0, minus), zero, zero], pnlOther: cell(other, 0),
  size: Array.from({ length: 8 }, () => zero), sizeOther: cell(plus + other, minus), makers: null });

test('blocks of whole minutes are the counted minutes, a stretch nobody recorded one line', () => {
  const minutes = [minute(0, 100, 10, 1), minute(1, 200, 20, 2), minute(6, 300, 30, 3), minute(7, 400, 40, 4, 20_000)];
  const slots = [0, 2, 6].map(i => sumSlot(T + i * MIN, 2 * MIN, minutes.filter(r => r.t >= T + i * MIN && r.t < T + (i + 2) * MIN))).filter(s => s.rows > 0);
  const ask = { slots, unitMs: 2 * MIN, from: T, to: T + 8 * MIN, since: T - 10 * MIN, edge: T + 8 * MIN, knows: () => true, side: 'both' as const, coins: false };
  const blocks = blocksOfMinutes(ask);
  assert.deepEqual(blocks.map(b => (b.t - T) / MIN), [0, 2, 6]);
  assert.deepEqual(blocks[0]!.groups.map(g => [g.buyUsd, g.sellUsd]), [[300, 0], [0, 30], [3, 0]]);
  assert.equal(blocks[1]!.gapTo, T + 6 * MIN); assert.equal(blocks[0]!.partial, false); assert.equal(blocks[2]!.partial, true);
  assert.ok(Math.abs(blocksOfMinutes({ ...ask, coins: true })[0]!.groups[PLUS].buy - 300 / 50_000) < 1e-9);
  assert.deepEqual(blocksOfMinutes({ ...ask, side: 'sell' })[0]!.groups.map(g => [g.buyUsd, g.sellUsd]), [[0, 0], [0, 30], [0, 0]]);
  assert.deepEqual(blocksOfMinutes({ ...ask, knows: () => false }).map(b => b.gapTo), [null, null], 'a file not read yet is no gap');
  assert.equal(blocksOfMinutes({ ...ask, edge: T + 7 * MIN + 30_000 }).at(-1)!.forming, true);
});

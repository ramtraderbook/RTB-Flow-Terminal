import test from 'node:test';
import assert from 'node:assert/strict';
import { readWhole, withMore, type Print } from '../src/app/prints.ts';

const MIN = 60_000, T = 1_790_000_000_000 - 1_790_000_000_000 % MIN, HL = 'hyperliquid:BTC';
const order = (usd: number, o: Partial<Print> = {}): Print => ({ t: T + 1_000, id: HL, side: 'buy', price: 100_000, usd, ...o });

test('a bar\'s orders read again for the smaller ones: each order once, in time order, inside the bar alone', () => {
  const held = [order(900_000, { t: T - 1 }), order(800_000, { t: T + 500 }), order(700_000, { t: T + 40_000 }), order(600_000, { t: T + MIN })];
  const more = [order(30_000, { t: T + 100 }), order(800_000, { t: T + 500 }), order(26_000, { t: T + 50_000 }), order(27_000, { t: T + MIN + 5 })];
  const all = withMore(held, more, { from: T, to: T + MIN });
  assert.deepEqual(all.map(p => p.usd), [30_000, 800_000, 700_000, 26_000]);
  assert.equal(all[1], held[1], 'the one the page holds already, not a copy: it may be drawn among the largest');
});

test('a bar of more orders than one answer holds is asked for in halves, and what is still cut is said to be', async () => {
  // An exchange of large orders and Hyperliquid's small ones: each answer holds the five largest of its stretch, as the recording's holds its thousands.
  const all = Array.from({ length: 40 }, (_, i) => order(i % 2 ? 900_000 + i : 30_000 + i, { t: T + i * 2 * MIN, id: i % 2 ? 'binance:BTCUSDT' : HL })), asked: [number, number][] = [];
  const of = (most: number) => async (from: number, to: number): Promise<{ prints: Print[]; floor: number }> => {
    asked.push([from, to]);
    const here = all.filter(p => p.t >= from && p.t < to), kept = [...here].sort((a, b) => b.usd - a.usd).slice(0, most);
    return { prints: kept.sort((a, b) => a.t - b.t), floor: here.length >= most ? Math.min(...kept.map(p => p.usd)) : 25_000 };
  };
  const end = T + 80 * MIN, got = await readWhole(of(12), T, end, 25_000);
  assert.equal(got.whole, true); assert.deepEqual(got.prints, all, 'every order once, in time order');
  assert.equal(asked.length, 7, 'in quarters');
  asked.length = 0; const one = await readWhole(of(1_000), T, end, 25_000);
  assert.equal(one.whole, true); assert.equal(asked.length, 1, 'one question where one is enough');
  asked.length = 0; const cut = await readWhole(of(2), T, end, 25_000);
  assert.equal(cut.whole, false); assert.ok(asked.length <= 12 && cut.prints.length < all.length);
  assert.deepEqual([got.floor, cut.prints.filter(p => p.usd >= cut.floor)], [25_000, all.filter(p => p.usd >= cut.floor)], 'and from which size none is missing'); assert.ok(cut.floor < 900_039, 'a size some of them have');
  assert.ok(asked.every(([a, b]) => b > a && (a - T) % MIN === 0), 'halved at whole minutes');
  await assert.rejects(readWhole(async () => { throw new Error('no answer'); }, T, end, 25_000));
});

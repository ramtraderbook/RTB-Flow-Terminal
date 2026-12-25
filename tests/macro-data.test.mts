import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DAY, dayAt } from '../src/app/macro/candles.ts';
import { dayOf, joined, onDays, readBitview, readChain, readCost, readLeft, readPrices, unpack } from '../src/app/macro/data.ts';

const at = (name: string): string => `src/app/public/macro/${name}`, json = (name: string): unknown => JSON.parse(readFileSync(at(name), 'utf8'));
const bytes = (name: string): ArrayBuffer => { const b = readFileSync(at(name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };

test('every coin\'s file is whole: sane candles, day after day, from the sources it names', () => {
  const files = readdirSync(at('prices')); assert.equal(files.length, 10);
  for (const f of files) {
    const p = readPrices(json(`prices/${f}`)); assert.ok(p, f);
    const { days: d } = p!; assert.equal(`${p!.coin}.json`, f); assert.equal(d.from % DAY, 0); assert.equal(p!.parts[0]!.from, d.from);
    for (let i = 0; i < d.n; i++) assert.ok(d.l[i]! > 0 && d.l[i]! <= Math.min(d.o[i]!, d.c[i]!) && d.h[i]! >= Math.max(d.o[i]!, d.c[i]!), `${f} day ${i}`);
    // No print stands alone many times away from the days around it.
    for (let i = 1; i < d.n - 1; i++) assert.ok(d.h[i]! < 4 * Math.max(d.h[i - 1]!, d.h[i + 1]!, d.c[i]!) && d.l[i]! * 4 > Math.min(d.l[i - 1]!, d.l[i + 1]!, d.c[i]!), `${f} day ${i} is a freak print`);
  }
  const btc = readPrices(json('prices/BTC.json'))!, top = dayAt(btc.days, Date.UTC(2025, 9, 6)), old = dayAt(btc.days, Date.UTC(2017, 11, 17));
  assert.equal(btc.days.h[top], 126199.63); assert.equal(btc.days.h[old], 19798.68, 'Binance\'s own high of December 2017'); assert.equal(btc.parts.length, 3);
  assert.ok(btc.cut.size === 3 && [...btc.cut.keys()].every(i => i < 500));
});

test('a file that is not of its form is not read', () => {
  const good = json('prices/SOL.json') as Record<string, unknown>;
  for (const bad of [null, [], 'x', { ...good, version: 2 }, { ...good, from: '2020-8-11' }, { ...good, c: (good.c as number[]).slice(1) }, { ...good, l: (good.l as number[]).map(() => 1e12) }, { ...good, o: ['1'] }, { ...good, decimals: 1.5 }]) assert.equal(readPrices(bad), null);
  assert.equal(readChain({ version: 1, id: 'x', from: 'soon', data: [1] }), null); assert.equal(readBitview({ index: 'week1', start: 0, data: [1] }, 'x'), null);
  assert.ok(Number.isNaN(dayOf('2024-02-31x')) && dayOf('2024-02-29') === Date.UTC(2024, 1, 29));
});

test('a newer answer is laid over a series\' end, and a series lies on the coin\'s own days', () => {
  const a = readChain({ version: 1, id: 'x', from: '2009-01-03', data: [1, null, 3] })!, b = readBitview({ index: 'day1', start: 4, data: [33, 4, null, 6] }, 'x')!, j = joined(a, b);
  assert.deepEqual([...j.data], [1, NaN, 33, 4, NaN, 6]);
  assert.deepEqual([...onDays(j, { from: Date.UTC(2009, 0, 2), n: 4 })], [NaN, 1, NaN, 33]);
  assert.equal(joined(a, readBitview({ index: 'day1', start: 0, data: [9] }, 'x')!), a, 'an answer from before the series is not its end');
});

test('the cost map holds what Bitview says, and its totals are the coins there are', async () => {
  const m = (await readCost(bytes('cost.bin')))!; assert.ok(m);
  assert.ok(m.cols > 850 && m.rows === 670); assert.equal(new Date(m.time(0)).toISOString().slice(0, 10), '2010-08-23', 'the end of 22 August');
  // Told on 20 December 2026: a column the file keeps, however many Sundays it has gained since.
  const at = m.columnAt(Date.UTC(2026, 11, 21)), last = m.column(at), sum = last.reduce((a, b) => a + b, 0), old = m.column(at, 'old').reduce((a, b) => a + b, 0);
  assert.ok(sum > 18.2e6 && sum < 18.7e6, `${sum} coins with a price`); assert.ok(old > 12e6 && old < sum);
  // 1,021 thousand coins on the step from $83,176.38 to $85,113.80, which Bitview names by its lower edge (its profile of that day).
  const r = m.rowFrom(83176.38); assert.ok(Math.abs(m.coins(at, r) / 1_021_000 - 1) < 0.01); assert.deepEqual([m.row(83_200), m.row(85_100), m.row(85_200), m.row(83_100)], [r, r, r + 1, r - 1]);
  assert.ok(Math.abs(m.price(r - 0.5) - 83176.38) < 0.01 && Math.abs(m.price(r + 0.5) - 85113.80) < 0.01 && Math.abs(m.price(r) - Math.sqrt(83176.38 * 85113.80)) < 0.01, 'a row goes by its middle');
  assert.deepEqual([m.under(r, 83_000), m.under(r, 86_000)], [0, 1]); assert.ok(Math.abs(m.under(r, Math.sqrt(83176.38 * 85113.80)) - 0.5) < 1e-6);
  // With the 1.64 million coins that never had a price it is all the coins there were.
  assert.ok(Math.abs(m.freeAt(at) - 1_635_689) < 2); assert.ok(Math.abs((sum + m.freeAt(at)) / 20_127_879 - 1) < 0.001); assert.ok(m.freeAt(at, 'old') > 1.6e6);
  assert.equal(m.columnAt(m.time(5)), 5); assert.equal(m.columnAt(m.time(5) - 1), 4); assert.equal(m.columnAt(Date.UTC(2009, 0, 1)), -1);
  const more = m.with(last, null, 48_000); assert.equal(more.cols, m.cols + 1); assert.ok(Math.abs(more.column(m.cols).reduce((a, b) => a + b, 0) / sum - 1) < 0.002); assert.equal(more.coins(m.cols, 300, 'old'), m.coins(m.cols - 1, 300, 'old')); assert.equal(more.freeAt(m.cols), m.freeAt(m.cols - 1), 'coins that never had a price stay as they were'); assert.equal(m.with(last, null, 48_000, undefined, { all: 7, old: 5 }).freeAt(m.cols, 'old'), 5);
  assert.equal(await readCost(new ArrayBuffer(3)), null); assert.equal(await unpack(new ArrayBuffer(64)), null);
});

test('what is left adds up to all the coins at every date, and only ever shrinks', async () => {
  const t = (await readLeft(bytes('left.bin')))!; assert.ok(t); assert.ok(t.dates >= 198);
  for (const m of [0, 60, 120, t.dates - 1]) { let s = 0; for (let d = 0; d < t.days; d++) s += t.left(d, m); assert.ok(Math.abs(s / t.supply[m]! - 1) < 0.002, `${s} of ${t.supply[m]} at ${m}`); }
  for (let d = 400; d < t.days; d += 97) for (let m = t.since(d) + 1; m < t.dates; m++) assert.ok(t.left(d, m) <= t.left(d, m - 1) * 1.0001, `day ${d} grew at ${m}`);
  // 9 February to 6 March 2021 between $46,000 and $50,000: 895 thousand coins at the month's end, 35 thousand today.
  assert.equal(t.dateAt(Date.UTC(2021, 2, 1)), t.dateAt(Date.UTC(2021, 2, 30))); assert.equal(t.left(100, 0) > 0, true); assert.equal(t.left(t.days - 1, 10), 0);
});

test('a newer column is laid beside the last: it is the newest from the moment it was taken, and the ones before stay', async () => {
  const cost = (await readCost(await bytes('cost.bin')))!, last = cost.cols - 1, tip = cost.time(last) + 3 * DAY, column = new Float64Array(cost.rows); column[100] = 5000; const more = cost.with(column, null, 47_000, tip);
  assert.equal(more.cols, cost.cols + 1); assert.equal(more.columnAt(tip), cost.cols); assert.equal(more.columnAt(tip - 1), last, 'the day before it was taken the last week’s still stands'); assert.equal(more.columnAt(cost.time(3)), 3); assert.equal(more.close[cost.cols], 47_000);
  assert.ok(Math.abs(more.coins(cost.cols, 100) / 5000 - 1) < 0.01, 'kept in the file’s own steps'); assert.equal(more.coins(cost.cols, 101), 0); assert.equal(more.coins(3, 40), cost.coins(3, 40)); assert.equal(more.coins(cost.cols, 200, 'old'), cost.coins(last, 200, 'old'), 'without a newer answer the old coins are last week’s');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY, dayAt, type Days } from '../src/app/macro/candles.ts';
import { CostMap, LeftTable, readCost, readLeft, readPrices } from '../src/app/macro/data.ts';
import { closesAt, mostOf, rowsIn, traceOf, weightAt } from '../src/app/macro/here.ts';
import { survivorsOf, visitsOf } from '../src/app/macro/survived.ts';
import { FROM } from './kit-help.mts';

const bytes = (name: string): ArrayBuffer => { const b = readFileSync(`src/app/public/macro/${name}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };

/**
 * A small market of 70 days: each day trades from its low to its high and leaves `coins(day, row)` coins behind that never move again. The map is
 * taken every seven days, what is left of each day once a month.
 */
function planted(coins: (day: number, row: number) => number, low: (day: number) => number, high: (day: number) => number): { days: Days; cost: CostMap; left: LeftTable } {
  const n = 70, rows = 60, lowest = 2, per = 40, amount = Float64Array.from({ length: 60_001 }, (_, i) => i / 10), cols = n / 7, price = (r: number): number => 10 ** (lowest + r / per);
  const all = new Uint16Array(cols * rows); for (let c = 0; c < cols; c++) for (let d = 0; d < (c + 1) * 7; d++) for (let r = 0; r < rows; r++) all[c * rows + r]! += Math.round(coins(d, r) * 10);
  // Column i is taken at the end of day 7 i + 6.
  const cost = new CostMap(FROM + 6 * DAY, 7 * DAY, cols, rows, lowest, per, amount, { all, old: new Uint16Array(all.length) }, new Float64Array(cols).fill(500));
  const at = Int32Array.from([29, 59, 69]), total = Array.from({ length: n }, (_, d) => { let s = 0; for (let r = 0; r < rows; r++) s += coins(d, r); return Math.round(s * 10); }), cells: number[] = [], starts = new Int32Array(n), first = new Int32Array(n);
  for (let d = 0; d < n; d++) { const m = at.findIndex(a => a >= d); starts[d] = cells.length; first[d] = m; for (let k = m; k < at.length; k++) cells.push(total[d]!); }
  const left = new LeftTable(FROM, n, at, new Float64Array(3).fill(1), amount, Uint16Array.from(cells), starts, first), l = Float64Array.from({ length: n }, (_, d) => price(low(d) - 0.4)), h = Float64Array.from({ length: n }, (_, d) => price(high(d) + 0.4)), c = l.map((x, i) => Math.sqrt(x * h[i]!));
  return { days: { from: FROM, n, o: c.slice(), h, l, c, v: new Float64Array(n).fill(1) }, cost, left };
}

test('coins are given back to the days that left them, and a row adds up to what the map holds', () => {
  // Every day trades over eight rows and leaves a little everywhere; day 40 leaves a wall in row 30 alone.
  const low = (d: number): number => 24 + (d % 5), high = (d: number): number => low(d) + 7, coins = (d: number, r: number): number => (r >= low(d) && r <= high(d) ? 2 : 0) + (d === 40 && r === 30 ? 300 : 0), { days, cost, left } = planted(coins, low, high), tr = traceOf(days, left, cost)!;
  assert.ok(tr.off < 0.01, `days and rows agree: ${tr.off}`);
  for (let r = 0; r < cost.rows; r++) { const sum = tr.days(r, r).reduce((s, q) => s + q.coins, 0); assert.ok(Math.abs(sum - cost.coins(cost.cols - 1, r)) < 1e-6 * Math.max(1, sum) + 1e-6, `row ${r}`); }
  const wall = tr.days(30, 30), of40 = wall.find(q => q.day === 40)!.coins, top = mostOf(wall)!; // Its whole week landed there by the map, so some of the wall is laid on the days beside it: never too much on the day itself.
  assert.ok(of40 > 0.75 * 302 && of40 <= 316, `${of40} of the 302 coins day 40 left there`); assert.deepEqual([top.from, top.to], [40, 40]); assert.ok(top.share > 0.5 && top.share < 302 / 440);
  // A day never gets coins in a row it did not trade at.
  for (let r = 0; r < cost.rows; r++) for (const q of tr.days(r, r)) assert.ok(r >= low(q.day) - 1 && r <= high(q.day) + 1, `day ${q.day} in row ${r}`);
  // Asked about an earlier day it knows nothing of what came after.
  const then = traceOf(days, left, cost, 35)!; assert.equal(then.until, 35); assert.ok(then.days(0, cost.rows - 1).every(q => q.day < 35)); assert.equal(traceOf(days, left, cost, 20), null, 'before the first date of the table');
});

test('where most of them moved: one day if it holds a third, else the stretch with the most', () => {
  assert.deepEqual(mostOf([{ day: 3, coins: 10 }, { day: 90, coins: 50 }, { day: 91, coins: 40 }]), { from: 90, to: 90, share: 0.5 });
  const flat = [...Array.from({ length: 10 }, (_, i) => ({ day: 10 + i * 9, coins: 5 })), ...Array.from({ length: 4 }, (_, i) => ({ day: 300 + i, coins: 6 }))], top = mostOf(flat)!; assert.deepEqual([top.from, top.to], [10, 91], 'gaps of up to ten days are one stretch'); assert.ok(Math.abs(top.share - 50 / 74) < 1e-9);
  assert.equal(mostOf([]), null); assert.equal(mostOf([{ day: 1, coins: 0 }]), null);
});

test('a price says how many would be in profit and how often it closed under it', () => {
  const { days, cost } = planted((d, r) => r === 10 || r === 30 ? 1 : 0, () => 10, () => 30), end = days.from + days.n * DAY, w = weightAt(cost, 10, 10, end, cost.price(20)); assert.deepEqual([w.here, w.under, w.all], [70, 70, 140]);
  assert.deepEqual(weightAt(cost, 0, 5, days.from - DAY, 1), { here: 0, all: 0, under: 0 }, 'before the first column');
  const c = Float64Array.from([5, 7, 6, 9, 4]), d: Days = { from: FROM, n: 5, o: c, h: c, l: c, c, v: c }; assert.deepEqual(closesAt(d, 6.5), { under: 3 / 5, first: 1 }); assert.deepEqual(closesAt(d, 10), { under: 1, first: -1 }); assert.deepEqual(closesAt(d, 1), { under: 0, first: 0 });
  assert.deepEqual(rowsIn(cost, cost.price(12), cost.price(15)), [12, 15]); assert.deepEqual(rowsIn(cost, 1e-9, 1e-8), [0, 0]); assert.deepEqual(rowsIn(cost, 1e12, 1e13), [59, 59]);
});

test('visits to a band are told apart by more than ten days away, and count what is left of each', () => {
  const c = Float64Array.from({ length: 70 }, (_, d) => (d < 10 || (d >= 14 && d < 18) || d >= 60 ? 300 : 900)), days: Days = { from: FROM, n: 70, o: c, h: c, l: c, c, v: c };
  assert.deepEqual(visitsOf(days, 250, 350).map(v => [v.from, v.to, v.at.length]), [[0, 17, 14], [60, 69, 10]]);
  const { left } = planted((d, r) => (r === 5 ? d + 1 : 0), () => 5, () => 5), s = survivorsOf(days, left, 250, 350); assert.equal(s.length, 2); assert.equal(s[1]!.left, Array.from({ length: 10 }, (_, i) => 61 + i).reduce((a, b) => a + b, 0)); assert.equal(s[1]!.largest, 70); assert.ok(s[0]!.moved >= s[0]!.left);
});

test('on Bitcoin: the share at a loss is what Bitview counts coin by coin', async () => {
  const cost = (await readCost(bytes('cost.bin')))!, share = (day: string, close: number): number => { const w = weightAt(cost, 0, 0, Date.parse(`${day}T00:00:00Z`) + DAY, close); return 1 - w.under / w.all; };
  // Its own supply_in_loss over all coins, on Sundays the map holds, at the close it used.
  for (const [day, close, says] of [['2015-01-18', 0, 0.572], ['2018-12-16', 3235.05, 0.596], ['2022-11-20', 0, 0.549], ['2026-12-20', 46235.56, 0.545]] as const) { const col = cost.columnAt(Date.parse(`${day}T00:00:00Z`) + DAY), got = share(day, close || cost.close[col]!); assert.ok(Math.abs(got - says) < 0.004, `${day}: ${got.toFixed(4)} against ${says}`); }
});

test('on Bitcoin: the wall of 22 November 2025 is found on its day', async () => {
  const days = readPrices(JSON.parse(readFileSync('src/app/public/macro/prices/BTC.json', 'utf8')))!.days, cost = (await readCost(bytes('cost.bin')))!, left = (await readLeft(bytes('left.bin')))!, tr = traceOf(days, left, cost)!; assert.ok(tr.off < 0.05, `the days are off by ${(tr.off * 100).toFixed(1)} %`);
  const [a, b] = rowsIn(cost, 82_500, 86_000), top = mostOf(tr.days(a, b))!; assert.equal(top.from, dayAt(days, Date.UTC(2025, 10, 22))); assert.equal(top.from, top.to); assert.ok(top.share > 0.35 && top.share < 0.6, `${top.share}`);
});

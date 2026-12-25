import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { firstDays, type Days } from '../src/app/macro/candles.ts';
import { readPrices } from '../src/app/macro/data.ts';
import { daysLike, fallsOf, lowestAfter, pickDay, underNow, type Fall, type Like, type LikeDay } from '../src/app/macro/tour/like.ts';

/** Days whose open, high, low and close are all one price. */
const daysOf = (...p: number[]): Days => { const a = Float64Array.from(p); return { from: 0, n: p.length, o: a, h: a, l: a, c: a, v: new Float64Array(p.length) }; };
const run = (from: number, to: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + (to - from) * (i + 1) / n);
const held = (coin: string): Days => readPrices(JSON.parse(fs.readFileSync(`src/app/public/macro/prices/${coin}.json`, 'utf8')))!.days;

test('a fall runs from a high to its lowest price and is over at the next higher high; one still under way is not told', () => {
  const d = daysOf(50, 100, 80, 40, 60, 90, 101, 120, 70, 80), f = fallsOf(d);
  assert.deepEqual(f.map(q => [q.high, q.low, q.over, Number(q.depth.toFixed(2))]), [[1, 3, 6, 0.6]]);
  // The fall from 120 has seen no higher high yet: whether its low is behind it, nobody can say.
  assert.deepEqual(underNow(d), { under: 1 - 80 / 120, high: 7 });
  assert.deepEqual(fallsOf(d, 0.7), [], 'a fall smaller than asked for is none');
});

test('days like today are those as far under their high, each with what came after it', () => {
  // 200 days to a high of 100, down to 30 in 70 days, up to 110 in 80, and now down to 60 % of it.
  const d = daysOf(...run(10, 100, 200), ...run(100, 30, 70), ...run(30, 110, 80), ...run(110, 44, 60)), like = daysLike(d);
  assert.equal(like.today, false, 'too few of them are no choice: the tour then takes a depth of its own');
  const own = daysLike(daysOf(...run(10, 100, 200), ...run(100, 30, 700), ...run(30, 110, 800), ...run(110, 44, 60)));
  assert.equal(own.today, true); assert.equal(own.falls, 1); assert.ok(own.days.length > 60);
  for (const q of own.days) { assert.ok(Math.abs(q.under - own.under) <= 0.05 + 1e-9); assert.equal(q.ahead, q.day < q.fall.low); assert.ok(q.day > q.fall.high && q.day < q.fall.over); }
  assert.equal(own.ahead, own.days.filter(q => q.ahead).length); assert.ok(own.ahead > 0 && own.ahead < own.days.length);
});

test('near its high a price has no day like it, and the depth the tour takes instead is said to be its own', () => {
  const like = daysLike(daysOf(...run(10, 100, 200), ...run(100, 30, 700), ...run(30, 110, 800))); assert.equal(like.today, false); assert.equal(like.under, 0.5);
});

/** Chance that comes out as told: a fall, then a side of its low, then a day on it. */
const drawn = (...of: number[]): (() => number) => { let i = 0; return () => of[i++ % of.length]!; };

test('the day that is shown is drawn by chance: a fall, then the side of its low, then a day, and never one that was shown already', () => {
  const fall = (high: number): Fall => ({ high, low: high + 10, over: high + 100, depth: 0.7 }), one = fall(0), two = fall(200), at = (f: Fall, day: number): LikeDay => ({ day, fall: f, under: 0.6, ahead: day < f.low });
  // Of the first fall two days before its low and six after it; of the second one before and one after.
  const days = [at(one, 5), at(one, 6), ...[20, 21, 22, 23, 24, 25].map(d => at(one, d)), at(two, 205), at(two, 230)], like: Like = { under: 0.6, today: true, days, falls: 2, ahead: 3 };
  assert.equal(pickDay(like, drawn(0, 0, 0))!.day, 5); assert.equal(pickDay(like, drawn(0, 0.49, 0.99))!.day, 6); assert.equal(pickDay(like, drawn(0, 0.5, 0))!.day, 20); assert.equal(pickDay(like, drawn(0.99, 0.2, 0.7))!.day, 205); assert.equal(pickDay(like, drawn(0.99, 0.9, 0.7))!.day, 230);
  const seen = new Set<number>(); let ahead = 0, first = 0; for (let i = 0; i < 40; i++) for (let k = 0; k < 40; k++) { const q = pickDay(like, drawn((i + 0.5) / 40, (k + 0.5) / 40, (i * 40 + k) % 97 / 97))!; seen.add(q.day); if (q.ahead) ahead++; if (q.fall === one) first++; }
  assert.equal(seen.size, days.length, 'every one of them can come'); assert.equal(ahead, 800, 'the low is ahead as often as behind, however many days lie on either side'); assert.equal(first, 800, 'and a long fall comes no more often than a short one');
  assert.equal(pickDay(like, drawn(0, 0, 0), [5])!.fall, two, 'a fall that has had its turn waits for the others'); assert.equal(pickDay(like, drawn(0, 0, 0), [5, 205])!.day, 6); assert.equal(pickDay(like, drawn(0, 0, 0), [5, 6, 205, 230])!.day, 20, 'with none left on that side the other one is asked');
  assert.ok(pickDay(like, drawn(0.5), days.map(q => q.day)), 'all of them shown, they begin again'); assert.equal(pickDay({ ...like, days: [] }, drawn(0.5)), null);
});

test('with its low behind it a day can still have seen the price fall, and how far is told', () => {
  const d = daysOf(100, 60, 30, 50, 40, 70, 110), fall: Fall = { high: 0, low: 2, over: 6, depth: 0.7 }, on = (day: number): LikeDay => ({ day, fall, under: 0.5, ahead: day < 2 });
  assert.deepEqual(lowestAfter(d, on(3)), { day: 4, share: 1 - 40 / 50 }); assert.equal(lowestAfter(d, on(2)), null); assert.equal(lowestAfter(d, on(5)), null); assert.deepEqual(lowestAfter(d, on(1)), { day: 2, share: 0.5 });
});

test('in the histories of the page the low of the great falls is where people know it to be', () => {
  const d = held('BTC'), day = (i: number): string => new Date(d.from + i * 86_400_000).toISOString().slice(0, 10), known = firstDays(d, Math.floor((Date.UTC(2026, 11, 21) - d.from) / 86_400_000) + 1);
  const great = fallsOf(known, 0.5).filter(f => f.over - f.high >= 300).map(f => `${day(f.high)} ${day(f.low)}`);
  for (const f of ['2013-11-30 2015-01-14', '2017-12-17 2018-12-15', '2021-11-10 2022-11-21']) assert.ok(great.includes(f), `${f} in ${great.join(', ')}`);
  const like = daysLike(known); assert.equal(like.today, true); assert.ok(like.falls >= 4 && like.days.length > 500);
});

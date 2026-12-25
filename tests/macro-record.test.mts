import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casesOf, daysAbove, restOf } from '../src/app/macro/record.ts';
import type { Days } from '../src/app/macro/candles.ts';

const days = (c: number[]): Days => { const a = Float64Array.from(c); return { from: 0, n: c.length, o: a, h: a, l: a, c: a, v: a }; };

test('a stretch of extreme days is one case, however long; a new one needs two months between', () => {
  const place = new Array(1000).fill(0.5); for (const i of [100, 101, 102, 140, 199]) place[i] = 0.97; for (const i of [270, 271]) place[i] = 0.99; place[600] = 0.02;
  const c = casesOf(place, days(Array.from({ length: 1000 }, (_, i) => 100 + i)), 'high', 200);
  assert.deepEqual(c.map(x => [x.day, x.days, x.known]), [[100, 5, false], [270, 2, true]]);
  assert.ok(Math.abs(c[0]!.after - 365 / 200) < 1e-9);
  assert.equal(casesOf(place, days(new Array(1000).fill(1)), 'low', 0).length, 1);
});
test('a case whose year is not over yet has no outcome, and an undated rule has no record', () => {
  const place = [0.5, 0.96, 0.5], c = casesOf(place, days([1, 2, 3]), 'high', -1);
  assert.equal(c.length, 1); assert.ok(Number.isNaN(c[0]!.after)); assert.equal(c[0]!.known, false);
});
test('days above a line count only the days it has', () => { assert.deepEqual(daysAbove([NaN, 1, 2, 3], [9, 2, 2, 7], 1), { above: 2, of: 3 }); assert.deepEqual(daysAbove([NaN, 1, 2, 3], [9, 2, 2, 7], 3), { above: 0, of: 3 }); });
test('a pulled line rests on a plain multiple beside it and else keeps its own', () => { assert.equal(restOf(2.02), 2); assert.equal(restOf(2.41), 2.4); assert.equal(restOf(2.2), 2.2); assert.equal(restOf(15.7), 15.7); assert.equal(restOf(1.61), 1.6); });

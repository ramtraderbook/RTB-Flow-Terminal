// How long a price or a reading stayed beyond a line (macro/streaks.ts): on each day with nothing but what was known by then.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BACK, LEAST, countsOf, middleOf, rareSide, rarerSide, streakOn, stretchesOf } from '../src/app/macro/streaks.ts';

/** Days beyond a line at 0, as 1 (above), -1 (below) and NaN (nothing known), from lengths: `[-3, 5]` is three days below and then five above. */
const days = (...runs: number[]): Float64Array => Float64Array.from(runs.flatMap(k => Array.from({ length: Math.abs(k) }, () => Math.sign(k))));
const zero = (): number => 0;
const on = (r: Float64Array, side: 'below' | 'above', day: number, n = r.length) => streakOn(i => r[i]!, zero, side, day, n);

test('a short way back ends no stretch and is not counted; a month back does', () => {
  const r = days(10, -8, 29, -4, 30, -6, 40), list = stretchesOf(i => r[i]! < 0, r.length);
  assert.equal(BACK, 30); assert.deepEqual(list, [{ from: 10, to: 50, days: 12 }, { from: 81, to: 86, days: 6 }]);
  assert.deepEqual(stretchesOf(() => false, 50), []);
});

test('the days so far, as a loading bar fills: from the first day beyond the line to the last, whatever came after', () => {
  const r = days(10, -20, 60), told = Array.from({ length: 20 }, (_, i) => on(r, 'below', 10 + i).now!);
  assert.deepEqual(told.map(q => q.days), Array.from({ length: 20 }, (_, i) => i + 1)); assert.ok(told.every(q => q.back === 0 && q.all === 20 && q.over));
  assert.equal(on(r, 'below', 9).now, null); assert.equal(on(r, 'below', 9).last, -1);
});

test('after it, the stretch stays open until a month has gone by, as nobody could know that it was over', () => {
  const r = days(10, -20, 60); assert.deepEqual([0, 1, 29].map(k => on(r, 'below', 29 + k).now?.back), [0, 1, 29]); assert.equal(on(r, 'below', 29 + 30).now, null);
  assert.equal(on(r, 'below', 35).before.length, 0, 'not compared with itself while it is open'); assert.deepEqual(on(r, 'below', 59).before.map(s => s.days), [20]); assert.equal(on(r, 'below', 80).last, 29);
});

test('nothing later than the day changes what is told of it, but for what is set apart', () => {
  const r = days(10, -20, 45, -3, 40, -50, 12, -9, 70, -33);
  for (let day = 0; day < r.length; day++) {
    const whole = on(r, 'below', day), then = on(r, 'below', day, day + 1);
    assert.deepEqual([whole.now?.days, whole.now?.back, whole.before.map(s => s.days), whole.last], [then.now?.days, then.now?.back, then.before.map(s => s.days), then.last], `day ${day}`);
    if (whole.now) assert.ok(whole.now.all >= whole.now.days);
  }
});

test('one still under way is not said to be over, and a flicker is not compared with', () => {
  const r = days(5, -7, 40, -(LEAST - 1), 40, -12), end = on(r, 'below', r.length - 1); assert.deepEqual([end.now!.days, end.now!.all, end.now!.over], [12, 12, false]); assert.deepEqual(end.before.map(s => s.days), [7]);
  const back = days(5, -7, 20), last = on(back, 'below', back.length - 1).now!; assert.deepEqual([last.days, last.back, last.over], [7, 20, false]);
});

test('which side of a line is asked about: the rare one; of an average, that of the day', () => {
  assert.deepEqual(countsOf(i => [1, 2, 3, NaN, 5][i]!, () => 3, 5), { below: 2, above: 1 });
  assert.equal(rareSide({ below: 16, above: 84 }), 'below'); assert.equal(rareSide({ below: 90, above: 10 }), 'above'); assert.equal(rareSide({ below: 37, above: 63 }), null); assert.equal(rareSide({ below: 0, above: 50 }), 'below');
  assert.equal(rarerSide({ below: 37, above: 63 }), 'below'); assert.equal(rarerSide({ below: 51, above: 49 }), 'above');
});

test('the usual length is the middle one', () => { assert.equal(middleOf([12, 45, 96]), 45); assert.equal(middleOf([4, 8, 300, 10]), 9); assert.equal(middleOf([7]), 7); });

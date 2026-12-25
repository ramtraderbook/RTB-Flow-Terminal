import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, fallFromHigh, knownDay, lastOf, ratio, rsi, sma, standing, swing } from '../src/app/macro/math.ts';

const close = (a: ArrayLike<number>, b: number[], e = 1e-9): void => { assert.equal(a.length, b.length); b.forEach((x, i) => assert.ok(Number.isNaN(x) ? Number.isNaN(a[i]!) : Math.abs(a[i]! - x) <= e, `at ${i}: ${a[i]} is not ${x}`)); };

test('an average needs all its days and starts again after a hole', () => {
  close(sma([1, 2, 3, 4], 2), [NaN, 1.5, 2.5, 3.5]);
  close(sma([1, NaN, 3, 5, 7], 2), [NaN, NaN, NaN, 4, 6]);
  close(ema([2, 4, 6, 8], 3), [NaN, NaN, 4, 6]);
});

test('strength is 100 when price only rises, 50 when it does not move', () => {
  assert.equal(rsi([1, 2, 3, 4, 5, 6], 3)[5], 100);
  assert.equal(rsi([5, 5, 5, 5, 5], 3)[4], 50);
  assert.ok(Number.isNaN(rsi([1, 2, 3], 3)[2]!));
});

test('the fall is counted from the highest high so far', () => close(fallFromHigh([10, 20, 15], [9, 10, 5]), [-0.1, -0.5, -0.75]));

test('a value stands where it does among the values up to its day, never the later ones', () => {
  const a = [5, 1, 9, 5, 0, 100];
  // By hand: each day's place among the days so far, itself and its equals counted half.
  close(standing(a, 1), [0.5, 0.25, 2.5 / 3, 0.5, 0.1, 5.5 / 6]);
  close(standing(a.slice(0, 4), 1), [0.5, 0.25, 2.5 / 3, 0.5], 1e-12);
  const long = Float64Array.from({ length: 2000 }, (_, i) => Math.sin(i * 1.7) * i), whole = standing(long, 365), cut = standing(long.subarray(0, 1200), 365);
  for (let i = 0; i < 1200; i++) assert.ok(Object.is(whole[i], cut[i]), `day ${i} knew of later days`);
  assert.ok(Number.isNaN(whole[363]!) && Number.isFinite(whole[364]!));
  close(standing([NaN, 3, NaN, 4], 1), [NaN, 0.5, NaN, 0.75]);
});

test('a steady climb has no swing, and holes are not divided into', () => {
  assert.ok(swing(Array.from({ length: 40 }, (_, i) => 1.01 ** i), 30)[39]! < 1e-6);
  close(ratio([4, 1], [2, 0]), [2, NaN]);
  assert.deepEqual(lastOf([1, 2, NaN]), { i: 1, v: 2 }); assert.equal(lastOf([NaN]), null);
});

test('the day under way shows the last figure known until its own is there; a day of the past shows its own or none', () => {
  const a = Float64Array.from({ length: 40 }, (_, i) => i < 5 || i === 20 || i > 36 ? NaN : i);
  assert.equal(knownDay(a, 39), 36, 'three days are still to come'); assert.equal(knownDay(a, 36), 36); assert.equal(knownDay(a, 20), 20, 'a gap in the past stays a gap'); assert.equal(knownDay(a, 2), 2);
  const old = Float64Array.from({ length: 40 }, (_, i) => i < 20 ? i : NaN); assert.equal(knownDay(old, 39), 39, 'a series that ended long ago has no figure for today'); assert.equal(knownDay(new Float64Array(3).fill(NaN), 2), 2);
});

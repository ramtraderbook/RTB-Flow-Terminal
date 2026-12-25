import test from 'node:test';
import assert from 'node:assert/strict';
import { pullOf, turnSizes, turnsOf } from '../src/app/macro/turns.ts';
import { daysUntil, DAY, type Days } from '../src/app/macro/candles.ts';
import { evidenceFor, nearLevel, pullbacksOf } from '../src/app/macro/pullbacks.ts';
import { cyclesOf, piecesOf } from '../src/app/macro/fold.ts';

const line = (p: number[]): Days => { const a = Float64Array.from(p); return { from: 0, n: p.length, o: a, h: a, l: a, c: a, v: new Float64Array(p.length) }; };
const near = (a: number, b: number, e = 1e-9): void => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

/** The size of a high the slow way: how far price climbed into it since it was last higher, and fell after it until it was higher again. */
function slowly(p: number[], i: number): number {
  let l = p[i]!, r = p[i]!; for (let k = i - 1; k >= 0 && p[k]! <= p[i]!; k--) l = Math.min(l, p[k]!); for (let k = i + 1; k < p.length && p[k]! < p[i]!; k++) r = Math.min(r, p[k]!);
  return Math.min(Math.log(p[i]! / l), Math.log(p[i]! / r));
}

test('a turn is as large as the lesser of the climb into it and the fall after it', () => {
  const p = [10, 40, 20, 30, 5, 80, 60, 70, 65], s = turnSizes(line(p));
  near(s.high[1]!, Math.log(4)); near(s.high[3]!, Math.log(1.5)); near(s.high[5]!, Math.log(80 / 60));
  near(s.low[4]!, Math.log(8), 1e-9); assert.equal(s.high[4], 0);
  let seed = 7; const rnd = (): number => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, w = [100]; for (let i = 1; i < 400; i++) w.push(w[i - 1]! * Math.exp(rnd() - 0.5));
  const t = turnSizes(line(w)), flipped = turnSizes(line(w.map(x => 1 / x)));
  w.forEach((_, i) => { near(t.high[i]!, slowly(w, i)); near(t.low[i]!, flipped.high[i]!); });
});

test('a turn seen on a past day is no larger than the days up to it say', () => {
  const p = line([10, 40, 39, 38, 12, 11]), now = turnSizes(p).high[1]!, then = turnSizes(daysUntil(p, 2 * DAY)).high[1]!;
  near(then, Math.log(40 / 39)); near(now, Math.log(40 / 11));
  assert.deepEqual(turnsOf(p, 1).map(q => [q.day, q.side]), [[1, 'high']]);
  assert.ok(pullOf(0) === 0.5 && pullOf(0.69) > 2.4 && pullOf(9) === 2.5 && pullOf(0.1) < pullOf(0.3));
});

test('a pullback is what was given back before price passed the end of its move', () => {
  const p = [100, 200, 150, 260, 130, 120, 300], a = Float64Array.from(p), found = pullbacksOf(a, a, true, 0.1, 'price');
  assert.deepEqual(found.map(q => [q.from, q.to, q.turned, q.open]), [[0, 1, 2, false], [2, 3, 4, false]], 'the second gave back all of it on day 4, which ends the count');
  near(found[0]!.back, 0.5); near(found[1]!.back, 130 / 110);
  const growth = pullbacksOf(a, a, true, 0.1, 'growth'); near(growth[0]!.back, Math.log(200 / 150) / Math.log(2));
  const down = Float64Array.from(p, x => 1 / x); near(pullbacksOf(down, down, false, 0.1, 'growth')[0]!.back, growth[0]!.back);
  assert.ok(nearLevel(0.49, [0.5]) && !nearLevel(0.45, [0.5]));
});

test('levels planted in the past are found, and shuffled prices do not have them', () => {
  // Forty climbs, each given back by exactly 61.8 % of its growth over ten days, on a path that ends higher each time.
  const p = [100]; let x = Math.log(100);
  for (let k = 0; k < 40; k++) { const s = 0.5 + (k % 5) * 0.05; for (let i = 0; i < 12; i++) { x += s / 12; p.push(Math.exp(x)); } for (let i = 0; i < 10; i++) { x -= 0.618 * s / 10; p.push(Math.exp(x)); } }
  const a = Float64Array.from(p), e = evidenceFor(a, a, a, true, 0.6, 'growth', [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.ok(e.n >= 35 && e.at >= e.n * 0.9, `${e.at} of ${e.n} at a level`); assert.ok(e.at > e.high, `chance gives ${e.low} to ${e.high}`);
  let seed = 11; const rnd = (): number => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, w = [100]; for (let i = 1; i < 4000; i++) w.push(w[i - 1]! * Math.exp((rnd() - 0.495) * 0.12));
  const b = Float64Array.from(w), z = evidenceFor(b, b, b, true, 0.4, 'growth', [0.236, 0.382, 0.5, 0.618, 0.786]);
  assert.ok(z.n >= 8 && z.at <= z.high + 1 && z.at >= z.low - 1, `a random path: ${z.at} of ${z.n}, chance ${z.low} to ${z.high}`);
});

test('a fold lays the pieces from a common start, and a great top counts only once price has fallen from it', () => {
  const p = line([1, 2, 10, 4, 2, 3, 12, 40, 30, 8, 9]), pieces = piecesOf(p, [2 * DAY, 7 * DAY, -5, 99 * DAY]);
  assert.equal(pieces.length, 2); assert.deepEqual([...pieces[0]!.k], [1, 0.4, 0.2, 0.3, 1.2]); assert.ok(pieces[1]!.now && !pieces[0]!.now);
  assert.deepEqual(cyclesOf(p, 0.7), { tops: [2, 7], lows: [4, 9] });
  assert.deepEqual(cyclesOf(daysUntil(p, 8 * DAY), 0.7), { tops: [2], lows: [4] }, 'on day 8 nobody knew day 7 was a top');
});

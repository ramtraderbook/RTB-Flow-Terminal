import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from '../src/app/macro/candles.ts';
import type { Turn } from '../src/app/macro/turns.ts';
import { greatTurn, lately, latest, largestSwing, now, shaped, tightest, twoAndTwo } from '../src/app/draw/kit/auto.ts';
import { isDouble, isShoulders } from '../src/app/draw/kit/tools/patterns.ts';
import { book } from '../src/app/draw/kit/book.ts';
import { cardOf } from '../src/app/draw/kit/own.ts';
import { newDrawing, type Anchor } from '../src/app/draw/model.ts';
import { FROM, daysOf, envOf, plotOf } from './kit-help.mts';

/** A history through the given prices, `step` days apart, straight on a log scale between them. */
const through = (p: readonly number[], step = 30): number[] => { const out: number[] = []; for (let i = 0; i + 1 < p.length; i++) for (let k = 0; k < step; k++) out.push(p[i]! * (p[i + 1]! / p[i]!) ** (k / step)); out.push(p[p.length - 1]!); return out; };
const env = (p: readonly number[], step = 30) => envOf(daysOf(through(p, step), 0.001)), span = (e: ReturnType<typeof env>): [number, number] => [e.days!.from, e.days!.from + e.days!.n * DAY], dayOf = (t: number): number => Math.round((t - FROM) / DAY - 0.5);

/** A day later at the most: each day opens at the close before it, and reaches a little past both. */
const near = (is: readonly number[], want: readonly number[]): void => assert.ok(is.length === want.length && is.every((d, i) => Math.abs(d - want[i]!) <= 1), `${is.join(', ')} for ${want.join(', ')}`);

test('a tool put on the chart by itself lands on the latest great turn, not on the last wiggle', () => {
  const e = env([100, 1000, 300, 320, 290, 310, 1500, 700, 720, 690]), [a, b] = span(e), g = greatTurn(e, a, b)!, s = largestSwing(e, a, b)!, l = lately(e, a, b)!;
  near([g.day], [180]); assert.equal(g.side, 'high'); near(s.map(q => q.day), [120, 180]);
  near([dayOf(l[0]!.t), dayOf(l[1]!.t)], [180, e.days!.n - 1]); assert.equal(now(e)![0]!.p, e.days!.c[e.days!.n - 1]); assert.equal(dayOf(latest(90)(e, a, b)![0]!.t), e.days!.n - 91);
  assert.equal(greatTurn(e, a, a + 3 * DAY), null, 'too little in view'); assert.equal(twoAndTwo(e, a, b), null, 'only one low');
  const m = env([100, 400, 250, 402, 90, 200]); near(twoAndTwo(m, ...span(m))!.map(q => dayOf(q.t)), [30, 90, 60, 120]);
});
test('a pattern looks for the latest run of turns that keeps its rules', () => {
  // Two shoulders and a head in the middle of the history, then something else.
  const e = env([100, 300, 250, 400, 250, 305, 120, 180, 60, 90]), [a, b] = span(e), found = shaped([5, q => isShoulders(q) === true || isShoulders(q) === false])(e, a, b)!, days = found.map(q => dayOf(q.t)); assert.ok(days.every((d, i) => !i || d > days[i - 1]!));
  const as = (at: { t: number; p: number }[]): Turn[] => at.map(q => e.turns.find(w => w.day === dayOf(q.t) && w.p === q.p)!); assert.ok(isShoulders(as(found)) !== null, 'what it found keeps the rules');
  const two = env([100, 400, 250, 402, 90, 200]), at = shaped([3, q => isDouble(q) !== null])(two, ...span(two))!.map(q => dayOf(q.t)); near(at, [30, 60, 90]);
  assert.equal(shaped([5, () => false])(e, a, b)!.length, 5, 'no such shape: the last turns');
});
test('a range is laid round the tightest stretch', () => {
  const e = envOf(daysOf([...through([100, 900], 200), ...Array.from({ length: 80 }, (_, i) => 900 + 12 * Math.sin(i)), ...through([900, 2000], 60)], 0.001)), box = tightest(e, ...span(e))!, [a, b] = box.map(q => dayOf(q.t)); assert.ok(a! >= 195 && b! <= 285, `${a} to ${b}`);
});
test('a pattern that went the other way says that it failed, on what day and at what price', () => {
  // A double top whose price then rises far over both highs.
  const e = env([100, 400, 250, 402, 330, 900, 850]), at = (day: number): Anchor => ({ t: FROM + (day + 0.5) * DAY, p: e.days!.c[day]! }), d = { ...newDrawing('kit', [at(30), at(60), at(90)], 1), ...book.fresh('double'), ruler: 'growth' as const }, said = cardOf(d, plotOf(e.days!, true), e).map(x => `${x.label}: ${x.text}`).join('\n');
  assert.match(said, /failed on/); assert.match(said, /Why it failed/); assert.doesNotMatch(said, /not yet/);
});

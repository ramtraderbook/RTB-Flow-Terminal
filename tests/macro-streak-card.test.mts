// What the card of a line over the price says (macro/streak-card.ts), with a made-up price: under way, over, back for a while, long ago, never.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import { streakSays, type Asked } from '../src/app/macro/streak-card.ts';
import { streakOn } from '../src/app/macro/streaks.ts';

/** Days above (+) and below (−) a line at 0, from lengths. */
const days = (...runs: number[]): Float64Array => Float64Array.from(runs.flatMap(k => Array.from({ length: Math.abs(k) }, () => Math.sign(k))));
const from = Date.UTC(2015, 0, 1), chart = (n: number): Days => { const c = new Float64Array(n); return { from, n, o: c, h: c, l: c, c, v: c }; };
const ask = (r: Float64Array, side: 'below' | 'above', day: number, level: string | null = null): Asked => ({ name: 'A line', color: '#123456', said: '$1,000', level, streak: streakOn(i => r[i]!, () => 0, side, day, r.length), days: chart(r.length), touch: false, x: 0, y: 0, under: false });
const told = (q: Asked): string[] => streakSays(q).map(l => `${l.label ?? ''}|${l.text}`), bars = (q: Asked) => streakSays(q).filter(l => l.bar);

test('a day in a stretch that is over: the days so far of all of them, the times before under it, and what is usual', () => {
  const r = days(20, -50, 100, -12, 100, -200, 100, -80, 300), day = 20 + 50 + 100 + 12 + 100 + 200 + 100 + 19, q = ask(r, 'below', day);
  assert.deepEqual(told(q), ['A line|$1,000', '|Below this line: day 20 of 80', '2016|80', '2015|200', '2015|12', '2015|50', '|Earlier times: 3, typically 50 days']);
  const [own, ...rest] = bars(q); assert.deepEqual(own!.bar, { to: 0.1, on: 0.4, at: 0.1, ink: '#123456', dim: false }); assert.deepEqual(rest.map(l => l.bar), [{ to: 1, at: 0.1 }, { to: 0.06, at: 0.1 }, { to: 0.25, at: 0.1 }]);
  assert.equal(told(ask(r, 'below', day + 60))[1], '|Below this line: day 80 (last)');
});

test('one that has not ended says so, and has no outline on its last day', () => {
  const r = days(20, -50, 100, -9), q = ask(r, 'below', r.length - 1); assert.deepEqual(told(q), ['A line|$1,000', '|Below this line: day 9 (still going)', '2015|9', '2015|50']); assert.equal(bars(q)[0]!.bar!.on, bars(q)[0]!.bar!.to);
  assert.equal(told(ask(r, 'below', r.length - 4))[1], '|Below this line: day 6 of 9 so far');
});

test('back on the other side it is still open for a month; after that the last day is told', () => {
  const r = days(20, -50, 100), back = ask(r, 'below', 70 + 12); assert.deepEqual(told(back), ['A line|$1,000', '|Back above this line: day 13', '2015|50', '|It counts as over after 30 days in a row.']); assert.equal(bars(back)[0]!.bar!.dim, true);
  assert.deepEqual(told(ask(r, 'below', 70 + 40)), ['A line|$1,000', '|Last below this line: Mar 11, 2015', '2015|50']); assert.equal(from + 69 * DAY, Date.UTC(2015, 2, 11));
});

test('over a high line it is the other way round, and a line never reached says so', () => {
  assert.deepEqual(told(ask(days(-20, 8, -40, 7, -60), 'above', 70)), ['A line|$1,000', '|Above this line: day 3 of 7', '2015|7', '2015|8']);
  assert.deepEqual(told(ask(days(-60), 'above', 30)), ['A line|$1,000', '|Never closed above this line before.']); assert.deepEqual(told(ask(days(60), 'below', 30)).slice(1), ['|Never closed below this line before.']);
});

test('in a strip the level is named, and the first time is said to be one', () => {
  assert.deepEqual(told(ask(days(-60, 30), 'above', 65, '3.35')).slice(1), ['|Above 3.35: day 6 of 30 so far', '2015|30', '|First time above this level.']);
});

test('of many times the newest six have a bar, and the longest of all is named', () => {
  const r = days(5, ...[10, 20, 30, 40, 50, 60, 70, 400].flatMap(k => [-k, 40]), -6), q = ask(r, 'below', r.length - 1), last = told(q).at(-1);
  assert.equal(bars(q).length, 7); assert.equal(last, '|Earlier times: 8, typically 45 days, longest 400');
});

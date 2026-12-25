import test from 'node:test';
import assert from 'node:assert/strict';
import { axisPrice, barWords, changeText, coinsText, dateTicks, dayWords, isoDay, lengthOf, macroPrice, multipleText, shareText } from '../src/app/macro/dates.ts';
import { DAY } from '../src/app/macro/candles.ts';

test('the dates of the axis stand at the starts of days, months and years, apart enough to read, at every zoom', () => {
  const end = Date.UTC(2026, 11, 22);
  for (const width of [340, 900, 1700]) for (const span of [20, 45, 90, 200, 400, 900, 1500, 3000, 6000]) for (const shift of [0, 13, 101]) {
    const t1 = end - shift * DAY, t0 = t1 - span * DAY, ticks = dateTicks(t0, t1, width), px = width / span; assert.ok(ticks.length >= 1 && ticks.length <= width / 44, `${width} px, ${span} days: ${ticks.length}`);
    ticks.forEach((q, i) => { assert.ok(q.t >= t0 && q.t <= t1 && q.t % DAY === 0 && q.text); if (i) assert.ok((q.t - ticks[i - 1]!.t) / DAY * px >= 40, `${width} px, ${span} days: ${isoDay(ticks[i - 1]!.t)} and ${isoDay(q.t)}`); if (q.strong && /^\d{4}$/.test(q.text)) assert.equal(isoDay(q.t), `${q.text}-01-01`); });
  }
  assert.deepEqual([dateTicks(5, 5, 100), dateTicks(0, 9, 0)], [[], []]);
});
test('days, weeks and months are said by their UTC dates', () => { const t = Date.UTC(2021, 10, 10); assert.deepEqual([dayWords(t), barWords(Date.UTC(2021, 10, 1), 'month'), barWords(t, 'day'), isoDay(t)], ['Nov 10, 2021', 'November 2021', 'Wed, Nov 10, 2021', '2021-11-10']); });
test('a price is as short as it reads well, from a thousandth of a cent to a hundred thousand dollars', () => {
  assert.deepEqual([0.00001234, 0.0721, 0.98, 2.22, 259.34, 1163, 68_789.6, 126_200].map(macroPrice), ['$0.0000123', '$0.0721', '$0.980', '$2.22', '$259.3', '$1,163', '$68,790', '$126,200']); assert.deepEqual([macroPrice(0), macroPrice(NaN), macroPrice(-4)], ['–', '–', '–']);
  assert.deepEqual([0.05, 5, 500, 5000, 20_000, 1_500_000].map(p => axisPrice(p)), ['0.05', '5', '500', '5,000', '20K', '1.5M']);
});
/** A number and its sign are never on two lines: the space between them does not break. */
const loose = (s: string): string => { assert.ok(!s.includes(' %'), s); return s.replace('\u00a0', ' '); };
test('a fall is never said to be the whole of it unless it is', () => { assert.deepEqual([12.4, 0.034, -0.77, -0.9993, -0.9999, -0.996, -1, 0, 0.0002, NaN].map(changeText).map(loose), ['+1,240 %', '+3.4 %', '−77 %', '−99.9 %', '−99.9 %', '−99.6 %', '−100 %', '0 %', '0 %', '–']); });
test('multiples, shares, coins and lengths of time', () => {
  assert.deepEqual([0.8213, 4, 23.41, 180.4, Infinity].map(multipleText), ['×0.821', '×4', '×23.4', '×180', '–']); assert.deepEqual([0.062, 0.45, 0, NaN].map(shareText).map(loose), ['6.2 %', '45 %', '0 %', '–']); assert.deepEqual([0.4, 812, 34_910, 1_523_000, 19_940_000].map(coinsText), ['0.4', '812', '34.9K', '1.52M', '19.94M']);
  assert.deepEqual([12, 59, 61, 400, 1461].map(lengthOf), [{ n: 12, unit: 'day' }, { n: 59, unit: 'day' }, { n: 2, unit: 'month' }, { n: 13, unit: 'month' }, { n: 4, unit: 'year' }]);
});

test('on a phone the axis tells a price in thousands from the first on, three figures of it', () => {
  assert.deepEqual([300_000, 68_780, 48_243, 8000, 1500, 950, 12.5, 0.36, 1_200_000].map(p => axisPrice(p, true)), ['300K', '68.8K', '48.2K', '8K', '1.5K', '950', '12.5', '0.36', '1.2M']);
});

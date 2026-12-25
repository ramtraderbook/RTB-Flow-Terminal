import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, barAt, barsOf, dayAt, daysUntil, endOf, firstDays, startOf, withNewer, type Days } from '../src/app/macro/candles.ts';

const from = Date.UTC(2024, 0, 30); // a Tuesday
const make = (closes: number[]): Days => ({
  from, n: closes.length, o: Float64Array.from(closes, (c, i) => closes[i - 1] ?? c), h: Float64Array.from(closes, c => c + 2), l: Float64Array.from(closes, c => c - 2), c: Float64Array.from(closes), v: Float64Array.from(closes, () => 10),
});

test('a week starts on its Monday and a month on its first, in UTC', () => {
  assert.equal(new Date(startOf(Date.UTC(2026, 11, 22, 15), 'week')).toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(startOf(Date.UTC(2026, 11, 21), 'week'), Date.UTC(2026, 11, 21), 'a Monday is its own start');
  assert.equal(startOf(Date.UTC(2026, 11, 20, 23, 59), 'week'), Date.UTC(2026, 11, 14), 'a Sunday belongs to the week before');
  assert.equal(startOf(Date.UTC(2024, 1, 29, 12), 'month'), Date.UTC(2024, 1, 1));
  assert.equal(endOf(Date.UTC(2024, 1, 1), 'month'), Date.UTC(2024, 2, 1), 'a leap February');
  assert.equal(endOf(Date.UTC(2023, 11, 1), 'month'), Date.UTC(2024, 0, 1));
});

test('days add up into candles that keep the day of their high and low', () => {
  const days = make([100, 101, 110, 105, 90, 95, 96, 97, 98]);
  const months = barsOf(days, 'month');
  assert.equal(months.n, 2);
  assert.deepEqual([months.o[0], months.h[0], months.l[0], months.c[0], months.v[0]], [100, 103, 98, 101, 20]);
  assert.equal(months.t[1], Date.UTC(2024, 1, 1));
  assert.deepEqual([months.h[1], months.highDay[1], months.l[1], months.lowDay[1]], [112, 2, 88, 4], 'the true days');
  assert.deepEqual([months.first[1], months.last[1]], [2, 8]);
  const weeks = barsOf(days, 'week');
  assert.equal(weeks.t[0], Date.UTC(2024, 0, 29), 'the first week is named by its Monday though the days begin on a Tuesday');
  assert.equal(weeks.n, 2);
  assert.equal(barsOf(days, 'day').n, 9);
  assert.equal(barAt(weeks, Date.UTC(2024, 1, 4, 23)), 0); assert.equal(barAt(weeks, Date.UTC(2024, 1, 5)), 1);
  assert.equal(barAt(weeks, Date.UTC(2023, 0, 1)), -1); assert.equal(barAt(weeks, Date.UTC(2025, 0, 1)), -1);
});

test('a past day is known by the days up to it', () => {
  const days = make([1, 2, 3, 4, 5].map(x => x * 100));
  assert.equal(daysUntil(days, from + 2 * DAY + 5).n, 3);
  assert.equal(daysUntil(days, from - 1).n, 0);
  assert.equal(daysUntil(days, from + 99 * DAY), days);
  assert.deepEqual([firstDays(days, 2).n, firstDays(days, 0).n, firstDays(days, -4).n], [2, 0, 0]); assert.equal(firstDays(days, days.n), days);
  assert.equal(dayAt(days, from - 1), -1);
});

test('newer days replace the one under way, are added after it, and a hole stands still at the last close', () => {
  const days = make([100, 101, 102]);
  const row = (i: number, c: number): number[] => [from + i * DAY, c, c + 1, c - 1, c, 5];
  const more = withNewer(days, [row(1, 999), row(2, 103), row(3, 104), row(5, 106)]);
  assert.equal(more.n, 6);
  assert.deepEqual([...more.c], [100, 101, 103, 104, 104, 106], 'settled days stay, the last held moves, day 4 stands still');
  assert.equal(more.v[4], 0);
  assert.equal(withNewer(days, [[from + 3 * DAY, 5, 4, 3, 5, 1]]), days, 'a candle whose high is under its open is none');
  assert.equal(withNewer(days, [[from + 3 * DAY + 5, 5, 6, 3, 5, 1]]), days, 'nor is one that starts within a day');
  assert.equal(withNewer(days, []), days);
});

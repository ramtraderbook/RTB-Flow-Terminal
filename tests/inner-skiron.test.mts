// Skiron's maps worked out for the chart (src/app/inner/skiron-map.ts): their age, their steps joined into bars, their two sides, and the days a replay
// reads. Every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSkiron, skironEdge, type SkironMap } from '../src/app/inner/files.ts';
import { SKIRON_FIRST, SKIRON_LATE, mapDays, shareText, skironAge, skironBars, skironJoin, skironPast, skironSides, wholePercents } from '../src/app/inner/skiron-map.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR, D0 = Date.UTC(2026, 11, 22), T = D0 + 14 * HOUR, near = (a: number, b: number, off = 1e-9): boolean => Math.abs(a - b) <= off;
/** A made-up map of `steps` steps round 50,000: forced selling below the price and forced buying above it, more of it the further from the price up to a peak. */
function mapOf(steps: number, t = T, more: Partial<SkironMap> = {}): SkironMap {
  const mark = 50_000, step = 0.0025, mid = steps >> 1, first = mark * Math.exp(-step * (mid + 0.3)), hump = (far: number): number => far < 0 ? 0 : 300 + 400 * Math.max(0, 6 - Math.abs(far - 6));
  const sell = Array.from({ length: steps }, (_, k) => hump(mid - k)), buy = Array.from({ length: steps }, (_, k) => Math.round(hump(k - mid) * 0.7)), past: [number, number, number, number] = [120, 0, 0, 80];
  return { t, mark, first, step, sell, buy, past, unit: [...sell, ...buy, ...past].reduce((a, b) => a + b, 0), ...more };
}

test('the made-up maps are maps, of 49 steps and of 50', () => { for (const steps of [49, 50]) { const m = mapOf(steps); assert.equal(m.sell.length, steps); assert.ok(readSkiron({ v: 1, ...m })); } });

test('a map is new for three minutes, late until its hour is over, and then gone', () => {
  const m = mapOf(49);
  assert.equal(skironAge(m, T), 'fresh'); assert.equal(skironAge(m, T + SKIRON_LATE), 'fresh'); assert.equal(skironAge(m, T + SKIRON_LATE + 1), 'late');
  assert.equal(skironAge(m, T + HOUR - 1), 'late'); assert.equal(skironAge(m, T + HOUR), 'gone', 'the hour it speaks of has passed');
});

test('the two sides make the whole, what lies past the map\'s ends counted in; their per cents make 100', () => {
  for (const steps of [49, 50]) { const s = skironSides(mapOf(steps)); assert.ok(near(s.buy + s.sell, 1)); assert.ok(s.sell > s.buy); }
  const m = mapOf(4, T, { sell: [30, 0, 0, 0], buy: [0, 0, 0, 40], past: [10, 0, 0, 20], unit: 100 }); assert.deepEqual(skironSides(m), { buy: 0.6, sell: 0.4 });
  assert.deepEqual(skironPast(m, true), { sell: 0, buy: 0.2 }); assert.deepEqual(skironPast(m, false), { sell: 0.1, buy: 0 });
  assert.deepEqual(wholePercents({ buy: 0.625, sell: 0.375 }), { buy: 63, sell: 37 }, 'never 63 and 38');
  assert.deepEqual(wholePercents({ buy: 0.001, sell: 0.999 }), { buy: 1, sell: 99 }, 'a side that is there is not 0'); assert.deepEqual(wholePercents({ buy: 0, sell: 1 }), { buy: 0, sell: 100 });
  assert.deepEqual(wholePercents({ buy: 0, sell: 0 }), { buy: 0, sell: 0 });
});

test('steps thinner than 3 px are joined, two, four, eight at a time, their shares added; every step is in one bar, whatever the map\'s length', () => {
  for (const steps of [49, 50]) {
    const m = mapOf(steps), lowest = m.first * Math.expm1(m.step), all = m.sell.reduce((a, b) => a + b, 0) / m.unit;
    assert.equal(skironJoin(m, 3 / lowest), 1); assert.equal(skironJoin(m, 2.9 / lowest), 2); assert.equal(skironJoin(m, 1.4 / lowest), 4); assert.equal(skironJoin(m, 0.7 / lowest), 8);
    assert.equal(skironJoin(m, 1e-9), 64, 'no further than the whole map');
    for (const n of [1, 2, 4, 8, 64]) {
      const bars = skironBars(m, n); let k = 0;
      for (const b of bars) { assert.equal(b.k0, k, `${steps} steps by ${n}`); assert.ok(b.k1 > b.k0 && b.k1 - b.k0 <= n); k = b.k1; assert.ok(near(b.p0, skironEdge(m, b.k0), 1e-6) && near(b.p1, skironEdge(m, b.k1), 1e-6)); }
      assert.equal(k, steps); assert.ok(near(bars.reduce((a, b) => a + b.sell, 0), all));
      // The bars meet at the step edge nearest the map's price, so none holds steps on both sides of it.
      const mid = Math.round(Math.log(m.mark / m.first) / m.step); assert.ok(bars.every(b => b.k1 <= mid || b.k0 >= mid), `${steps} steps by ${n}`);
    }
  }
});

test('shares as they are written', () => {
  assert.deepEqual([0, 0.0004, 0.0005, 0.062, 0.0994, 0.0996, 0.4, 1].map(shareText), ['0 %', '<0.1 %', '0.1 %', '6.2 %', '9.9 %', '10 %', '40 %', '100 %']);
});

test('the days a replay reads, from the first there is', () => {
  assert.deepEqual(mapDays(T - DAY, T, T), ['2026-12-21', '2026-12-22']); assert.deepEqual(mapDays(T, T + 5 * DAY, T + 1), ['2026-12-22'], 'none of tomorrow');
  assert.equal(new Date(SKIRON_FIRST).toISOString().slice(0, 10), mapDays(SKIRON_FIRST - 9 * DAY, SKIRON_FIRST + 1, T)[0], 'nothing is asked for before the first map'); assert.deepEqual(mapDays(SKIRON_FIRST - 9 * DAY, SKIRON_FIRST, T), []);
});


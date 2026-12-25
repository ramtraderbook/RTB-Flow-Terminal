// Skiron's maps worked out for the chart (src/app/inner/skiron-map.ts, skiron-landed.ts, skiron-past.ts): their age, their steps joined into bars, their two
// sides, what landed in an hour and whether the record holds all of it, and the days and gaps of the past. Every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSkiron, skironEdge, type SkironDay, type SkironMap } from '../src/app/inner/files.ts';
import { SKIRON_LATE, coinsText, shareText, skironAge, skironBarAt, skironBars, skironJoin, skironLanded, skironPast, skironSides, skironTop, tintOf, wholePercents, type SkironOrder } from '../src/app/inner/skiron-map.ts';
import { SkironLandings, type HourLanded, type LandingSource } from '../src/app/inner/skiron-landed.ts';
import { SKIRON_FIRST, SkironPast, dayGaps, freeHeight, mapDays, rowPrice, type PastDays } from '../src/app/inner/skiron-past.ts';
import { LIQ_MARKETS } from '../src/app/archive/gap-plan.ts';
import type { LiquidationDay } from '../src/app/panes/bar-stats.ts';
import type { Liquidation } from '../src/app/liquidations.ts';
import { LIQUIDATIONS_PER_ANSWER } from '../src/shared/liquidations.ts';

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
  const bars = skironBars(mapOf(49)); assert.equal(skironBarAt(bars, bars[7]!.p0), bars[7]); assert.equal(skironBarAt(bars, bars[7]!.p1), bars[8], 'a price on an edge is the upper bar\'s');
  assert.equal(skironBarAt(bars, bars[0]!.p0 - 0.01), null); assert.equal(skironBarAt(bars, bars[48]!.p1), null);
});

test('one scale for all the maps in view: the full shade stands for a share the longest bar of nine maps in ten stays under', () => {
  const peak = (share: number): readonly ReturnType<typeof skironBars>[number][] => [{ k0: 0, k1: 1, p0: 1, p1: 2, buy: share, sell: share / 2 }];
  assert.equal(skironTop([peak(0.05), peak(0.071)]), 0.08, 'rounded up to a figure that can be said');
  assert.equal(skironTop([...Array.from({ length: 19 }, () => peak(0.06)), peak(0.9)]), 0.06, 'one map with all of it in a step pales no other');
  assert.equal(skironTop([peak(0.02)]), 0.02); assert.equal(skironTop([]), 0.005); assert.equal(skironTop([peak(1)]), 1);
  assert.equal(tintOf(0, 0.1), 0, 'nothing is not tinted'); assert.equal(tintOf(0.1, 0.1), tintOf(0.4, 0.1), 'nor is more than the darkest shade darker');
  let was = 0; for (let s = 0.005; s <= 0.1; s += 0.005) { const now = tintOf(s, 0.1); assert.ok(now > was); was = now; } assert.ok(was < 0.7, 'a candle of the same colour stands out from it');
});

test('what landed is added up by the map\'s own rule: longs closed by force are selling, shorts buying', () => {
  const order = (at: number, side: 'long' | 'short', price: number, coins: number): SkironOrder => ({ t: T + at, side, price, coins });
  const orders = [order(0, 'long', 49_500, 2), order(60_000, 'long', 49_000, 3), order(120_000, 'short', 49_500, 5), order(HOUR - 1, 'short', 51_000, 1), order(HOUR, 'long', 49_500, 100), order(-1, 'long', 49_500, 100), order(1, 'long', 49_500, 0)];
  assert.deepEqual(skironLanded(orders, T, T + HOUR, { p0: 49_400, p1: 49_600 }), { here: { buy: 5, sell: 2 }, all: { buy: 6, sell: 5 } }, 'the hour from its first moment to its last');
  assert.deepEqual(skironLanded(orders, T, T + HOUR, { p0: 0, p1: 49_500 }).here, { buy: 0, sell: 3 }, 'below the map; an edge belongs to the step above it');
  assert.deepEqual(skironLanded(orders, T, T + HOUR, { p0: 50_000, p1: Infinity }).here, { buy: 1, sell: 0 }, 'above it');
});

test('shares and coins as they are written', () => {
  assert.deepEqual([0, 0.0004, 0.0005, 0.062, 0.0994, 0.0996, 0.4, 1].map(shareText), ['0 %', '<0.1 %', '0.1 %', '6.2 %', '9.9 %', '10 %', '40 %', '100 %']);
  assert.deepEqual([0, 0.004, 0.31, 0.5, 2, 12.4, 31, 124.4, 1_240].map(coinsText), ['0', '<0.01', '0.31', '0.5', '2', '12.4', '31', '124', '1,240']);
});

/** A record of the test's: every market's minutes of each hour, a day's liquidations (`cut`: only its largest, as an answer that is full holds them), and a clock. */
function record(o: { rows?: Liquidation[]; minutes?: (id: string, hour: number) => number; to?: number; cut?: boolean; cover?: number; from?: number; lost?: boolean } = {}) {
  const s = { now: T + 2 * HOUR, asked: [] as string[], alone: [] as [number, number][], told: 0, wanted: [] as [string, string, number, number][], lost: o.lost ?? false };
  const largest = (rows: readonly Liquidation[]): Liquidation[] => [...rows].sort((a, b) => b.usd - a.usd).slice(0, LIQUIDATIONS_PER_ANSWER), day = (): LiquidationDay => ({ rows: largest(o.rows ?? []), cut: o.cut ?? false, to: o.to ?? s.now });
  const source: LandingSource = {
    days: () => ({ ensure: (who: string, ids: string, from: number, to: number) => { s.wanted.push([who, ids, from, to]); }, get days() { return new Map([[D0, day()]]); } }) as unknown as ReturnType<LandingSource['days']>,
    ids: () => LIQ_MARKETS.join(','), cover: () => o.cover ?? D0 - 5 * DAY,
    hours: async (id, from, to) => {
      s.asked.push(`${id} ${(from - D0) / HOUR}-${(to - D0) / HOUR}`); if (s.lost) throw new TypeError('no answer');
      const minutes = new Map<number, number>(), start = Math.max(from, o.from ?? from); for (let t = start; t < to; t += HOUR) minutes.set(t, o.minutes?.(id, t) ?? 60); return { from: start, minutes };
    },
    orders: async (from, to) => { s.alone.push([(from - T) / 60_000, (to - T) / 60_000]); if (s.lost) throw new TypeError('no answer'); return largest((o.rows ?? []).filter(l => l.t >= from && l.t < to)); },
  };
  return { s, landed: new SkironLandings(source, () => { s.told++; }, () => s.now) };
}
const settled = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const liq = (id: string, t: number, side: 'long' | 'short', price: number, coins: number): Liquidation => ({ t, id, side, price, usd: coins * price, reported: price, kind: 'fill' });
const bar = { p0: 49_000, p1: 49_600 };

test('an hour the record holds whole is compared; it is asked for once, with its day', async () => {
  const id = LIQ_MARKETS[0]!, { s, landed } = record({ rows: [liq(id, T + 60_000, 'long', 49_500, 2), liq(id, T + 120_000, 'long', 48_000, 6), liq('elsewhere:BTC', T + 180_000, 'long', 49_500, 50)] });
  assert.deepEqual(landed.read(T, s.now, bar), { state: 'loading' }, 'while the record is asked'); await settled(); assert.equal(s.told, 1);
  const read = landed.read(T, s.now, bar); assert.equal(read.state, 'whole'); assert.ok(read.state === 'whole' && !read.running);
  if (read.state === 'whole') { assert.ok(read.sums.here.sell > 0 && near(read.sums.here.sell / read.sums.all.sell, 0.25), 'the exchanges the page counts, no other'); assert.equal(read.sums.all.buy, 0); }
  assert.equal(s.asked.length, LIQ_MARKETS.length); landed.read(T - 3 * HOUR, s.now, bar); await settled(); assert.equal(s.asked.length, LIQ_MARKETS.length, 'another hour of that day: nothing more to ask');
  assert.deepEqual(s.wanted[0], [`skiron ${D0}`, LIQ_MARKETS.join(','), T, T + HOUR], 'the page\'s own list of forced orders');
});

test('a pointer that sweeps over the past asks for where it is when an answer comes, not for all it crossed', async () => {
  const { s, landed } = record({ cut: true }), over = [T, T - HOUR, T - 2 * HOUR, T - 30 * HOUR, T - 60 * HOUR, T]; for (const hour of over) landed.read(hour, s.now, bar);
  assert.equal(s.asked.length, LIQ_MARKETS.length, 'one day'); await settled(); for (const hour of over.slice(0, 3)) landed.read(hour, s.now, bar); assert.equal(s.alone.length, 1, 'one hour'); await settled();
  assert.equal(landed.read(T, s.now, bar).state, 'whole'); landed.read(T - HOUR, s.now, bar); await settled(); assert.equal(landed.read(T - HOUR, s.now, bar).state, 'whole'); assert.deepEqual(s.alone, [[0, 60], [-60, 0]]);
  assert.deepEqual([...new Set(s.wanted.map(w => w[0]))].length, 3, 'each day is wanted by its own name, so the last one is not let go for the next');
});

test('a day with more forced orders than one answer carries is read by the hour, and an hour with more in halves: the small ones count too', async () => {
  const id = LIQ_MARKETS[0]!, many = (n: number, at: number, over: number): Liquidation[] => Array.from({ length: n }, (_, i) => liq(id, at + Math.floor(i / n * over), 'long', i % 4 ? 48_000 : 49_500, 0.01));
  const quiet = record({ rows: [...many(400, T, HOUR), ...many(LIQUIDATIONS_PER_ANSWER, T - 5 * HOUR, HOUR).map(l => ({ ...l, usd: 9e6 }))], cut: true });
  assert.equal(quiet.landed.read(T, quiet.s.now, bar).state, 'loading'); await settled(); assert.equal(quiet.landed.read(T, quiet.s.now, bar).state, 'loading', 'the day has the largest alone: this hour is asked for'); await settled();
  const read = quiet.landed.read(T, quiet.s.now, bar); assert.ok(read.state === 'whole' && near(read.sums.all.sell, 4) && near(read.sums.here.sell / read.sums.all.sell, 0.25), JSON.stringify(read)); assert.deepEqual(quiet.s.alone, [[0, 60]]);
  quiet.landed.read(T, quiet.s.now, { p0: 47_000, p1: 48_500 }); await settled(); assert.equal(quiet.s.alone.length, 1, 'once');
  const wild = record({ rows: many(LIQUIDATIONS_PER_ANSWER * 2.5, T, HOUR), cut: true }); for (let i = 0; i < 3; i++) { wild.landed.read(T, wild.s.now, bar); await settled(); }
  const all = wild.landed.read(T, wild.s.now, bar); assert.ok(all.state === 'whole' && near(all.sums.all.sell, LIQUIDATIONS_PER_ANSWER * 2.5 * 0.01, 1e-6), 'none lost, none twice'); assert.equal(wild.s.alone.length, 7);
  const flood = record({ rows: many(LIQUIDATIONS_PER_ANSWER, T + 90_000, 1), cut: true }); for (let i = 0; i < 3; i++) { flood.landed.read(T, flood.s.now, bar); await settled(); } assert.equal(flood.landed.read(T, flood.s.now, bar).state, 'holes', 'a minute with more than can be read');
  const lost = record({ rows: many(10, T, HOUR), cut: true }); lost.landed.read(T, lost.s.now, bar); await settled(); lost.s.lost = true; lost.landed.read(T, lost.s.now, bar); await settled(); const n = lost.s.alone.length;
  assert.equal(lost.landed.read(T, lost.s.now, bar).state, 'loading'); await settled(); assert.equal(lost.s.alone.length, n); lost.s.lost = false; lost.s.now += 15_000; lost.landed.read(T, lost.s.now, bar); await settled(); assert.equal(lost.landed.read(T, lost.s.now, bar).state, 'whole');
  const holed = record({ cut: true, minutes: () => 30 }); for (let i = 0; i < 2; i++) { holed.landed.read(T, holed.s.now, bar); await settled(); } assert.equal(holed.landed.read(T, holed.s.now, bar).state, 'holes'); assert.equal(holed.s.alone.length, 0, 'nothing is asked for an hour that cannot be compared');
});

test('part of an hour is no comparison: one exchange not recorded, or before the record begins', async () => {
  const state = async (o: Parameters<typeof record>[0]): Promise<HourLanded['state']> => { const { s, landed } = record(o); landed.read(T, s.now, bar); await settled(); return landed.read(T, s.now, bar).state; };
  const last = LIQ_MARKETS[LIQ_MARKETS.length - 1]!;
  assert.equal(await state({ minutes: (id, h) => id === LIQ_MARKETS[0] && h === T ? 40 : 60 }), 'holes'); assert.equal(await state({ minutes: (_id, h) => h === T ? 60 : 0 }), 'whole', 'other hours\' holes are theirs');
  assert.equal(await state({ minutes: () => 56 }), 'whole', 'a minute missed here and there'); assert.equal(await state({ minutes: id => id === last ? 0 : 60 }), 'holes');
  assert.equal(await state({ cover: T + 1 }), 'holes'); assert.equal(await state({ to: T + 30 * 60_000 }), 'loading', 'the day\'s list does not reach its end yet');
});

test('the hour under way is told so far; a question that failed is asked again after a pause', async () => {
  const { s, landed } = record({ minutes: (_id, h) => h === T ? 28 : 60 }); s.now = T + 30 * 60_000;
  landed.read(T, s.now, bar); await settled(); const read = landed.read(T, s.now, bar); assert.equal(read.state, 'whole'); assert.ok(read.state === 'whole' && read.running);
  assert.equal(landed.read(T, T, bar).state, 'holes', 'nor has an hour that has not begun anything to compare');
  const lost = record({ lost: true }); lost.landed.read(T, lost.s.now, bar); await settled(); const n = lost.s.asked.length; assert.equal(lost.landed.read(T, lost.s.now, bar).state, 'loading'); await settled(); assert.equal(lost.s.asked.length, n);
  lost.s.lost = false; lost.s.now += 15_000; lost.landed.read(T, lost.s.now, bar); await settled(); assert.ok(lost.s.asked.length > n); assert.equal(lost.landed.read(T, lost.s.now, bar).state, 'whole');
});

test('the days of the maps in view, from the first there is', () => {
  assert.deepEqual(mapDays(T - DAY, T, T), ['2026-12-21', '2026-12-22']); assert.deepEqual(mapDays(T, T + 5 * DAY, T + 1), ['2026-12-22'], 'none of tomorrow');
  assert.equal(new Date(SKIRON_FIRST).toISOString().slice(0, 10), mapDays(SKIRON_FIRST - 9 * DAY, SKIRON_FIRST + 1, T)[0], 'nothing is asked for before the first map'); assert.deepEqual(mapDays(SKIRON_FIRST - 9 * DAY, SKIRON_FIRST, T), []);
});

test('hours without a map are gaps, side by side one gap; the hour under way is none until its service says so', () => {
  const at = (h: number): number => D0 + h * HOUR, day = (hours: number[], none: number[] = []): SkironDay => ({ day: '2026-12-22', maps: hours.map(h => mapOf(49, at(h))), none: none.map(at) });
  const all = Array.from({ length: 24 }, (_, h) => h); assert.deepEqual(dayGaps(day(all), D0 + 2 * DAY), []);
  assert.deepEqual(dayGaps(day(all.filter(h => h !== 3 && h !== 4 && h !== 9)), D0 + 2 * DAY), [{ from: at(3), to: at(5) }, { from: at(9), to: at(10) }]);
  assert.deepEqual(dayGaps(day([0, 1, 2]), at(3) + 60_000), []); assert.deepEqual(dayGaps(day([0, 1, 2], [3]), at(3) + 60_000), [{ from: at(3), to: at(3) + 60_000 }]);
});

test('the map of a moment is the one its hour began with, a gap where that hour has none, and nothing while its day is not here', () => {
  const held = new Map<string, SkironDay>([['2026-12-22', { day: '2026-12-22', maps: [mapOf(49, D0), mapOf(50, D0 + 2 * HOUR)], none: [D0 + HOUR] }]]);
  const days: PastDays = { get: d => held.get(d) ?? null, state: d => held.has(d) ? 'ready' : 'loading', want: () => { /* nothing to fetch */ } }, past = new SkironPast(days), now = D0 + 5 * DAY;
  const at = (t: number): number | string | null => { const m = past.mapAt(t, now); return m === null || m === 'gap' ? m : m.sell.length; };
  assert.equal(at(D0 + 59 * 60_000), 49); assert.equal(at(D0 + HOUR), 'gap'); assert.equal(at(D0 + 2 * HOUR), 50); assert.equal(at(D0 - 1), null, 'yesterday is not read yet'); assert.equal(past.mapAt(now + 1, now), null); assert.equal(at(SKIRON_FIRST - 1), null);
  assert.equal(past.mapAt(D0 + 3 * HOUR + 60_000, D0 + 3 * HOUR + 120_000), null, 'the hour under way waits for its map');
});

test('words over an empty map stand clear of what is drawn across it, as near its middle as they can', () => {
  assert.equal(freeHeight(600, []), 300); const y = freeHeight(600, [[256, 336]]); assert.ok(y + 10 < 256 || y - 10 > 336); assert.ok(Math.abs(y - 300) <= 60);
  const both = freeHeight(600, [[256, 336], [200, 250], [340, 380]]); for (const [a, b] of [[256, 336], [200, 250], [340, 380]] as const) assert.ok(both + 10 < a || both - 10 > b, `${both}`);
  assert.equal(freeHeight(600, [[0, 600]]), 300, 'no room anywhere: the middle');
  for (const px of [0.3, 1, 7.5, 40]) { const row = rowPrice(px); assert.ok(row <= px && row * 2 > px && Number.isInteger(Math.log2(row))); }
});

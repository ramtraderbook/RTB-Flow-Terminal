import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { rowNote } from '../src/app/cvd/row-note.ts';
import { rowPick } from '../src/app/cvd/row-pick.ts';
import { bandSlots, dotsFor, grossOf, moneyDots, perDot, trackSlots, type DotMarket } from '../src/app/cvd/row-sums.ts';
import type { SizeBars } from '../src/app/cvd/sizes.ts';
import { FlowTrack } from '../src/app/cvd/track.ts';
import type { FlowLit } from '../src/app/size-history/chart-link.ts';
import { FlowSeries } from '../src/shared/flow.ts';
import { SIZE_EDGES } from '../src/shared/footprint.ts';

const M = 60_000, H = 60 * M, DAY0 = 20_000 * 24 * H, same = (usd: number): number => usd;
/** A bar that bought and sold these dollars in each size box. */
const bar = (buy: Record<number, number>, sell: Record<number, number>) => {
  const boxes = (of: Record<number, number>): number[] => SIZE_EDGES.map((_, i) => of[i] ?? 0);
  return { stats: { buyN: 1, sellN: 1, buy: boxes(buy), sell: boxes(sell), v: 2 } };
};
const bars = (held: [number, ReturnType<typeof bar> | { stats: null }][]): SizeBars => ({ bars: new Map(held) as unknown as SizeBars['bars'], answered: { from: DAY0, to: DAY0 + 24 * H } });

test('a size\'s slots hold what it bought and sold in each bar, both kinds of market added up', () => {
  const spot = bars([[DAY0, bar({ 3: 300 }, { 4: 100 })], [DAY0 + 5 * M, bar({}, { 3: 50 })], [DAY0 + 20 * M, { stats: null }]]), perp = bars([[DAY0, bar({ 0: 10 }, { 3: 500 })], [DAY0 + 25 * M, bar({ 4: 700 }, {})]]);
  const { slots } = bandSlots([spot, perp], 5 * M, 2, DAY0, DAY0 + 30 * M, same);
  assert.deepEqual([[...slots.buy], [...slots.sell]], [[300, 0, 0, 0, 0, 700], [600, 50, 0, 0, 0, 0]], '$100K-500K is boxes 3 and 4'); assert.equal(grossOf(slots), 1_650);
  assert.deepEqual([...bandSlots([spot, perp], 5 * M, 0, DAY0, DAY0 + 10 * M, same).slots.buy], [10, 0], 'and under $25K, which is recorded in no other way');
});

test('about how many orders an answer from the row\'s size up would hold: what decides how they are read', () => {
  // The dollars of 76 hours of BTC, as the recording added them up, and how many orders of that size and larger there were.
  const held = bars([[DAY0, bar({ 3: 1.75e10, 4: 1.47e10, 5: 8.7e9, 6: 1.16e10, 7: 3.4e9 }, {})]]), over = (band: number): number => bandSlots([held], H, band, DAY0, DAY0 + H, same).over;
  for (const [band, n] of [[2, 183_083], [3, 19_518], [4, 6_974], [5, 422]] as const) assert.ok(over(band) > n / 1.35 && over(band) < n * 1.35, `${band}: ${over(band)} for ${n}`);
  // A coin whose sizes are a tenth of BTC's has ten times the orders for its dollars.
  assert.ok(Math.abs(bandSlots([held], H, 3, DAY0, DAY0 + H, usd => usd / 10).over / over(3) - 10) < 1e-9);
});

test('in a replay a bar still under way is left out: it holds what came after', () => {
  const held = bars([[DAY0, bar({ 5: 900 }, {})], [DAY0 + 5 * M, bar({}, { 5: 100 })]]), gross = (replay: boolean): number => grossOf(bandSlots([held], 5 * M, 3, DAY0, DAY0 + 7 * M, same, replay).slots);
  assert.deepEqual([gross(false), gross(true)], [1_000, 900]);
});

test('markets added up read their running deltas and volumes, and nothing from before they were held', () => {
  const series = new FlowSeries(), s0 = DAY0 / 1000;
  for (let i = 0; i < 1200; i++) series.set(s0 + i, i < 600 ? 10 : 0, i < 600 ? 4 : 5, 100);
  const track = new FlowTrack(series, undefined), one = trackSlots([track], 10 * M, DAY0 - 10 * M, DAY0 + 20 * M), two = trackSlots([track, track], 10 * M, DAY0 - 10 * M, DAY0 + 20 * M);
  assert.deepEqual([[...one.buy], [...one.sell]], [[0, 6_000, 0], [0, 2_400, 3_000]]); assert.deepEqual([...two.buy], [0, 12_000, 0]);
});

test('as many dots as the price\'s way over the map has room for: a quiet stretch fewer than one of large moves', () => {
  const flat = dotsFor(0, 1_000, () => 200), moves = dotsFor(0, 1_000, x => 200 + 150 * Math.sin(x / 40)); assert.ok(flat > 300 && flat < 500 && moves > 2 * flat, `${flat}, ${moves}`);
  assert.equal(dotsFor(0, 1_000, () => NaN), flat, 'no price known: as if it stood still'); assert.equal(dotsFor(10, 5, () => 0), 1); assert.ok(Math.abs(dotsFor(500, 1_000, () => 200) - flat / 2) < 5);
});

test('a dot is the same round amount everywhere, so where twice as much traded there are twice as many', () => {
  assert.deepEqual([perDot(32.9e9, 1_700), perDot(1e6, 1_000), perDot(0, 100)], [2e7, 1_000, 0]);
  const slots = { t0: DAY0, slotMs: 10 * M, buy: new Float64Array([300, 100, 0, 25, 25, 25, 25]), sell: new Float64Array([100, 100, 0, 0, 0, 0, 0]) }, one: DotMarket = { id: 'a', traded: () => 1, priceAt: t => 100 + (t - DAY0) / M };
  const dots = moneyDots(slots, 50, [one], DAY0, DAY0 + 70 * M), within = (i: number) => dots.filter(d => d.t >= DAY0 + i * 10 * M && d.t < DAY0 + (i + 1) * 10 * M);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => within(i).length), [8, 4, 0, 0, 1, 0, 1], 'what is less than a dot is kept for the next');
  assert.deepEqual(['buy', 'sell'].map(side => within(0).filter(d => d.side === side).length), [6, 2], 'in the proportion of its sides'); assert.notDeepEqual(within(0).map(d => d.side).slice(0, 6), Array(6).fill('buy'), 'among one another');
  assert.ok(dots.every((d, i) => d.usd === 50 && d.price === 100 + (d.t - DAY0) / M && (!i || d.t > dots[i - 1]!.t)), 'on the price of their time');
  // The stretch begins and ends inside slots: the dots stay in it.
  const cut = moneyDots(slots, 50, [one], DAY0 + 4 * M, DAY0 + 12 * M); assert.ok(cut.length > 0 && cut.every(d => d.t >= DAY0 + 4 * M && d.t < DAY0 + 12 * M));
});

test('the dots are shared out among the markets as they traded, each at its own price; a market without one takes another\'s', () => {
  const slots = { t0: DAY0, slotMs: H, buy: new Float64Array([600]), sell: new Float64Array([300]) }, market = (id: string, share: number, price: number): DotMarket => ({ id, traded: () => share, priceAt: () => price });
  const dots = moneyDots(slots, 10, [market('a', 2, 100), market('b', 1, 101), market('c', 0, 102)], DAY0, DAY0 + H), of = (id: string) => dots.filter(d => d.id === id);
  assert.deepEqual([of('a').length, of('b').length, of('c').length, of('b')[0]!.price], [60, 30, 0, 101]);
  assert.ok(moneyDots(slots, 10, [market('a', 1, NaN), market('b', 0, 101)], DAY0, DAY0 + H).every(d => d.price === 101)); assert.deepEqual(moneyDots(slots, 10, [market('a', 1, NaN)], DAY0, DAY0 + H), [], 'no price known: no place on the map');
});

test('the box says what one of the small dots stands for, and why they are not orders', () => {
  const row = { key: 'size|BTC', min: 0, max: 25_000, ids: ['x'], orders: false }, at = { from: DAY0, end: DAY0 + H, to: Infinity, whole: true };
  const lit = (why: 'small' | 'bare' | 'none', state: FlowLit['state'] = 'ready'): FlowLit => ({ shown: 3, of: 3, more: false, away: false, hidden: null, state, row: { floor: 0, shorter: false, within: 3, sums: { per: 2e7, why } } });
  const said = (l: FlowLit, pick = rowPick(null, row, at)): string[] => rowNote({ pick, lit: l, follows: true }).map(x => x.text);
  assert.deepEqual(said(lit('small')), ['Each small dot on the chart is about $20M of these orders together, in the colour of their side.', 'Orders under $25K are not recorded one by one.']);
  const mid = rowPick(null, { ...row, min: 25_000, max: 100_000, orders: true }, at); assert.equal(said(lit('bare'), mid)[1], 'Over most of this stretch orders this small are not kept one by one.');
  assert.match(said(lit('bare', 'failed'), mid)[1]!, /could not be read/); assert.equal(said(lit('none'), mid)[1], 'None of its orders here reached $25K, the smallest recorded one by one.');
});

test('no row is drawn as a band along the price: Karl asked for the trades, not for a line (2026-12-17)', () => {
  const read = (p: string): string => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
  for (const file of ['src/app/panes/row-marks.ts', 'src/app/cvd/row-sums.ts', 'src/app/cvd/row-note.ts']) assert.doesNotMatch(read(file), /paintBand|bandWidth|placeSums|The band on the chart/);
  assert.doesNotMatch(read('src/app/panes/row-marks.ts'), /lineTo|lineCap/);
});

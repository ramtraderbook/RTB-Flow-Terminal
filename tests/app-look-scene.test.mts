import test from 'node:test';
import assert from 'node:assert/strict';
import { MINI_BARS, bookHeat, flowRows, liqBars, liqHeatOf, miniCandles, miniPrices, miniWindow, sumBooks, type BookGrid } from '../src/app/look-scene.ts';
import type { LevelsFrame } from '../src/app/wire.ts';

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test('the miniature\'s window is the newest part of the map\'s, at the map\'s prices', () => {
  const HOUR = 3_600_000, view = { t0: 0, t1: 400 * HOUR, p0: 10, p1: 20 }, now = 300 * HOUR;
  const live = miniWindow(view, HOUR, now, true);
  near(live.t1 - live.t0, MINI_BARS * HOUR); near(live.t1, now + 3 * HOUR); assert.deepEqual([live.p0, live.p1], [10, 20]);
  assert.equal(miniWindow({ ...view, t1: 200 * HOUR }, HOUR, now, false).t1, 200 * HOUR, 'a chart scrolled back stays there');
  assert.ok(miniWindow({ ...view, t1: 200 * HOUR }, HOUR, now, true).t1 > now, 'one that follows the live edge is brought up to it');
  near(miniWindow({ ...view, t0: 290 * HOUR, t1: 310 * HOUR }, HOUR, now, true).t1 - now, HOUR, 1); // a map zoomed in keeps its own span
  const rows = Array.from({ length: 300 }, (_, i) => [i * HOUR, 1, 3, 0, 2, 5] as [number, number, number, number, number, number]);
  const got = miniCandles(rows, live, HOUR);
  assert.equal(got[got.length - 1]!.t, 299 * HOUR); assert.ok(got.length >= 56 && got.length <= MINI_BARS); assert.deepEqual(got[0], { t: got[0]!.t, o: 1, h: 3, l: 0, c: 2 });
});

test('the book\'s heatmap keeps its walls where they are, bright as the map draws them', () => {
  // 40 x 50 cells over prices 0 to 50, the lowest first; one wall at price 30 to 31, from the middle of the time on.
  const w = 40, h = 50, data = new Float32Array(w * h * 2);
  for (let x = 20; x < w; x++) data[(30 * w + x) * 2] = 1_000;
  const grid: BookGrid = { data, score: null, w, h, bounds: { t0: 0, t1: 40, p0: 0, p1: 50 }, min: 10, max: 1_000, floor: 1, shift: 0, mode: 'size', shifted: false };
  const heat = bookHeat(grid, { t0: 0, t1: 40, p0: 0, p1: 50 }, 8, 10);
  const lit = [...heat.at].flatMap((v, i) => v > 0 ? [i] : []);
  // Prices 30 to 35 are row 3 from the top (50-45, 45-40, 40-35, 35-30).
  assert.deepEqual(lit, [4, 5, 6, 7].map(c => 3 * 8 + c)); near(heat.at[lit[0]!]!, 1);
  assert.ok(bookHeat(grid, { t0: 100, t1: 140, p0: 0, p1: 50 }, 8, 10).at.every(v => v === 0), 'nothing is made up outside what is held');
  for (let x = 30; x < 35; x++) data[(30 * w + x) * 2 + 1] = 5_000;
  const sides = bookHeat({ ...grid, mode: 'sides' }, { t0: 0, t1: 40, p0: 0, p1: 50 }, 8, 10);
  assert.equal(sides.up![3 * 8 + 6], 1, 'the side with more says the colour'); assert.equal(sides.up![3 * 8 + 4], 0);
  const score = new Float32Array(w * h).fill(-1e9); for (let c = 0; c < 5; c++) score[10 * w + c] = 0.4; score[10 * w + 5] = 0.4;
  const scored = bookHeat({ ...grid, score, shift: 0.1 }, { t0: 0, t1: 40, p0: 0, p1: 50 }, 8, 10).at;
  near(scored[7 * 8]!, 0.5); near(scored[7 * 8 + 1]!, 0.1); // a wall there for a fifth of the time is a fifth as bright
});

test('the prices close in on the candles, never past the map\'s own', () => {
  const w = { t0: 0, t1: 1, p0: 0, p1: 100 }, at = (l: number, h: number) => { const r = miniPrices(w, [{ t: 0, o: l, h, l, c: h }]); return [r.p0, r.p1]; };
  assert.deepEqual(at(40, 80), [30, 90]); assert.deepEqual(at(10, 90), [0, 100]); assert.deepEqual(at(0, 40), [0, 60], 'at an edge it stays inside'); assert.deepEqual(at(50, 51), [35.5, 65.5]);
  assert.equal(miniPrices(w, []), w);
});

test('the levels\' picture is read column by column from the highest price down', () => {
  const alpha = new Float32Array(4 * 10), side = new Uint8Array(4 * 10), lut = Uint8Array.from({ length: 256 }, (_, i) => i);
  alpha[2 * 10 + 1] = 1; side[2 * 10 + 1] = 2; alpha[2 * 10 + 8] = 0.5; side[2 * 10 + 8] = 1;
  const heat = liqHeatOf({ alpha, side, cols: 4, cells: 10, bounds: { t0: 0, t1: 4, p0: 0, p1: 10 }, lut, opacity: 0.5, longsUp: false }, { t0: 0, t1: 4, p0: 0, p1: 10 }, 4, 10);
  near(heat.at[1 * 4 + 2]!, 0.5); assert.equal(heat.up![1 * 4 + 2], 1, 'shorts take the rising colour');
  near(heat.at[8 * 4 + 2]!, 128 / 255 / 2); assert.equal(heat.up![8 * 4 + 2], 0);
});

test('levels, books and flow are added up as they stand', () => {
  const w = { t0: 0, t1: 1, p0: 0, p1: 100 };
  const bars = liqBars({ k: Int32Array.of(2, 7, 30), step: 10, long: Float64Array.of(0, 50, 50, 50), short: Float64Array.of(0, 0, 100, 900) }, w, 10, 50);
  assert.deepEqual(bars, [{ price: 25, share: 0.5, above: false }, { price: 75, share: 1, above: true }], 'a level off the chart does not shrink the rest');
  const side = (...rows: [number, number, number][]) => ({ lo: Float64Array.from(rows, r => r[0]), hi: Float64Array.from(rows, r => r[1]), usd: Float64Array.from(rows, r => r[2]) });
  const frame = { asOf: 1, books: [
    { id: 'a:X', venue: 'a', timestamp: 1, coarse: false, bids: side([49, 49, 98]), asks: side([51, 51, 102]) },
    { id: 'b:X', venue: 'b', timestamp: 1, coarse: true, bids: side([20, 40, 60]), asks: side([200, 210, 5]) },
    { id: 'c:X', venue: 'c', timestamp: 1, coarse: false, bids: side([49, 49, 1e9]), asks: side() },
  ] } as unknown as LevelsFrame;
  const sums = sumBooks(frame, ['a:X', 'b:X'], 0, 10, 10, false);
  assert.deepEqual([...sums.bid], [0, 0, 30, 30, 98, 0, 0, 0, 0, 0], 'a band is spread, a venue switched off is not counted');
  assert.equal(sums.ask[5], 102); assert.deepEqual([...sums.venues], [['a', 200], ['b', 60]]);
  near(sumBooks(frame, ['a:X'], 0, 10, 10, true).bid[4]!, 2);
  assert.deepEqual(flowRows([{ label: 'x', net: -4 }, { label: 'y', net: 2 }], String), [{ label: 'x', share: -1, value: '-4' }, { label: 'y', share: 0.5, value: '2' }]);
});

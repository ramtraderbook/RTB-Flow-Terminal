import test from 'node:test';
import assert from 'node:assert/strict';
import { heatGrid, heatReading, type HeatInput } from '../src/app/liq-heat.ts';
import { liqBoxSum, type LiqBoxSum, type LiqHeatPicture } from '../src/app/liq-map.ts';
import { cumulate, type LiqRow } from '../src/app/liq-rows.ts';
import { gapText, type LiqGap } from '../src/app/panes/depth-gaps.ts';
import { MINUTE, type RangeSelection } from '../src/app/range/selection.ts';
import { rangeLines, type RangeInput, type RangeLine } from '../src/app/range/stats.ts';
import { setUnits } from '../src/app/units.ts';

setUnits('usd');
/** The service's buckets (history.rs): 1/32 % to 5 %, then 5/16 % to 25 %. */
const EDGES = [...Array.from({ length: 160 }, (_, i) => (i + 1) / 32), ...Array.from({ length: 64 }, (_, i) => 5 + (i + 1) * 5 / 16)];
const H = 3_600_000;
function row(asOf: number, at: Record<number, [number, number]>, mark = 100_000): LiqRow {
  const long = new Float64Array(EDGES.length), short = new Float64Array(EDGES.length);
  for (const [i, [l, s]] of Object.entries(at)) { long[Number(i)] = l; short[Number(i)] = s; }
  return cumulate({ asOf, createdAt: asOf, fetchedAt: asOf + 300_000, mark }, { long, short }, EDGES);
}
const picture = (rows: LiqRow[], o: Partial<HeatInput> = {}, gaps: LiqGap[] = [], takesAlone = false): LiqHeatPicture => {
  const input: HeatInput = { rows, edges: EDGES, capMs: 90 * MINUTE, t0: 0, t1: 4 * H, p0: 90_000, p1: 110_000, cols: 40, cells: 400, now: 10 * H, ...o };
  return { grid: heatGrid(input), input, takesAlone, sides: 'both', pool: null, gaps };
};
/** Bucket i of the longs at a $100,000 mark: from i+1 to i thirty-seconds of a percent under it. */
const longBucket = (i: number): [number, number] => [100_000 * (1 - (i + 1) / 3200), 100_000 * (1 - i / 3200)];

const sel = (over: Partial<RangeSelection> = {}): RangeSelection => ({ t0: 0, t1: H, p0: 99_000, p1: 101_000, live: false, draft: false, ...over });
const input = (over: Partial<RangeInput> = {}): RangeInput => ({ sel: sel(), answer: null, error: null, marks: [], resting: null, prints: null, kind: () => 'perp', ...over });
const line = (lines: RangeLine[], key: string): RangeLine | undefined => lines.find(l => l.key === key);
const box = (over: Partial<LiqBoxSum> = {}): LiqBoxSum => ({ long: 6e6, short: 2e6, snapshots: 2, gaps: [], closed: false, coins: false, kind: 'liq', caption: 'Liquidations · Everyone', ...over });

test('a box of one bucket and one snapshot holds what the pointer reads there, never the dollars to the mark', () => {
  const heat = picture([row(0, { 0: [1e6, 0], 1: [2.5e6, 0], 2: [4e6, 0] })], { t1: H });
  const [lo, hi] = longBucket(1), r = heatReading(heat.grid, EDGES, H / 2, (lo + hi) / 2)!;
  const s = liqBoxSum(heat, 0, H, lo, hi);
  assert.equal(s.snapshots, 1);
  assert.equal(s.long, r.bucket);
  assert.equal(s.long, 2.5e6);
  assert.notEqual(s.long, r.toMark, 'the bucket, not everything between it and the mark');
  assert.equal(s.short, 0);
  // In coins the same, each bucket at its own price.
  const coins = picture([row(0, { 1: [2.5e6, 0] })], { t1: H, coins: true });
  assert.equal(liqBoxSum(coins, 0, H, lo, hi).long, heatReading(coins.grid, EDGES, H / 2, (lo + hi) / 2, true)!.bucket);
});

test('a box averages its snapshots, never adds them: a level that stood all along counts once', () => {
  // Two snapshots half an hour apart, the same $3M of longs in the box each time, then $1M more in the second.
  const heat = picture([row(0, { 1: [3e6, 0], 2: [0, 0] }), row(30 * MINUTE, { 1: [3e6, 0], 2: [1e6, 0] })], { t1: H });
  const s = liqBoxSum(heat, 0, H, 99_000, 100_000);
  assert.equal(s.snapshots, 2);
  assert.equal(s.long, 3.5e6, '($3M + $4M) / 2');
  // A box above every level holds none.
  const above = liqBoxSum(heat, 0, H, 105_000, 108_000);
  assert.deepEqual([above.long, above.short, above.snapshots], [0, 0, 2]);
});

test('a box under the Liquidations layer says the levels, the leading side and its snapshots; under the book, the resting orders', () => {
  const liq = rangeLines(input({ layer: 'liquidation', liqBox: box() }));
  assert.equal(line(liq, 'h-liq-box')!.cells[0], 'Liquidation levels in the box');
  assert.equal(line(liq, 'h-resting'), undefined, 'the book is not on screen');
  const split = line(liq, 'liq-box-split')!;
  assert.deepEqual(split.cells, ['Shorts $2M', 'Longs $6M']);
  assert.equal(split.share, 0.25, 'the shorts\' share, on the buying side');
  assert.equal(line(liq, 'liq-box-lead')!.tone, 'sell', 'longs lead, in the selling colour');
  assert.match(line(liq, 'liq-box-lead')!.cells[0]!, /^Longs: .+ as much as Shorts$/);
  assert.equal(line(liq, 'liq-box-note')!.cells[0], 'On average over the box\'s 2 snapshots.');
  assert.equal(line(liq, 'liq-box-both'), undefined);
  assert.equal(line(rangeLines(input({ layer: 'liquidation', liqBox: box({ kind: 'both' }) })), 'liq-box-both')!.cells[0], 'One position can add both a liquidation and a stop.');
  assert.equal(line(rangeLines(input({ layer: 'liquidation', liqBox: box({ kind: 'stops' }) })), 'h-liq-box')!.cells[0], 'Stop levels in the box');
  assert.equal(line(rangeLines(input({ layer: 'liquidation', liqBox: box({ kind: 'takes' }) })), 'h-liq-box')!.cells[0], 'Take profits in the box');
  // Nothing there, and the map not over the box.
  assert.equal(line(rangeLines(input({ layer: 'liquidation', liqBox: 'none' })), 'liq-box-none')!.cells[0], 'No liquidation levels stood inside this box.');
  assert.ok(line(rangeLines(input({ layer: 'liquidation', liqBox: null })), 'liq-box-off'));
  // The Order book layer, and no layer said: as before.
  assert.ok(line(rangeLines(input({ layer: 'liquidity' })), 'h-resting'));
  assert.ok(line(rangeLines(input()), 'h-resting'));
  // A stretch of time: no box, nothing of either.
  const stretch = rangeLines(input({ layer: 'liquidation', sel: sel({ p0: null, p1: null }), liqBox: box() }));
  assert.equal(line(stretch, 'h-liq-box'), undefined);
  assert.equal(line(stretch, 'h-resting'), undefined);
});

test('a gap or a Plus stretch inside the box is said in words, never as 0', () => {
  const gap: LiqGap = { from: 10 * MINUTE, to: 40 * MINUTE, provider: true, drawn: false };
  const heat = picture([], { t1: H }, [gap]);
  const s = liqBoxSum(heat, 0, H, 99_000, 101_000);
  assert.deepEqual([s.snapshots, s.gaps.length], [0, 1]);
  const lines = rangeLines(input({ layer: 'liquidation', liqBox: { ...s, unread: s.gaps.map(g => gapText(g)) } }));
  assert.equal(line(lines, 'liq-box-split'), undefined);
  assert.equal(line(lines, 'liq-box-none'), undefined);
  assert.equal(line(lines, 'liq-box-gap-0')!.cells[0], gapText(gap));
  // Older than the visitor's history: not read, and said.
  const closed = liqBoxSum(picture([row(0, { 1: [3e6, 0] })], { t1: H, closedBefore: 2 * H }), 0, H, 99_000, 100_000);
  assert.deepEqual([closed.closed, closed.snapshots, closed.long], [true, 0, 0]);
  assert.equal(line(rangeLines(input({ layer: 'liquidation', liqBox: closed })), 'liq-box-gap-0')!.cells[0], 'This stretch of the liquidation levels\' history is part of Plus.');
});

test('a narrow box overlapping part of a bucket counts its proportional share, and single-side hides the other side', () => {
  const heat = picture([row(0, { 1: [2e6, 0] })], { t1: H });
  const [lo, hi] = longBucket(1), mid = (lo + hi) / 2;
  // Upper quarter of bucket 1 (does not include midpoint): proportional 25% of $2M = $500k.
  const quarter = liqBoxSum(heat, 0, H, mid + (hi - mid) / 2, hi);
  assert.ok(Math.abs(quarter.long - 5e5) < 1, `expected $500k, got ${quarter.long}`);
  // Single-side ('longs') omits Shorts 0 in rangeLines.
  const single = rangeLines(input({ layer: 'liquidation', liqBox: box({ sides: 'longs', short: 0 }) }));
  const split = line(single, 'liq-box-split')!;
  assert.equal(split.kind, 'stat');
  assert.equal(split.cells[0], 'Longs');
  assert.equal(line(single, 'liq-box-lead'), undefined);
});

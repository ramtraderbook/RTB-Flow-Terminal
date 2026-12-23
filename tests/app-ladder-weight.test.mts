import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WEIGHT_MAX, distanceWeights, readLadderLength } from '../src/app/panes/ladder-weight.ts';

/** The book of a rule on the distance from the price's row 0, over 40 rows either way. */
const book = (size: (k: number, bin: number) => number): { v: (bin: number) => number; w: Float64Array; drawn: (bin: number) => number } => {
  const v = (bin: number): number => size(Math.abs(bin), bin), w = distanceWeights({ value: v, near: 0, lo: -40, hi: 40 });
  return { v, w, drawn: bin => v(bin) * w[bin + 40]! };
};
const fall = (k: number): number => 400 / (1 + k) ** 1.6;

test('a book as deep far away as near keeps its true lengths', () => {
  for (const w of book(() => 25).w) assert.ok(Math.abs(w - 1) < 1e-9);
});

test('a wall far from the price stands out of a book that thins with distance, as it did not on one scale', () => {
  const b = book((k, bin) => fall(k) * (bin === 30 ? 6 : 1));
  const top = Math.max(...Array.from({ length: 81 }, (_, i) => b.v(i - 40)));
  assert.ok(b.v(30) / top < 0.05, 'on one scale it is flat');
  assert.ok(b.drawn(30) / b.drawn(0) > 0.5, `by distance it is a bar: ${(b.drawn(30) / b.drawn(0)).toFixed(2)}`);
  assert.ok(b.drawn(30) > 4 * b.drawn(29), 'and far longer than its neighbours');
  assert.ok(b.drawn(0) > b.drawn(29), 'the middle keeps some of its lead');
});

test('the weights never fall with distance, are the same on both sides and have a ceiling', () => {
  const b = book((k, bin) => fall(k) ** 2 * (bin > 0 ? 1 : 2));
  for (let k = 1; k <= 40; k++) { assert.ok(b.w[40 + k]! >= b.w[40 + k - 1]! - 1e-12); assert.equal(b.w[40 + k], b.w[40 - k], 'a side that holds twice as much still looks it'); }
  assert.ok(Math.max(...b.w) <= WEIGHT_MAX + 1e-9);
});

test('empty rows count for nothing: a gap or a book that ends makes no infinite or zero length', () => {
  const b = book((k, bin) => bin > 12 || k % 3 === 0 ? 0 : fall(k));
  for (const w of b.w) assert.ok(Number.isFinite(w) && w >= 1 - 1e-9);
  for (const w of distanceWeights({ value: () => 0, near: 0, lo: -5, hi: 5 })) assert.equal(w, 1);
  assert.equal(distanceWeights({ value: () => 1, near: 0, lo: 5, hi: 4 }).length, 0);
  // Scrolled away from the price, every row has a weight still.
  assert.equal(distanceWeights({ value: bin => fall(bin), near: 0, lo: 50, hi: 60 }).length, 11);
});

test('the choice: by distance unless the save says by size; only a phone draws by distance', () => {
  assert.equal(readLadderLength(undefined), 'distance'); assert.equal(readLadderLength('size'), 'size'); assert.equal(readLadderLength('x'), 'distance');
  assert.match(fs.readFileSync('src/app/panes/ladder-pane.ts', 'utf8'), /isPhone\(\) && [^;\n]*ladderLength === 'distance'/);
});

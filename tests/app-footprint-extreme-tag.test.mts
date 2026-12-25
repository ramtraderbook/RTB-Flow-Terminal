import test from 'node:test';
import assert from 'node:assert/strict';
import { footprintColumnBoxes, modeExtremeTag, type Box } from '../src/app/footprint/extreme-tag.ts';

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test('mode extreme tags stay clear of footprint columns and use above/below or a free side, or are left out', () => {
  const column: Box = { x: 150, y: 80, w: 80, h: 260 };
  // A high at the top of the candle goes above its wick, never over the footprint column to its right.
  const high = modeExtremeTag({ x: 90, y: 110, w: 60, h: 14, pw: 800, ph: 400, gap: 5, high: true, avoid: [column] })!;
  assert.ok(high, 'placed');
  assert.ok(!overlaps({ x: high.left, y: high.top, w: high.w, h: high.h }, column), 'clear of the footprint column');
  assert.ok(high.left >= 1 && high.left + high.w <= 798 && high.top >= 1 && high.top + high.h <= 399, 'inside the plot');
  // A low near the bottom goes below its wick when there is room.
  const low = modeExtremeTag({ x: 90, y: 290, w: 60, h: 14, pw: 800, ph: 400, gap: 5, high: false, avoid: [column] })!;
  assert.ok(low && !overlaps({ x: low.left, y: low.top, w: low.w, h: low.h }, column));
  assert.ok(low.top >= 290, 'below the low wick');
  // Near the top edge above fails: the tag takes a clear side (left of the footprint column) instead.
  const nearTop = modeExtremeTag({ x: 90, y: 3, w: 60, h: 14, pw: 800, ph: 400, gap: 5, high: true, avoid: [column] });
  assert.ok(nearTop && !overlaps({ x: nearTop.left, y: nearTop.top, w: nearTop.w, h: nearTop.h }, column));
  // Everything around blocked, or no room inside the plot: no tag rather than covering a figure.
  const blocked: Box = { x: 0, y: 0, w: 800, h: 400 };
  assert.equal(modeExtremeTag({ x: 90, y: 110, w: 60, h: 14, pw: 800, ph: 400, gap: 5, high: true, avoid: [blocked] }), null);
  assert.equal(modeExtremeTag({ x: 90, y: 110, w: 60, h: 14, pw: 60, ph: 400, gap: 5, high: true, avoid: [] }), null);
  // Two tags avoid each other when the second call includes the first tag's box.
  const first = high;
  const second = modeExtremeTag({ x: 90, y: 115, w: 60, h: 14, pw: 800, ph: 400, gap: 5, high: false, avoid: [column, { x: first.left, y: first.top, w: first.w, h: first.h }] })!;
  assert.ok(second && !overlaps({ x: second.left, y: second.top, w: second.w, h: second.h }, { x: first.left, y: first.top, w: first.w, h: first.h }));
});

test('footprintColumnBoxes covers each drawn bar rows from its top to its bottom and the whole footprint column', () => {
  const boxes = footprintColumnBoxes([{ t: 0, rows: [[100, 1, 2], [110, 3, 4]] }, { t: 1000, rows: [] }], {
    tfMs: 1000, pw: 800, ph: 400, step: 10, xOf: () => 50, yOf: (p, h) => h - p * 2, colLeft: 20, colWidth: 60, from: 0, to: 1000,
  });
  assert.equal(boxes.length, 1, 'only a bar with rows');
  assert.deepEqual(boxes[0], { x: 70, y: 160, w: 60, h: 40 });
});


test('A: a price outside the plot has no tag, however the tag would be placed', () => {
  for (const y of [-300, -3, 403, 900]) {
    assert.equal(modeExtremeTag({ x: 90, y, w: 60, h: 14, pw: 800, ph: 400, gap: 5, high: y < 0, avoid: [] }), null, `y=${y}`);
  }
});

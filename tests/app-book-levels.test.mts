import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOK_GLOWS, BOOK_LEVELS, bookGlow, readBookLevels } from '../src/app/heatmap/gl.ts';

test('the order book\'s level style: what was saved before is kept, anything unknown is Smooth', () => {
  assert.equal(readBookLevels('auto'), 'auto'); assert.equal(readBookLevels('off'), 'off');
  for (const s of BOOK_LEVELS) assert.equal(readBookLevels(s), s);
  for (const bad of [undefined, null, 1, 'x', 'toString']) assert.equal(readBookLevels(bad), 'auto');
});

test('the glow is whole on thin rows and gone where a row is a block of its own; Smooth and Plain have none', () => {
  for (const s of ['auto', 'off'] as const) assert.equal(bookGlow(s, 1), null);
  for (const s of ['crisp', 'soft', 'bold'] as const) {
    assert.deepEqual(bookGlow(s, 0.5), BOOK_GLOWS[s]); assert.equal(bookGlow(s, 15), null); assert.equal(bookGlow(s, 200), null);
    const half = bookGlow(s, 9.5)!; assert.ok(half.peak < BOOK_GLOWS[s]!.peak && half.ground > BOOK_GLOWS[s]!.ground && half.ground < 1);
  }
});

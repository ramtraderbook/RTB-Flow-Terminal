import test from 'node:test';
import assert from 'node:assert/strict';
import { solidOf } from '../src/app/glass/ui-glass.ts';

const at = (kind: 'bar' | 'panel', x: number, y: number, w: number, h: number) => ({ kind, x, y, w, h });

test('a dropdown\'s list over its own panel is solid, as one over a bar is; what lies clear of both stays glass', () => {
  const bar = at('bar', 0, 0, 1600, 90), panel = at('panel', 500, 100, 380, 700), list = at('panel', 515, 500, 350, 96);
  assert.deepEqual(solidOf([bar, panel, list]), [false, false, true], 'the list, not the panel under it');
  assert.deepEqual(solidOf([bar, at('panel', 500, 80, 380, 700)]), [false, true], 'a panel over the bar');
  assert.deepEqual(solidOf([bar, panel, at('panel', 900, 100, 200, 96)]), [false, false, false], 'a menu beside the panel');
  assert.deepEqual(solidOf([bar, panel, at('panel', 515, 800, 350, 96)]), [false, false, false], 'one that only touches its edge');
});

test('a sheet over the Liq ladder that fills the phone is solid: no bar is drawn there, and the ladder\'s own words lie under it', () => {
  assert.deepEqual(solidOf([at('panel', 0, 100, 390, 744)]), [false]); assert.deepEqual(solidOf([at('panel', 0, 100, 390, 744)], true), [true]);
});

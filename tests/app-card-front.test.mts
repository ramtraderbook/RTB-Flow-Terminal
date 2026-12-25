import test from 'node:test';
import assert from 'node:assert/strict';
import { apart, cardPainted, cutOut, type Rect } from '../src/app/card-front.ts';

const area = (rects: readonly Rect[]): number => rects.reduce((sum, r) => sum + r.w * r.h, 0);
/** The points of a clip's outline, in px. */
const points = (clip: string): [number, number][] => [...clip.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map(m => [Number(m[1]), Number(m[2])]);
/** Whether the even-odd rule keeps (x, y) inside the outline. */
const kept = (clip: string, x: number, y: number): boolean => {
  const p = points(clip); let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i]![1] > y) !== (p[j]![1] > y) && x < (p[j]![0] - p[i]![0]) * (y - p[i]![1]) / (p[j]![1] - p[i]![1]) + p[i]![0]) inside = !inside;
  return inside;
};

test('cards that lie over each other cover the same ground once', () => {
  const two = apart([{ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }]);
  assert.equal(area(two), 175);
  assert.equal(area(apart([{ x: 0, y: 0, w: 10, h: 10 }, { x: 2, y: 2, w: 3, h: 3 }])), 100, 'one inside another adds nothing');
  assert.equal(area(apart([{ x: 0, y: 0, w: 4, h: 4 }, { x: 8, y: 0, w: 4, h: 4 }])), 32, 'two apart stay as they are');
});

test('a button is cut away exactly where a card lies over it, and left alone where none does', () => {
  const button = { x: 100, y: 20, w: 80, h: 26 }, card = { x: 150, y: 10, w: 200, h: 90 };
  assert.equal(cutOut(button, [{ x: 0, y: 0, w: 90, h: 90 }]), null);
  const clip = cutOut(button, [card])!;
  assert.equal(kept(clip, 10, 13), true, 'its left part, outside the card, stays');
  assert.equal(kept(clip, 49, 13), true);
  assert.equal(kept(clip, 51, 13), false, 'under the card it is gone');
  assert.equal(kept(clip, 79, 25), false);
  assert.equal(kept(clip, -3, 28), true, 'and so does its shadow');
});

test('two cards over one button, one over the other, leave no part of it between them', () => {
  const clip = cutOut({ x: 0, y: 0, w: 100, h: 30 }, apart([{ x: 20, y: -5, w: 40, h: 50 }, { x: 40, y: -5, w: 40, h: 50 }]))!;
  for (const x of [21, 41, 59, 61, 79]) assert.equal(kept(clip, x, 15), false, String(x));
  for (const x of [10, 90]) assert.equal(kept(clip, x, 15), true, String(x));
});

test('a card painted while no layer is being drawn asks nothing of the canvas', () => {
  cardPainted({} as CanvasRenderingContext2D, 0, 0, 10, 10);
});

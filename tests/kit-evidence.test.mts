import test from 'node:test';
import assert from 'node:assert/strict';
import { countOf } from '../src/app/draw/kit/own.ts';
import { book } from '../src/app/draw/kit/book.ts';
import { whole } from '../src/app/draw/kit/evidence.ts';
import { verdictOf } from '../src/app/macro/draw-card.ts';
import { newDrawing, type Drawing } from '../src/app/draw/model.ts';
import { DAY } from '../src/app/macro/candles.ts';
import { daysOf, dice, envOf, walk, when } from './kit-help.mts';

/** The count beside a drawing: a price the market really turns at is told from chance, and a price that means nothing is not. */
const level = (p: number, day = 60): Drawing => newDrawing('level', [{ t: when(day), p }], when(day));

test('a price the market turns at again and again is met more often than the same line elsewhere', () => {
  // Between a floor at 100 and highs that differ each time.
  const r = dice(3), c: number[] = []; let at = 130; while (c.length < 1500) { const top = 125 + 70 * r(), n = 14 + Math.floor(12 * r()); for (let i = 1; i <= n; i++) c.push(at + (top - at) * i / n); for (let i = 1; i <= n; i++) c.push(top + (100.4 - top) * i / n); at = 100.4; }
  const e = countOf(level(100), envOf(daysOf(c, 0.004)))!; assert.equal(e.kind, 'price'); assert.ok(e.at >= 15, `${e.at} turns on it`); assert.ok(e.at > e.high, `${e.at} against ${e.low} to ${e.high} elsewhere`); assert.equal(verdictOf(e), 'more');
});
test('on prices that wander, a line laid anywhere is seldom said to be more than chance', () => {
  let more = 0, told = 0; const r = dice(77);
  for (let k = 0; k < 60; k++) { const days = daysOf(walk(1200, 400 + k)), p = days.c[Math.floor(60 + 1000 * r())]!, e = countOf(level(p), envOf(days)); if (!e) continue; const v = verdictOf(e); if (v === 'few') continue; told++; if (v === 'more') more++; }
  assert.ok(told >= 40, `${told} judged`); assert.ok(more / told <= 0.15, `${more} of ${told} said to be more than chance`);
});
test('only what came after the last point counts, and too little of it is said to be too little', () => {
  const days = daysOf(walk(900, 8)), env = envOf(days), e = countOf(level(days.c[500]!, 500), env)!; assert.ok(e.hits.every(q => q.day > 500)); assert.ok(e.from >= 503); assert.equal(countOf(level(days.c[890]!, 898), env), null);
  assert.equal(verdictOf({ kind: 'price', hits: [], of: 3, at: 3, luck: 0, low: 0, high: 0, from: 0, turns: 3 }), 'few'); assert.equal(verdictOf({ kind: 'price', hits: [], of: 9, at: 0, luck: 3, low: 1, high: 5, from: 0, turns: 9 }), 'less'); assert.equal(verdictOf({ kind: 'time', hits: [], of: 9, at: 4, luck: 3, low: 1, high: 5, from: 0, turns: 9 }), 'same');
});
test('days that come round are told from chance where the market keeps them, and not where it does not', () => {
  const turns = (every: number, n: number, seed: number): number[] => { const r = dice(seed), out: number[] = []; let p = 100; for (let i = 0; i < n; i++) { const up = Math.floor(i / every) % 2 === 0; p *= Math.exp((up ? 0.016 : -0.0155) + 0.004 * (r() - 0.5)); out.push(p); } return out; };
  const kept = daysOf(turns(60, 1500, 5), 0.002), d: Drawing = { ...newDrawing('kit', [{ t: when(60), p: kept.h[60]! }, { t: when(120), p: kept.l[120]! }], when(120)), ...book.fresh('cyclic') }, e = countOf(d, envOf(kept))!; assert.equal(e.kind, 'time'); assert.ok(e.of >= 15 && e.at >= e.of * 0.8, `${e.at} of ${e.of}`); assert.equal(verdictOf(e), 'more');
  let more = 0, told = 0; for (let k = 0; k < 30; k++) { const w = daysOf(walk(1500, 900 + k)), q = countOf({ ...d, points: [{ t: when(60), p: w.c[60]! }, { t: when(120), p: w.c[120]! }] }, envOf(w)); if (!q || verdictOf(q) === 'few') continue; told++; if (verdictOf(q) === 'more') more++; } assert.ok(told >= 20 && more / told <= 0.2, `${more} of ${told}`);
});
test('the whole history as one plot reads a price and a day back as they were', () => { const days = daysOf(walk(300, 2)), pr = whole(days); assert.ok(Math.abs(pr.p(pr.y(432)) - 432) < 1e-9); assert.ok(Math.abs(pr.t(pr.x(when(77))) - when(77)) < 1); assert.equal(pr.x(days.from + DAY), 4); });

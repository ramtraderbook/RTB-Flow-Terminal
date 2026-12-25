import test from 'node:test';
import assert from 'node:assert/strict';
import { CATCHES, catchOn, pullAt, standing, stoodFor, tallOf, type MacroTarget, type Scene } from '../src/app/macro/magnet.ts';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import { turnsOf } from '../src/app/macro/turns.ts';
import type { Anchor } from '../src/app/draw/model.ts';
import { daysOf, plotOf, when } from './kit-help.mts';

/** Straight legs of growth between corners [day, price], with no ripple, so every turn is where it was put. */
function legs(corners: readonly (readonly [number, number])[]): Days {
  const c: number[] = []; for (let i = 1; i < corners.length; i++) { const [d0, p0] = corners[i - 1]!, [d1, p1] = corners[i]!; for (let d = d0; d < d1; d++) c.push(p0 * (p1 / p0) ** ((d - d0) / (d1 - d0))); } c.push(corners[corners.length - 1]![1]);
  // Each day opens where it closes, or the day after a top would share its high.
  const out = daysOf(c, 0), flat = Float64Array.from(c); return { ...out, o: flat, h: flat, l: flat };
}
const days = legs([[0, 100], [200, 1000], [300, 400], [500, 3000], [560, 2500], [600, 2900], [800, 900], [1000, 5000], [1100, 4000]]), turns = turnsOf(days, 0.02);
const scene = (o: Partial<Scene> = {}, log = true): Scene => { const pr = plotOf(days, log); return { days, turns, pr, bar: t => { const d = Math.floor((t - days.from) / DAY); return d >= 0 && d < days.n ? { a: Math.max(0, d - 15), b: Math.min(days.n - 1, d + 14) } : null; }, cost: null, marks: () => [], from: null, level: false, halvings: false, ...o }; };
const only = (k: keyof typeof CATCHES) => ({ turns: false, cost: false, lines: false, drawings: false, third: false, [k]: true });

test('a turn is caught at its own day and price, and says how long it stood', () => {
  const s = scene(), x = s.pr.x(when(500)), y = s.pr.y(3000), got = catchOn({ x: x + 5, y: y + 6 }, 'weak', false, 'both', null, s, CATCHES)!;
  assert.equal(got.field, 'turn'); assert.equal(got.t, when(500)); assert.equal(got.p, 3000); assert.match(got.title, /^High \$3,000/); assert.equal(got.label, ''); assert.equal(got.day, 500);
  const past = days.h.findIndex((h, i) => i > 500 && h > 3000); assert.deepEqual(stoodFor(days, 500, 'high'), { days: past - 500, still: false }); assert.match(got.more, new RegExp(`stood for ${past - 500} days`));
  const top = stoodFor(days, 1000, 'high'); assert.deepEqual(top, { days: 100, still: true });
});

test('a turn that stands taller on the screen pulls further, and one too small to see does not pull', () => {
  const s = scene(), all = standing(s), tall = all.find(v => v.q.day === 1000)!, small = all.find(v => v.q.day === 560)!; assert.ok(tall.tall > small.tall); assert.ok(pullAt(s.pr, tall.q) > pullAt(s.pr, small.q));
  const reach = 8 * pullAt(s.pr, tall.q), at = { x: tall.x + reach * 0.95, y: tall.y }; assert.ok(reach > 10); assert.equal(catchOn(at, 'weak', false, 'both', null, s, only('turns'))?.key, `turn|1000|high`);
  const far = plotOf(days, true); far.y = p => 300 + (s.pr.y(p) - 300) / 60; assert.ok(tallOf(far, small.q) < 7); assert.ok(!standing({ days, turns, pr: far }).some(v => v.q.day === 560));
});

test('the larger of two turns wins between them, and what is held is let go only further out', () => {
  const s = scene(), a = standing(s).find(v => v.q.day === 500)!, reach = 20 * pullAt(s.pr, a.q);
  const first = catchOn({ x: a.x, y: a.y - reach * 0.9 }, 'strong', false, 'both', null, s, only('turns'))!; assert.equal(first.key, 'turn|500|high');
  const out = { x: a.x, y: a.y - reach * 1.3 }; assert.equal(catchOn(out, 'strong', false, 'both', null, s, only('turns')), null); assert.equal(catchOn(out, 'strong', false, 'both', first, s, only('turns'))?.key, 'turn|500|high'); assert.equal(catchOn({ x: a.x, y: a.y - reach * 1.6 }, 'strong', false, 'both', first, s, only('turns')), null);
});

test('a candle of a month gives each of its prices the day it stood on', () => {
  const s = scene(), t = when(107), p = s.pr.y(days.c[107]!), got = catchOn({ x: s.pr.x(t), y: s.pr.y(days.h[121]!) }, 'weak', false, 'both', null, s, only('cost'))!; assert.ok(p > 0);
  assert.equal(got.field, 'high'); assert.equal(got.t, when(121)); assert.equal(got.p, days.h[121]); assert.equal(got.day, 121);
});

test('a time alone goes to a turn’s day or a halving, and keeps the pointer’s height', () => {
  const s = scene({ halvings: true }), got = catchOn({ x: s.pr.x(when(800)) + 4, y: 20 }, 'strong', false, 't', null, s, CATCHES)!; assert.equal(got.t, when(800));
  const h = Date.UTC(2016, 6, 9), at = catchOn({ x: s.pr.x(h) + 1, y: 333 }, 'weak', false, 't', null, s, { ...CATCHES, turns: false }); if (at) { assert.equal(at.title, 'Halving'); assert.equal(at.y, 333); }
});

test('a line begun at a low is brought onto the way through other lows, and says how many', () => {
  // Lows on one straight line of growth: days 100, 300, 500 and 700.
  const g = (d: number): number => 100 * Math.exp(0.003 * d), own = legs([[0, 150], [100, g(100)], [200, 600], [300, g(300)], [400, 1200], [500, g(500)], [600, 2500], [700, g(700)], [800, 4000], [1000, 3000]]), t2 = turnsOf(own, 0.02), pr = plotOf(own, true);
  const from: Anchor = { t: when(100), p: g(100) }, s: Scene = { ...scene(), days: own, turns: t2, pr, from, bar: () => null }, x = pr.x(when(900)), y = pr.y(g(900)), got = catchOn({ x, y: y + 9 }, 'strong', false, 'both', null, s, only('third'))!;
  assert.ok(got, 'caught'); assert.equal(got.rings.length, 3); assert.equal(got.more, 'Through 3 more lows'); assert.ok(Math.abs(Math.log(got.p / g(900))) < 0.01); assert.ok(Math.abs(pr.x(got.t) - x) < 1e-6);
  // Off every direction there is, nothing holds it.
  assert.equal(catchOn({ x, y: y + 160 }, 'weak', false, 'both', null, s, only('third')), null);
});

test('two drawings’ crossing wins over either of them', () => {
  const s = scene({ marks: () => [{ name: 'A', own: true, points: [], strokes: [{ a: { x: 100, y: 100 }, b: { x: 300, y: 300 } }] }, { name: 'B', own: false, points: [], strokes: [{ a: { x: 100, y: 300 }, b: { x: 300, y: 100 } }] }], bar: () => null });
  const at = catchOn({ x: 204, y: 203 }, 'strong', false, 'both', null, s, { ...only('lines'), drawings: true })!; assert.equal(at.more, 'A meets B'); assert.ok(Math.abs(at.x - 200) < 1e-6 && Math.abs(at.y - 200) < 1e-6);
  const on = catchOn({ x: 140, y: 146 }, 'strong', false, 'both', null, s, only('drawings'))!; assert.equal(on.more, 'On A'); assert.ok(Math.abs(on.y - 140) < 1e-6);
  assert.equal(catchOn({ x: 140, y: 146 }, 'strong', false, 'both', null, s, only('lines')), null);
});

test('whole numbers count for a level alone', () => {
  const y = scene().pr.y(1000) + 3, q = { x: 5, y }, a = catchOn(q, 'weak', false, 'both', null, scene({ level: true, bar: () => null }), only('lines')) as MacroTarget; assert.equal(a.p, 1000); assert.equal(a.more, 'A whole number');
  assert.equal(catchOn(q, 'weak', false, 'both', null, scene({ bar: () => null }), only('lines')), null);
});

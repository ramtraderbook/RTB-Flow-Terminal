import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import { readPrices } from '../src/app/macro/data.ts';
import { COLUMN, PAST_H, PRICE, READ, boxOf, meets, pastOf, plain, roundsOf, spotAt, type Box, type Past, type PastOf } from '../src/app/macro/past.ts';
import { GREAT, tagsOf } from '../src/app/macro/tags.ts';
import { turnsOf } from '../src/app/macro/turns.ts';

/** Bitcoin's days up to one of them, and readings made up for this: the price against its mean of 200 days, that as a change, and one that swings between 0 and 100. */
const all = readPrices(JSON.parse(readFileSync('src/app/public/macro/prices/BTC.json', 'utf8')))!.days, dayOn = (y: number, m = 0, d = 1): number => (Date.UTC(y, m, d) - all.from) / DAY;
const cut = (n: number): Days => ({ ...all, n }), mean = Float64Array.from({ length: all.n }, (_, i) => i < 199 ? NaN : all.c[i]! / (all.c.subarray(i - 199, i + 1).reduce((a, b) => a + b, 0) / 200));
const swing = mean.map(v => 100 * v / (1 + v)), growth = mean.map(v => v * v - 1), hugs = mean.map(v => 1 + Math.log(v) ** 3 / 20), line = mean.map((v, i) => all.c[i]! / v), wide = (text: string): number => text.length * 6;
const of = (read: Float64Array, more: Partial<PastOf> = {}, n = all.n): PastOf => { const days = cut(n), scale = more.scale ?? 'multiple'; return { days, read, day: n - 1, when: 'now', since: 0, tags: tagsOf(turnsOf(days, GREAT), read, n, scale === 'multiple'), marks: [1], scale, say: v => `×${v.toFixed(2)}`, over: [line], upper: ['Price', 'Mean of 200 days'], lower: ['Price ÷ mean of 200 days', 'Price ÷ mean'], ...more }; };
const CASES: [string, PastOf][] = [['a price against its line', of(mean)], ['one between 0 and 100', of(swing, { scale: 'even', marks: [30, 70], say: v => v.toFixed(0) })], ['a growth', of(growth, { scale: 'change', marks: [0], say: v => `${(v * 100).toFixed(0)} %` })], ['one that keeps close to 1', of(hugs, { scale: 'near', steps: [1.1, 0.9, 1.4] })], ['published late', of(mean, { since: dayOn(2018, 5) })], ['published lately', of(swing, { scale: 'even', marks: [30, 70], since: dayOn(2025, 2) })], ['a day of the past', of(mean, { day: dayOn(2021, 3), when: 'Apr 2021' })], ['cut in 2016', of(mean, {}, dayOn(2016))], ['cut in 2022', of(swing, { scale: 'even', marks: [30, 70] }, dayOn(2022, 6))]];
const WIDTHS = [328, 440, 700], each = (look: (s: Past, q: PastOf, name: string) => void): void => { for (const [name, q] of CASES) for (const w of WIDTHS) { const s = pastOf(q, w, wide); assert.ok(s, name); look(s, q, `${name}, ${w} px`); } };
const inside = (b: Box, s: Past): boolean => b.x0 >= 0 && b.x1 <= s.w + 0.01 && b.y0 >= -1 && b.y1 <= PAST_H + 1;

test('every great day stands on its own day, on its price above and on its reading below, both inside their rows', () => {
  each((s, q, name) => {
    assert.equal(s.spots.length, q.tags.length, name);
    for (const o of s.spots) {
      assert.ok(Math.abs(o.x - s.x(o.tag.day)) < 1e-9 && o.x > s.left && o.x < s.right, name); assert.equal(s.dayAt(o.x), o.tag.day, name);
      assert.equal(o.top, s.priceY(o.tag.p)); assert.equal(o.foot, s.readY(o.tag.v)); assert.ok(o.top >= PRICE[0] && o.top <= PRICE[1] && o.foot >= READ[0] && o.foot <= READ[1], `${name}: ${o.top} ${o.foot}`);
      // The hair line starts at the dot, or under the year that hangs from a low.
      assert.ok(o.from === o.top || (o.tag.side === 'low' && o.year !== null && o.from > boxOf(o.year).y1), name);
    }
  });
});
test('a day it had no reading on has no mark, and a picture begins with the first reading', () => {
  const late = mean.map((v, i) => i < dayOn(2018) || (i > dayOn(2021, 9) && i < dayOn(2021, 11)) ? NaN : v), s = pastOf(of(late), 440, wide)!, years = s.spots.map(o => new Date(all.from + o.tag.day * DAY).getUTCFullYear());
  assert.equal(s.first, dayOn(2018)); assert.deepEqual(years, [2018, 2019, 2020, 2022, 2025], 'the high of November 2021 fell into the gap'); assert.equal(pastOf(of(mean.map(() => NaN)), 440, wide), null); assert.equal(pastOf(of(mean, {}, 201), 440, wide), null);
});
test('after a cut nothing of the days behind it is left', () => {
  const n = dayOn(2016), s = pastOf(of(mean, {}, n), 440, wide)!; assert.equal(s.n, n); assert.ok(s.x(n - 1) <= s.right && s.x(n - 1) > s.right - 1); assert.equal(s.dayAt(9999), n - 1);
  assert.ok(s.spots.every(o => o.tag.day < n) && s.axis.every(o => Number(o.text) <= 2016)); assert.ok(s.prices.every(l => l.v < 1300), 'and the scale is that of the prices seen by then');
});
test('the years: each at its own dot, a high’s over it and a low’s under it, once on a side, over nothing else', () => {
  each((s, q, name) => {
    const said = new Set<string>(), named = s.spots.filter(o => o.year); assert.ok(named.length >= Math.min(4, s.spots.length), `${name}: only ${named.length} have a year`);
    for (const o of named) {
      const b = boxOf(o.year!), year = new Date(all.from + o.tag.day * DAY).getUTCFullYear(), key = o.tag.side + year; assert.ok(!said.has(key), `${name}: ${key} twice`); said.add(key);
      assert.ok([String(year), `’${String(year).slice(2)}`].includes(o.year!.text), name); assert.ok(o.tag.side === 'high' ? b.y1 < o.top : b.y0 > o.top, name); assert.ok(o.x >= b.x0 - 1 && o.x <= b.x1 + 1, name); assert.ok(inside(b, s), name);
      for (const other of named) if (other !== o) assert.ok(!meets(b, boxOf(other.year!)), `${name}: ${key} over ${other.year!.text}`);
      for (const other of s.spots) { assert.ok(!meets(b, { x0: other.x - 3, x1: other.x + 3, y0: other.top - 3, y1: other.top + 3 }), `${name}: ${key} over a dot`); if (other !== o && other.top < b.y1) assert.ok(other.x <= b.x0 + 3 || other.x >= b.x1 - 3, `${name}: ${key} across a hair line`); }
      for (let i = Math.max(s.first, s.dayAt(b.x0)); i <= s.dayAt(b.x1); i++) assert.ok(s.priceY(q.days.h[i]!) >= b.y1 || s.priceY(q.days.l[i]!) <= b.y0, `${name}: ${key} over the price`);
    }
  });
});
test('a year steps aside for a line over the price where it can, and stays at its dot where it cannot', () => {
  const n = 1000, c = Float64Array.from({ length: n }, (_, i) => 100 * 4 ** (1 - Math.abs(i - 500) / 500)), days: Days = { ...all, n, o: c, h: c, l: c, c }, tags = [{ day: 500, side: 'high' as const, p: 400, size: 2, v: 5 }], past = (over: Float64Array[]): Past => pastOf(of(c, { days, tags, over }, n), 440, wide)!;
  const free = past([]).spots[0]!; let at = 400; while (past([]).priceY(at) > free.year!.y) at *= 1.001; const from = (day: number): Float64Array => c.map((_, i) => i < day ? NaN : at);
  assert.ok(Math.abs(free.year!.x + free.year!.w / 2 - free.x) < 1e-9); const aside = past([from(515)]); assert.ok(aside.spots[0]!.year!.x + aside.spots[0]!.year!.w <= aside.x(515)); assert.deepEqual(past([from(0)]).spots[0]!.year, free.year);
});
test('the scales: round numbers, the lines its author drew, and room between any two numbers', () => {
  each((s, q, name) => {
    for (const rows of [s.prices, [...s.levels, ...s.marks]]) { const ys = rows.filter(l => l.text).map(l => l.y).sort((a, b) => a - b); ys.forEach((y, i) => { if (i) assert.ok(y - ys[i - 1]! >= 12, `${name}: ${rows.map(l => l.text)}`); }); }
    assert.deepEqual(s.marks.map(l => l.v), q.marks, name); assert.ok(s.levels.length + s.marks.length >= 2, `${name}: a scale needs two numbers`); for (const l of s.levels) assert.ok(s.marks.every(m => Math.abs(m.y - l.y) >= 28), name); for (const l of [...s.prices, ...s.levels, ...s.marks]) assert.ok(wide(l.text) + 6 <= s.left, name);
  });
  const even = pastOf(CASES[1]![1], 440, wide)!, grown = pastOf(CASES[0]![1], 440, wide)!, change = pastOf(CASES[2]![1], 440, wide)!, near = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  near(even.readY(30) - even.readY(40), even.readY(60) - even.readY(70)); near(grown.readY(1) - grown.readY(2), grown.readY(4) - grown.readY(8)); near(change.readY(0) - change.readY(1), change.readY(1) - change.readY(3)); near(grown.priceY(1) - grown.priceY(10), grown.priceY(1000) - grown.priceY(10_000));
  // Close to the author's line a little is a lot, on both sides of it alike.
  const hug = pastOf(CASES[3]![1], 440, wide)!; near(hug.readY(1) - hug.readY(1.01), hug.readY(0.99) - hug.readY(1)); near(hug.readY(1) - hug.readY(1.04), 2 * (hug.readY(1) - hug.readY(1.01)));
  // A number whose own writing calls it nothing says nothing where equal steps are multiples.
  assert.ok(pastOf(of(mean.map(v => v / 1000), { say: v => v.toFixed(2), marks: [] }), 440, wide)!.levels.every(l => l.text !== '0'));
  // Two of an author's lines on top of each other: both are drawn, one is numbered.
  assert.deepEqual(pastOf(of(swing, { scale: 'even', marks: [30, 31, 70] }), 440, wide)!.marks.map(l => l.text), ['×30', '', '×70']); assert.deepEqual(pastOf(of(mean, { steps: [0.3, 0.9, 3], marks: [1] }), 440, wide)!.levels.map(l => l.v), [0.3, 3], 'and of the steps asked for, those with room');
});
test('the wildest readings do not flatten the rest, but no great day is ever cut off', () => {
  const wild = mean.map((v, i) => i % 400 === 0 ? 1e6 : v), calm = pastOf(of(mean), 440, wide)!, s = pastOf(of(wild, { tags: calm.spots.map(o => o.tag) }), 440, wide)!; assert.ok(Math.abs(s.readY(1) - calm.readY(1)) < 25);
  const high = { ...calm.spots.at(-1)!.tag, v: 500 }, far = pastOf(of(mean, { tags: [...calm.spots.slice(0, -1).map(o => o.tag), high] }), 440, wide)!; assert.ok(far.spots.at(-1)!.foot >= READ[0]);
});
test('the two columns hold what was read on the highs and on the lows, side by side, and today’s line runs through both', () => {
  each((s, q, name) => {
    for (const c of s.columns) { const own = s.spots.filter(o => o.tag.side === c.side); assert.equal(c.y0, Math.min(...own.map(o => o.foot)), name); assert.equal(c.y1, Math.max(...own.map(o => o.foot)), name); assert.ok(c.x > s.right && inside(boxOf(c.word), s), name); }
    const [a, b] = s.columns, now = s.now!; assert.ok(a!.x + COLUMN < b!.x, name); assert.ok(!meets(boxOf(a!.word), boxOf(b!.word)), name); assert.equal(now.foot, s.readY(q.read[q.day]!)); assert.equal(now.x, s.x(q.day)); assert.ok(now.read.x > b!.x + COLUMN, name);
    for (const o of [now.word, now.read, now.price]) { assert.ok(inside(boxOf(o), s), `${name}: ${o.text}`); for (const c of s.columns) assert.ok(!meets(boxOf(o), boxOf(c.word)), `${name}: ${o.text} over ${c.word.text}`); } assert.ok(!meets(boxOf(now.word), boxOf(now.read)), name);
    // The one that stands higher is named above: whether that is the highs' is the reading's business.
    const mid = (side: 'high' | 'low'): number => { const own = s.spots.filter(o => o.tag.side === side); return own.reduce((sum, o) => sum + o.foot, 0) / own.length; }, top = s.columns.reduce((p, c) => p.word.y < c.word.y ? p : c); assert.equal(top.side, mid('high') <= mid('low') ? 'high' : 'low', name);
  });
  // Upside down, the lows' column is the upper one; with highs only, it stands alone.
  const turned = pastOf(of(mean.map(v => 1 / v)), 440, wide)!; assert.equal(turned.columns.reduce((p, c) => p.word.y < c.word.y ? p : c).side, 'low'); const one = of(mean), alone = pastOf({ ...one, tags: one.tags.filter(o => o.side === 'high') }, 440, wide)!; assert.deepEqual(alone.columns.map(c => c.side), ['high']); assert.deepEqual(pastOf({ ...one, tags: [] }, 440, wide)!.columns, []);
});
test('the plot is as wide on a day of the past as on the newest, and a day without a reading has no line', () => {
  const on = (day: number, when: string): Past => pastOf(of(mean, { day, when }), 440, wide)!, now = on(all.n - 1, 'now'), then = on(dayOn(2013, 11), 'Dec 2013'); assert.equal(now.right, then.right); assert.equal(now.left, then.left); assert.equal(then.now!.word.text, 'Dec 2013');
  const gap = mean.slice(); gap[all.n - 1] = NaN; assert.equal(pastOf(of(gap), 440, wide)!.now, null); gap[all.n - 1] = 0; assert.equal(pastOf(of(gap), 440, wide)!.now, null, 'a nought has no height where equal steps are multiples');
});
test('the day its rule was published is marked where a word can say so, over no line, no dot and no name', () => {
  for (const [name, q] of CASES) for (const w of WIDTHS) {
    const s = pastOf(q, w, wide)!, o = s.published; if (q.since <= s.first) { assert.equal(o, null, name); continue; } if (!o) continue; const b = boxOf(o.word); assert.equal(o.x, s.x(q.since)); assert.ok(inside(b, s) && !meets(b, boxOf(s.lower)), name); assert.ok(o.word.x > o.x || o.word.x + o.word.w < o.x, name);
    for (const spot of s.spots) assert.ok(!meets(b, { x0: spot.x - 4, x1: spot.x + 4, y0: spot.foot - 4, y1: spot.foot + 4 }), name); for (let i = Math.max(s.first, s.dayAt(b.x0)); i <= s.dayAt(b.x1); i++) { const y = s.readY(q.read[i]!); assert.ok(y >= b.y1 || y <= b.y0, `${name}, ${w} px: over the reading`); }
  }
  assert.ok(pastOf(CASES[4]![1], 440, wide)!.published); assert.equal(pastOf(of(mean, { since: -1 }), 440, wide)!.published, null, 'no date is known: nothing is marked');
});
test('the rows are named inside the picture: a line without room for its name goes unnamed, the lower row takes its short name', () => {
  each((s, _q, name) => { for (const o of [...s.upper, s.lower]) assert.ok(inside(boxOf(o), s), `${name}: ${o.text}`); assert.equal(s.upper[0]!.text, 'Price'); s.upper.forEach((o, i) => { if (i) assert.ok(o.x > s.upper[i - 1]!.x + s.upper[i - 1]!.w + 12); }); });
  assert.equal(pastOf(of(mean, { lower: ['A name far too long for a picture as narrow as this one', 'Short'] }), 328, wide)!.lower.text, 'Short');
});
test('round numbers stand apart, and are written without the noughts that say nothing', () => {
  assert.deepEqual(roundsOf(0, 9.2, 130, false, 32), [0, 5]); assert.deepEqual(roundsOf(0, 100, 130, false, 30), [0, 50, 100]); assert.deepEqual(roundsOf(0.3, 40, 130, true, 26), [0.3, 1, 3, 10, 30]);
  for (const [lo, hi, multiple] of [[0.05, 130_000, true], [0.2, 13, true], [1.1, 1.9, true], [-0.6, 9, false], [0.0004, 0.0011, false]] as const) { const v = roundsOf(lo, hi, 130, multiple, 26), log = multiple && hi / lo > 3, y = (n: number): number => (log ? Math.log(n / lo) / Math.log(hi / lo) : (n - lo) / (hi - lo)) * 130; assert.ok(v.length > 0 && v.every(n => n >= lo - 1e-9 && n <= hi + 1e-9), `${lo} to ${hi}: ${v}`); v.forEach((n, i) => { if (i) assert.ok(y(n) - y(v[i - 1]!) >= 25.9, `${lo} to ${hi}: ${v}`); }); }
  assert.deepEqual([roundsOf(5, 5, 100, false, 20), roundsOf(-1, 5, 100, true, 20)], [[], []]); assert.deepEqual(['7.00', '×1.50', '10', '0.300 %', '$1,000', '+100 %', '2.0e-5'].map(plain), ['7', '×1.5', '10', '0.3 %', '$1,000', '+100 %', '2e-5']);
});
test('a great day is found by its dot on either row and by its mark in the column, and only near them', () => {
  const s = pastOf(of(mean), 440, wide)!, o = s.spots.at(-1)!, c = s.columns.find(q => q.side === o.tag.side)!; assert.equal(spotAt(s, o.x + 3, o.top - 4, 11), o); assert.equal(spotAt(s, o.x - 2, o.foot + 5, 11), o); assert.equal(spotAt(s, c.x + 4, o.foot, 11)!.foot, o.foot); assert.equal(spotAt(s, o.x + 20, (o.top + o.foot) / 2, 11), null);
});

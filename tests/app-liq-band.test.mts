import test from 'node:test';
import assert from 'node:assert/strict';
import { along, between, bigOnes, compareWords, crossed, curve, metBy, shareOfEveryone, walkSide, walksOf, within, columnName, fewWords, largestOne, MAX_STEPS, pctText, popupWidth, restFact, STEP_PCTS, stepAmounts, stepEdges, stepFact, stepSize, tableCols, type BandColumn, type Fact } from '../src/app/liq-band/model.ts';
import { onTheWay, type LiqLevels, type LiqStanding, type Taken } from '../src/app/liq-levels.ts';

/** Bins of 10: longs under 100, shorts over it. */
const standing = (): LiqStanding => {
  const k = Int32Array.from([7, 8, 9, 10, 11, 12]), longs = [30, 20, 10, 0, 0, 0], shorts = [0, 0, 0, 5, 15, 40], sum = (a: number[]): Float64Array => { const out = new Float64Array(a.length + 1); a.forEach((v, i) => { out[i + 1] = out[i]! + v; }); return out; };
  return { k, step: 10, long: sum(longs), short: sum(shorts) };
};
const col = (kind: BandColumn['kind'], group: BandColumn['group']): BandColumn => ({ key: `${kind}|${group}`, kind, group });

test('a selection is walked from the side the price comes from, and both ways where the price is inside it', () => {
  assert.deepEqual(walksOf(110, 130, 100), [{ way: 'up', near: 110, far: 130 }]);
  assert.deepEqual(walksOf(70, 90, 100), [{ way: 'down', near: 90, far: 70 }]);
  assert.deepEqual(walksOf(90, 120, 100), [{ way: 'up', near: 100, far: 120 }, { way: 'down', near: 100, far: 90 }]);
  assert.deepEqual(walksOf(90, 90, 100), []);
  assert.deepEqual(walksOf(90, 95, Number.NaN), []);
});

test('what a walk meets is the column\'s own sum, less what stands before the selection', () => {
  const s = standing(), up = walksOf(110, 130, 100)[0]!, down = walksOf(70, 90, 100)[0]!;
  assert.equal(metBy(s, up, 130), 55); assert.equal(metBy(s, up, 110), 0); assert.equal(metBy(s, up, 115), 7.5);
  assert.equal(metBy(s, up, 500), 55, 'cut to the selection');
  assert.equal(metBy(s, down, 70), 50); assert.equal(metBy(s, down, 90), 0);
  assert.equal(between(s, 'up', 100, 110) + metBy(s, up, 130), onTheWay(s, 100, 130)!.usd);
  assert.equal(between(s, 'down', 100, 90) + metBy(s, down, 70), onTheWay(s, 100, 70)!.usd);
});

test('a running sum begins at nothing, never falls and ends at the total', () => {
  const s = standing();
  for (const w of [...walksOf(70, 130, 100), ...walksOf(110, 130, 100)]) {
    const c = curve(s, w, 40);
    assert.equal(c[0], 0); assert.equal(c[40], metBy(s, w, w.far));
    for (let i = 1; i <= 40; i++) assert.ok(c[i]! >= c[i - 1]!);
  }
  const w = walksOf(70, 90, 100)[0]!;
  assert.equal(along(w, 0), 90); assert.equal(along(w, 1), 70); assert.equal(within(w, 60), 70);
});

test('each walk takes the colour of what its orders do', () => {
  assert.equal(walkSide('liq', 'up'), 'buy'); assert.equal(walkSide('liq', 'down'), 'sell');
  assert.equal(walkSide('stops', 'up'), 'buy'); assert.equal(walkSide('takes', 'up'), 'sell');
  assert.equal(walkSide('book', 'up'), 'sell'); assert.equal(walkSide('book', 'down'), 'buy');
});

test('columns are named by what they differ in and compared only where it is true', () => {
  const all = col('liq', 'all'), plus = col('liq', 'profitable'), minus = col('liq', 'losing'), stops = col('stops', 'all');
  assert.equal(columnName(all, [all, plus]), 'Everyone'); assert.equal(columnName(all, [all, stops]), 'Liquidations'); assert.equal(columnName(all, [all, plus, stops]), 'Everyone · Liquidations');
  const total = (column: BandColumn, name: string, value: number): { column: BandColumn; name: string; value: number } => ({ column, name, value });
  const both = [total(all, 'Everyone', 100), total(plus, '+PnL', 70)];
  assert.equal(compareWords(both), ''); assert.equal(shareOfEveryone(both[1]!, both), 70); assert.equal(shareOfEveryone(both[0]!, both), null); assert.equal(shareOfEveryone(total(stops, 'Stops', 5), both), null);
  assert.equal(compareWords([total(plus, '+PnL', 50), total(minus, '−PnL', 100)]), '−PnL: 2.00× as much as +PnL');
  assert.equal(compareWords([total(plus, '+PnL', 100), total(minus, '−PnL', 100)]), 'About even');
  assert.equal(compareWords([total(col('both', 'all'), 'Liq + stops', 100), total(all, 'Liquidations', 60)]), '', 'the same levels twice');
  assert.equal(compareWords([total(plus, '+PnL', 50), total(stops, 'Stops', 60)]), '');
  assert.equal(compareWords([total(all, 'Everyone', 100)]), '');
});

test('a drag takes every column it crosses, once', () => {
  const r = [{ key: 'a', x0: 0, x1: 10 }, { key: 'b', x0: 12, x1: 22 }, { key: 'a', x0: 30, x1: 60 }];
  assert.deepEqual(crossed(r, 5, 5).map(x => x.x0), [0]);
  assert.deepEqual(crossed(r, 40, 5).map(x => x.key), ['a', 'b']);
});

test('the few largest positions of a walk: each bin\'s largest, whole bins price has not begun to take, nearest first, at least', () => {
  const k = Int32Array.from([10, 11, 12, 13]), n = k.length, s = { k, step: 10, long: new Float64Array(n + 1), short: Float64Array.from([0, 50, 150, 190, 250]) };
  const taken = (): Taken => ({ first: new Float64Array(n).fill(NaN), gone: new Float64Array(n).fill(NaN), frac: new Float64Array(n) });
  const z = (): Float64Array => new Float64Array(n), levels = { k, step: 10, longIso: z(), longCross: z(), shortIso: z(), shortCross: z(), longWallets: new Uint32Array(n), shortWallets: Uint32Array.from([4, 6, 2, 8]), longTop: z(), shortTop: Float64Array.from([20, 80, 30, 25]) } as unknown as LiqLevels;
  const w = walksOf(100, 140, 95)[0]!, big = bigOnes(levels, null, levels, s, w)!;
  assert.deepEqual(big.ones.map(o => o.usd), [80, 30, 25]); assert.equal(big.count, 20); assert.equal(big.share, 54);
  // A bin the selection cuts or price has begun to take names none of its own, and neither does one whose largest is not known.
  assert.deepEqual(bigOnes(levels, null, levels, s, walksOf(100, 115, 95)[0]!)!.ones.map(o => o.usd), [20]);
  const t = { long: taken(), short: taken() }; t.short.frac[1] = 0.5; levels.shortTop[2] = NaN;
  assert.deepEqual(bigOnes(levels, t, levels, s, w)!.ones.map(o => o.usd), [20, 25]);
  assert.equal(bigOnes(levels, null, levels, s, walksOf(60, 90, 95)[0]!), null, 'nothing below');
});

test('steps are round distances from the price, keep the selection\'s edges, and fold a sliver into its neighbour', () => {
  const up = walksOf(102, 109, 100)[0]!;
  assert.deepEqual(stepEdges(up, 100, 2).map(v => +v.at.toFixed(6)), [102, 104, 106, 108, 109], 'the 108 to 109 piece is half a step: it stays');
  assert.deepEqual(stepEdges(walksOf(102, 108.5, 100)[0]!, 100, 2).map(v => +v.at.toFixed(6)), [102, 104, 106, 108.5], 'a quarter of a step joins the one before');
  assert.deepEqual(stepEdges(walksOf(101.2, 105, 100)[0]!, 100, 1).map(v => +v.at.toFixed(6)), [101.2, 102, 103, 104, 105]);
  const down = walksOf(94, 99, 100)[0]!;
  assert.deepEqual(stepEdges(down, 100, 1).map(v => +v.at.toFixed(6)), [99, 98, 97, 96, 95, 94]);
  const [u, d] = walksOf(97, 103, 100);
  assert.deepEqual(stepEdges(u!, 100, 1).map(v => +v.at.toFixed(6)), [100, 101, 102, 103]);
  assert.deepEqual(stepEdges(d!, 100, 1).map(v => +v.at.toFixed(6)), [100, 99, 98, 97]);
});

test('the step size gives a handful of steps over every walk at any width, never inside a bin', () => {
  const count = (walks: ReturnType<typeof walksOf>, size: number): number => walks.reduce((n, w) => n + stepEdges(w, 50_000, size).length - 1, 0);
  for (const [lo, hi] of [[50_100, 50_200], [50_500, 52_000], [51_000, 56_000], [54_000, 55_000], [49_000, 51_000], [45_000, 55_000], [20_000, 90_000]] as const) {
    const walks = walksOf(lo, hi, 50_000), size = stepSize(walks, 50_000, 10), n = count(walks, size);
    assert.ok(n >= 1 && n <= MAX_STEPS, `${lo}-${hi}: ${n} steps of ${size}%`);
    assert.ok(size * 500 >= 20, `${lo}-${hi}: a step of ${size}% is at least two $10 bins`);
    if (size !== STEP_PCTS[0]) assert.ok(count(walks, STEP_PCTS[STEP_PCTS.indexOf(size) - 1]!) > MAX_STEPS || STEP_PCTS[STEP_PCTS.indexOf(size) - 1]! * 500 < 20, `${lo}-${hi}: the smallest size that fits`);
  }
  assert.equal(stepSize(walksOf(51_000, 54_000, 50_000), 50_000, 10), 1, 'six percent wide: one percent steps');
  assert.equal(count(walksOf(50_000, 50_010, 49_990), stepSize(walksOf(50_000, 50_010, 49_990), 49_990, 10)), 1, 'one bin is one step');
});

test('the steps add up to the walk, and their running sum is what the walk met there', () => {
  const s = standing();
  for (const w of [...walksOf(70, 130, 100), ...walksOf(104, 128, 100), ...walksOf(72, 96, 100)]) {
    const edges = stepEdges(w, 100, 5), { at, upTo } = stepAmounts(s, w, edges);
    assert.equal(at.length, edges.length - 1);
    assert.ok(Math.abs(at.reduce((a, b) => a + b, 0) - metBy(s, w, w.far)) < 1e-9);
    at.forEach((_, i) => assert.ok(Math.abs(upTo[i]! - at.slice(0, i + 1).reduce((a, b) => a + b, 0)) < 1e-9));
    assert.equal(upTo[upTo.length - 1], metBy(s, w, w.far));
  }
});

test('inner step edges lie on the bins, named by the round distance they stand for', () => {
  const up = walksOf(49_657, 52_000, 49_657)[0]!, edges = stepEdges(up, 49_657, 1, 10);
  assert.deepEqual(edges.map(e => e.at), [49_657, 50_150, 50_650, 51_150, 51_640, 52_000]);
  assert.deepEqual(edges.slice(1, -1).map(e => e.pct), [1, 2, 3, 4]);
  assert.equal(pctText(edges[1]!.pct), '+1%');
  assert.equal(pctText(-0.25), '−0.25%');
  assert.equal(pctText(0), '0%');
  assert.equal(pctText(100 * (52_000 - 49_657) / 49_657), '+4.72%');
  const down = stepEdges(walksOf(47_000, 49_657, 49_657)[0]!, 49_657, 2, 10);
  assert.deepEqual(down.map(e => e.at), [49_657, 48_660, 47_670, 47_000]);
  for (const w of walksOf(48_000, 51_000, 49_657)) for (const e of stepEdges(w, 49_657, 0.5, 10).slice(1, -1)) assert.equal(e.at % 10, 0, 'on a bin edge');
});

test("the table counts each group's take profits once, from its own column where there is one", () => {
  const col = (kind: BandColumn['kind'], group: BandColumn['group'], takes = false) => ({ key: `${kind}|${group}`, column: { key: `${kind}|${group}`, kind, group }, takes });
  assert.deepEqual(tableCols([col('both', 'all', true)]).map(c => [c.kind, c.group, c.source]), [['both', 'all', 'both|all'], ['takes', 'all', 'both|all']]);
  assert.deepEqual(tableCols([col('both', 'all', true), col('takes', 'all')]).map(c => [c.kind, c.source]), [['both', 'both|all'], ['takes', 'takes|all']], "the gathered take-profit column, not the curve's, and once");
  assert.deepEqual(tableCols([col('liq', 'all', true), col('stops', 'all', true)]).map(c => c.kind), ['liq', 'stops', 'takes'], 'two kinds of one group: one take-profit column');
  assert.deepEqual(tableCols([col('both', 'all', true), col('both', 'profitable'), col('both', 'losing')]).map(c => [c.kind, c.group]),
    [['both', 'all'], ['takes', 'all'], ['both', 'profitable'], ['both', 'losing']], 'a split draws take profits beside its first column only');
  assert.deepEqual(tableCols([col('both', 'all', true), col('both', 'profitable', true), col('both', 'losing', true)]).filter(c => c.kind === 'takes').map(c => c.group), ['all', 'profitable', 'losing']);
  assert.deepEqual(tableCols([{ key: 'book', column: { key: 'book', kind: 'book', group: null }, takes: true }]).map(c => c.kind), ['book'], 'the book has none');
});

test('a step says the strongest of what its figures do not', () => {
  const fmt = (v: number): string => String(v), at = (v: number): string => `@${v}`;
  const one = (usd: number) => ({ lo: 100, hi: 110, usd, said: usd });
  const base = { kind: 'both' as const, forced: { usd: 100, said: 100 }, takes: { usd: 20, said: 20 }, parts: { liq: 50, stops: 50 }, largest: one(10) };
  assert.equal(stepFact({ ...base, takes: { usd: 120, said: 120 } }, fmt, at)!.rank, 1);
  assert.match(stepFact({ ...base, takes: { usd: 120, said: 120 } }, fmt, at)!.text, /120.*100/);
  assert.equal(stepFact({ ...base, largest: one(60) }, fmt, at)!.rank, 2);
  assert.match(stepFact({ ...base, largest: one(60) }, fmt, at)!.text, /60%.*@100/);
  assert.match(stepFact({ ...base, largest: one(60) }, fmt, at)!.text, /of this step's liquidations and stops/, 'the share names its whole');
  assert.match(stepFact({ ...base, kind: 'liq', parts: null, largest: one(60) }, fmt, at)!.text, /of this step's liquidations:/);
  assert.equal(stepFact({ ...base, parts: { liq: 20, stops: 80 } }, fmt, at)!.rank, 3);
  assert.match(stepFact({ ...base, parts: { liq: 20, stops: 80 } }, fmt, at)!.text, /Stops are 80%/);
  assert.equal(stepFact(base, fmt, at)!.rank, 4, 'an even split is said only for the step');
  assert.match(stepFact({ ...base, forced: { usd: 0, said: 0 }, takes: { usd: 5, said: 5 }, largest: null, parts: null }, fmt, at)!.text, /More take profits/, 'take profits where nothing is forced');
  assert.equal(stepFact({ ...base, kind: 'liq', parts: null, largest: one(10) }, fmt, at), null, 'nothing beyond the figures');
  assert.equal(stepFact({ ...base, kind: 'liq', parts: null, largest: one(30) }, fmt, at)!.rank, 4);
  assert.equal(stepFact({ ...base, forced: { usd: 0, said: 0 }, takes: null, largest: null }, fmt, at), null, 'an empty step');
  assert.equal(stepFact({ ...base, kind: 'book' }, fmt, at), null, 'the book has no positions');
  assert.equal(stepFact({ ...base, takes: null, largest: one(60) }, fmt, at)!.rank, 2, 'take profits not held: no comparison');
  const f = (rank: Fact['rank'], size: number): Fact => ({ rank, text: '', size });
  assert.deepEqual(restFact([['a', f(3, 50)], ['b', f(2, 10)], ['c', f(2, 30)], ['d', f(4, 99)], ['e', null]])?.[0], 'c');
  assert.equal(restFact([['a', f(4, 1)], ['b', null]]), null, 'only ranks 1 to 3 are said at rest');
  assert.equal(restFact([['a', f(1, 2)], ['b', f(3, 40)]], 10)?.[0], 'b', 'a strong fact about a step under the floor is not said');
  assert.equal(restFact([['a', f(1, 2)]], 10), null);
});

test('a stretch of a few positions names them and the largest', () => {
  const fmt = (v: number): string => String(v), at = (v: number): string => `@${v}`;
  const k = Int32Array.from([10, 11, 12, 13]), n = k.length, z = (): Float64Array => new Float64Array(n);
  const levels = { k, step: 10, longIso: z(), longCross: z(), shortIso: z(), shortCross: z(), longWallets: new Uint32Array(n), shortWallets: Uint32Array.from([1, 0, 2, 8]), longTop: z(), shortTop: Float64Array.from([20, 0, 30, 25]) } as unknown as LiqLevels;
  assert.deepEqual(largestOne(levels, null, levels, walksOf(100, 130, 95)[0]!), { one: { lo: 120, hi: 130, usd: 30, said: 30 }, count: 3 });
  assert.deepEqual(largestOne(levels, null, levels, walksOf(105, 130, 95)[0]!).one?.usd, 30, 'a bin the selection cuts is counted, its largest not named');
  assert.equal(largestOne(levels, null, levels, walksOf(105, 130, 95)[0]!).count, 3);
  assert.deepEqual(largestOne(levels, null, levels, walksOf(60, 90, 95)[0]!), { one: null, count: 0 });
  assert.equal(fewWords('liq', 0, null, 0, fmt, at), null);
  assert.equal(fewWords('liq', 4, null, 10, fmt, at), null, 'more than three: the concentration line says them');
  assert.equal(fewWords('liq', 1, { lo: 100, hi: 110, usd: 7, said: 7 }, 7, fmt, at), 'One position here: 7 at @100');
  assert.equal(fewWords('liq', 2, { lo: 100, hi: 110, usd: 7, said: 7 }, 10, fmt, at), '2 positions here; the largest holds 70%: 7 at @100');
  assert.equal(fewWords('stops', 2, null, 10, fmt, at), '2 orders here');
  assert.equal(fewWords('book', 2, null, 10, fmt, at), null);
});

test('the pop-up width grows with the table columns and fits beside the selection when room allows', () => {
  assert.equal(popupWidth(2, 1), 372);
  assert.equal(popupWidth(4, 1), 372);
  assert.ok(popupWidth(9, 3) >= 560, '9 columns across 3 groups');
  assert.ok(popupWidth(12, 3) >= 710, '12 columns across 3 groups (Liq+stops, Liq, Stops, TP)');
  assert.equal(popupWidth(12, 3, 620), 620, 'capped to room beside the selection when wide enough');
  assert.equal(popupWidth(12, 3, 420), 420, 'fits beside the selection with horizontal scroll when side room is 420px');
  assert.ok(popupWidth(12, 3, 300) >= 710, 'narrow side below floor does not crush a wide table');
});

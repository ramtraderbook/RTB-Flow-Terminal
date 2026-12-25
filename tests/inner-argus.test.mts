// Argus on the page (src/app/inner/argus-state.ts): what its list means at a moment. Every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { argusNow, countFor, counts, endOf, formOf, JOINED_W, joinMarks, knownAt, leftOf, MARK_W, markNear, nextMinute, OVERDUE_MS, sameList, ServiceClock } from '../src/app/inner/argus-state.ts';
import type { ArgusFile, ArgusKind, ArgusWarning } from '../src/app/inner/files.ts';

const MIN = 60_000, HOUR = 60 * MIN, T = Date.UTC(2026, 11, 22, 14);
const warning = (t: number, kind: ArgusKind = 'bigger', came: boolean | null = true, more: Partial<ArgusWarning> = {}): ArgusWarning => ({ t, kind, before: 0.4, after: came === null ? null : came ? 1.1 : 0.3, open: 50_000, high: 50_600, low: 49_800, came, ...more });
const file = (warnings: ArgusWarning[], checked = T): ArgusFile => ({ since: warnings[0]?.t ?? T, checked, warnings });

test('a warning has 60 minutes at its start, one in its last minute and none after its hour', () => {
  const f = file([warning(T, 'bigger', null)]), left = (at: number): number => argusNow(f, at).left;
  assert.deepEqual([T, T + 1, T + MIN, T + 18 * MIN, T + HOUR - MIN, T + HOUR - 1].map(left), [60, 60, 59, 42, 1, 1]);
  assert.deepEqual([T - 1, T + HOUR, T + 5 * HOUR].map(at => argusNow(f, at).running.length), [0, 0, 0]); assert.equal(left(T + HOUR), 0);
  assert.equal(argusNow(f, T).until, T + HOUR);
});
test('the minutes change just when a minute of the warning is over', () => {
  const f = file([warning(T + 20_000)]), at = T + 5 * MIN, now = argusNow(f, at); assert.equal(now.left, 56);
  const wait = nextMinute(now, at); assert.equal(wait, 20_000); assert.equal(argusNow(f, at + wait - 1).left, 56); assert.equal(argusNow(f, at + wait).left, 55);
  const last = T + 20_000 + HOUR - 500, end = argusNow(f, last); assert.equal(end.left, 1); assert.equal(nextMinute(end, last), 500); assert.equal(argusNow(f, last + 500).left, 0);
});
test('of two that overlap the clock runs for the one that ends last, and both are named', () => {
  const f = file([warning(T, 'wakes', null), warning(T + 25 * MIN, 'storm', null)]), now = argusNow(f, T + 30 * MIN);
  assert.deepEqual(now.running.map(w => w.kind), ['storm', 'wakes']); assert.equal(now.left, 55); assert.equal(now.until, T + 85 * MIN);
  assert.deepEqual(argusNow(f, T + 61 * MIN).running.map(w => w.kind), ['storm']);
});
test('it is overdue when it has not looked for twenty minutes, and a running warning counts on', () => {
  const f = file([warning(T, 'bigger', null)], T); assert.equal(argusNow(f, T + OVERDUE_MS).overdue, false);
  const late = argusNow(f, T + OVERDUE_MS + 1); assert.equal(late.overdue, true); assert.equal(late.left, 40); assert.equal(late.running.length, 1);
});

test('a clock that is wrong shows no warning that is over and none with more than its hour left', () => {
  let wall = T, steady = 5_000; const clock = new ServiceClock(() => wall, () => steady);
  // Forty minutes behind: the list was looked at at T, so it is at least that late, and the time goes on from there.
  wall = T - 40 * MIN; clock.told(T, 0); assert.equal(clock.now(), T); steady += 3 * MIN; wall += 3 * MIN; assert.equal(clock.now(), T + 3 * MIN);
  // Argus has not looked again: the same file, asked for later, does not hold the time back.
  clock.told(T, 0); assert.equal(clock.now(), T + 3 * MIN); steady += 90 * MIN; assert.equal(argusNow(file([warning(T, 'bigger', null)]), clock.now()).running.length, 0, 'over, whatever the clock on the wall says');
  // Set right in between: its own time counts again.
  wall = T + 100 * MIN; assert.equal(clock.now(), T + 100 * MIN);
  // Two hours ahead, as the pass knows: taken off.
  const ahead = new ServiceClock(() => T + 2 * HOUR + 10 * MIN, () => 0); ahead.told(T + 9 * MIN, -2 * HOUR); assert.equal(ahead.now(), T + 10 * MIN);
});

test('a moment of the past sees no later warning, nor how an hour ended that was not over', () => {
  const f = file([warning(T), warning(T + 2 * HOUR, 'wakes', false), warning(T + 5 * HOUR, 'storm')], T + 9 * HOUR);
  const at = (t: number): [number, boolean | null, number | null][] => knownAt(f, t).list.map(w => [w.t, w.came, w.after]);
  assert.deepEqual(at(T - 1), []); assert.deepEqual(at(T + 30 * MIN), [[T, null, null]]); assert.deepEqual(at(T + HOUR), [[T, true, 1.1]]);
  assert.deepEqual(at(T + 2 * HOUR + 1), [[T, true, 1.1], [T + 2 * HOUR, null, null]]); assert.equal(knownAt(f, T + 9 * HOUR).list.length, 3); assert.equal(f.warnings[1]!.came, false, 'the file itself is as it came');
});
test('the same list holds between the moments that change it', () => {
  const f = file([warning(T), warning(T + 40 * MIN, 'wakes', false), warning(T + 5 * HOUR)]), span = (t: number): [number, number] => { const k = knownAt(f, t); return [k.from, k.until]; };
  assert.deepEqual(span(T - HOUR), [-Infinity, T]); assert.deepEqual(span(T + 10 * MIN), [T, T + 40 * MIN]); assert.deepEqual(span(T + 50 * MIN), [T + 40 * MIN, T + HOUR]);
  assert.deepEqual(span(T + 70 * MIN), [T + HOUR, T + 100 * MIN]); assert.deepEqual(span(T + 3 * HOUR), [T + 100 * MIN, T + 5 * HOUR]); assert.deepEqual(span(T + 9 * HOUR), [T + 6 * HOUR, Infinity]);
  for (let t = T - HOUR; t < T + 7 * HOUR; t += 7 * MIN) { const k = knownAt(f, t); assert.ok(k.from <= t && t < k.until); for (const other of [k.from, k.until - 1]) if (Number.isFinite(other)) assert.deepEqual(knownAt(f, other).list, k.list); }
});

test('how a warning ended is said only when its hour is over', () => {
  assert.equal(endOf(warning(T), T + 59 * MIN), 'runs'); assert.equal(endOf(warning(T), T + HOUR), 'came'); assert.equal(endOf(warning(T, 'storm', false), T + HOUR), 'not');
  // Just over, and what it brought has not come yet; half an hour later, or with a size and no verdict, it is not known.
  assert.equal(endOf(warning(T, 'storm', null), T + HOUR), 'soon'); assert.equal(endOf(warning(T, 'storm', null), T + 90 * MIN), 'open'); assert.equal(endOf(warning(T, 'storm', null, { after: 0.8 }), T + HOUR), 'open');
  assert.deepEqual([T, T + 18 * MIN, T + HOUR - 1, T + HOUR, T + 9 * HOUR].map(at => leftOf(warning(T), at)), [60, 42, 1, 0, 0]);
  assert.deepEqual([[true], [false], [null], [true, true], [false, false], [true, false], [true, null]].map(set => formOf(set.map(came => warning(T, 'bigger', came)))), ['full', 'hollow', 'half', 'full', 'hollow', 'half', 'half']);
});
test('a warning whose first figures are still missing runs like any other', () => {
  const bare = warning(T, 'wakes', null, { before: null, open: null, high: null, low: null }), f = file([warning(T - 5 * HOUR), bare]);
  assert.equal(argusNow(f, T + MIN).left, 59); assert.equal(endOf(bare, T + MIN), 'runs'); assert.equal(knownAt(f, T + MIN).list.length, 2); assert.equal(joinMarks(f.warnings, MIN).length, 2);
});
test('the count: of the last thirty, of one kind from ten on, nothing under five', () => {
  const run = (n: number, kind: ArgusKind, came: (i: number) => boolean | null): ArgusWarning[] => Array.from({ length: n }, (_, i) => warning(T + i * 2 * HOUR, kind, came(i)));
  assert.equal(countFor(run(4, 'bigger', () => true), 'bigger'), null); assert.deepEqual(counts(run(4, 'bigger', () => true)), []);
  assert.deepEqual(countFor(run(6, 'bigger', i => i % 2 === 0), 'bigger'), { n: 6, came: 3, kind: null });
  // One whose end is not known is not counted: five of seven are left, and four of six would be too few.
  assert.deepEqual(countFor(run(7, 'wakes', i => i > 4 ? null : i > 1), 'wakes'), { n: 5, came: 3, kind: null }); assert.equal(countFor(run(6, 'wakes', i => i > 3 ? null : true), 'wakes'), null);
  assert.deepEqual(countFor(run(10, 'storm', i => i < 4), 'storm'), { n: 10, came: 4, kind: 'storm' }); assert.deepEqual(countFor(run(10, 'storm', i => i < 4), 'bigger'), { n: 10, came: 4, kind: null });
  const many = [...run(20, 'bigger', () => false), ...run(25, 'bigger', () => true)]; assert.deepEqual(countFor(many, 'bigger'), { n: 30, came: 25, kind: 'bigger' }, 'the oldest fifteen are not looked at');
  const mixed = [...run(12, 'bigger', () => true), ...run(3, 'storm', () => false)]; assert.deepEqual(counts(mixed), [{ n: 15, came: 12, kind: null }, { n: 12, came: 12, kind: 'bigger' }]);
  // The kinds are counted among the same thirty, so that together they are no more than all.
  const long = Array.from({ length: 60 }, (_, i) => warning(T + i * 2 * HOUR, i % 2 ? 'bigger' : 'wakes', i % 3 === 0)), [all, ...kinds] = counts(long); assert.deepEqual([all!.n, ...kinds.map(c => c.n)], [30, 15, 15]); assert.equal(kinds.reduce((n, c) => n + c.came, 0), all!.came);
});

test('marks that would stand closer than eight pixels are one, and no two ever touch', () => {
  const list = [0, 3, 5, 30, 31, 90].map((m, i) => warning(T + m * MIN, 'bigger', i !== 1)), at = (minutes: number): [number, number][] => joinMarks(list, minutes * MIN).map(m => [m.from, m.to]);
  assert.deepEqual(at(0.1), [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]); assert.deepEqual(at(1), [[0, 2], [3, 4], [5, 5]]); assert.deepEqual(at(24 * 60), [[0, 5]]); assert.deepEqual(joinMarks([], 1), []);
  const one = joinMarks(list, MIN); assert.ok(Math.abs(one[0]!.t - (T + 8 / 3 * MIN)) < 1); assert.deepEqual(one.map(m => m.form), ['half', 'full', 'full']);
  // Seven pixels apart they are one, eight apart two.
  const two = (minutes: number): number => joinMarks([warning(T), warning(T + minutes * MIN)], MIN).length; assert.equal(two(7), 1); assert.equal(two(8), 2);
  const many = Array.from({ length: 300 }, (_, i) => warning(T + i * i * 7 * MIN % (90 * 24 * HOUR))).sort((a, b) => a.t - b.t), wide = (m: { from: number; to: number }): number => m.to > m.from ? JOINED_W : MARK_W;
  for (const minutes of [0.2, 1, 5, 20, 90, 400]) {
    const marks = joinMarks(many, minutes * MIN); for (let i = 1; i < marks.length; i++) assert.ok((marks[i]!.t - marks[i - 1]!.t) / (minutes * MIN) - (wide(marks[i]!) + wide(marks[i - 1]!)) / 2 >= 1 - 1e-6);
    assert.equal(marks.reduce((n, m) => n + m.to - m.from + 1, 0), many.length); assert.deepEqual(marks.slice(1).map(m => m.from), marks.slice(0, -1).map(m => m.to + 1), 'every one is in a mark, once');
  }
});
test('a file read again that says the same leaves the list as it was, and one that fills in a figure does not', () => {
  const now = [warning(T - 5 * HOUR), warning(T, 'wakes', null, { before: null, open: null, high: null, low: null })]; assert.equal(sameList(now, now.map(w => ({ ...w }))), true);
  assert.equal(sameList(now, [now[0]!, { ...now[1]!, before: 0.2 }]), false); assert.equal(sameList(now, [now[0]!, { ...now[1]!, came: true, after: 0.9 }]), false); assert.equal(sameList(now, now.slice(1)), false);
});
test('a mark is filled where the warning came true, hollow where it did not, half where that is not known', () => {
  assert.deepEqual([true, false, null].map(came => joinMarks([warning(T, 'wakes', came)], MIN)[0]!.form), ['full', 'hollow', 'half']);
});
test('the mark nearest to the pointer answers, and none beyond its reach', () => {
  const marks = joinMarks([warning(T), warning(T + 10 * MIN), warning(T + 40 * MIN)], MIN), xOf = (t: number): number => (t - T) / MIN;
  assert.equal(markNear(marks, xOf, 4, 6)!.from, 0); assert.equal(markNear(marks, xOf, 6, 6)!.from, 1); assert.equal(markNear(marks, xOf, 25, 6), null); assert.equal(markNear(marks, xOf, 25, 22)!.from, 2, 'a finger reaches further');
});

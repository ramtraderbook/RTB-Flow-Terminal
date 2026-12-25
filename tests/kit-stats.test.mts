import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, daysUntil, type Days } from '../src/app/macro/candles.ts';
import { turnsOf, type Turn } from '../src/app/macro/turns.ts';
import { narrowest, nearOf, oftenOf, random, regression, shareWithin, touchesOf, zigzag } from '../src/app/draw/kit/stats.ts';
import { findAll, followed, knownOn } from '../src/app/draw/kit/record.ts';
import { evidenceOf, whole } from '../src/app/draw/kit/evidence.ts';
import { shapesOf } from '../src/app/draw/kit/book.ts';
import { analogs, reach } from '../src/app/draw/kit/tools/project.ts';
import { newDrawing, type Drawing } from '../src/app/draw/model.ts';
import { FROM, daysOf, dice, envOf, walk, when } from './kit-help.mts';

const near = (a: number, b: number, e = 1e-9): void => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const flat = (c: number[]): Days => { const a = Float64Array.from(c); return { from: FROM, n: c.length, o: a, h: a, l: a, c: a, v: new Float64Array(c.length) }; };

test('the turns of a size take turns, each the farthest between its neighbours', () => {
  const days = daysOf(walk(1500, 3)), z = zigzag(turnsOf(days, 0.05), 0.2); assert.ok(z.length > 6);
  for (let i = 1; i < z.length; i++) { const [a, b] = [z[i - 1]!, z[i]!]; assert.notEqual(a.side, b.side); for (let d = a.day; d <= b.day; d++) { if (b.side === 'high') assert.ok(days.h[d]! <= b.p + 1e-9); else assert.ok(days.l[d]! >= b.p - 1e-9); } }
});

test('a line fitted to a line is that line, and what it leaves unsaid is nothing', () => {
  const r = regression(flat(Array.from({ length: 50 }, (_, i) => Math.exp(1 + 0.03 * i))), 10, 40, Math.log)!; near(r.at, 1.3); near(r.k, 0.03); near(r.spread, 0, 1e-7); near(r.fit, 1);
  assert.equal(regression(flat([1, 2, 3]), 0, 5, Math.log), null);
});

test('the narrowest channel holds every high and low, and no other slope makes a narrower one', () => {
  for (const seed of [2, 9, 40]) {
    const days = daysOf(walk(160, seed)), n = narrowest(days, 20, 140, Math.log)!, wide = (k: number): number => { let hi = -Infinity, lo = Infinity; for (let i = 0; i <= 120; i++) { hi = Math.max(hi, Math.log(days.h[20 + i]!) - k * i); lo = Math.min(lo, Math.log(days.l[20 + i]!) - k * i); } return hi - lo; };
    for (let i = 0; i <= 120; i++) { assert.ok(Math.log(days.h[20 + i]!) <= n.hi + n.k * i + 1e-9); assert.ok(Math.log(days.l[20 + i]!) >= n.lo + n.k * i - 1e-9); }
    near(wide(n.k), n.hi - n.lo); for (let k = -0.05; k <= 0.05; k += 0.0005) assert.ok(wide(k) >= n.hi - n.lo - 1e-9);
  }
});

test('how often price moved that far in that time is what looking day by day finds, and a spell counts once', () => {
  const days = daysOf(walk(700, 21));
  for (const [move, within] of [[0.25, 30], [-0.2, 45], [0.05, 3]] as const) {
    let hit = 0, all = 0, times = 0, free = 0; const good: number[] = []; for (let i = 0; i + within < days.n; i++) { all++; let far = -Infinity; for (let k = 1; k <= within; k++) far = Math.max(far, move > 0 ? Math.log(days.h[i + k]! / days.c[i]!) : -Math.log(days.l[i + k]! / days.c[i]!)); if (far >= Math.abs(move)) { hit++; good.push(i); } }
    // Counted from the last day back: the next one counted ends before the one after it began.
    for (const i of good.reverse()) if (times === 0 || i + within < free) { times++; free = i; }
    const o = oftenOf(days, move, within); assert.equal(o.starts, all); near(o.share, hit / all); assert.equal(o.times, times); assert.ok(o.times <= Math.ceil(days.n / within));
  }
});

test('touches, days inside and the usual reach are counted on what is there and nothing later', () => {
  const days = daysOf(walk(900, 8)), turns = turnsOf(days, 0.08), one = turns.find(q => q.day > 200 && q.size > 0.15)!;
  assert.ok(touchesOf(turns, days, () => one.p, 0, 899, 0.001).includes(one)); assert.deepEqual(touchesOf(turns, days, () => one.p, one.day + 1, 899, 1e-9), []);
  near(shareWithin(days, () => 0, () => Infinity, 0, 899).share, 1); assert.equal(shareWithin(days, () => 0, () => 1e-9, 5, 14).of, 10);
  const until = 600, cut = daysUntil(days, when(until)); assert.deepEqual(reach(days, 60, until, [0.05, 0.5, 0.95]), reach(cut, 60, until, [0.05, 0.5, 0.95])); assert.ok(reach(days, 595, until, [0.5]).every(Number.isNaN));
  const same = analogs(days, 500, 560, 5); assert.ok(same.length === 5 && same.every(x => x.from + 61 <= 500 && x.like <= 1 + 1e-9)); for (const a of same) for (const b of same) assert.ok(a === b || Math.abs(a.from - b.from) >= 30);
  assert.deepEqual([random(5)(), random(5)()], [random(5)(), random(5)()].reverse());
});

test('a shape counts only from the day it could be known, and a page looking back then would have said the same', () => {
  const days = daysOf(walk(1800, 17)), turns = turnsOf(days, 0.08), up = (q: readonly Turn[]): boolean | null => q[2]!.side === 'low' && q[2]!.p > q[0]!.p ? true : null, all = findAll(days, turns, 3, up); assert.ok(all.length > 5);
  for (const f of all) { const last = f.turns[2]!; assert.ok(f.known > last.day); assert.ok([0.12, 0.22, 0.4].some(s => Math.log(days.c[f.known]! / last.p) >= s)); }
  const q = all[Math.floor(all.length / 2)]!, then = daysUntil(days, when(q.known) + DAY), before = findAll(then, turnsOf(then, 0.08), 3, up); assert.ok(before.some(f => f.known === q.known && f.turns[2]!.day === q.turns[2]!.day), 'found on that day with the days up to it alone');
  assert.equal(knownOn(days, { day: 1799, side: 'low', p: 1, size: 1 }, 0.1), -1); const f = followed(days, all, 90); assert.ok(f.of <= all.length && f.went <= f.of); assert.equal(followed(days, all, 5000).of, 0);
});

/** A price that swings between walls: it turns at the same few prices again and again. */
function walled(n: number, seed: number): number[] { const r = dice(seed), walls = [Math.log(400), Math.log(520), Math.log(700)], out: number[] = []; let v = walls[1]!, to = 2; while (out.length < n) { const aim = walls[to]! - 0.0, step = Math.sign(aim - v) * (0.012 + 0.02 * r()); v += Math.abs(aim - v) < Math.abs(step) ? aim - v : step; out.push(Math.exp(v)); if (v === aim) { let next = Math.floor(r() * 3); while (next === to) next = Math.floor(r() * 3); to = next; } } return out; }
const levels = (p: readonly number[], day: number): Drawing => ({ ...newDrawing('kit', [{ t: when(day), p: p[0]! }], 1), tool: 'test' });

test('lines at the prices a market really turns at beat their own copies elsewhere, and lines anywhere in a random one mostly do not', () => {
  const lines = (p: readonly number[]) => (pr: ReturnType<typeof whole>): never[] => p.map(x => ({ k: 'line', pts: [{ x: 0, y: pr.y(x) }, { x: pr.w, y: pr.y(x) }], look: { mark: 'price' } })) as never[];
  const good = daysOf(walled(1500, 5), 0.004), e = evidenceOf(levels([520], 300), envOf(good), 'price', lines([400, 520, 700]) as never)!; assert.ok(e.at > e.high && e.at > 3 * e.luck, `${e.at} against ${e.luck} (${e.low} to ${e.high})`); assert.ok(e.hits.every(q => q.day >= e.from));
  let beat = 0, all = 0; for (let seed = 1; seed <= 60; seed++) { const days = daysOf(walk(1200, seed * 7 + 1)), r = dice(seed + 500); let lo = Infinity, hi = 0; for (let i = 300; i < days.n; i++) { lo = Math.min(lo, days.l[i]!); hi = Math.max(hi, days.h[i]!); } const p = [0, 1, 2].map(() => lo * (hi / lo) ** r()), x = evidenceOf(levels(p, 300), envOf(days), 'price', lines(p) as never, 120); if (!x) continue; all++; if (x.at > x.high) beat++; }
  assert.ok(all >= 55 && beat / all <= 0.15, `${beat} of ${all} random ones look good`);
  assert.equal(evidenceOf(levels([520], 1498), envOf(good), 'price', lines([520]) as never), null, 'nothing has come since');
});

test('days a market really turns on beat other days, and days at random mostly do not', () => {
  const marks = (at: readonly number[]) => (pr: ReturnType<typeof whole>): never[] => at.map(d => ({ k: 'line', pts: [{ x: pr.x(when(d)), y: 0 }, { x: pr.x(when(d)), y: pr.h }], look: { mark: 'time' } })) as never[], every = (from: number, gap: number): number[] => Array.from({ length: 12 }, (_, i) => from + gap * i);
  const c = Array.from({ length: 1500 }, (_, i) => 500 * Math.exp(0.4 * Math.sin(2 * Math.PI * i / 100))), days = daysOf(c, 0.002), e = evidenceOf(levels([500], 200), envOf(days), 'time', marks(every(225, 100)) as never)!; assert.ok(e.at >= 11 && e.at > e.high, `${e.at} of ${e.of}, elsewhere ${e.luck}`);
  let beat = 0; for (let seed = 1; seed <= 60; seed++) { const x = evidenceOf(levels([500], 200), envOf(daysOf(walk(1500, seed * 13))), 'time', marks(every(210 + seed, 97)) as never, 120); if (x && x.at > x.high) beat++; } assert.ok(beat <= 9, `${beat} of 60`);
});

test('a drawing on the whole history says the same price for a day as it does on the screen', () => {
  const days = daysOf(walk(1000, 4)), env = envOf(days), d: Drawing = { ...newDrawing('kit', [{ t: when(100), p: 500 }, { t: when(400), p: 900 }], 1), tool: 'pace', extendRight: true, ruler: 'growth' }, pr = whole(days), line = shapesOf(d, pr, false, env).find(s => s.k === 'line')!; assert.ok(line.k === 'line'); const [a, b] = [line.pts[0]!, line.pts[line.pts.length - 1]!];
  const at = (day: number): number => pr.p(a.y + (b.y - a.y) * (pr.x(when(day)) - a.x) / (b.x - a.x)); near(at(100) / 500, 1, 1e-6); near(at(400) / 900, 1, 1e-6); near(at(700) / 1620, 1, 1e-6); assert.ok(nearOf(days) >= 0.004 && nearOf(days) <= 0.05);
});

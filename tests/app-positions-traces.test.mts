// The lines of an area of circles (src/app/positions/traces.ts): which circles a box holds and keeps, each one's line, the largest and the panel's figures. Made-up figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOT_GROUP, type Life, type PositionsDots } from '../src/app/positions/format.ts';
import { ALPHA_STEPS, FULL_UP_TO, LARGEST_MOST, THIN_CLEAR, alphaOf, areaOf, fullOf, levelsOf, membersIn, noLineOf, thinFade, traceOf, tracesSum, type Member, type Trace, type TraceEnv } from '../src/app/positions/traces.ts';
import { besideNow, clearOfLive, traceAt, type FullGeom } from '../src/app/positions/traces-paint.ts';
import type { Palette } from '../src/app/theme.ts';
import { LIFE_STALE_MS } from '../src/app/positions/life-words.ts';
import { howWords } from '../src/app/positions/traces-words.ts';

const DAY = Date.parse('2026-12-05T00:00:00Z'), H = 3_600_000, MIN = 60_000;
interface Row { t: number; price: number; usd: number; side: 1 | -1; group?: number; place?: number; life?: Partial<Life> | null }
const lifeOf = (r: Row): Life | null => r.life === null ? null : {
  t: r.t, first: r.price, entry: r.price, side: r.side, coins0: 1, coins: 1, most: 1, steps: [], end: null, exact: true, asOf: DAY + 30 * H, ...r.life,
};
function dots(rows: readonly Row[], dayStart = DAY): PositionsDots {
  const anchor = { asOf: dayStart + 24 * H, createdAt: dayStart + 24 * H, fetchedAt: dayStart + 24 * H }, lives = rows.map(lifeOf);
  return {
    day: new Date(dayStart).toISOString().slice(0, 10), dayStart, anchor, n: rows.length, skipped: 0,
    t: Float64Array.from(rows, r => r.t), price: Float64Array.from(rows, r => r.price), usd: Float64Array.from(rows, r => r.usd), side: Int8Array.from(rows, r => r.side),
    group: Uint8Array.from(rows, r => r.group ?? DOT_GROUP.profitable), band: new Int8Array(rows.length).fill(-1), banded: false,
    ...(rows.some(r => r.place !== undefined) ? { place: Float64Array.from(rows, r => r.place ?? r.price) } : {}),
    ...(rows.some(r => r.life !== null) ? { life: (i: number) => lives[i] ?? null } : {}),
  };
}
const box = { t0: DAY + 6 * H, t1: DAY + 9 * H, p0: 90_000, p1: 91_000 };
const env: TraceEnv = { now: DAY + 30 * H, mark: 91_500, priceThen: t => 90_000 + (t - DAY) / H };

test('a box holds the circles first seen in its minutes and standing in its prices, of the traders shown, where they are drawn', () => {
  const set = dots([
    { t: DAY + 5 * H, price: 90_500, usd: 1e6, side: 1 }, // before the box
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1 }, // its first minute
    { t: DAY + 7 * H, price: 89_000, place: 90_200, usd: 1e6, side: -1 }, // its entry outside, drawn inside
    { t: DAY + 7 * H, price: 90_200, place: 91_000, usd: 1e6, side: -1 }, // its entry inside, drawn at the box's top edge, which is out
    { t: DAY + 8 * H, price: 90_700, usd: 1e6, side: 1, group: DOT_GROUP.losing }, // another group
    { t: DAY + 9 * H, price: 90_500, usd: 1e6, side: 1 }, // the box's end, out
  ]);
  assert.deepEqual(membersIn([set], box, 'profitable').map(m => m.i), [1, 2]);
  assert.deepEqual(membersIn([set], box, 'all').map(m => m.i), [1, 2, 4]);
});

test('a box holds what is drawn in it now: one that closed since stays, one found since joins, one whose circle now stands elsewhere leaves', () => {
  const after = dots([
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { end: { from: DAY + 10 * H, to: DAY + 10 * H, price: 92_000 } } }, // closed since
    { t: DAY + 6.5 * H, price: 90_550, usd: 5e6, side: 1 }, // found since
    { t: DAY + 7 * H, price: 90_600, usd: 2e6, side: -1 },
    { t: DAY + 7 * H, price: 90_600, place: 91_200, usd: 2e6, side: -1 }, // its day's lines put its circle at its own first price, above the box
  ]);
  const members = membersIn([after], box, 'profitable');
  assert.deepEqual(members.map(m => m.i), [0, 1, 2]);
  assert.ok(members[0]!.dots.life!(members[0]!.i)!.end, 'the closed one is read as it is now');
  assert.deepEqual(membersIn([after], box, 'losing'), [], 'only the traders shown');
});

test('a line ends where it closed, else at the price now, else where it was last seen; a position not followed has none', () => {
  const set = dots([
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { end: { from: DAY + 10 * H, to: DAY + 10 * H + 20 * MIN, price: 92_000 } } },
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1 },
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { asOf: DAY + 20 * H, stopped: true } },
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: null },
  ]);
  const [closed, open, stale, none] = [0, 1, 2, 3].map(i => traceOf({ dots: set, i }, env));
  assert.equal(closed!.path.end, 'closed');
  assert.equal(closed!.price, 92_000);
  assert.equal(closed!.fixed, true, 'closed at a known price: it can no longer change');
  assert.equal(open!.path.end, 'open');
  assert.equal(open!.price, 91_500);
  assert.equal(open!.fixed, false, 'open: built again with the moment and the price');
  assert.deepEqual(open!.path.points.at(-1), { t: env.now, p: 91_500 });
  assert.equal(stale!.stale, true);
  assert.equal(stale!.path.end, 'known');
  assert.equal(stale!.price, env.priceThen(DAY + 20 * H));
  assert.equal(stale!.fixed, true);
  assert.equal(none, null);
  const waiting = traceOf({ dots: set, i: 0 }, { ...env, priceThen: () => null }, { ...set.life!(0)!, end: { from: DAY + 10 * H, to: DAY + 10 * H, price: null } })!;
  assert.equal(waiting.price, null);
  assert.equal(waiting.fixed, false, 'its price still being read: built again until it comes');
});

test('a thin line runs along its entry: the steps where adding moved it, never the moves up and down', () => {
  const set = dots([{ t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { steps: [{ t: DAY + 8 * H, entry: 90_700, coins: 2 }], entry: 90_700, end: { from: DAY + 10 * H, to: DAY + 10 * H, price: 92_000 } } }]);
  const tr = traceOf({ dots: set, i: 0 }, env)!;
  assert.deepEqual(levelsOf(tr.path), [{ t0: DAY + 6 * H, t1: DAY + 8 * H, p: 90_500 }, { t0: DAY + 8 * H, t1: DAY + 10 * H, p: 90_700 }]);
});

const many = (n: number, usd: (k: number) => number): Trace[] => {
  const set = dots(Array.from({ length: n }, (_, k) => ({ t: DAY + 6 * H + k * MIN, price: 90_500, usd: usd(k), side: 1 as const })));
  return Array.from({ length: n }, (_, i) => traceOf({ dots: set, i }, env)!);
};

test('up to fifteen lines are all drawn in full; beyond, only those of at least 5 % of the value, at most six', () => {
  assert.equal(fullOf(many(FULL_UP_TO, () => 1)).size, FULL_UP_TO);
  // 40 lines: eight worth 100 each, 32 worth 1: each of the eight holds 12 % of 832, and six of them are drawn.
  const traces = many(40, k => k < 8 ? 100 : 1), full = fullOf(traces);
  assert.equal(full.size, LARGEST_MOST);
  assert.ok([...full].every(tr => tr.value === 100));
  assert.equal(fullOf(many(40, () => 1)).size, 0, 'forty alike: none holds 5 %');
});

test('a thin line is as strong as its value on a logarithm, in a few steps', () => {
  const lo = 1e4, hi = 1e7, steps = new Set<number>();
  for (let v = lo; v <= hi; v *= 1.3) steps.add(alphaOf(v, lo, hi));
  assert.ok(steps.size <= ALPHA_STEPS);
  assert.ok(alphaOf(lo, lo, hi) < alphaOf(1e5, lo, hi) && alphaOf(1e5, lo, hi) < alphaOf(hi, lo, hi));
  assert.equal(alphaOf(5, 5, 5), alphaOf(hi, lo, hi), 'all alike: drawn at the strongest');
  assert.equal(alphaOf(0, lo, hi), alphaOf(lo, lo, hi), 'worth nothing: the weakest, never the strongest');
});

test('the panel counts what is open and under water at the price now, what closed in its favour, and the median time held', () => {
  const end = (h: number, price: number): Partial<Life> => ({ end: { from: DAY + h * H, to: DAY + h * H + 10 * MIN, price } });
  const set = dots([
    { t: DAY + 6 * H, price: 91_000, usd: 1e6, side: 1, life: { coins: 3 } }, // open long, ahead at 91,500
    { t: DAY + 6 * H, price: 92_000, usd: 1e6, side: 1, life: { coins: 2 } }, // open long, under water
    { t: DAY + 6 * H, price: 91_000, usd: 1e6, side: -1 }, // open short, under water
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: 1, life: end(8, 90_500) }, // closed in its favour after 2 h 5 min
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: 1, life: end(10, 89_000) }, // closed against it after 4 h 5 min
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: -1, life: end(9, 89_000) }, // short closed in its favour
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: -1, life: { end: { from: DAY + 9 * H, to: DAY + 14 * H, price: null } } }, // closed between checks hours apart
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: -1, life: { asOf: DAY + 7 * H, stopped: true } }, // no longer followed
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: -1, life: null }, // not followed
  ]);
  const members: Member[] = Array.from({ length: set.n }, (_, i) => ({ dots: set, i }));
  const traces = members.map(m => traceOf(m, env)).filter((tr): tr is Trace => tr !== null);
  const s = tracesSum(members, traces, 91_500);
  assert.equal(s.members, 9);
  assert.equal(s.lines, 8);
  assert.equal(s.unread, 1);
  assert.equal(s.late, 0);
  assert.equal(s.checked, 0, 'the open ones are known to their trades');
  assert.deepEqual(s.open, { long: 2, short: 1 });
  assert.deepEqual(s.openCoins, { long: 5, short: 1 });
  assert.deepEqual(s.under, { long: 1, short: 1 });
  assert.deepEqual(s.closed, { long: 2, short: 2 });
  assert.deepEqual(s.priced, { long: 2, short: 1 });
  assert.deepEqual(s.favour, { long: 1, short: 1 });
  assert.deepEqual(s.heldMs, { long: (2 * H + 5 * MIN + 4 * H + 5 * MIN) / 2, short: 3 * H + 5 * MIN });
  assert.equal(s.between, 1);
  assert.equal(s.stale, 1);
  assert.equal(tracesSum(members, traces, null).under, null, 'no price now: nothing said of water');
  const shut = traces.filter(tr => tr.life.end);
  assert.equal(tracesSum(members, shut, 91_500).under, null, 'none open: nothing said of water');
});

test('a close whose price is still being read counts its time held and is said apart; one known to a check alone says which check', () => {
  const set = dots([
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: 1, life: { end: { from: DAY + 8 * H, to: DAY + 8 * H, price: null } } },
    { t: DAY + 6 * H, price: 90_000, usd: 1e6, side: 1, life: { exact: false, asOf: DAY + 29 * H } },
    { t: DAY + 7 * H, price: 90_000, usd: 1e6, side: -1, life: { exact: false, asOf: DAY + 28.5 * H } },
  ]);
  const members: Member[] = Array.from({ length: set.n }, (_, i) => ({ dots: set, i }));
  const traces = members.map(m => traceOf(m, { ...env, priceThen: () => null })).filter((tr): tr is Trace => tr !== null);
  const s = tracesSum(members, traces, 91_500);
  assert.equal(s.unpriced, 1);
  assert.deepEqual(s.priced, { long: 0, short: 0 });
  assert.deepEqual(s.heldMs, { long: 2 * H, short: null });
  assert.equal(s.checked, 2);
  assert.equal(s.checkedAt, DAY + 28.5 * H, 'the oldest check');
  const how = howWords(s)!;
  assert.ok(how.lines.some(l => l.label === 'Held until closed, median' && l.long !== null));
  assert.ok(how.notes.some(n => /^2 of those still open are known only from the check of /.test(n)));
  assert.ok(how.notes.some(n => n === 'The price at 1 close is still being read.'));
});

test('a circle without a line says why: seen after its day\'s latest lines, or its day\'s lines not read', () => {
  const lived = { ...dots([{ t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: null }, { t: DAY + 8 * H, price: 90_500, usd: 1e6, side: 1, life: null }]), life: () => null, checked: DAY + 7 * H };
  const plain = dots([{ t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: null }]);
  assert.equal(noLineOf({ dots: lived, i: 1 }), 'late');
  assert.equal(noLineOf({ dots: lived, i: 0 }), 'unread');
  assert.equal(noLineOf({ dots: { ...plain, life: undefined }, i: 0 }), 'unread');
  const s = tracesSum([{ dots: lived, i: 0 }, { dots: lived, i: 1 }], [], 91_500), how = howWords(s)!;
  assert.deepEqual([s.late, s.unread], [1, 1]);
  assert.deepEqual(how.notes, ['1 was seen after the latest lines: its line comes with the next.', '1 has no line: its day\'s lines are not read yet, or were never kept.']);
});

test('an area\'s counts never flip with no position changed while a check-known position is within the limit', () => {
  const asOf = DAY + 20 * H, checked = { exact: false, asOf };
  const set = dots([
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: checked },
    { t: DAY + 7 * H, price: 90_800, usd: 2e6, side: -1, life: checked },
    { t: DAY + 8 * H, price: 90_300, usd: 1e6, side: 1, life: { ...checked, end: { from: asOf - H, to: asOf - H, price: 91_000 } } },
  ]);
  const members = membersIn([set], box, 'profitable'), sumAt = (now: number) => {
    const traces = members.map(m => traceOf(m, { ...env, now })).filter((x): x is Trace => x !== null);
    return tracesSum(members, traces, env.mark);
  };
  const a = sumAt(asOf + MIN), b = sumAt(asOf + LIFE_STALE_MS - MIN), c = sumAt(asOf + LIFE_STALE_MS + MIN);
  assert.deepEqual(b, a);
  assert.deepEqual(a.open, { long: 1, short: 1 });
  assert.equal(a.stale, 0);
  assert.equal(a.checked, 2);
  assert.deepEqual([c.stale, c.open.long + c.open.short], [2, 0], 'past it, said of their last check');
});

test('thin lines keep their strength up to a few dozen and fade by the square root of how many past that', () => {
  assert.equal(thinFade(1), 1);
  assert.equal(thinFade(THIN_CLEAR), 1);
  assert.ok(Math.abs(thinFade(THIN_CLEAR * 4) - 0.5) < 1e-12);
  assert.ok(thinFade(2_000) > 0 && thinFade(2_000) < thinFade(200));
});

test('the panel says first what it counts: every circle drawn in the box, closed ones included; nothing where the box holds none', () => {
  const set = dots([
    { t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { end: { from: DAY + 10 * H, to: DAY + 10 * H, price: 92_000 } } },
    { t: DAY + 7 * H, price: 90_600, usd: 2e6, side: -1 },
  ]);
  const members = membersIn([set], box, 'profitable'), traces = members.map(m => traceOf(m, env)).filter((x): x is Trace => x !== null);
  const how = howWords(tracesSum(members, traces, env.mark))!;
  assert.match(how.lead, /^Of the 2 circles drawn in the area: closed ones and those read from the trades included/);
  assert.match(howWords(tracesSum(members.slice(0, 1), traces.slice(0, 1), env.mark))!.lead, /^Of the one circle drawn in the area/);
  assert.equal(howWords(tracesSum([], [], env.mark)), null);
});

test('an area: the lines in full apart, the rest thin with their strengths and one fade for their number', () => {
  const traces = many(60, k => k < 3 ? 1e8 : 1e4 + k), members = traces.map(tr => tr.m), area = areaOf(members, traces, 91_500, env.now);
  assert.equal(area.full.size, 3);
  assert.equal(area.thin.length, 57);
  assert.ok(area.thin.every(x => !area.full.has(x.tr)));
  assert.equal(area.fade, thinFade(57));
  assert.equal(area.sum.lines, 60);
});

test('the pointer finds a line in full before a thin one beside it, and never an end mark outside the plot', () => {
  const view = { t0: DAY + 6 * H, t1: DAY + 12 * H, p0: 90_000, p1: 91_000 }, pw = 600, ph = 100, palette = { bid: '#0a0', ask: '#a00' } as unknown as Palette;
  const set = dots([
    { t: DAY + 6 * H, price: 90_500, usd: 1e4, side: 1, life: { end: { from: DAY + 11 * H, to: DAY + 11 * H, price: 91_050 } } }, // thin, at y 50.5, its cross above the plot
    { t: DAY + 6 * H, price: 90_498, usd: 1e7, side: 1, life: { end: { from: DAY + 11 * H, to: DAY + 11 * H, price: 92_000 } } },
  ]);
  const members: Member[] = [{ dots: set, i: 0 }, { dots: set, i: 1 }], traces = members.map(m => traceOf(m, env)!);
  const area = { ...areaOf(members, traces, 91_500, env.now), full: new Set([traces[1]!]), thin: [{ tr: traces[0]!, alpha: 0.5 }] };
  const full: FullGeom[] = [{ tr: traces[1]!, ring: { x: 0, y: 50.2, r: 6, ink: '#0a0' }, px: [[0, 50.2], [500, 50.2]], end: null }];
  assert.equal(traceAt(area, full, 100, 50.45, view, pw, ph, palette)?.tr, traces[1], 'the line in full, though the thin one is nearer');
  assert.equal(traceAt(area, [], 100, 50.45, view, pw, ph, palette)?.tr, traces[0], 'without it, the thin one');
  // The thin one's close at 11 h is at x 500, its price 91,050 at y -5, above the plot: its cross is not drawn there, so not pointed at.
  assert.equal(traceAt(area, [], 500, 3, view, pw, ph, palette, 10), null);
  assert.equal(traceAt(area, [], 100, 50.45, view, pw, ph, palette)?.ring.x, 0, 'its circle where the view puts it now');
});

test('a position the trades follow and that timed out is never kept as it was: it comes back when they are known again, with nothing else changed', () => {
  const asOf = DAY + 20 * H, at = { ...env, now: asOf + 20 * MIN };
  const live = { ...dots([{ t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { exact: true, asOf } }]), live: true as const };
  const read = dots([{ t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { exact: true, asOf } }]);
  const one = (d: PositionsDots): Trace => traceOf(membersIn([d], box, 'profitable')[0]!, at)!;
  assert.deepEqual([one(live).stale, one(live).fixed], [true, false], 'its time may move on with no file changed');
  assert.deepEqual([one(read).stale, one(read).fixed], [true, true], 'one a file told moves on only with the file');
  const stopped = { ...live, life: () => lifeOf({ t: DAY + 6 * H, price: 90_500, usd: 1e6, side: 1, life: { exact: true, asOf, stopped: true } }) };
  assert.equal(one(stopped).fixed, true, 'no longer followed: for good');
});

test('the pointer finds no line where it lies off the plot, nor the part of one drawn there', () => {
  const p = { bid: '#00f', ask: '#f80', bg: '#fff', text: '#000' } as unknown as Palette, v = { t0: DAY + 6 * H, t1: DAY + 12 * H, p0: 90_000, p1: 91_000 };
  // A thin line 30 dollars over the top of a 100 px plot (0.1 px a dollar): 3 px off it, within the pointer's slack of its top row.
  const over = traceOf(membersIn([dots([{ t: DAY + 7 * H, price: 91_030, usd: 1e6, side: 1, life: { exact: true, asOf: DAY + 30 * H } }])], { ...box, p1: 92_000 }, 'profitable')[0]!, env)!;
  const area = { ...areaOf([over.m], [over], 91_500, env.now), full: new Set<Trace>(), thin: [{ tr: over, alpha: 0.5 }] };
  assert.equal(traceAt(area, [], 300, 1, v, 600, 100, p), null);
  // Ten dollars over the top: drawn at y -0.5, a pixel row the clip leaves out entirely.
  const edge = traceOf(membersIn([dots([{ t: DAY + 7 * H, price: 91_010, usd: 1e6, side: 1, life: { exact: true, asOf: DAY + 30 * H } }])], { ...box, p1: 92_000 }, 'profitable')[0]!, env)!;
  assert.equal(traceAt({ ...areaOf([edge.m], [edge], 91_500, env.now), full: new Set<Trace>(), thin: [{ tr: edge, alpha: 0.5 }] }, [], 300, 3, v, 600, 100, p), null);
  const geom: FullGeom = { tr: over, ring: { x: 0, y: 0, r: 4, ink: '#00f' }, px: [[100, -3], [400, -3], [400, 50]], end: null };
  assert.equal(traceAt({ ...area, full: new Set([over]), thin: [] }, [geom], 300, 1, v, 600, 100, p), null, 'drawn in full: its part over the top is not found');
  assert.equal(traceAt({ ...area, full: new Set([over]), thin: [] }, [geom], 402, 20, v, 600, 100, p)?.tr, over, 'the part of it in the plot is');
  // Closed just past the right edge: its last leg runs down out of sight there; and one that ended just before the left edge.
  const right: FullGeom = { ...geom, px: [[500, 50], [601.5, 50], [601.5, 90]] }, left: FullGeom = { ...geom, px: [[-40, 50], [-1.5, 50]] }, at = (g: FullGeom, x: number, y: number): unknown => traceAt({ ...area, full: new Set([over]), thin: [] }, [g], x, y, v, 600, 100, p)?.tr;
  assert.equal(at(right, 599, 85), undefined, 'the leg past the right edge');
  assert.equal(at(right, 599, 51), over, 'its part in the plot, up to the edge');
  assert.equal(at(left, 1, 50), undefined, 'past the left edge');
});

test('the words by the price now keep off the Live button: left of it, else over it', () => {
  const live = { x0: 520, x1: 592, y0: 366, y1: 392 };
  assert.deepEqual(clearOfLive([380, 360], 200, 18, live), [314, 360], 'left of it, at the height they had');
  assert.deepEqual(clearOfLive([380, 347], 200, 18, live), [380, 347], 'over it already');
  assert.deepEqual(clearOfLive([319, 370], 200, 18, live), [319, 370], 'left of it already');
  assert.deepEqual(clearOfLive([380, 360], 200, 18, null), [380, 360], 'the button away');
  assert.deepEqual(clearOfLive([60, 360], 200, 18, { ...live, x0: 150, x1: 222 }), [60, 342], 'no room left of it: over it');
  assert.deepEqual(clearOfLive([380, 360], 200, 18, live, { x0: 300, x1: 340, y0: 350, y1: 390 }), [380, 342], 'the box is left of it: over it');
  assert.deepEqual(clearOfLive([380, 360], 200, 18, live, { x0: 300, x1: 400, y0: 10, y1: 390 }), [314, 360], 'the box is everywhere: not under the button');
  assert.deepEqual(clearOfLive([60, 10], 200, 18, { x0: 150, x1: 222, y0: 12, y1: 38 }), [60, 10], 'no room anywhere');
});

test('the words by the price now keep off the box: over it, under it, or clear of the box altogether', () => {
  const at = (y: number, box: [number, number, number, number] | null): number[] => [...besideNow(500, y, 200, 20, 600, 400, box && { x0: box[0], x1: box[1], y0: box[2], y1: box[3] })];
  assert.deepEqual([at(200, null), at(20, null)], [[288, 166], [288, 34]], 'left of the ring and over it, at the top under it');
  assert.deepEqual([at(200, [100, 288, 150, 190]), at(200, [488, 600, 150, 190])], [[288, 166], [288, 166]], 'a box beside them');
  assert.deepEqual(at(200, [300, 340, 150, 205]), [288, 214], 'a box over the price: under it');
  assert.deepEqual(at(200, [300, 340, 150, 250]), [288, 124], 'a box on both sides of it: over the box');
  assert.deepEqual(at(200, [300, 340, 10, 250]), [288, 256], 'no room over the box: under it');
  assert.deepEqual(at(200, [300, 340, 10, 390]), [288, 166], 'no room clear of it');
  assert.deepEqual(at(380, [300, 340, 340, 375]), [288, 314], 'under the price is off the plot');
  // Near the plot's left edge there is no room left of the ring: right of it, and where neither side has room never on it.
  const near = (x: number, y: number, pw: number, box: [number, number, number, number] | null): number[] => [...besideNow(x, y, 200, 18, pw, 400, box && { x0: box[0], x1: box[1], y0: box[2], y1: box[3] })];
  assert.deepEqual([near(100, 20, 600, [10, 90, 36, 390]), near(100, 200, 600, null), near(214, 200, 600, null)], [[112, 34], [112, 168], [2, 168]]);
  assert.deepEqual(near(100, 20, 250, [10, 90, 36, 390]), [2, 34], 'over the box it would lie on the ring');
  assert.deepEqual(near(100, 375, 250, [10, 90, 10, 360]), [2, 343], 'under the box too');
  assert.deepEqual(near(100, 200, 250, [10, 90, 150, 205]), [2, 214], 'clear of both');
});

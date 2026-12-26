// The room right of today, by hand: what a point there means in the plot, in the line of all signals and on a row, what a press keeps, and how it goes again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SignalsAhead, moveOf, type Grounds } from '../src/app/macro/ahead.ts';
import { Fan } from '../src/app/macro/ahead-fan.ts';
import { passSays, passesOf } from '../src/app/macro/ahead-marks.ts';
import { restAt } from '../src/app/macro/ahead-paint.ts';
import { DAY } from '../src/app/macro/candles.ts';
import type { Input } from '../src/app/macro/catalog.ts';
import { onDays, readChain, readPrices } from '../src/app/macro/data.ts';
import { MacroView } from '../src/app/macro/scale.ts';
import { TOGETHER, VOTERS } from '../src/app/macro/together.ts';
import { FakePage } from './fake-dom.mts';

(globalThis as { window?: unknown }).window ??= globalThis;
const { AheadView } = await import('../src/app/macro/ahead-view.ts'), { traceOf } = await import('../src/app/macro/chart.ts');
const json = (path: string): unknown => JSON.parse(readFileSync(`src/app/public/macro/${path}`, 'utf8'));
const days = readPrices(json('prices/BTC.json'))!.days, held = new Map<string, Float64Array>(), W = 1000, H = 400, end = days.from + days.n * DAY, last = days.c[days.n - 1]!;
const x: Input = { days, chain(id) { let a = held.get(id); if (!a) held.set(id, a = onDays(readChain(json(`chain/${id}.json`))!, days)); return a; } };
const reads = new Map(VOTERS.map(i => [i.id, i.make(x).read])), grounds: Grounds = { days, chain: id => x.chain(id), read: id => reads.get(id) ?? null, cost: null };

/** A chart whose right half is the 500 days to come, over a strip of all signals 200 px tall: its line in the upper hundred, one row (`asks`) in the lower. */
function stand(row = 'mvrv') {
  const view = new MacroView({ t0: end - 500 * DAY, t1: end + 500 * DAY, p0: last / 20, p1: last * 20 }); let drawn = 0;
  const chart = { view, plotW: W, plotH: H, flat: 0, pointer: null, stripAt: (y: number) => y >= H ? { id: TOGETHER } : null, roomOf: () => ({}), regionAt: (_: number, y: number) => y < H ? 'plot' : 'strip', invalidateOver: () => { drawn++; } };
  const page = { days, asOf: null as number | null, day: days.n - 1, maps: true, mapped: true, chart, grounds: () => ({ ...grounds, of: 'one' }), spanNow: () => 'all', span() { /* where it stood */ }, course: { running: false } };
  const compass = { on: false, edge: 0, reaches: null, rowed: false, ahead: () => null, press: () => false }, map = { row, asks: (y: number) => y < H + 100 ? { id: TOGETHER, level: 1 - (y - H) / 100 } : { id: map.row, level: null } };
  const view_ = new AheadView(page as never, compass as never, map as never); return { page, chart, map, compass, ahead: view_, drawn: () => drawn };
}
const three = (p: number): boolean => Number(p.toPrecision(3)) === p;

test('a press right of today keeps the price of that height on that day; Escape lets it go', () => {
  const { ahead, chart, page } = stand(); let told = 0; ahead.tell(() => { told++; }); ahead.refresh(); assert.equal(ahead.ahead, 500); assert.equal(ahead.to, null); assert.equal(ahead.click(400, 100, false), false, 'the days there are belong to the chart');
  assert.ok(ahead.click(800, 100, false)); const k = ahead.kept!; assert.equal(k.at, end + 300 * DAY); assert.ok(three(k.price) && Math.abs(k.price / chart.view.pOf(100, H) - 1) < 0.006); assert.equal(told, 1);
  const all = ahead.all!, rows = ahead.rows!; assert.equal(rows.way.days, 301); assert.equal(rows.way.price, k.price); assert.ok(all.read > 0.5 && all.read <= 1 && all.votes.length === 4, `${all.read}`);
  page.day = 3000; assert.equal(ahead.supposed, null, 'a day of the past is pointed at'); assert.equal(ahead.to, k); page.day = days.n - 1; assert.equal(ahead.supposed, k);
  assert.ok(ahead.letGo()); assert.ok(!ahead.letGo()); assert.equal(ahead.kept, null); assert.equal(told, 2); assert.equal(ahead.rows!.to, null); assert.equal(ahead.rows!.way.days, 500, 'at rest: as if the price stood still');
});
test('in the line of all signals a height is a reading, and the price is the one that gives it', () => {
  const { ahead } = stand(); assert.ok(ahead.click(700, H + 30, false)); const got = ahead.all!.read; assert.ok(Math.abs(got - 0.7) < 0.01, `${got}`); assert.equal(ahead.kept!.by, TOGETHER); ahead.letGo();
  assert.ok(ahead.click(700, H + 0.5, false)); assert.ok(ahead.kept!.price > last * 10, 'a reading no price gives is the farthest price it leads to'); assert.ok(ahead.kept!.price <= last * 25);
});
test('on a row it is the nearest price at which the signal is among its lowest or its highest; one that ends today asks for nothing', () => {
  const { ahead } = stand('mvrv'), s = new SignalsAhead(grounds), n = 201, over = moveOf('mvrv'), low = s.priceAt('mvrv', n, 0.05, over)!, high = s.priceAt('mvrv', n, 0.95, over)!, near = Math.abs(Math.log(low / last)) < Math.abs(Math.log(high / last)) ? low : high;
  assert.ok(ahead.click(700, H + 150, false)); assert.ok(Math.abs(ahead.kept!.price / near - 1) < 0.006, `${ahead.kept!.price} and ${near}`); assert.equal(ahead.kept!.by, 'mvrv', 'kept with the row it was asked by'); assert.equal(ahead.rows!.way.hold, n - over, 'the price stands still until its last month');
  assert.equal(ahead.even(ahead.kept), null, 'nothing the Compass could read'); assert.ok(ahead.letGo()); assert.ok(ahead.click(600 + 20, H + 150, false)); assert.ok(ahead.click(510, H + 150, false)); assert.equal(ahead.even(ahead.kept), ahead.kept, 'so near there is no time to stand still');
  const none = stand('sopr'); assert.equal(none.ahead.click(700, H + 150, false), false); assert.equal(none.ahead.kept, null);
});
test('a price asked for by a reading may lie beyond the scale, which is told of it; a height in the plot never does, and the scale stands still under a pulled ring', () => {
  const { ahead, chart } = stand(); chart.view.p0 = last * 0.9; chart.view.p1 = last * 1.1; assert.equal(ahead.holds(), null);
  assert.ok(ahead.click(700, H + 10, false)); const far = ahead.kept!; assert.ok(far.price > last * 1.1, `${far.price}`); assert.equal(ahead.holds(), far.price); assert.ok(ahead.all!.read > 0.85, 'the reading pointed at, not that of the highest price in sight'); ahead.letGo(); assert.equal(ahead.holds(), null);
  assert.ok(ahead.click(800, 1, false)); assert.ok(ahead.kept!.price <= last * 1.1 * 1.006); assert.equal(ahead.holds(), null);
});
test('it is there only while something drawn can speak of a day to come', () => {
  const { ahead, page, chart } = stand(); ahead.refresh(); assert.ok(ahead.click(800, 100, false)); const room = ahead.ahead; page.mapped = false; ahead.refresh(); assert.equal(ahead.ahead, room, 'its room stands before its readings are here'); assert.equal(ahead.kept, null); page.maps = false; ahead.refresh(); assert.equal(ahead.ahead, 0); assert.equal(ahead.kept, null); assert.equal(ahead.click(800, 100, false), false);
  page.maps = page.mapped = true; page.asOf = end; ahead.refresh(); assert.equal(ahead.ahead, 0); assert.equal(ahead.fan, null); page.asOf = null; chart.flat = 1; assert.equal(ahead.click(800, 100, false), false);
});
test('a hand is on the place while it is pointed at, pulled or led about; a place that is only kept has none', async () => {
  const { ahead } = stand(), q = { x: 800, y: H + 30, region: 'strip' as const, touch: false, alt: false }; assert.equal(ahead.handed, false); ahead.heed(q); await new Promise(done => setTimeout(done, 190)); ahead.heed(q); assert.equal(ahead.handed, true); ahead.heed(null); assert.equal(ahead.handed, false);
  assert.ok(ahead.click(700, H + 30, false)); assert.ok(ahead.to); assert.equal(ahead.handed, false, 'kept: nobody holds it'); ahead.letGo();
  assert.ok(ahead.grab(700, H + 30, true)); assert.equal(ahead.handed, true, 'a finger down in the strip'); ahead.pull(720, H + 60); assert.ok(ahead.to); ahead.drop(); assert.equal(ahead.handed, false); ahead.letGo();
});
test('a mouse shows it after a moment’s rest, a finger never by pointing', async () => {
  const { ahead, drawn } = stand(), q = { x: 800, y: 100, region: 'plot' as const, touch: false, alt: false }; ahead.heed(q); assert.equal(ahead.to, null); await new Promise(done => setTimeout(done, 190)); assert.equal(drawn(), 1, 'drawn again once it has rested'); ahead.heed(q); assert.equal(ahead.to!.at, end + 300 * DAY);
  ahead.heed({ ...q, touch: true }); assert.equal(ahead.to, null); ahead.heed(null); ahead.quiet();
});
test('with a place kept a signal’s row still shows its own while it is pointed at, but for the one just pressed', async () => {
  const { ahead, map } = stand('mvrv'), at = (row: string): { x: number; y: number; region: 'strip'; touch: boolean; alt: boolean } => { map.row = row; return { x: 700, y: H + 150, region: 'strip', touch: false, alt: false }; }, rest = (): Promise<unknown> => new Promise(done => setTimeout(done, 190));
  assert.ok(ahead.click(800, 100, false)); const k = ahead.kept!; ahead.heed(at('mvrv')); await rest(); ahead.heed(at('mvrv')); assert.equal(ahead.to!.by, 'mvrv'); assert.equal(ahead.kept, k, 'the kept one waits'); ahead.heed(at('golden')); assert.equal(ahead.to!.by, 'golden', 'from row to row at once');
  ahead.heed({ x: 700, y: H + 30, region: 'strip', touch: false, alt: false }); assert.equal(ahead.to, k, 'over the line of all signals the kept one stands'); ahead.heed({ x: 700, y: 60, region: 'plot', touch: false, alt: false }); assert.equal(ahead.to, k);
  ahead.heed(at('golden')); assert.ok(ahead.click(700, H + 150, false)); const g = ahead.kept!; assert.equal(g.by, 'golden'); await rest(); ahead.heed(at('golden')); assert.equal(ahead.to, g, 'pressed: what was kept is shown, not what is under the pointer'); ahead.heed(at('mvrv')); await rest(); ahead.heed(at('mvrv')); assert.equal(ahead.to!.by, 'mvrv'); ahead.heed(null); assert.equal(ahead.to, g); ahead.quiet();
});
test('a finger right of today in a strip leads the place about, and what it lifts from stays; in the plot, and for a mouse, a press is a press', () => {
  const { ahead, chart } = stand('mvrv'); assert.equal(ahead.grab(800, 100, true), false, 'on the prices the chart is the finger\'s'); assert.equal(ahead.grab(700, H + 30, false), false); assert.equal(ahead.grab(300, H + 30, true), false, 'a day that is over');
  assert.ok(ahead.grab(700, H + 30, true)); assert.equal(ahead.kept, null, 'nothing before it rests or moves'); ahead.pull(700, H + 30); const one = ahead.kept!; assert.equal(one.by, TOGETHER); assert.ok(Math.abs(ahead.all!.read - 0.7) < 0.01);
  ahead.pull(760, H + 60); const two = ahead.kept!; assert.equal(two.at, end + 260 * DAY); assert.ok(two.price < one.price, 'a lower reading, a lower price'); ahead.pull(760, H + 150); assert.equal(ahead.kept!.by, 'mvrv', 'over a row, that signal\'s own'); assert.equal(ahead.kept!.over, moveOf('mvrv'));
  const last_ = ahead.kept; ahead.pull(300, H + 150); assert.equal(ahead.kept, last_, 'where there is nothing to ask it stays'); ahead.drop(); assert.equal(ahead.kept, last_);
  // Let go, a press on the ring takes hold of that again, by a price.
  chart.view.p0 = last / 20; assert.equal(ahead.click(0, 0, true), false); assert.ok(ahead.letGo());
});
test('the fan is made anew only when the price has moved on', () => {
  const { ahead, page } = stand(), f = ahead.fan!; assert.ok(f instanceof Fan); assert.equal(ahead.fan, f); const c = Float64Array.from(days.c); c[days.n - 1] = last * 1.004; page.days = { ...days, c }; page.grounds = () => ({ ...grounds, days: page.days, of: 'one' }); assert.equal(ahead.fan, f); c[days.n - 1] = last * 1.03; assert.notEqual(ahead.fan, f);
});
test('the line across a strip rests on the day’s reading, and has the reading’s own places', () => {
  assert.equal(restAt(100, 104), 104); assert.equal(restAt(100, 106), 100); assert.equal(restAt(100, NaN), 100);
  const view = new MacroView({ t0: days.from + 100 * DAY, t1: days.from + 200 * DAY, p0: 1, p1: 2 }), r = { view, days, plotW: 500 } as never, t = traceOf(r, d => d === 150 ? NaN : d, v => v); assert.equal(t.ys[0], 99); assert.equal(t.ys.at(-1), 200); assert.ok(!t.ys.includes(150)); assert.ok(Math.abs(t.xs[1]! - 2.5) < 1e-9, 'in the middle of its day');
  view.t1 = days.from + 2100 * DAY; const far = traceOf(r, d => d, v => v); assert.ok(far.xs.length > 400 && far.xs.length < 800, `${far.xs.length}`);
});

test('a mark stands on the first day in another part, however far apart the steps are; a day like the one before has none', () => {
  const part = (day: number): number => day < 13 ? 1 : day < 40 ? 2 : day < 41 ? 0 : 1; assert.deepEqual(passesOf([1, 10, 20, 30, 39, 40, 60], part), [{ day: 13, from: 1, to: 2 }, { day: 40, from: 2, to: 0 }, { day: 41, from: 0, to: 1 }]);
  assert.deepEqual(passesOf([1, 1, 2, 2, 3], () => 1), []); assert.deepEqual(passesOf([], part), []); assert.deepEqual(passesOf([12, 13], part), [{ day: 13, from: 1, to: 2 }]);
});
test('the marks of a way that is kept: pointed at or tapped, one says which range begins there, when and at what price; the place stays where it is', () => {
  const g = globalThis as Record<string, unknown>, had = g.Path2D; g.Path2D = class { moveTo(): void { /* nothing is drawn */ } lineTo(): void { /* nor here */ } closePath(): void { /* nor here */ } }; const off = new FakePage().install();
  try {
    const { ahead, chart, page, compass } = stand(), ends = { low: 0.2, high: 0.6 }, at = (x: number, y: number) => ({ x, y, region: 'plot' as const, touch: false, alt: false }), ink = '#808080', p = { bg: ink, text: ink, muted: ink, panel: ink, line: ink, bid: ink, ask: ink, dark: true };
    Object.assign(page, { allOn: () => ({ ends }), palette: p }); Object.assign(compass, { over: () => { /* nothing of it is drawn */ } }); Object.assign(chart, { legendFoot: 0, legendBottom: 0, legendRight: 0, over: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } });
    const wide = { width: 60 }, ctx = new Proxy({}, { get: () => () => wide, set: () => true }) as never, paint = (): void => { ahead.over(ctx, { p, view: chart.view, w: W, h: H, days, narrow: false } as never); };
    assert.ok(ahead.click(900, 60, false)); const k = ahead.kept!; paint(); const { way } = ahead.rows!, first = Array.from({ length: way.days }, (_, i) => i + 1).find(d => way.read(d) >= ends.high)!; assert.ok(first > 20 && first < way.days - 20, `${first} of ${way.days}`);
    const x = chart.view.xOf(days.from + (days.n - 0.5 + first) * DAY, W), y = chart.view.yOf(way.closeOn(first), H); assert.equal(ahead.marked, null, 'nothing points at it'); ahead.heed(at(x + 2, y + 2)); const q = ahead.marked!; assert.ok(q, 'found on the way to the day');
    assert.equal(q.name, 'All signals'); assert.equal(q.read, String(Math.round(way.read(first) * 100))); assert.equal(q.what, 'in its highest 5 % of days'); assert.match(q.when, /^\$[\d,.]+ on \w+ \d+, \d{4}, at a steady pace$/); assert.ok(Math.abs(q.price / way.closeOn(first) - 1) < 1e-9);
    const said = passSays(q); assert.deepEqual(said.map(l => l.text).slice(0, 3), [q.read, 'From here: in its highest 5 % of days', q.when]); assert.equal(said[0]!.label, 'All signals');
    ahead.heed(at(x + 30, y + 30)); assert.equal(ahead.marked, null); assert.ok(ahead.click(x + 3, y, false)); assert.equal(ahead.kept, k, 'a press on a mark moves nothing'); ahead.heed(null); assert.equal(ahead.marked, null);
    assert.ok(ahead.click(x + 15, y, true)); assert.ok(ahead.marked, 'a finger is wider'); ahead.heed(null); assert.ok(ahead.marked, 'and what it tapped stays'); paint(); assert.ok(ahead.click(x + 15, y, true)); assert.equal(ahead.marked, null, 'tapped again it goes'); assert.equal(ahead.kept, k);
    ahead.heed({ ...at(x + 15, y), touch: true }); assert.ok(ahead.marked, 'a finger that rests on it sees it too'); ahead.heed(null); assert.equal(ahead.marked, null);
    ahead.click(x, y, true); assert.ok(ahead.marked); assert.ok(ahead.letGo()); assert.equal(ahead.marked, null); paint(); assert.equal(ahead.click(400, 100, true), false);
  } finally { off(); if (had === undefined) delete g.Path2D; else g.Path2D = had; }
});

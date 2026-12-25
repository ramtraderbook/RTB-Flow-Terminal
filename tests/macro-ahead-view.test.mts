// The room right of today, by hand: what a point there means in the plot, in the line of all signals and on a row, what a press keeps, and how it goes again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SignalsAhead, type Grounds } from '../src/app/macro/ahead.ts';
import { Fan } from '../src/app/macro/ahead-fan.ts';
import { restAt } from '../src/app/macro/ahead-paint.ts';
import { DAY } from '../src/app/macro/candles.ts';
import type { Input } from '../src/app/macro/catalog.ts';
import { onDays, readChain, readPrices } from '../src/app/macro/data.ts';
import { MacroView } from '../src/app/macro/scale.ts';
import { TOGETHER, VOTERS } from '../src/app/macro/together.ts';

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
  const compass = { on: false, edge: 0, reaches: null, rowed: false, ahead: () => null, press: () => false }, map = { asks: (y: number) => y < H + 100 ? { id: TOGETHER, level: 1 - (y - H) / 100 } : { id: row, level: null } };
  const view_ = new AheadView(page as never, compass as never, map as never); return { page, chart, ahead: view_, drawn: () => drawn };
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
  const { ahead } = stand('mvrv'), s = new SignalsAhead(grounds), n = 201, low = s.priceAt('mvrv', n, 0.05)!, high = s.priceAt('mvrv', n, 0.95)!, near = Math.abs(Math.log(low / last)) < Math.abs(Math.log(high / last)) ? low : high;
  assert.ok(ahead.click(700, H + 150, false)); assert.ok(Math.abs(ahead.kept!.price / near - 1) < 0.006, `${ahead.kept!.price} and ${near}`); assert.equal(ahead.kept!.by, TOGETHER, 'kept, it is a price like any other');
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
test('a mouse shows it after a moment’s rest, a finger never by pointing', async () => {
  const { ahead, drawn } = stand(), q = { x: 800, y: 100, region: 'plot' as const, touch: false, alt: false }; ahead.heed(q); assert.equal(ahead.to, null); await new Promise(done => setTimeout(done, 190)); assert.equal(drawn(), 1, 'drawn again once it has rested'); ahead.heed(q); assert.equal(ahead.to!.at, end + 300 * DAY);
  ahead.heed({ ...q, touch: true }); assert.equal(ahead.to, null); ahead.heed(null); ahead.quiet();
});
test('the fan is made anew only when the price has moved on', () => {
  const { ahead, page } = stand(), f = ahead.fan!; assert.ok(f instanceof Fan); assert.equal(ahead.fan, f); const c = Float64Array.from(days.c); c[days.n - 1] = last * 1.004; page.days = { ...days, c }; page.grounds = () => ({ ...grounds, days: page.days, of: 'one' }); assert.equal(ahead.fan, f); c[days.n - 1] = last * 1.03; assert.notEqual(ahead.fan, f);
});
test('the line across a strip rests on the day’s reading, and has the reading’s own places', () => {
  assert.equal(restAt(100, 104), 104); assert.equal(restAt(100, 106), 100); assert.equal(restAt(100, NaN), 100);
  const view = new MacroView({ t0: days.from + 100 * DAY, t1: days.from + 200 * DAY, p0: 1, p1: 2 }), r = { view, days, plotW: 500 } as never, t = traceOf(r, d => d === 150 ? NaN : d, v => v); assert.equal(t.ys[0], 99); assert.equal(t.ys.at(-1), 200); assert.ok(!t.ys.includes(150)); assert.ok(Math.abs(t.xs[1]! - 2.5) < 1e-9, 'in the middle of its day');
  view.t1 = days.from + 2100 * DAY; const far = traceOf(r, d => d, v => v); assert.ok(far.xs.length > 400 && far.xs.length < 800, `${far.xs.length}`);
});

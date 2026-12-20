import assert from 'node:assert/strict';
import test from 'node:test';

import { minutesFor, RowSlices, type Slice, type SliceAsk, type SlicePlot } from '../src/app/cvd/row-slices.ts';
import { Hub } from '../src/app/hub.ts';
import type { Print } from '../src/app/prints.ts';
import { PrintStream, type Print as StoredPrint, type PrintStore } from '../src/shared/prints.ts';

const M = 60_000, H = 60 * M, DAY = 24 * H, T0 = 20_000 * DAY, NOW = T0 + 3 * DAY;

/** A recording with the same orders in every minute, and a page that asks it. */
function page(over: { floor?: number; each?: (minute: number) => Print[] } = {}) {
  const each = over.each ?? ((minute: number): Print[] => [30_000, 60_000, 200_000, 2e6].map((usd, i) => ({ id: i % 2 ? 'b' : 'a', t: minute * M + i, price: 100, usd, side: 'buy' })));
  const at = { now: 1_000, clock: NOW, coin: 'BTC', revision: 'r', asked: [] as number[][], told: 0, aborted: 0 };
  let out: ((ok: boolean) => void)[] = [];
  const slices = new RowSlices({
    ask: (starts, ms, min, signal) => new Promise<readonly Slice[]>((resolve, reject) => {
      assert.deepEqual([ms, min], [M, 25_000], 'everyone\'s orders of a minute from the smallest size recorded, whichever row asks');
      at.asked.push(starts.map(t => t / M)); signal.addEventListener('abort', () => { at.aborted++; reject(new Error('let go')); });
      out.push(ok => { if (ok) resolve(starts.map(t => ({ prints: each(t / M), floor: over.floor ?? 25_000 }))); else reject(new Error('no answer')); });
    }),
    coin: () => at.coin, revision: () => at.revision, now: () => at.now, clock: () => at.clock, told: () => { at.told++; },
  });
  const settle = async (ok = true): Promise<void> => { const now = out; out = []; for (const o of now) o(ok); await new Promise(r => setTimeout(r, 0)); };
  const rest = async (ask: SliceAsk, plot: SlicePlot) => { let got = slices.want(ask, plot); at.now += 150; for (let i = 0; i < 60; i++) { got = slices.want(ask, plot); if (got.state !== 'reading') break; await settle(); } return got; };
  return { slices, at, settle, rest };
}
const row = (min: number, max: number, over: Partial<SliceAsk> = {}): SliceAsk => ({ key: `${min}`, from: T0, to: Infinity, min, max, ids: ['a', 'b'], least: 25_000, ...over });
/** A map with the price standing still, a px of it about four minutes. */
const PX = 4 * M + 77;
const map = (pxMs = PX, t0 = T0): SlicePlot => ({ key: `${pxMs}|${t0}`, at: t => { const x = (t - t0) / pxMs; return x >= 0 && x <= 1_080 ? { x, y: 200 } : null; } });

test('the minutes asked for are spread along the price\'s way: near every point of it, none on another, the first few over all of it', () => {
  // Flat for most of the time, then straight up: 500 minutes across, 100 going up as many px.
  const points = Array.from({ length: 600 }, (_, i) => ({ minute: i, x: i < 500 ? i : 500, y: i < 500 ? 0 : (i - 499) * 5 })), got = minutesFor(points, () => false, 10), dist = (a: number, b: number): number => Math.hypot(points[a]!.x - points[b]!.x, points[a]!.y - points[b]!.y);
  assert.ok(points.every((_, i) => got.some(m => dist(i, m) < 10)) && got.every((m, i) => got.slice(0, i).every(o => dist(m, o) >= 10)));
  assert.ok(got.filter(m => m >= 500).length > 0.8 * got.filter(m => m < 500).length, 'a move of 500 px in a sixth of the time has as many as 500 px of quiet');
  const first = got.slice(0, 8).sort((a, b) => a - b); assert.ok(first[0]! < 100 && first.at(-1)! > 450 && first.every((m, i) => !i || m - first[i - 1]! < 200), first.join());
  // What is held already counts: only the holes are asked for.
  const held = new Set(got.filter(m => m < 300)), more = minutesFor(points, m => held.has(m), 10); assert.ok(more.every(m => m >= 290) && more.length < got.length);
});

test('real orders from everywhere in the stretch, a lot at a time, and shown as they come', async () => {
  const m = page(), ask = row(25_000, 100_000); assert.deepEqual([m.slices.want(ask, map()).state, m.at.asked.length], ['reading', 0], 'nothing for a pointer passing over it');
  m.at.now += 150; m.slices.want(ask, map()); assert.equal(m.at.asked.length, 1); assert.equal(m.at.asked[0]!.length, 12); await m.settle(); assert.equal(m.at.told, 1);
  const some = m.slices.want(ask, map()), spanned = some.orders.map(o => o.t); assert.equal(some.state, 'reading'); assert.equal(some.orders.length, 2 * m.at.asked[0]!.length); assert.ok(Math.max(...spanned) - Math.min(...spanned) > 2.5 * DAY);
  const got = await m.rest(ask, map()), minutes = m.at.asked.flat(); assert.equal(got.state, 'ready'); assert.equal(new Set(minutes).size, minutes.length, 'none twice'); assert.ok(minutes.length > 80 && minutes.length < 180, `${minutes.length} of 4,320 minutes`);
  assert.deepEqual([got.mean, got.bare, got.floor], [45_000, 0, 25_000]); assert.ok(got.orders.every((o, i) => (o.usd === 30_000 || o.usd === 60_000) && (!i || got.orders[i - 1]!.usd >= o.usd)), 'its own, the largest first');
  assert.equal(m.slices.want(ask, map()).orders, got.orders, 'the same list while nothing changes');
  assert.ok(minutes.every(n => (n + 1) * M <= NOW - 2_000), 'the minute under way is not asked for');
});

test('the next such row is drawn from what is held, also while it comes; a map moved along asks for what came into view', async () => {
  const m = page(), one = row(25_000, 100_000), two = row(100_000, 500_000); m.slices.want(one, map()); m.at.now += 150; m.slices.want(one, map());
  m.slices.want(two, map()); assert.equal(m.at.aborted, 0, 'what is on its way is the next row\'s too'); await m.settle();
  await m.rest(two, map()); const n = m.at.asked.length, again = m.slices.want(one, map()); assert.deepEqual([again.state, m.at.asked.length], ['ready', n]);
  const back = await m.rest({ ...one, from: T0 - DAY }, map(PX, T0 - DAY)); assert.equal(back.state, 'ready'); assert.ok(m.at.asked.slice(n).flat().every(x => x * M < T0 + H), 'only the day that came into view');
  assert.ok(m.slices.want({ ...one, from: T0 + 6 * H }, map()).orders.every(o => o.t >= T0 + 6 * H), 'none from before its stretch');
  m.slices.leave(); m.slices.want(one, map(M)); m.at.now += 150; m.slices.want(one, map(M)); m.slices.leave(); assert.equal(m.at.aborted, 1, 'and nothing more once the pointer has left');
});

test('a lot is as many minutes as come in under a second: a busy server\'s first ones are on the map before it has answered dozens', async () => {
  const m = page(), ask = row(25_000, 100_000); m.slices.want(ask, map()); m.at.now += 150;
  for (const took of [6_000, 3_000, 400]) { m.slices.want(ask, map()); m.at.now += took; await m.settle(); }
  m.slices.want(ask, map()); const lots = m.at.asked.map(a => a.length); assert.deepEqual(lots.slice(0, 3), [12, 6, 6]); assert.ok(lots[3]! >= 10, 'and more again once it is quick');
});

test('another coin starts anew; a recording that changed is read again where it may have', async () => {
  const m = page(), ask = row(25_000, 100_000, { from: NOW - 6 * H }), near = map(M / 3, NOW - 6 * H); await m.rest(ask, near); const before = m.at.asked.flat();
  m.at.revision = 's'; await m.rest(ask, near); const again = m.at.asked.flat().slice(before.length); assert.ok(before.length > 80 && again.length >= 3 && again.length < 10 && again.every(n => n * M > NOW - 17 * M), `the last quarter of an hour: ${before.length}, ${again.map(n => NOW / M - n).join()}`);
  m.at.coin = 'ETH'; assert.equal(m.slices.want(ask, map()).orders.length, 0);
});

test('what cannot be read is said, and tried again after a quarter of a minute', async () => {
  const m = page(), ask = row(25_000, 100_000); m.slices.want(ask, map()); m.at.now += 150; m.slices.want(ask, map()); await m.settle(false);
  const got = m.slices.want(ask, map()); assert.deepEqual([got.state, m.at.asked.length], ['failed', 1]); assert.ok(got.wake > 14_000 && got.wake <= 15_000);
  m.at.now += 15_001; assert.equal(m.slices.want(ask, map()).state, 'reading'); assert.equal(m.at.asked.length, 2);
});

test('where no order of the row\'s size is kept one by one, that is said; and a minute hands on its largest alone, counted whole', async () => {
  const bare = await page({ floor: 150_000, each: () => [] }).rest(row(25_000, 100_000), map()); assert.deepEqual([bare.bare, bare.orders.length, bare.mean], [1, 0, 0]);
  const m = page({ each: minute => Array.from({ length: 500 }, (_, i) => ({ id: 'a', t: minute * M + i, price: 100, usd: 30_000 + i, side: 'buy' })) }), got = await m.rest(row(25_000, 100_000), map());
  assert.equal(got.orders.length, 60 * m.at.asked.flat().length); assert.equal(got.orders.at(-1)!.usd, 30_440); assert.equal(got.mean, 30_249.5);
});

// ---- Where they come from ---------------------------------------------------------------------------------------------------------------------------

test('the recording gives the orders of many short stretches in one pass over what it stored, and the ones still in memory with them', () => {
  const stored: StoredPrint[] = Array.from({ length: 3_000 }, (_, i): StoredPrint => ({ t: T0 + i * 20_000, id: 'a', side: 'buy', price: 100, usd: 25_000 + i * 100 })).concat({ t: T0 + 17 * H + 5_000, id: 'a', side: 'sell', price: 100, usd: 90_000 }), order = (t: number, usd: number, tradeId: string): unknown => ({ instrumentId: 'a', tradeId, side: 'sell', price: 100, notionalUsd: usd, sourceTimestamp: t });
  let passes = 0;
  const of = (each: boolean): PrintStore => ({ load: () => [], save: () => {}, close: () => {}, query: (from, to, min, limit) => stored.filter(p => p.t >= from && p.t < to && p.usd >= min).slice(-limit), ...(each ? { eachIn: (from: number, to: number, take: (p: StoredPrint) => void): void => { passes++; for (const p of stored) if (p.t >= from && p.t < to) take(p); } } : {}) });
  const starts = [T0 + 10 * H, T0 + 2 * H, T0 + 17 * H], got = [true, false].map(each => {
    const stream = new PrintStream(of(each), () => T0 + 18 * H); stream.ingest([order(T0 + 17 * H + 5_000, 90_000, '1'), order(T0 + 17 * H + 70_000, 95_000, '2'), order(T0 + 17 * H + 6_000, 26_000, '3')] as never);
    return stream.queryAt(starts, M, 30_000).map(p => [p.t - T0, p.usd]).sort((x, y) => x[0]! - y[0]!);
  });
  // Three each of the two stored minutes (an order every 20 s), and the one in memory that is large enough and in its minute, once though it is stored too.
  assert.deepEqual(got[0], [...[2, 10].flatMap(h => [0, 1, 2].map(i => [h * H + i * 20_000, 25_000 + (h * 180 + i) * 100])), [17 * H + 5_000, 90_000]]); assert.deepEqual(got[1], got[0], 'a store without that pass: asked for each'); assert.equal(passes, 1);
  assert.deepEqual(new PrintStream(of(true), () => T0 + 18 * H).queryAt([], M), []);
});

test('a page whose source has no such question asks for each minute, three at a time, and reads from each answer whether it is whole', async () => {
  let open = 0, most = 0; const asked: number[] = [];
  const rows = (from: number): Print[] => from === T0 ? Array.from({ length: 5_000 }, (_, i) => ({ id: 'a', t: from + i, price: 1, usd: 60_000 + i, side: 'buy' })) : [{ id: 'a', t: from, price: 1, usd: 30_000, side: 'buy' }];
  const source = { prints: async (from: number, to: number, min: number) => { assert.deepEqual([to - from, min], [M, 25_000]); asked.push(from); open++; most = Math.max(most, open); await new Promise(r => setTimeout(r, 1)); open--; return rows(from); } };
  const starts = Array.from({ length: 8 }, (_, i) => T0 + i * H), hub = { mapFirst: () => false, source }, at = (s: AbortSignal) => Hub.prototype.printsAt.call(hub as never, starts, M, 25_000, s);
  const got = await at(new AbortController().signal); assert.deepEqual([asked, most], [starts, 3]); assert.deepEqual(got.map(s => [s.prints[0]!.t, s.floor]), starts.map((t, i) => [t, i ? 25_000 : 60_000]));
  // Let go of, it asks for no more; and a source that has the question is asked once.
  asked.length = 0; const gone = new AbortController(), wait = at(gone.signal); gone.abort(); await assert.rejects(wait); assert.equal(asked.length, 3);
  let once = 0; await Hub.prototype.printsAt.call({ mapFirst: () => false, source: { ...source, printsAt: async () => { once++; return []; } } } as never, starts, M, 25_000, new AbortController().signal); assert.deepEqual([once, asked.length], [1, 3]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { LAG_FLOOR_MS, TAPE_EVERY_MS, TAPE_KEPT, TAPE_MISSING_MS, TAPE_SOON_MS, TapeClock, TraderTape, readTapeFile, traderTapeUrls, type TapeFile } from '../src/app/trader-tape.ts';
import type { LiqAnswer } from '../src/app/liq-history.ts';

const T = 1_797_970_000_000;
type Raw = [number, 0 | 1, number, number, number, number];
const file = (over: Record<string, unknown> = {}, orders: Raw[] = []): Record<string, unknown> => ({
  v: 1, coin: 'BTC', order: ['dt', 'buy', 'usd', 'price', 'pnl', 'size'], pnl: [8, 9, 10, 11, 12, 13, 14, 15], size: [16, 1, 2, 3, 4, 5, 6, 7],
  run: T - 60_000, at: T + 2_000, to: T, from: T - 58_000, labels: T - 100_000, holes: [], first: 0, t: T - 10_000, orders, ...over,
});
const read = (over: Record<string, unknown> = {}, orders: Raw[] = []): TapeFile => { const f = readTapeFile(file(over, orders)); assert.ok(f); return f; };
const some = (n: number, dt = 100): Raw[] => Array.from({ length: n }, (_, i): Raw => [i * dt, i % 2 ? 1 : 0, 100 + i, 45_000, i % 8, i % 8]);
const URL_ = 'https://x.test/v1/btc/liquidations.json';

test('the two files stand beside the levels file', () => {
  assert.deepEqual(traderTapeUrls(URL_), { tail: 'https://x.test/v1/plus/btc/live-tape.json', start: 'https://x.test/v1/plus/btc/live-tape-start.json' });
  assert.equal(traderTapeUrls('https://x.test/other.json'), null);
});

test('a file is read as the service writes it, and anything else is refused whole', () => {
  const f = read({}, [[0, 1, 1543, 45456, 2, 2], [808, 0, 27, 45455, -1, -1]]);
  assert.deepEqual(f.orders, [{ t: T - 10_000, buy: true, usd: 1543, price: 45456, pnl: 2, size: 2 }, { t: T - 9_192, buy: false, usd: 27, price: 45455, pnl: -1, size: -1 }]);
  const bad: Record<string, unknown>[] = [{ v: 2 }, { coin: 'ETH' }, { pnl: [15, 14, 13, 12, 11, 10, 9, 8] }, { size: [1, 2, 3, 4, 5, 6, 7, 16] }, { order: ['dt', 'buy', 'usd', 'price', 'size', 'pnl'] }, { first: -1 }, { to: null }, { holes: [[5, 1]] },
    { orders: [[0, 2, 1, 45_000, 0, 0]] }, { orders: [[0, 1, 1, 0, 0, 0]] }, { orders: [[0, 1, 1, 45_000, 8, 0]] }, { orders: [[0, 1, 1, 45_000, 0]] }, { orders: [[0, 1, -5, 45_000, 0, 0]] }];
  for (const over of bad) assert.equal(readTapeFile(file(over)), null, JSON.stringify(over));
  assert.equal(readTapeFile(null), null); assert.equal(readTapeFile('x'), null);
});

const reader = (answers: (url: string) => LiqAnswer | null): { tape: TraderTape; asked: string[]; run: (ms: number) => Promise<void>; at: () => number } => {
  let now = T + 3_000; const asked: string[] = [], waits: { at: number; fn: () => void }[] = [];
  const tape = new TraderTape(async url => { asked.push(url.includes('start') ? 'start' : 'tail'); const a = answers(url); if (!a) throw new Error('down'); return a; }, () => 'pass', () => URL_, () => {},
    { now: () => now, after: (ms, fn) => { const w = { at: now + ms, fn }; waits.push(w); return () => { const i = waits.indexOf(w); if (i >= 0) waits.splice(i, 1); }; } });
  const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  return { tape, asked, at: () => now, run: async ms => { const end = now + ms; await settle(); for (;;) { waits.sort((a, b) => a.at - b.at); const w = waits[0]; if (!w || w.at > end) break; waits.shift(); now = w.at; w.fn(); await settle(); } now = end; } };
};
const ok = (body: unknown): LiqAnswer => ({ status: 200, body });

test('it reads the long file once, then the short one, and each order once', async () => {
  const every = some(60);
  let upTo = 30;
  const r = reader(url => ok(file({ first: url.includes('start') ? 0 : 20, t: T - 10_000 + (url.includes('start') ? 0 : 2_000), at: T + upTo * 100, to: T - 10_000 + upTo * 100 },
    every.slice(url.includes('start') ? 0 : 20, upTo).map((o): Raw => [o[0] - (url.includes('start') ? 0 : 2_000), o[1], o[2], o[3], o[4], o[5]]))));
  r.tape.setActive(true);
  await r.run(300); upTo = 45; await r.run(TAPE_EVERY_MS); upTo = 60; await r.run(TAPE_EVERY_MS);
  assert.equal(r.asked[0], 'start'); assert.ok(r.asked.slice(1).every(a => a === 'tail'), 'the long file is not read again');
  assert.deepEqual(r.tape.orders.map(o => o.usd), every.map(o => o[2]), 'each order once, in order');
  assert.deepEqual(r.tape.orders.map(o => o.n), every.map((_, i) => i));
  assert.deepEqual(r.tape.gaps, []);
  const before = r.asked.length;
  r.tape.setActive(false); await r.run(20_000);
  assert.equal(r.asked.length, before, 'out of sight nothing is asked');
});

test('the reads fall in just behind the writes, wherever they began', async () => {
  // The service writes every 2 s; the page's first read comes 1.7 s after a write.
  const wrote = (): number => Math.floor((r.at() - T) / 2_000), seen: number[] = [];
  const r = reader(url => { const k = wrote(), at = T + k * 2_000; if (!url.includes('start') && !seen.includes(k)) { seen.push(k); behind.push(r.at() - at); } return ok(file({ at, to: at - 2_000, from: at - 60_000 })); }), behind: number[] = [];
  await r.run(700 + 2_000); // (the reader's clock starts 3 s in)
  r.tape.setActive(true); await r.run(120_000);
  const late = behind.slice(-20), reads = r.asked.length;
  assert.ok(Math.max(...late) <= TAPE_SOON_MS, `at most half a second behind a write: ${late.join()}`);
  assert.ok(reads <= 120 / 2 * 1.35, `and few reads more than there are files: ${reads}`);
  assert.equal(seen.length, new Set(seen).size); assert.ok(seen.length >= 58, `no file missed: ${seen.length}`);
});

test('orders that went by are looked for in the long file, and what is not there either is a gap', async () => {
  let first = 0, n = 10, startFirst = 0;
  const r = reader(url => { const at = url.includes('start') ? startFirst : first; return ok(file({ first: at, t: T + at * 100, at: T + (at + n) * 100 + 2_000, to: T + (at + n) * 100, from: T + at * 100 }, some(n))); });
  r.tape.setActive(true); await r.run(100);
  assert.equal(r.tape.orders.length, 10);
  // The short file begins past what was read: the long one still holds the rest.
  first = 25; startFirst = 5; n = 25; await r.run(TAPE_EVERY_MS);
  assert.deepEqual(r.asked, ['start', 'tail', 'start', ...r.asked.slice(3)]);
  // (0 to 9 held, 5 to 29 of the long file, 25 to 49 of the short one after it.)
  assert.deepEqual(r.tape.orders.map(o => (o.t - T) / 100), Array.from({ length: 50 }, (_, i) => i), 'nothing lost, nothing twice'); assert.deepEqual(r.tape.gaps, []);
  // Neither holds it.
  first = 100; startFirst = 90; n = 10; await r.run(2 * TAPE_EVERY_MS);
  assert.deepEqual([...r.tape.gaps], [{ from: T + 5_000, to: T + 9_000 }]);
});

test('another run of the service numbers anew: what is held is not told twice, and the time between is a gap', () => {
  const tape = reader(() => null).tape;
  tape.take(read({ to: T }, some(5)), T + 2_000);
  tape.take(read({ run: T + 1_000, at: T + 9_000, to: T + 7_000, from: T + 4_000, first: 0, t: T + 4_000 }, some(3)), T + 9_000);
  assert.equal(tape.orders.length, 8);
  // The hole under way comes again longer in every file: one stretch.
  tape.take(read({ run: T + 1_000, at: T + 11_000, to: T + 9_000, from: T + 4_000, first: 0, t: T + 4_000, holes: [[T + 8_000, T + 9_000]] }, some(3)), T + 11_000);
  tape.take(read({ run: T + 1_000, at: T + 13_000, to: T + 11_000, from: T + 4_000, first: 0, t: T + 4_000, holes: [[T + 8_000, T + 11_000]] }, some(3)), T + 13_000);
  assert.deepEqual(tape.gaps, [{ from: T, to: T + 4_000 }, { from: T + 8_000, to: T + 11_000 }]);
  assert.equal(tape.orders.length, 8);
});

test('an older copy of a file changes nothing', () => {
  const tape = reader(() => null).tape;
  tape.take(read({ at: T + 4_000, to: T + 2_000 }, some(8)), T + 4_000);
  tape.take(read({ at: T + 2_000, to: T }, some(5)), T + 5_000);
  assert.equal(tape.orders.length, 8); assert.deepEqual(tape.gaps, []);
});

test('a service without the file is asked once a minute, a refusal not again', async () => {
  const missing = reader(() => ({ status: 404, body: null }));
  missing.tape.setActive(true); await missing.run(TAPE_MISSING_MS - 1_000);
  assert.equal(missing.tape.state, 'missing'); assert.equal(missing.asked.length, 1);
  await missing.run(2_000); assert.equal(missing.asked.length, 2);
  const refused = reader(() => ({ status: 403, body: { error: 'plus_required' } }));
  refused.tape.setActive(true); await refused.run(60_000);
  assert.equal(refused.tape.state, 'refused'); assert.equal(refused.asked.length, 1);
  refused.tape.accessChanged(); await refused.run(100);
  assert.equal(refused.asked.length, 2, 'a renewed pass is tried');
  const down = reader(() => null);
  down.tape.setActive(true); await down.run(100); assert.equal(down.tape.state, 'failed');
});

test('it holds a bounded number of orders, and says from when they are whole', () => {
  const tape = reader(() => null).tape;
  for (let k = 0; k < 9; k++) tape.take(read({ first: k * 4_000, t: T + k * 40_000, at: T + (k + 1) * 40_000 + 2_000, to: T + (k + 1) * 40_000 }, some(4_000, 10)), T + (k + 1) * 40_000 + 2_000);
  assert.ok(tape.orders.length <= TAPE_KEPT); assert.ok(tape.epoch >= 1);
  assert.ok(tape.since > T); assert.ok(tape.orders.every(o => o.t >= tape.since));
});

test('the playhead lets orders out by their own time, evenly, and never stands for want of a file', () => {
  // A file every 2 s, late by 1.2 to 1.9 s of delivery: orders 50 ms apart come out one after another, none of them in lumps.
  const clock = new TapeClock();
  const late = [1_200, 1_500, 1_300, 1_900, 1_400, 1_250, 1_700];
  const arrivals = Array.from({ length: 60 }, (_, i) => ({ to: T + i * 2_000, now: T + i * 2_000 + 2_000 + late[i % late.length]! }));
  let next = 0, last = NaN, stood = 0, most = 0, moved = 0;
  for (let now = arrivals[0]!.now; now < arrivals.at(-1)!.now; now += 16) {
    while (next < arrivals.length && arrivals[next]!.now <= now) { clock.arrived(arrivals[next]!.to, now); next++; }
    const head = clock.step(now);
    if (now > T + 60_000) { const d = head - last; if (d <= 0) stood++; most = Math.max(most, d); moved += d; }
    last = head;
  }
  assert.equal(stood, 0, 'it never stood still once it knew the files');
  assert.ok(most <= 16 * 1.1, `never faster than a tenth over the clock: ${most} ms in 16`);
  assert.ok(moved > 0);
  assert.ok(clock.lag < 6_500, `as little behind as the files allow: ${clock.lag}`); assert.ok(clock.lag >= LAG_FLOOR_MS);
});

/** A service that writes the short file every 2 s and the long one every 15 s (an edge may keep it 10 s more), an order every 100 ms; the page draws every 50 ms. */
const running = (): { r: ReturnType<typeof reader>; draw: (ms: number) => Promise<void>; behind: () => number } => {
  const r = reader(url => {
    const start = url.includes('start'), at = start ? Math.floor((r.at() - T) / 15_000) * 15_000 + T - 10_000 : Math.floor((r.at() - T) / 2_000) * 2_000 + T;
    const to = at - 2_000, last = Math.floor((to - T) / 100) + 1_000, first = Math.max(0, start ? 0 : last - 600);
    return ok(file({ at, to, first, from: at - (start ? 600_000 : 60_000), t: T - 100_000 + first * 100 }, Array.from({ length: Math.max(0, last - first) }, (_, i): Raw => [i * 100, 1, 1, 45_000, 0, 0])));
  });
  const draw = async (ms: number): Promise<void> => { for (let gone = 0; gone < ms; gone += 50) { await r.run(50); r.tape.release(r.at()); } };
  return { r, draw, behind: () => r.at() - r.tape.orders[r.tape.out - 1]!.t };
};

test('it begins as near the market as the short files are, however old the long one was', async () => {
  const { r, draw, behind } = running();
  await r.run(20_000); r.tape.setActive(true); await draw(6_000);
  assert.ok(behind() < 6_500, `${behind()} ms behind six seconds after it was opened`);
  await draw(30_000); assert.ok(behind() < 6_500, `${behind()} ms behind later`);
});

test('left and come back to, it goes on near the market, also when a frame is drawn before the first file', async () => {
  for (const away of [3_000, 7_000, 9_000, 20_000, 45_000, 300_000]) {
    const { r, draw, behind } = running();
    await r.run(20_000); r.tape.setActive(true); await draw(20_000);
    r.tape.setActive(false); await r.run(away); r.tape.release(r.at());
    r.tape.setActive(true); r.tape.release(r.at()); await draw(6_000);
    assert.ok(Number.isFinite(r.tape.clock.head), `away ${away}: the playhead is a moment`);
    const out = r.tape.out; await draw(4_000);
    assert.ok(r.tape.out > out, `away ${away}: orders go on coming`); assert.ok(behind() < 7_000, `away ${away}: ${behind()} ms behind`);
    assert.equal(r.tape.gaps.length, 0, `away ${away}: the long file holds what went by`);
  }
});

test('a page whose timers slept is back near the market with the next files', () => {
  // Fifteen seconds without a read: a laptop's nap, a stalled line.
  const clock = new TapeClock(); let now = T + 2_200;
  for (let i = 0; i < 20; i++, now += 2_000) { clock.arrived(now - 2_200, now); clock.step(now); }
  const before = clock.lag; now += 15_000; clock.arrived(now - 2_200, now); clock.step(now);
  assert.ok(clock.lag < before + 1_000, `one long silence does not set the lag: ${before} to ${clock.lag}`);
});

test('a long file older than what is held is not asked for again and again', async () => {
  // The short file jumps past what is held, and the long one is a stale copy.
  let first = 0, at = T;
  const r = reader(url => ok(url.includes('start') ? file({ at: T, to: T - 2_000, first: 0 }, some(10)) : file({ at, to: at - 2_000, first }, some(10))));
  r.tape.setActive(true); await r.run(2_000); at += 4_000; first = 10; await r.run(2_000); at += 4_000; first = 500;
  const before = r.asked.length; await r.run(10_000);
  assert.ok(r.asked.length - before <= 14, `${r.asked.length - before} reads in ten seconds`);
});

test('orders leave in the order they were told, a straggler among later ones without moving those out', () => {
  const tape = reader(() => null).tape;
  tape.take(read({ to: T, t: T - 10_000 }, [[0, 1, 1, 45_000, 0, 0], [5_000, 1, 2, 45_000, 0, 0], [1_000, 1, 3, 45_000, 0, 0]]), T + 2_000);
  let now = T + 2_000; for (let i = 0; i < 2_000 && tape.out < 3; i++) tape.release(now += 16);
  assert.equal(tape.out, 3); assert.deepEqual(tape.orders.slice(0, tape.out).map(o => o.usd), [1, 2, 3]);
});

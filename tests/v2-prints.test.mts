import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PRINT_FLOOR_USD, PrintStream, toWire } from '../src/server/v2/prints.mts';
import { largestPrints, PrintStream as SharedPrintStream, type Print, type PrintStore } from '../src/shared/prints.ts';

const MIN = 60_000, T0 = 1_800_000_000_000;
const trade = (tradeId: string, side: string, usd: number, t: number, instrumentId = 'x:BTC') => ({ instrumentId, tradeId, side, price: 85_000, notionalUsd: usd, sourceTimestamp: t });

test('only trades at or above the floor are kept, each venue trade id once, oldest first', () => {
  const stream = new PrintStream(null, () => T0);
  const added = stream.ingest([trade('1', 'buy', PRINT_FLOOR_USD, T0 + 3), trade('2', 'sell', PRINT_FLOOR_USD - 1, T0 + 2), trade('3', 'sell', 1_000_000, T0 + 1), trade('1', 'buy', 5_000_000, T0 + 9)]);
  assert.deepEqual(added.map(p => [p.t - T0, p.side, p.usd]), [[1, 'sell', 1_000_000], [3, 'buy', PRINT_FLOOR_USD]], 'a repeated trade id and a small trade are dropped');
  assert.deepEqual(stream.ingest([trade('3', 'sell', 1_000_000, T0 + 1)]), [], 'already seen');
  assert.equal(stream.ingest([trade('3', 'sell', 1_000_000, T0 + 1, 'y:BTC')]).length, 1, 'ids are per instrument');
  assert.deepEqual(stream.ingest([{ instrumentId: 'x:BTC', tradeId: 'q', side: 'hold', price: 1, notionalUsd: 9e9, sourceTimestamp: T0 }, { tradeId: 'r', side: 'buy', price: 1, notionalUsd: 9e9 }, trade('s', 'buy', NaN, T0)]), [], 'malformed rows are ignored');
});

test('fresh prints are handed out once and the wire form is compact', () => {
  const stream = new PrintStream(null, () => T0);
  stream.ingest([trade('a', 'buy', 100_000, T0)]);
  const fresh = stream.takeFresh();
  assert.equal(fresh.length, 1); assert.deepEqual(toWire(fresh[0]!), [T0, 'x:BTC', 'buy', 85_000, 100_000]);
  assert.deepEqual(stream.takeFresh(), []);
});

test('queries select a window and a size, and keep the newest when there are too many', () => {
  const stream = new PrintStream(null, () => T0 + 10 * MIN);
  stream.ingest(Array.from({ length: 10 }, (_, i) => trade(String(i), i % 2 ? 'sell' : 'buy', 30_000 + i * 10_000, T0 + i * MIN)));
  assert.equal(stream.query(T0, T0 + 10 * MIN).length, 10);
  assert.deepEqual(stream.query(T0 + 2 * MIN, T0 + 5 * MIN).map(p => (p.t - T0) / MIN), [2, 3, 4], 'from is inclusive, to exclusive');
  assert.ok(stream.query(T0, T0 + 10 * MIN, 100_000).every(p => p.usd >= 100_000));
  assert.deepEqual(stream.query(T0, T0 + 10 * MIN, PRINT_FLOOR_USD, 3).map(p => (p.t - T0) / MIN), [7, 8, 9], 'the newest survive a limit');
});

test('some of the orders are asked for by their sizes and their markets: the largest of those, from memory and from the store alike', () => {
  const old: Print[] = [300_000, 700_000, 150_000, 400_000].map((usd, i) => ({ t: T0 - 30 * 3_600_000 + i, id: i === 3 ? 'y:BTC' : 'x:BTC', side: 'buy', price: 1, usd })), asked: unknown[] = [];
  const store = { load: () => [], save: () => undefined, prune: () => undefined, close: () => undefined, query: (from: number, to: number, min: number, limit: number, only?: { max: number; ids: readonly string[] }) => { asked.push(only); return largestPrints(old.filter(p => p.t >= from && p.t < to && p.usd >= min && !(only && (p.usd >= only.max || !only.ids.includes(p.id)))), limit); } } as unknown as PrintStore;
  const stream = new SharedPrintStream(store, () => T0);
  stream.ingest([trade('a', 'buy', 200_000, T0 - 3), trade('b', 'sell', 500_000, T0 - 2), trade('c', 'sell', 450_000, T0 - 1, 'z:BTC'), trade('d', 'sell', 90_000, T0 - 1)]);
  const only = { max: 500_000, ids: ['x:BTC', 'y:BTC'] };
  assert.deepEqual(stream.query(T0 - 48 * 3_600_000, T0, 100_000, 100, only).map(p => p.usd), [300_000, 150_000, 400_000, 200_000]);
  assert.deepEqual(stream.query(T0 - 48 * 3_600_000, T0, 100_000, 2, only).map(p => p.usd), [300_000, 400_000], 'the largest of its own, whatever larger ones there are');
  assert.deepEqual(asked, [only, only]); assert.equal(stream.query(T0 - 10, T0, 100_000).length, 3, 'everyone\'s as before');
});

test('prints survive a restart, older ones come from the database, and expired ones are dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hlm-prints-'));
  const file = path.join(dir, 'p.sqlite');
  try {
    let now = T0;
    const first = new PrintStream(file, () => now);
    first.ingest([trade('a', 'buy', 200_000, T0 - 8 * 24 * 3_600_000), trade('b', 'sell', 300_000, T0 - 30 * MIN), trade('c', 'buy', 400_000, T0 - 5 * MIN)]);
    first.flush();
    const db = new DatabaseSync(file);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM prints').get() as { n: number }).n, 2, 'the week-old print was pruned on write');
    db.close();
    first.close();
    now += MIN;
    const again = new PrintStream(file, () => now);
    assert.deepEqual(again.query(T0 - 40 * MIN, T0).map(p => [p.id, p.side, p.usd]), [['x:BTC', 'sell', 300_000], ['x:BTC', 'buy', 400_000]]);
    assert.deepEqual(again.takeFresh(), [], 'reloaded prints are history, not news');
    assert.deepEqual(again.ingest([trade('c', 'buy', 400_000, T0 - 5 * MIN)]), [], 'a trade the feed repeats after a restart is recognised by its content');
    assert.equal(again.ingest([trade('d', 'buy', 400_000, T0)]).length, 1, 'a genuinely new one is not');
    again.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a window is found in memory by a binary search: the same answers as a walk of every print, batches out of order and shared milliseconds', () => {
  let seed = 11;
  const rand = (): number => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
  const stream = new PrintStream(null, () => T0 + 400 * MIN);
  const all: Print[] = [];
  let id = 0;
  for (let batch = 0; batch < 60; batch++) {
    // A batch reaches back up to an hour before the newest (feeds interleave), and a few share a millisecond with the one before.
    const rows = Array.from({ length: 50 }, () => {
      const t = all.length && rand() < 0.1 ? all[all.length - 1]!.t : T0 + Math.floor((batch * 5 + rand() * 60 - 60) * MIN + rand() * MIN);
      return trade(String(id++), rand() < 0.5 ? 'buy' : 'sell', PRINT_FLOOR_USD + Math.floor(rand() * 2_000_000), t);
    });
    for (const p of stream.ingest(rows)) all.push(p);
  }
  // A stable sort of what was taken, in the order it was taken: the order memory keeps for prints of one millisecond.
  const ordered = [...all].sort((a, b) => a.t - b.t);
  const key = (p: Print): string => `${p.t}|${p.usd}|${p.side}`;
  for (let k = 0; k < 400; k++) {
    const edge = ordered[Math.floor(rand() * ordered.length)]!.t;
    const from = rand() < 0.3 ? edge : T0 + Math.floor((rand() * 380 - 70) * MIN), to = rand() < 0.3 ? from + 1 : from + Math.floor(rand() * 90 * MIN);
    const min = rand() < 0.5 ? PRINT_FLOOR_USD : PRINT_FLOOR_USD + Math.floor(rand() * 1_500_000), limit = rand() < 0.3 ? 1 + Math.floor(rand() * 20) : 5_000;
    const walked = largestPrints(ordered.filter(p => p.t >= from && p.t < to && p.usd >= min), limit);
    assert.deepEqual(stream.query(from, to, min, limit).map(key), walked.map(key), `[${from - T0}, ${to - T0}) from ${min}, ${limit}`);
  }
});
/** A store that answers as the server's SQLite store does (`ORDER BY usd DESC, t DESC, rowid DESC LIMIT`, then back in time order), and counts its reads. */
function sqliteLike(rows: readonly Print[], memory: readonly Print[], onRead: (from: number, to: number, minUsd: number) => void = () => {}): PrintStore {
  const held = rows.map((p, r) => ({ p, r }));
  return {
    load: () => memory.map(p => ({ ...p })),
    save: () => {},
    query(from, to, minUsd, limit, only) {
      onRead(from, to, minUsd);
      return held.filter(({ p }) => p.t >= from && p.t < to && p.usd >= minUsd && (!only || p.usd < only.max && only.ids.includes(p.id))).sort((a, b) => b.p.usd - a.p.usd || b.p.t - a.p.t || b.r - a.r).slice(0, limit)
        .sort((a, b) => a.p.t - b.p.t || a.r - b.r).map(({ p }) => ({ ...p }));
    },
    close: () => {},
  };
}

test('a paced question gives what one read gives, the store read an hour at a time from the smallest print that can still be kept', async () => {
  // Thirty hours of prints, each its own size (so which are kept at a limit is never a tie) and many sharing a millisecond; memory holds the
  // newest, some of the millisecond it begins at among them and some not (the store answers those).
  let seed = 11; const random = (): number => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; };
  const sizes = Array.from({ length: 6_000 }, (_, i) => PRINT_FLOOR_USD + 13 * i).sort(() => random() - 0.5);
  const rows: Print[] = sizes.map((usd, i) => ({ t: T0 + Math.floor(random() * 30 * 60) * MIN / 60 * (i % 7 === 0 ? 0 : 1) + Math.floor(random() * 30) * 60 * MIN, id: i % 3 ? 'x:BTC' : 'y:BTC', side: (i % 2 ? 'buy' : 'sell') as Print['side'], price: 85_000 + i, usd }))
    .sort((a, b) => a.t - b.t);
  const boundary = rows[rows.length - 400]!.t, sameMs = rows.filter(p => p.t === boundary);
  const memory = [...sameMs.slice(Math.floor(sameMs.length / 2)), ...rows.filter(p => p.t > boundary)];
  const stream = new SharedPrintStream(sqliteLike(rows, memory), () => T0 + 31 * 60 * MIN, 7 * 24 * 60 * MIN);
  const cases: [number, number, number, number][] = [[T0, T0 + 31 * 60 * MIN, PRINT_FLOOR_USD, 5_000], [T0 - 60 * MIN, T0 + 40 * 60 * MIN, PRINT_FLOOR_USD, 100], [boundary - 60 * MIN, boundary + 1, PRINT_FLOOR_USD, 50], [boundary, boundary + 60 * MIN, 50_000, 7]];
  for (let i = 0; i < 30; i++) {
    const from = T0 + Math.floor(random() * 32 * 60) * MIN - 60 * MIN, to = from + Math.ceil(random() * 32 * 60) * MIN;
    cases.push([from, to, PRINT_FLOOR_USD + Math.floor(random() * 40_000), [1, 9, 120, 1_500, 5_000][i % 5]!]);
  }
  for (const [from, to, min, limit] of cases) {
    const pauses: number[] = [];
    const paced = await stream.queryPaced(from, to, min, limit, async () => { pauses.push(1); });
    assert.deepEqual(paced, stream.query(from, to, min, limit), `[${from - T0}, ${to - T0}) from ${min} at ${limit}`);
    const only = { max: min + 30_000, ids: ['y:BTC'] }, some = await stream.queryPaced(from, to, min, limit, undefined, only);
    assert.deepEqual(some, stream.query(from, to, min, limit, only));
    assert.deepEqual(some, largestPrints(rows.filter(p => p.t >= from && p.t < to && p.usd >= min && p.usd < only.max && p.id === 'y:BTC'), limit), 'its own largest');
  }
});

test('a paced question lets other work run while the store reads, and prints arriving meanwhile do not change its answer', async () => {
  const spin = (ms: number): void => { const end = performance.now() + ms; while (performance.now() < end) { /* a slow read */ } };
  const rows: Print[] = Array.from({ length: 400 }, (_, i) => ({ t: T0 + i * 3 * MIN, id: 'x:BTC', side: 'buy', price: 85_000, usd: PRINT_FLOOR_USD + 17 * ((i * 7_919) % 2_000) }));
  const reads: [number, number][] = [];
  const stream = new SharedPrintStream(sqliteLike(rows, rows.slice(-40), (from, to) => { reads.push([from, to]); spin(25); }), () => T0 + 1_200 * MIN);
  const want = stream.query(T0, T0 + 1_200 * MIN, PRINT_FLOOR_USD, 100);
  reads.length = 0;
  let pauses = 0, n = 0;
  const paced = await stream.queryPaced(T0, T0 + 1_200 * MIN, PRINT_FLOOR_USD, 100, async () => {
    pauses++;
    // Memory takes new prints meanwhile; none is in the window asked.
    stream.ingest([{ instrumentId: 'x:BTC', tradeId: `late-${n++}`, side: 'sell', price: 85_000, notionalUsd: 9e9, sourceTimestamp: T0 + 2_000 * MIN }]);
  });
  assert.deepEqual(paced, want);
  assert.ok(pauses >= reads.length - 1 && pauses > 0, `${pauses} turns for ${reads.length} hours`);
  // The hours newest first, each a whole hour of the clock but the ends.
  assert.ok(reads.every(([from, to], i) => to - from <= 60 * MIN && (i === 0 || to === reads[i - 1]![0])));
  assert.equal(reads.at(-1)![0], T0);
  // A window longer than any the routes pass is read as `query` reads it.
  reads.length = 0;
  assert.deepEqual(await stream.queryPaced(0, T0 + 1_200 * MIN, PRINT_FLOOR_USD, 100), stream.query(0, T0 + 1_200 * MIN, PRINT_FLOOR_USD, 100));
  assert.equal(reads.length, 2, 'one read each');
});

test('a paced question reads the store from the smallest print memory alone would keep, when memory holds as many as asked', async () => {
  const rows: Print[] = Array.from({ length: 400 }, (_, i) => ({ t: T0 + i * 3 * MIN, id: 'x:BTC', side: 'buy', price: 85_000, usd: PRINT_FLOOR_USD + 17 * ((i * 7_919) % 2_000) }));
  const memory = rows.slice(-40), floors: number[] = [], top = memory.map(p => p.usd).sort((a, b) => b - a);
  const stream = new SharedPrintStream(sqliteLike(rows, memory, (_from, _to, minUsd) => { floors.push(minUsd); }), () => T0 + 1_200 * MIN);
  // Memory holds 40 prints of the window, five of them from top[4] up: as many as asked or more, the first hour is read from the smallest of
  // memory's that would be kept; fewer, from the question's own size.
  const cases: [number, number, number][] = [[PRINT_FLOOR_USD, 10, top[9]!], [PRINT_FLOOR_USD, 100, PRINT_FLOOR_USD], [top[4]! - 1, 3, top[2]!], [top[4]! - 1, 6, top[4]! - 1]];
  for (const [min, limit, first] of cases) {
    const want = stream.query(T0, T0 + 1_200 * MIN, min, limit);
    floors.length = 0;
    assert.deepEqual(await stream.queryPaced(T0, T0 + 1_200 * MIN, min, limit), want, `from ${min} at ${limit}`);
    assert.equal(floors[0], first, `the first hour from ${min} at ${limit}`);
  }
});

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLocalServer } from '../src/server/http.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { HistoryStore } from '../src/server/history.mts';
import { addRows, addTotals, eachFlowMinute, liquidationsIn, printsIn, readChartFile, type OlderBars } from '../src/app/archive/chart-files.ts';
import { decodeHour } from '../src/shared/history-hour.ts';
import { decodeOrderDay, encodeOrderDay, emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { encodeDay, decodeDay } from '../src/rtb/archive/daily-input.mts';
import { writeOrderflowFiles } from '../src/rtb/orderflow/chart-writer.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { orderflowReader } from '../src/rtb/server/archive-reader.mts';

const M = 60_000, H = 60 * M, DAY = 24 * H, T = Date.UTC(2026, 0, 1), A = 'gateio:BTC_USDT', B = 'binance:BTCUSDT';
const buffer = (bytes: Uint8Array) => Uint8Array.from(bytes).buffer;
function day(at: number) {
  const d = emptyOrderDay(at);
  d.footprint.push({ inst: A, t: at, step: 10, bins: [[100, 103.12500000001, 7, 2, 1]], stats: null },
    { inst: B, t: at + 2 * M, step: 20, bins: [[50, 20, 32]], stats: null });
  const seconds = new Float32Array(180); seconds[0] = 4; seconds[120 + 9] = 1001;
  d.flow.push({ inst: A, t: at, seconds: Buffer.from(seconds.buffer).toString('base64') });
  d.prints.push({ id: A, t: at + 10, side: 'sell', price: 1000, usd: 30001.001, n: 2, lo: 999, hi: 1001 });
  d.liquidations.push({ id: B, t: at + 20, side: 'long', price: 1000, usd: 444.25, reported: 1002, kind: 'bankruptcy' });
  d.absorption.push({ id: A, t0: at + 1, side: 'buy', price: 1000, steps: [[1.1, 2000, 4, at, at + 1]] });
  d.absorptionMinutes.push({ id: A, t: at, n: 2, mean: 3, m2: 4, floor: 5 });
  d.oi.push({ instrument_id: B, interval_ms: M, bucket_start: at, bucket_end: at + M, close_base: 7.123456789, close_quote: 7501, last_observation_timestamp: at + 50000, high_base: 8.125 });
  return d;
}

test('exact daily inputs round trip and publishing another day leaves the first byte-identical', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-test-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const first = day(T), second = day(T + DAY);
  assert.deepEqual(decodeOrderDay(encodeOrderDay(first)), first);
  assert.deepEqual(decodeOrderDay(encodeOrderDay(second)), second);
  assert.throws(() => decodeOrderDay(encodeOrderDay(first).subarray(0, -1)));
  writeOrderDay(root, first);
  const one = publishOrderflow(root)!;
  const old = readFileSync(join(root, 'snapshots', one.generation, `btc/cbars/${T}.bin`));
  const pointer = readFileSync(join(root, 'current.json'));
  mkdirSync(join(root, 'snapshots', 'staging-ABC123'));
  assert.deepEqual(publishOrderflow(root), one);
  assert.ok(!readdirSync(join(root, 'snapshots')).includes('staging-ABC123'));
  assert.deepEqual(readFileSync(join(root, 'current.json')), pointer);
  writeOrderDay(root, second);
  const newPath = join(root, 'days', readdirSync(join(root, 'days')).find(f => f.startsWith('2026-01-02.'))!);
  const input = readFileSync(newPath);
  writeFileSync(newPath, input.subarray(0, -1));
  assert.throws(() => publishOrderflow(root), /checksum/);
  assert.deepEqual(readFileSync(join(root, 'current.json')), pointer);
  writeFileSync(newPath, input);
  const two = publishOrderflow(root)!;
  assert.deepEqual([two.first, two.last], ['2026-01-01', '2026-01-02']);
  assert.deepEqual(readFileSync(join(root, 'snapshots', two.generation, `btc/cbars/${T}.bin`)), old);
  assert.equal(publishOrderflow(root, 1)!.first, '2026-01-02');
});

test('replacing a day keeps the published input readable until commit and prunes it only after publication', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-replace-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const original = day(T);
  writeOrderDay(root, original);
  const first = publishOrderflow(root)!;
  const oldName = first.inputs[0]!, pointer = readFileSync(join(root, 'current.json'));
  const replacement = day(T);
  replacement.liquidations.push({ id: A, t: T + 3 * M, side: 'short', price: 1001, usd: 777.5, reported: 1001, kind: 'fill' });
  writeOrderDay(root, replacement, { replace: true });
  assert.ok(existsSync(join(root, 'days', oldName)), 'published input stays on disk before commit');
  assert.deepEqual(readFileSync(join(root, 'current.json')), pointer);
  const readPublished = [];
  for await (const { data } of orderflowReader(root).days(T, T + DAY, { sections: ['footprint', 'liquidations'], ids: [A, B] })) readPublished.push(data);
  assert.equal(readPublished.length, 1);
  assert.equal(readPublished[0]!.liquidations.length, original.liquidations.length, 'published snapshot remains readable while replacement is pending');
  // A failed publication must leave the published input and pointer intact.
  const bad = day(T + DAY);
  writeOrderDay(root, bad);
  const badPath = join(root, 'days', readdirSync(join(root, 'days')).find(name => name.startsWith('2026-01-02.'))!);
  const saved = readFileSync(badPath);
  writeFileSync(badPath, saved.subarray(0, -1));
  assert.throws(() => publishOrderflow(root), /checksum/);
  assert.ok(existsSync(join(root, 'days', oldName)));
  assert.deepEqual(readFileSync(join(root, 'current.json')), pointer);
  writeFileSync(badPath, saved);
  // Successful publication switches the pointer to the replacement and then prunes the superseded input.
  const second = publishOrderflow(root)!;
  assert.notEqual(second.generation, first.generation);
  assert.ok(!second.inputs.includes(oldName));
  assert.ok(!existsSync(join(root, 'days', oldName)));
  assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations);
});

test('leftover duplicate inputs are resolved deterministically and repaired without blocking publication', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-duplicate-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeOrderDay(root, day(T));
  const first = publishOrderflow(root)!;
  const oldName = first.inputs[0]!;
  const next = day(T);
  next.liquidations.push({ id: A, t: T + 3 * M, side: 'short', price: 1001, usd: 888.5, reported: 1001, kind: 'fill' });
  writeOrderDay(root, next, { replace: true });
  const names = readdirSync(join(root, 'days'));
  assert.equal(names.length, 2);
  const newName = names.find(name => name !== oldName)!;
  const past = new Date(Date.now() - 60_000);
  utimesSync(join(root, 'days', oldName), past, past);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.deepEqual(readOrderDay(root, T)!.liquidations, next.liquidations, 'newest complete input wins');
  const second = publishOrderflow(root)!;
  assert.equal(second.inputs.length, 1);
  assert.ok(second.inputs.includes(newName));
  assert.ok(!existsSync(join(root, 'days', oldName)));
  assert.ok(warn.mock.callCount() > 0);

  // A higher-sequence incomplete duplicate still falls back to the published complete input and is cleaned up as a leftover.
  const corruptName = `2026-01-01.999999.${'f'.repeat(64)}.rto.gz`;
  writeFileSync(join(root, 'days', corruptName), 'not a complete order-flow day');
  const third = publishOrderflow(root)!;
  assert.deepEqual(third.inputs, second.inputs);
  assert.ok(!existsSync(join(root, 'days', corruptName)));
  assert.ok(existsSync(join(root, 'days', newName)));
});

test('resumed publisher selects a staged replacement by sequence for equal and reversed mtimes, pruning only after commit', t => {
  t.mock.method(console, 'warn', () => {});
  for (const mtimes of ['equal', 'reversed'] as const) {
    const root = mkdtempSync(join(tmpdir(), `rtb-orders-mtime-${mtimes}-`));
    t.after(() => rmSync(root, { force: true, recursive: true }));
    const original = day(T);
    original.liquidations[0]!.usd = 150;
    writeOrderDay(root, original);
    const first = publishOrderflow(root)!;
    const oldName = first.inputs[0]!;
    const replacement = day(T);
    replacement.liquidations[0]!.usd = 250;
    writeOrderDay(root, replacement, { replace: true });
    const names = readdirSync(join(root, 'days'));
    const newName = names.find(name => name !== oldName)!;
    assert.equal(names.length, 2);
    const fixed = new Date(Date.UTC(2026, 0, 5));
    const oldTime = mtimes === 'equal' ? fixed : new Date(fixed.getTime() + 3_600_000);
    const newTime = mtimes === 'equal' ? fixed : new Date(fixed.getTime() - 3_600_000);
    utimesSync(join(root, 'days', oldName), oldTime, oldTime);
    utimesSync(join(root, 'days', newName), newTime, newTime);
    assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations, `${mtimes} mtimes: staged replacement wins`);
    assert.ok(existsSync(join(root, 'days', oldName)), 'published input still present before commit');
    assert.ok(existsSync(join(root, 'days', newName)), 'replacement not deleted before commit');
    const second = publishOrderflow(root)!;
    assert.deepEqual(second.inputs, [newName]);
    assert.deepEqual((JSON.parse(readFileSync(join(root, 'current.json'), 'utf8')) as { inputs: string[] }).inputs, [newName]);
    assert.ok(!existsSync(join(root, 'days', oldName)), 'superseded input pruned only after commit');
    assert.ok(existsSync(join(root, 'days', newName)));
    assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations);
  }
});

test('both daily decoders reject compressed payloads beyond the exact-input reader limit', () => {
  const padded = Buffer.alloc((128 << 20) + 1);
  for (const [encoded, decode] of [[encodeOrderDay(emptyOrderDay(T)), decodeOrderDay], [encodeDay(T, []), decodeDay]] as const) {
    encoded.copy(padded);
    assert.throws(() => decode(padded), /archive day exceeds compressed size limit/i);
    padded.fill(0, 0, encoded.length);
  }
});

test('delivery files are read by existing HLMX and HLMC readers, retaining market IDs and sparse masks', () => {
  const d = day(T), files = new Map<string, Uint8Array>();
  writeOrderflowFiles(d, (path, data) => files.set(path, data));
  const get = (set: string) => readChartFile(buffer(files.get(`btc/${set}/${T}.bin`)!), T).get(T)!;
  const names = (id: string) => id;
  for (const [totals, rows, unit] of [['cbars', 'crows', 1], ['cwide', 'crowswide', 15]] as const) {
    const bars: OlderBars = new Map();
    addTotals(bars, get(totals), unit, names, T, T + H, H);
    addRows(bars, get(rows), unit, names, T, T + H, H, 10);
    const b = bars.get(T)!;
    assert.deepEqual([b.buy, b.sell, b.minutes], [123.125, 39, 2]);
    assert.equal(b.rows.get(100)?.parts.get(A)?.[0], 103.125);
    assert.equal(b.rows.get(101)?.parts.get(B)?.[1], 16);
  }
  const flow: unknown[] = [];
  eachFlowMinute(get('cflow'), names, T, T + H, (...r) => flow.push(r));
  assert.deepEqual(flow, [[A, T, 4, 0, 1001]]);
  const prints: typeof d.prints = [], liquidations: typeof d.liquidations = [];
  printsIn(get('cbig'), names, T, T + H, 0, prints);
  liquidationsIn(get('cliq'), names, T, T + H, 0, liquidations);
  assert.deepEqual(prints, d.prints);
  assert.deepEqual(liquidations, d.liquidations);
  const archive = decodeHour(buffer(files.get(`btc/m1/${T}.bin`)!))!;
  assert.deepEqual(archive.rows.absorption, d.absorption);
  assert.deepEqual(archive.rows.absorptionMinutes, d.absorptionMinutes);
  assert.equal(archive.rows.oi[0]?.base, 7.123456789);
});

test('guarded same-origin route serves only published chart assets, not exact inputs', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-http-'));
  const app = createLocalServer({ history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false, orderflowArchiveDir: root });
  t.after(() => { app.close(); rmSync(root, { force: true, recursive: true }); });
  const { port } = await app.start(0);
  assert.notEqual(port, 8787);
  const base = `http://127.0.0.1:${port}/rtb-archive/orderflow/btc`;
  assert.equal((await fetch(`${base}/latest.json`)).status, 404);
  writeOrderDay(root, day(T)); publishOrderflow(root);
  assert.equal((await fetch(`${base}/latest.json`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  const f = await fetch(`${base}/cbars/${T}.bin`);
  assert.equal(f.headers.get('content-type'), 'application/octet-stream');
  assert.ok(readChartFile(await f.arrayBuffer(), T).has(T));
  assert.equal((await fetch(`${base}/days/${T}.bin`)).status, 404);
  assert.equal((await fetch(`${base}/cbars/%2f..%2fcurrent.json`)).status, 404);
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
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
  const warn = t.mock.method(console, 'warn', () => {});
  const skipped = publishOrderflow(root)!;
  assert.equal(skipped.generation, one.generation, 'corrupt newer day is skipped and the selected inputs stay');
  assert.deepEqual(skipped.inputs, one.inputs);
  assert.deepEqual([skipped.first, skipped.last], ['2026-01-01', '2026-01-01']);
  assert.equal(skipped.inputBytes, one.inputBytes + statSync(newPath).size, 'space accounting still includes the corrupt exact input on disk');
  assert.ok(readFileSync(join(root, 'current.json')).length > 0);
  assert.ok(warn.mock.calls.some(call => call.arguments.join(' ').includes('unreadable input')));
  writeFileSync(newPath, input);
  const two = publishOrderflow(root)!;
  assert.deepEqual([two.first, two.last], ['2026-01-01', '2026-01-02']);
  assert.deepEqual(readFileSync(join(root, 'snapshots', two.generation, `btc/cbars/${T}.bin`)), old);
  assert.equal(publishOrderflow(root, 1)!.first, '2026-01-02');
});

test('replacing a day keeps the published input readable until commit and never deletes exact inputs', async t => {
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
  // A corrupt other day is skipped without blocking this day's publication; nothing is deleted or moved.
  const bad = day(T + DAY);
  writeOrderDay(root, bad);
  const badName = readdirSync(join(root, 'days')).find(name => name.startsWith('2026-01-02.'))!;
  const badPath = join(root, 'days', badName);
  const saved = readFileSync(badPath);
  writeFileSync(badPath, saved.subarray(0, -1));
  const warn = t.mock.method(console, 'warn', () => {});
  const skipped = publishOrderflow(root)!;
  assert.equal(skipped.last, '2026-01-01', 'corrupt newer day is skipped');
  assert.ok(!skipped.inputs.some(name => name.startsWith('2026-01-02.')));
  assert.ok(existsSync(badPath), 'corrupt exact input stays on disk');
  assert.ok(existsSync(join(root, 'days', oldName)), 'old exact input stays on disk');
  assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations, 'replacement day publishes despite corrupt newer day');
  assert.equal(readOrderDay(root, T + DAY), null);
  assert.ok(warn.mock.calls.some(call => call.arguments.join(' ').includes(badName)));
  writeFileSync(badPath, saved);
  // Successful publication switches the pointer to the replacement and keeps the superseded input.
  const second = publishOrderflow(root)!;
  assert.notEqual(second.generation, skipped.generation);
  assert.ok(!second.inputs.includes(oldName));
  assert.ok(existsSync(join(root, 'days', oldName)), 'superseded exact input is never deleted or moved');
  assert.ok(existsSync(join(root, 'days', second.inputs.find(name => name.startsWith('2026-01-01.'))!)));
  assert.equal(second.last, '2026-01-02');
  assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations);
  assert.ok(readOrderDay(root, T + DAY));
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
  assert.ok(existsSync(join(root, 'days', oldName)), 'superseded exact input is never deleted or moved');
  assert.ok(warn.mock.callCount() > 0);

  // A higher-sequence corrupt input is ignored as a leftover and never deleted or moved.
  const corruptName = `2026-01-01.999999.${'f'.repeat(64)}.rto.gz`;
  writeFileSync(join(root, 'days', corruptName), 'not a complete order-flow day');
  const third = publishOrderflow(root)!;
  assert.deepEqual(third.inputs, second.inputs);
  assert.ok(existsSync(join(root, 'days', corruptName)), 'corrupt exact input is never deleted or moved');
  assert.ok(existsSync(join(root, 'days', newName)));
  assert.equal(readOrderDay(root, T)!.liquidations.length, next.liquidations.length);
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
    assert.ok(existsSync(join(root, 'days', oldName)), 'superseded exact input is never deleted or moved');
    assert.ok(existsSync(join(root, 'days', newName)));
    assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations);
  }
});

test('writeOrderDay refuses lossy replacements for missing kinds, row keys and liquidation minutes without writing', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-lossy-write-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const original = day(T);
  writeOrderDay(root, original);
  const before = readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz'));
  assert.equal(before.length, 1);
  const lossyCases = [
    ['record kind', { ...original, footprint: [] }],
    ['row key', { ...original, footprint: original.footprint.slice(1) }],
    ['liquidation minute', { ...original, liquidations: original.liquidations.map(row => ({ ...row, t: T + 30 * M })) }],
  ] as const;
  for (const [label, candidate] of lossyCases) {
    assert.throws(() => writeOrderDay(root, candidate as typeof original, { replace: true }), /lossy|missing|refuses/i, label);
    assert.deepEqual(readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz')), before, `${label}: nothing written`);
    assert.deepEqual(readOrderDay(root, T), original, `${label}: predecessor unchanged`);
  }
  // Replacing a liquidation event in the same instrument-minute is a superset and is allowed.
  const sameMinute = { ...original, liquidations: original.liquidations.map(row => ({ ...row, usd: row.usd + 100 })) };
  writeOrderDay(root, sameMinute, { replace: true });
  assert.equal(readOrderDay(root, T)!.liquidations[0]!.usd, original.liquidations[0]!.usd + 100);
});

test('writing fails closed on an unreadable predecessor and publication skips that day without blocking others', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-unreadable-predecessor-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeOrderDay(root, day(T));
  const badName = readdirSync(join(root, 'days')).find(name => name.endsWith('.rto.gz'))!;
  const badPath = join(root, 'days', badName);
  const saved = readFileSync(badPath);
  writeFileSync(badPath, saved.subarray(0, -1));
  const replacement = day(T);
  replacement.liquidations.push({ id: A, t: T + 3 * M, side: 'short', price: 1001, usd: 777.5, reported: 1001, kind: 'fill' });
  assert.throws(() => writeOrderDay(root, replacement, { replace: true }), /cannot be read|checksum|decode|validate/i);
  assert.deepEqual(readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz')), [badName], 'no replacement is written');
  const other = day(T + DAY);
  writeOrderDay(root, other);
  const warn = t.mock.method(console, 'warn', () => {});
  const status = publishOrderflow(root)!;
  assert.deepEqual(status.inputs.map(name => name.slice(0, 10)), ['2026-01-02']);
  assert.equal(status.first, '2026-01-02');
  assert.equal(status.last, '2026-01-02');
  assert.equal(readOrderDay(root, T), null);
  assert.ok(readOrderDay(root, T + DAY));
  assert.ok(existsSync(badPath), 'unreadable exact input stays on disk');
  assert.ok(warn.mock.calls.some(call => /unreadable|skipping/.test(call.arguments.join(' '))));
});

test('publication selects the highest valid non-lossy sequence and skips lossy or corrupt higher files', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-lossy-higher-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const original = day(T);
  writeOrderDay(root, original);
  const replacement = day(T);
  replacement.liquidations.push({ id: A, t: T + 3 * M, side: 'short', price: 1001, usd: 777.5, reported: 1001, kind: 'fill' });
  writeOrderDay(root, replacement, { replace: true });
  const chosenName = readdirSync(join(root, 'days')).find(name => /\.2\./.test(name))!;
  const lossy = emptyOrderDay(T);
  lossy.liquidations.push({ id: A, t: T + 4_000, side: 'long', price: 900, usd: 100, reported: 900, kind: 'fill' });
  const lossyBytes = encodeOrderDay(lossy), lossyHash = createHash('sha256').update(lossyBytes).digest('hex');
  const lossyName = `2026-01-01.9.${lossyHash}.rto.gz`;
  writeFileSync(join(root, 'days', lossyName), lossyBytes);
  const corruptName = `2026-01-01.10.${'f'.repeat(64)}.rto.gz`;
  writeFileSync(join(root, 'days', corruptName), 'not a complete order-flow day');
  const newer = day(T + DAY);
  writeOrderDay(root, newer);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations, 'lossy higher and corrupt higher are not selected');
  const status = publishOrderflow(root)!;
  assert.equal(status.inputs.length, 2);
  assert.ok(status.inputs.includes(chosenName), 'highest valid non-lossy sequence is published');
  assert.ok(!status.inputs.includes(lossyName));
  assert.ok(!status.inputs.includes(corruptName));
  assert.deepEqual([status.first, status.last], ['2026-01-01', '2026-01-02']);
  assert.ok(readOrderDay(root, T + DAY));
  assert.ok(existsSync(join(root, 'days', lossyName)), 'lossy exact input stays on disk');
  assert.ok(existsSync(join(root, 'days', corruptName)), 'corrupt exact input stays on disk');
  assert.ok(warn.mock.calls.some(call => /lossy/i.test(call.arguments.join(' ')) && call.arguments.join(' ').includes(lossyName)));
  assert.ok(warn.mock.calls.some(call => /unreadable/i.test(call.arguments.join(' ')) && call.arguments.join(' ').includes(corruptName)));
});

test('retention stops serving older days but never deletes or moves exact inputs and accounts all of them', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-retention-keep-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const original = day(T);
  writeOrderDay(root, original);
  const replacement = day(T);
  replacement.liquidations.push({ id: A, t: T + 3 * M, side: 'short', price: 1001, usd: 777.5, reported: 1001, kind: 'fill' });
  writeOrderDay(root, replacement, { replace: true });
  writeOrderDay(root, day(T + DAY));
  const all = readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz')).sort();
  assert.equal(all.length, 3);
  const bytes = all.reduce((sum, name) => sum + statSync(join(root, 'days', name)).size, 0);
  const status = publishOrderflow(root, 1)!;
  assert.equal(status.first, '2026-01-02');
  assert.equal(status.last, '2026-01-02');
  assert.deepEqual(status.inputs.map(name => name.slice(0, 10)), ['2026-01-02']);
  assert.equal(status.inputBytes, bytes, 'space accounting includes every exact input, served or retained');
  assert.deepEqual(readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz')).sort(), all, 'no exact input deleted or moved');
  assert.ok(!existsSync(join(root, 'days', 'superseded')));
  assert.deepEqual(readOrderDay(root, T)!.liquidations, replacement.liquidations, 'older day still readable when asked directly');
});

test('production-shape archive publishes liquidation-only seq-1, legacy seq-0 and seq-1 Terminal days without deletion', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orders-production-shape-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const start = Date.UTC(2026, 11, 10);
  const fullDay = (at: number) => {
    const d = emptyOrderDay(at);
    d.footprint.push({ inst: A, t: at, step: 10, bins: [[100, 500, 0]], stats: null });
    d.liquidations.push({ id: B, t: at + 20, side: 'long', price: 1000, usd: 10, reported: 1000, kind: 'fill' });
    return d;
  };
  for (let at = start; at < Date.UTC(2026, 11, 15); at += DAY) {
    const imported = emptyOrderDay(at, 'CryptoHFT via RTB Flow Data (liquidations)');
    imported.liquidations.push({ id: A, t: at + 1000, side: 'long', price: 100, usd: 150, reported: 100, kind: 'fill' });
    writeOrderDay(root, imported);
  }
  writeOrderDay(root, fullDay(Date.UTC(2026, 11, 15)));
  for (let at = Date.UTC(2026, 11, 16); at < Date.UTC(2026, 11, 20); at += DAY) {
    const input = fullDay(at), bytes = encodeOrderDay(input), hash = createHash('sha256').update(bytes).digest('hex');
    writeFileSync(join(root, 'days', `${new Date(at).toISOString().slice(0, 10)}.${hash}.rto.gz`), bytes);
  }
  for (let at = Date.UTC(2026, 11, 20); at <= Date.UTC(2026, 11, 21); at += DAY) writeOrderDay(root, fullDay(at));
  const active = readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz')).sort();
  assert.equal(active.length, 12);
  for (let at = start; at <= Date.UTC(2026, 11, 21); at += DAY) {
    const date = new Date(at).toISOString().slice(0, 10);
    const names = active.filter(name => name.startsWith(`${date}.`));
    assert.equal(names.length, 1, date);
    if (at >= Date.UTC(2026, 11, 16) && at < Date.UTC(2026, 11, 20)) assert.match(names[0]!, new RegExp(`^${date}\\.[a-f0-9]{64}\\.rto\\.gz$`));
    else assert.match(names[0]!, new RegExp(`^${date}\\.1\\.[a-f0-9]{64}\\.rto\\.gz$`));
  }
  const status = publishOrderflow(root)!;
  assert.equal(status.first, '2026-12-10');
  assert.equal(status.last, '2026-12-21');
  assert.equal(status.inputs.length, 12);
  assert.equal(existsSync(join(root, 'days', 'superseded')), false, 'nothing is moved aside');
  assert.deepEqual(readdirSync(join(root, 'days')).filter(name => name.endsWith('.rto.gz')).sort(), active, 'all exact inputs remain');
  for (let at = start; at <= Date.UTC(2026, 11, 21); at += DAY) assert.ok(readOrderDay(root, at), new Date(at).toISOString().slice(0, 10));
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

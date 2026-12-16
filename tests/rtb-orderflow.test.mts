import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';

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

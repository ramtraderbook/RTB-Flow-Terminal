import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { decodeTile } from '../src/app/archive/tiles.ts';
import { buildTiles, DAY_MS } from '../src/rtb/archive/build-tiles.mts';
import { decodeDay, encodeDay } from '../src/rtb/archive/daily-input.mts';
import { archiveStatus, publishArchive, writeDaily } from '../src/rtb/archive/publish.mts';
import { createLocalServer } from '../src/server/http.mts';
import { HistoryStore } from '../src/server/history.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { COLUMN_MS as M } from '../src/shared/recorder.ts';
import { LT_LENGTH } from '../src/shared/lt-sample.ts';

const DAY = Date.UTC(2026, 0, 2), END = DAY + DAY_MS, ID = 'binance:BTCUSDT';
const rowsOf = (t: number, usd: number) => [{ inst: ID, step: 20, column: {
  t, n: 3, bins: Int32Array.of(2998, 3005), bid: Float32Array.of(usd, 0.12345), ask: Float32Array.of(27.234, 0),
  lt: Float32Array.from({ length: LT_LENGTH }, (_, i) => i / 3), ltN: 2,
} }];

const scratch = (t: TestContext) => {
  const path = mkdtempSync(join(tmpdir(), 'rtb-archive-test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};

test('compressed daily inputs preserve exact minute floats, sample counts, grid and tracker', () => {
  const rows = [...rowsOf(END - M, 12.345), ...rowsOf(DAY, 997.77)];
  const bytes = encodeDay(DAY, rows);
  assert.deepEqual(decodeDay(bytes), { day: DAY, rows: [rows[1], rows[0]] });
  assert.deepEqual(encodeDay(DAY, [...rows].reverse()), bytes);
  assert.throws(() => decodeDay(bytes.subarray(0, -1)));
  assert.throws(() => encodeDay(DAY, [...rows, ...rows]));
  assert.throws(() => encodeDay(DAY - DAY_MS, rows));
});

test('publication is idempotent and keeps old data if a later build fails; extending is exact across the day seam', t => {
  const root = scratch(t), first = rowsOf(END - M, 998.495), later = rowsOf(END, 237.12);
  const input = writeDaily(root, DAY, 'terminal', first);
  assert.ok(input.bytes > 0);
  assert.deepEqual(writeDaily(root, DAY, 'terminal', first), input);
  const one = publishArchive(root);
  const pointer = join(root, 'current.json');
  const original = readFileSync(pointer);
  const pointerMtime = statSync(pointer).mtimeMs;
  assert.deepEqual(publishArchive(root), one);
  assert.equal(statSync(pointer).mtimeMs, pointerMtime);
  writeDaily(root, END, 'terminal', later);
  const inputPath = join(root, 'days', readdirSync(join(root, 'days')).find(f => f.startsWith('2026-01-03'))!);
  const saved = readFileSync(inputPath);
  writeFileSync(inputPath, saved.subarray(0, -1));
  assert.throws(() => publishArchive(root));
  assert.deepEqual(readFileSync(pointer), original);
  assert.deepEqual(archiveStatus(root), one);
  writeFileSync(inputPath, saved);
  const two = publishArchive(root)!;
  assert.notEqual(two.generation, one?.generation);
  const direct = join(root, 'control');
  const expected = buildTiles({ outDir: direct, books: [ID], from: DAY, to: END + DAY_MS,
    columns: { provenance: ['Terminal nightly backup (native grid)'], read: (id, from, to) => [...first, ...later].filter(r => r.inst === id && r.column.t >= from && r.column.t < to) } });
  for (const pack of expected.packs) {
    const relative = pack.path.slice(direct.length + 1);
    assert.deepEqual(readFileSync(join(root, 'snapshots', two.generation, relative)), readFileSync(pack.path), relative);
  }
  assert.equal(two.inputBytes, input.bytes + saved.length);
  const retained = publishArchive(root, 1)!;
  assert.equal(retained.first, '2026-01-03');
  assert.deepEqual(readdirSync(join(root, 'days')).map(f => f.slice(0, 10)), ['2026-01-03']);
});

test('local server serves only archive assets with the existing request guard and no traversal', async t => {
  const root = scratch(t);
  function get(port: number, path: string, headers: Record<string, string> = {}) {
    return new Promise<{ status: number | undefined; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
      request({ hostname: '127.0.0.1', port, path, headers }, res => {
        const chunks: Buffer[] = []; res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
      }).on('error', reject).end();
    });
  }
  const app = createLocalServer({ history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false, heatmapArchiveDir: root });
  t.after(() => app.close());
  const { port } = await app.start(0);
  assert.notEqual(port, 8787);
  const base = '/rtb-archive/btc';
  assert.equal((await get(port, `${base}/latest.json`)).status, 404);
  writeDaily(root, DAY, 'terminal', rowsOf(END - M, 200));
  publishArchive(root);
  const latest = await get(port, `${base}/latest.json`);
  assert.equal(latest.status, 200);
  assert.match(String(latest.headers['content-type']), /^application\/json/);
  assert.equal(latest.headers['cache-control'], 'no-cache');
  assert.equal(JSON.parse(latest.body.toString()).tiles.through, END);
  const pack = await get(port, `${base}/t/4096/head.bin`);
  assert.equal(pack.status, 200);
  assert.equal(pack.headers['content-type'], 'application/octet-stream');
  assert.ok(decodeTile(Uint8Array.from(pack.body).buffer));
  assert.equal((await get(port, `${base}/t/4096/head.bin`, { 'if-none-match': String(pack.headers.etag) })).status, 304);
  for (const target of ['/rtb-archive/current.json', `${base}/t/999/head.bin`, `${base}/t/2/0000000000000.bin`, `${base}/../current.json`, `${base}/%2e%2e/current.json`, `${base}/t/2/%2f..%2fhead.bin`]) {
    const missing = await get(port, target);
    assert.equal(missing.status, 404, target);
    assert.equal(missing.body.toString(), 'Not found');
  }
  assert.equal((await get(port, `${base}/latest.json`, { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await get(port, `${base}/latest.json`, { 'sec-fetch-site': 'cross-site' })).status, 403);
});

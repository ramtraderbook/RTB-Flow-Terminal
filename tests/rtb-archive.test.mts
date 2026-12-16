import assert from 'node:assert/strict';
import fs, { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { decodeTile } from '../src/app/archive/tiles.ts';
import { buildTiles, DAY_MS } from '../src/rtb/archive/build-tiles.mts';
import { decodeDay, encodeDay } from '../src/rtb/archive/daily-input.mts';
import { archiveStatus, publishArchive, withArchiveLock, writeDaily } from '../src/rtb/archive/publish.mts';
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
  let linked = 0;
  for (const pack of expected.packs) {
    const relative = pack.path.slice(direct.length + 1), current = join(root, 'snapshots', two.generation, relative);
    assert.deepEqual(readFileSync(current), readFileSync(pack.path), relative);
    if (!relative.endsWith('head.bin') && statSync(current).nlink > 1) linked++;
  }
  assert.ok(linked > 0, 'unchanged sealed packs should be hard linked');
  assert.equal(two.inputBytes, input.bytes + saved.length);
  const retained = publishArchive(root, 1)!;
  assert.equal(retained.first, '2026-01-03');
  assert.deepEqual(readdirSync(join(root, 'days')).map(f => f.slice(0, 10)), ['2026-01-03']);
});

function stageRenames(t: TestContext, rename: typeof fs.renameSync) {
  const real = fs.renameSync;
  const mock = t.mock.method(fs, 'renameSync', (...[from, to]: Parameters<typeof fs.renameSync>) => {
    if (/[/\\]staging-[A-Za-z0-9]{6}$/.test(String(from))) rename(from, to);
    else real(from, to);
  });
  syncBuiltinESMExports();
  return () => { mock.mock.restore(); syncBuiltinESMExports(); };
}

const renameError = (code: string) => Object.assign(new Error(`injected snapshot rename: ${code}`), { code });

function renameDelays(t: TestContext): number[] {
  const delays: number[] = [];
  t.mock.method(Atomics, 'wait', (_array: Int32Array, _index: number, _value: number, timeout: number) => {
    delays.push(timeout);
    return 'timed-out';
  });
  return delays;
}

test('first publication retries transient snapshot rename errors before creating current.json', t => {
  const root = scratch(t), pointer = join(root, 'current.json'), snapshots = join(root, 'snapshots');
  writeDaily(root, DAY, 'terminal', rowsOf(DAY, 12));
  const codes = ['EPERM', 'EACCES', 'EBUSY'];
  const warn = t.mock.method(console, 'warn', () => {});
  const delays = renameDelays(t);
  const real = fs.renameSync;
  let attempts = 0;
  const restore = stageRenames(t, (from, to) => {
    assert.throws(() => readFileSync(pointer), { code: 'ENOENT' });
    assert.ok(readFileSync(join(String(from), 'btc', 'latest.json')).length);
    const code = codes[attempts++];
    if (code) throw renameError(code);
    real(from, to);
  });
  try {
    const published = publishArchive(root)!;
    assert.equal(attempts, 4);
    assert.deepEqual(delays, [50, 100, 200]);
    assert.deepEqual(warn.mock.calls.map(call => call.arguments), codes.map((code, i) =>
      [`Heatmap archive: snapshot rename blocked (${code}); retry ${i + 1}/9 in ${delays[i]} ms`]));
    assert.deepEqual(archiveStatus(root), published);
    assert.deepEqual(readdirSync(snapshots), [published.generation]);
    assert.ok(readFileSync(join(snapshots, published.generation, 'btc', 'latest.json')).length);
  } finally { restore(); }
});

for (const [code, expectedAttempts] of [['EPERM', 10], ['ENOSPC', 1]] as const) {
  test(`failed snapshot rename (${code}) cleans staging and preserves the previous publication`, t => {
    const root = scratch(t), pointer = join(root, 'current.json'), snapshots = join(root, 'snapshots');
    const first = writeDaily(root, DAY, 'terminal', rowsOf(DAY, 12));
    const old = publishArchive(root)!;
    const before = readFileSync(pointer), oldManifest = join(snapshots, old.generation, 'btc', 'latest.json');
    const manifest = readFileSync(oldManifest);
    const second = writeDaily(root, END, 'terminal', rowsOf(END, 20));
    const warn = t.mock.method(console, 'warn', () => {});
    const delays = renameDelays(t);
    const failure = renameError(code);
    let attempts = 0;
    const restore = stageRenames(t, () => { attempts++; assert.deepEqual(readFileSync(pointer), before); throw failure; });
    try {
      assert.throws(() => publishArchive(root, 1), error => error === failure);
      assert.equal(attempts, expectedAttempts);
      const expectedDelays = code === 'EPERM' ? [50, 100, 200, 400, 800, 1000, 1000, 1000, 1000] : [];
      assert.deepEqual(delays, expectedDelays);
      assert.deepEqual(warn.mock.calls.map(call => call.arguments), expectedDelays.map((ms, i) =>
        [`Heatmap archive: snapshot rename blocked (${code}); retry ${i + 1}/9 in ${ms} ms`]));
      assert.deepEqual(archiveStatus(root), old);
      assert.deepEqual(readFileSync(pointer), before);
      assert.deepEqual(readFileSync(oldManifest), manifest);
      assert.deepEqual(readdirSync(snapshots), [old.generation]);
      assert.deepEqual(readdirSync(join(root, 'days')), [first.name, second.name]);
    } finally { restore(); }
  });
}

test('restart cleans staging even when unchanged; failed retention does not fail a committed publication', t => {
  const root = scratch(t), first = writeDaily(root, DAY, 'terminal', rowsOf(DAY, 12));
  const old = publishArchive(root);
  mkdirSync(join(root, 'snapshots', 'staging-ABC123'));
  assert.deepEqual(publishArchive(root), old);
  assert.ok(!readdirSync(join(root, 'snapshots')).includes('staging-ABC123'));
  writeDaily(root, END, 'terminal', rowsOf(END, 20));
  const warnings = t.mock.method(console, 'warn', () => {});
  const obstacle = join(root, 'days', first.name);
  let moved = false;
  const next = publishArchive(root, 1, () => {
    if (!moved) { moved = true; renameSync(obstacle, `${obstacle}.fixture`); mkdirSync(obstacle); }
    return Infinity;
  });
  assert.equal(next?.first, '2026-01-03');
  assert.deepEqual(archiveStatus(root), next);
  assert.equal(warnings.mock.callCount(), 1);
});

test('low archive disk space refuses before building and leaves the published generation intact', t => {
  const root = scratch(t);
  writeDaily(root, DAY, 'terminal', rowsOf(END - M, 12));
  const old = publishArchive(root);
  const before = readdirSync(join(root, 'snapshots'));
  writeDaily(root, END, 'terminal', rowsOf(END, 20));
  assert.throws(() => publishArchive(root, undefined, () => 1), /insufficient free space/);
  assert.deepEqual(archiveStatus(root), old);
  assert.deepEqual(readdirSync(join(root, 'snapshots')), before);
});

test('writer guard refuses overlap and recovers a marker left by an interrupted writer', t => {
  const root = scratch(t);
  const mod = new URL('../src/rtb/archive/publish.mjs', import.meta.url).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { withArchiveLock } from ${JSON.stringify(mod)}; withArchiveLock(${JSON.stringify(root)}, () => process.exit(23));`], { encoding: 'utf8' });
  assert.equal(child.status, 23, child.stderr);
  assert.ok(readFileSync(join(root, '.writer.lock'), 'utf8').trim(), 'abrupt exit must leave an owner marker to recover');
  const warnings = t.mock.method(console, 'warn', () => {});
  assert.equal(withArchiveLock(root, () => {
    assert.throws(() => withArchiveLock(root, () => assert.fail('second writer entered')), /Cannot acquire archive writer lock/);
    return 'recovered';
  }), 'recovered');
  assert.equal(warnings.mock.callCount(), 1);
  assert.throws(() => readFileSync(join(root, '.writer.lock')), { code: 'ENOENT' });
  writeFileSync(join(root, '.writer.lock'), `${process.pid}\n`);
  assert.throws(() => withArchiveLock(root, () => assert.fail('overlapping legacy writer')), /still running/);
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

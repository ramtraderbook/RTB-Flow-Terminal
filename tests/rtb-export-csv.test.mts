import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { writeOrderDay, publishOrderflow } from '../src/rtb/orderflow/publish.mts';
import { writeDaily, publishArchive } from '../src/rtb/archive/publish.mts';
import { exportCsv, type ExportData } from '../src/rtb/export/csv.mts';
import { csvTool } from '../src/rtb/export/tool.mts';
import { mcpServer } from '../src/server/v2/mcp.mts';

const M = 60_000, D = 1440 * M, T = Date.UTC(2026, 0, 1), A = 'binance:BTCUSDT';
function fixture(t: TestContext): ExportData {
  const repo = mkdtempSync(join(tmpdir(), 'rtb-csv-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const orderflow = join(repo, 'orders'), heatmap = join(repo, 'heat'), day = emptyOrderDay(T, 'CryptoHFTData');
  const seconds = new Float32Array(180);
  seconds[0] = 100; seconds[60] = 30; seconds[120] = 105; seconds[121] = 110;
  day.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 100, 30]], stats: null },
    { inst: A, t: T + 2 * M, step: 10, bins: [[10, 0, 9]], stats: null });
  day.flow.push({ inst: A, t: T, seconds: Buffer.from(seconds.buffer).toString('base64') });
  day.prints.push({ id: A, t: T + 5, side: 'buy', price: 105, usd: 40000 });
  day.liquidations.push({ id: A, t: T + 6, side: 'short', price: 110, usd: 200, reported: 109, kind: 'bankruptcy' });
  day.absorption.push({ id: A, t0: T + 7, side: 'sell', price: 105, steps: [[100, 800, 2, T + 7, T + 8]] });
  day.oi.push({ instrument_id: A, interval_ms: M, bucket_start: T, bucket_end: T + M, open_base: 2, high_base: 5, low_base: 1, close_base: 4, close_quote: 420, last_observation_timestamp: T + 4 });
  writeOrderDay(orderflow, day); publishOrderflow(orderflow);
  writeDaily(heatmap, T, 'flow', [{ inst: A, step: 10, column: { t: T, n: 2, bins: Int32Array.of(10), bid: Float32Array.of(600), ask: Float32Array.of(700) } }]);
  publishArchive(heatmap);
  return { repo, now: () => T + 20 * D, keepMs: 7 * D, archives: { orderflow, heatmap }, markets: () => [A], async *live() {} };
}
const common = ['time_utc', 'time_ms', 'venue', 'instrument', 'source'];
const cases = {
  candles: [['open', 'high', 'low', 'close', 'volume_usd', 'price_basis'], ['105', '110', '105', '110', '130', 'second_marks']],
  footprint: [['price_lo', 'price_hi', 'buy_usd', 'sell_usd', 'delta_usd'], ['100', '110', '100', '30', '70']],
  flow: [['buy_usd', 'sell_usd', 'delta_usd', 'last_price'], ['100', '30', '70', '110']],
  prints: [['side', 'price', 'usd', 'lo', 'hi', 'fills'], ['buy', '105', '40000', '', '', '']],
  liquidations: [['side', 'price', 'usd', 'reported_price', 'kind'], ['short', '110', '200', '109', 'bankruptcy']],
  absorptions: [['side', 'price', 'peak_usd', 'steps_json'], ['sell', '105', '100']],
  oi: [['interval_ms', 'open_base', 'high_base', 'low_base', 'close_base', 'close_quote'], ['60000', '2', '5', '1', '4', '420']],
  depth: [['window_minutes', 'price_lo', 'price_hi', 'bid_usd', 'ask_usd', 'samples'], ['1', '100', '120', '600', '700', '2']],
} as const;

test('all eight CSVs preserve archive provenance, observed values and manifest gaps', async t => {
  const env = fixture(t);
  for (const [dataset, [cols, values]] of Object.entries(cases)) {
    const gzip = dataset === 'prints';
    const res = await exportCsv(env, { dataset, from: T, to: T + 2 * M, gzip,
      ...(dataset === 'depth' ? { price_from: 100, price_to: 140, price_step: 20 } : {}) });
    const payload = readFileSync(join(res.folder, `${dataset}.csv${gzip ? '.gz' : ''}`));
    const [header, row] = (gzip ? gunzipSync(payload) : payload).toString().trimEnd().split(/\r?\n/);
    assert.deepEqual(header!.split(','), [...common, ...cols], dataset);
    const source = dataset === 'depth' ? 'archive:RTB Flow Data' : 'archive:CryptoHFTData';
    assert.deepEqual(row!.split(',').slice(2, 5 + values.length), ['binance', A, source, ...values], dataset);
    assert.equal(res.manifest.rows, 1);
    assert.deepEqual(res.manifest.markets, [A]);
    assert.equal(res.manifest.sources[0]?.source, source);
    assert.deepEqual(res.manifest.gaps, [[new Date(T + M).toISOString(), new Date(T + 2 * M).toISOString()]]);
    assert.ok(readFileSync(join(res.folder, 'README.md'), 'utf8').includes(dataset));
    assert.deepEqual(JSON.parse(readFileSync(join(res.folder, 'manifest.json'), 'utf8')), res.manifest);
  }
});

test('live footprint wins on the same instrument-minute and forbidden paths/caps leave no partial export', async t => {
  const env = fixture(t);
  env.now = () => T + 2 * D;
  env.live = async function* (dataset, _ids, from, to) {
    if (dataset === 'footprint' && T >= from && T < to) yield { t: T, id: A, minutes: 1, rows: [[100, 110, 42, 0, 42]] };
  };
  const args = { dataset: 'footprint', from: T, to: T + 3 * M };
  const result = await exportCsv(env, args);
  const [, ...rows] = readFileSync(join(result.folder, 'footprint.csv'), 'utf8').trimEnd().split('\r\n');
  assert.deepEqual(rows.map(row => row.split(',').slice(4).join(',')), ['live,100,110,42,0,42', 'archive:CryptoHFTData,100,110,0,9,-9']);
  assert.equal(result.manifest.rows, 2);
  assert.deepEqual(result.manifest.sources.map(s => s.source), ['live', 'archive:CryptoHFTData']);
  assert.deepEqual(result.manifest.gaps, [[new Date(T + M).toISOString(), new Date(T + 2 * M).toISOString()]]);
  const root = join(env.repo, 'data', 'exports'), previous = readdirSync(root);
  await assert.rejects(exportCsv(env, { ...args, dataset: '../runtime' }));
  await assert.rejects(exportCsv(env, { ...args, output: '../../runtime' }));
  await assert.rejects(exportCsv(env, { ...args, from: T - 366 * D }), /365 days/);
  await assert.rejects(exportCsv(env, { ...args, dataset: 'depth' }), /price window/);
  await assert.rejects(exportCsv(env, { ...args, dataset: 'depth', from: T - 32 * D, price_from: 100, price_to: 140, price_step: 10 }), /31 days/);
  assert.deepEqual(readdirSync(root), previous);
});

test('export quota refuses before starting a new file and leaves earlier exports untouched', async t => {
  const env = fixture(t), args = { dataset: 'flow', from: T, to: T + M };
  const first = await exportCsv(env, args);
  const initial = process.env.RTB_EXPORTS_MAX_GB;
  process.env.RTB_EXPORTS_MAX_GB = '0.000000001';
  try { await assert.rejects(exportCsv(env, args), /exports quota/); }
  finally { if (initial === undefined) delete process.env.RTB_EXPORTS_MAX_GB; else process.env.RTB_EXPORTS_MAX_GB = initial; }
  assert.equal(readdirSync(join(env.repo, 'data', 'exports')).length, 1);
  assert.ok(readFileSync(join(first.folder, 'manifest.json')).length);
});

test('an exports junction cannot redirect the writer outside the repository export folder', async t => {
  const env = fixture(t), data = join(env.repo, 'data'), elsewhere = join(env.repo, 'elsewhere');
  mkdirSync(data); mkdirSync(elsewhere); symlinkSync(elsewhere, join(data, 'exports'), 'junction');
  await assert.rejects(exportCsv(env, { dataset: 'flow', from: T, to: T + M }), /export directory/);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('depth discloses a quantized tile and drops it whole on overlap with a live minute', async t => {
  const env = fixture(t), root = join(env.repo, 'tile-only');
  const input = writeDaily(root, T, 'flow', [0, 1].map(i => ({ inst: A, step: 100, column: {
    t: T + i * M, n: 12, bins: Int32Array.of(990), bid: Float32Array.of(900000), ask: Float32Array.of(0),
  } })));
  publishArchive(root);
  unlinkSync(join(root, 'days', input.name));
  env.archives = { heatmap: root };
  const args = { dataset: 'depth', from: T, to: T + 2 * M, price_from: 99000, price_to: 99200, price_step: 100 };
  const archived = await exportCsv(env, args);
  assert.equal(archived.manifest.rows, 1);
  assert.equal(archived.manifest.sources[0]?.basis, 'quantized HLMT');
  assert.equal(archived.manifest.sources[0]?.minutes, 2);
  assert.deepEqual(archived.manifest.gaps, []);
  env.now = () => T + 2 * D;
  env.live = async function* () { yield { id: A, t: T + M, minutes: 1, rows: [[1, 99000, 99100, 500, 0, 12]] }; };
  const live = await exportCsv(env, args);
  assert.equal(live.manifest.rows, 1);
  assert.deepEqual(live.manifest.sources.map(s => s.source), ['live']);
  assert.deepEqual(live.manifest.gaps, [[new Date(T).toISOString(), new Date(T + M).toISOString()]]);
});

test('Node CLI uses the loopback exporter and lists completed exports without opening the stores', async t => {
  const env = fixture(t);
  const api = createServer(mcpServer({ info: { name: 'test', title: 'CSV fixture', version: '1' }, instructions: '', tools: [csvTool(env)], log: () => {} }));
  t.after(() => new Promise<void>((done, fail) => api.close(error => error ? fail(error) : done())));
  await new Promise<void>((done, fail) => { api.once('error', fail); api.listen(0, '127.0.0.1', done); });
  const addr = api.address();
  assert.ok(addr && typeof addr !== 'string');
  const source = import.meta.url.endsWith('.mts');
  const entry = fileURLToPath(new URL(`../scripts/rtb/export.${source ? 'mts' : 'mjs'}`, import.meta.url));
  const cli = (...args: string[]) => promisify(execFile)(process.execPath, [...(source ? ['--experimental-transform-types'] : []), '--no-warnings', entry, ...args]);
  const out = await cli('export', 'footprint', `--port=${addr.port}`, `--from=${T}`, `--to=${T + M}`, `--instrument=${A}`, '--gzip');
  assert.equal(out.stderr, '');
  const summary = JSON.parse(out.stdout);
  assert.equal(summary.rows, 1);
  assert.equal(summary.sourceSpanCount, 1);
  assert.equal(summary.gapCount, 0);
  assert.equal(summary.file, 'footprint.csv.gz');
  assert.equal(summary.preview, undefined);
  const listed = await cli('list', env.repo);
  assert.equal(listed.stderr, '');
  const [size, folder] = listed.stdout.trim().split('\t');
  assert.ok(Number(size) > 0);
  assert.equal(folder, summary.folder);
  await assert.rejects(cli('remove', env.repo, '../elsewhere'), /Invalid export folder name/);
  const removed = await cli('remove', env.repo, summary.folder.split(/[\\/]/).at(-1));
  assert.match(removed.stdout, /Removed 1 export/);
  assert.equal((await cli('list', env.repo)).stdout.trim(), 'No CSV exports.');
  await cli('export', 'flow', `--port=${addr.port}`, `--from=${T}`, `--to=${T + M}`);
  assert.match((await cli('prune', env.repo, '1')).stdout, /Removed 1 export/);
});

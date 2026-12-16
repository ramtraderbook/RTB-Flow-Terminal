/** Offline acceptance: no production service is contacted, even for the health check. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readChartFile } from '../../../src/app/archive/chart-files.ts';
import { decodeTile, packStartOf, packUrl, parseTilesInfo } from '../../../src/app/archive/tiles.ts';
import { readArchiveStatus, SNAPSHOTS } from '../../../src/rtb/archive/location.mts';

const [backupRoot, flowPath] = process.argv.slice(2);
assert.ok(backupRoot, 'Usage: node build/tools/scripts/rtb/archive/smoke.mjs <backup-root> [depth_history.db]');
const repo = process.cwd(), scratch = mkdtempSync(join(tmpdir(), 'rtb-archive-smoke-'));
const root = join(scratch, 'heatmap'), orders = join(scratch, 'orderflow'), logger = join(scratch, 'logs');
console.log(`TEMP: ${scratch}`);
const env = { ...process.env, RTB_ENV_FILE: join(scratch, 'no-config.env'), RTB_BACKUP_DIR: backupRoot, RTB_ARCHIVE_DIR: root,
  RTB_ORDERFLOW_ARCHIVE_DIR: orders, RTB_ARCHIVE_MAX_DAYS: '', RTB_LOG_DIR: logger, RTB_FLOW_DEPTH_DB: flowPath ?? '',
  HISTORY_DB: join(scratch, 'runtime', 'history.sqlite'), RTB_DATA_DIR: join(scratch, 'runtime'), QUOTA_FILE: join(scratch, 'quota.json'), SLOW_LOG: '', LS_TRACE: '',
  ENABLE_LIVE_FEEDS: 'false', ENABLE_HYPERTRACKER: 'false', HYPERTRACKER_MODE: 'disabled', HLM_MCP: 'off',
  HLM_TEST_FAIL_STAGE: '', HLM_TEST_SHUTDOWN_AFTER_MS: '5000', PORT: '0' };
const archive = (flow = false) => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
  join(repo, 'scripts', 'rtb', 'rtb.ps1'), 'archive', ...(flow ? ['-ImportFlowData'] : [])], { env, encoding: 'utf8', timeout: 240_000 });
console.log(archive());
const before = readFileSync(join(root, 'current.json')), beforeOrders = readFileSync(join(orders, 'current.json'));
const repeated = archive();
assert.match(repeated, /Heatmap archive:/);
assert.match(repeated, /Order-flow archive:/);
assert.deepEqual(readFileSync(join(root, 'current.json')), before, 'rerunning heatmap archive changed its generation');
assert.deepEqual(readFileSync(join(orders, 'current.json')), beforeOrders, 'rerunning order-flow archive changed its generation');
if (flowPath) console.log(archive(true));
const status = readArchiveStatus(root), orderStatus = readArchiveStatus(orders);
assert.ok(status && orderStatus);
assert.ok(readdirSync(logger).some(file => readFileSync(join(logger, file), 'utf8').includes('rtb archive: Heatmap archive:')));
console.log(JSON.stringify({ first: status.first, last: status.last, inputDays: status.inputs.length, inputBytes: status.inputBytes, tileBytes: status.tileBytes }));
console.log(JSON.stringify({ orderflow: { first: orderStatus.first, last: orderStatus.last, inputDays: orderStatus.inputs.length, inputBytes: orderStatus.inputBytes, deliveryBytes: orderStatus.tileBytes } }));

const fixture = spawn(process.execPath, [join(repo, 'build/tools/scripts/start-fixture.mjs')], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
fixture.stderr.on('data', chunk => { output += String(chunk); });
const closed = new Promise<number | null>((resolve, reject) => { fixture.once('exit', resolve); fixture.once('error', reject); });
try {
  const origin = await new Promise<string>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error(`Fixture listener not ready: ${output}`)), 12_000);
    fixture.stdout.on('data', chunk => {
      output += String(chunk);
      const address = output.match(/listening at (http:\/\/127\.0\.0\.1:(\d+)) \(fixture feeds\)/);
      if (!address) return;
      clearTimeout(deadline);
      if (address[2] === '8787') reject(new Error('Fixture selected forbidden port')); else resolve(address[1]!);
    });
    void closed.then(code => { clearTimeout(deadline); reject(new Error(`Fixture exited ${code}: ${output}`)); }, reject);
  });
  const headers = { 'sec-fetch-site': 'same-origin' };
  const latest = await fetch(`${origin}/rtb-archive/btc/latest.json`, { headers, signal: AbortSignal.timeout(3000) });
  assert.equal(latest.status, 200);
  assert.match(latest.headers.get('content-type') ?? '', /^application\/json/);
  const manifest = await latest.json() as { tiles?: unknown };
  const info = parseTilesInfo(manifest.tiles);
  assert.ok(info);
  const level = info.levels[0]!, pack = packUrl(`${origin}/rtb-archive/btc`, level, packStartOf(info.first, level, info.packSpan));
  const response = await fetch(pack, { headers, signal: AbortSignal.timeout(3000) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  const tile = decodeTile(await response.arrayBuffer(), info.packSpan);
  assert.ok(tile && tile.books.size > 0);
  console.log(`Fixture ${origin}: latest.json 200; ${new URL(pack).pathname} 200 (${tile.books.size} decoded books)`);
  const chartRoot = `${origin}/rtb-archive/orderflow/btc`;
  const chartLatest = await fetch(`${chartRoot}/latest.json`, { headers, signal: AbortSignal.timeout(3000) });
  assert.equal(chartLatest.status, 200);
  assert.match(chartLatest.headers.get('content-type') ?? '', /^application\/json/);
  const cflow = readdirSync(join(orders, SNAPSHOTS, orderStatus.generation, 'btc/cflow')).find(name => /^\d{13}\.bin$/.test(name));
  assert.ok(cflow);
  const orderResponse = await fetch(`${chartRoot}/cflow/${cflow}`, { headers, signal: AbortSignal.timeout(3000) });
  assert.equal(orderResponse.status, 200);
  assert.equal(orderResponse.headers.get('content-type'), 'application/octet-stream');
  const blocks = readChartFile(await orderResponse.arrayBuffer(), Number(cflow.slice(0, -4)));
  assert.ok(blocks.size);
  console.log(`Fixture ${origin}: orderflow latest.json 200; cflow/${cflow} 200 (${blocks.size} decoded hourly blocks)`);
  assert.equal(await closed, 0);
  console.log('Fixture exited 0 (timer-triggered graceful shutdown).');
} finally { if (fixture.exitCode === null && fixture.signalCode === null) { fixture.kill(); await closed; } }

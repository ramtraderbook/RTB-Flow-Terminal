import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArchiveStatus } from '../src/rtb/archive/location.mts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';

const D = 86_400_000, T = Date.UTC(2026, 0, 9), H = 3_600_000;
function fixture(t: TestContext, created: number, days: number[]) {
  const repo = mkdtempSync(join(tmpdir(), 'rtb-archive-cli-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const scripts = join(repo, 'scripts', 'rtb'), backups = join(repo, 'backups'), logs = join(repo, 'logs');
  const backup = join(backups, 'daily', '2026-01-09_0100');
  const heat = join(repo, 'heat'), orders = join(repo, 'orders');
  mkdirSync(scripts, { recursive: true }); mkdirSync(backup, { recursive: true }); mkdirSync(heat);
  writeFileSync(join(scripts, 'snapshot-verify.mjs'), `export function verifySnapshot() { return ${JSON.stringify({
    createdAt: new Date(created).toISOString(), files: [{ name: 'depth-v2.sqlite' }],
  })}; }`);
  const db = new DatabaseSync(join(backup, 'depth-v2.sqlite'));
  db.exec('CREATE TABLE footprint_minutes (inst TEXT, t INTEGER, step REAL, rows TEXT, stats TEXT); CREATE TABLE depth_columns (inst TEXT, t INTEGER, n INTEGER, step REAL, data BLOB)');
  for (const day of days) {
    db.prepare('INSERT INTO footprint_minutes VALUES (?, ?, ?, ?, NULL)').run('binance:BTCUSDT', day, 10, '[[100,500,0]]');
    const bin = Buffer.alloc(12); bin.writeInt32LE(100); bin.writeFloatLE(500, 4);
    db.prepare('INSERT INTO depth_columns VALUES (?, ?, ?, ?, ?)').run('binance:BTCUSDT', day, 1, 10, bin);
  }
  db.close();
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url)), 'archive', repo], {
    encoding: 'utf8', env: { ...process.env, RTB_ARCHIVE_DIR: heat, RTB_ORDERFLOW_ARCHIVE_DIR: orders, RTB_BACKUP_DIR: backups, RTB_LOG_DIR: logs,
      RTB_ARCHIVE_MAX_DAYS: '', RTB_DATA_DIR: '', HISTORY_DB: '' },
  });
  const log = () => {
    const now = new Date(), date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return readFileSync(join(logs, `rtb-live-${date}.log`), 'utf8');
  };
  return { heat, orders, backup: join(backup, 'depth-v2.sqlite'), run, log };
}

test('heatmap failure is logged and still allows order-flow publication', t => {
  const f = fixture(t, T + 3 * H, [T - D]);
  writeFileSync(join(f.heat, 'current.json'), 'broken');
  const result = f.run();
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Heatmap archive: failed/);
  assert.match(result.stdout, /Order-flow archive: 2026-01-08/);
  assert.match(f.log(), /Heatmap archive: failed/);
  assert.match(f.log(), /Order-flow archive: 2026-01-08/);
  assert.equal(readArchiveStatus(f.orders)?.first, '2026-01-08');
});

test('nightly order-flow ingestion composes the Terminal day into a liquidation-only imported input', t => {
  const f = fixture(t, T + 3 * H, [T - D]);
  const day = T - D;
  const imported = emptyOrderDay(day, 'CryptoHFT via RTB Flow Data (liquidations)');
  imported.liquidations.push({ id: 'binance:BTCUSDT', t: day + 1_000, side: 'long', price: 100, usd: 150, reported: 100, kind: 'fill' });
  writeOrderDay(f.orders, imported);
  publishOrderflow(f.orders);
  const oldName = readdirSync(join(f.orders, 'days')).find(name => name.endsWith('.rto.gz'))!;
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const merged = readOrderDay(f.orders, day)!;
  assert.equal(merged.footprint.length, 1, 'Terminal footprint is composed in');
  assert.deepEqual(merged.liquidations, imported.liquidations, 'imported liquidations are preserved');
  assert.ok(merged.provenance.includes('Terminal verified nightly backup'));
  assert.ok(merged.provenance.includes('CryptoHFT via RTB Flow Data (liquidations)'));
  const status = readArchiveStatus(f.orders)!;
  assert.equal(status.first, '2026-01-08');
  assert.equal(status.inputs.length, 1);
  assert.notEqual(status.inputs[0], oldName);
  assert.ok(existsSync(join(f.orders, 'days', oldName)), 'superseded liquidation-only exact input is never deleted or moved');
  assert.ok(existsSync(join(f.orders, 'days', status.inputs[0]!)), 'composed exact input is on disk');
  assert.match(f.log(), /2026-01-08 order flow: .*composed with imported liquidations/);
});

test('nightly composition for a day outside live retention keeps archived footprint, flow, prints, OI, coverage and imported minutes', t => {
  const f = fixture(t, T + 3 * H, []);
  const day = T - D;
  const archived = emptyOrderDay(day, 'CryptoHFT via RTB Flow Data (liquidations)');
  archived.footprint.push({ inst: 'binance:BTCUSDT', t: day, step: 10, bins: [[100, 500, 0]], stats: null });
  const seconds = new Float32Array(180); seconds[0] = 10;
  archived.flow.push({ inst: 'binance:BTCUSDT', t: day, seconds: Buffer.from(seconds.buffer).toString('base64') });
  archived.prints.push({ id: 'binance:BTCUSDT', t: day + 1_000, side: 'buy', price: 100, usd: 30_000 });
  archived.coverage.push({ inst: 'binance:BTCUSDT', metric: 'trades', kind: 'live', from: day, to: day + 60_000 });
  archived.oi.push({ instrument_id: 'binance:BTCUSDT', interval_ms: 60_000, bucket_start: day, bucket_end: day + 60_000,
    close_base: 1, close_quote: 100, last_observation_timestamp: day + 1_000 });
  archived.liquidations.push({ id: 'binance:BTCUSDT', t: day + 120_000, side: 'long', price: 100, usd: 150, reported: 100, kind: 'fill' });
  archived.liquidations.push({ id: 'binance:BTCUSDT', t: day + 240_000, side: 'long', price: 100, usd: 250, reported: 100, kind: 'fill' });
  writeOrderDay(f.orders, archived);
  publishOrderflow(f.orders);
  const oldName = readdirSync(join(f.orders, 'days')).find(name => name.endsWith('.rto.gz'))!;
  // The live Terminal backup no longer holds footprint, flow, prints, OI or coverage for this day, only late liquidations.
  const backup = new DatabaseSync(f.backup);
  backup.exec('CREATE TABLE liquidations (inst TEXT, t INTEGER, side TEXT, price REAL, usd REAL, reported REAL, kind TEXT)');
  const insert = backup.prepare('INSERT INTO liquidations VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run('binance:BTCUSDT', day + 2_000, 'short', 101, 400, 101, 'fill');
  insert.run('binance:BTCUSDT', day + 120_500, 'short', 102, 999, 102, 'fill');
  backup.close();
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const merged = readOrderDay(f.orders, day)!;
  assert.deepEqual(merged.footprint, archived.footprint, 'archived footprint kept');
  assert.deepEqual(merged.flow, archived.flow, 'archived flow kept');
  assert.deepEqual(merged.prints, archived.prints, 'archived prints kept');
  assert.deepEqual(merged.oi, archived.oi, 'archived OI kept');
  assert.deepEqual(merged.coverage, archived.coverage, 'archived coverage kept');
  assert.deepEqual(merged.liquidations.map(row => [row.t - day, row.side, row.usd]), [
    [2_000, 'short', 400], [120_500, 'short', 999], [240_000, 'long', 250],
  ], 'Terminal liquidations win their minute; imported minutes are preserved');
  assert.ok(merged.provenance.includes('Terminal verified nightly backup'));
  assert.ok(merged.provenance.includes('CryptoHFT via RTB Flow Data (liquidations)'));
  const status = readArchiveStatus(f.orders)!;
  assert.equal(status.first, '2026-01-08');
  assert.equal(status.inputs.length, 1);
  assert.notEqual(status.inputs[0], oldName);
  assert.ok(existsSync(join(f.orders, 'days', oldName)), 'old exact input remains on disk');
});

test('nightly skips reading the backup for an already Terminal-archived day and still archives newer days', t => {
  const created = T + 3 * H, old = T - 2 * D, recent = T - D;
  const f = fixture(t, created, [old, recent]);
  const archived = emptyOrderDay(old);
  archived.footprint.push({ inst: 'binance:BTCUSDT', t: old, step: 10, bins: [[100, 500, 0]], stats: null });
  writeOrderDay(f.orders, archived);
  publishOrderflow(f.orders);
  // Corrupt the Terminal backup payload for the already Terminal-archived older day.
  const backup = new DatabaseSync(f.backup);
  backup.prepare('UPDATE footprint_minutes SET rows = ? WHERE t = ?').run('not json', old);
  backup.close();
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readArchiveStatus(f.orders)?.first, '2026-01-07');
  assert.equal(readArchiveStatus(f.orders)?.last, '2026-01-08');
  assert.match(f.log(), /2026-01-08 order flow:/);
  assert.doesNotMatch(f.log(), /2026-01-07 order flow: failed/);
  assert.equal(readOrderDay(f.orders, old)!.footprint.length, 1, 'already archived older day stays untouched');
  assert.equal(readOrderDay(f.orders, recent)!.footprint.length, 1, 'newer day is still ingested');
});

test('a malformed older Terminal day is logged and skipped without aborting newer days or publication', t => {
  const created = T + 3 * H, old = T - 2 * D, recent = T - D;
  const f = fixture(t, created, [old, recent]);
  const backup = new DatabaseSync(f.backup);
  backup.prepare('UPDATE footprint_minutes SET rows = ? WHERE t = ?').run('not json', old);
  backup.close();
  const result = f.run();
  assert.equal(result.status, 1, 'the failed day is reported');
  assert.match(f.log(), /2026-01-07 order flow: failed:/);
  assert.match(f.log(), /2026-01-08 order flow:/);
  assert.match(f.log(), /Order-flow archive: 2026-01-08/);
  const status = readArchiveStatus(f.orders);
  assert.equal(status?.first, '2026-01-08');
  assert.equal(status?.last, '2026-01-08');
  assert.equal(readOrderDay(f.orders, recent)!.footprint.length, 1, 'newer day is still ingested');
  assert.equal(readOrderDay(f.orders, old), null, 'failed older day is not archived');
});

test('nightly inputs skip the unsettled day and the partially pruned retention edge', t => {
  const f = fixture(t, T + H, [T - 7 * D, T - 2 * D, T - D]);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  for (const root of [f.heat, f.orders]) {
    const status = readArchiveStatus(root);
    assert.equal(status?.first, '2026-01-07');
    assert.equal(status?.last, '2026-01-07');
    assert.equal(status?.inputs.length, 1);
  }
  assert.match(f.log(), /2026-01-02.*partial retention edge/);
});

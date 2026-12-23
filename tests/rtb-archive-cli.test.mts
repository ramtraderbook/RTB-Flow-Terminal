import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArchiveStatus } from '../src/rtb/archive/location.mts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';

const D = 86_400_000, T = Date.UTC(2026, 0, 9), H = 3_600_000;
const CLI = fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url));

function datedLog(logs: string): string {
  const now = new Date(), date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return join(logs, `rtb-live-${date}.log`);
}
function fileHash(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
function treeState(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name, full = join(dir, entry.name);
      if (entry.isDirectory()) { out[rel] = 'dir'; walk(full, rel); }
      else if (entry.isSymbolicLink()) out[rel] = `link:${readlinkSync(full)}`;
      else out[rel] = fileHash(full);
    }
  };
  walk(root, '');
  return out;
}
function symlinkOrSkip(t: TestContext, target: string, path: string): boolean {
  try { symlinkSync(target, path, 'file'); return true; }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'EPERM') {
      t.skip('symbolic links are not permitted on this platform');
      return false;
    }
    throw error;
  }
}
function runCli(repo: string, args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, [CLI, 'archive', repo, ...args], {
    encoding: 'utf8',
    env: { ...process.env, RTB_ARCHIVE_MAX_DAYS: '', RTB_DATA_DIR: '', HISTORY_DB: '',
      RTB_FLOW_LIQUIDATIONS_DIR: '', RTB_CRYPTOHFT_L2_ROOT: '', RTB_FLOW_AGGTRADES_DIR: '', RTB_FLOW_DEPTH_DB: '', ...env },
  });
}
function writeWalDb(path: string, validSchema: boolean): void {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA journal_mode=WAL');
    if (validSchema) {
      db.exec('CREATE TABLE depth_snapshots (id INTEGER PRIMARY KEY, timestamp INTEGER)');
      db.exec('CREATE TABLE depth_levels (id INTEGER PRIMARY KEY, snapshot_id INTEGER, price_level REAL, bid_qty REAL, ask_qty REAL)');
    } else {
      db.exec('CREATE TABLE unrelated (x INTEGER)');
    }
  } finally { db.close(); }
}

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
  const run = (args: string[] = [], extraEnv: Record<string, string> = {}) => spawnSync(process.execPath, [CLI, 'archive', repo, ...args], {
    encoding: 'utf8', env: { ...process.env, RTB_ARCHIVE_DIR: heat, RTB_ORDERFLOW_ARCHIVE_DIR: orders, RTB_BACKUP_DIR: backups, RTB_LOG_DIR: logs,
      RTB_ARCHIVE_MAX_DAYS: '', RTB_DATA_DIR: '', HISTORY_DB: '', RTB_FLOW_DEPTH_DB: '', RTB_FLOW_AGGTRADES_DIR: '',
      RTB_FLOW_LIQUIDATIONS_DIR: '', RTB_CRYPTOHFT_L2_ROOT: '', ...extraEnv },
  });
  const log = () => {
    const now = new Date(), date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return readFileSync(join(logs, `rtb-live-${date}.log`), 'utf8');
  };
  return { repo, heat, orders, backup: join(backup, 'depth-v2.sqlite'), run, log };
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

test('nightly preflight checks and runs each archive on its own when one destination is unsafe', t => {
  for (const broken of ['heat', 'orders'] as const) {
    const f = fixture(t, T + 3 * H, [T - D]);
    const source = join(f.repo, 'readonly-source');
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, 'keep.txt'), 'preserve-me\n');
    const target = broken === 'heat' ? f.heat : f.orders;
    mkdirSync(target, { recursive: true });
    const days = join(target, 'days');
    try { symlinkSync(source, days, 'junction'); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && (error.code === 'EPERM' || error.code === 'EACCES')) {
        t.skip('directory junctions are not permitted on this platform');
        return;
      }
      throw error;
    }
    const before = treeState(source);
    const result = f.run([], { RTB_FLOW_AGGTRADES_DIR: source });
    assert.equal(result.status, 1, `${broken}: ${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, broken === 'heat' ? /Heatmap archive: failed/i : /Order-flow archive: failed/i);
    assert.match(result.stderr, /must not overlap the read-only source root/i);
    assert.equal(readArchiveStatus(broken === 'heat' ? f.orders : f.heat)?.first, '2026-01-08', `${broken}: other archive still published`);
    const log = f.log();
    assert.match(log, broken === 'heat' ? /Heatmap archive: failed/i : /Order-flow archive: failed/i);
    assert.match(log, broken === 'heat' ? /Order-flow archive: 2026-01-08/ : /Heatmap archive: .*MiB|Heatmap archive: none/);
    assert.deepEqual(treeState(source), before, `${broken}: read-only source changed`);
  }
});

test('nightly preflight refuses an archive destination inside a read-only source while still attempting the other', t => {
  const f = fixture(t, T + 3 * H, [T - D]);
  const source = join(f.repo, 'readonly-source');
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, 'keep.txt'), 'preserve-me\n');
  const before = treeState(source);
  const result = f.run([], { RTB_ARCHIVE_DIR: join(source, 'heat'), RTB_FLOW_AGGTRADES_DIR: source });
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Heatmap archive: failed/i);
  assert.match(result.stderr, /must not overlap the read-only source root/i);
  assert.equal(readArchiveStatus(f.orders)?.first, '2026-01-08');
  assert.deepEqual(treeState(source), before, 'read-only source changed');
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

test('CLI rejects write destinations overlapping read-only sources before creating or appending anything', t => {
  const base = mkdtempSync(join(tmpdir(), 'rtb-archive-cli-reject-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url));
  const runRejected = (source: string, destinations: { heat: string; orders: string; logs: string }, extraEnv: Record<string, string> = {}) => {
    mkdirSync(source, { recursive: true });
    const result = spawnSync(process.execPath, [cli, 'archive', base, '--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10'], {
      encoding: 'utf8',
      env: { ...process.env, RTB_FLOW_AGGTRADES_DIR: source, RTB_ARCHIVE_DIR: destinations.heat,
        RTB_ORDERFLOW_ARCHIVE_DIR: destinations.orders, RTB_BACKUP_DIR: join(base, 'backups'), RTB_LOG_DIR: destinations.logs,
        RTB_ARCHIVE_MAX_DAYS: '', RTB_DATA_DIR: '', HISTORY_DB: '', RTB_FLOW_LIQUIDATIONS_DIR: '', RTB_CRYPTOHFT_L2_ROOT: '', ...extraEnv },
    });
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /must not overlap the read-only source root/);
    return result;
  };

  // Log dir nested inside the read-only source: previously the catch block created and appended to it.
  const source = join(base, 'aggTrades'), nestedLogs = join(source, 'logs');
  mkdirSync(source, { recursive: true });
  runRejected(source, { heat: join(base, 'heat'), orders: join(base, 'orderflow'), logs: nestedLogs });
  assert.equal(existsSync(nestedLogs), false, 'rejected log dir was created');
  assert.deepEqual(readdirSync(source), [], 'rejected source directory was modified');
  assert.equal(existsSync(join(base, 'heat')), false);
  assert.equal(existsSync(join(base, 'orderflow')), false);

  // Parent overlap: the log dir itself contains the source.
  const parentBase = join(base, 'parent'), parentSource = join(parentBase, 'aggTrades');
  mkdirSync(parentSource, { recursive: true });
  runRejected(parentSource, { heat: join(base, 'heat2'), orders: join(base, 'orderflow2'), logs: parentBase });
  assert.deepEqual(readdirSync(parentBase), ['aggTrades'], 'rejected parent log dir gained a log file');

  // Archive roots inside a read-only source are rejected before any write.
  const rootSource = join(base, 'rootSource');
  mkdirSync(rootSource, { recursive: true });
  runRejected(rootSource, { heat: join(rootSource, 'heat'), orders: join(base, 'orderflow3'), logs: join(base, 'logs3') });
  assert.deepEqual(readdirSync(rootSource), [], 'rejected archive root created under source');
  assert.equal(existsSync(join(base, 'logs3')), false, 'no log was written for a rejected configuration');

  const orderSource = join(base, 'orderSource');
  mkdirSync(orderSource, { recursive: true });
  runRejected(orderSource, { heat: join(base, 'heat4'), orders: join(orderSource, 'orderflow'), logs: join(base, 'logs4') });
  assert.deepEqual(readdirSync(orderSource), [], 'rejected order-flow root created under source');
  assert.equal(existsSync(join(base, 'logs4')), false, 'no log was written for a rejected configuration');
});

const logEnv = (base: string, source: string, logs: string, extra: Record<string, string> = {}) => ({
  RTB_FLOW_AGGTRADES_DIR: source, RTB_ARCHIVE_DIR: join(base, 'heat'), RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'orders'),
  RTB_BACKUP_DIR: join(base, 'backups'), RTB_LOG_DIR: logs, ...extra,
});

test('CLI refuses a dated log file that is a symlink into a read-only source', t => {
  const base = mkdtempSync(join(tmpdir(), 'rtb-archive-cli-log-symlink-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const source = join(base, 'aggTrades'), logs = join(base, 'logs'), sourceFile = join(source, 'keep.txt');
  mkdirSync(source, { recursive: true }); mkdirSync(logs, { recursive: true });
  writeFileSync(sourceFile, 'preserve-me\n');
  const logFile = datedLog(logs);
  if (!symlinkOrSkip(t, sourceFile, logFile)) return;
  const before = treeState(source);
  const result = runCli(base, ['--import-aggtrades', '--from=banana'], logEnv(base, source, logs));
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /log file|symbolic link|symlink|must not overlap/i);
  assert.deepEqual(treeState(source), before, 'source file changed through log symlink');
  assert.equal(lstatSync(logFile).isSymbolicLink(), true, 'log symlink was replaced');
});

test('CLI refuses a dangling dated log symlink into a read-only source', t => {
  const base = mkdtempSync(join(tmpdir(), 'rtb-archive-cli-log-dangling-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const source = join(base, 'aggTrades'), logs = join(base, 'logs'), target = join(source, 'created-by-log.txt');
  mkdirSync(source, { recursive: true }); mkdirSync(logs, { recursive: true });
  writeFileSync(join(source, 'keep.txt'), 'preserve-me\n');
  const logFile = datedLog(logs);
  if (!symlinkOrSkip(t, target, logFile)) return;
  const before = treeState(source);
  const result = runCli(base, ['--import-aggtrades', '--from=banana'], logEnv(base, source, logs));
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /log file|symbolic link|symlink|must not overlap/i);
  assert.deepEqual(treeState(source), before, 'dangling log symlink created a source file');
  assert.equal(existsSync(target), false, 'dangling log symlink target was created');
  assert.equal(lstatSync(logFile).isSymbolicLink(), true, 'log symlink was replaced');
});

test('CLI refuses a dated log file that is a hard link to a read-only source file', t => {
  const base = mkdtempSync(join(tmpdir(), 'rtb-archive-cli-log-hardlink-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const source = join(base, 'aggTrades'), logs = join(base, 'logs'), sourceFile = join(source, 'keep.txt');
  mkdirSync(source, { recursive: true }); mkdirSync(logs, { recursive: true });
  writeFileSync(sourceFile, 'preserve-me\n');
  const logFile = datedLog(logs);
  linkSync(sourceFile, logFile);
  const before = treeState(source);
  const result = runCli(base, ['--import-aggtrades', '--from=banana'], logEnv(base, source, logs));
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /log file|hard link|must not overlap/i);
  assert.deepEqual(treeState(source), before, 'source file changed through hard-linked log');
});

test('plain archive refuses a dangling writer-guard symlink into a read-only source', t => {
  const f = fixture(t, T + 3 * H, [T - D]);
  const source = join(f.repo, 'aggTrades');
  mkdirSync(source, { recursive: true });
  const guard = join(f.heat, '.writer.guard.sqlite'), target = join(source, 'guard-created.sqlite');
  if (!symlinkOrSkip(t, target, guard)) return;
  const before = treeState(source);
  const result = f.run([], { RTB_FLOW_AGGTRADES_DIR: source });
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /writer|guard|symbolic link|symlink/i);
  assert.deepEqual(treeState(source), before, 'writer guard symlink created a source file');
  assert.equal(existsSync(target), false, 'writer guard symlink target was created');
  assert.equal(lstatSync(guard).isSymbolicLink(), true, 'writer guard symlink was replaced');
});

test('CLI protects the physical folder of a symlinked RTB_FLOW_DEPTH_DB from the log directory', t => {
  const base = mkdtempSync(join(tmpdir(), 'rtb-archive-cli-flow-symlink-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const real = join(base, 'realSource'), links = join(base, 'links'), logs = join(real, 'logs');
  mkdirSync(real, { recursive: true }); mkdirSync(links, { recursive: true });
  const realDb = join(real, 'flow.sqlite'), linkDb = join(links, 'flow.sqlite');
  writeFileSync(realDb, 'placeholder-flow-db');
  if (!symlinkOrSkip(t, realDb, linkDb)) return;
  const before = treeState(real);
  const result = runCli(base, ['--import-flow-data'], {
    RTB_FLOW_DEPTH_DB: linkDb, RTB_LOG_DIR: logs, RTB_ARCHIVE_DIR: join(base, 'heat'),
    RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'orders'), RTB_BACKUP_DIR: join(base, 'backups'),
  });
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /must not overlap the read-only source root/);
  assert.deepEqual(treeState(real), before, 'log was written inside the physical flow DB folder');
  assert.equal(existsSync(logs), false, 'log directory was created inside the physical flow DB folder');
});

test('CLI --import-flow-data on a closed WAL flow DB leaves it untouched with no sidecars (valid schema)', t => {
  const f = fixture(t, T + 3 * H, [T - D]);
  const dir = join(f.repo, 'flowSource'); mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'flow.sqlite');
  writeWalDb(dbPath, true);
  const beforeList = readdirSync(dir).sort(), beforeHash = fileHash(dbPath);
  assert.equal(existsSync(`${dbPath}-wal`), false);
  assert.equal(existsSync(`${dbPath}-shm`), false);
  const result = f.run(['--import-flow-data'], { RTB_FLOW_DEPTH_DB: dbPath });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(fileHash(dbPath), beforeHash, 'source WAL DB changed');
  assert.deepEqual(readdirSync(dir).sort(), beforeList, 'sidecars were created beside source WAL DB');
  assert.equal(existsSync(`${dbPath}-wal`), false);
  assert.equal(existsSync(`${dbPath}-shm`), false);
});

test('CLI --import-flow-data on a closed WAL flow DB with invalid schema fails without sidecars', t => {
  const f = fixture(t, T + 3 * H, [T - D]);
  const dir = join(f.repo, 'flowSource'); mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'flow.sqlite');
  writeWalDb(dbPath, false);
  const beforeList = readdirSync(dir).sort(), beforeHash = fileHash(dbPath);
  assert.equal(existsSync(`${dbPath}-wal`), false);
  assert.equal(existsSync(`${dbPath}-shm`), false);
  const result = f.run(['--import-flow-data'], { RTB_FLOW_DEPTH_DB: dbPath });
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Heatmap archive: failed/);
  assert.equal(fileHash(dbPath), beforeHash, 'source WAL DB changed');
  assert.deepEqual(readdirSync(dir).sort(), beforeList, 'sidecars were created beside source WAL DB');
  assert.equal(existsSync(`${dbPath}-wal`), false);
  assert.equal(existsSync(`${dbPath}-shm`), false);
});

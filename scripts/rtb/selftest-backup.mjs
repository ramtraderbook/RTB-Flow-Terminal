import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, existsSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('./backup.mjs', import.meta.url));
function fixture(t) {
  const root = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'rtb-backup-test-'));
  const data = path.join(root, 'runtime');
  const backups = path.join(root, 'backups');
  const daily = path.join(backups, 'daily');
  mkdirSync(data);
  const children = new Set();
  t.after(async () => {
    for (const child of children) child.kill();
    await Promise.all([...children].map(child => new Promise(resolve => child.once('close', resolve))));
    rmSync(root, { recursive: true, force: true });
  });
  return { root, data, backups, daily, children };
}
function run(f, extra = {}, command = process.execPath, args = [entry]) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, HISTORY_DB: '', RTB_ENV_FILE: path.join(f.root, 'missing.env'), RTB_DATA_DIR: f.data, RTB_BACKUP_DIR: f.backups, RTB_LOG_DIR: path.join(f.root, 'logs'), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    f.children.add(child);
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timeout = setTimeout(() => { timedOut = true; child.kill(); }, 10000);
    child.once('error', error => { clearTimeout(timeout); f.children.delete(child); reject(error); });
    child.once('close', code => { clearTimeout(timeout); f.children.delete(child); if (timedOut) reject(new Error('backup child timed out')); else resolve({ code, stdout, stderr }); });
  });
}
function names(f) { return existsSync(f.daily) ? readdirSync(f.daily).sort() : []; }
function makeDb(file) { const db = new DatabaseSync(file); db.exec('CREATE TABLE recordings (id INTEGER); INSERT INTO recordings VALUES (42)'); db.close(); }
function snapshotFixture(f, name, source) {
  const dir = path.join(f.daily, name); mkdirSync(dir, { recursive: true });
  const bytes = readFileSync(source); writeFileSync(path.join(dir, 'history.sqlite'), bytes);
  writeFileSync(path.join(dir, 'backup-manifest.json'), JSON.stringify({ verified: true, files: [{ name: 'history.sqlite', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }] }));
}

test('online backup snapshots a WAL database during writes', async t => {
  const f = fixture(t);
  const db = new DatabaseSync(path.join(f.data, 'history.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items DEFAULT VALUES');
  const timer = setInterval(() => db.exec('INSERT INTO items DEFAULT VALUES'), 5);
  try {
    const result = await run(f);
    assert.equal(result.code, 0, `backup failed: ${result.stderr}`);
    const list = names(f); assert.equal(list.length, 1);
    const copy = new DatabaseSync(path.join(f.daily, list[0], 'history.sqlite'), { readOnly: true });
    try {
      assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check, 'ok');
      const count = copy.prepare('SELECT count(*) AS n FROM items').get().n;
      assert.ok(count >= 1 && count <= db.prepare('SELECT count(*) AS n FROM items').get().n);
    } finally { copy.close(); }
  } finally { clearInterval(timer); db.close(); }
});

test('failed copy removes its partial and logs failure', async t => {
  const f = fixture(t);
  writeFileSync(path.join(f.data, 'broken.sqlite'), 'not a database');
  const result = await run(f);
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /database|sqlite/i);
  assert.deepEqual(names(f), []);
  assert.match(readFileSync(path.join(f.root, 'logs', readdirSync(path.join(f.root, 'logs'))[0]), 'utf8'), /fail/i);
});

test('retention keeps newest three daily backups and leaves other folders', async t => {
  const f = fixture(t);
  const db = new DatabaseSync(path.join(f.data, 'history.sqlite')); db.exec('CREATE TABLE items (id INTEGER)'); db.close();
  mkdirSync(f.daily, { recursive: true });
  for (const date of ['2020-01-01_0330', '2020-01-02_0330', '2020-01-03_0330', '2020-01-04_0330']) {
    snapshotFixture(f, date, path.join(f.data, 'history.sqlite'));
  }
  for (const name of ['pre-cutover-fixture', 'pre-sync-fixture']) { mkdirSync(path.join(f.backups, name)); writeFileSync(path.join(f.backups, name, 'keep'), 'safe'); }
  const result = await run(f); assert.equal(result.code, 0, result.stderr);
  const list = names(f); assert.equal(list.length, 3); assert.deepEqual(list.slice(0, 2), ['2020-01-03_0330', '2020-01-04_0330']);
  for (const name of ['pre-cutover-fixture', 'pre-sync-fixture']) assert.equal(readFileSync(path.join(f.backups, name, 'keep'), 'utf8'), 'safe');
});

test('insufficient free disk refuses without a partial or changed data', async t => {
  const f = fixture(t); makeDb(path.join(f.data, 'history.sqlite')); writeFileSync(path.join(f.data, 'state.json'), '{"test":true}');
  const result = await run(f, { RTB_TEST_FREE_BYTES: '0' });
  assert.notEqual(result.code, 0); assert.match(result.stderr, /free|space|disk/i);
  assert.deepEqual(names(f), []); assert.equal(readFileSync(path.join(f.data, 'state.json'), 'utf8'), '{"test":true}');
});

const rtb = fileURLToPath(new URL('./rtb.ps1', import.meta.url));
function restore(f, ...args) { return run(f, {}, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', rtb, 'restore', ...args, '-NoServer']); }
function restoreWithEnv(f, env) { return run(f, env, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', rtb, 'restore', 'latest', '-Yes', '-NoServer']); }
async function waitFor(check) {
  const end = Date.now() + 7000;
  while (Date.now() < end) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 25)); }
  throw new Error('timed out waiting for restore lock');
}
async function prepared(t) {
  const f = fixture(t); makeDb(path.join(f.data, 'history.sqlite')); writeFileSync(path.join(f.data, 'state.json'), 'backup');
  const result = await run(f); assert.equal(result.code, 0, result.stderr);
  writeFileSync(path.join(f.data, 'state.json'), 'current');
  writeFileSync(path.join(f.data, 'history.sqlite-wal'), 'old wal');
  return f;
}

test('restore moves current files aside and restores the verified backup', async t => {
  const f = fixture(t);
  const db = new DatabaseSync(path.join(f.data, 'history.sqlite')); db.exec('CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (42)'); db.close();
  writeFileSync(path.join(f.data, 'state.json'), '{"version":"backup"}');
  const backup = await run(f); assert.equal(backup.code, 0, backup.stderr);
  assert.equal(readFileSync(path.join(f.daily, names(f)[0], 'state.json'), 'utf8'), '{"version":"backup"}');
  writeFileSync(path.join(f.data, 'state.json'), '{"version":"current"}');
  writeFileSync(path.join(f.data, 'history.sqlite-wal'), 'old wal');
  writeFileSync(path.join(f.data, 'history.sqlite-shm'), 'old shm');
  const result = await restore(f, 'latest', '-Yes'); assert.equal(result.code, 0, result.stdout + result.stderr);
  const before = readdirSync(f.backups).filter(n => n.startsWith('before-restore-')); assert.equal(before.length, 1);
  for (const [file, value] of [['state.json', '{"version":"current"}'], ['history.sqlite-wal', 'old wal'], ['history.sqlite-shm', 'old shm']]) assert.equal(readFileSync(path.join(f.backups, before[0], file), 'utf8'), value);
  assert.equal(readFileSync(path.join(f.data, 'state.json'), 'utf8'), '{"version":"backup"}');
  const restored = new DatabaseSync(path.join(f.data, 'history.sqlite'), { readOnly: true });
  try { assert.equal(restored.prepare('SELECT id FROM items').get().id, 42); } finally { restored.close(); }
});

test('restore refuses missing or unverified backups and does not change current files', async t => {
  const f = fixture(t); writeFileSync(path.join(f.data, 'state.json'), 'current');
  mkdirSync(path.join(f.daily, '2020-01-01_0330'), { recursive: true });
  for (const name of ['missing', '2020-01-01_0330']) {
    const result = await restore(f, name, '-Yes'); assert.notEqual(result.code, 0, result.stdout + result.stderr); assert.match(result.stdout + result.stderr, /backup.*(missing|invalid|verified|found)/i);
    assert.equal(readFileSync(path.join(f.data, 'state.json'), 'utf8'), 'current');
    assert.equal(readdirSync(f.backups).filter(n => n.startsWith('before-restore-')).length, 0);
  }
});

test('restore refuses while the instance lock is held', async t => {
  const f = await prepared(t);
  const ready = path.join(f.root, 'ready'), end = path.join(f.root, 'end');
  const dummy = path.join(f.root, 'dummy.mjs');
  writeFileSync(dummy, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(ready)}, 'ready'); setInterval(() => { if (fs.existsSync(${JSON.stringify(end)})) process.exit(0); }, 50);`);
  const moduleUrl = new URL('./launch.mjs', import.meta.url).href;
  const opts = { cwd: f.root, env: { HISTORY_DB: path.join(f.data, 'history.sqlite') }, entry: dummy, nodeArgs: [], stateDir: path.join(f.root, 'launcher-state'), logFile: path.join(f.root, 'launcher.log'), echo: false };
  const launcher = run(f, {}, process.execPath, ['--input-type=module', '-e', `import(${JSON.stringify(moduleUrl)}).then(m => m.runLauncher(${JSON.stringify(opts)})).then(r => process.exit(r.exitCode));`]);
  try {
    await waitFor(() => existsSync(ready));
    const result = await restore(f, 'latest', '-Yes');
    assert.notEqual(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /server still running/i);
    assert.equal(readFileSync(path.join(f.data, 'state.json'), 'utf8'), 'current');
    assert.equal(readFileSync(path.join(f.data, 'history.sqlite-wal'), 'utf8'), 'old wal');
    assert.equal(readdirSync(f.backups).filter(n => n.startsWith('before-restore-')).length, 0);
  } finally { writeFileSync(end, 'end'); const result = await launcher; assert.equal(result.code, 0, result.stderr); }
});

test('launcher refuses while restore holds the instance lock', async t => {
  const f = await prepared(t); const marker = path.join(f.root, 'held');
  const restoring = restoreWithEnv(f, { RTB_TEST_RESTORE_MARKER: marker, RTB_TEST_RESTORE_HOLD_MS: '2500' });
  try {
    await waitFor(() => existsSync(marker));
    const moduleUrl = new URL('./launch.mjs', import.meta.url).href;
    const code = `import(${JSON.stringify(moduleUrl)}).then(m => m.runLauncher({cwd:${JSON.stringify(f.root)},env:{HISTORY_DB:${JSON.stringify(path.join(f.data, 'history.sqlite'))}}})).then(r => process.exit(r.exitCode));`;
    const launch = await run(f, {}, process.execPath, ['--input-type=module', '-e', code]);
    assert.equal(launch.code, 75, launch.stderr);
  } finally { const result = await restoring; assert.equal(result.code, 0, result.stdout + result.stderr); }
});

test('copy failure rolls every original file back', async t => {
  const f = await prepared(t);
  const result = await restoreWithEnv(f, { RTB_TEST_RESTORE_FAIL_AFTER: '1' });
  assert.notEqual(result.code, 0, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /fail/i);
  assert.equal(readFileSync(path.join(f.data, 'state.json'), 'utf8'), 'current');
  assert.equal(readFileSync(path.join(f.data, 'history.sqlite-wal'), 'utf8'), 'old wal');
});

test('restore refuses without confirmation and does not change current files', async t => {
  const f = fixture(t); makeDb(path.join(f.data, 'history.sqlite')); writeFileSync(path.join(f.data, 'state.json'), 'backup');
  const backup = await run(f); assert.equal(backup.code, 0, backup.stderr);
  writeFileSync(path.join(f.data, 'state.json'), 'current');
  const result = await restore(f, 'latest'); assert.notEqual(result.code, 0, result.stdout + result.stderr); assert.match(result.stdout + result.stderr, /confirm/i);
  assert.equal(readFileSync(path.join(f.data, 'state.json'), 'utf8'), 'current');
  assert.equal(readdirSync(f.backups).filter(n => n.startsWith('before-restore-')).length, 0);
});

test('empty runtime never publishes a verified daily backup', async t => {
  const f = fixture(t);
  const result = await run(f);
  assert.notEqual(result.code, 0, result.stdout + result.stderr);
  assert.deepEqual(names(f), []);
  assert.match(readFileSync(path.join(f.root, 'logs', readdirSync(path.join(f.root, 'logs'))[0]), 'utf8'), /fail/i);
});

test('restore rejects an empty verified manifest without moving current files', async t => {
  const f = fixture(t);
  const name = '2020-01-01_0330';
  const snapshot = path.join(f.daily, name);
  mkdirSync(snapshot, { recursive: true });
  writeFileSync(path.join(snapshot, 'backup-manifest.json'), JSON.stringify({ verified: true, files: [] }));
  makeDb(path.join(f.data, 'history.sqlite'));
  writeFileSync(path.join(f.data, 'history.sqlite-wal'), 'original wal');
  writeFileSync(path.join(f.data, 'history.sqlite-shm'), 'original shm');
  const bytes = () => Object.fromEntries(readdirSync(f.data).map(file => [file, readFileSync(path.join(f.data, file))]));
  const before = bytes();
  const result = await restore(f, name, '-Yes');
  assert.notEqual(result.code, 0, result.stdout + result.stderr);
  assert.deepEqual(bytes(), before);
  assert.deepEqual(readdirSync(f.backups), ['daily']);
});

test('empty data does not prune existing valid snapshots', async t => {
  const f = fixture(t); const source = path.join(f.root, 'fixture.sqlite'); makeDb(source);
  for (const date of ['2020-01-01_0330', '2020-01-02_0330', '2020-01-03_0330', '2020-01-04_0330']) snapshotFixture(f, date, source);
  const before = names(f); const result = await run(f);
  assert.notEqual(result.code, 0, result.stdout + result.stderr); assert.deepEqual(names(f), before);
  for (const name of before) assert.deepEqual(readFileSync(path.join(f.daily, name, 'history.sqlite')), readFileSync(source));
});

test('invalid snapshots are labelled invalid and cannot be restored', async t => {
  const f = fixture(t); makeDb(path.join(f.data, 'history.sqlite'));
  const name = '2020-01-01_0330'; const source = path.join(f.root, 'broken.sqlite'); writeFileSync(source, 'not a database');
  snapshotFixture(f, name, source);
  const list = await run(f, {}, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', rtb, 'backups']);
  assert.equal(list.code, 0, list.stdout + list.stderr); assert.match(list.stdout, /2020-01-01_0330.*invalid/i);
  const before = readFileSync(path.join(f.data, 'history.sqlite')); const result = await restore(f, name, '-Yes');
  assert.notEqual(result.code, 0, result.stdout + result.stderr); assert.deepEqual(readFileSync(path.join(f.data, 'history.sqlite')), before);
  assert.deepEqual(readdirSync(f.backups), ['daily']);
});

test('missing files, wrong sizes and wrong hashes are rejected by listing and both restore checks', async t => {
  for (const kind of ['missing', 'size', 'hash']) {
    const f = fixture(t); makeDb(path.join(f.data, 'history.sqlite'));
    const name = '2020-01-01_0330', dir = path.join(f.daily, name);
    if (kind === 'missing') {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'backup-manifest.json'), JSON.stringify({ verified: true, files: [{ name: 'missing.sqlite', bytes: 1, sha256: '0'.repeat(64) }] }));
    } else {
      snapshotFixture(f, name, path.join(f.data, 'history.sqlite'));
      const file = path.join(dir, 'history.sqlite'), bytes = readFileSync(file);
      if (kind === 'size') writeFileSync(file, Buffer.concat([bytes, Buffer.from([0])]));
      else { bytes[100] ^= 1; writeFileSync(file, bytes); }
    }
    const list = await run(f, {}, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', rtb, 'backups']);
    assert.equal(list.code, 0, list.stdout + list.stderr); assert.match(list.stdout, /2020-01-01_0330.*invalid/i);
    const original = readFileSync(path.join(f.data, 'history.sqlite'));
    const ps = await restore(f, name, '-Yes'); assert.notEqual(ps.code, 0, ps.stdout + ps.stderr);
    const node = await run(f, {}, process.execPath, [fileURLToPath(new URL('./restore.mjs', import.meta.url)), name]); assert.notEqual(node.code, 0, node.stdout + node.stderr);
    assert.deepEqual(readFileSync(path.join(f.data, 'history.sqlite')), original); assert.deepEqual(readdirSync(f.backups), ['daily']);
  }
});

test('listing verifies WAL-mode snapshot without writing sidecar files', async t => {
  const f = fixture(t); const src = path.join(f.root, 'wal.sqlite');
  const db = new DatabaseSync(src); db.exec('PRAGMA journal_mode=WAL; CREATE TABLE recordings (id INTEGER)'); db.close();
  snapshotFixture(f, '2020-01-01_0330', src);
  const dir = path.join(f.daily, '2020-01-01_0330'); const before = readdirSync(dir);
  const result = await run(f, {}, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', rtb, 'backups']);
  assert.equal(result.code, 0, result.stdout + result.stderr); assert.match(result.stdout, /verified/i); assert.deepEqual(readdirSync(dir), before);
});

test('retention counts only verified snapshots and leaves invalid ones untouched', async t => {
  const f = fixture(t); makeDb(path.join(f.data, 'history.sqlite'));
  for (const date of ['2020-01-01_0330', '2020-01-02_0330', '2020-01-03_0330']) snapshotFixture(f, date, path.join(f.data, 'history.sqlite'));
  const invalid = path.join(f.daily, '2020-01-04_0330'); mkdirSync(invalid); writeFileSync(path.join(invalid, 'backup-manifest.json'), JSON.stringify({ verified: true, files: [] }));
  const result = await run(f); assert.equal(result.code, 0, result.stderr);
  assert.ok(!existsSync(path.join(f.daily, '2020-01-01_0330'))); assert.ok(existsSync(invalid));
  assert.ok(existsSync(path.join(f.daily, '2020-01-02_0330'))); assert.ok(existsSync(path.join(f.daily, '2020-01-03_0330')));
});

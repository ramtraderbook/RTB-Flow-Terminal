import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArchiveStatus } from '../src/rtb/archive/location.mts';
import { checkOrderflowArchive, formatOrderflowCheck } from '../src/rtb/archive/orderflow-check.mts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';

const D = 86_400_000, T = Date.UTC(2026, 0, 1), ID = 'binance:BTCUSDT';
const CLI = fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url));
function day(at: number, extra = false) {
  const d = emptyOrderDay(at);
  d.footprint.push({ inst: ID, t: at, step: 10, bins: [[100, 5, 2]], stats: null });
  if (extra) d.prints.push({ id: ID, t: at + 1000, side: 'buy', price: 100, usd: 30_000 });
  return d;
}
function treeState(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name, full = join(dir, entry.name);
      if (entry.isDirectory()) { out[rel] = `dir:${statSync(full).mtimeMs}`; walk(full, rel); }
      else out[rel] = `${createHash('sha256').update(readFileSync(full)).digest('hex')}:${statSync(full).mtimeMs}`;
    }
  };
  walk(root, ''); return out;
}
function setup(t: TestContext, days = 1) {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (let i = 0; i < days; i++) writeOrderDay(root, day(T + i * D));
  const status = publishOrderflow(root)!;
  return { root, snapshot: join(root, 'snapshots', status.generation), pointer: join(root, 'current.json') };
}
const unchanged = (t: TestContext, root: string, run: () => void): void => {
  const before = treeState(root); run(); assert.deepEqual(treeState(root), before, 'archive directory changed');
};
test('complete archive reports complete and compares newest days in full', t => {
  const { root, snapshot } = setup(t, 2);
  let report: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { report = checkOrderflowArchive(root); });
  assert.equal(report!.status, 'complete');
  assert.deepEqual(formatOrderflowCheck(report!), ['Order-flow check: complete, 2 days (2026-01-01 -> 2026-01-02), 2 compared in full']);
  assert.ok(existsSync(join(snapshot, `btc/cbars/${T}.bin`)));
});
test('missing and empty assets are findings without changing the archive', t => {
  const missing = setup(t, 1), rel = `btc/cbars/${T}.bin`;
  rmSync(join(missing.snapshot, rel));
  let r1: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, missing.root, () => { r1 = checkOrderflowArchive(missing.root); });
  assert.equal(r1!.status, 'incomplete');
  assert.match(r1!.incomplete[0]!.issues.join(' '), new RegExp(`${rel}.*missing|missing.*${rel}`));
  const empty = setup(t, 1);
  writeFileSync(join(empty.snapshot, rel), '');
  let r2: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, empty.root, () => { r2 = checkOrderflowArchive(empty.root); });
  assert.equal(r2!.status, 'incomplete');
  assert.match(r2!.incomplete[0]!.issues.join(' '), new RegExp(`${rel}.*empty|empty.*${rel}`));
});
test('a day that should be published but is absent from the generation is reported', t => {
  const { root, pointer } = setup(t, 2), status = readArchiveStatus(root)!;
  writeFileSync(pointer, `${JSON.stringify({ ...status, inputs: status.inputs.filter(name => name.startsWith('2026-01-01.')) })}\n`);
  let report: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { report = checkOrderflowArchive(root); });
  assert.equal(report!.status, 'incomplete');
  assert.equal(report!.incomplete[0]!.day, '2026-01-02');
  assert.match(report!.incomplete[0]!.issues.join(' '), /not in the generation/i);
});
test('newest day published from a smaller input is reported', t => {
  const { root } = setup(t, 1);
  writeOrderDay(root, day(T, true), { replace: true });
  let report: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { report = checkOrderflowArchive(root); });
  assert.equal(report!.status, 'incomplete');
  assert.equal(report!.incomplete[0]!.day, '2026-01-01');
  assert.match(report!.incomplete[0]!.issues.join(' '), /selected input|differs/i);
});
test('altered served content is caught within newest 8 and older days are presence-only', t => {
  const { root, snapshot } = setup(t, 1), path = join(snapshot, `btc/cbars/${T}.bin`), saved = readFileSync(path);
  writeFileSync(path, Buffer.from(saved.map((b, i) => i === saved.length - 1 ? b ^ 1 : b)));
  let one: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { one = checkOrderflowArchive(root); });
  assert.equal(one!.status, 'incomplete');
  assert.match(one!.incomplete[0]!.issues.join(' '), /differs/i);
  const nine = setup(t, 9), oldPath = join(nine.snapshot, `btc/cbars/${T}.bin`), old = readFileSync(oldPath);
  writeFileSync(oldPath, Buffer.from(old.map((b, i) => i === old.length - 1 ? b ^ 1 : b)));
  let report: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, nine.root, () => { report = checkOrderflowArchive(nine.root); });
  assert.equal(report!.status, 'complete');
  assert.equal(report!.compared, 8);
  assert.equal(report!.total, 9);
});
test('missing or corrupt pointer and unreadable input are findings, not crashes', t => {
  const { root, snapshot, pointer } = setup(t, 1), original = readFileSync(pointer);
  rmSync(pointer);
  let missing: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { missing = checkOrderflowArchive(root); });
  assert.equal(missing!.status, 'unable');
  assert.match(missing!.error ?? '', /pointer/i);
  writeFileSync(pointer, '{broken');
  let corrupt: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { corrupt = checkOrderflowArchive(root); });
  assert.equal(corrupt!.status, 'unable');
  writeFileSync(pointer, original);
  writeFileSync(join(root, 'days', readdirSync(join(root, 'days')).find(name => name.endsWith('.rto.gz'))!), 'not a gzip day');
  let unreadable: ReturnType<typeof checkOrderflowArchive> | undefined;
  unchanged(t, root, () => { unreadable = checkOrderflowArchive(root); });
  assert.equal(unreadable!.status, 'incomplete');
  assert.equal(unreadable!.incomplete[0]!.day, '2026-01-01');
  assert.ok(existsSync(snapshot));
});
test('a generation replaced while the check runs is reported as changed meanwhile', t => {
  const { root, pointer } = setup(t, 1), real = fs.readFileSync;
  let swapped = false;
  const other = JSON.parse(readFileSync(pointer, 'utf8')) as { generation: string };
  other.generation = 'b'.repeat(64);
  const swappedPointer = `${JSON.stringify(other)}\n`;
  const mock = t.mock.method(fs, 'readFileSync', (path: Parameters<typeof fs.readFileSync>[0], ...rest: unknown[]) => {
    const value = (real as (...args: unknown[]) => unknown).call(fs, path, ...rest);
    if (String(path).endsWith('.bin')) swapped = true;
    if (swapped && String(path) === pointer) return typeof rest[0] === 'string' ? swappedPointer : Buffer.from(swappedPointer);
    return value;
  });
  try {
    syncBuiltinESMExports();
    const report = checkOrderflowArchive(root);
    assert.equal(report.status, 'changed');
    assert.deepEqual(formatOrderflowCheck(report), ['Order-flow check: could not check, changed meanwhile']);
  } finally { mock.mock.restore(); syncBuiltinESMExports(); }
});
test('S18: missing or malformed delivery manifest cannot report complete', t => {
  const { root, snapshot } = setup(t);
  const manifest = join(snapshot, 'btc', 'latest.json');
  rmSync(manifest);
  unchanged(t, root, () => assert.notEqual(checkOrderflowArchive(root).status, 'complete'));
  writeFileSync(manifest, '{');
  unchanged(t, root, () => assert.notEqual(checkOrderflowArchive(root).status, 'complete'));
});
test('delivery manifest bounds, sets, range and generation must match the generation; notice fields are accepted', t => {
  const { root, snapshot } = setup(t, 2);
  const manifestPath = join(snapshot, 'btc', 'latest.json');
  const original = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, any>;
  writeFileSync(manifestPath, `${JSON.stringify({ ...original, coverage: [{ from: 1, to: 2 }], provenance: 'notice fields' })}\n`);
  unchanged(t, root, () => assert.equal(checkOrderflowArchive(root).status, 'complete'));
  const wrong = [
    { ...original, first: original.first + D },
    { ...original, through: original.through + D },
    { ...original, generation: 'c'.repeat(64) },
    { ...original, sets: { ...original.sets, cbars: 1 } },
    { ...original, bounds: { ...original.bounds, cbars: { first: original.bounds.cbars.first + D, last: original.bounds.cbars.last + D } } },
    { ...original, bounds: { ...original.bounds, cbars: { first: 0, last: 0 } } },
  ];
  for (const bad of wrong) {
    writeFileSync(manifestPath, `${JSON.stringify(bad)}\n`);
    let report: ReturnType<typeof checkOrderflowArchive> | undefined;
    unchanged(t, root, () => { report = checkOrderflowArchive(root); });
    assert.notEqual(report!.status, 'complete', JSON.stringify(bad));
  }
});
test('CLI check has exact complete/incomplete lines, exit codes and no log writes', t => {
  const { root, snapshot } = setup(t, 1), logsBase = mkdtempSync(join(tmpdir(), 'rtb-check-logs-'));
  t.after(() => rmSync(logsBase, { recursive: true, force: true }));
  const logs = join(logsBase, 'logs');
  const run = () => spawnSync(process.execPath, [CLI, 'archive', root, '--check-orderflow'], {
    encoding: 'utf8', env: { ...process.env, RTB_ORDERFLOW_ARCHIVE_DIR: root, RTB_LOG_DIR: logs, RTB_ARCHIVE_MAX_DAYS: '' },
  });
  const complete = run();
  assert.equal(complete.status, 0, complete.stderr);
  assert.equal(complete.stdout, 'Order-flow check: complete, 1 days (2026-01-01 -> 2026-01-01), 1 compared in full\n');
  assert.equal(existsSync(logs), false, 'check wrote a log directory');
  rmSync(join(snapshot, `btc/cbars/${T}.bin`));
  const incomplete = run(), lines = incomplete.stdout.trimEnd().split('\n');
  assert.equal(incomplete.status, 1);
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /^Order-flow check: 2026-01-01: .*btc\/cbars\/\d+\.bin.*missing/);
  assert.equal(lines[1], 'Order-flow check: INCOMPLETE, 1 day(s)');
  assert.equal(existsSync(logs), false, 'incomplete check wrote a log directory');
  const combined = spawnSync(process.execPath, [CLI, 'archive', root, '--check-orderflow', '--import-flow-data'], {
    encoding: 'utf8', env: { ...process.env, RTB_ORDERFLOW_ARCHIVE_DIR: root, RTB_LOG_DIR: logs, RTB_ARCHIVE_MAX_DAYS: '' },
  });
  assert.notEqual(combined.status, 0);
  assert.equal(existsSync(logs), false);
});

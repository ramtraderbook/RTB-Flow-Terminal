import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { emptyOrderDay, encodeOrderDay, type OrderflowDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';

const M = 60_000, D = 86_400_000, T = Date.UTC(2026, 11, 10);
const A = 'gateio:BTC_USDT', B = 'binance:BTCUSDT';
const sha = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

function sampleDay(at: number, extra = false): OrderflowDay {
  const d = emptyOrderDay(at);
  d.footprint.push({ inst: A, t: at, step: 10, bins: [[100, 103.12500000001, 7, 2, 1]], stats: null },
    { inst: B, t: at + 2 * M, step: 20, bins: [[50, 20, 32]], stats: null });
  const seconds = new Float32Array(180); seconds[0] = 4; seconds[120 + 9] = 1001;
  d.flow.push({ inst: A, t: at, seconds: Buffer.from(seconds.buffer).toString('base64') });
  d.prints.push({ id: A, t: at + 10, side: 'sell', price: 1000, usd: 30001.001, n: 2, lo: 999, hi: 1001 });
  if (extra) d.prints.push({ id: B, t: at + 20, side: 'buy', price: 1001, usd: 25_000, n: 1, lo: 1000, hi: 1002 });
  d.liquidations.push({ id: B, t: at + 20, side: 'long', price: 1000, usd: 444.25, reported: 1002, kind: 'bankruptcy' });
  d.absorption.push({ id: A, t0: at + 1, side: 'buy', price: 1000, steps: [[1.1, 2000, 4, at, at + 1]] });
  d.absorptionMinutes.push({ id: A, t: at, n: 2, mean: 3, m2: 4, floor: 5 });
  d.oi.push({ instrument_id: B, interval_ms: M, bucket_start: at, bucket_end: at + M, close_base: 7.123456789,
    close_quote: 7501, last_observation_timestamp: at + 50_000, high_base: 8.125 });
  return d;
}

function writeSequence(root: string, seq: number, d: OrderflowDay): string {
  const bytes = encodeOrderDay(d), name = `${new Date(d.day).toISOString().slice(0, 10)}.${seq}.${sha(bytes)}.rto.gz`;
  mkdirSync(join(root, 'days'), { recursive: true });
  writeFileSync(join(root, 'days', name), bytes);
  return name;
}

function writeLegacy(root: string, d: OrderflowDay): string {
  const bytes = encodeOrderDay(d), name = `${new Date(d.day).toISOString().slice(0, 10)}.${sha(bytes)}.rto.gz`;
  mkdirSync(join(root, 'days'), { recursive: true });
  writeFileSync(join(root, 'days', name), bytes);
  return name;
}

function treeState(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name, full = join(dir, entry.name);
      if (entry.isDirectory()) { out[rel] = 'dir'; walk(full, rel); }
      else out[rel] = sha(readFileSync(full));
    }
  };
  walk(root, '');
  return out;
}

test('publication output stays byte-identical across selection, repair, refusal and retention cases', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const warnings: string[] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => { warnings.push(args.join(' ')); });
  const checkpoint = (expected: string, name: string): void => {
    assert.equal(sha(JSON.stringify(treeState(root))), expected, `${name}: archive tree changed`);
  };
  writeOrderDay(root, sampleDay(T));
  const first = publishOrderflow(root)!;
  checkpoint('565649a633c1a7f9a94d4423dd7345fce81313f7a9658cb04b9d42e457b3eaa3', 'first publication');
  assert.deepEqual(first.inputs.length, 1);

  writeOrderDay(root, sampleDay(T + D));
  const added = publishOrderflow(root)!;
  checkpoint('7599c3509fc67e706c597f5e0bcb41dec73f76fa1ef226fc04d8b9d38dd2e1b3', 'new day added');
  assert.deepEqual(added.inputs.length, 2);

  writeOrderDay(root, sampleDay(T, true), { replace: true });
  publishOrderflow(root);
  checkpoint('15efe2a51aed9fedaefa6ad650bc51ddadaed847468fccf886dcda26cb78dec4', 'higher sequence');

  const lossy = emptyOrderDay(T);
  lossy.liquidations.push({ id: A, t: T + 5 * M, side: 'long', price: 900, usd: 100, reported: 900, kind: 'fill' });
  writeSequence(root, 9, lossy);
  publishOrderflow(root);
  checkpoint('5870e33f54e54a77f2cf1e7d38ebd1b866dfc11589c5038934c94ead7927240e', 'lossy higher sequence');

  writeLegacy(root, sampleDay(T + 2 * D));
  publishOrderflow(root);
  checkpoint('95a74123c201289b49a813088acbf60fecbbb07be7dcf5d98360ce4dbf78a545', 'legacy name');

  for (const k of [3, 4]) {
    const imported = emptyOrderDay(T + k * D, 'CryptoHFT via RTB Flow Data (liquidations)');
    imported.liquidations.push({ id: A, t: T + k * D + 1000, side: 'long', price: 100, usd: 150, reported: 100, kind: 'fill' });
    writeOrderDay(root, imported);
  }
  publishOrderflow(root);
  checkpoint('01554d91adbc2753f8041ce4d69275a457d6da4ea23b09cf3724366949d5b8e2', 'liquidation-only days');

  const bad = Buffer.from('not a complete order-flow day');
  mkdirSync(join(root, 'days'), { recursive: true });
  writeFileSync(join(root, 'days', `${new Date(T + 5 * D).toISOString().slice(0, 10)}.1.${sha(bad)}.rto.gz`), bad);
  const beforeUnreadable = warnings.length;
  publishOrderflow(root);
  const unreadableWarnings = warnings.slice(beforeUnreadable);
  assert.ok(unreadableWarnings.some(line => line.includes('ignoring unreadable input')));
  assert.ok(unreadableWarnings.some(line => line.includes('skipping 2026-12-15: no readable, renderable input')));
  checkpoint('d22b6ee899dc6abc704cc0f459ec7687b053caaf9239b3d73b882eb1f04ac343', 'unreadable input');

  const status = JSON.parse(readFileSync(join(root, 'current.json'), 'utf8')) as { generation: string };
  rmSync(join(root, 'snapshots', status.generation, `btc/cbars/${T}.bin`));
  const repaired = publishOrderflow(root)!;
  assert.equal(repaired.generation, status.generation);
  checkpoint('d22b6ee899dc6abc704cc0f459ec7687b053caaf9239b3d73b882eb1f04ac343', 'missing asset rebuilt');

  const retained = publishOrderflow(root, 3)!;
  assert.deepEqual(retained.inputs.map(name => name.slice(0, 10)), ['2026-12-12', '2026-12-13', '2026-12-14']);
  checkpoint('6019e2716a6d4cdda1cf6e0501962a007997a12a51fd120cfa846b15f705b665', 'retention limit');

  const repeated = publishOrderflow(root, 3)!;
  assert.deepEqual(repeated, retained);
  checkpoint('6019e2716a6d4cdda1cf6e0501962a007997a12a51fd120cfa846b15f705b665', 'unchanged repeat');
});

const space = (): number => Number.MAX_SAFE_INTEGER;
type BudgetPublisher = (root: string, maxDays?: number, available?: () => number, keptBytesBudget?: number) => ReturnType<typeof publishOrderflow>;

type Scenario = 'new-day' | 'only-day' | 'missing-asset' | 'higher-sequence';
type Fault = 'remove' | 'alter' | 'ebusy';

function prepareScenario(root: string, scenario: Scenario): string {
  if (scenario === 'only-day') return writeSequence(root, 1, sampleDay(T));
  if (scenario === 'new-day') {
    writeOrderDay(root, sampleDay(T));
    assert.ok(publishOrderflow(root, undefined, space));
    return writeSequence(root, 1, sampleDay(T + D));
  }
  if (scenario === 'missing-asset') {
    const name = writeSequence(root, 1, sampleDay(T));
    const first = publishOrderflow(root, undefined, space);
    assert.ok(first);
    rmSync(join(root, 'snapshots', first.generation, `btc/cbars/${T}.bin`));
    return name;
  }
  writeOrderDay(root, sampleDay(T));
  assert.ok(publishOrderflow(root, undefined, space));
  writeOrderDay(root, sampleDay(T, true), { replace: true });
  return readdirSync(join(root, 'days')).find(name => /\.2\./.test(name))!;
}

function publicationResult(root: string) {
  return {
    pointer: readFileSync(join(root, 'current.json'), 'utf8'),
    anchors: readFileSync(join(root, 'anchors.json'), 'utf8'),
    snapshots: treeState(join(root, 'snapshots')),
  };
}

function runWithFault(t: TestContext, root: string, targetPath: string, fault: Fault): ReturnType<typeof publishOrderflow> {
  if (fault !== 'ebusy') {
    let fired = false;
    return publishOrderflow(root, undefined, () => {
      if (!fired) {
        fired = true;
        if (fault === 'remove') rmSync(targetPath);
        else {
          const bytes = readFileSync(targetPath);
          bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
          writeFileSync(targetPath, bytes);
        }
      }
      return space();
    });
  }
  let after = false;
  const real = fs.readFileSync;
  const mock = t.mock.method(fs, 'readFileSync', (path: Parameters<typeof fs.readFileSync>[0], ...rest: unknown[]) => {
    if (after && String(path).toLowerCase() === targetPath.toLowerCase()) {
      const error = new Error('EBUSY: resource busy or locked') as NodeJS.ErrnoException;
      error.code = 'EBUSY';
      throw error;
    }
    return (real as (...args: unknown[]) => unknown).call(fs, path, ...rest);
  });
  try {
    syncBuiltinESMExports();
    return publishOrderflow(root, undefined, () => { after = true; return space(); });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
}

test('a permanently lost second read does not reduce publication versus the validated input', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-second-read-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeSequence(root, 1, sampleDay(T));
  publishOrderflow(root, undefined, space);
  const next = writeSequence(root, 1, sampleDay(T + D));
  let removed = false;
  const published = publishOrderflow(root, undefined, () => {
    if (!removed) { removed = true; rmSync(join(root, 'days', next)); }
    return space();
  });
  assert.equal(removed, true);
  assert.ok(published?.inputs.includes(next));
  assert.ok(publishOrderflow(root, undefined, space)?.inputs.includes(next));
});

test('a fault after resolution still publishes the validated day in every scenario', t => {
  const roots: string[] = [];
  t.after(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });
  for (const scenario of ['new-day', 'only-day', 'missing-asset', 'higher-sequence'] as const) {
    for (const fault of ['remove', 'alter', 'ebusy'] as const) {
      const controlRoot = mkdtempSync(join(tmpdir(), `rtb-orderflow-control-${scenario}-${fault}-`));
      const faultRoot = mkdtempSync(join(tmpdir(), `rtb-orderflow-fault-${scenario}-${fault}-`));
      roots.push(controlRoot, faultRoot);
      const targetName = prepareScenario(controlRoot, scenario);
      assert.equal(prepareScenario(faultRoot, scenario), targetName, `${scenario}/${fault}: setup mismatch`);
      const controlStatus = publishOrderflow(controlRoot, undefined, space);
      assert.ok(controlStatus, `${scenario}/${fault}: control publication`);
      const faultStatus = runWithFault(t, faultRoot, join(faultRoot, 'days', targetName), fault);
      assert.ok(faultStatus, `${scenario}/${fault}: fault publication returned nothing`);
      assert.ok(faultStatus.inputs.includes(targetName), `${scenario}/${fault}: validated input omitted`);
      assert.deepEqual(faultStatus, controlStatus, `${scenario}/${fault}: publication result differs`);
      assert.deepEqual(publicationResult(faultRoot), publicationResult(controlRoot), `${scenario}/${fault}: output tree differs`);
    }
  }
});

test('a small kept-bytes budget seam reads the day from disk again during staging', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-budget-seam-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = writeSequence(root, 1, sampleDay(T));
  const targetPath = join(root, 'days', name);
  let reads = 0;
  const real = fs.readFileSync;
  const mock = t.mock.method(fs, 'readFileSync', (path: Parameters<typeof fs.readFileSync>[0], ...rest: unknown[]) => {
    if (String(path).toLowerCase() === targetPath.toLowerCase()) reads++;
    return (real as (...args: unknown[]) => unknown).call(fs, path, ...rest);
  });
  let status: ReturnType<typeof publishOrderflow> = null;
  try {
    syncBuiltinESMExports();
    status = (publishOrderflow as unknown as BudgetPublisher)(root, undefined, space, 1);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(status?.inputs.includes(name));
  assert.equal(reads, 2, 'resolution and staging each read the exact input from disk');
});

test('a reused day whose asset disappears between resolution and staging is rebuilt from disk', t => {
  const roots: string[] = [];
  t.after(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });
  const setup = (): { root: string; oldGeneration: string } => {
    const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-late-missing-asset-'));
    roots.push(root);
    writeSequence(root, 1, sampleDay(T));
    const first = publishOrderflow(root, undefined, space);
    assert.ok(first);
    writeSequence(root, 1, sampleDay(T + D));
    return { root, oldGeneration: first.generation };
  };
  const control = setup(), fault = setup();
  const controlStatus = publishOrderflow(control.root, undefined, space);
  assert.ok(controlStatus);
  let removed = false;
  const faultStatus = publishOrderflow(fault.root, undefined, () => {
    if (!removed) {
      removed = true;
      rmSync(join(fault.root, 'snapshots', fault.oldGeneration, `btc/cbars/${T}.bin`));
    }
    return space();
  });
  assert.equal(removed, true);
  assert.ok(faultStatus);
  assert.deepEqual(faultStatus, controlStatus);
  assert.equal(readFileSync(join(fault.root, 'current.json'), 'utf8'), readFileSync(join(control.root, 'current.json'), 'utf8'));
  assert.equal(readFileSync(join(fault.root, 'anchors.json'), 'utf8'), readFileSync(join(control.root, 'anchors.json'), 'utf8'));
  assert.deepEqual(treeState(join(fault.root, 'snapshots', faultStatus.generation)), treeState(join(control.root, 'snapshots', controlStatus.generation)));
});

test('a transient EBUSY on the over-budget disk read is retried briefly', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-budget-ebusy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = writeSequence(root, 1, sampleDay(T));
  const targetPath = join(root, 'days', name);
  let after = false, threw = false, reads = 0;
  const real = fs.readFileSync;
  const mock = t.mock.method(fs, 'readFileSync', (path: Parameters<typeof fs.readFileSync>[0], ...rest: unknown[]) => {
    const target = String(path).toLowerCase() === targetPath.toLowerCase();
    if (target) reads++;
    if (after && target && !threw) {
      threw = true;
      const error = new Error('EBUSY: resource busy or locked') as NodeJS.ErrnoException;
      error.code = 'EBUSY';
      throw error;
    }
    return (real as (...args: unknown[]) => unknown).call(fs, path, ...rest);
  });
  let status: ReturnType<typeof publishOrderflow> = null;
  try {
    syncBuiltinESMExports();
    status = (publishOrderflow as unknown as BudgetPublisher)(root, undefined, () => { after = true; return space(); }, 1);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(threw, true);
  assert.ok(status?.inputs.includes(name));
  assert.equal(reads, 3, 'resolution, failed staging read and retry');
});

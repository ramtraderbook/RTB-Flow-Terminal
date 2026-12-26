import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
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

test('a selected input that becomes unreadable before rendering falls back to its predecessor', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-reread-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const warn = t.mock.method(console, 'warn', () => {});
  writeOrderDay(root, sampleDay(T));
  const first = publishOrderflow(root)!;
  const publishedName = first.inputs[0]!;
  writeOrderDay(root, sampleDay(T, true), { replace: true });
  const replacementName = readdirSync(join(root, 'days')).find(name => /\.2\./.test(name))!;
  let changed = false;
  const status = publishOrderflow(root, undefined, () => {
    if (!changed) {
      changed = true;
      const path = join(root, 'days', replacementName), bytes = readFileSync(path);
      bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
      writeFileSync(path, bytes);
    }
    return 11 * 1024 ** 3;
  })!;
  assert.deepEqual(status.inputs, [publishedName], 'the unreadable new sequence is not published');
  assert.ok(warn.mock.calls.some(call => {
    const line = call.arguments.join(' ');
    return line.includes(`falling back to ${publishedName} for 2026-12-10`) && line.includes(`checksum mismatch: ${replacementName}`);
  }));
});

test('a new day that becomes unreadable before rendering is skipped and the previous publication stays active', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-reread-skip-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const warn = t.mock.method(console, 'warn', () => {});
  writeOrderDay(root, sampleDay(T));
  const first = publishOrderflow(root)!;
  writeOrderDay(root, sampleDay(T + D));
  const newName = readdirSync(join(root, 'days')).find(name => name.startsWith('2026-12-11.'))!;
  const beforeAnchors = readFileSync(join(root, 'anchors.json'));
  const beforeSnapshots = treeState(join(root, 'snapshots'));
  let changed = false;
  const status = publishOrderflow(root, undefined, () => {
    if (!changed) {
      changed = true;
      const path = join(root, 'days', newName), bytes = readFileSync(path);
      bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
      writeFileSync(path, bytes);
    }
    return 11 * 1024 ** 3;
  })!;
  assert.deepEqual({ ...status, inputBytes: first.inputBytes }, first, 'previous generation and inputs stay active');
  assert.equal(status.inputBytes, first.inputBytes + statSync(join(root, 'days', newName)).size, 'exact inputs on disk are still counted');
  assert.deepEqual(readFileSync(join(root, 'anchors.json')), beforeAnchors, 'anchors unchanged');
  assert.deepEqual(treeState(join(root, 'snapshots')), beforeSnapshots, 'snapshots unchanged');
  assert.ok(warn.mock.calls.some(call => {
    const line = call.arguments.join(' ');
    return line.includes(`skipping 2026-12-11 (${newName})`) && line.includes(`checksum mismatch: ${newName}`);
  }));
});

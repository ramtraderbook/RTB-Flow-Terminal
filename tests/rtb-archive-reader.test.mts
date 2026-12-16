import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { orderflowReader } from '../src/rtb/server/archive-reader.mts';
import { depthArchiveReader } from '../src/rtb/server/depth-archive-reader.mts';
import { atomicWrite, publishArchive, writeDaily } from '../src/rtb/archive/publish.mts';
import { createHash } from 'node:crypto';
import { encodeDay } from '../src/rtb/archive/daily-input.mts';

const M = 60_000, D = 1440 * M, T = Date.UTC(2026, 0, 1);
const A = 'binance:BTCUSDT', B = 'coinbase:BTC-USD';

test('reads only published exact UTC days and tags the recorded provider and market', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-reader-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const own = emptyOrderDay(T), imported = emptyOrderDay(T + 2 * D, 'CryptoHFTData');
  own.footprint.push({ inst: B, t: T, step: 10, bins: [[1000, 123.00000000001, 4]], stats: null });
  imported.footprint.push({ inst: A, t: T + 2 * D, step: 100, bins: [[100, 50, 0]], stats: null });
  writeOrderDay(root, own); publishOrderflow(root); writeOrderDay(root, imported);
  assert.deepEqual(orderflowReader(root).markets, [B]);
  publishOrderflow(root);
  const reader = orderflowReader(root);
  const got = [];
  const projection = { sections: ['footprint'], ids: [A, B] } as const;
  for await (const day of reader.days(T, T + 3 * D, projection)) got.push(day);
  assert.deepEqual(reader.markets, [A, B]);
  assert.deepEqual(got, [{ source: 'rtb archive: terminal', data: { ...own, footprint: [{ inst: B, t: T, step: 10, bins: Float64Array.of(1000, 123.00000000001, 4) }] } },
    { source: 'rtb archive: imported CryptoHFTData', data: { ...imported, footprint: [{ inst: A, t: T + 2 * D, step: 100, bins: Float64Array.of(100, 50, 0) }] } }]);
  const missing = [];
  for await (const day of reader.days(T + D, T + 2 * D, projection)) missing.push(day);
  assert.deepEqual(missing, []);
});

test('order reader projects the requested window without parsing the oversized JSON on the live thread', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-order-worker-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const day = emptyOrderDay(T);
  day.footprint.push({ inst: A, t: T, step: 10, bins: [[12, 34, 56]], stats: null });
  day.footprint.push({ inst: A, t: T + M, step: 10, bins: [[12, 7, 8]], stats: null });
  for (let i = 0; i < 30_000; i++) day.flow.push({ inst: B, t: T, seconds: 'A'.repeat(960) });
  const inputBytes = writeOrderDay(root, day);
  atomicWrite(join(root, 'current.json'), JSON.stringify({ v: 1, generation: '0'.repeat(64), first: '2026-01-01', last: '2026-01-01',
    inputBytes, tileBytes: 0, inputs: readdirSync(join(root, 'days')), books: [A, B] }));
  const parse = JSON.parse;
  t.mock.method(JSON, 'parse', (value: string) => {
    assert.ok(value.length < 1_000_000, 'the large day reached JSON.parse on the live thread');
    return parse(value);
  });
  let turns = 0;
  const timer = setInterval(() => turns++, 2);
  try {
    for await (const { data } of orderflowReader(root).days(T, T + M, { sections: ['footprint'], ids: [A] })) {
      assert.deepEqual(data.footprint, [{ inst: A, t: T, step: 10, bins: Float64Array.of(12, 34, 56) }]);
      assert.equal(data.flow.length, 0);
      assert.ok(turns > 0);
      return;
    }
    assert.fail('requested day not read');
  } finally { clearInterval(timer); }
});

test('exact depth reads project concurrent minute slices out of a large multi-book day', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-depth-worker-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const column = { t: T, n: 1, bins: Int32Array.of(10), bid: Float32Array.of(20), ask: Float32Array.of(30) };
  const first = { inst: A, step: 2, column }, next = { ...first, column: { ...column, t: T + M } };
  writeDaily(root, T, 'terminal', [first, next]);
  const status = publishArchive(root)!;
  const wide = { n: 1, bins: new Int32Array(65_536), bid: new Float32Array(65_536), ask: new Float32Array(65_536) };
  const raw = encodeDay(T, [first, next, ...Array.from({ length: 60 }, (_, i) => ({ inst: B, step: 2, column: { ...wide, t: T + i * M } }))]);
  const name = `2026-01-01.terminal.${createHash('sha256').update(raw).digest('hex')}.rtd.gz`;
  atomicWrite(join(root, 'days', name), raw);
  atomicWrite(join(root, 'current.json'), JSON.stringify({ ...status, inputs: [name], books: [A, B] }));
  const reader = depthArchiveReader(root), ids = new Set([A]);
  let worst = 0, last = performance.now();
  const timer = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
  try {
    const [a, b] = await Promise.all([reader.read(ids, T, T + M), reader.read(ids, T + M, T + 2 * M)]);
    // Let an overdue timer fire even if the read resolved from the blocking work's microtask.
    await new Promise(resolve => setTimeout(resolve, 10));
    t.diagnostic(`Worst live timer gap: ${worst.toFixed(1)} ms`);
    assert.ok(worst > 0 && worst < 200, `worst live timer gap: ${worst} ms`);
    assert.deepEqual(a.map(r => r.column), [first.column]);
    assert.deepEqual(b.map(r => r.column), [next.column]);
  } finally { clearInterval(timer); }
});

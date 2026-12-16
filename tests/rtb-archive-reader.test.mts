import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { orderflowReader } from '../src/rtb/server/archive-reader.mts';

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
  for await (const day of reader.days(T, T + 3 * D)) got.push(day);
  assert.deepEqual(reader.markets, [A, B]);
  assert.deepEqual(got, [{ source: 'rtb archive: terminal', data: own }, { source: 'rtb archive: imported CryptoHFTData', data: imported }]);
  const missing = [];
  for await (const day of reader.days(T + D, T + 2 * D)) missing.push(day);
  assert.deepEqual(missing, []);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { writeOrderDay } from '../src/rtb/orderflow/publish.mts';

const M = 60_000, DAY = 86_400_000, START = Date.UTC(2026, 0, 1);

function largeDay(at: number, prints: number) {
  const d = emptyOrderDay(at);
  for (let i = 0; i < prints; i++) {
    const t = at + Math.floor(i / prints * 1440) * M + (i % 60) * 1000;
    d.prints.push({
      id: 'binance:BTCUSDT', t, side: i % 2 ? 'buy' : 'sell',
      price: 1000 + (i % 500) * 0.1, usd: 25_000 + (i % 100) * 100,
      n: 1 + (i % 5), lo: 999.9, hi: 1001.2,
    });
  }
  return d;
}

test('publishing many large days holds at most one decoded day in memory', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-orderflow-memory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const days = 20, prints = 80_000;
  let jsonBytes = 0;
  for (let k = 0; k < days; k++) {
    const day = largeDay(START + k * DAY, prints);
    jsonBytes += JSON.stringify(day).length;
    writeOrderDay(root, day);
  }
  const heapLimitMb = 80;
  assert.ok(jsonBytes > heapLimitMb * 1024 ** 2 * 2, `decoded day size ${jsonBytes} must exceed the child heap limit several times`);
  const publisher = new URL('../src/rtb/orderflow/publish.mjs', import.meta.url).href;
  const script = `import { publishOrderflow } from ${JSON.stringify(publisher)}; const status = publishOrderflow(process.argv[1]); if (!status || status.inputs.length !== ${days}) process.exit(2); console.log('published', status.inputs.length);`;
  const child = spawnSync(process.execPath, [`--max-old-space-size=${heapLimitMb}`, '--input-type=module', '-e', script, root], {
    encoding: 'utf8', timeout: 20_000,
  });
  assert.equal(child.status, 0, `publisher child failed (status ${child.status}, signal ${child.signal}): ${child.stderr.slice(-1200)}`);
  assert.match(child.stdout, /published 20/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { HistoryStore } from '../src/server/history.mts';
import { createLocalServer } from '../src/server/http.mts';
import { installV2 } from '../src/server/v2/api.mts';
import { ANSWER_CHARS } from '../src/server/v2/mcp-ask.mts';
import type { FootprintRecorder } from '../src/shared/footprint.ts';

const NAME = 'rtb_volume_profile', PERP = 'binance:BTCUSDT', SPOT = 'coinbase:BTC-USD';
const MIN = 60_000, from = Math.floor(Date.now() / MIN) * MIN - 15 * MIN, to = from + 4 * MIN;
const utc = (t: number) => new Date(t).toISOString().slice(0, 16) + 'Z';

type Rpc = (method: string, params?: unknown) => Promise<{ result?: { tools?: { name: string; annotations: { readOnlyHint: boolean; openWorldHint: boolean } }[]; content?: { type: string; text: string }[]; isError?: boolean }; error?: unknown }>;
type Fill = [instrumentId: string, minute: number, price: number, side: 'buy' | 'sell', notionalUsd: number];
const small: Fill[] = [
  [PERP, 0, 100, 'sell', 20], [PERP, 0, 110, 'buy', 40], [PERP, 0, 115, 'sell', 10],
  [PERP, 2, 120, 'sell', 30], [SPOT, 1, 119, 'sell', 20], [SPOT, 2, 120, 'buy', 15],
];

async function withFootprint(fills: Fill[], run: (rpc: Rpc) => Promise<void>, orderflow?: string, hook?: (footprint: FootprintRecorder) => void): Promise<void> {
  const app = createLocalServer({ history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false });
  const v2 = installV2(app, { dataDir: '', persist: false, mcp: true, rtbArchives: { orderflow } });
  try {
    assert.equal(v2.footprint.ingest(fills.map(([instrumentId, minute, price, side, notionalUsd], tradeId) => ({
      instrumentId, tradeId, price, side, notionalUsd, sourceTimestamp: from + minute * MIN + 1,
    }))), fills.length);
    hook?.(v2.footprint);
    await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const { port } = app.server.address() as AddressInfo;
    await run(async (method, params) => {
      const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      assert.equal(response.status, 200);
      return response.json();
    });
  } finally {
    await app.stopServing(); v2.close(); await app.close();
  }
}

async function call(rpc: Rpc, args: Record<string, unknown>, error?: string) {
  const response = await rpc('tools/call', { name: NAME, arguments: args });
  assert.equal(response.error, undefined);
  assert.equal(response.result?.isError, error !== undefined);
  const content = response.result?.content;
  assert.equal(content?.length, 1);
  assert.equal(content[0]?.type, 'text');
  const text = content[0]!.text;
  assert.ok(text.length <= ANSWER_CHARS);
  if (error !== undefined) assert.equal(text, JSON.stringify({ error }));
  return JSON.parse(text) as Record<string, unknown>;
}

test('profile spans a historical import and a live overlap without multiplying volume', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-profile-archive-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const D = 1440 * MIN, recent = Math.floor(from / D) * D - 2 * D, old = recent - 8 * D;
  const a = emptyOrderDay(old, 'CryptoHFTData'), b = emptyOrderDay(recent);
  a.footprint.push({ inst: PERP, t: old, step: 100, bins: [[1, 150, 25]], stats: null });
  b.footprint.push({ inst: PERP, t: recent + MIN, step: 10, bins: [[10, 9_000, 0]], stats: null });
  writeOrderDay(root, a); writeOrderDay(root, b); publishOrderflow(root);
  await withFootprint([[PERP, (recent + MIN - from) / MIN, 100, 'buy', 25]], async rpc => {
    const ancient = await call(rpc, { from: old, to: old + 2 * MIN });
    assert.deepEqual(ancient.totals, { buy: 150, sell: 25, delta: 125 });
    const mixed = await call(rpc, { from: old, to: recent + 2 * MIN });
    assert.deepEqual(mixed.totals, { buy: 175, sell: 25, delta: 150 });
    const parts = mixed.sources as { source: string | null; markets: string[]; gaps: unknown[] }[];
    assert.ok(parts.some(p => p.source === 'rtb archive: imported CryptoHFTData' && p.markets.join() === PERP));
    assert.ok(parts.some(p => p.source === 'live recorder' && p.markets.join() === PERP));
    assert.ok(parts.some(p => p.gaps.length > 0));
    await call(rpc, { from: old - 100 * D, to: old }, 'the window must not exceed 90 days');
  }, root);
});

test('pruning a live minute during an archive read does not add its archive copy', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-profile-prune-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const day = emptyOrderDay((Math.floor(from / (1440 * MIN)) - 2) * 1440 * MIN);
  const at = day.day + MIN;
  day.footprint.push({ inst: PERP, t: at, step: 10, bins: [[10, 9000, 0]], stats: null });
  writeOrderDay(root, day); publishOrderflow(root);
  let pruned = false;
  await withFootprint([[PERP, (at - from) / MIN, 100, 'buy', 25]], async rpc => {
    const answer = await call(rpc, { from: at, to: at + MIN });
    assert.ok(pruned);
    assert.deepEqual(answer.totals, { buy: 25, sell: 0, delta: 25 });
  }, root, footprint => {
    const holds = footprint.holds.bind(footprint), profile = footprint.profileYielding.bind(footprint);
    t.mock.method(footprint, 'holds', (id: string, at: number) => !pruned && holds(id, at));
    t.mock.method(footprint, 'profileYielding', async (...args: Parameters<typeof profile>) => {
      const answer = await profile(...args);
      setImmediate(() => { pruned = true; });
      return answer;
    });
  });
});

const gaps = (runs: [number, number][]) => runs.map(([a, b]) => [utc(from + a * MIN), utc(from + b * MIN)]);

test('the local recorder lists the closed-world read-only profile tool', () => withFootprint([], async rpc => {
  const list = await rpc('tools/list');
  const tool = list.result?.tools?.find(t => t.name === NAME);
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
}));

test('one venue: USD delta by price, POC, adjacent value area and actual footprint gaps', () => withFootprint(small, async rpc => {
  const answer = await call(rpc, { instrument: PERP, from: new Date(from).toISOString(), to, step: 10 });
  assert.deepEqual(answer, {
    coin: 'BTC', instruments: [PERP], from: utc(from), to: utc(to), clipped: false,
    step: 10, merged: false, valueArea: 0.7, columns: ['price', 'buy', 'sell', 'total', 'delta'],
    rows: [[125, 0, 30, 30, -30], [115, 40, 10, 50, 30], [105, 0, 20, 20, -20]],
    poc: 115, vah: 130, val: 110, totals: { buy: 40, sell: 60, delta: -20 },
    coverage: { requestedMinutes: 4, queriedMinutes: 4, recordedMinutes: 2, completeMinutes: 2, gaps: gaps([[1, 2], [3, 4]]), omittedGaps: 0, byInstrument: [[PERP, 2]] },
    sources: [{ source: 'live recorder', metric: 'footprint', from: utc(from), to: utc(to), markets: [PERP], resolution: { minutes: 1, priceStepUsd: 0.0005 }, gaps: gaps([[1, 2], [3, 4]]), omittedGaps: 0 }],
  });
}));

test('several venues: one USD grid, individual totals and gaps wherever the cohort is incomplete', () => withFootprint([[SPOT, -1, 200, 'buy', 1], ...small], async rpc => {
  const answer = await call(rpc, { instruments: [SPOT, PERP, PERP], from, to, step: 10, value_area: 0.9 });
  assert.deepEqual(answer.instruments, [PERP, SPOT]);
  assert.deepEqual(answer.rows, [[125, 15, 30, 45, -15], [115, 40, 30, 70, 10], [105, 0, 20, 20, -20]]);
  assert.deepEqual([answer.poc, answer.vah, answer.val], [115, 130, 100]);
  assert.deepEqual(answer.totals, { buy: 55, sell: 80, delta: -25 });
  assert.deepEqual(answer.byVenue, [['binance', 40, 60, -20], ['coinbase', 15, 20, -5]]);
  assert.deepEqual(answer.coverage, { requestedMinutes: 4, queriedMinutes: 4, recordedMinutes: 3, completeMinutes: 1, gaps: gaps([[0, 2], [3, 4]]), omittedGaps: 0, byInstrument: [[PERP, 2], [SPOT, 2]] });
  const automatic = await call(rpc, { from: from + MIN, to: from + 2 * MIN });
  assert.deepEqual(automatic.instruments, [PERP, SPOT]);
  assert.equal(automatic.step, 0.00125);
}));

test('caps the price grid by merging, without losing volume', () => withFootprint(
  Array.from({ length: 610 }, (_, i): Fill => [PERP, 0, 100 + i, 'buy', 2]), async rpc => {
    const answer = await call(rpc, { from, to, step: 1 });
    assert.equal(answer.merged, true);
    assert.equal(answer.step, 4);
    const rows = answer.rows as number[][];
    assert.equal(rows.length, 153);
    assert.deepEqual(rows[0], [710, 4, 0, 4, 4]);
    assert.equal(rows.reduce((sum, row) => sum + row[1]!, 0), 1220);
    assert.deepEqual(answer.totals, { buy: 1220, sell: 0, delta: 1220 });
  },
));

test('clips old/future minutes; rejects invalid input without changing the next profile', () => withFootprint(small, async rpc => {
  const args = { from, to, step: 10 };
  const before = await call(rpc, args);
  await call(rpc, { ...args, to: from }, 'the window is empty: from must be before to and include a whole minute within the last 7 days');
  await call(rpc, { ...args, from: 'nonsense' }, 'from must be an ISO 8601 time such as 2026-12-04T10:00Z, or milliseconds');
  await call(rpc, { ...args, instrument: 'missing:BTC' }, `no recorded footprint for missing:BTC; instruments with footprint: ${PERP}, ${SPOT}`);
  await call(rpc, { ...args, step: 0 }, 'step must be a positive finite number');
  await call(rpc, { ...args, value_area: 1.01 }, 'value_area must be greater than 0 and at most 1');
  assert.deepEqual(await call(rpc, args), before);
  const clockBefore = Math.floor(Date.now() / MIN) * MIN;
  const clipped = await call(rpc, { ...args, from: from - 8 * 1440 * MIN, to: to + 1440 * MIN });
  assert.equal(clipped.clipped, true);
  const clippedEnd = Date.parse(clipped.to as string);
  assert.ok(clippedEnd >= clockBefore && clippedEnd <= Math.floor(Date.now() / MIN) * MIN);
  assert.deepEqual(clipped.totals, before.totals);
}));

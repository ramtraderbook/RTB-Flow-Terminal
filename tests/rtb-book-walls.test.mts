import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishArchive, writeDaily } from '../src/rtb/archive/publish.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { HistoryStore } from '../src/server/history.mts';
import { createLocalServer } from '../src/server/http.mts';
import { installV2, type V2Handle } from '../src/server/v2/api.mts';
import { ANSWER_CHARS } from '../src/server/v2/mcp-ask.mts';
import { COLUMN_MS as MIN, SAMPLE_MS } from '../src/shared/recorder.ts';
import type { SideLevels, ValuedBook } from '../src/shared/levels.ts';

const NAME = 'rtb_book_walls', A = 'binance:BTCUSDT', B = 'coinbase:BTC-USD';
const from = Math.floor(Date.now() / MIN) * MIN - 15 * MIN, to = from + 6 * MIN;
const utc = (i: number) => new Date(from + i * MIN).toISOString().slice(0, 16) + 'Z';
type Level = [price: number, usd: number];
const side = (rows: Level[]): SideLevels => {
  const prices = Float64Array.from(rows, r => r[0]);
  return { lo: prices, hi: prices, usd: Float64Array.from(rows, r => r[1]) };
};
const book = (instrumentId: string, timestamp: number, bid: Level[], ask: Level[]): ValuedBook => ({
  instrumentId, venue: instrumentId.split(':')[0]!, timestamp, coarse: false, bids: side(bid), asks: side(ask),
});

type Fixture = { tradeCoverage?: boolean; partial?: boolean; absorptionOnly?: boolean };
function sample(v2: V2Handle, { tradeCoverage = true, partial = false, absorptionOnly = false }: Fixture) {
  v2.recorder.steps.set(A, 1); v2.recorder.steps.set(B, 2);
  for (const i of partial ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 4, 5]) for (let offset = 0; offset < MIN; offset += SAMPLE_MS) {
    const t = from + i * MIN + offset;
    v2.recorder.sample([
      book(A, t, [[970, 5000], [999, 5000], ...(i < 2 ? [[990, 800_000 + i * 200_000] as Level] : []), ...(i >= 4 ? [[980, 700_000] as Level] : [])],
        [[1002, 5000], [1030, 5000], ...(i < 2 ? [[1010, 650_000] as Level] : []), ...(i < 3 ? [[1020, 900_000] as Level] : [])]),
      ...(i === 3 ? [] : [book(B, t, [[970, 5000], [998, 5000]], [[1002, 5000], [1030, 5000], ...(i < 2 ? [[1010, 550_000] as Level] : [])])]),
    ], t);
  }
  v2.recorder.sample([], to);
  const tradeAt = from + 2 * MIN + 5_000;
  if (absorptionOnly) { v2.absorption.add(A, tradeAt, 1010.5, 500_000, 'buy'); v2.absorption.step(true); }
  else assert.equal(v2.footprint.ingest([{ instrumentId: A, tradeId: 'contact', sourceTimestamp: tradeAt, price: 1010.5, side: 'buy', notionalUsd: 500_000 }]), 1);
  if (tradeCoverage) for (const id of [A, B]) v2.coverage.recovered(id, from, to);
}

type Rpc = (method: string, params?: unknown) => Promise<{ result?: { tools?: { name: string; annotations: { readOnlyHint: boolean; openWorldHint: boolean } }[]; content?: { type: string; text: string }[]; isError?: boolean }; error?: unknown }>;
async function withWalls(run: (rpc: Rpc) => Promise<void>, fixture: Fixture = {}, heatmap?: string): Promise<void> {
  const app = createLocalServer({ history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false });
  const v2 = installV2(app, { dataDir: '', persist: false, mcp: true, rtbArchives: { heatmap } });
  try {
    sample(v2, fixture);
    await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const { port } = app.server.address() as AddressInfo;
    await run(async (method, params) => {
      const res = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      assert.equal(res.status, 200);
      return res.json();
    });
  } finally { await app.stopServing(); v2.close(); await app.close(); }
}

interface Wall { price: number; side: string; peakUsd: number; averageUsd: number; firstSeen: string; lastSeen: string; lifetimeMinutes: number; venues: string[]; firstDistancePct: number; lastDistancePct: number; outcome: string; evidence: string }
const args = { from, to, min_usd: 600_000 };
async function call(rpc: Rpc, input: Record<string, unknown>, error?: string) {
  const response = await rpc('tools/call', { name: NAME, arguments: input });
  assert.equal(response.error, undefined);
  assert.equal(response.result?.isError, error !== undefined);
  const content = response.result?.content;
  assert.equal(content?.length, 1);
  assert.equal(content[0]?.type, 'text');
  const text = content[0]!.text;
  assert.ok(text.length <= ANSWER_CHARS);
  if (error !== undefined) assert.equal(text, JSON.stringify({ error }));
  return JSON.parse(text) as { instruments: string[]; walls: Wall[]; coverage: unknown; step: number; omittedWalls: number; sources: { source: string | null; markets: string[]; resolution: { minutes: number; storedAs?: string } }[] };
}

test('older walls prefer exact imported columns, then mark the two-minute fallback as quantized', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-wall-archive-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const D = 1440 * MIN, old = Math.floor(from / D) * D - 10 * D;
  const input = writeDaily(root, old, 'flow', [0, 1, 2, 3].map(i => ({ inst: A, step: 100, column: {
    t: old + i * MIN, n: 2, bins: Int32Array.of(990, 999, 1002), bid: Float32Array.of(i < 2 ? 800000 : 1000, 5000, 0), ask: Float32Array.of(0, 0, 5000),
  } })));
  publishArchive(root);
  await withWalls(async rpc => {
    const args = { instrument: A, from: old, to: old + 4 * MIN, within_pct: 3, min_usd: 250000 };
    const got = await call(rpc, args);
    assert.equal(got.walls[0]?.peakUsd, 800000);
    assert.equal(got.walls[0]?.evidence, 'archived_depth_only');
    assert.ok(got.sources.some(s => s.source === 'rtb archive: imported RTB Flow Data' && s.resolution.minutes === 1 && s.markets.join() === A));
    unlinkSync(join(root, 'days', input.name));
    const fallback = await call(rpc, args);
    assert.ok(Math.abs((fallback.walls[0]?.peakUsd ?? 0) - 800000) < 4000);
    assert.equal(fallback.walls[0]?.lifetimeMinutes, 2);
    assert.ok(fallback.sources.some(s => s.resolution.minutes === 2 && s.resolution.storedAs === 'quantized HLMT'));
    await call(rpc, { ...args, to: old + 8 * D }, 'the window must not exceed 7 days');
  }, {}, root);
});

test('the existing local MCP server lists the read-only, closed-world wall tool', () => withWalls(async rpc => {
  const tool = (await rpc('tools/list')).result?.tools?.find(t => t.name === NAME);
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
}));

test('finds four outcomes on one grid; the two venues jointly set the peak, but gaps break lifetimes', () => withWalls(async rpc => {
  const answer = await call(rpc, args);
  assert.deepEqual(answer.instruments, [A, B]);
  assert.equal(answer.step, 2);
  assert.equal(answer.omittedWalls, 0);
  assert.deepEqual(answer.coverage, { requestedMinutes: 6, queriedMinutes: 6, recordedMinutes: 5, completeMinutes: 5, usableMinutes: 5, fullySampledMinutes: 5, gaps: [[utc(3), utc(4)]], omittedGaps: 0, byInstrument: [[A, 5], [B, 5]] });
  assert.deepEqual(answer.walls, [
    { price: 1011, side: 'ask', peakUsd: 1_200_000, averageUsd: 1_200_000, firstSeen: utc(0), lastSeen: utc(1), lifetimeMinutes: 2, venues: ['binance', 'coinbase'], firstDistancePct: 1, lastDistancePct: 1, outcome: 'absorbed/filled', evidence: 'matching_taker_trade' },
    { price: 991, side: 'bid', peakUsd: 1_000_000, averageUsd: 900_000, firstSeen: utc(0), lastSeen: utc(1), lifetimeMinutes: 2, venues: ['binance'], firstDistancePct: 1, lastDistancePct: 1, outcome: 'pulled', evidence: 'no_recorded_touch' },
    { price: 1021, side: 'ask', peakUsd: 900_000, averageUsd: 900_000, firstSeen: utc(0), lastSeen: utc(2), lifetimeMinutes: 3, venues: ['binance'], firstDistancePct: 2, lastDistancePct: 2, outcome: 'unclear', evidence: 'depth_gap' },
    { price: 981, side: 'bid', peakUsd: 700_000, averageUsd: 700_000, firstSeen: utc(4), lastSeen: utc(5), lifetimeMinutes: 2, venues: ['binance'], firstDistancePct: 2, lastDistancePct: 2, outcome: 'still_resting', evidence: 'last_queried_minute' },
  ]);
}));

test('filters sides, distance, size and instruments, limits by peak, and defaults to a robust size cutoff', () => withWalls(async rpc => {
  const prices = async (extra: Record<string, unknown>) => (await call(rpc, { ...args, ...extra })).walls.map(w => w.price);
  assert.deepEqual(await prices({ side: 'bid' }), [991, 981]);
  assert.deepEqual(await prices({ min_usd: 1_100_000 }), [1011]);
  assert.deepEqual(await prices({ within_pct: 0.5 }), []);
  const limited = await call(rpc, { ...args, limit: 1 });
  assert.deepEqual(limited.walls.map(w => w.price), [1011]);
  assert.equal(limited.omittedWalls, 3);
  assert.deepEqual(await prices({ instrument: B }), []);
  assert.deepEqual(await prices({ min_usd: undefined }), [1011, 991, 1021, 981]);
}));

test('missing trade coverage is not evidence that a wall was pulled; matching trades remain positive evidence', () => withWalls(async rpc => {
  assert.deepEqual((await call(rpc, args)).walls.slice(0, 2).map(w => [w.outcome, w.evidence]), [
    ['absorbed/filled', 'matching_taker_trade'], ['unclear', 'trade_coverage_gap'],
  ]);
}, { tradeCoverage: false }));

test('reports partial-cohort minutes and uses matched local absorption groups as positive evidence', () => withWalls(async rpc => {
  const answer = await call(rpc, args);
  assert.deepEqual(answer.coverage, { requestedMinutes: 6, queriedMinutes: 6, recordedMinutes: 6, completeMinutes: 5, usableMinutes: 6, fullySampledMinutes: 5, gaps: [[utc(3), utc(4)]], omittedGaps: 0, byInstrument: [[A, 6], [B, 5]] });
  assert.deepEqual(answer.walls.slice(0, 3).map(w => [w.price, w.outcome, w.evidence]), [
    [1011, 'absorbed/filled', 'matching_absorption_group'], [991, 'pulled', 'no_recorded_touch'], [1021, 'unclear', 'depth_gap'],
  ]);
}, { partial: true, absorptionOnly: true }));

test('rejects invalid parameters without changing the next result', () => withWalls(async rpc => {
  const before = await call(rpc, args);
  await call(rpc, { ...args, side: 'sell' }, 'side must be one of bid, ask, both');
  await call(rpc, { ...args, min_usd: 0 }, 'min_usd must be a positive finite number');
  await call(rpc, { ...args, within_pct: 11 }, 'within_pct must be greater than 0 and at most 10');
  await call(rpc, { ...args, limit: 51 }, 'limit must be a whole number from 1 to 50');
  await call(rpc, { ...args, instrument: 'missing:BTC' }, `no recorded depth for missing:BTC; instruments with depth: ${A}, ${B}`);
  await call(rpc, { ...args, to: from }, 'the window is empty: from must be before to and include a whole minute within the last 7 days');
  assert.deepEqual(await call(rpc, args), before);
}));

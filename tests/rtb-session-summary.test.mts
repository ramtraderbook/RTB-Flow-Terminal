import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { cloneFixtureState } from '../src/core/fixture-state.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { HistoryStore } from '../src/server/history.mts';
import { createLocalServer } from '../src/server/http.mts';
import { installV2, type V2Handle } from '../src/server/v2/api.mts';
import { ANSWER_CHARS } from '../src/server/v2/mcp-ask.mts';

const NAME = 'rtb_session_summary', A = 'binance:BTCUSDT', B = 'bybit:BTCUSDT';
const MIN = 60_000, from = Math.floor(Date.now() / MIN) * MIN - 15 * MIN, to = from + 3 * MIN;
const utc = (i: number) => new Date(from + i * MIN).toISOString().slice(0, 16) + 'Z';
const at = (i: number, s: number) => new Date(from + i * MIN + s * 1000).toISOString().slice(0, 19) + 'Z';
const gap = [[utc(1), utc(2)]];

type App = ReturnType<typeof createLocalServer>;
function seed(app: App, v2: V2Handle) {
  const fills = ([
    [A, 0, 'buy', 100, 200_000], [B, 0, 'sell', 102, 100_000],
    [A, 2, 'sell', 105, 500_000], [B, 2, 'buy', 103, 100_000],
  ] as const).map(([instrumentId, minute, side, price, notionalUsd], tradeId) => ({
    instrumentId, side, price, notionalUsd, tradeId, sourceTimestamp: from + minute * MIN + 5_000,
  }));
  assert.equal(v2.flow.ingest(fills), 4);
  assert.equal(v2.footprint.ingest(fills), 4);
  assert.equal(v2.prints.ingest(fills).length, 4);
  for (const f of fills) v2.absorption.add(f.instrumentId, f.sourceTimestamp, f.price, f.notionalUsd, f.side);
  v2.absorption.step(true);
  assert.equal(v2.liquidations.ingest([
    { instrumentId: A, t: from + 9_000, side: 'long', price: 99, amount: 10, notionalUsd: 1_000, kind: 'fill' },
    { instrumentId: B, t: from + 10_000, side: 'long', price: 100, amount: 3, notionalUsd: 300, kind: 'fill' },
    { instrumentId: B, t: from + 2 * MIN + 9_000, side: 'short', price: 105, amount: 40, notionalUsd: 4_000, kind: 'fill' },
    { instrumentId: B, t: from + 2 * MIN + 10_000, side: 'long', price: 104, amount: 20, notionalUsd: 2_000, kind: 'fill' },
    { instrumentId: A, t: from + 2 * MIN + 11_000, side: 'long', price: 104, amount: 3, notionalUsd: 300, kind: 'fill' },
  ]).length, 5);
  const side = (prices: number[], usd: number[]) => ({ lo: Float64Array.from(prices), hi: Float64Array.from(prices), usd: Float64Array.from(usd) });
  v2.recorder.steps.set(A, 1);
  for (const [i, open, high, low, close] of [[0, 100, 103, 99, 102], [2, 102, 107, 101, 105]] as const) {
    const start = from + i * MIN, end = start + MIN;
    app.history.recordCandle({ instrumentId: A, interval: '1m', start, end, open, high, low, close,
      volume: 1, sourceTimestamp: end, receivedAt: end, closed: true }, { receivedAt: end, source: 'history' });
    for (const id of [A, B]) v2.coverage.recovered(id, start, end);
    v2.recorder.sample([{ instrumentId: A, venue: 'binance', timestamp: start, coarse: false,
      bids: side([99, 98], [5000, 1_000_000]), asks: side([101], [5000]) }], start);
  }
  v2.recorder.sample([], to);
}

type Rpc = (method: string, params?: unknown) => Promise<{ result?: { tools?: { name: string; annotations: { readOnlyHint: boolean; openWorldHint: boolean } }[]; content?: { type: string; text: string }[]; isError?: boolean }; error?: unknown }>;
async function withSession(run: (rpc: Rpc) => Promise<void>, orderflow?: string): Promise<void> {
  const state = { ...cloneFixtureState(), candles: {} };
  const app = createLocalServer({ state, history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false });
  const v2 = installV2(app, { dataDir: '', persist: false, mcp: true, rtbArchives: { orderflow } });
  try {
    seed(app, v2);
    await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const { port } = app.server.address() as AddressInfo;
    await run(async (method, params) => {
      const res = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      assert.equal(res.status, 200);
      return res.json();
    });
  } finally { await app.stopServing(); v2.close(); await app.close(); }
}

type Summary = Record<string, unknown> & { coverage: Record<string, { gaps: string[][]; recordedMinutes: number }>; flow: { total: unknown; byVenue: unknown }; liquidations: { total: unknown; byVenue: unknown; top: unknown } };
async function call(rpc: Rpc, args: Record<string, unknown>, error?: string, name = NAME) {
  const res = await rpc('tools/call', { name, arguments: args });
  assert.equal(res.error, undefined);
  assert.equal(res.result?.isError, error !== undefined);
  assert.equal(res.result.content?.length, 1);
  assert.equal(res.result.content[0]?.type, 'text');
  const text = res.result.content[0]!.text;
  assert.ok(text.length <= ANSWER_CHARS);
  if (error !== undefined) assert.equal(text, JSON.stringify({ error }));
  return JSON.parse(text) as Summary;
}
const args = { from, to, top: 2 };

test('archived session streams trades, events and OI with imported-market provenance', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-session-old-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const D = 1440 * MIN, old = Math.floor(from / D) * D - 10 * D, d = emptyOrderDay(old, 'CryptoHFTData');
  const seconds = new Float32Array(180); seconds[0] = 125000; seconds[120] = 99;
  d.flow.push({ inst: A, t: old, seconds: Buffer.from(seconds.buffer).toString('base64') });
  d.footprint.push({ inst: A, t: old, step: 10, bins: [[9, 125000, 0]], stats: null });
  d.prints.push({ id: A, t: old + 1, side: 'buy', price: 99, usd: 125000 });
  d.liquidations.push({ id: A, t: old + 2, side: 'short', price: 99, usd: 1000, reported: 99, kind: 'fill' });
  d.oi.push({ instrument_id: A, interval_ms: MIN, bucket_start: old, bucket_end: old + MIN, close_base: 80, close_quote: 7920, last_observation_timestamp: old });
  d.oi.push({ instrument_id: A, interval_ms: 2 * MIN, bucket_start: old + MIN, bucket_end: old + 3 * MIN, close_base: 999, close_quote: null, last_observation_timestamp: old + 2 * MIN });
  writeOrderDay(root, d); publishOrderflow(root);
  await withSession(async rpc => {
    const one = await call(rpc, { from: old, to: old + 3 * MIN, include_walls: false, instrument: A });
    assert.deepEqual(one.flow.total, [125000, 0, 125000, 0, 125000, 125000, 100]);
    assert.equal((one.prints as unknown[]).length, 1);
    assert.deepEqual(one.liquidations.total, { longUsd: null, shortUsd: 1000 });
    assert.deepEqual(one.archivedOpenInterest, [{ instrument: A, intervalMinutes: 1, bars: 1, firstBase: 80, lastBase: 80, firstQuote: 7920, lastQuote: 7920 }]);
    const oi = (one.sources as { metric: string; resolution: { minutes: number }; gaps: string[][] }[]).filter(s => s.metric === 'oi');
    const fmt = (t: number) => new Date(t).toISOString().slice(0, 16) + 'Z';
    assert.deepEqual(oi.map(s => [s.resolution.minutes, s.gaps]), [[1, [[fmt(old + MIN), fmt(old + 3 * MIN)]]]]);
    const mixed = await call(rpc, { from: old, to, include_walls: false, instrument: A });
    assert.deepEqual(mixed.flow.total, [325000, 500000, -175000, -175000, 325000, -175000, 100]);
    const sources = mixed.sources as { source: string; metric: string; markets: string[] }[];
    assert.ok(sources.some(s => s.source === 'rtb archive: imported CryptoHFTData' && s.markets.join() === A));
    for (const metric of ['price', 'prints', 'liquidations', 'absorption']) {
      assert.ok(sources.some(s => s.source === 'live recorder' && s.metric === metric && s.markets.join() === A), metric);
    }
    assert.ok(mixed.coverage.flow!.gaps.length > 0);
  }, root);
});

test('lists the local read-only session tool', () => withSession(async rpc => {
  const tool = (await rpc('tools/list')).result?.tools?.find(t => t.name === NAME);
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
}));

test('local price and taker totals, observed minute-close CVD and inverse price/delta signs', () => withSession(async rpc => {
  const s = await call(rpc, args);
  assert.deepEqual(s.instruments, [A, B]);
  assert.deepEqual(s.price, { instrument: A, source: 'local_1m_candles', open: 100, high: 107, low: 99, close: 105, changePct: 5, first: utc(0), last: utc(2) });
  assert.deepEqual(s.flow.byVenue, [['binance', 200_000, 500_000, -300_000, -300_000, 200_000, -300_000, 77.78], ['bybit', 100_000, 100_000, 0, -100_000, 0, 0, 22.22]]);
  assert.deepEqual(s.flow.total, [300_000, 600_000, -300_000, -300_000, 100_000, -300_000, 100]);
  assert.equal(s.divergence, 'price_up_delta_down');
  const flat = await call(rpc, { ...args, instrument: B, include_walls: false });
  assert.equal(flat.divergence, null);
  assert.equal((flat.price as { source: string }).source, 'flow_minute_marks');
  assert.equal(flat.walls, null);
}));

test('top events are ranked and scoped, with long and short USD separately totaled', () => withSession(async rpc => {
  const s = await call(rpc, args);
  assert.deepEqual(s.prints, [[at(2, 5), 'binance', A, 'sell', 105, 500_000], [at(0, 5), 'binance', A, 'buy', 100, 200_000]]);
  assert.deepEqual(s.liquidations.total, { longUsd: 3600, shortUsd: 4000 });
  assert.deepEqual(s.liquidations.byVenue, [['binance', 1300, null], ['bybit', 2300, 4000]]);
  assert.deepEqual(s.liquidations.top, [[at(2, 9), 'bybit', B, 'short', 105, 4000], [at(2, 10), 'bybit', B, 'long', 104, 2000]]);
  assert.deepEqual(s.absorptions, [[at(2, 5), 'binance', A, 'sell', 105, 500_000], [at(0, 5), 'binance', A, 'buy', 100, 200_000]]);
  const scoped = await call(rpc, { ...args, instruments: [B, B], top: 1 });
  assert.deepEqual(scoped.prints, [[at(2, 5), 'bybit', B, 'buy', 103, 100_000]]);
  assert.deepEqual(scoped.liquidations.total, { longUsd: 2300, shortUsd: 4000 });
}));

test('shows gaps by source, leaves empty windows unknown, and reuses the RTB profile and wall summaries', () => withSession(async rpc => {
  const s = await call(rpc, args);
  for (const key of ['price', 'flow', 'prints', 'liquidations', 'absorption', 'footprint']) {
    assert.deepEqual(s.coverage[key]!.gaps, gap, key);
    assert.equal(s.coverage[key]!.recordedMinutes, 2, key);
  }
  assert.deepEqual(s.coverage.depth!.gaps, gap);
  const walls = await call(rpc, { from, to, limit: 5 }, undefined, 'rtb_book_walls');
  assert.deepEqual((s.walls as { outcome: string }[]).map(w => w.outcome), ['unclear', 'still_resting']);
  assert.deepEqual(s.walls, walls.walls);
  const profile = await call(rpc, { from, to }, undefined, 'rtb_volume_profile');
  assert.deepEqual(s.profile, { step: profile.step, poc: profile.poc, vah: profile.vah, val: profile.val });
  const empty = await call(rpc, { from: from + MIN, to: from + 2 * MIN });
  assert.equal(empty.price, null);
  assert.equal(empty.flow.total, null);
  assert.deepEqual(empty.liquidations.total, { longUsd: null, shortUsd: null });
  assert.equal(empty.divergence, null);
}));

test('validation returns exact errors without changing the recorder or the next answer', () => withSession(async rpc => {
  const before = await call(rpc, args);
  await call(rpc, { ...args, top: 21 }, 'top must be a whole number from 1 to 20');
  await call(rpc, { ...args, include_walls: 'false' }, 'include_walls must be a boolean');
  await call(rpc, { ...args, to: from }, 'the window is empty: from must be before to and include a whole minute within the last 7 days');
  await call(rpc, { ...args, instrument: 'missing:BTC' }, `no recorded data for missing:BTC; instruments with data: ${A}, ${B}`);
  assert.deepEqual(await call(rpc, args), before);
}));

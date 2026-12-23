import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HOSTED_COINS, HOSTED_HOURS, HostedMarkets } from '../src/server/v2/hosted-markets.mts';
import { answerMember } from '../src/server/v2/member-worker.mts';
import { mcpTools, type McpData } from '../src/server/v2/mcp-tools.mts';
import { Membership, type MemberThread } from '../src/server/v2/member.mts';
import type { ValuedBook } from '../src/shared/levels.ts';

// The AI tools about the markets the site's server records (hosted-markets.mts): XYZ100's hour of 2026-12-17 14:00 UTC as the server has it
// (its flow, open interest, orders from $10K and coverage records, unchanged; its footprint and smaller orders left out).

const HOUR = 3_600_000, OPEN = Date.UTC(2026, 11, 17, 14), NOW = OPEN + HOUR - 1_000;
const file = fs.readFileSync('tests/fixtures/xyz100-hour-2026-12-17T14.bin');
/** The hour again under another hour's header and times would be another fixture: every other hour is one the server does not have (404). */
function servers(options: { down?: boolean } = {}) {
  const asked: string[] = [];
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    asked.push(url);
    if (url === 'https://api.hyperliquid.xyz/info') {
      const { req } = JSON.parse(String(init!.body)) as { req: { coin: string; startTime: number; endTime: number } };
      assert.equal(req.coin, 'xyz:XYZ100');
      const rows = [];
      for (let t = Math.ceil(req.startTime / 60_000) * 60_000; t <= req.endTime; t += 60_000) rows.push({ t, T: t + 59_999, s: req.coin, i: '1m', o: '27000', c: '27010', h: '27020', l: '26990', v: '2', n: 3 });
      return Response.json(rows);
    }
    if (options.down) return new Response('', { status: 503 });
    if (url.endsWith('/xyz100/latest.json')) return Response.json({ v: 1, coin: 'XYZ100', first: OPEN, last: OPEN - HOUR, open: OPEN, steps: {} });
    return url.endsWith(`/xyz100/m1/${OPEN}.bin`) ? new Response(new Uint8Array(file)) : new Response('', { status: 404 });
  };
  return { fetch, asked };
}
const book: ValuedBook = { instrumentId: 'hyperliquid:xyz:XYZ100-PERP', venue: 'hyperliquid', timestamp: NOW, coarse: true,
  bids: { lo: Float64Array.from([26990, 26500]), hi: Float64Array.from([27000, 26510]), usd: Float64Array.from([100, 7]) }, asks: { lo: Float64Array.from([27000, 27200]), hi: Float64Array.from([27010, 27210]), usd: Float64Array.from([300, 5]) } };
const ask = async (name: string, args: Record<string, unknown> = {}, from = servers(), read: ValuedBook | null = book) => {
  const markets = new HostedMarkets(from.fetch, () => NOW, async () => read);
  const out = await answerMember(null as never, null as never, name, { coin: 'XYZ100', ...args }, markets);
  return { ...out, body: JSON.parse(out.text), asked: from.asked };
};

test('coverage: the server recorded it, and only the hours it has count', async () => {
  const { body } = await ask('get_coverage');
  assert.deepEqual([body.coin, body.keeps, body.markets.length, body.markets[0].id, body.markets[0].live], ['XYZ100', '47 hours', 1, 'hyperliquid:xyz:XYZ100-PERP', true]);
  assert.match(body.recordedBy, /not this computer/);
  assert.ok(body.markets[0].recorded24h > 0 && body.markets[0].recorded24h < 0.3 && body.markets[0].recordedAll < body.markets[0].recorded24h);
  assert.match(body.notes.join(' '), /no liquidations/);
  assert.equal(body.liquidationsFrom, undefined);
});

test('taker flow and open interest come from the server\'s hours, price from Hyperliquid, each reading only what it needs', async () => {
  const flow = await ask('get_series', { metric: 'taker_flow', timeframe: '15m', from: '2026-12-17T14:00Z' });
  assert.equal(flow.body.rows.length, 4);
  assert.ok(flow.body.rows.every((r: number[]) => r[1] === 0 && r[2] === 0 && r[3]! > 0 && r[4]! > 0), 'a perpetual alone, and every quarter traded');
  assert.equal(flow.body.recordedUnder90Pct, undefined);
  assert.equal(flow.asked.filter(u => u.includes('hyperliquid.xyz')).length, 0);
  assert.deepEqual(flow.asked.map(u => u.replace('https://history.liquiditymapper.com/v1/', '')), ['xyz100/latest.json', `xyz100/m1/${OPEN}.bin`]);

  const oi = await ask('get_series', { metric: 'open_interest', timeframe: '15m', from: '2026-12-17T14:00Z' });
  assert.deepEqual(oi.body.rows.map((r: [string, number]) => r[0]), ['2026-12-17T14:00Z', '2026-12-17T14:15Z', '2026-12-17T14:30Z', '2026-12-17T14:45Z']);
  assert.deepEqual(oi.body.rows.map((r: [string, number]) => r[1]), [6704.3, 6706.5, 6752.7, 6755.7], 'one side of the market, as the page shows it');

  const price = await ask('get_series', { timeframe: '1h', hours: 3 });
  assert.equal(price.asked.filter(u => u.includes('history.liquiditymapper.com')).length, 0);
  assert.deepEqual(price.body.rows.map((r: unknown[]) => [r[0], r[5]]), [['2026-12-17T11:00Z', 120], ['2026-12-17T12:00Z', 120], ['2026-12-17T13:00Z', 120], ['2026-12-17T14:00Z', 120]], 'the first bar is whole');
});

test('a missing hour is said to be missing, never shown as quiet trading', async () => {
  const { body } = await ask('get_series', { metric: 'taker_flow', timeframe: '1h', hours: 3 });
  const thin = Object.fromEntries(body.recordedUnder90Pct as [string, number][]);
  assert.ok('2026-12-17T11:00Z' in thin && !('2026-12-17T14:00Z' in thin));
});

test('the snapshot: the book as Hyperliquid has it, orders from $10K, and no word of liquidations', async () => {
  const { body } = await ask('get_market_snapshot');
  assert.equal(body.price.last, 27010);
  assert.equal(body.takerFlowUsd.recordedUntil, '2026-12-17T15:00Z', 'until when the server had the flow');
  assert.equal(body.liquidations, undefined);
  assert.equal(body.largestOrdersLastHour.length, 5);
  assert.deepEqual(body.book, { books: 1, withinPct: [{ pct: 0.5, bidsUsd: 100, asksUsd: 300 }, { pct: 1, bidsUsd: 100, asksUsd: 305 }, { pct: 2, bidsUsd: 107, asksUsd: 305 }] });
  assert.match((await ask('get_market_snapshot', {}, servers(), null)).body.book, /did not send/, 'no book in time is said, not shown as an empty one');
});

test('orders are the default event, from $100K unless asked; liquidations are refused with the reason', async () => {
  const orders = await ask('find_events', { limit: 3 });
  assert.deepEqual([orders.body.kind, orders.body.minUsd, orders.body.events.length], ['large_orders', 100_000, 3]);
  assert.equal(orders.body.events[0].usd, 2_951_145);
  assert.ok((await ask('find_events', { min_usd: 10_000, limit: 50 })).body.events.length > 20);
  for (const [name, args] of [['find_events', { kind: 'liquidations' }], ['get_series', { metric: 'liquidations' }]] as const) {
    const refused = await ask(name, args);
    assert.deepEqual([refused.isError, /publishes no liquidations/.test(refused.body.error)], [true, true]);
  }
  assert.match((await ask('get_series', { hours: 100 })).body.error, /at most 47/);
});

test('a server that does not answer is an error, tried twice; what was read is not asked for again', async () => {
  const down = servers({ down: true }), out = await ask('get_coverage', {}, down);
  assert.deepEqual([out.isError, /did not answer/.test(out.body.error), down.asked.length], [true, true, 2]);
  const up = servers(), markets = new HostedMarkets(up.fetch, () => NOW, async () => book);
  await markets.answer('get_coverage', { coin: 'XYZ100' });
  const first = up.asked.length;
  assert.equal(first, 1 + 1 + HOSTED_HOURS);
  await markets.answer('get_series', { coin: 'XYZ100', metric: 'open_interest' });
  assert.equal(up.asked.length, first);
});

test('the tools take the coin: this copy\'s own stays the default and its own work, the others go to the thread without a membership', async () => {
  const calls: [string, unknown][] = [];
  const data = { coin: 'BTC', keepMs: 7 * 24 * HOUR, now: () => NOW, markets: () => [], oiMarkets: () => [], firstMinute: () => null, recordedMinutes: () => 0,
    others: { coins: HOSTED_COINS, hours: HOSTED_HOURS, call: async (name: string, args: unknown) => { calls.push([name, args]); return { text: '{}' }; } } } as unknown as McpData;
  const tools = mcpTools(data), coverage = tools.find(t => t.name === 'get_coverage')!, lane = (args: Record<string, unknown>) => typeof coverage.lane === 'function' ? coverage.lane(args) : coverage.lane;
  for (const name of ['get_coverage', 'get_market_snapshot', 'get_series', 'find_events']) assert.deepEqual((tools.find(t => t.name === name)!.inputSchema.properties as { coin: { enum: string[] } }).coin.enum, ['BTC', 'XYZ100', 'SP500']);
  assert.equal(JSON.parse((await coverage.run({})).text).coin, 'BTC');
  assert.equal(calls.length, 0);
  assert.deepEqual([lane({}), lane({ coin: 'BTC' }), lane({ coin: 'SP500' })], ['recorder', 'recorder', 'members']);
  await coverage.run({ coin: 'SP500' });
  assert.deepEqual(calls, [['get_coverage', { coin: 'SP500' }]]);
  const unknown = await coverage.run({ coin: 'ETH' });
  assert.deepEqual([unknown.isError, /BTC, XYZ100, SP500/.test(unknown.text)], [true, true]);
  assert.equal('coin' in (mcpTools({ ...data, others: undefined })[0]!.inputSchema.properties as object), false);

  // The thread gets the question marked, with no pass held and none asked for.
  const sent: unknown[] = [];
  let answer: ((m: { id: number; text: string; isError: boolean; status: string }) => void) | null = null;
  const thread = { postMessage: (m: { id: number }) => { sent.push(m); answer!({ id: m.id, text: '{"ok":1}', isError: false, status: '' }); }, on: (event: string, take: never) => { if (event === 'message') answer = take; }, unref() {}, terminate() {} } as unknown as MemberThread;
  const member = new Membership({ start: () => thread });
  assert.deepEqual(await member.hosted('get_coverage', { coin: 'XYZ100' }), { text: '{"ok":1}' });
  assert.deepEqual(sent, [{ t: 'call', id: 1, name: 'get_coverage', args: { coin: 'XYZ100' }, hosted: true }]);
  member.close();
});

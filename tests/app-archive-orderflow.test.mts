import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachLocalOrderflow } from '../src/app/archive/local-orderflow.ts';
import { ChartHistory } from '../src/app/archive/chart-history.ts';
import type { DataSource } from '../src/app/source.ts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { ORDER_SETS, writeOrderflowFiles } from '../src/rtb/orderflow/chart-writer.mts';

const M = 60_000, H = 60 * M, DAY = 24 * H, T = Date.UTC(2026, 0, 1), BASE = 'http://127.0.0.1:35901', ID = 'gateio:BTC_USDT';
const source = () => ({ kind: 'server', footprint: async () => ({ step: 10, fine: 10, bars: [] }), prints: async (_from: number, to: number) => to > T + DAY ? [{ id: ID, t: T + DAY + 1, usd: 90000, price: 99, side: 'sell' }] : [], liquidations: async () => [],
  flowMinutes: async (_ids: string[], from: number, to: number) => ({ from, to, instruments: [{ id: ID, t0: T + DAY, buy: Float32Array.of(700), sell: Float32Array.of(0), px: Float32Array.of(99), lo: Float32Array.of(0), hi: Float32Array.of(700) }] }),
}) as unknown as DataSource;
const wait = () => new Promise(resolve => setTimeout(resolve, 20));

test('same-origin server chart archive requires no pass, ignores hosted overrides, and never replaces local data', async () => {
  const day = emptyOrderDay(T), later = emptyOrderDay(T + DAY);
  day.footprint.push({ inst: ID, t: T, step: 10, bins: [[10, 125, 0]], stats: null });
  day.prints.push({ id: ID, t: T + 1, usd: 40000, price: 99, side: 'buy' });
  day.liquidations.push({ id: ID, t: T + 5, usd: 444, price: 99, reported: 99, side: 'short', kind: 'fill' });
  const seconds = new Float32Array(180); seconds[0] = 125;
  day.flow.push({ inst: ID, t: T, seconds: Buffer.from(seconds.buffer).toString('base64') });
  later.flow.push({ inst: ID, t: T + DAY, seconds: Buffer.from(seconds.buffer).toString('base64') });
  later.prints.push({ id: ID, t: T + DAY + 1, usd: 80000, price: 99, side: 'buy' });
  const files = new Map<string, Uint8Array>();
  writeOrderflowFiles(day, (key, bytes) => files.set(key, bytes));
  writeOrderflowFiles(later, (key, bytes) => files.set(key, bytes));
  const mine = source(), requested: string[] = [];
  const chart = attachLocalOrderflow(mine, 'BTC', BASE, '?history=https://example.invalid/v1', { now: () => T + 9 * DAY,
    fetch: async (url, init) => {
      requested.push(url);
      assert.equal(new URL(url).origin, BASE);
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('authorization'), null);
      if (url.endsWith('latest.json')) return Response.json({ first: T, through: T + 2 * DAY, sets: ORDER_SETS });
      const data = files.get(url.replace(`${BASE}/rtb-archive/orderflow/`, ''));
      return data ? new Response(Uint8Array.from(data).buffer) : new Response(null, { status: 404 });
    },
  });
  assert.ok(chart);
  await wait();
  const result = await mine.footprint(ID, '1m', T, T + 3 * M, 10, [], 100, false, true);
  assert.deepEqual(result.bars.map(b => [b.t, b.buyUsd, b.minutes]), [[T, 125, 1]]);
  const prints = await mine.prints(T, T + DAY + 100, 25_000);
  assert.deepEqual(prints.map(p => [p.t, p.usd]), [[T + 1, 40000], [T + DAY + 1, 90000]]);
  assert.ok(requested.some(url => url.endsWith(`cbig/${T}.bin`)));
  assert.deepEqual(await mine.liquidations?.(T, T + M, 100), day.liquidations);
  const flow = (await mine.flowMinutes?.([ID], T, T + DAY + M))!.instruments[0]!;
  assert.deepEqual([flow.buy[0], flow.buy[1], flow.buy[DAY / M]], [125, 0, 700]);
});

test('hosted path still requires a bearer pass and rejects a manifest without the hosted secret link', async () => {
  const mine = source(); let pass: string | null = null; const auth: (string | null)[] = [];
  const chart = new ChartHistory(mine, { base: 'https://example.invalid/v1/data/btc', pass: () => pass, now: () => T + DAY,
    fetch: async (url, init) => {
      assert.equal(url, 'https://example.invalid/v1/data/btc/latest.json');
      auth.push(new Headers(init?.headers).get('authorization'));
      return Response.json({ first: T, through: T + DAY, sets: { cbars: DAY } });
    },
  });
  await wait();
  assert.deepEqual(auth, []);
  pass = 'mock-membership'; chart.memberChanged();
  await wait();
  assert.deepEqual(auth, ['Bearer mock-membership']);
  assert.equal(chart.first, null);
});

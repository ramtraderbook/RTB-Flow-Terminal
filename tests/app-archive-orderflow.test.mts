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

test('local footprint joins archive minutes and live minutes inside an hourly seam candle', async () => {
  const cutoff = T + 12 * H + 37 * M, bar = T + 12 * H, now = cutoff + 7 * DAY;
  const day = emptyOrderDay(T), files = new Map<string, Uint8Array>();
  for (const [t, buy] of [[bar, 100], [cutoff - M, 200], [cutoff, 9000]] as const) {
    day.footprint.push({ inst: ID, t, step: 4, bins: [[10, buy, 0]], stats: null });
  }
  writeOrderflowFiles(day, (key, bytes) => files.set(key, bytes));
  const mine = source(), reads: number[] = [];
  mine.footprint = async (_id, _tf, from, to, _step, _cuts, _budget, _venues, sums) => {
    reads.push(from);
    return { step: 4, fine: 4, from, bars: from <= cutoff && cutoff < to ? [
      { t: bar, buyUsd: 400, sellUsd: 0, buyCoin: 10, sellCoin: 0, rows: sums ? [] : [[40, 400, 0]], minutes: 1 },
    ] : [] };
  };
  attachLocalOrderflow(mine, 'BTC', BASE, '', { now: () => now, fetch: async url => {
    if (url.endsWith('latest.json')) return Response.json({ first: T, through: T + DAY, sets: ORDER_SETS });
    const data = files.get(url.replace(`${BASE}/rtb-archive/orderflow/`, ''));
    return data ? new Response(Uint8Array.from(data).buffer) : new Response(null, { status: 404 });
  } });
  await wait();
  for (const sums of [true, false]) {
    const result = await mine.footprint(ID, '1h', bar, bar + H, 4, [], 100, false, sums);
    assert.deepEqual(result.bars.map(b => [b.t, b.buyUsd, b.minutes]), [[bar, 700, 3]]);
    if (!sums) assert.deepEqual(result.bars[0]!.rows, [[40, 700, 0]]);
  }
  assert.deepEqual(reads, [cutoff, cutoff]);
});

test('a fully observed hourly seam retains all 60 minutes and takes the live side only once', async () => {
  const bar = T + 12 * H, cutoff = bar + 37 * M, day = emptyOrderDay(T), files = new Map<string, Uint8Array>();
  for (let i = 0; i < 60; i++) day.footprint.push({ inst: ID, t: bar + i * M, step: 4, bins: [[10, i < 37 ? 10 : 999, 0]], stats: null });
  writeOrderflowFiles(day, (key, bytes) => files.set(key, bytes));
  const mine = source(), reads: number[] = [];
  mine.footprint = async (_id, tf, from, to, _step, _cuts, _budget, _venues, sums) => {
    assert.equal(tf, '1h'); assert.equal(to, bar + H); reads.push(from);
    // Like a real read, an untrimmed source request would count overlap before the seam.
    const minutes = (to - from) / M, buyUsd = minutes * 20;
    return { step: 4, fine: 4, from, bars: [{ t: bar, buyUsd, sellUsd: 0, rows: sums ? [] : [[40, buyUsd, 0]], minutes }] };
  };
  attachLocalOrderflow(mine, 'BTC', BASE, '', { now: () => cutoff + 7 * DAY, fetch: async url => {
    if (url.endsWith('latest.json')) return Response.json({ first: T, through: T + DAY, sets: ORDER_SETS });
    const data = files.get(url.replace(`${BASE}/rtb-archive/orderflow/`, ''));
    return data ? new Response(Uint8Array.from(data).buffer) : new Response(null, { status: 404 });
  } });
  await wait();
  for (const sums of [true, false]) {
    const result = await mine.footprint(ID, '1h', bar, bar + H, 4, [], 100, false, sums);
    assert.deepEqual(result.bars.map(b => [b.t, b.minutes, b.buyUsd, b.rows]), [[bar, 60, 830, sums ? [] : [[40, 830, 0]]]]);
  }
  assert.deepEqual(reads, [cutoff, cutoff]);
});

test('local phone print scan reads one file at a time and keeps the global top 5000', async () => {
  const files = new Map<string, Uint8Array>(), prints = [];
  const days = 5, end = T + days * DAY;
  for (let d = 0; d < days; d++) {
    const day = emptyOrderDay(T + d * DAY);
    for (let h = 0; h < 24; h++) for (let i = 0; i < 100; i++) {
      day.prints.push({ id: ID, t: day.day + h * H + i, usd: 25_000 + (i * 3 + d * 2 + h) % 70, price: 99, side: 'buy' });
    }
    prints.push(...day.prints);
    writeOrderflowFiles(day, (key, bytes) => { if (key.includes('/cbigwide/')) files.set(key, bytes); });
  }
  const mine = source(); mine.prints = async () => [];
  let inFlight = 0, peak = 0, requested = 0;
  new ChartHistory(mine, { base: `${BASE}/rtb-archive/orderflow/btc`, local: true, phone: true, now: () => end + 7 * DAY,
    fetch: async url => {
      if (url.endsWith('latest.json')) return Response.json({ first: T, through: end, sets: ORDER_SETS });
      peak = Math.max(peak, ++inFlight); requested++;
      try {
        await new Promise(resolve => setTimeout(resolve, 2));
        const data = files.get(url.replace(`${BASE}/rtb-archive/orderflow/`, ''));
        assert.ok(data);
        return new Response(Uint8Array.from(data).buffer);
      } finally { inFlight--; }
    } });
  await wait();
  const got = await mine.prints(T, end, 25_000);
  assert.equal(peak, 1);
  assert.equal(requested, days);
  assert.deepEqual(got, prints.sort((a, b) => b.usd - a.usd).slice(0, 5000).sort((a, b) => a.t - b.t));
});

test('a flow row reads matching local archive prints, respects recorder overlap and reports a wide-file size floor', async () => {
  const cutoff = T + 2 * H + 37 * M, liveAt = cutoff - M;
  const day = emptyOrderDay(T), files = new Map<string, Uint8Array>();
  const trade = (t: number, usd: number, id = ID) => ({ id, t, usd, price: 99, side: 'buy' as const });
  day.prints.push(trade(T + 1, 60_000), trade(T + 2, 80_000, 'other'), trade(T + 3, 150_000), trade(liveAt, 95_000));
  // Old wide files store exactly 100 largest prints without an explicit floor field.
  for (let i = 0; i <= 100; i++) day.prints.push(trade(T + H + i, 50_000 + i * 1_000));
  writeOrderflowFiles(day, (key, bytes) => files.set(key, bytes));
  const mine = source(), recorder = trade(liveAt, 90_000), controller = new AbortController();
  mine.prints = async (from, to) => from <= liveAt && liveAt < to ? [recorder] : [];
  mine.printsOf = async (from, to, min, only, signal) => {
    assert.equal(signal, controller.signal);
    return { prints: (await minePrints(from, to)).filter(p => p.usd >= min && p.usd < only.max && only.ids.includes(p.id)), floor: min, final: true };
  };
  const minePrints = mine.prints;
  attachLocalOrderflow(mine, 'BTC', BASE, '', { now: () => cutoff + 7 * DAY, fetch: async url => {
    if (url.endsWith('latest.json')) return Response.json({ first: T, through: T + DAY, sets: ORDER_SETS });
    const data = files.get(url.replace(`${BASE}/rtb-archive/orderflow/`, ''));
    return data ? new Response(Uint8Array.from(data).buffer) : new Response(null, { status: 404 });
  } });
  await wait();
  const only = { ids: [ID], max: 100_000 };
  const fine = await mine.printsOf(T, cutoff, 25_000, only, controller.signal);
  assert.deepEqual(fine, { prints: [trade(T + 1, 60_000), ...day.prints.slice(4, 54), recorder], floor: 25_000, final: true });
  const wide = await mine.printsOf(T - 5 * DAY, cutoff, 25_000, only, controller.signal);
  assert.deepEqual(wide.prints, [trade(T + 1, 60_000), ...day.prints.slice(6, 54), recorder]);
  assert.ok(wide.floor > 51_000 && wide.floor < 52_000);
  assert.equal(wide.final, true);
  assert.equal(wide.wide, true);
  assert.equal(wide.everyone, undefined);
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

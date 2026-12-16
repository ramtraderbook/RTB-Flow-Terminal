import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachLocalDepthArchive } from '../src/app/archive/local-depth.ts';
import { TileGapHealer } from '../src/app/archive/tile-healer.ts';
import { headUrl, packUrl } from '../src/app/archive/tiles.ts';
import type { DataSource } from '../src/app/source.ts';
import { encodeTile } from './archive-encoder.mts';

const M = 60_000, STEP = 2 * M, T = Math.floor(Date.UTC(2026, 0, 1) / (4 * STEP)) * (4 * STEP);
const ORIGIN = 'http://localhost:34567', BASE = `${ORIGIN}/rtb-archive/btc`;
// Deliberately not an upstream archive book: the Terminal decides its own archived ids.
const id = 'test:BTCUSD';
const pause = () => new Promise(resolve => setTimeout(resolve, 10));

test('server depth is local-first, fills only missing archive windows lazily, and ignores hosted URL overrides', async () => {
  const source = {
    kind: 'server', columns: async (_ids: string[], from: number, to: number, stepMs: number) => ({
      from, to, stepMs, instruments: [{ id, step: 10, times: [T], counts: [1], samples: [1], bins: Int32Array.of(12), bid: Float32Array.of(200), ask: Float32Array.of(0) }],
    }),
  } as unknown as DataSource;
  const pack = encodeTile({ level: 2, windows: 4, packStart: T, through: T + 4 * STEP, books: [[id, [0, 1].map(index => ({ index, n: 1, step: 10, bins: [12], bid: [100], ask: [0] }))]] });
  const requests: string[] = [];
  const healer = attachLocalDepthArchive(source, 'BTC', ORIGIN, '?history=https://example.invalid/v1', {
    now: () => T + 100 * STEP, spawn: () => null,
    fetch: async (url, init) => {
      requests.push(url);
      assert.equal(new URL(url).origin, ORIGIN);
      assert.equal(init?.redirect, 'error');
      if (url === `${BASE}/latest.json`) return Response.json({ steps: { [id]: 10 }, tiles: { v: 1, first: T, through: T + 4 * STEP, levels: [2], packSpan: 8 } });
      if (url === packUrl(BASE, 2, T)) return new Response(pack);
      assert.equal(url, headUrl(BASE, 2));
      return new Response(null, { status: 404 });
    },
  });
  assert.ok(healer);
  assert.deepEqual(requests, []);
  const local = await source.columns([id], T, T + 3 * STEP, STEP);
  assert.deepEqual([...local.instruments[0]!.bid], [200]);
  let extended = local;
  for (let i = 0; i < 50 && extended.instruments[0]?.times.length === 1; i++) {
    await pause();
    extended = await source.columns([id], T, T + 3 * STEP, STEP);
  }
  assert.deepEqual(extended.instruments[0]?.times, [T, T + STEP]);
  assert.equal(extended.instruments[0]?.bid[0], 200);
  assert.ok(Math.abs(extended.instruments[0]!.bid[1]! - 100) < 0.5);
  assert.equal(source.archiveFirst?.(), T);
  const minute = await source.columns([id], T, T + 3 * STEP, M);
  assert.deepEqual(minute.instruments[0]?.times, [T], 'the two-minute tile cannot say which minute was observed');
  assert.deepEqual([...minute.instruments[0]!.bid], [200]);
  assert.deepEqual(requests, [`${BASE}/latest.json`, packUrl(BASE, 2, T)]);
});

test('the hosted depth healer still fills one-minute gaps from two-minute tiles by default', async () => {
  const source = {
    kind: 'server', columns: async (_ids: string[], from: number, to: number, stepMs: number) => ({
      from, to, stepMs, instruments: [{ id, step: 10, times: [T], counts: [1], samples: [1], bins: Int32Array.of(12), bid: Float32Array.of(200), ask: Float32Array.of(0) }],
    }),
  } as unknown as DataSource;
  const pack = encodeTile({ level: 2, windows: 4, packStart: T, through: T + 4 * STEP,
    books: [[id, [{ index: 0, n: 2, step: 10, bins: [12], bid: [100], ask: [0] }]]] });
  new TileGapHealer(source, { base: 'https://example.invalid/btc', useManifestBooks: true, now: () => T + 100 * STEP, spawn: () => null,
    fetch: async url => url.endsWith('/latest.json')
      ? Response.json({ steps: { [id]: 10 }, tiles: { v: 1, first: T, through: T + 4 * STEP, levels: [2], packSpan: 8 } }) : new Response(pack),
  });
  const ask = () => source.columns([id], T, T + STEP, M);
  let frame = await ask();
  for (let i = 0; i < 50 && frame.instruments[0]?.times.length === 1; i++) { await pause(); frame = await ask(); }
  assert.deepEqual(frame.instruments[0]?.times, [T, T + M]);
  assert.equal(frame.instruments[0]?.bid[0], 200);
  assert.ok(Math.abs(frame.instruments[0]!.bid[1]! - 100) < 0.5);
});

test('at the same through, an earlier first and a corrected generation refresh unresolved gaps', async () => {
  const source = { kind: 'server', columns: async (_ids: string[], from: number, to: number, stepMs: number) => ({ from, to, stepMs, instruments: [] }) } as unknown as DataSource;
  const pack = encodeTile({ level: 2, windows: 4, packStart: T, through: T + 4 * STEP,
    books: [[id, [{ index: 0, n: 1, step: 10, bins: [12], bid: [100], ask: [0] }]]] });
  let now = T + 100 * STEP, first = T + STEP, generation = 'a'.repeat(64), tileReads = 0;
  assert.ok(attachLocalDepthArchive(source, 'BTC', ORIGIN, '', {
    now: () => now, spawn: () => null,
    fetch: async url => {
      if (url.endsWith('/latest.json')) return Response.json({ steps: { [id]: 10 }, tiles: { v: 1, first, through: T + 4 * STEP, levels: [2], packSpan: 8 } },
        { headers: { etag: `"${generation}-btc-latest.json"` } });
      tileReads++;
      return generation.startsWith('a') ? new Response(null, { status: 404 }) : new Response(pack);
    },
  }));
  const fill = () => source.columns([id], T, T + STEP, STEP);
  await fill(); await pause();
  assert.equal(source.archiveFirst?.(), T + STEP);
  assert.equal(tileReads, 0);
  now += 21 * M; first = T;
  await fill(); await pause();
  assert.equal(source.archiveFirst?.(), T);
  assert.equal(tileReads, 1);
  now += 21 * M; generation = 'b'.repeat(64);
  let repaired = await fill();
  for (let i = 0; i < 50 && !repaired.instruments[0]?.times.length; i++) { await pause(); repaired = await fill(); }
  assert.deepEqual(repaired.instruments[0]?.times, [T]);
  assert.equal(tileReads, 2);
});

test('local archive is not used by browser sources, opt-out, or non-HTTP pages', () => {
  const server = { kind: 'server' } as DataSource;
  const browser = { kind: 'browser' } as DataSource;
  assert.equal(attachLocalDepthArchive(browser, 'BTC', ORIGIN), null);
  assert.equal(attachLocalDepthArchive(server, 'BTC', ORIGIN, '?history=off'), null);
  assert.equal(attachLocalDepthArchive(server, 'BTC', 'null'), null);
});

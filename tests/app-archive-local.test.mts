import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachLocalDepthArchive } from '../src/app/archive/local-depth.ts';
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
  assert.deepEqual(requests, [`${BASE}/latest.json`, packUrl(BASE, 2, T)]);
});

test('local archive is not used by browser sources, opt-out, or non-HTTP pages', () => {
  const server = { kind: 'server' } as DataSource;
  const browser = { kind: 'browser' } as DataSource;
  assert.equal(attachLocalDepthArchive(browser, 'BTC', ORIGIN), null);
  assert.equal(attachLocalDepthArchive(server, 'BTC', ORIGIN, '?history=off'), null);
  assert.equal(attachLocalDepthArchive(server, 'BTC', 'null'), null);
});

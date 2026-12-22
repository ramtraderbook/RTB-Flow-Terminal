import test from 'node:test';
import assert from 'node:assert/strict';
import { TileGapHealer } from '../src/app/archive/tile-healer.ts';
import type { ArchiveIn, ArchiveOut } from '../src/app/archive/archive-protocol.ts';
import type { ArchiveWorker } from '../src/app/archive/archive-client.ts';
import type { DataSource } from '../src/app/source.ts';

const MIN = 60_000, DAY = 24 * 60 * MIN;
const settle = (ms = 20): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

class FakeWorker implements ArchiveWorker {
  said: ArchiveIn[] = [];
  onmessage: ((event: MessageEvent<ArchiveOut>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: ArchiveIn, _transfer: Transferable[] = []): void { this.said.push(message); }
}

test('TileGapHealer forwards archive view focus while pinning only open gaps', async () => {
  const STEP = 2 * MIN, T = Math.floor(Date.UTC(2026, 0, 1) / (4 * STEP)) * (4 * STEP);
  const id = 'binance:BTCUSDT';
  const source = {
    kind: 'server',
    columns: async (_ids: string[], from: number, to: number, stepMs: number) => ({
      from, to, stepMs,
      instruments: [{ id, step: 10, times: [T], counts: [1], samples: [1], bins: Int32Array.of(12), bid: Float32Array.of(200), ask: Float32Array.of(0) }],
    }),
  } as unknown as DataSource;
  const worker = new FakeWorker();
  const healer = new TileGapHealer(source, {
    base: 'http://localhost:34567/rtb-archive/btc',
    useManifestBooks: true,
    sameOriginOnly: true,
    exactTileResolution: true,
    now: () => T + 100 * STEP,
    spawn: () => worker,
    fetch: async url => {
      if (url.endsWith('/latest.json')) return Response.json({ steps: { [id]: 10 }, tiles: { v: 1, first: T, through: T + 4 * STEP, levels: [2], packSpan: 8 } });
      return new Response(null, { status: 404 });
    },
  });
  assert.ok(healer);
  await source.columns([id], T, T + 3 * STEP, STEP);
  for (let i = 0; i < 50 && !worker.said.some(m => m.type === 'init'); i++) await settle(10);
  assert.ok(worker.said.some(m => m.type === 'init'), 'archive started with its tiles info');
  worker.said.length = 0;
  const focus = { from: T, to: T + STEP };
  source.archiveView!(STEP, [{ from: T - DAY, to: T + DAY }], focus);
  const view = worker.said.at(-1);
  assert.equal(view?.type, 'view', 'a changed focus is sent to the archive worker');
  assert.deepEqual((view as Extract<ArchiveIn, { type: 'view' }>).focus, focus, 'the hub\'s focus window is forwarded');
  assert.deepEqual((view as Extract<ArchiveIn, { type: 'view' }>).windows, [{ from: T + STEP, to: T + 3 * STEP }], 'still only the open gaps are pinned');
  // Once the last gap is healed, focus alone must stay forwarded without pinning any window/head.
  healer.invalidateRange(0, Infinity);
  assert.deepEqual(worker.said.at(-1), { type: 'view', stepMs: STEP, windows: [], focus }, 'cleared gaps leave focus alone, pinning nothing');
});

test('RTB same-origin gap healer answers whole frames and archive ranges without partial, so Hub has no off-screen wait there', async () => {
  const STEP = 2 * MIN, T = Math.floor(Date.UTC(2026, 0, 1) / (4 * STEP)) * (4 * STEP);
  const id = 'binance:BTCUSDT';
  const source = {
    kind: 'server',
    columns: async (_ids: string[], from: number, to: number, stepMs: number) => ({
      from, to, stepMs,
      instruments: [{ id, step: 10, times: [T], counts: [1], samples: [1], bins: Int32Array.of(12), bid: Float32Array.of(200), ask: Float32Array.of(0) }],
    }),
  } as unknown as DataSource;
  const healer = new TileGapHealer(source, {
    base: 'http://localhost:34567/rtb-archive/btc',
    useManifestBooks: true,
    sameOriginOnly: true,
    exactTileResolution: true,
    now: () => T + 100 * STEP,
    spawn: () => null,
    fetch: async url => {
      if (url.endsWith('/latest.json')) return Response.json({ steps: { [id]: 10 }, tiles: { v: 1, first: T, through: T + 4 * STEP, levels: [2], packSpan: 8 } });
      return new Response(null, { status: 404 });
    },
  });
  assert.ok(healer);
  await source.columns([id], T, T + 3 * STEP, STEP);
  for (let i = 0; i < 50 && !healer.info; i++) await settle(10);
  assert.ok(healer.info, 'manifest loaded while gaps stay open');
  const frame = await source.columns!([id], T, T + 3 * STEP, STEP);
  assert.equal(frame.partial, undefined, 'gap-only whole answer carries no partial');
  const range = await source.archiveRange!([id], T + STEP, T + 3 * STEP, STEP, { [id]: 10 });
  assert.equal(range.partial, undefined, 'gap-only archive arrival carries no partial');
  assert.equal(range.fillOnly, true);
});

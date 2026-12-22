import test from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from '../src/app/hub.ts';
import { TileGapHealer } from '../src/app/archive/tile-healer.ts';
import type { ArchiveIn, ArchiveOut } from '../src/app/archive/archive-protocol.ts';
import type { ArchiveWorker } from '../src/app/archive/archive-client.ts';
import type { BootstrapState, DataSource } from '../src/app/source.ts';
import type { ColumnsFrame } from '../src/app/wire.ts';
import { Store, initialState } from '../src/app/store.ts';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 10, 5, 6, 0);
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

class ArchiveSource {
  readonly kind = 'server' as const;
  readonly venues = { catalog: async () => ({ venues: [], limit: null, recommendedKnown: true }), apply: async () => {} };
  asked: { from: number; to: number; stepMs: number }[] = [];
  ranges: { ids: string[]; from: number; to: number; stepMs: number }[] = [];
  views: { stepMs: number; windows: { from: number; to: number }[]; focus?: { from: number; to: number } }[] = [];
  listener: ((change: { level: number; from: number; to: number; visibleDone?: boolean } | null) => void) | null = null;
  handlers: { onHistory?: (columnsEarly?: boolean) => void } | null = null;
  partial = false;
  rangePartial = false;
  async bootstrap(): Promise<BootstrapState> {
    return { asOf: 0, now: 0, dataMode: 'server', markPrice: 100, markInstrumentId: 'a:BTC', markets: [{ instrumentId: 'a:BTC' }], layers: {}, steps: {}, recorded: {}, columnMs: MIN, timeframes: [], oiReferences: [] };
  }
  connect(handlers?: { onHistory?: (columnsEarly?: boolean) => void }): { close(): void; tape(on: boolean): void } { this.handlers = handlers ?? null; return { close() {}, tape() {} }; }
  async candles() { return []; }
  async oi() { return []; }
  async prints() { return []; }
  async flow() { return { from: 0, to: 0, instruments: [] }; }
  async footprint() { return { step: 0, fine: 0, bars: [] }; }
  #frame(ids: string[], from: number, to: number, stepMs: number, grid = 10): ColumnsFrame {
    return { from, to, stepMs, instruments: ids.map(id => ({ id, step: grid, times: [from], counts: [1], samples: [12], bins: Int32Array.of(1), bid: Float32Array.of(1), ask: Float32Array.of(1) })) };
  }
  async columns(ids: string[], from: number, to: number, stepMs: number): Promise<ColumnsFrame> {
    this.asked.push({ from, to, stepMs });
    return { ...this.#frame(ids, from, to, stepMs), ...(this.partial ? { partial: true } : {}) };
  }
  setArchiveListener(listener: (change: { level: number; from: number; to: number; visibleDone?: boolean } | null) => void): void { this.listener = listener; }
  async archiveRange(ids: string[], from: number, to: number, stepMs: number): Promise<ColumnsFrame> {
    this.ranges.push({ ids, from, to, stepMs });
    return { ...this.#frame(ids, from, to, stepMs), ...(this.rangePartial ? { partial: true } : {}) };
  }
  archiveView(stepMs: number, windows: readonly { from: number; to: number }[], focus?: { from: number; to: number }): void {
    this.views.push({ stepMs, windows: windows.map(w => ({ ...w })), ...(focus ? { focus: { ...focus } } : {}) });
  }
  archiveFirst(): number { return T0 - 30 * DAY; }
  depthSince(): number { return T0 - DAY; }
}

class FakeRasterWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  posted: { type: string; stepMs?: number }[] = [];
  postMessage(message: { type: string; stepMs?: number }): void { this.posted.push(message); }
}
(globalThis as { Worker?: unknown }).Worker = FakeRasterWorker;

test('archive step switches when visible focus packs land, before off-screen margins, and never on partial alone', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeRasterWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const drawn = (): number[] => worker.posted.filter(m => m.type === 'columnsUse').map(m => m.stepMs! / MIN);
    const day = (n: number): { t0: number; t1: number; p0: number; p1: number } => ({ t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + n * 6 * HOUR, p0: 0, p1: 1 });
    source.partial = true;
    await hub.loadColumns(day(1), 180);
    assert.deepEqual(drawn(), [4], 'first archive step drawn with nothing on screen yet');
    await hub.loadColumns(day(2), 180); await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4], 'the new archive step waits while its files are coming');
    const held = source.asked.at(-1)!;
    assert.equal(held.stepMs, 8 * MIN);
    // Off-screen margin packs are still coming: the arrival is still partial.
    source.rangePartial = true;
    source.listener!({ level: 8, from: held.from, to: held.to }); await settle();
    await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4], 'a partial answer without visible completion never replaces the drawn step');
    // Visible packs have all landed, margins remain queued/in flight: switch.
    source.listener!({ level: 8, from: held.from, to: held.to, visibleDone: true }); await settle();
    await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4, 8], 'visible focus complete: the step switches before margins finish');
    assert.equal(source.rangePartial, true, 'off-screen margins were still partial');
  } finally { Date.now = realNow; }
});

test('a successful margin splice cannot mask a rejected visible splice', async () => {
  const realNow = Date.now, warn = console.warn;
  Date.now = () => T0; console.warn = () => {};
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeRasterWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const drawn = (): number[] => worker.posted.filter(m => m.type === 'columnsUse').map(m => m.stepMs! / MIN);
    const day = (n: number): { t0: number; t1: number; p0: number; p1: number } => ({ t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + n * 6 * HOUR, p0: 0, p1: 1 });
    source.partial = true;
    await hub.loadColumns(day(1), 180);
    await hub.loadColumns(day(2), 180); await hub.loadColumns(day(2), 180);
    const held = source.asked.at(-1)!;
    assert.equal(held.stepMs, 8 * MIN);
    const cut = held.from + 8 * MIN, orig = source.archiveRange.bind(source);
    source.archiveRange = async (ids, from, to, stepMs) => {
      if (from === cut && to === held.to) throw new Error('visible splice failed');
      return orig(ids, from, to, stepMs);
    };
    source.rangePartial = true;
    source.listener!({ level: 8, from: held.from, to: cut });
    source.listener!({ level: 8, from: cut, to: held.to, visibleDone: true });
    await settle();
    await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4], 'the rejected visible splice keeps the drawn step');
  } finally { console.warn = warn; Date.now = realNow; }
});

test('a completion from an older wait cannot release a newer wait for the same archive step', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeRasterWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const drawn = (): number[] => worker.posted.filter(m => m.type === 'columnsUse').map(m => m.stepMs! / MIN);
    const day = (n: number): { t0: number; t1: number; p0: number; p1: number } => ({ t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + n * 6 * HOUR, p0: 0, p1: 1 });
    source.partial = true;
    await hub.loadColumns(day(1), 180);
    await hub.loadColumns(day(2), 180); await hub.loadColumns(day(2), 180);
    const held = source.asked.at(-1)!;
    assert.equal(held.stepMs, 8 * MIN);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const origRange = source.archiveRange.bind(source);
    source.archiveRange = async (ids, from, to, stepMs) => {
      if (from === held.from && to === held.to) await gate;
      return origRange(ids, from, to, stepMs);
    };
    source.rangePartial = true;
    source.listener!({ level: 8, from: held.from, to: held.to, visibleDone: true });
    await settle(5);
    // A panned view at the same step starts a new partial wait while the old marked arrival is still in flight.
    const panned = { t0: day(2).t0 + 3 * DAY, t1: day(2).t1 + 3 * DAY, p0: 0, p1: 1 };
    await hub.loadColumns(panned, 180);
    release();
    await settle();
    await hub.loadColumns(panned, 180);
    assert.deepEqual(drawn(), [4], 'the older completion does not release the newer wait');
  } finally { Date.now = realNow; }
});

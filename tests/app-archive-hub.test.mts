import test from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from '../src/app/hub.ts';
import { RecordedColumns } from '../src/app/worker/column-store.ts';
import { Store, initialState } from '../src/app/store.ts';
import type { BootstrapState, DataSource } from '../src/app/source.ts';
import type { ColumnsFrame } from '../src/app/wire.ts';

/**
 * The hub and the long history's arrivals (Sol's page review, round 2): an arrival is asked for again only inside the window each book's
 * columns were asked for, on the grid they are held on, and a book answered on another grid is asked for whole instead of being spliced.
 */

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 10, 5, 6, 0);

class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; posted: { type: string; from?: number; to?: number; instruments?: { id: string }[] }[] = []; postMessage(message: { type: string }): void { this.posted.push(message); } }
(globalThis as { Worker?: unknown }).Worker = FakeWorker;

class ArchiveSource {
  readonly kind = 'server' as const;
  readonly venues = { catalog: async () => ({ venues: [], limit: null, recommendedKnown: true }), apply: async () => {} };
  asked: { from: number; to: number; stepMs: number }[] = [];
  ranges: { ids: string[]; from: number; to: number; stepMs: number; grids?: Readonly<Record<string, number>> }[] = [];
  views: { stepMs: number; windows: { from: number; to: number }[] }[] = [];
  listener: ((change: { level: number; from: number; to: number } | null) => void) | null = null;
  handlers: { onHistory?: (columnsEarly?: boolean) => void } | null = null;
  /** The grid whole answers come on, and the one an arrival's question comes on. */
  grid = 10;
  rangeGrid = 10;
  /** A whole question for this book fails (a source that went away halfway through a load). */
  failFor: string | null = null;
  /** Whole answers say files are still coming (`partial`), and so do an arrival's. */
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
  #frame(ids: string[], from: number, to: number, stepMs: number, grid: number): ColumnsFrame {
    return { from, to, stepMs, instruments: ids.map(id => ({ id, step: grid, times: [from], counts: [1], samples: [12], bins: Int32Array.of(1), bid: Float32Array.of(1), ask: Float32Array.of(1) })) };
  }
  async columns(ids: string[], from: number, to: number, stepMs: number): Promise<ColumnsFrame> {
    this.asked.push({ from, to, stepMs });
    if (this.failFor && ids.includes(this.failFor)) throw new Error('source gone');
    return { ...this.#frame(ids, from, to, stepMs, this.grid), ...(this.partial ? { partial: true } : {}) };
  }
  setArchiveListener(listener: (change: { level: number; from: number; to: number } | null) => void): void { this.listener = listener; }
  async archiveRange(ids: string[], from: number, to: number, stepMs: number, grids?: Readonly<Record<string, number>>): Promise<ColumnsFrame> {
    this.ranges.push({ ids, from, to, stepMs, ...(grids ? { grids } : {}) });
    return { ...this.#frame(ids, from, to, stepMs, this.rangeGrid), ...(this.rangePartial ? { partial: true } : {}) };
  }
  archiveView(stepMs: number, windows: readonly { from: number; to: number }[]): void { this.views.push({ stepMs, windows: windows.map(w => ({ ...w })) }); }
  archiveFirst(): number { return T0 - 30 * DAY; }
  depthSince(): number { return T0 - DAY; }
}

const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 20));

test('an arrival is spliced in only inside what is held, on its grid; one on another grid asks for the book whole', async () => {
  const realNow = Date.now;
  let now = T0;
  Date.now = () => now;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: now, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    // Three days back, six hours on 180 px: four-minute columns from the long history.
    const view = { t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + 6 * HOUR, p0: 0, p1: 1 }, step = 4 * MIN;
    await hub.loadColumns(view, 180);
    assert.equal(source.asked.length, 1);
    const whole = source.asked[0]!;
    assert.deepEqual(source.views[0], { stepMs: step, windows: [] }, 'the view\'s step told to the long history as the load starts');
    assert.deepEqual(source.views.at(-1), { stepMs: step, windows: [{ from: whole.from, to: whole.to }] }, 'and the window it holds once answered');
    const ranges = (): { from?: number; to?: number }[] => worker.posted.filter(m => m.type === 'columnsRange').map(m => ({ from: m.from, to: m.to }));
    // A pack's range that reaches past both ends of what is held: asked for and spliced inside it.
    source.listener!({ level: 4, from: whole.from - DAY, to: whole.to + DAY }); await settle();
    assert.equal(source.ranges.length, 1);
    assert.deepEqual([source.ranges[0]!.from, source.ranges[0]!.to], [whole.from, whole.to], 'clipped to the window asked for');
    assert.deepEqual(source.ranges[0]!.grids, { 'a:BTC': 10, 'b:BTC': 10 }, 'with the grids the books are held on');
    assert.deepEqual(ranges(), [{ from: whole.from, to: whole.to }]);
    // A range the view has left (a pan since): nothing asked, nothing taken in.
    source.listener!({ level: 4, from: whole.from - 10 * DAY, to: whole.from - 9 * DAY }); await settle();
    assert.equal(source.ranges.length, 1, 'outside what is held: not asked');
    assert.equal(ranges().length, 1);
    // A step not held: nothing.
    source.listener!({ level: 64, from: whole.from, to: whole.to }); await settle();
    assert.equal(source.ranges.length, 1);
    // An arrival answered on another grid: not spliced; the next load asks for the books whole.
    source.rangeGrid = 20;
    source.listener!({ level: 4, from: whole.from, to: whole.to }); await settle();
    assert.equal(ranges().length, 1, 'another grid is not spliced');
    const count = source.asked.length;
    await hub.loadColumns(view, 180);
    assert.equal(source.asked.length, count + 1);
    assert.deepEqual([source.asked.at(-1)!.from, source.asked.at(-1)!.to], [whole.from, whole.to], 'asked for whole again');
  } finally { Date.now = realNow; }
});

test('a step whose files are still coming is not drawn over the one on screen until they are in, or a few seconds have passed', async () => {
  const realNow = Date.now, realTimeout = globalThis.setTimeout;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const drawn = (): number[] => worker.posted.filter(m => m.type === 'columnsUse').map(m => (m as unknown as { stepMs: number }).stepMs / MIN);
    const day = (n: number): { t0: number; t1: number; p0: number; p1: number } => ({ t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + n * 6 * HOUR, p0: 0, p1: 1 });
    // Nothing is on screen yet: drawn at once, whatever is still to come.
    source.partial = true;
    await hub.loadColumns(day(1), 180);
    assert.deepEqual(drawn(), [4]);
    // Zoomed out, its files on their way: the step on screen stays.
    await hub.loadColumns(day(2), 180); await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4], 'the new step waits');
    const asked = source.asked.length;
    // Some of them come, others are still out; then the last.
    let frames = 0;
    hub.onColumns = () => { frames++; };
    const held = source.asked.at(-1)!;
    source.rangePartial = true;
    source.listener!({ level: 8, from: held.from, to: held.to }); await settle();
    await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4], 'and goes on waiting for the rest');
    source.rangePartial = false;
    source.listener!({ level: 8, from: held.from, to: held.to }); await settle();
    assert.ok(frames > 0, 'the frame that draws it is asked for');
    await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4, 8], 'all in: drawn');
    assert.equal(source.asked.length, asked, 'and nothing asked again for it');
    // Files that never come hold the next step up for a few seconds, no longer.
    const late: (() => void)[] = [];
    globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => { if ((ms ?? 0) >= 3_000) { late.push(run); return 0; } return (realTimeout as unknown as (...a: unknown[]) => unknown)(run, ms, ...rest); }) as unknown as typeof setTimeout;
    await hub.loadColumns(day(4), 180); await hub.loadColumns(day(4), 180);
    assert.deepEqual(drawn(), [4, 8]);
    for (const run of late) run();
    await hub.loadColumns(day(4), 180);
    assert.deepEqual(drawn(), [4, 8, 16], 'what is in is drawn');
    // A step drawn before comes back at once.
    await hub.loadColumns(day(2), 180);
    assert.deepEqual(drawn(), [4, 8, 16, 8]);
  } finally { Date.now = realNow; globalThis.setTimeout = realTimeout; }
});

test('a zoom far out draws the overview of the long history, asked for once, until its own columns are in', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const drawn = (): number[] => worker.posted.filter(m => m.type === 'columnsUse').map(m => (m as unknown as { stepMs: number }).stepMs / MIN);
    const days = (n: number): { t0: number; t1: number; p0: number; p1: number } => ({ t0: T0 - n * DAY, t1: T0, p0: 0, p1: 1 });
    await hub.loadColumns(days(2), 1_500);
    assert.deepEqual(drawn(), [4]);
    // Ten times as much: the strip drawn covers a fifth of it, so thirty days at 512 minutes are asked for beside the view's own columns.
    source.partial = true;
    await hub.loadColumns(days(20), 1_500); await settle();
    const overview = source.asked.filter(q => q.stepMs === 512 * MIN);
    assert.equal(overview.length, 1);
    assert.ok(overview[0]!.from <= T0 - 30 * DAY && overview[0]!.to > T0, 'the whole of it');
    assert.deepEqual(drawn(), [4], 'its files are still coming');
    source.listener!({ level: 512, from: T0 - 40 * DAY, to: T0 + DAY }); await settle();
    await hub.loadColumns(days(20), 1_500);
    assert.deepEqual(drawn(), [4, 512], 'in, and drawn while the own columns of the view are on their way');
    source.listener!({ level: 32, from: T0 - 40 * DAY, to: T0 + DAY }); await settle();
    await hub.loadColumns(days(20), 1_500);
    assert.deepEqual(drawn(), [4, 512, 32]);
    // In and out again: held, so never asked for again.
    source.partial = false;
    for (const n of [2, 8, 16, 2, 20]) { await hub.loadColumns(days(n), 1_500); await settle(); }
    assert.equal(source.asked.filter(q => q.stepMs === 512 * MIN).length, 1);
    assert.ok(hub.heldColumns().some(h => h.stepMs === 512 * MIN), 'and kept whatever steps the zoom passed');
    // A book that joins is not in the overview: no reason to ask for all of it at every turn of the wheel.
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }, { id: 'c:BTC' }] } as never });
    for (const n of [2, 25, 2, 28]) { await hub.loadColumns(days(n), 1_500); await settle(); }
    assert.equal(source.asked.filter(q => q.stepMs === 512 * MIN).length, 1);
  } finally { Date.now = realNow; }
});

test('a hold let go is told to the long history at once, even when no question follows', async () => {
  const realNow = Date.now;
  let now = T0;
  Date.now = () => now;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    const books = (ids: string[]): void => store.set({ levels: { asOf: now, books: ids.map(id => ({ id })) } as never });
    books(['a:BTC', 'b:BTC']);
    const v1 = { t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + 6 * HOUR, p0: 0, p1: 1 }, v3 = { ...v1, t0: v1.t0 + DAY, t1: v1.t1 + DAY };
    await hub.loadColumns(v1, 180);
    // 59 minutes on, b has left and the view has moved a day: a is asked for its new window, b keeps its old one.
    // (The page is awake for it: its books keep coming. After a sleep b would be waited for, `BooksBack`.)
    for (const end = now + 59 * MIN; now < end; now += 5_000) { books(['a:BTC']); hub.mapBooks(); }
    await hub.loadColumns(v3, 180);
    const r1 = source.asked[0]!, r3 = source.asked.at(-1)!;
    assert.equal(source.views.at(-1)!.windows.length, 2, 'both windows held');
    // Two minutes later b's hold is an hour old and swept; a's is fresh: nothing is asked, and the archive hears of it all the same.
    now += 2 * MIN;
    const asked = source.asked.length;
    await hub.loadColumns(v3, 180);
    assert.equal(source.asked.length, asked, 'no question');
    assert.ok(worker.posted.some(m => m.type === 'columnsDrop'), 'b let go');
    assert.deepEqual(source.views.at(-1)!.windows, [{ from: r3.from, to: r3.to }], 'only a\'s window is held now');
    assert.notEqual(r1.from, r3.from);
  } finally { Date.now = realNow; }
});

test('a load cut short by a failed question still tells the long history the windows it replaced', async () => {
  const realNow = Date.now;
  let now = T0;
  Date.now = () => now;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource);
    (hub.worker as unknown as FakeWorker).onmessage!({ data: { type: 'ready' } });
    await hub.start();
    const books = (ids: string[]): void => store.set({ levels: { asOf: now, books: ids.map(id => ({ id })) } as never });
    books(['a:BTC']);
    // A live six-hour view: a is held, then refreshed from where it settled.
    const live = { t0: T0 - 6 * HOUR, t1: T0 + 10 * MIN, p0: 0, p1: 1 };
    await hub.loadColumns(live, 180);
    const r1 = source.asked[0]!;
    // Half a minute on, the view pans back half an hour (still inside a's window), b comes, and a's refresh comes on another grid: a is asked
    // for whole at the panned view's window, then b's question fails.
    now += 30_000; hub.invalidateColumns(); books(['a:BTC', 'b:BTC']);
    source.grid = 20; source.failFor = 'b:BTC';
    const panned = { ...live, t0: live.t0 - 30 * MIN, t1: live.t1 - 30 * MIN };
    await assert.rejects(hub.loadColumns(panned, 180), /source gone/);
    const windows = source.views.at(-1)!.windows;
    assert.equal(windows.length, 1);
    assert.notEqual(windows[0]!.from, r1.from, 'the window a holds now, not the one it held');
  } finally { Date.now = realNow; }
});

test('an arrival whose answer comes after a pan is not spliced into the new window', async () => {
  const realNow = Date.now;
  let now = T0;
  Date.now = () => now;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: now, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const view = { t0: T0 - 3 * DAY, t1: T0 - 3 * DAY + 6 * HOUR, p0: 0, p1: 1 };
    await hub.loadColumns(view, 180);
    const whole = source.asked[0]!;
    // The arrival's question is under way when the view pans a day on, at the same step.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const answer = source.archiveRange.bind(source);
    source.archiveRange = async (...args) => { await gate; return answer(...args); };
    source.listener!({ level: 4, from: whole.from, to: whole.to }); await settle();
    await hub.loadColumns({ ...view, t0: view.t0 + DAY, t1: view.t1 + DAY }, 180);
    assert.equal(source.asked.filter(q => q.stepMs === whole.stepMs).length, 2, 'the panned view asked for its own window');
    release(); await settle();
    assert.equal(worker.posted.filter(m => m.type === 'columnsRange').length, 0, 'the old range is not taken into the new window');
  } finally { Date.now = realNow; }
});

test('lateHours on an archive-backed step splices only the late range instead of expiring the full multi-day hold, and same-step loads do not trigger overview', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    (source as unknown as { archiveMinStep(): number }).archiveMinStep = () => 2 * MIN;
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const view = { t0: T0 - 4 * DAY, t1: T0, p0: 0, p1: 1 };
    await hub.loadColumns(view, 1_500);
    const askedAfterInit = source.asked.length;
    // Adding 3 new venues at the same drawn step lowers share < 0.6 but must NOT trigger a 50-day overview load.
    store.set({ levels: { asOf: T0, books: ['a:BTC', 'b:BTC', 'c:BTC', 'd:BTC', 'e:BTC'].map(id => ({ id })) } as never });
    await hub.loadColumns(view, 1_500); await settle();
    assert.equal(source.asked.filter(q => q.stepMs >= 512 * MIN).length, 0, 'no spurious overview when already at target step');
    const askedBeforeLate = source.asked.length;
    const rangesBefore = source.ranges.length;
    // Late m1 hours arrive inside the last day: archive-backed step splices only [from, to) via archiveRange, zero whole re-fetch!
    hub.lateHours(T0 - 6 * HOUR, T0 - 4 * HOUR);
    await settle();
    assert.ok(source.ranges.length > rangesBefore, 'lateHours splices narrow range via archiveRange');
    assert.deepEqual([source.ranges.at(-1)!.from, source.ranges.at(-1)!.to], [T0 - 6 * HOUR, T0 - 4 * HOUR]);
    assert.equal(worker.posted.filter(m => m.type === 'columnsRange').length, 1);
    await hub.loadColumns(view, 1_500);
    assert.equal(source.asked.length, askedBeforeLate, 'no full multi-day reload triggered by lateHours');
    assert.ok(askedAfterInit >= 1);
  } finally { Date.now = realNow; }
});

test('lateHours aligns archive splice outward to stepMs boundaries (e.g. 16m straddling hours)', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    (source as unknown as { archiveMinStep(): number }).archiveMinStep = () => 2 * MIN;
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }] } as never });
    // 10 days on 1,500 px -> 16m step (60m hours do NOT divide evenly by 16m!).
    const view = { t0: T0 - 10 * DAY, t1: T0, p0: 0, p1: 1 };
    await hub.loadColumns(view, 1_500);
    const step = source.asked[0]!.stepMs;
    assert.equal(step, 16 * MIN);
    // 01:00..02:00 UTC straddles 16m bucket boundaries (00:48..01:04 and 01:52..02:08).
    const from = T0 - 5 * HOUR, to = T0 - 4 * HOUR;
    assert.notEqual(from % step, 0);
    assert.notEqual(to % step, 0);
    hub.lateHours(from, to);
    await settle();
    const splice = source.ranges.at(-1)!;
    assert.equal(splice.from, Math.floor(from / step) * step, 'splice start snaps down to stepMs boundary');
    assert.equal(splice.to, Math.ceil(to / step) * step, 'splice end snaps up to stepMs boundary');
  } finally { Date.now = realNow; }
});

test('onHistory(true) fences an in-flight cold load so stale holds are not pinned after history lands', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }] } as never });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const origColumns = source.columns.bind(source);
    let gated = true;
    source.columns = async (...args) => { if (gated) { gated = false; await gate; } return origColumns(...args); };
    const view = { t0: T0 - 4 * DAY, t1: T0, p0: 0, p1: 1 };
    const inflight = hub.loadColumns(view, 1_500);
    await settle();
    // History finishes while the cold tile columns call is still in flight.
    source.handlers!.onHistory!(true);
    release();
    await inflight;
    assert.equal(source.asked.length, 1);
    // Because #healGen advanced before the stale reply returned, no hold was pinned and the next load re-fetches fresh history.
    await hub.loadColumns(view, 1_500);
    assert.equal(source.asked.length, 2, 're-fetches after onHistory(true) instead of trusting fenced cold reply');
  } finally { Date.now = realNow; }
});

test('same-step pan to an uncovered past range still triggers overview stand-in', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }, { id: 'b:BTC' }] } as never });
    const live2d = { t0: T0 - 2 * DAY, t1: T0, p0: 0, p1: 1 };
    await hub.loadColumns(live2d, 1_500);
    // Same 2-day span (same 4m step), jumped 10 days into the past where held window has 0% coverage.
    source.partial = true;
    await hub.loadColumns({ t0: T0 - 12 * DAY, t1: T0 - 10 * DAY, p0: 0, p1: 1 }, 1_500);
    await settle();
    assert.equal(source.asked.filter(q => q.stepMs === 512 * MIN).length, 1, 'large same-step pan still loads overview stand-in');
  } finally { Date.now = realNow; }
});

test('messages posted before raster worker WASM ready are queued and delivered in order once ready arrives', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    const started = hub.start();
    await new Promise(resolve => setImmediate(resolve));
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }] } as never });
    const view = { t0: T0 - 4 * DAY, t1: T0, p0: 0, p1: 1 };
    await hub.loadColumns(view, 1_500);
    assert.equal(worker.posted.length, 0, 'nothing posted to worker before ready');
    worker.onmessage!({ data: { type: 'ready' } });
    await started;
    assert.deepEqual(worker.posted.map(m => m.type), ['columns', 'columnsUse'], 'columns and columnsUse delivered in order on ready');
  } finally { Date.now = realNow; }
});

test('lateHours partial splice posts overlay: true so evicted archive tiles never erase valid held columns', async () => {
  const realNow = Date.now;
  Date.now = () => T0;
  try {
    const store = new Store(initialState()), source = new ArchiveSource();
    (source as unknown as { archiveMinStep(): number }).archiveMinStep = () => 2 * MIN;
    const hub = new Hub(store, source as unknown as DataSource), worker = hub.worker as unknown as FakeWorker;
    worker.onmessage!({ data: { type: 'ready' } });
    await hub.start();
    store.set({ levels: { asOf: T0, books: [{ id: 'a:BTC' }] } as never });
    const view = { t0: T0 - 4 * DAY, t1: T0, p0: 0, p1: 1 };
    await hub.loadColumns(view, 1_500);
    source.rangePartial = true;
    hub.lateHours(T0 - 6 * HOUR, T0 - 4 * HOUR);
    await settle();
    const msg = worker.posted.find(m => m.type === 'columnsRange') as unknown as { overlay?: boolean } | undefined;
    assert.equal(msg?.overlay, true, 'partial lateHours splice sets overlay: true');
    // Verify RecordedColumns with overlay=true preserves existing columns when incoming set is empty and updates matching timestamps.
    const rec = new RecordedColumns(8 * MIN);
    rec.set(8 * MIN, [{ id: 'a:BTC', step: 10, times: [T0 - 6 * HOUR, T0 - 5 * HOUR], counts: [1, 1], samples: [12, 12], bins: Int32Array.of(100, 101), bid: Float32Array.of(50, 60), ask: Float32Array.of(10, 20) }]);
    rec.range(8 * MIN, T0 - 6 * HOUR, T0 - 4 * HOUR, [{ id: 'a:BTC', step: 10, times: [], counts: [], samples: [], bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0) }], false, true);
    assert.deepEqual([...rec.current.get('a:BTC')!.times], [T0 - 6 * HOUR, T0 - 5 * HOUR], 'empty partial overlay erases nothing');
    rec.range(8 * MIN, T0 - 6 * HOUR, T0 - 4 * HOUR, [{ id: 'a:BTC', step: 10, times: [T0 - 5 * HOUR], counts: [1], samples: [12], bins: Int32Array.of(101), bid: Float32Array.of(999), ask: Float32Array.of(888) }], false, true);
    assert.deepEqual([...rec.current.get('a:BTC')!.bid], [50, 999], 'matching timestamp updated while untouched timestamp kept intact');
  } finally { Date.now = realNow; }
});

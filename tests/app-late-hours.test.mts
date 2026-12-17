import test from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from '../src/app/hub.ts';
import { BrowserSource } from '../src/app/browser-source.ts';
import { Store, initialState } from '../src/app/store.ts';
import type { BootstrapState, DataSource, FootprintResponse, LiveHandlers } from '../src/app/source.ts';
import type { ColumnSet, ColumnsFrame } from '../src/shared/columns.ts';
import { FootprintData } from '../src/app/panes/footprint.ts';
import { LiquidationDays } from '../src/app/liq-days.ts';
import { DepthBars } from '../src/app/depth-bars.ts';
import { DepthHistory, SETTLE_MS } from '../src/app/depth-history.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';

/**
 * Hours of the recorded history that came in after the page had asked (browser/history-import.ts `ImportDone.rest`): the feeds worker says
 * where they are, and everything the page asked of that stretch is asked for again, with what it holds drawn until the answer is there.
 */

const MIN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 16, 12);
const turn = (): Promise<void> => new Promise(resolve => setImmediate(resolve));
const turns = async (n = 6): Promise<void> => { for (let i = 0; i < n; i++) await turn(); };
async function atTime<T>(clock: { now: number }, run: () => Promise<T>): Promise<T> { const real = Date.now; Date.now = () => clock.now; try { return await run(); } finally { Date.now = real; } }

class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; onerror: unknown = null; posted: unknown[] = []; postMessage(message: unknown): void { this.posted.push(message); } }
(globalThis as { Worker?: unknown }).Worker = FakeWorker;
(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {};

test('the feeds worker\'s word of late hours reaches the page; the service\'s tiles alone, come late, ask for nothing again', () => {
  const worker = new FakeWorker(), source = new BrowserSource(worker as unknown as Worker, { persist: false }), heard: [number, number][] = [];
  source.connect({ onLevels() {}, onTick() {}, onStatus() {}, onLate: (from: number, to: number) => { heard.push([from, to]); } } as unknown as LiveHandlers);
  worker.onmessage!({ data: { type: 'late', from: T0 - 3 * HOUR, to: T0 } });
  worker.onmessage!({ data: { type: 'late', from: 0, to: 0, tiles: null, hourBooks: true } });
  assert.deepEqual(heard, [[T0 - 3 * HOUR, T0]]);
});

const ID = 'binance:BTCUSDT';
/** A source that holds a minute of everything each minute from `since` on, and notes what it was asked. */
class Recording {
  readonly kind = 'browser' as const;
  readonly venues = { catalog: async () => ({ venues: [], limit: null, recommendedKnown: true }), apply: async () => {} };
  handlers: LiveHandlers | null = null;
  readonly asked: Record<string, number> = {};
  constructor(public since: number, readonly clock: { now: number }) {}
  #note(what: string): void { this.asked[what] = (this.asked[what] ?? 0) + 1; }
  #times(from: number, to: number, step: number): number[] { const out: number[] = []; for (let t = Math.floor(from / step) * step; t < Math.min(to, this.clock.now); t += step) if (t >= this.since) out.push(t); return out; }
  async bootstrap(): Promise<BootstrapState> {
    this.#note('bootstrap');
    return { asOf: this.clock.now, now: this.clock.now, dataMode: 'browser', markPrice: 100, markInstrumentId: ID, markets: [{ instrumentId: ID, venue: 'binance', marketType: 'perpetual' }], layers: {}, steps: { [ID]: 10 }, recorded: { [ID]: { first: this.since, last: this.clock.now } }, columnMs: MIN, timeframes: [], oiReferences: [ID] } as unknown as BootstrapState;
  }
  connect(handlers: LiveHandlers): { close(): void; tape(on: boolean): void } { this.handlers = handlers; return { close() {}, tape() {} }; }
  async candles() { return []; }
  async oi(_id: string, _tf: string, from: number, to: number) { this.#note('oi'); return this.#times(from, to, HOUR).map(t => [t, 1, 1, 1, 1] as never); }
  async prints(from: number, to: number) { this.#note('prints'); return this.#times(from, to, MIN).map(t => ({ t, id: ID, side: 'buy' as const, price: 100, usd: 50_000 })); }
  async liquidations(from: number, to: number) { this.#note('liquidations'); return this.#times(from, to, MIN).map(t => ({ t, id: ID, side: 'long' as const, price: 100, usd: 500, reported: 100, kind: 'fill' as const })); }
  async flow(ids: string[], from: number, to: number) {
    this.#note('flow');
    const t0 = Math.max(from, this.since), n = Math.max(0, Math.floor((Math.min(to, this.clock.now) - t0) / 1_000));
    return { from, to, instruments: ids.map(id => ({ id, t0, buy: new Float32Array(n).fill(1), sell: new Float32Array(n), px: new Float32Array(n).fill(100) })) };
  }
  async footprint() { return { step: 0, fine: 0, bars: [] }; }
  async columns(ids: string[], from: number, to: number, stepMs: number): Promise<ColumnsFrame> {
    this.#note('columns');
    const times = this.#times(from, to, stepMs), n = times.length;
    return { from, to, stepMs, instruments: ids.map((id): ColumnSet => ({ id, step: 10, times, counts: times.map(() => 1), samples: times.map(() => 12), bins: new Int32Array(n).fill(10), bid: new Float32Array(n).fill(1), ask: new Float32Array(n) })) };
  }
  async valueAreas(_ids: string[], windows: { from: number; to: number }[]) { this.#note('valueAreas'); return { step: 10, share: 0.7, asOf: this.clock.now, windows: windows.map(w => ({ ...w, minutes: 60, total: w.from >= this.since ? 2 : 1, poc: 100, vah: 110, val: 90, covered: 1 })) } as never; }
  async absorption(_ids: string[], _mins: number[], from: number, to: number) { this.#note('absorption'); return { groups: this.#times(from, to, MIN).map(t => ({ id: ID, side: 'buy' as const, price: 100, t0: t, steps: [[90_000, 90_000]] })), floors: {}, minutes: [], capped: [] } as never; }
}

test('late hours: the map\'s columns, the trades, the liquidations, the flow, the open interest, the value areas and the absorption are asked for again and reach the page', async () => {
  const clock = { now: T0 + 20 * MIN + 5_000 }, opening = T0 - HOUR, whole = T0 - 8 * HOUR;
  await atTime(clock, async () => {
    const store = new Store({ ...initialState(), oiMarkets: 'chart' }), source = new Recording(opening, clock), hub = new Hub(store, source as unknown as DataSource), told: [number, number][] = [];
    hub.onLate = (from, to) => { told.push([from, to]); };
    (hub.worker as unknown as FakeWorker).onmessage!({ data: { type: 'ready' } });
    await hub.start(); await hub.loadSeries(); await turns();
    source.handlers!.onOpen();
    store.set({ levels: { asOf: clock.now, books: [{ id: ID }] } as never });
    const view = { t0: T0 - 8 * HOUR, t1: clock.now + 10 * MIN, p0: 0, p1: 1 }, windows = [{ from: T0 - 4 * HOUR, to: T0 - 2 * HOUR }, { from: T0 - 30 * HOUR, to: T0 - 28 * HOUR }];
    /** What the panes ask for at every look, until nothing more is asked. */
    const look = async (): Promise<void> => {
      for (let i = 0; i < 4; i++) {
        hub.ensurePrints(view, 25_000); hub.ensureLiquidations(view, 100); hub.ensureValueAreas([ID], windows, 10, 0.7); hub.ensureAbsorption([ID], [50_000], view, 60);
        void hub.ensureFlow([ID], view.t0); void hub.loadColumns(view, 500);
        await turns();
      }
    };
    const first = (): Record<string, number> => ({
      prints: Math.min(...hub.prints.items.map(p => p.t)), liquidations: Math.min(...hub.liquidations.items.map(p => p.t)),
      flow: hub.flow.get(ID)?.span?.first ?? 0, since: hub.recordedSince,
    });
    await look();
    const asked = { ...source.asked }, before = first();
    assert.deepEqual(before, { prints: opening, liquidations: opening, flow: opening / 1_000, since: opening }, 'the page opened on the newest hours');
    await look();
    assert.deepEqual(source.asked, asked, 'held: nothing is asked again');

    source.since = whole;
    const held = [...hub.valueAreas.values()].length;
    source.handlers!.onLate!(whole, opening);
    assert.deepEqual(told, [[whole, opening]], 'and the panes\' own loaders are told');
    assert.equal([...hub.valueAreas.values()].length, held, 'what is held stays drawn until the new answer');
    await look();
    for (const what of ['columns', 'prints', 'liquidations', 'flow', 'oi', 'absorption', 'bootstrap', 'valueAreas']) assert.ok(source.asked[what]! > (asked[what] ?? 0), `${what} asked again`);
    const after = first();
    assert.deepEqual(after, { prints: whole, liquidations: whole, flow: whole / 1_000, since: whole });
    const settled = { ...source.asked };
    await look();
    assert.deepEqual(source.asked, settled, 'once');
  });
});

// ---- The loaders the panes hold themselves --------------------------------------------------------------------------------------------------

test('footprint bars: the late stretch alone is asked for again, in slices, each bar drawn as held until its answer', async () => {
  const asked: [number, number][] = []; let volume = 1, release: (() => void) | null = null;
  const load = async (_inst: string, _tf: string, from: number, to: number): Promise<FootprintResponse> => {
    asked.push([(from - T0) / HOUR, (to - T0) / HOUR]);
    const v = volume;
    if (release) await new Promise<void>(resolve => { release = resolve; });
    const bars = [];
    for (let t = Math.floor((to - 1) / HOUR) * HOUR; t >= from && bars.length < 3; t -= HOUR) bars.unshift({ t, rows: [[100, v, 0]] as [number, number, number][], buyUsd: v, sellUsd: 0, minutes: 60 });
    return { step: 5, fine: 5, bars, from: bars.length ? bars[0]!.t : from };
  };
  const data = new FootprintData(), view = { t0: T0 - 8 * HOUR, t1: T0, p0: 0, p1: 1 }, now = T0 + 5 * MIN;
  const look = async (n = 6): Promise<void> => { for (let i = 0; i < n; i++) { data.ensure('a', '1h', view, 5, load, () => {}, [], now); await turn(); } };
  const volumes = (): number[] => [-8, -7, -6, -5, -4, -3, -2, -1].map(h => data.bars.get(T0 + h * HOUR)?.buyUsd ?? 0);
  await look();
  assert.deepEqual(volumes(), [1, 1, 1, 1, 1, 1, 1, 1]);
  const first = asked.length;
  await look(); assert.equal(asked.length, first, 'held');
  volume = 2; release = () => {};
  data.again(T0 - 7 * HOUR, T0 - 2 * HOUR + 1);
  await look(1);
  assert.deepEqual(asked.slice(first), [[-7, -1]]); assert.deepEqual(volumes(), [1, 1, 1, 1, 1, 1, 1, 1], 'drawn as held while the question is out');
  // More of it comes in while the question is out: that stretch is asked for after it.
  volume = 3; data.again(T0 - 8 * HOUR, T0 - 7 * HOUR);
  const go = release; release = null; go(); await turns();
  await look();
  assert.deepEqual(volumes(), [3, 3, 3, 3, 2, 2, 2, 1], 'each bar of the stretch from an answer asked after it came in, the bar outside it untouched');
  const settled = asked.length; await look(); assert.equal(asked.length, settled);
  // A question that fails leaves its stretch to be asked for again.
  const real = performance.now.bind(performance); let ahead = 0, fails = 1;
  const flaky = async (...q: Parameters<typeof load>): Promise<FootprintResponse> => { if (fails-- > 0) throw new Error('the engine is busy'); return load(...q); };
  Object.defineProperty(performance, 'now', { value: () => real() + ahead, configurable: true, writable: true });
  try {
    volume = 4; data.again(T0 - 3 * HOUR, T0 - 2 * HOUR);
    for (let i = 0; i < 6; i++) { data.ensure('a', '1h', view, 5, flaky, () => {}, [], now); await turns(2); ahead += 4_000; }
  } finally { Object.defineProperty(performance, 'now', { value: real, configurable: true, writable: true }); }
  assert.deepEqual(volumes(), [3, 3, 3, 3, 2, 4, 2, 1]);
});

test('liquidation days: the days the late hours are in are asked for again, drawn as held until then', async () => {
  const today = Math.floor(T0 / DAY) * DAY, asked: number[] = [], clock = { now: T0 + 5 * MIN }; let rows = 1;
  const days = new LiquidationDays({ source: { liquidations: async (from: number) => { asked.push(from); return Array.from({ length: rows }, () => ({ id: 'a', t: from, side: 'long', usd: 100 }) as unknown as Liquidation); } } } as never);
  const look = async (): Promise<void> => { for (let i = 0; i < 4; i++) { days.ensure('bars', 'a', today - 2 * DAY, today + DAY); await turns(2); } };
  await atTime(clock, async () => {
    await look(); assert.equal(asked.length, 3);
    rows = 2;
    days.again(today - 2 * HOUR, today + HOUR);
    assert.equal(days.days.size, 3, 'kept on screen');
    await look();
    assert.deepEqual(asked.slice(3).sort((a, b) => a - b), [today - DAY, today], 'yesterday and today, not the day before');
    await look(); assert.equal(asked.length, 5, 'once');
  });
});

/** One book's columns over [from, to), a window each \`step\`, as deep as \`size\` says (null: none). */
const bookFrame = (from: number, to: number, step: number, size: (t: number) => number | null): ColumnsFrame => {
  const times: number[] = []; for (let t = from; t < to; t += step) if (size(t) !== null) times.push(t);
  const depth = times.flatMap(t => [size(t)!, 0]), ask = times.flatMap(t => [0, size(t)!]);
  return { from, to, stepMs: step, instruments: [{ id: 'a', step: 1, times, counts: times.map(() => 2), samples: times.map(() => 60), bins: Int32Array.from(times.flatMap(() => [999, 1001])), bid: Float32Array.from(depth), ask: Float32Array.from(ask) }] };
};

test('the Depth pane\'s candles: those the late hours are in are read again, also when they come in while a question is out', async () => {
  const asked: [number, number][] = []; let since = T0 - 4 * HOUR, hold: (() => void) | null = null;
  const bars = new DepthBars(async (_ids, from, to, step) => {
    asked.push([(from - T0) / HOUR, (to - T0) / HOUR]); const at = since;
    if (hold) await new Promise<void>(resolve => { hold = resolve; });
    return bookFrame(from, to, step, t => t >= at ? 100 : null);
  });
  const need = { from: T0 - 20 * HOUR, to: T0 }, now = T0 + 40 * MIN;
  const look = async (n = 5): Promise<void> => { for (let i = 0; i < n; i++) { bars.ensure(['a'], 0.2, HOUR, need, now, () => {}); await turn(); } };
  await look();
  const first = asked.length; await look(); assert.equal(asked.length, first, 'held, the candles without a book too');
  since = T0 - 10 * HOUR; hold = () => {};
  bars.again(T0 - 10 * HOUR, T0 - 4 * HOUR); await look(1);
  assert.equal(asked.length, first + 1);
  since = T0 - 20 * HOUR; bars.again(T0 - 20 * HOUR, T0 - 10 * HOUR);   // the rest, while that question is out
  const go = hold; hold = null; go(); await turns(); await look();
  const again = asked.slice(first);
  assert.ok(Math.min(...again.map(a => a[0])) === -20 && Math.max(...again.map(a => a[1])) >= -4, JSON.stringify(again));
  const settled = asked.length; await look(); assert.equal(asked.length, settled, 'once');
});

test('the Depth pane\'s usual: its windows are read again from where the late hours begin', async () => {
  const STEP = 16 * MIN, clock = { now: (Math.floor(T0 / STEP) + 1) * STEP + 2 * MIN }, asked: [number, number][] = []; let fails = 0;
  const history = new DepthHistory(async (_ids, from, to) => { asked.push([from, to]); if (fails > 0) { fails--; throw new Error('the engine is busy'); } return bookFrame(from, to, STEP, () => 10); }, () => {}, () => clock.now);
  const look = async (n = 4): Promise<void> => { for (let i = 0; i < n; i++) { history.get(['a'], [0.01]); await turns(2); } };
  await look(1); clock.now += SETTLE_MS; await look();
  const first = asked.length; await look(); assert.equal(asked.length, first, 'nothing until a window closes');
  const late = T0 - 10 * HOUR, closed = Math.floor((clock.now - MIN) / STEP) * STEP;
  fails = 1; history.again(late); await look(1);
  assert.deepEqual(asked.at(-1), [Math.floor(late / STEP) * STEP - STEP, closed], 'from the window before them to the last closed');
  clock.now += 2 * MIN; await look();
  assert.equal(asked.length, first + 2, 'a question that failed is asked again');
  assert.equal(asked.at(-1)![0], Math.floor(late / STEP) * STEP - STEP);
  const settled = asked.length; await look(); assert.equal(asked.length, settled);
});

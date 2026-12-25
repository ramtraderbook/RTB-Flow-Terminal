// RTB: T23 verifier probe: alerts beside a real Hub in main.ts's page order, with ChartHistory attached later;
// the map drawn after settlement; a refused print request asked again; a seeded random walk comparing two hubs.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import type { CandleRow, AppState } from '../src/app/store.ts';
import { initialState, Store } from '../src/app/store.ts';
import type { FootprintLoad } from '../src/app/panes/footprint.ts';
import { FootprintData } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { publishSignalRowStep } from '../src/app/footprint/signal-row-step.ts';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { DEFAULT_PANEL_SOUNDS, readSounds } from '../src/app/sound/rules.ts';
import { Hub, TIMEFRAMES } from '../src/app/hub.ts';
import type { Print } from '../src/app/prints.ts';
import { ChartHistory } from '../src/app/archive/chart-history.ts';

const M = 60_000, TF5 = 5 * M, SETTLE = 2 * M;
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const S = T0 + TF5 + SETTLE;
const MARKET = 'binance:BTCUSDT:perp';
const MARKETS = [MARKET];
const flush = async (n = 12): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const bar = (t: number, rows: Row[], minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });
class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; postMessage(): void {} }

function stateFor(panel: Partial<{ exhaustion: boolean; unusual: boolean; orders: boolean; minOrderUsd: number }> = {}): AppState {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = '5m'; state.marketId = MARKET;
  state.markets = [{ instrumentId: MARKET, venue: 'binance', marketType: 'perpetual' }];
  state.candles = Array.from({ length: 110 }, (_, i) => [T0 - (110 - i) * TF5, 48_000, 48_010, 47_990, 48_000, 1] as CandleRow);
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000 };
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, ...panel } } });
  return state;
}
function barsMap(): Map<number, Bar> {
  const map = new Map<number, Bar>();
  for (let k = 1; k <= 30; k++) map.set(T0 - k * TF5, bar(T0 - k * TF5, [[48_000, 10, 0]]));
  map.set(T0, bar(T0, [[48_000, 10, 0]]));
  return map;
}
function loadFor(map: Map<number, Bar>): FootprintLoad {
  return async (_inst, tf, from, to, rowStep, _cuts, budget): Promise<FootprintResponse> => {
    if (budget === 0) return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: [] };
    const tfMs = TIMEFRAMES[tf] ?? TF5;
    const bars: FootprintResponse['bars'] = [];
    for (let t = Math.floor(from / tfMs) * tfMs; t < to; t += tfMs) { const b = map.get(t); if (b) bars.push({ ...b, rows: b.rows.map(r => [...r] as Row) }); }
    return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars, from };
  };
}
function alertPrints(hub: Hub) {
  return { book: () => hub.prints, revision: () => hub.printsRevision, printsFrom: (a: number, b: number) => hub.printsFrom(a, b), printsWithin: (a: number, b: number) => hub.printsWithin(a, b) };
}
function engineFor(hub: Hub, state: AppState, fired: FootprintAlertOut[], map = barsMap()): FootprintAlerts {
  return new FootprintAlerts({
    state: () => state, startedAt: T0 - 10 * M, coin: () => 'BTC', markets: () => MARKETS, load: loadFor(map),
    prints: alertPrints(hub), sourceNow: () => hub.sourceNow(), fire: a => fired.push(a),
    ...({ hub } as Record<string, unknown>), // RTB: main.ts hands the hub when the alerts are made
  });
}
async function tick(engine: FootprintAlerts, now: number): Promise<void> { engine.tick(now); await flush(); engine.tick(now); await flush(); }

test('probe: order alerts beside a real Hub in main.ts page order with ChartHistory attached later fire once', async () => {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const realNow = Date.now; Date.now = () => T0;
  try {
    const state = stateFor({ orders: true });
    const big: Print = { t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 };
    const source = {
      kind: 'server',
      prints: async (from: number, to: number, min?: number) => [big].filter(p => p.t >= from && p.t < to && p.usd >= (min ?? 0)),
      footprint: async () => ({ step: 10, fine: 0.25, bars: [] }),
    };
    const store = new Store(state);
    const hub = new Hub(store, source as never);
    // main.ts makes the Hub first, then attaches the local order-flow history (which replaces source.prints by an async function).
    const H = 3_600_000;
    const manifest = JSON.stringify({ first: T0 - 48 * H, through: T0 - 24 * H, sets: { cbig: H, cbigwide: H } });
    new ChartHistory(source as never, { local: true, base: 'http://127.0.0.1:9/rtb-archive/orderflow/btc', fetch: async (url: string) => new Response(url.endsWith('/latest.json') ? manifest : '{}', { status: 200 }) });
    await flush(16);
    assert.notEqual(source.prints, undefined);
    const fired: FootprintAlertOut[] = [];
    const engine = engineFor(hub, state, fired);
    Date.now = () => S + 1_000;
    await tick(engine, S + 1_000);
    assert.equal(fired.filter(a => a.kind === 'orders').length, 1, `one order alert: ${JSON.stringify(fired.map(a => a.text))}`);
    assert.match(fired[0]!.text, /bought 1 order,/);
    Date.now = () => S + 2_000;
    await tick(engine, S + 2_000);
    assert.equal(fired.length, 1, 'never twice');
  } finally { Date.now = realNow; }
});

test('probe: the map drawn 5 s after settlement keeps one alert and counts only that candle\'s orders', async () => {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const realNow = Date.now; let clock = T0; Date.now = () => clock;
  try {
    const state = stateFor({ orders: true });
    const target: Print = { t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 };
    const older: Print = { t: T0 - TF5 + 1_000, id: MARKET, side: 'sell', price: 48_000, usd: 9_000_000 };
    const requests: Array<{ from: number; to: number; min: number | undefined }> = [];
    const source = {
      kind: 'server',
      prints: async (from: number, to: number, min?: number) => {
        requests.push({ from, to, min });
        return [target, older].filter(p => p.t >= from && p.t < to && p.usd >= (min ?? 0));
      },
      footprint: async () => ({ step: 10, fine: 0.25, bars: [] }),
    };
    const store = new Store(state);
    const hub = new Hub(store, source as never);
    const fired: FootprintAlertOut[] = [];
    const engine = engineFor(hub, state, fired);
    clock = S + 1_000;
    await tick(engine, S + 1_000);
    assert.equal(fired.length, 1, 'one order alert for the settled candle');
    assert.match(fired[0]!.text, /\$6\.0M|6M/);
    assert.doesNotMatch(fired[0]!.text, /\$9\.0M|9M/);
    assert.match(fired[0]!.text, /bought 1 order,/);
    // Five seconds after settlement the map draws: it loads its own print window and publishes its row step.
    clock = S + 6_000;
    hub.ensurePrints({ t0: T0 - TF5, t1: T0 + TF5, p0: 0, p1: 1 } as never, 1_500_000);
    await flush();
    assert.ok(hub.prints.items.some(p => p.t === older.t), 'the map window holds the older candle\'s order too');
    const data = new FootprintData(); data.fine = 0.25; data.step = 40;
    const view = { t0: T0 - 3_600_000, t1: T0, p0: 47_000, p1: 49_000, yOf: (p: number, ph: number) => ph * (49_000 - p) / 2_000 };
    state.show.footprint = true;
    publishSignalRowStep({ view, plotW: 800, plotH: 600, footprintData: { holds: () => true, step: 40, fine: 0.25 }, footprintMarkets: () => MARKETS, candlesDrawn: () => state.candles } as never);
    await tick(engine, S + 6_000);
    assert.equal(fired.length, 1, 'the map drawing later never fires the candle again');
    assert.match(fired[0]!.text, /\$6\.0M|6M/);
    assert.ok(requests.some(r => r.from === T0 && r.to === T0 + TF5), 'the alert asked its own candle window');
  } finally { Date.now = realNow; }
});

test('probe: a refused own print request is asked again and then fires once', async () => {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const realNow = Date.now; let clock = T0; Date.now = () => clock;
  try {
    const state = stateFor({ orders: true });
    const big: Print = { t: T0 + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 };
    let calls = 0;
    const source = {
      kind: 'server',
      prints: async (from: number, to: number, min?: number) => {
        calls++;
        if (calls === 1) throw new Error('refused');
        return [big].filter(p => p.t >= from && p.t < to && p.usd >= (min ?? 0));
      },
      footprint: async () => ({ step: 10, fine: 0.25, bars: [] }),
    };
    const store = new Store(state);
    const hub = new Hub(store, source as never);
    const fired: FootprintAlertOut[] = [];
    const engine = engineFor(hub, state, fired);
    clock = S + 1_000;
    engine.tick(S + 1_000); await flush();
    // The bars answer wakes the judge; the refused print request may be asked again at once or on the next tick.
    clock = S + 2_000;
    await tick(engine, S + 2_000);
    assert.ok(calls >= 2, 'the refused request was asked again');
    assert.equal(fired.length, 1, 'and the alert fires once');
  } finally { Date.now = realNow; }
});

test('probe: seeded random walk, a hub with alerts running reads the same as one without', async () => {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const realNow = Date.now; let clock = T0; Date.now = () => clock;
  try {
    const world = (withAlerts: boolean) => {
      const state = stateFor(withAlerts ? { orders: true, unusual: true } : {});
      const requests: Array<{ from: number; to: number; min: number | undefined }> = [];
      const source = {
        kind: 'server',
        prints: async (from: number, to: number, min?: number) => {
          requests.push({ from, to, min });
          const rows: Print[] = [];
          const start = Math.floor(from / TF5) * TF5;
          for (let t = start; t < to; t += TF5) {
            if (t >= from && t < to) rows.push({ t: t + 1_000, id: MARKET, side: 'buy', price: 48_000, usd: 6_000_000 });
          }
          return rows.filter(p => p.usd >= (min ?? 0));
        },
        footprint: async () => ({ step: 10, fine: 0.25, bars: [] }),
      };
      const store = new Store(state);
      const hub = new Hub(store, source as never);
      const fired: FootprintAlertOut[] = [];
      const engine = withAlerts ? engineFor(hub, state, fired) : null;
      return { state, hub, requests, fired, engine };
    };
    const A = world(true), B = world(false);
    const rnd = (() => { let s = 0x5eed1234; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 0x1_0000_0000); })();
    const mapWindows = ['ensurePrints'];
    for (let i = 0; i < 80; i++) {
      const kind = mapWindows[Math.floor(rnd() * mapWindows.length)]!;
      const base = T0 - Math.floor(rnd() * 30) * TF5;
      const t0 = base + 12_345 + Math.floor(rnd() * 999), t1 = t0 + Math.floor(1 + rnd() * 8) * TF5 + 777;
      const min = [25_000, 1_500_000, 5_000_000][Math.floor(rnd() * 3)]!;
      if (kind === 'ensurePrints') {
        A.hub.ensurePrints({ t0, t1, p0: 0, p1: 1 } as never, min);
        B.hub.ensurePrints({ t0, t1, p0: 0, p1: 1 } as never, min);
      }
      if (i % 11 === 0) {
        const add: Print[] = [{ t: T0 - 2 * TF5 + i * 7, id: MARKET, side: rnd() < 0.5 ? 'buy' : 'sell', price: 48_000 + (i % 5), usd: 30_000 + Math.floor(rnd() * 9_000_000) }];
        A.hub.prints.add(add); B.hub.prints.add(add);
      }
      if (i % 17 === 0) { const revoke = rnd() < 0.5; A.hub.olderChanged(revoke); B.hub.olderChanged(revoke); }
      if (A.engine) {
        clock = T0 + TF5 + SETTLE + 1_000 + i * 100;
        A.engine.tick(clock); await flush(); A.engine.tick(clock); await flush();
      } else await flush();
    }
    assert.ok(A.fired.length > 0, 'the alerts running fired something on the walk');
    const own = (r: { from: number; to: number; min: number | undefined }): boolean =>
      Number.isInteger(r.from) && Number.isInteger(r.to) && (r.to - r.from) % TF5 === 0 && r.min === 1_500_000;
    const mapRequests = (list: typeof A.requests) => list.filter(r => !own(r));
    assert.deepEqual(mapRequests(A.requests), mapRequests(B.requests), 'the hub asked the same print windows');
    assert.deepEqual(A.hub.prints.items, B.hub.prints.items, 'book items');
    assert.equal(A.hub.prints.whole, B.hub.prints.whole, 'book whole');
    assert.equal(A.hub.prints.version, B.hub.prints.version, 'book version');
    assert.equal(A.hub.printsRevision, B.hub.printsRevision, 'revision');
    for (const [f, t] of [[T0 - 20 * TF5, T0], [T0 - 5 * TF5, T0 - TF5], [T0, T0 + TF5]] as const) {
      assert.equal(A.hub.printsFrom(f, t), B.hub.printsFrom(f, t), `printsFrom ${f}`);
      assert.equal(A.hub.printsWithin(f, t), B.hub.printsWithin(f, t), `printsWithin ${f}`);
    }
  } finally { Date.now = realNow; }
});

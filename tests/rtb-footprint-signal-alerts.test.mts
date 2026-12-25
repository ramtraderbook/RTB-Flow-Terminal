import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import type { FootprintLoad } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { signalFineStep } from '../src/app/footprint/signal-fine.ts';
import { signalMinOrderUsd } from '../src/app/footprint/signal-settings.ts';
import { DEFAULT_PANEL_SOUNDS, readSounds, type AlertKind } from '../src/app/sound/rules.ts';
import { Alerts, BAR_FRESH_MS, type Player } from '../src/app/sound/alerts.ts';
import { FlowBook } from '../src/app/flow-book.ts';
import { initialState, type AppState } from '../src/app/store.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import { setUnits } from '../src/app/units.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import { Notify } from '../src/app/notify/notify.ts';

const M = 60_000, TF5 = 5 * M, TF15 = 15 * M, SETTLE = 2 * M;
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const flush = async (n = 6): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const bar = (t: number, rows: Row[], minutes = 5): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, minutes });

/** Rows whose buys shrink across the outer 15% of a 21-row, $42 span at a $2 row step. */
function exhaustionRows(): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < 21; i++) {
    const u = (20 - i) / 20;
    const buy = u < 0.03 ? 1 : u < 0.08 ? 5 : u < 0.13 ? 20 : 1;
    out.push([100 + i * 2, buy, i === 0 ? 10 : 0]);
  }
  return out;
}
const usualRows = (): Row[] => [[100, 10, 0], [102, 20, 0]];
const baselines = (t: number, tf = TF5): Array<[number, Bar]> => {
  const out: Array<[number, Bar]> = [];
  for (let k = 1; k <= 30; k++) { const start = t - k * tf; out.push([start, bar(start, usualRows(), tf / M)]); }
  return out;
};

interface FakePrint { t: number; id: string; side: 'buy' | 'sell'; price: number; usd: number; lo?: number; hi?: number }
interface FakePrints {
  items: FakePrint[];
  version: number;
  floor: number;
  asked: number[];
  ensureCalls: number;
  ownRequests: Array<{ from: number; to: number; min: number | undefined }>;
  from: number;
  within: number;
  fromFn?: (from: number, to: number) => number;
}

function makeWorld(opts: {
  bars?: Record<string, Map<number, Bar>>;
  prints?: FakePrint[];
  printsFloor?: number;
  printWindow?: boolean;
  state?: AppState;
  coin?: string;
  panel?: Partial<{ exhaustion: boolean; unusual: boolean; orders: boolean; minOrderUsd: number }>;
  startedAt?: number;
  canRun?: () => boolean;
} = {}) {
  const state = opts.state ?? initialState();
  state.mark.price = 48_000;
  state.timeframe = opts.state?.timeframe ?? '5m';
  state.marketId = 'binance:BTCUSDT:perp';
  state.markets = [{ instrumentId: 'binance:BTCUSDT:perp', venue: 'binance', marketType: 'perpetual' }];
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { ...DEFAULT_PANEL_SOUNDS.footprint, ...opts.panel } } });
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000 };
  const barsByTf: Record<string, Map<number, Bar>> = opts.bars ?? { '5m': new Map(), '15m': new Map() };
  const asked: Array<{ inst: string; tf: string; from: number; to: number; rowStep: number; budget: number }> = [];
  const load: FootprintLoad = async (inst, tf, from, to, rowStep, _cuts, budget): Promise<FootprintResponse> => {
    asked.push({ inst, tf, from, to, rowStep, budget });
    const tfMs = TIMEFRAMES[tf] ?? TF5;
    if (budget === 0) return { step: 1, fine: 0.25, bars: [] };
    const map = barsByTf[tf] ?? new Map();
    const bars: FootprintResponse['bars'] = [];
    for (let t = Math.floor(from / tfMs) * tfMs; t < to; t += tfMs) {
      const b = map.get(t);
      if (b) bars.push({ ...b, rows: b.rows.map(r => [...r] as Row) });
    }
    return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars, from };
  };
  const prints: FakePrints = {
    items: opts.prints ?? [], version: 1, floor: opts.printsFloor ?? 1_500_000, asked: [], ensureCalls: 0, ownRequests: [],
    from: opts.printsFloor ?? 1_500_000, within: opts.printsFloor ?? 1_500_000,
  };
  const book = { items: prints.items, version: prints.version };
  const hub = {
    prints: book,
    source: { prints: async (from: number, to: number, min?: number) => {
      prints.ownRequests.push({ from, to, min });
      return prints.items.filter(p => p.t >= from && p.t < to && p.usd >= (min ?? 0));
    } },
    sourceNow: () => Date.now(),
  };
  let coin = opts.coin ?? 'BTC';
  const fired: FootprintAlertOut[] = [];
  const engine = new FootprintAlerts({
    state: () => state,
    startedAt: opts.startedAt ?? T0,
    coin: () => coin,
    markets: s => s.markets.map(m => m.instrumentId ?? ''),
    load,
    rowStep: st => signalFineStep(TIMEFRAMES[st.timeframe] ?? TF5, 0.25, st.mark.price), // the drawn rows of these tests
    prints: opts.printWindow === false ? null : {
      book: () => book,
      revision: () => prints.version,
      printsFrom: (from, to) => prints.fromFn ? prints.fromFn(from, to) : prints.from,
      printsWithin: () => prints.within,
    },
    ...(opts.printWindow === false ? {} : { hub: hub as never }),
    ...(opts.canRun ? { canRun: opts.canRun } : {}),
    fire: a => fired.push(a),
  });
  return { state, engine, asked, fired, prints, barsByTf, setCoin: (c: string) => { coin = c; } };
}

async function settleTick(w: ReturnType<typeof makeWorld>, now: number): Promise<void> {
  w.engine.tick(now);
  await flush();
  w.engine.tick(now);
  await flush();
}

// ---- Defaults and loading -----------------------------------------------------------------------------------------------------

test('all three footprint alerts are off by default, load nothing and fire nothing', async () => {
  assert.deepEqual(DEFAULT_PANEL_SOUNDS.footprint, { exhaustion: false, unusual: false, orders: false, minOrderUsd: 5_000_000 });
  assert.deepEqual(readSounds({}).panels.footprint, { exhaustion: false, unusual: false, orders: false, minOrderUsd: 5_000_000 });
  const state = initialState();
  state.mark.price = 48_000;
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const w = makeWorld({ bars: { '5m': map, '15m': new Map() }, state });
  state.sounds = readSounds({ on: true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { exhaustion: false, unusual: false, orders: false, minOrderUsd: 5_000_000 } } });
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.asked.length, 0, 'no footprint load while every alert switch is off');
  assert.equal(w.prints.ownRequests.length, 0, 'no prints load either');
  assert.equal(w.fired.length, 0);
});

test('nothing is loaded or fired while the page cannot hear or send the alert', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() }, canRun: () => false });
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.asked.length, 0);
  assert.equal(w.fired.length, 0);
});

// ---- Detection at the close (fully recorded and settled) and once a candle and kind ---------------------------------------

test('exhaustion fires once for a candle that just settled, with price, shrinking figures and no side', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() } });
  const before = T0 + TF5 + SETTLE - 1_000;
  await settleTick(w, before);
  assert.equal(w.fired.length, 0, 'before settlement the candle is not announced');
  const now = T0 + TF5 + SETTLE + 1_000;
  await settleTick(w, now);
  assert.equal(w.fired.length, 1);
  const a = w.fired[0]!;
  assert.equal(a.kind, 'exhaustion');
  assert.equal(a.side, null, 'exhaustion carries no side colour');
  assert.match(a.text, /BTC/); assert.match(a.text, /5m/);
  assert.match(a.text, /high/); assert.match(a.text, /→/);
  assert.match(a.text, /USD/);
  assert.ok(a.key.includes(String(T0)), `key names the candle: ${a.key}`);
  await settleTick(w, now + 1_000);
  assert.equal(w.fired.length, 1, 'never twice for one candle and kind');
});

test('unusual cells fire once for a closed candle whose row stands out against the previous 30 exact candles', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, [[100, 1000, 0], [102, 10, 0]])]]));
  const w = makeWorld({ panel: { unusual: true }, bars: { '5m': map, '15m': new Map() } });
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.fired.length, 1);
  const a = w.fired[0]!;
  assert.equal(a.kind, 'unusual'); assert.equal(a.side, null);
  assert.match(a.text, /Unusual cells|Celdas/);
  assert.match(a.text, /5m/); assert.match(a.text, /threshold/);
  assert.match(a.text, /σ/);
});

test('large orders fire once with the side colour, figures and price; two sides take the side of the row named', async () => {
  const map = new Map<number, Bar>([[T0, bar(T0, [[100, 10, 0], [102, 10, 0]])]]);
  const print: FakePrint = { t: T0 + 10_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 6_000_000 };
  const w = makeWorld({ panel: { orders: true }, bars: { '5m': map, '15m': new Map() }, prints: [print] });
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.fired.length, 1);
  const a = w.fired[0]!;
  assert.equal(a.kind, 'orders'); assert.equal(a.side, 'buy');
  assert.match(a.text, /\$6\.0M|6M/); assert.match(a.text, /bought|compra/);
  assert.equal(w.prints.ownRequests.length, 1, 'the alert asks its own candle window once');
  assert.deepEqual([w.prints.ownRequests[0]!.from, w.prints.ownRequests[0]!.to], [T0, T0 + TF5]);
  // Both sides in different rows: the side of the row the alert names (the larger sum).
  const both = makeWorld({ panel: { orders: true }, bars: { '5m': map, '15m': new Map() }, prints: [print, { ...print, side: 'sell', price: 102, usd: 5_500_000 }] });
  await settleTick(both, T0 + TF5 + SETTLE + 1_000);
  assert.equal(both.fired.length, 1); assert.equal(both.fired[0]!.side, 'buy');
});

test('the alerts read the marks\' own settings (Smallest large order, cap of three) and do not need the footprint shown', async () => {
  const map = new Map<number, Bar>([[T0, bar(T0, [[100, 10, 0]])]]);
  const below = makeWorld({ panel: { orders: true }, bars: { '5m': map, '15m': new Map() }, prints: [{ t: T0 + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 4_800_000 }] });
  below.state.show.footprint = false; below.state.show.stats = false;
  below.state.footprint.signalOrders = false; below.state.footprint.signalExhaustion = false; below.state.footprint.signalUnusual = false;
  await settleTick(below, T0 + TF5 + SETTLE + 1_000);
  assert.equal(below.fired.length, 0, 'below the alert sensitivity (the default $5M)');
  const at = makeWorld({ panel: { orders: true }, bars: { '5m': map, '15m': new Map() }, prints: [{ t: T0 + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 6_000_000 }] });
  at.state.footprint.signalOrders = false; at.state.footprint.signalExhaustion = false; at.state.footprint.signalUnusual = false;
  at.state.show.footprint = false;
  await settleTick(at, T0 + TF5 + SETTLE + 1_000);
  assert.equal(at.fired.length, 1, 'the alert does not need the marks switched on or the footprint shown');
  assert.equal(signalMinOrderUsd(at.state.footprint), 1_500_000);
  const raised = makeWorld({ panel: { orders: true }, bars: { '5m': map, '15m': new Map() }, prints: [{ t: T0 + 1_000, id: 'binance:BTCUSDT:perp', side: 'buy', price: 100, usd: 6_000_000 }] });
  raised.state.footprint.signalMinOrderUsd = 10_000_000;
  await settleTick(raised, T0 + TF5 + SETTLE + 1_000);
  assert.equal(raised.fired.length, 0, 'the mark min size applies to the detector: changing the mark setting changes the alert');
});
// ---- Honesty: incomplete, late trade, reload, sleep, replay ----------------------------------------------------------------

test('an incomplete candle (fewer recorded minutes) never alerts', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows(), 4)]]));
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() } });
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.fired.length, 0);
});

test('a late trade recorded before settlement is counted, not the forming bar of earlier', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, usualRows())]]));
  const w = makeWorld({ panel: { unusual: true }, bars: { '5m': map, '15m': new Map() } });
  // Simulate the bar as it stood while forming being loaded, then a late trade raises one row before settlement.
  map.set(T0, bar(T0, [[100, 1000, 0], [102, 10, 0]]));
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.fired.length, 1, 'the settled answer carries the late trade');
  assert.match(w.fired[0]!.text, /1\.0k|1000|1K|1k/);
});

test('a candle that closed before the page opened never alerts, even before its settlement time', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  // Opened after the candle closed, before it settled.
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() }, startedAt: T0 + TF5 + 10_000 });
  await settleTick(w, T0 + TF5 + SETTLE + 1_000);
  assert.equal(w.fired.length, 0);
});

test('after a sleep or return, candles that settled while away do not alert; the next settled one does', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() } });
  // Woke long after the settle time.
  await settleTick(w, T0 + TF5 + SETTLE + BAR_FRESH_MS + 5_000);
  assert.equal(w.fired.length, 0); assert.equal(w.asked.length, 0, 'a missed candle does not even load');
  const T1 = T0 + TF5;
  map.set(T1, bar(T1, exhaustionRows()));
  await settleTick(w, T1 + TF5 + SETTLE - 1_000); // awake before it settles
  await settleTick(w, T1 + TF5 + SETTLE + 1_000);
  assert.equal(w.fired.length, 1, 'the next settled candle alerts normally');
  assert.ok(w.fired[0]!.key.includes(String(T1)));
});

test('no alert and no load during a replay', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() } });
  const now = T0 + TF5 + SETTLE + 1_000;
  startReplay(T0);
  try { await settleTick(w, now); } finally { stopReplay(); }
  assert.equal(w.fired.length, 0); assert.equal(w.asked.length, 0);
});

// ---- Timeframe, coin, units ------------------------------------------------------------------------------------------------

test('a timeframe switch keeps one alert a candle: coming back does not repeat it, and a new timeframe alerts on its own', async () => {
  const map5 = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const map15 = new Map<number, Bar>();
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map5, '15m': map15 } });
  const now5 = T0 + TF5 + SETTLE + 1_000;
  await settleTick(w, now5);
  assert.equal(w.fired.length, 1);
  // Switch away to 15m, then back to 5m within the same candle's freshness.
  w.state.timeframe = '15m';
  w.engine.tick(now5 + 1_000); await flush();
  w.state.timeframe = '5m';
  await settleTick(w, now5 + 2_000);
  assert.equal(w.fired.length, 1, 'returning to the timeframe does not fire the same candle again');
  // A 15m candle settled later alerts once with its own timeframe (15m active before it settles).
  const t15 = T0 + TF15;
  map15.set(t15 - TF15, bar(t15 - TF15, exhaustionRows(), 15));
  w.state.timeframe = '15m';
  await settleTick(w, t15 + SETTLE - 10_000);
  assert.equal(w.fired.length, 1, 'not settled yet');
  await settleTick(w, t15 + SETTLE + 1_000);
  const last = w.fired.at(-1)!;
  assert.equal(w.fired.length, 2); assert.match(last.text, /15m/);
});

test('a coin change starts a new context; text follows the coin and the units follow the page', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const w = makeWorld({ panel: { exhaustion: true }, bars: { '5m': map, '15m': new Map() }, coin: 'BTC' });
  try {
    setUnits('coin');
    await settleTick(w, T0 + TF5 + SETTLE + 1_000);
    assert.equal(w.fired.length, 1);
    assert.match(w.fired[0]!.text, /BTC/); assert.match(w.fired[0]!.text, /0\.\d+|1\.\d+/);
    // Switch coin before the next candle closes: a later candle on the new coin alerts in its coin.
    w.setCoin('ETH');
    w.engine.tick(T0 + TF5 + SETTLE + 2_000); await flush();
    const T1 = T0 + TF5;
    map.set(T1, bar(T1, exhaustionRows()));
    await settleTick(w, T1 + TF5 + SETTLE - 1_000); // awake before it settles
    await settleTick(w, T1 + TF5 + SETTLE + 1_000);
    assert.equal(w.fired.length, 2);
    assert.match(w.fired[1]!.text, /ETH/);
    // The same entry rewrites in dollars when the page changes units: AlertSize.words.
    assert.equal(typeof w.fired[1]!.size.words, 'function');
    const coinText = w.fired[1]!.size.words('0');
    assert.match(coinText, /ETH/);
    setUnits('usd');
    assert.match(w.fired[1]!.size.words('0'), /USD/);
    assert.equal(Number.isFinite(w.fired[1]!.size.coins), true);
  } finally { setUnits('usd'); }
});

// ---- Existing alerts machinery: sounds, Recent list, Notify switch and one tab --------------------------------------------

class FakePlayer implements Player {
  played: number = 0;
  play(): boolean { this.played++; return true; }
  async unlock(): Promise<void> {}
}
const KIND_OF: Record<FootprintAlertOut['kind'], AlertKind> = { exhaustion: 'footprint-exhaustion', unusual: 'footprint-unusual', orders: 'footprint-orders' };
function alertsRig(map: Map<number, Bar>, wanted: readonly string[], o: { sends?: boolean; sounds?: boolean } = {}) {
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = '5m';
  state.markets = [{ instrumentId: 'binance:BTCUSDT:perp', venue: 'binance', marketType: 'perpetual' }];
  state.footprint = { ...state.footprint, signalMinOrderUsd: 1_500_000 };
  state.sounds = readSounds({ on: o.sounds ?? true, volume: 1, panels: { ...DEFAULT_PANEL_SOUNDS, footprint: { exhaustion: true, unusual: false, orders: false } } });
  const now = T0 + TF5 + SETTLE + 1_000;
  const player = new FakePlayer();
  const alerts = new Alerts({ state }, new FlowBook(), player, () => now);
  const sent: Array<{ panel: string; text: string; key: string }> = [];
  alerts.out = {
    wants: p => wanted.includes(p),
    sends: p => wanted.includes(p) && o.sends !== false,
    deliver: (p, text, key) => { sent.push({ panel: p, text, key }); return { channels: 1, done: Promise.resolve(true) }; },
  };
  const asked: unknown[] = [];
  const load: FootprintLoad = async (_inst, tf, from, to, rowStep, _cuts, budget): Promise<FootprintResponse> => {
    asked.push([from, to, rowStep, budget]);
    const tfMs = TIMEFRAMES[tf] ?? TF5;
    if (budget === 0) return { step: 1, fine: 0.25, bars: [] };
    const bars: FootprintResponse['bars'] = [];
    for (let t = Math.floor(from / tfMs) * tfMs; t < to; t += tfMs) { const b = map.get(t); if (b) bars.push(b); }
    return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars, from };
  };
  const engine = new FootprintAlerts({
    state: () => state, startedAt: T0, coin: () => 'BTC', markets: s => s.markets.map(m => m.instrumentId ?? ''), load,
    fire: a => { alerts.footprintAlert(now, KIND_OF[a.kind], a.side, a.text, a.key, () => a.size); },
  });
  alerts.footprint = engine;
  return { state, alerts, engine, player, sent, now };
}

test('the alert goes through the panel machinery: sound, Recent list, and Notify only when its Panel alerts switch wants it', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const off = alertsRig(map, []);
  await off.engine.tick(off.now); await flush(); await off.engine.tick(off.now); await flush();
  assert.equal(off.player.played, 1, 'sounds');
  assert.equal(off.alerts.log.length, 1);
  assert.equal(off.alerts.log[0]!.panel, 'footprint');
  assert.equal(off.alerts.log[0]!.kind, 'footprint-exhaustion');
  assert.equal(off.alerts.log[0]!.side, null);
  assert.deepEqual(off.sent, [], 'Notify Panel alerts off / not wanted: no message');
  const on = alertsRig(map, ['footprint'], { sounds: false });
  await on.engine.tick(on.now); await flush(); await on.engine.tick(on.now); await flush();
  assert.equal(on.player.played, 0, 'Sounds off');
  assert.equal(on.sent.length, 1, 'Notify sends it when its Panel alerts switch wants footprint');
  assert.equal(on.sent[0]!.panel, 'footprint');
  assert.equal(on.alerts.log.length, 1, 'still listed');
});

test('one tab sends: a tab without the coin role hears it locally but sends nothing', async () => {
  const map = new Map<number, Bar>(baselines(T0).concat([[T0, bar(T0, exhaustionRows())]]));
  const other = alertsRig(map, ['footprint'], { sends: false, sounds: true });
  await other.engine.tick(other.now); await flush(); await other.engine.tick(other.now); await flush();
  assert.equal(other.player.played, 1, 'its own speaker');
  assert.equal(other.alerts.log.length, 1);
  assert.deepEqual(other.sent, [], 'another tab holds the sending role');
});

test("Notify wants footprint alerts only with Panel alerts on, and only the tab holding the coin's role sends", () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'Notification');
  class FakeNotification { static permission = 'granted'; }
  Object.defineProperty(globalThis, 'Notification', { value: FakeNotification, configurable: true, writable: true });
  try {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); }, clear: () => { map.clear(); }, key: () => null, length: 0 };
    const notify = new Notify('BTC', () => 48_000, storage);
    notify.set({ on: true, desktop: true, send: { bells: true, scripts: false, panels: false } });
    assert.equal(notify.wants('footprint'), false, 'Panel alerts off: not wanted');
    assert.equal(notify.sends('footprint'), false);
    notify.set({ send: { bells: true, scripts: false, panels: true } });
    assert.equal(notify.wants('footprint'), true);
    assert.equal(notify.sends('footprint'), true);
    notify.sender.holder = false;
    assert.equal(notify.wants('footprint'), true);
    assert.equal(notify.sends('footprint'), false, 'another tab holds the role');
  } finally {
    if (desc) Object.defineProperty(globalThis, 'Notification', desc); else delete (globalThis as { Notification?: unknown }).Notification;
  }
});

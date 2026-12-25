// RTB: an outage must stay bounded and end soon after the server is back; a wide map keeps its exhaustion marks.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { footprintAlertsTick } from '../src/app/footprint/signal-tick.ts';
import { SignalHost } from '../src/app/footprint/signal-host.ts';
import { FootprintData, type FootprintLoad } from '../src/app/panes/footprint.ts';
import { initialState } from '../src/app/store.ts';

const M = 60_000, T = 1_800_000_000_000, ID = 'binance:BTCUSDT';
const micro = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('ten minutes of a hanging server: few requests out, and alerts again within a minute and a half of its return', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  const real = Object.getOwnPropertyDescriptor(globalThis, 'performance')!, log = console.error;
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => Date.now() } }); console.error = () => {};
  try {
    const state = initialState(); state.timeframe = '1m'; state.mark.price = 48_000;
    state.sounds.panels.footprint = { ...state.sounds.panels.footprint, orders: true };
    let hang = false, out = 0, most = 0;
    const answer = <R,>(signal: AbortSignal | undefined, make: () => R): Promise<R> => new Promise((ok, bad) => {
      most = Math.max(most, ++out); let done = false;
      const end = (f: () => void): void => { if (!done) { done = true; out--; f(); } };
      signal?.addEventListener('abort', () => end(() => bad(new Error('aborted'))));
      if (!hang) setTimeout(() => end(() => ok(make())), 400);
    });
    const load: FootprintLoad = (_i, _tf, from, to, step, _c, _b, _v, _s, _p, signal) => answer(signal, () => ({ from, step, fine: 1,
      bars: Array.from({ length: (to - from) / M }, (_, i) => ({ t: from + i * M, minutes: 1, rows: [[48_000, 6e6, 0]], buyUsd: 6e6, sellUsd: 0 })) }));
    const book = { items: [], version: 1 }, fired: FootprintAlertOut[] = [];
    const source = { prints: (from: number, _to: number, _min?: number, signal?: AbortSignal) => answer(signal, () => [{ id: ID, t: from + 1, side: 'buy', price: 48_000, usd: 6e6 }]) };
    const host = { footprint: new FootprintAlerts({ state: () => state, markets: () => [ID], startedAt: T, coin: () => 'BTC', rowStep: () => 10, load, sourceNow: () => Date.now(),
      hub: { prints: book, source, sourceNow: () => Date.now() } as never, prints: { book: () => book, revision: () => 1, printsFrom: () => 0, printsWithin: () => 0 } as never, fire: x => fired.push(x) }) };
    const seconds = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) { t.mock.timers.tick(500); await micro(); t.mock.timers.tick(500); await micro(); footprintAlertsTick(host, Date.now()); await micro(); } };
    await seconds(600); assert.ok(fired.length >= 6);
    most = 0; hang = true; await seconds(600); assert.ok(most <= 3, `${most} requests out at once`);
    hang = false; const n = fired.length; await seconds(90);
    assert.ok(fired.length > n, 'no alert in the 90 s after the server came back');
  } finally { Object.defineProperty(globalThis, 'performance', real); console.error = log; }
});

test('a wide map: 125 candles of 22 px still load the fine rows their exhaustion marks need', () => {
  const state = initialState(); state.mark.price = 48_000; state.footprint = { ...state.footprint, signalExhaustion: true };
  const host = new SignalHost(), data = new FootprintData(); data.step = 32; data.fine = 0.25;
  let asked = 0; const load: FootprintLoad = () => { asked++; return new Promise(() => {}); };
  host.ensureFine({ data, state, view: { t0: T, t1: T + 125 * 5 * M, p0: 47_000, p1: 49_000 }, drawn: true, markets: [ID], tf: '5m', tfMs: 5 * M, load, onLoad: () => {}, sourceNow: T + 125 * 5 * M,
    lod: { barAlpha: 0.14, sellBuyAlpha: 0 }, rowPx: 22 }); // the level of detail measured on a 2,758 px map
  host.clearFine();
  assert.equal(asked, 1);
});

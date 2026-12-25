// RTB: order alerts when the map's row step arrives late, when a print request hangs, and when the timeframe changes meanwhile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { publishSignalRowStep, signalRowStep } from '../src/app/footprint/signal-row-step.ts';
import { Hub, TIMEFRAMES } from '../src/app/hub.ts';
import { setLanguage, tn, type Pack } from '../src/app/i18n.ts';
import type { FootprintResponse } from '../src/app/source.ts';
import type { Print } from '../src/app/prints.ts';
import { initialState, Store, type CandleRow } from '../src/app/store.ts';

const M = 60_000, F = 5 * M, T = 1_800_000_000_000, S = T + F + 2 * M, ID = 'binance:BTCUSDT:perp';
(globalThis as { Worker?: unknown }).Worker = class { postMessage(): void {} };
const turn = async (n = 8): Promise<void> => { for (let i = 0; i < n; i++) await new Promise<void>(r => setImmediate(r)); };
async function at(now: number, run: (set: (n: number) => void) => Promise<void>): Promise<void> {
  const real = Date.now; let n = now; Date.now = () => n;
  try { await run(v => { n = v; }); } finally { Date.now = real; }
}
const order = (t: number): Print => ({ id: ID, t, side: 'buy', price: 48_003, usd: 6e6 });

/** Order alerts as main.ts wires them (the row step is the module's own), bubbles off, footprint hidden; `hold` keeps the row answers back. */
function rig(prints: (from: number, to: number) => Promise<Print[]>, startedAt = T) {
  const state = initialState(), fired: FootprintAlertOut[] = [], steps: number[] = [], held: (() => void)[] = [];
  state.timeframe = '5m'; state.mark.price = 48_000; state.show.bubbles = false; state.show.footprint = false;
  state.candles = Array.from({ length: 110 }, (_, i) => [T - (110 - i) * F, 48_000, 48_200, 47_800, 48_000, 1] as CandleRow);
  state.sounds.panels.footprint = { ...state.sounds.panels.footprint, orders: true };
  const hub = new Hub(new Store(initialState()), { prints } as never), ctl = { hold: false, markets: [ID] };
  const engine = new FootprintAlerts({
    state: () => state, markets: () => ctl.markets, startedAt, coin: () => 'BTC', sourceNow: () => Date.now(), hub,
    load: async (_inst, tf, from, to, step, _cuts, budget): Promise<FootprintResponse> => {
      const ms = TIMEFRAMES[tf]!, bars: FootprintResponse['bars'] = [];
      if (budget) { steps.push(step); for (let t = Math.floor(from / ms) * ms; t < to; t += ms) bars.push({ t, rows: [[48_000, 8e6, 0]], buyUsd: 8e6, sellUsd: 0, minutes: ms / M }); }
      if (ctl.hold) await new Promise<void>(r => held.push(r));
      return { from, step, fine: 0.25, bars };
    },
    prints: { book: () => hub.prints, revision: () => hub.printsRevision, printsFrom: (a, b) => hub.printsFrom(a, b), printsWithin: (a, b) => hub.printsWithin(a, b) },
    fire: a => fired.push(a),
  });
  return { state, fired, steps, held, ctl, tick: async () => { for (let i = 0; i < 4; i++) { engine.tick(Date.now()); await turn(); } } };
}
const never = (): Promise<Print[]> => new Promise(() => {});

test('the map never draws: one alert at a step of its own', () => at(S - 5000, async set => {
  const r = rig(async () => [order(T + M)]);
  assert.equal(signalRowStep(r.state), 0);
  await r.tick(); for (let i = 1; i < 32; i++) { set(S + i * 1000); await r.tick(); }
  assert.equal(r.fired.length, 1); assert.ok(r.steps.every(x => x > 0));
}));

test('a request that hangs: asked again after 60 s, the alert comes before the pending bound, the late answer adds none', () => at(S - 5000, async set => {
  const out: ((rows: Print[]) => void)[] = [], r = rig(() => out.length ? (out.push(() => {}), Promise.resolve([order(T + M)])) : new Promise(ok => out.push(ok)));
  await r.tick();
  for (let i = 1; i < 60; i++) { set(S + i * 1000); await r.tick(); }
  assert.equal(r.fired.length, 0); assert.equal(out.length, 1);
  set(S + 61_000); await r.tick(); // timeout detected: abort and back off
  set(S + 67_000); await r.tick(); await r.tick();
  assert.equal(r.fired.length, 1); assert.equal(out.length, 2);
  out[0]!([order(T + 2 * M), order(T + 3 * M)]); await turn(); set(S + 68_000); await r.tick();
  assert.equal(r.fired.length, 1); assert.match(r.fired[0]!.text, /bought 1 order,/);
}));

test('the timeframe changes while a request hangs: the new one\'s next candle still alerts once, the old one never', () => at(S - 5000, async set => {
  let old: ((rows: Print[]) => void) | null = null;
  const r = rig((from, to) => to - from === F ? new Promise(ok => { old = ok; }) : Promise.resolve([order(from + 1000)]));
  await r.tick(); set(S + 1000); await r.tick(); assert.ok(old);
  r.state.timeframe = '1m'; set(S + 2000); await r.tick();
  for (let k = 0; k < 90; k += 5) { set(S + 3000 + k * 1000); await r.tick(); }
  (old as unknown as (rows: Print[]) => void)([order(T + M)]); await turn(); await r.tick();
  assert.equal(r.fired.length, 1); assert.match(r.fired[0]!.text, /1m/);
}));

test('a request refused at 19 s frees the loader at once', () => at(S - 5000, async set => {
  let no: ((e: Error) => void) | null = null;
  const r = rig(() => no ? Promise.resolve([order(T + M)]) : new Promise((_ok, bad) => { no = bad; }));
  await r.tick(); set(S + 1000); await r.tick(); set(S + 19_000); (no as unknown as (e: Error) => void)(new Error('x')); await turn(); await r.tick();
  assert.equal(r.fired.length, 1);
}));

test('a source that never answers: two requests a candle, no alert', () => at(S - 5000, async set => {
  let n = 0; const r = rig(() => { n++; return never(); });
  await r.tick(); for (let i = 1; i < 130; i++) { set(S + i * 1000); await r.tick(); }
  assert.equal(n, 2); assert.equal(r.fired.length, 0);
}));

test('order counts in Russian, Ukrainian and Spanish', () => {
  const key = 'bought {n} orders, {sum} total, largest {largest}';
  const want: Record<string, [number, string][]> = {
    ru: [[1, 'ордер'], [2, 'ордера'], [4, 'ордера'], [5, 'ордеров'], [11, 'ордеров'], [12, 'ордеров'], [21, 'ордер'], [22, 'ордера'], [111, 'ордеров'], [5000, 'ордеров']],
    uk: [[1, 'ордер'], [2, 'ордери'], [4, 'ордери'], [5, 'ордерів'], [11, 'ордерів'], [12, 'ордерів'], [21, 'ордер'], [22, 'ордери'], [111, 'ордерів'], [5000, 'ордерів']],
    es: [[1, 'orden'], [2, 'órdenes'], [21, 'órdenes'], [5000, 'órdenes']],
  };
  try {
    for (const [code, list] of Object.entries(want)) {
      setLanguage(code as never, JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Pack);
      for (const [n, word] of list) for (const side of ['bought', 'sold']) {
        const text = tn(n, key.replace('orders', 'order').replace('bought', side), key.replace('bought', side), { sum: 'a', largest: 'b' });
        assert.ok(text.includes(` ${n} ${word},`), `${code} ${n}: ${text}`);
      }
    }
  } finally { setLanguage('en'); }
});

test('a candle closed before the page opened never alerts, even when the market list grows after the first tick', () => at(T + F + 31_000, async set => {
  const r = rig(async () => [order(T + M)], T + F + 30_000);
  await r.tick(); r.ctl.markets = [ID, 'bybit:BTCUSDT']; set(T + F + 33_000); await r.tick();
  set(S + 1000); await r.tick();
  assert.equal(r.fired.length, 0);
}));

// Publishes the module's step: kept last.
test('the map\'s step arrives between the settlement and the judging: judged once, on the map\'s rows, and a late answer at the old step adds none', () => at(S - 5000, async set => {
  const r = rig(async () => [order(T + M)]);
  let shown = 0;
  await r.tick(); r.ctl.hold = true; set(S + 1000); await r.tick();
  assert.equal(r.fired.length, 0); const own = r.steps[0]!; assert.ok(own > 0 && own !== 40);
  shown = 40; r.state.show.footprint = true;
  publishSignalRowStep({ view: { t0: T, t1: T + F, p0: 1, p1: 2, yOf: () => 0 }, plotW: 300, plotH: 600, footprintData: { holds: () => shown > 0, get step() { return shown; }, fine: 0.25 }, footprintMarkets: () => [ID], candlesDrawn: () => r.state.candles } as never);
  assert.equal(signalRowStep(r.state), 40);
  r.ctl.hold = false; set(S + 2000); await r.tick();
  assert.equal(r.fired.length, 1); assert.equal(r.steps.at(-1), 40); assert.match(r.fired[0]!.text, /48,020/);
  for (const f of r.held) f(); await turn(); set(S + 3000); await r.tick(); shown = 80; set(S + 4000); await r.tick();
  assert.equal(r.fired.length, 1);
}));

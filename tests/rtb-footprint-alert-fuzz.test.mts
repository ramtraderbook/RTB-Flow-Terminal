// Independent model: a candle MUST alert when it settles between two ticks at most 90 s apart, in one unbroken context that lasts 125 s more,
// and closed after the page opened; it MAY when the context broke soon after; nothing else may alert, and nothing twice.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { Alerts } from '../src/app/sound/alerts.ts';
import { FlowBook } from '../src/app/flow-book.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import { initialState } from '../src/app/store.ts';

const M = 60_000, T = 1_800_000_000_000, A = 'binance:BTCUSDT', B = 'bybit:BTCUSDT';
const micro = async (n = 12): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const nameOf = ({ key }: FootprintAlertOut): string => key;
function world(t: any, tf: string, latency: () => number, opened: number) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: opened });
  const real = Object.getOwnPropertyDescriptor(globalThis, 'performance')!;
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => Date.now() } });
  const state = initialState(); state.timeframe = tf; state.mark.price = 48_000; state.sounds.on = true;
  state.sounds.panels.footprint = { ...state.sounds.panels.footprint, orders: true, exhaustion: true, unusual: true };
  const ctl = { markets: [A], coin: 'BTC' }, fired: FootprintAlertOut[] = [];
  let due = 0;
  const answer = <R,>(make: () => R): Promise<R> => new Promise<R>(ok => { due++; setTimeout(() => { due--; ok(make()); }, latency()); });
  const rowsOf = (step: number) => Array.from({ length: 20 }, (_, i) => [48_000 + i * step, i === 17 ? 3e6 : i === 18 ? 1e6 : i === 19 ? 2e5 : 1e4, 1e4]);
  const load = (_i: string, f: string, from: number, to: number, step: number, _c: unknown, budget?: number) =>
    answer(() => { const ms = TIMEFRAMES[f]!, bars = []; for (let x = Math.ceil(from / ms) * ms; budget && x < to; x += ms) bars.push({ t: x, minutes: ms / M, rows: rowsOf(step), buyUsd: 1, sellUsd: 1 }); return { from, step, fine: 1, bars }; });
  const book = { items: [], version: 1 };
  const source = { prints: (from: number) => answer(() => ctl.markets.map(id => ({ id, t: from + 1, side: 'buy', price: 48_005, usd: 6e6 }))) };
  const host = new Alerts({ state }, new FlowBook(), { play: () => true } as never);
  host.footprint = new FootprintAlerts({ state: () => state, markets: () => ctl.markets, startedAt: opened, coin: () => ctl.coin, rowStep: () => 1, load: load as never, sourceNow: () => Date.now(),
    hub: { prints: book, source, sourceNow: () => Date.now() } as never, prints: { book: () => book, revision: () => 1, printsFrom: () => 0, printsWithin: () => 0 } as never, fire: x => fired.push(x) });
  return { state, ctl, fired,
    async run(to: number) { while (Date.now() < to) { t.mock.timers.tick(Math.min(to - Date.now(), due > 0 ? 500 : 1e12)); await micro(); } },
    async tick() { host.tick(Date.now()); await micro(); }, end() { Object.defineProperty(globalThis, 'performance', real); t.mock.timers.reset(); } };
}
const rng = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; };
const SWITCH = ['timeframe', 'market', 'coin', 'replay', 'alert off'] as const;

for (const pace of ['1-89s', '60s', '1s', 'mixed'] as const) for (const tf of ['1m', '5m', '15m', '1h'] as const) test(`alerts at ${pace} on ${tf}`, async (t: any) => {
  const total = { must: 0, missed: 0, dup: 0, wrong: 0, gaps: {} as Record<string, number>, switches: {} as Record<string, number> }, log = console.error; console.error = () => {};
  for (let seed = 1; seed <= 3; seed++) {
    const r = rng(seed * 7919 + tf.length), ms = TIMEFRAMES[tf]!, opened = T + Math.floor(r() * 5 * M);
    const w = world(t, tf, () => 50 + r() * 12_000, opened);
    const may = new Set<string>(), settled: { at: number; id: string }[] = [], spans: { from: number; to: number }[] = [];
    let prev: number | null = null, normal = false;
    const steps = pace === '1s' ? (tf === '1h' ? 9000 : 4000) : 700;
    for (let i = 0; i < steps; i++) {
      if (r() < 0.02) normal = !normal;
      let gap = pace === '60s' ? 60_000 : pace === '1s' || (pace === 'mixed' && normal) ? 1000 : 1000 + Math.floor(r() * 88_000);
      if (r() < (pace === '1s' ? 0.001 : 0.012)) { gap = [91_000, 10 * M, 120 * M][Math.floor(r() * 3)]!; const g = gap === 91_000 ? '91s' : gap === 10 * M ? '10m' : '2h'; total.gaps[g] = (total.gaps[g] ?? 0) + 1; }
      const at = Date.now() + gap; let brk = false, back = 0;
      if (r() < (pace === '1s' ? 0.0015 : 0.015)) { // another context is looked at once, then the first one is back at the next tick
        brk = true; const k = SWITCH[Math.floor(r() * 5)]!, foot = w.state.sounds.panels.footprint; total.switches[k] = (total.switches[k] ?? 0) + 1;
        await w.run(Date.now() + Math.min(gap, 1000));
        if (k === 'timeframe') w.state.timeframe = tf === '5m' ? '15m' : '5m'; else if (k === 'market') w.ctl.markets = [A, B]; else if (k === 'coin') w.ctl.coin = 'ETH';
        else if (k === 'replay') startReplay(T); else w.state.sounds.panels.footprint = { ...foot, orders: false, exhaustion: false, unusual: false };
        await w.tick(); if (k === 'replay') stopReplay();
        w.state.timeframe = tf; w.ctl.markets = [A]; w.ctl.coin = 'BTC'; w.state.sounds.panels.footprint = foot; back = Date.now();
      }
      await w.run(at); await w.tick();
      const alive = prev !== null && !brk && gap <= 90_000;
      if (alive) for (let S = Math.floor((prev! - 2 * M) / ms) * ms + ms + 2 * M; S <= at; S += ms) if (S > prev! && S - 2 * M > opened) settled.push({ at: S, id: `BTC|${A}|${tf}|{k}|${S - 2 * M - ms}` });
      if (alive) spans[spans.length - 1]!.to = at; else spans.push({ from: at, to: at });
      if (brk && gap <= 90_000) for (let S = Math.floor((back - 2 * M) / ms) * ms + ms + 2 * M; S <= at; S += ms) if (S > back) for (const k of ['orders', 'exhaustion']) may.add(`BTC|${A}|${tf}|${k}|${S - 2 * M - ms}`);
      prev = at;
    }
    await w.run(Date.now() + 30_000);
    const seen = new Map<string, number>(), allowed = new Set<string>(may);
    for (const x of w.fired) if (x.kind !== 'unusual' && nameOf(x).startsWith(`BTC|${A}|${tf}|`)) seen.set(nameOf(x), (seen.get(nameOf(x)) ?? 0) + 1);
    for (const n of seen.values()) if (n > 1) total.dup++;
    for (const x of settled) for (const k of ['orders', 'exhaustion']) { const id = x.id.replace('{k}', k), span = spans.find(p => x.at > p.from && x.at <= p.to)!; allowed.add(id); if (span.to >= x.at + 125_000) { total.must++; if (!seen.has(id)) total.missed++; } }
    for (const id of seen.keys()) if (!allowed.has(id)) { const S = Number(id.split('|').at(-1)) + ms + 2 * M; if (!spans.some(p => p.from === S)) { total.wrong++; } }
    w.end();
  }
  console.error = log;
  assert.equal(total.missed + total.dup + total.wrong, 0, JSON.stringify(total));
});

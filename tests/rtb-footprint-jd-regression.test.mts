import assert from 'node:assert/strict';
import test from 'node:test';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { Alerts } from '../src/app/sound/alerts.ts';
import { readSounds } from '../src/app/sound/rules.ts';
import { FlowBook } from '../src/app/flow-book.ts';
import { getPrintsOf } from '../src/app/net.ts';
import { initialState } from '../src/app/store.ts';
import type { Print } from '../src/app/prints.ts';

const M = 60_000, E = 1_800_000_000_000, ID = 'binance:BTCUSDT';
const flush = () => new Promise<void>(r => setImmediate(r));

function rig(tf = '1m', ms = M, printsOf?: typeof getPrintsOf) {
  const state = initialState();
  state.timeframe = tf;
  state.mark.price = 48_000;
  state.sounds.panels.footprint = { ...state.sounds.panels.footprint, orders: true };
  let now = E - 3 * ms;
  const fired: FootprintAlertOut[] = [], book = { items: [] as Print[], version: 1 };
  const source = {
    printsOf,
    prints: async (from: number): Promise<Print[]> =>
      [{ id: ID, t: from + 1, side: 'buy', price: 48_000, usd: 6e6 }],
  };
  const footprint = new FootprintAlerts({
    state: () => state, markets: () => [ID], startedAt: now, coin: () => 'BTC', rowStep: () => 10,
    sourceNow: () => now, hub: { prints: book, source, sourceNow: () => now } as never,
    prints: { book: () => book, revision: () => 1, printsFrom: () => 25_000, printsWithin: () => 25_000 },
    load: async (_ids, _tf, from, to, step) => ({
      from, step, fine: 1,
      bars: Array.from({ length: (to - from) / ms }, (_, i) => ({
        t: from + i * ms, minutes: ms / M, rows: [[48_000, 6e6, 0]], buyUsd: 6e6, sellUsd: 0,
      })),
    }),
    fire: a => fired.push(a),
  });
  const host = new Alerts({ state }, new FlowBook(), { play: () => true } as never);
  host.footprint = footprint;
  return { fired, source, async tick(at: number) { now = at; host.tick(at); await flush(); } };
}

const start = (a: FootprintAlertOut) => Number(a.key.split('|').at(-1));

test('B104: a throttled 89-second look must not skip the first of two 1m settlements', async () => {
  const r = rig();
  await r.tick(E + 119_000);
  await r.tick(E + 208_000);
  assert.deepEqual(r.fired.map(start).filter(t => t >= E - M), [E - M, E]);
});

test('A104: older HTTP server caps everyone before filtering; cut cannot disappear', async (t) => {
  const asks: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    asks.push(new URL(path, 'http://fixture.invalid'));
    return Response.json({
      prints: Array.from({ length: 5000 }, (_, i) => [E + i, 'bybit:BTCUSDT', 'buy', 48_000, 7e6]),
    });
  });
  const r = rig('1m', M, getPrintsOf);
  await r.tick(E + 179_000);
  for (const t of [180_000, 181_000, 182_000]) await r.tick(E + t);
  assert.ok(asks.some(u => u.searchParams.get('inst') === ID));
  assert.ok(r.fired.some(a => a.text.includes('cut at 5,000 orders')), JSON.stringify(r.fired));
});

test('B104: a print response arriving just after bars is still judged at an exact 60s cadence', async () => {
  const r = rig();
  const held: (() => void)[] = [], immediate = r.source.prints;
  r.source.prints = (from: number) => new Promise(resolve => held.push(() => { void immediate(from).then(resolve); }));
  await r.tick(E + 179_000);
  while (held.length) { held.shift()!(); await flush(); }
  await r.tick(E + 239_000);
  assert.equal(held.length, 1);
  held.shift()!(); await flush();
  await r.tick(E + 299_000);
  assert.ok(r.fired.map(start).includes(E), 'settled at E+180s, prints were ready before the next tick');
});

test('B108: a footprint alert does not take the last sound slot ahead of a closing Bar stats alert', () => {
  const state = initialState();
  state.timeframe = '1m';
  state.sounds = readSounds({ on: true, volume: 1, panels: { bars: { delta: true, usd: 3e6 } } });
  state.markets = [{ instrumentId: ID, venue: 'binance', marketType: 'perpetual' }];
  state.candles = [[E - M, 1, 1, 1, 1, 1], [E, 1, 1, 1, 1, 1]];
  const flow = new FlowBook();
  for (let i = 0; i < 60; i++) flow.apply([[ID, E + i * 1000, 100_000, 10_000]]);
  const alerts = new Alerts({ state }, flow, { play: () => true } as never);
  alerts.tick(E + M - 1000);
  for (let i = 0; i < 3; i++) alerts.footprintAlert(E + M - 1000, 'footprint-orders', 'buy', 'earlier order', `earlier-${i}`);
  alerts.footprint = { tick: now => { alerts.footprintAlert(now, 'footprint-orders', 'buy', 'next order', 'next'); } };
  state.candles.push([E + M, 1, 1, 1, 1, 1]);
  alerts.tick(E + M + 1000);
  assert.ok(alerts.log.some(a => a.kind === 'bar-delta'), alerts.log.map(a => a.text).join('; '));
});

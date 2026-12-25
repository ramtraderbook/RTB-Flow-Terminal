// RTB: wherever the footprint draws its marks (a candle wider than 12 px), exhaustion has its fine rows, on any width of map.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SignalHost } from '../src/app/footprint/signal-host.ts';
import { FootprintData, type FootprintLoad } from '../src/app/panes/footprint.ts';
import { initialState } from '../src/app/store.ts';

const M = 60_000, T = 1_800_000_000_000, ID = 'binance:BTCUSDT';
for (const [plotW, slot] of [[1205, 15], [1750, 15], [2758, 22], [2758, 17], [2758, 15]] as const) test(`${slot} px candles on a ${plotW} px map load their fine rows`, () => {
  const state = initialState(); state.mark.price = 48_000; state.footprint = { ...state.footprint, signalExhaustion: true };
  const host = new SignalHost(), data = new FootprintData(), span = Math.round(plotW / slot) * 5 * M; data.step = 32; data.fine = 0.25;
  let asked = 0; const load: FootprintLoad = () => { asked++; return new Promise(() => {}); };
  host.ensureFine({ data, state, view: { t0: T, t1: T + span, p0: 47_000, p1: 49_000 }, drawn: true, markets: [ID], tf: '5m', tfMs: 5 * M, load, onLoad: () => {}, sourceNow: T + span, lod: { barAlpha: 0.05, sellBuyAlpha: 0 }, rowPx: 22, plotW });
  host.clearFine();
  assert.equal(asked, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { chartRowStep } from '../src/app/footprint/signal-row-step.ts';
import { initialState } from '../src/app/store.ts';

test('the map gives the alerts a row step with the footprint hidden, and the drawn rows while shown', () => {
  const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
  const state = initialState(); state.mark.price = 48_000;
  const ask = { state, fine: 0, rowPx: () => 2, level: () => 3, view: { t0: T0 - 3_600_000, t1: T0, p0: 47_000, p1: 49_000 }, tfMs: 300_000, plotW: 800, plotH: 600, coin: 'BTC' };
  state.show.footprint = false;
  assert.equal(chartRowStep({ ...ask, drawnStep: 40 }), 2, 'hidden: the rows it would draw at this zoom (fine $0.25, level 3)');
  state.show.footprint = true;
  assert.equal(chartRowStep({ ...ask, drawnStep: 40 }), 40, 'shown: the rows drawn');
  assert.equal(chartRowStep({ ...ask, plotH: 0, drawnStep: 0 }), 0, 'no plot yet: no rows to judge');
});

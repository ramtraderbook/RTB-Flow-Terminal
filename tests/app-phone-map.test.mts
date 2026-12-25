// A phone's map at its own size (Karl, 2026-12-23): fewer candles, smaller circles and no lines over the price, and a computer's map as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FIT_CANDLES, circleLimit, circleScale, fitCandles, hollowFits, traceFits } from '../src/app/phone-map.ts';
import { PROFILE_STRIP_W, PROFILE_W, gutter, gutterAt, leftGutter, profileColumnW, setCompactGutters } from '../src/app/panes/heat-pane.ts';
import { STARTER_ID, starterScripts } from '../src/app/script/starter.ts';
import type { AppState } from '../src/app/store.ts';
import { asPhone } from './as-phone.mts';

test('a phone\'s map is framed on as many candles as have a body to read, a computer\'s on 110', () => {
  assert.equal(fitCandles(297, true), 54); // a 412 px phone's plot on BTC
  assert.equal(fitCandles(240, true), 48, 'never fewer than two days of hourly candles');
  for (const w of [250, 297, 420, 600]) assert.ok(w / fitCandles(w, true) >= 5, `${w} px`);
  assert.equal(fitCandles(700, true), FIT_CANDLES, 'a tablet held upright has the room');
  assert.equal(fitCandles(0, true), FIT_CANDLES, 'not laid out yet: the read before the first frame is a computer\'s');
  for (const w of [0, 250, 297, 900]) assert.equal(fitCandles(w, false), FIT_CANDLES);
});

test('the trades\' circles are half as wide on a phone and fewer, and on a computer what they were', () => {
  assert.equal(circleScale(297, true), 0.5); assert.equal(circleScale(620, true), 1); assert.equal(circleScale(297, false), 1);
  assert.equal(circleLimit(297, true), 19); assert.equal(circleLimit(200, true), 16);
  for (const w of [200, 400, 900, 5000]) assert.equal(circleLimit(w, false), Math.max(40, Math.min(400, Math.round(w / 9))), `${w} px`);
  assert.equal(circleLimit(900, true), circleLimit(900, false), 'a wide tablet as a computer');
});

test('an outline and the seconds\' line give way only where a phone\'s candles are too narrow for them', () => {
  assert.equal(hollowFits(4, true), false); assert.equal(hollowFits(5, true), true); assert.equal(hollowFits(1, false), true);
  assert.equal(traceFits(5.5, true), false); assert.equal(traceFits(10, true), true); assert.equal(traceFits(2, false), true);
});

test('the book is a stripe beside a phone\'s map on every coin, and the width asked before a layout says the same', () => {
  const other = { show: { traded: false, profile: true }, traded: { placements: { version: 1, instances: [] } }, liqLevels: { on: false, column: true } } as unknown as AppState;
  const agree = (paneW: number): void => { setCompactGutters(paneW < 520, paneW); assert.equal(gutterAt(paneW, other), gutter(other) + leftGutter(other), `${paneW} px`); };
  try {
    asPhone(() => { agree(412); assert.equal(profileColumnW(other), PROFILE_STRIP_W); agree(360); });
    asPhone(() => { agree(820); assert.equal(profileColumnW(other), PROFILE_W, 'a tablet has the room for the column'); }, 820, 1180);
    agree(412); assert.equal(profileColumnW(other), PROFILE_W, 'a computer\'s narrow map keeps its column on a coin without levels');
  } finally { setCompactGutters(false, 2000); }
});

test('a phone that never kept a script starts without the VWAP, a computer with it', () => {
  const on = (): string[] => starterScripts().filter(s => s.on).map(s => s.id);
  assert.deepEqual(on(), [STARTER_ID]);
  asPhone(() => { assert.deepEqual(on(), []); assert.equal(starterScripts()[0]!.id, STARTER_ID, 'still first in the list, one switch away'); });
});

test('a phone names a candle\'s four prices while a finger rests on one: the newest\'s close is the price line\'s', () => {
  assert.match(fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'), /detail = isPhone\(\) && !hovered \? '' : `O /);
});

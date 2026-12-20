import assert from 'node:assert/strict';
import test from 'node:test';

import { CandleSwitch, STAND_MS, type Drawn, type SwitchNote } from '../src/app/candle-switch.ts';

const H = 3_600_000, D = 24 * H;
/** A switch with a clock of its own: `wait` lets time pass. */
function rig() {
  const bar: Drawn[] = [], notes: SwitchNote[] = [];
  let now = 0, timers: { at: number; run: () => void }[] = [];
  const s = new CandleSwitch(d => bar.push(d), n => notes.push(n), (run, ms) => { const timer = { at: now + ms, run }; timers.push(timer); return () => { timers = timers.filter(x => x !== timer); }; });
  const wait = (ms: number): void => { now += ms; const due = timers.filter(x => x.at <= now); timers = timers.filter(x => x.at > now); for (const x of due) x.run(); };
  return { bar, notes, wait, drewAs: (ms: number, tf = H, place = 'btc', line = false) => s.drewAs(tf, place, { ms, line }) };
}

test('a zoom out to longer candles lights them in the top bar at once and says so once they have stood', () => {
  const r = rig();
  r.drewAs(H); r.wait(1000);
  assert.deepEqual(r.notes, [], 'the first picture says nothing');
  r.drewAs(4 * H);
  assert.deepEqual(r.bar.at(-1), { ms: 4 * H, line: false }, 'the bar goes with the picture');
  assert.equal(r.notes.length, 0);
  // Every frame of the same zoom: no new wait.
  r.wait(STAND_MS / 2); r.drewAs(4 * H); r.wait(STAND_MS / 2);
  assert.deepEqual(r.notes, [{ kind: 'longer', ms: 4 * H }]);
  assert.equal(r.bar.length, 2, 'told of changes alone, never of frames');
  r.drewAs(D); r.wait(STAND_MS);
  assert.deepEqual(r.notes.at(-1), { kind: 'longer', ms: D });
  r.drewAs(4 * H); r.wait(STAND_MS);
  assert.deepEqual(r.notes.at(-1), { kind: 'shorter', ms: 4 * H });
  r.drewAs(H); r.wait(STAND_MS);
  assert.deepEqual(r.notes.at(-1), { kind: 'shorter', ms: H }, 'back to the chart\'s own');
  assert.equal(r.notes.length, 4);
});

test('a wheel turned past a length and back says nothing, and one turned through two says the last', () => {
  const r = rig();
  r.drewAs(H); r.drewAs(4 * H); r.wait(STAND_MS / 2); r.drewAs(H); r.wait(5 * STAND_MS);
  assert.deepEqual(r.notes, []);
  r.drewAs(4 * H); r.wait(STAND_MS / 2); r.drewAs(D); r.wait(STAND_MS);
  assert.deepEqual(r.notes, [{ kind: 'longer', ms: D }]);
});

test('what is not a zoom says nothing: another market, chart type or map width', () => {
  const r = rig();
  r.drewAs(H); r.drewAs(4 * H, H, 'eth'); r.wait(1000);
  assert.deepEqual(r.notes, []);
  assert.equal(r.bar.at(-1)!.ms, 4 * H, 'the bar follows all the same');
  // A note on its way is called off by it: the map it was about is gone.
  r.drewAs(D, H, 'eth'); r.drewAs(D, H, 'sol'); r.wait(1000);
  assert.deepEqual(r.notes, []);
  r.drewAs(H, H, 'sol'); r.wait(STAND_MS);
  assert.deepEqual(r.notes, [{ kind: 'shorter', ms: H }], 'and the next zoom is said');
});

test('a timeframe chosen whose candles have no room here is said, and one that has room is not', () => {
  const r = rig();
  r.drewAs(H); r.drewAs(4 * H); r.wait(STAND_MS);
  r.drewAs(4 * H, H / 2, 'btc30'); r.wait(STAND_MS);
  assert.deepEqual(r.notes.at(-1), { kind: 'chosen', chosen: H / 2, ms: 4 * H });
  r.drewAs(4 * H, 4 * H, 'btc4h'); r.wait(STAND_MS);
  assert.equal(r.notes.length, 2);
  assert.equal(r.bar.length, 4, 'the bar hears of a choice even where the drawing stays');
  // Framed anew for the timeframe chosen before the wait is over: what stands at its end is judged.
  r.drewAs(D, H, 'btc'); r.wait(STAND_MS / 2); r.drewAs(H, H, 'btc'); r.wait(STAND_MS);
  assert.equal(r.notes.length, 2);
});

test('zoomed out until no candle has room the note says the line, and the way back is a zoom in', () => {
  const r = rig();
  r.drewAs(D, D); r.drewAs(D, D, 'btc', true); r.wait(STAND_MS);
  assert.deepEqual(r.notes, [{ kind: 'line' }]);
  r.drewAs(D, D); r.wait(STAND_MS);
  assert.deepEqual(r.notes.at(-1), { kind: 'shorter', ms: D });
  const other = rig();
  other.drewAs(D, H); other.drewAs(H, H, 'btc', true); other.wait(STAND_MS); other.drewAs(D, H); other.wait(STAND_MS);
  assert.deepEqual(other.notes, [{ kind: 'line' }, { kind: 'shorter', ms: D }], 'longer than the chart\'s own, but in from the line');
});

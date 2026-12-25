import assert from 'node:assert/strict';
import test from 'node:test';
import { handTurn, stopRows, stopTurns, turnedBy } from '../src/app/macro/knob.ts';

test('every view has a stop of its own, the first at the top, and the knob always turns one way through them', () => {
  for (let n = 1; n <= 5; n++) {
    const rows = stopRows(n), turns = stopTurns(n); assert.equal(turns.length, n);
    for (let i = 1; i < n; i++) { assert.ok(turns[i]! > turns[i - 1]! + 15, `${n} stops, ${i}`); assert.ok(rows[i]! > rows[i - 1]!); }
    assert.ok(turns.every(v => Number.isFinite(v) && Math.abs(v) < 90)); assert.ok(Math.abs(turns[0]! + turns.at(-1)!) < 1e-9);
  }
  // Two stand at the height of the two rows of keys beside them.
  assert.deepEqual(stopRows(2), [-12.5, 12.5]);
});

test('between two stops it gives and springs back, past half of the way it clicks over', () => {
  const two = stopTurns(2), way = two[1]! - two[0]!;
  assert.deepEqual(turnedBy(two, 0, 0), { stop: 0, line: two[0] });
  const some = turnedBy(two, 0, way * 0.4); assert.equal(some.stop, 0); assert.ok(some.line > two[0]! && some.line < two[0]! + way * 0.25);
  assert.equal(turnedBy(two, 0, way * 0.51).stop, 1); assert.equal(turnedBy(two, 1, -way * 0.51).stop, 0); assert.equal(turnedBy(two, 1, -way * 0.49).stop, 1);
  // Its line is never in the middle between two stops, wherever the hand is.
  for (let by = -200; by <= 200; by++) { const q = turnedBy(two, 0, by); assert.ok(Math.abs(q.line - two[q.stop]!) < way * 0.23 + 1e-9, `${by}`); }
});

test('past its first and its last stop it only gives a little', () => {
  const three = stopTurns(3);
  assert.equal(turnedBy(three, 0, -300).stop, 0); assert.ok(turnedBy(three, 0, -300).line >= three[0]! - 7);
  assert.equal(turnedBy(three, 0, 300).stop, 2); assert.ok(turnedBy(three, 0, 300).line <= three[2]! + 7);
  assert.equal(turnedBy(three, 0, three[1]! - three[0]!).stop, 1);
});

test('a hand on the rim turns it as a hand does, one in the middle by going down or up', () => {
  // From the right side of the rim down: clockwise. From the left side down: the other way.
  assert.ok(handTurn(16, 0, 14, 8, 9) > 20); assert.ok(handTurn(-16, 0, -14, 8, 9) < -20);
  assert.ok(Math.abs(handTurn(16, 0, 0, 16, 9) - 90) < 1e-9);
  // In the middle.
  assert.ok(handTurn(1, 0, 1, 12, 9) > 30); assert.ok(handTurn(1, 0, 1, -12, 9) < -30); assert.equal(handTurn(0, 0, 12, 0, 9), 0);
});

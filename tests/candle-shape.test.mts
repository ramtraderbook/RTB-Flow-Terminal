import test from 'node:test';
import assert from 'node:assert/strict';
import { CANDLE_SLOT_DEVICE, candleBody, candleLeft, candleMinPx, candleShape, edgeStrength, stickMinPx, wickMost, wickOf } from '../src/app/candle-shape.ts';
import { footprintLayout } from '../src/app/panes/footprint.ts';

/** Every ratio a screen or a browser's zoom gives, the ones between whole numbers too. */
const RATIOS = [0.67, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.625, 3, 3.5];

/** Slots from 90 CSS px down to under one, each 1 % narrower than the one before. */
function* zoomOut(from = 90, to = 0.5, by = 0.99): Generator<number> { for (let s = from; s > to; s *= by) yield s; }

test('at every zoom and on every screen a candle is whole pixels, its wick exactly in the middle of its body, a third of it or a pixel more', () => {
  for (const ratio of RATIOS) for (const slot of zoomOut()) {
    const s = candleShape(slot, ratio), at = `${slot.toFixed(3)} px at ${ratio}`;
    for (const px of [s.body, s.wick, s.border, s.line, s.halo]) assert.ok(Number.isInteger(px) && px >= 0, at);
    assert.equal((s.body - s.wick) % 2, 0, `the same parity: ${at}`);
    assert.ok(s.wick >= 1 && s.wick <= wickMost(ratio) && s.wick <= s.body, at);
    assert.ok(s.body === 1 || s.wick * 3 <= s.body + 2 && s.body - s.wick >= 2, `a pixel of body at least on either side of the wick: ${at}`);
    assert.ok(s.wick === wickMost(ratio) || s.wick * 3 >= s.body, `no thinner than it need be: ${at}`);
    assert.ok(s.line >= 1 && s.line <= Math.max(1, 1.5 * ratio), at);
    assert.ok(s.body - 2 * s.border >= Math.min(s.body, 3 * s.border), `the body shows inside its border: ${at}`);
  }
});

test('zooming changes a body by two pixels at the most, by one where its wick grows with it, and never the other way', () => {
  for (const ratio of RATIOS) {
    let held = candleShape(90, ratio);
    for (const slot of zoomOut(90, 0.5, 0.9995)) {
      const s = candleShape(slot, ratio), less = held.body - s.body, thinner = held.wick - s.wick;
      assert.ok(less >= 0 && less <= 2, `${held.body} to ${s.body} at ${slot} px, ${ratio}`);
      assert.ok(thinner === 0 || (thinner === 1 && less === 1), `the wick ${held.wick} to ${s.wick} with the body ${held.body} to ${s.body}`);
      assert.ok(held.border - s.border >= 0 && held.border - s.border <= 1); assert.equal(s.line, held.line);
      held = s;
    }
  }
});

test('the body is as near the share of its slot it should have as the wick and the gap allow', () => {
  for (const ratio of RATIOS) for (const slot of zoomOut()) {
    const s = candleShape(slot, ratio), want = candleBody(slot) * ratio, room = Math.max(1, Math.floor(slot * ratio + 1e-6) - 1);
    assert.ok(s.body <= room, 'a gap is left');
    for (let w = 1; w <= room; w++) if ((w - wickOf(w, wickMost(ratio))) % 2 === 0) assert.ok(Math.abs(s.body - want) <= Math.abs(w - want) + 1e-5, `${w} is nearer ${want} than ${s.body}`);
  }
});

test('wherever the candles stand, neighbours keep a gap and their gaps differ by one pixel at the most', () => {
  for (const ratio of RATIOS) for (const slot of [...zoomOut(60, 0.8, 0.93), 3 / ratio, 4 / ratio, 5 / ratio, 6 / ratio, 12 / ratio]) for (let phase = 0; phase < 1; phase += 0.0625) {
    const s = candleShape(slot, ratio), device = slot * ratio; if (device < 2) continue;
    let least = Infinity, most = 0;
    for (let i = 1; i < 200; i++) { const gap = candleLeft((i + phase) * device, s) - candleLeft((i - 1 + phase) * device, s) - s.body; least = Math.min(least, gap); most = Math.max(most, gap); }
    assert.ok(least >= 1, `a gap of ${least} at ${device} device px`);
    assert.ok(most - least <= 1, `gaps of ${least} to ${most} at ${device} device px`);
  }
});

test('a map dragged slowly moves each candle by a pixel at a time, never back, and its width not at all', () => {
  for (const ratio of RATIOS) for (const slot of [4 / ratio, 5.46, 6, 13.37]) {
    const s = candleShape(slot, ratio); let held = candleLeft(700, s);
    for (let moved = 0; moved < 5; moved += 0.01) {
      const left = candleLeft(700 + moved, candleShape(slot * (1 + (moved * 1e3 % 2 ? 1e-13 : -1e-13)), ratio));
      assert.ok(left - held === 0 || left - held === 1); held = left;
    }
  }
});

test('whole slots, where every candle of a frame falls on the same half pixel: all of them round the same way', () => {
  for (const device of [4, 5, 6, 9, 12, 24]) for (const half of [0, 0.5]) {
    const s = candleShape(device, 1), span = 1492 / device * 3_600_000, t0 = 1_796_000_000_000;
    const gaps = new Set<number>(); let last: number | null = null;
    for (let i = 0; i < 300; i++) {
      // As the map works it out: from the candle's time and the view's, with the floating error that brings.
      const left = candleLeft((t0 + (i + half / device) * 3_600_000 - t0) / span * 1492 + device / 2, s);
      if (last !== null) gaps.add(left - last); last = left;
    }
    assert.deepEqual([...gaps], [device]);
  }
});

test('the widths on a plain screen, on one of 1.5, on one of 2 and on a phone of 3', () => {
  const widths = (ratio: number): [number, number][] => { const out: [number, number][] = []; for (const slot of zoomOut(24 / ratio, 0.9 / ratio, 0.998)) { const s = candleShape(slot, ratio); if (out[out.length - 1]?.[0] !== s.body) out.push([s.body, s.wick]); } return out; };
  assert.deepEqual(widths(1), [[17, 1], [15, 1], [13, 1], [11, 1], [9, 1], [7, 1], [5, 1], [3, 1], [1, 1]]);
  for (const ratio of [1.5, 2]) assert.deepEqual(widths(ratio), [[18, 2], [16, 2], [14, 2], [12, 2], [10, 2], [8, 2], [6, 2], [4, 2], [3, 1], [1, 1]]);
  assert.deepEqual(widths(3), [[17, 3], [15, 3], [13, 3], [11, 3], [9, 3], [7, 3], [6, 2], [4, 2], [3, 1], [1, 1]]);
});

test('beside the footprint\'s rows the body narrows to its share of the slot by the same widths', () => {
  for (const ratio of RATIOS) for (const slot of [60, 120, 204]) {
    let held = candleShape(slot, ratio).body;
    for (let narrowing = 0; narrowing <= 1; narrowing += 0.005) {
      const normal = candleBody(slot), s = candleShape(slot, ratio, normal + (footprintLayout(slot).body - normal) * narrowing);
      assert.ok(Math.abs(held - s.body) <= 2 && (s.body - s.wick) % 2 === 0); held = s.body;
    }
  }
});

test('longer candles take over where a slot has no room for a body, a wick and a gap, on every screen', () => {
  assert.equal(candleMinPx(1), 4); assert.equal(candleMinPx(2), 2); assert.equal(candleMinPx(3), 2); assert.ok(Math.abs(candleMinPx(1.5) - 8 / 3) < 1e-12);
  for (const ratio of RATIOS) {
    const s = candleShape(candleMinPx(ratio), ratio);
    const stick = candleShape(stickMinPx(ratio), ratio); assert.ok(stick.slot >= 2 - 1e-9 && stick.body < stick.slot, `the longest candles leave a gap to the last, on a screen of ${ratio}`);
    assert.ok(s.slot >= CANDLE_SLOT_DEVICE - 1e-9); assert.ok(s.body >= 3 && s.wick < s.body, `a body wider than its wick on a screen of ${ratio}`);
  }
});

test('the theme\'s border comes in with the width, a little at each step', () => {
  assert.equal(edgeStrength(4), 0); assert.equal(edgeStrength(5), 0); assert.equal(edgeStrength(14), 1); assert.equal(edgeStrength(80), 1);
  let held = 1;
  for (const slot of zoomOut(20, 2)) { const now = edgeStrength(slot); assert.ok(now <= held && held - now < 0.02); held = now; }
});

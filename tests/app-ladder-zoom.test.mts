import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, ROW_PX, STEP_SLACK, WheelZoom, ZOOM_STEPS, bookFrame, holdsMark, offsetHolding, priceAtY, rowAtY, scaleRange, stepBy, stepForScale } from '../src/app/panes/ladder-zoom.ts';
import { View } from '../src/app/view.ts';

test('the zoom steps are strictly increasing so that finer and coarser are unambiguous', () => {
  for (let i = 1; i < GROUPS.length; i++) assert.ok(GROUPS[i]! > GROUPS[i - 1]!);
});

test('stepBy moves along the list, from a step that is off it too, and stops at the ends', () => {
  assert.equal(stepBy(10, 1), 25); assert.equal(stepBy(10, -1), 5);
  assert.equal(stepBy(5, 3), 50, 'several notches at once');
  assert.equal(stepBy(5, -2), 1);
  assert.equal(stepBy(20, 1), 25, 'the automatic step 20 is not on the list: coarser is the next one above');
  assert.equal(stepBy(20, -1), 10, 'and finer the next one below');
  assert.equal(stepBy(1000, 1), 1000); assert.equal(stepBy(0.1, -1), 0.1);
  assert.equal(stepBy(5, -99), 0.1); assert.equal(stepBy(5, 99), 1000, 'a long drag clamps to the ends');
  assert.equal(stepBy(2000, 1), 2000, 'beyond the coarsest end it does not jump back');
  assert.equal(stepBy(2000, -1), 1000, 'but finer comes back onto the list');
  assert.equal(stepBy(10, 0), 10); assert.equal(stepBy(0, 1), 0);
  // Every step reachable from every step is on the list, so the Group select always has an option to show.
  for (const s of GROUPS) for (const n of [-3, -1, 1, 3]) assert.ok(GROUPS.includes(stepBy(s, n)));
});

test('the step for a scale: the finest whose rows are at least ROW_PX, kept within the slack so a zoom never regroups as it starts', () => {
  for (const g of GROUPS) assert.equal(stepForScale(ROW_PX / g, 0), g, `rows of ${g} at exactly ROW_PX take ${g}`);
  assert.equal(stepForScale(ROW_PX / 10 * 1.5, 0), 10, 'rows of 10 at 1.5x ROW_PX: still 10 (5 would be 0.75x)');
  assert.equal(stepForScale(ROW_PX / 5 * (1 + STEP_SLACK * 1.5), 10), 5, 'once rows of 5 pass ROW_PX by the slack the finer step takes over');
  assert.equal(stepForScale(ROW_PX / 5 * (1 + STEP_SLACK / 2), 10), 10, 'but not before');
  assert.equal(stepForScale(ROW_PX / 5, 0), 5, 'with no step drawn yet, the finest at ROW_PX');
  assert.equal(stepForScale(ROW_PX / 10 * (1 - STEP_SLACK / 2), 10), 10, 'zooming out, 10 stays a little below ROW_PX');
  assert.equal(stepForScale(ROW_PX / 10 * (1 - STEP_SLACK * 2), 10), 25, 'and gives way past the slack');
  // The automatic step 20 (off the list) stays while its rows are tall enough and no list step is clearly fine enough.
  assert.equal(stepForScale(ROW_PX / 20, 20), 20);
  assert.equal(stepForScale(ROW_PX / 20 * 1.6, 20), 20, 'rows of 10 would be 0.8x: 20 stays');
  assert.equal(stepForScale(ROW_PX / 10 * 1.1, 20), 10, 'rows of 10 past the slack: the list takes over');
  const { min, max } = scaleRange();
  assert.equal(stepForScale(min, 0), 1000); assert.equal(stepForScale(max, 0), 0.1);
  // A sweep in and out never flaps: each step is entered once on the way in and once on the way out.
  for (const dir of [1, -1]) {
    let cur = dir > 0 ? 1000 : 0.1, changes = 0;
    for (let i = 0; i <= 2000; i++) {
      const t = i / 2000, s = Math.exp(Math.log(dir > 0 ? min : max) + t * (Math.log(dir > 0 ? max : min) - Math.log(dir > 0 ? min : max)));
      const next = stepForScale(s, cur); if (next !== cur) changes++; cur = next;
      const rh = cur * s; assert.ok(rh >= ROW_PX * (1 - STEP_SLACK) - 1e-9 && rh <= ROW_PX * 2.5 * (1 + STEP_SLACK) + 1e-9, `rows ${rh.toFixed(2)} px at step ${cur}`);
    }
    assert.equal(changes, GROUPS.length - 1, 'one change per step boundary');
  }
});

test('a zoom has steps between the round ones, so its rows never grow by more than about a third (Karl, 2026-12-22)', () => {
  for (const g of GROUPS) assert.ok(ZOOM_STEPS.includes(g), `the Group list's ${g} is a step of the zoom`);
  for (let i = 1; i < ZOOM_STEPS.length; i++) {
    const ratio = ZOOM_STEPS[i]! / ZOOM_STEPS[i - 1]!;
    assert.ok(ratio > 1 && (ratio <= 1.34 || ZOOM_STEPS[i]! <= 2), `${ZOOM_STEPS[i - 1]} to ${ZOOM_STEPS[i]}: ${ratio.toFixed(2)}`);
  }
  // On the grids kept elsewhere: whole ticks of 0.1, and from 1 up whole halves (pull/stack's grid).
  for (const s of ZOOM_STEPS) assert.ok(Math.abs(s * 10 - Math.round(s * 10)) < 1e-9 && (s < 1 || Number.isInteger(s * 2)), `${s}`);
  // A sweep over the steps used for BTC: rows between 16 and 25 px, each step entered once.
  let cur = 1000, changes = 0;
  for (let i = 0; i <= 4000; i++) {
    const scale = ROW_PX / 1000 * 550 ** (i / 4000), next = stepForScale(scale, cur, ZOOM_STEPS); if (next !== cur) changes++; cur = next;
    assert.ok(cur * scale >= ROW_PX * (1 - STEP_SLACK) - 1e-9 && cur * scale <= ROW_PX * 1.34 * (1 + STEP_SLACK) + 1e-9, `rows ${(cur * scale).toFixed(1)} px at ${cur}`);
  }
  assert.equal(cur, 2); assert.equal(changes, ZOOM_STEPS.length - 1 - ZOOM_STEPS.indexOf(2));
});

test('at rest the rows are exactly the whole rows of ROW_PX from the header down, with the mark on the middle row', () => {
  for (const [h, head] of [[700, 30], [523, 44], [400, 30], [90, 30]]) for (const mark of [85_794.3, 100_000, 61_250.05]) for (const step of [0.5, 10, 20, 250]) {
    const f = bookFrame({ mark, step, rowH: ROW_PX, offset: 0, head, h });
    const whole = Math.max(6, Math.floor((h - head) / ROW_PX));
    assert.equal(f.rows, whole); assert.equal(f.y0, head); assert.equal(f.yEnd, head + whole * ROW_PX);
    assert.equal(f.top - Math.floor(whole / 2), Math.floor(mark / step), 'the middle row holds the mark');
    // and scrolled by whole rows it is the same grid, moved
    const g = bookFrame({ mark, step, rowH: ROW_PX, offset: 3, head, h });
    assert.equal(g.rows, whole); assert.equal(g.y0, head); assert.equal(g.top, f.top + 3);
  }
});

test('taller rows: the frame covers the header to the foot, and the price at a height is the bins the rows show there', () => {
  for (const rowH of [17, 20.3, 33.7, 42]) for (const offset of [0, 2.37, -5.5]) {
    const mark = 85_794.3, step = 5, head = 30, h = 640;
    const f = bookFrame({ mark, step, rowH, offset, head, h });
    assert.ok(f.y0 <= head + 1e-9 && f.y0 > head - rowH, 'the first row starts at or above the header');
    assert.ok(f.y0 + f.rows * rowH >= f.yEnd - 1e-9 && f.y0 + (f.rows - 1) * rowH < f.yEnd, 'the last row reaches the foot');
    for (let r = 0; r < f.rows; r++) {
      const mid = f.y0 + (r + 0.5) * rowH, price = priceAtY({ mark, step, rowH, offset, yc: f.yc, y: mid });
      assert.ok(Math.abs(price - (f.top - r + 0.5) * step) < 1e-6, `row ${r} shows bin ${f.top - r}`);
    }
  }
});

test('a zoom about a height holds that price there across a regroup, and about the mark keeps the mark on its line', () => {
  const mark = 85_794.3, head = 30, h = 640, f = bookFrame({ mark, step: 10, rowH: ROW_PX, offset: 0, head, h });
  for (const y of [head + 5, 200, f.yc, 600]) {
    const price = priceAtY({ mark, step: 10, rowH: ROW_PX, offset: 0, yc: f.yc, y });
    for (const [step, rowH] of [[10, 30], [5, 17.5], [2, 19], [1, 40], [25, 18]] as const) {
      const offset = offsetHolding({ mark, step, rowH, price, y, yc: f.yc });
      assert.ok(Math.abs(priceAtY({ mark, step, rowH, offset, yc: f.yc, y }) - price) < 1e-6, `price ${price} held at ${y} px grouped by ${step}`);
    }
  }
  // Holding the mark: offset 0 puts it in the middle row's bin at every step and height.
  for (const step of GROUPS) for (const rowH of [17, 25, 42]) {
    const g = bookFrame({ mark, step, rowH, offset: 0, head, h }), at = priceAtY({ mark, step, rowH, offset: 0, yc: g.yc, y: g.yc });
    assert.equal(Math.floor(at / step), Math.floor(mark / step));
  }
});

test('the row at a height is the row drawn there: rows start on whole pixels, so a point above a rounded edge belongs to the row above it', () => {
  // Rows of 22.3 px from 3.7: every pixel's row agrees with the rows as drawn (`Math.round(y0 + r * rowH)` to the next row's start).
  const y0 = 3.7, rowH = 22.3;
  for (let y = 4; y < 400; y++) {
    const r = rowAtY(y, y0, rowH);
    assert.ok(Math.round(y0 + r * rowH) <= y && y < Math.round(y0 + (r + 1) * rowH), `y ${y} in row ${r}`);
  }
  // Sol's case: an edge at 81.319 drawn at 81, so the pixel 81 is the lower row, not the one the fraction gives.
  assert.equal(rowAtY(81, 81.319 - 3 * 20, 20), 3);
  // At rest (whole rows of ROW_PX) it is the plain division.
  for (let y = 40; y < 300; y += 3) assert.equal(rowAtY(y, 40, ROW_PX), Math.floor((y - 40) / ROW_PX));
});

test("the wheel: a click is a small zoom spread over a few frames, never a step of the list", () => {
  const w = new WheelZoom(), cur = Math.log(1);
  const goal = w.add(100, cur);
  assert.ok(Math.abs(goal - cur + Math.log(1.2)) < 1e-9, 'a click down zooms out by 1.2x');
  let x = cur, frames = 0, prev = 0;
  for (let next = w.advance(x, 16); next !== null; next = w.advance(x, 16)) {
    const move = Math.abs(next - x); if (frames > 0 && next !== goal) assert.ok(move <= prev + 1e-12, 'each frame moves less than the one before (eased; the last snaps onto the goal)');
    prev = move; x = next; frames++;
  }
  assert.ok(frames >= 3 && frames <= 40, `${frames} frames`); assert.equal(x, goal);
});

test('the wheel: a free spin is bounded by the rate, turning back is immediate, and nothing is banked after a pause', () => {
  const w = new WheelZoom();
  let x = 0;
  // 60 clicks folded into fast events over one second (a free-spinning wheel)
  for (let i = 0; i < 60; i++) { w.add(300, x); const n = w.advance(x, 16.7); if (n !== null) x = n; }
  assert.ok(-x <= w.rate * 1.01 + 1e-9, `one second moved ${(-x).toFixed(3)} log units, the rate is ${w.rate.toFixed(3)}`);
  assert.ok(w.goal - x >= -w.lead - 1e-9, 'the goal never runs further ahead than the lead');
  // turn back: the goal starts from where the book is, not from the banked goal
  const before = x; w.add(-100, x);
  assert.ok(w.goal > before, 'turning back zooms in at once');
  const n = w.advance(x, 16); assert.ok(n !== null && n > before, 'the very next frame goes the new way');
  // a pause: the book reaches the goal and the wheel stops; the next click starts from there
  let y = n!; for (let k = 0; k < 400; k++) { const m = w.advance(y, 16); if (m === null) break; y = m; }
  assert.equal(w.active, false);
  assert.ok(Math.abs(w.add(100, y) - (y - Math.log(1.2))) < 1e-9, 'one click after a pause is one click');
});

test('the wheel: a touchpad zooms in proportion and one event, however large, moves the goal by a bounded amount', () => {
  const a = new WheelZoom(), b = new WheelZoom();
  const small = a.add(4, 0), large = b.add(40, 0);
  assert.ok(Math.abs(large / small - 10) < 1e-9, 'ten times the delta, ten times the zoom');
  const c = new WheelZoom(); assert.ok(Math.abs(c.add(5000, 0) + c.maxEvent) < 1e-12, 'a huge event is capped');
  const d = new WheelZoom(); assert.equal(d.add(100, 0, -0.05, 1), -0.05, 'the goal stays within the scale range');
  assert.equal(new WheelZoom().add(0, 0.3), 0.3, 'no delta, no change');
});

test('a drag through the whole range moves the rows smoothly: the price under a fixed height changes by less than a row per pixel', () => {
  // Simulate the pane's drag: scale doubles per 90 px; the step follows with hysteresis; the price at the anchor height stays put.
  const mark = 85_794.3, head = 30, h = 640, range = scaleRange();
  let step = 20, rowH = ROW_PX, offset = 0;
  const f0 = bookFrame({ mark, step, rowH, offset, head, h }), y = 450;
  const price = priceAtY({ mark, step, rowH, offset, yc: f0.yc, y }), s0 = rowH / step;
  let lastPx = Number.NaN;
  for (let px = -600; px <= 600; px += 1) {
    const s = Math.max(range.min, Math.min(range.max, s0 * 2 ** (px / 90)));
    step = stepForScale(s, step); rowH = step * s;
    offset = offsetHolding({ mark, step, rowH, price, y, yc: f0.yc });
    assert.ok(Math.abs(priceAtY({ mark, step, rowH, offset, yc: f0.yc, y }) - price) < 1e-6);
    const pxPerUsd = s; if (!Number.isNaN(lastPx)) assert.ok(pxPerUsd / lastPx < 1.01 && lastPx / pxPerUsd < 1.01, 'one pixel of drag changes the scale by under 1 %');
    lastPx = pxPerUsd;
  }
});

test('a zoom holds the mark while the book is centred on it, the price under the pointer once it is not or with Alt held', () => {
  assert.equal(holdsMark({ offsetRows: 0, alt: false, mark: 84_000 }), true);
  assert.equal(holdsMark({ offsetRows: 3, alt: false, mark: 84_000 }), false, 'scrolled off the mark: about the pointer');
  assert.equal(holdsMark({ offsetRows: -1, alt: false, mark: 84_000 }), false);
  assert.equal(holdsMark({ offsetRows: 0, alt: true, mark: 84_000 }), false, 'Alt asks for the pointer');
  assert.equal(holdsMark({ offsetRows: 0, alt: false, mark: 0 }), false, 'no price yet');
});

test('the map zooms its price axis about the current price when asked to: the price stays on the same row however far it is zoomed', () => {
  const v = new View({ t0: 0, t1: 1000, p0: 83_000, p1: 88_000 }), mark = 85_794, height = 600;
  const row = v.yOf(mark, height);
  for (const factor of [0.5, 0.5, 0.8, 1.7, 3, 0.2]) {
    v.zoomPrice(factor, v.yOf(mark, height), height);
    assert.ok(Math.abs(v.yOf(mark, height) - row) < 1e-6, `after x${factor} the mark is still ${row.toFixed(1)} px down, not ${v.yOf(mark, height).toFixed(1)}`);
  }
  // About a point away from the mark the mark moves, which is what zooming about the pointer does.
  const w = new View({ t0: 0, t1: 1000, p0: 83_000, p1: 88_000 });
  w.zoomPrice(0.5, 100, height);
  assert.ok(Math.abs(w.yOf(mark, height) - row) > 5);
});

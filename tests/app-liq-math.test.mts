// How the liquidation levels turn dollars into length and colour (Karl's picks of 2026-12-09, liq-math.ts): bars on a steady ruler, the lanes'
// log-power strength, the dollars beyond the view, and take profits on the levels' scale unless chosen apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RULER_SHARE, laneHeat, rulerSpan, steadyScale } from '../src/app/liq-math.ts';
import { beyondView, heatScale, liqProfile, rulerMax, type LiqStanding } from '../src/app/liq-levels.ts';
import { readLiqLevels } from '../src/app/liq-url.ts';

/** A standing from bins (bin index k, longs, shorts), `step` dollars a bin: running sums with a leading 0, as `liqStanding` makes them. */
function standing(step: number, bins: readonly [number, number, number][]): LiqStanding {
  const sorted = [...bins].sort((a, b) => a[0] - b[0]), n = sorted.length;
  const k = new Int32Array(n), long = new Float64Array(n + 1), short = new Float64Array(n + 1);
  sorted.forEach(([kk, l, s], i) => { k[i] = kk; long[i + 1] = long[i]! + l; short[i + 1] = short[i]! + s; });
  return { k, step, long, short };
}

test('the steady ruler: the largest row within half a view of the view, over four fifths, never below 1', () => {
  assert.deepEqual(rulerSpan(100, 200), { lo: 50, hi: 250 });
  // Rows of $10: a wall of 5M just below the view (half a view away), 1M inside.
  const s = standing(10, [[5, 5e6, 0], [12, 1e6, 0], [14, 0, 2e6], [40, 0, 9e6]]);
  const prof = liqProfile(s, 10, 100, 200, 135);
  assert.equal(prof.maxLevel, 2e6, 'the largest row in view');
  assert.equal(rulerMax(s, 10, 100, 200), 5e6, 'the 5M wall at 50 is within half a view; the 9M at 400 is not');
  assert.equal(steadyScale(rulerMax(s, 10, 100, 200), prof.maxLevel), 5e6 / RULER_SHARE);
  // Without anything near, the view's own largest at four fifths: the longest bar is 80 % of the width.
  const alone = standing(10, [[12, 1e6, 0]]);
  assert.equal(steadyScale(rulerMax(alone, 10, 100, 200), 1e6), 1e6 / 0.8);
  assert.equal(steadyScale(0, 0), 1, 'nothing standing: never below 1');
  // A small pan moves no bar while no larger row comes within half a view; once the wall is more than half a view away, the view's own.
  assert.equal(rulerMax(s, 10, 104, 204), rulerMax(s, 10, 100, 200));
  assert.equal(rulerMax(s, 10, 120, 220), 2e6);
});

test('the lanes\' strength: log-power against the median, full only at the largest row near the view, nothing under $10K', () => {
  const rows = [2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 3e6, 1e7];
  const heat = laneHeat(rows, 2e7);
  assert.equal(heat(9_000), 0, 'under the floor');
  assert.ok(heat(2e4) > 0.04 && heat(2e4) < 0.06, 'the smallest is faint, not blank');
  assert.ok(Math.abs(heat(2e7) - 0.88) < 1e-9, 'full at the largest near the view');
  assert.ok(heat(1e7) < 0.88, 'the largest in view is not full while a larger row stands near');
  for (let i = 1; i < rows.length; i++) assert.ok(heat(rows[i]!) > heat(rows[i - 1]!), 'strength rises with the dollars');
  // Against the old rule: more of the small rows are seen, fewer rows share the strongest value.
  const old = heatScale(rows);
  assert.equal(old(5e4), 0, 'the old rule left the small rows blank');
  assert.ok(heat(5e4) > 0);
  // One row, or rows all alike, are each the largest; nothing at all, nothing.
  assert.ok(Math.abs(laneHeat([3e6], 0)(3e6) - 0.88) < 1e-9);
  assert.equal(laneHeat([], 0)(1e6), 0);
  assert.equal(laneHeat([0, 0], 5e6)(1e6), 0);
});

test('the dollars beyond the view: longs below it, shorts above, with their share of the side', () => {
  // The price at 150 in a view of 100 to 200: longs at 50 (beyond) and 120 (in view), shorts at 170 (in view) and 450 (beyond).
  const s = standing(10, [[5, 3e6, 0], [12, 1e6, 0], [17, 0, 1e6], [45, 0, 9e6]]);
  const b = beyondView(s, 150, 100, 200);
  assert.deepEqual(b.long, { amount: 3e6, share: 0.75 });
  assert.deepEqual(b.short, { amount: 9e6, share: 0.9 });
  // A side the view shows none of is wholly beyond; a sliver under 2 % says nothing.
  const above = beyondView(s, 150, 100, 140);
  assert.deepEqual(above.short, { amount: 1e7, share: 1 });
  const sliver = standing(10, [[5, 1e4, 0], [12, 1e6, 0]]);
  assert.equal(beyondView(sliver, 150, 100, 200).long, null);
  assert.deepEqual(beyondView(s, 0, 100, 200), { long: null, short: null }, 'no price, nothing said');
});

test('take profits on a scale of their own unless the same is chosen; the setting reads back as saved and nothing else', () => {
  assert.equal(readLiqLevels({ liq: true, takes: true }).takesScale, undefined, 'absent: their own scale');
  assert.equal(readLiqLevels({ liq: true, takes: true, takesScale: 'same' }).takesScale, 'same');
  assert.equal(readLiqLevels({ liq: true, takes: true, takesScale: 'own' }).takesScale, undefined, 'anything else: their own scale');
  // The column draws both curves on one scale, the longer of the two, and the take profits' at the full width (`#paintTakeCurve`'s share).
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /const maxCum = tprof && !ownTakes \? Math\.max\(levelCum, takeCum\) : levelCum, maxTake = tprof && !ownTakes \? maxCum : takeCum;/);
  assert.match(heat, /this\.#paintTakeCurve\(ctx, tprof, price, bx, width, maxTake, ph, ownTakes \? 0\.94 : 1\);/);
  // The bars on the steady ruler in the column and in every sub-column of a split.
  assert.match(heat, /ruler = strip \? maxLevel : fit \? fitScale\(prof\.maxLevel\) : steadyScale\(rulerMax\(s, step, v\.p0, v\.p1\), prof\.maxLevel\)/);
  assert.match(heat, /scalesOfRuns\(ruled, runs\)\.map\(sc => \(\{ maxLevel: steadyScale\(sc\.maxLevel, 0\), maxCum: sc\.maxCum \}\)\)/);
});

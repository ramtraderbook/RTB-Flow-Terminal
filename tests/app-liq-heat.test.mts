import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIQ_CONTRAST, REF_PCT, FADE_FROM, contrastBend, contrastLut, liqMapOff, drawnFrom, heatGrid, heatReading, heatStrengths, medianAndTop, ofLongs, rampBackground, sideColours, stepAmounts, whoHolds, type HeatInput } from '../src/app/liq-heat.ts';
import { SAMPLE, SAMPLE_PLACES, sampleCell, samplePicture } from '../src/app/liq-sample.ts';
import { LAYOUT_KEYS } from '../src/app/store.ts';
import { liqMapGaps, type LiqGapSource } from '../src/app/panes/depth-gaps.ts';
import { type LiqLookId, LIQ_LOOKS, LIQ_MAP_DEFAULTS, readLiqLooks, LIQ_SAVED_MAX, keepSides, lookOf, lookScaleOf, withLook, keptArray, liqBoxSum, liqMapCaption, liqMapReading, liqMapShown, pairRows, pressMapShow, readLiqMap, sidesGrid, type LiqHeatPicture, type LiqLookScale, type LiqScaleDrawn } from '../src/app/liq-map.ts';
import { FREE_VIEW, type LiqChoice } from '../src/app/liq-view.ts';
import { LANE_FLOOR } from '../src/app/liq-math.ts';
import { cumulate } from '../src/app/liq-rows.ts';
import type { LiqRow } from '../src/app/liq-rows.ts';

/** The service's buckets (history.rs): 1/32 % to 5 %, then 5/16 % to 25 %. */
const EDGES = [...Array.from({ length: 160 }, (_, i) => (i + 1) / 32), ...Array.from({ length: 64 }, (_, i) => 5 + (i + 1) * 5 / 16)];
const H = 3_600_000;
/** A row at `asOf` with `long[i]` / `short[i]` dollars in bucket i. */
function row(asOf: number, at: Record<number, [number, number]>, mark = 100_000): LiqRow {
  const long = new Float64Array(EDGES.length), short = new Float64Array(EDGES.length);
  for (const [i, [l, s]] of Object.entries(at)) { long[Number(i)] = l; short[Number(i)] = s; }
  return cumulate({ asOf, createdAt: asOf, fetchedAt: asOf + 300_000, mark }, { long, short }, EDGES);
}
const input = (rows: LiqRow[], o: Partial<HeatInput> = {}): HeatInput =>
  ({ rows, edges: EDGES, capMs: 90 * 60_000, t0: 0, t1: 4 * H, p0: 90_000, p1: 110_000, cols: 40, cells: 400, now: 10 * H, ...o });
const sum = (a: Float32Array): number => a.reduce((s, v) => s + v, 0);

test('a bucket\'s dollars are kept whatever the cells: spread over its span, shaded per reference width', () => {
  // $1M in the first long bucket (0 to 1/32 % below $100,000: $99,968.75 to $100,000), the price 20,000 over 400 cells: 50 a cell.
  const g = heatGrid(input([row(0, { 0: [1e6, 0] })], { t1: H, cols: 1 }));
  const perRef = (REF_PCT / 100) * 100_000 / 50;
  assert.ok(Math.abs(sum(g.long) / perRef - 1e6) < 1, 'the mass is kept');
  assert.equal(sum(g.short), 0, 'nothing above the mark');
  // The bucket spans 31.25 of price, within cell 200 (99,950 to 100,000): its density there is the whole bucket over a 50-wide cell.
  assert.ok(Math.abs(g.long[200]! - 1e6 * perRef) < 1);
  // Zoomed in on the bucket, a cell narrower than it reads the bucket's own density: its dollars per reference width.
  const z = heatGrid(input([row(0, { 0: [1e6, 0] })], { t1: H, cols: 1, p0: 99_960, p1: 100_010, cells: 50 }));
  const inside = [...z.long].filter(v => v > 0);
  assert.ok(inside.filter(v => Math.abs(v - 1e6) < 1).length >= 30 && inside.every(v => v < 1e6 + 1), 'the fine bucket is $1M per reference width in every cell wholly inside it, less in the two it ends in');
  // An outer bucket ten times wider with the same dollars reads a tenth as dense.
  const far = heatGrid(input([row(0, { 170: [1e6, 0] })], { t1: H, cols: 1, p0: 90_000, p1: 100_000, cells: 10_000 }));
  const peak = Math.max(...far.long);
  assert.ok(Math.abs(peak - 1e5) < 1, `outer bucket density ${peak}`);
});

test('each row stands from its asOf to the next, at most the cap; a gap is blank; the newest stands to now', () => {
  const rows = [row(0, { 0: [1e6, 0] }), row(H, { 0: [2e6, 0] }), row(3 * H, { 0: [3e6, 0] })];
  const g = heatGrid(input(rows, { t1: 4 * H, cols: 8, now: 4 * H }));
  const at = (c: number): number => g.long[c * g.cells + 200]!;
  // Columns of half an hour: the first row in 0 and 1, the second in 2 and 3 (to 2.5 h: the cap is 90 min), nothing at 2.5 to 3 h.
  assert.ok(at(0) > 0 && at(1) === at(0));
  assert.ok(Math.abs(at(2) / at(0) - 2) < 1e-6 && at(3) === at(2), 'the second row');
  assert.equal(g.cover[5], 0, 'the gap past the cap is blank');
  assert.equal(at(5), 0);
  assert.ok(Math.abs(at(6) / at(0) - 3) < 1e-6 && at(7) === at(6), 'the newest stands to now');
  assert.equal(g.heldFrom, 3 * H);
  assert.equal(g.rows[g.rowAt[2]!]!.asOf, H, 'the pointer reads the row that stood there');
  // Nothing past now, and nothing before a closed stretch's end.
  const early = heatGrid(input(rows, { t1: 4 * H, cols: 8, now: 3.5 * H }));
  assert.equal(early.cover[7], 0, 'nothing after now');
  const closed = heatGrid(input(rows, { t1: 4 * H, cols: 8, now: 4 * H, closedBefore: 2 * H }));
  assert.equal(closed.cover[0], 0, 'nothing where the visitor may not read');
  assert.equal(closed.cover[3], 0);
  assert.ok(closed.cover[6]! > 0);
});

test('a column wider than the rows holds their time-weighted mean', () => {
  const rows = [row(0, { 0: [1e6, 0] }), row(H / 2, { 0: [3e6, 0] }), row(H, {})];
  const g = heatGrid(input(rows, { t1: H, cols: 1, now: H }));
  const one = heatGrid(input([row(0, { 0: [1e6, 0] })], { t1: H, cols: 1, now: H }));
  assert.ok(Math.abs(g.long[200]! / one.long[200]! - 2) < 1e-6, 'half at $1M and half at $3M reads $2M');
});

test('sides are split at each row\'s own mark and never blended', () => {
  // Shorts above $101,000 at one mark, longs below $99,000: each on its side, the stronger one where both fall in a cell.
  const g = heatGrid(input([row(0, { 31: [2e6, 0], 32: [0, 1e6] })], { t1: H, cols: 1 }));
  const { side, alpha } = heatStrengths(g, 'balanced', input([], { t1: H, cols: 1 }));
  const yLong = Math.floor((110_000 - 99_010) / 50), yShort = Math.floor((110_000 - 101_000) / 50);
  assert.equal(side[yLong], 1); assert.equal(side[yShort - 1], 2);
  assert.ok(alpha[yLong]! > alpha[yShort - 1]!, 'the larger side is stronger');
  // Two rows with marks apart: each draws from its own mark.
  const moved = heatGrid(input([row(0, { 0: [1e6, 0] }, 100_000), row(H, { 0: [1e6, 0] }, 105_000)], { t1: 2 * H, cols: 2, now: 2 * H }));
  assert.ok(moved.long[200]! > 0 && moved.long[moved.cells + 100]! > 0 && moved.long[moved.cells + 200]! === 0);
});

test('the median and the top come from the log histogram within a bin', () => {
  const a = new Float32Array([0, 1e3, 1e4, 1e5, 1e6, 1e7]);
  const { med, top } = medianAndTop(a);
  assert.equal(top, 1e7);
  assert.ok(Math.abs(Math.log10(med) - 5) < 0.01, `the upper median of five values is 1e5, read ${med}`);
  assert.deepEqual(medianAndTop(new Float32Array(3)), { med: 0, top: 0 });
});

test('Balanced, Steps and Local: nothing under the floor, the strongest cell strongest, Local against its neighbours', () => {
  // One snapshot: ordinary $100K buckets from 1 % to 3 % below the mark, one $3M wall at 2 %, and a lone $200K bucket at 4 %.
  const at: Record<number, [number, number]> = {};
  for (let i = 32; i < 96; i++) at[i] = [1e5, 0];
  at[64] = [3e6, 0]; at[128] = [2e5, 0];
  const rows = [row(0, at)], inp = input(rows, { t1: H, cols: 1, p0: 95_000, p1: 100_000, cells: 160 });
  const g = heatGrid(inp), cell = (p: number): number => Math.floor((100_000 - p) / (5_000 / 160));
  for (const shading of ['balanced', 'steps', 'local'] as const) {
    const { alpha, med } = heatStrengths(g, shading, inp);
    assert.ok(med > 0);
    const wall = alpha[cell(98_000 - 15)]!, ordinary = alpha[cell(98_500)]!;
    assert.ok(wall > ordinary && wall >= 0.6, `${shading}: the wall stands out (${wall} against ${ordinary})`);
    assert.equal(alpha[cell(99_500)], 0, `${shading}: no dollars, no colour`);
  }
  // Local: the lone $200K bucket, twice an ordinary one but far from the others, is measured against the median in view, not its neighbours.
  const local = heatStrengths(g, 'local', inp).alpha, steps = heatStrengths(g, 'steps', inp).alpha;
  assert.ok(local[cell(96_000 - 15)]! > 0 && steps[cell(96_000 - 15)]! > 0);
});

test('the pointer reads the row standing there, its bucket, the dollars to the mark and the other side as far', () => {
  const rows = [row(0, { 0: [1e6, 5e5], 1: [2e6, 0] })];
  const g = heatGrid(input(rows, { t1: H, cols: 4 }));
  const r = heatReading(g, EDGES, H / 2, 100_000 * (1 - 0.045 / 100))!;
  assert.equal(r.side, 'long');
  assert.equal(r.bucket, 2e6);
  assert.equal(r.toMark, 3e6);
  assert.equal(r.other, 5e5, 'shorts within as far above the mark');
  assert.ok(Math.abs(r.pct + 0.045) < 1e-9);
  assert.equal(heatReading(g, EDGES, 2 * H, 99_990), null, 'outside the window');
  assert.equal(heatReading(g, EDGES, H / 2, 50_000), null, 'past the last bucket');
});

test('the deck\'s key: the longs\' ramp in the falling colour, the shorts\' in the rising one, each faint to full through Contrast', () => {
  // What closes a long sells, its take profit too (above the price): take profits alone move the sides, not their colours.
  assert.deepEqual(sideColours({ candleUp: '#0a0', candleDown: '#a00' }), { long: '#a00', short: '#0a0' });
  const flat = contrastLut(0), ramp = rampBackground('#a00', 'balanced', flat);
  assert.match(ramp, /^linear-gradient\(to right, color-mix\(in srgb, #a00 3\.9%, transparent\) 0\.0%/, 'faint at the floor');
  assert.match(ramp, /#a00 87\.8%, transparent\) 100\.0%\)$/, 'full at the right');
  // Steps: six blocks, edge to edge.
  const steps = rampBackground('#a00', 'steps', flat);
  assert.equal(steps.match(/color-mix/g)!.length, 6);
  assert.ok(steps.includes('0.00% 16.67%') && steps.includes('83.33% 100.00%'));
  // Contrast to the left fades the faint end of the key as it fades the map.
  assert.match(rampBackground('#a00', 'balanced', contrastLut(-90)), /#a00 0\.0%, transparent\) 0\.0%/);
});

test('the key\'s amounts: the median and full strength (the 99.5th percentile, not one outlier), the coloured floor, Steps\' shades', () => {
  // Hundreds of ordinary $100K-$200K buckets and one $50M wall: the largest would set full strength to $50M and grey everything else out.
  const at: Record<number, [number, number]> = {};
  for (let i = 0; i < 160; i++) at[i] = [1e5 * (1 + i / 160), 1e5 * (1 + i / 160)];
  // Twenty hourly snapshots; the wall stands in one of them.
  const rows = Array.from({ length: 20 }, (_, h) => row(h * H, h === 7 ? { ...at, 40: [5e7, 1e5] } : at));
  const inp = input(rows, { t1: 20 * H, cols: 20, p0: 95_000, p1: 105_000, cells: 400, now: 20 * H });
  const g = heatGrid(inp), s = heatStrengths(g, 'balanced', inp);
  assert.ok(s.max >= 5e7 * 0.9, `the largest is kept for the pointer (${s.max})`);
  assert.ok(s.top < s.max / 10 && s.top > s.med, `full strength from the 99.5th percentile (${s.top}), not the outlier`);
  assert.equal(s.floor, LANE_FLOOR, 'the Lanes\' floor in dollars');
  // In coins every amount is the bucket's dollars at its own price, the floor too.
  const c = heatStrengths(heatGrid({ ...inp, coins: true }), 'balanced', { ...inp, coins: true });
  assert.ok(Math.abs(c.med - s.med / 100_000) / c.med < 0.05, `the median in coins (${c.med} against ${s.med / 100_000})`);
  assert.equal(c.floor, LANE_FLOOR / 100_000);
  // Drawn from: as drawn, at the floor; with Contrast to the left, from a larger amount; Local lights by neighbours and says none.
  const flat = drawnFrom('balanced', s, contrastLut(0))!, left = drawnFrom('balanced', s, contrastLut(-90))!;
  assert.ok(flat > 0 && left > flat, `${flat} then ${left}`);
  assert.equal(drawnFrom('local', s, contrastLut(0)), null);
  // Steps: a ninth of the median, then three times each.
  assert.deepEqual(stepAmounts(9), [1, 9, 27, 81, 243, 729]);
});

test('Hold: Balanced and Steps drawn on the scale kept, whatever the view holds now; Local has no range and ignores it', () => {
  const at: Record<number, [number, number]> = {};
  for (let i = 0; i < 160; i++) at[i] = [1e5, 1e5];
  const inp = input([row(0, at)], { t1: H, cols: 4, p0: 95_000, p1: 105_000, cells: 400 }), g = heatGrid(inp);
  const fit = heatStrengths(g, 'balanced', inp);
  // A scale kept from a busier view: ten times the median and top. Every cell is fainter on it, and the scale returned is the one kept.
  const kept = { med: fit.med * 10, top: fit.top * 10, max: fit.max * 10, floor: fit.floor };
  const held = heatStrengths(g, 'balanced', inp, kept);
  assert.deepEqual({ med: held.med, top: held.top, max: held.max, floor: held.floor }, kept);
  const lit = [...fit.alpha].findIndex(a => a > 0);
  assert.ok(held.alpha[lit]! < fit.alpha[lit]!, `fainter on the kept scale (${held.alpha[lit]} against ${fit.alpha[lit]})`);
  assert.ok(heatStrengths(g, 'steps', inp, kept).alpha[lit]! < heatStrengths(g, 'steps', inp).alpha[lit]!);
  assert.deepEqual([...heatStrengths(g, 'local', inp, kept).alpha], [...heatStrengths(g, 'local', inp).alpha], 'Local ignores it');
});

test('the pointer in coins: each bucket at its own price, the sum to the mark and the other side the same way', () => {
  const rows = [row(0, { 0: [1e6, 5e5], 1: [2e6, 0] })];
  const inp = input(rows, { t1: H, cols: 4, coins: true }), g = heatGrid(inp);
  const r = heatReading(g, EDGES, H / 2, 100_000 * (1 - 0.045 / 100), true)!;
  const mid0 = 100_000 * (1 - 1 / 64 / 100), mid1 = 100_000 * (1 - 3 / 64 / 100);
  assert.ok(Math.abs(r.bucket - 2e6 / mid1) < 1e-9);
  assert.ok(Math.abs(r.toMark - (1e6 / mid0 + 2e6 / mid1)) < 1e-9);
  assert.ok(Math.abs(r.other - 5e5 / (100_000 * (1 + 1 / 64 / 100))) < 1e-9, 'shorts within as far above the mark, at their own price');
});

test('a reading names the longs below the mark, and with take profits alone above it', () => {
  assert.equal(ofLongs('long', false), true, 'liquidations and stops: the longs\' below');
  assert.equal(ofLongs('short', false), false);
  assert.equal(ofLongs('long', true), false, 'take profits alone: below the mark stand the shorts\' (buys)');
  assert.equal(ofLongs('short', true), true, 'and above it the longs\' (sells)');
});

test('Contrast at its left end switches the layer off, the way there a fade without a jump', () => {
  assert.ok(contrastLut(-100).every(v => v === 0), 'nothing is left, the strongest included');
  assert.ok(liqMapOff(-100) && !liqMapOff(-99) && !liqMapOff(0));
  const tops = Array.from({ length: 11 }, (_, k) => contrastLut(FADE_FROM - k)[255]!);
  assert.equal(tops[0], 255, 'Largest only draws the strongest in full');
  for (let k = 1; k < tops.length; k++) assert.ok(tops[k]! < tops[k - 1]! && tops[k - 1]! - tops[k]! <= 27, `step ${k}: ${tops[k]}`);
});

test('Contrast bends the layer: the middle draws as it is, right brings small levels up, left leaves the largest, the strongest kept', () => {
  const mid = contrastLut(LIQ_CONTRAST.neutral), right = contrastLut(100), left = contrastLut(FADE_FROM), top = Math.round(0.88 * 255);
  for (let k = 0; k < 256; k++) assert.equal(mid[k], k, 'the middle changes nothing');
  assert.ok(right[40]! > 40 && left[40]! < 40, 'a faint cell');
  assert.ok(left[40]! <= 1, 'as good as gone at Largest only');
  for (const lut of [mid, right, left]) { assert.equal(lut[0], 0); assert.ok(Math.abs(lut[top]! - top) <= 1, 'the strongest stays'); }
  for (let k = 1; k < 256; k++) assert.ok(right[k]! >= right[k - 1]! && left[k]! >= left[k - 1]!, 'never out of order');
  // The two ends' powers (the left one reached only as the picture fades out; round 3, two of three advisers): 4 at the left, 1/2 at the right; a half-strength cell 6 % and 71 % of full.
  assert.equal(contrastBend(-100), 4); assert.equal(contrastBend(100), 0.5); assert.equal(contrastBend(0), 1);
  assert.ok(Math.abs(left[Math.round(top / 2)]! / top - 0.5 ** contrastBend(FADE_FROM)) < 0.01 && Math.abs(right[Math.round(top / 2)]! / top - Math.SQRT1_2) < 0.01);
});

test('the map\'s own settings: shading, Contrast and what it shows, every saved value checked', () => {
  const d = LIQ_MAP_DEFAULTS;
  assert.deepEqual(readLiqMap(undefined), d);
  assert.deepEqual(d, { shading: 'balanced', contrast: 0, hold: false, same: true, kind: 'liq', group: 'all', compare: false, sides: 'both', opacity: 100, across: 'view', sideScale: 'shared', style: 'crisp' });
  // A setting saved before the map showed anything of its own reads as the column's, both sides.
  assert.deepEqual(readLiqMap({ shading: 'local', contrast: -60.4, hold: true }), { ...d, shading: 'local', contrast: -60, hold: true });
  assert.deepEqual(readLiqMap({ shading: 'nope', contrast: 400, hold: 'yes' }), { ...d, contrast: 100 });
  assert.deepEqual(readLiqMap({ contrast: Number.NaN }), d);
  assert.deepEqual(readLiqMap({ same: false, kind: 'takes', group: 'losing', sides: 'shorts' }), { ...d, same: false, kind: 'takes', group: 'losing', sides: 'shorts' });
  assert.deepEqual(readLiqMap({ same: 0, kind: 'all', group: 'whales', sides: 'up' }), d);
  // Opacity: 25 to 100 %, whole numbers.
  assert.equal(readLiqMap({ across: 'moment', sideScale: 'each' }).across, 'moment'); assert.equal(readLiqMap({ across: 'moment', sideScale: 'each' }).sideScale, 'each');
  assert.equal(readLiqMap({ across: 'day', sideScale: 1 }).across, 'view'); assert.equal(readLiqMap({ across: 'day', sideScale: 1 }).sideScale, 'shared');
  assert.equal(readLiqMap({ opacity: 10 }).opacity, 25); assert.equal(readLiqMap({ opacity: 62.6 }).opacity, 63); assert.equal(readLiqMap({ opacity: '50' }).opacity, 100);
});

test('Looks set how strongly the map draws, never what it shows; the visitor\'s own are kept as saved, six at most', () => {
  const d = LIQ_MAP_DEFAULTS, shown = { ...d, same: false, kind: 'stops' as const, group: 'losing' as const, sides: 'shorts' as const, opacity: 60, hold: true };
  // Each look: its scaling, what is shown and the opacity kept, Hold let go (Colour range back to Auto).
  for (const look of LIQ_LOOKS) {
    const m = withLook(shown, look.scale);
    assert.deepEqual(lookScaleOf(m), look.scale, look.id);
    assert.equal(m.hold, false, look.id);
    assert.deepEqual([m.same, m.kind, m.group, m.sides, m.opacity], [false, 'stops', 'losing', 'shorts', 60], look.id);
    assert.equal(lookOf(m), look.id, look.id);
  }
  assert.equal(lookOf(d), 'standard', 'the defaults are Standard');
  assert.equal(LIQ_LOOKS.find(l => l.id === 'largest')!.scale.contrast, -90, 'Largest only: Contrast chosen by eye between −80 and −100');
  // Under Local, Compare across and Side scale do nothing: a Local with either set still is Stand-outs.
  assert.equal(lookOf({ ...d, shading: 'local', across: 'moment', sideScale: 'each' }), 'standouts');
  // Settings that are no look, then the same kept as a saved look.
  const own = { ...d, shading: 'steps' as const, contrast: 35, sideScale: 'each' as const };
  assert.equal(lookOf(own), null);
  const mine = [{ name: 'Mine', ...lookScaleOf(own) }];
  assert.equal(lookOf(own, mine), 'saved:0');
  assert.equal(lookOf(withLook({ ...own, contrast: 0, sideScale: 'shared' }, mine[0]!), mine), 'saved:0');
  // The looks are the visitor's own setting, not the map's: a layout keeps the map's settings and never the looks (store.ts).
  assert.ok(!(LAYOUT_KEYS as readonly string[]).includes('liqLooks') && (LAYOUT_KEYS as readonly string[]).includes('liqMap'));
  assert.ok(!('saved' in readLiqMap({ saved: mine })), 'the map\'s settings hold no looks');
  // What is read back: names trimmed and cut to 24, Contrast clamped, anything else not a look dropped, six at most.
  const back = readLiqLooks([{ name: '  Wide one  ', shading: 'balanced', contrast: -140, across: 'moment', sideScale: 'shared' }, { name: '', shading: 'steps', contrast: 0, across: 'view', sideScale: 'shared' },
    { name: 'x'.repeat(40), shading: 'steps', contrast: 0, across: 'view', sideScale: 'shared' }, { name: 'Bad', shading: 'nope', contrast: 0, across: 'view', sideScale: 'shared' }, 'text', null]);
  assert.deepEqual(back, [{ name: 'Wide one', shading: 'balanced', contrast: -100, across: 'moment', sideScale: 'shared' }, { name: 'x'.repeat(24), shading: 'steps', contrast: 0, across: 'view', sideScale: 'shared' }]);
  const many = Array.from({ length: 9 }, (_, i) => ({ name: `L${i}`, shading: 'balanced', contrast: i, across: 'view', sideScale: 'shared' }));
  assert.equal(readLiqLooks(many).length, LIQ_SAVED_MAX);
  assert.deepEqual(readLiqLooks('all'), []);
});

test('the looks\' made-up scene tells the looks apart: the walls, the block, the lone levels and the quiet part', () => {
  const cells = SAMPLE.cells, at = (pic: { alpha: Float32Array }, col: number, price: number): number => pic.alpha[col * cells + sampleCell(price)]!;
  const scale = (o: Partial<LiqLookScale> = {}): LiqLookScale => ({ shading: 'balanced', contrast: 0, across: 'view', sideScale: 'shared', ...o });
  const wall = SAMPLE_PLACES.walls[0]!.price, block = SAMPLE_PLACES.block[2]!.price, lone = SAMPLE_PLACES.lone[1]!.price, early = SAMPLE_PLACES.early[0]!.price, busy = 48, quiet = 12;
  const pics = new Map(LIQ_LOOKS.map(l => [l.id, samplePicture(l.scale)] as const)), of = (id: LiqLookId): { alpha: Float32Array } => pics.get(id)!;
  const drawn = (id: LiqLookId, col: number, price: number): number => contrastLut(LIQ_LOOKS.find(l => l.id === id)!.scale.contrast)[Math.round(Math.min(1, at(of(id), col, price)) * 255)]! / 255;
  assert.ok(drawn('standard', busy, wall) > 0.8 && drawn('standard', busy, block) > 0.4, 'Standard: the wall full, the block well lit');
  assert.ok(drawn('largest', busy, wall) > 0.8 && drawn('largest', busy, block) < 0.2, 'Largest only keeps the wall and drops the block');
  assert.ok(at(of('standouts'), busy, block) < 0.1 && at(of('standouts'), busy, lone) > 0.8 && at(of('standard'), busy, lone) < 0.5, 'Stand-outs lights the lone level, not the block');
  assert.ok(at(of('longview'), quiet, early) > 1.5 * at(of('standard'), quiet, early), 'Quiet times too brings the quiet part up');
  // No two looks draw the same picture: at least a fiftieth of the cells differ plainly between any two.
  const ids = [...pics.keys()], cellsOf = (id: LiqLookId): number[] => { const lut = contrastLut(LIQ_LOOKS.find(l => l.id === id)!.scale.contrast); return Array.from(of(id).alpha, v => lut[Math.round(Math.min(1, v) * 255)]!); };
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = cellsOf(ids[i]!), b = cellsOf(ids[j]!), differ = a.filter((v, k) => Math.abs(v - b[k]!) > 30).length / a.length;
    assert.ok(differ > 0.02, `${ids[i]} and ${ids[j]} look alike: ${differ}`);
  }
  // A cut is a part of the same picture, and one side alone draws the other not at all.
  const cut = samplePicture(scale(), 'both', { from: 30, to: 60, p0: 101_500, p1: 104_000 });
  assert.deepEqual([cut.cols, cut.cells], [30, 20]);
  assert.equal(cut.alpha[(busy - 30) * 20 + Math.floor((104_000 - SAMPLE_PLACES.walls[1]!.price) / SAMPLE.step)], at(of('standard'), busy, SAMPLE_PLACES.walls[1]!.price));
  const longs = samplePicture(scale(), 'longs');
  assert.ok(at(longs, busy, wall) > 0.8 && at(longs, busy, SAMPLE_PLACES.walls[1]!.price) === 0);
});

test('a saved look keeps its level style; one saved before keeps none and leaves it; the visitor\'s own is named before a ready-made one', () => {
  const d = LIQ_MAP_DEFAULTS, bold = { name: 'Mine', ...lookScaleOf(d), style: 'bold' as const }, old = { name: 'Old', ...lookScaleOf({ ...d, contrast: -40 }) };
  assert.equal(lookOf({ ...d, style: 'bold' }, [bold]), 'saved:0');
  assert.equal(lookOf(d, [bold]), 'standard', 'another level style: not that look any more');
  assert.equal(withLook(d, bold).style, 'bold');
  assert.equal(withLook({ ...d, style: 'soft' }, LIQ_LOOKS[2]!.scale).style, 'soft', 'a ready-made look leaves the level style');
  assert.equal(withLook({ ...d, style: 'soft' }, old).style, 'soft');
  assert.equal(lookOf({ ...d, contrast: -40, style: 'plain' }, [old]), 'saved:0');
  assert.deepEqual(readLiqLooks([bold, old, { ...bold, style: 'neon' }]), [bold, old, { name: 'Mine', ...lookScaleOf(d) }]);
});

test('Save look is never greyed out: it opens the name\'s field or says why there is nothing to save, and Esc leaves the name, not the panel', () => {
  const bar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), start = bar.indexOf('  #liqLooks('), body = bar.slice(start, bar.indexOf('\n  }\n', start));
  assert.doesNotMatch(body, /disabled/);
  assert.match(body, /Saved already as \{name\}\./);
  assert.match(body, /Six looks at most: remove one to save another\./);
  assert.match(body, /dataset\.escape/);
  assert.match(fs.readFileSync('src/app/ui.ts', 'utf8'), /dataset\.escape !== undefined && root\.contains\(event\.target\)\) return;/);
});

test('Cell details pins the Liquidations reading: the card, its menu row and a click On hover take the layer, and a flip lets it go', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  const body = (name: string): string => { const start = heat.indexOf(`  ${name}(`); assert.ok(start > 0, name); return heat.slice(start, heat.indexOf('\n  }\n', start)); };
  assert.match(body('#cardAt'), /state\.layer === 'liquidation'\) return this\.#liqHeatLines\(t, price\) !== null/);
  assert.match(body('#paintPinned'), /state\.layer !== pin\.layer/);
  assert.match(body('#paintPinned'), /pin\.layer === 'liquidation'\) \{ this\.#paintLiqPin/);
  assert.match(body('openCellCard'), /layer: this\.store\.state\.layer/);
  assert.match(heat, /else if \(heat && !touch && mode === 'hover' && !onLevels\) this\.#heatBoxAt = \{ x, y \};/);
  assert.match(body('#paintLiqPin'), /One position can add both a liquidation and a stop\./);
});

test('the map\'s gaps: a hole between snapshots, one that runs past the view, and stops alone before the liquidations are in', () => {
  const M = 60_000, cap = 5 * M, snap = (m: number): { asOf: number; createdAt: number } => ({ asOf: m * M, createdAt: m * M + 35 * M });
  const liq = { liq: true, stops: false, takes: false, group: 'all' } as const, stops = { ...liq, liq: false, stops: true };
  const source = (rows: readonly { asOf: number; createdAt: number }[], holds: (view: typeof liq | typeof stops, from: number, to: number) => boolean = () => true, asked: unknown[] = []): LiqGapSource =>
    ({ rows: (_t0, t1, of) => { asked.push(['rows', t1 / M, of.liq]); return rows; }, holds: (of, from, to) => holds(of as typeof liq, from, to), ensure: (_t0, _t1, of) => { asked.push(['ensure', of.liq]); } });
  const said = (gaps: readonly { from: number; to: number; provider: boolean; drawn: boolean }[]): [number, number, boolean, boolean][] => gaps.map(g => [g.from / M, g.to / M, g.provider, g.drawn]);
  const shown = [0, 5, 10, 60, 65].map(snap);
  // Between 10 and 60 nothing stood after 15: the liquidations' own rows are there and say nothing came. Never drawn alone (no fill on the map).
  assert.deepEqual(said(liqMapGaps(liq, shown, source(shown), { t0: 0, t1: 70 * M, now: 70 * M, capMs: cap, closedTo: -Infinity })), [[15, 60, true, false]]);
  // Before the closed stretch's end nothing is a gap; a view that ends inside a snapshot's stand has none.
  assert.deepEqual(said(liqMapGaps(liq, shown, source(shown), { t0: 0, t1: 70 * M, now: 70 * M, capMs: cap, closedTo: 40 * M })), [[40, 60, true, false]]);
  assert.deepEqual(liqMapGaps(liq, shown.slice(0, 3), source(shown.slice(0, 3)), { t0: 0, t1: 12 * M, now: 12 * M, capMs: cap, closedTo: -Infinity }), []);
  // The view's own rows stop short of its end: rows past it are read (two days on), to see what ends the gap.
  const asked: unknown[] = [], early = [0, 5, 10].map(snap);
  assert.deepEqual(said(liqMapGaps(liq, early, source([...early, snap(80)], undefined, asked), { t0: 0, t1: 30 * M, now: 100 * M, capMs: cap, closedTo: -Infinity })), [[15, 80, true, false]]);
  assert.deepEqual(asked[0], ['rows', 30 + 2 * 24 * 60, true]);
  // Those later days not loaded yet: a hole inside the view is still found, and nothing is said past the last row held.
  const holed = [0, 5, 10, 25].map(snap);
  assert.deepEqual(said(liqMapGaps(liq, holed, source(holed), { t0: 0, t1: 40 * M, now: 100 * M, capMs: cap, closedTo: -Infinity })), [[15, 25, true, false]]);
  // Stops alone: the liquidations are asked for once there is a gap, and until they are in it is the recording's gap.
  const waits: unknown[] = [];
  assert.deepEqual(said(liqMapGaps(stops, shown, source(shown, view => !view.liq ? true : false, waits), { t0: 0, t1: 70 * M, now: 70 * M, capMs: cap, closedTo: -Infinity })), [[15, 60, false, false]]);
  assert.deepEqual(waits, [['ensure', true]]);
  assert.deepEqual(said(liqMapGaps(stops, shown, source(shown), { t0: 0, t1: 70 * M, now: 70 * M, capMs: cap, closedTo: -Infinity })), [[15, 60, true, false]]);
});

test('the Go to note names where the levels begin under the Liquidations layer', () => {
  const bar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), main = fs.readFileSync('src/app/main.ts', 'utf8');
  assert.match(bar, /liqLayer && levels !== null \? t\('Liquidation levels are recorded from \{time\}\.'/);
  assert.match(main, /levels: currentCoin\(\)\.coin === 'BTC' && liqLevelsUrl\(\) \? sharedLiqHistory\(\)\.index\?\.first \?\? null : null/);
});

const column = (o: Partial<LiqChoice> = {}): LiqChoice => ({ liq: true, stops: false, takes: false, group: 'all', ...o });
test('Same as the levels column: the column\'s kinds and traders, and what the map cannot draw said in its caption', () => {
  const d = LIQ_MAP_DEFAULTS;
  // Agreeing: no aside, no partner under Everyone.
  let s = liqMapShown(d, column(), true, false);
  assert.deepEqual(s.view, FREE_VIEW); assert.equal(s.partner, null); assert.deepEqual(s.asides, []);
  assert.equal(liqMapCaption(s), 'Liquidations · Everyone');
  // Take profits beside the curve are left out, and said; alone they are drawn.
  s = liqMapShown(d, column({ stops: true, takes: true }), true, false);
  assert.deepEqual(s.view, { liq: true, stops: true, takes: false, group: 'all' });
  assert.deepEqual(s.asides, ['column also shows take profits']);
  s = liqMapShown(d, column({ liq: false, takes: true }), true, false);
  assert.deepEqual(s.view, { liq: false, stops: false, takes: true, group: 'all' }); assert.deepEqual(s.asides, []);
  // A split of traders: the traders saved in the column (the last single picture; everyone's at first), with the split named.
  s = liqMapShown(d, column({ split: 'pnl', group: 'profitable' }), true, false);
  assert.equal(s.view.group, 'profitable'); assert.equal(s.partner?.group, 'losing');
  assert.equal(liqMapCaption(s), 'Liquidations · +PnL (column shows +PnL | −PnL)');
  s = liqMapShown(d, column({ split: 'cohorts' }), true, false);
  assert.equal(s.view.group, 'all'); assert.match(liqMapCaption(s), /\(column shows Everyone \| \+PnL \| −PnL\)$/);
  assert.equal(liqMapCaption(s, true), 'Liquidations · Everyone', 'a map without a column (a phone\'s) names itself alone');
  // Liquidations | Stops: both added up, said.
  s = liqMapShown(d, column({ stops: true, split: 'kinds' }), true, false);
  assert.deepEqual(s.view, { liq: true, stops: true, takes: false, group: 'all' }); assert.equal(s.asides.length, 1);
  // The map's own: the column does not count.
  s = liqMapShown({ ...d, same: false, kind: 'stops', group: 'losing' }, column({ split: 'pnl' }), true, false);
  assert.deepEqual(s.view, { liq: false, stops: true, takes: false, group: 'losing' }); assert.deepEqual(s.asides, []); assert.equal(s.partner?.group, 'profitable');
  // Without Plus: everyone's liquidations, what is kept said, no aside.
  s = liqMapShown(d, column({ stops: true }), false, false);
  assert.deepEqual(s.view, FREE_VIEW); assert.equal(s.heldNote, 'Stops in the history are part of Plus.'); assert.equal(s.partner, null);
  assert.equal(liqMapShown({ ...d, same: false, group: 'profitable' }, column(), false, false).heldNote, 'Trader groups in the history are part of Plus.');
  assert.equal(liqMapShown(d, column(), false, false).heldNote, null);
});

test('a kind or traders chosen on the map ends the matching; the one drawn, or a paid one without Plus, changes nothing', () => {
  const drawn = { view: { liq: true, stops: false, takes: false, group: 'profitable' as const }, compare: false }, free = { view: FREE_VIEW, compare: false };
  assert.deepEqual(pressMapShow(drawn, { group: 'losing' }, true), { same: false, kind: 'liq', group: 'losing', compare: false });
  assert.deepEqual(pressMapShow(drawn, { kind: 'both' }, true), { same: false, kind: 'both', group: 'profitable', compare: false });
  assert.equal(pressMapShow(drawn, { group: 'profitable' }, true), null);
  assert.equal(pressMapShow(free, { group: 'losing' }, false), 'plus');
  assert.equal(pressMapShow(free, { kind: 'takes' }, false), 'plus');
  assert.equal(pressMapShow(free, { kind: 'liq' }, false), null);
});

test('+PnL vs −PnL: everyone\'s levels with no partner, Plus only; a kind chosen keeps it, a group ends it, and where it is locked the saved group is drawn', () => {
  const m = { ...LIQ_MAP_DEFAULTS, same: false, group: 'losing' as const, compare: true }, s = liqMapShown(m, column(), true, false);
  assert.equal(s.compare, true); assert.deepEqual(s.view, FREE_VIEW); assert.equal(s.partner, null);
  assert.equal(liqMapCaption(s), 'Liquidations · +PnL vs −PnL');
  assert.equal(liqMapShown({ ...m, same: true }, column(), true, false).compare, false, 'the column\'s traders while it is matched');
  const shut = liqMapShown(m, column(), true, true);
  assert.equal(shut.compare, false); assert.equal(shut.view.group, 'losing');
  assert.equal(liqMapShown(m, column(), false, false).compare, false);
  const free = { view: FREE_VIEW, compare: false };
  assert.deepEqual(pressMapShow(free, { group: 'compare' }, true), { same: false, kind: 'liq', compare: true });
  assert.equal(pressMapShow(free, { group: 'compare' }, true, true), 'plus', 'locked: the press opens Plus and changes nothing');
  assert.equal(pressMapShow(s, { group: 'compare' }, true), null);
  assert.deepEqual(pressMapShow(s, { kind: 'stops' }, true), { same: false, kind: 'stops', compare: true });
  assert.deepEqual(pressMapShow(s, { group: 'all' }, true), { same: false, kind: 'liq', group: 'all', compare: false });
  // Read back from a save: only a true is one.
  assert.equal(readLiqMap({ compare: true }).compare, true); assert.equal(readLiqMap({ compare: 'yes' }).compare, false); assert.equal(readLiqMap({}).compare, false);
});

test('comparing reads the snapshots both groups have, and colours a level by who holds at least twice as much', () => {
  // Everyone's bucket 0 below the price and above it, and the +PnL traders' part of it, over four hours.
  const all = [row(0, { 0: [9e6, 3e6] }), row(H, { 0: [9e6, 3e6] }), row(2 * H, { 0: [9e6, 3e6] })];
  const some = [row(0, { 0: [6e6, 1e6] }), row(2 * H, { 0: [4e6, 0] })];
  const pair = pairRows(all, some);
  assert.deepEqual(pair.all.map(r => r.asOf), [0, 2 * H], 'the snapshot only one list has is no −PnL map');
  assert.equal(pairRows(all, [{ ...some[0]!, mark: some[0]!.mark + 1 }]).all.length, 0);
  assert.equal(pairRows(all, [{ ...some[0]!, cells: { step: 10, long: { k: new Int32Array(0), usd: new Float32Array(0) }, short: { k: new Int32Array(0), usd: new Float32Array(0) } } }]).all.length, 0, 'never a level at its price beside a bucket');
  assert.equal(pairRows([{ ...all[0]!, asOf: 5 }], some).plus[0]!.asOf, 5, 'placed where everyone\'s row is');
  const inp = input(pair.all, { t1: 4 * H, cols: 4 }), g = heatGrid(inp), plus = heatGrid({ ...inp, rows: pair.plus }), lit = heatStrengths(g, 'balanced', inp), who = whoHolds(g, plus, lit.side);
  const at = (c: number, side: 1 | 2): number => { for (let j = 0; j < g.cells; j++) if (lit.side[c * g.cells + j] === side && lit.alpha[c * g.cells + j]! > 0) return who[c * g.cells + j]!; return -1; };
  assert.deepEqual([at(0, 1), at(0, 2)], [1, 2], 'two thirds is twice as much; one third leaves twice as much to the others');
  assert.deepEqual([at(2, 1), at(2, 2)], [3, 2], '4 of 9 is mixed; none of it is all the others\'');
  who.forEach((w, i) => assert.equal(w > 0, lit.side[i]! > 0));
  // The pointer names both amounts, and which is more.
  const heat = { grid: g, input: inp, takesAlone: false, sides: 'both' as const, pool: null, plus };
  const drawn = { view: FREE_VIEW, caption: 'x' } as LiqScaleDrawn, mark = all[0]!.mark, read = liqMapReading(heat, drawn, H / 2, mark * 0.9999, false)!;
  const said = read.lines.map(l => `${l.label ?? ''} ${l.text}`.trim());
  assert.ok(said.includes('Longs · +PnL $6M') || said.some(l => /^Longs · \+PnL .*6/.test(l)), said.join('; '));
  assert.ok(said.some(l => /^Longs · −PnL .*3/.test(l)) && said.some(l => /^\+PnL: 2.*× as much as −PnL$/.test(l)), said.join('; '));
  // A Range box: the two groups' parts of the same sum.
  const sum = liqBoxSum(heat, 0, H, inp.p0, inp.p1, null);
  assert.ok(Math.abs(sum.plus! / (sum.long + sum.short) - 7 / 12) < 1e-6);
  assert.equal(liqBoxSum({ ...heat, plus: null }, 0, H, inp.p0, inp.p1, null).plus, undefined);
});

test('Sides keeps one side: the longs\' levels below the price, their take profits above it', () => {
  assert.equal(keptArray('both', false), null);
  assert.equal(keptArray('longs', false), 'long'); assert.equal(keptArray('shorts', false), 'short');
  assert.equal(keptArray('longs', true), 'short'); assert.equal(keptArray('shorts', true), 'long');
  const inp = input([row(0, { 3: [2e6, 5e6] })], { t1: H, cols: 1 }), g = heatGrid(inp);
  keepSides(g, 'longs', false);
  assert.ok(sum(g.long) > 0); assert.equal(sum(g.short), 0);
  // One side alone is scaled on that side: the shorts' larger bucket no longer sets the top.
  const both = heatStrengths(heatGrid(inp), 'balanced', inp), longs = heatStrengths(g, 'balanced', inp);
  assert.ok(longs.max < both.max, `${longs.max} < ${both.max}`);
});

test('+PnL and −PnL share one scale: a wall in one group alone sets the same amounts for both', () => {
  // Twenty half-hourly snapshots, the same small levels in both groups, and a wall in the +PnL traders' alone.
  const rows = (wall: boolean): LiqRow[] => Array.from({ length: 20 }, (_, k) => row(k * 1_800_000, { 2: [3e5, 2e5], 5: [1e5, 4e5], 9: [wall && k % 4 === 0 ? 5e7 : 2e5, 1e5] }));
  const inp = (r: LiqRow[]): HeatInput => input(r, { t1: 10 * H, cols: 60, cells: 300 });
  const pi = inp(rows(true)), li = inp(rows(false)), pg = heatGrid(pi), lg = heatGrid(li);
  const scaleOf = (x: { med: number; top: number; max: number; floor: number }) => ({ med: x.med, top: x.top, max: x.max, floor: x.floor });
  const plus = heatStrengths(pg, 'balanced', pi, null, lg), minus = heatStrengths(lg, 'balanced', li, null, pg);
  assert.deepEqual(scaleOf(plus), scaleOf(minus));
  // Alone each would be on its own scale: the −PnL traders' top far below the wall.
  assert.ok(heatStrengths(lg, 'balanced', li).max < plus.max);
  // The drawn group's cells alone are lit: the −PnL map has no wall.
  const wallCell = pg.long.indexOf(Math.max(...pg.long));
  assert.ok(plus.alpha[wallCell]! > 0.5 && !(minus.alpha[wallCell]! > 0.5));
  // Steps on the pooled median too; Local keeps each group's own.
  assert.equal(heatStrengths(pg, 'steps', pi, null, lg).med, heatStrengths(lg, 'steps', li, null, pg).med);
  const lp = heatStrengths(pg, 'local', pi, null, lg), lo = heatStrengths(pg, 'local', pi);
  assert.deepEqual(scaleOf(lp), scaleOf(lo));
});

test('the pointer reads both PnL groups at one snapshot on their shared scale, only where comparing groups is open', () => {
  // +PnL drawn: $2M of longs in bucket 10 (0.3125 % to 0.34375 % under the mark); −PnL holds $1M there. 99,670 reads bucket 10.
  const plus = input([row(0, { 10: [2e6, 0] })], { t1: H, cols: 4 }), minus = input([row(0, { 10: [1e6, 0] })], { t1: H, cols: 4 });
  const drawn = { view: { liq: true, stops: false, takes: false, group: 'profitable' }, caption: 'Liquidations · +PnL' } as unknown as LiqScaleDrawn;
  const picture = (other: HeatInput): LiqHeatPicture => ({ grid: sidesGrid(plus, 'both', false), input: plus, takesAlone: false, sides: 'both', pool: { grid: null, input: other, group: 'losing' } });
  const open = picture(minus), read = liqMapReading(open, drawn, H / 2, 99_670, false)!;
  assert.ok(open.pool!.grid, 'the other group\'s grid is made when first read');
  const labels = read.lines.map(l => l.label ?? l.text);
  assert.equal(labels[0], 'Liquidations · +PnL');
  assert.ok(labels.includes('Longs · +PnL') && labels.includes('Longs · −PnL'), labels.join(' / '));
  assert.ok(read.lines.some(l => /^\+PnL: .+ as much as −PnL$/.test(l.text)), 'the group with more leads the comparison');
  // Locked: the drawn group alone, named plainly.
  const shut = liqMapReading(picture(minus), drawn, H / 2, 99_670, true)!.lines.map(l => l.label ?? l.text);
  assert.ok(shut.includes('Longs') && !shut.some(l => /PnL$/.test(l) && l.startsWith('Longs ·')), shut.join(' / '));
  // The other group's snapshot there is another one (it missed this one): no comparison under one snapshot time.
  const later = input([row(H / 4, { 10: [1e6, 0] })], { t1: H, cols: 4 });
  const apart = liqMapReading(picture(later), drawn, H / 2, 99_670, false)!.lines.map(l => l.label ?? l.text);
  assert.ok(apart.includes('Longs') && !apart.includes('Longs · −PnL'), apart.join(' / '));
  // One side shown: the hidden side reads nothing.
  const longsOnly: LiqHeatPicture = { ...picture(minus), sides: 'shorts', grid: sidesGrid(plus, 'shorts', false) };
  assert.equal(liqMapReading(longsOnly, drawn, H / 2, 99_670, false), null);
});

test('Each moment draws every snapshot against its own largest level, the other PnL group\'s snapshot of that time counted in', () => {
  // A busy hour ($10M wall) then a quiet one ($1M at the same bucket): over the whole view the quiet hour is a tenth; each moment, the same.
  const rows = [row(0, { 40: [10e6, 0] }), row(H, { 40: [1e6, 0] })], o = { t1: 2 * H, cols: 2 };
  const colMax = (g: ReturnType<typeof heatGrid>, c: number): number => Math.max(...g.long.slice(c * g.cells, (c + 1) * g.cells));
  const whole = heatGrid(input(rows, o)), each = heatGrid(input(rows, { ...o, perMoment: true }));
  assert.ok(Math.abs(colMax(whole, 1) / colMax(whole, 0) - 0.1) < 1e-6);
  assert.ok(Math.abs(colMax(each, 1) / colMax(each, 0) - 1) < 1e-6 && colMax(each, 0) <= 1 && colMax(each, 0) > 0.5, `${colMax(each, 0)}`);
  // A level under the Lanes' floor in dollars is left out of the moment (it would not be drawn): alone, the snapshot draws nothing.
  const thin = heatGrid(input([row(0, { 40: [LANE_FLOOR * 0.2, 0] })], { t1: H, cols: 1, perMoment: true }));
  assert.equal(sum(thin.long), 0);
  // The other group holds $4M at that time where this one holds $2M: this one's largest draws at half of the shared moment's.
  const mine = [row(0, { 40: [2e6, 0] })], theirs = [row(0, { 40: [4e6, 0] })];
  const alone = heatGrid(input(mine, { t1: H, cols: 1, perMoment: true })), shared = heatGrid(input(mine, { t1: H, cols: 1, perMoment: true, momentWith: theirs }));
  assert.ok(Math.abs(Math.max(...shared.long) / Math.max(...alone.long) - 0.5) < 1e-6);
  // Under Each moment nothing is held and no floor applies (the shades are shares, not amounts).
  const st = heatStrengths(each, 'balanced', input(rows, { ...o, perMoment: true }), { med: 5e5, top: 5e6, max: 1e7, floor: LANE_FLOOR });
  assert.equal(st.floor, 0); assert.ok(st.med < 1);
});

test('Each side scales the longs and the shorts on their own, a cell lit by the side stronger on its own scale', () => {
  // The longs hold $10M walls, the shorts $200k: on one scale the shorts barely show; each on its own, their largest is as strong.
  const at: Record<number, [number, number]> = {};
  for (let i = 0; i < 160; i += 4) at[i] = [i % 16 === 0 ? 10e6 : 1e6, i % 16 === 0 ? 2e5 : 2e4];
  const rows = [row(0, at)], o = { t1: H, cols: 1, p0: 95_000, p1: 105_000, cells: 1000 };
  const g = heatGrid(input(rows, o));
  const strongest = (st: ReturnType<typeof heatStrengths>, s: 1 | 2): number => Math.max(0, ...[...st.alpha].filter((_, i) => st.side[i] === s));
  const shared = heatStrengths(g, 'balanced', input(rows, o)), each = heatStrengths(g, 'balanced', input(rows, { ...o, eachSide: true }));
  assert.equal(shared.short ?? null, null);
  assert.ok(each.short && each.short.med > 0 && each.short.med < each.med, 'the shorts\' own scale is below the longs\'');
  assert.ok(strongest(shared, 2) < strongest(shared, 1) / 2, `shared: shorts ${strongest(shared, 2)}, longs ${strongest(shared, 1)}`);
  assert.ok(Math.abs(strongest(each, 2) - strongest(each, 1)) < 0.05, `each: shorts ${strongest(each, 2)}, longs ${strongest(each, 1)}`);
  // A scale held on one scale is not used on two (Hold is let go when Side scale changes).
  const held = heatStrengths(g, 'balanced', input(rows, { ...o, eachSide: true }), shared);
  assert.ok(held.short && Math.abs(held.short.med - each.short.med) < 1e-9);
});

test('review regressions: outage cap with nextAsOf, coarse-zoom exact reading, shorts-only Each-side Hold, and single-side Each-moment', () => {
  // 1. Outage look-ahead: snapshot at hour 0, next at hour 6, viewport ending at hour 4 -> capped at 90m, hour 3.5 reads null.
  const outage = heatGrid(input([row(0, { 0: [1e6, 0] })], { t0: 0, t1: 4 * H, cols: 8, now: 10 * H, nextAsOf: 6 * H }));
  assert.equal(outage.cover[7], 0, 'capped past outage');
  assert.equal(outage.heldFrom, null, 'not the live tail when nextAsOf exists');
  assert.equal(heatReading(outage, EDGES, 3.5 * H, 99_990), null);

  // 2. Coarse-zoom exact reading: 1 column [0, 60m], rows at 0 ($1M) and 40m ($3M) -> at 50m reads $3M (not majority row $1M).
  const coarse = heatGrid(input([row(0, { 0: [1e6, 0] }), row(40 * 60_000, { 0: [3e6, 0] })], { t0: 0, t1: H, cols: 1, now: H }));
  assert.equal(heatReading(coarse, EDGES, 50 * 60_000, 99_990)?.bucket, 3e6);
  // Partially filled column: uncovered time inside the same column returns null.
  const partial = heatGrid(input([row(0, { 0: [1e6, 0] })], { t0: 0, t1: 3 * H, cols: 1, now: 3 * H, nextAsOf: 6 * H }));
  assert.equal(heatReading(partial, EDGES, 2.5 * H, 99_990), null);

  // 3. Shorts-only Each-side Hold stays held when panning to a larger shorts window.
  const smallShorts = heatGrid(input([row(0, { 0: [0, 1e6] })], { t1: H, cols: 1 }));
  const smallScale = heatStrengths(smallShorts, 'balanced', input([row(0, { 0: [0, 1e6] })], { t1: H, cols: 1, eachSide: true }));
  assert.equal(smallScale.med, 0);
  assert.ok((smallScale.short?.med ?? 0) > 0);
  const bigShorts = heatGrid(input([row(0, { 0: [0, 5e6] })], { t1: H, cols: 1 }));
  const heldShorts = heatStrengths(bigShorts, 'balanced', input([row(0, { 0: [0, 5e6] })], { t1: H, cols: 1, eachSide: true }), smallScale);
  assert.equal(heldShorts.heldApplied, true);
  assert.equal(heldShorts.short?.med, smallScale.short?.med);

  // 4. Single-side Each-moment normalization ignores the hidden $10M short when only longs are shown.
  const asym = [row(0, { 40: [1e6, 10e6] })];
  const bothSides = sidesGrid(input(asym, { t1: H, cols: 1, perMoment: true }), 'both', false);
  const longsOnly = sidesGrid(input(asym, { t1: H, cols: 1, perMoment: true }), 'longs', false);
  assert.ok(Math.abs(Math.max(...longsOnly.long) / Math.max(...bothSides.long) - 10) < 1e-5, `expected 10x higher without hidden short, got ${Math.max(...longsOnly.long)} vs ${Math.max(...bothSides.long)}`);
});

// The Levels control's Scales section (levels-look.ts) and the rules it chooses between (liq-math.ts): bar length, lane shading and the
// take profits' scale, every choice free, saved in the levels' setting and read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Store, initialState } from '../src/app/store.ts';
import { createLevelsControl, lookChoices } from '../src/app/levels-control.ts';
import { profileShades, shadedBandStyle } from '../src/app/liq-split.ts';
import { readLiqLevels } from '../src/app/liq-url.ts';
import { fitScale, localStrength, localStrengths, positiveMedian, steadyScale, stepStrength, stepsHeat, type ShadeRow } from '../src/app/liq-math.ts';
import { lanesHeat, standingHeat, type LiqRow } from '../src/app/liq-levels.ts';
import { barSample, laneSample, LANE_SAMPLE, lookChange, lookSummary, lookValue, lookWords, takeSample } from '../src/app/levels-look.ts';
import { setLanguage, t, tc } from '../src/app/i18n.ts';
import { FakeElement, FakePage } from './fake-dom.mts';

const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

test('Fit view puts the largest row in view at four fifths; Steady also counts the rows near the view', () => {
  assert.equal(fitScale(80), 100);
  assert.equal(fitScale(0), 1, 'never below 1');
  assert.equal(steadyScale(160, 80), 200, 'a larger row near the view sets the steady ruler');
  assert.equal(steadyScale(40, 80), 100, 'never shorter than the view\'s own');
  const steady = barSample(false), fit = barSample(true);
  assert.ok(Math.max(...fit.in) > Math.max(...steady.in), 'the picture\'s bars grow under Fit view');
  assert.ok(Math.abs(Math.max(...fit.in) - 0.8) < 1e-9 && Math.abs(steady.out - 0.8) < 1e-9, 'the largest counted row at four fifths in both');
  assert.equal(fit.out, 1, 'the row out of view is cut at the width under Fit view, which does not count it');
});

test('Steps grades a row by its multiple of the median row, the same at every zoom', () => {
  const m = 2e5;
  assert.equal(stepStrength(m / 10, m), 0, 'under a ninth of the median row: not drawn');
  assert.equal(stepStrength(0, m), 0); assert.equal(stepStrength(m, 0), 0, 'no median: nothing');
  assert.equal(stepStrength(m / 2, m), 0.05, 'to the median: the first shade');
  for (const [k, shade] of [[2, 0.16], [5, 0.32], [15, 0.52], [45, 0.72], [200, 0.88]] as const) assert.ok(Math.abs(stepStrength(k * m, m) - shade) < 1e-12, `${k}× the median: ${shade}`);
  // Each edge a blend: no jump of a whole shade where a pan moves the median a little.
  for (const at of [1, 3, 9, 27, 81]) assert.ok(Math.abs(stepStrength(at * m * 1.001, m) - stepStrength(at * m * 0.999, m)) < 0.01, `smooth at ${at}×`);
  const rows = Array.from({ length: 300 }, (_, i) => 3e3 * 1.04 ** i);
  for (let i = 1; i < rows.length; i++) assert.ok(stepStrength(rows[i]!, m) >= stepStrength(rows[i - 1]!, m), 'never weaker for more dollars');
  for (const k of [0.1, 7, 50]) {
    const heat = stepsHeat(rows, 0), scaled = stepsHeat(rows.map(v => v * k), 0);
    for (const v of rows) assert.ok(Math.abs(scaled(v * k) - heat(v)) < 1e-12, `the same strength with every row ×${k}`);
  }
});

/** A lane of rows 0.1 % of the price apart (each row's middle), from $100,000 up. */
const lane = (values: readonly number[]): ShadeRow[] => values.map((v, i) => ({ p: 100_000 * (1 + 0.001 * i), long: v, short: 0 }));

test('Local measures each row against the rows around it', () => {
  const m = 1e6;
  assert.equal(localStrength(2e6, 1e6, m), 0.04, 'twice an ordinary row or less: faint');
  assert.ok(Math.abs(localStrength(4e6, 1e6, m) - 0.32) < 1e-12 && Math.abs(localStrength(8e6, 1e6, m) - 0.60) < 1e-12 && Math.abs(localStrength(16e6, 1e6, m) - 0.88) < 1e-12);
  assert.equal(localStrength(1e5, 1e4, m), 0, 'under a ninth of the median row in view: not drawn, however it stands out');
  // The same $10M row among $1M rows and among $8M rows.
  const quiet = localStrengths(lane([1e6, 1e6, 1e6, 1e6, 1e6, 1e7, 1e6, 1e6, 1e6, 1e6, 1e6]), m).long, busy = localStrengths(lane([8e6, 8e6, 8e6, 8e6, 8e6, 1e7, 8e6, 8e6, 8e6, 8e6, 8e6]), m).long;
  assert.ok(Math.abs(quiet[5]! - (0.04 + 0.84 * Math.log2(5) / 3)) < 1e-12, 'among $1M rows it stands out');
  assert.equal(busy[5], 0.04, 'among $8M rows it is ordinary');
  assert.ok(quiet.every((s, i) => i === 5 || s === 0.04), 'its neighbours stay faint');
  // Fewer than five neighbours within half a percent: against the median row in view.
  const sparse = localStrengths([{ p: 100_000, long: 8e6, short: 0 }, { p: 100_100, long: 1e6, short: 0 }, { p: 102_000, long: 1e6, short: 0 }], m).long;
  assert.ok(Math.abs(sparse[0]! - (0.04 + 0.84 * 2 / 3)) < 1e-12, 'eight times the median: 0.60');
  // An ordinary row never below half the median row in view, so a thin stretch of crumbs does not light every row in it.
  const thin = localStrengths(lane([2e5, 2e5, 2e5, 2e5, 2e5, 2e6, 2e5, 2e5, 2e5, 2e5, 2e5]), m).long;
  assert.ok(Math.abs(thin[5]! - (0.04 + 0.84 * Math.log2(2) / 3)) < 1e-12, 'its $200K neighbours read as $500K');
  // Each side against its own: a long row is no neighbour of a short one.
  const sides = localStrengths(lane([1e6, 1e6, 1e6, 1e6, 1e6, 0, 1e6, 1e6, 1e6, 1e6, 1e6]).map((r, i) => i === 5 ? { ...r, short: 1e7 } : r), m);
  assert.ok(Math.abs(sides.short[5]! - (0.04 + 0.84 * Math.log2(5) / 3)) < 1e-12, 'a short row with no shorts around it is measured against the median row');
  assert.ok(sides.long.every((s, i) => i === 5 ? s === 0 : s === 0.04), 'the longs around it, ordinary among themselves');
  // In any order, the same answer for each row; the same at every zoom.
  const values = Array.from({ length: 60 }, (_, i) => 1e5 * (1 + ((i * 37) % 11)) * (i % 13 === 0 ? 12 : 1)), base = localStrengths(lane(values), positiveMedian(values)).long;
  const order = values.map((_, i) => i).sort((a, b) => ((a * 7919) % 61) - ((b * 7919) % 61)), shuffled = localStrengths(order.map(i => lane(values)[i]!), positiveMedian(values)).long;
  order.forEach((i, j) => assert.equal(shuffled[j], base[i]));
  for (const k of [0.1, 7, 50]) {
    const scaled = localStrengths(lane(values.map(v => v * k)), positiveMedian(values) * k).long;
    scaled.forEach((s, i) => assert.ok(Math.abs(s - base[i]!) < 1e-12, `the same strength with every row ×${k}`));
  }
});

test('a zoomed-in view (rows a median of $111K) keeps its rows apart under Steps and Local', () => {
  // ±2.5 %: small rows, a few clusters of ten to twenty times the median.
  const values = Array.from({ length: 160 }, (_, i) => [37, 38, 39, 90, 91, 140].includes(i) ? 1.8e6 + 2e5 * (i % 3) : 6e4 + 9e4 * (((i * 53) % 17) / 16));
  const med = positiveMedian(values), steps = values.map(v => stepStrength(v, med)), local = localStrengths(lane(values), med).long;
  assert.ok(med > 9e4 && med < 1.3e5, 'a median near $111K');
  assert.ok([37, 90, 140].every(i => steps[i]! >= 0.52) && steps.filter(s => s >= 0.52).length === 6, 'the clusters, and only they, three shades up');
  assert.ok(new Set(steps.map(s => s.toFixed(2))).size >= 4, 'the ordinary rows in more than one shade');
  assert.ok([90, 140].every(i => local[i]! >= 0.6), 'a cluster alone among small rows lights under Local');
  assert.ok(local.filter(s => s >= 0.32).length <= 6 && local.filter(s => s > 0 && s <= 0.1).length > 120, 'the ordinary rows faint');
});

test('the Scales pictures differ for each shading, and every sample is drawn by the map\'s own rules', () => {
  const pic = { balanced: laneSample('balanced'), steps: laneSample('steps'), local: laneSample('local') };
  for (const [a, b] of [['balanced', 'steps'], ['balanced', 'local'], ['steps', 'local']] as const) {
    assert.ok(pic[a].some((v, i) => Math.abs(v - pic[b][i]!) >= 0.2), `${a} and ${b} look different`);
  }
  const big = [8, 9, 10, 11, 12, 13, 14, 15], standout = 3, avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(avg(big.map(i => pic.balanced[i]!)) > 0.5, 'Balanced lights the block of large rows');
  assert.ok(pic.local[standout]! >= 0.6 && big.every(i => pic.local[i]! <= 0.1), 'Local lights the row above its neighbours, not the block alike');
  assert.ok(new Set(pic.steps.filter(v => v > 0).map(v => v.toFixed(2))).size >= 3, 'Steps shows several shades');
  assert.ok(pic.balanced.every((v, i) => LANE_SAMPLE[i] === 0 ? v === 0 : true) && pic.local[LANE_SAMPLE.indexOf(0)] === 0, 'the empty row blank');
  assert.equal(pic.steps.length, LANE_SAMPLE.length);
  assert.ok(takeSample(true).takes < takeSample(false).takes, 'the same scale squeezes the take profits, their own stretches them');
});

test('a lane under Local reads its neighbours half a view past the screen, and each lane its own beside others', () => {
  const row = (i: number, long: number): LiqRow => ({ p0: 1e5 + 100 * i, p1: 1e5 + 100 * (i + 1), long, longIso: long, longWallets: 1, short: 0, shortIso: 0, shortWallets: 0, longTop: 0, shortTop: 0,
    longOne: false, shortOne: false, longFirst: NaN, longGone: -Infinity, longLeft: long, shortFirst: NaN, shortGone: -Infinity, shortLeft: 0 });
  // The view: $1M rows and a $10M row at its top edge; just past it, a block of $6M rows.
  const near = Array.from({ length: 28 }, (_, i) => row(i, i === 19 ? 1e7 : i >= 20 ? 6e6 : 1e6)), rows = near.slice(0, 20);
  const edge = rows[19]!, padded = standingHeat(rows, 1e7, 'local', near), clipped = standingHeat(rows, 1e7, 'local');
  const whole = localStrengths(near.map(r => ({ p: (r.p0 + r.p1) / 2, long: r.longLeft, short: 0 })), positiveMedian(rows.map(r => r.longLeft)));
  assert.equal(padded(edge.longLeft, edge, 'long'), whole.long[19], 'as when the block is in view: a pan that brings it in changes nothing');
  assert.equal(padded(edge.longLeft, edge, 'long'), 0.04, 'beside the $6M block it is ordinary');
  assert.ok(clipped(edge.longLeft, edge, 'long') > 0.6, 'cut at the screen it would light, then go dark as the chart moves');
  assert.equal(standingHeat(rows, 1e7, 'steps', near)(1e6, rows[0], 'long'), stepStrength(1e6, 1e6), 'Steps reads the dollars alone');
  // Two lanes on one strength: one median, each lane's rows against its own neighbours (same prices, other rows).
  const a = Array.from({ length: 20 }, (_, i) => row(i, i === 5 ? 3e7 : 2e6)), b = Array.from({ length: 20 }, (_, i) => row(i, 3e6));
  const shared = lanesHeat([{ rows: a, top: 3e7, near: a }, { rows: b, top: 3e6, near: b }], 'local');
  assert.ok(Math.abs(shared(3e7, a[5], 'long') - (0.04 + 0.84 * Math.min(1, Math.log2(3e7 / 4e6) / 3))) < 1e-12, 'among its own $2M rows');
  assert.equal(shared(3e6, b[5], 'long'), 0.04, 'the other lane\'s row at the same price, among its own $3M rows');
  assert.equal(shared(2e6, row(5, 2e6), 'long'), localStrength(2e6, 3e6, 3e6), 'a row it was not made with: by its dollars against the median row');
});

test('the choices are saved in the levels\' setting, absent for the defaults, and read back; Find gaps reads as Steps', () => {
  assert.deepEqual(lookChange('bars', 'fit'), { barLength: 'fit' });
  assert.deepEqual(lookChange('lanes', 'steps'), { laneShading: 'steps' });
  assert.deepEqual(lookChange('lanes', 'local'), { laneShading: 'local' });
  assert.deepEqual(lookChange('lanes', 'balanced'), { laneShading: undefined });
  assert.deepEqual(lookChange('takes', 'same'), { takesScale: 'same' });
  assert.deepEqual(lookChange('takes', 'own'), { takesScale: undefined });
  assert.deepEqual(lookChange('bars', 'steady'), { barLength: undefined });
  const read = readLiqLevels({ liq: true, barLength: 'fit', laneShading: 'local', takesScale: 'same' });
  assert.equal(read.barLength, 'fit'); assert.equal(read.laneShading, 'local'); assert.equal(read.takesScale, 'same');
  assert.equal(readLiqLevels({ liq: true, laneShading: 'steps' }).laneShading, 'steps');
  assert.equal(readLiqLevels({ liq: true, laneShading: 'gaps' }).laneShading, 'steps', 'a save or link from the day Find gaps stood');
  assert.deepEqual(readLiqLevels(readLiqLevels({ liq: true, laneShading: 'gaps' })), readLiqLevels({ liq: true, laneShading: 'steps' }), 'read back again, the same');
  const odd = readLiqLevels({ liq: true, barLength: 'wide', laneShading: 3, takesScale: 'own' });
  assert.ok(!('barLength' in odd) && !('laneShading' in odd) && !('takesScale' in odd), 'anything else is the default, left out');
  assert.ok(!('laneShading' in readLiqLevels({ liq: true, laneShading: 'balanced' })), 'balanced is the default, left out');
  assert.equal(lookValue(read, 'bars'), 'fit'); assert.equal(lookValue(odd, 'lanes'), 'balanced'); assert.equal(lookValue(read, 'lanes'), 'local');
  assert.equal(lookSummary(read, ['bars', 'lanes', 'takes']), 'Fit view · Local · Same scale');
  assert.equal(lookSummary({ laneShading: 'steps' }, ['lanes']), 'Steps');
  assert.equal(lookSummary({}, ['bars', 'lanes', 'takes']), 'Steady · Balanced · Own scale');
  assert.equal(lookSummary({}, ['bars', 'lanes']), 'Steady · Balanced');
});

test('the Levels control shows Scales for the page\'s own choice, folded, and writes each press', async () => {
  const done = new FakePage().install();
  try {
    const store = new Store({ ...initialState(), liqLevels: readLiqLevels({ liq: true, stops: true, takes: true }) });
    const c = createLevelsControl(store, { locked: () => {} });
    const root = c.root as unknown as FakeElement, sec = root.querySelector('.lv-look-sec')!, fold = sec.querySelector('.lv-fold')!;
    assert.ok(sec && !sec.hidden, 'there');
    assert.equal(fold.getAttribute('aria-expanded'), 'false', 'folded at first');
    assert.equal(sec.querySelector('.lv-fold-sum')!.textContent, 'Steady · Balanced · Own scale');
    fold.click(); await tick();
    assert.equal(fold.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(['balanced', 'steps', 'local'].map(v => sec.querySelector(`[data-look="lanes-${v}"]`)!.textContent), ['Balanced', 'Steps', 'Local'], 'three shadings, the default first');
    sec.querySelector('[data-look="bars-fit"]')!.click(); await tick();
    assert.equal(store.state.liqLevels.barLength, 'fit');
    sec.querySelector('[data-look="lanes-steps"]')!.click(); await tick();
    assert.equal(store.state.liqLevels.laneShading, 'steps');
    sec.querySelector('[data-look="lanes-local"]')!.click(); await tick();
    assert.equal(store.state.liqLevels.laneShading, 'local');
    assert.equal(sec.querySelector('[data-look="lanes-local"]')!.getAttribute('aria-checked'), 'true');
    assert.equal(sec.querySelector('[data-look="lanes-steps"]')!.getAttribute('aria-checked'), 'false');
    sec.querySelector('[data-look="takes-same"]')!.click(); await tick();
    assert.equal(store.state.liqLevels.takesScale, 'same');
    assert.equal(sec.querySelector('.lv-fold-sum')!.textContent, 'Fit view · Local · Same scale');
    assert.equal(sec.querySelector('.lv-fold-name')!.textContent, 'Scales', 'named Scales');
    assert.equal(sec.querySelector('[data-look="bars-fit"]')!.getAttribute('aria-checked'), 'true');
    sec.querySelector('[data-look="bars-steady"]')!.click(); await tick();
    sec.querySelector('[data-look="lanes-balanced"]')!.click(); await tick();
    assert.ok(!store.state.liqLevels.laneShading, 'Balanced is left out');
    assert.ok(!('barLength' in store.state.liqLevels) || store.state.liqLevels.barLength === undefined, 'the default is left out');
    // The take profits' scale only while they stand beside liquidations or stops.
    store.set({ liqLevels: readLiqLevels({ liq: true, stops: false, takes: false }) }); await tick();
    assert.equal((sec.querySelector('.lv-look-row[data-look="takes"]') as FakeElement).hidden, true);
    store.set({ liqLevels: readLiqLevels({ liq: false, stops: false, takes: true }) }); await tick();
    assert.equal((sec.querySelector('.lv-look-row[data-look="takes"]') as FakeElement).hidden, true, 'alone they are the curve, on their own scale');
    c.destroy();
    // The Plus demo's control and a Depth pane's copy draw no column: no section.
    const m = { get: () => readLiqLevels({ liq: true }), set: () => {}, subscribe: () => () => {}, member: () => true };
    assert.equal((createLevelsControl(m, { locked: () => {}, hideSplit: true }).root as unknown as FakeElement).querySelector('.lv-look-sec'), null);
    assert.equal((createLevelsControl(m, { locked: () => {}, depthFrom: 'depth' as never }).root as unknown as FakeElement).querySelector('.lv-look-sec'), null);
  } finally { done(); }
});

test('the map reads the choices where it draws (pinned by source)', () => {
  const pane = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'), stripe = fs.readFileSync('src/app/liq-stripe.ts', 'utf8');
  assert.match(pane, /barLength === 'fit'/);
  assert.match(pane, /fit \? fitScale\(prof\.maxLevel\)/);
  assert.match(pane, /shading: state\.liqLevels\.laneShading \?\? 'balanced'/);
  assert.match(stripe, /laneRows\(rowsOf, 'levels', set\.levels, v, ph, held\.lanes\[i\] \?\? null, o\.shading\)/);
  assert.match(stripe, /laneRows\(src, 'takes', takes, v, ph, held\.takes, o\.shading\)/);
  assert.match(stripe, /lanesHeat\(drawn\.flatMap\(d => d \? \[d\] : \[\]\), o\.shading\)/, 'one strength for every lane: each lane\'s neighbours its own');
  // The paint and the pointer pass the row, so Local's strength is the row's and the box answers only rows painted.
  assert.match(fs.readFileSync('src/app/liq-levels.ts', 'utf8'), /const a = heat\(usd, r, side\)/);
  assert.match(pane, /heat\(r\[`\$\{side\}Left`\], r, side\) > 0/);
});

test('on a phone Scales offers lane shading always and bar length while the column is drawn, never the take profits\' scale', () => {
  const kinds = { liq: true, stops: true, takes: true };
  const withColumn = readLiqLevels({ liq: true, stops: true, takes: true });
  const noColumn = { ...withColumn, column: false }, noLanes = { ...withColumn, laneGroups: [] };
  assert.deepEqual(lookChoices(withColumn, kinds, false), ['bars', 'lanes', 'takes'], 'a computer: all three');
  assert.deepEqual(lookChoices(withColumn, kinds, true), ['bars', 'lanes'], 'a phone: the take profits keep their own scale there');
  assert.deepEqual(lookChoices(withColumn, kinds, true, true), ['lanes'], 'a phone whose map draws strips: they have no bars, so no bar length');
  assert.deepEqual(lookChoices(withColumn, kinds, false, true), ['lanes'], 'a narrow window\'s strips: neither bars nor a take-profit curve');
  assert.deepEqual(lookChoices(noColumn, kinds, true), ['lanes'], 'a phone whose map draws no column: its Liq tab\'s bands still follow the shading');
  assert.deepEqual(lookChoices(noLanes, kinds, false), ['bars', 'takes'], 'a computer with no lanes: no shading to choose');
  assert.deepEqual(lookChoices(noLanes, kinds, true), ['bars', 'lanes'], 'a phone with no lanes: the Liq tab still draws bands');
  assert.deepEqual(lookChoices(withColumn, { liq: false, stops: false, takes: true }, false), ['bars', 'lanes'], 'take profits alone are the curve, on their own scale');
});

test('the phone\'s Liq tab shades its bands by the rule chosen (profileShades, shadedBandStyle)', () => {
  const med = 1e6;
  // Steps: each row by the larger of its sides, on the median row of every column drawn.
  const prof = { row0: 900, step: 100, long: [0, 1e5, 1e6, 3e6, 0], short: [0, 0, 0, 0, 5e6] };
  assert.deepEqual([...profileShades(prof, null, med, 'steps')], [0, 1e5, 1e6, 3e6, 5e6].map(u => stepStrength(u, med)));
  // Local: a row at the range's edge is measured against its neighbours past the range when the wider rows are given.
  const wide = { row0: 896, step: 100, long: Array.from({ length: 11 }, (_, i) => i === 4 ? 16e6 : 8e6), short: new Array<number>(11).fill(0) };
  const edge = { row0: 900, step: 100, long: [16e6, 8e6, 8e6], short: [0, 0, 0] };
  assert.equal(profileShades(edge, wide, med, 'local')[0], localStrength(16e6, 8e6, med), 'among $8M neighbours, twice them: faint');
  assert.equal(profileShades(edge, null, med, 'local')[0], localStrength(16e6, med, med), 'without them, too few neighbours: against the median row');
  assert.ok(profileShades(edge, wide, med, 'local')[0]! < 0.1 && profileShades(edge, null, med, 'local')[0]! > 0.8);
  // The band: nothing where the strength is nothing, the gated band's fill at full strength.
  assert.deepEqual(shadedBandStyle(0, true), { fill: 0, edge: 0, peak: false });
  assert.equal(shadedBandStyle(0.88, true).fill, 0.24);
  assert.equal(shadedBandStyle(0.88, false).fill, 0.18);
  assert.ok(shadedBandStyle(0.88, true).peak && !shadedBandStyle(0.32, true).peak);
});

test('the phone\'s Liq tab follows the shading and opens Scales from its own key (pinned by source)', () => {
  const pane = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8'), css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(pane, /shades \? shadedBandStyle\(shades\[r\] \?\? 0, p\.dark\) : gatedBandStyle\(/, 'Balanced keeps the gated bands');
  assert.match(pane, /toggleLevels\(scales, this\.store, \{ depthFrom: null, scales: true \}\)/);
  assert.match(pane, /row\.classList\.toggle\('keyless', true\)/, 'the key gives way after the kinds\' marks');
  assert.match(css, /\.liq-what\.keyless button\.liq-scales \{ display: none; \}/);
  // Its "More in the guide" goes to the guide's own section.
  assert.match(fs.readFileSync('src/app/levels-control.ts', 'utf8'), /showGuide\('liq-scales'\)/);
  assert.match(fs.readFileSync('src/app/guide/content.ts', 'utf8'), /id: 'liq-scales', title: 'Scales: how the levels are drawn'/);
});

test("the lane shading Local has a word of its own, apart from the clock's Local, which other languages name differently", () => {
  try {
    setLanguage('zh', { 'Local': '本地', 'Local [lane shading]': '局部' });
    assert.equal(lookWords('local').name, '局部');
    assert.equal(t('Local'), '本地');
    setLanguage('de', { 'Local': 'Lokal' });
    assert.equal(lookWords('local').name, 'Local', "a pack without the shading's key shows the English, never the clock's word");
    setLanguage('en');
    assert.equal(tc('Local', 'lane shading'), 'Local');
    for (const code of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
      const pack = JSON.parse(fs.readFileSync(`src/app/i18n/${code}.json`, 'utf8')) as Record<string, unknown>;
      assert.equal(typeof pack['Local [lane shading]'], 'string', `${code} names the shading`);
    }
    assert.match(fs.readFileSync('src/app/toolbar.ts', 'utf8'), /#zoneLocal = el\('button', \{ type: 'button', textContent: t\('Local'\) \}\)/);
  } finally {
    setLanguage('en');
  }
});

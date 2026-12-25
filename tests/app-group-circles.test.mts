import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHECK_BACK_MS, GroupCircles, checksOf, circlesOf, unlitWords, type LitAt } from '../src/app/positions/group-circles.ts';
import { dotAt } from '../src/app/positions/hover.ts';
import { anySeen } from '../src/app/positions/layer.ts';
import { BAND_GROUPS, SIZE_GROUPS, blockIn, dotShown } from '../src/app/positions/model.ts';
import { onPlace } from '../src/app/panes/pane-table.ts';
import { DOT_GROUP, type PositionsDots } from '../src/app/positions/format.ts';
import { barSentence, legendSentence, positionsLegend } from '../src/app/positions/legend.ts';
import { setTimeZone } from '../src/app/format.ts';
import { flowLanes, inLane, laneAt, laneBoxes, laneStrength } from '../src/app/live-lanes.ts';
import type { LiveFlowPick } from '../src/app/live-flows.ts';

const MIN = 60_000, T = 1_790_000_000_000 - 1_790_000_000_000 % MIN;
const band = (index: number, split: 'pnl' | 'size' = 'pnl'): LiveFlowPick => ({ kind: 'band', split, key: `${split}${index}`, index });
const OTHER: LiveFlowPick = { kind: 'other', split: 'pnl' }, PLUS: LiveFlowPick = { kind: 'preset', group: 'profitable' }, MINUS: LiveFlowPick = { kind: 'preset', group: 'losing' }, ALL: LiveFlowPick = { kind: 'preset', group: 'all' };
/** What the files read tell of a circle's trader: all of it; not which of the eight by profit; not the size of the account. */
const ALL_TOLD = { banded: true, sized: true }, NO_BANDS = { banded: false, sized: true }, NO_SIZES = { banded: true, sized: false };
const say = (c: GroupCircles, at: LitAt | null, held: LitAt | null = null, told = ALL_TOLD): boolean => c.say(at, held, told);
const source = (path: string): string => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
/** Circles a minute apart from T at 50, $2,000 each: their groups. */
function dotsWith(rows: readonly { group: number; band: number }[]): PositionsDots {
  const n = rows.length;
  return { day: '', dayStart: T, anchor: { asOf: T, createdAt: T, fetchedAt: T }, n, skipped: 0, t: Float64Array.from(rows, (_, i) => T + i * MIN), price: new Float64Array(n).fill(50), usd: new Float64Array(n).fill(2_000),
    side: new Int8Array(n).fill(1), group: Uint8Array.from(rows, r => r.group), band: Int8Array.from(rows, r => r.band), banded: rows.some(r => r.band >= 0) };
}

test('every lane lights its own circles: +PnL, −PnL, Everyone and each of the sixteen, by all-time profit or by account size; Unlabelled none', () => {
  assert.deepEqual(flowLanes(false, 'pnl', false).map(lane => circlesOf(lane.pick, ALL_TOLD)), ['profitable', 'losing', 'all', null], 'the lanes as the pane draws them');
  // All 8 (Karl, 2026-12-13: "if you activate all 8 and I hover over one row, it does not highlight"): the eight lanes in their order, each its own.
  assert.deepEqual(flowLanes(true, 'pnl', false).map(lane => circlesOf(lane.pick, ALL_TOLD)).filter(g => g !== null), [...BAND_GROUPS]);
  for (let i = 0; i < 8; i++) { assert.equal(circlesOf(band(i), ALL_TOLD), BAND_GROUPS[i]); assert.equal(circlesOf(band(i, 'size'), ALL_TOLD), SIZE_GROUPS[i], `size ${i}`); }
  // By account size too since 2026-12-17, in the order its lanes stand in (the largest accounts on top); its takers in no group as ever.
  assert.deepEqual(flowLanes(true, 'size', false).map(lane => lane.pick.kind === 'band' ? lane.pick.index : -1).filter(i => i >= 0).map(i => SIZE_GROUPS[i]), flowLanes(true, 'size', false).map(lane => circlesOf(lane.pick, ALL_TOLD)).filter(g => g !== null));
  assert.equal(new Set(flowLanes(true, 'size', false).map(lane => circlesOf(lane.pick, ALL_TOLD))).size, 9, 'eight, and none for those in no group');
  // Files that do not tell the eight apart: none of them, never their half; the three, and the other eight, as ever.
  for (let i = 0; i < 8; i++) { assert.equal(circlesOf(band(i), NO_BANDS), null); assert.equal(circlesOf(band(i, 'size'), NO_SIZES), null); assert.equal(circlesOf(band(i), NO_SIZES), BAND_GROUPS[i]); assert.equal(circlesOf(band(i, 'size'), NO_BANDS), SIZE_GROUPS[i]); }
  assert.deepEqual([PLUS, MINUS, ALL, OTHER, null].map(pick => circlesOf(pick, { banded: false, sized: false })), ['profitable', 'losing', 'all', null, null]);
  const dots = dotsWith(Object.values(DOT_GROUP).map(group => ({ group, band: -1 })));
  for (let i = 0; i < dots.n; i++) assert.ok(dotShown(dots, i, 'all'), 'Everyone takes every circle, whatever its group');
  const eight = dotsWith(Array.from({ length: 8 }, (_, i) => ({ group: i < 4 ? 1 : 2, band: i })));
  BAND_GROUPS.forEach((group, i) => { for (let j = 0; j < 8; j++) assert.equal(dotShown(eight, j, group), i === j, `${group} ${j}`); });
  const sized = { ...eight, account: Int8Array.from([7, 6, 5, 4, 3, 2, -1, -2]) };
  SIZE_GROUPS.forEach((group, i) => { for (let j = 0; j < 8; j++) { assert.equal(dotShown(sized, j, group), sized.account[j] === i, `${group} ${j}`); assert.equal(dotShown(eight, j, group), false, 'a file that does not tell it'); } });
});

test('what lights no circle of its own says why, pointed at or held, whatever else is lit meanwhile', () => {
  const unlabelled = unlitWords(OTHER, null, ALL_TOLD), size = unlitWords(band(1, 'size'), null, NO_SIZES), old = unlitWords(band(2), null, NO_BANDS);
  assert.match(unlabelled, /^No circles: these traders were in no group/); assert.equal(size, 'No circles: account sizes are not on record for these days.'); assert.match(old, /only tell \+PnL from −PnL/);
  assert.equal(unlitWords(null, OTHER, ALL_TOLD), unlabelled); assert.equal(unlitWords(null, band(1, 'size'), NO_SIZES), size); assert.equal(unlitWords(null, band(2), NO_BANDS), old);
  for (const pick of [PLUS, MINUS, ALL, band(0), band(7), band(0, 'size'), band(7, 'size')]) assert.equal(unlitWords(pick, null, ALL_TOLD), '');
  assert.equal(unlitWords(OTHER, PLUS, ALL_TOLD), unlabelled, 'the circles held stay lit, and are not Unlabelled\'s'); assert.equal(unlitWords(PLUS, OTHER, ALL_TOLD), '');
  assert.equal(unlitWords(null, null, ALL_TOLD), '');
  assert.match(source('src/app/panes/positions-pane.ts'), /const dark = this\.positions\.drawn \? unlitWords\(pick, held, this\.positions\) : '';/);
});

test('a bar lights the circles of every check that covers it: never none for want of a check inside it', () => {
  // Checks at 10, 34, 58 and 94 minutes: each sees what was opened since the one before.
  const checks = Float64Array.from([10, 34, 58, 94].map(m => T + m * MIN)), bar = (a: number, b: number) => ({ from: T + a * MIN, to: T + b * MIN });
  const of = (a: number, b: number): [number, number] | string | null => { const c = checksOf(checks, bar(a, b)); return c && c !== 'ahead' ? [(c.first - T) / MIN, (c.last - T) / MIN] : c; };
  assert.deepEqual(of(15, 30), [34, 34], 'no check inside: the next, which sees what was opened in it');
  assert.deepEqual(of(30, 45), [34, 58], 'one inside, and the next for what was opened after it');
  assert.deepEqual(of(34, 35), [34, 58], 'a check at the bar\'s own start is its own');
  assert.deepEqual(of(35, 58), [58, 58], 'a bar that ends at a check does not need the one after it');
  assert.deepEqual(of(0, 60), [10, 94], 'a longer bar: all of them');
  assert.equal(of(95, 110), 'ahead', 'after the newest check: not seen yet'); assert.equal(of(94, 109) instanceof Object, true);
  for (let a = 0; a < 94; a += 1) { const c = checksOf(checks, bar(a, a + 15)); assert.ok(c && c !== 'ahead', `${a}`); for (const at of checks) assert.equal(at >= c.from && at < c.to, at >= c.first && at <= c.last); }
  // Every minute of the bar is looked at by one of them.
  for (let a = 0; a < 80; a++) for (let u = a; u < a + 15; u++) { const c = checksOf(checks, bar(a, a + 15)), sees = checks.find(t => t >= T + u * MIN); assert.ok(c && c !== 'ahead' && (sees === undefined || (sees >= c.from && sees < c.to)), `${a} ${u}`); }
  assert.equal(checksOf(new Float64Array(0), bar(0, 15)), null);
  // After a long silence (a day not held) a check is not given to the bars hours before it.
  const gap = Float64Array.from([T, T + 10 * CHECK_BACK_MS]);
  assert.equal(checksOf(gap, bar(15, 30)), null);
  assert.deepEqual(checksOf(gap, { from: T + 9.5 * CHECK_BACK_MS, to: T + 9.6 * CHECK_BACK_MS }), { from: gap[1], to: gap[1]! + 1, first: gap[1], last: gap[1] });
});

test('what is pointed at goes before what is held; a group with no circles of its own leaves the held ones lit', () => {
  const c = new GroupCircles();
  assert.equal(say(c, null), false); assert.equal(c.group, null);
  assert.equal(say(c, { pick: PLUS }), true); assert.equal(c.group, 'profitable');
  assert.equal(say(c, { pick: PLUS }), false, 'the same lane at every frame draws nothing again');
  assert.equal(say(c, { pick: MINUS }, { pick: PLUS }), true); assert.equal(c.group, 'losing');
  assert.equal(say(c, null, { pick: PLUS }), true); assert.equal(c.group, 'profitable', 'back to the one held');
  assert.equal(say(c, { pick: band(2) }, { pick: PLUS }), true); assert.equal(c.group, 'pnl:2', 'one of the eight: its own');
  assert.equal(say(c, { pick: band(3) }, { pick: PLUS }), true); assert.equal(c.group, 'pnl:3');
  assert.equal(say(c, { pick: band(2, 'size') }, { pick: PLUS }), true); assert.equal(c.group, 'size:2', 'one by account size: its own');
  assert.equal(say(c, { pick: band(2, 'size') }, { pick: PLUS }, NO_SIZES), true); assert.equal(c.group, 'profitable', 'where the files do not tell it: those held');
  assert.equal(say(c, { pick: band(2) }, { pick: PLUS }, NO_BANDS), false); assert.equal(c.group, 'profitable', 'so do the eight where the files do not tell them apart');
  assert.equal(say(c, null, { pick: band(2, 'size') }), true); assert.equal(c.group, 'size:2', 'a size group locked stays lit');
  assert.equal(say(c, null, { pick: band(2, 'size') }, NO_SIZES), true); assert.equal(c.group, null);
  assert.equal(say(c, { pick: OTHER }), false); assert.equal(c.group, null, 'nor has Unlabelled: the map stays as it is');
  assert.equal(say(c, { pick: PLUS }), true); assert.equal(say(c, { pick: OTHER }, { pick: PLUS }), false); assert.equal(c.group, 'profitable'); say(c, null);
  assert.equal(say(c, null, null), false);
});

test('the bar read is told apart from the circles: moving along a lane asks for the pointer\'s layer alone', () => {
  const c = new GroupCircles(), bar = { from: T, to: T + MIN }, next = { from: T + MIN, to: T + 2 * MIN }; let bars = 0; c.onBar = () => { bars++; };
  assert.equal(say(c, { pick: PLUS, bar }), true); assert.deepEqual([c.bar, bars], [{ ...bar, held: false }, 1]);
  assert.equal(say(c, { pick: PLUS, bar: next }), false, 'the same circles'); assert.deepEqual([c.bar, bars], [{ ...next, held: false }, 2]);
  assert.equal(say(c, { pick: PLUS, bar: { ...next } }), false); assert.equal(bars, 2, 'the same bar says nothing');
  // Clicked: the same bar, now with its edges; another lane pointed at meanwhile is read in it, its own circles lit.
  assert.equal(say(c, null, { pick: PLUS, bar: next, held: true }), false); assert.deepEqual([c.bar, bars], [{ ...next, held: true }, 3]);
  assert.equal(say(c, { pick: ALL, bar: next, held: true }, { pick: PLUS, bar: next, held: true }), true); assert.deepEqual([c.group, c.bar?.held, bars], ['all', true, 3]);
  assert.equal(say(c, null), true); assert.deepEqual([c.group, c.bar, bars], [null, null, 4]);
});

test('only a bar clicked lights its own circles alone; pointing, at a bar too, lights the whole group\'s (Karl, 2026-12-13)', () => {
  const c = new GroupCircles(), bar = { from: T, to: T + 15 * MIN }, next = { from: T + 15 * MIN, to: T + 30 * MIN }; let bars = 0; c.onBar = () => { bars++; };
  assert.equal(say(c, { pick: PLUS, bar }), true); assert.deepEqual([c.group, c.own], ['profitable', null], 'a bar pointed at, or read by a row, is shaded, and the group is lit whole');
  assert.equal(say(c, { pick: PLUS, bar, own: bar }), true, 'clicked: the rest steps back, the map is drawn again'); assert.deepEqual(c.own, bar); bars = 0;
  assert.equal(say(c, { pick: PLUS, bar: next, own: next }), false, 'another bar: the pointer\'s layer alone'); assert.deepEqual([c.own, bars], [next, 1]);
  assert.equal(say(c, { pick: PLUS, bar: next, own: { ...next } }), false); assert.equal(bars, 1);
  assert.equal(say(c, null, { pick: PLUS, bar: next, held: true, own: next }), false); assert.deepEqual([c.own, c.bar?.held], [next, true], 'clicked: the same ones stay');
  assert.equal(say(c, { pick: MINUS, bar: next, held: true, own: next }, { pick: PLUS, bar: next, held: true, own: next }), true); assert.deepEqual([c.group, c.own], ['losing', next]);
  assert.equal(say(c, { pick: OTHER, bar: next, held: true, own: next }, { pick: PLUS, bar: next, held: true, own: next }), true); assert.deepEqual([c.group, c.own], ['profitable', next], 'Unlabelled has none: those held');
  assert.equal(say(c, null), true); assert.deepEqual([c.group, c.own], [null, null]);
  assert.equal(say(c, { pick: OTHER, bar, own: bar }), false); assert.deepEqual([c.group, c.own, c.bar?.from], [null, null, T], 'the bar is shaded, no circle changes');
  const pane = source('src/app/panes/positions-pane.ts');
  // `only`: a bar is clicked. Wherever else along the lane the pointer is, right of the newest bar too, nothing narrows the group.
  assert.match(pane, /const own = only \? bar : null;/); assert.match(pane, /const only = clicked !== null,/);
  // Over the bars of the lane a group is locked in, that group's; a lane switched off is not pointed at; a time with nothing recorded is a bar too.
  assert.match(pane, /lock && here === onBars && here\.id === lockLane \? lock : here\.pick/); assert.match(pane, /const seen = \(lane: FlowLane \| null\): FlowLane \| null => lane && !hidden\.has\(lane\.id\) \? lane : null;/);
  assert.match(pane, /gap = onBars && !read && slotT !== null \? \{ from: slotT, to: slotT \+ step \} : null/);
  // One the view has left is read by nothing: what is pointed at then lights its own.
  assert.match(pane, /pinned = pinT !== null \? inView\.find\(s => s\.t === pinT\) \?\? null : null;/);
});

test('a bar\'s circles: drawn over the group\'s, dimmed, on the pointer\'s layer, under the legend, and first to answer the pointer', () => {
  const layer = source('src/app/positions/layer.ts'), positions = source('src/app/positions/positions.ts'), map = source('src/app/panes/heat-pane.ts');
  assert.match(layer, /this\.lit = anyLit \|\| \(o\.quiet === true && drawn\.some\(d => d\.pic\.n > 0\)\);/, 'the bubbles step back for as long as a bar is clicked, whatever it lights');
  assert.match(positions, /group: lane \? halfOf\(lane\) : this\.group,/, 'the dimmed ones are the group\'s, or the half of the traders one of the eight is part of');
  const at = ['    this.#paintLink(ctx, state, pw, ph);\n', 'this.positionsBar?.(ctx, pw, ph);', '    this.#paintLegend(ctx, state);\n'].map(call => map.indexOf(call));
  assert.ok(at[0]! > 0 && at[0]! < at[1]! && at[1]! < at[2]!, `${at}`);
  assert.match(source('src/app/main.ts'), /heat\.positionsBar = \(ctx, pw, ph\) => \{ positions\.paintBar\(/);
  const dots = dotsWith([{ group: 1, band: 0 }, { group: 1, band: 2 }]);
  const plot = { t0: T - 100 * MIN, t1: T + 100 * MIN, p0: 0, p1: 100, pw: 200, ph: 200 };
  assert.equal(dotAt([dots], plot, 'profitable', 101, 100)?.i, 1); assert.equal(dotAt([dots], plot, 'profitable', 101, 100, 1, { from: T, to: T + 1 })?.i, 0);
  assert.equal(dotAt([dots], plot, 'profitable', 101, 100, 1, { from: T + 2 * MIN, to: T + 3 * MIN }), null);
  assert.equal(dotAt([dots], plot, 'pnl:0', 101, 100)?.i, 0, 'one of the eight: its own circle, though another lies over it'); assert.equal(dotAt([dots], plot, 'pnl:1', 101, 100), null);
});

test('the legend over a bar\'s circles: when they were first seen, or why none is there', () => {
  setTimeZone('utc');
  const day = Date.UTC(2026, 11, 13), at = (h: number, m: number): number => day + (h * 60 + m) * MIN;
  const said = (first: number, last: number, n = 9, shown = n): string => barSentence({ checks: { first, last }, n, shown });
  assert.equal(said(at(5, 26), at(5, 26)), 'Bright: positions first seen Dec 13 05:26 and still open, not the market orders in the pane.');
  assert.equal(said(at(5, 26), at(5, 26) + 40_000), 'Bright: positions first seen Dec 13 05:26 and still open, not the market orders in the pane.', 'two checks of one minute are one time');
  assert.equal(said(at(5, 2), at(5, 26)), 'Bright: positions first seen Dec 13 05:02–05:26 and still open, not the market orders in the pane.');
  assert.equal(said(at(-1, 50), at(0, 14)), 'Bright: positions first seen Dec 12 23:50–Dec 13 00:14 and still open, not the market orders in the pane.');
  assert.equal(said(at(5, 2), at(5, 26), 0), 'None of these positions was first seen Dec 13 05:02–05:26.');
  assert.equal(said(at(5, 2), at(5, 26), 9, 0), 'The positions first seen Dec 13 05:02–05:26 are outside this view.');
  assert.equal(barSentence({ checks: 'ahead', n: 0, shown: 0 }), 'Positions opened in this bar are not on record yet.');
  assert.equal(barSentence({ checks: 'reading', n: 0, shown: 0 }), 'Loading…'); assert.equal(barSentence({ checks: null, n: 0, shown: 0 }), 'No check of the open positions covers this bar.');
  assert.equal(barSentence({ checks: { first: at(5, 2), last: at(5, 26) }, n: 0, shown: 0, unread: day }), 'No profit groups on record for Dec 13.', 'one of the eight on a day whose file does not name it');
});

test('the legend over a lane\'s circles: whose they are, and that they are not the orders; no shorter than at rest', () => {
  for (const group of ['profitable', 'losing', 'all'] as const) assert.equal(legendSentence(group, true), 'These are positions still open, not the market orders in the pane.');
  assert.ok(legendSentence('profitable').startsWith('+PnL: traders in profit'), 'at rest as before');
  const ctx = { font: '', measureText: (s: string) => ({ width: s.length * 6 }) } as unknown as CanvasRenderingContext2D;
  const palette = { bid: '#00e5c0', ask: '#ff4d5a', text: '#e6e6e6', muted: '#8a8a8a' } as unknown as Parameters<typeof positionsLegend>[1]['palette'];
  const rest = positionsLegend(ctx, { room: 1_400, palette, group: 'profitable' }), lit = positionsLegend(ctx, { room: 1_400, palette, group: 'profitable', lanes: true });
  assert.notEqual(rest, lit, 'laid out apart, though of one group');
  assert.equal(positionsLegend(ctx, { room: 1_400, palette, group: 'profitable' }), rest, 'both kept: the map asks for the two at every pointer move');
  // Moving along the eight: the one at rest stays laid out while the lit ones come and go.
  for (const group of BAND_GROUPS) { positionsLegend(ctx, { room: 1_400, palette, group, lanes: true }); assert.equal(positionsLegend(ctx, { room: 1_400, palette, group: 'profitable' }), rest, group); }
  assert.match(source('src/app/positions/positions.ts'), /height: Math\.max\(lit\.height, rest\.height\)/);
});

test('the circles at rest go while a lane lights another group\'s, and only circles drawn make the marks over them step back', () => {
  const layer = source('src/app/positions/layer.ts');
  assert.match(layer, /ctx\.globalAlpha = o\.quiet \? DIMMED : !active \|\| !anyLit \? 1 : active\.group === undefined \|\| active\.over \? DIMMED : 0;/);
  assert.match(layer, /\|\$\{active\.group \?\? ''\}\|\$\{active\.live \? `\$\{active\.live\.from\}-\$\{active\.live\.to\}` : ''\}`;/, 'another lane\'s circles are another picture');
  assert.match(layer, /group: active\.group \?\? o\.group, palette: o\.palette, lit: true/);
  assert.match(layer, /anyLit = drawn\.some\(d => d\.lit\);/);
  assert.match(source('src/app/positions/positions.ts'), /get circlesLit\(\): boolean \{ return this\.drawn && this\.layer\.lit; \}/);
});

test('while circles are lit the trade bubbles, the squares and the liquidations step back, without their figures, and a circle answers the pointer before them', () => {
  const pane = source('src/app/panes/heat-pane.ts'), part = (from: string, to: string): string => pane.slice(pane.indexOf(from), pane.indexOf(to, pane.indexOf(from)));
  assert.match(pane, /this\.#back = this\.circlesLit\?\.\(\) === true \? STEP_BACK : 1;/);
  const order = ['this.positionsLayer?.(ctx, pw, ph);', 'this.#paintBubbles(ctx, state, pw, ph);', 'this.#paintLiquidations(ctx, state, pw, ph);', 'this.#paintAbsorption(ctx, state, pw, ph);'].map(call => pane.indexOf(call));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!)), `the circles first, then what stands over them, in the same frame: ${order}`);
  for (const [from, to, figures] of [['  #paintAbsorption(', '  /** The threshold each venue', /s\.volume && back === 1/], ['  #paintLiquidations(', '  /** The drawn liquidation', /s\.labels && this\.#dim === 1 && look\.alpha === 1/]] as const) {
    const painter = part(from, to);
    assert.match(painter, /back = this\.#dim/); assert.match(painter, figures);
    for (const [, alpha] of painter.matchAll(/globalAlpha = ([^;]+);/g)) assert.match(alpha!, /back/, `${from} ${alpha}`);
  }
  assert.match(pane, /const absorbed = [^;]*&& !litHere \? this\.#absorptionAt/); assert.match(pane, /const forced = [^;]*&& !litHere \? this\.#diamondAt/);
});

test('nothing in Market orders or Groups lights a trade bubble', () => {
  for (const f of ['src/app/panes/heat-pane.ts', 'src/app/panes/positions-pane.ts', 'src/app/positions/groups-panel.ts', 'src/app/positions/positions.ts', 'src/app/main.ts']) {
    assert.doesNotMatch(source(f), /group-bubbles|GroupBubbles|bubblesLit|\blitNote\b|ensureMinutes/, f);
  }
  assert.ok(!fs.existsSync('src/app/positions/group-bubbles.ts'));
});

test('a click in Market orders: the lane it is on and the bar, let go everywhere together', () => {
  const pane = source('src/app/panes/positions-pane.ts');
  assert.match(pane, /held = clickedPick \?\? lock \?\? seen\(laneById\(this\.#solo\)\)\?\.pick \?\? null,/);
  assert.match(pane, /this\.#moCell = this\.#moPin === null \? null : lane;/);
  for (const line of pane.split('\n').filter(l => /this\.#moPin = null/.test(l))) assert.match(line, /this\.#moCell = null/, line.trim());
  // Everything drawn in a lane takes its strength from the one rule (tested below), the bars of a group locked too.
  assert.match(pane, /const marks: LaneMarks = \{ front, over: onBars\?\.id \?\? onCard\?\.id \?\? panelLane\(true\), locked: lockLane, solo: this\.#solo, clicked: atBar && clicked \? clicked\.id : null, bar: atBar\?\.t \?\? null \};/);
  // A lane pointed at in the Range panel is read over the time selected, not at the bar clicked; its name and its line are the whole lane's, also where a
  // group is locked in it and a bar clicked; and the bars drawn out over a lane are those of the group the chart lights.
  assert.match(pane, /this\.#named \?\? \(onCard \|\| this\.#panelBand\(true\) \? null : this\.#focused\)/, 'the name the keyboard stands on gives way to the mouse');
  assert.match(pane, /const byPanel = !groupPick && !herePick, byCard = byPanel \? onCard : null, atBar = byPanel && \(onCard \|\| panelPick\) \? null : pinned;/);
  // A press leaves the focus on its row of the Range panel, and coming back to the window gives it again: only the keyboard's focus points at a lane.
  assert.match(source('src/app/positions/flow-range-card.ts'), /addEventListener\('focus', \(\) => \{ if \(root\.matches\(':focus-visible'\)\) this\.#previewLane\(lane\.id\); \}\);/);
  // Off the table's lines, whichever way the pointer goes: out of the pane (no time was read there, so the pane draws itself again), or on over the bars.
  assert.match(source('src/app/panes/lower-panes.ts'), /this\.pointer = null; if \(this\.store\.state\.hover\) this\.store\.set\(\{ hover: null \}\); else this\.invalidate\(\);/);
  assert.match(pane, /addEventListener\('pointerleave', \(\) => \{ this\.#line = null; \}\);/); assert.match(pane, /const onLine = this\.pointer && !hv && !cell \?/);
  // A group chosen in the Groups panel goes before the tag a mouse at rest was on last.
  assert.match(pane, /onChoose = \(\) => \{ this\.#named = null; this\.#dropHeld\(\);/);
  // Flow history: with a bar held, a click on what the table says of it is none on the bars behind.
  const sizes = source('src/app/panes/size-history-pane.ts');
  assert.match(sizes, /this\.#table\.owns\(x, \{ y: e\.clientY \}\) \|\| this\.#onLines\(x, y\)\) return;/); assert.match(sizes, /#onLines\(x: number, y: number\): boolean \{ return this\.#shown && onPlace\(this\.#place, x, y\); \}/);
  // So the others are faint inside the selection only while it is that lane the chart lights: not for one switched off, nor once the mouse points elsewhere.
  assert.match(pane, /const litBand: \[number, number\] \| null = byCard && range/); assert.equal(pane.match(/#moCard\.lit\b/g)?.length, 1);
  assert.match(pane, /const herePick = here && \(lock && here === onBars && here\.id === lockLane \? lock : here\.pick\);/);
  assert.match(pane, /const told = pick \?\? panelPick, out = told && lockHost && [^;]* \? told : lock;\n\s*const lockNets = out && lockHost && !samePick\(lockHost\.pick, out\) \? slots\.map\(s => laneFigures\(s, \{ pick: out \}, coins\)\.net\) : null;/);
  assert.match(pane, /laneStrength\(marks, lane\.id, t\)/); assert.match(pane, /const a = \(covers\[j\]!\.dashed \? 0\.6 : 0\.95\) \* strength\(s\.t\);/);
  // Esc lets go of a lane shown alone and of the name it was pressed by, which keeps the keyboard when the names are made again.
  assert.match(pane, /this\.#solo = this\.#named = this\.#focused = null; this\.#laneKey = '';/); assert.match(pane, /if \(!this\.#laying && this\.#focused !== id\)/);
  // The map shades the bar with no pointer on the page: drawn with the pointer's layer of every full drawing, its edges once clicked.
  const map = source('src/app/panes/heat-pane.ts');
  assert.match(map, /this\.#paintPaneBar\(ctx, ph\);/); assert.match(map, /if \(bar\.held\) \{/);
});

test('the lane a height is of: the nearest, so the hairline between two never goes dark', () => {
  const boxes = laneBoxes(120, 4, flowLanes(false, 'pnl', false));
  assert.equal(laneAt([], 10), -1);
  boxes.forEach((b, i) => { assert.equal(laneAt(boxes, b.mid), i); assert.equal(laneAt(boxes, b.y0), i); });
  for (let y = -20; y < 160; y += 0.5) assert.notEqual(laneAt(boxes, y), -1, `${y}`);
  assert.deepEqual([laneAt(boxes, -20), laneAt(boxes, 500)], [0, boxes.length - 1]);
});

test('how strongly a lane is drawn: the one pointed at never behind what is held, whatever is held and whichever way it is pointed at', () => {
  const ids = flowLanes(false, 'pnl', true).map(l => l.id), some = [null, ...ids], T = 1000, other = 2000;
  let cases = 0;
  for (const front of some) for (const over of some) for (const locked of some) for (const solo of some) for (const clicked of some) for (const bar of clicked === null ? [null, T] : [T]) {
    const m = { front, over, locked, solo, clicked, bar }, at = front ?? over, say = JSON.stringify(m), of = (id: typeof ids[number], t: number): number => laneStrength(m, id, t);
    cases++;
    for (const id of ids) {
      assert.ok(of(id, T) > 0 && of(id, T) <= 1 && of(id, other) <= of(id, T), say);
      if (solo !== null) { if (id !== solo) assert.ok(of(id, T) < of(solo, T) || clicked === id || at === id, say); continue; }
      // Read at the bar clicked, or at any time while none is: the lane whose circles are lit is drawn in full, and no lane is stronger.
      if (at !== null) assert.equal(of(at, T), 1, say);
      else if (clicked !== null) assert.equal(of(clicked, T), 1, say);
      else if (locked !== null) assert.equal(of(locked, T), 1, say);
      if (front !== null && id !== front) assert.ok(of(id, T) <= 0.4, say);
    }
    if (at === null && locked === null && solo === null && bar === null) for (const id of ids) assert.equal(of(id, T), 1, say);
  }
  assert.ok(cases > 3000);
});

test('the rows of a lane: itself, or +PnL\'s and −PnL\'s four; none picked out of Everyone', () => {
  const of = (lane: LiveFlowPick): number[] => Array.from({ length: 8 }, (_, i) => i).filter(i => inLane(lane, band(i)));
  assert.deepEqual([of(PLUS), of(MINUS), of(ALL), of(band(6))], [[0, 1, 2, 3], [4, 5, 6, 7], [], [6]]);
  assert.ok(inLane(OTHER, OTHER) && !inLane(PLUS, OTHER) && !inLane(PLUS, band(0, 'size')), 'a size band is of no profit lane');
});

test('what is let go of with what: a clicked bar with its lane, a lane alone with its view, and nothing held by a pane out of sight', () => {
  const pane = source('src/app/panes/positions-pane.ts');
  assert.match(pane, /if \(this\.#moCell !== null && !lanes\.some\(l => l\.id === this\.#moCell\)\) \{ this\.#moPin = null; this\.#moCell = null; \}/, 'All 8 on or off: the lane is gone, the bar with it');
  assert.match(pane, /const only = clicked !== null/, 'a bar without its lane never narrows what is pointed at');
  assert.match(pane, /this\.#pinned = null;\n\s*this\.#moPin = null; this\.#moCell = null; this\.#moLock = null; this\.#solo = null;/);
  assert.match(pane, /this\.#solo = null; this\.#pinned = null; \/\/ a hidden pane takes no arrow keys or Esc/);
  assert.match(pane, /this\.#moPin = null; this\.#moCell = null; if \(!shown\) this\.#moLock = null;/, 'a bar out of view takes no Esc of its own');
  assert.match(pane, /if \(e\.detail > 0\) target\.blur\(\);/, 'a name pressed by hand keeps no ring');
  assert.match(pane, /this\.#rowLights = read \? \[\{ side: 1 \}, \{ side: -1 \}\] : \[\];/, 'dashes light nothing');
  const main = source('src/app/main.ts');
  assert.match(main, /positions\.source\.listen\(\(\) => \{[^}]*positionsToggle\?\.offer\(\);/); assert.match(main, /onNicknames\(\(\) => \{[^}]*positionsToggle\?\.offer\(\); heat\.invalidate\(\); range\.refreshHeld\(\); \}\);/);
});

test('a block or a size whose circles stand only past the plot\'s edges lights nothing, so nothing is dimmed for it', () => {
  const at = (x: number, y: number, r = 10): Parameters<typeof anySeen>[0] => ({ n: 1, x: Float32Array.of(x), y: Float32Array.of(y), r: Float32Array.of(r), side: Int8Array.of(1), count: Uint32Array.of(1), gone: new Uint8Array(1) });
  assert.equal(anySeen(at(50, 50), 0, 0, 100, 100), true);
  assert.equal(anySeen(at(50, -40), 0, 0, 100, 100), false, 'in the picture\'s margin above the plot');
  assert.equal(anySeen(at(50, -5), 0, 0, 100, 100), true, 'reaching into it');
  assert.equal(anySeen(at(50, -40), 0, 45, 100, 100), true, 'a pan brought it in'); assert.equal(anySeen(at(50, 50), -70, 0, 100, 100), false, 'or out');
  assert.equal(anySeen({ ...at(0, 0), n: 0 }, 0, 0, 100, 100), false);
});

test('what is held goes with what is drawn (Neon, round 3)', () => {
  const pane = fs.readFileSync('src/app/panes/positions-pane.ts', 'utf8').replace(/\r\n/g, '\n');
  // What is held and not drawn takes no key at all (Neon's fourth round): no Esc, no arrow, in either view.
  assert.match(pane, /if \(!this\.#inFlowView \|\| this\.#laneLayer\.hidden \|\| \(this\.#moPin === null && this\.#moLock === null\)/, 'a group locked');
  assert.match(pane, /if \(!this\.#inFlowView \|\| this\.#laneLayer\.hidden \|\| this\.#solo === null \|\| e\.key !== 'Escape'/, 'a lane shown alone');
  assert.match(pane, /this\.#moPin === null \|\| !this\.#moShown \|\| this\.#moStep === null\) return;/, 'the arrows, from a bar the view has left');
  // A block pinned and out of view is no more read than a bar is (Neon's fifth round): one rule draws it and gives it its keys.
  assert.match(pane, /if \(this\.#inFlowView \|\| !this\.#bars\.some\(b => b\.start === this\.#pinned && blockIn\(b, this\.view, pageNow\(\)\)\)/, 'a block out of view');
  assert.match(pane, /if \(next && blockIn\(next, this\.view, pageNow\(\)\)\) \{/, 'the arrows never carry the pin out of sight');
  assert.match(pane, /const pinned = this\.#pinned !== null \? bars\.find\(b => b\.start === this\.#pinned && blockIn\(b, v, now\)\) \?\? null : null/);
  assert.match(pane, /#paintFlow\(pw: number\): void \{\n {4}this\.#moShown = false;/, 'before the recording no bar is on show, so Esc lets go of the group too');
  assert.match(pane, /if \(absent \|\| !pos\.paneShown\) \{\n {6}this\.#pinned = null;/, 'a replay draws no block: none stays held');
  assert.match(pane, /if \(this\.#solo === id && off\.includes\(id\)\) positions\.prefs\.set\(/, 'a lane switched off, asked for alone, is switched on');
  assert.match(pane, /seen\(laneById\(this\.#solo\)\)\?\.pick/);
  assert.match(pane, /lanes\.map\(l => `\$\{l\.id\}:\$\{l\.name\}`\)/, 'nicknames reach an open Range card');
});

test('a block of New positions counts as in view by its shown part, not by its day: the one rule of what is drawn, read and keyed (Neon, fifth round)', () => {
  const H = 3_600_000, at = (h: number): { start: number; end: number; provisional: boolean } => ({ start: h * H, end: (h + 6) * H, provisional: false });
  const view = { t0: 8 * H, t1: 20 * H }, now = 30 * H;
  assert.equal(blockIn(at(0), view, now), false, 'the day\'s first block, left behind while the day is still in view');
  assert.equal(blockIn(at(6), view, now), true, 'a part of it is enough');
  assert.equal(blockIn({ ...at(6), end: 8 * H }, view, now), false, 'a block that ends where the view begins');
  assert.equal(blockIn(at(18), view, now), true);
  assert.equal(blockIn(at(20), view, now), false, 'a block that begins where the view ends');
  assert.equal(blockIn({ ...at(6), unread: true }, view, now), false, 'nothing to read in it');
  assert.equal(blockIn({ ...at(6), provisional: true }, view, 7.5 * H), false, 'today\'s block reaches to now, not to its end');
  assert.equal(blockIn(at(18), view, 17 * H), false, 'a block that has not begun');
});

test('the pointer on the table reads nothing behind it: its titles, foot and lines count as its rows do, on a plate too (Neon, fifth round)', () => {
  const place = { left: 100, width: 200, plate: false, y0: 20, height: 90, summaryW: 260, summaryH: 45 };
  assert.equal(onPlace(place, 120, 22), true, 'its titles'); assert.equal(onPlace(place, 350, 150), true, 'a line wider than the rows');
  assert.equal(onPlace(place, 350, 156), false); assert.equal(onPlace(place, 90, 60), false); assert.equal(onPlace(null, 120, 60), false);
  // A plate keeps its right edge: what its lines need more goes to the left (paintTable's box).
  assert.equal(onPlace({ ...place, plate: true }, 50, 150), true); assert.equal(onPlace({ ...place, plate: true }, 320, 60), false);
  // The room kept over the rows (New positions' Table | Sizes | Usual and the block's time) is on the plate too (Neon, sixth round).
  assert.equal(onPlace({ ...place, above: 16 }, 120, 8), true); assert.equal(onPlace({ ...place, above: 16 }, 120, 3), false); assert.equal(onPlace(place, 120, 8), false);
  const pane = source('src/app/panes/positions-pane.ts');
  assert.match(pane, /over = this\.#overTable\(x\), pick = [^\n]*\n(?:[^\n]*\n){3}\s*if \(!owns && over\) \{ this\.canvas\.style\.cursor = ''; return true; \}/);
  assert.match(pane, /const over = this\.#overTable\(x\), owns = this\.#table\.owns\(x, this\.pointer\) \|\| over;/, 'read on its rows too, so the place kept is the newest the pointer was on');
  assert.match(pane, /if \(onPlace\(this\.#place, x, y\)\) this\.#came = \{ at: this\.#place!, of \};\n\s*else if \(this\.#came && \(!this\.#place \|\| this\.#came\.of !== of \|\| !onPlace\(this\.#came\.at, x, y\)\)\) this\.#came = null;/, 'the table it came onto counts until it is left (no flicker where the newest bar says fewer lines), and no longer: another kind of table, or another group\'s lines, gives its room back');
  assert.match(pane, /if \(!this\.pointer\) this\.#came = null;/);
});

test('one choice is held at a time, here, in the Groups panel and in Flow history: the newest (Neon, fifth and sixth rounds)', () => {
  const pane = source('src/app/panes/positions-pane.ts'), panel = source('src/app/positions/groups-panel.ts');
  assert.match(pane, /#unlock\(lane: string\): void \{ if \(this\.#moLock && this\.#laneOfLock\(\) !== lane\) this\.#moLock = null; \}/);
  assert.match(pane, /if \(this\.#solo !== null\) \{\n\s*this\.#unlock\(id\);\n\s*this\.onHold\?\.\(\);/, 'a lane shown alone');
  assert.match(pane, /if \(this\.#moLock\) \{ this\.#unsolo\(this\.#laneOfLock\(\)\); this\.onHold\?\.\(\); \}/, 'a group locked');
  assert.match(pane, /if \(this\.#moPin !== null && lane !== null\) \{ this\.#unsolo\(lane\); this\.#unlock\(lane\); this\.onHold\?\.\(\); \} else if \(again\) this\.#unpinTouch\(\);/, 'a bar clicked');
  // A finger's reading stays where it tapped, so whatever is chosen next lets go of it, in this pane and in Flow history (Neon, fourteenth round).
  assert.match(pane, /#unpinTouch\(\): void \{ const hv = this\.store\.state\.hover; if \(hv\?\.touch && hv\.source === 'positions'\) this\.unpinPoint\(\); \}/);
  assert.equal(pane.match(/this\.#unpinTouch\(\)/g)?.length, 9, 'a lane, All 8, another group or view, Esc twice, a block or a bar tapped again, a group chosen or locked');
  assert.match(source('src/app/panes/size-history-pane.ts'), /letGo\(\): void \{\n\s*const hv = this\.store\.state\.hover;\n\s*if \(hv\?\.touch && hv\.source === 'sizes'\) this\.unpinPoint\(\);/);
  assert.match(pane, /this\.#moPin = t !== null && lane !== null && !again &&/, 'never in a lane switched off (Neon, seventh round)');
  // The table reads a bar only for a pointer on this pane, never a finger's reading on the chart; the block a drag ended on answers again once left.
  assert.match(pane, /const hv = state\.hover\?\.source === 'positions' && this\.pointer \? state\.hover : null, newest = inView/);
  assert.match(pane, /else if \(\(under\?\.start \?\? null\) !== this\.#quiet\) this\.#quiet = null;/);
  assert.match(pane, /this\.#pinned = start; if \(start !== null\) this\.onHold\?\.\(\); else if \(held\) this\.#unpinTouch\(\);/, 'a block pinned');
  assert.match(pane, /onHover = band => \{ this\.#framedBand = band; this\.invalidate\(\); \};\n[^\n]*\n\s*this\.#groupsPanel\.onChoose = \(\) => \{ this\.#named = null; this\.#dropHeld\(\); this\.onHold\?\.\(\); this\.invalidate\(\); \};/, 'a group chosen in the Groups panel, never one only pointed at');
  assert.match(pane, /letGo\(\): void \{ this\.#dropHeld\(\); this\.invalidate\(\); \}/, 'a bar of Flow history clicked');
  assert.match(pane, /#dropHeld\(\): void \{ this\.#moPin = null; this\.#moCell = null; this\.#moLock = null; this\.#pinned = null; this\.#unsolo\(null\); this\.#rowsLetGo\(\); this\.#unpinTouch\(\); \}/);
  // The panel's own group is lit only while nothing else is held, in this pane or in Flow history; a row or a tag pressed there lets go of the rest.
  // Opening the panel chooses nothing, nor does pointing at a row of it (Neon, sixth round: pointing made Flow history drop its bar).
  assert.match(pane, /this\.#framedBand\?\.pointed === pointed && \(pointed \|\| !this\.flowHeld\?\.\(\)\)/);
  assert.match(pane, /stands = held \? null : this\.#panelPick\(false\), heldOpen = held \?\? stands;/);
  assert.match(panel, /#choose\(key: string\): void \{ this\.#unpoint\(\); [^\n]*this\.sync\(\); this\.onChoose\?\.\(\); \}/, 'the arrow keys move the choice under a pointer at rest');
  assert.doesNotMatch(panel, /onpointerenter|onpointerleave/, 'pointed at by a move of the mouse, never by a row drawn under it');
  assert.match(panel, /if \(key\) this\.onChoose\?\.\(\);/);
  assert.equal(panel.match(/this\.onChoose\?\.\(\)/g)?.length, 2);
  const main = source('src/app/main.ts');
  assert.match(main, /pane\.flowHeld = \(\) => sizes\.held;/); assert.match(main, /sizes\.onPick = \(\) => \{ heat\.invalidateHover\(\); positionsPane\?\.flowChanged\(\); \};/);
});

test('a group of the Groups panel lights its circles wherever no lane does: in New positions, and in Market orders before its recording (Neon, sixth round)', () => {
  const pane = source('src/app/panes/positions-pane.ts');
  assert.match(pane, /this\.#drawView\(\);\n(?:\s*\/\/[^\n]*\n)*\s*const at = this\.#panelPick\(true\), chosen = this\.positions\.active \? null : this\.#panelPick\(false\);\n\s*if \(!this\.#lit && this\.positions\.drawn && \(at \|\| chosen\)\)/);
});

test('a lane switched off is never framed nor a reason to dim the others, and no lanes means no live window to choose (Neon, fifth round)', () => {
  const pane = source('src/app/panes/positions-pane.ts');
  assert.match(pane, /lockLane = shownLane\(lock\);/); assert.match(pane, /front = shownLane\(group\) \?\? \(onLine \?\? onName\)\?\.id \?\? null;/);
  assert.match(pane, /const framed = front \?\? onBars\?\.id \?\? panelLane\(true\) \?\? lockLane \?\? \(stands && panelLane\(false\)\);/); assert.match(pane, /const b = this\.#panelBand\(pointed\); return b && shownLane\(/);
  assert.match(pane, /#lanesShown\(on: boolean\): void \{\n\s*if \(!on && !this\.#liveSel\.disabled\) this\.#liveSel\.disabled = true;/);
});

test('a finger has one reading on the page: a pin whose reading another pane took is gone, and a row held in New positions lets go of Flow history (Neon, sixteenth round)', () => {
  const panes = source('src/app/panes/lower-panes.ts'), positions = source('src/app/panes/positions-pane.ts');
  // Let go of elsewhere (another pane panned, pinched or tapped twice) it is gone too, and a mouse on the pane has the pointer to itself (seventeenth round).
  assert.match(panes, /#pinTaken\(\): boolean \{ const hv = this\.store\.state\.hover; return this\.#pinReads && !\(hv\?\.touch && hv\.source === this\.#source\); \}/);
  assert.match(panes, /#mouseAt\(e: PointerEvent\): void \{ if \(this\.#pinReads\) this\.#pinned = null; this\.pointer = \{ x: e\.clientX, y: e\.clientY \}; \}/);
  assert.equal(panes.match(/this\.#mouseAt\(e\);/g)?.length, 2, 'pressed and moved');
  assert.match(panes, /if \(this\.#pinned && !this\.#pinTaken\(\) && Math\.hypot/, 'a tap on its place pins again');
  assert.match(panes, /if \(this\.#pinned && this\.#pinTaken\(\)\) this\.#dropPin\(this\.store\.state\.hover !== null\);\n\s*this\.#grid\(\); this\.draw\(\);/);
  assert.match(panes, /this\.#pinned = p; this\.#pinReads = false;/, 'a pin of the pane\'s own thing (a script\'s tag) stays');
  assert.match(positions, /if \(!this\.#inFlowView && this\.#rowLights\[this\.#table\.hovered\]\) this\.onHold\?\.\(\);\n\s*this\.#tappedAt = performance\.now\(\); this\.#tapHover = this\.store\.state\.hover;/);
});

test('a bar of Flow history the view has left waits: it keeps no other group dark and takes no key, and the panes are told as it goes and comes (Neon, seventh round)', () => {
  const flow = source('src/app/panes/size-history-pane.ts');
  assert.match(flow, /get held\(\): boolean \{ return this\.#shown \|\| this\.#tapped; \}/);
  // A bar a finger taps stays read as a clicked one does, so it is the one choice too (Neon, fifteenth round).
  assert.match(flow, /this\.#tapped = hv\?\.touch === true && hv\.source === 'sizes' && read !== null && read\.kind !== 'empty';\n\s*this\.#say\(read\);\n\s*if \(this\.#tapped && !tapped\) this\.onHold\?\.\(\);/);
  assert.match(flow, /if \(!this\.held \|\| e\.key !== 'Escape'/);
  assert.match(flow, /this\.#shown = lockIdx >= 0;/);
  assert.match(flow, /const was = this\.held, tapped = this\.#tapped, [^\n]*\n\s*this\.#shown = false;\n\s*this\.#paint\(\);/);
  assert.match(flow, /if \(this\.held !== was\) this\.onPick\?\.\(\);/);
});

test('what is pointed at is read from moves of the mouse, never from a name or a row drawn again under it, and the table marks the group the chart lights (Neon, eighth round)', () => {
  const pane = source('src/app/panes/positions-pane.ts'), panel = source('src/app/positions/groups-panel.ts');
  assert.match(pane, /this\.#laneLayer\.addEventListener\('pointermove', e => \{ name\(/); assert.doesNotMatch(pane, /'pointerover'/, 'Esc after a name pressed put it back');
  assert.match(panel, /if \(this\.#gathering\) this\.#came = on \? \{ x: e\.clientX, y: e\.clientY \} : null;/); assert.match(panel, /if \(snap\.split !== this\.#split\) \{ this\.#split = snap\.split; this\.#unpoint\(\); \}/, 'never a row of the split just left, wherever it was changed'); assert.match(panel, /pointed: at !== null \}/);
  // One rule for the chart's circles and the table's rows: what is pointed at, else what is held. So a group locked and its lane's bars pointed at or clicked
  // marks its row alone, a group pointed at in the Groups panel goes before a bar clicked, and a lane shown alone has its groups marked.
  assert.match(pane, /const one = pick \?\? panelPick \?\? heldOpen, named = one && \(lanes\.find\(l => samePick\(l\.pick, one\)\) \?\? null\);/);
  assert.match(pane, /this\.#lit = \{ at: groupPick \|\| herePick \? \{ pick: pick!, bar, held: pinned !== null, own \} : onCard \? \{ pick: onCard\.pick, own: range \} : panelPick && \{ pick: panelPick \},\n\s*held: pinned \? \{ pick: only \? held : heldOpen, bar, held: true, own \} : heldOpen && \{ pick: heldOpen \} \};/);
});

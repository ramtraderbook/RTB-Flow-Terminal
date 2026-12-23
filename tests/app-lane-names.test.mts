// The names over the liquidation stripe's lanes where three or more are too narrow for their plates (Karl, 2026-12-12: with liquidations beside
// stops for all three groups the six names stood in one row left of the lanes, none over its own): `laneNamesStep` and `laneNames` in liq-split.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UPRIGHT_MIN_W, captionKeepOut, laneNames, laneNamesStep, splitLanes, type LaneName, type NamePlate, type NamesStep } from '../src/app/liq-split.ts';

const H = 20, TOP = 38, OLD_W = 67, RIGHT = 1000;
/** Words as wide as they are in English, 12 px. */
const WIDE: Record<string, number> = { Everyone: 54, '+PnL': 31, '−PnL': 31, Liq: 18, Stops: 33, TP: 15, 'Take profits · Everyone': 138 };
const named = (lane: { x0: number; x1: number }, group: string, kind: string, o: { old?: boolean; dashed?: boolean; whole?: string } = {}): LaneName => {
  const words = o.whole ?? `${group} · ${kind}`, w = WIDE[words] ?? (WIDE[group] ?? 0) + (WIDE[kind] ?? 0) + 10;
  return { lane, group, dashed: !!o.dashed, old: !!o.old, need: 12 + w + 12, tall: w + (o.dashed ? 24 : 12), groupW: WIDE[group]! + 12, kindW: WIDE[kind]! + (o.dashed ? 24 : 12) };
};
const GROUPS = ['Everyone', '+PnL', '−PnL'];
/** The lanes of a stripe from `x0` to the plot's edge: three groups' liquidations beside stops, or one kind each; with the take profits' lane or not. */
function stripe(x0: number, o: { pairs?: boolean; takes?: boolean; old?: (i: number) => boolean; takesGroup?: string } = {}): LaneName[] {
  const pairs = o.pairs ?? true, at = splitLanes(x0, RIGHT, !!o.takes, pairs ? 6 : 3);
  const levels = at.lanes.map((lane, i) => pairs ? named(lane, GROUPS[i >> 1]!, i % 2 ? 'Stops' : 'Liq', { old: o.old?.(i) }) : named(lane, GROUPS[i]!, 'Liq', { whole: GROUPS[i]!, old: o.old?.(i) }));
  return [...(at.takes ? [named(at.takes, o.takesGroup ?? 'Everyone', 'TP', { dashed: true, whole: 'Take profits · Everyone' })] : []), ...levels];
}
const WHERE = { keepOut: [], top: TOP, right: RIGHT, bottom: 700, h: H, oldW: OLD_W };
const inside = (p: NamePlate, a: number, b: number): boolean => p.x >= a && p.x + p.w <= b;

test('six columns of 98 px: each group\'s name once over its pair under a bracket, each kind over its own lane, all in the middle', () => {
  const items = stripe(RIGHT - 608);
  assert.equal(items[0]!.lane.x1 - items[0]!.lane.x0, 98, 'the widths on Karl\'s screen');
  assert.equal(laneNamesStep(items), 'rows');
  const { y, plates, brackets } = laneNames('rows', items, WHERE), of = (says: string): NamePlate[] => plates.filter(p => p.says === says);
  assert.equal(y, TOP);
  assert.deepEqual(of('group').map(p => [p.item, p.y]), [[0, TOP], [2, TOP], [4, TOP]], 'three names in one row');
  assert.deepEqual(of('kind').map(p => [p.item, p.y]), [0, 1, 2, 3, 4, 5].map(i => [i, TOP + H + 6]));
  for (const p of of('kind')) {
    const { x0, x1 } = items[p.item]!.lane;
    assert.ok(inside(p, x0, x1) && Math.abs(p.x + p.w / 2 - (x0 + x1) / 2) <= 1, `${p.item} in the middle of its lane`);
  }
  of('group').forEach((p, k) => {
    const a = items[2 * k]!.lane.x0, b = items[2 * k + 1]!.lane.x1;
    assert.ok(inside(p, a, b) && Math.abs(p.x + p.w / 2 - (a + b) / 2) <= 1);
    assert.deepEqual(brackets[k], { x0: a + 1, x1: b - 1, y: TOP + H + 2 }, 'the bracket spans the pair and no more, between the two rows');
  });
  assert.equal(brackets.length, 3);
});

test('nothing changes where the plates of before fit: the step is `own` there, and for two lanes at any width', () => {
  for (const pairs of [true, false]) for (const takes of [true, false]) for (let x0 = 0; x0 < RIGHT - 70; x0 += 3) {
    const items = stripe(x0, { pairs, takes }), fit = !items.some(item => item.need > item.lane.x1 - item.lane.x0);
    for (const was of [null, 'own'] as const) assert.equal(laneNamesStep(items, was) === 'own', fit, `${x0} ${pairs} ${takes}`);
  }
  for (let x0 = 0; x0 < RIGHT - 20; x0 += 7) assert.equal(laneNamesStep(stripe(x0).slice(0, 2)), 'own');
});

test('narrower lanes: the names stand upright, one whole name inside each lane; thinner than a plate, the row at the plot\'s edge', () => {
  const items = stripe(RIGHT - 260);
  assert.ok(items[0]!.lane.x1 - items[0]!.lane.x0 < 45, 'too narrow for Stops');
  assert.equal(laneNamesStep(items), 'upright');
  const { plates, brackets } = laneNames('upright', items, WHERE);
  assert.equal(plates.length, 6); assert.deepEqual(brackets, []);
  for (const p of plates) { assert.equal(p.says, 'whole'); assert.equal(p.y, TOP); assert.equal(p.h, items[p.item]!.tall); assert.ok(inside(p, items[p.item]!.lane.x0, items[p.item]!.lane.x1)); }
  // Three groups in 60 px: 16 px lanes, plates as wide as the lanes.
  const thin = stripe(RIGHT - 60, { pairs: false });
  assert.equal(laneNamesStep(thin), 'upright');
  for (const p of laneNames('upright', thin, WHERE).plates) assert.ok(p.w >= UPRIGHT_MIN_W && inside(p, thin[p.item]!.lane.x0, thin[p.item]!.lane.x1));
  assert.equal(laneNamesStep(stripe(RIGHT - 40, { pairs: false })), 'row');
});

test('three columns of one kind: the group\'s name alone is the row; the take profits\' lane beside them says TP', () => {
  const items = stripe(RIGHT - 220, { pairs: false });
  assert.equal(laneNamesStep(items), 'rows');
  const { plates, brackets } = laneNames('rows', items, WHERE);
  assert.deepEqual(plates.map(p => [p.item, p.says, p.y]), [[0, 'group', TOP], [1, 'group', TOP], [2, 'group', TOP]]); assert.deepEqual(brackets, []);
  const takes = stripe(RIGHT - 320, { pairs: false, takes: true });
  assert.equal(laneNamesStep(takes), 'rows');
  assert.deepEqual(laneNames('rows', takes, WHERE).plates.map(p => [p.item, p.says, p.y]), [[0, 'kind', TOP], [1, 'group', TOP], [2, 'group', TOP], [3, 'group', TOP]]);
});

test('the take profits\' lane beside six: under Everyone\'s bracket when they are everyone\'s, under their own group\'s name when they are not', () => {
  const items = stripe(RIGHT - 700, { takes: true }), { plates, brackets } = laneNames('rows', items, WHERE);
  assert.equal(laneNamesStep(items), 'rows');
  assert.deepEqual(plates.filter(p => p.says === 'group').map(p => p.item), [0, 3, 5]);
  assert.deepEqual([brackets[0]!.x0, brackets[0]!.x1], [items[0]!.lane.x0 + 1, items[2]!.lane.x1 - 1], 'take profits, liquidations and stops of everyone');
  const other = laneNames('rows', stripe(RIGHT - 700, { takes: true, takesGroup: '+PnL' }), WHERE);
  assert.deepEqual(other.plates.filter(p => p.says === 'group').map(p => p.item), [0, 1, 3, 5]); assert.equal(other.brackets.length, 3, 'a lane alone has no bracket');
});

test('a pan moves the names with their lanes: one height, no step back and forth, no name further than its lane went', () => {
  const keepOut = captionKeepOut({ corner: null, legend: { right: 300, bottom: 60 }, note: { x0: 8, x1: 350, top: 66, bottom: 92 } });
  let was: NamesStep | null = null, y: number | null = null, last: { items: LaneName[]; plates: NamePlate[] } | null = null;
  const steps: NamesStep[] = [], ys = new Set<number>();
  for (let x0 = 380; x0 < RIGHT - 270; x0++) {
    const items = stripe(x0), step = laneNamesStep(items, was);
    if (step !== steps[steps.length - 1]) steps.push(step);
    if (step !== 'rows' && step !== 'upright') continue;
    const at = laneNames(step, items, { ...WHERE, keepOut, wasY: was === step ? y : null });
    if (last && was === step) at.plates.forEach((p, k) => {
      const q = last!.plates[k]!, moved = items[p.item]!.lane.x0 - last!.items[q.item]!.lane.x0;
      assert.ok(p.says === q.says && p.item === q.item && Math.abs(p.x - q.x) <= Math.abs(moved) + 2 && p.y === q.y, `at ${x0}`);
    });
    ys.add(at.y); last = { items, plates: at.plates }; was = step; y = at.y;
  }
  assert.deepEqual(steps, ['rows', 'upright'], 'each border crossed once'); assert.deepEqual([...ys], [TOP]);
  // A hand shaking 2 px over every place: never more than one change.
  for (const pairs of [true, false]) for (let x0 = 0; x0 < RIGHT - 50; x0++) {
    let held: NamesStep | null = null, changes = 0;
    for (let k = 0; k < 12; k++) { const step: NamesStep = laneNamesStep(stripe(x0 + (k % 2) * 2, { pairs }), held); if (held && step !== held) changes++; held = step; }
    assert.ok(changes <= 1, `${changes} changes at ${x0}`);
  }
});

test('clear of the legend, the note and the volume strip\'s names; the height drawn is kept while it holds with a little to spare', () => {
  const keepOut = captionKeepOut({ corner: null, legend: { right: 420, bottom: 60 }, note: { x0: 8, x1: 350, top: 66, bottom: 92 }, names: [{ x0: 600, y0: 300, x1: 700, y1: 312 }] });
  const at = (x0: number, wasY: number | null = null) => laneNames('rows', stripe(x0), { ...WHERE, keepOut, wasY });
  assert.equal(at(440).y, TOP, 'right of the legend (8 px beside it)'); assert.equal(at(420).y, 96, 'all of them under it, not the first alone');
  assert.equal(new Set(at(420).plates.filter(p => p.says === 'kind').map(p => p.y)).size, 1);
  assert.equal(at(432, 96).y, 96, 'under it still, 4 px clear'); assert.equal(at(444, 96).y, TOP);
  // While a hand moves the map they keep their height whatever the lanes come under, and go where they belong once it lets go.
  const held = (x0: number, wasY: number | null) => laneNames('rows', stripe(x0), { ...WHERE, keepOut, wasY, held: true });
  for (let x0 = 600; x0 > 300; x0 -= 20) assert.equal(held(x0, TOP).y, TOP); assert.equal(held(340, TOP).plates.length, 9); assert.equal(at(340, TOP).y, 96); assert.equal(held(340, null).y, 96);
  // Upright names go under a note that runs across the lanes rather than be cut to the gap above it.
  const note = captionKeepOut({ corner: null, legend: { right: 100, bottom: 60 }, note: { x0: 8, x1: 900, top: 100, bottom: 126 } });
  const whole = laneNames('upright', stripe(RIGHT - 260, { old: i => i % 2 === 1 }), { ...WHERE, keepOut: note });
  assert.equal(whole.y, 129); assert.equal(whole.plates.length, 9); for (const p of whole.plates.filter(p => p.says === 'whole')) assert.equal(p.h, stripe(RIGHT - 260)[p.item]!.tall);
  assert.deepEqual(laneNames('upright', stripe(RIGHT - 260), { ...WHERE, keepOut: note, wasY: TOP, held: true }).plates.map(p => [p.y, p.h]), stripe(RIGHT - 260).map(item => [TOP, item.tall]), 'a drag over it neither moves nor cuts them');
  // With no place for the whole of them they end above the strip's names.
  const tall = stripe(RIGHT - 260).map(item => ({ ...item, tall: 400 })), { plates } = laneNames('upright', tall, { ...WHERE, keepOut: captionKeepOut({ corner: null, legend: { right: 100, bottom: 60 }, note: null, names: [{ x0: 600, y0: 300, x1: 800, y1: 312 }] }) });
  assert.equal(plates.length, 6); for (const p of plates) assert.equal(p.y + p.h, 298);
});

test('what shows of a lane holds its name: cut at the plot\'s edge, none where too little is left; a short plot cuts upright names and leaves out a row with no room', () => {
  const items = stripe(RIGHT - 608), cut = laneNames('rows', items, { ...WHERE, right: items[5]!.lane.x0 + 34 });
  const last = cut.plates.find(p => p.item === 5)!;
  assert.ok(last.w < items[5]!.kindW && last.x + last.w <= items[5]!.lane.x0 + 34, 'the plate narrows to what shows');
  assert.ok(!laneNames('rows', items, { ...WHERE, right: items[5]!.lane.x0 + 12 }).plates.some(p => p.item === 5));
  for (const p of cut.plates) assert.ok(p.x + p.w <= items[5]!.lane.x0 + 34);
  const narrow = stripe(RIGHT - 260), short = laneNames('upright', narrow, { ...WHERE, bottom: TOP + 60 });
  assert.ok(short.plates.length === 6 && short.plates.every(p => p.h <= 60));
  assert.deepEqual(laneNames('upright', narrow, { ...WHERE, bottom: TOP + 30 }).plates, []);
  assert.ok(laneNames('rows', items, { ...WHERE, bottom: TOP + H + 4 }).plates.every(p => p.says === 'group'));
});

test('Out of date stands under the names it belongs to: once for a group whose lanes all are, else in the lane; under an upright name in its lane', () => {
  const items = stripe(RIGHT - 608, { old: i => i < 2 || i === 3 }), { plates } = laneNames('rows', items, WHERE), old = plates.filter(p => p.says === 'old');
  assert.deepEqual(old.map(p => [p.item, p.y]), [[0, TOP + 2 * H + 8], [3, TOP + 2 * H + 8]]);
  assert.ok(Math.abs(old[0]!.x + old[0]!.w / 2 - (items[0]!.lane.x0 + items[1]!.lane.x1) / 2) <= 1, 'in the middle of Everyone\'s pair');
  assert.ok(inside(old[1]!, items[3]!.lane.x0, items[3]!.lane.x1), 'in +PnL\'s stops');
  const tall = laneNames('upright', stripe(RIGHT - 260, { old: i => i === 1 }), WHERE).plates.filter(p => p.item === 1);
  assert.deepEqual(tall.map(p => p.says), ['whole', 'old']); assert.equal(tall[1]!.y, tall[0]!.y + tall[0]!.h + 2); assert.equal(tall[1]!.x, tall[0]!.x);
  // A short plot cuts the name, not the warning.
  const short = laneNames('upright', stripe(RIGHT - 260, { old: () => true }), { ...WHERE, bottom: TOP + 120 }).plates;
  assert.ok(short.filter(p => p.says === 'old').every(p => p.h === OLD_W) && short.every(p => p.y + p.h <= TOP + 120));
});

test('the map names the lanes so on a desktop, a phone\'s always upright, under the corner tools\' row, from each lane\'s own view', () => {
  const pane = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'), stripePainter = fs.readFileSync('src/app/liq-stripe.ts', 'utf8');
  assert.match(pane, /own = small \? !said : items\.filter\(item => item\.words && !item\.dashed\)\.length < 3,/);
  assert.match(pane, /this\.#liqPinned = small \|\| step === 'row';/);
  assert.match(pane, /top: Math\.max\(plateTop\([^)]*\), corner \? corner\.y1 \+ 4 : 0\), right: pw,/);
  assert.match(pane, /const held = this\.#followHeld\(\), note = this\.#liqNoteBox, \{ y, plates, brackets \} = laneNames\(step, items, \{ held,/);
  assert.match(stripePainter, /group: view \? groupName\(view\.group\) : '', kind: view \? shortKindName\(curveOf\(view\)\) : ''/);
});

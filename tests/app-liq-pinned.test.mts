import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UPRIGHT_MIN_W, captionKeepOut, laneNames, packUpright, pinnedCaptions, placeCaptions } from '../src/app/liq-split.ts';
import { captionPlace, stripeLanes } from '../src/app/liq-levels.ts';

const H = 20, TOP = 8, RIGHT = 298;

test('a phone\'s caption plates: right-aligned at the plot\'s edge in the lanes\' order, a row more where a row is full', () => {
  // Two that fit one row: side by side, the last ending at the edge, one height.
  assert.deepEqual(pinnedCaptions([{ w: 100 }, { w: 120 }], [], TOP, H, RIGHT), [{ x: 74, y: TOP }, { x: 178, y: TOP }]);
  // Take profits and Liq + stops, each about half the plot: two rows, the take profits' (the lane by the live edge) first.
  assert.deepEqual(pinnedCaptions([{ w: 150 }, { w: 160 }], [], TOP, H, RIGHT), [{ x: 148, y: TOP }, { x: 138, y: TOP + H + 2 }]);
  // The out-of-date line starts a row of its own under the titles.
  assert.deepEqual(pinnedCaptions([{ w: 60 }, { w: 70, row: true }], [], TOP, H, RIGHT), [{ x: 238, y: TOP }, { x: 228, y: TOP + H + 2 }]);
  // Wider than the plot: from the left edge (the words end in "…" there).
  assert.deepEqual(pinnedCaptions([{ w: 400 }], [], TOP, H, RIGHT), [{ x: 2, y: TOP }]);
});

test('each row stands clear of the legend, the note under it and the corner tools, and none past the plot\'s foot', () => {
  const keep = captionKeepOut({ corner: { x0: 250, y0: 0, x1: 298, y1: 34 }, legend: { right: 180, bottom: 60 }, note: { x0: 6, x1: 280, top: 70, bottom: 100 } });
  const [tp, ls] = pinnedCaptions([{ w: 150 }, { w: 160 }], keep, TOP, H, RIGHT);
  assert.deepEqual(tp, { x: 148, y: 103 }, 'under the note (3 px), which runs under the legend');
  assert.deepEqual(ls, { x: 138, y: 125 });
  // A narrow plate right of the legend and the note stands under the corner tools.
  assert.deepEqual(pinnedCaptions([{ w: 14 }], keep, TOP, H, RIGHT), [{ x: 284, y: 38 }]);
  // No room above the foot: left out, and every one after it.
  assert.deepEqual(pinnedCaptions([{ w: 150 }, { w: 160 }], keep, TOP, H, RIGHT, 130), [{ x: 148, y: 103 }, null]);
});

test('panning moves the live edge and the lanes; pinned plates stay where they are, the old placement slid and jumped (Karl, 2026-11-29)', () => {
  const keep = captionKeepOut({ corner: { x0: 250, y0: 0, x1: 298, y1: 34 }, legend: { right: 180, bottom: 60 }, note: { x0: 6, x1: 280, top: 70, bottom: 100 } });
  const widths = [150, 160], old = new Set<string>(), pinned = new Set<string>();
  for (let x0 = 120; x0 <= 290; x0 += 5) {
    const lanes = stripeLanes(x0, 300, true), along = [lanes.takes!, lanes.levels].map((lane, i) => captionPlace(lane, widths[i]!));
    const ys = placeCaptions(along, keep, TOP, H, 600);
    old.add(JSON.stringify(along.map((a, i) => [a.x, ys[i]])));
    pinned.add(JSON.stringify(pinnedCaptions(widths.map(w => ({ w })), keep, TOP, H, RIGHT, 600)));
  }
  assert.ok(old.size > 10, `the old placement took ${old.size} places over the sweep`);
  assert.equal(pinned.size, 1, 'one place for every live edge');
});

test('the map names the lanes of a phone upright, pins its plates where the plot is too low for that, and the corner tools follow only the lanes there', () => {
  const pane = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(pane, /const small = narrow \|\| isPhone\(\), /);
  assert.match(pane, /const step = own \|\| low \? 'own' : small \? 'upright' : laneNamesStep\(/);
  assert.match(pane, /this\.#liqPinned = small \|\| /);
  assert.match(pane, /const spots = pinnedCaptions\(\[\.\.\.plates\.map\(pl => \(\{ w: pl\.w \}\)\), \.\.\.warns\.map\(\(wn, i\) => \(\{ w: wn\.w, row: i === 0 \}\)\)\]/);
  assert.match(pane, /\(this\.#liqPinned \? \[\] : this\.#liqPlates \?\? \[\]\)\.map\(pl => pl\.x\)/);
  assert.match(pane, /\} else ys = placeCaptions\(\[\.\.\.plates, \.\.\.warns\], keep, plateTop\(look\), PLATE_H, this\.plotH\);/, 'the desktop keeps its rows');
});

test('a phone\'s upright names: over their lanes where these hold them, else side by side in the lanes\' order, every one of them on the plot (Karl, 2026-12-22)', () => {
  const lanes = (from: number, w: number, n: number) => Array.from({ length: n }, (_, i) => ({ lane: { x0: from + i * w, x1: from + (i + 1) * w } }));
  // Lanes with room: each name in the middle of its own.
  for (const [i, s] of packUpright(lanes(180, 40, 3), 300, H).entries()) assert.deepEqual(s, { x0: 180 + i * 40 + 10, x1: 180 + i * 40 + 30 });
  // The stripe a phone opens with (24 px): two to four names, none over another, none off the plot.
  for (const n of [1, 2, 3, 4]) for (let from = 40; from <= 298; from += 3) {
    const spots = packUpright(lanes(from, 24 / n, n), 300, H);
    spots.forEach((s, i) => {
      assert.ok(s.x1 - s.x0 >= UPRIGHT_MIN_W && s.x1 <= 300 && s.x0 >= 0, `${n} from ${from}: ${JSON.stringify(s)}`);
      if (i) assert.ok(s.x0 > spots[i - 1]!.x1, `${n} from ${from}: in order, apart`);
    });
  }
  // Painted from the same rule as a wide map's: one plate a lane, the whole name, all from one height.
  const items = lanes(276, 6, 4).map((l, i) => ({ ...l, group: `g${i}`, dashed: i === 0, old: false, need: 90, tall: 90, groupW: 40, kindW: 30 }));
  const o = { keepOut: [], top: TOP, right: 300, bottom: 500, h: H, oldW: 60 };
  assert.equal(laneNames('upright', items, o).plates.length, 0, 'a wide map leaves out what its lane cannot hold');
  const { plates } = laneNames('upright', items, { ...o, packed: true });
  assert.deepEqual(plates.map(p => [p.item, p.says, p.y, p.h]), [0, 1, 2, 3].map(i => [i, 'whole', TOP, 90]));
});

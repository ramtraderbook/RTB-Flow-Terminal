// Two or three of the eight groups of one split shown together (Karl, 2026-12-18, a member's idea): how a combination is written and read, what it
// counts (its members' cells added up), which circles are its, its half of the traders and its name; never across the two splits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOT_GROUP, type Cell, type SideCells } from '../src/app/positions/format.ts';
import { bandOf, bandsOf, cellFor, dotShown, groupOfMembers, halfOf, isCombo, isGroup, memberOf, membersOf, sizeOf, sizesOf, splitOf, toggledMember, whoShown } from '../src/app/positions/model.ts';
import { readPositionsSettings } from '../src/app/positions/settings.ts';

test('a combination is two or three different indices of one split, ascending, and nothing else', () => {
  for (const ok of ['pnl:0+1', 'pnl:0+1+2', 'size:5+6+7', 'pnl:3+4', 'size:0+7']) { assert.ok(isCombo(ok), ok); assert.ok(isGroup(ok), ok); }
  for (const bad of ['pnl:1+0', 'pnl:1+1', 'pnl:0+1+2+3', 'pnl:0+8', 'size:5+', 'pnl:0+size:1', 'pnl+size:1+2', 'pnl:0 + 1', 'size:2+2+3', 'pnl:0+1+1', 3, null])
    { assert.ok(!isCombo(bad), String(bad)); assert.ok(!isGroup(bad), String(bad)); }
  // The single groups and the three stay as they were.
  for (const g of ['profitable', 'losing', 'all', 'pnl:0', 'pnl:7', 'size:0', 'size:7']) assert.ok(isGroup(g), g);
});

test('a combination is of its split but none of the eight alone', () => {
  assert.equal(splitOf('pnl:0+1'), 'pnl'); assert.equal(splitOf('size:5+6+7'), 'size'); assert.equal(splitOf('profitable'), null);
  assert.equal(bandOf('pnl:0+1'), -1); assert.equal(sizeOf('size:5+6'), -1);
  assert.equal(bandOf('pnl:3'), 3); assert.equal(sizeOf('size:6'), 6);
  assert.deepEqual(membersOf('pnl:0+2+5'), [0, 2, 5]); assert.deepEqual(bandsOf('pnl:0+2'), [0, 2]); assert.deepEqual(sizesOf('pnl:0+2'), []); assert.deepEqual(sizesOf('size:4'), [4]);
});

test('a combination stands in one half of the traders only where all its groups do', () => {
  assert.equal(halfOf('pnl:0+1'), 'profitable'); assert.equal(halfOf('pnl:5+6+7'), 'losing'); assert.equal(halfOf('pnl:3+4'), 'all'); assert.equal(halfOf('size:1+2'), 'all');
  assert.equal(halfOf('pnl:2'), 'profitable'); assert.equal(halfOf('losing'), 'losing');
});

const cell = (open: number, usd: number, seen: number, unlabelled = 0): Cell => ({ open, usd, seen, unlabelled });
const sides = (bands: Cell[] | null, sizes: Cell[] | null): SideCells => ({ all: cell(100, 1e6, 200, 3), profitable: cell(40, 4e5, 80), losing: cell(57, 5e5, 117), bands, sizes, sizeUnknown: 0 });
const eight = (k: number): Cell[] => Array.from({ length: 8 }, (_, i) => cell(i + k, (i + k) * 1000, 2 * (i + k), i));

test('a combination counts its groups added up, and nothing where the file does not tell them apart', () => {
  const s = sides(eight(1), eight(10));
  assert.deepEqual(cellFor(s, 'pnl:0+1'), { open: 1 + 2, usd: 1000 + 2000, seen: 2 + 4, unlabelled: 0 + 1 });
  assert.deepEqual(cellFor(s, 'size:5+6+7'), { open: 15 + 16 + 17, usd: 15000 + 16000 + 17000, seen: 30 + 32 + 34, unlabelled: 5 + 6 + 7 });
  assert.deepEqual(cellFor(s, 'pnl:3'), cell(4, 4000, 8, 3));
  assert.equal(cellFor(sides(null, eight(1)), 'pnl:0+1'), null);
  assert.equal(cellFor(sides(eight(1), null), 'size:0+1'), null);
  // A cell made for a combination is a new one: the file's are never written.
  const before = JSON.stringify(s); cellFor(s, 'pnl:2+3'); assert.equal(JSON.stringify(s), before);
});

test('a circle is one of a combination when it is one of any of its groups', () => {
  const d = { group: new Uint8Array([DOT_GROUP.profitable, DOT_GROUP.profitable, DOT_GROUP.losing, DOT_GROUP.losing]), band: new Int8Array([0, 1, 5, -1]), account: new Int8Array([7, 2, 6, -2]) };
  const shown = (g: Parameters<typeof dotShown>[2]): number[] => [0, 1, 2, 3].filter(i => dotShown(d, i, g));
  assert.deepEqual(shown('pnl:0+1'), [0, 1]); assert.deepEqual(shown('pnl:1+5'), [1, 2]); assert.deepEqual(shown('pnl:0'), [0]);
  assert.deepEqual(shown('size:6+7'), [0, 2]); assert.deepEqual(shown('size:2+6+7'), [0, 1, 2]);
  // A file without account sizes lights none of a size group or combination.
  const old = { group: d.group, band: d.band };
  assert.deepEqual([0, 1, 2, 3].filter(i => dotShown(old, i, 'size:6+7')), []);
  assert.ok(whoShown('pnl:0+1', { group: DOT_GROUP.profitable, band: 1, account: 3 })); assert.ok(!whoShown('pnl:0+1', { group: DOT_GROUP.profitable, band: 2, account: 3 }));
  assert.ok(whoShown('size:2+3', { group: DOT_GROUP.losing, band: 6, account: 3 })); assert.ok(!whoShown('size:2+3', { group: DOT_GROUP.losing, band: 6, account: -1 }));
});

test('adding and taking a group away keeps to one split and the cap, and four made or lost are +PnL or −PnL', () => {
  assert.equal(toggledMember('pnl:0', 1), 'pnl:0+1');
  assert.equal(toggledMember('pnl:0+1', 2), 'pnl:0+1+2');
  assert.equal(toggledMember('pnl:0+1+2', 3), 'profitable');
  assert.equal(toggledMember('pnl:4+5+6', 7), 'losing');
  assert.equal(toggledMember('pnl:0+1+2', 5), null, 'past the cap');
  assert.equal(toggledMember('pnl:0+1', 1), 'pnl:0');
  assert.equal(toggledMember('pnl:2', 2), null, 'none left');
  assert.equal(toggledMember('size:7', 5), 'size:5+7');
  assert.equal(toggledMember('profitable', 1), null, 'one of the three has no members to add to');
  assert.equal(groupOfMembers('size', [0, 1, 2, 3]), null, 'four of the size groups make no named group: past the cap');
  assert.equal(groupOfMembers('pnl', [7, 0, 0]), 'pnl:0+7');
});

test('a saved combination is read back, a bad one as the default', () => {
  const read = (group: unknown) => readPositionsSettings(JSON.stringify({ v: 1, group })).group;
  assert.equal(read('pnl:0+1'), 'pnl:0+1'); assert.equal(read('size:5+6+7'), 'size:5+6+7');
  assert.equal(read('pnl:0+1+2+3'), 'profitable'); assert.equal(read('pnl:1+0'), 'profitable');
});

test('a dot in none of the eight (-1) is a member of no group, whatever the group is written as', () => {
  for (const g of ['all', 'losing', 'profitable', 'pnl:0', 'size:7', 'pnl:0+1', 'size:5+6+7'] as const) assert.equal(memberOf(g, -1), false, g);
  assert.ok(memberOf('pnl:3', 3)); assert.ok(memberOf('size:1+4', 4)); assert.ok(!memberOf('size:1+4', 2));
});

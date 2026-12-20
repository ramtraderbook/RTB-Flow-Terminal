// New positions' views beside its bars (positions/detail.ts, detail-table.ts; Karl, 2026-12-10): a block's positions still open by size, how its
// count compares with the same block of the days before, the reads of those days' totals, the setting that keeps the view, and the table's parts
// they need (a cell's least width, a graphic in a cell, no foot row, room kept over the rows). Every figure here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixtures } from '../scripts/positions-fixture.mts';
import { BLOCK_MS, DAY_MS, DOT_GROUP, dayText, parseDay, parseDots, type Cell, type PositionsDay, type PositionsDots } from '../src/app/positions/format.ts';
import { SEEN_SETTLE_MS, SIZE_EDGES, SIZE_EDGES_FINE, SIZE_EDGES_SHORT, USUAL_DAYS, USUAL_MIN_DAYS, isSlot, pastDays, seenFinal, sizeBands, sizeRows, slotOf, spread, usualOf } from '../src/app/positions/detail.ts';
import { HELD_MIN_SPAN, TRACK_W, bandName, blockWords, heldScale, rangePaint, shareText, sizesTable, splitPaint, usdShort, usualLines, usualTable, whiskerEnd, type UsualRead } from '../src/app/positions/detail-table.ts';
import { blockBars, type BlockBar } from '../src/app/positions/model.ts';
import { POSITIONS_STORE, PositionsPrefs, readPositionsSettings } from '../src/app/positions/settings.ts';
import { MISSING_WAIT_MS, PositionsSource, TOTALS_AT_ONCE, positionsUrls } from '../src/app/positions/source.ts';
import { PaneTable, paintTable, placeTable, tableInk, titledRowsFit, type TableCell, type TableRoom, type TableSpec } from '../src/app/panes/pane-table.ts';
import { PALETTES } from '../src/app/theme.ts';
import type { LiqAnswer } from '../src/app/liq-history.ts';

const D0 = Date.UTC(2026, 0, 10), HOUR = 3_600_000, p = PALETTES.dark!;
const anchor = (asOf: number) => ({ asOf, createdAt: 1, fetchedAt: 1 });

/** Dots of one day from rows of [open time (ms), value (USD), side, group code], put in time order. */
function dotsOf(rows: [number, number, 1 | -1, number][], dayStart = D0): PositionsDots {
  const r = [...rows].sort((a, b) => a[0] - b[0]), n = r.length;
  return { day: dayText(dayStart), dayStart, anchor: anchor(dayStart + DAY_MS + 600_000), n, t: Float64Array.from(r.map(x => x[0])), price: new Float64Array(n).fill(50_000),
    usd: Float64Array.from(r.map(x => x[1])), side: Int8Array.from(r.map(x => x[2])), group: Uint8Array.from(r.map(x => x[3])), band: new Int8Array(n).fill(-1), banded: false, skipped: 0 };
}
const cell = (open: number, seen: number, unlabelled = 0): Cell => ({ open, seen, unlabelled, usd: open * 1_000 });
/** A day's totals with one block at `slot` (ms after midnight): each side's Everyone cell as given, its +PnL cell the same without the unlabelled. */
function dayOf(dayStart: number, blocks: { slot: number; long: Cell; short: Cell }[]): PositionsDay {
  const sides = (c: Cell) => ({ all: c, profitable: { ...c, unlabelled: 0 }, losing: cell(0, 0), bands: null, sizes: null, sizeUnknown: 0 });
  return { day: dayText(dayStart), dayStart, anchor: anchor(dayStart + DAY_MS + 600_000), blocks: blocks.map(b => ({ start: dayStart + b.slot, long: sides(b.long), short: sides(b.short) })) };
}
const bar = (o: Partial<BlockBar> & { long: BlockBar['long']; short: BlockBar['short'] }): BlockBar =>
  ({ start: D0 + 6 * HOUR, end: D0 + 12 * HOUR, day: dayText(D0), provisional: false, unlabelled: 0, anchor: anchor(D0 + DAY_MS + 600_000), ...o });

// ---- Sizes -----------------------------------------------------------------------------------------------------------------------------

test('size rows: edges half-open, each side counted and valued, the block\'s time half-open, the traders chosen', () => {
  const from = D0 + 6 * HOUR, to = D0 + 12 * HOUR, { profitable: P, losing: L, other: O, unlabelled: U } = DOT_GROUP;
  const d = dotsOf([
    [from - 1, 50, 1, P], [to, 50, 1, P], // outside the block
    [from, 9_999, 1, P], [from + 1, 10_000, -1, P], [from + 2, 99_999, 1, L], [from + 3, 100_000, -1, O], [from + 4, 4e7, 1, U],
  ]);
  const all = sizeRows(d, 'all', from, to);
  assert.deepEqual(all.rows.map(r => [r.lo, r.hi, r.long, r.short]), [[0, 10_000, 1, 0], [10_000, 100_000, 1, 1], [100_000, Infinity, 1, 1]]);
  assert.deepEqual(all.rows.map(r => [r.longUsd, r.shortUsd]), [[9_999, 0], [99_999, 10_000], [4e7, 100_000]]);
  assert.equal(all.n, 5); assert.equal(all.usd, 9_999 + 10_000 + 99_999 + 100_000 + 4e7);
  const plus = sizeRows(d, 'profitable', from, to);
  assert.deepEqual(plus.rows.map(r => r.long + r.short), [1, 1, 0], 'the +PnL traders\' alone');
  assert.equal(sizeRows(null, 'all', from, to).n, 0, 'no dots held: every row empty');
  assert.deepEqual(sizeBands(SIZE_EDGES_FINE).map(b => [b.lo, b.hi]), [[0, 1e3], [1e3, 1e4], [1e4, 1e5], [1e5, 1e6], [1e6, 1e7], [1e7, Infinity]]);
  assert.equal(sizeRows(d, 'all', from, to, SIZE_EDGES_FINE).rows.length, 6);
});

test('size rows add up to the block\'s Still open: a block\'s dots are its positions still open, one for one (the made-up files keep the service\'s rule)', () => {
  const f = makeFixtures({ end: D0 + 3 * DAY_MS + 5 * HOUR, days: 3, seed: 11 });
  assert.ok(f.days.size >= 3);
  for (const files of f.days.values()) {
    const totals = parseDay(JSON.parse(JSON.stringify(files.day)))!, dots = parseDots(JSON.parse(JSON.stringify(files.dots)))!;
    // The made-up files give a few positions no entry price (the reader leaves those dots out, `skipped`); every other one is a dot of its block.
    let rowsN = 0, open = 0;
    for (const block of blockBars(totals, 'all', false)) {
      const rows = sizeRows(dots, 'all', block.start, block.end), long = rows.rows.reduce((a, r) => a + r.long, 0), short = rows.rows.reduce((a, r) => a + r.short, 0);
      assert.ok(long <= block.long.open && short <= block.short.open, `${block.day} ${block.start}`);
      rowsN += long + short; open += block.long.open + block.short.open;
    }
    assert.equal(rowsN + dots.skipped, open, totals.day);
  }
});

test('the Sizes rows: counts in their sides\' colours, a strip of the value split, a dash for an empty row, shares in whole per cent', () => {
  const from = D0 + 6 * HOUR, s = sizeRows(dotsOf([[from, 2_000, 1, 1], [from + 1, 3_000, -1, 1], [from + 2, 500_000, -1, 1]]), 'all', from, from + BLOCK_MS);
  const { heads, rows } = sizesTable(s, p);
  assert.deepEqual(heads, ['Still open', 'Longs', 'Shorts', 'Value', 'Share'], 'the rows say they count the positions still open');
  assert.deepEqual(rows.map(r => r[0]!.text), ['<$10K', '$10K–100K', '$100K+']);
  const short = sizesTable(sizeRows(dotsOf([[from, 2_000, 1, 1], [from + 2, 500_000, -1, 1]]), 'all', from, from + BLOCK_MS, SIZE_EDGES_SHORT), p);
  assert.deepEqual(short.rows.map(r => r[0]!.text), ['<$100K', '$100K+'], 'two rows where the pane holds no more under their titles');
  assert.deepEqual([rows[0]![1]!.color, rows[0]![2]!.color], [tableInk(p.bid, p), tableInk(p.ask, p)], 'longs in the buy colour, shorts in the sell colour');
  assert.equal(rows[2]![1]!.color, p.muted, 'a side with none is muted');
  assert.equal(rows[0]![3]!.minW, 64); assert.equal(typeof rows[0]![3]!.paint, 'function');
  assert.deepEqual([rows[1]![3]!.text, rows[1]![3]!.paint, rows[1]![4]!.text], ['–', undefined, '–'], 'an empty row draws no strip');
  assert.deepEqual(rows.map(r => r[4]!.text), ['1%', '–', '99%']);
  assert.equal(sizesTable(null, p).rows.length, 1, 'no dots held: one row of dashes');
  assert.deepEqual([shareText(0.4, 100), shareText(0, 100), shareText(50, 100), shareText(1, 0)], ['<1%', '0%', '50%', '0%']);
  assert.deepEqual([bandName(0, 1e3), bandName(1e6, 1e7), bandName(1e7, Infinity), usdShort(2.5e9)], ['<$1K', '$1M–10M', '$10M+', '$2.5B']);
});

/** A context that records what is filled, with the alpha and colour it was filled in. */
function recorder() {
  const calls: (string | number)[][] = [];
  const ctx = { fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1, fillRect: (x: number, y: number, w: number, h: number) => calls.push(['rect', ctx.fillStyle, ctx.globalAlpha, x, w]),
    beginPath: () => undefined, moveTo: (x: number) => calls.push(['move', x]), lineTo: (x: number) => calls.push(['line', x]), stroke: () => calls.push(['stroke', ctx.strokeStyle]),
    arc: (x: number) => calls.push(['arc', x]), fill: () => calls.push(['fill', ctx.fillStyle]), save: () => calls.push(['save']), restore: () => calls.push(['restore']),
    setLineDash: (d: number[]) => calls.push(['dash', d.length ? d.join(',') : 'none']) };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

test('the strip of a row\'s value: longs from the left in the buy colour, the side holding more stronger, a mark at half way; equal sides alike', () => {
  const r = recorder();
  splitPaint(300, 100, p)(r.ctx, 0, 0, 100, 13);
  assert.deepEqual(r.calls.slice(0, 2).map(c => [c[1], c[2], c[4]]), [[tableInk(p.bid, p), 0.85, 75], [tableInk(p.ask, p), 0.42, 25]]);
  assert.equal(r.calls[2]![1], p.text, 'the mark at half way');
  const tie = recorder(); splitPaint(5, 5, p)(tie.ctx, 0, 0, 100, 13);
  assert.deepEqual(tie.calls.slice(0, 2).map(c => c[2]), [0.62, 0.62], 'neither side leads: alike');
  const none = recorder(); splitPaint(0, 0, p)(none.ctx, 0, 0, 100, 13);
  assert.equal(none.calls.length, 0);
});

// ---- Usual -----------------------------------------------------------------------------------------------------------------------------

test('the days before: the calendar 28 before the block\'s day that the service holds, oldest first; never the day itself or a later one', () => {
  const day = '2026-01-30', back = (k: number) => dayText(Date.parse(`${day}T00:00:00Z`) - k * DAY_MS);
  assert.deepEqual(pastDays(day, [day, back(1), back(USUAL_DAYS), back(USUAL_DAYS + 1), back(-1), back(5), 'nonsense']), [back(USUAL_DAYS), back(5), back(1)]);
  assert.deepEqual(pastDays('not a day', [back(1)]), []);
});

test('a spread: quartiles linear between ranks, figures that are no numbers left out, none for nothing', () => {
  assert.deepEqual(spread([5, 1, 4, 2, 3]), { n: 5, lo: 1, q1: 2, med: 3, q3: 4, hi: 5 });
  assert.deepEqual(spread([10, 20]), { n: 2, lo: 10, q1: 12.5, med: 15, q3: 17.5, hi: 20 });
  assert.deepEqual(spread([NaN, 7]), { n: 1, lo: 7, q1: 7, med: 7, q3: 7, hi: 7 });
  assert.equal(spread([]), null);
});

test('the usual: the same slot alone; Everyone\'s seen with the unlabelled and never under Still open; Held day by day; a mostly unlabelled day left out', () => {
  const slot = 6 * HOUR, other = 12 * HOUR;
  const past = [
    dayOf(D0, [{ slot, long: cell(8, 10), short: cell(3, 4) }, { slot: other, long: cell(900, 900), short: cell(900, 900) }]),
    // Seen 4 + 2 unlabelled = 6 for Everyone; +PnL: 4, never under its 5 open. The other block keeps the day's unlabelled share low.
    dayOf(D0 + DAY_MS, [{ slot, long: cell(5, 4, 2), short: cell(0, 0) }, { slot: other, long: cell(30, 30), short: cell(0, 0) }]),
    dayOf(D0 + 2 * DAY_MS, [{ slot, long: cell(10, 10, 5), short: cell(2, 2) }]), // half its positions unlabelled: left out
    dayOf(D0 + 3 * DAY_MS, [{ slot: other, long: cell(1, 1), short: cell(1, 1) }]), // no block in the slot
  ];
  const all = usualOf(past, slot, 'all');
  assert.equal(all.days, 2);
  assert.deepEqual([all.long.seen!.lo, all.long.seen!.hi], [6, 10]);
  assert.ok(Math.abs(all.long.held!.med - (0.8 + 5 / 6) / 2) < 1e-12, 'Held: the median of each day\'s share, not the summed counts\' share (13 / 16)');
  assert.equal(all.short.held!.n, 1, 'a day with none seen has no Held');
  const plus = usualOf(past, slot, 'profitable');
  assert.deepEqual([plus.long.seen!.lo, plus.long.held!.hi], [5, 1], 'never under Still open');
  assert.equal(usualOf(past, 18 * HOUR, 'all').days, 0);
  assert.deepEqual([slotOf(D0 + 18 * HOUR), slotOf(D0 - 6 * HOUR), isSlot(6 * HOUR), isSlot(7 * HOUR), isSlot(DAY_MS)], [18 * HOUR, 18 * HOUR, true, false, false]);
});

test('a block\'s Seen open is final on a sealed day, and today once the latest snapshot is two hours past the block\'s end', () => {
  const end = D0 + 12 * HOUR;
  assert.equal(seenFinal({ provisional: false, end, anchor: anchor(end) }), true);
  assert.equal(seenFinal({ provisional: true, end, anchor: anchor(end + SEEN_SETTLE_MS - 1) }), false);
  assert.equal(seenFinal({ provisional: true, end, anchor: anchor(end + SEEN_SETTLE_MS) }), true);
});

const usual = (days: number): UsualRead => ({ asked: days, waiting: 0, usual: { days,
  long: { seen: spread([80, 90, 100, 110, 120]), held: spread([0.5, 0.6, 0.7]) }, short: { seen: spread([40, 50, 60]), held: spread([0.4, 0.5]) } } });

test(`the Usual rows: each side's count, the days' median and its track on one scale for both sides; "Seen so far" at the head while it can grow; Held only on a sealed day`, () => {
  const sealed = usualTable(bar({ long: { seen: 150, open: 90, usd: 1 }, short: { seen: 50, open: 25, usd: 1 } }), usual(10), p, true);
  assert.deepEqual(sealed.heads, ['', 'Seen open', 'Median', '10 days before'], 'the days that came, never "last": a pinned day has its own days before');
  assert.equal(sealed.rows.length, 5, 'room on a sealed day: Held under a heading of its own, then its rows');
  assert.deepEqual(sealed.sides, [1, -1, 0, 1, -1], 'the heading lights nothing; each row its side');
  assert.deepEqual(sealed.rows.slice(0, 2).map(r => [r[1]!.text, r[1]!.bold, r[2]!.text, r[2]!.color]), [['150', true, '100', p.muted], ['50', true, '50', p.muted]], 'the count, then the days\' median');
  assert.deepEqual([sealed.rows[2]![0]!.text, sealed.rows[2]![1]!.text, sealed.rows[2]![1]!.color], ['', 'Held', p.muted], 'Held heads its own figures, not under Seen open');
  assert.deepEqual([sealed.rows[3]![0]!.text, sealed.rows[3]![1]!.text, sealed.rows[3]![2]!.text], ['▲ Longs', '60%', '60%'], 'Held and its days\' median on a sealed day');
  assert.deepEqual([sealed.rows[0]![0]!.color, sealed.rows[1]![0]!.color], [tableInk(p.bid, p), tableInk(p.ask, p)]);
  assert.equal(sealed.rows[0]![3]!.minW, TRACK_W);
  // One scale from 0 for both sides, to the farthest of their counts and hairlines (longs' days end at 120, their count 150), a little beyond.
  const r0 = recorder(); sealed.rows[0]![3]!.paint!(r0.ctx, 0, 0, 106, 13);
  const r1 = recorder(); sealed.rows[1]![3]!.paint!(r1.ctx, 0, 0, 106, 13);
  const dot = (r: ReturnType<typeof recorder>): number => r.calls.filter(c => c[0] === 'arc').pop()![1] as number;
  assert.ok(Math.abs(dot(r0) - (5 + 96 * 150 / (150 * 1.06))) < 1e-9 && Math.abs(dot(r1) - (5 + 96 * 50 / (150 * 1.06))) < 1e-9, 'both rows on one scale');
  assert.equal(usualTable(bar({ long: { seen: 150, open: 90, usd: 1 }, short: { seen: 50, open: 25, usd: 1 } }), usual(10), p, false).rows.length, 2, 'no room: the sides alone');
  const end = D0 + 12 * HOUR, today = bar({ provisional: true, anchor: anchor(end + HOUR), long: { seen: 130, open: 120, usd: 1 }, short: { seen: 30, open: 20, usd: 1 } });
  const soFar = usualTable(today, usual(10), p, true);
  assert.equal(soFar.heads[1], 'Seen so far', 'both counts can still grow: said over both');
  assert.deepEqual([soFar.rows.length, soFar.sides], [2, [1, -1]], 'today\'s Held changes until the snapshot: not here, even with room');
  assert.deepEqual(soFar.rows.map(r => [r[1]!.text, r[1]!.bold, r[1]!.color, r[2]!.text]), [['130', false, p.text, '100'], ['30', false, p.text, '50']], 'counts in the text colour, the median beside them');
  const settled = usualTable({ ...today, anchor: anchor(end + SEEN_SETTLE_MS) }, usual(10), p, true);
  assert.deepEqual([settled.heads[1], settled.rows.length, settled.rows[0]![1]!.bold], ['Seen open', 2, true], 'final once no later sighting can come; Held still today\'s');
  const few = usualTable(today, usual(USUAL_MIN_DAYS - 1), p, false);
  assert.deepEqual([few.heads[3], few.rows[0]![2]!.text], ['Days before', '–'], 'too few days: no median and no track');
  const r = recorder(); few.rows[0]![3]!.paint!(r.ctx, 0, 0, 80, 13);
  assert.equal(r.calls.length, 0);
  assert.deepEqual(usualTable(null, null, p, true).heads[1], 'Seen open');
});

test('a range\'s hairline ends at its highest day, or at the box plot\'s fence where a far day passes it; a middle half of no width has none', () => {
  assert.equal(whiskerEnd(spread([10, 20, 30, 40, 50])!), 50);
  assert.equal(whiskerEnd(spread([10, 11, 12, 13, 100])!), 13 + 1.5 * 2, 'one far day: the fence');
  assert.equal(whiskerEnd(spread([5, 5, 5, 5, 9])!), 9, 'no middle half: the highest');
});

test('the track of a figure among the usual: a rail as long in every row, the hairline, the middle half, the median, the block a dot with a gap around it; a ring in its side\'s colour while it can grow', () => {
  const s = spread([10, 20, 30, 40, 50])!, filled = recorder();
  rangePaint(s, 25, { lo: 0, hi: 100 }, true, 'INK', p)(filled.ctx, 0, 0, 106, 13);
  assert.deepEqual(filled.calls.map(c => c[0]), ['move', 'line', 'stroke', 'move', 'line', 'stroke', 'rect', 'rect', 'arc', 'fill', 'arc', 'fill']);
  assert.deepEqual(filled.calls.slice(0, 2).map(c => c[1]), [5, 101], 'the rail across the whole cell');
  assert.deepEqual(filled.calls.slice(3, 5).map(c => c[1]), [5 + 96 * 0.1, 5 + 96 * 0.5], 'the hairline from the lowest to the highest');
  assert.deepEqual(filled.calls.slice(8, 12), [['arc', 5 + 96 * 0.25], ['fill', p.panel], ['arc', 5 + 96 * 0.25], ['fill', 'INK']], 'a gap of the panel, then the dot at its value');
  for (const v of [25, 45]) {
    const ring = recorder(); rangePaint(s, v, { lo: 0, hi: 100 }, false, 'INK', p)(ring.ctx, 0, 0, 106, 13);
    assert.deepEqual(ring.calls.slice(-1), [['stroke', 'INK']], `a ring still growing in its side's colour (${v})`);
  }
  const far = recorder(); rangePaint(spread([10, 11, 12, 13, 100])!, 12, { lo: 0, hi: 20 }, true, 'INK', p)(far.ctx, 0, 0, 106, 13);
  const dash = far.calls.findIndex(c => c[0] === 'dash');
  assert.deepEqual(far.calls.slice(3, 5).map(c => c[1]), [5 + 96 * 0.5, 5 + 96 * 0.8], 'the hairline to the fence');
  assert.deepEqual(far.calls.slice(dash, dash + 5), [['dash', '1.5,2.5'], ['move', 5 + 96 * 0.8], ['line', 101], ['stroke', p.muted], ['dash', 'none']], 'dotted on to the track\'s end');
  const zoomed = recorder(); rangePaint(s, 25, { lo: 20, hi: 30 }, true, 'INK', p)(zoomed.ctx, 0, 0, 106, 13);
  assert.equal(zoomed.calls.filter(c => c[0] === 'arc').pop()![1], 5 + 96 * 0.5, 'a scale from lo to hi');
  const flat = recorder(); rangePaint(s, 25, { lo: 5, hi: 5 }, true, 'INK', p)(flat.ctx, 0, 0, 106, 13);
  assert.equal(flat.calls.length, 0, 'no scale, nothing drawn');
});

test('the Held scale: both rows\' days and figures, a little beyond, never narrower than its least span, within 0 to 100 %', () => {
  const close = (a: { lo: number; hi: number }, b: { lo: number; hi: number }): void => { assert.ok(Math.abs(a.lo - b.lo) < 1e-9 && Math.abs(a.hi - b.hi) < 1e-9, JSON.stringify([a, b])); };
  close(heldScale([0.5, 0.7, 0.6, null, undefined]), { lo: 0.6 - 0.112, hi: 0.6 + 0.112 });
  close(heldScale([0.6, 0.61]), { lo: 0.605 - HELD_MIN_SPAN / 2, hi: 0.605 + HELD_MIN_SPAN / 2 });
  close(heldScale([0.98, 1]), { lo: 1 - HELD_MIN_SPAN, hi: 1 });
  close(heldScale([0, 0.01]), { lo: 0, hi: HELD_MIN_SPAN });
  close(heldScale([0, 1]), { lo: 0, hi: 1 });
  close(heldScale([]), { lo: 0, hi: 1 });
});

test('what the Usual view says under its rows: only what holds at the moment (reading, too few, until when today\'s count can grow)', () => {
  const end = D0 + 12 * HOUR, today = bar({ provisional: true, anchor: anchor(end + HOUR), long: { seen: 1, open: 1, usd: 1 }, short: { seen: 1, open: 1, usd: 1 } });
  assert.deepEqual(usualLines(today, { ...usual(10), waiting: 2 }).map(l => l.text), ['Reading the days before…', 'So far: positions opened in this block can still be first seen until 14:00 UTC.']);
  const sealed = bar({ long: { seen: 1, open: 1, usd: 1 }, short: { seen: 1, open: 1, usd: 1 } });
  assert.equal(usualLines(sealed, usual(3))[0]!.text, 'Only 3 days before have this block: too few to compare.');
  assert.deepEqual(usualLines(sealed, usual(10)), [], 'a sealed day with its days read: nothing to add (the help explains the scale)');
  assert.equal(usualLines(null, usual(10)).length, 0);
});

test('the block on the line of the buttons: in full (pinned said), its day and hours, or its hours alone', () => {
  const b = bar({ long: { seen: 1, open: 1, usd: 1 }, short: { seen: 1, open: 1, usd: 1 } });
  assert.match(blockWords(b, true, 'full'), /06:00–12:00 UTC · pinned$/);
  assert.equal(blockWords(b, false, 'day'), 'Jan 10 06–12');
  assert.equal(blockWords(b, true, 'hours'), '06–12');
  assert.equal(blockWords(null, false, 'hours'), 'no data');
});

// ---- the setting -----------------------------------------------------------------------------------------------------------------------

test('the view is kept: read back, anything else the figures, written only on a change', () => {
  assert.equal(readPositionsSettings(JSON.stringify({ v: 1, detail: 'usual' })).detail, 'usual');
  assert.equal(readPositionsSettings(JSON.stringify({ v: 1, detail: 'pie' })).detail, 'table');
  assert.equal(readPositionsSettings(JSON.stringify({ v: 1 })).detail, 'table');
  const data = new Map<string, string>(), prefs = new PositionsPrefs({ getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } });
  let told = 0; prefs.subscribe(() => { told++; });
  prefs.set({ detail: 'sizes' });
  assert.equal((JSON.parse(data.get(POSITIONS_STORE)!) as { detail: string }).detail, 'sizes');
  prefs.set({ detail: 'sizes' });
  assert.equal(told, 1);
});

// ---- the days before's totals --------------------------------------------------------------------------------------------------------

const LEVELS = 'https://levels.liquiditymapper.com/v1/btc/liquidations.json';
const PASS = 'v1.eyJzdWIiOiJwYXRyZW9uOjEiLCJleHAiOjk5OTk5OTk5OTk5OTksImVudCI6MTB9.c2ln';
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 2)); };

test('the days before\'s totals: read alone (no dots), two at once, with the pass; the pane told and the map\'s dots left alone; a pair\'s used; a gap waits; a reset lets go', async () => {
  const END = D0 + 12 * DAY_MS + 5 * HOUR, f = makeFixtures({ end: END, days: 12, seed: 5 });
  const asked: string[] = [], missing = f.index.days[2]!;
  let inFlight = 0, most = 0, pass: string | null = PASS;
  const fetch = async (url: string, given: string): Promise<LiqAnswer> => {
    const at = url.replace('https://levels.liquiditymapper.com', ''), daily = /\/positions\/\d/.test(at);
    asked.push(at);
    if (daily) { inFlight++; most = Math.max(most, inFlight); }
    await new Promise(r => setTimeout(r, 1));
    if (daily) inFlight--;
    if (given !== PASS) return { status: 403, body: { error: 'plus_required' } };
    if (at.endsWith('/positions-index.json')) return { status: 200, body: JSON.parse(JSON.stringify(f.index)) };
    if (at.endsWith('/positions-today.json')) return { status: 200, body: JSON.parse(JSON.stringify(f.today!.day)) };
    if (at.endsWith('/positions-dots-today.json')) return { status: 200, body: JSON.parse(JSON.stringify(f.today!.dots)) };
    const m = /\/positions(-dots)?\/(\d{4}-\d{2}-\d{2})\.json$/.exec(at), files = m && m[2] !== missing ? f.days.get(m[2]!) : undefined;
    return files ? { status: 200, body: JSON.parse(JSON.stringify(m![1] ? files.dots : files.day)) } : { status: 404, body: null };
  };
  let now = END;
  const source = new PositionsSource({ fetch, now: () => now, pass: () => pass, urls: () => positionsUrls(LEVELS) });
  let changed = 0; source.listen(() => { changed++; });
  source.want(END - HOUR, END);
  for (let i = 0; i < 4; i++) { await settle(); source.want(END - HOUR, END); }
  assert.ok(source.index, 'the index first');
  const days = pastDays(dayText(END), source.index!.days), before = asked.length, changes = changed, version = source.totalsVersion;
  let told = 0;
  const first = source.wantTotals(days, () => { told++; });
  assert.deepEqual(first, { held: 0, waiting: days.length });
  assert.equal(asked.length - before, TOTALS_AT_ONCE, 'two at once');
  for (let i = 0; i < 20; i++) { await settle(); source.wantTotals(days, () => { told++; }); }
  const end = source.wantTotals(days, () => { told++; });
  assert.deepEqual(end, { held: days.length - 1, waiting: 0 }, 'all but the gap held, nothing on its way');
  assert.ok(most <= TOTALS_AT_ONCE, `at most two days\' totals at once: ${most}`);
  assert.ok(asked.slice(before).every(a => /\/positions\/\d{4}-\d{2}-\d{2}\.json$/.test(a)), 'totals alone, never their dots');
  assert.equal(new Set(asked.slice(before)).size, asked.length - before, 'each day once');
  assert.equal(changed, changes, 'the source\'s listeners (which let go of the map\'s dots) are not told');
  assert.ok(told >= days.length, 'the pane is told as each read ends');
  assert.ok(source.totalsVersion > version);
  assert.equal(source.totalsOf(days[0]!)?.day, days[0]);
  // The gap is asked again only after its wait.
  const quiet = asked.length;
  source.wantTotals(days, () => undefined); await settle();
  assert.equal(asked.length, quiet);
  now += MISSING_WAIT_MS; source.wantTotals(days, () => undefined); await settle();
  assert.deepEqual(asked.slice(quiet), [`/v1/plus/btc/positions/${missing}.json`]);
  // A day whose pair is held needs no read of its own.
  const yesterday = days[days.length - 1]!, yStart = Date.parse(`${yesterday}T00:00:00Z`);
  const fresh = new PositionsSource({ fetch, now: () => now, pass: () => pass, urls: () => positionsUrls(LEVELS) });
  fresh.want(yStart, yStart + DAY_MS);
  for (let i = 0; i < 6; i++) { await settle(); fresh.want(yStart, yStart + DAY_MS); }
  const n = asked.length;
  assert.deepEqual(fresh.wantTotals([yesterday], () => undefined), { held: 1, waiting: 0 });
  assert.equal(asked.length, n);
  // No pass: nothing asked; a reset lets the totals go.
  pass = null; const m = asked.length;
  fresh.wantTotals(days, () => undefined); await settle();
  assert.equal(asked.length, m);
  const v = source.totalsVersion; source.reset();
  assert.equal(source.totalsOf(days[0]!), null); assert.ok(source.totalsVersion > v);
});

// ---- the table's new parts -------------------------------------------------------------------------------------------------------------

const measure = (text: string): number => text.length * 5;
const room = (over: Partial<TableRoom> = {}): TableRoom => ({ w: 700, h: 140, plotW: 400, axisW: 60, pointing: false, ...over });
const rowsOf = (k: number, extra: Partial<TableCell> = {}): TableCell[][] => Array.from({ length: k }, () => [{ text: 'name' }, { text: '12' }, { text: '', ...extra }]);

test('a cell\'s least width widens its column; a graphic is drawn in its cell\'s box, the canvas put back after it', () => {
  const plain = placeTable(measure, room(), { heads: ['', 'A', 'B'], rows: rowsOf(2), minCols: 3 })!;
  const wide = placeTable(measure, room(), { heads: ['', 'A', 'B'], rows: rowsOf(2, { minW: 64 }), minCols: 3 })!;
  assert.equal(wide.width - plain.width, 64 - 5, 'the column as wide as its least width (its title was 5 px)');
  const boxes: number[][] = [];
  const spec: TableSpec = { heads: ['', 'A', 'B'], rows: rowsOf(2, { minW: 64, paint: (_c, x, y, w, h) => { boxes.push([x, y, w, h]); } }), minCols: 3, foot: 'f', focus: -1 };
  const at = placeTable(measure, room(), spec)!, r = recorder();
  const ctx = Object.assign(r.ctx, { font: '', textAlign: '', fillText: () => undefined, strokeRect: () => undefined, measureText: (s: string) => ({ width: measure(s) }) });
  paintTable(ctx, { panel: 'P', line: 'L', text: 'T', muted: 'M' }, at, spec, -1);
  assert.equal(boxes.length, 2);
  assert.deepEqual(boxes[0], [at.rights[2]! - 64, at.first, 64, at.rowH]);
  assert.ok(r.calls.filter(c => c[0] === 'save').length === 2 && r.calls.filter(c => c[0] === 'restore').length === 2);
});

test('no foot row: the titles kept where a foot would have cost them, and the table counts as framed with its titles alone', () => {
  const spec = { heads: ['', 'A', 'B'], rows: rowsOf(3), minCols: 3 };
  const withFoot = placeTable(measure, room({ h: 60 }), spec)!, footless = placeTable(measure, room({ h: 60 }), { ...spec, footless: true })!;
  assert.deepEqual([withFoot.titles, withFoot.foot], [false, true]);
  assert.deepEqual([footless.titles, footless.foot, footless.rowH], [true, false, 14]);
});

test('titled rows: as many rows as a footless table keeps its titles over, by the placement\'s own rule, at every height', () => {
  for (let h = 20; h <= 240; h++) {
    const k = titledRowsFit(h), spec = (n: number) => ({ heads: ['', 'A', 'B'], rows: rowsOf(n), minCols: 3, footless: true });
    if (k > 0) assert.equal(placeTable(measure, room({ h }), spec(k))?.titles, true, `${k} rows at ${h} px keep their titles`);
    const more = placeTable(measure, room({ h }), spec(k + 1));
    assert.ok(!more || !more.titles, `${k + 1} rows at ${h} px lose them`);
  }
  assert.equal(titledRowsFit(63 - 16), 2, 'the pane at its first height, under the buttons\' line: two rows');
  assert.equal(titledRowsFit(3 * 12 + 4 - 1), 1);
});

test('room kept over the rows: the table placed in the height less it and standing that much lower; a plate reaching over it', () => {
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ left: 0, top: 0 }), style: { cursor: '' } } as unknown as HTMLCanvasElement;
  const r = recorder(), ctx = Object.assign(r.ctx, { font: '', textAlign: '', fillText: () => undefined, strokeRect: () => undefined, measureText: (s: string) => ({ width: measure(s) }) });
  const spec: TableSpec = { heads: ['', 'A', 'B'], rows: rowsOf(2), minCols: 3, foot: 'f', focus: -1 };
  const narrow = room({ w: 400 + 60 + 20, pointing: true });
  const alone = placeTable(measure, { ...narrow, h: narrow.h - 16 }, spec)!;
  const table = new PaneTable({ canvas, left: () => 0, rangeGesture: () => false, invalidate: () => undefined, top: () => 16 });
  const at = table.draw(ctx, { panel: 'P', line: 'L', text: 'T', muted: 'M' }, narrow, spec)!;
  assert.deepEqual([at.y0, at.first, at.above, at.plate], [alone.y0 + 16, alone.first + 16, 16, true]);
  const plate = r.calls.find(c => c[0] === 'rect' && c[1] === 'P')!;
  assert.ok(plate, 'the plate drawn');
  const none = new PaneTable({ canvas, left: () => 0, rangeGesture: () => false, invalidate: () => undefined });
  assert.equal(none.draw(ctx, { panel: 'P', line: 'L', text: 'T', muted: 'M' }, narrow, spec)!.above, undefined, 'without it the table is as before');
});

// ---- words -------------------------------------------------------------------------------------------------------------------------------

test('the views\' words are in every pack, with their placeholders', () => {
  const src = ['src/app/positions/detail-table.ts', 'src/app/panes/positions-pane.ts'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const keys = new Set<string>();
  for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]!.replace(/\\'/g, '\''));
  for (const m of src.matchAll(/\btn\([^,]+,\s*'(?:[^'\\]|\\.)*',\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]!.replace(/\\'/g, '\''));
  const ours = ['Table', 'Sizes', 'Usual', 'Value', 'Share', 'Median', 'Held', 'Still open', 'Seen open', 'Seen so far', 'Days before', '{n} days before', 'Reading the days before…',
    'Only {n} days before have this block: too few to compare.', 'Positions closed by then have no size and are in no row.'];
  for (const k of ours) assert.ok(keys.has(k), `used: ${k}`);
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(fs.readFileSync(path.join('src/app/i18n', `${lang}.json`), 'utf8')) as Record<string, string | Record<string, string>>;
    for (const key of keys) {
      const said = pack[key];
      assert.ok(said !== undefined, `${lang}: ${key}`);
      const forms = typeof said === 'string' ? [said] : Object.values(said);
      for (const form of forms) for (const holder of key.match(/\{\w+\}/g) ?? []) assert.ok(form.includes(holder), `${lang}: ${key} keeps ${holder}`);
    }
  }
});

test('the views\' line goes when hidden: its own display must not outweigh [hidden] (it stood over the Market orders table)', () => {
  const css = fs.readFileSync('src/app/styles.css', 'utf8');
  assert.match(css, /\.pane \.pos-detail \{[^}]*display: flex/, 'the line is laid out as a row');
  assert.match(css, /\.pane \.pos-detail\[hidden\] \{ display: none; \}/, 'and a rule as strong takes it away while hidden');
  const at = (re: RegExp): number => css.search(re);
  assert.ok(at(/\.pane \.pos-detail\[hidden\]/) > at(/\.pane \.pos-detail \{/), 'after the rule it overrides');
});

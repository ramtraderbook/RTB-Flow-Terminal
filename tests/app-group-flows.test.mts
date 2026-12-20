import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FLOW_MAX_DAYS, GroupFlows, flowBandOrder, flowUrls, netBuying, readFlowRollup, readFlowRows, unusual, whoClosed,
  type FlowCell, type FlowRollupRow, type FlowRow,
} from '../src/app/group-flows.ts';
import type { LiqAnswer } from '../src/app/liq-history.ts';
import { GroupsPanel, groupRowFigure, groupsButtonText } from '../src/app/positions/groups-panel.ts';
import { Positions } from '../src/app/positions/positions.ts';
import { PositionsPrefs } from '../src/app/positions/settings.ts';
import { PositionsSource } from '../src/app/positions/source.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import { setUnits } from '../src/app/units.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const LEVELS_URL = 'https://levels.liquiditymapper.com/v1/btc/liquidations.json';
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 0));

const CELL_NAMES = ['longOpened', 'longClosed', 'shortOpened', 'shortClosed'];
const PNL_IDS = [8, 9, 10, 11, 12, 13, 14, 15];
const SIZE_IDS = [16, 1, 2, 3, 4, 5, 6, 7];

const zeroCell = (): FlowCell => [0, 0, 0, 0];
const eight = (fill?: (i: number) => FlowCell): FlowCell[] => Array.from({ length: 8 }, (_, i) => fill ? fill(i) : zeroCell());
const sumCells = (cells: readonly FlowCell[]): FlowCell => {
  let a = 0, b = 0, c = 0, d = 0;
  for (const x of cells) { a += x[0]; b += x[1]; c += x[2]; d += x[3]; }
  return [a, b, c, d];
};

function dayFile(rows: unknown[], day = '2026-12-01'): Record<string, unknown> {
  return { v: 1, coin: 'BTC', day, cell: CELL_NAMES, pnl: PNL_IDS, size: SIZE_IDS, rows };
}
function rollupFile(rows: unknown[]): Record<string, unknown> {
  return { v: 1, coin: 'BTC', hours: 4, cell: CELL_NAMES, pnl: PNL_IDS, size: SIZE_IDS, rows };
}
function rawRow(fromAsOf: number, asOf: number, fromMark: number, mark: number, pnl: FlowCell[], size: FlowCell[] | null = eight(), all: FlowCell = sumCells(pnl)): unknown[] {
  return [fromAsOf, asOf, asOf + 5 * MIN, asOf + 10 * MIN, fromMark, mark, all, pnl, size];
}
function rawRollupRow(fromAsOf: number, asOf: number, fromMark: number, mark: number, pnl: FlowCell[], size: FlowCell[] | null = eight(), coveredMs = asOf - fromAsOf, all: FlowCell = sumCells(pnl)): unknown[] {
  return [fromAsOf, asOf, asOf + 5 * MIN, asOf + 10 * MIN, fromMark, mark, all, pnl, size, coveredMs];
}
function makeRow(fromAsOf: number, asOf: number, fromMark: number, mark: number, pnl: FlowCell[], size: FlowCell[] | null = eight(), all: FlowCell = sumCells(pnl)): FlowRow {
  return { fromAsOf, asOf, createdAt: asOf + 5 * MIN, fetchedAt: asOf + 10 * MIN, fromMark, mark, all, pnl, size };
}
function makeRollup(fromAsOf: number, asOf: number, fromMark: number, mark: number, pnl: FlowCell[], size: FlowCell[] | null = eight(), coveredMs = asOf - fromAsOf, all: FlowCell = sumCells(pnl)): FlowRollupRow {
  return { ...makeRow(fromAsOf, asOf, fromMark, mark, pnl, size, all), coveredMs };
}

test('flowUrls derives group-flows index, day and 4-hour rollup URLs beside the levels URL', () => {
  const u = flowUrls(LEVELS_URL)!;
  assert.equal(u.index, 'https://levels.liquiditymapper.com/v1/plus/btc/group-flows.json');
  assert.equal(u.day('2026-12-01'), 'https://levels.liquiditymapper.com/v1/plus/btc/group-flows/2026-12-01.json');
  assert.equal(u.rollup, 'https://levels.liquiditymapper.com/v1/plus/btc/group-flows-4h.json');
  assert.equal(flowUrls('http://127.0.0.1:8791/v1/btc/liquidations.json')!.rollup, 'http://127.0.0.1:8791/v1/plus/btc/group-flows-4h.json');
  assert.equal(flowUrls('http://localhost:8790/other.json'), null);
});

test('readFlowRows and readFlowRollup validate every field, drop malformed rows and return null for bad files', () => {
  const t0 = Date.UTC(2026, 11, 1, 0, 0), t1 = t0 + 30 * MIN, t2 = t1 + 30 * MIN;
  const good1 = rawRow(t0, t1, 9_000_000, 9_010_000, eight(i => [i * 100, 10, 20, 30]), null);
  const good2 = rawRow(t1, t2, 9_010_000, 9_020_000, eight(), eight(i => [0, i * 50, 0, 0]));
  const maxPair = rawRow(t0, t0 + 3 * HOUR + MIN, 9_000_000, 9_010_000, eight(), null);
  const badRows = [
    [t0, t0, t0, t0, 9_000_000, 9_000_000, zeroCell(), eight(), null], // asOf not > fromAsOf
    [t0, t0 + 3 * HOUR + MIN + 1, t0 + 4 * HOUR, t0 + 4 * HOUR, 9_000_000, 9_010_000, zeroCell(), eight(), null], // pair > 3 h + 1 min
    [t0, t1, t1, t1, 0, 9_000_000, zeroCell(), eight(), null], // fromMark <= 0
    [t0, t1, t1, t1, 9_000_000, -1, zeroCell(), eight(), null], // mark <= 0
    [t0, t1, t1, t1, 9_000_000, 9_000_000, [-1, 0, 0, 0], eight(), null], // negative cell value
    [t0, t1, t1, t1, 9_000_000, 9_000_000, zeroCell(), eight().slice(0, 7), null], // wrong pnl length
    [t0, t1, t1, t1, 9_000_000, 9_000_000, zeroCell(), eight(), [zeroCell()]], // wrong size length
    [t0, t1, t1, t1, 9_000_000, 9_000_000, zeroCell(), eight()], // wrong tuple length
    'not-a-row',
  ];
  const rows = readFlowRows(dayFile([good1, ...badRows, good2, maxPair]), '2026-12-01')!;
  assert.equal(rows.length, 3);
  assert.equal(rows[0]!.size, null);
  assert.equal(rows[0]!.pnl[3]![0], 300);
  assert.equal(rows[1]!.size![5]![1], 250);
  assert.equal(rows[2]!.asOf - rows[2]!.fromAsOf, 3 * HOUR + MIN);

  // Bad file headers return null (including non-BTC coin, bad/missing day, or day mismatch).
  assert.equal(readFlowRows(null), null);
  assert.equal(readFlowRows([]), null);
  assert.equal(readFlowRows({ ...dayFile([]), v: 2 }), null);
  assert.equal(readFlowRows({ ...dayFile([]), coin: 'ETH' }), null);
  assert.equal(readFlowRows({ ...dayFile([]), coin: undefined }), null);
  assert.equal(readFlowRows({ ...dayFile([]), day: '2026-12' }), null);
  assert.equal(readFlowRows({ ...dayFile([]), day: 20261201 }), null);
  assert.equal(readFlowRows(dayFile([], '2026-12-01'), '2026-12-02'), null);
  assert.equal(readFlowRows({ ...dayFile([]), cell: [...CELL_NAMES].reverse() }), null);
  assert.equal(readFlowRows({ ...dayFile([]), pnl: [15, 14, 13, 12, 11, 10, 9, 8] }), null);
  assert.equal(readFlowRows({ ...dayFile([]), size: [1, 2, 3, 4, 5, 6, 7, 16] }), null);
  assert.equal(readFlowRows({ ...dayFile([]), rows: 'nope' }), null);

  // Rollup validation (coin === 'BTC', hours === 4, length 10, 0 <= coveredMs <= span + 1 s).
  const rGood = rawRollupRow(t0, t0 + 4 * HOUR, 9_000_000, 9_050_000, eight(), null, 3.5 * HOUR);
  const rSlack = rawRollupRow(t0, t0 + 4 * HOUR, 9_000_000, 9_050_000, eight(), null, 4 * HOUR + 1_000);
  const rOver = rawRollupRow(t0, t0 + 4 * HOUR, 9_000_000, 9_050_000, eight(), null, 4 * HOUR + 1_001);
  const rBadNeg = rawRollupRow(t0, t0 + 4 * HOUR, 9_000_000, 9_050_000, eight(), null, -1);
  const rBadLen = rawRow(t0, t0 + 4 * HOUR, 9_000_000, 9_050_000, eight(), null);
  const roll = readFlowRollup(rollupFile([rGood, rSlack, rOver, rBadNeg, rBadLen]))!;
  assert.equal(roll.length, 2);
  assert.equal(roll[0]!.coveredMs, 3.5 * HOUR);
  assert.equal(roll[1]!.coveredMs, 4 * HOUR + 1_000);
  assert.equal(readFlowRollup({ ...rollupFile([]), coin: 'ETH' }), null);
  assert.equal(readFlowRollup({ ...rollupFile([]), coin: undefined }), null);
  assert.equal(readFlowRollup({ ...rollupFile([]), hours: 1 }), null);
});

test('band ordering puts most profit first for PnL and largest first for size, and netBuying computes (lo - lc) - (so - sc)', () => {
  assert.deepEqual(flowBandOrder('pnl').map(b => b.key), ['pnl8', 'pnl9', 'pnl10', 'pnl11', 'pnl12', 'pnl13', 'pnl14', 'pnl15']);
  assert.deepEqual(flowBandOrder('size').map(b => b.key), ['size7', 'size6', 'size5', 'size4', 'size3', 'size2', 'size1', 'size16']);
  assert.equal(netBuying([100, 30, 20, 10]), 60); // (100 - 30) - (20 - 10)
  assert.equal(netBuying([10, 80, 50, 5]), -115);
});

test('unusual computes 24h net buying against 28-day 4h-rollup median, flags freshness, coverage and short history', () => {
  const end = Date.UTC(2026, 11, 20, 12, 0);
  const now = end + 45 * MIN;
  const mark = 100_000; // USD

  // 24 hourly day rows ending at `end`: pnl8 (index 0) sells $2.5M/h = -$60M/day; pnl9 (index 1) buys $500K/h = +$12M/day.
  // Size band size7 (stored at index 7, displayed first) buys $1M/h = +$24M/day.
  const dayRows: FlowRow[] = [];
  for (let h = 0; h < 24; h++) {
    const a = end - (24 - h) * HOUR, b = a + HOUR;
    const pnl = eight(i => i === 0 ? [0, 2_500_000, 0, 0] : i === 1 ? [500_000, 0, 0, 0] : [100_000, 100_000, 0, 0]);
    const size = eight(i => i === 7 ? [1_000_000, 0, 0, 0] : [50_000, 50_000, 0, 0]);
    dayRows.push(makeRow(a, b, mark, mark, pnl, size));
  }

  // 28 days of 4-hour rollup rows before (end - 24h): 168 blocks, every 4h block has pnl8 buying $3M (so 24h |net| = $18M),
  // pnl9 buying $2M (24h |net| = $12M), size7 buying $1M (24h |net| = $6M).
  const baseEnd = end - DAY;
  const rollup: FlowRollupRow[] = [];
  for (let k = 168; k >= 1; k--) {
    const b = baseEnd - (k - 1) * 4 * HOUR, a = b - 4 * HOUR;
    const pnl = eight(i => i === 0 ? [3_000_000, 0, 0, 0] : i === 1 ? [2_000_000, 0, 0, 0] : [1_000_000, 0, 0, 0]);
    const size = eight(i => i === 7 ? [1_000_000, 0, 0, 0] : [500_000, 0, 0, 0]);
    rollup.push(makeRollup(a, b, mark, mark, pnl, size, 4 * HOUR));
  }

  const res = unusual(dayRows, rollup, now, 'pnl');
  assert.equal(res.status, 'ok');
  assert.equal(res.asOf, end);
  assert.equal(res.bands.length, 8);
  assert.equal(res.bands[0]!.key, 'pnl8');
  assert.equal(res.bands[0]!.net, -60_000_000);
  assert.equal(res.bands[0]!.netCoin, -600); // -$60M at $100K/BTC
  assert.equal(res.bands[0]!.usual, 18_000_000);
  assert.ok(Math.abs(res.bands[0]!.times! - 60 / 18) < 1e-9);
  assert.equal(res.bands[1]!.net, 12_000_000);
  assert.equal(res.bands[1]!.usual, 12_000_000);
  assert.equal(res.bands[1]!.times, 1);
  assert.equal(res.lead?.key, 'pnl8', 'largest times >= 2 is the lead');

  // Size split puts largest band (size7) first.
  const sz = unusual(dayRows, rollup, now, 'size');
  assert.equal(sz.status, 'ok');
  assert.equal(sz.bands[0]!.key, 'size7');
  assert.equal(sz.bands[7]!.key, 'size16');
  assert.equal(sz.bands[0]!.net, 24_000_000);
  assert.equal(sz.bands[0]!.usual, 6_000_000);
  assert.equal(sz.bands[0]!.times, 4);
  assert.equal(sz.lead?.key, 'size7');

  // Empty rows, old data (> 3h), incomplete 24h (< 80%), and too little baseline history (< 60 windows).
  assert.equal(unusual([], rollup, now, 'pnl').status, 'empty');
  assert.equal(unusual(dayRows, rollup, end + 6 * HOUR + 1, 'pnl').status, 'old');
  assert.equal(unusual(dayRows.slice(5), rollup, now, 'pnl').status, 'incomplete'); // 19h / 24h = 79.2% < 80%
  // When it should be back: 12 minutes more make the 19.2 hours it needs (looked for five minutes at a time), and a snapshot's own wait.
  const short = unusual(dayRows.slice(5), rollup, now, 'pnl'), tail = dayRows[dayRows.length - 1]!;
  assert.ok(short.status === 'incomplete');
  assert.equal(short.back - tail.asOf - Math.max(0, tail.fetchedAt - tail.asOf), 15 * 60_000);
  // A hole in the middle: it is back only once enough of the hole has left the window.
  const holed = unusual(dayRows.filter((_, i) => i < 4 || i >= 11), rollup, now, 'pnl');
  assert.ok(holed.status === 'incomplete' && holed.back - tail.asOf > 4 * 3_600_000 && holed.back - tail.asOf < 8 * 3_600_000);
  const shortHistory = unusual(dayRows, rollup.slice(-50), now, 'pnl');
  assert.equal(shortHistory.status, 'no-history');
  assert.equal(shortHistory.bands[0]!.usual, null);
  assert.equal(shortHistory.bands[0]!.times, null);

  // Windows with < 80% coveredMs in rollup are excluded from baseline.
  const sparseRollup = rollup.map(r => ({ ...r, coveredMs: 2 * HOUR }));
  assert.equal(unusual(dayRows, sparseRollup, now, 'pnl').status, 'no-history');
});

test('unusual normalises baseline and 24h multiple by coverage: constant $1M/h with jittered valid pairs gives usual = $24M and times = 1.00 while displaying raw net', () => {
  // Build 35 days of contiguous snapshot pairs with realistic jitter (multiples of 3 min so $1M/h is whole dollars per pair).
  const tStart = Date.UTC(2026, 10, 1, 0, 0), mark = 100_000;
  const jitterMin = [-12, 9, -6, 15, -9, 6, 3, -15, 12, -3];
  const totalHours = 35 * 24;
  const ts = Array.from({ length: totalHours + 1 }, (_, i) => tStart + i * HOUR + jitterMin[i % jitterMin.length]! * MIN);
  const allPairs: FlowRow[] = [];
  for (let i = 1; i < ts.length; i++) {
    const fromAsOf = ts[i - 1]!, asOf = ts[i]!;
    const usd = Math.round(((asOf - fromAsOf) / HOUR) * 1_000_000);
    const pnl = eight(k => k === 0 ? [usd, 0, 0, 0] : k === 1 ? [0, usd, 0, 0] : zeroCell());
    allPairs.push(makeRow(fromAsOf, asOf, mark, mark, pnl));
  }

  // Group into valid 4-hour UTC rollup blocks per CONTRACT-group-flows.md (coverage never exceeds span).
  const byBlock = new Map<number, FlowRow[]>();
  for (const r of allPairs) {
    const b = Math.floor(r.asOf / (4 * HOUR));
    const list = byBlock.get(b);
    if (list) list.push(r); else byBlock.set(b, [r]);
  }
  const rollup: FlowRollupRow[] = [];
  for (const [, group] of [...byBlock.entries()].sort((a, b) => a[0] - b[0])) {
    const pnl = eight(k => {
      let a = 0, b = 0, c = 0, d = 0;
      for (const r of group) { a += r.pnl[k]![0]; b += r.pnl[k]![1]; c += r.pnl[k]![2]; d += r.pnl[k]![3]; }
      return [a, b, c, d];
    });
    const coveredMs = group.reduce((s, r) => s + (r.asOf - r.fromAsOf), 0);
    const first = group[0]!, last = group[group.length - 1]!;
    assert.ok(coveredMs <= last.asOf - first.fromAsOf, 'valid rollup row: coverage never exceeds span');
    rollup.push(makeRollup(first.fromAsOf, last.asOf, first.fromMark, last.mark, pnl, eight(), coveredMs));
  }
  // Confirm jitter actually varies 4h block durations (not all equal to 4h).
  const durations = new Set(rollup.map(r => r.coveredMs));
  assert.ok(durations.size >= 3, 'jittered blocks span varying durations');

  const end = allPairs[allPairs.length - 1]!.asOf;
  const recent = allPairs.slice(-30);
  const res = unusual(recent, rollup, end + 15 * MIN, 'pnl');
  assert.equal(res.status, 'ok');
  // Constant $1M/h gives usual = $24M and times = 1.00 to within a cent-level tolerance for both buying and selling bands.
  assert.ok(Math.abs(res.bands[0]!.usual! - 24_000_000) < 0.01, `usual=${res.bands[0]!.usual}`);
  assert.ok(Math.abs(res.bands[0]!.times! - 1) < 1e-6, `times=${res.bands[0]!.times}`);
  assert.ok(Math.abs(res.bands[1]!.usual! - 24_000_000) < 0.01, `sell usual=${res.bands[1]!.usual}`);
  assert.ok(Math.abs(res.bands[1]!.times! - 1) < 1e-6, `sell times=${res.bands[1]!.times}`);

  // With a 3-hour gap inside the last 24h (~87.5% covered >= 80%), displayed net stays the raw sum while times stays 1.00.
  const withGap = recent.filter((_, idx) => idx < recent.length - 14 || idx >= recent.length - 11);
  const gapRes = unusual(withGap, rollup, end + 15 * MIN, 'pnl');
  assert.equal(gapRes.status, 'ok');
  assert.ok(gapRes.bands[0]!.net < 22_500_000 && gapRes.bands[0]!.net > 20_000_000, `raw net stays unscaled: ${gapRes.bands[0]!.net}`);
  assert.ok(Math.abs(gapRes.bands[0]!.usual! - 24_000_000) < 0.01);
  assert.ok(Math.abs(gapRes.bands[0]!.times! - 1) < 1e-6);
});

test('whoClosed chooses side by >= 0.3% move, rejects flat price or < 80% coverage, ranks top four and handles unknown usual', () => {
  const t0 = Date.UTC(2026, 11, 20, 10, 0), t1 = t0 + 4 * HOUR;
  const markStart = 10_000_000; // $100,000
  const markDrop = 9_900_000;   // -1.0% drop => side 'long' (longClosed = index 1)
  const markRise = 10_100_000;  // +1.0% rise => side 'short' (shortClosed = index 3)
  const markFlat = 9_980_000;   // -0.2% => flat (< 0.3%)

  // 4 hourly day rows covering [t0, t1]. Band closed amounts differ so top 4 order is deterministic:
  // pnl8: 10M, pnl9: 40M, pnl10: 5M, pnl11: 25M, pnl12: 30M, pnl13: 2M, pnl14: 15M, pnl15: 0.
  const closedByBand = [10_000_000, 40_000_000, 5_000_000, 25_000_000, 30_000_000, 2_000_000, 15_000_000, 0];
  const makeDropRows = (endMark: number): FlowRow[] => Array.from({ length: 4 }, (_, h) => {
    const a = t0 + h * HOUR, b = a + HOUR;
    const fm = h === 0 ? markStart : endMark;
    const pnl = eight(i => [0, closedByBand[i]! / 4, 0, closedByBand[i]! / 8]);
    return makeRow(a, b, fm, endMark, pnl);
  });

  // 120 4-hour rollup rows in the 28 days before t0 (>= 100): pnl9 closes $10M per 4h ($2.5M/h).
  const rollup: FlowRollupRow[] = Array.from({ length: 120 }, (_, k) => {
    const b = t0 - k * 4 * HOUR, a = b - 4 * HOUR;
    const pnl = eight(i => [0, i === 1 ? 10_000_000 : 4_000_000, 0, i === 1 ? 5_000_000 : 2_000_000]);
    return makeRollup(a, b, markStart, markStart, pnl, eight(), 4 * HOUR);
  });

  // Drop -> side 'long', top 4 ordered by closed dollars, usualPace known.
  const drop = whoClosed(makeDropRows(markDrop), rollup, { t0, t1 }, 'pnl')!;
  assert.ok(drop);
  assert.equal(drop.side, 'long');
  assert.equal(drop.total, 127_000_000);
  assert.deepEqual(drop.top.map(b => b.key), ['pnl9', 'pnl12', 'pnl11', 'pnl14']);
  assert.equal(drop.top[0]!.closed, 40_000_000);
  assert.equal(drop.top[0]!.pace, 10_000_000); // $40M over 4h
  assert.equal(drop.top[0]!.usualPace, 2_500_000); // $10M per 4h
  assert.equal(drop.top[0]!.times, 4);

  // Rise -> side 'short'.
  const rise = whoClosed(makeDropRows(markRise), rollup, { t0, t1 }, 'pnl')!;
  assert.ok(rise);
  assert.equal(rise.side, 'short');
  assert.equal(rise.top[0]!.key, 'pnl9');
  assert.equal(rise.top[0]!.closed, 20_000_000);
  assert.equal(rise.top[0]!.usualPace, 1_250_000);
  assert.equal(rise.top[0]!.times, 4);

  // Flat price (< 0.3%) -> null.
  assert.equal(whoClosed(makeDropRows(markFlat), rollup, { t0, t1 }, 'pnl'), null);

  // Coverage < 80% -> null (3h out of 4h = 75%).
  assert.equal(whoClosed(makeDropRows(markDrop).slice(0, 3), rollup, { t0, t1 }, 'pnl'), null);
  // Live selection still under way: ended time is [t0, t0 + 3h + 20m], 3h covered = 90% >= 80% -> succeeds.
  assert.ok(whoClosed(makeDropRows(markDrop).slice(0, 3), rollup, { t0, t1 }, 'pnl', t0 + 3 * HOUR + 20 * MIN));

  // Fewer than 100 baseline rollup rows -> usualPace and times are null, result still returned.
  const noUsual = whoClosed(makeDropRows(markDrop), rollup.slice(0, 99), { t0, t1 }, 'pnl')!;
  assert.ok(noUsual);
  assert.equal(noUsual.top[0]!.usualPace, null);
  assert.equal(noUsual.top[0]!.times, null);

  // Up to 14 days (FLOW_MAX_DAYS = 14) reads day rows; selections wider than 14 days return null even with full rollup rows.
  assert.equal(FLOW_MAX_DAYS, 14);
  const maxT0 = t0 - FLOW_MAX_DAYS * DAY, maxT1 = t0;
  const fourteenDayRows: FlowRow[] = Array.from({ length: FLOW_MAX_DAYS * 24 }, (_, h) => {
    const a = maxT0 + h * HOUR, b = a + HOUR;
    const fm = h === 0 ? markStart : markDrop;
    return makeRow(a, b, fm, markDrop, eight(i => [0, i === 7 ? 1_000_000 : 100_000, 0, 0]));
  });
  const fourteen = whoClosed(fourteenDayRows, rollup, { t0: maxT0, t1: maxT1 }, 'pnl')!;
  assert.ok(fourteen);
  assert.equal(fourteen.side, 'long');
  assert.equal(fourteen.top[0]!.key, 'pnl15');

  const wideT0 = t0 - (FLOW_MAX_DAYS + 1) * DAY, wideT1 = t0;
  const wideRollup: FlowRollupRow[] = Array.from({ length: (FLOW_MAX_DAYS + 1) * 6 }, (_, k) => {
    const a = wideT0 + k * 4 * HOUR, b = a + 4 * HOUR;
    const fm = k === 0 ? markStart : markDrop;
    return makeRollup(a, b, fm, markDrop, eight(i => [0, (i + 1) * 1_000_000, 0, 0]), eight(), 4 * HOUR);
  });
  assert.equal(whoClosed(fourteenDayRows, wideRollup, { t0: wideT0, t1: wideT1 }, 'pnl'), null, '> 14 days returns null even with rollup');
});

test('whoClosed includes a row if and only if its midpoint ((fromAsOf + asOf) / 2) lies inside [t0, t1]', () => {
  const t0 = Date.UTC(2026, 11, 20, 10, 0), t1 = t0 + 2 * HOUR;
  const rows: FlowRow[] = [
    makeRow(t0 - 40 * MIN, t0 + 20 * MIN, 100_000, 99_500, eight(i => i === 0 ? [0, 99_000_000, 0, 0] : zeroCell())), // mid t0 - 10m: OUT
    makeRow(t0 - 30 * MIN, t0 + 30 * MIN, 100_000, 99_500, eight(i => i === 0 ? [0, 10_000_000, 0, 0] : zeroCell())), // mid t0: IN
    makeRow(t0 + 30 * MIN, t0 + 90 * MIN, 99_500, 99_000, eight(i => i === 0 ? [0, 20_000_000, 0, 0] : zeroCell())),  // mid t0 + 60m: IN
    makeRow(t0 + 90 * MIN, t0 + 150 * MIN, 99_000, 98_500, eight(i => i === 0 ? [0, 30_000_000, 0, 0] : zeroCell())), // mid t1: IN
    makeRow(t0 + 100 * MIN, t0 + 160 * MIN, 98_500, 98_000, eight(i => i === 0 ? [0, 88_000_000, 0, 0] : zeroCell())), // mid t1 + 10m: OUT
  ];
  const res = whoClosed(rows, [], { t0, t1 }, 'pnl')!;
  assert.ok(res);
  assert.equal(res.from, t0 - 30 * MIN);
  assert.equal(res.to, t0 + 150 * MIN);
  assert.equal(res.total, 60_000_000, 'only the three rows whose midpoint lies in [t0, t1] are summed');
});

test('GroupFlows caches days, respects 5m/30m re-ask clocks, retries failures after 60s, stops on refusal and bounds days kept', async () => {
  const day0 = Date.UTC(2026, 11, 10, 0, 0), now = day0 + 12 * HOUR;
  const asked: string[] = [];
  let pass: string | null = null;
  let status = 200;
  let refuse = false;
  const row = rawRow(day0 + HOUR, day0 + 2 * HOUR, 9_000_000, 9_100_000, eight(i => [i * 10, 0, 0, 0]));
  const rRow = rawRollupRow(day0 - 4 * HOUR, day0, 9_000_000, 9_100_000, eight());
  const fetch = async (url: string): Promise<LiqAnswer> => {
    asked.push(url);
    if (refuse) return { status: 403, body: { error: 'plus_required' } };
    if (status !== 200) return { status, body: null };
    if (url.endsWith('-4h.json')) return { status: 200, body: rollupFile([rRow]) };
    const m = /\/group-flows\/(\d{4}-\d{2}-\d{2})\.json$/.exec(url);
    return { status: 200, body: dayFile([row], m?.[1] ?? '2026-12-01') };
  };
  const gf = new GroupFlows(fetch, () => pass, () => LEVELS_URL);

  // Without a pass, nothing is asked.
  gf.ensureRecent(now, () => {}); await tick();
  assert.equal(asked.length, 0);

  // With a pass: asks rollup + today, yesterday, and 2 days ago.
  pass = 'v1.member.sig';
  let notices = 0;
  gf.subscribe(() => { notices++; });
  gf.ensureRecent(now, () => {});
  assert.equal(gf.reading, true);
  await tick();
  assert.equal(gf.reading, false);
  assert.equal(asked.length, 4);
  assert.ok(notices >= 4);
  assert.equal(gf.rollupRows().length, 1);
  assert.equal(gf.recentDays(now).length, 1);

  // Immediate re-ask within 5 min asks nothing.
  asked.length = 0;
  gf.ensureRecent(now + 4 * MIN, () => {}); await tick();
  assert.equal(asked.length, 0);

  // At 5 min: re-asks today & yesterday (2 files), NOT rollup (30 min) and NOT 2 days ago (past day).
  gf.ensureRecent(now + 5 * MIN + 1, () => {}); await tick();
  assert.equal(asked.length, 2);
  assert.ok(asked.every(u => u.includes('/group-flows/')));

  // At 30 min: re-asks rollup too.
  asked.length = 0;
  gf.ensureRecent(now + 30 * MIN + 1, () => {}); await tick();
  assert.equal(asked.length, 3);
  assert.ok(asked.some(u => u.endsWith('group-flows-4h.json')));

  // Failure retries after 60 s.
  status = 500;
  const gfFail = new GroupFlows(fetch, () => pass, () => LEVELS_URL);
  asked.length = 0;
  gfFail.ensureRange(day0, day0 + HOUR, now, () => {}); await tick();
  const firstFailAsks = asked.length;
  assert.equal(gfFail.failedRange(day0, day0 + HOUR, now), true);
  gfFail.ensureRange(day0, day0 + HOUR, now + 30_000, () => {}); await tick();
  assert.equal(asked.length, firstFailAsks, 'does not retry before 60 s');
  gfFail.ensureRange(day0, day0 + HOUR, now + 61_000, () => {}); await tick();
  assert.ok(asked.length > firstFailAsks, 'retries after 60 s');

  // Refusal stops all further asks until accessChanged.
  refuse = true;
  const gfRef = new GroupFlows(fetch, () => pass, () => LEVELS_URL);
  asked.length = 0;
  gfRef.ensureRecent(now, () => {}); await tick();
  assert.equal(gfRef.refused, true);
  const afterRefuse = asked.length;
  gfRef.ensureRecent(now + HOUR, () => {}); await tick();
  assert.equal(asked.length, afterRefuse, 'stops asking after refusal');
  refuse = false; status = 200; gfRef.accessChanged();
  gfRef.ensureRecent(now + HOUR, () => {}); await tick();
  assert.ok(asked.length > afterRefuse, 'resumes after accessChanged');

  // Selection wider than 14 days asks nothing and reports neither loading nor failure.
  asked.length = 0;
  gf.ensureRange(day0 - 20 * DAY, day0, now, () => {}); await tick();
  assert.equal(asked.length, 0);
  assert.equal(gf.failedRange(day0 - 20 * DAY, day0, now), false);
  assert.equal(gf.rangeSourceLoading(day0 - 20 * DAY, day0, now), false);
  assert.deepEqual(gf.rangeDays(day0 - 20 * DAY, day0), []);

  // Bounded days kept (64 days): days asked within 10 min are protected; once older than 10 min they evict without bumping version.
  const gfBound = new GroupFlows(fetch, () => pass, () => LEVELS_URL);
  const oldDay = day0 - 80 * DAY;
  gfBound.ensureRange(oldDay, oldDay + HOUR, now, () => {});
  await tick();
  for (let d = 65; d >= 1; d--) {
    const t = day0 - d * DAY;
    gfBound.ensureRange(t, t + HOUR, now + 5 * MIN, () => {});
  }
  await tick();
  // Within 10 minutes of asking oldDay: still held, not re-asked.
  asked.length = 0;
  gfBound.ensureRange(oldDay, oldDay + HOUR, now + 6 * MIN, () => {});
  await tick();
  assert.equal(asked.length, 0, 'day asked within 10 minutes is never evicted');

  // After > 10 minutes without asking oldDay: trimming evicts it without bumping version or notifying subscribers.
  let evictNotices = 0;
  gfBound.subscribe(() => { evictNotices++; });
  const vBefore = gfBound.version;
  gfBound.ensureRange(day0 - 5 * DAY, day0 - 5 * DAY + HOUR, now + 20 * MIN, () => {});
  await tick();
  assert.equal(gfBound.version, vBefore, 'eviction does not bump version');
  assert.equal(evictNotices, 0, 'eviction does not notify subscribers');
  asked.length = 0;
  gfBound.ensureRange(oldDay, oldDay + HOUR, now + 20 * MIN, () => {});
  await tick();
  assert.ok(asked.some(u => u.includes(new Date(oldDay).toISOString().slice(0, 10))), 'stale unasked day was evicted once past 10 min');
});

test('GroupFlows ignores late refusals and late data from reads started before accessChanged() or under a superseded pass', async () => {
  const day0 = Date.UTC(2026, 11, 10, 0, 0), now = day0 + 12 * HOUR;
  const row = rawRow(day0 + HOUR, day0 + 2 * HOUR, 100_000, 100_500, eight(i => [i * 10, 0, 0, 0]));
  const rRow = rawRollupRow(day0 - 4 * HOUR, day0, 100_000, 100_500, eight());
  const pending: { url: string; pass: string; resolve: (a: LiqAnswer) => void }[] = [];
  let currentPass: string | null = 'v1.old.sig';
  const fetch = (url: string, pass?: string | null): Promise<LiqAnswer> => new Promise(resolve => { pending.push({ url, pass: pass ?? '', resolve }); });
  const gf = new GroupFlows(fetch, () => currentPass, () => LEVELS_URL);

  // Start reads under old pass, then switch membership via accessChanged().
  gf.ensureRecent(now, () => {});
  const oldBatch = pending.splice(0);
  assert.equal(oldBatch.length, 4);
  assert.equal(gf.reading, true);

  currentPass = 'v1.new.sig';
  gf.accessChanged();
  assert.equal(gf.reading, false, 'accessChanged clears #asking');
  gf.ensureRecent(now, () => {});
  const newBatch = pending.splice(0);
  assert.equal(newBatch.length, 4, 'fresh pass immediately asks without being blocked by stale in-flight reads');

  // Resolve the old batch with 403 refusals: must neither set refused nor clear the new batch from #asking.
  for (const req of oldBatch) req.resolve({ status: 403, body: { error: 'plus_required' } });
  await tick();
  assert.equal(gf.refused, false);
  assert.equal(gf.reading, true);

  // Resolve the new batch with 200: stored cleanly.
  for (const req of newBatch) {
    const m = /\/group-flows\/(\d{4}-\d{2}-\d{2})\.json$/.exec(req.url);
    req.resolve({ status: 200, body: req.url.endsWith('-4h.json') ? rollupFile([rRow]) : dayFile([row], m?.[1] ?? '2026-12-10') });
  }
  await tick();
  assert.equal(gf.refused, false);
  assert.equal(gf.reading, false);
  assert.equal(gf.recentDays(now).length, 1);

  // Pass changes without accessChanged(): late refusal and late 200 must neither refuse nor store.
  const gf2 = new GroupFlows(fetch, () => currentPass, () => LEVELS_URL);
  currentPass = 'v1.first.sig';
  gf2.ensureRecent(now, () => {});
  const batch2 = pending.splice(0);
  currentPass = 'v1.second.sig';
  batch2[0]!.resolve({ status: 403, body: { error: 'plus_required' } });
  for (const req of batch2.slice(1)) {
    const m = /\/group-flows\/(\d{4}-\d{2}-\d{2})\.json$/.exec(req.url);
    req.resolve({ status: 200, body: req.url.endsWith('-4h.json') ? rollupFile([rRow]) : dayFile([row], m?.[1] ?? '2026-12-10') });
  }
  await tick();
  assert.equal(gf2.refused, false);
  assert.equal(gf2.reading, false);
  assert.equal(gf2.recentDays(now).length, 0);
  assert.equal(gf2.rollupRows().length, 0);
});

test('GroupFlows.unusual memoises by (version, split, minute of now)', async () => {
  const day0 = Date.UTC(2026, 11, 10, 0, 0), now = day0 + 12 * HOUR + 10_000;
  const row = rawRow(day0 + 11 * HOUR, day0 + 12 * HOUR, 100_000, 100_000, eight(i => [i * 100, 0, 0, 0]));
  const rRow = rawRollupRow(day0 - 4 * HOUR, day0, 100_000, 100_000, eight());
  const fetch = async (url: string): Promise<LiqAnswer> => {
    const m = /\/group-flows\/(\d{4}-\d{2}-\d{2})\.json$/.exec(url);
    return { status: 200, body: url.endsWith('-4h.json') ? rollupFile([rRow]) : dayFile([row], m?.[1] ?? '2026-12-10') };
  };
  const gf = new GroupFlows(fetch, () => 'v1.member.sig', () => LEVELS_URL);
  gf.ensureRecent(now); await tick();

  const a = gf.unusual(now, 'pnl');
  const b = gf.unusual(now + 25_000, 'pnl'); // same minute & version
  assert.strictEqual(a, b, 'same (version, split, minute) returns memoised reference');

  const s = gf.unusual(now + 25_000, 'size');
  assert.notStrictEqual(s, a);
  assert.strictEqual(gf.unusual(now + 40_000, 'size'), s);
  assert.strictEqual(gf.unusual(now + 40_000, 'pnl'), a);

  const nextMin = gf.unusual(now + MIN, 'pnl');
  assert.notStrictEqual(nextMin, a, 'next minute recomputes');

  gf.accessChanged();
  const afterVer = gf.unusual(now + MIN, 'pnl');
  assert.notStrictEqual(afterVer, nextMin, 'version bump recomputes');
});

test('groupsButtonText and groupRowFigure format the lead badge and colour by the displayed sign in USD and coins', () => {
  const lead = { key: 'pnl8', net: -42_000_000, netCoin: -420, usual: 13_500_000, times: 3.11 };
  assert.equal(groupsButtonText({ status: 'ok', asOf: 0, windows: 80, bands: [lead], lead }, false), 'Groups · +$1M+ selling 3.1×');
  assert.equal(groupsButtonText({ status: 'ok', asOf: 0, windows: 80, bands: [lead], lead: null }), 'Groups');
  assert.equal(groupsButtonText({ status: 'no-history', asOf: 0, windows: 10, bands: [] }), 'Groups');
  assert.deepEqual(groupRowFigure(lead, false), { text: '−$42M · 3.1×', tone: 'sell', bold: true });
  assert.deepEqual(groupRowFigure({ key: 'pnl9', net: 12_000_000, netCoin: 120, usual: 10_000_000, times: 1.2 }, false), { text: '+$12M · 1.2×', tone: 'buy', bold: false });
  assert.deepEqual(groupRowFigure({ key: 'pnl10', net: 0, netCoin: 0, usual: null, times: null }, false), { text: '$0', tone: 'flat', bold: false });

  // Opposite USD vs coin sign (possible when buying high and selling low across the 24h window): tone and direction follow the displayed figure, while times stays from the dollar baseline.
  const splitSign = { key: 'pnl8', net: 5_000_000, netCoin: -20, usual: 2_000_000, times: 2.5 };
  assert.deepEqual(groupRowFigure(splitSign, false), { text: '+$5M · 2.5×', tone: 'buy', bold: true });
  assert.equal(groupsButtonText({ status: 'ok', asOf: 0, windows: 80, bands: [splitSign], lead: splitSign }, false), 'Groups · +$1M+ buying 2.5×');
  setUnits('coin');
  try {
    assert.deepEqual(groupRowFigure(lead, true), { text: '−420 BTC · 3.1×', tone: 'sell', bold: true });
    assert.deepEqual(groupRowFigure(splitSign, true), { text: '−20 BTC · 2.5×', tone: 'sell', bold: true });
    assert.equal(groupsButtonText({ status: 'ok', asOf: 0, windows: 80, bands: [splitSign], lead: splitSign }, true), 'Groups · +$1M+ selling 2.5×');
  } finally { setUnits('usd'); }
});

test('GroupsPanel refuses to open or fetch in replay, and reserves a fixed stage min-height across states', () => {
  let asked = 0, replay = true;
  const gf = new GroupFlows(async () => { asked++; return { status: 200, body: null }; }, () => 'v1.member.sig', () => LEVELS_URL);
  const positions = new Positions(
    { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => replay },
    new PositionsPrefs({ getItem: () => null, setItem: () => {} }),
    new PositionsSource({ pass: () => null, urls: () => null }),
  );
  const panel = new GroupsPanel(positions, gf);
  const anchor = {} as HTMLElement;
  panel.toggle(anchor);
  assert.equal(panel.open, false);
  assert.equal(asked, 0, 'env.replay() blocks opening and asking');

  replay = false;
  startReplay(Date.UTC(2026, 11, 10, 12, 0));
  try {
    panel.toggle(anchor);
    assert.equal(panel.open, false);
    assert.equal(asked, 0, 'replaying() clock also blocks opening and asking');
  } finally { stopReplay(); }

  const css = fs.readFileSync('src/app/positions/positions.css', 'utf8');
  assert.match(css, /\.gf-say\s*\{[^}]*min-height:\s*\d+px/, 'Groups panel reserves a steady height for its sentence');
  const pane = fs.readFileSync('src/app/panes/positions-pane.ts', 'utf8');
  assert.match(pane, /!pos\.env\.replay\(\)\s*&&\s*!replaying\(\)/, 'positions pane hides Groups button in replay');
  assert.match(pane, /flows\.unusual\(now,\s*pos\.prefs\.value\.groupsSplit\)/, 'positions pane uses memoised GroupFlows.unusual');
});

test('whoClosed under a box: only a move that began and ended inside its prices; a stretch of time as before', () => {
  const t0 = Date.UTC(2026, 11, 19, 1, 0), t1 = t0 + 4 * HOUR;
  // A rise 46,000 -> 47,100 (+2.39 %), shorts closing every hour.
  const rows: FlowRow[] = [
    makeRow(t0, t0 + HOUR, 46_000, 46_300, eight(i => i === 0 ? [0, 0, 0, 10_000_000] : zeroCell())),
    makeRow(t0 + HOUR, t0 + 2 * HOUR, 46_300, 46_600, eight(i => i === 0 ? [0, 0, 0, 15_000_000] : zeroCell())),
    makeRow(t0 + 2 * HOUR, t0 + 3 * HOUR, 46_600, 46_850, eight(i => i === 0 ? [0, 0, 0, 12_000_000] : zeroCell())),
    makeRow(t0 + 3 * HOUR, t1, 46_850, 47_100, eight(i => i === 0 ? [0, 0, 0, 8_000_000] : zeroCell())),
  ];
  // Karl's box on 2026-12-19: far above the move, which the market's closes in those hours were said for.
  assert.equal(whoClosed(rows, [], { t0, t1, p0: 47_857, p1: 48_633 }, 'pnl'), null);
  // A box around the move: the closes, as before.
  const inside = whoClosed(rows, [], { t0, t1, p0: 45_900, p1: 47_200 }, 'pnl');
  assert.equal(inside?.side, 'short');
  assert.equal(inside?.total, 45_000_000);
  // Its edges either way round, and on the marks themselves.
  assert.ok(whoClosed(rows, [], { t0, t1, p0: 47_200, p1: 45_900 }, 'pnl'));
  assert.ok(whoClosed(rows, [], { t0, t1, p0: 46_000, p1: 47_100 }, 'pnl'));
  // Only the start inside, or only the end: not the box's move.
  assert.equal(whoClosed(rows, [], { t0, t1, p0: 45_900, p1: 46_500 }, 'pnl'), null);
  assert.equal(whoClosed(rows, [], { t0, t1, p0: 46_500, p1: 47_200 }, 'pnl'), null);
  // A stretch of time (no prices): unchanged.
  assert.equal(whoClosed(rows, [], { t0, t1 }, 'pnl')?.total, 45_000_000);
  assert.ok(whoClosed(rows, [], { t0, t1, p0: null, p1: null }, 'pnl'));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RAW_L2_BOOK, RAW_L2_PROVENANCE, RawL2Reconstructor, buildLiquidationDay, levels } from '../src/rtb/archive/raw-l2-source.mts';
import { decodeOrderDay, encodeOrderDay } from '../src/rtb/orderflow/day.mts';
import { COLUMN_MS as M, MIN_BIN_USD } from '../src/shared/recorder.ts';

const DAY = 86_400_000, T = Date.UTC(2026, 0, 2);
const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual / expected - 1) < 1e-6, `${actual} should be ${expected}`);

function walker(options: ConstructorParameters<typeof RawL2Reconstructor>[0] = { day: T }) {
  const w = new RawL2Reconstructor(options);
  w.pushCheckpoint({ t: T, lastU: 100, bids: levels([[78560, 1]]), asks: levels([[78600, 2]]) });
  w.pushDiff({ t: T + 10_000, U: 101, u: 101, pu: 100, bids: levels([[78560, 2]]), asks: levels([]) });
  w.pushDiff({ t: T + 20_000, U: 102, u: 102, pu: 999, bids: levels([[78560, 5]]), asks: levels([]) });
  w.pushCheckpoint({ t: T + 40_000, lastU: 200, bids: levels([[78540, 3]]), asks: levels([[78620, 4]]) });
  return w;
}

test('raw L2 walker samples every 5 s, re-seeds checkpoints and drops samples after a sequence gap', () => {
  const w = walker();
  const rows = w.finish();
  const first = rows.find(r => r.column.t === T);
  assert.ok(first);
  assert.equal(first.inst, RAW_L2_BOOK);
  assert.equal(first.step, 20, 'native grid step for a BTC book near $78.5k');
  assert.ok(rows.every(r => r.inst === RAW_L2_BOOK && r.step === 20));
  const c = first.column;
  assert.equal(c.t, T);
  assert.equal(c.n, 8, 'two clean samples before the diff, two after it, four after the re-seeding checkpoint');
  assert.equal(c.ltN, 8);
  const at = (bin: number): number => c.bins.indexOf(bin);
  assert.deepEqual([...c.bins], [3927, 3928, 3930, 3931]);
  near(c.bid[at(3928)]!, (2 * 78560 + 2 * 157120) / 8);
  near(c.bid[at(3927)]!, (4 * 235620) / 8);
  near(c.ask[at(3930)]!, (4 * 157200) / 8);
  near(c.ask[at(3931)]!, (4 * 314480) / 8);
  assert.equal(w.stats.skippedSequence, 4);
  assert.deepEqual(w.stats.sequenceGapSpans, [{ from: T + 20_000, to: T + 40_000 }]);
  assert.deepEqual([...w.stats.skippedSequenceMinutes], [T]);
  const d = w.minuteDiagnostics.get(T)!;
  assert.equal(d.samples, 8);
  assert.equal(d.bestBidMaxBin, 3928);
  assert.equal(d.bestAskMinBin, 3930);
});

test('raw L2 walker treats a declared snapshot-reseed gap as unobserved until its checkpoint', () => {
  const w = new RawL2Reconstructor({ day: T, declaredGaps: [{ from: T + 2_000, to: T + 12_000 }] });
  w.pushCheckpoint({ t: T, lastU: 100, bids: levels([[78560, 1]]), asks: levels([[78600, 2]]) });
  w.pushCheckpoint({ t: T + 12_000, lastU: 120, bids: levels([[78560, 1]]), asks: levels([[78600, 2]]) });
  const rows = w.finish();
  const c = rows.find(r => r.column.t === T)!.column;
  // T is clean. T+5000 lies in the gap. T+10000 is still masked by the old checkpoint timestamp.
  // T+15000 onwards are clean after the checkpoint at the gap end.
  assert.equal(c.n, 10);
  assert.equal(w.stats.skippedDeclared, 2);
  assert.deepEqual([...w.stats.skippedDeclaredMinutes], [T]);
});

test('raw L2 walker averages all twelve 5-second samples in a clean minute', () => {
  const w = new RawL2Reconstructor({ day: T });
  w.pushCheckpoint({ t: T, lastU: 100, bids: levels([[78560, 1]]), asks: levels([[78600, 2]]) });
  w.pushDiff({ t: T + 30_000, U: 101, u: 101, pu: 100, bids: levels([[78560, 3]]), asks: levels([]) });
  const c = w.finish().find(row => row.column.t === T)!.column;
  assert.equal(c.n, 12);
  assert.equal(c.ltN, 12);
  const at = (bin: number): number => c.bins.indexOf(bin);
  near(c.bid[at(3928)]!, 2 * 78560);
  near(c.ask[at(3930)]!, 2 * 78600);
});

test('raw L2 walker treats pu=-1 after a known previous id as unobserved until the next checkpoint', () => {
  const w = new RawL2Reconstructor({ day: T });
  w.pushCheckpoint({ t: T, lastU: 100, bids: levels([[78560, 1]]), asks: levels([[78600, 2]]) });
  w.pushDiff({ t: T + 10_000, U: 101, u: 101, pu: 100, bids: levels([[78560, 2]]), asks: levels([]) });
  w.pushDiff({ t: T + 12_000, U: 102, u: 102, pu: -1, bids: levels([[78560, 5]]), asks: levels([]) });
  w.pushCheckpoint({ t: T + 40_000, lastU: 200, bids: levels([[78540, 3]]), asks: levels([[78620, 4]]) });
  const c = w.finish().find(row => row.column.t === T)!.column;
  assert.equal(c.n, 7);
  assert.equal(w.stats.skippedSequence, 5);
  assert.deepEqual(w.stats.sequenceGapSpans, [{ from: T + 12_000, to: T + 40_000 }]);
});

test('raw L2 walker rejects a U/u range gap even when pu matches the previous id', () => {
  const w = new RawL2Reconstructor({ day: T });
  w.pushCheckpoint({ t: T, lastU: 100, bids: levels([[78560, 1]]), asks: levels([[78600, 2]]) });
  w.pushDiff({ t: T + 10_000, U: 101, u: 101, pu: 100, bids: levels([[78560, 2]]), asks: levels([]) });
  w.pushDiff({ t: T + 12_000, U: 103, u: 105, pu: 101, bids: levels([[78560, 5]]), asks: levels([]) });
  w.pushCheckpoint({ t: T + 40_000, lastU: 200, bids: levels([[78540, 3]]), asks: levels([[78620, 4]]) });
  const c = w.finish().find(row => row.column.t === T)!.column;
  assert.equal(c.n, 7);
  assert.equal(w.stats.skippedSequence, 5);
});

test('raw liquidation rows map forced SELL to longs, BUY to shorts and keep Terminal floor and contract', () => {
  const rows = [
    { t: T + 20, price: 50_000, quantity: 0.003, side: 'SELL' },
    { t: T + 10, price: 50_000, quantity: 0.0005, side: 'BUY' },
    { t: T + 5, price: 49_000, quantity: 0.006, side: 'BUY' },
  ];
  const day = buildLiquidationDay(T, rows);
  assert.equal(day.day, T);
  assert.equal(day.provenance, 'CryptoHFT via RTB Flow Data (liquidations)');
  assert.deepEqual(day.liquidations, [
    { t: T + 5, id: RAW_L2_BOOK, side: 'short', price: 49_000, usd: 294, reported: 49_000, kind: 'fill' },
    { t: T + 20, id: RAW_L2_BOOK, side: 'long', price: 50_000, usd: 150, reported: 50_000, kind: 'fill' },
  ]);
  assert.equal(day.liquidations.every(l => l.usd >= 100), true);
  assert.deepEqual(decodeOrderDay(encodeOrderDay(day)), day);
  assert.ok(MIN_BIN_USD > 0 && RAW_L2_PROVENANCE.includes('raw L2'));
});

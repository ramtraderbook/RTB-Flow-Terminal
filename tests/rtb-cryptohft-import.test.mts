import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decodeTile, packStartOf, packUrl, parseTilesInfo } from '../src/app/archive/tiles.ts';
import { archiveCoverage } from '../src/rtb/archive/notice-coverage.ts';
import { archiveNotice } from '../src/rtb/archive/notice.ts';
import { readArchiveStatus } from '../src/rtb/archive/location.mts';
import { assertArchiveSpace, publishArchive, withArchiveLock, withArchiveLockAsync, writeDaily } from '../src/rtb/archive/publish.mts';
import { RAW_L2_LIQUIDATIONS_PROVENANCE, RAW_L2_PROVENANCE } from '../src/rtb/archive/raw-l2-source.mts';
import { importCryptoHft, mergeLiquidationDay, type CryptoHftReaders } from '../src/rtb/archive/cryptohft-import.mts';
import { emptyOrderDay, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { depthArchiveReader } from '../src/rtb/server/depth-archive-reader.mts';
import type { HistoryColumn } from '../src/shared/history-hour.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';
import { COLUMN_MS as M } from '../src/shared/recorder.ts';

const DAY = 86_400_000, T = Date.UTC(2026, 0, 2), A = 'binance:BTCUSDT', B = 'bybit:BTCUSDT';
const scratch = (t: { after(fn: () => void): void }): string => { const path = mkdtempSync(join(tmpdir(), 'rtb-cryptohft-import-')); t.after(() => rmSync(path, { recursive: true, force: true })); return path; };
const depthRow = (day: number, minute: number, value: number, step = 20, inst = A): HistoryColumn => ({
  inst, step, column: { t: day + minute * M, n: 1, bins: Int32Array.of(10), bid: Float32Array.of(value), ask: Float32Array.of(0) },
});
const liq = (day: number, offset: number, side: 'long' | 'short', usd: number, id = A): Liquidation => ({
  t: day + offset, id, side, price: 100, usd, reported: 100, kind: 'fill',
});
function tileColumns(root: string, day: number) {
  const status = readArchiveStatus(root)!;
  const latest = JSON.parse(readFileSync(join(root, 'snapshots', status.generation, 'btc', 'latest.json'), 'utf8')) as { archive: unknown };
  return { status, latest };
}

test('publisher ranks Terminal > CryptoHFT raw L2 > RTB Flow Data per book and day, keeping raw gaps', async t => {
  const root = scratch(t);
  const flow = [0, 2, 4].map(minute => depthRow(T, minute, 900 + minute, 100, A));
  flow.push(depthRow(T, 0, 333, 100, B));
  writeDaily(root, T, 'flow', flow);
  writeDaily(root, T, 'cryptohft', [depthRow(T, 0, 700), depthRow(T, 4, 800)]);
  writeDaily(root, T, 'terminal', [depthRow(T, 0, 500), depthRow(T, 6, 600)]);
  const status = publishArchive(root)!;
  const latest = JSON.parse(readFileSync(join(root, 'snapshots', status.generation, 'btc', 'latest.json'), 'utf8')) as { archive: { coverage: Array<{ books: { id: string; step: number; provenance: string[]; imported: boolean }[] }> } };
  const dayBooks = latest.archive.coverage[0]!.books;
  assert.ok(dayBooks.some(book => book.id === A && book.step === 20 && book.provenance.includes(RAW_L2_PROVENANCE) && book.imported));
  assert.ok(dayBooks.some(book => book.id === A && book.step === 20 && book.provenance.length > 0 && !book.imported));
  assert.ok(!dayBooks.some(book => book.id === A && book.step === 100 && book.provenance.some(p => p.includes('Flow Data'))), 'raw L2 replaces the $100 flow input for this book and day');
  assert.ok(dayBooks.some(book => book.id === B && book.step === 100 && book.imported), 'flow still fills a book raw L2 does not cover');

  // Level 2-minute tiles expose the selected rows: Terminal m0/m6, raw m4, gap m2 (flow ignored), flow-only B m0.
  const info = parseTilesInfo(JSON.parse(readFileSync(join(root, 'snapshots', status.generation, 'btc', 'latest.json'), 'utf8')).tiles)!;
  const pack = packUrl(join(root, 'snapshots', status.generation, 'btc'), 2, packStartOf(T, 2, info.packSpan));
  const tile = decodeTile(Uint8Array.from(readFileSync(pack)).buffer, info.packSpan)!;
  const a = tile.books.get(A)!;
  assert.deepEqual(a.map(column => [column.t - T, column.step]).sort((x, y) => (x[0] as number) - (y[0] as number)), [[0, 20], [4 * M, 20], [6 * M, 20]]);
  assert.ok(Math.abs(a.find(column => column.t === T)!.bid[0]! - 500) < 3);
  assert.ok(Math.abs(a.find(column => column.t === T + 4 * M)!.bid[0]! - 800) < 4);
  assert.ok(Math.abs(a.find(column => column.t === T + 6 * M)!.bid[0]! - 600) < 3);
  assert.equal(a.find(column => column.t === T + 2 * M), undefined, 'flow does not fill a raw-L2 gap');
  const b = tile.books.get(B)!;
  assert.equal(b[0]!.step, 100);
  assert.ok(Math.abs(b[0]!.bid[0]! - 333) < 2);
  assert.deepEqual(publishArchive(root), status);
});

test('depth archive reader serves raw L2 exact minutes and suppresses the $100 flow copy for the covered book-day', async t => {
  const root = scratch(t);
  writeDaily(root, T, 'flow', [depthRow(T, 0, 900, 100), depthRow(T, 1, 950, 100), depthRow(T, 2, 960, 100)]);
  writeDaily(root, T, 'cryptohft', [depthRow(T, 0, 700), depthRow(T, 2, 800)]);
  publishArchive(root);
  const rows = await depthArchiveReader(root).read(new Set([A]), T, T + 3 * M);
  assert.deepEqual(rows.map(row => [row.column.t - T, row.step, row.source, row.storedAs]).sort((x, y) => (x[0] as number) - (y[0] as number)), [
    [0, 20, 'rtb archive: imported CryptoHFT via RTB Flow Data (raw L2)', 'exact daily input'],
    [2 * M, 20, 'rtb archive: imported CryptoHFT via RTB Flow Data (raw L2)', 'exact daily input'],
  ]);
  assert.ok(Math.abs(rows.find(row => row.column.t === T)!.column.bid[0]! - 700) < 1);
  assert.equal(rows.find(row => row.column.t === T + M), undefined, 'flow copy does not fill a raw L2 gap');
});

test('exact depth reader keeps raw-L2 gap slices blank from whole-day ownership metadata', async t => {
  const root = scratch(t);
  writeDaily(root, T, 'flow', [depthRow(T, 0, 900, 100), depthRow(T, 1, 950, 100), depthRow(T, 2, 960, 100)]);
  writeDaily(root, T, 'cryptohft', [depthRow(T, 0, 700), depthRow(T, 2, 800)]);
  publishArchive(root);
  const reader = depthArchiveReader(root);
  const gap = await reader.read(new Set([A]), T + M, T + 2 * M);
  assert.deepEqual(gap, [], 'a slice wholly inside a raw-L2 gap does not fall back to the $100 flow copy');
  const wider = await reader.read(new Set([A]), T, T + 3 * M);
  assert.deepEqual(wider.map(row => [row.column.t - T, row.step, row.storedAs]).sort((x, y) => (x[0] as number) - (y[0] as number)), [
    [0, 20, 'exact daily input'],
    [2 * M, 20, 'exact daily input'],
  ]);
});

test('archive notice reads the winning step from coverage and never says $100 for native $20 raw L2', async t => {
  const root = scratch(t);
  writeDaily(root, T, 'flow', [depthRow(T, 0, 100, 100)]);
  writeDaily(root, T, 'cryptohft', [depthRow(T, 0, 200, 20)]);
  writeDaily(root, T + DAY, 'terminal', [depthRow(T + DAY, 0, 300, 20)]);
  const status = publishArchive(root)!;
  const latest = JSON.parse(readFileSync(join(root, 'snapshots', status.generation, 'btc', 'latest.json'), 'utf8')) as unknown;
  const coverage = archiveCoverage(latest);
  assert.equal(coverage.length, 2);
  assert.deepEqual(coverage[0]!.books.map(book => [book.id, book.step, book.provenance.join('|'), book.imported]), [[A, 20, RAW_L2_PROVENANCE, true]]);
  const notice = archiveNotice(coverage, { t0: T, t1: T + 2 * DAY }, { ids: [A], lang: 'en', label: () => 'Binance Perp' });
  assert.equal(notice, 'Before Jan 3: only Binance Perp, $20 bins.');
  assert.ok(!notice!.includes('$100'));
});

function fakeReaders(overrides: Partial<CryptoHftReaders> = {}) {
  const calls = { depthManifest: [] as number[], readDepth: [] as number[], liquidationManifest: [] as number[], readLiquidations: [] as number[] };
  const readers: CryptoHftReaders = {
    depthManifest: day => { calls.depthManifest.push(day); return { checksum: `depth-${day}`, bytes: 10, files: 2 }; },
    readDepth: async day => { calls.readDepth.push(day); return { columns: [depthRow(day, 0, 1000 + day)] }; },
    liquidationManifest: day => { calls.liquidationManifest.push(day); return { checksum: `liq-${day}`, bytes: 10, files: 1 }; },
    readLiquidations: async day => { calls.readLiquidations.push(day); return [liq(day, 5_000, 'long', 150)]; },
    ...overrides,
  };
  return { readers, calls };
}
function logCapture() {
  const lines: string[] = [];
  return { lines, log: (line: string) => { lines.push(line); } };
}

test('batch importer resumes after a killed day, skips completed days by manifest, and publishes once at the end', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const days = [T, T + DAY];
  let killDay: number | null = T + DAY;
  const firstDepthCalls: number[] = [];
  const readDepth = async (day: number): Promise<{ columns: HistoryColumn[] }> => {
    firstDepthCalls.push(day);
    if (day === killDay) throw new Error('injected reader failure');
    return { columns: [depthRow(day, 0, 1000 + day)] };
  };
  const first = fakeReaders({ readDepth });
  const firstLog = logCapture();
  await assert.rejects(importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: days, readers: first.readers,
    log: firstLog.log, availableSpace: () => 1e12,
  }), /injected reader failure/);
  assert.deepEqual(firstDepthCalls, [T, T + DAY]);
  assert.equal(readArchiveStatus(heat), null, 'no publication before the batch finishes');
  assert.equal(readArchiveStatus(orders), null);
  assert.ok(readdirSync(join(heat, 'days')).some(name => name.startsWith('2026-01-02.cryptohft.')));
  assert.match(firstLog.lines.join('\n'), /2026-01-02.*depth.*exact daily input/);

  killDay = null;
  const second = fakeReaders();
  const secondLog = logCapture();
  const resumed = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: days, readers: second.readers,
    log: secondLog.log, availableSpace: () => 1e12,
  });
  assert.deepEqual(second.calls.readDepth, [T + DAY], 'completed day resumes without re-reading source');
  assert.deepEqual(second.calls.readLiquidations, days);
  assert.equal(resumed.heatmap?.inputs.filter(name => name.includes('.cryptohft.')).length, 2);
  assert.equal(resumed.orderflow?.inputs.length, 2);
  assert.match(secondLog.lines.join('\n'), /2026-01-02.*skipped/);
  assert.ok(readArchiveStatus(heat) && readArchiveStatus(orders));

  const third = fakeReaders();
  const beforeHeat = readFileSync(join(heat, 'current.json')), beforeOrders = readFileSync(join(orders, 'current.json'));
  const repeated = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: days, readers: third.readers,
    log: () => {}, availableSpace: () => 1e12,
  });
  assert.deepEqual(third.calls.readDepth, []);
  assert.deepEqual(third.calls.readLiquidations, []);
  assert.equal(repeated.depth.skipped.length, 2);
  assert.equal(repeated.liquidations.skipped.length, 2);
  assert.deepEqual(readFileSync(join(heat, 'current.json')), beforeHeat);
  assert.deepEqual(readFileSync(join(orders, 'current.json')), beforeOrders);
});

test('batch importer refuses the active or future day and prechecks archive free space', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const now = Date.UTC(2026, 0, 3, 12);
  const today = Date.UTC(2026, 0, 3);
  const active = fakeReaders();
  await assert.rejects(importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [today], liquidationDays: [today], readers: active.readers,
    now: () => now, availableSpace: () => 1e12,
  }), /active or future UTC day/);
  assert.deepEqual(active.calls.readDepth, []);
  await assert.rejects(importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [T], liquidationDays: [today], readers: active.readers,
    now: () => now, availableSpace: () => 1e12,
  }), /active or future UTC day/);
  assert.deepEqual(active.calls.readDepth, []);

  assert.throws(() => assertArchiveSpace(heat, 0, () => 1), /insufficient free space/);
  const low = fakeReaders();
  await assert.rejects(importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [T], liquidationDays: [T], readers: low.readers,
    now: () => now, availableSpace: () => 1,
  }), /insufficient free space/);
  assert.deepEqual(low.calls.depthManifest, []);
});

test('liquidation import keeps Terminal own events per instrument-minute and preserves the other day sections', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const own = emptyOrderDay(T);
  own.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 123, 45]], stats: null });
  own.liquidations.push(liq(T, 10_000, 'short', 500));
  writeOrderDay(orders, own);
  publishOrderflow(orders);
  const imported = [
    liq(T, 20_000, 'long', 999), // same instrument-minute as the Terminal event: own wins
    liq(T, 70_000, 'long', 150), // new minute
    liq(T, 10_000, 'short', 250, B), // another instrument's minute
  ];
  const { readers, calls } = fakeReaders({ readLiquidations: async day => { calls.readLiquidations.push(day); return imported; } });
  const result = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers,
    log: () => {}, availableSpace: () => 1e12,
  });
  assert.equal(result.liquidations.imported.length, 1);
  const merged = readOrderDay(orders, T)!;
  assert.deepEqual(merged.footprint, own.footprint);
  assert.deepEqual(merged.liquidations.map(row => [row.id, row.t - T, row.side, row.usd]), [
    [A, 10_000, 'short', 500], [B, 10_000, 'short', 250], [A, 70_000, 'long', 150],
  ]);
  assert.match(merged.provenance, /Terminal verified nightly backup/);
  assert.ok(merged.provenance.includes(RAW_L2_LIQUIDATIONS_PROVENANCE));
  assert.ok(readArchiveStatus(orders)?.first === '2026-01-02');
  // Idempotent rerun skips the day by manifest without touching the composed input.
  const before = readFileSync(join(orders, 'days', readdirSync(join(orders, 'days')).find(name => name.startsWith('2026-01-02.'))!));
  const again = fakeReaders();
  await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers: again.readers,
    log: () => {}, availableSpace: () => 1e12 });
  assert.deepEqual(again.calls.readLiquidations, []);
  assert.deepEqual(readFileSync(join(orders, 'days', readdirSync(join(orders, 'days')).find(name => name.startsWith('2026-01-02.'))!)), before);
});

test('importer defers within-retention liquidation days until Terminal archives, then composes both orders', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const now = T + DAY + 3 * 3_600_000;
  const deferredLog = logCapture();
  const first = fakeReaders();
  const deferred = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers: first.readers,
    log: deferredLog.log, now: () => now, availableSpace: () => 1e12,
  });
  assert.equal(deferred.liquidations.imported.length, 0);
  assert.equal(deferred.liquidations.skipped.length, 1);
  assert.equal(first.calls.readLiquidations.length, 0, 'deferred day is not read or written');
  assert.equal(readOrderDay(orders, T), null);
  assert.match(deferredLog.lines.join('\n'), /deferred.*Terminal day not yet archived/);

  // Nightly Terminal archive runs after the deferred import; its day must be archived cleanly.
  const own = emptyOrderDay(T);
  own.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 123, 45]], stats: null });
  writeOrderDay(orders, own);
  publishOrderflow(orders);
  assert.equal(readArchiveStatus(orders)?.first, '2026-01-02');

  // Import after nightly composes imported liquidations into the Terminal day without replacing its sections.
  const second = fakeReaders();
  const composed = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers: second.readers,
    log: () => {}, now: () => now, availableSpace: () => 1e12,
  });
  assert.equal(composed.liquidations.imported.length, 1);
  const merged = readOrderDay(orders, T)!;
  assert.deepEqual(merged.footprint, own.footprint);
  assert.deepEqual(merged.liquidations.map(row => [row.id, row.t - T, row.usd]), [[A, 5_000, 150]]);
  assert.ok(merged.provenance.includes(TERMINAL_ORDERFLOW_PROVENANCE));
  assert.ok(merged.provenance.includes(RAW_L2_LIQUIDATIONS_PROVENANCE));
});

test('mergeLiquidationDay creates an imported liquidation-only day when none exists', () => {
  const imported = [liq(T, 70_000, 'long', 150), liq(T, 10_000, 'short', 200)];
  const result = mergeLiquidationDay(null, T, imported);
  assert.equal(result.changed, true);
  assert.equal(result.day.provenance, RAW_L2_LIQUIDATIONS_PROVENANCE);
  assert.deepEqual(result.day.liquidations.map(row => row.t - T), [10_000, 70_000]);
  assert.deepEqual(result.day.footprint, []);
  assert.equal(mergeLiquidationDay(result.day, T, imported).changed, false);
});

test('batch importer refuses cleanly while either archive writer lock is held', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const days = [T];
  await withArchiveLockAsync(heat, async () => {
    assert.throws(() => withArchiveLock(heat, () => 'nope'), /Cannot acquire archive writer lock/);
    const locked = fakeReaders();
    await assert.rejects(importCryptoHft({
      heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: days, readers: locked.readers,
      log: () => {}, availableSpace: () => 1e12,
    }), /Cannot acquire archive writer lock/);
    assert.deepEqual(locked.calls.readDepth, []);
  });
  await withArchiveLockAsync(orders, async () => {
    const locked = fakeReaders();
    await assert.rejects(importCryptoHft({
      heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: days, readers: locked.readers,
      log: () => {}, availableSpace: () => 1e12,
    }), /Cannot acquire archive writer lock/);
    assert.deepEqual(locked.calls.readLiquidations, []);
  });
});

test('rtb.env allowlist accepts the CryptoHFT keys and the example documents them without private paths', () => {
  const repo = process.cwd();
  const lib = join(repo, 'scripts', 'rtb', 'RtbLib.ps1').replace(/'/g, "''");
  const command = `. '${lib}'; $m = Select-RtbEnv -Config ([ordered]@{ RTB_CRYPTOHFT_L2_ROOT = 'l2'; RTB_FLOW_LIQUIDATIONS_DIR = 'liq'; RTB_CRYPTOHFT_PYTHON = 'py'; PATH = 'unsafe' }) 3>$null; Write-Output ($m['RTB_CRYPTOHFT_L2_ROOT'] + '|' + $m['RTB_FLOW_LIQUIDATIONS_DIR'] + '|' + $m['RTB_CRYPTOHFT_PYTHON'] + '|' + $m.Contains('PATH'))`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'l2|liq|py|False');
  const example = readFileSync(join(repo, 'rtb.env.example'), 'utf8');
  for (const key of ['RTB_CRYPTOHFT_L2_ROOT=', 'RTB_FLOW_LIQUIDATIONS_DIR=']) assert.ok(example.includes(key), key);
  assert.ok(!/D:[\\/]RTB-Flow/i.test(example), 'no private source path is committed');
});

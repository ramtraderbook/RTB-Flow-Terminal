import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
import { readDeclaredGaps } from '../src/rtb/archive/cryptohft-reader.mts';
import { emptyOrderDay, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { depthArchiveReader } from '../src/rtb/server/depth-archive-reader.mts';
import { archiveSession } from '../src/rtb/server/archive-session.mts';
import { archiveProfile } from '../src/rtb/server/archive-profile.mts';
import { orderflowReader } from '../src/rtb/server/archive-reader.mts';
import { ChartHistory } from '../src/app/archive/chart-history.ts';
import type { DataSource } from '../src/app/source.ts';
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

test('batch importer resumes after an interrupted day, skips completed days by manifest, and publishes once at the end', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const days = [T, T + DAY];
  // Simulate an interrupted prior run: day 1 exact input and state are durable, nothing was published.
  writeDaily(heat, T, 'cryptohft', [depthRow(T, 0, 1000 + T)]);
  mkdirSync(heat, { recursive: true });
  writeFileSync(join(heat, 'cryptohft-import.json'), JSON.stringify({ v: 1, days: { '2026-01-02': { manifest: `depth-${T}` } } }));
  assert.equal(readArchiveStatus(heat), null);
  assert.ok(readdirSync(join(heat, 'days')).some(name => name.startsWith('2026-01-02.cryptohft.')));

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
  // Idempotent rerun skips the day by manifest without touching the composed input or deleting earlier exact inputs.
  const inputName = readArchiveStatus(orders)!.inputs[0]!;
  const before = readFileSync(join(orders, 'days', inputName));
  assert.equal(readdirSync(join(orders, 'days')).filter(name => name.endsWith('.rto.gz')).length, 2, 'published predecessor exact input remains on disk');
  const again = fakeReaders();
  await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers: again.readers,
    log: () => {}, availableSpace: () => 1e12 });
  assert.deepEqual(again.calls.readLiquidations, []);
  assert.deepEqual(readFileSync(join(orders, 'days', inputName)), before);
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

const powershellOk = process.platform === 'win32' && spawnSync('powershell.exe', ['-NoProfile', '-Command', 'exit 0'], { timeout: 5_000 }).status === 0;
test('rtb.env allowlist accepts the CryptoHFT keys and the example documents them without private paths', { skip: powershellOk ? false : 'requires powershell.exe on Windows' }, () => {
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


test('mixed-grid 2-minute window prefers the Terminal $20 run over an earlier $100 flow minute', async t => {
  const root = scratch(t);
  writeDaily(root, T, 'flow', [depthRow(T, 0, 900, 100)]);
  writeDaily(root, T, 'terminal', [depthRow(T, 1, 500, 20)]);
  const status = publishArchive(root)!;
  const info = parseTilesInfo(JSON.parse(readFileSync(join(root, 'snapshots', status.generation, 'btc', 'latest.json'), 'utf8')).tiles)!;
  const pack = packUrl(join(root, 'snapshots', status.generation, 'btc'), 2, packStartOf(T, 2, info.packSpan));
  const tile = decodeTile(Uint8Array.from(readFileSync(pack)).buffer, info.packSpan)!;
  const columns = tile.books.get(A)!;
  assert.equal(columns.length, 1);
  assert.equal(columns[0]!.step, 20);
  assert.ok(Math.abs(columns[0]!.bid[0]! - 500) < 3);
});

test('composed Terminal day labels Terminal metrics as terminal and only liquidations as imported', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const own = emptyOrderDay(T);
  own.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 123, 45]], stats: null });
  const seconds = new Float32Array(180); seconds[0] = 1000;
  own.flow.push({ inst: A, t: T, seconds: Buffer.from(seconds.buffer).toString('base64') });
  own.prints.push({ id: A, t: T + 1, side: 'buy', price: 100, usd: 30000 });
  own.absorptionMinutes.push({ id: A, t: T, n: 1, mean: 1, m2: 0, floor: 0 });
  own.oi.push({ instrument_id: A, interval_ms: M, bucket_start: T, bucket_end: T + M, close_base: 1, close_quote: 100, last_observation_timestamp: T + 1000 });
  own.liquidations.push(liq(T, 10_000, 'short', 500));
  writeOrderDay(orders, own); publishOrderflow(orders);
  const { readers } = fakeReaders({ readLiquidations: async () => [liq(T, 70_000, 'long', 150)] });
  await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers,
    log: () => {}, availableSpace: () => 1e12 });
  const win = { from: T, to: T + DAY, clipped: false, requestedMinutes: 1440 };
  const profile = await archiveProfile(orderflowReader(orders), [A], win, () => false);
  const session = await archiveSession(orderflowReader(orders), [A], win, Infinity, 5);
  const sourceOf = (metric: string): (string | null)[] => (metric === 'footprint' ? profile.sources : session.sources)
    .filter(part => part.metric === metric).map(part => part.source);
  for (const metric of ['footprint', 'flow', 'prints', 'absorption', 'oi']) {
    assert.ok(sourceOf(metric).length > 0, metric);
    assert.ok(sourceOf(metric).every(source => source === 'rtb archive: terminal'), `${metric}: ${sourceOf(metric).join(',')}`);
  }
  assert.ok(sourceOf('liquidations').length > 0);
  assert.ok(sourceOf('liquidations').every(source => source?.startsWith('rtb archive: imported ') && source.includes('CryptoHFT')));
});

test('batch importer skips a day whose conversion completion report is missing and logs the reason', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const readers = fakeReaders({ depthManifest: () => ({ checksum: 'missing-report', bytes: 10, files: 2, ready: false, reason: 'depth conversion completion report missing' }) as never });
  const logs = logCapture();
  const result = await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [T], liquidationDays: [], readers: readers.readers,
    log: logs.log, now: () => T + 30 * DAY, availableSpace: () => 1e12 });
  assert.deepEqual(readers.calls.readDepth, []);
  assert.equal(result.depth.imported.length, 0);
  assert.equal(result.depth.skipped.length, 1);
  assert.match(logs.lines.join('\n'), /2026-01-02.*skipped.*report missing/);
  assert.equal(readArchiveStatus(heat), null);
});

test('batch importer applies RTB_ARCHIVE_MAX_DAYS before manifest or reader for out-of-retention days', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const days = [T, T + DAY], { readers, calls } = fakeReaders();
  const logs = logCapture();
  await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: days, readers,
    maxDays: 1, log: logs.log, now: () => T + 30 * DAY, availableSpace: () => 1e12 });
  assert.deepEqual(calls.depthManifest, [T + DAY]);
  assert.deepEqual(calls.readDepth, [T + DAY]);
  assert.deepEqual(calls.liquidationManifest, [T + DAY]);
  assert.deepEqual(calls.readLiquidations, [T + DAY]);
  assert.match(logs.lines.join('\n'), /2026-01-02.*outside RTB_ARCHIVE_MAX_DAYS retention/);
  assert.equal(readOrderDay(orders, T), null);
  assert.ok(readOrderDay(orders, T + DAY));
});

test('a changed liquidation source replaces covered imported minutes, keeps uncovered imported minutes and Terminal own events', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const own = emptyOrderDay(T);
  own.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 123, 45]], stats: null });
  own.liquidations.push(liq(T, 5_000, 'short', 500));
  writeOrderDay(orders, own); publishOrderflow(orders);
  let checksum = 'source-v1', imported = [liq(T, 70_000, 'long', 150), liq(T, 15_000, 'short', 250, B)];
  const makeReaders = () => fakeReaders({
    liquidationManifest: () => ({ checksum, bytes: 10, files: 1 }),
    readLiquidations: async () => imported,
  }).readers;
  await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers: makeReaders(),
    log: () => {}, availableSpace: () => 1e12 });
  assert.deepEqual(readOrderDay(orders, T)!.liquidations.map(row => [row.id, row.t - T, row.usd]), [[A, 5_000, 500], [B, 15_000, 250], [A, 70_000, 150]]);
  // Source v2 covers A minute 0 (Terminal wins it) and A minute 1 (replaces the old imported event there), but no longer covers B minute 0.
  checksum = 'source-v2'; imported = [liq(T, 75_000, 'short', 400), liq(T, 6_000, 'long', 999)];
  await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers: makeReaders(),
    log: () => {}, availableSpace: () => 1e12 });
  const merged = readOrderDay(orders, T)!;
  assert.deepEqual(merged.liquidations.map(row => [row.id, row.t - T, row.usd]), [
    [A, 5_000, 500], [B, 15_000, 250], [A, 75_000, 400],
  ]);
  assert.equal(merged.footprint.length, 1);
  const files = readdirSync(join(orders, 'days')).filter(name => name.endsWith('.rto.gz')).sort();
  assert.equal(files.length, 3, 'original, first import and composed replacement all remain on disk');
  assert.equal(readArchiveStatus(orders)!.inputs.length, 1);
});

test('liquidation import composes from the archived Terminal input, keeps every section and never deletes exact inputs', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const archived = emptyOrderDay(T);
  archived.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 123, 45], [11, 2, 3]], stats: null });
  const seconds = new Float32Array(180); seconds[0] = 1000; seconds[120] = 2000;
  archived.flow.push({ inst: A, t: T, seconds: Buffer.from(seconds.buffer).toString('base64') });
  archived.prints.push({ id: A, t: T + 1_000, side: 'buy', price: 100, usd: 30_000 });
  archived.absorption.push({ id: A, t0: T + 1, side: 'buy', price: 100, steps: [[1, 200, 4, T, T + 1]] });
  archived.absorptionMinutes.push({ id: A, t: T, n: 1, mean: 1, m2: 0, floor: 0 });
  archived.coverage.push({ inst: A, metric: 'trades', kind: 'live', from: T, to: T + 60_000 });
  archived.oi.push({ instrument_id: A, interval_ms: M, bucket_start: T, bucket_end: T + M, close_base: 1, close_quote: 100, last_observation_timestamp: T + 1_000 });
  archived.liquidations.push(liq(T, 10_000, 'short', 500));
  writeOrderDay(orders, archived);
  publishOrderflow(orders);
  const oldName = readArchiveStatus(orders)!.inputs[0]!;
  const imported = [liq(T, 20_000, 'long', 999), liq(T, 70_000, 'short', 150)];
  const { readers } = fakeReaders({ readLiquidations: async () => imported });
  const result = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T], readers,
    log: () => {}, now: () => T + 30 * DAY, availableSpace: () => 1e12,
  });
  assert.equal(result.liquidations.imported.length, 1);
  const merged = readOrderDay(orders, T)!;
  assert.deepEqual(merged.footprint, archived.footprint);
  assert.deepEqual(merged.flow, archived.flow);
  assert.deepEqual(merged.prints, archived.prints);
  assert.deepEqual(merged.absorption, archived.absorption);
  assert.deepEqual(merged.absorptionMinutes, archived.absorptionMinutes);
  assert.deepEqual(merged.coverage, archived.coverage);
  assert.deepEqual(merged.oi, archived.oi);
  assert.deepEqual(merged.liquidations.map(row => [row.id, row.t - T, row.usd]), [[A, 10_000, 500], [A, 70_000, 150]], 'Terminal own wins its minute; new imported minute added');
  const nextName = readArchiveStatus(orders)!.inputs[0]!;
  assert.notEqual(nextName, oldName);
  const files = readdirSync(join(orders, 'days')).filter(name => name.endsWith('.rto.gz')).sort();
  assert.deepEqual(files, [oldName, nextName].sort(), 'both exact inputs remain in days/');
  assert.ok(existsSync(join(orders, 'days', oldName)), 'superseded exact input is never deleted or moved');
  assert.ok(!existsSync(join(orders, 'days', 'superseded')));
});

test('liquidation import fails closed on an unreadable predecessor and still imports other days', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const original = emptyOrderDay(T);
  original.footprint.push({ inst: A, t: T, step: 10, bins: [[10, 123, 45]], stats: null });
  original.liquidations.push(liq(T, 10_000, 'short', 500));
  writeOrderDay(orders, original);
  const badName = readdirSync(join(orders, 'days')).find(name => name.endsWith('.rto.gz'))!;
  const badPath = join(orders, 'days', badName);
  writeFileSync(badPath, readFileSync(badPath).subarray(0, -1));
  const logs = logCapture();
  const result = await importCryptoHft({
    heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: [T, T + DAY],
    readers: fakeReaders().readers, log: logs.log, now: () => T + 30 * DAY, availableSpace: () => 1e12,
  });
  assert.deepEqual(result.liquidations.failed.map(row => row.day), ['2026-01-02']);
  assert.deepEqual(result.liquidations.imported.map(row => row.day), ['2026-01-03']);
  assert.ok(existsSync(badPath), 'unreadable exact input stays on disk');
  assert.equal(readOrderDay(orders, T), null);
  assert.ok(readOrderDay(orders, T + DAY));
  assert.equal(readdirSync(join(orders, 'days')).filter(name => name.endsWith('.rto.gz')).length, 2, 'failed day had nothing written; newer day added');
  assert.match(logs.lines.join('\n'), /2026-01-02 CryptoHFT liquidations: skipped: .*cannot be read|checksum|decode|validate/i);
});

test('order-flow publication rechecks free space before staging and batch publication rechecks through it', async t => {
  const base = scratch(t), orders = join(base, 'orders');
  const day = emptyOrderDay(T);
  day.liquidations.push(liq(T, 5_000, 'long', 150));
  writeOrderDay(orders, day);
  assert.throws(() => publishOrderflow(orders, undefined, () => 1), /insufficient free space/);
  assert.equal(readArchiveStatus(orders), null);
  assert.ok(!existsSync(join(orders, 'snapshots')) || !readdirSync(join(orders, 'snapshots')).some(name => name.startsWith('staging-')));

  const heat = join(base, 'heat2'), ord2 = join(base, 'orders2');
  let calls = 0;
  const availableSpace = () => ++calls <= 2 ? 11 * 1024 ** 3 : 1;
  await assert.rejects(importCryptoHft({ heatmapRoot: heat, orderflowRoot: ord2, depthDays: [], liquidationDays: [T],
    readers: fakeReaders().readers, now: () => T + 30 * DAY, availableSpace, log: () => {} }), /insufficient free space/);
});

test('batch importer refuses archive or state roots overlapping a configured read-only source root', async t => {
  const base = scratch(t), sourceRoot = join(base, 'source'); mkdirSync(sourceRoot);
  const heatmapInside = join(sourceRoot, 'heat');
  await assert.rejects(importCryptoHft({ heatmapRoot: heatmapInside, orderflowRoot: join(base, 'orders'),
    depthDays: [T], liquidationDays: [], readers: fakeReaders().readers, now: () => T + 30 * DAY, availableSpace: () => 1e12,
    readOnlyRoots: [sourceRoot] } as never), /read-only source/i);
  assert.equal(existsSync(join(heatmapInside, 'current.json')), false);
  const orderInside = join(sourceRoot, 'orders2');
  await assert.rejects(importCryptoHft({ heatmapRoot: join(base, 'heat2'), orderflowRoot: orderInside,
    depthDays: [], liquidationDays: [T], readers: fakeReaders().readers, now: () => T + 30 * DAY, availableSpace: () => 1e12,
    readOnlyRoots: [sourceRoot] } as never), /read-only source/i);
  assert.equal(existsSync(join(orderInside, 'current.json')), false);
});

test('batch importer times out a stalled day reader, records it failed and releases both writer locks', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const hanging = fakeReaders({ readDepth: () => new Promise(() => {}) });
  const logs = logCapture();
  const started = Date.now();
  const result = await Promise.race([
    importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [T], liquidationDays: [], readers: hanging.readers,
      log: logs.log, availableSpace: () => 1e12, readTimeoutMs: 30 } as never),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('test timeout before importer deadline')), 1000)),
  ]);
  assert.ok(Date.now() - started < 1000);
  assert.equal(result.failed, 1);
  assert.deepEqual(result.depth.failed.map(row => row.day), ['2026-01-02']);
  assert.match(logs.lines.join('\n'), /2026-01-02 CryptoHFT depth: skipped: .*timed out/);
  await withArchiveLockAsync(heat, async () => { assert.equal(await Promise.resolve('lock released'), 'lock released'); });
});

test('order-flow manifest publishes per-set bounds and the local chart never asks for absent chart sets before their first day', async t => {
  const root = scratch(t);
  const old = emptyOrderDay(T); old.liquidations.push(liq(T, 5_000, 'long', 200)); writeOrderDay(root, old);
  const chart = T + DAY, later = emptyOrderDay(chart);
  later.footprint.push({ inst: A, t: chart, step: 10, bins: [[10, 100, 0]], stats: null });
  later.prints.push({ id: A, t: chart + 1, side: 'buy', price: 100, usd: 30000 });
  later.liquidations.push(liq(chart, 1_000, 'short', 300));
  writeOrderDay(root, later);
  const status = publishOrderflow(root)!;
  const snap = join(root, 'snapshots', status.generation, 'btc');
  const latest = JSON.parse(readFileSync(join(snap, 'latest.json'), 'utf8')) as { first: number; through: number; bounds: Record<string, { first: number; last: number }> };
  assert.equal(latest.first, chart);
  assert.equal(latest.bounds.cliq!.first, T);
  assert.equal(latest.bounds.cbars!.first, chart);
  assert.equal(latest.bounds.cbars!.last, chart + DAY);

  const mine = { kind: 'server', footprint: async () => ({ step: 10, fine: 10, bars: [] }), prints: async () => [], liquidations: async () => [],
    flowMinutes: async (_ids: string[], from: number, to: number) => ({ from, to, instruments: [] }) } as unknown as DataSource;
  const requested: string[] = [];
  new ChartHistory(mine, { base: 'http://127.0.0.1:35999/rtb-archive/orderflow/btc', local: true, now: () => Date.now(), fetch: async url => {
    requested.push(url);
    if (url.endsWith('latest.json')) return Response.json(latest);
    const entry = url.slice(url.indexOf('/rtb-archive/orderflow/btc/') + '/rtb-archive/orderflow/btc/'.length);
    const path = join(snap, entry);
    return existsSync(path) ? new Response(Uint8Array.from(readFileSync(path)).buffer) : new Response(null, { status: 404 });
  } });
  await new Promise(resolve => setTimeout(resolve, 20));
  const got = await mine.liquidations!(T, T + DAY, 100);
  assert.ok(got.length > 0, 'early cliq day is still served');
  await mine.footprint(A, '1m', T, chart + DAY, 10, [], 100, false, true);
  assert.ok(requested.some(url => url.includes(`cliq/${T}.bin`)), 'early cliq is requested');
  assert.ok(!requested.some(url => /\/(cbars|crows|cwide|crowswide|cflow|cbig|cbigwide)\//.test(url) && url.includes(`/orderflow/btc/`) && url.includes(`/${T}.bin`)),
    'chart sets are not requested on the cliq-only day');
});


test('declared gaps crossing UTC midnight are clipped to both days and malformed gaps are rejected', t => {
  const root = scratch(t);
  const day14 = Date.UTC(2026, 6, 14), day15 = day14 + DAY;
  const writeReport = (date: string, gaps: unknown[]) => {
    const dir = join(root, 'reports', date); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '_done.json'), JSON.stringify({ day: date, gaps }));
  };
  writeReport('2026-07-14', [{ day: '2026-07-14', start: day15 - 2_000, end: day15 + 3_000, reason: 'snapshot_reseed' }]);
  writeReport('2026-07-15', [
    { day: '2026-07-15', start: day15 - 2_000, end: day15 + 3_000, reason: 'snapshot_reseed' },
    { day: '2026-07-15', start: day15, end: day15 + 1_000, reason: 'snapshot_reseed', seam_part: 'audit_transition' },
  ]);
  assert.deepEqual(readDeclaredGaps(root, '2026-07-14', day14), [{ from: day15 - 2_000, to: day15 }]);
  assert.deepEqual(readDeclaredGaps(root, '2026-07-15', day15), [{ from: day15, to: day15 + 3_000 }]);
  writeReport('2026-07-16', [{ day: '2026-07-16', start: day15 + 10_000, end: day15 + 5_000, reason: 'snapshot_reseed' }]);
  assert.throws(() => readDeclaredGaps(root, '2026-07-16', day15 + DAY), /gap range/i);
  writeReport('2026-07-17', [{ day: '2026-07-17', start: 'not-a-number', end: day15 + 5_000, reason: 'snapshot_reseed' }]);
  assert.throws(() => readDeclaredGaps(root, '2026-07-17', day15 + 2 * DAY), /gap start/i);
});

test('a bad depth day is skipped and logged, the batch publishes the rest, and a rerun retries it', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const days = [T, T + DAY];
  let failDay: number | null = T + DAY;
  const logs = logCapture();
  const make = () => {
    const calls: number[] = [];
    const readers = fakeReaders({
      readDepth: async day => {
        calls.push(day);
        if (day === failDay) throw new Error('Depth conversion report gap range invalid');
        return { columns: [depthRow(day, 0, 1000 + day)] };
      },
    }).readers;
    return { readers, calls };
  };
  const first = make();
  const one = await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: [], readers: first.readers,
    log: logs.log, now: () => T + 30 * DAY, availableSpace: () => 1e12 });
  assert.equal(one.failed, 1);
  assert.equal(one.depth.imported.length, 1);
  assert.deepEqual(one.depth.failed.map(row => row.day), ['2026-01-03']);
  assert.match(logs.lines.join('\n'), /2026-01-03 CryptoHFT depth: skipped: Depth conversion report gap range invalid/);
  assert.ok(readArchiveStatus(heat), 'the good day is published');
  assert.equal(readdirSync(join(heat, 'days')).filter(name => name.includes('.cryptohft.')).length, 1);
  const state = JSON.parse(readFileSync(join(heat, 'cryptohft-import.json'), 'utf8')) as { days: Record<string, unknown> };
  assert.ok(state.days['2026-01-02']);
  assert.equal(state.days['2026-01-03'], undefined);

  failDay = null;
  const second = make();
  const two = await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: days, liquidationDays: [], readers: second.readers,
    log: () => {}, now: () => T + 30 * DAY, availableSpace: () => 1e12 });
  assert.equal(two.failed, 0);
  assert.deepEqual(second.calls, [T + DAY], 'the good day is skipped and the failed day is retried');
  assert.deepEqual(two.depth.imported.map(row => row.day), ['2026-01-03']);
  assert.equal(readArchiveStatus(heat)?.last, '2026-01-03');
});

test('a bad liquidation day is skipped and logged, the batch publishes the rest, and a rerun retries it', async t => {
  const base = scratch(t), heat = join(base, 'heat'), orders = join(base, 'orders');
  const days = [T, T + DAY];
  let failDay: number | null = T;
  const logs = logCapture();
  const make = () => {
    const calls: number[] = [];
    const readers = fakeReaders({
      readLiquidations: async day => {
        calls.push(day);
        if (day === failDay) throw new Error('bad liquidation source day');
        return [liq(day, 5_000, 'long', 150)];
      },
    }).readers;
    return { readers, calls };
  };
  const first = make();
  const one = await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: days, readers: first.readers,
    log: logs.log, now: () => T + 30 * DAY, availableSpace: () => 1e12 });
  assert.equal(one.failed, 1);
  assert.deepEqual(one.liquidations.failed.map(row => row.day), ['2026-01-02']);
  assert.match(logs.lines.join('\n'), /2026-01-02 CryptoHFT liquidations: skipped: bad liquidation source day/);
  assert.ok(readArchiveStatus(orders));
  assert.equal(readOrderDay(orders, T), null);
  assert.ok(readOrderDay(orders, T + DAY));
  const state = JSON.parse(readFileSync(join(orders, 'cryptohft-import.json'), 'utf8')) as { days: Record<string, unknown> };
  assert.equal(state.days['2026-01-02'], undefined);
  assert.ok(state.days['2026-01-03']);

  failDay = null;
  const second = make();
  const two = await importCryptoHft({ heatmapRoot: heat, orderflowRoot: orders, depthDays: [], liquidationDays: days, readers: second.readers,
    log: () => {}, now: () => T + 30 * DAY, availableSpace: () => 1e12 });
  assert.equal(two.failed, 0);
  assert.deepEqual(second.calls, [T], 'the good day is skipped and the failed day is retried');
  assert.deepEqual(two.liquidations.imported.map(row => row.day), ['2026-01-02']);
  assert.ok(readOrderDay(orders, T));
  assert.equal(readArchiveStatus(orders)?.first, '2026-01-02');
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArchiveStatus } from '../src/rtb/archive/location.mts';
import {
  AGGTRADES_ALLOWED_DAYS, AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE,
  convertAggTradesDay, dryRunAggTradesDay, importAggTrades, mergeAggTradesDay, verifyAggTradesPublication, type ExpectedPublication,
} from '../src/rtb/archive/aggtrades-import.mts';
import { compareAggTradesDayToArchive, compareFootprintDays } from '../src/rtb/archive/aggtrades-fidelity.mts';
import { emptyOrderDay, encodeOrderDay, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../src/rtb/orderflow/day.mts';
import { writeOrderflowFiles } from '../src/rtb/orderflow/chart-writer.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { sectionSourceLabel } from '../src/rtb/server/archive-reader.mts';
import { FootprintRecorder, type FootprintMinuteRow } from '../src/shared/footprint.ts';

const PY = process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python';
const CLI_BUILT = fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url));
const CLI_SOURCE = fileURLToPath(new URL('../scripts/rtb/archive/cli.mts', import.meta.url));
function cliCommand(): { path: string; prefix: string[] } {
  return existsSync(CLI_BUILT) ? { path: CLI_BUILT, prefix: [] } : { path: CLI_SOURCE, prefix: ['--experimental-transform-types'] };
}
const pythonOk = spawnSync(PY, ['-I', '-c', 'import pyarrow'], { encoding: 'utf8' }).status === 0;
const skip = pythonOk ? false : 'requires Python with pyarrow';
const DAY = 86_400_000, M = 60_000;
const D10 = Date.UTC(2026, 11, 10), D11 = Date.UTC(2026, 11, 11);
const ID = AGGTRADES_INSTRUMENT;

function scratch(t: { after(fn: () => void): void }): string {
  const path = mkdtempSync(join(tmpdir(), 'rtb-aggtrades-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const SAMPLE = [
  { id: 1, price: 50000.0, qty: 1.0, t: D10 + 5_000, maker: false },
  { id: 2, price: 50000.5, qty: 0.5, t: D10 + 5_000, maker: false },
  { id: 3, price: 49999.5, qty: 0.4, t: D10 + 10_000, maker: true },
  { id: 4, price: 49999.75, qty: 0.2, t: D10 + 10_000, maker: true },
  { id: 5, price: 50000.25, qty: 0.6, t: D10 + 75_000, maker: false },
  { id: 6, price: 49999.75, qty: 0.1, t: D10 + 90_000, maker: true },
  { id: 7, price: 50000.0, qty: 0.1, t: D10 + DAY - 30_000, maker: false },
];

function writeParquet(dir: string, date: string, rows: typeof SAMPLE): void {
  mkdirSync(dir, { recursive: true });
  const script = [
    'import sys, json',
    'import pyarrow as pa, pyarrow.parquet as pq',
    'rows = json.loads(sys.stdin.read())',
    'table = pa.table({',
    " 'agg_trade_id': pa.array([r['id'] for r in rows], type=pa.int64()),",
    " 'price': pa.array([r['price'] for r in rows], type=pa.float64()),",
    " 'quantity': pa.array([r['qty'] for r in rows], type=pa.float64()),",
    " 'first_trade_id': pa.array([r['id'] for r in rows], type=pa.int64()),",
    " 'last_trade_id': pa.array([r['id'] for r in rows], type=pa.int64()),",
    " 'timestamp': pa.array([r['t'] for r in rows], type=pa.int64()),",
    " 'is_buyer_maker': pa.array([r['maker'] for r in rows], type=pa.bool_()),",
    '})',
    'pq.write_table(table, sys.argv[1])',
  ].join('\n');
  const result = spawnSync(PY, ['-I', '-c', script, join(dir, `${date}.parquet`)], { input: JSON.stringify(rows), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}

function writeNextDay(dir: string, date: string, firstId: number): void {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  writeParquet(dir, next, [{ id: firstId, price: 50000, qty: 0.1, t: Date.parse(`${next}T00:00:00Z`) + 1_000, maker: false }]);
}

function writeDayWithNext(dir: string, date: string, rows: typeof SAMPLE): void {
  writeParquet(dir, date, rows);
  writeNextDay(dir, date, Math.max(...rows.map(row => row.id)) + 1);
}

function flowSecond(seconds: string, second: number): { buy: number; sell: number; px: number } {
  const bytes = Buffer.from(seconds, 'base64');
  assert.equal(bytes.length, 720);
  return { buy: bytes.readFloatLE(second * 4), sell: bytes.readFloatLE(240 + second * 4), px: bytes.readFloatLE(480 + second * 4) };
}

const near = (actual: number, expected: number, slack = 0.05): void => { assert.ok(Math.abs(actual - expected) <= slack, `${actual} vs ${expected}`); };

test('aggTrades day converts to Terminal footprint, statistics, flow seconds and prints', { skip }, async t => {
  const root = scratch(t), source = join(root, 'aggTrades');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  assert.deepEqual([...AGGTRADES_ALLOWED_DAYS], [10, 11, 12, 13, 14].map(d => Date.UTC(2026, 11, d)));
  const converted = await convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  assert.equal(converted.trades, 7);
  assert.deepEqual([converted.firstId, converted.lastId], [1, 7]);
  assert.equal(converted.footprintStep, 0.25);
  const day = converted.day;
  assert.equal(day.day, D10);
  assert.equal(day.provenance, AGGTRADES_PROVENANCE);
  assert.equal(AGGTRADES_PROVENANCE, 'RTB Flow Data aggTrades (Binance perp only)');

  assert.equal(day.footprint.length, 3);
  const [m0, m1] = day.footprint as [typeof day.footprint[number], typeof day.footprint[number]];
  assert.deepEqual([m0.inst, m0.t, m0.step], [ID, D10, 0.25]);
  assert.deepEqual(m0.bins, [
    [200000, 50000, 0, 1, 0],
    [200002, 25000.25, 0, 0, 0],
    [199998, 0, 49999.5 * 0.4, 0, 0],
    [199999, 0, 49999.75 * 0.2, 0, 1],
  ]);
  assert.ok(m0.stats);
  assert.equal(m0.stats!.v, 2);
  assert.deepEqual([m0.stats!.buyN, m0.stats!.sellN], [1, 1]);
  assert.deepEqual([m0.stats!.buy[2], m0.stats!.sell[1]], [50000 * 1 + 50000.5 * 0.5, 49999.5 * 0.4 + 49999.75 * 0.2]);
  assert.deepEqual(m0.stats!.buy.filter((_, i) => i !== 2), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(m0.stats!.big, [50000 * 1 + 50000.5 * 0.5, -(49999.5 * 0.4 + 49999.75 * 0.2)]);
  assert.deepEqual([m1.inst, m1.t, m1.step], [ID, D10 + M, 0.25]);
  assert.deepEqual(m1.bins, [
    [200001, 50000.25 * 0.6, 0, 1, 0],
    [199999, 0, 49999.75 * 0.1, 0, 1],
  ]);
  assert.deepEqual([m1.stats!.buyN, m1.stats!.sellN], [1, 1]);
  assert.deepEqual([m1.stats!.buy[1], m1.stats!.sell[0]], [50000.25 * 0.6, 49999.75 * 0.1]);
  assert.deepEqual(m1.stats!.big, [50000.25 * 0.6]);

  assert.equal(day.flow.length, 3);
  assert.deepEqual(day.flow.map(r => [r.inst, r.t]), [[ID, D10], [ID, D10 + M], [ID, D10 + DAY - M]]);
  const s0 = flowSecond(day.flow[0]!.seconds, 5), s10 = flowSecond(day.flow[0]!.seconds, 10);
  const buy0 = 50000 * 1 + 50000.5 * 0.5, sell0 = 49999.5 * 0.4 + 49999.75 * 0.2;
  near(s0.buy, buy0); assert.equal(s0.sell, 0); near(s0.px, buy0 / 1.5);
  near(s10.buy, 0); near(s10.sell, sell0); near(s10.px, sell0 / (49999.5 * 0.4 / 49999.5 + 49999.75 * 0.2 / 49999.75));
  assert.deepEqual(flowSecond(day.flow[0]!.seconds, 6), { buy: 0, sell: 0, px: 0 });
  const s15 = flowSecond(day.flow[1]!.seconds, 15), s30 = flowSecond(day.flow[1]!.seconds, 30);
  near(s15.buy, 50000.25 * 0.6); near(s15.px, 50000.25); near(s30.sell, 49999.75 * 0.1); near(s30.px, 49999.75);

  assert.equal(day.prints.length, 3);
  assert.deepEqual(day.prints.map(p => [p.id, p.t, p.side, p.usd, p.n ?? null]), [
    [ID, D10 + 5_000, 'buy', buy0, 2],
    [ID, D10 + 10_000, 'sell', sell0, 2],
    [ID, D10 + 75_000, 'buy', 50000.25 * 0.6, null],
  ]);
  near(day.prints[0]!.price, buy0 / 1.5, 1e-6);
  assert.deepEqual([day.prints[0]!.lo, day.prints[0]!.hi], [50000, 50000.5]);
  near(day.prints[1]!.price, sell0 / 0.6, 1e-6);
  assert.deepEqual([day.prints[1]!.lo, day.prints[1]!.hi], [49999.5, 49999.75]);
  assert.equal(day.prints[2]!.price, 50000.25);
  assert.equal('lo' in day.prints[2]!, false);
  assert.equal(day.coverage.length, 1);
  assert.deepEqual([day.coverage[0]!.inst, day.coverage[0]!.metric, day.coverage[0]!.kind, day.coverage[0]!.from, day.coverage[0]!.to],
    [ID, 'trades', 'recovered', D10, D10 + DAY]);
  assert.deepEqual(day.liquidations, []);
});

test('aggTrades composition keeps existing liquidations and every other section', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), orders = join(base, 'orderflow');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const existing = emptyOrderDay(D10, 'CryptoHFT via RTB Flow Data (liquidations)');
  existing.liquidations.push(
    { id: ID, t: D10 + 70_000, side: 'long', price: 49999, usd: 1234.5, reported: 49999, kind: 'fill' },
    { id: 'bybit:BTCUSDT', t: D10 + 80_000, side: 'short', price: 50000, usd: 500, reported: 50000, kind: 'fill' },
  );
  existing.absorptionMinutes.push({ id: ID, t: D10, n: 1, mean: 1, m2: 0, floor: 0 });
  existing.oi.push({ instrument_id: ID, interval_ms: M, bucket_start: D10, bucket_end: D10 + M, close_base: 7.5, close_quote: 375000, last_observation_timestamp: D10 + 30_000 });
  writeOrderDay(orders, existing);
  publishOrderflow(orders);
  const oldName = readArchiveStatus(orders)!.inputs[0]!;
  const lines: string[] = [];
  const result = await importAggTrades({
    orderflowRoot: orders, aggTradesDir: source, days: [D10], python: PY, log: line => lines.push(line),
    now: () => D10 + 30 * DAY,
  });
  assert.equal(result.failed.length, 0, lines.join('\n'));
  assert.equal(result.imported.length, 1);
  assert.equal(result.imported[0]!.composed, true);
  const merged = readOrderDay(orders, D10)!;
  assert.deepEqual(merged.liquidations, existing.liquidations);
  assert.deepEqual(merged.absorptionMinutes, existing.absorptionMinutes);
  assert.deepEqual(merged.oi, existing.oi);
  assert.equal(merged.footprint.length, 3);
  assert.equal(merged.flow.length, 3);
  assert.equal(merged.prints.length, 3);
  assert.equal(merged.provenanceBySection?.footprint, AGGTRADES_PROVENANCE);
  assert.equal(merged.provenanceBySection?.flow, AGGTRADES_PROVENANCE);
  assert.equal(merged.provenanceBySection?.prints, AGGTRADES_PROVENANCE);
  assert.equal(merged.provenanceBySection?.liquidations, 'CryptoHFT via RTB Flow Data (liquidations)');
  assert.ok(merged.provenance.includes(AGGTRADES_PROVENANCE));
  assert.ok(merged.provenance.includes('CryptoHFT via RTB Flow Data (liquidations)'));
  assert.equal(sectionSourceLabel(merged, 'footprint'), `rtb archive: imported ${AGGTRADES_PROVENANCE}`);
  assert.equal(sectionSourceLabel(merged, 'prints'), `rtb archive: imported ${AGGTRADES_PROVENANCE}`);
  const oldPath = join(orders, 'days', oldName);
  assert.ok(existsSync(oldPath), 'superseded liquidation-only exact input stays on disk');
  assert.equal(readdirSync(join(orders, 'days')).filter(name => name.endsWith('.rto.gz')).length, 2);
  assert.equal(readArchiveStatus(orders)!.first, '2026-12-10');
  assert.deepEqual(result.published, readArchiveStatus(orders));
});

test('aggTrades importer refuses a day that already holds Terminal footprint and writes nothing', { skip }, async t => {
  const base = scratch(t), orders = join(base, 'orderflow'), source = join(base, 'missingAgg');
  const own = emptyOrderDay(D10, TERMINAL_ORDERFLOW_PROVENANCE);
  own.footprint.push({ inst: ID, t: D10, step: 0.25, bins: [[200000, 1, 2, 1, 0]], stats: null });
  writeOrderDay(orders, own);
  const before = readFileSync(join(orders, 'days', readdirSync(join(orders, 'days')).find(name => name.endsWith('.rto.gz'))!));
  const result = await importAggTrades({
    orderflowRoot: orders, aggTradesDir: source, days: [D10], python: PY, now: () => D10 + 30 * DAY,
  });
  assert.equal(result.imported.length, 0);
  assert.equal(result.failed.length, 1);
  assert.match(result.failed[0]!.reason, /Terminal footprint|Terminal/i);
  assert.deepEqual(readOrderDay(orders, D10), own);
  assert.equal(readdirSync(join(orders, 'days')).filter(name => name.endsWith('.rto.gz')).length, 1);
  assert.deepEqual(readFileSync(join(orders, 'days', readdirSync(join(orders, 'days')).find(name => name.endsWith('.rto.gz'))!)), before);
  assert.equal(readArchiveStatus(orders), null, 'refusal does not publish');

  const other = emptyOrderDay(D10, 'some other importer');
  other.footprint.push({ inst: ID, t: D10, step: 0.25, bins: [[200000, 1, 2, 1, 0]], stats: null });
  assert.throws(() => mergeAggTradesDay(other, emptyOrderDay(D10, AGGTRADES_PROVENANCE)), /refus|already holds/i);
});

test('aggTrades importer is idempotent and does not read the source again for an imported day', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), orders = join(base, 'orderflow');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const first = await importAggTrades({ orderflowRoot: orders, aggTradesDir: source, days: [D10], python: PY, now: () => D10 + 30 * DAY });
  assert.equal(first.imported.length, 1);
  const pointer = readFileSync(join(orders, 'current.json'));
  const names = readdirSync(join(orders, 'days')).sort();
  const empty = join(base, 'emptyAgg'); mkdirSync(empty);
  const second = await importAggTrades({ orderflowRoot: orders, aggTradesDir: empty, days: [D10], python: PY, now: () => D10 + 30 * DAY });
  assert.equal(second.imported.length, 0);
  assert.equal(second.failed.length, 0);
  assert.equal(second.skipped.length, 1);
  assert.match(second.skipped[0]!.reason, /already imported/i);
  assert.deepEqual(readFileSync(join(orders, 'current.json')), pointer);
  assert.deepEqual(readdirSync(join(orders, 'days')).sort(), names);
  assert.equal(readOrderDay(orders, D10)!.footprint.length, 3);
});

test('aggTrades importer refuses dates outside the explicit allow-list before writing', { skip }, async t => {
  const base = scratch(t), orders = join(base, 'orderflow');
  const source = join(base, 'aggTrades');
  await assert.rejects(importAggTrades({ orderflowRoot: orders, aggTradesDir: source, days: [Date.UTC(2026, 11, 15)], python: PY, now: () => D10 + 30 * DAY }), /allow-list|allowed/i);
  await assert.rejects(importAggTrades({ orderflowRoot: orders, aggTradesDir: source, days: [Date.UTC(2026, 11, 9)], python: PY, now: () => D10 + 30 * DAY }), /allow-list|allowed/i);
  await assert.rejects(convertAggTradesDay({ aggTradesDir: source, day: D11, python: PY }), /missing|does not exist|ENOENT/i);
  assert.equal(existsSync(orders), false);
});

test('aggTrades dry run reports counts and size without writing anything', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const before = readdirSync(source);
  const report = await dryRunAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  assert.equal(report.trades, 7);
  assert.equal(report.footprintMinutes, 3);
  assert.equal(report.footprintBins, 7);
  assert.equal(report.footprintStep, 0.25);
  assert.equal(report.flowMinutes, 3);
  assert.equal(report.prints, 3);
  assert.equal(report.coverageRows, 1);
  assert.ok(report.inputBytes > 0);
  assert.ok(report.deliveryBytes > 0);
  assert.ok(report.deliveryFiles > 0);
  assert.deepEqual(readdirSync(source), before);
  assert.equal(existsSync(join(base, 'orderflow')), false);
});

test('CLI --import-aggtrades dry-run writes nothing and normal import publishes the day', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), repo = join(base, 'repo');
  mkdirSync(repo);
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const cli = cliCommand();
  const env = { ...process.env, RTB_FLOW_AGGTRADES_DIR: source, RTB_CRYPTOHFT_PYTHON: PY,
    RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'orderflow'), RTB_ARCHIVE_DIR: join(base, 'heatmap'), RTB_LOG_DIR: join(base, 'logs') };
  const dry = spawnSync(process.execPath, [...cli.prefix, cli.path, 'archive', repo, '--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10', '--dry-run'], { encoding: 'utf8', env });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /trades=7/);
  assert.match(dry.stdout, /footprintStep=0.25/);
  assert.equal(existsSync(join(base, 'orderflow')), false);
  assert.equal(existsSync(join(base, 'logs')), false);
  const run = spawnSync(process.execPath, [...cli.prefix, cli.path, 'archive', repo, '--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10'], { encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Order-flow archive/);
  assert.equal(readOrderDay(join(base, 'orderflow'), D10)!.footprint.length, 3);
  assert.ok(existsSync(join(base, 'logs')));
  assert.ok(pythonOk);
});

test('aggTrades CLI lowers the Node process to below-normal priority like CryptoHFT', () => {
  const source = readFileSync('scripts/rtb/archive/cli.mts', 'utf8');
  const crypto = source.indexOf('if (crypto) {'), agg = source.indexOf('} else if (aggtrades) {');
  const aggEnd = source.indexOf('setReadOnlyRoots(readOnlyRoots);', agg);
  assert.ok(crypto > 0 && agg > crypto && aggEnd > agg);
  assert.match(source.slice(crypto, agg), /lowerCurrentProcessPriority\(python\)/);
  assert.match(source.slice(agg, aggEnd), /lowerCurrentProcessPriority\(python\)/);
});

test('rtb.env.example documents RTB_FLOW_AGGTRADES_DIR without private paths', () => {
  const example = readFileSync('rtb.env.example', 'utf8');
  assert.ok(example.includes('RTB_FLOW_AGGTRADES_DIR='));
  assert.ok(!/D:[\\/]RTB-Flow/i.test(example), 'no private source path is committed');
});

test('aggTrades requires trades at both UTC day edges', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades');
  writeParquet(source, '2026-12-10', SAMPLE.filter(row => row.id !== 7));
  writeNextDay(source, '2026-12-10', 7);
  await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 }), /does not cover the end of the UTC day/i);
  writeParquet(source, '2026-12-10', [
    { id: 1, price: 50000, qty: 0.1, t: D10 + 61_000, maker: false },
    { id: 2, price: 50000, qty: 0.1, t: D10 + DAY - 1_000, maker: false },
  ]);
  writeNextDay(source, '2026-12-10', 3);
  await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 }), /does not cover the start of the UTC day/i);
});

test('aggTrades footprint grid matches the Terminal footprint recorder grid', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades');
  const rows = [
    { id: 1, price: 90000.0, qty: 0.1, t: D10 + 1_000, maker: false },
    { id: 2, price: 90000.5, qty: 0.1, t: D10 + DAY - 1_000, maker: true },
  ];
  writeDayWithNext(source, '2026-12-10', rows);
  const recorded: FootprintMinuteRow[] = [];
  const store = { load: () => [], save: (items: FootprintMinuteRow[]) => { recorded.push(...items); }, close: () => {} };
  const clock = D10 + DAY + 1_000;
  const terminal = new FootprintRecorder(store, () => clock);
  const accepted = terminal.ingest([{ instrumentId: ID, tradeId: `${ID}:1`, side: 'buy', price: rows[0]!.price, amount: rows[0]!.qty,
    notionalUsd: rows[0]!.price * rows[0]!.qty, sourceTimestamp: rows[0]!.t, receivedAt: rows[0]!.t }]);
  assert.equal(accepted, 1);
  terminal.flush(true);
  assert.ok(recorded.length > 0);
  const converted = await convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  assert.equal(converted.footprintStep, recorded[0]!.step);
  assert.equal(converted.footprintStep, 0.5);
  assert.equal(converted.day.footprint[0]!.step, recorded[0]!.step);
  const dry = await dryRunAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  assert.equal(dry.footprintStep, recorded[0]!.step);
});

test('aggTrades preserves other instruments records and adds the rebuilt Binance perpetual instrument', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), orders = join(base, 'orderflow');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const existing = emptyOrderDay(D10, 'CryptoHFT via RTB Flow Data (liquidations)');
  existing.footprint.push({ inst: 'bybit:BTCUSDT', t: D10, step: 0.25, bins: [[200000, 7, 8, 1, 0]], stats: null });
  existing.flow.push({ inst: 'bybit:BTCUSDT', t: D10, seconds: Buffer.alloc(720).toString('base64') });
  existing.prints.push({ id: 'bybit:BTCUSDT', t: D10 + 2_000, side: 'sell', price: 50000, usd: 30_000 });
  existing.coverage.push({ inst: 'bybit:BTCUSDT', metric: 'trades', kind: 'live', from: D10, to: D10 + DAY });
  existing.liquidations.push({ id: 'bybit:BTCUSDT', t: D10 + 80_000, side: 'short', price: 50000, usd: 500, reported: 50000, kind: 'fill' });
  writeOrderDay(orders, existing);
  publishOrderflow(orders);
  const result = await importAggTrades({ orderflowRoot: orders, aggTradesDir: source, days: [D10], python: PY, now: () => D10 + 30 * DAY });
  assert.equal(result.failed.length, 0, result.failed.map(f => f.reason).join('; '));
  assert.equal(result.imported.length, 1);
  const merged = readOrderDay(orders, D10)!;
  assert.equal(merged.footprint.length, existing.footprint.length + 3);
  assert.deepEqual(merged.footprint.filter(row => row.inst === 'bybit:BTCUSDT'), existing.footprint);
  assert.deepEqual(merged.flow.filter(row => row.inst === 'bybit:BTCUSDT'), existing.flow);
  assert.deepEqual(merged.prints.filter(row => row.id === 'bybit:BTCUSDT'), existing.prints);
  assert.deepEqual(merged.coverage.filter(row => row.inst === 'bybit:BTCUSDT'), existing.coverage);
  assert.deepEqual(merged.liquidations, existing.liquidations);
  assert.ok(merged.footprint.some(row => row.inst === ID));
});

test('aggTrades refuses only when Binance perpetual itself already has imported-kind records', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), orders = join(base, 'orderflow');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  for (const mutate of [
    (day: OrderflowDay) => day.footprint.push({ inst: ID, t: D10, step: 0.25, bins: [[200000, 1, 0, 1, 0]], stats: null }),
    (day: OrderflowDay) => day.flow.push({ inst: ID, t: D10, seconds: Buffer.alloc(720).toString('base64') }),
    (day: OrderflowDay) => day.prints.push({ id: ID, t: D10 + 1_000, side: 'buy', price: 50000, usd: 30_000 }),
    (day: OrderflowDay) => day.coverage.push({ inst: ID, metric: 'trades', kind: 'live', from: D10, to: D10 + DAY }),
  ]) {
    const existing = emptyOrderDay(D10, 'another source');
    mutate(existing);
    const before = encodeOrderDay(existing);
    const clone = emptyOrderDay(D10, 'another source');
    clone.footprint = [...existing.footprint]; clone.flow = [...existing.flow]; clone.prints = [...existing.prints]; clone.coverage = [...existing.coverage];
    assert.throws(() => mergeAggTradesDay(existing, emptyOrderDay(D10, AGGTRADES_PROVENANCE)), /already holds|refuses/i);
    assert.ok(before.length > 0 && encodeOrderDay(clone).equals(before));
  }
});

test('aggTrades refuses a day whose next partition is missing even when the last trade is inside the last minute', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades');
  writeParquet(source, '2026-12-10', [
    { id: 1, price: 50000, qty: 0.1, t: D10 + 1_000, maker: false },
    { id: 2, price: 50001, qty: 0.1, t: D10 + DAY - 30_000, maker: false },
  ]);
  await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 }),
    /next.*partition|next day|cannot prove the end/i);
});

test('aggTrades rejects an invalid is_buyer_maker value or null before conversion', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades');
  const script = (makerArray: string) => [
    'import sys, json',
    'import pyarrow as pa, pyarrow.parquet as pq',
    'rows = json.loads(sys.stdin.read())',
    'table = pa.table({',
    " 'agg_trade_id': pa.array([r['id'] for r in rows], type=pa.int64()),",
    " 'price': pa.array([r['price'] for r in rows], type=pa.float64()),",
    " 'quantity': pa.array([r['qty'] for r in rows], type=pa.float64()),",
    " 'timestamp': pa.array([r['t'] for r in rows], type=pa.int64()),",
    ` 'is_buyer_maker': pa.array(${makerArray}),`,
    '})',
    'pq.write_table(table, sys.argv[1])',
  ].join('\n');
  const rows = [
    { id: 1, price: 50000, qty: 0.1, t: D10 + 1_000 },
    { id: 2, price: 50001, qty: 0.1, t: D10 + DAY - 1_000 },
  ];
  const write = (path: string, maker: string, makers: string): void => {
    mkdirSync(path, { recursive: true });
    const out = spawnSync(PY, ['-I', '-c', script(makers), join(path, '2026-12-10.parquet')], { input: JSON.stringify(rows), encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    writeNextDay(path, '2026-12-10', 3);
  };
  const bad = join(base, 'bad'), nil = join(base, 'nil');
  write(bad, '', '[256, 0]');
  write(nil, '', 'pa.array([True, None], type=pa.bool_())');
  for (const dir of [bad, nil]) {
    await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: dir, day: D10 }),
      /is_buyer_maker|maker|null|invalid/i);
  }
});

test('aggTrades rejects aggregate id gaps and writes nothing', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), orders = join(base, 'orderflow');
  writeParquet(source, '2026-12-10', [
    { id: 1, price: 50000, qty: 0.1, t: D10 + 1_000, maker: false },
    { id: 3, price: 50001, qty: 0.1, t: D10 + DAY - 1_000, maker: true },
  ]);
  writeNextDay(source, '2026-12-10', 4);
  await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 }),
    /aggregate ids are not contiguous in 2026-12-10: expected 2 after 1, got 3/i);
  const result = await importAggTrades({ orderflowRoot: orders, aggTradesDir: source, days: [D10], python: PY, now: () => D10 + 30 * DAY });
  assert.equal(result.imported.length, 0);
  assert.equal(result.failed.length, 1);
  assert.match(result.failed[0]!.reason, /aggregate ids are not contiguous/i);
  assert.equal(readArchiveStatus(orders), null);
  assert.equal(existsSync(join(orders, 'days')), false);
});

test('aggTrades rejects aggregate id gaps against neighbouring day files', { skip }, async t => {
  const base = scratch(t), previous = join(base, 'previous'), next = join(base, 'next');
  const row = (id: number, t: number) => ({ id, price: 50000, qty: 0.1, t, maker: false });
  writeParquet(previous, '2026-12-09', [row(100, Date.UTC(2026, 11, 9) + DAY - 1_000)]);
  writeParquet(previous, '2026-12-10', [row(1, D10 + 1_000), row(2, D10 + DAY - 1_000)]);
  writeParquet(previous, '2026-12-11', [row(3, D11 + 1_000)]);
  await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: previous, day: D10 }),
    /not contiguous with the previous day for 2026-12-10: previous day ends at 100, day starts at 1/i);
  writeParquet(next, '2026-12-10', [row(1, D10 + 1_000), row(2, D10 + DAY - 1_000)]);
  writeParquet(next, '2026-12-11', [row(5, D11 + 1_000)]);
  await assert.rejects(convertAggTradesDay({ python: PY, aggTradesDir: next, day: D10 }),
    /not contiguous with the next day for 2026-12-10: day ends at 2, next day starts at 5/i);
});

test('aggTrades reports a clear error and non-zero exit when Python cannot start', async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), repo = join(base, 'repo');
  mkdirSync(source, { recursive: true }); mkdirSync(repo);
  writeFileSync(join(source, '2026-12-10.parquet'), '');
  writeFileSync(join(source, '2026-12-11.parquet'), '');
  const missingPython = join(base, 'no-such-python.exe');
  await assert.rejects(convertAggTradesDay({ python: missingPython, aggTradesDir: source, day: D10 }),
    /Could not start aggTrades Python reader/i);
  const cli = cliCommand();
  const env = { ...process.env, RTB_FLOW_AGGTRADES_DIR: source, RTB_CRYPTOHFT_PYTHON: missingPython,
    RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'orderflow'), RTB_ARCHIVE_DIR: join(base, 'heatmap'), RTB_LOG_DIR: join(base, 'logs'),
    RTB_ARCHIVE_MAX_DAYS: '', RTB_DATA_DIR: '', HISTORY_DB: '', RTB_FLOW_LIQUIDATIONS_DIR: '', RTB_CRYPTOHFT_L2_ROOT: '', RTB_FLOW_DEPTH_DB: '' };
  const result = spawnSync(process.execPath, [...cli.prefix, cli.path, 'archive', repo, '--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10'], { encoding: 'utf8', env });
  assert.notEqual(result.status, 0, 'CLI exits non-zero on Python spawn failure');
  assert.match(result.stderr, /Could not start aggTrades Python reader/i);
  assert.match(result.stderr, /2026-12-10/);
  assert.equal(existsSync(join(base, 'orderflow', 'current.json')), false);
});

test('published aggTrades day is verified against the imported input', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), orders = join(base, 'orderflow');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const result = await importAggTrades({ orderflowRoot: orders, aggTradesDir: source, days: [D10], python: PY, now: () => D10 + 30 * DAY });
  assert.equal(result.failed.length, 0);
  const merged = readOrderDay(orders, D10)!;
  const directories: string[] = [];
  writeOrderflowFiles(merged, relative => { directories.push(relative); });
  const expected: ExpectedPublication = { day: D10, date: '2026-12-10',
    hash: createHash('sha256').update(encodeOrderDay(merged)).digest('hex'), merged, files: directories };
  const published = readArchiveStatus(orders)!;
  assert.doesNotThrow(() => verifyAggTradesPublication(orders, published, [expected]));
  assert.throws(() => verifyAggTradesPublication(orders, published, [{ ...expected, hash: '0'.repeat(64) }]), /does not select the new input|verification failed/i);
  assert.throws(() => verifyAggTradesPublication(orders, published, [{ ...expected, files: [...expected.files, 'btc/cbig/not-there.bin'] }]), /served asset missing/i);
});

test('fidelity comparison totals buy and sell USD, rows and minutes for each source', () => {
  const aggTrades = emptyOrderDay(D10, AGGTRADES_PROVENANCE);
  aggTrades.footprint.push({ inst: ID, t: D10, step: 0.25, bins: [[100, 10, 20, 1, 2], [101, 5, 0, 1, 0]], stats: null });
  aggTrades.footprint.push({ inst: ID, t: D10 + M, step: 0.25, bins: [[100, 7, 3, 1, 1]], stats: null });
  aggTrades.footprint.push({ inst: 'bybit:BTCUSDT', t: D10, step: 0.25, bins: [[100, 999, 999, 1, 1]], stats: null });
  const terminal = emptyOrderDay(D10, TERMINAL_ORDERFLOW_PROVENANCE);
  terminal.footprint.push({ inst: ID, t: D10, step: 0.25, bins: [[100, 12, 18, 1, 2], [101, 5, 0, 1, 0]], stats: null });
  terminal.footprint.push({ inst: ID, t: D10 + M, step: 0.25, bins: [[100, 7, 3, 1, 1]], stats: null });
  const fidelity = compareFootprintDays(aggTrades, terminal, ID);
  assert.deepEqual([fidelity.aggTrades.buyUsd, fidelity.aggTrades.sellUsd], [22, 23]);
  assert.deepEqual([fidelity.terminal.buyUsd, fidelity.terminal.sellUsd], [24, 21]);
  assert.deepEqual([fidelity.aggTrades.footprintRows, fidelity.aggTrades.priceRows, fidelity.aggTrades.minutes], [2, 3, 2]);
  assert.deepEqual([fidelity.terminal.footprintRows, fidelity.terminal.priceRows, fidelity.terminal.minutes], [2, 3, 2]);
  assert.equal(fidelity.aggTrades.step, 0.25);
  assert.deepEqual([fidelity.difference.buyUsd, fidelity.difference.sellUsd], [-2, 2]);
  assert.equal(fidelity.date, '2026-12-10');
});

test('fidelity comparison restricts to common minutes and reports partial boundary minutes apart', () => {
  const minutes = Array.from({ length: 11 }, (_, i) => D10 + i * M);
  const aggTrades = emptyOrderDay(D10, AGGTRADES_PROVENANCE);
  const terminal = emptyOrderDay(D10, TERMINAL_ORDERFLOW_PROVENANCE);
  const push = (day: OrderflowDay, t: number, buy: number, sell: number, priceRows: number): void => {
    const bins: FootprintMinuteRow['bins'] = Array.from({ length: priceRows }, (_, i): FootprintMinuteRow['bins'][number] =>
      i === 0 ? [100 + i, buy, sell, 1, 1] : [100 + i, 0, 0, 0, 0]);
    day.footprint.push({ inst: ID, t, step: 0.25, bins, stats: null });
  };
  // aggTrades records m0..m10; Terminal records only m2..m9 (part of the day).
  push(aggTrades, minutes[0]!, 7, 0, 1);
  push(aggTrades, minutes[1]!, 8, 0, 1);
  push(aggTrades, minutes[2]!, 1000, 0, 1);
  push(terminal, minutes[2]!, 50, 60, 1);
  push(aggTrades, minutes[3]!, 100, 100, 2);
  push(terminal, minutes[3]!, 100, 100, 3);
  push(aggTrades, minutes[4]!, 100, 100, 1);
  push(terminal, minutes[4]!, 99.98, 100.02, 1);
  push(aggTrades, minutes[5]!, 100, 100, 1);
  push(terminal, minutes[5]!, 100.05, 99.95, 1);
  push(aggTrades, minutes[6]!, 200, 100, 1);
  push(terminal, minutes[6]!, 200.4, 100, 1);
  push(aggTrades, minutes[7]!, 100, 300, 1);
  push(terminal, minutes[7]!, 100, 299.4, 1);
  push(aggTrades, minutes[8]!, 500, 500, 1);
  push(terminal, minutes[8]!, 400, 600, 1);
  push(aggTrades, minutes[9]!, 1, 1, 1);
  push(terminal, minutes[9]!, 11, 12, 1);
  push(aggTrades, minutes[10]!, 0, 9, 1);

  const fidelity = compareFootprintDays(aggTrades, terminal, ID);
  const cmp = fidelity.comparison;
  assert.equal(cmp.commonMinutes, 8, 'common intersection is m2..m9');
  assert.equal(cmp.minutes, 6, 'compared minutes are m3..m8 (boundaries excluded)');
  assert.deepEqual(cmp.excludedBoundaryMinutes, [minutes[2], minutes[9]]);
  assert.deepEqual(cmp.boundaryMinutes, {
    aggTrades: {
      first: { t: minutes[0], time: '2026-12-10T00:00:00.000Z', buyUsd: 7, sellUsd: 0, priceRows: 1 },
      last: { t: minutes[10], time: '2026-12-10T00:10:00.000Z', buyUsd: 0, sellUsd: 9, priceRows: 1 },
    },
    terminal: {
      first: { t: minutes[2], time: '2026-12-10T00:02:00.000Z', buyUsd: 50, sellUsd: 60, priceRows: 1 },
      last: { t: minutes[9], time: '2026-12-10T00:09:00.000Z', buyUsd: 11, sellUsd: 12, priceRows: 1 },
    },
  });
  assert.equal(cmp.buyUsd.aggTrades, 1100);
  near(cmp.buyUsd.terminal, 1000.43, 1e-9);
  assert.ok(Math.abs(cmp.buyUsd.relativeDifference - 99.57 / 1100) < 1e-12);
  assert.equal(cmp.sellUsd.aggTrades, 1200);
  near(cmp.sellUsd.terminal, 1299.37, 1e-9);
  assert.ok(Math.abs(cmp.sellUsd.relativeDifference - 99.37 / 1299.37) < 1e-12);
  assert.deepEqual(cmp.priceRows, { aggTrades: 7, terminal: 8 });
  assert.equal(cmp.matchedShare, 3 / 6);
  assert.equal(cmp.buyMatchedShare, 4 / 6);
  assert.equal(cmp.sellMatchedShare, 4 / 6);
  assert.deepEqual(cmp.worstMinutes.map(item => item.t), [minutes[8], minutes[7], minutes[6], minutes[5], minutes[4]]);
  assert.deepEqual(cmp.worstMinutes[0], {
    t: minutes[8], time: '2026-12-10T00:08:00.000Z',
    aggTrades: { buyUsd: 500, sellUsd: 500 }, terminal: { buyUsd: 400, sellUsd: 600 },
    buyRelativeDifference: 0.2, sellRelativeDifference: 100 / 600, relativeDifference: 0.2,
  });
  assert.ok(cmp.worstMinutes.some(item => item.t === minutes[6] && item.buyRelativeDifference > 0.001 && item.sellRelativeDifference === 0));
  assert.ok(cmp.worstMinutes.some(item => item.t === minutes[7] && item.buyRelativeDifference === 0 && item.sellRelativeDifference > 0.001));
});

test('fidelity comparison reads aggTrades and a Terminal archive day without writing', { skip }, async t => {
  const base = scratch(t), source = join(base, 'aggTrades'), archive = join(base, 'archive');
  writeDayWithNext(source, '2026-12-10', SAMPLE);
  const converted = await convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  writeOrderDay(archive, converted.day);
  publishOrderflow(archive);
  const before = readdirSync(source).sort();
  const fidelity = await compareAggTradesDayToArchive({ python: PY, aggTradesDir: source, day: D10, terminalArchiveRoot: archive });
  assert.equal(fidelity.aggTrades.buyUsd, fidelity.terminal.buyUsd);
  assert.equal(fidelity.aggTrades.sellUsd, fidelity.terminal.sellUsd);
  assert.equal(fidelity.aggTrades.footprintRows, fidelity.terminal.footprintRows);
  assert.equal(fidelity.aggTrades.minutes, fidelity.terminal.minutes);
  assert.deepEqual(readdirSync(source).sort(), before);
});

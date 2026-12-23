import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArchiveStatus } from '../src/rtb/archive/location.mts';
import {
  AGGTRADES_ALLOWED_DAYS, AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE,
  convertAggTradesDay, dryRunAggTradesDay, importAggTrades, mergeAggTradesDay,
} from '../src/rtb/archive/aggtrades-import.mts';
import { emptyOrderDay, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { sectionSourceLabel } from '../src/rtb/server/archive-reader.mts';

const PY = process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python';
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

function flowSecond(seconds: string, second: number): { buy: number; sell: number; px: number } {
  const bytes = Buffer.from(seconds, 'base64');
  assert.equal(bytes.length, 720);
  return { buy: bytes.readFloatLE(second * 4), sell: bytes.readFloatLE(240 + second * 4), px: bytes.readFloatLE(480 + second * 4) };
}

const near = (actual: number, expected: number, slack = 0.05): void => { assert.ok(Math.abs(actual - expected) <= slack, `${actual} vs ${expected}`); };

test('aggTrades day converts to Terminal footprint, statistics, flow seconds and prints', { skip }, async t => {
  const root = scratch(t), source = join(root, 'aggTrades');
  writeParquet(source, '2026-12-10', SAMPLE);
  assert.deepEqual([...AGGTRADES_ALLOWED_DAYS], [10, 11, 12, 13, 14].map(d => Date.UTC(2026, 11, d)));
  const converted = await convertAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  assert.equal(converted.trades, 6);
  const day = converted.day;
  assert.equal(day.day, D10);
  assert.equal(day.provenance, AGGTRADES_PROVENANCE);
  assert.equal(AGGTRADES_PROVENANCE, 'RTB Flow Data aggTrades (Binance perp only)');

  assert.equal(day.footprint.length, 2);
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

  assert.equal(day.flow.length, 2);
  assert.deepEqual(day.flow.map(r => [r.inst, r.t]), [[ID, D10], [ID, D10 + M]]);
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
  writeParquet(source, '2026-12-10', SAMPLE);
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
  assert.equal(merged.footprint.length, 2);
  assert.equal(merged.flow.length, 2);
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
  writeParquet(source, '2026-12-10', SAMPLE);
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
  assert.equal(readOrderDay(orders, D10)!.footprint.length, 2);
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
  writeParquet(source, '2026-12-10', SAMPLE);
  const before = readdirSync(source);
  const report = await dryRunAggTradesDay({ python: PY, aggTradesDir: source, day: D10 });
  assert.equal(report.trades, 6);
  assert.equal(report.footprintMinutes, 2);
  assert.equal(report.footprintBins, 6);
  assert.equal(report.flowMinutes, 2);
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
  writeParquet(source, '2026-12-10', SAMPLE);
  const cli = fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url));
  const env = { ...process.env, RTB_FLOW_AGGTRADES_DIR: source, RTB_CRYPTOHFT_PYTHON: PY,
    RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'orderflow'), RTB_ARCHIVE_DIR: join(base, 'heatmap'), RTB_LOG_DIR: join(base, 'logs') };
  const dry = spawnSync(process.execPath, [cli, 'archive', repo, '--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10', '--dry-run'], { encoding: 'utf8', env });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /trades=6/);
  assert.equal(existsSync(join(base, 'orderflow')), false);
  assert.equal(existsSync(join(base, 'logs')), false);
  const run = spawnSync(process.execPath, [cli, 'archive', repo, '--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10'], { encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Order-flow archive/);
  assert.equal(readOrderDay(join(base, 'orderflow'), D10)!.footprint.length, 2);
  assert.ok(existsSync(join(base, 'logs')));
  assert.ok(pythonOk);
});

test('rtb.env.example documents RTB_FLOW_AGGTRADES_DIR without private paths', () => {
  const example = readFileSync('rtb.env.example', 'utf8');
  assert.ok(example.includes('RTB_FLOW_AGGTRADES_DIR='));
  assert.ok(!/D:[\\/]RTB-Flow/i.test(example), 'no private source path is committed');
});

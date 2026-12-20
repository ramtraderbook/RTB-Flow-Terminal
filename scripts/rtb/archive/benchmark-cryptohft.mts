import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { endianness, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liquidationsIn, readChartFile } from '../../../src/app/archive/chart-files.ts';
import { decodeTile, TILE_LEVELS, type TileColumn } from '../../../src/app/archive/tiles.ts';
import { buildTiles, DAY_MS, PACK_SPAN, type DepthSource } from '../../../src/rtb/archive/build-tiles.mts';
import { decodeDay } from '../../../src/rtb/archive/daily-input.mts';
import { writeDaily } from '../../../src/rtb/archive/publish.mts';
import {
  RAW_L2_BOOK, RAW_L2_LIQUIDATIONS_PROVENANCE, RAW_L2_PROVENANCE, RawL2Reconstructor,
  buildLiquidationDay, type DeclaredGap, type RawLiquidationRow,
} from '../../../src/rtb/archive/raw-l2-source.mts';
import { decodeOrderDay } from '../../../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../../../src/rtb/orderflow/publish.mts';
import type { Column } from '../../../src/shared/recorder.ts';

const THIS_FILE = fileURLToPath(import.meta.url);
const M = 60_000, DAY_MINUTES = 1440, EXPECTED_SAMPLES = DAY_MINUTES * 12;
const DECODER_BOUND = 0.005, MIN_RAW_TOTAL_SHARE = 0.95, MAX_TOUCH_BIN_DISTANCE = 100;

const PY_SCRIPT = String.raw`
import sys, os, glob, struct, json, time, ctypes
from ctypes import wintypes

START = time.perf_counter()

def set_low_priority():
    try:
        if os.name == 'nt':
            k32 = ctypes.WinDLL('kernel32', use_last_error=True)
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            k32.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            k32.SetPriorityClass(k32.GetCurrentProcess(), 0x00004000)
        else:
            os.nice(10)
    except Exception:
        pass

set_low_priority()
import pyarrow.parquet as pq

LIST_COLS = ('bid_prices', 'bid_qtys', 'ask_prices', 'ask_qtys')

def peak_rss():
    try:
        class PMC(ctypes.Structure):
            _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD),
                ('PeakWorkingSetSize', ctypes.c_size_t), ('WorkingSetSize', ctypes.c_size_t),
                ('QuotaPeakPagedPoolUsage', ctypes.c_size_t), ('QuotaPagedPoolUsage', ctypes.c_size_t),
                ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t), ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                ('PagefileUsage', ctypes.c_size_t), ('PeakPagefileUsage', ctypes.c_size_t)]
        pmc = PMC()
        pmc.cb = ctypes.sizeof(PMC)
        psapi = ctypes.WinDLL('psapi', use_last_error=True)
        k32 = ctypes.WinDLL('kernel32', use_last_error=True)
        k32.GetCurrentProcess.restype = wintypes.HANDLE
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PMC), wintypes.DWORD]
        psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
        if psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), ctypes.sizeof(PMC)):
            return int(pmc.PeakWorkingSetSize)
    except Exception:
        pass
    return 0

def read_columns(path, names):
    tbl = pq.read_table(path, columns=names, use_threads=True)
    out = []
    for name in names:
        col = tbl.column(name)
        if hasattr(col, 'combine_chunks'):
            col = col.combine_chunks()
        if name in LIST_COLS:
            out.append((col.offsets.to_numpy(zero_copy_only=False), col.values.to_numpy(zero_copy_only=False)))
        else:
            out.append(col.to_numpy(zero_copy_only=False))
    return out, os.path.getsize(path)

def diff_events(root, day, stats):
    paths = sorted(glob.glob(os.path.join(root, 'diff', day, '*.parquet')))
    if not paths:
        raise RuntimeError('No diff parquet shards for day ' + day)
    prev = None
    names = ['timestamp', 'U', 'u', 'pu', 'bid_prices', 'bid_qtys', 'ask_prices', 'ask_qtys']
    for path in paths:
        data, size = read_columns(path, names)
        stats['diff_source_bytes'] += size
        ts, U, u, pu, bp, bq, ap, aq = data
        bo, bv = bp; bqo, bqv = bq; ao, av = ap; aqo, aqv = aq
        for i in range(len(ts)):
            key = (int(ts[i]), int(u[i]), int(pu[i]))
            if prev is not None and key < prev:
                raise RuntimeError('Diff shards are not time/sequence ordered at ' + path)
            prev = key
            stats['diff_rows'] += 1
            yield (int(ts[i]), int(U[i]), int(u[i]), int(pu[i]),
                   bv[int(bo[i]):int(bo[i + 1])], bqv[int(bqo[i]):int(bqo[i + 1])],
                   av[int(ao[i]):int(ao[i + 1])], aqv[int(aqo[i]):int(aqo[i + 1])])

def checkpoint_events(root, day, stats):
    paths = sorted(glob.glob(os.path.join(root, 'checkpoint', day, '*.parquet')))
    if not paths:
        raise RuntimeError('No checkpoint parquet shards for day ' + day)
    prev = None
    names = ['timestamp', 'last_u', 'bid_prices', 'bid_qtys', 'ask_prices', 'ask_qtys']
    for path in paths:
        data, size = read_columns(path, names)
        stats['checkpoint_source_bytes'] += size
        ts, last_u, bp, bq, ap, aq = data
        bo, bv = bp; bqo, bqv = bq; ao, av = ap; aqo, aqv = aq
        for i in range(len(ts)):
            key = (int(ts[i]), int(last_u[i]))
            if prev is not None and key < prev:
                raise RuntimeError('Checkpoint shards are not time/sequence ordered at ' + path)
            prev = key
            stats['checkpoint_rows'] += 1
            yield (int(ts[i]), int(last_u[i]),
                   bv[int(bo[i]):int(bo[i + 1])], bqv[int(bqo[i]):int(bqo[i + 1])],
                   av[int(ao[i]):int(ao[i + 1])], aqv[int(aqo[i]):int(aqo[i + 1])])

def write_depth_stream(out, root, day, stats):
    dg = diff_events(root, day, stats)
    cg = checkpoint_events(root, day, stats)
    dnext = next(dg, None)
    cnext = next(cg, None)
    out.write(b'RL2B\x01')
    while dnext is not None or cnext is not None:
        if cnext is not None and (dnext is None or cnext[0] <= dnext[0]):
            t, lastU, bp, bq, ap, aq = cnext
            nb = len(bp); na = len(ap)
            out.write(struct.pack('<BqqII', 0x43, t, lastU, nb, na))
            for arr in (bp, bq, ap, aq):
                if arr.size:
                    out.write(arr.astype('<f8', copy=False).tobytes())
            cnext = next(cg, None)
        else:
            t, U, u, pu, bp, bq, ap, aq = dnext
            nb = len(bp); na = len(ap)
            out.write(struct.pack('<BqqqqII', 0x44, t, U, u, pu, nb, na))
            for arr in (bp, bq, ap, aq):
                if arr.size:
                    out.write(arr.astype('<f8', copy=False).tobytes())
            dnext = next(dg, None)

def send_depth_stats(out, stats):
    stats['peak_rss_bytes'] = peak_rss()
    stats['cpu_ms'] = round(time.process_time() * 1000.0, 1)
    stats['elapsed_ms'] = round((time.perf_counter() - START) * 1000.0, 1)
    payload = json.dumps(stats).encode('utf-8')
    out.write(struct.pack('<BI', 0x53, len(payload)))
    out.write(payload)
    out.flush()

def main():
    mode = sys.argv[1]
    out = sys.stdout.buffer
    if mode == 'depth':
        day = sys.argv[2]
        root = sys.argv[3]
        stats = {'diff_rows': 0, 'checkpoint_rows': 0, 'diff_source_bytes': 0, 'checkpoint_source_bytes': 0}
        write_depth_stream(out, root, day, stats)
        send_depth_stats(out, stats)
    elif mode == 'liquidations':
        path = sys.argv[2]
        started = time.perf_counter()
        tbl = pq.read_table(path, columns=['timestamp', 'price', 'quantity', 'side'], use_threads=True)
        ts = tbl.column('timestamp').combine_chunks().to_numpy(zero_copy_only=False)
        pr = tbl.column('price').combine_chunks().to_numpy(zero_copy_only=False)
        qt = tbl.column('quantity').combine_chunks().to_numpy(zero_copy_only=False)
        sd = tbl.column('side').combine_chunks().to_pylist()
        rows = [[int(ts[i]), float(pr[i]), float(qt[i]), str(sd[i])] for i in range(len(ts))]
        stats = {'rows': len(rows), 'source_bytes': os.path.getsize(path),
                 'peak_rss_bytes': peak_rss(), 'cpu_ms': round(time.process_time() * 1000.0, 1),
                 'elapsed_ms': round((time.perf_counter() - started) * 1000.0, 1)}
        sys.stdout.write(json.dumps({'rows': rows, 'stats': stats}))
        sys.stdout.flush()
    else:
        raise RuntimeError('Unknown mode: ' + str(mode))

main()
`;

interface Options {
  day: string; dayMs: number; python: string; l2Root: string; liquidationsDir: string; benchRoot: string;
}

function recordOf(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object');
  return value as Record<string, unknown>;
}
function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid numeric field: ${key}`);
  return value;
}
function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') throw new Error(`Invalid string field: ${key}`);
  return value;
}

function parseOptions(args: readonly string[]): Options {
  let day = '', python = '', l2Root = '', liquidationsDir = '', benchRoot = '';
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--worker') { i++; continue; }
    const value = args[++i];
    if (value === undefined) throw new Error(`Missing value for ${arg}`);
    if (arg === '--day') day = value;
    else if (arg === '--python') python = value;
    else if (arg === '--l2-root') l2Root = value;
    else if (arg === '--liquidations-dir') liquidationsDir = value;
    else if (arg === '--bench-root') benchRoot = value;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Missing or invalid --day YYYY-MM-DD');
  const dayMs = Date.parse(day);
  if (!Number.isFinite(dayMs) || new Date(dayMs).toISOString().slice(0, 10) !== day || dayMs + DAY_MS > Date.now()) throw new Error('Expected a completed UTC day');
  if (!python) throw new Error('Missing --python <interpreter>');
  if (!l2Root) throw new Error('Missing --l2-root <depth_l2_raw directory>');
  if (!liquidationsDir) throw new Error('Missing --liquidations-dir <directory>');
  return { day, dayMs, python, l2Root, liquidationsDir, benchRoot: benchRoot || join(process.env.TEMP ?? tmpdir(), 'rtb-cryptohft-bench') };
}

interface DailyReport { gaps: DeclaredGap[]; bytes: number; seedSource: string | null; reason: string | null }
function readDailyReport(l2Root: string, day: string, dayMs: number): DailyReport {
  const path = join(l2Root, 'reports', day, '_done.json');
  if (!existsSync(path)) return { gaps: [], bytes: 0, seedSource: null, reason: null };
  const raw = readFileSync(path, 'utf8'), bytes = Buffer.byteLength(raw);
  const report = recordOf(JSON.parse(raw) as unknown);
  if (report.day !== day) throw new Error('Depth conversion report is for another day');
  if (!Array.isArray(report.gaps)) throw new Error('Invalid depth conversion report gaps');
  const gaps: DeclaredGap[] = [];
  for (const entry of report.gaps) {
    const gap = recordOf(entry);
    if (gap.day !== day) throw new Error('Invalid depth conversion report gap day');
    if (typeof gap.reason !== 'string' || !gap.reason) throw new Error('Invalid depth conversion report gap reason');
    if (typeof gap.start !== 'number' || !Number.isSafeInteger(gap.start)) throw new Error('Invalid depth conversion report gap start');
    const end = gap.end === null || gap.end === undefined ? dayMs + DAY_MS : gap.end;
    if (typeof end !== 'number' || !Number.isSafeInteger(end)) throw new Error('Invalid depth conversion report gap end');
    if (!(gap.start >= dayMs && gap.start <= end && end <= dayMs + DAY_MS)) throw new Error('Depth conversion report gap outside its day');
    const part = gap.seam_part;
    if (part !== undefined && part !== null && part !== 'previous_day') {
      if (part === 'audit_transition') continue;
      throw new Error('Invalid depth conversion report gap seam_part');
    }
    gaps.push({ from: gap.start, to: end });
  }
  gaps.sort((a, b) => a.from - b.from);
  const seed = typeof report.seed === 'object' && report.seed !== null ? recordOf(report.seed) : null;
  return { gaps, bytes, seedSource: typeof report.seed_source === 'string' ? report.seed_source : null,
    reason: seed && typeof seed.reason === 'string' ? seed.reason : null };
}

class ByteQueue {
  readonly #chunks: Buffer[] = [];
  #length = 0;
  get length(): number { return this.#length; }
  push(chunk: Buffer): void { if (chunk.length) { this.#chunks.push(chunk); this.#length += chunk.length; } }
  take(n: number): Buffer | null {
    if (n === 0) return Buffer.alloc(0);
    if (this.#length < n) return null;
    const first = this.#chunks[0]!;
    if (first.length === n) { this.#chunks.shift(); this.#length -= n; return first; }
    if (first.length > n) { const out = first.subarray(0, n); this.#chunks[0] = first.subarray(n); this.#length -= n; return out; }
    const out = Buffer.allocUnsafe(n);
    let at = 0;
    while (at < n) {
      const chunk = this.#chunks[0]!;
      const take = Math.min(chunk.length, n - at);
      chunk.copy(out, at, 0, take); at += take;
      if (take === chunk.length) this.#chunks.shift();
      else this.#chunks[0] = chunk.subarray(take);
    }
    this.#length -= n;
    return out;
  }
}

function floatsAt(bytes: Buffer, offset: number, count: number): Float64Array {
  if (count === 0) return new Float64Array(0);
  const start = bytes.byteOffset + offset;
  if (start % 8 === 0) return new Float64Array(bytes.buffer, start, count);
  if (endianness() !== 'LE') throw new Error('Raw L2 float decoding requires a little-endian host');
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) out[i] = bytes.readDoubleLE(offset + i * 8);
  return out;
}
const int64 = (bytes: Buffer, offset: number): number => Number(bytes.readBigInt64LE(offset));

interface DepthPythonStats { diffRows: number; checkpointRows: number; diffSourceBytes: number; checkpointSourceBytes: number; cpuMs: number; elapsedMs: number; peakRssBytes: number }
function parseDepthPythonStats(record: Record<string, unknown>): DepthPythonStats {
  return {
    diffRows: numberField(record, 'diff_rows'), checkpointRows: numberField(record, 'checkpoint_rows'),
    diffSourceBytes: numberField(record, 'diff_source_bytes'), checkpointSourceBytes: numberField(record, 'checkpoint_source_bytes'),
    cpuMs: numberField(record, 'cpu_ms'), elapsedMs: numberField(record, 'elapsed_ms'), peakRssBytes: numberField(record, 'peak_rss_bytes'),
  };
}

async function streamDepth(python: string, day: string, l2Root: string, walker: RawL2Reconstructor): Promise<DepthPythonStats> {
  const child = spawn(python, ['-I', '-', 'depth', day, l2Root], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); if (stderr.length > 8192) stderr = stderr.slice(-8192); });
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  child.stdin.end(PY_SCRIPT);
  const queue = new ByteQueue();
  let ended = false, failure: Error | null = null;
  let wake: { resolve: () => void; reject: (error: Error) => void } | null = null;
  const notify = (): void => { if (wake) { const current = wake; wake = null; current.resolve(); } };
  child.stdout.on('data', (chunk: Buffer) => { queue.push(chunk); notify(); });
  child.stdout.on('end', () => { ended = true; notify(); });
  child.stdout.on('error', (error: Error) => { failure = error; if (wake) { const current = wake; wake = null; current.reject(error); } });
  const waitMore = async (): Promise<void> => {
    if (failure) throw failure;
    if (ended) return;
    await new Promise<void>((resolve, reject) => { wake = { resolve, reject }; });
    if (failure) throw failure;
  };
  const readExact = async (n: number): Promise<Buffer> => {
    while (queue.length < n) {
      if (ended && queue.length < n) throw new Error('Raw L2 Python stream ended early');
      await waitMore();
    }
    const bytes = queue.take(n);
    if (!bytes) throw new Error('Raw L2 stream read failed');
    return bytes;
  };
  let stats: DepthPythonStats | null = null;
  try {
    const magic = await readExact(5);
    assert.deepEqual([...magic], [0x52, 0x4c, 0x32, 0x42, 0x01], 'raw L2 stream header');
    for (;;) {
      const kind = (await readExact(1))[0]!;
      if (kind === 0x53) {
        const length = (await readExact(4)).readUInt32LE(0);
        stats = parseDepthPythonStats(recordOf(JSON.parse((await readExact(length)).toString('utf8')) as unknown));
        break;
      }
      if (kind === 0x43) {
        const header = await readExact(24);
        const t = int64(header, 0), lastU = int64(header, 8), nb = header.readUInt32LE(16), na = header.readUInt32LE(20);
        const payload = await readExact((2 * nb + 2 * na) * 8);
        let at = 0;
        const bidPrices = floatsAt(payload, at, nb); at += nb * 8;
        const bidQtys = floatsAt(payload, at, nb); at += nb * 8;
        const askPrices = floatsAt(payload, at, na); at += na * 8;
        const askQtys = floatsAt(payload, at, na);
        walker.pushCheckpoint({ t, lastU, bids: { prices: bidPrices, qtys: bidQtys }, asks: { prices: askPrices, qtys: askQtys } });
        continue;
      }
      if (kind === 0x44) {
        const header = await readExact(40);
        const t = int64(header, 0), U = int64(header, 8), u = int64(header, 16), pu = int64(header, 24);
        const nb = header.readUInt32LE(32), na = header.readUInt32LE(36);
        const payload = await readExact((2 * nb + 2 * na) * 8);
        let at = 0;
        const bidPrices = floatsAt(payload, at, nb); at += nb * 8;
        const bidQtys = floatsAt(payload, at, nb); at += nb * 8;
        const askPrices = floatsAt(payload, at, na); at += na * 8;
        const askQtys = floatsAt(payload, at, na);
        walker.pushDiff({ t, U, u, pu, bids: { prices: bidPrices, qtys: bidQtys }, asks: { prices: askPrices, qtys: askQtys } });
        continue;
      }
      throw new Error(`Unexpected raw L2 stream record type ${kind}`);
    }
    const exit = await closed;
    if (exit.code !== 0) throw new Error(`Raw L2 Python reader exited ${String(exit.code)}: ${stderr}`);
    if (!stats) throw new Error('Raw L2 Python reader sent no statistics');
    return stats;
  } catch (error) {
    child.kill();
    try { await closed; } catch { /* retain the original failure */ }
    throw error;
  }
}

interface Expected { t: number; n: number; step: number; bins: Int32Array; bid: Float32Array; ask: Float32Array }
/** A direct weighted sum from the exact minutes, independent of the recorder's merge and tile writer. */
function direct(window: Column, rows: readonly { column: Column }[], step: number): Expected {
  const indexes = new Map(Array.from(window.bins, (bin, i) => [bin, i] as const));
  const bid = new Float64Array(indexes.size), ask = new Float64Array(indexes.size);
  let n = 0;
  for (const { column: c } of rows) {
    n += c.n;
    for (let i = 0; i < c.bins.length; i++) {
      const at = indexes.get(c.bins[i]!);
      if (at !== undefined) { bid[at]! += c.bid[i]! * c.n; ask[at]! += c.ask[i]! * c.n; }
    }
  }
  return { t: window.t, n, step, bins: window.bins, bid: Float32Array.from(bid, value => value / n), ask: Float32Array.from(ask, value => value / n) };
}

interface LevelBytes { level: number; bytes: number; files: number }
interface DepthResult {
  day: string; book: string; step: number; provenance: string;
  events: { diffRows: number; checkpointRows: number };
  sourceBytes: number; sourceBytesDiff: number; sourceBytesCheckpoint: number; sourceBytesReport: number;
  wallMs: number; cpuMs: number; nodeCpuMs: number; pythonCpuMs: number; pythonElapsedMs: number;
  nodePeakRssKiB: number; pythonPeakRssBytes: number;
  stageMs: { reconstruct: number; writeAndBuild: number; decodeVerify: number };
  minutes: number; missingMinutes: number; expectedSamples: number; totalSamples: number; partialMinutes: number;
  partialExamples: { t: string; n: number }[];
  bins: { total: number; max: number; min: number };
  gaps: {
    declaredGapSpans: DeclaredGap[]; sequenceGapSpans: { from: number; to: number }[];
    skippedDeclaredSamples: number; skippedSequenceSamples: number; skippedStaleSamples: number;
    skippedEmptySamples: number; skippedNoBookSamples: number;
    skippedDeclaredMinutes: number[]; skippedSequenceMinutes: number[];
    reportSeedSource: string | null; reportReason: string | null;
  };
  rawTotalShare: { min: number; median: number; max: number; maxDeviationPct: number };
  touch: { exactBid: number; exactAsk: number; total: number; maxBidBinDistance: number; maxAskBinDistance: number; worstBidMinute: string | null; worstAskMinute: string | null };
  output: {
    exactInputBytes: number; tileBytes: number; manifestBytes: number; totalBytes: number;
    packs: number; levels: LevelBytes[]; windowsCompared: number; maxRel: number; maxAbs: number;
    underDollarRows: number; maxUnderDollarAbs: number;
  };
}

async function runDepthWorker(options: Options): Promise<DepthResult> {
  const { day, dayMs, python, l2Root, benchRoot } = options;
  const report = readDailyReport(l2Root, day, dayMs);
  mkdirSync(benchRoot, { recursive: true });
  const runDir = mkdtempSync(join(benchRoot, 'run-depth-'));
  try {
    const depthRoot = join(runDir, 'heatmap');
    mkdirSync(depthRoot, { recursive: true });
    const walker = new RawL2Reconstructor({ day: dayMs, declaredGaps: report.gaps });
    const totalStart = performance.now(), totalCpuStart = process.cpuUsage();
    const py = await streamDepth(python, day, l2Root, walker);
    const columns = walker.finish();
    const reconstructDone = performance.now(), reconstructCpu = process.cpuUsage(totalCpuStart);
    assert.ok(columns.length > 0, 'No depth minutes reconstructed');

    const writeStart = performance.now(), writeCpuStart = process.cpuUsage();
    const input = writeDaily(depthRoot, dayMs, 'flow', columns);
    const source: DepthSource = {
      provenance: [RAW_L2_PROVENANCE], imported: true,
      read: (book, from, to) => book === RAW_L2_BOOK ? columns.filter(row => row.column.t >= from && row.column.t < to) : [],
    };
    const samples = new Map<string, Expected>();
    const build = buildTiles({
      columns: source, books: [RAW_L2_BOOK], from: dayMs, to: dayMs + DAY_MS, outDir: depthRoot,
      sample(path, _book, window, rows, step) { samples.set(path, direct(window, rows, step)); },
    });
    const buildDone = performance.now(), buildCpu = process.cpuUsage(writeCpuStart);

    const verifyStart = performance.now();
    const exactPath = join(depthRoot, 'days', input.name);
    const exactBytes = readFileSync(exactPath);
    assert.equal(exactBytes.byteLength, input.bytes);
    const decodedDay = decodeDay(exactBytes);
    assert.equal(decodedDay.day, dayMs);
    assert.equal(decodedDay.rows.length, columns.length);
    assert.deepEqual(decodedDay.rows[0], columns[0]);
    assert.deepEqual(decodedDay.rows.at(-1), columns.at(-1));
    const levels: LevelBytes[] = TILE_LEVELS.map(level => ({ level, bytes: 0, files: 0 }));
    let windows = 0, maxAbs = 0, maxRel = 0, underDollar = 0, maxUnderDollar = 0;
    for (const pack of build.packs) {
      const bytes = Uint8Array.from(readFileSync(pack.path));
      assert.equal(bytes.length, pack.bytes);
      const tile = decodeTile(bytes.buffer, PACK_SPAN);
      assert.ok(tile, `Existing decoder refused ${pack.path}`);
      assert.equal(tile.level, pack.level);
      assert.equal(tile.head, basename(pack.path) === 'head.bin');
      const level = levels.find(row => row.level === pack.level)!;
      level.bytes += bytes.length; level.files++;
      const want = samples.get(pack.path);
      if (!want) continue;
      const got: TileColumn | undefined = tile.books.get(RAW_L2_BOOK)?.find(column => column.t === want.t);
      if (!got) throw new Error(`Missing ${RAW_L2_BOOK} at ${want.t} in ${pack.path}`);
      assert.equal(got.n, want.n); assert.equal(got.step, want.step); assert.deepEqual(got.bins, want.bins);
      windows++;
      for (const side of ['bid', 'ask'] as const) for (let i = 0; i < want[side].length; i++) {
        const usd: number = want[side][i]!;
        const gotUsd: number = got[side][i]!;
        const abs = Math.abs(usd - gotUsd); maxAbs = Math.max(maxAbs, abs);
        if (usd < 1) { assert.equal(gotUsd, 0); if (usd > 0) underDollar++; maxUnderDollar = Math.max(maxUnderDollar, abs); }
        else { const rel = abs / usd; assert.ok(rel < DECODER_BOUND, `${RAW_L2_BOOK} ${got.t} ${side}: ${usd} -> ${gotUsd} (${rel})`); maxRel = Math.max(maxRel, rel); }
      }
    }
    assert.ok(windows > 0, 'No tile windows compared');
    const verifyDone = performance.now();

    let totalSamples = 0, totalBins = 0, maxBins = 0, minBins = Infinity, partialMinutes = 0;
    const shares: number[] = [], partialExamples: { t: string; n: number }[] = [];
    let exactBid = 0, exactAsk = 0, maxBidDistance = 0, maxAskDistance = 0, worstBidMinute: string | null = null, worstAskMinute: string | null = null;
    for (const row of columns) {
      const c = row.column;
      totalSamples += c.n; totalBins += c.bins.length; maxBins = Math.max(maxBins, c.bins.length); minBins = Math.min(minBins, c.bins.length);
      if (c.n < 12) { partialMinutes++; if (partialExamples.length < 12) partialExamples.push({ t: new Date(c.t).toISOString(), n: c.n }); }
      const diag = walker.minuteDiagnostics.get(c.t);
      if (!diag || diag.samples !== c.n) throw new Error(`Raw diagnostics do not match reconstructed minute ${new Date(c.t).toISOString()}`);
      let colBid = 0, colAsk = 0;
      for (let i = 0; i < c.bins.length; i++) { colBid += c.bid[i]!; colAsk += c.ask[i]!; }
      const rawTotal = (diag.bidSum + diag.askSum) / diag.samples;
      const share = (colBid + colAsk) / rawTotal;
      shares.push(share);
      let columnBestBidBin = NaN;
      for (let i = c.bins.length - 1; i >= 0; i--) if (c.bid[i]! > 0) { columnBestBidBin = c.bins[i]!; break; }
      let columnBestAskBin = NaN;
      for (let i = 0; i < c.bins.length; i++) if (c.ask[i]! > 0) { columnBestAskBin = c.bins[i]!; break; }
      if (!Number.isFinite(columnBestBidBin) || !Number.isFinite(columnBestAskBin)) throw new Error(`Missing touch side at ${new Date(c.t).toISOString()}`);
      if (!Number.isFinite(diag.bestBidMaxBin) || !Number.isFinite(diag.bestAskMinBin)) throw new Error(`Missing raw touch at ${new Date(c.t).toISOString()}`);
      const bidDistance = diag.bestBidMaxBin - columnBestBidBin, askDistance = columnBestAskBin - diag.bestAskMinBin;
      if (bidDistance < 0 || askDistance < 0) throw new Error(`Inner touch bin above/below raw touch at ${new Date(c.t).toISOString()}`);
      if (bidDistance === 0) exactBid++;
      if (askDistance === 0) exactAsk++;
      if (bidDistance > maxBidDistance) { maxBidDistance = bidDistance; worstBidMinute = new Date(c.t).toISOString(); }
      if (askDistance > maxAskDistance) { maxAskDistance = askDistance; worstAskMinute = new Date(c.t).toISOString(); }
    }
    shares.sort((a, b) => a - b);
    const minShare = shares[0]!, maxShare = shares.at(-1)!, medianShare = shares[Math.floor(shares.length / 2)]!;
    const maxDeviation = Math.max(Math.abs(1 - minShare), Math.abs(1 - maxShare));
    assert.ok(minShare >= MIN_RAW_TOTAL_SHARE && maxShare <= 1 / MIN_RAW_TOTAL_SHARE, `Raw book USD share out of sanity bounds: ${minShare}..${maxShare}`);
    assert.ok(maxBidDistance <= MAX_TOUCH_BIN_DISTANCE && maxAskDistance <= MAX_TOUCH_BIN_DISTANCE, `Touch bin moved too far: ${maxBidDistance}/${maxAskDistance}`);
    assert.equal(totalSamples, walker.stats.samples, 'recorder sample count must equal clean raw samples');
    assert.equal(totalSamples + walker.stats.skippedDeclared + walker.stats.skippedSequence + walker.stats.skippedStale + walker.stats.skippedEmpty + walker.stats.skippedNoBook, EXPECTED_SAMPLES);
    const totalWall = performance.now() - totalStart;
    const nodeCpu = process.cpuUsage(totalCpuStart), nodeCpuMs = (nodeCpu.user + nodeCpu.system) / 1000;
    const tileBytes = build.manifestBytes + levels.reduce((sum, level) => sum + level.bytes, 0);
    const gaps = walker.stats;
    const result: DepthResult = {
      day, book: RAW_L2_BOOK, step: columns[0]!.step, provenance: RAW_L2_PROVENANCE,
      events: { diffRows: py.diffRows, checkpointRows: py.checkpointRows },
      sourceBytes: py.diffSourceBytes + py.checkpointSourceBytes + report.bytes,
      sourceBytesDiff: py.diffSourceBytes, sourceBytesCheckpoint: py.checkpointSourceBytes, sourceBytesReport: report.bytes,
      wallMs: totalWall, cpuMs: nodeCpuMs + py.cpuMs, nodeCpuMs, pythonCpuMs: py.cpuMs, pythonElapsedMs: py.elapsedMs,
      nodePeakRssKiB: process.resourceUsage().maxRSS, pythonPeakRssBytes: py.peakRssBytes,
      stageMs: {
        reconstruct: reconstructDone - totalStart, writeAndBuild: buildDone - writeStart,
        decodeVerify: verifyDone - verifyStart,
      },
      minutes: columns.length, missingMinutes: DAY_MINUTES - columns.length, expectedSamples: EXPECTED_SAMPLES,
      totalSamples, partialMinutes, partialExamples,
      bins: { total: totalBins, max: maxBins, min: minBins },
      gaps: {
        declaredGapSpans: gaps.declaredGapSpans, sequenceGapSpans: gaps.sequenceGapSpans,
        skippedDeclaredSamples: gaps.skippedDeclared, skippedSequenceSamples: gaps.skippedSequence,
        skippedStaleSamples: gaps.skippedStale, skippedEmptySamples: gaps.skippedEmpty, skippedNoBookSamples: gaps.skippedNoBook,
        skippedDeclaredMinutes: [...gaps.skippedDeclaredMinutes].sort((a, b) => a - b),
        skippedSequenceMinutes: [...gaps.skippedSequenceMinutes].sort((a, b) => a - b),
        reportSeedSource: report.seedSource, reportReason: report.reason,
      },
      rawTotalShare: { min: minShare, median: medianShare, max: maxShare, maxDeviationPct: maxDeviation * 100 },
      touch: {
        exactBid, exactAsk, total: columns.length, maxBidBinDistance: maxBidDistance, maxAskBinDistance: maxAskDistance,
        worstBidMinute, worstAskMinute,
      },
      output: {
        exactInputBytes: input.bytes, tileBytes, manifestBytes: build.manifestBytes, totalBytes: input.bytes + tileBytes,
        packs: build.packs.length, levels, windowsCompared: windows, maxRel, maxAbs,
        underDollarRows: underDollar, maxUnderDollarAbs: maxUnderDollar,
      },
    };
    void reconstructCpu; void buildCpu; // CPU deltas are covered by process.cpuUsage(totalCpuStart)
    void verifyDone;
    return result;
  } finally { rmSync(runDir, { recursive: true, force: true }); }
}

interface PythonLiquidationsResult { rows: RawLiquidationRow[]; cpuMs: number; elapsedMs: number; peakRssBytes: number; sourceBytes: number; rowsRead: number }
function parseLiquidationsPython(stdout: string): PythonLiquidationsResult {
  const root = recordOf(JSON.parse(stdout) as unknown);
  const rawRows = root.rows;
  if (!Array.isArray(rawRows)) throw new Error('Invalid liquidation Python rows');
  const rows: RawLiquidationRow[] = rawRows.map(entry => {
    if (!Array.isArray(entry) || entry.length < 4) throw new Error('Invalid liquidation Python row');
    const [t, price, quantity, side] = entry as unknown[];
    if (typeof t !== 'number' || !Number.isSafeInteger(t) || typeof price !== 'number' || !Number.isFinite(price) ||
      typeof quantity !== 'number' || !Number.isFinite(quantity) || typeof side !== 'string') throw new Error('Invalid liquidation Python row');
    return { t, price, quantity, side };
  });
  const stats = recordOf(root.stats);
  return {
    rows, cpuMs: numberField(stats, 'cpu_ms'), elapsedMs: numberField(stats, 'elapsed_ms'),
    peakRssBytes: numberField(stats, 'peak_rss_bytes'), sourceBytes: numberField(stats, 'source_bytes'),
    rowsRead: numberField(stats, 'rows'),
  };
}
function runPythonCapture(python: string, args: readonly string[]): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-I', '-', ...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); if (stderr.length > 8192) stderr = stderr.slice(-8192); });
    child.once('error', reject);
    child.once('close', code => resolve({ stdout, stderr, code }));
    child.stdin.end(PY_SCRIPT);
  });
}

interface LiquidationsResult {
  day: string; provenance: string; sourceBytes: number; sourceRows: number; mappedRows: number; long: number; short: number;
  wallMs: number; cpuMs: number; nodeCpuMs: number; pythonCpuMs: number; pythonElapsedMs: number;
  nodePeakRssKiB: number; pythonPeakRssBytes: number;
  stageMs: { readAndMap: number; writeAndPublish: number; decodeVerify: number };
  output: { exactInputBytes: number; tileBytes: number; totalBytes: number; deliveryFiles: number };
}

async function runLiquidationsWorker(options: Options): Promise<LiquidationsResult> {
  const { day, dayMs, python, liquidationsDir, benchRoot } = options;
  const sourcePath = join(liquidationsDir, `${day}.parquet`);
  if (!existsSync(sourcePath)) throw new Error(`Missing liquidation source file: ${sourcePath}`);
  mkdirSync(benchRoot, { recursive: true });
  const runDir = mkdtempSync(join(benchRoot, 'run-liq-'));
  try {
    const orderRoot = join(runDir, 'orderflow');
    mkdirSync(orderRoot, { recursive: true });
    const totalStart = performance.now(), totalCpuStart = process.cpuUsage();
    const capture = await runPythonCapture(python, ['liquidations', sourcePath]);
    if (capture.code !== 0) throw new Error(`Liquidation Python reader exited ${String(capture.code)}: ${capture.stderr}`);
    const parsed = parseLiquidationsPython(capture.stdout);
    const orderDay = buildLiquidationDay(dayMs, parsed.rows);
    const readDone = performance.now();
    const writeStart = performance.now();
    const exactInputBytes = writeOrderDay(orderRoot, orderDay);
    const published = publishOrderflow(orderRoot);
    assert.ok(published, 'Order-flow publication returned no pointer');
    const writeDone = performance.now();
    const dayFiles = readdirSync(join(orderRoot, 'days')).filter(name => name.startsWith(`${day}.`));
    assert.equal(dayFiles.length, 1);
    assert.equal(statSync(join(orderRoot, 'days', dayFiles[0]!)).size, exactInputBytes);
    const decoded = decodeOrderDay(readFileSync(join(orderRoot, 'days', dayFiles[0]!)));
    assert.deepEqual(decoded, orderDay);
    const deliveryDir = join(orderRoot, 'snapshots', published.generation, 'btc', 'cliq');
    const deliveryFiles = readdirSync(deliveryDir).filter(name => name.endsWith('.bin')).sort();
    assert.ok(deliveryFiles.length > 0);
    const collected: typeof orderDay.liquidations = [];
    for (const name of deliveryFiles) {
      const start = Number(name.slice(0, -4));
      const buffer = Uint8Array.from(readFileSync(join(deliveryDir, name)));
      const blocks = readChartFile(buffer.buffer, start);
      for (const [hour, block] of blocks) liquidationsIn(block, id => id, hour, hour + 3_600_000, 0, collected);
    }
    assert.deepEqual(collected, orderDay.liquidations);
    const verifyDone = performance.now();
    const totalWall = performance.now() - totalStart;
    const nodeCpu = process.cpuUsage(totalCpuStart), nodeCpuMs = (nodeCpu.user + nodeCpu.system) / 1000;
    return {
      day, provenance: RAW_L2_LIQUIDATIONS_PROVENANCE, sourceBytes: parsed.sourceBytes, sourceRows: parsed.rowsRead,
      mappedRows: orderDay.liquidations.length,
      long: orderDay.liquidations.filter(row => row.side === 'long').length,
      short: orderDay.liquidations.filter(row => row.side === 'short').length,
      wallMs: totalWall, cpuMs: nodeCpuMs + parsed.cpuMs, nodeCpuMs, pythonCpuMs: parsed.cpuMs, pythonElapsedMs: parsed.elapsedMs,
      nodePeakRssKiB: process.resourceUsage().maxRSS, pythonPeakRssBytes: parsed.peakRssBytes,
      stageMs: { readAndMap: readDone - totalStart, writeAndPublish: writeDone - writeStart, decodeVerify: verifyDone - writeDone },
      output: { exactInputBytes, tileBytes: published.tileBytes, totalBytes: exactInputBytes + published.tileBytes, deliveryFiles: deliveryFiles.length },
    };
  } finally { rmSync(runDir, { recursive: true, force: true }); }
}

function runWorker(name: 'depth' | 'liquidations', options: Options): Record<string, unknown> {
  const stdout = execFileSync(process.execPath, [...process.execArgv, THIS_FILE, '--worker', name, '--day', options.day, '--python', options.python,
    '--l2-root', options.l2Root, '--liquidations-dir', options.liquidationsDir, '--bench-root', options.benchRoot],
    { encoding: 'utf8', timeout: 1_800_000, maxBuffer: 8 * 1024 * 1024 });
  const lines = stdout.trim().split(/\r?\n/).filter(line => line.trim().length > 0);
  const last = lines.at(-1);
  if (!last) throw new Error(`${name} worker produced no output`);
  return recordOf(JSON.parse(last) as unknown);
}
function depthResultFromWorker(record: Record<string, unknown>): DepthResult {
  const depth = record.depth;
  if (!depth || typeof depth !== 'object' || Array.isArray(depth)) throw new Error('Depth worker result missing depth section');
  return depth as unknown as DepthResult;
}
function liqResultFromWorker(record: Record<string, unknown>): LiquidationsResult {
  const liquidations = record.liquidations;
  if (!liquidations || typeof liquidations !== 'object' || Array.isArray(liquidations)) throw new Error('Liquidation worker result missing liquidations section');
  return liquidations as unknown as LiquidationsResult;
}

const sec = (ms: number): string => (ms / 1000).toFixed(3);
const miB = (bytes: number): string => (bytes / (1 << 20)).toFixed(3);
const giB = (bytes: number): string => (bytes / (1 << 30)).toFixed(3);
const pct = (value: number): string => `${(value * 100).toFixed(3)}%`;

function buildReport(depth: DepthResult, liq: LiquidationsResult): string {
  const depthNodePeak = depth.nodePeakRssKiB * 1024;
  const depthPeak = depthNodePeak + depth.pythonPeakRssBytes;
  const liqNodePeak = liq.nodePeakRssKiB * 1024;
  const liqPeak = liqNodePeak + liq.pythonPeakRssBytes;
  const depthDays = 180, liqDays = 443;
  return [
    '# RTB CryptoHFT raw L2 one-day benchmark', '',
    `UTC day: **${depth.day}** (completed). Node ${process.version}; outputs under \`%TEMP%/rtb-cryptohft-bench\`.`, '',
    '## Benchmark', '',
    '| Dataset | Source bytes read (RTB Flow Data) | Wall s | Node CPU s | Python CPU s | Total CPU s | Peak RSS MiB (Node + Python) | Exact daily input bytes | Tile/delivery bytes | Total output bytes |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    `| Depth: CryptoHFT raw L2 → native grid | ${depth.sourceBytes} | ${sec(depth.wallMs)} | ${sec(depth.nodeCpuMs)} | ${sec(depth.pythonCpuMs)} | ${sec(depth.cpuMs)} | ${miB(depthNodePeak)} + ${miB(depth.pythonPeakRssBytes)} = ${miB(depthPeak)} | ${depth.output.exactInputBytes} | ${depth.output.tileBytes} | ${depth.output.totalBytes} |`,
    `| Liquidations: CryptoHFT → OrderflowDay | ${liq.sourceBytes} | ${sec(liq.wallMs)} | ${sec(liq.nodeCpuMs)} | ${sec(liq.pythonCpuMs)} | ${sec(liq.cpuMs)} | ${miB(liqNodePeak)} + ${miB(liq.pythonPeakRssBytes)} = ${miB(liqPeak)} | ${liq.output.exactInputBytes} | ${liq.output.tileBytes} | ${liq.output.totalBytes} |`, '',
    `Depth source bytes: diff ${depth.sourceBytesDiff} + checkpoint ${depth.sourceBytesCheckpoint} + day report ${depth.sourceBytesReport}; events: ${depth.events.diffRows} diff rows, ${depth.events.checkpointRows} checkpoint rows. Wall includes the Python Parquet reader, reconstruction, exact-input writer, tile builder and full decode verification. Stage times (s): reconstruct ${sec(depth.stageMs.reconstruct)}, write+build ${sec(depth.stageMs.writeAndBuild)}, decode/verify ${sec(depth.stageMs.decodeVerify)}.`, '',
    `Liquidations source bytes: ${liq.sourceBytes} Parquet bytes, ${liq.sourceRows} source rows. Stage times (s): read+map ${sec(liq.stageMs.readAndMap)}, write+publish ${sec(liq.stageMs.writeAndPublish)}, decode/verify ${sec(liq.stageMs.decodeVerify)}.`, '',
    '## Depth reconstruction, gaps and sanity', '',
    `- Source: \`${depth.provenance}\`; book \`${depth.book}\`; recorder native grid step **$${depth.step}** (chosen by \`gridStepFor\` from the first clean book, as \`DepthRecorder\` does); per-minute mean of 5-second samples with \`MIN_BIN_USD\` and \`KEEP_ALWAYS\` pruning; Liquidity Tracker samples also present in each minute column.`,
    `- Minutes reconstructed: **${depth.minutes}/1440** (missing whole minutes: ${depth.missingMinutes}); clean samples: **${depth.totalSamples}/${depth.expectedSamples}**; partial minutes: ${depth.partialMinutes}${depth.partialExamples.length ? ` (${depth.partialExamples.map(row => `${row.t} n=${row.n}`).join(', ')})` : ''}.`,
    `- Gaps: sequence gaps ${depth.gaps.sequenceGapSpans.length} (${JSON.stringify(depth.gaps.sequenceGapSpans)}), skipped sequence samples ${depth.gaps.skippedSequenceSamples}, skipped sequence minutes ${depth.gaps.skippedSequenceMinutes.length}; declared gaps ${depth.gaps.declaredGapSpans.length} (${JSON.stringify(depth.gaps.declaredGapSpans)}), skipped declared samples ${depth.gaps.skippedDeclaredSamples}, skipped declared minutes ${depth.gaps.skippedDeclaredMinutes.length}${depth.gaps.skippedDeclaredMinutes.length ? ` (${depth.gaps.skippedDeclaredMinutes.map(t => new Date(t).toISOString()).join(', ')})` : ''}. Stale/empty/no-book skipped samples: ${depth.gaps.skippedStaleSamples}/${depth.gaps.skippedEmptySamples}/${depth.gaps.skippedNoBookSamples}. Report seed: ${String(depth.gaps.reportSeedSource)}, reason: ${String(depth.gaps.reportReason)}.`,
    `- Bins per minute: total ${depth.bins.total}, min ${depth.bins.min}, max ${depth.bins.max}.`,
    `- Sanity vs reconstructed raw book at the same samples (all ${depth.minutes} minutes): kept USD share min ${pct(depth.rawTotalShare.min)}, median ${pct(depth.rawTotalShare.median)}, max ${pct(depth.rawTotalShare.max)} (max deviation from raw totals ${depth.rawTotalShare.maxDeviationPct.toFixed(3)}%; sanity bound ±5%). Best-bid bin exactly equal in ${depth.touch.exactBid}/${depth.touch.total} minutes (max distance ${depth.touch.maxBidBinDistance} bins${depth.touch.worstBidMinute ? `, worst ${depth.touch.worstBidMinute}` : ''}); best-ask bin exactly equal in ${depth.touch.exactAsk}/${depth.touch.total} minutes (max distance ${depth.touch.maxAskBinDistance} bins${depth.touch.worstAskMinute ? `, worst ${depth.touch.worstAskMinute}` : ''}).`,
    `- Existing exact-input writer + tile builder: ${depth.output.packs} packs decoded by the existing app tile decoder; ${depth.output.windowsCompared} sampled windows compared against direct sample-weighted sums (max relative error ${pct(depth.output.maxRel)}, max abs ${depth.output.maxAbs.toFixed(5)} USD; sub-dollar values rounded to zero: ${depth.output.underDollarRows}, max sub-dollar error ${depth.output.maxUnderDollarAbs.toFixed(5)} USD). Manifest ${depth.output.manifestBytes} bytes.`,
    `- Tile bytes by level: ${depth.output.levels.map(row => `${row.level}m=${row.bytes}`).join(', ')}.`,
    `- Liquidations: ${liq.mappedRows} kept from ${liq.sourceRows} source rows (floor USD >= 100; ${liq.sourceRows - liq.mappedRows} below floor): ${liq.long} long liquidated (forced SELL), ${liq.short} short liquidated (forced BUY). Exact input and delivery (${liq.output.deliveryFiles} daily \`cliq\` file${liq.output.deliveryFiles === 1 ? '' : 's'}) verified with the existing decoders; provenance \`${liq.provenance}\`.`, '',
    '## Extrapolation (linear from this one day)', '',
    '| Dataset | Days | Wall | Node+Python CPU | Source bytes | Exact inputs | Tiles/delivery | Total output |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    `| Depth | ${depthDays} | ${(depth.wallMs * depthDays / 1000 / 3600).toFixed(2)} h | ${(depth.cpuMs * depthDays / 1000 / 3600).toFixed(2)} h | ${giB(depth.sourceBytes * depthDays)} GiB | ${giB(depth.output.exactInputBytes * depthDays)} GiB | ${giB(depth.output.tileBytes * depthDays)} GiB | ${giB(depth.output.totalBytes * depthDays)} GiB |`,
    `| Liquidations | ${liqDays} | ${(liq.wallMs * liqDays / 1000 / 60).toFixed(2)} min | ${(liq.cpuMs * liqDays / 1000 / 60).toFixed(2)} min | ${giB(liq.sourceBytes * liqDays)} GiB | ${giB(liq.output.exactInputBytes * liqDays)} GiB | ${giB(liq.output.tileBytes * liqDays)} GiB | ${giB(liq.output.totalBytes * liqDays)} GiB |`, '',
    'Depth extrapolation is for 180 days (2026-06-17 through 2026-12-13); liquidations extrapolation is for the 443 dates on disk (2025-06-28 through 2026-12-20). Coarse tile packs and manifests are shared across days in a real archive, so per-day linear tile totals overstate output somewhat; source sizes vary by day. Peak RSS stays bounded per process because only one checkpoint and one diff batch are held at a time.', '',
    '## Proposed full-import plan (not run)', '',
    `1. **Batching and throttling.** One UTC day per worker, reading only that day's \`diff/<day>\`, \`checkpoint/<day>\` and \`reports/<day>/_done.json\` from read-only RTB Flow Data (source location configured by env var, never committed). Run the worker at below-normal priority (Windows \`BelowNormal\` priority class; Python helper sets it too), one process at a time, sequentially over days; no scan of all 180 days. A day is eligible only when its conversion report exists and the day is completed. The measured one-day depth cost extrapolates to about ${(depth.wallMs * depthDays / 1000 / 3600).toFixed(2)} h wall (${(depth.cpuMs * depthDays / 1000 / 3600).toFixed(2)} h CPU) and ${giB(depth.sourceBytes * depthDays)} GiB source read for 180 days; liquidations to about ${(liq.wallMs * liqDays / 1000 / 60).toFixed(2)} min wall (${(liq.cpuMs * liqDays / 1000 / 60).toFixed(2)} min CPU) for 443 days, so off-hours nightly batches are ample.`,
    `2. **Idempotent and resumable.** Reuse the existing immutable daily-input and staged publication contracts: a day already present as an input is skipped (same content/hash is idempotent; a different hash for an existing day is refused, never overwritten); a killed run leaves staged directories cleaned on the next run and the previous \`current.json\` intact; every build reuses unchanged tile packs by hard link. Add the provider kind to the daily-input names before full import so raw-L2 days are tracked separately from the legacy \`flow\` ($100) and \`terminal\` kinds.`,
    `3. **Where outputs go.** Heatmap: existing \`data/rtb-archive/heatmap\` (\`RTB_ARCHIVE_DIR\`) via the existing exact-daily-input writer, tile builder, writer lock and atomic \`publishArchive\`; Orderflow: existing \`data/rtb-archive/orderflow\` (\`RTB_ORDERFLOW_ARCHIVE_DIR\`) via \`writeOrderDay\` + \`publishOrderflow\`. This benchmark wrote only under \`%TEMP%\\rtb-cryptohft-bench\\\` and its temporary archives were removed after verification. Live recorder stores and their prune paths are untouched.`,
    `4. **Provenance, coverage and archive notice.** Heatmap manifest \`archive.provenance\` is \`${JSON.stringify([depth.provenance])}\` and each coverage book entry carries \`{id: "binance:BTCUSDT", step: 20, provenance: [${JSON.stringify(depth.provenance)}], imported: true}\`. The 180 consecutive days merge into one coverage span 2026-06-17 → 2026-12-14 (exclusive end). The app's archive notice reads \`imported\` coverage and step, so views inside the block say the earlier history is only the Binance perpetual at $20 native bins (and the scope hint when Spot is chosen). Server MCP tools and CSV exports name the source as \`rtb archive: imported CryptoHFT via RTB Flow Data (raw L2)\` (from the manifest/daily input provenance); liquidations days carry \`${JSON.stringify(liq.provenance)}\`, shown as \`rtb archive: imported CryptoHFT via RTB Flow Data (liquidations)\` from \`OrderflowDay.provenance\`.`,
    `5. **Overlap with the existing $100 RTB Flow import (Dec 2–13).** The current publisher supports only two heatmap kinds (\`terminal\` | \`flow\`) and one fixed precedence: \`preferOwn(terminal, flow)\` lets Terminal minutes win at equal timestamp, then Flow fills. It has no third-provider precedence or per-provider origin rank. Design before full import: add a \`cryptohft\` heatmap kind (raw L2, provenance above, step 20) and generalise \`preferOwn\` into a rank-ordered merge (Terminal rank 0 > raw L2 rank 1 > $100 Flow rank 2), carrying each retained minute's rank and origin through \`DepthSource\` so \`buildTiles.gridRun\`/coverage break windows at provider or grid changes and each minute keeps its own provenance. Update \`publishArchive\`'s kind detection/reuse and daily-input naming for the new kind. Raw L2 then replaces $100 Flow on every overlapping minute of Dec 2–13 (its native $20 grid replaces the $100 grid where both exist, and \`gridRun\` cuts any mixed window); legacy \`.flow\` Dec 2–13 files remain immutable history or can be retired from the active snapshot once the raw-L2 day is published, never double-counted. Terminal's own recordings remain rank 0 where present. Orderflow days accept one input per UTC day, so future Trade/aggTrades + liquidation composition for a day must be merged into one \`OrderflowDay\` before \`writeOrderDay\`.`,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes('--worker')) {
    const index = rawArgs.indexOf('--worker');
    const kind = rawArgs[index + 1];
    const options = parseOptions(rawArgs.filter((_, i) => i !== index && i !== index + 1));
    if (kind === 'depth') { console.log(JSON.stringify({ depth: await runDepthWorker(options) })); return; }
    if (kind === 'liquidations') { console.log(JSON.stringify({ liquidations: await runLiquidationsWorker(options) })); return; }
    throw new Error(`Unknown worker kind: ${String(kind)}`);
  }
  const options = parseOptions(rawArgs);
  const depth = depthResultFromWorker(runWorker('depth', options));
  const liquidations = liqResultFromWorker(runWorker('liquidations', options));
  mkdirSync(options.benchRoot, { recursive: true });
  const reportPath = join(options.benchRoot, 'REPORT.md');
  const report = buildReport(depth, liquidations);
  writeFileSync(reportPath, report);
  console.log(report);
  console.log(`Report: ${reportPath}`);
}


main().catch(error => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});

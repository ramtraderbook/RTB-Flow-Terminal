import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { endianness } from 'node:os';
import { join, resolve } from 'node:path';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import { DAY_MS } from './build-tiles.mts';
import type { CryptoHftReaders, DepthDayData, SourceManifest } from './cryptohft-import.mts';
import { utcDay } from './publish.mts';
import { RawL2Reconstructor, buildLiquidationDay, type DeclaredGap, type RawLiquidationRow } from './raw-l2-source.mts';

export const PARQUET_TIMEOUT_MS = 30 * 60_000;
export const PARQUET_IDLE_MS = 5 * 60_000;
const DATE_NAME = /^\d{4}-\d{2}-\d{2}$/;
const PARQUET_DATE = /^(\d{4}-\d{2}-\d{2})\.parquet$/;
const sha = (bytes: string | Buffer | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const recordOf = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object');
  return value as Record<string, unknown>;
};

const PY_SCRIPT = String.raw`
import sys, os, glob, struct, json, ctypes
from ctypes import wintypes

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
    return out

def diff_events(root, day):
    paths = sorted(glob.glob(os.path.join(root, 'diff', day, '*.parquet')))
    if not paths:
        raise RuntimeError('No diff parquet shards for day ' + day)
    prev = None
    names = ['timestamp', 'U', 'u', 'pu', 'bid_prices', 'bid_qtys', 'ask_prices', 'ask_qtys']
    for path in paths:
        ts, U, u, pu, bp, bq, ap, aq = read_columns(path, names)
        bo, bv = bp; bqo, bqv = bq; ao, av = ap; aqo, aqv = aq
        for i in range(len(ts)):
            key = (int(ts[i]), int(u[i]), int(pu[i]))
            if prev is not None and key < prev:
                raise RuntimeError('Diff shards are not time/sequence ordered at ' + path)
            prev = key
            yield (int(ts[i]), int(U[i]), int(u[i]), int(pu[i]),
                   bv[int(bo[i]):int(bo[i + 1])], bqv[int(bqo[i]):int(bqo[i + 1])],
                   av[int(ao[i]):int(ao[i + 1])], aqv[int(aqo[i]):int(aqo[i + 1])])

def checkpoint_events(root, day):
    paths = sorted(glob.glob(os.path.join(root, 'checkpoint', day, '*.parquet')))
    if not paths:
        raise RuntimeError('No checkpoint parquet shards for day ' + day)
    prev = None
    names = ['timestamp', 'last_u', 'bid_prices', 'bid_qtys', 'ask_prices', 'ask_qtys']
    for path in paths:
        ts, last_u, bp, bq, ap, aq = read_columns(path, names)
        bo, bv = bp; bqo, bqv = bq; ao, av = ap; aqo, aqv = aq
        for i in range(len(ts)):
            key = (int(ts[i]), int(last_u[i]))
            if prev is not None and key < prev:
                raise RuntimeError('Checkpoint shards are not time/sequence ordered at ' + path)
            prev = key
            yield (int(ts[i]), int(last_u[i]),
                   bv[int(bo[i]):int(bo[i + 1])], bqv[int(bqo[i]):int(bqo[i + 1])],
                   av[int(ao[i]):int(ao[i + 1])], aqv[int(aqo[i]):int(aqo[i + 1])])

def write_depth_stream(out, root, day):
    dg = diff_events(root, day)
    cg = checkpoint_events(root, day)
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

def main():
    mode = sys.argv[1]
    if mode == 'depth':
        day = sys.argv[2]; root = sys.argv[3]
        out = sys.stdout.buffer
        write_depth_stream(out, root, day)
        payload = b'{}'
        out.write(struct.pack('<BI', 0x53, len(payload)))
        out.write(payload)
        out.flush()
    elif mode == 'liquidations':
        path = sys.argv[2]
        tbl = pq.read_table(path, columns=['timestamp', 'price', 'quantity', 'side'], use_threads=True)
        ts = tbl.column('timestamp').combine_chunks().to_numpy(zero_copy_only=False)
        pr = tbl.column('price').combine_chunks().to_numpy(zero_copy_only=False)
        qt = tbl.column('quantity').combine_chunks().to_numpy(zero_copy_only=False)
        sd = tbl.column('side').combine_chunks().to_pylist()
        rows = [[int(ts[i]), float(pr[i]), float(qt[i]), str(sd[i])] for i in range(len(ts))]
        sys.stdout.write(json.dumps({'rows': rows}))
        sys.stdout.flush()
    else:
        raise RuntimeError('Unknown mode: ' + str(mode))

main()
`;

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

export async function streamDepthDay(python: string, day: string, l2Root: string, walker: RawL2Reconstructor,
  limits: { timeoutMs?: number; idleMs?: number } = {}): Promise<void> {
  const timeoutMs = limits.timeoutMs ?? PARQUET_TIMEOUT_MS, idleMs = limits.idleMs ?? PARQUET_IDLE_MS;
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
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined, idleTimer: ReturnType<typeof setTimeout> | undefined;
  const notify = (): void => { if (wake) { const current = wake; wake = null; current.resolve(); } };
  const clearTimers = (): void => { if (deadlineTimer) clearTimeout(deadlineTimer); if (idleTimer) clearTimeout(idleTimer); deadlineTimer = idleTimer = undefined; };
  const fail = (error: Error): void => { if (!failure) failure = error; child.kill(); notify(); };
  const armIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => fail(new Error(`Raw L2 Python reader produced no output for ${idleMs} ms for ${day}`)), idleMs);
    (idleTimer as { unref?: () => void }).unref?.();
  };
  deadlineTimer = setTimeout(() => fail(new Error(`Raw L2 Python reader timed out after ${timeoutMs} ms for ${day}`)), timeoutMs);
  (deadlineTimer as { unref?: () => void }).unref?.();
  armIdle();
  child.stdout.on('data', (chunk: Buffer) => { if (!failure) armIdle(); queue.push(chunk); notify(); });
  child.stdout.on('end', () => { ended = true; if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; } notify(); });
  child.stdout.on('error', (error: Error) => { failure = error; if (wake) { const current = wake; wake = null; current.reject(error); } });
  const waitMore = async (): Promise<void> => {
    if (failure) throw failure;
    if (ended) return;
    await new Promise<void>((resolve, reject) => { wake = { resolve, reject }; });
    if (failure) throw failure;
  };
  const readExact = async (n: number): Promise<Buffer> => {
    while (queue.length < n) {
      if (failure) throw failure;
      if (ended && queue.length < n) throw new Error('Raw L2 Python stream ended early');
      await waitMore();
    }
    if (failure) throw failure;
    const bytes = queue.take(n);
    if (!bytes) throw new Error('Raw L2 stream read failed');
    return bytes;
  };
  try {
    const magic = await readExact(5);
    if (!magic.equals(Buffer.from([0x52, 0x4c, 0x32, 0x42, 0x01]))) throw new Error('Unexpected raw L2 stream header');
    let done = false;
    while (!done) {
      if (failure) throw failure;
      const kind = (await readExact(1))[0]!;
      if (kind === 0x53) {
        const length = (await readExact(4)).readUInt32LE(0);
        recordOf(JSON.parse((await readExact(length)).toString('utf8')) as unknown);
        done = true;
        continue;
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
    if (failure) throw failure;
    const exit = await closed;
    if (failure) throw failure;
    if (exit.code !== 0) throw new Error(`Raw L2 Python reader exited ${String(exit.code)}: ${stderr}`);
  } catch (error) {
    child.kill();
    try { await closed; } catch { /* retain the original failure */ }
    throw error;
  } finally { clearTimers(); }
}
export function readDeclaredGaps(l2Root: string, day: string, dayMs: number): DeclaredGap[] {
  const path = join(l2Root, 'reports', day, '_done.json');
  if (!existsSync(path)) throw new Error(`Missing depth conversion completion report for UTC day ${day}`);
  const report = recordOf(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  if (report.day !== day) throw new Error('Depth conversion report is for another day');
  if (!Array.isArray(report.gaps)) throw new Error('Invalid depth conversion report gaps');
  const gaps: DeclaredGap[] = [];
  for (const entry of report.gaps) {
    const gap = recordOf(entry);
    if (gap.day !== day) throw new Error('Invalid depth conversion report gap day');
    if (typeof gap.reason !== 'string' || !gap.reason) throw new Error('Invalid depth conversion report gap reason');
    if (typeof gap.start !== 'number' || !Number.isFinite(gap.start)) throw new Error('Invalid depth conversion report gap start');
    const rawEnd = gap.end === null || gap.end === undefined ? dayMs + DAY_MS : gap.end;
    if (typeof rawEnd !== 'number' || !Number.isFinite(rawEnd) || rawEnd < gap.start) throw new Error('Invalid depth conversion report gap range');
    const part = gap.seam_part;
    if (part !== undefined && part !== null && part !== 'previous_day') {
      if (part === 'audit_transition') continue;
      throw new Error('Invalid depth conversion report gap seam_part');
    }
    // A declared gap may cross the UTC day boundary; clip it to this day's [start, end) half-open range.
    const from = Math.max(gap.start, dayMs), to = Math.min(rawEnd, dayMs + DAY_MS);
    if (to > from) gaps.push({ from, to });
  }
  gaps.sort((a, b) => a.from - b.from);
  return gaps;
}

function parquetFiles(dir: string): { name: string; size: number }[] {
  if (!existsSync(dir)) return [];
  const out: { name: string; size: number }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.parquet') || entry.name.startsWith('tmp')) continue;
    out.push({ name: entry.name, size: statSync(join(dir, entry.name)).size });
  }
  out.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return out;
}
function hasParquet(dir: string): boolean {
  if (!existsSync(dir)) return false;
  return readdirSync(dir, { withFileTypes: true }).some(entry => entry.isFile() && entry.name.endsWith('.parquet') && !entry.name.startsWith('tmp'));
}

export function depthSourceManifest(l2Root: string, dayMs: number): SourceManifest {
  const date = utcDay(dayMs);
  const diff = parquetFiles(join(l2Root, 'diff', date)), checkpoint = parquetFiles(join(l2Root, 'checkpoint', date));
  if (!diff.length || !checkpoint.length) throw new Error(`Missing CryptoHFT raw L2 shards for UTC day ${date}`);
  const reportPath = join(l2Root, 'reports', date, '_done.json');
  const shardBytes = diff.reduce((sum, file) => sum + file.size, 0) + checkpoint.reduce((sum, file) => sum + file.size, 0);
  if (!existsSync(reportPath)) {
    return {
      checksum: sha(JSON.stringify({ v: 1, day: date, diff, checkpoint, report: null })), bytes: shardBytes,
      files: diff.length + checkpoint.length, ready: false, reason: 'depth conversion completion report missing',
    };
  }
  const reportBytesRaw = readFileSync(reportPath), report = sha(reportBytesRaw);
  const checksum = sha(JSON.stringify({ v: 1, day: date, diff, checkpoint, report }));
  return {
    checksum, bytes: shardBytes + reportBytesRaw.length, files: diff.length + checkpoint.length + 1, ready: true,
  };
}
export function liquidationSourceManifest(liquidationsDir: string, dayMs: number): SourceManifest {
  const path = join(liquidationsDir, `${utcDay(dayMs)}.parquet`);
  if (!existsSync(path)) throw new Error(`Missing CryptoHFT liquidation source for UTC day ${utcDay(dayMs)}`);
  const bytes = readFileSync(path);
  return { checksum: sha(bytes), bytes: bytes.length, files: 1 };
}

export function listDepthDays(l2Root: string, fromMs: number | undefined, toMs: number | undefined, now: number): number[] {
  const diffDir = join(l2Root, 'diff');
  if (!existsSync(diffDir)) return [];
  const days: number[] = [];
  for (const entry of readdirSync(diffDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !DATE_NAME.test(entry.name)) continue;
    const day = Date.parse(`${entry.name}T00:00:00Z`);
    if (!Number.isFinite(day) || utcDay(day) !== entry.name) continue;
    if (fromMs !== undefined && day < fromMs) continue;
    if (toMs !== undefined && day > toMs) continue;
    if (day + DAY_MS > now) continue;
    if (!hasParquet(join(diffDir, entry.name)) || !hasParquet(join(l2Root, 'checkpoint', entry.name))) continue;
    days.push(day);
  }
  return days.sort((a, b) => a - b);
}
export function listLiquidationDays(liquidationsDir: string, fromMs: number | undefined, toMs: number | undefined, now: number): number[] {
  if (!existsSync(liquidationsDir)) return [];
  const days: number[] = [];
  for (const entry of readdirSync(liquidationsDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const match = PARQUET_DATE.exec(entry.name);
    if (!match) continue;
    const day = Date.parse(`${match[1]!}T00:00:00Z`);
    if (!Number.isFinite(day) || utcDay(day) !== match[1]) continue;
    if (fromMs !== undefined && day < fromMs) continue;
    if (toMs !== undefined && day > toMs) continue;
    if (day + DAY_MS > now) continue;
    days.push(day);
  }
  return days.sort((a, b) => a - b);
}

export function createCryptoHftReaders({ python, l2Root, liquidationsDir, timeoutMs, idleMs }: {
  python: string; l2Root: string; liquidationsDir: string; timeoutMs?: number; idleMs?: number;
}): CryptoHftReaders {
  const root = resolve(l2Root), liquidations = resolve(liquidationsDir), limits = { timeoutMs, idleMs };
  return {
    depthManifest: day => depthSourceManifest(root, day),
    async readDepth(day): Promise<DepthDayData> {
      const date = utcDay(day);
      const gaps = readDeclaredGaps(root, date, day);
      const walker = new RawL2Reconstructor({ day, declaredGaps: gaps });
      await streamDepthDay(python, date, root, walker, limits);
      return { columns: walker.finish() };
    },
    liquidationManifest: day => liquidationSourceManifest(liquidations, day),
    async readLiquidations(day) {
      const path = join(liquidations, `${utcDay(day)}.parquet`);
      if (!existsSync(path)) throw new Error(`Missing CryptoHFT liquidation source for UTC day ${utcDay(day)}`);
      const result = await runLiquidationsPython(python, path, limits);
      return buildLiquidationDay(day, result).liquidations;
    },
  };
}

async function runLiquidationsPython(python: string, path: string, limits: { timeoutMs?: number; idleMs?: number } = {}): Promise<RawLiquidationRow[]> {
  const timeoutMs = limits.timeoutMs ?? PARQUET_TIMEOUT_MS, idleMs = limits.idleMs ?? PARQUET_IDLE_MS;
  const child = spawn(python, ['-I', '-', 'liquidations', path], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let stdout = '', stderr = '', failure: Error | null = null;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined, idleTimer: ReturnType<typeof setTimeout> | undefined;
  const clearTimers = (): void => { if (deadlineTimer) clearTimeout(deadlineTimer); if (idleTimer) clearTimeout(idleTimer); deadlineTimer = idleTimer = undefined; };
  const fail = (error: Error): void => { if (!failure) failure = error; child.kill(); };
  const armIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => fail(new Error(`Liquidation Python reader produced no output for ${idleMs} ms`)), idleMs);
    (idleTimer as { unref?: () => void }).unref?.();
  };
  deadlineTimer = setTimeout(() => fail(new Error(`Liquidation Python reader timed out after ${timeoutMs} ms`)), timeoutMs);
  (deadlineTimer as { unref?: () => void }).unref?.();
  armIdle();
  child.stdout.on('data', (chunk: Buffer) => { if (!failure) armIdle(); stdout += chunk.toString('utf8'); });
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); if (stderr.length > 8192) stderr = stderr.slice(-8192); });
  const closed = new Promise<{ code: number | null }>((resolve, reject) => {
    child.once('error', reject); child.once('close', code => resolve({ code }));
  });
  child.stdin.end(PY_SCRIPT);
  try {
    const exit = await closed;
    if (failure) throw failure;
    if (exit.code !== 0) throw new Error(`Liquidation Python reader exited ${String(exit.code)}: ${stderr}`);
    const root = recordOf(JSON.parse(stdout) as unknown);
    if (!Array.isArray(root.rows)) throw new Error('Invalid liquidation Python rows');
    return root.rows.map(entry => {
      if (!Array.isArray(entry) || entry.length < 4) throw new Error('Invalid liquidation Python row');
      const [t, price, quantity, side] = entry as unknown[];
      if (typeof t !== 'number' || !Number.isSafeInteger(t) || typeof price !== 'number' || !Number.isFinite(price) ||
        typeof quantity !== 'number' || !Number.isFinite(quantity) || typeof side !== 'string') throw new Error('Invalid liquidation Python row');
      return { t, price, quantity, side };
    });
  } catch (error) {
    child.kill();
    try { await closed; } catch { /* retain the original failure */ }
    throw error;
  } finally { clearTimers(); }
}
/** Set this Windows Node process to BelowNormal priority through the configured Python helper (the Parquet child sets its own). */
export function lowerCurrentProcessPriority(python: string): void {
  if (process.platform !== 'win32') return;
  const script = [
    'import ctypes, sys',
    'from ctypes import wintypes',
    "k=ctypes.WinDLL('kernel32', use_last_error=True)",
    'k.OpenProcess.argtypes=[wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]',
    'k.OpenProcess.restype=wintypes.HANDLE',
    'k.SetPriorityClass.argtypes=[wintypes.HANDLE, wintypes.DWORD]',
    'k.SetPriorityClass.restype=wintypes.BOOL',
    'k.CloseHandle.argtypes=[wintypes.HANDLE]',
    'h=k.OpenProcess(0x0200, False, int(sys.argv[1]))',
    "if not h: raise OSError('OpenProcess failed')",
    "if not k.SetPriorityClass(h, 0x00004000): raise OSError('SetPriorityClass failed')",
    'k.CloseHandle(h)',
  ].join('\n');
  const result = spawnSync(python, ['-I', '-c', script, String(process.pid)], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  if (result.error) throw new Error(`Could not lower Node priority with ${python}: ${result.error.message}. Set RTB_CRYPTOHFT_PYTHON to a Python with pyarrow.`);
  if (result.status !== 0) throw new Error(`Could not set BelowNormal process priority: ${(result.stderr || '').trim()}`);
}

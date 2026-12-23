import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { endianness } from 'node:os';
import { join, resolve } from 'node:path';
import { DAY_MS, utcDateOf } from './aggtrades-spec.ts';

export const AGGTRADES_PY_TIMEOUT_MS = 30 * 60_000;
export const AGGTRADES_BATCH_ROWS = 65_536;

export interface AggTradesBatch {
  ids: Float64Array;
  times: Float64Array;
  prices: Float64Array;
  quantities: Float64Array;
  makers: Uint8Array;
  count: number;
}
export interface AggTradesFileRead { trades: number; fileBytes: number; path: string }

export function aggTradesFile(root: string, day: number): string {
  return join(resolve(root), `${utcDateOf(day)}.parquet`);
}

const PY_SCRIPT = String.raw`
import sys, os, struct, ctypes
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
import numpy as np
import pyarrow.parquet as pq

path = sys.argv[1]
pf = pq.ParquetFile(path)
names = ['agg_trade_id', 'price', 'quantity', 'timestamp', 'is_buyer_maker']
missing = [n for n in names if n not in pf.schema_arrow.names]
if missing:
    raise RuntimeError('aggTrades parquet lacks columns: ' + ','.join(missing))
out = sys.stdout.buffer
out.write(b'AGT1' + struct.pack('<Q', int(pf.metadata.num_rows)))

def column(batch, name):
    return batch.column(batch.schema.get_field_index(name))

for batch in pf.iter_batches(batch_size=65536, columns=names, use_threads=True):
    n = batch.num_rows
    if n == 0:
        continue
    ids = column(batch, 'agg_trade_id').to_numpy(zero_copy_only=False).astype('<f8', copy=False)
    times = column(batch, 'timestamp').to_numpy(zero_copy_only=False).astype('<f8', copy=False)
    prices = column(batch, 'price').to_numpy(zero_copy_only=False).astype('<f8', copy=False)
    quantities = column(batch, 'quantity').to_numpy(zero_copy_only=False).astype('<f8', copy=False)
    makers = column(batch, 'is_buyer_maker').to_numpy(zero_copy_only=False).astype(np.uint8, copy=False)
    out.write(struct.pack('<I', n))
    out.write(ids.tobytes()); out.write(times.tobytes()); out.write(prices.tobytes()); out.write(quantities.tobytes()); out.write(makers.tobytes())
out.flush()
`;

class ByteReader {
  readonly #iter: AsyncIterator<Buffer>;
  readonly #chunks: Buffer[] = [];
  #length = 0;
  #done = false;

  constructor(stream: NodeJS.ReadableStream) {
    this.#iter = (stream as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
  }
  #consume(count: number): Buffer {
    if (count === 0) return Buffer.alloc(0);
    if (this.#length < count) throw new Error('aggTrades Python stream ended early');
    const first = this.#chunks[0]!;
    if (first.length === count) { this.#chunks.shift(); this.#length -= count; return first; }
    if (first.length > count) { const out = first.subarray(0, count); this.#chunks[0] = first.subarray(count); this.#length -= count; return out; }
    const out = Buffer.allocUnsafe(count);
    let at = 0;
    while (at < count) {
      const chunk = this.#chunks[0]!, take = Math.min(chunk.length, count - at);
      chunk.copy(out, at, 0, take); at += take;
      if (take === chunk.length) this.#chunks.shift(); else this.#chunks[0] = chunk.subarray(take);
    }
    this.#length -= count;
    return out;
  }
  async read(count: number): Promise<Buffer> {
    while (this.#length < count && !this.#done) {
      const next = await this.#iter.next();
      if (next.done) { this.#done = true; break; }
      const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value as Uint8Array);
      if (chunk.length) { this.#chunks.push(chunk); this.#length += chunk.length; }
    }
    return this.#consume(count);
  }
  async finish(): Promise<void> {
    while (!this.#done) {
      const next = await this.#iter.next();
      if (next.done) { this.#done = true; break; }
      const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value as Uint8Array);
      if (chunk.length) { this.#chunks.push(chunk); this.#length += chunk.length; }
    }
    if (this.#length !== 0) throw new Error('Unexpected trailing bytes from aggTrades Python reader');
  }
}

function doublesOf(bytes: Buffer, count: number): Float64Array {
  if (endianness() !== 'LE') throw new Error('aggTrades reader requires a little-endian host');
  const view = new Float64Array(count);
  for (let i = 0; i < count; i++) view[i] = bytes.readDoubleLE(i * 8);
  return view;
}

/**
 * Stream one completed UTC day's Binance BTCUSDT perpetual aggTrades Parquet file read-only through the configured
 * Python/pyarrow helper. Rows must be in strict (timestamp, aggregate-trade-id) order and inside the requested UTC day;
 * otherwise the whole day fails before anything is returned for archiving.
 */
export async function readAggTradesDay(options: {
  python: string; aggTradesDir: string; day: number; onBatch: (batch: AggTradesBatch) => void;
  timeoutMs?: number;
}): Promise<AggTradesFileRead> {
  const day = options.day, path = aggTradesFile(options.aggTradesDir, day);
  if (!existsSync(path)) throw new Error(`Missing RTB Flow Data aggTrades source for UTC day ${utcDateOf(day)}: ${path}`);
  const fileBytes = statSync(path).size;
  const timeoutMs = options.timeoutMs ?? AGGTRADES_PY_TIMEOUT_MS;
  if (!(timeoutMs > 0) || !Number.isFinite(timeoutMs)) throw new Error('aggTrades reader timeout must be positive');
  const child = spawn(options.python, ['-I', '-', path], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let stderr = '', failure: Error | null = null;
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); if (stderr.length > 8192) stderr = stderr.slice(-8192); });
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolveClosed, rejectClosed) => {
    child.once('error', rejectClosed);
    child.once('close', (code, signal) => resolveClosed({ code, signal }));
  });
  const timer = setTimeout(() => {
    failure = new Error(`aggTrades Python reader timed out after ${timeoutMs} ms for ${utcDateOf(day)}`);
    child.kill();
  }, timeoutMs);
  (timer as { unref?: () => void }).unref?.();
  child.stdin.end(PY_SCRIPT);
  try {
    const reader = new ByteReader(child.stdout);
    const head = await reader.read(12);
    if (head.toString('ascii', 0, 4) !== 'AGT1') throw new Error('Unexpected aggTrades Python stream header');
    const expected = Number(head.readBigUInt64LE(4));
    if (!Number.isSafeInteger(expected) || expected < 0) throw new Error('Invalid aggTrades row count from source');
    let seen = 0, lastTime = -Infinity, lastId = -Infinity;
    const dayEnd = day + DAY_MS;
    while (seen < expected) {
      if (failure) throw failure;
      const countBytes = await reader.read(4);
      const count = countBytes.readUInt32LE(0);
      if (count < 1 || count > 1_000_000 || seen + count > expected) throw new Error(`Invalid aggTrades batch size ${count}`);
      const ids = doublesOf(await reader.read(count * 8), count);
      const times = doublesOf(await reader.read(count * 8), count);
      const prices = doublesOf(await reader.read(count * 8), count);
      const quantities = doublesOf(await reader.read(count * 8), count);
      const makers = await reader.read(count);
      for (let i = 0; i < count; i++) {
        const id = ids[i]!, t = times[i]!, price = prices[i]!, quantity = quantities[i]!, maker = makers[i]!;
        if (!Number.isSafeInteger(id) || id < 0) throw new Error(`Invalid aggTrades aggregate id in ${utcDateOf(day)}`);
        if (!Number.isSafeInteger(t) || t < day || t >= dayEnd) throw new Error(`aggTrades row ${id} timestamp is outside UTC day ${utcDateOf(day)}`);
        if (!(price > 0) || !Number.isFinite(price) || !(quantity > 0) || !Number.isFinite(quantity) || !Number.isFinite(price * quantity)) {
          throw new Error(`Invalid aggTrades price or quantity at id ${id} in ${utcDateOf(day)}`);
        }
        if (maker !== 0 && maker !== 1) throw new Error(`Invalid aggTrades is_buyer_maker at id ${id} in ${utcDateOf(day)}`);
        if (t < lastTime || (t === lastTime && id <= lastId)) throw new Error(`aggTrades rows are not strictly ordered at id ${id} in ${utcDateOf(day)}`);
        lastTime = t; lastId = id;
      }
      options.onBatch({ ids, times, prices, quantities, makers, count });
      seen += count;
    }
    await reader.finish();
    const exit = await closed;
    if (failure) throw failure;
    if (exit.code !== 0) throw new Error(`aggTrades Python reader exited ${String(exit.code)} for ${utcDateOf(day)}: ${stderr}`);
    return { trades: seen, fileBytes, path };
  } catch (error) {
    child.kill();
    let exitCode: number | null = null;
    try { exitCode = (await closed).code; } catch { /* retain original failure */ }
    if (failure) throw failure;
    if (exitCode !== null && exitCode !== 0) {
      const detail = stderr.trim() || (error instanceof Error ? error.message : String(error));
      throw new Error(`aggTrades Python reader exited ${exitCode} for ${utcDateOf(day)}: ${detail}`);
    }
    throw error;
  } finally { clearTimeout(timer); }
}

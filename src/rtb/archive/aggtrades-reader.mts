import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { endianness, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DAY_MS, utcDateOf } from './aggtrades-spec.ts';
import { assertSafeTempDirs } from './read-only-guard.mts';

export const AGGTRADES_PY_TIMEOUT_MS = 30 * 60_000;
export const AGGTRADES_BATCH_ROWS = 65_536;
/** The first and last trade of a complete UTC day must be within this margin of the day's edges. */
export const AGGTRADES_DAY_EDGE_MS = 60_000;

export interface AggTradesBatch {
  ids: Float64Array;
  times: Float64Array;
  prices: Float64Array;
  quantities: Float64Array;
  makers: Uint8Array;
  count: number;
}
export interface AggTradesFileRead { trades: number; fileBytes: number; path: string; firstId: number; lastId: number }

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
prev_path = sys.argv[2] if len(sys.argv) > 2 else ''
next_path = sys.argv[3] if len(sys.argv) > 3 else ''

def edge_id(neighbor, last):
    if not neighbor:
        return -1
    if not os.path.exists(neighbor):
        raise RuntimeError('aggTrades neighbour parquet is missing: ' + neighbor)
    pf = pq.ParquetFile(neighbor)
    if pf.metadata.num_row_groups == 0:
        raise RuntimeError('aggTrades neighbour parquet has no rows: ' + neighbor)
    if 'agg_trade_id' not in pf.schema_arrow.names:
        raise RuntimeError('aggTrades neighbour parquet lacks agg_trade_id: ' + neighbor)
    group = pf.metadata.num_row_groups - 1 if last else 0
    column = pf.read_row_group(group, columns=['agg_trade_id']).column('agg_trade_id').to_numpy(zero_copy_only=False)
    if len(column) == 0:
        raise RuntimeError('aggTrades neighbour parquet has an empty edge row group: ' + neighbor)
    return int(column[-1] if last else column[0])

pf = pq.ParquetFile(path)
names = ['agg_trade_id', 'price', 'quantity', 'timestamp', 'is_buyer_maker']
missing = [n for n in names if n not in pf.schema_arrow.names]
if missing:
    raise RuntimeError('aggTrades parquet lacks columns: ' + ','.join(missing))
prev_id = edge_id(prev_path, True)
next_id = edge_id(next_path, False)
out = sys.stdout.buffer
out.write(b'AGT2' + struct.pack('<Qqq', int(pf.metadata.num_rows), prev_id, next_id))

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
    maker_col = column(batch, 'is_buyer_maker')
    if maker_col.null_count:
        raise RuntimeError('Invalid aggTrades is_buyer_maker: null value')
    maker_raw = maker_col.to_numpy(zero_copy_only=False)
    if maker_raw.dtype != np.bool_:
        try:
            maker_valid = (maker_raw == 0) | (maker_raw == 1)
        except Exception:
            maker_valid = None
        if maker_valid is None or getattr(maker_valid, 'dtype', None) != np.bool_ or not bool(maker_valid.all()):
            raise RuntimeError('Invalid aggTrades is_buyer_maker: values must be 0 or 1')
    makers = maker_raw.astype(np.uint8, copy=False)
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
 * Python/pyarrow helper. Rows must be in strict (timestamp, aggregate-trade-id) order inside the requested UTC day,
 * aggregate ids must be contiguous within the day and with existing neighbouring day files, and the file must reach
 * both UTC day edges; otherwise the whole day fails before anything is returned for archiving.
 */
export async function readAggTradesDay(options: {
  python: string; aggTradesDir: string; day: number; onBatch: (batch: AggTradesBatch) => void;
  timeoutMs?: number;
}): Promise<AggTradesFileRead> {
  const day = options.day, date = utcDateOf(day), path = aggTradesFile(options.aggTradesDir, day);
  if (!existsSync(path)) throw new Error(`Missing RTB Flow Data aggTrades source for UTC day ${date}: ${path}`);
  const fileBytes = statSync(path).size;
  const timeoutMs = options.timeoutMs ?? AGGTRADES_PY_TIMEOUT_MS;
  if (!(timeoutMs > 0) || !Number.isFinite(timeoutMs)) throw new Error('aggTrades reader timeout must be positive');
  assertSafeTempDirs([options.aggTradesDir, path]);
  const previousPath = day >= DAY_MS ? aggTradesFile(options.aggTradesDir, day - DAY_MS) : '';
  const nextPath = day <= 8.64e15 - 2 * DAY_MS ? aggTradesFile(options.aggTradesDir, day + DAY_MS) : '';
  if (nextPath && !existsSync(nextPath)) {
    throw new Error(`Missing next UTC day aggTrades partition for ${date}: ${nextPath}; the end of the day cannot be proven`);
  }
  const prevArg = previousPath && existsSync(previousPath) ? previousPath : '';
  const nextArg = nextPath;
  const child = spawn(options.python, ['-I', '-B', '-', path, prevArg, nextArg], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: tmpdir(),
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  interface ProcState { stderr: string; failure: Error | null; spawnFailure: Error | null; exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null }
  const state = { stderr: '', failure: null, spawnFailure: null, exitInfo: null } as ProcState;
  let finishExit: (info: { code: number | null; signal: NodeJS.Signals | null }) => void = () => undefined;
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(resolveClosed => { finishExit = resolveClosed; });
  child.once('error', (error: Error) => {
    state.spawnFailure = error;
    finishExit({ code: null, signal: null });
    try { child.stdout?.destroy(error); } catch { /* retain spawn failure */ }
  });
  child.once('close', (code, signal) => { state.exitInfo = { code, signal }; finishExit({ code, signal }); });
  child.stdin.on('error', () => { /* child may fail to start or close early */ });
  child.stdout.on('error', () => { /* surfaced through the async reader */ });
  child.stderr.on('data', (chunk: Buffer) => { state.stderr += chunk.toString('utf8'); if (state.stderr.length > 8192) state.stderr = state.stderr.slice(-8192); });
  const timer = setTimeout(() => {
    if (!state.failure) state.failure = new Error(`aggTrades Python reader timed out after ${timeoutMs} ms for ${date}`);
    try { child.kill(); } catch { /* already gone */ }
    try { child.stdout.destroy(state.failure ?? undefined); } catch { /* ignore */ }
  }, timeoutMs);
  (timer as { unref?: () => void }).unref?.();
  child.stdin.end(PY_SCRIPT);
  const waitClosed = async (): Promise<void> => {
    if (state.exitInfo || state.spawnFailure) return;
    let waited: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([closed, new Promise<void>(resolveWait => { waited = setTimeout(resolveWait, 2000); (waited as { unref?: () => void }).unref?.(); })]);
    if (waited) clearTimeout(waited);
    if (!state.exitInfo && !state.spawnFailure && child.pid !== undefined) {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
      let waitedAgain: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([closed, new Promise<void>(resolveWait => { waitedAgain = setTimeout(resolveWait, 1000); (waitedAgain as { unref?: () => void }).unref?.(); })]);
      if (waitedAgain) clearTimeout(waitedAgain);
    }
  };
  try {
    const reader = new ByteReader(child.stdout);
    const head = await reader.read(28);
    if (head.toString('ascii', 0, 4) !== 'AGT2') throw new Error('Unexpected aggTrades Python stream header');
    const expected = Number(head.readBigUInt64LE(4));
    const previousLastId = Number(head.readBigInt64LE(12));
    const nextFirstId = Number(head.readBigInt64LE(20));
    if (!Number.isSafeInteger(expected) || expected < 0) throw new Error('Invalid aggTrades row count from source');
    if (expected === 0) throw new Error(`No aggTrades rows for UTC day ${date}`);
    if (!Number.isSafeInteger(previousLastId) || previousLastId < -1 || !Number.isSafeInteger(nextFirstId) || nextFirstId < -1) {
      throw new Error(`Invalid aggTrades neighbour ids for UTC day ${date}`);
    }
    let seen = 0, firstId: number | null = null, lastId: number | null = null;
    let firstTime: number | null = null, lastTime: number | null = null;
    const dayEnd = day + DAY_MS;
    while (seen < expected) {
      if (state.failure) throw state.failure;
      const countBytes = await reader.read(4);
      const count = countBytes.readUInt32LE(0);
      if (count < 1 || count > 1_000_000 || seen + count > expected) throw new Error(`Invalid aggTrades batch size ${count} for ${date}`);
      const ids = doublesOf(await reader.read(count * 8), count);
      const times = doublesOf(await reader.read(count * 8), count);
      const prices = doublesOf(await reader.read(count * 8), count);
      const quantities = doublesOf(await reader.read(count * 8), count);
      const makers = await reader.read(count);
      for (let i = 0; i < count; i++) {
        const id = ids[i]!, t = times[i]!, price = prices[i]!, quantity = quantities[i]!, maker = makers[i]!;
        if (!Number.isSafeInteger(id) || id < 0) throw new Error(`Invalid aggTrades aggregate id in ${date}`);
        if (!Number.isSafeInteger(t) || t < day || t >= dayEnd) throw new Error(`aggTrades row ${id} timestamp is outside UTC day ${date}`);
        if (!(price > 0) || !Number.isFinite(price) || !(quantity > 0) || !Number.isFinite(quantity) || !Number.isFinite(price * quantity)) {
          throw new Error(`Invalid aggTrades price or quantity at id ${id} in ${date}`);
        }
        if (maker !== 0 && maker !== 1) throw new Error(`Invalid aggTrades is_buyer_maker at id ${id} in ${date}`);
        if (lastId !== null && id !== lastId + 1) {
          throw new Error(`aggTrades aggregate ids are not contiguous in ${date}: expected ${lastId + 1} after ${lastId}, got ${id}`);
        }
        if (lastTime !== null && (t < lastTime || (t === lastTime && lastId !== null && id <= lastId))) {
          throw new Error(`aggTrades rows are not strictly ordered at id ${id} in ${date}`);
        }
        if (firstId === null) { firstId = id; firstTime = t; }
        lastId = id; lastTime = t;
      }
      options.onBatch({ ids, times, prices, quantities, makers, count });
      seen += count;
    }
    await reader.finish();
    await closed;
    if (state.spawnFailure) throw state.spawnFailure;
    if (state.failure) throw state.failure;
    if (!state.exitInfo || state.exitInfo.code !== 0) {
      const detail = state.stderr.trim() || (state.exitInfo?.signal ? `killed by ${state.exitInfo.signal}` : `exit ${String(state.exitInfo?.code)}`);
      throw new Error(`aggTrades Python reader exited ${String(state.exitInfo?.code)} for ${date}: ${detail}`);
    }
    if (firstId === null || lastId === null || firstTime === null || lastTime === null) throw new Error(`No aggTrades rows for UTC day ${date}`);
    if (firstTime >= day + AGGTRADES_DAY_EDGE_MS) {
      throw new Error(`aggTrades source for ${date} does not cover the start of the UTC day (first trade at +${firstTime - day} ms, limit ${AGGTRADES_DAY_EDGE_MS} ms)`);
    }
    if (lastTime < dayEnd - AGGTRADES_DAY_EDGE_MS) {
      throw new Error(`aggTrades source for ${date} does not cover the end of the UTC day (last trade at +${lastTime - day} ms, limit ${AGGTRADES_DAY_EDGE_MS} ms before day end)`);
    }
    if (previousLastId >= 0 && firstId !== previousLastId + 1) {
      throw new Error(`aggTrades aggregate ids are not contiguous with the previous day for ${date}: previous day ends at ${previousLastId}, day starts at ${firstId}`);
    }
    if (nextFirstId < 0) throw new Error(`aggTrades next-day partition is missing for ${date}; the end of the day cannot be proven`);
    if (lastId + 1 !== nextFirstId) {
      throw new Error(`aggTrades aggregate ids are not contiguous with the next day for ${date}: day ends at ${lastId}, next day starts at ${nextFirstId}`);
    }
    return { trades: seen, fileBytes, path, firstId, lastId };
  } catch (error) {
    try { if (!state.exitInfo && !state.spawnFailure) child.kill(); } catch { /* already gone */ }
    try { if (!state.spawnFailure) child.stdout.destroy(); } catch { /* ignore */ }
    await waitClosed();
    if (state.spawnFailure) {
      throw new Error(`Could not start aggTrades Python reader (${options.python}) for ${date}: ${state.spawnFailure.message}`);
    }
    if (state.failure) throw state.failure;
    if (state.exitInfo && state.exitInfo.code !== 0) {
      const detail = state.stderr.trim() || (error instanceof Error ? error.message : String(error));
      throw new Error(`aggTrades Python reader exited ${String(state.exitInfo.code)} for ${date}: ${detail}`);
    }
    if (state.exitInfo?.signal) {
      throw new Error(`aggTrades Python reader was killed by ${state.exitInfo.signal} for ${date}${state.stderr.trim() ? `: ${state.stderr.trim()}` : ''}`);
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally { clearTimeout(timer); }
}

import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readSync, rmSync, statSync, statfsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { assertSafeTempDirs, assertSafeWriteTarget, canonicalPath } from './read-only-guard.mts';
import { HOUR_MS, type HistoryColumn } from '../../shared/history-hour.ts';
import { LT_LENGTH } from '../../shared/lt-sample.ts';
import { COLUMN_MS } from '../../shared/recorder.ts';
import type { DepthSource } from './build-tiles.mts';

export const FLOW_BOOK = 'binance:BTCUSDT';
export const FLOW_STEP = 100;
export const FLOW_SAMPLE_SECONDS = 30;
export const TERMINAL_PROVENANCE = 'Terminal nightly backup (native grid)';
export const FLOW_PROVENANCE = `RTB Flow Data (Binance BTCUSDT perpetual, USD ${FLOW_STEP} grid, ${FLOW_SAMPLE_SECONDS}s snapshots)`;
export const CRYPTOHFT_PROVENANCE = 'CryptoHFT via RTB Flow Data (raw L2)';

interface FlowRow { id: number; timestamp: number; priceLevel: number | null; bidQty: number | null; askQty: number | null }

/** Rows ordered by snapshot time, snapshot id and level id. A snapshot with no level rows claims no observation. */
export function flowMinutes(rows: Iterable<FlowRow>): HistoryColumn[] {
  const out: HistoryColumn[] = [];
  let t = -Infinity, n = 0, lastSample: number | null = null;
  const levels = new Map<number, [number, number]>();
  const finish = (): void => {
    if (n > 0) {
      const bins = Int32Array.from([...levels.keys()].sort((a, b) => a - b));
      out.push({ inst: FLOW_BOOK, step: FLOW_STEP, column: { t, n, bins,
        bid: Float32Array.from(bins, bin => levels.get(bin)![0] / n), ask: Float32Array.from(bins, bin => levels.get(bin)![1] / n),
      } });
    }
  };
  for (const { id, timestamp, priceLevel, bidQty, askQty } of rows) {
    if (!Number.isSafeInteger(timestamp) || !Number.isSafeInteger(id)) throw new Error('Invalid Flow Data snapshot');
    if (priceLevel === null && bidQty === null && askQty === null) continue;
    if (priceLevel === null || bidQty === null || askQty === null || !Number.isFinite(priceLevel) || priceLevel <= 0 || priceLevel > 1e12 ||
      !Number.isFinite(bidQty) || !Number.isFinite(askQty) || bidQty < 0 || askQty < 0) throw new Error(`Invalid Flow Data depth level at snapshot ${id}`);
    const minute = Math.floor(timestamp / 60) * COLUMN_MS;
    if (minute < t) throw new Error('Flow Data snapshots must be ordered');
    if (minute !== t) { finish(); t = minute; n = 0; lastSample = null; levels.clear(); }
    if (id !== lastSample) { lastSample = id; n++; }
    const bin = Math.floor(priceLevel / FLOW_STEP);
    if (bin > 2_147_483_647) throw new Error(`Flow Data price bin out of range at snapshot ${id}`);
    const total = levels.get(bin) ?? [0, 0];
    total[0] += priceLevel * bidQty; total[1] += priceLevel * askQty;
    if (!Number.isFinite(total[0] + total[1])) throw new Error(`Flow Data USD overflow at snapshot ${id}`);
    levels.set(bin, total);
  }
  finish();
  return out;
}

export interface SqliteDepthSource extends DepthSource {
  books(): string[];
  /** Indexed metadata-only day selection; does not read depth blobs or level rows. */
  observedSlots(from: number, to: number, books: readonly string[]): number;
  counts: { depth: number; trackers: number; snapshots: number; levels: number };
  close(): void;
}

/** Byte-copy only if SQLite's blob borrows its buffer. Layout: bins | bid | ask. */
function blobBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer ? bytes.buffer : bytes.slice().buffer;
}

function dbRows() { return { depth: 0, trackers: 0, snapshots: 0, levels: 0 }; }
function rowOf(row: unknown): Record<string, unknown> {
  if (!row || typeof row !== 'object') throw new Error('Invalid SQLite row');
  return row as Record<string, unknown>;
}
function countOf(row: unknown): number {
  const { n } = rowOf(row);
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new Error('Invalid SQLite row count');
  return n;
}
// `open` is shared with the older Node type declarations in this repo; Node 22.13+ also enforces readOnly.
const READ_ONLY = { open: true, readOnly: true, timeout: 500 } as const;

/** Path must be a verified nightly backup, never the active recorder store. */
export function openTerminalBackup(path: string): SqliteDepthSource {
  const db = new DatabaseSync(`${pathToFileURL(path).href}?mode=ro&immutable=1`, READ_ONLY);
  try {
    const hasTracker = db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'depth_lt' AND type = 'table'").get() !== undefined;
    const findBooks = db.prepare('SELECT DISTINCT inst FROM depth_columns ORDER BY inst');
    const coverage = db.prepare('SELECT COUNT(*) AS n FROM depth_columns WHERE inst = ? AND t >= ? AND t < ?');
    const query = db.prepare(`SELECT c.t, c.n, c.step, c.data, ${hasTracker ? 'l.n AS ltN, l.data AS lt' : 'NULL AS ltN, NULL AS lt'}
      FROM depth_columns c ${hasTracker ? 'LEFT JOIN depth_lt l ON l.inst = c.inst AND l.t = c.t' : ''}
      WHERE c.inst = ? AND c.t >= ? AND c.t < ? ORDER BY c.t`);
    const counts = dbRows();
    return {
      provenance: [TERMINAL_PROVENANCE], counts, close: () => db.close(),
      books: () => findBooks.all().map(row => {
        const { inst } = rowOf(row);
        if (typeof inst !== 'string' || !inst) throw new Error('Invalid Terminal instrument');
        return inst;
      }),
      observedSlots: (from, to, books) => books.reduce((sum, book) => sum + countOf(coverage.get(book, from, to)), 0),
      read(book, from, to) {
        const out: HistoryColumn[] = [];
        for (let at = from; at < to; at += HOUR_MS) for (const row of query.all(book, at, Math.min(to, at + HOUR_MS))) {
          counts.depth++;
          const { t, n, step, data, lt, ltN } = rowOf(row);
          if (typeof t !== 'number' || typeof n !== 'number' || typeof step !== 'number' ||
            !(data instanceof Uint8Array) || data.byteLength % 12) throw new Error(`Invalid Terminal depth row at ${t}`);
          const count = data.byteLength / 12, buffer = blobBuffer(data);
          const column: HistoryColumn['column'] = { t, n, bins: new Int32Array(buffer, 0, count),
            bid: new Float32Array(buffer, count * 4, count), ask: new Float32Array(buffer, count * 8, count) };
          if (lt instanceof Uint8Array) counts.trackers++;
          if (lt instanceof Uint8Array && lt.byteLength === LT_LENGTH * 4 && typeof ltN === 'number' && ltN > 0 && ltN <= n) {
            column.lt = new Float32Array(blobBuffer(lt)); column.ltN = ltN;
          }
          out.push({ inst: book, step, column });
        }
        return out;
      },
    };
  } catch (error) { db.close(); throw error; }
}

function flowDepthSource(db: DatabaseSync, cleanup: () => void): SqliteDepthSource {
  try {
    const coverage = db.prepare(`SELECT COUNT(DISTINCT timestamp / ${FLOW_SAMPLE_SECONDS}) AS n FROM depth_snapshots WHERE timestamp >= ? AND timestamp < ?`);
    const query = db.prepare(`SELECT s.id, s.timestamp, l.price_level AS priceLevel, l.bid_qty AS bidQty, l.ask_qty AS askQty
      FROM depth_snapshots s LEFT JOIN depth_levels l ON l.snapshot_id = s.id
      WHERE s.timestamp >= ? AND s.timestamp < ? ORDER BY s.timestamp, s.id, l.id`);
    const counts = dbRows();
    return {
      provenance: [FLOW_PROVENANCE],
      minBinUsd: 0, counts, close: () => { try { db.close(); } finally { cleanup(); } }, books: () => [FLOW_BOOK],
      observedSlots: (from, to) => countOf(coverage.get(from / 1000, to / 1000)),
      read(book, from, to) {
        if (book !== FLOW_BOOK) return [];
        const out: HistoryColumn[] = [];
        function* rows(lo: number, hi: number): Iterable<FlowRow> {
          let last: number | undefined;
          for (const row of query.all(lo / 1000, hi / 1000)) {
            const { id, timestamp, priceLevel, bidQty, askQty } = rowOf(row);
            if (typeof id !== 'number' || typeof timestamp !== 'number' ||
              !(typeof priceLevel === 'number' || priceLevel === null) || !(typeof bidQty === 'number' || bidQty === null) ||
              !(typeof askQty === 'number' || askQty === null)) throw new Error(`Invalid Flow Data snapshot row: ${id}`);
            if (id !== last) { last = id; counts.snapshots++; }
            if (priceLevel !== null) counts.levels++;
            yield { id, timestamp, priceLevel, bidQty, askQty };
          }
        }
        for (let at = from; at < to; at += HOUR_MS) out.push(...flowMinutes(rows(at, Math.min(to, at + HOUR_MS))));
        return out;
      },
    };
  } catch (error) {
    try { db.close(); } catch { /* preserve the original failure */ }
    cleanup();
    throw error;
  }
}

function flowJournalMode(path: string): 'wal' | 'rollback' {
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const header = Buffer.alloc(100);
    const bytes = readSync(fd, header, 0, 100, 0);
    if (bytes < 20 || header.toString('ascii', 0, 16) !== 'SQLite format 3\u0000') throw new Error(`Invalid SQLite database: ${path}`);
    const writeVersion = header[18], readVersion = header[19];
    if (writeVersion === 2 || readVersion === 2) return 'wal';
    if (writeVersion !== 1 || readVersion !== 1) throw new Error(`Unsupported SQLite database format: ${path}`);
    return 'rollback';
  } finally { if (fd !== undefined) closeSync(fd); }
}

function fileSignature(path: string): string {
  const st = statSync(path, { bigint: true });
  return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.nlink}`;
}

function temporaryFreeBytes(directory: string): number {
  const st = statfsSync(directory, { bigint: true });
  return Number(st.bavail * st.bsize);
}

function waitBriefly(ms: number): void {
  const wait = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  Atomics.wait(wait, 0, 0, ms);
}

export interface FlowDepthOpenOptions {
  available?: (directory: string) => number;
}

export function openFlowDepth(path: string, options: FlowDepthOpenOptions = {}): SqliteDepthSource {
  const resolved = canonicalPath(path);
  const sourceRoots = [path, dirname(path), resolved, dirname(resolved)];
  assertSafeTempDirs(sourceRoots);
  const mode = flowJournalMode(path);
  if (mode === 'rollback') {
    const journal = `${path}-journal`;
    if (existsSync(journal)) {
      let hot = true;
      try { hot = statSync(journal).size > 0; } catch { hot = true; }
      if (hot) throw new Error(`Flow Data SQLite has a hot rollback journal (${journal}); refusing to read a database needing recovery`);
    }
    for (const sidecar of [`${path}-wal`, `${path}-shm`]) {
      if (existsSync(sidecar)) throw new Error(`Flow Data SQLite has an unexpected WAL sidecar (${sidecar}) in rollback journal mode; refusing to open`);
    }
    const uri = pathToFileURL(path);
    uri.searchParams.set('mode', 'ro');
    const db = new DatabaseSync(uri.href, READ_ONLY);
    return flowDepthSource(db, () => { /* opened read-only in place: no temp copy to remove */ });
  }
  const directory = mkdtempSync(join(tmpdir(), 'rtb-flow-depth-'));
  assertSafeWriteTarget('Flow Data temp directory', directory, { roots: sourceRoots, directory: true });
  const copy = join(directory, basename(path) || 'flow.sqlite');
  const cleanup = (): void => { rmSync(directory, { recursive: true, force: true }); };
  try {
    assertSafeWriteTarget('Flow Data temp copy', copy, { roots: sourceRoots });
    const walSource = `${path}-wal`, walCopy = `${copy}-wal`;
    let lastError: unknown;
    for (let attempt = 0; attempt < 5; attempt++) {
      for (const temp of [copy, walCopy, `${copy}-shm`]) {
        try { rmSync(temp, { force: true }); } catch { /* fresh copy next attempt */ }
      }
      try {
        const mainBefore = fileSignature(path);
        const walBefore = existsSync(walSource) ? fileSignature(walSource) : null;
        const required = statSync(path).size + (walBefore ? statSync(walSource).size : 0);
        const free = (options.available ?? temporaryFreeBytes)(directory);
        if (!Number.isFinite(free) || free < required) {
          throw new Error(`Flow Data temp copy: insufficient free space (${free} bytes available; need ${required} bytes)`);
        }
        copyFileSync(path, copy);
        if (walBefore !== null) {
          if (!existsSync(walSource)) throw Object.assign(new Error('Flow Data WAL changed while copying'), { retry: true });
          assertSafeWriteTarget('Flow Data temp WAL copy', walCopy, { roots: sourceRoots });
          copyFileSync(walSource, walCopy);
        }
        const mainAfter = existsSync(path) ? fileSignature(path) : null;
        const walAfter = existsSync(walSource) ? fileSignature(walSource) : null;
        if (mainAfter !== mainBefore || (walBefore === null) !== (walAfter === null) || (walBefore !== null && walAfter !== walBefore)) {
          throw Object.assign(new Error('Flow Data SQLite changed while copying'), { retry: true });
        }
        const db = new DatabaseSync(copy);
        let corrupt = false;
        try {
          const check = db.prepare('PRAGMA integrity_check').all() as unknown[];
          const value = check.length === 1 ? Object.values(rowOf(check[0]))[0] : null;
          if (value !== 'ok') {
            corrupt = true;
            throw new Error(`Flow Data SQLite temp copy failed integrity check: ${JSON.stringify(check).slice(0, 200)}`);
          }
          return flowDepthSource(db, cleanup);
        } catch (error) {
          try { db.close(); } catch { /* preserve error */ }
          if (corrupt) throw Object.assign(error instanceof Error ? error : new Error(String(error)), { retry: true });
          throw error;
        }
      } catch (error) {
        lastError = error;
        const retry = !!error && typeof error === 'object' && 'retry' in error && (error as { retry?: unknown }).retry === true;
        if (!retry) throw error;
        if (attempt < 4) waitBriefly(25 * 2 ** attempt);
      }
    }
    throw new Error(`Flow Data SQLite could not be copied stably: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
  } catch (error) {
    cleanup();
    throw error;
  }
}

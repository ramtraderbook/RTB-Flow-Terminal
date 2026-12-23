import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statfsSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import { MIN_BIN_USD } from '../../shared/recorder.ts';
import { buildTiles, DAY_MS, type DepthSource } from './build-tiles.mts';
import { decodeDay, encodeDay } from './daily-input.mts';
import { CRYPTOHFT_PROVENANCE, FLOW_PROVENANCE, TERMINAL_PROVENANCE } from './depth-sources.mts';
import { ARCHIVE_POINTER, DATE, GENERATION, missing, readArchiveStatus, SNAPSHOTS, type PublishedArchive } from './location.mts';
import { assertOutsideReadOnly, assertSafeWriteTarget, assertSafeWriterTree, containsPath, withReadOnlyRoots, withReadOnlyRootsAsync } from './read-only-guard.mts';

export { readArchiveStatus as archiveStatus };
export type DailyKind = 'terminal' | 'cryptohft' | 'flow';
const DAYS = 'days';
const NAME = /^(\d{4}-\d{2}-\d{2})\.(terminal|cryptohft|flow)\.([a-f0-9]{64})\.rtd\.gz$/;
interface Daily { day: number; kind: DailyKind; name: string; hash: string }
const sha = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
export const utcDay = (t: number): string => new Date(t).toISOString().slice(0, 10);
const generationOf = (names: readonly string[], version = 3) => sha(`rtb-archive-v${version}\n${names.join('\n')}`);

const RESERVE = 10 * 1024 ** 3;
function availableBytes(root: string): number {
  const { bavail, bsize } = statfsSync(root, { bigint: true });
  return Number(bavail * bsize);
}
function admitSpace(root: string, required: number, available = availableBytes): void {
  const free = available(root);
  if (!(free >= required)) {
    const message = `Heatmap archive: insufficient free space (${free} bytes available; need ${required} bytes incl. recorder reserve)`;
    console.error(message);
    throw new Error(message);
  }
}

export function archiveAvailableBytes(root: string): number { return availableBytes(root); }
export function assertArchiveSpace(root: string, extraBytes = 0, available: (root: string) => number = availableBytes): void {
  if (!Number.isFinite(extraBytes) || extraBytes < 0) throw new Error('Invalid archive space requirement');
  admitSpace(root, RESERVE + extraBytes, available);
}

function filesOf(root: string): Daily[] {
  const out: Daily[] = [];
  try {
    for (const dirent of readdirSync(join(root, DAYS), { withFileTypes: true })) {
      const match = NAME.exec(dirent.name);
      if (!dirent.isFile() || !match) continue;
      const day = Date.parse(match[1]!);
      if (utcDay(day) !== match[1]) throw new Error(`Invalid archive date: ${dirent.name}`);
      out.push({ day, kind: match[2] as DailyKind, name: dirent.name, hash: match[3]! });
    }
  } catch (error) { if (!missing(error)) throw error; }
  out.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (let i = 1; i < out.length; i++) if (out[i]!.day === out[i - 1]!.day && out[i]!.kind === out[i - 1]!.kind) throw new Error('Duplicate archive day input');
  return out;
}

export function archivedInputDays(root: string, kind: DailyKind): ReadonlySet<number> {
  return new Set(filesOf(root).filter(file => file.kind === kind).map(file => file.day));
}

export function atomicWrite(path: string, data: string | Uint8Array): void {
  assertSafeWriteTarget('Archive file write', path);
  const pending = `${path}.${randomUUID()}.tmp`;
  assertSafeWriteTarget('Archive file write temp', pending);
  const fd = openSync(pending, 'wx');
  try {
    try { writeFileSync(fd, data); fsyncSync(fd); }
    finally { closeSync(fd); }
    assertSafeWriteTarget('Archive file write', path);
    renameSync(pending, path);
  } finally { if (existsSync(pending)) unlinkSync(pending); }
}

/** The caller holds the writer lock; each source's days are immutable once written. */
export function writeDaily(root: string, day: number, kind: DailyKind, rows: readonly HistoryColumn[]): { name: string; bytes: number } {
  if (!rows.length) throw new Error('Cannot archive an empty input day');
  const date = utcDay(day), bytes = encodeDay(day, rows), name = `${date}.${kind}.${sha(bytes)}.rtd.gz`;
  const existing = filesOf(root).find(file => file.day === day && file.kind === kind);
  if (existing && existing.name !== name) throw new Error(`Archive day already recorded: ${date} ${kind}`);
  const days = join(root, DAYS);
  assertSafeWriteTarget('Archive days directory', days, { directory: true, allowSymlink: true });
  mkdirSync(days, { recursive: true });
  if (!existing) {
    admitSpace(root, RESERVE + bytes.byteLength);
    assertSafeWriteTarget('Archive daily input', join(days, name));
    atomicWrite(join(days, name), bytes);
  }
  return { name, bytes: bytes.byteLength };
}

interface HeldLock { guard: DatabaseSync; lock: string }
export function assertSafeWriterRoot(root: string, sourceRoots: readonly string[] = []): void {
  assertSafeWriterTree('Archive writer', root, sourceRoots);
}
function acquireWriterLock(root: string, sourceRoots: readonly string[] = []): HeldLock {
  assertSafeWriterRoot(root, sourceRoots);
  mkdirSync(root, { recursive: true });
  assertSafeWriterRoot(root, sourceRoots);
  const lock = join(root, '.writer.lock');
  // An OS-backed transaction serializes writers and stale-marker recovery. The OS releases it on kill/reboot.
  // Keep the guard file: deleting a lock inode can let a second writer lock a different inode.
  const guardPath = join(root, '.writer.guard.sqlite');
  assertSafeWriteTarget('Archive writer guard', guardPath);
  for (const suffix of ['-wal', '-shm', '-journal']) assertSafeWriteTarget(`Archive writer guard ${suffix}`, `${guardPath}${suffix}`);
  const guard = new DatabaseSync(guardPath);
  try {
    try { guard.exec('BEGIN EXCLUSIVE'); }
    catch (error) { throw new Error('Cannot acquire archive writer lock', { cause: error }); }
    if (existsSync(lock)) {
      const marker = readFileSync(lock, 'utf8').trim();
      // A new-format marker can only be orphaned once we hold the guard. Respect a live legacy writer.
      if (!/^guarded:\d+:\d+$/.test(marker)) {
        const pid = Number(marker);
        if (/^\d+$/.test(marker) && Number.isSafeInteger(pid) && pid > 0) {
          try { process.kill(pid, 0); throw new Error(`Archive writer ${pid} is still running`); }
          catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH')) throw error; }
        } else if (Date.now() - statSync(lock).mtimeMs < 60_000) throw new Error('Archive writer lock has no owner yet');
      }
      unlinkSync(lock);
      console.warn('Recovered stale archive writer lock:', lock);
    }
    assertSafeWriteTarget('Archive writer lock', lock);
    const fd = openSync(lock, 'wx');
    try { writeFileSync(fd, `guarded:${process.pid}:${Date.now()}\n`); }
    finally { closeSync(fd); }
    return { guard, lock };
  } catch (error) { guard.close(); throw error; }
}
function releaseWriterLock({ guard, lock }: HeldLock): void {
  try { unlinkSync(lock); } finally { guard.close(); }
}
export function withArchiveLock<T>(root: string, work: () => T, options?: { readOnlyRoots?: readonly string[] }): T {
  return withReadOnlyRoots(options?.readOnlyRoots, () => {
    const held = acquireWriterLock(root, options?.readOnlyRoots ?? []);
    try { return work(); } finally { releaseWriterLock(held); }
  });
}
/** Async form for a batch importer: the writer lock stays held across awaits and refuses overlapping nightly writers. */
export async function withArchiveLockAsync<T>(root: string, work: () => Promise<T>, options?: { readOnlyRoots?: readonly string[] }): Promise<T> {
  return withReadOnlyRootsAsync(options?.readOnlyRoots, async () => {
    const held = acquireWriterLock(root, options?.readOnlyRoots ?? []);
    try { return await work(); } finally { releaseWriterLock(held); }
  });
}

function readInput(root: string, input: Daily): HistoryColumn[] {
  const bytes = readFileSync(join(root, DAYS, input.name));
  if (sha(bytes) !== input.hash) throw new Error(`Archive day checksum mismatch: ${input.name}`);
  const { day, rows } = decodeDay(bytes);
  if (day !== input.day || !rows.length) throw new Error(`Invalid archive day: ${input.name}`);
  return rows;
}

const PROVIDER_ORDER: readonly DailyKind[] = ['terminal', 'cryptohft', 'flow'];
const PROVIDER_ORIGIN: Record<DailyKind, { provenance: readonly string[]; imported: boolean }> = {
  terminal: { provenance: [TERMINAL_PROVENANCE], imported: false },
  cryptohft: { provenance: [CRYPTOHFT_PROVENANCE], imported: true },
  flow: { provenance: [FLOW_PROVENANCE], imported: true },
};
const PROVIDER_LABEL: Record<DailyKind, string> = { terminal: TERMINAL_PROVENANCE, cryptohft: CRYPTOHFT_PROVENANCE, flow: FLOW_PROVENANCE };

type LoadedBooks = Map<DailyKind, Map<string, HistoryColumn[]>>;
/** Ranked provider source: per book and day raw L2 replaces the $100 flow import (its gaps stay gaps); Terminal minutes always win. */
function archiveSource(root: string, inputs: readonly Daily[]): DepthSource {
  const byDay = new Map<number, Map<DailyKind, Daily>>();
  for (const input of inputs) {
    let day = byDay.get(input.day);
    if (!day) { day = new Map(); byDay.set(input.day, day); }
    day.set(input.kind, input);
  }
  const kinds = new Set(inputs.map(input => input.kind));
  // The builder visits one aligned block at a time; hold at most four decoded UTC days.
  const held = new Map<number, LoadedBooks>(), token = new WeakMap<object, DailyKind>();
  function load(day: number): LoadedBooks | undefined {
    const prior = held.get(day);
    if (prior) { held.delete(day); held.set(day, prior); return prior; }
    const files = byDay.get(day);
    if (!files) return undefined;
    const loaded: LoadedBooks = new Map();
    for (const [kind, input] of files) {
      if (!PROVIDER_ORDER.includes(kind)) continue;
      const books = new Map<string, HistoryColumn[]>();
      for (const row of readInput(root, input)) {
        const marked = kind === 'terminal' ? { ...row, own: true as const } : row;
        token.set(marked, kind);
        let list = books.get(row.inst);
        if (!list) { list = []; books.set(row.inst, list); }
        list.push(marked);
      }
      loaded.set(kind, books);
    }
    held.set(day, loaded);
    if (held.size > 4) held.delete(held.keys().next().value!);
    return loaded;
  }
  return {
    provenance: PROVIDER_ORDER.filter(kind => kinds.has(kind)).map(kind => PROVIDER_LABEL[kind]),
    minBinUsdOf(rows, start, end) {
      for (let k = start; k < end; k++) if (token.get(rows[k]!) !== 'flow') return MIN_BIN_USD;
      return 0;
    },
    origin(row) {
      const kind = token.get(row);
      if (!kind) throw new Error('Archive source row has no provider');
      return PROVIDER_ORIGIN[kind];
    },
    read(book, from, to) {
      const out: HistoryColumn[] = [];
      for (let day = Math.floor(from / DAY_MS) * DAY_MS; day < to; day += DAY_MS) {
        const loaded = load(day);
        if (!loaded) continue;
        const terminal = loaded.get('terminal')?.get(book) ?? [];
        const raw = loaded.get('cryptohft')?.get(book);
        const flow = loaded.get('flow')?.get(book);
        // Raw L2 replaces the $100 flow provider for this book and UTC day, even where raw L2 has a gap.
        const chosen = raw && raw.length ? raw : flow && flow.length ? flow : [];
        const selected = new Map<number, HistoryColumn>();
        for (const row of chosen) if (row.column.t >= from && row.column.t < to) selected.set(row.column.t, row);
        for (const row of terminal) if (row.column.t >= from && row.column.t < to) selected.set(row.column.t, row);
        for (const row of selected.values()) out.push(row);
      }
      return out;
    },
  };
}
const SNAPSHOT_RENAME_RETRIES = 9;
const SNAPSHOT_RENAME_BLOCKED = new Set(['EPERM', 'EACCES', 'EBUSY']);

function renameSnapshot(staging: string, final: string): void {
  // buildTiles closes each file before returning, but on Windows a scanner can still hold a fresh file open.
  // This synchronous publisher runs in the archive CLI; keep the writer lock and never expose the stage.
  const wait = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  for (let retry = 0; ; retry++) {
    try { renameSync(staging, final); return; }
    catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      if (retry >= SNAPSHOT_RENAME_RETRIES || typeof code !== 'string' || !SNAPSHOT_RENAME_BLOCKED.has(code)) throw error;
      const delay = Math.min(1_000, 50 * 2 ** retry);
      console.warn(`Heatmap archive: snapshot rename blocked (${code}); retry ${retry + 1}/${SNAPSHOT_RENAME_RETRIES} in ${delay} ms`);
      Atomics.wait(wait, 0, 0, delay);
    }
  }
}

/** Publish the manifest and all packs as one generation. Readers never see a partially written snapshot. Caller holds the lock. */
export function publishArchive(root: string, maxDays?: number, available = availableBytes): PublishedArchive | null {
  if (maxDays !== undefined && (!Number.isSafeInteger(maxDays) || maxDays < 1)) throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  assertSafeWriterTree('Heatmap archive', root);
  const snapshots = join(root, SNAPSHOTS);
  assertSafeWriteTarget('Heatmap archive snapshots', snapshots, { directory: true, allowSymlink: true });
  cleanArchiveStaging(snapshots);
  const all = filesOf(root);
  if (!all.length) return readArchiveStatus(root);
  const last = all.at(-1)!.day;
  const inputs = maxDays === undefined ? all : all.filter(input => (last - input.day) / DAY_MS < maxDays);
  const names = inputs.map(f => f.name), generation = generationOf(names);
  const previous = readArchiveStatus(root);
  if (previous?.generation === generation && existsSync(join(root, SNAPSHOTS, generation, 'btc', 'latest.json'))) {
    archiveCleanup('heatmap input retention', () => pruneInputs(root, all, names));
    return previous;
  }
  mkdirSync(snapshots, { recursive: true });
  assertSafeWriteTarget('Heatmap archive snapshots', snapshots, { directory: true, allowSymlink: true });
  const seen = new Set(previous?.inputs), kept = new Set(names);
  const changed = new Set(inputs.filter(file => !seen.has(file.name)).map(file => file.day));
  for (const name of seen) if (!kept.has(name)) changed.add(Date.parse(name.slice(0, 10)));
  // V2 has identical tile bytes; V3 adds only manifest coverage.
  const reuse = !!previous && (previous.generation === generationOf(previous.inputs) || previous.generation === generationOf(previous.inputs, 2));
  const priorLast = previous?.inputs.at(-1), boundary = priorLast ? Date.parse(priorLast.slice(0, 10)) : last;
  const inputBytes = (file: Daily) => statSync(join(root, DAYS, file.name)).size;
  const metadataOnly = reuse && !changed.size;
  const estimate = metadataOnly ? 0 : inputs.filter(f => !reuse || changed.has(f.day) || Math.abs(f.day - boundary) <= 3 * DAY_MS)
    .reduce((sum, file) => sum + inputBytes(file), 0);
  admitSpace(root, Math.max(RESERVE, 3 * estimate), available);
  assertSafeWriteTarget('Heatmap archive snapshots', snapshots, { directory: true, allowSymlink: true });
  const staging = mkdtempSync(join(snapshots, 'staging-'));
  try {
    assertSafeWriteTarget('Heatmap archive staging', staging, { directory: true });
    const books = new Set(previous?.books);
    for (const file of inputs) if (!seen.has(file.name)) for (const row of readInput(root, file)) books.add(row.inst);
    const built = buildTiles({ outDir: staging, from: inputs[0]!.day, to: last + DAY_MS, books: [...books],
      columns: archiveSource(root, inputs),
      admit: bytes => admitSpace(root, RESERVE + bytes, available),
      reuseHead: metadataOnly,
      reuse: reuse ? (path, from, to) => {
        for (let day = Math.floor(from / DAY_MS) * DAY_MS; day < to; day += DAY_MS) if (changed.has(day)) return;
        const prior = join(snapshots, previous.generation, relative(staging, path));
        if (!existsSync(prior)) return;
        const bytes = statSync(prior).size;
        mkdirSync(dirname(path), { recursive: true });
        // If this filesystem does not support hard links, rebuild under the same per-write admission check.
        try { linkSync(prior, path); } catch { return; }
        return bytes;
      } : undefined,
    });
    if (built.firstMinute === null || built.lastMinute === null) throw new Error('No observed minutes in archive inputs');
    const pointer: PublishedArchive = { v: 1, generation, first: utcDay(built.firstMinute), last: utcDay(built.lastMinute),
      inputBytes: inputs.reduce((sum, file) => sum + inputBytes(file), 0),
      tileBytes: built.manifestBytes + built.packs.reduce((sum, pack) => sum + pack.bytes, 0), inputs: names, books: [...books].sort() };
    const manifest = `${JSON.stringify(pointer)}\n`;
    admitSpace(root, RESERVE + Buffer.byteLength(manifest), available);
    const final = join(snapshots, generation);
    assertSafeWriteTarget('Heatmap archive snapshot', final, { directory: true });
    // Recover a complete directory left behind if the writer stopped between directory rename and pointer commit.
    if (!existsSync(final)) renameSnapshot(staging, final);
    atomicWrite(join(root, ARCHIVE_POINTER), manifest);
    archiveCleanup('heatmap input retention', () => pruneInputs(root, all, names));
    archiveCleanup('heatmap snapshot retention', () => pruneSnapshots(snapshots, generation, previous?.generation));
    return pointer;
  } finally {
    archiveCleanup('heatmap staging cleanup', () => {
      assertSafeWriteTarget('Heatmap archive staging', staging, { directory: true });
      rmSync(staging, { recursive: true, force: true });
    });
  }
}

export function archiveCleanup(action: string, work: () => void): void {
  try { work(); } catch (error) { console.warn(`Archive warning: ${action} failed`, error); }
}

/** Called under the archive writer lock; stage directories were never visible through the pointer. */
export function cleanArchiveStaging(snapshots: string): void {
  archiveCleanup('staging scan', () => {
    let entries;
    try { entries = readdirSync(snapshots, { withFileTypes: true }); }
    catch (error) { if (missing(error)) return; throw error; }
    for (const entry of entries) if (entry.isDirectory() && !entry.isSymbolicLink() && /^staging-[A-Za-z0-9]{6}$/.test(entry.name)) {
      archiveCleanup('abandoned staging cleanup', () => {
        const path = join(snapshots, entry.name);
        assertSafeWriteTarget('Abandoned staging cleanup', path, { directory: true });
        rmSync(path, { recursive: true, force: true });
      });
    }
  });
}

/** Retain one prior generation for in-flight reads; other directories are not archive generations. */
export function pruneSnapshots(snapshots: string, generation: string, previous?: string): void {
  for (const entry of readdirSync(snapshots, { withFileTypes: true })) {
    if (entry.isDirectory() && GENERATION.test(entry.name) && entry.name !== generation && entry.name !== previous) {
      const path = join(snapshots, entry.name);
      assertSafeWriteTarget('Heatmap archive snapshot retention', path, { directory: true });
      rmSync(path, { recursive: true });
    }
  }
}

function pruneInputs(root: string, all: readonly Daily[], keep: readonly string[]): void {
  const names = new Set(keep);
  for (const file of all) if (!names.has(file.name)) {
    if (!DATE.test(utcDay(file.day))) throw new Error('Invalid retention date');
    const path = join(root, DAYS, file.name);
    assertSafeWriteTarget('Heatmap archive input retention', path);
    unlinkSync(path);
  }
}
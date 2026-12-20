import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DAY_MS } from '../archive/build-tiles.mts';
import { ARCHIVE_POINTER, missing, readArchiveStatus, SNAPSHOTS, type PublishedArchive } from '../archive/location.mts';
import { archiveAvailableBytes, archiveCleanup, assertArchiveSpace, atomicWrite, cleanArchiveStaging, pruneSnapshots, utcDay } from '../archive/publish.mts';
import { decodeOrderDay, encodeOrderDay, ORDER_SECTIONS, type OrderflowDay } from './day.mts';
import { ORDER_SETS, writeOrderflowFiles } from './chart-writer.mts';

// New inputs embed a per-day monotonic sequence before the content digest; legacy inputs without one are sequence 0.
export const ORDER_INPUT = /^(\d{4}-\d{2}-\d{2})\.(?:([0-9]{1,15})\.)?([a-f0-9]{64})\.rto\.gz$/;
const DAYS = 'days', HOUR = 3_600_000;
interface Input { name: string; day: number; hash: string; seq: number }
const sha = (v: string | Uint8Array): string => createHash('sha256').update(v).digest('hex');

function scanInputs(root: string): Input[] {
  const out: Input[] = [];
  try {
    for (const f of readdirSync(join(root, DAYS), { withFileTypes: true })) {
      const m = ORDER_INPUT.exec(f.name);
      if (!f.isFile() || !m) continue;
      const day = Date.parse(m[1]!);
      if (utcDay(day) !== m[1]) throw new Error('Invalid order-flow input date');
      out.push({ name: f.name, day, hash: m[3]!, seq: m[2] === undefined ? 0 : Number(m[2]) });
    }
  } catch (e) { if (!missing(e)) throw e; }
  out.sort((a, b) => a.day - b.day || a.seq - b.seq || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

function completeInput(root: string, input: Input): boolean {
  try {
    const bytes = readFileSync(join(root, DAYS, input.name));
    return sha(bytes) === input.hash && decodeOrderDay(bytes).day === input.day;
  } catch { return false; }
}

/** Tolerate a leftover duplicate after an interrupted replacement: prefer the highest-sequence complete input (never filesystem mtime), then the published one on a legacy tie. */
function inputsOf(root: string): Input[] {
  const raw = scanInputs(root), byDay = new Map<number, Input[]>();
  for (const input of raw) {
    const list = byDay.get(input.day);
    if (list) list.push(input); else byDay.set(input.day, [input]);
  }
  let published: Set<string> | null = null;
  const out: Input[] = [];
  for (const [day, list] of [...byDay].sort((a, b) => a[0] - b[0])) {
    if (list.length === 1) { out.push(list[0]!); continue; }
    if (!published) {
      try { published = new Set(readArchiveStatus(root)?.inputs ?? []); }
      catch { published = new Set(); }
    }
    const names = published;
    const complete = list.filter(input => completeInput(root, input));
    const pool = complete.length ? complete : list;
    const ranked = [...pool].sort((a, b) => {
      const seq = b.seq - a.seq;
      if (seq) return seq;
      const pub = Number(names.has(b.name)) - Number(names.has(a.name));
      if (pub) return pub;
      return a.name < b.name ? 1 : a.name > b.name ? -1 : 0;
    });
    const chosen = ranked[0]!;
    const superseded = list.filter(input => input.name !== chosen.name).map(input => input.name).join(', ');
    console.warn(`Order-flow archive: multiple inputs for ${utcDay(day)}; using ${chosen.name} (superseded: ${superseded})`);
    out.push(chosen);
  }
  return out;
}
export function orderDays(root: string): ReadonlySet<number> { return new Set(inputsOf(root).map(r => r.day)); }

/** An importer feeds the same typed input after composing a UTC day; updating a live-owned day is not implicit unless `replace` is requested. */
export function writeOrderDay(root: string, input: OrderflowDay, options: { replace?: boolean } = {}): number {
  if (input.day + DAY_MS > Date.now() || !ORDER_SECTIONS.some(k => input[k].length)) throw new Error('Order-flow archive accepts only observed, completed UTC days');
  const bytes = encodeOrderDay(input), hash = sha(bytes);
  const previous = inputsOf(root).find(r => r.day === input.day);
  if (previous && previous.hash === hash) return bytes.length;
  if (previous && !options.replace) throw new Error('Order-flow day already has different inputs');
  const nextSeq = scanInputs(root).filter(r => r.day === input.day).reduce((max, r) => Math.max(max, r.seq), 0) + 1;
  const days = join(root, DAYS), name = `${utcDay(input.day)}.${nextSeq}.${hash}.rto.gz`;
  mkdirSync(days, { recursive: true });
  // Never unlink an input referenced by current.json here; publication prunes superseded inputs after committing the pointer.
  atomicWrite(join(days, name), bytes);
  return bytes.length;
}

/** The exact day input held for a UTC day, verified against its published filename digest, or null when absent. */
export function readOrderDay(root: string, day: number): OrderflowDay | null {
  const input = inputsOf(root).find(r => r.day === day);
  if (!input) return null;
  const bytes = readFileSync(join(root, DAYS, input.name));
  if (sha(bytes) !== input.hash) throw new Error(`Order-flow day checksum mismatch: ${input.name}`);
  const decoded = decodeOrderDay(bytes);
  if (decoded.day !== day) throw new Error('Order-flow day does not match its filename');
  return decoded;
}

function paths(day: number): string[] {
  return [...Object.entries({ ...ORDER_SETS, m1: HOUR }).flatMap(([set, span]) =>
    Array.from({ length: DAY_MS / span }, (_, i) => `btc/${set}/${day + i * span}.bin`))];
}

/** Stage a new immutable generation, reusing already-published daily assets by hard link where available. Caller holds the writer lock. */
export function publishOrderflow(root: string, maxDays?: number, available: (root: string) => number = archiveAvailableBytes): PublishedArchive | null {
  if (maxDays !== undefined && (!Number.isSafeInteger(maxDays) || maxDays < 1)) throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  const snapshots = join(root, SNAPSHOTS);
  cleanArchiveStaging(snapshots);
  const all = inputsOf(root), old = readArchiveStatus(root);
  if (!all.length) return old;
  const last = all.at(-1)!.day, kept = maxDays === undefined ? all : all.filter(r => (last - r.day) / DAY_MS < maxDays);
  const names = kept.map(d => d.name), generation = sha(`rtb-orderflow-hlmx-v1\n${names.join('\n')}`);
  const expire = (): void => {
    const keep = new Set(names);
    for (const d of scanInputs(root)) if (!keep.has(d.name)) unlinkSync(join(root, DAYS, d.name));
  };
  const pruneInputs = () => archiveCleanup('order-flow input retention', expire);
  if (old?.generation === generation && existsSync(join(snapshots, generation, 'btc/latest.json'))) { pruneInputs(); return old; }
  // Re-check free space before order-flow staging (not only at batch start); each staged write and copy fallback checks again.
  assertArchiveSpace(root, kept.reduce((sum, d) => sum + statSync(join(root, DAYS, d.name)).size, 0), available);
  mkdirSync(snapshots, { recursive: true });
  const stage = mkdtempSync(join(snapshots, 'staging-'));
  let tileBytes = 0;
  const put = (relative: string, bytes: Uint8Array): void => {
    assertArchiveSpace(root, bytes.byteLength, available);
    const path = join(stage, relative);
    mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes, { flag: 'wx' });
    tileBytes += bytes.byteLength;
  };
  const bounds = new Map<string, { first: number; last: number }>();
  let chartFirst = Infinity, chartLast = -Infinity, allFirst = Infinity, allLast = -Infinity;
  const chartAt = (day: number, path: string): void => {
    if (!path.startsWith('btc/')) return;
    const set = path.split('/')[1]!;
    if (set === 'm1' || !(set in ORDER_SETS)) return;
    const held = bounds.get(set);
    if (held) { if (day < held.first) held.first = day; if (day > held.last) held.last = day; }
    else bounds.set(set, { first: day, last: day });
    if (day < allFirst) allFirst = day;
    if (day > allLast) allLast = day;
    if (set !== 'cliq') {
      if (day < chartFirst) chartFirst = day;
      if (day > chartLast) chartLast = day;
    }
  };
  try {
    const oldInputs = new Set(old?.inputs), books = new Set(old?.books);
    for (const d of kept) {
      if (old && oldInputs.has(d.name)) {
        let reused = false;
        for (const p of paths(d.day)) {
          const prior = join(snapshots, old.generation, p);
          if (!existsSync(prior)) continue;
          const path = join(stage, p);
          mkdirSync(dirname(path), { recursive: true });
          try { linkSync(prior, path); } catch { assertArchiveSpace(root, statSync(prior).size, available); copyFileSync(prior, path); }
          tileBytes += statSync(path).size; chartAt(d.day, p); reused = true;
        }
        if (reused) continue;
      }
      const bytes = readFileSync(join(root, DAYS, d.name));
      if (sha(bytes) !== d.hash) throw new Error(`Order-flow day checksum mismatch: ${d.name}`);
      const input = decodeOrderDay(bytes);
      if (input.day !== d.day) throw new Error('Order-flow day does not match its filename');
      for (const r of [...input.footprint, ...input.flow, ...input.coverage]) books.add(r.inst);
      for (const r of [...input.prints, ...input.liquidations, ...input.absorption, ...input.absorptionMinutes]) books.add(r.id);
      for (const r of input.oi) books.add(r.instrument_id);
      writeOrderflowFiles(input, (p, bytes) => { chartAt(d.day, p); put(p, bytes); });
    }
    const first = kept[0]!.day, ids = [...books].sort();
    const firstDay = Number.isFinite(chartFirst) ? chartFirst : allFirst;
    const setBounds: Record<string, { first: number; last: number }> = {};
    for (const set of Object.keys(ORDER_SETS)) {
      const held = bounds.get(set);
      setBounds[set] = held ? { first: held.first, last: held.last + DAY_MS } : { first: 0, last: 0 };
    }
    put('btc/latest.json', Buffer.from(JSON.stringify({ v: 1, coin: 'BTC',
      first: Number.isFinite(firstDay) ? firstDay : null, through: Number.isFinite(allLast) ? allLast + DAY_MS : null,
      sets: ORDER_SETS, bounds: setBounds, markets: ids, generation }) + '\n'));
    const next: PublishedArchive = { v: 1, generation, first: utcDay(first), last: utcDay(last), inputs: names, books: ids, tileBytes,
      inputBytes: kept.reduce((sum, d) => sum + statSync(join(root, DAYS, d.name)).size, 0) };
    const final = join(snapshots, generation);
    if (!existsSync(final)) renameSync(stage, final);
    atomicWrite(join(root, ARCHIVE_POINTER), `${JSON.stringify(next)}\n`);
    pruneInputs();
    archiveCleanup('order-flow snapshot retention', () => pruneSnapshots(snapshots, generation, old?.generation));
    return next;
  } finally { archiveCleanup('order-flow staging cleanup', () => rmSync(stage, { recursive: true, force: true })); }
}

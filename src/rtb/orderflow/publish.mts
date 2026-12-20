import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DAY_MS } from '../archive/build-tiles.mts';
import { ARCHIVE_POINTER, missing, readArchiveStatus, SNAPSHOTS, type PublishedArchive } from '../archive/location.mts';
import { archiveCleanup, atomicWrite, cleanArchiveStaging, pruneSnapshots, utcDay } from '../archive/publish.mts';
import { decodeOrderDay, encodeOrderDay, ORDER_SECTIONS, type OrderflowDay } from './day.mts';
import { ORDER_SETS, writeOrderflowFiles } from './chart-writer.mts';

export const ORDER_INPUT = /^(\d{4}-\d{2}-\d{2})\.([a-f0-9]{64})\.rto\.gz$/;
const DAYS = 'days', HOUR = 3_600_000;
interface Input { name: string; day: number; hash: string }
const sha = (v: string | Uint8Array): string => createHash('sha256').update(v).digest('hex');

function inputsOf(root: string): Input[] {
  const out: Input[] = [];
  try {
    for (const f of readdirSync(join(root, DAYS), { withFileTypes: true })) {
      const m = ORDER_INPUT.exec(f.name);
      if (!f.isFile() || !m) continue;
      const day = Date.parse(m[1]!);
      if (utcDay(day) !== m[1]) throw new Error('Invalid order-flow input date');
      out.push({ name: f.name, day, hash: m[2]! });
    }
  } catch (e) { if (!missing(e)) throw e; }
  out.sort((a, b) => a.day - b.day);
  if (out.some((v, i) => v.day === out[i - 1]?.day)) throw new Error('More than one input for an order-flow day');
  return out;
}
export function orderDays(root: string): ReadonlySet<number> { return new Set(inputsOf(root).map(r => r.day)); }

/** An importer feeds the same typed input after composing a UTC day; updating a live-owned day is not implicit unless `replace` is requested. */
export function writeOrderDay(root: string, input: OrderflowDay, options: { replace?: boolean } = {}): number {
  if (input.day + DAY_MS > Date.now() || !ORDER_SECTIONS.some(k => input[k].length)) throw new Error('Order-flow archive accepts only observed, completed UTC days');
  const bytes = encodeOrderDay(input), hash = sha(bytes), name = `${utcDay(input.day)}.${hash}.rto.gz`;
  const previous = inputsOf(root).find(r => r.day === input.day);
  if (previous && previous.hash !== hash && !options.replace) throw new Error('Order-flow day already has different inputs');
  const days = join(root, DAYS);
  mkdirSync(days, { recursive: true });
  if (!previous || previous.hash !== hash) {
    atomicWrite(join(days, name), bytes);
    if (previous && previous.name !== name) unlinkSync(join(days, previous.name));
  }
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
export function publishOrderflow(root: string, maxDays?: number): PublishedArchive | null {
  if (maxDays !== undefined && (!Number.isSafeInteger(maxDays) || maxDays < 1)) throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  const snapshots = join(root, SNAPSHOTS);
  cleanArchiveStaging(snapshots);
  const all = inputsOf(root), old = readArchiveStatus(root);
  if (!all.length) return old;
  const last = all.at(-1)!.day, kept = maxDays === undefined ? all : all.filter(r => (last - r.day) / DAY_MS < maxDays);
  const names = kept.map(d => d.name), generation = sha(`rtb-orderflow-hlmx-v1\n${names.join('\n')}`);
  const expire = (): void => {
    const keep = new Set(names);
    for (const d of all) if (!keep.has(d.name)) unlinkSync(join(root, DAYS, d.name));
  };
  const pruneInputs = () => archiveCleanup('order-flow input retention', expire);
  if (old?.generation === generation && existsSync(join(snapshots, generation, 'btc/latest.json'))) { pruneInputs(); return old; }
  mkdirSync(snapshots, { recursive: true });
  const stage = mkdtempSync(join(snapshots, 'staging-'));
  const put = (relative: string, bytes: Uint8Array): void => {
    const path = join(stage, relative);
    mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes, { flag: 'wx' });
    tileBytes += bytes.byteLength;
  };
  let tileBytes = 0, firstChart = Infinity, lastChart = -Infinity;
  const chartAt = (day: number, path: string): void => {
    if (!path.startsWith('btc/m1/')) { firstChart = Math.min(firstChart, day); lastChart = Math.max(lastChart, day); }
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
          try { linkSync(prior, path); } catch { copyFileSync(prior, path); }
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
    put('btc/latest.json', Buffer.from(JSON.stringify({ v: 1, coin: 'BTC',
      first: Number.isFinite(firstChart) ? firstChart : null, through: Number.isFinite(lastChart) ? lastChart + DAY_MS : null,
      sets: ORDER_SETS, markets: ids, generation }) + '\n'));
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

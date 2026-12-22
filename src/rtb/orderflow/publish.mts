import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DAY_MS } from '../archive/build-tiles.mts';
import { ARCHIVE_POINTER, missing, readArchiveStatus, SNAPSHOTS, type PublishedArchive } from '../archive/location.mts';
import { archiveAvailableBytes, archiveCleanup, assertArchiveSpace, atomicWrite, cleanArchiveStaging, pruneSnapshots, utcDay } from '../archive/publish.mts';
import { decodeOrderDay, encodeOrderDay, ORDER_SECTIONS, type OrderflowDay, type OrderflowSection } from './day.mts';
import { ORDER_SETS, writeOrderflowFiles } from './chart-writer.mts';

// New inputs embed a per-day monotonic sequence before the content digest; legacy inputs without one are sequence 0.
export const ORDER_INPUT = /^(\d{4}-\d{2}-\d{2})\.(?:([0-9]{1,15})\.)?([a-f0-9]{64})\.rto\.gz$/;
const DAYS = 'days', HOUR = 3_600_000;
interface Input { name: string; day: number; hash: string; seq: number }
interface Resolved { input: Input; day: OrderflowDay }
const sha = (v: string | Uint8Array): string => createHash('sha256').update(v).digest('hex');
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);
const isLossyReplacement = (error: unknown): boolean =>
  error instanceof Error && error.message.startsWith('Order-flow archive refuses lossy replacement');

const liquidationMinute = (row: OrderflowDay['liquidations'][number]): string => `${row.id}|${Math.floor(row.t / 60_000)}`;
function sectionKeys(day: OrderflowDay): Map<OrderflowSection, Set<string>> {
  return new Map<OrderflowSection, Set<string>>([
    ['footprint', new Set(day.footprint.map(row => `${row.inst}|${row.t}`))],
    ['flow', new Set(day.flow.map(row => `${row.inst}|${row.t}`))],
    ['prints', new Set(day.prints.map(row => `${row.id}|${row.t}|${row.side}|${row.price}|${row.usd}|${row.lo ?? ''}|${row.hi ?? ''}|${row.n ?? ''}`))],
    ['liquidations', new Set(day.liquidations.map(row => row.t + '|' + row.id))],
    ['absorption', new Set(day.absorption.map(row => `${row.id}|${row.t0}|${row.side}|${row.price}`))],
    ['absorptionMinutes', new Set(day.absorptionMinutes.map(row => `${row.id}|${row.t}`))],
    ['coverage', new Set(day.coverage.map(row => `${row.inst}|${row.metric}|${row.from}|${row.to}|${row.kind}`))],
    ['oi', new Set(day.oi.map(row => `${row.instrument_id}|${row.interval_ms}|${row.bucket_start}|${row.bucket_end}`))],
  ]);
}

/** Refuse a replacement that loses a record kind, row key or liquidation instrument-minute the predecessor held. */
export function assertOrderDayNotLossy(previous: OrderflowDay, next: OrderflowDay): void {
  if (previous.day !== next.day) throw new Error('Order-flow day does not match the predecessor');
  const missing: string[] = [], before = sectionKeys(previous), after = sectionKeys(next);
  for (const section of ORDER_SECTIONS) {
    if (previous[section].length > 0 && next[section].length === 0) missing.push(`${section}(record kind)`);
    if (section === 'liquidations') continue;
    const nowKeys = after.get(section)!;
    for (const key of before.get(section)!) if (!nowKeys.has(key)) { missing.push(`${section}:${key}`); break; }
  }
  const afterMinutes = new Set(next.liquidations.map(liquidationMinute));
  const beforeMinutes = new Set([
    ...previous.liquidations.map(liquidationMinute),
    ...(previous.terminalLiquidations ?? []).map(liquidationMinute),
  ]);
  for (const minute of beforeMinutes) {
    if (!afterMinutes.has(minute)) { missing.push(`liquidations:${minute}`); break; }
  }
  if (missing.length) throw new Error(`Order-flow archive refuses lossy replacement for ${utcDay(next.day)}: missing ${missing.join(', ')}`);
}

function inputFromName(name: string): Input | null {
  const m = ORDER_INPUT.exec(name);
  if (!m) return null;
  const day = Date.parse(m[1]!);
  if (!Number.isFinite(day) || utcDay(day) !== m[1]) return null;
  return { name, day, hash: m[3]!, seq: m[2] === undefined ? 0 : Number(m[2]) };
}

function scanInputs(root: string): Input[] {
  const out: Input[] = [];
  try {
    for (const f of readdirSync(join(root, DAYS), { withFileTypes: true })) {
      const input = f.isFile() ? inputFromName(f.name) : null;
      if (!input) continue;
      out.push(input);
    }
  } catch (e) { if (!missing(e)) throw e; }
  out.sort((a, b) => a.day - b.day || a.seq - b.seq || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

function rankInputs(list: readonly Input[], publishedNames: ReadonlySet<string>): Input[] {
  return [...list].sort((a, b) => {
    const seq = b.seq - a.seq;
    if (seq) return seq;
    const pub = Number(publishedNames.has(b.name)) - Number(publishedNames.has(a.name));
    if (pub) return pub;
    return a.name < b.name ? 1 : a.name > b.name ? -1 : 0;
  });
}

function readInputStrict(root: string, input: Input, label = 'input'): OrderflowDay {
  let bytes: Buffer;
  try { bytes = readFileSync(join(root, DAYS, input.name)); }
  catch (error) { throw new Error(`Order-flow ${label} input cannot be read: ${input.name}: ${errorMessage(error)}`); }
  if (sha(bytes) !== input.hash) throw new Error(`Order-flow ${label} checksum mismatch: ${input.name}`);
  let day: OrderflowDay;
  try { day = decodeOrderDay(bytes); }
  catch (error) { throw new Error(`Order-flow ${label} input cannot be decoded: ${input.name}: ${errorMessage(error)}`); }
  if (day.day !== input.day) throw new Error(`Order-flow ${label} input day does not match its filename: ${input.name}`);
  return day;
}

/**
 * Select the highest-sequence input for one day that reads/validates and is a superset of every lower readable input.
 * Unreadable or lossy candidates are logged and skipped; the day itself is isolated from every other day.
 */
function resolveDay(root: string, day: number, list: readonly Input[], publishedNames: ReadonlySet<string>): Resolved | null {
  const ranked = rankInputs(list, publishedNames), readable: Resolved[] = [];
  for (const input of ranked) {
    try { readable.push({ input, day: readInputStrict(root, input) }); }
    catch (error) { console.warn(`Order-flow archive: ignoring unreadable input ${input.name}: ${errorMessage(error)}`); }
  }
  for (let i = 0; i < readable.length; i++) {
    const candidate = readable[i]!;
    let lossy = false;
    for (let j = i + 1; j < readable.length && !lossy; j++) {
      try { assertOrderDayNotLossy(readable[j]!.day, candidate.day); }
      catch (error) {
        if (!isLossyReplacement(error)) throw error;
        console.warn(`Order-flow archive: ignoring lossy input ${candidate.input.name}: ${errorMessage(error)}`);
        lossy = true;
      }
    }
    if (!lossy) return candidate;
  }
  console.warn(`Order-flow archive: skipping ${utcDay(day)}: no readable, non-lossy input`);
  return null;
}

function publishedInputs(status: PublishedArchive | null): Input[] {
  return (status?.inputs ?? []).flatMap(name => inputFromName(name) ?? []);
}

function statusOrNull(root: string): PublishedArchive | null {
  try { return readArchiveStatus(root); }
  catch { return null; }
}

/** Days that currently have at least one input filename on disk (validated when read). */
export function orderDays(root: string): ReadonlySet<number> { return new Set(scanInputs(root).map(r => r.day)); }

/** An importer feeds the same typed input after composing a UTC day; updating a live-owned day is not implicit unless `replace` is requested. */
export function writeOrderDay(root: string, input: OrderflowDay, options: { replace?: boolean } = {}): number {
  if (input.day + DAY_MS > Date.now() || !ORDER_SECTIONS.some(k => input[k].length)) throw new Error('Order-flow archive accepts only observed, completed UTC days');
  const bytes = encodeOrderDay(input), hash = sha(bytes);
  const status = readArchiveStatus(root);
  const published = publishedInputs(status).filter(record => record.day === input.day);
  const active = scanInputs(root).filter(record => record.day === input.day);
  const predecessors = new Map<string, Resolved>();
  for (const prior of published) {
    if (!predecessors.has(prior.name)) predecessors.set(prior.name, { input: prior, day: readInputStrict(root, prior, 'published predecessor') });
  }
  for (const prior of active) {
    if (!predecessors.has(prior.name)) predecessors.set(prior.name, { input: prior, day: readInputStrict(root, prior, 'predecessor') });
  }
  const publishedNames = new Set(published.map(record => record.name));
  const ranked = rankInputs([...predecessors.values()].map(record => record.input), publishedNames);
  const selected = ranked[0] ? predecessors.get(ranked[0]!.name)! : null;
  if (selected && selected.input.hash === hash) return bytes.length;
  if (predecessors.size) {
    if (!options.replace) throw new Error('Order-flow day already has different inputs');
    for (const prior of predecessors.values()) assertOrderDayNotLossy(prior.day, input);
  }
  const nextSeq = Math.max(0, ...active.map(record => record.seq), ...published.map(record => record.seq)) + 1;
  const days = join(root, DAYS), name = `${utcDay(input.day)}.${nextSeq}.${hash}.rto.gz`;
  mkdirSync(days, { recursive: true });
  atomicWrite(join(days, name), bytes);
  return bytes.length;
}

/** The selected (highest valid non-lossy) exact day input for a UTC day, or null when none validates. */
export function readOrderDay(root: string, day: number): OrderflowDay | null {
  const list = scanInputs(root).filter(record => record.day === day);
  if (!list.length) return null;
  const published = publishedInputs(statusOrNull(root)).filter(record => record.day === day);
  const chosen = resolveDay(root, day, list, new Set(published.map(record => record.name)));
  if (!chosen) return null;
  if (list.length > 1 && !published.some(record => record.name === chosen.input.name)) {
    console.warn(`Order-flow archive: multiple inputs for ${utcDay(day)}; using ${chosen.input.name}`);
  }
  return chosen.day;
}

function paths(day: number): string[] {
  return [...Object.entries({ ...ORDER_SETS, m1: HOUR }).flatMap(([set, span]) =>
    Array.from({ length: DAY_MS / span }, (_, i) => `btc/${set}/${day + i * span}.bin`))];
}

/** Stage a new immutable generation, reusing already-published daily assets by hard link where available. Caller holds the writer lock. */
export function publishOrderflow(root: string, maxDays?: number, available: (root: string) => number = archiveAvailableBytes): PublishedArchive | null {
  if (maxDays !== undefined && (!Number.isSafeInteger(maxDays) || maxDays < 1)) throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  const snapshots = join(root, SNAPSHOTS), old = readArchiveStatus(root);
  cleanArchiveStaging(snapshots);
  const raw = scanInputs(root);
  if (!raw.length) return old;
  const byDay = new Map<number, Input[]>();
  for (const input of raw) {
    const list = byDay.get(input.day);
    if (list) list.push(input); else byDay.set(input.day, [input]);
  }
  const days = [...byDay.keys()].sort((a, b) => a - b), last = days.at(-1)!;
  // Apply retention before validating any day, so an unreadable or corrupt older day never blocks newer days.
  const retained = maxDays === undefined ? days : days.filter(day => (last - day) / DAY_MS < maxDays);
  const published = publishedInputs(old);
  const publishedByDay = new Map<number, Input[]>();
  for (const record of published) {
    const list = publishedByDay.get(record.day);
    if (list) list.push(record); else publishedByDay.set(record.day, [record]);
  }
  const selected: Input[] = [];
  for (const day of retained) {
    const chosen = resolveDay(root, day, byDay.get(day)!, new Set((publishedByDay.get(day) ?? []).map(record => record.name)));
    if (!chosen) continue;
    const publishedForDay = publishedByDay.get(day) ?? [];
    if (byDay.get(day)!.length > 1 && !publishedForDay.some(record => record.name === chosen.input.name)) {
      console.warn(`Order-flow archive: multiple inputs for ${utcDay(day)}; using ${chosen.input.name}`);
    }
    selected.push(chosen.input);
  }
  if (!selected.length) {
    console.warn('Order-flow archive: no valid day input retained; keeping previous publication');
    return old;
  }
  const names = selected.map(d => d.name), generation = sha(`rtb-orderflow-hlmx-v1\n${names.join('\n')}`);
  const inputSize = (d: Input): number => { try { return statSync(join(root, DAYS, d.name)).size; } catch { return 0; } };
  // Exact inputs are never deleted, so space accounting includes every input on disk, not only the selected ones.
  const allInputBytes = raw.reduce((sum, d) => sum + inputSize(d), 0);
  if (old?.generation === generation && old.inputBytes === allInputBytes && existsSync(join(snapshots, generation, 'btc/latest.json'))) return old;
  assertArchiveSpace(root, allInputBytes, available);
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
  const books = new Set(old?.books);
  let chartFirst = Infinity, chartLast = -Infinity, allFirst = Infinity, allLast = -Infinity;
  try {
    const oldInputs = new Set(old?.inputs), staged: Input[] = [];
    for (const d of selected) {
      const dayFiles: string[] = [], localBooks: string[] = [];
      const localBounds = new Map<string, { first: number; last: number }>();
      let dayTileBytes = 0, localChartFirst = Infinity, localChartLast = -Infinity, localAllFirst = Infinity, localAllLast = -Infinity;
      const localChartAt = (day: number, path: string): void => {
        if (!path.startsWith('btc/')) return;
        const set = path.split('/')[1]!;
        if (set === 'm1' || !(set in ORDER_SETS)) return;
        const held = localBounds.get(set);
        if (held) { if (day < held.first) held.first = day; if (day > held.last) held.last = day; }
        else localBounds.set(set, { first: day, last: day });
        if (day < localAllFirst) localAllFirst = day;
        if (day > localAllLast) localAllLast = day;
        if (set !== 'cliq') {
          if (day < localChartFirst) localChartFirst = day;
          if (day > localChartLast) localChartLast = day;
        }
      };
      const localPut = (relative: string, bytes: Uint8Array): void => {
        put(relative, bytes);
        dayFiles.push(join(stage, relative));
        dayTileBytes += bytes.byteLength;
      };
      try {
        let reused = false;
        if (old && oldInputs.has(d.name)) {
          for (const p of paths(d.day)) {
            const prior = join(snapshots, old.generation, p);
            if (!existsSync(prior)) continue;
            const path = join(stage, p);
            mkdirSync(dirname(path), { recursive: true });
            try { linkSync(prior, path); } catch { assertArchiveSpace(root, statSync(prior).size, available); copyFileSync(prior, path); }
            const size = statSync(path).size;
            tileBytes += size; dayTileBytes += size; dayFiles.push(path);
            localChartAt(d.day, p); reused = true;
          }
        }
        if (!reused) {
          const bytes = readFileSync(join(root, DAYS, d.name));
          if (sha(bytes) !== d.hash) throw new Error(`Order-flow day checksum mismatch: ${d.name}`);
          const input = decodeOrderDay(bytes);
          if (input.day !== d.day) throw new Error('Order-flow day does not match its filename');
          for (const r of [...input.footprint, ...input.flow, ...input.coverage]) localBooks.push(r.inst);
          for (const r of [...input.prints, ...input.liquidations, ...input.absorption, ...input.absorptionMinutes]) localBooks.push(r.id);
          for (const r of input.oi) localBooks.push(r.instrument_id);
          writeOrderflowFiles(input, (p, bytes) => { localChartAt(d.day, p); localPut(p, bytes); });
        }
        for (const [set, held] of localBounds) {
          const global = bounds.get(set);
          if (global) { if (held.first < global.first) global.first = held.first; if (held.last > global.last) global.last = held.last; }
          else bounds.set(set, { first: held.first, last: held.last });
        }
        if (localAllFirst < allFirst) allFirst = localAllFirst;
        if (localAllLast > allLast) allLast = localAllLast;
        if (localChartFirst < chartFirst) chartFirst = localChartFirst;
        if (localChartLast > chartLast) chartLast = localChartLast;
        for (const book of localBooks) books.add(book);
        staged.push(d);
      } catch (error) {
        for (const file of dayFiles) { try { rmSync(file, { force: true }); } catch { /* leave for staging cleanup */ } }
        tileBytes -= dayTileBytes;
        console.warn(`Order-flow archive: skipping ${utcDay(d.day)} (${d.name}): ${errorMessage(error)}`);
      }
    }
    if (!staged.length) {
      console.warn('Order-flow archive: no day could be staged; keeping previous publication');
      return old;
    }
    const stagedNames = staged.map(d => d.name), stagedGeneration = sha(`rtb-orderflow-hlmx-v1\n${stagedNames.join('\n')}`);
    const first = staged[0]!.day, ids = [...books].sort();
    const firstDay = Number.isFinite(chartFirst) ? chartFirst : allFirst;
    const setBounds: Record<string, { first: number; last: number }> = {};
    for (const set of Object.keys(ORDER_SETS)) {
      const held = bounds.get(set);
      setBounds[set] = held ? { first: held.first, last: held.last + DAY_MS } : { first: 0, last: 0 };
    }
    put('btc/latest.json', Buffer.from(JSON.stringify({ v: 1, coin: 'BTC',
      first: Number.isFinite(firstDay) ? firstDay : null, through: Number.isFinite(allLast) ? allLast + DAY_MS : null,
      sets: ORDER_SETS, bounds: setBounds, markets: ids, generation: stagedGeneration }) + '\n'));
    const next: PublishedArchive = { v: 1, generation: stagedGeneration, first: utcDay(first), last: utcDay(staged.at(-1)!.day),
      inputs: stagedNames, books: ids, tileBytes, inputBytes: allInputBytes };
    const final = join(snapshots, stagedGeneration);
    if (!existsSync(final)) renameSync(stage, final);
    atomicWrite(join(root, ARCHIVE_POINTER), `${JSON.stringify(next)}\n`);
    archiveCleanup('order-flow snapshot retention', () => pruneSnapshots(snapshots, stagedGeneration, old?.generation));
    return next;
  } finally { archiveCleanup('order-flow staging cleanup', () => rmSync(stage, { recursive: true, force: true })); }
}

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
interface Resolved { input: Input; day: OrderflowDay; assets: string[]; bytes: Buffer }
interface Candidate { input: Input; assets: string[]; bytes: Buffer | null }
// Candidates that will be rendered keep their validated compressed bytes up to this total in the present ascending-day
// resolution order; beyond it staging reads the exact input from disk again with a short bounded retry for EBUSY/EPERM/EACCES.
const KEPT_INPUT_BYTES_BUDGET = 1 << 30;
const sha = (v: string | Uint8Array): string => createHash('sha256').update(v).digest('hex');
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);
const isLossyReplacement = (error: unknown): boolean =>
  error instanceof Error && error.message.startsWith('Order-flow archive refuses lossy replacement');

const liquidationMinute = (row: OrderflowDay['liquidations'][number]): string => `${row.id}|${Math.floor(row.t / 60_000)}`;
function countsOf(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}
function sectionCounts(day: OrderflowDay): Map<OrderflowSection, Map<string, number>> {
  return new Map<OrderflowSection, Map<string, number>>([
    ['footprint', countsOf(day.footprint.map(row => `${row.inst}|${row.t}`))],
    ['flow', countsOf(day.flow.map(row => `${row.inst}|${row.t}`))],
    ['prints', countsOf(day.prints.map(row => `${row.id}|${row.t}|${row.side}|${row.price}|${row.usd}|${row.lo ?? ''}|${row.hi ?? ''}|${row.n ?? ''}`))],
    ['liquidations', countsOf(day.liquidations.map(row => row.t + '|' + row.id))],
    ['absorption', countsOf(day.absorption.map(row => `${row.id}|${row.t0}|${row.side}|${row.price}`))],
    ['absorptionMinutes', countsOf(day.absorptionMinutes.map(row => `${row.id}|${row.t}`))],
    ['coverage', countsOf(day.coverage.map(row => `${row.inst}|${row.metric}|${row.from}|${row.to}|${row.kind}`))],
    ['oi', countsOf(day.oi.map(row => `${row.instrument_id}|${row.interval_ms}|${row.bucket_start}|${row.bucket_end}`))],
  ]);
}

/** Refuse a replacement that loses a record kind, row key occurrence or liquidation instrument-minute the predecessor held. */
export function assertOrderDayNotLossy(previous: OrderflowDay, next: OrderflowDay): void {
  if (previous.day !== next.day) throw new Error('Order-flow day does not match the predecessor');
  const missing: string[] = [], before = sectionCounts(previous), after = sectionCounts(next);
  for (const section of ORDER_SECTIONS) {
    if (previous[section].length > 0 && next[section].length === 0) missing.push(`${section}(record kind)`);
    if (section === 'liquidations') continue;
    const nowKeys = after.get(section)!;
    for (const [key, count] of before.get(section)!) {
      if ((nowKeys.get(key) ?? 0) < count) { missing.push(`${section}:${key}`); break; }
    }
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

function rankInputsAscending(list: readonly Input[], publishedNames: ReadonlySet<string>): Input[] {
  return [...list].sort((a, b) => {
    const seq = a.seq - b.seq;
    if (seq) return seq;
    const pub = Number(publishedNames.has(b.name)) - Number(publishedNames.has(a.name));
    if (pub) return pub;
    return a.name < b.name ? 1 : a.name > b.name ? -1 : 0;
  });
}

function readInputFileWithRetry(path: string): Buffer {
  for (let attempt = 0; ; attempt++) {
    try { return readFileSync(path); }
    catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? (error as { code?: unknown }).code : undefined;
      if (attempt >= 3 || (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES')) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * 2 ** attempt);
    }
  }
}

function decodeInputStrict(input: Input, bytes: Buffer, label = 'input'): OrderflowDay {
  if (sha(bytes) !== input.hash) throw new Error(`Order-flow ${label} checksum mismatch: ${input.name}`);
  let day: OrderflowDay;
  try { day = decodeOrderDay(bytes); }
  catch (error) { throw new Error(`Order-flow ${label} input cannot be decoded: ${input.name}: ${errorMessage(error)}`); }
  if (day.day !== input.day) throw new Error(`Order-flow ${label} input day does not match its filename: ${input.name}`);
  return day;
}

function readInputStrict(root: string, input: Input, label = 'input', retry = false): { day: OrderflowDay; bytes: Buffer } {
  const path = join(root, DAYS, input.name);
  let bytes: Buffer;
  try { bytes = retry ? readInputFileWithRetry(path) : readFileSync(path); }
  catch (error) { throw new Error(`Order-flow ${label} input cannot be read: ${input.name}: ${errorMessage(error)}`); }
  return { day: decodeInputStrict(input, bytes, label), bytes };
}

function expectedAssets(day: OrderflowDay): string[] {
  const relative: string[] = [];
  writeOrderflowFiles(day, path => { relative.push(path); });
  return relative;
}

function tryReadRender(root: string, input: Input): { ok: true; day: OrderflowDay; assets: string[]; bytes: Buffer } | { ok: false; error: unknown } {
  let day: OrderflowDay, bytes: Buffer;
  try { const read = readInputStrict(root, input); day = read.day; bytes = read.bytes; }
  catch (error) {
    console.warn(`Order-flow archive: ignoring unreadable input ${input.name}: ${errorMessage(error)}`);
    return { ok: false, error };
  }
  let assets: string[];
  try { assets = expectedAssets(day); }
  catch (error) {
    console.warn(`Order-flow archive: ignoring unrenderable input ${input.name}: ${errorMessage(error)}`);
    return { ok: false, error };
  }
  return { ok: true, day, assets, bytes };
}

function tryCandidate(root: string, input: Input, reference: OrderflowDay): Resolved | null {
  const attempt = tryReadRender(root, input);
  if (!attempt.ok) return null;
  try { assertOrderDayNotLossy(reference, attempt.day); }
  catch (error) {
    if (!isLossyReplacement(error)) throw error;
    console.warn(`Order-flow archive: ignoring lossy input ${input.name}: ${errorMessage(error)}`);
    return null;
  }
  return { input, day: attempt.day, assets: attempt.assets, bytes: attempt.bytes };
}

type DayResolution =
  | { kind: 'selected'; input: Input; day: OrderflowDay; chain: Candidate[] }
  | { kind: 'keep'; input: Input; error: unknown }
  | { kind: 'none'; error?: unknown };

/**
 * Resolve one day's reference as a superset chain. The anchor is the day's last-ever-published input when one
 * exists, else its lowest-sequence readable, renderable input. Higher sequences are adopted only when they read,
 * render and are multiset supersets of the currently adopted input; rejected intermediates never constrain later
 * sequences. If a published anchor cannot be read or rendered its existing delivery is kept untouched.
 */
function resolveDay(root: string, day: number, list: readonly Input[], anchor: Input | undefined,
  keepBytes?: (input: Input, assets: string[], bytes: Buffer) => Buffer | null): DayResolution {
  const publishedNames = new Set(anchor ? [anchor.name] : []);
  const ranked = rankInputsAscending(list, publishedNames);
  if (anchor) {
    let currentDay: OrderflowDay, anchorAssets: string[], anchorBytes: Buffer | null;
    try {
      const read = readInputStrict(root, anchor, 'published input');
      currentDay = read.day;
      anchorAssets = expectedAssets(currentDay);
      anchorBytes = keepBytes ? keepBytes(anchor, anchorAssets, read.bytes) : null;
    }
    catch (error) {
      console.warn(`Order-flow archive: keeping published input ${anchor.name} for ${utcDay(day)}: ${errorMessage(error)}`);
      return { kind: 'keep', input: anchor, error };
    }
    let currentInput = anchor;
    const chain: Candidate[] = [{ input: anchor, assets: anchorAssets, bytes: anchorBytes }];
    for (const input of ranked) {
      if (input.name === anchor.name || input.seq <= currentInput.seq) continue;
      const chosen = tryCandidate(root, input, currentDay);
      if (chosen) {
        currentInput = chosen.input; currentDay = chosen.day;
        chain.push({ input: chosen.input, assets: chosen.assets, bytes: keepBytes ? keepBytes(chosen.input, chosen.assets, chosen.bytes) : null });
      }
    }
    return { kind: 'selected', input: currentInput, day: currentDay, chain };
  }
  let currentInput: Input | null = null, currentDay: OrderflowDay | null = null, failure: unknown;
  const chain: Candidate[] = [];
  for (const input of ranked) {
    if (currentInput && currentDay) {
      if (input.seq <= currentInput.seq) continue;
      const chosen = tryCandidate(root, input, currentDay);
      if (chosen) {
        currentInput = chosen.input; currentDay = chosen.day;
        chain.push({ input: chosen.input, assets: chosen.assets, bytes: keepBytes ? keepBytes(chosen.input, chosen.assets, chosen.bytes) : null });
      }
      continue;
    }
    const attempt = tryReadRender(root, input);
    if (!attempt.ok) { failure = attempt.error; continue; }
    currentInput = input; currentDay = attempt.day;
    chain.push({ input, assets: attempt.assets, bytes: keepBytes ? keepBytes(input, attempt.assets, attempt.bytes) : null });
  }
  if (!currentInput || !currentDay) return { kind: 'none', error: failure };
  return { kind: 'selected', input: currentInput, day: currentDay, chain };
}
function publishedInputs(status: PublishedArchive | null): Input[] {
  return (status?.inputs ?? []).flatMap(name => inputFromName(name) ?? []);
}

function statusOrNull(root: string): PublishedArchive | null {
  try { return readArchiveStatus(root); }
  catch { return null; }
}

const ANCHORS = 'anchors.json';
interface AnchorsFile { v: 1; days: Record<string, string> }

function readAnchorsFile(root: string): Map<number, Input> {
  let raw: string;
  try { raw = readFileSync(join(root, ANCHORS), 'utf8'); }
  catch (error) { if (missing(error)) return new Map(); throw error; }
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid order-flow archive anchors');
  const record = parsed as { v?: unknown; days?: unknown };
  if (record.v !== 1 || !record.days || typeof record.days !== 'object' || Array.isArray(record.days)) throw new Error('Invalid order-flow archive anchors');
  const out = new Map<number, Input>();
  for (const [date, name] of Object.entries(record.days as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof name !== 'string') throw new Error('Invalid order-flow archive anchors');
    const input = inputFromName(name);
    if (!input || utcDay(input.day) !== date) throw new Error('Invalid order-flow archive anchors');
    out.set(input.day, input);
  }
  return out;
}

/** Last-ever-published inputs persist in anchors.json beside current.json, seeded from current.json for older archives. */
function anchorsFor(root: string): Map<number, Input> {
  const anchors = readAnchorsFile(root);
  const byDay = new Map<number, Input[]>();
  for (const input of publishedInputs(statusOrNull(root))) {
    const list = byDay.get(input.day);
    if (list) list.push(input); else byDay.set(input.day, [input]);
  }
  for (const [day, list] of byDay) {
    const current = rankInputs(list, new Set(list.map(record => record.name)))[0]!;
    const prior = anchors.get(day);
    if (!prior || current.seq >= prior.seq) anchors.set(day, current);
  }
  return anchors;
}

function anchorsJson(anchors: ReadonlyMap<number, Input>): string {
  const days: Record<string, string> = {};
  for (const input of [...anchors.values()].sort((a, b) => a.day - b.day)) days[utcDay(input.day)] = input.name;
  const file: AnchorsFile = { v: 1, days };
  return `${JSON.stringify(file)}\n`;
}

/** Days that currently have at least one input filename on disk (validated when read). */
export function orderDays(root: string): ReadonlySet<number> { return new Set(scanInputs(root).map(r => r.day)); }

/** An importer feeds the same typed input after composing a UTC day; updating a live-owned day is not implicit unless `replace` is requested. */
export function writeOrderDay(root: string, input: OrderflowDay, options: { replace?: boolean; available?: (root: string) => number } = {}): number {
  if (input.day + DAY_MS > Date.now() || !ORDER_SECTIONS.some(k => input[k].length)) throw new Error('Order-flow archive accepts only observed, completed UTC days');
  const bytes = encodeOrderDay(input), hash = sha(bytes);
  const status = readArchiveStatus(root);
  const published = publishedInputs(status).filter(record => record.day === input.day);
  const active = scanInputs(root).filter(record => record.day === input.day);
  const anchor = anchorsFor(root).get(input.day);
  const resolution = resolveDay(root, input.day, active, anchor);
  let predecessor: { input: Input; day: OrderflowDay } | null = null;
  if (resolution.kind === 'selected') predecessor = { input: resolution.input, day: resolution.day };
  else if (resolution.kind === 'keep') {
    throw new Error(`Order-flow predecessor input cannot be read or validated: ${resolution.input.name}: ${errorMessage(resolution.error)}`);
  } else if (active.length || anchor) {
    throw new Error(`Order-flow predecessor input cannot be read or validated${resolution.error === undefined ? '' : `: ${errorMessage(resolution.error)}`}`);
  }
  if (predecessor && predecessor.input.hash === hash) return bytes.length;
  if (predecessor) {
    if (!options.replace) throw new Error('Order-flow day already has different inputs');
    assertOrderDayNotLossy(predecessor.day, input);
  }
  const nextSeq = Math.max(0, ...active.map(record => record.seq), ...(anchor ? [anchor.seq] : []), ...published.map(record => record.seq)) + 1;
  const days = join(root, DAYS), name = `${utcDay(input.day)}.${nextSeq}.${hash}.rto.gz`;
  mkdirSync(days, { recursive: true });
  assertArchiveSpace(root, bytes.length, options.available);
  atomicWrite(join(days, name), bytes);
  return bytes.length;
}
/** The selected day for a UTC day, or null when no valid renderable input can be selected. */
export function readOrderDay(root: string, day: number): OrderflowDay | null {
  const list = scanInputs(root).filter(record => record.day === day);
  const publishedAll = publishedInputs(statusOrNull(root)).filter(record => record.day === day);
  const anchor = anchorsFor(root).get(day);
  if (!list.length && !anchor) return null;
  const chosen = resolveDay(root, day, list, anchor);
  if (chosen.kind !== 'selected') return null;
  if (list.length > 1 && !publishedAll.some(record => record.name === chosen.input.name)) {
    console.warn(`Order-flow archive: multiple inputs for ${utcDay(day)}; using ${chosen.input.name}`);
  }
  return chosen.day;
}
function paths(day: number): string[] {
  return [...Object.entries({ ...ORDER_SETS, m1: HOUR }).flatMap(([set, span]) =>
    Array.from({ length: DAY_MS / span }, (_, i) => `btc/${set}/${day + i * span}.bin`))];
}

/** Stage a new immutable generation, reusing already-published daily assets by hard link where available. Caller holds the writer lock. */
export function publishOrderflow(root: string, maxDays?: number, available: (root: string) => number = archiveAvailableBytes, keptBytesBudget = KEPT_INPUT_BYTES_BUDGET): PublishedArchive | null {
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
  const published = publishedInputs(old);
  const publishedByDay = new Map<number, Input[]>();
  for (const record of published) {
    const list = publishedByDay.get(record.day);
    if (list) list.push(record); else publishedByDay.set(record.day, [record]);
  }
  const anchors = anchorsFor(root);
  const oldInputs = new Set(old?.inputs), oldBase = old ? join(snapshots, old.generation) : null;
  let keptInputBytes = 0;
  const keepBytes = (input: Input, assets: string[], bytes: Buffer): Buffer | null => {
    if (oldBase && oldInputs.has(input.name) && assets.every(relative => existsSync(join(oldBase, relative)))) return null;
    if (keptInputBytes + bytes.byteLength > keptBytesBudget) return null;
    keptInputBytes += bytes.byteLength;
    return bytes;
  };
  interface StageCandidate { input: Input; assets: string[] | null; bytes: Buffer | null }
  interface PublishEntry { day: number; input: Input; candidates: StageCandidate[] }
  const entries: PublishEntry[] = [];
  const candidateDays = [...new Set([...byDay.keys(), ...anchors.keys()])].sort((a, b) => a - b);
  for (const day of candidateDays) {
    const list = byDay.get(day) ?? [];
    const resolution = resolveDay(root, day, list, anchors.get(day), keepBytes);
    if (resolution.kind === 'none') {
      console.warn(`Order-flow archive: skipping ${utcDay(day)}: no readable, renderable input`);
      continue;
    }
    const publishedForDay = publishedByDay.get(day) ?? [];
    if (list.length > 1 && !publishedForDay.some(record => record.name === resolution.input.name)) {
      console.warn(`Order-flow archive: multiple inputs for ${utcDay(day)}; using ${resolution.input.name}`);
    }
    const candidates: StageCandidate[] = resolution.kind === 'selected'
      ? [...resolution.chain].reverse().map(item => ({ input: item.input, assets: item.assets, bytes: item.bytes }))
      : [{ input: resolution.input, assets: null, bytes: null }];
    entries.push({ day, input: resolution.input, candidates });
  }
  if (!entries.length) {
    console.warn('Order-flow archive: no valid day input retained; keeping previous publication');
    return old;
  }
  // Retention is anchored to validated/kept days, never to an unvalidated filename.
  const anchor = Math.max(...entries.map(entry => entry.day));
  const retained = maxDays === undefined ? entries : entries.filter(entry => (anchor - entry.day) / DAY_MS < maxDays);
  if (!retained.length) {
    console.warn('Order-flow archive: no valid day input retained; keeping previous publication');
    return old;
  }
  const retainedSet = new Set(retained);
  for (const entry of entries) if (!retainedSet.has(entry)) for (const candidate of entry.candidates) candidate.bytes = null;
  const names = retained.map(entry => entry.input.name), generation = sha(`rtb-orderflow-hlmx-v1\n${names.join('\n')}`);
  const inputSize = (d: Input): number => { try { return statSync(join(root, DAYS, d.name)).size; } catch { return 0; } };
  // Exact inputs are never deleted, so published metadata still counts every input on disk; only new staged bytes consume space.
  const allInputBytes = raw.reduce((sum, d) => sum + inputSize(d), 0);
  const snapshotComplete = (generation: string): boolean => {
    const base = join(snapshots, generation);
    if (!existsSync(join(base, 'btc/latest.json'))) return false;
    for (const entry of retained) {
      const assets = entry.candidates[0]?.assets;
      if (!assets) continue;
      if (!assets.every(relative => existsSync(join(base, relative)))) return false;
    }
    return true;
  };
  if (old?.generation === generation && old.inputBytes === allInputBytes && snapshotComplete(generation)) return old;
  assertArchiveSpace(root, 0, available);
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
    const staged: Input[] = [];
    interface StagedDay {
      localBooks: string[];
      localBounds: Map<string, { first: number; last: number }>;
      localChartFirst: number; localChartLast: number; localAllFirst: number; localAllLast: number;
    }
    const stageOne = (candidate: StageCandidate): StagedDay => {
      const d = candidate.input; let kept = candidate.bytes; candidate.bytes = null;
      const files: string[] = [], localBooks: string[] = [];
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
        files.push(join(stage, relative));
        dayTileBytes += bytes.byteLength;
      };
      try {
        let reused = false;
        if (old && oldInputs.has(d.name)) {
          const expected = candidate.assets ??
            paths(d.day).filter(prior => existsSync(join(snapshots, old.generation, prior)));
          const complete = (candidate.assets !== null || expected.length > 0) &&
            expected.every(prior => existsSync(join(snapshots, old.generation, prior)));
          if (complete) {
            kept = null;
            for (const p of expected) {
              const prior = join(snapshots, old.generation, p);
              const path = join(stage, p);
              mkdirSync(dirname(path), { recursive: true });
              try { linkSync(prior, path); } catch { assertArchiveSpace(root, statSync(prior).size, available); copyFileSync(prior, path); }
              const size = statSync(path).size;
              tileBytes += size; dayTileBytes += size; files.push(path);
              localChartAt(d.day, p);
            }
            reused = true;
          }
        }
        if (!reused) {
          if (candidate.assets === null) throw new Error(`Order-flow published delivery for ${d.name} is unavailable to reuse`);
          let input: OrderflowDay;
          if (kept) { input = decodeInputStrict(d, kept); kept = null; }
          else input = readInputStrict(root, d, 'input', true).day;
          for (const r of [...input.footprint, ...input.flow, ...input.coverage]) localBooks.push(r.inst);
          for (const r of [...input.prints, ...input.liquidations, ...input.absorption, ...input.absorptionMinutes]) localBooks.push(r.id);
          for (const r of input.oi) localBooks.push(r.instrument_id);
          writeOrderflowFiles(input, (p, bytes) => { localChartAt(d.day, p); localPut(p, bytes); });
        }
        return { localBooks, localBounds, localChartFirst, localChartLast, localAllFirst, localAllLast };
      } catch (error) {
        for (const file of files) { try { rmSync(file, { force: true }); } catch { /* leave for staging cleanup */ } }
        tileBytes -= dayTileBytes;
        throw error;
      }
    };
    for (const entry of retained) {
      for (let index = 0; index < entry.candidates.length; index++) {
        const candidate = entry.candidates[index]!;
        try {
          const stagedDay = stageOne(candidate);
          for (const [set, held] of stagedDay.localBounds) {
            const global = bounds.get(set);
            if (global) { if (held.first < global.first) global.first = held.first; if (held.last > global.last) global.last = held.last; }
            else bounds.set(set, { first: held.first, last: held.last });
          }
          if (stagedDay.localAllFirst < allFirst) allFirst = stagedDay.localAllFirst;
          if (stagedDay.localAllLast > allLast) allLast = stagedDay.localAllLast;
          if (stagedDay.localChartFirst < chartFirst) chartFirst = stagedDay.localChartFirst;
          if (stagedDay.localChartLast > chartLast) chartLast = stagedDay.localChartLast;
          for (const book of stagedDay.localBooks) books.add(book);
          staged.push(candidate.input);
          for (const remaining of entry.candidates) remaining.bytes = null;
          break;
        } catch (error) {
          const previous = entry.candidates[index + 1];
          if (previous) {
            console.warn(`Order-flow archive: falling back to ${previous.input.name} for ${utcDay(entry.day)}: ${errorMessage(error)}`);
            continue;
          }
          console.warn(`Order-flow archive: skipping ${utcDay(entry.day)} (${candidate.input.name}): ${errorMessage(error)}`);
        }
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
    const pointerPayload = `${JSON.stringify(next)}\n`;
    for (const input of staged) anchors.set(input.day, input);
    const anchorPayload = anchorsJson(anchors);
    assertArchiveSpace(root, Buffer.byteLength(pointerPayload) + Buffer.byteLength(anchorPayload), available);
    const final = join(snapshots, stagedGeneration);
    if (!existsSync(final)) renameSync(stage, final);
    else {
      const prior = join(snapshots, `incomplete-${stagedGeneration}`);
      renameSync(final, prior);
      try { renameSync(stage, final); }
      catch (error) { try { renameSync(prior, final); } catch { /* leave for staging cleanup */ } throw error; }
      archiveCleanup('order-flow incomplete snapshot cleanup', () => rmSync(prior, { recursive: true, force: true }));
    }
    atomicWrite(join(root, ARCHIVE_POINTER), pointerPayload);
    try {
      atomicWrite(join(root, ANCHORS), anchorPayload);
    } catch (error) {
      console.warn(`Order-flow archive: anchors update failed: ${errorMessage(error)}`);
    }
    archiveCleanup('order-flow snapshot retention', () => pruneSnapshots(snapshots, stagedGeneration, old?.generation));
    return next;
  } finally { archiveCleanup('order-flow staging cleanup', () => rmSync(stage, { recursive: true, force: true })); }
}

import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import { RETENTION_MS } from '../../shared/recorder.ts';
import { emptyOrderDay, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay, type OrderflowSection } from '../orderflow/day.mts';
import { orderDays, publishOrderflow, readOrderDay, writeOrderDay } from '../orderflow/publish.mts';
import { DAY_MS } from './build-tiles.mts';
import { readArchiveStatus, type PublishedArchive } from './location.mts';
import {
  archivedInputDays, assertArchiveSpace, atomicWrite, publishArchive, utcDay, withArchiveLockAsync, writeDaily,
  type DailyKind,
} from './publish.mts';
import { RAW_L2_LIQUIDATIONS_PROVENANCE } from './raw-l2-source.mts';

export interface SourceManifest { checksum: string; bytes?: number; files?: number; ready?: boolean; reason?: string }
export interface DepthDayData { columns: HistoryColumn[] }
export interface CryptoHftReaders {
  depthManifest(day: number): SourceManifest;
  readDepth(day: number): Promise<DepthDayData>;
  liquidationManifest(day: number): SourceManifest;
  readLiquidations(day: number): Promise<readonly Liquidation[]>;
}
export interface CryptoHftImportOptions {
  heatmapRoot: string;
  orderflowRoot: string;
  depthDays: readonly number[];
  liquidationDays: readonly number[];
  readers: CryptoHftReaders;
  maxDays?: number;
  log?: (line: string) => void;
  now?: () => number;
  availableSpace?: (root: string) => number;
  provenanceLiquidations?: string;
  readOnlyRoots?: readonly string[];
  readTimeoutMs?: number;
}
export interface ImportedDayRecord {
  day: string; manifest: string; bytes?: number; minutes?: number; events?: number; totalEvents?: number; input?: string; composed?: boolean; reason?: string;
}
export interface CryptoHftImportResult {
  depth: { imported: ImportedDayRecord[]; skipped: ImportedDayRecord[]; failed: ImportedDayRecord[] };
  liquidations: { imported: ImportedDayRecord[]; skipped: ImportedDayRecord[]; failed: ImportedDayRecord[] };
  heatmap: PublishedArchive | null;
  orderflow: PublishedArchive | null;
  /** Total source days that failed and were left unimported for a later retry. */
  failed: number;
}
interface StateDay { manifest: string; empty?: boolean }
interface ImportState { v: 1; days: Record<string, StateDay> }

const STATE_FILE = 'cryptohft-import.json';
const DEFAULT_READ_TIMEOUT_MS = 45 * 60_000;
const short = (value: string): string => value.length > 12 ? `${value.slice(0, 12)}...` : value;
const completedDay = (day: number): boolean => Number.isSafeInteger(day) && day >= 0 && day % DAY_MS === 0 && day <= 8.64e15 - DAY_MS;
const containsPath = (parent: string, child: string): boolean => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
};
const overlaps = (a: string, b: string): boolean => containsPath(a, b) || containsPath(b, a);

function stateFile(root: string): string { return join(root, STATE_FILE); }
function readState(root: string): ImportState {
  const path = stateFile(root);
  if (!existsSync(path)) return { v: 1, days: {} };
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid CryptoHFT import state');
  const record = raw as Record<string, unknown>;
  if (record.v !== 1 || !record.days || typeof record.days !== 'object' || Array.isArray(record.days)) throw new Error('Invalid CryptoHFT import state');
  const days: Record<string, StateDay> = {};
  for (const [date, value] of Object.entries(record.days as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid CryptoHFT import state day');
    const entry = value as Record<string, unknown>;
    if (typeof entry.manifest !== 'string' || !entry.manifest) throw new Error('Invalid CryptoHFT import state manifest');
    days[date] = { manifest: entry.manifest, ...(entry.empty === true ? { empty: true } : {}) };
  }
  return { v: 1, days };
}
function writeState(root: string, state: ImportState): void {
  atomicWrite(stateFile(root), `${JSON.stringify(state)}\n`);
}
function checkedManifest(manifest: SourceManifest, label: string): SourceManifest {
  if (!manifest || typeof manifest.checksum !== 'string' || !manifest.checksum) throw new Error(`CryptoHFT ${label}: invalid source manifest`);
  return manifest;
}
function retentionCutoff(days: readonly number[], previousLast: string | null | undefined, maxDays: number | undefined): number | null {
  if (maxDays === undefined) return null;
  let last = -Infinity;
  if (previousLast) {
    const parsed = Date.parse(`${previousLast}T00:00:00Z`);
    if (Number.isFinite(parsed)) last = parsed;
  }
  for (const day of days) if (day > last) last = day;
  if (!Number.isFinite(last)) return null;
  return last - (maxDays - 1) * DAY_MS;
}
function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    (timer as { unref?: () => void }).unref?.();
  });
  return Promise.race([promise, deadline]).finally(() => { if (timer) clearTimeout(timer); });
}

function liquidationKey(row: Liquidation): string { return `${row.t}|${row.id}|${row.side}|${row.price}|${row.usd}|${row.reported}|${row.kind}`; }
const sameLiquidations = (a: readonly Liquidation[], b: readonly Liquidation[]): boolean =>
  a.length === b.length && a.every((row, index) => liquidationKey(row) === liquidationKey(b[index]!));
const liquidationMinute = (row: Liquidation): string => `${row.id}|${Math.floor(row.t / 60_000)}`;
const liquidationOrder = (a: Liquidation, b: Liquidation): number =>
  a.t - b.t || (liquidationKey(a) < liquidationKey(b) ? -1 : liquidationKey(a) > liquidationKey(b) ? 1 : 0);

/**
 * Compose imported CryptoHFT liquidations into an order-flow day. Terminal own events win per instrument-minute;
 * other day sections are preserved. Previously imported liquidations are kept unless the current source still covers
 * that instrument-minute, in which case its new events replace the old ones in that minute.
 */
export function mergeLiquidationDay(existing: OrderflowDay | null, day: number, imported: readonly Liquidation[],
  importedProvenance = RAW_L2_LIQUIDATIONS_PROVENANCE): { day: OrderflowDay; changed: boolean } {
  if (!completedDay(day)) throw new Error('Liquidation archive day must be a UTC midnight');
  const sorted = [...imported].sort(liquidationOrder);
  if (!existing) {
    if (!sorted.length) return { day: emptyOrderDay(day, importedProvenance), changed: false };
    const next = emptyOrderDay(day, importedProvenance);
    next.liquidations = sorted;
    return { day: next, changed: true };
  }
  if (existing.day !== day) throw new Error('Existing order-flow day does not match the imported day');
  const terminalOwned = existing.provenance.includes(TERMINAL_ORDERFLOW_PROVENANCE) || existing.terminalLiquidations !== undefined;
  const own = terminalOwned
    ? (existing.terminalLiquidations ?? existing.liquidations)
    : [];
  const ownMinutes = new Set(own.map(liquidationMinute));
  const oldImported = terminalOwned
    ? existing.liquidations.filter(row => !ownMinutes.has(liquidationMinute(row)))
    : existing.liquidations;
  const covered = new Set(sorted.map(liquidationMinute));
  const keptImported = oldImported.filter(row => !covered.has(liquidationMinute(row)));
  const added = sorted.filter(row => !ownMinutes.has(liquidationMinute(row)));
  const liquidations = [...own, ...keptImported, ...added].sort(liquidationOrder);
  if (sameLiquidations(existing.liquidations, liquidations)) return { day: existing, changed: false };
  if (!terminalOwned) return { day: { ...existing, liquidations }, changed: true };
  const provenance = existing.provenance.includes(importedProvenance) ? existing.provenance : `${existing.provenance} + ${importedProvenance}`;
  const provenanceBySection: Partial<Record<OrderflowSection, string>> = {
    ...(existing.provenanceBySection ?? {}),
    footprint: TERMINAL_ORDERFLOW_PROVENANCE, flow: TERMINAL_ORDERFLOW_PROVENANCE, prints: TERMINAL_ORDERFLOW_PROVENANCE,
    absorption: TERMINAL_ORDERFLOW_PROVENANCE, absorptionMinutes: TERMINAL_ORDERFLOW_PROVENANCE,
    coverage: TERMINAL_ORDERFLOW_PROVENANCE, oi: TERMINAL_ORDERFLOW_PROVENANCE,
    liquidations: provenance,
  };
  return { day: { ...existing, liquidations, provenance, provenanceBySection, terminalLiquidations: [...own] }, changed: true };
}

export async function importCryptoHft(options: CryptoHftImportOptions): Promise<CryptoHftImportResult> {
  const { heatmapRoot, orderflowRoot, readers } = options;
  const log = options.log ?? (() => {});
  const now = (options.now ?? Date.now)();
  for (const [label, target] of [['heatmap archive', heatmapRoot], ['order-flow archive', orderflowRoot]] as const) {
    for (const source of options.readOnlyRoots ?? []) {
      if (overlaps(target, source)) throw new Error(`CryptoHFT ${label} must not overlap the read-only source root ${source}`);
    }
  }
  const timeoutMs = options.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS;
  if (!(timeoutMs > 0) || !Number.isFinite(timeoutMs)) throw new Error('CryptoHFT readTimeoutMs must be a positive number');
  const depthDays = [...new Set(options.depthDays)].sort((a, b) => a - b);
  const liquidationDays = [...new Set(options.liquidationDays)].sort((a, b) => a - b);
  for (const day of [...depthDays, ...liquidationDays]) {
    if (!completedDay(day)) throw new Error('CryptoHFT import day must be a UTC midnight');
    if (day + DAY_MS > now) throw new Error(`Refusing to read active or future UTC day ${utcDay(day)}`);
  }
  const provenance = options.provenanceLiquidations ?? RAW_L2_LIQUIDATIONS_PROVENANCE;
  return withArchiveLockAsync(heatmapRoot, () => withArchiveLockAsync(orderflowRoot, async () => {
    if (options.availableSpace) {
      assertArchiveSpace(heatmapRoot, 0, options.availableSpace);
      assertArchiveSpace(orderflowRoot, 0, options.availableSpace);
    } else {
      assertArchiveSpace(heatmapRoot);
      assertArchiveSpace(orderflowRoot);
    }
    const heatState = readState(heatmapRoot), orderState = readState(orderflowRoot);
    const depth = { imported: [] as ImportedDayRecord[], skipped: [] as ImportedDayRecord[], failed: [] as ImportedDayRecord[] };
    const liquidations = { imported: [] as ImportedDayRecord[], skipped: [] as ImportedDayRecord[], failed: [] as ImportedDayRecord[] };
    const depthCutoff = retentionCutoff(depthDays, readArchiveStatus(heatmapRoot)?.last, options.maxDays);
    const liquidationCutoff = retentionCutoff(liquidationDays, readArchiveStatus(orderflowRoot)?.last, options.maxDays);
    for (const day of depthDays) {
      const date = utcDay(day);
      let failedManifest = '';
      try {
        if (depthCutoff !== null && day < depthCutoff) {
          log(`${date} CryptoHFT depth: skipped (outside RTB_ARCHIVE_MAX_DAYS retention)`);
          depth.skipped.push({ day: date, manifest: '', reason: 'outside RTB_ARCHIVE_MAX_DAYS retention' });
          continue;
        }
        const manifest = checkedManifest(readers.depthManifest(day), `depth ${date}`);
        failedManifest = manifest.checksum;
        if (manifest.ready === false) {
          const reason = manifest.reason ?? 'depth conversion completion report missing';
          log(`${date} CryptoHFT depth: skipped (${reason})`);
          depth.skipped.push({ day: date, manifest: manifest.checksum, reason });
          continue;
        }
        const present = archivedInputDays(heatmapRoot, 'cryptohft').has(day);
        const seen = heatState.days[date];
        if (seen && seen.manifest === manifest.checksum && present) {
          log(`${date} CryptoHFT depth: skipped (already imported, manifest ${short(manifest.checksum)})`);
          depth.skipped.push({ day: date, manifest: manifest.checksum, reason: 'already imported' });
          continue;
        }
        const data = await withDeadline(readers.readDepth(day), timeoutMs, `CryptoHFT depth ${date}`);
        if (!data.columns.length) throw new Error(`no observed minutes`);
        const input = writeDailyForImport(heatmapRoot, day, data.columns);
        heatState.days[date] = { manifest: manifest.checksum };
        writeState(heatmapRoot, heatState);
        log(`${date} CryptoHFT depth: ${data.columns.length} minutes, ${input.bytes} bytes exact daily input (manifest ${short(manifest.checksum)})`);
        depth.imported.push({ day: date, manifest: manifest.checksum, bytes: input.bytes, minutes: data.columns.length, input: input.name });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        log(`${date} CryptoHFT depth: skipped: ${reason}`);
        depth.failed.push({ day: date, manifest: failedManifest, reason });
      }
    }
    for (const day of liquidationDays) {
      const date = utcDay(day);
      let failedManifest = '';
      try {
        if (liquidationCutoff !== null && day < liquidationCutoff) {
          log(`${date} CryptoHFT liquidations: skipped (outside RTB_ARCHIVE_MAX_DAYS retention)`);
          liquidations.skipped.push({ day: date, manifest: '', reason: 'outside RTB_ARCHIVE_MAX_DAYS retention' });
          continue;
        }
        const manifest = checkedManifest(readers.liquidationManifest(day), `liquidations ${date}`);
        failedManifest = manifest.checksum;
        const present = orderDays(orderflowRoot).has(day);
        const seen = orderState.days[date];
        if (seen && seen.manifest === manifest.checksum && (present || seen.empty === true)) {
          log(`${date} CryptoHFT liquidations: skipped (already imported, manifest ${short(manifest.checksum)})`);
          liquidations.skipped.push({ day: date, manifest: manifest.checksum, reason: 'already imported' });
          continue;
        }
        const existing = readOrderDay(orderflowRoot, day);
        const terminalArchived = existing?.provenance.includes(TERMINAL_ORDERFLOW_PROVENANCE) === true;
        const terminalEdge = Math.ceil((now - RETENTION_MS) / DAY_MS) * DAY_MS;
        if (!terminalArchived && day >= terminalEdge) {
          // Defer creating or extending a day the nightly Terminal archive can still capture; otherwise it would block it.
          log(`${date} CryptoHFT liquidations: deferred (Terminal day not yet archived; within recorder retention)`);
          liquidations.skipped.push({ day: date, manifest: manifest.checksum, reason: 'deferred until Terminal day is archived' });
          continue;
        }
        const imported = await withDeadline(readers.readLiquidations(day), timeoutMs, `CryptoHFT liquidations ${date}`);
        const merged = mergeLiquidationDay(existing, day, imported, provenance);
        if (merged.changed) {
          const bytes = writeOrderDay(orderflowRoot, merged.day, { replace: true, ...(options.availableSpace ? { available: options.availableSpace } : {}) });
          orderState.days[date] = { manifest: manifest.checksum };
          writeState(orderflowRoot, orderState);
          const line = `${date} CryptoHFT liquidations: ${imported.length} source events, ${merged.day.liquidations.length} total, ${bytes} bytes exact daily input${existing ? ' (composed with existing day)' : ''} (manifest ${short(manifest.checksum)})`;
          log(line);
          liquidations.imported.push({ day: date, manifest: manifest.checksum, bytes, events: imported.length, totalEvents: merged.day.liquidations.length, composed: existing !== null });
        } else if (existing) {
          orderState.days[date] = { manifest: manifest.checksum };
          writeState(orderflowRoot, orderState);
          log(`${date} CryptoHFT liquidations: skipped (existing day already covers imported events, manifest ${short(manifest.checksum)})`);
          liquidations.skipped.push({ day: date, manifest: manifest.checksum, reason: 'existing day covers imported events' });
        } else {
          orderState.days[date] = { manifest: manifest.checksum, empty: true };
          writeState(orderflowRoot, orderState);
          log(`${date} CryptoHFT liquidations: skipped (source has no events, manifest ${short(manifest.checksum)})`);
          liquidations.skipped.push({ day: date, manifest: manifest.checksum, reason: 'source has no events' });
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('insufficient free space')) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        log(`${date} CryptoHFT liquidations: skipped: ${reason}`);
        liquidations.failed.push({ day: date, manifest: failedManifest, reason });
      }
    }
    // Per-day inputs are already durable; publication happens once after the whole batch succeeds, so a killed run resumes.
    const heatmap = options.availableSpace ? publishArchive(heatmapRoot, options.maxDays, options.availableSpace) : publishArchive(heatmapRoot, options.maxDays);
    const orderflow = options.availableSpace ? publishOrderflow(orderflowRoot, options.maxDays, options.availableSpace) : publishOrderflow(orderflowRoot, options.maxDays);
    const failed = depth.failed.length + liquidations.failed.length;
    log(`CryptoHFT import: depth ${depth.imported.length} imported, ${depth.skipped.length} skipped, ${depth.failed.length} failed; liquidations ${liquidations.imported.length} imported, ${liquidations.skipped.length} skipped, ${liquidations.failed.length} failed`);
    return { depth, liquidations, heatmap, orderflow, failed };
  }));
}

// Local wrapper keeps the provider kind in one place for the importer.
function writeDailyForImport(root: string, day: number, columns: readonly HistoryColumn[]): { name: string; bytes: number } {
  const kind: DailyKind = 'cryptohft';
  return writeDaily(root, day, kind, columns);
}

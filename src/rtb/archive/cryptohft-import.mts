import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import { RETENTION_MS } from '../../shared/recorder.ts';
import { emptyOrderDay, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../orderflow/day.mts';
import { orderDays, publishOrderflow, readOrderDay, writeOrderDay } from '../orderflow/publish.mts';
import { DAY_MS } from './build-tiles.mts';
import type { PublishedArchive } from './location.mts';
import {
  archivedInputDays, assertArchiveSpace, atomicWrite, publishArchive, utcDay, withArchiveLockAsync, writeDaily,
  type DailyKind,
} from './publish.mts';
import { RAW_L2_LIQUIDATIONS_PROVENANCE } from './raw-l2-source.mts';

export interface SourceManifest { checksum: string; bytes?: number; files?: number }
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
}
export interface ImportedDayRecord {
  day: string; manifest: string; bytes?: number; minutes?: number; events?: number; totalEvents?: number; input?: string; composed?: boolean; reason?: string;
}
export interface CryptoHftImportResult {
  depth: { imported: ImportedDayRecord[]; skipped: ImportedDayRecord[] };
  liquidations: { imported: ImportedDayRecord[]; skipped: ImportedDayRecord[] };
  heatmap: PublishedArchive | null;
  orderflow: PublishedArchive | null;
}
interface StateDay { manifest: string; empty?: boolean }
interface ImportState { v: 1; days: Record<string, StateDay> }

const STATE_FILE = 'cryptohft-import.json';
const short = (value: string): string => value.length > 12 ? `${value.slice(0, 12)}...` : value;
const completedDay = (day: number): boolean => Number.isSafeInteger(day) && day >= 0 && day % DAY_MS === 0 && day <= 8.64e15 - DAY_MS;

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

function liquidationKey(row: Liquidation): string { return `${row.t}|${row.id}|${row.side}|${row.price}|${row.usd}|${row.reported}|${row.kind}`; }
const sameLiquidations = (a: readonly Liquidation[], b: readonly Liquidation[]): boolean =>
  a.length === b.length && a.every((row, index) => liquidationKey(row) === liquidationKey(b[index]!));

/**
 * Compose imported CryptoHFT liquidations into an order-flow day. Terminal own events win per instrument-minute;
 * other day sections are preserved; a previously imported liquidation-only day is replaced/idempotent.
 */
export function mergeLiquidationDay(existing: OrderflowDay | null, day: number, imported: readonly Liquidation[],
  importedProvenance = RAW_L2_LIQUIDATIONS_PROVENANCE): { day: OrderflowDay; changed: boolean } {
  if (!completedDay(day)) throw new Error('Liquidation archive day must be a UTC midnight');
  const sorted = [...imported].sort((a, b) => a.t - b.t);
  if (!existing) {
    if (!sorted.length) return { day: emptyOrderDay(day, importedProvenance), changed: false };
    const next = emptyOrderDay(day, importedProvenance);
    next.liquidations = sorted;
    return { day: next, changed: true };
  }
  if (existing.day !== day) throw new Error('Existing order-flow day does not match the imported day');
  if (existing.provenance === importedProvenance) {
    if (sameLiquidations(existing.liquidations, sorted)) return { day: existing, changed: false };
    return { day: { ...existing, liquidations: sorted }, changed: true };
  }
  const ownMinutes = new Set(existing.liquidations.map(row => `${row.id}|${Math.floor(row.t / 60_000)}`));
  const added = sorted.filter(row => !ownMinutes.has(`${row.id}|${Math.floor(row.t / 60_000)}`));
  if (!added.length) return { day: existing, changed: false };
  const liquidations = [...existing.liquidations, ...added].sort((a, b) => a.t - b.t);
  const provenance = existing.provenance.includes(importedProvenance) ? existing.provenance : `${existing.provenance} + ${importedProvenance}`;
  return { day: { ...existing, liquidations, provenance }, changed: true };
}

export async function importCryptoHft(options: CryptoHftImportOptions): Promise<CryptoHftImportResult> {
  const { heatmapRoot, orderflowRoot, readers } = options;
  const log = options.log ?? (() => {});
  const now = (options.now ?? Date.now)();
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
    const depth = { imported: [] as ImportedDayRecord[], skipped: [] as ImportedDayRecord[] };
    const liquidations = { imported: [] as ImportedDayRecord[], skipped: [] as ImportedDayRecord[] };
      for (const day of depthDays) {
        const date = utcDay(day);
        const manifest = checkedManifest(readers.depthManifest(day), `depth ${date}`);
        const present = archivedInputDays(heatmapRoot, 'cryptohft').has(day);
        const seen = heatState.days[date];
        if (seen && seen.manifest === manifest.checksum && present) {
          log(`${date} CryptoHFT depth: skipped (already imported, manifest ${short(manifest.checksum)})`);
          depth.skipped.push({ day: date, manifest: manifest.checksum, reason: 'already imported' });
          continue;
        }
        const data = await readers.readDepth(day);
        if (!data.columns.length) throw new Error(`CryptoHFT depth ${date}: no observed minutes`);
        const input = writeDailyForImport(heatmapRoot, day, data.columns);
        heatState.days[date] = { manifest: manifest.checksum };
        writeState(heatmapRoot, heatState);
        log(`${date} CryptoHFT depth: ${data.columns.length} minutes, ${input.bytes} bytes exact daily input (manifest ${short(manifest.checksum)})`);
        depth.imported.push({ day: date, manifest: manifest.checksum, bytes: input.bytes, minutes: data.columns.length, input: input.name });
      }
      for (const day of liquidationDays) {
        const date = utcDay(day);
        const manifest = checkedManifest(readers.liquidationManifest(day), `liquidations ${date}`);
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
        const imported = await readers.readLiquidations(day);
        const merged = mergeLiquidationDay(existing, day, imported, provenance);
        if (merged.changed) {
          const bytes = writeOrderDay(orderflowRoot, merged.day, { replace: true });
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
      }
    // Per-day inputs are already durable; publication happens once after the whole batch succeeds, so a killed run resumes.
    const heatmap = publishArchive(heatmapRoot, options.maxDays);
    const orderflow = publishOrderflow(orderflowRoot, options.maxDays);
    log(`CryptoHFT import: depth ${depth.imported.length} imported, ${depth.skipped.length} skipped; liquidations ${liquidations.imported.length} imported, ${liquidations.skipped.length} skipped`);
    return { depth, liquidations, heatmap, orderflow };
  }));
}

// Local wrapper keeps the provider kind in one place for the importer.
function writeDailyForImport(root: string, day: number, columns: readonly HistoryColumn[]): { name: string; bytes: number } {
  const kind: DailyKind = 'cryptohft';
  return writeDaily(root, day, kind, columns);
}

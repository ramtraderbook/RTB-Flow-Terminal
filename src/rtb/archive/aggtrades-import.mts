import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gridStepFor } from '../../shared/grid.ts';
import { FootprintRecorder, type FootprintMinuteRow, type FootprintStore } from '../../shared/footprint.ts';
import { FlowRecorder, type FlowMinuteRow, type FlowStore } from '../../shared/flow.ts';
import { OrderBuilder, orderRow } from '../../shared/orders.ts';
import { PrintStream, type Print } from '../../shared/prints.ts';
import type { CoverageRow } from '../../shared/coverage.ts';
import { emptyOrderDay, encodeOrderDay, ORDER_SECTIONS, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../orderflow/day.mts';
import { writeOrderflowFiles } from '../orderflow/chart-writer.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../orderflow/publish.mts';
import { readArchiveStatus, type PublishedArchive } from './location.mts';
import { assertArchiveSpace, withArchiveLockAsync } from './publish.mts';
import type { AggTradesBatch } from './aggtrades-reader.mts';
import { readAggTradesDay } from './aggtrades-reader.mts';
import { assertOutsideReadOnly } from './read-only-guard.mts';
import {
  AGGTRADES_ALLOWED_DATES, AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE,
  AGGTRADES_SYMBOL, DAY_MS, assertAllowedAggTradesDay, utcDateOf,
} from './aggtrades-spec.ts';

export {
  AGGTRADES_ALLOWED_DATES, AGGTRADES_ALLOWED_DAYS, AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE,
} from './aggtrades-spec.ts';

const MINUTE = 60_000;
const OURS = ['footprint', 'flow', 'prints', 'coverage'] as const;
/** Matches `FINE_DIV` in shared/footprint.ts: the footprint grid is 1/40 of the depth grid step. */
const FINE_DIV = 40;

class CaptureFootprintStore implements FootprintStore {
  readonly rows: FootprintMinuteRow[] = [];
  load(): Iterable<FootprintMinuteRow> { return []; }
  save(rows: FootprintMinuteRow[]): void { for (const row of rows) this.rows.push(row); }
  close(): void { /* captured in memory */ }
}
class CaptureFlowStore implements FlowStore {
  readonly rows: FlowMinuteRow[] = [];
  load(): Iterable<FlowMinuteRow> { return []; }
  save(rows: FlowMinuteRow[]): void { for (const row of rows) this.rows.push(row); }
  close(): void { /* captured in memory */ }
}

function flowSeconds(row: FlowMinuteRow): string {
  const bytes = Buffer.alloc(720);
  for (let i = 0; i < 60; i++) {
    bytes.writeFloatLE(row.buy[i] ?? 0, i * 4);
    bytes.writeFloatLE(row.sell[i] ?? 0, 240 + i * 4);
    bytes.writeFloatLE(row.px?.[i] ?? 0, 480 + i * 4);
  }
  return bytes.toString('base64');
}

function provenanceTokens(provenance: string | undefined): string[] {
  return provenance ? provenance.split(' + ').map(token => token.trim()).filter(Boolean) : [];
}
function allProvenance(day: Pick<OrderflowDay, 'provenance' | 'provenanceBySection'>): string[] {
  return [day.provenance, ...Object.values(day.provenanceBySection ?? {})].flatMap(value => provenanceTokens(value));
}
export function hasAggTradesProvenance(day: Pick<OrderflowDay, 'provenance' | 'provenanceBySection'>): boolean {
  return allProvenance(day).includes(AGGTRADES_PROVENANCE);
}
function hasTerminalProvenance(day: Pick<OrderflowDay, 'provenance' | 'provenanceBySection'>): boolean {
  return allProvenance(day).includes(TERMINAL_ORDERFLOW_PROVENANCE);
}
function assertNoOtherTradeRecords(day: OrderflowDay): void {
  const kinds: string[] = [];
  if (day.footprint.some(row => row.inst === AGGTRADES_INSTRUMENT)) kinds.push('footprint');
  if (day.flow.some(row => row.inst === AGGTRADES_INSTRUMENT)) kinds.push('flow');
  if (day.prints.some(row => row.id === AGGTRADES_INSTRUMENT)) kinds.push('prints');
  if (day.coverage.some(row => row.inst === AGGTRADES_INSTRUMENT)) kinds.push('coverage');
  if (!kinds.length) return;
  if (hasTerminalProvenance(day)) {
    throw new Error(`AggTrades import refuses ${utcDateOf(day.day)}: ${AGGTRADES_INSTRUMENT} already holds Terminal records (${kinds.join(', ')}; ${TERMINAL_ORDERFLOW_PROVENANCE})`);
  }
  throw new Error(`AggTrades import refuses ${utcDateOf(day.day)}: ${AGGTRADES_INSTRUMENT} already holds ${kinds.join(', ')} from another source`);
}
function combineProvenance(first: string, second: string): string {
  return [...new Set([...provenanceTokens(first), ...provenanceTokens(second)])].join(' + ');
}

export interface AggTradesConverted {
  day: OrderflowDay; trades: number; sourceBytes: number; firstId: number; lastId: number; footprintStep: number; firstPrice: number;
}
export interface AggTradesConvertOptions { python: string; aggTradesDir: string; day: number; timeoutMs?: number }

/**
 * Convert one completed UTC day of Binance BTCUSDT perpetual aggTrades into the Terminal's order-flow day record kinds:
 * footprint rows and minute statistics, per-second flow blobs, large prints (market orders rebuilt by the shared
 * OrderBuilder exactly as the live recorder does) and trade coverage for that one instrument.
 */
async function buildAggTradesDay(options: AggTradesConvertOptions): Promise<AggTradesConverted> {
  const day = options.day;
  const clock = day + DAY_MS + 1_000;
  const fpStore = new CaptureFootprintStore(), flowStore = new CaptureFlowStore();
  const footprints = new FootprintRecorder(fpStore, () => clock);
  const flows = new FlowRecorder(flowStore, () => clock);
  const orders = new OrderBuilder(() => clock);
  const prints = new PrintStream(null, () => clock);
  const printRows: Print[] = [];
  let currentMinute: number | null = null, firstPrice: number | null = null;
  const flushOrders = (): void => {
    const done = orders.drain(true, clock);
    if (!done.length) return;
    const added = prints.ingest(done.map(orderRow));
    for (const print of added) printRows.push(print);
    footprints.countOrders(done);
  };
  const read = await readAggTradesDay({
    python: options.python, aggTradesDir: options.aggTradesDir, day,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onBatch: (batch: AggTradesBatch): void => {
      for (let i = 0; i < batch.count; i++) {
        const id = batch.ids[i]!, t = batch.times[i]!, price = batch.prices[i]!, qty = batch.quantities[i]!, maker = batch.makers[i]!;
        if (firstPrice === null) firstPrice = price;
        const minute = Math.floor(t / MINUTE) * MINUTE;
        if (currentMinute === null) currentMinute = minute;
        else if (minute !== currentMinute) { flushOrders(); currentMinute = minute; }
        const usd = price * qty;
        const fill = {
          instrumentId: AGGTRADES_INSTRUMENT,
          tradeId: `${AGGTRADES_SYMBOL}:${id}`,
          side: maker ? 'sell' as const : 'buy' as const,
          price, amount: qty, notionalUsd: usd, sourceTimestamp: t, receivedAt: t,
        };
        if (footprints.ingest([fill]) !== 1) throw new Error(`aggTrades fill ${id} was not accepted by the footprint recorder`);
        if (flows.ingest([fill]) !== 1) throw new Error(`aggTrades fill ${id} was not accepted by the flow recorder`);
        orders.add([fill], clock);
      }
    },
  });
  if (read.trades === 0) throw new Error(`No aggTrades rows for UTC day ${utcDateOf(day)}`);
  if (firstPrice === null) throw new Error(`No aggTrades price for UTC day ${utcDateOf(day)}`);
  flushOrders();
  footprints.flush(true);
  flows.flush(true);
  const footprint = [...fpStore.rows].sort((a, b) => a.t - b.t);
  const expectedStep = gridStepFor(firstPrice) / FINE_DIV;
  if (!(expectedStep > 0) || !Number.isFinite(expectedStep)) throw new Error(`Invalid aggTrades footprint grid step for ${utcDateOf(day)}`);
  for (const row of footprint) {
    if (row.inst !== AGGTRADES_INSTRUMENT) throw new Error(`aggTrades footprint row for unexpected instrument ${row.inst}`);
    if (row.step !== expectedStep) {
      throw new Error(`aggTrades footprint grid mismatch for ${utcDateOf(day)}: got a row on step ${row.step}, expected ${expectedStep} from the first trade price ${firstPrice}`);
    }
  }
  const flow = [...flowStore.rows].sort((a, b) => a.t - b.t).map(row => ({ inst: row.inst, t: row.t, seconds: flowSeconds(row) }));
  const dayPrints = [...printRows].sort((a, b) => a.t - b.t);
  const coverage: CoverageRow[] = [{ inst: AGGTRADES_INSTRUMENT, metric: 'trades', kind: 'recovered', from: day, to: day + DAY_MS }];
  const reconstructed = emptyOrderDay(day, AGGTRADES_PROVENANCE);
  reconstructed.footprint = footprint;
  reconstructed.flow = flow;
  reconstructed.prints = dayPrints;
  reconstructed.coverage = coverage;
  reconstructed.provenanceBySection = { footprint: AGGTRADES_PROVENANCE, flow: AGGTRADES_PROVENANCE, prints: AGGTRADES_PROVENANCE, coverage: AGGTRADES_PROVENANCE };
  return { day: reconstructed, trades: read.trades, sourceBytes: read.fileBytes, firstId: read.firstId, lastId: read.lastId, footprintStep: expectedStep, firstPrice };
}

/** Convert only the explicit allow-listed reconstruction dates; anything else is refused before reading. */
export async function convertAggTradesDay(options: AggTradesConvertOptions): Promise<AggTradesConverted> {
  assertAllowedAggTradesDay(options.day);
  return buildAggTradesDay(options);
}

/** Read-only reconstruction for the fidelity comparison, which also rebuilds later Terminal-recorded days. */
export async function reconstructAggTradesDay(options: AggTradesConvertOptions): Promise<AggTradesConverted> {
  return buildAggTradesDay(options);
}

/**
 * Compose reconstructed aggTrades records into an existing order-flow day without dropping anything the predecessor held.
 * Existing liquidations, absorption, OI and any other sections stay untouched; reconstructed trade-derived sections are added
 * under their own provenance. Terminal trade-record days and foreign footprint days are refused.
 */
export function mergeAggTradesDay(existing: OrderflowDay | null, reconstructed: OrderflowDay): OrderflowDay {
  const day = reconstructed.day;
  if (existing && existing.day !== day) throw new Error('Existing order-flow day does not match the aggTrades day');
  if (!hasAggTradesProvenance(reconstructed)) throw new Error('AggTrades composition requires reconstructed provenance');
  if (!existing) return reconstructed;
  if (hasAggTradesProvenance(existing)) return existing;
  assertNoOtherTradeRecords(existing);
  const providers = [...new Set([...provenanceTokens(existing.provenance), ...provenanceTokens(reconstructed.provenance)])];
  const provenance = providers.join(' + ');
  const provenanceBySection: Partial<Record<(typeof ORDER_SECTIONS)[number], string>> = { ...(existing.provenanceBySection ?? {}) };
  for (const section of ORDER_SECTIONS) {
    if (existing[section].length && !provenanceBySection[section]) provenanceBySection[section] = existing.provenance;
  }
  for (const section of OURS) {
    const prior = provenanceBySection[section] ?? (existing[section].length ? existing.provenance : undefined);
    if (reconstructed[section].length) {
      provenanceBySection[section] = prior && prior !== provenance ? combineProvenance(prior, AGGTRADES_PROVENANCE) : AGGTRADES_PROVENANCE;
    } else if (prior && !provenanceBySection[section]) {
      provenanceBySection[section] = prior;
    }
  }
  const footprint = [...existing.footprint, ...reconstructed.footprint]
    .sort((a, b) => a.t - b.t || (a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : 0));
  const flow = [...existing.flow, ...reconstructed.flow]
    .sort((a, b) => a.t - b.t || (a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : 0));
  const prints = [...existing.prints, ...reconstructed.prints]
    .sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const coverage = [...existing.coverage, ...reconstructed.coverage]
    .sort((a, b) => a.from - b.from || a.to - b.to || (a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : 0));
  return {
    ...existing,
    provenance,
    footprint,
    flow,
    prints,
    coverage,
    provenanceBySection,
  };
}

export interface AggTradesImportedDay {
  day: string; bytes: number; trades: number; footprintMinutes: number; flowMinutes: number; prints: number;
  coverageRows: number; composed: boolean;
}
export interface AggTradesSkippedDay { day: string; reason: string }
export interface AggTradesImportOptions {
  orderflowRoot: string;
  aggTradesDir: string;
  days: readonly number[];
  python?: string;
  log?: (line: string) => void;
  now?: () => number;
  availableSpace?: (root: string) => number;
  readOnlyRoots?: readonly string[];
  maxDays?: number;
  readTimeoutMs?: number;
}
export interface AggTradesImportResult {
  imported: AggTradesImportedDay[];
  skipped: AggTradesSkippedDay[];
  failed: AggTradesSkippedDay[];
  published: PublishedArchive | null;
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

export interface ExpectedPublication { day: number; date: string; hash: string; merged: OrderflowDay; files: string[] }

export function verifyAggTradesPublication(root: string, published: PublishedArchive | null, expected: readonly ExpectedPublication[]): void {
  if (!expected.length) return;
  const problems: string[] = [];
  const status = published ?? readArchiveStatus(root);
  if (!status) throw new Error('aggTrades import publication verification failed: archive pointer is missing');
  const snapshot = join(root, 'snapshots', status.generation);
  let served: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(snapshot, 'btc', 'latest.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid manifest');
    served = parsed as Record<string, unknown>;
  } catch (error) {
    problems.push(`served manifest cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (served) {
    if (served.generation !== undefined && served.generation !== status.generation) problems.push('served manifest generation does not match the pointer');
    const first = Number(served.first), through = Number(served.through);
    for (const item of expected) {
      if (!(Number.isFinite(first) && Number.isFinite(through) && item.day >= first && item.day < through)) {
        problems.push(`served manifest does not cover ${item.date}`);
      }
    }
  }
  for (const item of expected) {
    const selected = status.inputs.find(name => name.startsWith(`${item.date}.`) && name.endsWith(`.${item.hash}.rto.gz`));
    if (!selected) problems.push(`pointer does not select the new input for ${item.date}`);
    const reread = readOrderDay(root, item.day);
    if (!reread || !hasAggTradesProvenance(reread)) problems.push(`selected input for ${item.date} lacks aggTrades provenance`);
    else {
      const actualHash = createHash('sha256').update(encodeOrderDay(reread)).digest('hex');
      if (actualHash !== item.hash) problems.push(`selected input for ${item.date} does not match the imported input hash`);
      else if (reread.footprint.length !== item.merged.footprint.length || reread.flow.length !== item.merged.flow.length || reread.prints.length !== item.merged.prints.length) {
        problems.push(`selected input for ${item.date} does not match the imported counts`);
      }
    }
    for (const relative of item.files) {
      const path = join(snapshot, relative);
      if (!existsSync(path)) problems.push(`served asset missing for ${item.date}: ${relative}`);
      else {
        try { if (statSync(path).size <= 0) problems.push(`served asset is empty for ${item.date}: ${relative}`); }
        catch (error) { problems.push(`served asset unreadable for ${item.date}: ${relative}: ${error instanceof Error ? error.message : String(error)}`); }
      }
    }
  }
  if (problems.length) throw new Error(`aggTrades import publication verification failed: ${problems.join('; ')}`);
}

/** Import the explicitly allow-listed UTC dates from RTB Flow Data aggTrades, one day at a time, resumable and low priority. */
export async function importAggTrades(options: AggTradesImportOptions): Promise<AggTradesImportResult> {
  const log = options.log ?? (() => {});
  const now = (options.now ?? Date.now)();
  const python = options.python?.trim() || 'python';
  const orderflowRoot = resolve(options.orderflowRoot), aggTradesDir = resolve(options.aggTradesDir);
  if (!options.days.length) throw new Error('No aggTrades days requested');
  const days = [...new Set(options.days)].sort((a, b) => a - b);
  for (const day of days) {
    assertAllowedAggTradesDay(day);
    if (day + DAY_MS > now) throw new Error(`Cannot import active or future UTC day ${utcDateOf(day)}`);
  }
  if (options.maxDays !== undefined && (!Number.isSafeInteger(options.maxDays) || options.maxDays < 1)) {
    throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  }
  if (options.readTimeoutMs !== undefined && (!(options.readTimeoutMs > 0) || !Number.isFinite(options.readTimeoutMs))) {
    throw new Error('aggTrades read timeout must be positive');
  }
  const roots = [...new Set([...(options.readOnlyRoots ?? []), aggTradesDir])];
  assertOutsideReadOnly('AggTrades import archive', orderflowRoot, roots);
  return withArchiveLockAsync(orderflowRoot, async () => {
    if (options.availableSpace) assertArchiveSpace(orderflowRoot, 0, options.availableSpace);
    else assertArchiveSpace(orderflowRoot);
    const before = readArchiveStatus(orderflowRoot);
    const cutoff = retentionCutoff(days, before?.last, options.maxDays);
    const imported: AggTradesImportedDay[] = [], skipped: AggTradesSkippedDay[] = [], failed: AggTradesSkippedDay[] = [];
    const expected: ExpectedPublication[] = [];
    let pendingPublication = false;
    for (const day of days) {
      const date = utcDateOf(day);
      if (cutoff !== null && day < cutoff) {
        const reason = 'outside RTB_ARCHIVE_MAX_DAYS retention';
        log(`${date} aggTrades: skipped (${reason})`);
        skipped.push({ day: date, reason });
        continue;
      }
      try {
        const existing = readOrderDay(orderflowRoot, day);
        if (existing) {
          if (hasAggTradesProvenance(existing)) {
            log(`${date} aggTrades: skipped (already imported, ${existing.footprint.length} footprint minutes, ${existing.prints.length} prints)`);
            skipped.push({ day: date, reason: 'already imported' });
            pendingPublication = true;
            continue;
          }
          assertNoOtherTradeRecords(existing);
        }
        const converted = await convertAggTradesDay({ python, aggTradesDir, day,
          ...(options.readTimeoutMs !== undefined ? { timeoutMs: options.readTimeoutMs } : {}) });
        const merged = mergeAggTradesDay(existing, converted.day);
        const encoded = encodeOrderDay(merged);
        const hash = createHash('sha256').update(encoded).digest('hex');
        const files: string[] = [];
        writeOrderflowFiles(merged, relative => { files.push(relative); });
        const bytes = writeOrderDay(orderflowRoot, merged, {
          ...(existing ? { replace: true } : {}),
          ...(options.availableSpace ? { available: options.availableSpace } : {}),
        });
        expected.push({ day, date, hash, merged, files });
        imported.push({ day: date, bytes, trades: converted.trades, footprintMinutes: merged.footprint.length,
          flowMinutes: merged.flow.length, prints: merged.prints.length, coverageRows: merged.coverage.length, composed: existing !== null });
        pendingPublication = true;
        log(`${date} aggTrades: ${converted.trades} trades, ${merged.footprint.length} footprint minutes (step ${converted.footprintStep}), ${merged.flow.length} flow minutes, ${merged.prints.length} prints, ${bytes} bytes exact daily input${existing ? ' (composed with existing day)' : ''}`);
      } catch (error) {
        if (error instanceof Error && error.message.includes('insufficient free space')) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        log(`${date} aggTrades: failed: ${reason}`);
        failed.push({ day: date, reason });
      }
    }
    const published = pendingPublication
      ? (options.availableSpace ? publishOrderflow(orderflowRoot, options.maxDays, options.availableSpace) : publishOrderflow(orderflowRoot, options.maxDays))
      : null;
    verifyAggTradesPublication(orderflowRoot, published, expected);
    log(`aggTrades import: ${imported.length} imported, ${skipped.length} skipped, ${failed.length} failed`);
    return { imported, skipped, failed, published };
  }, { readOnlyRoots: roots });
}

export interface AggTradesDryRun {
  day: string; trades: number; footprintMinutes: number; footprintBins: number; footprintStep: number; flowMinutes: number;
  prints: number; coverageRows: number; inputBytes: number; deliveryFiles: number; deliveryBytes: number;
  sourceBytes: number; elapsedMs: number;
}

/** Build, encode and delivery-size one reconstructed day without writing anywhere. */
export async function dryRunAggTradesDay(options: AggTradesConvertOptions): Promise<AggTradesDryRun> {
  const started = performance.now();
  const converted = await convertAggTradesDay(options);
  const day = converted.day;
  const inputBytes = encodeOrderDay(day).byteLength;
  let deliveryFiles = 0, deliveryBytes = 0;
  writeOrderflowFiles(day, (_path, bytes) => { deliveryFiles++; deliveryBytes += bytes.byteLength; });
  const footprintBins = day.footprint.reduce((sum, row) => sum + row.bins.length, 0);
  return {
    day: utcDateOf(day.day), trades: converted.trades, footprintMinutes: day.footprint.length, footprintBins,
    footprintStep: converted.footprintStep, flowMinutes: day.flow.length, prints: day.prints.length,
    coverageRows: day.coverage.length, inputBytes, deliveryFiles, deliveryBytes, sourceBytes: converted.sourceBytes,
    elapsedMs: Math.round(performance.now() - started),
  };
}

export { assertAllowedAggTradesDay };

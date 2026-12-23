import { isAbsolute, relative, resolve, sep } from 'node:path';
import { FootprintRecorder, type FootprintMinuteRow, type FootprintStore } from '../../shared/footprint.ts';
import { FlowRecorder, type FlowMinuteRow, type FlowStore } from '../../shared/flow.ts';
import { OrderBuilder, orderRow } from '../../shared/orders.ts';
import { PrintStream, type Print } from '../../shared/prints.ts';
import type { CoverageRow } from '../../shared/coverage.ts';
import { emptyOrderDay, encodeOrderDay, ORDER_SECTIONS, TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay } from '../orderflow/day.mts';
import { writeOrderflowFiles } from '../orderflow/chart-writer.mts';
import { publishOrderflow, readOrderDay, writeOrderDay } from '../orderflow/publish.mts';
import { assertArchiveSpace, withArchiveLockAsync } from './publish.mts';
import type { PublishedArchive } from './location.mts';
import type { AggTradesBatch } from './aggtrades-reader.mts';
import { readAggTradesDay } from './aggtrades-reader.mts';
import {
  AGGTRADES_ALLOWED_DATES, AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE,
  AGGTRADES_SYMBOL, DAY_MS, assertAllowedAggTradesDay, utcDateOf,
} from './aggtrades-spec.ts';

export {
  AGGTRADES_ALLOWED_DATES, AGGTRADES_ALLOWED_DAYS, AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE,
} from './aggtrades-spec.ts';

const MINUTE = 60_000;
const OURS = ['footprint', 'flow', 'prints', 'coverage'] as const;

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
function assertNoTerminalRecords(day: OrderflowDay): void {
  if (hasTerminalProvenance(day)) {
    throw new Error(`AggTrades import refuses ${utcDateOf(day.day)}: day already holds Terminal records (${TERMINAL_ORDERFLOW_PROVENANCE})`);
  }
}
function assertNoOtherTradeRecords(day: OrderflowDay): void {
  if (day.footprint.length || day.flow.length || day.prints.length) {
    throw new Error(`AggTrades import refuses ${utcDateOf(day.day)}: day already holds footprint/flow/prints from another source`);
  }
}

export interface AggTradesConverted { day: OrderflowDay; trades: number; sourceBytes: number }

/**
 * Convert one completed UTC day of Binance BTCUSDT perpetual aggTrades into the Terminal's order-flow day record kinds:
 * footprint rows and minute statistics, per-second flow blobs, large prints (market orders rebuilt by the shared
 * OrderBuilder exactly as the live recorder does) and trade coverage for that one instrument.
 */
export async function convertAggTradesDay(options: { python: string; aggTradesDir: string; day: number }): Promise<AggTradesConverted> {
  const day = options.day;
  assertAllowedAggTradesDay(day);
  const clock = day + DAY_MS + 1_000;
  const fpStore = new CaptureFootprintStore(), flowStore = new CaptureFlowStore();
  const footprints = new FootprintRecorder(fpStore, () => clock);
  const flows = new FlowRecorder(flowStore, () => clock);
  const orders = new OrderBuilder(() => clock);
  const prints = new PrintStream(null, () => clock);
  const printRows: Print[] = [];
  let currentMinute: number | null = null;
  const flushOrders = (): void => {
    const done = orders.drain(true, clock);
    if (!done.length) return;
    const added = prints.ingest(done.map(orderRow));
    for (const print of added) printRows.push(print);
    footprints.countOrders(done);
  };
  const read = await readAggTradesDay({
    python: options.python, aggTradesDir: options.aggTradesDir, day,
    onBatch: (batch: AggTradesBatch): void => {
      for (let i = 0; i < batch.count; i++) {
        const id = batch.ids[i]!, t = batch.times[i]!, price = batch.prices[i]!, qty = batch.quantities[i]!, maker = batch.makers[i]!;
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
  flushOrders();
  footprints.flush(true);
  flows.flush(true);
  const footprint = [...fpStore.rows].sort((a, b) => a.t - b.t);
  const flow = [...flowStore.rows].sort((a, b) => a.t - b.t).map(row => ({ inst: row.inst, t: row.t, seconds: flowSeconds(row) }));
  const dayPrints = [...printRows].sort((a, b) => a.t - b.t);
  const coverage: CoverageRow[] = [{ inst: AGGTRADES_INSTRUMENT, metric: 'trades', kind: 'recovered', from: day, to: day + DAY_MS }];
  const reconstructed = emptyOrderDay(day, AGGTRADES_PROVENANCE);
  reconstructed.footprint = footprint;
  reconstructed.flow = flow;
  reconstructed.prints = dayPrints;
  reconstructed.coverage = coverage;
  reconstructed.provenanceBySection = { footprint: AGGTRADES_PROVENANCE, flow: AGGTRADES_PROVENANCE, prints: AGGTRADES_PROVENANCE, coverage: AGGTRADES_PROVENANCE };
  return { day: reconstructed, trades: read.trades, sourceBytes: read.fileBytes };
}

/**
 * Compose reconstructed aggTrades records into an existing order-flow day without dropping anything the predecessor held.
 * Existing liquidations, absorption, OI and any other sections stay untouched; reconstructed trade-derived sections are added
 * under their own provenance. Terminal days and foreign footprint days are refused.
 */
export function mergeAggTradesDay(existing: OrderflowDay | null, reconstructed: OrderflowDay): OrderflowDay {
  const day = reconstructed.day;
  if (existing && existing.day !== day) throw new Error('Existing order-flow day does not match the aggTrades day');
  if (!hasAggTradesProvenance(reconstructed)) throw new Error('AggTrades composition requires reconstructed provenance');
  if (!existing) return reconstructed;
  assertNoTerminalRecords(existing);
  if (hasAggTradesProvenance(existing)) return existing;
  assertNoOtherTradeRecords(existing);
  const providers = [...new Set([...provenanceTokens(existing.provenance), ...provenanceTokens(reconstructed.provenance)])];
  const provenance = providers.join(' + ');
  const provenanceBySection: Partial<Record<(typeof ORDER_SECTIONS)[number], string>> = { ...(existing.provenanceBySection ?? {}) };
  for (const section of ORDER_SECTIONS) {
    if (existing[section].length && !provenanceBySection[section]) provenanceBySection[section] = existing.provenance;
  }
  for (const section of OURS) if (reconstructed[section].length) provenanceBySection[section] = AGGTRADES_PROVENANCE;
  if (existing.coverage.length && reconstructed.coverage.length) provenanceBySection.coverage = provenance;
  return {
    ...existing,
    provenance,
    footprint: reconstructed.footprint,
    flow: reconstructed.flow,
    prints: reconstructed.prints,
    coverage: [...existing.coverage, ...reconstructed.coverage],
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

const containsPath = (parent: string, child: string): boolean => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
};
const overlaps = (a: string, b: string): boolean => containsPath(a, b) || containsPath(b, a);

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
  for (const source of [...(options.readOnlyRoots ?? []), aggTradesDir]) {
    if (overlaps(orderflowRoot, resolve(source))) throw new Error(`AggTrades import archive must not overlap the read-only source root ${source}`);
  }
  if (options.maxDays !== undefined && (!Number.isSafeInteger(options.maxDays) || options.maxDays < 1)) {
    throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
  }
  return withArchiveLockAsync(orderflowRoot, async () => {
    if (options.availableSpace) assertArchiveSpace(orderflowRoot, 0, options.availableSpace);
    else assertArchiveSpace(orderflowRoot);
    const imported: AggTradesImportedDay[] = [], skipped: AggTradesSkippedDay[] = [], failed: AggTradesSkippedDay[] = [];
    let pendingPublication = false;
    for (const day of days) {
      const date = utcDateOf(day);
      try {
        const existing = readOrderDay(orderflowRoot, day);
        if (existing) {
          assertNoTerminalRecords(existing);
          if (hasAggTradesProvenance(existing)) {
            log(`${date} aggTrades: skipped (already imported, ${existing.footprint.length} footprint minutes, ${existing.prints.length} prints)`);
            skipped.push({ day: date, reason: 'already imported' });
            pendingPublication = true;
            continue;
          }
          assertNoOtherTradeRecords(existing);
        }
        const converted = await convertAggTradesDay({ python, aggTradesDir, day });
        const merged = mergeAggTradesDay(existing, converted.day);
        const bytes = writeOrderDay(orderflowRoot, merged, {
          ...(existing ? { replace: true } : {}),
          ...(options.availableSpace ? { available: options.availableSpace } : {}),
        });
        imported.push({ day: date, bytes, trades: converted.trades, footprintMinutes: merged.footprint.length,
          flowMinutes: merged.flow.length, prints: merged.prints.length, coverageRows: merged.coverage.length, composed: existing !== null });
        pendingPublication = true;
        log(`${date} aggTrades: ${converted.trades} trades, ${merged.footprint.length} footprint minutes, ${merged.flow.length} flow minutes, ${merged.prints.length} prints, ${bytes} bytes exact daily input${existing ? ' (composed with existing day)' : ''}`);
      } catch (error) {
        if (error instanceof Error && error.message.includes('insufficient free space')) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        log(`${date} aggTrades: skipped: ${reason}`);
        failed.push({ day: date, reason });
      }
    }
    const published = pendingPublication
      ? (options.availableSpace ? publishOrderflow(orderflowRoot, options.maxDays, options.availableSpace) : publishOrderflow(orderflowRoot, options.maxDays))
      : null;
    log(`aggTrades import: ${imported.length} imported, ${skipped.length} skipped, ${failed.length} failed`);
    return { imported, skipped, failed, published };
  });
}

export interface AggTradesDryRun {
  day: string; trades: number; footprintMinutes: number; footprintBins: number; flowMinutes: number;
  prints: number; coverageRows: number; inputBytes: number; deliveryFiles: number; deliveryBytes: number;
  sourceBytes: number; elapsedMs: number;
}

/** Build, encode and delivery-size one reconstructed day without writing anywhere. */
export async function dryRunAggTradesDay(options: { python: string; aggTradesDir: string; day: number }): Promise<AggTradesDryRun> {
  const started = performance.now();
  const converted = await convertAggTradesDay(options);
  const day = converted.day;
  const inputBytes = encodeOrderDay(day).byteLength;
  let deliveryFiles = 0, deliveryBytes = 0;
  writeOrderflowFiles(day, (_path, bytes) => { deliveryFiles++; deliveryBytes += bytes.byteLength; });
  const footprintBins = day.footprint.reduce((sum, row) => sum + row.bins.length, 0);
  return {
    day: utcDateOf(day.day), trades: converted.trades, footprintMinutes: day.footprint.length, footprintBins,
    flowMinutes: day.flow.length, prints: day.prints.length, coverageRows: day.coverage.length, inputBytes,
    deliveryFiles, deliveryBytes, sourceBytes: converted.sourceBytes, elapsedMs: Math.round(performance.now() - started),
  };
}

export { assertAllowedAggTradesDay };

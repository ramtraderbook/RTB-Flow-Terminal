import { parentPort } from 'node:worker_threads';
import { lstat } from 'node:fs/promises';
import { parseDepthDay } from '../archive/daily-input.mts';
import { missing } from '../archive/location.mts';
import { emptyOrderDay, parseOrderDay, type OrderflowDay } from '../orderflow/day.mts';
import { inflateDay, readArchiveBytes } from './archive-io.mts';
import type { HistoryColumn } from '../../shared/history-hour.ts';

// Only these three footprint cell fields are consumed by the server's historical profile and CSV.
export type OrderSlice = Omit<OrderflowDay, 'footprint'> & { footprint: { inst: string; t: number; step: number; bins: Float64Array<ArrayBuffer> }[] };
export type OrderProjection = { sections: readonly (keyof Omit<OrderflowDay, 'v' | 'day' | 'provenance' | 'provenanceBySection' | 'terminalLiquidations'>)[]; ids: readonly string[]; oiFrom?: number };
export interface OrderJob { kind: 'order'; path: string; sha: string; from: number; to: number; projection: OrderProjection }
export interface DepthJob { kind: 'depth'; day: number; inputs: { path: string; sha: string; kind?: string }[]; from: number; to: number; ids: readonly string[] }
export interface DepthResult { present: boolean; rows: (HistoryColumn & { input: number })[] }
export type ArchiveJob = OrderJob | DepthJob;

const port = parentPort!;
// Hourly scans reuse inflated bytes, not reconstructed arrays for unrequested books.
const held = new Map<string, Buffer>();
let heldBytes = 0;
async function depth({ inputs, day, ids, from, to }: DepthJob): Promise<void> {
  const selected = new Set(ids), rows = new Map<string, DepthResult['rows'][number]>();
  type BookRows = { terminal?: Map<number, DepthResult['rows'][number]>; cryptohft?: Map<number, DepthResult['rows'][number]>; flow?: Map<number, DepthResult['rows'][number]> };
  const byBook = new Map<string, BookRows>(), rawBooks = new Set<string>();
  let present = false;
  for (const [input, { path, sha, kind }] of inputs.entries()) {
    try { await lstat(path); present = true; } catch (error) { if (missing(error)) continue; throw error; }
    let raw = held.get(path);
    if (!raw) {
      const bytes = await readArchiveBytes(path, undefined, sha);
      if (!bytes) continue;
      raw = await inflateDay(bytes);
      heldBytes += raw.length;
    } else held.delete(path);
    held.set(path, raw);
    while (heldBytes > (256 << 20) || held.size > 2) {
      const oldest = held.keys().next().value!;
      heldBytes -= held.get(oldest)!.length; held.delete(oldest);
    }
    const sourceBooks = new Set<string>();
    const parsed = parseDepthDay(raw, { ids: selected, from, to }, sourceBooks);
    if (parsed.day !== day) continue;
    if (kind === 'cryptohft') for (const book of sourceBooks) rawBooks.add(book);
    const provider = kind === 'flow' ? 'flow' : kind === 'terminal' ? 'terminal' : kind === 'cryptohft' ? 'cryptohft' : null;
    for (const row of parsed.rows) {
      let books = byBook.get(row.inst);
      if (!books) { books = {}; byBook.set(row.inst, books); }
      if (provider) {
        let minutes = books[provider];
        if (!minutes) { minutes = new Map(); books[provider] = minutes; }
        minutes.set(row.column.t, { ...row, input });
      } else {
        rows.set(`${row.inst}|${row.column.t}`, { ...row, input });
      }
    }
  }
  // Ranked precedence per book and day: Terminal minutes win; raw L2 replaces the $100 flow provider for that book-day
  // based on whole-day input metadata, even when the requested slice falls wholly inside a raw-L2 gap.
  for (const [inst, books] of byBook) {
    const raw = books.cryptohft, flow = rawBooks.has(inst) ? undefined : books.flow, terminal = books.terminal;
    const chosen = rawBooks.has(inst) ? raw ?? null : flow && flow.size ? flow : null;
    const chosenRows = chosen ?? new Map<number, DepthResult['rows'][number]>();
    const merged = new Map<number, DepthResult['rows'][number]>(chosenRows);
    if (terminal) for (const [t, row] of terminal) merged.set(t, row);
    for (const [t, row] of merged) rows.set(`${inst}|${t}`, row);
  }
  const data = { present, rows: [...rows.values()] };
  const transfer: ArrayBuffer[] = [];
  for (const { column: c } of data.rows) for (const a of [c.bins, c.bid, c.ask, c.lt]) if (a) transfer.push(a.buffer as ArrayBuffer);
  port.postMessage({ data }, transfer);
}

port.on('message', async (job: ArchiveJob) => {
  try {
    if (job.kind === 'depth') { await depth(job); return; }
    const { path, sha, from, to, projection } = job;
    const bytes = await readArchiveBytes(path, undefined, sha);
    const data = bytes && parseOrderDay(await inflateDay(bytes));
    if (!data) { port.postMessage({ data }); return; }
    const ids = new Set(projection.ids), wanted = new Set(projection.sections);
    const inside = (id: string, t: number) => ids.has(id) && t >= from && t < to;
    const slice: OrderSlice = { ...emptyOrderDay(data.day, data.provenance), footprint: [] };
    if (data.provenanceBySection) slice.provenanceBySection = data.provenanceBySection;
    if (wanted.has('footprint')) for (const { inst, t, step, bins } of data.footprint) {
      if (!inside(inst, t)) continue;
      const cells = new Float64Array(bins.length * 3);
      let i = 0;
      for (const [bin, buy, sell] of bins) { cells[i++] = bin; cells[i++] = buy; cells[i++] = sell; }
      slice.footprint.push({ inst, t, step, bins: cells });
    }
    if (wanted.has('flow')) slice.flow = data.flow.filter(r => inside(r.inst, r.t));
    if (wanted.has('prints')) slice.prints = data.prints.filter(r => inside(r.id, r.t));
    if (wanted.has('liquidations')) slice.liquidations = data.liquidations.filter(r => inside(r.id, r.t));
    if (wanted.has('absorption')) slice.absorption = data.absorption.filter(r => inside(r.id, r.t0));
    if (wanted.has('absorptionMinutes')) slice.absorptionMinutes = data.absorptionMinutes.filter(r => inside(r.id, r.t));
    if (wanted.has('coverage')) slice.coverage = data.coverage.filter(r => ids.has(r.inst) && r.from < to && r.to > from);
    if (wanted.has('oi')) slice.oi = data.oi.filter(r => ids.has(r.instrument_id) && r.bucket_start >= (projection.oiFrom ?? from) && r.bucket_end <= to);
    port.postMessage({ data: slice }, slice.footprint.map(r => r.bins.buffer));
  } catch (error) { port.postMessage({ data: null, error: error instanceof Error ? error.message : String(error) }); }
});

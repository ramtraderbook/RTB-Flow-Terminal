import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { AskError, type Args } from '../../server/v2/mcp-ask.mts';
import { LIVE, orderflowReader, sectionSourceLabel, TERMINAL, type OrderArchive } from '../server/archive-reader.mts';
import type { OrderflowSection } from '../orderflow/day.mts';
import { depthArchiveReader } from '../server/depth-archive-reader.mts';
import { venueOf } from '../server/archive-flow.mts';
import { COLUMNS, DAY, HOUR, MIN, datasetOf, exportQuestion, minute, type Cell, type ExportData, type Sample } from './schema.mts';
import { depthRow, orderRows } from './rows.mts';
import { exportBudget, exportRoot } from './storage.mts';

export type { ExportData } from './schema.mts';
export const MAX_CSV_ROWS = 5_000_000;
const COMMON = ['time_utc', 'time_ms', 'venue', 'instrument', 'source'];
const iso = (t: number) => new Date(t).toISOString();
const sourceName = (source: string) => source === LIVE ? 'live' : source === TERMINAL ? 'archive:terminal' : `archive:${source.replace(/^rtb archive: imported /, '')}`;
const stamp = (t: number) => iso(t).slice(0, 19).replace('T', '-').replace(/[-:]/g, '').replace(/^(\d{8})/, '$1-');
const cell = (value: Cell): string => {
  const s = typeof value === 'string' ? (/^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value) : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

const sections: Record<Exclude<keyof typeof COLUMNS, 'depth'>, Parameters<OrderArchive['days']>[2]['sections']> = {
  footprint: ['footprint'], flow: ['flow'], candles: ['flow'], prints: ['prints', 'coverage'], liquidations: ['liquidations'],
  absorptions: ['absorption', 'absorptionMinutes'], oi: ['oi'],
};

interface Resolution { source: string; minutes: number; nativePriceStep?: number; basis?: string }
interface SourceSpan extends Resolution { instrument: string; from: string; to: string }
export async function exportCsv(data: ExportData, args: Args) {
  const dataset = args.dataset;
  if (!datasetOf(dataset)) throw new AskError('unknown CSV dataset');
  const order = dataset !== 'depth' && data.archives?.orderflow ? orderflowReader(data.archives.orderflow) : undefined;
  const orderSection: OrderflowSection | null = dataset === 'flow' || dataset === 'candles' ? 'flow' : dataset === 'absorptions' ? 'absorption' : dataset === 'footprint' || dataset === 'prints' || dataset === 'liquidations' || dataset === 'oi' ? dataset : null;
  const depth = dataset === 'depth' && data.archives?.heatmap ? depthArchiveReader(data.archives.heatmap) : undefined;
  const now = data.now(), q = exportQuestion(args, now, [...data.markets(dataset), ...(order?.markets ?? depth?.markets ?? [])]);
  const columns = [...COMMON, ...COLUMNS[q.dataset]], ids = new Set(q.ids);
  const codes: Resolution[] = [], codeOf = new Map<string, number>();
  const liveEdge = Math.ceil((now - data.keepMs) / MIN) * MIN;
  const sources: SourceSpan[] = [], gaps: [string, string][] = [], observed = new Set<string>();
  const openSources = new Map<string, { code: number; from: number; to: number }>();
  let rows = 0, omittedSourceSpans = 0, omittedGaps = 0, gapFrom = -1;
  const closeGap = (to: number) => {
    if (gapFrom < 0) return;
    if (gaps.length < 8192) gaps.push([iso(gapFrom), iso(to)]); else omittedGaps++;
    gapFrom = -1;
  };
  const closeSource = (instrument: string) => {
    const span = openSources.get(instrument);
    if (!span) return;
    if (sources.length < 8192) sources.push({ ...codes[span.code - 1]!, instrument, from: iso(span.from), to: iso(span.to) });
    else omittedSourceSpans++;
    openSources.delete(instrument);
  };
  const chunk = (from: number, to: number) => ({ from, to, held: new Map(q.ids.map(id => [id, new Uint16Array((to - from) / MIN)])) });
  type Chunk = ReturnType<typeof chunk>;
  function finalize(c: Chunk): void {
    const count = (c.to - c.from) / MIN, complete = new Uint16Array(count);
    for (const [instrument, bits] of c.held) for (let i = 0; i < count;) {
      const code = bits[i]!, start = i++;
      while (i < count && bits[i] === code) i++;
      const from = c.from + start * MIN, to = c.from + i * MIN, open = openSources.get(instrument);
      if (open && open.code === code) open.to = to;
      else {
        closeSource(instrument);
        if (code) openSources.set(instrument, { code, from, to });
      }
      if (code) {
        observed.add(instrument);
        for (let j = start; j < i; j++) complete[j]!++;
      }
    }
    for (let i = 0; i < count; i++) {
      const at = c.from + i * MIN;
      if (ids.size && complete[i] === ids.size) closeGap(at);
      else if (gapFrom < 0) gapFrom = at;
    }
  }
  function* emit(r: Sample, name: string, c: Chunk, previous?: Chunk) {
    const from = minute(r.t), end = from + r.minutes * MIN;
    if (!ids.has(r.id) || !Number.isSafeInteger(r.t) || !Number.isSafeInteger(r.minutes) || r.minutes < 1 ||
      r.t < q.from || from < (previous?.from ?? c.from) || end > c.to) return;
    const source = sourceName(name), key = JSON.stringify([source, r.minutes, r.step, r.basis]);
    const visit = (fn: (bits: Uint16Array, i: number) => void) => {
      for (const part of previous ? [previous, c] : [c]) {
        const bits = part.held.get(r.id)!;
        for (let t = Math.max(from, part.from); t < Math.min(end, part.to); t += MIN) fn(bits, (t - part.from) / MIN);
      }
    };
    let overlaps = false;
    if (name !== LIVE) visit((bits, i) => {
      if (bits[i] && (codes[bits[i]! - 1]?.source === 'live' || q.dataset === 'oi')) overlaps = true;
    });
    if (overlaps) return;
    let code = codeOf.get(key);
    if (code === undefined) {
      if (codes.length >= 4096) throw new AskError('too many CSV source or resolution changes; narrow the range');
      codes.push({ source, minutes: r.minutes, ...(r.step === undefined ? {} : { nativePriceStep: r.step }), ...(r.basis ? { basis: r.basis } : {}) });
      code = codes.length; codeOf.set(key, code);
    }
    visit((bits, i) => { bits[i] = code; });
    for (const fields of r.rows) {
      if (++rows > MAX_CSV_ROWS) throw new AskError(`CSV exceeds ${MAX_CSV_ROWS} rows; narrow the range or price window`);
      yield [iso(r.t), r.t, venueOf(r.id), r.id, source, ...fields].map(cell).join(',') + '\r\n';
    }
  }
  async function* lines() {
    yield columns.join(',') + '\r\n';
    // Keep one UTC day’s coverage in memory; OI keeps the previous day too for native buckets crossing midnight.
    let previous: Chunk | undefined;
    for (let d = Math.floor(q.from / DAY) * DAY; d < q.to; d += DAY) {
      const c = chunk(Math.max(q.from, d), Math.min(q.to, d + DAY));
      for (let a = Math.max(c.from, dataset === 'oi' ? c.from : liveEdge); a < c.to; a += HOUR) {
        for await (const r of data.live(q.dataset, q.ids, a, Math.min(c.to, a + HOUR), q.price)) yield* emit(r, LIVE, c);
      }
      const oiFrom = previous?.from ?? c.from;
      if (order && q.dataset !== 'depth') for await (const { source, data: day } of order.days(c.from, c.to, { ids: q.ids, sections: sections[q.dataset], oiFrom })) {
        const daySource = orderSection ? sectionSourceLabel(day, orderSection) : source;
        for (const r of orderRows(day, q.dataset, ids, oiFrom, c.to)) yield* emit(r, daySource, c, previous);
      }
      const price = q.price;
      if (depth && price) for (let t = Math.floor(c.from / HOUR) * HOUR; t < c.to; t += HOUR) {
        for (const r of await depth.read(ids, Math.max(t, c.from), Math.min(t + HOUR, c.to))) yield* emit(depthRow(r, price, r.minutes, r.storedAs), r.source, c);
      }
      if (previous) finalize(previous);
      if (dataset === 'oi') previous = c; else finalize(c);
    }
    if (previous) finalize(previous);
    for (const id of ids) closeSource(id);
    closeGap(q.to);
  }
  const root = (await exportRoot(data.repo, true))!;
  const debit = await exportBudget(root);
  const folder = await mkdtemp(join(root, `${stamp(now)}_${dataset}_${stamp(q.from)}_${stamp(q.to)}_`));
  const file = `${dataset}.csv${q.gzip ? '.gz' : ''}`;
  try {
    const output = createWriteStream(join(folder, file), { flags: 'wx' });
    const metered = new Transform({ transform(bytes: Buffer, _encoding, done) {
      try { debit(bytes.length); done(null, bytes); } catch (error) { done(error as Error); }
    } });
    if (q.gzip) await pipeline(Readable.from(lines()), createGzip(), metered, output);
    else await pipeline(Readable.from(lines()), metered, output);
    sources.sort((a, b) => a.instrument.localeCompare(b.instrument) || a.from.localeCompare(b.from));
    const manifest = { dataset, file, columns, from: iso(q.from), to: iso(q.to), requestedMarkets: q.ids, markets: [...observed], rows,
      sources, omittedSourceSpans, gaps, omittedGaps, ...(q.price ? { price: q.price } : {}) };
    const readme = `# ${dataset} export\n\n${manifest.from} to ${manifest.to} (exclusive, UTC). ${rows} data rows.\n\nSee manifest.json for markets, source coverage, resolution, and gaps. Within each day rows are grouped by source, not guaranteed chronological.\n`;
    const metadata = JSON.stringify(manifest, null, 2) + '\n';
    debit(Buffer.byteLength(readme) + Buffer.byteLength(metadata));
    await writeFile(join(folder, 'README.md'), readme, { flag: 'wx' });
    await writeFile(join(folder, 'manifest.json'), metadata, { flag: 'wx' });
    return { folder, manifest };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

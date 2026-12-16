import { createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { AskError, type Args } from '../../server/v2/mcp-ask.mts';
import { LIVE, orderflowReader, TERMINAL, type OrderArchive } from '../server/archive-reader.mts';
import { depthArchiveReader } from '../server/depth-archive-reader.mts';
import { venueOf } from '../server/archive-flow.mts';
import { COLUMNS, HOUR, MIN, datasetOf, exportQuestion, minute, type Cell, type ExportData, type Sample } from './schema.mts';
import { depthRow, orderRows } from './rows.mts';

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

async function directory(path: string): Promise<void> {
  try { await mkdir(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const st = await lstat(path);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new AskError('invalid export directory');
}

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
  const depth = dataset === 'depth' && data.archives?.heatmap ? depthArchiveReader(data.archives.heatmap) : undefined;
  const now = data.now(), q = exportQuestion(args, now, [...data.markets(dataset), ...(order?.markets ?? depth?.markets ?? [])]);
  const columns = [...COMMON, ...COLUMNS[q.dataset]], count = (q.to - q.from) / MIN;
  // One bounded coverage index per market; rows themselves are never retained by the writer.
  const held = new Map(q.ids.map(id => [id, new Uint32Array(count)]));
  const codes: Resolution[] = [], codeOf = new Map<string, number>();
  const forEachMinute = (r: Sample, visit: (bits: Uint32Array, i: number) => void) => {
    const bits = held.get(r.id), start = (minute(r.t) - q.from) / MIN;
    if (!bits || start < 0 || !Number.isSafeInteger(r.minutes) || r.minutes < 1 || start + r.minutes > count) return;
    for (let i = start; i < start + r.minutes; i++) visit(bits, i);
  };
  const liveEdge = Math.ceil((now - data.keepMs) / MIN) * MIN;
  let rows = 0;
  function* emit(r: Sample, name: string) {
    if (!held.has(r.id) || !Number.isSafeInteger(r.t) || r.t < q.from || r.t >= q.to) return;
    const source = sourceName(name), key = JSON.stringify([source, r.minutes, r.step, r.basis]);
    let overlaps = false, fits = false;
    forEachMinute(r, (bits, i) => {
      fits = true;
      if (bits[i] && (codes[bits[i]! - 1]?.source === 'live' || q.dataset === 'oi')) overlaps = true;
    });
    if (!fits || (overlaps && name !== LIVE)) return;
    let code = codeOf.get(key);
    if (code === undefined) {
      if (codes.length >= 4096) throw new AskError('too many CSV source or resolution changes; narrow the range');
      codes.push({ source, minutes: r.minutes, ...(r.step === undefined ? {} : { nativePriceStep: r.step }), ...(r.basis ? { basis: r.basis } : {}) });
      code = codes.length; codeOf.set(key, code);
    }
    forEachMinute(r, (bits, i) => { bits[i] = code; });
    for (const fields of r.rows) {
      if (++rows > MAX_CSV_ROWS) throw new AskError(`CSV exceeds ${MAX_CSV_ROWS} rows; narrow the range or price window`);
      yield [iso(r.t), r.t, venueOf(r.id), r.id, source, ...fields].map(cell).join(',') + '\r\n';
    }
  }
  async function* lines() {
    yield columns.join(',') + '\r\n';
    // Complete the live pass first; archive observations may fill its holes but never replace a live sample.
    for (let a = Math.max(q.from, dataset === 'oi' ? q.from : liveEdge); a < q.to; a += HOUR) {
      for await (const r of data.live(q.dataset, q.ids, a, Math.min(q.to, a + HOUR), q.price)) yield* emit(r, LIVE);
    }
    const ids = new Set(q.ids);
    if (order && q.dataset !== 'depth') for await (const { source, data: day } of order.days(q.from, q.to, { ids: q.ids, sections: sections[q.dataset] })) {
      for (const r of orderRows(day, q.dataset, ids, q.from, q.to)) yield* emit(r, source);
    }
    const price = q.price;
    if (depth && price) for (let t = Math.floor(q.from / HOUR) * HOUR; t < q.to; t += HOUR) {
      for (const r of await depth.read(ids, Math.max(t, q.from), Math.min(t + HOUR, q.to))) yield* emit(depthRow(r, price, r.minutes, r.storedAs), r.source);
    }
  }
  const root = resolve(data.repo, 'data'), exports = join(root, 'exports');
  await directory(root); await directory(exports);
  const folder = await mkdtemp(join(exports, `${stamp(now)}_${dataset}_${stamp(q.from)}_${stamp(q.to)}_`));
  const file = `${dataset}.csv${q.gzip ? '.gz' : ''}`;
  try {
    const output = createWriteStream(join(folder, file), { flags: 'wx' });
    if (q.gzip) await pipeline(Readable.from(lines()), createGzip(), output);
    else await pipeline(Readable.from(lines()), output);
    const sources: SourceSpan[] = [], gaps: [string, string][] = [], observed = new Set<string>();
    const complete = new Uint16Array(count);
    let omittedSourceSpans = 0, omittedGaps = 0;
    for (const [instrument, bits] of held) for (let i = 0; i < count;) {
      const code = bits[i]!, start = i++;
      while (i < count && bits[i] === code) i++;
      if (!code) continue;
      observed.add(instrument);
      for (let j = start; j < i; j++) complete[j]!++;
      if (sources.length < 8192) sources.push({ ...codes[code - 1]!, instrument, from: iso(q.from + start * MIN), to: iso(q.from + i * MIN) });
      else omittedSourceSpans++;
    }
    for (let i = 0; i < count;) {
      if (held.size && complete[i] === held.size) { i++; continue; }
      const start = i++;
      while (i < count && (!held.size || complete[i] !== held.size)) i++;
      if (gaps.length < 8192) gaps.push([iso(q.from + start * MIN), iso(q.from + i * MIN)]);
      else omittedGaps++;
    }
    const manifest = { dataset, file, columns, from: iso(q.from), to: iso(q.to), requestedMarkets: q.ids, markets: [...observed], rows,
      sources, omittedSourceSpans, gaps, omittedGaps, ...(q.price ? { price: q.price } : {}) };
    await writeFile(join(folder, 'README.md'), `# ${dataset} export\n\n${manifest.from} to ${manifest.to} (exclusive, UTC). ${rows} data rows.\n\nSee manifest.json for markets, source coverage, resolution, and gaps. Rows are grouped by source, not guaranteed chronological.\n`, { flag: 'wx' });
    await writeFile(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    return { folder, manifest };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

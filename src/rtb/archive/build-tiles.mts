import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAX_FILE_BYTES } from '../../app/archive/archive-source.ts';
import { headUrl, packMs, packStartOf, packUrl, packWindows, TILE_LEVELS, type TilesInfo } from '../../app/archive/tiles.ts';
import type { HistoryColumn, HistoryLatest } from '../../shared/history-hour.ts';
import { COLUMN_MS, DepthRecorder, MIN_BIN_USD, type Column } from '../../shared/recorder.ts';
import { encodeTile, type EncFile } from './encode-tile.mts';
import type { ArchiveBook, ArchiveCoverage } from './notice-coverage.ts';

export const DAY_MS = 1440 * COLUMN_MS;
// Keep fine packs small for the existing client's per-file and cache budgets.
export const PACK_SPAN = 128;
const BLOCK_MS = Math.max(...TILE_LEVELS) * COLUMN_MS;

type Minute = HistoryColumn & { own?: true };
export interface DepthSource {
  provenance: readonly string[];
  imported?: boolean;
  /** Keep each retained row's origin when combining sources. */
  origin?: (row: Minute) => Pick<ArchiveBook, 'provenance' | 'imported'>;
  minBinUsd?: number;
  /** Floor for fallback-only windows when this source combines own and fallback minutes. */
  fallbackMinBinUsd?: number;
  /** Per-window bin floor when ranked providers need different floors (overrides minBinUsd/fallbackMinBinUsd). */
  minBinUsdOf?: (rows: readonly Minute[], start: number, end: number) => number;
  /** Read recorded UTC minutes of one book in [from, to), never creating rows for gaps. */
  read(book: string, from: number, to: number): readonly Minute[];
}

/** Own minutes replace fallback minutes, even when the own book was recorded empty. */
export function preferOwn(own: DepthSource, fallback: DepthSource): DepthSource {
  const ownOrigin = { provenance: own.provenance, imported: own.imported === true };
  const fallbackOrigin = { provenance: fallback.provenance, imported: fallback.imported === true };
  return {
    provenance: [...own.provenance, ...fallback.provenance],
    minBinUsd: own.minBinUsd ?? MIN_BIN_USD,
    fallbackMinBinUsd: fallback.minBinUsd ?? MIN_BIN_USD,
    origin: row => row.own ? ownOrigin : fallbackOrigin,
    read(book, from, to) {
      const minutes = new Map(fallback.read(book, from, to).map(row => [row.column.t, row]));
      for (const row of own.read(book, from, to)) minutes.set(row.column.t, { ...row, own: true });
      return [...minutes.values()];
    },
  };
}

interface Pack { level: number; path: string; bytes: number }
export interface TileBuild {
  from: number; to: number; firstMinute: number | null; lastMinute: number | null;
  minutes: number; manifestBytes: number; packs: Pack[];
}
interface Options {
  columns: DepthSource; books: readonly string[]; from: number; to: number; outDir: string;
  /** Observe the first window per book in each pack, with its exact source minutes, for independent verification. */
  sample?: (packPath: string, book: string, merged: Column, minutes: readonly Minute[], step: number) => void;
  reuse?: (path: string, from: number, to: number) => number | undefined;
  reuseHead?: boolean;
  admit?: (bytes: number) => void;
}

function checkMinutes(rows: readonly Minute[], book: string, from: number, to: number): void {
  let previous = -Infinity;
  for (const { inst, column: c, step } of rows) {
    if (inst !== book || c.t < from || c.t >= to || c.t % COLUMN_MS !== 0 || c.t <= previous ||
      !Number.isInteger(c.n) || c.n <= 0 || !Number.isFinite(step) || step <= 0 ||
      c.bins.length !== c.bid.length || c.bins.length !== c.ask.length) throw new Error(`Invalid depth minute for ${book} at ${c.t}`);
    previous = c.t;
  }
}

/** Select one contiguous run on a single grid. When grids differ, start with the run containing the first authoritative minute. */
function gridRun(rows: readonly Minute[], start: number, end: number): { lo: number; hi: number; step: number } {
  let pick = start;
  for (let i = start; i < end; i++) if (rows[i]!.own) { pick = i; break; }
  const { step } = rows[pick]!;
  let lo = pick, hi = pick + 1;
  while (lo > start && rows[lo - 1]!.step === step) lo--;
  while (hi < end && rows[hi]!.step === step) hi++;
  return { lo, hi, step };
}

function intervals(days: ReadonlyMap<number, ReadonlyMap<string, ArchiveBook>>): ArchiveCoverage[] {
  const spans: ArchiveCoverage[] = [];
  let previous = '';
  for (const [from, entries] of [...days].sort(([a], [b]) => a - b)) {
    const key = [...entries.keys()].sort(), signature = key.join('\n'), last = spans.at(-1);
    if (last && last.to === from && signature === previous) last.to += DAY_MS;
    else spans.push({ from, to: from + DAY_MS, books: key.map(id => entries.get(id)!) });
    previous = signature;
  }
  return spans;
}

/** Build a BTC tile snapshot from complete UTC days. Extending it requires the original minutes again, not quantized prior packs. */
export function buildTiles({ columns, books, from, to, outDir, sample, reuse, reuseHead, admit }: Options): TileBuild {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from % DAY_MS || to % DAY_MS ||
    from >= to || to > Date.now()) throw new Error('Tile range must be completed UTC days');
  const ids = [...new Set(books)].sort(), base = join(outDir, 'btc'), latestPath = join(base, 'latest.json');
  let previous: string | undefined;
  try { previous = readFileSync(latestPath, 'utf8'); }
  catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error; }
  if (previous !== undefined) {
    const prior = JSON.parse(previous)?.archive;
    if (prior?.from !== from || typeof prior.to !== 'number' || prior.to > to) throw new Error('Use a new archive directory to change the start or shorten a snapshot');
  }
  const result: TileBuild = { from, to, firstMinute: null, lastMinute: null, minutes: 0, manifestBytes: 0, packs: [] };
  const steps = new Map<string, number>(), coverage = new Map<number, Map<string, ArchiveBook>>();
  const defaultOrigin = { provenance: columns.provenance, imported: columns.imported === true };
  const originOf = columns.origin ?? (() => defaultOrigin);
  for (let start = packStartOf(from, TILE_LEVELS.at(-1)!, PACK_SPAN); start <= to; start += BLOCK_MS) {
    const lo = Math.max(from, start), hi = Math.min(to, start + BLOCK_MS);
    const levels = TILE_LEVELS.map(level => {
      const files = new Map<number, EncFile>();
      const len = packMs(level, PACK_SPAN), head = packStartOf(to, level, PACK_SPAN);
      for (let p = packStartOf(lo, level, PACK_SPAN); p < hi || (p === head && p === hi && hi === to && p < start + BLOCK_MS); p += len) {
        files.set(p, { level, packStart: p, windows: packWindows(level, PACK_SPAN), head: p === head, through: p === head ? to : p + len, books: [] });
      }
      return { level, files };
    });
    const reused = new Map<EncFile, number>();
    if (reuse) for (const { level, files } of levels) for (const file of files.values()) {
      if (file.head && !reuseHead) continue;
      const bytes = reuse(file.head ? headUrl(base, level) : packUrl(base, level, file.packStart), file.packStart, file.through);
      if (bytes !== undefined) reused.set(file, bytes);
    }
    const needsMerge = levels.some(({ files }) => [...files.values()].some(file => !reused.has(file)));
    for (const book of ids) {
      const rows = lo < hi ? [...columns.read(book, lo, hi)].sort((a, b) => a.column.t - b.column.t) : [];
      if (!rows.length) continue;
      checkMinutes(rows, book, lo, hi);
      const first = rows[0]!, last = rows.at(-1)!;
      result.minutes += rows.length;
      result.firstMinute = Math.min(result.firstMinute ?? Infinity, first.column.t);
      result.lastMinute = Math.max(result.lastMinute ?? -Infinity, last.column.t);
      steps.set(book, last.step);
      for (let i = 0; i < rows.length; ) {
        const row = rows[i]!, day = Math.floor(row.column.t / DAY_MS) * DAY_MS, origin = originOf(row);
        let entries = coverage.get(day);
        if (!entries) coverage.set(day, entries = new Map());
        const entry = { id: book, step: row.step, ...origin };
        entries.set(JSON.stringify(entry), entry);
        // A run only contributes its book/grid/provider combination once per UTC day.
        while (++i < rows.length) {
          const next = rows[i]!;
          if (next.column.t >= day + DAY_MS || next.step !== row.step || originOf(next) !== origin) break;
        }
      }
      if (!needsMerge) continue;
      const recorders = new Map<number, DepthRecorder>();
      const recorder = (floor: number) => {
        let rec = recorders.get(floor);
        if (!rec) {
          rec = new DepthRecorder({ now: () => hi, retentionMs: BLOCK_MS, minBinUsd: floor, mergedCacheBins: 0,
            store: { load: () => rows.map(({ column, step }) => ({ instrumentId: book, column, step })),
              save: () => { throw new Error('Archive recorder cannot save'); }, prune: () => { throw new Error('Archive recorder cannot prune'); } },
          });
          recorders.set(floor, rec);
        }
        return rec;
      };
      for (const { level, files } of levels) {
        const ms = level * COLUMN_MS;
        let at = 0;
        while (at < rows.length) {
          const t = Math.floor(rows[at]!.column.t / ms) * ms;
          let end = at + 1;
          while (end < rows.length && rows[end]!.column.t < t + ms) end++;
          const p = packStartOf(t, level, PACK_SPAN), file = files.get(p)!;
          if (reused.has(file)) { at = end; continue; }
          const { lo: i, hi: j, step } = gridRun(rows, at, end);
          let floor = columns.minBinUsdOf ? columns.minBinUsdOf(rows, i, j) : columns.minBinUsd ?? MIN_BIN_USD;
          if (!columns.minBinUsdOf && columns.fallbackMinBinUsd !== undefined) {
            let hasOwn = false;
            for (let k = i; k < j && !hasOwn; k++) hasOwn = rows[k]!.own === true;
            if (!hasOwn) floor = columns.fallbackMinBinUsd;
          }
          const [merged] = recorder(floor).query(book, rows[i]!.column.t, rows[j - 1]!.column.t + COLUMN_MS, ms);
          if (!merged || merged.t !== t) throw new Error(`Could not merge ${book} at ${t}`);
          const prior = file.books.at(-1);
          if (prior?.[0] !== book) {
            file.books.push([book, []]);
            sample?.(file.head ? headUrl(base, level) : packUrl(base, level, p), book, merged, rows.slice(i, j), step);
          }
          file.books.at(-1)![1].push({ ...merged, index: (t - p) / ms, step, open: t + ms > to, cut: i !== at || j !== end });
          at = end;
        }
      }
    }
    for (const { level, files } of levels) for (const file of files.values()) {
      const path = file.head ? headUrl(base, level) : packUrl(base, level, file.packStart);
      const existing = reused.get(file);
      if (existing !== undefined) { result.packs.push({ level, path, bytes: existing }); continue; }
      const bytes = encodeTile(file);
      if (bytes.byteLength > MAX_FILE_BYTES) throw new Error(`Tile exceeds the reader's ${MAX_FILE_BYTES}-byte cap: ${path}`);
      mkdirSync(dirname(path), { recursive: true });
      admit?.(bytes.byteLength);
      writeFileSync(path, new Uint8Array(bytes));
      result.packs.push({ level, path, bytes: bytes.byteLength });
    }
  }
  const info: TilesInfo = { v: 1, levels: [...TILE_LEVELS], packSpan: PACK_SPAN, through: to,
    first: packStartOf(result.firstMinute ?? to, TILE_LEVELS[0]!, TILE_LEVELS[0]!) };
  // There are no m1 hour files in this archive; only the tiles section advertises depth.
  const latest: HistoryLatest & { archive: object } = { v: 1, coin: 'BTC', first: null, last: null, open: null,
    steps: Object.fromEntries([...steps].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)), tiles: info,
    archive: { from, to, provenance: columns.provenance, coverage: intervals(coverage), minutes: result.minutes, firstMinute: result.firstMinute, lastMinute: result.lastMinute } };
  const manifest = JSON.stringify(latest) + '\n';
  result.manifestBytes = Buffer.byteLength(manifest);
  admit?.(result.manifestBytes);
  writeFileSync(latestPath, manifest);
  return result;
}

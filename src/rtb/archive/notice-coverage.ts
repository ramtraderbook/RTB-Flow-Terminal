export interface ArchiveBook { id: string; step: number; provenance: readonly string[]; imported: boolean }
/** UTC days with the same set of recorded book/grid/provider combinations. This is not a claim of minute coverage. */
export interface ArchiveCoverage { from: number; to: number; books: readonly ArchiveBook[] }

const DAY = 86_400_000;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const day = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15 && value % DAY === 0;

export function archiveCoverage(manifest: unknown): readonly ArchiveCoverage[] {
  const archive = record(record(manifest)?.archive), raw = archive?.coverage;
  if (!Array.isArray(raw) || !day(archive?.from) || !day(archive?.to)) return [];
  const spans: ArchiveCoverage[] = [];
  let end = archive.from;
  for (const value of raw) {
    const span = record(value);
    if (!span || !day(span.from) || !day(span.to) || span.from < end || span.to <= span.from || span.to > archive.to || !Array.isArray(span.books) || !span.books.length) return [];
    const books: ArchiveBook[] = [];
    for (const value of span.books) {
      const book = record(value);
      if (!book || typeof book.id !== 'string' || !book.id || typeof book.step !== 'number' || !Number.isFinite(book.step) || book.step <= 0 ||
          typeof book.imported !== 'boolean' || !Array.isArray(book.provenance) || !book.provenance.every((p: unknown) => typeof p === 'string')) return [];
      books.push({ id: book.id, step: book.step, provenance: book.provenance, imported: book.imported });
    }
    spans.push({ from: span.from, to: span.to, books });
    end = span.to;
  }
  return spans;
}

export interface NoticeCache {
  span: ArchiveCoverage; lang: string; markets: object; ids: string; hint: boolean; room: number; lines: string[]; width: number;
}
interface LocalArchive {
  coverage: readonly ArchiveCoverage[];
  listener?: () => void;
  held?: NoticeCache;
}
const bySource = new WeakMap<object, LocalArchive>(), byHealer = new WeakMap<object, LocalArchive>();

export const localArchiveNotice = (source: object): LocalArchive | undefined => bySource.get(source);

/** Register only from attachLocalDepthArchive; hosted and browser archives never participate. */
export function registerLocalArchive<T extends object>(source: object, healer: T): T {
  const archive: LocalArchive = { coverage: [] };
  bySource.set(source, archive);
  byHealer.set(healer, archive);
  return healer;
}

export function archiveManifestArrived(healer: object, manifest: unknown): void {
  const archive = byHealer.get(healer);
  if (!archive) return;
  const coverage = archiveCoverage(manifest);
  if (JSON.stringify(archive.coverage) === JSON.stringify(coverage)) return;
  archive.coverage = coverage;
  archive.held = undefined;
  archive.listener?.();
}

export function watchArchiveNotice(source: object, repaint: () => void): void {
  const archive = bySource.get(source);
  if (archive) archive.listener = repaint;
}


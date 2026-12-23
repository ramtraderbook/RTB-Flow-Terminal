import { AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE } from './aggtrades-spec.ts';

export interface ArchiveBook { id: string; step: number; provenance: readonly string[]; imported: boolean }/** UTC days with the same set of recorded book/grid/provider combinations. This is not a claim of minute coverage. */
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



/** One reconstructed order-flow day's archive coverage: the source provenance, markets and whether it is Binance perpetual only. */
export interface OrderflowArchiveCoverage {
  from: number; to: number; markets: readonly string[]; provenance: readonly string[]; perpOnly: boolean;
}
export interface OrderflowCoverageDay {
  day: number; provenance: string; provenanceBySection?: Partial<Record<string, string>>;
  footprint: readonly { inst: string }[]; flow?: readonly { inst: string }[];
  prints?: readonly { id: string }[];
}

const provenanceTokens = (value: unknown): string[] =>
  typeof value === 'string' ? value.split(' + ').map(token => token.trim()).filter(Boolean) : [];

/**
 * Derive archive notice/coverage metadata from reconstructed order-flow days. Days whose provenance includes the
 * aggTrades reconstruction are marked Binance perpetual only and name the instrument actually present in the day.
 */
export function orderflowArchiveCoverage(days: readonly OrderflowCoverageDay[]): readonly OrderflowArchiveCoverage[] {
  const ordered = [...days].sort((a, b) => a.day - b.day);
  const out: OrderflowArchiveCoverage[] = [];
  for (const day of ordered) {
    if (!Number.isSafeInteger(day.day) || day.day < 0 || day.day % DAY !== 0) continue;
    const tokens = [...new Set([day.provenance, ...Object.values(day.provenanceBySection ?? {})].flatMap(provenanceTokens))];
    const perpOnly = tokens.includes(AGGTRADES_PROVENANCE);
    const markets = [...new Set([
      ...day.footprint.map(row => row.inst),
      ...(day.flow ?? []).map(row => row.inst),
      ...(day.prints ?? []).map(row => row.id),
    ].filter(id => id))].sort();
    if (perpOnly) markets.splice(0, markets.length, ...markets.filter(id => id === AGGTRADES_INSTRUMENT));
    const last = out.at(-1);
    if (last && last.to === day.day && last.perpOnly === perpOnly && last.markets.join() === markets.join() &&
        last.provenance.join() === tokens.join()) {
      last.to = day.day + DAY;
    } else {
      out.push({ from: day.day, to: day.day + DAY, markets, provenance: tokens, perpOnly });
    }
  }
  return out;
}

const perpWords: Record<string, string> = {
  en: 'Binance perpetual only, RTB Flow Data aggTrades.',
  es: 'solo perpetuo de Binance, RTB Flow Data aggTrades.',
  de: 'nur Binance-Perpetual, RTB Flow Data aggTrades.',
  fr: 'perpétuel Binance uniquement, RTB Flow Data aggTrades.',
  it: 'solo perpetuo Binance, RTB Flow Data aggTrades.',
  ja: 'Binanceパーペチュアルのみ、RTB Flow Data aggTrades。',
  ko: 'Binance 무기한만, RTB Flow Data aggTrades.',
  pt: 'só perpétuo Binance, RTB Flow Data aggTrades.',
  ru: 'только бессрочный Binance, RTB Flow Data aggTrades.',
  tr: 'yalnızca Binance perpetual, RTB Flow Data aggTrades.',
  uk: 'лише безстроковий Binance, RTB Flow Data aggTrades.',
  zh: '仅 Binance 永续，RTB Flow Data aggTrades。',
};

/** Localized archive notice for an order-flow span reconstructed from aggTrades (Binance perpetual only). */
export function orderflowArchiveNotice(coverage: readonly OrderflowArchiveCoverage[], view: { t0: number; t1: number }, options: { lang: string }): string | null {
  if (!(view.t1 > view.t0)) return null;
  const span = coverage.find(item => item.to > view.t0 && item.from < view.t1 && item.perpOnly);
  if (!span) return null;
  const lang = Object.hasOwn(perpWords, options.lang) ? options.lang : 'en';
  const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${date.formatRange(span.from, span.to - DAY)}: ${perpWords[lang]}`;
}

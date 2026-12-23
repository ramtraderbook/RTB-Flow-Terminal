import { AGGTRADES_INSTRUMENT, AGGTRADES_PROVENANCE } from './aggtrades-spec.ts'; // RTB: aggTrades reconstruction provenance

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

/** Merge contiguous order-flow coverage spans that have the same provenance, markets and Binance-perp-only flag. */
export function mergeOrderflowCoverage(spans: readonly OrderflowArchiveCoverage[]): readonly OrderflowArchiveCoverage[] {
  const ordered = [...spans].sort((a, b) => a.from - b.from);
  const out: { from: number; to: number; markets: string[]; provenance: string[]; perpOnly: boolean }[] = [];
  for (const span of ordered) {
    const last = out.at(-1);
    if (last && last.to === span.from && last.perpOnly === span.perpOnly && last.markets.join() === span.markets.join() &&
        last.provenance.join() === span.provenance.join()) {
      last.to = span.to;
    } else {
      out.push({ from: span.from, to: span.to, markets: [...span.markets], provenance: [...span.provenance], perpOnly: span.perpOnly });
    }
  }
  return out;
}

/**
 * Derive archive notice/coverage metadata from reconstructed order-flow days. Days whose provenance includes the
 * aggTrades reconstruction are marked Binance perpetual only and name the instrument actually present in the day.
 */
export function orderflowArchiveCoverage(days: readonly OrderflowCoverageDay[]): readonly OrderflowArchiveCoverage[] {
  const spans: OrderflowArchiveCoverage[] = [];
  for (const day of days) {
    if (!Number.isSafeInteger(day.day) || day.day < 0 || day.day % DAY !== 0) continue;
    const tokens = [...new Set([day.provenance, ...Object.values(day.provenanceBySection ?? {})].flatMap(provenanceTokens))];
    const tradeInstruments = [...new Set([
      ...day.footprint.map(row => row.inst),
      ...(day.flow ?? []).map(row => row.inst),
    ].filter(id => id))].sort();
    const perpOnly = tokens.includes(AGGTRADES_PROVENANCE) && tradeInstruments.length > 0 &&
      tradeInstruments.every(id => id === AGGTRADES_INSTRUMENT);
    const markets = [...new Set([
      ...tradeInstruments,
      ...(day.prints ?? []).map(row => row.id),
    ].filter(id => id))].sort();
    if (perpOnly) markets.splice(0, markets.length, ...markets.filter(id => id === AGGTRADES_INSTRUMENT));
    spans.push({ from: day.day, to: day.day + DAY, markets, provenance: tokens, perpOnly });
  }
  return mergeOrderflowCoverage(spans);
}

/** Parse the order-flow latest.json coverage metadata (`coverage: [{from, to, markets, provenance, perpOnly}]`). Invalid metadata is ignored. */
export function orderflowManifestCoverage(manifest: unknown): readonly OrderflowArchiveCoverage[] {
  const root = record(manifest), nested = record(root?.orderflow);
  const raw = Array.isArray(root?.coverage) ? root.coverage : Array.isArray(root?.provenance) ? root.provenance
    : Array.isArray(root?.days) ? root.days : Array.isArray(nested?.coverage) ? nested.coverage : null;
  const spans: OrderflowArchiveCoverage[] = [];
  if (raw) {
    for (const value of raw) {
      const entry = record(value);
      const from = entry && day(entry.from) ? entry.from : entry && day(entry.day) ? entry.day : null;
      const to = entry && day(entry.to) ? entry.to : from !== null ? from + DAY : null;
      if (!entry || from === null || to === null || to <= from) return [];
      const provenance = Array.isArray(entry.provenance) && entry.provenance.every((p: unknown) => typeof p === 'string')
        ? [...entry.provenance] : provenanceTokens(entry.provenance);
      const perpOnly = typeof entry.perpOnly === 'boolean' ? entry.perpOnly : provenance.includes(AGGTRADES_PROVENANCE);
      if (!provenance.length && typeof entry.perpOnly !== 'boolean') return [];
      const markets = Array.isArray(entry.markets) && entry.markets.every((m: unknown) => typeof m === 'string')
        ? [...entry.markets] : perpOnly ? [AGGTRADES_INSTRUMENT] : [];
      spans.push({ from, to, markets, provenance, perpOnly });
    }
  } else if (root && day(root.first) && day(root.through) && root.through > root.first && typeof root.provenance === 'string') {
    const provenance = provenanceTokens(root.provenance);
    const perpOnly = provenance.includes(AGGTRADES_PROVENANCE);
    spans.push({ from: root.first, to: root.through, markets: perpOnly ? [AGGTRADES_INSTRUMENT] : [], provenance, perpOnly });
  }
  return mergeOrderflowCoverage(spans);
}

const perpWords: Record<string, string> = {
  en: 'footprint and flow from Binance perp only',
  es: 'huella y flujo solo de Binance perpetuo',
  de: 'Footprint und Flow nur von Binance Perpetual',
  fr: 'empreinte et flux uniquement de Binance perpétuel',
  it: 'footprint e flusso solo di Binance perpetual',
  ja: 'フットプリントとフローはBinance無期限のみ',
  ko: '풋프린트와 흐름은 Binance 무기한만',
  pt: 'pegada e fluxo apenas da Binance perpétuo',
  ru: 'футпринт и поток только с Binance бессрочного',
  tr: 'footprint ve akış yalnızca Binance perpetual',
  uk: 'футпринт і потік лише з Binance безстрокового',
  zh: '足迹与流向仅来自 Binance 永续',
};

/** Every reconstructed Binance-perp-only span the view overlaps, in date order. */
export function orderflowNoticeSpans(coverage: readonly OrderflowArchiveCoverage[], view: { t0: number; t1: number }): readonly OrderflowArchiveCoverage[] {
  if (!(view.t1 > view.t0)) return [];
  return coverage.filter(item => item.perpOnly && item.to > view.t0 && item.from < view.t1).sort((a, b) => a.from - b.from);
}

/** Localized archive notice for the order-flow spans reconstructed from aggTrades (Binance perpetual only). */
export function orderflowArchiveNotice(coverage: readonly OrderflowArchiveCoverage[], view: { t0: number; t1: number }, options: { lang: string }): string | null {
  const spans = orderflowNoticeSpans(coverage, view);
  if (!spans.length) return null;
  const lang = Object.hasOwn(perpWords, options.lang) ? options.lang : 'en';
  const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const ranges: { from: number; to: number }[] = [];
  for (const span of spans) {
    const last = ranges.at(-1);
    if (last && last.to === span.from) last.to = span.to;
    else ranges.push({ from: span.from, to: span.to });
  }
  const when = ranges.map(range => date.formatRange(range.from, range.to - DAY)).join(', ');
  return `${when}: ${perpWords[lang]}`;
}

export interface NoticeCache {
  depth?: ArchiveCoverage; orderflow?: string;
  lang: string; markets: object; ids: string; hint: boolean; room: number; lines: string[]; width: number;
}
interface LocalArchive {
  coverage: readonly ArchiveCoverage[];
  orderflow: readonly OrderflowArchiveCoverage[];
  listener?: () => void;
  held?: NoticeCache;
}
const bySource = new WeakMap<object, LocalArchive>(), byHealer = new WeakMap<object, LocalArchive>();

export const localArchiveNotice = (source: object): LocalArchive | undefined => bySource.get(source);

function archiveFor(source: object): LocalArchive {
  let archive = bySource.get(source);
  if (!archive) { archive = { coverage: [], orderflow: [] }; bySource.set(source, archive); }
  return archive;
}

/** Register only from attachLocalDepthArchive; hosted and browser archives never participate. */
export function registerLocalArchive<T extends object>(source: object, healer: T): T {
  const archive = archiveFor(source);
  archive.coverage = [];
  archive.held = undefined;
  byHealer.set(healer, archive);
  return healer;
}

/** RTB: register the local order-flow archive source so its manifest coverage can reach the legend notice. */
export function registerOrderflowArchive(source: object): void {
  archiveFor(source);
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

/** RTB: order-flow latest.json provenance/coverage arrived for a local archive source. */
export function orderflowArchiveManifestArrived(source: object, manifest: unknown): void {
  const archive = archiveFor(source);
  const orderflow = orderflowManifestCoverage(manifest);
  if (JSON.stringify(archive.orderflow) === JSON.stringify(orderflow)) return;
  archive.orderflow = orderflow;
  archive.held = undefined;
  archive.listener?.();
}

export function watchArchiveNotice(source: object, repaint: () => void): void {
  const archive = bySource.get(source);
  if (archive) archive.listener = repaint;
}

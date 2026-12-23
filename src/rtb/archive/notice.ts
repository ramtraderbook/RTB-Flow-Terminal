import { language, t } from '../../app/i18n.ts';
import { heatmapSourceOf, inScope, kindOf } from '../../app/scope.ts';
import type { AppState } from '../../app/store.ts';
import { wrapText } from '../../app/text-fit.ts';

import { localArchiveNotice, orderflowArchiveNotice, type ArchiveCoverage, type OrderflowArchiveCoverage } from './notice-coverage.ts';
export { watchArchiveNotice, orderflowArchiveCoverage, orderflowArchiveNotice, orderflowManifestCoverage, registerOrderflowArchive, orderflowArchiveManifestArrived } from './notice-coverage.ts'; // RTB: order-flow notice wiring

export interface NoticeView { t0: number; t1: number }
export interface NoticeOptions { lang: string; ids: readonly string[]; scopeControls?: { both: string; perp: string }; label?: (id: string) => string }
const DAY = 86_400_000;

// Keep these sentences local to RTB. The runtime below uses the app's active language and translated control names.
const words = {
  en: ['Before {date}', 'only {books}, {step} bins.', 'Choose {both} or {perp} to see it.', 'Select an archived book to see it.'],
  es: ['Antes del {date}', 'solo {books}, tramos de {step}.', 'Elegí {both} o {perp} para verlo.', 'Seleccioná un libro del archivo para verlo.'],
  de: ['Vor dem {date}', 'nur {books}, Stufen von {step}.', 'Wähle {both} oder {perp}, um den Verlauf zu sehen.', 'Wähle ein archiviertes Orderbuch.'],
  fr: ['Avant le {date}', '{books} uniquement, par paliers de {step}.', 'Choisissez {both} ou {perp} pour voir cet historique.', 'Sélectionnez un carnet archivé.'],
  it: ['Prima del {date}', 'solo {books}, fasce da {step}.', 'Scegli {both} o {perp} per vedere lo storico.', 'Seleziona un book archiviato.'],
  ja: ['{date}より前', '{books}のみ、価格刻みは{step}。', '表示するには「{both}」または「{perp}」を選択。', '表示するには保存済みの板を選択。'],
  ko: ['{date} 이전', '{books}만 기록됨, 가격 간격 {step}.', '보려면 {both} 또는 {perp}를 선택하세요.', '보려면 보관된 호가창을 선택하세요.'],
  pt: ['Antes de {date}', 'só {books}, faixas de {step}.', 'Selecione {both} ou {perp} para ver o histórico.', 'Selecione um livro de ofertas arquivado.'],
  ru: ['До {date}', 'только {books}, шаг цены {step}.', 'Для просмотра выберите «{both}» или «{perp}».', 'Выберите стакан из архива.'],
  tr: ['{date} öncesi', 'yalnızca {books}, {step} fiyat aralığı.', 'Görmek için {both} veya {perp} seçin.', 'Arşivlenmiş bir emir defteri seçin.'],
  uk: ['До {date}', 'лише {books}, крок ціни {step}.', 'Для перегляду виберіть «{both}» або «{perp}».', 'Виберіть книгу заявок з архіву.'],
  zh: ['{date}之前', '仅有{books}，价格档距为{step}。', '选择“{both}”或“{perp}”查看。', '选择已归档的订单簿查看。'],
} as const;
const shortLanguage = (lang: string): keyof typeof words => Object.hasOwn(words, lang) ? lang as keyof typeof words : 'en';

function importedSpan(coverage: readonly ArchiveCoverage[], view: NoticeView): ArchiveCoverage | undefined {
  if (!(view.t1 > view.t0)) return;
  return coverage.find(s => s.to > view.t0 && s.from < view.t1 && s.books.some(b => b.imported));
}

function describe(span: ArchiveCoverage, before: boolean, options: NoticeOptions): string {
  const lang = shortLanguage(options.lang), [earlier, details, chooseScope, chooseBook] = words[lang];
  const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const when = before ? earlier.replace('{date}', date.format(span.to)) : date.formatRange(span.from, span.to - DAY);
  const amount = new Intl.NumberFormat(lang, { maximumFractionDigits: 9 });
  const list = (items: Iterable<string>) => new Intl.ListFormat(lang, { type: 'unit', style: 'short' }).format(items);
  const label = options.label ?? ((id: string) => id);
  const names = list(new Set(span.books.map(b => label(b.id)))), steps = list(new Set(span.books.map(b => `$${amount.format(b.step)}`)));
  const body = details.replace('{books}', () => names).replace('{step}', () => steps);
  const controls = options.scopeControls;
  const hint = span.books.some(b => options.ids.includes(b.id)) ? '' : controls
    ? chooseScope.replace('{both}', () => controls.both).replace('{perp}', () => controls.perp) : chooseBook;
  return `${when}: ${body}${hint ? ` ${hint}` : ''}`;
}

export function archiveNotice(coverage: readonly ArchiveCoverage[], view: NoticeView, options: NoticeOptions): string | null {
  const span = importedSpan(coverage, view);
  return span ? describe(span, useCutoff(coverage, span), options) : null;
}

function useCutoff(coverage: readonly ArchiveCoverage[], span: ArchiveCoverage): boolean {
  return span === coverage[0] && coverage.some(s => s.from === span.to && !s.books.some(b => b.imported));
}

type DepthRow = { lines: readonly string[]; width: number };
type NoticeState = Pick<AppState, 'markets' | 'scope' | 'disabledVenues' | 'levels' | 'heatmapSource'> & { layer?: AppState['layer'] };
/** Append to the ordinary legend row, or reserve its own row if the normal depth-start label is hidden. */
function orderflowSpan(coverage: readonly OrderflowArchiveCoverage[], view: NoticeView): OrderflowArchiveCoverage | undefined {
  if (!(view.t1 > view.t0)) return;
  return coverage.find(span => span.to > view.t0 && span.from < view.t1 && span.perpOnly);
}

export function withArchiveNotice(source: object, state: NoticeState, view: NoticeView, enabled: () => readonly string[], measure: (text: string) => number,
  legendRoom: number, corner: () => number | undefined, depth: DepthRow | null): DepthRow | null {
  const archive = localArchiveNotice(source);
  if (!archive || state.layer === 'liquidation') return depth;
  const span = state.levels ? importedSpan(archive.coverage, view) : undefined;
  const orderSpan = orderflowSpan(archive.orderflow, view); // RTB: order-flow days reconstructed from aggTrades
  if (!span && !orderSpan) return depth;
  const active = enabled(), ids = active.join(','), lang = language();
  const hint = !!span && state.scope === 'spot' && heatmapSourceOf(state) === 'aggregated' && state.levels!.books.some(b => span.books.some(a => a.id === b.id) &&
    !state.disabledVenues.includes(b.venue) && inScope('perp', state.markets, b.id));
  const x = corner(), room = Math.round(Math.max(40, Math.min(legendRoom, x === undefined ? Infinity : x - 20) - 12));
  let held = archive.held;
  if (!held || held.depth !== span || held.orderflow !== orderSpan || held.lang !== lang || held.markets !== state.markets || held.hint !== hint || held.ids !== ids || held.room !== room) {
    const lines: string[] = [];
    if (span && state.levels) {
      const label = (id: string): string => {
        const venue = state.markets.find(m => (m.instrumentId ?? m.id) === id)?.venue, kind = kindOf(state.markets, id);
        return venue && kind ? `${venue.charAt(0).toUpperCase()}${venue.slice(1)} ${kind === 'perp' ? t('Perp').toLocaleLowerCase(lang) : t('Spot').toLocaleLowerCase(lang)}` : id;
      };
      const text = describe(span, useCutoff(archive.coverage, span), { ids: active, lang, label, scopeControls: hint ? { both: t('Both'), perp: t('Perp') } : undefined });
      lines.push(...wrapText(measure, text, room, 5));
    }
    if (orderSpan) {
      const text = orderflowArchiveNotice([orderSpan], view, { lang });
      if (text) lines.push(...wrapText(measure, text, room, 5));
    }
    archive.held = held = { depth: span, orderflow: orderSpan, lang, markets: state.markets, ids, hint, room, lines,
      width: 12 + Math.max(0, ...lines.map(measure)) };
  }
  return depth ? { lines: [...depth.lines, ...held.lines], width: Math.max(depth.width, held.width) } : held;
}

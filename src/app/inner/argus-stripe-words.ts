import { CONTROL_BY_ID } from '../bar/catalog.ts';
import { fixedFormat } from '../format.ts';
import { language, t, tn } from '../i18n.ts';
import type { Ago, Stands } from './argus-news.ts';
import type { ArgusNews } from './files.ts';

/**
 * What Argus's stripe says: short, in capitals, and in several lengths. Kept apart from its other words so that the Guide's figure can say the same without them
 * (argus-figure.ts). Pure, tests/inner-argus-news.test.mts.
 */
const NAME = CONTROL_BY_ID.get('argus')!.label();
export const joined = (...parts: string[]): string => parts.filter(Boolean).join(' · ');
/** How far the price went, "−0.52 %"; '' where that was not said. `short`: with no more decimals than say something, for the stripe. */
export function moveOf({ change }: ArgusNews, short = false): string {
  if (change === null) return ''; const size = Math.abs(change) * 100, text = fixedFormat(short && size >= 0.095 ? size < 99.5 ? 1 : 0 : 2).format(size); return `${/[1-9]/.test(text) ? change < 0 ? '−' : '+' : ''}${text} %`;
}
/** In what time it did; and both together. */
export const spanOf = ({ span }: ArgusNews): string => span === null ? '' : span % 60 === 0 ? t('in {n} h', { n: span / 60 }) : t('in {n} min', { n: span });
export function changeWords(n: ArgusNews, short = false): string {
  const { span } = n, change = moveOf(n, short); return !change || span === null ? '' : span % 60 === 0 ? t('{change} in {n} h', { change, n: span / 60 }) : t('{change} in {n} min', { change, n: span });
}

/** What the stripe says of the news, at length and in short. */
function headline({ kind, side }: ArgusNews): readonly [string, string] {
  const up = side === 'up';
  if (!side) return kind === 'alts-volume' ? [t('Heavy altcoin trading'), t('Altcoin trading')] : kind === 'alts' || kind === 'market' ? [t('Unusual market moves'), t('Market moves')] : [t('Unusual BTC trading'), t('BTC trading')];
  switch (kind) {
    case 'liquidations': return up ? [t('BTC shorts liquidated'), t('Shorts liquidated')] : [t('BTC longs liquidated'), t('Longs liquidated')];
    case 'alts-volume': return up ? [t('Heavy altcoin buying'), t('Altcoin buying')] : [t('Heavy altcoin selling'), t('Altcoin selling')];
    case 'alts': return up ? [t('Altcoins rise together'), t('Altcoins rise')] : [t('Altcoins fall together'), t('Altcoins fall')];
    case 'market': return up ? [t('Whole market rises'), t('Market rises')] : [t('Whole market falls'), t('Market falls')];
    default: return up ? [t('Heavy BTC buying'), t('BTC buying')] : [t('Heavy BTC selling'), t('BTC selling')];
  }
}
const agoWords = ({ n, unit }: Ago): readonly [string, string] => unit === 'min' ? [t('last alert {n} min ago', { n }), t('{n} min ago', { n })] : unit === 'h' ? [t('last alert {n} h ago', { n }), t('{n} h ago', { n })]
  : [tn(n, 'last alert {n} day ago', 'last alert {n} days ago'), tn(n, '{n} day ago', '{n} days ago')];
/** What the stripe says, the fullest first: it shows the first of these that it has the room for. */
export function stripeTexts(s: Stands): string[] {
  const all = ((): string[] => {
    switch (s.what) {
      case 'news': { const [long, short] = headline(s.news), change = changeWords(s.news, true); return [joined(long, change), joined(short, change), long, short]; }
      case 'warning': {
        // Bigger than what, wherever there is room for it: "big" alone everyone measures by another ruler. In the tightest form the minutes have their sign.
        const whole = s.than === 'usual' ? t('BTC move likely bigger than usual') : t('BTC move likely bigger than last hour'), long = t('Bigger BTC move likely'), short = t('Bigger move likely'), left = t('{n} min left', { n: s.left }), min = t('{n} min', { n: s.left }), sign = `${s.left}'`;
        return [joined(whole, left), joined(whole, min), joined(whole, sign), joined(long, left), joined(long, min), joined(long, sign), joined(short, min), joined(short, sign), short];
      }
      case 'last': return [...agoWords(s.ago).map(ago => joined(NAME, ago)), NAME];
      case 'offline': return [joined(NAME, t('offline')), NAME];
      default: return [NAME];
    }
  })();
  return [...new Set(all)];
}
/** The same in capitals, as its lamps write them. */
export const stripeWords = (s: Stands): string[] => [...new Set(stripeTexts(s).map(capitals))];
/** What the Design Studio's pictures of it say: a price move that nobody measured, with nothing in it that sounds like advice. */
export const exampleWords = (): { readonly words: readonly string[]; readonly plain: readonly string[] } => {
  const move = { t: 0, kind: 'flow-perp', side: 'up', coin: 'BTC', change: 0.004, span: 1 } as const, plain = [joined('BTC', changeWords(move, true)), joined('BTC', moveOf(move, true))]; return { plain, words: plain.map(capitals) };
};
/** As the page's language writes them: a Turkish i keeps its dot. */
const capitals = (text: string): string => text.toLocaleUpperCase(language());

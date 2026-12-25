import { clockYear } from '../format.ts';
import { t } from '../i18n.ts';
import type { Stands } from './argus-news.ts';
import { changeWords, joined } from './argus-stripe-words.ts';
import { clockWords, kindName, lookedWords, type Says } from './argus-words.ts';
import type { ArgusNews, ArgusWarning } from './files.ts';

/**
 * The words of Argus's news: a sentence for the list and for the stripe's tip. They say what happened, never what comes of it. What the stripe itself says:
 * argus-stripe-words.ts. Pure, tests/inner-argus-news.test.mts.
 */
/** What happened, in a sentence. */
export function newsWords({ kind, side, coin }: ArgusNews): string {
  const up = side === 'up', name = { coin: coin ?? '' };
  if (!side) switch (kind) {
    case 'book': return t('Bitcoin orders near the price shift to one side');
    case 'alts-volume': return t('Heavy trading across altcoins');
    case 'alts': case 'market': return t('Unusual moves across the market');
    case 'holds': case 'leads': case 'lags': return t('{coin} goes its own way', name);
    default: return t('Unusual Bitcoin trading');
  }
  switch (kind) {
    case 'flow-spot': return up ? t('Heavy Bitcoin buying on the spot market') : t('Heavy Bitcoin selling on the spot market');
    case 'flow-perp': return up ? t('Heavy Bitcoin buying in perpetuals') : t('Heavy Bitcoin selling in perpetuals');
    case 'liquidations': return up ? t('Many Bitcoin shorts liquidated') : t('Many Bitcoin longs liquidated');
    case 'steady': return up ? t('Steady Bitcoin buying on the spot market') : t('Steady Bitcoin selling on the spot market');
    case 'large': return up ? t('Bitcoin buying in large single trades') : t('Bitcoin selling in large single trades');
    case 'absorbed': return up ? t('Heavy Bitcoin buying, yet the price hardly moves') : t('Heavy Bitcoin selling, yet the price hardly moves');
    case 'interest': return up ? t('Bitcoin\'s open interest rises fast') : t('Bitcoin\'s open interest falls fast');
    case 'book': return up ? t('More Bitcoin orders wait near the price') : t('Fewer Bitcoin orders wait near the price');
    case 'alts-volume': return up ? t('Heavy buying across altcoins') : t('Heavy selling across altcoins');
    case 'alts': return up ? t('Many altcoins rise together') : t('Many altcoins fall together');
    case 'market': return up ? t('The whole market rises') : t('The whole market falls');
    case 'holds': return up ? t('{coin} holds up while others fall', name) : t('{coin} goes its own way', name);
    case 'leads': return up ? t('{coin} rises more than similar coins', name) : t('{coin} falls more than similar coins', name);
    case 'lags': return up ? t('{coin} lags behind while similar coins rise', name) : t('{coin} falls less than similar coins', name);
  }
}
/** All of it, with its moment under the sentence: for the stripe's tip. */
export const newsLines = (n: ArgusNews): string => `${newsWords(n)}\n${joined(changeWords(n), clockYear(n.t))}`;

/** The stripe's tip: the whole sentence with its moment. `last`: the last thing Argus said; `checked`: when it last looked, null where it cannot be reached; `lamp`: that of the stripe is lit. */
export function stripeTip(s: Stands, says: Says, last: ArgusNews | ArgusWarning | null, checked: number | null, lamp: boolean): string {
  const words = s.what === 'news' ? newsLines(s.news) : s.what === 'last' && last ? 'came' in last ? `${kindName(last.kind)}\n${clockYear(last.t)}` : newsLines(last)
    : s.what === 'offline' ? checked === null ? clockWords('missing') : lookedWords(checked) : clockWords(says);
  return lamp ? `${words}\n${t('Something else has happened too. Press for the list.')}` : words;
}

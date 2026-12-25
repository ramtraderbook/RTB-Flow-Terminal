import { clock, price as fmtPrice, spanClock } from '../format.ts';
import { t } from '../i18n.ts';
import type { InfoLine } from '../infobox.ts';
import { SKIRON_HOLDS, skironEdge, type SkironMap } from './files.ts';
import { coinsText, shareText, skironAge, skironPast, skironSides, wholePercents, type SkironBar, type SkironSide } from './skiron-map.ts';
import type { HourLanded } from './skiron-landed.ts';
import { SKIRON } from './skiron-chart.ts';
import { SKIRON_MARK } from './skiron-mark.ts';

/**
 * What Skiron says in words: its line in the live legend, and the cards of a bar of the next hour's block and of a past hour's step. Every sentence
 * keeps to what a map is: where forced trades would land if any come, never that they will. Pure, tests/inner-skiron-words.test.mts.
 */
/** A stretch of prices of a map, whose shares it has: a bar, or what lies past one end (`p0` or `p1` open there). */
export interface SkironSpot { readonly p0: number; readonly p1: number; readonly buy: number; readonly sell: number }
export const barSpot = (b: SkironBar): SkironSpot => ({ p0: b.p0, p1: b.p1, buy: b.buy, sell: b.sell });
export const pastSpot = (m: SkironMap, past: 'above' | 'below'): SkironSpot => ({ ...(past === 'above' ? { p0: skironEdge(m, m.sell.length), p1: Infinity } : { p0: 0, p1: m.first }), ...skironPast(m, past === 'above') });

const spanText = (m: SkironMap): string => t('{from} to {to}', { from: clock(m.t), to: clock(m.t + SKIRON_HOLDS) });
const priceText = ({ p0, p1 }: SkironSpot): string => p1 === Infinity ? t('above {price}', { price: fmtPrice(p0, 1) }) : p0 === 0 ? t('below {price}', { price: fmtPrice(p1, 1) }) : `${fmtPrice(p0, 1)} – ${fmtPrice(p1, 1)}`;
/** The infobox's names for the theme's buy and sell colours (`buy` and `sell` are the candles', which can be others). */
const INK = { buy: 'below', sell: 'above' } as const;
const sideName = (side: SkironSide): string => side === 'buy' ? t('Forced buying') : t('Forced selling');

/** How the block's map stands: on its way, none there, not to be read, or there. `then`: a replay's, the one written down for the moment's hour. */
export interface SkironNow { readonly state: 'loading' | 'none' | 'lost' | 'ready'; readonly map: SkironMap | null; readonly now: number; readonly then: boolean }

/** The line in the legend, the fullest first: the one that fits is drawn. The side with more of the map is named, with its share, which stands in that side's colour. */
export interface LegendWords { readonly texts: readonly string[]; readonly share: string; readonly side: SkironSide | null }
export function legendWords(s: SkironNow): LegendWords {
  if (!s.map) return { texts: [`${SKIRON} · ${s.state === 'loading' ? t('Loading…') : s.state === 'lost' ? t('cannot be reached right now') : s.then ? t('no map was saved for this hour') : t('no map right now')}`], share: '', side: null };
  const all = wholePercents(skironSides(s.map)), side: SkironSide = all.buy >= all.sell ? 'buy' : 'sell', share = `${all[side]} %`;
  const come = side === 'buy' ? t('if liquidations happen: {share} forced buying', { share }) : t('if liquidations happen: {share} forced selling', { share });
  const late = !s.then && skironAge(s.map, s.now) === 'late' ? t('late · map from {time}', { time: clock(s.map.t) }) : null;
  const when = late ?? (s.then ? t('{span}, as saved at the time', { span: spanText(s.map) }) : spanText(s.map));
  return { texts: [`${SKIRON} · ${when} · ${come}`, `${SKIRON} · ${late ?? come}`, `${SKIRON} · ${share} ${side === 'buy' ? t('forced buying') : t('forced selling')}`], share, side };
}

/** The card of a bar of the block. */
export function blockCard(m: SkironMap, spot: SkironSpot, s: { readonly now: number; readonly then: boolean }): InfoLine[] {
  const lines: InfoLine[] = [
    { text: `${SKIRON} · ${s.then ? spanClock(m.t, m.t + SKIRON_HOLDS) : spanText(m)}`, bold: true, mark: SKIRON_MARK },
    { label: t('Price'), text: priceText(spot) },
    ...(['buy', 'sell'] as const).map((side): InfoLine => ({ label: sideName(side), text: shareText(spot[side]), color: INK[side] })),
    { text: t('Shares of the whole map, if liquidations happen before {time}.', { time: clock(m.t + SKIRON_HOLDS) }), color: 'muted', wrap: true, rule: true },
  ];
  if (!s.then && skironAge(m, s.now) === 'late') lines.push({ text: t('late · map from {time}', { time: clock(m.t) }), color: 'muted' });
  return lines;
}

/**
 * The card of a past hour's step: each side's share in the map beside what landed there. Both are shares of that side alone, the map's of its forced
 * buying and the hour's of what was bought by force, so the two are one measure; a sum the record does not hold whole is not given.
 */
export function pastCard(m: SkironMap, spot: SkironSpot, landed: HourLanded, now: number): InfoLine[] {
  const whole = skironSides(m), lines: InfoLine[] = [{ text: `${SKIRON} · ${spanClock(m.t, m.t + SKIRON_HOLDS, now)}`, bold: true, mark: SKIRON_MARK }, { label: t('Price'), text: priceText(spot) }];
  const sums = landed.state === 'whole' ? landed.sums : null, none = !!sums && sums.all.buy + sums.all.sell <= 0;
  for (const side of ['buy', 'sell'] as const) {
    const map = t('Map {share}', { share: shareText(whole[side] > 0 ? spot[side] / whole[side] : 0) });
    lines.push({ text: sideName(side), color: INK[side], bold: true, ...(side === 'buy' ? { rule: true } : {}) });
    if (!sums || none) { lines.push({ text: map }); continue; }
    const all = sums.all[side], here = sums.here[side], said = { share: all > 0 ? shareText(here / all) : '', here: coinsText(here), all: coinsText(all) };
    lines.push({ text: `${map} · ${all <= 0 ? t('none recorded') : landed.state === 'whole' && landed.running ? t('landed {share} so far ({here} of {all} BTC)', said) : t('landed {share} ({here} of {all} BTC)', said)}`, wrap: true });
  }
  const said = landed.state === 'loading' ? t('Loading…') : landed.state === 'holes' ? t('The recording is incomplete here: no comparison') : none ? t('No liquidations recorded this hour') : t('Shown separately as shares of all forced buying and all forced selling in that hour.');
  lines.push({ text: said, color: 'muted', wrap: true, rule: true });
  return lines;
}
/** The card of an hour that has no map. */
export const gapCard = (hour: number, now: number): InfoLine[] => [{ text: `${SKIRON} · ${spanClock(hour, hour + SKIRON_HOLDS, now)}`, bold: true, mark: SKIRON_MARK }, { text: t('No map was saved for this hour.'), color: 'muted', wrap: true }];

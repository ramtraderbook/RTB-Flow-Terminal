import { spanClock } from '../format.ts';
import { t, tn } from '../i18n.ts';
import type { InfoLine } from '../infobox.ts';
import type { FlowLit, FlowPick } from '../size-history/chart-link.ts';
import { sizeText } from '../sizes.ts';

/**
 * What a row's box says of its orders on the map (Karl, 2026-12-15: "I would see exactly where they happened", so a part is never shown as the whole;
 * pure, tests/app-cvd-rows.test.mts): how many are lit, from which size up where smaller ones are missing and how to see those, and over which
 * stretch where that is not the column's whole window.
 */
export interface RowSaid {
  /** Null: the map shows none of the column's window. */
  pick: FlowPick | null;
  /** What the map told of it; null before it has. */
  lit: FlowLit | null;
  /** The column's span is the map's own: a shorter one is had by zooming in, else by choosing one. */
  follows: boolean;
}

const size = (usd: number): string => `$${sizeText(Number(usd.toPrecision(3)))}`, many = (n: number): string => n.toLocaleString('en-US');

export function rowNote({ pick, lit, follows }: RowSaid): InfoLine[] {
  const line = (text: string, muted = true): InfoLine => ({ text, wrap: true, ...(muted ? { color: 'muted' as const } : {}) });
  if (!pick) return [line(t('The chart shows none of this window.'))];
  const sums = lit?.row?.sums;
  if (sums && lit.shown) {
    // Not one by one: what a dot is, then why.
    const out = [line(t('Each small dot on the chart is about {size} of these orders together, in the colour of their side.', { size: size(sums.per) }), false)];
    if (lit.state === 'failed') out.push(line(t('The orders themselves could not be read: asked again in a few seconds.')));
    else if (sums.why === 'none') out.push(line(t('None of its orders here reached {size}, the smallest recorded one by one.', { size: size(pick.min) })));
    else if (sums.why === 'bare') out.push(line(t('Over most of this stretch orders this small are not kept one by one.')));
    else out.push(line(t('Orders under {size} are not recorded one by one.', { size: size(pick.max) })));
    return out;
  }
  if (pick.kind === 'small') return [line(t('Orders under {size} are not recorded one by one, so none light up on the chart.', { size: size(pick.max) }))];
  if (!lit || (lit.state === 'reading' && !lit.shown)) return [line(t('Reading its orders…'))];
  if (lit.state === 'failed' && !lit.shown) return [line(t('Its orders could not be read: asked again in a few seconds.'))];
  const out: InfoLine[] = [], all = lit.of ?? lit.shown, floor = lit.row?.floor ?? pick.min, shorter = lit.row?.shorter === true;
  // A venue's row is of every size: what it lights begins at the smallest the recording keeps one by one.
  const smaller = !shorter ? t('Smaller ones are not recorded one by one here.') : follows ? t('Over a stretch this long only these could be read: zoom in to see the smaller ones.') : t('Over a stretch this long only these could be read: choose a shorter span to see the smaller ones.');
  const venue = pick.max === Infinity && /^(venue|all)\|/.test(pick.row?.key ?? ''), from = lit.more ? floor : venue ? pick.min : null;
  if (!lit.shown) {
    if (all > 0) {
      out.push(line(from === null ? t('None lit: its orders are above or below the chart.') : t('None lit: its orders from {size} up are above or below the chart.', { size: size(from) }), false));
      if (from !== null) out.push(line(lit.more ? smaller : t('Smaller ones are not recorded one by one.')));
    }
    else if (lit.more && shorter && floor >= pick.max) out.push(line(follows ? t('None lit: over a stretch this long only larger orders could be read. Zoom in to see these.') : t('None lit: over a stretch this long only larger orders could be read. Choose a shorter span to see these.'), false));
    else if (lit.more && floor >= pick.max) out.push(line(t('Orders under {size} are not recorded one by one, so none light up on the chart.', { size: size(floor) }), false));
    else {
      out.push(line(from === null ? t('There were no orders of this size.') : t('There were no orders from {size} up.', { size: size(from) }), false));
      if (lit.more) out.push(line(smaller));
    }
  } else {
    const within = lit.row?.within ?? lit.shown, n = { n: many(lit.shown), m: many(lit.shown < within ? within : all), ...(from === null ? {} : { size: size(from) }) };
    if (lit.row?.about) {
      const about = Number(lit.row.about.toPrecision(2));
      out.push(line(t('{n} of about {m} orders are on the chart, spread over the whole stretch. All of them would cover one another.', { n: many(lit.shown), m: many(about) }), false));
      if (lit.state === 'reading') out.push(line(t('Reading more of them…')));
      else if (lit.state === 'failed') out.push(line(t('The others could not be read: asked again in a few seconds.')));
      if (pick.row && !pick.row.whole) out.push({ label: t('Stretch lit'), text: spanClock(pick.row.start, pick.row.end), color: 'muted', wrap: true });
      return out;
    }
    if (lit.shown < within) {
      out.push(line(from === null ? t('{n} of {m} orders are on the chart. Where they would cover one another, the largest is shown.', n) : t('{n} of {m} orders from {size} up are on the chart. Where they would cover one another, the largest is shown.', n), false));
      if (lit.away) out.push(line(t('More of them are above or below the chart.')));
    }
    else if (lit.away) out.push(line(from === null ? t('{n} of {m} orders lit on the chart', n) : t('{n} of {m} orders from {size} up lit on the chart', n), false), line(t('The others are above or below the chart.')));
    else out.push(line(from === null ? tn(lit.shown, '{n} order lit on the chart', '{n} orders lit on the chart', n) : tn(lit.shown, '{n} order from {size} up lit on the chart', '{n} orders from {size} up lit on the chart', n), false));
    if (lit.state === 'failed') out.push(line(t('The others could not be read: asked again in a few seconds.')));
    else if (lit.state === 'reading') out.push(line(lit.more ? t('Reading the smaller ones…') : t('Reading its orders…')));
    else if (lit.more) out.push(line(smaller));
    else if (venue) out.push(line(t('Smaller ones are not recorded one by one.')));
  }
  if (pick.row && !pick.row.whole) out.push({ label: t('Stretch lit'), text: spanClock(pick.row.start, pick.row.end), color: 'muted', wrap: true });
  return out;
}

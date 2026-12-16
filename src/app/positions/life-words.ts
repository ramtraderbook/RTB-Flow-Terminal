/**
 * What the pop-ups of the positions followed until they close say (lives.ts, live-orders.ts): few lines, what it made first, then how it went. An open
 * position's figure is now's; a closed one is said by how far the price had gone for or against it, never as dollars made (how it was closed is
 * between two checks). Pure (tests/app-positions-lives.test.mts).
 */
import { clock, clockSeconds, price as priceText, usd as usdText } from '../format.ts';
import type { InfoLine } from '../infobox.ts';
import { t, tc, tn } from '../i18n.ts';
import { agoText } from '../panes/ladder-info.ts';
import { amount, inCoins } from '../units.ts';
import { closedAt, type Life } from './format.ts';
import { groupLabel } from './group-words.ts';
import type { LiveOrder } from './live-orders.ts';
import { longerThan } from './lives.ts';
import { BAND_GROUPS } from './model.ts';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** How long something lasted: "40 s", "12 min", "4 h 50 min", "1 d 15 h", "12 days". */
export function lastedText(ms: number): string {
  if (ms < 90_000) return t('{n} s', { n: Math.max(1, Math.round(ms / 1_000)) });
  const m = Math.round(ms / MIN);
  if (m < 60) return tn(m, '{n} min', '{n} min');
  if (m < 24 * 60) return m % 60 ? t('{h} h {m} min', { h: String(Math.floor(m / 60)), m: String(m % 60) }) : tn(m / 60, '{n} h', '{n} h');
  const h = Math.round(ms / HOUR);
  return h < 7 * 24 && h % 24 ? t('{d} d {h} h', { d: String(Math.floor(h / 24)), h: String(h % 24) }) : tn(Math.round(ms / DAY), '{n} day', '{n} days');
}
/** Coins in the page's units: as they are, or worth what they were at `price`. */
const coinsText = (coins: number, price: number): string => amount(inCoins() ? coins : coins * price);
/** A figure and its sign; what rounds to nothing has none. */
const signed = (v: number, figure: string, none: string): string => figure === none ? figure : `${v < 0 ? '−' : '+'}${figure}`;

/**
 * Past this, what is said of an open position is said of the moment it was known to. A check's positions are some 35 minutes old when it is made and reach
 * the page 5 to 15 minutes after that, half an hour apart (measured 2026-12-15): 40 to 75 minutes old in a cycle, and an hour longer where one is missed,
 * which is still within it (an hour, until 2026-12-15, every open position known from the checks alone passed late in each cycle, its line cut short and
 * called no longer followed for a quarter of an hour, with nothing changed). What the trades themselves tell is read again within minutes.
 */
export const LIFE_STALE_MS = 2 * HOUR, EXACT_STALE_MS = 10 * MIN;
export const isStale = (life: Life, now: number): boolean => !life.end && (life.stopped === true || now - life.asOf > (life.exact ? EXACT_STALE_MS : LIFE_STALE_MS));

/** How its size changed, or '' where it did not. Every size in a box is worth what it was at the average entry, so they compare as the coins do. */
function sizeWords(life: Life): string {
  const size = coinsText(life.coins0, life.entry), most = coinsText(life.most, life.entry), adds = life.steps.length, reduced = !life.end && life.coins < life.most * 0.98;
  // Added to, and never larger than it began: part of it had gone before.
  if (adds && !reduced && life.most <= life.coins0 * 1.001) return t('reduced, then added to again');
  if (adds && !reduced) return adds > 11 ? t('started at {size}, added many times', { size }) : tn(adds, 'started at {size}, added once', 'started at {size}, added {n} times', { size });
  if (life.most > life.coins0 * 1.02) return reduced || life.end ? t('started at {size}, at most {most}', { size, most }) : t('started at {size}, added to since', { size });
  return reduced ? t('started at {size}, since reduced', { size }) : '';
}

/** A position's box. `price`: the price now, or for one known only to an earlier moment the price then, or when it closed where it does not tell that itself; null while it is not known. `trader`: its group's name, '' for none. */
export function lifeLines(life: Life, o: { now: number; price: number | null; trader: string; held: readonly (number | null)[] | null }): InfoLine[] {
  const long = life.side > 0, stale = isStale(life, o.now), end = life.end, size = coinsText(end ? life.most : life.coins, life.entry), shut = closedAt(life), then = shut !== null && end ? end.price ?? o.price : null;
  const lines: InfoLine[] = [{ text: `${long ? '▲' : '▼'} ${long ? t('Long') : t('Short')} · ${size} · ${end ? t('closed') : stale ? t('open then') : t('still open')}`, bold: true, color: long ? 'below' : 'above' }];
  if (then !== null) {
    // The words say which way, so the figure against it carries no minus of its own.
    const move = life.side * (then / life.entry - 1), size = `${(Math.abs(move) * 100).toFixed(1)}%`;
    lines.push({ label: t('Price move'), text: size === '0.0%' ? '≈ 0.0%' : move > 0 ? t('{move} in its favour', { move: `≈ +${size}` }) : t('{move} against it', { move: `≈ ${size}` }), bold: true });
  } else if (!end && o.price !== null) {
    const made = life.side * life.coins * (o.price - life.entry), share = life.side * (o.price / life.entry - 1);
    const dollars = usdText(Math.abs(made)), part = `${(Math.abs(share) * 100).toFixed(1)}%`, figure = `≈ ${signed(made, `$${dollars}`, '$0')} · ${signed(share, part, '0.0%')}`;
    const loss = made < 0 && (dollars !== '0' || part !== '0.0%'); // ≈ $0 · 0.0% is no loss
    lines.push({ label: stale ? (loss ? t('Loss then') : t('Profit then')) : loss ? t('Loss now') : t('Profit now'), text: figure, bold: true });
  }
  if (end) {
    if (shut !== null) lines.push({ label: t('Held for'), text: lastedText(shut - life.t), rule: true });
    const from = clock(end.from, true), to = clock(end.to, true), sameDay = from.slice(0, -5) === to.slice(0, -5);
    lines.push(from === to ? { label: t('Closed'), text: to } : { label: t('Closed between'), text: t('{from} and {to}', { from, to: clock(end.to, !sameDay) }), ...(shut === null ? { rule: true } : {}) });
  } else if (stale) {
    lines.push({ label: t('Still open at'), text: clock(life.asOf, true), rule: true });
  } else {
    const ms = o.now - life.t, span = lastedText(ms), n = longerThan(o.held, ms);
    lines.push({ label: t('Open for'), text: n >= 6 ? t('{span} · longer than {n} in 10', { span, n }) : span, rule: true });
  }
  const entry = priceText(life.entry, 1), first = priceText(life.first, 1);
  lines.push({ label: t('Average entry'), text: then !== null ? t('{price} · price then {then}', { price: entry, then: priceText(then, 1) }) : entry === first || (end && shut !== null) ? entry : t('{price} · first {first}', { price: entry, first }) });
  const sized = sizeWords(life);
  if (sized) lines.push({ label: t('Size'), text: sized });
  if (o.trader) lines.push({ label: t('Trader'), text: o.trader });
  return lines;
}

/** What an order did, in words. */
export function didText(o: Pick<LiveOrder, 'did' | 'long'>): string {
  switch (o.did) {
    case 'opened': return o.long ? t('Opened a long') : t('Opened a short');
    case 'added': return o.long ? t('Added to a long') : t('Added to a short');
    case 'reduced': return o.long ? t('Reduced a long') : t('Reduced a short');
    case 'closed': return o.long ? t('Closed a long') : t('Closed a short');
    case 'turned': return o.long ? t('Turned from short to long') : t('Turned from long to short');
    case 'several': return '';
  }
}
// "Added" and "Reduced" are amounts elsewhere on the page (the Range's), which other languages say in other words.
const whenLabel = (o: LiveOrder): string => o.did === 'opened' ? t('Opened') : o.did === 'added' ? tc('Added', 'when') : o.did === 'reduced' ? tc('Reduced', 'when') : o.did === 'closed' ? t('Closed') : t('Turned');

/**
 * The box of a trade's bubble whose order is told apart. `circle`: the circle of the position it closed is on the map and its line ends at this very order, so
 * at this bubble; `unchecked`: it opened a position that HyperTracker's next check is still to find (from then on, or once it has closed, the bubble has the
 * position's own box, `lifeLines`).
 */
export function orderLines(o: LiveOrder, at: { now: number; unchecked: boolean; circle: boolean; venue: string }): InfoLine[] {
  const buy = o.side > 0, ms = at.now - o.t, when = ms < HOUR ? agoText(ms) : `${clock(o.t, true).slice(0, -5)}${clockSeconds(o.t)}`;
  const lines: InfoLine[] = [{ text: `${buy ? '▲' : '▼'} ${didText(o)} · ${amount(inCoins() ? o.usd / o.price : o.usd)}`, bold: true, color: buy ? 'below' : 'above', mark: at.venue }];
  const trader = BAND_GROUPS[o.band];
  if (trader) lines.push({ label: t('Trader'), text: groupLabel(trader), bold: true });
  lines.push({ label: whenLabel(o), text: t('{when} · at {price}', { when, price: priceText(o.price, 1) }) });
  if (at.unchecked) lines.push({ label: t('Next check'), text: t('confirms it'), color: 'muted' });
  else if (o.did === 'closed' && at.circle) lines.push({ label: t('Its circle'), text: t('ends here'), color: 'muted' });
  return lines;
}

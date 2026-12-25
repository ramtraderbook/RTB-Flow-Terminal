/**
 * What a panel's row says on a phone (pane-head.ts): the leading side in its colour and by how much, and the figures behind it, from what the pane
 * holds. Pure, so the words are tested without a page. Three rules hold in every panel: the leading side is named, never a bare minus; a lead under
 * `EVEN` times the other side is "About even", in the plain ink; and a colour says what the orders do (order-side.ts), so a short closed is the buyers'
 * colour and a long closed the sellers'.
 */
import { t } from './i18n.ts';
import type { Answer, Piece, ReadRow, Reading, Tone } from './pane-head.ts';
import { coinSize, coinText as signedCoin, type NlnsCandle } from './delta/nlns.ts';
import { figure, signedFigure } from './units.ts';
import { ratioFigure, sideRatio, type TableCell } from './panes/pane-table.ts';

/** How many times the other side the larger one must be to lead. */
export const EVEN = 1.02;

/** Which of two amounts leads (1 the first, -1 the second, 0 about even), and the ratio as it is written; null where there is nothing to compare. */
export function leading(first: number, second: number): { lead: 1 | -1 | 0; text: string } | null {
  const r = sideRatio(first, second);
  return r ? { lead: r.ratio < EVEN ? 0 : first > second ? 1 : -1, text: ratioFigure(r.ratio) } : null;
}
export const evenly = (): Piece => ({ text: t('About even') });
/** The colour of a figure's own sign: more bought, or more sold. */
export const toneOf = (x: number): Tone => (x > 0 ? 'bid' : x < 0 ? 'ask' : '');

/** Buyers or sellers at market, by what one side traded more than the other: "Buyers +1.09K". */
export function takersLead(delta: number, gross: number): Piece {
  const r = leading((gross + delta) / 2, (gross - delta) / 2);
  if (!r || !r.lead) return evenly();
  return r.lead > 0 ? { text: t('Buyers {value}', { value: signedFigure(delta) }), tone: 'bid' } : { text: t('Sellers {value}', { value: signedFigure(delta) }), tone: 'ask' };
}
/** The same as how many times: "Buyers 1.04×". */
export function takersTimes(buys: number, sells: number): Piece {
  const r = leading(buys, sells);
  if (!r || !r.lead) return evenly();
  return r.lead > 0 ? { text: t('Buyers {value}', { value: r.text }), tone: 'bid' } : { text: t('Sellers {value}', { value: r.text }), tone: 'ask' };
}

/** The four things that can move open interest, each in the colour of its orders. */
export const whoFour = (c: Pick<NlnsCandle, 'longOpened' | 'shortOpened' | 'longClosed' | 'shortClosed'>): { name: string; size: number; tone: Tone }[] => [
  { name: t('New longs'), size: c.longOpened, tone: 'bid' }, { name: t('New shorts'), size: c.shortOpened, tone: 'ask' },
  { name: t('Longs closed'), size: c.longClosed, tone: 'ask' }, { name: t('Shorts closed'), size: c.shortClosed, tone: 'bid' }];

/**
 * A candle's change of open interest: the largest of its four parts ("Shorts closed 939"), and under it the net change and what is open in all. Where
 * nobody can be named (no readings of who traded that far back), the change alone, in the plain ink: a sign says which way, no side is made up.
 */
export function whoAnswer(c: NlnsCandle | null, change: number | null, open: number | null): Pick<Answer, 'lead' | 'rest' | 'lessRest'> {
  const net: Piece[] = [...(change === null ? [] : [{ text: t('net {value}', { value: signedCoin(change, '') }) }]), ...(open === null ? [] : [{ text: t('{value} open', { value: coinSize(open, '') }) }])];
  const parts = c ? whoFour(c) : [], first = parts.reduce<(typeof parts)[number] | null>((a, b) => (b.size > (a?.size ?? 0) ? b : a), null);
  // In a narrow row the figure alone, in its side's colour, and what it is under it.
  if (first) return { lead: { text: `${first.name} ${coinSize(first.size, '')}`, less: coinSize(first.size, ''), tone: first.tone }, rest: net, lessRest: [{ text: first.name, tone: first.tone }, ...net] };
  if (change === null || change === 0) return { lead: { text: t('No change') }, rest: net.slice(change === null ? 0 : 1) };
  return { lead: { text: `${t('Net')} ${signedCoin(change, '')}` }, rest: net.slice(1) };
}

/** The longest things `whoAnswer` says, for the row's fitting. */
export const whoWidest = (): string[] => [t('New longs'), t('New shorts'), t('Longs closed'), t('Shorts closed')].map(name => `${name} 1.29K`);

/** Its reading: longs and shorts, what opened and what closed, and what each side came to; then the whole. */
export function whoReading(c: NlnsCandle | null, change: number | null, open: number | null, when: string, notes: readonly string[] = []): Reading {
  const rows: ReadRow[] = [], size = (x: number, side: Tone): Piece => (x > 0 ? { text: coinSize(x, ''), tone: side } : { text: '–', tone: 'muted' });
  if (c) {
    rows.push({ name: t('Longs'), cells: [size(c.longOpened, 'bid'), size(c.longClosed, 'ask'), { text: signedCoin(c.longOpened - c.longClosed, '') }] },
      { name: t('Shorts'), cells: [size(c.shortOpened, 'ask'), size(c.shortClosed, 'bid'), { text: signedCoin(c.shortOpened - c.shortClosed, '') }] });
    if (c.unsidedUp > 0 || c.unsidedDown > 0) rows.push({ name: t('Side unknown'), cells: [size(c.unsidedUp, 'muted'), size(c.unsidedDown, 'muted'), { text: signedCoin(c.unsidedUp - c.unsidedDown, '') }] });
  }
  if (change !== null) rows.push({ name: t('Net'), cells: [{ text: signedCoin(change, '') }], rule: rows.length > 0, strong: true });
  if (open !== null) rows.push({ name: t('Open interest'), cells: [{ text: coinSize(open, '') }], strong: true });
  return { when, ...(c ? { cols: [t('Opened'), t('Closed'), t('Change')] } : {}), rows, notes };
}

/** A pane's table (pane-table.ts) as a reading: its titles over the figures, its rows' names at the left; `last`: a sum under them. */
export function tableReading(heads: readonly string[], rows: readonly (readonly TableCell[])[], when: string, last?: ReadRow, notes: readonly string[] = []): Reading {
  return { when, cols: heads.slice(1), notes, rows: [
    ...rows.map(([name, ...cells]): ReadRow => ({ name: name!.text, ...(name!.box ? { color: name!.box.color } : {}), cells: cells.map(cell => ({ text: cell.text, ...(cell.color ? { color: cell.color } : {}) })) })),
    ...(last ? [{ ...last, rule: true, strong: true }] : [])] };
}

/**
 * What stands below the price against what stands above it, within the furthest band drawn: bids and asks (`levels` false: the book, and take
 * profits, which are resting orders too), or the longs that would be sold and the shorts that would be bought back.
 */
export function depthAnswer(below: number, above: number, levels: boolean): Pick<Answer, 'lead' | 'rest'> {
  const r = leading(below, above), [low, high]: [Tone, Tone] = levels ? ['ask', 'bid'] : ['bid', 'ask'], a = { value: figure(below) }, b = { value: figure(above) };
  const rest: Piece[] = [{ text: levels ? t('Longs {value}', a) : t('Bids {value}', a), less: a.value, lessTone: low }, { text: levels ? t('Shorts {value}', b) : t('Asks {value}', b), less: b.value, lessTone: high }];
  if (!r || !r.lead) return { lead: evenly(), rest };
  const below1 = r.lead > 0, times = { ratio: r.text };
  const text = levels ? below1 ? t('Longs {ratio} the shorts', times) : t('Shorts {ratio} the longs', times) : below1 ? t('Bids {ratio} the asks', times) : t('Asks {ratio} the bids', times);
  const value = { value: r.text }, less = levels ? below1 ? t('Longs {value}', value) : t('Shorts {value}', value) : below1 ? t('Bids {value}', value) : t('Asks {value}', value);
  return { lead: { text, less, tone: below1 ? low : high }, rest };
}
export const depthWidest = (levels: boolean): string[] => { const x = { ratio: '1.29×' }; return levels ? [t('Longs {ratio} the shorts', x), t('Shorts {ratio} the longs', x)] : [t('Bids {ratio} the asks', x), t('Asks {ratio} the bids', x)]; };
/** The same in fewer words, for a narrow row. */
export const depthNarrow = (levels: boolean): string[] => { const x = { value: '1.29×' }; return levels ? [t('Longs {value}', x), t('Shorts {value}', x)] : [t('Bids {value}', x), t('Asks {value}', x)]; };

/**
 * The long shares of the lines drawn, as one range from the lowest to the highest: "Longs 55–73 %"; all of them under a half, the shorts' shares; on
 * both sides of it, no side leads and the longs' range stands in the plain ink. `shares` in per cent.
 */
export function shareAnswer(shares: readonly number[]): Piece | null {
  const held = shares.filter(Number.isFinite);
  if (!held.length) return null;
  const lo = Math.min(...held), hi = Math.max(...held), range = (a: number, b: number): string => { const x = Math.round(a), y = Math.round(b); return x === y ? `${x} %` : `${x}–${y} %`; };
  if (lo >= 50 && hi > 50) return { text: t('Longs {value}', { value: range(lo, hi) }), tone: 'bid' };
  if (hi <= 50 && lo < 50) return { text: t('Shorts {value}', { value: range(100 - hi, 100 - lo) }), tone: 'ask' };
  return { text: t('Longs {value}', { value: range(lo, hi) }) };
}
export const shareWidest = (): string[] => [t('Longs {value}', { value: '55–73 %' }), t('Shorts {value}', { value: '55–73 %' })];
export const takersWidest = (value: string): string[] => [t('Buyers {value}', { value }), t('Sellers {value}', { value }), t('About even')];
/** Whose open interest is counted, as the OI pane's Venues says it. */
export const oiMarketsText = (mode: string): string => (mode === 'custom' ? t('Chosen markets') : mode === 'chart' ? t('The chart market') : t('All perpetuals'));

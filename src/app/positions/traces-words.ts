/** What is said of an area's lines (traces.ts): the words by the ring at the price now, and the Range panel's lines under "How they went". */
import { t, tn } from '../i18n.ts';
import { clock } from '../format.ts';
import { lastedText } from './life-words.ts';
import { countOf, valueOf } from './range.ts';
import type { Seg } from './traces-paint.ts';
import type { SideCount, TracesSum } from './traces.ts';

/** Those still open, by the ring at the price now: "Still open · ▲ 52 longs 245 BTC · ▼ 20 shorts 102 BTC"; null where none is. */
export function openWords(s: TracesSum, coins: boolean): Seg[] | null {
  const size = (c: number): string => coins ? ` ${valueOf(c, 'coin')}` : s.mark !== null ? ` ${valueOf(c * s.mark, 'usd')}` : '';
  const parts: Seg[] = [];
  if (s.open.long) parts.push({ text: `▲ ${tn(s.open.long, '{n} long', '{n} longs', { n: countOf(s.open.long) })}${size(s.openCoins.long)}`, tone: 'buy' });
  if (s.open.short) parts.push({ text: `▼ ${tn(s.open.short, '{n} short', '{n} shorts', { n: countOf(s.open.short) })}${size(s.openCoins.short)}`, tone: 'sell' });
  if (!parts.length) return null;
  return [{ text: t('Still open'), tone: 'text' }, ...parts.flatMap(p => [{ text: ' · ', tone: 'text' as const }, p])];
}

/** A line of the panel: its label, and each side's figure (null: that side says nothing). */
export interface HowLine { label: string; long: string | null; short: string | null }
/** `lead`: what the section counts, under its heading. */
export interface HowWords { lead: string; lines: HowLine[]; notes: string[] }

const both = (label: string, c: SideCount, text: (n: number, side: 'long' | 'short') => string | null): HowLine => ({ label, long: text(c.long, 'long'), short: text(c.short, 'short') });
const ofTotal = (n: number, total: number): string | null => total ? t('{n} of {total}', { n: countOf(n), total: countOf(total) }) : null;

/** The panel's lines of how the box's positions went, and its notes; null where the box holds no circle. */
export function howWords(s: TracesSum): HowWords | null {
  if (!s.members) return null;
  // What it counts: every circle drawn in the box, those that closed and those read from the trades included (the figures above it count those
  // still open when their day was counted).
  const lead = s.members === 1 ? t('Of the one circle drawn in the area, closed or not.') : tn(s.members, 'Of the {n} circle drawn in the area: closed ones and those read from the trades included.', 'Of the {n} circles drawn in the area: closed ones and those read from the trades included.', { n: countOf(s.members) });
  const notes: string[] = [];
  if (s.late) notes.push(tn(s.late, '{n} was seen after the latest lines: its line comes with the next.', '{n} were seen after the latest lines: their lines come with the next.', { n: countOf(s.late) }));
  if (s.unread) notes.push(tn(s.unread, '{n} has no line: its day\'s lines are not read yet, or were never kept.', '{n} have no line: their day\'s lines are not read yet, or were never kept.', { n: countOf(s.unread) }));
  if (!s.lines) return { lead, lines: [], notes };
  const lines: HowLine[] = [both(t('Still open'), s.open, n => countOf(n))];
  if (s.under) lines.push(both(t('Under water now'), s.under, (n, side) => ofTotal(n, s.open[side])));
  lines.push(both(t('Closed'), s.closed, n => countOf(n)));
  if (s.priced.long + s.priced.short) lines.push(both(t('In their favour'), s.favour, (n, side) => ofTotal(n, s.priced[side])));
  if (s.heldMs.long !== null || s.heldMs.short !== null) lines.push({ label: t('Held until closed, median'), long: s.heldMs.long === null ? null : lastedText(s.heldMs.long), short: s.heldMs.short === null ? null : lastedText(s.heldMs.short) });
  if (s.checked && s.checkedAt !== null) notes.push(tn(s.checked, '{n} of those still open is known only from the check of {time}: it may have closed since.', '{n} of those still open are known only from the check of {time}: some may have closed since.', { n: countOf(s.checked), time: clock(s.checkedAt) }));
  if (s.unpriced) notes.push(tn(s.unpriced, 'The price at {n} close is still being read.', 'The prices at {n} closes are still being read.', { n: countOf(s.unpriced) }));
  if (s.between) notes.push(tn(s.between, '{n} closed between two checks hours apart: no price, no time held.', '{n} closed between two checks hours apart: no price, no time held.', { n: countOf(s.between) }));
  if (s.stale) notes.push(tn(s.stale, '{n} is no longer followed: its line ends where it was last seen.', '{n} are no longer followed: their lines end where they were last seen.', { n: countOf(s.stale) }));
  if (s.priced.long + s.priced.short) notes.push(t('In their favour: the price at the close past the average entry, its way; a move of the price, not a realised profit.'));
  return { lead, lines, notes };
}

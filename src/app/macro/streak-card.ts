import { HoverCard } from '../hovercard.ts';
import { t } from '../i18n.ts';
import type { InfoLine } from '../infobox.ts';
import { DAY, type Days } from './candles.ts';
import { dayWords } from './dates.ts';
import { BACK, middleOf, type Streak } from './streaks.ts';

/** What the pointer rests on: a line over the price, or a level across a strip, with how long the price or the reading had stayed beyond it by the day pointed at. */
export interface Asked {
  readonly name: string; readonly color: string;
  /** What it stood at that day, in words: the line's price, or the strip's reading; and the level's own, null for a line over the price, which is "this line". */
  readonly said: string; readonly level: string | null;
  readonly streak: Streak; readonly days: Days; readonly touch: boolean;
  /** Where it is on the chart (px), and whether the card goes under that: on the side of a line where the price is not. */
  readonly x: number; readonly y: number; readonly under: boolean;
}
/** The most earlier stretches that get a bar of their own, the newest. */
const ROWS = 6;

/**
 * The card's lines: how long it has been beyond the line, as a bar that fills day by day, and under it a bar for each time before, on one scale. The
 * hairline from the end of the first runs through the others: a bar it cuts lasted longer. Of a stretch that is over, what came after the day is outlined.
 */
export function streakSays(q: Asked): InfoLine[] {
  const { side, now, before, last } = q.streak, low = side === 'below', year = (day: number): string => String(new Date(q.days.from + day * DAY).getUTCFullYear()), out: InfoLine[] = [{ label: q.name, text: q.said, bold: true, ink: q.color }];
  const where = q.level === null ? low ? t('Below this line') : t('Above this line') : low ? t('Below {level}', { level: q.level }) : t('Above {level}', { level: q.level });
  if (now && now.back) out.push({ text: t('{where}: day {n}', { where: low ? t('Back above this line') : t('Back below this line'), n: now.back }) });
  else if (now) out.push({ text: now.all === now.days ? now.over ? t('{where}: day {n} (last)', { where, n: now.days }) : t('{where}: day {n} (still going)', { where, n: now.days }) : now.over ? t('{where}: day {n} of {all}', { where, n: now.days, all: now.all }) : t('{where}: day {n} of {all} so far', { where, n: now.days, all: now.all }) });
  else out.push({ text: last >= 0 ? low ? t('Last below this line: {day}', { day: dayWords(q.days.from + last * DAY) }) : t('Last above this line: {day}', { day: dayWords(q.days.from + last * DAY) }) : low ? t('Never closed below this line before.') : t('Never closed above this line before.') });
  const rows = before.slice(-ROWS).reverse(), most = Math.max(1, now?.all ?? 0, ...rows.map(s => s.days)), at = now ? now.days / most : undefined;
  if (now) out.push({ label: year(now.stretch.from), text: String(now.all), bold: true, bar: { to: now.days / most, on: now.all / most, at, ink: q.color, dim: now.back > 0 } });
  for (const s of rows) out.push({ label: year(s.from), text: String(s.days), color: 'muted', bar: { to: s.days / most, at } });
  const lengths = before.map(s => s.days), typical = lengths.length > 2 ? middleOf(lengths) : 0;
  if (now?.back) out.push({ text: t('It counts as over after {n} days in a row.', { n: BACK }), color: 'muted' });
  else if (typical) out.push({ text: lengths.length > ROWS ? t('Earlier times: {n}, typically {typical} days, longest {longest}', { n: lengths.length, typical, longest: Math.max(...lengths) }) : t('Earlier times: {n}, typically {typical} days', { n: lengths.length, typical }), color: 'muted', wrap: true });
  else if (now && !lengths.length) out.push({ text: low ? t('First time below this level.') : t('First time above this level.'), color: 'muted' });
  return out;
}

/** The card itself, beside the pointer. */
export class StreakCard {
  #card: HoverCard | null = null;
  constructor(private over: HTMLElement) {}
  show(q: Asked | null): void {
    if (!q) { this.#card?.hide(); return; } const box = this.over.getBoundingClientRect(); (this.#card ??= new HoverCard()).show(streakSays(q), box.left + q.x, box.top + q.y, q.under);
  }
}

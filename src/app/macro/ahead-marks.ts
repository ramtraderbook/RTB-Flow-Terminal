import { t } from '../i18n.ts';
import type { InfoLine } from '../infobox.ts';

/**
 * The marks across the way to a price supposed (ahead-view.ts): where what is read there passes into another range. For the Compass that is another
 * zone, for all signals or one of them the highest or the lowest 5 % of its days so far. Each is found to the day; pointed at, or tapped, it says
 * which range begins there, on which day and at what price.
 */
export interface Pass {
  /** The first day in the new range: where it stands on the chart, and the price then in words with the day. */
  readonly t: number; readonly price: number; readonly when: string;
  /** Whose reading it is, what it reads there, the range that begins, and that range's colour. */
  readonly name: string; readonly read: string; readonly what: string; readonly ink: string;
}

/** Where a way passes from one part of a scale into another: `days` are those of its steps, whole and rising, `part` the part a day is in. Between two steps in different parts the first day in the later one is looked for. */
export function passesOf(days: readonly number[], part: (day: number) => number): { readonly day: number; readonly from: number; readonly to: number }[] {
  const out: { day: number; from: number; to: number }[] = []; if (!days.length) return out; let was = part(days[0]!);
  for (let k = 1; k < days.length; k++) {
    const to = part(days[k]!); if (to === was) continue; let a = days[k - 1]!, b = days[k]!;
    while (b - a > 1) { const mid = (a + b) >> 1; if (part(mid) === to) b = mid; else a = mid; } out.push({ day: b, from: was, to }); was = to;
  }
  return out;
}

/** What a mark says. */
export const passSays = (q: Pass): InfoLine[] => [
  { label: q.name, text: q.read, bold: true, ink: q.ink }, { text: t('From here: {what}', { what: q.what }) }, { text: q.when, color: 'muted' },
  { text: t('The marks across the path show where the reading would enter a different range.'), color: 'muted', wrap: true, rule: true },
];

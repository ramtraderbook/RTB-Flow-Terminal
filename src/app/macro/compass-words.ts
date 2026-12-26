import type { InfoLine } from '../infobox.ts';
import { t, tc, tn } from '../i18n.ts';
import { middleOf } from './streaks.ts';

/** The names of the Compass's seven zones (0 the lowest) and of its directions: words alone, for its view and for the example picture of what Plus adds (plus/demo/compass.ts). */
export const zoneName = (z: 0 | 1 | 2 | 3 | 4 | 5 | 6): string => [t('Deep value'), tc('Value', 'a zone of the Compass'), t('Value watch'), tc('Balanced', 'a zone of the Compass'), t('Risk watch'), t('Cycle risk'), t('Extreme risk')][z]!;
export const directionName = (d: 'rising' | 'falling' | 'turning'): string => d === 'rising' ? t('rising') : d === 'falling' ? t('falling') : t('turning');

/** The stays past a level before a day: up to three of them each by its length, in their order; of more how many there were, the usual one and the longest. */
export function earlierStays(days: readonly number[], low: boolean): InfoLine {
  if (!days.length) return { text: low ? t('First time below this level.') : t('First time above this level.'), wrap: true };
  const text = days.length > 3 ? t('{n}: typically {typical} days, longest {longest}', { n: days.length, typical: middleOf(days), longest: Math.max(...days) }) : days.length > 1 ? t('{n} days', { n: days.join(', ') }) : tn(days[0]!, '{n} day', '{n} days');
  return { label: low ? t('Earlier times below this level') : t('Earlier times above this level'), text, wrap: true };
}

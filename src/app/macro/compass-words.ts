import { t, tc } from '../i18n.ts';

/** The names of the Compass's seven zones (0 the lowest) and of its directions: words alone, for its view and for the example picture of what Plus adds (plus/demo/compass.ts). */
export const zoneName = (z: 0 | 1 | 2 | 3 | 4 | 5 | 6): string => [t('Deep value'), tc('Value', 'a zone of the Compass'), t('Value watch'), tc('Balanced', 'a zone of the Compass'), t('Risk watch'), t('Cycle risk'), t('Extreme risk')][z]!;
export const directionName = (d: 'rising' | 'falling' | 'turning'): string => d === 'rising' ? t('rising') : d === 'falling' ? t('falling') : t('turning');

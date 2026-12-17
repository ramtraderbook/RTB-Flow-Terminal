/** How the PnL positions stand, in one line for the Chart deck button's panel (the pane says the same on its own plot). */
import { t } from '../i18n.ts';
import type { Positions } from './positions.ts';

const two = (n: number): string => String(n).padStart(2, '0');

export function positionsStatus(p: Pick<Positions, 'absent' | 'source'>): string | null {
  const absent = p.absent;
  if (absent === 'other-coin') return t('PnL positions are for BTC only for now.');
  if (absent === 'replay') return t('PnL positions show the live market only.');
  if (absent === 'locked') return null;
  switch (p.source.load()) {
    case 'refused': return t('The server did not accept this browser\'s Plus. Plus is checked again shortly.');
    case 'not-ready': return t('The positions are not ready yet on the server. They are asked for again shortly.');
    case 'failed': return t('The positions could not be read. They are asked for again in a minute.');
    case 'loading': return t('Loading…');
    default: {
      const today = p.source.today;
      if (!today) return null;
      const d = new Date(today.totals.anchor.asOf);
      return t('Today\'s positions: still open at the latest snapshot, {time} UTC.', { time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` });
    }
  }
}

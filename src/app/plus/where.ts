import { t } from '../i18n.ts';

/**
 * In which of the page's two views a thing is found, as the members' windows say it (present.ts, panel.ts): the view's name, and beside it the knob at the
 * page's top left turned there. `both`: it shows in either.
 */
export type Where = 'live' | 'macro' | 'both';
export const whereName = (w: Where): string => w === 'macro' ? t('In the Macro view') : w === 'live' ? t('In the Live view') : t('In both views');
/** Whether the Macro view is on the screen: what is found there comes first then. */
export const inMacro = (): boolean => document.documentElement.dataset.view === 'macro';

/** The two stops of the knob (macro/knob.ts), as it draws them: up for Live, down for Macro, 36.5 degrees off the middle. */
const COS = 0.804, SIN = 0.595;
/** The view knob, small: its line at that view's stop and the stop's lamp lit; for both views, a line and a lamp at each. */
export function knobMark(w: Where): string {
  const at = (r: number, y: number): string => `${(11 + COS * r).toFixed(1)} ${(12 + y * SIN * r).toFixed(1)}`, on = (y: number): boolean => w === 'both' || (w === 'macro') === y > 0;
  const stop = (y: number): string => `<path d="M${(11 + COS * 11.8 + 3.4).toFixed(1)} ${(12 + y * SIN * 11.8).toFixed(1)}H29" fill="none" stroke="currentColor" stroke-opacity="${on(y) ? 0.9 : 0.3}" stroke-width="1.4"/><circle cx="${(11 + COS * 11.8).toFixed(1)}" cy="${(12 + y * SIN * 11.8).toFixed(1)}" r="2.2" fill="${on(y) ? 'var(--bid,var(--ui))' : 'none'}" stroke="${on(y) ? 'none' : 'currentColor'}" stroke-opacity=".45"/>`;
  const line = (y: number): string => on(y) ? `<path d="M${at(4.9, y)}L${at(7.9, y)}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>` : '';
  return `<svg viewBox="0 0 30 24" width="30" height="24" aria-hidden="true">${stop(-1)}${stop(1)}<circle cx="11" cy="12" r="8.8" fill="#1d2026" stroke="currentColor" stroke-opacity=".4"/><circle cx="11" cy="12" r="4.2" fill="#c3c8d0"/>${line(-1)}${line(1)}</svg>`;
}

import { t } from '../i18n.ts';
import { shortcuts } from '../keys.ts';
import { matchShortcut } from '../shortcuts.ts';
import type { MacroPage } from './page.ts';

/**
 * The Macro view's keys. What both views have keeps its key, the one the person gave it included: the whole view, the zoom, drawing, a picture
 * and the way to the other view. The rest are letters whose live meaning has no place here.
 */
export interface MacroKey { readonly key: string; label(): string; run(page: MacroPage): void }
const flip = (page: MacroPage, k: 'fold' | 'scale' | 'holders'): void => {
  const s = page.settings.state;
  page.settings.set(k === 'fold' ? { fold: s.fold ? '' : 'halving' } : k === 'scale' ? { scale: s.scale === 'log' ? 'linear' : 'log' } : { holders: s.holders === 'off' ? 'all' : 'off' });
};
export const MACRO_KEYS: readonly MacroKey[] = [
  { key: '1', label: () => t('The whole history'), run: p => p.span('all') },
  { key: '2', label: () => t('The last eight years'), run: p => p.span(8) },
  { key: '3', label: () => t('The last four years'), run: p => p.span(4) },
  { key: '4', label: () => t('The last year'), run: p => p.span(1) },
  { key: 'l', label: () => t('Logarithmic scale'), run: p => flip(p, 'scale') },
  { key: 'f', label: () => t('Fold'), run: p => flip(p, 'fold') },
  { key: 'p', label: () => t('Replay'), run: p => p.toggleReplay() },
  { key: 'c', label: () => t('Coins’ cost'), run: p => flip(p, 'holders') },
  { key: 'i', label: () => t('All indicators'), run: p => p.showCatalogue() },
];

/** Act on a key press; whether it was one of the view's. */
export function pressed(page: MacroPage, e: KeyboardEvent): boolean {
  const busy = document.querySelector('dialog[open], .menu, .look-studio-host') !== null;
  if (page.drawKey(e, busy)) return true;
  if (e.key === 'Escape' && !busy && !e.defaultPrevented) return page.letGo();
  const hit = matchShortcut(e, busy, shortcuts());
  if (hit) {
    const a = hit.action;
    if (a.kind === 'recenter' || a.kind === 'now') { page.span('all'); return true; }
    if (a.kind === 'zoom') { page.chart.zoom(a.dir > 0 ? 1 / 1.35 : 1.35); return true; }
    if (a.kind === 'draw') { page.toggleDraw(); return true; }
    if (a.kind === 'screenshot') { page.shoot(); return true; }
    if (a.kind === 'view') { page.toLive(); return true; }
  }
  if (busy || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false;
  const at = e.target as HTMLElement | null; if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return false;
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (at === document.body || at === page.chart.over)) { page.step(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey); return true; }
  const own = MACRO_KEYS.find(k => k.key === e.key.toLowerCase()); if (!own || e.repeat) return false;
  own.run(page); return true;
}

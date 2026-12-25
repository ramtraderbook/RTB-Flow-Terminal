import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { lazy } from '../lazy.ts';
import type { ShotView } from './targets.ts';

/** Open the screenshot tool, a part of its own (screenshot/editor.ts). `view`: what can be taken where the live view is not the one that shows. */
export const takePicture = (view: ShotView | null = null): void => { void lazy(() => import('./editor.ts')).then(m => m?.startScreenshot(view)); };

/** The camera key, the same in the live view's bar and in the Macro view's: its picture, its tip and the key it has on the keyboard. */
export function shotKey(take: () => void): HTMLButtonElement {
  const key = el('button', { type: 'button', class: 'icon-btn', ariaLabel: t('Screenshot'), tip: t('Take a picture of the chart: select an area or click a pane, draw on it, hide anything private with pixelate or blur, then copy or save it.'), onclick: () => { take(); } });
  key.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3V19H4z"/><circle cx="12" cy="13.4" r="3.3"/></svg>';
  key.dataset.shortcut = 'screenshot';
  return key;
}

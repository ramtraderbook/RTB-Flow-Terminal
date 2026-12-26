import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { lazy } from '../lazy.ts';
import type { ShotView } from './targets.ts';

/** Open the screenshot tool, a part of its own (screenshot/editor.ts). `view`: what can be taken where the live view is not the one that shows. */
export const takePicture = (view: ShotView | null = null): void => { void lazy(() => import('./editor.ts')).then(m => m?.startScreenshot(view)); };

/** The camera key, the same in the live view's bar and in the Macro view's: its picture, its tip and the key it has on the keyboard. */
export function shotKey(take: () => void): HTMLButtonElement {
  const key = el('button', { type: 'button', class: 'icon-btn', ariaLabel: t('Screenshot'), tip: t('Take a picture of the chart: select an area or click a pane, draw on it, hide anything private with pixelate or blur, then copy or save it.'), onclick: () => { take(); } });
  key.dataset.shortcut = 'screenshot';
  return key;
}

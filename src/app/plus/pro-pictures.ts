/**
 * The pictures of Pro's sections (present.ts `proFeatures`): the Guide's own moving figures of Skiron, of Argus's strip of lights and of its warnings, all
 * made-up hours; Horizon's example (horizon.ts); and the list of the recorded sets with how often each is written. The figures come with the Guide's code,
 * so they are asked for when Pro's side is first shown, and one that cannot be fetched leaves its words alone.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { lazy } from '../lazy.ts';
import type { FigureId } from '../guide/content.ts';
import type { ProFeatures } from './present.ts';
import { mountVisuals } from './demo/visuals.ts';

const SETS = (): readonly (readonly [name: string, often: string])[] => [
  [t('Order book'), t('Every minute')], [t('Taker flow'), t('Every second')], [t('Footprint'), t('Every minute')], [t('Large trades'), t('Every order')],
  [t('Liquidations'), t('Every order')], [t('Open interest'), t('Every minute')], [t('Liquidation levels'), t('Every half hour')],
];

/** Fetch the figures' code before it is asked for, so that Pro's side comes with its pictures. */
export const warmPro = (): void => { void import('../guide/guide.ts').then(m => m.guideFigure('skiron')).then(f => { f.dispose(); }).catch(() => { /* asked for again when it is shown */ }); };

export function mountPro(hosts: ProFeatures['hosts']): { destroy(): void } {
  const made: { dispose(): void }[] = []; let gone = false;
  const figure = (host: HTMLElement, id: FigureId): void => {
    void lazy(() => import('../guide/guide.ts')).then(async m => {
      const f = await m?.guideFigure(id); if (!f) { host.remove(); return; }
      if (gone) { f.dispose(); return; } made.push(f); host.append(f.root);
    });
  };
  figure(hosts.skiron, 'skiron'); figure(hosts.stripe, 'argus-stripe'); figure(hosts.argus, 'argus');
  hosts.data.append(el('table', { class: 'px-sets' }, el('tbody', {}, ...SETS().map(([name, often]) => el('tr', {}, el('th', { scope: 'row', textContent: name }), el('td', { textContent: often }))))));
  const pictures = hosts.horizon ? mountVisuals({ horizon: hosts.horizon }, { tiers: true }) : null;
  return { destroy: () => { gone = true; for (const f of made) f.dispose(); pictures?.destroy(); } };
}

import { t } from '../i18n.ts';
import type { Store } from '../store.ts';
import type { DockTab } from '../dock.ts';
import type { ViewSwitch } from '../macro/switch.ts';
import { toast } from '../toast.ts';
import { shownGroups } from '../liq-view.ts';
import { pressPreset } from '../levels-control.ts';
import { LIQ_GROUPS } from '../liq-url.ts';
import { DAY_MS, PLUS_LEVELS_FROM, freeFrom } from './config.ts';
import { plusDate } from './key.ts';
import type { PlusDoors } from './panel.ts';
import { ringAt, type RingBox } from './ring.ts';
import { inMacro } from './where.ts';

/**
 * Where the rows of a phone's Plus and Pro window lead (panel.ts `PlusDoors`). Each opens its feature, turns the page to the view it is found in and rings it
 * for a moment: a row that was pressed over the other view did its work out of sight, and one whose feature was on already changed nothing that could be seen.
 * What reaches further back than a visitor's days is shown there, with a line that says how far it goes.
 */
export interface DoorsHost {
  readonly store: Store;
  readonly dock: { show(tab: DockTab): void };
  readonly heat: { readonly view: { readonly t0: number; readonly t1: number }; goTo(t: number): void; jumpToNow(): void; readonly skiron: { show(): void } | null; blockRect(): RingBox | null };
  readonly views: Pick<ViewSwitch, 'go' | 'page'>;
  /** Argus's panel and the data window, which open over either view. */
  readonly argus: () => void; readonly data: () => void;
  readonly ring?: (find: () => RingBox | null | undefined) => void; /** Shows a line for a while and returns what takes it away. */ readonly say?: (text: string) => () => void; readonly now?: () => number;
}
const boxOf = (at: string) => (): RingBox | null => document.querySelector(at)?.getBoundingClientRect() ?? null;

/** The rows, and `hush`: a row's line would lie over what the next one opens, so it goes with the next press, and with the list that is opened again. */
export function plusDoors(h: DoorsHost): PlusDoors & { hush(): void } {
  const { store, dock, heat, views } = h, ring = h.ring ?? ringAt, say = h.say ?? ((text: string) => toast(text)), now = h.now ?? Date.now;
  let unsay = (): void => {}; const hush = (): void => { unsay(); unsay = () => {}; };
  /** The Live view's: opened first, so that the view comes up with it. */
  const live = (at: string | (() => RingBox | null), open: () => void, words?: () => string) => (): void => {
    hush(); open(); void (inMacro() ? views.go('live') : Promise.resolve()).then(() => { if (inMacro()) return; ring(typeof at === 'string' ? boxOf(at) : at); if (words) unsay = say(words()); });
  };
  /** The Macro view's, all about Bitcoin's days in a row: Horizon on the chart, and the Compass's card, where its signals are switched on for this phone. */
  const macro = (id: 'compass' | 'horizon') => (): void => {
    hush(); void views.go('macro', undefined, false, true).then(async () => {
      const { page } = views; if (!page || !inMacro()) return; if (id === 'compass') return page.openCompass();
      if (page.coin !== 'BTC') await page.setCoin('BTC'); if (page.folded) page.settings.set({ fold: '' }); page.horizon.show(); ring(() => page.boxOf(id));
    });
  };
  /** The map moved back to end at `until`, at the length of time it shows; one that already does stays where it is. */
  const back = (until: number): void => { const { t0, t1 } = heat.view; if (t1 > until) heat.goTo(until - (t1 - t0) / 2); };
  return {
    skiron: live(() => heat.blockRect(), () => { heat.skiron?.show(); dock.show('map'); heat.jumpToNow(); }),
    groups: live('.liq-groups', () => {
      const s = store.state.liqLevels, one = shownGroups(s).length < 2; if (one || !s.on) store.set({ liqLevels: { ...s, ...(one ? pressPreset(s, LIQ_GROUPS).change : {}), on: true } }); dock.show('liq');
    }),
    history: live('.pane.depth', () => { store.set({ depthSource: 'liq', depthFirst: true }); dock.show('depth'); back(freeFrom(now())); }, () => t('Liquidation levels go back to {date}. Drag the map to see earlier days.', { date: plusDate(PLUS_LEVELS_FROM) })),
    trades: live('.pane.heat', () => { const { show } = store.state; if (!show.bubbles) store.set({ show: { ...show, bubbles: true } }); dock.show('map'); back(now() - DAY_MS); }, () => t('Trade history goes back to November 2026. Drag the map to see earlier days.')),
    compass: macro('compass'), horizon: macro('horizon'), argus: () => { hush(); h.argus(); }, data: () => { hush(); h.data(); }, hush,
  };
}

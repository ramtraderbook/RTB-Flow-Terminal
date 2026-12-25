import type { BarSwitch } from '../bar/editor.ts';
import type { HeatPane } from '../panes/heat-pane.ts';
import type { StudioPart, StudioPartTell } from '../look-view.ts';
import type { InnerControl } from '../toolbar.ts';
import type { MacroPage } from '../macro/page.ts';
import type { Alerts } from '../sound/alerts.ts';
import type { StatusLed } from '../status-led.ts';
import type { Store } from '../store.ts';
import type { InnerFeeds } from './feeds.ts';
import { startArgus } from './argus.ts';
import { startSkiron } from './skiron.ts';

/**
 * What the $100 plan's features are given of the page (main.ts, which fetches this file with the first pass of that plan: a visitor without one never
 * loads it). Each of them puts its own button into the bar, draws on the live chart through its hooks and keeps its own settings; a pass that ends takes
 * the button away (toolbar.ts `innerOffered`), and what it drew goes as `feeds.open` says no.
 */
export interface InnerEnv {
  readonly feeds: InnerFeeds; readonly heat: HeatPane; readonly store: Store; readonly alerts: Alerts;
  place(id: InnerControl, node: HTMLElement | null): void;
  /** Runs `then` with the Macro view once it is there: at once, or when it is first opened. */
  macro(then: (page: MacroPage) => void): void;
  /** Told when a pass comes, changes or ends. */
  passed(then: () => void): void;
  /** The place in the middle of the bottom bar, and a switch for the list of the Bar button. */
  readonly led: StatusLed; barSwitch(of: () => BarSwitch | null): void;
  /** What the Design Studio lets a member choose of it, made anew each time that opens (look-view.ts); null where there is nothing to choose. */
  studioPart(of: (tell: StudioPartTell) => StudioPart | null): void;
  /** Over to the live view, where the other one shows. */
  live(): Promise<void>;
}
export function startInner(env: InnerEnv): void { startSkiron(env); startArgus(env); }

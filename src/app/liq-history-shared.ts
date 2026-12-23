/**
 * The liquidation levels' history every reader of the page shares: the Depth panes (lower-panes.ts) and the main pane's Liquidations layer
 * (liq-heat.ts), made at the first one's start, and the readers told when an answer lands. Who reads which days follows plus/tiers.ts: while
 * Plus is free without tiers every day with no pass; under the tiers the days before the free ones with a pass of Plus's level only.
 */
import { LiqHistory, linkedWebFetch } from './liq-history.ts';
import { DEPTH_HISTORY_ACCESS } from './plus/tiers.ts';
import { liqLevelsUrl, plusUrls } from './liq-url.ts';
import { PriceDays } from './price-days.ts';

let shared: LiqHistory | null = null;
const listeners = new Set<() => void>();
/** The days at their true prices (price-days.ts), read by the Liquidations map alone; none where the service has none. */
let prices: PriceDays | null = null;
export const sharedPriceDays = (): PriceDays => prices ??= new PriceDays({
  url: (family, day) => { const at = plusUrls(liqLevelsUrl() ?? ''); return at ? at.pricesDay(family, day) : null; },
  get: linkedWebFetch, access: DEPTH_HISTORY_ACCESS,
});
export const sharedLiqHistory = (): LiqHistory => shared ??= new LiqHistory(undefined, DEPTH_HISTORY_ACCESS);
/** Tells every reader that something new has come (the history's `ensure` callback). */
export const liqHistoryChanged = (): void => { for (const listener of listeners) listener(); };
/** Adds a reader to be told; returns its removal. */
export function onLiqHistory(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }

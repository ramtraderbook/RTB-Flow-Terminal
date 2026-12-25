import './macro.css';
import './studio.css';
import { INDICATORS, indicator } from './catalog.ts';
import { courseAhead } from './course/door.ts';
import { loadChain, loadCost, loadPrices } from './load.ts';
import { MacroStore, isMacroCoin } from './state.ts';
import { compactBar } from '../device.ts';

/** The Macro view, fetched when it is first asked for (switch.ts). */
export { MacroPage } from './page.ts';

/**
 * Fetch what the view needs before it is asked for, the most needed first. For a page served from one's own computer: a browser asks such a
 * server six things at a time, and the live view's recordings keep it waiting for many seconds after the page opened.
 */
export async function warm(coin: string): Promise<void> {
  const c = isMacroCoin(coin) ? coin : 'BTC', { on, pins } = new MacroStore(undefined, compactBar()).state, chain = (ids: readonly string[]): Promise<unknown>[] => [...new Set(ids.flatMap(id => indicator(id)?.chain ?? []))].map(name => loadChain(name));
  if (c !== 'BTC') { await loadPrices(c); return; } const first = [loadPrices(c), loadCost('cost'), ...chain([...on, ...pins])]; courseAhead(true); await Promise.all(first); await Promise.all(chain(INDICATORS.map(i => i.id)));
}

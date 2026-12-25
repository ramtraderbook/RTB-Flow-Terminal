/**
 * More than one Depth pane (Discord request, 2026-11-26: "the same panel with different setups", for example two Depth panes with different
 * settings). The first Depth pane is the page's own, its setup in the page's keys (`depthSource`, `depthBands`, `liqBands`, and the levels the
 * whole page shows, `liqLevels`); every other is a copy with a setup of its own, kept here (`AppState.depthCopies`): its source, its bands for
 * each source, and what its levels show (the three kinds and whose: everyone, the +PnL or the −PnL traders). The books it adds up are the page's
 * one Venues choice, as for the first pane and the Liquidity Tracker.
 *
 * How they come and go (the owner's rule, with the advisor, 2026-11-26): "Add a Depth panel" in a Depth pane's menu (its ⋯ button, or a right
 * click on its header) puts a copy of that pane right under it, at most `DEPTH_PANES_MAX` Depth panes in all; so do the plus beside the menu
 * and the same words at the foot of the pane's levels control (2026-11-27: the menu alone, then the plus too, were not found), and under a
 * split the levels control offers a Depth pane on Levels for each column none draws yet (`columnPanes`). A pane's × closes that pane and no
 * other: a copy is removed with its setup; the first pane is closed while copies are left (`AppState.depthFirst` false), its setup kept for
 * when it comes back. The last Depth pane left is not removed but switched off with the top bar's Depth button (`show.depth`), which switches
 * all of them off and on together and is lit while they show; switched on, it brings every Depth pane back, the first too (toolbar.ts), so a
 * first pane closed beside a copy is never out of reach. Desktop only: a phone shows the first pane on its Depth tab.
 *
 * Every save, layout, layouts file and backup reads them through `readDepthCopies` (store.ts `readSettings`).
 */
import { readDepthSettings, type DepthSettings, type DepthSource } from './depth-settings.ts';
import { readLiqLevels } from './liq-url.ts';
import { t } from './i18n.ts';
import { pairColumns, viewKey, type LiqPair, type LiqView } from './liq-view.ts';

/** A Depth pane's id: the first pane's, or a copy's (`depth:2`, `depth:3`, …): its place in the layout, its hover source and its Range pane. */
export type DepthPaneId = 'depth' | `depth:${number}`;
/** A Depth pane beyond the first: its number (2 and up, never two alike; its name is "Depth {n}") and its own setup. */
export interface DepthCopy { n: number; source: DepthSource; depthBands: DepthSettings; liqBands: DepthSettings; levels: LiqView }

/** The most Depth panes in all (the first and three copies): each asks for its own bands, and a column of more says little more. */
export const DEPTH_PANES_MAX = 4;

export const depthCopyId = (n: number): DepthPaneId => `depth:${n}`;
/** A copy's number from its id, or null for anything that is not a copy's id. */
export function copyNumber(id: string): number | null {
  const m = /^depth:(\d{1,3})$/.exec(id);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 2 ? n : null;
}
export const isDepthPane = (id: string): id is DepthPaneId => id === 'depth' || copyNumber(id) !== null;
/** A Depth pane's name: "Depth" for the first, "Depth 2" for a copy numbered 2. */
export const depthName = (n: number | null): string => n === null ? t('Depth') : t('Depth {n}', { n });

/** What a copy's levels show when a save has nothing that can be read: the free view (liquidations of everyone). */
const FREE_LEVELS: LiqView = { liq: true, stops: false, takes: false, group: 'all' };

/**
 * The copies from a save, a layout, a layouts file or a backup, checked field by field: a list of at most `DEPTH_PANES_MAX - 1`, each with a
 * whole number from 2 to 999 not used before it (the first of two alike wins), a source, its bands read as the first pane's are (each source's own
 * defaults where they cannot be read), and its levels read as the page's choice is (at least one kind on, a group of the page's; anything else
 * the free view). Anything that is not such a list is none.
 */
export function readDepthCopies(saved: unknown): DepthCopy[] {
  if (!Array.isArray(saved)) return [];
  const out: DepthCopy[] = [], seen = new Set<number>();
  for (const raw of saved) {
    if (out.length >= DEPTH_PANES_MAX - 1) break;
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>, n = r.n;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 2 || n > 999 || seen.has(n)) continue;
    seen.add(n);
    const l = r.levels && typeof r.levels === 'object' ? readLiqLevels({ ...(r.levels as Record<string, unknown>), split: 'none' }) : null;
    out.push({
      n, source: r.source === 'liq' ? 'liq' : 'book',
      depthBands: readDepthSettings(r.depthBands, 'book'), liqBands: readDepthSettings(r.liqBands, 'liq'),
      levels: l ? { liq: l.liq, stops: l.stops, takes: l.takes, group: l.group } : { ...FREE_LEVELS },
    });
  }
  return out;
}

/** The number a new copy gets: the smallest from 2 up that no copy has. */
export function nextCopyNumber(copies: readonly Pick<DepthCopy, 'n'>[]): number {
  let n = 2;
  while (copies.some(c => c.n === n)) n++;
  return n;
}

/** The Depth panes among the panes under the map (the first unless it was closed while copies are left, then every copy), first to last made. */
export function depthPanes(first: boolean, copies: readonly Pick<DepthCopy, 'n'>[]): DepthPaneId[] {
  return [...(first || !copies.length ? ['depth' as const] : []), ...copies.map(c => depthCopyId(c.n))];
}

/** The page's Depth keys these rules read (store.ts `AppState`). */
interface DepthState { show: { depth: boolean }; morePane?: string | null; depthSource: DepthSource; depthFirst: boolean; depthCopies: readonly Pick<DepthCopy, 'n' | 'source'>[] }

/** Depth switched on, or open from a phone's More tab (store.ts `paneOn`). */
const depthOn = (s: Pick<DepthState, 'show' | 'morePane'>): boolean => s.show.depth || s.morePane === 'depth';
/** Whether the first Depth pane is on the screen: Depth on, and the first among the Depth panes, or a phone (its Depth tab shows the first). */
export const firstDepthShown = (s: DepthState, phone: boolean): boolean => depthOn(s) && (phone || depthPanes(s.depthFirst, s.depthCopies).includes('depth'));

/**
 * Whether a Depth pane on the screen shows the liquidation levels' history: the first on Levels, or on a desktop a copy on Levels. The map's
 * History button is out of sight while one does (it opens the first pane on Levels, bringing it back where it was closed beside a copy).
 */
export function levelsHistoryShown(s: DepthState, phone: boolean): boolean {
  if (!depthOn(s)) return false;
  if (firstDepthShown(s, phone) && s.depthSource === 'liq') return true;
  return !phone && s.depthCopies.some(c => c.source === 'liq');
}

/** Whether another Depth pane may be added: at most DEPTH_PANES_MAX in all, and as many copies as a save keeps (`readDepthCopies`). */
export const canAddDepth = (first: boolean, copies: readonly Pick<DepthCopy, 'n'>[]): boolean => copies.length < DEPTH_PANES_MAX - 1 && depthPanes(first, copies).length < DEPTH_PANES_MAX;

/**
 * One Depth pane on Levels for each column of a split, in their order (Karl, 2026-11-27: "visualize side by side the depth history of the
 * non-profitable group and the profitable group", and neither "Add a Depth panel" in a Depth pane's menu nor the plus beside it was found).
 * The first pane draws the choice as with no split (liq-view.ts `depthView`), so under a split of traders each column's traders get the kinds
 * the first pane draws (the take profits too, which Everyone | +PnL's right column leaves to the left one), and under Liquidations | Stops
 * each kind of the chosen traders has a pane (the take profits with the liquidations, as in the column). Under side by side of several
 * groups (2026-12-03, the column builder) a pane for each group, its liquidations and stops added up as the first pane draws them: the
 * groups as their columns stand with no side by side (`whole`), never one pane per kind of each group.
 */
export function columnDepthViews(pair: LiqPair): LiqView[] {
  if (pair.split === 'kinds') return [{ ...pair.left }, { ...pair.right }];
  const groups = pair.whole ?? pair, { liq, stops, takes } = groups.left;
  return pairColumns(groups).map(col => ({ liq, stops, takes, group: col.group }));
}

/** The page's Depth keys a split's Depth panes are worked out from (store.ts `AppState`). */
export interface ColumnPanesState { show: { depth: boolean }; depthSource: DepthSource; depthFirst: boolean; depthCopies: readonly DepthCopy[]; depthBands: DepthSettings; liqBands: DepthSettings }
/** The Depth panes a split's columns still need, and what adding them sets (`columnPanes`). */
export interface ColumnPanes<S extends ColumnPanesState> {
  /** The columns' views no Depth pane on Levels draws yet, in the split's order: none, nothing to offer. */
  views: LiqView[];
  /** The numbers the new copies get, one for each view. */
  added: number[];
  /** The Depth pane the first new one goes right under (then each under the one before): the last Depth pane once Depth is on. */
  after: DepthPaneId;
  /** Depth on, the first pane back as the top bar's switch brings it, and the copies; null where they would go past `DEPTH_PANES_MAX`. */
  patch: { show: S['show']; depthFirst: boolean; depthCopies: DepthCopy[] } | null;
}

/**
 * The Depth panes a split's columns still need (`columnDepthViews`, less what a Depth pane on Levels draws: the first pane's `firstView`, each
 * copy's own levels; one on the order book draws none), each a copy on Levels with the first pane's bands, numbered as `nextCopyNumber`
 * gives. With Depth off they are worked out as the top bar's switch would show the panes (every Depth pane back, the first too: toolbar.ts),
 * and adding them switches it on. Nothing is added, `patch` null, where they would go past `DEPTH_PANES_MAX` in all.
 */
export function columnPanes<S extends ColumnPanesState>(pair: LiqPair, s: S, firstView: LiqView): ColumnPanes<S> {
  const first = s.show.depth ? s.depthFirst : true, panes = depthPanes(first, s.depthCopies);
  const drawn = new Set([...(panes.includes('depth') && s.depthSource === 'liq' ? [viewKey(firstView)] : []), ...s.depthCopies.filter(c => c.source === 'liq').map(c => viewKey(c.levels))]);
  const views = columnDepthViews(pair).filter(v => !drawn.has(viewKey(v)));
  const copies = [...s.depthCopies], added: number[] = [];
  for (const levels of views) {
    const n = nextCopyNumber(copies);
    copies.push({ n, source: 'liq', depthBands: s.depthBands, liqBands: s.liqBands, levels });
    added.push(n);
  }
  const fits = views.length > 0 && copies.length <= DEPTH_PANES_MAX - 1 && depthPanes(first, copies).length <= DEPTH_PANES_MAX;
  return { views, added, after: panes[panes.length - 1]!, patch: fits ? { show: { ...s.show, depth: true }, depthFirst: first, depthCopies: copies } : null };
}

/**
 * What closing the Depth pane `id` sets, or null when it is the last one (it is not removed: the top bar's Depth switch goes off, the page's own
 * rule for a pane's ×). A copy goes with its setup; the first pane is closed while copies are left, and comes back with its setup once none is.
 */
export function closeDepth(id: DepthPaneId, first: boolean, copies: readonly DepthCopy[]): { depthFirst: boolean; depthCopies: DepthCopy[] } | null {
  const panes = depthPanes(first, copies);
  if (panes.length <= 1 || !panes.includes(id)) return null;
  if (id === 'depth') return { depthFirst: false, depthCopies: [...copies] };
  const n = copyNumber(id), left = copies.filter(c => c.n !== n);
  // No copy left: the first pane is the one Depth pane again (its setup was kept).
  return { depthFirst: first || !left.length, depthCopies: left };
}

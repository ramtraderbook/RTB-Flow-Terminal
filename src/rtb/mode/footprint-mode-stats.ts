// RTB: temporary Bar stats pane height for Footprint mode (T): header plus the chosen rows, capped to a share of the column, and the
// pure temporary-pane-height helpers Layout uses while a mode holds a pane.
import { HEAD_H, enabledStats, tableBands, tableHeight } from '../../app/panes/bar-stats.ts';
import { MAP_MIN_SHARE } from '../../app/layouts/layouts.ts';
import type { StatOptions } from '../../app/stat-options.ts';
import { FOOTPRINT_MODE_KEY, FOOTPRINT_MODE_PAGE_KEY, MODE_OWNER_STALE_MS, readModeState } from './footprint-mode.ts';
import { BAR_STATS_TOP_PX } from './bar-stats-scroll.ts';

/** At most this share of the column goes to the mode-sized Bar stats pane. */
export const STATS_PANE_MAX_SHARE = 0.5;
/** Never below the strip pane's own minimum height (minimum of STRIP_PANES). */
export const STATS_PANE_MIN_PX = 56;

/**
 * Height in CSS px the Bar stats pane needs while the mode shows it: its header height plus the table's content height for the chosen
 * rows and grouping/folding options, capped to half of the chart column (and never below the pane's minimum). The header is measured
 * because a touch tablet's desktop layout gives pane headers 42 px instead of the desktop's 26 px.
 */
export function statsPaneHeight(
  headerPx: number,
  rows: readonly string[],
  options: Pick<StatOptions, 'grouped' | 'folded'>,
  columnPx: number,
  maxShare = STATS_PANE_MAX_SHARE,
): number {
  const header = Number.isFinite(headerPx) && headerPx > 0 ? headerPx : 0;
  const needed = header + tableHeight(rows, options);
  if (!(columnPx > 0) || !(maxShare > 0)) return Math.max(STATS_PANE_MIN_PX, needed);
  const cap = Math.max(STATS_PANE_MIN_PX, Math.floor(columnPx * maxShare));
  return Math.max(STATS_PANE_MIN_PX, Math.min(needed, cap));
}

/** The row height a phone's Bar stats table gives its rows at the very least, CSS px (upstream lower-panes.ts `PHONE_ROW`). */
export const PHONE_STATS_ROW_PX = 20;
/** The room the table leaves above its rows when all fit, CSS px (upstream `#strip`'s `top = 3` and the 6 its scroll counts). */
export const PHONE_STATS_TOP_PX = 6;
/**
 * The share of the stack a phone's Bar stats pane may take in the mode, so the map keeps printing the footprint's figures: sideways the former
 * 38 % share (the map keeps 62 %), upright 9116d6a3's 30 % rule (the map keeps 70 %). Overflowing rows are reached by finger scroll.
 */
export const PHONE_STATS_SHARE = Object.freeze({ upright: 0.30, sideways: 0.38 });

/** What limits a phone's Bar stats height: the stack's height and the pane's allowed share of it. */
export interface PhoneStatsCap {
  /** Height of the flex column the panes share (`main`), CSS px. 0 or absent skips the cap. */
  readonly areaPx: number;
  /** Share of that height the pane may take: PHONE_STATS_SHARE.upright or .sideways. */
  readonly share: number;
}

/**
 * Height in CSS px a phone's Bar stats pane needs while the mode shows it. Without a cap: the measured pane head (the phone's plate and row,
 * 44 px on a built page) plus the table's rows at their least height (20 px) and any kind headers (14 px), and 6 px of top room. With a cap
 * (the stack's height and the side's share), more rows than fit are shown whole only, rounded down from the cap (47 + k × 20 px for plain
 * rows: head + 3 px top room + k rows, the next row starting at the pane's foot so none is cut at rest) and the rest are reached by finger
 * scroll with the more-rows sign. A cap below the first whole row still keeps that row whole, never cut.
 */
export function phoneStatsPaneHeight(headerPx: number, rows: readonly string[], options: Pick<StatOptions, 'grouped' | 'folded'>, cap?: PhoneStatsCap): number {
  const bands = tableBands(enabledStats(rows), options), rowCount = bands.filter(b => b.kind === 'row').length, heads = bands.length - rowCount;
  const header = Number.isFinite(headerPx) && headerPx > 0 ? headerPx : 0;
  const all = Math.round(header + PHONE_STATS_TOP_PX + rowCount * PHONE_STATS_ROW_PX + heads * HEAD_H);
  if (!cap || !(Number.isFinite(cap.areaPx) && cap.areaPx > 0) || !(Number.isFinite(cap.share) && cap.share > 0)) return all;
  const limit = cap.areaPx * cap.share;
  if (all <= limit + 1e-6) return all;
  const room = limit - header;
  let used = BAR_STATS_TOP_PX, taken = 0;
  for (const band of bands) {
    const h = band.kind === 'row' ? PHONE_STATS_ROW_PX : HEAD_H;
    if (used + h > room + 1e-6 && taken > 0) break;
    used += h; taken++;
    if (used > room + 1e-6) break;
  }
  return Math.round(header + used);
}

/** What arranges a pane's height: the page's Layout (`setPaneHeight`). */
export interface BarStatsPaneSizer {
  setPaneHeight(id: string, height: number): void;
}

/** The Bar stats settings the row-change wiring reads. */
export interface BarStatsRowsState {
  barStats: readonly string[];
  barStatOptions: Pick<StatOptions, 'grouped' | 'folded'>;
}

let rowsResizeHolds = 0;

/** RTB: hold the row-change resize while Footprint mode patches the Bar stats rows (released by the returned function). */
export function holdBarStatsRowsResize(): () => void {
  rowsResizeHolds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    rowsResizeHolds = Math.max(0, rowsResizeHolds - 1);
  };
}

/** RTB: main.ts's row-change wiring for the Bar stats pane (the pane is sized again only when its rows or grouping change). */
export function resizeBarStatsPaneOnRows(sizer: BarStatsPaneSizer, state: BarStatsRowsState): void {
  if (rowsResizeHolds > 0) return;
  sizer.setPaneHeight('bars', tableHeight(state.barStats, state.barStatOptions));
}

/**
 * Whether a stored Footprint mode session will restore on this page's boot: it must be active, and either owned by this tab (its page id
 * kept in sessionStorage, as a reload keeps it) or not live on another tab (the runtime's own boot-restore owner rule). A second tab
 * opening while another tab has the mode on is not the owner and sizes its panes normally.
 */
export function footprintModePendingAtBoot(
  storage?: Storage | null,
  session?: Storage | null,
  now: number = Date.now(),
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const text = store?.getItem(FOOTPRINT_MODE_KEY);
    if (!text) return false;
    const raw: unknown = JSON.parse(text);
    if (!readModeState(raw).active) return false;
    const record = raw as { owner?: unknown; beat?: unknown };
    const owner = typeof record.owner === 'string' ? record.owner : '';
    if (owner === '') return true;
    const sess = session ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    const pageId = sess?.getItem(FOOTPRINT_MODE_PAGE_KEY) ?? '';
    if (owner === pageId) return true;
    const beat = typeof record.beat === 'number' && Number.isFinite(record.beat) ? record.beat : 0;
    return !(now - beat < MODE_OWNER_STALE_MS);
  } catch { return false; }
}

/** RTB: main.ts's boot sizing of the Bar stats pane (keeps the person's height while this page restores its own Footprint mode at boot). */
export function sizeBarStatsPaneAtBoot(
  sizer: BarStatsPaneSizer,
  state: BarStatsRowsState,
  storage?: Storage | null,
  session?: Storage | null,
  now?: number,
): void {
  if (footprintModePendingAtBoot(storage, session, now)) return;
  sizer.setPaneHeight('bars', tableHeight(state.barStats, state.barStatOptions));
}

// ---- temporary pane heights held by a mode (Layout's hook; pure bookkeeping) -------------------------------------------

/** A pane's temporary height while a mode holds it: `need` is the least height asked (never below the pane's own), `dragged` a hand height for the stay. */
export interface TemporaryPaneHeight { readonly need: number; readonly dragged?: number }
/** The panes currently held at a temporary height, by pane id. */
export type TemporaryPaneHeights = Readonly<Record<string, TemporaryPaneHeight>>;

const NO_TEMPORARY_PANES: TemporaryPaneHeights = Object.freeze({});

/** No pane held at a temporary height. */
export function temporaryPanesNone(): TemporaryPaneHeights { return NO_TEMPORARY_PANES; }

/** Whether `id` is held at a temporary height now. */
export function temporaryPaneHeld(temps: TemporaryPaneHeights, id: string): boolean { return Object.hasOwn(temps, id); }

/**
 * Hold pane `id` at least `need` px (`null` lets it back to its own height); a pane that is not fixed or an invalid need leaves the state
 * unchanged. A height the person dragged while held stays for the stay; a later need is kept for when it is cleared.
 */
export function temporaryPanesSet(
  temps: TemporaryPaneHeights,
  id: string,
  need: number | null,
  pane: { height?: number } | undefined,
): TemporaryPaneHeights {
  if (need === null) {
    if (!Object.hasOwn(temps, id)) return temps;
    const { [id]: _removed, ...rest } = temps;
    return rest;
  }
  if (!pane || pane.height === undefined || !Number.isFinite(need) || need <= 0) return temps;
  const rounded = Math.round(need), held = temps[id];
  if (held) return held.need === rounded ? temps : { ...temps, [id]: { ...held, need: rounded } };
  return { ...temps, [id]: { need: rounded } };
}

/** A splitter drag on a held pane sets its height for the stay (never saved); a pane not held is unchanged. */
export function temporaryPaneDragged(temps: TemporaryPaneHeights, id: string, h: number, min = 70): TemporaryPaneHeights {
  const held = temps[id];
  if (!held) return temps;
  const dragged = Math.round(Math.max(min, h));
  return held.dragged === dragged ? temps : { ...temps, [id]: { ...held, dragged } };
}

/** Reset a held pane's dragged height (double click or Reset the size): the stay goes back to the mode's need, its own height is kept. */
export function resetTemporaryPane(temps: TemporaryPaneHeights, id: string): { temps: TemporaryPaneHeights; held: boolean } {
  const held = temps[id];
  if (!held) return { temps, held: false };
  if (held.dragged === undefined) return { temps, held: true };
  const { dragged: _dragged, ...rest } = held;
  return { temps: { ...temps, [id]: rest }, held: true };
}

/**
 * The heights the panes under the map ask for while a mode holds some: own heights, held panes at `max(own, need)` or their dragged height,
 * and temporary extra above own given up first when the column is short, before fitHeights shrinks any pane's own height.
 */
export function temporaryPanesFitWants(
  temps: TemporaryPaneHeights,
  panes: readonly { id: string; min?: number }[],
  own: readonly number[],
  avail: number,
  mapMin: number,
): number[] {
  const want = panes.map((pane, i) => {
    const held = temps[pane.id];
    if (!held) return own[i]!;
    return held.dragged !== undefined ? Math.max(pane.min ?? 70, held.dragged) : Math.max(own[i]!, held.need);
  });
  if (!Object.keys(temps).length) return want;
  const room = avail - Math.max(mapMin, avail * MAP_MIN_SHARE);
  let over = want.reduce((a, b) => a + b, 0) - room;
  for (let i = 0; i < panes.length && over > 0; i++) {
    if (!Object.hasOwn(temps, panes[i]!.id) || want[i]! <= own[i]!) continue;
    const take = Math.min(want[i]! - own[i]!, over);
    want[i] = want[i]! - take;
    over -= take;
  }
  return want;
}

/** What a save writes for a pane: a temporarily held pane keeps the person's own height; any other writes what savedHeight gave. */
export function savedPaneHeight(temps: TemporaryPaneHeights, id: string, own: number, saved: number): number {
  return temporaryPaneHeld(temps, id) ? Math.round(own) : saved;
}

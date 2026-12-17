/**
 * The PnL positions' own setting: whether the layer is on, whose positions it shows, the smallest one its dots show (`minUsd`, 0 for any), and whether their pane says its figures in a table. Kept under a key of its own (`lmf.positions`, as
 * Notify keeps `lmf.notify`), written only when the visitor changes it, so a page without the tiers writes nothing new; a backup does not
 * carry it. Whatever it says, nothing is drawn or asked for without the tiers and Plus (`switch.ts`).
 */
import type { FlowSplit } from '../group-flows.ts';
import { SIZE_MAX_USD } from '../sizes.ts';
import { DEFAULT_GROUP, isGroup, type PositionsGroup } from './model.ts';

export const POSITIONS_STORE = 'lmf.positions';
export type PositionsView = 'positions' | 'flow';
/**
 * `all8`: the Market orders view draws the eight bands of `groupsSplit` instead of +PnL, −PnL and Everyone; `hiddenLanes`: the lanes switched
 * off there (live-lanes.ts ids: plus, minus, all, other, and a band as its split and index, pnl:N or size:N), each keeping its place.
 * `viewPicked`: the visitor pressed a view's button at least once (the active one too). `view` is written with every change of any setting,
 * so it alone cannot tell a choice from the default; a later change of the default view moves only pages that never picked one.
 * `liveMinutes`: the window each Market orders lane's live figure adds up (`LIVE_WINDOWS`), the minute under way and the whole minutes before it.
 * `detail`: what New positions says of a block beside its bars while `table` is on (the buttons over it): its figures, its positions by size, or how
 * its count compares with the same block of the days before (positions/detail.ts).
 * `pane`: whether the pane stands under the chart while the layer is on (Karl, 2026-12-16: closing it must not take the circles away).
 */
export interface PositionsSettings { on: boolean; group: PositionsGroup; table: boolean; groupsSplit: FlowSplit; minUsd: number; view: PositionsView; viewPicked: boolean; all8: boolean; hiddenLanes: readonly string[]; liveMinutes: LiveWindow; detail: PositionsDetail; pane: boolean }
export type PositionsDetail = 'table' | 'sizes' | 'usual';
export const POSITIONS_DETAILS: readonly PositionsDetail[] = ['table', 'sizes', 'usual'];
/** The live figures' windows, in minutes: all within the day files and the tail the pane holds while it reaches now. */
export const LIVE_WINDOWS = [5, 15, 30, 60] as const;
export type LiveWindow = typeof LIVE_WINDOWS[number];
export const POSITIONS_DEFAULTS: PositionsSettings = { on: false, group: DEFAULT_GROUP, table: true, groupsSplit: 'pnl', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true };
const LANE_ID = /^(plus|minus|all|other|(pnl|size):[0-7])$/;
/** The lanes kept switched off: known ids only, each once, at most twelve. */
export const readHiddenLanes = (raw: unknown): string[] => Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && LANE_ID.test(x)))].slice(0, 12) : [];
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** What is kept, checked: anything else reads as the defaults (off, the +PnL traders). */
export function readPositionsSettings(raw: string | null): PositionsSettings {
  if (!raw) return { ...POSITIONS_DEFAULTS };
  try {
    const o = JSON.parse(raw) as { v?: unknown; on?: unknown; group?: unknown; table?: unknown; groupsSplit?: unknown; minUsd?: unknown; view?: unknown; viewPicked?: unknown; all8?: unknown; hiddenLanes?: unknown; liveMinutes?: unknown; detail?: unknown; pane?: unknown } | null;
    if (!o || typeof o !== 'object' || o.v !== 1) return { ...POSITIONS_DEFAULTS };
    return {
      on: o.on === true,
      group: isGroup(o.group) ? o.group : DEFAULT_GROUP,
      table: o.table !== false,
      groupsSplit: o.groupsSplit === 'size' ? 'size' : 'pnl',
      minUsd: typeof o.minUsd === 'number' && o.minUsd > 0 && o.minUsd <= SIZE_MAX_USD ? o.minUsd : 0,
      view: o.view === 'flow' ? 'flow' : 'positions',
      viewPicked: o.viewPicked === true,
      all8: o.all8 === true,
      hiddenLanes: readHiddenLanes(o.hiddenLanes),
      liveMinutes: LIVE_WINDOWS.includes(o.liveMinutes as LiveWindow) ? o.liveMinutes as LiveWindow : 5,
      detail: POSITIONS_DETAILS.includes(o.detail as PositionsDetail) ? o.detail as PositionsDetail : 'table',
      pane: o.pane !== false,
    };
  } catch { return { ...POSITIONS_DEFAULTS }; }
}

type Kept = Pick<Storage, 'getItem' | 'setItem'>;
const kept = (): Kept | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/** The setting in this tab, read once, written on each change by the visitor, and told to whoever listens. */
export class PositionsPrefs {
  #value: PositionsSettings;
  readonly #listeners = new Set<() => void>();
  constructor(private readonly storage: Kept | null = kept()) {
    let raw: string | null = null;
    try { raw = storage?.getItem(POSITIONS_STORE) ?? null; } catch { /* nothing kept can be read: the defaults */ }
    this.#value = readPositionsSettings(raw);
  }
  get value(): PositionsSettings { return this.#value; }
  set(change: Partial<PositionsSettings>): void {
    const next = { ...this.#value, ...change };
    if (next.on === this.#value.on && next.group === this.#value.group && next.table === this.#value.table && next.groupsSplit === this.#value.groupsSplit && next.minUsd === this.#value.minUsd && next.view === this.#value.view
      && next.viewPicked === this.#value.viewPicked && next.all8 === this.#value.all8 && sameList(next.hiddenLanes, this.#value.hiddenLanes) && next.liveMinutes === this.#value.liveMinutes && next.detail === this.#value.detail && next.pane === this.#value.pane) return;
    this.#value = next;
    try {
      this.storage?.setItem(POSITIONS_STORE, JSON.stringify({ v: 1, on: next.on, group: next.group, table: next.table, groupsSplit: next.groupsSplit, minUsd: next.minUsd, view: next.view, viewPicked: next.viewPicked, all8: next.all8, hiddenLanes: next.hiddenLanes, liveMinutes: next.liveMinutes, detail: next.detail, pane: next.pane }));
    } catch { /* this tab keeps it */ }
    for (const listener of this.#listeners) listener();
  }
  subscribe(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
}

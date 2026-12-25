/**
 * The levels control (Karl, 2026-11-19, built as the Plus prototype's): what the levels show, as one component in three places: a popover
 * under the liquidation column's button (and the Depth pane's levels button, and the phone's Liq tab title on a wide screen), a bottom sheet
 * on a phone (under 768 px), and the Liq levels panel. Inside it: three switches (liquidations, stops, take profits; one always stays on),
 * Liquidations and stops (added up in one curve, or side by side), Traders (everyone, the +PnL traders, the −PnL traders: a Plus member's is a
 * grid, each group on the map's lanes, in the profiles or both, with the usual arrangements one press each: 2026-12-07, Karl: "100%
 * personalizable"), Scale (where several columns or lanes are drawn: one for all, or each its own), a live line saying what the curve adds up or
 * what the columns hold, the Depth panes' action in words (a Depth pane for each column of a split, or another Depth pane: `levelsOffers`), and
 * "How levels work". A change applies at once. Without Plus the paid choices carry a lock and open the Plus panel, changing nothing; the free
 * choices (liquidations, everyone) work, and Traders is one choice, with "Compare groups side by side" under it: each view by name, locked.
 * Under the tiers' comparison lock (liq-view.ts `compareLocked`, 2026-12-02) Traders is one choice too and only those views are locked; a saved
 * split of traders is shown as what is drawn (its left group alone) and its note says it is kept.
 * A labelled dialog, not a menu: switches are switches, groups picked several at a time are toggle buttons, one choice is a radio group with
 * arrow keys, Escape closes and gives the focus back.
 */
import type { Store } from './store.ts';
import { isPhone } from './device.ts';
import { el } from './dom.ts';
import { makeDraggable } from './drag.ts';
import { t, tn } from './i18n.ts';
import { setTip } from './tip.ts';
import { togglePlus } from './plus/panel.ts';
import { plus } from './plus/pass.ts';
import { PLUS_NAME } from './plus/name.ts';
import { LIQ_GROUPS, LIQ_PARTS, splitFor, splitGroups, traderSplit, type LiqGroup, type LiqLevelSettings, type LiqPart, type LiqScale, type LiqSplit, type TraderSplit } from './liq-url.ts';
import { FREE_VIEW, compareLocked, groupName, heldBack, kindName, laneGroupsOf, leftGroup, levelsSummary, lockedChoice, lockedNote, narrowView, pairApart, pairColumns, plusOn, sharedScale, shownGroups, sideBySide, splitPair, withGroups, type LiqChoice } from './liq-view.ts';
import { curveSentence, oneScaleWords, pairSummary, splitChoiceName, splitName } from './liq-words.ts';
import { inCoins } from './units.ts';
import { createLookSection, type LookChoice } from './levels-look.ts';
import { showGuide } from './help.ts';
import type { DepthPaneId } from './depth-copies.ts';

/** A worded action at the control's foot (`levelsOffers`): its words, what a press does, and why it cannot be done now (null when it can). */
export interface LevelsAction { label: string; refused: string | null; run(): void }
/**
 * What the page offers at the foot of the levels control for the Depth panes, worked out afresh at each redraw (main.ts sets it; Karl,
 * 2026-11-27: neither "Add a Depth panel" in a Depth pane's menu nor the plus beside it was found, so the control where whose levels are
 * chosen says it in words): `from` the Depth pane it was opened by, or null for the page's own choice (the column's button, the Liq levels
 * panel, the Liq tab). Null for nothing.
 */
export const levelsOffers: { depth: (from: DepthPaneId | null) => LevelsAction | null } = { depth: () => null };

/** Under this width the control is a bottom sheet; at it and above, a popover. */
export const SHEET_BELOW = 768;
/** The popover's width (px). */
const POP_W = 312, EDGE = 8;

/**
 * Who the −PnL traders are, for the control's "How levels work" and the Guide: everyone not among the +PnL traders, which in HyperTracker's
 * snapshots is its four cohorts with a negative all-time perp profit (every position there has a cohort); the live levels count a wallet that
 * opened since its newest snapshot here too (liq-url.ts `LiqGroup`).
 */
export const losingDefinition = (): string => t('−PnL traders: everyone not among the +PnL traders, that is, HyperTracker\'s four cohorts with a negative all-time perp profit. In the live levels, a wallet whose position opened after HyperTracker\'s newest snapshot counts here too.');

/** Said by the one kind still on, whose switch is disabled. */
export const lastOnTip = (): string => t('One kind stays on. To hide the levels, use Liq levels in the top bar.');
/** Whether a kind is part of Plus: everything but the liquidations. */
export const paidPart = (part: LiqPart): boolean => part !== 'liq';

/** What the control shows: the saved choice with Plus; without it the free view, which is what the page draws. */
export function shownChoice(s: LiqChoice, member: boolean): LiqChoice {
  return member ? { liq: s.liq, stops: s.stops, takes: s.takes, group: s.group } : FREE_VIEW;
}

/** What pressing a kind does: a change of the setting, the Plus panel (a paid kind without Plus: nothing changes), or nothing (the last kind on). */
export function pressPart(s: LiqChoice, part: LiqPart, member: boolean): { change: Partial<LiqLevelSettings> } | 'plus' | 'last' {
  if (!member && paidPart(part)) return 'plus';
  const shown = shownChoice(s, member), on = !shown[part], next = { liq: shown.liq, stops: shown.stops, takes: shown.takes }, change: Partial<LiqLevelSettings> = {};
  next[part] = on; change[part] = on;
  return next.liq || next.stops || next.takes ? { change } : 'last';
}
/**
 * The split the control shows: the saved one with Plus, kept while a kind it needs is off (the column is then drawn as one, and the split
 * comes back with the kind, as it does where the map is too narrow: `keptSplitNote` says so); none without (nothing is split for a visitor).
 */
export const shownSplit = (s: LiqChoice, member: boolean): LiqSplit => member ? s.split ?? 'none' : 'none';
/**
 * A split chosen but not drawn because a kind it needs is off: what brings it back, said under the choice; '' while it is drawn or none.
 * Side by side under a split of traders (`apart`) with one of the two kinds off draws the groups with that kind alone: it says Liquidations |
 * Stops come back, as one group's do.
 */
export function keptSplitNote(s: LiqChoice, member: boolean): string {
  const shown = shownSplit(s, member);
  if (shown === 'none') return '';
  const drawn = splitFor(shown, s), side = shown === 'kinds' ? drawn !== shown : traderSplit(shown) && !!s.apart && drawn === shown && !(s.liq && s.stops);
  if (side) return t('{split} comes back when liquidations and stops are both on.', { split: splitChoiceName('kinds') });
  return drawn === shown ? '' : t('{split} comes back when liquidations or stops are on.', { split: splitChoiceName(shown) });
}
/**
 * What pressing a Split choice does: a change, or the presentation of Plus (a split without Plus: nothing changes), or under the tiers'
 * comparison lock (`locked`) for a split of traders the line that says it is part of Plus (`compare`: nothing changes, nothing opens by
 * itself). Liquidations beside stops turns both kinds on (switching either off later draws the column as one and keeps the split, which comes
 * back with the kind: pressing it again turns both on); a split of traders needs one of the two, so with neither on (take profits alone)
 * liquidations come on. The Traders choice is not written: under a split of traders no group is shown chosen, and the saved one is drawn again
 * when the split goes; but under the comparison lock a kept split of traders is drawn as its left group, and None or Liquidations | Stops chosen
 * then keeps that group (`adopt`), so nothing drawn changes but what was chosen.
 */
export function pressSplit(s: LiqChoice, split: LiqSplit, member: boolean, locked = false): { change: Partial<LiqLevelSettings> } | 'plus' | 'compare' {
  if (!member && split !== 'none') return 'plus';
  if (locked && traderSplit(split)) return 'compare';
  const kept = s.split ?? 'none', adopt = locked && traderSplit(kept) ? { group: leftGroup(kept) } : {};
  // Side by side counts under a split of traders only: one group's liquidations beside its stops, or none, write it off (2026-12-03).
  if (split === 'kinds') return { change: { split, liq: true, stops: true, apart: false, ...adopt } };
  if (traderSplit(split)) return { change: { split, ...(!s.liq && !s.stops ? { liq: true } : {}) } };
  return { change: { split: 'none', apart: false, ...adopt } };
}
/**
 * What pressing a group does where Traders is one choice (a visitor, the comparison lock, a Depth pane's copy, a phone's group cell): a change
 * (the group is every kind's), or the Plus panel (a group other than everyone without Plus). A member's group ends a split of traders as saved,
 * drawn or kept while liquidations and stops are off: one group's levels were asked for, and a kept split coming back with a kind would draw
 * other groups over them (Karl, 2026-11-27: under that split Traders was hidden, and −PnL was nowhere on the page); side by side stays as that
 * group's liquidations beside its stops (2026-12-03). Liquidations | Stops stays, Traders being both its columns'; without Plus a split held
 * for its return is not touched.
 */
export function pressGroup(s: LiqChoice, group: LiqGroup, member: boolean): { change: Partial<LiqLevelSettings> } | 'plus' {
  if (!member && group !== 'all') return 'plus';
  return { change: { group, ...(s.laneGroups?.length ? { laneGroups: undefined } : {}), ...(member && traderSplit(s.split ?? 'none') ? { split: s.apart ? 'kinds' as const : 'none' as const, apart: false } : {}) } };
}
/** Where levels are drawn: the map's lanes by the newest candle, and the profiles of the liquidation column. */
export type LevelsSurface = 'lanes' | 'profiles';
export const SURFACES: readonly LevelsSurface[] = ['lanes', 'profiles'];
export const surfaceName = (surface: LevelsSurface): string => surface === 'lanes' ? t('Map lanes') : t('Profiles');
/** Whether the map is compact (heat-pane.ts `setCompactGutters` says so): it has no liquidation column, its lanes alone show the levels. */
export const levelsMap = { compact: false };
/** The same before a phone's map is first laid out (the page opened on another tab): a phone held upright, by the window's width. */
const bareMap = (): boolean => levelsMap.compact || (isPhone() && globalThis.innerWidth < 520);
/** The groups a surface shows: none where it is switched off. */
export const groupsOn = (s: LiqChoice, surface: LevelsSurface): readonly LiqGroup[] => surface === 'lanes' ? laneGroupsOf(s) : s.column === false ? [] : shownGroups(s);
const sameGroups = (a: readonly LiqGroup[], b: readonly LiqGroup[]): boolean => a.length === b.length && a.every((g, i) => g === b[i]);
/**
 * The rows Scales offers for the page's choice `chosen`, whose kinds as shown are `kinds`: bar length while the column is drawn (`bare`: the
 * map has none), lane shading while lanes are (on a phone always: its Liq tab's bands follow it), the take profits' scale while they stand in
 * the column beside liquidations or stops (never on a phone: its map draws them as a lane, its Liq tab on their own scale).
 */
export function lookChoices(chosen: LiqChoice, kinds: Readonly<Record<LiqPart, boolean>>, phone: boolean, bare = false): LookChoice[] {
  const column = chosen.column !== false && !bare;
  return [
    ...(column ? ['bars' as const] : []),
    ...(phone || groupsOn(chosen, 'lanes').length > 0 ? ['lanes' as const] : []),
    ...(!phone && column && kinds.takes && (kinds.liq || kinds.stops) ? ['takes' as const] : []),
  ];
}
/** A comparison needs liquidations or stops: with take profits alone, liquidations come on (as `pressSplit` does). */
const kindsFor = (s: LiqChoice, groups: readonly LiqGroup[]): { liq?: true } => groups.length > 1 && !s.liq && !s.stops ? { liq: true } : {};
/**
 * What a box of the grid does (2026-12-07; Karl: "100% personalizable"): that group turned on or off on that surface alone, the other surface
 * as it was. A surface with no group is switched off (the lanes' list empty, the liquidation column off, its groups kept for its return); the
 * last group on either stays (`last`: nothing changes). The lanes' groups are written only where they are not the profiles'.
 */
export function pressCell(s: LiqChoice, surface: LevelsSurface, group: LiqGroup): { change: Partial<LiqLevelSettings> } | 'last' {
  const lanes = groupsOn(s, 'lanes'), profiles = groupsOn(s, 'profiles'), now = surface === 'lanes' ? lanes : profiles;
  const next = LIQ_GROUPS.filter(g => (g === group) !== now.includes(g));
  if (!next.length && !(surface === 'lanes' ? profiles : lanes).length) return 'last';
  if (surface === 'lanes') return { change: { laneGroups: s.column !== false && sameGroups(next, profiles) ? undefined : next, ...kindsFor(s, next) } };
  if (!next.length) return { change: { column: false, laneGroups: [...lanes] } };
  return { change: { ...withGroups(s, next), ...(s.column === false ? { column: true } : {}), laneGroups: sameGroups(next, lanes) ? undefined : [...lanes], ...kindsFor(s, next) } };
}
/** The grid's one-press choices: everyone, the two parts everyone is made of, all three. */
export const PRESETS: readonly (readonly LiqGroup[])[] = [['all'], ['profitable', 'losing'], ['all', 'profitable', 'losing']];
export const presetName = (groups: readonly LiqGroup[]): string => groups.length > 2 ? t('All three') : groups.map(groupName).join(' | ');
/** What a one-press choice does: those groups on both surfaces, one switched off staying off. */
export function pressPreset(s: LiqChoice, groups: readonly LiqGroup[]): { change: Partial<LiqLevelSettings> } {
  return { change: { ...withGroups(s, groups), laneGroups: s.laneGroups?.length === 0 ? [] : undefined, ...kindsFor(s, groups) } };
}
/** Whether a one-press choice is what stands: its groups on every surface that is on. */
export const presetOn = (s: LiqChoice, groups: readonly LiqGroup[]): boolean => SURFACES.every(surface => { const on = groupsOn(s, surface); return !on.length || sameGroups(on, groups); });
/** What a surface's switch does where Traders is one choice: that surface off and on, with the group chosen; the last one on stays (`last`). */
export function pressSurface(s: LiqChoice, surface: LevelsSurface): { change: Partial<LiqLevelSettings> } | 'last' {
  const on = groupsOn(s, surface).length > 0;
  if (on && !groupsOn(s, surface === 'lanes' ? 'profiles' : 'lanes').length) return 'last';
  return { change: surface === 'lanes' ? { laneGroups: on ? [] : undefined } : { column: !on } };
}
/** Said by the last surface on (`pressSurface`). */
export const lastSurfaceTip = (): string => t('One of the two stays on. To hide the levels, use Liq levels in the top bar.');
/** What the grid asks for, counted: "2 map lanes · 1 profile" (a surface switched off left out). */
export function gridSummary(s: LiqChoice): string {
  const lanes = groupsOn(s, 'lanes').length, profiles = groupsOn(s, 'profiles').length;
  return [...(lanes ? [tn(lanes, '{n} map lane', '{n} map lanes', { n: lanes })] : []), ...(profiles ? [tn(profiles, '{n} profile', '{n} profiles', { n: profiles })] : [])].join(' · ');
}
/**
 * What the Liquidations and stops choice does (2026-12-03): side by side (`on`) turns both on and sets them beside each other, one group's
 * (`kinds`) or each group's under a split of traders (`apart`, which under the comparison lock draws its left group's: liq-view.ts
 * `lockedChoice`); added up ends that. The Plus panel without a membership.
 */
export function pressSide(s: LiqChoice, on: boolean, member: boolean): { change: Partial<LiqLevelSettings> } | 'plus' {
  if (!member) return 'plus';
  if (traderSplit(s.split ?? 'none')) return { change: on ? { apart: true, liq: true, stops: true } : { apart: false } };
  return { change: on ? { split: 'kinds', liq: true, stops: true, apart: false } : { split: 'none', apart: false } };
}
/** What the Scale choice does (2026-12-03): every column on one scale, or each its own (under side by side each group its own); Plus without a membership. */
export function pressScale(scale: Exclude<LiqScale, 'auto'>, member: boolean): { change: Partial<LiqLevelSettings> } | 'plus' {
  return member ? { change: { scale } } : 'plus';
}
/** Said by the grid's last box on (`pressCell`), which is disabled. */
export const lastGroupTip = (): string => t('One group stays on.');
/** The Liquidations and stops choice's two options: added up in one curve, or side by side (`pressSide`). */
export const sideName = (side: boolean): string => side ? t('Side by side') : t('Added up');
/**
 * Where an arrow key moves a choice of one (Traders, Liquidations and stops, Scale) from `at` among `groups`: the next one (right, down) or
 * the one before (left, up), round at either end; the first (Home) or the last (End); null for any other key.
 */
export function groupStep<T>(groups: readonly T[], at: T, key: string): T | null {
  const n = groups.length, i = groups.indexOf(at);
  if (!n || i < 0) return null;
  if (key === 'Home') return groups[0]!;
  if (key === 'End') return groups[n - 1]!;
  if (key === 'ArrowRight' || key === 'ArrowDown') return groups[(i + 1) % n]!;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return groups[(i + n - 1) % n]!;
  return null;
}

/**
 * Where Tab goes in the sheet, which keeps the focus inside it: from the last control to the first, with Shift from the first to the last, and
 * from anywhere else in the sheet (its own frame) to the first or the last; null where the browser's own step stays inside.
 */
export function trapStep(count: number, index: number, back: boolean): number | null {
  if (count <= 0) return null;
  if (index < 0) return back ? count - 1 : 0;
  if (!back && index >= count - 1) return 0;
  if (back && index === 0) return count - 1;
  return null;
}

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};
/**
 * A kind's line sample, 24 px: two strokes, above the price and below it, in the colours the map draws them in. Liquidations solid with dot
 * ends, stops solid with square ends, take profits dashed (the sells that close longs above, in the falling colour; the buys below).
 */
function sample(part: LiqPart): SVGSVGElement {
  const s = svg('svg', { viewBox: '0 0 24 14', width: 24, height: 14, class: 'lv-sample', 'aria-hidden': 'true' });
  const takes = part === 'takes', top = takes ? 'down' : 'up', bottom = takes ? 'up' : 'down', x0 = takes ? 1 : 5;
  s.append(svg('path', { d: `M${x0} 3.5H23`, class: `lv-ln ${top}${takes ? ' dash' : ''}` }), svg('path', { d: `M${x0} 10.5H23`, class: `lv-ln ${bottom}${takes ? ' dash' : ''}` }));
  if (part === 'liq') s.append(svg('circle', { cx: 3, cy: 3.5, r: 2.2, class: `lv-mk ${top}` }), svg('circle', { cx: 3, cy: 10.5, r: 2.2, class: `lv-mk ${bottom}` }));
  if (part === 'stops') s.append(svg('rect', { x: 0.8, y: 1.3, width: 4.4, height: 4.4, class: `lv-mk ${top}` }), svg('rect', { x: 0.8, y: 8.3, width: 4.4, height: 4.4, class: `lv-mk ${bottom}` }));
  return s;
}

let uid = 0;
export interface LevelsControl {
  readonly root: HTMLElement;
  /** The heading's id, to name the dialog it stands in. */
  readonly headId: string;
  /** Draw it again from the store and the membership (it does so by itself on their changes while it is on the page). */
  sync(): void;
  /** Stop listening (a popover or sheet that closes). */
  destroy(): void;
}
export interface LevelsOptions {
  /** A paid choice pressed without Plus: where the presentation of Plus opens from (the popover and the sheet close first). */
  locked(from: HTMLElement): void;
  /** A Close button in its heading (the sheet's). */
  close?: () => void;
  /**
   * The choices of columns left out (the Plus demo's control and a Depth pane's copy, which have no columns to split): Liquidations and stops,
   * Scale, and several groups at once (Traders is then one choice).
   */
  hideSplit?: boolean;
  /** The groups Traders offers, in this order (all of `LIQ_GROUPS` when absent; the Plus demo's two, which it has data for). */
  groups?: readonly LiqGroup[];
  /**
   * Where the control is opened from draws one series though a split is chosen (the first Depth pane always; the liquidation column where it
   * is too narrow to split): the line saying so, '' to say nothing more, or null while it draws the split. The live line then says what is
   * drawn (`narrowView`) and this line why, not a left and a right column (Sol, review 2026-11-27).
   */
  oneSeries?: () => string | null;
  /** Where it was opened, for the Depth panes' action at its foot (`levelsOffers`): a Depth pane, or null for the page's own choice; left out, none (the Plus demo). */
  depthFrom?: DepthPaneId | null;
  /** That action was done: the popover or sheet closes (set by them; the Liq levels panel stays and draws it again). */
  done?: () => void;
  /** Opened for its Scales (the phone Liq tab's key): the section unfolded and brought into sight. */
  scales?: boolean;
}

/**
 * What the control reads and writes: the page's choice and membership (`appLevels`), or another store of the same shape (the Plus demo's, so
 * trying its switches never touches the page's settings). `subscribe` tells of every change of the choice or of the membership.
 */
export interface LevelsModel {
  get(): LiqChoice;
  set(change: Partial<LiqLevelSettings>): void;
  subscribe(listener: () => void): () => void;
  /** Whether the paid choices are open here. */
  member(): boolean;
  /** Whether trader groups side by side are locked here (the tiers' comparison lock; absent: never, as in the Plus demo and a Depth pane's copy). */
  compareLocked?(): boolean;
}
/** The page's own choice (its settings) and membership. */
export function appLevels(store: Store): LevelsModel {
  return {
    get: () => store.state.liqLevels,
    set: change => { store.set({ liqLevels: { ...store.state.liqLevels, ...change } }); },
    subscribe: listener => controlListeners(store as unknown as Parameters<typeof controlListeners>[0], plus(), listener, listener),
    member: () => plusOn(),
    compareLocked: () => compareLocked(),
  };
}

export function createLevelsControl(source: Store | LevelsModel, o: LevelsOptions): LevelsControl {
  const model: LevelsModel = 'get' in source ? source : appLevels(source);
  const id = `lv${++uid}`, headId = `${id}h`, tradersId = `${id}t`, howId = `${id}w`, sideId = `${id}s`, scaleId = `${id}c`, strengthId = `${id}g`;
  const shut = (): boolean => model.compareLocked?.() ?? false;
  // Whether Traders takes several groups at a time (the column builder): a member's, outside the comparison lock, where there are columns to
  // split (not with `hideSplit`). Elsewhere it is one choice.
  const picking = (): boolean => !o.hideSplit && model.member() && !shut();
  const lockTag = (): HTMLElement => el('span', { class: 'plus-tag locked lv-lock', textContent: PLUS_NAME, hidden: true });
  const set = (change: Partial<LiqLevelSettings>): void => { model.set(change); };
  const rows = new Map<LiqPart, { b: HTMLButtonElement; sw: HTMLElement; lock: HTMLElement | null; label: string }>();
  const rowsEl = el('div', { class: 'lv-rows', role: 'group' });
  rowsEl.setAttribute('aria-labelledby', headId);
  // A short-lived line in the foot: the tip of a press that did nothing (a finger has no hover to read the tip by), read out politely.
  const flash = el('p', { class: 'lv-flash', hidden: true });
  flash.setAttribute('aria-live', 'polite');
  let flashTimer = 0;
  const say = (text: string): void => { flash.textContent = text; flash.hidden = false; window.clearTimeout(flashTimer); flashTimer = window.setTimeout(() => { flash.hidden = true; }, 4_000); };
  for (const part of LIQ_PARTS) {
    const label = kindName(part);
    const sw = el('span', { class: 'lv-sw' }), lock = paidPart(part) ? el('span', { class: 'plus-tag locked lv-lock', textContent: PLUS_NAME, hidden: true }) : null;
    sw.setAttribute('aria-hidden', 'true'); lock?.setAttribute('aria-hidden', 'true');
    const b = el('button', { type: 'button', class: 'lv-row' }, sample(part), el('span', { class: 'lv-label', textContent: label }), el('span', { class: 'lv-ctl' }, sw, ...(lock ? [lock] : [])));
    b.dataset.part = part; b.dataset.focus = `lv-${part}`;
    b.addEventListener('click', () => {
      const r = pressPart(model.get(), part, model.member());
      if (r === 'plus') o.locked(b);
      else if (r === 'last') say(lastOnTip());
      else set(r.change);
    });
    rowsEl.append(b); rows.set(part, { b, sw, lock, label });
  }
  // The take profits' lane by the newest candle, also where the liquidation column draws their curve (`takesLane`; Karl, 2026-11-30: the curve
  // over the profiles by default, the lane off): the page's own control only (the Plus demo's has no map), under the kinds, as an option of TP.
  const page = 'get' in source ? null : source;
  const laneSw = el('span', { class: 'lv-sw' });
  laneSw.setAttribute('aria-hidden', 'true');
  const lane = page ? el('button', { type: 'button', class: 'lv-row lv-lane', tip: t('The take profits level by level in a lane of their own next to the newest candle, as well as their dashed curve in the liquidation column.') },
    el('span', { ariaHidden: 'true' }), el('span', { class: 'lv-label', textContent: t('Take-profit lane on the map') }), el('span', { class: 'lv-ctl' }, laneSw)) : null;
  if (lane && page) {
    lane.setAttribute('role', 'switch'); lane.dataset.focus = 'lv-lane';
    lane.addEventListener('click', () => page.set({ takesLane: !page.state.takesLane }));
    rowsEl.append(lane);
  }
  // Arrow keys move a choice of one along its options, round at either end (a radio group: one tab stop), where it is one: `choose` presses
  // the option and gives the button to focus, or null where the press changed nothing.
  const onArrows = <T>(seg: HTMLElement, items: readonly T[], at: T, choose: (item: T) => HTMLElement | null) => (event: KeyboardEvent): void => {
    const next = groupStep(items, at, event.key);
    if (next === null || seg.getAttribute('role') !== 'radiogroup') return;
    event.preventDefault();
    choose(next)?.focus();
  };
  // Liquidations and stops: added up in one curve, or side by side (one group's, or each group's under several groups).
  const sideSeg = el('div', { class: 'lv-seg' });
  sideSeg.setAttribute('aria-labelledby', sideId);
  const sides = new Map<boolean, HTMLButtonElement>(), SIDES = [false, true] as const;
  const chooseSide = (side: boolean): HTMLElement | null => {
    const p = pressSide(model.get(), side, model.member());
    if (typeof p !== 'object') return null;
    set(p.change); return sides.get(side) ?? null;
  };
  for (const side of SIDES) {
    const b = el('button', { type: 'button', class: 'lv-radio' }, ...(side ? [lockTag()] : []), el('span', { textContent: sideName(side) }));
    b.dataset.side = side ? 'apart' : 'added'; b.dataset.focus = `lv-side-${b.dataset.side}`;
    b.addEventListener('click', () => {
      const p = pressSide(model.get(), side, model.member());
      if (p === 'plus') o.locked(b);
      else set(p.change);
    });
    b.addEventListener('keydown', onArrows(sideSeg, SIDES, side, chooseSide));
    sideSeg.append(b); sides.set(side, b);
  }
  // Traders: a group each, several at a time where a member picks them (`picking`), else one choice.
  const seg = el('div', { class: 'lv-seg lv-who' });
  seg.setAttribute('aria-labelledby', tradersId);
  const radios = new Map<LiqGroup, HTMLButtonElement>(), groups = o.groups ?? LIQ_GROUPS;
  const chooseGroup = (group: LiqGroup): HTMLElement | null => {
    const p = pressGroup(model.get(), group, model.member());
    if (typeof p !== 'object') return null;
    set(p.change); return radios.get(group) ?? null;
  };
  for (const group of groups) {
    const r = el('button', { type: 'button', class: 'lv-radio' }, ...(group !== 'all' ? [lockTag()] : []), el('span', { textContent: groupName(group) }));
    r.dataset.group = group; r.dataset.focus = `lv-${group}`;
    r.addEventListener('click', () => {
      const p = pressGroup(model.get(), group, model.member());
      if (p === 'plus') o.locked(r);
      else set(p.change);
    });
    r.addEventListener('keydown', onArrows(seg, groups, group, chooseGroup));
    seg.append(r); radios.set(group, r);
  }
  // Under Traders where it is one choice (without Plus, under the comparison lock): the views of several groups by name, a lock on each, as on the
  // phone's Liq tab (Karl, 2026-12-07: "list them out, and then put ... a lock on them"). A press opens Plus, as every paid choice's does.
  const compareId = `${id}m`, compareTag = el('span', { class: 'plus-tag', textContent: PLUS_NAME });
  const compare = el('div', { class: 'lv-compare', role: 'group', hidden: true }, el('p', { class: 'lv-sub', id: compareId }, el('span', { textContent: t('Compare groups side by side') }), compareTag));
  compare.setAttribute('aria-labelledby', compareId);
  const views = el('div', { class: 'lv-views' }), compared: { b: HTMLButtonElement; split: TraderSplit; name: string }[] = [];
  for (const split of ['groups', 'pnl', 'groupsLosing', 'cohorts'] as const) {
    const name = split === 'cohorts' ? t('All three') : splitName(split);
    const b = el('button', { type: 'button', class: 'lv-view locked', tip: t('Comparing trader groups side by side is part of Plus.') },
      el('span', { class: 'lv-view-cols', ariaHidden: 'true' }, ...Array.from({ length: split === 'cohorts' ? 3 : 2 }, () => el('i'))), el('span', { class: 'lv-view-name', textContent: name }), el('span', { class: 'lv-view-lock', ariaHidden: 'true' }));
    b.dataset.view = split; b.dataset.focus = `lv-view-${split}`;
    b.setAttribute('aria-label', t('{name}, Plus required', { name }));
    // A member's on a phone (`sync`): the view itself, in place of the desktop's presets and grid.
    b.addEventListener('click', () => { if (picking()) set(pressPreset(model.get(), splitGroups(split)).change); else o.locked(b); });
    views.append(b); compared.push({ b, split, name });
  }
  compare.append(views);
  // Where a member picks (`picking`): the usual arrangements, one press each, over the grid of groups by surface, over what it comes to.
  const presetSeg = el('div', { class: 'lv-seg lv-presets', role: 'group', hidden: true });
  presetSeg.setAttribute('aria-labelledby', tradersId);
  const presets = PRESETS.map(asked => {
    const b = el('button', { type: 'button', class: 'lv-radio', textContent: presetName(asked) });
    b.dataset.preset = asked.join('-'); b.dataset.focus = `lv-preset-${b.dataset.preset}`;
    b.addEventListener('click', () => set(pressPreset(model.get(), asked).change));
    presetSeg.append(b);
    return { b, asked };
  });
  const grid = el('div', { class: 'lv-grid', role: 'group', hidden: true }, el('span'), ...SURFACES.map(surface => el('span', { class: 'lv-grid-head', ariaHidden: 'true', textContent: surfaceName(surface) })));
  grid.setAttribute('aria-labelledby', tradersId);
  const cells: { b: HTMLButtonElement; surface: LevelsSurface; group: LiqGroup }[] = [];
  for (const group of groups) {
    grid.append(el('span', { class: 'lv-grid-name', ariaHidden: 'true', textContent: groupName(group) }));
    for (const surface of SURFACES) {
      const b = el('button', { type: 'button', class: 'lv-cell', role: 'checkbox' }, el('span', { class: 'lv-box', ariaHidden: 'true' }));
      b.dataset.group = group; b.dataset.surface = surface; b.dataset.focus = `lv-cell-${surface}-${group}`;
      b.setAttribute('aria-label', `${groupName(group)}, ${surfaceName(surface)}`);
      b.addEventListener('click', () => {
        const p = pressCell(model.get(), surface, group);
        if (p === 'last') say(lastGroupTip());
        else set(p.change);
      });
      grid.append(b); cells.push({ b, surface, group });
    }
  }
  const gridSum = el('p', { class: 'lv-hint lv-grid-sum', hidden: true });
  gridSum.setAttribute('aria-live', 'polite');
  // Where Traders is one choice: the two surfaces, each a switch.
  const surfaces = SURFACES.map(surface => {
    const sw = el('span', { class: 'lv-sw', ariaHidden: 'true' });
    const b = el('button', { type: 'button', class: 'lv-row lv-surface', role: 'switch', hidden: true }, el('span', { class: 'lv-label', textContent: surfaceName(surface) }), el('span', { class: 'lv-ctl' }, sw));
    b.dataset.surface = surface; b.dataset.focus = `lv-surface-${surface}`;
    b.addEventListener('click', () => {
      const p = pressSurface(model.get(), surface);
      if (p === 'last') say(lastSurfaceTip());
      else set(p.change);
    });
    return { b, surface };
  });
  // The lanes' colour strength, where several groups have one: each lane its own, or one for all.
  const strengthSeg = el('div', { class: 'lv-seg' });
  strengthSeg.setAttribute('aria-labelledby', strengthId); strengthSeg.setAttribute('role', 'radiogroup');
  const strengths = new Map<boolean, HTMLButtonElement>(), STRENGTHS = [true, false] as const;
  const chooseStrength = (shared: boolean): HTMLElement | null => { set({ laneStrength: shared ? 'shared' : undefined }); return strengths.get(shared) ?? null; };
  for (const shared of STRENGTHS) {
    const b = el('button', { type: 'button', class: 'lv-radio', role: 'radio' }, el('span', { textContent: shared ? t('One for all') : t('Per lane') }));
    b.dataset.strength = shared ? 'shared' : 'own'; b.dataset.focus = `lv-strength-${b.dataset.strength}`;
    b.addEventListener('click', () => chooseStrength(shared));
    b.addEventListener('keydown', onArrows(strengthSeg, STRENGTHS, shared, chooseStrength));
    strengthSeg.append(b); strengths.set(shared, b);
  }
  // Scale, where columns are drawn: one for all, or each column its own (each group its own under side by side of several groups).
  const scaleSeg = el('div', { class: 'lv-seg' });
  scaleSeg.setAttribute('aria-labelledby', scaleId);
  const scales = new Map<Exclude<LiqScale, 'auto'>, HTMLButtonElement>(), SCALES = ['one', 'own'] as const;
  const ownLabel = el('span', { textContent: t('Per column') });
  const chooseScale = (scale: Exclude<LiqScale, 'auto'>): HTMLElement | null => {
    const p = pressScale(scale, model.member());
    if (typeof p !== 'object') return null;
    set(p.change); return scales.get(scale) ?? null;
  };
  for (const scale of SCALES) {
    const b = el('button', { type: 'button', class: 'lv-radio' }, scale === 'one' ? el('span', { textContent: t('One for all') }) : ownLabel);
    b.dataset.scale = scale; b.dataset.focus = `lv-scale-${scale}`;
    b.addEventListener('click', () => {
      const p = pressScale(scale, model.member());
      if (p === 'plus') o.locked(b);
      else set(p.change);
    });
    b.addEventListener('keydown', onArrows(scaleSeg, SCALES, scale, chooseScale));
    scaleSeg.append(b); scales.set(scale, b);
  }
  const sub = (at: string, text: string): HTMLElement => el('p', { class: 'lv-sub', id: at, textContent: text });
  const sideSec = o.hideSplit ? null : el('div', { class: 'lv-sec' }, sub(sideId, t('Liquidations and stops')), sideSeg);
  const tradersSec = el('div', { class: 'lv-sec' }, sub(tradersId, t('Traders')), seg, ...(o.hideSplit ? [] : [presetSeg, grid, gridSum, compare, ...surfaces.map(x => x.b)]));
  const scaleSec = o.hideSplit ? null : el('div', { class: 'lv-sec', hidden: true }, sub(scaleId, t('Profile scale')), scaleSeg);
  // How the dollars become length and shade (`levels-look.ts`), for the page's own choice: the map's column and lanes and the phone's Liq tab
  // are what it changes, so not in the Plus demo or a Depth pane's copy.
  // Its "More in the guide" closes a popover or sheet first, so the guide is not opened under it.
  const look = o.hideSplit || o.depthFrom ? null : createLookSection(set, id, o.scales, () => { if (o.close) o.close(); else o.done?.(); showGuide('liq-scales'); });
  const strengthSec = o.hideSplit ? null : el('div', { class: 'lv-sec', hidden: true }, sub(strengthId, t('Lane strength')), strengthSeg);
  const sum = el('p', { class: 'lv-sum' });
  sum.setAttribute('aria-live', 'polite');
  const kept = el('p', { class: 'lv-kept', textContent: t('Without Plus the page shows liquidations of all traders. Your choice is kept and comes back with Plus.'), hidden: true });
  // A split kept while a kind it needs is off: what brings it back.
  const splitKept = el('p', { class: 'lv-kept lv-split-kept', hidden: true });
  // The Depth panes' action in words (`levelsOffers`), under what is drawn: a press that cannot be done says why, as the last kind on does.
  const act = el('button', { type: 'button', class: 'lv-act', hidden: true });
  let action: LevelsAction | null = null;
  act.addEventListener('click', () => {
    if (!action) return;
    if (action.refused) { say(action.refused); return; }
    action.run(); sync(); o.done?.();
  });
  // What the curve adds up, and who the profitable traders are.
  const howText = el('div', { class: 'lv-how-text', id: howId, hidden: true }, el('p', { textContent: curveSentence() }),
    el('p', { textContent: t('+PnL traders: the wallets in HyperTracker\'s four cohorts with a positive all-time perp profit.') }),
    ...(groups.includes('losing') ? [el('p', { textContent: losingDefinition() })] : []));
  const how = el('button', { type: 'button', class: 'lv-how', textContent: t('How levels work') });
  how.setAttribute('aria-expanded', 'false'); how.setAttribute('aria-controls', howId);
  how.addEventListener('click', () => { howText.hidden = !howText.hidden; how.setAttribute('aria-expanded', String(!howText.hidden)); });
  const closeButton = o.close ? el('button', { type: 'button', class: 'sheet-x lv-close', ariaLabel: t('Close'), tip: t('Close') }) : null;
  if (closeButton && o.close) closeButton.addEventListener('click', o.close);
  const root = el('div', { class: 'lv' },
    el('div', { class: 'lv-head' }, el('h3', { id: headId, textContent: t('Levels') }), ...(closeButton ? [closeButton] : [])),
    tradersSec,
    rowsEl,
    ...(sideSec ? [sideSec] : []),
    ...(strengthSec ? [strengthSec] : []),
    ...(scaleSec ? [scaleSec] : []),
    ...(look ? [look.root] : []),
    el('div', { class: 'lv-foot' }, sum, splitKept, act, kept, flash, how, howText));

  const sync = (): void => {
    // Under the comparison lock the control shows what is drawn (a saved split of traders as its left group, `lockedChoice`), as it shows the free
    // view without Plus; the split chosen stays in the setting and its note says so (`lockedNote`). An opener that draws one series of its own
    // whatever the split (the first Depth pane: everyone's, `depthView`; its `oneSeries` says so) is named as it draws: the split as chosen, its
    // choices still locked (Sol, P2-9).
    const member = model.member(), shutNow = shut(), chosenNow = model.get();
    const chosenSplit = o.hideSplit ? 'none' : shownSplit(chosenNow, member), chosenPair = splitFor(chosenSplit, chosenNow) !== 'none' ? splitPair(chosenNow, true) : null;
    const one = chosenPair && o.oneSeries ? o.oneSeries() : null;
    const saved = one !== null ? chosenNow : lockedChoice(chosenNow, shutNow), s = shownChoice(saved, member), on = LIQ_PARTS.filter(part => s[part]).length;
    for (const [part, { b, sw, lock, label }] of rows) {
      const locked = !member && !!lock, last = !locked && s[part] && on === 1;
      sw.hidden = locked; if (lock) lock.hidden = !locked;
      b.classList.toggle('locked', locked);
      if (locked) { b.setAttribute('role', 'button'); b.removeAttribute('aria-checked'); b.setAttribute('aria-label', t('{name}, Plus required', { name: label })); }
      else { b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(s[part])); b.removeAttribute('aria-label'); }
      if (last) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      setTip(b, last ? lastOnTip() : null);
    }
    // The lane's switch while the take profits stand beside liquidations or stops, on a desktop (a phone's map keeps the lane).
    if (lane && page) {
      lane.hidden = !(member && s.takes && (s.liq || s.stops)) || isPhone();
      lane.setAttribute('aria-checked', String(page.state.takesLane));
    }
    // What is drawn: a split kept while a kind it needs is off draws as none, so the saved group is drawn again (`keptSplitNote` says why).
    const split = o.hideSplit ? 'none' : shownSplit(saved, member), drawnSplit = splitFor(split, saved), byTraders = traderSplit(drawnSplit);
    // Liquidations and stops: one group's or each group's side by side (`sideBySide`), else added up; side by side is locked without Plus.
    const apart = member && sideBySide(saved);
    sideSeg.setAttribute('role', member ? 'radiogroup' : 'group');
    for (const [side, b] of sides) {
      const chosen = side === apart, locked = !member && side, lock = b.querySelector<HTMLElement>('.lv-lock');
      if (lock) lock.hidden = !locked;
      b.classList.toggle('locked', locked); b.classList.toggle('sel', chosen);
      if (member) { b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(chosen)); b.removeAttribute('aria-pressed'); b.tabIndex = chosen ? 0 : -1; }
      else { b.removeAttribute('role'); b.removeAttribute('aria-checked'); b.setAttribute('aria-pressed', String(chosen)); b.tabIndex = 0; }
      if (locked) b.setAttribute('aria-label', t('{name}, Plus required', { name: sideName(side) })); else b.removeAttribute('aria-label');
    }
    // Traders: a member's grid (`picking`), each box ticked while its group is on that surface, the last one on disabled and saying it stays (as
    // the last kind does). Else one choice: without Plus plain buttons (the free one pressed, the paid ones an upgrade), with it a
    // radio group with one tab stop (the first radio's when none is chosen: an opener drawing one series under a split of traders).
    const pick = picking(), boxes = SURFACES.reduce((n, surface) => n + groupsOn(chosenNow, surface).length, 0);
    const phonePick = pick && isPhone(), bare = bareMap();
    presetSeg.hidden = !pick || phonePick;
    // A phone's map has one set of levels for both (its Liq tab's buttons), so no grid: each group alone, then the comparisons, every one the
    // Liq tab has (Karl, 2026-12-22: with the arrangements alone no single group could be chosen there).
    grid.hidden = gridSum.hidden = !pick || phonePick;
    seg.hidden = pick && !phonePick;
    seg.setAttribute('role', member ? 'radiogroup' : 'group');
    for (const { b, asked } of presets) { const on = presetOn(chosenNow, asked); b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); }
    for (const { b, surface, group } of cells) {
      const on = groupsOn(chosenNow, surface).includes(group), last = on && boxes === 1;
      b.classList.toggle('sel', on); b.setAttribute('aria-checked', String(on));
      if (last) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      setTip(b, last ? lastGroupTip() : null);
    }
    const counted = gridSummary(chosenNow);
    if (gridSum.textContent !== counted) gridSum.textContent = counted;
    // A phone's lanes are always there, and its profiles where its map has the column (a phone on its side, a tablet).
    for (const { b, surface } of surfaces) {
      const on = groupsOn(chosenNow, surface).length > 0, last = on && pressSurface(chosenNow, surface) === 'last';
      b.hidden = isPhone() ? surface === 'lanes' || bare : pick; b.setAttribute('aria-checked', String(on));
      if (last) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      setTip(b, last ? lastSurfaceTip() : null);
    }
    if (strengthSec) strengthSec.hidden = !pick || (phonePick ? shownGroups(chosenNow) : laneGroupsOf(chosenNow)).length < 2;
    for (const [shared, b] of strengths) {
      const chosen = shared === (chosenNow.laneStrength === 'shared');
      b.classList.toggle('sel', chosen); b.setAttribute('aria-checked', String(chosen)); b.tabIndex = chosen ? 0 : -1;
    }
    for (const [group, r] of radios) {
      const locked = !member && group !== 'all', lock = r.querySelector<HTMLElement>('.lv-lock');
      if (lock) lock.hidden = !locked;
      r.classList.toggle('locked', locked);
      const chosen = !(phonePick ? traderSplit(split) : byTraders) && s.group === group;
      r.classList.toggle('sel', chosen);
      if (member) { r.setAttribute('role', 'radio'); r.setAttribute('aria-checked', String(chosen)); r.removeAttribute('aria-pressed'); r.tabIndex = chosen || (byTraders && group === groups[0]) ? 0 : -1; }
      else { r.removeAttribute('role'); r.removeAttribute('aria-checked'); r.setAttribute('aria-pressed', String(chosen)); r.tabIndex = 0; }
      if (locked) r.setAttribute('aria-label', t('{name}, Plus required', { name: groupName(group) })); else r.removeAttribute('aria-label');
    }
    compare.hidden = member && !shutNow && !phonePick;
    compareTag.hidden = phonePick;
    for (const { b, split: view, name } of compared) {
      const on = phonePick && split === view;
      b.classList.toggle('locked', !phonePick); b.classList.toggle('sel', on);
      b.querySelector<HTMLElement>('.lv-view-lock')!.hidden = phonePick;
      if (phonePick) b.setAttribute('aria-pressed', String(on)); else b.removeAttribute('aria-pressed');
      b.setAttribute('aria-label', phonePick ? name : t('{name}, Plus required', { name }));
      setTip(b, phonePick ? null : t('Comparing trader groups side by side is part of Plus.'));
    }
    const pair = drawnSplit !== 'none' ? splitPair(saved, true) : null;
    // Scale, while columns are drawn: the one saved, or as it falls by default (`sharedScale`); each group's own under side by side of several.
    // Not for groups the comparison lock keeps from being drawn (the first Depth pane's control names the split as chosen: Sol, P2-9).
    if (scaleSec) scaleSec.hidden = !pair || chosenNow.column === false || bare || (shutNow && traderSplit(pair.split));
    if (pair) {
      const shared = sharedScale(pair), own = pairApart(pair) ? t('Per group') : t('Per column');
      if (ownLabel.textContent !== own) ownLabel.textContent = own;
      scaleSeg.setAttribute('role', 'radiogroup');
      for (const [scale, b] of scales) {
        const chosen = (scale === 'one') === shared;
        b.classList.toggle('sel', chosen); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(chosen)); b.tabIndex = chosen ? 0 : -1;
      }
    }
    if (look) look.sync(chosenNow, lookChoices(chosenNow, s, isPhone(), bare));
    // Under a drawn split whose columns share one scale, that too (`oneScaleWords`): the map's heading said it under the figures until
    // 2026-12-03, and the settings button's tip that says it now cannot be reached by touch.
    const drawn = pair && one === null ? [pairSummary(pair), ...(sharedScale(pair) ? [oneScaleWords(pairColumns(pair).length, inCoins())] : [])].join(' · ') : null;
    const text = pair ? (drawn ?? levelsSummary(narrowView(pair))) : levelsSummary(member ? s : FREE_VIEW);
    if (sum.textContent !== text) sum.textContent = text;
    kept.hidden = !heldBack(saved, member);
    const note = o.hideSplit ? '' : one || keptSplitNote(saved, member) || (lockedNote(chosenNow, shutNow) ?? '');
    if (splitKept.textContent !== note) splitKept.textContent = note;
    splitKept.hidden = !note;
    action = o.depthFrom !== undefined ? levelsOffers.depth(o.depthFrom) : null;
    act.hidden = !action;
    if (action) {
      if (act.textContent !== action.label) act.textContent = action.label;
      if (action.refused) act.setAttribute('aria-disabled', 'true'); else act.removeAttribute('aria-disabled');
      setTip(act, action.refused);
    }
  };
  // Told of every change until it is dropped: whoever drops it calls `destroy` (Sol, review 2026-11-19: a guess from being on the page left
  // a panel's controls listening for good).
  const off = model.subscribe(sync);
  const destroy = (): void => { off(); window.clearTimeout(flashTimer); };
  sync();
  return { root, headId, sync, destroy };
}

/**
 * The control's two subscriptions (the store, the membership) as one: `destroy` ends both, once. Whoever drops a control calls it (the popover
 * and the sheet as they close, the Liq levels panel as it draws afresh or closes: `holdPanelControl`).
 */
export function controlListeners(store: { subscribe(fn: (state: unknown, changed: Set<string>) => void): () => void }, membership: { subscribe(fn: () => void): () => void },
  onLevels: () => void, onPlus: () => void): () => void {
  const offStore = store.subscribe((_state, changed) => { if (changed.has('liqLevels') || changed.has('takesLane')) onLevels(); });
  const offPlus = membership.subscribe(onPlus);
  let done = false;
  return () => { if (done) return; done = true; offStore(); offPlus(); };
}

/** The control open as a popover or a sheet, and what it was opened by. */
let opened: { anchor: HTMLElement; close(restore: boolean): void } | null = null;
/** Whether the levels control is open (as a popover or a sheet) from `anchor`, or from anything when none is given. */
export const levelsOpen = (anchor?: HTMLElement): boolean => !!opened && (!anchor || opened.anchor === anchor);
export const closeLevels = (restore = false): void => opened?.close(restore);

/**
 * Open the levels control by `anchor` (a popover; a bottom sheet on a phone), or close it when it is already open from there: the page's own
 * choice (a store), or another choice of the same shape (a second Depth pane's own, depth-copies.ts, with `hideSplit`: it has no columns to split).
 */
export function toggleLevels(anchor: HTMLElement, store: Store | LevelsModel, options: Pick<LevelsOptions, 'hideSplit' | 'oneSeries' | 'depthFrom' | 'scales'> = {}): void {
  if (opened?.anchor === anchor) { opened.close(true); return; }
  opened?.close(false);
  if (window.innerWidth < SHEET_BELOW) openSheet(anchor, store, options); else openPopover(anchor, store, options);
}

/**
 * Where a popover of `size` goes under `a` (window pixels): below it, its left edge on the anchor's (with `end`, its right edge on the anchor's:
 * the settings button at a split column's right end opens it over the columns it chooses, not over the next column), shifted inside the
 * window; above when there is no room below.
 */
export function popoverPlace(a: { left: number; right?: number; top: number; bottom: number }, size: { w: number; h: number }, view: { w: number; h: number }, end = false): { left: number; top: number } {
  const want = end && a.right !== undefined ? a.right - size.w : a.left;
  const left = Math.max(EDGE, Math.min(want, view.w - EDGE - size.w));
  const below = a.bottom + 6, above = a.top - 6 - size.h;
  return { left, top: below + size.h <= view.h - EDGE || above < EDGE ? Math.max(EDGE, Math.min(below, view.h - EDGE - size.h)) : above };
}

const lockedFrom = (anchor: HTMLElement) => (): void => { opened?.close(false); togglePlus(anchor); };

function openPopover(anchor: HTMLElement, store: Store | LevelsModel, options: Pick<LevelsOptions, 'hideSplit' | 'oneSeries' | 'depthFrom' | 'scales'>): void {
  // Its Depth panes' action done, it closes: the panes it added are under the map, and the anchor has moved with them.
  const control = createLevelsControl(store, { locked: () => lockedFrom(anchor)(), done: () => close(true), ...options });
  // The panels' title bar (its own heading gives way to it): it is dragged by it, and once moved it stays until it is closed, as a panel does.
  const x = el('button', { type: 'button', class: 'panel-x', tip: t('Close (Esc)'), ariaLabel: t('Close'), onclick: () => close(true) });
  const head = el('div', { class: 'panel-head' }, el('h3', { textContent: t('Levels') }), x), pop = el('div', { class: 'lv-pop', role: 'dialog' }, head, el('div', { class: 'lv-pop-body' }, control.root));
  pop.setAttribute('aria-labelledby', control.headId);
  document.body.append(pop);
  const natural = (): number => { const keep = pop.style.maxHeight; pop.style.maxHeight = 'none'; const height = pop.offsetHeight; pop.style.maxHeight = keep; return height; };
  const drag = makeDraggable(pop, { grabs: target => head.contains(target) && !target.closest('button'), enabled: () => true, size: () => ({ width: pop.offsetWidth, need: natural() }) });
  const place = (): void => {
    if (drag.moved()) { drag.clamp(); return; }
    pop.style.width = `${Math.min(POP_W, window.innerWidth - 2 * EDGE)}px`;
    const a = anchor.getBoundingClientRect(), at = popoverPlace(a, { w: pop.offsetWidth, h: pop.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }, anchor.dataset.popAlign === 'end');
    pop.style.left = `${at.left}px`; pop.style.top = `${at.top}px`;
  };
  place();
  // Placed again whenever it grows or shrinks (Scales unfolded, a section shown), so a pop-up placed for its first height never runs past
  // the window's foot; a pop-up the person moved is clamped instead.
  const grows = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (opened?.close === close) place(); }) : null;
  grows?.observe(pop);
  const onPointer = (event: PointerEvent): void => { const target = event.target as Node; if (!drag.moved() && !pop.contains(target) && !anchor.contains(target)) close(false); };
  const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } };
  // Its live line again a frame on, once the panes are laid out for the new width: a split that fits now, or no longer (Sol, review 2026-11-27).
  const onResize = (): void => {
    if (window.innerWidth < SHEET_BELOW) { close(false); return; }
    place();
    requestAnimationFrame(() => { if (opened?.close === close) { control.sync(); place(); } });
  };
  const close = (restore: boolean): void => {
    if (opened?.close !== close) return;
    opened = null; grows?.disconnect(); control.destroy(); pop.remove(); anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onPointer, true); document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onResize);
    if (restore && anchor.isConnected) anchor.focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', onPointer, true); document.addEventListener('keydown', onKey, true); window.addEventListener('resize', onResize);
  opened = { anchor, close };
  anchor.setAttribute('aria-expanded', 'true');
  // The keyboard goes on into it: its first control that takes a press.
  pop.querySelector<HTMLElement>('.lv-seg:not([hidden]) .lv-radio:not([tabindex="-1"]), .lv-row:not([aria-disabled="true"])')?.focus({ preventScroll: true });
}

function openSheet(anchor: HTMLElement, store: Store | LevelsModel, options: Pick<LevelsOptions, 'hideSplit' | 'oneSeries' | 'depthFrom' | 'scales'>): void {
  const control = createLevelsControl(store, { locked: () => lockedFrom(anchor)(), close: () => close(true), done: () => close(true), ...options });
  const sheet = el('div', { class: 'lv-sheet', role: 'dialog', tabIndex: -1 }, control.root);
  sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-labelledby', control.headId);
  const scrim = el('div', { class: 'lv-scrim' }), layer = el('div', { class: 'lv-sheet-layer' }, scrim, sheet);
  // Modal: what is behind it can be neither reached nor read until it closes (only what this sheet made inert is given back).
  const made: HTMLElement[] = [];
  for (const child of [...document.body.children]) if (child instanceof HTMLElement && !child.inert) { child.inert = true; made.push(child); }
  document.body.append(layer);
  requestAnimationFrame(() => layer.classList.add('in'));
  // Opened for its Scales: the section, at the sheet's foot, in sight, the keyboard on its lane shading.
  if (options.scales) requestAnimationFrame(() => {
    const look = sheet.querySelector<HTMLElement>('.lv-look-sec');
    look?.scrollIntoView?.({ block: 'end' });
    look?.querySelector<HTMLElement>('.lv-look-row[data-look="lanes"] .lv-radio[aria-checked="true"]')?.focus({ preventScroll: true });
  });
  const focusables = (): HTMLElement[] => [...sheet.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => !x.hidden && x.getClientRects().length > 0 && x.tabIndex >= 0);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key !== 'Tab') return;
    const list = focusables(), i = list.indexOf(document.activeElement as HTMLElement), to = trapStep(list.length, i, event.shiftKey);
    if (to !== null) { event.preventDefault(); list[to]?.focus(); }
  };
  const onResize = (): void => { if (window.innerWidth >= SHEET_BELOW) close(false); };
  const close = (restore: boolean): void => {
    if (opened?.close !== close) return;
    opened = null; control.destroy(); layer.remove();
    for (const child of made) child.inert = false;
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onResize);
    if (restore && anchor.isConnected) anchor.focus({ preventScroll: true });
  };
  scrim.addEventListener('click', () => close(true));
  document.addEventListener('keydown', onKey, true); window.addEventListener('resize', onResize);
  opened = { anchor, close };
  anchor.setAttribute('aria-expanded', 'true');
  sheet.focus({ preventScroll: true });
}

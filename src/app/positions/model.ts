/**
 * The PnL positions' arithmetic, with no page: the bars of a 6-hour block for the chosen traders, the count scale of a view, the leading side
 * in words, which dots a view draws (culled to it, merged where they coincide) and how large (one fixed scale), and a block's entry prices as
 * a histogram. `positions-pane.ts` and `layer.ts` draw what this works out; `tests/app-positions.test.mts` holds it.
 */
import type { FlowSplit } from '../group-flows.ts';
import { t, tc } from '../i18n.ts';
import { BALANCED_RATIO, ratioWords } from '../mirror.ts';
import { BANDS, BLOCK_MS, DOT_GROUP, lowerTime, momentOf, placeOf, type Anchor, type Cell, type PositionsDay, type PositionsDots, type SideCells } from './format.ts';

/** One of the eight groups by all-time profit, named as Market orders' lanes are (`pnl:0` made the most, `pnl:7` lost the most). */
export type BandGroup = `pnl:${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;
/** The three groups every file tells apart: HyperTracker's +PnL traders (first seen in a band of 8 to 11), the −PnL ones (12 to 15), or everyone. */
export type PresetGroup = 'profitable' | 'losing' | 'all';
/** One of the eight groups by account size (`size:0` the smallest accounts, `size:7` the largest). */
export type SizeGroup = `size:${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;
type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/**
 * Two or three of the eight of one split shown together (Karl, 2026-12-18, a member's idea: "combining groups"): their indices ascending, joined by `+`
 * (`pnl:0+1`, `size:5+6+7`). Never across the two splits: a trader is in one group of each, so a profit group with a size group would count traders twice.
 * The groups of one split are disjoint, so every count of a combination is the sum of its members' (`cellFor`), and a circle is one of it when it is one of any.
 */
export type ComboGroup = `pnl:${Digit}+${Digit}` | `pnl:${Digit}+${Digit}+${Digit}` | `size:${Digit}+${Digit}` | `size:${Digit}+${Digit}+${Digit}`;
/** The most groups combined. */
export const COMBO_MAX = 3;
/** Whose positions are shown: one of the three, one of the eight groups +PnL and −PnL are made of (Karl, 2026-12-13), one of the eight by account size (Karl, 2026-12-16), or a combination of two or three of one of those eights. */
export type PositionsGroup = PresetGroup | BandGroup | SizeGroup | ComboGroup;
export const POSITIONS_GROUPS: readonly PresetGroup[] = ['profitable', 'losing', 'all'];
export const BAND_GROUPS: readonly BandGroup[] = ['pnl:0', 'pnl:1', 'pnl:2', 'pnl:3', 'pnl:4', 'pnl:5', 'pnl:6', 'pnl:7'];
export const SIZE_GROUPS: readonly SizeGroup[] = ['size:0', 'size:1', 'size:2', 'size:3', 'size:4', 'size:5', 'size:6', 'size:7'];
/** Whose circles the map can light: those it can show. */
export type LitGroup = PositionsGroup;
export const DEFAULT_GROUP: PresetGroup = 'profitable';
const COMBO = /^(pnl|size):([0-7])\+([0-7])(?:\+([0-7]))?$/;
/** Whether `x` is a combination as it is written: two or three different indices of one split, ascending. */
export const isCombo = (x: unknown): x is ComboGroup => {
  const m = typeof x === 'string' ? COMBO.exec(x) : null;
  return !!m && m[2]! < m[3]! && (m[4] === undefined || m[3]! < m[4]);
};
export const isGroup = (x: unknown): x is PositionsGroup => POSITIONS_GROUPS.includes(x as PresetGroup) || BAND_GROUPS.includes(x as BandGroup) || SIZE_GROUPS.includes(x as SizeGroup) || isCombo(x);
/** Which of the eight by all-time profit `group` is (0 to 7), -1 for any other (a combination too: `bandsOf`). */
export const bandOf = (group: LitGroup): number => group.startsWith('pnl:') && group.length === 5 ? group.charCodeAt(4) - 48 : -1;
/** Which of the eight by account size `group` is (0 to 7), -1 for any other (a combination too: `sizesOf`). */
export const sizeOf = (group: LitGroup): number => group.startsWith('size:') && group.length === 6 ? group.charCodeAt(5) - 48 : -1;
/** The indices of the eight `group` is made of, ascending: one for one of the eight, two or three for a combination, none for one of the three. */
export const membersOf = (group: LitGroup): number[] => {
  const at = group.indexOf(':');
  return at < 0 ? [] : group.slice(at + 1).split('+').map(Number);
};
/** The groups of the eight by all-time profit `group` is made of (none where it is not of them). */
export const bandsOf = (group: LitGroup): number[] => group.startsWith('pnl:') ? membersOf(group) : [];
/** The groups of the eight by account size `group` is made of. */
export const sizesOf = (group: LitGroup): number[] => group.startsWith('size:') ? membersOf(group) : [];
/**
 * The group `members` of `split` make: one of the eight for one, a combination for two or three, +PnL or −PnL for the four that make one of them up (they
 * are that group); null for none or more than the cap otherwise (never Everyone, which holds the traders of no group too).
 */
export function groupOfMembers(split: FlowSplit, members: readonly number[]): PositionsGroup | null {
  const m = [...new Set(members)].filter(i => Number.isInteger(i) && i >= 0 && i < 8).sort((a, b) => a - b);
  if (!m.length) return null;
  if (split === 'pnl' && m.length === 4 && m.join() === '0,1,2,3') return 'profitable';
  if (split === 'pnl' && m.length === 4 && m.join() === '4,5,6,7') return 'losing';
  if (m.length > COMBO_MAX) return null;
  return `${split}:${m.join('+')}` as PositionsGroup;
}
/** `group` with `index` of its split added or taken away (`groupOfMembers`); null where that leaves none or passes the cap, or `group` is none of the eight. */
export function toggledMember(group: PositionsGroup, index: number): PositionsGroup | null {
  const split = splitOf(group);
  if (!split) return null;
  const now = membersOf(group);
  return groupOfMembers(split, now.includes(index) ? now.filter(i => i !== index) : [...now, index]);
}
/** The one of the three that holds `group`: its half of the traders, everyone for one by account size (which has traders of both), or itself. */
export const halfOf = (group: LitGroup): PresetGroup => {
  if (group.startsWith('size:')) return 'all';
  const bands = bandsOf(group);
  return !bands.length ? group as PresetGroup : bands.every(b => b < BANDS / 2) ? 'profitable' : bands.every(b => b >= BANDS / 2) ? 'losing' : 'all';
};
/** Which way of telling the eight apart `group` is of, or null for one of the three every file has. */
export const splitOf = (group: LitGroup): FlowSplit | null => group.startsWith('pnl:') ? 'pnl' : group.startsWith('size:') ? 'size' : null;
/** `group`'s cell of a side, or null where the file does not tell it apart; a combination's is its members' added up (they share no trader). */
export const cellFor = (cells: SideCells, group: PositionsGroup): Cell | null => {
  const split = splitOf(group);
  if (!split) return cells[group as PresetGroup];
  const of = split === 'pnl' ? cells.bands : cells.sizes, members = membersOf(group);
  if (!of) return null;
  if (members.length === 1) return of[members[0]!] ?? null;
  const sum: Cell = { open: 0, usd: 0, seen: 0, unlabelled: 0 };
  for (const i of members) { const c = of[i]; if (!c) return null; sum.open += c.open; sum.usd += c.usd; sum.seen += c.seen; sum.unlabelled += c.unlabelled; }
  return sum;
};
/** How many first sightings of a side the file can put in none of the groups `group` is one of, as its trader's is not on record: they are in no group's count, and one of the eight may lack them. */
const untoldOf = (cells: SideCells, group: PositionsGroup): number => {
  const split = splitOf(group);
  if (split === 'size') return cells.sizes ? cells.sizeUnknown : 0;
  return split === 'pnl' && cells.bands ? Math.max(0, cells.profitable.seen + cells.losing.seen - cells.bands.reduce((n, c) => n + c.seen, 0)) : 0;
};

/** One side of a block as the pane draws it: the outline (`seen`), the fill (`open`) and the fill's value at the anchor (`usd`). */
/** `late`: of `open`, those with no first sighting (Everyone's alone; in `seen` too). */
export interface SideBar { seen: number; open: number; usd: number; late?: number }
export interface BlockBar {
  start: number; end: number; day: string;
  /** Today's: still open at the latest snapshot, which moves (dashed and lighter). */
  provisional: boolean;
  long: SideBar; short: SideBar;
  /** Still open with no first sighting (both sides): counted in Everyone, in neither group. */
  unlabelled: number;
  /** One of the eight groups in a day whose file does not tell them apart: its counts are not known (the zeros here are never drawn or said). */
  unread?: true;
  /** One of the eight groups: the share of the block's positions (0 to 1) whose trader's group is not on record, where it is worth saying (`UNTOLD_SAID`). */
  untold?: { split: FlowSplit; share: number };
  anchor: Anchor;
  /** Today's: the positions no count has in it yet, read from the trades of `floor` dollars and up (positions.ts `withNewer`). */
  newer?: { long: number; short: number; floor: number };
}

/**
 * A day's blocks for `group`. The fill is `open`. The outline is `seen`, the first sightings in the block, open or not; under Everyone it adds
 * the positions still open that have no first sighting (`unlabelled`: seen open all the same, only not by the record), since the service
 * guarantees only `seen >= open - unlabelled` there. An outline is never drawn shorter than its fill. One of the eight groups is counted by the
 * file's bands; where it has none the block is `unread`.
 */
export function blockBars(day: PositionsDay, group: PositionsGroup, provisional: boolean): BlockBar[] {
  const side = (cells: SideCells): SideBar => {
    const c = cellFor(cells, group);
    if (!c) return { seen: 0, open: 0, usd: 0 };
    const seen = group === 'all' ? c.seen + c.unlabelled : c.seen;
    return { seen: Math.max(seen, c.open), open: c.open, usd: c.usd, ...(group === 'all' && c.unlabelled > 0 ? { late: c.unlabelled } : {}) };
  };
  return day.blocks.map(b => {
    const split = splitOf(group), untold = untoldOf(b.long, group) + untoldOf(b.short, group), share = untold / Math.max(1, b.long.all.seen + b.short.all.seen);
    return {
      start: b.start, end: b.start + BLOCK_MS, day: day.day, provisional, long: side(b.long), short: side(b.short),
      unlabelled: b.long.all.unlabelled + b.short.all.unlabelled, anchor: day.anchor,
      ...(cellFor(b.long, group) && cellFor(b.short, group) ? {} : { unread: true as const }), ...(split && share >= UNTOLD_SAID ? { untold: { split, share: Math.min(1, share) } } : {}),
    };
  });
}
/** From this share of a block's positions whose trader's group is not on record, the pane says so beside the counts of one of the eight. */
export const UNTOLD_SAID = 0.03;
/** And from this share the group's share still open is not said: those on no record were mostly closed within the hour, so it would read too high. */
export const UNTOLD_HELD = 0.1;
/** Whether what share of a side's positions is still open can be said of a block. */
export const heldKnown = (b: Pick<BlockBar, 'untold'>, s: SideBar): boolean => s.seen > 0 && (s.late ?? 0) < UNLABELLED_SAID * Math.max(1, s.open) && (b.untold?.share ?? 0) < UNTOLD_HELD;
/** Whether a day's file tells the eight groups of `split` apart (a file has one format throughout). */
export const toldDay = (day: PositionsDay, split: FlowSplit): boolean => day.blocks.length > 0 && day.blocks.every(b => split === 'size' ? b.long.sizes !== null && b.short.sizes !== null : b.long.bands !== null && b.short.bands !== null);
/** The share of a day's positions whose trader's group, of the eight `group` is one of, is not on record (0 for one of the three). */
export function untoldShare(day: PositionsDay, group: PositionsGroup): number {
  let seen = 0, untold = 0;
  for (const b of day.blocks) for (const c of [b.long, b.short]) { seen += c.all.seen; untold += untoldOf(c, group); }
  return seen > 0 ? untold / seen : 0;
}

/**
 * Where a block's bar ends on screen: its end, or for today's (provisional) block the moment now (at least a minute after its start), as the
 * pane draws it.
 */
export const shownEnd = (b: Pick<BlockBar, 'start' | 'end' | 'provisional'>, now: number): number => b.provisional ? Math.min(b.end, Math.max(now, b.start + 60_000)) : b.end;
/** Whether any of a block's shown part stands between two times: the one rule of what New positions draws, reads and gives its keys to. */
export const blockIn = (b: Pick<BlockBar, 'start' | 'end' | 'provisional' | 'unread'>, v: { t0: number; t1: number }, now: number): boolean => !b.unread && b.start <= now && b.start < v.t1 && shownEnd(b, now) > v.t0;
/**
 * The block of `bars` that `t` falls in, half-open ([start, end): a boundary belongs to the later block), today's clipped to its shown part
 * (`shownEnd`), or null: the one hit test of the pane's hover and click alike.
 */
export const blockAt = (bars: readonly BlockBar[], t: number, now = Infinity): BlockBar | null => bars.find(b => t >= b.start && t < shownEnd(b, now)) ?? null;

/** A count rounded up to a figure an axis can print (734 to 800, 1,210 to 1,500), at least 1. */
export function niceCeil(v: number): number {
  if (!(v > 1)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

/** One count scale for the view (the brief: the longs' and the shorts' bars of every block in view on one scale): the largest outline among the blocks that touch [t0, t1), rounded up. */
export function countScale(bars: readonly BlockBar[], t0: number, t1: number): number {
  let max = 0;
  for (const b of bars) if (b.end > t0 && b.start < t1) max = Math.max(max, b.long.seen, b.short.seen, b.long.open, b.short.open);
  return niceCeil(max);
}

/** The share of a day's positions still open that have no first sighting (0 to 1): a day the record saw only in part says so. */
export function unlabelledShare(day: PositionsDay): number {
  let open = 0, unlabelled = 0;
  for (const b of day.blocks) { open += b.long.all.open + b.short.all.open; unlabelled += b.long.all.unlabelled + b.short.all.unlabelled; }
  return open > 0 ? unlabelled / open : 0;
}
/** From this share of a day's positions unlabelled, the pane says so beside the day. */
export const UNLABELLED_SAID = 0.2;

/**
 * Which side leads, by count, as the page's two-sided words say it (the leading side named, with how many times the other it is: "Longs
 * 1.42× the shorts"); about even within the Mirror's balance (`BALANCED_RATIO`); only one side where the other has none. `side` is 1 for the
 * longs (the buy colour: new longs buy), -1 for the shorts (the sell colour), 0 for neither. `of` 'value' when the two figures are what the
 * positions were worth: some languages say a count and an amount in other words (German "so viele wie" / "so viel wie"; `tc`, '[value]').
 */
export interface Lead { side: 1 | -1 | 0; text: string }
export function leadOf(longs: number, shorts: number, of: 'count' | 'value' = 'count'): Lead {
  const l = longs > 0 ? longs : 0, s = shorts > 0 ? shorts : 0;
  if (!l && !s) return { side: 0, text: t('None still open') };
  if (!s) return { side: 1, text: t('Only longs') };
  if (!l) return { side: -1, text: t('Only shorts') };
  if (Math.max(l, s) / Math.min(l, s) < BALANCED_RATIO) return { side: 0, text: t('Longs and shorts about even') };
  if (l > s) {
    const ratio = ratioWords(l, s);
    return { side: 1, text: of === 'value' ? tc('Longs {ratio} the shorts', 'value', { ratio }) : t('Longs {ratio} the shorts', { ratio }) };
  }
  const ratio = ratioWords(s, l);
  return { side: -1, text: of === 'value' ? tc('Shorts {ratio} the longs', 'value', { ratio }) : t('Shorts {ratio} the longs', { ratio }) };
}

/**
 * How strongly a block's two sides are drawn, so the side that leads stands out (Karl, 2026-12-10, after the HyperTracker bot's hourly bars):
 * the leading side stronger and the other paler the more it leads, both alike where `leadOf` calls them about even, so the bars and the count's
 * line under the table never disagree (the value's line under it can lean the other way). The same measure (still open, by count) and the bot's
 * strengths (0.66 each when even, up to 0.95 and down to 0.38), but full from a 2:1 split rather than the bot's 3:1: 6-hour blocks lean far
 * less than its hours, and at 3:1 most blocks would hardly differ (measured, Research_Findings.md).
 */
export const STRENGTH_EVEN = 0.66;
export const DOMINANCE_FULL_RATIO = 2;
export interface Strengths { long: number; short: number }
export function dominance(longs: number, shorts: number): Strengths {
  const lead = leadOf(longs, shorts).side;
  if (!lead) return { long: STRENGTH_EVEN, short: STRENGTH_EVEN };
  const l = Math.max(0, longs), s = Math.max(0, shorts), full = (DOMINANCE_FULL_RATIO - 1) / (DOMINANCE_FULL_RATIO + 1);
  const lean = Math.min(1, Math.abs(l - s) / (l + s) / full), strong = STRENGTH_EVEN + 0.29 * lean, weak = STRENGTH_EVEN - 0.28 * lean;
  return lead > 0 ? { long: strong, short: weak } : { long: weak, short: strong };
}

/** Whether dot `i` of `d` is one of `group`'s: Everyone takes every dot, the unlabelled and the other bands among them; one of the eight, by profit or by account size, none of a file that does not name it. */
export const dotShown = (d: Pick<PositionsDots, 'group' | 'band' | 'account'>, i: number, group: LitGroup): boolean => group === 'all' ? d.group[i]! > 0
  : group === 'profitable' ? d.group[i] === DOT_GROUP.profitable : group === 'losing' ? d.group[i] === DOT_GROUP.losing
  : group.startsWith('size:') ? d.account !== undefined && memberOf(group, d.account[i]!) : memberOf(group, d.band[i]!);
/** Whether `index` (a dot's band or account-size group) is one of those `group`, one of the eight or a combination, is made of. */
export const memberOf = (group: LitGroup, index: number): boolean => {
  if (index < 0) return false;
  if (group.length <= 6) return (group.startsWith('size:') ? sizeOf(group) : bandOf(group)) === index;
  return index >= 0 && membersOf(group).includes(index);
};
/** Whether a trader of these groups (as the trades tell a position: its dot group, band, account-size group) is one of `group`'s. */
export const whoShown = (group: LitGroup, who: { group: number; band: number; account: number }): boolean => group === 'all' ? true
  : group === 'profitable' ? who.group === DOT_GROUP.profitable : group === 'losing' ? who.group === DOT_GROUP.losing
  : memberOf(group, group.startsWith('size:') ? who.account : who.band);

/** The sizes offered for the smallest position shown. */
export const MIN_SIZES: readonly number[] = [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 5_000_000];
/** The dots of `d` worth at least `minUsd` each (at their day's snapshot) and not in `without`, in the same order; `d` itself where that is all of them. */
export function dotsFrom(d: PositionsDots, minUsd: number, without: { has(i: number): boolean } | null = null): PositionsDots {
  if (!(minUsd > 0) && !without) return d;
  const stays = (i: number): boolean => (!(minUsd > 0) || d.usd[i]! >= minUsd) && !without?.has(i);
  let n = 0;
  for (let i = 0; i < d.n; i++) if (stays(i)) n++;
  if (n === d.n) return d;
  const at = new Uint32Array(n);
  for (let i = 0, k = 0; i < d.n; i++) if (stays(i)) at[k++] = i;
  const pick = <A extends Float64Array | Float32Array | Int8Array | Uint8Array>(from: A): A => { const out = new (from.constructor as new (n: number) => A)(n); for (let k = 0; k < n; k++) out[k] = from[at[k]!]!; return out; };
  const { place, gone, account, dayUsd, life, lifeId, lifeDay, newer, when, foundAt } = d;
  return { ...d, n, t: pick(d.t), price: pick(d.price), usd: pick(d.usd), side: pick(d.side), group: pick(d.group), band: pick(d.band),
    ...(place ? { place: pick(place) } : {}), ...(gone ? { gone: pick(gone) } : {}), ...(account ? { account: pick(account) } : {}), ...(dayUsd ? { dayUsd: pick(dayUsd) } : {}), ...(lifeId ? { lifeId: pick(lifeId) } : {}), ...(lifeDay ? { lifeDay: pick(lifeDay) } : {}), ...(newer ? { newer: pick(newer) } : {}), ...(when ? { when: pick(when) } : {}), ...(foundAt ? { foundAt: pick(foundAt) } : {}), ...(life ? { life: (k: number) => life(at[k]!) } : {}) };
}

/** The first index of `arr` (its first `n` values, ascending) at or after `value`. */
export const lowerBound = lowerTime;

/** The plot a set of dots is placed on: its time and price span and its size in CSS pixels. */
export interface PlotMap { t0: number; t1: number; p0: number; p1: number; pw: number; ph: number }

/**
 * The size scale, the approved mock's and its legend's: a dot's radius in CSS px on a square-root scale of its value (its area in proportion
 * to dollars) from a floor of 3 px, so the many small positions stay visible as a soft cloud round the candles, to 20 px at $5M and up. Fixed:
 * never rescaled to what is in view, where one whale would shrink everything else to the floor.
 */
export const R_FLOOR = 3;
export const R_SPAN = 17;
export const R_FULL_USD = 5_000_000;
export const R_MAX = R_FLOOR + R_SPAN;
export const dotRadius = (usd: number): number => R_FLOOR + R_SPAN * Math.sqrt((usd > 0 ? Math.min(usd, R_FULL_USD) : 0) / R_FULL_USD);
/** The values the map's legend shows its sizes by (the mock's). */
export const SIZE_KEY: readonly number[] = [2_000, 200_000, 1_000_000];

/**
 * Dots as drawn, the largest first (the graphics card lays each dot over those before it, as the mock's canvas does, so the small stay on top):
 * each one position or, merged for speed alone, the positions of one side and one size step that fall on one pixel, open or closed (`count` of them, which
 * deepens the dot as that many would). A size is one position's value, so merging never adds values up into a larger dot.
 */
export interface Placed { n: number; x: Float32Array; y: Float32Array; r: Float32Array; side: Int8Array; count: Uint32Array; /** 1: closed since, drawn fainter and behind the rest. */ gone: Uint8Array }
/** Above this many dots in view (a week of +PnL ones and more), those that coincide are merged: one pixel, one side, one step of size. */
export const MERGE_ABOVE = 10_000;
/** The size steps: a pixel of radius each, from the floor (0) to the full size (`R_SPAN`). */
const stepOf = (r: number): number => Math.min(R_SPAN, Math.max(0, Math.floor(r - R_FLOOR)));

/**
 * The dots of `sets` a plot draws: those of `group` whose time lies inside the plot widened by `margin` pixels each side (found by binary
 * search in each set's time order, so a long history costs only what is in view) and, within `from` to `to` when given (a block), whose price
 * lies inside the plot widened the same way, of one `side` alone when given and `only` those asked for (a day's dots and a dot's place in them); each at its place and size (`dotRadius`). Past `mergeAbove` of them, those of one side and size
 * step on one pixel are merged (at their mean place, the step's largest size, and their count), found with a table of the dots' keys.
 * `live`: the span of the sets read from the trades themselves, in place of `from` and `to`. The positions closed since come first, behind the others.
 * Counted dots whose circles stand at other moments (`when`) are placed there, and are of `from` to `to` by either moment: a box holds circles, a block counts checks.
 * `counted`: what a block counted, so one read from the trades is of `from` to `to` by the check it is counted by (`foundAt`), and drawn at its own moment.
 */
export function placeDots(sets: readonly PositionsDots[], m: PlotMap, o: { margin: number; group: LitGroup; from?: number; to?: number; side?: 1 | -1; only?: (dots: PositionsDots, i: number) => boolean; mergeAbove?: number; live?: { from: number; to: number }; counted?: boolean }): Placed {
  const spanT = m.t1 - m.t0, spanP = m.p1 - m.p0;
  if (!(spanT > 0) || !(spanP > 0) || !(m.pw > 0) || !(m.ph > 0)) return placed(0);
  const margin = Math.max(0, o.margin);
  const tFrom = m.t0 - margin / m.pw * spanT, tTo = m.t1 + margin / m.pw * spanT, from = o.from ?? -Infinity, to = o.to ?? Infinity;
  let room = 0;
  const spans = sets.map(d => {
    if (d.when || (o.counted && d.foundAt)) { room += d.n; return [0, d.n] as const; }
    const own = d.live && o.live ? o.live : o, lo = lowerBound(d.t, d.n, Math.max(tFrom, own.from ?? -Infinity)), hi = Math.max(lo, lowerBound(d.t, d.n, Math.min(tTo, own.to ?? Infinity)));
    room += hi - lo;
    return [lo, hi] as const;
  });
  const out = placed(room), { x, y, r, side, count, gone } = out;
  let n = 0;
  sets.forEach((d, s) => {
    const found = o.counted ? d.foundAt : undefined;
    for (let i = spans[s]![0], end = spans[s]![1]; i < end; i++) {
      if (!dotShown(d, i, o.group) || (o.side !== undefined && d.side[i]! > 0 !== o.side > 0) || (o.only && !o.only(d, i))) continue;
      const py = (1 - (placeOf(d, i) - m.p0) / spanP) * m.ph, at = momentOf(d, i);
      if (!(py >= -margin && py <= m.ph + margin)) continue;
      if (d.when && !(at >= tFrom && at < tTo && ((at >= from && at < to) || (d.t[i]! >= from && d.t[i]! < to)))) continue;
      if (found && !(at >= tFrom && at < tTo && found[i]! >= from && found[i]! < to)) continue;
      x[n] = (at - m.t0) / spanT * m.pw; y[n] = py; r[n] = dotRadius(d.usd[i]!); side[n] = d.side[i]! > 0 ? 1 : -1; count[n] = 1; gone[n] = d.gone?.[i] ?? 0;
      n++;
    }
  });
  if (n > (o.mergeAbove ?? MERGE_ABOVE)) {
    // Each dot's key (its pixel, side, size step and whether it closed) in a table twice its size, open addressing; a dot whose key is held joins that dot, the
    // others move down into place. Its sums of places are divided at the end.
    const cols = Math.ceil(m.pw + 2 * margin) + 2, bits = Math.ceil(Math.log2(2 * n + 2)), keys = new Int32Array(1 << bits).fill(-1), at = new Int32Array(1 << bits);
    let kept = 0;
    for (let i = 0; i < n; i++) {
      const key = ((Math.floor(y[i]! + margin) * cols + Math.floor(x[i]! + margin)) * 4 + (side[i]! > 0 ? 0 : 1) + 2 * gone[i]!) * (R_SPAN + 1) + stepOf(r[i]!);
      let h = Math.imul(key, 0x9e3779b1) >>> (32 - bits);
      while (keys[h] !== -1 && keys[h] !== key) h = (h + 1) & ((1 << bits) - 1);
      if (keys[h] === -1) { keys[h] = key; at[h] = kept; x[kept] = x[i]!; y[kept] = y[i]!; r[kept] = r[i]!; side[kept] = side[i]!; gone[kept] = gone[i]!; count[kept] = 1; kept++; continue; }
      const j = at[h]!;
      x[j] += x[i]!; y[j] += y[i]!; count[j]++;
      if (r[i]! > r[j]!) r[j] = r[i]!;
    }
    for (let j = 0; j < kept; j++) if (count[j]! > 1) { x[j] /= count[j]!; y[j] /= count[j]!; }
    n = kept;
  }
  return layered(out, n);
}
/**
 * The first `n` of `d` as they are drawn, one over another: those closed since first, then the rest, each the largest first. The steps counted, then each dot put in its
 * step's place (a counting sort; within a step, the order given is kept).
 */
function layered({ x, y, r, side, count, gone }: Placed, n: number): Placed {
  const rankOf = (i: number): number => (gone[i] ? 0 : R_SPAN + 1) + R_SPAN - stepOf(r[i]!), at = new Uint32Array(2 * (R_SPAN + 1) + 1);
  for (let i = 0; i < n; i++) at[rankOf(i) + 1]!++;
  for (let k = 1; k < at.length; k++) at[k]! += at[k - 1]!;
  const sorted = placed(n);
  for (let i = 0; i < n; i++) {
    const j = at[rankOf(i)]!++;
    sorted.x[j] = x[i]!; sorted.y[j] = y[i]!; sorted.r[j] = r[i]!; sorted.side[j] = side[i]!; sorted.count[j] = count[i]!; sorted.gone[j] = gone[i]!;
  }
  return sorted;
}
/** Dots named one by one, as `placeDots` places them, and one over another as it has them: what the Range panel lights, and the circles of an area whose lines are drawn. */
export function placePicked(items: readonly { dots: PositionsDots; i: number }[], m: PlotMap, margin: number): Placed {
  const spanT = m.t1 - m.t0, spanP = m.p1 - m.p0;
  if (!(spanT > 0) || !(spanP > 0) || !(m.pw > 0) || !(m.ph > 0)) return placed(0);
  const out = placed(items.length);
  let n = 0;
  for (const { dots: d, i } of items) {
    const x = (momentOf(d, i) - m.t0) / spanT * m.pw, y = (1 - (placeOf(d, i) - m.p0) / spanP) * m.ph;
    if (!(x >= -margin && x <= m.pw + margin && y >= -margin && y <= m.ph + margin)) continue;
    out.x[n] = x; out.y[n] = y; out.r[n] = dotRadius(d.usd[i]!); out.side[n] = d.side[i]! > 0 ? 1 : -1; out.count[n] = 1; out.gone[n] = d.gone?.[i] ?? 0; n++;
  }
  return layered(out, n);
}
const placed = (n: number): Placed => ({ n, x: new Float32Array(n), y: new Float32Array(n), r: new Float32Array(n), side: new Int8Array(n), count: new Uint32Array(n), gone: new Uint8Array(n) });

/** The dots of one block as a histogram of entry prices: `bins` rows from `lo` to `hi`, the longs' and the shorts' counts in each. */
export interface Histogram { lo: number; hi: number; longs: number[]; shorts: number[]; max: number; n: number }
/**
 * The entry prices of `group`'s dots opened within [from, to): the range from the 2nd to the 98th percentile (a stray entry far off does not
 * squeeze the rest into one row), padded a little, in `bins` rows; null without a dot.
 */
export function entryHistogram(sets: readonly PositionsDots[], group: PositionsGroup, from: number, to: number, bins = 13): Histogram | null {
  const prices: number[] = [], sides: number[] = [];
  for (const d of sets) for (let i = lowerBound(d.t, d.n, from); i < d.n && d.t[i]! < to; i++) if (dotShown(d, i, group)) { prices.push(d.price[i]!); sides.push(d.side[i]!); }
  if (!prices.length) return null;
  const sorted = [...prices].sort((a, b) => a - b);
  const q = (f: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))]!;
  let lo = q(0.02), hi = q(0.98);
  const pad = Math.max((hi - lo) * 0.06, (lo + hi) / 2 * 0.0003);
  lo -= pad; hi += pad;
  const longs = new Array<number>(bins).fill(0), shorts = new Array<number>(bins).fill(0), step = (hi - lo) / bins;
  prices.forEach((p, i) => {
    const b = Math.floor((p - lo) / step);
    if (b < 0 || b >= bins) return;
    (sides[i]! > 0 ? longs : shorts)[b]!++;
  });
  return { lo, hi, longs, shorts, max: Math.max(1, ...longs, ...shorts), n: prices.length };
}

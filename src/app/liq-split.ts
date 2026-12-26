/**
 * The liquidation column split in two (Plus, 2026-11-19; `LiqSplit` in liq-url.ts, the pair of views in liq-view.ts `splitPair`): where the
 * two sub-columns go, when there is room for them, their scales, and the stripe's lanes and captions (`stripePlan`). Pure, so the painters
 * (panes/heat-pane.ts, panes/liq-pane.ts) only call what the tests hold.
 */
import { LANE_MIN_W, type Lane } from './liq-levels.ts';
import { localStrengths, stepStrength } from './liq-math.ts';
import { curveOf, groupName, kindName, narrowView, pairApart, sharedScale, type LiqPair, type LiqView } from './liq-view.ts';
import { shortKindName, takesOf } from './liq-words.ts';
import type { LiqGroup } from './liq-url.ts';
import { BALANCED_RATIO, ratioText } from './mirror.ts';
import { wrapText } from './text-fit.ts';

/**
 * A sub-column's width on the map, and the split column's (two of them, the divider inside). The column is 128 px unsplit; two readable
 * sub-columns need about 90 px each, and at 100 a sub-column holds "Max bar 123.4 BTC" on one line in English.
 */
export const SPLIT_SUB_W = 100;
export const SPLIT_COLUMN_W = 2 * SPLIT_SUB_W;
/** A split column's width: a sub-column a column (three for Everyone | +PnL | −PnL, 300 px). */
export const splitWidth = (p: Pick<LiqPair, 'cols'>): number => p.cols.length * SPLIT_SUB_W;

/**
 * Whether a map pane has room for the split column: the plot it leaves with the unsplit column (`plot`, `columnW` that column's width) keeps
 * at least `floor` once the column widens to `SPLIT_COLUMN_W`. The floor is the plot a desktop keeps before its side columns fold
 * (`MAP_PLOT_FLOOR`): a split that fits never folds one, and one that does not fit draws the column unsplit, with a note.
 */
export function splitFits(plot: number, columnW: number, floor: number, W = SPLIT_COLUMN_W): boolean {
  return Number.isFinite(plot) && plot - (W - columnW) >= floor;
}

/** A sub-column: its left edge and width. */
export interface Sub { x0: number; w: number }
/** Which sub-column of a split column [x0, x0 + W) the pointer's `x` is on: 0 the left, 1 the right (from the divider on). */
export const subAt = (x: number, x0: number, W: number): 0 | 1 => x >= subColumns(x0, W)[1].x0 ? 1 : 0;
/** The two sub-columns of a column [x0, x0 + W): the left half and the right half (the right one's first pixel is the divider). */
export function subColumns(x0: number, W: number): [Sub, Sub] {
  const half = Math.floor(W / 2);
  return [{ x0, w: half }, { x0: x0 + half, w: W - half }];
}
/** `n` sub-columns of a column [x0, x0 + W), equal but the last, which takes what is left (each one's first pixel after the first is a divider). */
export function subColumnsOf(x0: number, W: number, n: number): Sub[] {
  if (n === 2) return subColumns(x0, W);
  const w = Math.floor(W / n);
  return Array.from({ length: n }, (_, i) => ({ x0: x0 + i * w, w: i === n - 1 ? W - i * w : w }));
}
/** Which of `n` sub-columns of a column [x0, x0 + W) the pointer's `x` is on (from each divider on, the column right of it). */
export function subIndexAt(x: number, x0: number, W: number, n: number): number {
  const subs = subColumnsOf(x0, W, n);
  for (let i = n - 1; i > 0; i--) if (x >= subs[i]!.x0) return i;
  return 0;
}

/** What a sub-column's bars and curve are measured against: its largest row, and the most its curve reaches. */
export interface SubScale { maxLevel: number; maxCum: number }
/**
 * The scales the two sub-columns draw on: one shared scale (liquidations beside stops: both are dollars of the same traders, so a bar
 * compares across the divider), or each its own (everyone beside the profitable traders: everyone's are many times larger, and on one scale
 * the profitable traders' would be a few pixels). Never below 1, so nothing divides by zero.
 */
export function splitScales(left: SubScale, right: SubScale, shared: boolean): [SubScale, SubScale] {
  const floor = (s: SubScale): SubScale => ({ maxLevel: Math.max(1, s.maxLevel), maxCum: Math.max(1, s.maxCum) });
  if (!shared) return [floor(left), floor(right)];
  const one = floor({ maxLevel: Math.max(left.maxLevel, right.maxLevel), maxCum: Math.max(left.maxCum, right.maxCum) });
  return [one, one];
}
/** The same for any number of sub-columns (three under Everyone | +PnL | −PnL, on one shared scale). */
export function splitScalesOf(scales: readonly SubScale[], shared: boolean): SubScale[] {
  return scalesOfRuns(scales, shared ? [scales.map((_, i) => i)] : scales.map((_, i) => [i]));
}
/**
 * Which columns of a split share a scale, as runs of column indices (2026-12-03, the Plus column builder): every column one run where they
 * share one (`sharedScale`: the scale chosen, else the split's own rule); else each its own, but under side by side each group's liquidations
 * and stops one run (dollars of the same traders, as Liquidations | Stops are), so the groups are each on their own.
 */
export function scaleRuns(p: Pick<LiqPair, 'split' | 'cols' | 'scale' | 'whole'>): number[][] {
  const all = p.cols.map((_, i) => i);
  if (sharedScale(p)) return [all];
  return pairApart(p) ? all.filter(i => i % 2 === 0).map(i => i + 1 < all.length ? [i, i + 1] : [i]) : all.map(i => [i]);
}
/** The scale each column draws on: the largest of its run's own (`scaleRuns`; a column in no run its own), never below 1. */
export function scalesOfRuns(scales: readonly SubScale[], runs: readonly (readonly number[])[]): SubScale[] {
  const floor = (s: SubScale): SubScale => ({ maxLevel: Math.max(1, s.maxLevel), maxCum: Math.max(1, s.maxCum) });
  const out = scales.map(floor);
  for (const run of runs) {
    const one = floor({ maxLevel: Math.max(0, ...run.map(i => scales[i]?.maxLevel ?? 0)), maxCum: Math.max(0, ...run.map(i => scales[i]?.maxCum ?? 0)) });
    for (const i of run) if (i < out.length) out[i] = one;
  }
  return out;
}

/**
 * The stripe's lanes under a split (`stripePlan`), between the live edge `x0` and the plot's right edge: the take profits' lane by the live
 * edge where they show (three tenths of the stripe), then `n` lanes of levels in the column's order, all as wide as each other (the pixels
 * that do not divide stay free before the first; the last took them until 2026-12-24 and was the widest), 2 px apart, or 4 px from three wide
 * ones on. Every lane given is at least `LANE_MIN_W` wide: on a thin stripe the take profits' lane narrows so the lanes of levels keep that,
 * and goes where it cannot keep it itself (Sol, review 2026-11-19: at 9 and 10 px a lane of 1 px was captioned and answered the pointer,
 * unpainted); with less than that the first lane takes the stripe alone.
 */
export function splitLanes(x0: number, right: number, takes: boolean, n = 2): { takes: Lane | null; lanes: Lane[] } {
  const w = Math.max(0, right - x0), least = n * LANE_MIN_W + 2 * (n - 1);
  if (w < least) return { takes: null, lanes: [{ x0, x1: Math.max(x0, right) }] };
  const tw = takes ? Math.min(w >= 30 ? Math.round(w * 0.3) : Math.floor(w / 3), w - 2 - least) : 0, keep = takes && tw >= LANE_MIN_W;
  const from = keep ? x0 + tw + 2 : x0, gap = n > 2 && right - from >= n * 24 ? 4 : 2, each = Math.floor((right - from - gap * (n - 1)) / n);
  return { takes: keep ? { x0, x1: x0 + tw } : null, lanes: Array.from({ length: n }, (_, i) => { const end = right - (n - 1 - i) * (each + gap); return { x0: end - each, x1: end }; }) };
}

/** The least width (px) of a lane among three or more groups', and of one of a group's two under side by side: with less, fewer lanes are drawn. */
export const GROUP_LANE_W = 10;
export const PAIR_LANE_W = 40;
/** The same for groups on a compact map (a phone's stripe is about 24 px wide by default): all three show, each thin (2026-12-22). */
export const COMPACT_LANE_W = 4;
/**
 * The share of a map `plotW` px wide that a recentre leaves right of the live edge: 8 %, or the room `lanes` lanes of levels need to be read
 * (44 px each), a quarter at most. On a compact map 28 px a lane and the 4 px between them even past that quarter, up to a third: from there on
 * a faint row keeps its colour and an upright name stands clear of its neighbours (Karl, 2026-12-23, on a phone: the three groups "are
 * extremely useful"). At 390 px that is three lanes of 28 px, where the quarter left them 24.
 */
export function liveShare(lanes: number, plotW: number, compact: boolean): number {
  if (lanes < 2 || !(plotW > 0)) return 0.08;
  const usual = Math.max(0.08, Math.min(0.25, lanes * 44 / plotW));
  return compact ? Math.max(usual, Math.min(1 / 3, (lanes * 28 + (lanes - 1) * 4) / plotW)) : usual;
}
/**
 * The views a split's lanes draw on a stripe `width` px wide, left to right (2026-12-07; Karl: all three groups chosen drew three profiles
 * and one lane). Liquidations beside stops: the two, whatever the width. A split of traders: a lane a group, as the column's; under side by
 * side each group's liquidations and stops a lane each where every one has `PAIR_LANE_W`, else the groups added up. Two groups have their
 * lanes whatever the width; all three where each has `GROUP_LANE_W`, else the two parts everyone is made of, else everyone's alone. No width
 * (the live edge off the map): everyone's alone. A compact map's groups need `least` px a lane (`COMPACT_LANE_W`).
 */
export function laneViews(pair: LiqPair, width: number, least: number = GROUP_LANE_W): LiqView[] {
  if (pair.split === 'kinds') return pair.cols;
  const fits = (n: number, each: number): boolean => width >= n * each + 2 * (n - 1), cols = (pair.whole ?? pair).cols;
  if (!(width > 0)) return [narrowView(pair)];
  if (pair.whole && fits(pair.cols.length, PAIR_LANE_W)) return pair.cols;
  if (cols.length === 2 || fits(cols.length, least)) return cols;
  const parts = cols.filter(v => v.group !== 'all');
  return fits(parts.length, least) ? parts : [narrowView(pair)];
}

/** One lane of levels: what it draws (null: the source's own one series), its caption ('' for none) and the group its reading names, or null. */
export interface StripeLane { view: LiqView | null; caption: string; whose: string | null }
/**
 * What the stripe draws for a split (`pair`, null for none) on a stripe `width` px wide: its lanes of levels
 * (`laneViews`), each with its caption and the group its reading names, and the take profits' caption.
 * - Liquidations beside stops: two lanes wherever the split is chosen (liquidations, then stops, of the chosen traders), captioned by kind
 *   and, where they are not everyone's, whose; the stops' lane is captioned once it draws, and only beside a drawn left lane.
 * - A split of traders (owner, 2026-11-19: one lane there read as a bug): each group's chosen kinds from its own files, captioned by what it
 *   adds up and whose ("Liq + stops · +PnL"), by the group alone among three, by group and kind under side by side; each reading names its
 *   group. As the sub-columns do, each stands on its own: a lane draws when its set is ready though another's is not (`standalone`).
 * - Without room for lanes: everyone's in one lane.
 * - No split, lanes chosen apart from the profiles (`alone`, liq-view.ts `laneChoice`): that group's in one lane, captioned, as the column's
 *   button names another's.
 * The take profits are the source's own (`takesGroup`), by the live edge, captioned with whose. No split: one lane, and no captions but the
 * take profits' own.
 */
export interface StripePlan {
  lanes: StripeLane[];
  /** The take profits' caption under a split, or null (no split). */
  takes: string | null;
  /** The group the take profits' reading names, or null. */
  takesWhose: string | null;
  /** Each lane draws on its own set's readiness, though the first has nothing to draw. */
  standalone: boolean;
}
export function stripePlan(pair: LiqPair | null, width: number, o: { alone?: LiqView | null; takesGroup?: LiqGroup; least?: number | undefined } = {}): StripePlan {
  const caption = (v: LiqView): string => `${kindName(curveOf(v))} · ${groupName(v.group)}`;
  if (!pair) {
    if (!o.alone) return { lanes: [{ view: null, caption: '', whose: null }], takes: null, takesWhose: null, standalone: false };
    const group = o.takesGroup ?? o.alone.group;
    return { lanes: [{ view: o.alone, caption: caption(o.alone), whose: groupName(o.alone.group) }], takes: takesOf(group), takesWhose: groupName(group), standalone: true };
  }
  if (pair.split === 'kinds') {
    const whose = (words: string): string => pair.left.group !== 'all' || (o.takesGroup && o.takesGroup !== 'all') ? `${words} · ${groupName(pair.left.group)}` : words;
    return { lanes: [{ view: pair.left, caption: whose(kindName('liq')), whose: null }, { view: pair.right, caption: whose(kindName('stops')), whose: null }], takes: takesOf(o.takesGroup ?? pair.left.group),
      takesWhose: null, standalone: false };
  }
  // A split of traders: the take profits' lane is the source's own, everyone's (its one series, `narrowView`), whatever groups stand beside it.
  const views = laneViews(pair, width, o.least), group = o.takesGroup ?? 'all', takes = takesOf(group);
  if (views.length === 1) return { lanes: [{ view: views[0]!, caption: caption(views[0]!), whose: null }], takes, takesWhose: null, standalone: false };
  const captions = pair.whole && views === pair.cols ? views.map(v => `${groupName(v.group)} · ${shortKindName(curveOf(v))}`) : views.length > 2 || (pair.whole ?? pair).cols.length > 2 ? views.map(v => groupName(v.group)) : views.map(caption);
  return { lanes: views.map((view, i) => ({ view, caption: captions[i]!, whose: groupName(view.group) })), takes, takesWhose: groupName(group), standalone: true };
}

/** A rectangle on the plot (px): from `x0` to `x1` across and from `y0` to `y1` down, the far edges outside it. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** One of the map's corner buttons as the pane lays it out (`offsetLeft` and the rest, in the pane), and whether it is hidden. */
export interface CornerEl { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number; hidden: boolean }
/**
 * The map's corner buttons as one rectangle on the plot (`left` px of columns stand left of it): the union of those shown (no width is not
 * shown), null where none is. The map passes the desktop's row (`.map-tools`) and a phone's Draw key (`.map-draw-phone`), whichever it
 * shows: the compact bar takes the row off the map and leaves the key, so measuring the row alone left a phone's captions under the key
 * (2026-11-19: at 844 x 207 the key covered the Stops caption and the end of the Liquidations one).
 */
export function cornerSpan(els: readonly (CornerEl | null)[], left: number): Rect | null {
  let span: Rect | null = null;
  for (const el of els) {
    if (!el || el.hidden || !(el.offsetWidth > 0)) continue;
    const r = { x0: el.offsetLeft - left, y0: el.offsetTop, x1: el.offsetLeft - left + el.offsetWidth, y1: el.offsetTop + el.offsetHeight };
    span = span ? { x0: Math.min(span.x0, r.x0), y0: Math.min(span.y0, r.y0), x1: Math.max(span.x1, r.x1), y1: Math.max(span.y1, r.y1) } : r;
  }
  return span;
}

/**
 * What the stripe's caption plates keep clear of, each widened by the room it keeps: the corner buttons (`corner`, 4 px round them), the
 * legend and the room under it for the note (`legend`, its right edge and foot: 8 px beside it, 36 px under it; the "depth recorded from"
 * note is the legend's last row since 2026-11-26, so where the recording begins no longer moves a plate), the volume strip's names (`names`,
 * 2 px round them: the plates are painted after the strip, so one over a name hid it, Sol, review 2026-11-20) and the note under the legend
 * (`note`, 3 px under its last line), in that order (the old rows check the last one again, `captionRows`).
 */
export function captionKeepOut(o: { corner: Rect | null; legend: { right: number; bottom: number }; note: { x0: number; x1: number; top: number; bottom: number } | null; names?: readonly Rect[] }): Rect[] {
  const out: Rect[] = [];
  if (o.corner) out.push({ x0: o.corner.x0 - 4, y0: -Infinity, x1: o.corner.x1 + 4, y1: o.corner.y1 + 4 });
  out.push({ x0: -Infinity, y0: -Infinity, x1: o.legend.right + 8, y1: o.legend.bottom + 36 });
  for (const n of o.names ?? []) out.push({ x0: n.x0 - 2, y0: n.y0 - 2, x1: n.x1 + 2, y1: n.y1 + 2 });
  if (o.note) out.push({ x0: o.note.x0 - 4, y0: o.note.top, x1: o.note.x1 + 4, y1: o.note.bottom + 3 });
  return out;
}

/**
 * The rows the stripe's caption plates stood in until 2026-11-19 (each `w` wide at `x`, `h` tall): each plate's highest start, each keep-out
 * checked once in order; rows from the highest of them, a row lower for a plate that overlaps one before it; the last keep-out (the note
 * under the legend) checked again. A plate the legend sent down still held its row at the top, so the plates after it could start lower than
 * they had to, and a plate pushed under one keep-out was never checked against the ones before.
 */
export function captionRows(items: readonly { x: number; w: number }[], keepOut: readonly Rect[], top: number, h: number, gap = 2): number[] {
  if (!items.length) return [];
  const over = (r: Rect, x: number, w: number, y: number): boolean => x < r.x1 && x + w > r.x0 && y < r.y1 && y + h > r.y0;
  const last = keepOut[keepOut.length - 1], clear = (x: number, w: number, y: number): number => last && over(last, x, w, y) ? last.y1 : y;
  const floor = items.map(({ x, w }) => keepOut.reduce((y, r) => over(r, x, w, y) ? Math.max(y, r.y1) : y, top));
  const first = Math.min(...floor), rows: { x0: number; x1: number; y: number }[] = [];
  // A row each from the highest start, a row lower while a plate overlaps one placed in that row.
  const stacked = items.map(({ x, w }) => {
    let y = first;
    while (rows.some(r => r.y === y && x < r.x1 + gap && x + w > r.x0 - gap)) y += h + gap;
    rows.push({ x0: x, x1: x + w, y });
    return y;
  });
  const ys: number[] = [];
  items.forEach(({ x, w }, i) => {
    let y = clear(x, w, Math.max(floor[i]!, stacked[i]!));
    while (items.slice(0, i).some((o, j) => Math.abs(ys[j]! - y) < h && x < o.x + o.w + gap && x + w > o.x - gap)) y = clear(x, w, y + h + gap);
    ys.push(y);
  });
  return ys;
}

/**
 * Where the stripe's caption plates stand on a phone or a narrow plot (each `w` wide, `h` tall; Karl, 2026-11-29: the labels "swing around
 * very awkwardly"). Fixed to the plot's right edge (`right`), never to the lanes: a lane starts at the live edge, which moves with every pan,
 * and plates that followed it slid across the map and jumped between rows as they came to overlap and stopped. In the order given (the lanes'
 * order, left to right), right-aligned, a row more where a row is full, an item marked `row` starting a row of its own (the out-of-date
 * line under the titles); each row at the highest place clear of every keep-out it lies over and of the row above it. An item with no room
 * above the plot's `bottom` is left out (null), and so is every one after it.
 */
export function pinnedCaptions(items: readonly { w: number; row?: boolean }[], keepOut: readonly Rect[], top: number, h: number, right: number, bottom = Infinity, gap = 4): ({ x: number; y: number } | null)[] {
  const rows: number[][] = [];
  let open: number[] = [], width = 0;
  items.forEach(({ w, row }, i) => {
    const need = open.length ? width + gap + w : w;
    if (open.length && (row || need > right - 2)) { rows.push(open); open = [i]; width = w; } else { open.push(i); width = need; }
  });
  if (open.length) rows.push(open);
  const out: ({ x: number; y: number } | null)[] = items.map(() => null);
  let y = top;
  for (const members of rows) {
    const xs: number[] = [];
    let x = right;
    for (let k = members.length - 1; k >= 0; k--) { x -= items[members[k]!]!.w; xs[k] = Math.max(2, x); x -= gap; }
    const x0 = xs[0]!;
    // Past the foot of whatever the row lies over, checked against all of them again after every move (at most one move per keep-out).
    for (let moves = 0; moves <= keepOut.length; moves++) {
      let next = y;
      for (const r of keepOut) if (x0 < r.x1 && right > r.x0 && y < r.y1 && y + h > r.y0) next = Math.max(next, r.y1);
      if (next === y) break;
      y = next;
    }
    if (y + h > bottom) break;
    members.forEach((i, k) => { out[i] = { x: xs[k]!, y }; });
    y += h + 2;
  }
  return out;
}

/**
 * Three lanes of levels or more whose plates are wider than their lanes (Karl, 2026-12-12: six columns, Everyone, +PnL and −PnL with liquidations
 * beside stops each, and the six names stood in one row beside the lanes, none over its own). Every name then stands over its own lane:
 * - `rows`: the group's name once over its lanes, a bracket under it, and the kind over each lane (Liq, Stops, TP); where each group has one
 *   lane, the group's name alone;
 * - `upright`: where a row's words are wider than what they stand over, a plate turned a quarter in each lane, read from bottom to top, with the
 *   whole name (from top to bottom, its characters standing, in Chinese, Japanese and Korean: vertical-text.ts);
 * - `row`: lanes thinner than such a plate, one row at the plot's edge in the lanes' order (`pinnedCaptions`).
 * A phone's names are always `upright` (Karl, 2026-12-22), one lane or many, but where the plot is too low for them (held sideways).
 * `own` is everything else, as it always was: two lanes, or plates that fit inside their lanes (`captionPlace`, `placeCaptions`).
 */
export type NamesStep = 'own' | 'rows' | 'upright' | 'row';
/** A lane's name: the group and what its plates need (px, padding and sample included): the whole name's in one (`need`), upright (`tall`), the group's, the kind's. */
export interface LaneName { lane: Lane; group: string; dashed: boolean; old: boolean; need: number; tall: number; groupW: number; kindW: number }
/** The steps from the most room to the least. */
const NAME_STEPS: readonly NamesStep[] = ['own', 'rows', 'upright', 'row'];
/** The thinnest upright plate: a line of the names' 12 px words. */
export const UPRIGHT_MIN_W = 15;
/** The room between a group's row and its kinds', where the bracket stands; the least of a level plate worth its words, and of an upright one (px). */
const BRACKET_GAP = 6, NAME_LEAST = 26, UPRIGHT_LEAST = 40;
/** Lanes next to each other that share a group, as [first, last]. */
const groupRuns = (items: readonly LaneName[]): [number, number][] => {
  const runs: [number, number][] = [];
  items.forEach((item, i) => { const last = runs[runs.length - 1]; if (last && items[last[1]]!.group === item.group) last[1] = i; else runs.push([i, i]); });
  return runs;
};
/** Whether a group has two lanes of levels or more: then its name is a row of its own over their kinds. */
const namesInTwo = (items: readonly LaneName[]): boolean => groupRuns(items).some(([a, b]) => items.slice(a, b + 1).filter(item => !item.dashed).length > 1);
/**
 * How the lanes are named (`NamesStep`), from their widths alone, never from what lies over what at the moment, so a pan does not change it but
 * where the lanes come to be too narrow for it. `was` is the step drawn last for the same names (null: none): it is left as soon as it no longer
 * fits, and one with more room is taken again only once there is some to spare, so a width at the edge does not flip back and forth.
 */
export function laneNamesStep(items: readonly LaneName[], was: NamesStep | null = null): NamesStep {
  const wide = ({ lane }: LaneName): number => lane.x1 - lane.x0, spare = (step: NamesStep, px: number): number => was !== null && NAME_STEPS.indexOf(was) > NAME_STEPS.indexOf(step) ? px : 0;
  if (items.filter(item => !item.dashed).length < 3 || items.every(item => item.need + spare('own', 4) <= wide(item))) return 'own';
  const two = namesInTwo(items), room = spare('rows', 8) + 2;
  if (items.every(item => (two || item.dashed ? item.kindW : item.groupW) + room <= wide(item))
    && (!two || groupRuns(items).every(([a, b]) => items[a]!.groupW + room <= items[b]!.lane.x1 - items[a]!.lane.x0))) return 'rows';
  return items.every(item => wide(item) >= UPRIGHT_MIN_W + spare('upright', 2)) ? 'upright' : 'row';
}
/** Where a phone's upright names stand across: each over the middle of what shows of its lane, moved left only as far as the plot's edge and the next name ask. */
export function packUpright(items: readonly { lane: Lane }[], right: number, h: number): { x0: number; x1: number }[] {
  const spots = items.map(({ lane }) => {
    const x0 = Math.max(0, lane.x0), x1 = Math.min(right, lane.x1), w = Math.max(UPRIGHT_MIN_W, Math.min(h, Math.floor(x1 - x0) - 1)), x = Math.round((x0 + x1 - w) / 2);
    return { x0: x, x1: x + w };
  });
  let edge = right;
  for (let i = spots.length - 1; i >= 0; i--) {
    const s = spots[i]!, over = Math.max(0, s.x1 - edge);
    s.x0 -= over; s.x1 -= over; edge = s.x0 - 1;
  }
  return spots;
}
/** A plate over the lanes: which lane's it is (the first of its group's), what it says, where it stands; an upright one is `h` tall and read from its foot. */
export interface NamePlate { item: number; says: 'group' | 'kind' | 'whole' | 'old'; x: number; y: number; w: number; h: number }
/**
 * Where the names stand under `rows` and `upright` (`laneNamesStep`): each in the middle of the lane or lanes it names, of the part left of the
 * plot's edge (`right`), and never wider than that; a lane with too little there has none. All of them start at one height: the highest from `top`
 * down where the whole of them is clear of `keepOut` (`wasY`, the height drawn last, is kept while it still holds with a little to spare), so they
 * move with the lanes and never from one row to another by themselves. While a hand moves the map (`held`) they keep that height whatever they come
 * over, as the corner tools and the legend keep their places, and go where they belong once it lets go. Upright names with no place for the whole of
 * them anywhere on the plot are cut to the room under `top`, and left out where that is too little to read.
 * Lanes out of date (`old`) say so under their names, `oldW` px of words: once under a group's where all of its lanes are, else each in its lane.
 * `packed` (a phone, whose lanes are often thinner than a line of words): an upright plate its lane cannot hold is as wide as a line of words and
 * stands as near its lane as its neighbours and the plot's edge let it (`packUpright`), so every lane keeps its name, in the lanes' order.
 */
export function laneNames(step: 'rows' | 'upright', items: readonly LaneName[], o: { keepOut: readonly Rect[]; top: number; right: number; bottom: number; h: number; oldW: number; wasY?: number | null; held?: boolean; packed?: boolean }):
  { y: number; plates: NamePlate[]; brackets: { x0: number; x1: number; y: number }[] } {
  const { h, right, oldW } = o, plates: NamePlate[] = [], brackets: { x0: number; x1: number; y: number }[] = [];
  if (!items.length) return { y: o.top, plates, brackets };
  const two = step === 'rows' && namesInTwo(items), old = items.some(item => item.old);
  const whole = step === 'upright' ? Math.max(...items.map(item => item.tall + (item.old ? oldW + 2 : 0))) : h + (two ? h + BRACKET_GAP : 0) + (old ? h + 2 : 0);
  // The block of names, from its first lane to its last: the highest place with the room it needs, and how far down it is free from there.
  const spots = o.packed && step === 'upright' ? packUpright(items, right, h) : null;
  const x0 = Math.min(items[0]!.lane.x0, spots?.[0]?.x0 ?? Infinity), under = (a: number): Rect[] => o.keepOut.filter(r => a < r.x1 && right > r.x0), from = (a: number, need = whole): number => {
    const over = under(a);
    let y = o.top;
    for (let moves = 0; moves <= over.length; moves++) {
      const hit = over.filter(r => r.y0 < y + need && r.y1 > y);
      if (!hit.length) break;
      y = Math.max(...hit.map(r => r.y1));
    }
    return step === 'upright' && need > UPRIGHT_LEAST && y + need > o.bottom ? from(a, UPRIGHT_LEAST) : y;
  };
  const was = o.wasY ?? null, y = was !== null && (o.held || was === from(x0 - 12)) ? was : from(x0);
  const foot = o.held ? o.bottom : Math.min(o.bottom, ...under(x0).filter(r => r.y0 >= y + Math.min(whole, UPRIGHT_LEAST)).map(r => r.y0));
  // A plate in the middle of what shows of [a, b): `w` px wide or what there is, none under `least`, none past the next thing down.
  const put = (item: number, says: NamePlate['says'], a: number, b: number, w: number, least: number, top: number, tall: number): void => {
    const x0 = Math.max(a, 0), x1 = Math.min(b, right), wide = Math.min(w, x1 - x0);
    if (wide >= least && top + tall <= foot) plates.push({ item, says, x: Math.round((x0 + x1 - wide) / 2), y: top, w: wide, h: tall });
  };
  if (step === 'upright') {
    const room = foot - y;
    items.forEach(({ lane: own, tall, old }, i) => {
      const lane = spots ? spots[i]! : own;
      const name = Math.min(tall, old ? Math.max(UPRIGHT_LEAST, room - oldW - 2) : room);
      if (name < Math.min(tall, UPRIGHT_LEAST)) return;
      put(i, 'whole', lane.x0, lane.x1, h, UPRIGHT_MIN_W, y, name);
      if (old && room - name - 2 >= Math.min(oldW, UPRIGHT_LEAST)) put(i, 'old', lane.x0, lane.x1, h, UPRIGHT_MIN_W, y + name + 2, Math.min(oldW, room - name - 2));
    });
    return { y, plates, brackets };
  }
  const level = (item: number, says: NamePlate['says'], a: number, b: number, w: number, top: number): void => put(item, says, a + 1, b - 1, w, Math.min(w, NAME_LEAST), top, h);
  const kinds = y + (two ? h + BRACKET_GAP : 0), below = kinds + h + 2;
  for (const [a, b] of groupRuns(items)) {
    const x0 = items[a]!.lane.x0, x1 = items[b]!.lane.x1, all = two && items.slice(a, b + 1).every(item => item.old);
    if (two) {
      level(a, 'group', x0, x1, items[a]!.groupW, y);
      if (b > a && Math.min(x1, right) - x0 > 8) brackets.push({ x0: Math.max(0, x0) + 1, x1: Math.min(x1, right) - 1, y: y + h + 2 });
    }
    for (let i = a; i <= b; i++) {
      const { lane, dashed, groupW, kindW } = items[i]!, named = two || dashed;
      level(i, named ? 'kind' : 'group', lane.x0, lane.x1, named ? kindW : groupW, kinds);
      if (items[i]!.old && !all) level(i, 'old', lane.x0, lane.x1, oldW, below);
    }
    if (all) level(a, 'old', x0, x1, oldW, below);
  }
  return { y, plates, brackets };
}
/**
 * Where the stripe's caption plates stand (each `w` wide at `x`, `h` tall, the plot `bottom` px tall), in the order given. Where the rows
 * they always stood in (`captionRows`) are clean, those: no plate over a keep-out (`captionKeepOut`) or over another, none past the plot's
 * foot, so a desktop map's captions stay where they were. Else each at the highest place where it lies over no keep-out and no plate placed
 * before it (`gap` px apart), moved down past whatever it lies over and checked against all of them again after every move, so one pushed
 * under the corner buttons never lands in a note. On a phone held sideways (a 138 px plot) the rows put the Liquidations plate over a note
 * under the legend (the "depth recorded from" note, which stood there until 2026-11-26), below a plate the legend had sent down; placed this
 * way it stands under the Draw key, where it is free.
 * A plate whose highest free place ends past the plot's foot has no room (the time axis paints over the foot; Sol, review 2026-11-20): then
 * they are placed again in the order of `rank` (lowest first, the split's lanes before the take profits'), and a plate that still has no room
 * is left out (null): its lane still says what it holds under the pointer.
 */
export function placeCaptions(items: readonly { x: number; w: number; rank?: number }[], keepOut: readonly Rect[], top: number, h: number, bottom = Infinity, gap = 2): (number | null)[] {
  const over = (r: Rect, x: number, w: number, y: number): boolean => x < r.x1 && x + w > r.x0 && y < r.y1 && y + h > r.y0;
  const rows = captionRows(items, keepOut, top, h, gap);
  const clean = rows.every((y, i) => {
    const { x, w } = items[i]!;
    return y + h <= bottom && !keepOut.some(r => over(r, x, w, y)) && rows.slice(0, i).every((v, j) => !over({ x0: items[j]!.x - gap, x1: items[j]!.x + items[j]!.w + gap, y0: v - gap, y1: v + h + gap }, x, w, y));
  });
  if (clean) return rows;
  const place = (order: readonly number[]): (number | null)[] => {
    const ys: (number | null)[] = items.map(() => null), placed: Rect[] = [];
    for (const i of order) {
      const { x, w } = items[i]!;
      let y = top;
      // Each move takes the plate past the foot of something it lay over, and nothing is passed twice: at most one move per obstacle.
      for (let moves = 0; moves <= keepOut.length + placed.length; moves++) {
        let next = y;
        for (const r of keepOut) if (over(r, x, w, y)) next = Math.max(next, r.y1);
        for (const r of placed) if (over(r, x, w, y)) next = Math.max(next, r.y1);
        if (next === y) break;
        y = next;
      }
      if (y + h > bottom) continue;
      placed.push({ x0: x - gap, x1: x + w + gap, y0: y - gap, y1: y + h + gap });
      ys[i] = y;
    }
    return ys;
  };
  const given = items.map((_, i) => i), first = place(given);
  if (first.every(y => y !== null)) return first;
  return place([...given].sort((a, b) => (items[a]!.rank ?? 0) - (items[b]!.rank ?? 0) || a - b));
}

/**
 * Whether the phone's Liq tab has room to split its ladder: two halves of at least `LADDER_SUB_MIN` px beside the price axis (a half holds a
 * milestone's "−2.5 % $123.4M" and the largest level's label).
 */
export const LADDER_SUB_MIN = 120;
export const ladderSplitFits = (plotW: number): boolean => plotW >= 2 * LADDER_SUB_MIN + 8;

/**
 * The liquidation column's width (px): none where it is not shown, nor on a compact map, whose lanes show the levels (Karl, 2026-12-23: the
 * strips a phone had of it said them again); the split column where a split is drawn and the plot the unsplit column leaves (`plotUnsplit`,
 * with `column` px for it) keeps `floor` once the column widens (`splitFits`: a split never folds a side column), else the column. One rule
 * for the frame's own width (heat-pane's `liqColumnW`) and for the layout's question about a width it could give the map (`gutterAt`), so the
 * two never disagree.
 */
export function liqColumnWidth(o: { shown: boolean; compact: boolean; column: number; split: boolean | number | readonly number[]; plotUnsplit: number; floor: number }): number {
  if (!o.shown || o.compact) return 0;
  // `split`: the split column's width (`splitWidth`: 300 px for three columns), true for two, none, or the widths it can draw at, widest
  // first (under side by side every column, then the groups added up: 2026-12-03), the first that fits.
  const widths: readonly number[] = typeof o.split === 'object' ? o.split : [o.split === true ? SPLIT_COLUMN_W : o.split || 0];
  return widths.find(W => W > 0 && splitFits(o.plotUnsplit, o.column, o.floor, W)) ?? o.column;
}

/**
 * Each sub-column's own largest row and the most its curve reaches (`left`, `right`: its profile's; null for a sub-column with nothing to
 * draw); the first is said under it (Max bar). The take profits never count for it: they are a dashed curve on a scale of their own since
 * 2026-11-30, where as bars beside the levels their largest row could set the longest bar.
 * On a shared scale (`splitScales`) the bars are measured against the larger of the two, but each column still says its own, so a thin
 * column reads as small beside the other, not as a column measured against itself (owner, 2026-11-21: under one LEVEL MAX and CUM MAX
 * printed below "Liquidations", the stops' thin bars looked scaled to the liquidations' figures).
 */
export function ownScales(left: SubScale | null, right: SubScale | null): [SubScale | null, SubScale | null] {
  return [left ? { maxLevel: left.maxLevel, maxCum: left.maxCum } : null, right ? { maxLevel: right.maxLevel, maxCum: right.maxCum } : null];
}
/** The same for any number of sub-columns. */
export function ownScalesOf(profs: readonly (SubScale | null)[]): (SubScale | null)[] {
  return profs.map(p => p ? { maxLevel: p.maxLevel, maxCum: p.maxCum } : null);
}

/** One sub-column's heading as `splitHeads` lays it out: its own lines, each a line or two (its name stands on the tools' row, over it). */
export interface SubHead { own: string[] }
/**
 * The heading of a split column, as lines fitted to the room by `measure`, under the names over each sub-column (map-top.ts): each
 * sub-column's own lines (`lines`, null for one with nothing to draw, which says why instead; since 2026-12-13 the take profits weighed
 * against its levels alone, its LEVEL MAX, CUM MAX and TP MAX before), in its own `subRoom`; then, across the column
 * (`wholeRoom`), words only (`across`): where the two share one scale (liquidations beside stops), that they do. No figure goes across: a line
 * at the column's left edge reads as the left sub-column's. A line that does not fit wraps under itself (at most two lines), never cut short:
 * every figure is printed whole. `rows` is how many lines the heading takes.
 */
export function splitHeads(measure: (text: string) => number, o: { lines: readonly [readonly string[] | null, readonly string[] | null]; across: string | null; subRoom: number; wholeRoom: number }):
  { subs: [SubHead, SubHead]; across: string[]; rows: number } {
  const wrap = (text: string, room: number): string[] => wrapText(measure, text, room, 2);
  const per = (i: 0 | 1): SubHead => ({ own: (o.lines[i] ?? []).flatMap(line => wrap(line, o.subRoom)) });
  const subs: [SubHead, SubHead] = [per(0), per(1)];
  const across = o.across ? wrap(o.across, o.wholeRoom) : [];
  const tall = (sub: SubHead): number => sub.own.length;
  return { subs, across, rows: Math.max(tall(subs[0]), tall(subs[1])) + across.length };
}
/** The same for any number of sub-columns (`lines[i]` each one's, null for one with nothing to draw). */
export function splitHeadsOf(measure: (text: string) => number, o: { lines: readonly (readonly string[] | null)[]; across: string | null; subRoom: number; wholeRoom: number }):
  { subs: SubHead[]; across: string[]; rows: number } {
  const wrap = (text: string, room: number): string[] => wrapText(measure, text, room, 2);
  const subs = o.lines.map(own => ({ own: (own ?? []).flatMap(line => wrap(line, o.subRoom)) }));
  const across = o.across ? wrap(o.across, o.wholeRoom) : [];
  return { subs, across, rows: Math.max(0, ...subs.map(sub => sub.own.length)) + across.length };
}

/**
 * How many 12 px lines a sub-column's "why it has nothing" text may take: those whose 10 px text ends inside the plot (`ph` px tall) when the
 * first starts 4 px under the heading (`head` px), at most 8, at least 1 (its end then said with an ellipsis, `wrapText`). Sol, review
 * 2026-11-21: with each column's own maxima the heading is a row or two taller, and on a 240 px map in Russian the last line ran 7 px past
 * the plot's foot.
 */
export const whyLines = (ph: number, head: number): number => Math.max(1, Math.min(8, Math.floor((ph - head - 4 - 10) / 12) + 1));

/** A box's size, and where its top left corner goes. */
export interface BoxSize { w: number; h: number }
export interface BoxAt { x: number; y: number }
/**
 * Where a finger's boxes go on the phone's split ladder (`W` wide, `H` high), measured and placed together: the left half's box from the
 * ladder's left, the right half's to its right. Side by side where the ladder has room for both, else one above the other (the left half's
 * first), on the far side of the finger's line `y` (below it in the ladder's upper half, above it in the lower), else on the near side, else
 * shifted until both fit, over the line. Either way both stay on the ladder (2 px in) and never lie over each other while their heights
 * fit the ladder together (Sol, review 2026-11-19: placed one at a time, the second could be pushed back over the first near an edge).
 */
export function placeProbeBoxes(sizes: readonly [BoxSize | null, BoxSize | null], y: number, W: number, H: number): [BoxAt | null, BoxAt | null] {
  const [a, b] = sizes, down = y < H / 2, edge = 2, line = 14, gap = 4;
  const xOf = (s: BoxSize, right: boolean): number => Math.max(edge, Math.min(right ? W - 8 - s.w : 8, W - s.w - edge));
  const topFor = (h: number): number => Math.max(edge, Math.min(down ? y + line : y - line - h, H - h - edge));
  if (!a || !b) {
    const one = a ?? b;
    if (!one) return [null, null];
    const at = { x: xOf(one, !a), y: topFor(one.h) };
    return a ? [at, null] : [null, at];
  }
  if (a.w + b.w + gap + 16 <= W) {
    const top = topFor(Math.max(a.h, b.h));
    return [{ x: xOf(a, false), y: top }, { x: xOf(b, true), y: top }];
  }
  const tall = a.h + gap + b.h, below = y + line, above = y - line - tall;
  const fitsBelow = below + tall <= H - edge, fitsAbove = above >= edge;
  const top = (down ? (fitsBelow ? below : fitsAbove ? above : null) : (fitsAbove ? above : fitsBelow ? below : null))
    ?? Math.max(edge, Math.min(down ? below : above, H - edge - tall));
  return [{ x: xOf(a, false), y: top }, { x: xOf(b, true), y: Math.min(top + a.h + gap, H - edge - b.h) }];
}

/**
 * Whether a finger's two boxes fit the ladder (`W` by `H`) together as `placeProbeBoxes` places them: every box shown inside the ladder (2 px
 * in at each side, across and down), then side by side or one above the other within its height. A box alone fits where it fits the ladder.
 * Sol, review 2026-11-20: room across alone kept two 152 px boxes whole on a 120 px ladder, and a box alone was never measured.
 */
export function probeBoxesFit(sizes: readonly [BoxSize | null, BoxSize | null], W: number, H: number): boolean {
  const [a, b] = sizes, edge = 2, gap = 4, inside = (s: BoxSize): boolean => s.w <= W - 2 * edge && s.h <= H - 2 * edge;
  if (!a || !b) { const one = a ?? b; return !one || inside(one); }
  return inside(a) && inside(b) && (a.w + b.w + gap + 16 <= W || a.h + gap + b.h <= H - 2 * edge);
}

/**
 * How much a finger's two boxes on the split ladder say: the most (0, everything) at which they fit it together (`probeBoxesFit`), each
 * measured at that detail by `sizes`; `least` where even that does not fit, and there `placeProbeBoxes` lays the second over the foot of the
 * first (a ladder that short is under 190 px tall: a phone held sideways, whose Liq tab puts the ladder below the fold). On a 320 x 568
 * phone (a 260 x 253 ladder) two whole boxes of liquidations and stops are 150 to 170 px tall each and lay one over the other.
 */
export function probeDetail(sizes: (detail: number) => readonly [BoxSize | null, BoxSize | null], W: number, H: number, least: number): number {
  for (let detail = 0; detail < least; detail++) if (probeBoxesFit(sizes(detail), W, H)) return detail;
  return least;
}

/**
 * The phone Liq tab's columns (2026-11-29): one view, or two or three side by side on one price axis (liq-chips.ts `phoneColumns`). Each
 * column is a strip of its levels at its right edge and their profile from there (no bars, no milestones), so two need `LADDER_PAIR_MIN` px
 * each and three `LADDER_COL3_MIN` each, with `LADDER_GAP` between neighbours: two always fit where three do not (three that do not fit give
 * way to two: liq-pane.ts `#fit`). A 320 px phone (a 260 px ladder) holds three; the tab beside the map held sideways two.
 */
export const LADDER_PAIR_MIN = 96, LADDER_COL3_MIN = 76;
export const LADDER_GAP = 8;
/** Whether `n` columns fit a ladder `plotW` px wide. */
export const ladderColumnsFit = (plotW: number, n: number): boolean => n <= 1 || plotW >= n * (n >= 3 ? LADDER_COL3_MIN : LADDER_PAIR_MIN) + (n - 1) * LADDER_GAP;
/** Each column's left and right edge (px) on a ladder `plotW` wide: equal widths, `LADDER_GAP` between neighbours, the last ending at the axis. */
export function ladderColumns(plotW: number, n: number): { x0: number; x1: number }[] {
  const w = (plotW - (n - 1) * LADDER_GAP) / n;
  return Array.from({ length: n }, (_, i) => { const x0 = Math.round(i * (w + LADDER_GAP)); return { x0, x1: i === n - 1 ? plotW : Math.round(i * (w + LADDER_GAP) + w) }; });
}
/** The width of a column's strip of levels (px), at its right edge: its profile starts at the strip's inner edge, never under it. */
export const LADDER_STRIP_W = 10;
/**
 * How strong a row of a column's strip is: its level against the largest row of every column drawn (one scale: a thin column reads as
 * small), by the logarithm: the levels are a few spikes, and by the square root every row beside a $97M wall would sit at the floor. Nothing
 * for an empty row.
 */
export const stripAlpha = (level: number, max: number): number => level > 0 && max > 0 ? 0.22 + 0.78 * Math.log1p(level / (max / 1000)) / Math.log1p(1000) : 0;

/**
 * Pooled non-zero bin quantiles (`p45` noise floor and `p97` ceiling) across one or more profiles (both sides pooled so longs & shorts
 * compare on one honest scale). Used by `gatedBandStyle` so weak bins stay clean instead of washing the canvas in haze.
 */
export function bandQuantiles(profiles: readonly { long: ArrayLike<number>; short: ArrayLike<number> }[]): { floor: number; ceil: number } {
  const vals: number[] = [];
  for (const p of profiles) {
    for (let i = 0; i < p.long.length; i++) { const v = p.long[i]!; if (v > 0) vals.push(v); }
    for (let i = 0; i < p.short.length; i++) { const v = p.short[i]!; if (v > 0) vals.push(v); }
  }
  const n = vals.length;
  if (!n) return { floor: 0, ceil: 0 };
  vals.sort((a, b) => a - b);
  const max = vals[n - 1]!;
  if (n < 4) return { floor: 0, ceil: max };
  const floor = vals[Math.floor((n - 1) * 0.45)]!;
  const p97 = vals[Math.floor((n - 1) * 0.97)]!;
  return p97 > floor ? { floor, ceil: p97 } : { floor: 0, ceil: max };
}

/**
 * First-principles gated full-width density band intensity (Fable + Astra, 2026-12-06): bins at or below the `floor` quantile (`p45`) get
 * zero background wash so the canvas stays deep and crisp; clusters above `floor` scale via `sqrt` up to `24%` dark / `18%` light at `ceil`
 * (`p97`); dominant walls (`norm >= 0.80`) earn a crisp 1-device-px full-width laser line (`peak: true`). `edge` drives the thin 3 px
 * right-edge rail in multi-column views so sub-floor levels remain visible without muddying the plot.
 */
export function gatedBandStyle(level: number, floor: number, ceil: number, dark: boolean): { fill: number; edge: number; peak: boolean } {
  if (!(level > 0) || !(ceil > 0)) return { fill: 0, edge: 0, peak: false };
  const edge = 0.22 + 0.68 * Math.pow(Math.min(1, level / ceil), 0.45);
  if (floor > 0 && level <= floor) return { fill: 0, edge, peak: false };
  const span = Math.max(ceil - floor, 1e-9);
  const norm = Math.min(1, Math.max(0, (level - floor) / span));
  return { fill: (dark ? 0.24 : 0.18) * Math.sqrt(norm), edge, peak: norm >= 0.8 };
}

/**
 * A phone's band under Steps or Local (the Levels control's Scales, 2026-12-09): the row's strength by that rule (liq-math.ts, 0.04 to 0.88)
 * as its fill, up to the gated band's at the top (`gatedBandStyle`, which Balanced keeps), its rail (`edge`) and its peak line from the same
 * strength. Nothing for a row the rule leaves blank.
 */
export function shadedBandStyle(strength: number, dark: boolean): { fill: number; edge: number; peak: boolean } {
  if (!(strength > 0)) return { fill: 0, edge: 0, peak: false };
  const norm = Math.min(1, strength / 0.88);
  return { fill: (dark ? 0.24 : 0.18) * norm, edge: 0.22 + 0.68 * norm, peak: strength >= 0.7 };
}

/** A column's rows on a grid, as `liqProfile` gives them: row `r` is `[(row0 + r) * step, (row0 + r + 1) * step)`. */
export interface ShadeProfile { row0: number; step: number; long: ArrayLike<number>; short: ArrayLike<number> }
/**
 * Each row's strength of a phone's column under Steps or Local, the side drawn being the larger (`long >= short`, as the band takes it), on
 * `med`, the median row of every column drawn. Local's neighbours are read from `wide`, the same grid half a range past each end, so a row at
 * the edge of the range has its own.
 */
export function profileShades(prof: ShadeProfile, wide: ShadeProfile | null, med: number, shading: 'steps' | 'local'): Float64Array {
  const n = prof.long.length, out = new Float64Array(n);
  if (shading === 'steps') {
    for (let r = 0; r < n; r++) out[r] = stepStrength(Math.max(prof.long[r]!, prof.short[r]!), med);
    return out;
  }
  const src = wide && wide.step === prof.step ? wide : prof, shift = prof.row0 - src.row0;
  const s = localStrengths(Array.from({ length: src.long.length }, (_, r) => ({ p: (src.row0 + r + 0.5) * src.step, long: src.long[r]!, short: src.short[r]! })), med);
  for (let r = 0; r < n; r++) {
    const i = r + shift;
    if (i < 0 || i >= src.long.length) continue;
    out[r] = prof.long[r]! >= prof.short[r]! ? s.long[i]! : s.short[i]!;
  }
  return out;
}

/**
 * Full-column horizontal band intensity for mobile/iPad multi-column ladders (Karl, 2026-12-06): fills the entire column width with a soft
 * translucent band so horizontal walls align across cohorts like the desktop stripe, sharpens the heaviest clusters (`peak`) with a crisp 1 px
 * accent line, and keeps a thin high-contrast right-edge anchor (`edge`) so faint levels stay visible without muddying the curves on top.
 */
export function columnBandStyle(level: number, max: number, dark: boolean): { fill: number; edge: number; peak: boolean } {
  const s = stripAlpha(level, max);
  if (!(s > 0)) return { fill: 0, edge: 0, peak: false };
  const curve = Math.pow(s, 1.55);
  return { fill: dark ? 0.05 + 0.37 * curve : 0.04 + 0.30 * curve, edge: 0.25 + 0.65 * s, peak: s >= 0.76 };
}

/**
 * Compact per-column dominance badge for split ladders ("▼1.13x", "▲1.42x", "≈"): compares longs below price vs shorts above within the range
 * so smart-money (+PnL) vs crowd (−PnL) divergence stands out at a glance without mental division. `share` is the below-price fraction (0..1)
 * for the header bar's 2 px colour split underline.
 */
export function columnRatioBadge(longs: number, shorts: number): { text: string; shortText: string; side: 'long' | 'short' | null; share: number } {
  const l = Math.max(0, Number.isFinite(longs) ? longs : 0), s = Math.max(0, Number.isFinite(shorts) ? shorts : 0);
  const total = l + s, share = total > 0 ? l / total : 0.5;
  const big = Math.max(l, s), small = Math.min(l, s);
  if (!(big > 0)) return { text: '', shortText: '', side: null, share: 0.5 };
  if (small > 0 && big / small < BALANCED_RATIO) return { text: '≈', shortText: '≈', side: null, share };
  const side: 'long' | 'short' = l >= s ? 'long' : 'short';
  const body = small > 0 ? ratioText(big / small) : '∞';
  return { text: `${side === 'long' ? '▼' : '▲'}${body}`, shortText: body, side, share };
}

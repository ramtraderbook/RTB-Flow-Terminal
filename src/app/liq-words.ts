/**
 * The words Liquidation levels use wherever they are drawn (the map's stripe and column, the phone's Liq tab, the panel), by what is shown:
 * liquidation levels, stops, both added together, and the take profits beside them. Each a whole sentence or label of its own (`t()`), joined
 * by a middle dot where several are said together.
 */
import { t } from './i18n.ts';
import { clock, usd } from './format.ts';
import { coinText, inCoins, unitName } from './units.ts';
import type { LevelsKind, LiqLevelsSource, LiqSet } from './liq-levels.ts';
import type { LiqFamily } from './liq-history.ts';
import { curveOf, groupName, groupTitle, kindName, kindTitle, ownTakes, pairApart, pairColumns, takesBeside, type LiqCurve, type LiqPair, type LiqView } from './liq-view.ts';
import type { LiqGroup, LiqSplit } from './liq-url.ts';
import { LIVE_ATTRIBUTION, traderSplit } from './liq-url.ts';
import type { HeadLine } from './map-top.ts';
import { BALANCED_RATIO, ratioText } from './mirror.ts';
import { nameList } from './venue-notice.ts';

/**
 * The phone Liq tab's verdict on its range (`longs` below the price, `shorts` above, `alone` for take profits alone, named as orders: bids against
 * asks): the larger side named with how many times the other it is, and whose colour it takes (`side`, the tab's CSS class: the falling colour
 * for longs, as the column draws them, the rising one for take profits alone); "Balanced" in the text colour where neither is 2 % larger
 * (`BALANCED_RATIO`: the map's liquidation box weighs the same band and says "about even" there; an exact tie named longs in the falling colour
 * until 2026-11-21); nothing where both are empty.
 */
export function liqRatioWords(longs: number, shorts: number, alone: boolean): { text: string; side: 'long' | 'short' | null } {
  const big = Math.max(longs, shorts), small = Math.min(longs, shorts);
  if (!(big > 0)) return { text: '', side: null };
  if (small > 0 && big / small < BALANCED_RATIO) return { text: t('Balanced'), side: null };
  const side = longs >= shorts ? 'long' : 'short';
  return { text: `${side === 'long' ? alone ? t('bids') : t('Longs') : alone ? t('asks') : t('Shorts')} ${ratioText(small > 0 ? big / small : Infinity)}`, side };
}

/**
 * The take profits weighed against the levels they are drawn beside (Karl, 2026-12-09: whether take profits outweigh the liquidations and
 * stops; Astra, Neon and the advisor: their curve back on a scale of its own, and this line for the comparison): the leading side named first,
 * as every two-sided figure is ("Levels 9.40x the TP", "TP 1.40x the levels"), about even under the page's balance (`BALANCED_RATIO`), '' where
 * either holds nothing in the range (a ratio to nothing says nothing). A quantity of neither buying nor selling: drawn in the notes' ink.
 */
export function takesRatioWords(levels: number, takes: number): string {
  if (!(levels > 0) || !(takes > 0)) return '';
  const big = Math.max(levels, takes), small = Math.min(levels, takes);
  if (big / small < BALANCED_RATIO) return t('TP and levels about even');
  return levels >= takes ? t('Levels {ratio} the TP', { ratio: ratioText(levels / takes) }) : t('TP {ratio} the levels', { ratio: ratioText(takes / levels) });
}

/** Title-cased TP dominance wording for the Plus stacked summary row ("Bids 1.93x" / "Asks 1.93x" / "Balanced"), matching Row 1's casing. */
export function tpRatioWords(longs: number, shorts: number): { text: string; side: 'long' | 'short' | null } {
  const big = Math.max(longs, shorts), small = Math.min(longs, shorts);
  if (!(big > 0)) return { text: '', side: null };
  if (small > 0 && big / small < BALANCED_RATIO) return { text: t('Balanced'), side: null };
  const side = longs >= shorts ? 'long' : 'short';
  return { text: `${side === 'long' ? t('Bids') : t('Asks')} ${ratioText(small > 0 ? big / small : Infinity)}`, side };
}

/** What a side of a set of levels is called. Take profits are held with their sides swapped: the long side is the take profits of shorts. */
export function sideTitle(kind: LevelsKind, side: 'long' | 'short'): string {
  if (kind === 'stops') return side === 'long' ? t('Stops of longs') : t('Stops of shorts');
  if (kind === 'both') return side === 'long' ? t('Long liquidations and stops') : t('Short liquidations and stops');
  if (kind === 'takes') return side === 'long' ? t('Take profits of shorts') : t('Take profits of longs');
  return side === 'long' ? t('Long liquidations') : t('Short liquidations');
}
/** What a bin's count is: positions, orders, or both. */
export function countLabel(kind: LevelsKind): string {
  return kind === 'liq' ? t('Positions') : kind === 'both' ? t('Positions and orders') : t('Orders');
}
/** What a bin's largest one is. */
export function topLabel(kind: LevelsKind): string {
  return kind === 'liq' ? t('Largest position') : kind === 'both' ? t('Largest position or order') : t('Largest order');
}
/** What a side's two parts are (`LiqLevels.longIso` and `longCross`). */
export function splitLabel(kind: LevelsKind): string {
  return kind === 'liq' ? t('Isolated / cross margin') : kind === 'both' ? t('Liquidations / stops') : t('Whole position / own size');
}

/**
 * A total and its two parts in one unit and precision, the total's (`usd(total)`: whole dollars under $1,000, else tenths of K, M, B or T),
 * the parts rounded by largest remainder so the printed parts add up to the printed total. The total is what the parts add up to, or the
 * figure shown beside them, which they match but for rounding drift (two standings added in another order): each part is its share of the
 * printed total, which absorbs that drift. A part that is not a finite amount of at least nothing counts as nothing, so nothing prints
 * "NaN"; without a printable total (not finite), each is said alone. In coins (app/units.ts) the same in the coin's three figures
 * (`coinSplit`): figures bare, in the page's units, as `figure` writes them.
 */
export function splitAmounts(total: number, a: number, b: number): [string, string, string] {
  const amount = (v: number): number => Number.isFinite(v) && v > 0 ? v : 0, pa = amount(a), pb = amount(b);
  if (inCoins()) return coinSplit(total, pa, pb);
  const shown = usd(total), m = /^(\d+)(?:\.(\d))?([KMBT]?)$/.exec(shown);
  if (!m) return [shown, usd(pa), usd(pb)];
  const unit = m[3] ?? '', tenths = unit !== '';
  // The printed total in its steps (a dollar, or a tenth of its unit), and each part's share of them.
  const steps = Number(m[1]) * (tenths ? 10 : 1) + (tenths ? Number(m[2] ?? 0) : 0), sum = pa + pb;
  const xa = sum > 0 ? pa / sum * steps : 0, xb = sum > 0 ? steps - xa : 0;
  let na = Math.floor(xa), nb = Math.floor(xb);
  // The step the floors leave, if any, goes to the larger remainder, the first part's on a tie (parts of nothing stay nothing).
  if (sum > 0 && steps - na - nb > 0) { if (xa - na >= xb - nb) na++; else nb++; }
  const say = (n: number): string => n === 0 ? '0' : !tenths ? String(n) : `${Math.floor(n / 10)}${n % 10 ? `.${n % 10}` : ''}${unit}`;
  return [shown, say(na), say(nb)];
}

/**
 * `splitAmounts` in coins: the total as `coinText` writes it (three significant figures: 0.0125, 13.2, 551, 5.51K) and its parts in steps of
 * its last figure, in its unit (K, M ...), by largest remainder, so they add up to it as printed. The steps are read from the printed total
 * (its trailing zeros dropped: "12" is 12.0, so tenths), never worked out again from the number.
 */
export function coinSplit(total: number, pa: number, pb: number): [string, string, string] {
  const shown = coinText(total), m = /^(\d+)(?:\.(\d+))?([KMBT]?)$/.exec(shown), value = m ? Number(`${m[1]}.${m[2] ?? ''}`) : NaN;
  if (!m || !(value > 0)) return [shown, coinText(pa), coinText(pb)];
  const unit = m[3] ?? '';
  let e = Math.floor(Math.log10(value));
  if (value / 10 ** e >= 10) e++; else if (value / 10 ** e < 1) e--;
  // Three significant figures: as many decimals in its unit as the third figure needs (5.51 two, 13.2 one, 551 none, 0.0125 four).
  const decimals = Math.max(0, 2 - e), steps = Math.round(value * 10 ** decimals), sum = pa + pb;
  const xa = sum > 0 ? pa / sum * steps : 0, xb = sum > 0 ? steps - xa : 0;
  let na = Math.floor(xa), nb = Math.floor(xb);
  if (sum > 0 && steps - na - nb > 0) { if (xa - na >= xb - nb) na++; else nb++; }
  const trim = (s: string): string => s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  const say = (n: number): string => n === 0 ? '0' : `${trim((n / 10 ** decimals).toFixed(decimals))}${unit}`;
  return [shown, say(na), say(nb)];
}

/**
 * A total of liquidations and stops (Liq + stops) with its two parts, wherever the page gives that total (the stripe's box, the column's
 * reading and its Mirror box, the Liq tab's finger): "Total $330.6M = liquidations $200.5M + stops $130.1M". `shown` is the figure the line
 * above says (the parts' sum when there is none), so the total is that figure as printed, and the parts add up to it (`splitAmounts`).
 */
export function splitText(parts: { liq: number; stops: number }, shown = parts.liq + parts.stops): string {
  const [total, liq, stops] = splitAmounts(shown, parts.liq, parts.stops);
  // With the unit: "$330.6M" in dollars, "3.31K BTC" in coins (app/units.ts).
  const unit = (figure: string): string => inCoins() ? `${figure} ${unitName()}` : `$${figure}`;
  return t('Total {total} = liquidations {liq} + stops {stops}', { total: unit(total), liq: unit(liq), stops: unit(stops) });
}

/** `splitText`'s parts alone, under a figure that has just been said: short enough for one row, so a box stays still along a column (2026-12-08). */
export function partsText(parts: { liq: number; stops: number }, shown = parts.liq + parts.stops): string {
  const [, liq, stops] = splitAmounts(shown, parts.liq, parts.stops), unit = (figure: string): string => inCoins() ? figure : `$${figure}`;
  return t('liquidations {liq} + stops {stops}', { liq: unit(liq), stops: unit(stops) });
}

/**
 * Said where the profitable traders' stops or take profits are part of the view but their file is not there (the server has none yet, or not
 * for this snapshot): nothing is drawn for them, never everyone's orders under their name. The −PnL traders' are made from that file, so
 * theirs are missing with it, said by their own name (`group`).
 */
export const ordersAbsent = (group: LiqGroup): string =>
  group === 'losing' ? t('−PnL traders\' stops and take profits are not available yet.') : t('+PnL traders\' stops and take profits are not available yet.');

/**
 * Why the levels' history draws nothing where a file it needs could not be read (a rollup refused whole, or not reached): the part named as the
 * live column names it (`liqWhy`), the orders by what the view shows of them.
 */
export function readFailed(family: LiqFamily, view: Pick<LiqView, 'stops'>): string {
  return family === 'orders' || family === 'orderGroups' ? (view.stops ? t('Stop levels could not be read.') : t('Take-profit levels could not be read.')) : t('Liquidation levels could not be read.');
}

/**
 * Said in the tip of the liquidation column's button (a line of the heading until 2026-12-13) while the take profits' curve is drawn over it: dashed,
 * never in the levels' curve, on a scale of their own (since 2026-11-30; Karl, 2026-12-09: on the levels' scale their bumps, where
 * they gather, were too small to see) or, where chosen (`same`, `takesScale` 'same'), on the levels' scale; the phone's Liq tab says the first
 * ("Take profits not included" before, when they were bars from the column's edge).
 */
export const takesLeftOut = (same = false): string => same ? t('Take profits are dashed, on the same scale as the levels.') : t('Take profits are dashed, on a scale of their own.');

/** Said after it where the column draws how many traders wait at each price (take-breadth.ts). */
export const takesCounted = (): string => t('Bars at the left edge: how many traders wait to take profit at each price, pale where they placed the same order together. A circle on the dashed curve: one trader makes that step.');

/**
 * The lines the liquidation column's heading adds after its figures (map-top.ts), each in its role: that a split chosen has no room and what the
 * one column adds up instead (`narrow`, a note); whose levels, where a group is shown and the button had no room for it (`groupOnButton`
 * false: at 11 px the column's 128 px hold "Liquidations" but not "Liquidations · +PnL traders"; a name); that the group's orders are not on
 * the server (a warning). How the take profits are drawn is the button's tip's (`columnTip`; two lines here until 2026-12-13).
 */
export function columnNotes(view: LiqView, groupOnButton: boolean, absent = false, narrow: string | null = null, stale: string | null = null): HeadLine[] {
  return [...(stale ? [{ text: stale, role: 'warn' as const }] : []), ...(narrow ? [{ text: narrow, role: 'note' as const }] : []), ...(view.group !== 'all' && !groupOnButton ? [{ text: groupTitle(view.group), role: 'name' as const }] : []),
    ...(absent ? [{ text: ordersAbsent(view.group), role: 'warn' as const }] : [])];
}
/**
 * The lines a split column's heading adds after its figures and the words across: whose levels both columns are (liquidations beside stops
 * of the +PnL traders) or what both add up (everyone beside the +PnL traders), each a name; that a group's orders are not on the server (a
 * warning). How the take profits are drawn is the settings button's tip's (`splitTip`).
 */
export function splitNotes(pair: LiqPair, absent: boolean | readonly LiqGroup[], stale: string | null = null, gap = ''): HeadLine[] {
  // The groups whose orders are missing: each named (a list), or the one the split's orders come from (true).
  const missing = absent === true ? [pair.split === 'kinds' ? pair.left.group : pair.right.group] : absent === false ? [] : absent;
  return [...(stale ? [{ text: stale, role: 'warn' as const }] : []), ...(gap ? [{ text: gap, role: 'warn' as const }] : []),
    ...(pair.split === 'kinds' && pair.left.group !== 'all' ? [{ text: groupTitle(pair.left.group), role: 'name' as const }] : []),
    ...(traderSplit(pair.split) ? [{ text: kindTitle(curveOf(pair.left)), role: 'name' as const }] : []),
    ...missing.map(group => ({ text: ordersAbsent(group), role: 'warn' as const }))];
}
/**
 * Where the columns of a split of traders stand on different snapshots: everyone's file a snapshot ahead of the +PnL and −PnL traders' pair
 * (whose next file is not read yet), or the +PnL traders' a snapshot ahead of the −PnL traders'. Each column behind the newest, by its positions
 * and, apart, by its stops (or take profits on alone), named with when it stood ("+PnL, −PnL: positions as of 09:55"); '' where all agree or
 * fewer than two stand (Sol, review 2026-11-27: the columns then did not add up, and nothing said so).
 */
export function snapshotGap(sets: readonly Pick<LiqSet, 'view' | 'state' | 'levels' | 'asOfs'>[]): string {
  const ready = sets.filter(set => !!set.levels && set.state === 'ready'), parts: string[] = [];
  if (ready.length < 2) return '';
  for (const kind of ['liq', 'orders'] as const) {
    const at = ready.flatMap(set => { const time = set.asOfs()[kind]; return time === null ? [] : [{ set, time }]; });
    if (at.length < 2) continue;
    const newest = Math.max(...at.map(x => x.time)), behind = new Map<number, string[]>();
    for (const { set, time } of at) if (time < newest) behind.set(time, [...(behind.get(time) ?? []), groupName(set.view.group)]);
    const stops = at[0]!.set.view.stops;
    for (const [time, names] of [...behind].sort((a, b) => a[0] - b[0])) {
      const when = { time: clock(time) };
      parts.push(ofGroup([...new Set(names)].join(', '), kind === 'liq' ? t('positions as of {time}', when) : stops ? t('stops as of {time}', when) : t('take profits as of {time}', when)));
    }
  }
  return parts.join(' · ');
}
/** What the curve adds up and leaves out, for a newcomer: in the levels control, the help and the column's tip while take profits show. */
export const curveSentence = (): string => t('The curve totals the liquidations and stops that are on. Take profits are a dashed curve beside it, or, on alone, a dashed curve of their own.');

/**
 * What the column's heading and the note under the legend say of what is drawn though out of date (older than `OLD_MS`), or null: the
 * liquidations (`liqOld`: no newer snapshot), or else the stops (or take profits on alone) when their order file is (`ordersOutOfDate`: no
 * newer order file; HyperTracker's positions and order files can stall apart, Karl 2026-11-24: the stops' lane said so and nothing else did).
 */
export function staleWords(src: { view: LiqView; liqOld?: () => boolean; ordersOutOfDate?: () => boolean }): string | null {
  if (src.view.liq && src.liqOld?.()) return t('Out of date: no newer snapshot yet');
  if (src.ordersOutOfDate?.()) return curveOf(src.view) === 'takes' ? t('Take profits out of date: no newer order file yet') : t('Stops out of date: no newer order file yet');
  return null;
}
/** Of several sets drawn side by side (a split column), what its one line says: the liquidations' words where any set's are old, else the orders'. */
export function staleOfAll(sets: readonly { view: LiqView; liqOld(): boolean; ordersOutOfDate(): boolean }[]): string | null {
  const said = sets.map(s => staleWords({ view: s.view, liqOld: () => s.liqOld(), ordersOutOfDate: () => s.ordersOutOfDate() })).filter((w): w is string => w !== null);
  return said.find(w => w === t('Out of date: no newer snapshot yet')) ?? said[0] ?? null;
}

/**
 * Why nothing of the view is drawn (the column, the Liq tab), or '' when it is: loading, not read, out of date, or not in the snapshot (no
 * groups or stops there yet). A view of both says which part is missing.
 */
export function liqWhy(src: Pick<LiqLevelsSource, 'state' | 'view' | 'levels' | 'missing' | 'blame'>, newest: number | null): string {
  // The order file's part is named by what the view draws of it: take profits on alone, else stops.
  const orders = src.blame() === 'orders', takes = orders && curveOf(src.view) === 'takes';
  switch (src.state) {
    case 'ready': return '';
    case 'other-coin': return t('Liquidation levels are for BTC only for now.');
    case 'unavailable': return takes ? t('Take-profit levels could not be read.') : orders ? t('Stop levels could not be read.') : t('Liquidation levels could not be read.');
    case 'stale': return newest !== null ? t('Liquidation levels are out of date: the newest are from {time}.', { time: clock(newest) }) : t('Liquidation levels are loading.');
    case 'missing': {
      const why = src.missing();
      return why === 'groups' ? t('No trader groups for this snapshot yet.') : why === 'profitable-orders' ? ordersAbsent(src.view.group) : takes ? t('Take-profit levels are not ready yet.') : t('Stop levels are not ready yet.');
    }
    default: return takes ? t('Take-profit levels are loading.') : orders ? t('Stop levels are loading.') : t('Liquidation levels are loading.');
  }
}

/** The note's first part: what is drawn, whose, and when it stood, as whole sentences (the words go in another order in other languages). */
function noteHead(group: LiqGroup, curve: LiqCurve, time: string): string {
  switch (group) {
    case 'all': return curve === 'takes' ? t('Hyperliquid take-profit orders at {time} · Powered by HyperTracker', { time })
      : curve === 'stops' ? t('Hyperliquid stop orders at {time} · Powered by HyperTracker', { time })
      : curve === 'both' ? t('Hyperliquid liquidations and stops at {time} · Powered by HyperTracker', { time })
      : t('Hyperliquid liquidation levels at {time} · Powered by HyperTracker', { time });
    case 'profitable': return curve === 'takes' ? t('+PnL traders\' take-profit orders at {time} · Powered by HyperTracker', { time })
      : curve === 'stops' ? t('+PnL traders\' stop orders at {time} · Powered by HyperTracker', { time })
      : curve === 'both' ? t('+PnL traders\' liquidations and stops at {time} · Powered by HyperTracker', { time })
      : t('+PnL traders\' liquidation levels at {time} · Powered by HyperTracker', { time });
    case 'losing': return curve === 'takes' ? t('−PnL traders\' take-profit orders at {time} · Powered by HyperTracker', { time })
      : curve === 'stops' ? t('−PnL traders\' stop orders at {time} · Powered by HyperTracker', { time })
      : curve === 'both' ? t('−PnL traders\' liquidations and stops at {time} · Powered by HyperTracker', { time })
      : t('−PnL traders\' liquidation levels at {time} · Powered by HyperTracker', { time });
  }
}

/** A part of the note said of one group ("Profitable traders: stops as of 14:00"), where two groups' lanes stand side by side. */
export const ofGroup = (who: string, what: string): string => t('{who}: {what}', { who, what });

/**
 * The line under the map's legend (and the Liq tab's foot) while levels are drawn: what they are, whose, when the positions or orders
 * stood, the take profits' state (beside the curve), and whose data it is. `who` names whose orders an "as of" is (`ofGroup`), where
 * another group's lane stands beside these (everyone beside the profitable traders); without it the note is as it always was.
 * `short`, the Liq tab's foot (Karl, 2026-11-29: "make this text smaller so that it occupies just about one row not two"): the tab's lit
 * buttons say whose levels and which kinds, so its head is the venue, the time and whose data alone ("Hyperliquid · 14:05 · Powered by …",
 * in no language's words), and the take profits drawn as asked go unsaid; every warning stays.
 */
export function liqNote(src: Pick<LiqLevelsSource, 'view' | 'takesState' | 'asOfs' | 'ordersOld' | 'ordersAbsent'> & { liqOld?: () => boolean; ordersOutOfDate?: () => boolean; attribution?: () => string }, view: LiqView, at: number, who?: string, short = false): string {
  const named = (part: string): string => who ? ofGroup(who, part) : part;
  const time = clock(at), group = view.group, curve = curveOf(view), beside = takesBeside(view), live = src.attribution?.() === LIVE_ATTRIBUTION;
  const full = noteHead(group, curve, time);
  // The live levels name both sources; "Powered by HyperTracker" stands untranslated in every language, so it is replaced as it is, and the
  // short head takes it from the long one's own words (a pack without them keeps the long head).
  const credit = live ? LIVE_ATTRIBUTION : /Powered by HyperTracker/.exec(full)?.[0];
  const head = short && credit ? `Hyperliquid · ${time} · ${credit}` : live ? full.replace('Powered by HyperTracker', LIVE_ATTRIBUTION) : full;
  const parts = [head], orders = src.asOfs().orders, absent = src.ordersAbsent();
  // Liquidations older than OLD_MS are drawn still: said so, right after when they stood.
  const stale = staleWords({ view, liqOld: () => !!src.liqOld?.(), ordersOutOfDate: () => !!src.ordersOutOfDate?.() });
  if (stale) parts.push(named(stale));
  // The profitable traders' orders the view asks for are not there: said, and nothing drawn for them.
  if (absent) parts.push(ordersAbsent(view.group));
  // The orders come from the newest snapshot an order file was read with: said when that is well behind the liquidations (or old).
  const old = orders !== null && view.liq && src.ordersOld();
  if (old && curve === 'both') parts.push(named(beside ? t('stops and take profits as of {time}', { time: clock(orders) }) : t('stops as of {time}', { time: clock(orders) })));
  if (beside && !absent) {
    const state = src.takesState;
    // Both with old orders has said when the take profits are from already ("stops and take profits as of").
    if (state === 'ready') {
      const tp = old && curve === 'both' ? '' : old && curve === 'liq' ? named(t('take profits as of {time}', { time: clock(orders) })) : short ? '' : t('with take profits');
      if (tp) parts.push(tp);
    }
    else parts.push(state === 'unavailable' ? t('take profits could not be read') : state === 'missing' ? t('take profits are not ready yet') : t('take profits are loading'));
  }
  return parts.join(' · ');
}

/**
 * What the note says of a split's right set beside the left set's note (the profitable traders' lane beside everyone's), each part named by
 * its group (`ofGroup`): their stops and take profits not on the server (`ordersAbsent`, which names them); why their lane draws nothing;
 * and, where it draws, when their positions and their stops stood wherever that is not what the left part says (`left`, the left set's
 * times as its note states them, null where it states none) or their stops are old (Sol, review 2026-11-19: their orders hours old drew with
 * no word of it). Nothing where both groups' times agree: the left part says them.
 */
export function groupNoteParts(right: Pick<LiqSet, 'state' | 'view' | 'levels' | 'missing' | 'blame' | 'asOfs' | 'ordersOld' | 'ordersAbsent' | 'liqOld' | 'ordersOutOfDate'>, left: { liq: number | null; orders: number | null }): string[] {
  const named = (what: string): string => ofGroup(groupTitle(right.view.group), what), absent = right.ordersAbsent(), parts = absent ? [ordersAbsent(right.view.group)] : [];
  if (!right.levels || right.state !== 'ready') return absent ? parts : [...parts, named(liqWhy(right, right.asOfs().liq) || t('Liquidation levels are loading.'))];
  const at = right.asOfs();
  if (at.liq !== null && at.liq !== left.liq) parts.push(named(t('positions as of {time}', { time: clock(at.liq) })));
  // Their liquidations out of date are said by their own name, as the left part says its own (`liqNote`).
  const stale = staleWords({ view: right.view, liqOld: () => right.liqOld(), ordersOutOfDate: () => right.ordersOutOfDate() });
  if (stale) parts.push(named(stale));
  if (at.orders !== null && (right.ordersOld() || at.orders !== left.orders)) parts.push(named(t('stops as of {time}', { time: clock(at.orders) })));
  return parts;
}

/**
 * The profitable traders beside everyone else, named from the groups' own names as every language's "Everyone | +PnL" is (the group names
 * joined by " | "), so it needs no words of its own.
 */
const pnlName = (): string => `${groupName('profitable')} | ${groupName('losing')}`;
/** All three, named the same way. */
const cohortsName = (): string => `${groupName('all')} | ${groupName('profitable')} | ${groupName('losing')}`;
/** Everyone beside everyone else (2026-12-03), named the same way. */
const allLosingName = (): string => `${groupName('all')} | ${groupName('losing')}`;
/** A split's name on the column's button and the Liq tab's title: its left column | its right one. */
export function splitName(split: Exclude<LiqSplit, 'none'>): string {
  return split === 'kinds' ? t('Liq | Stops') : split === 'pnl' ? pnlName() : split === 'cohorts' ? cohortsName() : split === 'groupsLosing' ? allLosingName() : t('Everyone | +PnL');
}
/** A split's name in the levels control's Split choice. */
export function splitChoiceName(split: LiqSplit): string {
  return split === 'kinds' ? t('Liquidations | Stops') : split === 'groups' ? t('Everyone | +PnL') : split === 'pnl' ? pnlName() : split === 'cohorts' ? cohortsName()
    : split === 'groupsLosing' ? allLosingName() : t('None');
}
/** A drawn split's name: its split's, and under side by side that each group's liquidations stand beside its stops ("Everyone | +PnL · Liq | Stops"). */
export const pairName = (p: Pick<LiqPair, 'split' | 'whole'>): string => pairApart(p) ? `${splitName(p.split)} · ${t('Liq | Stops')}` : splitName(p.split);
/** What heads each sub-column of a split: the kind (liquidations, stops), or whose levels they are (everyone, the profitable traders, the rest). */
export function subNames(p: LiqPair): [string, string] {
  return p.split === 'kinds' ? [kindName('liq'), kindName('stops')] : [groupName(p.left.group), groupName(p.right.group)];
}
/**
 * Each column's title over it on the map's tools' row, read from what its view holds against the others' (2026-12-03): whose levels where the
 * columns differ by traders, what they are where they differ by kind, both where they differ in both, joined by a middle dot. With `short`, a
 * kind by its short name (`shortKindName`), for a column whose full title has no room.
 */
export function columnTitles(views: readonly Pick<LiqView, 'liq' | 'stops' | 'group'>[], short = false): string[] {
  const byGroup = new Set(views.map(v => v.group)).size > 1, byKind = new Set(views.map(v => curveOf(v))).size > 1;
  const kind = (v: Pick<LiqView, 'liq' | 'stops'>): string => short ? shortKindName(curveOf(v)) : kindName(curveOf(v));
  return views.map(v => [...(byGroup || !byKind ? [groupName(v.group)] : []), ...(byKind ? [kind(v)] : [])].join(' · '));
}
/**
 * The column titles under side by side of several groups (2026-12-03, the column builder), each group's two columns titled as one pair: the
 * group and its first kind over the first ("Everyone · Liquidations"), the second kind alone over the second ("Stops"), so the group is said
 * once over its pair. With `short`, a kind by its short name (`shortKindName`).
 */
export function apartTitles(views: readonly Pick<LiqView, 'liq' | 'stops' | 'group'>[], short = false): string[] {
  const kind = (v: Pick<LiqView, 'liq' | 'stops'>): string => short ? shortKindName(curveOf(v)) : kindName(curveOf(v));
  return views.map((v, i) => i > 0 && views[i - 1]!.group === v.group ? kind(v) : `${groupName(v.group)} · ${kind(v)}`);
}
/** A kind's short name where its full one has no room: the parts of "Liq | Stops", so it is short in every language; the others as they are. */
export function shortKindName(curve: LiqCurve): string {
  const [liq, stops] = t('Liq | Stops').split('|').map(part => part.trim());
  return curve === 'liq' && liq ? liq : curve === 'stops' && stops ? stops : kindName(curve);
}
/**
 * Said where a split's columns share one scale (`sharedScale`), so a bar compares across them: in the column's tip and the levels control's
 * live line. Under the figures in the column's heading until 2026-12-03 (Karl: the heading read as a block of text).
 */
export function oneScaleWords(columns: number, coins: boolean): string {
  if (columns > 3) return coins ? t('All columns on one scale') : t('All columns on one dollar scale');
  return columns > 2 ? (coins ? t('All three columns on one scale') : t('All three columns on one dollar scale')) : coins ? t('Both columns on one scale') : t('Both columns on one dollar scale');
}
/**
 * The levels control's live line under a split: what each column holds, then what both share ("Left: Liquidations · Right: Stops ·
 * Profitable", "Left: Everyone · Right: Profitable · Curve: Liq + stops · TP curve on the left"; take profits are a dashed curve of their
 * own over each column's since 2026-11-30, bars from its edge before).
 */
export function pairSummary(p: LiqPair): string {
  // Side by side (2026-12-03): the groups in order, that each group's liquidations stand beside its stops, and the take profits.
  if (pairApart(p)) return [splitChoiceName(p.split), t('Liq | Stops'), ...(takesBeside(p.left) ? [ownTakes(p) ? t('TP curve') : t('TP curve on the left')] : [])].join(' · ');
  // Three columns: their names in order, then what they share (no words for a middle column).
  if (p.cols.length > 2) return [splitChoiceName(p.split), t('Curve: {what}', { what: kindName(curveOf(p.left)) }), ...(takesBeside(p.left) ? [t('TP curve')] : [])].join(' · ');
  const [left, right] = subNames(p);
  return [t('Left: {what}', { what: left }), t('Right: {what}', { what: right }),
    ...(traderSplit(p.split) ? [t('Curve: {what}', { what: kindName(curveOf(p.left)) })] : []),
    // Each column's own take profits (the profitable traders beside everyone else), or the left one's.
    ...(takesBeside(p.left) ? [ownTakes(p) ? t('TP curve') : t('TP curve on the left')] : []),
    ...(p.split === 'kinds' && p.left.group !== 'all' ? [groupName(p.left.group)] : [])].join(' · ');
}
/**
 * Everything a split draws, in words, for the button's tip and a screen reader. Without `takes` the take profits are left to a line of their
 * own (the column's tip says how they are drawn: `takesLeftOut`).
 */
export function pairDescription(p: LiqPair, takes = true): string {
  const tps = takes && takesBeside(p.left);
  if (pairApart(p)) return [t('Traders: {who}.', { who: splitChoiceName(p.split) }), t('Each group: liquidations beside stops.'),
    ...(tps ? [ownTakes(p) ? t('Take profits shown.') : t('Take profits shown on the left.')] : [])].join(' ');
  if (p.cols.length > 2) return [t('Traders: {who}.', { who: splitChoiceName(p.split) }), t('Curve: {what}.', { what: kindTitle(curveOf(p.left)) }), ...(tps ? [t('Take profits shown.')] : [])].join(' ');
  const left = p.split === 'kinds' ? kindTitle('liq') : groupTitle(p.left.group), right = p.split === 'kinds' ? kindTitle('stops') : groupTitle(p.right.group);
  return [t('Left column: {what}.', { what: left }), t('Right column: {what}.', { what: right }),
    ...(traderSplit(p.split) ? [t('Curve: {what}.', { what: kindTitle(curveOf(p.left)) })] : []),
    ...(tps ? [ownTakes(p) ? t('Take profits shown.') : t('Take profits shown on the left.')] : []),
    ...(p.split === 'kinds' ? [t('Traders: {who}.', { who: groupName(p.left.group) })] : [])].join(' ');
}
/**
 * The tip of the column's control under a drawn split, a line each: what the split draws, that its columns share one scale where they do
 * (`oneScaleWords`), how the take profits are drawn where they show (`takesLeftOut`), and what a press does. The heading said the two middle
 * lines under its figures until 2026-12-03.
 */
export function splitTip(p: LiqPair, coins: boolean, shared: boolean, takesSame = false, counted = false): string {
  return [pairDescription(p, false), ...(shared ? [oneScaleWords(pairColumns(p).length, coins)] : []), ...(takesBeside(p.left) ? [takesLeftOut(takesSame)] : []), ...(counted ? [takesCounted()] : []),
    t('Press to choose what the levels show.')].join('\n');
}
/** The tip of the button over one column: what the column draws (`said`), how the take profits are drawn where they show beside it, and what a press does. */
export const columnTip = (view: LiqView, said: string, takesSame = false, counted = false): string => [said, ...(takesBeside(view) ? [takesLeftOut(takesSame)] : []), ...(counted ? [takesCounted()] : []), t('Press to choose what the levels show.')].join(' ');
/**
 * Said in the column's heading (or on the Liq tab) when a split has no room for its two columns: that, and what is drawn instead
 * ("Too narrow to split: Liq + stops"). Liquidations beside stops fall back to the two added up, as with no split; everyone beside the
 * profitable traders to everyone's.
 */
export const narrowNote = (what: string): string => t('Too narrow to split: {what}', { what });
/**
 * The same of a split: what it falls back to (liq-view.ts `narrowView`), the two kinds added up or everyone's; under side by side with room
 * for the groups alone (`drawn`, its `whole`: 2026-12-03), the groups with their kinds added up ("Too narrow to split: Everyone | +PnL ·
 * Liq + stops").
 */
export const narrowFor = (p: Pick<LiqPair, 'split'>, drawn: Pick<LiqPair, 'split'> | null = null): string =>
  narrowNote(drawn ? `${splitName(drawn.split)} · ${kindName('both')}` : p.split === 'kinds' ? kindName('both') : groupName('all'));
/**
 * Said where three columns are drawn as one series because they belong to the map's liquidation column (the Liq tab, the stripe), not for
 * want of room there (Sol, review 2026-11-27: the tab said "Too narrow to split" on a wide screen).
 */
export const mapOnlyFor = (): string => t('Three columns on the map only: {what}', { what: groupName('all') });
/** The Depth pane's word on a split of traders: it draws everyone's levels (liq-view.ts `depthView`), as one series. */
export const depthUnderSplit = (split: LiqSplit): string => t('Under {split} the Depth pane draws everyone\'s levels.', { split: splitChoiceName(split) });
/**
 * The levels control's action giving each column of a split a Depth pane of its own (depth-copies.ts `columnPanes`): the columns named as the
 * split names them, traders by their group, Liquidations | Stops by their kind ("Add Depth panels for +PnL and −PnL").
 */
export function columnPanesLabel(views: readonly LiqView[], split: LiqSplit): string {
  const names = views.map(v => traderSplit(split) ? groupName(v.group) : kindName(curveOf(v)));
  return names.length === 1 ? t('Add a Depth panel for {name}', { name: names[0]! }) : t('Add Depth panels for {names}', { names: nameList(names) });
}
/** Said where more Depth panes would go past the most there may be (depth-copies.ts `DEPTH_PANES_MAX`). */
export const depthPanesFull = (n: number): string => t('At most {n} Depth panels: close one first.', { n });
/** The take profits' caption on the stripe under a split: whose they are. */
export const takesOf = (group: LiqView['group']): string => `${t('Take profits')} · ${groupName(group)}`;

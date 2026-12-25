/**
 * What the levels show (Plus, 2026-11-17; three switches since 2026-11-19): one choice for the whole page, kept in `LiqLevelSettings`
 * (`liq`, `stops`, `takes`, at least one on, `group`, and `split`). The free view is liquidations of all traders; every other choice is Plus.
 * Without Plus the page draws the free view and keeps the choice, which comes back with Plus (`effectiveView`). The group is every kind's:
 * the profitable traders' liquidations, stops and take profits each come from files of their own, never everyone's under their name.
 *
 * A split (2026-11-19) draws the liquidation column as two sub-columns (`splitPair`): liquidations beside stops, or everyone beside the
 * profitable traders. The stripe gives each column a lane of its own beside a drawn split (liq-split.ts `stripePlan`). Everywhere else that
 * draws one series (the stripe beside a column too narrow to split everyone beside the profitable traders, such a column itself) draws the
 * left column's set (`effectiveView`): the page's one series. The Depth pane is not split at all: it draws the choice as with no split
 * (`depthView`, owner's rule of 2026-11-20).
 */
import { t } from './i18n.ts';
import { plus, plusEnt } from './plus/pass.ts';
import { PLUS_ENT, plusFree, plusTiers } from './plus/config.ts';
import { replaying } from './replay/clock.ts';
import { splitFor, splitGroups, traderSplit, traderSplitOf, type LiqGroup, type LiqLevelSettings, type LiqScale, type LiqSplit, type TraderSplit } from './liq-url.ts';

export interface LiqView { liq: boolean; stops: boolean; takes: boolean; group: LiqGroup }
/** The parts of the setting a view is made of (a choice from before the split reads as none, from before side by side as added up). */
export type LiqChoice = Pick<LiqLevelSettings, 'liq' | 'stops' | 'takes' | 'group'> & { split?: LiqSplit; apart?: boolean; scale?: LiqScale } & Partial<Pick<LiqLevelSettings, 'column' | 'laneGroups' | 'laneStrength' | 'takesScale' | 'barLength' | 'laneShading'>>;
/** What everyone sees without Plus. */
export const FREE_VIEW: LiqView = Object.freeze({ liq: true, stops: false, takes: false, group: 'all' });

/** The split a choice draws: none without Plus, else the saved one where its kinds allow it (`splitFor`). */
export const effectiveSplit = (s: LiqChoice, plusOn: boolean): LiqSplit => plusOn ? splitFor(s.split ?? 'none', s) : 'none';

/**
 * The two sub-columns of a split: liquidations then stops, both of the chosen traders (take profits go with the left one); everyone's then
 * the profitable traders', both of the chosen kinds (take profits with the left one, everyone's); or the profitable traders' then everyone
 * else's (`pnl`), both of the chosen kinds, each column with its own take profits (two groups apart: the left's alone would hide the right's);
 * everyone's then everyone else's (`groupsLosing`, 2026-12-03) as everyone's beside the profitable traders'; all three; and under side by
 * side (`apart`) each of those groups' liquidations then its stops (`whole` the groups added up). Null where nothing is split.
 */
export interface LiqPair {
  split: Exclude<LiqSplit, 'none'>;
  /** The columns left to right (2026-12-03): two, three (Everyone | +PnL | −PnL), or under side by side two a group (`whole`). */
  cols: LiqView[];
  /** The first column and the last (`cols`' ends), which the stripe's two lanes and the source's own and right sets are named by. */
  left: LiqView; right: LiqView;
  /** The scale chosen for the columns where it is not the split's own rule (`LiqScale`, read by `sharedScale`); absent for that rule. */
  scale?: Exclude<LiqScale, 'auto'>;
  /**
   * Under side by side (a split of traders with liquidations and stops on and `apart`, 2026-12-03, the Plus column builder): the same split
   * with each group added up, which a column without room for every column draws and the stripe's lanes always do (`cols` are then each group's
   * liquidations, then its stops, group by group). Absent otherwise.
   */
  whole?: LiqPair;
}
/** A split of these columns, left to right (two or more), on `scale`; under side by side, `whole` the groups added up. */
export const pairOf = (split: Exclude<LiqSplit, 'none'>, cols: LiqView[], scale: LiqScale = 'auto', whole?: LiqPair): LiqPair =>
  ({ split, cols, left: cols[0]!, right: cols[cols.length - 1]!, ...(scale !== 'auto' ? { scale } : {}), ...(whole ? { whole } : {}) });
export function splitPair(s: LiqChoice, plusOn: boolean): LiqPair | null {
  const split = effectiveSplit(s, plusOn), scale = s.scale ?? 'auto';
  if (split === 'kinds') return pairOf(split, [{ liq: true, stops: false, takes: s.takes, group: s.group }, { liq: false, stops: true, takes: false, group: s.group }], scale);
  if (!traderSplit(split)) return null;
  // The groups left to right (liq-url.ts `splitGroups`): under all three everyone's on the left (the source's own view), the +PnL traders' in
  // the middle (a set of its own), everyone else's on the right (the source's right column: its files are every column's, and its snapshot the
  // oldest of the three, so the candles reach back to it). Take profits with each group where the groups are split by their PnL (the +PnL
  // traders beside everyone else, all three: the left's alone would hide the right's); beside one part of everyone, with everyone's alone.
  const groups = splitGroups(split), own = split === 'pnl' || split === 'cohorts', takesOf = (i: number): boolean => s.takes && (own || i === 0);
  const whole = pairOf(split, groups.map((group, i): LiqView => ({ liq: s.liq, stops: s.stops, takes: takesOf(i), group })), scale);
  if (!(s.apart && s.liq && s.stops)) return whole;
  // Side by side: each group's liquidations (with its take profits) then its stops.
  return pairOf(split, groups.flatMap((group, i): LiqView[] => [{ liq: true, stops: false, takes: takesOf(i), group }, { liq: false, stops: true, takes: false, group }]), scale, whole);
}
/** A split's columns left to right: two, or three (Everyone | +PnL | −PnL). */
export const pairColumns = (p: Pick<LiqPair, 'cols'>): LiqView[] => p.cols;
/** Whether each column of a split draws its own take profits (the profitable traders beside everyone else), not the left one alone. */
export const ownTakes = (p: LiqPair): boolean => p.split === 'pnl' || p.split === 'cohorts';
/**
 * Whether a split's columns share one dollar scale (a bar compares across the divider): unless each its own was chosen (`LiqScale` `own`), every
 * split, everyone beside one part of everyone (Everyone | +PnL, Everyone | −PnL) too since 2026-12-09 (Karl: one for all "gives a good intuition
 * about how big they are"; until then those two drew each column on its own, everyone's being larger).
 */
export const sharedScale = (p: Pick<LiqPair, 'split' | 'scale'>): boolean => p.scale !== 'own';
/** Whether a split sets each group's liquidations beside its stops (side by side, 2026-12-03): its columns are two a group. */
export const pairApart = (p: Pick<LiqPair, 'whole'>): boolean => !!p.whole;
/**
 * What a split draws as one series: where it has no room for its columns (a narrow map, a narrow Liq tab), on the stripe without room for
 * two lanes, by the seam and in the Depth pane. Liquidations beside stops: the two added up, as with no split; a split of traders: everyone's
 * chosen kinds (the saved Traders value is not drawn, nor written: it waits for the split to go back to none), which for the profitable
 * traders beside everyone else is the two columns added up; under side by side every kind its columns draw. Never anything that is switched
 * on left out.
 */
export function narrowView(p: LiqPair): LiqView {
  if (p.split === 'kinds') return { liq: true, stops: true, takes: p.left.takes, group: p.left.group };
  return { liq: p.cols.some(c => c.liq), stops: p.cols.some(c => c.stops), takes: p.cols.some(c => c.takes), group: 'all' };
}
/**
 * The groups the profiles show, in `LIQ_GROUPS`' order: a split of traders' groups (liq-url.ts `splitGroups`), else the one group. Whatever
 * the liquidation column's switch says: switched off they wait for it.
 */
export function shownGroups(s: LiqChoice): LiqGroup[] {
  const split = s.split ?? 'none';
  return traderSplit(split) ? splitGroups(split) : [s.group];
}
/** The groups the map's lanes show: their own (`laneGroups`, none of them where the lanes are off), else the profiles'. */
export const laneGroupsOf = (s: LiqChoice): readonly LiqGroup[] => s.laneGroups ?? shownGroups(s);
/** Whether a choice sets liquidations beside stops: one group's (`kinds`), or each group's under a split of traders (`apart`). */
export const sideBySide = (s: LiqChoice): boolean => { const split = s.split ?? 'none'; return split === 'kinds' || (traderSplit(split) && !!s.apart); };
/** The choice's groups made these (one or more): their split, or the one group, liquidations beside stops as they were. */
export function withGroups(s: LiqChoice, groups: readonly LiqGroup[]): { group?: LiqGroup; split: LiqSplit; apart: boolean } {
  const split = traderSplitOf(groups), side = sideBySide(s);
  return split ? { split, apart: side } : { group: groups[0]!, split: side ? 'kinds' : 'none', apart: false };
}
/** The choice as the map's lanes draw it (2026-12-07, chosen apart from the profiles): its own groups where it has any, else as it is. */
export const laneChoice = (s: LiqChoice): LiqChoice => s.laneGroups?.length ? { ...s, ...withGroups(s, s.laneGroups) } : s;

/** The same pair, the same key (the scale chosen included: it draws the bars again). */
export const pairKey = (p: LiqPair | null): string => p ? `${p.split}|${p.cols.map(viewKey).join('|')}${p.scale ? `|${p.scale}` : ''}` : '';

/**
 * What the curve adds up (the same names as `LevelsKind` in liq-levels.ts): the liquidations, the stops, both (Liq + stops), or the take
 * profits, which have a curve only when they are on alone; with liquidations or stops they are bars of their own beside it (`takesBeside`).
 */
export type LiqCurve = 'liq' | 'stops' | 'both' | 'takes';
export const curveOf = (v: Pick<LiqView, 'liq' | 'stops'>): LiqCurve => v.liq && v.stops ? 'both' : v.liq ? 'liq' : v.stops ? 'stops' : 'takes';
/** Whether take profits are drawn beside the curve as bars of their own: on with liquidations or stops (alone they are the curve). */
export const takesBeside = (v: Pick<LiqView, 'liq' | 'stops' | 'takes'>): boolean => v.takes && (v.liq || v.stops);
/** Whether the view needs the stop and take-profit file: stops or take profits are on. */
export const ordersShown = (v: Pick<LiqView, 'stops' | 'takes'>): boolean => v.stops || v.takes;
/**
 * The family a group's stops and take profits come from, named in every key made from them so no two families share a drawing: everyone's
 * file, the profitable traders' own, or the −PnL traders' (everyone's less the profitable traders': liq-levels.ts `subtractTriggers`,
 * liq-history.ts `subtractRows`).
 */
export function ordersFamilyOf(group: LiqGroup): 'orders' | 'orderGroups' | 'orderLosing' {
  switch (group) {
    case 'all': return 'orders';
    case 'profitable': return 'orderGroups';
    case 'losing': return 'orderLosing';
  }
}

/** Whether a choice is the free view (anything else is Plus, a split included). */
export const isFreeChoice = (v: LiqChoice): boolean => v.liq && !v.stops && !v.takes && v.group === 'all' && splitFor(v.split ?? 'none', v) === 'none';

/**
 * What is drawn as one series, the source's own view (liq-levels.ts `ensure`): the choice with Plus, the free view without it; under
 * liquidations beside stops the left column's set (`splitPair`), which the stripe's left lane draws; under a split of traders everyone's
 * (`narrowView`: the left column's set under Everyone | +PnL, Everyone | −PnL and all three, the two columns added up under the profitable
 * traders beside everyone else, whose left column is a set of its own, the source's `setOf`; under side by side every kind on). Not the Depth
 * pane's: `depthView`.
 */
export function effectiveView(s: LiqChoice, plusOn: boolean): LiqView {
  if (!plusOn) return FREE_VIEW;
  const pair = splitPair(s, plusOn);
  return pair ? (pair.split === 'kinds' ? pair.left : narrowView(pair)) : { liq: s.liq, stops: s.stops, takes: s.takes, group: s.group };
}
/**
 * What the Depth pane draws (owner's rule, 2026-11-20): Split is the liquidation column's and the stripe's choice, never the Depth pane's, which
 * draws the choice as with no split: Liquidations | Stops as Liq + stops (the kinds that are on, of the chosen traders), and Everyone |
 * Profitable as everyone's levels of the chosen kinds (the saved Traders value is not drawn, nor written). Only the split in force counts: one
 * kept while a kind it needs is off draws as none. The free view without Plus. Its bands, header, table, Range summary and levels button follow it.
 */
export function depthView(s: LiqChoice, plusOn: boolean): LiqView {
  if (!plusOn) return FREE_VIEW;
  return { liq: s.liq, stops: s.stops, takes: s.takes, group: traderSplit(effectiveSplit(s, plusOn)) ? 'all' : s.group };
}

/** A saved Plus choice that is not drawn (no Plus here): the controls say it is kept and comes back with Plus. */
export const heldBack = (s: LiqChoice, plusOn: boolean): boolean => !plusOn && !isFreeChoice(s);

/** The same view, the same key: caches and snapshots of what is drawn are made again under another. */
export const viewKey = (v: LiqView): string => `${v.liq ? 1 : 0}${v.stops ? 1 : 0}${v.takes ? 1 : 0}|${v.group}`;

/** What the curve adds up, as the column's button and the levels control say it. */
export function kindName(curve: LiqCurve): string {
  return curve === 'stops' ? t('Stops') : curve === 'both' ? t('Liq + stops') : curve === 'takes' ? t('Take profits') : t('Liquidations');
}
/** The same in a readout or a note. */
export function kindTitle(curve: LiqCurve): string {
  return curve === 'stops' ? t('Stop levels') : curve === 'both' ? t('Liquidation and stop levels') : curve === 'takes' ? t('Take-profit levels') : t('Liquidation levels');
}
/** A group's short name, for a button and a menu. */
export function groupName(group: LiqGroup): string {
  switch (group) {
    // Everyone, not All: the word for all traders agrees with the traders in every language (French Tous, not the feminine Toutes of All).
    case 'all': return t('Everyone');
    case 'profitable': return t('+PnL');
    // A minus sign (U+2212), as wide as the plus of +PnL, not a hyphen.
    case 'losing': return t('−PnL');
  }
}
/** A group's name in a readout or a note. */
export function groupTitle(group: LiqGroup): string {
  switch (group) {
    case 'all': return t('All traders');
    case 'profitable': return t('+PnL traders');
    case 'losing': return t('−PnL traders');
  }
}

/**
 * What a view is called in a readout: what its curve adds up, then its group where one applies and is not everyone, then the take profits
 * where they are drawn beside the curve ("Liquidation levels · Profitable traders · Take profits"), as parts joined by a middle dot.
 */
export function viewParts(v: LiqView): string[] {
  return [kindTitle(curveOf(v)), ...(v.group !== 'all' ? [groupTitle(v.group)] : []), ...(takesBeside(v) ? [t('Take profits')] : [])];
}

/** The levels control's live line: what the curve adds up, the take profits' dashed curve over it (bars before 2026-11-30), whose ("Curve: Liq + stops · TP curve · Profitable"). */
export function levelsSummary(v: LiqView): string {
  return [t('Curve: {what}', { what: kindName(curveOf(v)) }), ...(takesBeside(v) ? [t('TP curve')] : []), ...(v.group !== 'all' ? [groupName(v.group)] : [])].join(' · ');
}
/** Everything a view draws, in words, for a tip and an accessible description ("Curve: Liquidation and stop levels. Take profits shown. Traders: Everyone."). */
export function levelsDescription(v: LiqView): string {
  return [t('Curve: {what}.', { what: kindTitle(curveOf(v)) }), ...(takesBeside(v) ? [t('Take profits shown.')] : []), t('Traders: {who}.', { who: groupName(v.group) })].join(' ');
}

let plusOnHeld: boolean | null = null, entHeld: { ent: number; until: number; at: number } | null = null;
// Told before any pane is (they import this module): a pane told of a change reads the new value, never the one before it.
plus().subscribe(() => { plusOnHeld = null; entHeld = null; });
/**
 * Whether Plus is in force in this browser, kept from the membership's own announcements (`plus().on` reads the pass each time it is asked,
 * too much for every frame). A pass that runs out unannounced is told within a minute (`Plus.tick`).
 */
export function plusOn(): boolean {
  if (plusFree()) return true;
  plusOnHeld ??= plus().on;
  return plusOnHeld;
}

/**
 * The comparison under the tiers (`PLUS_TIERS`, 2026-12-02): trader groups side by side (Everyone | +PnL, +PnL | −PnL, all three) are Plus, a
 * pass of level 10 or more (`plusEnt`); liquidations beside stops and every single group stay free, and so does the Depth pane. Whether it is
 * locked here: the level read from the pass is kept until the membership changes or that pass stops counting (`Plus.passEnds`), whichever
 * comes first, so a pass that runs out unannounced (no renewal reached) locks the next frame and the next press, not the next minute's tick
 * (Sol, P2-8). A clock set back behind the moment it was read reads it again (Sol r2, P3-6: a pass counting again stayed locked).
 */
export function compareLocked(now: number = Date.now()): boolean {
  if (!plusTiers()) return false;
  if (!entHeld || now >= entHeld.until || now < entHeld.at) {
    const ent = plusEnt(now);
    entHeld = { ent, until: ent >= PLUS_ENT ? plus().passEnds ?? now : Infinity, at: now };
  }
  return entHeld.ent < PLUS_ENT;
}
/** The left column's group of a split of traders: everyone's, but the +PnL traders' under +PnL | −PnL. */
export const leftGroup = (split: TraderSplit): LiqGroup => split === 'pnl' ? 'profitable' : 'all';
/** Whether a choice compares groups: several in the profiles, or other ones on the map's lanes (2026-12-07). */
const compared = (s: LiqChoice): boolean => new Set([...shownGroups(s), ...laneGroupsOf(s)]).size > 1;
/**
 * The choice as drawn under the comparison lock (`locked`): a saved split of traders, whatever kinds are on, is its leftmost group alone (the
 * map's lanes' first, or the profiles' where the lanes are off), in both places, with no split, or under side by side that group's liquidations beside its stops, which are free (the setting keeps the split, which comes
 * back with Plus); anything else as it is. Only ever what is drawn, never what is saved.
 */
export function lockedChoice(s: LiqChoice, locked: boolean): LiqChoice {
  if (!locked || !compared(s)) return s;
  const off = s.laneGroups?.length === 0, group = (off ? shownGroups(s) : laneGroupsOf(s))[0]!;
  return { liq: s.liq, stops: s.stops, takes: s.takes, group, split: sideBySide(s) && s.liq && s.stops ? 'kinds' : 'none', ...(s.scale ? { scale: s.scale } : {}), ...(off ? { laneGroups: [] } : {}) };
}
/**
 * Said where a saved split of traders is drawn as its left group (the comparison lock): "Comparing groups is part of Plus: +PnL"; null
 * otherwise. Not "side by side" (2026-12-03): liquidations side by side with stops stay free under the lock.
 */
export function lockedNote(s: LiqChoice, locked: boolean = compareLocked()): string | null {
  return locked && compared(s) ? t('Comparing groups is part of Plus: {what}', { what: groupName(lockedChoice(s, true).group) }) : null;
}

/**
 * The split a page takes by itself while nobody has chosen whose levels to show (`AppState.levelsPicked`), or null to leave it: on a phone in the
 * hand (`phone`) a member who may compare groups has all three (Karl, 2026-12-23: +PnL, −PnL and everyone "are extremely useful" there), and has
 * everyone's again once the membership is over, with no lock on what was never asked for. A computer and a tablet keep everyone's.
 */
export function givenSplit(s: LiqChoice, picked: boolean, phone: boolean, member: boolean): LiqSplit | null {
  if (picked || !phone) return null;
  const split = s.split ?? 'none';
  if (!member) return split === 'cohorts' ? 'none' : null;
  return split === 'none' && splitFor('cohorts', s) === 'cohorts' ? 'cohorts' : null;
}

/** What the page draws for these settings now, as one series (the left column's set under a split; its left group under the comparison lock). */
export const liveView = (s: LiqChoice): LiqView => effectiveView(lockedChoice(s, compareLocked()), plusOn());
/** What the Depth pane draws for these settings now (`depthView`: the comparison lock leaves it as it is). */
export const liveDepthView = (s: LiqChoice): LiqView => depthView(s, plusOn());
/** The split the page draws for these settings now, where the room allows it, or null (none under the comparison lock for traders). */
export const liveSplit = (s: LiqChoice): LiqPair | null => splitPair(lockedChoice(s, compareLocked()), plusOn());
/** The same for the map's lanes, where they have groups of their own (`laneChoice`): the split they draw, and the one group's view. */
export const liveLaneSplit = (s: LiqChoice): LiqPair | null => splitPair(laneChoice(lockedChoice(s, compareLocked())), plusOn());
export const liveLaneView = (s: LiqChoice): LiqView => effectiveView(laneChoice(lockedChoice(s, compareLocked())), plusOn());
/** The split as chosen, whatever the comparison lock: the Depth pane's word under a split of traders (the Depth pane is not locked). */
export const chosenSplit = (s: LiqChoice): LiqPair | null => splitPair(s, plusOn());
/**
 * What the levels' source is asked to keep fresh for these settings now: the one series (`liveView`), a split's right column (or null), and
 * the columns drawn from sets of their own (`also`: the +PnL traders' under +PnL | −PnL and under all three), so that their snapshots count
 * where the candles that take levels away start (Sol, review 2026-11-27: a +PnL column a snapshot behind everyone's, before midnight UTC,
 * kept levels price had crossed). Every pane that asks (the map, the phone's Liq tab) asks through here, so they always ask for the same and
 * never take turns changing it.
 */
export function liveAsk(s: LiqChoice): { view: LiqView; right: LiqView | null; also: LiqView[]; warm: readonly LiqView[] } {
  // The right column is the stripe's right lane's: under side by side the groups added up (`whole`), whose columns a column without room for
  // every column draws, so they are asked for besides each group's liquidations and stops (2026-12-03).
  const view = liveView(s), pair = liveSplit(s), right = (pair?.whole ?? pair)?.right ?? null;
  const known = new Set([view, ...(right ? [right] : [])].map(viewKey)), also: LiqView[] = [];
  const add = (v: LiqView): void => { const key = viewKey(v); if (!known.has(key)) { known.add(key); also.push(v); } };
  if (pair) for (const col of [...pairColumns(pair), ...(pair.whole ? pairColumns(pair.whole) : [])]) add(col);
  // The map's lanes' own groups (`laneChoice`): every lane's set, and the groups added up where they have no room side by side.
  if (s.laneGroups?.length) {
    const lanes = liveLaneSplit(s);
    for (const v of lanes ? [...pairColumns(lanes), ...(lanes.whole ? pairColumns(lanes.whole) : []), narrowView(lanes)] : [liveLaneView(s)]) add(v);
  }
  // What a phone's Liq tab draws besides (its own columns: take profits alone side by side, each group's own take profits; its summary's set)
  // is drawn too: its files and its snapshots count where the candles that take levels away start (Sol, review 2026-11-29: a column drawn from
  // a file only kept loaded could keep an order price had crossed before midnight UTC).
  if (phoneDrawn) for (const v of phoneDrawn(s)) add(v);
  // Views active scripts read through `standing` (script/data.ts): added here so every pane's `ensure()` asks for the same set (never in replay).
  if (!replaying()) for (const v of scriptViews) add(v);
  return { view, right, also, warm: plusOn() ? warmViews : [] };
}

let phoneDrawn: ((s: LiqChoice) => readonly LiqView[]) | null = null;
/**
 * What a phone's Liq tab draws for a choice, set while it shows (main.ts: liq-chips.ts `phoneDrawnViews`) and null otherwise, read by every
 * pane's ask (`liveAsk`), so the map beside the tab (a phone held sideways) asks for the same and the two never take turns.
 */
export function setPhoneDrawn(views: ((s: LiqChoice) => readonly LiqView[]) | null): void { phoneDrawn = views; }

let scriptViews: readonly LiqView[] = [];
/** Views kept fresh for active scripts reading `standing`: set by the Scripts pane, read by every pane's `liveAsk()`. */
export function setScriptViews(views: readonly LiqView[]): void { scriptViews = views; }

let warmViews: readonly LiqView[] = [];
/**
 * The views whose files are kept loaded besides what is drawn (`liveAsk`'s `warm`, only ever asked for, never drawn or counted: liq-levels.ts
 * `ensure`): a phone's Liq tab sets every group's while it shows (liq-chips.ts `WARM_VIEWS`), so its buttons draw at once, and none otherwise.
 * One list for every pane that asks, so the map beside the tab (a phone held sideways) asks for the same.
 */
export function setWarmViews(views: readonly LiqView[]): void { warmViews = views; }

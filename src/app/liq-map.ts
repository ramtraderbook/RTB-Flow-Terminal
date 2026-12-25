/**
 * The Liquidations layer's own settings (the map's, apart from the levels column's; settings design of 2026-12-18 with Astra 6.3, Neon and
 * Fable over three rounds, HyperLiquidMap notes levels-full-resolution-2026-12-17.md): how the history is shaded, its Contrast and Colour
 * range, and what it shows: the kinds and traders of the levels column (Same as the levels column) or its own, and which sides.
 */
import type { LiqGap } from './panes/depth-gaps.ts';
import { t } from './i18n.ts';
import { LANE_SHADINGS, type LaneShading } from './liq-math.ts';
import { stretches, bucketsOf, LEVEL_STYLES, LIQ_CONTRAST, type LevelStyle, heatGrid, heatReading, ofLongs, type HeatGrid, type HeatInput, type HeatScaleUsed } from './liq-heat.ts';
import { BALANCED_RATIO, ratioWords } from './mirror.ts';
import { amount } from './units.ts';
import { clockYear } from './format.ts';
import type { InfoLine } from './infobox.ts';
import type { LiqRow } from './liq-rows.ts';
import { LIQ_GROUPS, liqLevelsUrl, traderSplit, type LiqGroup } from './liq-url.ts';
import { currentCoin } from './coin.ts';
import { BTC } from '../shared/coins.ts';
import { curveOf, effectiveSplit, FREE_VIEW, groupName, isFreeChoice, kindName, lockedChoice, takesBeside, type LiqChoice, type LiqCurve, type LiqView } from './liq-view.ts';
import { splitChoiceName } from './liq-words.ts';

/**
 * Whether the map has a liquidation heat map beside the order book's: for BTC, with the levels' service. Elsewhere there is one heat map and so no
 * choice (the Heatmap deck's Layer, a phone's keys), and the choice made on BTC waits for BTC (store.ts `#layerOnBtc`).
 */
export const liqMapHere = (coin: string = currentCoin().coin, service: boolean = !!liqLevelsUrl()): boolean => coin === BTC.coin && service;
/** The two heat maps' names, in the Heatmap deck, in a phone's Settings and on its map. */
export const LAYER_NAMES: readonly (readonly ['liquidity' | 'liquidation', string])[] = [['liquidity', t('Order book')], ['liquidation', t('Liquidations')]];
/** What the Layer choice is, said alike by the Heatmap deck's two buttons (toolbar.ts) and by a phone's key when it is held. */
export const layerTip = (): string => t('Layer drawn on the map: the order book, or the liquidation levels as they stood over time (HyperTracker\'s snapshots of Hyperliquid\'s BTC positions), with the kinds, traders and Scales chosen for the liquidation levels.');

/** Whose levels the map draws by side: both, the longs' alone or the shorts' alone (the take profits' too: whose positions they close). */
export type LiqSides = 'both' | 'longs' | 'shorts';
export const LIQ_SIDES: readonly LiqSides[] = ['both', 'longs', 'shorts'];
/** The kinds the map draws, one at a time as the levels control's curve adds them up: take profits only alone (they act the other way). */
export const MAP_KINDS: readonly LiqCurve[] = ['liq', 'stops', 'both', 'takes'];

export interface LiqMapSettings {
  /** Balanced, Steps or Local, the same rules as the column's lanes, chosen for the map alone. */
  shading: LaneShading;
  /** The layer's Contrast, -100 to 100, 0 as drawn (liq-heat.ts `contrastBend`). */
  contrast: number;
  /**
   * Colour range: false, Auto (the amounts the shades stand for follow the view, held while the chart is dragged); true, Hold (they stay as
   * they were when it was pressed). Let go when what is drawn changes: kind, traders (but not between +PnL and −PnL, which share a scale),
   * unit or the 4-hour rollups (heat-pane.ts).
   */
  hold: boolean;
  /** Same as the levels column: the map draws the column's kinds and traders (`liqMapShown`); off, its own `kind` and `group`. */
  same: boolean;
  /** The map's own kind and traders, drawn while `same` is off. */
  kind: LiqCurve; group: LiqGroup;
  /**
   * +PnL vs −PnL, drawn while `same` is off (Plus, `compareLocked`; Karl, 2026-12-22): everyone's levels as strong as ever, each in the colour of
   * the group that holds more of it (liq-heat.ts `whoHolds`). `group` waits under it, and is what is drawn where comparing is locked.
   */
  compare: boolean;
  /** Which sides are drawn, whatever `same` says (the column has no such choice). */
  sides: LiqSides;
  /** How strongly the map shows under the candles, 25 to 100 %; the key is not changed by it (the advisers: it is not part of the scale). */
  opacity: number;
  /** Compare over time: the whole view (amounts) or each moment (each snapshot against its own largest; liq-heat.ts `perMoment`). */
  across: LiqAcross;
  /** Longs and shorts: the longs and the shorts on one scale or each on its own (liq-heat.ts `eachSide`); with one side shown it has its own. */
  sideScale: LiqSideScale;
  /** How a level is drawn: Crisp, Soft, Bold or Plain (liq-heat.ts `GLOWS`); never what it stands for. */
  style: LevelStyle;
}
/**
 * Looks (the 2026-12-18 design, round 3): how strongly the map is drawn, never what it shows; each lets go of Hold (Colour range back to Auto).
 * Largest only's Contrast was chosen on 8787 between −80 and −100 as the design asked: −90.
 */
export type LiqLookScale = Pick<LiqMapSettings, 'shading' | 'contrast' | 'across' | 'sideScale'>;
/** A visitor's own look: its level style too, which the five leave as it is (none in a look saved before 2026-12-22: it leaves it too). */
export interface LiqSavedLook extends LiqLookScale { name: string; style?: LevelStyle }
export type LiqLookId = 'standard' | 'steps' | 'largest' | 'standouts' | 'longview';
export const LIQ_LOOKS: readonly { id: LiqLookId; scale: LiqLookScale }[] = [
  { id: 'standard', scale: { shading: 'balanced', contrast: 0, across: 'view', sideScale: 'shared' } },
  { id: 'steps', scale: { shading: 'steps', contrast: 0, across: 'view', sideScale: 'shared' } },
  { id: 'largest', scale: { shading: 'balanced', contrast: -90, across: 'view', sideScale: 'shared' } },
  { id: 'standouts', scale: { shading: 'local', contrast: 0, across: 'view', sideScale: 'shared' } },
  { id: 'longview', scale: { shading: 'balanced', contrast: 0, across: 'moment', sideScale: 'shared' } },
];
export const LIQ_SAVED_MAX = 6, LIQ_LOOK_NAME_MAX = 24;
/** The settings with a look's scaling, Hold let go. */
export const withLook = (m: LiqMapSettings, look: LiqLookScale & { style?: LevelStyle }): LiqMapSettings =>
  ({ ...m, shading: look.shading, contrast: look.contrast, across: look.across, sideScale: look.sideScale, style: look.style ?? m.style, hold: false });
/** The scaling the settings draw with, to save as a look. */
export const lookScaleOf = (m: LiqMapSettings): LiqLookScale => ({ shading: m.shading, contrast: m.contrast, across: m.across, sideScale: m.sideScale });
/** Whether the settings draw as a look does (under Local, Compare over time and Longs and shorts do nothing, so they are not compared). */
export const drawsAs = (m: LiqLookScale, look: LiqLookScale): boolean =>
  look.shading === m.shading && look.contrast === m.contrast && (m.shading === 'local' || (look.across === m.across && look.sideScale === m.sideScale));
/** The place of the saved look the settings are, its level style too; -1 for none. */
export const savedLookOf = (m: LiqMapSettings, saved: readonly LiqSavedLook[]): number => saved.findIndex(l => drawsAs(m, l) && (l.style === undefined || l.style === m.style));
/** The look the settings stand on: a saved look's place (`saved:2`; the visitor's own first), a preset's id, or null (their own). */
export function lookOf(m: LiqMapSettings, saved: readonly LiqSavedLook[] = []): string | null {
  const i = savedLookOf(m, saved);
  return i >= 0 ? `saved:${i}` : LIQ_LOOKS.find(l => drawsAs(m, l.scale))?.id ?? null;
}
export type LiqAcross = 'view' | 'moment';
export type LiqSideScale = 'shared' | 'each';
export const LIQ_ACROSS: readonly LiqAcross[] = ['view', 'moment'];
export const LIQ_SIDE_SCALES: readonly LiqSideScale[] = ['shared', 'each'];
export const LIQ_OPACITY = { min: 25, max: 100 } as const;
export const LIQ_MAP_DEFAULTS: LiqMapSettings = { shading: 'balanced', contrast: LIQ_CONTRAST.neutral, hold: false, same: true, kind: 'liq', group: 'all', compare: false, sides: 'both', opacity: LIQ_OPACITY.max, across: 'view', sideScale: 'shared', style: 'crisp' };

/** A saved or linked value, every field checked; anything else gets its default. */
export function readLiqMap(saved: unknown): LiqMapSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof LiqMapSettings, unknown>>, d = LIQ_MAP_DEFAULTS;
  const shading = LANE_SHADINGS.includes(s.shading as LaneShading) ? s.shading as LaneShading : d.shading;
  const c = typeof s.contrast === 'number' && Number.isFinite(s.contrast) ? Math.round(s.contrast) : d.contrast;
  const o = typeof s.opacity === 'number' && Number.isFinite(s.opacity) ? Math.round(s.opacity) : d.opacity;
  return {
    shading, contrast: Math.max(LIQ_CONTRAST.min, Math.min(LIQ_CONTRAST.max, c)), hold: s.hold === true, same: s.same !== false,
    kind: MAP_KINDS.includes(s.kind as LiqCurve) ? s.kind as LiqCurve : d.kind, group: LIQ_GROUPS.includes(s.group as LiqGroup) ? s.group as LiqGroup : d.group,
    compare: s.compare === true, sides: LIQ_SIDES.includes(s.sides as LiqSides) ? s.sides as LiqSides : d.sides, opacity: Math.max(LIQ_OPACITY.min, Math.min(LIQ_OPACITY.max, o)),
    across: LIQ_ACROSS.includes(s.across as LiqAcross) ? s.across as LiqAcross : d.across,
    sideScale: LIQ_SIDE_SCALES.includes(s.sideScale as LiqSideScale) ? s.sideScale as LiqSideScale : d.sideScale,
    style: LEVEL_STYLES.includes(s.style as LevelStyle) ? s.style as LevelStyle : d.style,
  };
}
/**
 * The visitor's own looks (`LIQ_SAVED_MAX` at most), a setting of their own (store.ts `liqLooks`): not the map's settings, so a layout, Reset map
 * or Undo never takes them away; read whole from a save, anything in it that is not a look left out.
 */
export const readLiqLooks = (saved: unknown): LiqSavedLook[] => Array.isArray(saved) ? saved.flatMap(readSavedLook).slice(0, LIQ_SAVED_MAX) : [];
/** A saved look as kept, or none where anything in it is not one. */
function readSavedLook(saved: unknown): LiqSavedLook[] {
  if (!saved || typeof saved !== 'object') return [];
  const l = saved as Partial<Record<keyof LiqSavedLook, unknown>>, name = typeof l.name === 'string' ? l.name.trim().slice(0, LIQ_LOOK_NAME_MAX) : '';
  if (!name || !LANE_SHADINGS.includes(l.shading as LaneShading) || typeof l.contrast !== 'number' || !Number.isFinite(l.contrast)) return [];
  if (!LIQ_ACROSS.includes(l.across as LiqAcross) || !LIQ_SIDE_SCALES.includes(l.sideScale as LiqSideScale)) return [];
  return [{ name, shading: l.shading as LaneShading, contrast: Math.max(LIQ_CONTRAST.min, Math.min(LIQ_CONTRAST.max, Math.round(l.contrast))), across: l.across as LiqAcross, sideScale: l.sideScale as LiqSideScale,
    ...(LEVEL_STYLES.includes(l.style as LevelStyle) ? { style: l.style as LevelStyle } : {}) }];
}

/** One kind of one group's levels, as a view. */
export const kindView = (kind: LiqCurve, group: LiqGroup): LiqView => ({ liq: kind === 'liq' || kind === 'both', stops: kind === 'stops' || kind === 'both', takes: kind === 'takes', group });

/** What the map draws for its settings and the column's (`liqMapShown`). */
export interface LiqMapShown {
  view: LiqView;
  /** The other PnL group, read for the scale +PnL and −PnL share; null under Everyone. */
  partner: LiqView | null;
  /** +PnL vs −PnL: `view` is everyone's, coloured by who holds more. */
  compare: boolean;
  /** What the column shows that the map does not draw, said after the map's name ("column shows +PnL | −PnL"); none when they agree. */
  asides: string[];
  /** Without Plus, the chosen kinds or traders the history keeps for Plus (the map then draws everyone's liquidations); else null. */
  heldNote: string | null;
}
/**
 * What the map draws. Same as the levels column: the column's kinds and traders as the column draws them (its left group under the tiers'
 * comparison lock). What the map cannot draw it says, never silently (the three advisers, round 3): a split of traders draws the traders
 * saved in the column (everyone's until another was picked, so the last single picture is kept), Liquidations | Stops draws them added up,
 * and take profits beside the curve are left out (they act the other way). Otherwise the map's own kind and traders. Without Plus everyone's
 * liquidations, with what is kept said.
 */
export function liqMapShown(m: LiqMapSettings, s: LiqChoice, plus: boolean, locked: boolean): LiqMapShown {
  const asides: string[] = [];
  let wanted: LiqView;
  if (m.same) {
    const col = lockedChoice(s, locked), split = effectiveSplit(col, plus);
    wanted = { liq: col.liq, stops: col.stops, takes: col.takes && !col.liq && !col.stops, group: col.group };
    if (traderSplit(split) || split === 'kinds') asides.push(t('column shows {split}', { split: splitChoiceName(split) }));
    if (takesBeside(col)) asides.push(t('column also shows take profits'));
  } else wanted = kindView(m.kind, m.group);
  if (!m.same && m.compare && plus && !locked) return { view: { ...wanted, group: 'all' }, partner: null, compare: true, asides, heldNote: null };
  if (!plus) {
    const groups = wanted.group !== 'all', kinds = wanted.stops || wanted.takes;
    const heldNote = isFreeChoice(wanted) ? null : kinds && groups ? t('Other kinds and trader groups in the history are part of Plus.') : groups ? t('Trader groups in the history are part of Plus.')
      : wanted.stops && wanted.takes ? t('Stops and take profits in the history are part of Plus.') : wanted.stops ? t('Stops in the history are part of Plus.') : t('Take profits in the history are part of Plus.');
    return { view: FREE_VIEW, partner: null, compare: false, asides: [], heldNote };
  }
  const other: LiqGroup | null = wanted.group === 'profitable' ? 'losing' : wanted.group === 'losing' ? 'profitable' : null;
  return { view: wanted, partner: other ? { ...wanted, group: other } : null, compare: false, asides, heldNote: null };
}

/**
 * What choosing a kind or traders in the map's own controls changes: the map's own choice, which ends Same as the levels column (a deliberate
 * change), keeping what it draws of the other; null when it is what is drawn already; 'plus' without Plus for a paid one (nothing changes and
 * matching stays: the press only opens the Plus panel). 'compare' is +PnL vs −PnL, 'plus' too where comparing is `locked`.
 */
export type MapTraders = LiqGroup | 'compare';
export const MAP_TRADERS: readonly MapTraders[] = [...LIQ_GROUPS, 'compare'];
export function pressMapShow(shown: Pick<LiqMapShown, 'view' | 'compare'>, change: { kind?: LiqCurve; group?: MapTraders }, plus: boolean, locked = false): Partial<LiqMapSettings> | 'plus' | null {
  const { view } = shown, was = tradersOf(shown), kind = change.kind ?? curveOf(view), who = change.group ?? was;
  if ((!plus && (kind !== 'liq' || who !== 'all')) || (who === 'compare' && locked)) return 'plus';
  if (kind === curveOf(view) && who === was) return null;
  return who === 'compare' ? { same: false, kind, compare: true } : { same: false, kind, group: who, compare: false };
}
/** Whose levels the map draws, as its Traders control names them. */
export const tradersOf = (shown: Pick<LiqMapShown, 'view' | 'compare'>): MapTraders => shown.compare ? 'compare' : shown.view.group;
export const tradersName = (who: MapTraders): string => who === 'compare' ? t('+PnL vs −PnL') : groupName(who);

/**
 * The snapshots both everyone's rows and the +PnL traders' hold (`createdAt`, with the same mark, both at true prices or neither), the second
 * placed where the first are: what comparing reads, so a snapshot only one list has never reads as the other group holding it all.
 */
export function pairRows(all: readonly LiqRow[], plus: readonly LiqRow[]): { all: LiqRow[]; plus: LiqRow[] } {
  const theirs = new Map(plus.map(r => [r.createdAt, r])), out: { all: LiqRow[]; plus: LiqRow[] } = { all: [], plus: [] };
  for (const row of all) {
    const p = theirs.get(row.createdAt);
    if (!p || p.mark !== row.mark || !p.cells !== !row.cells) continue;
    out.all.push(row); out.plus.push(p.asOf === row.asOf && p.fetchedAt === row.fetchedAt ? p : { ...p, asOf: row.asOf, fetchedAt: row.fetchedAt });
  }
  return out;
}

/** Which of the grid's arrays the sides keep (`HeatGrid.long` holds the levels below the price): null for both. */
export function keptArray(sides: LiqSides, takesAlone: boolean): 'long' | 'short' | null {
  if (sides === 'both') return null;
  return ofLongs('long', takesAlone) === (sides === 'longs') ? 'long' : 'short';
}
/** Clears the side Sides hides, so the scale and the pointer read the shown side alone (the spec: one side alone is scaled on that side). */
export function keepSides(grid: HeatGrid, sides: LiqSides, takesAlone: boolean): void {
  const kept = keptArray(sides, takesAlone);
  if (kept) (kept === 'long' ? grid.short : grid.long).fill(0);
}

/** What the layer was last drawn with (heat-pane.ts), for the deck's key: the scale, the shading drawn (and the one chosen), the view, the unit. */
export interface LiqScaleDrawn extends HeatScaleUsed {
  /** The shading drawn: Balanced where Local was chosen on the 4-hour rollups (`wide`). */
  shading: LaneShading; chosen: LaneShading;
  view: LiqView; coins: boolean; wide: boolean; takesAlone: boolean; contrast: number;
  /** Drawn on the scale Hold keeps (not the view's own). */
  held: boolean;
  sides: LiqSides;
  /** The PnL group whose levels the scale was pooled with (the other of +PnL and −PnL), or null. */
  pooled: LiqGroup | null;
  /** +PnL vs −PnL: the shades are everyone's amounts, the colours who holds more (liq-heat.ts `whoColours`). */
  compare: boolean;
  /** The map's name with what the column shows that it does not (`liqMapCaption`). */
  caption: string;
  /** Drawn each moment against its own largest (no amounts), and the sides each on their own scale (`short` then holds the shorts'). */
  moment: boolean; each: boolean;
  /** The picture's largest levels are drawn in their hot colour (true prices, any style but Plain): the key's ramps then end in it. */
  hot: boolean;
}

/** What the map draws, named the way the levels control names it ("Liquidations · Everyone"). */
export const liqMapName = (shown: Pick<LiqMapShown, 'view' | 'compare'>): string => t('{kind} · {who}', { kind: kindName(curveOf(shown.view)), who: tradersName(tradersOf(shown)) });
/**
 * The map's name and, in brackets, what the column shows that it does not: the pointer's first line, the key's tip, the panel. The name alone
 * on a map without a column (`bare`: a compact one's lanes say whose they are themselves).
 */
export const liqMapCaption = (shown: Pick<LiqMapShown, 'view' | 'compare' | 'asides'>, bare = false): string => shown.asides.length && !bare ? `${liqMapName(shown)} (${shown.asides.join('; ')})` : liqMapName(shown);

/** A Liquidations grid with only the sides shown (`keptSide` before normalization, `keepSides` as guard). */
export function sidesGrid(input: HeatInput, sides: LiqSides, takesAlone: boolean): HeatGrid {
  const g = heatGrid({ ...input, keptSide: keptArray(sides, takesAlone) });
  keepSides(g, sides, takesAlone);
  return g;
}

/** The picture the Liquidations layer drew last (heat-pane.ts), as much of it as the pointer's reading needs. */
export interface LiqHeatPicture {
  grid: HeatGrid; input: HeatInput; takesAlone: boolean; sides: LiqSides;
  /** The other PnL group on the shared scale; its grid is made only when first read while the picture is held (`liqMapReading`). */
  pool: { grid: HeatGrid | null; input: HeatInput; group: LiqGroup } | null;
  /** +PnL vs −PnL: the +PnL traders' grid of the same snapshots, in amounts; the −PnL traders' is everyone's less it. */
  plus?: HeatGrid | null;
  /** Where nothing could be recorded across the view (depth-gaps.ts `liqMapGaps`): a Range box says them. */
  gaps?: readonly LiqGap[];
}

/**
 * What the Liquidations layer reads under the pointer (`heatReading`): what the map draws, the snapshot standing there, its bucket at that
 * price, every amount between there and that snapshot's mark, and the side that leads as far from it; with the snapshot's mark, which the
 * price line reads from. On +PnL or −PnL's shared scale, unless comparing groups is locked (`locked`, liq-view's `compareLocked`), the other
 * group's bucket too and which holds more: only when the other group's snapshot there is the same one and the bucket on the same side, so
 * one snapshot time stands over both.
 */
export function liqMapReading(heat: LiqHeatPicture, drawn: LiqScaleDrawn | null, at: number, price: number, locked: boolean): { mark: number; lines: InfoLine[] } | null {
  const coins = !!heat.input.coins, r = heatReading(heat.grid, heat.input.edges, at, price, coins), kept = keptArray(heat.sides, heat.takesAlone);
  // One side shown: nothing is read on the other, nor weighed against it.
  if (!r || (kept && r.side !== kept)) return null;
  if (kept) r.other = 0;
  // Whatever the kind the longs' side sells (`ofLongs`: take profits alone stand the other way round).
  const sells = ofLongs(r.side, heat.takesAlone);
  const longs = t('Longs'), shorts = t('Shorts'), mine = sells ? longs : shorts, theirs = sells ? shorts : longs;
  const pool = heat.pool && drawn && !locked ? heat.pool : null;
  if (pool && !pool.grid) pool.grid = sidesGrid(pool.input, heat.sides, heat.takesAlone);
  const both = pool?.grid ? heatReading(pool.grid, pool.input.edges, at, price, coins) : null;
  // Comparing: the +PnL traders' part of it, and the rest of it, the −PnL traders'.
  const plus = heat.plus ? heatReading(heat.plus, heat.input.edges, at, price, coins) : null, ours = plus && plus.side === r.side ? Math.min(plus.bucket, r.bucket) : null;
  const pair = ours !== null ? { us: groupName('profitable'), mine: ours, them: groupName('losing'), bucket: r.bucket - ours }
    : pool && both && both.side === r.side && both.row.asOf === r.row.asOf ? { them: groupName(pool.group), us: groupName(drawn!.view.group), mine: r.bucket, bucket: both.bucket } : null;
  const lines: InfoLine[] = [...(drawn ? [{ text: drawn.caption, color: 'muted' as const }] : []),
    { text: t('Snapshot {time}', { time: clockYear(r.row.asOf) }), color: 'muted' },
    { label: pair ? `${mine} · ${pair.us}` : mine, text: amount(pair ? pair.mine : r.bucket), color: sells ? 'sell' : 'buy', bold: true }];
  if (pair) {
    lines.push({ label: `${mine} · ${pair.them}`, text: amount(pair.bucket), color: sells ? 'sell' : 'buy', ...(heat.plus ? { bold: true } : {}) });
    const said = groupLead(pair.us, pair.mine, pair.them, pair.bucket);
    if (said) lines.push({ text: said, color: 'muted' });
  }
  lines.push({ label: t('From the mark'), text: amount(r.toMark) });
  const [lead, lag] = r.toMark >= r.other ? [{ name: mine, usd: r.toMark }, { name: theirs, usd: r.other }] : [{ name: theirs, usd: r.other }, { name: mine, usd: r.toMark }];
  if (lead.usd > 0 && lag.usd > 0) lines.push({ text: lead.usd / lag.usd < BALANCED_RATIO ? t('About even') : t('{leader}: {ratio} as much as {other}', { leader: lead.name, ratio: ratioWords(lead.usd, lag.usd), other: lag.name }), color: 'muted' });
  return { mark: r.row.mark, lines };
}

/** Which of two groups holds more, in words (Karl: the leading side is named, its ratio at least 1); null where neither or only one holds any. */
export function groupLead(us: string, mine: number, them: string, theirs: number): string | null {
  if (!(mine > 0 && theirs > 0)) return null;
  const [a, b] = mine >= theirs ? [{ n: us, v: mine }, { n: them, v: theirs }] : [{ n: them, v: theirs }, { n: us, v: mine }];
  return a.v / b.v < BALANCED_RATIO ? t('About even') : t('{leader}: {ratio} as much as {other}', { leader: a.n, ratio: ratioWords(a.v, b.v), other: b.n });
}

/** What a Range box holds on the Liquidations layer: each side's levels inside it, on average over its snapshots, and what could not be read. */
export interface LiqBoxSum {
  /** The longs' levels whose bucket middles lie in the box, on average over the snapshots standing in its time (dollars, or coins). */
  long: number;
  short: number;
  /** +PnL vs −PnL: how much of both sides together is the +PnL traders'; the rest is the −PnL traders'. */
  plus?: number;
  /** The snapshots standing inside its time, the Plus gate and the clock applied. */
  snapshots: number;
  /** The view's recording gaps that reach into its time. */
  gaps: readonly LiqGap[];
  /** Part of its time is history older than this visitor's (Plus). */
  closed: boolean;
  coins: boolean;
  /** What the map shows (liquidations, stops, both, take profits) and its caption ("Liquidations · Everyone"). */
  kind: LiqCurve;
  caption: string;
  /** Which sides the map is showing ('both' when omitted). */
  sides?: LiqSides;
  /** What those gaps say, in the map's words (depth-gaps.ts `gapText`, set by the pane: the Range panel reads no pane). */
  unread?: readonly string[];
}

/**
 * A Range box on the Liquidations layer, read from the picture the map drew so the kind, the traders, the sides and the units follow it:
 * each snapshot's buckets overlapping [p0, p1] (weighted by overlap/span, matching how the map spreads them), summed per side, then averaged
 * over the snapshots standing in [t0, t1). Never the "from the mark" totals, never snapshots added together: a level that stood all along
 * counts once. Under take profits alone the longs' are above the mark (`ofLongs`).
 */
export function liqBoxSum(heat: LiqHeatPicture, t0: number, t1: number, p0: number, p1: number, drawn: LiqScaleDrawn | null = null): LiqBoxSum {
  const coins = !!heat.input.coins, kind: LiqCurve = drawn ? curveOf(drawn.view) : heat.takesAlone ? 'takes' : 'liq', caption = drawn?.caption ?? '', sides = heat.sides;
  const a = Math.min(t0, t1), b = Math.max(t0, t1), lo = Math.min(p0, p1), hi = Math.max(p0, p1);
  if (!(b > a) || !(hi > lo)) return { long: 0, short: 0, snapshots: 0, gaps: [], closed: false, coins, kind, caption, sides };
  const closedBefore = heat.input.closedBefore ?? -Infinity, closed = Number.isFinite(closedBefore) && closedBefore > a;
  const gaps = (heat.gaps ?? []).filter(g => g.to > a && g.from < b);
  const rows = heat.grid.rows, spans = heat.grid.spans ?? stretches(rows, heat.input.capMs, heat.input.now, heat.input.nextAsOf ?? null);
  const longArr: 'long' | 'short' = ofLongs('long', heat.takesAlone) ? 'long' : 'short', shortArr: 'long' | 'short' = longArr === 'long' ? 'short' : 'long';
  const wantLong = sides !== 'shorts', wantShort = sides !== 'longs';
  let long = 0, short = 0, plus = 0, snapshots = 0;
  const inBox = (row: LiqRow, of: 'long' | 'short'): number => {
    let v = 0;
    for (const x of bucketsOf(row, heat.input.edges, of, coins)) {
      const span = x.hi - x.lo, ov = Math.min(x.hi, hi) - Math.max(x.lo, lo);
      if (span > 0 && ov > 0) v += x.amt * (ov / span);
    }
    return v;
  };
  for (let k = 0; k < rows.length; k++) {
    const s = spans[k]!, from = Math.max(s.from, closedBefore, a), to = Math.min(s.to, heat.input.now, b);
    if (!(to > from)) continue;
    const row = rows[k]!;
    snapshots++;
    if (wantLong) long += inBox(row, longArr);
    if (wantShort) short += inBox(row, shortArr);
    // The pair's rows are the same snapshots, one for one (`pairRows`).
    const theirs = heat.plus?.rows[k];
    if (theirs) plus += (wantLong ? inBox(theirs, longArr) : 0) + (wantShort ? inBox(theirs, shortArr) : 0);
  }
  return { long: snapshots ? long / snapshots : 0, short: snapshots ? short / snapshots : 0, ...(heat.plus && snapshots ? { plus: plus / snapshots } : {}), snapshots, gaps, closed, coins, kind, caption, sides };
}

import { SIZE_EDGES } from '../../shared/footprint.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import { scaledUsd } from '../coin.ts';
import { t, tn } from '../i18n.ts';
import type { Print } from '../prints.ts';
import { sizeText } from '../sizes.ts';
import { BANDS, type HistoryModel } from './model.ts';

/**
 * A bar of the Flow history pane and the marks on the chart it is made of (Karl, 2026-12-13: the pane of everyone's trades is the one to connect
 * with the trade bubbles; pure, tests/app-flow-link.test.mts). A size row's bar is its candle's market orders of that size, and the Trades bubbles
 * are those same orders one by one, so a bar pointed at can light exactly its own: the same markets, the same candle, the same sizes, and only the
 * side pointed at where the two are drawn apart. The liquidations' bar lights its diamonds the same way. Two rows have nothing to light and say so:
 * orders under the smallest size the recording keeps one by one, and open interest, which is a change in what is held and not a trade.
 *
 * The chart draws the largest orders of its whole window, so over a day or two hardly any under a million dollars are among them: pointing at a bar
 * lights the largest of its own the page holds, drawn at rest or not (`FLOW_HOVER_MAX`), and clicking it reads the whole candle and lights more of
 * them (`FLOW_MORE_MAX`). Where none of a bar's marks are in view the others are not faded: a dark chart would say there had been no trades.
 *
 * A bar's orders are drawn whatever the Trades button says (Karl, 2026-12-15: "if trades are activated, or perhaps even if trades are deactivated,
 * just pop them out once while hovering and then make them disappear again"): with Trades off they show while the bar is pointed at or held and
 * nothing is faded for them, and the button's smallest size and side are for the trades it shows on its own, not for a bar that names its sizes.
 */
export interface FlowPick {
  /** `empty`: there was none of it in this candle, or the candle was not recorded, so no bar is drawn and nothing is missing from the chart. */
  kind: 'orders' | 'liquidations' | 'small' | 'oi' | 'empty';
  from: number; to: number;
  /** The sizes the row counts, in this coin's dollars: from `min` up to, not including, `max`. */
  min: number; max: number;
  /** The side pointed at where a row draws its two apart: what the orders did (a short liquidated is a forced buy). Null: both. */
  side: 'buy' | 'sell' | null;
  /** The markets the row adds up. */
  ids: readonly string[];
  /** Clicked: it stays, its candle's orders are read whole, and those not drawn at rest are drawn too. */
  held: boolean;
  /**
   * A row of the flow column and not a bar (cvd/row-pick.ts): all its orders over the column's window, read by `key`; where that window stands now,
   * which moves on while the pick stays the same one, and whether what the map shows of it is all of it.
   */
  row?: { readonly key: string; start: number; end: number; whole: boolean };
}

/** The most marks added to those drawn at rest, for a bar pointed at and for one clicked. */
export const FLOW_HOVER_MAX = 60, FLOW_MORE_MAX = 120;

/** The side a point `above` a row's middle line asks for at slot `i`: the one drawn there, or both where the row draws one bar or only one side has any. */
export function sideAt(model: Pick<HistoryModel, 'rows'>, row: number, i: number, above: boolean): 'buy' | 'sell' | null {
  const parts = model.rows[row]?.parts ?? [];
  const up = parts.find(p => p.side === 1)?.values[i] ?? NaN, down = parts.find(p => p.side === -1)?.values[i] ?? NaN;
  return up > 0 && down > 0 ? (above ? 'buy' : 'sell') : null;
}

/** The bar of row `row` at slot `i`, the candle starting at `from`. `markets`: those of the size rows; `liqMarkets`: those of the liquidations. */
export function pickOf(model: Pick<HistoryModel, 'rows' | 'sides'>, row: number, i: number, from: number, tfMs: number, side: 'buy' | 'sell' | null, markets: readonly string[], liqMarkets: readonly string[], held: boolean): FlowPick | null {
  const r = model.rows[row];
  if (!r) return null;
  const at = { from, to: from + tfMs, side, held };
  // Nothing of the side asked for, or of either: no bar, even where the other side has one.
  const sums = r.kind === 'size' ? model.sides[r.band!]! : null, bought = sums ? sums.buy[i]! : r.parts.find(p => p.side === 1)?.values[i] ?? NaN, sold = sums ? sums.sell[i]! : r.parts.find(p => p.side === -1)?.values[i] ?? NaN;
  // Open interest's change is of no side: its Buys and Sells have nothing, and neither has a candle without a reading or a change.
  const change = r.kind === 'oi' ? r.parts[0]?.values[i] ?? NaN : 0;
  if (r.kind === 'oi' ? side !== null || !Number.isFinite(change) || change === 0 : !(side !== 'sell' && bought > 0) && !(side !== 'buy' && sold > 0)) return { ...at, kind: 'empty', min: 0, max: 0, ids: [] };
  if (r.kind === 'liq') return { ...at, kind: 'liquidations', min: 0, max: Infinity, ids: liqMarkets };
  if (r.kind === 'oi') return { ...at, kind: 'oi', min: 0, max: 0, ids: [] };
  const [lo, hi] = BANDS[r.band!]!;
  return { ...at, kind: lo === 0 ? 'small' : 'orders', min: scaledUsd(SIZE_EDGES[lo]!), max: hi + 1 < SIZE_EDGES.length ? scaledUsd(SIZE_EDGES[hi + 1]!) : Infinity, ids: markets };
}

export const samePick = (a: FlowPick | null, b: FlowPick | null): boolean => a === b || (a !== null && b !== null
  && a.kind === b.kind && a.from === b.from && a.to === b.to && a.min === b.min && a.max === b.max && a.side === b.side && a.held === b.held
  && (a.ids === b.ids || (a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i]))));

/** Whether a market order is one of the bar's. */
export const isOrderOf = (pick: FlowPick, p: Pick<Print, 'id' | 't' | 'usd' | 'side'>): boolean => pick.kind === 'orders' && p.t >= pick.from && p.t < pick.to
  && p.usd >= pick.min && p.usd < pick.max && (pick.side === null || p.side === pick.side) && pick.ids.includes(p.id);

/** Whether a liquidation is one of the bar's: a long closed is a forced sale, a short closed a forced buy, as the row draws them down and up. */
export const isLiquidationOf = (pick: FlowPick, l: Pick<Liquidation, 'id' | 't' | 'side'>): boolean => pick.kind === 'liquidations' && l.t >= pick.from && l.t < pick.to
  && (pick.side === null || (l.side === 'long' ? 'sell' : 'buy') === pick.side) && pick.ids.includes(l.id);

/** What the chart found of a bar's marks: how many are lit, how many it knows of, what hides them, and how far a click's reading has come. */
export interface FlowLit {
  shown: number;
  /** How many the candle had in all; null until a click has read it whole. */
  of: number | null;
  /** The page may not have all of them: those lit are the largest of it. */
  more: boolean;
  /** Some of the bar's that are as large as those lit are out of the map's view, or may be: the lit are not its largest. */
  away: boolean;
  /** The liquidations' layer is off, or its smallest size, its side or the venues leave them all out. Never of orders, which need no layer. */
  hidden: 'off' | 'settings' | null;
  state: 'reading' | 'failed' | 'part' | 'ready';
  /** Of a row of the flow column: the size from which every one of its own is known (`more`: smaller ones are missing), and whether a shorter stretch would bring some of those. */
  row?: { floor: number; shorter: boolean;
    /** How many of those lit or not are in the map's view; those drawn are the ones that can be told apart. */
    within: number;
    /** They are some from everywhere in it (cvd/row-slices.ts), out of about so many. */
    about?: number;
    sums?: RowSummed };
}
/**
 * A row of the flow column drawn as its sums (cvd/row-sums.ts): the dollars each dot stands for, and why not as orders (`small`: none of its size is
 * recorded one by one; `bare`: those of most of the stretch are not; `none`: none here was large enough to be).
 */
export interface RowSummed { per: number; why: 'small' | 'bare' | 'none' }

/** What the pane's header says of the bar read: how much of it the chart shows, or why none of it ('': nothing to say). `keeps`: a click holds it (not a finger's tap). */
export function flowNote(pick: FlowPick, lit: FlowLit, keeps = true): string {
  if (pick.kind === 'empty') return '';
  if (pick.kind === 'small') return t('Orders under {size} are not recorded one by one, so none light up on the chart.', { size: `$${sizeText(pick.max)}` });
  if (pick.kind === 'oi') return t('Open interest has no marks on the chart.');
  const orders = pick.kind === 'orders', all = (): string => orders ? tn(lit.shown, '{n} order lit on the chart', '{n} orders lit on the chart') : tn(lit.shown, '{n} liquidation lit on the chart', '{n} liquidations lit on the chart');
  if (lit.hidden === 'off') return t('Liquidations is off, so these are not on the chart.');
  if (lit.hidden === 'settings') return t('The Liquidations settings leave these out.');
  if (!pick.held && lit.shown) {
    const said = orders && !lit.away && (lit.shown >= FLOW_HOVER_MAX || (lit.more && lit.shown > 1)) ? t('The largest {n} are lit on the chart.', { n: lit.shown }).replace(/[.。]$/, '') : all(); // its candle has more
    return keeps ? `${said} · ${t('click to keep')}` : said;
  }
  if (lit.state === 'reading') return t('Reading the market orders of this candle…');
  if (lit.state === 'failed') return t('The market orders of this candle could not be read.');
  // None held of a long candle, which only a click reads: a finger's tap, which does not, is told nothing rather than that there are none.
  if (!lit.shown) return lit.state === 'part' && !pick.held ? keeps ? t('None of these are drawn on the chart: click to show them.') : '' : t('None of these are in view on the chart.');
  if (lit.away || lit.shown === 1) return all();
  if (lit.state === 'part' || lit.of === null) return t('The largest {n} are lit on the chart.', { n: lit.shown });
  return lit.of > lit.shown ? t('The largest {n} of {m} are lit on the chart.', { n: lit.shown, m: lit.of }) : all();
}

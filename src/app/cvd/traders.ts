import type { InfoLine } from '../infobox.ts';
import { clock, price as fmtPrice } from '../format.ts';
import { t } from '../i18n.ts';
import { cellBought, cellOfGroup, cellSold } from '../live-flows.ts';
import { FLOW_SHORT_SHARE, flowLanes, slotCover, type FlowLane, type FlowSlot } from '../live-lanes.ts';
import { hlTag } from '../hl-sides.ts';
import { signedAmount, signedFigure, unitName } from '../units.ts';
import { laneRange, type Range } from './hero.ts';
import type { LaneLine } from './model.ts';
import type { TraderSplit } from './settings.ts';
import { rasterise } from './sizes.ts';
import { LABEL_LINE, labelHeight, leanTone, plainAmount, type FlowCursor, type FlowWindows, type LabelLine } from './text.ts';

/**
 * The flow column's By trader view (Karl, 2026-12-22: "we have the CVD flow panels ... ordered either by venue or by size. What if we add a couple more of
 * those, but based on the all-time PnL ... and also the same thing for the wallet size"): the running delta of what each HyperTracker group of traders
 * bought less what it sold at market on Hyperliquid BTC, from the minutes the Market orders pane draws as bars (live-flows.ts, live-lanes.ts). Pure
 * (tests/app-cvd-traders.test.mts); `panes/cvd-pane.ts` reads the files and draws it.
 *
 * - The top row is Everyone on Hyperliquid BTC, not the all-venue lines of the other views: the rows under it add up to it, bar by bar.
 * - Three choices (`TraderSplit`): +PnL and −PnL; the eight groups by all-time profit; the eight by account size. The takers in no group stand last in each.
 * - Every line starts at zero where the window begins, or at the first bar recorded in it. It breaks where nothing was recorded and goes on from where it stood.
 * - The rows share one scale: a dollar is as many px high in each (`traderRanges`), each row about its own middle, with its zero drawn. The top row has its own.
 * - Every figure is over the window drawn: there is no ranking window here.
 */
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** The bars a line may be read from, finest first; hours come from the hourly file. */
const STEPS: readonly number[] = [MIN, 5 * MIN, 15 * MIN, HOUR, 4 * HOUR, DAY];
/** The most bars a pixel column of the plot is read from (as cvd/sizes.ts). */
const BARS_PER_COLUMN = 2;
/** Minutes are read for a window of up to so long: the reader keeps eight day files, and a window of seven days touches at most eight. */
export const TRADER_MINUTES_MS = 7 * DAY;

/** The bars a window of `spanMs` over `columns` pixel columns is read from: the finest giving at most two a column, hours at least past seven days. */
export function traderStep(spanMs: number, columns: number): number {
  const most = Math.max(60, columns) * BARS_PER_COLUMN;
  return STEPS.find(s => (s >= HOUR || spanMs <= TRADER_MINUTES_MS) && spanMs / s <= most) ?? DAY;
}

/** The rows of a choice, top to bottom (the lanes of the Market orders pane without its Everyone, which is the top row here). */
export function traderLanes(split: TraderSplit, makers: boolean): FlowLane[] {
  return flowLanes(split !== 'sides', split === 'size' ? 'size' : 'pnl', makers).filter(l => l.id !== 'all');
}

/** A row: its group's name, its line, and what it bought and sold over the window in the page's units, with its share of all that traded. */
export interface TraderRow { key: string; name: string;
  /** The name where the whole one does not fit beside the lines ("$500K–1M" for "$500K–$1M account"). */
  short: string; muted: boolean; lane: LaneLine; share: number }
export interface TraderModel {
  t0: number; t1: number; columns: number; step: number;
  everyone: TraderRow; rows: TraderRow[];
  /** Whether any bar in the window was recorded. */
  drawn: boolean;
  /** Time inside the recording was not recorded, or a price for the coins is missing: the figures leave it out (≈). */
  short: boolean;
  /** Some of the window is in a file not read yet (or one that failed). */
  pending: boolean;
}

export interface TraderInput {
  /** The bars of `step` over the window, by time; one with nothing recorded is left out. */
  slots: readonly FlowSlot[]; step: number;
  t0: number; t1: number; columns: number;
  split: TraderSplit;
  /** Where the recording began (null: not known yet), the moment the files speak to, and whether they speak for a bar. */
  since: number | null; edge: number; knows: (t: number) => boolean;
  makers: boolean; coins: boolean;
}

export function buildTraderModel(input: TraderInput): TraderModel {
  const { t0, t1, columns, step, coins } = input, lanes = traderLanes(input.split, input.makers);
  const everyone: Pick<FlowLane, 'id' | 'name' | 'muted' | 'pick'> = { id: 'all', name: t('Everyone'), muted: false, pick: { kind: 'preset', group: 'all' } };
  const all = [everyone, ...lanes];
  const runs = all.map(() => ({ t: [] as number[], v: [] as number[], run: 0, buy: 0, sell: 0 }));
  const at = new Map(input.slots.map(s => [s.t, s] as const));
  let open = false, drawn = false, short = false, pending = false;
  for (let s = Math.floor(t0 / step) * step; s < t1; s += step) {
    const slot = at.get(s), cover = slotCover(s, step, slot?.coverMs ?? 0, input.since, input.edge, input.knows(s));
    if (!slot || !(slot.coverMs > 0)) {
      if (cover.state === 'pending' && s < input.edge) pending = true;
      if (cover.state === 'missing') short = true;
      if (open) { for (const r of runs) { r.t.push(s); r.v.push(NaN); } open = false; }
      continue;
    }
    if (cover.state === 'short' || cover.share < FLOW_SHORT_SHARE) short = true;
    // A minute that traded without a price adds nothing to the coins (`sumRows`): the figures are short of it.
    const cells = coins ? slot.coin : slot.usd;
    if (coins && cellBought(slot.usd.all) + cellSold(slot.usd.all) > 0 && !(cellBought(cells.all) + cellSold(cells.all) > 0)) short = true;
    // The bar under way ends at the moment the files speak to, never at its own end ahead of it.
    const from = Math.max(s, t0, input.since ?? -Infinity), end = Math.max(from, Math.min(s + step, input.edge, t1));
    all.forEach((lane, i) => {
      const r = runs[i]!, cell = cellOfGroup(cells, lane.pick), buy = cellBought(cell), sell = cellSold(cell);
      if (!open) { r.t.push(from); r.v.push(r.run); }
      r.run += buy - sell; r.buy += buy; r.sell += sell;
      r.t.push(end); r.v.push(r.run);
    });
    open = true; drawn = true;
  }
  const total = runs[0]!.buy + runs[0]!.sell;
  const rows = all.map((lane, i): TraderRow => {
    const r = runs[i]!, gross = r.buy + r.sell;
    return { key: lane.id, name: lane.name, short: lane.pick.kind === 'band' && lane.pick.split === 'size' ? hlTag(lane.pick.key) : lane.name, muted: lane.muted, share: total > 0 ? gross / total : 0,
      lane: { id: `trader:${lane.id}`, kind: 'perp', series: null, ...rasterise(r, { columns, t0, t1 }), before: 0, delta: r.buy - r.sell, gross, buy: r.buy, sell: r.sell, quiet: false } };
  });
  return { t0, t1, columns, step, everyone: rows[0]!, rows: rows.slice(1), drawn, short, pending };
}

/**
 * The rows' ranges, all as wide as the widest needs, so in rows of one height a dollar is as many px in each: a move of $2M looks a tenth of one of
 * $20M whoever made it. Each stands about the middle of its own line, zero always inside. Null for a row without a line.
 */
export function traderRanges(rows: readonly TraderRow[], floor: number): (Range | null)[] {
  const own = rows.map(r => laneRange(r.lane, true, floor));
  const widest = own.reduce((w, r) => r ? Math.max(w, r.hi - r.lo) : w, 0);
  return own.map(r => { if (!r) return null; const mid = (r.lo + r.hi) / 2; return { lo: mid - widest / 2, hi: mid + widest / 2 }; });
}

/* ----------------------------------------------------------------- words -- */

/** The figures are of less than the window: some of it was not recorded, or is in a file not read (yet). */
const partial = (model: Pick<TraderModel, 'short' | 'pending'>): boolean => model.short || model.pending;
const netLine = (row: TraderRow, short: boolean, bare: boolean): LabelLine => {
  const v = row.lane.delta;
  return { text: `${short ? '≈' : ''}${bare ? signedFigure(v) : signedAmount(v)}`, tone: leanTone(v), dot: 'perp' };
};
const pct = (share: number): string => `${Math.round(share * 100)}%`;

/** A row's label: the group, its net over the window drawn, its share of all that traded on Hyperliquid in it. */
export function traderRowLabel(row: TraderRow, model: Pick<TraderModel, 'drawn' | 'short' | 'pending'>, w: Pick<FlowWindows, 'bare'>, height: number): LabelLine[] {
  const head: LabelLine = { text: row.name, alt: row.short, tone: row.muted ? 'muted' : 'text', bold: true };
  if (!model.drawn) return [head];
  const lines = [head, netLine(row, partial(model), w.bare), { text: t('share {share}', { share: pct(row.share) }), alt: pct(row.share), tone: 'muted' as const }];
  return labelHeight(lines) <= height - 6 ? lines : lines.slice(0, 2);
}

/** The top row's label: whose trades these are (the other views' top row is every exchange's), the window, everyone's net over it. */
export function traderTopLabel(model: TraderModel, w: FlowWindows, height: number): LabelLine[] {
  const venue: LabelLine = { text: 'HYPERLIQUID', tone: 'text', bold: true, mark: 'hyperliquid' }, who: LabelLine = { text: model.everyone.name, tone: 'text' };
  if (!model.drawn) return [venue, who];
  const caption: LabelLine[] = w.caption.map((text, i) => ({ text, ...(w.caption.length === 1 && i === 0 ? { alt: w.length } : {}), tone: 'muted' }));
  const unit: LabelLine[] = w.bare ? [{ text: unitName(), tone: 'muted' }] : [], net = netLine(model.everyone, partial(model), w.bare);
  const steps = [[venue, who, ...caption, ...unit, net], [venue, who, ...unit, net], [venue, who, net]];
  return steps.find(lines => labelHeight(lines) <= Math.max(3 * LABEL_LINE, height - 6)) ?? steps[2]!;
}

/**
 * The legend of the phone's chart, which draws Everyone's line and the price over it: the top row's label and, under it, the price's short line with the
 * newest price, as `heroLabel` (text.ts) has it for the other two views. Null: there is no line to draw, and the price stands alone.
 */
export function traderHeroLabel(model: TraderModel | null, w: FlowWindows, price: number, height: number): LabelLine[] {
  const line: LabelLine[] = Number.isFinite(price) ? [{ text: fmtPrice(price), tone: 'text', swatch: 'price' }] : [];
  return [...(model ? traderTopLabel(model, w, height - line.length * LABEL_LINE) : []), ...line];
}
/** Everyone's net at a moment, as the phone's line under the header reads it out. */
export const everyoneNet = (model: Pick<TraderModel, 'short' | 'pending'>, net: number): string => `${partial(model) ? '≈' : ''}${signedAmount(net)}`;

/** The box under the pointer on a row or, `top`, on Everyone. */
export function traderHover(row: TraderRow, model: TraderModel, w: FlowWindows, cursor: FlowCursor | null, top: boolean): InfoLine[] {
  const about = partial(model) ? '≈' : '', tone = (v: number): InfoLine['color'] => v > 0 ? 'below' : v < 0 ? 'above' : 'text';
  const out: InfoLine[] = [{ text: `${row.name} · Hyperliquid BTC`, bold: true }, { text: w.range, color: 'muted' }];
  if (!model.drawn) return out;
  out.push({ label: t('Bought'), text: about + plainAmount(row.lane.buy) }, { label: t('Sold'), text: about + plainAmount(row.lane.sell) },
    { label: t('Net'), text: about + signedAmount(row.lane.delta), color: tone(row.lane.delta) });
  if (!top) out.push({ label: t('Share / traded'), text: `${(row.share * 100).toFixed(row.share < 0.1 ? 1 : 0)}% · ${plainAmount(row.lane.gross)}` });
  if (cursor) {
    const v = row.lane.last[cursor.column], held = v !== undefined && Number.isFinite(v);
    out.push({ text: clock(cursor.time, true), color: 'muted', rule: true }, { label: t('Net to cursor'), text: held ? about + signedAmount(v) : '–', color: held ? tone(v) : 'text' });
  }
  out.push({ text: top ? t('Market orders only, on Hyperliquid alone. The rows below add up to this one.')
    : row.muted ? t('Takers whose group is not known.') : t('Market orders only. One large wallet can be most of a group\'s flow.'), color: 'muted', wrap: true, rule: true });
  if (model.pending) out.push({ text: t('Some of this window is not read yet: the figures (≈) leave it out.'), color: 'muted', wrap: true });
  if (model.short) out.push({ text: t('Some of this window was not recorded: the figures (≈) leave it out.'), color: 'muted', wrap: true });
  return out;
}

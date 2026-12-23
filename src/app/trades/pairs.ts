import { cellBought, cellOfGroup, cellSold, type LiveFlowRow } from '../live-flows.ts';
import { FLOW_SHORT_SHARE, flowLanes, slotCover, type FlowSlot } from '../live-lanes.ts';
import type { TapeGap, TapeOrder } from '../trader-tape.ts';
import { GROUP_MS } from './settings.ts';
import { tierOf } from './style.ts';

/**
 * The Tape in two columns, +PnL and −PnL (Karl, 2026-12-22: "if one column started moving hard, it would be so obvious, even more obvious than on the
 * CVD"): the rows of its lists, as numbers. Each order: a list a column, each moving with its own orders alone. A block of time: a row a block, the two
 * sides beside each other. Blocks of whole minutes are the minutes the trader groups are counted in (live-flows.ts: back to 8 December, every size);
 * shorter ones are added up from the orders the page holds. Pure (tests/app-trader-pairs.test.mts); `panes/trades-traders.ts` draws it.
 */
/** 0: a trader ahead over all time, 1: one behind, 2: in no group. */
export const PLUS = 0, MINUS = 1, OTHER = 2;
export const sideOfTrader = (pnl: number): 0 | 1 | 2 => pnl < 0 ? OTHER : pnl < 4 ? PLUS : MINUS;
/** Whether a unit (seconds) is whole minutes, which the counted minutes make up. */
export const byMinutes = (unit: number): boolean => unit >= 60 && unit % 60 === 0;
/** A side of one group's block against the whole Tape's scale (`fullScale`): Hyperliquid's groups at their 99th percentile of 8–22 December ($6.3M a minute, $26M five, $54M fifteen). */
export const PAIR_SCALE = 0.06;

export interface PairFilter { minUsd: number; side: 'both' | 'buy' | 'sell'; group: boolean }
/** A row of Each order: one order, or those of one side in the same tenth of a second; or, with `gap`, where some may be missing. */
export interface PairRow { id: number; t: number; buy: boolean; usd: number; coins: number; count: number; pnl: number; size: number; gap: number | null }
export const rowPrice = (r: PairRow): number => r.usd / r.coins;

/** Each order's lists: the two columns' rows, oldest first, added to as orders are let out. */
export class PairRows {
  readonly rows: [PairRow[], PairRow[]] = [[], []];
  #slice: [number, number] = [NaN, NaN]; #gapTo = -Infinity;
  clear(): void { this.rows[0].length = 0; this.rows[1].length = 0; this.#slice = [NaN, NaN]; this.#gapTo = -Infinity; }
  add(orders: readonly TapeOrder[], from: number, to: number, gaps: readonly TapeGap[], f: PairFilter): void {
    for (let i = from; i < to; i++) {
      const o = orders[i]!, c = sideOfTrader(o.pnl);
      // A gap that lies before this order is said once, in both columns: neither may be whole there. (One under way comes with its beginning.)
      let step = 0;
      for (const g of gaps) if (g.from > this.#gapTo && g.from < o.t) {
        this.#gapTo = g.from;
        const id = o.n - 1 / (2 + step++); // rising, between this order and the one before it
        for (const list of this.rows) if (list.length) list.push({ id, t: g.from, buy: false, usd: 0, coins: 0, count: 0, pnl: -1, size: -1, gap: g.from });
        this.#slice = [NaN, NaN];
      }
      if (c === OTHER || o.usd < f.minUsd || (f.side !== 'both' && (f.side === 'buy') !== o.buy)) continue;
      const list = this.rows[c], last = list[list.length - 1], slice = Math.floor(o.t / GROUP_MS), coins = o.usd / o.price;
      if (f.group && last && last.gap === null && last.buy === o.buy && this.#slice[c] === slice) {
        last.usd += o.usd; last.coins += coins; last.count++;
        // Of several traders the box names a group only where they share it.
        if (last.pnl !== o.pnl) last.pnl = -1;
        if (last.size !== o.size) last.size = -1;
      } else list.push({ id: o.n, t: o.t, buy: o.buy, usd: o.usd, coins, count: 1, pnl: o.pnl, size: o.size, gap: null });
      this.#slice[c] = slice;
    }
  }
}

/**
 * The dollars a row's bar is full at in Each order, for the smallest order chosen: about the order one in ten is larger than, as the whole Tape's
 * (`orderBarFull`), of Hyperliquid's takers with a group over ten minutes of 22 December (their groups as of the 17th) ($46K of every order, $110K from $1K, $228K from $5K, $265K
 * from $10K, $515K from $25K). Its orders are larger than all venues' together, whose scale left one bar in five full.
 */
export const pairBarFull = (minUsd: number): number => minUsd < 1_000 ? 50_000 : minUsd < 5_000 ? 100_000 : minUsd < 25_000 ? 250_000 : minUsd < 100_000 ? 500_000 : Math.max(1_000_000, minUsd * 10);

/** A row's size tier, as Each order's of the whole Tape. */
export const pairTier = (usd: number, scale: (usd: number) => number, whale: number): number => tierOf(usd, scale, whale);

/** What a group bought and sold, in the page's units. */
export interface Pair { buy: number; sell: number; buyUsd: number; sellUsd: number; orders: number }
const none = (): Pair => ({ buy: 0, sell: 0, buyUsd: 0, sellUsd: 0, orders: 0 });
export const PAIR_NONE: readonly [Pair, Pair, Pair] = [none(), none(), none()];
/** The groups' trades between two moments, of the orders let out (`to` the playhead): what the head of each column says of the last minute. */
export function pairSums(orders: readonly TapeOrder[], out: number, from: number, to: number, coins: boolean): [Pair, Pair, Pair] {
  const sums: [Pair, Pair, Pair] = [none(), none(), none()];
  // A straggler stands among later ones: a little past the first that is too old.
  for (let i = out - 1, old = 0; i >= 0 && old < 200; i--) { const o = orders[i]!; if (o.t <= from) { old++; continue; } if (o.t <= to) into(sums[sideOfTrader(o.pnl)], o, coins); }
  return sums;
}
function into(p: Pair, o: TapeOrder, coins: boolean): void {
  const v = coins ? o.usd / o.price : o.usd;
  if (o.buy) { p.buy += v; p.buyUsd += o.usd; } else { p.sell += v; p.sellUsd += o.usd; }
  p.orders++;
}

/** A block: its start (ms), what each group did in it, whether it is under way, or short of something; or, with `gapTo`, a stretch nothing was recorded in. */
export interface PairBlock { t: number; groups: [Pair, Pair, Pair]; forming: boolean; partial: boolean; gapTo: number | null }

/** Blocks added up from the orders let out, oldest first: those with an order in them. The first is short unless the orders held begin with it. */
export function blocksOfOrders(orders: readonly TapeOrder[], out: number, unitMs: number, f: PairFilter, since: number, head: number, gaps: readonly TapeGap[], coins: boolean): PairBlock[] {
  const at = new Map<number, PairBlock>();
  for (let i = 0; i < out; i++) {
    const o = orders[i]!;
    if (o.usd < f.minUsd || (f.side !== 'both' && (f.side === 'buy') !== o.buy)) continue;
    const t = Math.floor(o.t / unitMs) * unitMs;
    let b = at.get(t);
    if (!b) at.set(t, b = { t, groups: [none(), none(), none()], forming: t + unitMs > head, partial: t < since || gaps.some(g => g.from < t + unitMs && g.to > t), gapTo: null });
    into(b.groups[sideOfTrader(o.pnl)], o, coins);
  }
  return [...at.values()].sort((a, b) => a.t - b.t);
}

/** What the three groups did in a row of the counted minutes (`cells` in the page's units, `usd` in dollars), or one side of it. */
export function pairsOfRow(cells: LiveFlowRow, usd: LiveFlowRow, side: PairFilter['side']): [Pair, Pair, Pair] {
  return PICKS.map((pick): Pair => {
    const v = cellOfGroup(cells, pick), d = cellOfGroup(usd, pick), buys = side !== 'sell', sells = side !== 'buy';
    return { buy: buys ? cellBought(v) : 0, sell: sells ? cellSold(v) : 0, buyUsd: buys ? cellBought(d) : 0, sellUsd: sells ? cellSold(d) : 0, orders: NaN };
  }) as [Pair, Pair, Pair];
}
const LANES = flowLanes(false, 'pnl', false), PICKS = (['plus', 'minus', 'other'] as const).map(id => LANES.find(l => l.id === id)!.pick);
export interface MinuteInput { slots: readonly FlowSlot[]; unitMs: number; from: number; to: number; since: number | null; edge: number; knows: (t: number) => boolean; side: PairFilter['side']; coins: boolean }
/** Blocks of whole minutes from the counted ones, oldest first; a stretch nothing was recorded in is one row, one not read yet none. */
export function blocksOfMinutes(q: MinuteInput): PairBlock[] {
  const out: PairBlock[] = [], held = new Map(q.slots.map(s => [s.t, s] as const));
  for (let t = Math.floor(q.from / q.unitMs) * q.unitMs; t < q.to; t += q.unitMs) {
    const slot = held.get(t), cover = slotCover(t, q.unitMs, slot?.coverMs ?? 0, q.since, q.edge, q.knows(t));
    if (!slot || !(slot.coverMs > 0)) {
      if (cover.state !== 'missing') continue;
      const last = out[out.length - 1];
      if (last?.gapTo === t) last.gapTo = t + q.unitMs; else out.push({ t, groups: [none(), none(), none()], forming: false, partial: false, gapTo: t + q.unitMs });
      continue;
    }
    out.push({ t, groups: pairsOfRow(q.coins ? slot.coin : slot.usd, slot.usd, q.side), forming: t + q.unitMs > q.edge, partial: cover.state === 'short' || cover.share < FLOW_SHORT_SHARE || (q.since !== null && q.since > t), gapTo: null });
  }
  return out;
}

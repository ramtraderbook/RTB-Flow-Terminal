/**
 * Which of the map's position circles a group named in the pane lights (Plus, BTC on Hyperliquid), and those of which time. A lane's name, its line
 * or row in the table, its tag, its row in the Groups panel, the lane shown alone, or the pointer anywhere along the lane, over a bar or right of the
 * newest: every circle of that group. One of its bars clicked: that bar's own circles, the group's others stepping back (Karl, 2026-12-12: "click on
 * one of them and have those ... light up and everything else dim down"). Never for pointing at a bar: for a few hours on 2026-12-13 it did, so moving
 * along a lane left a circle or two of its group, and none at all over the newest bar. The trade bubbles and other marks step back behind either
 * (HeatPane `circlesLit`).
 *
 * Never a trade bubble (Karl, 2026-12-13: "I think it has been a mistake connecting the two"): a bubble is an order of every exchange's, with
 * nobody's name on it, and until then this pane lit those of Hyperliquid's that its group could have placed, worked out from what the group traded
 * in that minute. It could name few of them, beside the circles of the same groups, which stayed as they were.
 *
 * A circle knows which of the eight groups by all-time profit its trader was in when its position was first seen (Karl, 2026-12-13: "if you activate
 * all 8 and I hover over one row, it does not highlight"; until then the files said only in profit or at a loss, and those of an older service still
 * do: `banded` false, where one of the eight lights nothing rather than all of +PnL's, which would say the same of four groups apart). Since 2026-12-17 it
 * knows which of the eight groups by account size too (Karl, 2026-12-16: "the bubbles don't stand out yet if you hover over a row from the different
 * groups in the account size category"; until then such a group had a strip of bars along the chart's foot instead, as the Groups pop-up still draws of
 * the last 24 hours). On days whose files do not tell it (`sized` false where none in view does) it lights nothing. Nor does Unlabelled light any: those
 * are takers the record had in no group when they traded, and no circle can be told to be one of theirs. The map then stays as it is, and the pane says
 * why (`unlitWords`).
 *
 * A circle stands at the check that first saw its position, not at the trade that opened it: the checks come some 24 to 36 minutes apart, so half
 * of the 15-minute bars hold none. A bar therefore lights the circles of every check that covers it (`checksOf`), which can stand a little to
 * its right, and the map's legend names their times.
 *
 * Circles are positions still open; the lanes are what was bought and sold, closing included. So both sides of them are lit whatever the bar did,
 * and the legend says they are not the orders (legend.ts).
 */
import { t } from '../i18n.ts';
import type { LiveFlowPick } from '../live-flows.ts';
import { BAND_GROUPS, SIZE_GROUPS, lowerBound, type LitGroup } from './model.ts';

/** What the files read tell of a circle's trader: which of the eight by all-time profit, and (on any day in view) by account size (`Positions`). */
export interface Told { readonly banded: boolean; readonly sized: boolean }

/**
 * The circles of a group of Market orders or of the Groups panel, or null where no circles can be told to be its own: Unlabelled, and any of the
 * eight while no file read tells them apart (`told`).
 */
export function circlesOf(pick: LiveFlowPick | null | undefined, told: Told): LitGroup | null {
  if (pick?.kind === 'preset') return pick.group;
  return pick?.kind !== 'band' ? null : pick.split === 'size' ? (told.sized ? SIZE_GROUPS[pick.index] ?? null : null) : told.banded ? BAND_GROUPS[pick.index] ?? null : null;
}

/** Why what is pointed at (`pick`), or else held, lights no circle of its own: said in the pane's header; '' where it does, or nothing is asked of them. */
export function unlitWords(pick: LiveFlowPick | null, held: LiveFlowPick | null, told: Told): string {
  const asked = pick ?? held;
  if (!asked || circlesOf(asked, told)) return '';
  return asked.kind === 'other' ? t('No circles: these traders were in no group when they traded.')
    : asked.kind === 'band' && asked.split === 'size' ? t('No circles: account sizes are not on record for these days.')
      : t('No circles: on these days they only tell +PnL from −PnL.');
}

/**
 * The longest a check looks back for: it sees what was opened since the one before it, but after a longer silence (a day not held, an outage) its
 * positions are not given to bars hours before it.
 */
export const CHECK_BACK_MS = 2 * 3_600_000;

/**
 * The checks that cover a bar, as their times from the first to the last (`to` just past it: no other lies between); `'ahead'` where the bar starts
 * after the newest check, so what was opened in it has not been seen yet, and null where none covers it. `checks`: every time a circle stands at, ascending.
 */
export function checksOf(checks: Float64Array, bar: { from: number; to: number }): { from: number; to: number; first: number; last: number } | 'ahead' | null {
  const n = checks.length, i = lowerBound(checks, n, bar.from);
  if (!n) return null;
  if (i === n) return 'ahead';
  /** Where check `k` starts looking: at the one before it. */
  const since = (k: number): number => Math.max(k > 0 ? checks[k - 1]! : -Infinity, checks[k]! - CHECK_BACK_MS);
  if (since(i) >= bar.to) return null;
  let j = i;
  while (j + 1 < n && since(j + 1) < bar.to) j++;
  return { from: checks[i]!, to: checks[j]! + 1, first: checks[i]!, last: checks[j]! };
}

/**
 * What Market orders points at, or holds (a lane shown alone, a group locked, a bar clicked): a group, and the bar read, shaded on the map; `held` the
 * bar was clicked; `own`: the bar whose circles alone are lit (one clicked, never one pointed at or read by a table's row).
 */
export interface LitAt { pick: LiveFlowPick | null; bar?: { from: number; to: number } | null; held?: boolean; own?: { from: number; to: number } | null }

/** What the pane says is lit on the map. */
export class GroupCircles {
  #group: LitGroup | null = null;
  #own: { from: number; to: number } | null = null;
  #bar: { from: number; to: number; held: boolean } | null = null;
  /** Told when another bar is shaded, or lights its circles, while the group stays: the map's pointer layer alone draws both. */
  onBar: (() => void) | null = null;

  /**
   * What is pointed at, and what is held meanwhile. Pointed at goes first; where it has no circles of its own (Unlabelled, a group the files do not tell)
   * those held stay lit. True when the map itself is to be drawn again: another group's circles, or all of them instead of one bar's.
   */
  say(at: LitAt | null, held: LitAt | null, told: Told): boolean {
    const bar = at?.bar ?? held?.bar ?? null, pinned = (at?.bar ? at.held : held?.held) === true, was = this.#bar, wasOwn = this.#own, lit = circlesOf(at?.pick, told) ? at : circlesOf(held?.pick, told) ? held : null;
    const group = circlesOf(lit?.pick, told), own = lit?.own ?? null, whole = group !== this.#group || (own === null) !== (wasOwn === null);
    const moved = bar?.from !== was?.from || bar?.to !== was?.to || (bar !== null && pinned !== was?.held) || own?.from !== wasOwn?.from || own?.to !== wasOwn?.to;
    this.#group = group;
    if (moved) { this.#bar = bar && { from: bar.from, to: bar.to, held: pinned }; this.#own = own && { from: own.from, to: own.to }; this.onBar?.(); }
    return whole;
  }
  /** Whose circles are lit; null: none, the map draws its own. */
  get group(): LitGroup | null { return this.#group; }
  /** The bar whose circles alone are lit; null: every one of the group's. */
  get own(): { from: number; to: number } | null { return this.#own; }
  /** The bar shaded across the map, with its edges where it was `held` by a click. */
  get bar(): { from: number; to: number; held: boolean } | null { return this.#bar; }
}

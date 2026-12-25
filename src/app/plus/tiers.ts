/**
 * What Plus opens under the tiers (`PLUS_TIERS`, contract of 2026-12-02), decided by the level of the pass in force (`plusEnt`), never by a
 * pass merely held: a gift key's pass carries no level and opens nothing. The set made free on 11-24 stays free.
 *
 * - The comparison: trader groups side by side in the liquidation column (liq-view.ts `compareLocked`).
 * - The Depth pane's history older than the free days (Addendum A, Karl, 2026-12-02: "the plus plan can offer more history for the depth
 *   chart"): locked as it was before 11-24, the closed stretch hatched with the lock at its end (lower-panes.ts), opened only by a click.
 * - The PnL positions (positions/switch.ts): the Chart deck's layer and its pane, whose files are read only with a pass of level 10.
 */
import type { LiqAccess } from '../liq-history.ts';
import { FREE_PASS, PLUS_ENT, PRO_ENT, freeFrom, plusFree, plusOnSale, plusTiers } from './config.ts';
import { entOf, plus, plusEnt, type PlusState } from './pass.ts';

/**
 * Where this browser stands under the tiers: Plus on (a good pass of level 10 or more), a good pass below that level (`below`: a gift key, or a
 * Patreon account without a Plus tier), the pass being checked, ended by the server (`why` says why), or no key at all.
 */
export type TierStanding = 'none' | 'on' | 'below' | 'checking' | 'ended';
export function tierStanding(state: PlusState, ent: number): TierStanding {
  if (state === 'on') return ent >= PLUS_ENT ? 'on' : 'below';
  return state;
}
/** Whether Plus is on in this browser as the toolbar's lamp says it: under the tiers by the pass's level, else by a good pass. */
export const plusLit = (): boolean => plusTiers() ? plusEnt() >= PLUS_ENT : plus().on;
/** Whether the plan above it is on here: the key then wears that plan's name. */
export const proLit = (): boolean => plusTiers() && plusEnt() >= PRO_ENT;

/**
 * The pass the Depth pane's history is read with (Addendum A). Under the tiers: the pass where its level opens Plus, else none, and the days
 * before the free ones are closed as before 11-24. While Plus is free without tiers: none of the visitor's (`FREE_PASS`: the server serves the
 * whole history publicly). Else the membership's (the old Paddle states).
 */
export function depthHistoryPass(now: number): string | null {
  if (plusTiers()) { const pass = plus().pass(now); return pass !== null && levelOf(pass) >= PLUS_ENT ? pass : null; }
  return plusFree() ? FREE_PASS : plus().pass(now);
}
/** The level of the last pass read (the Depth pane asks for its pass every frame: one pass, one reading). */
let read: { pass: string; ent: number } | null = null;
const levelOf = (pass: string): number => { if (read?.pass !== pass) read = { pass, ent: entOf(pass) }; return read.ent; };
/**
 * Who reads which days of the Depth pane's history (liq-history.ts `LiqAccess`). Under the tiers, Plus is offered (through Patreon), so the page
 * closes the days before the free ones by itself, as it did while Plus was on sale, and the gate's refusal still closes a day a skewed clock
 * called free; every family's free days are everyone's (`windowed`: the levels service's `Gate::Tiers` serves them as free). A pass the gate
 * refused is dropped and asked for again (`Plus.refused`), as before 11-24; while Plus is free without tiers no pass is sent, so none is.
 */
export const DEPTH_HISTORY_ACCESS: LiqAccess = {
  freeFrom,
  onSale: () => plusOnSale() || plusTiers(),
  windowed: () => plusTiers(),
  pass: depthHistoryPass,
  refused: pass => { if (plusTiers() || !plusFree()) plus().refused(pass); },
};

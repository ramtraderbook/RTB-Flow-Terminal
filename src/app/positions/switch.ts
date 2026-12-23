/**
 * Where the PnL positions stand on the page, as one rule for the Chart deck's button, its panel, the pane and the map (owner's go-ahead,
 * 2026-12-02: Plus under the tiers opens with them).
 *
 * - `hidden`: without the tiers (`PLUS_TIERS` off: the page is as it was), without a levels service to read them from.
 *   A phone has the circles and the trader card since 2026-12-22 (Karl: "I don't see a fundamental reason why not"), without the pane, for
 *   which it has no room (`Positions.paneShown`).
 * - `locked`: under the tiers without a pass of Plus's level (`plusEnt() < 10`): the button wears the Plus mark, and a press, the visitor's own,
 *   opens the Plus panel. Nothing opens Plus by itself.
 * - `off`, `on`: a member's switch.
 */
import { PLUS_ENT } from '../plus/config.ts';

export type PositionsSwitch = 'hidden' | 'locked' | 'off' | 'on';

export function positionsSwitch(o: { tiers: boolean; service: boolean; ent: number; on: boolean }): PositionsSwitch {
  if (!o.tiers || !o.service) return 'hidden';
  if (!(o.ent >= PLUS_ENT)) return 'locked';
  return o.on ? 'on' : 'off';
}

/**
 * What a press on the button does: switch the layer (a member), open the Plus panel (locked), or nothing (hidden). On another coin a member's
 * press opens the button's panel, which says the positions are BTC's alone: nothing is drawn there, so the switch kept for BTC is left as it is.
 */
export function pressPositions(state: PositionsSwitch, otherCoin: boolean): 'switch' | 'plus' | 'say' | 'none' {
  return state === 'locked' ? 'plus' : state === 'hidden' ? 'none' : otherCoin ? 'say' : 'switch';
}

/**
 * Whether the layer stands, the circles on the map and the pane under it: switched on, wherever the button is offered, and on BTC (owner, 2026-12-08: on
 * another coin the pane stood open and empty). The switch itself is kept, so coming back to BTC brings it back; a replay or Plus gone leaves the pane there,
 * saying why. The pane can be closed on its own (`PositionsSettings.pane`, `Positions.paneShown`): the circles stay.
 */
export function positionsStand(o: { state: PositionsSwitch; on: boolean; absent: PositionsAbsent }): boolean {
  return o.state !== 'hidden' && o.on && o.absent !== 'other-coin';
}

/**
 * Why the pane, switched on, draws no positions, or null when it draws them: another coin (the files are BTC's), a replay (the counts are as
 * of each day's end, after the replay's moment), or Plus gone since it was switched on.
 */
export type PositionsAbsent = 'other-coin' | 'replay' | 'locked' | null;
export function positionsAbsent(o: { coin: string; replay: boolean; ent: number }): PositionsAbsent {
  if (o.coin !== 'BTC') return 'other-coin';
  if (o.replay) return 'replay';
  return o.ent >= PLUS_ENT ? null : 'locked';
}

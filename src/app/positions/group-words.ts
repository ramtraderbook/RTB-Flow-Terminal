/**
 * The eight groups by all-time profit among the positions (Karl, 2026-12-13): their names wherever a group of positions is named, as Market orders
 * and the Groups panel name them (`traderName`), and what is said of the days whose files do not tell them apart (the service names a circle's
 * group since 2026-12-13: format.ts `SideCells.bands`, `PositionsDots.banded`). Such a day is never drawn or said as none. The eight by account size
 * (Karl, 2026-12-16) are named and spoken of the same way (`SideCells.sizes`, `PositionsDots.account`, since 2026-12-17).
 */
import { language, t } from '../i18n.ts';
import type { FlowSplit } from '../group-flows.ts';
import { PNL_BANDS, SIZE_BANDS, traderName } from '../hl-sides.ts';
import { bandIndex } from '../live-lanes.ts';
import type { LiveFlowPick } from '../live-flows.ts';
import { DAY_MS } from './format.ts';
import { BAND_GROUPS, POSITIONS_GROUPS, SIZE_GROUPS, bandOf, membersOf, sizeOf, splitOf, type BandGroup, type BlockBar, type LitGroup, type PresetGroup, type SizeGroup } from './model.ts';

/** The key the group's lane, row and tag go by (`pnl8` to `pnl15`). */
export const keyOfBand = (group: BandGroup): string => `pnl${PNL_BANDS[bandOf(group)]!.id}`;
/** A group's name: +PnL, −PnL, Everyone, or one of the eight by what it made or lost, or by the size of its accounts. */
export function groupLabel(group: LitGroup): string {
  const split = splitOf(group), members = membersOf(group);
  if (split && members.length > 1) return members.map(i => groupLabel(`${split}:${i}` as LitGroup)).join(' · ');
  const size = SIZE_BANDS[sizeOf(group)];
  return size ? traderName(`size${size.id}`) : bandOf(group) >= 0 ? traderName(keyOfBand(group as BandGroup)) : group === 'profitable' ? t('+PnL') : group === 'losing' ? t('−PnL') : t('Everyone');
}
/** The three every file tells apart, in the order each control offers them. */
export const groupChoices = (): [PresetGroup, string][] => POSITIONS_GROUPS.map(g => [g, groupLabel(g)]);
/** The eight, the most made first. */
export const bandChoices = (): [BandGroup, string][] => BAND_GROUPS.map(g => [g, groupLabel(g)]);
/** The eight by account size, the smallest first, as Market orders has them. */
export const sizeChoices = (): [SizeGroup, string][] => SIZE_GROUPS.map(g => [g, groupLabel(g)]);

/** One of the sixteen groups as Market orders picks it, from its key (a row of the Groups panel, a lane's tag), or null for no such key. */
export function pickOfBand(key: string): LiveFlowPick | null {
  const index = bandIndex(key);
  return index < 0 ? null : { kind: 'band', split: key.startsWith('pnl') ? 'pnl' : 'size', key, index };
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** A day as the language writes it short, on UTC: "Dec 10", "10. Dez.". */
export function monthDay(at: number): string {
  const code = language();
  let f = formats.get(code);
  if (!f) { try { f = new Intl.DateTimeFormat(code, { month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch { f = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }); } formats.set(code, f); }
  return f.format(new Date(at));
}
/** Days by their starts, those that follow one another together: "Dec 8–Dec 12, Dec 14"; past three stretches, the first two and an ellipsis. */
export function daysText(starts: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const at of [...starts].sort((a, b) => a - b)) { const last = runs[runs.length - 1]; if (last && at - last[1] <= DAY_MS) last[1] = at; else runs.push([at, at]); }
  const said = runs.map(([a, b]) => a === b ? monthDay(a) : `${monthDay(a)}–${monthDay(b)}`);
  return said.length > 3 ? `${said.slice(0, 2).join(', ')}, …` : said.join(', ');
}
/** That the files of these days do not tell the eight groups apart (by all-time profit, or by account size), or '' for none. */
export const unreadWords = (starts: readonly number[], split: FlowSplit | null = 'pnl'): string => !starts.length ? ''
  : split === 'size' ? t('No account sizes on record for {days}.', { days: daysText(starts) }) : t('No profit groups on record for {days}.', { days: daysText(starts) });
/** The same of a day or a block, where it stands. */
export const unreadShort = (group: LitGroup): string => splitOf(group) === 'size' ? t('no account sizes on record') : t('no profit groups on record');
/** That some of a block's positions are in none of the eight, as their trader's group is not on record; '' where they are too few to say. */
export const untoldWords = (untold: BlockBar['untold']): string => {
  if (!untold) return '';
  const said = { share: `${Math.max(1, Math.round(untold.share * 100))}%` };
  return untold.split === 'size' ? t('Not in any group: {share} of the block\'s positions, their account size is not on record.', said) : t('Not in any group: {share} of the block\'s positions, their trader\'s profit is not on record.', said);
};

import { resolveConfiguredUrl, resolveLoopbackUrl } from './env-url.ts';

/**
 * Where Liquidation levels reads its file, and its setting (kept apart so the store and the toolbar can read them without loading the
 * feature's code).
 */
import type { LiqFamily } from './liq-rows.ts';
import { pageHost, standInsAllowed } from './plus/config.ts';

/**
 * What the levels show (one choice for the whole page: the map's stripe and column, the phone's Liq tab, the Depth pane's history): three
 * kinds, each a switch of its own (the liquidation levels, the stop orders, the take-profit orders), at least one of them on, and whose
 * liquidations (every position, HyperTracker's profitable traders', or everyone else's: `LiqGroup`). The curve adds up the liquidations and
 * the stops that are on; take profits are drawn beside it, or, on alone, as a curve of their own. Everything but liquidations of all traders
 * is Plus.
 */
export type LiqPart = 'liq' | 'stops' | 'takes';

/**
 * The service's live levels (2026-11-24): MarketLens's stream read every 5 minutes, with HyperTracker's groups and margin modes. A live file's
 * `asOf` is its `createdAt` (HyperTracker's lies 35 minutes before it), it says it is powered by both, and it is asked for again each minute
 * (a 304 while unchanged) instead of when HyperTracker's next snapshot can be there (`liq-schedule.ts`).
 */
export const LIVE_ATTRIBUTION = 'Powered by MarketLens and HyperTracker';
export const LIVE_ASK_MS = 60_000;
export const isLive = (l: { asOf: number; createdAt: number }): boolean => l.asOf === l.createdAt;
/**
 * Whose levels: every position (`all`); HyperTracker's profitable traders (`profitable`, +PnL: its four cohorts with a positive all-time perp
 * profit, the service's own files); or everyone else (`losing`, −PnL, Discord request of 2026-11-26): everyone's levels less the profitable
 * traders', worked out on the page bin by bin from the same snapshot's two files (`subtractLevels` in liq-levels.ts, `subtractParts` in
 * liq-history.ts), never from two snapshots and never drawn as everyone's where the profitable part is missing. In HyperTracker's snapshots
 * every position carries a PnL cohort (8 to 11 profitable, 12 to 15 not: none without one, checked 2026-11-26), so there it is exactly its
 * four cohorts with a negative all-time perp profit; in the live levels a wallet that opened since HyperTracker's newest snapshot counts here
 * too, as it counts outside the profitable traders. No file of its own is asked for.
 */
export type LiqGroup = 'all' | 'profitable' | 'losing';
/**
 * The liquidation column split in two (Plus, 2026-11-19): not at all; liquidations beside stops (`kinds`, on one dollar scale); everyone's
 * levels beside the profitable traders' (`groups`, each on its own scale); or the profitable traders' beside everyone else's (`pnl`,
 * 2026-11-27, Karl: "the profitable cohort side by side with the non-profitable cohort"), the two parts of everyone, on one dollar scale:
 * over 511 recorded snapshots the smaller part's largest bucket within ±20 % was never under a quarter of the larger's (median 0.72); or all
 * three (`cohorts`, 2026-11-27, Karl: "everyone and the profitable cohort and the not profitable cohort"), in the map's column only, on one
 * dollar scale (the two parts add up to everyone's bars); or everyone beside everyone else (`groupsLosing`, 2026-12-03, the Plus column
 * builder: every set of groups Traders can turn on has a split), each on its own scale as everyone beside the +PnL traders.
 */
export type LiqSplit = 'none' | 'kinds' | 'groups' | 'pnl' | 'cohorts' | 'groupsLosing';
export const LIQ_PARTS: readonly LiqPart[] = ['liq', 'stops', 'takes'];
export const LIQ_GROUPS: readonly LiqGroup[] = ['all', 'profitable', 'losing'];
export const LIQ_SPLITS: readonly LiqSplit[] = ['none', 'kinds', 'groups', 'pnl', 'cohorts', 'groupsLosing'];
/** A split of traders: everyone beside the +PnL traders or beside everyone else, the +PnL traders beside everyone else, or all three. */
export type TraderSplit = 'groups' | 'pnl' | 'cohorts' | 'groupsLosing';
/** Whether a split sets traders beside traders (each column a group of its own: Traders has no single choice under it), not kinds. */
export const traderSplit = (split: LiqSplit): split is TraderSplit => split === 'groups' || split === 'pnl' || split === 'cohorts' || split === 'groupsLosing';
/** The groups a split of traders sets side by side, left to right (in `LIQ_GROUPS`' order). */
export function splitGroups(split: TraderSplit): LiqGroup[] {
  switch (split) {
    case 'groups': return ['all', 'profitable'];
    case 'groupsLosing': return ['all', 'losing'];
    case 'pnl': return ['profitable', 'losing'];
    case 'cohorts': return ['all', 'profitable', 'losing'];
  }
}
/** The split of traders that sets these groups side by side (any order), or null for fewer than two. */
export function traderSplitOf(groups: readonly LiqGroup[]): TraderSplit | null {
  const all = groups.includes('all'), profitable = groups.includes('profitable'), losing = groups.includes('losing');
  return all && profitable && losing ? 'cohorts' : all && profitable ? 'groups' : all && losing ? 'groupsLosing' : profitable && losing ? 'pnl' : null;
}
/** Whose levels a setting asks for, as one word: the group, the split, and the lanes' own groups where they have any. */
export const whoseKey = (s: Pick<LiqLevelSettings, 'group' | 'split' | 'laneGroups'>): string => `${s.group}|${s.split}|${s.laneGroups?.join() ?? '-'}`;
/**
 * The scale a split's columns are drawn on (2026-12-03, the Plus column builder): each split's own rule (`auto`: one dollar scale but where
 * everyone stands beside one part of everyone), one scale for every column (`one`), or each column its own (`own`).
 */
export type LiqScale = 'auto' | 'one' | 'own';

/**
 * The Chart deck's Liquidation levels: whether they are drawn on the map, whether their own column stands beside the profile column, and what
 * they show (`liq`, `stops`, `takes`: at least one on; `group`; `split`); under a split of traders whether each group's liquidations and stops
 * stand side by side (`apart`, 2026-12-03: counted only under a split of traders, where both kinds are on; one group's are Liquidations |
 * Stops, `split` `kinds`), and the scale its columns are drawn on (`scale`).
 */
export interface LiqLevelSettings { on: boolean; column: boolean; liq: boolean; stops: boolean; takes: boolean; group: LiqGroup; split: LiqSplit; apart: boolean; scale: LiqScale;
  /** The groups the map's lanes show where they are not the profiles' (2026-12-07): in `LIQ_GROUPS`' order, none for no lanes; absent, the profiles'. */
  laneGroups?: readonly LiqGroup[] | undefined;
  /** The lanes' colour strength: one for all of them, so the same dollars look the same; absent, each lane its own. */
  laneStrength?: 'shared' | undefined;
  /**
   * The take profits' curve on a scale of its own (`own`, as from 2026-11-30); absent, on the levels' dollar scale (Karl, 2026-12-09: whether
   * at a price the take profits outweigh the liquidations and stops).
   */
  takesScale?: 'same' | undefined;
  /**
   * The bars' length (the Levels control's Scales, 2026-12-09): `fit`, the largest row in view at four fifths of the width (liq-math.ts
   * `fitScale`); absent, the steady ruler (`steadyScale`).
   */
  barLength?: 'fit' | undefined;
  /**
   * The lanes' shading (liq-math.ts): `steps`, six shades a factor of three apart (`stepStrength`); `local`, each row against the rows around
   * it (`localStrengths`); absent, balanced (`laneHeat`). Find gaps (`gaps`, retired 2026-12-09) reads as Steps.
   */
  laneShading?: 'steps' | 'local' | undefined }
const LIQ_SCALES: readonly LiqScale[] = ['auto', 'one', 'own'];
/** A saved lane shading: Steps and Local as they are, Find gaps (retired 2026-12-09) as Steps, anything else as balanced (left out). */
const shadingOf = (v: unknown): { laneShading?: 'steps' | 'local' } => v === 'steps' || v === 'gaps' ? { laneShading: 'steps' } : v === 'local' ? { laneShading: 'local' } : {};

/**
 * Whether a split can stand with these kinds: liquidations beside stops needs both on, a split of traders needs liquidations or stops (take
 * profits alone are never split). Any other split is none.
 */
export function splitFor(split: LiqSplit, kinds: { liq: boolean; stops: boolean }): LiqSplit {
  if (split === 'kinds') return kinds.liq && kinds.stops ? 'kinds' : 'none';
  if (traderSplit(split)) return kinds.liq || kinds.stops ? split : 'none';
  return 'none';
}

/**
 * A saved setting, checked, whichever form it was saved in (settings, a layout or a layouts file, a backup: all go through here). What a
 * save from before the feature lacks reads as on (new features start on). The three switches as saved, where at
 * least one is on; a save of one kind and a take-profit switch (before 2026-11-19) as that kind: `liq` liquidations, `stops` stops, `both`
 * the two, its take profits kept. A switch present in either form that is not a boolean, and anything else, a save from before the Plus
 * choices included, reads as the free view: liquidations of everyone, no take profits. Any other group value reads as everyone's (`all`).
 * The split as saved, whatever the kinds (none where it is absent or anything else): a kind it needs switched off draws the column as one
 * (`splitFor`, where the split is drawn) and keeps the split, which comes back with the kind (owner's rule, 2026-11-20: before it, every write
 * returned it to none here, so Stops off and on again lost Liquidations | Stops).
 */
export function readLiqLevels(saved: unknown): LiqLevelSettings {
  const s = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {};
  const shown = { on: typeof s.on === 'boolean' ? s.on : true, column: typeof s.column === 'boolean' ? s.column : true };
  const group: LiqGroup = (LIQ_GROUPS as readonly unknown[]).includes(s.group) ? s.group as LiqGroup : 'all';
  const asked: LiqSplit = (LIQ_SPLITS as readonly unknown[]).includes(s.split) ? s.split as LiqSplit : 'none';
  // Side by side and the scale as saved (a save from before them: added up, each split's own scale); anything else reads as those.
  const apart = s.apart === true, scale: LiqScale = (LIQ_SCALES as readonly unknown[]).includes(s.scale) ? s.scale as LiqScale : 'auto';
  // The lanes' own groups, each once and in order, and their strength; anything else reads as absent (the profiles' groups, each lane its own).
  const lanes = Array.isArray(s.laneGroups) && s.laneGroups.every(g => (LIQ_GROUPS as readonly unknown[]).includes(g)) ? { laneGroups: LIQ_GROUPS.filter(g => (s.laneGroups as unknown[]).includes(g)) } : {};
  const own = { ...lanes, ...(s.laneStrength === 'shared' ? { laneStrength: 'shared' as const } : {}), ...(s.takesScale === 'same' ? { takesScale: 'same' as const } : {}),
    ...(s.barLength === 'fit' ? { barLength: 'fit' as const } : {}), ...shadingOf(s.laneShading) };
  const free: LiqLevelSettings = { ...shown, liq: true, stops: false, takes: false, group: 'all', split: 'none', apart: false, scale: 'auto' };
  const kinds = (liq: boolean, stops: boolean, takes: boolean): LiqLevelSettings => ({ ...shown, liq, stops, takes, group, split: asked, apart, scale, ...own });
  // A switch that is present but not a boolean makes the whole choice malformed, in either form (Sol, review 2026-11-19: { liq: "invalid",
  // stops: true } read as stops; round 2: { kind: "stops", takes: "invalid" } still did); a missing one is off.
  if (LIQ_PARTS.some(part => part in s && typeof s[part] !== 'boolean')) return free;
  if ('liq' in s || 'stops' in s) {
    const liq = s.liq === true, stops = s.stops === true, takes = s.takes === true;
    return liq || stops || takes ? kinds(liq, stops, takes) : free;
  }
  const takes = s.takes === true;
  if (s.kind === 'liq') return kinds(true, false, takes);
  if (s.kind === 'stops') return kinds(false, true, takes);
  if (s.kind === 'both') return kinds(true, true, takes);
  return free;
}

/** Default public levels address (overridable at build time via `VITE_LIQ_LEVELS_URL`, or `''`/`off` to disable the layer). */
export const DEFAULT_LIQ_LEVELS_URL = 'https://levels.liquiditymapper.com/v1/btc/liquidations.json';

/**
 * The levels service's public address. Empty means no service, and then the Chart deck has no Liquidation levels button.
 */
export const LIQ_LEVELS_URL = resolveConfiguredUrl(
  typeof import.meta.env === 'object' ? import.meta.env.VITE_LIQ_LEVELS_URL : undefined,
  DEFAULT_LIQ_LEVELS_URL,
  { stripTrailingSlash: true },
);

let read: { search: string; allowed: boolean; url: string } | null = null;

/**
 * The address in use: a local service may stand in while testing (`?levels=http://127.0.0.1:8790/v1/btc/liquidations.json`), where the page
 * allows one (`standInsAllowed`: under the tiers only on a page served from this computer, so a link can never send a pass elsewhere). Read
 * again only when the page's address changes: the map's layout asks for it with every frame.
 */
export function liqLevelsUrl(search: string = typeof location === 'undefined' ? '' : location.search, hostname: string = pageHost()): string {
  const allowed = standInsAllowed(hostname);
  if (read?.search !== search || read.allowed !== allowed) read = { search, allowed, url: allowed ? urlFrom(search) : LIQ_LEVELS_URL };
  return read.url;
}

/** The true-price days' names on the service (price-days.ts). */
const PRICES: Record<LiqFamily, string> = { free: 'level-prices', groups: 'level-prices-groups', orders: 'trigger-prices', orderGroups: 'trigger-prices-groups' };
/**
 * The Plus files beside the levels file (`…/v1/btc/liquidations.json` → `…/v1/plus/btc/…`), so a local stand-in (`?levels=`) answers for
 * them too; null when the levels file's address is not of that shape.
 */
export function plusUrls(levelsUrl: string): {
  groups: string; triggers: string; triggersGroups: string; groupsDay: (day: string) => string; triggersDay: (day: string) => string; triggersGroupsDay: (day: string) => string;
  pricesDay: (family: LiqFamily, day: string) => string;
  rollup: { free: string; groups: string; triggers: string; triggersGroups: string };
} | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl.replace(/\/+$/, ''));
  if (!m) return null;
  const base = `${m[1]}/v1/plus/${m[2]}`;
  return {
    groups: `${base}/liquidations-groups.json`, triggers: `${base}/triggers.json`, triggersGroups: `${base}/triggers-groups.json`,
    groupsDay: day => `${base}/liquidation-history-groups/${day}.json`, triggersDay: day => `${base}/trigger-history/${day}.json`,
    triggersGroupsDay: day => `${base}/trigger-history-groups/${day}.json`,
    pricesDay: (family, day) => `${base}/${PRICES[family]}/${day}.json`,
    rollup: { free: `${base}/liquidation-history-4h.json`, groups: `${base}/liquidation-history-groups-4h.json`, triggers: `${base}/trigger-history-4h.json`, triggersGroups: `${base}/trigger-history-groups-4h.json` },
  };
}

function urlFrom(search: string): string {
  const asked = new URLSearchParams(search).get('levels');
  return resolveLoopbackUrl(asked, { stripTrailingSlash: true }) ?? LIQ_LEVELS_URL;
}

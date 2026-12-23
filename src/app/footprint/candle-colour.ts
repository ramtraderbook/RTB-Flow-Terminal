// RTB: colour of the per-candle level marks (value-area bracket, POC block and the thin line under the row): the person's choice over
// the theme's profile (POC) colour, with measurable notes when the colour is near a buy/sell side colour or has little contrast on the halo.
import { contrastRatio, hueGap, hueOf } from '../colour.ts';
import type { Palette } from '../theme.ts';

const HEX = /^#[0-9a-f]{6}$/i;

/** A colour as kept: `#rrggbb`, else undefined (a saved page or layout's field is checked field by field). */
export const readLevelColor = (value: unknown): string | undefined => typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : undefined;

/** The theme's profile colour until another is chosen; an invalid or absent choice reads as the theme's. */
export const levelColorOf = (chosen: unknown, p: Pick<Palette, 'poc'>): string => readLevelColor(chosen) ?? p.poc;

/** How near (degrees of hue) a chosen colour may be to a side's colour to be noted as possibly reading as that side. */
export const NEAR_SIDE_HUE_DEG = 15;
/** And how near in contrast (a contrast ratio of 2:1 or more apart is a clearly different lightness, not that side's ink). */
export const NEAR_SIDE_CONTRAST = 2;
/** A chosen mark needs at least this contrast against its panel-tone halo (the theme's own POC colour passes on every palette). */
export const LEVEL_HALO_MIN_RATIO = 3;

export type LevelSide = 'buy' | 'sell';

/**
 * Which buy/sell side colour `color` is close to, or null: both have a hue (a grey has none) within NEAR_SIDE_HUE_DEG of one another and
 * no more than NEAR_SIDE_CONTRAST apart. The sides counted are the footprint rows' own candle colours (`candleUp`/`candleDown`) and the
 * theme's bid/ask pair, so a mark in either side's neighbourhood is called out rather than silently reading as a side.
 */
export function closestSide(color: string, p: Pick<Palette, 'bid' | 'ask' | 'candleUp' | 'candleDown'>): LevelSide | null {
  const chosen = readLevelColor(color);
  if (!chosen) return null;
  const hue = hueOf(chosen);
  if (hue === null) return null;
  const near = (side: string): boolean => {
    const sideHue = hueOf(side);
    return sideHue !== null && hueGap(hue, sideHue) <= NEAR_SIDE_HUE_DEG && contrastRatio(chosen, side) <= NEAR_SIDE_CONTRAST;
  };
  if (near(p.candleUp) || near(p.bid)) return 'buy';
  if (near(p.candleDown) || near(p.ask)) return 'sell';
  return null;
}

/** The quiet notes a chosen level colour earns: near a side's colour, and under LEVEL_HALO_MIN_RATIO against the panel-tone halo. */
export function levelColorWarnings(color: string | undefined, p: Pick<Palette, 'poc' | 'panel' | 'bid' | 'ask' | 'candleUp' | 'candleDown'>): { side: LevelSide | null; lowContrast: boolean } {
  const chosen = readLevelColor(color);
  if (!chosen) return { side: null, lowContrast: false };
  return { side: closestSide(chosen, p), lowContrast: contrastRatio(chosen, p.panel) < LEVEL_HALO_MIN_RATIO };
}

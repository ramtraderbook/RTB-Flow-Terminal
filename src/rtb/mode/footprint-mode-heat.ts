// RTB: Footprint mode heat strength, derived from the selected theme's palette (T15 follow-up, item 1).
// A plain low alpha of the heat ramp washes its hue to grey against the page panel; these strengths keep the
// selected theme's ramp hue and level separation while staying clearly faint. Tinted panels (a blue panel,
// say) get a small derived boost so their own base colour does not swallow the ramp's hue.
import { rgb, type Palette } from '../../app/theme.ts';

export type HeatBehind = 'off' | 'faint' | 'soft' | 'medium';

/** Nominal low-intensity heat factors: Off hides it; Faint, Soft (default) and Medium stay low, derived per theme palette. */
export const HEAT_FACTORS: Readonly<Record<HeatBehind, number>> = Object.freeze({ off: 0, faint: 0.22, soft: 0.34, medium: 0.46 });

/** Derived boost: up to +0.05 for tinted panels, none for neutral ones. */
export function heatThemeBoost(palette: Pick<Palette, 'dark' | 'bg' | 'panel'>): number {
  const [r, g, b] = rgb(palette.panel);
  const tint = Math.max(r, g, b) - Math.min(r, g, b);
  return Math.min(0.05, 0.05 * Math.min(1, tint / 0.15));
}

/** The opacity applied to the full-strength heat picture for a mode level over this palette. */
export function modeHeatStrength(palette: Pick<Palette, 'dark' | 'bg' | 'panel'>, behind: HeatBehind): number {
  if (behind === 'off') return 0;
  return Math.min(0.51, HEAT_FACTORS[behind] + heatThemeBoost(palette));
}

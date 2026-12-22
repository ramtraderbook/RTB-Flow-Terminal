// RTB: pure ink and opacity decisions for the footprint's numbers and bars.
import type { Palette } from '../theme.ts';
import type { FootprintSettings } from './settings.ts';

/** The neutral number colour: light on dark themes, the theme's text on light ones (the footprint's colour before RTB settings). */
export const footprintText = (p: Palette): string => p.dark ? '#f1f1f1' : p.text;

/** The thin contour behind every printed number: the theme's background tone, dark or light as the palette itself is. */
export const numberContour = (p: Palette): string => p.bg;

/** A split row's number colour: its side's candle colour with `sides`, else the neutral text colour; a flagged half keeps its side colour. */
export function numberInk(side: 'sell' | 'buy', numbers: FootprintSettings['numbers'], p: Palette, flagged = false): string {
  if (flagged || numbers === 'sides') return side === 'buy' ? p.candleUp : p.candleDown;
  return footprintText(p);
}

/** A delta's colour: its sign's candle colour, or neutral at zero (never changed by the number colours setting). */
export const deltaInk = (value: number, p: Palette): string => value > 0 ? p.candleUp : value < 0 ? p.candleDown : footprintText(p);

/**
 * A row bar's opacity: `strong` is exactly the old values (imbalanced 0.9 dark / 0.62 light, balanced 0.42 / 0.3), `medium` 60 % of
 * them and `soft` 35 %, so the numbers read clearly while the imbalance still stands out.
 */
export function barAlpha(imbalanced: boolean, dark: boolean, intensity: FootprintSettings['bars']): number {
  const strong = imbalanced ? (dark ? 0.9 : 0.62) : (dark ? 0.42 : 0.3);
  const scale = intensity === 'strong' ? 1 : intensity === 'medium' ? 0.6 : 0.35;
  return strong * scale;
}

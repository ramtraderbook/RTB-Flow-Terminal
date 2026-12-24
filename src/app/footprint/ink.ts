// RTB: pure ink and opacity decisions for the footprint's numbers and bars.
import type { Palette } from '../theme.ts';
import { hueGap, hueOf, rgb } from '../theme.ts';
import { contrastRatio, huePreservingInk } from '../colour.ts';
import { buildLut } from '../heatmap/ramp.ts';
import type { FootprintSettings } from './settings.ts';
import { footprintModeHeat } from '../../rtb/mode/footprint-mode-lod.ts';
import { modeHeatStrength } from '../../rtb/mode/footprint-mode-heat.ts';

/** Soft panel-colour backing opacity behind printed numbers in the mode; inks derive against this backed surface. */
export const MODE_NUMBER_BACKING_ALPHA = 0.7;
/** Thicker solid halo width behind printed numbers in the mode. */
export const MODE_NUMBER_HALO_PX = 3.5;

/** The neutral number colour: light on dark themes, the theme's text on light ones (the footprint's colour before RTB settings). */
const baseFootprintText = (p: Palette): string => p.dark ? '#f1f1f1' : p.text;

/** The thin contour behind every printed number: the theme's background tone, dark or light as the palette itself is. */
export const numberContour = (p: Palette): string => p.bg;

/** Heat colours the mode's printed numbers sit over: weak/middle/strong at Faint, Soft and Medium, then the soft panel backing behind numbers. */
function modeHeatBackings(p: Palette): string[] {
  const lut = buildLut(p.dark), panel = rgb(p.panel), out: string[] = [];
  const hex = (r: number, g: number, b: number): string => '#' + [r, g, b].map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
  // The whole ramp at every mode intensity (every 5%) over the panel, then under the soft panel backing behind mode numbers.
  const pos = Array.from({ length: 21 }, (_, i) => i / 20);
  const colors = pos.map(t => {
    const u = Math.min(1, Math.max(0, t)) * 256 - 0.5, i0 = Math.floor(u), f = u - i0;
    const ch = (c: number): number => (lut[Math.min(255, Math.max(0, i0)) * 4 + c]! * (1 - f) + lut[Math.min(255, Math.max(0, i0 + 1)) * 4 + c]! * f) / 255;
    return [ch(0), ch(1), ch(2)] as [number, number, number];
  });
  const a = MODE_NUMBER_BACKING_ALPHA;
  for (const level of ['faint', 'soft', 'medium'] as const) {
    const f = modeHeatStrength(p, level);
    for (const c of colors) {
      const surf = [0, 1, 2].map(i => {
        const heat = c[i]! * f + panel[i]! * (1 - f);
        return heat * (1 - a) + panel[i]! * a;
      });
      out.push(hex(surf[0]!, surf[1]!, surf[2]!));
    }
  }
  return out;
}

interface ModeInks { buy: string; sell: string; neutral: string }
const modeInkCache = new WeakMap<Palette, ModeInks>();

/** Mode number inks derived per palette: each side's own hue moved in OKLCH lightness until >= 4.5:1 against every mode heat backing. */
function modeInks(p: Palette): ModeInks {
  const cached = modeInkCache.get(p);
  if (cached) return cached;
  const surfaces = modeHeatBackings(p);
  const made: ModeInks = {
    buy: huePreservingInk(p.candleUp, surfaces, 4.6, p.text),
    sell: huePreservingInk(p.candleDown, surfaces, 4.6, p.text),
    neutral: huePreservingInk(baseFootprintText(p), surfaces, 4.6, p.text),
  };
  modeInkCache.set(p, made);
  return made;
}

const outsideInkCache = new WeakMap<Palette, ModeInks>();

/** The three inks a frame's numbers use, resolved once per palette/frame (outside: the theme's candle colours and neutral text). */
export function numberInks(p: Palette): ModeInks {
  if (footprintModeHeat() !== null) return modeInks(p);
  let held = outsideInkCache.get(p);
  if (!held) { held = { buy: p.candleUp, sell: p.candleDown, neutral: baseFootprintText(p) }; outsideInkCache.set(p, held); }
  return held;
}

/** The neutral number colour: in the mode it is the theme's text tone adjusted against the heat; outside unchanged. */
export const footprintText = (p: Palette): string => numberInks(p).neutral;

/** A split row's number colour: its side's candle colour with `sides`, else the neutral text colour; a flagged half keeps its side colour. */
export function numberInk(side: 'sell' | 'buy', numbers: FootprintSettings['numbers'], p: Palette, flagged = false): string {
  const inks = numberInks(p);
  if (flagged || numbers === 'sides') return side === 'buy' ? inks.buy : inks.sell;
  return inks.neutral;
}

/** A delta's colour: its sign's candle colour, or neutral at zero (never changed by the number colours setting). */
export const deltaInk = (value: number, p: Palette): string => {
  const inks = numberInks(p);
  return value > 0 ? inks.buy : value < 0 ? inks.sell : inks.neutral;
};

/**
 * A row bar's opacity: `strong` is exactly the old values (imbalanced 0.9 dark / 0.62 light, balanced 0.42 / 0.3), `medium` 60 % of
 * them and `soft` 35 %, so the numbers read clearly while the imbalance still stands out.
 */
export function barAlpha(imbalanced: boolean, dark: boolean, intensity: FootprintSettings['bars']): number {
  const strong = imbalanced ? (dark ? 0.9 : 0.62) : (dark ? 0.42 : 0.3);
  const scale = intensity === 'strong' ? 1 : intensity === 'medium' ? 0.6 : 0.35;
  return strong * scale;
}

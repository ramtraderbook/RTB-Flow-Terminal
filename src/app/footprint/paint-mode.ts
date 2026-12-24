// RTB: number-column geometry, mode backing and mode halo hooks kept out of Karl's footprint painter (S1).
import type { View } from '../view.ts';
import type { FootprintSettings } from './settings.ts';
import { MODE_NUMBER_BACKING_ALPHA, MODE_NUMBER_HALO_PX } from './ink.ts';
import { footprintModeHeat } from '../../rtb/mode/footprint-mode-lod.ts';
import { rowText } from '../panes/footprint.ts';

export interface FootprintRowGeometry {
  left: number;
  split: number;
  right: number;
  backLeft: number;
  backW: number;
}

const signed = (value: number): string => (value < 0 ? '-' : value > 0 ? '+' : '') + rowText(Math.abs(value));

/**
 * The row's number-column geometry. Outside the mode and at Normal size this is exactly upstream's baseline sample; in the mode or at
 * Medium/Large the column widens to the widest printed string, and the backing span covers only that printed area.
 */
export function footprintNumberBar(
  ctx: CanvasRenderingContext2D,
  bar: { readonly t: number },
  said: readonly (readonly [low: number, buy: number, sell: number])[],
  view: View,
  pw: number,
  layout: { readonly colLeft: number; readonly colWidth: number },
  mode: FootprintSettings['text'],
  baseNumberWidth: number,
  settings: FootprintSettings | undefined,
  sellBuyAlpha: number,
): FootprintRowGeometry {
  let numberWidth = baseNumberWidth;
  const widen = footprintModeHeat() !== null || settings?.numberSize === 'medium' || settings?.numberSize === 'large';
  if (widen && sellBuyAlpha > 0.01 && mode !== 'none') {
    for (const [, buy, sell] of said) {
      if (mode === 'split') {
        const sold = rowText(sell), bought = rowText(buy);
        if (sold.length > 6) numberWidth = Math.max(numberWidth, ctx.measureText(sold).width);
        if (bought.length > 6) numberWidth = Math.max(numberWidth, ctx.measureText(bought).width);
      } else {
        const label = mode === 'delta' ? signed(buy - sell) : rowText(buy + sell);
        if (label.length > 6) numberWidth = Math.max(numberWidth, ctx.measureText(label).width);
      }
    }
  }
  const left = view.xOf(bar.t, pw) + layout.colLeft;
  const split = left + Math.min(numberWidth + 5.5, layout.colWidth / 2);
  const right = Math.min(left + layout.colWidth, split + numberWidth + 5.5);
  if (footprintModeHeat() === null) return { left, split, right, backLeft: left, backW: 0 };
  const center = (left + right) / 2;
  const backLeft = mode === 'split' ? Math.max(left, split - numberWidth - 4) : Math.max(left, center - numberWidth / 2 - 4);
  const backRight = mode === 'split' ? Math.min(right, split + numberWidth + 4) : Math.min(right, center + numberWidth / 2 + 4);
  return { left, split, right, backLeft, backW: Math.max(0, backRight - backLeft) };
}

/**
 * Soft panel-colour backing behind the printed number area, over the heat and under the bars, only where a number is drawn and fading
 * with the numbers' own alpha. Outside the mode, with Numbers None or when the numbers have faded out, nothing is painted.
 */
export function footprintNumberBacking(
  ctx: CanvasRenderingContext2D,
  geo: FootprintRowGeometry,
  mode: FootprintSettings['text'],
  yTop: number,
  h: number,
  palette: { readonly panel: string },
  sellBuyAlpha: number,
): void {
  if (footprintModeHeat() === null || mode === 'none' || !(sellBuyAlpha > 0.01) || !(geo.backW > 0)) return;
  // RTB: no save/restore per row. The painter sets globalAlpha and fillStyle before every drawing it makes next
  // (bar, outline or number), so writing the two directly leaves the same state for the rest of the frame.
  ctx.globalAlpha = MODE_NUMBER_BACKING_ALPHA * sellBuyAlpha;
  ctx.fillStyle = palette.panel;
  ctx.fillRect(geo.backLeft, yTop, geo.backW, h);
}

/** Halo width behind printed footprints: upstream's contour outside the mode, thicker solid halo in the mode. */
export const footprintNumberHaloWidth = (normal: number): number => footprintModeHeat() !== null ? MODE_NUMBER_HALO_PX : normal;

/**
 * The small pictures of the Liquidations panel (toolbar.ts `#buildLiqHeat`): the made-up scene of liq-sample.ts drawn as the map draws, once a look
 * and, cut closer, once a level style. A look's picture is shown at a CSS pixel to a price cell, so a level's glow is as wide
 * beside its line as on the map; a style's is twice as close.
 */
import type { Palette } from './theme.ts';
import { contrastLut, hotColour, hotShare, litAlpha, litInk, sideColours, withGlow, type LevelStyle } from './liq-heat.ts';
import type { LiqLookScale } from './liq-map.ts';
import { SAMPLE, SAMPLE_WHOLE, sampleMark, samplePicture, type SampleCut } from './liq-sample.ts';

/** What a level style's picture shows: the wall above the price with middling and small levels beside it, where a glow has something to stand against. */
export const STYLE_CUT: SampleCut = { from: 30, to: 60, p0: 101_500, p1: 104_000 };
/** Rows of a picture to a price cell: two, or in a style's closer picture four. */
const UP = 2, UP_CLOSE = 4;

/** The colours a picture takes from the theme. */
export type PicInk = Pick<Palette, 'bg' | 'text' | 'dark' | 'candleUp' | 'candleDown'>;

/**
 * Draws the scene into `canvas` (`wide` pixels across): `scale` as a look sets it, `style` the level style.
 */
export function drawLookPicture(canvas: HTMLCanvasElement, scale: LiqLookScale, style: LevelStyle, ink: PicInk, wide: number, cut: SampleCut = SAMPLE_WHOLE): void {
  const { alpha, side, cols, cells } = samplePicture(scale, 'both', cut), up = cut === SAMPLE_WHOLE ? UP : UP_CLOSE, tall = cells * up, g = canvas.getContext('2d')!;
  canvas.width = wide; canvas.height = tall;
  const markAt = Int32Array.from({ length: cols }, (_, c) => { const j = Math.floor((cut.p1 - sampleMark(cut.from + c)) / SAMPLE.step); return j < 0 ? -2 : Math.min(j, cells); });
  const lit = withGlow(alpha, side, contrastLut(scale.contrast), { cols, cells, style, up, cellPx: 1, markAt });
  const own = sideColours(ink), rgb = [own.long, own.short].map(css => { g.fillStyle = css; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!] as const; });
  const hot = rgb.map(c => hotColour(c, ink.dark)), x = (c: number): number => Math.round(c * wide / cols);
  // The levels, a pixel a snapshot and row, then stretched across: a picture is some thousands of fills otherwise.
  const levels = document.createElement('canvas'), l2 = levels.getContext('2d')!;
  levels.width = cols; levels.height = tall;
  const data = l2.createImageData(cols, tall), px = data.data;
  for (let c = 0; c < cols; c++) for (let j = 0; j < tall; j++) {
    const code = lit[c * tall + j]!;
    if (!code) continue;
    const a = litAlpha(code), s = litInk(code), f = style === 'plain' ? 0 : hotShare(a / 255), o = (j * cols + c) * 4;
    for (let k = 0; k < 3; k++) px[o + k] = rgb[s]![k]! + (hot[s]![k]! - rgb[s]![k]!) * f;
    px[o + 3] = a;
  }
  l2.putImageData(data, 0, 0);
  g.fillStyle = ink.bg; g.fillRect(0, 0, wide, tall);
  g.imageSmoothingEnabled = false; g.drawImage(levels, 0, 0, wide, tall);
  // The price, over the levels as the candles are.
  g.globalAlpha = 0.9; g.strokeStyle = ink.text; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
  for (let c = 0; c < cols; c++) { const y = (cut.p1 - sampleMark(cut.from + c)) / SAMPLE.step * up; if (c) g.lineTo(x(c + 0.5), y); else g.moveTo(0, y); }
  g.stroke(); g.globalAlpha = 1;
}

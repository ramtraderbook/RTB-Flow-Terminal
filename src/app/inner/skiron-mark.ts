import { ownMarks } from '../infobox.ts';
import type { Palette } from '../theme.ts';

/** The sign in one drawing: the square it is drawn on, its lines with their widths, and the two halves of its sail. */
interface Sign { side: number; lines: readonly (readonly [path: string, wide: number])[]; up: string; down: string }

/**
 * Skiron's mark: the sign it goes by on Discord, the hieroglyph of a sail (𓊡), which the Egyptians also wrote for the wind; Skiron is the Greek north-west
 * wind. The sign's own lines are too fine for a chart, so it is drawn here with stronger ones: a sail between its two yards, blown to the right, on its mast.
 * The upper half is in the colour of forced buying and the lower one in the colour of forced selling, as its map stands about the price: the line between them.
 *
 * SMALL is what the chart has room for, on its own 14 px; WHOLE has the ropes above the yard and the fork of the mast too, as the sign is written.
 */
const SMALL: Sign = {
  side: 14, lines: [['M.8 2.7Q7 1.5 13.2 2.7M.8 9.3Q7 10.7 13.2 9.1', 1.4], ['M2.5 2.5Q4.7 5.9 2.5 9.4M10.9 2.4Q13.1 5.9 10.9 9.5', 1.2], ['M7 10.3V13.4', 1.6]],
  up: 'M2.9 3.2Q7 2.4 11.2 3.1Q12 4.4 12 5.5H3.6Q3.6 4.4 2.9 3.2Z', down: 'M3.6 6.4H12Q12 7.6 11.2 8.8Q7 9.8 2.9 8.8Q3.6 7.6 3.6 6.4Z',
};
const WHOLE: Sign = {
  side: 24, lines: [['M1.2 5.2Q12 3.2 22.8 5.2M1.2 14.6Q12 17 22.8 14.3', 2], ['M4.4 4.9Q7.7 9.8 4.2 15M19 4.8Q22.4 9.8 18.9 15M9.9 1.1L9.7 3.6M14.1 1.1L14.3 3.6M8.9 16.4V17.5L12 20L15.1 17.5V16.4', 1.7], ['M12 20V22.9', 2]],
  up: 'M5.4 6Q12 4.7 19.6 5.9Q20.7 7.6 20.8 9.1H6.6Q6.4 7.6 5.4 6Z', down: 'M6.6 10.6H20.8Q20.6 12.3 19.4 14Q12 15.7 5.2 14.2Q6.5 12.3 6.6 10.6Z',
};
const signFor = (size: number): Sign => size < 20 ? SMALL : WHOLE;

const paths = new Map<Sign, { lines: { path: Path2D; wide: number }[]; up: Path2D; down: Path2D }>();
/** The mark on a canvas, `size` px, its middle at (x, y). */
export function paintSkironMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, p: Pick<Palette, 'text' | 'bid' | 'ask'>): void {
  const sign = signFor(size); let drawn = paths.get(sign);
  if (!drawn) paths.set(sign, drawn = { lines: sign.lines.map(([path, wide]) => ({ path: new Path2D(path), wide })), up: new Path2D(sign.up), down: new Path2D(sign.down) });
  ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / sign.side, size / sign.side);
  ctx.fillStyle = p.bid; ctx.fill(drawn.up); ctx.fillStyle = p.ask; ctx.fill(drawn.down);
  ctx.strokeStyle = p.text; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
  for (const { path, wide } of drawn.lines) { ctx.lineWidth = wide; ctx.stroke(path); }
  ctx.restore();
}
/** The same in the page, in the text's colour and the theme's two sides. */
export const skironMark = (size: number): string => {
  const { side, lines, up, down } = signFor(size);
  return `<svg class="skiron-mark" viewBox="0 0 ${side} ${side}" width="${size}" height="${size}" aria-hidden="true"><path class="up" d="${up}" fill="var(--bid)"/><path class="down" d="${down}" fill="var(--ask)"/>`
    + `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${lines.map(([path, wide]) => `<path d="${path}" stroke-width="${wide}"/>`).join('')}</g></svg>`;
};

/** The name it goes by on a card's line (`InfoLine.mark`). */
export const SKIRON_MARK = 'skiron';
ownMarks.set(SKIRON_MARK, paintSkironMark);

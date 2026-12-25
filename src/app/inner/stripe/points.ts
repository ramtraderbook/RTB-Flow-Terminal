import { AFTER_ARROW, BEFORE, PITCH, PRINT, PRINT_SPACE, ROWS, written, type Written } from '../argus-lamps.ts';
import { columnsOf } from './lamps.ts';
import { RIM, canvasOf, contextOf, type Ctx, type Face, type Room } from './kit.ts';

/** What the displays with square points share: the letters of the lamps (argus-lamps.ts), larger arrows, and how a point is drawn. */

const drawn = (rows: readonly string[], from: number): number[] => Array.from({ length: rows[0]!.length }, (_, c) => rows.reduce((a, r, k) => r[c] === '#' ? a | 1 << from + k : a, 0));
/** Which way, before the words: seven points wide. */
export const ARROW: Readonly<Record<'up' | 'down', readonly number[]>> = { up: drawn(['...#...', '..###..', '.#####.', '#######'], 4), down: drawn(['#######', '.#####.', '..###..', '...#...'], 4) };
/** How many columns the arrow takes with the dark ones after it. */
export const beforeOf = (face: Pick<Face, 'arrow'>): number => face.arrow ? ARROW.up.length + AFTER_ARROW : 0;
export const columnsIn = ({ wide }: Room): number => columnsOf(wide) + BEFORE;
export const topOf = ({ h, r }: Room): number => (h - ROWS * PITCH * r) / 2;

/** The longest of the texts there is room for, in points or, where its letters are not among them, in small print. */
export function textIn(face: Face, room: Room): Written {
  const measure = contextOf(canvasOf(1, 1)); measure.font = PRINT; measure.letterSpacing = `${PRINT_SPACE}px`; return written(face.words, columnsIn(room) - BEFORE - beforeOf(face), s => measure.measureText(s).width);
}
/**
 * Points lit from column `first` on, `p` pixels each: a full one inside a paler one, so that a line of them reads as a line; where a point is two by two pixels it
 * is all full. Every edge falls on a whole pixel, so that on a screen of 1.25 they are sharp, if not all of one size. `shift`: where column 0 stands.
 */
export function points(x: Ctx, columns: readonly number[], first: number, room: Room, shift = 0): void {
  const p = PITCH * room.r, top = topOf(room), full = x.globalAlpha, put = (inset: number): void => { columns.forEach((bits, i) => { const left = Math.round((first + i) * p), wide = Math.round((first + i + 1) * p) - left - inset; for (let k = 0; k < ROWS; k++) if (bits >> k & 1) { const y = Math.round(top + k * p); x.fillRect(shift + left, y, wide, Math.round(top + (k + 1) * p) - y - inset); } }); };
  if (p < 3) { put(0); return; } x.globalAlpha = full * 0.55; put(0); x.globalAlpha = full; put(Math.max(1, Math.round(p / 6)));
}
/** Every point of a column. */
export const FULL = (1 << ROWS) - 1;
/** Where column 0 stands on the stripe. */
export const leftOf = ({ r }: Room): number => Math.round(RIM * r);
export function print(x: Ctx, text: string, left: number, { h, r }: Room): void { x.save(); x.translate(left, 0); x.scale(r, r); x.font = PRINT; x.letterSpacing = `${PRINT_SPACE}px`; x.textBaseline = 'middle'; x.fillText(text, 0, h / r / 2 + 0.5); x.restore(); }

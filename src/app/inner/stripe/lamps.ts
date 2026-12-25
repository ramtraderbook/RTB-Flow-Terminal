import { AFTER_ARROW, ARROWS, BEFORE, GLASS, PITCH, PRINT, PRINT_SPACE, ROWS, TONES, written } from '../argus-lamps.ts';
import { RIM, LAMP_ROOM, canvasOf, contextOf, glowing, lampAt, round, windowOf, type Ctx, type Display, type Room } from './kit.ts';

/** Round lamps behind smoked glass, the first there was: a letter is five of them wide and seven high, and what is new runs in from the right, a column at a time. */

/** How many columns the words have on a stripe `width` of the page's pixels wide. */
export const columnsOf = (width: number): number => Math.floor((width - 2 * RIM - LAMP_ROOM) / PITCH) - BEFORE;
interface Lit { readonly strip: HTMLCanvasElement }
const columnsIn = ({ wide }: Room): number => columnsOf(wide) + BEFORE;
/** Where the first column stands while the words come in. */
const placeOf = (columns: number, at: number): number => Math.max(BEFORE, columns - Math.floor(at * (columns - BEFORE)));
/** The top of the lamps' first row. */
const topOf = ({ h, r }: Room): number => (h - ROWS * PITCH * r) / 2;

/** One lamp in its cell of `p` pixels. Where that is two by two a circle would be a dim square: one full pixel and three paler ones (`small`) read as a lamp there. */
function lamp(x: Ctx, left: number, top: number, p: number, radius: number, small: readonly number[]): void {
  if (p === 2) small.forEach((full, i) => { x.globalAlpha = full; x.fillRect(left + i % 2, top + (i >> 1), 1, 1); }); else round(x, left + p / 2, top + p / 2, radius); x.globalAlpha = 1;
}
const LIT = [1, 0.8, 0.8, 0.45], DARK = [1, 0.5, 0.5, 0.2];

export const LAMPS: Display<Lit> = {
  run: 4_500,
  ground(x, room) {
    windowOf(x, room, '#020302', [GLASS, '#0b0e0c', '#060807']); const { r } = room, p = PITCH * r, top = topOf(room), columns = columnsIn(room);
    // Every lamp dark, just to be seen behind the glass.
    x.fillStyle = 'rgba(255, 255, 255, .075)'; for (let i = 0; i < columns; i++) for (let k = 0; k < ROWS; k++) lamp(x, RIM * r + i * p, top + k * p, p, 0.55 * r, DARK);
  },
  lay(face, room, inks) {
    const { h, r } = room, p = PITCH * r, y = topOf(room), arrow = face.arrow ? ARROWS[face.arrow] : [], before = face.arrow ? arrow.length + AFTER_ARROW : 0, measure = contextOf(canvasOf(1, 1));
    measure.font = PRINT; measure.letterSpacing = `${PRINT_SPACE}px`; const text = written(face.words, columnsIn(room) - BEFORE - before, s => measure.measureText(s).width);
    // Its edge falls on the same part of a pixel as where it comes to stand, so that its lamps lie exactly over the glass's.
    const rest = (RIM + BEFORE * PITCH) * r, edge = 4 * r, off = rest - Math.floor(rest) + edge, plain = canvasOf(off + (before + text.wide) * p + edge, h), x = contextOf(plain);
    const light = (columns: readonly number[], from: number, colour: string): void => { x.fillStyle = colour; columns.forEach((bits, i) => { for (let k = 0; k < ROWS; k++) if (bits >> k & 1) lamp(x, off + (from + i) * p, y + k * p, p, 0.92 * r, LIT); }); };
    if (face.arrow) light(arrow, 0, inks[face.arrow]);
    if ('columns' in text) light(text.columns, before, TONES[face.tone]);
    else { x.fillStyle = TONES[face.tone]; x.setTransform(r, 0, 0, r, off + before * p, 0); x.font = PRINT; x.letterSpacing = `${PRINT_SPACE}px`; x.textBaseline = 'middle'; x.fillText(text.print, 0, h / r / 2 + 0.5); x.setTransform(1, 0, 0, 1, 0, 0); }
    return { strip: glowing(plain, r, 2, face.tone === 'idle' ? 0 : 0.5) };
  },
  step: (_said, at, room) => placeOf(columnsIn(room), at),
  draw(x, { strip }, _was, at, room) {
    const { h, r } = room, p = PITCH * r, columns = columnsIn(room); x.save(); x.beginPath(); x.rect(RIM * r, 0, columns * p, h); x.clip(); x.drawImage(strip, Math.floor(RIM * r + placeOf(columns, at) * p) - 4 * r, 0); x.restore();
  },
  more(x, lit, room) { lampAt(x, room, lit ? TONES.news : null); },
};

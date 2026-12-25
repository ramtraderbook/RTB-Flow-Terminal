import { ABOVE, BEFORE, PITCH, lampsOf } from '../argus-lamps.ts';
import { RIM, LAMP_ROOM, canvasOf, clamp, contextOf, glowing, windowOf, type Display, type Tone } from './kit.ts';
import { ARROW, beforeOf, columnsIn, leftOf, points, print, textIn } from './points.ts';

/**
 * A vacuum fluorescent display, as a hi-fi set or a cash register has one: blue-green light in blocks of five by seven points, a block to a letter, the dark
 * ones faintly there to the end of the row, and the fine wires of its cathode across them all. A block flashes whole and settles on its letter, from left to right.
 */
const RUN = 1_150, STAGGER = 26, FLASH = 90, SETTLE = 200, GAP = 1, BLOCK = 5;
const INK: Readonly<Record<Tone, { readonly core: string; readonly glow: number }>> = { news: { core: '#8ffff0', glow: 0.75 }, warning: { core: '#ffa14a', glow: 0.7 }, idle: { core: '#3e9d92', glow: 0.2 } };
const EDGE = 5;

interface Block { readonly left: number; readonly at: number; readonly wide: number; readonly lit: HTMLCanvasElement | null; readonly whole: HTMLCanvasElement | null }
interface Said { readonly blocks: readonly Block[]; readonly dark: HTMLCanvasElement }
const WHOLE = 0b1111111 << ABOVE;

export const TUBE: Display<Said> = {
  run: RUN,
  ground(x, room) { windowOf(x, room, '#020303', ['#0e1a1a', '#071011', '#040a0b'], '#befff517'); },
  lay(face, room, inks) {
    const { h, r } = room, p = PITCH * r, edge = Math.round(EDGE * r), text = textIn(face, room), { core, glow } = INK[face.tone], blocks: Block[] = [], columns = columnsIn(room), dark = canvasOf(columns * p, h), d = contextOf(dark);
    const sprite = (bits: readonly number[], at: number, ink: string): HTMLCanvasElement => { const c = canvasOf(bits.length * p + 2 * edge, h), x = contextOf(c); x.fillStyle = ink; points(x, bits, at, room, edge - Math.round(at * p)); return glowing(c, r, 2.1, glow); };
    const add = (bits: readonly number[], at: number, ink = core): void => { blocks.push({ left: Math.round(at * p) - edge, at, wide: bits.length, lit: bits.some(Boolean) ? sprite(bits, at, ink) : null, whole: sprite(bits.map(() => WHOLE), at, ink) }); };
    let at = BEFORE; if (face.arrow) { add(ARROW[face.arrow], at, inks[face.arrow]); at += beforeOf(face); }
    if ('columns' in text) for (const letter of letters(face.words, text.columns)) { add(letter, at); at += letter.length + GAP; }
    else { const c = canvasOf(text.wide * p + 2 * edge, h), q = contextOf(c); q.fillStyle = core; print(q, text.print, edge, room); blocks.push({ left: Math.round(at * p) - edge, at, wide: 0, lit: glowing(c, r, 2.1, glow), whole: null }); at += text.wide + GAP; }
    // The points that are dark: every letter's own block, and blocks of five from there on.
    d.fillStyle = '#82ffeb13'; const block = (from: number, wide: number): void => { points(d, Array.from({ length: Math.max(0, Math.min(wide, columns - from)) }, () => WHOLE), from, room); };
    for (const b of blocks) block(b.at, b.wide); for (let k = at; k < columns; k += BLOCK + GAP) block(k, BLOCK);
    return { blocks, dark };
  },
  draw(x, said, was, at, room) {
    const { r, h } = room, left = leftOf(room), now = at * RUN, put = (c: HTMLCanvasElement | null, b: Block, strength: number): void => { if (!c) return; x.globalAlpha = strength; x.drawImage(c, left + b.left, 0); x.globalAlpha = 1; };
    x.drawImage(said.dark, left, 0);
    if (at >= 1) for (const b of said.blocks) put(b.lit, b, 1);
    else {
      const swept = Math.max(0, now / STAGGER) * (BLOCK + GAP); for (const b of was?.blocks ?? []) if (b.at > swept) put(b.lit, b, 1);
      said.blocks.forEach((b, i) => { const t = now - i * STAGGER; if (t < 0) return; if (t < FLASH) put(b.whole ?? b.lit, b, 0.8); else put(b.lit, b, 0.4 + 0.6 * clamp((t - FLASH) / SETTLE)); });
    }
    // The wires of the cathode, which stand before the light.
    if (r >= 1.5) { x.fillStyle = '#00000047'; for (const y of [0.33, 0.66]) x.fillRect(left, Math.round(h * y), room.w - (2 * RIM + LAMP_ROOM) * r, 1); }
  },
  more(x, lit, { w, h, r }) { const at = w - (RIM + LAMP_ROOM / 2) * r, k = 3 * r; x.fillStyle = lit ? INK.news.core : '#82ffeb1a'; if (lit) { x.shadowColor = '#4df5dd'; x.shadowBlur = 6 * r; } x.fillRect(Math.round(at - k), Math.round(h / 2 - k), Math.round(2 * k), Math.round(2 * k)); x.shadowBlur = 0; },
};
/** The columns of the text that was chosen, letter by letter. */
function letters(texts: readonly string[], columns: readonly number[]): (readonly number[])[] {
  const text = texts.find(t => { const own = lampsOf(t); return own?.length === columns.length && own.every((bits, i) => bits === columns[i]); }) ?? '';
  const out: string[] = []; for (const c of text.normalize('NFD')) if (/\p{M}/u.test(c) && out.length) out[out.length - 1] += c; else out.push(c); return out.map(c => lampsOf(c)!);
}

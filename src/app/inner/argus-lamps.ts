/**
 * The letters of the stripe in the bottom bar (argus-stripe.ts), lamp by lamp: capitals, digits and a few signs, seven rows high and each as wide as it needs
 * to be, for the languages written in Latin or Cyrillic letters. The rows above are for accents, those below for tails. Pure, tests/inner-argus-lamps.test.mts.
 */
/** The stripe's rows, and the ones above the letters. */
export const ROWS = 11, ABOVE = 2;
/** From one lamp to the next (CSS px); the dark columns before the words, and those between an arrow and them. */
export const PITCH = 2, BEFORE = 3, AFTER_ARROW = 3;
/** The colours of what it says: news, a warning, and all that is neither. */
export const TONES = { news: '#ffe9c9', warning: '#ffb02e', idle: '#8a837b' } as const;
/** The glass where it is lightest: what the arrow's colours have to stand out from. And the small print on it, with the room between two letters (CSS px). */
export const GLASS = '#161b18', PRINT = '600 14px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif', PRINT_SPACE = 1;

const DRAWN: readonly (readonly [letters: string, drawn: string])[] = [['ABCDEFGHIJKLMNOPQRSTUVWXYZ', `
..#.. ####. .###. ####. ##### ##### .###. #...# ### ..### #...# #... #...# #...# .###. ####. .###. ####. .#### ##### #...# #...# #...# #...# #...# #####
.#.#. #...# #...# #...# #.... #.... #...# #...# .#. ...#. #..#. #... ##.## ##..# #...# #...# #...# #...# #.... ..#.. #...# #...# #...# #...# #...# ....#
#...# #...# #.... #...# #.... #.... #.... #...# .#. ...#. #.#.. #... #.#.# ##..# #...# #...# #...# #...# #.... ..#.. #...# #...# #...# .#.#. .#.#. ...#.
#...# ####. #.... #...# ####. ####. #.### ##### .#. ...#. ##... #... #.#.# #.#.# #...# ####. #...# ####. .###. ..#.. #...# #...# #.#.# ..#.. ..#.. ..#..
##### #...# #.... #...# #.... #.... #...# #...# .#. ...#. #.#.. #... #...# #..## #...# #.... #.#.# #.#.. ....# ..#.. #...# #...# #.#.# .#.#. ..#.. .#...
#...# #...# #...# #...# #.... #.... #...# #...# .#. #..#. #..#. #... #...# #..## #...# #.... #..#. #..#. ....# ..#.. #...# .#.#. ##.## #...# ..#.. #....
#...# ####. .###. ####. ##### #.... .###. #...# ### .##.. #...# #### #...# #...# .###. #.... .##.# #...# ####. ..#.. .###. ..#.. #...# #...# ..#.. #####`],
['0123456789.,:·\'-−+%/()!?', `
.##. .#. .##. ###. #..# #### .##. #### .##. .##. . .. . . # ... .... ..... ##..# ...# .# #. # .##.
#..# ##. #..# ...# #..# #... #... ...# #..# #..# . .. # . # ... .... ..#.. ##..# ...# #. .# # #..#
#..# .#. ...# ...# #..# #... #... ...# #..# #..# . .. . . # ... .... ..#.. ...#. ..#. #. .# # ...#
#..# .#. ..#. .##. #### ###. ###. ..#. .##. .### . .. . # . ### #### ##### ..#.. ..#. #. .# # ..#.
#..# .#. .#.. ...# ...# ...# #..# ..#. #..# ...# . .. . . . ... .... ..#.. .#... .#.. #. .# # .#..
#..# .#. #... ...# ...# ...# #..# .#.. #..# ...# . .# # . . ... .... ..#.. #..## #... #. .# . ....
.##. ### #### ###. ...# ###. .##. .#.. .##. .##. # .# . . . ... .... ..... #..## #... .# #. # .#..
.... ... .... .... .... .... .... .... .... .... . #. . . . ... .... ..... ..... .... .. .. . ....`],
['БГҐДЖЗИЛПУФЦЧШЩЪЫЬЭЮЯЄÆŒ', `
##### #### ...# ..##. #.#.# .###. #...# ..### ##### #...# ..#.. #..#. #...# #.#.# #.#.#. ##... #....# #... .###. #..##. .#### .###. ..#### .#####
#.... #... #### .#.#. #.#.# #...# #...# .#..# #...# #...# .###. #..#. #...# #.#.# #.#.#. .#... #....# #... #...# #.#..# #...# #...# .#.#.. #..#..
#.... #... #... .#.#. #.#.# ....# #..## .#..# #...# #...# #.#.# #..#. #...# #.#.# #.#.#. .#... #....# #... ....# #.#..# #...# #.... #..#.. #..#..
####. #... #... .#.#. .###. ..##. #.#.# .#..# #...# .#### #.#.# #..#. .#### #.#.# #.#.#. .###. ###..# ###. ..### ###..# .#### ###.. #..### #..##.
#...# #... #... .#.#. #.#.# ....# ##..# .#..# #...# ....# #.#.# #..#. ....# #.#.# #.#.#. .#..# #..#.# #..# ....# #.#..# ..#.# #.... ####.. #..#..
#...# #... #... .#.#. #.#.# #...# #...# .#..# #...# ....# .###. #..#. ....# #.#.# #.#.#. .#..# #..#.# #..# #...# #.#..# .#..# #...# #..#.. #..#..
####. #... #... ##### #.#.# .###. #...# #...# #...# .###. ..#.. ##### ....# ##### ###### .###. ###..# ###. .###. #..##. #...# .###. #..### .#####
..... .... .... #...# ..... ..... ..... ..... ..... ..... ..... ....# ..... ..... .....# ..... ...... .... ..... ...... ..... ..... ...... ......`]];

/** What stands over a letter, in the rows above it, and under it: grave, acute, circumflex, tilde, breve, dot, two dots, caron; cedilla. */
const MARKS: Readonly<Record<string, readonly [from: number, drawn: string]>> = {
  '\u0300': [0, '#..\n.#.'], '\u0301': [0, '..#\n.#.'], '\u0302': [0, '.#.\n#.#'], '\u0303': [0, '.#.#\n#.#.'], '\u0306': [0, '#.#\n.#.'], '\u0307': [0, '#'], '\u0308': [0, '#.#'], '\u030c': [0, '#.#\n.#.'], '\u0327': [ABOVE + 7, '.#.\n#..'],
};
/** Letters that look the same in both scripts, and signs that are written as another one is. */
const SAME: Readonly<Record<string, string>> = Object.fromEntries([...'АAВBЕEКKМMНHОOРPСCТTХXІIЈJ'.matchAll(/(.)(.)/gu)].map(m => [m[1]!, m[2]!]).concat([['’', '\''], ['–', '-'], ['…', '.'], ['\u00a0', ' '], ['\u202f', ' ']]));

/** A picture as columns, bit k of a column its k-th row from the top. */
const columns = (rows: readonly string[], from: number): number[] => Array.from({ length: Math.max(...rows.map(r => r.length)) }, (_, c) => rows.reduce((a, r, k) => r[c] === '#' ? a | 1 << from + k : a, 0));
const LETTERS = new Map<string, readonly number[]>([[' ', [0, 0, 0]]]), OVER = new Map(Object.entries(MARKS).map(([mark, [from, drawn]]) => [mark, columns(drawn.split('\n'), from)]));
for (const [letters, drawn] of DRAWN) { const rows = drawn.trim().split('\n').map(r => r.split(' ')); [...letters].forEach((letter, i) => { LETTERS.set(letter, columns(rows.map(r => r[i]!), ABOVE)); }); }

/** A text in capitals as columns of lamps, one dark between two letters; null where a letter of it is not among these. */
export function lampsOf(text: string): number[] | null {
  const out: number[] = []; let from = 0;
  for (const c of text.normalize('NFD')) {
    const over = OVER.get(c), letter = LETTERS.get(SAME[c] ?? c); if (!over && !letter) return null;
    if (letter) { if (out.length) out.push(0); from = out.length; out.push(...letter); continue; }
    // Over the middle of the letter it belongs to, which stands last.
    const at = from + Math.floor((out.length - from - over!.length) / 2); over!.forEach((bits, i) => { if (at + i >= from && at + i < out.length) out[at + i]! |= bits; });
  }
  return out;
}
/** Which way, before the words. */
export const ARROWS: Readonly<Record<'up' | 'down', readonly number[]>> = { up: columns(['', '', '..#..', '.###.', '#####'], ABOVE), down: columns(['', '', '#####', '.###.', '..#..'], ABOVE) };

/** A text in lamps, or, where its letters are not among them (Japanese, Korean, Chinese), in small print; `wide`: how many columns it takes. */
export type Written = { readonly columns: readonly number[]; readonly wide: number } | { readonly print: string; readonly wide: number };
/** The first of the texts that fits in `room` columns, else the last. `measure`: how wide small print is (px). Each is weighed with its widest figures, so that a clock running down keeps the words beside it. */
export function written(texts: readonly string[], room: number, measure: (text: string) => number): Written {
  let last: Written = { columns: [], wide: 0 };
  for (const text of texts) { const lamps = lampsOf(text), most = text.replace(/\d/g, '0'); last = lamps ? { columns: lamps, wide: lamps.length } : { print: text, wide: Math.ceil(measure(text) / PITCH) }; if ((lamps ? lampsOf(most)!.length : last.wide) <= room) break; }
  return last;
}

import { language } from './i18n.ts';

/**
 * Text that runs along a narrow strip: a folded column's edge tabs, the names in thin lanes, a gap's words, the book's column while it fills.
 *
 * Latin and Cyrillic words are laid on their side and read from the foot up. Chinese, Japanese and Korean are written down a column with every
 * character standing; laid on their side, or turned upside down with their strip, they read wrongly (a Chinese visitor, 2026-12-17). Which of
 * the two a page does follows from the script its language is written in (`writesDown`), never from a list of languages, and holds for all of
 * its vertical text, so neighbours read the same way even where one of them is a Latin name.
 *
 * A stylesheet has `writing-mode: vertical-rl` for it and turns that text half round only under `html:not([data-vertical="down"])`
 * (i18n-load.ts writes the attribute). A canvas has nothing, so `paintDown` places the characters itself.
 */

/** The scripts (ISO 15924) written down a column with their characters standing. */
const DOWN = /^(Han[sti]|Jpan|Hira|Kana|Hrkt|Kore|Hang|Bopo)$/;

/** Whether the language `code` (`zh`, `ja-JP`) is written in such a script. */
export function writesDown(code: string): boolean {
  try { return DOWN.test(new Intl.Locale(code).maximize().script ?? ''); } catch { return false; }
}

let known = { code: '', down: false };
/** Whether the page's vertical text runs down with its characters standing: its language's script decides. Asked by every frame that paints some. */
export function textRunsDown(): boolean {
  const code = language();
  if (known.code !== code) known = { code, down: writesDown(code) };
  return known.down;
}

/** The characters that stand in a column: the ideographs, kana and Hangul, and the full-width signs drawn the same either way. */
const STANDS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}・！？％＆＃＠＋０-９Ａ-Ｚａ-ｚ、。，．]/u;
/** Those that stand in the cell's upper right corner there, and in its lower left when written across: small kana a little, stops and commas across the cell. */
const SMALL = /[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ]/u, STOP = /[、。，．]/u;

/**
 * A piece of text down a column: a standing character (or a short number), or a run turned a quarter clockwise (Latin words, and signs that
 * follow the line: brackets, dashes, the ellipsis and the mark of a long vowel, ー). `at` is its middle down the column, `dx` and `dy` what
 * a small character moves in its cell (px).
 */
export interface DownPiece { text: string; turned: boolean; at: number; dx: number; dy: number }

/**
 * `text` laid down a column, a standing character every `cell` px: its pieces from the top, and how long it is. `measure`: the width of a run in its font.
 * A number of up to three digits stands whole where it is no wider than `across` (the column's width; 0: numbers lie along the line).
 */
export function layDown(measure: (text: string) => number, text: string, cell: number, across = 0): { pieces: DownPiece[]; length: number } {
  const pieces: DownPiece[] = [];
  let length = 0, run = '';
  const put = (words: string, turned: boolean, size: number, dx = 0, dy = 0): void => { pieces.push({ text: words, turned, at: length + size / 2, dx, dy }); length += size; };
  const lie = (words: string): void => { if (words) put(words, true, measure(words)); };
  const flush = (): void => {
    let along = '';
    for (const word of run.split(/(\s+)/)) {
      if (across > 0 && /^\d{1,3}$/.test(word) && measure(word) <= across) { lie(along); along = ''; put(word, false, cell); } else along += word;
    }
    lie(along); run = '';
  };
  for (const ch of text) {
    if (!STANDS.test(ch)) { run += ch; continue; }
    flush();
    if (SMALL.test(ch)) put(ch, false, cell, cell * 0.1, cell * -0.1); else if (STOP.test(ch)) put(ch, false, cell, cell * 0.6, cell * -0.6); else put(ch, false, cell);
  }
  flush();
  return { pieces, length };
}

/** How far apart characters stand in a canvas font (`600 12px sans-serif`): its size and a pixel, as the edge tabs' do (ideographs fill their whole size). */
const cellOf = (font: string): number => Number(/([\d.]+)px/.exec(font)?.[1] ?? 10) + 1;

/** How long `text` is down a column in the context's font. */
export const downLength = (ctx: CanvasRenderingContext2D, text: string, across = 0): number => layDown(words => ctx.measureText(words).width, text, cellOf(ctx.font), across).length;

/** Write `text` down a column from (`x`, `y`), the middle of its top, in the context's font and fill. */
export function paintDown(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, across = 0): void {
  const { pieces } = layDown(words => ctx.measureText(words).width, text, cellOf(ctx.font), across);
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const { text: words, turned, at, dx, dy } of pieces) {
    if (!words.trim()) continue;
    if (!turned) { ctx.fillText(words, x + dx, y + at + dy + 0.5); continue; }
    ctx.save(); ctx.translate(x, y + at); ctx.rotate(Math.PI / 2); ctx.fillText(words, 0, 0.5); ctx.restore();
  }
  ctx.restore();
}

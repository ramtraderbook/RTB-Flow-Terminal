import type { LegendBlock } from '../positions/legend.ts';
import { fitText } from '../text-fit.ts';
import type { Palette } from '../theme.ts';
import { paintSkironMark } from './skiron-mark.ts';
import type { LegendWords } from './skiron-words.ts';

/**
 * Skiron's line in the map's legend, under the candle's figures as the PnL positions' (positions/legend.ts): what the map of the next hour says.
 */
const FONT = '11px ui-sans-serif, system-ui, sans-serif', ROW_H = 14, TOP = 7;
/** The room the "?" takes after the line, px. */
export const WHY_W = 20;
/** The room its mark takes before the line, px. */
const MARK_W = 17;

export interface SkironLegend {
  readonly room: number; readonly palette: Palette; readonly words: LegendWords;
  /** The room kept for the "?" and where it goes, in the drawing's own pixels; a phone has none. */
  readonly why: ((x: number, y: number) => void) | null;
}
let held: { key: string; block: LegendBlock } | null = null;

/** Laid out once for each words, room and palette, then only drawn: the pointer's layer draws the legend on every move. */
export function skironLegend(ctx: CanvasRenderingContext2D, o: SkironLegend): LegendBlock {
  const p = o.palette, max = Math.max(120, Math.floor(o.room - 14)), key = [max, p.bid, p.ask, p.text, p.muted, p.bg, o.why ? 1 : 0, o.words.texts.join('\n')].join('|');
  if (held?.key === key) return held.block;
  const font = ctx.font; ctx.font = FONT;
  const wide = (text: string): number => ctx.measureText(text).width, room = max - (o.why ? WHY_W : 0), { texts, share, side } = o.words;
  const line = texts.find(text => wide(text) <= room) ?? fitText(wide, texts[texts.length - 1]!, room), textW = wide(line);
  // Its mark before the line, where the words still fit whole beside it.
  const ahead = textW + MARK_W <= room ? MARK_W : 0, lineW = textW + ahead;
  // The share stands in its side's colour, wherever the language puts it in the sentence.
  const cut = share ? line.lastIndexOf(share) : -1, before = cut > 0 ? wide(line.slice(0, cut)) : 0, after = cut > 0 ? wide(line.slice(0, cut + share.length)) : 0;
  ctx.font = font;
  const width = lineW + (o.why ? WHY_W : 0), height = TOP + ROW_H + 2, why = o.why;
  const block: LegendBlock = { width, height, paint: (c, x, y) => {
    c.save(); c.font = FONT; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.globalAlpha = 0.12; c.fillStyle = p.text; c.fillRect(x, y + 3, width, 1); c.globalAlpha = 1;
    const mid = y + TOP + ROW_H / 2, at = x + ahead;
    if (ahead) paintSkironMark(c, x + 7, mid, 14, p);
    c.fillStyle = side ? p.text : p.muted;
    if (cut > 0 && side) { c.fillText(line.slice(0, cut), at, mid + 4); c.fillText(line.slice(cut + share.length), at + after, mid + 4); c.fillStyle = side === 'buy' ? p.bid : p.ask; c.fillText(share, at + before, mid + 4); }
    else c.fillText(line, at, mid + 4);
    c.restore();
    why?.(x + lineW + 6, mid);
  } };
  held = { key, block };
  return block;
}

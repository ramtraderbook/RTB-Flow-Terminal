import { rgbaHex } from '../colour.ts';
import { t } from '../i18n.ts';
import type { LegendBlock } from '../positions/legend.ts';
import { fitText } from '../text-fit.ts';
import type { Palette } from '../theme.ts';
import { shareText, tintOf } from './skiron-map.ts';
import { paintSkironMark } from './skiron-mark.ts';
import type { PastSaid } from './skiron-past.ts';
import type { LegendWords } from './skiron-words.ts';

/**
 * Skiron's lines in the map's legend, under the candle's figures as the PnL positions' (positions/legend.ts): what the map of the next hour says, and
 * over the hourly maps the scale they are tinted by, both sides against each other from nothing to the darkest shade, which says the share it stands for.
 */
const FONT = '11px ui-sans-serif, system-ui, sans-serif', ROW_H = 14, TOP = 7;
/** The room the "?" takes after the first line, px. */
export const WHY_W = 20;
/** The room its mark takes before the first line, px. */
const MARK_W = 17;
/** One side's ramp on the scale's line, px. */
const RAMP_W = 44, RAMP_H = 8;

/** The two sides' shades against each other, from forced selling's darkest at the left (0) to forced buying's (1); where they meet each fades out in its own colour. */
function shades(p: Palette): { at: number; ink: string }[] {
  const steps = 6, one = (side: string, way: 1 | -1): { at: number; ink: string }[] => Array.from({ length: steps + 1 }, (_, i) => ({ at: (1 + way * i / steps) / 2, ink: rgbaHex(side, tintOf(i / steps, 1)) }));
  return [...one(p.ask, -1).reverse(), ...one(p.bid, 1)];
}
/** They as a background of the page: the Heatmap deck's key. */
export const sidesRamp = (p: Palette): string => `linear-gradient(to right, ${shades(p).map(s => `${s.ink} ${+(100 * s.at).toFixed(1)}%`).join(', ')}), ${p.bg}`;

export interface SkironLegend {
  readonly room: number; readonly palette: Palette; readonly words: LegendWords;
  /** Over the hourly maps: what their last drawing says (skiron-past.ts), else null. */
  readonly past: PastSaid | null;
  /** The room kept for the "?" and where it goes, in the drawing's own pixels; a phone has none. */
  readonly why: ((x: number, y: number) => void) | null;
}
let held: { key: string; block: LegendBlock } | null = null;

/** Laid out once for each words, room and palette, then only drawn: the pointer's layer draws the legend on every move. */
export function skironLegend(ctx: CanvasRenderingContext2D, o: SkironLegend): LegendBlock {
  const p = o.palette, max = Math.max(120, Math.floor(o.room - 14)), said = o.past, key = [max, p.bid, p.ask, p.text, p.muted, p.bg, o.why ? 1 : 0, o.words.texts.join('\n'), said ? `${said.state}${said.top}` : ''].join('|');
  if (held?.key === key) return held.block;
  const font = ctx.font; ctx.font = FONT;
  const wide = (text: string): number => ctx.measureText(text).width, room = max - (o.why ? WHY_W : 0), { texts, share, side } = o.words;
  const line = texts.find(text => wide(text) <= room) ?? fitText(wide, texts[texts.length - 1]!, room), textW = wide(line);
  // Its mark before the line, where the words still fit whole beside it.
  const ahead = textW + MARK_W <= room ? MARK_W : 0, lineW = textW + ahead;
  // The share stands in its side's colour, wherever the language puts it in the sentence.
  const cut = share ? line.lastIndexOf(share) : -1, before = cut > 0 ? wide(line.slice(0, cut)) : 0, after = cut > 0 ? wide(line.slice(0, cut + share.length)) : 0;
  let scale: { w: number; draw: (c: CanvasRenderingContext2D, x: number, mid: number) => void } | null = null;
  if (said?.state === 'drawn') {
    const most = `≥ ${shareText(said.top)}`, sell = t('forced selling'), buy = t('forced buying'), full = `${sell} ${most}`, tail = `${most} ${buy}`, note = t('of an hour\'s map');
    // With the sides' names and what the shares are of where there is room, else the two ends' shares alone.
    const [left, right] = wide(full) + wide(tail) + 2 * RAMP_W + 14 <= max ? [full, tail] : [most, most], ends = wide(left) + wide(right) + 2 * RAMP_W + 14, noted = ends + 8 + wide(note) <= max, leftW = wide(left);
    // One box in one gradient, made once: this is drawn at every move of the pointer.
    const ramp = ctx.createLinearGradient(0, 0, 2 * RAMP_W + 2, 0); for (const s of shades(p)) ramp.addColorStop(s.at, s.ink);
    scale = { w: ends + (noted ? 8 + wide(note) : 0), draw: (c, x, mid) => {
      c.fillStyle = p.text; c.fillText(left, x, mid + 4); const at = x + leftW + 6;
      c.save(); c.translate(at, mid - RAMP_H / 2); for (const fill of [p.bg, ramp]) { c.fillStyle = fill; c.fillRect(0, 0, 2 * RAMP_W + 2, RAMP_H); } c.restore();
      c.fillText(right, at + 2 * RAMP_W + 8, mid + 4);
      if (noted) { c.fillStyle = p.muted; c.fillText(note, x + ends + 8, mid + 4); }
    } };
  } else if (said?.state === 'loading' || said?.state === 'failed') {
    const text = fitText(wide, said.state === 'loading' ? t('Loading the hourly maps…') : t('The hourly maps cannot be loaded right now'), max);
    scale = { w: wide(text), draw: (c, x, mid) => { c.fillStyle = p.muted; c.fillText(text, x, mid + 4); } };
  }
  ctx.font = font;
  const width = Math.max(lineW + (o.why ? WHY_W : 0), scale?.w ?? 0), height = TOP + ROW_H * (scale ? 2 : 1) + 2, why = o.why;
  const block: LegendBlock = { width, height, paint: (c, x, y) => {
    c.save(); c.font = FONT; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.globalAlpha = 0.12; c.fillStyle = p.text; c.fillRect(x, y + 3, width, 1); c.globalAlpha = 1;
    const mid = y + TOP + ROW_H / 2, at = x + ahead;
    if (ahead) paintSkironMark(c, x + 7, mid, 14, p);
    c.fillStyle = side ? p.text : p.muted;
    if (cut > 0 && side) { c.fillText(line.slice(0, cut), at, mid + 4); c.fillText(line.slice(cut + share.length), at + after, mid + 4); c.fillStyle = side === 'buy' ? p.bid : p.ask; c.fillText(share, at + before, mid + 4); }
    else c.fillText(line, at, mid + 4);
    scale?.draw(c, x, mid + ROW_H);
    c.restore();
    why?.(x + lineW + 6, mid);
  } };
  held = { key, block };
  return block;
}

import { clock } from '../format.ts';
import { t, tc } from '../i18n.ts';
import type { LabelBoard } from '../labels.ts';
import { HEAD_ALPHA, HEAD_PITCH, TOOLS_TOP, bodyFont, firstLine, nameFont, rowNameSize } from '../map-top.ts';
import { wrapText } from '../text-fit.ts';
import { cautionInk, textOn, type Palette } from '../theme.ts';
import type { SkironMap } from './files.ts';
import { SKIRON } from './skiron-chart.ts';
import { shareText, skironAge, skironBars, skironJoin, skironSides, wholePercents, type SkironBar, type SkironSide } from './skiron-map.ts';
import { paintSkironMark } from './skiron-mark.ts';

/**
 * The block of the next hour, right of the newest candle: a bar for each price step of Skiron's map, growing from the price axis' side to the left,
 * forced buying always next to the axis and forced selling after it, scaled to the longest one in view. Its head says whose map it is, of which hour,
 * and forced buying's share; its foot forced selling's, so the two are read against each other before any bar is. It draws in the frame the chart draws anyway (heat-pane.ts
 * `skiron`). The laying out is plain functions, tests/inner-skiron-block.test.mts.
 */
/** Its width, and the gap before its hairline; a phone's, whose map is a third as wide, is half that. */
export const BLOCK_W = 72, BLOCK_W_PHONE = 36, BLOCK_GAP = 6, BLOCK_GAP_PHONE = 4;
/** Bars hold words where a step is this high; one of them can come out 2 px lower, a pixel for the gap and one for the rounding. */
const WORDS_H = 12;
/** Skiron's mark at its head (px), and the room before its name. */
const MARK = 14, MARK_GAP = 3;

export interface BlockBar { readonly y0: number; readonly y1: number; readonly buy: number; readonly sell: number; readonly of: SkironBar }
/** `on`: it stands on its own bar, in ink that reads there; else left of the bars, in the side's colour. */
export interface BlockLabel { readonly text: string; readonly side: SkironSide; readonly right: number; readonly y: number; readonly w: number; readonly on: boolean }

/**
 * The bars of a map between the block's edges `x0` and `x1`, and what the longest bar of each side carries. `y0` to `y1`: the height its head and foot
 * leave free, by which the scale goes and in which the labels stand. Where the bars are too thin to hold words the longest leaves room beside it, and
 * a label that fits neither on its bar nor clear of the bars around it is left out.
 */
export function layBars(bars: readonly SkironBar[], o: { x0: number; x1: number; y0: number; y1: number; ph: number; yOf: (price: number) => number; measure: (text: string) => number }): { bars: BlockBar[]; labels: BlockLabel[] } {
  const seen: { y0: number; y1: number; of: SkironBar }[] = []; let low = Infinity;
  for (const of of bars) {
    // Lowest first, each above the last: at the map's top end one of few steps can be thinner than a pixel, and it has one all the same.
    const top = Math.round(o.yOf(of.p1)), y1 = Math.min(low, Math.max(top + 1, Math.round(o.yOf(of.p0)) - 1)), y0 = Math.min(top, y1 - 1); low = y0;
    if (y1 > 0 && y0 < o.ph) seen.push({ y0, y1, of });
  }
  const free = seen.filter(b => b.y1 > o.y0 && b.y0 < o.y1), most = (free.length ? free : seen).reduce((m, b) => Math.max(m, b.of.buy + b.of.sell), 0);
  if (!(most > 0)) return { bars: seen.map(b => ({ ...b, buy: 0, sell: 0 })), labels: [] };
  const longest = (side: SkironSide): { y0: number; y1: number; of: SkironBar } | null => free.reduce<(typeof free)[number] | null>((a, b) => b.of[side] > (a?.of[side] ?? 0) ? b : a, null);
  const buy = longest('buy'), sell = longest('sell'), named = (['buy', 'sell'] as const).flatMap(side => { const bar = side === 'buy' ? buy : sell; return bar ? [{ side, bar, text: shareText(bar.of[side]) }] : []; }).sort((a, b) => b.bar.of[b.side] - a.bar.of[a.side]);
  // By the step at the price and for a share of any width, so that the scale stays as it is when the next minute's map comes.
  const near = bars[bars.length >> 1]!, thin = o.yOf(near.p0) - o.yOf(near.p1) < WORDS_H, beside = thin ? o.measure('0.0 %') + 4 : 0, wide = o.x1 - o.x0 - 3;
  // On a phone's block the room for words beside would leave no bar to read: there a thin map has none.
  const full = wide - beside >= wide * 0.45 ? wide - beside : wide, px = (share: number): number => share / most * full;
  const drawn = seen.map(b => ({ y0: b.y0, y1: b.y1, buy: px(b.of.buy), sell: px(b.of.sell), of: b.of })), labels: BlockLabel[] = [];
  for (const n of named) {
    const at = drawn.find(b => b.of === n.bar.of)!, w = o.measure(n.text), y = Math.max(o.y0 + 6, Math.min(o.y1 - 6, (at.y0 + at.y1) / 2)), length = at[n.side], end = n.side === 'buy' ? o.x1 : o.x1 - at.buy;
    const holds = !thin && at.y1 - at.y0 >= WORDS_H - 2 && y - 5 >= at.y0 && y + 5 <= at.y1;
    let label: BlockLabel | null = null;
    if (holds && length >= w + 6) label = { text: n.text, side: n.side, right: end - 3, y, w, on: true };
    else {
      const left = drawn.reduce((x, b) => b.y1 > y - 6 && b.y0 < y + 6 ? Math.min(x, o.x1 - b.buy - b.sell) : x, o.x1);
      if (left - 3 - w >= o.x0 + 2) label = { text: n.text, side: n.side, right: left - 3, y, w, on: false };
    }
    if (label && y - 6 >= o.y0 && y + 6 <= o.y1 && labels.every(l => Math.abs(l.y - y) >= 12 || label.right <= l.right - l.w - 2 || l.right <= label.right - w - 2)) labels.push(label);
  }
  return { bars: drawn, labels };
}

export interface BlockFrame {
  /** Null while the first one is on its way: the place is kept, so that nothing moves when it comes. */
  readonly map: SkironMap | null;
  /** `now`: the moment its age is judged by; `name`: what its head calls it ("Next hour", or a replay's hour). */
  readonly now: number; readonly name: string;
  /** Its edges (the right one can lie past the plot's, `pw`, as it goes out of view with "now") and the plot's height. */
  readonly x0: number; readonly x1: number; readonly pw: number; readonly ph: number;
  /** Where its head begins: null on the corner tools' row, as every column's, else under what stands over the block there. */
  readonly under: number | null; readonly frame: string | undefined;
  readonly yOf: (price: number) => number; readonly palette: Palette; readonly board: LabelBoard;
}
interface Words { text: string; font: string; ink: string; y: number; in?: number }

export class SkironBlock {
  #bars: { map: SkironMap; join: number; bars: SkironBar[] } | null = null;
  /** What was drawn last, which answers the pointer. */
  #drawn: { x0: number; x1: number; map: SkironMap; bars: BlockBar[] } | null = null;

  bars(map: SkironMap, join: number): readonly SkironBar[] {
    if (this.#bars?.map !== map || this.#bars.join !== join) this.#bars = { map, join, bars: skironBars(map, join) };
    return this.#bars.bars;
  }
  rest(): void { this.#drawn = null; }

  paint(ctx: CanvasRenderingContext2D, o: BlockFrame): void {
    const { x0, x1, ph, map } = o, p = o.palette, w = x1 - x0, narrow = w < 60, roomy = !narrow && ph >= 260;
    const age = map ? skironAge(map, o.now) : 'fresh', alpha = age === 'late' ? 0.4 : 0.85;
    const measureIn = (font: string) => (text: string): number => { ctx.font = font; return ctx.measureText(text).width; };
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, 0, Math.min(x1, o.pw) - x0, ph); ctx.clip();
    ctx.fillStyle = p.bg; ctx.fillRect(x0, 0, w, ph);
    ctx.fillStyle = p.line; ctx.fillRect(x0, 0, 1, ph);
    // The head: its name on the tools' row, then forced buying's share; the foot: forced selling's.
    const size = rowNameSize(true), left = x0 + (narrow ? 5 : 6), room = w - (narrow ? 6 : 9), sides = map ? wholePercents(skironSides(map)) : null, head: Words[] = [], foot: Words[] = [];
    let y = o.under ?? firstLine(o.frame);
    // Whose map it is, by its mark and its name, then of which hour; a phone's has room for the mark alone. Beside the tools it stands on their row.
    const top = o.under ?? TOOLS_TOP + (narrow ? 6 : 1), signed = narrow || measureIn(nameFont(size))(SKIRON) + MARK + MARK_GAP <= room;
    if (narrow) y = Math.max(o.under === null ? y : 0, top + MARK + 3);
    else {
      head.push({ text: SKIRON, font: nameFont(size), ink: p.text, y: top, in: signed ? MARK + MARK_GAP : 0 });
      const hour = wrapText(measureIn(bodyFont(size)), o.name, room, 2); hour.forEach((text, i) => { head.push({ text, font: bodyFont(size), ink: p.text, y: top + 1 + (i + 1) * HEAD_PITCH }); });
      y = Math.max(o.under === null ? y : 0, top + 2 + (hour.length + 1) * HEAD_PITCH);
    }
    const share = (side: SkironSide): { text: string; font: string; ink: string }[] => [{ text: `${sides![side]} %`, font: nameFont(narrow ? 10 : 12), ink: side === 'buy' ? p.bid : p.ask },
      ...(roomy ? wrapText(measureIn(bodyFont(10)), side === 'buy' ? t('forced buying') : t('forced selling'), room, 2).map(text => ({ text, font: bodyFont(10), ink: p.muted })) : [])];
    if (sides) {
      for (const line of share('buy')) { head.push({ ...line, y }); y += HEAD_PITCH; }
      const under = share('sell'); under.forEach((line, i) => { foot.push({ ...line, y: ph - 4 - (under.length - i) * HEAD_PITCH }); });
    }
    // A phone's block has room for a short word: one that is longer in a language is left out, not broken (the legend's line says it whole).
    const short = (texts: string[]): string[] => texts.filter(text => measureIn(bodyFont(10))(text) <= room);
    const said = !map ? narrow ? ['…'] : wrapText(measureIn(bodyFont(10)), t('Loading…'), room, 2) : age !== 'late' ? [] : narrow ? short([tc('late', 'a map'), clock(map.t)]) : wrapText(measureIn(bodyFont(10)), t('late · map from {time}', { time: clock(map.t) }), room, 3);
    for (const text of said) { head.push({ text, font: bodyFont(10), ink: map ? cautionInk(p) : p.muted, y }); y += HEAD_PITCH; }
    const headEnd = y + 3, footStart = foot.length ? foot[0]!.y - 3 : ph;

    if (map) {
      const px = o.yOf(map.mark) - o.yOf(map.mark + 1), join = skironJoin(map, px), all = this.bars(map, join), laid = layBars(all, { x0, x1, y0: headEnd, y1: footStart, ph, yOf: o.yOf, measure: measureIn(nameFont(10)) });
      this.#drawn = { x0, x1, map, bars: laid.bars };
      ctx.globalAlpha = alpha;
      for (const [side, ink] of [['buy', p.bid], ['sell', p.ask]] as const) {
        ctx.fillStyle = ink;
        for (const b of laid.bars) if (b[side] > 0) ctx.fillRect(side === 'buy' ? x1 - b.buy : x1 - b.buy - b.sell, b.y0, b[side], b.y1 - b.y0);
      }
      // What lies past the map's ends, said where the end is in view and has room.
      ctx.globalAlpha = 1; ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; ctx.font = bodyFont(10); ctx.fillStyle = p.muted;
      const top = all[all.length - 1], low = all[0], above = map.past[1] + map.past[3], below = map.past[0] + map.past[2];
      for (const [there, part, at, clear] of [[top, above, top ? o.yOf(top.p1) - 8 : 0, (y: number) => y - 7 > headEnd], [low, below, low ? o.yOf(low.p0) + 8 : 0, (y: number) => y + 7 < footStart]] as const) {
        if (!there || part <= 0 || at < 7 || at > ph - 7 || !clear(at)) continue;
        const text = `${there === top ? '↑' : '↓'} ${shareText(part / map.unit)}`, tw = ctx.measureText(text).width;
        if (tw <= room && o.board.claim({ x0: x1 - 4 - tw, x1: x1 - 4, y0: at - 6, y1: at + 6 })) ctx.fillText(text, x1 - 4, at);
      }
      ctx.font = nameFont(10);
      for (const l of laid.labels) {
        const ink = l.side === 'buy' ? p.bid : p.ask; o.board.claim({ x0: l.right - l.w, x1: l.right, y0: l.y - 6, y1: l.y + 6 });
        ctx.fillStyle = l.on ? textOn(ink, alpha, p) : ink; ctx.fillText(l.text, l.right, l.y + 0.5);
      }
    } else this.#drawn = null;

    // Over the bars, on a band of the page's colour as every column's heading.
    ctx.globalAlpha = HEAD_ALPHA; ctx.fillStyle = p.bg; ctx.fillRect(x0 + 1, 0, w - 1, headEnd); if (foot.length) ctx.fillRect(x0 + 1, footStart, w - 1, ph - footStart);
    ctx.globalAlpha = 1; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    for (const line of [...head, ...foot]) {
      const x = left + (line.in ?? 0); ctx.font = line.font; ctx.fillStyle = line.ink; ctx.fillText(line.text, x, line.y);
      o.board.claim({ x0: left, x1: x + ctx.measureText(line.text).width, y0: line.y - 1, y1: line.y + 11 });
    }
    if (signed) paintSkironMark(ctx, left + MARK / 2, Math.floor(top + (size - MARK) / 2) + MARK / 2, MARK, p);
    ctx.restore();
  }

  /** What stands at that height of it: a bar as drawn, or what lies above or below the map. Null while it shows none. */
  at(y: number): { map: SkironMap; bar: SkironBar; y0: number; y1: number } | { map: SkironMap; past: 'above' | 'below' } | null {
    const d = this.#drawn; if (!d || !d.bars.length) return null;
    // A bar ends 1 px short of its neighbour: that pixel is its own, all of it, for a pointer can stand between two.
    const hit = d.bars.find(b => y >= b.y0 && y < b.y1 + 1);
    if (hit) return { map: d.map, bar: hit.of, y0: hit.y0, y1: hit.y1 };
    return { map: d.map, past: y < Math.min(...d.bars.map(b => b.y0)) ? 'above' : 'below' };
  }
  /** The bar read, framed on the pointer's layer. */
  light(ctx: CanvasRenderingContext2D, y0: number, y1: number, p: Palette): void {
    const d = this.#drawn; if (!d) return;
    ctx.save(); ctx.fillStyle = p.text; ctx.globalAlpha = 0.1; ctx.fillRect(d.x0 + 1, y0, d.x1 - d.x0 - 1, y1 - y0);
    ctx.globalAlpha = 0.7; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(d.x0 + 1.5, y0 - 0.5, d.x1 - d.x0 - 2, y1 - y0 + 1); ctx.restore();
  }
}

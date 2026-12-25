import { compactBar } from '../device.ts';
import { paintInfoBox } from '../infobox.ts';
import type { EdgeMarks, EdgeRow } from '../panes/heat-pane.ts';
import type { LegendBlock } from '../positions/legend.ts';
import { wrapText } from '../text-fit.ts';
import { paletteOf, type Palette } from '../theme.ts';
import { paintMark } from './argus-mark.ts';
import { joinMarks, MARK_H, markNear, type Mark } from './argus-state.ts';
import { markWords } from './argus-words.ts';
import { ARGUS_HOLDS, type ArgusWarning } from './files.ts';

/** What Argus draws on the live chart: its line in the legend, and the marks of its earlier warnings on the time axis' upper edge. All in the theme's plain ink. */
const FONT = '11px ui-sans-serif, system-ui, sans-serif', ROW_H = 14, /** With a hairline in it, as the rows above have (positions/legend.ts). */ TOP = 7;

/** The drawing key a compact bar has at the map's top right (styles.css `.map-draw-phone`) reaches this far into the legend's room. */
const DRAW_KEY = 32;

/** Its line in the legend, laid out once per room and colours: the legend is drawn with every move of the pointer. Too long for one line, it goes on where one of its parts ends. */
export class ArgusLine {
  #key = ''; #block: LegendBlock | null = null;
  block(ctx: CanvasRenderingContext2D, room: number, p: Palette, words: string): LegendBlock | null {
    if (!words) return null; const max = Math.max(120, Math.floor(room - 14 - (compactBar() ? DRAW_KEY : 0))), key = `${max}|${p.text}|${words}`; if (key === this.#key) return this.#block; this.#key = key;
    const font = ctx.font; ctx.font = FONT; const wide = (s: string): number => ctx.measureText(s).width, lines = legendLines(wide, words, max), width = Math.max(...lines.map(wide)); ctx.font = font;
    return this.#block = { width, height: TOP + lines.length * ROW_H + 2, paint: (c, x, y) => {
      c.save(); c.font = FONT; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = p.text; c.globalAlpha = 0.12; c.fillRect(x, y + 3, width, 1); c.globalAlpha = 1;
      lines.forEach((line, i) => { c.fillText(line, x, y + TOP + i * ROW_H + ROW_H / 2 + 4); }); c.restore();
    } };
  }
}

/** Its line broken at its dots, the first part never without the second. */
export function legendLines(wide: (s: string) => number, words: string, max: number): string[] {
  const [name = '', first, ...rest] = words.split(' · '), lines = wrapText(wide, first === undefined ? name : `${name} · ${first}`, max);
  for (const part of rest) { const on = `${lines[lines.length - 1]} · ${part}`; if (wide(on) <= max) lines[lines.length - 1] = on; else lines.push(...wrapText(wide, part, max)); }
  return lines;
}

/** What the marks stand for, and what is to happen with them (argus.ts). */
export interface MarksHost {
  /** The warnings as known at the moment shown, oldest first, always the same list while nothing in it changed; null: nothing to show. */
  list(): readonly ArgusWarning[] | null;
  /** Those a card or a row of the panel speaks of, from the first to the last, and whether it is a card. */
  lit(): { readonly from: number; readonly to: number; readonly card: boolean } | null;
  /** The minute a row of the news speaks of, while it is pointed at or was pressed. */
  minute(): number | null;
  /** `box`: the hours after them, in window pixels. */
  press(set: readonly ArgusWarning[], box: { left: number; right: number; top: number; bottom: number }, began: number): void;
}
/** How far beside a mark a pointer still finds it, and above and below the edge: a mouse, and a finger. */
const REACH = { mouse: { x: 7, up: 6, down: 7 }, finger: { x: 22, up: 16, down: 22 } } as const;

export class ArgusMarks implements EdgeMarks {
  #row: EdgeRow | null = null; #marks: readonly Mark[] = []; #list: readonly ArgusWarning[] = []; #scale = 0; #x: number | null = null;
  constructor(private host: MarksHost) {}
  /** The colours the chart is drawn in, a theme only looked at included. */
  palette(theme: string): Palette { return this.#row?.palette ?? paletteOf(theme); }

  paint(ctx: CanvasRenderingContext2D, row: EdgeRow): void {
    this.#row = row; const list = this.host.list() ?? [], scale = Number(((row.t1 - row.t0) / row.w).toPrecision(4));
    if (list !== this.#list || scale !== this.#scale) { this.#list = list; this.#scale = scale; this.#marks = joinMarks(list, scale); }
    if (!list.length) return; ctx.save(); ctx.beginPath(); ctx.rect(row.from, row.y - 8, row.w - row.from, 16); ctx.clip();
    for (const m of this.#marks) { const x = this.#xOf(m.t); if (this.#shown(x)) paintMark(ctx, Math.floor(x) + 0.5, this.#y(row), m.form, m.to > m.from, row.palette.text, row.palette.panel); }
    ctx.restore();
  }

  light(ctx: CanvasRenderingContext2D, row: EdgeRow): void {
    const lit = this.host.lit(), minute = this.host.minute(), under = this.#x === null ? null : this.#near(this.#x, REACH.mouse.x), named = lit ? this.#marks.filter(m => this.#list[m.from]!.t <= lit.to && lit.from <= this.#list[m.to]!.t) : [], p = row.palette;
    if (minute !== null) { const x = this.#xOf(minute); if (this.#shown(x)) { ctx.save(); ctx.fillStyle = p.text; ctx.globalAlpha = 0.6; ctx.fillRect(Math.floor(x), 0, 1, row.y); ctx.globalAlpha = 1; ctx.fillRect(Math.floor(x) - 1, this.#y(row) - 4, 3, 8); ctx.restore(); } }
    if (!under && !named.length) return; ctx.save();
    for (const m of new Set(under ? [...named, under] : named)) {
      // The hours it speaks of, on the chart and along the axis; then the mark itself, larger.
      ctx.fillStyle = p.text; for (let i = m.from; i <= m.to; i++) { const w = this.#list[i]!; if (m === under || lit && lit.from <= w.t && w.t <= lit.to) this.#hour(ctx, row, w.t); }
      const x = this.#xOf(m.t); if (!this.#shown(x)) continue; ctx.save(); ctx.translate(Math.floor(x) + 0.5, this.#y(row)); ctx.scale(1.45, 1.45); paintMark(ctx, 0, 0, m.form, m.to > m.from, p.text, p.panel); ctx.restore();
    }
    ctx.restore();
    if (under && !(lit?.card && named.includes(under))) paintInfoBox(ctx, [{ text: markWords(this.#list.slice(under.from, under.to + 1)) }], this.#xOf(under.t), row.y - 8, { x0: 0, y0: 0, x1: row.w, y1: row.y }, p, { placement: 'up' });
  }

  /** One hour: a pale band between two hairlines, and a line along the axis. */
  #hour(ctx: CanvasRenderingContext2D, row: EdgeRow, t: number): void {
    const from = this.#xOf(t), to = this.#xOf(t + ARGUS_HOLDS), a = Math.max(0, from), b = Math.min(row.w, to), edge = Math.max(row.from, a); if (b <= a) return;
    ctx.globalAlpha = 0.1; ctx.fillRect(a, 0, b - a, row.y); ctx.globalAlpha = 0.45; for (const x of [from, to]) if (x >= 0 && x <= row.w) ctx.fillRect(Math.floor(x), 0, 1, row.y);
    ctx.globalAlpha = 1; if (b > edge) ctx.fillRect(edge, this.#y(row) - 1, b - edge, 2);
  }

  hit(x: number, y: number, finger: boolean): boolean { const row = this.#row, r = finger ? REACH.finger : REACH.mouse; return row !== null && y >= this.#y(row) - r.up && y <= this.#y(row) + r.down && this.#near(x, r.x) !== null; }
  point(x: number | null): void { this.#x = x; }
  press(x: number, finger: boolean, began: number, origin: { readonly left: number; readonly top: number }): void {
    const row = this.#row, m = this.#near(x, finger ? REACH.finger.x : REACH.mouse.x); if (!row || !m) return; const set = this.#list.slice(m.from, m.to + 1), at = (t: number): number => origin.left + Math.max(0, Math.min(row.w, this.#xOf(t)));
    this.host.press(set, { left: at(set[0]!.t) - 6, right: at(set[set.length - 1]!.t + ARGUS_HOLDS) + 6, top: origin.top + row.y - 6, bottom: origin.top + row.y + 6 }, began);
  }

  #xOf(t: number): number { const r = this.#row!; return (t - r.t0) / (r.t1 - r.t0) * r.w; }
  #shown(x: number): boolean { return x >= this.#row!.from && x <= this.#row!.w; }
  /** The middle of a mark: on the edge itself, or, where the axis is all of the chart that shows (a pane drawn large), whole under it. */
  #y(row: EdgeRow): number { return Math.max(row.y, MARK_H / 2 + 1) + (row.y > MARK_H ? 0.5 : 0); }
  #near(x: number, reach: number): Mark | null { return this.#row ? markNear(this.#marks.filter(m => this.#shown(this.#xOf(m.t))), t => this.#xOf(t), x, reach) : null; }
}

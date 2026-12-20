/**
 * What a 6-hour block of the PnL positions says. `blockCard` is the pop-up at the pointer, as every pane's (Karl, 2026-12-07: the whole box had
 * stood over the map, on the dots the block lights); `blockTable` and `blockLines` are the pane's table, which takes its place; and the
 * inspector is the box of a block pinned while there is no table: its UTC time, the leading side in words and in that side's colour, the
 * positions seen open in the block and still open per side with their value, and a small histogram of the average entry prices of those still
 * open (shorts left, longs right) with the price now. A page element in the top layer, beside the block's time with its foot over the pane's
 * top, kept clear of the map's right edge, where the liquidation column stands.
 */
import { isPhone } from '../device.ts';
import { makeDraggable, type Draggable } from '../drag.ts';
import { el } from '../dom.ts';
import { language, t } from '../i18n.ts';
import { fixedFormat, usd as usdText } from '../format.ts';
import { amount, inCoins } from '../units.ts';
import type { Palette } from '../theme.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import type { InfoColor, InfoLine } from '../infobox.ts';
import { tableInk, type TableCell } from '../panes/pane-table.ts';
import { untoldWords } from './group-words.ts';
import { dominance, heldKnown, leadOf, type BlockBar, type Histogram, type Lead, type SideBar } from './model.ts';

const two = (n: number): string => String(n).padStart(2, '0');
const hhmm = (t: number): string => { const d = new Date(t); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
const dayFormats = new Map<string, Intl.DateTimeFormat>();
/** A block's day as the language writes it, on UTC (the blocks are UTC's): "Mon, Nov 30", "Mo., 30. Nov.". */
export function utcDay(t: number): string {
  const code = language();
  let f = dayFormats.get(code);
  if (!f) { try { f = new Intl.DateTimeFormat(code, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch { f = new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); } dayFormats.set(code, f); }
  return f.format(new Date(t));
}
/** "Mon, Nov 30 · 18:00–00:00 UTC". */
export const blockTime = (b: Pick<BlockBar, 'start' | 'end'>): string => `${utcDay(b.start)} · ${hhmm(b.start)}–${hhmm(b.end)} UTC`;
export const countText = (n: number): string => fixedFormat(0).format(Math.round(n));

/**
 * Where "still open" is counted for a block: at the snapshot its day's files are of, with its own date and time (a sealed day's is taken
 * some minutes after its midnight, so a position closed before then is not among them), or today at the latest snapshot (its time, UTC).
 */
export function cutoffNote(b: Pick<BlockBar, 'provisional' | 'anchor'>): string {
  return b.provisional ? t('Still open: at the latest snapshot, {time} UTC.', { time: hhmm(b.anchor.asOf) }) : t('Still open: at the snapshot of {day}, {time} UTC.', { day: utcDay(b.anchor.asOf), time: hhmm(b.anchor.asOf) });
}
/** What a block of the day under way lights that its counts do not have in them yet, or null: the large trades tell of a position within seconds, the checks within the hour. */
export function newerNote(b: Pick<BlockBar, 'newer'>): string | null {
  return b.newer ? t('Not counted yet, from {size} up: ▲ {longs} · ▼ {shorts}.', { size: `$${usdText(b.newer.floor)}`, longs: countText(b.newer.long), shorts: countText(b.newer.short) }) : null;
}
/** Where the price now stands against a histogram's entries, in words, or null when it is among them (the line says it then). */
export function nowWhere(h: Pick<Histogram, 'lo' | 'hi'>, price: number): string | null {
  if (!(price > 0) || (price > h.lo && price < h.hi)) return null;
  const at = fixedFormat(0).format(Math.round(price));
  return price >= h.hi ? t('Price now, {price}: above these entries', { price: at }) : t('Price now, {price}: below these entries', { price: at });
}

const leadInk = (lead: Lead): InfoColor => lead.side > 0 ? 'below' : lead.side < 0 ? 'above' : 'text';
/**
 * A lead with its measure first (Karl, 2026-12-10: with the measure at the end, a reader of the lines' starts saw "Longs 2.00× the shorts" over
 * "Shorts 1.50× the longs", one claim contradicting itself): "By count:" muted, then who leads, bold in that side's colour (the book's pair, as
 * the pane's bars are). It wraps only after the colon.
 */
function measured(measure: string, lead: Lead): InfoLine {
  return { text: `${measure} ${lead.text}`, runs: [{ text: measure, color: 'muted', bold: false }, { text: ' ', gap: true }, { text: lead.text }], color: leadInk(lead), bold: true, wrap: true };
}
/** Who leads among those still open, by count; with none open, only that. */
function leadLine(b: BlockBar): InfoLine {
  const lead = leadOf(b.long.open, b.short.open);
  return b.long.open + b.short.open > 0 ? measured(t('By count:'), lead) : { text: lead.text, color: leadInk(lead), bold: true };
}
/**
 * Who leads by what those still open were worth (Karl, 2026-12-10: "longs are 1.2 times the size of shorts"): the same words, ties and one-side
 * cases as the count's (`leadOf`), over their value at the snapshot. Both sides are valued at the same snapshot, so the ratio is the same in
 * coins, where the table has no value column. Null where nothing is still open or nothing was valued. It can lean the other way from the
 * count (a few large positions against many small ones), so it names its own leader in its own colour; the bars stay by count.
 */
export function valueLead(b: Pick<BlockBar, 'long' | 'short'>): Lead | null {
  return b.long.open + b.short.open > 0 && b.long.usd + b.short.usd > 0 ? leadOf(b.long.usd, b.short.usd, 'value') : null;
}
function valueLine(b: BlockBar): InfoLine | null {
  const lead = valueLead(b);
  return lead ? measured(t('By value:'), lead) : null;
}
/** What else there is to know of a block's counts: when those still open were counted, what opened since, how many are in none of the eight, and how many have no group. */
function notesOf(b: BlockBar): InfoLine[] {
  const note = (text: string): InfoLine => ({ text, color: 'muted', wrap: true }), newer = newerNote(b);
  return [note(cutoffNote(b)), ...(newer ? [note(newer)] : []), ...(b.untold ? [note(untoldWords(b.untold))] : []), ...(b.unlabelled > 0 ? [note(t('{n} still open have no group: first seen too late to tell which group they started in.', { n: countText(b.unlabelled) }))] : [])];
}
/**
 * The share of a side's positions seen open in a block that were still open; a dash where none was seen, or where too many of those open were first
 * seen too late or too many are in no group (`heldKnown`: the ones like them that had closed by then are in no count, so the share would read too high). Always as wide as 100%
 * (figure spaces), so the table over the plot keeps its edge from block to block.
 */
const heldShare = (b: BlockBar, s: SideBar): string => (heldKnown(b, s) ? `${Math.round(s.open / s.seen * 100)}%` : '–').padStart(4, ' ');

/** The pop-up at the pointer for a block. */
export function blockCard(b: BlockBar): InfoLine[] {
  const side = (long: boolean): InfoLine => {
    const s = long ? b.long : b.short, said = t('{open} of {seen} still open', { open: countText(s.open), seen: countText(s.seen) });
    return { label: `${long ? '▲' : '▼'} ${long ? t('Longs') : t('Shorts')}`, text: inCoins() ? said : `${said} · ${amount(s.usd)}`, color: long ? 'below' : 'above' };
  };
  const value = valueLine(b);
  return [{ text: blockTime(b), bold: true }, leadLine(b), ...(value ? [value] : []), side(true), side(false), ...notesOf(b), { text: t('Click to pin.'), color: 'muted' }];
}

/**
 * The pane's table for block `b` (null: a moment with no files): a row a side, as the pane draws a bar a side: the positions seen open in the block
 * (a bar's outline), those still open (its fill), the share of them that is, and in dollars what those were worth (no price is kept with the
 * counts, so in coins that column is left out). The figures are in the text's colour: the rows' names say the sides, the lines under them who leads
 * by count and by value.
 */
export function blockTable(b: BlockBar | null, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>): { heads: string[]; rows: TableCell[][] } {
  const dollars = !inCoins(), none: TableCell = { text: '–', color: p.muted };
  const row = (long: boolean): TableCell[] => {
    const name: TableCell = { text: `${long ? '▲' : '▼'} ${long ? t('Longs') : t('Shorts')}`, color: tableInk(long ? p.bid : p.ask, p) }, s = b ? (long ? b.long : b.short) : null;
    if (!s) return [name, none, none, none, ...(dollars ? [none] : [])];
    return [name, { text: countText(s.seen), color: p.muted }, { text: countText(s.open), bold: true }, { text: heldShare(b!, s), color: p.muted }, ...(dollars ? [{ text: amount(s.usd) }] : [])];
  };
  return { heads: ['', t('Seen open'), t('Still open'), t('Held'), ...(dollars ? [t('USD value')] : [])], rows: [row(true), row(false)] };
}
/**
 * What the table says under its rows, and what it says in its place where that does not fit, the first that does. What goes first is the least
 * needed: the no-group note, then the snapshot note, then who leads by value; the count's line (the bars) stays, and keeps its "By count:"
 * (Neon's review, 2026-12-10: alone under a table with a value column, "Longs 2.00× the shorts" reads against the dollars).
 */
export function blockLines(b: BlockBar | null): { lines: InfoLine[]; briefs: InfoLine[][] } {
  if (!b) return { lines: [], briefs: [] };
  const value = valueLine(b), leads = [leadLine(b), ...(value ? [value] : [])], notes = notesOf(b);
  const fewer = notes.map((_, i) => notes.slice(0, notes.length - 1 - i));
  return { lines: [...leads, ...notes], briefs: [...fewer.map(n => [...leads, ...n]), ...(value ? [leads.slice(0, 1)] : [])] };
}

export interface InspectorView { bar: BlockBar; lead: Lead; hist: Histogram | null; price: number; unlabelled: number }

export class PositionsInspector {
  readonly root: HTMLElement;
  readonly #canvas = document.createElement('canvas');
  #popover: boolean;
  #shown = false;
  #key = '';
  /** Dragged (anywhere but its button): it stays where it was put until it is let go. */
  readonly #drag: Draggable;
  /** Its size, read when what it says changes or it is shown again (a read is a layout, and it is placed at every drawing of the pane). */
  #size: { w: number; h: number } | null = null;
  /** The Close button of a pinned inspector: lets the block go. */
  onClose: () => void = () => {};

  constructor(doc: Document = document) {
    this.root = el('div', { class: 'pos-inspector pinned', role: 'dialog' });
    this.root.setAttribute('aria-live', 'polite');
    this.#popover = typeof this.root.showPopover === 'function';
    if (this.#popover) this.root.popover = 'manual';
    doc.body.append(this.root);
    this.#drag = makeDraggable(this.root, { grabs: target => !target.closest('button'), enabled: () => !isPhone(), size: () => ({ width: this.root.offsetWidth, need: this.root.offsetHeight }) });
  }

  get shown(): boolean { return this.#shown; }
  remove(): void { this.hide(); this.root.remove(); }
  hide(): void {
    if (!this.#shown) return;
    this.#shown = false; this.#size = null; this.root.classList.remove('on'); this.#drag.reset();
    if (this.#popover && this.root.matches(':popover-open')) this.root.hidePopover();
  }

  /**
   * Show `v` beside the block spanning page x `x0` to `x1`, within the map's plot across (`plot`, page coordinates) and clear of its right edge:
   * right of the block where it fits, else left of it; its foot just over the pane (`pane`: where it and its canvas begin), or, where there is
   * no room over it (the pane maximized), in it.
   */
  show(v: InspectorView, x0: number, x1: number, plot: { x: number; w: number }, pane: { top: number; canvas: number }, p: Palette): void {
    const coins = inCoins();
    const key = [v.bar.start, v.bar.provisional, v.bar.anchor.asOf, v.bar.long.seen, v.bar.long.open, v.bar.long.usd, v.bar.short.seen, v.bar.short.open, v.bar.short.usd, v.bar.newer?.long ?? 0, v.bar.newer?.short ?? 0, v.bar.newer?.floor ?? 0, v.lead.text, v.hist?.n ?? 0, v.hist?.lo ?? 0, Math.round(v.price), v.unlabelled, coins, p.bid, p.ask, p.text, language()].join('|');
    if (key !== this.#key) { this.#key = key; this.#build(v, p, coins); this.#size = null; }
    if (!this.#shown) { this.#shown = true; if (this.#popover && !this.root.matches(':popover-open')) this.root.showPopover(); this.root.classList.add('on'); }
    if (this.#drag.moved()) return;
    const size = this.#size ??= { w: this.root.offsetWidth, h: this.root.offsetHeight }, w = size.w, h = size.h, gap = 16, keep = 16, right = plot.x + plot.w - keep;
    let left = x1 + gap;
    if (left + w > right) left = x0 - gap - w;
    left = Math.max(plot.x + 8, Math.min(left, right - w));
    const over = pane.top - h - 8, top = over >= 8 ? over : Math.max(8, Math.min(pane.canvas + 8, window.innerHeight - h - 8));
    this.root.style.left = `${Math.round(left)}px`; this.root.style.top = `${Math.round(top)}px`;
  }

  #build(v: InspectorView, p: Palette, coins: boolean): void {
    const b = v.bar, tone = (side: 1 | -1 | 0): string => side > 0 ? 'c-buy' : side < 0 ? 'c-sell' : '';
    // The measure first, muted, then who leads in that side's colour, as the table's lines say it.
    const said = (measure: string | null, lead: Lead): HTMLElement => el('div', { class: 'pi-lead' }, ...(measure ? [el('span', { class: 'pi-muted', textContent: `${measure} ` })] : []), el('b', { class: tone(lead.side), textContent: lead.text }));
    const lead = said(b.long.open + b.short.open > 0 ? t('By count:') : null, v.lead);
    const worth = valueLead(b), byValue = worth ? [said(t('By value:'), worth)] : [];
    const head = el('tr', {}, el('th'), el('th', { textContent: t('Seen open') }), el('th', { textContent: t('Still open') }), ...(coins ? [] : [el('th', { textContent: t('USD value') })]));
    const row = (long: boolean): HTMLElement => {
      const s = long ? b.long : b.short;
      return el('tr', {}, el('th', { class: long ? 'c-buy' : 'c-sell', textContent: `${long ? '▲' : '▼'} ${long ? t('Longs') : t('Shorts')}` }),
        el('td', { class: 'pi-muted', textContent: countText(s.seen) }), el('td', { textContent: countText(s.open) }), ...(coins ? [] : [el('td', { textContent: amount(s.usd) })]));
    };
    const table = el('table', { class: 'pi-table' }, el('thead', {}, head), el('tbody', {}, row(true), row(false)));
    const parts: HTMLElement[] = [
      el('div', { class: 'pi-time' }, blockTime(b), ...(b.provisional ? [el('span', { class: 'pi-muted', textContent: ` · ${t('today')}` })] : [])),
      lead, ...byValue, table, el('div', { class: 'pi-note', textContent: coins ? cutoffNote(b) : `${cutoffNote(b)} ${t('USD value: what those were worth then.')}` }),
    ];
    const newer = newerNote(b);
    if (newer) parts.push(el('div', { class: 'pi-note', textContent: newer }));
    if (b.untold) parts.push(el('div', { class: 'pi-note', textContent: untoldWords(b.untold) }));
    if (v.unlabelled > 0) parts.push(el('div', { class: 'pi-note', textContent: t('{n} still open have no group: first seen too late to tell which group they started in.', { n: countText(v.unlabelled) }) }));
    if (v.hist) {
      parts.push(el('div', { class: 'pi-sub' }, el('span', { textContent: t('Average entry prices of those still open') }), el('span', {}, el('span', { class: 'c-sell', textContent: t('shorts') }), ' | ', el('span', { class: 'c-buy', textContent: t('longs') }))));
      parts.push(this.#canvas);
      const where = nowWhere(v.hist, v.price);
      if (where) parts.push(el('div', { class: 'pi-now', textContent: where }));
    }
    const foot = el('div', { class: 'pi-foot' }, el('span', { textContent: t('Pinned. The arrow keys step through the blocks; Esc lets go.') }),
      el('button', { type: 'button', textContent: t('Close'), onclick: () => { this.onClose(); } }));
    parts.push(foot);
    this.root.replaceChildren(...parts);
    if (v.hist) this.#drawHist(v.hist, v.price, p);
  }

  #drawHist(h: Histogram, price: number, p: Palette): void {
    const w = 238, hh = 84, labelW = 46, dpr = pixelRatio(), cv = this.#canvas;
    cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); cv.style.width = `${w}px`; cv.style.height = `${hh}px`; cv.className = 'pi-hist';
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, hh);
    const bins = h.longs.length, x0 = labelW + 4, x1 = w - 4, cx = Math.round((x0 + x1) / 2), half = (x1 - x0) / 2 - 1, rowH = (hh - 4) / bins;
    const y = (price: number): number => 2 + (h.hi - price) / (h.hi - h.lo) * (hh - 4);
    c.fillStyle = p.text; c.globalAlpha = p.dark ? 0.035 : 0.04; c.fillRect(x0, 2, x1 - x0, hh - 4); c.globalAlpha = 1;
    for (let i = 0; i < bins; i++) {
      const top = y(h.lo + (i + 1) * (h.hi - h.lo) / bins) + 0.75, barH = Math.max(1, rowH - 1.5);
      // Each row's leading side stronger and the other paler, as the pane's bars (`dominance`).
      const st = dominance(h.longs[i]!, h.shorts[i]!);
      c.globalAlpha = st.short; c.fillStyle = p.ask; c.fillRect(cx - h.shorts[i]! / h.max * half, top, h.shorts[i]! / h.max * half, barH);
      c.globalAlpha = st.long; c.fillStyle = p.bid; c.fillRect(cx + 1, top, h.longs[i]! / h.max * half, barH);
      c.globalAlpha = 1;
    }
    c.fillStyle = p.text; c.globalAlpha = 0.35; c.fillRect(cx, 2, 1, hh - 4); c.globalAlpha = 1;
    c.font = '10px ui-sans-serif, system-ui, sans-serif'; c.fillStyle = p.muted; c.textAlign = 'right';
    c.textBaseline = 'top'; c.fillText(fixedFormat(0).format(Math.round(h.hi)), labelW, 1);
    c.textBaseline = 'bottom'; c.fillText(fixedFormat(0).format(Math.round(h.lo)), labelW, hh - 1);
    if (price > h.lo && price < h.hi) {
      const yy = Math.round(y(price)) + 0.5, words = `${t('now')} ${fixedFormat(0).format(Math.round(price))}`;
      c.strokeStyle = p.text; c.globalAlpha = 0.8; c.setLineDash([2, 2]); c.lineWidth = 1;
      c.beginPath(); c.moveTo(x0, yy); c.lineTo(x1, yy); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
      c.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      const tw = c.measureText(words).width, above = yy > 16, ty = above ? yy - 3 : yy + 3;
      c.fillStyle = p.panel; c.globalAlpha = 0.88; c.fillRect(x1 - tw - 6, above ? ty - 12 : ty, tw + 6, 12); c.globalAlpha = 1;
      c.textAlign = 'right'; c.textBaseline = above ? 'bottom' : 'top'; c.fillStyle = p.text; c.fillText(words, x1 - 3, ty);
    }
  }
}

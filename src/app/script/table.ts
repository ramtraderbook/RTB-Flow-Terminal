import { t, tn } from '../i18n.ts';
import { fitText } from '../text-fit.ts';
import type { Palette } from '../theme.ts';
import type { Analysis } from './lang/index.ts';
import type { ScriptCell, ScriptTable } from './protocol.ts';

/**
 * The tables scripts write (`table.row(...)`), as the map shows them (Karl, 2026-12-17, asked for by a user whose script counts its trades).
 * The script gives what a table says and where it would like it; the person moves and sizes it with the mouse (`table-place.ts`), and the page
 * keeps it inside the map. Where nothing is said it stands in the map's legend, under the scripts' names, top left: never over the newest
 * candles. It says the newest candle (in a replay, the newest shown) whatever the pointer is on. One
 * button on the script's legend line folds it away (`ScriptRecord.folded`); on a phone and on a narrow map, which have no room for it, the same
 * button opens it in a panel (`tableElement`). A script with a table has a line in the map's legend even where it draws in a row of its own,
 * and one that draws nothing else has no row (`inPane`).
 */

/** Whether a script draws in a row of the Scripts pane: placed there, and drawing more than a table. */
export const inPane = (place: 'pane' | 'map', a: Pick<Analysis, 'table' | 'draws'> | null): boolean => place === 'pane' && !(a?.table && !a.draws);

/** One script's table to lay out: the script's id, its name and colour as its legend line has them, and the table. */
export interface TableAsk { id: string; name: string; color: string; table: ScriptTable }

const ROW_H = 14, GAP = 14;
/** The room over a table in the legend, for the line that parts it from what is above it. */
export const RULE_H = 8;
/** The most of a table's width the rows' names take where the values need the rest. */
const NAME_SHARE = 0.5;

interface Placed { text: string; x: number; y: number; right: boolean; ink: 'text' | 'muted' | string }
/** A visible data row's vertical hit rect inside the unscaled table layout, keyed by its index in `ScriptTable.rows`. */
export interface RowHit { row: number; y: number; h: number }
/** A table laid out: its size, the texts and the swatch that draw it from (0, 0), the visible row rects, and whether some of it is left out. */
export interface TableLayout { width: number; height: number; texts: Placed[]; rowHits: RowHit[]; swatch: number | null; cut: boolean }

/**
 * The column widths each script's table last had, so a figure a digit shorter does not move its column: they only grow, until the table has
 * another number of columns or needs less than two thirds of them.
 */
export type HeldWidths = Map<string, number[]>;
function hold(held: HeldWidths, id: string, widths: number[]): number[] {
  const was = held.get(id), sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
  const now = was && was.length === widths.length && sum(widths) > sum(was) * 2 / 3 ? widths.map((w, k) => Math.max(w, was[k]!)) : widths;
  held.set(id, now);
  return now;
}

const titled = (table: ScriptTable): boolean => table.columns.some(c => c);
/** How tall a whole table is: its rows, with its titles where it has some and its script's name where `headed`, under its line where `ruled`. */
export const wholeHeight = (table: ScriptTable, headed: boolean, ruled: boolean): number => (ruled ? RULE_H : 0) + ROW_H * (table.rows.length + (titled(table) ? 1 : 0) + (headed ? 1 : 0));

/**
 * Lay a table out in `room`, headed by its script's name where `headed`, with room over it for a line where `ruled` (in the legend, which draws it). Too wide it loses its last
 * columns, then its texts are cut; too tall its last rows; and a line at its foot says what is left out. Null where not even a row fits.
 */
export function layoutTable(measure: (text: string) => number, ask: TableAsk, room: { width: number; height: number }, headed: boolean, ruled: boolean, held: HeldWidths = new Map()): TableLayout | null {
  const { columns, rows } = ask.table, titles = titled(ask.table), heads = (headed ? 1 : 0) + (titles ? 1 : 0);
  const lines = Math.floor((room.height - (ruled ? RULE_H : 0) + 1e-6) / ROW_H);
  if (lines < heads + Math.min(rows.length, 2) || room.width < 60) return null;
  // The widths each column asks: the names', then each value's with its title.
  const n = Math.max(columns.length, ...rows.map(r => r.length - 1), 0);
  const asked = Array.from({ length: n + 1 }, (_, c) => Math.ceil(Math.max(0, c > 0 && columns[c - 1] ? measure(columns[c - 1]!) : 0, ...rows.filter(r => c > 0 || r.length > 1).map(r => r[c] ? measure(r[c]!.text) : 0))));
  const widths = hold(held, ask.id, asked);
  let shown = n;
  const total = (m: number): number => widths.slice(0, m + 1).reduce((a, b) => a + b, 0) + GAP * m;
  while (shown > 1 && total(shown) > room.width) shown--;
  // One value too wide still: the names give way to half the room, then the value.
  let name = widths[0]!, value = shown ? widths[1]! : 0;
  if (shown && total(shown) > room.width) { name = Math.min(name, Math.max(Math.floor(room.width * NAME_SHARE), room.width - GAP - value)); value = Math.min(value, room.width - GAP - name); }
  const widthOf = (c: number): number => c === 0 ? Math.min(name, room.width) : shown === 1 ? value : widths[c]!;
  const right: number[] = []; { let x = widthOf(0); for (let c = 1; c <= shown; c++) { x += GAP + widthOf(c); right[c] = x; } }
  // The rows that fit, with a line for what is left out.
  const cutColumns = n - shown, all = heads + rows.length + (cutColumns ? 1 : 0);
  const take = all <= lines ? rows.length : Math.max(1, lines - heads - 1), cutRows = rows.length - take;
  const foot = [cutRows > 0 ? tn(cutRows, '+{n} more row', '+{n} more rows') : '', cutColumns > 0 ? tn(cutColumns, '+{n} more column', '+{n} more columns') : ''].filter(Boolean).join(' · ');
  const out: TableLayout = { width: 0, height: 0, texts: [], rowHits: [], swatch: null, cut: foot !== '' };
  let y = ruled ? RULE_H : 0, wide = shown ? right[shown]! : widthOf(0);
  const put = (text: string, x: number, ink: Placed['ink'], max: number, isRight = false): number => { const s = fitText(measure, text, max); if (s !== text) out.cut = true; if (s) out.texts.push({ text: s, x, y: y + ROW_H / 2, right: isRight, ink }); return measure(s); };
  if (headed) { out.swatch = y + ROW_H / 2; const cut = out.cut; wide = Math.max(wide, 12 + put(ask.name, 12, 'text', room.width - 12)); out.cut = cut; y += ROW_H; }
  if (titles) { for (let c = 1; c <= shown; c++) if (columns[c - 1]) put(columns[c - 1]!, right[c]!, 'muted', widthOf(c), true); y += ROW_H; }
  for (let r = 0; r < take; r++) {
    const row = rows[r]!, ink = (cell: ScriptCell, other: 'text' | 'muted'): string => cell.color || other;
    // A name alone heads the rows under it, across the table.
    if (row.length === 1) wide = Math.max(wide, put(row[0]!.text, 0, ink(row[0]!, 'text'), room.width));
    else {
      out.rowHits.push({ row: r, y, h: ROW_H });
      put(row[0]!.text, 0, ink(row[0]!, 'muted'), widthOf(0));
      for (let c = 1; c <= shown; c++) if (row[c]) put(row[c]!.text, right[c]!, ink(row[c]!, 'text'), widthOf(c), true);
    }
    y += ROW_H;
  }
  if (foot) { wide = Math.max(wide, put(foot, 0, 'muted', room.width)); y += ROW_H; }
  out.width = Math.ceil(wide); out.height = y;
  return out;
}

const FONT = '11px ui-sans-serif, system-ui, sans-serif';

/**
 * A table's picture, laid out and drawn once for each answer and each room, then copied: the legend is drawn again at every move of the
 * pointer, and a table changes once a second at most. Laid out at the normal size and drawn at `scale`, so a table keeps its columns and its
 * cuts whatever its size.
 */
export class TablePicture {
  #canvas: HTMLCanvasElement | null = null;
  #held: HeldWidths = new Map();
  #rowHits: RowHit[] = [];
  #was: { ask: TableAsk; width: number; height: number; scale: number; headed: boolean; ruled: boolean; palette: Palette; dpr: number } | null = null;
  /** Its size in px at the scale it was drawn (0: not even a row fits), that scale, and whether some of it is left out. */
  width = 0; height = 0; scale = 1; cut = false;

  /** The row index at `localY` px from the top of this drawn picture, or null outside visible data rows. */
  rowAt(localY: number): number | null {
    if (!this.height || !(this.scale > 0)) return null;
    const u = localY / this.scale;
    for (const hit of this.#rowHits) if (u >= hit.y && u < hit.y + hit.h) return hit.row;
    return null;
  }
  /** The scaled vertical band (`y`, `h` in CSS px from the picture's top) for a visible data row, or null. */
  rowRect(row: number): { y: number; h: number } | null {
    const hit = this.#rowHits.find(x => x.row === row);
    return hit ? { y: hit.y * this.scale, h: hit.h * this.scale } : null;
  }

  /** Work out the picture of `ask` in `room` px at `scale`, or smaller, down to the normal size, where the room does not hold it so large. */
  set(ask: TableAsk, room: { width: number; height: number }, scale: number, headed: boolean, ruled: boolean, palette: Palette, dpr: number): void {
    const w = this.#was;
    if (w && w.width === room.width && w.height === room.height && w.scale === scale && w.headed === headed && w.ruled === ruled && w.palette === palette && w.dpr === dpr
      && w.ask.table === ask.table && w.ask.name === ask.name && w.ask.color === ask.color && w.ask.id === ask.id) return;
    this.#was = { ask, ...room, scale, headed, ruled, palette, dpr };
    const canvas = this.#canvas ??= document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.font = FONT;
    const measure = (text: string): number => ctx.measureText(text).width, lay = (by: number): TableLayout | null => layoutTable(measure, ask, { width: room.width / by, height: room.height / by }, headed, ruled, this.#held);
    let by = scale, at = lay(by);
    if (by > 1 && (!at || at.cut)) {
      const whole = layoutTable(measure, ask, { width: Infinity, height: Infinity }, headed, ruled, this.#held)!;
      by = Math.max(1, Math.min(scale, room.width / whole.width, room.height / whole.height)); at = lay(by);
    }
    this.scale = by; this.cut = at?.cut ?? false; this.#rowHits = at?.rowHits ?? [];
    if (!at) { this.width = 0; this.height = 0; return; }
    this.width = Math.ceil(at.width * by); this.height = Math.ceil(at.height * by);
    canvas.width = Math.max(1, Math.ceil(this.width * dpr)); canvas.height = Math.max(1, Math.ceil(this.height * dpr));
    ctx.setTransform(dpr * by, 0, 0, dpr * by, 0, 0); ctx.clearRect(0, 0, at.width + 1, at.height + 1);
    ctx.font = FONT; ctx.textBaseline = 'middle';
    if (at.swatch !== null) { ctx.fillStyle = ask.color || palette.vwap; ctx.fillRect(0, at.swatch - 4, 8, 8); }
    for (const x of at.texts) { ctx.textAlign = x.right ? 'right' : 'left'; ctx.fillStyle = x.ink === 'text' ? palette.text : x.ink === 'muted' ? palette.muted : x.ink; ctx.fillText(x.text, x.x, x.y); }
  }

  /** Copy it with its top left at (`x`, `y`) of `ctx`, whose pixels are the page's CSS pixels. */
  paint(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    if (!this.#canvas || !this.height) return;
    // On whole device pixels, or every letter is blurred where the screen's ratio is not a whole number.
    const m = ctx.getTransform(), dpr = this.#was!.dpr, at = (v: number, scale: number, move: number): number => (Math.round(v * scale + move) - move) / scale;
    ctx.drawImage(this.#canvas, at(x, m.a, m.e), at(y, m.d, m.f), this.#canvas.width / dpr, this.#canvas.height / dpr);
  }
}

/** The whole table as a page element, for the panel a phone and a narrow map open it in. */
export function tableElement(table: ScriptTable): HTMLElement {
  const root = document.createElement('table'); root.className = 'script-table';
  const n = Math.max(table.columns.length, ...table.rows.map(r => r.length - 1), 0);
  const cell = (tag: 'td' | 'th', text: string, color?: string): HTMLElement => { const c = document.createElement(tag); c.textContent = text; if (color) c.style.color = color; return c; };
  if (table.columns.some(c => c)) { const head = root.createTHead().insertRow(); head.append(cell('td', '')); for (let c = 0; c < n; c++) { const h = cell('th', table.columns[c] ?? ''); h.setAttribute('scope', 'col'); head.append(h); } }
  const body = root.createTBody();
  for (const row of table.rows) {
    const tr = body.insertRow(), name = cell('th', row[0]!.text, row[0]!.color); name.setAttribute('scope', row.length === 1 ? 'rowgroup' : 'row');
    tr.append(name);
    if (row.length === 1) { tr.className = 'heading'; (name as HTMLTableCellElement).colSpan = n + 1; continue; }
    for (let c = 1; c <= n; c++) tr.append(cell('td', row[c]?.text ?? '', row[c]?.color));
  }
  return root;
}

/** The panel the whole table opens in: wider for more columns, so a figure is never broken over two lines. */
export const tablePanelWidth = (table: ScriptTable | null): number => Math.max(340, Math.min(720, 120 + 76 * Math.max(0, table?.columns.length ?? 0, ...(table?.rows.map(r => r.length - 1) ?? []))));

/** What the table's button says: it shows or folds the table, or opens it where the map has no room for one. */
export const tableButtonWords = (folded: boolean, sheet: boolean): string => sheet ? t('Open this script\'s table') : folded ? t('Show this script\'s table') : t('Fold this script\'s table away');

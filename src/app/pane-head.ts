import { el, setHidden } from './dom.ts';
import { isPhone, layoutMode, onLayoutMode } from './device.ts';
import { settingsIcon } from './pane-tune.ts';
import { openMenu, type MenuItem } from './menu.ts';
import { itemsOf } from './touch-select.ts';
import { HELP, explain, questionButton, type HelpId } from './help.ts';
import { closePanel } from './ui.ts';
import { closeSheet } from './sheet.ts';
import { setTip } from './tip.ts';
import { readSettings } from './store.ts';
import { t } from './i18n.ts';

/**
 * What stands over a panel's chart on a phone (2026-12-24: the panels under the map each had a header of their own, and none stood where another's
 * did): the same pixels in every panel, filled by the pane, never made by it.
 *
 *   the plate   the handle between the map and the panel (dock.ts): its name at the left, what is counted at the right. Every caveat stands there and
 *               only there. Nothing on it is pressed; it resizes, as it always did.
 *   the row     44 px: the ANSWER (which side leads and by how much, no box, all the free width), the SLOT (one of two or three views), a key of the
 *               pane's own where it has one, and the settings key. The slot and the settings key end at the same place in every panel.
 *   the drawer  the settings, or the READING (the figures behind the answer, and how to read them), growing up from the plate over the map: the chart
 *               they are about stays in sight and does not move. One at a time.
 *
 * A pane says what it has (`HeadSpec`) and, as it draws, what it reads now (`say`). Its own controls stay what they were: a setting's row drives the
 * pane's select or box, or writes the same setting, and no second copy of anything is kept. On a desktop none of this is on the screen: the panes'
 * headers there are their own (pane-tune.ts). A window that goes from one arrangement to the other needs no reload.
 */

/** A side's colour: `bid` buys, `ask` sells; `muted` for a word beside a figure. */
export type Tone = 'bid' | 'ask' | 'muted' | 'warn' | '';
/** A piece of a line: its words, and their colour. A later piece of line 2 leaves whole where there is no room for it. */
export interface Piece { text: string; tone?: Tone; /** A line's own colour (a member of the Long/Short chart). */ color?: string; /** The same in fewer words: line 1's where the row is too narrow for the choices beside the whole of it, line 2's where not all of the line has room. */ less?: string; /** What colour says in line 2's fewer words, instead of the word left out. */ lessTone?: Tone }

/** What a pane reads now: said at every drawing, written only where it changed. */
export interface Answer {
  /** Line 1: the leading side, in its colour, and by how much. */
  lead: Piece;
  /** Line 2: the figures behind it, the most useful first. */
  rest?: readonly Piece[];
  /** Line 2 where line 1 stands in its fewer words (`lead.less`), if the words it left out belong there. */
  lessRest?: readonly Piece[];
  /** The plate: what is counted ("13 markets · BTC"). */
  scope?: string;
  /** The plate: what is missing or old ("24 of 25 markets", "6 min old"), in the warning colour, in place of the scope. */
  caveat?: string | null;
  /** The plate: the time read, while a finger or a pointer reads an older candle. */
  at?: string | null;
  /** Whether there are figures to open (a press on the answer). */
  opens?: boolean;
}

/** A row of the reading: a name, its figures under the columns, and its colour. */
export interface ReadRow { name: string; cells: readonly (Piece | string)[]; color?: string; /** A sum under the rows above it. */ rule?: boolean; strong?: boolean }
export interface Reading { /** The time read, beside the name. */ when?: string; cols?: readonly string[]; rows: readonly ReadRow[]; /** A line under the figures: what limits them. */ notes?: readonly string[] }

/** One of two or three: the slot's choices, or a setting's. */
export interface Choice { value: string; label: string; tip?: string; off?: boolean }
export interface Slot { label: string; options(): readonly Choice[]; value(): string; set(value: string): void }

/**
 * A row of the settings: a label at the left and one control at the right edge. `base` is the page's own default, for Reset and for the dot on the
 * settings key; without one the row is left alone by both.
 */
export type Row =
  | { kind: 'choice'; label: string; tip?: string; options: readonly Choice[]; value: string; set(value: string): void; base?: string }
  | { kind: 'list'; label: string; tip?: string; select: HTMLSelectElement; base?: string }
  | { kind: 'lever'; label: string; tip?: string; on: boolean; set(on: boolean): void; base?: boolean }
  | { kind: 'fader'; label: string; tip?: string; min: number; max: number; step: number; value: number; say(value: number): string; /** As it moves. */ set(value: number): void; /** Let go of, where that is what writes it. */ done?(value: number): void; base?: number }
  | { kind: 'key'; label: string; tip?: string; text: string; press(anchor: HTMLElement): void; /** Opens a list or a panel (it wears the arrow). */ more?: boolean }
  /** Any of these: keys that are lit in their line's colour. */
  | { kind: 'any'; label: string; tip?: string; keys: readonly { id: string; label: string; color?: string; on: boolean; tip?: string }[]; toggle(id: string): void; reset?: () => void }
  /** A control of the pane's own that no other kind is (a size typed or picked): moved into the row while the drawer is open, and back after. */
  | { kind: 'own'; label: string; tip?: string; control: HTMLElement; changed?: boolean; reset?: () => void }
  | { kind: 'note'; text: string };

export interface HeadSpec {
  /** The panel's name, on the plate and over its drawer. */
  name: string;
  /** The tab it stands on (dock.ts), whose plate is its own; without one (a pane under the map on the Map tab) its name stands in the row. */
  tab?: string;
  slot?: Slot;
  /** The settings' rows for what is chosen now, in order: what is counted, how it is drawn, the extras. */
  rows(): readonly (Row | null)[];
  help: HelpId | (() => HelpId);
  /** The figures behind the answer. A pane without them has no reading: its answer is a line, not a key. */
  reading?(): Reading | null;
  /** The longest answers this pane gives in ANY of its views, so that the slot is as wide as it can be beside every one of them, and its keys never
   * move under the finger that presses them. */
  widest?(): readonly string[];
  /** The same in fewer words (`Piece.less`): used where the choices would otherwise fold into a list. */
  narrow?(): readonly string[];
  /** What the settings key opens where that is a panel of the pane's own (the Scripts). */
  press?(anchor: HTMLElement): void;
  /** A key of its own between the slot and the settings key (the Depth pane's lens). */
  key?: HTMLElement;
}

const helpOf = (spec: HeadSpec): HelpId => typeof spec.help === 'function' ? spec.help() : spec.help;

/* ---- how the row fits ---------------------------------------------------------------------------------------------------------------- */

/** The slot's least key, a finger's; the gaps and keys beside it are the stylesheet's (pane-head.css). */
export const KEY = 40, GAP = 8, EDGE = 10, ROW = 44;
const PAD_FULL = 12, PAD_TIGHT = 6, ARROW = 18;
export const LEAD_SIZES = [16, 15, 14] as const;
export interface RowFit { form: 'full' | 'tight' | 'list'; /** Each key's width, or the one list key's. */ cols: number[]; lead: number }

/**
 * How the row's width is shared (`room`: the answer's and the slot's together, the gap between them out of it). `labels`: the choices' own widths;
 * `lead`: the longest answer's, at the largest size. In this order: keys of one width, keys as wide as their words, less room beside the words, a
 * smaller answer, and last one key with a list. Nothing is ever cut short.
 */
export function fitRow(room: number, labels: readonly number[], lead: number): RowFit {
  const own = (pad: number): number[] => labels.map(w => Math.max(KEY, Math.ceil(w) + 2 * pad)), sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);
  const at = (size: number): number => Math.ceil(lead * size / LEAD_SIZES[0]);
  const full = own(PAD_FULL), widest = Math.max(KEY, ...full), even = labels.map(() => widest), tight = own(PAD_TIGHT);
  if (sum(even) + at(16) <= room) return { form: 'full', cols: even, lead: 16 };
  if (sum(full) + at(16) <= room) return { form: 'full', cols: full, lead: 16 };
  for (const size of LEAD_SIZES) if (sum(tight) + at(size) <= room) return { form: 'tight', cols: tight, lead: size };
  const one = Math.max(KEY, Math.ceil(Math.max(0, ...labels)) + 2 * PAD_TIGHT + 4 + ARROW);
  return { form: 'list', cols: [one], lead: LEAD_SIZES.find(size => one + at(size) <= room) ?? 14 };
}

/** The pieces of a line that fit `room`, the last ones left out whole; a separator (`gap` px) stands between them. */
export function fitPieces(widths: readonly number[], gap: number, room: number): number {
  let used = 0;
  for (let i = 0; i < widths.length; i++) { used += widths[i]! + (i ? gap : 0); if (used > room) return i; }
  return widths.length;
}

let defaults: ReturnType<typeof readSettings> | null = null;
/** The page's own settings, as a first visit has them: what Reset goes back to. */
export const byDefault = (): ReturnType<typeof readSettings> => (defaults ??= readSettings({}));

/** The rows that are not as the page has them by default. */
export const changedRows = (rows: readonly (Row | null)[]): Row[] => rows.filter((r): r is Row => r !== null && (
  r.kind === 'choice' ? r.base !== undefined && r.base !== r.value
    : r.kind === 'list' ? r.base !== undefined && r.base !== r.select.value
      : r.kind === 'lever' ? r.base !== undefined && r.base !== r.on
        : r.kind === 'fader' ? r.base !== undefined && r.base !== r.value
          : r.kind === 'any' ? r.reset !== undefined && r.keys.some(k => !k.on) : r.kind === 'own' ? r.reset !== undefined && r.changed === true : false));

/** Choose `value` in a pane's own select, as a hand would: whatever listens to it hears it. */
export function choose(select: HTMLSelectElement, value: string): void {
  if (select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Press a pane's own box, as a hand would. */
export function press(box: HTMLInputElement, on: boolean): void { if (box.checked !== on) box.click(); }

/** A pane's select as a row: one of a few keys where it has two or three choices, one key with a list where it has more. */
export function rowOf(select: HTMLSelectElement, label: string, base?: string, few = 3): Row {
  const options = [...select.options];
  return options.length <= few
    ? { kind: 'choice', label, options: options.map(o => ({ value: o.value, label: o.text, off: o.disabled })), value: select.value, set: v => choose(select, v), ...(base === undefined ? {} : { base }) }
    : { kind: 'list', label, select, ...(base === undefined ? {} : { base }) };
}
/** A pane's checkbox as a row. */
export const leverOf = (box: HTMLInputElement, label: string, base?: boolean): Row => ({ kind: 'lever', label, on: box.checked, set: on => press(box, on), ...(base === undefined ? {} : { base }) });

/* ---- the plate ------------------------------------------------------------------------------------------------------------------------- */

/** The plate's words, on the dock's handle, and how the handle resizes from another place (a drag on the answer). */
export interface Plate { name: HTMLElement; scope: HTMLElement; grip: HTMLElement; drag(event: PointerEvent, from: HTMLElement, pressed: { x: number; y: number }): void }
let plate: Plate | null = null, plateTab = '';
const byTab = new Map<string, PaneHead>();
export const usePlate = (p: Plate): void => { plate = p; };
/** The tab open now: its pane's words go on the plate, and a drawer of another goes. */
export function plateShows(tab: string): void {
  if (tab === plateTab) return;
  plateTab = tab; drawer?.close(false);
  if (!plate) return;
  write(plate.name, ''); write(plate.scope, ''); plate.scope.className = 'ph-scope';
  byTab.get(tab)?.plate();
}
const write = (node: Element, text: string): void => { if (node.textContent !== text) node.textContent = text; };

/* ---- measuring words without laying out the page ----------------------------------------------------------------------------------------- */

const ruler = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
const widthOf = (text: string, size: number, weight: number, face: string): number => { if (!ruler) return text.length * size * 0.55; ruler.font = `${weight} ${size}px ${face}`; return ruler.measureText(text).width; };

/* ---- one of two or three ----------------------------------------------------------------------------------------------------------------- */

const ARROW_MARK = (): HTMLElement => el('i', { class: 'ph-arrow', ariaHidden: 'true' });

/**
 * One of two or three, as keys over one cap that slides to the one chosen, so two can never look lit. The cap is a lit button of the page (`button.on`):
 * each design's own look, whatever it is. Where the words have no room it is one key with a list.
 */
class SlotKeys {
  readonly root = el('div', { class: 'ph-slot', role: 'radiogroup' });
  readonly #cap = el('button', { type: 'button', class: 'on ph-cap', tabIndex: -1, ariaHidden: 'true' });
  readonly #list = el('button', { type: 'button', class: 'ph-pick', ariaHasPopup: 'listbox' }, el('span'), ARROW_MARK());
  #keys: HTMLButtonElement[] = [];
  #options: readonly Choice[] = [];
  #key = ''; #value = ''; #cols: readonly number[] = [];

  constructor(private readonly name: string, private readonly set: (value: string) => void) {
    this.root.ariaLabel = name;
    this.#list.onclick = () => {
      const items: MenuItem[] = this.#options.map(o => ({ id: o.value, label: o.label, disabled: o.off === true }));
      openMenu(this.#list, items, this.#value, { onPreview: () => {}, onSelect: id => { if (id !== this.#value) this.set(id); } }, 'right', { title: this.name, keepPanel: true });
    };
    // The arrow keys go from one to the next and choose it, as in any group of one of a few.
    this.root.onkeydown = e => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0, n = this.#options.length;
      if (!step || !n || this.root.classList.contains('listed')) return;
      e.preventDefault(); e.stopPropagation();
      for (let k = 1, i = this.#options.findIndex(o => o.value === this.#value); k <= n; k++) { const to = (i + k * step + n * k) % n; if (!this.#options[to]!.off) { this.#keys[to]!.focus(); this.set(this.#options[to]!.value); return; } }
    };
  }

  /** The choices and the one chosen; true when the choices themselves changed (they are to be fitted again). */
  sync(options: readonly Choice[], value: string): boolean {
    const key = options.map(o => `${o.value}\u0001${o.label}\u0001${o.off ? 1 : 0}`).join('\u0002'), fresh = key !== this.#key;
    if (fresh) {
      this.#key = key; this.#options = options;
      this.#keys = options.map(o => { const b = el('button', { type: 'button', class: 'ph-opt', role: 'radio', disabled: o.off === true, onclick: () => { if (o.value !== this.#value) this.set(o.value); } }, el('span', { textContent: o.label })); if (o.tip) setTip(b, o.tip); return b; });
      this.root.replaceChildren(this.#cap, ...this.#keys, this.#list);
    }
    if (fresh || value !== this.#value) {
      // The first look, and a new set of keys, put the cap in its place; a choice slides it there.
      this.root.classList.toggle('still', fresh);
      this.#value = value; this.#mark();
    }
    return fresh;
  }
  /** Give the keys their widths; `list`: one key that opens them. */
  shape(form: RowFit['form'], cols: readonly number[]): void {
    this.#cols = cols;
    this.root.classList.toggle('listed', form === 'list'); this.root.classList.add('still');
    this.root.style.width = `${cols.reduce((a, b) => a + b, 0)}px`;
    if (form !== 'list') this.#keys.forEach((k, i) => { k.style.width = `${cols[i] ?? KEY}px`; });
    this.#mark();
  }
  /** The cap's ink is the lit button's of the design on: read when the look changes (`PaneHead.restyle`), never at a drawing. */
  ink(): void { this.root.style.setProperty('--ph-ink', getComputedStyle(this.#cap).color); }
  get labels(): string[] { return this.#options.map(o => o.label); }
  #mark(): void {
    const at = Math.max(0, this.#options.findIndex(o => o.value === this.#value));
    this.#keys.forEach((k, i) => { k.ariaChecked = String(i === at); k.tabIndex = i === at ? 0 : -1; });
    this.#cap.style.setProperty('--at', `${this.#cols.slice(0, at).reduce((a, b) => a + b, 0)}px`); this.#cap.style.setProperty('--wide', `${this.#cols[at] ?? KEY}px`);
    const now = this.#options[at];
    write(this.#list.firstElementChild!, now?.label ?? ''); this.#list.ariaLabel = `${this.name}: ${now?.label ?? ''}`;
  }
}

/* ---- the drawer ---------------------------------------------------------------------------------------------------------------------------- */

type DrawerKind = 'settings' | 'reading' | 'help';
let drawer: Drawer | null = null;
/** Put away what a panel has open over the map (the tour, a tab's change, another arrangement). */
export const closeDrawer = (): void => drawer?.close(false);
export const openedDrawer = (): { kind: string; root: HTMLElement } | null => drawer;

/** What closes on a phone's Back key, where the browser tells a page of it (Android's Chrome): the same key that would leave the page. */
interface Watcher { onclose: (() => void) | null; destroy(): void }
function watchBack(close: () => void): Watcher | null {
  const Ctor = (globalThis as { CloseWatcher?: new () => Watcher }).CloseWatcher;
  if (!Ctor) return null;
  try { const w = new Ctor(); w.onclose = close; return w; } catch { return null; }
}

class Drawer {
  readonly root: HTMLElement;
  readonly #veil = el('div', { class: 'ph-veil' });
  readonly #body = el('div', { class: 'ph-body' });
  readonly #when = el('span', { class: 'ph-when' });
  readonly #reset = el('button', { type: 'button', class: 'ph-reset', textContent: t('Reset'), hidden: true });
  readonly #help: HTMLButtonElement;
  /** How the rows stand (their kinds, names and choices): a row is built again only when that changes, so a control a finger is on stays. */
  #shape = '';
  #sync: ((row: Row) => void)[] = [];
  #watcher: Watcher | null = null;
  #size: ResizeObserver | null = null;
  #frame = 0;
  /** The panes' own controls that stand in the rows now, each with the mark it left in its place. */
  #lent: { control: HTMLElement; mark: Comment }[] = [];
  #stopMode: () => void;

  constructor(readonly head: PaneHead, readonly kind: DrawerKind, private readonly opener: HTMLElement, from: { help?: boolean } = {}) {
    const name = head.spec.name;
    const x = el('button', { type: 'button', class: 'sheet-x ph-x', ariaLabel: t('Close'), onclick: () => this.close() });
    this.#help = questionButton(HELP[helpOf(head.spec)].title);
    this.#help.onclick = () => { if (this.kind === 'help') head.open('settings'); else head.open(head.spec.reading ? 'reading' : 'help', { help: true }); };
    this.#reset.onclick = () => { for (const row of changedRows(head.spec.rows())) reset(row); this.later(); };
    this.root = el('div', { class: 'sheet in ph-drawer', role: 'dialog', tabIndex: -1, ariaLabel: kind === 'settings' ? `${name}: ${t('Settings')}` : name },
      el('div', { class: 'ph-top' }, el('h3', { textContent: name }), this.#when, this.#reset, ...(kind === 'reading' ? [] : [this.#help]), x), this.#body);
    this.root.dataset.kind = kind;
    if (kind === 'help') { this.#help.classList.add('open'); const box = el('div', { class: 'ph-help' }); explain(box, HELP[helpOf(head.spec)]); this.#body.append(box); }
    if (kind === 'reading') this.#body.append(el('div', { class: 'ph-figures' }), this.#howTo(from.help === true));
    document.body.append(this.#veil, this.root);
    this.place(); this.sync();
    // On the click, not the press: taken away on the press, the tap's own click would land on the map under it.
    this.#veil.addEventListener('click', () => this.close());
    document.addEventListener('pointerdown', this.#outside, true); document.addEventListener('keydown', this.#keys, true);
    this.#watcher = watchBack(() => this.close());
    this.#stopMode = onLayoutMode(() => this.close(false));
    this.#size = new ResizeObserver(() => this.place()); this.#size.observe(head.root); this.#size.observe(document.documentElement);
    if (from.help) this.#body.querySelector('.ph-how')?.scrollIntoView({ block: 'start' });
    this.root.focus({ preventScroll: true });
  }

  /** "How to read this": the page's own explanation, under the figures; folded, so the figures are what is seen first. */
  #howTo(open: boolean): HTMLElement {
    const text = el('div', { class: 'ph-help', hidden: !open }), key = el('button', { type: 'button', class: 'ph-how', ariaExpanded: String(open) }, el('span', { textContent: t('How to read this') }), ARROW_MARK());
    explain(text, HELP[helpOf(this.head.spec)]);
    key.onclick = () => { const on = text.hidden; text.hidden = !on; key.ariaExpanded = String(on); if (on) key.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    return el('div', { class: 'ph-more' }, key, text);
  }

  /** Over the map, from the plate up; held sideways, beside the panel. It scrolls inside where the map is low. */
  place(): void {
    const main = document.querySelector('main')!.getBoundingClientRect(), pane = this.head.root.getBoundingClientRect(), s = this.root.style, v = this.#veil.style;
    if (pane.width < 1) { this.close(false); return; }
    const grip = this.head.spec.tab ? plate?.grip.getBoundingClientRect() : undefined;
    if (layoutMode() === 'phone-landscape' && this.head.spec.tab) {
      const edge = grip && grip.width > 0 ? grip.left : pane.left, wide = Math.min(380, edge - main.left);
      Object.assign(s, { left: 'auto', right: `${innerWidth - edge}px`, top: 'auto', bottom: `${innerHeight - main.bottom}px`, width: `${wide}px`, maxHeight: `${main.height}px` });
      Object.assign(v, { left: `${main.left}px`, width: `${edge - main.left}px`, top: `${main.top}px`, height: `${main.height}px` });
      this.root.classList.add('aside');
      return;
    }
    this.root.classList.remove('aside');
    const foot = grip && grip.height > 0 ? grip.top : pane.top, over = foot - main.top;
    // A pane that fills the area (the Tape) has no map over it: its settings come down from the row, over the list.
    const fills = over < 60; this.root.classList.toggle('under', fills);
    if (fills) {
      const row = this.head.row.getBoundingClientRect(), low = main.bottom - row.bottom;
      Object.assign(s, { left: '0', right: '0', top: `${row.bottom}px`, bottom: 'auto', width: 'auto', maxHeight: `${low}px` });
      Object.assign(v, { left: `${main.left}px`, width: `${main.width}px`, top: `${row.bottom}px`, height: `${low}px` });
      return;
    }
    // A panel dragged tall leaves the map low: the drawer then takes the bar's room too rather than two rows of its own.
    Object.assign(s, { left: '0', right: '0', top: 'auto', width: 'auto', bottom: `${innerHeight - foot}px`, maxHeight: `${over >= 240 ? over : foot - 8}px` });
    Object.assign(v, { left: `${main.left}px`, width: `${main.width}px`, top: `${main.top}px`, height: `${over}px` });
  }

  /** Read the pane again once its settings and its drawing have settled (the head reads them, and this with it). */
  later(): void { if (!this.#frame) this.#frame = requestAnimationFrame(() => { this.#frame = 0; if (drawer === this) this.head.sync(); }); }
  sync(): void { if (this.kind === 'settings') this.#settings(); else if (this.kind === 'reading') this.#figures(); }

  #settings(): void {
    const rows = this.head.spec.rows().filter((r): r is Row => r !== null);
    const shape = rows.map(r => `${r.kind}\u0001${r.kind === 'note' ? r.text : r.label}\u0001${r.kind === 'choice' ? r.options.map(o => `${o.label}${o.off ? '-' : ''}`).join('\u0003') : r.kind === 'any' ? r.keys.map(k => `${k.id}${k.label}`).join('\u0003') : ''}`).join('\u0002');
    if (shape !== this.#shape) {
      this.#shape = shape; this.#giveBack(); const built = rows.map(r => this.#row(r));
      this.#sync = built.map(b => b.sync); this.#body.replaceChildren(...built.map(b => b.root));
    }
    rows.forEach((row, i) => this.#sync[i]!(row));
    setHidden(this.#reset, !changedRows(rows).length);
  }

  #giveBack(): void { for (const { control, mark } of this.#lent) mark.replaceWith(control); this.#lent = []; }

  /** One row of the settings, and how it shows a change made anywhere. */
  #row(first: Row): { root: HTMLElement; sync: (row: Row) => void } {
    const none = (): void => {};
    if (first.kind === 'note') return { root: el('p', { class: 'ph-note', textContent: first.text }), sync: none };
    const label = el('span', { class: 'ph-label', textContent: first.label }), tip = first.tip ? { tip: first.tip } : {};
    const changed = (): void => this.later();
    if (first.kind === 'lever') {
      const box = el('input', { type: 'checkbox', role: 'switch' }); let row = first;
      box.onchange = () => { row.set(box.checked); changed(); };
      return { root: el('label', { class: 'ph-set', ...tip }, label, el('span', { class: 'switch' }, box, el('i'))), sync: r => { row = r as typeof first; box.checked = row.on; } };
    }
    const root = el('div', { class: 'ph-set', ...tip }, label);
    if (first.kind === 'own') {
      const mark = document.createComment(''); first.control.replaceWith(mark); this.#lent.push({ control: first.control, mark }); root.append(first.control);
      root.addEventListener('change', changed);
      return { root, sync: none };
    }
    if (first.kind === 'choice') {
      let row = first; const face = this.head.face, slot = new SlotKeys(first.label, v => { row.set(v); changed(); });
      slot.sync(first.options, first.value); root.append(slot.root);
      const room = this.root.clientWidth - 2 * EDGE - 12 - widthOf(first.label, 14, 400, face);
      // The label is this row's answer: keys of one width where there is room for them, tighter ones, then one key with a list.
      // More than three never stand side by side: a row of the settings is one line.
      const fit = fitRow(first.options.length > 3 ? 0 : room, slot.labels.map(l => widthOf(l, 13, 600, face)), 0); slot.shape(fit.form, fit.cols); slot.ink();
      return { root, sync: r => { row = r as typeof first; slot.sync(row.options, row.value); } };
    }
    if (first.kind === 'list' || first.kind === 'key') {
      let row = first; const text = el('span'), key = el('button', { type: 'button', class: 'ph-pick' }, text, ...(first.kind === 'list' || first.more ? [ARROW_MARK()] : []));
      if (first.kind === 'list') key.ariaHasPopup = 'listbox';
      key.onclick = () => {
        if (row.kind === 'key') { row.press(key); changed(); return; }
        const select = row.select;
        openMenu(key, itemsOf(select), String(select.selectedIndex), { onPreview: () => {}, onSelect: id => { const o = select.options[Number(id)]; if (o) choose(select, o.value); changed(); } }, 'right', { title: row.label, keepPanel: true });
      };
      root.append(key);
      return { root, sync: r => { row = r as typeof first; const says = row.kind === 'key' ? row.text : row.select.selectedOptions[0]?.text ?? ''; write(text, says); key.ariaLabel = `${row.label}: ${says}`; } };
    }
    if (first.kind === 'fader') {
      let row = first; const range = el('input', { type: 'range', min: String(first.min), max: String(first.max), step: String(first.step), ariaLabel: first.label }), value = el('output', { class: 'ph-value' });
      range.oninput = () => { row.set(Number(range.value)); write(value, row.say(Number(range.value))); };
      range.onchange = () => { row.done?.(Number(range.value)); changed(); };
      root.append(el('span', { class: 'ph-fader' }, range, value));
      return { root, sync: r => { row = r as typeof first; if (Number(range.value) !== row.value) range.value = String(row.value); write(value, row.say(row.value)); } };
    }
    let row = first; root.classList.add('many');
    const keys = first.keys.map(k => { const b = el('button', { type: 'button', class: 'ph-lamp', textContent: k.label, onclick: () => { row.toggle(k.id); changed(); } }); if (k.tip) setTip(b, k.tip); return b; });
    const group = el('span', { class: 'ph-any', role: 'group', ariaLabel: first.label }, ...keys); root.append(group);
    return { root, sync: r => { row = r as typeof first; row.keys.forEach((k, i) => { const b = keys[i]!; b.classList.toggle('on', k.on); b.ariaPressed = String(k.on); if (k.color) b.style.setProperty('--line-ink', k.color); }); } };
  }

  /** The figures as a table: names at the left, figures under their columns at the right, each in its side's colour. */
  #figures(): void {
    const now = this.head.spec.reading?.() ?? null, box = this.#body.querySelector<HTMLElement>('.ph-figures')!;
    write(this.#when, now?.when ?? '');
    const rows = now?.rows ?? [], width = Math.max(0, ...rows.map(r => r.cells.length)), shape = `${(now?.cols ?? []).join('\u0001')}|${rows.map(r => `${r.name}\u0001${r.cells.length}${r.rule ? 'r' : ''}${r.strong ? 's' : ''}${r.color ?? ''}`).join('\u0002')}|${(now?.notes ?? []).join('\u0002')}`;
    if (shape !== this.#shape) {
      this.#shape = shape;
      const table = el('table', {}), body = el('tbody');
      if (now?.cols?.length) table.append(el('thead', {}, el('tr', {}, el('td'), ...now.cols.map(c => el('th', { scope: 'col', textContent: c })))));
      for (const r of rows) {
        const name = el('th', { scope: 'row' }, ...(r.color ? [el('i', { class: 'ph-swatch' })] : []), el('span', { textContent: r.name }));
        if (r.color) (name.firstElementChild as HTMLElement).style.background = r.color;
        body.append(el('tr', { class: `${r.rule ? 'rule ' : ''}${r.strong ? 'strong' : ''}`.trim() }, name, ...r.cells.map((_, i) => el('td', i === r.cells.length - 1 && r.cells.length < width ? { colSpan: width - r.cells.length + 1 } : {}))));
      }
      table.append(body);
      box.replaceChildren(...(rows.length ? [table] : [el('p', { class: 'ph-note', textContent: t('No figures for this candle yet.') })]), ...(now?.notes ?? []).map(n => el('p', { class: 'ph-note', textContent: n })));
    }
    const lines = box.querySelectorAll('tbody tr');
    rows.forEach((r, i) => r.cells.forEach((c, k) => {
      const cell = lines[i]!.children[k + 1] as HTMLElement, piece: Piece = typeof c === 'string' ? { text: c } : c, tone = piece.tone ?? '', color = piece.color ?? '';
      write(cell, piece.text); if (cell.className !== tone) cell.className = tone;
      if (cell.dataset.ink !== color) { cell.dataset.ink = color; cell.style.color = color; }
    }));
  }

  /** Escape closes it, after what is open over it (a list, a panel); Tab stays among its controls. */
  readonly #keys = (e: KeyboardEvent): void => {
    if (document.querySelector('.panel, .menu, dialog[open], .look-studio-host')) return;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
  };
  /** A press on the panel or its plate leaves it open (the chart it is about is read and moved under it); one on anything else of the page puts it away. */
  readonly #outside = (e: PointerEvent): void => {
    if (!(e.target instanceof Element) || this.root.contains(e.target) || this.head.root.contains(e.target) || e.target === this.#veil) return;
    if (e.target.closest('.menu, .panel, .sheet-scrim, .dock-grip, .tip, dialog')) return;
    this.close(false);
  };

  close(back = true): void {
    if (drawer !== this) return;
    drawer = null;
    if (this.#frame) cancelAnimationFrame(this.#frame);
    this.#size?.disconnect(); this.#stopMode();
    if (this.#watcher) { this.#watcher.onclose = null; this.#watcher.destroy(); this.#watcher = null; }
    document.removeEventListener('pointerdown', this.#outside, true); document.removeEventListener('keydown', this.#keys, true);
    this.#giveBack(); closePanel(); this.root.remove(); this.#veil.remove();
    this.head.closed(); if (back && this.opener.isConnected) this.opener.focus({ preventScroll: true });
  }
}
function reset(row: Row): void {
  if (row.kind === 'choice' && row.base !== undefined) row.set(row.base);
  else if (row.kind === 'list' && row.base !== undefined) choose(row.select, row.base);
  else if (row.kind === 'lever' && row.base !== undefined) row.set(row.base);
  else if (row.kind === 'fader' && row.base !== undefined) { row.set(row.base); row.done?.(row.base); }
  else if (row.kind === 'any' || row.kind === 'own') row.reset?.();
}

/* ---- the row --------------------------------------------------------------------------------------------------------------------------------- */

/** Every head on the page, for a new look (`watchLook`). */
const heads = new Set<PaneHead>();
let looking = false;
/** A theme, a frame or a design has its own face, and its own ink on a lit key: the rows are fitted again once it is on. */
function watchLook(): void {
  if (looking || typeof MutationObserver === 'undefined') return;
  looking = true; let frame = 0;
  new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; for (const h of heads) h.restyle(); }); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-id', 'data-frame', 'data-design', 'data-philosophy', 'data-material', 'style'] });
}

/** A finger that goes this far on the answer resizes the panel; less is a press. */
const DRAG = 6;

export class PaneHead {
  /** The row, in the pane under its (desktop's) header. */
  readonly row = el('div', { class: 'pane-head ph-row' });
  readonly answer: HTMLElement;
  readonly settings = el('button', { type: 'button', class: 'ph-key ph-settings', ariaLabel: t('Settings'), ariaHasPopup: 'dialog', ariaExpanded: 'false', tip: t('Settings'), onclick: () => { if (this.spec.press) this.spec.press(this.settings); else this.toggle('settings', this.settings); } });
  readonly #lead = el('span', { class: 'ph-lead' }, el('b'));
  readonly #rest = el('span', { class: 'ph-rest' });
  readonly #slot: SlotKeys | null;
  #said: Answer = { lead: { text: '' } };
  #leadKey = ''; #restKey = '';
  /** The row's width, and the answer's, from the last fitting. */
  #width = 0; #room = 0; #leadSize = 16; #less = false;
  face = 'ui-sans-serif, system-ui, sans-serif';

  constructor(readonly root: HTMLElement, before: HTMLElement, readonly spec: HeadSpec) {
    root.classList.add('phoned');
    this.answer = spec.reading ? el('button', { type: 'button', class: 'ph-answer', ariaHasPopup: 'dialog', ariaExpanded: 'false' }, this.#lead, this.#rest) : el('div', { class: 'ph-answer' }, this.#lead, this.#rest);
    if (spec.reading) this.#lead.append(el('i', { class: 'ph-up', ariaHidden: 'true' }));
    this.settings.insertAdjacentHTML('afterbegin', settingsIcon(20)); this.settings.append(el('i', { class: 'ph-dot', ariaHidden: 'true' }));
    const slot = spec.slot; this.#slot = slot ? new SlotKeys(slot.label, v => { slot.set(v); this.sync(); }) : null;
    if (spec.key) spec.key.classList.add('ph-key');
    this.row.append(this.answer, ...(this.#slot ? [this.#slot.root] : []), ...(spec.key ? [spec.key] : []), this.settings);
    before.after(this.row);
    this.#bindAnswer();
    if (spec.tab) byTab.set(spec.tab, this);
    heads.add(this); watchLook();
    new ResizeObserver(e => { const w = Math.round(e[0]!.contentRect.width); if (w > 0 && w !== this.#width) { this.#width = w; this.restyle(); } }).observe(this.row);
    this.sync();
  }

  /** The settings changed, here or anywhere: the slot, the dot and an open drawer follow. */
  sync(): void {
    if (!isPhone()) return;
    const slot = this.spec.slot;
    if (slot && this.#slot) { const options = slot.options(); setHidden(this.#slot.root, options.length < 2); if (this.#slot.sync(options, slot.value())) this.#fit(); }
    this.settings.classList.toggle('changed', changedRows(this.spec.rows()).length > 0);
    if (drawer?.head === this) drawer.sync();
  }

  /** What the pane reads now (at every drawing): written where it changed. */
  say(answer: Answer): void {
    if (!isPhone()) return;
    this.#said = answer; this.#paint(false); this.plate();
    if (drawer?.head === this && drawer.kind === 'reading') drawer.later();
  }

  /** Nothing is drawn, or nothing was recorded at the time read (`at`): a dash, and no figures to open. */
  nothing(at: string | null = null): void { this.say({ lead: { text: '–', tone: 'muted' }, opens: false, at }); }

  /** The plate's words, where this pane's tab is the one open. */
  plate(): void {
    if (!plate || !this.spec.tab || this.spec.tab !== plateTab) return;
    const { at, caveat, scope } = this.#said, cls = at ? 'ph-scope at' : caveat ? 'ph-scope caveat' : 'ph-scope';
    write(plate.name, this.spec.name); write(plate.scope, at || caveat || scope || '');
    if (plate.scope.className !== cls) plate.scope.className = cls;
  }

  toggle(kind: 'settings' | 'reading', opener: HTMLElement): void { if (drawer?.head === this && drawer.kind === kind) { drawer.close(); return; } this.open(kind, {}, opener); }
  open(kind: DrawerKind, from: { help?: boolean } = {}, opener: HTMLElement = kind === 'reading' ? this.answer : this.settings): void {
    if (!isPhone()) return;
    drawer?.close(false); closePanel(); closeSheet();
    drawer = new Drawer(this, kind, opener, from);
    for (const [key, on] of [[this.settings, kind !== 'reading'], [this.answer, kind === 'reading']] as const) { key.classList.toggle('open', on); if (key instanceof HTMLButtonElement) key.ariaExpanded = String(on); }
  }
  closed(): void {
    for (const key of [this.settings, this.answer]) { key.classList.remove('open'); if (key instanceof HTMLButtonElement) key.ariaExpanded = 'false'; }
  }

  /** Another width, face or look: the row is fitted again. The one place that reads styles. */
  restyle(): void {
    if (!isPhone() || !this.#width) return;
    this.face = getComputedStyle(this.row).fontFamily || this.face;
    this.#fit(); this.#slot?.ink();
  }
  #fit(): void {
    if (!this.#width) return;
    const others = (this.spec.key && !this.spec.key.hidden ? KEY + GAP : 0) + KEY + GAP, free = this.#width - others;
    this.#leadSize = 16; this.#less = false;
    if (this.#slot && !this.#slot.root.hidden) {
      const labels = this.#slot.labels.map(l => widthOf(l, 13, 600, this.face));
      const beside = (leads: readonly string[]): RowFit => fitRow(free - GAP, labels, Math.max(0, ...leads.map(w => widthOf(w, 16, 700, this.face))) + (this.spec.reading ? 14 : 0));
      let fit = beside(this.spec.widest?.() ?? []);
      if (fit.form === 'list' && this.spec.narrow) { const less = beside(this.spec.narrow()); if (less.form !== 'list') { fit = less; this.#less = true; } }
      this.#slot.shape(fit.form, fit.cols); this.#leadSize = fit.lead; this.#room = free - GAP - fit.cols.reduce((a, b) => a + b, 0);
    } else this.#room = free;
    this.#leadKey = this.#restKey = ''; this.#paint(true);
  }

  #paint(fitted: boolean): void {
    if (!this.#width && !fitted) return;
    const { lead: whole, caveat, at } = this.#said, few = this.#less && !!whole.less, lead = few ? { ...whole, text: whole.less! } : whole, rest = (few ? this.#said.lessRest : null) ?? this.#said.rest ?? [], upright = this.spec.tab && layoutMode() !== 'phone-landscape';
    // Without a plate over it (held sideways, or a pane under the map) the name, the time and the caveat are line 2's.
    const extra: Piece[] = upright ? [] : [...(at ? [{ text: at }] : []), ...(caveat ? [{ text: caveat, tone: 'warn' as const }] : [])];
    const line = [...extra, ...rest].filter(p => p.text), key = `${lead.text}\u0001${lead.tone ?? ''}`, lineKey = line.map(p => `${p.text}\u0001${p.tone ?? ''}`).join('\u0002');
    if (key !== this.#leadKey) {
      this.#leadKey = key; const b = this.#lead.firstElementChild!; write(b, lead.text); b.className = lead.tone ?? '';
      // The longest answer had its room when the row was fitted; one longer still is written smaller rather than cut.
      const wide = widthOf(lead.text, 16, 700, this.face), room = this.#room - (this.spec.reading ? 14 : 0), size = Math.max(11, Math.min(this.#leadSize, Math.floor(16 * room / Math.max(1, wide) * 2) / 2));
      const px = `${size}px`; if (this.#lead.style.fontSize !== px) this.#lead.style.fontSize = px;
    }
    if (lineKey !== this.#restKey) {
      this.#restKey = lineKey;
      const fits = (of: readonly Piece[]): number => fitPieces(of.map(p => widthOf(p.text, 11, 500, this.face)), 8, this.#room - 3);
      // Two figures that are a pair stay one: the bare figures in their sides' colours before one of them would leave alone, and then both leave.
      let shown = line, n = fits(line);
      if (line.slice(n).some(p => p.less)) { shown = line.map(p => p.less ? { text: p.less, tone: p.lessTone ?? p.tone ?? '' } : p); n = fits(shown); if (line.slice(n).some(p => p.less)) n = Math.min(n, line.findIndex(p => p.less)); }
      this.#rest.replaceChildren(...shown.slice(0, n).map(p => el('span', { textContent: p.text, class: p.tone ?? '' })));
    }
    const opens = this.#said.opens !== false;
    if (this.answer instanceof HTMLButtonElement && this.answer.classList.contains('shut') === opens) this.answer.classList.toggle('shut', !opens);
  }

  /** A press opens the reading; a drag up or down resizes the panel, as the handle over it does. */
  #bindAnswer(): void {
    let start: { x: number; y: number; id: number } | null = null, dragged = false;
    this.answer.addEventListener('pointerdown', e => { if (e.button !== 0) return;
      // Held from the press on, as a finger is by itself: a quick mouse has left the row before its first move.
      if (plate && this.spec.tab) this.answer.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, id: e.pointerId }; dragged = false;
    });
    this.answer.addEventListener('pointermove', e => {
      if (!start || start.id !== e.pointerId || dragged || !plate || !this.spec.tab) return;
      const sideways = layoutMode() === 'phone-landscape', far = Math.abs(sideways ? e.clientX - start.x : e.clientY - start.y);
      if (far < DRAG) return;
      dragged = true; plate.drag(e, this.answer, start);
    });
    for (const end of ['pointerup', 'pointercancel'] as const) this.answer.addEventListener(end, () => { start = null; });
    this.answer.addEventListener('click', e => { if (dragged) { dragged = false; e.preventDefault(); return; } if (this.spec.reading && this.#said.opens !== false) this.toggle('reading', this.answer); });
  }

  /** Take it off the page with its pane (a second pane of its kind closed). */
  dispose(): void { if (drawer?.head === this) drawer.close(false); heads.delete(this); if (this.spec.tab && byTab.get(this.spec.tab) === this) byTab.delete(this.spec.tab); this.row.remove(); }
}

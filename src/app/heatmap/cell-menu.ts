/**
 * The map's menu (Karl, 2026-12-10: the cell details card opening on its own after a rest was intrusive; a right click opens it instead).
 *
 * What opens it: a right click that did not travel (`travelled`: once a right drag has gone `DRAG_MIN_PX` from where it began it stays a zoom,
 * even if it comes back), on the release, at the pointer, about the cell under the press; on a Mac a Ctrl+click that did not travel as well
 * (`macMenuClick`; a Ctrl or Cmd drag stays a Range selection); Shift+F10 or the Menu key with the map focused, at the crosshair; and on a touch
 * screen a tap on the small box, whose last line says so (`menuFooter`), as a bottom sheet titled with the moment and the price (`menuTitle`).
 *
 * Its rows, one flat list (`cellMenuItems`): on the map Cell details (where the cell has a card and the setting is not Off) and Alert at the
 * price; on a TPO block those two, then the block's rows under a TPO heading; on a column between the map and its price scale (the liquidation
 * levels, the book's profile) Alert at the price alone; on the price scale Alert at the price and Recenter. A replay adds
 * no alert (its price is not now's) and bounds the details by the moment shown; a menu with no row is not opened. The card opens from the menu
 * only, or on hover where the setting says so (store.ts `cellDetails`); a touch screen reads On hover as the menu (`cellMode`).
 *
 * The hint (`MenuHint`): with the setting on the menu, a mouse's small box ends with "Right-click for cell details" until the details are first
 * opened from the menu in this browser (an alert, a TPO edit or a menu put away do not count).
 */
import { t } from '../i18n.ts';
import type { MenuItem } from '../menu.ts';
import { DRAG_MIN_PX } from '../range/selection.ts';
import type { CellDetails } from '../store.ts';

/** What is under the point the menu is about. */
export interface MenuPlace {
  /** The plot, a column between it and the price scale (no minute there, only a price), or the price scale itself. */
  where: 'plot' | 'column' | 'scale';
  /** The setting as it acts on this pointer (`cellMode`). */
  mode: CellDetails;
  replay: boolean;
  /** Whether the cell there has a card (the book's layer, a picture, before a replay's moment). */
  card: boolean;
  /** The price an alert would be set at, as written, or null where none can be (no drawing tools, no price). */
  alert: string | null;
  /** The TPO block's rows (ids `tpo:…`), where the point is on one. */
  tpo: readonly MenuItem[] | null;
  /** The Liquidations layer: the card is the map's reading there, not the book's. */
  liq?: boolean;
  /** Skiron's: its block of the next hour, or a step of one of its hourly maps. */
  skiron?: boolean;
}

/** The menu's rows, top to bottom; none where nothing can be done there. */
export function cellMenuItems(m: MenuPlace): MenuItem[] {
  const items: MenuItem[] = [];
  const alert = !m.replay && m.alert !== null ? [{ id: 'alert', label: t('Alert at {price}', { price: m.alert }), tip: t('A level with its bell on at this price: a sound (Sounds) and a message (Notify) when the price gets there') }] : [];
  if (m.where === 'plot') {
    if (m.mode !== 'off' && m.card) items.push({ id: 'details', label: t('Cell details'), tip: m.skiron ? t('Pin details for this price and hour: each side\'s share on the map here, and what landed in a past hour') : m.liq ? t('The liquidation levels at this price and moment, pinned: how far from that snapshot\'s mark, each side\'s amount there, and both PnL groups where comparing') : t('This price and moment in detail: its depth over the chart, the exchanges that held it, and how many books reached it') });
    items.push(...alert);
    if (m.tpo?.length) items.push({ id: 'tpo-heading', label: t('TPO'), heading: true }, ...m.tpo);
  } else if (m.where === 'column') {
    items.push(...alert);
  } else {
    items.push(...alert, { id: 'recenter', label: t('Recenter') });
  }
  return items;
}

/** The last line of a finger's small box, which a tap on it opens the menu with; null where the menu would have no row. */
export function menuFooter(items: readonly MenuItem[]): string | null {
  if (!items.some(x => !x.heading)) return null;
  return items.some(x => x.id === 'details') ? t('Details and actions…') : t('Actions…');
}

/** The menu's title where it is a sheet: the moment and the price it is about. */
export const menuTitle = (time: string, price: string): string => t('{time} · {price}', { time, price });

/** The setting as it acts: a touch screen has Off and On, and its On is the menu (a saved On hover is kept, and read as the menu there). */
export const cellMode = (setting: CellDetails, touch: boolean): CellDetails => touch && setting === 'hover' ? 'menu' : setting;

/** Whether a right drag (or a Ctrl press) has travelled: once it has gone `DRAG_MIN_PX` from its start it stays a drag, wherever it ends. */
export const travelled = (was: boolean, start: { x: number; y: number }, at: { x: number; y: number }): boolean => was || Math.hypot(at.x - start.x, at.y - start.y) >= DRAG_MIN_PX;

/** Whether the pointer is a Mac's (its Ctrl+click is the right click there); an iPad that says it is a Mac has touch points and is not. */
export const macPointer = (): boolean => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) && !(navigator.maxTouchPoints > 1);

/** A press that opens the menu on a Mac when it does not travel: the main button with Ctrl alone (Cmd is the Range tool's). */
export const macMenuClick = (e: { button: number; ctrlKey: boolean; metaKey: boolean }, mac: boolean): boolean => mac && e.button === 0 && e.ctrlKey && !e.metaKey;

/** The storage the hint's retirement is kept in (`localStorage` in the page). */
export interface HintStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const HINT_KEY = 'hlm-cell-menu-hint';

/** The hint in the small box, until the details are first opened from the menu on this device. */
export class MenuHint {
  #done: boolean | null = null;
  readonly #storage: () => HintStore | null;
  constructor(storage: () => HintStore | null) { this.#storage = storage; }
  /** Whether the details have been opened from the menu here (read once, then kept). */
  done(): boolean {
    if (this.#done === null) { try { this.#done = this.#storage()?.getItem(HINT_KEY) === '1'; } catch { this.#done = false; } }
    return this.#done;
  }
  /** The details were opened from the menu: the hint goes for good. */
  retire(): void {
    if (this.done()) return;
    this.#done = true;
    try { this.#storage()?.setItem(HINT_KEY, '1'); } catch { /* storage unavailable: gone until the page is opened again */ }
  }
  /** Whether a small box says it: with the setting on the menu, under a mouse, until retired. */
  shows(mode: CellDetails, touch: boolean): boolean { return mode === 'menu' && !touch && !this.done(); }
}

export const menuHint = new MenuHint(() => (typeof window === 'undefined' ? null : window.localStorage));

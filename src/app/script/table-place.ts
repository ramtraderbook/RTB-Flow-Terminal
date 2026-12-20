import { TABLE_PLACES, tablePlaceOf, type ScriptTable, type TablePlace, type TableSize } from './protocol.ts';
import type { TableSpot } from './types.ts';

/**
 * Where a script's table stands on the map and how large it is (pure; Karl, 2026-12-17: "an option to drag it, reposition it with the mouse,
 * and also resize it ... also a way for the script to use a default position"). Three say it, the later over the earlier: the page (top left,
 * at the foot of the legend, under the script's name), the script (`table.place("top right", size="large")`), and the person, who drags the
 * table and pulls its corner. What the person did is kept with the script (`ScriptRecord.spot`) and holds until the script asks for
 * something else than it did then: a script edited to stand elsewhere does.
 *
 * A moved table is kept as its distance from the nearest of the six places, measured between the two corners that face it, so it stays in
 * its corner, and grows away from it, when the window, the panes or its own rows change; it is always whole inside the plot.
 */

/** The text's size against the normal 11 px: 10, 11, 14 and 18 px. */
export const SIZE_SCALE: Readonly<Record<TableSize, number>> = { small: 10 / 11, normal: 1, large: 14 / 11, huge: 18 / 11 };
/** How small and how large the corner makes it: 10 to 24 px text. */
export const SCALE_MIN = 10 / 11, SCALE_MAX = 24 / 11;
/** How far a table at rest stands from the plot's edges and from what it makes way for, and how near a rest place a table let go settles in it. */
export const REST_INSET = 8, REST_GAP = 6, SNAP_PX = 14;

export interface Box { x: number; y: number; w: number; h: number }
export interface Plot { w: number; h: number }
/** A table's place as it counts now: at rest there (no `dx`, `dy`), or that far from it. */
export interface TableAt { place: TablePlace; dx?: number; dy?: number; scale: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(Math.max(lo, hi), v));
const round = (v: number, by: number): number => Math.round(v * by) / by;
const sides = (place: TablePlace): { top: boolean; across: 'left' | 'middle' | 'right' } => { const [down, across] = place.split(' ') as ['top' | 'bottom', 'left' | 'middle' | 'right']; return { top: down === 'top', across }; };

/** A spot as it was kept, read again (a file can come from anywhere); null for none. */
export function readSpot(raw: unknown): TableSpot | null {
  if (!raw || typeof raw !== 'object') return null;
  const { at, scale } = raw as { at?: Record<string, unknown>; scale?: Record<string, unknown> }, out: TableSpot = {};
  const said = (v: unknown): string => typeof v === 'string' ? v.slice(0, 20) : '', px = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10_000;
  if (at && typeof at === 'object') {
    const place = typeof at.place === 'string' ? tablePlaceOf(at.place.slice(0, 20)) : null;
    if (place) out.at = { place, ...(px(at.dx) && px(at.dy) ? { dx: at.dx, dy: at.dy } : {}), was: said(at.was) };
  }
  if (scale && typeof scale === 'object' && typeof scale.by === 'number' && Number.isFinite(scale.by)) out.scale = { by: clamp(scale.by, SCALE_MIN, SCALE_MAX), was: said(scale.was) };
  return out.at || out.scale ? out : null;
}

/** What of a spot still counts: each part until the script asks for another place, or another size, than when the person chose. */
export function spotNow(asked: Pick<ScriptTable, 'place' | 'size'>, spot: TableSpot | undefined): TableSpot | null {
  const at = spot?.at && spot.at.was === (asked.place ?? '') ? spot.at : null, scale = spot?.scale && spot.scale.was === (asked.size ?? '') ? spot.scale : null;
  return at || scale ? { ...(at ? { at } : {}), ...(scale ? { scale } : {}) } : null;
}
/** Where a table stands and how large: the person's word, else the script's, else top left at its normal size. */
export function tableAt(asked: Pick<ScriptTable, 'place' | 'size'>, spot: TableSpot | undefined): TableAt {
  const now = spotNow(asked, spot), at = now?.at, place = (at && TABLE_PLACES.find(p => p === at.place)) || asked.place || 'top left';
  return { place, ...(at && at.dx !== undefined && at.dy !== undefined ? { dx: at.dx, dy: at.dy } : {}), scale: now?.scale?.by ?? SIZE_SCALE[asked.size ?? 'normal'] };
}

/** The room one table has on a plot, in px: more where it is larger, so that making it larger does not cut it, up to the whole plot. */
export const TABLE_SHARE_W = 0.42, TABLE_SHARE_H = 0.45, TABLE_MAX_W = 380, TABLES_SHARE_H = 0.8;
export function tableRoom(plot: Plot, scale: number): { width: number; height: number } {
  const by = Math.max(1, scale), inside = 2 * REST_INSET;
  return { width: Math.floor(Math.max(0, Math.min(plot.w - inside, Math.min(TABLE_MAX_W, plot.w * TABLE_SHARE_W) * by))), height: Math.floor(Math.max(0, Math.min(plot.h - inside, plot.h * TABLE_SHARE_H * by))) };
}
/** Share `total` among tables that want `wants`: the small ones have what they want, the others the rest in equal parts. */
export function shareOut(wants: readonly number[], total: number): number[] {
  const out = wants.map(() => 0); let left = total, open = wants.map((_, k) => k);
  while (open.length) {
    const each = left / open.length, small = open.filter(k => wants[k]! <= each);
    if (!small.length) { for (const k of open) out[k] = each; break; }
    for (const k of small) { out[k] = wants[k]!; left -= wants[k]!; }
    open = open.filter(k => !small.includes(k));
  }
  return out;
}

const apart = (a: Box, b: Box, gap: number): boolean => a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y;
const inside = (b: Box, plot: Plot): Box => ({ ...b, x: clamp(b.x, 2, plot.w - b.w - 2), y: clamp(b.y, 2, plot.h - b.h - 2) });

/**
 * Where a table of `w` by `h` rests at `place`: at the plot's edge, past whatever of `taken` is there (the legend, the corner buttons, the
 * tables before it), down from the top and up from the foot. Where the plot has no room left it stands inside it, over them.
 */
export function restBox(place: TablePlace, w: number, h: number, plot: Plot, taken: readonly Box[]): Box {
  const { top, across } = sides(place);
  const box: Box = { x: across === 'left' ? REST_INSET : across === 'right' ? plot.w - REST_INSET - w : Math.round((plot.w - w) / 2), y: top ? REST_INSET : plot.h - REST_INSET - h, w, h };
  for (let turn = 0; turn <= taken.length; turn++) {
    const hit = taken.find(t => !apart(box, t, REST_GAP - 0.5)); if (!hit) break;
    box.y = top ? hit.y + hit.h + REST_GAP : hit.y - h - REST_GAP;
  }
  return inside(box, plot);
}
/**
 * Where a table asked to rest at `place` rests on a map with others: there, else at the nearest of the six places with room for it (a small
 * window with several tables). With room at none it stands where it was asked to only if it covers no other of the `tables`, clear of what the
 * page has there (`fixed`: its buttons lie over the map) if it can; else null: it is counted as left out rather than put over or under another.
 */
export function settle(place: TablePlace, w: number, h: number, plot: Plot, fixed: readonly Box[], tables: readonly Box[]): { place: TablePlace; box: Box } | null {
  const column = (p: TablePlace): number => ({ left: 0, middle: 1, right: 2 })[sides(p).across], far = (p: TablePlace): number => Math.abs(column(p) - column(place)) + (sides(p).top === sides(place).top ? 0 : 1.5);
  const taken = [...fixed, ...tables];
  for (const p of [...TABLE_PLACES].sort((a, b) => far(a) - far(b))) { const box = restBox(p, w, h, plot, taken); if (taken.every(t => apart(box, t, 0))) return { place: p, box }; }
  const alone = restBox(place, w, h, plot, fixed);
  // Pushed past a legend that fills that side it would end on it: then simply at the edge it names.
  const box = fixed.every(t => apart(alone, t, 0)) ? alone : restBox(place, w, h, plot, []);
  return tables.every(t => apart(box, t, 0)) ? { place, box } : null;
}
/** Where a moved table of `w` by `h` stands now. */
export function movedBox(at: Pick<TableAt, 'place'> & { dx: number; dy: number }, w: number, h: number, plot: Plot): Box {
  const { top, across } = sides(at.place);
  return inside({ x: across === 'left' ? at.dx : across === 'right' ? plot.w - w - at.dx : (plot.w - w) / 2 + at.dx, y: top ? at.dy : plot.h - h - at.dy, w, h }, plot);
}
/** A table let go at `box`: at rest where it was dropped on the place it would rest at (`rests`), else its distance from the nearest one. */
export function spotAt(box: Box, plot: Plot, rests: readonly { place: TablePlace; x: number; y: number }[]): { place: TablePlace; dx?: number; dy?: number } {
  const near = rests.find(r => Math.abs(r.x - box.x) <= SNAP_PX && Math.abs(r.y - box.y) <= SNAP_PX);
  if (near) return { place: near.place };
  const middle = box.x + box.w / 2, across = middle < plot.w / 3 ? 'left' : middle > plot.w * 2 / 3 ? 'right' : 'middle', top = box.y + box.h / 2 < plot.h / 2;
  const place = `${top ? 'top' : 'bottom'} ${across}` as TablePlace;
  return { place, dx: round(across === 'left' ? box.x : across === 'right' ? plot.w - box.x - box.w : box.x - (plot.w - box.w) / 2, 2), dy: round(top ? box.y : plot.h - box.y - box.h, 2) };
}

/** The place whose corner stays still while a table is sized: its own at rest; a moved one's top left, so it is pulled by its right foot, as a window is. */
export const pinnedAt = (at: Pick<TableAt, 'place' | 'dx'>): TablePlace => at.dx === undefined ? at.place : 'top left';
/** Which corner of a table is pulled to size it: the one facing away from its place (`pinnedAt`), so the corner in its place stays still. */
export function gripOf(place: TablePlace): { right: boolean; bottom: boolean } { const { top, across } = sides(place); return { right: across !== 'right', bottom: top }; }
/** The size a pull of the grip makes: `from` the table's box and scale when it was taken, (`dx`, `dy`) how far the pointer went since. */
export function pulledScale(place: TablePlace, from: { box: Box; scale: number }, dx: number, dy: number): number {
  const { right, bottom } = gripOf(place), { w, h } = from.box, wide = (right ? dx : -dx) * (sides(place).across === 'middle' ? 2 : 1), tall = bottom ? dy : -dy;
  // Along the table's diagonal, so a pull sideways or downwards alone sizes it too.
  return clamp(from.scale * (1 + (wide * w + tall * h) / (w * w + h * h)), SCALE_MIN, SCALE_MAX);
}

/**
 * Device pixels per CSS pixel for the page's canvases: the screen's, or, for one picture, a higher one, so a screenshot is sharper than the
 * screen (screenshot/capture.ts). Every pane reads it when it sizes its canvases, and those that can be drawn at once name themselves here
 * with how to size and draw them now.
 *
 * A sharp picture is one task: `paintAt(scale)` sizes and draws every named pane at `scale`, the picture is taken, and `paintAt(null)` sizes
 * and draws them at the screen's again before the browser shows a frame. Nothing of it is ever seen on the page.
 */
let held: number | null = null;

/** The screen's ratio, whatever a sharp picture sizes the canvases at: what decides what is drawn, so a picture shows the candles the screen does. */
export const screenRatio = (): number => (typeof window === 'undefined' ? 1 : window.devicePixelRatio) || 1;
/** The ratio the canvases are sized at now. */
export const pixelRatio = (): number => held ?? screenRatio();

/**
 * How many device pixels a canvas takes that starts `from` CSS pixels into the page and is `length` long: the browser puts both of its edges on
 * whole device pixels, so on a screen of 1.25 or 1.5 that can be one more or one less than its length alone gives, and a canvas of another size
 * is drawn scaled to it, every thin line in it blurred (measured 2026-12-16 at 1.25: not one column of a canvas reached the screen as drawn).
 */
export const deviceLength = (from: number, length: number, ratio: number): number => Math.max(1, Math.round((from + length) * ratio) - Math.round(from * ratio));

/** A pane that can be sized and drawn at once: `resize` sizes its canvases from `pixelRatio()`, `paint` draws it in full, in this task. */
export interface Sharpened { resize(): void; paint(): void }
const panes = new Set<Sharpened>();
let warned = false;
const fault = (error: unknown): void => { if (!warned) { warned = true; console.warn('a pane could not be drawn for a sharp picture:', error); } };

/** Name a pane that is sized and drawn again for a sharp picture. */
export function sharpens(pane: Sharpened): void { panes.add(pane); }
/** A pane taken off the page (a second Depth pane removed, depth-copies.ts): no longer sized or drawn. */
export function unsharpen(pane: Sharpened): void { panes.delete(pane); }

/**
 * Size every named pane's canvases at `ratio` (null: the screen's again) and draw them all now. One that cannot is passed over (said once in
 * the console) and the others still are: a picture must never leave the page at another size.
 */
export function paintAt(ratio: number | null): void {
  held = ratio;
  for (const pane of panes) { try { pane.resize(); } catch (error) { fault(error); } }
  for (const pane of panes) { try { pane.paint(); } catch (error) { fault(error); } }
}

/**
 * The scale of a sharp picture of a page `width` × `height` CSS px on a screen of `screen` device pixels to a CSS pixel: at least two, the
 * screen's where it has more, and no more than keeps the picture within `limit` pixels a side and `area` pixels in all (every pane's
 * canvases are that much larger for the moment, and a canvas that large costs a lot of memory). Null when that is no more than the screen's:
 * the picture is taken as the screen shows it.
 */
export function sharpScale(screen: number, width: number, height: number, limit = 8192, area = 40e6): number | null {
  const scale = Math.min(Math.max(2, screen), limit / Math.max(1, width, height), Math.sqrt(area / Math.max(1, width * height)));
  return scale > screen + 0.01 ? scale : null;
}

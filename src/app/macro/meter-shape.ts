/**
 * The shape of a gauge whose needle turns: a window over a scale that is part of a circle, and the marks along it. Pure figures, which the pictures
 * of the Plus page and the guide use too; the gauges themselves are meter.ts.
 */
/** A window's inside and its scale: a circle about `x`, `y` (under the window) of radius `r`, used from `swing` degrees left of upright to as much right. */
export interface Meter { readonly w: number; readonly h: number; readonly x: number; readonly y: number; readonly r: number; readonly swing: number }
/** A window `w` by `h` whose scale has its highest point `top` under the upper edge and ends `side` from the sides. A half dial swings by 90. */
export function meter(w: number, h: number, top: number, side: number, swing: number): Meter { const r = (w / 2 - side) / Math.sin(swing * Math.PI / 180); return { w, h, x: w / 2, y: top + r, r, swing }; }
/** A place of a scale kept on it. */
export const held = (place: number): number => Math.min(1, Math.max(0, place));
/** How far a place of the scale (0 to 1) is turned from upright, in degrees. */
export const turnOf = (m: Meter, place: number): number => (2 * held(place) - 1) * m.swing;
/** Where a place of the scale is on the window, `r` from the turning point. */
export function spotOf(m: Meter, place: number, r = m.r): { x: number; y: number } { const a = turnOf(m, place) * Math.PI / 180; return { x: m.x + Math.sin(a) * r, y: m.y - Math.cos(a) * r }; }
const words = (m: Meter, place: number, r: number): string => { const q = spotOf(m, place, r); return `${q.x.toFixed(2)} ${q.y.toFixed(2)}`; };
/** The scale from one place to another, as a path. */
export const arcOf = (m: Meter, from: number, to: number, r = m.r): string => `M${words(m, from, r)}A${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${words(m, to, r)}`;
/** A mark across the scale at a place, from its line inward. */
export const tickOf = (m: Meter, place: number, long: number, r = m.r): string => `M${words(m, place, r)}L${words(m, place, r - long)}`;
/** The face of a half dial: the half disc `over` larger than its scale, closed `under` its middle. */
export const discOf = (m: Meter, over: number, under: number): string => { const r = m.r + over, y = m.y.toFixed(2); return `M${(m.x - r).toFixed(2)} ${y}A${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${(m.x + r).toFixed(2)} ${y}v${under}H${(m.x - r).toFixed(2)}Z`; };

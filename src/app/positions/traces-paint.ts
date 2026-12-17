/**
 * The lines of an area, drawn (traces.ts says which and where; `Positions.paintOver` lays a light veil and lights the box's circles first). Thin
 * lines a path for each side and strength (`alphaOf`, all fainter where there are many, `thinFade`), so a box of thousands is a dozen strokes; each one's end a small cross in its side's colour
 * where it closed at a known price, a hollow dot where it was last seen (closed between checks hours apart, or no longer followed); the largest in
 * full over them, as one circle's line (`paintLifeRun`); and for those still open one ring at the price now, with how many of each side and their
 * size. It gives back where the lines in full lie; the pointer finds a line with `traceAt` (pure).
 */
import type { Palette } from '../theme.ts';
import type { Bounds } from '../view.ts';
import { placeOf } from './format.ts';
import { lifeRun, paintLifeRun, type Ringed, type Round } from './life-path.ts';
import { dotRadius } from './model.ts';
import type { AreaTraces, Trace, TraceBox } from './traces.ts';

type Pt = readonly [number, number];
/** A line under the pointer: its circle as it stands now, and the line. */
export interface TraceGeom { tr: Trace; ring: Ringed }
/** Where a line drawn in full lies, for the pointer: its run in px, and its end mark (null: none, or out of the plot). */
export interface FullGeom extends TraceGeom { px: Pt[]; end: Pt | null }
/** A piece of the words by the ring, and its tone. */
export interface Seg { text: string; tone: 'text' | 'buy' | 'sell' }

export interface TracesDraw { view: Bounds; pw: number; ph: number; palette: Palette; now: number; mark: number | null; added: string; open: readonly Seg[] | null; bubbles?: readonly Round[]; /** The map's Live button, while it shows: the words by the ring keep off it too. */ live?: Area | null; /** The box dragged: the words by the ring keep off it. */ box?: TraceBox | null }

const FONT = '600 11px ui-sans-serif, system-ui, sans-serif';

/** The circle a line runs from. */
export const ringOf = (tr: Trace, v: Bounds, pw: number, ph: number, p: Palette): Ringed => ({
  x: (tr.m.dots.t[tr.m.i]! - v.t0) / (v.t1 - v.t0) * pw, y: (v.p1 - placeOf(tr.m.dots, tr.m.i)) / (v.p1 - v.p0) * ph, r: dotRadius(tr.m.dots.usd[tr.m.i]!), ink: tr.side > 0 ? p.bid : p.ask,
});
/** Whether a point lies on the plot (a mark outside it is not drawn, so it is not pointed at either). */
const onPlot = (x: number, y: number, pw: number, ph: number): boolean => x >= 0 && x <= pw && y >= 0 && y <= ph;

/** The area's lines (traces.ts `areaOf`); gives back where the lines in full lie (the thin ones are found again only when pointed at, `traceAt`). */
export function paintTraces(ctx: CanvasRenderingContext2D, area: AreaTraces, o: TracesDraw): FullGeom[] {
  const { view: v, pw, ph, palette: p } = o, geoms: FullGeom[] = [];
  if (!(v.t1 > v.t0) || !(v.p1 > v.p0)) return geoms;
  const kt = pw / (v.t1 - v.t0), kp = ph / (v.p1 - v.p0), ends = Math.max(0.3, area.fade);
  const lines = new Map<number, Path2D>(), crosses: [Path2D, Path2D] = [new Path2D(), new Path2D()], hollows: [Path2D, Path2D] = [new Path2D(), new Path2D()];
  for (const { tr, alpha } of area.thin) {
    const key = tr.side * alpha;
    let path = lines.get(key);
    if (!path) lines.set(key, path = new Path2D());
    for (const l of tr.levels) {
      const x0 = (l.t0 - v.t0) * kt, x1 = (l.t1 - v.t0) * kt, y = Math.round((v.p1 - l.p) * kp) + 0.5;
      if (x1 < 0 || x0 > pw || y < -1 || y > ph + 1) continue;
      path.moveTo(Math.max(-1, x0), y); path.lineTo(Math.min(pw + 1, x1), y);
    }
    if (tr.path.end === 'open') continue;
    const last = tr.path.points[tr.path.points.length - 1]!, x = (last.t - v.t0) * kt, y = (v.p1 - last.p) * kp, k = tr.side > 0 ? 0 : 1;
    if (!onPlot(x, y, pw, ph)) continue;
    if (tr.path.end === 'closed') { crosses[k].moveTo(x - 3, y - 3); crosses[k].lineTo(x + 3, y + 3); crosses[k].moveTo(x + 3, y - 3); crosses[k].lineTo(x - 3, y + 3); }
    else { hollows[k].moveTo(x + 2.5, y); hollows[k].arc(x, y, 2.5, 0, Math.PI * 2); }
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
  ctx.setLineDash([]); ctx.lineCap = 'butt'; ctx.lineWidth = 1;
  for (const [key, path] of lines) { ctx.strokeStyle = key > 0 ? p.bid : p.ask; ctx.globalAlpha = Math.abs(key) * area.fade; ctx.stroke(path); }
  // The ends over every line: a halo of the ground, then the side's colour.
  ctx.lineCap = 'round';
  for (const k of [0, 1] as const) {
    const ink = k === 0 ? p.bid : p.ask;
    ctx.globalAlpha = 0.8 * ends; ctx.strokeStyle = p.bg; ctx.lineWidth = 3.2; ctx.stroke(crosses[k]); ctx.stroke(hollows[k]);
    ctx.globalAlpha = 0.95 * ends; ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke(crosses[k]);
    ctx.fillStyle = p.bg; ctx.fill(hollows[k]); ctx.lineWidth = 1.2; ctx.stroke(hollows[k]);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // The largest in full, the smaller first so the largest lies on top.
  const xOf = (t: number): number => (t - v.t0) * kt, yOf = (price: number): number => (v.p1 - price) * kp;
  for (const tr of [...area.full].sort((a, b) => a.value - b.value)) {
    const ring = ringOf(tr, v, pw, ph, p), run = lifeRun(tr.path, ring, xOf, yOf, pw, ph), end = run.px[run.px.length - 1];
    paintLifeRun(ctx, ring, run, 1, pw, ph, p, o.added, o.bubbles);
    geoms.push({ tr, ring, px: run.px, end: end && tr.path.end !== 'open' && onPlot(end[0], end[1], pw, ph) ? end : null });
  }
  if (o.open && o.mark !== null && area.traces.some(tr => !tr.life.end && !tr.stale && tr.m.dots.t[tr.m.i]! <= v.t1)) paintOpen(ctx, o.open, xOf(o.now), yOf(o.mark), pw, ph, p, o.box ? { x0: xOf(o.box.t0), x1: xOf(o.box.t1), y0: yOf(o.box.p1), y1: yOf(o.box.p0) } : null, o.live ?? null);
  return geoms;
}

/** Half the ring at the price now, its halo included. */
const RING_HALF = 9;
export interface Area { x0: number; x1: number; y0: number; y1: number }
/**
 * Where the words by the ring at (`x`, `y`) go, `w` by `h`: left of it, or right of it near the plot's left edge, and over it where there is room, else under it. One of the two that would
 * lie on the box gives way to the other, then to the room over the box and under it; where none is clear, as with no box. Never on the ring where neither side of it has room.
 */
export function besideNow(x: number, y: number, w: number, h: number, pw: number, ph: number, box: Area | null): Pt {
  const left = x - 12 - w, bx = left >= 2 ? left : x + 12 + w <= pw - 2 ? x + 12 : 2, on = bx < x + RING_HALF && bx + w > x - RING_HALF;
  const fits = (by: number): boolean => by >= 2 && by <= ph - h - 2 && (!on || by >= y + RING_HALF || by + h <= y - RING_HALF), over = y - 14 - h, usual = over >= 2 ? over : Math.min(ph - h - 2, y + 14);
  if (!box || bx >= box.x1 || bx + w <= box.x0) return [bx, usual];
  return [bx, [usual, y + 14, box.y0 - 6 - h, box.y1 + 6].find(by => fits(by) && (by >= box.y1 || by + h <= box.y0)) ?? usual];
}

/**
 * The words put at `at` (`besideNow`) where the map's Live button (`live`) would cover them: left of it, or over it where there is no room or they
 * would lie on the box there; on the box rather than under the button where neither is clear.
 */
export function clearOfLive(at: Pt, w: number, h: number, live: Area | null, box: Area | null = null): Pt {
  const [x, y] = at, on = (a: Area, bx: number, by: number): boolean => bx < a.x1 && bx + w > a.x0 && by < a.y1 && by + h > a.y0;
  if (!live || !on(live, x, y)) return at;
  const ways: Pt[] = ([[live.x0 - 6 - w, y], [x, live.y0 - 6 - h]] as Pt[]).filter(([bx, by]) => bx >= 2 && by >= 2);
  return ways.find(([bx, by]) => !box || !on(box, bx, by)) ?? ways[0] ?? at;
}

/** One ring at the price now for every line still open, and by it how many of each side and their size (`besideNow`, `clearOfLive`). */
function paintOpen(ctx: CanvasRenderingContext2D, words: readonly Seg[], x0: number, y0: number, pw: number, ph: number, p: Palette, box: Area | null, live: Area | null): void {
  if (x0 < 0) return;
  const x = Math.min(x0, pw - 8), y = Math.min(ph - 8, Math.max(8, y0));
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
  ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.strokeStyle = p.bg; ctx.lineWidth = 5; ctx.globalAlpha = 0.85; ctx.stroke();
  ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 2; ctx.stroke();
  ctx.font = FONT; ctx.textBaseline = 'middle';
  const widths = words.map(s => ctx.measureText(s.text).width), w = widths.reduce((a, b) => a + b, 0) + 12, h = 18;
  const [bx, by] = clearOfLive(besideNow(x, y, w, h, pw, ph, box), w, h, live, box);
  ctx.globalAlpha = 0.9; ctx.fillStyle = p.bg; ctx.fillRect(bx, by, w, h);
  ctx.globalAlpha = 0.55; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(w) - 1, h - 1);
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
  let at = bx + 6;
  words.forEach((s, k) => { ctx.fillStyle = s.tone === 'buy' ? p.bid : s.tone === 'sell' ? p.ask : p.text; ctx.fillText(s.text, at, by + h / 2 + 0.5); at += widths[k]!; });
  ctx.restore();
}

/** How far (`x`, `y`) lies from the segment `a`-`b`, in px; Infinity where its nearest point lies off the plot (`pw` by `ph`): drawn clipped there, nothing of it shows. */
function apart(x: number, y: number, a: Pt, b: Pt, pw: number, ph: number): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, k = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0, nx = a[0] + k * dx, ny = a[1] + k * dy;
  return onPlot(nx, ny, pw, ph) ? Math.hypot(x - nx, y - ny) : Infinity;
}
/**
 * The line under (`x`, `y`) within `slack` px: a line drawn in full first (it lies over the thin ones), the nearest, the larger where two are as
 * near; else the nearest thin one, found from its runs where the view puts them now (the only work done for the thin lines when pointed at).
 */
export function traceAt(area: AreaTraces, full: readonly FullGeom[], x: number, y: number, v: Bounds, pw: number, ph: number, p: Palette, slack = 4): TraceGeom | null {
  if (!onPlot(x, y, pw, ph) || !(v.t1 > v.t0) || !(v.p1 > v.p0)) return null;
  let best: TraceGeom | null = null, near = slack;
  const take = (g: TraceGeom, d: number): void => { if (d < near || (d === near && best !== null && g.tr.value > best.tr.value)) { best = g; near = d; } };
  for (const g of full) {
    let d = g.end ? Math.hypot(x - g.end[0], y - g.end[1]) - 2 : Infinity;
    for (let k = 1; k < g.px.length; k++) d = Math.min(d, apart(x, y, g.px[k - 1]!, g.px[k]!, pw, ph));
    take(g, d);
  }
  if (best) return best;
  const kt = pw / (v.t1 - v.t0), kp = ph / (v.p1 - v.p0);
  for (const { tr } of area.thin) {
    let d = Infinity;
    for (const l of tr.levels) {
      const x0 = Math.max(0, (l.t0 - v.t0) * kt), x1 = Math.min(pw, (l.t1 - v.t0) * kt), ly = Math.round((v.p1 - l.p) * kp) + 0.5;
      if (x1 < x0 || ly < 0 || ly > ph || Math.abs(ly - y) > near) continue;
      d = Math.min(d, apart(x, y, [x0, ly], [x1, ly], pw, ph));
    }
    if (tr.path.end !== 'open') {
      const last = tr.path.points[tr.path.points.length - 1]!, ex = (last.t - v.t0) * kt, ey = (v.p1 - last.p) * kp;
      if (onPlot(ex, ey, pw, ph)) d = Math.min(d, Math.hypot(x - ex, y - ey) - 2);
    }
    if (d < near || (d === near && best !== null && tr.value > (best as TraceGeom).tr.value)) { best = { tr, ring: ringOf(tr, v, pw, ph, p) }; near = d; }
  }
  return best;
}

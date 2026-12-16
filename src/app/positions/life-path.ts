/**
 * How a position went on, as a line on the chart (Karl, 2026-12-13: "follow the position until it gets closed"): from its circle along its entry price,
 * a step wherever adding moved its average entry, to where it closed (a cross; where that is not known near enough, to where it was last open) or, still open, to now (an
 * open ring), then up or down to the price there, so what it made is a distance on the chart. Reducing moves no entry and draws nothing. `lifePath`, `clipPath` and `traceOf` are pure
 * (tests/app-positions-lives.test.mts).
 */
import { covered } from '../infobox.ts';
import type { Palette } from '../theme.ts';
import { closedAt, type Life } from './format.ts';

/** A position's line in times and prices; `adds`: the points where adding had moved its entry. `end`: closed there, open now, or known no further. */
export interface LifePath { points: readonly { t: number; p: number }[]; adds: readonly number[]; end: 'closed' | 'open' | 'known' }
/** Where its line ends while it is open: the moment, and the price then, or the price when it closed where the position does not tell it (null: not known yet). */
export interface LifeEnd { t: number; price: number | null; now: boolean }

export function lifePath(life: Life, end: LifeEnd): LifePath {
  const points = [{ t: life.t, p: life.first }], adds: number[] = [];
  const shut = closedAt(life), until = Math.max(life.t, shut ?? life.end?.from ?? end.t);
  let at = life.first;
  const to = (t: number, p: number): void => { points.push({ t, p: at }); if (p !== at) { points.push({ t, p }); at = p; } };
  for (const s of life.steps) { if (s.t > until || s.entry === at) continue; to(s.t, s.entry); adds.push(points.length - 1); }
  to(until, life.end && shut === null ? at : life.end?.price ?? end.price ?? at);
  // No cross while the price it closed at is being read: on its entry's level it would say that it made nothing.
  return { points, adds, end: life.end ? shut === null || (life.end.price ?? end.price) === null ? 'known' : 'closed' : end.now ? 'open' : 'known' };
}

type Point = readonly [number, number];
/**
 * A line in px, its points from left to right, cut at the plot's `left` and `right` edges: `cut`, whether the rest lies beyond the right one; `from`, how many of its points
 * were left out before the first that stays, which stands at the left edge, on its own level, where it lies before that (the line runs level from point to point, or straight up and down).
 */
export function clipPath(px: readonly Point[], left: number, right: number): { px: Point[]; cut: boolean; from: number } {
  const out: Point[] = [];
  let from = 0;
  while (from + 1 < px.length && px[from + 1]![0] < left) from++;
  for (const [x, y] of px.slice(from)) {
    const last = out[out.length - 1];
    if (x > right) { if (last && last[0] < right) out.push([right, last[1]]); return { px: out, cut: true, from }; }
    out.push([Math.max(x, left), y]);
  }
  return { px: out, cut: false, from };
}
/** The first `k` (0 to 1) of a line by its length; `reached`: how many of its points that holds. */
export function traceOf(px: readonly Point[], k: number): { px: Point[]; reached: number } {
  const length = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
  let left = px.reduce((sum, p, i) => i ? sum + length(px[i - 1]!, p) : 0, 0) * Math.min(1, Math.max(0, k));
  const out: Point[] = px.length ? [px[0]!] : [];
  for (let i = 1; i < px.length; i++) {
    const a = px[i - 1]!, b = px[i]!, l = length(a, b);
    if (l > left + 1e-6) { if (left > 0) out.push([a[0] + (b[0] - a[0]) * left / l, a[1] + (b[1] - a[1]) * left / l]); return { px: out, reached: i }; }
    out.push(b); left -= l;
  }
  return { px: out, reached: px.length };
}

/** The line waits this long on a circle (a pointer on its way past starts none), then runs for as long as its way is: `runMsOf`. */
export const RUN_WAIT_MS = 90;
export const RUN_MS = 420;
const RUN_MOST_MS = 850;
export const runMsOf = (length: number): number => Math.min(RUN_MOST_MS, Math.max(RUN_MS, length * 0.8));
/** How far along the line is, `ms` after the pointer came to its circle: 0 to 1, slowing down. */
export const runAt = (ms: number, still: boolean, run = RUN_MS): number => still ? 1 : 1 - (1 - Math.min(1, Math.max(0, (ms - RUN_WAIT_MS) / run))) ** 3;

/** A circle on the plot: where, how large, and the colour of its side. */
export interface Ringed { x: number; y: number; r: number; ink: string }
/** Between which shares of its length a line is inside a plot `ph` high (it is cut at the sides already): what lies over or under it takes none of the run's time. */
export function seenOf(px: readonly Point[], ph: number): { from: number; to: number; length: number } {
  let length = 0, first = -1, last = 0;
  for (let i = 1; i < px.length; i++) {
    const a = px[i - 1]!, b = px[i]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]), down = b[1] - a[1];
    // Level or straight up and down: the part of it between the plot's top and bottom.
    const s0 = down === 0 ? (a[1] >= 0 && a[1] <= ph ? 0 : 1) : Math.min(1, Math.max(0, ((down > 0 ? 0 : ph) - a[1]) / down)), s1 = down === 0 ? 1 : Math.min(1, Math.max(0, ((down > 0 ? ph : 0) - a[1]) / down));
    if (l > 0 && s1 > s0) { if (first < 0) first = length + l * s0; last = length + l * s1; }
    length += l;
  }
  return first < 0 || !length ? { from: 0, to: 1, length: 0 } : { from: first / length, to: last / length, length: last - first };
}
/** A line ready to draw in a plot of `pw` by `ph`: its points in px from the circle's rim on, what stands at its end, and the shares of its length (`from` to `to`) it runs over. */
export interface LifeRun { px: Point[]; adds: number[]; cut: boolean; end: LifePath['end']; ms: number; from: number; to: number }
export function lifeRun(path: LifePath, at: Ringed, xOf: (t: number) => number, yOf: (p: number) => number, pw: number, ph: number): LifeRun {
  const px = path.points.map(p => [xOf(p.t), yOf(p.p)] as const);
  // Opened at the plot's right edge, or past it with its circle still reaching in: nothing of the line is in view, and the arrow beside the circle says it goes on.
  if (px[0]![0] > pw - 9) return { px: [[Math.min(at.x, pw - 9), at.y]], adds: [], cut: path.points.length > 1, end: path.end, ms: runMsOf(0), from: 0, to: 1 };
  // It ended before the view, and only the rim of its circle reaches in: nothing of it is there to draw.
  if (px[px.length - 1]![0] < 0) return { px: [], adds: [], cut: false, end: path.end, ms: runMsOf(0), from: 0, to: 1 };
  const { px: shown, cut, from } = clipPath(px, 0, pw - 9), entered = px[from]![0] < 0;
  // From the rim: the first stretch runs level, so the rim is crossed at its right, unless it is shorter than that. One opened before the view runs from the view's edge.
  if (shown[1] && !entered) shown[0] = [Math.min(at.x + at.r + 2, Math.max(at.x, shown[1][0])), shown[0]![1]];
  const seen = seenOf(shown, ph);
  return { px: shown, adds: path.adds.map(i => i - from).filter(i => i >= (entered ? 1 : 0) && i < shown.length), cut, end: path.end, ms: runMsOf(seen.length), from: seen.from, to: seen.to };
}

const WORD_H = 12;
/** Something round on the plot. */
export interface Round { x: number; y: number; r: number }
/**
 * Where the word by each add of a line stands (its middle), for those that have room for one `w` wide: over the dot or under it, in the middle or to either side,
 * the first of these that clears the line, the circle `at`, the trades' bubbles drawn (`bubbles`; past the one the add itself is), the plot's edges and the words before it. An
 * add with no room keeps its dot alone.
 */
export function addWords(px: readonly Point[], adds: readonly number[], at: Round, w: number, pw: number, ph: number, bubbles: readonly Round[] = []): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const i of adds) {
    const [x, y] = px[i]!, up = y <= (px[i - 1]?.[1] ?? y) ? -1 : 1, own = bubbles.reduce((r, b) => Math.hypot(b.x - x, b.y - y) <= b.r ? Math.max(r, b.r) : r, 0);
    const off = Math.max(13, own && own + WORD_H / 2 + 4), side = Math.max(w / 2 + 9, own && own + w / 2 + 6), level = own ? 0 : -11 * up;
    for (const [dx, dy] of [[0, off * up], [-w / 2 - 3, off * up], [side, level], [w / 2 + 3, off * up], [-side, level], [0, -off * up]] as const) {
      const wx = x + dx, wy = y + dy, x0 = wx - w / 2 - 2, y0 = wy - WORD_H / 2;
      if (x0 < 2 || x0 + w + 4 > pw - 2 || y0 < 2 || y0 + WORD_H > ph - 2) continue;
      const near = (b: Round): number => Math.hypot(Math.max(x0, Math.min(b.x, x0 + w + 4)) - b.x, Math.max(y0, Math.min(b.y, y0 + WORD_H)) - b.y);
      if (near(at) < at.r + 5 || bubbles.some(b => near(b) < b.r) || covered(px, x0, y0, w + 4, WORD_H, 1) > 0 || out.some(o => Math.abs(o.x - wx) < w + 8 && Math.abs(o.y - wy) < WORD_H + 2)) continue;
      out.push({ x: wx, y: wy });
      break;
    }
  }
  return out;
}

/** The circle ringed, and its line as far as `k` (0 to 1): the adds' dots and the mark at its end as the line reaches them. `added`: the word by an add, clear of the trades' `bubbles`. */
export function paintLifeRun(ctx: CanvasRenderingContext2D, at: Ringed, run: LifeRun, k: number, pw: number, ph: number, p: Palette, added: string, bubbles: readonly Round[] = []): void {
  const done = k >= 1, { px, reached } = traceOf(run.px, done ? 1 : run.from + (run.to - run.from) * k), ink = at.ink, last = run.px[run.px.length - 1];
  const stroke = (trace: () => void, width: number): void => {
    ctx.strokeStyle = p.bg; ctx.lineWidth = width + 3; ctx.globalAlpha = 0.85; trace();
    ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.globalAlpha = 1; trace();
  };
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
  // The line never runs over its own circle, whichever way it leaves it.
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.arc(at.x, at.y, at.r + 2, 0, Math.PI * 2); ctx.clip('evenodd');
  if (k > 0 && px.length > 1) stroke(() => { ctx.beginPath(); px.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke(); }, 2);
  ctx.restore();
  stroke(() => { ctx.beginPath(); ctx.arc(at.x, at.y, at.r + 2, 0, Math.PI * 2); ctx.stroke(); }, 2);
  // Each add: a dot on its step, and the word by it wherever there is room for it.
  const dots = run.adds.filter(i => k > 0 && i < reached && Math.hypot(run.px[i]![0] - at.x, run.px[i]![1] - at.y) >= at.r + 6); // one moments after it opened is inside the circle itself
  for (const i of dots) { ctx.beginPath(); ctx.arc(run.px[i]![0], run.px[i]![1], 3.5, 0, Math.PI * 2); ctx.strokeStyle = p.bg; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.85; ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.fill(); }
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (added) for (const { x, y } of addWords(run.px, dots, at, ctx.measureText(added).width, pw, ph, bubbles)) {
    ctx.strokeStyle = p.bg; ctx.lineWidth = 3.5; ctx.globalAlpha = 0.9; ctx.strokeText(added, x, y);
    ctx.globalAlpha = 1; ctx.fillStyle = p.text; ctx.fillText(added, x, y);
  }
  if (done && last) {
    const [x, y] = last;
    const arrow = (ax: number, ay: number, dx: number, dy: number): void => { ctx.fillStyle = ink; ctx.beginPath(); ctx.moveTo(ax + 8 * dx, ay + 8 * dy); ctx.lineTo(ax + 5 * dy, ay + 5 * dx); ctx.lineTo(ax - 5 * dy, ay - 5 * dx); ctx.closePath(); ctx.fill(); };
    if (run.cut) arrow(x, y, 1, 0); // it goes on past the view
    else if (y < 0 || y > ph) arrow(x, y < 0 ? 9 : ph - 9, 0, y < 0 ? -1 : 1); // its price there is out of view
    else if (run.end === 'closed') stroke(() => { ctx.beginPath(); ctx.moveTo(x - 4.5, y - 4.5); ctx.lineTo(x + 4.5, y + 4.5); ctx.moveTo(x + 4.5, y - 4.5); ctx.lineTo(x - 4.5, y + 4.5); ctx.stroke(); }, 2.6);
    else if (Math.hypot(x - at.x, y - at.y) > at.r + 4) { // opened moments ago, it still stands in its own circle
      ctx.beginPath(); ctx.arc(x, y, run.end === 'open' ? 4.5 : 3.5, 0, Math.PI * 2); ctx.fillStyle = p.bg; ctx.strokeStyle = p.bg; ctx.lineWidth = 5; ctx.globalAlpha = 0.85; ctx.stroke(); ctx.globalAlpha = 1; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  ctx.restore();
}

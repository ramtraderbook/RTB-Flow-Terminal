import { t, tn } from '../i18n.ts';
import { random } from '../draw/kit/stats.ts';
import { words } from './ahead-paint.ts';
import { FAR, LINES, pricesOn, reachIn, type Fan, type Line, type Prices } from './horizon-file.ts';

/**
 * A hundred example prices on their way through a range: the picture that says what a range is, in Horizon's pop-up (horizon-figure.ts) and in the
 * guide. They set out from today's price together and wander, and on every day so many of them are inside as the record has it, or, for whoever has
 * none, as the range aims at. Where each of them goes is made up, the same way every time; how many stay inside is not. tests/macro-horizon-dots.test.mts.
 */
const DOTS = 100, STEP = 5, STEPS = FAR / STEP;
/** How many of a hundred are inside the outer range and the inner one. */
export interface Inside { readonly wide: number; readonly narrow: number }
/** What the two aim at, by the lines they lie between: from the tenth of a hundred to the ninetieth, and from the twenty-fifth to the seventy-fifth. */
export const AIMS: Inside = { wide: 80, narrow: 50 };
/** A range made up, for whoever has none: as far up as down, and opening as chance does, with the root of the time. */
const REACH: Readonly<Record<Line, number>> = { p10: -1, p25: -0.53, p50: 0, p75: 0.53, p90: 1 };
export const EXAMPLE: Fan = { close: 100, lines: Object.fromEntries(LINES.map(k => [k, Array.from({ length: STEPS }, (_, i) => 100 * Math.exp(0.55 * REACH[k] * Math.sqrt((i + 1) / STEPS)))])) };

/** The hundred walks: how far from the middle each is on every fifth day. Together they lean to neither side. */
let walks: readonly Float64Array[] | null = null;
function walked(): readonly Float64Array[] {
  if (walks) return walks; const rnd = random(20261223), bell = (): number => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()), all = Array.from({ length: DOTS }, () => new Float64Array(STEPS + 1));
  for (let k = 1; k <= STEPS; k++) { let sum = 0; for (const w of all) sum += w[k] = w[k - 1]! + bell(); for (const w of all) w[k]! -= sum / DOTS; } return walks = all;
}
/** How far the farthest of them strays past the outer range's edge, in widths of what lies between that edge and the inner one's. */
const ASTRAY = 1.3;
/** Where each of them is on a day: 0 on the middle line, 1 at the inner range's edge, 2 at the outer's, more outside; under the middle the same with a minus. */
export function spotsOn(n: number, inside: Inside): number[] {
  const at = Math.min(FAR, Math.max(0.01, n)) / STEP, k = Math.min(STEPS - 1, Math.floor(at)), off = walked().map(w => w[k]! + (w[k + 1]! - w[k]!) * (at - k)), rank = off.map(Math.abs).sort((a, b) => a - b);
  // A range's edge lies between the last of those it is to hold and the first one out, and goes from the one to the other as their number does: nothing jumps.
  const edge = (many: number): number => { const m = Math.round(many), last = m ? rank[m - 1]! : 0, next = rank[m] ?? last * 1.2; return last + (next - last) * (many - m + 0.5); }, b = edge(inside.wide), a = Math.min(edge(inside.narrow), b * 0.98), rest = Math.max(rank[DOTS - 1]! - b, b - a);
  return off.map(v => { const d = Math.abs(v); return Math.sign(v) * (d <= a ? d / a : d <= b ? 1 + (d - a) / (b - a) : 2 + ASTRAY * ((d - b) / rest) ** 0.9); });
}
/** How many of them are inside a range. */
export const countIn = (spots: readonly number[], of: 'wide' | 'narrow'): number => spots.filter(q => Math.abs(q) <= (of === 'wide' ? 2 : 1)).length;
/** The price at such a place: a line's own at a whole number, evenly in its logarithm between two of them, and past the last in steps like the one before. */
export function priceAt(p: Prices, q: number): number {
  const a = Math.abs(q), near = Math.log((q < 0 ? p.p25! : p.p75!) / p.p50!), far = q < 0 ? p.p10 : p.p90, step = far ? Math.log(far / p.p50!) - near : near * 0.9; return p.p50! * Math.exp(a <= 1 ? near * a : near + step * (a - 1));
}
/** How far to the side each stands so that none lies on another, nearest to the day's own line. `size`: how wide one is; `most`: how far at the most. */
export function swarm(y: readonly number[], size: number, most: number): number[] {
  const out = y.map(() => 0), there: number[] = []; for (const i of y.map((_, i) => i).sort((a, b) => y[a]! - y[b]!)) {
    const free = (x: number): boolean => there.every(j => Math.hypot(x - out[j]!, y[i]! - y[j]!) >= size), side = there.length % 2 ? 1 : -1; for (let s = 0; s <= most; s += 0.5) { const x = free(s * side) ? s * side : free(-s * side) ? -s * side : null; if (x !== null) { out[i] = x; break; } } there.push(i);
  } return out;
}

// ---- drawn -----------------------------------------------------------------------------------------------------------------------------

export interface DotInk { readonly text: string; readonly muted: string; readonly bg: string; readonly dark: boolean }
const FONT = 'ui-sans-serif, system-ui, sans-serif';
/** How far from the left edge its words begin. */
const PAD = 8;
/** Where its parts are on a surface so wide and high: today, the last day, the foot of the plot, how large a dot is, and the height of a price. */
function laid(w: number, h: number, fan: Fan) {
  const r = Math.min(3.6, Math.max(2.3, h / 80)), x0 = PAD + 14, x1 = w - 9 * r, foot = h - 19, far = reachIn(fan), days = Array.from({ length: far / STEP + 1 }, (_, i) => i * STEP), all = days.map(d => pricesOn(fan, d)!), rim = fan.lines.p10 ? 2 : 1, most = 2 + ASTRAY, lo = Math.log(Math.min(...all.map(p => priceAt(p, -most)))), hi = Math.log(Math.max(...all.map(p => priceAt(p, most))));
  return { r, x0, x1, foot, far, days, all, rim, x: (d: number): number => x0 + (x1 - x0) * d / far, y: (p: number): number => foot - 4 - (Math.log(p) - lo) / (hi - lo) * (foot - 14) };
}
/** The whole months in so many days: 30 are one, 90 three, 182 six, 365 twelve, 547 eighteen and 730 twenty-four. */
export const monthsIn = (days: number): number => Math.floor((days + 1.3) / 30.4);
/** A day so far on, in words: by the day in the first month, then as people count so long a time. */
export const daysOn = (n: number): string => { const m = monthsIn(n); return m < 1 ? tn(n, '{n} day', '{n} days') : m === 6 ? t('Half a year') : m === 12 ? t('A year') : m === 24 ? t('2 years') : tn(m, '{n} month', '{n} months'); };
/** The day under a place on the picture. */
export const dayIn = (x: number, w: number, h: number, fan: Fan): number => { const { x0, x1, far } = laid(w, h, fan); return Math.round(Math.min(1, Math.max(0, (x - x0) / (x1 - x0))) * far); };
/** What a place on it is: the count, one of the two ranges, or what lies outside them; null before today and under the days. */
export function partIn(x: number, y: number, w: number, h: number, fan: Fan): 'count' | 'narrow' | 'wide' | 'out' | null {
  const { x0, x1, foot, far, y: high } = laid(w, h, fan); if (x < PAD + 107 && y < 46) return 'count'; if (x < x0 || x > w || y > foot) return null;
  const p = pricesOn(fan, Math.min(1, (x - x0) / (x1 - x0)) * far)!, on = (a: number, b: number): boolean => y >= high(a) && y <= high(b); return on(p.p75!, p.p25!) ? 'narrow' : p.p10 && on(p.p90!, p.p10) ? 'wide' : 'out';
}

/** The day it is at after a share of its way: to each day that was measured slowly at both ends, so that the eye can go to what is written of it. */
export function dayAt(u: number, stops: readonly number[], end = FAR): number {
  if (u >= 1) return end; const ends = [...stops.filter(d => d < end), end], long = ends.map((d, i) => 40 + d - (ends[i - 1] ?? 0)), all = long.reduce((a, b) => a + b, 0); let left = Math.max(0, u) * all, from = 0;
  for (let i = 0; i < ends.length; i++) { if (left <= long[i]!) { const q = left / long[i]!; return from + (ends[i]! - from) * q * q * (3 - 2 * q); } left -= long[i]!; from = ends[i]!; } return end;
}

/** The side steps that go with a range drawn so large, kept while nothing of it changes. */
const steps = new WeakMap<Fan, { readonly key: string; readonly dx: readonly number[] }>();
/**
 * The hundred on a day, in the range, with what lies inside it counted. `inside`: how many are to be on any day; `marks`: the days with a tick; `aim`: what the
 * range drawn aims at. Gives how many are inside.
 */
export function paintDots(g: CanvasRenderingContext2D, w: number, h: number, fan: Fan, n: number, inside: (n: number) => Inside, marks: readonly number[], aim: number, ink: DotInk): number {
  const { x0, x1, foot, r, far, days, all, rim, x, y } = laid(w, h, fan), run = (k: Line, back = false): [number, number][] => { const out = all.map((p, i): [number, number] => [x(days[i]!), y(p[k]!)]); return back ? out.reverse() : out; }, path = (...at: [number, number][]): void => { g.beginPath(); at.forEach(([a, b], i) => { if (i) g.lineTo(a, b); else g.moveTo(a, b); }); };
  const more = ink.dark ? 1.25 : 1; g.save(); g.lineJoin = 'round'; g.fillStyle = g.strokeStyle = ink.text;
  if (fan.lines.p10) { g.globalAlpha = 0.07 * more; path(...run('p90'), ...run('p10', true)); g.fill(); } g.globalAlpha = 0.1 * more; path(...run('p75'), ...run('p25', true)); g.fill();
  g.lineWidth = 1; for (const k of LINES) if (k !== 'p50' && fan.lines[k]) { g.globalAlpha = k === 'p10' || k === 'p90' || !fan.lines.p10 ? 0.4 : 0.18; path(...run(k)); g.stroke(); }
  g.globalAlpha = 0.7; g.lineWidth = 1.4; g.lineCap = 'round'; g.setLineDash([0.1, 4]); path(...run('p50')); g.stroke(); g.setLineDash([]); g.lineCap = 'butt';
  // The two ranges by name, where the last of the dots leave them free.
  g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = `10px ${FONT}`; const at = pricesOn(fan, far * 0.66)!, name = (text: string, a: number, b: number): void => { if (Math.abs(y(a) - y(b)) > 11) words(g, text, x(far * 0.66), (y(a) + y(b)) / 2, ink.muted, ink.bg); };
  if (at.p90) name(t('Outer range'), at.p75!, at.p90); name(t('Inner range'), at.p50!, at.p75!);
  // The days that were measured, along the foot.
  g.lineWidth = 1; g.strokeStyle = ink.muted; g.globalAlpha = 0.8; path([x0, foot + 0.5], [x1, foot + 0.5]); g.stroke(); for (const d of [0, ...marks]) { const q = Math.round(x(d)) + 0.5; path([q, foot], [q, foot + 4]); g.stroke(); }
  // The day they are on, over the ticks as the chart's own pointer has it; a tick's name gives way to it.
  const day = daysOn(Math.max(1, Math.round(n))), bold = `600 10px ${FONT}`; g.font = bold; const box = g.measureText(day).width + 8, on = Math.min(w - box, Math.max(0, x(n) - box / 2)); g.fillStyle = ink.muted; g.globalAlpha = 1; g.textAlign = 'left'; g.font = `10px ${FONT}`; let clear = 0;
  for (const d of [0, ...marks]) { const text = d ? daysOn(d) : t('Today'), wide = g.measureText(text).width, left = Math.min(w - wide - 1, Math.max(1, x(d) - wide / 2)); if (left < clear) continue; clear = left + wide + 8; if (n <= 0 || left > on + box + 3 || left + wide < on - 3) g.fillText(text, left, foot + 12); }
  if (n > 0) { g.fillStyle = ink.text; g.fillRect(on, foot + 4, box, 15); g.fillStyle = ink.bg; g.textAlign = 'center'; g.font = bold; g.fillText(day, on + box / 2, foot + 12); }
  const key = `${w}|${h}|${inside(far).wide}|${inside(far).narrow}`; let kept = steps.get(fan); if (kept?.key !== key) { const p = pricesOn(fan, far)!; steps.set(fan, kept = { key, dx: swarm(spotsOn(far, inside(far)).map(q => y(priceAt(p, q))), 2 * r + 0.6, 7.5 * r) }); }
  const { dx } = kept, spots = spotsOn(n, inside(n)), put = (d: number, from: readonly number[]): [number, number][] => { const p = pricesOn(fan, d)!, open = Math.sqrt(d / far); return from.map((q, i) => [x(d) + dx[i]! * open, y(priceAt(p, q))]); }, now = put(n, spots);
  // The last weeks of each one's way, faint.
  if (n > 0) { const back = Array.from({ length: 7 }, (_, i) => n - (i + 1) * 4).filter(d => d > 0), trail = back.map(d => put(d, spotsOn(d, inside(d)))); g.strokeStyle = ink.text; g.lineWidth = 0.8; g.globalAlpha = 0.16 * more; for (let i = 0; i < DOTS; i++) { path(now[i]!, ...trail.map(q => q[i]!)); g.stroke(); } }
  const out = (i: number): boolean => Math.abs(spots[i]!) > rim; g.globalAlpha = 1; for (const hollow of [true, false]) now.forEach(([a, b], i) => { if (out(i) !== hollow) return; g.beginPath(); g.arc(a, b, hollow ? r - 0.5 : r, 0, Math.PI * 2); g.fillStyle = hollow ? ink.bg : ink.text; g.fill(); g.lineWidth = hollow ? 1.1 : 0.7; g.strokeStyle = hollow ? ink.text : ink.bg; g.stroke(); });
  // How many are inside, on a scale of one hundred with a mark at what the range aims at.
  const many = spots.length - spots.filter((_, i) => out(i)).length; g.textAlign = 'left'; g.font = `600 12px ${FONT}`; words(g, t('{n} of 100 inside', { n: many }), PAD, 12, ink.text, ink.bg);
  g.fillStyle = ink.bg; g.fillRect(PAD, 23, 100, 7); g.globalAlpha = 0.14; g.fillStyle = ink.text; g.fillRect(PAD, 23, 100, 7); g.globalAlpha = 0.8; g.fillRect(PAD, 23, many, 7); g.globalAlpha = 1; g.fillRect(PAD - 0.75 + aim, 20, 1.5, 13);
  g.font = `10px ${FONT}`; g.textAlign = 'right'; words(g, t('aims for {n}', { n: Math.round(aim) }), PAD + 1 + aim, 40, ink.muted, ink.bg); g.restore(); return many;
}

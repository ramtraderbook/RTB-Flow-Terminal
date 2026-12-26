import { DAY } from '../../../macro/candles.ts';
import type { Turn } from '../../../macro/turns.ts';
import type { Anchor } from '../../model.ts';
import type { Pt } from '../../geometry.ts';
import type { Ctx, PriceAt } from '../context.ts';
import { anyRun, findAll, followed } from '../record.ts';
import { shareOf, type Figure, type Tool } from '../tool.ts';
import { shaped, tightest, twoAndTwo } from '../auto.ts';
import type { KitEnv } from '../hook.ts';
import { changeText, dayWords, figure, lasted, money, names, over, shareText, t, tc } from '../words.ts';

const HOLD = 90;
/** The card's rows on what followed the shape each time this coin made it before, beside what follows any run of as many turns. */
function past(c: Ctx, key: string, k: number, test: (q: readonly Turn[]) => boolean | null): Figure[] {
  const days = c.days; if (!days) return []; const end = c.day(Math.max(...c.a.map(q => q.t)));
  const [found, any, n] = c.memo(`past|${key}`, () => { const f = findAll(days, c.env.turns, k, test).filter(x => Math.abs(x.turns[k - 1]!.day - end) > 5); return [followed(days, f, HOLD), anyRun(days, c.env.turns, k, HOLD), f.length] as const; });
  if (found.of < 3) return [figure(t('Earlier shapes like this'), n ? String(n) : t('None'))];
  const a = found.went / found.of, b = any.went / Math.max(1, any.of), sure = 1.6 * Math.sqrt(b * (1 - b) / found.of);
  return [figure(t('Earlier shapes like this'), String(found.of)), figure(t('In its direction {n} days later', { n: HOLD }), t('{n} of {of}', { n: found.went, of: found.of })), figure(t('After any run of turns'), shareText(b), a > b + sure ? 'ok' : a < b - sure ? 'no' : 'near')];
}
/** The first close past a line after a day and the first day a price beyond it was reached; or the day it failed, by closing past `wrong` on the other side first. */
function broke(c: Ctx, line: PriceAt, from: number, down: boolean, target: number, wrong: number): { on: number; hit: number; failed: number } {
  const days = c.days; let on = -1, hit = -1; if (!days) return { on, hit, failed: -1 };
  for (let i = from + 1; i < days.n; i++) { if (on < 0) { const p = line(c.timeOf(i)); if (down ? days.c[i]! < p : days.c[i]! > p) on = i; else if (down ? days.c[i]! > wrong : days.c[i]! < wrong) return { on, hit, failed: i }; } if (on >= 0 && (down ? days.l[i]! <= target : days.h[i]! >= target)) { hit = i; break; } } return { on, hit, failed: -1 };
}
function ends(c: Ctx, line: PriceAt, from: number, down: boolean, target: number, wrong: number): Figure[] {
  const b = broke(c, line, from, down, target, wrong); if (b.failed >= 0) return [figure(t('Broke out'), t('No, it failed on {date}', { date: dayWords(c.timeOf(b.failed)) }), 'no'), figure(t('Why it failed'), down ? t('a close above {price}', { price: money(wrong) }) : t('a close below {price}', { price: money(wrong) }))];
  return [figure(t('Target'), `${money(target)}`), figure(t('Broke out'), b.on < 0 ? t('Not yet') : dayWords(c.timeOf(b.on)), b.on < 0 ? undefined : 'ok'), ...(b.on < 0 ? [] : [figure(t('Reached the target'), b.hit < 0 ? t('Not so far') : dayWords(c.timeOf(b.hit)), b.hit < 0 ? 'near' : 'ok')])];
}
const targetLine = (c: Ctx, p: number, from: number): void => { if (!(p > 0)) return; c.level(p, from, c.t1, { dash: [2, 4], w: 1.6 }); c.text({ x: Math.min(c.pr.w - 6, Math.max(6, c.pr.x(from) + 6)), y: c.pr.y(p) - 9 }, `${t('Target')} ${money(p)}`, { align: c.pr.x(from) > c.pr.w - 130 ? 'right' : 'left' }); };

// ---- five turns with a name ----------------------------------------------------------------------------------------------------------------

type Span = readonly [number, number];
/** The published shares of the harmonic patterns: B of XA, C of AB, D of BC, and D of XA; of XC (`xc`) for the last two. */
const HARMONICS: readonly { readonly id: string; readonly b: Span; readonly c: Span; readonly d: Span; readonly x: Span; readonly xc?: true }[] = [
  { id: 'Gartley', b: [0.58, 0.66], c: [0.382, 0.886], d: [1.13, 1.618], x: [0.746, 0.826] },
  { id: 'Bat', b: [0.382, 0.52], c: [0.382, 0.886], d: [1.618, 2.618], x: [0.846, 0.926] },
  { id: 'Butterfly', b: [0.746, 0.826], c: [0.382, 0.886], d: [1.618, 2.618], x: [1.23, 1.66] },
  { id: 'Crab', b: [0.382, 0.618], c: [0.382, 0.886], d: [2.24, 3.7], x: [1.56, 1.68] },
  { id: 'Deep crab', b: [0.846, 0.926], c: [0.382, 0.886], d: [2, 3.7], x: [1.56, 1.68] },
  { id: 'Cypher', b: [0.382, 0.618], c: [1.13, 1.414], d: [1.2, 2.2], x: [0.746, 0.826], xc: true },
  { id: 'Shark', b: [0.382, 0.7], c: [1.13, 1.618], d: [1.58, 2.28], x: [0.846, 1.17] },
];
const within = (v: number, [a, b]: Span, slack = 0.04): boolean => v >= a - slack && v <= b + slack;
/** The shares of five turns: B against XA, C against AB, D against BC, D against XA and against XC. */
export function sharesOf(v: readonly number[]): { b: number; c: number; d: number; x: number; xc: number } {
  const [x, a, b, c, d] = v as [number, number, number, number, number], of = (p: number, q: number, r: number): number => Math.abs((p - q) / (q - r)); return { b: of(b, a, x), c: of(c, b, a), d: of(d, c, b), x: Math.abs((d - a) / (a - x)), xc: Math.abs((d - c) / (c - x)) };
}
export function harmonic(v: readonly number[]): string | null {
  const s = sharesOf(v), [x, a, b, c, d] = v as [number, number, number, number, number], up = a > x; if (up !== b < a || up !== c > b || up !== d < c) return null;
  return HARMONICS.find(h => within(s.b, h.b) && within(s.c, h.c) && within(s.d, h.d, 0.06) && within(h.xc ? s.xc : s.x, h.x))?.id ?? null;
}
/** With four of the five placed: where the last would have to be for each name still open to it. */
export function openTo(v: readonly number[]): { id: string; from: number; to: number }[] {
  const [x, a, b, c] = v as [number, number, number, number], of = Math.abs((b - a) / (a - x)), oc = Math.abs((c - b) / (b - a)), up = a > x ? 1 : -1;
  return HARMONICS.filter(h => within(of, h.b) && within(oc, h.c)).map(h => { const base = h.xc ? c : a, size = Math.abs(h.xc ? c - x : a - x), one = base - up * size * h.x[0], two = base - up * size * h.x[1], d1 = c - up * Math.abs(c - b) * h.d[0], d2 = c - up * Math.abs(c - b) * h.d[1]; const lo = Math.max(Math.min(one, two), Math.min(d1, d2)), hi = Math.min(Math.max(one, two), Math.max(d1, d2)); return { id: h.id, from: lo, to: hi }; }).filter(z => z.to > z.from);
}

// ---- two lines closing in, or apart ---------------------------------------------------------------------------------------------------------

export type Closing = 'ascending' | 'descending' | 'symmetrical' | 'rising' | 'falling' | 'broadening' | 'up' | 'down' | 'range';
/** What a pair of lines is called by how much each climbs over its length and how its width changes, all as shares of the width it starts with. */
export function closing(top: number, foot: number): Closing {
  const width = 1 + top - foot, flat = (v: number): boolean => Math.abs(v) < 0.15; if (width > 1.25) return 'broadening';
  if (width < 0.8) return flat(top) && foot > 0 ? 'ascending' : flat(foot) && top < 0 ? 'descending' : top > 0 && foot > 0 ? 'rising' : top < 0 && foot < 0 ? 'falling' : 'symmetrical';
  return flat(top) && flat(foot) ? 'range' : top + foot > 0 ? 'up' : 'down';
}
const closingName = (k: Closing): string => ({ ascending: t('Ascending triangle'), descending: t('Descending triangle'), symmetrical: t('Symmetrical triangle'), rising: t('Rising wedge'), falling: t('Falling wedge'), broadening: t('Broadening shape'), up: t('Rising channel'), down: t('Falling channel'), range: t('Range') })[k];
function wedge(c: Ctx): { top: PriceAt; foot: PriceAt; t0: number; t1: number; kind: Closing; meet: number | null; width: number } | null {
  const [a, b, x, y] = c.a; if (!a || !b || !x || !y || a.t === b.t || x.t === y.t) return null; let top = c.through(a, b), foot = c.through(x, y); const t0 = Math.min(a.t, b.t, x.t, y.t), t1 = Math.max(a.t, b.t, x.t, y.t), mid = (t0 + t1) / 2; if (top(mid) < foot(mid)) [top, foot] = [foot, top];
  const w0 = c.f(top(t0)) - c.f(foot(t0)), w1 = c.f(top(t1)) - c.f(foot(t1)); if (!(w0 > 0) || !(w1 > 0)) return null;
  return { top, foot, t0, t1, width: w0, kind: closing((c.f(top(t1)) - c.f(top(t0))) / w0, (c.f(foot(t1)) - c.f(foot(t0))) / w0), meet: w1 < w0 ? t0 + (t1 - t0) * w0 / (w0 - w1) : null };
}

// ---- shapes read off the turns, for the count of earlier ones ------------------------------------------------------------------------------

const lg = Math.log;
export const isDouble = (q: readonly Turn[]): boolean | null => { const [a, v, b] = q as [Turn, Turn, Turn], h = Math.abs(lg((a.p + b.p) / 2 / v.p)); return Math.abs(lg(b.p / a.p)) < 0.12 * h && h > 0.1 ? a.side === 'low' : null; };
export const isShoulders = (q: readonly Turn[]): boolean | null => {
  const [l, n1, h, n2, r] = q as [Turn, Turn, Turn, Turn, Turn], s = h.side === 'high' ? 1 : -1, head = s * lg(h.p / Math.sqrt(n1.p * n2.p)), a = s * lg(l.p / Math.sqrt(n1.p * n2.p)), b = s * lg(r.p / Math.sqrt(n1.p * n2.p));
  return s * (h.p - l.p) > 0 && s * (h.p - r.p) > 0 && Math.abs(lg(n1.p / n2.p)) < 0.3 * head && a > 0.3 * head && b > 0.3 * head && Math.abs(a - b) < 0.35 * head ? s < 0 : null;
};
const equalLegs = (q: readonly Turn[]): boolean | null => { const [a, b, c, d] = q.map(x => lg(x.p)) as [number, number, number, number], one = b - a, two = d - c, back = Math.abs((c - b) / one); return back > 0.35 && back < 0.9 && two / one > 0.85 && two / one < 1.18 ? one < 0 : null; };
const isHarmonic = (q: readonly Turn[]): boolean | null => harmonic(q.map(x => lg(x.p))) ? q[4]!.side === 'low' : null;

/** A move, then a rest that gives back less than half of it, in less than twice its time, and stays under its end. */
const isFlag = (q: readonly Turn[]): boolean => { const [a, b, x, y] = q as [Turn, Turn, Turn, Turn], pole = lg(b.p / a.p), back = lg(b.p / x.p) / pole, again = lg(b.p / y.p) / pole; return back > 0.1 && back < 0.5 && again > -0.02 && again < back && y.day - b.day < 2 * (b.day - a.day); };
/** Two rims of like height with a bottom about half way between them. */
const isCup = (q: readonly Turn[]): boolean => { const [a, b, x] = q as [Turn, Turn, Turn], deep = lg(a.p / b.p), at = (b.day - a.day) / (x.day - a.day); return deep > 0.15 && Math.abs(lg(x.p / a.p)) < 0.15 * deep && at > 0.32 && at < 0.68; };
const isDrives = (q: readonly Turn[]): boolean => { const v = q.map(x => lg(x.p)), of = (i: number): number => Math.abs((v[i + 1]! - v[i]!) / (v[i]! - v[i - 1]!)); return within(of(1), [0.5, 0.8]) && within(of(3), [0.5, 0.8]) && within(of(2), [1.15, 1.8]) && within(of(4), [1.15, 1.8]); };
/** The latest two highs and two lows, one after the other, whose lines close in on each other; else the last ones there are. */
const converging = (env: KitEnv, t0: number, t1: number): Anchor[] | null => {
  const q = shaped([4, z => { const [a, b, x, y] = z.map(u => u.p) as [number, number, number, number], up = z[0]!.side === 'high', h = up ? [lg(a), lg(x)] : [lg(b), lg(y)], l = up ? [lg(b), lg(y)] : [lg(a), lg(x)], w0 = h[0]! - l[0]!, w1 = h[1]! - l[1]!; return w0 > 0.08 && w1 > 0.15 * w0 && w1 < 0.7 * w0; }])(env, t0, t1);
  if (!q || q.length < 4) return twoAndTwo(env, t0, t1); const [a, b, x, y] = q as [Anchor, Anchor, Anchor, Anchor]; return a.p > b.p ? [a, x, b, y] : [b, y, a, x];
};

/** An ellipse's quarter down from a rim to a bottom and up again: a cup, not a V. */
function bowl(c: Ctx, a: Anchor, b: Anchor, x: Anchor): Pt[] {
  const fa = c.f(a.p), fb = c.f(b.p), fx = c.f(x.p), dip = (w: number): number => 1 - Math.sqrt(Math.max(0, 1 - (1 - w) ** 2)), side = (p: Anchor, f: number, back: boolean): Pt[] => Array.from({ length: 21 }, (_, i) => { const w = back ? 1 - i / 20 : i / 20; return c.at(p.t + (b.t - p.t) * w, c.g(fb + (f - fb) * dip(w))); }); return [...side(a, fa, false), ...side(x, fx, true)];
}

export const PATTERNS: readonly Tool[] = [
  {
    id: 'xabcd', family: 'patterns', points: 5, look: { width: 2, color: 'purple' }, auto: shaped([5, q => isHarmonic(q) !== null]), steps: () => ['X', 'A', 'B', 'C', 'D'].map(x => x), glyph: '<path d="M3 18 7 5l5 9 4-7 5 12"/><path d="m3 18 9-4 9 5" stroke-dasharray="2 2"/>',
    name: () => t('Five-point pattern'), says: () => t('Names the pattern: Gartley, Bat, Butterfly, Crab, Cypher or Shark. After four points, it already marks where the fifth would complete each one. The card shows what happened after earlier ones.'),
    build(c) {
      const v = c.a.map(q => c.f(q.p)), q = c.q; if (q.length >= 3) c.fill([q[0]!, q[1]!, q[2]!], { alpha: 0.12 }); if (q.length >= 5) c.fill([q[2]!, q[3]!, q[4]!], { alpha: 0.12 }); c.line(q); names(c, ['X', 'A', 'B', 'C', 'D']);
      const join = (i: number, j: number, share: number): void => { c.line([q[i]!, q[j]!], { w: 1, dash: [3, 3], alpha: 0.7 }); over(c, q[i]!, q[j]!, shareOf(share), {}, 0); };
      if (q.length >= 3) join(0, 2, Math.abs((v[2]! - v[1]!) / (v[1]! - v[0]!))); if (q.length >= 4) join(1, 3, Math.abs((v[3]! - v[2]!) / (v[2]! - v[1]!)));
      if (q.length >= 5) { const s = sharesOf(v), name = harmonic(v); join(2, 4, s.d); join(0, 4, s.x); if (name) c.text({ x: q[2]!.x, y: Math.min(...q.map(p => p.y)) - 26 }, name, { align: 'center', size: 13, must: true }); }
      if (q.length === 4 || (c.draft && q.length === 5)) for (const z of openTo(v.slice(0, 4))) { const a = c.a[3]!, w = Math.max(20 * DAY, Math.abs(a.t - c.a[1]!.t)); c.between(() => c.g(z.from), () => c.g(z.to), a.t, a.t + w, { alpha: 0.2, soft: true }); c.text({ x: c.pr.x(a.t + w) + 4, y: c.pr.y(c.g((z.from + z.to) / 2)) }, z.id); }
    },
    figures(c) {
      if (c.n < 5) return []; const v = c.a.map(q => c.f(q.p)), s = sharesOf(v), name = harmonic(v);
      return [figure(t('Pattern'), name ?? t('No published pattern fits'), name ? 'ok' : 'near'), figure('B / XA', shareOf(s.b)), figure('C / AB', shareOf(s.c)), figure('D / BC', shareOf(s.d)), figure('D / XA', shareOf(s.x)), ...past(c, 'harmonic', 5, isHarmonic)];
    },
  },
  {
    id: 'abcd', family: 'patterns', points: 4, look: { width: 2, color: 'purple' }, auto: shaped([4, q => equalLegs(q) !== null]), steps: () => ['A', 'B', 'C', 'D'], glyph: '<path d="m4.5 5 5 11 5-7 5 10"/>',
    name: () => t('ABCD'), says: () => t('Two legs of the same size. After three points, it marks where the second would match the first in price and time.'),
    build(c) {
      const [a, b, x] = c.a, q = c.q; c.line(q); names(c, ['A', 'B', 'C', 'D']); if (!a || !b || !x) return; const d = { t: x.t + (b.t - a.t), p: c.g(c.f(x.p) + c.f(b.p) - c.f(a.p)) };
      if (q.length === 3 || c.draft) { const e = c.at(d.t, d.p); c.line([q[2]!, e], { w: 1, dash: [3, 3], soft: true }); c.dot(e, 4, { soft: true }, true); c.text({ x: e.x + 8, y: e.y }, `${money(d.p)} · ${dayWords(d.t)}`); }
      if (q.length === 4) { over(c, q[0]!, q[2]!, shareOf(Math.abs((c.f(x.p) - c.f(b.p)) / (c.f(b.p) - c.f(a.p)))), {}, 0); over(c, q[1]!, q[3]!, shareOf(Math.abs((c.f(c.a[3]!.p) - c.f(x.p)) / (c.f(b.p) - c.f(a.p)))), {}, 0); }
    },
    figures(c) { if (c.n < 4) return []; const [a, b, x, d] = c.a as [Anchor, Anchor, Anchor, Anchor], size = (c.f(d.p) - c.f(x.p)) / (c.f(b.p) - c.f(a.p)), time = (d.t - x.t) / (b.t - a.t); return [figure(t('Second leg against the first'), shareOf(size), Math.abs(size - 1) < 0.1 ? 'ok' : 'near'), figure(t('Its time against the first'), shareOf(time), Math.abs(time - 1) < 0.2 ? 'ok' : 'near'), ...past(c, 'equal', 4, equalLegs)]; },
  },
  {
    id: 'shoulders', family: 'patterns', points: 5, look: { width: 2, color: 'purple' }, auto: shaped([5, q => isShoulders(q) !== null]), steps: () => [t('The first shoulder'), t('The neck after it'), t('The head'), t('The neck again'), t('The second shoulder')], glyph: '<path d="m2 18.5 4-7 3 4 3-10 3 10 3-4 4 7"/><path d="M4 16h16" stroke-dasharray="2 2"/>',
    name: () => t('Head and shoulders'), says: () => t('Works either way up. Lamps check the shape. It also shows the neck’s break, the target and what happened after earlier ones in this coin.'),
    build(c) {
      const q = c.q; c.line(q); if (q.length < 4) return; const n1 = c.a[1]!, n2 = c.a[3]!; if (n1.t === n2.t) return; const neck = c.through(n1, n2), from = c.a[0]!.t, end = Math.max(c.a[c.n - 1]!.t, n2.t); c.curve(neck, from, end, { w: 1.6 }); c.curve(neck, end, c.t1, { w: 1, dash: [5, 4], alpha: 0.7 });
      c.fill([q[1]!, q[2]!, q[3]!], { alpha: 0.16 }); if (q.length === 5) { const s = shoulders(c); names(c, [t('Shoulder'), '', t('Head'), '', t('Shoulder')]); if (s) targetLine(c, s.target, c.a[4]!.t); }
    },
    figures(c) {
      const s = shoulders(c); if (!s) return []; return [figure(t('The head stands out'), s.head ? t('Yes') : t('No'), s.head ? 'ok' : 'no'), figure(t('The shoulders match'), s.even ? t('Yes') : t('Not quite'), s.even ? 'ok' : 'near'), ...ends(c, s.neck, c.day(c.a[4]!.t), s.down, s.target, c.a[2]!.p), ...past(c, 'shoulders', 5, isShoulders)];
    },
  },
  {
    id: 'double', family: 'patterns', points: [3, 5], look: { width: 2, color: 'purple' }, auto: shaped([3, q => isDouble(q) !== null]), steps: () => [t('The first top or bottom'), t('The turn between'), t('The second top or bottom'), t('Another turn between, for a triple'), t('The third top or bottom')], glyph: '<path d="M3 18.5 8 5.5l4 8 4-8 5 13"/><path d="M4 13.5h16" stroke-dasharray="2 2"/>',
    name: () => t('Double or triple top or bottom'), says: () => t('Price turns at the same level two or three times. Shows the line between, its break and target.'),
    build(c) { c.line(c.q); const d = double(c); if (!d) return; const from = c.a[0]!.t, end = c.a[c.n - 1]!.t; c.level(d.neck, from, end, { w: 1.6 }); c.level(d.neck, end, c.t1, { dash: [5, 4], alpha: 0.7 }); targetLine(c, d.target, end); },
    figures(c) { const d = double(c); if (!d) return []; return [figure(t('How far apart'), changeText(Math.exp(Math.abs(d.off)) - 1), Math.abs(d.off) < 0.12 * d.size ? 'ok' : 'near'), ...ends(c, () => d.neck, c.day(c.a[c.n - 1]!.t), d.down, d.target, (d.down ? Math.max : Math.min)(...c.a.filter((_, i) => i % 2 === 0).map(q => q.p))), ...past(c, 'double', 3, isDouble)]; },
  },
  {
    id: 'closing', family: 'patterns', points: 4, look: { width: 2, color: 'purple' }, auto: converging, steps: () => [t('The first high'), t('The second high'), t('The first low'), t('The second low')], glyph: '<path d="M3 4.5 21 10.5M3 19.5 21 12.5"/><path d="m4 17.5 3-11 4 10 3-8 3 5"/>',
    name: () => t('Triangle or wedge'), says: () => t('Names the shape from two highs and two lows, finds the day its sides meet and marks a break target equal to its starting width.'),
    build(c) {
      const w = wedge(c); if (!w) { c.line(c.q.slice(0, 2)); c.line(c.q.slice(2)); return; } const end = w.meet !== null ? Math.min(w.meet, w.t1 + (w.t1 - w.t0) * 1.5) : w.t1 + (w.t1 - w.t0) * 0.5; const starts = [Math.min(c.a[0]!.t, c.a[1]!.t), Math.min(c.a[2]!.t, c.a[3]!.t)] as const; c.between(w.top, w.foot, Math.max(...starts), w.t1, { alpha: 0.09 });
      for (const [i, p] of [w.top, w.foot].entries()) { c.curve(p, starts[i]!, w.t1); c.curve(p, w.t1, end, { w: 1, dash: [5, 4], alpha: 0.7 }); } if (w.meet !== null && w.meet <= end) c.dot(c.at(w.meet, w.top(w.meet)), 3.5, {}, true); const mid = (Math.max(...starts) + w.t1) / 2; c.text({ x: c.pr.x(mid), y: c.pr.y(w.top(mid)) - 14 }, closingName(w.kind), { align: 'center', must: true });
    },
    figures(c) {
      const w = wedge(c); if (!w) return []; const from = c.day(w.t1), days = c.days, out = [figure(t('Pattern'), closingName(w.kind))]; if (w.meet !== null) out.push(figure(t('The sides meet'), dayWords(w.meet)));
      if (days) { let on = -1, up = false; for (let i = from + 1; i < days.n && (w.meet === null || c.timeOf(i) < w.meet); i++) { if (days.c[i]! > w.top(c.timeOf(i))) { on = i; up = true; break; } if (days.c[i]! < w.foot(c.timeOf(i))) { on = i; break; } }
        out.push(figure(t('Broke out'), on < 0 ? t('Not yet') : `${dayWords(c.timeOf(on))} · ${up ? t('upwards') : t('downwards')}`)); if (on >= 0) { const p = c.g(c.f(days.c[on]!) + (up ? 1 : -1) * w.width); let hit = -1; for (let i = on; i < days.n; i++) if (up ? days.h[i]! >= p : days.l[i]! <= p) { hit = i; break; } out.push(figure(t('Target'), p > 0 ? money(p) : '–'), figure(t('Reached the target'), hit < 0 ? t('Not so far') : dayWords(c.timeOf(hit)), hit < 0 ? 'near' : 'ok')); } } return out;
    },
  },
  {
    id: 'pole', family: 'patterns', points: 4, look: { width: 2, color: 'purple' }, auto: shaped([4, isFlag]), steps: () => [t('Where the pole starts'), t('The end of the pole'), t('The flag’s first turn'), t('Its second turn')], glyph: '<path d="M5.5 20.5 9.5 3.5M9.5 3.5l9 4M8 9.5l9 4"/>',
    name: () => t('Flag'), says: () => t('A sharp move and a rest leaning the other way. Marks a target of the same size if the pattern holds.'),
    build(c) {
      const [a, b, x, y] = c.a, q = c.q; if (!a || !b) return; c.line([q[0]!, q[1]!], { w: 3 }); if (!x || !y || b.t === y.t) { c.line(q.slice(1)); return; } const top = c.through(b, y), foot = c.along(b, y, x), end = Math.max(x.t, y.t); c.curve(top, b.t, end); c.curve(foot, b.t, end); c.between(top, foot, b.t, end, { alpha: 0.14 }); targetLine(c, c.g(c.f(y.p) + c.f(b.p) - c.f(a.p)), end);
    },
    figures(c) { const [a, b, x, y] = c.a; if (!a || !b || !x || !y || b.t === y.t) return []; const back = Math.abs((c.f(x.p) - c.f(b.p)) / (c.f(b.p) - c.f(a.p))); return [figure(t('The rest gave back'), shareText(back), back < 0.5 ? 'ok' : 'near'), figure(t('The rest took'), `${lasted((Math.max(x.t, y.t) - b.t) / DAY)} · ${t('the pole took {time}', { time: lasted((b.t - a.t) / DAY) })}`), ...ends(c, c.through(b, y), c.day(Math.max(x.t, y.t)), b.p < a.p, c.g(c.f(y.p) + c.f(b.p) - c.f(a.p)), (b.p < a.p ? Math.max : Math.min)(c.mix(a.p, b.p, 0.5), x.p, y.p))]; },
  },
  {
    id: 'cup', family: 'patterns', points: [3, 4], look: { width: 2, color: 'purple' }, auto: shaped([4, q => isCup(q) && lg(q[2]!.p / q[3]!.p) / lg(q[2]!.p / q[1]!.p) < 0.5], [3, isCup]), steps: () => [t('The left rim'), t('The bottom'), t('The right rim'), t('The handle’s low, if there is one')], glyph: '<path d="M3 6c0 16 13 16 13 0 1 5 3 5 5 0"/>',
    name: () => t('Cup and handle'), says: () => t('A round bottom, either way up. Shows the rim and the target if price breaks it.'),
    build(c) { const [a, b, x, y] = c.a; if (!a || !b || !x) { c.line(c.q); return; } const pts = bowl(c, a, b, x); c.fill(pts, { alpha: 0.12 }); c.line(pts); if (y) c.line([c.q[2]!, c.q[3]!]); const rim = b.p < a.p ? Math.max(a.p, x.p) : Math.min(a.p, x.p), end = (y ?? x).t; c.level(rim, a.t, c.t1, { w: 1, dash: [5, 4] }); targetLine(c, c.g(2 * c.f(rim) - c.f(b.p)), end); },
    figures(c) { const [a, b, x, y] = c.a; if (!a || !b || !x) return []; const down = b.p > a.p, rim = down ? Math.min(a.p, x.p) : Math.max(a.p, x.p), left = (b.t - a.t) / (x.t - a.t), depth = Math.abs(lg(b.p / rim)); return [figure(tc('Depth', 'how deep a shape goes'), changeText(b.p / rim - 1)), figure(t('The bottom is in the middle'), shareText(left), Math.abs(left - 0.5) < 0.18 ? 'ok' : 'near'), ...(y ? [figure(t('The handle gave back'), shareText(Math.abs(lg(y.p / x.p)) / depth), Math.abs(lg(y.p / x.p)) < 0.5 * depth ? 'ok' : 'near')] : []), ...ends(c, () => rim, c.day((y ?? x).t), down, c.g(2 * c.f(rim) - c.f(b.p)), (down ? Math.max : Math.min)(c.mix(rim, b.p, 0.5), (y ?? x).p))]; },
  },
  {
    id: 'drives', family: 'patterns', points: 6, look: { width: 2, color: 'purple' }, auto: shaped([6, isDrives]), steps: () => [t('Where it starts'), t('The first drive'), t('The turn after it'), t('The second drive'), t('The turn after it'), t('The third drive')], glyph: '<path d="m2.5 21 4-9 3 5 4-9 3 5 5-10"/>',
    name: () => t('Three drives'), says: () => t('Three pushes of similar size and length, with the last often weaker.'),
    build(c) { c.line(c.q); names(c, ['', '1', 'A', '2', 'B', '3']); if (c.n >= 6) { c.line([c.q[1]!, c.q[3]!, c.q[5]!], { w: 1, dash: [3, 3], alpha: 0.7 }); } },
    figures(c) { if (c.n < 6) return []; const v = c.a.map(q => c.f(q.p)), of = (i: number, j: number): number => Math.abs((v[i + 1]! - v[i]!) / (v[j + 1]! - v[j]!)), like = (x: number, s: Span): Figure['lamp'] => within(x, s, 0.06) ? 'ok' : 'near'; return [figure(t('A took back'), shareOf(of(1, 0)), like(of(1, 0), [0.618, 0.786])), figure(t('2 against A'), shareOf(of(2, 1)), like(of(2, 1), [1.27, 1.618])), figure(t('B took back'), shareOf(of(3, 2)), like(of(3, 2), [0.618, 0.786])), figure(t('3 against B'), shareOf(of(4, 3)), like(of(4, 3), [1.27, 1.618]))]; },
  },
  {
    id: 'box', family: 'patterns', points: 2, look: { width: 1, color: 'purple' }, tested: 'price', auto: tightest, steps: () => [t('Where the range starts'), t('Where it ends')], glyph: '<path d="M3.5 7h16v10H3.5z"/><path d="m4.5 15 3-6 3 6 3-6 3 6"/><path d="M19.5 7h2M19.5 17h2" stroke-dasharray="1 1"/>',
    name: () => t('Range and its break'), says: () => t('Drag over a stretch. Shows its highest and lowest price, the day the market first closed outside and a target equal to the range’s height.'),
    build(c) { const b = box(c); if (!b) return; const { lo, hi, t0, t1, on, up } = b, end = on >= 0 ? c.timeOf(on) : c.t1; c.between(() => lo, () => hi, t0, t1, { alpha: 0.12 }); c.line([c.at(t0, lo), c.at(t0, hi)]); for (const p of [lo, hi]) { c.level(p, t0, t1); c.level(p, t1, end, { dash: [5, 4], alpha: 0.75 }); } if (on >= 0) { const q = c.at(c.timeOf(on), c.days!.c[on]!); c.dot(q, 4, { ink: up ? 'good' : 'bad' }); targetLine(c, up ? c.g(2 * c.f(hi) - c.f(lo)) : c.g(2 * c.f(lo) - c.f(hi)), c.timeOf(on)); } },
    figures(c) { const b = box(c); if (!b) return []; const target = b.up ? c.g(2 * c.f(b.hi) - c.f(b.lo)) : c.g(2 * c.f(b.lo) - c.f(b.hi)); let hit = -1; if (b.on >= 0) for (let i = b.on; i < c.days!.n; i++) if (b.up ? c.days!.h[i]! >= target : c.days!.l[i]! <= target) { hit = i; break; }
      return [figure(t('Range'), `${money(b.lo)} – ${money(b.hi)}`), figure(t('Width'), changeText(b.hi / b.lo - 1)), figure(t('Broke out'), b.on < 0 ? t('Not yet') : `${dayWords(c.timeOf(b.on))} · ${b.up ? t('upwards') : t('downwards')}`), ...(b.on < 0 ? [] : [figure(t('Reached the target'), target > 0 && hit >= 0 ? dayWords(c.timeOf(hit)) : t('Not so far'), hit >= 0 ? 'ok' : 'near')])]; },
  },
];
function shoulders(c: Ctx): { neck: PriceAt; target: number; down: boolean; head: boolean; even: boolean } | null {
  if (c.n < 5) return null; const [l, n1, h, n2, r] = c.a as [Anchor, Anchor, Anchor, Anchor, Anchor]; if (n1.t === n2.t) return null; const neck = c.through(n1, n2), down = h.p > neck(h.t), size = c.f(h.p) - c.f(neck(h.t)), a = c.f(l.p) - c.f(neck(l.t)), b = c.f(r.p) - c.f(neck(r.t));
  return { neck, down, target: c.g(c.f(neck(r.t)) - size), head: Math.abs(size) > Math.abs(a) * 1.05 && Math.abs(size) > Math.abs(b) * 1.05, even: Math.abs(a - b) < 0.35 * Math.abs(size) };
}
function double(c: Ctx): { neck: number; target: number; down: boolean; off: number; size: number } | null {
  if (c.n < 3) return null; const ends = c.a.filter((_, i) => i % 2 === 0), mids = c.a.filter((_, i) => i % 2 === 1), down = ends[0]!.p > mids[0]!.p, neck = down ? Math.min(...mids.map(q => q.p)) : Math.max(...mids.map(q => q.p)), mean = ends.reduce((s, q) => s + c.f(q.p), 0) / ends.length; return { neck, down, target: c.g(2 * c.f(neck) - mean), off: Math.max(...ends.map(q => lg(q.p))) - Math.min(...ends.map(q => lg(q.p))), size: Math.abs(lg(c.g(mean) / neck)) };
}
function box(c: Ctx): { lo: number; hi: number; t0: number; t1: number; on: number; up: boolean } | null {
  const days = c.days; if (!days || c.n < 2) return null; const a = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), b = c.day(Math.max(c.a[0]!.t, c.a[1]!.t));
  return c.memo('box', () => { let lo = Infinity, hi = 0; for (let i = a; i <= b; i++) { lo = Math.min(lo, days.l[i]!); hi = Math.max(hi, days.h[i]!); } let on = -1; for (let i = b + 1; i < days.n; i++) if (days.c[i]! > hi || days.c[i]! < lo) { on = i; break; } return { lo, hi, t0: c.timeOf(a), t1: c.timeOf(b), on, up: on >= 0 && days.c[on]! > hi }; });
}

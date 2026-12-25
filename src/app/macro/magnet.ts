import { t, tc, tn } from '../i18n.ts';
import type { HandleAxis, Projection, Pt, Segment } from '../draw/geometry.ts';
import { MAGNET_PX, RELEASE, wallRows, type MagnetMode, type SnapField, type SnapTarget } from '../draw/magnet.ts';
import type { Anchor } from '../draw/model.ts';
import { DAY, type Days } from './candles.ts';
import type { CostMap } from './data.ts';
import { coinsText, dayWords, macroPrice } from './dates.ts';
import { HALVINGS } from './fold.ts';
import { pullOf, type Turn } from './turns.ts';

/**
 * The Macro chart's magnet. A point goes to a high or low that matters, and to its own day even where a candle is a month long; the larger a turn
 * stands on the screen, the further it pulls, so the top one means wins over the ripples beside it. It also knows where many coins last moved, the
 * lines drawn over the price, the points and crossings of one's own drawings, and, once a line has its first point, the directions in which it runs
 * through a third turn. Every catch says what it is. Pure; tests/macro-magnet.test.mts.
 */
export interface Catches { turns: boolean; cost: boolean; lines: boolean; drawings: boolean; third: boolean }
export const CATCHES: Readonly<Catches> = { turns: true, cost: true, lines: true, drawings: true, third: true };

/**
 * A catch: `title` is what it is, `more` a second line about it, `rings` the turns a line through them would touch, `day` the day it stood on where
 * it is a price of one. `reach`: how near the pointer has to be (px). Its `label` is empty: the chart writes these itself (draw-over.ts).
 */
export interface MacroTarget extends SnapTarget { readonly key: string; readonly reach: number; readonly label: ''; readonly title: string; readonly more: string; readonly rings: readonly Anchor[]; readonly day: number | null }

/** What there is to catch, as the chart shows it now. */
export interface Scene {
  readonly days: Days; readonly turns: readonly Turn[]; readonly pr: Projection;
  /** The first and last day of the candle a moment falls in. */
  bar(t: number): { a: number; b: number } | null;
  readonly cost: CostMap | null;
  /** The lines over the price and the drawings, each with the strokes it has near a place on the plot and the points it is drawn through. */
  marks(q: Pt, room: number): readonly { name: string; own: boolean; strokes: readonly Segment[]; points: readonly Anchor[] }[];
  /** The point a straight line being drawn or turned starts from. */
  readonly from: Anchor | null;
  /** A price level is being placed: whole numbers count then. */
  readonly level: boolean;
  readonly halvings: boolean;
}

const noon = (days: Days, day: number): number => days.from + (day + 0.5) * DAY;
/** How long a turn stood: days until the price went past it, or has stood so far (`still`). */
export function stoodFor(days: Days, day: number, side: Turn['side']): { days: number; still: boolean } {
  const p = side === 'high' ? days.h[day]! : days.l[day]!; for (let i = day + 1; i < days.n; i++) if (side === 'high' ? days.h[i]! > p : days.l[i]! < p) return { days: i - day, still: false }; return { days: days.n - 1 - day, still: true };
}
/** How tall a turn stands on the plot (px), and how far it pulls from there, in shares of the mode's own reach. */
export const tallOf = (pr: Projection, q: Turn): number => Math.abs(pr.y(q.p) - pr.y(q.side === 'high' ? q.p * Math.exp(-q.size) : q.p * Math.exp(q.size)));
const LEAST_TALL = 7, TALL = 150;
export const pullAt = (pr: Projection, q: Turn): number => pullOf(tallOf(pr, q) / TALL * Math.LN2);
/** The turns that stand out in view, the tallest first. */
export function standing(s: Pick<Scene, 'days' | 'turns' | 'pr'>, most = 160): { q: Turn; x: number; y: number; tall: number }[] {
  const out: { q: Turn; x: number; y: number; tall: number }[] = [];
  for (const q of s.turns) { const x = s.pr.x(noon(s.days, q.day)); if (x < -4 || x > s.pr.w + 4) continue; const y = s.pr.y(q.p); if (y < -40 || y > s.pr.h + 40) continue; const tall = tallOf(s.pr, q); if (tall >= LEAST_TALL) out.push({ q, x, y, tall }); }
  return out.sort((a, b) => b.tall - a.tall).slice(0, most);
}
const ROUND = [1, 2, 5];

/** What catches a point at `q`; `held` is what holds it already. */
export function catchOn(q: Pt, mode: Exclude<MagnetMode, 'off'>, touch: boolean, axis: HandleAxis, held: SnapTarget | null, s: Scene, on: Catches): MacroTarget | null {
  const { days, pr } = s; if (!days.n) return null;
  const base = MAGNET_PX[mode][touch ? 'touch' : 'mouse'], now = pr.t(q.x), heldKey = (held as MacroTarget | null)?.key ?? ''; let best: { make: () => MacroTarget } | null = null, score = Infinity;
  /** `bias`: what a catch has to be nearer by than one that is a place of its own. */
  const offer = (key: string, reach: number, d: number, bias: number, make: () => Omit<MacroTarget, 'key' | 'reach'>): void => {
    const own = key === heldKey, at = d / reach; if (at > (own ? RELEASE : 1)) return; const v = (own ? at * 0.55 : at) + bias; if (v < score - 1e-9) { score = v; best = { make: () => ({ key, reach, ...make() }) }; }
  };
  const target = (field: SnapField, at: number, p: number, title: string, more = '', rings: readonly Anchor[] = [], day: number | null = null): Omit<MacroTarget, 'key' | 'reach'> => ({ field, t: at, p, x: pr.x(at), y: pr.y(p), label: '', title, more, rings, day });
  const turnWords = (day: number, side: Turn['side'], p: number, large: boolean): Omit<MacroTarget, 'key' | 'reach'> => {
    const when = dayWords(noon(days, day)), stood = stoodFor(days, day, side), long = large || stood.days >= 20;
    return target(large ? 'turn' : side, noon(days, day), p, `${side === 'high' ? t('High') : t('Low')} ${macroPrice(p)}`, long ? `${when} · ${stood.still ? tn(stood.days, 'has stood for {n} day', 'has stood for {n} days') : tn(stood.days, 'stood for {n} day', 'stood for {n} days')}` : when, [], day);
  };
  const seen = on.turns || (on.third && s.from) ? standing(s) : [];

  if (axis === 't') {
    if (on.turns) for (const { q: turn, x } of seen) offer(`turn|${turn.day}|${turn.side}`, base * pullAt(pr, turn) * 0.8, Math.abs(x - q.x), Math.min(0.3, Math.abs(pr.y(turn.p) - q.y) / 1200), () => turnWords(turn.day, turn.side, turn.p, true));
    if (s.halvings) for (const at of HALVINGS) offer(`halving|${at}`, base * 1.2, Math.abs(pr.x(at) - q.x), 0.05, () => ({ ...target('line', at, pr.p(q.y), t('Halving'), dayWords(at)), y: q.y }));
    return best ? (best as { make: () => MacroTarget }).make() : null;
  }

  if (on.turns) for (const { q: turn, x, y } of seen) offer(`turn|${turn.day}|${turn.side}`, base * pullAt(pr, turn), Math.hypot(x - q.x, y - q.y), 0, () => turnWords(turn.day, turn.side, turn.p, true));
  // The candle under the pointer: its open, high, low and close, each on its own day.
  const bar = s.bar(now);
  if (bar) {
    let hi = bar.a, lo = bar.a; for (let i = bar.a; i <= bar.b; i++) { if (days.h[i]! > days.h[hi]!) hi = i; if (days.l[i]! < days.l[lo]!) lo = i; }
    const reach = base * 0.85, near = (p: number): number => Math.abs(pr.y(p) - q.y);
    const great = (day: number, side: Turn['side']): boolean => seen.some(v => v.q.day === day && v.q.side === side);
    // A candle's high that is a turn is that turn, wherever over the candle the pointer is.
    offer(`turn|${hi}|high`, reach, near(days.h[hi]!), 0.12, () => turnWords(hi, 'high', days.h[hi]!, great(hi, 'high'))); offer(`turn|${lo}|low`, reach, near(days.l[lo]!), 0.12, () => turnWords(lo, 'low', days.l[lo]!, great(lo, 'low')));
    offer(`open|${bar.a}`, reach * 0.8, near(days.o[bar.a]!), 0.3, () => target('open', noon(days, bar.a), days.o[bar.a]!, `${t('Open')} ${macroPrice(days.o[bar.a]!)}`, dayWords(noon(days, bar.a)), [], bar.a)); offer(`close|${bar.b}`, reach * 0.8, near(days.c[bar.b]!), 0.25, () => target('close', noon(days, bar.b), days.c[bar.b]!, `${tc('Close', 'the last price of a candle')} ${macroPrice(days.c[bar.b]!)}`, dayWords(noon(days, bar.b)), [], bar.b));
  }
  if (on.cost && s.cost) {
    // Never the coins' places on a day after the last one shown.
    const { cost } = s, col = cost.columnAt(Math.min(now, days.from + days.n * DAY));
    if (col >= 0) {
      const r0 = Math.max(0, cost.row(Math.max(1e-9, pr.p(pr.h)))), r1 = Math.min(cost.rows - 1, cost.row(pr.p(0))); if (r1 > r0) {
        const rows = new Float64Array(r1 - r0 + 1); let all = 0; for (let r = 0; r < cost.rows; r++) { const n = cost.coins(col, r); all += n; if (r >= r0 && r <= r1) rows[r - r0] = n; }
        for (const w of wallRows(rows, i => cost.price(r0 + i))) if (w.usd > all * 0.004) offer(`cost|${cost.row(w.p)}`, base * (0.7 + Math.min(0.9, w.usd / all / 0.03)), Math.abs(pr.y(w.p) - q.y), 0.15, () => target('cost', now, w.p, t('{n} coins at {price}', { n: coinsText(w.usd), price: macroPrice(w.p) }), t('last moved there')));
      }
    }
  }
  const room = base * 2 + 12, marks = on.lines || on.drawings ? s.marks(q, room).filter(m => m.own ? on.drawings : on.lines) : [], met: { name: string; s: Segment }[] = [];
  for (const m of marks) {
    if (m.own) m.points.forEach((p, i) => offer(`point|${m.name}|${i}|${p.t}`, base * 1.2, Math.hypot(pr.x(p.t) - q.x, pr.y(p.p) - q.y), 0.02, () => target('line', p.t, p.p, macroPrice(p.p), t('A point of {name}', { name: m.name }))));
    for (const g of m.strokes) {
      if (Math.max(g.a.x, g.b.x) < q.x - room || Math.min(g.a.x, g.b.x) > q.x + room || Math.max(g.a.y, g.b.y) < q.y - room || Math.min(g.a.y, g.b.y) > q.y + room) continue; met.push({ name: m.name, s: g });
      if (Math.min(g.a.x, g.b.x) <= q.x && q.x <= Math.max(g.a.x, g.b.x) && g.a.x !== g.b.x) { const y = g.a.y + (g.b.y - g.a.y) * (q.x - g.a.x) / (g.b.x - g.a.x); offer(`on|${m.name}`, base * 0.8, Math.abs(y - q.y), 0.3, () => target('line', now, pr.p(y), macroPrice(pr.p(y)), t('On {name}', { name: m.name }))); }
    }
  }
  if (met.length < 60) for (let i = 0; i < met.length; i++) for (let j = i + 1; j < met.length; j++) {
    if (met[i]!.name === met[j]!.name) continue; const at = crossing(met[i]!.s, met[j]!.s); if (at) offer(`cross|${met[i]!.name}|${met[j]!.name}|${Math.round(pr.t(at.x) / DAY)}`, base * 1.3, Math.hypot(at.x - q.x, at.y - q.y), -0.05, () => target('line', pr.t(at.x), pr.p(at.y), macroPrice(pr.p(at.y)), t('{a} meets {b}', { a: met[i]!.name, b: met[j]!.name })));
  }
  if (on.third && s.from) through(q, s.from, seen, s, base, offer, target);
  if (s.level) { const lo = pr.p(Math.min(pr.h, q.y + base)), hi = pr.p(Math.max(0, q.y - base)); if (lo > 0) for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const k of ROUND) { const p = k * 10 ** e; if (p >= lo && p <= hi) offer(`round|${p}`, base * (k === 1 ? 0.8 : 0.5), Math.abs(pr.y(p) - q.y), 0.2, () => target('line', now, p, macroPrice(p), t('A whole number'))); } }
  return best ? (best as { make: () => MacroTarget }).make() : null;
}

/** Where two strokes cross, or null. */
function crossing(p: Segment, q: Segment): Pt | null {
  const ax = p.b.x - p.a.x, ay = p.b.y - p.a.y, bx = q.b.x - q.a.x, by = q.b.y - q.a.y, det = ax * by - ay * bx; if (Math.abs(det) < 1e-9) return null;
  const u = ((q.a.x - p.a.x) * by - (q.a.y - p.a.y) * bx) / det, v = ((q.a.x - p.a.x) * ay - (q.a.y - p.a.y) * ax) / det; return u < 0 || u > 1 || v < 0 || v > 1 ? null : { x: p.a.x + u * ax, y: p.a.y + u * ay };
}

/**
 * The directions a line from `from` can take through a turn of the same side: the pointer near one of them is brought onto it. One that runs along
 * several turns pulls further, and they are ringed.
 */
function through(q: Pt, from: Anchor, seen: readonly { q: Turn; x: number; y: number; tall: number }[], s: Scene, base: number, offer: (key: string, reach: number, d: number, bias: number, make: () => Omit<MacroTarget, 'key' | 'reach'>) => void, target: (field: SnapField, at: number, p: number, title: string, more?: string, rings?: readonly Anchor[]) => Omit<MacroTarget, 'key' | 'reach'>): void {
  const { pr, days } = s, x0 = pr.x(from.t), y0 = pr.y(from.p); if (Math.abs(q.x - x0) < 24) return;
  // The side the first point stands on: a line begun at a low runs along lows. Begun at neither, along either.
  const start = seen.find(v => Math.abs(v.x - x0) < 1.5 && Math.abs(v.y - y0) < 1.5)?.q.side, able = seen.filter(v => (!start || v.q.side === start) && Math.abs(v.x - x0) > 6 && v.x > x0 === q.x > x0).slice(0, 90);
  const slope = (q.y - y0) / (q.x - x0), long = Math.hypot(1, slope);
  for (const v of able) {
    const k = (v.y - y0) / (v.x - x0), y = y0 + k * (q.x - x0), d = Math.abs(y - q.y) / long; if (d > base * 2) continue;
    const side = v.q.side, on = able.filter(w => w.q.side === side && Math.abs(y0 + k * (w.x - x0) - w.y) <= 2.2), n = on.length;
    // A line that would touch one turn right under the pointer is that turn's own catch.
    if (n === 1 && Math.hypot(v.x - q.x, v.y - q.y) < base * 1.5) continue;
    const least = on.reduce((m, w) => Math.min(m, w.q.day), Infinity);
    offer(`third|${least}|${side}|${n}`, base * (0.55 + 0.25 * Math.min(4, n)), d, 0.34 - 0.06 * Math.min(4, n), () => target('line', pr.t(q.x), pr.p(y), macroPrice(pr.p(y)), n === 1 ? (side === 'high' ? t('Through the high of {day}', { day: dayWords(noon(days, v.q.day)) }) : t('Through the low of {day}', { day: dayWords(noon(days, v.q.day)) })) : side === 'high' ? tn(n, 'Through {n} more high', 'Through {n} more highs') : tn(n, 'Through {n} more low', 'Through {n} more lows'), on.map(w => ({ t: noon(days, w.q.day), p: w.q.p }))));
  }
}

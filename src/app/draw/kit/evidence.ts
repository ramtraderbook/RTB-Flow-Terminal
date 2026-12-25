import { DAY, type Days } from '../../macro/candles.ts';
import type { Turn } from '../../macro/turns.ts';
import type { Projection, Pt } from '../geometry.ts';
import type { Drawing } from '../model.ts';
import type { KitEnv } from './hook.ts';
import type { Shape } from './shapes.ts';
import { nearOf, random } from './stats.ts';

/**
 * Hits against luck, for any drawing that marks prices or days. Only what came after the drawing's last point counts: the turns before it are the
 * ones it was drawn through. Beside the count stands what the same lines catch when they are moved up or down (or, for days, sideways) to other
 * places the market went to in that time; a line is worth something when it caught more than nine in ten of its own copies elsewhere. Pure;
 * tests/kit-evidence.test.mts.
 */
export interface Evidence {
  readonly kind: 'price' | 'time';
  /** The turns it met since, and on what day. For days: the turns that fell on one of its days. */
  readonly hits: readonly Turn[];
  /** For days: how many of its days have come since, and how many had a turn. */
  readonly of: number; readonly at: number;
  readonly luck: number; readonly low: number; readonly high: number;
  /** The first day that counts, and how many turns there were since. */
  readonly from: number; readonly turns: number;
}

/** The whole history as one plot: a day is `PER` pixels wide and prices go up in growth, so what a tool draws there can be read off for any day. */
const PER = 4, TALL = 4000;
export function whole(days: Days): Projection & { readonly lo: number; readonly hi: number } {
  let lo = Infinity, hi = 0; for (let i = 0; i < days.n; i++) { lo = Math.min(lo, days.l[i]!); hi = Math.max(hi, days.h[i]!); } const a = Math.log(lo) - 0.2, b = Math.log(hi) + 0.2;
  return { w: days.n * PER, h: TALL, lo: a, hi: b, x: t => (t - days.from) / DAY * PER, t: x => days.from + x / PER * DAY, y: p => (b - Math.log(p)) / (b - a) * TALL, p: y => Math.exp(b - y / TALL * (b - a)) };
}

/** A line's height at `x`, or NaN where it does not run; a line that turns back on itself (a ring) has two, and the nearer to `y` counts. */
function heightAt(pts: readonly Pt[], x: number, y: number): number {
  let best = NaN; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1]!, b = pts[i]!; if (!(Math.min(a.x, b.x) <= x && x <= Math.max(a.x, b.x)) || a.x === b.x) continue; const v = a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x); if (!(Math.abs(v - y) >= Math.abs(best - y))) best = v; } return best;
}

export const LEAST = 0.1;
export function evidenceOf(d: Drawing, env: KitEnv, kind: 'price' | 'time', build: (pr: Projection) => readonly Shape[], tries = 240): Evidence | null {
  const days = env.days; if (!days || days.n < 30) return null; const pr = whole(days), last = Math.floor((Math.max(...d.points.map(q => q.t)) - days.from) / DAY), from = Math.max(0, last + 4), turns = env.turns.filter(q => q.day >= from && q.day < days.n && q.size >= LEAST);
  const lines = build(pr).filter((s): s is Extract<Shape, { k: 'line' }> => s.k === 'line' && s.look.mark === kind); if (from >= days.n - 5 || !lines.some(l => l.pts.some(q => q.x > from * PER))) return null; const rnd = random(20261222 + d.points.length), scores: number[] = []; let hits: Turn[] = [], at = 0, of = 0;
  if (kind === 'price') {
    const near = nearOf(days) / (pr.hi - pr.lo) * TALL; let lo = Infinity, hi = -Infinity; for (let i = from; i < days.n; i++) { lo = Math.min(lo, pr.y(days.h[i]!)); hi = Math.max(hi, pr.y(days.l[i]!)); }
    const spots = turns.map(q => ({ q, x: (q.day + 0.5) * PER, y: pr.y(q.p) })), run = lines.map(l => spots.map(s => heightAt(l.pts, s.x, s.y))), met = (shift: number): number => { let n = 0; for (let i = 0; i < spots.length; i++) if (run.some(h => Math.abs(h[i]! + shift - spots[i]!.y) <= near)) n++; return n; };
    hits = spots.filter((s, i) => run.some(h => Math.abs(h[i]! - s.y) <= near)).map(s => s.q); at = hits.length; of = turns.length; const room = Math.max(near * 6, hi - lo);
    // A line that meets the same turns in its neighbourhood is not another line: copies closer than two reaches are left out.
    for (let i = 0; i < tries; i++) { const shift = (rnd() - 0.5) * room; if (Math.abs(shift) < near * 2) continue; scores.push(met(shift)); }
  } else {
    const x = [...new Set(lines.map(l => Math.round(l.pts[0]!.x / PER)))].filter(v => v >= from && v < days.n).sort((a, b) => a - b); of = x.length; if (!of) return null; const gaps = x.slice(1).map((v, i) => v - x[i]!).sort((a, b) => a - b), gap = gaps.length ? gaps[gaps.length >> 1]! : days.n - from, near = Math.max(2, Math.min(30, gap * 0.04));
    const big = turns.filter(q => q.size >= Math.min(0.5, LEAST * Math.max(1, Math.sqrt(gap / 40)))), met = (shift: number): number => x.filter(v => big.some(q => Math.abs(q.day - v - shift) <= near)).length; at = met(0); hits = big.filter(q => x.some(v => Math.abs(q.day - v) <= near)); for (let i = 0; i < tries; i++) { const shift = (rnd() - 0.5) * gap; if (Math.abs(shift) < near * 2) continue; scores.push(met(shift)); }
  }
  if (scores.length < 20) return null; scores.sort((a, b) => a - b); return { kind, hits, at, of, luck: scores.reduce((a, b) => a + b, 0) / scores.length, low: scores[Math.floor(0.05 * scores.length)]!, high: scores[Math.min(scores.length - 1, Math.floor(0.95 * scores.length))]!, from, turns: turns.length };
}

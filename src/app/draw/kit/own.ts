import { DAY, dayAt, type Days } from '../../macro/candles.ts';
import type { CostMap } from '../../macro/data.ts';
import { strokesOf, type Projection } from '../geometry.ts';
import { positionFigures, type Anchor, type Drawing } from '../model.ts';
import { toolOf, type Entry } from './all.ts';
import { inView, lastTurns, placeFor, twoAndTwo } from './auto.ts';
import { figuresOf, shapesOf } from './book.ts';
import { evidenceOf, type Evidence } from './evidence.ts';
import type { KitEnv } from './hook.ts';
import { least, type Figure } from './tool.ts';
import { changeText, coins, dayWords, figure, lasted, money, shareText, t, tn, yearlyText } from './words.ts';

/**
 * Every drawing in the toolbox's terms, the page's own kinds (a level, a trend line, a box …) beside the tools: a place on the chart to start from,
 * the figures its card shows, and the count of hits against luck. Pure; tests/kit-own.test.mts.
 */

/** How far a line through two points is from the last close when it runs on that far, as a growth. */
function offBy(days: Days, a: Anchor, b: Anchor): number { const end = days.from + (days.n - 0.5) * DAY, k = Math.log(b.p / a.p) / (b.t - a.t); return Math.abs(Math.log(a.p) + k * (end - a.t) - Math.log(days.c[days.n - 1]!)); }

/** Points for any tool, on what stands out in view; null where there is nothing to put it on, or it is one only a hand can place. */
export function pointsFor(e: Entry, env: KitEnv, t0: number, t1: number): Anchor[] | null {
  const d = env.days; if (e.tool) return placeFor(e.tool, env, t0, t1); if (!d) return null;
  if (e.kind === 'level' || e.kind === 'vline') return placeFor({ auto: 'point', points: 1 }, env, t0, t1);
  const pairs = twoAndTwo(env, t0, t1), high = pairs?.slice(0, 2), low = pairs?.slice(2, 4), best = high && low && high.length === 2 && low.length === 2 ? offBy(d, low[0]!, low[1]!) <= offBy(d, high[0]!, high[1]!) ? low : high : null;
  if (e.kind === 'trend') return best;
  if (e.kind === 'channel') {
    if (!best) return null; const [a, b] = best as [Anchor, Anchor], k = Math.log(b.p / a.p) / (b.t - a.t), side = best === low ? 1 : -1, v = inView(env, t0, t1); if (!v) return null; let far: Anchor | null = null, most = 0;
    for (let i = Math.max(v.a, dayAt(d, a.t)); i <= v.b; i++) { const p = side > 0 ? d.h[i]! : d.l[i]!, t = d.from + (i + 0.5) * DAY, off = side * (Math.log(p / a.p) - k * (t - a.t)); if (off > most) { most = off; far = { t, p }; } } return far ? [a, b, far] : null;
  }
  if (e.kind === 'zone') { const q = lastTurns(env, t0, t1, 1)?.[0], v = inView(env, t0, t1); if (!q || !v) return null; return [{ t: d.from + (q.day + 0.5) * DAY, p: q.p }, { t: d.from + (v.b + 0.5) * DAY, p: q.p * (q.side === 'low' ? 1.08 : 1 / 1.08) }]; }
  if (e.kind === 'position') {
    const v = inView(env, t0, t1); if (!v) return null; const p = d.c[v.b]!, turns = env.turns.filter(q => q.day >= v.a && q.day <= v.b && q.size >= 0.1), under = turns.filter(q => q.side === 'low' && q.p < p * 0.98).pop()?.p ?? p * 0.88, over = turns.filter(q => q.side === 'high' && q.p > p * (p / under)).pop()?.p ?? p * (p / under) ** 2, t = d.from + (v.b + 0.5) * DAY;
    return [{ t, p }, { t, p: under }, { t: t + Math.max(30 * DAY, (t1 - t0) / 12), p: over }];
  }
  return null;
}

/** Where a tool only a hand can place is shown while it is looked at: over the part of the plot a long rise leaves empty. */
const SPOTS: readonly (readonly [number, number])[] = [[0.27, 0.46], [0.37, 0.25], [0.46, 0.41], [0.53, 0.22], [0.62, 0.36]];
export function sampleFor(e: Entry, pr: Projection): Anchor[] {
  const at = (x: number, y: number): Anchor => ({ t: pr.t(x * pr.w), p: pr.p(y * pr.h) }); if (e.tool?.pen) return Array.from({ length: 41 }, (_, i) => at(0.27 + i / 40 * 0.2, 0.35 - 0.07 * Math.sin(i / 40 * 9) * (1 - i / 90)));
  const n = e.tool ? typeof e.tool.points === 'number' ? e.tool.points : Math.min(5, e.tool.points[1]) : e.kind === 'position' || e.kind === 'channel' ? 3 : e.kind === 'trend' || e.kind === 'zone' ? 2 : 1; return SPOTS.slice(n === 1 ? 1 : 0, n === 1 ? 2 : n).map(([x, y]) => at(x, y));
}

/** The count of hits against luck of any drawing that marks prices or days; null where it marks none or nothing came since. A line that ends is counted as if it ran on. */
export function countOf(d: Drawing, env: KitEnv): Evidence | null {
  if (!env.days) return null;
  if (d.kind === 'kit') { const x = toolOf(d.tool); if (!x?.tested || d.points.length < least(x)) return null; const on = x.runs ? { ...d, extendRight: true } : { ...d }; return evidenceOf(d, env, x.tested, pr => shapesOf({ ...on }, pr, false, env)); }
  if (d.kind !== 'trend' && d.kind !== 'level' && d.kind !== 'channel' && d.kind !== 'zone') return null; const on = { ...d, extendRight: true };
  return evidenceOf(d, env, 'price', pr => strokesOf(on, pr).filter(s => Math.abs(s.b.x - s.a.x) > 1e-6).map(s => ({ k: 'line', pts: [s.a, s.b], look: { mark: 'price' } })));
}

/** The coins that had last moved between two prices by `at`, and their share of all there were. */
export function coinsIn(cost: CostMap, lo: number, hi: number, at: number): { n: number; share: number } {
  const col = cost.columnAt(at); let n = 0, all = col >= 0 ? cost.freeAt(col) : 0; if (col >= 0) for (let r = 0; r < cost.rows; r++) { const v = cost.coins(col, r), p = cost.price(r); all += v; if (p >= lo && p <= hi) n += v; } return { n, share: all ? n / all : 0 };
}
/** Separate stays of the closes between two prices: days no more than ten apart are one. */
function stays(days: Days, lo: number, hi: number, from = 0): { days: number; visits: number } {
  let n = 0, visits = 0, last = -99; for (let i = from; i < days.n; i++) { const c = days.c[i]!; if (c < lo || c > hi) continue; n++; if (i - last > 10) visits++; last = i; } return { days: n, visits };
}

/** The figures of a drawing's card. */
export function cardOf(d: Drawing, pr: Projection, env: KitEnv): Figure[] {
  if (d.kind === 'kit') return figuresOf(d, pr, env);
  const days = env.days, [a, b, c] = d.points, out: Figure[] = []; if (!days || !days.n || !a) return out; const now = days.c[days.n - 1]!, end = days.from + (days.n - 0.5) * DAY, day = (t: number): number => Math.max(0, Math.min(days.n - 1, dayAt(days, t)));
  const weigh = (lo: number, hi: number, label: string): void => { if (!env.cost) return; const v = coinsIn(env.cost, lo, hi, env.now); if (v.n) out.push(figure(label, `${coins(v.n)}, ${shareText(v.share)}`)); };
  if (d.kind === 'level') {
    const p = a.p; let first = -1, above = 0, crossed = 0; for (let i = 0; i < days.n; i++) { if (first < 0 && days.h[i]! >= p) first = i; if (first >= 0 && days.c[i]! > p) above++; if (i > 0 && days.c[i]! > p !== days.c[i - 1]! > p) crossed++; }
    out.push(figure(t('From the current price'), changeText(p / now - 1)), figure(t('First reached'), first < 0 ? t('Never') : dayWords(days.from + first * DAY)));
    if (first >= 0) out.push(figure(t('Closed above it since'), t('{share} of the days', { share: shareText(above / (days.n - first)) })), figure(t('Crossed'), tn(crossed, '{n} time', '{n} times'))); weigh(p * 0.99, p * 1.01, t('Coins last moved within 1 % of it'));
  } else if (d.kind === 'zone' && b) {
    const lo = Math.min(a.p, b.p), hi = Math.max(a.p, b.p), s = stays(days, lo, hi); out.push(figure(t('Between'), `${money(lo)} – ${money(hi)}`), figure(t('Height'), changeText(hi / lo - 1)), figure(t('Closed inside it'), `${tn(s.days, '{n} day', '{n} days')}, ${tn(s.visits, '{n} visit', '{n} visits')}`)); weigh(lo, hi, t('Coins last moved inside it'));
  } else if (d.kind === 'trend' && b) {
    const [s, e] = a.t <= b.t ? [a, b] : [b, a]; if (s.t === e.t) return out; const growth = d.ruler === 'growth', k = growth ? Math.log(e.p / s.p) / (e.t - s.t) : (e.p - s.p) / (e.t - s.t), at = growth ? s.p * Math.exp(k * (end - s.t)) : s.p + k * (end - s.t);
    out.push(growth ? figure(t('Growth'), yearlyText(Math.log(e.p / s.p), e.t - s.t)) : figure(t('Pace'), t('{usd} a day', { usd: `${k < 0 ? '−' : '+'}${money(Math.abs(k) * DAY)}` })), figure(t('Between its points'), `${changeText(e.p / s.p - 1)}, ${lasted((e.t - s.t) / DAY)}`));
    if (at > 0) out.push(figure(d.extendRight || e.t >= end ? t('Line today') : t('If extended to today'), money(at)), figure(t('Price from the line'), changeText(now / at - 1)));
  } else if (d.kind === 'channel' && b && c) {
    const [s, e] = a.t <= b.t ? [a, b] : [b, a]; if (s.t === e.t) return out; const growth = d.ruler === 'growth', f = growth ? Math.log : (p: number): number => p, k = (f(e.p) - f(s.p)) / (e.t - s.t), off = f(c.p) - (f(s.p) + k * (c.t - s.t)), where = (i: number): number => (f(days.c[i]!) - (f(s.p) + k * (days.from + (i + 0.5) * DAY - s.t))) / off;
    let inside = 0, of = 0; for (let i = day(s.t); i < days.n; i++) { of++; const w = where(i); if (w >= 0 && w <= 1) inside++; } const w = where(days.n - 1), up = off > 0 ? w : 1 - w;
    if (growth) out.push(figure(t('Growth'), yearlyText(Math.log(e.p / s.p), e.t - s.t)), figure(t('Width'), changeText(Math.exp(Math.abs(off)) - 1)));
    if (of) out.push(figure(t('Closed inside it since'), t('{share} of the days', { share: shareText(inside / of) }))); out.push(figure(t('Where price is now'), up > 1 ? t('Above it') : up < 0 ? t('Below it') : t('{share} of the way up', { share: shareText(up) })));
  } else if (d.kind === 'vline') {
    const i = day(a.t), ago = (end - a.t) / DAY; if (ago >= 1 && a.t >= days.from) out.push(figure(t('How long ago'), lasted(ago)), figure(t('Price then'), money(days.c[i]!)), figure(t('Since then'), changeText(now / days.c[i]! - 1)));
  } else if (d.kind === 'position' && b && c) {
    const f = positionFigures(d), i0 = dayAt(days, a.t) + 1, long = f.side === 'long'; out.push(figure(t('Risk'), shareText(Math.abs(f.riskPct) / 100)), figure(t('Gain'), shareText(Math.abs(f.rewardPct) / 100)), figure(t('Gain per dollar risked'), Number.isFinite(f.ratio) ? f.ratio.toFixed(2) : '–'));
    if (i0 >= 0 && i0 < days.n) {
      let said = t('Neither reached yet'), lamp: Figure['lamp']; for (let i = i0; i < days.n; i++) { const stop = long ? days.l[i]! <= f.stop : days.h[i]! >= f.stop, target = long ? days.h[i]! >= f.target : days.l[i]! <= f.target; if (!stop && !target) continue; const n = lasted(i - i0 + 1); said = stop && target ? t('Both on one day, after {time}', { time: n }) : target ? t('Target after {time}', { time: n }) : t('Stop after {time}', { time: n }); lamp = stop && target ? 'near' : target ? 'ok' : 'no'; break; } out.push(figure(t('What came first'), said, lamp));
    }
  }
  return out;
}

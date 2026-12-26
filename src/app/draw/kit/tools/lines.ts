import { DAY, type Days } from '../../../macro/candles.ts';
import { pullOf, type Turn } from '../../../macro/turns.ts';
import type { Ctx } from '../context.ts';
import { nearOf } from '../stats.ts';
import { levelsOf, shareOf, type Tool } from '../tool.ts';
import { atEnd, changeText, dayWords, figure, lasted, money, multipleText, over, shareText, t, tc, tn, YEAR, yearlyText } from '../words.ts';

/** On what share of the stretches as long as this one the price grew at least as fast (or fell, for a falling one). */
export function paceRank(days: Days, len: number, growth: number): number {
  const w = Math.max(1, Math.round(len)); let n = 0, all = 0; for (let i = 0; i + w < days.n; i++) { const g = Math.log(days.c[i + w]! / days.c[i]!); all++; if (growth >= 0 ? g >= growth : g <= growth) n++; } return all ? n / all : NaN;
}

/**
 * The prices where the market turned most often in a stretch: each turn pulls as strongly as it was large, the price with the most pull is
 * taken with everything near it, and again until there are `most`. Fewer than two turns make no level.
 */
export function crowded(turns: readonly Turn[], near: number, most: number): { p: number; n: number; high: number; low: number; pull: number; from: number }[] {
  let left = [...turns]; const out: { p: number; n: number; high: number; low: number; pull: number; from: number }[] = [];
  while (out.length < most && left.length > 1) {
    let best: Turn[] = [], pull = 0;
    for (const q of left) { const group = left.filter(x => Math.abs(Math.log(x.p / q.p)) <= near), w = group.reduce((s, x) => s + pullOf(x.size), 0); if (group.length > 1 && w > pull) { best = group; pull = w; } }
    if (!best.length) break;
    const w = best.reduce((s, x) => s + pullOf(x.size), 0), p = Math.exp(best.reduce((s, x) => s + pullOf(x.size) * Math.log(x.p), 0) / w);
    out.push({ p, n: best.length, high: best.filter(x => x.side === 'high').length, low: best.filter(x => x.side === 'low').length, pull, from: Math.min(...best.map(x => x.day)) }); left = left.filter(x => Math.abs(Math.log(x.p / p)) > near * 1.5);
  }
  return out;
}
const inside = (c: Ctx): Turn[] => { const d0 = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), d1 = c.day(Math.max(c.a[0]!.t, c.a[1]!.t)); return c.env.turns.filter(q => q.day >= d0 && q.day <= d1 && q.size >= 0.12); };
const levelsIn = (c: Ctx): ReturnType<typeof crowded> => c.days ? c.memo(`crowded|${c.opt('count', 5)}`, () => crowded(inside(c), nearOf(c.days!) * 1.6, c.opt('count', 5))) : [];

/** Round prices between two prices: `steps` of each tenfold. */
export function roundPrices(p0: number, p1: number, steps: readonly number[]): number[] {
  const out: number[] = []; if (!(p0 > 0) || !(p1 > p0) || Math.log10(p1 / p0) > 12) return out;
  for (let e = Math.floor(Math.log10(p0)); e <= Math.ceil(Math.log10(p1)); e++) for (const s of steps) { const p = Number((s * 10 ** e).toPrecision(4)); if (p >= p0 && p <= p1) out.push(p); }
  return out;
}

export const LINES: readonly Tool[] = [
  {
    id: 'pace', family: 'lines', points: 2, runs: true, look: { right: true }, tested: 'price', auto: 'swing', glyph: '<path d="M4 18.5 20 5.5"/><path d="M4 18.5h9" stroke-dasharray="2 2"/><path d="M10 18.5a7 7 0 0 0-1.6-4.2"/>',
    name: () => t('Pace line'), says: () => t('Measures a line’s steepness as yearly growth, so it stays the same however you stretch the chart. Also shows how rare that pace is for this coin.'),
    build(c) {
      const [a, b] = c.a as [typeof c.a[0], typeof c.a[0]], price = c.run(a!, b!, c.d.extendLeft, c.d.extendRight); if (!price) return;
      over(c, c.q[0]!, c.q[1]!, yearlyText(Math.log(b!.p / a!.p), b!.t - a!.t));
    },
    figures(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], len = Math.abs(b.t - a.t) / DAY, g = Math.log(b.p / a.p) * Math.sign(b.t - a.t || 1), out = [figure(t('Pace'), yearlyText(g, len * DAY)), figure(t('Total'), `${changeText(Math.exp(g) - 1)} · ${lasted(len)}`)];
      if (g > 0) out.push(figure(t('Doubles every'), lasted(Math.LN2 / g * len)));
      if (c.days && len >= 1) out.push(figure(g >= 0 ? t('Rose as fast or faster before') : t('Fell as fast or faster before'), t('{pct} of stretches this long', { pct: shareText(paceRank(c.days, len, g)) })));
      return out;
    },
  },
  {
    id: 'cross', family: 'lines', points: 1, ruler: 'none', tested: 'price', auto: 'point', look: { width: 1, dashed: true }, glyph: '<path d="M3 12h18M12 3v18"/><circle cx="12" cy="12" r="1.8"/>',
    name: () => tc('Cross', 'a drawing tool'), says: () => t('Marks a price and a day at once.'),
    build(c) {
      const [a] = c.a, q = c.q[0]!; c.level(a!.p, c.t0, c.t1); c.upright(a!.t, { mark: undefined }); c.text({ x: c.pr.w - 6, y: q.y - 9 }, money(a!.p), { align: 'right' }); c.text({ x: q.x + 5, y: c.pr.h - 12 }, dayWords(a!.t));
    },
  },
  {
    id: 'speed', family: 'lines', points: 2, look: { width: 1 }, tested: 'price', auto: 'swing', glyph: '<path d="M4.7 18.8 19.7 3.8M4.7 18.8 20.7 10.8M4.7 18.8l16-3"/><circle cx="4.7" cy="18.8" r="1.4"/>',
    name: () => t('Speed lines'), says: () => t('Lines from a move’s start through a third, half and two thirds of it, showing the path if the move loses that much speed.'),
    opts: { at: { kind: 'levels', label: () => t('Shares of the move'), start: '0.333, 0.5, 0.667, 1' } },
    build(c) {
      const [a, b] = [c.a[0]!, c.a[1]!]; if (a.t === b.t) return;
      for (const v of levelsOf(c.opt('at', '0.333, 0.5, 0.667, 1'))) { const price = c.through(a, { t: b.t, p: c.mix(a.p, b.p, v) }); c.curve(price, a.t, c.t1, v === 1 ? {} : { alpha: 0.8 }); atEnd(c, price, c.t1, shareOf(v)); }
    },
  },
  {
    id: 'crowded', family: 'lines', points: 2, ruler: 'none', tested: 'price', auto: 'range', look: { width: 1 }, glyph: '<path d="M3 7h18M3 17h18"/><path d="m4 13 3-6 3 6 3-6 3 6"/>',
    name: () => t('Crowded prices'), says: () => t('Marks the prices where the market turned most often in a stretch you drag over, with thicker lines for more turns.'), steps: () => [t('Where the stretch starts'), t('Where it ends')],
    opts: { count: { kind: 'number', label: () => t('Prices'), start: 5, min: 1, max: 12, step: 1 } },
    build(c) {
      const from = Math.min(c.a[0]!.t, c.a[1]!.t), to = Math.max(c.a[0]!.t, c.a[1]!.t), x0 = c.pr.x(from), x1 = c.pr.x(to), all = levelsIn(c), top = Math.max(1, ...all.map(l => l.pull));
      c.fill([{ x: x0, y: -9 }, { x: x1, y: -9 }, { x: x1, y: c.pr.h + 9 }, { x: x0, y: c.pr.h + 9 }], { alpha: 0.04, soft: true }); c.line([{ x: x0, y: -9 }, { x: x0, y: c.pr.h + 9 }], { w: 1, alpha: 0.5 }); c.line([{ x: x1, y: -9 }, { x: x1, y: c.pr.h + 9 }], { w: 1, alpha: 0.5 });
      for (const l of all) {
        c.level(l.p, c.timeOf(l.from), to, { w: 1 + 2.4 * l.pull / top }); c.level(l.p, to, c.t1, { w: 1 + 1.4 * l.pull / top, dash: [5, 4], alpha: 0.85 });
        c.text({ x: Math.min(c.pr.w - 6, Math.max(x1 + 6, 6)), y: c.pr.y(l.p) - 9 }, `${money(l.p)} · ${tn(l.n, '{n} turn', '{n} turns')}`, { align: x1 + 150 > c.pr.w ? 'right' : 'left' });
      }
    },
    figures(c) { return levelsIn(c).map(l => figure(money(l.p), [l.high ? tn(l.high, '{n} high', '{n} highs') : '', l.low ? tn(l.low, '{n} low', '{n} lows') : ''].filter(Boolean).join(', '))); },
  },
  {
    id: 'rounds', family: 'lines', points: 1, ruler: 'none', tested: 'price', auto: 'point', look: { width: 1, color: 'purple' }, glyph: '<path d="M3 6h18M3 12h18M3 18h18" stroke-dasharray="1.5 2.5"/><path d="M8 4v16" />',
    name: () => t('Round prices'), says: () => t('Does the market turn at $100,000 because it is round? Draws every round price from the day you pick and counts how often it turned at one.'), steps: () => [t('The day to start from')],
    opts: { steps: { kind: 'pick', label: () => t('Which'), start: '1 5', of: () => [['1', '1 · 10 · 100'], ['1 5', '1 · 5 · 10'], ['1 2 5', '1 · 2 · 5 · 10'], ['1 2 3 4 5 6 7 8 9', t('Every step')]] } },
    build(c) {
      const steps = c.opt('steps', '1 5').split(' ').map(Number), t0 = c.a[0]!.t, x = c.pr.x(t0), lo = c.pr.p(c.pr.h + 40), hi = c.pr.p(-40);
      c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }], { w: 1, alpha: 0.6 });
      for (const p of roundPrices(Math.max(lo, 1e-9), hi, steps)) { const whole = Math.abs(Math.log10(p) - Math.round(Math.log10(p))) < 1e-9; c.level(p, t0, c.t1, { w: whole ? 2 : 1, alpha: whole ? 0.95 : 0.6, dash: whole ? [] : [2, 4] }); c.text({ x: Math.max(x, 0) + 5, y: c.pr.y(p) - 8 }, money(p)); }
    },
  },
  {
    id: 'since', family: 'lines', points: 1, ruler: 'none', auto: 'point', look: { width: 1 }, glyph: '<path d="M4.5 3v18"/><path d="M4.5 12h15" stroke-dasharray="2 2"/><path d="m15.5 8 4 4-4 4"/>',
    name: () => t('Since here'), says: () => t('From a day and price to today: the change, time passed, and the best and worst on the way.'), steps: () => [t('Where to count from')],
    build(c) {
      const a = c.a[0]!, q = c.q[0]!, last = c.last; c.level(a.p, a.t, last, { mark: undefined, dash: [4, 3] }); if (!c.days) return;
      const d0 = c.day(a.t), n = c.days.n - 1, now = c.days.c[n]!, e = c.at(last, now); c.line([{ x: e.x, y: q.y }, e], { ink: now >= a.p ? 'good' : 'bad', w: 2 }); c.dot(q, 4);
      c.text({ x: e.x + 6, y: (q.y + e.y) / 2 }, changeText(now / a.p - 1), { must: true, look: { ink: now >= a.p ? 'good' : 'bad' } }); if (d0 < n) over(c, q, { x: e.x, y: q.y }, lasted(n - d0));
    },
    figures(c) {
      const a = c.a[0]!, days = c.days; if (!days) return []; const d0 = c.day(a.t), n = days.n - 1; let hi = d0, lo = d0; for (let i = d0; i <= n; i++) { if (days.h[i]! > days.h[hi]!) hi = i; if (days.l[i]! < days.l[lo]!) lo = i; }
      const g = Math.log(days.c[n]! / a.p); return [figure(t('Now'), `${changeText(days.c[n]! / a.p - 1)} · ${multipleText(days.c[n]! / a.p)}`), figure(t('Pace'), n > d0 ? yearlyText(g, (n - d0) * DAY) : '–'), figure(t('Best on the way'), `${changeText(days.h[hi]! / a.p - 1)} · ${dayWords(c.timeOf(hi))}`), figure(t('Worst on the way'), `${changeText(days.l[lo]! / a.p - 1)} · ${dayWords(c.timeOf(lo))}`)];
    },
  },
];
export { YEAR };

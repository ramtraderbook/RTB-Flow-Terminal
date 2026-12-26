import { DAY } from '../../../macro/candles.ts';
import { HALVINGS } from '../../../macro/fold.ts';
import { compactMoney } from '../money.ts';
import { oftenOf } from '../stats.ts';
import type { Ctx } from '../context.ts';
import type { Figure, Tool } from '../tool.ts';
import { changeText, dayWords, figure, head, lasted, money, multipleText, shareText, t, tc, tn, yearlyText } from '../words.ts';

const change = (c: Ctx): Figure[] => { const [a, b] = [c.a[0]!, c.a[1]!], out = [figure(t('Change'), `${changeText(b.p / a.p - 1)} · ${multipleText(b.p / a.p)}`), figure(t('To undo it'), changeText(a.p / b.p - 1))]; return out; };
function inside(c: Ctx): Figure[] {
  const days = c.days; if (!days) return []; const a = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), b = c.day(Math.max(c.a[0]!.t, c.a[1]!.t)); if (b <= a) return []; let up = 0, v = 0; for (let i = a; i <= b; i++) { if (days.c[i]! >= days.o[i]!) up++; v += days.v[i]!; }
  const out = [figure(t('Days that rose'), shareText(up / (b - a + 1)))]; if (v > 0) out.push(figure(t('Dollars traded'), compactMoney(v))); if (c.env.coin === 'BTC') { const n = HALVINGS.filter(h => h >= c.timeOf(a) && h <= c.timeOf(b)).length; if (n) out.push(figure(t('Halvings inside'), String(n))); } return out;
}
function deepest(c: Ctx): { top: number; low: number; back: number } | null {
  const days = c.days; if (!days || c.n < 2) return null; const a = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), b = c.day(Math.max(c.a[0]!.t, c.a[1]!.t));
  return c.memo('deepest', () => { let top = a, best = { top: a, low: a, fall: 0 }; for (let i = a; i <= b; i++) { if (days.h[i]! > days.h[top]!) top = i; const f = 1 - days.l[i]! / days.h[top]!; if (f > best.fall && i > top) best = { top, low: i, fall: f }; } let back = -1; for (let i = best.low + 1; i < days.n; i++) if (days.h[i]! >= days.h[best.top]!) { back = i; break; } return { top: best.top, low: best.low, back }; });
}

export const MEASURE: readonly Tool[] = [
  {
    id: 'measure', family: 'measure', points: 2, ruler: 'none', look: { width: 1, color: 'blue' }, steps: () => [t('Where to measure from'), t('Where to')], glyph: '<path d="M4 4h16v16H4z" stroke-dasharray="2 2"/><path d="M12 18V6M9.5 8.5 12 6l2.5 2.5"/>',
    name: () => t('Measure'), says: () => t('Measures how far, how long, how fast and how often this coin has done it before.'),
    build(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], [q, r] = [c.q[0]!, c.q[1]!], up = b.p >= a.p, look = { ink: up ? 'good' : 'bad' } as const, mx = (q.x + r.x) / 2, my = (q.y + r.y) / 2, n = Math.abs(b.t - a.t) / DAY; c.fill([q, { x: r.x, y: q.y }, r, { x: q.x, y: r.y }], { alpha: 0.1, ...look });
      c.line([{ x: mx, y: q.y }, { x: mx, y: r.y }], look); head(c, { x: mx, y: q.y }, { x: mx, y: r.y }, look); c.line([{ x: q.x, y: my }, { x: r.x, y: my }], look); head(c, { x: q.x, y: my }, { x: r.x, y: my }, look); c.text({ x: mx, y: up ? Math.min(q.y, r.y) - 14 : Math.max(q.y, r.y) + 14 }, `${changeText(b.p / a.p - 1)} · ${lasted(n)}`, { align: 'center', must: true, look });
    },
    figures(c) { const [a, b] = [c.a[0]!, c.a[1]!], n = Math.abs(b.t - a.t) / DAY, out = [...change(c), figure(tc('Time', 'how long'), `${lasted(n)} · ${tn(Math.round(n), '{n} day', '{n} days')}`)]; if (n >= 1) out.push(figure(t('Pace'), yearlyText(Math.log(b.p / a.p) * Math.sign(b.t - a.t || 1), n * DAY))); if (c.days && n >= 1 && n < c.days.n / 2) { const o = oftenOf(c.days, Math.log(b.p / a.p), n); out.push(figure(t('Moved that much in that time'), t('after {pct} of days, {n} separate times', { pct: shareText(o.share), n: o.times }))); } return [...out, ...inside(c)]; },
  },
  {
    id: 'pricerange', family: 'measure', points: 2, ruler: 'none', look: { width: 1, color: 'blue' }, steps: () => [t('Where to measure from'), t('Where to')], glyph: '<path d="M4 5h16M4 19h16M12 17V7M9.5 9.5 12 7l2.5 2.5"/>',
    name: () => t('Price range'), says: () => t('Only how far.'),
    build(c) { const [q, r] = [c.q[0]!, c.q[1]!], up = c.a[1]!.p >= c.a[0]!.p, look = { ink: up ? 'good' : 'bad' } as const, x0 = Math.min(q.x, r.x), x1 = Math.max(q.x, r.x, x0 + 40), mx = (x0 + x1) / 2; c.fill([{ x: x0, y: q.y }, { x: x1, y: q.y }, { x: x1, y: r.y }, { x: x0, y: r.y }], { alpha: 0.1, ...look }); for (const y of [q.y, r.y]) c.line([{ x: x0, y }, { x: x1, y }], look); c.line([{ x: mx, y: q.y }, { x: mx, y: r.y }], look); head(c, { x: mx, y: q.y }, { x: mx, y: r.y }, look); c.text({ x: mx, y: r.y + (up ? -13 : 13) }, `${changeText(c.a[1]!.p / c.a[0]!.p - 1)} · ${multipleText(c.a[1]!.p / c.a[0]!.p)}`, { align: 'center', must: true, look }); },
    figures: change,
  },
  {
    id: 'span', family: 'measure', points: 2, ruler: 'none', look: { width: 1, color: 'blue' }, steps: () => [t('Where to measure from'), t('Where to')], glyph: '<path d="M5 4v16M19 4v16M7 12h10M14.5 9.5 17 12l-2.5 2.5"/>',
    name: () => t('Time range'), says: () => t('Only how long, and what happened in between.'),
    build(c) { const [q, r] = [c.q[0]!, c.q[1]!], y = (q.y + r.y) / 2; c.fill([{ x: q.x, y: -9 }, { x: r.x, y: -9 }, { x: r.x, y: c.pr.h + 9 }, { x: q.x, y: c.pr.h + 9 }], { alpha: 0.07 }); for (const x of [q.x, r.x]) c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }]); c.line([{ x: q.x, y }, { x: r.x, y }]); head(c, { x: q.x, y }, { x: r.x, y }); const n = Math.abs(c.a[1]!.t - c.a[0]!.t) / DAY; c.text({ x: (q.x + r.x) / 2, y: y - 12 }, n >= 60 ? `${lasted(n)} · ${tn(Math.round(n), '{n} day', '{n} days')}` : lasted(n), { align: 'center', must: true }); },
    figures(c) { const [a, b] = c.a[0]!.t <= c.a[1]!.t ? [c.a[0]!, c.a[1]!] : [c.a[1]!, c.a[0]!], days = c.days, out = [figure(tc('From', 'where it starts'), dayWords(a.t)), figure(t('To'), dayWords(b.t))]; if (days) { const p = days.c[c.day(a.t)]!, q = days.c[c.day(b.t)]!; out.push(figure(t('Price'), `${money(p)} → ${money(q)} · ${changeText(q / p - 1)}`)); } return [...out, ...inside(c)]; },
  },
  {
    id: 'fall', family: 'measure', points: 2, ruler: 'none', look: { width: 2, color: 'ask' }, auto: 'range', steps: () => [t('Where the stretch starts'), t('Where it ends')], glyph: '<path d="M4 6.5h6l5 11h5"/><path d="M12 6.5v0M17 6.5v8M14.8 12.3 17 14.5l2.2-2.2"/>',
    name: () => t('Deepest fall'), says: () => t('Drag over a stretch. Shows the deepest fall, the days it ran between and how long the way back took.'),
    build(c) { const x0 = c.q[0]!.x, x1 = c.q[1]!.x; for (const x of [x0, x1]) c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }], { w: 1, alpha: 0.4 }); const f = deepest(c); if (!f || !c.days) return; const top = c.at(c.timeOf(f.top), c.days.h[f.top]!), low = c.at(c.timeOf(f.low), c.days.l[f.low]!); c.line([top, { x: low.x, y: top.y }], { dash: [4, 4], w: 1 }); c.line([{ x: low.x, y: top.y }, low]); head(c, { x: low.x, y: top.y }, low); c.dot(top, 4, {}, true); c.dot(low, 4); c.text({ x: low.x + 8, y: (top.y + low.y) / 2 }, changeText(c.days.l[f.low]! / c.days.h[f.top]! - 1), { must: true }); if (f.back >= 0) { const b = c.at(c.timeOf(f.back), c.days.h[f.top]!); c.line([{ x: low.x, y: top.y }, b], { dash: [2, 4], w: 1 }); c.dot(b, 3.5, {}, true); } },
    figures(c) { const f = deepest(c); if (!f || !c.days || f.low === f.top) return []; return [figure(t('Fall'), changeText(c.days.l[f.low]! / c.days.h[f.top]! - 1)), figure(tc('From', 'where it starts'), `${money(c.days.h[f.top]!)} · ${dayWords(c.timeOf(f.top))}`), figure(t('To'), `${money(c.days.l[f.low]!)} · ${dayWords(c.timeOf(f.low))}`), figure(t('It fell for'), lasted(f.low - f.top)), figure(t('Back after'), f.back < 0 ? t('Not yet') : lasted(f.back - f.low))]; },
  },
];

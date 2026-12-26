import { DAY, type Days } from '../../../macro/candles.ts';
import type { Pt } from '../../geometry.ts';
import type { Ctx } from '../context.ts';
import { logOf, oftenOf } from '../stats.ts';
import type { Tool } from '../tool.ts';
import { lately, latest, now } from '../auto.ts';
import type { Anchor } from '../../model.ts';
import { changeText, dayWords, figure, head, lasted, money, multipleText, shareText, t, tc, tn } from '../words.ts';

const SHAPE = 64;
/** A stretch of closes as a shape: its growth at `SHAPE` even steps, moved and scaled so that only the form is left. */
function shapeAt(days: Days, a: number, n: number, out: Float64Array): number {
  const c = logOf(days); let mean = 0; for (let i = 0; i < SHAPE; i++) { const v = c[a + Math.round(i * (n - 1) / (SHAPE - 1))]!; out[i] = v; mean += v / SHAPE; } let s = 0; for (let i = 0; i < SHAPE; i++) { out[i]! -= mean; s += out[i]! ** 2; } s = Math.sqrt(s / SHAPE) || 1; for (let i = 0; i < SHAPE; i++) out[i]! /= s; return s;
}
/** The stretches most like days `a` to `b`, each at least half its length from the others and over before `a` starts; `like` 1 is the same shape. */
export function analogs(days: Days, a: number, b: number, most: number): { from: number; like: number }[] {
  const n = b - a + 1, mine = new Float64Array(SHAPE), other = new Float64Array(SHAPE); if (n < 10 || a < n) return []; shapeAt(days, a, n, mine); const all: { from: number; like: number }[] = [], step = Math.max(1, Math.floor(n / 60));
  for (let i = 0; i + n <= a; i += step) { shapeAt(days, i, n, other); let s = 0; for (let k = 0; k < SHAPE; k++) s += mine[k]! * other[k]!; all.push({ from: i, like: s / SHAPE }); }
  all.sort((x, y) => y.like - x.like); const out: { from: number; like: number }[] = []; for (const x of all) { if (out.length >= most) break; if (out.every(q => Math.abs(q.from - x.from) >= n / 2)) out.push(x); } return out;
}
/** Growth at some shares of all starting days up to `until`, after `within` days: what this coin usually did in that time. */
export function reach(days: Days, within: number, until: number, shares: readonly number[]): number[] {
  // Neighbouring days say nearly the same: of a long history every second or third is enough, and a chart has many of these to draw.
  const c = logOf(days), all = until - within + 1; if (all < 20) return shares.map(() => NaN); const step = Math.max(1, Math.floor(all / 1500)), s = new Float64Array(Math.ceil(all / step));
  for (let i = 0, k = 0; i < all; i += step, k++) s[k] = c[i + within]! - c[i]!; s.sort(); return shares.map(q => s[Math.min(s.length - 1, Math.floor(q * s.length))]!);
}
const CONE = [0.05, 0.25, 0.5, 0.75, 0.95] as const;
/** A fan of growths by day, painted as bands: the outer lightly, the inner more, the middle as a line. */
function fan(c: Ctx, t0: number, p0: number, days: readonly number[], rows: readonly (readonly number[])[], look = {}): void {
  const path = (k: number): Pt[] => [c.at(t0, p0), ...days.map((d, i) => c.at(t0 + d * DAY, p0 * Math.exp(rows[i]![k]!)))]; c.fill([...path(0), ...path(4).reverse()], { alpha: 0.09, ...look }); c.fill([...path(1), ...path(3).reverse()], { alpha: 0.14, ...look }); c.line(path(2), { w: 1.8, ...look }); for (const k of [0, 4]) c.line(path(k), { w: 1, alpha: 0.6, dash: [3, 3], ...look });
}
const steps = (n: number): number[] => { const m = Math.min(48, n); return Array.from({ length: m }, (_, i) => Math.max(1, Math.round((i + 1) * n / m))); };
interface Buys { readonly at: readonly number[]; readonly paid: number; readonly coins: number; readonly mean: Float64Array }
function buys(c: Ctx): Buys | null {
  const days = c.days; if (!days || c.n < 2) return null; const a = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), b = c.day(Math.max(c.a[0]!.t, c.a[1]!.t)), every = Number(c.opt('every', '7'));
  return c.memo(`buys|${every}`, () => { const at: number[] = [], mean = new Float64Array(b - a + 1); let coins = 0; for (let i = a; i <= b; i++) { if ((i - a) % every === 0) { at.push(i); coins += 1 / days.c[i]!; } mean[i - a] = at.length / coins; } return { at, paid: at.length, coins, mean }; });
}

export const PROJECT: readonly Tool[] = [
  {
    id: 'forecast', family: 'project', points: 2, ruler: 'none', look: { width: 2, color: 'purple' }, steps: () => [t('Where you start'), t('Where you think it goes, and by when')], glyph: '<path d="M4 17.75 10 11.75l3 3 8-10"/><path d="M16 4.75h5v5"/><circle cx="4.5" cy="17.75" r="1.5"/>',
    name: () => t('Forecast'), says: () => t('Pick a price and a date. It shows how often this coin has moved that much in that time, and once that day arrives, whether you were right.'), auto: (env, _t0, _t1) => { const d = env.days; if (!d || !d.n) return null; const p = d.c[d.n - 1]!, at = d.from + (d.n - 0.5) * DAY; return [{ t: at, p }, { t: at + 180 * DAY, p: p * 1.5 }]; },
    build(c) { const [a, b] = c.q as [Pt, Pt], up = c.a[1]!.p >= c.a[0]!.p, days = Math.round((c.a[1]!.t - c.a[0]!.t) / DAY), r = result(c); c.line([a, b]); head(c, a, b, {}, 11); c.dot(a, 4); const words = `${changeText(c.a[1]!.p / c.a[0]!.p - 1)} · ${lasted(days)}${r === null ? '' : r.hit >= 0 ? ` · ${t('reached')}` : r.over ? ` · ${t('missed')}` : ''}`; c.text({ x: b.x, y: b.y + (up ? -16 : 16) }, words, { align: 'center', must: true, look: { ink: r && r.hit >= 0 ? 'good' : r?.over ? 'bad' : 'ink' } }); },
    figures(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], n = Math.round((b.t - a.t) / DAY), g = Math.log(b.p / a.p), r = result(c), out = [figure(t('Price to reach'), `${money(b.p)} · ${multipleText(b.p / a.p)}`), figure(t('By'), `${dayWords(b.t)} · ${lasted(n)}`)]; if (!c.days || n < 1) return out;
      const o = oftenOf(c.days, g, n, Math.min(c.days.n - 1, c.day(a.t))); if (o.starts > 30) out.push(figure(t('Moved that much in that time before'), t('after {pct} of days', { pct: shareText(o.share) }), o.share > 0.4 ? 'ok' : o.share < 0.1 ? 'no' : 'near'), figure(t('On separate occasions'), String(o.times)));
      if (r) out.push(figure(t('Outcome'), r.hit >= 0 ? t('Reached on {date}', { date: dayWords(c.timeOf(r.hit)) }) : r.over ? t('Missed: it got as far as {price}', { price: money(r.best) }) : t('Still open, best so far {price}', { price: money(r.best) }), r.hit >= 0 ? 'ok' : r.over ? 'no' : undefined)); return out;
    },
  },
  {
    id: 'reach', family: 'project', points: 1, ruler: 'none', look: { width: 1, color: 'purple' }, auto: now, steps: () => [t('The day to start from')], glyph: '<path d="M3 12 21 4M3 12l18 8M3 12h18" /><path d="M3 12 21 8M3 12l18 4" stroke-dasharray="2 2"/>',
    name: () => t('Usual reach'), says: () => t('Draws a fan of how far this coin went after all earlier days. Price was inside the dark part half of the time, and the light one nine times in ten. Only what was known on that day is used.'), opts: { ahead: { kind: 'pick', label: () => t('How far ahead'), start: '365', of: () => [['30', tn(30, '{n} day', '{n} days')], ['90', tn(90, '{n} day', '{n} days')], ['365', tn(1, '{n} year', '{n} years')], ['1461', tn(4, '{n} year', '{n} years')]] } },
    build(c) { const r = usual(c); if (!r) return; fan(c, c.a[0]!.t, r.p, r.at, r.rows); c.dot(c.at(c.a[0]!.t, r.p), 4); const n = r.at.length - 1, end = c.a[0]!.t + r.at[n]! * DAY; CONE.forEach((q, k) => { const p = r.p * Math.exp(r.rows[n]![k]!); c.text({ x: c.pr.x(end) + 5, y: c.pr.y(p) }, `${Math.round(q * 100)} % · ${money(p)}`); }); },
    figures(c) { const r = usual(c); if (!r || !c.days) return [figure(t('Days before it'), t('Too few to say'))]; const d0 = c.day(c.a[0]!.t), n = r.at[r.at.length - 1]!, last = r.rows[r.rows.length - 1]!, out = [figure(t('In the middle'), `${money(r.p * Math.exp(last[2]!))} · ${changeText(Math.exp(last[2]!) - 1)}`), figure(t('Half of the time between'), `${changeText(Math.exp(last[1]!) - 1)} – ${changeText(Math.exp(last[3]!) - 1)}`)]; const end = d0 + n; if (end < c.days.n) { const g = Math.log(c.days.c[end]! / r.p); out.push(figure(t('What it did'), changeText(Math.exp(g) - 1), g >= last[0]! && g <= last[4]! ? 'ok' : 'no')); } return out; },
  },
  {
    id: 'similar', family: 'project', points: 2, ruler: 'none', look: { width: 1, color: 'purple' }, auto: latest(90), steps: () => [t('Where the stretch starts'), t('Where it ends')], glyph: '<path d="m2.53 17.97 3-5 3 4 3-7"/><path d="M11.53 9.97c4-1 6-4 10-4M11.53 9.97c4 1 6 5 10 5M11.53 9.97c4 0 6 1 10 1" stroke-dasharray="2 2"/>',
    name: () => t('What followed the most similar shapes'), says: () => t('Drag over a stretch. It finds earlier stretches with the most similar shape and draws what followed each of them from here, alongside what followed any day.'), opts: { count: { kind: 'number', label: () => tc('How many', 'earlier stretches'), start: 12, min: 4, max: 30, step: 1 } },
    build(c) {
      const s = similar(c); const x0 = c.pr.x(Math.min(c.a[0]!.t, c.a[1]!.t)), x1 = c.pr.x(Math.max(c.a[0]!.t, c.a[1]!.t)); c.fill([{ x: x0, y: -9 }, { x: x1, y: -9 }, { x: x1, y: c.pr.h + 9 }, { x: x0, y: c.pr.h + 9 }], { alpha: 0.05, soft: true }); for (const x of [x0, x1]) c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }], { w: 1, alpha: 0.45 }); if (!s) return;
      for (const f of s.found) c.line(s.at.map(d => c.at(s.t + d * DAY, f.from + s.n + d < c.days!.n ? s.p * c.days!.c[f.from + s.n - 1 + d]! / c.days!.c[f.from + s.n - 1]! : NaN)), { w: 1, alpha: 0.45, soft: true }); c.line([c.at(s.t, s.p), ...s.at.map((d, i) => c.at(s.t + d * DAY, s.p * Math.exp(s.middle[i]!)))], { w: 2.6 }); c.line([c.at(s.t, s.p), ...s.at.map((d, i) => c.at(s.t + d * DAY, s.p * Math.exp(s.any[i]!)))], { w: 1.6, dash: [5, 4], ink: 'ink' });
      const n = s.at.length - 1, y = c.pr.y(s.p * Math.exp(s.middle[n]!)), z = c.pr.y(s.p * Math.exp(s.any[n]!)), x = c.pr.x(s.t + s.at[n]! * DAY) + 5; c.text({ x, y: Math.abs(y - z) < 14 ? y + (y <= z ? -8 : 8) : y }, t('the similar ones')); c.text({ x, y: Math.abs(y - z) < 14 ? z + (y <= z ? 8 : -8) : z }, t('any day'), { look: { ink: 'ink' } }); for (const f of s.found) { const a = c.pr.x(c.timeOf(f.from)), b = c.pr.x(c.timeOf(f.from + s.n - 1)); if (b > 0) c.line([{ x: a, y: c.pr.h - 5 }, { x: b, y: c.pr.h - 5 }], { w: 4, alpha: 0.35, soft: true }); }
    },
    figures(c) { const s = similar(c); if (!s) return [figure(t('Earlier stretches this long'), t('Too few to say'))]; const n = s.at.length - 1, up = s.found.filter(f => c.days!.c[f.from + s.n - 1 + s.at[n]!]! > c.days!.c[f.from + s.n - 1]!).length; return [figure(t('Most similar'), `${dayWords(c.timeOf(s.found[0]!.from))} · ${shareText(s.found[0]!.like)}`), figure(t('Up {time} later', { time: lasted(s.at[n]!) }), t('{n} of {of}', { n: up, of: s.found.length })), figure(t('Up after any day'), shareText(s.base), Math.abs(up / s.found.length - s.base) > 1.6 * Math.sqrt(s.base * (1 - s.base) / s.found.length) ? 'ok' : 'near')]; },
  },
  {
    id: 'ghost', family: 'project', points: 3, ruler: 'none', look: { width: 1, color: 'purple' }, auto: 'turns', steps: () => [t('Where the stretch to copy starts'), t('Where it ends'), t('Where to place it')], glyph: '<path d="M4 6.5v9M8 9.5v8M12 5.5v9" /><path d="M16 9.5v9M20 6.5v9" stroke-dasharray="2 1.5"/>',
    name: () => t('Copy of a stretch'), says: () => t('Copies a stretch of the chart onto another day, scaled as growth, so a year at $300 can follow a year at $30,000.'), opts: { over: { kind: 'switch', label: () => t('Upside down'), start: false }, back: { kind: 'switch', label: () => t('Reversed in time'), start: false }, time: { kind: 'number', label: () => t('Time scale, in %'), start: 100, min: 25, max: 400, step: 5 } },
    build(c) {
      const days = c.days, a = Math.min(c.a[0]!.t, c.a[1]!.t), b = Math.max(c.a[0]!.t, c.a[1]!.t), x0 = c.pr.x(a), x1 = c.pr.x(b); c.fill([{ x: x0, y: -9 }, { x: x1, y: -9 }, { x: x1, y: c.pr.h + 9 }, { x: x0, y: c.pr.h + 9 }], { alpha: 0.05 }); const z = c.a[2]; if (!days || !z) return;
      const d0 = c.day(a), d1 = c.day(b), n = d1 - d0 + 1, step = Math.max(1, Math.floor(n / 220)), way = c.opt('over', false) ? -1 : 1, back = c.opt('back', false), slow = c.opt('time', 100) / 100, first = back ? d1 : d0, at = (i: number): Pt => { const d = back ? d1 - i : d0 + i; return c.at(z.t + i * DAY * slow, z.p * Math.exp(way * Math.log(days.c[d]! / days.c[first]!))); }, up: Pt[] = [], dn: Pt[] = [], mid: Pt[] = [];
      for (let i = 0; i < n; i += step) { const d = back ? d1 - i : d0 + i; let hi = 0, lo = Infinity; for (let k = 0; k < step && i + k < n; k++) { const e = back ? d1 - i - k : d0 + i + k; hi = Math.max(hi, days.h[e]!); lo = Math.min(lo, days.l[e]!); } const f = (p: number): Pt => c.at(z.t + i * DAY * slow, z.p * Math.exp(way * Math.log(p / days.c[first]!))); up.push(f(hi)); dn.push(f(lo)); mid.push(at(i)); void d; } c.fill([...up, ...dn.reverse()], { alpha: 0.28 }); c.line(mid, { w: 1.6 }); c.dot(c.at(z.t, z.p), 4);
    },
    figures(c) { const days = c.days, z = c.a[2]; if (!days || !z) return []; const d0 = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), d1 = c.day(Math.max(c.a[0]!.t, c.a[1]!.t)), g = (c.opt('over', false) ? -1 : 1) * (c.opt('back', false) ? -1 : 1) * Math.log(days.c[d1]! / days.c[d0]!); return [figure(t('It ends at'), `${money(z.p * Math.exp(g))} · ${changeText(Math.exp(g) - 1)}`), figure(tc('On', 'a day'), dayWords(z.t + (d1 - d0) * DAY * c.opt('time', 100) / 100))]; },
  },
  {
    id: 'dca', family: 'project', points: 2, ruler: 'none', look: { width: 2, color: 'purple' }, auto: lately, steps: () => [t('The first buy'), t('The last buy')], glyph: '<path d="M4 19v-3M8 19v-6M12 19v-4M16 19v-8M20 19v-5"/><path d="M3 9c5 2 11-1 18-4" />',
    name: () => t('Bought a little at a time'), says: () => t('The same dollar amount every day, week or month between two days. Shows what the coins would have cost on average, day by day, and what they are worth now.'), opts: { every: { kind: 'pick', label: () => t('A buy every'), start: '7', of: () => [['1', t('Day')], ['7', t('Week')], ['30', t('Month')]] } },
    build(c) {
      const b = buys(c); if (!b || !c.days) return; const a = b.at[0]!, n = b.mean.length, step = Math.max(1, Math.floor(n / 300)), pts: Pt[] = []; for (let i = 0; i < n; i += step) pts.push(c.at(c.timeOf(a + i), b.mean[i]!)); const cost = b.mean[n - 1]!, end = c.timeOf(a + n - 1); pts.push(c.at(end, cost)); c.line(pts); c.level(cost, end, c.last, { dash: [5, 4], mark: undefined }); const now = c.days.c[c.days.n - 1]!, gain = now / cost - 1; c.line([c.at(c.last, cost), c.at(c.last, now)], { ink: gain >= 0 ? 'good' : 'bad', w: 2 }); c.text({ x: c.pr.x(c.last) + 6, y: (c.pr.y(cost) + c.pr.y(now)) / 2 }, changeText(gain), { must: true, look: { ink: gain >= 0 ? 'good' : 'bad' } }); c.dot(c.at(c.timeOf(a), b.mean[0]!), 3.5); c.dot(c.at(end, cost), 3.5);
    },
    figures(c) { const b = buys(c); if (!b || !c.days) return []; const cost = b.paid / b.coins, now = c.days.c[c.days.n - 1]!, once = now / c.days.c[b.at[0]!]!; return [figure(t('Buys'), String(b.paid)), figure(t('Average price'), money(cost)), figure(t('Worth now'), `${multipleText(now / cost)} · ${changeText(now / cost - 1)}`), figure(t('All at once on the first day'), `${multipleText(once)} · ${changeText(once - 1)}`)]; },
  },
  {
    id: 'ladder', family: 'project', points: [1, 24], ruler: 'none', look: { width: 1, color: 'purple' }, steps: () => [t('The next buy')], glyph: '<path d="M4 7h5M7 12h5M10 17h5"/><path d="M3 12.5h18" stroke-dasharray="2 2"/>',
    name: () => t('Average of several buys'), says: () => t('Prices you bought at, the same dollar amount each. Shows their average and your gain or loss.'),
    build(c) { let coins = 0; for (const [i, q] of c.a.entries()) { coins += 1 / q.p; c.dot(c.q[i]!, 4); c.line([{ x: c.q[i]!.x - 12, y: c.q[i]!.y }, { x: c.q[i]!.x + 12, y: c.q[i]!.y }], { w: 1.6 }); } const mean = c.n / coins, from = Math.min(...c.a.map(q => q.t)); c.level(mean, from, c.t1, { w: 2, dash: [6, 4] }); c.text({ x: Math.max(0, c.pr.x(from)) + 4, y: c.pr.y(mean) - 9 }, `${t('Average')} ${money(mean)}`, { must: true }); },
    figures(c) { let coins = 0; for (const q of c.a) coins += 1 / q.p; const mean = c.n / coins, out = [figure(t('Buys'), String(c.n)), figure(t('Average price'), money(mean))]; if (c.days?.n) { const now = c.days.c[c.days.n - 1]!; out.push(figure(t('Now'), changeText(now / mean - 1), now >= mean ? 'ok' : 'no'), figure(t('Needed to break even'), now >= mean ? t('Nothing') : changeText(mean / now - 1))); } return out; },
  },
];
function result(c: Ctx): { hit: number; over: boolean; best: number } | null {
  const days = c.days; if (!days) return null; const [a, b] = [c.a[0]!, c.a[1]!], d0 = c.day(a.t), d1 = Math.min(days.n - 1, Math.floor((b.t - days.from) / DAY)), up = b.p >= a.p; if (d0 >= days.n - 1) return null; let best = up ? 0 : Infinity;
  for (let i = d0 + 1; i <= d1; i++) { best = up ? Math.max(best, days.h[i]!) : Math.min(best, days.l[i]!); if (up ? days.h[i]! >= b.p : days.l[i]! <= b.p) return { hit: i, over: false, best }; } return { hit: -1, over: b.t < days.from + days.n * DAY, best };
}
function usual(c: Ctx): { p: number; at: number[]; rows: number[][] } | null {
  const days = c.days; if (!days) return null; const d = c.day(c.a[0]!.t), n = Number(c.opt('ahead', '365')); if (d < n + 60) return null; return c.memo(`usual|${n}`, () => { const at = steps(n); return { p: days.c[d]!, at, rows: at.map(k => reach(days, k, d, CONE)) }; });
}
interface Similar { readonly found: readonly { from: number; like: number }[]; readonly n: number; readonly t: number; readonly p: number; readonly at: readonly number[]; readonly middle: readonly number[]; readonly any: readonly number[]; readonly base: number }
function similar(c: Ctx): Similar | null {
  const days = c.days; if (!days || c.n < 2) return null; const a = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), b = c.day(Math.max(c.a[0]!.t, c.a[1]!.t)), n = b - a + 1, most = c.opt('count', 12);
  return c.memo(`similar|${most}`, () => {
    // What followed a match must itself be over before this stretch starts, or it would be made of the very days it is held against.
    const found = analogs(days, a, b, most * 3).filter(f => f.from + 2 * n <= a).slice(0, most); if (found.length < 4) return null; const at = steps(n), mid = (s: number[]): number => { s.sort((x, y) => x - y); return s[s.length >> 1]!; };
    let up = 0, all = 0; for (let i = 0; i + n <= a; i++) { all++; if (days.c[i + n]! > days.c[i]!) up++; }
    return { found, n, t: c.timeOf(b), p: days.c[b]!, at, middle: at.map(d => mid(found.map(f => Math.log(days.c[f.from + n - 1 + d]! / days.c[f.from + n - 1]!)))), any: at.map(d => reach(days, d, a, [0.5])[0]!), base: all ? up / all : NaN };
  });
}

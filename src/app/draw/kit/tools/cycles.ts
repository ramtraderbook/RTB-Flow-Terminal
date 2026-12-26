import { DAY, type Days } from '../../../macro/candles.ts';
import { pullOf, type Turn } from '../../../macro/turns.ts';
import type { Ctx } from '../context.ts';
import { random } from '../stats.ts';
import type { Tool } from '../tool.ts';
import { changeText, dayWords, figure, lasted, shareText, t, tc, tn } from '../words.ts';
import { nextOf } from './fib.ts';

/** The highest share of turns' weight a rhythm of any length between a fortieth and a third of the stretch gathers at one point of its circle. */
export function rhythmOf(at: readonly number[], weight: readonly number[], span: number): { days: number; first: number; score: number } {
  let best = { days: span / 3, first: 0, score: -1 }; const all = weight.reduce((s, w) => s + w, 0); if (!all || at.length < 3) return best;
  for (let f = 3; f <= 40; f += 0.25) { let x = 0, y = 0; const k = 2 * Math.PI * f / span; for (let i = 0; i < at.length; i++) { x += weight[i]! * Math.cos(k * at[i]!); y += weight[i]! * Math.sin(k * at[i]!); } const score = Math.hypot(x, y) / all; if (score > best.score) { const w = Math.atan2(y, x), days = span / f; best = { days, first: ((w / (2 * Math.PI)) * days + days) % days, score }; } } return best;
}
/** How often the best rhythm of the same gaps in another order is as good as this one's: the search for the best is in the comparison too. */
export function rhythmLuck(at: readonly number[], weight: readonly number[], span: number, score: number, tries = 120): number {
  const rnd = random(20261222), gaps = at.slice(1).map((x, i) => x - at[i]!); let n = 0;
  for (let k = 0; k < tries; k++) { const g = [...gaps], w = [...weight]; for (const s of [g, w]) for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [s[i], s[j]] = [s[j]!, s[i]!]; } const b: number[] = [at[0]!]; for (const x of g) b.push(b[b.length - 1]! + x); if (rhythmOf(b, w, span).score >= score) n++; } return n / tries;
}
interface Rhythm { readonly turns: readonly Turn[]; readonly from: number; readonly to: number; readonly days: number; readonly first: number; readonly score: number; readonly luck: number }
function rhythm(c: Ctx): Rhythm | null {
  const days = c.days; if (!days || c.n < 2) return null; const a = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), b = c.day(Math.max(c.a[0]!.t, c.a[1]!.t)), which = c.opt('which', 'low'); if (b - a < 60) return null;
  return c.memo(`rhythm|${which}`, () => { let q: Turn[] = []; for (const size of [0.12, 0.2, 0.3, 0.45, 0.7]) { q = c.env.turns.filter(x => x.day >= a && x.day <= b && x.size >= size && (which === 'both' || x.side === which)); if (q.length <= 30) break; } if (q.length < 4) return null; const at = q.map(x => x.day - a), w = q.map(x => pullOf(x.size)), r = rhythmOf(at, w, b - a); return { turns: q, from: a, to: b, ...r, luck: c.draft ? NaN : rhythmLuck(at, w, b - a, r.score) }; });
}
/** What the price had done `within` days after a day, or NaN where that has not come yet. */
const after = (days: Days, d: number, within: number): number => d >= 0 && d + within < days.n ? days.c[d + within]! / days.c[d]! - 1 : NaN;

export const CYCLES: readonly Tool[] = [
  {
    id: 'cyclic', family: 'cycles', points: 2, ruler: 'none', look: { width: 1, color: 'blue' }, tested: 'time', auto: 'swing', steps: () => [t('One turn'), t('The next one like it')], glyph: '<path d="M4 4v16M9.3 4v16M14.6 4v16M20 4v16"/>',
    name: () => t('Even steps'), says: () => t('Marks the same time step across the chart. The card counts turns that fell on those lines, compared with what other days would catch.'), opts: { back: { kind: 'switch', label: () => t('Backwards too'), start: false } },
    build(c) { const a = Math.min(c.a[0]!.t, c.a[1]!.t), u = Math.abs(c.a[1]!.t - c.a[0]!.t); if (u < DAY / 2) return; const first = c.opt('back', false) ? Math.ceil((c.t0 - a) / u) : 0, step = Math.max(1, Math.ceil(4 / Math.max(0.01, c.pr.x(a + u) - c.pr.x(a)))); for (let k = Math.max(first, Math.ceil((c.t0 - a) / u)); a + k * u <= c.t1; k++) if (k % step === 0) c.upright(a + k * u, k === 0 || k === 1 ? { w: 1.6 } : { alpha: 0.75 }); },
    figures(c) { const a = Math.min(c.a[0]!.t, c.a[1]!.t), u = Math.abs(c.a[1]!.t - c.a[0]!.t); return [figure(t('One step'), lasted(u / DAY)), ...(u >= DAY ? nextOf(c, [a + (Math.floor((c.last - a) / u) + 1) * u]) : [])]; },
  },
  {
    id: 'arches', family: 'cycles', points: 2, ruler: 'none', look: { width: 1, color: 'blue' }, tested: 'time', auto: 'swing', steps: () => [t('One low'), t('The next one')], glyph: '<path d="M2 14.5a5 5 0 0 1 10 0 5 5 0 0 1 10 0"/><path d="M2 14.5h20"/>',
    name: () => t('Time arches'), says: () => t('Arches of one length side by side along the bottom of the chart, from low to low.'),
    build(c) {
      const a = Math.min(c.a[0]!.t, c.a[1]!.t), u = Math.abs(c.a[1]!.t - c.a[0]!.t), wide = c.pr.x(a + u) - c.pr.x(a), foot = c.pr.h - 2; if (u < DAY / 2 || wide < 5) return; const tall = Math.min(wide / 2, c.pr.h * 0.42);
      for (let k = Math.floor((c.t0 - a) / u); a + k * u <= c.t1; k++) { const x0 = c.pr.x(a + k * u); c.line(Array.from({ length: 29 }, (_, i) => { const w = Math.PI * i / 28; return { x: x0 + wide / 2 - wide / 2 * Math.cos(w), y: foot - tall * Math.sin(w) }; }), k === 0 ? { w: 1.8 } : { alpha: 0.8 }); c.line([{ x: x0, y: foot - 10 }, { x: x0, y: foot + 40 }], { mark: 'time' }); }
    },
    figures(c) { const a = Math.min(c.a[0]!.t, c.a[1]!.t), u = Math.abs(c.a[1]!.t - c.a[0]!.t); return [figure(t('One arch'), lasted(u / DAY)), ...(u >= DAY ? nextOf(c, [a + (Math.floor((c.last - a) / u) + 1) * u]) : [])]; },
  },
  {
    id: 'sine', family: 'cycles', points: 2, look: { width: 2, color: 'blue' }, auto: 'swing', steps: () => [t('A low'), t('The high after it')], glyph: '<path d="M3 17c3 0 3-10 6-10s3 10 6 10 3-10 6-10"/>',
    name: () => t('Sine wave'), says: () => t('Repeats a swing from low to high across the chart, showing where the market followed it and where it did not.'),
    build(c) { const [a, b] = [c.a[0]!, c.a[1]!], u = b.t - a.t; if (Math.abs(u) < DAY / 2) return; const from = c.t0, to = c.t1, n = Math.min(900, Math.max(60, Math.ceil(c.pr.w / 3))); c.line(Array.from({ length: n + 1 }, (_, i) => { const x = from + (to - from) * i / n; return c.at(x, c.mix(a.p, b.p, 0.5 - 0.5 * Math.cos(Math.PI * (x - a.t) / u))); })); },
    figures(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], u = Math.abs(b.t - a.t), out = [figure(t('Low to low'), lasted(2 * u / DAY))]; if (!c.days || u < DAY) return out; let n = 0, all = 0; const step = Math.max(1, Math.round(u / DAY / 4)); for (let i = c.day(Math.max(a.t, b.t)); i + step < c.days.n; i += step) { const on = (k: number): number => -Math.cos(Math.PI * (c.timeOf(k) - a.t) / (b.t - a.t)) * Math.sign(b.p - a.p), way = on(i + step) - on(i); if (Math.abs(way) < 0.2) continue; all++; if (way > 0 === c.days.c[i + step]! > c.days.c[i]!) n++; }
      if (all > 3) out.push(figure(t('Moved with the wave since'), t('{pct} of the time', { pct: shareText(n / all) }), n / all > 0.65 ? 'ok' : n / all < 0.5 ? 'no' : 'near')); return out;
    },
  },
  {
    id: 'again', family: 'cycles', points: 1, ruler: 'none', look: { width: 1, color: 'blue' }, tested: 'time', auto: 'point', steps: () => [t('The day')], glyph: '<path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4"/><path d="M12 13v5M9.5 15.5h5"/>',
    name: () => t('Same day, other years'), says: () => t('Marks the same day in other years, or the same point in other four-year stretches, and shows what followed each time.'),
    opts: { every: { kind: 'pick', label: () => t('Every'), start: '1', of: () => [['1', tn(1, '{n} year', '{n} years')], ['4', tn(4, '{n} year', '{n} years')]] }, within: { kind: 'pick', label: () => t('What followed'), start: '365', of: () => [['30', tn(30, '{n} day', '{n} days')], ['90', tn(90, '{n} day', '{n} days')], ['365', tn(1, '{n} year', '{n} years')]] } },
    build(c) { for (const x of years(c)) { c.upright(x.t, x.k === 0 ? { w: 1.6 } : { alpha: 0.75, dash: [4, 3] }); if (x.d < 0) continue; const q = c.at(x.t, c.days!.c[x.d]!), v = after(c.days!, x.d, Number(c.opt('within', '365'))); c.dot(q, 3.5); if (Number.isFinite(v)) c.text({ x: q.x + 7, y: q.y }, changeText(v), { look: { ink: v >= 0 ? 'good' : 'bad' } }); } },
    figures(c) { const within = Number(c.opt('within', '365')), all = years(c).filter(x => x.d >= 0).map(x => ({ x, v: after(c.days!, x.d, within) })), done = all.filter(z => Number.isFinite(z.v)); return [figure(t('Up afterwards'), t('{n} of {of}', { n: done.filter(z => z.v > 0).length, of: done.length })), ...all.slice(-12).map(z => figure(dayWords(z.x.t), Number.isFinite(z.v) ? changeText(z.v) : t('not over yet')))]; },
  },
  {
    id: 'rhythm', family: 'cycles', points: 2, ruler: 'none', look: { width: 1, color: 'blue' }, tested: 'time', auto: 'range', steps: () => [t('Where the stretch starts'), t('Where it ends')], glyph: '<path d="M2 12h3l2-6 3 12 3-12 3 12 2-6h4"/>',
    name: () => t('Find the rhythm'), says: () => t('Drag over a stretch. It tries every length of time to find the one the turns fit best, then shows how often shuffled turns find one as good.'), opts: { which: { kind: 'pick', label: () => t('Turns'), start: 'low', of: () => [['low', t('Lows')], ['high', t('Highs')], ['both', tc('Both', 'highs and lows')]] } },
    build(c) {
      const r = rhythm(c), x0 = c.pr.x(Math.min(c.a[0]!.t, c.a[1]!.t)), x1 = c.pr.x(Math.max(c.a[0]!.t, c.a[1]!.t)); c.fill([{ x: x0, y: -9 }, { x: x1, y: -9 }, { x: x1, y: c.pr.h + 9 }, { x: x0, y: c.pr.h + 9 }], { alpha: 0.04, soft: true }); for (const x of [x0, x1]) c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }], { w: 1, alpha: 0.45 }); if (!r) return;
      const at = (k: number): number => c.timeOf(r.from) + (r.first + k * r.days) * DAY, last = Math.ceil((r.to - r.from - r.first) / r.days) + 3; for (let k = 0; k <= last; k++) { const x = at(k); c.upright(x, x > c.timeOf(r.to) ? { dash: [4, 4], w: 1.6 } : { alpha: 0.8 }); } for (const q of r.turns) c.dot(c.at(c.timeOf(q.day), q.p), 4, { alpha: 0.9 }, true);
    },
    figures(c) { const r = rhythm(c); if (!r) return [figure(t('Turns here'), t('Too few to say'))]; const at = c.timeOf(r.from) + r.first * DAY, u = r.days * DAY; return [figure(t('Every'), lasted(r.days)), figure(t('Turns that fit it'), tn(r.turns.length, '{pct} of {n} turn', '{pct} of {n} turns', { pct: shareText(r.score) })), ...(Number.isFinite(r.luck) ? [figure(t('Shuffled turns find one as good'), t('{pct} of the time', { pct: shareText(r.luck) }), r.luck < 0.05 ? 'ok' : r.luck > 0.3 ? 'no' : 'near')] : []), ...nextOf(c, [at + (Math.floor((c.last - at) / u) + 1) * u])]; },
  },
];
function years(c: Ctx): { t: number; k: number; d: number }[] {
  const every = Number(c.opt('every', '1')), base = new Date(c.a[0]!.t), out: { t: number; k: number; d: number }[] = [], days = c.days; if (!days) return [{ t: c.a[0]!.t, k: 0, d: -1 }];
  for (let k = -30; k <= 3; k++) { const at = Date.UTC(base.getUTCFullYear() + k * every, base.getUTCMonth(), base.getUTCDate(), 12); if (at < days.from) continue; const d = Math.floor((at - days.from) / DAY); out.push({ t: at, k, d: d < days.n ? d : -1 }); if (d >= days.n) break; } return out;
}

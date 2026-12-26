import { DAY } from '../../../macro/candles.ts';
import { evidenceSteps, pullbacksOf } from '../../../macro/pullbacks.ts';
import type { Anchor } from '../../model.ts';
import type { Pt } from '../../geometry.ts';
import type { Ctx, PriceAt } from '../context.ts';
import { nearOf, zigzag } from '../stats.ts';
import { levelsOf, shareOf, type Opt, type Tool } from '../tool.ts';
import { atEnd, dayWords, figure, lasted, money, names, over, t, tc, tn } from '../words.ts';

const levels = (start: string, label = (): string => tc('Levels', 'of a drawing')): Opt => ({ kind: 'levels', label, start });
const RETRACE = '0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618', RUN = '0, 0.382, 0.618, 1, 1.618, 2.618', STEP: readonly number[] = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
const HALF = Math.PI / 2, PHI = (1 + Math.sqrt(5)) / 2;
const move = (): readonly string[] => [t('Where the move starts'), t('Where it ends')], three = (): readonly string[] => [...move(), t('Where the next one starts')];

/** How far this coin gave back moves at least half as large as this one, in the same direction, before price went past their end again. */
function backs(c: Ctx): number[] {
  const [a, b] = c.a; if (!c.days || !a || !b) return []; const up = b.p > a.p, size = Math.abs(Math.log(b.p / a.p)); if (!(size > 0.02)) return [];
  return c.memo(`backs|${up}|${c.growth}`, () => pullbacksOf(c.days!.h, c.days!.l, up, Math.max(0.05, size * 0.15), c.growth ? 'growth' : 'price').filter(p => !p.open && p.size >= size * 0.5 && p.back < 1).map(p => p.back).sort((x, y) => x - y));
}
const at = (s: readonly number[], q: number): number => s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]!;
/** Points on an ellipse whose size is set in the drawing's own time and price, so it stays the same drawing at every zoom. */
const round = (uv: (u: number, v: number) => Pt, r: number, from: number, to: number, cu = 0, cv = 0): Pt[] => { const n = Math.max(12, Math.round(56 * Math.abs(to - from) / (2 * Math.PI))); return Array.from({ length: n + 1 }, (_, i) => { const w = from + (to - from) * i / n; return uv(cu + Math.SQRT2 * r * Math.cos(w), cv + Math.SQRT2 * r * Math.sin(w)); }); };

/**
 * Where the shares of many moves fall on nearly the same price: each of the coin's last large moves in a stretch gives its 0.382, 0.5 and 0.618,
 * and the prices with the most of them near each other are shown with how many a random price of that range has near it.
 */
export function piles(c: Ctx, most: number): { p: number; n: number; luck: number; of: number }[] {
  const days = c.days; if (!days || c.a.length < 2) return []; const d0 = c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), d1 = c.day(Math.max(c.a[0]!.t, c.a[1]!.t));
  return c.memo(`piles|${most}|${c.growth}`, () => {
    const z = zigzag(c.env.turns, 0.15, d0, d1), all: { p: number; leg: number }[] = [], near = nearOf(days); if (z.length < 3) return [];
    // Every pair of a low and a high, not only neighbours: a level of the great move counts beside those of the small ones inside it.
    for (let i = 0; i < z.length; i++) for (let j = i + 1; j < z.length; j++) { if (z[i]!.side === z[j]!.side || Math.abs(Math.log(z[j]!.p / z[i]!.p)) < 0.2 || j - i > 5) continue; for (const v of [0.382, 0.5, 0.618]) all.push({ p: c.mix(z[j]!.p, z[i]!.p, v), leg: i * 1000 + j }); }
    if (all.length < 6) return []; const marks = all.map(x => ({ v: Math.log(x.p), leg: x.leg })).sort((x, y) => x.v - y.v), of = new Set(marks.map(x => x.leg)).size, seen = new Set<number>();
    /** How many different moves have a mark near a price, of those still `left` (in order). */
    const count = (v: number, left: readonly { v: number; leg: number }[]): number => { let lo = 0, hi = left.length; while (lo < hi) { const m = lo + hi >> 1; if (left[m]!.v < v - near) lo = m + 1; else hi = m; } seen.clear(); for (let i = lo; i < left.length && left[i]!.v <= v + near; i++) seen.add(left[i]!.leg); return seen.size; };
    let luck = 0; const lo = marks[0]!.v, hi = marks[marks.length - 1]!.v; for (let i = 0; i < 400; i++) luck += count(lo + (hi - lo) * (i + 0.5) / 400, marks) / 400;
    let left = marks; const out: { p: number; n: number; luck: number; of: number }[] = [];
    while (out.length < most && left.length) { let best = left[0]!.v, n = 0; for (const x of left) { const k = count(x.v, left); if (k > n) { n = k; best = x.v; } } if (n < 3) break; const group = left.filter(x => Math.abs(x.v - best) <= near), v = group.reduce((q, x) => q + x.v, 0) / group.length; out.push({ p: Math.exp(v), n, luck, of }); left = left.filter(x => Math.abs(x.v - v) > near * 2); }
    return out;
  });
}

export const FIB: readonly Tool[] = [
  {
    id: 'fibo', family: 'fib', points: 2, runs: true, look: { width: 1, color: 'amber' }, tested: 'price', auto: 'swing', steps: move, glyph: '<path d="M3 5h18M3 10h18M3 14h18M3 19h18"/><path d="M5 19 19 5" stroke-dasharray="2 2"/>',
    name: () => t('Fibonacci retracement'), says: () => t('The shares of a move people watch. Marks on the left show how much this coin actually gave back after earlier moves of that size, so you can see if they gather at the lines.'),
    opts: { levels: levels(RETRACE), own: { kind: 'switch', label: () => t('Where this coin’s own moves turned'), start: true }, fill: { kind: 'switch', label: () => t('Fill between the lines'), start: true } },
    build(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], t0 = Math.min(a.t, b.t), t1 = c.d.extendRight ? c.t1 : Math.max(a.t, b.t), price = (v: number): number => c.mix(b.p, a.p, v), all = levelsOf(c.opt('levels', RETRACE)), x0 = Math.max(0, c.pr.x(t0));
      if (c.opt('fill', true)) for (let i = 0; i + 1 < all.length; i++) c.between(() => price(all[i]!), () => price(all[i + 1]!), t0, t1, { alpha: all[i]! >= 0.5 && all[i + 1]! <= 0.65 ? 0.13 : i % 2 ? 0.03 : 0.055 });
      c.line([c.q[0]!, c.q[1]!], { w: 1, dash: [4, 4], alpha: 0.7 }); for (const v of all) { const p = price(v); if (!(p > 0)) continue; c.level(p, t0, t1, v === 0 || v === 1 ? { w: 1.6 } : {}); c.text({ x: x0 + (c.opt('own', true) ? 26 : 4), y: c.pr.y(p) - 8 }, `${shareOf(v)} · ${money(p)}`); }
      if (c.opt('own', true)) for (const v of backs(c)) { const y = c.pr.y(price(v)); c.line([{ x: x0 + 2, y }, { x: x0 + 20, y }], { w: 2, alpha: 0.42, ink: 'ink', soft: true }); }
    },
    figures(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], s = backs(c), size = Math.abs(Math.log(b.p / a.p)); if (!c.days || s.length < 4) return [figure(t('Earlier moves like this'), t('Too few to say'))];
      const list = levelsOf(c.opt('levels', RETRACE)), e = c.slowly('luck', `${c.growth}|${list.join()}`, () => evidenceSteps(c.days!.h, c.days!.l, c.days!.c, b.p > a.p, size, c.growth ? 'growth' : 'price', list));
      if (!e) return [figure(t('Earlier moves like this'), tn(s.length, '{n} move', '{n} moves')), figure(t('Turned at one of these lines'), t('counting')), figure(t('By chance'), t('counting')), figure(t('Half of them gave back'), `${shareOf(at(s, 0.25))} – ${shareOf(at(s, 0.75))}`)];
      return [figure(t('Earlier moves like this'), tn(e.n, '{n} move', '{n} moves')), figure(t('Turned at one of these lines'), t('{n} of {of}', { n: e.at, of: e.n })), figure(t('By chance'), t('{n} ({low} to {high})', { n: Math.round(e.chance), low: Math.round(e.low), high: Math.round(e.high) }), e.at > e.high ? 'ok' : e.at < e.low ? 'no' : 'near'), figure(t('Half of them gave back'), `${shareOf(at(s, 0.25))} – ${shareOf(at(s, 0.75))}`)];
    },
  },
  {
    id: 'ownback', family: 'fib', points: 2, runs: true, look: { width: 1, color: 'purple' }, tested: 'price', auto: 'swing', steps: move, glyph: '<path d="M3 6h18M3 18h18"/><path d="M3 10h18v5H3z" fill="currentColor" fill-opacity=".25"/><path d="M5 18 19 6" stroke-dasharray="2 2"/>',
    name: () => t('This coin’s own levels'), says: () => t('Fibonacci retracement without the famous numbers: the band where half of this coin’s pullbacks after similar moves ended, and the depth only one in ten went past.'),
    build(c) {
      const [a, b] = [c.a[0]!, c.a[1]!], s = backs(c), t0 = Math.min(a.t, b.t), t1 = c.d.extendRight ? c.t1 : Math.max(a.t, b.t), price = (v: number): number => c.mix(b.p, a.p, v), x0 = Math.max(0, c.pr.x(t0)) + 4; c.line([c.q[0]!, c.q[1]!], { w: 1, dash: [4, 4], alpha: 0.7 });
      for (const v of [0, 1]) c.level(price(v), t0, t1, { alpha: 0.6 }); if (s.length < 4) { over(c, c.q[0]!, c.q[1]!, t('Too few earlier moves like this')); return; }
      const [lo, mid, hi, deep] = [at(s, 0.25), at(s, 0.5), at(s, 0.75), at(s, 0.9)]; c.between(() => price(lo), () => price(hi), t0, t1, { alpha: 0.16 });
      for (const [v, words, look] of [[lo, t('a quarter turned by {share}', { share: shareOf(lo) }), {}], [mid, t('half by {share}', { share: shareOf(mid) }), { w: 2 }], [hi, t('three quarters by {share}', { share: shareOf(hi) }), {}], [deep, t('nine in ten by {share}', { share: shareOf(deep) }), { dash: [4, 4] }]] as const) { c.level(price(v), t0, t1, look); c.text({ x: x0, y: c.pr.y(price(v)) - 8 }, `${words} · ${money(price(v))}`); }
    },
    figures(c) { const s = backs(c); return [figure(t('Earlier moves like this'), tn(s.length, '{n} move', '{n} moves')), ...(s.length > 3 ? [figure(t('The middle move gave back'), shareOf(at(s, 0.5)))] : [])]; },
  },
  {
    id: 'piles', family: 'fib', points: 2, look: { width: 1, color: 'amber' }, tested: 'price', auto: 'range', steps: () => [t('Where the stretch starts'), t('Where it ends')], glyph: '<path d="M3 6.75h9M3 8.25h12M3 9.75h7M3 15.75h10M3 17.25h6"/><path d="M15 8.25h6M13 15.75h8" stroke-dasharray="2 2"/>',
    name: () => t('Where levels pile up'), says: () => t('Draws retracements of every large move in a stretch at once and keeps only the prices where many line up, compared with how many would by chance.'), opts: { count: { kind: 'number', label: () => t('Prices'), start: 4, min: 1, max: 8, step: 1 } },
    build(c) {
      const from = Math.min(c.a[0]!.t, c.a[1]!.t), to = Math.max(c.a[0]!.t, c.a[1]!.t), x0 = c.pr.x(from), x1 = c.pr.x(to), all = piles(c, c.opt('count', 4)), near = c.days ? nearOf(c.days) : 0.02;
      c.line([{ x: x0, y: -9 }, { x: x0, y: c.pr.h + 9 }], { w: 1, alpha: 0.5 }); c.line([{ x: x1, y: -9 }, { x: x1, y: c.pr.h + 9 }], { w: 1, alpha: 0.5 });
      for (const x of all) { c.between(() => x.p * Math.exp(-near), () => x.p * Math.exp(near), from, c.t1, { alpha: 0.05 + 0.2 * Math.min(1, x.n / 10) }); c.level(x.p, from, c.t1, { alpha: 0.9 }); c.text({ x: Math.min(c.pr.w - 6, Math.max(x1, 0) + 6), y: c.pr.y(x.p) - 9 }, `${money(x.p)} · ${tn(x.n, '{n} move', '{n} moves')}`, { align: x1 + 150 > c.pr.w ? 'right' : 'left' }); }
    },
    figures(c) { const all = piles(c, c.opt('count', 4)); return all.length ? all.map(x => figure(money(x.p), t('{n} of {of} moves (by chance: {luck})', { n: x.n, of: x.of, luck: x.luck.toFixed(1) }))) : [figure(t('Large moves here'), t('Too few to say'))]; },
  },
  {
    id: 'fibext', family: 'fib', points: 3, runs: true, look: { width: 1, color: 'amber' }, tested: 'price', auto: 'turns', steps: three, glyph: '<path d="M3.5 18.5 8.5 9.5l3 5"/><path d="M11.5 14.5h9M11.5 10h9M11.5 5.5h9"/>',
    name: () => t('Fibonacci extension'), says: () => t('Extends the length of one move from where the next one starts.'), opts: { levels: levels(RUN) },
    build(c) {
      const [a, b, x] = c.a; if (!a || !b) return; c.line(c.q, { w: 1, dash: [4, 4], alpha: 0.8 }); if (!x) return; const t1 = c.d.extendRight ? c.t1 : x.t + Math.max(Math.abs(b.t - a.t), Math.abs(x.t - b.t));
      for (const v of levelsOf(c.opt('levels', RUN))) { const p = c.g(c.f(x.p) + (c.f(b.p) - c.f(a.p)) * v); if (!(p > 0)) continue; c.level(p, x.t, t1, v === 1 ? { w: 1.6 } : {}); c.text({ x: Math.max(0, c.pr.x(x.t)) + 4, y: c.pr.y(p) - 8 }, `${shareOf(v)} · ${money(p)}`); } names(c, ['A', 'B', 'C']);
    },
  },
  {
    id: 'fibchannel', family: 'fib', points: 3, look: { width: 1, color: 'amber' }, runs: true, tested: 'price', auto: 'turns', steps: () => [t('Where the line starts'), t('Where it ends'), t('How wide the channel is')], glyph: '<path d="M3 18 18 9M3 14l18-11M3 10 15 3" /><path d="M3 21 21 11" stroke-dasharray="2 2"/>',
    name: () => t('Fibonacci channel'), says: () => t('Parallel lines at shares of a channel’s width.'), opts: { levels: levels(RUN) },
    build(c) {
      const [a, b, x] = c.a; if (!a || !b || a.t === b.t) return; const base = c.through(a, b); if (!x) { c.curve(base, a.t, b.t); return; } const w = c.f(x.p) - c.f(base(x.t)), t0 = Math.min(a.t, b.t), t1 = c.d.extendRight ? c.t1 : Math.max(a.t, b.t);
      for (const v of levelsOf(c.opt('levels', RUN))) { const p: PriceAt = z => c.g(c.f(base(z)) + v * w); c.curve(p, t0, t1, v === 0 || v === 1 ? { w: 1.6 } : { alpha: 0.85 }); atEnd(c, p, t1, shareOf(v)); }
    },
  },
  {
    id: 'fibzones', family: 'fib', points: 2, ruler: 'none', look: { width: 1, color: 'amber' }, tested: 'time', auto: 'swing', steps: () => [t('The day to count from'), t('How long one step is')], glyph: '<path d="M4 4v16M6.5 4v16M9 4v16M13 4v16M20 4v16"/>',
    name: () => t('Fibonacci time zones'), says: () => t('Marks 1, 2, 3, 5, 8, 13 steps and so on after a day. The card counts how many turns fell on them, compared with what other days would catch.'),
    build(c) { const [a, b] = [c.a[0]!, c.a[1]!], u = b.t - a.t; if (!u) return; for (const n of STEP) { const x = a.t + n * u; c.upright(x, n < 2 ? { w: 1.6 } : {}); c.text({ x: c.pr.x(x) + 4, y: c.pr.h - 12 }, String(n)); } c.line([c.q[0]!, c.q[1]!], { w: 1, dash: [3, 3], alpha: 0.7 }); },
    figures: c => [figure(t('One step'), lasted(Math.abs(c.a[1]!.t - c.a[0]!.t) / DAY)), ...next(c, STEP.map(n => c.a[0]!.t + n * (c.a[1]!.t - c.a[0]!.t)))],
  },
  {
    id: 'fibtime', family: 'fib', points: 3, ruler: 'none', look: { width: 1, color: 'amber' }, tested: 'time', auto: 'turns', steps: three, glyph: '<path d="M3.5 19 7.5 8l4 8"/><path d="M11.5 5v16M14.5 5v16M17.5 5v16M20.5 5v16" stroke-dasharray="2 2"/>',
    name: () => t('Fibonacci time extension'), says: () => t('Extends one move’s time span from where the next one starts.'), opts: { levels: levels('0.382, 0.618, 1, 1.382, 1.618, 2, 2.618') },
    build(c) { const [a, b, x] = c.a; c.line(c.q, { w: 1, dash: [4, 4], alpha: 0.8 }); if (!a || !b || !x) return; for (const v of levelsOf(c.opt('levels', '0.382, 0.618, 1, 1.382, 1.618, 2, 2.618'))) { const z = x.t + (b.t - a.t) * v; c.upright(z, v === 1 ? { w: 1.6 } : {}); c.text({ x: c.pr.x(z) + 4, y: c.pr.h - 12 }, shareOf(v)); } names(c, ['A', 'B', 'C']); },
    figures: c => c.a.length < 3 ? [] : next(c, levelsOf(c.opt('levels', '0.382, 0.618, 1, 1.382, 1.618, 2, 2.618')).map(v => c.a[2]!.t + (c.a[1]!.t - c.a[0]!.t) * v)),
  },
  {
    id: 'fibfan', family: 'fib', points: 2, look: { width: 1, color: 'amber' }, tested: 'price', auto: 'swing', steps: move, glyph: '<path d="M4 20 20 4M4 20 20 9M4 20l16-5M4 20 15 4M4 20 9 4"/>',
    name: () => t('Fibonacci fan'), says: () => t('Lines from a move’s start through shares of its height and its length.'), opts: { levels: levels('0.25, 0.382, 0.5, 0.618, 0.75, 1'), grid: { kind: 'switch', label: () => t('Grid'), start: false } },
    build(c) {
      const [a, b] = [c.a[0]!, c.a[1]!]; if (a.t === b.t) return; const uv = c.uv(a, b), all = levelsOf(c.opt('levels', '0.25, 0.382, 0.5, 0.618, 0.75, 1')).filter(v => v > 0);
      if (c.opt('grid', false)) for (const v of [0, ...all]) { c.line([uv(0, v), uv(1, v)], { alpha: 0.4, w: 1, soft: true }); c.line([uv(v, 0), uv(v, 1)], { alpha: 0.4, w: 1, soft: true }); }
      const ray = (u: number, v: number, name: string): void => { const p = c.through(a, { t: a.t + (b.t - a.t) * u, p: c.mix(a.p, b.p, v) }); c.curve(p, a.t, b.t > a.t ? c.t1 : c.t0, u === 1 && v === 1 ? { w: 1.6 } : { alpha: 0.85 }); const q = uv(u, v); c.text({ x: q.x + 4, y: q.y - 7 }, name); };
      for (const v of all) { ray(1, v, shareOf(v)); if (v < 1) ray(v, 1, shareOf(v)); }
    },
  },
  {
    id: 'fibcircles', family: 'fib', points: 2, look: { width: 1, color: 'amber' }, tested: 'price', auto: 'swing', steps: () => [t('The centre'), t('A point on the circle')], glyph: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.5"/>',
    name: () => t('Fibonacci circles'), says: () => t('Rings at shares of a move, measured in its own time and price: they stay the same rings at every zoom.'), opts: { levels: levels('0.382, 0.618, 1, 1.618, 2.618') },
    build(c) { const uv = c.uv(c.a[0]!, c.a[1]!); c.line([c.q[0]!, c.q[1]!], { w: 1, dash: [4, 4], alpha: 0.7 }); for (const v of levelsOf(c.opt('levels', '0.382, 0.618, 1, 1.618, 2.618')).filter(x => x > 0)) { c.line(round(uv, v, 0, 2 * Math.PI), { mark: 'price', ...(v === 1 ? { w: 1.6 } : { alpha: 0.85 }) }); const q = uv(0, Math.SQRT2 * v); c.text({ x: q.x, y: q.y - 7 }, shareOf(v), { align: 'center' }); } },
  },
  {
    id: 'fibarcs', family: 'fib', points: 2, look: { width: 1, color: 'amber' }, tested: 'price', auto: 'swing', steps: move, glyph: '<path d="M3 21.5 11 9.5"/><path d="M11 5.5a4 4 0 0 1 0 8M11 2.5a7 7 0 0 1 0 14M11 21.5c7 0 10-6 10-12"/>',
    name: () => t('Fibonacci arcs'), says: () => t('Half rings after a move’s end at shares of its size: how far price may give back, getting smaller the longer it takes.'), opts: { levels: levels('0.236, 0.382, 0.5, 0.618, 0.786, 1') },
    build(c) { const uv = c.uv(c.a[0]!, c.a[1]!); c.line([c.q[0]!, c.q[1]!], { w: 1, dash: [4, 4], alpha: 0.7 }); for (const v of levelsOf(c.opt('levels', '0.236, 0.382, 0.5, 0.618, 0.786, 1')).filter(x => x > 0)) { c.line(round(uv, v, -HALF, HALF, 1, 1), { mark: 'price', ...(v === 1 ? { w: 1.6 } : { alpha: 0.85 }) }); const q = uv(1 + Math.SQRT2 * v, 1); c.text({ x: q.x + 4, y: q.y }, shareOf(v)); } },
  },
  {
    id: 'fibwedge', family: 'fib', points: 3, look: { width: 1, color: 'amber' }, auto: 'turns', steps: () => [t('The tip'), t('The end of one side'), t('The end of the other side')], glyph: '<path d="M2.35 20 19.35 4M2.35 20l18-3"/><path d="M7.35 15q3 2 2 4M12.35 10q5 4 3 8M19.35 4q4 8 1 13"/>',
    name: () => t('Fibonacci wedge'), says: () => t('Arcs between two lines from one turn, at shares of their length.'), opts: { levels: levels('0.236, 0.382, 0.5, 0.618, 0.786, 1') },
    build(c) {
      const [a, b, x] = c.a; if (!a || !b) return; c.line([c.q[0]!, c.q[1]!]); if (!x) return; c.line([c.q[0]!, c.q[2]!]); const f = (q: Anchor): [number, number] => [q.t - a.t, c.f(q.p) - c.f(a.p)], [ub, vb] = f(b), [ux, vx] = f(x);
      for (const v of levelsOf(c.opt('levels', '0.236, 0.382, 0.5, 0.618, 0.786, 1')).filter(z => z > 0)) { const pts = Array.from({ length: 25 }, (_, i) => { const w = HALF * i / 24, k = Math.cos(w) * v, m = Math.sin(w) * v; return c.at(a.t + ub * k + ux * m, c.g(c.f(a.p) + vb * k + vx * m)); }); c.line(pts, v === 1 ? { w: 1.6 } : { alpha: 0.85 }); c.text({ x: pts[12]!.x + 4, y: pts[12]!.y }, shareOf(v)); }
    },
  },
  {
    id: 'fibspiral', family: 'fib', points: 2, look: { width: 1, color: 'amber' }, auto: 'swing', steps: () => [t('The centre'), t('A point on the spiral')], glyph: '<path d="M10.5 12.93c0-1.5 2-1.5 2 0 0 2.5-4 2.5-4-.5 0-4 7-4 7 1 0 6.5-11 6-11-1.5C4.5 3.93 18.5 3.93 19.5 12.93"/>',
    name: () => t('Golden spiral'), says: () => t('Grows by 1.618 with every quarter turn. Mostly decorative.'), opts: { other: { kind: 'switch', label: () => t('Reverse direction'), start: false } },
    build(c) { const uv = c.uv(c.a[0]!, c.a[1]!), way = c.opt('other', false) ? -1 : 1; c.line([c.q[0]!, c.q[1]!], { w: 1, dash: [4, 4], alpha: 0.6 }); c.line(Array.from({ length: 220 }, (_, i) => { const w = -5 * Math.PI + i / 219 * 8 * Math.PI, r = Math.SQRT2 * PHI ** (w / HALF); return uv(r * Math.cos(Math.PI / 4 + way * w), r * Math.sin(Math.PI / 4 + way * w)); })); },
  },
];
/** The next of some days, for a card: its date and how far off it is. */
function next(c: Ctx, days: readonly number[]): ReturnType<typeof figure>[] { const now = c.last, s = days.filter(x => x > now).sort((a, b) => a - b)[0]; return s === undefined ? [] : [figure(tc('Next', 'the day that comes next'), `${dayWords(s)} · ${lasted((s - now) / DAY)}`)]; }
export { next as nextOf };

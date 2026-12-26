import { DAY } from '../../../macro/candles.ts';
import type { Anchor } from '../../model.ts';
import type { KitEnv } from '../hook.ts';
import type { Ctx, PriceAt } from '../context.ts';
import { narrowest, regression, shareWithin } from '../stats.ts';
import type { Tool } from '../tool.ts';
import { twoAndTwo } from '../auto.ts';
import { changeText, dayWords, figure, lasted, shareText, t, yearlyText } from '../words.ts';

const range = (c: Ctx): [number, number] => [c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), c.day(Math.max(c.a[0]!.t, c.a[1]!.t))];
const stretch = (): readonly string[] => [t('Where the stretch starts'), t('Where it ends')];
/** A straight line on the ruler from what it is at day `d0` and its slope a day. */
const lineFrom = (c: Ctx, d0: number, at: number, k: number): PriceAt => { const t0 = c.timeOf(d0); return x => c.g(at + k * (x - t0) / DAY); };

interface Fitted { readonly mid: PriceAt; readonly lo: PriceAt; readonly hi: PriceAt; readonly fit: number; readonly from: number; readonly to: number; readonly k: number; readonly said: number }
function fitted(c: Ctx): Fitted | null {
  if (!c.days) return null; const [a, b] = range(c), how = c.opt('width', 'most');
  return c.memo(`fitted|${how}|${c.growth}`, () => {
    const r = regression(c.days!, a, b, p => c.f(p)); if (!r) return null; let lo = -2 * r.spread, hi = 2 * r.spread, said = 0.954;
    if (how !== 'two') { const s = [...r.rest].sort((x, y) => x - y), cut = how === 'all' ? 0 : 0.05; lo = s[Math.floor(cut * (s.length - 1))]!; hi = s[Math.ceil((1 - cut) * (s.length - 1))]!; said = how === 'all' ? 1 : 0.9; }
    return { mid: lineFrom(c, a, r.at, r.k), lo: lineFrom(c, a, r.at + lo, r.k), hi: lineFrom(c, a, r.at + hi, r.k), fit: r.fit, from: a, to: b, k: r.k, said };
  });
}

/** The day a coin's first block was made, for the lines that count time in multiples since then. */
const BORN: Readonly<Record<string, number>> = { BTC: Date.UTC(2009, 0, 3), ETH: Date.UTC(2015, 6, 30), ZEC: Date.UTC(2016, 9, 28), SOL: Date.UTC(2020, 2, 16), DOGE: Date.UTC(2013, 11, 6) };
interface Slowing { readonly at: number; readonly k: number; readonly lo: number; readonly hi: number; readonly born: number; readonly fit: number; readonly from: number; readonly to: number }
function slowing(c: Ctx): Slowing | null {
  if (!c.days) return null; const days = c.days, [a, b] = range(c);
  return c.memo('slowing', () => {
    const born = BORN[c.env.coin] ?? days.from - DAY, x = (i: number): number => Math.log((c.timeOf(i) - born) / DAY); let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let i = a; i <= b; i++) { const u = x(i), y = Math.log(days.c[i]!); if (!Number.isFinite(u)) continue; n++; sx += u; sy += y; sxx += u * u; sxy += u * y; syy += y * y; } if (n < 10) return null;
    const k = (n * sxy - sx * sy) / (n * sxx - sx * sx), at = (sy - k * sx) / n, rest: number[] = []; let left = 0; for (let i = a; i <= b; i++) { const u = x(i); if (!Number.isFinite(u)) continue; const r = Math.log(days.c[i]!) - at - k * u; rest.push(r); left += r * r; }
    rest.sort((p, q) => p - q); return { at, k, lo: rest[Math.floor(0.025 * (rest.length - 1))]!, hi: rest[Math.ceil(0.975 * (rest.length - 1))]!, born, fit: 1 - left / (syy - sy * sy / n), from: a, to: b };
  });
}

export const CHANNELS: readonly Tool[] = [
  {
    id: 'regress', family: 'channels', points: 2, runs: true, look: { right: true, width: 1 }, tested: 'price', auto: 'range', steps: stretch, glyph: '<path d="M4 17.28 20 7.28"/><path d="M4 12.28 20 2.28M4 21.28l16-10" stroke-dasharray="2 2"/>',
    name: () => t('Fitted channel'), says: () => t('The straight line that best fits a stretch, with the band that held most of its days, and how well the band held afterwards.'),
    opts: { width: { kind: 'pick', label: () => t('The band holds'), start: 'most', of: () => [['most', t('90 % of its days')], ['all', t('All of its days')], ['two', t('Two standard deviations')]] } },
    build(c) {
      const f = fitted(c); if (!f) return; const t0 = c.timeOf(f.from), t1 = c.timeOf(f.to), end = c.d.extendRight ? c.t1 : t1; c.between(f.lo, f.hi, t0, t1); if (c.d.extendRight) c.between(f.lo, f.hi, t1, end, { alpha: 0.035, soft: true });
      for (const [p, look] of [[f.mid, { dash: [6, 4] }], [f.lo, {}], [f.hi, {}]] as const) { c.curve(p, c.d.extendLeft ? c.t0 : t0, t1, look); if (c.d.extendRight) c.curve(p, t1, end, { ...look, alpha: 0.65, dash: [3, 3] }); }
    },
    figures(c) {
      const f = fitted(c); if (!f || !c.days) return []; const g = Math.log(f.mid(c.timeOf(f.to)) / f.mid(c.timeOf(f.from))), after = shareWithin(c.days, f.lo, f.hi, f.to + 1, c.days.n - 1);
      return [figure(t('Pace'), yearlyText(g, (f.to - f.from) * DAY)), figure(t('The line explains'), t('{pct} of the movement', { pct: shareText(Math.max(0, f.fit)) })), ...(after.of > 5 ? [figure(t('Inside since'), t('{pct} of {n} days (it held {was} before)', { pct: shareText(after.share), n: after.of, was: shareText(f.said) }), after.share >= f.said - 0.1 ? 'ok' : after.share > 0.5 ? 'near' : 'no')] : [])];
    },
  },
  {
    id: 'snug', family: 'channels', points: 2, runs: true, look: { right: true, width: 1 }, tested: 'price', auto: 'range', steps: stretch, glyph: '<path d="M4 15 20 5M4 19 20 9"/><path d="m5 17 3-4 3 2 3-5 3 2 3-5"/>',
    name: () => t('Tightest channel'), says: () => t('Finds the narrowest pair of parallel lines that holds every high and low in the stretch you drag over.'),
    build(c) {
      const f = snug(c); if (!f) return; const t0 = c.timeOf(f.from), t1 = c.timeOf(f.to), end = c.d.extendRight ? c.t1 : t1; c.between(f.lo, f.hi, t0, t1);
      for (const p of [f.lo, f.hi]) { c.curve(p, c.d.extendLeft ? c.t0 : t0, t1); if (c.d.extendRight) c.curve(p, t1, end, { alpha: 0.75, dash: [5, 4] }); }
      const mid: PriceAt = x => c.mix(f.lo(x), f.hi(x), 0.5); c.curve(mid, t0, end, { alpha: 0.5, dash: [2, 4], w: 1 });
    },
    figures(c) {
      const f = snug(c); if (!f || !c.days) return []; let left = -1; for (let i = f.to + 1; i < c.days.n; i++) { const at = c.timeOf(i), p = c.days.c[i]!; if (p > f.hi(at) || p < f.lo(at)) { left = i; break; } }
      return [figure(t('Width'), changeText(f.hi(c.timeOf(f.to)) / f.lo(c.timeOf(f.to)) - 1)), figure(t('Pace'), yearlyText(Math.log(f.lo(c.timeOf(f.to)) / f.lo(c.timeOf(f.from))), (f.to - f.from) * DAY)), figure(t('Left it'), left < 0 ? t('Not yet') : `${dayWords(c.timeOf(left))} · ${c.days.c[left]! > f.hi(c.timeOf(left)) ? t('upwards') : t('downwards')}`)];
    },
  },
  {
    id: 'slowing', family: 'channels', points: 2, ruler: 'growth', look: { right: true, width: 1, color: 'purple' }, tested: 'price', auto: 'range', steps: stretch, glyph: '<path d="M4 19.43C6 10.43 11 6.43 20 5.43"/><path d="M4 22.43c2-9 7-13 16-14" stroke-dasharray="2 2"/><path d="M4 15.43C6 6.43 11 2.43 20 1.43" stroke-dasharray="2 2"/>',
    name: () => t('Slowing channel'), says: () => t('A bending channel where growth slows as a coin ages. Fits a straight line to the stretch you drag over, with time also counted in multiples since the coin began.'),
    build(c) {
      const f = slowing(c); if (!f) return; const price = (add: number): PriceAt => x => Math.exp(f.at + add + f.k * Math.log(Math.max(1, (x - f.born) / DAY))), t0 = c.timeOf(f.from), t1 = c.timeOf(f.to);
      const pts = (p: PriceAt, a: number, b: number): { x: number; y: number }[] => { const from = Math.max(a, c.t0), to = Math.min(b, c.t1), n = Math.max(2, Math.min(200, Math.ceil((c.pr.x(to) - c.pr.x(from)) / 6))); return to > from ? Array.from({ length: n + 1 }, (_, i) => { const x = from + (to - from) * i / n; return c.at(x, p(x)); }) : []; };
      c.fill([...pts(price(f.lo), t0, t1), ...pts(price(f.hi), t0, t1).reverse()], {});
      for (const [add, look] of [[0, { dash: [6, 4] }], [f.lo, {}], [f.hi, {}]] as const) { c.line(pts(price(add), t0, t1), { mark: 'price', ...look }); c.line(pts(price(add), t1, c.t1), { mark: 'price', ...look, alpha: 0.7, dash: [4, 3] }); }
    },
    figures(c) {
      const f = slowing(c); if (!f || !c.days) return []; const at = (i: number): number => f.at + f.k * Math.log((c.timeOf(i) - f.born) / DAY), pace = (i: number): string => yearlyText(f.k / ((c.timeOf(i) - f.born) / DAY) * 365.25, 365.25 * DAY); let n = 0, all = 0;
      for (let i = f.to + 1; i < c.days.n; i++) { const r = Math.log(c.days.c[i]!) - at(i); all++; if (r >= f.lo && r <= f.hi) n++; }
      return [figure(t('Pace at its start'), pace(f.from)), figure(t('Pace now'), pace(c.days.n - 1)), figure(t('The line explains'), t('{pct} of the movement', { pct: shareText(Math.max(0, f.fit)) })), ...(all > 5 ? [figure(t('Inside since'), t('{pct} of {n} days (it held {was} before)', { pct: shareText(n / all), n: all, was: shareText(0.95) }), n / all > 0.85 ? 'ok' : n / all > 0.5 ? 'near' : 'no')] : [])];
    },
  },
  {
    id: 'flat', family: 'channels', points: 3, runs: true, look: { width: 1 }, tested: 'price', auto: flattest, steps: () => [t('Where the slanted line starts'), t('Where it ends'), t('The flat price')], glyph: '<path d="M4 5h16M4 19 20 8"/>',
    name: () => t('Flat top or bottom'), says: () => t('One side holds a flat price while the other closes in, showing the day the two would meet.'),
    build(c) {
      const [a, b, x] = [c.a[0]!, c.a[1]!, c.a[2] ?? c.a[1]!], price = c.run(a, b, false, c.d.extendRight); if (!price) return; const t0 = Math.min(a.t, b.t), t1 = c.d.extendRight ? c.t1 : Math.max(a.t, b.t); c.level(x.p, t0, t1); c.between(price, () => x.p, t0, Math.max(a.t, b.t));
    },
    figures(c) { const m = meets(c); return m === null ? [] : [figure(t('They meet'), `${dayWords(m)} · ${lasted((m - Math.max(c.a[0]!.t, c.a[1]!.t)) / DAY)}`)]; },
  },
  {
    id: 'disjoint', family: 'channels', points: 4, runs: true, look: { width: 1 }, tested: 'price', auto: twoAndTwo, steps: () => [t('Where the first line starts'), t('Where it ends'), t('Where the second line starts'), t('Where it ends')], glyph: '<path d="M4 5 20 8M4 19l16-6"/>',
    name: () => t('Two lines'), says: () => t('Two lines at any slope, showing the space between them, how it narrows or widens, and where they cross.'),
    build(c) {
      const [a, b, x, y] = c.a; if (!a || !b) return; const p = c.run(a, b, c.d.extendLeft, c.d.extendRight); if (!x || !y) return; const r = c.run(x, y, c.d.extendLeft, c.d.extendRight); if (!p || !r) return; const t0 = Math.max(Math.min(a.t, b.t), Math.min(x.t, y.t)), t1 = Math.min(Math.max(a.t, b.t), Math.max(x.t, y.t)); if (t1 > t0) c.between(p, r, t0, t1);
    },
    figures(c) {
      const [a, b, x, y] = c.a; if (!a || !b || !x || !y || a.t === b.t || x.t === y.t) return []; const ka = (c.f(b.p) - c.f(a.p)) / (b.t - a.t), kx = (c.f(y.p) - c.f(x.p)) / (y.t - x.t), at = (c.f(x.p) - kx * x.t - c.f(a.p) + ka * a.t) / (ka - kx);
      return [figure(t('First line'), yearlyText(Math.log(c.through(a, b)(b.t) / a.p) * Math.sign(b.t - a.t), Math.abs(b.t - a.t))), figure(t('Second line'), yearlyText(Math.log(y.p / x.p) * Math.sign(y.t - x.t), Math.abs(y.t - x.t))), figure(t('They cross'), Number.isFinite(at) && Math.abs(at - b.t) < 40 * 365 * DAY ? dayWords(at) : t('Not nearby'))];
    },
  },
];
/** The last two highs and lows in view: the side whose two are nearer to one price is the flat one, and the other slants. */
function flattest(env: KitEnv, t0: number, t1: number): Anchor[] | null {
  const q = twoAndTwo(env, t0, t1); if (!q) return null; const off = (a: Anchor, b: Anchor): number => Math.abs(Math.log(b.p / a.p)); return off(q[0]!, q[1]!) <= off(q[2]!, q[3]!) ? [q[2]!, q[3]!, q[1]!] : [q[0]!, q[1]!, q[3]!];
}
interface Snug { readonly lo: PriceAt; readonly hi: PriceAt; readonly from: number; readonly to: number }
function snug(c: Ctx): Snug | null {
  if (!c.days) return null; const [a, b] = range(c);
  return c.memo(`snug|${c.growth}`, () => { const n = narrowest(c.days!, a, b, p => c.f(p)); return n ? { lo: lineFrom(c, a, n.lo, n.k), hi: lineFrom(c, a, n.hi, n.k), from: a, to: b } : null; });
}
/** The moment the slanted side of a flat top or bottom reaches the flat one, when it lies ahead. */
function meets(c: Ctx): number | null {
  const [a, b, x] = c.a; if (!a || !b || !x || a.t === b.t) return null; const [s, e] = a.t < b.t ? [a, b] : [b, a], k = (c.f(e.p) - c.f(s.p)) / (e.t - s.t), at = s.t + (c.f(x.p) - c.f(s.p)) / k; return Number.isFinite(at) && at > e.t && at - e.t < 40 * 365 * DAY ? at : null;
}

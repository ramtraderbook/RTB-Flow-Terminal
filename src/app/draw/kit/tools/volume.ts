import { DAY, type Days } from '../../../macro/candles.ts';
import type { CostMap } from '../../../macro/data.ts';
import type { Pt } from '../../geometry.ts';
import { lately } from '../auto.ts';
import type { Ctx } from '../context.ts';
import { compactMoney } from '../money.ts';
import type { Opt, Tool } from '../tool.ts';
import { atEnd, changeText, coins, dayWords, figure, money, shareText, t, tn } from '../words.ts';

/** The average price of what was traded since a day, weighed by the coins, with its spread as a growth, one value a day from `a` to the last. */
export function vwap(days: Days, a: number): { mean: Float64Array; spread: Float64Array } {
  const n = days.n - a, mean = new Float64Array(n), spread = new Float64Array(n); let dollars = 0, held = 0, square = 0;
  for (let i = 0; i < n; i++) { const d = a + i, p = (days.h[d]! + days.l[d]! + days.c[d]!) / 3, v = Math.max(days.v[d]!, 0) / p; dollars += v * p; held += v; square += v * Math.log(p) ** 2; const m = held > 0 ? dollars / held : p, lm = Math.log(m); mean[i] = m; spread[i] = held > 0 ? Math.sqrt(Math.max(0, square / held - lm * lm)) : 0; } return { mean, spread };
}
export interface Profile { readonly lo: number; readonly step: number; readonly at: Float64Array; readonly up: Float64Array; readonly total: number; readonly most: number; readonly from: number; readonly to: number }
/**
 * The dollars traded in a stretch by price: each day's spread evenly, in growth, over the prices it covered. `most` is the row with the most, and
 * `from` to `to` the rows round it that hold seven tenths of all.
 */
export function profileOf(days: Days, a: number, b: number, rows: number): Profile | null {
  let lo = Infinity, hi = 0; for (let i = a; i <= b; i++) { lo = Math.min(lo, days.l[i]!); hi = Math.max(hi, days.h[i]!); } if (!(hi > lo) || !(lo > 0)) return null; const l0 = Math.log(lo), step = Math.log(hi / lo) / rows, at = new Float64Array(rows), up = new Float64Array(rows); let total = 0;
  for (let i = a; i <= b; i++) { const v = days.v[i]!; if (!(v > 0)) continue; const x0 = (Math.log(days.l[i]!) - l0) / step, x1 = Math.max(x0 + 1e-6, (Math.log(days.h[i]!) - l0) / step); total += v; for (let r = Math.max(0, Math.floor(x0)); r < rows && r < x1; r++) { const part = v * (Math.min(x1, r + 1) - Math.max(x0, r)) / (x1 - x0); at[r]! += part; if (days.c[i]! >= days.o[i]!) up[r]! += part; } }
  if (!total) return null; let most = 0; for (let r = 1; r < rows; r++) if (at[r]! > at[most]!) most = r; let from = most, to = most, held = at[most]!; while (held < 0.7 * total && (from > 0 || to < rows - 1)) { const below = from > 0 ? at[from - 1]! : -1, above = to < rows - 1 ? at[to + 1]! : -1; if (above >= below) held += at[++to]!; else held += at[--from]!; } return { lo, step, at, up, total, most, from, to };
}
const priceIn = (p: Profile, r: number): number => p.lo * Math.exp(r * p.step);
function rowsFor(c: Ctx): number { const n = c.opt('rows', '0'); return n === '0' ? 48 : Math.max(12, Math.min(200, Number(n) || 48)); }
function bars(c: Ctx, p: Profile, x0: number, wide: number, right: boolean): void {
  const top = p.at[p.most]!, way = right ? -1 : 1, box = (r: number, from: number, to: number): Pt[] => { const y0 = c.pr.y(priceIn(p, r)) - 0.5, y1 = c.pr.y(priceIn(p, r + 1)) + 0.5; return [{ x: x0 + way * from, y: y0 }, { x: x0 + way * to, y: y0 }, { x: x0 + way * to, y: y1 }, { x: x0 + way * from, y: y1 }]; };
  for (let r = 0; r < p.at.length; r++) { const w = wide * p.at[r]! / top, u = wide * p.up[r]! / top, inside = r >= p.from && r <= p.to; if (w < 0.3) continue; c.fill(box(r, 0, u), { alpha: inside ? 0.6 : 0.3, ink: 'good', soft: true }); c.fill(box(r, u, w), { alpha: inside ? 0.6 : 0.3, ink: 'bad', soft: true }); }
}
function marks(c: Ctx, p: Profile, from: number, end: number): void {
  const poc = priceIn(p, p.most + 0.5); c.level(poc, from, end, { w: 2 }); for (const q of [priceIn(p, p.from), priceIn(p, p.to + 1)]) c.level(q, from, end, { w: 1, dash: [4, 4] }); c.text({ x: Math.min(c.pr.w - 6, Math.max(6, c.pr.x(end) + 6)), y: c.pr.y(poc) - 8 }, `${t('Most traded')} ${money(poc)}`, { align: c.pr.x(end) > c.pr.w - 140 ? 'right' : 'left' });
}
const rows = (p: Profile): ReturnType<typeof figure>[] => [figure(t('Most traded'), money(priceIn(p, p.most + 0.5))), figure(t('Seven tenths between'), `${money(priceIn(p, p.from))} – ${money(priceIn(p, p.to + 1))}`), figure(t('Dollars traded'), compactMoney(p.total)), figure(t('On days the price rose'), shareText(p.up.reduce((s, x) => s + x, 0) / p.total))];
const ROWS: Opt = { kind: 'pick', label: () => t('Rows'), start: '0', of: () => [['0', t('Automatic')], ['24', '24'], ['80', '80'], ['140', '140']] };

export const VOLUME: readonly Tool[] = [
  {
    id: 'avwap', family: 'volume', points: 1, ruler: 'none', look: { width: 2, color: 'amber' }, tested: 'price', auto: 'point', steps: () => [t('The day to start from')], glyph: '<path d="M3.55 6.55c4 9 9 9 18 3"/><circle cx="4.05" cy="7.05" r="1.6"/><path d="M8.55 18.55v-4M12.55 18.55v-6M16.55 18.55v-3"/>',
    name: () => t('Average price since'), says: () => t('Average price of everything traded since a chosen day (an anchored VWAP). Shows whether those who came in since then are ahead.'), opts: { bands: { kind: 'pick', label: () => t('Spread around it'), start: '0', of: () => [['0', t('None')], ['1', '1'], ['2', '2'], ['3', '3']] } },
    build(c) {
      const days = c.days; if (!days) { c.dot(c.q[0]!, 4); return; } const a = c.day(c.a[0]!.t), v = c.memo('vwap', () => vwap(days, a)), n = v.mean.length, step = Math.max(1, Math.floor(1 / Math.max(0.05, c.pr.x(c.timeOf(a + 1)) - c.pr.x(c.timeOf(a))) * 1.5)), path = (k: number): Pt[] => { const pts: Pt[] = []; for (let i = 0; i < n; i += step) pts.push(c.at(c.timeOf(a + i), v.mean[i]! * Math.exp(k * v.spread[i]!))); pts.push(c.at(c.timeOf(a + n - 1), v.mean[n - 1]! * Math.exp(k * v.spread[n - 1]!))); return pts; };
      for (let k = Number(c.opt('bands', '0')); k > 0; k--) { c.fill([...path(-k), ...path(k).reverse()], { alpha: 0.05, soft: true }); for (const s of [-k, k]) c.line(path(s), { w: 1, alpha: 0.55 }); } c.line(path(0), { mark: 'price' }); c.dot(c.at(c.timeOf(a), v.mean[0]!), 4); const e = path(0).pop()!; c.text({ x: e.x + 5, y: e.y }, money(v.mean[n - 1]!));
    },
    figures(c) { const days = c.days; if (!days) return []; const a = c.day(c.a[0]!.t), v = c.memo('vwap', () => vwap(days, a)), m = v.mean[v.mean.length - 1]!, now = days.c[days.n - 1]!; let above = 0; for (let i = 0; i < v.mean.length; i++) if (days.c[a + i]! >= v.mean[i]!) above++; return [figure(t('Average price'), money(m)), figure(t('The price now'), `${money(now)} · ${changeText(now / m - 1)}`, now >= m ? 'ok' : 'no'), figure(t('Days above it'), shareText(above / v.mean.length)), figure(t('Since'), dayWords(c.a[0]!.t))]; },
  },
  {
    id: 'profile', family: 'volume', points: 2, ruler: 'none', look: { width: 1, color: 'amber' }, tested: 'price', auto: lately, steps: () => [t('Where the stretch starts'), t('Where it ends')], glyph: '<path d="M5 3v18"/><path d="M5 6h5M5 9.5h9M5 13h14M5 16.5h7"/>',
    name: () => t('Volume by price'), says: () => t('Shows where money was traded in a stretch, and the price with the most of it. Each day’s dollars are spread across the prices it covered.'), opts: { rows: ROWS },
    build(c) { const days = c.days, t0 = Math.min(c.a[0]!.t, c.a[1]!.t), t1 = Math.max(c.a[0]!.t, c.a[1]!.t), x0 = c.pr.x(t0), x1 = c.pr.x(t1); for (const x of [x0, x1]) c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }], { w: 1, alpha: 0.4 }); if (!days) return; const p = c.memo(`profile|${rowsFor(c)}`, () => profileOf(days, c.day(t0), c.day(t1), rowsFor(c))); if (!p) return; bars(c, p, x0, Math.max(30, (x1 - x0) * 0.7), false); marks(c, p, t0, c.t1); },
    figures(c) { const days = c.days; if (!days) return []; const p = c.memo(`profile|${rowsFor(c)}`, () => profileOf(days, c.day(Math.min(c.a[0]!.t, c.a[1]!.t)), c.day(Math.max(c.a[0]!.t, c.a[1]!.t)), rowsFor(c))); return p ? rows(p) : []; },
  },
  {
    id: 'profilefrom', family: 'volume', points: 1, ruler: 'none', look: { width: 1, color: 'amber' }, tested: 'price', auto: 'point', steps: () => [t('The day to start from')], glyph: '<path d="M20.75 3v18"/><path d="M20.75 6h-5M20.75 9.5h-9M20.75 13H6.75M20.75 16.5h-7"/><circle cx="4.75" cy="4.5" r="1.5"/>',
    name: () => t('Volume by price since'), says: () => t('Volume by price from a day to now, at the right edge.'), opts: { rows: ROWS },
    build(c) { const days = c.days, t0 = c.a[0]!.t, x0 = c.pr.x(t0); c.line([{ x: x0, y: -9 }, { x: x0, y: c.pr.h + 9 }], { w: 1, alpha: 0.6 }); c.dot(c.q[0]!, 4); if (!days) return; const p = c.memo(`from|${rowsFor(c)}`, () => profileOf(days, c.day(t0), days.n - 1, rowsFor(c))); if (!p) return; bars(c, p, c.pr.w, Math.min(c.pr.w * 0.24, 260), true); marks(c, p, t0, c.t1); },
    figures(c) { const days = c.days; if (!days) return []; const p = c.memo(`from|${rowsFor(c)}`, () => profileOf(days, c.day(c.a[0]!.t), days.n - 1, rowsFor(c))); return p ? rows(p) : []; },
  },
  {
    id: 'costday', family: 'volume', points: 1, btc: true, ruler: 'none', look: { width: 1, color: 'purple' }, tested: 'price', auto: 'point', steps: () => [t('The day')], glyph: '<path d="M4 3v18"/><path d="M4 5h3M4 8h7M4 11h12M4 14h6M4 17h9M4 20h4"/><circle cx="18" cy="6" r="2"/>',
    name: () => t('Coins’ cost on a day'), says: () => t('Shows the prices where all coins existing on that day had last moved, and how many were in profit. Read from the chain, not from an exchange.'),
    build(c) {
      const cost = c.env.cost, a = c.a[0]!, x = c.pr.x(a.t); c.line([{ x, y: -9 }, { x, y: c.pr.h + 9 }], { w: 1, alpha: 0.6 }); const col = cost ? cost.columnAt(Math.min(a.t, c.env.now)) : -1; if (!cost || col < 0 || !c.days) return; const v = c.memo('column', () => cost.column(col)), top = Math.max(...v), price = c.days.c[c.day(a.t)]!, room = Math.min(c.pr.w * 0.26, 280), way = x + room > c.pr.w ? -1 : 1, half = 10 ** (0.5 / cost.per);
      for (let r = 0; r < cost.rows; r++) { if (!(v[r]! > top * 0.002)) continue; const p = cost.price(r), y0 = c.pr.y(p / half) - 0.3, y1 = c.pr.y(p * half) + 0.3; if (y0 < 0 || y1 > c.pr.h) continue; const w = room * v[r]! / top * way; c.fill([{ x, y: y0 }, { x: x + w, y: y0 }, { x: x + w, y: y1 }, { x, y: y1 }], { alpha: 0.55, ink: p <= price ? 'good' : 'bad', soft: true }); } let most = 0; for (let r = 1; r < v.length; r++) if (v[r]! > v[most]!) most = r; c.level(cost.price(most), a.t, c.t1, { w: 1.4, dash: [4, 4] }); c.dot(c.at(a.t, price), 4);
    },
    figures(c) { const cost = c.env.cost, a = c.a[0]!; const col = cost ? cost.columnAt(Math.min(a.t, c.env.now)) : -1; if (!cost || col < 0 || !c.days) return [figure(t('The chain’s map'), cost ? t('Starts later') : t('Not loaded yet'))]; const v = c.memo('column', () => cost.column(col)), price = c.days.c[c.day(a.t)]!; let all = cost.freeAt(col), won = all, most = 0; v.forEach((x, r) => { all += x; won += x * cost.under(r, price); if (x > v[most]!) most = r; }); return [figure(t('Coins'), coins(all)), figure(t('In profit'), shareText(won / all)), figure(t('Largest group last moved at'), `${money(cost.price(most))} · ${coins(v[most]!)}`), figure(t('Map of'), dayWords(cost.time(col) - DAY))]; },
  },
  {
    id: 'settled', family: 'volume', points: 2, btc: true, ruler: 'none', look: { width: 1, color: 'purple' }, auto: lately, steps: () => [t('The earlier day'), t('The later day')], glyph: '<path d="M12 3v18"/><path d="M12 6h7M12 9.5h4M12 16.5h5"/><path d="M12 13H5v-3.5h7M12 20H8v-3.5"/>',
    name: () => t('What settled between'), says: () => t('Shows the prices where coins settled between two days (solid, to the right) and the prices they left (hollow, to the left). Read from the chain.'),
    build(c) {
      const [a, b] = c.a[0]!.t <= c.a[1]!.t ? [c.a[0]!, c.a[1]!] : [c.a[1]!, c.a[0]!], x = c.pr.x(b.t); for (const q of [a, b]) { const at = c.pr.x(q.t); c.line([{ x: at, y: -9 }, { x: at, y: c.pr.h + 9 }], { w: 1, alpha: q === b ? 0.8 : 0.4 }); }
      const diff = settled(c); if (!diff) return; const { cost, by, kind } = diff, tall = Math.abs(c.pr.y(cost.price(0)) - c.pr.y(cost.price(1))), group = Math.max(1, Math.ceil(5 / Math.max(0.05, tall))), rows: { p0: number; p1: number; v: number }[] = [];
      for (let r = 0; r < cost.rows; r += group) { let v = 0; for (let k = r; k < Math.min(cost.rows, r + group); k++) v += by[k]!; rows.push({ p0: cost.price(r - 0.5), p1: cost.price(r + group - 0.5), v }); }
      const top = Math.max(1, ...rows.map(q => Math.abs(q.v))), room = Math.min(c.pr.w * 0.2, 190), short = Math.min(room, Math.max(40, x - c.pr.x(a.t)));
      for (const q of rows) {
        if (Math.abs(q.v) < top * 0.004) continue; const y0 = c.pr.y(q.p1) + 0.5, y1 = c.pr.y(q.p0) - 0.5; if (y1 < 0 || y0 > c.pr.h) continue; const w = (q.v > 0 ? room : -short) * Math.abs(q.v) / top, box = [{ x, y: y0 }, { x: x + w, y: y0 }, { x: x + w, y: y1 }, { x, y: y1 }];
        if (q.v > 0) c.fill(box, { alpha: 0.6, soft: true }); else c.line([...box, box[0]!], { w: 1, alpha: 0.85, soft: true });
      }
      const y = Math.max(16, Math.min(c.pr.h - 16, c.pr.y(b.p))); c.text({ x: x + 6, y }, t('{n} coins settled', { n: coins(kind.came) }), {}); c.text({ x: x - 6, y }, t('{n} left', { n: coins(kind.went) }), { align: 'right', look: { ink: 'muted' } });
    },
    figures(c) {
      const diff = settled(c); if (!diff) return [figure(t('The chain’s map'), c.env.cost ? t('Starts later') : t('Not loaded yet'))]; const { cost, by, kind } = diff, band = (sign: 1 | -1): string => { const v = most(by, sign, Math.round(cost.per * 0.02)); return v ? t('{n} near {price}', { n: coins(v.sum), price: money(cost.price(v.at)) }) : '–'; };
      return [figure(t('Coins that settled'), coins(kind.came)), figure(t('Largest group'), band(1)), figure(t('Coins that left a price'), coins(kind.went)), figure(t('Largest group'), band(-1))];
    },
  },
];
/** How the coins' cost changed between the two days, row by row: what came to a price and what left it. */
function settled(c: Ctx): { cost: CostMap; by: Float64Array; kind: { came: number; went: number } } | null {
  const cost = c.env.cost; if (!cost) return null; const t0 = Math.min(c.a[0]!.t, c.a[1]!.t), t1 = Math.min(c.env.now, Math.max(c.a[0]!.t, c.a[1]!.t)), i = cost.columnAt(t0), j = cost.columnAt(t1); if (i < 0 || j <= i) return null;
  return c.memo(`settled|${cost.cols}`, () => { const a = cost.column(i), b = cost.column(j), by = b.map((v, r) => v - a[r]!); let came = 0, went = 0; for (const v of by) if (v > 0) came += v; else went -= v; return { cost, by, kind: { came, went } }; });
}
/** The stretch of rows, `half` to each side, that holds the most of what came (1) or went (-1). */
function most(by: Float64Array, sign: 1 | -1, half: number): { at: number; sum: number } | null {
  let at = -1, best = 0; for (let r = 0; r < by.length; r++) { let sum = 0; for (let k = Math.max(0, r - half); k <= Math.min(by.length - 1, r + half); k++) sum += Math.max(0, sign * by[k]!); if (sum > best) { best = sum; at = r; } } return at < 0 ? null : { at, sum: best };
}

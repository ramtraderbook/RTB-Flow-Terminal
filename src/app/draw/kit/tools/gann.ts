import { DAY, type Days } from '../../../macro/candles.ts';
import type { Pt } from '../../geometry.ts';
import type { Ctx } from '../context.ts';
import { levelsOf, shareOf, type Tool } from '../tool.ts';
import { atEnd, changeText, dayWords, figure, money, t, tc, tn, YEAR, yearlyText } from '../words.ts';
import { nextOf } from './fib.ts';

/** How far this coin usually moves in a year, up or down, as a growth: half of all its years moved more. */
export function usualYear(days: Days): number {
  const s: number[] = []; for (let i = 0; i + 365 < days.n; i += 3) s.push(Math.abs(Math.log(days.c[i + 365]! / days.c[i]!))); s.sort((a, b) => a - b); return s[s.length >> 1] ?? 0.5;
}
const STEPS: readonly (readonly [number, number])[] = [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]];
const half = Math.PI / 2;

/**
 * The prices a Square of Nine puts round one: the root of the price, moved by a 180th of a turn for each degree, squared again. The price is
 * first shifted by powers of ten so that a whole turn is between about an eighth and two fifths of it; any other shift gives other prices, which
 * is the weakness of the tool and is said on its card.
 */
export function nine(p: number, degrees: number, turns: number): { p: number; turn: number }[] {
  if (!(p > 0)) return []; const unit = 10 ** (Math.floor(Math.log10(p)) - 2), root = Math.sqrt(p / unit), out: { p: number; turn: number }[] = [];
  for (let w = degrees; w <= 360 * turns + 1e-6; w += degrees) { out.push({ p: (root + w / 180) ** 2 * unit, turn: w / 360 }); if (root - w / 180 > 1) out.push({ p: (root - w / 180) ** 2 * unit, turn: -w / 360 }); }
  return out.sort((a, b) => a.p - b.p);
}

export const GANN: readonly Tool[] = [
  {
    id: 'gannfan', family: 'gann', points: 2, look: { width: 1, color: 'blue' }, tested: 'price', auto: 'swing', steps: () => [t('The turn it starts from'), t('Where the 1×1 line passes through')], glyph: '<path d="M4 20 20 4M4 20 20 12M4 20l16-4M4 20 12 4M4 20 8 4"/>',
    name: () => t('Gann fan'), says: () => t('Lines that rise twice, three or four times as fast as the 1×1, or as many times slower. Which line is the 1×1 always depended on the paper’s scale. Here it can use this coin’s usual yearly pace.'),
    opts: { pace: { kind: 'pick', label: () => t('1×1 is'), start: 'mine', of: () => [['mine', t('Through my second point')], ['own', t('Coin’s usual yearly pace')]] } },
    build(c) {
      const [a, b] = [c.a[0]!, c.a[1]!]; if (a.t === b.t) return; const own = c.opt('pace', 'mine') === 'own' && c.days, on = b.t > a.t ? 1 : -1, k = own ? usualYear(c.days!) / YEAR * Math.sign(b.p - a.p || 1) : 0, end = on > 0 ? c.t1 : c.t0;
      for (const [u, v] of STEPS) {
        const r = u / v, p = own ? (x: number): number => a.p * Math.exp(k * r * Math.abs(x - a.t)) : c.through(a, { t: b.t, p: c.g(c.f(a.p) + (c.f(b.p) - c.f(a.p)) * r) }); if (!own && !(c.g(c.f(a.p) + (c.f(b.p) - c.f(a.p)) * r) > 0)) continue;
        if (own && !c.growth) { const from = Math.max(Math.min(a.t, end), c.t0), to = Math.min(Math.max(a.t, end), c.t1), pts: Pt[] = Array.from({ length: 81 }, (_, i) => { const x = from + (to - from) * i / 80; return c.at(x, p(x)); }); c.line(pts, { mark: 'price', ...(r === 1 ? { w: 2 } : { alpha: 0.8 }) }); } else c.curve(p, a.t, end, r === 1 ? { w: 2 } : { alpha: 0.8 });
        atEnd(c, p, c.t1, `${u}×${v}`);
      }
      c.dot(c.q[0]!, 3.5);
    },
    figures(c) { const [a, b] = [c.a[0]!, c.a[1]!], own = c.opt('pace', 'mine') === 'own' && c.days; return [figure(t('1×1 is'), own ? yearlyText(usualYear(c.days!) * Math.sign(b.p - a.p || 1), YEAR) : yearlyText(Math.log(b.p / a.p) * Math.sign(b.t - a.t || 1), Math.abs(b.t - a.t))), ...(c.days ? [figure(t('Coin’s usual yearly pace'), t('{pct} up, or as far down', { pct: changeText(Math.exp(usualYear(c.days)) - 1) }))] : [])]; },
  },
  {
    id: 'gannbox', family: 'gann', points: 2, look: { width: 1, color: 'blue' }, tested: 'price', auto: 'swing', steps: () => [t('One corner'), t('The opposite corner')], glyph: '<path d="M4 4h16v16H4zM4 10h16M4 14h16M10 4v16M14 4v16"/>',
    name: () => t('Gann box'), says: () => t('Divides a move into the same shares of its height and its length.'), opts: { levels: { kind: 'levels', label: () => tc('Levels', 'of a drawing'), start: '0, 0.25, 0.382, 0.5, 0.618, 0.75, 1' }, angles: { kind: 'switch', label: () => t('Corner to corner'), start: true } },
    build(c) {
      const uv = c.uv(c.a[0]!, c.a[1]!), all = levelsOf(c.opt('levels', '0, 0.25, 0.382, 0.5, 0.618, 0.75, 1')); c.fill([uv(0, 0), uv(1, 0), uv(1, 1), uv(0, 1)], { alpha: 0.05 });
      for (const v of all) { const edge = v === 0 || v === 1 ? { w: 1.6 } : { alpha: 0.8 }; c.line([uv(0, v), uv(1, v)], { mark: 'price', ...edge }); c.line([uv(v, 0), uv(v, 1)], edge); const l = uv(0, v), m = uv(v, 1); c.text({ x: l.x - 4, y: l.y }, shareOf(v), { align: 'right' }); c.text({ x: m.x, y: m.y + (m.y < uv(v, 0).y ? -9 : 9) }, shareOf(v), { align: 'center' }); }
      if (c.opt('angles', true)) { c.line([uv(0, 0), uv(1, 1)], { alpha: 0.6, dash: [5, 4] }); c.line([uv(0, 1), uv(1, 0)], { alpha: 0.6, dash: [5, 4] }); }
    },
    figures(c) { const [a, b] = [c.a[0]!, c.a[1]!], days = Math.abs(b.t - a.t) / DAY; return [figure(t('Half its height'), money(c.mix(a.p, b.p, 0.5))), figure(t('Half its length'), dayWords((a.t + b.t) / 2)), figure(t('Total'), `${changeText(b.p / a.p - 1)} · ${tn(Math.round(days), '{n} day', '{n} days')}`)]; },
  },
  {
    id: 'gannsquare', family: 'gann', points: 2, look: { width: 1, color: 'blue' }, tested: 'price', auto: 'swing', steps: () => [t('One corner'), t('The opposite corner')], glyph: '<path d="M4 4h16v16H4zM4 20 20 4M4 20 20 12M4 20 12 4"/><path d="M12 20a8 8 0 0 0-8-8M20 20A16 16 0 0 0 4 4"/>',
    name: () => t('Gann square'), says: () => t('Draws a square over a move, with a grid, angles and arcs from its corner.'), opts: { cells: { kind: 'number', label: () => t('Cells per side'), start: 4, min: 2, max: 9, step: 1 } },
    build(c) {
      const uv = c.uv(c.a[0]!, c.a[1]!), n = c.opt('cells', 4); for (let i = 0; i <= n; i++) { const v = i / n, edge = i === 0 || i === n ? { w: 1.6 } : { alpha: 0.45 }; c.line([uv(0, v), uv(1, v)], edge); c.line([uv(v, 0), uv(v, 1)], edge); }
      for (const [u, v] of [[1, 1], [1, 0.5], [0.5, 1], [1, 0.25], [0.25, 1]] as const) c.line([uv(0, 0), uv(u, v)], { mark: 'price', alpha: u === v ? 1 : 0.75 });
      for (let i = 1; i <= n + 1; i++) { const r = i > n ? Math.SQRT2 : i / n, pts = Array.from({ length: 33 }, (_, j) => { const w = half * j / 32; return uv(r * Math.cos(w), r * Math.sin(w)); }); c.line(pts, { mark: 'price', alpha: 0.7 }); }
    },
  },
  {
    id: 'nine', family: 'gann', points: 1, ruler: 'none', look: { width: 1, color: 'blue' }, tested: 'price', auto: 'point', steps: () => [t('The turn to start from')], glyph: '<path d="M12 12h3v3H9V9h9v9H6V6h15v15H3V3h18"/>',
    name: () => t('Square of Nine'), says: () => t('Prices around a chosen one on Gann’s number spiral. It counts in whatever units a price is written in, so a coin quoted in cents would get different lines. Check the count of hits before you trust them.'),
    opts: { every: { kind: 'pick', label: () => t('A line every'), start: '90', of: () => ['45', '90', '180', '360'].map(v => [v, `${v}°`] as const) }, turns: { kind: 'number', label: () => tc('Turns', 'around the middle'), start: 2, min: 1, max: 6, step: 1 } },
    build(c) { const a = c.a[0]!; c.dot(c.q[0]!, 4); c.level(a.p, a.t, c.t1, { w: 1.6 }); for (const x of nine(a.p, Number(c.opt('every', '90')), c.opt('turns', 2))) { const whole = Number.isInteger(x.turn); c.level(x.p, a.t, c.t1, whole ? { w: 1.6 } : { alpha: 0.7, dash: [4, 4] }); c.text({ x: Math.max(0, c.q[0]!.x) + 6, y: c.pr.y(x.p) - 8 }, `${Math.round(x.turn * 360)}° · ${money(x.p)}`); } },
  },
  {
    id: 'natural', family: 'gann', points: 1, ruler: 'none', look: { width: 1, color: 'blue' }, tested: 'time', auto: 'point', steps: () => [t('The turn to count from')], glyph: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>',
    name: () => t('Gann’s dates'), says: () => t('Marks the quarters of a year and anniversaries of a turn, which Gann watched for the next one.'), opts: { which: { kind: 'pick', label: () => t('Which'), start: 'both', of: () => [['both', t('Quarters, then years')], ['years', t('Years')], ['quarters', t('Quarters')]] } },
    build(c) { for (const x of dates(c)) { c.upright(x.t, x.years ? { w: 1.6 } : { alpha: 0.7, dash: [4, 4] }); c.text({ x: c.pr.x(x.t) + 4, y: c.pr.h - 12 }, x.years ? tn(x.years, '{n} year', '{n} years') : `${x.d}°`); } c.dot(c.q[0]!, 4); },
    figures: c => nextOf(c, dates(c).map(x => x.t)),
  },
];
function dates(c: Ctx): { t: number; years: number; d: number }[] {
  const a = c.a[0]!.t, which = c.opt('which', 'both'), out: { t: number; years: number; d: number }[] = [];
  if (which !== 'years') for (let y = 0; y < (which === 'quarters' ? 8 : 2); y++) for (const q of [90, 180, 270]) out.push({ t: a + (y * 360 + q) / 360 * YEAR, years: 0, d: y * 360 + q });
  for (let y = 1; y <= 16; y++) { const d = new Date(a); out.push({ t: Date.UTC(d.getUTCFullYear() + y, d.getUTCMonth(), d.getUTCDate(), 12), years: y, d: 0 }); } return which === 'quarters' ? out.filter(x => !x.years || x.years <= 8) : out;
}

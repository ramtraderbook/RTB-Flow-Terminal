import type { Turn } from '../../../macro/turns.ts';
import type { Ctx } from '../context.ts';
import { shaped } from '../auto.ts';
import { zigzag } from '../stats.ts';
import { shareOf, type Figure, type Tool } from '../tool.ts';
import { figure, lasted, names, t, tc, tn } from '../words.ts';
import { DAY } from '../../../macro/candles.ts';

/** The three rules every count of five waves must keep, on heights already turned so that the move goes up: true where one is kept. */
export function impulse(v: readonly number[]): { shape: boolean; second: boolean; third: boolean; fourth: boolean } {
  const [a, b, c, d, e, f] = v as [number, number, number, number, number, number], one = b - a, three = d - c, five = f - e;
  return { shape: b > a && c < b && d > c && d > b && e < d && f > e, second: c > a, third: !(three < one && three < five), fourth: e > b };
}
const keeps = (v: readonly number[]): boolean => { const r = impulse(v); return r.shape && r.second && r.third && r.fourth; };

/**
 * How many ways there are to count five waves between two turns that keep all three rules, each wave ending at the farthest turn of its stretch.
 * There are nearly always several, which is the honest thing to know about any one of them.
 */
export function countImpulses(z: readonly { readonly v: number; readonly high: boolean }[], most = 500): number {
  const n = z.length; if (n < 6) return 0; let found = 0;
  const wave = (i: number, j: number): boolean => { const up = z[j]!.v > z[i]!.v; for (let k = i + 1; k < j; k++) if (up ? z[k]!.v > z[j]!.v || z[k]!.v < z[i]!.v : z[k]!.v < z[j]!.v || z[k]!.v > z[i]!.v) return false; return true; };
  const go = (at: number[]): void => {
    if (found >= most) return; const i = at[at.length - 1]!, step = at.length; if (step === 5) { if (z[n - 1]!.high !== z[i]!.high && wave(i, n - 1) && keeps([...at, n - 1].map(k => z[k]!.v))) found++; return; }
    for (let j = i + 1; j < n - 1; j += 2) if (wave(i, j)) { if (step === 2 && z[j]!.v <= z[0]!.v) break; go([...at, j]); }
  };
  go([0]); return found;
}

const heights = (c: Ctx): number[] => { const s = Math.sign(c.a[Math.min(1, c.n - 1)]!.p - c.a[0]!.p) || 1; return c.a.map(q => s * c.f(q.p)); };
const lamp = (label: string, ok: boolean, no: 'no' | 'near' = 'no'): Figure => figure(label, ok ? t('Kept') : t('Broken'), ok ? 'ok' : no);
const legs = (c: Ctx): void => { c.line(c.q); for (const q of c.q) c.dot(q, 2.5); };
const ratio = (v: readonly number[], i: number, j: number): string => shareOf(Math.abs(v[i + 1]! - v[i]!) / Math.abs(v[j + 1]! - v[j]!));
const clicks = (letters: readonly string[]) => (): readonly string[] => letters.map((x, i) => i === 0 ? t('Where the count starts') : t('The end of {wave}', { wave: x }));

/** The fewest and largest turns of a stretch that still show its shape: at most `most` of them, ends included. */
export function turnsFor(turns: readonly Turn[], d0: number, d1: number, most = 22): Turn[] {
  for (const size of [0.06, 0.08, 0.1, 0.13, 0.17, 0.22, 0.3, 0.4, 0.55, 0.8, 1.2]) { const z = zigzag(turns, size, d0, d1); if (z.length <= most) return z; } return zigzag(turns, 1.2, d0, d1).slice(0, most);
}

const labelled = (id: string, letters: readonly string[], name: () => string, says: () => string, glyph: string, figures?: Tool['figures'], test?: (v: readonly number[]) => boolean): Tool => ({
  id, family: 'waves', points: letters.length, look: { width: 2, color: 'blue' }, auto: test ? shaped([letters.length, q => { const s = Math.sign(q[1]!.p - q[0]!.p); return test(q.map(x => s * Math.log(x.p))); }]) : 'turns', steps: clicks(letters), glyph, name, says, build(c) { legs(c); names(c, letters); }, ...(figures ? { figures } : {}),
});
/** What a correction of three waves is called by how much of the first the second took back. */
export function correction(v: readonly number[]): 'zigzag' | 'flat' | 'expanded' | 'running' | 'between' {
  const [a, b, c, d] = v as [number, number, number, number], back = (b - c) / (b - a), past = (d - b) / (b - a); return back > 1.02 ? past >= 0 ? 'expanded' : 'running' : back >= 0.9 ? 'flat' : back <= 0.79 ? 'zigzag' : 'between';
}

export const WAVES: readonly Tool[] = [
  labelled('impulse', ['0', '1', '2', '3', '4', '5'], () => t('Five waves'), () => t('Draws an Elliott impulse and checks its three rules with lamps. It also shows what a count leaves out: how many other counts of the same stretch keep the rules.'), '<path d="M3 20.5 7 12.5l3 4 5-12 3 6 3-7"/>', c => {
    if (c.n < 6) return []; const v = heights(c), r = impulse(v), days = c.days, out = [lamp(t('2 does not pass the start of 1'), r.second), lamp(t('3 is not the shortest'), r.third), lamp(t('4 does not overlap 1'), r.fourth)];
    out.push(figure(t('3 against 1'), ratio(v, 2, 0)), figure(t('5 against 1'), ratio(v, 4, 0)));
    if (days) { const n = c.memo('counts', () => { const s = Math.sign(c.a[1]!.p - c.a[0]!.p) || 1, d0 = c.day(c.a[0]!.t), d1 = c.day(c.a[5]!.t), z = turnsFor(c.env.turns, d0 + 1, d1 - 1, 20).map(q => ({ v: s * c.f(q.p), high: (q.side === 'high') === (s > 0) })); while (z.length && !z[0]!.high) z.shift(); while (z.length && z[z.length - 1]!.high) z.pop(); return countImpulses([{ v: v[0]!, high: false }, ...z, { v: v[5]!, high: true }]); }); out.push(figure(t('Counts of this stretch that keep the rules'), n >= 500 ? t('more than {n}', { n: 500 }) : String(n), n > 3 ? 'near' : undefined)); } return out;
  }, keeps),
  labelled('abc', ['0', 'A', 'B', 'C'], () => t('Three waves back'), () => t('Names a correction as a zigzag, a flat or one of the flat’s two unusual forms.'), '<path d="M4.5 4.5 9.5 15.5l4-7 6 11"/>', c => {
    if (c.n < 4) return []; const v = heights(c), kind = correction(v); return [figure(t('Pattern'), ({ zigzag: t('Zigzag'), flat: tc('Flat', 'a correction'), expanded: t('Expanded flat'), running: t('Running flat'), between: t('Between a zigzag and a flat') })[kind]), figure(t('B took back'), t('{share} of A', { share: ratio(v, 1, 0) })), figure(t('C against A'), ratio(v, 2, 0)), lamp(t('C goes past A'), v[3]! > v[1]!, 'near')];
  }, v => correction(v) !== 'between' && correction(v) !== 'running' && v[3]! > v[1]!),
  labelled('fiveback', ['0', 'A', 'B', 'C', 'D', 'E'], () => t('Wave triangle'), () => t('Five waves that narrow towards a price, each shorter than the one before.'), '<path d="M3 4.5 7 19.5l4-11 4 8 3-5 3 3"/>', c => { if (c.n < 6) return []; const v = c.a.map(q => c.f(q.p)), l = v.slice(1).map((x, i) => Math.abs(x - v[i]!)); return ['B', 'C', 'D', 'E'].map((x, i) => lamp(t('{wave} is shorter than the one before', { wave: x }), l[i + 1]! < l[i]!)); }, v => { const l = v.slice(1).map((x, i) => Math.abs(x - v[i]!)); return l.every((x, i) => i === 0 || x < l[i - 1]!); }),
  labelled('wxy', ['0', 'W', 'X', 'Y'], () => t('Double three'), () => t('Two corrections joined by a third one.'), '<path d="M3 4.5 8 14.5l4-6 7 11"/><path d="M15 5.5h6"/>', c => c.n < 4 ? [] : [figure(t('Y against W'), ratio(c.a.map(q => c.f(q.p)), 2, 0)), figure(t('It took'), lasted((c.a[3]!.t - c.a[0]!.t) / DAY))]),
  labelled('wxyxz', ['0', 'W', 'X', 'Y', 'X', 'Z'], () => t('Triple three'), () => t('Three corrections joined by two others.'), '<path d="M2.5 3.5 6.5 12.5l3-5 4 9 3-5 5 9"/>', c => c.n < 6 ? [] : [figure(t('Y against W'), ratio(c.a.map(q => c.f(q.p)), 2, 0)), figure(t('Z against W'), ratio(c.a.map(q => c.f(q.p)), 4, 0)), figure(t('It took'), lasted((c.a[5]!.t - c.a[0]!.t) / DAY))]),
];

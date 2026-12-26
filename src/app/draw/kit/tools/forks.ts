import type { Anchor } from '../../model.ts';
import type { Ctx, PriceAt } from '../context.ts';
import { LEAST } from '../evidence.ts';
import { nearOf, touchesOf } from '../stats.ts';
import { levelsOf, shareOf, type Tool } from '../tool.ts';
import { atEnd, dayWords, figure, names, t, tn, yearlyText } from '../words.ts';

/**
 * A pitchfork: from a handle through the middle of two later turns, and the same line through each of them. Where the handle starts makes its
 * forms: at the first turn (Andrews), half way in price to the second (Schiff), half way in both (modified), or from the middle of the first leg
 * through the third turn (inside).
 */
export const FORMS = ['andrews', 'schiff', 'modified', 'inside'] as const;
export type ForkForm = typeof FORMS[number];
const formName = (f: ForkForm): string => ({ andrews: t('Andrews'), schiff: t('Schiff'), modified: t('Modified Schiff'), inside: t('Inside') })[f];

export interface Fork { readonly from: Anchor; readonly through: Anchor; /** The middle line, and the line a share `r` of the way out to the turns: 1 and -1 are the tines. */ readonly line: (r: number) => PriceAt; readonly t0: number }
export function forkOf(c: Ctx, form: ForkForm): Fork | null {
  const [a, b, x] = c.a; if (!a || !b || !x) return null; const mid = (p: Anchor, q: Anchor): Anchor => ({ t: (p.t + q.t) / 2, p: c.mix(p.p, q.p, 0.5) });
  const from = form === 'andrews' ? a : form === 'schiff' ? { t: a.t, p: c.mix(a.p, b.p, 0.5) } : mid(a, b), through = form === 'inside' ? x : mid(b, x); if (from.t === through.t) return null;
  const k = (c.f(through.p) - c.f(from.p)) / (through.t - from.t), base = (at: number): number => c.f(from.p) + k * (at - from.t), out = c.f(b.p) - base(b.t);
  return { from, through, line: r => at => c.g(base(at) + r * out), t0: form === 'inside' ? Math.min(a.t, b.t) : Math.min(b.t, x.t) };
}
const lines = (c: Ctx): number[] => { const out = levelsOf(c.opt('levels', '0.5, 1')).filter(v => v > 0); return [0, ...out.flatMap(v => [v, -v])]; };
const formOf = (c: Ctx): ForkForm => { const f = c.opt('form', 'andrews') as ForkForm; return FORMS.includes(f) ? f : 'andrews'; };
/** How many of the turns since its last point each form's lines would have met, counted as the card counts its own (evidence.ts). */
function kept(c: Ctx): { form: ForkForm; n: number }[] {
  if (!c.days || c.a.length < 3) return []; const from = c.day(Math.max(...c.a.map(q => q.t))) + 4;
  return FORMS.map(form => { const f = forkOf(c, form), met = new Set<number>(); if (f) for (const r of lines(c)) for (const q of touchesOf(c.env.turns, c.days!, f.line(r), from, c.days!.n - 1, nearOf(c.days!), LEAST)) met.add(q.day); return { form, n: met.size }; });
}

export const FORKS: readonly Tool[] = [
  {
    id: 'fork', family: 'forks', points: 3, look: { width: 1 }, tested: 'price', auto: 'turns', steps: () => [t('The first turn'), t('The second turn'), t('The third turn')], glyph: '<path d="M3 20.5 21 9.5M10 9.5l11-6M13 20.5l8-5"/><path d="m10 9.5 3 11"/>',
    name: () => t('Pitchfork'), says: () => t('From three turns, the middle line runs between the last two and the outer lines pass through them. Draws all four forms from the same points and shows which one matched the market since.'),
    opts: { form: { kind: 'pick', label: () => t('Form'), start: 'andrews', of: () => FORMS.map(f => [f, formName(f)] as const) }, levels: { kind: 'levels', label: () => t('Lines on each side'), start: '0.5, 1' } },
    build(c) {
      const [a, b, x] = c.a; if (!x) { if (a && b) c.line([c.q[0]!, c.q[1]!]); return; } const f = forkOf(c, formOf(c)); if (!f || !a || !b) { c.line(c.q); return; }
      c.line([c.at(a.t, a.p), c.at(f.from.t, f.from.p)], { w: 1, alpha: 0.6 }); c.line([c.q[1]!, c.q[2]!], { w: 1, alpha: 0.7 }); const wide = Math.max(1, ...lines(c)); c.between(f.line(-1), f.line(1), f.t0, c.t1, { alpha: 0.05, soft: true });
      c.curve(f.line(0), f.from.t, c.t1, { w: 1.6 }); for (const r of lines(c)) if (r !== 0) { c.curve(f.line(r), f.t0, c.t1, Math.abs(r) === 1 ? {} : { alpha: 0.6, w: 1, dash: [4, 4] }); if (Math.abs(r) !== 1 || wide > 1) atEnd(c, f.line(r), c.t1, shareOf(Math.abs(r))); }
      names(c, ['A', 'B', 'C']);
    },
    figures(c) {
      const f = forkOf(c, formOf(c)); if (!f) return []; const all = kept(c), best = Math.max(0, ...all.map(x => x.n));
      return [figure(t('Middle line'), yearlyText(Math.log(f.line(0)(f.from.t + 86_400_000 * 100) / f.line(0)(f.from.t)), 86_400_000 * 100)), ...all.map(x => figure(formName(x.form), tn(x.n, '{n} turn touched since', '{n} turns touched since'), x.n === best && best > 0 ? 'ok' : undefined))];
    },
  },
  {
    id: 'forkfan', family: 'forks', points: 3, look: { width: 1 }, tested: 'price', auto: 'turns', steps: () => [t('The first turn'), t('The second turn'), t('The third turn')], glyph: '<path d="M3 20.5 20 3.5M3 20.5 21 9.5M3 20.5l18-5"/><path d="m17 4.5 3 12"/>',
    name: () => t('Pitchfan'), says: () => t('Lines from the first turn through shares of the line between the next two.'), opts: { levels: { kind: 'levels', label: () => t('Shares'), start: '0, 0.25, 0.5, 0.75, 1' } },
    build(c) {
      const [a, b, x] = c.a; if (!a || !b) return; if (!x) { c.line([c.q[0]!, c.q[1]!]); return; } c.line([c.q[1]!, c.q[2]!], { w: 1, alpha: 0.7 });
      for (const v of levelsOf(c.opt('levels', '0, 0.25, 0.5, 0.75, 1'))) { const at = { t: b.t + (x.t - b.t) * v, p: c.mix(b.p, x.p, v) }; if (at.t <= a.t) continue; const p = c.through(a, at); c.curve(p, a.t, c.t1, v === 0.5 ? { w: 1.6 } : {}); atEnd(c, p, c.t1, shareOf(v)); }
      names(c, ['A', 'B', 'C']);
    },
  },
];

/**
 * The picture of the Macro view's Horizon: a price up to today, the fan of the two years ahead, and ten example ways through it, twice: once the fan leans
 * up, once down (horizon-ways.ts: all of it invented). The ways run on from today together; whoever ends outside the outer range has a hollow end, and
 * beside the fan stands how many ended in each range. One movement, run by the picture's own clock (SMIL, no script); who asked for no movement gets the
 * end of the first.
 */
import { t } from '../../i18n.ts';
import { ARRIVES, ENDS_AT, EXAMPLES, GOES, INNER, OUTER, SETS_OUT, THERE, inside, placeOf, wayAt } from './horizon-ways.ts';
import { add, text } from './svg.ts';

const SECONDS = 9 * EXAMPLES.length, STEPS = 60, f1 = (v: number): string => v.toFixed(1);
let pictures = 0;

export function horizonPicture(s: SVGSVGElement): void {
  const moves = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const x0 = 4, now = 126, end = 334, unit = 38, top = 21, foot = 175, uid = `pdhz${++pictures}`, defs = add(s, 'defs');
  const x = (u: number): number => now + (end - now) * u, line = (at: (u: number) => number): string[] => Array.from({ length: STEPS + 1 }, (_, i) => `${f1(x(i / STEPS))},${f1(at(i / STEPS))}`);
  text(s, t('Horizon'), { x: x0, y: 13.5, class: 'pd-v-title' }); text(s, t('Macro'), { x: 396, y: 13.5, 'text-anchor': 'end', class: 'pd-hl-foot' });
  add(s, 'line', { x1: now + 0.5, x2: now + 0.5, y1: top, y2: foot + 3, class: 'pd-tr-div' });
  for (const [u, words] of [[0, t('Today')], [0.5, t('A year')], [1, t('2 years')]] as const) text(s, words, { x: f1(x(u)), y: foot + 13, 'text-anchor': 'middle', class: 'pd-hl-foot' });
  const ended = (range: number): number => ENDS_AT.filter(v => inside(v, range)).length;
  text(s, t('Ten example paths ahead: {outer} end inside the outer range, {inner} inside the inner one', { outer: ended(OUTER), inner: ended(INNER) }), { x: x0, y: 206, class: 'pd-hl-foot' });

  EXAMPLES.forEach((ex, k) => {
    if (k && !moves) return; const y = (v: number): number => ex.y - v * unit, all = add(s, 'g', { opacity: k ? 0 : 1 });
    /** `at`: shares of this example's part of the round. */
    const animate = (node: Element, attributeName: string, values: readonly number[], at: readonly number[]): void => {
      if (moves) add(node, 'animate', { attributeName, dur: `${SECONDS}s`, repeatCount: 'indefinite', values: [values[0], ...values, values.at(-1)].join(';'), keyTimes: [0, ...at.map(u => Number(((k + u) / EXAMPLES.length).toFixed(4))), 1].join(';') });
    };
    animate(all, 'opacity', [0, 1, 1, 0], [0, THERE, GOES, 1]);

    // The fan: the outer range, the inner one over it, and the middle.
    for (const [range, cls] of [[OUTER, 'pd-zouter'], [INNER, 'pd-zinner']] as const) add(all, 'path', { d: `M${line(u => y(placeOf(ex, u, range))).join('L')}L${line(u => y(placeOf(ex, u, -range))).reverse().join('L')}Z`, class: cls });
    add(all, 'path', { d: `M${line(u => y(placeOf(ex, u, 0))).join('L')}`, class: 'pd-zmid' });

    // The ten ways, as far as the time has come.
    const wide = end - now + 8, clip = add(add(defs, 'clipPath', { id: `${uid}-${k}` }), 'rect', { x: now, y: top - 6, width: wide, height: foot - top + 12 }); animate(clip, 'width', [0, 0, wide - 8, wide, wide], [0, SETS_OUT, ARRIVES, ARRIVES, 1]);
    const run = add(all, 'g', { 'clip-path': `url(#${uid}-${k})` });
    ENDS_AT.forEach((v, way) => {
      const out = !inside(v, OUTER); add(run, 'path', { d: `M${line(u => y(placeOf(ex, u, wayAt(way, u)))).join('L')}`, class: out ? 'pd-zway pd-zout' : 'pd-zway' }); add(run, 'circle', { cx: end, cy: f1(y(placeOf(ex, 1, v))), r: 2.9, class: out ? 'pd-zend pd-zout' : 'pd-zend' });
    });

    // What is known: the price up to today, and the day itself.
    const step = (now - x0) / (ex.past.length - 1); add(all, 'path', { d: `M${ex.past.map((v, i) => `${f1(x0 + i * step)},${f1(y(v))}`).join('L')}`, class: 'pd-zpast' }); add(all, 'circle', { cx: now, cy: ex.y, r: 3.6, class: 'pd-cdot' });

    // How many of the ten ended in each range: it stands once they have arrived.
    const count = add(all, 'g'); animate(count, 'opacity', [0, 0, 1, 1], [0, ARRIVES, ARRIVES + 0.05, 1]);
    for (const [range, at] of [[INNER, end + 9], [OUTER, end + 38]] as const) {
      const a = y(placeOf(ex, 1, range)), b = y(placeOf(ex, 1, -range)); add(count, 'path', { d: `M${at - 3},${f1(a)}h3V${f1(b)}h-3`, class: 'pd-zspan' });
      text(count, `${ended(range)}/${ENDS_AT.length}`, { x: at + 3, y: f1(range === INNER ? (a + b) / 2 + 3.2 : a + 9), class: 'pd-zcount' });
    }
  });
}

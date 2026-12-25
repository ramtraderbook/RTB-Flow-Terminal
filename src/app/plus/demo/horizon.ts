/**
 * The picture of the Macro view's Horizon: a price up to today, the fan of the two years ahead, and ten example ways through it (horizon-ways.ts: all of
 * it invented). They run on from today together; whoever ends outside the outer range has a hollow end, and beside the fan stands how many ended in
 * each range. One movement, run by the picture's own clock (SMIL, no script); who asked for no movement gets their end.
 */
import { t } from '../../i18n.ts';
import { ANEW, ARRIVES, ENDS_AT, FADES, INNER, OUTER, PAST, inside, opened, wayAt } from './horizon-ways.ts';
import { add, text } from './svg.ts';

const SECONDS = 9, STEPS = 60, f1 = (v: number): string => v.toFixed(1);
let pictures = 0;

export function horizonPicture(s: SVGSVGElement): void {
  const moves = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const x0 = 4, now = 126, end = 334, mid = 98, unit = 44, top = 21, foot = 175, uid = `pdhz${++pictures}`;
  const x = (u: number): number => now + (end - now) * u, y = (v: number): number => mid - v * unit, clock = { dur: `${SECONDS}s`, repeatCount: 'indefinite' };
  const animate = (node: Element, attributeName: string, values: readonly (string | number)[], at: readonly number[], more: Record<string, string> = {}): void => {
    if (moves) add(node, more.type ? 'animateTransform' : 'animate', { attributeName, ...more, ...clock, values: values.join(';'), keyTimes: at.join(';') });
  };
  text(s, t('Horizon'), { x: x0, y: 13.5, class: 'pd-v-title' }); text(s, t('Macro'), { x: 396, y: 13.5, 'text-anchor': 'end', class: 'pd-hl-foot' });

  // The fan: the outer range, the inner one over it, and the middle.
  const edge = (range: number, side: 1 | -1): string[] => Array.from({ length: STEPS + 1 }, (_, i) => `${f1(x(i / STEPS))},${f1(y(side * range * opened(i / STEPS)))}`);
  for (const [range, cls] of [[OUTER, 'pd-zouter'], [INNER, 'pd-zinner']] as const) add(s, 'path', { d: `M${edge(range, 1).join('L')}L${edge(range, -1).reverse().join('L')}Z`, class: cls });
  add(s, 'line', { x1: now, x2: end, y1: mid, y2: mid, class: 'pd-zmid' });

  // The ten ways, as far as the time has come.
  const defs = add(s, 'defs'), wide = end - now + 8, clip = add(add(defs, 'clipPath', { id: `${uid}-so` }), 'rect', { x: now, y: top - 6, width: wide, height: foot - top + 12 });
  animate(clip, 'width', [0, wide - 8, wide, wide, 0, 0], [0, ARRIVES, ARRIVES, ANEW, ANEW, 1]);
  const run = add(s, 'g', { 'clip-path': `url(#${uid}-so)` }); animate(run, 'opacity', [1, 1, 0, 1, 1], [0, FADES, ANEW, ANEW, 1]);
  ENDS_AT.forEach((v, way) => {
    const d = Array.from({ length: STEPS + 1 }, (_, i) => `${f1(x(i / STEPS))},${f1(y(wayAt(way, i / STEPS)))}`).join('L'), out = !inside(v, OUTER);
    add(run, 'path', { d: `M${d}`, class: out ? 'pd-zway pd-zout' : 'pd-zway' }); add(run, 'circle', { cx: end, cy: f1(y(v)), r: 2.9, class: out ? 'pd-zend pd-zout' : 'pd-zend' });
  });

  // What is known: the price up to today, and the day itself.
  const step = (now - x0) / (PAST.length - 1); add(s, 'path', { d: `M${PAST.map((v, i) => `${f1(x0 + i * step)},${f1(y(v))}`).join('L')}`, class: 'pd-zpast' });
  add(s, 'line', { x1: now + 0.5, x2: now + 0.5, y1: top, y2: foot + 3, class: 'pd-tr-div' }); add(s, 'circle', { cx: now, cy: mid, r: 3.6, class: 'pd-cdot' });
  for (const [u, words, anchor] of [[0, t('Today'), 'middle'], [0.5, t('A year'), 'middle'], [1, t('2 years'), 'middle']] as const) text(s, words, { x: f1(x(u)), y: foot + 13, 'text-anchor': anchor, class: 'pd-hl-foot' });

  // How many of the ten ended in each range: it stands once they have arrived.
  const ended = (range: number): number => ENDS_AT.filter(v => inside(v, range)).length;
  const count = add(s, 'g'); animate(count, 'opacity', [0, 0, 1, 1, 0, 0], [0, ARRIVES, ARRIVES + 0.03, FADES, ANEW, 1]);
  for (const [range, at] of [[INNER, end + 9], [OUTER, end + 38]] as const) {
    const a = y(range), b = y(-range); add(count, 'path', { d: `M${at - 3},${f1(a)}h3V${f1(b)}h-3`, class: 'pd-zspan' });
    text(count, `${ended(range)}/${ENDS_AT.length}`, { x: at + 3, y: f1(range === INNER ? mid + 3.2 : a + 9), class: 'pd-zcount' });
  }
  text(s, t('Ten example paths ahead: {outer} end inside the outer range, {inner} inside the inner one', { outer: ended(OUTER), inner: ended(INNER) }), { x: x0, y: 206, class: 'pd-hl-foot' });
}

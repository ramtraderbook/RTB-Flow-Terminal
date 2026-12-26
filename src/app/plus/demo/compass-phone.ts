/**
 * The picture of the Compass's signals on a phone: an example line (compass-line.ts: all of it invented) runs through the seven zones, and at each of its
 * four signals the mark flies over to a phone, where the message comes in above those before it. It is one movement, run by the picture's own clock (SMIL,
 * no script); who asked for no movement gets the picture as it stands at the line's end, all four messages on the phone.
 */
import { t } from '../../i18n.ts';
import { zoneName } from '../../macro/compass-words.ts';
import { LINE, ZONES, ZONE_COUNT, eased, signals } from './compass-line.ts';
import { add, text } from './svg.ts';

/** The round in seconds; the shares of it at which the line is at its end, all goes out, and it starts anew; how long a mark flies, and a message takes to come in. */
const SECONDS = 13, RUNS = 0.72, FADES = 0.95, ANEW = 0.97, FLIES = 0.034, COMES = 0.014;
const f1 = (v: number): string => v.toFixed(1), f4 = (v: number): string => v.toFixed(4);
let pictures = 0;

export function compassPhonePicture(s: SVGSVGElement): void {
  const moves = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches), uid = `pdph${++pictures}`;
  const x0 = 4, x1 = 238, top = 21, foot = 185, tall = foot - top, from = 88, now = 228;
  const y = (q: number): number => foot - q * tall, x = (share: number): number => from + (now - from) * share, clock = { dur: `${SECONDS}s`, repeatCount: 'indefinite' }, join = (list: readonly (string | number)[]): string => list.join(';');
  const steady = (node: Element, attributeName: string, values: readonly (string | number)[], at: readonly number[]): void => { if (moves) add(node, 'animate', { attributeName, ...clock, values: join(values), keyTimes: join(at.map(f4)) }); };
  const travels = (node: Element, values: readonly string[], at: readonly number[], soft: boolean): void => {
    if (moves) add(node, 'animateTransform', { attributeName: 'transform', type: 'translate', ...clock, values: join(values), keyTimes: join(at.map(f4)), ...(soft ? { calcMode: 'spline', keySplines: join(at.slice(1).map(() => '.364 0 .636 1')) } : {}) });
  };

  // The zones, and the line through them: all of it pale, and in the zones' colours as far as it has run.
  text(s, t('Compass'), { x: x0, y: 13.5, class: 'pd-v-title' });
  const defs = add(s, 'defs'), ink = add(defs, 'linearGradient', { id: `${uid}-ink`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: f1(y(0)), y2: f1(y(1)) });
  for (const z of ZONES) {
    for (const end of [z, z + 1]) add(ink, 'stop', { offset: f4(end / ZONE_COUNT), class: `pd-c${z} pd-cstop` });
    add(s, 'rect', { x: x0, y: f1(y((z + 1) / ZONE_COUNT)), width: x1 - x0, height: f1(tall / ZONE_COUNT), class: `pd-c${z} pd-cband` });
    text(s, zoneName(z), { x: x0 + 6, y: f1(y((z + 0.5) / ZONE_COUNT) + 3.2), class: 'pd-cname' });
  }
  for (const z of ZONES.slice(1)) add(s, 'line', { x1: x0, x2: x1, y1: f1(y(z / ZONE_COUNT)), y2: f1(y(z / ZONE_COUNT)), class: 'pd-hl-grid' });
  const steps = 14, at = (k: number, u: number): string => `${f1(x((k + u) / (LINE.length - 1)))},${f1(y(LINE[k]! + (LINE[k + 1]! - LINE[k]!) * eased(u)))}`;
  const d = `M${at(0, 0)}${LINE.slice(1).flatMap((_, k) => Array.from({ length: steps }, (_x, i) => `L${at(k, (i + 1) / steps)}`)).join('')}`, wide = now - from + 3;
  add(s, 'path', { d, class: 'pd-cline pd-cpale' });
  const clip = add(add(defs, 'clipPath', { id: `${uid}-so` }), 'rect', { x: from - 2, y: top - 4, width: wide, height: tall + 8 }); steady(clip, 'width', [2, wide, wide, 2, 2], [0, RUNS, ANEW, ANEW, 1]);
  const known = add(s, 'g', { 'clip-path': `url(#${uid}-so)` }); steady(known, 'opacity', [1, 1, 0, 1, 1], [0, FADES, ANEW, ANEW, 1]);
  add(known, 'path', { d, class: 'pd-cline', stroke: `url(#${uid}-ink)` });

  // The phone, its lower end going out; its messages lie one under the other, the newest on top.
  const px = 252, wideOf = 144, card = { x: px + 7, y: 23, w: wideOf - 14, h: 35, step: 39 };
  const out = add(defs, 'linearGradient', { id: `${uid}-out`, x1: 0, x2: 0, y1: 0, y2: 1 }); add(out, 'stop', { offset: '.86', 'stop-color': '#fff' }); add(out, 'stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': 0 });
  add(add(defs, 'mask', { id: `${uid}-low`, maskUnits: 'userSpaceOnUse', x: px - 2, y: 0, width: wideOf + 4, height: 192 }), 'rect', { x: px - 2, y: 0, width: wideOf + 4, height: 192, fill: `url(#${uid}-out)` });
  const phone = add(s, 'g', { mask: `url(#${uid}-low)` });
  add(phone, 'rect', { x: px, y: 2, width: wideOf, height: 230, rx: 17, class: 'pd-pbody' }); add(phone, 'rect', { x: px + 3.5, y: 5.5, width: wideOf - 7, height: 224, rx: 13.5, class: 'pd-pscreen' });
  add(phone, 'rect', { x: px + wideOf / 2 - 15, y: 10.5, width: 30, height: 5.6, rx: 2.8, class: 'pd-pcam' });

  // Each signal: its mark on the line, the same mark on its way over, and its message.
  const mark = (into: Element, mx: number, my: number, deep: boolean, cls: string): SVGElement => deep ? add(into, 'path', { d: `M${f1(mx)},${f1(my - 4.6)}l4.6,4.6l-4.6,4.6l-4.6,-4.6Z`, class: cls }) : add(into, 'circle', { cx: f1(mx), cy: f1(my), r: 3.7, class: cls });
  const given = signals().sort((a, b) => a.at - b.at), comes = given.map(m => m.at * RUNS + FLIES), sx = card.x + 14, sy = card.y + card.h / 2;
  given.forEach((m, i) => {
    const zone = ZONES[Math.round(m.edge * ZONE_COUNT) - (m.edge < 0.5 ? 1 : 0)]!, mx = x(m.at), my = y(m.edge), name = zoneName(zone), here = comes[i]!, later = comes.slice(i + 1);
    mark(known, mx, my, m.deep, 'pd-csign');
    const g = add(phone, 'g', { transform: `translate(0 ${later.length * card.step})` }), put = (k: number): string => `0 ${f1(k * card.step)}`;
    add(g, 'rect', { x: card.x, y: card.y, width: card.w, height: card.h, rx: 8, class: 'pd-pcard' }); mark(g, sx, sy, m.deep, `pd-c${zone} pd-psign`);
    // A long name in letters small enough for the room there is; a sign of Chinese or Japanese is as wide as it is tall.
    const long = [...name].reduce((w, c) => w + (c.codePointAt(0)! > 0x2e7f ? 1 : 0.58), 0), size = Math.min(11, (card.w - 34) / long);
    text(g, t('Compass'), { x: card.x + 28, y: card.y + 14, class: 'pd-papp' }); text(g, name, { x: card.x + 28, y: card.y + 27, class: 'pd-pname', style: `font-size: ${size.toFixed(1)}px` });
    steady(g, 'opacity', [0, 0, 1, 1, 0, 0], [0, here, here + COMES, FADES, ANEW, 1]);
    travels(g, [put(-0.3), put(-0.3), put(0), ...later.flatMap((_, k) => [put(k), put(k + 1)]), put(later.length)], [0, here, here + COMES, ...later.flatMap(a => [a, a + COMES]), 1], false);
    if (!moves) return;
    const fly = add(s, 'g', { opacity: 0 }), leaves = here - FLIES; mark(fly, 0, 0, m.deep, `pd-c${zone} pd-psign`);
    add(fly, 'animateMotion', { ...clock, path: `M${f1(mx)},${f1(my)}Q${f1((mx + sx) / 2)},${f1(Math.min(my, sy) - 22)} ${f1(sx)},${f1(sy)}`, calcMode: 'linear', keyPoints: '0;0;1;1', keyTimes: join([0, leaves, here, 1].map(f4)) });
    add(fly, 'animate', { attributeName: 'opacity', ...clock, calcMode: 'discrete', values: '0;1;0', keyTimes: join([0, leaves, here].map(f4)) });
  });

  // Where the line is.
  const across = add(s, 'g', { transform: `translate(${now} 0)` }), dot = add(across, 'g', { transform: `translate(0 ${f1(y(LINE.at(-1)!))})` }), spot = add(dot, 'circle', { r: 3.6, class: 'pd-cdot' });
  travels(across, [`${from} 0`, `${now} 0`, `${now} 0`, `${from} 0`, `${from} 0`], [0, RUNS, ANEW, ANEW, 1], false); steady(spot, 'opacity', [1, 1, 0, 1, 1], [0, FADES, ANEW, ANEW, 1]);
  travels(dot, [...LINE, LINE.at(-1)!, LINE[0]!, LINE[0]!].map(q => `0 ${f1(y(q))}`), [...LINE.map((_, i) => RUNS * i / (LINE.length - 1)), ANEW, ANEW, 1], true);
  text(s, t('One message per signal, even with the page closed'), { x: x0, y: 206, class: 'pd-hl-foot' });
}

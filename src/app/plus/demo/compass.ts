/**
 * The picture of the Macro view's Compass: seven zones, an example line through them with the marks of its signals, and the gauge that goes
 * with it; then a price of a day to come and what the gauge would say to that (compass-line.ts: all of it invented). It is one movement, run by
 * the picture's own clock (SMIL, no script); who asked for no movement gets the picture as it stands once the line has come to today.
 */
import { t } from '../../i18n.ts';
import { zoneName } from '../../macro/compass-words.ts';
import { arcOf, meter, turnOf } from '../../macro/meter-shape.ts';
import { ANEW, ASKS, ENDS, FADES, LEGS, LINE, SUPPOSED, TODAY, ZONES, ZONE_COUNT, eased, passes, signals, zoneAt } from './compass-line.ts';
import { add, text } from './svg.ts';

const SECONDS = 10, f1 = (v: number): string => v.toFixed(1), f4 = (v: number): string => v.toFixed(4);
let pictures = 0;

export function compassPicture(s: SVGSVGElement): void {
  const moves = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const x0 = 4, x1 = 262, top = 21, foot = 175, tall = foot - top, from = 84, now = 216, asked = 247, uid = `pdcp${++pictures}`;
  const y = (q: number): number => foot - q * tall, clock = { dur: `${SECONDS}s`, repeatCount: 'indefinite' }, join = (list: readonly (string | number)[]): string => list.join(';');
  /** Move a node from place to place, each stretch eased at both ends as the line's are. */
  const along = (node: Element, type: string, values: readonly string[], at: readonly number[]): void => {
    if (moves) add(node, 'animateTransform', { attributeName: 'transform', type, ...clock, calcMode: 'spline', values: join(values), keyTimes: join(at.map(f4)), keySplines: join(at.slice(1).map(() => '.364 0 .636 1')) });
  };
  const steady = (node: Element, attributeName: string, values: readonly (string | number)[], at: readonly number[], more: Record<string, string> = {}): void => { if (moves) add(node, more.type ? 'animateTransform' : 'animate', { attributeName, ...more, ...clock, values: join(values), keyTimes: join(at.map(f4)) }); };
  const switched = (node: Element, at: readonly { at: number; on: string }[]): void => { if (moves) add(node, 'animate', { attributeName: 'opacity', ...clock, calcMode: 'discrete', values: join(at.map(v => v.on)), keyTimes: join(at.map(v => f4(v.at))) }); };
  /** What the round has drawn goes out before the next begins, so nothing travels back across the picture. */
  const fades = (node: Element): void => steady(node, 'opacity', [1, 1, 0, 1, 1], [0, FADES, ANEW, ANEW, 1]);

  text(s, t('Compass'), { x: x0, y: 13.5, class: 'pd-v-title' }); text(s, t('Macro'), { x: 396, y: 13.5, 'text-anchor': 'end', class: 'pd-hl-foot' });
  const defs = add(s, 'defs'), ink = add(defs, 'linearGradient', { id: `${uid}-ink`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: f1(y(0)), y2: f1(y(1)) }), passed = passes(), rest = zoneAt(TODAY);
  for (const z of ZONES) {
    for (const end of [z, z + 1]) add(ink, 'stop', { offset: f4(end / ZONE_COUNT), class: `pd-c${z} pd-cstop` });
    add(s, 'rect', { x: x0, y: f1(y((z + 1) / ZONE_COUNT)), width: x1 - x0, height: f1(tall / ZONE_COUNT), class: `pd-c${z} pd-cband` });
    text(s, zoneName(z), { x: x0 + 6, y: f1(y((z + 0.5) / ZONE_COUNT) + 3.2), class: 'pd-cname' });
  }
  for (const z of ZONES.slice(1)) add(s, 'line', { x1: x0, x2: x1, y1: f1(y(z / ZONE_COUNT)), y2: f1(y(z / ZONE_COUNT)), class: 'pd-hl-grid' });

  // The line: every day of it pale, and in the zones' colours up to the day the gauge is at, with the marks of the signals it has passed.
  const steps = 14, at = (k: number, u: number): string => `${f1(from + (now - from) * (k + u) / (LINE.length - 1))},${f1(y(LINE[k]! + (LINE[k + 1]! - LINE[k]!) * eased(u)))}`;
  const d = `M${at(0, 0)}${LINE.slice(1).flatMap((_, k) => Array.from({ length: steps }, (_x, i) => `L${at(k, (i + 1) / steps)}`)).join('')}`, wide = now - from + 2;
  add(s, 'path', { d, class: 'pd-cline pd-cpale' });
  const clip = add(add(defs, 'clipPath', { id: `${uid}-so` }), 'rect', { x: from - 2, y: top - 4, width: wide, height: tall + 8 }); steady(clip, 'width', [2, wide, wide, 2, 2], [0, ENDS, ANEW, ANEW, 1]);
  const known = add(s, 'g', { 'clip-path': `url(#${uid}-so)` }); fades(known);
  add(known, 'path', { d, class: 'pd-cline', stroke: `url(#${uid}-ink)` });
  for (const m of signals()) {
    const mx = from + (now - from) * m.at, my = y(m.edge);
    if (m.deep) add(known, 'path', { d: `M${f1(mx)},${f1(my - 4.6)}l4.6,4.6l-4.6,4.6l-4.6,-4.6Z`, class: 'pd-csign' }); else add(known, 'circle', { cx: f1(mx), cy: f1(my), r: 3.4, class: 'pd-csign' });
  }
  // Today, and a price supposed on a day to come.
  add(s, 'line', { x1: now + 0.5, x2: now + 0.5, y1: top, y2: foot + 3, class: 'pd-tr-div' }); text(s, t('Today'), { x: now, y: foot + 13, 'text-anchor': 'middle', class: 'pd-hl-foot' });
  const ahead = add(s, 'g', { class: 'pd-cask' });
  add(ahead, 'path', { d: `M${now},${f1(y(TODAY))}L${asked},${f1(y(SUPPOSED))}`, class: 'pd-cway' });
  add(ahead, 'circle', { cx: asked, cy: f1(y(SUPPOSED)), r: 4.4, class: 'pd-cring' });
  add(ahead, 'path', { d: `M${asked + 2.4},${f1(y(SUPPOSED) + 2.4)}v11.4l2.9,-2.5l2,4.4l2,-.9l-2,-4.3h3.8Z`, class: 'pd-chand' });
  steady(ahead, 'opacity', [0, 0, 1, 1, 0, 0], [0, ASKS, ASKS + 0.02, FADES, ANEW, 1]);
  const across = add(s, 'g', { transform: `translate(${now} 0)` }), dot = add(across, 'g', { transform: `translate(0 ${f1(y(TODAY))})` }), spot = add(dot, 'circle', { r: 3.6, class: 'pd-cdot' });
  steady(across, 'transform', [`${from} 0`, `${now} 0`, `${now} 0`, `${from} 0`, `${from} 0`], [0, ENDS, ANEW, ANEW, 1], { type: 'translate' }); fades(spot);
  // The dot stays on today while a price after it is asked about.
  along(dot, 'translate', [...LINE, TODAY, LINE[0]!, LINE[0]!].map(q => `0 ${f1(y(q))}`), [...LINE.map((_, i) => ENDS * i / (LINE.length - 1)), ANEW, ANEW, 1]);

  // The gauge: a window as the bar has it, the zone the needle is in alight, and its name under it.
  const gx = 269, gy = 58, m = meter(127, 62, 13, 11, 38), cx = gx + m.w / 2, names = add(s, 'g');
  add(s, 'rect', { x: gx, y: gy, width: m.w, height: m.h, rx: 3, class: 'pd-cface' }); add(add(defs, 'clipPath', { id: `${uid}-in` }), 'rect', { x: 0, y: 0, width: m.w, height: m.h, rx: 3 });
  const inside = add(add(s, 'g', { transform: `translate(${gx} ${gy})` }), 'g', { 'clip-path': `url(#${uid}-in)` });
  for (const z of ZONES) {
    const arc = add(inside, 'path', { d: arcOf(m, z / ZONE_COUNT + (z ? 0.006 : 0), (z + 1) / ZONE_COUNT - (z < 6 ? 0.006 : 0)), class: `pd-c${z} pd-carc`, opacity: z === rest ? 1 : 0.38 });
    const name = text(names, zoneName(z), { x: cx, y: gy + m.h + 19, 'text-anchor': 'middle', class: 'pd-chere', opacity: z === rest ? 1 : 0 });
    switched(arc, passed.map(p => ({ at: p.at, on: p.zone === z ? '1' : '.38' }))); switched(name, passed.map(p => ({ at: p.at, on: p.zone === z ? '1' : '0' })));
  }
  const turn = (q: number): string => `${f1(turnOf(m, q))} ${f1(m.x)} ${f1(m.y)}`, needle = add(inside, 'g', { transform: `rotate(${turn(TODAY)})` });
  add(needle, 'line', { x1: f1(m.x), x2: f1(m.x), y1: f1(m.y), y2: f1(m.y - m.r), class: 'pd-cneedle' }); along(needle, 'rotate', [turn(LINE[0]!), ...LEGS.map(l => turn(l.b))], [0, ...LEGS.map(l => l.t1)]);
  text(s, t('Where every day stood, and what any price would read'), { x: x0, y: 206, class: 'pd-hl-foot' });
}

import { t } from '../i18n.ts';
import type { Palette } from '../theme.ts';
import { arcOf, discOf, held, meter, spotOf, tickOf, turnOf, type Meter } from './meter-shape.ts';
export * from './meter-shape.ts';

/**
 * The Macro view's gauges. Each shows one thing: where a reading stands among all its own days so far, from the lowest ever at the left to the
 * highest at the right. A reading in one of the two outer twentieths lights the gauge, and a faint mark says where it stood some weeks before.
 * A day before its rule was published is dashed and lights nothing: nobody could read it then.
 *
 * The first type is a small window as on a mixing desk, whose needle turns about a point under it: its tip runs from left to right and is read as a
 * place, where a half dial's goes up and over and is read as an angle. The others say the same in other ways, and a person picks theirs, with the
 * colour of the light and the face it falls on, in the Design Studio (studio.ts). The colours are macro.css's.
 */
export interface Reading { /** 0 to 1 among the days so far; NaN: none yet. */ readonly place: number; /** Before the rule was published. */ readonly early: boolean; readonly ready: boolean }

/** The outer twentieths: a reading there has been higher, or lower, on fewer than one in twenty of the days before. */
export const HIGH = 0.95, LOW = 0.05;

export const KINDS = ['window', 'half', 'lights', 'scale', 'number', 'year'] as const; export type GaugeKind = (typeof KINDS)[number];
/** `two`: warm where the reading says the price stands high, cold where it says low. */
export const LIGHTS = ['amber', 'green', 'cyan', 'theme', 'two'] as const; export type GaugeLight = (typeof LIGHTS)[number];
export const FACES = ['theme', 'paper', 'black'] as const; export type GaugeFace = (typeof FACES)[number];
/** How many days before the day shown the faint mark stands on; 0: there is none. */
export const BACKS = [0, 7, 28, 365] as const; export type GaugeBack = (typeof BACKS)[number];
export interface GaugeLook { readonly kind: GaugeKind; readonly light: GaugeLight; readonly face: GaugeFace; readonly back: GaugeBack }
export const GAUGE_LOOK: GaugeLook = { kind: 'window', light: 'amber', face: 'theme', back: 28 };
export function readGaugeLook(v: unknown): GaugeLook {
  const s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>, d = GAUGE_LOOK, one = <T>(x: unknown, all: readonly T[], or: T): T => all.includes(x as T) ? x as T : or;
  return { kind: one(s.kind, KINDS, d.kind), light: one(s.light, LIGHTS, d.light), face: one(s.face, FACES, d.face), back: one(s.back, BACKS, d.back) };
}
/** The day the faint mark stands on, in words. */
export const earlierName = (back: GaugeBack): string => back === 7 ? t('A week earlier') : back === 365 ? t('A year earlier') : t('Four weeks earlier');
export const sameGaugeLook = (a: GaugeLook, b: GaugeLook): boolean => a.kind === b.kind && a.light === b.light && a.face === b.face && a.back === b.back;


/** What a gauge shows for a reading: nothing yet, a day before its rule was published, or known; and the end it stands in. */
export interface Shown { readonly state: 'none' | 'early' | 'known'; readonly end: '' | 'low' | 'high' }
export function shownOf(r: Reading | null): Shown {
  if (!r || !r.ready || !Number.isFinite(r.place)) return { state: 'none', end: '' };
  return { state: r.early ? 'early' : 'known', end: r.place >= HIGH ? 'high' : r.place <= LOW ? 'low' : '' };
}
/** The colour a gauge is lit in ('' : it is dark). `leans`: what a high reading says of the price (1: it stands high, -1: low, 0: neither). */
export type Lit = '' | 'amber' | 'green' | 'cyan' | 'theme' | 'plain';
export function litOf(s: Shown, light: GaugeLight, leans: number): Lit {
  if (s.state !== 'known' || !s.end) return '';
  if (light !== 'two') return light; const says = (s.end === 'high' ? 1 : -1) * leans; return says > 0 ? 'amber' : says < 0 ? 'cyan' : 'plain';
}
/** The lamps of the panel in the same light, deeper on a light page: where a reading says the price stands high, where low, and where it is rare and says neither. */
export function lampInks(light: GaugeLight, p: Pick<Palette, 'dark' | 'ui' | 'text'>): { readonly high: string; readonly low: string; readonly rare: string } {
  const of = (l: Lit): string => l === 'theme' ? p.ui : l === 'plain' ? p.text : LAMP[l as 'amber'][p.dark ? 0 : 1]; if (light === 'two') return { high: of('amber'), low: of('cyan'), rare: of('plain') }; const one = of(light); return { high: one, low: one, rare: one };
}
const LAMP = { amber: ['#ffc233', '#d07c00'], green: ['#7fe06a', '#2f9a22'], cyan: ['#6fd7f0', '#0c87a6'] } as const;
/** An amber window's face, rim, print and needle, for the pictures of the guide and of Plus, which are painted (macro.css has the same). */
export const LIT = { face: '#ffc233', edge: '#a8720f', mark: '#6b4a08', needle: '#1d1604' } as const;

/** How many lamps the row of lights has lit: the first alone only in the lowest twentieth, the last only in the highest. */
export const BULBS = 8;
export const bulbsLit = (place: number): number => place <= LOW ? 1 : place >= HIGH ? BULBS : 2 + Math.min(BULBS - 3, Math.floor((place - LOW) / (HIGH - LOW) * (BULBS - 2)));
/** The days the year's line is read on, from the oldest to the one shown. */
const YEAR = 365, STEPS = 26;

const SVG = 'http://www.w3.org/2000/svg';
export const svg = (tag: string, a: Record<string, string>, ...kids: Element[]): SVGElement => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...kids); return n; };

/** `key`: in the bar; `card`: about twice that, in a pop-up or a tile; `large`: the tour's. */
export type GaugeSize = 'key' | 'card' | 'large';
/** The two types with a needle, at each size: a window shows as much of its face from the top as it is tall. */
const NEEDLED: Readonly<Record<'window' | 'half', Readonly<Record<GaugeSize, Meter>>>> = {
  window: { key: meter(26, 21, 2.8, 2.6, 30), card: meter(54, 44, 6, 5.4, 31), large: meter(140, 96, 15, 13, 32) },
  half: { key: meter(26, 16, 3, 2.7, 90), card: meter(54, 34, 6.2, 5.4, 90), large: meter(140, 86, 12, 14, 90) },
};
/** The others are drawn on a face as large as a key's, 26 by 16, and enlarged with it. The scale of the radio's line and of the number's, on it. */
const FACE_W = 26, FACE_H = 16, FROM = 2.5, LONG = 21;
export const alongOf = (place: number): number => held(place) * LONG;
/** The year's line: its left end, how long it is, and where its lowest and highest places are. */
const PEN = { x: 2, long: 20, foot: 13.6, top: 2.4 } as const;
export const penOf = (place: number): number => PEN.foot - held(place) * (PEN.foot - PEN.top);

interface Kept { readonly look: GaugeLook; readonly leans: number; readonly m: Meter | null; readonly bulbs: readonly SVGElement[]; readonly number: SVGElement | null; readonly pen: readonly [SVGElement, SVGElement] | null }
const kept = new WeakMap<Element, Kept>();

/** A gauge of a type, dark until it is turned to a reading. */
export function gauge(look: GaugeLook = GAUGE_LOOK, size: GaugeSize = 'key', leans = 1): SVGElement {
  const { kind } = look, m = kind === 'window' || kind === 'half' ? NEEDLED[kind][size] : null, parts: SVGElement[] = [], bulbs: SVGElement[] = [], mark = (cls: string, d: string): SVGElement => svg('path', { class: cls, d });
  let number: SVGElement | null = null, pen: [SVGElement, SVGElement] | null = null;
  if (m) {
    const k = m.w / 26, half = kind === 'half', fine = size === 'large' ? [0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9] : [], long = half ? 0 : size === 'large' ? 5 : 2.2 * Math.sqrt(k);
    const needle = (cls: string, short: number): SVGElement => svg('line', { class: cls, x1: String(m.x), x2: String(m.x), y1: m.y.toFixed(2), y2: (m.y - m.r + short).toFixed(2), style: `transform-origin: ${m.x}px ${m.y.toFixed(2)}px` });
    if (half) parts.push(mark('mc-disc', discOf(m, 2 * Math.sqrt(k), 1.4 * k)));
    parts.push(mark('mc-scale', arcOf(m, 0.06, 0.94)), mark('mc-ends', `${arcOf(m, 0, 0.05)}${arcOf(m, 0.95, 1)}`)); if (long) parts.push(mark('mc-ticks', [0.25, 0.5, 0.75].map(p => tickOf(m, p, long)).join('')));
    if (fine.length && !half) parts.push(mark('mc-ticks fine', fine.map(p => tickOf(m, p, 2.6)).join('')));
    parts.push(needle('mc-needle was', half ? 1.6 * k : size === 'large' ? 3 : 0.6), needle('mc-needle', half ? 1.2 * k : 0)); if (half) parts.push(svg('circle', { class: 'mc-hub', cx: String(m.x), cy: m.y.toFixed(2), r: (1.7 * Math.sqrt(k)).toFixed(1) }));
  } else if (kind === 'lights') {
    for (let i = 0; i < BULBS; i++) bulbs.push(svg('rect', { class: 'mc-bulb', x: String(1.5 + i * 3), y: '3', width: '2', height: '8.5' }));
    parts.push(...bulbs, svg('path', { class: 'mc-along was', d: 'M1.2 14.6h2.6L2.5 12.8Z' }));
  } else if (kind === 'scale') {
    parts.push(mark('mc-scale', `M${FROM} 12.6H${FROM + LONG}`), mark('mc-ends', `M${FROM} 11.4h1.4M${FROM + LONG} 11.4h-1.4`), mark('mc-ticks', [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((p, i) => `M${(FROM + p * LONG).toFixed(2)} 12.6v${i % 2 ? -4.2 : -2.4}`).join('')));
    parts.push(mark('mc-along was', `M${FROM} 2.4V14.4`), mark('mc-along', `M${FROM} 1.4V14.8`));
  } else if (kind === 'number') {
    parts.push(number = svg('text', { class: 'mc-number', x: '13', y: '10.3', 'text-anchor': 'middle' }), mark('mc-scale', `M${FROM} 13.4H${FROM + LONG}`), mark('mc-along was', `M${FROM} 12.2V14.6`), mark('mc-along', `M${FROM} 11.8V15`));
  } else {
    const line = mark('mc-year', ''), tip = svg('circle', { class: 'mc-nib', cx: String(PEN.x + PEN.long), cy: '8', r: '1.5' }); pen = [line, tip];
    parts.push(mark('mc-edges', `M1 ${penOf(HIGH).toFixed(2)}H25M1 ${penOf(LOW).toFixed(2)}H25`), line, tip);
  }
  const box = m ? `0 0 ${m.w} ${m.h}` : `0 0 ${FACE_W} ${FACE_H}`, g = svg('svg', { class: `mc-gauge ${size}`, viewBox: box, 'aria-hidden': 'true' }, ...parts);
  // A window fills its frame from the top edge down, whatever the frame's shape; every other face stands whole in the middle.
  if (kind === 'window') g.setAttribute('preserveAspectRatio', 'xMidYMin slice');
  g.dataset.kind = kind; g.dataset.face = look.face; kept.set(g, { look, leans, m, bulbs, number, pen }); return g;
}

const put = (h: SVGElement, name: string, v: string): void => { if (h.dataset[name] !== v) h.dataset[name] = v; };
/** Turn a gauge to a reading: `read` gives the one of the day shown, and those of days before it. Written only where it changes. */
export function turnGauge(g: Element, read: (back: number) => Reading | null): void {
  const h = g as SVGElement, k = kept.get(g); if (!k) return; const { look, m } = k;
  const now = read(0), shown = shownOf(now), lit = litOf(shown, look.light, k.leans), before = look.back && shown.state === 'known' && look.kind !== 'year' ? read(look.back) : null, was = before && shownOf(before).state === 'known' ? before : null;
  put(h, 'state', shown.state); put(h, 'end', shown.end); put(h, 'was', was ? 'yes' : 'no'); if (lit) put(h, 'lit', lit); else if (h.dataset.lit !== undefined) delete h.dataset.lit;
  const set = (name: string, r: Reading | null): void => { if (!r) return; const v = m ? `${turnOf(m, r.place).toFixed(1)}deg` : `${alongOf(r.place).toFixed(2)}px`; if (h.style.getPropertyValue(name) !== v) h.style.setProperty(name, v); };
  if (shown.state !== 'none') set('--now', now); set('--was', was);
  if (k.bulbs.length) { const n = shown.state === 'none' ? 0 : bulbsLit(now!.place); k.bulbs.forEach((b, i) => { if (b.classList.contains('on') !== i < n) b.classList.toggle('on', i < n); }); }
  if (k.number) { const said = shown.state === 'none' ? '' : String(Math.round(now!.place * 100)); if (k.number.textContent !== said) k.number.textContent = said; }
  if (k.pen) {
    let d = '', on = false; if (shown.state !== 'none') for (let i = STEPS; i >= 0; i--) { const r = i ? read(Math.round(i * YEAR / STEPS)) : now; if (!r || !Number.isFinite(r.place)) { on = false; continue; } d += `${on ? 'L' : 'M'}${(PEN.x + PEN.long * (1 - i / STEPS)).toFixed(1)} ${penOf(r.place).toFixed(1)}`; on = true; }
    if (k.pen[0].getAttribute('d') !== d) k.pen[0].setAttribute('d', d); if (now && shown.state !== 'none') { const y = penOf(now.place).toFixed(1); if (k.pen[1].getAttribute('cy') !== y) k.pen[1].setAttribute('cy', y); }
  }
}

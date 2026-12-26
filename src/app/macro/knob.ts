import { tc } from '../i18n.ts';
import { el } from '../dom.ts';
import { compactBar } from '../device.ts';

/**
 * The switch between the page's views, as a thing: one round knob with a line on it, a stop printed at its right for every view there is, and at each
 * stop the view's name. A knob points at one stop at a time, so it says before it is ever touched that the page shows one view at a time and how many
 * there are to choose from; a view more is a stop more (Karl, 2026-12-23). A press on a name turns it there, a press on the knob to the next stop, and
 * a hand can turn it: between two stops it gives and springs back, and past half of the way it clicks over by itself, so there is no place between
 * them that it could be left at. In a touch screen's bar all of it is one key: its words are smaller than a finger.
 */
export interface Stop<V extends string> { readonly id: V; readonly word: string; readonly tip: string }
export interface Knob<V extends string> { readonly root: HTMLElement; set(at: V, coming?: boolean): void }
/**
 * What a hand on the knob is told of it (sound/switch-click.ts), and only a hand: a view opened from elsewhere turns it in silence. `ready`: it is
 * touched. `turned`: `sent` to a stop, turned `over` to it by hand, or pushed against the one it is at, a `knock`.
 */
export interface KnobFeel { ready(): void; turned(how: 'sent' | 'over' | 'knock', stop: number, stops: number): void }

/** The knob is drawn in a square this large (its middle is 0, 0): as high as the two rows of keys beside it. The stops stand on a ring of `RING` round it. */
const BOX = 46, RING = 21;
/** Between two stops the line follows the hand at `GIVES` of its pace, and past `OVER` of the way it goes over. */
const GIVES = 0.45, OVER = 0.5;
/** A hand that moved this far (px) turns the knob; less is a press. Nearer to the middle than `CORE` a hand has no rim to turn: there down is on, up is back. */
const TURNS = 4, CORE = 9;
/** One stop for one turn of the wheel: the rest of the same movement does nothing. */
const WHEEL_MS = 380;

/** How far below the middle each of `n` stops stands: two as far apart as the two rows of keys, more as close as they must. */
export const stopRows = (n: number): readonly number[] => { const apart = n < 3 ? 25 : BOX / n; return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * apart); };
/** The way to each stop from the middle, in degrees: 0 is to the right, and more is clockwise. */
export const stopTurns = (n: number): readonly number[] => stopRows(n).map(y => Math.asin(Math.max(-1, Math.min(1, y / RING))) * 180 / Math.PI);
/** How far a hand turns the knob on its way from one point to another (both from the knob's middle, `core` the part without a rim), in degrees. */
export function handTurn(x0: number, y0: number, x1: number, y1: number, core: number): number {
  if (Math.hypot(x0, y0) < core || Math.hypot(x1, y1) < core / 2) return (y1 - y0) / (core * 2) * 57.3;
  return Math.atan2(x0 * y1 - y0 * x1, x0 * x1 + y0 * y1) * 180 / Math.PI;
}
/** Where a knob that stood at the stop `at` is once a hand has turned it by `by` degrees: the stop it has clicked to, and where its line is, a little off that stop. */
export function turnedBy(turns: readonly number[], at: number, by: number): { readonly stop: number; readonly line: number } {
  let k = at; const to = turns[at]! + by;
  while (k + 1 < turns.length && to > turns[k]! + (turns[k + 1]! - turns[k]!) * OVER) k++;
  while (k > 0 && to < turns[k]! - (turns[k]! - turns[k - 1]!) * OVER) k--;
  // Past its first or its last stop it gives as little as a screw that is tight.
  const off = to - turns[k]!, end = (k === 0 && off < 0) || (k === turns.length - 1 && off > 0);
  return { stop: k, line: turns[k]! + (end ? Math.sign(off) * Math.min(7, Math.abs(off) * 0.15) : off * GIVES) };
}

const n1 = (v: number): string => v.toFixed(1), SVG = `<svg viewBox="${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}" aria-hidden="true">`;
/** The rim's grooves, the line, and under them the body: what turns. */
const BODY = `${SVG}<circle class="mc-kn-body" r="16"/><path class="mc-kn-grip" d="${Array.from({ length: 36 }, (_, i) => { const a = i * 10 * Math.PI / 180; return i ? `M${n1(Math.cos(a) * 13)} ${n1(Math.sin(a) * 13)}L${n1(Math.cos(a) * 15.7)} ${n1(Math.sin(a) * 15.7)}` : ''; }).join('')}"/><path class="mc-kn-line" d="M9.4 0H14.9"/></svg>`;
/** What is printed round it: an arc from the first stop to the last, and at each stop a lamp and a tick to its name. */
function printed(n: number): string {
  const at = stopTurns(n).map(d => d * Math.PI / 180).map(a => [Math.cos(a) * RING, Math.sin(a) * RING] as const), a = at[0]!, z = at.at(-1)!;
  return `${SVG}<path class="mc-kn-arc" d="M${n1(a[0])} ${n1(a[1])}A${RING} ${RING} 0 0 1 ${n1(z[0])} ${n1(z[1])}"/>${at.map(([x, y]) => `<g class="mc-kn-stop"><path d="M${n1(x + 3)} ${n1(y)}H${BOX / 2 + 1}"/><circle cx="${n1(x)}" cy="${n1(y)}" r="2"/></g>`).join('')}</svg>`;
}

export function viewKnob<V extends string>(stops: readonly Stop<V>[], now: V, pick: (to: V) => void, feel: () => KnobFeel | null = () => null): Knob<V> {
  const turns = stopTurns(stops.length), layer = (cls: string, svg = ''): HTMLElement => { const n = el('i', { class: cls }); n.innerHTML = svg; return n; };
  const scale = layer('mc-kn-scale', printed(stops.length)), body = layer('mc-kn-turns', BODY), dial = el('span', { class: 'mc-kn', ariaHidden: 'true' }, scale, layer('mc-kn-seat'), body, layer('mc-kn-cap'));
  const marks = [...scale.querySelectorAll('.mc-kn-stop')], words = stops.map(s => { const name = el('b', { textContent: s.word }), w = el('span', { class: 'mc-stop', role: 'radio', ariaLabel: s.word, tip: s.tip }, name); name.dataset.word = s.word; return w; });
  const root = el('div', { class: 'mc-views', role: 'radiogroup', ariaLabel: tc('View', 'Live or Macro') }, dial, ...words); root.style.setProperty('--stops', String(stops.length));
  let at = 0;
  const show = (k: number, line = turns[k]!): void => { root.style.setProperty('--line', `${line.toFixed(1)}deg`); root.style.setProperty('--lean', k < stops.length - 1 ? '7deg' : '-7deg'); root.style.setProperty('--knock', k ? '6deg' : '-6deg'); marks.forEach((m, i) => m.classList.toggle('on', i === k)); words.forEach((w, i) => w.classList.toggle('on', i === k)); };
  const set = (to: V, coming = false): void => {
    at = Math.max(0, stops.findIndex(s => s.id === to)); root.dataset.at = to; root.toggleAttribute('data-coming', coming); show(at);
    words.forEach((w, i) => { w.setAttribute('aria-checked', String(i === at)); w.tabIndex = i === at ? 0 : -1; });
  };
  /** Sent to where it stands already, it knocks against its stop: it was felt, and there is nothing to change. */
  const send = (k: number): void => { feel()?.turned(k === at ? 'knock' : 'sent', k, stops.length); if (k !== at) { pick(stops[k]!.id); return; } root.classList.remove('knock'); void root.offsetWidth; root.classList.add('knock'); };
  const next = (): number => (at + 1) % stops.length;

  let hand: { id: number; x: number; y: number; cx: number; cy: number; core: number; stop: number; turning: boolean } | null = null, skip = false, wheeled = 0;
  // A press leaves the keyboard where it was: the arrow keys go on moving the chart, and turn the knob only for someone who came to it by Tab.
  root.addEventListener('mousedown', e => e.preventDefault());
  root.addEventListener('pointerdown', e => {
    skip = false; feel()?.ready(); if (e.button !== 0 || !(e.target instanceof Element) || !e.target.closest('.mc-kn')) return;
    const b = dial.getBoundingClientRect(); hand = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: b.left + b.width / 2, cy: b.top + b.height / 2, core: CORE * b.height / BOX, stop: at, turning: false };
  });
  root.addEventListener('pointermove', e => {
    if (!hand || e.pointerId !== hand.id) return;
    if (!hand.turning) { if (Math.hypot(e.clientX - hand.x, e.clientY - hand.y) < TURNS) return; hand.turning = true; root.classList.add('held'); try { root.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer knows */ } }
    const q = turnedBy(turns, at, handTurn(hand.x - hand.cx, hand.y - hand.cy, e.clientX - hand.cx, e.clientY - hand.cy, hand.core)); if (q.stop !== hand.stop) feel()?.turned('over', q.stop, stops.length); hand.stop = q.stop; show(q.stop, q.line);
  });
  /** Let go, it stands at the stop it clicked to last, and the page goes there: turned back before that, nothing has happened. */
  const drop = (e: PointerEvent, kept: boolean): void => {
    if (!hand || e.pointerId !== hand.id) return;
    const { stop, turning } = hand; hand = null; if (!turning) return; skip = kept; root.classList.remove('held'); if (kept && stop !== at) pick(stops[stop]!.id); else show(at);
  };
  root.addEventListener('pointerup', e => drop(e, true)); root.addEventListener('pointercancel', e => drop(e, false));
  root.addEventListener('click', e => {
    if (skip) { skip = false; return; }
    const word = e.target instanceof Element ? words.indexOf(e.target.closest<HTMLElement>('.mc-stop')!) : -1; send(word < 0 || compactBar() ? next() : word);
  });
  dial.addEventListener('wheel', e => {
    if (e.ctrlKey || !e.deltaY) return; e.preventDefault(); const since = e.timeStamp - wheeled; wheeled = e.timeStamp; if (since < WHEEL_MS) return;
    const k = at + Math.sign(e.deltaY); if (k >= 0 && k < stops.length) send(k);
  }, { passive: false });
  root.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? Math.max(0, at - 1) : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? Math.min(stops.length - 1, at + 1) : e.key === ' ' || e.key === 'Enter' ? next() : null;
    if (k !== null) { e.preventDefault(); e.stopPropagation(); send(k); words[at]!.focus({ preventScroll: true }); }
  });
  set(now); return { root, set };
}

import { t, tc } from '../i18n.ts';
import { el } from '../dom.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import { shareText } from './dates.ts';
import { arcOf, earlierName, litOf, meter, shownOf, spotOf, svg, tickOf, turnOf, type GaugeLook } from './meter.ts';
import { ALL_SIGNALS, FAMILIES, hundred, votesSaid, type AllOn } from './together.ts';

/**
 * The gauge of all signals (together.ts), beside the panel of lamps whose sum it is: a window like the other gauges', with a bead over its scale for
 * each of the four families and the needle at their average. Beads close together are families that agree. The thick ends of the scale are where
 * the reading has been among its own lowest and highest twentieth so far; there the window lights, as every gauge does.
 */
const M = meter(52, 24, 6.6, 4.8, 38), BEAD = 3.1;
const needle = (cls: string, short: number): SVGElement => svg('line', { class: cls, x1: String(M.x), x2: String(M.x), y1: M.y.toFixed(2), y2: (M.y - M.r + short).toFixed(2), style: `transform-origin: ${M.x}px ${M.y.toFixed(2)}px` });
const put = (n: SVGElement, name: string, v: string | null): void => { if (v === null) delete n.dataset[name]; else if (n.dataset[name] !== v) n.dataset[name] = v; }, draw = (n: Element, name: string, v: string): void => { if (n.getAttribute(name) !== v) n.setAttribute(name, v); };

export class AllDial {
  readonly root: SVGElement; readonly #scale = svg('path', { class: 'mc-scale' }); readonly #ends = svg('path', { class: 'mc-ends' }); readonly #beads = FAMILIES.map(() => svg('circle', { class: 'mc-bead', r: '1.75' }));
  constructor(size: 'key' | 'card') {
    this.root = svg('svg', { class: `mc-gauge mc-alldial ${size}`, viewBox: `0 0 ${M.w} ${M.h}`, 'aria-hidden': 'true' }, this.#scale, this.#ends, svg('path', { class: 'mc-ticks', d: [0.25, 0.5, 0.75].map(p => tickOf(M, p, 3)).join('') }), needle('mc-needle was', 1.2), needle('mc-needle', 0), ...this.#beads);
    this.root.dataset.kind = 'window';
  }
  /** Turn it to a day, and the faint needle to one before it; or to what a price to come would read (`supposed`), and the faint one to the day's own. Written only where it changes. */
  turn(look: GaugeLook, now: AllOn | null, before: AllOn | null, supposed = false): void {
    const g = this.root; put(g, 'supposed', supposed ? 'yes' : null); const shown = now && !Number.isFinite(now.place) ? { state: now.early ? 'early' : 'known', end: '' } as const : shownOf(now && { place: now.place, early: now.early, ready: true }), low = now?.ends?.low ?? 0, high = now?.ends?.high ?? 1, was = before && !before.early && shown.state === 'known' ? before : null;
    put(g, 'face', look.face); put(g, 'state', shown.state); put(g, 'end', shown.end); put(g, 'was', was ? 'yes' : 'no'); put(g, 'lit', litOf(shown, look.light, 1) || null);
    draw(this.#scale, 'd', arcOf(M, low, high)); draw(this.#ends, 'd', now?.ends ? `${arcOf(M, 0, low)}${arcOf(M, high, 1)}` : '');
    const turn = (name: string, q: AllOn | null): void => { if (!q) return; const v = `${turnOf(M, q.read).toFixed(1)}deg`; if (g.style.getPropertyValue(name) !== v) g.style.setProperty(name, v); }; turn('--now', now); turn('--was', was);
    this.#beads.forEach((b, i) => { const v = now?.votes[i]; if (v === undefined || !Number.isFinite(v)) return; const at = spotOf(M, v, M.r + BEAD); draw(b, 'cx', at.x.toFixed(2)); draw(b, 'cy', at.y.toFixed(2)); });
  }
}

/** What the key needs of the page. */
export interface AllHost {
  look(): GaugeLook;
  /** All the signals on the day shown, or some days before it; null while they are worked out. */
  on(back?: number): AllOn | null;
  /** What they would read at a price supposed on a day to come; null while none is. */
  ahead?(): Pick<AllOn, 'read' | 'votes'> | null;
  drawn(): boolean; toggle(): void; about(at: HTMLElement): void; dayWords(day: number): string;
}

/** Which end of its scale the reading is at, in the lamps' own words: under a third of the way up, over two thirds; between them neither. */
export const endOf = (read: number): 'low' | 'high' | '' => read <= 1 / 3 ? 'low' : read >= 2 / 3 ? 'high' : '';

export class AllKey {
  readonly button = el('button', { type: 'button', class: 'led-btn mc-all' });
  // The word is for a phone, where a figure alone stood beside a gauge without a name (Karl, 2026-12-23: "15" of what?). Both keep their place, so the row stands still as the day moves.
  readonly #word = el('span', { class: 'mc-word', ariaHidden: 'true' }, el('i', { class: 'low', textContent: t('low') }), el('i', { class: 'high', textContent: t('high') }));
  readonly #dial = new AllDial('key'); readonly #read = el('b', {}); #card: HoverCard | null = null; #under = false;
  constructor(private host: AllHost) {
    const b = this.button; b.append(el('span', { class: 'mc-cname', textContent: ALL_SIGNALS.short() }), this.#dial.root as unknown as Node, this.#read, this.#word);
    b.onclick = () => { host.toggle(); this.#hide(); }; b.oncontextmenu = e => { e.preventDefault(); this.#hide(); host.about(b); };
    b.onpointerenter = e => { if (e.pointerType !== 'touch') { this.#under = true; this.#say(); } }; b.onpointerleave = () => this.#hide();
  }
  turn(): void {
    const { host, button: b } = this, look = host.look(), day = host.on(), then = day ? host.ahead?.() ?? null : null, now = then ? { ...day!, ...then, early: false, place: !day!.ends ? NaN : then.read <= day!.ends.low ? 0 : then.read >= day!.ends.high ? 1 : 0.5 } : day, lit = host.drawn() ? 'on' : 'off', text = now ? hundred(now.read) : '···';
    this.#dial.turn(look, now, then ? day : look.back ? host.on(look.back) : null, then !== null); if (this.#read.textContent !== text) this.#read.textContent = text; const end = now ? endOf(now.read) : ''; if (this.#word.dataset.end !== end) this.#word.dataset.end = end;
    if (b.dataset.state !== lit) { b.dataset.state = lit; b.setAttribute('aria-pressed', String(lit === 'on')); } if (now) b.removeAttribute('aria-busy'); else b.setAttribute('aria-busy', 'true');
    const said = now ? `${ALL_SIGNALS.name()}: ${text}. ${votesSaid(now.votes)}` : ALL_SIGNALS.name(); if (b.ariaLabel !== said) b.ariaLabel = said; if (this.#under) this.#say();
  }
  #hide(): void { this.#under = false; this.#card?.hide(); }
  #say(): void {
    const { host } = this, box = this.button.getBoundingClientRect(), now = host.on(), { back } = host.look(), was = back ? host.on(back) : null, lines: InfoLine[] = [{ text: ALL_SIGNALS.name(), bold: true }, { text: ALL_SIGNALS.asks(), color: 'muted', wrap: true }];
    if (now) {
      lines.push({ label: host.dayWords(now.day), text: tc('{n} of 100', 'a reading from 0 to 100', { n: hundred(now.read) }), rule: true }, { text: votesSaid(now.votes), wrap: true }); if (Number.isFinite(now.place)) lines.push({ label: t('Higher than'), text: t('{share} of the days before', { share: shareText(now.place) }) });
      if (was) lines.push({ label: earlierName(back), text: hundred(was.read) }); const { state, end } = shownOf({ place: now.place, early: now.early, ready: true });
      if (state === 'known' && end) lines.push({ text: end === 'high' ? t('Lit: it is in its highest 5 % so far.') : t('Lit: it is in its lowest 5 % so far.'), wrap: true }); if (now.early) lines.push({ text: t('Dashed: on this day its rule did not exist yet, so nothing lights up.'), color: 'muted', wrap: true });
    } else lines.push({ text: t('Loading its past…'), color: 'muted', rule: true });
    lines.push({ text: t('Press to draw it. Right-click to see how it is made.'), color: 'muted', rule: true, wrap: true }); (this.#card ??= new HoverCard()).show(lines, box.left - 6, box.bottom - 8);
  }
}

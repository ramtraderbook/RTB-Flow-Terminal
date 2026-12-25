import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import { PLUS_NAME } from '../plus/name.ts';
import type { Palette } from '../theme.ts';
import { directionOn, stayOn, toldDay, zoneOf } from './compass-file.ts';
import { dialShares, placeOf, readingText, zoneInks } from './compass-paint.ts';
import type { CompassView, Shown } from './compass-view.ts';
import { directionName, zoneName } from './compass-words.ts';
import { DAY } from './candles.ts';
import { dayWords, macroPrice } from './dates.ts';
import { arcOf, earlierName, meter, svg, turnOf, type GaugeBack, type GaugeLook } from './meter.ts';

/**
 * The Compass's place in the bar: a window as the other gauges have (meter.ts), with its seven zones for a scale, the strip's own; the needle at
 * what is shown, the faint one where it was some weeks before, and the reading under it. Its lamp says it is drawn. Without a pass the window is
 * there with no needle and the mark of Plus: what it would say is not even asked for.
 */
const M = meter(52, 24, 5, 4.5, 38), GAP = 0.007;
const needle = (cls: string, short: number): SVGElement => svg('line', { class: cls, x1: String(M.x), x2: String(M.x), y1: M.y.toFixed(2), y2: (M.y - M.r + short).toFixed(2), style: `transform-origin: ${M.x}px ${M.y.toFixed(2)}px` });

export class CompassKey {
  readonly button = el('button', { type: 'button', class: 'led-btn mc-compass' });
  #zones: SVGElement[] = []; #dial = svg('svg', { class: 'mc-dial', viewBox: `0 0 ${M.w} ${M.h}`, 'aria-hidden': 'true' }, needle('mc-cneedle was', 1.5), needle('mc-cneedle', 0));
  #read = el('b', {}); #lock = el('span', { class: 'plus-tag locked', textContent: PLUS_NAME, hidden: true }); #card: HoverCard | null = null; #under = false; #levels = ''; #drawn = '';
  constructor(private view: CompassView, private palette: () => Palette, private look: () => GaugeLook, about: (at: HTMLElement) => void) {
    this.#lay([1 / 7, 2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7]);
    const b = this.button; b.append(el('span', { class: 'mc-cname', textContent: t('Compass') }), this.#dial as unknown as Node, this.#read, this.#lock); b.onclick = () => { if (view.state === 'locked') view.seePlus(b); else view.set({ on: !view.on }); this.#hide(); };
    b.oncontextmenu = e => { e.preventDefault(); if (view.state === 'locked') return; this.#hide(); about(b); };
    b.onpointerenter = e => { if (e.pointerType !== 'touch') { this.#under = true; this.#say(); } }; b.onpointerleave = () => this.#hide();
  }
  /** The arcs of the seven zones between these places, with a gap where they meet. */
  #lay(meets: readonly number[]): void {
    const key = meets.map(m => m.toFixed(4)).join(); if (key === this.#levels) return; this.#levels = key; for (const z of this.#zones) z.remove();
    const ends = [0, ...meets, 1]; this.#zones = ends.slice(0, -1).map((a, i) => svg('path', { class: 'mc-zone', d: arcOf(M, a + (i ? GAP : 0), ends[i + 1]! - (i < 6 ? GAP : 0)) })); this.#dial.prepend(...this.#zones);
  }

  /** Turn it to what is shown; written only where it changes. */
  turn(): void {
    const { view } = this, state = view.state, s = view.shown(), p = this.palette(), { face, back } = this.look(), inks = zoneInks(face === 'theme' ? p : { ...p, dark: face === 'black' }), z = s ? zoneOf(s.m, s.c.file.levels) : -1, b = this.button;
    const key = `${state}|${view.on}|${s ? `${s.m.toFixed(4)}|${s.day}|${s.supposed}` : ''}|${inks[0]}|${face}|${back}`; if (key === this.#drawn) return; this.#drawn = key;
    if (s) this.#lay(dialShares(s.c.file.levels)); this.#zones.forEach((n, i) => { const style = (n as SVGElement & ElementCSSInlineStyle).style; style.stroke = s ? inks[i]! : ''; style.opacity = !s ? '' : i === z ? '1' : '0.5'; n.classList.toggle('here', i === z); });
    const d = this.#dial, turn = (m: number): string => `${turnOf(M, placeOf(m, s!.c.file.levels)).toFixed(1)}deg`; d.dataset.face = face; d.dataset.state = !s ? 'none' : s.supposed ? 'supposed' : s.day < s.c.curveSince ? 'early' : 'known'; if (s) d.style.setProperty('--now', turn(s.m));
    // Beside a supposed reading the faint needle is the day's own.
    const was = s && (s.supposed ? s.day : back ? toldDay(s.c, s.day - back) : -1), known = was !== null && was >= 0 && (s!.supposed || was >= s!.c.curveSince); d.dataset.was = known ? 'yes' : 'no'; if (known) d.style.setProperty('--was', turn(s!.c.reading[was]!));
    const locked = state === 'locked', lit = view.on ? 'on' : 'off'; this.#lock.hidden = !locked; b.classList.toggle('locked', locked); this.#read.hidden = locked; this.#read.textContent = s ? readingText(s.m) : state === 'loading' ? '···' : '–';
    if (b.dataset.state !== lit) b.dataset.state = lit; b.setAttribute('aria-pressed', String(view.on)); if (state === 'loading') b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy');
    b.setAttribute('aria-label', s ? `${t('Compass')}: ${readingText(s.m)}, ${zoneName(z as 0)}` : locked ? `${t('Compass')}, ${PLUS_NAME}` : t('Compass')); if (this.#under) this.#say();
  }

  #hide(): void { this.#under = false; this.#card?.hide(); }
  #say(): void {
    const { view } = this, s = view.shown(), box = this.button.getBoundingClientRect(), lines: InfoLine[] = [{ text: t('Compass'), bold: true }, { text: t('How far the price is from its balance: at ×1 it equals the balance, and at ×0.5 it is half.'), color: 'muted', wrap: true }];
    if (s) lines.push(...keyLines(s, this.look().back)); else if (view.state === 'locked') lines.push({ text: t('Seven zones, four signals, and what any price would read tonight, or on any day in the next two years.'), wrap: true, rule: true }, { text: t('Part of Plus. Press to see what Plus adds.'), color: 'muted', wrap: true }); else lines.push({ text: stateWords(view), color: 'muted', rule: true, wrap: true });
    if (view.state !== 'locked') lines.push({ text: t('Press to draw it. Right-click to open its card.'), color: 'muted', rule: true, wrap: true });
    (this.#card ??= new HoverCard()).show(lines, box.left - 6, box.bottom - 8);
  }
}
function keyLines(s: Shown, back: GaugeBack): InfoLine[] {
  const { c } = s, zone = zoneName(zoneOf(s.m, c.file.levels)), day = dayWords(c.days.from + s.day * DAY), stay = s.supposed ? null : stayOn(c, s.day), way = s.supposed ? null : directionOn(c, s.day), was = back && !s.supposed ? toldDay(c, s.day - back) : -1;
  return [{ label: s.supposed ? t('If it closed there') : day, text: `${readingText(s.m)} · ${zone}`, rule: true }, ...(was >= c.curveSince ? [{ label: earlierName(back), text: readingText(c.reading[was]!) }] : []), ...(stay ? [{ label: t('In that zone since'), text: dayWords(c.days.from + (s.day - stay.days + 1) * DAY) }] : []), ...(way ? [{ label: t('Direction'), text: directionName(way) }] : []), { label: t('Balance'), text: macroPrice(s.balance) }];
}
/** Why there is no reading, for a member. */
export function stateWords(view: CompassView): string {
  switch (view.state) {
    case 'loading': return t('Loading…'); case 'waiting': return t('Calculating right now. Ready in a moment.'); case 'absent': return t('The service this page reads from has no Compass yet.');
    default: return t('It could not be loaded. Trying again in a minute.');
  }
}

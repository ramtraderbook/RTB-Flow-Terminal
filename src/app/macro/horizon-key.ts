import { t, tc, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import { horizonInPlus } from '../plus/config.ts';
import { PLUS_NAME, PRO_NAME } from '../plus/name.ts';
import { setTip } from '../tip.ts';
import { dayWords } from './dates.ts';
import { EXAMPLE } from './horizon-dots.ts';
import { madeOn, reachIn } from './horizon-file.ts';
import { fanPaths } from './horizon-paint.ts';
import { stateWords, trustWords, type HorizonView } from './horizon-view.ts';
import { svg, type GaugeLook } from './meter.ts';

/** The plan whose name a lock on Horizon wears. */
const opensWith = (): string => horizonInPlus() ? PLUS_NAME : PRO_NAME;

/**
 * Horizon's place in the bar: a window as the Compass beside it has (compass-key.ts), with the range of the two years ahead in it as it stands today, on a
 * hair at the price it starts from. Its lamp says it is drawn. Without a pass the window holds a range made up, and the mark of Plus.
 */
const W = 52, H = 24;

export class HorizonKey {
  readonly button = el('button', { type: 'button', class: 'led-btn mc-horizon' });
  /** Beside it in the full bar: what it says and how it is drawn, a member's; for anyone else what it is, so there it is a question mark. */
  readonly more = el('button', { type: 'button' });
  #now = svg('path', { class: 'mc-fan-now' }); #wide = svg('path', { class: 'mc-fan-wide' }); #narrow = svg('path', { class: 'mc-fan-narrow' }); #mid = svg('path', { class: 'mc-fan-mid' });
  #dial = svg('svg', { class: 'mc-dial mc-fan', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, this.#wide, this.#narrow, this.#now, this.#mid);
  #read = el('b', {}); #lock = el('span', { class: 'plus-tag locked', textContent: opensWith(), hidden: true }); #card: HoverCard | null = null; #under = false; #drawn = '';
  constructor(private view: HorizonView, private look: () => GaugeLook, private about: (at: HTMLElement) => void) {
    const b = this.button; b.append(el('span', { class: 'mc-cname', textContent: t('Horizon') }), this.#dial as unknown as Node, this.#read, this.#lock); b.onclick = () => { if (view.state === 'locked') view.seePlus(b); else view.set(!view.on); this.#hide(); };
    b.oncontextmenu = e => { e.preventDefault(); this.#hide(); about(b); }; b.onpointerenter = e => { if (e.pointerType !== 'touch') { this.#under = true; this.#say(); } }; b.onpointerleave = () => this.#hide(); this.more.onclick = () => about(this.more);
  }
  /** Whether it is the member's own to use. */
  get own(): boolean { return this.view.state !== 'locked'; }

  /** Draw it as it stands; written only where it changes. */
  turn(): void {
    const { view } = this, { state, file, on, late } = view, { face } = this.look(), locked = state === 'locked', b = this.button, key = `${state}|${on}|${late}|${file?.asOf}|${face}`; if (key === this.#drawn) return; this.#drawn = key;
    const p = file || locked ? fanPaths(file ?? EXAMPLE, W, H) : null; for (const [path, d] of [[this.#wide, p?.wide], [this.#narrow, p?.narrow], [this.#mid, p?.mid], [this.#now, p && file ? `M0 ${p.now}H${W}` : '']] as const) path.setAttribute('d', d ?? '');
    const d = this.#dial, lit = on ? 'on' : 'off'; d.dataset.face = face; d.dataset.trust = file?.trust ?? ''; setHidden(this.#lock, !locked); setHidden(this.#read, locked); b.classList.toggle('locked', locked); this.#read.textContent = p && !locked ? late ? tc('late', 'a range') : tn(Math.round(reachIn(file!) / 365), '{n} year', '{n} years') : state === 'loading' ? '···' : '–';
    if (b.dataset.state !== lit) b.dataset.state = lit; b.setAttribute('aria-pressed', String(on)); if (state === 'loading') b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy');
    b.setAttribute('aria-label', locked ? `${t('Horizon')}, ${opensWith()}` : t('Horizon')); const more = this.#moreWords(locked); this.more.className = locked ? 'help' : 'split-cfg'; this.more.setAttribute('aria-label', more); setTip(this.more, more); if (this.#under) this.#say();
  }

  #moreWords = (locked: boolean): string => `${locked ? t('What this shows') : t('Settings')}: ${t('Horizon')}`;
  #hide(): void { this.#under = false; this.#card?.hide(); }
  #say(): void {
    const { view } = this, { state, file } = view, box = this.button.getBoundingClientRect(), trust = file ? trustWords(file.trust) : '', lines: InfoLine[] = [{ text: t('Horizon'), bold: true }, { text: t('The range the price could move in over the next two years.'), color: 'muted', wrap: true }];
    if (file) lines.push({ label: t('From the close of'), text: dayWords(madeOn(file)), rule: true }, ...[view.late ? t('No newer one has arrived yet: this is the latest available.') : '', trust].filter(Boolean).map((text): InfoLine => ({ text, wrap: true })));
    else if (state === 'locked') lines.push({ text: t('To the right of today on the chart, updated after every daily close, showing how often such ranges held.'), wrap: true, rule: true }, { text: t('Part of Plus. Press to see what Plus adds.'), color: 'muted', wrap: true });
    else lines.push({ text: stateWords(state), color: 'muted', rule: true, wrap: true });
    if (state !== 'locked') lines.push({ text: t('Press to draw it. Right-click to open its card.'), color: 'muted', rule: true, wrap: true });
    (this.#card ??= new HoverCard()).show(lines, box.left - 6, box.bottom - 8);
  }

  /** The same for a phone's sheet: a key that draws it (or shows what Plus adds), what it is, and the way to the two years ahead. `done`: the chart is wanted, the sheet may go. */
  row(done: () => void): HTMLElement[] {
    const { view } = this, locked = view.state === 'locked', draw = el('button', { type: 'button', class: 'led-btn mc-hz-draw', textContent: t('Horizon') }), more = el('button', { type: 'button', class: locked ? 'help' : 'split-cfg', ariaLabel: this.#moreWords(locked) }); more.onclick = () => this.about(more);
    if (locked) { draw.classList.add('locked'); draw.append(el('span', { class: 'plus-tag locked', textContent: opensWith() })); draw.onclick = () => view.seePlus(draw); return [el('span', { class: 'mc-hz-pair' }, draw, more)]; }
    const show = (): void => { draw.dataset.state = view.on ? 'on' : 'off'; draw.setAttribute('aria-pressed', String(view.on)); }, ahead = el('button', { type: 'button', textContent: t('See two years ahead') }); show(); draw.onclick = () => { view.set(!view.on); show(); }; ahead.onclick = () => { done(); view.show(); };
    return [el('span', { class: 'split' }, draw, more), ahead];
  }
}

import { el } from './dom.ts';
import type { InfoLine } from './infobox.ts';

/** How far a card stands off the pointer (or the point it is set beside), and from the viewport's edge. */
export const CARD_GAP = 14;
const GAP = CARD_GAP, MARGIN = 6;

/** Where a card of `size` goes for a pointer at (x, y): above-right of it, or below where it is to go `under`; flipped to the other side where there is no room, always inside the viewport. */
export function placeCard(x: number, y: number, size: { w: number; h: number }, viewport: { w: number; h: number }, under = false): { left: number; top: number } {
  let left = x + GAP; if (left + size.w > viewport.w - MARGIN) left = x - GAP - size.w;
  const above = y - GAP - size.h, below = y + GAP; let top = above; if (under ? below + size.h <= viewport.h - MARGIN : above < MARGIN) top = below;
  return { left: Math.max(MARGIN, Math.min(left, viewport.w - MARGIN - size.w)), top: Math.max(MARGIN, Math.min(top, viewport.h - MARGIN - size.h)) };
}

const stroke = (ink: string): HTMLElement => { const i = el('i', { class: 'hc-ink' }); i.style.background = ink; return i; };
/** The bars' room and the widest a figure of a row is, px (styles.css `.hc-track`, `.hc-num`). */
const TRACK = 150, NUM = (text: string): number => 5 + 6.2 * text.length;
/** A bar of a small chart of lengths (infobox.ts `bar`). The hairline is left out of a row whose figure stands where it would run. */
function barRow(line: InfoLine, bar: NonNullable<InfoLine['bar']>): HTMLElement {
  const pc = (k: number): string => `${(100 * k).toFixed(2)}%`, end = Math.max(bar.to, bar.on ?? 0), track = el('span', { class: 'hc-track' });
  const part = (cls: string, from: number, to: number): HTMLElement => { const i = el('i', { class: cls }); i.style.left = pc(from); i.style.width = pc(to - from); if (bar.ink) i.style.color = bar.ink; return i; };
  track.append(part(bar.dim ? 'hc-fill dim' : 'hc-fill', 0, bar.to)); if (bar.on !== undefined && bar.on > bar.to) track.append(part('hc-rest', bar.to, bar.on));
  const past = bar.at === undefined ? 0 : (bar.at - end) * TRACK; if (bar.at !== undefined && !(past > 3 && past < NUM(line.text) + 2)) track.append(part('hc-at', bar.at, bar.at));
  const said = el('span', { class: 'hc-num', textContent: line.text }); said.style.left = pc(end); track.append(said);
  return el('div', { class: `hc-line hc-bar${line.bold ? ' bold' : ''} c-${line.color ?? 'text'}` }, el('span', { class: 'hc-label', textContent: line.label ?? '' }), track);
}

/**
 * The same box a canvas draws beside the pointer (infobox.ts), made of page elements, for the panes too short to hold one: a canvas
 * cannot draw outside itself, a page element can float over the panes around it. One card serves the page; it follows the pointer
 * and is rebuilt only when what it says changes.
 */
export class HoverCard {
  readonly root: HTMLElement;
  /** Where the card's right edge was last put (viewport px), for a caller that sets another beside it. */
  right = 0;
  #key = ''; #on = false;
  /** The card's size, read when what it says changes (reading it is a layout, and the pointer moves far more often than the text does). */
  #size: { w: number; h: number } | null = null;
  #popover: boolean;

  constructor(doc: Document = document) {
    this.root = el('div', { class: 'hovercard', role: 'tooltip' });
    // The popover API puts the card in the top layer, above panels and dialogs; without it a plain fixed box is used.
    this.#popover = typeof this.root.showPopover === 'function';
    if (this.#popover) this.root.popover = 'manual';
    doc.body.append(this.root);
  }

  /** Take the card off the page for good (its pane was: a second Depth pane closed). */
  remove(): void { this.hide(); this.root.remove(); }

  /** Show `lines` for a pointer at viewport position (x, y); `under` it where there is room. */
  show(lines: readonly InfoLine[], x: number, y: number, under = false): void {
    const key = lines.map(l => `${l.label ?? ''}\u0001${l.text}\u0001${l.color ?? ''}${l.bold ? 'b' : ''}${l.rule ? 'r' : ''}${l.wrap ? 'w' : ''}${l.ink ?? ''}${l.bar ? `|${l.bar.to}|${l.bar.on ?? ''}|${l.bar.at ?? ''}|${l.bar.ink ?? ''}${l.bar.dim ? 'd' : ''}` : ''}`).join('\u0002');
    let measure = false;
    if (key !== this.#key) {
      this.#key = key; measure = true;
      this.root.replaceChildren(...lines.map(line => {
        if (line.bar) return barRow(line, line.bar);
        const cls = ['hc-line', `c-${line.color ?? 'text'}`, ...(line.bold ? ['bold'] : []), ...(line.rule ? ['rule'] : []), ...(line.wrap ? ['hc-wrap'] : [])];
        return line.label !== undefined
          ? el('div', { class: `${cls.join(' ')} hc-row` }, el('span', { class: 'hc-label' }, ...(line.ink ? [stroke(line.ink)] : []), line.label), el('span', { class: 'hc-value', textContent: line.text }))
          : el('div', { class: cls.join(' '), textContent: line.text });
      }));
    }
    if (!this.#on) { this.#on = true; measure = true; if (this.#popover && !this.root.matches(':popover-open')) this.root.showPopover(); this.root.classList.add('on'); }
    if (measure || !this.#size) this.#size = { w: this.root.offsetWidth, h: this.root.offsetHeight };
    const at = placeCard(x, y, this.#size, { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight }, under);
    this.root.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
    this.right = at.left + this.#size.w;
  }

  hide(): void {
    if (!this.#on) return;
    this.#on = false; this.root.classList.remove('on');
    if (this.#popover && this.root.matches(':popover-open')) this.root.hidePopover();
  }
}
